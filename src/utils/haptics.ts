import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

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

function triggerWebVibration(pattern: number | number[]): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported vibration errors
    }
  }
}

export function vibrateTap(): void {
  if (!vibrationEnabled) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {
      triggerWebVibration(10);
    });
    return;
  }
  triggerWebVibration(10);
}

export function vibratePlace(): void {
  if (!vibrationEnabled) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {
      triggerWebVibration(16);
    });
    return;
  }
  triggerWebVibration(16);
}

export function vibrateOrbit(): void {
  if (!vibrationEnabled) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {
      triggerWebVibration(36);
    });
    return;
  }
  triggerWebVibration(36);
}

export function vibrateWin(): void {
  if (!vibrationEnabled) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {
      triggerWebVibration([45, 35, 90]);
    });
    return;
  }
  triggerWebVibration([45, 35, 90]);
}
