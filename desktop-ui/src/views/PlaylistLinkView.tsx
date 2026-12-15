import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Link2,
  ListMusic,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  Collection,
  ContractError,
  DesktopApi,
  Song,
  formatErrorMessage,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import { usePaginatedSongList } from '../state/paginatedSongs';
import { PlaybackStatus } from '../state/player';
import { isValidQQShareUrlHint } from '../utils/format';
import { AlbumCover } from '../components/AlbumCover';
import { SongListSection } from '../components/SongListSection';
import { AuthGate } from './AuthGate';
import { ActiveListBinding } from './types';

interface PlaylistQuery {
  mode: 'id' | 'shareUrl';
  value: string;
  title?: string;
  songCount?: number | null;
}

export interface PlaylistLinkViewProps {
  api: DesktopApi;
  sessionId: string | null;
  downloading: boolean;
  onSongsLoaded: (songs: Song[]) => void;
  onAuthError: (err: ContractError) => void;
  onRequireLogin: () => void;
  onDownloadRequest: (listId: string, mids: string[]) => void;
  onActiveBindingChange: (binding: ActiveListBinding | null) => void;
  playingMid: string | null;
  playbackStatus: PlaybackStatus;
  onPlaySong: (song: Song, listId: string, songs: readonly Song[]) => void;
}

function appendUniqueCollections(
  existing: readonly Collection[],
  incoming: readonly Collection[]
): Collection[] {
  const seen = new Set(existing.map((c) => c.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function PlaylistLinkView({
  api,
  sessionId,
  downloading,
  onSongsLoaded,
  onAuthError,
  onRequireLogin,
  onDownloadRequest,
  onActiveBindingChange,
  playingMid,
  playbackStatus,
  onPlaySong,
}: PlaylistLinkViewProps) {
  const supportsFavoritePlaylists = Boolean(api.favoritePlaylists);

  const [inputValue, setInputValue] = useState('');
  const [query, setQuery] = useState<PlaylistQuery | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Account favorite playlists state (Android / Preview only; Windows never invokes favorite_playlists).
  const [favPlaylists, setFavPlaylists] = useState<Collection[]>([]);
  const [favTotal, setFavTotal] = useState<number | null>(null);
  const [favNextCursor, setFavNextCursor] = useState<string | null>(null);
  const [favLoading, setFavLoading] = useState(false);
  const [favLoadingMore, setFavLoadingMore] = useState(false);
  const [favError, setFavError] = useState<ContractError | null>(null);

  const favGenRef = useRef(0);
  const onAuthErrorRef = useRef(onAuthError);
  onAuthErrorRef.current = onAuthError;

  const loadFavoritePlaylists = useCallback(
    async (activeSessionId: string, cursor?: string) => {
      if (!api.favoritePlaylists) {
        return;
      }
      const isInitial = !cursor;
      if (isInitial) {
        favGenRef.current += 1;
        setFavLoading(true);
        setFavError(null);
      } else {
        setFavLoadingMore(true);
        setFavError(null);
      }
      const gen = favGenRef.current;

      try {
        const page = await api.favoritePlaylists({
          sessionId: activeSessionId,
          cursor,
        });
        if (favGenRef.current !== gen) {
          return;
        }
        setFavPlaylists((prev) =>
          isInitial
            ? appendUniqueCollections([], page.items)
            : appendUniqueCollections(prev, page.items)
        );
        setFavTotal(page.total);
        setFavNextCursor(page.nextCursor);
      } catch (rawError) {
        if (favGenRef.current !== gen) {
          return;
        }
        const err = normalizeContractError(rawError);
        setFavError(err);
        if (isAuthError(err)) {
          onAuthErrorRef.current(err);
        }
      } finally {
        if (favGenRef.current === gen) {
          setFavLoading(false);
          setFavLoadingMore(false);
        }
      }
    },
    [api]
  );

  // Reset drilled-down playlist and load favorite playlists whenever session changes.
  useEffect(() => {
    setQuery(null);
    setValidationError(null);
    favGenRef.current += 1;
    setFavPlaylists([]);
    setFavTotal(null);
    setFavNextCursor(null);
    setFavError(null);

    if (!sessionId || !api.favoritePlaylists) {
      setFavLoading(false);
      setFavLoadingMore(false);
      return;
    }

    void loadFavoritePlaylists(sessionId);
  }, [sessionId, api, loadFavoritePlaylists]);

  const fetchPage = useCallback(
    (sid: string, cursor?: string) => {
      if (!query) {
        return Promise.resolve({
          listId: '',
          items: [],
          total: 0,
          nextCursor: null,
        });
      }
      return api.collectionPage({
        sessionId: sid,
        kind: 'playlist',
        id: query.mode === 'id' ? query.value : undefined,
        shareUrl: query.mode === 'shareUrl' ? query.value : undefined,
        cursor,
      });
    },
    [api, query]
  );

  const list = usePaginatedSongList({
    sessionId,
    queryKey: query ? `playlist:${query.mode}:${query.value}` : 'playlist:idle',
    enabled: Boolean(sessionId && query),
    fetchPage,
    onSongsLoaded,
    onAuthError,
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setValidationError('请输入 QQ 音乐歌单分享链接或纯数字歌单 ID。');
      return;
    }
    if (!isValidQQShareUrlHint(trimmed)) {
      setValidationError(
        '仅支持 QQ 音乐歌单分享链接（y.qq.com / c6.y.qq.com）或数字歌单 ID。'
      );
      return;
    }
    setValidationError(null);
    if (/^\d+$/.test(trimmed)) {
      setQuery({ mode: 'id', value: trimmed });
    } else {
      setQuery({ mode: 'shareUrl', value: trimmed });
    }
  };

  const handleOpenFavoritePlaylist = (playlist: Collection) => {
    setValidationError(null);
    setQuery({
      mode: 'id',
      value: playlist.id,
      title: playlist.title,
      songCount: playlist.songCount,
    });
  };

  const handleDownloadSelected = useCallback(() => {
    if (!list.state.listId || list.orderedSelectedMids.length === 0) {
      return;
    }
    onDownloadRequest(list.state.listId, list.orderedSelectedMids);
  }, [list.orderedSelectedMids, list.state.listId, onDownloadRequest]);

  const handleDownloadSingle = useCallback(
    (song: Song) => {
      if (!list.state.listId) {
        return;
      }
      onDownloadRequest(list.state.listId, [song.mid]);
    },
    [list.state.listId, onDownloadRequest]
  );

  const handlePlaySong = useCallback(
    (song: Song) => {
      if (!list.state.listId) {
        return;
      }
      onPlaySong(song, list.state.listId, list.state.allSongs);
    },
    [list.state.allSongs, list.state.listId, onPlaySong]
  );

  const selectedSongs = useMemo(() => {
    if (list.state.selectedMids.size === 0) {
      return [] as Song[];
    }
    return list.state.allSongs.filter((s) => list.state.selectedMids.has(s.mid));
  }, [list.state.allSongs, list.state.selectedMids]);

  useEffect(() => {
    if (!sessionId || !query) {
      onActiveBindingChange(null);
      return;
    }
    onActiveBindingChange({
      selectedSongs,
      selectedCount: list.orderedSelectedMids.length,
      selectingAll: list.state.selectingAll,
      onClearSelection: list.deselectAll,
      onDownloadSelected: handleDownloadSelected,
    });
  }, [
    sessionId,
    query,
    selectedSongs,
    list.orderedSelectedMids.length,
    list.state.selectingAll,
    list.deselectAll,
    handleDownloadSelected,
    onActiveBindingChange,
  ]);

  if (!sessionId) {
    return (
      <AuthGate
        title={
          supportsFavoritePlaylists
            ? '登录后查看收藏歌单与解析链接'
            : '登录后解析歌单链接'
        }
        description={
          supportsFavoritePlaylists
            ? '可浏览当前账号收藏的 QQ 音乐歌单，或粘贴分享链接/歌单 ID 分页读取曲目并勾选下载或直接试听。'
            : '支持粘贴 QQ 音乐歌单分享链接或数字歌单 ID，完整分页读取歌单曲目并按勾选下载。'
        }
        onLogin={onRequireLogin}
      />
    );
  }

  return (
    <section aria-label="歌单与链接">
      <div className="view-header-bar">
        <div>
          <h1 className="view-title">歌单与链接</h1>
          <p className="view-subtitle">
            {supportsFavoritePlaylists
              ? '浏览账号收藏歌单，或粘贴 QQ 音乐歌单分享链接与数字歌单 ID 解析全部曲目'
              : '粘贴 QQ 音乐歌单分享链接或输入数字歌单 ID 解析全部曲目'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="inline-input-bar">
          <Link2 size={16} color="var(--text-muted)" />
          <input
            type="text"
            className="inline-text-input"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="例如：https://c6.y.qq.com/base/fcgi-bin/u?__=... 或 7503734031"
            aria-label="QQ 音乐歌单链接或歌单 ID"
          />
          <button type="submit" className="btn btn-primary btn-sm">
            解析歌单
          </button>
        </form>

        {validationError && (
          <div style={{ fontSize: 12.5, color: 'var(--accent-crimson)' }} role="alert">
            {validationError}
          </div>
        )}
      </div>

      {query ? (
        <div>
          {supportsFavoritePlaylists && (
            <div style={{ marginBottom: 10 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ paddingLeft: 0 }}
                onClick={() => setQuery(null)}
                data-testid="playlist-back-btn"
              >
                <ArrowLeft size={14} />
                <span>返回收藏歌单</span>
              </button>
            </div>
          )}

          <SongListSection
            title={
              query.title
                ? query.title
                : query.mode === 'id'
                  ? `歌单 #${query.value}`
                  : '已解析歌单'
            }
            subtitle={
              query.songCount != null
                ? `歌单 #${query.value} · ${query.songCount} 首`
                : query.value
            }
            heroVariant="collection"
            state={list.state}
            currentPageSongs={list.currentPageSongs}
            selectableCount={list.selectableCount}
            unselectableCount={list.unselectableCount}
            orderedSelectedMids={list.orderedSelectedMids}
            isAllLoadedAndSelected={list.isAllLoadedAndSelected}
            downloading={downloading}
            emptyTitle="该歌单暂无可读取曲目"
            emptyDesc="请核对链接是否公开可访问，或换用其他 QQ 音乐歌单链接重试。"
            onToggleMid={list.toggleMid}
            onSelectAll={() => void list.selectAll()}
            onDeselectAll={list.deselectAll}
            onRefresh={() => void list.loadInitial()}
            onRetry={() => void list.retry()}
            onGoToPage={list.goToPage}
            onPrevPage={list.goPrevPage}
            onNextPage={() => void list.goNextPage()}
            onDownloadSelected={handleDownloadSelected}
            onDownloadSingle={handleDownloadSingle}
            playingMid={playingMid}
            playbackStatus={playbackStatus}
            onPlaySong={handlePlaySong}
            onRequireLogin={onRequireLogin}
          />
        </div>
      ) : supportsFavoritePlaylists ? (
        <div className="favorite-playlists-section" data-testid="favorite-playlists-section">
          <div className="favorite-playlists-header">
            <div className="favorite-playlists-title-wrap">
              <h2 className="favorite-playlists-title">我收藏的歌单</h2>
              {favTotal !== null && (
                <span className="hero-stat-pill" data-testid="favorite-playlists-total">
                  共 {favTotal} 个
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={favLoading}
              onClick={() => void loadFavoritePlaylists(sessionId)}
              data-testid="favorite-playlists-refresh-btn"
            >
              <RefreshCw size={13} className={favLoading ? 'spin' : ''} />
              <span>刷新</span>
            </button>
          </div>

          {favError && (
            <div className="status-banner error" role="alert">
              <div className="status-banner-left">
                <AlertCircle size={18} />
                <span>{formatErrorMessage(favError)}</span>
              </div>
              <div className="status-banner-actions">
                {isAuthError(favError) ? (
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
                    onClick={() =>
                      void loadFavoritePlaylists(
                        sessionId,
                        favPlaylists.length > 0 ? favNextCursor ?? undefined : undefined
                      )
                    }
                  >
                    重试
                  </button>
                )}
              </div>
            </div>
          )}

          {favLoading && favPlaylists.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Loader2 size={24} className="spin" />
              </div>
              <h2 className="empty-state-title">正在读取收藏歌单...</h2>
              <p className="empty-state-desc">
                正在同步当前 QQ 音乐账号下收藏的歌单封面与曲目信息。
              </p>
            </div>
          ) : favPlaylists.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <ListMusic size={24} />
              </div>
              <h2 className="empty-state-title">暂未读取到收藏歌单</h2>
              <p className="empty-state-desc">
                你可以点击上方“刷新”重试，或直接粘贴 QQ 音乐歌单分享链接 / 数字歌单 ID 解析曲目。
              </p>
            </div>
          ) : (
            <>
              <div className="collection-grid" data-testid="favorite-playlists-grid">
                {favPlaylists.map((playlist) => (
                  <button
                    key={playlist.id}
                    type="button"
                    className="collection-card"
                    data-testid="favorite-playlist-card"
                    data-playlist-id={playlist.id}
                    onClick={() => handleOpenFavoritePlaylist(playlist)}
                  >
                    <AlbumCover
                      coverUrl={playlist.coverUrl}
                      coverKey={`fav-playlist:${playlist.id}`}
                      alt={playlist.title}
                      className="collection-card-cover"
                      iconSize={32}
                    />
                    <div className="collection-card-title" title={playlist.title}>
                      {playlist.title}
                    </div>
                    <div className="collection-card-meta">
                      {playlist.songCount != null ? (
                        <span
                          className="collection-card-count"
                          data-testid="playlist-song-count"
                        >
                          {playlist.songCount} 首
                        </span>
                      ) : (
                        <span className="collection-card-id">ID: {playlist.id}</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {favNextCursor && (
                <div className="favorite-playlists-more">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={favLoadingMore}
                    onClick={() =>
                      void loadFavoritePlaylists(sessionId, favNextCursor)
                    }
                    data-testid="favorite-playlists-load-more"
                  >
                    {favLoadingMore && <Loader2 size={13} className="spin" />}
                    <span>{favLoadingMore ? '正在加载更多...' : '加载更多歌单'}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-state-icon">
            <ListMusic size={24} />
          </div>
          <h2 className="empty-state-title">粘贴歌单链接开始解析</h2>
          <p className="empty-state-desc">
            支持 QQ 音乐客户端分享短链与网页版歌单地址；加载后默认不勾选，可多选或全选后下载。
          </p>
        </div>
      )}
    </section>
  );
}
