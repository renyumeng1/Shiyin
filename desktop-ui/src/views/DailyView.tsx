import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { ContractError, DesktopApi, Song } from '../api/contract';
import { LibraryCacheStore } from '../state/libraryCache';
import { usePaginatedSongList } from '../state/paginatedSongs';
import { PlaybackStatus } from '../state/player';
import { isValidQQShareUrlHint } from '../utils/format';
import { SongListSection } from '../components/SongListSection';
import { AuthGate } from './AuthGate';
import { ActiveListBinding } from './types';

const RESUME_COALESCE_WINDOW_MS = 800;

export interface DailyViewProps {
  api: DesktopApi;
  sessionId: string | null;
  downloading: boolean;
  libraryCache: LibraryCacheStore;
  onSongsLoaded: (songs: Song[]) => void;
  onAuthError: (err: ContractError) => void;
  onRequireLogin: () => void;
  onDownloadRequest: (listId: string, mids: string[]) => void;
  onActiveBindingChange: (binding: ActiveListBinding | null) => void;
  playingMid: string | null;
  playbackStatus: PlaybackStatus;
  onPlaySong: (song: Song, listId: string, songs: readonly Song[]) => void;
}

export function DailyView({
  api,
  sessionId,
  downloading,
  libraryCache,
  onSongsLoaded,
  onAuthError,
  onRequireLogin,
  onDownloadRequest,
  onActiveBindingChange,
  playingMid,
  playbackStatus,
  onPlaySong,
}: DailyViewProps) {
  const [fallbackInput, setFallbackInput] = useState('');
  const [activeShareUrl, setActiveShareUrl] = useState<string | undefined>(undefined);
  const [showFallbackBar, setShowFallbackBar] = useState(false);
  const [urlHintError, setUrlHintError] = useState<string | null>(null);

  const fetchPage = useCallback(
    (sid: string, cursor?: string) =>
      api.collectionPage({
        sessionId: sid,
        kind: 'daily',
        shareUrl: activeShareUrl,
        cursor,
      }),
    [api, activeShareUrl]
  );

  const fetchCachedPage = useMemo(() => {
    if (!api.libraryCached || activeShareUrl) {
      return undefined;
    }
    const fn = api.libraryCached.bind(api);
    return (sid: string) => fn({ sessionId: sid, kind: 'daily' });
  }, [api, activeShareUrl]);

  const list = usePaginatedSongList({
    sessionId,
    queryKey: `daily:${activeShareUrl ?? 'auto'}`,
    enabled: Boolean(sessionId),
    fetchPage,
    onSongsLoaded,
    onAuthError,
    cacheStore: activeShareUrl ? undefined : libraryCache,
    cacheKind: activeShareUrl ? undefined : 'daily',
    fetchCachedPage,
  });

  const silentRefreshRef = useRef(list.silentRefresh);
  silentRefreshRef.current = list.silentRefresh;

  // Coalesced foreground resume refresh on shiyin-resume / visibilitychange / focus (also catches midnight rollover).
  useEffect(() => {
    if (!sessionId) {
      return;
    }

    let lastTriggerAt = 0;
    const triggerResumeRefresh = () => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      const now = Date.now();
      if (now - lastTriggerAt < RESUME_COALESCE_WINDOW_MS) {
        return;
      }
      lastTriggerAt = now;
      void silentRefreshRef.current();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') {
        triggerResumeRefresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('shiyin-resume', triggerResumeRefresh);
    window.addEventListener('focus', triggerResumeRefresh);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('shiyin-resume', triggerResumeRefresh);
      window.removeEventListener('focus', triggerResumeRefresh);
    };
  }, [sessionId]);

  const handleApplyFallback = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = fallbackInput.trim();
    if (!trimmed) {
      setUrlHintError(null);
      setActiveShareUrl(undefined);
      return;
    }
    if (!isValidQQShareUrlHint(trimmed)) {
      setUrlHintError('请输入有效的 QQ 音乐分享链接（如 y.qq.com / c6.y.qq.com）。');
      return;
    }
    setUrlHintError(null);
    setActiveShareUrl(trimmed);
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
        title="登录后获取每日推荐"
        description="根据你的 QQ 音乐听歌口味生成每日推荐歌单，勾选喜欢的单曲后下载。"
        onLogin={onRequireLogin}
      />
    );
  }

  return (
    <SongListSection
      title="每日推荐"
      subtitle="根据当前 QQ 音乐账号实时生成 · 勾选后下载"
      heroVariant="daily"
      heroExtra={
        <div style={{ marginTop: 6 }}>
          {!showFallbackBar ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 0 }}
              onClick={() => setShowFallbackBar(true)}
            >
              <Link2 size={14} />
              <span>使用每日推荐备用链接</span>
            </button>
          ) : (
            <form onSubmit={handleApplyFallback} className="inline-input-bar" style={{ marginTop: 6 }}>
              <input
                type="url"
                className="inline-text-input"
                value={fallbackInput}
                onChange={(e) => setFallbackInput(e.target.value)}
                placeholder="粘贴 QQ 音乐每日推荐分享链接（可选兜底）..."
                aria-label="每日推荐备用链接"
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                应用链接
              </button>
              {activeShareUrl && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setFallbackInput('');
                    setActiveShareUrl(undefined);
                    setUrlHintError(null);
                  }}
                >
                  恢复默认
                </button>
              )}
            </form>
          )}
          {urlHintError && (
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--accent-crimson)' }}>
              {urlHintError}
            </div>
          )}
        </div>
      }
      state={list.state}
      currentPageSongs={list.currentPageSongs}
      selectableCount={list.selectableCount}
      unselectableCount={list.unselectableCount}
      orderedSelectedMids={list.orderedSelectedMids}
      isAllLoadedAndSelected={list.isAllLoadedAndSelected}
      downloading={downloading}
      emptyTitle="未获取到今日推荐曲目"
      emptyDesc="可点击“刷新”重试，或在上方填入 QQ 音乐每日推荐备用分享链接。"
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
