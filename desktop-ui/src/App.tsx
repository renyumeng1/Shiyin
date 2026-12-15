import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CalendarDays,
  ChevronDown,
  FolderOpen,
  Heart,
  Info,
  ListMusic,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  UserRoundCheck,
  X,
} from 'lucide-react';
import shiyinIcon from './assets/shiyin.png';
import {
  ContractError,
  DesktopApi,
  Destination,
  Quality,
  Session,
  Task,
  createDesktopApi,
  formatErrorMessage,
  normalizeContractError,
} from './api';
import {
  DEFAULT_CONCURRENCY,
  clampConcurrency,
  useDownloads,
} from './state/downloads';
import { createLibraryCache } from './state/libraryCache';
import { useAudioPlayer } from './state/player';
import { useSessionManager } from './state/session';
import { WindowController, useWindowControls } from './state/windowControls';
import { createRequestId } from './utils/format';
import { BottomDock } from './components/BottomDock';
import { LoginModal } from './components/LoginModal';
import { LyricsOverlay } from './components/LyricsOverlay';
import { UserAvatar } from './components/UserAvatar';
import { WindowControls } from './components/WindowControls';
import { AboutView } from './views/AboutView';
import { DailyView } from './views/DailyView';
import { DownloadsView } from './views/DownloadsView';
import { FavoritesView } from './views/FavoritesView';
import { PlaylistLinkView } from './views/PlaylistLinkView';
import { SearchView } from './views/SearchView';
import { SettingsView, ThemeMode } from './views/SettingsView';
import { ActiveListBinding } from './views/types';

export type NavKey =
  | 'favorites'
  | 'daily'
  | 'search'
  | 'playlist'
  | 'downloads'
  | 'settings'
  | 'about';

interface ToastState {
  message: string;
  tone: 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  autoDismiss?: boolean;
}

interface PendingSubmissionRetry {
  listId: string;
  mids: string[];
  quality: Quality;
  concurrency: number;
  destination: Destination;
  requestId: string;
  error: ContractError;
}

const VALID_QUALITIES = new Set<Quality>([
  'MASTER',
  'ATMOS_2',
  'ATMOS_51',
  'flac',
  '320',
  '128',
  'm4a',
]);

function readSavedTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem('musicdown.ui.theme');
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function readSavedQuality(): Quality {
  try {
    const raw = window.localStorage.getItem('musicdown.ui.quality') as Quality | null;
    return raw && VALID_QUALITIES.has(raw) ? raw : 'flac';
  } catch {
    return 'flac';
  }
}

function readSavedPlayQuality(): Quality {
  try {
    const raw = window.localStorage.getItem('musicdown.ui.playQuality') as Quality | null;
    return raw && VALID_QUALITIES.has(raw) ? raw : '320';
  } catch {
    return '320';
  }
}

function readSavedConcurrency(): number {
  try {
    const raw = window.localStorage.getItem('musicdown.ui.concurrency');
    if (raw === null || raw.trim() === '') {
      return DEFAULT_CONCURRENCY;
    }
    return clampConcurrency(Number(raw));
  } catch {
    return DEFAULT_CONCURRENCY;
  }
}

export interface AppProps {
  api?: DesktopApi;
  windowController?: WindowController;
  audioElement?: HTMLAudioElement;
  favoritesPollIntervalMs?: number;
}

export function App({
  api: injectedApi,
  windowController,
  audioElement,
  favoritesPollIntervalMs,
}: AppProps) {
  const api = useMemo(() => injectedApi ?? createDesktopApi(), [injectedApi]);
  const isAndroid = api.mode === 'android';
  const supportsPlayQuality = api.mode !== 'tauri';
  const supportsLyrics = Boolean(api.lyricsGet);
  const win = useWindowControls(windowController);

  const [nav, setNav] = useState<NavKey>('favorites');
  const [theme, setTheme] = useState<ThemeMode>(readSavedTheme);
  const [quality, setQuality] = useState<Quality>(readSavedQuality);
  const [playQuality, setPlayQuality] = useState<Quality>(readSavedPlayQuality);
  const [concurrency, setConcurrency] = useState<number>(readSavedConcurrency);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchTriggerId, setSearchTriggerId] = useState(0);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [activeBinding, setActiveBinding] = useState<ActiveListBinding | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingRetry, setPendingRetry] = useState<PendingSubmissionRetry | null>(
    null
  );

  const libraryCache = useMemo(() => createLibraryCache(), []);
  const accountWrapRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userPickedDestinationRef = useRef(false);
  const lyricsOpenRef = useRef(false);
  lyricsOpenRef.current = lyricsOpen;

  const showToast = useCallback((next: ToastState) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(next);
    if (next.autoDismiss !== false) {
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
      }, 4500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('musicdown.ui.theme', theme);
    } catch {
      // Ignore storage errors in restricted WebViews.
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.platform = isAndroid ? 'android' : 'desktop';
  }, [isAndroid]);

  const handleQualityChange = useCallback((nextQuality: Quality) => {
    setQuality(nextQuality);
    try {
      window.localStorage.setItem('musicdown.ui.quality', nextQuality);
    } catch {
      // Ignore storage errors in restricted WebViews.
    }
  }, []);

  const handlePlayQualityChange = useCallback((nextQuality: Quality) => {
    setPlayQuality(nextQuality);
    try {
      window.localStorage.setItem('musicdown.ui.playQuality', nextQuality);
    } catch {
      // Ignore storage errors in restricted WebViews.
    }
  }, []);

  // Android startup destination restore: user manual selection strictly takes priority.
  useEffect(() => {
    if (!api.destinationRestore) {
      return;
    }
    let cancelled = false;
    void api
      .destinationRestore()
      .then((restored) => {
        if (cancelled || userPickedDestinationRef.current || !restored) {
          return;
        }
        setDestination((prev) => prev ?? restored);
      })
      .catch(() => {
        // Non-fatal: user can manually choose a save folder at any time.
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  // Android system back key handler: closes open lyrics overlay and returns true, otherwise false.
  useEffect(() => {
    const handleAndroidBack = (): boolean => {
      if (lyricsOpenRef.current) {
        lyricsOpenRef.current = false;
        setLyricsOpen(false);
        return true;
      }
      return false;
    };
    window.__shiyinBack = handleAndroidBack;
    return () => {
      if (window.__shiyinBack === handleAndroidBack) {
        delete window.__shiyinBack;
      }
    };
  }, []);

  const handleConcurrencyChange = useCallback((nextValue: number) => {
    const safe = clampConcurrency(nextValue);
    setConcurrency(safe);
    try {
      window.localStorage.setItem('musicdown.ui.concurrency', String(safe));
    } catch {
      // Ignore storage errors in restricted WebViews.
    }
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) {
      return;
    }
    const onOutside = (e: MouseEvent) => {
      if (
        accountWrapRef.current &&
        !accountWrapRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [accountMenuOpen]);

  const sessionMgr = useSessionManager(api);

  const {
    handleAuthExpired,
    applySession,
    signOut,
    rememberSongs,
    sessionId,
  } = sessionMgr;

  const handleAuthError = useCallback(
    (err: ContractError) => {
      handleAuthExpired(err);
      showToast({
        message: formatErrorMessage(err),
        tone: 'error',
        actionLabel: '重新登录',
        onAction: () => setLoginModalOpen(true),
      });
    },
    [handleAuthExpired, showToast]
  );

  const downloads = useDownloads({
    api,
    sessionId,
    onAuthError: handleAuthError,
  });
  const { startDownload, retryFailedTasks, clearFinished } = downloads;

  const player = useAudioPlayer({
    api,
    sessionId,
    playQuality,
    audioElement,
    onAuthError: handleAuthError,
    onFeedback: showToast,
  });
  const { playFromList, stopAndClear } = player;

  // Close lyrics overlay if playback stops or session signs out.
  useEffect(() => {
    if (!player.currentSong || !sessionId) {
      setLyricsOpen(false);
    }
  }, [player.currentSong, sessionId]);

  const handlePlaySong = useCallback(
    (song: Parameters<typeof playFromList>[0], listId: string, songs: readonly Parameters<typeof playFromList>[0][]) => {
      void playFromList(song, listId, songs);
    },
    [playFromList]
  );

  // Clear pending submission retry & stale library caches when session changes or signs out.
  const prevSessionIdRef = useRef<string | null>(sessionId);
  useEffect(() => {
    setPendingRetry(null);
    if (prevSessionIdRef.current !== sessionId) {
      if (prevSessionIdRef.current) {
        libraryCache.clearSession(prevSessionIdRef.current);
      }
      if (!sessionId) {
        libraryCache.clearAll();
      }
      prevSessionIdRef.current = sessionId;
    }
  }, [sessionId, libraryCache]);

  const openLoginModal = useCallback(() => {
    setLoginModalOpen(true);
  }, []);

  // Clear bottom dock list binding when navigating to non-list views,
  // and dismiss "查看进度" toast once already on downloads view.
  useEffect(() => {
    if (nav === 'downloads' || nav === 'settings' || nav === 'about') {
      setActiveBinding(null);
    }
    if (nav === 'downloads') {
      setToast((prev) => (prev?.actionLabel === '查看进度' ? null : prev));
    }
  }, [nav]);

  const chooseDestination = useCallback(async (): Promise<Destination | null> => {
    try {
      const picked = await api.destinationChoose();
      if (picked) {
        userPickedDestinationRef.current = true;
        setDestination(picked);
        showToast({
          message: `已设置保存目录：${picked.displayPath}`,
          tone: 'info',
        });
      }
      return picked;
    } catch (rawError) {
      const err = normalizeContractError(rawError);
      showToast({
        message: formatErrorMessage(err),
        tone: 'error',
      });
      return null;
    }
  }, [api, showToast]);

  const executeDownload = useCallback(
    async (
      listId: string,
      mids: readonly string[],
      dest: Destination,
      requestId: string,
      overrideQuality?: Quality,
      overrideConcurrency?: number
    ) => {
      const effectiveQuality = overrideQuality ?? quality;
      const effectiveConcurrency = clampConcurrency(
        overrideConcurrency ?? concurrency
      );
      const validMids = Array.from(
        new Set(mids.map((m) => m.trim()).filter((m) => m.length > 0))
      );
      // Contract guard: empty selection / empty MID never calls download_start.
      if (validMids.length === 0) {
        return;
      }
      try {
        const result = await startDownload({
          listId,
          selectedMids: validMids,
          quality: effectiveQuality,
          destinationId: dest.destinationId,
          concurrency: effectiveConcurrency,
          requestId,
        });
        setPendingRetry((prev) =>
          prev?.requestId === requestId ? null : prev
        );
        if (result.tasks.length > 0) {
          showToast({
            message: `已创建 ${result.tasks.length} 个下载任务（并发 ${effectiveConcurrency}）`,
            tone: 'info',
            actionLabel: '查看进度',
            onAction: () => setNav('downloads'),
          });
        }
      } catch (rawError) {
        const err = normalizeContractError(rawError);
        if (err.retryable) {
          // Contract rule (58d78fb): 下载提交响应丢失时重用原 requestId 与一致参数。
          setPendingRetry({
            listId,
            mids: validMids,
            quality: effectiveQuality,
            concurrency: effectiveConcurrency,
            destination: dest,
            requestId,
            error: err,
          });
        }
        showToast({
          message: formatErrorMessage(err),
          tone: 'error',
          actionLabel: err.retryable ? '重试提交' : undefined,
          onAction: err.retryable
            ? () =>
                void executeDownload(
                  listId,
                  validMids,
                  dest,
                  requestId,
                  effectiveQuality,
                  effectiveConcurrency
                )
            : undefined,
        });
      }
    },
    [startDownload, quality, concurrency, showToast]
  );

  const handleRetryFailedTasks = useCallback(
    async (failedTasks: Task[]) => {
      try {
        const results = await retryFailedTasks(failedTasks, { concurrency });
        const createdCount = results.reduce(
          (sum, r) => sum + r.tasks.length,
          0
        );
        if (createdCount > 0) {
          showToast({
            message: `已使用新请求重新提交 ${createdCount} 首失败曲目，原批次结果已保留。`,
            tone: 'info',
          });
        }
      } catch (rawError) {
        const err = normalizeContractError(rawError);
        showToast({
          message: formatErrorMessage(err),
          tone: 'error',
        });
      }
    },
    [retryFailedTasks, concurrency, showToast]
  );

  const handleDownloadRequest = useCallback(
    async (listId: string, mids: string[]) => {
      // Deduplicate & freeze selectedMids at click time.
      const frozen = Array.from(
        new Set(mids.map((m) => m.trim()).filter((m) => m.length > 0))
      );
      if (frozen.length === 0) {
        return;
      }

      let activeDest = destination;
      if (!activeDest) {
        activeDest = await chooseDestination();
        if (!activeDest) {
          showToast({
            message: '未选择保存目录，已取消本次下载。',
            tone: 'info',
          });
          return;
        }
      }

      const requestId = createRequestId();
      await executeDownload(listId, frozen, activeDest, requestId);
    },
    [chooseDestination, destination, executeDownload, showToast]
  );

  const handleHeaderSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchKeyword.trim();
    if (!trimmed) {
      setNav('search');
      return;
    }
    setNav('search');
    setSearchTriggerId((prev) => prev + 1);
  };

  const handleClearFinishedDownloads = useCallback(async () => {
    try {
      const result = await clearFinished();
      if (result.removedIds.length > 0) {
        showToast({
          message: `已清空 ${result.removedIds.length} 条已结束记录，本地歌曲文件已保留。`,
          tone: 'info',
        });
      } else {
        showToast({
          message: '当前没有可清空的已结束记录（本地歌曲文件与进行中任务均保留）。',
          tone: 'info',
        });
      }
    } catch (rawError) {
      const err = normalizeContractError(rawError);
      showToast({
        message: formatErrorMessage(err),
        tone: 'error',
      });
    }
  }, [clearFinished, showToast]);

  const handleSignedIn = useCallback(
    (nextSession: Session) => {
      setLyricsOpen(false);
      stopAndClear();
      libraryCache.clearAll();
      applySession(nextSession);
      setLoginModalOpen(false);
      showToast({
        message: nextSession.displayName
          ? `已登录：${nextSession.displayName}`
          : '账号登录成功',
        tone: 'info',
      });
    },
    [applySession, libraryCache, stopAndClear, showToast]
  );

  const handleSignOut = useCallback(async () => {
    setAccountMenuOpen(false);
    setLyricsOpen(false);
    stopAndClear();
    libraryCache.clearAll();
    await signOut();
    showToast({
      message: '已退出当前账号并清空本地会话视图。',
      tone: 'info',
    });
  }, [libraryCache, signOut, stopAndClear, showToast]);

  const triggerDownloadRequest = useCallback(
    (listId: string, mids: string[]) => {
      void handleDownloadRequest(listId, mids);
    },
    [handleDownloadRequest]
  );

  const displayAccountName =
    sessionMgr.session.displayName?.trim() || 'QQ 音乐用户';

  return (
    <div
      className="app-shell"
      data-platform={isAndroid ? 'android' : 'desktop'}
      data-maximized={win.isMaximized ? 'true' : 'false'}
      data-focused={win.isFocused ? 'true' : 'false'}
    >
      <aside className="sidebar" aria-label="主导航">
        <div
          className="brand-header"
          data-window-drag-region={isAndroid ? undefined : 'true'}
          onMouseDown={isAndroid ? undefined : win.handleDragMouseDown}
        >
          <img
            src={shiyinIcon}
            alt="拾音"
            className="brand-logo-img"
            draggable={false}
          />
          <div className="brand-name-wrap">
            <span className="brand-name">拾音</span>
            <span className="brand-sub">QQ音乐下载器</span>
          </div>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">我的音乐</div>
          <nav className="nav-list" aria-label="我的音乐导航">
            <button
              type="button"
              className={`nav-item ${nav === 'favorites' ? 'active' : ''}`}
              aria-current={nav === 'favorites' ? 'page' : undefined}
              onClick={() => setNav('favorites')}
            >
              <Heart size={17} />
              <span className="nav-item-label">我喜欢的音乐</span>
              <span className="nav-item-short" aria-hidden="true">喜欢</span>
            </button>
            <button
              type="button"
              className={`nav-item ${nav === 'daily' ? 'active' : ''}`}
              aria-current={nav === 'daily' ? 'page' : undefined}
              onClick={() => setNav('daily')}
            >
              <CalendarDays size={17} />
              <span className="nav-item-label">每日推荐</span>
              <span className="nav-item-short" aria-hidden="true">日推</span>
            </button>
          </nav>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">曲库发现</div>
          <nav className="nav-list" aria-label="曲库发现导航">
            <button
              type="button"
              className={`nav-item ${nav === 'search' ? 'active' : ''}`}
              aria-current={nav === 'search' ? 'page' : undefined}
              onClick={() => setNav('search')}
            >
              <Search size={17} />
              <span className="nav-item-label">搜索曲库</span>
              <span className="nav-item-short" aria-hidden="true">搜索</span>
            </button>
            <button
              type="button"
              className={`nav-item ${nav === 'playlist' ? 'active' : ''}`}
              aria-current={nav === 'playlist' ? 'page' : undefined}
              onClick={() => setNav('playlist')}
            >
              <ListMusic size={17} />
              <span className="nav-item-label">歌单与链接</span>
              <span className="nav-item-short" aria-hidden="true">歌单</span>
            </button>
          </nav>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">任务与工具</div>
          <nav className="nav-list" aria-label="任务与工具导航">
            <button
              type="button"
              className={`nav-item ${nav === 'downloads' ? 'active' : ''}`}
              aria-current={nav === 'downloads' ? 'page' : undefined}
              onClick={() => setNav('downloads')}
            >
              <ArrowDownToLine size={17} />
              <span className="nav-item-label">下载中心</span>
              <span className="nav-item-short" aria-hidden="true">下载</span>
              {downloads.stats.total > 0 && (
                <span className="nav-badge" data-testid="nav-downloads-badge">
                  {downloads.stats.active > 0
                    ? downloads.stats.active
                    : downloads.stats.total}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`nav-item ${nav === 'settings' ? 'active' : ''}`}
              aria-current={nav === 'settings' ? 'page' : undefined}
              onClick={() => setNav('settings')}
            >
              <SlidersHorizontal size={17} />
              <span className="nav-item-label">下载设置</span>
              <span className="nav-item-short" aria-hidden="true">设置</span>
            </button>
            <button
              type="button"
              className={`nav-item ${nav === 'about' ? 'active' : ''}`}
              aria-current={nav === 'about' ? 'page' : undefined}
              onClick={() => setNav('about')}
            >
              <Info size={17} />
              <span className="nav-item-label">关于</span>
              <span className="nav-item-short" aria-hidden="true">关于</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-dir-card"
            onClick={() => void chooseDestination()}
            title={destination ? destination.displayPath : '点击选择下载保存目录'}
          >
            <span className="sidebar-dir-label">
              <FolderOpen size={13} />
              <span>下载保存位置</span>
            </span>
            <span className="sidebar-dir-path">
              {destination ? destination.displayPath : '未设置 · 点击选择目录'}
            </span>
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header
          className="top-header"
          data-window-drag-region={isAndroid ? undefined : 'true'}
          onMouseDown={isAndroid ? undefined : win.handleDragMouseDown}
        >
          <img
            src={shiyinIcon}
            alt=""
            aria-hidden="true"
            className="mobile-header-logo"
            draggable={false}
          />
          <form
            className="header-search-form"
            data-no-drag="true"
            onSubmit={handleHeaderSearch}
          >
            <Search size={15} className="header-search-icon" />
            <input
              type="search"
              className="header-search-input"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="搜索单曲、歌手、专辑或歌单..."
              aria-label="全局曲库搜索"
            />
            {searchKeyword && (
              <button
                type="button"
                className="header-search-clear"
                aria-label="清空搜索词"
                onClick={() => setSearchKeyword('')}
              >
                <X size={13} />
              </button>
            )}
          </form>

          <div
            className="header-drag-spacer"
            aria-hidden="true"
            data-testid="titlebar-drag-spacer"
          />

          <div className="header-actions">
            {api.mode === 'preview' && (
              <span
                className="preview-pill"
                title="当前运行在浏览器预览环境，使用合约模拟数据"
              >
                界面预览模式
              </span>
            )}

            <button
              type="button"
              className="icon-btn"
              aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
              title={theme === 'dark' ? '切换浅色纯净主题' : '切换深色剧场主题'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              data-testid="theme-toggle-btn"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {sessionMgr.session.state === 'signedIn' ? (
              <div className="account-menu-wrap" ref={accountWrapRef} data-no-drag="true">
                <button
                  type="button"
                  className="account-pill"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  data-testid="account-pill"
                >
                  <UserAvatar
                    avatarUrl={sessionMgr.session.avatarUrl}
                    displayName={displayAccountName}
                    size="sm"
                  />
                  <span className="account-name" title={displayAccountName}>
                    {displayAccountName}
                  </span>
                  <ChevronDown size={14} color="var(--text-muted)" />
                </button>

                {accountMenuOpen && (
                  <div className="account-popover" role="menu">
                    <div className="account-popover-header">
                      <UserAvatar
                        avatarUrl={sessionMgr.session.avatarUrl}
                        displayName={displayAccountName}
                        size="md"
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="account-popover-name" title={displayAccountName}>
                          {displayAccountName}
                        </div>
                        <div className="account-popover-status">
                          <UserRoundCheck
                            size={12}
                            style={{ verticalAlign: '-2px', marginRight: 4 }}
                          />
                          会话有效
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-menu-item"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setLoginModalOpen(true);
                      }}
                    >
                      <RefreshCw size={14} />
                      <span>切换账号</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-menu-item danger"
                      onClick={() => void handleSignOut()}
                    >
                      <LogOut size={14} />
                      <span>退出登录</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setLoginModalOpen(true)}
                data-testid="header-login-btn"
              >
                <LogIn size={14} />
                <span>登录 QQ 音乐</span>
              </button>
            )}

            {!isAndroid && (
              <>
                <span className="titlebar-divider" aria-hidden="true" />

                <WindowControls
                  isMaximized={win.isMaximized}
                  isFocused={win.isFocused}
                  onMinimize={() => void win.minimize()}
                  onToggleMaximize={() => void win.toggleMaximize()}
                  onClose={() => void win.close()}
                />
              </>
            )}
          </div>
        </header>

        {pendingRetry && (
          <div
            className="retry-submission-bar"
            role="alert"
            data-testid="pending-retry-banner"
          >
            <div className="status-banner-left">
              <AlertCircle size={16} color="var(--accent-crimson)" />
              <span>
                下载请求未确认（{pendingRetry.mids.length} 首）：
                {formatErrorMessage(pendingRetry.error)}
              </span>
            </div>
            <div className="status-banner-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={downloads.starting}
                onClick={() =>
                  void executeDownload(
                    pendingRetry.listId,
                    pendingRetry.mids,
                    pendingRetry.destination,
                    pendingRetry.requestId,
                    pendingRetry.quality,
                    pendingRetry.concurrency
                  )
                }
                data-testid="retry-submission-btn"
              >
                <RotateCcw size={13} />
                <span>重试提交</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPendingRetry(null)}
              >
                忽略
              </button>
            </div>
          </div>
        )}

        <main className="main-scroll">
          {nav === 'favorites' && (
            <FavoritesView
              api={api}
              sessionId={sessionId}
              displayName={sessionMgr.session.displayName}
              downloading={downloads.starting}
              libraryCache={libraryCache}
              pollIntervalMs={favoritesPollIntervalMs}
              onSongsLoaded={rememberSongs}
              onAuthError={handleAuthError}
              onRequireLogin={openLoginModal}
              onDownloadRequest={triggerDownloadRequest}
              onActiveBindingChange={setActiveBinding}
              playingMid={player.currentSong?.mid ?? null}
              playbackStatus={player.status}
              onPlaySong={handlePlaySong}
            />
          )}

          {nav === 'daily' && (
            <DailyView
              api={api}
              sessionId={sessionId}
              downloading={downloads.starting}
              libraryCache={libraryCache}
              onSongsLoaded={rememberSongs}
              onAuthError={handleAuthError}
              onRequireLogin={openLoginModal}
              onDownloadRequest={triggerDownloadRequest}
              onActiveBindingChange={setActiveBinding}
              playingMid={player.currentSong?.mid ?? null}
              playbackStatus={player.status}
              onPlaySong={handlePlaySong}
            />
          )}

          {nav === 'search' && (
            <SearchView
              api={api}
              sessionId={sessionId}
              keyword={searchKeyword}
              searchTriggerId={searchTriggerId}
              downloading={downloads.starting}
              onKeywordChange={setSearchKeyword}
              onSongsLoaded={rememberSongs}
              onAuthError={handleAuthError}
              onRequireLogin={openLoginModal}
              onDownloadRequest={triggerDownloadRequest}
              onActiveBindingChange={setActiveBinding}
              playingMid={player.currentSong?.mid ?? null}
              playbackStatus={player.status}
              onPlaySong={handlePlaySong}
            />
          )}

          {nav === 'playlist' && (
            <PlaylistLinkView
              api={api}
              sessionId={sessionId}
              downloading={downloads.starting}
              onSongsLoaded={rememberSongs}
              onAuthError={handleAuthError}
              onRequireLogin={openLoginModal}
              onDownloadRequest={triggerDownloadRequest}
              onActiveBindingChange={setActiveBinding}
              playingMid={player.currentSong?.mid ?? null}
              playbackStatus={player.status}
              onPlaySong={handlePlaySong}
            />
          )}

          {nav === 'downloads' && (
            <DownloadsView
              tasks={downloads.tasks}
              retryableFailedTasks={downloads.retryableFailedTasks}
              concurrency={concurrency}
              stats={downloads.stats}
              syncing={downloads.syncing}
              retrying={downloads.starting}
              clearing={downloads.clearing}
              canClearFinished={downloads.canClearFinished}
              watchError={downloads.watchError}
              songCache={sessionMgr.songCache}
              signedIn={Boolean(sessionId)}
              canRetryTask={downloads.canRetryTask}
              onRetryFailedTasks={(failed) => void handleRetryFailedTasks(failed)}
              onClearFinished={() => void handleClearFinishedDownloads()}
              onReconnect={() => void downloads.reconnect()}
              onOpenSettings={() => setNav('settings')}
              onRequireLogin={openLoginModal}
            />
          )}

          {nav === 'settings' && (
            <SettingsView
              quality={quality}
              playQuality={playQuality}
              supportsPlayQuality={supportsPlayQuality}
              concurrency={concurrency}
              destination={destination}
              theme={theme}
              onQualityChange={handleQualityChange}
              onPlayQualityChange={handlePlayQualityChange}
              onConcurrencyChange={handleConcurrencyChange}
              onChooseDestination={() => void chooseDestination()}
              onThemeChange={setTheme}
            />
          )}

          {nav === 'about' && <AboutView isAndroid={isAndroid} />}
        </main>
      </div>

      <BottomDock
        selectedSongs={activeBinding?.selectedSongs ?? []}
        selectedCount={activeBinding?.selectedCount ?? 0}
        hasActiveSongList={Boolean(activeBinding)}
        isPreviewMode={api.mode === 'preview'}
        supportsPlayQuality={supportsPlayQuality}
        supportsLyrics={supportsLyrics}
        quality={quality}
        playQuality={playQuality}
        destination={destination}
        downloadingCount={downloads.stats.downloading + downloads.stats.processing}
        queuedCount={downloads.stats.queued}
        downloading={downloads.starting}
        selectingAll={activeBinding?.selectingAll ?? false}
        player={player}
        onQualityChange={handleQualityChange}
        onPlayQualityChange={handlePlayQualityChange}
        onOpenLyrics={() => {
          if (supportsLyrics && player.currentSong) {
            setLyricsOpen(true);
          }
        }}
        onChooseDestination={() => void chooseDestination()}
        onClearSelection={() => activeBinding?.onClearSelection()}
        onDownloadSelected={() => activeBinding?.onDownloadSelected()}
        onOpenDownloads={() => setNav('downloads')}
      />

      {supportsLyrics && (
        <LyricsOverlay
          open={lyricsOpen}
          api={api}
          sessionId={sessionId}
          player={player}
          playQuality={playQuality}
          onPlayQualityChange={handlePlayQualityChange}
          onAuthError={handleAuthError}
          onClose={() => setLyricsOpen(false)}
        />
      )}

      <LoginModal
        open={loginModalOpen}
        api={api}
        onClose={() => setLoginModalOpen(false)}
        onSignedIn={handleSignedIn}
      />

      {toast && (
        <div
          className={`toast-banner ${toast.tone}`}
          role="status"
          aria-live="polite"
        >
          <span style={{ flex: 1 }}>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const action = toast.onAction;
                setToast(null);
                action?.();
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '0 6px' }}
            aria-label="关闭提示"
            onClick={() => setToast(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
