import { ChangeEvent, RefObject, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Image as ImageIcon,
  ImagePlus,
  Play,
  RotateCcw,
  Sparkles,
  Trees,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GestureState, PolaroidPhotoMeta, TreeMode } from '../../types/tree';

interface LuxuryHudProps {
  mode: TreeMode;
  textActive: boolean;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  onModeChange: (mode: TreeMode) => void;
  onReplayIntro: () => void;
  gestureState: GestureState;
  onToggleCamera: () => void;
  onStopCamera: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: RefObject<HTMLCanvasElement | null>;
  focusedPhoto: PolaroidPhotoMeta | null;
  onSelectPhoto: (photo: PolaroidPhotoMeta | null) => void;
  photos: PolaroidPhotoMeta[];
  onUploadPhotos: (files: FileList) => void;
  onResetCamera: () => void;
}

const DEBUG_GESTURE_CN: Record<GestureState['rawGesture'], string> = {
  none: '无手势',
  open: '张掌散开',
  fist: '握拳成树',
  pinch: '捏合看图',
  point: '食指牵引',
  victory: 'V字拼字',
};

const TARGET_CHRISTMAS_2026 = new Date(2026, 11, 25, 0, 0, 0).getTime();

function getChristmasCountdown(): string {
  const diff = Math.max(0, TARGET_CHRISTMAS_2026 - Date.now());
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return `距离圣诞节还有 ${days}天${hours}时${minutes}分${seconds}秒`;
}

export function LuxuryHud({
  mode,
  textActive,
  isMusicPlaying,
  onToggleMusic,
  onModeChange,
  onReplayIntro,
  gestureState,
  onToggleCamera,
  onStopCamera,
  videoRef,
  overlayCanvasRef,
  focusedPhoto,
  onSelectPhoto,
  photos,
  onUploadPhotos,
  onResetCamera,
}: LuxuryHudProps) {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [debugExpandedMobile, setDebugExpandedMobile] = useState(false);
  const [countdownText, setCountdownText] = useState(() => getChristmasCountdown());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdownText(getChristmasCountdown());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === ' ' && !focusedPhoto) {
        e.preventDefault();
        onModeChange(mode === 'FORMED' ? 'CHAOS' : 'FORMED');
      } else if (e.key === 'Escape' && focusedPhoto) {
        onSelectPhoto(null);
      } else if (e.key === 'ArrowRight' && focusedPhoto) {
        const nextIdx = (focusedPhoto.id + 1) % photos.length;
        onSelectPhoto(photos[nextIdx]);
      } else if (e.key === 'ArrowLeft' && focusedPhoto) {
        const prevIdx = (focusedPhoto.id - 1 + photos.length) % photos.length;
        onSelectPhoto(photos[prevIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onModeChange, focusedPhoto, onSelectPhoto, photos]);

  const handleStepPhoto = (dir: -1 | 1) => {
    if (!focusedPhoto) return;
    const nextIdx = (focusedPhoto.id + dir + photos.length) % photos.length;
    onSelectPhoto(photos[nextIdx]);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onUploadPhotos(e.target.files);
      e.target.value = '';
    }
  };

  const gestureLabel = !gestureState.handDetected
    ? '请将手掌置于镜头前'
    : gestureState.isPinching
      ? '捏住 · 展示拍立得（松开归位）'
      : gestureState.gesture === 'VICTORY'
        ? '胜利手势 · 拼出 MERRY CHRISTMAS'
        : gestureState.gesture === 'POINT'
          ? '单指牵引 · 粒子跟随指尖流动'
          : gestureState.gesture === 'OPEN'
            ? '张开手掌 · 散开粒子'
            : gestureState.gesture === 'CLOSED'
              ? '握拳 · 聚合成树与星芒烟花'
              : '移动手掌 · 旋转或推拉镜头';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-7">
      {/* 顶部栏：主标题与摄像头手势预览 */}
      <div className="flex items-start justify-between gap-2 sm:gap-6">
        <div className="pointer-events-auto select-none min-w-0">
          <h1 className="font-display text-xl sm:text-4xl font-semibold tracking-wide text-[#f6e3a1] leading-tight drop-shadow-md truncate">
            荼Tu送你一个圣诞礼物🎄
          </h1>
          <div className="mt-1 sm:mt-2 flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs tracking-wider text-[#b7c8bf]">
            <span>豪华互动圣诞树</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#e6c463]">
              {textActive
                ? 'MERRY CHRISTMAS'
                : mode === 'FORMED'
                  ? '已聚合成树'
                  : '混沌散落态'}
            </span>
          </div>
          <p className="mt-1 text-[10px] sm:text-[11px] tracking-wide text-[#e5c76b]/85 tabular-nums">
            {countdownText}
          </p>
        </div>

        {/* 右上角：背景音乐开关（真实状态）与摄像头手势预览 */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <button
            type="button"
            data-bgm-toggle="true"
            onClick={onToggleMusic}
            aria-pressed={isMusicPlaying}
            aria-label={isMusicPlaying ? '关闭背景音乐' : '开启背景音乐'}
            className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-[#d4af37]/45 bg-[#04150e]/85 px-3 py-1.5 text-xs font-medium text-[#f6e3a1] backdrop-blur-md hover:bg-[#08281b] transition-colors shadow-lg whitespace-nowrap"
          >
            {isMusicPlaying ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#f6e3a1]" />
                <span>音乐开</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#d4af37]" />
                <span>音乐关</span>
              </>
            )}
          </button>

          <div
            className={`pointer-events-auto shrink-0 transition-opacity duration-200 ${
              gestureState.enabled ? 'opacity-100' : 'opacity-0 pointer-events-none sr-only'
            }`}
          >
            <div className="w-24 sm:w-52 overflow-hidden rounded-lg sm:rounded-xl border border-[#d4af37]/35 bg-[#04150e]/95 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#d4af37]/20 px-2 py-1 sm:px-3 sm:py-1.5">
              <span className="text-[10px] sm:text-[11px] font-medium text-[#f1dc96] whitespace-nowrap">
                手势识别
              </span>
              <button
                type="button"
                onClick={onStopCamera}
                aria-label="关闭摄像头手势控制"
                className="rounded p-0.5 sm:p-1 text-[#b7c8bf] hover:bg-white/10 hover:text-white transition-colors"
              >
                <X className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
            <div className="relative aspect-[4/3] w-full bg-[#020a07]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full -scale-x-100 object-cover opacity-80"
              />
              <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
              {gestureState.initializing && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#04150e]/90 px-1 text-center text-[10px] sm:text-xs text-[#e6c463]">
                  开启中...
                </div>
              )}
            </div>
            <div className="hidden sm:block border-t border-[#d4af37]/20 px-3 py-2 text-[11px] leading-snug">
              <p className="font-medium text-[#f5e4a8] truncate">{gestureLabel}</p>
              <p className="mt-0.5 text-[10px] text-[#9eb2a7]">
                张掌散开 · 握拳成树 · 捏合看图 · 食指吸粒子 · V字拼字
              </p>
            </div>
            <div className="sm:hidden border-t border-[#d4af37]/20 px-1.5 py-0.5 text-center text-[9px] font-medium text-[#f5e4a8] truncate">
              {DEBUG_GESTURE_CN[gestureState.rawGesture]}
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* 摄像头错误提示 */}
      {gestureState.error && (
        <div className="pointer-events-auto mx-auto max-w-md rounded-lg border border-[#d4af37]/40 bg-[#071e14]/95 px-4 py-2.5 text-xs text-[#f6e3a1] shadow-xl">
          {gestureState.error}
        </div>
      )}

      {/* 底部居中：拍立得聚焦条与可折叠控制栏 */}
      <div className="flex flex-col items-center gap-2.5">
        {focusedPhoto && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-[#d4af37]/40 bg-[#04150e]/94 px-4 py-2 text-xs shadow-2xl">
            <button
              type="button"
              onClick={() => handleStepPhoto(-1)}
              aria-label="上一张拍立得"
              className="rounded-md p-1.5 text-[#e6c463] hover:bg-white/10 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="min-w-[160px] max-w-[240px] text-center">
              <p className="font-display text-base italic font-semibold text-[#f7e7ae] truncate">
                {focusedPhoto.caption}
              </p>
              <p className="text-[11px] text-[#a7bbb0] tabular-nums">
                {focusedPhoto.location} · {focusedPhoto.id + 1}/{photos.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStepPhoto(1)}
              aria-label="下一张拍立得"
              className="rounded-md p-1.5 text-[#e6c463] hover:bg-white/10 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="h-5 w-px bg-[#d4af37]/25" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSelectPhoto(null)}
              aria-label="退出聚焦"
              className="rounded-md p-1.5 text-[#b7c8bf] hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {focusedPhoto === null && (
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#d4af37]/30 bg-[#04150e]/92 px-3.5 py-1 text-[11px] font-medium text-[#e5c76b] hover:text-[#fff1b8] transition-colors whitespace-nowrap shrink-0"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>展开控制栏</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>收起控制栏</span>
                </>
              )}
            </button>

          <div
            className={`pointer-events-auto transition-all duration-300 ease-out ${
              dockCollapsed
                ? 'translate-y-24 opacity-0 pointer-events-none h-0 overflow-hidden'
                : 'translate-y-0 opacity-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#d4af37]/35 bg-[#04150e]/94 px-3 py-2.5 shadow-2xl">
              <div className="flex items-center rounded-lg border border-[#d4af37]/25 bg-[#020d08] p-1">
                <button
                  type="button"
                  onClick={() => onModeChange('FORMED')}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                    mode === 'FORMED'
                      ? 'bg-[#0b4b34] text-[#f9e7a7] border border-[#d4af37]/45'
                      : 'text-[#9db2a7] hover:text-[#f4efe4]'
                  }`}
                >
                  <Trees className="h-3.5 w-3.5" />
                  <span>聚合成树</span>
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('CHAOS')}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                    mode === 'CHAOS'
                      ? 'bg-[#b58b24] text-[#05140d] font-semibold'
                      : 'text-[#9db2a7] hover:text-[#f4efe4]'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>散开粒子</span>
                </button>
              </div>

              <div className="hidden sm:block h-6 w-px bg-[#d4af37]/20" aria-hidden="true" />

              <button
                type="button"
                onClick={onToggleCamera}
                className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                  gestureState.enabled
                    ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#f9e7a7]'
                    : 'border-[#d4af37]/25 bg-[#061c13] text-[#d5dfd9] hover:border-[#d4af37]/50 hover:text-white'
                }`}
              >
                {gestureState.enabled ? (
                  <CameraOff className="h-3.5 w-3.5 text-[#f0cf6b]" />
                ) : (
                  <Camera className="h-3.5 w-3.5 text-[#d4af37]" />
                )}
                <span>{gestureState.enabled ? '关闭手势' : '手势控制'}</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPhoto(photos[0] ?? null)}
                className="flex items-center gap-2 rounded-lg border border-[#d4af37]/25 bg-[#061c13] px-3.5 py-2 text-xs font-medium text-[#d5dfd9] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <ImageIcon className="h-3.5 w-3.5 text-[#d4af37]" />
                <span>查看拍立得</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 rounded-lg border border-[#d4af37]/25 bg-[#061c13] px-3.5 py-2 text-xs font-medium text-[#d5dfd9] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[#d4af37]" />
                <span>上传照片</span>
              </button>

              <button
                type="button"
                onClick={onReplayIntro}
                title="重播星河聚树开场动画"
                className="flex items-center gap-1.5 rounded-lg border border-[#d4af37]/25 bg-[#061c13] px-3 py-2 text-xs font-medium text-[#d5dfd9] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <Play className="h-3.5 w-3.5 text-[#d4af37]" />
                <span>重播开场</span>
              </button>

              <button
                type="button"
                onClick={onResetCamera}
                title="重置视角"
                className="flex items-center gap-1.5 rounded-lg border border-[#d4af37]/25 bg-[#061c13] px-3 py-2 text-xs font-medium text-[#d5dfd9] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#d4af37]" />
                <span>重置视角</span>
              </button>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* 角落手势识别调试状态显示（手机端默认折叠为小胶囊，可点击展开） */}
      <div className="pointer-events-auto fixed top-[74px] left-3 sm:top-auto sm:left-auto sm:bottom-5 sm:right-5 z-20 rounded-lg border border-[#d4af37]/30 bg-[#04150e]/90 px-2.5 py-1.5 sm:px-3 sm:py-2 text-[10px] sm:text-[11px] leading-snug sm:leading-relaxed text-[#c6d6ce] shadow-xl tabular-nums">
        <button
          type="button"
          onClick={() => setDebugExpandedMobile((v) => !v)}
          className="sm:hidden flex items-center gap-1.5 text-left whitespace-nowrap"
        >
          <span className="text-[#9cb2a7]">手势</span>
          <span className="font-mono font-semibold text-[#f6e3a1]">
            {gestureState.rawGesture} ({DEBUG_GESTURE_CN[gestureState.rawGesture]})
          </span>
          {debugExpandedMobile ? (
            <ChevronUp className="h-3 w-3 text-[#d4af37]" />
          ) : (
            <ChevronDown className="h-3 w-3 text-[#d4af37]" />
          )}
        </button>

        <div className={`${debugExpandedMobile ? 'mt-1.5 block' : 'hidden'} sm:block`}>
          <div className="hidden sm:flex items-center justify-between gap-4">
            <span className="text-[#9cb2a7]">识别手势</span>
            <span className="font-mono font-semibold text-[#f6e3a1]">
              {gestureState.rawGesture} ({DEBUG_GESTURE_CN[gestureState.rawGesture]})
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <span className="text-[#9cb2a7]">当前状态</span>
            <span className="font-mono text-[#d8e5de]">
              {textActive
                ? 'MERRY CHRISTMAS'
                : mode === 'FORMED'
                  ? 'FORMED (成树)'
                  : 'CHAOS (散开)'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <span className="text-[#9cb2a7]">镜头前后</span>
            <span className="font-mono text-[#d8e5de]">
              {gestureState.handDepth > 0.08
                ? '推近'
                : gestureState.handDepth < -0.08
                  ? '拉远'
                  : '居中'}{' '}
              ({gestureState.handDepth.toFixed(2)})
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <span className="text-[#9cb2a7]">关键点</span>
            <span className="font-mono text-[#d8e5de]">
              {gestureState.landmarksCount} · 伸直 {gestureState.extendedFingers}/4
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <span className="text-[#9cb2a7]">送帧 / 回调</span>
            <span className="font-mono text-[#d8e5de]">
              {gestureState.sendCount} / {gestureState.resultsCount}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            <span className="text-[#9cb2a7]">识别引擎</span>
            <span className="font-mono text-[#d8e5de]">
              {gestureState.initStatus} · {gestureState.engine}
            </span>
          </div>
          {gestureState.engineError && (
            <p className="mt-1 max-w-[190px] sm:max-w-[230px] break-words text-[10px] text-amber-300">
              {gestureState.engineError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
