import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatFirebaseError,
  isFirebaseConfigured,
  signInFirebaseAsGuest,
  signInFirebaseWithGoogle,
  signOutFirebaseUser,
  subscribeFirebaseAuth,
  type FirebaseAuthUserSummary,
} from '../firebase/firebaseClient.ts';
import type { PlayerColor } from '../game/types.ts';
import { isNativeApkShell } from '../utils/runtimeEnv.ts';
import {
  buildWebSocketUrl,
  clearActiveRoomSession,
  deriveSharedPreviewOrigin,
  getBuiltInServerUrl,
  getPublicWebUrl,
  getSharedAppServerUrl,
  hasExplicitBackendOverride,
  isPrivateDevPreviewOrigin,
  isShareablePublicOrigin,
  loadActiveRoomSession,
  markActiveRoomSessionClosed,
  type OnlineBackendMode,
  probeOrbitoServerHealth,
  resolveActiveServerOrigin,
  resolveDefaultBackendMode,
  saveActiveRoomSession,
} from '../utils/serverConfig.ts';
import {
  firebaseCancelMatchmaking,
  firebaseCreateRoom,
  firebaseJoinOrQueueMatchmaking,
  firebaseJoinRoom,
  firebaseLeaveRoom,
  firebaseLookupRoom,
  firebaseRequestRematch,
  firebaseSendAction,
  firebaseSendOrbit,
  subscribeFirebaseMatchmaking,
  subscribeFirebaseRoom,
} from './firebaseRoomService.ts';
import type {
  ClientToServerMessage,
  RoomLookupResponse,
  RoomSnapshot,
  ServerToClientMessage,
} from './roomTypes.ts';

export type ConnectingAction = 'create' | 'join' | 'random' | 'reconnect' | null;

export interface OnlineRoomHook {
  backendMode: OnlineBackendMode;
  firebaseAvailable: boolean;
  firebaseUser: FirebaseAuthUserSummary | null;
  authLoading: boolean;
  isProbingSharedServer: boolean;
  sharedPreviewLive: boolean;
  signInWithGoogle: () => Promise<boolean>;
  signOutGoogle: () => Promise<void>;
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  connectingAction: ConnectingAction;
  reconnectAttempt: number;
  room: RoomSnapshot | null;
  mySeat: PlayerColor | null;
  isSearchingRandom: boolean;
  error: string | null;
  notice: string | null;
  shareBaseUrl: string;
  canSharePublicInvite: boolean;
  apkDownloadUrl: string | null;
  activeServerOrigin: string;
  lookupRoom: (code: string) => Promise<RoomLookupResponse>;
  createRoom: (nickname: string) => void;
  joinRoom: (code: string, nickname: string) => void;
  joinRandomMatch: (nickname: string) => void;
  cancelRandomMatch: () => void;
  retryConnection: () => void;
  notifyAppResumed: () => void;
  sendAction: (
    action: { type: 'place'; cell: number } | { type: 'move'; from: number; to: number }
  ) => void;
  sendOrbit: () => void;
  requestRematch: () => void;
  leaveRoom: () => void;
  clearError: () => void;
}

const CONNECT_TIMEOUT_MS = 15000;
const LOOKUP_TIMEOUT_MS = 15000;
const MAX_RECONNECT_ATTEMPTS = 6;
const CLIENT_PING_INTERVAL_MS = 25000;
const PONG_WAIT_TIMEOUT_MS = 7000;

function buildUnreachableErrorMessage(serverOrigin: string): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'You appear to be offline. Reconnect to Wi-Fi or mobile data for online play, or play Pass Phone / VS Bot offline.';
  }
  if (isPrivateDevPreviewOrigin(serverOrigin)) {
    return 'Could not reach the multiplayer server from this preview link. Open the published app URL or check your connection.';
  }
  return 'Could not reach the Orbito match server. Check your internet connection and tap Retry.';
}

export function useOnlineRoom(options?: {
  initialRoomCode?: string | null;
}): OnlineRoomHook {
  const initialRoomCode = options?.initialRoomCode ?? null;

  const [backendMode, setBackendMode] = useState<OnlineBackendMode>(() =>
    resolveDefaultBackendMode()
  );
  const [activeServerOrigin, setActiveServerOrigin] = useState<string>(() =>
    resolveActiveServerOrigin()
  );
  const [isProbingSharedServer, setIsProbingSharedServer] = useState<boolean>(() =>
    Boolean(
      isNativeApkShell() &&
        !getBuiltInServerUrl() &&
        !hasExplicitBackendOverride() &&
        getSharedAppServerUrl()
    )
  );
  const [sharedPreviewLive, setSharedPreviewLive] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] =
    useState<FirebaseAuthUserSummary | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);

  const [connectionState, setConnectionState] =
    useState<OnlineRoomHook['connectionState']>('idle');
  const [connectingAction, setConnectingAction] =
    useState<ConnectingAction>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [mySeat, setMySeat] = useState<PlayerColor | null>(null);
  const [isSearchingRandom, setIsSearchingRandom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shareBaseUrl, setShareBaseUrl] = useState<string>(() => {
    const initialOrigin = resolveActiveServerOrigin();
    return isPrivateDevPreviewOrigin(initialOrigin) ? '' : initialOrigin;
  });
  const [apkDownloadUrl, setApkDownloadUrl] = useState<string | null>(null);

  const backendModeRef = useRef<OnlineBackendMode>(backendMode);
  backendModeRef.current = backendMode;

  const firebaseUserRef = useRef<FirebaseAuthUserSummary | null>(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  const activeServerOriginRef = useRef<string>(activeServerOrigin);
  activeServerOriginRef.current = activeServerOrigin;

  const backendProbePromiseRef = useRef<Promise<{
    mode: OnlineBackendMode;
    origin: string;
  }> | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const firebaseRoomUnsubRef = useRef<(() => void) | null>(null);
  const firebaseMatchUnsubRef = useRef<(() => void) | null>(null);
  const prevFirebaseRoomRef = useRef<RoomSnapshot | null>(null);
  const firebaseLastActionRef = useRef<
    | { kind: 'create'; nickname: string }
    | { kind: 'join'; code: string; nickname: string }
    | { kind: 'random'; nickname: string }
    | null
  >(null);

  const sessionTokenRef = useRef<string | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const mySeatRef = useRef<PlayerColor | null>(null);
  const isViewerRef = useRef<boolean>(false);
  const nicknameRef = useRef<string>('Player');
  const pendingMessagesRef = useRef<ClientToServerMessage[]>([]);
  const lastIntentRef = useRef<ClientToServerMessage | null>(null);
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectArmTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const pongTimeoutRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);
  const firebaseRestoredUidRef = useRef<string | null>(null);
  const firebaseFallbackTriedRef = useRef<string | null>(null);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthLoading(false);
      setFirebaseUser(null);
      return;
    }
    setAuthLoading(true);
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      firebaseUserRef.current = user;
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Auto-detect live shared server for Android APK + check published status on dev preview
  useEffect(() => {
    const sharedUrl = getSharedAppServerUrl();
    if (isNativeApkShell()) {
      if (getBuiltInServerUrl() || hasExplicitBackendOverride() || !sharedUrl) {
        setIsProbingSharedServer(false);
        return;
      }
      let cancelled = false;
      setIsProbingSharedServer(true);
      const probe = probeOrbitoServerHealth(sharedUrl, 2200).then((live) => {
        if (!cancelled) {
          setSharedPreviewLive(live);
          setIsProbingSharedServer(false);
          if (live) {
            backendModeRef.current = 'server';
            activeServerOriginRef.current = sharedUrl;
            setBackendMode('server');
            setActiveServerOrigin(sharedUrl);
            setShareBaseUrl(sharedUrl);
            return { mode: 'server' as const, origin: sharedUrl };
          }
        }
        return {
          mode: backendModeRef.current,
          origin: activeServerOriginRef.current,
        };
      });
      backendProbePromiseRef.current = probe;
      return () => {
        cancelled = true;
      };
    }

    setIsProbingSharedServer(false);
    const currentOrigin = activeServerOriginRef.current;
    if (isPrivateDevPreviewOrigin(currentOrigin)) {
      const candidate = deriveSharedPreviewOrigin(currentOrigin) || sharedUrl;
      if (!candidate) return undefined;
      let cancelled = false;
      const probe = probeOrbitoServerHealth(candidate, 1800).then((live) => {
        if (!cancelled) {
          setSharedPreviewLive(live);
          if (live && !activeCodeRef.current && !wsRef.current) {
            activeServerOriginRef.current = candidate;
            setActiveServerOrigin(candidate);
            setShareBaseUrl(candidate);
          }
        }
        return {
          mode: backendModeRef.current,
          origin: activeServerOriginRef.current,
        };
      });
      backendProbePromiseRef.current = probe;
      return () => {
        cancelled = true;
      };
    }
    return undefined;
  }, []);

  // Sync shareBaseUrl + apkDownloadUrl (never emit private ais-dev- preview URLs in invite links)
  useEffect(() => {
    if (backendMode === 'firebase') {
      setApkDownloadUrl(null);
      const configuredPublic = getPublicWebUrl();
      if (configuredPublic && isShareablePublicOrigin(configuredPublic)) {
        setShareBaseUrl(configuredPublic);
        return;
      }

      if (typeof window !== 'undefined' && !isNativeApkShell()) {
        const origin = window.location.origin.replace(/\/+$/, '');
        if (isPrivateDevPreviewOrigin(origin)) {
          setShareBaseUrl('');
          const derived = deriveSharedPreviewOrigin(origin);
          if (!derived) return;

          let cancelled = false;
          void probeOrbitoServerHealth(derived, 2500).then((live) => {
            if (!cancelled && live) {
              setShareBaseUrl(derived);
              setSharedPreviewLive(true);
            }
          });

          return () => {
            cancelled = true;
          };
        }
        setShareBaseUrl(origin);
        return;
      }

      const sharedUrl = getSharedAppServerUrl();
      setShareBaseUrl(sharedPreviewLive && sharedUrl ? sharedUrl : '');
      return;
    }

    setShareBaseUrl(
      isPrivateDevPreviewOrigin(activeServerOrigin) ? '' : activeServerOrigin
    );
    setApkDownloadUrl(null);
    if (!activeServerOrigin) return;

    let cancelled = false;
    fetch(`${activeServerOrigin}/api/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            shareBaseUrl?: string | null;
            apkDownloadUrl?: string | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          if (data.apkDownloadUrl) {
            setApkDownloadUrl(data.apkDownloadUrl);
          }
          if (!data.shareBaseUrl) return;
          const serverProvided = data.shareBaseUrl.replace(/\/+$/, '');
          if (isPrivateDevPreviewOrigin(serverProvided)) {
            return;
          }
          if (
            isShareablePublicOrigin(serverProvided) ||
            !isPrivateDevPreviewOrigin(activeServerOrigin)
          ) {
            setShareBaseUrl(serverProvided);
          }
        }
      )
      .catch(() => {
        // Keep activeServerOrigin fallback when offline or unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [activeServerOrigin, backendMode, sharedPreviewLive]);

  const clearHeartbeatTimers = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (pongTimeoutRef.current !== null) {
      window.clearTimeout(pongTimeoutRef.current);
      pongTimeoutRef.current = null;
    }
  }, []);

  const clearConnectTimer = useCallback(() => {
    if (connectArmTimerRef.current !== null) {
      window.clearTimeout(connectArmTimerRef.current);
      connectArmTimerRef.current = null;
    }
    if (connectTimerRef.current !== null) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
  }, []);

  const clearFirebaseSubscriptions = useCallback(() => {
    if (firebaseRoomUnsubRef.current) {
      firebaseRoomUnsubRef.current();
      firebaseRoomUnsubRef.current = null;
    }
    if (firebaseMatchUnsubRef.current) {
      firebaseMatchUnsubRef.current();
      firebaseMatchUnsubRef.current = null;
    }
    prevFirebaseRoomRef.current = null;
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  }, []);

  const attachFirebaseRoomListener = useCallback(
    (code: string, uid: string, seatHint: PlayerColor | null) => {
      clearFirebaseSubscriptions();
      activeCodeRef.current = code;
      mySeatRef.current = seatHint;
      isViewerRef.current = seatHint === null;
      if (seatHint !== null) {
        saveActiveRoomSession({
          code,
          sessionToken: uid,
          nickname: nicknameRef.current,
          serverOrigin: 'firebase',
        });
      } else {
        clearActiveRoomSession();
      }

      firebaseRoomUnsubRef.current = subscribeFirebaseRoom(
        code,
        uid,
        (nextRoom, detectedSeat) => {
          if (!nextRoom) {
            clearFirebaseSubscriptions();
            activeCodeRef.current = null;
            mySeatRef.current = null;
            isViewerRef.current = false;
            clearActiveRoomSession();
            setRoom(null);
            setMySeat(null);
            setConnectionState('idle');
            return;
          }

          const resolvedSeat = detectedSeat ?? seatHint;
          mySeatRef.current = resolvedSeat;
          isViewerRef.current = resolvedSeat === null;
          const prevRoom = prevFirebaseRoomRef.current;
          if (prevRoom && resolvedSeat) {
            const oppSeat = resolvedSeat === 'white' ? 'black' : 'white';
            const prevOpp = prevRoom.players[oppSeat];
            const nextOpp = nextRoom.players[oppSeat];

            if (!prevOpp && nextOpp) {
              showNotice(`${nextOpp.nickname} joined the room`);
            } else if (prevOpp && nextOpp) {
              if (prevOpp.connected && !nextOpp.connected) {
                showNotice(`${nextOpp.nickname} left the room`);
              } else if (!prevOpp.connected && nextOpp.connected) {
                showNotice(`${nextOpp.nickname} reconnected`);
              }
            }
          }

          prevFirebaseRoomRef.current = nextRoom;
          setMySeat(resolvedSeat);
          setRoom(nextRoom);
          setConnectionState('connected');
          setConnectingAction(null);
          setError(null);
        },
        (err) => {
          setConnectingAction(null);
          setConnectionState('error');
          setError(
            formatFirebaseError(
              err,
              'Lost live sync with Firebase room. Tap Retry to reconnect.'
            )
          );
        }
      );
    },
    [clearFirebaseSubscriptions, showNotice]
  );

  const trySilentFirebaseGuest = useCallback(async (): Promise<FirebaseAuthUserSummary | null> => {
    if (!isFirebaseConfigured) return null;
    if (firebaseUserRef.current) {
      return firebaseUserRef.current;
    }
    try {
      const guest = await signInFirebaseAsGuest();
      setFirebaseUser(guest);
      firebaseUserRef.current = guest;
      return guest;
    } catch {
      return null;
    }
  }, []);

  const ensureFirebaseSignedIn = useCallback(async (): Promise<FirebaseAuthUserSummary | null> => {
    if (firebaseUserRef.current) {
      return firebaseUserRef.current;
    }
    try {
      const guest = await signInFirebaseAsGuest();
      setFirebaseUser(guest);
      firebaseUserRef.current = guest;
      setError(null);
      return guest;
    } catch (err) {
      setConnectingAction(null);
      setIsSearchingRandom(false);
      setConnectionState('error');
      setError(
        formatFirebaseError(
          err,
          'Could not start a Guest session on the cloud server. Check your connection or tap Use Google ID.'
        )
      );
      return null;
    }
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setError(null);
    const prevUid = firebaseUserRef.current?.uid ?? null;
    try {
      const signedIn = await signInFirebaseWithGoogle();
      if (prevUid && prevUid !== signedIn.uid && activeCodeRef.current) {
        clearFirebaseSubscriptions();
        activeCodeRef.current = null;
        clearActiveRoomSession();
        setRoom(null);
        setMySeat(null);
        setIsSearchingRandom(false);
        setConnectionState('idle');
      }
      setFirebaseUser(signedIn);
      firebaseUserRef.current = signedIn;
      return true;
    } catch (err) {
      setError(
        formatFirebaseError(
          err,
          'Could not sign in with Google ID. You can still play and invite friends as a Guest.'
        )
      );
      return false;
    }
  }, [clearFirebaseSubscriptions]);

  const signOutGoogle = useCallback(async (): Promise<void> => {
    clearFirebaseSubscriptions();
    if (activeCodeRef.current && backendModeRef.current === 'firebase') {
      void firebaseLeaveRoom(activeCodeRef.current);
    }
    void firebaseCancelMatchmaking();
    activeCodeRef.current = null;
    clearActiveRoomSession();
    setRoom(null);
    setMySeat(null);
    setIsSearchingRandom(false);
    setConnectingAction(null);
    setConnectionState('idle');
    await signOutFirebaseUser();
    setFirebaseUser(null);
    firebaseUserRef.current = null;
  }, [clearFirebaseSubscriptions]);

  const connectAndSend = useCallback(
    (initialMsg?: ClientToServerMessage, actionHint?: ConnectingAction) => {
      const serverOrigin = activeServerOriginRef.current;

      if (initialMsg) {
        if (
          initialMsg.type === 'room:create' ||
          initialMsg.type === 'room:join' ||
          initialMsg.type === 'matchmaking:join'
        ) {
          pendingMessagesRef.current = pendingMessagesRef.current.filter(
            (m) =>
              m.type !== 'room:create' &&
              m.type !== 'room:join' &&
              m.type !== 'matchmaking:join'
          );
          lastIntentRef.current = initialMsg;
        }
        pendingMessagesRef.current.push(initialMsg);
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        pendingMessagesRef.current = [];
        setIsSearchingRandom(false);
        setConnectingAction(null);
        setConnectionState('error');
        setError(buildUnreachableErrorMessage(serverOrigin));
        return;
      }

      if (!serverOrigin) {
        pendingMessagesRef.current = [];
        setIsSearchingRandom(false);
        setConnectingAction(null);
        setConnectionState('error');
        setError(buildUnreachableErrorMessage(serverOrigin));
        return;
      }

      const existing = wsRef.current;
      if (existing && existing.readyState === WebSocket.OPEN) {
        manualLeaveRef.current = false;
        setConnectionState('connected');
        if (actionHint) {
          setConnectingAction(actionHint);
          setError(null);
        }
        while (pendingMessagesRef.current.length > 0) {
          const m = pendingMessagesRef.current.shift()!;
          existing.send(JSON.stringify(m));
        }
        return;
      }

      if (existing && existing.readyState === WebSocket.CONNECTING) {
        return;
      }

      manualLeaveRef.current = false;
      const isReconnect = Boolean(
        activeCodeRef.current && (sessionTokenRef.current || isViewerRef.current)
      );
      setConnectionState(isReconnect ? 'reconnecting' : 'connecting');
      setConnectingAction(actionHint ?? (isReconnect ? 'reconnect' : null));

      const wsUrl = buildWebSocketUrl(serverOrigin);

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        pendingMessagesRef.current = [];
        setIsSearchingRandom(false);
        setConnectingAction(null);
        setConnectionState('error');
        setError(buildUnreachableErrorMessage(serverOrigin));
        return;
      }
      wsRef.current = ws;

      let didOpen = false;
      let timedOut = false;

      clearConnectTimer();
      clearHeartbeatTimers();
      connectArmTimerRef.current = window.setTimeout(() => {
        connectArmTimerRef.current = null;
        if (wsRef.current !== ws || ws.readyState !== WebSocket.CONNECTING) return;
        connectTimerRef.current = window.setTimeout(() => {
          connectTimerRef.current = null;
          if (wsRef.current !== ws) return;
          if (ws.readyState === WebSocket.CONNECTING) {
            timedOut = true;
            pendingMessagesRef.current = [];
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              'Connection timed out while reaching the hosted Orbito server. Check your internet signal or server URL and tap Retry.'
            );
            try {
              ws.close();
            } catch {
              // ignore close error
            }
          }
        }, CONNECT_TIMEOUT_MS);
      }, 0);

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        didOpen = true;
        clearConnectTimer();
        reconnectCountRef.current = 0;
        setReconnectAttempt(0);
        setConnectionState('connected');
        setConnectingAction(null);
        setError(null);

        clearHeartbeatTimers();
        pingIntervalRef.current = window.setInterval(() => {
          if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send(JSON.stringify({ type: 'ping' } satisfies ClientToServerMessage));
            if (pongTimeoutRef.current !== null) {
              window.clearTimeout(pongTimeoutRef.current);
            }
            pongTimeoutRef.current = window.setTimeout(() => {
              pongTimeoutRef.current = null;
              if (wsRef.current === ws) {
                try {
                  ws.close();
                } catch {
                  // force reconnect on stalled network
                }
              }
            }, PONG_WAIT_TIMEOUT_MS);
          } catch {
            // handled by onclose
          }
        }, CLIENT_PING_INTERVAL_MS);

        const firstPending = pendingMessagesRef.current[0];
        const firstIsRoomEntry =
          firstPending?.type === 'room:join' ||
          firstPending?.type === 'room:create' ||
          firstPending?.type === 'matchmaking:join';

        if (
          activeCodeRef.current &&
          (sessionTokenRef.current || isViewerRef.current) &&
          !firstIsRoomEntry
        ) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              code: activeCodeRef.current,
              nickname: nicknameRef.current,
              ...(sessionTokenRef.current ? { sessionToken: sessionTokenRef.current } : {}),
            } satisfies ClientToServerMessage)
          );
        }

        while (pendingMessagesRef.current.length > 0) {
          const m = pendingMessagesRef.current.shift()!;
          ws.send(JSON.stringify(m));
        }
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        if (pongTimeoutRef.current !== null) {
          window.clearTimeout(pongTimeoutRef.current);
          pongTimeoutRef.current = null;
        }
        try {
          const data = JSON.parse(String(event.data)) as ServerToClientMessage;
          if (data.type === 'pong') {
            return;
          }
          if (data.type === 'room:joined') {
            activeCodeRef.current = data.code;
            mySeatRef.current = data.seat;
            isViewerRef.current = data.seat === null;
            if (data.seat !== null && data.sessionToken) {
              sessionTokenRef.current = data.sessionToken;
              saveActiveRoomSession({
                code: data.code,
                sessionToken: data.sessionToken,
                nickname: nicknameRef.current,
                serverOrigin: activeServerOriginRef.current,
              });
            } else {
              sessionTokenRef.current = null;
              clearActiveRoomSession();
            }
            setConnectionState('connected');
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setMySeat(data.seat);
            setRoom(data.room);
            setError(null);
          } else if (data.type === 'matchmaking:waiting') {
            setConnectionState('connected');
            setIsSearchingRandom(true);
            setConnectingAction(null);
            setError(null);
          } else if (data.type === 'matchmaking:cancelled') {
            setIsSearchingRandom(false);
            setConnectingAction(null);
          } else if (data.type === 'room:state') {
            setConnectionState('connected');
            setRoom(data.room);
          } else if (data.type === 'room:notice') {
            showNotice(data.message);
          } else if (data.type === 'room:error') {
            const lastJoin =
              lastIntentRef.current?.type === 'room:join' ? lastIntentRef.current : null;
            if (
              lastJoin &&
              data.message.includes('not found') &&
              isFirebaseConfigured &&
              firebaseFallbackTriedRef.current !== lastJoin.code
            ) {
              firebaseFallbackTriedRef.current = lastJoin.code;
              void (async () => {
                const fbUser = await trySilentFirebaseGuest();
                if (!fbUser) return;
                const lookup = await firebaseLookupRoom(lastJoin.code);
                if (!lookup.exists) return;
                manualLeaveRef.current = true;
                wsRef.current?.close();
                wsRef.current = null;
                backendModeRef.current = 'firebase';
                setBackendMode('firebase');
                setError(null);
                setConnectingAction('join');
                setConnectionState('connecting');
                try {
                  const res = await firebaseJoinRoom(lastJoin.code, lastJoin.nickname);
                  setMySeat(res.seat);
                  setRoom(res.room);
                  attachFirebaseRoomListener(res.code, fbUser.uid, res.seat);
                } catch (err) {
                  setConnectingAction(null);
                  setConnectionState('error');
                  setError(
                    formatFirebaseError(err, `Failed to join room ${lastJoin.code}.`)
                  );
                }
              })();
            }
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setError(data.message);
            if (
              data.message.includes('not found') ||
              data.message.includes('no longer exists')
            ) {
              activeCodeRef.current = null;
              sessionTokenRef.current = null;
              mySeatRef.current = null;
              isViewerRef.current = false;
              clearActiveRoomSession();
              setRoom(null);
              setMySeat(null);
            }
          }
        } catch {
          setError('Received an unreadable response from the match server.');
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        clearConnectTimer();
        clearHeartbeatTimers();
        if (!manualLeaveRef.current && !timedOut) {
          setIsSearchingRandom(false);
          setConnectingAction(null);
          if (!activeCodeRef.current) {
            setConnectionState('error');
            setError(buildUnreachableErrorMessage(activeServerOriginRef.current));
          }
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current !== ws) return;
        clearConnectTimer();
        clearHeartbeatTimers();
        wsRef.current = null;
        if (manualLeaveRef.current || timedOut) {
          setIsSearchingRandom(false);
          setConnectingAction(null);
          if (manualLeaveRef.current) setConnectionState('idle');
          return;
        }

        if (activeCodeRef.current && (sessionTokenRef.current || isViewerRef.current)) {
          const nextAttempt = reconnectCountRef.current + 1;
          if (nextAttempt > MAX_RECONNECT_ATTEMPTS) {
            setConnectionState('error');
            setConnectingAction(null);
            setError(
              'Lost connection to the match server after 6 reconnect attempts. Check your network and tap Retry.'
            );
            return;
          }
          reconnectCountRef.current = nextAttempt;
          setReconnectAttempt(nextAttempt);
          setConnectionState('reconnecting');
          setConnectingAction('reconnect');
          if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
          }
          const backoffMs = Math.min(4500, 1200 + nextAttempt * 600);
          reconnectTimerRef.current = window.setTimeout(() => {
            connectAndSend(undefined, 'reconnect');
          }, backoffMs);
        } else {
          pendingMessagesRef.current = [];
          setIsSearchingRandom(false);
          setConnectingAction(null);
          if (!didOpen || (ev.code !== 1000 && ev.code !== 1005)) {
            setConnectionState('error');
            setError(
              (prev) => prev ?? buildUnreachableErrorMessage(activeServerOriginRef.current)
            );
          } else {
            setConnectionState('idle');
          }
        }
      };
    },
    [showNotice, clearConnectTimer, clearHeartbeatTimers]
  );

  const notifyAppResumed = useCallback(() => {
    if (backendModeRef.current === 'firebase') {
      if (activeCodeRef.current && firebaseUserRef.current && !firebaseRoomUnsubRef.current) {
        attachFirebaseRoomListener(
          activeCodeRef.current,
          firebaseUserRef.current.uid,
          mySeatRef.current
        );
      }
      return;
    }

    if (!activeCodeRef.current || (!sessionTokenRef.current && !isViewerRef.current)) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      connectAndSend(undefined, 'reconnect');
      return;
    }
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'ping' } satisfies ClientToServerMessage));
        if (pongTimeoutRef.current !== null) {
          window.clearTimeout(pongTimeoutRef.current);
        }
        pongTimeoutRef.current = window.setTimeout(() => {
          pongTimeoutRef.current = null;
          if (wsRef.current === ws) {
            try {
              ws.close();
            } catch {
              // triggers reconnect
            }
          }
        }, 3500);
      } catch {
        // handled by onclose
      }
    }
  }, [attachFirebaseRoomListener, connectAndSend]);

  // Listen to browser network changes, visibility changes, and tab unload for reconnect recovery
  useEffect(() => {
    const onOnline = () => notifyAppResumed();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        notifyAppResumed();
      }
    };
    const onTabHideOrClose = () => {
      if (backendModeRef.current === 'server' && activeCodeRef.current && sessionTokenRef.current) {
        markActiveRoomSessionClosed();
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onTabHideOrClose);
    window.addEventListener('beforeunload', onTabHideOrClose);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onTabHideOrClose);
      window.removeEventListener('beforeunload', onTabHideOrClose);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [notifyAppResumed]);

  // Restore active WebSocket room session from storage
  useEffect(() => {
    if (backendMode !== 'server') return;
    const saved = loadActiveRoomSession(activeServerOrigin);
    if (!saved) return;
    if (initialRoomCode && initialRoomCode !== saved.code) return;
    if (wsRef.current) return;
    nicknameRef.current = saved.nickname;
    activeCodeRef.current = saved.code;
    sessionTokenRef.current = saved.sessionToken;
    connectAndSend(
      {
        type: 'room:join',
        code: saved.code,
        nickname: saved.nickname,
        sessionToken: saved.sessionToken,
      },
      'reconnect'
    );
  }, [backendMode, activeServerOrigin, initialRoomCode, connectAndSend]);

  // Restore active Firebase room session after refresh when auth settles
  useEffect(() => {
    if (backendMode !== 'firebase' || authLoading || !firebaseUser) return;
    if (firebaseRestoredUidRef.current === firebaseUser.uid) return;
    firebaseRestoredUidRef.current = firebaseUser.uid;
    const saved = loadActiveRoomSession('firebase');
    if (!saved) return;
    if (initialRoomCode && initialRoomCode !== saved.code) return;
    if (activeCodeRef.current) return;

    nicknameRef.current = saved.nickname;
    setConnectionState('reconnecting');
    setConnectingAction('reconnect');
    void firebaseJoinRoom(saved.code, saved.nickname)
      .then((res) => {
        if (backendModeRef.current !== 'firebase') return;
        setMySeat(res.seat);
        setRoom(res.room);
        attachFirebaseRoomListener(res.code, firebaseUser.uid, res.seat);
      })
      .catch(() => {
        clearActiveRoomSession();
        setConnectingAction(null);
        setConnectionState('idle');
      });
  }, [
    backendMode,
    authLoading,
    firebaseUser,
    initialRoomCode,
    attachFirebaseRoomListener,
  ]);

  const resetAllConnections = useCallback(() => {
    manualLeaveRef.current = true;
    clearConnectTimer();
    clearHeartbeatTimers();
    clearFirebaseSubscriptions();
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    activeCodeRef.current = null;
    sessionTokenRef.current = null;
    mySeatRef.current = null;
    isViewerRef.current = false;
    pendingMessagesRef.current = [];
    lastIntentRef.current = null;
    firebaseLastActionRef.current = null;
    clearActiveRoomSession();
    setIsSearchingRandom(false);
    setConnectingAction(null);
    setReconnectAttempt(0);
    reconnectCountRef.current = 0;
    setRoom(null);
    setMySeat(null);
    setError(null);
    setNotice(null);
    setConnectionState('idle');
  }, [clearConnectTimer, clearFirebaseSubscriptions, clearHeartbeatTimers]);

  const lookupRoom = useCallback(
    async (code: string): Promise<RoomLookupResponse> => {
      if (backendProbePromiseRef.current) {
        await backendProbePromiseRef.current.catch(() => undefined);
      }
      const cleanCode = code.trim().toUpperCase();
      if (backendModeRef.current === 'firebase') {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return {
            exists: false,
            code: cleanCode,
            reason: 'You appear to be offline. Reconnect to check this room.',
          };
        }
        const sharedCandidate = getBuiltInServerUrl() || getSharedAppServerUrl();
        const user = await ensureFirebaseSignedIn();
        if (!user) {
          if (sharedCandidate && (await probeOrbitoServerHealth(sharedCandidate, 1800))) {
            try {
              const sRes = await fetch(
                `${sharedCandidate}/api/rooms/${encodeURIComponent(cleanCode)}`
              );
              if (sRes.ok && (sRes.headers.get('content-type') || '').includes('application/json')) {
                const sData = (await sRes.json()) as RoomLookupResponse;
                if (sData.exists) {
                  backendModeRef.current = 'server';
                  activeServerOriginRef.current = sharedCandidate;
                  setBackendMode('server');
                  setActiveServerOrigin(sharedCandidate);
                  setError(null);
                  setConnectionState('idle');
                  return sData;
                }
              }
            } catch {
              // ignore shared server fallback probe failure
            }
          }
          return {
            exists: false,
            code: cleanCode,
            reason: 'Could not connect to the cloud server as Guest.',
          };
        }
        return firebaseLookupRoom(cleanCode);
      }

      const serverOrigin = activeServerOriginRef.current;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return {
          exists: false,
          code: cleanCode,
          reason: 'You appear to be offline. Reconnect to check this room.',
        };
      }

      if (!serverOrigin) {
        return {
          exists: false,
          code: cleanCode,
          reason: buildUnreachableErrorMessage(serverOrigin),
        };
      }

      const controller = new AbortController();
      let timeoutId: number | null = null;
      const armTimerId = window.setTimeout(() => {
        timeoutId = window.setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
      }, 0);

      try {
        const res = await fetch(`${serverOrigin}/api/rooms/${encodeURIComponent(cleanCode)}`, {
          signal: controller.signal,
        });
        window.clearTimeout(armTimerId);
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (!res.ok) {
          return {
            exists: false,
            code: cleanCode,
            reason: `Server returned status ${res.status} while checking room ${cleanCode}.`,
          };
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          return {
            exists: false,
            code: cleanCode,
            reason: `Room lookup returned an unexpected response while checking ${cleanCode}. Tap Retry or open the published app URL.`,
          };
        }
        const data = (await res.json()) as RoomLookupResponse;
        if (!data.exists && isFirebaseConfigured) {
          const fbUser = await trySilentFirebaseGuest();
          if (fbUser) {
            const fbRes = await firebaseLookupRoom(cleanCode);
            if (fbRes.exists) {
              backendModeRef.current = 'firebase';
              setBackendMode('firebase');
              return fbRes;
            }
          }
        }
        return data;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {
            exists: false,
            code: cleanCode,
            reason: `Timed out checking room ${cleanCode}. Tap Retry or Join directly below.`,
          };
        }
        return {
          exists: false,
          code: cleanCode,
          reason: buildUnreachableErrorMessage(serverOrigin),
        };
      } finally {
        window.clearTimeout(armTimerId);
        if (timeoutId !== null) window.clearTimeout(timeoutId);
      }
    },
    [ensureFirebaseSignedIn, trySilentFirebaseGuest]
  );

  const createRoom = useCallback(
    (nickname: string) => {
      const cleanName = nickname.trim() || 'Player 1';
      nicknameRef.current = cleanName;
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
      mySeatRef.current = null;
      isViewerRef.current = false;
      clearActiveRoomSession();
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setIsSearchingRandom(false);
      setError(null);
      setConnectionState('connecting');
      setConnectingAction('create');

      void (async () => {
        if (backendProbePromiseRef.current) {
          await backendProbePromiseRef.current.catch(() => undefined);
        }

        if (backendModeRef.current === 'firebase') {
          firebaseLastActionRef.current = { kind: 'create', nickname: cleanName };
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              'You appear to be offline. Reconnect to Wi-Fi or mobile data for online play.'
            );
            return;
          }
          const user = await ensureFirebaseSignedIn();
          if (!user || backendModeRef.current !== 'firebase') return;
          try {
            const res = await firebaseCreateRoom(cleanName);
            if (backendModeRef.current !== 'firebase') return;
            setMySeat(res.seat);
            setRoom(res.room);
            attachFirebaseRoomListener(res.code, user.uid, res.seat);
          } catch (err) {
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              formatFirebaseError(err, 'Could not create Firebase room.')
            );
          }
          return;
        }

        connectAndSend({ type: 'room:create', nickname: cleanName }, 'create');
      })();
    },
    [attachFirebaseRoomListener, connectAndSend, ensureFirebaseSignedIn]
  );

  const joinRoom = useCallback(
    (code: string, nickname: string) => {
      const cleanCode = code.trim().toUpperCase();
      const cleanName = nickname.trim() || 'Player 2';
      nicknameRef.current = cleanName;
      firebaseFallbackTriedRef.current = null;
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setIsSearchingRandom(false);
      setError(null);
      setConnectionState('connecting');
      setConnectingAction('join');

      void (async () => {
        if (backendProbePromiseRef.current) {
          await backendProbePromiseRef.current.catch(() => undefined);
        }

        if (backendModeRef.current === 'firebase') {
          firebaseLastActionRef.current = {
            kind: 'join',
            code: cleanCode,
            nickname: cleanName,
          };
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              'You appear to be offline. Reconnect to Wi-Fi or mobile data to join this room.'
            );
            return;
          }
          const user = await ensureFirebaseSignedIn();
          if (!user || backendModeRef.current !== 'firebase') return;
          try {
            const res = await firebaseJoinRoom(cleanCode, cleanName);
            if (backendModeRef.current !== 'firebase') return;
            setMySeat(res.seat);
            setRoom(res.room);
            attachFirebaseRoomListener(res.code, user.uid, res.seat);
          } catch (err) {
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              formatFirebaseError(err, `Failed to join room ${cleanCode}.`)
            );
          }
          return;
        }

        const saved = loadActiveRoomSession(activeServerOriginRef.current);
        const tokenForRoom =
          activeCodeRef.current === cleanCode
            ? sessionTokenRef.current ?? undefined
            : saved?.code === cleanCode
              ? saved.sessionToken
              : undefined;

        connectAndSend(
          {
            type: 'room:join',
            code: cleanCode,
            nickname: cleanName,
            sessionToken: tokenForRoom,
          },
          'join'
        );
      })();
    },
    [attachFirebaseRoomListener, connectAndSend, ensureFirebaseSignedIn]
  );

  const joinRandomMatch = useCallback(
    (nickname: string) => {
      const cleanName = nickname.trim() || 'Player 1';
      nicknameRef.current = cleanName;
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
      mySeatRef.current = null;
      isViewerRef.current = false;
      clearActiveRoomSession();
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setRoom(null);
      setMySeat(null);
      setError(null);
      setIsSearchingRandom(true);
      setConnectionState('connecting');
      setConnectingAction('random');

      void (async () => {
        if (backendProbePromiseRef.current) {
          await backendProbePromiseRef.current.catch(() => undefined);
        }

        if (backendModeRef.current === 'firebase') {
          firebaseLastActionRef.current = { kind: 'random', nickname: cleanName };
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              'You appear to be offline. Connect to internet for VS Online or play VS Bot offline.'
            );
            return;
          }
          const user = await ensureFirebaseSignedIn();
          if (!user || backendModeRef.current !== 'firebase') return;
          try {
            clearFirebaseSubscriptions();
            const res = await firebaseJoinOrQueueMatchmaking(cleanName);
            if (backendModeRef.current !== 'firebase') return;

            if (res.matched) {
              setIsSearchingRandom(false);
              setMySeat(res.seat);
              setRoom(res.room);
              attachFirebaseRoomListener(res.code, user.uid, res.seat);
              return;
            }

            setConnectionState('connected');
            setConnectingAction(null);
            firebaseMatchUnsubRef.current = subscribeFirebaseMatchmaking(
              user.uid,
              (matchedCode) => {
                if (firebaseMatchUnsubRef.current) {
                  firebaseMatchUnsubRef.current();
                  firebaseMatchUnsubRef.current = null;
                }
                void firebaseCancelMatchmaking();
                setIsSearchingRandom(false);
                attachFirebaseRoomListener(matchedCode, user.uid, 'white');
              },
              (err) => {
                setIsSearchingRandom(false);
                setConnectingAction(null);
                setConnectionState('error');
                setError(
                  formatFirebaseError(err, 'Matchmaking connection failed.')
                );
              }
            );
          } catch (err) {
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setConnectionState('error');
            setError(
              formatFirebaseError(err, 'Could not start Firebase matchmaking.')
            );
          }
          return;
        }

        connectAndSend({ type: 'matchmaking:join', nickname: cleanName }, 'random');
      })();
    },
    [
      attachFirebaseRoomListener,
      clearFirebaseSubscriptions,
      connectAndSend,
      ensureFirebaseSignedIn,
    ]
  );

  const cancelRandomMatch = useCallback(() => {
    clearConnectTimer();
    setIsSearchingRandom(false);
    setConnectingAction(null);

    if (backendModeRef.current === 'firebase') {
      if (firebaseMatchUnsubRef.current) {
        firebaseMatchUnsubRef.current();
        firebaseMatchUnsubRef.current = null;
      }
      void firebaseCancelMatchmaking();
      if (!activeCodeRef.current) {
        setConnectionState('idle');
      }
      return;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'matchmaking:cancel' } satisfies ClientToServerMessage));
    }
    if (!activeCodeRef.current) {
      manualLeaveRef.current = true;
      clearHeartbeatTimers();
      ws?.close();
      wsRef.current = null;
      setConnectionState('idle');
    }
  }, [clearConnectTimer, clearHeartbeatTimers]);

  const retryConnection = useCallback(() => {
    setError(null);
    reconnectCountRef.current = 0;
    setReconnectAttempt(0);

    if (backendModeRef.current === 'firebase') {
      const code = activeCodeRef.current;
      const user = firebaseUserRef.current;
      if (code && user) {
        attachFirebaseRoomListener(code, user.uid, null);
        return;
      }
      const last = firebaseLastActionRef.current;
      if (last?.kind === 'create') {
        createRoom(last.nickname);
      } else if (last?.kind === 'join') {
        joinRoom(last.code, last.nickname);
      } else if (last?.kind === 'random') {
        joinRandomMatch(last.nickname);
      }
      return;
    }

    if (activeCodeRef.current && (sessionTokenRef.current || isViewerRef.current)) {
      connectAndSend(undefined, 'reconnect');
    } else if (lastIntentRef.current) {
      const intent = lastIntentRef.current;
      const hint: ConnectingAction =
        intent.type === 'room:create'
          ? 'create'
          : intent.type === 'room:join'
            ? 'join'
            : 'random';
      if (intent.type === 'matchmaking:join') {
        setIsSearchingRandom(true);
      }
      connectAndSend(intent, hint);
    }
  }, [
    attachFirebaseRoomListener,
    connectAndSend,
    createRoom,
    joinRandomMatch,
    joinRoom,
  ]);

  const sendAction = useCallback(
    (action: { type: 'place'; cell: number } | { type: 'move'; from: number; to: number }) => {
      if (!activeCodeRef.current || !mySeatRef.current) return;
      if (backendModeRef.current === 'firebase') {
        void firebaseSendAction(activeCodeRef.current, action).catch((err) => {
          setError(formatFirebaseError(err, 'Could not apply move.'));
        });
        return;
      }
      connectAndSend({ type: 'room:action', code: activeCodeRef.current, action });
    },
    [connectAndSend]
  );

  const sendOrbit = useCallback(() => {
    if (!activeCodeRef.current || !mySeatRef.current) return;
    if (backendModeRef.current === 'firebase') {
      void firebaseSendOrbit(activeCodeRef.current).catch((err) => {
        setError(formatFirebaseError(err, 'Could not apply Orbit.'));
      });
      return;
    }
    connectAndSend({ type: 'room:orbit', code: activeCodeRef.current });
  }, [connectAndSend]);

  const requestRematch = useCallback(() => {
    if (!activeCodeRef.current || !mySeatRef.current) return;
    if (backendModeRef.current === 'firebase') {
      void firebaseRequestRematch(activeCodeRef.current).catch((err) => {
        setError(formatFirebaseError(err, 'Could not request rematch.'));
      });
      return;
    }
    connectAndSend({ type: 'room:rematch', code: activeCodeRef.current });
  }, [connectAndSend]);

  const leaveRoom = useCallback(() => {
    if (backendModeRef.current === 'firebase') {
      if (activeCodeRef.current) {
        void firebaseLeaveRoom(activeCodeRef.current);
      }
      void firebaseCancelMatchmaking();
      resetAllConnections();
      return;
    }

    manualLeaveRef.current = true;
    clearConnectTimer();
    clearHeartbeatTimers();
    setIsSearchingRandom(false);
    setConnectingAction(null);
    reconnectCountRef.current = 0;
    setReconnectAttempt(0);
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && activeCodeRef.current) {
      ws.send(JSON.stringify({ type: 'room:leave', code: activeCodeRef.current }));
    }
    ws?.close();
    wsRef.current = null;
    activeCodeRef.current = null;
    sessionTokenRef.current = null;
    mySeatRef.current = null;
    isViewerRef.current = false;
    clearActiveRoomSession();
    pendingMessagesRef.current = [];
    lastIntentRef.current = null;
    setRoom(null);
    setMySeat(null);
    setError(null);
    setNotice(null);
    setConnectionState('idle');
  }, [clearConnectTimer, clearHeartbeatTimers, resetAllConnections]);

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      clearConnectTimer();
      clearHeartbeatTimers();
      clearFirebaseSubscriptions();
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
      pendingMessagesRef.current = [];
    };
  }, [clearConnectTimer, clearFirebaseSubscriptions, clearHeartbeatTimers]);

  const clearError = useCallback(() => {
    setError(null);
    setConnectionState((prev) => (prev === 'error' ? 'idle' : prev));
  }, []);

  const canSharePublicInvite = useMemo(
    () => isShareablePublicOrigin(shareBaseUrl),
    [shareBaseUrl]
  );

  return useMemo(
    () => ({
      backendMode,
      firebaseAvailable: isFirebaseConfigured,
      firebaseUser,
      authLoading,
      isProbingSharedServer,
      sharedPreviewLive,
      signInWithGoogle,
      signOutGoogle,
      connectionState,
      connectingAction,
      reconnectAttempt,
      room,
      mySeat,
      isSearchingRandom,
      error,
      notice,
      shareBaseUrl,
      canSharePublicInvite,
      apkDownloadUrl,
      activeServerOrigin,
      lookupRoom,
      createRoom,
      joinRoom,
      joinRandomMatch,
      cancelRandomMatch,
      retryConnection,
      notifyAppResumed,
      sendAction,
      sendOrbit,
      requestRematch,
      leaveRoom,
      clearError,
    }),
    [
      backendMode,
      firebaseUser,
      authLoading,
      isProbingSharedServer,
      sharedPreviewLive,
      signInWithGoogle,
      signOutGoogle,
      connectionState,
      connectingAction,
      reconnectAttempt,
      room,
      mySeat,
      isSearchingRandom,
      error,
      notice,
      shareBaseUrl,
      canSharePublicInvite,
      apkDownloadUrl,
      activeServerOrigin,
      lookupRoom,
      createRoom,
      joinRoom,
      joinRandomMatch,
      cancelRandomMatch,
      retryConnection,
      notifyAppResumed,
      sendAction,
      sendOrbit,
      requestRematch,
      leaveRoom,
      clearError,
    ]
  );
}
