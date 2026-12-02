import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  Bot,
  Check,
  Eye,
  HelpCircle,
  Link2,
  Loader2,
  LogOut,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  Settings,
  User,
} from 'lucide-react';
import { canSelectOpponentMarble } from '../game/rules.ts';
import type {
  AIDifficulty,
  GameMode,
  OrbitoState,
  PlayerColor,
} from '../game/types.ts';
import type { RoomSnapshot } from '../network/roomTypes.ts';
import { MARBLE_SKINS, type MarbleSkinId } from '../three/marbleSkins.ts';
import type { CameraPreset } from '../three/OrbitoScene.ts';
import {
  buildInviteLink,
  buildWhatsAppInviteMessage,
  type OnlineBackendMode,
} from '../utils/serverConfig.ts';

interface GameHudProps {
  mode: GameMode;
  aiDifficulty: AIDifficulty;
  player1Name: string;
  marbleSkinId: MarbleSkinId;
  gameState: OrbitoState;
  isAnimating: boolean;
  isAiThinking: boolean;
  isPaused: boolean;
  actionMode: 'place' | 'move';
  cameraPreset: CameraPreset;
  onlineRoom: RoomSnapshot | null;
  mySeat: PlayerColor | null;
  shareBaseUrl: string;
  backendMode?: OnlineBackendMode;
  onlineNotice: string | null;
  onlineConnectionState?: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  onlineReconnectAttempt?: number;
  onlineError?: string | null;
  onRetryOnline?: () => void;
  onToast?: (msg: string) => void;
  isMenuMode?: boolean;
  onSelectPlaceMode: () => void;
  onSelectMoveMode: () => void;
  onOrbit: () => void;
  onToggleCameraPreset: () => void;
  onPauseToggle: () => void;
  onOpenSettings: () => void;
  onOpenRules: () => void;
  onRestart: () => void;
  onAcceptRematch?: () => void;
  onDeclineRematch?: () => void;
  onExitToMenu: () => void;
  onTapFeedback: () => void;
}

const MarbleSupplyRow: React.FC<{
  remaining: number;
  color: PlayerColor;
  skinId: MarbleSkinId;
}> = ({ remaining, color, skinId }) => {
  const skin = MARBLE_SKINS[skinId];
  const spec = color === 'white' ? skin.whiteSide : skin.blackSide;
  return (
    <div
      className="flex items-center gap-1"
      aria-label={`${remaining} marbles remaining`}
    >
      {Array.from({ length: 8 }, (_, idx) => {
        const active = idx < remaining;
        return (
          <span
            key={idx}
            className={`h-2.5 w-2.5 rounded-full border transition-all duration-200 sm:h-3 sm:w-3 ${
              active ? 'shadow-sm' : 'border-[#E8C8A0]/15 bg-[#FAF3EA]/5 opacity-30'
            }`}
            style={
              active
                ? {
                    backgroundColor: spec.uiSwatch,
                    borderColor: spec.uiAccentRing,
                  }
                : undefined
            }
          />
        );
      })}
    </div>
  );
};

export const GameHud: React.FC<GameHudProps> = ({
  mode,
  aiDifficulty,
  player1Name,
  marbleSkinId,
  gameState,
  isAnimating,
  isAiThinking,
  isPaused,
  actionMode,
  cameraPreset,
  onlineRoom,
  mySeat,
  shareBaseUrl,
  backendMode = 'server',
  onlineNotice,
  onlineConnectionState = 'idle',
  onlineReconnectAttempt = 0,
  onlineError = null,
  onRetryOnline,
  onToast,
  isMenuMode = false,
  onSelectPlaceMode,
  onSelectMoveMode,
  onOrbit,
  onToggleCameraPreset,
  onPauseToggle,
  onOpenSettings,
  onOpenRules,
  onRestart,
  onAcceptRematch,
  onDeclineRematch,
  onExitToMenu,
  onTapFeedback,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQuitConfirm, setShowQuitConfirm] = useState(false);

  const oppSeat: PlayerColor | null =
    mySeat === 'white' ? 'black' : mySeat === 'black' ? 'white' : null;
  const myPlayer =
    mode === 'online' && onlineRoom && mySeat
      ? onlineRoom.players[mySeat]
      : null;
  const oppPlayer =
    mode === 'online' && onlineRoom && oppSeat
      ? onlineRoom.players[oppSeat]
      : null;
  const hasIncomingRematch = Boolean(
    mode === 'online' &&
      onlineRoom?.status === 'finished' &&
      oppPlayer?.rematchReady &&
      !myPlayer?.rematchReady
  );

  const rematchNotification =
    hasIncomingRematch && onlineRoom && oppPlayer ? (
      <div
        role="status"
        aria-live="polite"
        className="wood-panel pointer-events-auto mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-[#C84E32] px-3.5 py-2.5 shadow-2xl animate-orbito-slide-down"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#B8442C] to-[#D45D3E] text-[#FAF3EA]">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold tracking-wider text-[#DDA35D] uppercase">
                Rematch Request
              </span>
              <span className="font-mono text-[10px] text-[#B8A394]">
                #{onlineRoom.code}
              </span>
            </div>
            <p className="truncate text-xs font-medium text-[#FAF3EA]">
              {oppPlayer.nickname} wants to play again
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onAcceptRematch ?? onRestart}
            className="rounded-xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] px-3 py-1.5 text-xs font-bold text-[#FAF3EA] transition active:scale-95"
          >
            Accept
          </button>
          {onDeclineRematch && (
            <button
              type="button"
              onClick={onDeclineRematch}
              className="rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 px-2.5 py-1.5 text-xs font-medium text-[#D8C5B6] transition active:scale-95 hover:text-[#FAF3EA]"
            >
              Decline
            </button>
          )}
        </div>
      </div>
    ) : null;

  if (isMenuMode) {
    if (!rematchNotification) return null;
    return (
      <div
        className="pointer-events-none fixed inset-x-0 top-14 z-40 px-4"
        style={{ top: 'max(3.75rem, calc(env(safe-area-inset-top) + 3.25rem))' }}
      >
        {rematchNotification}
      </div>
    );
  }

  const p1Label =
    mode === 'online'
      ? onlineRoom?.players.white?.nickname ?? player1Name
      : player1Name;

  const p2Label =
    mode === 'ai'
      ? `AI (${aiDifficulty.charAt(0).toUpperCase() + aiDifficulty.slice(1)})`
      : mode === 'online'
        ? onlineRoom?.players.black?.nickname ?? 'Player 2'
        : 'Player 2';

  const isMyTurn =
    mode === 'pvp'
      ? true
      : mode === 'ai'
        ? gameState.currentPlayer === 'white'
        : mySeat === gameState.currentPlayer;

  const activePlayerName =
    gameState.currentPlayer === 'white' ? p1Label : p2Label;

  const hasMovableOpponent =
    gameState.turnStep === 'action' &&
    gameState.turnCount > 1 &&
    gameState.board.some((_, idx) => canSelectOpponentMarble(gameState, idx));

  const canUsePlace =
    isMyTurn &&
    !isAnimating &&
    !isAiThinking &&
    !isPaused &&
    gameState.winner === null &&
    gameState.turnStep === 'action' &&
    gameState.supplies[gameState.currentPlayer] > 0;

  const canUseMove =
    isMyTurn &&
    !isAnimating &&
    !isAiThinking &&
    !isPaused &&
    gameState.winner === null &&
    gameState.turnStep === 'action' &&
    hasMovableOpponent;

  const canPressOrbit =
    isMyTurn &&
    !isAnimating &&
    !isAiThinking &&
    !isPaused &&
    gameState.winner === null &&
    gameState.turnStep === 'orbit';

  let stepInstruction = '';
  if (gameState.winner !== null) {
    stepInstruction = 'Match Complete';
  } else if (isAiThinking) {
    stepInstruction = 'AI is thinking…';
  } else if (isAnimating) {
    stepInstruction =
      gameState.turnStep === 'orbit'
        ? 'Orbiting counterclockwise…'
        : 'Moving marble…';
  } else if (mode === 'online' && !mySeat) {
    const guestCount = onlineRoom?.viewerCount ?? 1;
    const maxGuests = onlineRoom?.maxGuests ?? 5;
    stepInstruction = `Guest (${guestCount}/${maxGuests}) · ${activePlayerName}'s turn`;
  } else if (mode === 'online' && !isMyTurn) {
    stepInstruction = `Waiting for ${activePlayerName}…`;
  } else if (gameState.turnStep === 'orbit') {
    stepInstruction = 'Step 2: Press Orbit';
  } else if (gameState.selectedOpponentCell !== null) {
    stepInstruction = 'Step 1: Tap empty adjacent slot to slide';
  } else if (actionMode === 'move' && canUseMove) {
    stepInstruction = 'Step 1: Tap an opponent marble to slide';
  } else if (gameState.turnCount === 1) {
    stepInstruction = 'Step 1: Place your marble';
  } else {
    stepInstruction = 'Step 1: Place or move';
  }

  const handleCopyInvite = async () => {
    if (!onlineRoom) return;
    onTapFeedback();
    const inviteUrl = shareBaseUrl
      ? buildInviteLink(shareBaseUrl, onlineRoom.code, backendMode)
      : '';
    const textToCopy = inviteUrl || buildWhatsAppInviteMessage(onlineRoom.code);
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedLink(true);
      onToast?.(
        inviteUrl
          ? 'Invite link copied!'
          : `Room ${onlineRoom.code} invite copied — share the code with friends`
      );
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onToast?.(`Clipboard blocked — share room code ${onlineRoom.code} manually.`);
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between animate-orbito-fade">
      {/* TOP BAR + PLAYER 2 PANEL */}
      <div className="flex flex-col gap-2">
        <header
          className="pointer-events-auto flex h-14 w-full items-center justify-between px-3 sm:px-5"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            height: 'calc(3.5rem + env(safe-area-inset-top))',
          }}
        >
          {/* Left: Back / Home Arrow */}
          <button
            type="button"
            onClick={() => {
              onTapFeedback();
              setShowQuitConfirm(true);
            }}
            className="wood-panel flex h-11 w-11 items-center justify-center rounded-full border border-[#E8C8A0]/15 text-[#FAF3EA] shadow-md transition active:scale-95 hover:border-[#C84E32]/70"
            aria-label="Back to menu"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          {/* Center: Turn Indicator Pill */}
          <div
            className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold tracking-wide shadow-lg transition-all duration-300 ${
              gameState.currentPlayer === 'white'
                ? 'border-[#FAF3EA]/60 bg-[#F4ECE1] text-[#1A120E]'
                : 'border-[#DDA35D]/70 bg-[#261A14] text-[#FAF3EA]'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full border ${
                gameState.currentPlayer === 'white'
                  ? 'border-[#1A120E]/30 bg-white'
                  : 'border-[#DDA35D] bg-[#140D0A]'
              }`}
            />
            <span className="max-w-[140px] truncate">
              {activePlayerName}&apos;s Turn
            </span>
          </div>

          {/* Right: Top-Down Camera Toggle + Room Code + Pause Button */}
          <div className="flex items-center gap-1.5">
            {mode === 'online' && onlineRoom && (onlineRoom.viewerCount ?? 0) > 0 && (
              <div
                className="wood-panel inline-flex h-11 items-center gap-1 rounded-full border border-[#DDA35D]/35 px-2.5 text-[11px] font-semibold text-[#DDA35D]"
                title={`${onlineRoom.viewerCount}/${onlineRoom.maxGuests ?? 5} Guests watching`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>
                  {onlineRoom.viewerCount}/{onlineRoom.maxGuests ?? 5}
                </span>
              </div>
            )}
            {mode === 'online' && onlineRoom && (
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="wood-panel inline-flex h-11 items-center gap-1.5 rounded-full border border-[#C84E32]/50 px-3 font-mono text-xs font-semibold text-[#FAF3EA] transition active:scale-95"
                title="Copy Room Invite Link"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-[#7FD199]" />
                ) : (
                  <Link2 className="h-3.5 w-3.5 text-[#DDA35D]" />
                )}
                <span className="hidden sm:inline">{onlineRoom.code}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onTapFeedback();
                onToggleCameraPreset();
              }}
              className={`wood-panel flex h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold shadow-md transition active:scale-95 ${
                cameraPreset === 'top'
                  ? 'border-[#FAF3EA]/70 text-[#FAF3EA]'
                  : 'border-[#E8C8A0]/15 text-[#D8C5B6] hover:text-[#FAF3EA]'
              }`}
              title={cameraPreset === 'top' ? 'Switch to 3D Angle' : 'Switch to Top-Down View'}
              aria-label="Toggle camera angle"
            >
              <Eye className="h-4 w-4" />
              <span className="hidden sm:inline">
                {cameraPreset === 'top' ? 'Top' : '3D'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onTapFeedback();
                onPauseToggle();
              }}
              className="wood-panel flex h-11 w-11 items-center justify-center rounded-full border border-[#E8C8A0]/15 text-[#FAF3EA] shadow-md transition active:scale-95 hover:border-[#E8C8A0]/45"
              aria-label="Pause game"
            >
              <Pause className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Player 2 Panel (Top, below top bar) */}
        <div className="mx-auto w-full max-w-md px-4">
          <div
            className={`wood-panel flex items-center justify-between rounded-2xl border px-3.5 py-2 transition-colors duration-300 ${
              gameState.currentPlayer === 'black' && gameState.winner === null
                ? 'border-[#DDA35D]/75 shadow-lg'
                : 'border-[#E8C8A0]/12 opacity-90'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#DDA35D] bg-[#1B1410] text-[#FAF3EA]">
                {mode === 'ai' ? (
                  <Bot className="h-4 w-4 text-[#DDA35D]" />
                ) : (
                  <User className="h-4 w-4 text-[#FAF3EA]" />
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[#FAF3EA]">
                  {p2Label}
                  {mode === 'online' && mySeat === 'black' ? ' (You)' : ''}
                </div>
                <div className="text-[10px] text-[#B8A394] tabular-nums">
                  {gameState.supplies.black}/8 marbles
                </div>
              </div>
            </div>
            <MarbleSupplyRow
              remaining={gameState.supplies.black}
              color="black"
              skinId={marbleSkinId}
            />
          </div>
        </div>

        <div className="px-4">{rematchNotification}</div>

        {mode === 'online' && onlineConnectionState === 'reconnecting' && (
          <div
            role="status"
            aria-live="polite"
            className="wood-panel pointer-events-auto mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-[#DDA35D]/60 px-3.5 py-2.5 shadow-xl"
          >
            <div className="flex items-center gap-2.5">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#DDA35D]" />
              <div className="text-xs">
                <div className="font-bold text-[#FAF3EA]">
                  Reconnecting to match server…
                </div>
                <div className="text-[11px] text-[#DFCBBB]">
                  Attempt {Math.max(1, onlineReconnectAttempt)} of 6 — your seat is saved
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitToMenu}
              className="shrink-0 rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 px-2.5 py-1.5 text-xs font-medium text-[#DFCBBB] hover:text-[#FAF3EA]"
            >
              Leave
            </button>
          </div>
        )}

        {mode === 'online' && onlineConnectionState === 'error' && onlineError && (
          <div
            role="alert"
            className="wood-panel pointer-events-auto mx-auto w-full max-w-md rounded-2xl border border-[#E05252]/60 px-3.5 py-3 shadow-2xl"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8A8A]" />
              <div className="min-w-0 flex-1 text-xs">
                <div className="font-bold text-[#FAF3EA]">Connection Error</div>
                <p className="mt-0.5 leading-relaxed text-[#FF9D9D]">{onlineError}</p>
              </div>
            </div>
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={onExitToMenu}
                className="rounded-xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 px-3 py-1.5 text-xs font-medium text-[#DFCBBB] hover:text-[#FAF3EA]"
              >
                Main Menu
              </button>
              {onRetryOnline && (
                <button
                  type="button"
                  onClick={() => {
                    onTapFeedback();
                    onRetryOnline();
                  }}
                  className="rounded-xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] px-3.5 py-1.5 text-xs font-bold text-[#FAF3EA]"
                >
                  Retry
                </button>
              )}
            </div>
          </div>
        )}

        {!rematchNotification &&
          onlineConnectionState !== 'reconnecting' &&
          onlineConnectionState !== 'error' &&
          onlineNotice && (
            <div className="wood-panel mx-auto rounded-full border border-[#C84E32]/50 px-3.5 py-1 text-xs font-medium text-[#FAF3EA] shadow">
              {onlineNotice}
            </div>
          )}
      </div>

      {/* BOTTOM SECTION — Player 1 Panel + Floating Step Text + Action Bar */}
      <div className="flex flex-col gap-2">
        {/* Player 1 Panel + Floating Step Prompt */}
        <div className="mx-auto flex w-full max-w-md flex-col items-center gap-2 px-4">
          <div
            className={`wood-panel flex w-full items-center justify-between rounded-2xl border px-3.5 py-2 transition-colors duration-300 ${
              gameState.currentPlayer === 'white' && gameState.winner === null
                ? 'border-[#C84E32]/85 shadow-lg'
                : 'border-[#E8C8A0]/12 opacity-90'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#C84E32] bg-[#F4ECE1] text-[#1A120E]">
                <User className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[#FAF3EA]">
                  {p1Label}
                  {mode === 'online' && mySeat === 'white' ? ' (You)' : ''}
                </div>
                <div className="text-[10px] text-[#B8A394] tabular-nums">
                  {gameState.supplies.white}/8 marbles
                </div>
              </div>
            </div>
            <MarbleSupplyRow
              remaining={gameState.supplies.white}
              color="white"
              skinId={marbleSkinId}
            />
          </div>

          {/* Floating Step Instruction */}
          <div className="flex flex-col items-center text-center">
            <span
              className={`rounded-full border px-3.5 py-1 text-xs font-semibold tracking-wide transition-colors duration-300 ${
                canPressOrbit
                  ? 'border-[#DDA35D]/70 bg-[#C84E32]/30 text-[#FAF3EA]'
                  : 'border-[#E8C8A0]/12 bg-[#1D130F]/92 text-[#EAD9CA]'
              }`}
            >
              {stepInstruction}
            </span>
            {gameState.fullBoardOrbitsRemaining !== null &&
              gameState.winner === null && (
                <span className="mt-1 font-mono text-[11px] font-semibold text-[#DDA35D] tabular-nums">
                  Tiebreaker: {gameState.fullBoardOrbitsRemaining} orbits left
                </span>
              )}
          </div>
        </div>

        {/* Bottom Smoked-Walnut Frosted Action Bar */}
        <footer
          className="wood-bar pointer-events-auto w-full rounded-t-3xl border-t border-[#E8C8A0]/15 px-3 shadow-[0_-12px_32px_rgba(0,0,0,0.58)]"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="mx-auto grid h-[72px] max-w-md grid-cols-3 items-center gap-2">
            {/* LEFT: Place Marble */}
            <button
              type="button"
              disabled={!canUsePlace}
              onClick={() => {
                onTapFeedback();
                onSelectPlaceMode();
              }}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-2 transition active:scale-95 ${
                canUsePlace &&
                actionMode === 'place' &&
                gameState.selectedOpponentCell === null
                  ? 'bg-[#C84E32]/22 text-[#FAF3EA] ring-1 ring-[#C84E32]/70'
                  : canUsePlace
                    ? 'text-[#DFCBBB] hover:text-[#FAF3EA]'
                    : 'cursor-not-allowed text-[#B8A394]/35'
              }`}
            >
              <PlusCircle className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Place Marble</span>
            </button>

            {/* CENTER: ORBIT Button */}
            <div className="flex justify-center">
              <button
                type="button"
                disabled={!canPressOrbit}
                onClick={() => {
                  onTapFeedback();
                  onOrbit();
                }}
                className={`-mt-4 flex h-13 w-full max-w-[136px] items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold tracking-wider transition active:scale-95 ${
                  canPressOrbit
                    ? 'border border-[#FAF3EA]/40 text-[#FAF3EA] animate-orbito-glow'
                    : 'cursor-not-allowed border border-[#E8C8A0]/10 bg-[#FAF3EA]/5 text-[#B8A394]/45'
                }`}
                style={
                  canPressOrbit
                    ? {
                        fontFamily: 'var(--font-display)',
                        background:
                          'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 55%, var(--orbito-highlight) 100%)',
                      }
                    : { fontFamily: 'var(--font-display)' }
                }
              >
                <RotateCcw
                  className={`h-4 w-4 ${canPressOrbit ? 'animate-spin' : ''}`}
                  style={
                    canPressOrbit
                      ? { animationDuration: '4s', animationDirection: 'reverse' }
                      : undefined
                  }
                />
                <span>ORBIT</span>
              </button>
            </div>

            {/* RIGHT: Move Opponent */}
            <button
              type="button"
              disabled={!canUseMove}
              onClick={() => {
                onTapFeedback();
                onSelectMoveMode();
              }}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-2 transition active:scale-95 ${
                canUseMove &&
                (actionMode === 'move' || gameState.selectedOpponentCell !== null)
                  ? 'bg-[#DDA35D]/20 text-[#FAF3EA] ring-1 ring-[#DDA35D]/70'
                  : canUseMove
                    ? 'text-[#DFCBBB] hover:text-[#FAF3EA]'
                    : 'cursor-not-allowed text-[#B8A394]/35'
              }`}
            >
              <ArrowLeftRight className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Move Opponent</span>
            </button>
          </div>
        </footer>
      </div>

      {/* PAUSE MODAL */}
      {isPaused && (
        <div
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 animate-orbito-fade"
          onClick={onPauseToggle}
        >
          <div
            className="wood-panel w-full max-w-xs rounded-3xl border border-[#E8C8A0]/15 p-6 text-center shadow-2xl animate-orbito-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              className="text-xl font-bold tracking-wider text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Paused
            </h2>
            <p className="mt-1 text-xs text-[#B8A394]">
              Turn {gameState.turnCount} · {activePlayerName}&apos;s Turn
            </p>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  onPauseToggle();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume</span>
              </button>

              {mode !== 'online' && (
                <button
                  type="button"
                  onClick={() => {
                    onTapFeedback();
                    onPauseToggle();
                    onRestart();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/10"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restart</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  onPauseToggle();
                  onOpenRules();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/10"
              >
                <HelpCircle className="h-4 w-4" />
                <span>How to Play</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  onPauseToggle();
                  onOpenSettings();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/10"
              >
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  onPauseToggle();
                  onExitToMenu();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E05252]/40 bg-[#E05252]/10 py-3 text-sm font-semibold text-[#FF8A8A] transition active:scale-95"
              >
                <LogOut className="h-4 w-4" />
                <span>Quit to Menu</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUIT CONFIRMATION DIALOG */}
      {showQuitConfirm && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-orbito-fade"
          onClick={() => setShowQuitConfirm(false)}
        >
          <div
            className="wood-panel w-full max-w-xs rounded-3xl border border-[#E8C8A0]/15 p-6 text-center shadow-2xl animate-orbito-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              className="text-lg font-bold tracking-wider text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Quit Game?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#B8A394]">
              Quit game? Progress will be lost.
            </p>

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  setShowQuitConfirm(false);
                }}
                className="flex-1 rounded-2xl border border-[#E8C8A0]/15 bg-[#FAF3EA]/5 py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => {
                  onTapFeedback();
                  setShowQuitConfirm(false);
                  onExitToMenu();
                }}
                className="flex-1 rounded-2xl bg-[#E05252] py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
