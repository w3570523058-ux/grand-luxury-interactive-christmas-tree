import { memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { MeshReflectorMaterial, OrbitControls, Sparkles } from '@react-three/drei';
import { Bloom, DepthOfField, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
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

const TARGET_CENTER = new THREE.Vector3(0, TREE_CENTER_Y - 0.95, 0);
const DEFAULT_CAM_POS = new THREE.Vector3(0, 3.85, 23.0);
const _desiredCamPos = new THREE.Vector3();

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
      navigator.userAgent
    ) || window.innerWidth < 768
  );
}

/**
 * Dynamically tunes pixel ratio in [1.0, 1.5] from rolling real-time FPS
 * so mobile and mid-tier GPUs stay fluid without sacrificing sharpness on fast GPUs.
 */
function AdaptiveDprController({
  isSoftwareGl,
  initialDpr,
}: {
  isSoftwareGl: boolean;
  initialDpr: number;
}) {
  const setDpr = useThree((s) => s.setDpr);
  const currentDprRef = useRef(initialDpr);
  const framesRef = useRef(0);
  const elapsedRef = useRef(0);
  const highStreakRef = useRef(0);

  useFrame((_, delta) => {
    if (isSoftwareGl) return;
    if (delta > 0.25) return;

    framesRef.current += 1;
    elapsedRef.current += delta;

    if (elapsedRef.current < 0.85) return;

    const fps = framesRef.current / elapsedRef.current;
    framesRef.current = 0;
    elapsedRef.current = 0;

    const deviceCap =
      typeof window !== 'undefined' ? Math.min(Math.max(window.devicePixelRatio || 1, 1), 1.5) : 1.5;

    if (fps < 36 && currentDprRef.current > 1.0) {
      highStreakRef.current = 0;
      const step = fps < 24 ? 0.2 : 0.1;
      const nextDpr = Math.max(1.0, Math.round((currentDprRef.current - step) * 20) / 20);
      if (nextDpr !== currentDprRef.current) {
        currentDprRef.current = nextDpr;
        setDpr(nextDpr);
      }
    } else if (fps >= 54 && currentDprRef.current < deviceCap) {
      highStreakRef.current += 1;
      if (highStreakRef.current >= 2) {
        highStreakRef.current = 0;
        const nextDpr = Math.min(deviceCap, Math.round((currentDprRef.current + 0.08) * 20) / 20);
        if (nextDpr !== currentDprRef.current) {
          currentDprRef.current = nextDpr;
          setDpr(nextDpr);
        }
      }
    } else {
      highStreakRef.current = 0;
    }
  });

  return null;
}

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
  const currentRadiusRef = useRef(23.0);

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
        currentRadiusRef.current = 23.0;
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
      currentRadiusRef.current = THREE.MathUtils.damp(currentRadiusRef.current, 23.0, 3.2, dt);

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
      const targetRadius = THREE.MathUtils.clamp(23.0 - deadDepth * 6.8, 11.5, 29.0);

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
        const breathTargetY = (TREE_CENTER_Y - 0.95) + Math.sin(t * 0.42) * 0.14 * w;
        controls.target.y = THREE.MathUtils.damp(controls.target.y, breathTargetY, 2.2, dt);
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={[0, TREE_CENTER_Y - 0.95, 0]}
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

const SKY_BG_URL = '/assets/aistudio/sky-lasilla-graded_159ac23a.jpg';
const MOUNTAINS_FAR_URL = '/assets/aistudio/mountains-far_7de60be6.webp';
const PINES_NEAR_URL = '/assets/aistudio/pines-near_72ca38bb.webp';

/**
 * Generates a physical PMREM environment map directly from the real La Silla night sky
 * paired with restrained upper-left champagne studio key & cool moonlight rim accents,
 * so glass baubles, true-metal bells, and satin ribbons reflect realistic surrounding light.
 */
const LobbyEnvironment = memo(function LobbyEnvironment() {
  const { gl, scene, invalidate } = useThree();

  useEffect(() => {
    let disposed = false;
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();

    const domeGeo = new THREE.SphereGeometry(20, 32, 20);
    const domeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#1f1d48'),
      side: THREE.BackSide,
      toneMapped: false,
    });
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    envScene.add(domeMesh);

    // Upper-left warm champagne studio key reflection panel (aligns with key directional light)
    const keyGeo = new THREE.PlaneGeometry(12, 14);
    const keyMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.1, 2.55, 1.75),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const keyMesh = new THREE.Mesh(keyGeo, keyMat);
    keyMesh.position.set(-10, 10, 9);
    keyMesh.lookAt(0, 0, 0);
    envScene.add(keyMesh);

    // Front-right & lower-side warm champagne fill panels so curved metallic gold bells gleam all around
    const frontFillGeo = new THREE.PlaneGeometry(14, 10);
    const frontFillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.25, 1.82, 1.12),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const frontFillMesh = new THREE.Mesh(frontFillGeo, frontFillMat);
    frontFillMesh.position.set(10, 4, 11);
    frontFillMesh.lookAt(0, 0, 0);
    envScene.add(frontFillMesh);

    const sideFillGeo = new THREE.PlaneGeometry(14, 9);
    const sideFillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.95, 1.56, 0.96),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const sideFillMesh = new THREE.Mesh(sideFillGeo, sideFillMat);
    sideFillMesh.position.set(-12, 2, -6);
    sideFillMesh.lookAt(0, 0, 0);
    envScene.add(sideFillMesh);

    // Crisp crown overhead highlight ring for top metallic facets & glass specular pinpoints
    const ringGeo = new THREE.RingGeometry(2.5, 5.8, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.02, 1.38),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(0, 14, 0);
    ringMesh.rotation.x = Math.PI / 2;
    envScene.add(ringMesh);

    // Subtle cool sapphire-moonlight rim reflection on upper-right back
    const rimGeo = new THREE.PlaneGeometry(10, 12);
    const rimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.95, 1.25, 1.95),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.set(11, 8, -11);
    rimMesh.lookAt(0, 0, 0);
    envScene.add(rimMesh);

    // Warm moonlit snow bounce underneath so bell skirts & baubles reflect rich champagne gold
    const bounceGeo = new THREE.CircleGeometry(15, 24);
    const bounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.15, 0.88, 0.48),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const bounceMesh = new THREE.Mesh(bounceGeo, bounceMat);
    bounceMesh.position.set(0, -10, 0);
    bounceMesh.rotation.x = -Math.PI / 2;
    envScene.add(bounceMesh);

    let currentEnvRT: THREE.WebGLRenderTarget | null = null;
    const rebuildEnv = () => {
      if (disposed) return;
      const nextRT = pmrem.fromScene(envScene, 0.032);
      if (currentEnvRT) currentEnvRT.dispose();
      currentEnvRT = nextRT;
      scene.environment = nextRT.texture;
      scene.environmentIntensity = 1.42;
      invalidate();
    };

    // Immediate fallback bake before async texture arrives
    rebuildEnv();

    const loader = new THREE.TextureLoader();
    const skyEnvTex = loader.load(SKY_BG_URL, (loaded) => {
      if (disposed) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.mapping = THREE.EquirectangularReflectionMapping;
      domeMat.map = loaded;
      domeMat.color.setRGB(1.45, 1.38, 1.60);
      domeMat.needsUpdate = true;
      rebuildEnv();
    });

    return () => {
      disposed = true;
      if (scene.environment === currentEnvRT?.texture) {
        scene.environment = null;
      }
      currentEnvRT?.dispose();
      skyEnvTex.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      keyGeo.dispose();
      keyMat.dispose();
      frontFillGeo.dispose();
      frontFillMat.dispose();
      sideFillGeo.dispose();
      sideFillMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      bounceGeo.dispose();
      bounceMat.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);

  return null;
});

const SKY_VERT = /* glsl */ `
  varying vec2 vScreenUv;
  void main() {
    vScreenUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.99999, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uIntroCosmos;
  uniform float uHasSky;
  uniform sampler2D uSkyMap;
  varying vec2 vScreenUv;

  void main() {
    vec2 screenUv = clamp(vScreenUv, 0.0, 1.0);

    // Fallback deep purple-indigo night sky gradient matching sky-lasilla-graded.jpg
    float h = screenUv.y;
    vec3 fallbackCol = mix(vec3(0.010, 0.008, 0.032), vec3(0.020, 0.016, 0.058), smoothstep(0.0, 0.55, h));
    fallbackCol = mix(fallbackCol, vec3(0.014, 0.010, 0.045), smoothstep(0.55, 1.0, h));

    vec3 col = fallbackCol;
    if (uHasSky > 0.5) {
      // Locked strictly to viewport screen coordinates so Milky Way photo stays stationary;
      // gently bias sampling upward so the luminous Milky Way band sits clearly in the upper sky
      vec2 skyUv = vec2(screenUv.x, clamp(screenUv.y * 0.86, 0.0, 1.0));
      vec3 skyTex = texture2D(uSkyMap, skyUv).rgb;
      vec3 root = sqrt(max(skyTex, vec3(0.0)));
      vec3 lifted = mix(root, skyTex, 0.14) * 2.05;
      float lum = dot(lifted, vec3(0.299, 0.587, 0.114));
      vec3 milkyWay = mix(lifted * 0.82, lifted * 1.32, smoothstep(0.10, 0.48, lum));
      col = milkyWay * vec3(1.04, 1.07, 1.24);
    }

    if (uIntroCosmos > 0.001) {
      col *= mix(1.0, 1.15, uIntroCosmos);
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
  uniform sampler2D uMap;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    // Fade out baked upper sky and blend bottom smoothly into horizon snow
    float topFade = smoothstep(0.95, 0.72, vUv.y);
    float bottomFade = smoothstep(0.0, 0.16, vUv.y);
    float alpha = tex.a * bottomFade * topFade * 0.94;
    if (alpha < 0.005) discard;

    // Distant snow mountains: brighter cool moonlit alpine blue-silver silhouette
    vec3 col = tex.rgb * vec3(1.42, 1.58, 1.95) * 1.65;
    gl_FragColor = vec4(col, alpha);
  }
`;

const PINES_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    float topFade = smoothstep(0.96, 0.74, vUv.y);
    float bottomFade = smoothstep(0.0, 0.14, vUv.y);

    // "松林在两侧" - subtle clearing directly behind the central tree boughs,
    // dense pine forest silhouettes prominent on left and right flanks
    float flankDist = abs(vUv.x - 0.5);
    float flankDensity = mix(0.45, 1.0, smoothstep(0.04, 0.20, flankDist));

    float alpha = tex.a * bottomFade * topFade * flankDensity * 0.96;
    if (alpha < 0.005) discard;

    // Near pine forest: noticeably darker grounded silhouette in front of the mist band
    vec3 col = tex.rgb * vec3(0.24, 0.28, 0.36) * 0.56;
    gl_FragColor = vec4(col, alpha);
  }
`;

function createStaticMistTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(256, 64);
    const data = img.data;
    for (let y = 0; y < 64; y++) {
      const v = 1 - y / 63;
      const band = Math.exp(-Math.pow((v - 0.44) / 0.24, 2));
      const r = Math.round(255 * (0.32 + 0.14 * band));
      const g = Math.round(255 * (0.36 + 0.16 * band));
      const b = Math.round(255 * (0.50 + 0.18 * band));
      for (let x = 0; x < 256; x++) {
        const u = x / 255;
        const wave = 0.86 + 0.14 * Math.sin(u * Math.PI * 6 + v * 2.0);
        const alpha = Math.round(255 * band * wave * 0.34);
        const idx = (y * 256 + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createStaticAuroraTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(512, 128);
    const data = img.data;
    for (let y = 0; y < 128; y++) {
      const v = 1 - y / 127;
      for (let x = 0; x < 512; x++) {
        const u = x / 511;
        const edgeX =
          THREE.MathUtils.smoothstep(u, 0.0, 0.22) *
          (1 - THREE.MathUtils.smoothstep(u, 0.78, 1.0));
        const waveCenter = 0.48 + 0.14 * Math.sin(u * 5.2) + 0.06 * Math.cos(u * 9.5);
        const distY = v - waveCenter;
        const bottomSharp = THREE.MathUtils.smoothstep(distY, -0.18, 0.02);
        const topFade = 1 - THREE.MathUtils.smoothstep(distY, 0.04, 0.44);
        const curtain =
          0.58 +
          0.26 * Math.sin(u * 42.0 + v * 3.0) +
          0.16 * Math.cos(u * 85.0 - v * 4.0);
        const intensity = Math.max(0, Math.min(1, edgeX * bottomSharp * topFade * curtain));

        const t1 = THREE.MathUtils.smoothstep(distY, -0.04, 0.18);
        const t2 = THREE.MathUtils.smoothstep(distY, 0.14, 0.40);
        let r = THREE.MathUtils.lerp(0.28, 0.11, t1);
        let g = THREE.MathUtils.lerp(0.96, 0.86, t1);
        let b = THREE.MathUtils.lerp(0.78, 0.68, t1);
        r = THREE.MathUtils.lerp(r, 0.26, t2);
        g = THREE.MathUtils.lerp(g, 0.20, t2);
        b = THREE.MathUtils.lerp(b, 0.62, t2);

        const a = Math.min(1, intensity * 0.44);
        const idx = (y * 512 + x) * 4;
        data[idx] = Math.round(r * 255);
        data[idx + 1] = Math.round(g * 255);
        data[idx + 2] = Math.round(b * 255);
        data[idx + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStaticMoonTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const angle = -0.46;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const moonR = 0.27;
    for (let y = 0; y < size; y++) {
      const py = (1 - y / (size - 1) - 0.5) * 2;
      for (let x = 0; x < size; x++) {
        const px = (x / (size - 1) - 0.5) * 2;
        const d = Math.hypot(px, py);
        const haloOuter = Math.exp(-d * 3.1) * 0.46;
        const haloInner = Math.exp(-d * 6.8) * 0.42;

        const rx = px * ca - py * sa;
        const ry = px * sa + py * ca;
        const lenR = Math.hypot(rx, ry);
        const outerDisk = 1 - THREE.MathUtils.smoothstep(lenR, moonR - 0.014, moonR + 0.014);
        const lenS = Math.hypot(rx + 0.115, ry - 0.055);
        const shadowMask = THREE.MathUtils.smoothstep(
          lenS,
          moonR * 0.88 - 0.022,
          moonR * 0.88 + 0.022
        );
        const crescent = outerDisk * shadowMask;
        const limb = THREE.MathUtils.smoothstep(lenR, moonR, 0.05) * 0.18 + 0.82;

        const mR = 1.0 * crescent * limb * 1.45;
        const mG = 0.97 * crescent * limb * 1.45;
        const mB = 0.88 * crescent * limb * 1.45;

        const hScale = 1 - crescent * 0.45;
        const hR = (0.68 * haloOuter + 1.0 * haloInner) * hScale;
        const hG = (0.78 * haloOuter + 0.93 * haloInner) * hScale;
        const hB = (1.0 * haloOuter + 0.76 * haloInner) * hScale;

        const alpha = Math.min(1, crescent + haloOuter + haloInner);
        const idx = (y * size + x) * 4;
        data[idx] = Math.min(255, Math.round((mR + hR) * 255));
        data[idx + 1] = Math.min(255, Math.round((mG + hG) * 255));
        data[idx + 2] = Math.min(255, Math.round((mB + hB) * 255));
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Authentic photographed starry night sky (La Silla Milky Way) with static pre-baked
 * aurora ribbon, crescent moon, atmospheric mist separation, far snow peaks, and near pine silhouettes.
 */
const AuroraNightBackdrop = memo(function AuroraNightBackdrop({
  introCtrlRef,
}: {
  introCtrlRef: React.MutableRefObject<IntroControllerState>;
}) {
  const { invalidate } = useThree();

  const skyMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const moonMeshRef = useRef<THREE.Mesh>(null);

  const { skyTex, mountainTex, pinesTex, mistTex, auroraTex, moonTex, auroraGeo } = useMemo(() => {
    const loader = new THREE.TextureLoader();

    const sTex = loader.load(SKY_BG_URL, (loaded) => {
      loaded.needsUpdate = true;
      if (skyMatRef.current) {
        skyMatRef.current.uniforms.uHasSky.value = 1;
      }
      invalidate();
    });
    sTex.colorSpace = THREE.SRGBColorSpace;
    sTex.wrapS = THREE.ClampToEdgeWrapping;
    sTex.wrapT = THREE.ClampToEdgeWrapping;
    sTex.minFilter = THREE.LinearMipmapLinearFilter;
    sTex.magFilter = THREE.LinearFilter;

    const mTex = loader.load(MOUNTAINS_FAR_URL, () => invalidate());
    mTex.colorSpace = THREE.SRGBColorSpace;
    mTex.wrapS = THREE.RepeatWrapping;
    mTex.wrapT = THREE.ClampToEdgeWrapping;
    mTex.minFilter = THREE.LinearMipmapLinearFilter;

    const pTex = loader.load(PINES_NEAR_URL, () => invalidate());
    pTex.colorSpace = THREE.SRGBColorSpace;
    pTex.wrapS = THREE.RepeatWrapping;
    pTex.wrapT = THREE.ClampToEdgeWrapping;
    pTex.minFilter = THREE.LinearMipmapLinearFilter;

    // Pre-curve aurora plane once on CPU so it renders as a single static textured mesh
    const aGeo = new THREE.PlaneGeometry(52, 10.5, 16, 2);
    const posAttr = aGeo.attributes.position as THREE.BufferAttribute;
    const uvAttr = aGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const u = uvAttr.getX(i);
      const xNorm = (u - 0.5) * 2;
      posAttr.setZ(i, posAttr.getZ(i) + xNorm * xNorm * 4.5);
      posAttr.setY(i, posAttr.getY(i) - xNorm * xNorm * 1.4);
    }
    posAttr.needsUpdate = true;

    return {
      skyTex: sTex,
      mountainTex: mTex,
      pinesTex: pTex,
      mistTex: createStaticMistTexture(),
      auroraTex: createStaticAuroraTexture(),
      moonTex: createStaticMoonTexture(),
      auroraGeo: aGeo,
    };
  }, [invalidate]);

  const skyMat = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uIntroCosmos: { value: introCtrlRef.current.cosmosMix },
        uHasSky: { value: skyTex.image ? 1 : 0 },
        uSkyMap: { value: skyTex },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    skyMatRef.current = mat;
    return mat;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skyTex]);

  const mountainMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: mountainTex },
        },
        vertexShader: MOUNTAIN_VERT,
        fragmentShader: MOUNTAIN_FRAG,
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [mountainTex]
  );

  const mistMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: mistTex,
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [mistTex]
  );

  const pinesMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: pinesTex },
        },
        vertexShader: MOUNTAIN_VERT,
        fragmentShader: PINES_FRAG,
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [pinesTex]
  );

  const auroraMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: auroraTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      }),
    [auroraTex]
  );

  const moonMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: moonTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    [moonTex]
  );

  // Gentle distant twinkle accents that complement the real photographed Milky Way without visual clash
  const { starGeo } = useMemo(() => {
    const rand = mulberry32(314159);
    const count = 38;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [
      new THREE.Color('#f4f6ff'),
      new THREE.Color('#bed2ff'),
      new THREE.Color('#ffe8c4'),
    ];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 88;
      pos[i * 3 + 1] = 6 + rand() * 32;
      pos[i * 3 + 2] = -22 - rand() * 26;
      const c = palette[Math.floor(rand() * palette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    return { starGeo: geo };
  }, []);

  useEffect(() => {
    return () => {
      skyMat.dispose();
      mountainMat.dispose();
      mistMat.dispose();
      pinesMat.dispose();
      auroraMat.dispose();
      auroraGeo.dispose();
      moonMat.dispose();
      starGeo.dispose();
      skyTex.dispose();
      mountainTex.dispose();
      pinesTex.dispose();
      mistTex.dispose();
      auroraTex.dispose();
      moonTex.dispose();
    };
  }, [
    skyMat,
    mountainMat,
    mistMat,
    pinesMat,
    auroraMat,
    auroraGeo,
    moonMat,
    starGeo,
    skyTex,
    mountainTex,
    pinesTex,
    mistTex,
    auroraTex,
    moonTex,
  ]);

  useFrame(({ camera }) => {
    skyMat.uniforms.uIntroCosmos.value = introCtrlRef.current.cosmosMix;
    if (moonMeshRef.current) {
      moonMeshRef.current.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <group>
      {/* Screen-locked real La Silla night sky photograph (2-triangle clip-space quad) */}
      <mesh material={skyMat} renderOrder={-10} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>

      {/* Static pre-baked teal-green aurora ribbon arching softly across upper sky */}
      <mesh position={[-1.0, 17.8, -34]} geometry={auroraGeo} material={auroraMat} renderOrder={-8} frustumCulled={false} />

      {/* Crescent moon with soft golden-silver halo in upper-right sky */}
      <mesh
        ref={moonMeshRef}
        position={[6.1, 17.8, -28]}
        material={moonMat}
        renderOrder={-7}
        frustumCulled={false}
      >
        <planeGeometry args={[6.2, 6.2]} />
      </mesh>

      {/* Real photographic Far Snowy Mountain Peaks layer along horizon */}
      <mesh
        position={[0, TREE_BASE_Y - 0.98 + 4.1, 0]}
        rotation={[0, -Math.PI * 0.5, 0]}
        material={mountainMat}
        renderOrder={-6}
      >
        <cylinderGeometry args={[56, 56, 10.5, 48, 1, true]} />
      </mesh>

      {/* Static pre-baked atmospheric horizon mist band separating distant snow peaks from near pine forest */}
      <mesh
        position={[0, TREE_BASE_Y - 0.98 + 3.6, 0]}
        rotation={[0, -Math.PI * 0.5, 0]}
        material={mistMat}
        renderOrder={-5}
      >
        <cylinderGeometry args={[50, 50, 6.2, 48, 1, true]} />
      </mesh>

      {/* Real photographic Near Conifer Pine silhouettes framing left & right horizon */}
      <mesh
        position={[0, TREE_BASE_Y - 0.98 + 2.9, 0]}
        rotation={[0, -Math.PI * 0.5, 0]}
        material={pinesMat}
        renderOrder={-4}
      >
        <cylinderGeometry args={[44, 44, 8.2, 48, 1, true]} />
      </mesh>

      {/* Subtle sparkling distant starlight pinpoints */}
      <points geometry={starGeo}>
        <pointsMaterial
          size={0.18}
          vertexColors
          transparent
          opacity={0.82}
          blending={THREE.AdditiveBlending}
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
  attribute float aBokeh;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vOpacity;
  varying float vBokeh;

  void main() {
    vec3 p = position;
    float span = 27.0;
    p.y = mod(position.y - uTime * aSpeed + 3.5, span) - 3.5;
    p.x += sin(uTime * 0.62 + aPhase) * (0.35 + aScale * 0.25);
    p.z += cos(uTime * 0.48 + aPhase * 1.25) * 0.18;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aScale * uPixelRatio * (260.0 / max(1.0, -mvPos.z)), 2.2, 54.0);
    vOpacity = aOpacity;
    vBokeh = aBokeh;
  }
`;

const SNOW_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vOpacity;
  varying float vBokeh;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    vec2 c = gl_PointCoord - vec2(0.5);
    float d2 = dot(c, c) * 4.0;
    float softDisc = max(0.0, 1.0 - d2);
    softDisc *= softDisc;
    float alphaMix = mix(tex.a, softDisc * 0.85 + tex.a * 0.35, vBokeh);
    if (alphaMix < 0.015) discard;
    vec3 snowCol = mix(tex.rgb, vec3(0.92, 0.94, 1.0), vBokeh * 0.45);
    gl_FragColor = vec4(snowCol, alphaMix * vOpacity);
  }
`;

/**
 * Crystalline 6-point snowflake particles with 3-layer parallax depth (near, mid, far).
 * Near: larger soft depth-of-field bokeh foreground drift.
 * Mid: crisp ambient tree-surrounding snowflakes.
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
      ctx.strokeStyle = 'rgba(240, 247, 255, 0.96)';
      ctx.lineWidth = 2.3;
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
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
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
    // 3 distinct parallax depth layers: Near (65 bokeh), Mid (185 crisp), Far (160 tiny) = 410 flakes
    const nearCount = 65;
    const midCount = 185;
    const farCount = 160;
    const totalCount = nearCount + midCount + farCount;

    const pos = new Float32Array(totalCount * 3);
    const spd = new Float32Array(totalCount);
    const phases = new Float32Array(totalCount);
    const scales = new Float32Array(totalCount);
    const opacities = new Float32Array(totalCount);
    const bokeh = new Float32Array(totalCount);

    let idx = 0;

    // 1. Near Layer: foreground close to camera, large soft glowing bokeh flakes
    for (let i = 0; i < nearCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 32;
      pos[idx * 3 + 1] = -2 + rand() * 23;
      pos[idx * 3 + 2] = 7.5 + rand() * 10.5;
      spd[idx] = 1.55 + rand() * 0.9;
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.92 + rand() * 0.62;
      opacities[idx] = 0.36 + rand() * 0.16;
      bokeh[idx] = 0.85;
    }

    // 2. Mid Layer: crisp snowflakes drifting around the tree
    for (let i = 0; i < midCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 38;
      pos[idx * 3 + 1] = -2.5 + rand() * 24;
      pos[idx * 3 + 2] = -7.5 + rand() * 14.5;
      spd[idx] = 0.8 + rand() * 0.48;
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.36 + rand() * 0.24;
      opacities[idx] = 0.54 + rand() * 0.22;
      bokeh[idx] = 0.18;
    }

    // 3. Far Layer: tiny distant falling snow dots
    for (let i = 0; i < farCount; i++, idx++) {
      pos[idx * 3] = (rand() - 0.5) * 50;
      pos[idx * 3 + 1] = -1 + rand() * 26;
      pos[idx * 3 + 2] = -28.0 + rand() * 19.0;
      spd[idx] = 0.32 + rand() * 0.26;
      phases[idx] = rand() * Math.PI * 2;
      scales[idx] = 0.15 + rand() * 0.14;
      opacities[idx] = 0.30 + rand() * 0.18;
      bokeh[idx] = 0.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(spd, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));
    geo.setAttribute('aBokeh', new THREE.BufferAttribute(bokeh, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: {
          value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.35) : 1,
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
    material.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 1.5);
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
});

const BallroomFloor = memo(function BallroomFloor({
  isSoftwareGl,
  isMobile,
}: {
  isSoftwareGl: boolean;
  isMobile: boolean;
}) {
  const floorY = TREE_BASE_Y - 0.98;
  const { snowColorTex, snowRoughnessTex, goldMistTexture, snowSparkleGeo } = useMemo(() => {
    // 1. Sculpted warm moonlit winter snowfield: luminous golden-amber center fading into warm ivory-taupe moonlit snow
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = 1024;
    colorCanvas.height = 1024;
    const cCtx = colorCanvas.getContext('2d');
    if (cCtx) {
      const grad = cCtx.createRadialGradient(512, 512, 14, 512, 512, 512);
      grad.addColorStop(0.0, '#6b4e24'); // warm champagne-gold center pool under tree
      grad.addColorStop(0.14, '#4d3a22');
      grad.addColorStop(0.30, '#362b21'); // warm moonlit taupe snow
      grad.addColorStop(0.55, '#251d18');
      grad.addColorStop(0.82, '#171211');
      grad.addColorStop(1.0, '#0e0a0b');
      cCtx.fillStyle = grad;
      cCtx.fillRect(0, 0, 1024, 1024);

      // Soft snowdrift waves & warm moonlit ivory snow highlights
      const rand = mulberry32(4242026);
      for (let i = 0; i < 1800; i++) {
        const x = rand() * 1024;
        const y = rand() * 1024;
        const dx = (x - 512) / 512;
        const dy = (y - 512) / 512;
        if (dx * dx + dy * dy > 0.72) continue;
        const r = 8 + rand() * 44;
        const g = cCtx.createRadialGradient(x, y, 0, x, y, r);
        const bright = rand() > 0.34 ? 'rgba(255, 240, 212, 0.085)' : 'rgba(38, 26, 16, 0.055)';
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
      rCtx.fillStyle = '#4c4c4c';
      rCtx.fillRect(0, 0, 256, 256);
      const rand = mulberry32(771122);
      for (let i = 0; i < 2800; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const w = 1 + rand() * 5;
        const h = 1 + rand() * 3;
        const v = Math.floor(42 + rand() * 98);
        rCtx.fillStyle = `rgb(${v},${v},${v})`;
        rCtx.fillRect(x, y, w, h);
      }
    }
    const rTex = new THREE.CanvasTexture(roughCanvas);
    rTex.wrapS = THREE.RepeatWrapping;
    rTex.wrapT = THREE.RepeatWrapping;
    rTex.repeat.set(22, 22);

    // 3. Explicit warm-gold light pool under tree: bright luminous golden center fading smoothly outward
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 256;
    mistCanvas.height = 256;
    const mCtx = mistCanvas.getContext('2d');
    if (mCtx) {
      const grad = mCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0.0, 'rgba(255, 226, 136, 0.98)');
      grad.addColorStop(0.16, 'rgba(255, 198, 82, 0.82)');
      grad.addColorStop(0.35, 'rgba(220, 150, 44, 0.46)');
      grad.addColorStop(0.58, 'rgba(132, 80, 18, 0.16)');
      grad.addColorStop(0.80, 'rgba(54, 30, 6, 0.03)');
      grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, 256, 256);
    }
    const mTex = new THREE.CanvasTexture(mistCanvas);
    mTex.colorSpace = THREE.SRGBColorSpace;

    // 4. Crisp icy snow crust sparkles concentrated toward the warm center pool
    const sparkleRand = mulberry32(2026991);
    const sparkleCount = 280;
    const sPos = new Float32Array(sparkleCount * 3);
    const sCol = new Float32Array(sparkleCount * 3);
    for (let i = 0; i < sparkleCount; i++) {
      const ang = sparkleRand() * Math.PI * 2;
      const r = 2.2 + Math.pow(sparkleRand(), 0.72) * 18.0;
      sPos[i * 3] = Math.cos(ang) * r;
      sPos[i * 3 + 1] = 0.035;
      sPos[i * 3 + 2] = Math.sin(ang) * r;
      const isWarm = r < 8.5 && sparkleRand() > 0.25;
      if (isWarm) {
        sCol[i * 3] = 1.0;
        sCol[i * 3 + 1] = 0.90;
        sCol[i * 3 + 2] = 0.66;
      } else {
        sCol[i * 3] = 0.96;
        sCol[i * 3 + 1] = 0.89;
        sCol[i * 3 + 2] = 0.78;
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
      {/* Moonlit winter snowfield with specular reflection & warm golden center pool */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[70, 72]} />
        {isSoftwareGl || isMobile ? (
          <meshStandardMaterial
            map={snowColorTex}
            emissive="#2c2012"
            emissiveMap={snowColorTex}
            emissiveIntensity={0.36}
            roughnessMap={snowRoughnessTex}
            bumpMap={snowRoughnessTex}
            bumpScale={0.03}
            roughness={0.34}
            metalness={0.14}
            envMapIntensity={1.12}
          />
        ) : (
          <MeshReflectorMaterial
            mirror={0.54}
            blur={[128, 48]}
            resolution={256}
            mixBlur={0.76}
            mixStrength={1.42}
            mixContrast={1.12}
            depthScale={0.18}
            minDepthThreshold={0.35}
            maxDepthThreshold={1.6}
            map={snowColorTex}
            emissive="#2c2012"
            emissiveMap={snowColorTex}
            emissiveIntensity={0.34}
            roughnessMap={snowRoughnessTex}
            roughness={0.34}
            metalness={0.16}
            envMapIntensity={1.10}
          />
        )}
      </mesh>

      {/* Explicit warm-gold pool on snow: luminous bright center around tree & gifts fading outward */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0.6]}>
        <planeGeometry args={[22.0, 22.0]} />
        <meshBasicMaterial
          map={goldMistTexture}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          opacity={0.98}
        />
      </mesh>

      {/* Crystalline snow sparkles across the snowfield */}
      <points geometry={snowSparkleGeo}>
        <pointsMaterial
          size={0.10}
          vertexColors
          transparent
          opacity={0.68}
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
  const isMobile = useMemo(() => detectMobileDevice(), []);
  const initialDpr = useMemo(() => {
    if (isSoftwareGl) return 1;
    const dev = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return isMobile ? Math.min(Math.max(dev, 1), 1.2) : Math.min(Math.max(dev, 1), 1.5);
  }, [isSoftwareGl, isMobile]);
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
        backgroundImage: `url('${SKY_BG_URL}')`,
        backgroundSize: '100% 100%',
        backgroundPosition: 'center',
      }}
    >
      <Canvas
        frameloop={paused ? 'demand' : 'always'}
        dpr={initialDpr}
        camera={{ position: [0, 3.85, 23.0], fov: 45, near: 0.1, far: 150 }}
        gl={{
          antialias: !isSoftwareGl && !isMobile,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.92,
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
        <fogExp2 attach="fog" args={['#141016', 0.0068]} />

        <Suspense fallback={null}>
          <AdaptiveDprController isSoftwareGl={isSoftwareGl} initialDpr={initialDpr} />
          <IntroTimelineDriver introStage={introStage} introCtrlRef={introCtrlRef} />
          <LobbyEnvironment />

          {/* Cinematic light hierarchy: upper-left warm champagne key light leaving rich shadow depth on lower-right */}
          <hemisphereLight args={['#4a4488', '#141010', 0.38]} />
          <directionalLight position={[-11, 16, 11]} intensity={2.45} color="#ffe1a8" />
          <directionalLight position={[12, 13, -12]} intensity={0.72} color="#8caef0" />
          <pointLight
            position={[-1.4, 5.2, 2.4]}
            intensity={mode === 'FORMED' ? 1.25 : 0.4}
            distance={13.5}
            decay={1.9}
            color="#ffd588"
          />
          <pointLight
            position={[-0.6, TREE_BASE_Y + 0.5, 3.8]}
            intensity={mode === 'FORMED' ? 2.55 : 0.35}
            distance={12.0}
            decay={1.75}
            color="#ffd480"
          />
          <pointLight
            position={[-3.8, TREE_BASE_Y + 0.3, 4.4]}
            intensity={mode === 'FORMED' ? 1.45 : 0.25}
            distance={10.5}
            decay={1.75}
            color="#ffd07c"
          />
          <pointLight
            position={[0, TREE_BASE_Y + 0.15, 1.0]}
            intensity={mode === 'FORMED' ? 2.85 : 0.6}
            distance={11.5}
            decay={1.75}
            color="#ffc458"
          />
          <pointLight
            position={[0, TREE_BASE_Y - 0.1, -3.9]}
            intensity={mode === 'FORMED' ? 0.75 : 0.2}
            distance={9.5}
            decay={1.8}
            color="#d8a85c"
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
            count={52}
            scale={[24, 16, 24]}
            position={[0, 4, 0]}
            size={1.35}
            speed={0.25}
            opacity={0.30}
            color="#f3dbb0"
          />

          <BallroomFloor isSoftwareGl={isSoftwareGl} isMobile={isMobile} />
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
              {!isMobile ? (
                <DepthOfField
                  target={[0, TREE_CENTER_Y - 0.65, 0.8]}
                  focalLength={0.032}
                  bokehScale={1.85}
                  resolutionScale={0.5}
                />
              ) : (
                <></>
              )}
              <Bloom
                luminanceThreshold={0.95}
                intensity={isMobile ? 0.34 : 0.36}
                levels={isMobile ? 3 : 5}
                resolutionScale={isMobile ? 0.25 : 0.45}
                mipmapBlur
                radius={isMobile ? 0.28 : 0.32}
              />
              <Vignette eskil={false} offset={0.25} darkness={0.58} />
              <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            </EffectComposer>
          )}
        </Suspense>
      </Canvas>
    </div>
  );
}
