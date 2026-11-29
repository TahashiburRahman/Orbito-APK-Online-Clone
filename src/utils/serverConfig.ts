import { isFirebaseConfigured } from '../firebase/firebaseClient.ts';
import { isNativeApkShell } from './runtimeEnv.ts';

const SERVER_URL_STORAGE_KEY = 'orbito3d.hostedServerUrl';
const BACKEND_MODE_STORAGE_KEY = 'orbito3d.onlineBackendMode';
const ROOM_SESSION_STORAGE_KEY = 'orbito3d.activeRoomSession';
const ROOM_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
const ROOM_CODE_REGEX = /^[A-Z2-9]{6}$/;

export type OnlineBackendMode = 'firebase' | 'server';

export function loadSavedBackendMode(): OnlineBackendMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BACKEND_MODE_STORAGE_KEY);
    if (raw === 'firebase' || raw === 'server') {
      if (raw === 'firebase' && !isFirebaseConfigured) return 'server';
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveBackendMode(mode: OnlineBackendMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKEND_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage restriction
  }
}

export function resolveDefaultBackendMode(): OnlineBackendMode {
  const saved = loadSavedBackendMode();
  if (saved) return saved;
  if (isNativeApkShell()) {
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

export function getBuiltInServerUrl(): string {
  const raw = import.meta.env.VITE_SERVER_URL as string | undefined;
  return raw ? raw.trim().replace(/\/+$/, '') : '';
}

export function normalizeServerUrl(raw: string): {
  url: string | null;
  error?: string;
} {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { url: null };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const isLocal =
      candidate.startsWith('localhost') || candidate.startsWith('127.0.0.1');
    candidate = `${isLocal ? 'http' : 'https'}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        url: null,
        error: 'Server URL must start with https:// or http://.',
      };
    }
    return { url: parsed.origin };
  } catch {
    return {
      url: null,
      error: 'Enter a valid server URL (for example, https://your-server.run.app).',
    };
  }
}

export function loadSavedServerUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (!raw) return null;
    const { url } = normalizeServerUrl(raw);
    return url;
  } catch {
    return null;
  }
}

export function saveCustomServerUrl(url: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!url) {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SERVER_URL_STORAGE_KEY, url);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function resolveActiveServerOrigin(): string {
  const saved = loadSavedServerUrl();
  if (saved) return saved;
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
  inviteUrl: string
): string {
  const cleanCode = roomCode.trim().toUpperCase();
  return [
    "🎮 Let's play Orbito 3D!",
    '',
    "I've created a private room. Join me and let's see who wins!",
    '',
    `Room Code: ${cleanCode}`,
    '',
    'Tap here to join the game:',
    inviteUrl,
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

export async function testHostedServerHealth(serverOrigin: string): Promise<{
  ok: boolean;
  activeRooms?: number;
  shareBaseUrl?: string | null;
  apkDownloadUrl?: string | null;
  error?: string;
}> {
  if (!serverOrigin) {
    return { ok: false, error: 'No hosted server URL is configured.' };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    const healthRes = await fetch(`${serverOrigin}/api/health`, {
      signal: controller.signal,
    });
    if (!healthRes.ok) {
      return {
        ok: false,
        error: `Server responded with status ${healthRes.status}. Verify the URL hosts Orbito 3D.`,
      };
    }
    const healthData = (await healthRes.json()) as {
      ok?: boolean;
      activeRooms?: number;
    };
    if (!healthData?.ok) {
      return {
        ok: false,
        error: 'Server health check did not return an Orbito 3D status.',
      };
    }

    let shareBaseUrl: string | null = null;
    let apkDownloadUrl: string | null = null;
    try {
      const cfgRes = await fetch(`${serverOrigin}/api/config`, {
        signal: controller.signal,
      });
      if (cfgRes.ok) {
        const cfg = (await cfgRes.json()) as {
          shareBaseUrl?: string | null;
          apkDownloadUrl?: string | null;
        };
        shareBaseUrl = cfg.shareBaseUrl ?? null;
        apkDownloadUrl = cfg.apkDownloadUrl ?? null;
      }
    } catch {
      // Optional config check
    }

    return {
      ok: true,
      activeRooms: healthData.activeRooms ?? 0,
      shareBaseUrl,
      apkDownloadUrl,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        error: 'Timed out waiting for the server. Check the URL and your network.',
      };
    }
    return {
      ok: false,
      error:
        'Could not reach that server URL. If it is a private dev preview link, use your public hosted URL instead.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
