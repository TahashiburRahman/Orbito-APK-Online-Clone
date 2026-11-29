import { isNativeApkShell } from './runtimeEnv.ts';

const SERVER_URL_STORAGE_KEY = 'orbito3d.hostedServerUrl';
const ROOM_SESSION_STORAGE_KEY = 'orbito3d.activeRoomSession';

export interface ActiveRoomSession {
  code: string;
  sessionToken: string;
  nickname: string;
  serverOrigin: string;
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
  try {
    window.sessionStorage.setItem(
      ROOM_SESSION_STORAGE_KEY,
      JSON.stringify(session)
    );
  } catch {
    // Ignore sessionStorage restrictions
  }
}

export function loadActiveRoomSession(
  expectedServerOrigin: string
): ActiveRoomSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ROOM_SESSION_STORAGE_KEY);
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
    if (parsed.serverOrigin !== expectedServerOrigin) return null;
    return {
      code: parsed.code,
      sessionToken: parsed.sessionToken,
      nickname: parsed.nickname,
      serverOrigin: parsed.serverOrigin,
    };
  } catch {
    return null;
  }
}

export function clearActiveRoomSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}

export async function testHostedServerHealth(serverOrigin: string): Promise<{
  ok: boolean;
  activeRooms?: number;
  shareBaseUrl?: string | null;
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
    try {
      const cfgRes = await fetch(`${serverOrigin}/api/config`, {
        signal: controller.signal,
      });
      if (cfgRes.ok) {
        const cfg = (await cfgRes.json()) as { shareBaseUrl?: string | null };
        shareBaseUrl = cfg.shareBaseUrl ?? null;
      }
    } catch {
      // Optional config check
    }

    return {
      ok: true,
      activeRooms: healthData.activeRooms ?? 0,
      shareBaseUrl,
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
