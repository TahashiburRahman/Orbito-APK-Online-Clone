import React from 'react';
import {
  Box,
  Download,
  Globe,
  HelpCircle,
  Loader2,
  Lock,
  Music,
  Palette,
  ShoppingBag,
  Smartphone,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BOARD_THEME_ORDER,
  BOARD_THEMES,
  type BoardThemeId,
} from '../three/boardThemes.ts';
import type { OnlineBackendMode } from '../utils/serverConfig.ts';
import type { FirebaseAuthUserSummary } from '../firebase/firebaseClient.ts';

interface SettingsDrawerProps {
  open: boolean;
  boardTheme: BoardThemeId;
  ownedBoardSkins: BoardThemeId[];
  soundEnabled: boolean;
  musicEnabled: boolean;
  vibrationEnabled: boolean;
  onChangeBoardTheme: (themeId: BoardThemeId) => void;
  onOpenShop: () => void;
  onExportGlb: () => void;
  isExportingGlb?: boolean;
  onToggleSound: () => void;
  onToggleMusic: () => void;
  onToggleVibration: () => void;
  onOpenRules: () => void;
  onRateApp: () => void;
  backendMode: OnlineBackendMode;
  firebaseAvailable: boolean;
  firebaseUser: FirebaseAuthUserSummary | null;
  onSignInGoogle: () => Promise<boolean>;
  onSignOutGoogle: () => Promise<void>;
  onToast?: (msg: string) => void;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  boardTheme,
  ownedBoardSkins,
  soundEnabled,
  musicEnabled,
  vibrationEnabled,
  onChangeBoardTheme,
  onOpenShop,
  onExportGlb,
  isExportingGlb = false,
  onToggleSound,
  onToggleMusic,
  onToggleVibration,
  onOpenRules,
  onRateApp,
  backendMode,
  firebaseAvailable,
  firebaseUser,
  onSignInGoogle,
  onSignOutGoogle,
  onToast,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex justify-end bg-black/65 animate-orbito-fade"
      onClick={onClose}
    >
      <div
        className="wood-panel flex h-full w-full max-w-xs flex-col justify-between overflow-y-auto border-l border-[#E8C8A0]/15 p-5 shadow-2xl animate-orbito-slide-right"
        style={{
          paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
          paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-4">
            <h2
              className="text-lg font-bold tracking-wider text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/20"
              aria-label="Close settings"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-5 space-y-3">
            {/* Board Skin Switcher */}
            <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#FAF3EA]">
                  <Palette className="h-4 w-4 text-[#DDA35D]" />
                  <span>Board Skin</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShop();
                  }}
                  className="flex items-center gap-1 text-[11px] font-semibold text-[#DDA35D] hover:underline"
                >
                  <ShoppingBag className="h-3 w-3" />
                  <span>Shop</span>
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {BOARD_THEME_ORDER.map((id) => {
                  const t = BOARD_THEMES[id];
                  const owned = ownedBoardSkins.includes(id);
                  const active = boardTheme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (owned) {
                          onChangeBoardTheme(id);
                        } else {
                          onClose();
                          onOpenShop();
                        }
                      }}
                      className={`relative flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition active:scale-95 ${
                        active
                          ? 'border-[#FAF3EA]/80 bg-[#FAF3EA]/12 shadow-md'
                          : owned
                            ? 'border-[#E8C8A0]/10 bg-[#FAF3EA]/3 hover:bg-[#FAF3EA]/8'
                            : 'border-[#E8C8A0]/10 bg-[#FAF3EA]/3 opacity-55 hover:opacity-85'
                      }`}
                    >
                      <span
                        className="relative flex h-6 w-6 items-center justify-center rounded-full border border-white/30 shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${t.centralButton} 0%, ${t.playingSurface} 55%, ${t.mainBody} 100%)`,
                        }}
                      >
                        {!owned && <Lock className="h-3 w-3 text-[#FAF3EA]" />}
                      </span>
                      <span className="w-full truncate text-[10px] font-medium leading-tight text-[#FAF3EA]">
                        {t.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={onToggleSound}
              className="flex w-full items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-4 py-3 text-left transition active:scale-[0.98] hover:bg-[#FAF3EA]/10"
            >
              <div className="flex items-center gap-3">
                {soundEnabled ? (
                  <Volume2 className="h-5 w-5 text-[#DDA35D]" />
                ) : (
                  <VolumeX className="h-5 w-5 text-[#B8A394]" />
                )}
                <div>
                  <div className="text-sm font-semibold text-[#FAF3EA]">Sound FX</div>
                  <div className="text-xs text-[#B8A394]">
                    Marble clinks &amp; orbit audio
                  </div>
                </div>
              </div>
              <span
                className="flex h-7 w-12 items-center rounded-full p-1 transition-colors"
                style={{
                  backgroundColor: soundEnabled ? 'var(--orbito-accent)' : '#3A281E',
                }}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-[#FAF3EA] transition-transform ${
                    soundEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Music Toggle */}
            <button
              type="button"
              onClick={onToggleMusic}
              className="flex w-full items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-4 py-3 text-left transition active:scale-[0.98] hover:bg-[#FAF3EA]/10"
            >
              <div className="flex items-center gap-3">
                <Music
                  className={`h-5 w-5 ${
                    musicEnabled ? 'text-[#DDA35D]' : 'text-[#B8A394]'
                  }`}
                />
                <div>
                  <div className="text-sm font-semibold text-[#FAF3EA]">Music</div>
                  <div className="text-xs text-[#B8A394]">Calm ambient melody</div>
                </div>
              </div>
              <span
                className="flex h-7 w-12 items-center rounded-full p-1 transition-colors"
                style={{
                  backgroundColor: musicEnabled ? 'var(--orbito-accent)' : '#3A281E',
                }}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-[#FAF3EA] transition-transform ${
                    musicEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* Vibration Toggle */}
            <button
              type="button"
              onClick={onToggleVibration}
              className="flex w-full items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-4 py-3 text-left transition active:scale-[0.98] hover:bg-[#FAF3EA]/10"
            >
              <div className="flex items-center gap-3">
                <Smartphone
                  className={`h-5 w-5 ${
                    vibrationEnabled ? 'text-[#DDA35D]' : 'text-[#B8A394]'
                  }`}
                />
                <div>
                  <div className="text-sm font-semibold text-[#FAF3EA]">Vibration</div>
                  <div className="text-xs text-[#B8A394]">Haptic touch feedback</div>
                </div>
              </div>
              <span
                className="flex h-7 w-12 items-center rounded-full p-1 transition-colors"
                style={{
                  backgroundColor: vibrationEnabled ? 'var(--orbito-accent)' : '#3A281E',
                }}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-[#FAF3EA] transition-transform ${
                    vibrationEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            {/* How to Play */}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRules();
              }}
              className="flex w-full items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-4 py-3 text-left transition active:scale-[0.98] hover:bg-[#FAF3EA]/10"
            >
              <div className="flex items-center gap-3">
                <HelpCircle className="h-5 w-5 text-[#FAF3EA]" />
                <div>
                  <div className="text-sm font-semibold text-[#FAF3EA]">How to Play</div>
                  <div className="text-xs text-[#B8A394]">Rules &amp; orbit guide</div>
                </div>
              </div>
            </button>

            {/* Online Play Status & Account (auto-configured from backend) */}
            <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#FAF3EA]">
                  <Globe className="h-4 w-4 text-[#DDA35D]" />
                  <span>Online Play</span>
                </div>
                <span className="text-[11px] font-medium text-[#7FD199]">
                  {backendMode === 'firebase' && firebaseAvailable
                    ? 'Free Cloud Server'
                    : 'Shared Match Server'}
                </span>
              </div>

              {backendMode === 'firebase' && firebaseAvailable ? (
                <div className="rounded-xl border border-[#E8C8A0]/12 bg-[#160F0B] px-2.5 py-2 text-[11px] text-[#FAF3EA]">
                  {firebaseUser && !firebaseUser.isAnonymous ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {firebaseUser.email || firebaseUser.displayName || 'Google ID'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void onSignOutGoogle().then(() =>
                            onToast?.('Signed out — switched to Guest mode')
                          );
                        }}
                        className="shrink-0 font-semibold text-[#DDA35D] hover:underline"
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#B8A394]">
                        {firebaseUser?.guestId
                          ? `${firebaseUser.guestId} (No login needed)`
                          : 'Guest Play · No login required'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onSignInGoogle()}
                        className="shrink-0 font-semibold text-[#DDA35D] hover:underline"
                      >
                        Use Google ID
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] leading-snug text-[#B8A394]">
                  No login required — Browser &amp; Android APK share the same live Orbito server.
                </p>
              )}
            </div>

            {/* Export 3D GLB Model */}
            <button
              type="button"
              disabled={isExportingGlb}
              onClick={onExportGlb}
              className="flex w-full items-center justify-between rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-4 py-3 text-left transition active:scale-[0.98] hover:bg-[#FAF3EA]/10 disabled:opacity-65"
            >
              <div className="flex items-center gap-3">
                <Box className="h-5 w-5 text-[#DDA35D]" />
                <div>
                  <div className="text-sm font-semibold text-[#FAF3EA]">
                    {isExportingGlb ? 'Exporting 3D Board…' : 'Export 3D Board'}
                  </div>
                  <div className="text-xs text-[#B8A394]">
                    {isExportingGlb
                      ? 'Building 176mm .glb mesh'
                      : 'Download 176mm .glb file'}
                  </div>
                </div>
              </div>
              {isExportingGlb ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#DDA35D]" />
              ) : (
                <Download className="h-4 w-4 text-[#B8A394]" />
              )}
            </button>

            {/* Rate the App */}
            <button
              type="button"
              onClick={onRateApp}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl border bg-transparent px-4 py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-white/5"
              style={{ borderColor: 'var(--orbito-accent)' }}
            >
              <Star className="h-5 w-5 text-[#DDA35D]" />
              <span>Rate the App</span>
            </button>
          </div>
        </div>

        <div className="mt-4 border-t border-[#E8C8A0]/15 pt-4 text-center text-xs text-[#B8A394]">
          FlexiQ Orbito 3D · 176×176mm
        </div>
      </div>
    </div>
  );
};
