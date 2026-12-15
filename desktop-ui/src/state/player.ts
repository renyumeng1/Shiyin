import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ContractError,
  DesktopApi,
  Quality,
  Song,
  formatErrorMessage,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import { isSelectableSong } from './paginatedSongs';

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface PlayerFeedback {
  message: string;
  tone: 'info' | 'error';
}

export interface PlayerState {
  status: PlaybackStatus;
  currentSong: Song | null;
  currentListId: string | null;
  quality: string | null;
  preferredQuality: Quality;
  queue: Song[];
  currentIndex: number;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  errorMessage: string | null;
  canPrev: boolean;
  canNext: boolean;
}

export interface UseAudioPlayerOptions {
  api: DesktopApi;
  sessionId: string | null;
  playQuality: Quality;
  audioElement?: HTMLAudioElement;
  onAuthError: (err: ContractError) => void;
  onFeedback?: (feedback: PlayerFeedback) => void;
}

export interface AudioPlayerController extends PlayerState {
  playFromList: (
    song: Song,
    listId: string,
    listSongs: readonly Song[]
  ) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  playPrev: () => Promise<void>;
  playNext: () => Promise<void>;
  seekTo: (seconds: number) => void;
  setVolume: (nextVolume: number) => void;
  toggleMute: () => void;
  stopAndClear: () => void;
}

const VOLUME_STORAGE_KEY = 'musicdown.ui.volume';
const DEFAULT_VOLUME = 0.8;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_VOLUME;
  }
  return Math.max(0, Math.min(1, value));
}

function readSavedVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null || raw.trim() === '') {
      return DEFAULT_VOLUME;
    }
    return clampVolume(Number(raw));
  } catch {
    return DEFAULT_VOLUME;
  }
}

function saveVolumePreference(volume: number): void {
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clampVolume(volume)));
  } catch {
    // Ignore restricted WebView storage errors.
  }
}

function isSafePlayableUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'blob:' ||
      parsed.protocol === 'asset:' ||
      parsed.protocol === 'tauri:'
    );
  } catch {
    return false;
  }
}

function formatPlaybackResolveError(song: Song, error: ContractError): string {
  switch (error.code) {
    case 'UNAVAILABLE':
      return `《${song.title}》暂无可用播放源`;
    case 'STALE_LIST':
      return '当前列表快照已失效，请刷新列表后再播放';
    case 'INVALID_SELECTION':
      return `《${song.title}》暂不可在当前列表中播放，请刷新列表后重试`;
    default:
      return `《${song.title}》播放失败：${formatErrorMessage(error)}`;
  }
}

interface ResolveTrackOptions {
  explicitQueue?: Song[];
  explicitListId?: string;
  preferredQuality?: Quality;
  seekOffset?: number;
  autoPlay?: boolean;
}

export function useAudioPlayer({
  api,
  sessionId,
  playQuality,
  audioElement,
  onAuthError,
  onFeedback,
}: UseAudioPlayerOptions): AudioPlayerController {
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [currentListId, setCurrentListId] = useState<string | null>(null);
  const [quality, setQuality] = useState<string | null>(null);
  const [queue, setQueue] = useState<Song[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [volume, setVolumeState] = useState<number>(readSavedVolume);
  const [muted, setMuted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Detached in-memory HTMLAudioElement (never mounted in DOM so temporary URLs never leak to DOM).
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasActiveSrcRef = useRef<boolean>(false);
  const playGenRef = useRef<number>(0);
  const listIdRef = useRef<string | null>(null);
  const queueRef = useRef<Song[]>([]);
  const indexRef = useRef<number>(-1);
  const statusRef = useRef<PlaybackStatus>('idle');
  const currentSongRef = useRef<Song | null>(null);
  const currentTimeRef = useRef<number>(0);
  const playQualityRef = useRef<Quality>(playQuality);
  const prevPlayQualityRef = useRef<Quality>(playQuality);
  const pendingSeekRef = useRef<{ gen: number; offset: number } | null>(null);
  const volumeRef = useRef<number>(volume);
  const mutedRef = useRef<boolean>(muted);
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : DEFAULT_VOLUME);

  const onAuthErrorRef = useRef(onAuthError);
  const onFeedbackRef = useRef(onFeedback);
  const sessionIdRef = useRef(sessionId);

  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  }, [onAuthError]);

  useEffect(() => {
    onFeedbackRef.current = onFeedback;
  }, [onFeedback]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    currentSongRef.current = currentSong;
  }, [currentSong]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    playQualityRef.current = playQuality;
  }, [playQuality]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const getOrCreateAudio = useCallback((): HTMLAudioElement | null => {
    if (audioElement) {
      audioRef.current = audioElement;
      return audioElement;
    }
    if (!audioRef.current && typeof Audio !== 'undefined') {
      const el = new Audio();
      el.preload = 'auto';
      el.volume = mutedRef.current ? 0 : volumeRef.current;
      el.muted = mutedRef.current;
      audioRef.current = el;
    }
    return audioRef.current;
  }, [audioElement]);

  const clearAudioElement = useCallback((audio: HTMLAudioElement | null) => {
    const hadSource = hasActiveSrcRef.current || Boolean(audio?.hasAttribute('src'));
    hasActiveSrcRef.current = false;
    pendingSeekRef.current = null;
    if (!audio || !hadSource) {
      return;
    }
    try {
      audio.pause();
    } catch {
      // Ignore pause errors in synthetic environments.
    }
    audio.removeAttribute('src');
    try {
      audio.load();
    } catch {
      // Ignore load errors in jsdom.
    }
  }, []);

  const stopAndClear = useCallback(() => {
    playGenRef.current += 1;
    clearAudioElement(audioRef.current);
    listIdRef.current = null;
    queueRef.current = [];
    indexRef.current = -1;
    statusRef.current = 'idle';
    currentSongRef.current = null;
    currentTimeRef.current = 0;
    setStatus('idle');
    setCurrentSong(null);
    setCurrentListId(null);
    setQuality(null);
    setQueue([]);
    setCurrentIndex(-1);
    setCurrentTime(0);
    setDuration(0);
    setErrorMessage(null);
  }, [clearAudioElement]);

  const applyPendingSeek = useCallback((audio: HTMLAudioElement) => {
    const pending = pendingSeekRef.current;
    if (!pending || pending.gen !== playGenRef.current) {
      return;
    }
    const target = pending.offset;
    if (!Number.isFinite(target) || target <= 0) {
      pendingSeekRef.current = null;
      return;
    }
    const maxDur =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
    const clamped = maxDur !== null ? Math.min(target, Math.max(0, maxDur - 0.5)) : target;
    try {
      audio.currentTime = clamped;
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
    } catch {
      // Ignore early seek before media metadata is ready; loadedmetadata will retry.
    }
    if (maxDur !== null) {
      pendingSeekRef.current = null;
    }
  }, []);

  const resolveAndPlayIndex = useCallback(
    async (targetIndex: number, options: ResolveTrackOptions = {}) => {
      const sid = sessionIdRef.current;
      const activeQueue = options.explicitQueue ?? queueRef.current;
      const activeListId = options.explicitListId ?? listIdRef.current;
      const requestedQuality = options.preferredQuality ?? playQualityRef.current;
      const seekOffset =
        typeof options.seekOffset === 'number' &&
        Number.isFinite(options.seekOffset) &&
        options.seekOffset > 0
          ? options.seekOffset
          : 0;
      const autoPlay = options.autoPlay ?? true;

      if (!sid || !activeListId || targetIndex < 0 || targetIndex >= activeQueue.length) {
        return;
      }

      const song = activeQueue[targetIndex];
      if (!song || !isSelectableSong(song)) {
        return;
      }

      const audio = getOrCreateAudio();
      playGenRef.current += 1;
      const gen = playGenRef.current;

      listIdRef.current = activeListId;
      queueRef.current = activeQueue;
      indexRef.current = targetIndex;
      currentSongRef.current = song;

      setQueue(activeQueue);
      setCurrentIndex(targetIndex);
      setCurrentSong(song);
      setCurrentListId(activeListId);
      setErrorMessage(null);

      if (seekOffset > 0) {
        currentTimeRef.current = seekOffset;
        setCurrentTime(seekOffset);
      } else {
        setQuality(null);
        currentTimeRef.current = 0;
        setCurrentTime(0);
        setDuration(0);
      }

      // Browser preview mode must never pretend to play real audio.
      if (api.mode === 'preview') {
        clearAudioElement(audio);
        const previewMsg = '浏览器预览模式暂不支持真实音频播放，请在拾音客户端试听';
        statusRef.current = 'error';
        setStatus('error');
        setErrorMessage(previewMsg);
        onFeedbackRef.current?.({
          message: '当前为浏览器界面预览模式，不冒充真实播放；请在拾音客户端试听音乐。',
          tone: 'info',
        });
        return;
      }

      clearAudioElement(audio);
      statusRef.current = 'loading';
      setStatus('loading');

      try {
        const resolveParams =
          api.mode === 'tauri'
            ? {
                sessionId: sid,
                listId: activeListId,
                mid: song.mid,
              }
            : {
                sessionId: sid,
                listId: activeListId,
                mid: song.mid,
                quality: requestedQuality,
              };
        const resolved = await api.playResolve(resolveParams);

        if (gen !== playGenRef.current || sessionIdRef.current !== sid) {
          return;
        }

        if (!resolved || !isSafePlayableUrl(resolved.url)) {
          const msg = `《${song.title}》暂无可用播放源`;
          statusRef.current = 'error';
          setStatus('error');
          setQuality(null);
          setErrorMessage(msg);
          onFeedbackRef.current?.({ message: msg, tone: 'error' });
          return;
        }

        if (!audio) {
          const msg = '当前运行环境不支持音频播放组件';
          statusRef.current = 'error';
          setStatus('error');
          setErrorMessage(msg);
          onFeedbackRef.current?.({ message: msg, tone: 'error' });
          return;
        }

        // Keep temporary playback URL strictly in memory on the detached HTMLAudioElement.
        audio.volume = mutedRef.current ? 0 : volumeRef.current;
        audio.muted = mutedRef.current;
        hasActiveSrcRef.current = true;
        if (seekOffset > 0) {
          pendingSeekRef.current = { gen, offset: seekOffset };
        }
        audio.src = resolved.url.trim();
        setQuality(resolved.quality?.trim() || null);

        if (seekOffset > 0) {
          applyPendingSeek(audio);
        }

        if (!autoPlay) {
          statusRef.current = 'paused';
          setStatus('paused');
          setErrorMessage(null);
          return;
        }

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          await playPromise;
        }

        if (gen !== playGenRef.current || sessionIdRef.current !== sid) {
          clearAudioElement(audio);
          return;
        }

        if (seekOffset > 0) {
          applyPendingSeek(audio);
        }

        statusRef.current = 'playing';
        setStatus('playing');
        setErrorMessage(null);
      } catch (rawError) {
        if (gen !== playGenRef.current || sessionIdRef.current !== sid) {
          return;
        }

        // Handle browser/WebView autoplay policy cleanly without dropping source.
        if (
          rawError &&
          typeof rawError === 'object' &&
          'name' in rawError &&
          (rawError as { name?: unknown }).name === 'NotAllowedError'
        ) {
          statusRef.current = 'paused';
          setStatus('paused');
          const msg = '播放被系统策略暂停，请再次点击播放按钮';
          setErrorMessage(msg);
          onFeedbackRef.current?.({ message: msg, tone: 'info' });
          return;
        }

        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          stopAndClear();
          onAuthErrorRef.current(err);
          return;
        }

        clearAudioElement(audio);
        const msg = formatPlaybackResolveError(song, err);
        statusRef.current = 'error';
        setStatus('error');
        setQuality(null);
        setErrorMessage(msg);
        onFeedbackRef.current?.({ message: msg, tone: 'error' });
      }
    },
    [api, applyPendingSeek, clearAudioElement, getOrCreateAudio, stopAndClear]
  );

  // Immediately re-resolve current track when independent playback quality changes, preserving position & play state.
  useEffect(() => {
    if (prevPlayQualityRef.current === playQuality) {
      return;
    }
    prevPlayQualityRef.current = playQuality;

    if (
      api.mode === 'preview' ||
      api.mode === 'tauri' ||
      !sessionIdRef.current ||
      !currentSongRef.current ||
      !listIdRef.current ||
      indexRef.current < 0
    ) {
      return;
    }

    const activeStatus = statusRef.current;
    if (
      activeStatus !== 'playing' &&
      activeStatus !== 'paused' &&
      activeStatus !== 'loading'
    ) {
      return;
    }

    const audio = audioRef.current;
    const preservedTime =
      audio && Number.isFinite(audio.currentTime) && audio.currentTime > 0
        ? audio.currentTime
        : currentTimeRef.current;

    void resolveAndPlayIndex(indexRef.current, {
      preferredQuality: playQuality,
      seekOffset: preservedTime,
      autoPlay: activeStatus !== 'paused',
    });
  }, [api.mode, playQuality, resolveAndPlayIndex]);

  // Bind real HTMLAudioElement lifecycle events once.
  useEffect(() => {
    const audio = getOrCreateAudio();
    if (!audio) {
      return;
    }

    audio.volume = mutedRef.current ? 0 : volumeRef.current;
    audio.muted = mutedRef.current;

    const handleLoadedMetadata = () => {
      if (!hasActiveSrcRef.current) {
        return;
      }
      if (Number.isFinite(audio.duration) && audio.duration >= 0) {
        setDuration(audio.duration);
      }
      applyPendingSeek(audio);
    };

    const handleTimeUpdate = () => {
      if (!hasActiveSrcRef.current) {
        return;
      }
      if (Number.isFinite(audio.currentTime) && audio.currentTime >= 0) {
        currentTimeRef.current = audio.currentTime;
        setCurrentTime(audio.currentTime);
      }
    };

    const handlePlaying = () => {
      if (!hasActiveSrcRef.current) {
        return;
      }
      statusRef.current = 'playing';
      setStatus('playing');
      setErrorMessage(null);
    };

    const handlePause = () => {
      if (!hasActiveSrcRef.current || audio.ended) {
        return;
      }
      if (statusRef.current === 'playing') {
        statusRef.current = 'paused';
        setStatus('paused');
      }
    };

    const handleEnded = () => {
      if (!hasActiveSrcRef.current) {
        return;
      }
      const nextIdx = indexRef.current + 1;
      if (nextIdx < queueRef.current.length && listIdRef.current) {
        void resolveAndPlayIndex(nextIdx);
      } else {
        statusRef.current = 'paused';
        setStatus('paused');
        if (Number.isFinite(audio.duration) && audio.duration >= 0) {
          currentTimeRef.current = audio.duration;
          setCurrentTime(audio.duration);
        }
      }
    };

    const handleError = () => {
      // Ignore synthetic empty-src errors fired during clearAudioElement.
      if (!hasActiveSrcRef.current) {
        return;
      }
      const activeSong = currentSongRef.current;
      clearAudioElement(audio);
      const msg = activeSong
        ? `《${activeSong.title}》暂无可用播放源或音频加载失败`
        : '音频加载失败，暂无可用播放源';
      statusRef.current = 'error';
      setStatus('error');
      setErrorMessage(msg);
      onFeedbackRef.current?.({ message: msg, tone: 'error' });
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('durationchange', handleLoadedMetadata);
    audio.addEventListener('canplay', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('durationchange', handleLoadedMetadata);
      audio.removeEventListener('canplay', handleLoadedMetadata);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      clearAudioElement(audio);
    };
  }, [applyPendingSeek, clearAudioElement, getOrCreateAudio, resolveAndPlayIndex]);

  // Stop playback and wipe temporary URL & queue immediately on account switch or sign out.
  useEffect(() => {
    stopAndClear();
  }, [sessionId, stopAndClear]);

  // Sync volume & mute to audio element cleanly.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.volume = muted ? 0 : volume;
    audio.muted = muted;
  }, [volume, muted]);

  const togglePlayPause = useCallback(async () => {
    const audio = getOrCreateAudio();
    const activeSong = currentSongRef.current;
    if (!activeSong) {
      return;
    }

    if (api.mode === 'preview') {
      onFeedbackRef.current?.({
        message: '当前为浏览器界面预览模式，不冒充真实播放；请在拾音客户端试听音乐。',
        tone: 'info',
      });
      return;
    }

    if (statusRef.current === 'loading') {
      return;
    }

    if (statusRef.current === 'playing') {
      if (audio) {
        audio.pause();
      }
      statusRef.current = 'paused';
      setStatus('paused');
      return;
    }

    if (statusRef.current === 'paused' && audio && hasActiveSrcRef.current) {
      try {
        if (audio.ended) {
          audio.currentTime = 0;
          currentTimeRef.current = 0;
          setCurrentTime(0);
        }
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          await playPromise;
        }
        statusRef.current = 'playing';
        setStatus('playing');
        setErrorMessage(null);
        return;
      } catch {
        // Temporary signed URL may have expired while paused -> transparently re-resolve.
      }
    }

    if (indexRef.current >= 0) {
      await resolveAndPlayIndex(indexRef.current, {
        seekOffset: currentTimeRef.current,
        autoPlay: true,
      });
    }
  }, [api.mode, getOrCreateAudio, resolveAndPlayIndex]);

  const playFromList = useCallback(
    async (song: Song, listId: string, listSongs: readonly Song[]) => {
      if (!isSelectableSong(song) || !listId) {
        return;
      }

      // Clicking the currently loaded song from the same list toggles play/pause smoothly.
      if (
        api.mode !== 'preview' &&
        currentSongRef.current?.mid === song.mid &&
        listIdRef.current === listId &&
        (statusRef.current === 'playing' || statusRef.current === 'paused')
      ) {
        await togglePlayPause();
        return;
      }

      const playableQueue = listSongs.filter(isSelectableSong);
      const targetIndex = playableQueue.findIndex((item) => item.mid === song.mid);
      const effectiveQueue = targetIndex >= 0 ? playableQueue : [song];
      const effectiveIndex = targetIndex >= 0 ? targetIndex : 0;

      await resolveAndPlayIndex(effectiveIndex, {
        explicitQueue: effectiveQueue,
        explicitListId: listId,
      });
    },
    [api.mode, resolveAndPlayIndex, togglePlayPause]
  );

  const playPrev = useCallback(async () => {
    if (indexRef.current > 0) {
      await resolveAndPlayIndex(indexRef.current - 1);
    }
  }, [resolveAndPlayIndex]);

  const playNext = useCallback(async () => {
    if (indexRef.current >= 0 && indexRef.current + 1 < queueRef.current.length) {
      await resolveAndPlayIndex(indexRef.current + 1);
    }
  }, [resolveAndPlayIndex]);

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || !hasActiveSrcRef.current) {
        return;
      }
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
      const clamped = Math.max(0, Math.min(maxDur > 0 ? maxDur : seconds, seconds));
      if (!Number.isFinite(clamped)) {
        return;
      }
      pendingSeekRef.current = null;
      audio.currentTime = clamped;
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
    },
    [duration]
  );

  const setVolume = useCallback((nextVolume: number) => {
    const clamped = clampVolume(nextVolume);
    setVolumeState(clamped);
    saveVolumePreference(clamped);
    if (clamped > 0) {
      lastNonZeroVolumeRef.current = clamped;
      setMuted(false);
    } else {
      setMuted(true);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      if (prev) {
        if (volumeRef.current <= 0) {
          const restored = clampVolume(lastNonZeroVolumeRef.current || DEFAULT_VOLUME);
          setVolumeState(restored);
          saveVolumePreference(restored);
        }
        return false;
      }
      return true;
    });
  }, []);

  const canPrev = currentIndex > 0;
  const canNext = currentIndex >= 0 && currentIndex + 1 < queue.length;

  return {
    status,
    currentSong,
    currentListId,
    quality,
    preferredQuality: playQuality,
    queue,
    currentIndex,
    currentTime,
    duration,
    volume,
    muted,
    errorMessage,
    canPrev,
    canNext,
    playFromList,
    togglePlayPause,
    playPrev,
    playNext,
    seekTo,
    setVolume,
    toggleMute,
    stopAndClear,
  };
}
