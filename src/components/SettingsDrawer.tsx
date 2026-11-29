import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Download,
  Globe,
  HelpCircle,
  Loader2,
  Lock,
  Music,
  Palette,
  RotateCcw,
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
import {
  deriveSharedPreviewOrigin,
  formatHostLabel,
  isPrivateDevPreviewOrigin,
  normalizeServerUrl,
  type OnlineBackendMode,
  testHostedServerHealth,
} from '../utils/serverConfig.ts';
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
  activeServerOrigin: string;
  isCustomServer: boolean;
  onSetHostedServerUrl: (rawUrl: string | null) => {
    ok: boolean;
    origin: string;
    error?: string;
  };
  backendMode: OnlineBackendMode;
  onSetBackendMode: (mode: OnlineBackendMode) => void;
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
  activeServerOrigin,
  isCustomServer,
  onSetHostedServerUrl,
  backendMode,
  onSetBackendMode,
  firebaseAvailable,
  firebaseUser,
  onSignInGoogle,
  onSignOutGoogle,
  onToast,
  onClose,
}) => {
  const [serverDraft, setServerDraft] = useState(activeServerOrigin);
  const [serverChecking, setServerChecking] = useState(false);
  const [serverFeedback, setServerFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setServerDraft(activeServerOrigin);
    setServerFeedback(null);
  }, [activeServerOrigin, open]);

  if (!open) return null;

  const isPreviewHost = isPrivateDevPreviewOrigin(activeServerOrigin);
  const sharedSuggestion = deriveSharedPreviewOrigin(activeServerOrigin);

  const handleSaveAndVerifyServer = async (rawTarget: string) => {
    const normalized = normalizeServerUrl(rawTarget);
    if (normalized.error || !normalized.url) {
      setServerFeedback({
        kind: 'error',
        text: normalized.error ?? 'Enter a valid server URL.',
      });
      return;
    }

    setServerChecking(true);
    setServerFeedback(null);
    const probe = await testHostedServerHealth(normalized.url);
    setServerChecking(false);

    if (!probe.ok) {
      setServerFeedback({
        kind: 'error',
        text: probe.error ?? 'Could not reach that server URL.',
      });
      return;
    }

    const result = onSetHostedServerUrl(normalized.url);
    if (!result.ok) {
      setServerFeedback({
        kind: 'error',
        text: result.error ?? 'Failed to save server URL.',
      });
      return;
    }

    setServerFeedback({
      kind: 'ok',
      text: `Connected to ${formatHostLabel(normalized.url)}`,
    });
    onToast?.('Hosted server updated');
  };

  const handleTestCurrent = async () => {
    setServerChecking(true);
    setServerFeedback(null);
    const probe = await testHostedServerHealth(activeServerOrigin);
    setServerChecking(false);
    if (probe.ok) {
      setServerFeedback({
        kind: 'ok',
        text: `Server reachable (${probe.activeRooms ?? 0} active rooms)`,
      });
    } else {
      setServerFeedback({
        kind: 'error',
        text: probe.error ?? 'Server unreachable.',
      });
    }
  };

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

            {/* Online Backend (Firebase Mini Server or Dedicated WS Server) */}
            <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#FAF3EA]">
                  <Globe className="h-4 w-4 text-[#DDA35D]" />
                  <span>Online Server</span>
                </div>
                {backendMode === 'server' && (
                  <button
                    type="button"
                    disabled={serverChecking || !activeServerOrigin}
                    onClick={() => void handleTestCurrent()}
                    className="text-xs font-semibold text-[#DDA35D] hover:underline disabled:opacity-40"
                  >
                    {serverChecking ? 'Checking…' : 'Test'}
                  </button>
                )}
              </div>

              {firebaseAvailable && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSetBackendMode('firebase');
                      setServerFeedback(null);
                      onToast?.('Switched to Firebase Mini Server');
                    }}
                    className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition active:scale-95 ${
                      backendMode === 'firebase'
                        ? 'border-[#FAF3EA]/60 bg-[#C84E32] text-[#FAF3EA]'
                        : 'border-[#E8C8A0]/12 bg-[#160F0B]/70 text-[#B8A394] hover:text-[#FAF3EA]'
                    }`}
                  >
                    Firebase Mini
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSetBackendMode('server');
                      setServerFeedback(null);
                      onToast?.('Switched to Dedicated WS Server');
                    }}
                    className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition active:scale-95 ${
                      backendMode === 'server'
                        ? 'border-[#FAF3EA]/60 bg-[#C84E32] text-[#FAF3EA]'
                        : 'border-[#E8C8A0]/12 bg-[#160F0B]/70 text-[#B8A394] hover:text-[#FAF3EA]'
                    }`}
                  >
                    Dedicated Server
                  </button>
                </div>
              )}

              {backendMode === 'firebase' ? (
                <div className="space-y-2 text-[11px]">
                  <p className="leading-snug text-[#DFCBBB]">
                    Google Cloud Firestore mini server for quick team demos &amp; pitch testing. Switch to Dedicated Server anytime.
                  </p>
                  <div className="rounded-xl border border-[#E8C8A0]/12 bg-[#160F0B] px-2.5 py-2 text-[#FAF3EA]">
                    {firebaseUser ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">
                          {firebaseUser.email || firebaseUser.displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void onSignOutGoogle().then(() =>
                              onToast?.('Signed out of Firebase')
                            );
                          }}
                          className="shrink-0 font-semibold text-[#DDA35D] hover:underline"
                        >
                          Sign Out
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#B8A394]">Not signed in</span>
                        <button
                          type="button"
                          onClick={() => void onSignInGoogle()}
                          className="shrink-0 font-semibold text-[#DDA35D] hover:underline"
                        >
                          Sign in with Google
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="truncate font-mono text-[11px] text-[#B8A394]">
                    {formatHostLabel(activeServerOrigin)}
                  </div>

                  {isPreviewHost && (
                    <p className="text-[11px] leading-snug text-[#F2D9BD]">
                      Preview servers block external friends. Point both Web &amp; APK to one public hosted URL.
                    </p>
                  )}

                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={serverDraft}
                      onChange={(e) => setServerDraft(e.target.value)}
                      placeholder="https://your-server.run.app"
                      className="min-w-0 flex-1 rounded-xl border border-[#E8C8A0]/15 bg-[#160F0B] px-2.5 py-2 font-mono text-[11px] text-[#FAF3EA] placeholder-[#B8A394]/60 outline-none focus:border-[#DDA35D]"
                    />
                    <button
                      type="button"
                      disabled={serverChecking || !serverDraft.trim()}
                      onClick={() => void handleSaveAndVerifyServer(serverDraft)}
                      className="inline-flex items-center justify-center rounded-xl border border-[#E8C8A0]/20 bg-[#FAF3EA]/10 px-3 py-2 text-xs font-semibold text-[#FAF3EA] transition active:scale-95 disabled:opacity-40"
                    >
                      {serverChecking ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        'Save'
                      )}
                    </button>
                  </div>

                  {(sharedSuggestion || isCustomServer) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {sharedSuggestion && (
                        <button
                          type="button"
                          disabled={serverChecking}
                          onClick={() => {
                            setServerDraft(sharedSuggestion);
                            void handleSaveAndVerifyServer(sharedSuggestion);
                          }}
                          className="font-semibold text-[#DDA35D] hover:underline"
                        >
                          Use Shared App URL
                        </button>
                      )}
                      {isCustomServer && (
                        <button
                          type="button"
                          onClick={() => {
                            const res = onSetHostedServerUrl(null);
                            setServerDraft(res.origin);
                            setServerFeedback(null);
                            onToast?.('Reset to default server');
                          }}
                          className="inline-flex items-center gap-1 text-[#B8A394] hover:text-[#FAF3EA]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </button>
                      )}
                    </div>
                  )}

                  {serverFeedback && (
                    <div
                      className={`flex items-start gap-1.5 text-[11px] leading-snug ${
                        serverFeedback.kind === 'ok'
                          ? 'text-[#7FD199]'
                          : 'text-[#FF9D9D]'
                      }`}
                    >
                      {serverFeedback.kind === 'ok' ? (
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{serverFeedback.text}</span>
                    </div>
                  )}
                </>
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
