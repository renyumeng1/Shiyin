import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Disc3,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ContractError,
  DesktopApi,
  LyricsResult,
  Quality,
  formatErrorMessage,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import { AudioPlayerController } from '../state/player';
import {
  QUALITY_OPTIONS,
  formatArtists,
  formatDuration,
  formatPlaybackQuality,
  formatQualityBadge,
  getSongCoverIdentity,
} from '../utils/format';
import { findActiveLyricIndex, parseLyrics } from '../utils/lrc';
import { AlbumCover } from './AlbumCover';

export interface LyricsOverlayProps {
  open: boolean;
  api: DesktopApi;
  sessionId: string | null;
  player: AudioPlayerController;
  playQuality: Quality;
  onPlayQualityChange: (quality: Quality) => void;
  onAuthError: (err: ContractError) => void;
  onClose: () => void;
}

export function LyricsOverlay({
  open,
  api,
  sessionId,
  player,
  playQuality,
  onPlayQualityChange,
  onAuthError,
  onClose,
}: LyricsOverlayProps) {
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ContractError | null>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [bgCoverFailed, setBgCoverFailed] = useState(false);

  const cacheRef = useRef<Map<string, LyricsResult>>(new Map());
  const fetchGenRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrollingUntilRef = useRef<number>(0);
  const isPointerSeekingRef = useRef(false);
  const qualityWrapRef = useRef<HTMLDivElement | null>(null);

  const onAuthErrorRef = useRef(onAuthError);
  onAuthErrorRef.current = onAuthError;

  const song = player.currentSong;
  const listId = player.currentListId;

  // Clear cached lyrics on session switch / logout.
  useEffect(() => {
    cacheRef.current.clear();
  }, [sessionId]);

  // Close quality popover on outside click.
  useEffect(() => {
    if (!qualityOpen) {
      return;
    }
    const onOutside = (e: MouseEvent) => {
      if (
        qualityWrapRef.current &&
        !qualityWrapRef.current.contains(e.target as Node)
      ) {
        setQualityOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [qualityOpen]);

  // Escape key closes overlay cleanly.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Reset seek draft & ambient cover fallback on song change.
  useEffect(() => {
    isPointerSeekingRef.current = false;
    setSeekDraft(null);
    setBgCoverFailed(false);
  }, [song?.mid, song?.coverUrl, open]);

  // Fetch lyrics for the active song when overlay is open.
  useEffect(() => {
    if (!open || !song || !sessionId) {
      return;
    }

    if (!api.lyricsGet || !listId) {
      setLyricsData({ lyric: '', translation: '' });
      setLoading(false);
      setError(null);
      return;
    }

    const cacheKey = `${sessionId}::${song.mid}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached && reloadNonce === 0) {
      setLyricsData(cached);
      setLoading(false);
      setError(null);
      return;
    }

    fetchGenRef.current += 1;
    const gen = fetchGenRef.current;
    setLoading(true);
    setError(null);

    void api
      .lyricsGet({ sessionId, listId, mid: song.mid })
      .then((res) => {
        if (fetchGenRef.current !== gen) {
          return;
        }
        const safe: LyricsResult = {
          lyric: typeof res?.lyric === 'string' ? res.lyric : '',
          translation: typeof res?.translation === 'string' ? res.translation : '',
        };
        cacheRef.current.set(cacheKey, safe);
        setLyricsData(safe);
        setLoading(false);
        setError(null);
      })
      .catch((rawError) => {
        if (fetchGenRef.current !== gen) {
          return;
        }
        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          onAuthErrorRef.current(err);
        }
        setLoading(false);
        setError(err);
      });
  }, [open, api, sessionId, listId, song, reloadNonce]);

  const parsed = useMemo(
    () => parseLyrics(lyricsData?.lyric ?? '', lyricsData?.translation ?? ''),
    [lyricsData]
  );

  const displayTime = seekDraft !== null ? seekDraft : player.currentTime;
  const activeIndex = useMemo(
    () => (parsed.synced ? findActiveLyricIndex(parsed.lines, displayTime) : -1),
    [parsed.lines, parsed.synced, displayTime]
  );

  // Apple Music style upper-third focal positioning: keep the active line ~28% from top
  // unless user is manually scrolling through the lyrics.
  useEffect(() => {
    if (!open || activeIndex < 0) {
      return;
    }
    if (Date.now() < userScrollingUntilRef.current) {
      return;
    }
    const container = scrollContainerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) {
      return;
    }
    if (typeof container.scrollTo === 'function') {
      const targetTop =
        activeEl.offsetTop -
        container.clientHeight * 0.26 +
        activeEl.clientHeight * 0.25;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }
  }, [open, activeIndex, song?.mid]);

  const pauseAutoScroll = useCallback(() => {
    userScrollingUntilRef.current = Date.now() + 3500;
  }, []);

  if (!open || !song) {
    return null;
  }

  const isPlaying = player.status === 'playing';
  const isLoadingAudio = player.status === 'loading';
  const canSeek =
    player.duration > 0 &&
    (player.status === 'playing' || player.status === 'paused');
  const maxDuration = player.duration > 0 ? player.duration : 0;
  const seekPct =
    maxDuration > 0
      ? Math.max(0, Math.min(100, (displayTime / maxDuration) * 100))
      : 0;

  const effectiveVolume = player.muted ? 0 : player.volume;
  const volumePct = Math.round(Math.max(0, Math.min(1, effectiveVolume)) * 100);
  const actualQualityBadge = formatPlaybackQuality(player.quality);
  const preferredBadge = formatQualityBadge(playQuality);
  const qualityPillText = actualQualityBadge
    ? actualQualityBadge
    : `试听 ${preferredBadge}`;

  const commitSeekDraft = () => {
    if (!isPointerSeekingRef.current) {
      return;
    }
    isPointerSeekingRef.current = false;
    if (seekDraft !== null) {
      player.seekTo(seekDraft);
      setSeekDraft(null);
    }
  };

  return (
    <div
      className="lyrics-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`沉浸歌词：${song.title}`}
      data-testid="lyrics-overlay"
      data-no-drag="true"
    >
      {/* Dynamic blurred cover ambient background */}
      <div className="lyrics-bg-layer" aria-hidden="true">
        {song.coverUrl && !bgCoverFailed ? (
          <>
            <img
              src={song.coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              className={`lyrics-bg-orb orb-a ${isPlaying ? 'playing' : ''}`}
              onError={() => setBgCoverFailed(true)}
            />
            <img
              src={song.coverUrl}
              alt=""
              referrerPolicy="no-referrer"
              className={`lyrics-bg-orb orb-b ${isPlaying ? 'playing' : ''}`}
              onError={() => setBgCoverFailed(true)}
            />
          </>
        ) : (
          <div className="lyrics-bg-fallback" />
        )}
        <div className="lyrics-bg-scrim" />
      </div>

      <div className="lyrics-shell">
        {/* Compact Apple Music Top Header: Left-aligned Cover + Song Info + Right Actions */}
        <header className="lyrics-top-bar">
          <div className="lyrics-song-bar">
            <button
              type="button"
              className="lyrics-icon-btn"
              aria-label="返回"
              title="返回列表"
              onClick={onClose}
              data-testid="lyrics-back-btn"
            >
              <ChevronDown size={21} />
            </button>

            <div className={`lyrics-mini-cover-frame ${isPlaying ? 'playing' : ''}`}>
              <AlbumCover
                coverUrl={song.coverUrl}
                coverKey={`lyrics:${getSongCoverIdentity(song)}`}
                alt={song.albumTitle ?? song.title}
                className="lyrics-cover-img"
                iconSize={22}
              />
            </div>

            <div className="lyrics-header-meta">
              <div className="lyrics-header-title" title={song.title}>
                {song.title}
              </div>
              <div className="lyrics-header-sub">
                {formatArtists(song.artists)}
                {song.albumTitle ? ` · ${song.albumTitle}` : ''}
              </div>
            </div>
          </div>

          <div className="lyrics-quality-wrap" ref={qualityWrapRef}>
            <button
              type="button"
              className="lyrics-quality-btn"
              aria-expanded={qualityOpen}
              aria-label="切换试听音质"
              onClick={() => setQualityOpen((prev) => !prev)}
              data-testid="lyrics-quality-btn"
              title={
                actualQualityBadge
                  ? `实际播放音质：${actualQualityBadge}（偏好：${preferredBadge}）`
                  : `试听偏好音质：${preferredBadge}`
              }
            >
              <SlidersHorizontal size={12} />
              <span>{qualityPillText}</span>
              <ChevronUp size={12} />
            </button>

            {qualityOpen && (
              <div
                className="lyrics-quality-popover"
                role="listbox"
                aria-label="在线试听音质"
              >
                <div className="lyrics-quality-popover-head">
                  <span>在线试听音质</span>
                  {actualQualityBadge && (
                    <span className="lyrics-quality-actual">
                      实际 {actualQualityBadge}
                    </span>
                  )}
                </div>
                {QUALITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={opt.value === playQuality}
                    className={`dock-quality-option ${
                      opt.value === playQuality ? 'active' : ''
                    }`}
                    onClick={() => {
                      onPlayQualityChange(opt.value);
                      setQualityOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.52)' }}>
                      {opt.shortLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>

        {player.errorMessage && (
          <div className="lyrics-inline-error" role="status">
            <AlertCircle size={13} />
            <span>{player.errorMessage}</span>
          </div>
        )}

        {/* Flowing Left-Aligned Lyrics Stage (Apple Music style across all screen sizes) */}
        <div
          className="lyrics-scroll-pane"
          ref={scrollContainerRef}
          onWheel={pauseAutoScroll}
          onTouchStart={pauseAutoScroll}
          data-testid="lyrics-scroll-pane"
        >
          {loading ? (
            <div className="lyrics-empty-state" role="status">
              <Loader2 size={24} className="spin" />
              <span className="lyrics-empty-title">正在加载歌词...</span>
            </div>
          ) : error ? (
            <div className="lyrics-empty-state" role="alert">
              <AlertCircle size={24} />
              <span className="lyrics-empty-title">{formatErrorMessage(error)}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RefreshCw size={13} />
                <span>重新加载</span>
              </button>
            </div>
          ) : parsed.lines.length === 0 ? (
            <div className="lyrics-empty-state" data-testid="lyrics-empty-state">
              <Music2 size={28} />
              <span className="lyrics-empty-title">暂无歌词</span>
              <span className="lyrics-empty-sub">
                {api.lyricsGet ? '纯音乐或暂未收录歌词，请静心聆听' : '当前桌面端暂未接入在线歌词接口'}
              </span>
            </div>
          ) : (
            <div className="lyrics-lines-list" data-testid="lyrics-lines-list">
              {parsed.lines.map((line, idx) => {
                const isActive = idx === activeIndex;
                const isPast = activeIndex >= 0 && idx < activeIndex;
                const canJump = line.timeSec !== null;
                return (
                  <button
                    key={`${line.timeSec ?? 'p'}-${idx}`}
                    ref={isActive ? activeLineRef : undefined}
                    type="button"
                    className={`lyric-line-btn ${isActive ? 'active' : ''} ${
                      isPast ? 'past' : ''
                    } ${canJump ? 'clickable' : 'plain'}`}
                    disabled={!canJump}
                    data-active={isActive ? 'true' : 'false'}
                    data-time-sec={line.timeSec !== null ? String(line.timeSec) : undefined}
                    onClick={() => {
                      if (line.timeSec !== null) {
                        userScrollingUntilRef.current = 0;
                        player.seekTo(line.timeSec);
                      }
                    }}
                  >
                    <span className="lyric-line-main">{line.text}</span>
                    {line.translation && (
                      <span className="lyric-line-trans">{line.translation}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sleek Minimal Bottom Controls Footer */}
        <footer className="lyrics-footer">
          <div className="lyrics-progress-row">
            <span className="lyrics-time">{formatDuration(displayTime)}</span>
            <input
              type="range"
              min={0}
              max={maxDuration > 0 ? maxDuration : 100}
              step={0.1}
              value={maxDuration > 0 ? Math.min(displayTime, maxDuration) : 0}
              disabled={!canSeek}
              aria-label="歌词页播放进度"
              className="player-range lyrics-seek-slider"
              style={{ '--range-pct': `${seekPct}%` } as CSSProperties}
              onPointerDown={() => {
                if (canSeek) {
                  isPointerSeekingRef.current = true;
                }
              }}
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                if (isPointerSeekingRef.current) {
                  setSeekDraft(nextSec);
                } else {
                  player.seekTo(nextSec);
                }
              }}
              onPointerUp={commitSeekDraft}
              onBlur={commitSeekDraft}
              data-testid="lyrics-seek-slider"
            />
            <span className="lyrics-time">{formatDuration(player.duration)}</span>
          </div>

          <div className="lyrics-controls-row">
            <div className="lyrics-controls-left">
              <Disc3 size={15} className={isPlaying ? 'spin' : ''} style={{ opacity: 0.68 }} />
              {actualQualityBadge && (
                <span className="lyrics-footer-quality">{actualQualityBadge}</span>
              )}
            </div>

            <div className="lyrics-transport-buttons">
              <button
                type="button"
                className="lyrics-ctrl-btn"
                aria-label="上一首"
                disabled={!player.canPrev || isLoadingAudio}
                onClick={() => void player.playPrev()}
                data-testid="lyrics-prev-btn"
              >
                <SkipBack size={22} fill="currentColor" />
              </button>

              <button
                type="button"
                className="lyrics-play-btn"
                aria-label={
                  isLoadingAudio ? '正在加载播放源' : isPlaying ? '暂停播放' : '开始播放'
                }
                disabled={isLoadingAudio}
                onClick={() => void player.togglePlayPause()}
                data-testid="lyrics-play-pause-btn"
              >
                {isLoadingAudio ? (
                  <Loader2 size={24} className="spin" />
                ) : isPlaying ? (
                  <Pause size={24} fill="currentColor" />
                ) : (
                  <Play size={24} fill="currentColor" style={{ marginLeft: 2 }} />
                )}
              </button>

              <button
                type="button"
                className="lyrics-ctrl-btn"
                aria-label="下一首"
                disabled={!player.canNext || isLoadingAudio}
                onClick={() => void player.playNext()}
                data-testid="lyrics-next-btn"
              >
                <SkipForward size={22} fill="currentColor" />
              </button>
            </div>

            <div className="lyrics-volume-box">
              <button
                type="button"
                className="lyrics-ctrl-btn"
                aria-label={effectiveVolume === 0 ? '取消静音' : '静音'}
                onClick={player.toggleMute}
              >
                {effectiveVolume === 0 ? (
                  <VolumeX size={18} />
                ) : effectiveVolume < 0.5 ? (
                  <Volume1 size={18} />
                ) : (
                  <Volume2 size={18} />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={effectiveVolume}
                aria-label="歌词页音量"
                className="player-range lyrics-volume-slider"
                style={{ '--range-pct': `${volumePct}%` } as CSSProperties}
                onChange={(e) => player.setVolume(Number(e.target.value))}
              />
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
