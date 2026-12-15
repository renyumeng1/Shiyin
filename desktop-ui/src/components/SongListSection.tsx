import { ReactNode, useEffect, useRef } from 'react';
import {
  AlertCircle,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import {
  ContractError,
  Song,
  formatErrorMessage,
  isAuthError,
} from '../api/contract';
import { PaginatedSongsState, isSelectableSong } from '../state/paginatedSongs';
import { PlaybackStatus } from '../state/player';
import {
  QUALITY_MAP,
  formatArtists,
  formatQualityBadge,
  getHighestQuality,
  getSongCoverIdentity,
} from '../utils/format';
import { AlbumCover } from './AlbumCover';

export interface SongListSectionProps {
  title: string;
  subtitle?: string;
  heroVariant?: 'favorites' | 'daily' | 'collection';
  compactHeader?: boolean;
  heroCoverUrl?: string | null;
  heroCoverKey?: string;
  heroExtra?: ReactNode;
  backLabel?: string;
  onBack?: () => void;
  state: PaginatedSongsState;
  currentPageSongs: Song[];
  selectableCount: number;
  unselectableCount: number;
  orderedSelectedMids: string[];
  isAllLoadedAndSelected: boolean;
  downloading: boolean;
  emptyTitle: string;
  emptyDesc: string;
  onToggleMid: (mid: string, shiftKey: boolean) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onGoToPage: (pageIndex: number) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onDownloadSelected: () => void;
  onDownloadSingle: (song: Song) => void;
  playingMid?: string | null;
  playbackStatus?: PlaybackStatus;
  onPlaySong?: (song: Song) => void;
  onRequireLogin: () => void;
}

function getUniqueCovers(songs: Song[], limit: number): Song[] {
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const song of songs) {
    if (!song.coverUrl) {
      continue;
    }
    const key = song.albumMid ?? song.coverUrl;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(song);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

function renderQualityTag(song: Song, selectable: boolean) {
  if (!selectable) {
    return (
      <span
        className="quality-tag empty"
        title="该记录缺少曲目 MID，暂不可勾选或下载"
      >
        不可下载
      </span>
    );
  }
  if (song.qualities === null) {
    return (
      <span
        className="quality-tag unknown"
        title="未返回音质明细，下载时将按首选音质自动匹配最接近的高音质"
      >
        自动匹配
      </span>
    );
  }
  if (song.qualities.length === 0) {
    return (
      <span
        className="quality-tag unknown"
        title="列表未标注可用音质，仍可勾选下载并自动选择最接近的高音质"
      >
        自动回退
      </span>
    );
  }
  const best = getHighestQuality(song.qualities);
  if (!best) {
    return null;
  }
  const meta = QUALITY_MAP[best];
  return (
    <span
      className={`quality-tag ${meta.tier}`}
      title={`最高可用：${meta.label} (${meta.detail})`}
    >
      {formatQualityBadge(best)}
    </span>
  );
}

export function SongListSection({
  title,
  subtitle,
  heroVariant = 'collection',
  compactHeader = false,
  heroCoverUrl,
  heroCoverKey,
  heroExtra,
  backLabel,
  onBack,
  state,
  currentPageSongs,
  selectableCount,
  unselectableCount,
  orderedSelectedMids,
  isAllLoadedAndSelected,
  downloading,
  emptyTitle,
  emptyDesc,
  onToggleMid,
  onSelectAll,
  onDeselectAll,
  onRefresh,
  onRetry,
  onGoToPage,
  onPrevPage,
  onNextPage,
  onDownloadSelected,
  onDownloadSingle,
  playingMid = null,
  playbackStatus = 'idle',
  onPlaySong,
  onRequireLogin,
}: SongListSectionProps) {
  const tableTopRef = useRef<HTMLDivElement | null>(null);
  const prevPageIndexRef = useRef(state.currentPageIndex);

  useEffect(() => {
    if (prevPageIndexRef.current !== state.currentPageIndex) {
      prevPageIndexRef.current = state.currentPageIndex;
      const scrollEl = tableTopRef.current?.closest('.main-scroll');
      if (scrollEl && typeof scrollEl.scrollTo === 'function') {
        scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [state.currentPageIndex]);

  const uniqueCovers = getUniqueCovers(state.allSongs, 4);
  const ambientUrl = heroCoverUrl ?? uniqueCovers[0]?.coverUrl ?? null;

  const selectedCount = orderedSelectedMids.length;
  const loadedCount = state.allSongs.length;

  let pageOffset = 0;
  for (let i = 0; i < state.currentPageIndex; i += 1) {
    pageOffset += state.pages[i]?.length ?? 0;
  }

  const today = new Date();
  const weekdayNames = [
    '星期日',
    '星期一',
    '星期二',
    '星期三',
    '星期四',
    '星期五',
    '星期六',
  ];

  const countText = (() => {
    if (state.loadingInitial) {
      return '正在加载曲目...';
    }
    if (state.total !== null) {
      if (state.nextCursor || loadedCount < state.total) {
        return `已加载 ${loadedCount} / ${state.total} 首`;
      }
      return `共 ${state.total} 首`;
    }
    if (state.nextCursor) {
      return `已加载 ${loadedCount} 首 · 还有更多`;
    }
    return `共 ${loadedCount} 首`;
  })();

  const selectAllDisabled =
    state.loadingInitial ||
    state.selectingAll ||
    (selectableCount === 0 && !state.nextCursor && !state.failedCursor);

  const renderActionButtons = (compact = false) => (
    <div className="hero-actions" style={compact ? { marginTop: 0 } : undefined}>
      <button
        type="button"
        className={`btn btn-primary ${compact ? 'btn-sm' : ''}`}
        disabled={selectedCount === 0 || downloading || state.selectingAll}
        onClick={onDownloadSelected}
        data-testid="hero-download-selected"
      >
        {downloading ? (
          <Loader2 size={15} className="spin" />
        ) : (
          <Download size={15} />
        )}
        <span>{selectedCount > 0 ? `下载已选 (${selectedCount})` : '下载已选'}</span>
      </button>

      <button
        type="button"
        className={`btn btn-secondary ${compact ? 'btn-sm' : ''}`}
        disabled={selectAllDisabled}
        onClick={onSelectAll}
        data-testid="select-all-btn"
      >
        {state.selectingAll ? (
          <Loader2 size={15} className="spin" />
        ) : (
          <CheckSquare size={15} />
        )}
        <span>
          {state.selectingAll
            ? `正在读取全部页 (${state.selectAllProgressPages})...`
            : isAllLoadedAndSelected
              ? '已全选'
              : '全选'}
        </span>
      </button>

      <button
        type="button"
        className={`btn btn-secondary ${compact ? 'btn-sm' : ''}`}
        disabled={selectedCount === 0 && !state.selectingAll}
        onClick={onDeselectAll}
        data-testid="deselect-all-btn"
      >
        <Square size={15} />
        <span>取消全选</span>
      </button>

      <button
        type="button"
        className={`btn btn-ghost ${compact ? 'btn-sm' : ''}`}
        disabled={state.loadingInitial}
        onClick={onRefresh}
        data-testid="refresh-list-btn"
      >
        <RefreshCw
          size={15}
          className={state.loadingInitial || state.refreshing ? 'spin' : ''}
        />
        <span>刷新</span>
      </button>
    </div>
  );

  const renderArtwork = () => {
    if (heroVariant === 'daily') {
      return (
        <div className="hero-cover-frame">
          <div className="daily-date-card">
            {ambientUrl && (
              <img
                src={ambientUrl}
                alt=""
                aria-hidden="true"
                className="daily-date-cover-bg"
                referrerPolicy="no-referrer"
              />
            )}
            <span className="daily-date-weekday">
              {weekdayNames[today.getDay()]}
            </span>
            <span className="daily-date-day">
              {String(today.getDate()).padStart(2, '0')}
            </span>
          </div>
        </div>
      );
    }

    if (heroVariant === 'favorites') {
      return (
        <div className="hero-artwork-slot">
          <div className="hero-vinyl-edge" aria-hidden="true" />
          <div className="hero-cover-frame">
            {uniqueCovers.length >= 4 ? (
              <div className="hero-mosaic">
                {uniqueCovers.map((song) => (
                  <AlbumCover
                    key={getSongCoverIdentity(song)}
                    coverUrl={song.coverUrl}
                    coverKey={`mosaic:${getSongCoverIdentity(song)}`}
                    alt={song.albumTitle ?? song.title}
                    iconSize={18}
                  />
                ))}
              </div>
            ) : (
              <AlbumCover
                coverUrl={uniqueCovers[0]?.coverUrl ?? null}
                coverKey={
                  uniqueCovers[0]
                    ? `hero:${getSongCoverIdentity(uniqueCovers[0])}`
                    : 'hero:favorites:empty'
                }
                alt={title}
                iconSize={42}
              />
            )}
            <span className="hero-corner-badge" aria-hidden="true">
              <Heart size={15} fill="currentColor" />
            </span>
          </div>
        </div>
      );
    }

    const effectiveCover = heroCoverUrl ?? uniqueCovers[0]?.coverUrl ?? null;
    const effectiveKey =
      heroCoverKey ??
      (uniqueCovers[0]
        ? `hero:${getSongCoverIdentity(uniqueCovers[0])}`
        : `hero:${title}`);

    return (
      <div className="hero-artwork-slot">
        <div className="hero-vinyl-edge" aria-hidden="true" />
        <div className="hero-cover-frame">
          <AlbumCover
            coverUrl={effectiveCover}
            coverKey={effectiveKey}
            alt={title}
            iconSize={42}
          />
        </div>
      </div>
    );
  };

  const renderErrorBanner = (error: ContractError) => (
    <div className="status-banner error" role="alert">
      <div className="status-banner-left">
        <AlertCircle size={18} />
        <span>{formatErrorMessage(error)}</span>
      </div>
      <div className="status-banner-actions">
        {isAuthError(error) ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onRequireLogin}
          >
            重新登录
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={error.code === 'STALE_LIST' ? onRefresh : onRetry}
          >
            <RefreshCw size={13} />
            {error.code === 'STALE_LIST' ? '刷新列表' : '重试'}
          </button>
        )}
      </div>
    </div>
  );

  const hasPagination =
    state.pages.length > 1 || Boolean(state.nextCursor) || Boolean(state.failedCursor);

  const canGoNext =
    state.currentPageIndex < state.pages.length - 1 ||
    Boolean(state.nextCursor) ||
    Boolean(state.failedCursor);

  const isOnLastLoadedPageWithMore =
    state.currentPageIndex === state.pages.length - 1 &&
    (Boolean(state.nextCursor) || Boolean(state.failedCursor));

  return (
    <section aria-label={title}>
      {compactHeader ? (
        <div className="compact-list-toolbar">
          <div className="compact-list-meta">
            <h2 className="compact-list-title">{title}</h2>
            <span className="hero-stat-pill" data-testid="list-count-pill">
              {countText}
            </span>
            {unselectableCount > 0 && (
              <span className="hero-stat-pill">
                含 {unselectableCount} 首无 MID 不可下载
              </span>
            )}
            {selectedCount > 0 && (
              <span className="hero-stat-pill" data-testid="selected-count-pill">
                已选 {selectedCount} 首
              </span>
            )}
          </div>
          {renderActionButtons(true)}
        </div>
      ) : (
        <div className="hero-banner">
          {ambientUrl && (
            <div
              className="hero-ambient"
              style={{ backgroundImage: `url("${ambientUrl}")` }}
              aria-hidden="true"
            />
          )}
          <div className="hero-scrim" aria-hidden="true" />
          <div className="hero-content">
            {renderArtwork()}
            <div className="hero-meta">
              {backLabel && onBack && (
                <button
                  type="button"
                  className="hero-breadcrumb"
                  onClick={onBack}
                >
                  <ChevronLeft size={15} />
                  <span>{backLabel}</span>
                </button>
              )}
              <h1 className="hero-title">{title}</h1>
              <div className="hero-stats">
                {subtitle && <span>{subtitle}</span>}
                <span className="hero-stat-pill" data-testid="list-count-pill">
                  {countText}
                </span>
                {unselectableCount > 0 && (
                  <span
                    className="hero-stat-pill"
                    data-testid="unselectable-count-pill"
                    title="真实收藏中存在无 MID 的记录，保留原序显示，不可勾选且全选时自动跳过"
                  >
                    含 {unselectableCount} 首不可下载
                  </span>
                )}
                {selectedCount > 0 && (
                  <span className="hero-stat-pill" data-testid="selected-count-pill">
                    已选 {selectedCount} 首
                  </span>
                )}
              </div>
              {renderActionButtons(false)}
              {heroExtra}
            </div>
          </div>
        </div>
      )}

      {state.error && renderErrorBanner(state.error)}

      {state.loadingInitial ? (
        <div className="empty-state" role="status">
          <div className="empty-state-icon">
            <Loader2 size={24} className="spin" />
          </div>
          <h2 className="empty-state-title">正在读取曲目列表</h2>
          <p className="empty-state-desc">
            仅拉取歌曲元信息与真实专辑封面，不会触发任何下载。
          </p>
        </div>
      ) : loadedCount === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Music2 size={24} />
          </div>
          <h2 className="empty-state-title">{emptyTitle}</h2>
          <p className="empty-state-desc">{emptyDesc}</p>
        </div>
      ) : (
        <div className="song-table-wrap" ref={tableTopRef}>
          {hasPagination && (
            <div className="top-pager-strip" aria-label="快捷分页切换">
              <span>
                第 {state.currentPageIndex + 1} 页（本页 {currentPageSongs.length} 首）
                {' · '}
                {countText}
              </span>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="page-btn"
                  disabled={state.currentPageIndex === 0 || state.loadingMore}
                  onClick={onPrevPage}
                >
                  <ChevronLeft size={14} />
                  <span>上一页</span>
                </button>
                <button
                  type="button"
                  className={`page-btn ${isOnLastLoadedPageWithMore ? 'load-next' : ''}`}
                  disabled={!canGoNext || state.loadingMore || state.selectingAll}
                  onClick={onNextPage}
                >
                  {state.loadingMore ? (
                    <>
                      <Loader2 size={13} className="spin" />
                      <span>加载中...</span>
                    </>
                  ) : isOnLastLoadedPageWithMore ? (
                    <>
                      <span>加载下一页</span>
                      <ChevronRight size={14} />
                    </>
                  ) : (
                    <>
                      <span>下一页</span>
                      <ChevronRight size={14} />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="song-table-header" role="row">
            <div className="song-check-cell">选</div>
            <div className="song-index">#</div>
            <div>歌曲</div>
            <div className="song-col-album">专辑</div>
            <div>可用音质</div>
            <div style={{ textAlign: 'right' }}>操作</div>
          </div>

          <div role="list" aria-label={`${title}歌曲列表`}>
            {currentPageSongs.map((song, idx) => {
              const selectable = isSelectableSong(song);
              const isSelected = selectable && state.selectedMids.has(song.mid);
              const isCurrentTrack = selectable && playingMid === song.mid;
              const isTrackPlaying = isCurrentTrack && playbackStatus === 'playing';
              const isTrackLoading = isCurrentTrack && playbackStatus === 'loading';
              const absoluteNum = pageOffset + idx + 1;
              const rowKey = selectable
                ? `mid:${song.mid}`
                : `empty-mid:${absoluteNum}`;

              const triggerPlay = () => {
                if (selectable && onPlaySong) {
                  onPlaySong(song);
                }
              };

              return (
                <div
                  key={rowKey}
                  role="listitem"
                  className={`song-row ${isSelected ? 'selected' : ''} ${
                    isCurrentTrack ? 'is-playing-track' : ''
                  } ${!selectable ? 'unselectable' : ''}`}
                  data-mid={song.mid}
                  data-selectable={selectable ? 'true' : 'false'}
                  data-playing={
                    isTrackPlaying
                      ? 'playing'
                      : isTrackLoading
                        ? 'loading'
                        : isCurrentTrack
                          ? 'active'
                          : 'false'
                  }
                  onDoubleClick={() => {
                    triggerPlay();
                  }}
                >
                  <div
                    className="song-check-cell"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (
                        selectable &&
                        (e.target as HTMLElement).tagName !== 'INPUT'
                      ) {
                        onToggleMid(song.mid, e.shiftKey);
                      }
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      className="song-checkbox"
                      checked={isSelected}
                      disabled={!selectable}
                      aria-label={
                        selectable
                          ? `选择 ${song.title}`
                          : `${song.title} 无 MID 不可勾选`
                      }
                      title={
                        selectable
                          ? undefined
                          : '该曲目缺少 MID，不可勾选或下载'
                      }
                      onChange={(e) => {
                        if (!selectable) {
                          return;
                        }
                        const native = e.nativeEvent as MouseEvent;
                        onToggleMid(song.mid, Boolean(native?.shiftKey));
                      }}
                    />
                  </div>
                  <div className="song-index">
                    {isTrackPlaying ? (
                      <span className="song-eq-bars" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                    ) : isTrackLoading ? (
                      <Loader2 size={14} className="spin" color="var(--accent-crimson)" />
                    ) : (
                      String(absoluteNum).padStart(2, '0')
                    )}
                  </div>
                  <div className="song-main-cell">
                    {selectable && onPlaySong ? (
                      <button
                        type="button"
                        className={`song-thumb-play ${isCurrentTrack ? 'active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerPlay();
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title={
                          isTrackPlaying
                            ? `暂停《${song.title}》`
                            : `播放《${song.title}》`
                        }
                        aria-label={
                          isTrackPlaying
                            ? `暂停封面 ${song.title}`
                            : `播放封面 ${song.title}`
                        }
                      >
                        <AlbumCover
                          coverUrl={song.coverUrl}
                          coverKey={getSongCoverIdentity(song)}
                          alt={song.albumTitle ?? song.title}
                          className="song-thumb"
                          iconSize={18}
                        />
                        <span className="song-thumb-overlay" aria-hidden="true">
                          {isTrackLoading ? (
                            <Loader2 size={16} className="spin" />
                          ) : isTrackPlaying ? (
                            <Pause size={15} fill="currentColor" />
                          ) : (
                            <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
                          )}
                        </span>
                      </button>
                    ) : (
                      <AlbumCover
                        coverUrl={song.coverUrl}
                        coverKey={
                          selectable
                            ? getSongCoverIdentity(song)
                            : `empty:${absoluteNum}:${song.coverUrl ?? 'none'}`
                        }
                        alt={song.albumTitle ?? song.title}
                        className="song-thumb"
                        iconSize={18}
                      />
                    )}
                    <div className="song-title-group">
                      {selectable && onPlaySong ? (
                        <button
                          type="button"
                          className="song-title song-title-btn"
                          title={`点击播放《${song.title}》`}
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerPlay();
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          {song.title}
                        </button>
                      ) : (
                        <span className="song-title" title={song.title}>
                          {song.title}
                        </span>
                      )}
                      <div className="song-sub-row">
                        <span className="song-mobile-quality" aria-hidden="true">
                          {renderQualityTag(song, selectable)}
                        </span>
                        <span
                          className="song-artist"
                          title={formatArtists(song.artists)}
                        >
                          {formatArtists(song.artists)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div
                    className="song-album"
                    title={song.albumTitle ?? '未标注专辑'}
                  >
                    {song.albumTitle ?? '—'}
                  </div>
                  <div className="song-quality-cell">
                    {renderQualityTag(song, selectable)}
                  </div>
                  <div
                    className="song-action-cell"
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    {onPlaySong && (
                      <button
                        type="button"
                        className={`row-play-btn ${isCurrentTrack ? 'active' : ''}`}
                        title={
                          !selectable
                            ? '缺少 MID，无法播放该记录'
                            : isTrackPlaying
                              ? `暂停《${song.title}》`
                              : `播放《${song.title}》`
                        }
                        aria-label={
                          !selectable
                            ? `${song.title} 不可播放`
                            : isTrackPlaying
                              ? `暂停 ${song.title}`
                              : `播放 ${song.title}`
                        }
                        disabled={!selectable || isTrackLoading}
                        onClick={triggerPlay}
                        data-testid="row-play-btn"
                      >
                        {isTrackLoading ? (
                          <Loader2 size={15} className="spin" />
                        ) : isTrackPlaying ? (
                          <Pause size={15} fill="currentColor" />
                        ) : (
                          <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      className="row-download-btn"
                      title={
                        selectable
                          ? `仅下载《${song.title}》`
                          : '缺少 MID，无法下载该记录'
                      }
                      aria-label={
                        selectable
                          ? `下载 ${song.title}`
                          : `${song.title} 不可下载`
                      }
                      disabled={!selectable || downloading}
                      onClick={() => {
                        if (selectable) {
                          onDownloadSingle(song);
                        }
                      }}
                    >
                      <Download size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hasPagination && (
            <div className="pagination-bar" data-testid="pagination-bar">
              <div className="pagination-controls">
                <button
                  type="button"
                  className="page-btn"
                  disabled={state.currentPageIndex === 0 || state.loadingMore}
                  onClick={onPrevPage}
                  data-testid="prev-page-btn"
                >
                  <ChevronLeft size={15} />
                  <span>上一页</span>
                </button>

                {state.pages.map((_, pageIdx) => (
                  <button
                    key={pageIdx}
                    type="button"
                    className={`page-btn ${
                      pageIdx === state.currentPageIndex ? 'active' : ''
                    }`}
                    disabled={state.loadingMore}
                    onClick={() => onGoToPage(pageIdx)}
                    aria-current={
                      pageIdx === state.currentPageIndex ? 'page' : undefined
                    }
                  >
                    {pageIdx + 1}
                  </button>
                ))}

                <button
                  type="button"
                  className={`page-btn ${
                    isOnLastLoadedPageWithMore ? 'load-next' : ''
                  }`}
                  disabled={!canGoNext || state.loadingMore || state.selectingAll}
                  onClick={onNextPage}
                  data-testid="next-page-btn"
                >
                  {state.loadingMore ? (
                    <>
                      <Loader2 size={14} className="spin" />
                      <span>加载中...</span>
                    </>
                  ) : isOnLastLoadedPageWithMore ? (
                    <>
                      <span>加载下一页</span>
                      <ChevronRight size={15} />
                    </>
                  ) : (
                    <>
                      <span>下一页</span>
                      <ChevronRight size={15} />
                    </>
                  )}
                </button>
              </div>

              <div className="pagination-meta">
                第 {state.currentPageIndex + 1} 页（本页 {currentPageSongs.length} 首）
                {' · '}
                {countText}
                {' · '}
                跨页已选 {selectedCount} 首
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
