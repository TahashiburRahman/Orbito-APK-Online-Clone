import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, DoorOpen, Loader2, RefreshCw } from 'lucide-react';
import { soundEngine } from './audio/SoundEngine.ts';
import { GameHud } from './components/GameHud.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { ShopModal } from './components/ShopModal.tsx';
import { StatsModal } from './components/StatsModal.tsx';
import { TitleScreen } from './components/TitleScreen.tsx';
import { WinOverlay } from './components/WinOverlay.tsx';
import { chooseAIMove } from './game/ai.ts';
import {
  applyMoveOpponentMarble,
  applyOrbit,
  applyPlaceMarble,
  canSelectOpponentMarble,
  createInitialState,
  getAdjacentEmptyCells,
} from './game/rules.ts';
import type { AIDifficulty, GameMode, OrbitoState } from './game/types.ts';
import { useOnlineRoom } from './network/useOnlineRoom.ts';
import { OfflineIndicator } from './pwa/OfflineIndicator.tsx';
import {
  BOARD_THEMES,
  loadBoardTheme,
  saveBoardTheme,
  type BoardThemeId,
} from './three/boardThemes.ts';
import { MARBLE_SKINS, type MarbleSkinId } from './three/marbleSkins.ts';
import {
  type CameraPreset,
  OrbitoSceneController,
} from './three/OrbitoScene.ts';
import {
  isVibrationEnabled,
  setVibrationEnabled,
  vibrateOrbit,
  vibratePlace,
  vibrateTap,
  vibrateWin,
} from './utils/haptics.ts';
import {
  equipMarbleSkin,
  loadPlayerProfile,
  type PlayerProfile,
  purchaseBoardSkin,
  purchaseMarbleSkin,
  recordProfileMatch,
  resetProfileStats,
  updateProfileUsername,
} from './utils/playerProfile.ts';
import { formatFriendlyError, getRuntimeLabel } from './utils/runtimeEnv.ts';
import { parseRoomCodeFromInput } from './utils/serverConfig.ts';

function readInitialRoomCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return parseRoomCodeFromInput(window.location.href);
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<OrbitoSceneController | null>(null);

  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(() =>
    readInitialRoomCodeFromUrl()
  );
  const [pendingSwitchRoomCode, setPendingSwitchRoomCode] = useState<string | null>(
    null
  );
  const [screen, setScreen] = useState<'title' | 'playing'>('title');
  const [mode, setMode] = useState<GameMode>('pvp');
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [localGameState, setLocalGameState] = useState<OrbitoState>(() =>
    createInitialState()
  );
  const [isAnimating, setIsAnimating] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [actionMode, setActionMode] = useState<'place' | 'move'>('place');
  const [showWinModal, setShowWinModal] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showShop, setShowShop] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>(() => loadBoardTheme());
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [sceneStatus, setSceneStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [sceneRetryTick, setSceneRetryTick] = useState(0);
  const [isExportingGlb, setIsExportingGlb] = useState(false);

  const [profile, setProfile] = useState<PlayerProfile>(() =>
    loadPlayerProfile()
  );
  const [soundEnabled, setSoundEnabled] = useState(() =>
    soundEngine.isSoundEnabled()
  );
  const [musicEnabled, setMusicEnabled] = useState(() =>
    soundEngine.isMusicEnabled()
  );
  const [vibrationPref, setVibrationPref] = useState(() =>
    isVibrationEnabled()
  );

  const online = useOnlineRoom({ initialRoomCode });
  const animTimerRef = useRef<number | null>(null);
  const winModalTimerRef = useRef<number | null>(null);
  const aiTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastAudioSeqRef = useRef<number>(0);
  const recordedMatchKeyRef = useRef<string | null>(null);
  const playedWinSeqRef = useRef<number | null>(null);
  const prevOnlineStateRef = useRef<{ code: string; status: string; seq: number } | null>(null);

  const clearMatchTimers = useCallback(() => {
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (winModalTimerRef.current !== null) {
      window.clearTimeout(winModalTimerRef.current);
      winModalTimerRef.current = null;
    }
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearMatchTimers();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [clearMatchTimers]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2000);
  }, []);

  const activeGameState =
    mode === 'online' && online.room ? online.room.game : localGameState;

  useEffect(() => {
    if (online.room && initialRoomCode === online.room.code) {
      setInitialRoomCode(null);
    }
    const shouldEnterMatch =
      online.room &&
      (online.room.status === 'playing' ||
        (online.room.status === 'finished' && online.mySeat === null));

    if (shouldEnterMatch && online.room) {
      const prev = prevOnlineStateRef.current;
      const curCode = online.room.code;
      const curStatus = online.room.status;
      const curSeq = online.room.game.actionSeq;
      const isNewMatch =
        !prev ||
        prev.code !== curCode ||
        prev.status !== curStatus ||
        (curSeq === 0 && prev.seq > 0);

      prevOnlineStateRef.current = { code: curCode, status: curStatus, seq: curSeq };

      if (isNewMatch) {
        clearMatchTimers();
        setMode('online');
        setShowWinModal(curStatus === 'finished');
        setIsPaused(false);
        setIsAnimating(false);
        setActionMode('place');
        recordedMatchKeyRef.current = null;
        playedWinSeqRef.current = null;
        setScreen('playing');
      }
    } else if (online.room) {
      prevOnlineStateRef.current = {
        code: online.room.code,
        status: online.room.status,
        seq: online.room.game.actionSeq,
      };
    } else {
      prevOnlineStateRef.current = null;
      if (mode === 'online' && screen === 'playing') {
        clearMatchTimers();
        setScreen('title');
      }
    }
  }, [online.room, online.mySeat, initialRoomCode, mode, screen, clearMatchTimers]);

  useEffect(() => {
    if (screen !== 'playing') {
      lastAudioSeqRef.current = activeGameState.actionSeq;
      return;
    }

    const seq = activeGameState.actionSeq;
    if (seq === 0) {
      lastAudioSeqRef.current = 0;
      setShowWinModal(false);
      setIsAnimating(false);
      setActionMode('place');
      return;
    }

    if (seq !== lastAudioSeqRef.current && activeGameState.lastAction) {
      lastAudioSeqRef.current = seq;
      const act = activeGameState.lastAction;

      if (act.type === 'place') {
        soundEngine.playPlace();
        vibratePlace();
        setActionMode('place');
        setIsAnimating(true);
        if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
        animTimerRef.current = window.setTimeout(() => setIsAnimating(false), 320);
      } else if (act.type === 'move') {
        soundEngine.playSlide();
        vibratePlace();
        setActionMode('place');
        setIsAnimating(true);
        if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
        animTimerRef.current = window.setTimeout(() => setIsAnimating(false), 300);
      } else if (act.type === 'orbit') {
        soundEngine.playOrbit();
        vibrateOrbit();
        setActionMode('place');
        setIsAnimating(true);
        if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
        animTimerRef.current = window.setTimeout(() => {
          animTimerRef.current = null;
          setIsAnimating(false);
        }, 620);
      }
    }
  }, [screen, activeGameState]);

  useEffect(() => {
    if (screen === 'playing' && activeGameState.winner !== null && !isAnimating) {
      if (winModalTimerRef.current !== null) window.clearTimeout(winModalTimerRef.current);
      winModalTimerRef.current = window.setTimeout(() => {
        winModalTimerRef.current = null;
        if (playedWinSeqRef.current !== activeGameState.actionSeq) {
          playedWinSeqRef.current = activeGameState.actionSeq;
          soundEngine.playWin();
          vibrateWin();
        }
        setShowWinModal(true);
      }, 120);
    }
    return () => {
      if (winModalTimerRef.current !== null) {
        window.clearTimeout(winModalTimerRef.current);
        winModalTimerRef.current = null;
      }
    };
  }, [screen, activeGameState.winner, activeGameState.actionSeq, isAnimating]);

  useEffect(() => {
    const winner = activeGameState.winner;
    if (screen !== 'playing' || winner === null) return;
    if (mode === 'online' && !online.mySeat) return;

    const matchKey =
      mode === 'online' && online.room
        ? `online:${online.room.code}:${activeGameState.actionSeq}`
        : `local:${mode}:${activeGameState.turnCount}:${activeGameState.actionSeq}`;

    if (recordedMatchKeyRef.current === matchKey) return;
    recordedMatchKeyRef.current = matchKey;

    let outcome: 'win' | 'loss' | 'draw' = 'draw';
    if (winner === 'draw') {
      outcome = 'draw';
    } else if (mode === 'online') {
      outcome = winner === online.mySeat ? 'win' : 'loss';
    } else {
      outcome = winner === 'white' ? 'win' : 'loss';
    }

    setProfile((prev) => recordProfileMatch(prev, outcome));
  }, [
    screen,
    mode,
    online.room,
    online.mySeat,
    activeGameState.winner,
    activeGameState.turnCount,
    activeGameState.actionSeq,
  ]);

  const canInteract =
    screen === 'playing' &&
    !isAnimating &&
    !isAiThinking &&
    !isPaused &&
    !showRules &&
    !showSettings &&
    !showStats &&
    !showShop &&
    activeGameState.winner === null &&
    (mode === 'pvp' ||
      (mode === 'ai' && activeGameState.currentPlayer === 'white') ||
      (mode === 'online' &&
        online.room?.status === 'playing' &&
        online.mySeat === activeGameState.currentPlayer));

  const [onlineSelectedCell, setOnlineSelectedCell] = useState<number | null>(null);

  useEffect(() => {
    setOnlineSelectedCell(null);
  }, [online.room?.game.actionSeq]);

  const effectiveGameState: OrbitoState =
    mode === 'online'
      ? { ...activeGameState, selectedOpponentCell: onlineSelectedCell }
      : activeGameState;

  const interactionRef = useRef({
    canInteract,
    mode,
    actionMode,
    activeGameState: effectiveGameState,
    online,
  });
  interactionRef.current = {
    canInteract,
    mode,
    actionMode,
    activeGameState: effectiveGameState,
    online,
  };

  const latestThemeRef = useRef<BoardThemeId>(boardTheme);
  latestThemeRef.current = boardTheme;

  const latestMarbleSkinRef = useRef<MarbleSkinId>(profile.equippedMarbleSkin);
  latestMarbleSkinRef.current = profile.equippedMarbleSkin;

  const latestVisualStateRef = useRef({
    isTitleMode: screen === 'title',
    canInteract,
    gameState: effectiveGameState,
  });
  latestVisualStateRef.current = {
    isTitleMode: screen === 'title',
    canInteract,
    gameState: effectiveGameState,
  };

  const handleCellClick = useCallback((cellIndex: number) => {
    soundEngine.unlock();
    const {
      canInteract: allowed,
      mode: m,
      actionMode: actMode,
      activeGameState: gs,
      online: net,
    } = interactionRef.current;
    if (!allowed || gs.turnStep !== 'action') return;

    if (gs.selectedOpponentCell !== null) {
      if (gs.selectedOpponentCell === cellIndex) {
        soundEngine.playUiTap();
        vibrateTap();
        setActionMode('place');
        if (m === 'online' && net.room) {
          setOnlineSelectedCell(null);
        } else {
          setLocalGameState((prev) => ({ ...prev, selectedOpponentCell: null }));
        }
        return;
      }

      const validTargets = getAdjacentEmptyCells(gs.board, gs.selectedOpponentCell);
      if (validTargets.includes(cellIndex)) {
        if (m === 'online') {
          const from = gs.selectedOpponentCell;
          setOnlineSelectedCell(null);
          net.sendAction({ type: 'move', from, to: cellIndex });
        } else {
          const next = applyMoveOpponentMarble(gs, gs.selectedOpponentCell, cellIndex);
          if (next) setLocalGameState(next);
        }
        return;
      }
    }

    if (canSelectOpponentMarble(gs, cellIndex)) {
      soundEngine.playUiTap();
      vibrateTap();
      setActionMode('move');
      if (m === 'online') {
        setOnlineSelectedCell(cellIndex);
      } else {
        setLocalGameState((prev) => ({ ...prev, selectedOpponentCell: cellIndex }));
      }
      return;
    }

    if (actMode === 'move' && gs.selectedOpponentCell === null) {
      if (gs.supplies[gs.currentPlayer] === 0) {
        showToast('Select an opponent marble to move');
        return;
      }
    }

    if (gs.board[cellIndex] === 'empty' && gs.supplies[gs.currentPlayer] > 0) {
      if (m === 'online') {
        setOnlineSelectedCell(null);
        net.sendAction({ type: 'place', cell: cellIndex });
      } else {
        const next = applyPlaceMarble(gs, cellIndex);
        if (next) setLocalGameState(next);
      }
    }
  }, [showToast]);

  const handleOrbitClick = useCallback(() => {
    soundEngine.unlock();
    const { canInteract: allowed, mode: m, activeGameState: gs, online: net } =
      interactionRef.current;
    if (!allowed || gs.turnStep !== 'orbit') return;

    if (m === 'online') {
      net.sendOrbit();
    } else {
      const next = applyOrbit(gs);
      if (next) setLocalGameState(next);
    }
  }, []);

  // Mount Three.js scene with loading frame + WebGL error/context recovery
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    setSceneStatus('loading');
    setSceneError(null);

    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      let ctrl: OrbitoSceneController | null = null;
      const syncSceneReady = (instance: OrbitoSceneController) => {
        instance.setBoardTheme(latestThemeRef.current);
        instance.setMarbleSkin(latestMarbleSkinRef.current);
        instance.updateState(latestVisualStateRef.current);
        setSceneStatus('ready');
        setSceneError(null);
      };

      try {
        ctrl = new OrbitoSceneController(
          container,
          {
            onCellClick: handleCellClick,
            onOrbitClick: handleOrbitClick,
            onReady: () => {
              if (cancelled || !ctrl) return;
              syncSceneReady(ctrl);
            },
            onContextLost: () => {
              if (cancelled) return;
              setSceneStatus('error');
              setSceneError(
                '3D graphics context was interrupted by your device or browser. Tap Retry 3D Board or reload the app.'
              );
            },
            onContextRestored: () => {
              if (cancelled || !ctrl) return;
              syncSceneReady(ctrl);
              showToast('3D graphics restored');
            },
          },
          latestThemeRef.current,
          latestMarbleSkinRef.current
        );
        if (cancelled) {
          ctrl.dispose();
          return;
        }
        sceneRef.current = ctrl;
        syncSceneReady(ctrl);
      } catch (err) {
        if (cancelled) return;
        setSceneStatus('error');
        setSceneError(
          formatFriendlyError(
            err,
            'Unable to start 3D WebGL graphics on this device. Make sure WebGL / hardware acceleration is enabled and try again.'
          )
        );
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (sceneRef.current) {
        sceneRef.current.dispose();
        sceneRef.current = null;
      }
    };
  }, [handleCellClick, handleOrbitClick, showToast, sceneRetryTick]);

  // Apply board skin live without rebuilding geometry
  useEffect(() => {
    const theme = BOARD_THEMES[boardTheme];
    saveBoardTheme(boardTheme);
    sceneRef.current?.setBoardTheme(boardTheme);
    const root = document.documentElement.style;
    root.setProperty('--orbito-accent', theme.uiAccent);
    root.setProperty('--orbito-accent-dark', theme.uiAccentDark);
    root.setProperty('--orbito-highlight', theme.uiHighlight);
    root.setProperty('--orbito-bg', theme.backdropHex);
  }, [boardTheme]);

  // Apply marble skin live without rebuilding geometry
  useEffect(() => {
    sceneRef.current?.setMarbleSkin(profile.equippedMarbleSkin);
  }, [profile.equippedMarbleSkin]);

  useEffect(() => {
    sceneRef.current?.updateState({
      isTitleMode: screen === 'title',
      canInteract,
      gameState: effectiveGameState,
    });
  }, [screen, canInteract, effectiveGameState]);

  useEffect(() => {
    if (
      screen !== 'playing' ||
      mode !== 'ai' ||
      isAnimating ||
      isPaused ||
      localGameState.winner !== null ||
      localGameState.currentPlayer !== 'black'
    ) {
      setIsAiThinking(false);
      return;
    }

    if (localGameState.turnStep === 'action') {
      setIsAiThinking(true);
      aiTimerRef.current = window.setTimeout(() => {
        setIsAiThinking(false);
        setLocalGameState((prev) => {
          if (
            prev.winner !== null ||
            prev.currentPlayer !== 'black' ||
            prev.turnStep !== 'action'
          ) {
            return prev;
          }
          const aiMove = chooseAIMove(prev, aiDifficulty);
          if (aiMove.type === 'place') {
            return applyPlaceMarble(prev, aiMove.cell) ?? prev;
          }
          return applyMoveOpponentMarble(prev, aiMove.from, aiMove.to) ?? prev;
        });
      }, 800);
    } else if (localGameState.turnStep === 'orbit') {
      aiTimerRef.current = window.setTimeout(() => {
        setLocalGameState((prev) => {
          if (
            prev.winner !== null ||
            prev.currentPlayer !== 'black' ||
            prev.turnStep !== 'orbit'
          ) {
            return prev;
          }
          return applyOrbit(prev) ?? prev;
        });
      }, 520);
    }

    return () => {
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, [screen, mode, aiDifficulty, isAnimating, isPaused, localGameState]);

  // Native Capacitor Android integration: StatusBar, SplashScreen, Deep Links, App Lifecycle & Back Button
  const nativeBridgeStateRef = useRef({
    screen,
    showShop,
    showRules,
    showSettings,
    showStats,
    isPaused,
    showWinModal,
    pendingSwitchRoomCode,
    activeRoomCode: online.room?.code ?? null,
    isSearchingRandom: online.isSearchingRandom,
  });
  nativeBridgeStateRef.current = {
    screen,
    showShop,
    showRules,
    showSettings,
    showStats,
    isPaused,
    showWinModal,
    pendingSwitchRoomCode,
    activeRoomCode: online.room?.code ?? null,
    isSearchingRandom: online.isSearchingRandom,
  };

  const handleIncomingDeepLinkUrl = useCallback(
    (rawUrl: string | undefined | null) => {
      const code = parseRoomCodeFromInput(rawUrl);
      if (!code) return;
      const state = nativeBridgeStateRef.current;
      if (state.activeRoomCode === code) {
        return;
      }
      if (state.screen === 'playing' || state.activeRoomCode) {
        setPendingSwitchRoomCode(code);
        return;
      }
      setInitialRoomCode(code);
    },
    []
  );

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;

    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: '#1A120E' }).catch(() => {});
    void StatusBar.hide().catch(() => {});

    void CapacitorApp.getLaunchUrl()
      .then((launch) => {
        if (active && launch?.url) {
          handleIncomingDeepLinkUrl(launch.url);
        }
      })
      .catch(() => {});

    const urlHandlePromise = CapacitorApp.addListener('appUrlOpen', (event) => {
      if (active && event.url) {
        handleIncomingDeepLinkUrl(event.url);
      }
    });

    const stateHandlePromise = CapacitorApp.addListener(
      'appStateChange',
      ({ isActive }) => {
        if (!active) return;
        soundEngine.setAppActive(isActive);
        if (isActive) {
          online.notifyAppResumed();
        }
      }
    );

    const backHandlePromise = CapacitorApp.addListener('backButton', () => {
      if (!active) return;
      const st = nativeBridgeStateRef.current;
      if (st.pendingSwitchRoomCode) {
        setPendingSwitchRoomCode(null);
        return;
      }
      if (st.showShop) {
        setShowShop(false);
        return;
      }
      if (st.showRules) {
        setShowRules(false);
        return;
      }
      if (st.showSettings) {
        setShowSettings(false);
        return;
      }
      if (st.showStats) {
        setShowStats(false);
        return;
      }
      if (st.isPaused) {
        setIsPaused(false);
        return;
      }
      if (st.screen === 'playing') {
        if (st.showWinModal) {
          setShowWinModal(false);
          if (online.room?.status !== 'finished') {
            online.leaveRoom();
          }
          setScreen('title');
        } else {
          setIsPaused(true);
        }
        return;
      }
      if (st.isSearchingRandom) {
        online.cancelRandomMatch();
        return;
      }
      if (st.activeRoomCode) {
        online.leaveRoom();
        return;
      }
      void CapacitorApp.exitApp().catch(() => {});
    });

    const fallbackSplashTimer = window.setTimeout(() => {
      void SplashScreen.hide().catch(() => {});
    }, 1200);

    return () => {
      active = false;
      window.clearTimeout(fallbackSplashTimer);
      void urlHandlePromise.then((h) => h.remove()).catch(() => {});
      void stateHandlePromise.then((h) => h.remove()).catch(() => {});
      void backHandlePromise.then((h) => h.remove()).catch(() => {});
    };
  }, [handleIncomingDeepLinkUrl, online]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (sceneStatus === 'ready' || sceneStatus === 'error') {
      void SplashScreen.hide().catch(() => {});
    }
  }, [sceneStatus]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        if (screen === 'playing' && canInteract && effectiveGameState.turnStep === 'orbit') {
          e.preventDefault();
          handleOrbitClick();
        }
      } else if (e.code === 'Escape') {
        if (pendingSwitchRoomCode) setPendingSwitchRoomCode(null);
        else if (showShop) setShowShop(false);
        else if (showRules) setShowRules(false);
        else if (showSettings) setShowSettings(false);
        else if (showStats) setShowStats(false);
        else if (isPaused) setIsPaused(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    canInteract,
    effectiveGameState.turnStep,
    pendingSwitchRoomCode,
    showShop,
    showRules,
    showSettings,
    showStats,
    isPaused,
    handleOrbitClick,
  ]);

  const triggerUiFeedback = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiTap();
    vibrateTap();
  }, []);

  const startLocalMatch = (selectedMode: 'pvp' | 'ai') => {
    triggerUiFeedback();
    clearMatchTimers();
    if (online.room) {
      online.leaveRoom();
    }
    recordedMatchKeyRef.current = null;
    playedWinSeqRef.current = null;
    setMode(selectedMode);
    setLocalGameState(createInitialState());
    setActionMode('place');
    setIsPaused(false);
    setShowWinModal(false);
    setIsAnimating(false);
    setIsAiThinking(false);
    setScreen('playing');
  };

  const handleRestartOrRematch = () => {
    triggerUiFeedback();
    if (mode === 'online') {
      online.requestRematch();
    } else {
      clearMatchTimers();
      recordedMatchKeyRef.current = null;
      playedWinSeqRef.current = null;
      setLocalGameState(createInitialState());
      setActionMode('place');
      setIsPaused(false);
      setShowWinModal(false);
      setIsAnimating(false);
      setIsAiThinking(false);
    }
  };

  const handleExitToMenu = () => {
    triggerUiFeedback();
    clearMatchTimers();
    if (mode === 'online' && online.room?.status !== 'finished') {
      online.leaveRoom();
    }
    setIsPaused(false);
    setShowWinModal(false);
    setIsAnimating(false);
    setIsAiThinking(false);
    setScreen('title');
  };

  const handleToggleSound = () => {
    soundEngine.unlock();
    const next = !soundEnabled;
    soundEngine.setSoundEnabled(next);
    setSoundEnabled(next);
    vibrateTap();
  };

  const handleToggleMusic = () => {
    soundEngine.unlock();
    const next = !musicEnabled;
    soundEngine.setMusicEnabled(next);
    setMusicEnabled(next);
    vibrateTap();
  };

  const handleToggleVibration = () => {
    const next = !vibrationPref;
    setVibrationEnabled(next);
    setVibrationPref(next);
    soundEngine.unlock();
    soundEngine.playUiTap();
  };

  const handleSelectPlaceMode = () => {
    setActionMode('place');
    if (effectiveGameState.selectedOpponentCell !== null) {
      if (mode === 'online') {
        setOnlineSelectedCell(null);
      } else {
        setLocalGameState((prev) => ({ ...prev, selectedOpponentCell: null }));
      }
    }
  };

  const handleSelectMoveMode = () => {
    if (actionMode === 'move' && effectiveGameState.selectedOpponentCell === null) {
      setActionMode('place');
      return;
    }
    setActionMode('move');
    if (effectiveGameState.selectedOpponentCell === null) {
      showToast('Tap an opponent marble to slide');
    }
  };

  const handleToggleCameraPreset = useCallback(() => {
    setCameraPreset((prev) => {
      const next: CameraPreset = prev === 'iso' ? 'top' : 'iso';
      sceneRef.current?.setCameraPreset(next);
      return next;
    });
  }, []);

  const handleBuyOrEquipBoardSkin = (skinId: BoardThemeId, price: number) => {
    triggerUiFeedback();
    if (profile.ownedBoardSkins.includes(skinId)) {
      setBoardTheme(skinId);
      showToast(`Equipped ${BOARD_THEMES[skinId].label}`);
      return;
    }
    const updated = purchaseBoardSkin(profile, skinId, price);
    if (!updated) {
      showToast('Not enough coins');
      return;
    }
    setProfile(updated);
    setBoardTheme(skinId);
    showToast(`Unlocked ${BOARD_THEMES[skinId].label}`);
  };

  const handleBuyOrEquipMarbleSkin = (skinId: MarbleSkinId, price: number) => {
    triggerUiFeedback();
    if (profile.ownedMarbleSkins.includes(skinId)) {
      const updated = equipMarbleSkin(profile, skinId);
      setProfile(updated);
      showToast(`Equipped ${MARBLE_SKINS[skinId].label}`);
      return;
    }
    const updated = purchaseMarbleSkin(profile, skinId, price);
    if (!updated) {
      showToast('Not enough coins');
      return;
    }
    setProfile(updated);
    showToast(`Unlocked ${MARBLE_SKINS[skinId].label}`);
  };

  const handleExportGlb = useCallback(async () => {
    if (isExportingGlb) return;
    triggerUiFeedback();
    if (!sceneRef.current || sceneStatus !== 'ready') {
      showToast('3D board is still loading — try again in a moment');
      return;
    }
    setIsExportingGlb(true);
    try {
      const blob = await sceneRef.current.exportBoardGlb();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `flexiq-orbito-${boardTheme}-176mm.glb`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Exported 176mm .glb board');
    } catch (err) {
      showToast(
        `Export failed: ${formatFriendlyError(err, 'Could not generate 3D .glb file')}`
      );
    } finally {
      setIsExportingGlb(false);
    }
  }, [boardTheme, isExportingGlb, sceneStatus, showToast, triggerUiFeedback]);

  return (
    <div
      className="relative h-full w-full overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: 'var(--orbito-bg)' }}
    >
      {/* Isolated WebGL Three.js Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* 3D Scene Initial Loading Overlay */}
      {sceneStatus === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center px-6"
        >
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#E8C8A0]/20 bg-[#18100C]/92 px-6 py-5 text-center shadow-2xl">
            <Loader2 className="h-7 w-7 animate-spin text-[#DDA35D]" />
            <div>
              <p className="text-sm font-bold tracking-wide text-[#FAF3EA]">
                Preparing 3D Board…
              </p>
              <p className="mt-0.5 text-[11px] text-[#E8C8A0]/70">
                Generating wood grain textures &amp; WebGL scene
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3D / WebGL Error & Recovery Overlay */}
      {sceneStatus === 'error' && (
        <div
          role="alert"
          className="pointer-events-auto fixed inset-0 z-[55] flex items-center justify-center bg-black/80 px-5"
        >
          <div className="wood-panel w-full max-w-sm rounded-3xl border border-[#E8C8A0]/20 p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E57373]/40 bg-[#C84E32]/20 text-[#FFAB91]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <p className="mt-3 inline-flex rounded-full border border-[#E8C8A0]/15 bg-[#FAF3EA]/8 px-2.5 py-0.5 text-[10px] font-bold tracking-widest text-[#DDA35D] uppercase">
              {getRuntimeLabel()}
            </p>
            <h2
              className="mt-2 text-lg font-bold tracking-wide text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              3D Display Error
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#E8C8A0]/85">
              {sceneError ??
                '3D graphics failed to initialize on this device. Try retrying or reloading the app.'}
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setSceneRetryTick((t) => t + 1)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#D66A50] to-[#9F3526] px-3 py-2.5 text-xs font-bold tracking-wide text-[#FAF3EA] uppercase shadow-lg transition active:scale-95"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry 3D Board
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 rounded-xl border border-[#E8C8A0]/20 bg-[#FAF3EA]/10 px-3 py-2.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/15"
              >
                Reload App
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Slide-In Auto-Dismiss Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 animate-orbito-slide-down"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <div className="wood-panel rounded-full border border-[#C84E32]/70 px-4 py-2 text-xs font-semibold text-[#FAF3EA] shadow-2xl">
            {toastMessage}
          </div>
        </div>
      )}

      {screen === 'title' && (
        <TitleScreen
          initialRoomCode={initialRoomCode}
          profile={profile}
          onUpdateUsername={(nextName) =>
            setProfile((prev) => updateProfileUsername(prev, nextName))
          }
          aiDifficulty={aiDifficulty}
          onChangeAIDifficulty={(diff) => {
            triggerUiFeedback();
            setAiDifficulty(diff);
          }}
          onStartPvP={() => startLocalMatch('pvp')}
          onStartAI={() => startLocalMatch('ai')}
          online={online}
          onOpenSettings={() => setShowSettings(true)}
          onOpenStats={() => setShowStats(true)}
          onOpenShop={() => setShowShop(true)}
          onFriendsClick={() => showToast('Friends — Coming Soon!')}
          onOfflineToast={showToast}
          onTapFeedback={triggerUiFeedback}
        />
      )}

      {(screen === 'playing' || (mode === 'online' && online.room !== null)) && (
        <GameHud
          mode={mode}
          aiDifficulty={aiDifficulty}
          player1Name={profile.username}
          marbleSkinId={profile.equippedMarbleSkin}
          gameState={effectiveGameState}
          isAnimating={isAnimating}
          isAiThinking={isAiThinking}
          isPaused={isPaused}
          actionMode={actionMode}
          cameraPreset={cameraPreset}
          onlineRoom={online.room}
          mySeat={online.mySeat}
          shareBaseUrl={online.shareBaseUrl}
          backendMode={online.backendMode}
          onlineNotice={online.notice}
          onlineConnectionState={online.connectionState}
          onlineReconnectAttempt={online.reconnectAttempt}
          onlineError={online.error}
          onRetryOnline={online.retryConnection}
          onToast={showToast}
          isMenuMode={screen === 'title'}
          onSelectPlaceMode={handleSelectPlaceMode}
          onSelectMoveMode={handleSelectMoveMode}
          onOrbit={handleOrbitClick}
          onToggleCameraPreset={handleToggleCameraPreset}
          onPauseToggle={() => setIsPaused((prev) => !prev)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenRules={() => setShowRules(true)}
          onRestart={handleRestartOrRematch}
          onAcceptRematch={() => {
            triggerUiFeedback();
            online.requestRematch();
          }}
          onDeclineRematch={() => {
            triggerUiFeedback();
            online.leaveRoom();
          }}
          onExitToMenu={handleExitToMenu}
          onTapFeedback={triggerUiFeedback}
        />
      )}

      {screen === 'playing' && showWinModal && (
        <WinOverlay
          winner={effectiveGameState.winner}
          turnCount={effectiveGameState.turnCount}
          player1Name={profile.username}
          mode={mode}
          onlineRoom={online.room}
          mySeat={online.mySeat}
          onPlayAgain={handleRestartOrRematch}
          onMainMenu={handleExitToMenu}
        />
      )}

      <SettingsDrawer
        open={showSettings}
        boardTheme={boardTheme}
        ownedBoardSkins={profile.ownedBoardSkins}
        soundEnabled={soundEnabled}
        musicEnabled={musicEnabled}
        vibrationEnabled={vibrationPref}
        onChangeBoardTheme={(id) => {
          triggerUiFeedback();
          setBoardTheme(id);
        }}
        onOpenShop={() => {
          triggerUiFeedback();
          setShowShop(true);
        }}
        onExportGlb={() => void handleExportGlb()}
        isExportingGlb={isExportingGlb}
        onToggleSound={handleToggleSound}
        onToggleMusic={handleToggleMusic}
        onToggleVibration={handleToggleVibration}
        onOpenRules={() => setShowRules(true)}
        onRateApp={() => {
          triggerUiFeedback();
          setShowSettings(false);
          showToast('Thanks for playing Orbito 3D!');
        }}
        backendMode={online.backendMode}
        firebaseAvailable={online.firebaseAvailable}
        firebaseUser={online.firebaseUser}
        onSignInGoogle={online.signInWithGoogle}
        onSignOutGoogle={online.signOutGoogle}
        onToast={showToast}
        onClose={() => setShowSettings(false)}
      />

      <ShopModal
        open={showShop}
        coins={profile.coins}
        ownedBoardSkins={profile.ownedBoardSkins}
        equippedBoardSkin={boardTheme}
        ownedMarbleSkins={profile.ownedMarbleSkins}
        equippedMarbleSkin={profile.equippedMarbleSkin}
        onBuyOrEquipBoardSkin={handleBuyOrEquipBoardSkin}
        onBuyOrEquipMarbleSkin={handleBuyOrEquipMarbleSkin}
        onClose={() => setShowShop(false)}
      />

      <StatsModal
        open={showStats}
        profile={profile}
        onResetStats={() => {
          triggerUiFeedback();
          setProfile((prev) => resetProfileStats(prev));
          showToast('Stats reset');
        }}
        onClose={() => setShowStats(false)}
      />

      <RulesModal
        open={showRules}
        onClose={() => setShowRules(false)}
      />

      {/* Invite Switch Confirmation Modal (protects active matches from abrupt deep-link overwrite) */}
      {pendingSwitchRoomCode && (
        <div
          className="pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 animate-orbito-fade"
          onClick={() => setPendingSwitchRoomCode(null)}
        >
          <div
            className="wood-panel w-full max-w-xs rounded-3xl border border-[#E8C8A0]/20 p-6 text-center shadow-2xl animate-orbito-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-[#DDA35D]/40 bg-[#C84E32]/20 text-[#DDA35D]">
              <DoorOpen className="h-5 w-5" />
            </div>
            <h2
              className="mt-3 text-base font-bold tracking-wider text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Join Invited Room?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#DFCBBB]">
              You opened an invite for room{' '}
              <span className="font-mono font-bold text-[#FAF3EA]">
                {pendingSwitchRoomCode}
              </span>
              . Leave your current match and join it?
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerUiFeedback();
                  setPendingSwitchRoomCode(null);
                }}
                className="flex-1 rounded-2xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 py-2.5 text-xs font-semibold text-[#FAF3EA] transition active:scale-95"
              >
                Stay Here
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetCode = pendingSwitchRoomCode;
                  triggerUiFeedback();
                  setPendingSwitchRoomCode(null);
                  clearMatchTimers();
                  if (online.room) {
                    online.leaveRoom();
                  }
                  setIsPaused(false);
                  setShowWinModal(false);
                  setScreen('title');
                  setInitialRoomCode(targetCode);
                }}
                className="flex-1 rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-2.5 text-xs font-bold text-[#FAF3EA] transition active:scale-95"
              >
                Switch &amp; Join
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
