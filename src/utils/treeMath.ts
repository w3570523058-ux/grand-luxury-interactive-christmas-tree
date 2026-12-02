import * as THREE from 'three';

export const TREE_CENTER_Y = 4.0;
export const TREE_BASE_Y = -2.0;
export const TREE_HEIGHT = 12.2;
export const TREE_MAX_RADIUS = 4.55;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns the exact scalloped outer cone radius at normalized height h in [0, 1].
 */
export function getTreeConeRadiusAtHeight(h: number): number {
  const clampedH = Math.max(0, Math.min(0.995, h));
  const tierWave = 0.86 + 0.14 * Math.sin(clampedH * Math.PI * 16.0);
  return TREE_MAX_RADIUS * Math.pow(1 - clampedH, 0.92) * tierWave;
}

/**
 * Samples a point within a layered, scalloped conical Christmas tree silhouette.
 */
export function sampleTreeConePosition(
  rand: () => number,
  radialFill: 'surface' | 'volume' | 'outer-rim' = 'volume',
  maxHeightRatio = 0.985
): { position: THREE.Vector3; heightRatio: number; angle: number } {
  const rawU = rand();
  const h = (1 - Math.sqrt(1 - rawU * 0.985)) * maxHeightRatio;
  const y = TREE_BASE_Y + h * TREE_HEIGHT;
  const coneRadiusAtH = getTreeConeRadiusAtHeight(h);

  let rScale = 1.0;
  if (radialFill === 'volume') {
    rScale = Math.sqrt(rand()) * 0.96;
  } else if (radialFill === 'surface') {
    rScale = 0.92 + 0.08 * rand();
  } else {
    rScale = 0.985 + 0.025 * rand();
  }

  const angle = rand() * Math.PI * 2;
  const radius = Math.max(0.05, coneRadiusAtH * rScale);

  return {
    position: new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius),
    heightRatio: h,
    angle,
  };
}

/**
 * Samples an exact attachment point resting directly on the pine cone outer surface.
 */
export function sampleTreeSurfaceAttachment(
  rand: () => number,
  minHeightRatio = 0.06,
  maxHeightRatio = 0.86,
  surfaceOffset = 0.05
): { position: THREE.Vector3; heightRatio: number; angle: number } {
  const rawU = rand();
  const hSpan = maxHeightRatio - minHeightRatio;
  const h = minHeightRatio + (1 - Math.sqrt(1 - rawU * 0.96)) * hSpan;
  const y = TREE_BASE_Y + h * TREE_HEIGHT;
  const surfaceRadius = getTreeConeRadiusAtHeight(h);
  const radius = Math.max(0.12, surfaceRadius + surfaceOffset);
  const angle = rand() * Math.PI * 2;

  return {
    position: new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius),
    heightRatio: h,
    angle,
  };
}

/**
 * Samples a golden-angle spiral garland coordinate hugging the outer tree silhouette.
 */
export function sampleSpiralGarlandPosition(
  index: number,
  total: number,
  turns = 6.5,
  radiusOffset = 0.08,
  jitter = 0.06,
  rand?: () => number,
  maxH = 0.91
): { position: THREE.Vector3; angle: number; heightRatio: number } {
  const h = 0.04 + (index / Math.max(1, total - 1)) * (maxH - 0.04);
  const y = TREE_BASE_Y + h * TREE_HEIGHT;
  const baseRadius = getTreeConeRadiusAtHeight(h) + radiusOffset;
  const angle = h * Math.PI * 2 * turns;

  const jx = rand ? (rand() - 0.5) * jitter : 0;
  const jy = rand ? (rand() - 0.5) * jitter : 0;
  const jz = rand ? (rand() - 0.5) * jitter : 0;

  return {
    position: new THREE.Vector3(
      Math.cos(angle) * baseRadius + jx,
      y + jy,
      Math.sin(angle) * baseRadius + jz
    ),
    angle,
    heightRatio: h,
  };
}

/**
 * Samples a point inside a dense, flat tilted spiral galaxy disc with a dedicated
 * sapphire-blue spiral light band arm so scattered particles stay lush and cohesive.
 */
export function sampleSpiralGalaxyPosition(
  rand: () => number,
  forceBlueBand = false
): THREE.Vector3 {
  let r: number;
  let theta: number;

  if (forceBlueBand) {
    // Sapphire-blue spiral arm traces tightly along arm 0
    r = 1.4 + Math.pow(rand(), 0.72) * 9.8;
    const armSpread = (Math.pow(rand(), 2.6) - Math.pow(rand(), 2.6)) * 0.22;
    theta = r * 0.68 + armSpread;
  } else {
    // Concentrated golden galaxy: dense radiant central bulge + 2 sweeping spiral arm backbones
    const isCore = rand() < 0.2;
    if (isCore) {
      r = 0.35 + Math.pow(rand(), 1.6) * 2.4;
      theta = rand() * Math.PI * 2;
    } else {
      r = 2.1 + Math.pow(rand(), 0.74) * 9.6;
      const armOffset = rand() < 0.5 ? 0 : Math.PI;
      // Peaked concentration along the spiral arm ridge (denser core, gentle outer spray)
      const armSpread = (Math.pow(rand(), 2.2) - Math.pow(rand(), 2.2)) * (0.32 + r * 0.028);
      theta = armOffset + r * 0.68 + armSpread;
    }
  }

  // Thin flat disc with slightly thicker galactic bulge
  const thickness = forceBlueBand
    ? 0.22
    : 0.52 * Math.exp(-r * 0.32) + 0.24;
  const ly = (rand() - 0.5) * thickness;
  const lx = Math.cos(theta) * r;
  const lz = Math.sin(theta) * r;

  // Tilt ~27 deg toward viewer + gentle ~9 deg roll so full spiral arms face the camera cleanly
  const pitch = 0.47;
  const roll = -0.15;

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y1 = ly * cp - lz * sp;
  const z1 = ly * sp + lz * cp;

  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const x2 = lx * cr - y1 * sr;
  const y2 = lx * sr + y1 * cr;

  return new THREE.Vector3(x2, TREE_CENTER_Y + 0.2 + y2, z1);
}

/**
 * Legacy alias forwarding to flat spiral galaxy disc placement.
 */
export function sampleCosmicRibbonPosition(rand: () => number): THREE.Vector3 {
  return sampleSpiralGalaxyPosition(rand, false);
}

/**
 * Samples a coordinate inside a spherical CHAOS space centered around the tree midpoint.
 */
export function sampleChaosSpherePosition(
  rand: () => number,
  minRadius = 7.5,
  maxRadius = 16.5
): THREE.Vector3 {
  const u = rand();
  const v = rand();
  const theta = u * 2.0 * Math.PI;
  const phi = Math.acos(2.0 * v - 1.0);
  const r = minRadius + Math.cbrt(rand()) * (maxRadius - minRadius);

  const x = r * Math.sin(phi) * Math.cos(theta);
  const y = TREE_CENTER_Y + r * Math.cos(phi) * 0.78;
  const z = r * Math.sin(phi) * Math.sin(theta);

  return new THREE.Vector3(x, y, z);
}

export function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export const MERRY_TEXT_BASE_WIDTH = 12.8;
export const MERRY_TEXT_BASE_HEIGHT = 4.2;

function drawSpacedLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  letterGap: number
) {
  const chars = text.split('');
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + letterGap * Math.max(0, chars.length - 1);
  let cursor = centerX - totalWidth * 0.5;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const w = widths[i];
    ctx.fillText(ch, cursor + w * 0.5, centerY);
    cursor += w + letterGap;
  }
}

/**
 * Generates 3D target positions centered around (0, 0, 0) forming "MERRY CHRISTMAS"
 * via uniform grid sampling + cyclic assignment so strokes stay crisp with zero clumping.
 */
export function sampleMerryChristmasPositions(
  particleCount: number,
  seed = 20261224
): Float32Array {
  const rand = mulberry32(seed);
  const out = new Float32Array(particleCount * 3);
  const rawPoints: Array<[number, number]> = [];

  let minPx = Infinity;
  let maxPx = -Infinity;
  let minPy = Infinity;
  let maxPy = -Infinity;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.font = '800 108px "Plus Jakarta Sans", "Arial Black", sans-serif';
      drawSpacedLine(ctx, 'MERRY', canvas.width / 2, 108, 18);

      ctx.font = '800 98px "Plus Jakarta Sans", "Arial Black", sans-serif';
      drawSpacedLine(ctx, 'CHRISTMAS', canvas.width / 2, 248, 12);

      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const step = 3;
      for (let py = 0; py < canvas.height; py += step) {
        for (let px = 0; px < canvas.width; px += step) {
          const alpha = data[(py * canvas.width + px) * 4 + 3];
          if (alpha > 130) {
            if (px < minPx) minPx = px;
            if (px > maxPx) maxPx = px;
            if (py < minPy) minPy = py;
            if (py > maxPy) maxPy = py;
            rawPoints.push([px, py]);
          }
        }
      }
    }
  }

  const litPoints: Array<[number, number]> = [];
  if (rawPoints.length > 0 && maxPx > minPx && maxPy > minPy) {
    const midPx = (minPx + maxPx) * 0.5;
    const midPy = (minPy + maxPy) * 0.5;
    const spanPx = maxPx - minPx;
    const spanPy = maxPy - minPy;
    for (const [px, py] of rawPoints) {
      const wx = ((px - midPx) / spanPx) * MERRY_TEXT_BASE_WIDTH;
      const wy = ((midPy - py) / spanPy) * MERRY_TEXT_BASE_HEIGHT;
      litPoints.push([wx, wy]);
    }
    // Deterministic Fisher-Yates shuffle so cyclic assignment distributes evenly over time/particles
    for (let i = litPoints.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = litPoints[i];
      litPoints[i] = litPoints[j];
      litPoints[j] = tmp;
    }
  } else {
    for (let i = 0; i < 600; i++) {
      const t = i / 600;
      litPoints.push([
        (t - 0.5) * MERRY_TEXT_BASE_WIDTH,
        Math.sin(t * Math.PI * 6) * 1.3,
      ]);
    }
  }

  const textBudget = Math.floor(particleCount * 0.84);
  for (let i = 0; i < particleCount; i++) {
    const i3 = i * 3;
    if (i < textBudget) {
      const pt = litPoints[i % litPoints.length];
      out[i3] = pt[0] + (rand() - 0.5) * 0.032;
      out[i3 + 1] = pt[1] + (rand() - 0.5) * 0.032;
      out[i3 + 2] = (rand() - 0.5) * 0.14;
    } else {
      // Gentle framing stardust ellipse pushed cleanly behind the text
      const angle = rand() * Math.PI * 2;
      const rx = 7.4 + rand() * 3.8;
      const ry = 2.9 + rand() * 2.1;
      out[i3] = Math.cos(angle) * rx;
      out[i3 + 1] = Math.sin(angle) * ry;
      out[i3 + 2] = -3.4 + (rand() - 0.5) * 1.4;
    }
  }

  return out;
}
