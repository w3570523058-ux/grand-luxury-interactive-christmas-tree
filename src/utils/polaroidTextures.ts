import * as THREE from 'three';
import { PolaroidPhotoMeta } from '../types/tree';
import {
  mulberry32,
  sampleSpiralGalaxyPosition,
  TREE_BASE_Y,
  TREE_HEIGHT,
} from './treeMath';

export const GENERATED_POLAROID_IMAGES = [
  '/src/assets/images/polaroid_gala_champagne_1796121415322.jpg',
  '/src/assets/images/polaroid_fifth_ave_1796121415250.jpg',
  '/src/assets/images/polaroid_fireplace_gifts_1796121415337.jpg',
  '/src/assets/images/polaroid_winter_chalet_1796121416820.jpg',
  '/src/assets/images/polaroid_chandelier_ball_1796121416521.jpg',
] as const;

const POLAROID_ENTRIES: Array<{
  imageIdx: number;
  caption: string;
  location: string;
  year: string;
  accentTone: string;
}> = [
  { imageIdx: 0, caption: 'Champagne Tower Toast', location: 'Grand Ballroom', year: 'Dec 2026', accentTone: '#d4af37' },
  { imageIdx: 1, caption: 'Snowfall on Fifth Ave', location: 'Manhattan', year: 'Dec 2026', accentTone: '#b8943a' },
  { imageIdx: 2, caption: 'Fireside Emerald Parlor', location: 'The Residence', year: 'Dec 2026', accentTone: '#1b6b4d' },
  { imageIdx: 3, caption: 'Alpine Palace Dusk', location: 'St. Moritz', year: 'Dec 2026', accentTone: '#c9a64d' },
  { imageIdx: 4, caption: 'Atrium Chandelier Glow', location: 'Plaza Lobby', year: 'Dec 2026', accentTone: '#e2bd56' },
  { imageIdx: 0, caption: 'Midnight Eve Reception', location: 'Crystal Hall', year: 'Dec 2026', accentTone: '#d4af37' },
  { imageIdx: 1, caption: 'Golden Boulevard Lights', location: 'Fifth Avenue', year: 'Dec 2026', accentTone: '#c59b38' },
  { imageIdx: 2, caption: 'Velvet & Gold Presents', location: 'East Drawing Room', year: 'Dec 2026', accentTone: '#175a40' },
  { imageIdx: 3, caption: 'Lanterns Over Pines', location: 'Courchevel', year: 'Dec 2026', accentTone: '#d4af37' },
];

export function generatePolaroidMetadata(): PolaroidPhotoMeta[] {
  const rand = mulberry32(20261225);

  // 6 hero tree frames (prominently front-facing at eye-catching heights) + 3 floating midair frames on tree flanks
  const layouts: Array<{
    targetPos: THREE.Vector3;
    targetRot: THREE.Euler;
    isFloating: boolean;
    hangingStringLen: number;
  }> = [
    // 1. Lower center-right tree bough (front view)
    {
      targetPos: new THREE.Vector3(2.15, TREE_BASE_Y + 0.22 * TREE_HEIGHT, 2.38),
      targetRot: new THREE.Euler(-0.14, 0.40, 0.08, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.62,
    },
    // 2. Lower center-left tree bough (front view)
    {
      targetPos: new THREE.Vector3(-2.10, TREE_BASE_Y + 0.35 * TREE_HEIGHT, 2.42),
      targetRot: new THREE.Euler(-0.12, -0.38, -0.07, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.58,
    },
    // 3. Eye-level front-right tree bough
    {
      targetPos: new THREE.Vector3(1.48, TREE_BASE_Y + 0.48 * TREE_HEIGHT, 2.16),
      targetRot: new THREE.Euler(-0.15, 0.32, 0.06, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.55,
    },
    // 4. Eye-level front-left tree bough
    {
      targetPos: new THREE.Vector3(-1.38, TREE_BASE_Y + 0.58 * TREE_HEIGHT, 1.90),
      targetRot: new THREE.Euler(-0.16, -0.28, -0.08, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.52,
    },
    // 5. Upper-mid center-right bough
    {
      targetPos: new THREE.Vector3(0.88, TREE_BASE_Y + 0.69 * TREE_HEIGHT, 1.50),
      targetRot: new THREE.Euler(-0.18, 0.22, 0.05, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.48,
    },
    // 6. Upper canopy center-left bough
    {
      targetPos: new THREE.Vector3(-0.58, TREE_BASE_Y + 0.78 * TREE_HEIGHT, 1.15),
      targetRot: new THREE.Euler(-0.20, -0.16, -0.06, 'YXZ'),
      isFloating: false,
      hangingStringLen: 0.44,
    },
    // 7. Floating in midair: left flank
    {
      targetPos: new THREE.Vector3(-4.60, TREE_BASE_Y + 4.20, 1.30),
      targetRot: new THREE.Euler(-0.08, 0.32, 0.08, 'YXZ'),
      isFloating: true,
      hangingStringLen: 0,
    },
    // 8. Floating in midair: right flank
    {
      targetPos: new THREE.Vector3(4.50, TREE_BASE_Y + 5.50, 1.10),
      targetRot: new THREE.Euler(-0.06, -0.34, -0.08, 'YXZ'),
      isFloating: true,
      hangingStringLen: 0,
    },
    // 9. Floating in midair: upper left
    {
      targetPos: new THREE.Vector3(-3.70, TREE_BASE_Y + 7.40, 0.60),
      targetRot: new THREE.Euler(-0.05, 0.26, 0.06, 'YXZ'),
      isFloating: true,
      hangingStringLen: 0,
    },
  ];

  return layouts.map((layout, idx) => {
    const entry = POLAROID_ENTRIES[idx % POLAROID_ENTRIES.length];
    const chaosPos = sampleSpiralGalaxyPosition(rand, false);
    const chaosRot = new THREE.Euler(
      0.38 + (rand() - 0.5) * 0.26,
      Math.atan2(chaosPos.x, chaosPos.z) + (rand() - 0.5) * 0.45,
      -0.15 + (rand() - 0.5) * 0.25
    );

    return {
      id: idx,
      imageUrl: GENERATED_POLAROID_IMAGES[entry.imageIdx],
      caption: entry.caption,
      location: entry.location,
      year: entry.year,
      accentTone: entry.accentTone,
      chaosPos,
      targetPos: layout.targetPos,
      chaosRot,
      targetRot: layout.targetRot,
      weight: 0.72 + rand() * 0.22,
      phase: rand() * Math.PI * 2,
      isFloating: layout.isFloating,
      hangingStringLen: layout.hangingStringLen,
    };
  });
}

function drawFallbackPhotoArt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  meta: PolaroidPhotoMeta
) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#04291d');
  grad.addColorStop(0.55, '#093f2d');
  grad.addColorStop(1, '#1a1408');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Subtle golden bokeh circles
  const rand = mulberry32(meta.id * 97 + 11);
  for (let i = 0; i < 16; i++) {
    const cx = x + rand() * w;
    const cy = y + rand() * h;
    const rad = 10 + rand() * 34;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(255, 222, 130, 0.55)');
    g.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderPolaroidCanvas(
  canvas: HTMLCanvasElement,
  meta: PolaroidPhotoMeta,
  img?: HTMLImageElement
) {
  const width = 512;
  const height = 620;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Warm archival ivory card stock
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#f9f5eb');
  bgGrad.addColorStop(1, '#efe7d4');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle paper border bevel & gold foil outer hairline
  ctx.strokeStyle = 'rgba(184, 148, 58, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, width - 20, height - 20);

  const photoX = 34;
  const photoY = 36;
  const photoW = width - 68;
  const photoH = 444;

  // Photo window backing
  ctx.fillStyle = '#071a12';
  ctx.fillRect(photoX, photoY, photoW, photoH);

  if (img && img.complete && img.naturalWidth > 0) {
    // Slight varied crop per Polaroid index for visual richness
    const cropShiftX = ((meta.id % 5) - 2) * 0.03;
    const cropShiftY = (((meta.id * 3) % 5) - 2) * 0.025;
    const zoom = 1.08;
    const sw = img.naturalWidth / zoom;
    const sh = img.naturalHeight / zoom;
    const sx = Math.max(0, Math.min(img.naturalWidth - sw, (img.naturalWidth - sw) * (0.5 + cropShiftX)));
    const sy = Math.max(0, Math.min(img.naturalHeight - sh, (img.naturalHeight - sh) * (0.5 + cropShiftY)));
    ctx.drawImage(img, sx, sy, sw, sh, photoX, photoY, photoW, photoH);

    // Subtle warm luxury film glaze
    const glaze = ctx.createLinearGradient(photoX, photoY, photoX, photoY + photoH);
    glaze.addColorStop(0, 'rgba(255, 228, 165, 0.06)');
    glaze.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
    glaze.addColorStop(1, 'rgba(10, 24, 16, 0.22)');
    ctx.fillStyle = glaze;
    ctx.fillRect(photoX, photoY, photoW, photoH);
  } else {
    drawFallbackPhotoArt(ctx, photoX, photoY, photoW, photoH, meta);
  }

  // Thin recessed gold foil frame around photo
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.72)';
  ctx.lineWidth = 3;
  ctx.strokeRect(photoX, photoY, photoW, photoH);

  // Caption & location typography on Polaroid bottom chin
  ctx.fillStyle = '#1b2620';
  ctx.textAlign = 'center';
  ctx.font = 'italic 600 31px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(meta.caption, width / 2, 534);

  ctx.fillStyle = '#8b6d24';
  ctx.font = '500 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${meta.location}  ·  ${meta.year}`, width / 2, 568);
}

/**
 * Builds a CanvasTexture for a Polaroid ornament and upgrades it seamlessly once the photograph loads.
 */
export function createPolaroidTexture(
  meta: PolaroidPhotoMeta,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  renderPolaroidCanvas(canvas, meta);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    renderPolaroidCanvas(canvas, meta, img);
    texture.needsUpdate = true;
  };
  img.src = meta.imageUrl;

  return texture;
}
