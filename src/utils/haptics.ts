const VIBRATION_PREF_KEY = 'orbito_vibration_enabled';

function readPref(): boolean {
  try {
    const val = localStorage.getItem(VIBRATION_PREF_KEY);
    if (val === null) return true;
    return val === 'true';
  } catch {
    return true;
  }
}

let vibrationEnabled = typeof window !== 'undefined' ? readPref() : true;

export function isVibrationEnabled(): boolean {
  return vibrationEnabled;
}

export function setVibrationEnabled(enabled: boolean): void {
  vibrationEnabled = enabled;
  try {
    localStorage.setItem(VIBRATION_PREF_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
  if (enabled) {
    vibrateTap();
  }
}

function trigger(pattern: number | number[]): void {
  if (!vibrationEnabled || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported vibration errors
    }
  }
}

export function vibrateTap(): void {
  trigger(10);
}

export function vibratePlace(): void {
  trigger(16);
}

export function vibrateOrbit(): void {
  trigger(36);
}

export function vibrateWin(): void {
  trigger([45, 35, 90]);
}
