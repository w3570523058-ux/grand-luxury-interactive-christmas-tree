import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { PolaroidPhotoMeta, TreeMode } from '../../types/tree';
import { createPolaroidTexture } from '../../utils/polaroidTextures';
import { TREE_BASE_Y, TREE_HEIGHT } from '../../utils/treeMath';
import type { IntroControllerState } from './LuxuryScene';

interface PolaroidOrnamentsProps {
  mode: TreeMode;
  photos: PolaroidPhotoMeta[];
  focusedPhotoId: number | null;
  textActive?: boolean;
  introCtrlRef?: React.MutableRefObject<IntroControllerState>;
  onSelectPhoto: (photo: PolaroidPhotoMeta | null) => void;
  onReturnComplete?: () => void;
}

const _targetPos = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _chaosQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _camForward = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _focusWorldPos = new THREE.Vector3();
const _focusQuat = new THREE.Quaternion();

const FOCUS_DISTANCE = 4.2;
const FRAME_WIDTH = 0.85;
const FRAME_HEIGHT = 1.12;

// Shared geometries & materials across Polaroids to minimize GPU shader & draw overhead
const RIM_GEO = new THREE.BoxGeometry(0.88, 1.05, 0.032);
const BODY_GEO = new THREE.BoxGeometry(0.82, 0.98, 0.028);
const PHOTO_GEO = new THREE.PlaneGeometry(0.79, 0.95);
const RING_GEO = new THREE.TorusGeometry(0.065, 0.016, 10, 20);
const STRING_GEO = new THREE.CylinderGeometry(0.005, 0.005, 1.0, 6);

const BODY_MAT = new THREE.MeshStandardMaterial({
  color: '#f6f1e6',
  roughness: 0.52,
  metalness: 0.05,
});

const RING_MAT = new THREE.MeshStandardMaterial({
  color: '#f5d67a',
  metalness: 0.95,
  roughness: 0.15,
});

const STRING_MAT = new THREE.MeshStandardMaterial({
  color: '#f8e5a8',
  emissive: '#967832',
  emissiveIntensity: 0.22,
  metalness: 0.95,
  roughness: 0.18,
});

const RIM_IDLE_MAT = new THREE.MeshStandardMaterial({
  color: '#ffe596',
  emissive: '#d69e2e',
  emissiveIntensity: 0.38,
  metalness: 0.96,
  roughness: 0.14,
  envMapIntensity: 2.8,
});

const RIM_HOVER_MAT = new THREE.MeshStandardMaterial({
  color: '#ffe596',
  emissive: '#f5b82e',
  emissiveIntensity: 0.85,
  metalness: 0.96,
  roughness: 0.12,
  envMapIntensity: 3.0,
});

const RIM_FOCUS_MAT = new THREE.MeshStandardMaterial({
  color: '#ffe596',
  emissive: '#f5b82e',
  emissiveIntensity: 1.45,
  metalness: 0.96,
  roughness: 0.12,
  envMapIntensity: 3.2,
});

interface SinglePolaroidProps {
  meta: PolaroidPhotoMeta;
  mode: TreeMode;
  isFocused: boolean;
  textActive: boolean;
  introCtrlRef?: React.MutableRefObject<IntroControllerState>;
  maxAnisotropy: number;
  onSelect: (photo: PolaroidPhotoMeta) => void;
  onReturnComplete?: () => void;
}

const SinglePolaroid = memo(function SinglePolaroid({
  meta,
  mode,
  isFocused,
  textActive,
  introCtrlRef,
  maxAnisotropy,
  onSelect,
  onReturnComplete,
}: SinglePolaroidProps) {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(mode === 'CHAOS' ? 1 : 0);
  const focusProgressRef = useRef(0);
  const textFadeRef = useRef(0);
  const wasFocusedRef = useRef(false);
  const [hovered, setHovered] = useState(false);

  const texture = useMemo(
    () => createPolaroidTexture(meta, maxAnisotropy),
    [meta, maxAnisotropy]
  );

  const frontMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.28,
        metalness: 0.04,
        emissive: '#fff3d6',
        emissiveMap: texture,
        emissiveIntensity: 0.05,
      }),
    [texture]
  );

  useEffect(() => {
    frontMat.emissiveIntensity = isFocused ? 0.1 : hovered ? 0.1 : 0.03;
  }, [frontMat, isFocused, hovered]);

  useEffect(() => {
    return () => {
      frontMat.dispose();
      texture.dispose();
    };
  }, [frontMat, texture]);

  useEffect(() => {
    document.body.style.cursor = hovered ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hovered]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const dt = Math.min(delta, 0.05);
    const goal = mode === 'CHAOS' ? 1 : 0;
    const introCtrl = introCtrlRef?.current;
    if (introCtrl?.active) {
      const hNorm = THREE.MathUtils.clamp((meta.targetPos.y - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
      progressRef.current = 1 - THREE.MathUtils.smoothstep(introCtrl.buildSweep, hNorm - 0.04, hNorm + 0.22);
    } else {
      progressRef.current = THREE.MathUtils.damp(
        progressRef.current,
        goal,
        2.6 + meta.weight * 1.4,
        dt
      );
    }
    focusProgressRef.current = THREE.MathUtils.damp(
      focusProgressRef.current,
      isFocused ? 1 : 0,
      6.8,
      dt
    );
    textFadeRef.current = THREE.MathUtils.damp(textFadeRef.current, textActive ? 1 : 0, 4.5, dt);

    if (isFocused) {
      wasFocusedRef.current = true;
    } else if (wasFocusedRef.current && focusProgressRef.current < 0.02) {
      wasFocusedRef.current = false;
      focusProgressRef.current = 0;
      onReturnComplete?.();
    }

    const p = progressRef.current;
    const fp = focusProgressRef.current;
    const tf = textFadeRef.current;
    const t = state.clock.elapsedTime;

    const heroBaseScale = meta.isFloating ? 0.50 : 0.56;
    const baseScale = heroBaseScale * (1 - tf * 0.88);
    const hoverMult = hovered ? 1.15 : 1.0;
    const targetS = baseScale * hoverMult;

    if (fp <= 0.002 && p <= 0.002) {
      if (meta.isFloating) {
        // Slow gentle 3D floating drift in space beside the tree
        const floatY = Math.sin(t * 0.85 + meta.phase) * 0.18;
        const floatX = Math.cos(t * 0.65 + meta.phase) * 0.10;
        const floatYaw = Math.sin(t * 0.75 + meta.phase) * 0.06;
        group.position.set(meta.targetPos.x + floatX, meta.targetPos.y + floatY, meta.targetPos.z);
        group.rotation.set(
          meta.targetRot.x,
          meta.targetRot.y + floatYaw,
          meta.targetRot.z + Math.sin(t * 0.5 + meta.phase) * 0.04
        );
      } else {
        // Natural pendulum sway from golden thread on tree bough
        group.position.copy(meta.targetPos);
        group.rotation.set(
          meta.targetRot.x,
          meta.targetRot.y,
          meta.targetRot.z + Math.sin(t * 1.35 + meta.phase) * 0.035
        );
      }
      if (Math.abs(group.scale.x - targetS) > 0.002) {
        group.scale.setScalar(THREE.MathUtils.damp(group.scale.x, targetS, 9.5, dt));
      } else {
        group.scale.setScalar(targetS);
      }
      return;
    }

    _targetPos.lerpVectors(meta.targetPos, meta.chaosPos, p);
    _targetPos.y += Math.sin(t * 1.15 + meta.phase) * (0.03 + 0.12 * p) * (1 - fp);

    _targetQuat.setFromEuler(meta.targetRot);
    _euler.set(
      meta.chaosRot.x + Math.sin(t * 0.55 + meta.phase) * 0.08 * p,
      meta.chaosRot.y + t * 0.12 * p,
      meta.chaosRot.z + Math.cos(t * 0.6 + meta.phase) * 0.08 * p
    );
    _chaosQuat.setFromEuler(_euler);
    _targetQuat.slerp(_chaosQuat, p);

    const currentBaseScale = (heroBaseScale + p * 0.12) * (1 - tf * 0.88);

    if (fp > 0.002) {
      const aspect = state.size.width / Math.max(1, state.size.height);
      const fovRad = THREE.MathUtils.degToRad((state.camera as THREE.PerspectiveCamera).fov || 45);
      const visibleHeight = 2 * FOCUS_DISTANCE * Math.tan(fovRad / 2);
      const visibleWidth = visibleHeight * aspect;
      const focusScale = Math.min(
        (visibleWidth * 0.55) / FRAME_WIDTH,
        (visibleHeight * 0.8) / FRAME_HEIGHT
      );

      state.camera.getWorldDirection(_camForward);
      _camUp.set(0, 1, 0).applyQuaternion(state.camera.quaternion);
      _focusWorldPos
        .copy(state.camera.position)
        .addScaledVector(_camForward, FOCUS_DISTANCE)
        .addScaledVector(_camUp, -0.045 * focusScale);
      _focusQuat.copy(state.camera.quaternion);

      group.position.lerpVectors(_targetPos, _focusWorldPos, fp);
      group.quaternion.slerpQuaternions(_targetQuat, _focusQuat, fp);

      const targetScale = THREE.MathUtils.lerp(currentBaseScale, focusScale, fp);
      group.scale.setScalar(THREE.MathUtils.damp(group.scale.x, targetScale, 9.5, dt));
    } else {
      group.position.copy(_targetPos);
      group.quaternion.copy(_targetQuat);

      group.scale.setScalar(THREE.MathUtils.damp(group.scale.x, currentBaseScale * hoverMult, 9.5, dt));
    }
  });

  const layerOrder = isFocused ? 120 : 1;
  const rimMaterial = isFocused ? RIM_FOCUS_MAT : hovered ? RIM_HOVER_MAT : RIM_IDLE_MAT;

  return (
    <group
      ref={groupRef}
      position={meta.targetPos}
      rotation={meta.targetRot}
      renderOrder={layerOrder}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(meta);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh position={[0, 0, -0.004]} geometry={RIM_GEO} material={rimMaterial} renderOrder={layerOrder} />
      <mesh geometry={BODY_GEO} material={BODY_MAT} renderOrder={layerOrder} />
      <mesh position={[0, 0, 0.015]} geometry={PHOTO_GEO} material={frontMat} renderOrder={layerOrder} />
      <mesh position={[0, 0.54, 0]} geometry={RING_GEO} material={RING_MAT} renderOrder={layerOrder} />
      {!meta.isFloating && (
        <mesh
          position={[0, 0.54 + ((meta.hangingStringLen ?? 0.5) * 0.5), 0]}
          scale={[1, meta.hangingStringLen ?? 0.5, 1]}
          geometry={STRING_GEO}
          material={STRING_MAT}
          renderOrder={layerOrder}
        />
      )}
    </group>
  );
});

export const PolaroidOrnaments = memo(function PolaroidOrnaments({
  mode,
  photos,
  focusedPhotoId,
  textActive = false,
  introCtrlRef,
  onSelectPhoto,
  onReturnComplete,
}: PolaroidOrnamentsProps) {
  const { gl } = useThree();
  const maxAnisotropy = useMemo(() => Math.min(2, gl.capabilities.getMaxAnisotropy()), [gl]);

  return (
    <group>
      {photos.map((photo) => (
        <SinglePolaroid
          key={`${photo.id}-${photo.imageUrl}`}
          meta={photo}
          mode={mode}
          isFocused={focusedPhotoId === photo.id}
          textActive={textActive}
          introCtrlRef={introCtrlRef}
          maxAnisotropy={maxAnisotropy}
          onSelect={onSelectPhoto}
          onReturnComplete={onReturnComplete}
        />
      ))}
    </group>
  );
});
