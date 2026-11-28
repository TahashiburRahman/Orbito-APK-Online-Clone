import * as THREE from 'three';

export type WoodZone = 'body' | 'surface' | 'track' | 'button';

export interface WoodMaterialSettings {
  roughness: number;
  metalness: number;
  bumpScale: number;
  envMapIntensity: number;
  repeat: readonly [number, number];
  rotationRad: number;
}

export interface WoodZoneTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface BoardWoodTextureSet {
  zones: Record<WoodZone, WoodZoneTextures>;
  dispose: () => void;
}

export const BOARD_WOOD_MATERIAL_SETTINGS: Record<WoodZone, WoodMaterialSettings> = {
  body: {
    roughness: 0.58,
    metalness: 0.0,
    bumpScale: 0.012,
    envMapIntensity: 0.55,
    repeat: [0.3, 0.3],
    rotationRad: 0,
  },
  surface: {
    roughness: 0.5,
    metalness: 0.0,
    bumpScale: 0.009,
    envMapIntensity: 0.65,
    repeat: [0.36, 0.36],
    rotationRad: Math.PI * 0.5, // Cross-grain contrast against frame rails
  },
  track: {
    roughness: 0.66,
    metalness: 0.0,
    bumpScale: 0.014,
    envMapIntensity: 0.42,
    repeat: [0.44, 0.44],
    rotationRad: 0,
  },
  button: {
    roughness: 0.44,
    metalness: 0.0,
    bumpScale: 0.008,
    envMapIntensity: 0.72,
    repeat: [1.1, 1.1],
    rotationRad: 0.35,
  },
};

function createSeededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq, seed + i * 31);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

interface GrainGeneratorOptions {
  size: number;
  seed: number;
  ringDensity: number;
  cathedralWarp: number;
  baseLuminance: number;
  grainContrast: number;
  poreStrength: number;
  roughnessBase: number;
  roughnessSpan: number;
  repeat: readonly [number, number];
  rotationRad: number;
  maxAnisotropy: number;
}

function generateWoodZoneMaps(opts: GrainGeneratorOptions): WoodZoneTextures {
  const {
    size,
    seed,
    ringDensity,
    cathedralWarp,
    baseLuminance,
    grainContrast,
    poreStrength,
    roughnessBase,
    roughnessSpan,
    repeat,
    rotationRad,
    maxAnisotropy,
  } = opts;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const albedoImg = albedoCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  const rand = createSeededRand(seed);
  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  // Seamless-friendly periodic coordinates along X and Y using torus projection or harmonic wrap
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      // Low-frequency cathedral growth ring warping (periodic in X so seams blend cleanly)
      const angleX = nx * Math.PI * 2;
      const angleY = ny * Math.PI * 2;
      const warpX = Math.cos(angleX) * 1.4 + Math.sin(angleY) * 0.6;
      const warpY = Math.sin(angleX) * 1.4 + Math.cos(angleY) * 0.6;
      const nLow = fbm2D(nx * 3.5 + warpX * 0.25, ny * 8.0 + warpY * 0.25, seed, 4);
      const nMed = fbm2D(nx * 6.0, ny * 26.0, seed + 101, 3);

      // Elongated wood fiber & pore streaks along X
      const fiberStreak = fbm2D(nx * 4.5, ny * 68.0, seed + 307, 2);
      const ringCoord =
        (ny + Math.sin(angleX) * 0.045 * cathedralWarp + nLow * 0.24 * cathedralWarp) *
        ringDensity;

      // Asymmetric wood growth ring profile (sharper latewood band, broader earlywood)
      const saw = ringCoord - Math.floor(ringCoord);
      const latewood = Math.pow(Math.sin(saw * Math.PI), 2.4);
      const fineRipple = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 4 + nMed * 3.2);

      // Subtle dark wood pores (short microscopic vessels)
      const poreMask =
        fiberStreak < 0.34 ? (0.34 - fiberStreak) * 2.8 * poreStrength : 0;

      // Warm aged antique patina vignette variation across board
      const antiqueWear = (nLow - 0.5) * 0.14 + (rand() - 0.5) * 0.025;

      // Neutral high-key luminance value so material.color preserves exact theme palette hue
      const tone =
        baseLuminance -
        latewood * grainContrast -
        fineRipple * (grainContrast * 0.28) -
        poreMask * 0.18 +
        antiqueWear;

      const clamped = Math.max(0.42, Math.min(1.0, tone));
      // Slight warm antique cream-oak undertone (R slightly higher than B)
      const r = Math.min(255, Math.round(clamped * 255));
      const g = Math.min(255, Math.round(clamped * 249));
      const b = Math.min(255, Math.round(clamped * 240));

      const idx = (y * size + x) * 4;
      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      // Bump height: pores sink down, burnished latewood ridges stand slightly proud
      const bumpVal = Math.max(
        0,
        Math.min(
          255,
          Math.round(
            128 +
              (latewood - 0.45) * 42 +
              (fineRipple - 0.5) * 18 -
              poreMask * 82 +
              (rand() - 0.5) * 10
          )
        )
      );
      bData[idx] = bumpVal;
      bData[idx + 1] = bumpVal;
      bData[idx + 2] = bumpVal;
      bData[idx + 3] = 255;

      // Satin-oiled roughness map: pores are matte (~0.75), waxed latewood is satin (~0.45)
      const roughVal = Math.max(
        40,
        Math.min(
          245,
          Math.round(
            (roughnessBase - latewood * roughnessSpan + poreMask * roughnessSpan * 1.15) *
              255
          )
        )
      );
      rData[idx] = roughVal;
      rData[idx + 1] = roughVal;
      rData[idx + 2] = roughVal;
      rData[idx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const configureTex = (
    canvas: HTMLCanvasElement,
    isColor: boolean
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.center.set(0.5, 0.5);
    tex.rotation = rotationRad;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configureTex(albedoCanvas, true),
    bumpMap: configureTex(bumpCanvas, false),
    roughnessMap: configureTex(roughCanvas, false),
  };
}

/**
 * Generates realistic, high-resolution procedural antique wood-grain PBR map sets
 * (albedo grain luminance, fiber/pore bump, and hand-rubbed satin roughness)
 * for all 4 zones of the FlexiQ Orbito board:
 *  - body: carved frame & chassis hardwood
 *  - surface: quartersawn inlaid playing deck (outer & inner zones)
 *  - track: darker burnished inner/outer recessed orbital channels
 *  - button: turned hardwood central plunger cap
 */
export function createAntiqueWoodTextureSet(
  maxAnisotropy: number
): BoardWoodTextureSet {
  const zones: Record<WoodZone, WoodZoneTextures> = {
    body: generateWoodZoneMaps({
      size: 512,
      seed: 1337,
      ringDensity: 7.5,
      cathedralWarp: 1.0,
      baseLuminance: 0.94,
      grainContrast: 0.22,
      poreStrength: 0.85,
      roughnessBase: 0.82,
      roughnessSpan: 0.24,
      repeat: BOARD_WOOD_MATERIAL_SETTINGS.body.repeat,
      rotationRad: BOARD_WOOD_MATERIAL_SETTINGS.body.rotationRad,
      maxAnisotropy,
    }),
    surface: generateWoodZoneMaps({
      size: 512,
      seed: 4242,
      ringDensity: 9.0,
      cathedralWarp: 1.25,
      baseLuminance: 0.96,
      grainContrast: 0.2,
      poreStrength: 0.75,
      roughnessBase: 0.78,
      roughnessSpan: 0.26,
      repeat: BOARD_WOOD_MATERIAL_SETTINGS.surface.repeat,
      rotationRad: BOARD_WOOD_MATERIAL_SETTINGS.surface.rotationRad,
      maxAnisotropy,
    }),
    track: generateWoodZoneMaps({
      size: 256,
      seed: 7919,
      ringDensity: 10.5,
      cathedralWarp: 0.9,
      baseLuminance: 0.89,
      grainContrast: 0.26,
      poreStrength: 1.05,
      roughnessBase: 0.88,
      roughnessSpan: 0.2,
      repeat: BOARD_WOOD_MATERIAL_SETTINGS.track.repeat,
      rotationRad: BOARD_WOOD_MATERIAL_SETTINGS.track.rotationRad,
      maxAnisotropy,
    }),
    button: generateWoodZoneMaps({
      size: 256,
      seed: 9001,
      ringDensity: 11.0,
      cathedralWarp: 1.4,
      baseLuminance: 0.97,
      grainContrast: 0.18,
      poreStrength: 0.6,
      roughnessBase: 0.72,
      roughnessSpan: 0.26,
      repeat: BOARD_WOOD_MATERIAL_SETTINGS.button.repeat,
      rotationRad: BOARD_WOOD_MATERIAL_SETTINGS.button.rotationRad,
      maxAnisotropy,
    }),
  };

  return {
    zones,
    dispose: () => {
      for (const zone of Object.values(zones)) {
        zone.map.dispose();
        zone.bumpMap.dispose();
        zone.roughnessMap.dispose();
      }
    },
  };
}
