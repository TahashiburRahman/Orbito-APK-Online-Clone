import * as THREE from 'three';

export type MarbleSkinId =
  | 'classic'
  | 'onyx'
  | 'sapphire'
  | 'jade'
  | 'rose'
  | 'precious';

export interface MarbleFinishSpec {
  color: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  iridescence?: number;
  iridescenceIOR?: number;
  veinColor?: string;
  uiSwatch: string;
  uiAccentRing: string;
}

export interface MarbleSkin {
  id: MarbleSkinId;
  label: string;
  subtitle: string;
  price: number;
  whiteSide: MarbleFinishSpec;
  blackSide: MarbleFinishSpec;
}

export const MARBLE_SKINS: Record<MarbleSkinId, MarbleSkin> = {
  classic: {
    id: 'classic',
    label: 'Classic Glass',
    subtitle: 'Polished ivory & obsidian glass spheres',
    price: 0,
    whiteSide: {
      color: '#F7F4EE',
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      uiSwatch: '#F4ECE1',
      uiAccentRing: '#FAF3EA',
    },
    blackSide: {
      color: '#141518',
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      uiSwatch: '#1B1512',
      uiAccentRing: '#DDA35D',
    },
  },
  onyx: {
    id: 'onyx',
    label: 'Alabaster & Onyx',
    subtitle: 'Veined cream marble & matte charcoal stone',
    price: 140,
    whiteSide: {
      color: '#EFE8DC',
      roughness: 0.24,
      metalness: 0.02,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
      veinColor: '#B8A68F',
      uiSwatch: '#EAE1D2',
      uiAccentRing: '#F5EFE4',
    },
    blackSide: {
      color: '#1D1D22',
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 0.32,
      clearcoatRoughness: 0.26,
      veinColor: '#C59A5B',
      uiSwatch: '#232329',
      uiAccentRing: '#D4A55D',
    },
  },
  sapphire: {
    id: 'sapphire',
    label: 'Pearl & Sapphire',
    subtitle: 'Iridescent pearl & midnight cobalt glass',
    price: 200,
    whiteSide: {
      color: '#F5F2F8',
      roughness: 0.12,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      iridescence: 0.85,
      iridescenceIOR: 1.4,
      uiSwatch: '#EFEBF7',
      uiAccentRing: '#D8C8F5',
    },
    blackSide: {
      color: '#12294D',
      roughness: 0.07,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.35,
      uiSwatch: '#183564',
      uiAccentRing: '#68A3E8',
    },
  },
  jade: {
    id: 'jade',
    label: 'Jade & Amber',
    subtitle: 'Imperial celadon jade & warm honey amber',
    price: 260,
    whiteSide: {
      color: '#88C49E',
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      veinColor: '#E3F4E9',
      uiSwatch: '#88C49E',
      uiAccentRing: '#BEE5CD',
    },
    blackSide: {
      color: '#8C3F14',
      roughness: 0.1,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      veinColor: '#E29032',
      uiSwatch: '#9A4818',
      uiAccentRing: '#E89B42',
    },
  },
  rose: {
    id: 'rose',
    label: 'Rose & Hematite',
    subtitle: 'Blush rose quartz & mirror dark steel',
    price: 320,
    whiteSide: {
      color: '#ECC3C8',
      roughness: 0.15,
      metalness: 0.03,
      clearcoat: 0.95,
      clearcoatRoughness: 0.07,
      veinColor: '#FAF0F2',
      uiSwatch: '#E8BCC2',
      uiAccentRing: '#FBE4E7',
    },
    blackSide: {
      color: '#2A2D36',
      roughness: 0.14,
      metalness: 0.88,
      clearcoat: 0.4,
      clearcoatRoughness: 0.12,
      uiSwatch: '#30343E',
      uiAccentRing: '#9FA8BA',
    },
  },
  precious: {
    id: 'precious',
    label: 'Platinum & 24K Gold',
    subtitle: 'Brushed platinum silver & gleaming gold',
    price: 420,
    whiteSide: {
      color: '#E7EAEE',
      roughness: 0.18,
      metalness: 0.92,
      clearcoat: 0.45,
      clearcoatRoughness: 0.12,
      uiSwatch: '#E4E7EC',
      uiAccentRing: '#FFFFFF',
    },
    blackSide: {
      color: '#C89232',
      roughness: 0.17,
      metalness: 0.94,
      clearcoat: 0.55,
      clearcoatRoughness: 0.1,
      uiSwatch: '#C89232',
      uiAccentRing: '#F4CF7B',
    },
  },
};

export const MARBLE_SKIN_ORDER: readonly MarbleSkinId[] = [
  'classic',
  'onyx',
  'sapphire',
  'jade',
  'rose',
  'precious',
];

export function isMarbleSkinId(val: unknown): val is MarbleSkinId {
  return (
    val === 'classic' ||
    val === 'onyx' ||
    val === 'sapphire' ||
    val === 'jade' ||
    val === 'rose' ||
    val === 'precious'
  );
}

/**
 * Generates a subtle procedural mineral-vein texture tinted over base white
 * so veined stone skins (Alabaster, Onyx, Jade, Amber, Rose Quartz) read with depth.
 */
export function createMarbleVeinMap(
  baseHex: string,
  veinHex: string,
  seedInit: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  let seed = seedInit;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  ctx.strokeStyle = veinHex;
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    ctx.globalAlpha = 0.18 + rand() * 0.28;
    ctx.lineWidth = 1 + rand() * 3.2;
    ctx.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.35) * 75;
      y += (rand() - 0.5) * 65;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function applyMarbleSkinToMaterial(
  mat: THREE.MeshPhysicalMaterial,
  spec: MarbleFinishSpec,
  veinTex: THREE.Texture | null
): void {
  if (veinTex) {
    mat.color.set('#ffffff');
    mat.map = veinTex;
  } else {
    mat.color.set(spec.color);
    mat.map = null;
  }
  mat.roughness = spec.roughness;
  mat.metalness = spec.metalness;
  mat.clearcoat = spec.clearcoat;
  mat.clearcoatRoughness = spec.clearcoatRoughness;
  mat.iridescence = spec.iridescence ?? 0;
  mat.iridescenceIOR = spec.iridescenceIOR ?? 1.3;
  mat.reflectivity = spec.metalness > 0.5 ? 0.98 : 0.92;
  mat.needsUpdate = true;
}
