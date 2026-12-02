import { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { DebugGestureLabel, GestureState, HandGestureType, TreeMode } from '../types/tree';

interface UseHandGestureOptions {
  currentMode: TreeMode;
  onModeChange: (mode: TreeMode) => void;
  onPinchOpen: () => void;
  onPinchClose: () => void;
  onOpenPalm?: () => void;
  onVictoryTrigger?: () => void;
}

export const PINCH_OPEN_THRESHOLD = 0.46;
export const PINCH_CLOSE_THRESHOLD = 0.68;

const LOCAL_WASM_URL = '/mediapipe/wasm';
const CDN_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const LOCAL_MODEL_URL = '/mediapipe/hand_landmarker.task';
const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clampUnit(val: number): number {
  return Math.max(-1, Math.min(1, val));
}

/**
 * Tilt-tolerant, scale-invariant gesture classification with hysteresis for PINCH:
 * - pinch: enters when smoothed thumb-index distance < PINCH_OPEN_THRESHOLD (0.46 * palmSize),
 *          stays pinched until distance > PINCH_CLOSE_THRESHOLD (0.68 * palmSize).
 * - victory: index + middle extended (V-shape), ring + pinky curled
 * - point: ONLY index finger extended (particle attraction stream only)
 * - open: >=3 fingers extended
 * - fist: <=1 finger extended (when not index-only point)
 */
export function classifyLandmarks(
  landmarks: Array<{ x: number; y: number; z: number }>,
  wasPinching = false,
  smoothedPinchDist?: number
): {
  gesture: HandGestureType;
  rawGesture: DebugGestureLabel;
  isPinching: boolean;
  extendedFingers: number;
  handX: number;
  handY: number;
  handDepth: number;
  pointerX: number;
  pointerY: number;
} {
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];

  const palmSize = Math.max(0.04, dist2D(wrist, middleMcp));
  const palmWidth = Math.max(0.03, dist2D(indexMcp, pinkyMcp));
  const palmSpan = (palmSize + palmWidth) * 0.5;

  const fingerDefs: Array<{ mcp: number; pip: number; tip: number }> = [
    { mcp: 5, pip: 6, tip: 8 },
    { mcp: 9, pip: 10, tip: 12 },
    { mcp: 13, pip: 14, tip: 16 },
    { mcp: 17, pip: 18, tip: 20 },
  ];

  const extendedFlags = fingerDefs.map(({ mcp, pip, tip }) => {
    const dTip = dist2D(wrist, landmarks[tip]);
    const dPip = dist2D(wrist, landmarks[pip]);
    const dMcp = dist2D(wrist, landmarks[mcp]);
    return dTip > dPip * 1.07 && dTip > dMcp * 1.22;
  });

  const [indexExt, middleExt, ringExt, pinkyExt] = extendedFlags;
  const extendedFingers = extendedFlags.filter(Boolean).length;
  const otherThreeExtended = extendedFlags.slice(1).filter(Boolean).length;
  const rawThumbIndexDist = dist2D(landmarks[4], landmarks[8]) / palmSize;
  const thumbIndexDist = smoothedPinchDist ?? rawThumbIndexDist;
  const indexMiddleSpread = dist2D(landmarks[8], landmarks[12]) / palmSize;
  const isVictoryPose =
    indexExt && middleExt && !ringExt && !pinkyExt && indexMiddleSpread > 0.16;

  let gesture: HandGestureType = 'NONE';
  let rawGesture: DebugGestureLabel = 'none';
  let isPinching = false;

  const pinchActive = wasPinching
    ? thumbIndexDist <= PINCH_CLOSE_THRESHOLD && extendedFingers >= 1 && !isVictoryPose
    : thumbIndexDist < PINCH_OPEN_THRESHOLD && otherThreeExtended >= 1 && !isVictoryPose;

  if (pinchActive) {
    gesture = 'PINCH';
    rawGesture = 'pinch';
    isPinching = true;
  } else if (isVictoryPose) {
    gesture = 'VICTORY';
    rawGesture = 'victory';
  } else if (indexExt && !middleExt && !ringExt && !pinkyExt) {
    gesture = 'POINT';
    rawGesture = 'point';
  } else if (extendedFingers >= 3) {
    gesture = 'OPEN';
    rawGesture = 'open';
  } else if (extendedFingers <= 1) {
    gesture = 'CLOSED';
    rawGesture = 'fist';
  }

  const handX = clampUnit((0.5 - middleMcp.x) * 2);
  const handY = clampUnit((middleMcp.y - 0.5) * 2);
  const handDepth = clampUnit((palmSpan - 0.145) / 0.1);
  const pointerX = clampUnit((0.5 - landmarks[8].x) * 2);
  const pointerY = clampUnit((0.5 - landmarks[8].y) * 2);

  return {
    gesture,
    rawGesture,
    isPinching,
    extendedFingers,
    handX,
    handY,
    handDepth,
    pointerX,
    pointerY,
  };
}

async function fetchModelBuffer(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength < 100000) {
    throw new Error(`Invalid model payload (${ab.byteLength} bytes) from ${url}`);
  }
  return new Uint8Array(ab);
}

export function useHandGesture({
  currentMode,
  onModeChange,
  onPinchOpen,
  onPinchClose,
  onOpenPalm,
  onVictoryTrigger,
}: UseHandGestureOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const rafRef = useRef<number>(0);

  const modeRef = useRef<TreeMode>(currentMode);
  modeRef.current = currentMode;
  const onModeChangeRef = useRef(onModeChange);
  onModeChangeRef.current = onModeChange;
  const onPinchOpenRef = useRef(onPinchOpen);
  onPinchOpenRef.current = onPinchOpen;
  const onPinchCloseRef = useRef(onPinchClose);
  onPinchCloseRef.current = onPinchClose;
  const onOpenPalmRef = useRef(onOpenPalm);
  onOpenPalmRef.current = onOpenPalm;
  const onVictoryTriggerRef = useRef(onVictoryTrigger);
  onVictoryTriggerRef.current = onVictoryTrigger;

  const openStreakRef = useRef(0);
  const closedStreakRef = useRef(0);
  const pinchEnterStreakRef = useRef(0);
  const pinchExitStreakRef = useRef(0);
  const isPinchOpenRef = useRef(false);
  const pinchHoldUntilRef = useRef(0);
  const smoothPinchDistRef = useRef<number | null>(null);
  const victoryStreakRef = useRef(0);
  const lastVictoryTimeRef = useRef(0);

  const smoothXRef = useRef(0);
  const smoothYRef = useRef(0);
  const smoothDepthRef = useRef(0);
  const smoothPointerXRef = useRef(0);
  const smoothPointerYRef = useRef(0);

  const lastDetectTsRef = useRef(0);
  const lastSendWallRef = useRef(0);
  const sendCountRef = useRef(0);
  const resultsCountRef = useRef(0);
  const lastHudSyncRef = useRef(0);

  const initialGestureState: GestureState = {
    enabled: false,
    initializing: false,
    handDetected: false,
    gesture: 'NONE',
    rawGesture: 'none',
    isPinching: false,
    handX: 0,
    handY: 0,
    handDepth: 0,
    pointerX: 0,
    pointerY: 0,
    landmarksCount: 0,
    sendCount: 0,
    resultsCount: 0,
    extendedFingers: 0,
    initStatus: 'idle',
    engine: 'none',
    engineError: null,
    error: null,
  };

  const gestureRef = useRef<GestureState>(initialGestureState);
  const [gestureState, setGestureState] = useState<GestureState>(initialGestureState);

  const commitGestureState = useCallback((next: GestureState, force = false) => {
    const prev = gestureRef.current;
    gestureRef.current = next;
    const now = performance.now();
    const discreteChanged =
      prev.enabled !== next.enabled ||
      prev.initializing !== next.initializing ||
      prev.handDetected !== next.handDetected ||
      prev.gesture !== next.gesture ||
      prev.rawGesture !== next.rawGesture ||
      prev.isPinching !== next.isPinching ||
      prev.initStatus !== next.initStatus ||
      prev.engineError !== next.engineError ||
      prev.error !== next.error;

    if (force || discreteChanged || now - lastHudSyncRef.current >= 100) {
      lastHudSyncRef.current = now;
      setGestureState(next);
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    openStreakRef.current = 0;
    closedStreakRef.current = 0;
    pinchEnterStreakRef.current = 0;
    pinchExitStreakRef.current = 0;
    pinchHoldUntilRef.current = 0;
    smoothPinchDistRef.current = null;
    if (isPinchOpenRef.current) {
      isPinchOpenRef.current = false;
      onPinchCloseRef.current();
    }
    victoryStreakRef.current = 0;
    sendCountRef.current = 0;
    resultsCountRef.current = 0;

    commitGestureState(
      {
        enabled: false,
        initializing: false,
        handDetected: false,
        gesture: 'NONE',
        rawGesture: 'none',
        isPinching: false,
        handX: 0,
        handY: 0,
        handDepth: 0,
        pointerX: 0,
        pointerY: 0,
        landmarksCount: 0,
        sendCount: 0,
        resultsCount: 0,
        extendedFingers: 0,
        initStatus: 'idle',
        engine: 'none',
        engineError: null,
        error: null,
      },
      true
    );
  }, [commitGestureState]);

  const onResults = useCallback(
    (
      landmarks: Array<{ x: number; y: number; z: number }> | undefined,
      activeEngine: 'mediapipe-cpu' | 'mediapipe-gpu'
    ) => {
      resultsCountRef.current += 1;
      const overlay = overlayCanvasRef.current;
      const ctx = overlay?.getContext('2d');
      const video = videoRef.current;

      if (overlay && ctx && video) {
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth || 320;
          overlay.height = video.videoHeight || 240;
        }
        ctx.clearRect(0, 0, overlay.width, overlay.height);
      }

      if (landmarks && landmarks.length === 21) {
        const palmSizeNow = Math.max(0.04, dist2D(landmarks[0], landmarks[9]));
        const rawPinchDist = dist2D(landmarks[4], landmarks[8]) / palmSizeNow;
        smoothPinchDistRef.current =
          smoothPinchDistRef.current === null
            ? rawPinchDist
            : smoothPinchDistRef.current * 0.42 + rawPinchDist * 0.58;

        const {
          gesture,
          rawGesture,
          isPinching,
          extendedFingers,
          handX,
          handY,
          handDepth,
          pointerX,
          pointerY,
        } = classifyLandmarks(landmarks, isPinchOpenRef.current, smoothPinchDistRef.current);

        smoothXRef.current = smoothXRef.current * 0.72 + handX * 0.28;
        smoothYRef.current = smoothYRef.current * 0.72 + handY * 0.28;
        smoothDepthRef.current = smoothDepthRef.current * 0.84 + handDepth * 0.16;
        smoothPointerXRef.current = smoothPointerXRef.current * 0.62 + pointerX * 0.38;
        smoothPointerYRef.current = smoothPointerYRef.current * 0.62 + pointerY * 0.38;

        const nowMs = performance.now();

        // Smoothed & debounced hold-to-keep-open pinch with generous hysteresis:
        // Enters when smoothed dist < 0.46 * palmSize; holds steady through minor jitter;
        // exits only after 5 consecutive release frames past 0.68 * palmSize (and after 320ms post-open grace).
        if (isPinching) {
          pinchEnterStreakRef.current += 1;
          pinchExitStreakRef.current = 0;
          if (!isPinchOpenRef.current && pinchEnterStreakRef.current >= 2) {
            isPinchOpenRef.current = true;
            pinchHoldUntilRef.current = nowMs + 320;
            onPinchOpenRef.current();
          }
        } else {
          pinchEnterStreakRef.current = Math.max(0, pinchEnterStreakRef.current - 1);
          if (isPinchOpenRef.current) {
            if (nowMs >= pinchHoldUntilRef.current) {
              pinchExitStreakRef.current += 1;
              if (pinchExitStreakRef.current >= 5) {
                isPinchOpenRef.current = false;
                pinchExitStreakRef.current = 0;
                onPinchCloseRef.current();
              }
            }
          } else {
            pinchExitStreakRef.current = 0;
          }
        }

        // Victory (V) -> Scatter particles & spell MERRY CHRISTMAS for 3s
        if (gesture === 'VICTORY') {
          victoryStreakRef.current += 1;
          if (
            victoryStreakRef.current >= 3 &&
            nowMs - lastVictoryTimeRef.current > 2400
          ) {
            lastVictoryTimeRef.current = nowMs;
            modeRef.current = 'CHAOS';
            onModeChangeRef.current('CHAOS');
            onVictoryTriggerRef.current?.();
          }
        } else {
          victoryStreakRef.current = 0;
        }

        // Open palm -> Scatter into CHAOS (and return any focused Polaroid)
        if (gesture === 'OPEN') {
          openStreakRef.current += 1;
          closedStreakRef.current = 0;
          if (openStreakRef.current >= 2) {
            onOpenPalmRef.current?.();
            if (modeRef.current !== 'CHAOS') {
              modeRef.current = 'CHAOS';
              onModeChangeRef.current('CHAOS');
            }
          }
        } else if (gesture === 'CLOSED') {
          closedStreakRef.current += 1;
          openStreakRef.current = 0;
          if (closedStreakRef.current >= 2 && modeRef.current !== 'FORMED') {
            modeRef.current = 'FORMED';
            onModeChangeRef.current('FORMED');
          }
        } else {
          openStreakRef.current = Math.max(0, openStreakRef.current - 1);
          closedStreakRef.current = Math.max(0, closedStreakRef.current - 1);
        }

        if (overlay && ctx) {
          ctx.save();
          ctx.strokeStyle =
            gesture === 'PINCH'
              ? '#60a5fa'
              : gesture === 'VICTORY'
                ? '#f472b6'
                : gesture === 'POINT'
                  ? '#38bdf8'
                  : gesture === 'OPEN'
                    ? '#f5d46b'
                    : gesture === 'CLOSED'
                      ? '#34d399'
                      : '#94a3b8';
          ctx.lineWidth = 2;
          for (const [a, b] of HAND_CONNECTIONS) {
            ctx.beginPath();
            ctx.moveTo((1 - landmarks[a].x) * overlay.width, landmarks[a].y * overlay.height);
            ctx.lineTo((1 - landmarks[b].x) * overlay.width, landmarks[b].y * overlay.height);
            ctx.stroke();
          }
          ctx.fillStyle = '#fff5cf';
          for (const pt of landmarks) {
            ctx.beginPath();
            ctx.arc((1 - pt.x) * overlay.width, pt.y * overlay.height, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
          if (isPinching) {
            const mx = (1 - (landmarks[4].x + landmarks[8].x) * 0.5) * overlay.width;
            const my = ((landmarks[4].y + landmarks[8].y) * 0.5) * overlay.height;
            ctx.strokeStyle = '#ffd700';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(mx, my, 10, 0, Math.PI * 2);
            ctx.stroke();
          } else if (gesture === 'POINT') {
            const px = (1 - landmarks[8].x) * overlay.width;
            const py = landmarks[8].y * overlay.height;
            ctx.strokeStyle = '#38bdf8';
            ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(px, py, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        commitGestureState({
          ...gestureRef.current,
          handDetected: true,
          gesture,
          rawGesture,
          isPinching: isPinchOpenRef.current,
          handX: smoothXRef.current,
          handY: smoothYRef.current,
          handDepth: smoothDepthRef.current,
          pointerX: smoothPointerXRef.current,
          pointerY: smoothPointerYRef.current,
          landmarksCount: landmarks.length,
          sendCount: sendCountRef.current,
          resultsCount: resultsCountRef.current,
          extendedFingers,
          initStatus: 'running',
          engine: activeEngine,
        });
      } else {
        openStreakRef.current = 0;
        closedStreakRef.current = 0;
        pinchEnterStreakRef.current = 0;
        victoryStreakRef.current = 0;
        pinchExitStreakRef.current += 1;
        if (pinchExitStreakRef.current >= 6) {
          smoothPinchDistRef.current = null;
        }
        if (isPinchOpenRef.current && pinchExitStreakRef.current >= 8) {
          isPinchOpenRef.current = false;
          pinchExitStreakRef.current = 0;
          onPinchCloseRef.current();
        }
        commitGestureState({
          ...gestureRef.current,
          handDetected: false,
          gesture: 'NONE',
          rawGesture: 'none',
          isPinching: isPinchOpenRef.current,
          landmarksCount: 0,
          sendCount: sendCountRef.current,
          resultsCount: resultsCountRef.current,
          extendedFingers: 0,
          initStatus: 'running',
          engine: activeEngine,
        });
      }
    },
    [commitGestureState]
  );

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      commitGestureState(
        {
          ...gestureRef.current,
          enabled: false,
          initializing: false,
          initStatus: 'error',
          error: '当前浏览器不支持摄像头访问。',
        },
        true
      );
      return;
    }

    commitGestureState(
      {
        ...gestureRef.current,
        enabled: true,
        initializing: true,
        initStatus: 'starting-camera',
        error: null,
        engineError: null,
      },
      true
    );

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const activeEngine: 'mediapipe-cpu' | 'mediapipe-gpu' = 'mediapipe-cpu';

      if (!landmarkerRef.current) {
        commitGestureState(
          { ...gestureRef.current, initStatus: 'loading-wasm' },
          true
        );

        let modelBuffer: Uint8Array;
        try {
          modelBuffer = await fetchModelBuffer(LOCAL_MODEL_URL);
        } catch (localModelErr) {
          try {
            modelBuffer = await fetchModelBuffer(CDN_MODEL_URL);
          } catch (cdnModelErr) {
            const msg = `模型加载失败: 本地(${localModelErr instanceof Error ? localModelErr.message : String(localModelErr)}), CDN(${cdnModelErr instanceof Error ? cdnModelErr.message : String(cdnModelErr)})`;
            commitGestureState(
              {
                ...gestureRef.current,
                initializing: false,
                initStatus: 'error',
                engineError: msg,
              },
              true
            );
            return;
          }
        }

        commitGestureState(
          { ...gestureRef.current, initStatus: 'loading-model' },
          true
        );

        const wasmSources = [LOCAL_WASM_URL, CDN_WASM_URL];
        let lastErr: unknown = null;

        for (const wasmUrl of wasmSources) {
          try {
            const vision = await FilesetResolver.forVisionTasks(wasmUrl);
            landmarkerRef.current = await HandLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetBuffer: modelBuffer.slice(),
                delegate: 'CPU',
              },
              runningMode: 'VIDEO',
              numHands: 1,
              minHandDetectionConfidence: 0.45,
              minHandPresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
            });
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
          }
        }

        if (!landmarkerRef.current) {
          const msg = `MediaPipe 初始化失败: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`;
          commitGestureState(
            {
              ...gestureRef.current,
              initializing: false,
              initStatus: 'error',
              engine: 'none',
              engineError: msg,
            },
            true
          );
          return;
        }
      }

      if (!frameCanvasRef.current) {
        frameCanvasRef.current = document.createElement('canvas');
        frameCanvasRef.current.width = 256;
        frameCanvasRef.current.height = 192;
      }

      commitGestureState(
        {
          ...gestureRef.current,
          enabled: true,
          initializing: false,
          initStatus: 'running',
          engine: activeEngine,
          engineError: null,
        },
        true
      );

      const processFrame = () => {
        const video = videoRef.current;
        const landmarker = landmarkerRef.current;
        const frameCanvas = frameCanvasRef.current;
        if (!video || !streamRef.current || !landmarker || !frameCanvas) return;

        if (video.paused && streamRef.current.active) {
          video.play().catch(() => {});
        }

        const now = performance.now();
        if (
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          now - lastSendWallRef.current >= 33
        ) {
          lastSendWallRef.current = now;
          const fCtx = frameCanvas.getContext('2d');
          if (fCtx) {
            fCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
            const ts = Math.max(lastDetectTsRef.current + 1, Math.floor(now));
            lastDetectTsRef.current = ts;
            sendCountRef.current += 1;

            try {
              const result = landmarker.detectForVideo(frameCanvas, ts);
              onResults(result.landmarks?.[0], activeEngine);
            } catch (err) {
              commitGestureState(
                {
                  ...gestureRef.current,
                  sendCount: sendCountRef.current,
                  engineError: `detectForVideo 异常: ${err instanceof Error ? err.message : String(err)}`,
                },
                true
              );
            }
          }
        }

        rafRef.current = requestAnimationFrame(processFrame);
      };

      rafRef.current = requestAnimationFrame(processFrame);
    } catch (err) {
      stopCamera();
      commitGestureState(
        {
          ...gestureRef.current,
          enabled: false,
          initializing: false,
          initStatus: 'error',
          error:
            err instanceof Error && err.name === 'NotAllowedError'
              ? '摄像头权限被拒绝，请在浏览器设置中允许摄像头访问以启用手势控制。'
              : err instanceof Error
                ? err.message
                : '无法访问摄像头设备。',
        },
        true
      );
    }
  }, [commitGestureState, onResults, stopCamera]);

  const toggleCamera = useCallback(() => {
    if (gestureRef.current.enabled) {
      stopCamera();
    } else {
      void startCamera();
    }
  }, [startCamera, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
      landmarkerRef.current?.close();
    };
  }, [stopCamera]);

  return {
    videoRef,
    overlayCanvasRef,
    gestureState,
    gestureRef,
    toggleCamera,
    stopCamera,
  };
}
