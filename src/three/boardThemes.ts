import * as THREE from 'three';
import {
  BOARD_WOOD_MATERIAL_SETTINGS,
  type BoardWoodTextureSet,
  createAntiqueWoodTextureSet,
  type WoodZone,
} from './boardTextures.ts';

export type BoardThemeId =
  | 'terracotta'
  | 'ocean'
  | 'forest'
  | 'walnut'
  | 'birch'
  | 'obsidian';

export interface ThemeWoodFinish {
  speciesName: string;
  bumpMultiplier: number;
  envMapMultiplier: number;
  zoneRoughness: Record<WoodZone, number>;
}

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  shortName: string;
  price: number; // 0 = unlocked starter
  mainBody: string;
  playingSurface: string;
  recessedTracks: string;
  centralButton: string;
  uiAccent: string;
  uiAccentDark: string;
  uiHighlight: string;
  backdropHex: string;
  woodFinish: ThemeWoodFinish;
}

export interface BoardThemeMaterialRig {
  bodyMat: THREE.MeshStandardMaterial;
  surfaceMat: THREE.MeshStandardMaterial;
  trackMat: THREE.MeshStandardMaterial;
  buttonMat: THREE.MeshStandardMaterial;
  textureSet: BoardWoodTextureSet;
  dispose: () => void;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  terracotta: {
    id: 'terracotta',
    label: 'Classic Terracotta',
    shortName: 'Terracotta',
    price: 0,
    mainBody: '#9F3526',
    playingSurface: '#BB4832',
    recessedTracks: '#70211A',
    centralButton: '#D66A50',
    uiAccent: '#BB4832',
    uiAccentDark: '#70211A',
    uiHighlight: '#D66A50',
    backdropHex: '#1A120E',
    woodFinish: {
      speciesName: 'Aged Terracotta Cherrywood',
      bumpMultiplier: 1.05,
      envMapMultiplier: 1.05,
      zoneRoughness: {
        body: 0.56,
        surface: 0.48,
        track: 0.65,
        button: 0.42,
      },
    },
  },
  ocean: {
    id: 'ocean',
    label: 'Ocean Blue',
    shortName: 'Ocean',
    price: 0,
    mainBody: '#18456F',
    playingSurface: '#276C9B',
    recessedTracks: '#0D2B4C',
    centralButton: '#438ABE',
    uiAccent: '#276C9B',
    uiAccentDark: '#0D2B4C',
    uiHighlight: '#438ABE',
    backdropHex: '#0D151F',
    woodFinish: {
      speciesName: 'Weathered Indigo Oak',
      bumpMultiplier: 1.12,
      envMapMultiplier: 1.0,
      zoneRoughness: {
        body: 0.6,
        surface: 0.52,
        track: 0.68,
        button: 0.45,
      },
    },
  },
  forest: {
    id: 'forest',
    label: 'Forest Green',
    shortName: 'Forest',
    price: 0,
    mainBody: '#19523D',
    playingSurface: '#2D7D5B',
    recessedTracks: '#0C3023',
    centralButton: '#419B75',
    uiAccent: '#2D7D5B',
    uiAccentDark: '#0C3023',
    uiHighlight: '#419B75',
    backdropHex: '#0D1914',
    woodFinish: {
      speciesName: 'Antique Emerald Walnut',
      bumpMultiplier: 1.08,
      envMapMultiplier: 1.02,
      zoneRoughness: {
        body: 0.58,
        surface: 0.5,
        track: 0.66,
        button: 0.43,
      },
    },
  },
  walnut: {
    id: 'walnut',
    label: 'Royal Walnut',
    shortName: 'Walnut',
    price: 150,
    mainBody: '#4B2D1E',
    playingSurface: '#6E442D',
    recessedTracks: '#2E1A11',
    centralButton: '#C89248',
    uiAccent: '#9A6338',
    uiAccentDark: '#3E2215',
    uiHighlight: '#DDA35D',
    backdropHex: '#140E0A',
    woodFinish: {
      speciesName: 'Smoked Espresso Walnut & Brass',
      bumpMultiplier: 1.15,
      envMapMultiplier: 1.08,
      zoneRoughness: {
        body: 0.54,
        surface: 0.46,
        track: 0.64,
        button: 0.36,
      },
    },
  },
  birch: {
    id: 'birch',
    label: 'Nordic Birch',
    shortName: 'Birch',
    price: 220,
    mainBody: '#9B7B56',
    playingSurface: '#C5A67E',
    recessedTracks: '#6E5337',
    centralButton: '#DFC59F',
    uiAccent: '#B0895A',
    uiAccentDark: '#5A432B',
    uiHighlight: '#E3C69D',
    backdropHex: '#181410',
    woodFinish: {
      speciesName: 'Sunlit Scandinavian Maple',
      bumpMultiplier: 0.98,
      envMapMultiplier: 1.04,
      zoneRoughness: {
        body: 0.55,
        surface: 0.47,
        track: 0.62,
        button: 0.41,
      },
    },
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Ash',
    shortName: 'Obsidian',
    price: 300,
    mainBody: '#1F2229',
    playingSurface: '#2F343E',
    recessedTracks: '#121419',
    centralButton: '#C4684B',
    uiAccent: '#C4684B',
    uiAccentDark: '#232730',
    uiHighlight: '#E0876A',
    backdropHex: '#0C0E12',
    woodFinish: {
      speciesName: 'Charred Shou Sugi Ash',
      bumpMultiplier: 1.18,
      envMapMultiplier: 1.12,
      zoneRoughness: {
        body: 0.52,
        surface: 0.45,
        track: 0.65,
        button: 0.38,
      },
    },
  },
};

export const BOARD_THEME_ORDER: readonly BoardThemeId[] = [
  'terracotta',
  'ocean',
  'forest',
  'walnut',
  'birch',
  'obsidian',
];

export const STARTER_BOARD_THEMES: readonly BoardThemeId[] = [
  'terracotta',
  'ocean',
  'forest',
];

/**
 * Builds the 4 PBR wood-grain materials used across the board chassis,
 * playing surface, recessed inner/outer orbit channels, and central plunger.
 */
export function createBoardThemeMaterials(
  themeId: BoardThemeId,
  maxAnisotropy: number
): BoardThemeMaterialRig {
  const theme = BOARD_THEMES[themeId];
  const textureSet = createAntiqueWoodTextureSet(maxAnisotropy);

  const makeMat = (
    name: string,
    zone: WoodZone,
    colorHex: string
  ): THREE.MeshStandardMaterial => {
    const base = BOARD_WOOD_MATERIAL_SETTINGS[zone];
    const maps = textureSet.zones[zone];
    return new THREE.MeshStandardMaterial({
      name,
      color: new THREE.Color(colorHex),
      map: maps.map,
      bumpMap: maps.bumpMap,
      bumpScale: base.bumpScale * theme.woodFinish.bumpMultiplier,
      roughnessMap: maps.roughnessMap,
      roughness: theme.woodFinish.zoneRoughness[zone],
      metalness: base.metalness,
      envMapIntensity: base.envMapIntensity * theme.woodFinish.envMapMultiplier,
    });
  };

  const bodyMat = makeMat('AntiqueWood_MainBody', 'body', theme.mainBody);
  const surfaceMat = makeMat(
    'AntiqueWood_PlayingSurface',
    'surface',
    theme.playingSurface
  );
  const trackMat = makeMat(
    'AntiqueWood_OrbitTracks',
    'track',
    theme.recessedTracks
  );
  const buttonMat = makeMat(
    'AntiqueWood_CentralButton',
    'button',
    theme.centralButton
  );

  return {
    bodyMat,
    surfaceMat,
    trackMat,
    buttonMat,
    textureSet,
    dispose: () => {
      bodyMat.dispose();
      surfaceMat.dispose();
      trackMat.dispose();
      buttonMat.dispose();
      textureSet.dispose();
    },
  };
}

/**
 * Applies a theme color palette & antique wood finish parameters to existing
 * board materials in real time without rebuilding geometry or textures.
 */
export function applyBoardThemeToMaterials(
  rig: Pick<
    BoardThemeMaterialRig,
    'bodyMat' | 'surfaceMat' | 'trackMat' | 'buttonMat'
  >,
  themeId: BoardThemeId
): BoardTheme {
  const theme = BOARD_THEMES[themeId];
  const finish = theme.woodFinish;

  const updateZone = (
    mat: THREE.MeshStandardMaterial,
    zone: WoodZone,
    colorHex: string
  ) => {
    const base = BOARD_WOOD_MATERIAL_SETTINGS[zone];
    mat.color.set(colorHex);
    mat.roughness = finish.zoneRoughness[zone];
    mat.bumpScale = base.bumpScale * finish.bumpMultiplier;
    mat.envMapIntensity = base.envMapIntensity * finish.envMapMultiplier;
  };

  updateZone(rig.bodyMat, 'body', theme.mainBody);
  updateZone(rig.surfaceMat, 'surface', theme.playingSurface);
  updateZone(rig.trackMat, 'track', theme.recessedTracks);
  updateZone(rig.buttonMat, 'button', theme.centralButton);

  return theme;
}

const THEME_STORAGE_KEY = 'orbito_board_theme_v1';

export function isBoardThemeId(val: unknown): val is BoardThemeId {
  return (
    val === 'terracotta' ||
    val === 'ocean' ||
    val === 'forest' ||
    val === 'walnut' ||
    val === 'birch' ||
    val === 'obsidian'
  );
}

export function loadBoardTheme(): BoardThemeId {
  if (typeof window === 'undefined') return 'terracotta';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isBoardThemeId(saved)) {
      return saved;
    }
  } catch {
    // ignore storage failures
  }
  return 'terracotta';
}

export function saveBoardTheme(id: BoardThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // ignore storage failures
  }
}
