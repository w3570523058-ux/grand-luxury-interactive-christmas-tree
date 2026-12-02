import { useCallback, useEffect, useRef, useState } from 'react';
import { SkipForward, Volume2, VolumeX } from 'lucide-react';

interface IntroVideoSplashProps {
  phase: 'playing' | 'exiting' | 'done';
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  onPlaybackStarted: () => void;
  registerOffsetProvider: (getter: (() => number) | null) => void;
  onWarmupScene: () => void;
  onStartExit: () => void;
  onFinishExit: () => void;
}

const PRIMARY_VIDEO_URL = '/assets/aistudio/intro-splash.mp4';
const FALLBACK_VIDEO_URL = '/assets/aistudio/lv_0_20261201202140_d5e2cb42.mp4';
const POSTER_URL = '/assets/aistudio/intro-poster.jpg';

// Fixed deterministic opening timeline (immune to network buffering once preloaded)
const WARMUP_AT_MS = 8300;
const CROSSFADE_AT_MS = 8800;
const CROSSFADE_DURATION_MS = 1000;

interface WeixinJSBridgeApi {
  invoke?: (api: string, params: Record<string, unknown>, callback?: () => void) => void;
}

const isWeChatBrowser = () =>
  typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent);

const WECHAT_VIDEO_ATTRS: Record<string, string> = {
  'webkit-playsinline': 'true',
  'x5-playsinline': 'true',
  'x5-video-player-type': 'h5-page',
  'x5-video-player-fullscreen': 'false',
  'x5-video-orientation': 'portrait',
};

function applyInlineVideoAttributes(el: HTMLVideoElement) {
  el.muted = true;
  el.defaultMuted = true;
  el.playsInline = true;
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', 'true');
  el.setAttribute('x5-playsinline', 'true');
  el.setAttribute('x5-video-player-type', 'h5-page');
  el.setAttribute('x5-video-player-fullscreen', 'false');
  el.setAttribute('x5-video-orientation', 'portrait');
}

export function IntroVideoSplash({
  phase,
  isMusicPlaying,
  onToggleMusic,
  onPlaybackStarted,
  registerOffsetProvider,
  onWarmupScene,
  onStartExit,
  onFinishExit,
}: IntroVideoSplashProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const exitStartedRef = useRef(false);
  const warmupFiredRef = useRef(false);
  const onWarmupRef = useRef(onWarmupScene);
  onWarmupRef.current = onWarmupScene;
  const onStartExitRef = useRef(onStartExit);
  onStartExitRef.current = onStartExit;
  const onFinishExitRef = useRef(onFinishExit);
  onFinishExitRef.current = onFinishExit;
  const onPlaybackStartedRef = useRef(onPlaybackStarted);
  onPlaybackStartedRef.current = onPlaybackStarted;

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  const triggerWarmup = useCallback(() => {
    if (warmupFiredRef.current) return;
    warmupFiredRef.current = true;
    onWarmupRef.current();
  }, []);

  const triggerExit = useCallback(() => {
    triggerWarmup();
    if (exitStartedRef.current) return;
    exitStartedRef.current = true;
    onStartExitRef.current();
  }, [triggerWarmup]);

  // 1. Preload the full intro video into memory (Blob URL) on normal browsers;
  //    in WeChat WebView (X5 / WKWebView), stream the MP4 directly because blob: URLs often stall.
  useEffect(() => {
    if (isWeChatBrowser()) {
      setBlobUrl(PRIMARY_VIDEO_URL);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    const preload = async () => {
      for (const candidate of [PRIMARY_VIDEO_URL, FALLBACK_VIDEO_URL]) {
        try {
          const res = await fetch(candidate);
          if (!res.ok) continue;
          const blob = await res.blob();
          if (cancelled) return;
          createdObjectUrl = URL.createObjectURL(blob);
          setBlobUrl(createdObjectUrl);
          return;
        } catch {
          // try next candidate
        }
      }
      if (!cancelled) {
        setBlobUrl(PRIMARY_VIDEO_URL);
      }
    };

    void preload();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, []);

  useEffect(() => {
    registerOffsetProvider(() => videoRef.current?.currentTime ?? 0);
    return () => {
      registerOffsetProvider(null);
    };
  }, [registerOffsetProvider]);

  // 2. Wait for decode readiness and start inline playback (including WeixinJSBridgeReady in WeChat)
  useEffect(() => {
    if (!blobUrl) return;
    const video = videoRef.current;
    const bgVideo = bgVideoRef.current;
    if (!video) return;

    const isWeChat = isWeChatBrowser();
    let disposed = false;
    let started = false;
    let starting = false;
    let triedFallbackSrc = false;

    setVideoPlaying(false);
    setProgress(0);
    exitStartedRef.current = false;
    warmupFiredRef.current = false;

    applyInlineVideoAttributes(video);
    video.src = blobUrl;
    video.currentTime = 0;
    video.load();

    if (bgVideo && !isWeChat) {
      applyInlineVideoAttributes(bgVideo);
      bgVideo.src = blobUrl;
      bgVideo.currentTime = 0;
      bgVideo.load();
    }

    const startPlayback = async () => {
      if (disposed || started || starting) return;
      starting = true;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      try {
        await video.play();
        if (disposed) return;
        started = true;
        starting = false;
        setVideoPlaying(true);
        onPlaybackStartedRef.current();
        if (!isWeChat) {
          bgVideo?.play().catch(() => {});
        }
      } catch {
        starting = false;
        if (!isWeChat) {
          triggerExit();
        }
      }
    };

    const handleCanPlayThrough = () => {
      void startPlayback();
    };

    const handleWeChatBridgeReady = () => {
      const bridge = (window as unknown as { WeixinJSBridge?: WeixinJSBridgeApi }).WeixinJSBridge;
      if (bridge?.invoke) {
        try {
          bridge.invoke('getNetworkType', {}, () => {
            void startPlayback();
          });
        } catch {
          // ignore
        }
      }
      void startPlayback();
    };

    const handleWeChatGesture = () => {
      if (!started) {
        void startPlayback();
      }
    };

    const handleVideoError = () => {
      if (isWeChat && !triedFallbackSrc) {
        triedFallbackSrc = true;
        applyInlineVideoAttributes(video);
        video.src = FALLBACK_VIDEO_URL;
        video.currentTime = 0;
        video.load();
        void startPlayback();
        return;
      }
      triggerExit();
    };

    const wechatReadyEvents = ['loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough'] as const;
    const wechatTouchEvents: Array<keyof WindowEventMap> = [
      'touchstart',
      'touchend',
      'pointerdown',
      'click',
    ];

    video.addEventListener('error', handleVideoError);

    if (isWeChat) {
      for (const evt of wechatReadyEvents) {
        video.addEventListener(evt, handleCanPlayThrough);
      }
      document.addEventListener('WeixinJSBridgeReady', handleWeChatBridgeReady, false);
      for (const evt of wechatTouchEvents) {
        window.addEventListener(evt, handleWeChatGesture, { capture: true, passive: true });
      }
      if ((window as unknown as { WeixinJSBridge?: WeixinJSBridgeApi }).WeixinJSBridge) {
        handleWeChatBridgeReady();
      }
      if (video.readyState >= 2) {
        void startPlayback();
      }
    } else if (video.readyState >= 4) {
      void startPlayback();
    } else {
      video.addEventListener('canplaythrough', handleCanPlayThrough, { once: true });
    }

    return () => {
      disposed = true;
      video.removeEventListener('error', handleVideoError);
      video.removeEventListener('canplaythrough', handleCanPlayThrough);
      if (isWeChat) {
        for (const evt of wechatReadyEvents) {
          video.removeEventListener(evt, handleCanPlayThrough);
        }
        document.removeEventListener('WeixinJSBridgeReady', handleWeChatBridgeReady, false);
        for (const evt of wechatTouchEvents) {
          window.removeEventListener(evt, handleWeChatGesture, true);
        }
      }
    };
  }, [blobUrl, triggerExit]);

  // 3. Deterministic wall-clock timeline anchored cleanly when playback starts
  useEffect(() => {
    if (!videoPlaying || phase !== 'playing') return;

    const startWall = performance.now();
    let rafId = 0;

    const tick = () => {
      const elapsed = performance.now() - startWall;
      setProgress(Math.min(1, elapsed / CROSSFADE_AT_MS));

      if (elapsed >= WARMUP_AT_MS) {
        triggerWarmup();
      }
      if (elapsed >= CROSSFADE_AT_MS) {
        triggerExit();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [videoPlaying, phase, triggerWarmup, triggerExit]);

  // 4. Fixed 1.0s crossfade out directly over live 3D scene
  useEffect(() => {
    if (phase !== 'exiting') return;
    const timer = window.setTimeout(() => {
      onFinishExitRef.current();
    }, CROSSFADE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'done') return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#070418] transition-opacity duration-[1000ms] ease-linear ${
        phase === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Desktop atmospheric blurred backdrop (static frame-0 poster while preloading, live blurred video once playing) */}
      <img
        src={POSTER_URL}
        alt=""
        aria-hidden="true"
        className={`hidden sm:block absolute inset-0 h-full w-full scale-110 blur-2xl object-cover pointer-events-none transition-opacity duration-200 ${
          videoPlaying ? 'opacity-0' : 'opacity-35'
        }`}
      />
      <video
        ref={bgVideoRef}
        playsInline
        muted
        preload="auto"
        aria-hidden="true"
        {...WECHAT_VIDEO_ATTRS}
        className={`hidden sm:block absolute inset-0 h-full w-full scale-110 blur-2xl object-cover pointer-events-none transition-opacity duration-200 ${
          videoPlaying ? 'opacity-35' : 'opacity-0'
        }`}
      />

      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_30%,rgba(7,4,24,0.55)_75%,#070418_100%)]"
        aria-hidden="true"
      />

      {/* Primary portrait frame: holds on exact first frame until fully buffered, then plays smoothly */}
      <div className="relative z-10 flex h-full w-full items-center justify-center">
        {!videoPlaying && (
          <img
            src={POSTER_URL}
            alt="圣诞开场动画首帧"
            className="h-full w-full object-cover sm:w-auto sm:max-w-full sm:object-contain sm:drop-shadow-[0_0_50px_rgba(212,175,55,0.22)]"
          />
        )}
        <video
          ref={videoRef}
          poster={POSTER_URL}
          playsInline
          muted
          preload="auto"
          onEnded={triggerExit}
          {...WECHAT_VIDEO_ATTRS}
          className={`h-full w-full object-cover sm:w-auto sm:max-w-full sm:object-contain sm:drop-shadow-[0_0_50px_rgba(212,175,55,0.22)] ${
            videoPlaying ? 'opacity-100' : 'opacity-0 absolute inset-0 pointer-events-none'
          }`}
        />
      </div>

      {/* Minimal top-right controls: sound toggle & skip */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
        <button
          type="button"
          data-bgm-toggle="true"
          onClick={onToggleMusic}
          aria-pressed={isMusicPlaying}
          aria-label={isMusicPlaying ? '关闭背景音乐' : '开启背景音乐'}
          className="flex items-center gap-1.5 rounded-full border border-[#d4af37]/45 bg-[#04150e]/80 px-3 py-1.5 text-xs font-medium text-[#f6e3a1] backdrop-blur-md hover:bg-[#08281b] transition-colors"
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
          onClick={triggerExit}
          className="flex items-center gap-1.5 rounded-full border border-[#d4af37]/45 bg-[#04150e]/80 px-3.5 py-1.5 text-xs font-medium text-[#f6e3a1] backdrop-blur-md hover:bg-[#08281b] transition-colors"
        >
          <span>跳过</span>
          <SkipForward className="h-3.5 w-3.5 text-[#d4af37]" />
        </button>
      </div>

      {/* Subtle golden progress hairline */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-0.5 bg-white/10">
        <div
          className="h-full bg-gradient-to-r from-[#b58b24] via-[#f6e3a1] to-[#d4af37] transition-[width] duration-100 ease-linear"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
    </div>
  );
}
