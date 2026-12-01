import React from 'react';
import { Bell, Coins, Home, RotateCcw, Trophy } from 'lucide-react';
import type { GameMode, PlayerColor } from '../game/types.ts';
import type { RoomSnapshot } from '../network/roomTypes.ts';
import { getMatchCoinReward } from '../utils/playerProfile.ts';

interface WinOverlayProps {
  winner: PlayerColor | 'draw' | null;
  turnCount: number;
  player1Name: string;
  mode: GameMode;
  onlineRoom: RoomSnapshot | null;
  mySeat: PlayerColor | null;
  onPlayAgain: () => void;
  onMainMenu: () => void;
}

const CONFETTI_PIECES = [
  { left: '8%', delay: '0s', duration: '3.2s', color: '#C84E32' },
  { left: '16%', delay: '0.4s', duration: '3.8s', color: '#DDA35D' },
  { left: '24%', delay: '0.2s', duration: '3.5s', color: '#F4ECE1' },
  { left: '34%', delay: '0.7s', duration: '4.1s', color: '#589B6E' },
  { left: '44%', delay: '0.1s', duration: '3.3s', color: '#D45D3E' },
  { left: '54%', delay: '0.5s', duration: '3.9s', color: '#DDA35D' },
  { left: '64%', delay: '0.3s', duration: '3.4s', color: '#F4ECE1' },
  { left: '74%', delay: '0.8s', duration: '4.0s', color: '#C84E32' },
  { left: '84%', delay: '0.15s', duration: '3.6s', color: '#589B6E' },
  { left: '92%', delay: '0.6s', duration: '3.7s', color: '#DDA35D' },
];

export const WinOverlay: React.FC<WinOverlayProps> = ({
  winner,
  turnCount,
  player1Name,
  mode,
  onlineRoom,
  mySeat,
  onPlayAgain,
  onMainMenu,
}) => {
  if (!winner) return null;

  let heading = 'VICTORY!';
  let subtitle = '';
  let accentClass = 'text-[#FAF3EA]';
  let outcome: 'win' | 'loss' | 'draw' = 'draw';

  if (winner === 'draw') {
    heading = 'DRAW!';
    subtitle = 'No 4-in-a-row winner after the final orbit.';
    accentClass = 'text-[#FAF3EA]';
    outcome = 'draw';
  } else if (mode === 'ai') {
    if (winner === 'white') {
      heading = 'VICTORY!';
      subtitle = `${player1Name} wins!`;
      accentClass = 'text-[#F4ECE1]';
      outcome = 'win';
    } else {
      heading = 'AI WINS!';
      subtitle = 'Computer aligned 4 in a row.';
      accentClass = 'text-[#DDA35D]';
      outcome = 'loss';
    }
  } else if (mode === 'online' && onlineRoom) {
    const winName =
      winner === 'white'
        ? onlineRoom.players.white?.nickname ?? player1Name
        : onlineRoom.players.black?.nickname ?? 'Player 2';
    heading = mySeat === winner ? 'VICTORY!' : 'MATCH OVER';
    subtitle = `${winName} wins!`;
    accentClass = winner === 'white' ? 'text-[#F4ECE1]' : 'text-[#DDA35D]';
    outcome = mySeat === winner ? 'win' : 'loss';
  } else {
    heading = 'VICTORY!';
    subtitle = winner === 'white' ? `${player1Name} wins!` : 'Player 2 wins!';
    accentClass = winner === 'white' ? 'text-[#F4ECE1]' : 'text-[#DDA35D]';
    outcome = winner === 'white' ? 'win' : 'loss';
  }

  const isOnlineViewer = mode === 'online' && !mySeat;
  const coinsEarned = isOnlineViewer ? 0 : getMatchCoinReward(outcome);

  const myRematchReady =
    mode === 'online' && mySeat && onlineRoom?.players[mySeat]?.rematchReady;
  const oppSeat = mySeat === 'white' ? 'black' : 'white';
  const oppPlayer = mode === 'online' && mySeat ? onlineRoom?.players[oppSeat] : null;
  const oppRematchReady = Boolean(oppPlayer?.rematchReady);
  const oppLeftOnline = mode === 'online' && mySeat && onlineRoom && !oppPlayer;

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center overflow-hidden bg-[#120B08]/80 p-5 animate-orbito-fade">
      {winner !== 'draw' && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {CONFETTI_PIECES.map((piece, idx) => (
            <span
              key={idx}
              className="absolute -top-4 h-2.5 w-2 rounded-sm"
              style={{
                left: piece.left,
                backgroundColor: piece.color,
                animation: `orbitoConfettiFall ${piece.duration} linear ${piece.delay} infinite`,
              }}
            />
          ))}
        </div>
      )}

      <div className="wood-panel relative z-10 w-full max-w-sm rounded-3xl border border-[#E8C8A0]/20 p-7 text-center shadow-2xl animate-orbito-slide-up">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-[#B8442C] to-[#D45D3E] text-[#FAF3EA] shadow-xl animate-orbito-trophy">
          {winner === 'draw' ? (
            <span
              className="text-3xl font-extrabold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              =
            </span>
          ) : (
            <Trophy className="h-10 w-10" />
          )}
        </div>

        <h2
          className={`mt-5 text-3xl font-extrabold tracking-widest uppercase ${accentClass}`}
          style={{
            fontFamily: 'var(--font-display)',
            textShadow: '0 0 22px rgba(200, 78, 50, 0.55)',
          }}
        >
          {heading}
        </h2>

        <p className="mt-1.5 text-base font-semibold text-[#FAF3EA]">{subtitle}</p>

        <div className="mt-4 flex items-center justify-center gap-4 text-xs font-medium text-[#DFCBBB]">
          <span>
            Turns:{' '}
            <strong className="font-bold text-[#FAF3EA] tabular-nums">{turnCount}</strong>
          </span>
          <span aria-hidden="true" className="text-[#E8C8A0]/30">
            ·
          </span>
          {isOnlineViewer ? (
            <span className="font-semibold text-[#DDA35D]">
              Guest Mode ({onlineRoom?.viewerCount ?? 1}/{onlineRoom?.maxGuests ?? 5})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-bold text-[#DDA35D] tabular-nums">
              <Coins className="h-3.5 w-3.5" />
              <span>+{coinsEarned} Coins</span>
            </span>
          )}
        </div>

        {isOnlineViewer && (
          <p className="mt-4 rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-3 py-2 text-xs text-[#DFCBBB]">
            Watching as a Guest — stay here if players start a rematch, or return to the menu.
          </p>
        )}

        {mode === 'online' && !isOnlineViewer && oppRematchReady && !myRematchReady && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-[#C84E32]/70 bg-[#C84E32]/15 px-3 py-2.5 text-xs font-semibold text-[#FAF3EA]"
          >
            <Bell className="h-4 w-4 shrink-0 text-[#DDA35D]" />
            <span>
              {oppPlayer?.nickname ?? 'Opponent'} wants a rematch!
            </span>
          </div>
        )}

        {oppLeftOnline && (
          <p className="mt-4 rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 px-3 py-2 text-xs text-[#B8A394]">
            Opponent left the room.
          </p>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {!isOnlineViewer && (
            <button
              type="button"
              disabled={Boolean(myRematchReady || oppLeftOnline)}
              onClick={onPlayAgain}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3.5 text-sm font-bold tracking-wide text-[#FAF3EA] shadow-lg transition active:scale-95 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              <span>
                {mode === 'online'
                  ? oppLeftOnline
                    ? 'Room Closed'
                    : myRematchReady
                      ? 'Waiting (1/2)…'
                      : oppRematchReady
                        ? 'Accept Rematch'
                        : 'Rematch'
                  : 'Play Again'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onMainMenu}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#C84E32] bg-transparent py-3.5 text-sm font-semibold text-[#FAF3EA] transition active:scale-95 hover:bg-[#C84E32]/15"
          >
            <Home className="h-4 w-4" />
            <span>Main Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
};
