import React, { useState } from 'react';
import { Check, Coins, Lock, Palette, Sparkles, X } from 'lucide-react';
import {
  BOARD_THEME_ORDER,
  BOARD_THEMES,
  type BoardThemeId,
} from '../three/boardThemes.ts';
import {
  MARBLE_SKIN_ORDER,
  MARBLE_SKINS,
  type MarbleSkinId,
} from '../three/marbleSkins.ts';

interface ShopModalProps {
  open: boolean;
  coins: number;
  ownedBoardSkins: BoardThemeId[];
  equippedBoardSkin: BoardThemeId;
  ownedMarbleSkins: MarbleSkinId[];
  equippedMarbleSkin: MarbleSkinId;
  onBuyOrEquipBoardSkin: (skinId: BoardThemeId, price: number) => void;
  onBuyOrEquipMarbleSkin: (skinId: MarbleSkinId, price: number) => void;
  onClose: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  open,
  coins,
  ownedBoardSkins,
  equippedBoardSkin,
  ownedMarbleSkins,
  equippedMarbleSkin,
  onBuyOrEquipBoardSkin,
  onBuyOrEquipMarbleSkin,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'boards' | 'marbles'>('boards');

  if (!open) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4 animate-orbito-fade"
      onClick={onClose}
    >
      <div
        className="wood-panel flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border border-[#E8C8A0]/15 p-5 shadow-2xl sm:rounded-3xl animate-orbito-slide-up"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8C8A0]/15 pb-3.5">
          <div>
            <h2
              className="text-lg font-bold tracking-wider text-[#FAF3EA] uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Shop
            </h2>
            <p className="mt-0.5 text-xs text-[#B8A394]">
              Earn coins after every match
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#DDA35D] tabular-nums">
              <Coins className="h-4 w-4 shrink-0" />
              <span>{coins}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA] transition active:scale-95 hover:bg-[#FAF3EA]/20"
              aria-label="Close shop"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Category Segmented Tabs */}
        <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-[#160F0B]/80 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('boards')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              activeTab === 'boards'
                ? 'bg-[#FAF3EA]/12 text-[#FAF3EA] shadow-sm'
                : 'text-[#B8A394] hover:text-[#FAF3EA]'
            }`}
          >
            <Palette className="h-3.5 w-3.5 text-[#DDA35D]" />
            <span>Board Skins</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('marbles')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              activeTab === 'marbles'
                ? 'bg-[#FAF3EA]/12 text-[#FAF3EA] shadow-sm'
                : 'text-[#B8A394] hover:text-[#FAF3EA]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#DDA35D]" />
            <span>Marble Skins</span>
          </button>
        </div>

        {/* Item List */}
        <div className="mt-3.5 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          {activeTab === 'boards'
            ? BOARD_THEME_ORDER.map((id) => {
                const theme = BOARD_THEMES[id];
                const owned = ownedBoardSkins.includes(id);
                const equipped = equippedBoardSkin === id;
                const canAfford = coins >= theme.price;

                return (
                  <div
                    key={id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition ${
                      equipped
                        ? 'border-[#DDA35D]/70 bg-[#FAF3EA]/10'
                        : 'border-[#E8C8A0]/12 bg-[#FAF3EA]/5'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="h-11 w-11 shrink-0 rounded-xl border border-white/20 shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${theme.centralButton} 0%, ${theme.playingSurface} 52%, ${theme.recessedTracks} 100%)`,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#FAF3EA]">
                          {theme.label}
                        </div>
                        <div className="truncate text-[11px] text-[#B8A394]">
                          {theme.woodFinish.speciesName}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onBuyOrEquipBoardSkin(id, theme.price)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                        equipped
                          ? 'bg-[#589B6E]/25 text-[#8BE0A6]'
                          : owned
                            ? 'bg-[#FAF3EA]/12 text-[#FAF3EA] hover:bg-[#FAF3EA]/20'
                            : canAfford
                              ? 'text-[#FAF3EA] shadow-md'
                              : 'cursor-not-allowed bg-[#FAF3EA]/5 text-[#B8A394]/45'
                      }`}
                      style={
                        !owned && canAfford
                          ? {
                              background:
                                'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                            }
                          : undefined
                      }
                    >
                      {equipped ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Equipped</span>
                        </>
                      ) : owned ? (
                        <span>Equip</span>
                      ) : (
                        <>
                          {canAfford ? (
                            <Coins className="h-3.5 w-3.5 text-[#FCE3A6]" />
                          ) : (
                            <Lock className="h-3.5 w-3.5" />
                          )}
                          <span className="tabular-nums">{theme.price}</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })
            : MARBLE_SKIN_ORDER.map((id) => {
                const skin = MARBLE_SKINS[id];
                const owned = ownedMarbleSkins.includes(id);
                const equipped = equippedMarbleSkin === id;
                const canAfford = coins >= skin.price;

                return (
                  <div
                    key={id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition ${
                      equipped
                        ? 'border-[#DDA35D]/70 bg-[#FAF3EA]/10'
                        : 'border-[#E8C8A0]/12 bg-[#FAF3EA]/5'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center -space-x-2 rounded-xl border border-[#E8C8A0]/12 bg-[#160F0B]/70">
                        <span
                          className="h-5 w-5 rounded-full border shadow"
                          style={{
                            borderColor: skin.whiteSide.uiAccentRing,
                            background: `radial-gradient(circle at 32% 28%, #ffffff 0%, ${skin.whiteSide.uiSwatch} 65%, rgba(0,0,0,0.35) 100%)`,
                          }}
                        />
                        <span
                          className="h-5 w-5 rounded-full border shadow"
                          style={{
                            borderColor: skin.blackSide.uiAccentRing,
                            background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.45) 0%, ${skin.blackSide.uiSwatch} 58%, #070606 100%)`,
                          }}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#FAF3EA]">
                          {skin.label}
                        </div>
                        <div className="truncate text-[11px] text-[#B8A394]">
                          {skin.subtitle}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onBuyOrEquipMarbleSkin(id, skin.price)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition active:scale-95 ${
                        equipped
                          ? 'bg-[#589B6E]/25 text-[#8BE0A6]'
                          : owned
                            ? 'bg-[#FAF3EA]/12 text-[#FAF3EA] hover:bg-[#FAF3EA]/20'
                            : canAfford
                              ? 'text-[#FAF3EA] shadow-md'
                              : 'cursor-not-allowed bg-[#FAF3EA]/5 text-[#B8A394]/45'
                      }`}
                      style={
                        !owned && canAfford
                          ? {
                              background:
                                'linear-gradient(135deg, var(--orbito-accent-dark) 0%, var(--orbito-accent) 60%, var(--orbito-highlight) 100%)',
                            }
                          : undefined
                      }
                    >
                      {equipped ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Equipped</span>
                        </>
                      ) : owned ? (
                        <span>Equip</span>
                      ) : (
                        <>
                          {canAfford ? (
                            <Coins className="h-3.5 w-3.5 text-[#FCE3A6]" />
                          ) : (
                            <Lock className="h-3.5 w-3.5" />
                          )}
                          <span className="tabular-nums">{skin.price}</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
        </div>
      </div>
    </div>
  );
};
