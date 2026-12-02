import { isFirebaseConfigured } from '../firebase/firebaseClient.ts';
import { isNativeApkShell } from './runtimeEnv.ts';

/**
 * DEVELOPER BACKEND CONFIGURATION
 * -------------------------------
 * Leave `PERSONAL_SERVER_URL` empty (`''`) to automatically use the free
 * Firebase Mini Server (Firestore + Google Auth) on both Web and Android APK.
 *
 * When you are ready to switch to your own personal/company `server.ts` backend:
 *   1) Set `PERSONAL_SERVER_URL = 'https://your-server.com'` below, OR
 *   2) Set `VITE_SERVER_URL=https://your-server.com` at `npm run build` time.
 */
export const PERSONAL_SERVER_URL = '';
export const PUBLIC_WEB_URL = '';
export const SHARED_APP_URL =
  'https://ais-pre-pf3m6qumxq6yugfkalnpdn-976400725648.asia-southeast1.run.app';

const ROOM_SESSION_STORAGE_KEY = 'orbito3d.activeRoomSession';
const ROOM_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
const ROOM_CODE_REGEX = /^[A-Z2-9]{6}$/;

export type OnlineBackendMode = 'firebase' | 'server';

const TAB_ID_STORAGE_KEY = 'orbito3d.tabId';
const CLOSED_TAB_SESSIONS_KEY = 'orbito3d.tabSessions';
const BACKEND_MODE_STORAGE_KEY = 'orbito3d.backendMode';

export function getBuiltInServerUrl(): string {
  const inline = PERSONAL_SERVER_URL.trim().replace(/\/+$/, '');
  if (inline) return inline;
  const raw = import.meta.env.VITE_SERVER_URL as string | undefined;
  return raw ? raw.trim().replace(/\/+$/, '') : '';
}

export function getPublicWebUrl(): string {
  const inline = PUBLIC_WEB_URL.trim().replace(/\/+$/, '');
  if (inline) return inline;
  const raw = import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined;
  return raw ? raw.trim().replace(/\/+$/, '') : '';
}

export function getSharedAppServerUrl(): string {
  return SHARED_APP_URL.trim().replace(/\/+$/, '');
}

export function hasExplicitBackendOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const param = (params.get('backend') ?? params.get('b'))?.trim().toLowerCase();
    if (
      param === 'ws' ||
      param === 'server' ||
      param === 'fb' ||
      param === 'firebase'
    ) {
      return true;
    }
    const stored = window.localStorage
      .getItem(BACKEND_MODE_STORAGE_KEY)
      ?.trim()
      .toLowerCase();
    return (
      stored === 'ws' ||
      stored === 'server' ||
      stored === 'fb' ||
      stored === 'firebase'
    );
  } catch {
    return false;
  }
}

export async function probeOrbitoServerHealth(
  origin: string,
  timeoutMs = 2200
): Promise<boolean> {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cleanOrigin}/api/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return false;
    const data = (await res.json()) as { ok?: unknown } | null;
    return Boolean(data && data.ok === true);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function isLocalBrowserHost(): boolean {
  if (typeof window === 'undefined' || isNativeApkShell()) return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]'
  );
}

export function resolveDefaultBackendMode(): OnlineBackendMode {
  if (getBuiltInServerUrl()) {
    return 'server';
  }
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const param = (params.get('backend') ?? params.get('b'))
        ?.trim()
        .toLowerCase();
      if (param === 'ws' || param === 'server') return 'server';
      if ((param === 'fb' || param === 'firebase') && isFirebaseConfigured) {
        return 'firebase';
      }

      const stored = window.localStorage
        .getItem(BACKEND_MODE_STORAGE_KEY)
        ?.trim()
        .toLowerCase();
      if (stored === 'ws' || stored === 'server') return 'server';
      if ((stored === 'fb' || stored === 'firebase') && isFirebaseConfigured) {
        return 'firebase';
      }
    } catch {
      // Ignore storage or URL parse issues
    }
  }
  if (isLocalBrowserHost() || !isNativeApkShell()) {
    return 'server';
  }
  if (isFirebaseConfigured) {
    return 'firebase';
  }
  return 'server';
}

export interface ActiveRoomSession {
  code: string;
  sessionToken: string;
  nickname: string;
  serverOrigin: string;
  savedAt?: number;
}

export function isValidRoomCode(raw: string): boolean {
  return ROOM_CODE_REGEX.test(raw.trim().toUpperCase());
}

/**
 * Extracts a 6-character Orbito room code from a raw code OR invite URL:
 * - "AB12CD"
 * - "https://example.com/join/AB12CD"
 * - "https://example.com/?room=AB12CD"
 * - "orbito://join/AB12CD"
 */
export function parseRoomCodeFromInput(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const direct = trimmed.toUpperCase();
  if (ROOM_CODE_REGEX.test(direct)) {
    return direct;
  }

  // Handle custom orbito://join/CODE or https://.../join/CODE or ?room=CODE
  try {
    const parsed = new URL(trimmed);
    const paramCode = parsed.searchParams.get('room')?.trim().toUpperCase();
    if (paramCode && ROOM_CODE_REGEX.test(paramCode)) {
      return paramCode;
    }

    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    // orbito://join/AB12CD parses with host="join" and pathname="/AB12CD"
    if (parsed.protocol === 'orbito:' && parsed.hostname.toLowerCase() === 'join') {
      const candidate = segments[0]?.toUpperCase();
      if (candidate && ROOM_CODE_REGEX.test(candidate)) {
        return candidate;
      }
    }

    const joinIndex = segments.findIndex((seg) => seg.toLowerCase() === 'join');
    if (joinIndex !== -1 && segments[joinIndex + 1]) {
      const candidate = segments[joinIndex + 1].toUpperCase();
      if (ROOM_CODE_REGEX.test(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Fallback regex extraction for partial pasted links
    const pathMatch = trimmed.match(/\/join\/([A-Za-z0-9]{6})(?:[/?#]|$)/);
    if (pathMatch?.[1] && ROOM_CODE_REGEX.test(pathMatch[1].toUpperCase())) {
      return pathMatch[1].toUpperCase();
    }
    const queryMatch = trimmed.match(/[?&]room=([A-Za-z0-9]{6})(?:[&#]|$)/i);
    if (queryMatch?.[1] && ROOM_CODE_REGEX.test(queryMatch[1].toUpperCase())) {
      return queryMatch[1].toUpperCase();
    }
  }

  return null;
}

export function resolveActiveServerOrigin(): string {
  const builtIn = getBuiltInServerUrl();
  if (builtIn) return builtIn.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && !isNativeApkShell()) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

export function buildWebSocketUrl(serverOrigin: string): string {
  const trimmed = serverOrigin.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^wss?:\/\//i.test(trimmed)) {
    return `${trimmed}/ws`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return `${trimmed.replace(/^http/i, 'ws')}/ws`;
  }
  return `ws://${trimmed}/ws`;
}

export function isPrivateDevPreviewOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const { hostname } = new URL(origin);
    return hostname.startsWith('ais-dev-');
  } catch {
    return false;
  }
}

export function isLocalOrPrivateOrigin(origin: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local')
    ) {
      return true;
    }
    if (
      /^10\.\d+\.\d+\.\d+$/.test(host) ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(host)
    ) {
      return true;
    }
    return isPrivateDevPreviewOrigin(origin);
  } catch {
    return true;
  }
}

export function isShareablePublicOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return !isLocalOrPrivateOrigin(origin);
  } catch {
    return false;
  }
}

export function buildInviteLink(
  shareBaseUrl: string,
  roomCode: string,
  backendMode: OnlineBackendMode = 'server'
): string {
  const cleanBase = shareBaseUrl.trim().replace(/\/+$/, '');
  const cleanCode = roomCode.trim().toUpperCase();
  if (!cleanBase || !cleanCode || isPrivateDevPreviewOrigin(cleanBase)) return '';
  return backendMode === 'firebase'
    ? `${cleanBase}/?room=${encodeURIComponent(cleanCode)}&b=fb`
    : `${cleanBase}/?room=${encodeURIComponent(cleanCode)}`;
}

export function buildWhatsAppInviteMessage(
  roomCode: string,
  inviteUrl?: string
): string {
  const cleanCode = roomCode.trim().toUpperCase();
  const titleLine = 'Orbito 3D — Shifting-Orbit Strategy Board Game';
  const descLine =
    'Join my Orbito 3D room! First friend plays as Opponent; up to 5 extra players can watch live as Guests.';

  if (inviteUrl && inviteUrl.trim()) {
    return [
      titleLine,
      descLine,
      '',
      `Room Code: ${cleanCode}`,
      `Join Match: ${inviteUrl.trim()}`,
    ].join('\n');
  }
  return [
    titleLine,
    descLine,
    '',
    `Room Code: ${cleanCode}`,
    `Android App Link: orbito://join/${cleanCode}`,
    `Open Orbito 3D -> Create Room -> Enter Code ${cleanCode} to play!`,
  ].join('\n');
}

export function buildWhatsAppShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function deriveSharedPreviewOrigin(origin: string): string | null {
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    if (!parsed.hostname.startsWith('ais-dev-')) return null;
    return `${parsed.protocol}//${parsed.hostname.replace(/^ais-dev-/, 'ais-pre-')}${parsed.port ? `:${parsed.port}` : ''}`;
  } catch {
    return null;
  }
}

export function formatHostLabel(origin: string): string {
  if (!origin) return 'Not configured';
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

interface PersistedTabSession extends ActiveRoomSession {
  tabId: string;
  closedAt: number | null;
}

function getCurrentTabId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const existing = window.sessionStorage.getItem(TAB_ID_STORAGE_KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(TAB_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'default';
  }
}

function readTabSessionMap(): Record<string, PersistedTabSession> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CLOSED_TAB_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PersistedTabSession>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const fresh: Record<string, PersistedTabSession> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.code === 'string' &&
        typeof entry.sessionToken === 'string' &&
        typeof entry.nickname === 'string' &&
        typeof entry.serverOrigin === 'string' &&
        typeof entry.savedAt === 'number' &&
        now - entry.savedAt <= ROOM_SESSION_MAX_AGE_MS
      ) {
        fresh[key] = entry;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeTabSessionMap(map: Record<string, PersistedTabSession>): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      window.localStorage.removeItem(CLOSED_TAB_SESSIONS_KEY);
    } else {
      window.localStorage.setItem(CLOSED_TAB_SESSIONS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore localStorage restrictions
  }
}

export function saveActiveRoomSession(session: ActiveRoomSession): void {
  if (typeof window === 'undefined') return;
  const tabId = getCurrentTabId();
  const savedAt = Date.now();
  const normalized: ActiveRoomSession = {
    code: session.code,
    sessionToken: session.sessionToken,
    nickname: session.nickname,
    serverOrigin: session.serverOrigin.replace(/\/+$/, ''),
    savedAt,
  };
  const payload = JSON.stringify(normalized);
  try {
    window.sessionStorage.setItem(ROOM_SESSION_STORAGE_KEY, payload);
  } catch {
    // Ignore sessionStorage restrictions
  }
  const map = readTabSessionMap();
  map[tabId] = {
    ...normalized,
    tabId,
    closedAt: null,
  };
  writeTabSessionMap(map);
  if (isNativeApkShell()) {
    try {
      window.localStorage.setItem(ROOM_SESSION_STORAGE_KEY, payload);
    } catch {
      // Ignore localStorage restrictions
    }
  }
}

export function markActiveRoomSessionClosed(): void {
  if (typeof window === 'undefined') return;
  const tabId = getCurrentTabId();
  const map = readTabSessionMap();
  if (map[tabId]) {
    map[tabId] = {
      ...map[tabId],
      closedAt: Date.now(),
    };
    writeTabSessionMap(map);
  }
}

export function loadActiveRoomSession(
  expectedServerOrigin: string
): ActiveRoomSession | null {
  if (typeof window === 'undefined') return null;
  const normalizedExpected = expectedServerOrigin.replace(/\/+$/, '');
  const now = Date.now();
  const tabId = getCurrentTabId();

  const parseValid = (raw: string | null): ActiveRoomSession | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<ActiveRoomSession>;
      if (
        typeof parsed.code !== 'string' ||
        typeof parsed.sessionToken !== 'string' ||
        typeof parsed.nickname !== 'string' ||
        typeof parsed.serverOrigin !== 'string'
      ) {
        return null;
      }
      if (
        typeof parsed.savedAt === 'number' &&
        now - parsed.savedAt > ROOM_SESSION_MAX_AGE_MS
      ) {
        return null;
      }
      if (parsed.serverOrigin.replace(/\/+$/, '') !== normalizedExpected) {
        return null;
      }
      return {
        code: parsed.code,
        sessionToken: parsed.sessionToken,
        nickname: parsed.nickname,
        serverOrigin: normalizedExpected,
        savedAt: parsed.savedAt,
      };
    } catch {
      return null;
    }
  };

  // 1) Same-tab session (isolated per browser tab; survives page reload)
  try {
    const sameTab = parseValid(
      window.sessionStorage.getItem(ROOM_SESSION_STORAGE_KEY)
    );
    if (sameTab) {
      const map = readTabSessionMap();
      if (map[tabId] && map[tabId].closedAt !== null) {
        map[tabId] = { ...map[tabId], closedAt: null };
        writeTabSessionMap(map);
      }
      return sameTab;
    }
  } catch {
    // Ignore sessionStorage errors
  }

  // 2) Claim most recently closed-tab session matching this server origin (or any on native APK)
  const nativeShell = isNativeApkShell();
  const map = readTabSessionMap();
  let candidate: PersistedTabSession | null = null;
  for (const entry of Object.values(map)) {
    if (entry.serverOrigin.replace(/\/+$/, '') !== normalizedExpected) continue;
    if (!nativeShell && entry.closedAt === null) continue;
    if (!candidate) {
      candidate = entry;
      continue;
    }
    const candTime = candidate.closedAt ?? candidate.savedAt ?? 0;
    const entryTime = entry.closedAt ?? entry.savedAt ?? 0;
    if (entryTime > candTime) {
      candidate = entry;
    }
  }

  if (candidate) {
    delete map[candidate.tabId];
    const claimed: PersistedTabSession = {
      code: candidate.code,
      sessionToken: candidate.sessionToken,
      nickname: candidate.nickname,
      serverOrigin: normalizedExpected,
      savedAt: candidate.savedAt,
      tabId,
      closedAt: null,
    };
    map[tabId] = claimed;
    writeTabSessionMap(map);
    try {
      window.sessionStorage.setItem(
        ROOM_SESSION_STORAGE_KEY,
        JSON.stringify({
          code: claimed.code,
          sessionToken: claimed.sessionToken,
          nickname: claimed.nickname,
          serverOrigin: claimed.serverOrigin,
          savedAt: claimed.savedAt,
        } satisfies ActiveRoomSession)
      );
    } catch {
      // Ignore sessionStorage errors
    }
    return {
      code: claimed.code,
      sessionToken: claimed.sessionToken,
      nickname: claimed.nickname,
      serverOrigin: claimed.serverOrigin,
      savedAt: claimed.savedAt,
    };
  }

  // 3) Native APK fallback for direct localStorage key
  if (nativeShell) {
    try {
      return parseValid(window.localStorage.getItem(ROOM_SESSION_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  return null;
}

export function clearActiveRoomSession(): void {
  if (typeof window === 'undefined') return;
  const tabId = getCurrentTabId();
  try {
    window.sessionStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
  const map = readTabSessionMap();
  if (map[tabId]) {
    delete map[tabId];
    writeTabSessionMap(map);
  }
  if (isNativeApkShell()) {
    try {
      window.localStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
    } catch {
      // Ignore localStorage errors
    }
  }
}
