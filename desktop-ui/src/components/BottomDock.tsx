import { CSSProperties, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ChevronUp,
  Disc3,
  Download,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Destination, Quality, Song } from '../api/contract';
import { AudioPlayerController } from '../state/player';
import {
  QUALITY_OPTIONS,
  formatArtists,
  formatDuration,
  formatPlaybackQuality,
  formatQualityBadge,
  formatQualityName,
  getSongCoverIdentity,
} from '../utils/format';
import { AlbumCover } from './AlbumCover';

export interface BottomDockProps {
  selectedSongs: Song[];
  selectedCount: number;
  hasActiveSongList: boolean;
  isPreviewMode?: boolean;
  supportsPlayQuality?: boolean;
  supportsLyrics?: boolean;
  quality: Quality;
  playQuality: Quality;
  destination: Destination | null;
  downloadingCount: number;
  queuedCount: number;
  downloading: boolean;
  selectingAll: boolean;
  player: AudioPlayerController;
  onQualityChange: (q: Quality) => void;
  onPlayQualityChange: (q: Quality) => void;
  onOpenLyrics: () => void;
  onChooseDestination: () => void;
  onClearSelection: () => void;
  onDownloadSelected: () => void;
  onOpenDownloads: () => void;
}

export function BottomDock({
  selectedSongs,
  selectedCount,
  hasActiveSongList,
  isPreviewMode = false,
  supportsPlayQuality = false,
  supportsLyrics = false,
  quality,
  playQuality,
  destination,
  downloadingCount,
  queuedCount,
  downloading,
  selectingAll,
  player,
  onQualityChange,
  onPlayQualityChange,
  onOpenLyrics,
  onChooseDestination,
  onClearSelection,
  onDownloadSelected,
  onOpenDownloads,
}: BottomDockProps) {
  const [qualityOpen, setQualityOpen] = useState(false);
  const [playQualityOpen, setPlayQualityOpen] = useState(false);
  const qualityWrapRef = useRef<HTMLDivElement | null>(null);
  const playQualityWrapRef = useRef<HTMLDivElement | null>(null);

  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const isPointerSeekingRef = useRef(false);

  useEffect(() => {
    if (!qualityOpen && !playQualityOpen) {
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (
        qualityOpen &&
        qualityWrapRef.current &&
        !qualityWrapRef.current.contains(e.target as Node)
      ) {
        setQualityOpen(false);
      }
      if (
        playQualityOpen &&
        playQualityWrapRef.current &&
        !playQualityWrapRef.current.contains(e.target as Node)
      ) {
        setPlayQualityOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [qualityOpen, playQualityOpen]);

  // Reset seek draft if current song changes or playback resets.
  useEffect(() => {
    isPointerSeekingRef.current = false;
    setSeekDraft(null);
  }, [player.currentSong?.mid, player.status === 'idle']);

  const previewCovers = selectedSongs.slice(0, 3);

  const isPlaying = player.status === 'playing';
  const isLoading = player.status === 'loading';
  const hasTrack = Boolean(player.currentSong);
  const canSeek =
    hasTrack &&
    player.duration > 0 &&
    (player.status === 'playing' || player.status === 'paused');

  const displayTime = seekDraft !== null ? seekDraft : player.currentTime;
  const maxDuration = player.duration > 0 ? player.duration : 0;
  const seekPct =
    maxDuration > 0
      ? Math.max(0, Math.min(100, (displayTime / maxDuration) * 100))
      : 0;

  const effectiveVolume = player.muted ? 0 : player.volume;
  const volumePct = Math.round(Math.max(0, Math.min(1, effectiveVolume)) * 100);
  const playbackQualityLabel = formatPlaybackQuality(player.quality);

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
    <footer className="bottom-dock" aria-label="下载与播放控制栏">
      {/* Tier 1: Dedicated Download Action Bar (never obscured by player) */}
      <div
        className="dock-download-bar"
        role="region"
        aria-label="选曲与下载操作栏"
        data-list-active={hasActiveSongList ? 'true' : 'false'}
      >
        <div className="dock-dl-left">
          {previewCovers.length > 0 && (
            <div className="dock-cover-stack" aria-hidden="true">
              {previewCovers.map((song) => (
                <AlbumCover
                  key={song.mid}
                  coverUrl={song.coverUrl}
                  coverKey={`dock:${getSongCoverIdentity(song)}`}
                  alt={song.title}
                  className="dock-mini-cover"
                  iconSize={13}
                />
              ))}
            </div>
          )}
          <div className="dock-selection-text">
            <span className="dock-selection-primary" data-testid="dock-selection-status">
              {selectedCount > 0
                ? `已选 ${selectedCount} 首曲目`
                : hasActiveSongList
                  ? '未选择曲目'
                  : '就绪'}
            </span>
            <span className="dock-selection-sub">
              {selectedCount > 0
                ? selectedSongs
                    .slice(0, 2)
                    .map((s) => s.title)
                    .join('、') + (selectedCount > 2 ? ` 等 ${selectedCount} 首` : '')
                : hasActiveSongList
                  ? '勾选曲目下载，点击歌曲名或播放键直接试听'
                  : '选择左侧曲库浏览、试听或勾选下载曲目'}
            </span>
          </div>
          {selectedCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClearSelection}
              aria-label="清空已选曲目"
            >
              <X size={13} />
              <span>清空</span>
            </button>
          )}
        </div>

        <div className="dock-dl-right">
          <div className="dock-chip-wrap" ref={qualityWrapRef}>
            <button
              type="button"
              className="dock-chip"
              aria-expanded={qualityOpen}
              onClick={() => setQualityOpen((prev) => !prev)}
              data-testid="dock-quality-btn"
            >
              <SlidersHorizontal size={13} />
              <span className="dock-chip-text">{formatQualityName(quality)}</span>
              <ChevronUp size={12} />
            </button>

            {qualityOpen && (
              <div className="dock-quality-popover" role="listbox" aria-label="首选下载音质">
                {QUALITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={opt.value === quality}
                    className={`dock-quality-option ${opt.value === quality ? 'active' : ''}`}
                    onClick={() => {
                      onQualityChange(opt.value);
                      setQualityOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {opt.shortLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className="dock-chip dock-dir-chip"
            onClick={onChooseDestination}
            title={destination ? `当前保存目录：${destination.displayPath}` : '选择下载保存目录'}
            data-testid="dock-destination-btn"
          >
            <FolderOpen size={13} />
            <span className="dock-chip-text">
              {destination ? destination.displayPath : '选择保存目录'}
            </span>
          </button>

          {(downloadingCount > 0 || queuedCount > 0) && (
            <button
              type="button"
              className="dock-chip"
              onClick={onOpenDownloads}
              style={{
                borderColor:
                  downloadingCount > 0
                    ? 'var(--accent-crimson-ring)'
                    : 'var(--border-strong)',
                color:
                  downloadingCount > 0
                    ? 'var(--accent-crimson)'
                    : 'var(--text-secondary)',
              }}
              data-testid="dock-transfer-pill"
            >
              <Activity size={13} />
              <span>
                {downloadingCount > 0 && queuedCount > 0
                  ? `下载中 ${downloadingCount} · 排队 ${queuedCount}`
                  : downloadingCount > 0
                    ? `下载中 ${downloadingCount}`
                    : `排队中 ${queuedCount}`}
              </span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary btn-sm dock-download-cta"
            disabled={selectedCount === 0 || downloading || selectingAll}
            onClick={onDownloadSelected}
            data-testid="dock-download-selected"
          >
            {downloading ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Download size={14} />
            )}
            <span>{selectedCount > 0 ? `下载已选 (${selectedCount})` : '下载已选'}</span>
          </button>
        </div>
      </div>

      {/* Tier 2: Persistent Audio Player Bar */}
      <div
        className="dock-player-bar"
        role="region"
        aria-label="音频播放器"
        data-testid="player-bar"
        data-player-status={player.status}
      >
        <div className="player-track-col">
          {player.currentSong ? (
            supportsLyrics ? (
              <button
                type="button"
                className="player-cover-btn"
                aria-label="打开沉浸歌词页"
                title="点击展开沉浸歌词页"
                onClick={onOpenLyrics}
                data-testid="player-cover-btn"
              >
                <AlbumCover
                  coverUrl={player.currentSong.coverUrl}
                  coverKey={`player:${getSongCoverIdentity(player.currentSong)}`}
                  alt={player.currentSong.albumTitle ?? player.currentSong.title}
                  className={`player-cover ${isPlaying ? 'playing' : ''}`}
                  iconSize={20}
                />
                <span className="player-cover-expand" aria-hidden="true">
                  <ChevronUp size={15} />
                </span>
              </button>
            ) : (
              <AlbumCover
                coverUrl={player.currentSong.coverUrl}
                coverKey={`player:${getSongCoverIdentity(player.currentSong)}`}
                alt={player.currentSong.albumTitle ?? player.currentSong.title}
                className={`player-cover ${isPlaying ? 'playing' : ''}`}
                iconSize={20}
              />
            )
          ) : (
            <div className="player-cover-idle" aria-hidden="true">
              <Disc3 size={20} />
            </div>
          )}

          <div className="player-track-meta">
            <div className="player-track-title-row">
              {player.currentSong && supportsLyrics ? (
                <button
                  type="button"
                  className="player-track-title player-track-title-btn"
                  data-testid="player-track-title"
                  title={`${player.currentSong.title} · 点击打开歌词`}
                  onClick={onOpenLyrics}
                >
                  {player.currentSong.title}
                </button>
              ) : (
                <span
                  className="player-track-title"
                  data-testid="player-track-title"
                  title={player.currentSong?.title ?? '未在播放'}
                >
                  {player.currentSong ? player.currentSong.title : '未在播放'}
                </span>
              )}

              {supportsPlayQuality ? (
                <div className="player-quality-wrap" ref={playQualityWrapRef}>
                  <button
                    type="button"
                    className={`player-quality-badge player-quality-trigger ${
                      playbackQualityLabel ? 'actual' : 'pref'
                    }`}
                    aria-expanded={playQualityOpen}
                    aria-label="选择试听音质"
                    title={
                      playbackQualityLabel
                        ? `实际播放音质：${playbackQualityLabel}（偏好：${formatQualityBadge(playQuality)}），点击切换试听音质`
                        : `当前试听音质偏好：${formatQualityName(playQuality)}，点击切换`
                    }
                    onClick={() => setPlayQualityOpen((prev) => !prev)}
                    data-testid="player-quality-btn"
                  >
                    <span data-testid={playbackQualityLabel ? 'player-quality-badge' : undefined}>
                      {playbackQualityLabel ?? formatQualityBadge(playQuality)}
                    </span>
                  </button>

                  {playQualityOpen && (
                    <div
                      className="dock-quality-popover player-quality-popover"
                      role="listbox"
                      aria-label="在线试听音质"
                    >
                      <div className="player-quality-popover-head">
                        <span>试听音质（独立于下载）</span>
                        {playbackQualityLabel && (
                          <span className="player-quality-actual-tag">
                            实际 {playbackQualityLabel}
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
                            setPlayQualityOpen(false);
                          }}
                        >
                          <span>{opt.label}</span>
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {opt.shortLabel}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                playbackQualityLabel && (
                  <span
                    className="player-quality-badge"
                    data-testid="player-quality-badge"
                    title={`当前播放音质：${playbackQualityLabel}`}
                  >
                    {playbackQualityLabel}
                  </span>
                )
              )}
            </div>

            {player.errorMessage ? (
              <div
                className="player-track-error"
                role="status"
                data-testid="player-error-text"
                title={player.errorMessage}
              >
                <AlertCircle size={12} style={{ flexShrink: 0 }} />
                <span className="player-track-error-msg">{player.errorMessage}</span>
              </div>
            ) : (
              <div
                className="player-track-artist"
                data-testid="player-track-artist"
                title={
                  player.currentSong
                    ? formatArtists(player.currentSong.artists)
                    : undefined
                }
              >
                {player.currentSong
                  ? isLoading
                    ? '正在解析播放源...'
                    : formatArtists(player.currentSong.artists)
                  : isPreviewMode
                    ? '界面预览模式 · 音频试听请使用拾音桌面端'
                    : '点击列表歌曲即可直接试听'}
              </div>
            )}
          </div>
        </div>

        <div className="player-transport-col">
          <div className="player-buttons-row">
            <button
              type="button"
              className="player-ctrl-btn"
              aria-label="上一首"
              title="上一首"
              disabled={!player.canPrev || isLoading}
              onClick={() => void player.playPrev()}
              data-testid="player-prev-btn"
            >
              <SkipBack size={16} fill="currentColor" />
            </button>

            <button
              type="button"
              className={`player-play-btn ${hasTrack ? 'ready' : ''}`}
              aria-label={
                isLoading
                  ? '正在加载播放源'
                  : isPlaying
                    ? '暂停播放'
                    : '开始播放'
              }
              title={
                isLoading
                  ? '正在加载播放源'
                  : isPlaying
                    ? '暂停'
                    : '播放'
              }
              disabled={!hasTrack || isLoading}
              onClick={() => void player.togglePlayPause()}
              data-testid="player-play-pause-btn"
            >
              {isLoading ? (
                <Loader2 size={17} className="spin" />
              ) : isPlaying ? (
                <Pause size={17} fill="currentColor" />
              ) : (
                <Play size={17} fill="currentColor" style={{ marginLeft: 1.5 }} />
              )}
            </button>

            <button
              type="button"
              className="player-ctrl-btn"
              aria-label="下一首"
              title="下一首"
              disabled={!player.canNext || isLoading}
              onClick={() => void player.playNext()}
              data-testid="player-next-btn"
            >
              <SkipForward size={16} fill="currentColor" />
            </button>
          </div>

          <div className="player-progress-row">
            <span className="player-time" data-testid="player-current-time">
              {formatDuration(displayTime)}
            </span>
            <input
              type="range"
              min={0}
              max={maxDuration > 0 ? maxDuration : 100}
              step={0.1}
              value={maxDuration > 0 ? Math.min(displayTime, maxDuration) : 0}
              disabled={!canSeek}
              aria-label="播放进度"
              aria-valuetext={`${formatDuration(displayTime)} / ${formatDuration(player.duration)}`}
              className="player-range player-seek-slider"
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
              data-testid="player-seek-slider"
            />
            <span className="player-time" data-testid="player-duration">
              {formatDuration(player.duration)}
            </span>
          </div>
        </div>

        <div className="player-volume-col">
          <button
            type="button"
            className="player-ctrl-btn"
            aria-label={effectiveVolume === 0 ? '取消静音' : '静音'}
            title={effectiveVolume === 0 ? '取消静音' : '静音'}
            onClick={player.toggleMute}
            data-testid="player-mute-btn"
          >
            {effectiveVolume === 0 ? (
              <VolumeX size={16} />
            ) : effectiveVolume < 0.5 ? (
              <Volume1 size={16} />
            ) : (
              <Volume2 size={16} />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            aria-label="音量"
            aria-valuetext={`${volumePct}%`}
            className="player-range player-volume-slider"
            style={{ '--range-pct': `${volumePct}%` } as CSSProperties}
            onChange={(e) => player.setVolume(Number(e.target.value))}
            data-testid="player-volume-slider"
          />

          <span className="player-volume-pct" aria-hidden="true">
            {volumePct}%
          </span>
        </div>
      </div>
    </footer>
  );
}
