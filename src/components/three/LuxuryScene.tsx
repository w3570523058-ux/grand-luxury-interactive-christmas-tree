import { memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MeshReflectorMaterial, OrbitControls, Sparkles } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { GestureState, PolaroidPhotoMeta, TreeMode } from '../../types/tree';
import { detectSoftwareGl, mulberry32, TREE_BASE_Y, TREE_CENTER_Y } from '../../utils/treeMath';
import { FoliageSystem } from './FoliageSystem';
import { IntroSpiralRibbon } from './IntroSpiralRibbon';
import { OrnamentInstances } from './OrnamentInstances';
import { PolaroidOrnaments } from './PolaroidOrnaments';

export type IntroStage = 'galaxy' | 'forming' | 'idle';

export interface IntroControllerState {
  active: boolean;
  progress: number;
  cosmosMix: number;
  buildSweep: number;
  ribbonHead: number;
  ribbonOpacity: number;
}

interface LuxurySceneProps {
  mode: TreeMode;
  photos: PolaroidPhotoMeta[];
  focusedPhotoId: number | null;
  textActive: boolean;
  paused?: boolean;
  introStage?: IntroStage;
  gestureRef: React.MutableRefObject<GestureState>;
  handDetected: boolean;
  cameraResetTrigger: number;
  onSelectPhoto: (photo: PolaroidPhotoMeta | null) => void;
  onClearFocus: () => void;
  onPolaroidReturnComplete?: () => void;
}

const TARGET_CENTER = new THREE.Vector3(0, TREE_CENTER_Y - 0.15, 0);
const DEFAULT_CAM_POS = new THREE.Vector3(0, 4, 20);
const _desiredCamPos = new THREE.Vector3();

function IntroTimelineDriver({
  introStage,
  introCtrlRef,
}: {
  introStage: IntroStage;
  introCtrlRef: React.MutableRefObject<IntroControllerState>;
}) {
  const formingElapsedRef = useRef(0);
  const prevStageRef = useRef<IntroStage>(introStage);

  useEffect(() => {
    if (introStage !== prevStageRef.current) {
      prevStageRef.current = introStage;
      if (introStage === 'forming') {
        formingElapsedRef.current = 0;
      }
    }
  }, [introStage]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (prevStageRef.current !== introStage) {
      prevStageRef.current = introStage;
      if (introStage === 'forming') {
        formingElapsedRef.current = 0;
      }
    }

    if (introStage === 'galaxy') {
      formingElapsedRef.current = 0;
      introCtrlRef.current.active = true;
      introCtrlRef.current.progress = 1;
      introCtrlRef.current.cosmosMix = 1;
      introCtrlRef.current.buildSweep = -0.35;
      introCtrlRef.current.ribbonHead = 0;
      introCtrlRef.current.ribbonOpacity = 0;
    } else if (introStage === 'forming') {
      formingElapsedRef.current += dt;
      const t = Math.min(1, formingElapsedRef.current / 4.8);
      // Cubic ease-in-out over 4.8s paired with bottom-to-top golden spiral ribbon sweep
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      introCtrlRef.current.active = true;
      introCtrlRef.current.progress = 1 - eased;
      introCtrlRef.current.cosmosMix = Math.max(
        0,
        1 - THREE.MathUtils.smoothstep(t, 0.14, 0.9)
      );
      const headT = THREE.MathUtils.clamp(t / 0.86, 0, 1);
      introCtrlRef.current.ribbonHead = headT * (1.28 - 0.28 * headT);
      const fadeIn = THREE.MathUtils.smoothstep(t, 0.0, 0.045);
      const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.78, 0.96);
      introCtrlRef.current.ribbonOpacity = fadeIn * fadeOut;
      const sweepT = THREE.MathUtils.clamp((t - 0.05) / 0.87, 0, 1);
      introCtrlRef.current.buildSweep = THREE.MathUtils.lerp(-0.24, 1.32, sweepT);
    } else {
      introCtrlRef.current.active = false;
      introCtrlRef.current.progress = 0;
      introCtrlRef.current.cosmosMix = 0;
      introCtrlRef.current.buildSweep = 1.32;
      introCtrlRef.current.ribbonHead = 1;
      introCtrlRef.current.ribbonOpacity = 0;
    }
  });

  return null;
}

const CameraRig = memo(function CameraRig({
  gestureRef,
  handDetected,
  resetTrigger,
  hasFocus,
  textActive,
  introStage,
  introCtrlRef,
}: {
  gestureRef: React.MutableRefObject<GestureState>;
  handDetected: boolean;
  resetTrigger: number;
  hasFocus: boolean;
  textActive: boolean;
  introStage: IntroStage;
  introCtrlRef: React.MutableRefObject<IntroControllerState>;
}) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const prevResetRef = useRef(resetTrigger);
  const resettingRef = useRef(false);
  const isUserInteractingRef = useRef(false);
  const lastInteractionTimeRef = useRef(0);
  const idleBreathWeightRef = useRef(0);
  const currentAzimuthOffset = useRef(0);
  const currentPolarOffset = useRef(0);
  const currentRadiusRef = useRef(20.0);

  useEffect(() => {
    if (introStage === 'galaxy') {
      resettingRef.current = false;
      isUserInteractingRef.current = false;
      camera.position.set(0, 1.65, 19.1);
      if (controlsRef.current) {
        controlsRef.current.target.set(0, 1.55, 0);
        controlsRef.current.update();
      }
      currentRadiusRef.current = camera.position.distanceTo(TARGET_CENTER);
    }
  }, [introStage, camera]);

  useEffect(() => {
    if (resetTrigger !== prevResetRef.current) {
      prevResetRef.current = resetTrigger;
      resettingRef.current = true;
    }
  }, [resetTrigger]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const controls = controlsRef.current;

    if (resettingRef.current) {
      camera.position.lerp(DEFAULT_CAM_POS, 1 - Math.exp(-4.5 * dt));
      currentRadiusRef.current = camera.position.distanceTo(TARGET_CENTER);
      if (controls) {
        controls.target.lerp(TARGET_CENTER, 1 - Math.exp(-4.5 * dt));
        controls.update();
      }
      if (camera.position.distanceTo(DEFAULT_CAM_POS) < 0.05) {
        camera.position.copy(DEFAULT_CAM_POS);
        currentRadiusRef.current = 20.0;
        resettingRef.current = false;
      }
      return;
    }

    if (
      (introStage === 'galaxy' || introStage === 'forming') &&
      !isUserInteractingRef.current &&
      !textActive &&
      !hasFocus
    ) {
      const rawT =
        introStage === 'galaxy'
          ? 0
          : THREE.MathUtils.clamp((introCtrlRef.current.buildSweep + 0.24) / 1.52, 0, 1);
      const camEase = rawT * rawT * (3 - 2 * rawT);
      const desiredY = THREE.MathUtils.lerp(1.65, DEFAULT_CAM_POS.y, camEase);
      const desiredZ = THREE.MathUtils.lerp(19.1, DEFAULT_CAM_POS.z, camEase);
      const desiredTargetY = THREE.MathUtils.lerp(1.55, TARGET_CENTER.y, camEase);

      _desiredCamPos.set(0, desiredY, desiredZ);
      camera.position.lerp(_desiredCamPos, 1 - Math.exp(-5.5 * dt));
      if (controls) {
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 5.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, desiredTargetY, 5.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, 0, 5.5, dt);
        controls.update();
        currentRadiusRef.current = camera.position.distanceTo(controls.target);
      }
      return;
    }

    if (textActive) {
      currentAzimuthOffset.current = THREE.MathUtils.damp(currentAzimuthOffset.current, 0, 3.2, dt);
      currentPolarOffset.current = THREE.MathUtils.damp(currentPolarOffset.current, 0, 3.2, dt);
      currentRadiusRef.current = THREE.MathUtils.damp(currentRadiusRef.current, 20.5, 3.2, dt);

      const phi = Math.PI / 2 - 0.06;
      const theta = currentAzimuthOffset.current;
      const r = currentRadiusRef.current;
      _desiredCamPos.set(
        TARGET_CENTER.x + r * Math.sin(phi) * Math.sin(theta),
        TARGET_CENTER.y + r * Math.cos(phi),
        TARGET_CENTER.z + r * Math.sin(phi) * Math.cos(theta)
      );
      camera.position.lerp(_desiredCamPos, 1 - Math.exp(-4.2 * dt));
      if (controls) {
        controls.target.copy(TARGET_CENTER);
        controls.update();
      }
      return;
    }

    const gState = gestureRef.current;
    const canHandFollow =
      gState.enabled &&
      gState.handDetected &&
      !gState.isPinching &&
      !hasFocus &&
      gState.gesture !== 'POINT';

    if (canHandFollow) {
      const targetAzimuth = gState.handX * 1.45;
      const targetPolar = gState.handY * 0.34;
      const deadDepth = Math.abs(gState.handDepth) < 0.08 ? 0 : gState.handDepth;
      const targetRadius = THREE.MathUtils.clamp(20.0 - deadDepth * 6.8, 11.5, 29.0);

      currentAzimuthOffset.current = THREE.MathUtils.damp(
        currentAzimuthOffset.current,
        targetAzimuth,
        3.4,
        dt
      );
      currentPolarOffset.current = THREE.MathUtils.damp(
        currentPolarOffset.current,
        targetPolar,
        3.4,
        dt
      );
      currentRadiusRef.current = THREE.MathUtils.damp(
        currentRadiusRef.current,
        targetRadius,
        2.6,
        dt
      );

      const safeRadius = currentRadiusRef.current;
      const theta = currentAzimuthOffset.current;
      const phi = THREE.MathUtils.clamp(
        Math.PI / 2 - 0.08 + currentPolarOffset.current,
        0.55,
        Math.PI * 0.56
      );

      _desiredCamPos.set(
        TARGET_CENTER.x + safeRadius * Math.sin(phi) * Math.sin(theta),
        TARGET_CENTER.y + safeRadius * Math.cos(phi),
        TARGET_CENTER.z + safeRadius * Math.sin(phi) * Math.cos(theta)
      );

      camera.position.lerp(_desiredCamPos, 1 - Math.exp(-4.5 * dt));
      if (controls) {
        controls.target.copy(TARGET_CENTER);
        controls.update();
      }
    } else {
      currentRadiusRef.current = camera.position.distanceTo(TARGET_CENTER);

      // Idle breathing drift: ultra-gentle floating breath that immediately yields upon any user action
      const now = performance.now();
      const isActivelyControlled =
        isUserInteractingRef.current ||
        now - lastInteractionTimeRef.current < 1200 ||
        handDetected ||
        hasFocus ||
        introStage !== 'idle';

      idleBreathWeightRef.current = THREE.MathUtils.damp(
        idleBreathWeightRef.current,
        isActivelyControlled ? 0 : 1,
        isActivelyControlled ? 14.0 : 0.85,
        dt
      );

      if (idleBreathWeightRef.current > 0.002 && controls && !isUserInteractingRef.current) {
        const w = idleBreathWeightRef.current;
        const t = state.clock.elapsedTime;
        const breathTargetY = (TREE_CENTER_Y - 0.15) + Math.sin(t * 0.42) * 0.14 * w;
        controls.target.y = THREE.MathUtils.damp(controls.target.y, breathTargetY, 2.2, dt);
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={[0, TREE_CENTER_Y - 0.15, 0]}
      enableDamping
      dampingFactor={0.055}
      enablePan={false}
      minDistance={9}
      maxDistance={34}
      minPolarAngle={0.45}
      maxPolarAngle={Math.PI * 0.56}
      autoRotate={!handDetected && !hasFocus && !textActive && introStage === 'idle'}
      autoRotateSpeed={0.20}
      onStart={() => {
        resettingRef.current = false;
        isUserInteractingRef.current = true;
        lastInteractionTimeRef.current = performance.now();
      }}
      onEnd={() => {
        isUserInteractingRef.current = false;
        lastInteractionTimeRef.current = performance.now();
      }}
    />
  );
});

const LobbyEnvironment = memo(function LobbyEnvironment() {
  return (
    <Environment resolution={128} frames={1}>
      <color attach="background" args={['#02030b']} />
      <Lightformer
        form="ring"
        intensity={1.65}
        color="#ffe194"
        scale={[14, 14, 1]}
        position={[0, 12, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <Lightformer
        form="circle"
        intensity={1.3}
        color="#fff0c2"
        scale={[6, 6, 1]}
        position={[0, 14, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.95}
        color="#ffd485"
        scale={[6, 14, 1]}
        position={[-12, 5, 4]}
        rotation={[0, Math.PI / 2.4, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.95}
        color="#ffcf7a"
        scale={[6, 14, 1]}
        position={[12, 5, 4]}
        rotation={[0, -Math.PI / 2.4, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.62}
        color="#2a3878"
        scale={[14, 6, 1]}
        position={[0, 6, -14]}
      />
      <Lightformer
        form="rect"
        intensity={0.68}
        color="#ffe8b3"
        scale={[8, 4, 1]}
        position={[0, 4, 14]}
        rotation={[0, Math.PI, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.22}
        color="#02030c"
        scale={[22, 22, 1]}
        position={[0, -6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      />
    </Environment>
  );
});

const SKY_VERT = /* glsl */ `
  varying vec4 vClipPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vClipPos = projectionMatrix * viewMatrix * wp;
    gl_Position = vClipPos;
  }
`;

const NEBULA_BG_URL = '/assets/aistudio/nebula-full-graded_85ff76b6.jpg';

const SKY_FRAG = /* glsl */ `
  uniform float uIntroCosmos;
  uniform float uHasNebula;
  uniform sampler2D uNebulaMap;
  varying vec4 vClipPos;

  void main() {
    vec2 screenUv = clamp((vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5, 0.0, 1.0);

    // Fallback deep purple-blue nebula gradient matching nebula-full-graded_85ff76b6.jpg
    float h = clamp(screenUv.y, 0.0, 1.0);
    vec3 fallbackCol = mix(vec3(0.022, 0.014, 0.082), vec3(0.042, 0.024, 0.128), smoothstep(0.0, 0.55, h));
    fallbackCol = mix(fallbackCol, vec3(0.024, 0.015, 0.092), smoothstep(0.55, 1.0, h));

    vec3 col = fallbackCol;
    if (uHasNebula > 0.5) {
      // Locked strictly to viewport screen coordinates so nebula stays completely stationary during drag/rotate/zoom
      col = texture2D(uNebulaMap, screenUv).rgb;
      // Preserve deep violet-blue cosmos tone without overpowering the tree's warm golden light
      col *= 0.82;
    }

    if (uIntroCosmos > 0.001) {
      col *= mix(1.0, 1.2, uIntroCosmos);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const MOUNTAIN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOUNTAIN_FRAG = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vec2 uv = vUv;
    float theta = uv.x * 6.283185307;

    // Subtle dark indigo mountain ridges softly blending the snow horizon into the nebula sky
    float farRidge = 0.28
      + 0.085 * sin(theta * 3.0 + 0.6)
      + 0.052 * cos(theta * 7.0 - 1.1)
      + 0.028 * sin(theta * 13.0 + 2.3);

    float nearRidge = 0.19
      + 0.062 * cos(theta * 4.0 + 1.9)
      + 0.038 * sin(theta * 9.0 - 0.7);

    float farMask = 1.0 - smoothstep(farRidge - 0.015, farRidge + 0.015, uv.y);
    float nearMask = 1.0 - smoothstep(nearRidge - 0.012, nearRidge + 0.012, uv.y);

    float mist = smoothstep(0.04, 0.36, uv.y);
    vec3 farCol = mix(vec3(0.018, 0.012, 0.064), vec3(0.028, 0.018, 0.092), mist);
    vec3 nearCol = vec3(0.014, 0.009, 0.052);

    vec3 col = mix(vec3(0.0), farCol, farMask);
    col = mix(col, nearCol, nearMask);
    float alpha = max(farMask * 0.85, nearMask * 0.94);
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Deep violet-blue nebula night sky with soft purple cloud wisps,
 * low distant dark mountain ridges, and crisp starfield.
 */
const AuroraNightBackdrop = memo(function AuroraNightBackdrop({
  introCtrlRef,
}: {
  introCtrlRef: React.MutableRefObject<IntroControllerState>;
}) {
  const { invalidate } = useThree();

  const skyMatRef = useRef<THREE.ShaderMaterial | null>(null);

  const nebulaTex = useMemo(() => {
    const loader = new THREE.TextureLoader();
    const tex = loader.load(NEBULA_BG_URL, (loaded) => {
      loaded.needsUpdate = true;
      if (skyMatRef.current) {
        skyMatRef.current.uniforms.uHasNebula.value = 1;
      }
      invalidate();
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }, [invalidate]);

  const skyMat = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uIntroCosmos: { value: introCtrlRef.current.cosmosMix },
        uHasNebula: { value: nebulaTex.image ? 1 : 0 },
        uNebulaMap: { value: nebulaTex },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
    });
    skyMatRef.current = mat;
    return mat;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nebulaTex]);

  const mountainMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOUNTAIN_VERT,
        fragmentShader: MOUNTAIN_FRAG,
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    []
  );

  const starGeo = useMemo(() => {
    const rand = mulberry32(314159);
    const count = 420;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 96;
      pos[i * 3 + 1] = -2 + rand() * 40;
      pos[i * 3 + 2] = -20 - rand() * 30;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      skyMat.dispose();
      mountainMat.dispose();
      starGeo.dispose();
      nebulaTex.dispose();
    };
  }, [skyMat, mountainMat, starGeo, nebulaTex]);

  useFrame(() => {
    skyMat.uniforms.uIntroCosmos.value = introCtrlRef.current.cosmosMix;
  });

  return (
    <group>
      {/* Deep purple-blue nebula sky backdrop matching nebula-sky-bg_9b4701ff.jpg */}
      <mesh material={skyMat} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[85, 24, 16]} />
      </mesh>

      {/* Low subtle dark indigo horizon silhouette */}
      <mesh position={[0, TREE_BASE_Y - 0.98 + 3.6, 0]} material={mountainMat} renderOrder={-5}>
        <cylinderGeometry args={[66, 66, 8.8, 128, 1, true]} />
      </mesh>

      {/* Subtle Crisp Starfield */}
      <points geometry={starGeo}>
        <pointsMaterial
          color="#dce0ff"
          size={0.12}
          transparent
          opacity={0.7}
          fog={false}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
});

const SNOW_VERT = /* glsl */ `
  attribute float aSpeed;
  attribute float aPhase;
  attribute float aScale;
  attribute float aOpacity;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vOpacity;

  void main() {
    vec3 p = position;
    float span = 25.0;
    p.y = mod(position.y - uTime * aSpeed + 3.0, span) - 3.0;
    p.x += sin(uTime * 0.62 + aPhase) * (0.35 + aScale * 0.25);
    p.z += cos(uTime * 0.48 + aPhase * 1.25) * 0.18;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aScale * uPixelRatio * (240.0 / max(1.0, -mvPos.z)), 2.0, 36.0);
    vOpacity = aOpacity;
  }
`;

const SNOW_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vOpacity;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    if (tex.a < 0.02) discard;
    gl_FragColor = vec4(tex.rgb, tex.a * vOpacity);
  }
`;

/**
 * Crystalline 6-point snowflake particles with 3-layer parallax depth (near, mid, far).
 * Near: larger, faster, soft depth-of-field foreground drift.
 * Mid: ambient tree-surrounding snow.
 * Far: tiny, gentle distant drift.
 */
const SnowflakeParticles = memo(function SnowflakeParticles() {
  const snowflakeTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.translate(32, 32);
      ctx.strokeStyle = 'rgba(235, 245, 255, 0.94)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -24);
        ctx.moveTo(0, -14);
        ctx.lineTo(-5, -19);
        ctx.moveTo(0, -14);
        ctx.lineTo(5, -19);
        ctx.stroke();
        ctx.restore();
      }
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 28);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(8882026);
    // 3 parallax depth layers: Near (40), Mid (96), Far (72) = 208 crystalline snowflakes
    const nearCount = 40;
    const midCount = 96;
    const farCount = 72;
    const totalCount = nearCount + midCount + farCount;

    const pos = new Float32Array(totalCount * 3);
    const spd = new Float32Array(totalCount);
    const phases = new Float32Array(totalCount);
    const scales = new Float32Array(totalCount);
    const opacities = new Float32Array(totalCount);

    let idx = 0;

    // 1. Near Layer: foreground close to camera, larger, faster falling, gentle drift
    for (let i = 0; i < nearCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 30;
      pos[idx * 3 + 1] = -2 + rand() * 22;
      pos[idx * 3 + 2] = 6.0 + rand() * 11.5; // Z in front of tree, close to camera at Z=20
      spd[idx] = 1.45 + rand() * 0.85;       // Fast
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.65 + rand() * 0.45;     // Large
      opacities[idx] = 0.32 + rand() * 0.12;  // Soft, translucent
    }

    // 2. Mid Layer: surrounding tree and middle ground
    for (let i = 0; i < midCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 36;
      pos[idx * 3 + 1] = -2.5 + rand() * 23;
      pos[idx * 3 + 2] = -7.5 + rand() * 13.5; // Z around tree [-7.5, +6.0]
      spd[idx] = 0.75 + rand() * 0.45;        // Medium speed
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.28 + rand() * 0.18;     // Medium
      opacities[idx] = 0.44 + rand() * 0.18;  // Crisp
    }

    // 3. Far Layer: behind tree, tiny, slowly drifting
    for (let i = 0; i < farCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 46;
      pos[idx * 3 + 1] = -1 + rand() * 24;
      pos[idx * 3 + 2] = -25.0 + rand() * 17.0; // Z in background [-25, -8]
      spd[idx] = 0.30 + rand() * 0.26;          // Slow
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.12 + rand() * 0.11;       // Small
      opacities[idx] = 0.22 + rand() * 0.12;    // Low-key
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(spd, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.25) : 1,
        },
        uMap: { value: snowflakeTex },
      },
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { geometry: geo, material: mat };
  }, [snowflakeTex]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
      snowflakeTex.dispose();
    };
  }, [geometry, material, snowflakeTex]);

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
});

const BallroomFloor = memo(function BallroomFloor({
  isSoftwareGl,
}: {
  isSoftwareGl: boolean;
}) {
  const floorY = TREE_BASE_Y - 0.98;
  const { snowColorTex, snowRoughnessTex, goldMistTexture, snowSparkleGeo } = useMemo(() => {
    // 1. Luminous moonlit winter snowfield albedo fading smoothly into deep-violet horizon
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = 1024;
    colorCanvas.height = 1024;
    const cCtx = colorCanvas.getContext('2d');
    if (cCtx) {
      const grad = cCtx.createRadialGradient(512, 512, 12, 512, 512, 512);
      grad.addColorStop(0.0, '#36326e');
      grad.addColorStop(0.14, '#29255a');
      grad.addColorStop(0.32, '#1b1842');
      grad.addColorStop(0.56, '#110e2e');
      grad.addColorStop(0.82, '#0a0722');
      grad.addColorStop(1.0, '#070418');
      cCtx.fillStyle = grad;
      cCtx.fillRect(0, 0, 1024, 1024);

      // Soft snowdrift waves & crisp frosted snow highlights harmonized with violet night sky
      const rand = mulberry32(4242026);
      for (let i = 0; i < 1600; i++) {
        const x = rand() * 1024;
        const y = rand() * 1024;
        const dx = (x - 512) / 512;
        const dy = (y - 512) / 512;
        if (dx * dx + dy * dy > 0.72) continue;
        const r = 8 + rand() * 44;
        const g = cCtx.createRadialGradient(x, y, 0, x, y, r);
        const bright = rand() > 0.38 ? 'rgba(190, 185, 245, 0.065)' : 'rgba(18, 14, 48, 0.05)';
        g.addColorStop(0, bright);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        cCtx.fillStyle = g;
        cCtx.beginPath();
        cCtx.arc(x, y, r, 0, Math.PI * 2);
        cCtx.fill();
      }
    }
    const cTex = new THREE.CanvasTexture(colorCanvas);
    cTex.colorSpace = THREE.SRGBColorSpace;

    // 2. Micro icy snow crust roughness/bump texture for crystalline specular sheen
    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = 256;
    roughCanvas.height = 256;
    const rCtx = roughCanvas.getContext('2d');
    if (rCtx) {
      rCtx.fillStyle = '#525252';
      rCtx.fillRect(0, 0, 256, 256);
      const rand = mulberry32(771122);
      for (let i = 0; i < 2800; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const w = 1 + rand() * 5;
        const h = 1 + rand() * 3;
        const v = Math.floor(46 + rand() * 96);
        rCtx.fillStyle = `rgb(${v},${v},${v})`;
        rCtx.fillRect(x, y, w, h);
      }
    }
    const rTex = new THREE.CanvasTexture(roughCanvas);
    rTex.wrapS = THREE.RepeatWrapping;
    rTex.wrapT = THREE.RepeatWrapping;
    rTex.repeat.set(22, 22);

    // 3. Rich warm golden reflected glow pool cradling the tree & stacked gift piles
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 256;
    mistCanvas.height = 256;
    const mCtx = mistCanvas.getContext('2d');
    if (mCtx) {
      const grad = mCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, 'rgba(255, 228, 152, 0.48)');
      grad.addColorStop(0.22, 'rgba(248, 198, 96, 0.30)');
      grad.addColorStop(0.48, 'rgba(205, 148, 52, 0.12)');
      grad.addColorStop(0.76, 'rgba(92, 62, 22, 0.03)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, 256, 256);
    }
    const mTex = new THREE.CanvasTexture(mistCanvas);
    mTex.colorSpace = THREE.SRGBColorSpace;

    // 4. Micro icy snow crust sparkles catching moonlight & golden tree bounce
    const sparkleRand = mulberry32(2026991);
    const sparkleCount = 240;
    const sPos = new Float32Array(sparkleCount * 3);
    const sCol = new Float32Array(sparkleCount * 3);
    for (let i = 0; i < sparkleCount; i++) {
      const ang = sparkleRand() * Math.PI * 2;
      const r = 2.4 + Math.pow(sparkleRand(), 0.7) * 20.0;
      sPos[i * 3] = Math.cos(ang) * r;
      sPos[i * 3 + 1] = 0.03;
      sPos[i * 3 + 2] = Math.sin(ang) * r;
      const isWarm = r < 7.5 && sparkleRand() > 0.35;
      if (isWarm) {
        sCol[i * 3] = 1.0;
        sCol[i * 3 + 1] = 0.86;
        sCol[i * 3 + 2] = 0.56;
      } else {
        sCol[i * 3] = 0.78;
        sCol[i * 3 + 1] = 0.88;
        sCol[i * 3 + 2] = 1.0;
      }
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));

    return { snowColorTex: cTex, snowRoughnessTex: rTex, goldMistTexture: mTex, snowSparkleGeo: sGeo };
  }, []);

  useEffect(() => {
    return () => {
      snowColorTex.dispose();
      snowRoughnessTex.dispose();
      goldMistTexture.dispose();
      snowSparkleGeo.dispose();
    };
  }, [snowColorTex, snowRoughnessTex, goldMistTexture, snowSparkleGeo]);

  return (
    <group position={[0, floorY, 0]}>
      {/* Luminous moonlit snow plane with icy sheen and warm tree/gift reflection */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[70, 72]} />
        {isSoftwareGl ? (
          <meshStandardMaterial
            map={snowColorTex}
            emissive="#252052"
            emissiveMap={snowColorTex}
            emissiveIntensity={0.34}
            roughnessMap={snowRoughnessTex}
            bumpMap={snowRoughnessTex}
            bumpScale={0.03}
            roughness={0.30}
            metalness={0.18}
            envMapIntensity={1.15}
          />
        ) : (
          <MeshReflectorMaterial
            mirror={0.54}
            blur={[180, 60]}
            resolution={512}
            mixBlur={0.76}
            mixStrength={1.32}
            mixContrast={1.10}
            depthScale={0.18}
            minDepthThreshold={0.35}
            maxDepthThreshold={1.6}
            map={snowColorTex}
            emissive="#252052"
            emissiveMap={snowColorTex}
            emissiveIntensity={0.34}
            roughnessMap={snowRoughnessTex}
            roughness={0.34}
            metalness={0.20}
            envMapIntensity={1.12}
          />
        )}
      </mesh>

      {/* Warm golden reflected light pool cradling the tree base and stacked gift piles */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.022, 0]}>
        <planeGeometry args={[24.0, 24.0]} />
        <meshBasicMaterial
          map={goldMistTexture}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          opacity={0.92}
        />
      </mesh>

      {/* Subtle crystalline snow sparkles across the illuminated snowfield */}
      <points geometry={snowSparkleGeo}>
        <pointsMaterial
          size={0.095}
          vertexColors
          transparent
          opacity={0.62}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
});

export function LuxuryScene({
  mode,
  photos,
  focusedPhotoId,
  textActive,
  paused = false,
  introStage = 'idle',
  gestureRef,
  handDetected,
  cameraResetTrigger,
  onSelectPhoto,
  onClearFocus,
  onPolaroidReturnComplete,
}: LuxurySceneProps) {
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);
  const [contextLost, setContextLost] = useState(false);
  const introCtrlRef = useRef<IntroControllerState>({
    active: introStage !== 'idle',
    progress: introStage === 'idle' ? 0 : 1,
    cosmosMix: introStage === 'idle' ? 0 : 1,
    buildSweep: introStage === 'idle' ? 1.32 : -0.35,
    ribbonHead: introStage === 'idle' ? 1 : 0,
    ribbonOpacity: 0,
  });

  if (contextLost) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#01040a] text-center p-8">
        <div className="max-w-md border border-[#d4af37]/30 bg-[#071523] p-8 rounded-xl">
          <h2 className="font-display text-2xl text-[#f5e096]">WebGL 渲染上下文已中断</h2>
          <p className="mt-2 text-sm text-[#c8d4ce]">
            图形渲染上下文已重置，请点击恢复或刷新页面以继续查看 3D 圣诞树。
          </p>
          <button
            onClick={() => setContextLost(false)}
            className="mt-5 px-5 py-2.5 text-xs font-medium tracking-wide bg-[#d4af37] text-[#04140d] rounded-lg hover:bg-[#e5c354] transition-colors"
          >
            恢复 3D 视图
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full bg-[#070418]"
      style={{
        backgroundImage: `url('${NEBULA_BG_URL}')`,
        backgroundSize: '100% 100%',
        backgroundPosition: 'center',
      }}
    >
      <Canvas
        frameloop={paused ? 'demand' : 'always'}
        dpr={isSoftwareGl ? 1 : [1, 1.5]}
        camera={{ position: [0, 4, 20], fov: 45, near: 0.1, far: 150 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
        onPointerMissed={() => {
          if (focusedPhotoId !== null) onClearFocus();
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
          dom.addEventListener('webglcontextrestored', () => {
            setContextLost(false);
          });
        }}
      >
        <color attach="background" args={['#070418']} />
        <fogExp2 attach="fog" args={['#070418', 0.0095]} />

        <Suspense fallback={null}>
          <IntroTimelineDriver introStage={introStage} introCtrlRef={introCtrlRef} />
          <LobbyEnvironment />

          {/* Warm golden key & ground gift illumination balanced with cool moonlight & violet sky fill */}
          <hemisphereLight args={['#54499e', '#10183a', 0.64]} />
          <directionalLight position={[8, 14, 12]} intensity={1.58} color="#ffe2a6" />
          <directionalLight position={[-13, 15, -11]} intensity={0.72} color="#9cbcff" />
          <pointLight
            position={[0, 4.6, 1.8]}
            intensity={mode === 'FORMED' ? 1.55 : 0.6}
            distance={15.0}
            decay={2}
            color="#ffd078"
          />
          <pointLight
            position={[0, TREE_BASE_Y - 0.12, 4.35]}
            intensity={mode === 'FORMED' ? 2.65 : 0.35}
            distance={12.0}
            decay={1.6}
            color="#ffd27a"
          />
          <pointLight
            position={[-3.65, TREE_BASE_Y - 0.12, 2.8]}
            intensity={mode === 'FORMED' ? 1.85 : 0.25}
            distance={10.5}
            decay={1.6}
            color="#ffc96e"
          />
          <pointLight
            position={[3.65, TREE_BASE_Y - 0.12, 2.8]}
            intensity={mode === 'FORMED' ? 1.85 : 0.25}
            distance={10.5}
            decay={1.6}
            color="#ffc96e"
          />
          <pointLight
            position={[0, TREE_BASE_Y - 0.12, -3.9]}
            intensity={mode === 'FORMED' ? 1.45 : 0.2}
            distance={10.5}
            decay={1.6}
            color="#ffc86e"
          />

          <AuroraNightBackdrop introCtrlRef={introCtrlRef} />
          <SnowflakeParticles />
          <IntroSpiralRibbon introCtrlRef={introCtrlRef} />
          <FoliageSystem
            mode={mode}
            gestureRef={gestureRef}
            textActive={textActive}
            hasFocusedPhoto={focusedPhotoId !== null}
            introCtrlRef={introCtrlRef}
            particleCount={24000}
          />
          <OrnamentInstances
            mode={mode}
            textActive={textActive}
            hasFocusedPhoto={focusedPhotoId !== null}
            introCtrlRef={introCtrlRef}
          />
          <PolaroidOrnaments
            mode={mode}
            photos={photos}
            focusedPhotoId={focusedPhotoId}
            textActive={textActive}
            introCtrlRef={introCtrlRef}
            onSelectPhoto={onSelectPhoto}
            onReturnComplete={onPolaroidReturnComplete}
          />

          <Sparkles
            count={40}
            scale={[24, 16, 24]}
            position={[0, 4, 0]}
            size={1.4}
            speed={0.28}
            opacity={0.28}
            color="#ffdf9e"
          />

          <BallroomFloor isSoftwareGl={isSoftwareGl} />
          <CameraRig
            gestureRef={gestureRef}
            handDetected={handDetected}
            resetTrigger={cameraResetTrigger}
            hasFocus={focusedPhotoId !== null}
            textActive={textActive}
            introStage={introStage}
            introCtrlRef={introCtrlRef}
          />

          {!isSoftwareGl && (
            <EffectComposer multisampling={0}>
              <Bloom
                luminanceThreshold={0.85}
                intensity={0.44}
                levels={5}
                resolutionScale={0.45}
                mipmapBlur
                radius={0.42}
              />
              <Vignette eskil={false} offset={0.28} darkness={0.52} />
            </EffectComposer>
          )}
        </Suspense>
      </Canvas>
    </div>
  );
}
