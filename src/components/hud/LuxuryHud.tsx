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
  SlidersHorizontal,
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

interface CountdownParts {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
}

function getChristmasCountdownParts(): CountdownParts {
  const diff = Math.max(0, TARGET_CHRISTMAS_2026 - Date.now());
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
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
  const [dockIdle, setDockIdle] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [countdown, setCountdown] = useState<CountdownParts>(() =>
    getChristmasCountdownParts()
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dockIdleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown(getChristmasCountdownParts());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (dockCollapsed || focusedPhoto !== null) {
      if (dockIdleTimerRef.current !== null) {
        window.clearTimeout(dockIdleTimerRef.current);
        dockIdleTimerRef.current = null;
      }
      setDockIdle(false);
      return;
    }

    const scheduleAutoHide = () => {
      setDockIdle(false);
      if (dockIdleTimerRef.current !== null) {
        window.clearTimeout(dockIdleTimerRef.current);
      }
      dockIdleTimerRef.current = window.setTimeout(() => {
        setDockIdle(true);
      }, 3000);
    };

    scheduleAutoHide();

    const events: Array<keyof WindowEventMap> = [
      'pointermove',
      'pointerdown',
      'touchstart',
      'wheel',
      'keydown',
    ];
    events.forEach((evt) => window.addEventListener(evt, scheduleAutoHide, { passive: true }));

    return () => {
      if (dockIdleTimerRef.current !== null) {
        window.clearTimeout(dockIdleTimerRef.current);
        dockIdleTimerRef.current = null;
      }
      events.forEach((evt) => window.removeEventListener(evt, scheduleAutoHide));
    };
  }, [dockCollapsed, focusedPhoto]);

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

  const cameraFrameClass = !gestureState.handDetected
    ? 'border-[#d4af37]/45 shadow-lg'
    : gestureState.isPinching
      ? 'border-blue-400 ring-2 ring-blue-400/50 shadow-[0_0_16px_rgba(96,165,250,0.45)]'
      : gestureState.gesture === 'VICTORY'
        ? 'border-pink-400 ring-2 ring-pink-400/50 shadow-[0_0_16px_rgba(244,114,182,0.45)]'
        : gestureState.gesture === 'POINT'
          ? 'border-cyan-400 ring-2 ring-cyan-400/50 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
          : gestureState.gesture === 'OPEN'
            ? 'border-amber-400 ring-2 ring-amber-400/50 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
            : gestureState.gesture === 'CLOSED'
              ? 'border-emerald-400 ring-2 ring-emerald-400/50 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
              : 'border-[#f3d26b] ring-1 ring-[#f3d26b]/45 shadow-[0_0_12px_rgba(243,210,107,0.3)]';

  const cameraShortStatus = !gestureState.handDetected
    ? '等待手势'
    : gestureState.isPinching
      ? '捏合看图'
      : gestureState.gesture === 'VICTORY'
        ? 'V字拼字'
        : gestureState.gesture === 'POINT'
          ? '食指牵引'
          : gestureState.gesture === 'OPEN'
            ? '张掌散开'
            : gestureState.gesture === 'CLOSED'
              ? '握拳成树'
              : '手掌就绪';

  const countdownUnits: Array<{ value: string; label: string }> = [
    { value: countdown.days, label: '天' },
    { value: countdown.hours, label: '时' },
    { value: countdown.minutes, label: '分' },
    { value: countdown.seconds, label: '秒' },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-3 pt-3 pb-2 sm:px-7 sm:pt-6 sm:pb-3">
      {/* 顶部栏：左上角品牌标题 + 倒计时卡片；右上角音乐开关 + 调试面板按钮 + 手势模式常驻摄像头小窗 */}
      <div className="flex items-start justify-between gap-2 sm:gap-6">
        <div className="pointer-events-auto select-none min-w-0">
          <h1 className="font-display text-[15px] min-[375px]:text-[17px] sm:text-3xl lg:text-4xl font-semibold tracking-normal sm:tracking-wide text-[#f6e3a1] leading-tight drop-shadow-md whitespace-nowrap">
            荼Tu送你一个圣诞礼物🎄
          </h1>
          <div className="mt-1 sm:mt-1.5 flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs tracking-wider text-[#b7c8bf]">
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

          {/* 倒计时卡片 */}
          <div className="mt-2.5 sm:mt-3 inline-flex flex-col rounded-xl border border-[#d4af37]/50 bg-[#060916]/65 px-3 py-2 sm:px-4 sm:py-2.5 backdrop-blur-md shadow-[0_0_22px_rgba(212,175,55,0.18),inset_0_0_12px_rgba(212,175,55,0.06)]">
            <div className="text-center text-[10px] sm:text-[11px] tracking-[0.18em] text-[#e8cf7d]">
              — 距离圣诞节 —
            </div>
            <div className="mt-1.5 flex items-center">
              {countdownUnits.map((unit, idx) => (
                <div key={unit.label} className="flex items-center">
                  {idx > 0 && (
                    <div
                      className="mx-2 sm:mx-3 h-7 sm:h-9 w-px bg-[#d4af37]/30"
                      aria-hidden="true"
                    />
                  )}
                  <div className="flex min-w-[34px] sm:min-w-[44px] flex-col items-center">
                    <span className="text-[30px] sm:text-[36px] font-semibold leading-none tracking-tight text-white tabular-nums drop-shadow-[0_1px_8px_rgba(255,255,255,0.18)]">
                      {unit.value}
                    </span>
                    <span className="mt-1 text-[10px] sm:text-[11px] font-medium leading-none text-[#d4af37]">
                      {unit.label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 右上角：音乐开关 + 调试面板按钮 + 手势模式常驻摄像头预览小窗 */}
        <div className="relative flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-2">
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

            <button
              type="button"
              onClick={() => setRightPanelOpen((v) => !v)}
              aria-expanded={rightPanelOpen}
              aria-label={rightPanelOpen ? '收起识别与调试面板' : '展开识别与调试面板'}
              title={rightPanelOpen ? '收起识别与调试面板' : '展开识别与调试面板'}
              className={`pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-md transition-all shadow-md ${
                rightPanelOpen
                  ? 'border-[#d4af37]/65 bg-[#0a1328]/75 text-[#f6e3a1]'
                  : 'border-[#d4af37]/35 bg-[#060916]/45 text-[#e6c463]/90 hover:border-[#d4af37]/60 hover:bg-[#0a1328]/65'
              }`}
            >
              {rightPanelOpen ? (
                <X className="h-3.5 w-3.5" />
              ) : (
                <SlidersHorizontal className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* 手势模式常驻摄像头预览小窗（带手部关键点叠加与边框颜色识别反馈；未开启手势时仅隐藏但保持挂载以随时响应） */}
          <div
            className={
              gestureState.enabled
                ? `pointer-events-auto w-32 min-[400px]:w-36 sm:w-44 overflow-hidden rounded-xl border-2 bg-[#060916]/85 transition-colors duration-150 ${cameraFrameClass}`
                : 'hidden'
            }
          >
            <div className="flex items-center justify-between border-b border-white/10 px-2 py-1">
              <span className="text-[10px] sm:text-[11px] font-medium text-[#f5e4a8] truncate">
                {cameraShortStatus}
              </span>
              <button
                type="button"
                onClick={onStopCamera}
                aria-label="关闭摄像头手势控制"
                className="rounded p-0.5 text-[#b7c8bf] hover:bg-white/10 hover:text-white transition-colors"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="relative aspect-[4/3] w-full bg-[#02060d]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full -scale-x-100 object-cover opacity-85"
              />
              <canvas
                ref={overlayCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
              {gestureState.initializing && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#060916]/90 px-2 text-center text-[11px] text-[#e6c463]">
                  开启中...
                </div>
              )}
            </div>
            <div className="border-t border-white/10 px-2 py-1 text-[10px] leading-tight">
              <p className="font-medium text-[#f5e4a8] truncate">{gestureLabel}</p>
            </div>
          </div>

          {/* 识别与调试统一面板：默认隐藏，仅点击圆形按钮展开 */}
          <div
            aria-hidden={!rightPanelOpen}
            className={`absolute top-10 right-0 z-20 w-56 sm:w-64 overflow-hidden rounded-xl border border-[#d4af37]/35 bg-[#060916]/90 shadow-2xl transition-all duration-200 origin-top-right ${
              rightPanelOpen
                ? 'pointer-events-auto opacity-100 visible scale-100'
                : 'pointer-events-none opacity-0 invisible scale-95'
            }`}
          >
            {/* 识别状态与调试参数 */}
            <div className="px-3 py-2 text-[11px] leading-relaxed text-[#c6d6ce] tabular-nums">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">识别手势</span>
                <span className="font-mono font-semibold text-[#f6e3a1]">
                  {gestureState.rawGesture} ({DEBUG_GESTURE_CN[gestureState.rawGesture]})
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">当前状态</span>
                <span className="font-mono text-[#d8e5de]">
                  {textActive
                    ? 'MERRY CHRISTMAS'
                    : mode === 'FORMED'
                      ? 'FORMED (成树)'
                      : 'CHAOS (散开)'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">镜头前倾</span>
                <span className="font-mono text-[#d8e5de]">
                  {gestureState.handDepth > 0.08
                    ? '推近'
                    : gestureState.handDepth < -0.08
                      ? '拉远'
                      : '居中'}{' '}
                  ({gestureState.handDepth.toFixed(2)})
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">关键点</span>
                <span className="font-mono text-[#d8e5de]">
                  {gestureState.landmarksCount} · 伸直 {gestureState.extendedFingers}/4
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">送帧 / 回调</span>
                <span className="font-mono text-[#d8e5de]">
                  {gestureState.sendCount} / {gestureState.resultsCount}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#9cb2a7]">识别引擎</span>
                <span className="font-mono text-[#d8e5de]">
                  {gestureState.initStatus} · {gestureState.engine}
                </span>
              </div>
              {gestureState.engineError && (
                <p className="mt-1 break-words text-[10px] text-amber-300">
                  {gestureState.engineError}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 摄像头错误提示 */}
      {gestureState.error && (
        <div className="pointer-events-auto mx-auto max-w-md rounded-lg border border-[#d4af37]/40 bg-[#060916]/85 backdrop-blur-md px-4 py-2 text-xs text-[#f6e3a1] shadow-xl">
          {gestureState.error}
        </div>
      )}

      {/* 底部居中：拍立得聚焦条与低高度半透明毛玻璃控制栏 */}
      <div className="flex flex-col items-center">
        {focusedPhoto && (
          <div className="pointer-events-auto mb-1 flex items-center gap-3 rounded-xl border border-[#d4af37]/35 bg-[#060916]/60 backdrop-blur-md px-3.5 py-1.5 text-xs shadow-2xl">
            <button
              type="button"
              onClick={() => handleStepPhoto(-1)}
              aria-label="上一张拍立得"
              className="rounded-md p-1 text-[#e6c463] hover:bg-white/10 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="min-w-[150px] max-w-[230px] text-center">
              <p className="font-display text-sm sm:text-base italic font-semibold text-[#f7e7ae] truncate">
                {focusedPhoto.caption}
              </p>
              <p className="text-[10px] sm:text-[11px] text-[#a7bbb0] tabular-nums">
                {focusedPhoto.location} · {focusedPhoto.id + 1}/{photos.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStepPhoto(1)}
              aria-label="下一张拍立得"
              className="rounded-md p-1 text-[#e6c463] hover:bg-white/10 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="h-4 w-px bg-[#d4af37]/25" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSelectPhoto(null)}
              aria-label="退出聚焦"
              className="rounded-md p-1 text-[#b7c8bf] hover:bg-white/10 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {focusedPhoto === null && (
          <div className="flex max-w-full flex-col items-center">
            {dockCollapsed ? (
              <button
                type="button"
                onClick={() => setDockCollapsed(false)}
                className="pointer-events-auto flex h-7 items-center gap-1 rounded-full border border-[#d4af37]/30 bg-[#060916]/40 px-3 text-[11px] font-medium text-[#e5c76b] backdrop-blur-md hover:bg-[#0b1228]/60 hover:text-[#fff1b8] transition-colors whitespace-nowrap shrink-0 shadow-lg"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                <span>展开控制栏</span>
              </button>
            ) : (
              <div
                onMouseEnter={() => setDockIdle(false)}
                onTouchStart={() => setDockIdle(false)}
                onFocus={() => setDockIdle(false)}
                className={`pointer-events-auto max-w-[calc(100vw-16px)] rounded-xl border border-[#d4af37]/28 bg-[#060916]/42 px-1.5 py-1 sm:px-2 sm:py-1.5 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.35)] transition-all duration-500 ease-out ${
                  dockIdle
                    ? 'translate-y-[58%] opacity-20 hover:translate-y-0 hover:opacity-100'
                    : 'translate-y-0 opacity-100'
                }`}
              >
                <div className="flex flex-nowrap items-center gap-1 sm:gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div className="flex shrink-0 items-center rounded-lg border border-[#d4af37]/25 bg-black/30 p-0.5">
                    <button
                      type="button"
                      onClick={() => onModeChange('FORMED')}
                      className={`flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        mode === 'FORMED'
                          ? 'bg-[#0b4b34]/90 text-[#f9e7a7] border border-[#d4af37]/45'
                          : 'text-[#b6c5be] hover:text-[#f4efe4]'
                      }`}
                    >
                      <Trees className="h-3 w-3" />
                      <span>聚合成树</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onModeChange('CHAOS')}
                      className={`flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        mode === 'CHAOS'
                          ? 'bg-[#b58b24] text-[#05140d] font-semibold'
                          : 'text-[#b6c5be] hover:text-[#f4efe4]'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>散开粒子</span>
                    </button>
                  </div>

                  <div className="hidden sm:block h-4 w-px shrink-0 bg-[#d4af37]/20" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={onToggleCamera}
                    className={`flex h-7 sm:h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      gestureState.enabled
                        ? 'border-[#d4af37] bg-[#d4af37]/20 text-[#f9e7a7]'
                        : 'border-[#d4af37]/25 bg-white/5 text-[#dce4e0] hover:border-[#d4af37]/50 hover:text-white'
                    }`}
                  >
                    {gestureState.enabled ? (
                      <CameraOff className="h-3 w-3 text-[#f0cf6b]" />
                    ) : (
                      <Camera className="h-3 w-3 text-[#d4af37]" />
                    )}
                    <span>{gestureState.enabled ? '关闭手势' : '手势控制'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectPhoto(photos[0] ?? null)}
                    className="flex h-7 sm:h-8 items-center gap-1.5 rounded-lg border border-[#d4af37]/25 bg-white/5 px-2.5 text-[11px] font-medium text-[#dce4e0] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <ImageIcon className="h-3 w-3 text-[#d4af37]" />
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
                    className="flex h-7 sm:h-8 items-center gap-1.5 rounded-lg border border-[#d4af37]/25 bg-white/5 px-2.5 text-[11px] font-medium text-[#dce4e0] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <ImagePlus className="h-3 w-3 text-[#d4af37]" />
                    <span>上传照片</span>
                  </button>

                  <button
                    type="button"
                    onClick={onReplayIntro}
                    title="重播星河聚树开场动画"
                    className="flex h-7 sm:h-8 items-center gap-1 rounded-lg border border-[#d4af37]/25 bg-white/5 px-2.5 text-[11px] font-medium text-[#dce4e0] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3 w-3 text-[#d4af37]" />
                    <span>重播开场</span>
                  </button>

                  <button
                    type="button"
                    onClick={onResetCamera}
                    title="重置视角"
                    className="flex h-7 sm:h-8 items-center gap-1 rounded-lg border border-[#d4af37]/25 bg-white/5 px-2.5 text-[11px] font-medium text-[#dce4e0] hover:border-[#d4af37]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3 w-3 text-[#d4af37]" />
                    <span>重置视角</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDockCollapsed(true)}
                    title="收起控制栏"
                    aria-label="收起控制栏"
                    className="flex h-7 sm:h-8 w-7 items-center justify-center rounded-lg border border-[#d4af37]/20 bg-white/5 text-[#e5c76b] hover:border-[#d4af37]/45 hover:text-[#fff1b8] transition-colors shrink-0"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
