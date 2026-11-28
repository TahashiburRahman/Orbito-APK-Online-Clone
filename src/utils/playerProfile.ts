import {
  type BoardThemeId,
  isBoardThemeId,
  STARTER_BOARD_THEMES,
} from '../three/boardThemes.ts';
import { isMarbleSkinId, type MarbleSkinId } from '../three/marbleSkins.ts';

const PROFILE_STORAGE_KEY = 'orbito_player_profile_v1';

export interface PlayerProfile {
  username: string;
  xp: number;
  coins: number;
  gamesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  ownedBoardSkins: BoardThemeId[];
  ownedMarbleSkins: MarbleSkinId[];
  equippedMarbleSkin: MarbleSkinId;
}

const DEFAULT_PROFILE: PlayerProfile = {
  username: 'Player 1',
  xp: 0,
  coins: 350,
  gamesPlayed: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  ownedBoardSkins: [...STARTER_BOARD_THEMES],
  ownedMarbleSkins: ['classic'],
  equippedMarbleSkin: 'classic',
};

function sanitizeOwnedBoards(raw: unknown): BoardThemeId[] {
  const set = new Set<BoardThemeId>(STARTER_BOARD_THEMES);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isBoardThemeId(item)) set.add(item);
    }
  }
  return Array.from(set);
}

function sanitizeOwnedMarbles(raw: unknown): MarbleSkinId[] {
  const set = new Set<MarbleSkinId>(['classic']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isMarbleSkinId(item)) set.add(item);
    }
  }
  return Array.from(set);
}

export function loadPlayerProfile(): PlayerProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_PROFILE };
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const wins = typeof parsed.wins === 'number' && parsed.wins >= 0 ? parsed.wins : 0;
    const gamesPlayed =
      typeof parsed.gamesPlayed === 'number' && parsed.gamesPlayed >= 0
        ? parsed.gamesPlayed
        : 0;
    const defaultMigratedCoins = 350 + wins * 40 + gamesPlayed * 15;
    const ownedMarbleSkins = sanitizeOwnedMarbles(parsed.ownedMarbleSkins);
    const equippedMarbleSkin =
      isMarbleSkinId(parsed.equippedMarbleSkin) &&
      ownedMarbleSkins.includes(parsed.equippedMarbleSkin)
        ? parsed.equippedMarbleSkin
        : 'classic';

    return {
      username:
        typeof parsed.username === 'string' && parsed.username.trim().length > 0
          ? parsed.username.trim().slice(0, 18)
          : 'Player 1',
      xp: typeof parsed.xp === 'number' && parsed.xp >= 0 ? parsed.xp : 0,
      coins:
        typeof parsed.coins === 'number' && parsed.coins >= 0
          ? parsed.coins
          : defaultMigratedCoins,
      gamesPlayed,
      wins,
      losses:
        typeof parsed.losses === 'number' && parsed.losses >= 0 ? parsed.losses : 0,
      draws: typeof parsed.draws === 'number' && parsed.draws >= 0 ? parsed.draws : 0,
      ownedBoardSkins: sanitizeOwnedBoards(parsed.ownedBoardSkins),
      ownedMarbleSkins,
      equippedMarbleSkin,
    };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function updateProfileUsername(
  profile: PlayerProfile,
  nextName: string
): PlayerProfile {
  const cleaned = nextName.trim().slice(0, 18) || 'Player 1';
  const updated = { ...profile, username: cleaned };
  savePlayerProfile(updated);
  return updated;
}

export function getMatchCoinReward(outcome: 'win' | 'loss' | 'draw'): number {
  if (outcome === 'win') return 60;
  if (outcome === 'draw') return 30;
  return 20;
}

export function recordProfileMatch(
  profile: PlayerProfile,
  outcome: 'win' | 'loss' | 'draw'
): PlayerProfile {
  const xpGain = outcome === 'win' ? 35 : outcome === 'draw' ? 20 : 12;
  const coinGain = getMatchCoinReward(outcome);
  const updated: PlayerProfile = {
    ...profile,
    xp: profile.xp + xpGain,
    coins: profile.coins + coinGain,
    gamesPlayed: profile.gamesPlayed + 1,
    wins: profile.wins + (outcome === 'win' ? 1 : 0),
    losses: profile.losses + (outcome === 'loss' ? 1 : 0),
    draws: profile.draws + (outcome === 'draw' ? 1 : 0),
  };
  savePlayerProfile(updated);
  return updated;
}

export function purchaseBoardSkin(
  profile: PlayerProfile,
  skinId: BoardThemeId,
  price: number
): PlayerProfile | null {
  if (profile.ownedBoardSkins.includes(skinId)) return profile;
  if (profile.coins < price) return null;
  const updated: PlayerProfile = {
    ...profile,
    coins: profile.coins - price,
    ownedBoardSkins: [...profile.ownedBoardSkins, skinId],
  };
  savePlayerProfile(updated);
  return updated;
}

export function purchaseMarbleSkin(
  profile: PlayerProfile,
  skinId: MarbleSkinId,
  price: number
): PlayerProfile | null {
  if (profile.ownedMarbleSkins.includes(skinId)) {
    const equipped: PlayerProfile = {
      ...profile,
      equippedMarbleSkin: skinId,
    };
    savePlayerProfile(equipped);
    return equipped;
  }
  if (profile.coins < price) return null;
  const updated: PlayerProfile = {
    ...profile,
    coins: profile.coins - price,
    ownedMarbleSkins: [...profile.ownedMarbleSkins, skinId],
    equippedMarbleSkin: skinId,
  };
  savePlayerProfile(updated);
  return updated;
}

export function equipMarbleSkin(
  profile: PlayerProfile,
  skinId: MarbleSkinId
): PlayerProfile {
  if (!profile.ownedMarbleSkins.includes(skinId)) return profile;
  const updated: PlayerProfile = {
    ...profile,
    equippedMarbleSkin: skinId,
  };
  savePlayerProfile(updated);
  return updated;
}

export function resetProfileStats(profile: PlayerProfile): PlayerProfile {
  const updated: PlayerProfile = {
    ...profile,
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    draws: 0,
  };
  savePlayerProfile(updated);
  return updated;
}

export function getLevelInfo(xp: number): {
  level: number;
  currentXp: number;
  neededXp: number;
  progressPct: number;
} {
  const xpPerLevel = 100;
  const level = Math.floor(xp / xpPerLevel) + 1;
  const currentXp = xp % xpPerLevel;
  const progressPct = Math.min(100, Math.max(0, (currentXp / xpPerLevel) * 100));
  return {
    level,
    currentXp,
    neededXp: xpPerLevel,
    progressPct,
  };
}
