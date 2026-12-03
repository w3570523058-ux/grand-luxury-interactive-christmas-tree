import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { GestureState, TreeMode } from '../../types/tree';
import type { IntroControllerState } from './LuxuryScene';
import { PineNeedleLayer } from './PineNeedleLayer';
import {
  MERRY_TEXT_BASE_HEIGHT,
  MERRY_TEXT_BASE_WIDTH,
  TREE_BASE_Y,
  TREE_CENTER_Y,
  TREE_HEIGHT,
  TREE_MAX_RADIUS,
  getTreeConeRadiusAtHeight,
  mulberry32,
  sampleMerryChristmasPositions,
  sampleSpiralGalaxyPosition,
  sampleSpiralGarlandPosition,
} from '../../utils/treeMath';

interface FoliageSystemProps {
  mode: TreeMode;
  gestureRef: React.MutableRefObject<GestureState>;
  textActive: boolean;
  hasFocusedPhoto?: boolean;
  introCtrlRef?: React.MutableRefObject<IntroControllerState>;
  particleCount?: number;
}

/**
 * Shared vertex shader for both the Deep-Green Solid Pine Base (NormalBlending)
 * and the Surface Gold Light Sparks (AdditiveBlending).
 */
const COMMON_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aChaosPos;
  attribute vec3 aTextPos;
  attribute float aSize;
  attribute float aPhase;
  attribute float aColorMix;
  attribute float aWeight;
  attribute float aBlueBand;
  attribute float aRibbon;

  uniform float uProgress;
  uniform float uTextMix;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uAttractorActive;
  uniform float uFocusDim;
  uniform float uPointSizeMult;
  uniform float uMaxPointPx;
  uniform float uIntroActive;
  uniform float uIntroGalaxy;
  uniform float uBuildSweep;
  uniform vec3 uAttractorPos;
  uniform vec3 uAttractorVel;
  uniform vec3 uTextOrigin;
  uniform vec3 uTextRight;
  uniform vec3 uTextUp;
  uniform vec3 uTextForward;
  uniform float uTextScale;

  varying vec3 vBaseCol;
  varying vec3 vCoreBoostCol;
  varying float vBaseDensity;
  varying float vCoreDensity;
  varying float vGlintWeight;
  varying float vInnerGlowWeight;
  varying float vText;
  varying float vRibbon;

  void main() {
    float hNorm = clamp((position.y - ${TREE_BASE_Y.toFixed(2)}) / ${TREE_HEIGHT.toFixed(2)}, 0.0, 0.99);
    float delay = (1.0 - aWeight) * 0.22;
    float baseLocalP = clamp((uProgress - delay * 0.42) / (1.0 - delay * 0.42), 0.0, 1.0);
    float jitterH = (aWeight - 0.7) * 0.09;
    float sweepArrive = smoothstep(hNorm + jitterH - 0.03, hNorm + jitterH + 0.23, uBuildSweep);
    float sweepLocalP = 1.0 - sweepArrive;
    float localP = mix(baseLocalP, max(baseLocalP * 0.12, sweepLocalP), uIntroActive);
    float smoothP = localP * localP * (3.0 - 2.0 * localP);

    vec3 morphed = position;
    if (smoothP > 0.001) {
      vec3 chaosCenter = vec3(0.0, ${(TREE_CENTER_Y + 0.2).toFixed(2)}, 0.0);
      vec3 galRel = aChaosPos - chaosCenter;
      vec3 galAxis = vec3(0.1332, 0.8816, 0.4529);
      float galAng = uTime * 0.24 * smoothP;
      float gc = cos(galAng);
      float gs = sin(galAng);
      vec3 chaosPosRot = chaosCenter + (
        galRel * gc +
        cross(galAxis, galRel) * gs +
        galAxis * dot(galAxis, galRel) * (1.0 - gc)
      );
      morphed = mix(position, chaosPosRot, smoothP);
      morphed.x += sin(uTime * 0.8 + aPhase + aChaosPos.z * 0.3) * 0.12 * smoothP;
      morphed.y += cos(uTime * 0.7 + aPhase) * 0.04 * smoothP;
      morphed.z += cos(uTime * 0.75 + aPhase + aChaosPos.x * 0.3) * 0.12 * smoothP;
    }

    float textSmooth = uTextMix * uTextMix * (3.0 - 2.0 * uTextMix);

    // Spiral vortex arc during CHAOS <-> FORMED convergence
    float arc = sin(smoothP * 3.14159265) * (1.0 - textSmooth * 0.92);
    if (arc > 0.001) {
      float swirlAngle = arc * (2.5 + aWeight * 1.7) * (position.y * 0.08 + 0.7);
      float s = sin(swirlAngle);
      float c = cos(swirlAngle);
      vec2 rotatedXZ = vec2(
        morphed.x * c - morphed.z * s,
        morphed.x * s + morphed.z * c
      );
      morphed.x = rotatedXZ.x;
      morphed.z = rotatedXZ.y;
    }

    if (smoothP < 0.999) {
      float formedAmt = 1.0 - smoothP;
      morphed.x += sin(uTime * 1.4 + aPhase + position.y * 0.5) * 0.032 * formedAmt;
      morphed.z += cos(uTime * 1.2 + aPhase) * 0.032 * formedAmt;
    }

    // Victory (V) -> Morph into viewport-fitted "MERRY CHRISTMAS"
    float isHalo = step(0.5, abs(aTextPos.z));
    if (textSmooth > 0.001) {
      vec3 textTarget =
        uTextOrigin +
        (uTextRight * aTextPos.x + uTextUp * aTextPos.y + uTextForward * aTextPos.z) * uTextScale;
      float shimmerY = sin(uTime * 2.4 + aTextPos.x * 0.55) * 0.045 * (1.0 - isHalo);
      textTarget += uTextUp * (shimmerY * uTextScale);
      morphed = mix(morphed, textTarget, textSmooth);
    }

    // Index-finger (POINT) magnetic attraction & trailing swirl stream
    float attractStrength = 0.0;
    if (uAttractorActive > 0.005) {
      vec3 toFinger = uAttractorPos - morphed;
      float dist = length(toFinger);
      float pull = smoothstep(7.2, 0.25, dist) * uAttractorActive;
      attractStrength = pull;

      if (pull > 0.001) {
        float swirl = uTime * 3.8 + aPhase;
        vec3 orbit = vec3(
          cos(swirl) * 0.42,
          sin(swirl * 1.2) * 0.32,
          sin(swirl) * 0.42
        ) * (1.0 - pull * 0.45);
        vec3 streamLag = -uAttractorVel * (0.45 + aWeight * 0.85) * pull;
        morphed = mix(morphed, uAttractorPos + orbit + streamLag, pull * 0.86);
      }
    }

    // Smooth flowing motion along the golden spiral ribbon wrapping around tree body
    if (aRibbon > 0.5 && smoothP < 0.999) {
      float flowAngle = -uTime * 0.24;
      float cfa = cos(flowAngle);
      float sfa = sin(flowAngle);
      vec2 rotXZ = vec2(morphed.x * cfa - morphed.z * sfa, morphed.x * sfa + morphed.z * cfa);
      float w = (1.0 - smoothP) * aRibbon;
      morphed.x = mix(morphed.x, rotXZ.x, w);
      morphed.z = mix(morphed.z, rotXZ.y, w);
      morphed.y += sin(uTime * 1.5 + morphed.y * 0.9) * 0.025 * w;
    }

    vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Precompute palette & density per-vertex to eliminate heavy fragment ALU across 24,000 particles
    float twinkleSpeed = mix(1.8, 4.6, aColorMix);
    float twinkle = 0.55 + 0.45 * sin(uTime * twinkleSpeed + aPhase * 5.3);

    vec3 warmAmber = vec3(0.94, 0.77, 0.48);
    vec3 champagneGold = vec3(1.06, 0.94, 0.72);
    vec3 ivoryStar = vec3(1.18, 1.10, 0.94);
    vec3 blueGalaxyCore = vec3(0.24, 0.56, 0.94);
    vec3 blueGalaxyGlow = vec3(0.46, 0.76, 1.12);

    vec3 sparkBase = mix(warmAmber, champagneGold, smoothstep(0.0, 0.65, aColorMix));
    float ivoryW = smoothstep(0.66, 1.0, aColorMix);
    vec3 sparkEdge = mix(sparkBase, ivoryStar, ivoryW * 0.50);
    vec3 sparkCore = mix(sparkBase, ivoryStar, ivoryW);

    float ribbonPulse = 0.72 + 0.28 * sin(uTime * 2.4 - hNorm * 24.0 + aColorMix * 3.14);
    sparkEdge = mix(sparkEdge, ivoryStar, aRibbon * 0.48 * ribbonPulse);
    sparkCore = mix(sparkCore, ivoryStar, aRibbon * ribbonPulse);

    float isTinyAccent = step(0.97, aColorMix) * (1.0 - aRibbon);
    vec3 jewelTint = mix(vec3(0.82, 0.34, 0.42), vec3(0.98, 0.90, 0.68), step(0.985, aColorMix));
    sparkEdge = mix(sparkEdge, jewelTint, isTinyAccent * 0.35);
    sparkCore = mix(sparkCore, jewelTint, isTinyAccent * 0.35);

    float heightWarmth = mix(0.84, 1.12, smoothstep(0.0, 0.58, hNorm));
    sparkEdge *= heightWarmth;
    sparkCore *= heightWarmth;

    float chaosMix = clamp(smoothP * 0.92 + arc * 0.42, 0.0, 1.0);
    vec3 blueEdge = mix(blueGalaxyCore, blueGalaxyGlow, twinkle * 0.3);
    vec3 blueCore = mix(blueGalaxyCore, blueGalaxyGlow, 0.7 + twinkle * 0.3);
    vec3 chaosEdge = mix(sparkEdge, blueEdge, aBlueBand * 0.92);
    vec3 chaosCore = mix(sparkCore, blueCore, aBlueBand * 0.92);

    if (uIntroGalaxy > 0.001) {
      vec3 introEdge = mix(champagneGold, ivoryStar, twinkle * 0.35);
      vec3 introCore = mix(champagneGold, ivoryStar, 0.65 + twinkle * 0.35);
      chaosEdge = mix(chaosEdge, mix(introEdge, blueEdge, aBlueBand * 0.25), uIntroGalaxy);
      chaosCore = mix(chaosCore, mix(introCore, blueCore, aBlueBand * 0.25), uIntroGalaxy);
    }

    vec3 baseCol = mix(sparkEdge, chaosEdge, chaosMix);
    vec3 coreCol = mix(sparkCore, chaosCore, chaosMix);

    if (textSmooth > 0.001) {
      float textWave = 0.5 + 0.5 * sin(uTime * 2.8 + aTextPos.x * 0.7 - aTextPos.y * 0.8);
      vec3 textHaloCol = vec3(0.18, 0.38, 0.68);
      vec3 letterEdge = mix(vec3(0.78, 0.58, 0.22), ivoryStar, textWave * 0.65);
      vec3 letterCore = mix(vec3(0.78, 0.58, 0.22), ivoryStar, textWave * 0.65 + 0.35);
      baseCol = mix(baseCol, mix(letterEdge, textHaloCol, isHalo), textSmooth);
      coreCol = mix(coreCol, mix(letterCore, textHaloCol, isHalo), textSmooth);
    }

    if (attractStrength > 0.001) {
      baseCol = mix(baseCol, vec3(0.55, 0.88, 1.05), attractStrength * 0.72);
      coreCol = mix(coreCol, vec3(0.55, 0.88, 1.05), attractStrength * 0.72);
    }

    float bodyBase = 0.26 * (0.76 + 0.24 * twinkle);
    float bodyCoreAdd = 0.34 * (0.76 + 0.24 * twinkle);
    float ribBase = 0.54 * (0.82 + 0.18 * ribbonPulse);
    float ribCoreAdd = 0.36 * (0.82 + 0.18 * ribbonPulse);
    float formedBase = mix(bodyBase, ribBase, aRibbon);
    float formedCoreAdd = mix(bodyCoreAdd, ribCoreAdd, aRibbon);

    float chaosBase = mix(mix(0.54, 0.78, aBlueBand), 0.84, uIntroGalaxy);
    float chaosCoreAdd = mix(0.0, 0.12, uIntroGalaxy);

    float dBase = mix(formedBase, chaosBase, chaosMix);
    float dCoreAdd = mix(formedCoreAdd, chaosCoreAdd, chaosMix);

    float textDensity = mix(0.32, 0.09, isHalo);
    dBase = mix(dBase, textDensity, textSmooth);
    dCoreAdd = mix(dCoreAdd, 0.0, textSmooth);
    dBase = mix(dBase, 0.9, attractStrength);
    dCoreAdd = mix(dCoreAdd, 0.0, attractStrength);

    vBaseCol = baseCol;
    vCoreBoostCol = coreCol - baseCol;
    vBaseDensity = dBase * uFocusDim;
    vCoreDensity = dCoreAdd * uFocusDim;
    vGlintWeight = twinkle * (1.0 - textSmooth * 0.88) * mix(0.32, 0.55, aRibbon);
    vInnerGlowWeight = 0.16 * (1.0 - smoothP * 0.7);
    vText = textSmooth;
    vRibbon = aRibbon;

    float normalSize = aSize * uPointSizeMult * (0.94 + 0.34 * smoothP + 0.16 * aBlueBand * smoothP + 0.10 * arc + 0.28 * attractStrength);
    float textSize = mix(0.46, 0.32, isHalo) * clamp(uTextScale, 0.68, 1.06);
    float sizeScale = mix(normalSize, textSize, textSmooth) * (0.90 + 0.12 * twinkle);
    gl_PointSize = clamp(sizeScale * uPixelRatio * (84.0 / max(1.0, -mvPosition.z)), 1.5, uMaxPointPx);
  }
`;

/**
 * Layer 2: 24,000 Surface Golden Shimmer & Spiral Light Ribbon particles (#ffc774 / #ffdf9e / #fff0c6)
 * with ultra-fast algebraic fragment shading (zero exp/pow/sin per fragment).
 */
const SPARK_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vBaseCol;
  varying vec3 vCoreBoostCol;
  varying float vBaseDensity;
  varying float vCoreDensity;
  varying float vGlintWeight;
  varying float vInnerGlowWeight;
  varying float vText;
  varying float vRibbon;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float distSq = dot(uv, uv);
    if (distSq > 0.25) discard;

    float dist = sqrt(distSq);
    float softDisc = smoothstep(0.5, 0.06, dist);
    float core = smoothstep(0.20, 0.0, dist);
    float invD = 1.0 - dist * 2.0;
    float innerGlow = invD * invD;

    vec2 auv = abs(uv);
    float gx = max(0.0, 1.0 - auv.x * 12.0) * max(0.0, 1.0 - auv.y * 4.5);
    float gy = max(0.0, 1.0 - auv.y * 12.0) * max(0.0, 1.0 - auv.x * 4.5);
    float crossGlint = gx * gx + gy * gy;

    vec3 champagneGold = vec3(1.06, 0.94, 0.72);
    vec3 finalColor = vBaseCol + vCoreBoostCol * core;
    finalColor += champagneGold * (innerGlow * vInnerGlowWeight + (core * 0.46 + crossGlint * 0.34) * vGlintWeight);

    float densityScale = vBaseDensity + vCoreDensity * core;
    float textDisc = smoothstep(0.44, 0.06, dist);
    float discMask = mix(softDisc, textDisc, vText);
    float alpha = discMask * densityScale * (0.82 + 0.18 * core);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const STREAM_COUNT = 180;
const _ndcVec = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _planePoint = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _planeNormal = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _targetAttractor = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _prevAttractor = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _attractorVel = new THREE.Vector3();
const _textOrigin = new THREE.Vector3(0, TREE_CENTER_Y + 0.2, 4.5);

function FingerStreamParticles({
  activeRef,
  posRef,
  velRef,
}: {
  activeRef: React.MutableRefObject<number>;
  posRef: React.MutableRefObject<THREE.Vector3>;
  velRef: React.MutableRefObject<THREE.Vector3>;
}) {
  const cursorRef = useRef(0);

  const { geometry, material, velocities, ages } = useMemo(() => {
    const pos = new Float32Array(STREAM_COUNT * 3);
    const col = new Float32Array(STREAM_COUNT * 3);
    const vel = new Float32Array(STREAM_COUNT * 3);
    const age = new Float32Array(STREAM_COUNT);

    for (let i = 0; i < STREAM_COUNT; i++) {
      age[i] = 99;
      pos[i * 3 + 1] = -999;
      const isCyan = i % 4 === 0;
      col[i * 3] = isCyan ? 0.55 : 1.05;
      col[i * 3 + 1] = isCyan ? 0.92 : 0.84;
      col[i * 3 + 2] = isCyan ? 1.18 : 0.42;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    return { geometry: geo, material: mat, velocities: vel, ages: age };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  const pointsRef = useRef<THREE.Points>(null);

  useFrame((_, delta) => {
    const active = activeRef.current;
    if (active <= 0.01 && material.opacity <= 0.01) {
      if (pointsRef.current) pointsRef.current.visible = false;
      return;
    }
    if (pointsRef.current) pointsRef.current.visible = true;

    const dt = Math.min(delta, 0.05);
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;

    if (active > 0.15) {
      const spawnCount = Math.ceil(active * 6);
      const origin = posRef.current;
      const vel = velRef.current;

      for (let s = 0; s < spawnCount; s++) {
        const idx = cursorRef.current % STREAM_COUNT;
        cursorRef.current += 1;
        ages[idx] = 0;

        posAttr.setXYZ(
          idx,
          origin.x + (Math.random() - 0.5) * 0.35,
          origin.y + (Math.random() - 0.5) * 0.35,
          origin.z + (Math.random() - 0.5) * 0.35
        );
        velocities[idx * 3] = vel.x * 0.25 + (Math.random() - 0.5) * 1.4;
        velocities[idx * 3 + 1] = vel.y * 0.25 + (Math.random() - 0.5) * 1.4 + 0.35;
        velocities[idx * 3 + 2] = vel.z * 0.25 + (Math.random() - 0.5) * 1.4;
      }
    }

    for (let i = 0; i < STREAM_COUNT; i++) {
      ages[i] += dt;
      if (ages[i] > 1.35) {
        posAttr.setY(i, -999);
        continue;
      }
      const x = posAttr.getX(i) + velocities[i * 3] * dt;
      const y = posAttr.getY(i) + velocities[i * 3 + 1] * dt;
      const z = posAttr.getZ(i) + velocities[i * 3 + 2] * dt;
      velocities[i * 3] *= 0.96;
      velocities[i * 3 + 1] *= 0.96;
      velocities[i * 3 + 2] *= 0.96;
      posAttr.setXYZ(i, x, y, z);
    }

    posAttr.needsUpdate = true;
    material.opacity = Math.max(0.0, Math.min(0.88, active));
  });

  return <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />;
}

export const FoliageSystem = memo(function FoliageSystem({
  mode,
  gestureRef,
  textActive,
  hasFocusedPhoto = false,
  introCtrlRef,
  particleCount = 24000,
}: FoliageSystemProps) {
  const { gl, camera, size } = useThree();
  const progressRef = useRef(mode === 'CHAOS' ? 1 : 0);
  const textMixRef = useRef(0);
  const focusDimRef = useRef(1);
  const attractorActiveRef = useRef(0);
  const attractorPosRef = useRef(new THREE.Vector3(0, TREE_CENTER_Y, 2.2));
  const attractorVelRef = useRef(new THREE.Vector3());

  const { sparkGeo, sparkMat } = useMemo(() => {
    const rand = mulberry32(7772026);
    const fullTextPositions = sampleMerryChristmasPositions(particleCount, 20261224);
    const pixelRatio = Math.min(gl.getPixelRatio(), 1.5);

    // All 24,000 particles render strictly as surface golden glints & spiral light ribbons
    // wrapping the solid geometric pine needle tree in FORMED mode (and full galaxy/text in CHAOS/VICTORY).
    const sTarget = new Float32Array(particleCount * 3);
    const sChaos = new Float32Array(particleCount * 3);
    const sSizes = new Float32Array(particleCount);
    const sPhases = new Float32Array(particleCount);
    const sColorMix = new Float32Array(particleCount);
    const sWeights = new Float32Array(particleCount);
    const sBlueBand = new Float32Array(particleCount);
    const sRibbon = new Float32Array(particleCount);

    const ribbonCount = Math.floor(particleCount * 0.38);
    for (let i = 0; i < particleCount; i++) {
      let tPos: THREE.Vector3;
      let sizeVal: number;
      let isRibbon = 0.0;

      if (i < ribbonCount) {
        // Dense shimmering 8-turn golden stardust ribbon hugging the continuous glowing light cord
        const sampled = sampleSpiralGarlandPosition(
          i,
          ribbonCount,
          8.0,
          0.14,
          0.14,
          rand,
          0.93
        );
        tPos = sampled.position;
        sizeVal = rand() < 0.72 ? 0.24 + rand() * 0.18 : 0.48 + rand() * 0.30;
        isRibbon = 1.0;
      } else {
        // Fine golden stardust shimmer sprinkled across all outer pine bough tips
        const rawU = rand();
        const h = (1 - Math.sqrt(1 - rawU * 0.985)) * 0.988;
        const y = TREE_BASE_Y + h * TREE_HEIGHT;
        const coneR = getTreeConeRadiusAtHeight(h);
        const angle = rand() * Math.PI * 2;
        const radius = Math.max(0.08, coneR * (0.96 + rand() * 0.08) + 0.04);
        tPos = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

        const tier = rand();
        if (tier < 0.64) {
          sizeVal = 0.14 + rand() * 0.12;
        } else if (tier < 0.90) {
          sizeVal = 0.28 + rand() * 0.18;
        } else {
          sizeVal = 0.50 + rand() * 0.28;
        }
      }

      const isBlueArm = i % 5 === 0;
      const cPos = sampleSpiralGalaxyPosition(rand, isBlueArm);

      const i3 = i * 3;
      sTarget[i3] = tPos.x;
      sTarget[i3 + 1] = tPos.y;
      sTarget[i3 + 2] = tPos.z;

      sChaos[i3] = cPos.x;
      sChaos[i3 + 1] = cPos.y;
      sChaos[i3 + 2] = cPos.z;

      sColorMix[i] = rand();
      sSizes[i] = sizeVal;
      sPhases[i] = rand() * Math.PI * 2;
      sWeights[i] = 0.42 + rand() * 0.58;
      sBlueBand[i] = isBlueArm ? 1.0 : 0.0;
      sRibbon[i] = isRibbon;
    }

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sTarget, 3));
    sg.setAttribute('aChaosPos', new THREE.BufferAttribute(sChaos, 3));
    sg.setAttribute('aTextPos', new THREE.BufferAttribute(fullTextPositions, 3));
    sg.setAttribute('aSize', new THREE.BufferAttribute(sSizes, 1));
    sg.setAttribute('aPhase', new THREE.BufferAttribute(sPhases, 1));
    sg.setAttribute('aColorMix', new THREE.BufferAttribute(sColorMix, 1));
    sg.setAttribute('aWeight', new THREE.BufferAttribute(sWeights, 1));
    sg.setAttribute('aBlueBand', new THREE.BufferAttribute(sBlueBand, 1));
    sg.setAttribute('aRibbon', new THREE.BufferAttribute(sRibbon, 1));

    const sm = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: progressRef.current },
        uTextMix: { value: 0 },
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uAttractorActive: { value: 0 },
        uFocusDim: { value: 1 },
        uIntroGalaxy: { value: 0 },
        uIntroActive: { value: 0 },
        uBuildSweep: { value: 1.32 },
        uPointSizeMult: { value: 0.86 },
        uMaxPointPx: { value: 10.5 },
        uAttractorPos: { value: new THREE.Vector3(0, TREE_CENTER_Y, 2.2) },
        uAttractorVel: { value: new THREE.Vector3() },
        uTextOrigin: { value: new THREE.Vector3(0, TREE_CENTER_Y + 0.2, 4.5) },
        uTextRight: { value: new THREE.Vector3(1, 0, 0) },
        uTextUp: { value: new THREE.Vector3(0, 1, 0) },
        uTextForward: { value: new THREE.Vector3(0, 0, -1) },
        uTextScale: { value: 1.0 },
      },
      vertexShader: COMMON_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { sparkGeo: sg, sparkMat: sm };
  }, [particleCount, gl]);

  useEffect(() => {
    return () => {
      sparkGeo.dispose();
      sparkMat.dispose();
    };
  }, [sparkGeo, sparkMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const gState = gestureRef.current;
    const goal = mode === 'CHAOS' ? 1 : 0;
    const introCtrl = introCtrlRef?.current;
    const introGalaxyVal = introCtrl?.active ? introCtrl.cosmosMix : 0;
    if (introCtrl?.active) {
      progressRef.current = introCtrl.progress;
    } else {
      progressRef.current = THREE.MathUtils.damp(progressRef.current, goal, 1.9, dt);
    }
    textMixRef.current = THREE.MathUtils.damp(
      textMixRef.current,
      textActive ? 1 : 0,
      textActive ? 4.0 : 2.6,
      dt
    );
    focusDimRef.current = THREE.MathUtils.damp(
      focusDimRef.current,
      hasFocusedPhoto ? 0.34 : 1.0,
      7.0,
      dt
    );

    const isPointing =
      gState.enabled && gState.handDetected && gState.gesture === 'POINT';
    attractorActiveRef.current = THREE.MathUtils.damp(
      attractorActiveRef.current,
      isPointing ? 1 : 0,
      5.5,
      dt
    );

    if (isPointing) {
      _ndcVec.set(gState.pointerX, gState.pointerY, 0.5).unproject(camera);
      _rayDir.copy(_ndcVec).sub(camera.position).normalize();
      camera.getWorldDirection(_camForward);
      _planeNormal.copy(_camForward).negate();
      _planePoint.set(0, TREE_CENTER_Y, 0).addScaledVector(_camForward, -2.2);

      const denom = _rayDir.dot(_planeNormal);
      if (Math.abs(denom) > 0.001) {
        const hitDist = _planePoint.clone().sub(camera.position).dot(_planeNormal) / denom;
        if (hitDist > 1) {
          _targetAttractor.copy(camera.position).addScaledVector(_rayDir, hitDist);
          _prevAttractor.copy(attractorPosRef.current);
          attractorPosRef.current.lerp(_targetAttractor, 1 - Math.exp(-12 * dt));
          _attractorVel.copy(attractorPosRef.current).sub(_prevAttractor).divideScalar(Math.max(0.008, dt));
          _attractorVel.clampLength(0, 12);
          attractorVelRef.current.lerp(_attractorVel, 0.35);
        }
      }
    } else if (attractorVelRef.current.lengthSq() > 0.0001) {
      attractorVelRef.current.multiplyScalar(0.88);
    }

    let textScaleRef = 1.0;
    if (textMixRef.current > 0.002) {
      _camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      _textOrigin.set(0, TREE_CENTER_Y + 0.15, 0).addScaledVector(_camForward, -4.4);

      const textDist = Math.max(5.5, camera.position.distanceTo(_textOrigin));
      const fovRad = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov || 45);
      const visibleHeight = 2 * textDist * Math.tan(fovRad / 2);
      const aspect = size.width / Math.max(1, size.height);
      const visibleWidth = visibleHeight * aspect;
      textScaleRef = Math.min(
        (visibleWidth * 0.84) / MERRY_TEXT_BASE_WIDTH,
        (visibleHeight * 0.58) / MERRY_TEXT_BASE_HEIGHT,
        1.05
      );

      sparkMat.uniforms.uTextOrigin.value.copy(_textOrigin);
      sparkMat.uniforms.uTextRight.value.copy(_camRight);
      sparkMat.uniforms.uTextUp.value.copy(_camUp);
      sparkMat.uniforms.uTextForward.value.copy(_camForward);
      sparkMat.uniforms.uTextScale.value = textScaleRef;
    }

    sparkMat.uniforms.uProgress.value = progressRef.current;
    sparkMat.uniforms.uTextMix.value = textMixRef.current;
    sparkMat.uniforms.uTime.value = state.clock.elapsedTime;
    sparkMat.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 1.5);
    sparkMat.uniforms.uFocusDim.value = focusDimRef.current;
    sparkMat.uniforms.uIntroGalaxy.value = introGalaxyVal;
    sparkMat.uniforms.uIntroActive.value = introCtrl?.active ? 1 : 0;
    sparkMat.uniforms.uBuildSweep.value = introCtrl?.active ? introCtrl.buildSweep : 1.32;
    sparkMat.uniforms.uAttractorActive.value = attractorActiveRef.current;
    sparkMat.uniforms.uAttractorPos.value.copy(attractorPosRef.current);
    sparkMat.uniforms.uAttractorVel.value.copy(attractorVelRef.current);
  });

  return (
    <group>
      {/* Layer 1: Solid Geometric Spruce Needle Tree Body (golden-angle spiral branches) */}
      <PineNeedleLayer
        mode={mode}
        textActive={textActive}
        hasFocusedPhoto={hasFocusedPhoto}
        introCtrlRef={introCtrlRef}
      />
      {/* Layer 2: 24,000 Surface Golden Shimmer & Spiral Light Ribbon Particles */}
      <points geometry={sparkGeo} material={sparkMat} frustumCulled={false} renderOrder={3} />
      <FingerStreamParticles
        activeRef={attractorActiveRef}
        posRef={attractorPosRef}
        velRef={attractorVelRef}
      />
    </group>
  );
});
