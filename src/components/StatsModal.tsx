import React from 'react';
import { RotateCcw, Trophy, X } from 'lucide-react';
import { getLevelInfo, type PlayerProfile } from '../utils/playerProfile.ts';

interface StatsModalProps {
  open: boolean;
  profile: PlayerProfile;
  onResetStats: () => void;
  onClose: () => void;
}

export const StatsModal: React.FC<StatsModalProps> = ({
  open,
  profile,
  onResetStats,
  onClose,
}) => {
  if (!open) return null;

  const winRate =
    profile.gamesPlayed > 0
      ? Math.round((profile.wins / profile.gamesPlayed) * 100)
      : 0;
  const levelInfo = getLevelInfo(profile.xp);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4 animate-orbito-fade"
      onClick={onClose}
    >
      <div
        className="wood-panel w-full max-w-md rounded-t-3xl border border-[#E8C8A0]/15 p-6 shadow-2xl sm:rounded-3xl animate-orbito-slide-up"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#B8442C] to-[#D45D3E] text-[#FAF3EA]">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h2
                className="text-lg font-bold tracking-wider text-[#FAF3EA] uppercase"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Player Stats
              </h2>
              <p className="text-xs text-[#B8A394]">
                {profile.username} · Level {levelInfo.level}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/20"
            aria-label="Close stats"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-4 text-center">
            <div className="text-xs text-[#B8A394]">Total Games</div>
            <div className="mt-1 text-2xl font-bold text-[#FAF3EA] tabular-nums">
              {profile.gamesPlayed}
            </div>
          </div>
          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-4 text-center">
            <div className="text-xs text-[#B8A394]">Win Rate</div>
            <div className="mt-1 text-2xl font-bold text-[#DDA35D] tabular-nums">
              {winRate}%
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-[#589B6E]/40 bg-[#589B6E]/12 p-3 text-center">
            <div className="text-xs text-[#7FD199]">Wins</div>
            <div className="mt-0.5 text-xl font-bold text-[#FAF3EA] tabular-nums">
              {profile.wins}
            </div>
          </div>
          <div className="rounded-2xl border border-[#E05252]/40 bg-[#E05252]/12 p-3 text-center">
            <div className="text-xs text-[#FF8A8A]">Losses</div>
            <div className="mt-0.5 text-xl font-bold text-[#FAF3EA] tabular-nums">
              {profile.losses}
            </div>
          </div>
          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3 text-center">
            <div className="text-xs text-[#B8A394]">Draws</div>
            <div className="mt-0.5 text-xl font-bold text-[#FAF3EA] tabular-nums">
              {profile.draws}
            </div>
          </div>
        </div>

        <div className="mt-5 flex gap-3">
          {profile.gamesPlayed > 0 && (
            <button
              type="button"
              onClick={onResetStats}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#E8C8A0]/15 px-4 py-3 text-xs font-semibold text-[#B8A394] transition active:scale-95 hover:text-[#FAF3EA]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3 text-sm font-semibold text-[#FAF3EA] shadow-lg transition active:scale-95"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
