import * as THREE from 'three';
import { PolaroidPhotoMeta } from '../types/tree';
import { mulberry32, sampleSpiralGalaxyPosition, sampleSpiralGarlandPosition } from './treeMath';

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
  { imageIdx: 4, caption: 'Imperial Atrium Garland', location: 'Grand Rotunda', year: 'Dec 2026', accentTone: '#cfa948' },
  { imageIdx: 0, caption: 'Sparkling Coupe Finale', location: 'Marble Terrace', year: 'Dec 2026', accentTone: '#e6c665' },
  { imageIdx: 1, caption: 'Twilight Carriage Drive', location: 'Central Park South', year: 'Dec 2026', accentTone: '#a88735' },
  { imageIdx: 2, caption: 'Hearthside Winter Night', location: 'Suite Imperial', year: 'Dec 2026', accentTone: '#1d7352' },
  { imageIdx: 3, caption: 'First Frost Terrace', location: 'Gstaad', year: 'Dec 2026', accentTone: '#d4af37' },
  { imageIdx: 4, caption: 'Crystal Tier Reflections', location: 'Grand Foyer', year: 'Dec 2026', accentTone: '#dbb755' },
  { imageIdx: 0, caption: 'Gala Celebration', location: 'Gold Lounge', year: 'Dec 2026', accentTone: '#c8a23b' },
  { imageIdx: 1, caption: 'Holiday Promenade', location: 'Midtown', year: 'Dec 2026', accentTone: '#bfa04b' },
  { imageIdx: 2, caption: 'Satin Ribbon Morning', location: 'Library Hearth', year: 'Dec 2026', accentTone: '#15523b' },
  { imageIdx: 3, caption: 'Blue Hour Silhouettes', location: 'Zermatt', year: 'Dec 2026', accentTone: '#d4af37' },
  { imageIdx: 4, caption: 'Gilded Balustrade', location: 'Mezzanine', year: 'Dec 2026', accentTone: '#e0be5b' },
  { imageIdx: 0, caption: 'Golden Bubbles', location: 'VIP Salon', year: 'Dec 2026', accentTone: '#d4af37' },
  { imageIdx: 1, caption: 'Limestone & Garlands', location: 'Upper East Side', year: 'Dec 2026', accentTone: '#ba953b' },
  { imageIdx: 2, caption: 'Emerald Velvet Study', location: 'Winter Wing', year: 'Dec 2026', accentTone: '#186347' },
  { imageIdx: 4, caption: 'Chandelier Symphony', location: 'Grand Lobby', year: 'Dec 2026', accentTone: '#d4af37' },
];

export function generatePolaroidMetadata(): PolaroidPhotoMeta[] {
  const rand = mulberry32(20261225);
  const total = POLAROID_ENTRIES.length;

  return POLAROID_ENTRIES.map((entry, idx) => {
    // Distribute along the outer geometric pine needle surface (zero clipping, zero floating gap)
    const { position: targetPos } = sampleSpiralGarlandPosition(
      idx,
      total,
      4.2,
      0.13,
      0.03,
      rand,
      0.84
    );

    // Orient Polaroid outward from the tree axis and lean back against the cone bough slope
    const outwardYaw = Math.atan2(targetPos.x, targetPos.z);
    const targetRot = new THREE.Euler(
      -0.26 + (rand() - 0.5) * 0.08,
      outwardYaw + (rand() - 0.5) * 0.16,
      (rand() - 0.5) * 0.14,
      'YXZ'
    );

    // Chaos position joins the flat tilted spiral galaxy disc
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
      targetPos,
      chaosRot,
      targetRot,
      weight: 0.72 + rand() * 0.22,
      phase: rand() * Math.PI * 2,
      // Store angle implicitly via position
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
