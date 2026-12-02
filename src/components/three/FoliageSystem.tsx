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
  uniform float uBuildSweep;
  uniform vec3 uAttractorPos;
  uniform vec3 uAttractorVel;
  uniform vec3 uTextOrigin;
  uniform vec3 uTextRight;
  uniform vec3 uTextUp;
  uniform vec3 uTextForward;
  uniform float uTextScale;

  varying float vColorMix;
  varying float vTwinkle;
  varying float vChaos;
  varying float vArc;
  varying float vText;
  varying float vTextHalo;
  varying float vAttract;
  varying float vRadialRatio;
  varying float vHeightNorm;
  varying float vBlueBand;
  varying float vFocusDim;
  varying float vTextWave;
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

    vec3 chaosCenter = vec3(0.0, ${(TREE_CENTER_Y + 0.2).toFixed(2)}, 0.0);
    vec3 galRel = aChaosPos - chaosCenter;
    vec3 galAxis = normalize(vec3(0.1332, 0.8816, 0.4529));
    float galAng = uTime * 0.24 * smoothP;
    float gc = cos(galAng);
    float gs = sin(galAng);
    vec3 chaosPosRot = chaosCenter + (
      galRel * gc +
      cross(galAxis, galRel) * gs +
      galAxis * dot(galAxis, galRel) * (1.0 - gc)
    );
    vec3 morphed = mix(position, chaosPosRot, smoothP);

    float textSmooth = uTextMix * uTextMix * (3.0 - 2.0 * uTextMix);

    // Spiral vortex arc during CHAOS <-> FORMED convergence
    float arc = sin(smoothP * 3.14159265) * (1.0 - textSmooth * 0.92);
    float swirlAngle = arc * (2.5 + aWeight * 1.7) * (position.y * 0.08 + 0.7);
    float s = sin(swirlAngle);
    float c = cos(swirlAngle);
    vec2 rotatedXZ = vec2(
      morphed.x * c - morphed.z * s,
      morphed.x * s + morphed.z * c
    );
    morphed.x = rotatedXZ.x;
    morphed.z = rotatedXZ.y;

    float breath = sin(uTime * 1.4 + aPhase + position.y * 0.5) * 0.032 * (1.0 - smoothP);
    float galaxyFlowX = sin(uTime * 0.8 + aPhase + aChaosPos.z * 0.3) * 0.12 * smoothP;
    float galaxyFlowY = cos(uTime * 0.7 + aPhase) * 0.04 * smoothP;
    float galaxyFlowZ = cos(uTime * 0.75 + aPhase + aChaosPos.x * 0.3) * 0.12 * smoothP;
    morphed.x += breath + galaxyFlowX;
    morphed.y += galaxyFlowY;
    morphed.z += cos(uTime * 1.2 + aPhase) * 0.032 * (1.0 - smoothP) + galaxyFlowZ;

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
    if (aRibbon > 0.5) {
      float flowAngle = -uTime * 0.24;
      float cfa = cos(flowAngle);
      float sfa = sin(flowAngle);
      vec2 rotXZ = vec2(morphed.x * cfa - morphed.z * sfa, morphed.x * sfa + morphed.z * cfa);
      morphed.x = mix(morphed.x, rotXZ.x, (1.0 - smoothP) * aRibbon);
      morphed.z = mix(morphed.z, rotXZ.y, (1.0 - smoothP) * aRibbon);
      morphed.y += sin(uTime * 1.5 + morphed.y * 0.9) * 0.025 * (1.0 - smoothP) * aRibbon;
    }

    vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float expectedR = max(0.24, ${TREE_MAX_RADIUS.toFixed(2)} * pow(1.0 - hNorm, 0.92));
    float radialRatio = clamp(length(position.xz) / expectedR, 0.0, 1.25);
    vRadialRatio = radialRatio;
    vHeightNorm = hNorm;

    // Varied organic twinkling speeds across stars rather than uniform pulse
    float twinkleSpeed = mix(1.8, 4.6, aColorMix);
    float twinkle = 0.55 + 0.45 * sin(uTime * twinkleSpeed + aPhase * 5.3);
    vColorMix = aColorMix;
    vTwinkle = twinkle;
    vChaos = smoothP;
    vArc = arc;
    vText = textSmooth;
    vTextHalo = isHalo;
    vAttract = attractStrength;
    vBlueBand = aBlueBand;
    vFocusDim = uFocusDim;
    vTextWave = 0.5 + 0.5 * sin(uTime * 2.8 + aTextPos.x * 0.7 - aTextPos.y * 0.8);
    vRibbon = aRibbon;

    float normalSize = aSize * uPointSizeMult * (0.94 + 0.34 * smoothP + 0.16 * aBlueBand * smoothP + 0.10 * arc + 0.28 * attractStrength);
    float textSize = mix(0.46, 0.32, isHalo) * clamp(uTextScale, 0.68, 1.06);
    float sizeScale = mix(normalSize, textSize, textSmooth) * (0.90 + 0.12 * twinkle);
    gl_PointSize = clamp(sizeScale * uPixelRatio * (84.0 / max(1.0, -mvPosition.z)), 1.5, uMaxPointPx);
  }
`;

/**
 * Layer 2: 24,000 Surface Golden Shimmer & Spiral Light Ribbon particles (#ffc774 / #ffdf9e / #fff0c6)
 * hugging the geometric spruce needle surface (back-facing particles are naturally depth-occluded).
 */
const SPARK_FRAGMENT_SHADER = /* glsl */ `
  uniform float uIntroGalaxy;
  uniform float uTime;

  varying float vColorMix;
  varying float vTwinkle;
  varying float vChaos;
  varying float vArc;
  varying float vText;
  varying float vTextHalo;
  varying float vAttract;
  varying float vRadialRatio;
  varying float vHeightNorm;
  varying float vBlueBand;
  varying float vFocusDim;
  varying float vTextWave;
  varying float vRibbon;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float softDisc = smoothstep(0.5, 0.06, dist);
    float core = smoothstep(0.20, 0.0, dist);
    float innerGlow = exp(-dist * 4.6);

    vec3 warmAmber = vec3(0.98, 0.74, 0.36);          // #ffc774
    vec3 champagneGold = vec3(1.02, 0.89, 0.64);       // #ffdf9e
    vec3 ivoryStar = vec3(1.04, 0.96, 0.82);           // #fff0c6
    vec3 blueGalaxyCore = vec3(0.24, 0.66, 1.12);
    vec3 blueGalaxyGlow = vec3(0.48, 0.86, 1.28);

    vec3 sparkCol = mix(warmAmber, champagneGold, smoothstep(0.0, 0.65, vColorMix));
    sparkCol = mix(sparkCol, ivoryStar, smoothstep(0.70, 1.0, vColorMix) * (0.45 + 0.55 * core));

    // Continuous flowing light shimmer along the golden spiral ribbon coils
    float ribbonFlow = sin(uTime * 2.2 - vHeightNorm * 18.0 + vColorMix * 3.14);
    float ribbonPulse = 0.65 + 0.35 * ribbonFlow;
    sparkCol = mix(sparkCol, ivoryStar, vRibbon * (0.36 + 0.50 * core) * ribbonPulse);

    // Warm golden bough illumination spilling over the green needles
    sparkCol += champagneGold * innerGlow * 0.22 * (1.0 - vChaos * 0.7);

    // Subtle warm rose-coral & amber accent glints (<=3%)
    float isTinyAccent = step(0.97, vColorMix) * (1.0 - vRibbon);
    sparkCol = mix(sparkCol, vec3(0.95, 0.48, 0.42), isTinyAccent * 0.42);

    // Richer warm radiance toward mid/upper tree, natural shadow near bottom
    sparkCol *= mix(0.78, 1.12, smoothstep(0.0, 0.55, vHeightNorm));

    float chaosMix = clamp(vChaos * 0.92 + vArc * 0.42, 0.0, 1.0);
    vec3 blueBandCol = mix(blueGalaxyCore, blueGalaxyGlow, core * 0.7 + vTwinkle * 0.3);
    vec3 chaosCol = mix(sparkCol, blueBandCol, vBlueBand * 0.92);
    if (uIntroGalaxy > 0.001) {
      vec3 introSparkGold = mix(champagneGold, ivoryStar, core * 0.65 + vTwinkle * 0.35);
      vec3 introChaos = mix(introSparkGold, blueBandCol, vBlueBand * 0.25);
      chaosCol = mix(chaosCol, introChaos, uIntroGalaxy);
    }
    vec3 finalColor = mix(sparkCol, chaosCol, chaosMix);

    vec3 letterBase = mix(vec3(0.78, 0.58, 0.22), ivoryStar, vTextWave * 0.65 + core * 0.35);
    vec3 textHaloCol = vec3(0.18, 0.38, 0.68);
    finalColor = mix(finalColor, mix(letterBase, textHaloCol, vTextHalo), vText);

    finalColor = mix(finalColor, vec3(0.55, 0.88, 1.05), vAttract * 0.72);

    float crossGlint = exp(-abs(uv.x) * 18.0) * exp(-abs(uv.y) * 6.5)
                     + exp(-abs(uv.y) * 18.0) * exp(-abs(uv.x) * 6.5);
    float glint = (core * 0.38 + crossGlint * 0.28) * vTwinkle * (1.0 - vText * 0.88);
    finalColor += champagneGold * glint * mix(0.24, 0.40, vRibbon);

    // Balanced golden sparkle & ribbon luminance so rich green needles shine through (golden-green)
    float bodyDensity = (0.22 + 0.28 * core) * (0.76 + 0.24 * vTwinkle);
    float ribbonDensity = (0.50 + 0.38 * core) * (0.78 + 0.22 * ribbonPulse);
    float formedDensity = mix(bodyDensity, ribbonDensity, vRibbon);
    float chaosDensity = mix(mix(0.54, 0.78, vBlueBand), mix(0.84, 0.96, core), uIntroGalaxy);
    float densityScale = mix(formedDensity, chaosDensity, chaosMix);

    float textDensity = mix(0.32, 0.09, vTextHalo);
    densityScale = mix(densityScale, textDensity, vText);
    densityScale = mix(densityScale, 0.9, vAttract);
    densityScale *= vFocusDim;

    float textDisc = smoothstep(0.44, 0.06, dist);
    float discMask = mix(softDisc, textDisc, vText);
    float alpha = discMask * densityScale * (0.8 + 0.2 * core);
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

  useFrame((_, delta) => {
    const active = activeRef.current;
    if (active <= 0.01 && material.opacity <= 0.01) {
      return;
    }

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

  return <points geometry={geometry} material={material} frustumCulled={false} />;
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

    const ribbonCount = Math.floor(particleCount * 0.36);
    for (let i = 0; i < particleCount; i++) {
      let tPos: THREE.Vector3;
      let sizeVal: number;
      let isRibbon = 0.0;

      if (i < ribbonCount) {
        const strand = i % 2;
        const sampled = sampleSpiralGarlandPosition(
          Math.floor(i / 2),
          Math.floor(ribbonCount / 2),
          6.4,
          0.09,
          0.055,
          rand,
          0.94
        );
        if (strand === 1) {
          sampled.position.x = -sampled.position.x;
          sampled.position.z = -sampled.position.z;
        }
        tPos = sampled.position;
        sizeVal = rand() < 0.80 ? 0.22 + rand() * 0.16 : 0.44 + rand() * 0.28;
        isRibbon = 1.0;
      } else {
        // Strictly hug the outer pine needle tips (no interior volume filling)
        const rawU = rand();
        const h = (1 - Math.sqrt(1 - rawU * 0.985)) * 0.988;
        const y = TREE_BASE_Y + h * TREE_HEIGHT;
        const coneR = getTreeConeRadiusAtHeight(h);
        const angle = rand() * Math.PI * 2;
        const radius = Math.max(0.08, coneR * (0.97 + rand() * 0.065) + 0.02);
        tPos = new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);

        const tier = rand();
        if (tier < 0.68) {
          sizeVal = 0.12 + rand() * 0.11;
        } else if (tier < 0.92) {
          sizeVal = 0.25 + rand() * 0.17;
        } else {
          sizeVal = 0.48 + rand() * 0.26;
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
        uPointSizeMult: { value: 0.82 },
        uMaxPointPx: { value: 11.0 },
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
