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

const ROOM_SESSION_STORAGE_KEY = 'orbito3d.activeRoomSession';
const ROOM_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
const ROOM_CODE_REGEX = /^[A-Z2-9]{6}$/;

export type OnlineBackendMode = 'firebase' | 'server';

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

export function resolveDefaultBackendMode(): OnlineBackendMode {
  if (getBuiltInServerUrl()) {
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
  if (builtIn) return builtIn;
  if (typeof window !== 'undefined' && !isNativeApkShell()) {
    return window.location.origin;
  }
  return '';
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
  if (!cleanBase || !cleanCode) return '';
  if (backendMode === 'firebase') {
    return `${cleanBase}/?room=${encodeURIComponent(cleanCode)}`;
  }
  return `${cleanBase}/join/${encodeURIComponent(cleanCode)}`;
}

export function buildWhatsAppInviteMessage(
  roomCode: string,
  inviteUrl?: string
): string {
  const cleanCode = roomCode.trim().toUpperCase();
  const titleLine = 'Orbito 3D — Shifting-Orbit Strategy Board Game';
  const descLine =
    'Join my private Orbito 3D match! Place a marble, hit Orbit to rotate the board counterclockwise, and align 4 in a row to win.';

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

export function saveActiveRoomSession(session: ActiveRoomSession): void {
  if (typeof window === 'undefined') return;
  const payload = JSON.stringify({
    ...session,
    savedAt: Date.now(),
  } satisfies ActiveRoomSession);
  try {
    window.sessionStorage.setItem(ROOM_SESSION_STORAGE_KEY, payload);
  } catch {
    // Ignore sessionStorage restrictions
  }
  try {
    window.localStorage.setItem(ROOM_SESSION_STORAGE_KEY, payload);
  } catch {
    // Ignore localStorage restrictions
  }
}

export function loadActiveRoomSession(
  expectedServerOrigin: string
): ActiveRoomSession | null {
  if (typeof window === 'undefined') return null;

  const tryRead = (storage: Storage): ActiveRoomSession | null => {
    try {
      const raw = storage.getItem(ROOM_SESSION_STORAGE_KEY);
      if (!raw) return null;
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
        Date.now() - parsed.savedAt > ROOM_SESSION_MAX_AGE_MS
      ) {
        return null;
      }
      if (parsed.serverOrigin !== expectedServerOrigin) return null;
      return {
        code: parsed.code,
        sessionToken: parsed.sessionToken,
        nickname: parsed.nickname,
        serverOrigin: parsed.serverOrigin,
        savedAt: parsed.savedAt,
      };
    } catch {
      return null;
    }
  };

  return tryRead(window.sessionStorage) ?? tryRead(window.localStorage);
}

export function clearActiveRoomSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
  try {
    window.localStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
  } catch {
    // Ignore localStorage errors
  }
}
