import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerColor } from '../game/types.ts';
import { isNativeApkShell } from '../utils/runtimeEnv.ts';
import {
  clearActiveRoomSession,
  getBuiltInServerUrl,
  isPrivateDevPreviewOrigin,
  loadActiveRoomSession,
  loadSavedServerUrl,
  normalizeServerUrl,
  resolveActiveServerOrigin,
  saveActiveRoomSession,
  saveCustomServerUrl,
} from '../utils/serverConfig.ts';
import type {
  ClientToServerMessage,
  RoomLookupResponse,
  RoomSnapshot,
  ServerToClientMessage,
} from './roomTypes.ts';

export type ConnectingAction = 'create' | 'join' | 'random' | 'reconnect' | null;

export interface OnlineRoomHook {
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  connectingAction: ConnectingAction;
  reconnectAttempt: number;
  room: RoomSnapshot | null;
  mySeat: PlayerColor | null;
  isSearchingRandom: boolean;
  error: string | null;
  notice: string | null;
  shareBaseUrl: string;
  activeServerOrigin: string;
  isCustomServer: boolean;
  setCustomServerUrl: (rawUrl: string | null) => {
    ok: boolean;
    origin: string;
    error?: string;
  };
  lookupRoom: (code: string) => Promise<RoomLookupResponse>;
  createRoom: (nickname: string) => void;
  joinRoom: (code: string, nickname: string) => void;
  joinRandomMatch: (nickname: string) => void;
  cancelRandomMatch: () => void;
  retryConnection: () => void;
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

function buildUnreachableErrorMessage(serverOrigin: string): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'You appear to be offline. Reconnect to Wi-Fi or mobile data for online play, or play Pass Phone / VS Bot offline.';
  }
  if (!serverOrigin && isNativeApkShell()) {
    return 'No Hosted Server URL is configured in this APK yet. Set your hosted server URL in Settings or below to create or join rooms.';
  }
  if (isPrivateDevPreviewOrigin(serverOrigin)) {
    return 'Could not reach the private preview server. Connect to your public hosted server URL so both you and your friend can join.';
  }
  return 'Could not reach the Orbito game server. Check your internet connection or hosted server URL and tap Retry.';
}

export function useOnlineRoom(options?: {
  initialRoomCode?: string | null;
}): OnlineRoomHook {
  const initialRoomCode = options?.initialRoomCode ?? null;

  const [activeServerOrigin, setActiveServerOrigin] = useState<string>(() =>
    resolveActiveServerOrigin()
  );
  const [isCustomServer, setIsCustomServer] = useState<boolean>(() =>
    Boolean(loadSavedServerUrl())
  );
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
  const [shareBaseUrl, setShareBaseUrl] = useState<string>(() =>
    resolveActiveServerOrigin()
  );

  const activeServerOriginRef = useRef<string>(activeServerOrigin);
  activeServerOriginRef.current = activeServerOrigin;

  const wsRef = useRef<WebSocket | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const nicknameRef = useRef<string>('Player');
  const pendingMessagesRef = useRef<ClientToServerMessage[]>([]);
  const lastIntentRef = useRef<ClientToServerMessage | null>(null);
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectArmTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);

  // Sync shareBaseUrl with activeServerOrigin and server /api/config
  useEffect(() => {
    setShareBaseUrl(activeServerOrigin);
    if (!activeServerOrigin) return;

    let cancelled = false;
    fetch(`${activeServerOrigin}/api/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { shareBaseUrl?: string | null } | null) => {
        if (cancelled || !data?.shareBaseUrl) return;
        const serverProvided = data.shareBaseUrl.replace(/\/+$/, '');
        // Never downgrade a public hosted server URL to a private dev preview link
        if (
          !isPrivateDevPreviewOrigin(activeServerOrigin) &&
          isPrivateDevPreviewOrigin(serverProvided)
        ) {
          return;
        }
        // Always prefer non-preview server-configured share URL over localhost/preview/APK origin
        if (
          !isPrivateDevPreviewOrigin(serverProvided) ||
          isPrivateDevPreviewOrigin(activeServerOrigin)
        ) {
          setShareBaseUrl(serverProvided);
        }
      })
      .catch(() => {
        // Keep activeServerOrigin fallback when offline or unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [activeServerOrigin]);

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

  const connectAndSend = useCallback(
    (initialMsg?: ClientToServerMessage, actionHint?: ConnectingAction) => {
      const serverOrigin = activeServerOriginRef.current;

      if (initialMsg) {
        pendingMessagesRef.current.push(initialMsg);
        if (
          initialMsg.type === 'room:create' ||
          initialMsg.type === 'room:join' ||
          initialMsg.type === 'matchmaking:join'
        ) {
          lastIntentRef.current = initialMsg;
        }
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
      const isReconnect = Boolean(activeCodeRef.current && sessionTokenRef.current);
      setConnectionState(isReconnect ? 'reconnecting' : 'connecting');
      setConnectingAction(actionHint ?? (isReconnect ? 'reconnect' : null));

      const wsUrl = `${serverOrigin.replace(/^http/i, 'ws')}/ws`;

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

        if (
          activeCodeRef.current &&
          sessionTokenRef.current &&
          pendingMessagesRef.current.length === 0
        ) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              code: activeCodeRef.current,
              nickname: nicknameRef.current,
              sessionToken: sessionTokenRef.current,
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
        try {
          const data = JSON.parse(String(event.data)) as ServerToClientMessage;
          if (data.type === 'room:joined') {
            activeCodeRef.current = data.code;
            sessionTokenRef.current = data.sessionToken;
            saveActiveRoomSession({
              code: data.code,
              sessionToken: data.sessionToken,
              nickname: nicknameRef.current,
              serverOrigin: activeServerOriginRef.current,
            });
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setMySeat(data.seat);
            setRoom(data.room);
            setError(null);
          } else if (data.type === 'matchmaking:waiting') {
            setIsSearchingRandom(true);
            setConnectingAction(null);
            setError(null);
          } else if (data.type === 'matchmaking:cancelled') {
            setIsSearchingRandom(false);
            setConnectingAction(null);
          } else if (data.type === 'room:state') {
            setRoom(data.room);
          } else if (data.type === 'room:notice') {
            showNotice(data.message);
          } else if (data.type === 'room:error') {
            setIsSearchingRandom(false);
            setConnectingAction(null);
            setError(data.message);
            if (
              data.message.includes('not found') ||
              data.message.includes('no longer exists')
            ) {
              activeCodeRef.current = null;
              sessionTokenRef.current = null;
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
        if (!manualLeaveRef.current && !timedOut) {
          setIsSearchingRandom(false);
          setConnectingAction(null);
          setConnectionState('error');
          setError(buildUnreachableErrorMessage(activeServerOriginRef.current));
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current !== ws) return;
        clearConnectTimer();
        wsRef.current = null;
        if (manualLeaveRef.current || timedOut) {
          setIsSearchingRandom(false);
          setConnectingAction(null);
          if (manualLeaveRef.current) setConnectionState('idle');
          return;
        }

        if (activeCodeRef.current && sessionTokenRef.current) {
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
          reconnectTimerRef.current = window.setTimeout(() => {
            connectAndSend(undefined, 'reconnect');
          }, 1800);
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
    [showNotice, clearConnectTimer]
  );

  // Restore active room session from sessionStorage across accidental page refreshes
  useEffect(() => {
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
  }, [activeServerOrigin, initialRoomCode, connectAndSend]);

  const setCustomServerUrl = useCallback(
    (rawUrl: string | null) => {
      if (!rawUrl || !rawUrl.trim()) {
        saveCustomServerUrl(null);
        const nextOrigin = resolveActiveServerOrigin();
        activeServerOriginRef.current = nextOrigin;
        setActiveServerOrigin(nextOrigin);
        setIsCustomServer(false);
        setShareBaseUrl(nextOrigin);
        setError(null);
        if (wsRef.current) {
          manualLeaveRef.current = true;
          wsRef.current.close();
          wsRef.current = null;
        }
        activeCodeRef.current = null;
        sessionTokenRef.current = null;
        clearActiveRoomSession();
        setRoom(null);
        setMySeat(null);
        setConnectionState('idle');
        return { ok: true, origin: nextOrigin };
      }

      const normalized = normalizeServerUrl(rawUrl);
      if (normalized.error || !normalized.url) {
        return {
          ok: false,
          origin: activeServerOriginRef.current,
          error: normalized.error ?? 'Invalid server URL.',
        };
      }

      const builtIn = getBuiltInServerUrl();
      if (builtIn && normalized.url === builtIn) {
        saveCustomServerUrl(null);
        setIsCustomServer(false);
      } else {
        saveCustomServerUrl(normalized.url);
        setIsCustomServer(true);
      }

      const nextOrigin = resolveActiveServerOrigin();
      activeServerOriginRef.current = nextOrigin;
      setActiveServerOrigin(nextOrigin);
      setShareBaseUrl(nextOrigin);
      setError(null);
      if (wsRef.current) {
        manualLeaveRef.current = true;
        wsRef.current.close();
        wsRef.current = null;
      }
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
      clearActiveRoomSession();
      setRoom(null);
      setMySeat(null);
      setConnectionState('idle');
      return { ok: true, origin: nextOrigin };
    },
    []
  );

  const lookupRoom = useCallback(async (code: string): Promise<RoomLookupResponse> => {
    const cleanCode = code.trim().toUpperCase();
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
      const data = (await res.json()) as RoomLookupResponse;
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
  }, []);

  const createRoom = useCallback(
    (nickname: string) => {
      const cleanName = nickname.trim() || 'Player 1';
      nicknameRef.current = cleanName;
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
      clearActiveRoomSession();
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setIsSearchingRandom(false);
      setError(null);
      connectAndSend({ type: 'room:create', nickname: cleanName }, 'create');
    },
    [connectAndSend]
  );

  const joinRoom = useCallback(
    (code: string, nickname: string) => {
      const cleanCode = code.trim().toUpperCase();
      const cleanName = nickname.trim() || 'Player 2';
      nicknameRef.current = cleanName;
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setIsSearchingRandom(false);
      setError(null);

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
    },
    [connectAndSend]
  );

  const joinRandomMatch = useCallback(
    (nickname: string) => {
      const cleanName = nickname.trim() || 'Player 1';
      nicknameRef.current = cleanName;
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
      clearActiveRoomSession();
      reconnectCountRef.current = 0;
      setReconnectAttempt(0);
      setRoom(null);
      setMySeat(null);
      setError(null);
      setIsSearchingRandom(true);
      connectAndSend({ type: 'matchmaking:join', nickname: cleanName }, 'random');
    },
    [connectAndSend]
  );

  const cancelRandomMatch = useCallback(() => {
    clearConnectTimer();
    setIsSearchingRandom(false);
    setConnectingAction(null);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'matchmaking:cancel' } satisfies ClientToServerMessage));
    }
    if (!activeCodeRef.current) {
      manualLeaveRef.current = true;
      ws?.close();
      wsRef.current = null;
      setConnectionState('idle');
    }
  }, [clearConnectTimer]);

  const retryConnection = useCallback(() => {
    setError(null);
    reconnectCountRef.current = 0;
    setReconnectAttempt(0);
    if (activeCodeRef.current && sessionTokenRef.current) {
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
  }, [connectAndSend]);

  const sendAction = useCallback(
    (action: { type: 'place'; cell: number } | { type: 'move'; from: number; to: number }) => {
      if (!activeCodeRef.current) return;
      connectAndSend({ type: 'room:action', code: activeCodeRef.current, action });
    },
    [connectAndSend]
  );

  const sendOrbit = useCallback(() => {
    if (!activeCodeRef.current) return;
    connectAndSend({ type: 'room:orbit', code: activeCodeRef.current });
  }, [connectAndSend]);

  const requestRematch = useCallback(() => {
    if (!activeCodeRef.current) return;
    connectAndSend({ type: 'room:rematch', code: activeCodeRef.current });
  }, [connectAndSend]);

  const leaveRoom = useCallback(() => {
    manualLeaveRef.current = true;
    clearConnectTimer();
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
    clearActiveRoomSession();
    pendingMessagesRef.current = [];
    lastIntentRef.current = null;
    setRoom(null);
    setMySeat(null);
    setError(null);
    setNotice(null);
    setConnectionState('idle');
  }, [clearConnectTimer]);

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      clearConnectTimer();
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
      pendingMessagesRef.current = [];
    };
  }, [clearConnectTimer]);

  const clearError = useCallback(() => {
    setError(null);
    setConnectionState((prev) => (prev === 'error' ? 'idle' : prev));
  }, []);

  return useMemo(
    () => ({
      connectionState,
      connectingAction,
      reconnectAttempt,
      room,
      mySeat,
      isSearchingRandom,
      error,
      notice,
      shareBaseUrl,
      activeServerOrigin,
      isCustomServer,
      setCustomServerUrl,
      lookupRoom,
      createRoom,
      joinRoom,
      joinRandomMatch,
      cancelRandomMatch,
      retryConnection,
      sendAction,
      sendOrbit,
      requestRematch,
      leaveRoom,
      clearError,
    }),
    [
      connectionState,
      connectingAction,
      reconnectAttempt,
      room,
      mySeat,
      isSearchingRandom,
      error,
      notice,
      shareBaseUrl,
      activeServerOrigin,
      isCustomServer,
      setCustomServerUrl,
      lookupRoom,
      createRoom,
      joinRoom,
      joinRandomMatch,
      cancelRandomMatch,
      retryConnection,
      sendAction,
      sendOrbit,
      requestRematch,
      leaveRoom,
      clearError,
    ]
  );
}
