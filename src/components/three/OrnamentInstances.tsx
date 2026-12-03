import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DualPositionData, TreeMode } from '../../types/tree';
import type { IntroControllerState } from './LuxuryScene';
import {
  TREE_BASE_Y,
  TREE_CENTER_Y,
  TREE_HEIGHT,
  mulberry32,
  sampleSpiralGalaxyPosition,
  sampleSpiralGarlandPosition,
  sampleTreeSurfaceAttachment,
} from '../../utils/treeMath';

interface OrnamentInstancesProps {
  mode: TreeMode;
  textActive?: boolean;
  hasFocusedPhoto?: boolean;
  introCtrlRef?: React.MutableRefObject<IntroControllerState>;
}

const GIFT_COUNT = 56;
const HANGING_GIFT_COUNT = 34;
const ALL_GIFT_COUNT = GIFT_COUNT + HANGING_GIFT_COUNT;
const BAUBLE_COUNT = 96;
const BELL_COUNT = 32;
const FINIAL_COUNT = 28;
const LIGHT_COUNT = 560;
const FIREWORK_COUNT = 120;
const CROWN_DUST_COUNT = 150;

// Reusable module-scope math objects (zero GC in useFrame)
const _pos = new THREE.Vector3();
const _strPos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();
const _chaosQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _ribbonMat4 = new THREE.Matrix4();
const _ribbonScale = new THREE.Vector3();
const _stringMat4 = new THREE.Matrix4();
const _stringScale = new THREE.Vector3();
const _capPos = new THREE.Vector3();
const _capScale = new THREE.Vector3();
const _capMat4 = new THREE.Matrix4();
const _baubleStringPos = new THREE.Vector3();
const _baubleStringScale = new THREE.Vector3();
const _baubleStringMat4 = new THREE.Matrix4();

// Desaturated luxury wrapping paper palette (~20% lower saturation): Deep Burgundy, Muted Sage, Champagne Gold
const GIFT_PALETTE = [
  '#742630',
  '#274235',
  '#bfa46d',
  '#66202a',
];

// Hanging gift box palette: Deep Burgundy & Champagne Gold
const HANGING_GIFT_PALETTE = [
  '#78242e',
  '#621c24',
  '#bfa164',
  '#ad8d52',
];

// Restraint-first glass baubles: Champagne Gold + Deep Burgundy primary, halved Deep Sapphire, rare dusty plum accent
const BAUBLE_PALETTE = [
  '#78222d', // deep burgundy
  '#611a24', // dark wine red
  '#cbb27c', // champagne gold
  '#b89b62', // muted antique gold
  '#1f375e', // deep sapphire blue
  '#264068', // muted midnight sapphire
  '#853a5d', // rare dusty plum-rose accent
];

const FINIAL_PALETTE = [
  '#c8ae74', // champagne gold
  '#7a2531', // deep burgundy
  '#661d27', // dark wine
  '#7a3856', // rare muted plum
];

/**
 * Builds a true 3D diamond-faceted 5-point star (10 front facets + 10 back facets)
 * so directional & environment lighting produce crisp jewel-like golden edges.
 */
function createFacetedStarGeometry(
  outerR = 0.62,
  innerR = 0.24,
  depth = 0.16,
  points = 5
): THREE.BufferGeometry {
  const ringVerts: Array<[number, number]> = [];
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = i * step + Math.PI / 2;
    ringVerts.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }

  // 10 front triangles + 10 back triangles = 20 triangles
  const triCount = points * 4;
  const positions = new Float32Array(triCount * 9);
  let cursor = 0;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    const i9 = cursor * 9;
    positions[i9] = ax; positions[i9 + 1] = ay; positions[i9 + 2] = az;
    positions[i9 + 3] = bx; positions[i9 + 4] = by; positions[i9 + 5] = bz;
    positions[i9 + 6] = cx; positions[i9 + 7] = cy; positions[i9 + 8] = cz;
    cursor += 1;
  };

  const n = ringVerts.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ringVerts[i];
    const [x2, y2] = ringVerts[(i + 1) % n];
    // Front facet
    pushTri(0, 0, depth, x1, y1, 0, x2, y2, 0);
    // Back facet
    pushTri(0, 0, -depth, x2, y2, 0, x1, y1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds crisp geometric radiating starburst light-ray blades (zero blurry blob)
 * that fade smoothly to RGB(0,0,0) at their needle-sharp tips under AdditiveBlending.
 */
function createStarburstRaysGeometry(): THREE.BufferGeometry {
  const rayCount = 24;
  const positions = new Float32Array(rayCount * 9);
  const colors = new Float32Array(rayCount * 9);
  const rand = mulberry32(5552026);

  for (let i = 0; i < rayCount; i++) {
    const baseAngle = (i / rayCount) * Math.PI * 2;
    const isCardinal = i % 6 === 0;
    const isMajor = i % 2 === 0;
    const angle = baseAngle + (isCardinal ? 0 : (rand() - 0.5) * 0.08);

    const tipLen = isCardinal
      ? 2.15 + rand() * 0.25
      : isMajor
        ? 1.55 + rand() * 0.42
        : 0.95 + rand() * 0.35;
    const halfBase = isCardinal ? 0.068 : isMajor ? 0.048 : 0.032;
    const tiltZ = (rand() - 0.5) * 0.22;

    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const px = -dy * halfBase;
    const py = dx * halfBase;

    const i9 = i * 9;
    // Left base vertex (warm luminous core)
    positions[i9] = px;
    positions[i9 + 1] = py;
    positions[i9 + 2] = 0;
    // Right base vertex
    positions[i9 + 3] = -px;
    positions[i9 + 4] = -py;
    positions[i9 + 5] = 0;
    // Sharp outer ray tip
    positions[i9 + 6] = dx * tipLen;
    positions[i9 + 7] = dy * tipLen;
    positions[i9 + 8] = tiltZ;

    const coreBoost = isCardinal ? 1.5 : isMajor ? 1.18 : 0.85;
    colors[i9] = 1.0 * coreBoost;
    colors[i9 + 1] = 0.88 * coreBoost;
    colors[i9 + 2] = 0.56 * coreBoost;
    colors[i9 + 3] = 1.0 * coreBoost;
    colors[i9 + 4] = 0.88 * coreBoost;
    colors[i9 + 5] = 0.56 * coreBoost;
    // Fade completely to zero at the needle tip
    colors[i9 + 6] = 0;
    colors[i9 + 7] = 0;
    colors[i9 + 8] = 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

function mergeBufferGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalPositions = 0;
  let totalNormals = 0;
  let hasColors = false;
  const prepared: THREE.BufferGeometry[] = [];

  for (const g of geos) {
    const nonIndexed = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIndexed.attributes.normal) nonIndexed.computeVertexNormals();
    if (nonIndexed.attributes.color) hasColors = true;
    prepared.push(nonIndexed);
    totalPositions += nonIndexed.attributes.position.array.length;
    totalNormals += nonIndexed.attributes.normal.array.length;
  }

  const pos = new Float32Array(totalPositions);
  const norm = new Float32Array(totalNormals);
  const col = hasColors ? new Float32Array(totalPositions) : null;
  let pOffset = 0;
  let nOffset = 0;

  for (const g of prepared) {
    const pArr = g.attributes.position.array;
    const nArr = g.attributes.normal.array;
    pos.set(pArr, pOffset);
    norm.set(nArr, nOffset);
    if (col) {
      if (g.attributes.color) {
        col.set(g.attributes.color.array, pOffset);
      } else {
        for (let i = pOffset; i < pOffset + pArr.length; i++) {
          col[i] = 1.0;
        }
      }
    }
    pOffset += pArr.length;
    nOffset += nArr.length;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (col) {
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds a beveled, softened gift box geometry so edges catch realistic specular glints
 * without harsh razor-sharp computer graphics boundaries.
 */
function createBeveledBoxGeometry(w = 1, h = 1, d = 1, radius = 0.038): THREE.BufferGeometry {
  const hw = Math.max(0.02, w * 0.5 - radius);
  const hh = Math.max(0.02, h * 0.5 - radius);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh - radius);
  shape.lineTo(hw, -hh - radius);
  shape.quadraticCurveTo(hw + radius, -hh - radius, hw + radius, -hh);
  shape.lineTo(hw + radius, hh);
  shape.quadraticCurveTo(hw + radius, hh + radius, hw, hh + radius);
  shape.lineTo(-hw, hh + radius);
  shape.quadraticCurveTo(-hw - radius, hh + radius, -hw - radius, hh);
  shape.lineTo(-hw - radius, -hh);
  shape.quadraticCurveTo(-hw - radius, -hh - radius, -hw, -hh - radius);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, d - radius * 2),
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: radius,
    bevelThickness: radius,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a true 3D cross-wrap satin ribbon + dimensional top bow knot with 4 full loops & draped tails.
 * Bands wrap crisply around all 4 vertical faces and protrude clearly beyond box edges for volumetric silhouettes.
 */
function createCrossRibbonGeometry(): THREE.BufferGeometry {
  // Bold orthogonal cross-wrap bands (十字丝带) wrapping cleanly around box width & depth
  const bandX = new THREE.BoxGeometry(0.28, 1.13, 1.13);
  const bandZ = new THREE.BoxGeometry(1.13, 1.13, 0.28);

  // Volumetric center bow knot
  const knot = new THREE.SphereGeometry(0.14, 12, 10);
  knot.scale(1.1, 0.85, 1.1);
  knot.translate(0, 0.62, 0);

  // 4 lush 3D volumetric torus bow loops (顶部蝴蝶结)
  const loop1 = new THREE.TorusGeometry(0.19, 0.056, 10, 20);
  loop1.rotateX(-0.42);
  loop1.rotateY(0.45);
  loop1.rotateZ(0.62);
  loop1.translate(-0.16, 0.70, 0.13);

  const loop2 = new THREE.TorusGeometry(0.19, 0.056, 10, 20);
  loop2.rotateX(-0.42);
  loop2.rotateY(-0.45);
  loop2.rotateZ(-0.62);
  loop2.translate(0.16, 0.70, 0.13);

  const loop3 = new THREE.TorusGeometry(0.19, 0.056, 10, 20);
  loop3.rotateX(0.42);
  loop3.rotateY(-0.45);
  loop3.rotateZ(0.62);
  loop3.translate(-0.16, 0.70, -0.13);

  const loop4 = new THREE.TorusGeometry(0.19, 0.056, 10, 20);
  loop4.rotateX(0.42);
  loop4.rotateY(0.45);
  loop4.rotateZ(-0.62);
  loop4.translate(0.16, 0.70, -0.13);

  // Dimensional draped ribbon tails cascading over the top box edge
  const tail1 = new THREE.BoxGeometry(0.13, 0.045, 0.38);
  tail1.rotateX(0.36);
  tail1.rotateY(0.34);
  tail1.translate(-0.18, 0.59, 0.25);

  const tail2 = new THREE.BoxGeometry(0.13, 0.045, 0.38);
  tail2.rotateX(0.36);
  tail2.rotateY(-0.34);
  tail2.translate(0.18, 0.59, 0.25);

  return mergeBufferGeometries([bandX, bandZ, knot, loop1, loop2, loop3, loop4, tail1, tail2]);
}

/**
 * Builds a realistic flared skirt bell with rolled lip, outward-facing surface normals,
 * and internal swinging clapper (铃舌) with distinct light pearl-cream vertex coloring.
 */
function createBellGeometry(): THREE.BufferGeometry {
  // Ordered from bottom clapper opening up to top dome so Lathe faces point OUTWARDS
  const pts = [
    new THREE.Vector2(0.24, -0.28), // inner ceiling
    new THREE.Vector2(0.36, -0.42), // inner rim
    new THREE.Vector2(0.48, -0.44), // rolled bottom lip
    new THREE.Vector2(0.50, -0.38), // flared outer skirt
    new THREE.Vector2(0.44, -0.32),
    new THREE.Vector2(0.30, -0.16),
    new THREE.Vector2(0.22, 0.06),
    new THREE.Vector2(0.17, 0.22),
    new THREE.Vector2(0.13, 0.35),
    new THREE.Vector2(0.09, 0.42),
    new THREE.Vector2(0.0, 0.44),  // top center
  ];
  const body = new THREE.LatheGeometry(pts, 20);

  // Clapper rod
  const clapperRod = new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8);
  clapperRod.translate(0, -0.10, 0);

  // Clapper ball (铃舌)
  const clapperBall = new THREE.SphereGeometry(0.13, 12, 10);
  clapperBall.translate(0, -0.34, 0);

  // Top hanging eyelet loop
  const loop = new THREE.TorusGeometry(0.09, 0.022, 8, 16);
  loop.translate(0, 0.46, 0);

  // Assign vertex colors: bright champagne gold (#e8b84b) for shell & loop, ivory white for interior clapper
  const goldColor = new THREE.Color('#e8b84b');
  const clapperColor = new THREE.Color('#fff9ee');

  const setGeoColor = (geo: THREE.BufferGeometry, col: THREE.Color) => {
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const count = nonIdx.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return nonIdx;
  };

  const bodyCol = setGeoColor(body, goldColor);
  const rodCol = setGeoColor(clapperRod, clapperColor);
  const ballCol = setGeoColor(clapperBall, clapperColor);
  const loopCol = setGeoColor(loop, goldColor);

  return mergeBufferGeometries([bodyCol, rodCol, ballCol, loopCol]);
}

/**
 * Builds a delicate metallic gold suspension cap + hanging eyelet for glass baubles.
 */
function createBaubleCapGeometry(): THREE.BufferGeometry {
  const cap = new THREE.CylinderGeometry(0.13, 0.17, 0.11, 12);
  cap.translate(0, 0.055, 0);
  const ring = new THREE.TorusGeometry(0.08, 0.02, 6, 14);
  ring.translate(0, 0.16, 0);
  return mergeBufferGeometries([cap, ring]);
}

function createFinialGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.56),
    new THREE.Vector2(0.06, 0.44),
    new THREE.Vector2(0.24, 0.22),
    new THREE.Vector2(0.3, 0.04),
    new THREE.Vector2(0.22, -0.2),
    new THREE.Vector2(0.08, -0.46),
    new THREE.Vector2(0.0, -0.62),
  ];
  return new THREE.LatheGeometry(pts, 8);
}

const GARLAND_VERT = /* glsl */ `
  varying float vWorldY;
  varying float vAngle;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldY = wp.y;
    vAngle = atan(wp.z, wp.x);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GARLAND_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSweepMax;
  uniform float uOpacity;
  uniform float uIsHalo;
  varying float vWorldY;
  varying float vAngle;

  void main() {
    float hNorm = clamp((vWorldY - (${TREE_BASE_Y.toFixed(2)})) / ${TREE_HEIGHT.toFixed(2)}, 0.0, 1.0);
    float sweepReveal = smoothstep(hNorm - 0.04, hNorm + 0.14, uSweepMax);
    float alphaBase = uOpacity * sweepReveal;
    if (alphaBase < 0.01) discard;

    float shimmer = 0.88 + 0.12 * sin(uTime * 2.8 - hNorm * 32.0 + vAngle * 2.0);
    vec3 coreCol = vec3(1.85, 1.54, 1.02) * shimmer;
    vec3 haloCol = vec3(1.02, 0.72, 0.30) * shimmer;
    vec3 col = mix(coreCol, haloCol, uIsHalo);
    float alpha = alphaBase * mix(0.92, 0.20, uIsHalo);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SUNBURST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float scaleFactor = length(vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]));
    vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mvCenter.xy += position.xy * scaleFactor;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const SUNBURST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uBurst;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    // Crisp radiating star diffraction spikes + warm golden atmospheric halo
    float beam1 = pow(abs(cos(angle * 6.0 + uTime * 0.08)), 36.0);
    float beam2 = pow(abs(cos(angle * 4.0 - uTime * 0.05)), 26.0);
    float spikeCross = exp(-abs(p.x) * 52.0) * exp(-abs(p.y) * 2.1)
                     + exp(-abs(p.y) * 52.0) * exp(-abs(p.x) * 2.1);

    float coreFalloff = mix(14.0, 10.0, uBurst);
    float corePinpoint = exp(-r * coreFalloff);
    float goldenHalo = exp(-r * 3.8) * 0.55 + exp(-r * 7.5) * 0.65;
    float radialFade = pow(max(0.0, 1.0 - r), mix(2.2, 1.35, uBurst));
    float rays = (beam1 * 0.65 + beam2 * 0.45) * radialFade;

    vec3 warmGold = vec3(1.18, 0.86, 0.38);
    vec3 starWhite = vec3(2.85, 2.45, 1.78);

    float rayStrength = mix(0.68, 1.55, uBurst);
    float spikeStrength = mix(0.62, 1.35, uBurst);
    vec3 col = warmGold * (rays * rayStrength + goldenHalo) + starWhite * (corePinpoint * 1.15 + spikeCross * spikeStrength);
    float alpha = clamp((corePinpoint * 0.98 + goldenHalo * 0.72 + spikeCross * spikeStrength + rays * rayStrength), 0.0, 1.0) * uIntensity;

    gl_FragColor = vec4(col * uIntensity, alpha);
  }
`;

export const OrnamentInstances = memo(function OrnamentInstances({
  mode,
  textActive = false,
  hasFocusedPhoto = false,
  introCtrlRef,
}: OrnamentInstancesProps) {
  const allGiftMeshRef = useRef<THREE.InstancedMesh>(null);
  const allGiftRibbonMeshRef = useRef<THREE.InstancedMesh>(null);
  const hangingStringMeshRef = useRef<THREE.InstancedMesh>(null);
  const baubleMeshRef = useRef<THREE.InstancedMesh>(null);
  const baubleCapMeshRef = useRef<THREE.InstancedMesh>(null);
  const baubleStringMeshRef = useRef<THREE.InstancedMesh>(null);
  const bellMeshRef = useRef<THREE.InstancedMesh>(null);
  const finialMeshRef = useRef<THREE.InstancedMesh>(null);
  const lightMeshRef = useRef<THREE.InstancedMesh>(null);
  const topperGroupRef = useRef<THREE.Group>(null);
  const topperLightRef = useRef<THREE.PointLight>(null);
  const starMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const starCoreMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const starRimMatRef = useRef<THREE.LineBasicMaterial>(null);
  const starRaysMeshRef = useRef<THREE.Mesh>(null);
  const starRaysMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const sunburstMeshRef = useRef<THREE.Mesh>(null);
  const fireworkPointsRef = useRef<THREE.Points>(null);
  const garlandCoreMeshRef = useRef<THREE.Mesh>(null);
  const garlandGlowMeshRef = useRef<THREE.Mesh>(null);
  const crownDustPointsRef = useRef<THREE.Points>(null);

  const initialP = mode === 'CHAOS' ? 1 : 0;
  const heavyProgress = useRef(initialP);
  const lightProgress = useRef(initialP);
  const ultraLightProgress = useRef(initialP);
  const topperProgress = useRef(initialP);
  const wasFormedRef = useRef(mode === 'FORMED');
  const burstClockRef = useRef(-1);
  const focusFadeRef = useRef(hasFocusedPhoto ? 1 : 0);
  const textFadeRef = useRef(textActive ? 1 : 0);
  const giftsSettledRef = useRef(false);
  const lightOrnamentsSettledRef = useRef(false);

  const { gifts, hangingGifts, baubles, bells, finials, lights, topperDual } = useMemo(() => {
    const rand = mulberry32(9912026);

    // 1. Ground Gift Boxes (56 total) shifted lower/forward into the foreground snow pool
    const floorY = TREE_BASE_Y - 0.98;
    const clusterAnchors = [
      { ang: 0.28, r: 3.80, zBias: 1.25 },
      { ang: 0.72, r: 4.10, zBias: 1.48 }, // front-right foreground cluster
      { ang: 1.18, r: 4.00, zBias: 1.65 }, // center-right foreground cluster
      { ang: 1.57, r: 3.95, zBias: 1.78 }, // dead-center foreground cluster
      { ang: 1.96, r: 4.00, zBias: 1.65 }, // center-left foreground cluster
      { ang: 2.42, r: 4.10, zBias: 1.48 }, // front-left foreground cluster
      { ang: 2.86, r: 3.80, zBias: 1.25 },
      { ang: 4.15, r: 3.25, zBias: 0.35 },
      { ang: 5.25, r: 3.25, zBias: 0.35 },
    ];
    const layer1Boxes: Array<{ x: number; z: number; topY: number; w: number; d: number; ang: number }> = [];
    const layer2Boxes: Array<{ x: number; z: number; topY: number; w: number; d: number; ang: number }> = [];
    const LAYER1_COUNT = 27;
    const LAYER2_COUNT = 19; // remaining 10 form layer 3 crowning boxes

    const giftItems: DualPositionData[] = Array.from({ length: GIFT_COUNT }, (_, idx) => {
      let targetPos: THREE.Vector3;
      let boxW: number;
      let boxH: number;
      let boxD: number;
      let rotY: number;

      if (idx < LAYER1_COUNT) {
        const cluster = clusterAnchors[idx % clusterAnchors.length];
        const slot = Math.floor(idx / clusterAnchors.length); // 0, 1, 2
        const angOffset = (slot - 1) * 0.22 + (rand() - 0.5) * 0.12;
        const rOffset = slot === 0 ? -0.35 : slot === 1 ? 0.55 : 1.05;
        const ang = cluster.ang + angOffset;
        const ringRadius = THREE.MathUtils.clamp(cluster.r + rOffset + (rand() - 0.5) * 0.25, 2.55, 5.15);
        boxH = 0.38 + rand() * 0.28;
        boxW = 0.50 + rand() * 0.38;
        boxD = 0.48 + rand() * 0.36;
        const x = Math.cos(ang) * ringRadius;
        const z = Math.sin(ang) * ringRadius + cluster.zBias;
        targetPos = new THREE.Vector3(x, floorY + boxH * 0.5, z);
        rotY = ang + (rand() - 0.5) * 0.65;
        layer1Boxes.push({ x, z, topY: floorY + boxH, w: boxW, d: boxD, ang });
      } else if (idx < LAYER1_COUNT + LAYER2_COUNT) {
        const l2Idx = idx - LAYER1_COUNT;
        const base = layer1Boxes[(l2Idx * 5) % layer1Boxes.length];
        boxH = 0.28 + rand() * 0.18;
        boxW = THREE.MathUtils.clamp(base.w * (0.64 + rand() * 0.18), 0.34, 0.58);
        boxD = THREE.MathUtils.clamp(base.d * (0.64 + rand() * 0.18), 0.34, 0.58);
        targetPos = new THREE.Vector3(
          base.x + (rand() - 0.5) * 0.10,
          base.topY + boxH * 0.5,
          base.z + (rand() - 0.5) * 0.10
        );
        rotY = base.ang + (rand() - 0.5) * 0.85;
        layer2Boxes.push({
          x: targetPos.x,
          z: targetPos.z,
          topY: base.topY + boxH,
          w: boxW,
          d: boxD,
          ang: rotY,
        });
      } else {
        const l3Idx = idx - LAYER1_COUNT - LAYER2_COUNT;
        const mid = layer2Boxes[(l3Idx * 3) % layer2Boxes.length];
        boxH = 0.20 + rand() * 0.12;
        boxW = THREE.MathUtils.clamp(mid.w * (0.62 + rand() * 0.16), 0.24, 0.38);
        boxD = THREE.MathUtils.clamp(mid.d * (0.62 + rand() * 0.16), 0.24, 0.38);
        targetPos = new THREE.Vector3(
          mid.x + (rand() - 0.5) * 0.06,
          mid.topY + boxH * 0.5,
          mid.z + (rand() - 0.5) * 0.06
        );
        rotY = mid.ang + (rand() - 0.5) * 0.9;
      }

      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rotY, 0),
        chaosRot: new THREE.Euler(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2),
        scale: new THREE.Vector3(boxW, boxH, boxD),
        color: new THREE.Color(GIFT_PALETTE[idx % GIFT_PALETTE.length]),
        weight: 0.42 + rand() * 0.16,
        phase: rand() * Math.PI * 2,
      };
    });

    // 1b. Small Hanging Red & Gold Gift Boxes suspended by visible golden threads (including drops below lower branches)
    const hangingGiftItems: Array<DualPositionData & { dropLen: number }> = Array.from(
      { length: HANGING_GIFT_COUNT },
      (_, idx) => {
        const boxW = 0.27 + rand() * 0.10;
        const boxH = 0.27 + rand() * 0.10;
        const boxD = 0.27 + rand() * 0.10;
        const isLowerDrop = idx % 3 === 0;
        const minH = isLowerDrop ? 0.04 : 0.14;
        const maxH = isLowerDrop ? 0.24 : 0.78;
        const { position: targetPos, angle } = sampleTreeSurfaceAttachment(
          rand,
          minH,
          maxH,
          boxW * (isLowerDrop ? 0.85 : 0.65)
        );
        const dropLen = isLowerDrop ? 0.56 + rand() * 0.32 : 0.36 + rand() * 0.24;
        if (isLowerDrop) {
          // Hang visibly beneath lower skirt branches
          targetPos.y -= dropLen * 0.42;
        }
        return {
          targetPos,
          chaosPos: sampleSpiralGalaxyPosition(rand, false),
          targetRot: new THREE.Euler(0, angle + (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.1),
          chaosRot: new THREE.Euler(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2),
          scale: new THREE.Vector3(boxW, boxH, boxD),
          color: new THREE.Color(HANGING_GIFT_PALETTE[idx % HANGING_GIFT_PALETTE.length]),
          weight: 0.68 + rand() * 0.2,
          phase: rand() * Math.PI * 2,
          dropLen,
        };
      }
    );

    // 2. Glass Baubles: Champagne Gold + Deep Burgundy primary, halved Deep Sapphire, minimal plum accent
    const baubleItems: DualPositionData[] = Array.from({ length: BAUBLE_COUNT }, (_, idx) => {
      const { position: targetPos, heightRatio } = sampleTreeSurfaceAttachment(rand, 0.05, 0.88, 0.12);
      const sizeBase = THREE.MathUtils.lerp(0.24, 0.12, heightRatio);
      const s = THREE.MathUtils.clamp(sizeBase * (0.78 + rand() * 0.48), 0.12, 0.31);
      targetPos.addScaledVector(
        new THREE.Vector3(targetPos.x, 0, targetPos.z).normalize(),
        s * 0.38
      );
      const paletteRoll = idx % 20;
      const colHex =
        paletteRoll < 8
          ? BAUBLE_PALETTE[paletteRoll % 2] // 40% Deep Burgundy
          : paletteRoll < 16
            ? BAUBLE_PALETTE[2 + (paletteRoll % 2)] // 40% Champagne Gold
            : paletteRoll < 19
              ? BAUBLE_PALETTE[4 + (paletteRoll % 2)] // 15% Deep Sapphire Blue (halved)
              : BAUBLE_PALETTE[6]; // 5% Rare dusty plum-rose accent
      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rand() * Math.PI * 2, 0),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(colHex),
        weight: 0.78 + rand() * 0.25,
        phase: rand() * Math.PI * 2,
      };
    });

    // 3. Sculpted True-Metal Champagne Gold Bells (larger hero size)
    const bellItems: DualPositionData[] = Array.from({ length: BELL_COUNT }, () => {
      const s = 0.58 + rand() * 0.24;
      const sampled = sampleTreeSurfaceAttachment(rand, 0.08, 0.82, s * 0.28);
      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(
          (rand() - 0.5) * 0.16,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.18
        ),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(rand() > 0.35 ? '#d8bf84' : '#c4a66a'),
        weight: 0.65 + rand() * 0.2,
        phase: rand() * Math.PI * 2,
      };
    });

    // 4. Ornate Metal & Jewel Finials (champagne gold, deep burgundy, rare plum)
    const finialItems: DualPositionData[] = Array.from({ length: FINIAL_COUNT }, (_, idx) => {
      const s = 0.38 + rand() * 0.20;
      const sampled = sampleTreeSurfaceAttachment(rand, 0.07, 0.84, s * 0.26);
      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.12),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(FINIAL_PALETTE[idx % FINIAL_PALETTE.length]),
        weight: 0.82 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
      };
    });

    // 5. Crisp Warm Champagne-Ivory Fairy Bulbs along the tightened 8-turn ribbon
    const lightItems: DualPositionData[] = Array.from({ length: LIGHT_COUNT }, (_, i) => {
      const { position: targetPos } = sampleSpiralGarlandPosition(
        i,
        LIGHT_COUNT,
        8.0,
        0.15,
        0.04,
        rand,
        0.92
      );
      targetPos.y -= Math.abs(Math.sin((i / LIGHT_COUNT) * Math.PI * 8.0 * 4.0)) * 0.045;

      const s = 0.048 + rand() * 0.030;
      const roll = rand();
      const hdrBoost = 1.85 + rand() * 0.65;
      const color = (
        roll > 0.45
          ? new THREE.Color('#f5e4c0')
          : roll > 0.12
            ? new THREE.Color('#dfb978')
            : new THREE.Color('#c89854')
      ).multiplyScalar(hdrBoost);

      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, 0, 0),
        chaosRot: new THREE.Euler(0, 0, 0),
        scale: new THREE.Vector3(s, s, s),
        color,
        weight: 1.25 + rand() * 0.3,
        phase: rand() * Math.PI * 2,
      };
    });

    const topper = {
      targetPos: new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT + 0.32, 0),
      chaosPos: new THREE.Vector3(0, TREE_CENTER_Y + 0.2, 0),
    };

    return {
      gifts: giftItems,
      hangingGifts: hangingGiftItems,
      baubles: baubleItems,
      bells: bellItems,
      finials: finialItems,
      lights: lightItems,
      topperDual: topper,
    };
  }, []);

  const {
    paperRoughTex,
    giftGeo,
    giftMat,
    ribbonGeo,
    ribbonMat,
    hangingStringGeo,
    hangingStringMat,
    baubleGeo,
    baubleMat,
    baubleCapGeo,
    baubleCapMat,
    baubleStringGeo,
    baubleStringMat,
    bellGeo,
    bellMat,
    finialGeo,
    finialMat,
    lightGeo,
    lightMat,
    starGeo,
    starEdgesGeo,
    starRaysGeo,
    sunburstGeo,
    sunburstMat,
    garlandCoreGeo,
    garlandCoreMat,
    garlandGlowGeo,
    garlandGlowMat,
    crownDustGeo,
    crownDustMat,
    fireworkGeo,
    fireworkMat,
    fireworkDirs,
    pedestalGoldGeo,
  } = useMemo(() => {
    // Blown-glass Fresnel shader: crystal rim glow & deep translucent jewel core, zero flat plastic emissive
    const applyGlassFresnelShader = (mat: THREE.Material) => {
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          vec3 glassV = normalize(vViewPosition);
          float glassFres = pow(1.0 - max(dot(normalize(normal), glassV), 0.0), 2.8);
          totalEmissiveRadiance += diffuseColor.rgb * (0.04 + 0.24 * glassFres) + vec3(0.18, 0.15, 0.12) * glassFres;
          `
        );
      };
    };

    // True-metal edge highlight shader: uses diffuseColor.rgb (including vertexColors/instanceColor)
    // so champagne gold shells gleam warm gold while ivory clappers or colored ribbons preserve their own hue
    const applyMetalRimShader = (mat: THREE.Material, rimBoost: number, baseGlow = 0.0) => {
      mat.customProgramCacheKey = () => `metal-rim-${rimBoost}-${baseGlow}`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uMetalRimBoost = { value: rimBoost };
        shader.uniforms.uBaseGlow = { value: baseGlow };
        shader.fragmentShader =
          'uniform float uMetalRimBoost;\nuniform float uBaseGlow;\n' +
          shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            `
            #include <emissivemap_fragment>
            vec3 metalV = normalize(vViewPosition);
            float metalRim = pow(1.0 - max(dot(normalize(normal), metalV), 0.0), 3.0);
            totalEmissiveRadiance += diffuseColor.rgb * (uBaseGlow + metalRim * uMetalRimBoost);
            `
          );
      };
    };

    // Procedural matte tactile paper grain for gift boxes
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 128;
    pCanvas.height = 128;
    const pCtx = pCanvas.getContext('2d');
    if (pCtx) {
      pCtx.fillStyle = '#c8c8c8';
      pCtx.fillRect(0, 0, 128, 128);
      const pRand = mulberry32(4192026);
      for (let i = 0; i < 3200; i++) {
        const x = pRand() * 128;
        const y = pRand() * 128;
        const v = Math.floor(175 + pRand() * 68);
        pCtx.fillStyle = `rgb(${v},${v},${v})`;
        pCtx.fillRect(x, y, 1 + pRand() * 2, 1 + pRand() * 2);
      }
    }
    const pTex = new THREE.CanvasTexture(pCanvas);
    pTex.wrapS = THREE.RepeatWrapping;
    pTex.wrapT = THREE.RepeatWrapping;
    pTex.repeat.set(3, 3);

    const gGeo = createBeveledBoxGeometry(1, 1, 1, 0.038);
    const gMat = new THREE.MeshStandardMaterial({
      roughness: 0.89,
      metalness: 0.02,
      roughnessMap: pTex,
      bumpMap: pTex,
      bumpScale: 0.016,
      envMapIntensity: 0.40,
    });

    const rGeo = createCrossRibbonGeometry();
    const rMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.21,
      metalness: 0.56,
      clearcoat: 0.65,
      clearcoatRoughness: 0.12,
      sheen: 0.75,
      sheenColor: new THREE.Color('#fff4dc'),
      envMapIntensity: 2.6,
    });
    applyMetalRimShader(rMat, 0.24, 0.14);

    const hsGeo = new THREE.CylinderGeometry(0.009, 0.009, 1.0, 6);
    const hsMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e2cb92'),
      emissive: new THREE.Color('#8c7238'),
      emissiveIntensity: 0.16,
      roughness: 0.18,
      metalness: 0.95,
      envMapIntensity: 2.2,
    });

    const bGeo = new THREE.SphereGeometry(1, 20, 16);
    const bMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.032,
      metalness: 0.08,
      ior: 1.54,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      specularIntensity: 1.0,
      specularColor: new THREE.Color('#fff7e8'),
      envMapIntensity: 3.15,
    });
    applyGlassFresnelShader(bMat);

    // Bauble gold suspension cap + thin hanging thread
    const bCapGeo = createBaubleCapGeometry();
    const bCapMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e2c884'),
      metalness: 1.0,
      roughness: 0.16,
      clearcoat: 0.35,
      envMapIntensity: 2.85,
    });
    applyMetalRimShader(bCapMat, 0.22);

    const bStrGeo = new THREE.CylinderGeometry(0.005, 0.005, 1.0, 4);
    const bStrMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f5dda0'),
      emissive: new THREE.Color('#8f7236'),
      emissiveIntensity: 0.18,
      metalness: 0.92,
      roughness: 0.18,
    });

    const blGeo = createBellGeometry();
    const blMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.24,
      metalness: 0.90,
      clearcoat: 0.42,
      clearcoatRoughness: 0.14,
      envMapIntensity: 2.9,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    applyMetalRimShader(blMat, 0.36, 0.16);

    const fnGeo = createFinialGeometry();
    const fnMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.12,
      metalness: 0.96,
      clearcoat: 0.55,
      clearcoatRoughness: 0.08,
      envMapIntensity: 2.7,
    });
    applyMetalRimShader(fnMat, 0.16);

    const lGeo = new THREE.SphereGeometry(1, 7, 6);
    const lMat = new THREE.MeshBasicMaterial({
      toneMapped: false,
    });

    // Tightened 8-turn glowing champagne spiral light cord & restrained halo sheath
    const curvePts: THREE.Vector3[] = [];
    const totalCordPts = 280;
    for (let i = 0; i <= totalCordPts; i++) {
      const { position } = sampleSpiralGarlandPosition(
        i,
        totalCordPts + 1,
        8.0,
        0.15,
        0,
        undefined,
        0.92
      );
      position.y -= Math.abs(Math.sin((i / totalCordPts) * Math.PI * 8.0 * 4.0)) * 0.045;
      curvePts.push(position);
    }
    const gCurve = new THREE.CatmullRomCurve3(curvePts);
    const gcGeo = new THREE.TubeGeometry(gCurve, 320, 0.019, 6, false);
    const gcMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSweepMax: { value: 1.32 },
        uOpacity: { value: 1.0 },
        uIsHalo: { value: 0.0 },
      },
      vertexShader: GARLAND_VERT,
      fragmentShader: GARLAND_FRAG,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const ggGeo = new THREE.TubeGeometry(gCurve, 320, 0.042, 6, false);
    const gGlowMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSweepMax: { value: 1.32 },
        uOpacity: { value: 1.0 },
        uIsHalo: { value: 1.0 },
      },
      vertexShader: GARLAND_VERT,
      fragmentShader: GARLAND_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    // Crisp faceted 3D 5-point golden geometric star + edge outline + geometric radial burst rays
    const sGeo = createFacetedStarGeometry(0.68, 0.26, 0.18, 5);
    const sEdgesGeo = new THREE.EdgesGeometry(sGeo, 18);
    const sRaysGeo = createStarburstRaysGeometry();

    const sbGeo = new THREE.PlaneGeometry(4.4, 4.4);
    const sbMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uBurst: { value: 0 },
      },
      vertexShader: SUNBURST_VERT,
      fragmentShader: SUNBURST_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    // Radiant golden stardust spray surrounding the topper star
    const cdRand = mulberry32(20260777);
    const cdPos = new Float32Array(CROWN_DUST_COUNT * 3);
    const cdCol = new Float32Array(CROWN_DUST_COUNT * 3);
    for (let i = 0; i < CROWN_DUST_COUNT; i++) {
      const ang = cdRand() * Math.PI * 2;
      const phi = Math.acos(2 * cdRand() - 1);
      const r = 0.45 + Math.pow(cdRand(), 0.72) * 2.25;
      cdPos[i * 3] = Math.sin(phi) * Math.cos(ang) * r;
      cdPos[i * 3 + 1] = Math.cos(phi) * r * 0.72 + 0.12;
      cdPos[i * 3 + 2] = Math.sin(phi) * Math.sin(ang) * r * 0.65;
      const bright = 1.15 + cdRand() * 0.85;
      cdCol[i * 3] = 1.0 * bright;
      cdCol[i * 3 + 1] = 0.86 * bright;
      cdCol[i * 3 + 2] = 0.52 * bright;
    }
    const cdGeo = new THREE.BufferGeometry();
    cdGeo.setAttribute('position', new THREE.BufferAttribute(cdPos, 3));
    cdGeo.setAttribute('color', new THREE.BufferAttribute(cdCol, 3));
    const cdMat = new THREE.PointsMaterial({
      size: 0.11,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });

    // Mini firework burst at star topper upon CHAOS -> FORMED completion
    const fwRand = mulberry32(20260101);
    const fwPos = new Float32Array(FIREWORK_COUNT * 3);
    const fwCol = new Float32Array(FIREWORK_COUNT * 3);
    const fwDirs = new Float32Array(FIREWORK_COUNT * 4); // dx, dy, dz, speed
    const fwColors = [
      [1.35, 1.05, 0.58], // #ffc774 Warm Gold
      [1.38, 1.18, 0.82], // #ffdf9e Champagne
      [1.42, 1.32, 1.08], // #fff0c6 Ivory Gold
      [1.15, 0.88, 0.45], // Burnished Gold
    ];
    for (let i = 0; i < FIREWORK_COUNT; i++) {
      const u = fwRand();
      const v = fwRand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      fwDirs[i * 4] = Math.sin(phi) * Math.cos(theta);
      fwDirs[i * 4 + 1] = Math.cos(phi) * 0.85 + 0.25;
      fwDirs[i * 4 + 2] = Math.sin(phi) * Math.sin(theta);
      fwDirs[i * 4 + 3] = 2.6 + fwRand() * 3.8;

      const c = fwColors[i % fwColors.length];
      fwCol[i * 3] = c[0];
      fwCol[i * 3 + 1] = c[1];
      fwCol[i * 3 + 2] = c[2];
    }
    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
    fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
    const fwMat = new THREE.PointsMaterial({
      size: 0.19,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    // Merge top & bottom champagne gold pedestal rings into one draw call
    const topRing = new THREE.CylinderGeometry(1.55, 1.75, 0.16, 32);
    topRing.translate(0, 0.34, 0);
    const botRing = new THREE.CylinderGeometry(2.12, 2.28, 0.18, 32);
    botRing.translate(0, -0.32, 0);
    const pGoldGeo = mergeBufferGeometries([topRing, botRing]);

    return {
      paperRoughTex: pTex,
      giftGeo: gGeo,
      giftMat: gMat,
      ribbonGeo: rGeo,
      ribbonMat: rMat,
      hangingStringGeo: hsGeo,
      hangingStringMat: hsMat,
      baubleGeo: bGeo,
      baubleMat: bMat,
      baubleCapGeo: bCapGeo,
      baubleCapMat: bCapMat,
      baubleStringGeo: bStrGeo,
      baubleStringMat: bStrMat,
      bellGeo: blGeo,
      bellMat: blMat,
      finialGeo: fnGeo,
      finialMat: fnMat,
      lightGeo: lGeo,
      lightMat: lMat,
      starGeo: sGeo,
      starEdgesGeo: sEdgesGeo,
      starRaysGeo: sRaysGeo,
      sunburstGeo: sbGeo,
      sunburstMat: sbMat,
      garlandCoreGeo: gcGeo,
      garlandCoreMat: gcMat,
      garlandGlowGeo: ggGeo,
      garlandGlowMat: gGlowMat,
      crownDustGeo: cdGeo,
      crownDustMat: cdMat,
      fireworkGeo: fwGeo,
      fireworkMat: fwMat,
      fireworkDirs: fwDirs,
      pedestalGoldGeo: pGoldGeo,
    };
  }, []);

  useEffect(() => {
    if (allGiftMeshRef.current) {
      gifts.forEach((item, i) => allGiftMeshRef.current!.setColorAt(i, item.color));
      hangingGifts.forEach((item, i) =>
        allGiftMeshRef.current!.setColorAt(GIFT_COUNT + i, item.color)
      );
      if (allGiftMeshRef.current.instanceColor) {
        allGiftMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (allGiftRibbonMeshRef.current) {
      const goldRibbon = new THREE.Color('#f0cb72');
      const redRibbon = new THREE.Color('#a6202e');
      gifts.forEach((_, i) => allGiftRibbonMeshRef.current!.setColorAt(i, goldRibbon));
      hangingGifts.forEach((_, i) => {
        const isRedBox = i % HANGING_GIFT_PALETTE.length < 2;
        allGiftRibbonMeshRef.current!.setColorAt(
          GIFT_COUNT + i,
          isRedBox ? goldRibbon : redRibbon
        );
      });
      if (allGiftRibbonMeshRef.current.instanceColor) {
        allGiftRibbonMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (baubleMeshRef.current) {
      baubles.forEach((item, i) => baubleMeshRef.current!.setColorAt(i, item.color));
      if (baubleMeshRef.current.instanceColor) baubleMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (bellMeshRef.current) {
      const pureWhite = new THREE.Color('#ffffff');
      bells.forEach((_, i) => bellMeshRef.current!.setColorAt(i, pureWhite));
      if (bellMeshRef.current.instanceColor) bellMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (finialMeshRef.current) {
      finials.forEach((item, i) => finialMeshRef.current!.setColorAt(i, item.color));
      if (finialMeshRef.current.instanceColor) finialMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (lightMeshRef.current) {
      lights.forEach((item, i) => lightMeshRef.current!.setColorAt(i, item.color));
      if (lightMeshRef.current.instanceColor) lightMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [gifts, hangingGifts, baubles, bells, finials, lights]);

  useEffect(() => {
    return () => {
      paperRoughTex.dispose();
      giftGeo.dispose();
      giftMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      hangingStringGeo.dispose();
      hangingStringMat.dispose();
      baubleGeo.dispose();
      baubleMat.dispose();
      baubleCapGeo.dispose();
      baubleCapMat.dispose();
      baubleStringGeo.dispose();
      baubleStringMat.dispose();
      bellGeo.dispose();
      bellMat.dispose();
      finialGeo.dispose();
      finialMat.dispose();
      lightGeo.dispose();
      lightMat.dispose();
      starGeo.dispose();
      starEdgesGeo.dispose();
      starRaysGeo.dispose();
      sunburstGeo.dispose();
      sunburstMat.dispose();
      garlandCoreGeo.dispose();
      garlandCoreMat.dispose();
      garlandGlowGeo.dispose();
      garlandGlowMat.dispose();
      crownDustGeo.dispose();
      crownDustMat.dispose();
      fireworkGeo.dispose();
      fireworkMat.dispose();
      pedestalGoldGeo.dispose();
    };
  }, [
    paperRoughTex,
    giftGeo,
    giftMat,
    ribbonGeo,
    ribbonMat,
    hangingStringGeo,
    hangingStringMat,
    baubleGeo,
    baubleMat,
    baubleCapGeo,
    baubleCapMat,
    baubleStringGeo,
    baubleStringMat,
    bellGeo,
    bellMat,
    finialGeo,
    finialMat,
    lightGeo,
    lightMat,
    starGeo,
    starEdgesGeo,
    starRaysGeo,
    sunburstGeo,
    sunburstMat,
    garlandCoreGeo,
    garlandCoreMat,
    garlandGlowGeo,
    garlandGlowMat,
    crownDustGeo,
    crownDustMat,
    fireworkGeo,
    fireworkMat,
    pedestalGoldGeo,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const goal = mode === 'CHAOS' ? 1 : 0;
    const introCtrl = introCtrlRef?.current;

    const introSweeping = Boolean(introCtrl?.active);
    const buildSweep = introCtrl?.buildSweep ?? 1.32;

    if (introCtrl?.active) {
      const pBase = introCtrl.progress;
      heavyProgress.current = Math.pow(pBase, 0.85);
      lightProgress.current = pBase;
      ultraLightProgress.current = Math.pow(pBase, 1.15);
      topperProgress.current = 1 - THREE.MathUtils.smoothstep(buildSweep, 0.08, 1.06);
    } else {
      heavyProgress.current = THREE.MathUtils.damp(heavyProgress.current, goal, 1.55, dt);
      lightProgress.current = THREE.MathUtils.damp(lightProgress.current, goal, 2.35, dt);
      ultraLightProgress.current = THREE.MathUtils.damp(ultraLightProgress.current, goal, 3.3, dt);
      topperProgress.current = THREE.MathUtils.damp(topperProgress.current, goal, 2.1, dt);
    }
    focusFadeRef.current = THREE.MathUtils.damp(focusFadeRef.current, hasFocusedPhoto ? 1 : 0, 7.0, dt);
    textFadeRef.current = THREE.MathUtils.damp(textFadeRef.current, textActive ? 1 : 0, 4.5, dt);

    const pHeavy = heavyProgress.current;
    const pLight = lightProgress.current;
    const pUltra = ultraLightProgress.current;

    const textFade = 1.0 - textFadeRef.current * 0.92;

    let giftMatricesDirty = false;
    const giftsStationary = !introSweeping && pHeavy < 0.0005 && textFadeRef.current < 0.001;
    if (allGiftMeshRef.current && allGiftRibbonMeshRef.current && (!giftsStationary || !giftsSettledRef.current)) {
      const clampedHeavy = giftsStationary ? 0 : pHeavy;
      const clampedFade = giftsStationary ? 1 : textFade;
      for (let i = 0; i < gifts.length; i++) {
        const g = gifts[i];
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, -0.04, 0.24)
          : THREE.MathUtils.clamp(clampedHeavy * (0.9 + g.weight * 0.22), 0, 1);

        if (localP <= 0.0005) {
          _pos.copy(g.targetPos);
          _quat.setFromEuler(g.targetRot);
          _scale.copy(g.scale).multiplyScalar(clampedFade);
        } else {
          _pos.lerpVectors(g.targetPos, g.chaosPos, localP);
          _pos.y += Math.sin(t * 0.85 + g.phase) * 0.16 * localP;

          _targetQuat.setFromEuler(g.targetRot);
          _euler.set(
            g.chaosRot.x + t * 0.22 * localP,
            g.chaosRot.y + t * 0.3 * localP,
            g.chaosRot.z
          );
          _chaosQuat.setFromEuler(_euler);
          _quat.slerpQuaternions(_targetQuat, _chaosQuat, localP);

          const chaosFadeScale = (1 - localP * 0.45) * clampedFade;
          _scale.copy(g.scale).multiplyScalar(chaosFadeScale);
        }
        _mat4.compose(_pos, _quat, _scale);
        allGiftMeshRef.current.setMatrixAt(i, _mat4);
        allGiftRibbonMeshRef.current.setMatrixAt(i, _mat4);
      }
      giftMatricesDirty = true;
      giftsSettledRef.current = giftsStationary;
    }

    const lightOrnamentsStationary = !introSweeping && pLight < 0.0005 && textFadeRef.current < 0.001;
    if (baubleMeshRef.current && (!lightOrnamentsStationary || !lightOrnamentsSettledRef.current)) {
      const clampedLight = lightOrnamentsStationary ? 0 : pLight;
      const clampedFade = lightOrnamentsStationary ? 1 : textFade;
      for (let i = 0; i < baubles.length; i++) {
        const b = baubles[i];
        const hNorm = THREE.MathUtils.clamp((b.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : THREE.MathUtils.clamp(clampedLight * (0.85 + (b.weight - 0.78) * 0.6), 0, 1);
        _pos.lerpVectors(b.targetPos, b.chaosPos, localP);

        const swirl = Math.sin(localP * Math.PI) * 1.35;
        if (swirl > 0.001) {
          const cs = Math.cos(swirl);
          const sn = Math.sin(swirl);
          const nx = _pos.x * cs - _pos.z * sn;
          const nz = _pos.x * sn + _pos.z * cs;
          _pos.x = nx;
          _pos.z = nz;
        }
        _pos.y += Math.sin(t * 1.3 + b.phase) * 0.22 * localP;

        _euler.set(0, b.targetRot.y + t * 0.4 * localP, 0);
        _quat.setFromEuler(_euler);
        _scale.copy(b.scale).multiplyScalar((1 - localP * 0.4) * clampedFade);
        _mat4.compose(_pos, _quat, _scale);
        baubleMeshRef.current.setMatrixAt(i, _mat4);

        if (baubleCapMeshRef.current && baubleStringMeshRef.current) {
          _capPos.set(_pos.x, _pos.y + _scale.y * 0.94, _pos.z);
          _capScale.copy(_scale);
          _capMat4.compose(_capPos, _quat, _capScale);
          baubleCapMeshRef.current.setMatrixAt(i, _capMat4);

          const strLen = _scale.y * 0.92 * (1 - localP) * clampedFade;
          _baubleStringPos.set(_pos.x, _capPos.y + _scale.y * 0.16 + strLen * 0.5, _pos.z);
          _baubleStringScale.set(1, Math.max(0.001, strLen), 1);
          _baubleStringMat4.compose(_baubleStringPos, _quat, _baubleStringScale);
          baubleStringMeshRef.current.setMatrixAt(i, _baubleStringMat4);
        }
      }
      baubleMeshRef.current.instanceMatrix.needsUpdate = true;
      if (baubleCapMeshRef.current) baubleCapMeshRef.current.instanceMatrix.needsUpdate = true;
      if (baubleStringMeshRef.current) baubleStringMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (
      allGiftMeshRef.current &&
      allGiftRibbonMeshRef.current &&
      hangingStringMeshRef.current
    ) {
      for (let i = 0; i < hangingGifts.length; i++) {
        const hg = hangingGifts[i];
        const hNorm = THREE.MathUtils.clamp((hg.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : lightOrnamentsStationary
            ? 0
            : THREE.MathUtils.clamp(pLight * (0.9 + (hg.weight - 0.68) * 0.4), 0, 1);

        const sway = Math.sin(t * 1.35 + hg.phase) * 0.06 * (1 - localP);
        if (localP <= 0.0005) {
          _pos.copy(hg.targetPos);
          _euler.set(hg.targetRot.x, hg.targetRot.y, hg.targetRot.z + sway);
          _quat.setFromEuler(_euler);
          _scale.copy(hg.scale).multiplyScalar(textFade);
        } else {
          _pos.lerpVectors(hg.targetPos, hg.chaosPos, localP);
          _pos.y += Math.sin(t * 1.15 + hg.phase) * 0.18 * localP;
          _targetQuat.setFromEuler(hg.targetRot);
          _euler.set(
            hg.chaosRot.x + t * 0.28 * localP,
            hg.chaosRot.y + t * 0.35 * localP,
            hg.chaosRot.z + sway
          );
          _chaosQuat.setFromEuler(_euler);
          _quat.slerpQuaternions(_targetQuat, _chaosQuat, localP);
          _scale.copy(hg.scale).multiplyScalar((1 - localP * 0.42) * textFade);
        }

        _mat4.compose(_pos, _quat, _scale);
        allGiftMeshRef.current.setMatrixAt(GIFT_COUNT + i, _mat4);
        allGiftRibbonMeshRef.current.setMatrixAt(GIFT_COUNT + i, _mat4);

        const stringH = hg.dropLen * (1 - localP) * textFade;
        _strPos.set(_pos.x, _pos.y + _scale.y * 0.5 + stringH * 0.5, _pos.z);
        _euler.set(0, 0, sway * 0.5);
        _quat.setFromEuler(_euler);
        _stringScale.set(1, Math.max(0.001, stringH), 1);
        _stringMat4.compose(_strPos, _quat, _stringScale);
        hangingStringMeshRef.current.setMatrixAt(i, _stringMat4);
      }
      giftMatricesDirty = true;
      hangingStringMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (giftMatricesDirty && allGiftMeshRef.current && allGiftRibbonMeshRef.current) {
      allGiftMeshRef.current.instanceMatrix.needsUpdate = true;
      allGiftRibbonMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bellMeshRef.current) {
      for (let i = 0; i < bells.length; i++) {
        const bl = bells[i];
        const hNorm = THREE.MathUtils.clamp((bl.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : lightOrnamentsStationary
            ? 0
            : THREE.MathUtils.clamp(pLight * 0.95, 0, 1);
        const chime = Math.sin(t * 1.8 + bl.phase) * 0.08 * (1 - localP);
        if (localP <= 0.0005) {
          _pos.copy(bl.targetPos);
          _euler.set(bl.targetRot.x, bl.targetRot.y, bl.targetRot.z + chime);
          _quat.setFromEuler(_euler);
          _scale.copy(bl.scale).multiplyScalar(textFade);
        } else {
          _pos.lerpVectors(bl.targetPos, bl.chaosPos, localP);
          _euler.set(bl.targetRot.x, bl.targetRot.y + t * 0.35 * localP, bl.targetRot.z + chime);
          _quat.setFromEuler(_euler);
          _scale.copy(bl.scale).multiplyScalar((1 - localP * 0.42) * textFade);
        }
        _mat4.compose(_pos, _quat, _scale);
        bellMeshRef.current.setMatrixAt(i, _mat4);
      }
      bellMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (finialMeshRef.current && (!lightOrnamentsStationary || !lightOrnamentsSettledRef.current)) {
      const clampedLight = lightOrnamentsStationary ? 0 : pLight;
      const clampedFade = lightOrnamentsStationary ? 1 : textFade;
      for (let i = 0; i < finials.length; i++) {
        const fn = finials[i];
        const hNorm = THREE.MathUtils.clamp((fn.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : THREE.MathUtils.clamp(clampedLight * 1.02, 0, 1);
        _pos.lerpVectors(fn.targetPos, fn.chaosPos, localP);
        _euler.set(
          fn.targetRot.x + localP * 0.6,
          fn.targetRot.y + t * 0.5 * localP,
          fn.targetRot.z
        );
        _quat.setFromEuler(_euler);
        _scale.copy(fn.scale).multiplyScalar((1 - localP * 0.42) * clampedFade);
        _mat4.compose(_pos, _quat, _scale);
        finialMeshRef.current.setMatrixAt(i, _mat4);
      }
      finialMeshRef.current.instanceMatrix.needsUpdate = true;
    }
    lightOrnamentsSettledRef.current = lightOrnamentsStationary;

    if (lightMeshRef.current) {
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        const hNorm = THREE.MathUtils.clamp((l.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.20)
          : THREE.MathUtils.clamp(pUltra * (0.9 + (l.weight - 1.25) * 0.4), 0, 1);
        _pos.lerpVectors(l.targetPos, l.chaosPos, localP);
        _pos.y += Math.sin(t * 2.1 + l.phase) * 0.24 * localP;

        const twinkle = (0.7 + 0.52 * Math.sin(t * 3.8 + l.phase * 2.0)) * textFade;
        const ls = l.scale.x * twinkle;
        _mat4.makeScale(ls, ls, ls);
        _mat4.setPosition(_pos);
        lightMeshRef.current.setMatrixAt(i, _mat4);
      }
      lightMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    const garlandOp =
      (1 - THREE.MathUtils.smoothstep(pLight, 0.04, 0.42)) *
      textFade *
      (1 - focusFadeRef.current * 0.65);
    const garlandSweep = introSweeping ? Math.max(-0.2, buildSweep - 0.02) : 1.32;
    garlandCoreMat.uniforms.uTime.value = t;
    garlandCoreMat.uniforms.uSweepMax.value = garlandSweep;
    garlandCoreMat.uniforms.uOpacity.value = garlandOp;
    garlandGlowMat.uniforms.uTime.value = t;
    garlandGlowMat.uniforms.uSweepMax.value = garlandSweep;
    garlandGlowMat.uniforms.uOpacity.value = garlandOp;
    if (garlandCoreMeshRef.current) {
      garlandCoreMeshRef.current.visible = garlandOp > 0.01 && (!introSweeping || buildSweep > 0.02);
    }
    if (garlandGlowMeshRef.current) {
      garlandGlowMeshRef.current.visible = garlandOp > 0.01 && (!introSweeping || buildSweep > 0.02);
    }

    if (topperGroupRef.current) {
      const pTop = topperProgress.current;
      topperGroupRef.current.position.lerpVectors(topperDual.targetPos, topperDual.chaosPos, pTop);
      // Gentle forward arc during flight so the star glides smoothly in front of upper boughs without clipping
      topperGroupRef.current.position.z += Math.sin(pTop * Math.PI) * 0.9;
      topperGroupRef.current.position.y += Math.sin(t * 1.5) * (0.04 + 0.03 * pTop);
      topperGroupRef.current.rotation.y = t * (0.38 + pTop * 0.42);

      const formedRatio = 1 - pTop;
      const focusMute = (1 - focusFadeRef.current * 0.85) * (1 - textFadeRef.current * 0.85);
      // Remain a prominent luminous centerpiece star at the galaxy heart in CHAOS; fade only for focused photo / VICTORY text
      const topperScale = Math.max(
        0.01,
        THREE.MathUtils.lerp(1.0, 0.92, pTop) *
          (1 - focusFadeRef.current * 0.65) *
          (1 - textFadeRef.current * 0.85)
      );
      topperGroupRef.current.scale.setScalar(topperScale);

      if (mode === 'CHAOS' && pTop > 0.3) {
        wasFormedRef.current = false;
      } else if (mode === 'FORMED' && formedRatio >= 0.96 && !wasFormedRef.current) {
        wasFormedRef.current = true;
        burstClockRef.current = 0;
      }

      let burstFlare = 0;
      if (burstClockRef.current >= 0) {
        burstClockRef.current += dt;
        const bt = burstClockRef.current;
        if (bt <= 1.75) {
          burstFlare = Math.sin(Math.min(1, bt * 6.5) * (Math.PI / 2)) * Math.exp(-bt * 2.2);
          if (fireworkPointsRef.current) {
            fireworkPointsRef.current.visible = true;
            const fwAttr = fireworkGeo.attributes.position as THREE.BufferAttribute;
            const drag = 1 - Math.exp(-2.1 * bt);
            for (let i = 0; i < FIREWORK_COUNT; i++) {
              const dx = fireworkDirs[i * 4];
              const dy = fireworkDirs[i * 4 + 1];
              const dz = fireworkDirs[i * 4 + 2];
              const spd = fireworkDirs[i * 4 + 3];
              const dist = spd * (drag / 2.1);
              fwAttr.setXYZ(
                i,
                dx * dist,
                dy * dist - 1.15 * bt * bt,
                dz * dist
              );
            }
            fwAttr.needsUpdate = true;
            fireworkMat.opacity = Math.max(0, 1 - bt / 1.7) * focusMute;
          }
        } else {
          burstClockRef.current = -1;
          fireworkMat.opacity = 0;
          if (fireworkPointsRef.current) fireworkPointsRef.current.visible = false;
        }
      } else if (fireworkPointsRef.current && fireworkPointsRef.current.visible) {
        fireworkPointsRef.current.visible = false;
      }

      // Radiant star at both tree crown (brightest centerpiece with star rays & warm halo) and galaxy center
      const formedLock = THREE.MathUtils.smoothstep(formedRatio, 0.88, 0.998);
      const chaosAnchorGlow = THREE.MathUtils.smoothstep(pTop, 0.25, 0.95) * 0.95;
      const steadyGlow = Math.max(0.75, Math.max(formedLock, chaosAnchorGlow));
      const pulse = 0.96 + 0.04 * Math.sin(t * 2.6);
      const burstNorm = THREE.MathUtils.clamp(burstFlare * 1.45, 0, 1);

      sunburstMat.uniforms.uTime.value = t;
      sunburstMat.uniforms.uBurst.value = burstNorm;
      sunburstMat.uniforms.uIntensity.value =
        (steadyGlow * 1.15 + burstFlare * 1.55) * pulse * focusMute;
      if (sunburstMeshRef.current) {
        sunburstMeshRef.current.scale.setScalar(1.22 + chaosAnchorGlow * 0.14 + burstNorm * 1.35);
      }
      if (starRaysMeshRef.current) {
        starRaysMeshRef.current.scale.setScalar(1.02 + chaosAnchorGlow * 0.18 + burstNorm * 1.45);
        starRaysMeshRef.current.rotation.z = t * 0.18;
      }
      if (starRaysMatRef.current) {
        starRaysMatRef.current.opacity =
          (steadyGlow * 0.72 + burstNorm * 0.65) * focusMute;
      }
      if (crownDustPointsRef.current) {
        crownDustPointsRef.current.rotation.y = -t * 0.14;
        crownDustMat.opacity = formedLock * 0.88 * focusMute;
      }
      if (topperLightRef.current) {
        topperLightRef.current.intensity = (3.4 * steadyGlow + burstFlare * 2.2) * focusMute;
      }
      if (starMatRef.current) {
        starMatRef.current.emissiveIntensity =
          (1.25 + 1.45 * steadyGlow + burstFlare * 2.0) * focusMute;
      }
      if (starRimMatRef.current) {
        starRimMatRef.current.opacity =
          (0.65 + 0.35 * steadyGlow + burstFlare * 0.4) * focusMute;
      }
      if (starCoreMatRef.current) {
        starCoreMatRef.current.color.setRGB(
          (1.25 + 2.85 * steadyGlow + burstFlare * 1.55) * focusMute,
          (1.05 + 2.45 * steadyGlow + burstFlare * 1.35) * focusMute,
          (0.58 + 1.58 * steadyGlow + burstFlare * 0.92) * focusMute
        );
      }
    }
  });

  return (
    <group>
      <instancedMesh
        ref={allGiftMeshRef}
        args={[giftGeo, giftMat, ALL_GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={allGiftRibbonMeshRef}
        args={[ribbonGeo, ribbonMat, ALL_GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={hangingStringMeshRef}
        args={[hangingStringGeo, hangingStringMat, HANGING_GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={baubleMeshRef}
        args={[baubleGeo, baubleMat, BAUBLE_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={baubleCapMeshRef}
        args={[baubleCapGeo, baubleCapMat, BAUBLE_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={baubleStringMeshRef}
        args={[baubleStringGeo, baubleStringMat, BAUBLE_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={bellMeshRef}
        args={[bellGeo, bellMat, BELL_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={finialMeshRef}
        args={[finialGeo, finialMat, FINIAL_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={lightMeshRef}
        args={[lightGeo, lightMat, LIGHT_COUNT]}
        frustumCulled={false}
      />

      {/* Continuous 8-Turn Glowing Warm-Gold Light Band & Soft Halo */}
      <mesh
        ref={garlandCoreMeshRef}
        geometry={garlandCoreGeo}
        material={garlandCoreMat}
        frustumCulled={false}
        renderOrder={3}
      />
      <mesh
        ref={garlandGlowMeshRef}
        geometry={garlandGlowGeo}
        material={garlandGlowMat}
        frustumCulled={false}
        renderOrder={3}
      />

      {/* Crisp Faceted 5-Point Geometric Star + Radiating Light Rays + Warm Halo + Crown Stardust */}
      <group ref={topperGroupRef} position={[0, TREE_BASE_Y + TREE_HEIGHT + 0.36, 0]} renderOrder={4}>
        <pointLight ref={topperLightRef} intensity={3.4} distance={10.5} decay={1.8} color="#ffe29a" />
        <mesh geometry={starGeo} renderOrder={4}>
          <meshStandardMaterial
            ref={starMatRef}
            color="#fff6d4"
            emissive="#ffd670"
            emissiveIntensity={1.6}
            toneMapped={false}
            metalness={0.86}
            roughness={0.10}
          />
        </mesh>
        <lineSegments geometry={starEdgesGeo} renderOrder={4}>
          <lineBasicMaterial
            ref={starRimMatRef}
            color="#fff9e2"
            transparent
            opacity={0.95}
            toneMapped={false}
          />
        </lineSegments>
        {/* Pinpoint Bright Star Center */}
        <mesh renderOrder={4}>
          <octahedronGeometry args={[0.11, 0]} />
          <meshBasicMaterial ref={starCoreMatRef} color={[1.6, 1.35, 0.72]} toneMapped={false} />
        </mesh>
        {/* 3D Geometric Radiating Starburst Rays */}
        <mesh ref={starRaysMeshRef} geometry={starRaysGeo} renderOrder={4}>
          <meshBasicMaterial
            ref={starRaysMatRef}
            vertexColors
            transparent
            opacity={0.72}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        {/* Radiating Diffraction Spike & Warm Golden Halo Core */}
        <mesh ref={sunburstMeshRef} geometry={sunburstGeo} material={sunburstMat} renderOrder={4} />
        {/* Crown Stardust Spray Surrounding the Star Topper */}
        <points ref={crownDustPointsRef} geometry={crownDustGeo} material={crownDustMat} frustumCulled={false} renderOrder={4} />
        {/* Celebration Mini Fireworks on Convergence Completion */}
        <points ref={fireworkPointsRef} geometry={fireworkGeo} material={fireworkMat} frustumCulled={false} renderOrder={4} />
      </group>

      {/* True-metal Champagne Gold & Muted Forest Emerald Pedestal Base */}
      <group position={[0, TREE_BASE_Y - 0.55, 0]}>
        <mesh geometry={pedestalGoldGeo}>
          <meshStandardMaterial color="#cbb279" metalness={1.0} roughness={0.18} envMapIntensity={2.5} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[1.72, 2.08, 0.54, 32]} />
          <meshStandardMaterial
            color="#0b211a"
            roughness={0.34}
            metalness={0.18}
            envMapIntensity={1.1}
          />
        </mesh>
        <mesh position={[0, 1.4, 0]}>
          <cylinderGeometry args={[0.26, 0.44, 2.4, 14]} />
          <meshStandardMaterial color="#2a1c14" roughness={0.86} metalness={0.04} />
        </mesh>
      </group>
    </group>
  );
});
