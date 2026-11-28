import React from 'react';
import { X } from 'lucide-react';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4 animate-orbito-fade"
      onClick={onClose}
    >
      <div
        className="wood-panel max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[#E8C8A0]/15 p-6 shadow-2xl sm:rounded-3xl animate-orbito-slide-up"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-4">
          <h2
            className="text-lg font-bold tracking-wider text-[#FAF3EA] uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            How to Play
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/20"
            aria-label="Close rules"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5 text-sm leading-relaxed text-[#D8C5B6]">
          <div>
            <h3 className="text-xs font-bold tracking-wider text-[#DDA35D] uppercase">
              Objective
            </h3>
            <p className="mt-1 text-sm text-[#FAF3EA]">
              Align <strong>4 marbles of your color</strong> in a row — horizontally,
              vertically, or diagonally — after the board finishes orbiting.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5">
            <h3 className="text-xs font-bold tracking-wider text-[#7FD199] uppercase">
              Step 1 — Place or Move
            </h3>
            <ul className="mt-2 space-y-1.5 text-xs text-[#D8C5B6]">
              <li>
                <strong className="text-[#FAF3EA]">Place Marble:</strong> Tap any empty
                eyedrop slot to drop your marble in.
              </li>
              <li>
                <strong className="text-[#FAF3EA]">Move Opponent:</strong> Tap an
                opponent&apos;s marble, then tap an orthogonally adjacent empty slot to
                slide it. <span className="text-[#B8A394]">(Disabled on Turn 1.)</span>
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5">
            <h3 className="text-xs font-bold tracking-wider text-[#DDA35D] uppercase">
              Step 2 — Press Orbit
            </h3>
            <p className="mt-1.5 text-xs text-[#D8C5B6]">
              Press the <strong className="text-[#FAF3EA]">ORBIT</strong> button (or center
              plunger /{' '}
              <kbd className="rounded bg-[#FAF3EA]/10 px-1.5 py-0.5 text-[11px] text-[#FAF3EA]">
                Space
              </kbd>
              ). Every marble on both the{' '}
              <strong className="text-[#FAF3EA]">12-slot outer orbit</strong> and{' '}
              <strong className="text-[#FAF3EA]">4-slot inner orbit</strong> advances 1
              step <strong className="text-[#FAF3EA]">counterclockwise</strong> following
              the eyedrop track arrows.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E8C8A0]/12 bg-[#FAF3EA]/5 p-3.5">
            <h3 className="text-xs font-bold tracking-wider text-[#E67E62] uppercase">
              Win &amp; Tiebreaker
            </h3>
            <p className="mt-1.5 text-xs text-[#D8C5B6]">
              4-in-a-row is checked <em>after</em> the orbit completes. If all 16 slots fill
              with no winner, players get 5 final Orbit presses before a Draw.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3.5 text-sm font-semibold text-[#FAF3EA] shadow-lg transition active:scale-95"
        >
          Got It
        </button>
      </div>
    </div>
  );
};
