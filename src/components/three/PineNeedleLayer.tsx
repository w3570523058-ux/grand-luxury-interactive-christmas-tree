import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { TreeMode } from '../../types/tree';
import type { IntroControllerState } from './LuxuryScene';
import {
  TREE_BASE_Y,
  TREE_HEIGHT,
  TREE_MAX_RADIUS,
  getTreeConeRadiusAtHeight,
  mulberry32,
  sampleSpiralGalaxyPosition,
} from '../../utils/treeMath';

interface PineNeedleLayerProps {
  mode: TreeMode;
  textActive: boolean;
  hasFocusedPhoto?: boolean;
  introCtrlRef?: React.MutableRefObject<IntroControllerState>;
}

const GOLDEN_ANGLE = 2.399963;
const BRANCH_COUNT = 1520;
const NEEDLES_PER_BRANCH = 15;

// Lush warm pine-green palette + subtle warm-lit needle tips matching target frame
const DEEP_SPRUCE_ROOTS = ['#0b2b1a', '#0f3620', '#144226', '#184a2b'];
const MID_SPRUCE_GREENS = ['#1a4d2b', '#205730', '#276135', '#174727', '#2f6b3b'];
const FROST_TIP_COLORS = ['#4f703d', '#82944c'];

interface BranchData {
  targetPos: THREE.Vector3;
  chaosPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  scale: THREE.Vector3;
  colorTint: THREE.Color;
  phase: number;
  weight: number;
  heightRatio: number;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _swayQuat = new THREE.Quaternion();
const _swayEuler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

/**
 * Builds one realistic 3D spruce branch cluster with 15 triangular-blade needles
 * arranged spirally along the golden angle (2.399963 rad), with deep spruce vertex
 * colors at the inner shoot and spruce / frosted sage tones toward the tips.
 */
function createSpruceBranchGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(20262399);
  // 15 needles * 2 folded triangles each = 30 needle triangles + 2 twig spine triangles = 32 triangles
  const triCount = NEEDLES_PER_BRANCH * 2 + 2;
  const positions = new Float32Array(triCount * 9);
  const colors = new Float32Array(triCount * 9);

  const rootPalette = DEEP_SPRUCE_ROOTS.map((hex) => new THREE.Color(hex));
  const midPalette = MID_SPRUCE_GREENS.map((hex) => new THREE.Color(hex));
  const frostPalette = FROST_TIP_COLORS.map((hex) => new THREE.Color(hex));

  let cursor = 0;
  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    ca: THREE.Color,
    cb: THREE.Color,
    cc: THREE.Color
  ) => {
    const i9 = cursor * 9;
    positions[i9] = ax;
    positions[i9 + 1] = ay;
    positions[i9 + 2] = az;
    positions[i9 + 3] = bx;
    positions[i9 + 4] = by;
    positions[i9 + 5] = bz;
    positions[i9 + 6] = cx;
    positions[i9 + 7] = cy;
    positions[i9 + 8] = cz;

    colors[i9] = ca.r;
    colors[i9 + 1] = ca.g;
    colors[i9 + 2] = ca.b;
    colors[i9 + 3] = cb.r;
    colors[i9 + 4] = cb.g;
    colors[i9 + 5] = cb.b;
    colors[i9 + 6] = cc.r;
    colors[i9 + 7] = cc.g;
    colors[i9 + 8] = cc.b;
    cursor += 1;
  };

  // Central twig spine (2 narrow dark spruce triangles from z=0 to z=0.96)
  const stemRootCol = rootPalette[1];
  const stemTipCol = rootPalette[2];
  pushTri(
    -0.022, 0.0, 0.0,
    0.022, 0.0, 0.0,
    0.0, 0.012, 0.96,
    stemRootCol, stemRootCol, stemTipCol
  );
  pushTri(
    0.0, -0.016, 0.0,
    0.0, 0.016, 0.0,
    0.0, 0.0, 0.96,
    stemRootCol, stemRootCol, stemTipCol
  );

  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const ridgeUp = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  for (let n = 0; n < NEEDLES_PER_BRANCH; n++) {
    const t = n / (NEEDLES_PER_BRANCH - 1);
    const zBase = 0.04 + t * 0.84;

    // Golden-angle spiral around the branch shoot, slightly flattened like spruce foliage
    const phi = n * GOLDEN_ANGLE + (rand() - 0.5) * 0.14;
    const radialSpread = THREE.MathUtils.lerp(0.86, 0.42, t);
    const rx = Math.cos(phi) * radialSpread;
    const ry = Math.sin(phi) * radialSpread * 0.62 + 0.12 * (1 - t * 0.4);
    const rz = THREE.MathUtils.lerp(0.62, 1.05, t);

    dir.set(rx, ry, rz).normalize();
    side.crossVectors(dir, worldUp);
    if (side.lengthSq() < 0.001) {
      side.set(1, 0, 0);
    } else {
      side.normalize();
    }
    ridgeUp.crossVectors(side, dir).normalize();

    const needleLen = THREE.MathUtils.lerp(0.46, 0.28, t * 0.82) * (0.9 + rand() * 0.22);
    const halfWidth = THREE.MathUtils.lerp(0.088, 0.058, t * 0.78);
    const ridgeHeight = halfWidth * 0.34;

    const tipX = dir.x * needleLen;
    const tipY = dir.y * needleLen;
    const tipZ = zBase + dir.z * needleLen;

    const lx = -side.x * halfWidth;
    const ly = -side.y * halfWidth;
    const lz = zBase - side.z * halfWidth;

    const rgtX = side.x * halfWidth;
    const rgtY = side.y * halfWidth;
    const rgtZ = zBase + side.z * halfWidth;

    const midX = ridgeUp.x * ridgeHeight;
    const midY = ridgeUp.y * ridgeHeight;
    const midZ = zBase + ridgeUp.z * ridgeHeight;

    const baseCol = rootPalette[n % rootPalette.length];
    const isFrostTip = t > 0.78 && rand() < 0.06;
    const tipCol = isFrostTip
      ? frostPalette[n % frostPalette.length]
      : midPalette[(n + Math.floor(rand() * 3)) % midPalette.length];
    const ridgeCol = midPalette[(n + 1) % midPalette.length];

    // Folded 3D V-rib needle blade (2 triangles) for crisp specular facets & solid coverage
    pushTri(lx, ly, lz, midX, midY, midZ, tipX, tipY, tipZ, baseCol, ridgeCol, tipCol);
    pushTri(midX, midY, midZ, rgtX, rgtY, rgtZ, tipX, tipY, tipZ, ridgeCol, baseCol, tipCol);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates a scalloped inner spruce core cone tucked inside the outer branch needles
 * to guarantee 100% occlusion along the central axis with zero background bleed-through.
 */
function createInnerCoreGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 32;
  pts.push(new THREE.Vector2(0.0, TREE_BASE_Y + 0.14));
  for (let i = 0; i <= steps; i++) {
    const h = 0.015 + (i / steps) * 0.92;
    const y = TREE_BASE_Y + h * TREE_HEIGHT;
    const r = Math.max(0.02, getTreeConeRadiusAtHeight(h) * 0.58);
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(0.0, TREE_BASE_Y + TREE_HEIGHT * 0.955));
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

export const PineNeedleLayer = memo(function PineNeedleLayer({
  mode,
  textActive,
  hasFocusedPhoto = false,
  introCtrlRef,
}: PineNeedleLayerProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const innerCoreRef = useRef<THREE.Mesh>(null);

  const progressRef = useRef(mode === 'CHAOS' ? 1 : 0);
  const textMixRef = useRef(textActive ? 1 : 0);
  const focusDimRef = useRef(hasFocusedPhoto ? 0.44 : 1.0);
  const settledRef = useRef(false);

  const { branchGeo, coreGeo, branchMat, coreMat, branches } = useMemo(() => {
    const rand = mulberry32(2399963);
    const bGeo = createSpruceBranchGeometry();
    const cGeo = createInnerCoreGeometry();

    const shaderUniforms = {
      uTime: { value: 0 },
      uFormedGlow: { value: 1 },
      uFocusDim: { value: 1 },
      uCoreMaxY: { value: TREE_BASE_Y + TREE_HEIGHT + 2 },
    };

    const bMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.05,
      envMapIntensity: 0.56,
      side: THREE.DoubleSide,
    });

    bMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shaderUniforms.uTime;
      shader.uniforms.uFormedGlow = shaderUniforms.uFormedGlow;
      shader.uniforms.uFocusDim = shaderUniforms.uFocusDim;
      bMat.userData.uniforms = shader.uniforms;

      shader.vertexShader =
        `
        varying vec3 vPineWorldPos;
      \n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec4 pineWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            pineWp = instanceMatrix * pineWp;
          #endif
          pineWp = modelMatrix * pineWp;
          vPineWorldPos = pineWp.xyz;
          `
        );

      shader.fragmentShader =
        `
        uniform float uTime;
        uniform float uFormedGlow;
        uniform float uFocusDim;
        varying vec3 vPineWorldPos;
      \n` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          float pineH = clamp((vPineWorldPos.y - (${TREE_BASE_Y.toFixed(2)})) / ${TREE_HEIGHT.toFixed(2)}, 0.0, 1.0);
          float pineConeR = max(0.22, ${TREE_MAX_RADIUS.toFixed(2)} * pow(1.0 - pineH, 0.92));
          float pineRNorm = clamp(length(vPineWorldPos.xz) / pineConeR, 0.0, 1.15);

          // Golden-green inner & spiral garland light soaking through lush pine boughs
          float pineAng = atan(vPineWorldPos.z, vPineWorldPos.x);
          float spiralBand = pow(0.5 + 0.5 * sin(pineH * 42.0 - pineAng * 2.0 + uTime * 0.45), 2.5);
          float innerCoreGlow = (1.0 - smoothstep(0.22, 0.88, pineRNorm)) * (0.32 + 0.68 * spiralBand);
          float rimSheen = smoothstep(0.56, 1.02, pineRNorm) * (0.28 + 0.72 * spiralBand);
          float crownWarmth = pow(pineH, 1.85) * 0.42;

          vec3 warmGoldSpill = vec3(0.205, 0.142, 0.022) * (
            innerCoreGlow * 0.48 +
            rimSheen * 0.82 +
            crownWarmth
          ) * uFormedGlow;

          // Lush pine green foliage with golden-lit outer tips and deep interior depth
          diffuseColor.rgb *= mix(0.72, 1.08, smoothstep(0.32, 1.0, pineRNorm) * 0.65 + pineH * 0.35);
          diffuseColor.rgb *= uFocusDim;
          totalEmissiveRadiance += warmGoldSpill * uFocusDim;
          `
        );
    };
    bMat.userData.uniforms = shaderUniforms;

    const cMat = new THREE.MeshStandardMaterial({
      color: '#11331f',
      roughness: 0.9,
      metalness: 0.03,
      envMapIntensity: 0.42,
    });
    cMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFocusDim = shaderUniforms.uFocusDim;
      shader.uniforms.uCoreMaxY = shaderUniforms.uCoreMaxY;
      cMat.userData.uniforms = shader.uniforms;
      shader.vertexShader =
        `
        varying float vCoreWorldY;
      \n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vCoreWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
          `
        );
      shader.fragmentShader =
        `
        uniform float uFocusDim;
        uniform float uCoreMaxY;
        varying float vCoreWorldY;
      \n` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          if (vCoreWorldY > uCoreMaxY) discard;
          diffuseColor.rgb *= uFocusDim;
          `
        );
    };
    cMat.userData.uniforms = shaderUniforms;

    // Build 1520 golden-angle spiral branches filling inner + mid + outer cone volume
    const items: BranchData[] = [];
    const dummyObj = new THREE.Object3D();
    const lookTarget = new THREE.Vector3();

    const crownCount = 88;
    const bodyCount = BRANCH_COUNT - crownCount;
    const sqrtNorm = 1 - Math.sqrt(1 - 0.996);

    for (let i = 0; i < BRANCH_COUNT; i++) {
      const isCrownTip = i >= bodyCount;
      const u = (i + 0.5) / bodyCount;
      const h = isCrownTip
        ? 0.80 + ((i - bodyCount) / (crownCount - 1)) * 0.205
        : 0.015 + ((1 - Math.sqrt(1 - u * 0.996)) / sqrtNorm) * 0.915;

      const y = TREE_BASE_Y + h * TREE_HEIGHT;
      const coneR = getTreeConeRadiusAtHeight(Math.min(0.992, h));
      const theta = i * GOLDEN_ANGLE;

      // 3 interlocking radial depth shells so the cone volume is dense & opaque everywhere
      const shellRoll = i % 3;
      let anchorR: number;
      let branchLength: number;
      let branchWidth: number;
      let tintBright: number;

      if (isCrownTip) {
        const crownT = (i - bodyCount) / (crownCount - 1);
        anchorR = coneR * (0.08 + (1 - crownT) * 0.16);
        branchLength = Math.max(0.24, coneR * 0.86 + 0.16 * (1 - crownT * 0.35));
        branchWidth = Math.max(0.18, coneR * 0.64 + 0.08);
        tintBright = 0.84 + rand() * 0.14;
      } else if (shellRoll === 0) {
        // Inner volume boughs (darker interior shadow depth)
        anchorR = coneR * (0.18 + rand() * 0.18);
        branchLength = Math.max(0.32, coneR * 0.54);
        branchWidth = Math.max(0.30, coneR * 0.44 + 0.24);
        tintBright = 0.66 + rand() * 0.14;
      } else if (shellRoll === 1) {
        // Mid canopy boughs bridging inner to outer silhouette
        anchorR = coneR * (0.34 + rand() * 0.14);
        branchLength = Math.max(0.32, coneR * 0.56);
        branchWidth = Math.max(0.28, coneR * 0.42 + 0.22);
        tintBright = 0.80 + rand() * 0.14;
      } else {
        // Outer silhouette spruce boughs reaching right to coneR
        anchorR = coneR * (0.45 + rand() * 0.10);
        branchLength = Math.max(0.30, coneR * (0.98 - anchorR / Math.max(0.1, coneR)) + 0.06);
        branchWidth = Math.max(0.26, coneR * 0.40 + 0.20);
        tintBright = 0.88 + rand() * 0.14;
      }

      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const targetPos = new THREE.Vector3(cosT * anchorR, y, sinT * anchorR);

      // Lower boughs droop slightly outward; upper crown sprigs angle upward seamlessly to the star
      const crownT = isCrownTip ? (i - bodyCount) / (crownCount - 1) : 0;
      const pitchSlope = isCrownTip
        ? THREE.MathUtils.lerp(0.42, 1.18, crownT)
        : THREE.MathUtils.lerp(-0.24, 0.36, Math.pow(h, 1.15)) + (rand() - 0.5) * 0.14;

      lookTarget.set(
        targetPos.x + cosT,
        targetPos.y + pitchSlope,
        targetPos.z + sinT
      );
      dummyObj.position.copy(targetPos);
      dummyObj.lookAt(lookTarget);
      dummyObj.rotateZ((rand() - 0.5) * 0.42);
      const targetQuat = dummyObj.quaternion.clone();

      // Rich saturated deep spruce variation without yellow washout
      const colorTint = new THREE.Color(
        tintBright * (0.90 + rand() * 0.06),
        tintBright * (1.02 + rand() * 0.08),
        tintBright * (0.92 + rand() * 0.08)
      );

      items.push({
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetQuat,
        scale: new THREE.Vector3(branchWidth, branchWidth * 0.82, branchLength),
        colorTint,
        phase: rand() * Math.PI * 2,
        weight: 0.4 + rand() * 0.6,
        heightRatio: h,
      });
    }

    return {
      branchGeo: bGeo,
      coreGeo: cGeo,
      branchMat: bMat,
      coreMat: cMat,
      branches: items,
    };
  }, []);

  useEffect(() => {
    if (meshRef.current) {
      for (let i = 0; i < branches.length; i++) {
        meshRef.current.setColorAt(i, branches[i].colorTint);
      }
      if (meshRef.current.instanceColor) {
        meshRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [branches]);

  useEffect(() => {
    return () => {
      branchGeo.dispose();
      coreGeo.dispose();
      branchMat.dispose();
      coreMat.dispose();
    };
  }, [branchGeo, coreGeo, branchMat, coreMat]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const goal = mode === 'CHAOS' ? 1 : 0;
    const introCtrl = introCtrlRef?.current;

    if (introCtrl?.active) {
      progressRef.current = introCtrl.progress;
    } else {
      progressRef.current = THREE.MathUtils.damp(progressRef.current, goal, 1.9, dt);
    }

    textMixRef.current = THREE.MathUtils.damp(
      textMixRef.current,
      textActive ? 1 : 0,
      textActive ? 4.8 : 2.8,
      dt
    );
    focusDimRef.current = THREE.MathUtils.damp(
      focusDimRef.current,
      hasFocusedPhoto ? 0.42 : 1.0,
      7.0,
      dt
    );

    const p = progressRef.current;
    const textMix = textMixRef.current;
    const introSweeping = Boolean(introCtrl?.active);
    const buildSweep = introCtrl?.buildSweep ?? 1.32;

    const bUniforms = branchMat.userData.uniforms as
      | Record<string, { value: number }>
      | undefined;
    if (bUniforms) {
      if (bUniforms.uTime) bUniforms.uTime.value = t;
      if (bUniforms.uFormedGlow) bUniforms.uFormedGlow.value = (1 - p) * (1 - textMix);
      if (bUniforms.uFocusDim) bUniforms.uFocusDim.value = focusDimRef.current;
    }

    const cUniforms = coreMat.userData.uniforms as
      | Record<string, { value: number }>
      | undefined;
    if (cUniforms) {
      if (cUniforms.uFocusDim) cUniforms.uFocusDim.value = focusDimRef.current;
      if (cUniforms.uCoreMaxY) {
        cUniforms.uCoreMaxY.value = introSweeping
          ? TREE_BASE_Y + Math.max(-0.5, buildSweep - 0.04) * TREE_HEIGHT
          : TREE_BASE_Y + TREE_HEIGHT + 2;
      }
    }

    // Smoothly unfurl branches layer-by-layer during cinematic intro, or globally in gesture CHAOS/FORMED
    const globalFormVis =
      THREE.MathUtils.smoothstep(1 - p, 0.14, 0.92) * (1 - THREE.MathUtils.smoothstep(textMix, 0.02, 0.45));
    const sweepActiveVis = introSweeping
      ? THREE.MathUtils.smoothstep(buildSweep, -0.04, 0.16) * (1 - THREE.MathUtils.smoothstep(textMix, 0.02, 0.45))
      : globalFormVis;

    const mesh = meshRef.current;
    const core = innerCoreRef.current;

    if (core) {
      if (introSweeping) {
        const coreActive = buildSweep > 0.02 && textMix < 0.35;
        core.visible = coreActive;
        if (coreActive) {
          core.scale.setScalar(1 - THREE.MathUtils.smoothstep(textMix, 0.02, 0.35));
        }
      } else {
        const coreScale = THREE.MathUtils.smoothstep(1 - p, 0.35, 0.95) * (1 - THREE.MathUtils.smoothstep(textMix, 0.02, 0.35));
        core.visible = coreScale > 0.01;
        if (core.visible) {
          core.scale.setScalar(coreScale);
        }
      }
    }

    if (!mesh) return;

    if (sweepActiveVis <= 0.004) {
      mesh.visible = false;
      settledRef.current = false;
      return;
    }
    mesh.visible = true;

    const isStationary = !introSweeping && p < 0.0008 && textMix < 0.002;
    if (isStationary && settledRef.current) {
      return;
    }

    const textFadeMask = 1 - THREE.MathUtils.smoothstep(textMix, 0.02, 0.45);
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      let localP = p;
      let branchVis = globalFormVis;

      if (introSweeping) {
        localP = 1 - THREE.MathUtils.smoothstep(buildSweep, b.heightRatio - 0.05, b.heightRatio + 0.20);
        branchVis = THREE.MathUtils.smoothstep(1 - localP, 0.12, 0.88) * textFadeMask;
      }

      if (branchVis <= 0.002) {
        _scale.set(0.0001, 0.0001, 0.0001);
        _mat4.compose(b.chaosPos, b.targetQuat, _scale);
        mesh.setMatrixAt(i, _mat4);
        continue;
      }

      if (localP > 0.002) {
        const moveP = introSweeping
          ? localP
          : THREE.MathUtils.clamp(localP * (0.9 + b.weight * 0.2), 0, 1);
        _pos.lerpVectors(b.targetPos, b.chaosPos, moveP * 0.55);
        const swirl = Math.sin(moveP * Math.PI) * 1.45;
        if (swirl > 0.001) {
          const cs = Math.cos(swirl);
          const sn = Math.sin(swirl);
          const nx = _pos.x * cs - _pos.z * sn;
          const nz = _pos.x * sn + _pos.z * cs;
          _pos.x = nx;
          _pos.z = nz;
        }
      } else {
        _pos.copy(b.targetPos);
      }

      if (isStationary) {
        _quat.copy(b.targetQuat);
      } else {
        _swayEuler.set(
          Math.sin(t * 1.2 + b.phase) * 0.015 * branchVis,
          0,
          Math.cos(t * 1.0 + b.phase) * 0.015 * branchVis
        );
        _swayQuat.setFromEuler(_swayEuler);
        _quat.copy(b.targetQuat).multiply(_swayQuat);
      }

      _scale.copy(b.scale).multiplyScalar(branchVis);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
    }

    mesh.instanceMatrix.needsUpdate = true;
    settledRef.current = isStationary;
  });

  return (
    <group>
      <mesh ref={innerCoreRef} geometry={coreGeo} material={coreMat} renderOrder={1} />
      <instancedMesh
        ref={meshRef}
        args={[branchGeo, branchMat, BRANCH_COUNT]}
        frustumCulled={false}
        renderOrder={1}
      />
    </group>
  );
});
