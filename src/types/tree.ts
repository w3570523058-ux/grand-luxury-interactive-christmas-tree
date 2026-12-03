import * as THREE from 'three';

export type TreeMode = 'FORMED' | 'CHAOS';

export interface DualPositionData {
  chaosPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  chaosRot: THREE.Euler;
  targetRot: THREE.Euler;
  scale: THREE.Vector3;
  color: THREE.Color;
  weight: number;
  phase: number;
}

export interface PolaroidPhotoMeta {
  id: number;
  imageUrl: string;
  caption: string;
  location: string;
  year: string;
  accentTone: string;
  chaosPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  chaosRot: THREE.Euler;
  targetRot: THREE.Euler;
  weight: number;
  phase: number;
  isFloating?: boolean;
  hangingStringLen?: number;
}

export type HandGestureType = 'OPEN' | 'CLOSED' | 'PINCH' | 'POINT' | 'VICTORY' | 'NONE';
export type DebugGestureLabel = 'none' | 'open' | 'fist' | 'pinch' | 'point' | 'victory';

export interface GestureState {
  enabled: boolean;
  initializing: boolean;
  handDetected: boolean;
  gesture: HandGestureType;
  rawGesture: DebugGestureLabel;
  isPinching: boolean;
  /** Normalized horizontal hand position in [-1, 1] */
  handX: number;
  /** Normalized vertical hand position in [-1, 1] */
  handY: number;
  /** Normalized palm proximity/depth in [-1, 1] (positive = closer -> zoom in) */
  handDepth: number;
  /** Normalized index fingertip X in [-1, 1] (screen right = +1) */
  pointerX: number;
  /** Normalized index fingertip Y in [-1, 1] (screen top = +1) */
  pointerY: number;
  landmarksCount: number;
  sendCount: number;
  resultsCount: number;
  extendedFingers: number;
  initStatus: 'idle' | 'starting-camera' | 'loading-wasm' | 'loading-model' | 'running' | 'error';
  engine: 'mediapipe-cpu' | 'mediapipe-gpu' | 'none';
  engineError: string | null;
  error: string | null;
}
