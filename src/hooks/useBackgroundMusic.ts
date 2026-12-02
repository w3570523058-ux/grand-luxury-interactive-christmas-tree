import { useCallback, useEffect, useRef, useState } from 'react';

interface UseBackgroundMusicOptions {
  src?: string;
  volume?: number;
}

interface Deck {
  source: AudioBufferSourceNode;
  gain: GainNode;
  scheduleTimer: number | null;
  endedNormally: boolean;
}

const DEFAULT_BGM_URL = '/assets/aistudio/intro-bgm.mp3';
const CROSSFADE_SEC = 0.85;
const SCHEDULE_AHEAD_SEC = 0.2;

/**
 * Trims near-silent encoder padding at the start and end of a decoded AudioBuffer
 * so looping across the boundary has no audible pause or gap.
 */
function trimSilentPadding(ctx: AudioContext, raw: AudioBuffer): AudioBuffer {
  const threshold = 0.0004;
  const { numberOfChannels, length, sampleRate } = raw;

  let start = 0;
  outerStart: for (let i = 0; i < length; i++) {
    for (let c = 0; c < numberOfChannels; c++) {
      if (Math.abs(raw.getChannelData(c)[i]) > threshold) {
        start = Math.max(0, i - Math.floor(sampleRate * 0.005));
        break outerStart;
      }
    }
  }

  let end = length;
  outerEnd: for (let i = length - 1; i > start; i--) {
    for (let c = 0; c < numberOfChannels; c++) {
      if (Math.abs(raw.getChannelData(c)[i]) > threshold) {
        end = Math.min(length, i + Math.floor(sampleRate * 0.005));
        break outerEnd;
      }
    }
  }

  const trimmedLength = end - start;
  if (trimmedLength <= sampleRate * 0.5 || (start === 0 && end === length)) {
    return raw;
  }

  const trimmed = ctx.createBuffer(numberOfChannels, trimmedLength, sampleRate);
  for (let c = 0; c < numberOfChannels; c++) {
    const src = raw.getChannelData(c).subarray(start, end);
    trimmed.copyToChannel(src, c, 0);
  }
  return trimmed;
}

interface WeixinJSBridgeApi {
  invoke?: (api: string, params: Record<string, unknown>, callback?: () => void) => void;
}

const isWeChatBrowser = () =>
  typeof navigator !== 'undefined' && /MicroMessenger/i.test(navigator.userAgent);

function primeAudioContext(ctx: AudioContext) {
  try {
    const silentBuffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // ignore
  }
}

export function useBackgroundMusic({
  src = DEFAULT_BGM_URL,
  volume = 0.5,
}: UseBackgroundMusicOptions = {}) {
  // Default ON ("待命"): starts automatically if permitted, or immediately upon first user interaction anywhere.
  const userEnabledRef = useRef(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const decksRef = useRef<Set<Deck>>(new Set());
  const activeDeckRef = useRef<Deck | null>(null);
  const offsetProviderRef = useRef<(() => number) | null>(null);
  const armedRef = useRef(false);
  const destroyedRef = useRef(false);

  // Fallback <audio> if Web Audio API is unavailable or while WeChat WebView awaits Web Audio unlock/decode
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const usingFallbackRef = useRef(false);
  const suppressFallbackPauseRef = useRef(false);

  const syncPlayingState = useCallback((next: boolean) => {
    isPlayingRef.current = next;
    setIsPlaying(next);
  }, []);

  const pauseFallbackSafely = useCallback(() => {
    const fallback = fallbackAudioRef.current;
    usingFallbackRef.current = false;
    if (!fallback || fallback.paused) return;
    suppressFallbackPauseRef.current = true;
    try {
      fallback.pause();
    } finally {
      suppressFallbackPauseRef.current = false;
    }
  }, []);

  const startFallbackAudio = useCallback(
    (offsetSec: number) => {
      const fallback = fallbackAudioRef.current;
      if (!fallback || !userEnabledRef.current || destroyedRef.current) return;
      fallback.volume = volume;
      if (offsetSec > 0 && fallback.readyState >= 1) {
        try {
          fallback.currentTime = offsetSec;
        } catch {
          // ignore
        }
      }
      usingFallbackRef.current = true;
      fallback
        .play()
        .then(() => {
          if (destroyedRef.current || !userEnabledRef.current) {
            pauseFallbackSafely();
            return;
          }
          usingFallbackRef.current = true;
          syncPlayingState(true);
        })
        .catch(() => {
          usingFallbackRef.current = false;
          syncPlayingState(false);
        });
    },
    [pauseFallbackSafely, syncPlayingState, volume]
  );

  const stopAllDecks = useCallback((fadeSec = 0.08) => {
    const ctx = audioCtxRef.current;
    const decks = Array.from(decksRef.current);
    decksRef.current.clear();
    activeDeckRef.current = null;

    for (const deck of decks) {
      deck.endedNormally = true;
      if (deck.scheduleTimer !== null) {
        window.clearTimeout(deck.scheduleTimer);
        deck.scheduleTimer = null;
      }
      if (ctx) {
        try {
          const now = ctx.currentTime;
          deck.gain.gain.cancelScheduledValues(now);
          deck.gain.gain.setValueAtTime(deck.gain.gain.value, now);
          deck.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
          deck.source.stop(now + fadeSec + 0.02);
        } catch {
          try {
            deck.source.stop();
          } catch {
            // already stopped
          }
        }
      } else {
        try {
          deck.source.stop();
        } catch {
          // already stopped
        }
      }
    }
  }, []);

  const spawnDeck = useCallback(
    (offsetSec: number, scheduledStartTime?: number, crossfadeInSec = 0.03) => {
      const ctx = audioCtxRef.current;
      const master = masterGainRef.current;
      const buffer = bufferRef.current;
      if (!ctx || !master || !buffer || !userEnabledRef.current || destroyedRef.current) {
        return null;
      }

      const safeOffset =
        offsetSec > 0 && offsetSec < buffer.duration - 0.15 ? offsetSec : 0;
      const startTime = scheduledStartTime ?? ctx.currentTime;
      const remaining = Math.max(0.1, buffer.duration - safeOffset);
      const fadeSec = Math.min(CROSSFADE_SEC, remaining * 0.45);

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(1, startTime + Math.max(0.02, crossfadeInSec));

      source.connect(gain);
      gain.connect(master);

      const deck: Deck = {
        source,
        gain,
        scheduleTimer: null,
        endedNormally: false,
      };
      decksRef.current.add(deck);
      activeDeckRef.current = deck;

      const overlapStart = startTime + Math.max(0.05, remaining - fadeSec);
      const delayMs = Math.max(0, (overlapStart - ctx.currentTime - SCHEDULE_AHEAD_SEC) * 1000);

      deck.scheduleTimer = window.setTimeout(() => {
        deck.scheduleTimer = null;
        if (
          destroyedRef.current ||
          !userEnabledRef.current ||
          !isPlayingRef.current ||
          activeDeckRef.current !== deck ||
          !audioCtxRef.current
        ) {
          return;
        }
        const now = audioCtxRef.current.currentTime;
        const exactOverlap = Math.max(now + 0.01, overlapStart);

        deck.endedNormally = true;
        deck.gain.gain.cancelScheduledValues(exactOverlap);
        deck.gain.gain.setValueAtTime(1, exactOverlap);
        deck.gain.gain.linearRampToValueAtTime(0, exactOverlap + fadeSec);
        try {
          deck.source.stop(exactOverlap + fadeSec + 0.05);
        } catch {
          // ignore
        }

        spawnDeck(0, exactOverlap, fadeSec);
      }, delayMs);

      source.onended = () => {
        if (deck.scheduleTimer !== null) {
          window.clearTimeout(deck.scheduleTimer);
          deck.scheduleTimer = null;
        }
        decksRef.current.delete(deck);
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }

        // Safety net if browser background-throttled timers before overlap fired
        if (
          !deck.endedNormally &&
          !destroyedRef.current &&
          userEnabledRef.current &&
          isPlayingRef.current &&
          !usingFallbackRef.current &&
          activeDeckRef.current === deck &&
          audioCtxRef.current?.state === 'running'
        ) {
          spawnDeck(0, audioCtxRef.current.currentTime, 0.04);
        }
      };

      source.start(startTime, safeOffset);
      return deck;
    },
    []
  );

  const startPlaybackAt = useCallback(
    (offsetSec: number) => {
      if (!userEnabledRef.current || destroyedRef.current) return;

      const ctx = audioCtxRef.current;
      const master = masterGainRef.current;
      if (ctx && master && ctx.state === 'running' && bufferRef.current) {
        pauseFallbackSafely();
        stopAllDecks(0.05);
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(0, now);
        master.gain.linearRampToValueAtTime(volume, now + 0.06);
        spawnDeck(offsetSec, now, 0.03);
        syncPlayingState(true);
        return;
      }

      if ((!ctx || isWeChatBrowser()) && fallbackAudioRef.current) {
        startFallbackAudio(offsetSec);
      }
    },
    [pauseFallbackSafely, spawnDeck, startFallbackAudio, stopAllDecks, syncPlayingState, volume]
  );

  const attemptStartIfUnlocked = useCallback(
    (forceRestartOffset?: number) => {
      if (!userEnabledRef.current || destroyedRef.current) return;
      const ctx = audioCtxRef.current;

      if (ctx && ctx.state === 'running') {
        if (usingFallbackRef.current && forceRestartOffset === 0) {
          // Fallback HTMLAudio already started in WeChat; avoid audible double-start
          return;
        }
        if (!isPlayingRef.current || forceRestartOffset !== undefined) {
          const offset =
            forceRestartOffset !== undefined
              ? forceRestartOffset
              : offsetProviderRef.current
                ? offsetProviderRef.current()
                : 0;
          startPlaybackAt(offset);
        }
        return;
      }

      if (isWeChatBrowser() && !isPlayingRef.current && fallbackAudioRef.current) {
        const offset =
          forceRestartOffset !== undefined
            ? forceRestartOffset
            : offsetProviderRef.current
              ? offsetProviderRef.current()
              : 0;
        startFallbackAudio(offset);
      }
    },
    [startFallbackAudio, startPlaybackAt]
  );

  // Initialize AudioContext, decode BGM upfront, and listen for first user interaction or WeixinJSBridgeReady
  useEffect(() => {
    destroyedRef.current = false;
    let cancelled = false;
    const isWeChat = isWeChatBrowser();

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;

    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.setValueAtTime(volume, ctx.currentTime);
        master.connect(ctx.destination);

        audioCtxRef.current = ctx;
        masterGainRef.current = master;

        ctx.onstatechange = () => {
          if (cancelled) return;
          if (ctx.state !== 'running' && isPlayingRef.current && !usingFallbackRef.current) {
            syncPlayingState(false);
          } else if (
            ctx.state === 'running' &&
            userEnabledRef.current &&
            armedRef.current &&
            !isPlayingRef.current &&
            !usingFallbackRef.current &&
            bufferRef.current
          ) {
            const offset = offsetProviderRef.current ? offsetProviderRef.current() : 0;
            startPlaybackAt(offset);
          }
        };

        void (async () => {
          try {
            const res = await fetch(src);
            if (!res.ok || cancelled) return;
            const ab = await res.arrayBuffer();
            if (cancelled) return;
            const decoded = await ctx.decodeAudioData(ab);
            if (cancelled) return;
            bufferRef.current = trimSilentPadding(ctx, decoded);

            if (
              userEnabledRef.current &&
              armedRef.current &&
              !isPlayingRef.current &&
              !usingFallbackRef.current &&
              ctx.state === 'running'
            ) {
              const offset = offsetProviderRef.current ? offsetProviderRef.current() : 0;
              startPlaybackAt(offset);
            }
          } catch {
            // Audio decode failed; stay safely muted or fallback on WeChat without throwing
          }
        })();
      } catch {
        // Fall through to HTMLAudioElement fallback
      }
    }

    if ((!audioCtxRef.current || isWeChat) && typeof Audio !== 'undefined') {
      const audio = new Audio(src);
      audio.loop = true;
      audio.volume = volume;
      audio.preload = 'auto';
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', 'true');
      audio.onplay = () => {
        usingFallbackRef.current = true;
        syncPlayingState(true);
      };
      audio.onpause = () => {
        if (suppressFallbackPauseRef.current) return;
        if (usingFallbackRef.current) {
          usingFallbackRef.current = false;
          syncPlayingState(false);
        }
      };
      fallbackAudioRef.current = audio;
    }

    const unlockAndStart = () => {
      if (cancelled || !userEnabledRef.current || isPlayingRef.current) return;
      armedRef.current = true;

      const offset = offsetProviderRef.current ? offsetProviderRef.current() : 0;
      const ctx = audioCtxRef.current;

      if (ctx) {
        if (ctx.state === 'suspended') {
          primeAudioContext(ctx);
          ctx
            .resume()
            .then(() => {
              if (
                !cancelled &&
                userEnabledRef.current &&
                !isPlayingRef.current &&
                !usingFallbackRef.current &&
                bufferRef.current
              ) {
                const currentOffset = offsetProviderRef.current
                  ? offsetProviderRef.current()
                  : offset;
                startPlaybackAt(currentOffset);
              }
            })
            .catch(() => {});
        }

        if (ctx.state === 'running' && bufferRef.current) {
          startPlaybackAt(offset);
          return;
        }

        if (isWeChat && fallbackAudioRef.current && !usingFallbackRef.current) {
          startFallbackAudio(offset);
        }
        return;
      }

      if (fallbackAudioRef.current) {
        startFallbackAudio(offset);
      }
    };

    const handleGlobalUnlock = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest?.('[data-bgm-toggle="true"]')) {
        return;
      }
      unlockAndStart();
    };

    const handleWeChatBridgeReady = () => {
      const bridge = (window as unknown as { WeixinJSBridge?: WeixinJSBridgeApi }).WeixinJSBridge;
      if (bridge?.invoke) {
        try {
          bridge.invoke('getNetworkType', {}, () => {
            unlockAndStart();
          });
        } catch {
          // ignore
        }
      }
      unlockAndStart();
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'touchstart',
      'touchend',
      'click',
      'keydown',
    ];
    for (const evt of events) {
      window.addEventListener(evt, handleGlobalUnlock, { capture: true, passive: true });
    }

    if (isWeChat) {
      document.addEventListener('WeixinJSBridgeReady', handleWeChatBridgeReady, false);
      if ((window as unknown as { WeixinJSBridge?: WeixinJSBridgeApi }).WeixinJSBridge) {
        handleWeChatBridgeReady();
      }
    }

    return () => {
      cancelled = true;
      destroyedRef.current = true;
      for (const evt of events) {
        window.removeEventListener(evt, handleGlobalUnlock, true);
      }
      if (isWeChat) {
        document.removeEventListener('WeixinJSBridgeReady', handleWeChatBridgeReady, false);
      }
      stopAllDecks(0.02);
      if (audioCtxRef.current) {
        audioCtxRef.current.onstatechange = null;
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      masterGainRef.current = null;
      bufferRef.current = null;
      if (fallbackAudioRef.current) {
        suppressFallbackPauseRef.current = true;
        fallbackAudioRef.current.pause();
        fallbackAudioRef.current.src = '';
        fallbackAudioRef.current = null;
        suppressFallbackPauseRef.current = false;
      }
      usingFallbackRef.current = false;
    };
  }, [src, startFallbackAudio, startPlaybackAt, stopAllDecks, syncPlayingState, volume]);

  const registerOffsetProvider = useCallback((getter: (() => number) | null) => {
    offsetProviderRef.current = getter;
  }, []);

  const notifyIntroStarted = useCallback(
    (restartFromZero = false) => {
      armedRef.current = true;
      if (!userEnabledRef.current) return;
      attemptStartIfUnlocked(restartFromZero ? 0 : undefined);
    },
    [attemptStartIfUnlocked]
  );

  const toggle = useCallback(() => {
    if (isPlayingRef.current) {
      userEnabledRef.current = false;
      pauseFallbackSafely();
      const ctx = audioCtxRef.current;
      const master = masterGainRef.current;
      if (ctx && master) {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + 0.14);
        stopAllDecks(0.14);
      }
      syncPlayingState(false);
    } else {
      userEnabledRef.current = true;
      armedRef.current = true;
      const ctx = audioCtxRef.current;
      const offset = offsetProviderRef.current ? offsetProviderRef.current() : 0;

      if (ctx) {
        const runStart = () => {
          if (
            userEnabledRef.current &&
            !isPlayingRef.current &&
            !usingFallbackRef.current &&
            bufferRef.current
          ) {
            const currentOffset = offsetProviderRef.current ? offsetProviderRef.current() : offset;
            startPlaybackAt(currentOffset);
          }
        };
        if (ctx.state === 'suspended') {
          primeAudioContext(ctx);
          ctx.resume().then(runStart).catch(() => {});
        }
        if (ctx.state === 'running' && bufferRef.current) {
          startPlaybackAt(offset);
        } else if (isWeChatBrowser() && fallbackAudioRef.current) {
          startFallbackAudio(offset);
        }
      } else {
        startPlaybackAt(offset);
      }
    }
  }, [pauseFallbackSafely, startFallbackAudio, startPlaybackAt, stopAllDecks, syncPlayingState]);

  return {
    isPlaying,
    toggle,
    notifyIntroStarted,
    registerOffsetProvider,
  };
}
