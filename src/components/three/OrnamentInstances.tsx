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

const GIFT_COUNT = 52;
const HANGING_GIFT_COUNT = 18;
const BAUBLE_COUNT = 46;
const BELL_COUNT = 16;
const FINIAL_COUNT = 16;
const LIGHT_COUNT = 380;
const FIREWORK_COUNT = 120;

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

// Red, Green, and Gold festive ground gift palette
const GIFT_PALETTE = [
  '#b0303a',
  '#236342',
  '#dfb256',
];

// Hanging gift box palette (vibrant ruby-red & warm gold matching target video frame)
const HANGING_GIFT_PALETTE = [
  '#bd222b',
  '#a31b23',
  '#d8a340',
  '#c99230',
];

// Glossy baubles: Crimson Red, Berry Rose-Pink, Sapphire Blue + Champagne Gold
const BAUBLE_PALETTE = [
  '#cf222c', // ruby crimson red
  '#b51a24', // deep ruby red
  '#cf3888', // vibrant berry rose-pink
  '#b82b78', // rich magenta pink
  '#246bb2', // glossy sapphire blue
  '#1d5594', // deep cobalt blue
  '#dba642', // warm burnished gold
];

const FINIAL_PALETTE = [
  '#e0b865',
  '#cfa048',
  '#ebd08c',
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

function createBellGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.42),
    new THREE.Vector2(0.11, 0.4),
    new THREE.Vector2(0.16, 0.32),
    new THREE.Vector2(0.2, 0.14),
    new THREE.Vector2(0.28, -0.14),
    new THREE.Vector2(0.38, -0.32),
    new THREE.Vector2(0.41, -0.38),
    new THREE.Vector2(0.34, -0.4),
    new THREE.Vector2(0.0, -0.32),
  ];
  return new THREE.LatheGeometry(pts, 10);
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

    // Crisp needle-thin radial diffraction rays (zero hazy halo ball)
    float beam1 = pow(abs(cos(angle * 6.0 + uTime * 0.08)), 54.0);
    float beam2 = pow(abs(cos(angle * 4.0 - uTime * 0.05)), 42.0);
    float spikeCross = exp(-abs(p.x) * 84.0) * exp(-abs(p.y) * 2.6)
                     + exp(-abs(p.y) * 84.0) * exp(-abs(p.x) * 2.6);

    // Tight pinpoint diamond star core (contracts into bright star point once settled)
    float coreFalloff = mix(36.0, 19.0, uBurst);
    float corePinpoint = exp(-r * coreFalloff);
    float radialFade = pow(max(0.0, 1.0 - r), mix(4.2, 1.65, uBurst));
    float rays = (beam1 * 0.62 + beam2 * 0.38) * radialFade;

    vec3 warmGold = vec3(1.0, 0.80, 0.40);
    vec3 starWhite = vec3(2.55, 2.25, 1.65);

    float rayStrength = mix(0.24, 1.35, uBurst);
    float spikeStrength = mix(0.36, 1.15, uBurst);
    vec3 col = warmGold * rays * rayStrength + starWhite * (corePinpoint * 0.95 + spikeCross * spikeStrength);
    float alpha = clamp((corePinpoint * 0.92 + spikeCross * spikeStrength + rays * rayStrength), 0.0, 1.0) * uIntensity;

    gl_FragColor = vec4(col * uIntensity, alpha);
  }
`;

export const OrnamentInstances = memo(function OrnamentInstances({
  mode,
  textActive = false,
  hasFocusedPhoto = false,
  introCtrlRef,
}: OrnamentInstancesProps) {
  const giftMeshRef = useRef<THREE.InstancedMesh>(null);
  const ribbonMeshRef = useRef<THREE.InstancedMesh>(null);
  const hangingGiftMeshRef = useRef<THREE.InstancedMesh>(null);
  const hangingGiftRibbonMeshRef = useRef<THREE.InstancedMesh>(null);
  const hangingStringMeshRef = useRef<THREE.InstancedMesh>(null);
  const baubleMeshRef = useRef<THREE.InstancedMesh>(null);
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

    // 1. Ground Gift Boxes arranged in abundant 2-3 layer festive piles ringing the tree base
    const floorY = TREE_BASE_Y - 0.98;
    const clusterAnchors = [
      { ang: 0.18, r: 3.15 },
      { ang: 0.72, r: 3.45 }, // front-right foreground cluster
      { ang: 1.28, r: 3.30 }, // center-right foreground cluster
      { ang: 1.86, r: 3.25 }, // center-left foreground cluster
      { ang: 2.46, r: 3.48 }, // front-left foreground cluster
      { ang: 3.18, r: 3.20 },
      { ang: 4.18, r: 3.10 },
      { ang: 5.28, r: 3.15 },
    ];
    const layer1Boxes: Array<{ x: number; z: number; topY: number; w: number; d: number; ang: number }> = [];
    const layer2Boxes: Array<{ x: number; z: number; topY: number; w: number; d: number; ang: number }> = [];
    const LAYER1_COUNT = 24;
    const LAYER2_COUNT = 18; // total base + mid = 42, remaining 10 form layer 3 tops

    const giftItems: DualPositionData[] = Array.from({ length: GIFT_COUNT }, (_, idx) => {
      let targetPos: THREE.Vector3;
      let boxW: number;
      let boxH: number;
      let boxD: number;
      let rotY: number;

      if (idx < LAYER1_COUNT) {
        // Layer 1: generous ground-level gift boxes nestled around the tree skirt
        const cluster = clusterAnchors[idx % clusterAnchors.length];
        const slot = Math.floor(idx / clusterAnchors.length); // 0, 1, 2
        const angOffset = (slot - 1) * 0.24 + (rand() - 0.5) * 0.12;
        const rOffset = slot === 0 ? -0.35 : slot === 1 ? 0.55 : 1.15;
        const ang = cluster.ang + angOffset;
        const ringRadius = THREE.MathUtils.clamp(cluster.r + rOffset + (rand() - 0.5) * 0.26, 2.45, 4.95);
        boxH = 0.34 + rand() * 0.24;
        boxW = 0.48 + rand() * 0.34;
        boxD = 0.46 + rand() * 0.34;
        const x = Math.cos(ang) * ringRadius;
        const z = Math.sin(ang) * ringRadius;
        targetPos = new THREE.Vector3(x, floorY + boxH * 0.5, z);
        rotY = ang + (rand() - 0.5) * 0.65;
        layer1Boxes.push({ x, z, topY: floorY + boxH, w: boxW, d: boxD, ang });
      } else if (idx < LAYER1_COUNT + LAYER2_COUNT) {
        // Layer 2: medium boxes stacked cleanly on top of Layer 1 bases
        const l2Idx = idx - LAYER1_COUNT;
        const base = layer1Boxes[(l2Idx * 5) % layer1Boxes.length];
        boxH = 0.26 + rand() * 0.16;
        boxW = THREE.MathUtils.clamp(base.w * (0.62 + rand() * 0.18), 0.32, 0.56);
        boxD = THREE.MathUtils.clamp(base.d * (0.62 + rand() * 0.18), 0.32, 0.56);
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
        // Layer 3: smaller crowning gift boxes stacked atop Layer 2 boxes
        const l3Idx = idx - LAYER1_COUNT - LAYER2_COUNT;
        const mid = layer2Boxes[(l3Idx * 3) % layer2Boxes.length];
        boxH = 0.18 + rand() * 0.10;
        boxW = THREE.MathUtils.clamp(mid.w * (0.62 + rand() * 0.16), 0.22, 0.36);
        boxD = THREE.MathUtils.clamp(mid.d * (0.62 + rand() * 0.16), 0.22, 0.36);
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

    // 1b. Small Hanging Gift Boxes suspended by thin golden strings directly on the outer pine boughs
    const hangingGiftItems: DualPositionData[] = Array.from({ length: HANGING_GIFT_COUNT }, (_, idx) => {
      const boxW = 0.23 + rand() * 0.09;
      const boxH = 0.23 + rand() * 0.09;
      const boxD = 0.23 + rand() * 0.09;
      const { position: targetPos, angle } = sampleTreeSurfaceAttachment(
        rand,
        0.10,
        0.74,
        boxW * 0.62
      );
      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, angle + (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.1),
        chaosRot: new THREE.Euler(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2),
        scale: new THREE.Vector3(boxW, boxH, boxD),
        color: new THREE.Color(HANGING_GIFT_PALETTE[idx % HANGING_GIFT_PALETTE.length]),
        weight: 0.68 + rand() * 0.2,
        phase: rand() * Math.PI * 2,
      };
    });

    // 2. Glossy Red, Berry-Pink, Sapphire-Blue Baubles nested directly onto outer pine tips
    const baubleItems: DualPositionData[] = Array.from({ length: BAUBLE_COUNT }, (_, idx) => {
      const s = 0.14 + rand() * 0.10;
      const { position: targetPos } = sampleTreeSurfaceAttachment(rand, 0.06, 0.86, s * 0.48);
      // Balanced distribution: ~36% Red, ~28% Pink, ~25% Blue, ~11% Gold
      const paletteRoll = idx % 14;
      const colHex =
        paletteRoll < 5
          ? BAUBLE_PALETTE[paletteRoll % 2]
          : paletteRoll < 9
            ? BAUBLE_PALETTE[2 + (paletteRoll % 2)]
            : paletteRoll < 12
              ? BAUBLE_PALETTE[4 + (paletteRoll % 2)]
              : BAUBLE_PALETTE[6];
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

    // 3. Sculpted Golden Bells nestled directly on the outer pine boughs
    const bellItems: DualPositionData[] = Array.from({ length: BELL_COUNT }, () => {
      const s = 0.38 + rand() * 0.16;
      const sampled = sampleTreeSurfaceAttachment(rand, 0.10, 0.80, s * 0.24);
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
        color: new THREE.Color(rand() > 0.35 ? '#efc76c' : '#dca846'),
        weight: 0.65 + rand() * 0.2,
        phase: rand() * Math.PI * 2,
      };
    });

    // 4. Sculpted Teardrop Finials hung directly on the outer pine surface
    const finialItems: DualPositionData[] = Array.from({ length: FINIAL_COUNT }, () => {
      const s = 0.36 + rand() * 0.18;
      const sampled = sampleTreeSurfaceAttachment(rand, 0.08, 0.84, s * 0.22);
      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.12),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(FINIAL_PALETTE[Math.floor(rand() * FINIAL_PALETTE.length)]),
        weight: 0.82 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
      };
    });

    // 5. Warm-Gold Glowing Fairy Lights draping gently along the pine surface spiral
    const lightItems: DualPositionData[] = Array.from({ length: LIGHT_COUNT }, (_, i) => {
      const strand = i % 2;
      const idxInStrand = Math.floor(i / 2);
      const halfTotal = LIGHT_COUNT / 2;
      const { position: targetPos } = sampleSpiralGarlandPosition(
        idxInStrand,
        halfTotal,
        8.2,
        0.07 + strand * 0.04,
        0.035,
        rand,
        0.89
      );
      // Gentle natural garland swag dipping slightly between bough anchor points
      targetPos.y -= Math.abs(Math.sin(idxInStrand * 0.38)) * 0.095;
      if (strand === 1) {
        targetPos.x = -targetPos.x;
        targetPos.z = -targetPos.z;
      }

      const s = 0.045 + rand() * 0.028;
      const roll = rand();
      const hdrBoost = 2.0 + rand() * 0.65;
      const color = (
        roll > 0.55
          ? new THREE.Color('#ffc65c')
          : roll > 0.20
            ? new THREE.Color('#ffe396')
            : new THREE.Color('#fff4cc')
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
    giftGeo,
    giftMat,
    groundGiftMat,
    ribbonGeo,
    ribbonMat,
    groundRibbonMat,
    hangingStringGeo,
    hangingStringMat,
    baubleGeo,
    baubleMat,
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
    fireworkGeo,
    fireworkMat,
    fireworkDirs,
  } = useMemo(() => {
    const applyInstanceEmissive = (mat: THREE.Material, boost: number) => {
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uInstanceEmissive = { value: boost };
        shader.fragmentShader =
          'uniform float uInstanceEmissive;\n' +
          shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            `
            #include <emissivemap_fragment>
            totalEmissiveRadiance += diffuseColor.rgb * uInstanceEmissive;
            `
          );
      };
    };

    const gGeo = new THREE.BoxGeometry(1, 1, 1);
    const gMat = new THREE.MeshStandardMaterial({
      roughness: 0.24,
      metalness: 0.20,
      envMapIntensity: 1.65,
    });
    applyInstanceEmissive(gMat, 0.24);

    const ggMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.14,
      metalness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 2.35,
    });
    applyInstanceEmissive(ggMat, 0.34);

    const rGeo = new THREE.BoxGeometry(1.04, 1.04, 0.22);
    const rMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffe49e'),
      emissive: new THREE.Color('#ffd068'),
      emissiveIntensity: 0.30,
      roughness: 0.16,
      metalness: 0.92,
      envMapIntensity: 1.8,
    });

    const grMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffeba8'),
      emissive: new THREE.Color('#ffd46e'),
      emissiveIntensity: 0.45,
      roughness: 0.11,
      metalness: 0.95,
      envMapIntensity: 2.45,
    });

    const hsGeo = new THREE.CylinderGeometry(0.007, 0.007, 1.0, 6);
    const hsMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ebd08c'),
      emissive: new THREE.Color('#ffd26a'),
      emissiveIntensity: 0.22,
      roughness: 0.25,
      metalness: 0.85,
      envMapIntensity: 1.35,
    });

    const bGeo = new THREE.SphereGeometry(1, 16, 14);
    const bMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.08,
      metalness: 0.66,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.5,
    });
    applyInstanceEmissive(bMat, 0.30);

    const blGeo = createBellGeometry();
    const blMat = new THREE.MeshStandardMaterial({
      roughness: 0.10,
      metalness: 0.94,
      envMapIntensity: 2.4,
    });
    applyInstanceEmissive(blMat, 0.32);

    const fnGeo = createFinialGeometry();
    const fnMat = new THREE.MeshStandardMaterial({
      roughness: 0.09,
      metalness: 0.92,
      envMapIntensity: 2.25,
    });
    applyInstanceEmissive(fnMat, 0.26);

    const lGeo = new THREE.SphereGeometry(1, 7, 6);
    const lMat = new THREE.MeshBasicMaterial({
      toneMapped: false,
    });

    // Crisp faceted 3D 5-point golden geometric star + edge outline + geometric radial burst rays
    const sGeo = createFacetedStarGeometry(0.62, 0.24, 0.16, 5);
    const sEdgesGeo = new THREE.EdgesGeometry(sGeo, 18);
    const sRaysGeo = createStarburstRaysGeometry();

    const sbGeo = new THREE.PlaneGeometry(3.8, 3.8);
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

    return {
      giftGeo: gGeo,
      giftMat: gMat,
      groundGiftMat: ggMat,
      ribbonGeo: rGeo,
      ribbonMat: rMat,
      groundRibbonMat: grMat,
      hangingStringGeo: hsGeo,
      hangingStringMat: hsMat,
      baubleGeo: bGeo,
      baubleMat: bMat,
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
      fireworkGeo: fwGeo,
      fireworkMat: fwMat,
      fireworkDirs: fwDirs,
    };
  }, []);

  useEffect(() => {
    if (giftMeshRef.current) {
      gifts.forEach((item, i) => giftMeshRef.current!.setColorAt(i, item.color));
      if (giftMeshRef.current.instanceColor) giftMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (hangingGiftMeshRef.current) {
      hangingGifts.forEach((item, i) => hangingGiftMeshRef.current!.setColorAt(i, item.color));
      if (hangingGiftMeshRef.current.instanceColor) {
        hangingGiftMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (baubleMeshRef.current) {
      baubles.forEach((item, i) => baubleMeshRef.current!.setColorAt(i, item.color));
      if (baubleMeshRef.current.instanceColor) baubleMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (bellMeshRef.current) {
      bells.forEach((item, i) => bellMeshRef.current!.setColorAt(i, item.color));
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
      giftGeo.dispose();
      giftMat.dispose();
      groundGiftMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      groundRibbonMat.dispose();
      hangingStringGeo.dispose();
      hangingStringMat.dispose();
      baubleGeo.dispose();
      baubleMat.dispose();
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
      fireworkGeo.dispose();
      fireworkMat.dispose();
    };
  }, [
    giftGeo,
    giftMat,
    groundGiftMat,
    ribbonGeo,
    ribbonMat,
    groundRibbonMat,
    hangingStringGeo,
    hangingStringMat,
    baubleGeo,
    baubleMat,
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
    fireworkGeo,
    fireworkMat,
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

    const giftsStationary = !introSweeping && pHeavy < 0.0005 && textFadeRef.current < 0.001;
    if (giftMeshRef.current && ribbonMeshRef.current && (!giftsStationary || !giftsSettledRef.current)) {
      const clampedHeavy = giftsStationary ? 0 : pHeavy;
      const clampedFade = giftsStationary ? 1 : textFade;
      for (let i = 0; i < gifts.length; i++) {
        const g = gifts[i];
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, -0.04, 0.24)
          : THREE.MathUtils.clamp(clampedHeavy * (0.9 + g.weight * 0.22), 0, 1);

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
        _mat4.compose(_pos, _quat, _scale);
        giftMeshRef.current.setMatrixAt(i, _mat4);

        _ribbonScale.copy(_scale);
        _ribbonMat4.compose(_pos, _quat, _ribbonScale);
        ribbonMeshRef.current.setMatrixAt(i, _ribbonMat4);
      }
      giftMeshRef.current.instanceMatrix.needsUpdate = true;
      ribbonMeshRef.current.instanceMatrix.needsUpdate = true;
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
      }
      baubleMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (
      hangingGiftMeshRef.current &&
      hangingGiftRibbonMeshRef.current &&
      hangingStringMeshRef.current
    ) {
      for (let i = 0; i < hangingGifts.length; i++) {
        const hg = hangingGifts[i];
        const hNorm = THREE.MathUtils.clamp((hg.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : THREE.MathUtils.clamp(pLight * (0.9 + (hg.weight - 0.68) * 0.4), 0, 1);
        _pos.lerpVectors(hg.targetPos, hg.chaosPos, localP);
        _pos.y += Math.sin(t * 1.15 + hg.phase) * 0.18 * localP;

        const sway = Math.sin(t * 1.35 + hg.phase) * 0.06 * (1 - localP);
        _targetQuat.setFromEuler(hg.targetRot);
        _euler.set(
          hg.chaosRot.x + t * 0.28 * localP,
          hg.chaosRot.y + t * 0.35 * localP,
          hg.chaosRot.z + sway
        );
        _chaosQuat.setFromEuler(_euler);
        _quat.slerpQuaternions(_targetQuat, _chaosQuat, localP);

        const fadeScale = (1 - localP * 0.42) * textFade;
        _scale.copy(hg.scale).multiplyScalar(fadeScale);
        _mat4.compose(_pos, _quat, _scale);
        hangingGiftMeshRef.current.setMatrixAt(i, _mat4);

        _ribbonScale.copy(_scale);
        _ribbonMat4.compose(_pos, _quat, _ribbonScale);
        hangingGiftRibbonMeshRef.current.setMatrixAt(i, _ribbonMat4);

        // Thin vertical hanging string extending up into the branch above (fades away in CHAOS)
        const stringH = 0.34 * (1 - localP) * textFade;
        _strPos.set(_pos.x, _pos.y + _scale.y * 0.5 + stringH * 0.5, _pos.z);
        _euler.set(0, 0, sway * 0.5);
        _quat.setFromEuler(_euler);
        _stringScale.set(1, Math.max(0.001, stringH), 1);
        _stringMat4.compose(_strPos, _quat, _stringScale);
        hangingStringMeshRef.current.setMatrixAt(i, _stringMat4);
      }
      hangingGiftMeshRef.current.instanceMatrix.needsUpdate = true;
      hangingGiftRibbonMeshRef.current.instanceMatrix.needsUpdate = true;
      hangingStringMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bellMeshRef.current) {
      for (let i = 0; i < bells.length; i++) {
        const bl = bells[i];
        const hNorm = THREE.MathUtils.clamp((bl.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
        const localP = introSweeping
          ? 1 - THREE.MathUtils.smoothstep(buildSweep, hNorm - 0.04, hNorm + 0.22)
          : THREE.MathUtils.clamp(pLight * 0.95, 0, 1);
        _pos.lerpVectors(bl.targetPos, bl.chaosPos, localP);
        const chime = Math.sin(t * 1.8 + bl.phase) * 0.08 * (1 - localP);
        _euler.set(bl.targetRot.x, bl.targetRot.y + t * 0.35 * localP, bl.targetRot.z + chime);
        _quat.setFromEuler(_euler);
        _scale.copy(bl.scale).multiplyScalar((1 - localP * 0.42) * textFade);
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
        }
      }

      // Radiant star at both tree crown (burst -> crisp star point) and galaxy center (luminous spiral anchor)
      const formedLock = THREE.MathUtils.smoothstep(formedRatio, 0.91, 0.998);
      const chaosAnchorGlow = THREE.MathUtils.smoothstep(pTop, 0.25, 0.95) * 0.92;
      const steadyGlow = Math.max(0.45, Math.max(formedLock, chaosAnchorGlow));
      const pulse = 0.96 + 0.04 * Math.sin(t * 2.6);
      const burstNorm = THREE.MathUtils.clamp(burstFlare * 1.45, 0, 1);

      sunburstMat.uniforms.uTime.value = t;
      sunburstMat.uniforms.uBurst.value = burstNorm;
      sunburstMat.uniforms.uIntensity.value =
        (steadyGlow * 0.56 + burstFlare * 1.45) * pulse * focusMute;
      if (sunburstMeshRef.current) {
        // Long sharp cross-beams during burst -> crisp compact bright star point once settled / centered in galaxy
        sunburstMeshRef.current.scale.setScalar(0.46 + chaosAnchorGlow * 0.14 + burstNorm * 1.75);
      }
      if (starRaysMeshRef.current) {
        starRaysMeshRef.current.scale.setScalar(0.36 + chaosAnchorGlow * 0.16 + burstNorm * 1.95);
        starRaysMeshRef.current.rotation.z = t * 0.18;
      }
      if (starRaysMatRef.current) {
        starRaysMatRef.current.opacity =
          (steadyGlow * 0.28 + burstNorm * 0.96) * focusMute;
      }
      if (topperLightRef.current) {
        topperLightRef.current.intensity = (1.55 * steadyGlow + burstFlare * 1.9) * focusMute;
      }
      if (starMatRef.current) {
        starMatRef.current.emissiveIntensity =
          (0.38 + 1.15 * steadyGlow + burstFlare * 2.2) * focusMute;
      }
      if (starRimMatRef.current) {
        starRimMatRef.current.opacity =
          (0.42 + 0.58 * steadyGlow + burstFlare * 0.4) * focusMute;
      }
      if (starCoreMatRef.current) {
        starCoreMatRef.current.color.setRGB(
          (0.85 + 2.35 * steadyGlow + burstFlare * 1.45) * focusMute,
          (0.72 + 2.05 * steadyGlow + burstFlare * 1.25) * focusMute,
          (0.40 + 1.32 * steadyGlow + burstFlare * 0.88) * focusMute
        );
      }
    }
  });

  return (
    <group>
      <instancedMesh
        ref={giftMeshRef}
        args={[giftGeo, groundGiftMat, GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={ribbonMeshRef}
        args={[ribbonGeo, groundRibbonMat, GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={hangingGiftMeshRef}
        args={[giftGeo, giftMat, HANGING_GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={hangingGiftRibbonMeshRef}
        args={[ribbonGeo, ribbonMat, HANGING_GIFT_COUNT]}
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

      {/* Crisp Faceted 5-Point Geometric Star + Radiating Light Rays (bursts on form -> contracts to bright star point) */}
      <group ref={topperGroupRef} position={[0, TREE_BASE_Y + TREE_HEIGHT + 0.36, 0]} renderOrder={4}>
        <pointLight ref={topperLightRef} intensity={1.45} distance={7.2} decay={2} color="#ffd98a" />
        <mesh geometry={starGeo} renderOrder={4}>
          <meshStandardMaterial
            ref={starMatRef}
            color="#fff2c4"
            emissive="#ffd46b"
            emissiveIntensity={0.35}
            toneMapped={false}
            metalness={0.86}
            roughness={0.12}
          />
        </mesh>
        <lineSegments geometry={starEdgesGeo} renderOrder={4}>
          <lineBasicMaterial
            ref={starRimMatRef}
            color="#fff6d6"
            transparent
            opacity={0.9}
            toneMapped={false}
          />
        </lineSegments>
        {/* Pinpoint Bright Star Center */}
        <mesh renderOrder={4}>
          <octahedronGeometry args={[0.095, 0]} />
          <meshBasicMaterial ref={starCoreMatRef} color={[0.65, 0.55, 0.30]} toneMapped={false} />
        </mesh>
        {/* 3D Geometric Radiating Starburst Rays */}
        <mesh ref={starRaysMeshRef} geometry={starRaysGeo} renderOrder={4}>
          <meshBasicMaterial
            ref={starRaysMatRef}
            vertexColors
            transparent
            opacity={0.34}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        {/* Crisp Radiating Diffraction Spike Core (contracts to tight bright star point once settled) */}
        <mesh ref={sunburstMeshRef} geometry={sunburstGeo} material={sunburstMat} renderOrder={4} />
        {/* Celebration Mini Fireworks on Convergence Completion */}
        <points ref={fireworkPointsRef} geometry={fireworkGeo} material={fireworkMat} frustumCulled={false} renderOrder={4} />
      </group>

      {/* Imperial Emerald & Burnished Gold Pedestal Base */}
      <group position={[0, TREE_BASE_Y - 0.55, 0]}>
        <mesh position={[0, 0.34, 0]}>
          <cylinderGeometry args={[1.55, 1.75, 0.16, 36]} />
          <meshStandardMaterial color="#d4af37" metalness={0.94} roughness={0.16} envMapIntensity={1.7} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[1.72, 2.08, 0.54, 36]} />
          <meshStandardMaterial
            color="#04291d"
            roughness={0.22}
            metalness={0.28}
            envMapIntensity={1.2}
          />
        </mesh>
        <mesh position={[0, -0.32, 0]}>
          <cylinderGeometry args={[2.12, 2.28, 0.18, 36]} />
          <meshStandardMaterial color="#b88e28" metalness={0.92} roughness={0.22} envMapIntensity={1.6} />
        </mesh>
        <mesh position={[0, 1.4, 0]}>
          <cylinderGeometry args={[0.26, 0.44, 2.4, 16]} />
          <meshStandardMaterial color="#2a1a10" roughness={0.85} metalness={0.05} />
        </mesh>
      </group>
    </group>
  );
});
