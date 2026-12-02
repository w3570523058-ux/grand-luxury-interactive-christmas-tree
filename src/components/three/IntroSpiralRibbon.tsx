import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { IntroControllerState } from './LuxuryScene';
import {
  TREE_BASE_Y,
  TREE_HEIGHT,
  getTreeConeRadiusAtHeight,
  mulberry32,
} from '../../utils/treeMath';

interface IntroSpiralRibbonProps {
  introCtrlRef: React.MutableRefObject<IntroControllerState>;
}

const RIBBON_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RIBBON_FRAG = /* glsl */ `
  uniform float uHead;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    float p = vUv.x;
    float aheadMask = 1.0 - smoothstep(uHead - 0.01, uHead + 0.005, p);
    float tailMask = smoothstep(uHead - 0.38, uHead - 0.02, p);
    float ribbonMask = aheadMask * tailMask;
    if (ribbonMask < 0.004) discard;

    float headHot = smoothstep(uHead - 0.06, uHead, p) * aheadMask;
    float coreSoft = pow(max(0.0, abs(dot(normalize(vNormal), normalize(vViewDir)))), 0.55);
    float shimmer = 0.86 + 0.14 * sin(p * 78.0 - uTime * 8.5);

    vec3 warmGold = vec3(1.25, 0.78, 0.24);
    vec3 champagne = vec3(1.85, 1.45, 0.78);
    vec3 cometWhite = vec3(2.85, 2.45, 1.72);

    vec3 col = mix(warmGold, champagne, tailMask * 0.72) * shimmer;
    col = mix(col, cometWhite, headHot);

    float alpha = ribbonMask * (0.42 + 0.58 * coreSoft) * uOpacity * (0.68 + 0.65 * headHot);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

const WAKE_COUNT = 140;
const _headPos = new THREE.Vector3();
const _wakePos = new THREE.Vector3();

/**
 * Hero cinematic golden light ribbon that spirals upward from the tree base
 * right after the intro video ends, leading the bottom-to-top particle assembly.
 */
export const IntroSpiralRibbon = memo(function IntroSpiralRibbon({
  introCtrlRef,
}: IntroSpiralRibbonProps) {
  const groupRef = useRef<THREE.Group>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const headLightRef = useRef<THREE.PointLight>(null);
  const headMatRef = useRef<THREE.SpriteMaterial>(null);
  const wakeRef = useRef<THREE.Points>(null);

  const {
    curve,
    tubeGeo,
    tubeMat,
    haloGeo,
    haloMat,
    headSpriteTex,
    wakeGeo,
    wakeMat,
    wakeOffsets,
  } = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const steps = 144;
    const turns = 6.5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const h = -0.04 + t * 1.09; // spans from pedestal skirt (-0.04) up to star apex (1.05)
      const y = TREE_BASE_Y + h * TREE_HEIGHT;
      const baseR =
        h < 0
          ? getTreeConeRadiusAtHeight(0) * (1.0 - h * 0.8)
          : getTreeConeRadiusAtHeight(Math.min(0.995, h));
      const r = baseR + 0.30;
      const theta = h * Math.PI * 2 * turns - 0.65;
      pts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }
    const spiralCurve = new THREE.CatmullRomCurve3(pts);

    const tGeo = new THREE.TubeGeometry(spiralCurve, 260, 0.068, 8, false);
    const hGeo = new THREE.TubeGeometry(spiralCurve, 220, 0.165, 8, false);

    const tMat = new THREE.ShaderMaterial({
      uniforms: {
        uHead: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const hMat = new THREE.ShaderMaterial({
      uniforms: {
        uHead: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    // Crisp luminous sprite for the leading comet star head
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 128;
    spriteCanvas.height = 128;
    const sCtx = spriteCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0.0, 'rgba(255, 252, 236, 1.0)');
      grad.addColorStop(0.18, 'rgba(255, 230, 155, 0.85)');
      grad.addColorStop(0.45, 'rgba(255, 194, 82, 0.32)');
      grad.addColorStop(1.0, 'rgba(255, 175, 50, 0.0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 128, 128);
    }
    const spriteTex = new THREE.CanvasTexture(spriteCanvas);
    spriteTex.colorSpace = THREE.SRGBColorSpace;

    // Trailing golden sparks shedding behind the moving ribbon comet head
    const rand = mulberry32(20261225);
    const wPos = new Float32Array(WAKE_COUNT * 3);
    const wCol = new Float32Array(WAKE_COUNT * 3);
    const offsets = new Float32Array(WAKE_COUNT * 4); // lagU, radialJitter, yJitter, phase
    for (let i = 0; i < WAKE_COUNT; i++) {
      offsets[i * 4] = Math.pow(rand(), 1.3) * 0.30; // lag behind head along spiral
      offsets[i * 4 + 1] = (rand() - 0.5) * 0.55;
      offsets[i * 4 + 2] = (rand() - 0.5) * 0.48;
      offsets[i * 4 + 3] = rand() * Math.PI * 2;
      const warm = rand();
      wCol[i * 3] = 1.45;
      wCol[i * 3 + 1] = 1.08 + warm * 0.25;
      wCol[i * 3 + 2] = 0.48 + warm * 0.35;
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    wGeo.setAttribute('color', new THREE.BufferAttribute(wCol, 3));
    const wMat = new THREE.PointsMaterial({
      size: 0.18,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });

    return {
      curve: spiralCurve,
      tubeGeo: tGeo,
      tubeMat: tMat,
      haloGeo: hGeo,
      haloMat: hMat,
      headSpriteTex: spriteTex,
      wakeGeo: wGeo,
      wakeMat: wMat,
      wakeOffsets: offsets,
    };
  }, []);

  useEffect(() => {
    return () => {
      tubeGeo.dispose();
      tubeMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      headSpriteTex.dispose();
      wakeGeo.dispose();
      wakeMat.dispose();
    };
  }, [tubeGeo, tubeMat, haloGeo, haloMat, headSpriteTex, wakeGeo, wakeMat]);

  useFrame((state) => {
    const ctrl = introCtrlRef.current;
    const opacity = ctrl.ribbonOpacity;
    const grp = groupRef.current;
    if (!grp) return;

    if (!ctrl.active || opacity <= 0.002) {
      grp.visible = false;
      if (headLightRef.current) headLightRef.current.intensity = 0;
      return;
    }

    grp.visible = true;
    const t = state.clock.elapsedTime;
    const head = THREE.MathUtils.clamp(ctrl.ribbonHead, 0, 1);

    tubeMat.uniforms.uHead.value = head;
    tubeMat.uniforms.uOpacity.value = opacity;
    tubeMat.uniforms.uTime.value = t;

    haloMat.uniforms.uHead.value = head;
    haloMat.uniforms.uOpacity.value = opacity * 0.42;
    haloMat.uniforms.uTime.value = t;

    curve.getPointAt(head, _headPos);
    if (headGroupRef.current) {
      headGroupRef.current.position.copy(_headPos);
      const pulse = 1.65 + 0.25 * Math.sin(t * 14.0);
      headGroupRef.current.scale.setScalar(pulse);
    }
    if (headMatRef.current) {
      headMatRef.current.opacity = Math.min(1, opacity * 1.15);
    }
    if (headLightRef.current) {
      headLightRef.current.position.copy(_headPos);
      headLightRef.current.intensity = 3.2 * opacity;
    }

    if (wakeRef.current) {
      const posAttr = wakeGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < WAKE_COUNT; i++) {
        const lag = wakeOffsets[i * 4];
        const rJit = wakeOffsets[i * 4 + 1];
        const yJit = wakeOffsets[i * 4 + 2];
        const phase = wakeOffsets[i * 4 + 3];
        const u = Math.max(0, head - lag);
        if (head - lag < 0) {
          posAttr.setXYZ(i, _headPos.x, _headPos.y, _headPos.z);
        } else {
          curve.getPointAt(u, _wakePos);
          const swirl = t * 3.5 + phase;
          const spread = 0.25 + lag * 2.1;
          posAttr.setXYZ(
            i,
            _wakePos.x + Math.cos(swirl) * rJit * spread,
            _wakePos.y + yJit * spread,
            _wakePos.z + Math.sin(swirl) * rJit * spread
          );
        }
      }
      posAttr.needsUpdate = true;
      wakeMat.opacity = 0.85 * opacity;
    }
  });

  return (
    <group ref={groupRef} visible={false} renderOrder={4}>
      <mesh geometry={tubeGeo} material={tubeMat} renderOrder={4} />
      <mesh geometry={haloGeo} material={haloMat} renderOrder={4} />
      <group ref={headGroupRef}>
        <sprite renderOrder={5}>
          <spriteMaterial
            ref={headMatRef}
            map={headSpriteTex}
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      </group>
      <pointLight
        ref={headLightRef}
        intensity={0}
        distance={9.5}
        decay={1.8}
        color="#ffd87d"
      />
      <points ref={wakeRef} geometry={wakeGeo} material={wakeMat} frustumCulled={false} renderOrder={4} />
    </group>
  );
});
