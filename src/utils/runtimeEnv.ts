export function isNativeApkShell(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  if (proto === 'capacitor:' || proto === 'file:') return true;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    try {
      return Boolean(win.Capacitor.isNativePlatform());
    } catch {
      return false;
    }
  }
  return false;
}

export function isStandaloneInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function getRuntimeLabel(): 'Android APK' | 'Installed App (PWA)' | 'Web Browser' {
  if (isNativeApkShell()) return 'Android APK';
  if (isStandaloneInstalled()) return 'Installed App (PWA)';
  return 'Web Browser';
}

export function formatFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim();
  }
  return fallback;
}
