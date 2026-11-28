import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerColor } from '../game/types.ts';
import { isNativeApkShell } from '../utils/runtimeEnv.ts';
import type {
  ClientToServerMessage,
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

const CONNECT_TIMEOUT_MS = 8000;
const MAX_RECONNECT_ATTEMPTS = 6;

function buildUnreachableErrorMessage(configuredServerUrl: string): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'You appear to be offline. Reconnect to Wi-Fi or mobile data for online play, or play Pass Phone / VS Bot offline.';
  }
  if (isNativeApkShell() && !configuredServerUrl) {
    return 'This standalone APK was built without an online server URL (VITE_SERVER_URL). Play Pass Phone or VS Bot offline, or use a hosted build for online play.';
  }
  return 'Could not reach the Orbito game server. Check your internet connection or try again in a moment.';
}

export function useOnlineRoom(): OnlineRoomHook {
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

  const configuredServerUrl =
    (import.meta.env.VITE_SERVER_URL as string | undefined)
      ?.trim()
      .replace(/\/+$/, '') || '';

  const [shareBaseUrl, setShareBaseUrl] = useState<string>(() => {
    if (configuredServerUrl) return configuredServerUrl;
    return typeof window !== 'undefined' ? window.location.origin : '';
  });

  const wsRef = useRef<WebSocket | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const nicknameRef = useRef<string>('Player');
  const pendingMessagesRef = useRef<ClientToServerMessage[]>([]);
  const lastIntentRef = useRef<ClientToServerMessage | null>(null);
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const reconnectCountRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${configuredServerUrl}/api/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { shareBaseUrl?: string | null } | null) => {
        if (cancelled || !data?.shareBaseUrl) return;
        const origin = window.location.origin;
        if (
          configuredServerUrl ||
          origin.includes('localhost') ||
          origin.includes('127.0.0.1') ||
          origin.startsWith('capacitor://') ||
          origin.startsWith('file://')
        ) {
          setShareBaseUrl(data.shareBaseUrl);
        } else {
          setShareBaseUrl(origin);
        }
      })
      .catch(() => {
        // Offline or standalone APK fallback keeps initial shareBaseUrl
      });
    return () => {
      cancelled = true;
    };
  }, [configuredServerUrl]);

  const clearConnectTimer = useCallback(() => {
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
        setError(buildUnreachableErrorMessage(configuredServerUrl));
        return;
      }

      if (isNativeApkShell() && !configuredServerUrl) {
        pendingMessagesRef.current = [];
        setIsSearchingRandom(false);
        setConnectingAction(null);
        setConnectionState('error');
        setError(buildUnreachableErrorMessage(configuredServerUrl));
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

      let wsUrl: string;
      if (configuredServerUrl) {
        wsUrl = `${configuredServerUrl.replace(/^http/i, 'ws')}/ws`;
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/ws`;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        pendingMessagesRef.current = [];
        setIsSearchingRandom(false);
        setConnectingAction(null);
        setConnectionState('error');
        setError(buildUnreachableErrorMessage(configuredServerUrl));
        return;
      }
      wsRef.current = ws;

      let didOpen = false;
      let timedOut = false;

      clearConnectTimer();
      connectTimerRef.current = window.setTimeout(() => {
        connectTimerRef.current = null;
        if (ws.readyState === WebSocket.CONNECTING) {
          timedOut = true;
          pendingMessagesRef.current = [];
          setIsSearchingRandom(false);
          setConnectingAction(null);
          setConnectionState('error');
          setError(
            'Connection timed out while reaching the Orbito server. Check your internet signal and tap Retry.'
          );
          try {
            ws.close();
          } catch {
            // ignore close error
          }
        }
      }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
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
        try {
          const data = JSON.parse(String(event.data)) as ServerToClientMessage;
          if (data.type === 'room:joined') {
            activeCodeRef.current = data.code;
            sessionTokenRef.current = data.sessionToken;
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
          }
        } catch {
          setError('Received an unreadable response from the match server.');
        }
      };

      ws.onerror = () => {
        clearConnectTimer();
        if (!manualLeaveRef.current && !timedOut) {
          setIsSearchingRandom(false);
          setConnectingAction(null);
          setConnectionState('error');
          setError(buildUnreachableErrorMessage(configuredServerUrl));
        }
      };

      ws.onclose = (ev) => {
        clearConnectTimer();
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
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
              (prev) => prev ?? buildUnreachableErrorMessage(configuredServerUrl)
            );
          } else {
            setConnectionState('idle');
          }
        }
      };
    },
    [showNotice, clearConnectTimer, configuredServerUrl]
  );

  const createRoom = useCallback(
    (nickname: string) => {
      const cleanName = nickname.trim() || 'Player 1';
      nicknameRef.current = cleanName;
      activeCodeRef.current = null;
      sessionTokenRef.current = null;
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
      connectAndSend(
        {
          type: 'room:join',
          code: cleanCode,
          nickname: cleanName,
          sessionToken:
            activeCodeRef.current === cleanCode
              ? sessionTokenRef.current ?? undefined
              : undefined,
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
      wsRef.current?.close();
    };
  }, [clearConnectTimer]);

  return {
    connectionState,
    connectingAction,
    reconnectAttempt,
    room,
    mySeat,
    isSearchingRandom,
    error,
    notice,
    shareBaseUrl,
    createRoom,
    joinRoom,
    joinRandomMatch,
    cancelRandomMatch,
    retryConnection,
    sendAction,
    sendOrbit,
    requestRematch,
    leaveRoom,
    clearError: () => {
      setError(null);
      setConnectionState((prev) => (prev === 'error' ? 'idle' : prev));
    },
  };
}
