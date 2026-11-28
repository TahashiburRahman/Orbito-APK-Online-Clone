import * as THREE from 'three';

function createSeededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Transparent embossed molding decal for the perimeter rails ("FLEXIQ." / "ORBITO").
 * Uses neutral dark-shadow + subtle rim-highlight relief with transparent background
 * so any of the 3 ABS board colors shines cleanly underneath without rebuilding textures.
 */
export function createRailInscriptionOverlayTexture(
  label: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 42px "Orbitron", system-ui, sans-serif';

  // Molded recessed shadow edge
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.fillText(label, width / 2 + 1.5, height / 2 + 2);

  // Subtle satin specular bevel highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillText(label, width / 2 - 0.8, height / 2 - 0.8);

  // Inner embossed body
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  ctx.fillText(label, width / 2, height / 2 + 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Realistic soft ambient occlusion shading inside each teardrop slot pocket.
 * Applied via multiply/alpha shading inside recessed cradles so pockets read with physical depth.
 */
export function createSlotAoTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Primary circular marble cup AO centered slightly toward head
  const cupGrad = ctx.createRadialGradient(
    size * 0.36,
    size * 0.5,
    size * 0.05,
    size * 0.36,
    size * 0.5,
    size * 0.32
  );
  cupGrad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  cupGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.25)');
  cupGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = cupGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle elongated tail AO extending forward (+X)
  const tailGrad = ctx.createLinearGradient(size * 0.36, 0, size * 0.88, 0);
  tailGrad.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
  tailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(size * 0.36, size * 0.34);
  ctx.quadraticCurveTo(size * 0.62, size * 0.44, size * 0.86, size * 0.5);
  ctx.quadraticCurveTo(size * 0.62, size * 0.56, size * 0.36, size * 0.66);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dark smoked-walnut tabletop texture matching the natural table surface underneath the board.
 */
export function createTableWoodTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2a201b';
  ctx.fillRect(0, 0, size, size);

  const nextRand = createSeededRand(9182);

  for (let y = 0; y < size; y++) {
    const wave =
      Math.sin(y * 0.065) * 5 +
      Math.sin(y * 0.19) * 3 +
      Math.cos(y * 0.42) * 1.5;
    const baseR = 45 + wave;
    const baseG = 35 + wave * 0.82;
    const baseB = 29 + wave * 0.7;
    ctx.fillStyle = `rgb(${Math.round(baseR)},${Math.round(baseG)},${Math.round(baseB)})`;
    ctx.fillRect(0, y, size, 1);
  }

  for (let p = 0; p < size; p += 128) {
    ctx.fillStyle = 'rgba(14, 9, 6, 0.34)';
    ctx.fillRect(0, p, size, 1.5);
    ctx.fillStyle = 'rgba(120, 96, 80, 0.07)';
    ctx.fillRect(0, p + 1.5, size, 1);
  }

  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (nextRand() - 0.5) * 8;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n * 0.9));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n * 0.8));
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft rounded-square ambient occlusion / contact shadow beneath the 176x176mm board.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(6, 4, 3, 0.88)';
  const pad = 44;
  const r = 24;
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
  ctx.fill();
  ctx.filter = 'none';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

