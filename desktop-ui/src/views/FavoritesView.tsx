import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ContractError, DesktopApi, Song } from '../api/contract';
import { LibraryCacheStore } from '../state/libraryCache';
import { usePaginatedSongList } from '../state/paginatedSongs';
import { PlaybackStatus } from '../state/player';
import { SongListSection } from '../components/SongListSection';
import { AuthGate } from './AuthGate';
import { ActiveListBinding } from './types';

const DEFAULT_FAVORITES_POLL_MS = 15_000;
const RESUME_COALESCE_WINDOW_MS = 800;

export interface FavoritesViewProps {
  api: DesktopApi;
  sessionId: string | null;
  displayName: string | null;
  downloading: boolean;
  libraryCache: LibraryCacheStore;
  pollIntervalMs?: number;
  onSongsLoaded: (songs: Song[]) => void;
  onAuthError: (err: ContractError) => void;
  onRequireLogin: () => void;
  onDownloadRequest: (listId: string, mids: string[]) => void;
  onActiveBindingChange: (binding: ActiveListBinding | null) => void;
  playingMid: string | null;
  playbackStatus: PlaybackStatus;
  onPlaySong: (song: Song, listId: string, songs: readonly Song[]) => void;
}

export function FavoritesView({
  api,
  sessionId,
  displayName,
  downloading,
  libraryCache,
  pollIntervalMs = DEFAULT_FAVORITES_POLL_MS,
  onSongsLoaded,
  onAuthError,
  onRequireLogin,
  onDownloadRequest,
  onActiveBindingChange,
  playingMid,
  playbackStatus,
  onPlaySong,
}: FavoritesViewProps) {
  const fetchPage = useCallback(
    (sid: string, cursor?: string) => api.favoritesPage({ sessionId: sid, cursor }),
    [api]
  );

  const fetchCachedPage = useMemo(() => {
    if (!api.libraryCached) {
      return undefined;
    }
    const fn = api.libraryCached.bind(api);
    return (sid: string) => fn({ sessionId: sid, kind: 'favorites' });
  }, [api]);

  const list = usePaginatedSongList({
    sessionId,
    queryKey: 'favorites',
    enabled: Boolean(sessionId),
    fetchPage,
    onSongsLoaded,
    onAuthError,
    cacheStore: libraryCache,
    cacheKind: 'favorites',
    fetchCachedPage,
  });

  const silentRefreshRef = useRef(list.silentRefresh);
  silentRefreshRef.current = list.silentRefresh;

  // Foreground 15s polling (paused when hidden) + coalesced resume refresh on visibilitychange / shiyin-resume / focus.
  useEffect(() => {
    if (!sessionId) {
      return;
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    let lastResumeTriggerAt = 0;

    const triggerResumeRefresh = () => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      const now = Date.now();
      if (now - lastResumeTriggerAt < RESUME_COALESCE_WINDOW_MS) {
        return;
      }
      lastResumeTriggerAt = now;
      void silentRefreshRef.current();
    };

    const stopPolling = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (document.visibilityState === 'hidden' || pollIntervalMs <= 0) {
        return;
      }
      timer = setInterval(() => {
        if (document.visibilityState === 'hidden') {
          stopPolling();
          return;
        }
        void silentRefreshRef.current();
      }, pollIntervalMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopPolling();
      } else {
        triggerResumeRefresh();
        startPolling();
      }
    };

    const handleResumeEvent = () => {
      triggerResumeRefresh();
      startPolling();
    };

    startPolling();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('shiyin-resume', handleResumeEvent);
    window.addEventListener('focus', handleResumeEvent);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('shiyin-resume', handleResumeEvent);
      window.removeEventListener('focus', handleResumeEvent);
    };
  }, [sessionId, pollIntervalMs]);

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
    if (!sessionId) {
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
        title="登录后查看“我喜欢的音乐”"
        description="将读取当前 QQ 音乐账号的红心收藏并支持完整分页浏览，加载列表不触发任何下载，可勾选曲目后一键下载。"
        onLogin={onRequireLogin}
      />
    );
  }

  return (
    <SongListSection
      title="我喜欢的音乐"
      subtitle={displayName ? `${displayName} 的 QQ 音乐收藏` : '当前登录账号收藏'}
      heroVariant="favorites"
      state={list.state}
      currentPageSongs={list.currentPageSongs}
      selectableCount={list.selectableCount}
      unselectableCount={list.unselectableCount}
      orderedSelectedMids={list.orderedSelectedMids}
      isAllLoadedAndSelected={list.isAllLoadedAndSelected}
      downloading={downloading}
      emptyTitle="你的收藏列表目前为空"
      emptyDesc="在 QQ 音乐中点击红心收藏喜欢的歌曲后，可点击上方“刷新”重新读取。"
      onToggleMid={list.toggleMid}
      onSelectAll={() => void list.selectAll()}
      onDeselectAll={list.deselectAll}
      onRefresh={() =>
        void (list.state.allSongs.length === 0 || list.state.error !== null
          ? list.loadInitial()
          : list.silentRefresh())
      }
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
  );
}
