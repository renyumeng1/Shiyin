import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Disc3, Loader2, RefreshCw, Search } from 'lucide-react';
import {
  Collection,
  ContractError,
  DesktopApi,
  SearchKind,
  Song,
  formatErrorMessage,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import { usePaginatedSongList } from '../state/paginatedSongs';
import { PlaybackStatus } from '../state/player';
import { AlbumCover } from '../components/AlbumCover';
import { SongListSection } from '../components/SongListSection';
import { AuthGate } from './AuthGate';
import { ActiveListBinding } from './types';

interface OpenedCollection {
  kind: 'album' | 'playlist';
  collection: Collection;
}

export interface SearchViewProps {
  api: DesktopApi;
  sessionId: string | null;
  keyword: string;
  searchTriggerId: number;
  downloading: boolean;
  onKeywordChange: (keyword: string) => void;
  onSongsLoaded: (songs: Song[]) => void;
  onAuthError: (err: ContractError) => void;
  onRequireLogin: () => void;
  onDownloadRequest: (listId: string, mids: string[]) => void;
  onActiveBindingChange: (binding: ActiveListBinding | null) => void;
  playingMid: string | null;
  playbackStatus: PlaybackStatus;
  onPlaySong: (song: Song, listId: string, songs: readonly Song[]) => void;
}

export function SearchView({
  api,
  sessionId,
  keyword,
  searchTriggerId,
  downloading,
  onKeywordChange,
  onSongsLoaded,
  onAuthError,
  onRequireLogin,
  onDownloadRequest,
  onActiveBindingChange,
  playingMid,
  playbackStatus,
  onPlaySong,
}: SearchViewProps) {
  const [kind, setKind] = useState<SearchKind>('song');
  const [submittedKeyword, setSubmittedKeyword] = useState(keyword.trim());
  const [openedCollection, setOpenedCollection] = useState<OpenedCollection | null>(null);

  // Collections pagination state (album / playlist search results)
  const [collections, setCollections] = useState<Collection[]>([]);
  const [colNextCursor, setColNextCursor] = useState<string | null>(null);
  const [colTotal, setColTotal] = useState<number | null>(null);
  const [colLoading, setColLoading] = useState(false);
  const [colLoadingMore, setColLoadingMore] = useState(false);
  const [colError, setColError] = useState<ContractError | null>(null);
  const colGenRef = useRef(0);

  // Sync external search bar submissions from header.
  useEffect(() => {
    if (searchTriggerId > 0) {
      setOpenedCollection(null);
      setSubmittedKeyword(keyword.trim());
    }
  }, [searchTriggerId, keyword]);

  // Clear opened collection when account switches / signs out.
  useEffect(() => {
    setOpenedCollection(null);
    setCollections([]);
    setColNextCursor(null);
    setColTotal(null);
    setColError(null);
  }, [sessionId]);

  const fetchSongSearchPage = useCallback(
    (sid: string, cursor?: string) =>
      api.searchSongs({
        sessionId: sid,
        keyword: submittedKeyword,
        cursor,
      }),
    [api, submittedKeyword]
  );

  const songSearchList = usePaginatedSongList({
    sessionId,
    queryKey: `search:song:${submittedKeyword}:${searchTriggerId}`,
    enabled: Boolean(
      sessionId && !openedCollection && kind === 'song' && submittedKeyword.length > 0
    ),
    fetchPage: fetchSongSearchPage,
    onSongsLoaded,
    onAuthError,
  });

  const fetchCollectionDetailPage = useCallback(
    (sid: string, cursor?: string) => {
      if (!openedCollection) {
        return Promise.resolve({
          listId: '',
          items: [],
          total: 0,
          nextCursor: null,
        });
      }
      return api.collectionPage({
        sessionId: sid,
        kind: openedCollection.kind,
        id: openedCollection.collection.id,
        cursor,
      });
    },
    [api, openedCollection]
  );

  const detailList = usePaginatedSongList({
    sessionId,
    queryKey: openedCollection
      ? `detail:${openedCollection.kind}:${openedCollection.collection.id}`
      : 'detail:idle',
    enabled: Boolean(sessionId && openedCollection),
    fetchPage: fetchCollectionDetailPage,
    onSongsLoaded,
    onAuthError,
  });

  const loadCollections = useCallback(
    async (cursor?: string) => {
      if (!sessionId || !submittedKeyword || kind === 'song') {
        return;
      }
      const isInitial = !cursor;
      if (isInitial) {
        colGenRef.current += 1;
      }
      const gen = colGenRef.current;

      if (isInitial) {
        setColLoading(true);
        setCollections([]);
        setColNextCursor(null);
        setColTotal(null);
      } else {
        setColLoadingMore(true);
      }
      setColError(null);

      try {
        const page = await api.searchCollections({
          sessionId,
          kind,
          keyword: submittedKeyword,
          cursor,
        });
        if (colGenRef.current !== gen) {
          return;
        }
        setCollections((prev) => {
          if (isInitial) {
            return page.items;
          }
          const seen = new Set(prev.map((c) => c.id));
          const unique = page.items.filter((c) => !seen.has(c.id));
          return [...prev, ...unique];
        });
        setColNextCursor(page.nextCursor);
        setColTotal(page.total);
      } catch (rawError) {
        if (colGenRef.current !== gen) {
          return;
        }
        const err = normalizeContractError(rawError);
        setColError(err);
        if (isAuthError(err)) {
          onAuthError(err);
        }
      } finally {
        if (colGenRef.current === gen) {
          setColLoading(false);
          setColLoadingMore(false);
        }
      }
    },
    [api, kind, onAuthError, sessionId, submittedKeyword]
  );

  useEffect(() => {
    if (
      sessionId &&
      !openedCollection &&
      (kind === 'album' || kind === 'playlist') &&
      submittedKeyword.length > 0
    ) {
      void loadCollections();
    }
  }, [sessionId, openedCollection, kind, submittedKeyword, loadCollections]);

  const activeSongList = openedCollection
    ? detailList
    : kind === 'song' && submittedKeyword.length > 0
      ? songSearchList
      : null;

  const activeListId = activeSongList?.state.listId ?? null;
  const activeAllSongs = activeSongList?.state.allSongs ?? null;
  const activeSelectedMids = activeSongList?.state.selectedMids ?? null;
  const activeOrderedMids = activeSongList?.orderedSelectedMids ?? null;
  const activeSelectingAll = activeSongList?.state.selectingAll ?? false;
  const activeDeselectAll = activeSongList?.deselectAll ?? null;
  const hasActiveList = activeSongList !== null;

  const handleDownloadSelected = useCallback(() => {
    if (!activeListId || !activeOrderedMids || activeOrderedMids.length === 0) {
      return;
    }
    onDownloadRequest(activeListId, activeOrderedMids);
  }, [activeListId, activeOrderedMids, onDownloadRequest]);

  const handleDownloadSingle = useCallback(
    (song: Song) => {
      if (!activeListId) {
        return;
      }
      onDownloadRequest(activeListId, [song.mid]);
    },
    [activeListId, onDownloadRequest]
  );

  const handlePlaySong = useCallback(
    (song: Song) => {
      if (!activeListId || !activeAllSongs) {
        return;
      }
      onPlaySong(song, activeListId, activeAllSongs);
    },
    [activeAllSongs, activeListId, onPlaySong]
  );

  const selectedSongs = useMemo(() => {
    if (!activeAllSongs || !activeSelectedMids || activeSelectedMids.size === 0) {
      return [] as Song[];
    }
    return activeAllSongs.filter((s) => activeSelectedMids.has(s.mid));
  }, [activeAllSongs, activeSelectedMids]);

  useEffect(() => {
    if (!sessionId || !hasActiveList || !activeDeselectAll) {
      onActiveBindingChange(null);
      return;
    }
    onActiveBindingChange({
      selectedSongs,
      selectedCount: activeOrderedMids?.length ?? 0,
      selectingAll: activeSelectingAll,
      onClearSelection: activeDeselectAll,
      onDownloadSelected: handleDownloadSelected,
    });
  }, [
    sessionId,
    hasActiveList,
    selectedSongs,
    activeOrderedMids?.length,
    activeSelectingAll,
    activeDeselectAll,
    handleDownloadSelected,
    onActiveBindingChange,
  ]);

  if (!sessionId) {
    return (
      <AuthGate
        title="登录后搜索 QQ 音乐曲库"
        description="支持按单曲、专辑和歌单检索曲库，查看真实专辑封面并选择需要的曲目下载。"
        onLogin={onRequireLogin}
      />
    );
  }

  if (openedCollection) {
    const col = openedCollection.collection;
    return (
      <SongListSection
        title={col.title}
        subtitle={
          openedCollection.kind === 'album'
            ? `专辑 · ID ${col.id}`
            : `歌单 · ID ${col.id}`
        }
        heroVariant="collection"
        heroCoverUrl={col.coverUrl}
        heroCoverKey={`${openedCollection.kind}:${col.id}:${col.coverUrl ?? 'none'}`}
        backLabel="返回搜索结果"
        onBack={() => setOpenedCollection(null)}
        state={detailList.state}
        currentPageSongs={detailList.currentPageSongs}
        selectableCount={detailList.selectableCount}
        unselectableCount={detailList.unselectableCount}
        orderedSelectedMids={detailList.orderedSelectedMids}
        isAllLoadedAndSelected={detailList.isAllLoadedAndSelected}
        downloading={downloading}
        emptyTitle="该集合暂无曲目"
        emptyDesc="可点击刷新重试，或返回搜索结果选择其他专辑与歌单。"
        onToggleMid={detailList.toggleMid}
        onSelectAll={() => void detailList.selectAll()}
        onDeselectAll={detailList.deselectAll}
        onRefresh={() => void detailList.loadInitial()}
        onRetry={() => void detailList.retry()}
        onGoToPage={detailList.goToPage}
        onPrevPage={detailList.goPrevPage}
        onNextPage={() => void detailList.goNextPage()}
        onDownloadSelected={handleDownloadSelected}
        onDownloadSingle={handleDownloadSingle}
        playingMid={playingMid}
        playbackStatus={playbackStatus}
        onPlaySong={handlePlaySong}
        onRequireLogin={onRequireLogin}
      />
    );
  }

  const handleLocalSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmittedKeyword(keyword.trim());
  };

  return (
    <section aria-label="搜索曲库">
      <div className="view-header-bar">
        <div>
          <h1 className="view-title">搜索曲库</h1>
          <p className="view-subtitle">
            按单曲、专辑或歌单检索，点击专辑与歌单可查看完整曲目列表
          </p>
        </div>

        <form onSubmit={handleLocalSubmit} className="inline-input-bar">
          <Search size={16} color="var(--text-muted)" />
          <input
            type="text"
            className="inline-text-input"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder="输入歌名、歌手、专辑或歌单关键词..."
            aria-label="搜索关键词"
          />
          <button type="submit" className="btn btn-primary btn-sm">
            搜索
          </button>
        </form>

        <div className="tabs-row" role="tablist" aria-label="搜索类型">
          {(
            [
              ['song', '单曲'],
              ['album', '专辑'],
              ['playlist', '歌单'],
            ] as [SearchKind, string][]
          ).map(([tabKind, label]) => (
            <button
              key={tabKind}
              type="button"
              role="tab"
              aria-selected={kind === tabKind}
              className={`tab-btn ${kind === tabKind ? 'active' : ''}`}
              onClick={() => setKind(tabKind)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!submittedKeyword ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Search size={24} />
          </div>
          <h2 className="empty-state-title">输入关键词开始探索</h2>
          <p className="empty-state-desc">
            支持搜索单曲直接勾选下载，或搜索专辑与歌单后展开全部曲目。
          </p>
        </div>
      ) : kind === 'song' ? (
        <SongListSection
          title={`“${submittedKeyword}”的单曲结果`}
          subtitle="搜索结果默认不选中，可跨页勾选后下载"
          heroVariant="collection"
          compactHeader
          state={songSearchList.state}
          currentPageSongs={songSearchList.currentPageSongs}
          selectableCount={songSearchList.selectableCount}
          unselectableCount={songSearchList.unselectableCount}
          orderedSelectedMids={songSearchList.orderedSelectedMids}
          isAllLoadedAndSelected={songSearchList.isAllLoadedAndSelected}
          downloading={downloading}
          emptyTitle="未找到匹配的单曲"
          emptyDesc="请尝试更换更简短的歌名或歌手关键词重新搜索。"
          onToggleMid={songSearchList.toggleMid}
          onSelectAll={() => void songSearchList.selectAll()}
          onDeselectAll={songSearchList.deselectAll}
          onRefresh={() => void songSearchList.loadInitial()}
          onRetry={() => void songSearchList.retry()}
          onGoToPage={songSearchList.goToPage}
          onPrevPage={songSearchList.goPrevPage}
          onNextPage={() => void songSearchList.goNextPage()}
          onDownloadSelected={handleDownloadSelected}
          onDownloadSingle={handleDownloadSingle}
          playingMid={playingMid}
          playbackStatus={playbackStatus}
          onPlaySong={handlePlaySong}
          onRequireLogin={onRequireLogin}
        />
      ) : (
        <div>
          {colError && (
            <div className="status-banner error" role="alert">
              <div className="status-banner-left">
                <AlertCircle size={18} />
                <span>{formatErrorMessage(colError)}</span>
              </div>
              <div className="status-banner-actions">
                {isAuthError(colError) ? (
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
                    onClick={() => void loadCollections(colNextCursor ?? undefined)}
                  >
                    <RefreshCw size={13} />
                    <span>重试</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {colLoading ? (
            <div className="empty-state" role="status">
              <div className="empty-state-icon">
                <Loader2 size={24} className="spin" />
              </div>
              <h2 className="empty-state-title">
                正在搜索{kind === 'album' ? '专辑' : '歌单'}...
              </h2>
            </div>
          ) : collections.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Disc3 size={24} />
              </div>
              <h2 className="empty-state-title">
                未找到匹配的{kind === 'album' ? '专辑' : '歌单'}
              </h2>
              <p className="empty-state-desc">请尝试更换关键词后重新检索。</p>
            </div>
          ) : (
            <>
              <div className="collection-grid" data-testid="collection-grid">
                {collections.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="collection-card"
                    onClick={() => setOpenedCollection({ kind, collection: item })}
                  >
                    <AlbumCover
                      coverUrl={item.coverUrl}
                      coverKey={`${kind}:${item.id}:${item.coverUrl ?? 'none'}`}
                      alt={item.title}
                      className="collection-card-cover"
                      iconSize={34}
                    />
                    <span className="collection-card-title">{item.title}</span>
                    <span className="collection-card-id">
                      {kind === 'album' ? `专辑 · ${item.id}` : `歌单 · ${item.id}`}
                    </span>
                  </button>
                ))}
              </div>

              {colNextCursor && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={colLoadingMore}
                    onClick={() => void loadCollections(colNextCursor)}
                  >
                    {colLoadingMore && <Loader2 size={14} className="spin" />}
                    <span>
                      加载更多{colTotal ? ` (${collections.length}/${colTotal})` : ''}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
