import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ContractError,
  LibraryCacheKind,
  Page,
  Song,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import {
  CachedLibrarySnapshot,
  LibraryCacheStore,
  getLocalDayKey,
} from './libraryCache';

export function isSelectableSong(song: Pick<Song, 'mid'>): boolean {
  return typeof song.mid === 'string' && song.mid.trim().length > 0;
}

export interface PaginatedSongsState {
  ownerSessionId: string | null;
  listId: string | null;
  pages: Song[][];
  allSongs: Song[];
  total: number | null;
  nextCursor: string | null;
  currentPageIndex: number;
  selectedMids: Set<string>;
  loadingInitial: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  selectingAll: boolean;
  selectAllProgressPages: number;
  hasLoadedOnce: boolean;
  error: ContractError | null;
  failedCursor: string | null;
}

export interface DedupeAppendResult {
  newUniqueItems: Song[];
  allSongs: Song[];
  seenMids: Set<string>;
}

/**
 * Contract rule (58d78fb):
 * 实际收藏中存在有标题但没有 MID 的记录。保留原始顺序与总数，
 * 这些记录返回 mid: "" 和 qualities: []，按列表位置区分，不可勾选，全选时跳过。
 * 其他歌曲按非空 MID 首次出现顺序去重。
 */
export function appendDeduplicatedSongs(
  existingSongs: Song[],
  incomingItems: Song[]
): DedupeAppendResult {
  const seenMids = new Set<string>();
  for (const song of existingSongs) {
    if (isSelectableSong(song)) {
      seenMids.add(song.mid);
    }
  }

  const newUniqueItems: Song[] = [];
  for (const item of incomingItems) {
    if (!isSelectableSong(item)) {
      // Preserve empty-MID entries in original order without deduplicating them against each other.
      newUniqueItems.push(item);
      continue;
    }
    if (!seenMids.has(item.mid)) {
      seenMids.add(item.mid);
      newUniqueItems.push(item);
    }
  }

  return {
    newUniqueItems,
    allSongs:
      newUniqueItems.length > 0
        ? [...existingSongs, ...newUniqueItems]
        : existingSongs,
    seenMids,
  };
}

export function createInitialPaginatedState(): PaginatedSongsState {
  return {
    ownerSessionId: null,
    listId: null,
    pages: [],
    allSongs: [],
    total: null,
    nextCursor: null,
    currentPageIndex: 0,
    selectedMids: new Set<string>(),
    loadingInitial: false,
    loadingMore: false,
    refreshing: false,
    selectingAll: false,
    selectAllProgressPages: 0,
    hasLoadedOnce: false,
    error: null,
    failedCursor: null,
  };
}

function songListsEqual(a: readonly Song[], b: readonly Song[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].mid !== b[i].mid ||
      a[i].title !== b[i].title ||
      a[i].coverUrl !== b[i].coverUrl
    ) {
      return false;
    }
  }
  return true;
}

export interface UsePaginatedSongListOptions {
  sessionId: string | null;
  queryKey: string;
  enabled: boolean;
  fetchPage: (sessionId: string, cursor?: string) => Promise<Page<Song>>;
  onSongsLoaded?: (songs: Song[]) => void;
  onAuthError?: (error: ContractError) => void;
  cacheStore?: LibraryCacheStore;
  cacheKind?: LibraryCacheKind;
  fetchCachedPage?: (sessionId: string) => Promise<Page<Song> | null>;
}

export function usePaginatedSongList({
  sessionId,
  queryKey,
  enabled,
  fetchPage,
  onSongsLoaded,
  onAuthError,
  cacheStore,
  cacheKind,
  fetchCachedPage,
}: UsePaginatedSongListOptions) {
  const [state, setState] = useState<PaginatedSongsState>(() => {
    if (enabled && sessionId && cacheStore && cacheKind) {
      const cached = cacheStore.get(sessionId, cacheKind);
      if (cached) {
        const isDailyCrossDay =
          cacheKind === 'daily' && cached.dayKey !== getLocalDayKey();
        if (!isDailyCrossDay) {
          return {
            ownerSessionId: sessionId,
            listId: cached.listId,
            pages: cached.pages,
            allSongs: cached.allSongs,
            total: cached.total,
            nextCursor: cached.nextCursor,
            currentPageIndex: Math.min(
              cached.currentPageIndex,
              Math.max(0, cached.pages.length - 1)
            ),
            selectedMids: new Set(cached.selectedMids),
            loadingInitial: false,
            loadingMore: false,
            refreshing: false,
            selectingAll: false,
            selectAllProgressPages: 0,
            hasLoadedOnce: true,
            error: null,
            failedCursor: null,
          };
        }
      }
    }
    return createInitialPaginatedState();
  });

  const stateRef = useRef<PaginatedSongsState>(state);
  stateRef.current = state;

  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;

  const fetchCachedPageRef = useRef(fetchCachedPage);
  fetchCachedPageRef.current = fetchCachedPage;

  const onSongsLoadedRef = useRef(onSongsLoaded);
  onSongsLoadedRef.current = onSongsLoaded;

  const onAuthErrorRef = useRef(onAuthError);
  onAuthErrorRef.current = onAuthError;

  const cacheStoreRef = useRef(cacheStore);
  cacheStoreRef.current = cacheStore;

  const cacheKindRef = useRef(cacheKind);
  cacheKindRef.current = cacheKind;

  const sessionIdRef = useRef<string | null>(sessionId);
  sessionIdRef.current = sessionId;

  const loadGenRef = useRef(0);
  const selectAllGenRef = useRef(0);
  const lastClickedMidRef = useRef<string | null>(null);
  const dayKeyRef = useRef<string>(getLocalDayKey());
  const dataSourceRef = useRef<'none' | 'disk_cache' | 'live'>('none');

  // Coalescing refs for silent background refreshes.
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);

  const persistSnapshot = useCallback(
    (
      activeSessionId: string,
      next: PaginatedSongsState,
      source: 'disk_cache' | 'live'
    ) => {
      const store = cacheStoreRef.current;
      const kind = cacheKindRef.current;
      if (!store || !kind) {
        return;
      }
      if (!next.listId || next.allSongs.length === 0) {
        store.remove(activeSessionId, kind);
        return;
      }
      const snapshot: CachedLibrarySnapshot = {
        sessionId: activeSessionId,
        kind,
        dayKey: dayKeyRef.current,
        listId: next.listId,
        pages: next.pages,
        allSongs: next.allSongs,
        total: next.total,
        nextCursor: next.nextCursor,
        currentPageIndex: next.currentPageIndex,
        selectedMids: Array.from(next.selectedMids),
        source,
        updatedAt: Date.now(),
      };
      store.set(snapshot);
    },
    []
  );

  // Keep in-memory cache synced with pagination/selection updates while mounted,
  // strictly guarded so an outgoing session's state is NEVER written under a new session's key.
  useEffect(() => {
    if (
      !sessionId ||
      !cacheStore ||
      !cacheKind ||
      state.ownerSessionId !== sessionId ||
      !state.listId ||
      state.allSongs.length === 0
    ) {
      return;
    }
    const source = dataSourceRef.current === 'disk_cache' ? 'disk_cache' : 'live';
    persistSnapshot(sessionId, state, source);
  }, [
    sessionId,
    cacheStore,
    cacheKind,
    state.ownerSessionId,
    state.listId,
    state.pages,
    state.allSongs,
    state.total,
    state.nextCursor,
    state.currentPageIndex,
    state.selectedMids,
    persistSnapshot,
  ]);

  const resetList = useCallback(() => {
    loadGenRef.current += 1;
    selectAllGenRef.current += 1;
    lastClickedMidRef.current = null;
    refreshInFlightRef.current = null;
    refreshQueuedRef.current = false;
    dataSourceRef.current = 'none';
    setState(createInitialPaginatedState());
  }, []);

  /**
   * Silent non-disruptive refresh:
   * - Coalesces concurrent triggers into one in-flight call (+ at most one queued follow-up).
   * - Never flashes empty loading state.
   * - Preserves user's selection, currentPageIndex, loaded multi-page depth (re-syncing pages 2..K if listId changed), and playback.
   * - Handles Daily midnight rollover cleanly.
   */
  const silentRefresh = useCallback(async (): Promise<void> => {
    const activeSessionId = sessionIdRef.current;
    if (!activeSessionId) {
      return;
    }

    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }

    const currentSnapshot = stateRef.current;
    if (
      currentSnapshot.loadingInitial ||
      currentSnapshot.loadingMore ||
      currentSnapshot.selectingAll
    ) {
      return;
    }

    const gen = loadGenRef.current;
    const todayKey = getLocalDayKey();
    const isDailyCrossDay =
      cacheKindRef.current === 'daily' && dayKeyRef.current !== todayKey;

    const task = (async () => {
      setState((prev) => (prev.refreshing ? prev : { ...prev, refreshing: true }));

      try {
        const page1 = await fetchPageRef.current(activeSessionId, undefined);
        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return;
        }

        const latest = stateRef.current;
        if (latest.loadingInitial || latest.loadingMore || latest.selectingAll) {
          setState((prev) => ({ ...prev, refreshing: false }));
          return;
        }

        const { newUniqueItems: freshPage1Items } = appendDeduplicatedSongs(
          [],
          page1.items
        );
        const cacheable1 = freshPage1Items.filter(isSelectableSong);
        if (cacheable1.length > 0) {
          onSongsLoadedRef.current?.(cacheable1);
        }

        // Fast no-op path: exact same snapshot & same day & healthy live data -> preserve everything untouched!
        const page1Unchanged =
          !isDailyCrossDay &&
          dataSourceRef.current === 'live' &&
          latest.error === null &&
          latest.failedCursor === null &&
          latest.listId === page1.listId &&
          latest.total === page1.total &&
          (latest.pages.length <= 1 ? latest.nextCursor === page1.nextCursor : true) &&
          songListsEqual(latest.pages[0] ?? [], freshPage1Items);

        if (page1Unchanged) {
          setState((prev) => (prev.refreshing ? { ...prev, refreshing: false } : prev));
          return;
        }

        // Build coherent replacement pages (matching the user's loaded depth K if > 1 and not daily cross-day).
        const desiredPages = isDailyCrossDay ? 1 : Math.max(1, latest.pages.length);
        const newPages: Song[][] = freshPage1Items.length > 0 ? [freshPage1Items] : [];
        let newAllSongs: Song[] = [...freshPage1Items];
        let newTotal: number | null = page1.total;
        let cursor: string | null = page1.nextCursor;

        for (let p = 1; p < desiredPages && cursor; p += 1) {
          const nextPage = await fetchPageRef.current(activeSessionId, cursor);
          if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
            return;
          }
          if (nextPage.listId !== page1.listId) {
            // Snapshot changed mid-refresh; keep existing working view cleanly.
            setState((prev) => ({ ...prev, refreshing: false }));
            return;
          }
          const { newUniqueItems, allSongs } = appendDeduplicatedSongs(
            newAllSongs,
            nextPage.items
          );
          newAllSongs = allSongs;
          if (newUniqueItems.length > 0) {
            newPages.push(newUniqueItems);
            const cacheable = newUniqueItems.filter(isSelectableSong);
            if (cacheable.length > 0) {
              onSongsLoadedRef.current?.(cacheable);
            }
          }
          newTotal = nextPage.total ?? newTotal;
          cursor = nextPage.nextCursor;
        }

        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return;
        }

        dayKeyRef.current = todayKey;
        dataSourceRef.current = 'live';

        setState((prev) => {
          if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
            return prev;
          }
          // Preserve user selections for all songs still present in the coherent refreshed snapshot.
          const validMids = new Set(
            newAllSongs.filter(isSelectableSong).map((s) => s.mid)
          );
          const preservedSelection = new Set<string>();
          if (!isDailyCrossDay) {
            for (const mid of prev.selectedMids) {
              if (validMids.has(mid)) {
                preservedSelection.add(mid);
              }
            }
          }

          const nextPageIndex = isDailyCrossDay
            ? 0
            : Math.min(prev.currentPageIndex, Math.max(0, newPages.length - 1));

          const nextState: PaginatedSongsState = {
            ...prev,
            ownerSessionId: activeSessionId,
            listId: page1.listId,
            pages: newPages,
            allSongs: newAllSongs,
            total: newTotal,
            nextCursor: cursor,
            currentPageIndex: nextPageIndex,
            selectedMids: preservedSelection,
            loadingInitial: false,
            refreshing: false,
            hasLoadedOnce: true,
            error: null,
            failedCursor: null,
          };
          persistSnapshot(activeSessionId, nextState, 'live');
          return nextState;
        });
      } catch (rawError) {
        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return;
        }
        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          onAuthErrorRef.current?.(err);
        }
        // Keep existing cached/loaded songs visible on transient background refresh error.
        setState((prev) => ({
          ...prev,
          refreshing: false,
          error: prev.allSongs.length > 0 ? prev.error : err,
        }));
      }
    })();

    refreshInFlightRef.current = task;
    try {
      await task;
    } finally {
      if (refreshInFlightRef.current === task) {
        refreshInFlightRef.current = null;
      }
      if (refreshQueuedRef.current && sessionIdRef.current === activeSessionId) {
        refreshQueuedRef.current = false;
        void silentRefresh();
      }
    }
  }, [persistSnapshot]);

  const loadInitial = useCallback(
    async (options?: { allowDiskCache?: boolean }) => {
      const activeSessionId = sessionIdRef.current;
      loadGenRef.current += 1;
      selectAllGenRef.current += 1;
      lastClickedMidRef.current = null;
      refreshInFlightRef.current = null;
      refreshQueuedRef.current = false;
      const gen = loadGenRef.current;

      if (!activeSessionId) {
        dataSourceRef.current = 'none';
        setState(createInitialPaginatedState());
        return;
      }

      const allowDiskCache = Boolean(
        options?.allowDiskCache && fetchCachedPageRef.current
      );
      let liveArrived = false;

      dataSourceRef.current = 'none';
      setState({
        ...createInitialPaginatedState(),
        loadingInitial: true,
      });

      // Parallel cold-start disk cache bootstrap (Android):
      // immediately usable for browse/play/download, while strictly guarded so old cache NEVER overwrites newer live data!
      if (allowDiskCache && fetchCachedPageRef.current) {
        void fetchCachedPageRef
          .current(activeSessionId)
          .then((cachedPage) => {
            if (
              liveArrived ||
              loadGenRef.current !== gen ||
              sessionIdRef.current !== activeSessionId ||
              !cachedPage ||
              !cachedPage.listId ||
              cachedPage.items.length === 0
            ) {
              return;
            }
            const { newUniqueItems } = appendDeduplicatedSongs([], cachedPage.items);
            const cacheable = newUniqueItems.filter(isSelectableSong);
            if (cacheable.length > 0) {
              onSongsLoadedRef.current?.(cacheable);
            }
            dayKeyRef.current = getLocalDayKey();
            dataSourceRef.current = 'disk_cache';

            setState((prev) => {
              if (
                liveArrived ||
                loadGenRef.current !== gen ||
                sessionIdRef.current !== activeSessionId
              ) {
                return prev;
              }
              const nextState: PaginatedSongsState = {
                ...prev,
                ownerSessionId: activeSessionId,
                listId: cachedPage.listId,
                pages: newUniqueItems.length > 0 ? [newUniqueItems] : [],
                allSongs: newUniqueItems,
                total: cachedPage.total,
                nextCursor: cachedPage.nextCursor,
                currentPageIndex: 0,
                loadingInitial: false,
                refreshing: true,
                hasLoadedOnce: true,
                error: null,
                failedCursor: null,
              };
              persistSnapshot(activeSessionId, nextState, 'disk_cache');
              return nextState;
            });
          })
          .catch(() => {
            // Disk cache failure is strictly non-fatal; live request handles loading.
          });
      }

      try {
        const page = await fetchPageRef.current(activeSessionId, undefined);
        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return;
        }
        liveArrived = true;

        const { newUniqueItems } = appendDeduplicatedSongs([], page.items);
        const cacheable = newUniqueItems.filter(isSelectableSong);
        if (cacheable.length > 0) {
          onSongsLoadedRef.current?.(cacheable);
        }

        dayKeyRef.current = getLocalDayKey();
        dataSourceRef.current = 'live';

        setState((prev) => {
          if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
            return prev;
          }
          // If user already started selecting songs from disk cache before live returned, preserve valid selections!
          const validMids = new Set(
            newUniqueItems.filter(isSelectableSong).map((s) => s.mid)
          );
          const preservedSelection = new Set<string>();
          for (const mid of prev.selectedMids) {
            if (validMids.has(mid)) {
              preservedSelection.add(mid);
            }
          }

          const nextState: PaginatedSongsState = {
            ownerSessionId: activeSessionId,
            listId: page.listId,
            pages: newUniqueItems.length > 0 ? [newUniqueItems] : [],
            allSongs: newUniqueItems,
            total: page.total,
            nextCursor: page.nextCursor,
            currentPageIndex: 0,
            selectedMids: preservedSelection,
            loadingInitial: false,
            loadingMore: false,
            refreshing: false,
            selectingAll: false,
            selectAllProgressPages: 0,
            hasLoadedOnce: true,
            error: null,
            failedCursor: null,
          };
          persistSnapshot(activeSessionId, nextState, 'live');
          return nextState;
        });
      } catch (rawError) {
        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return;
        }
        liveArrived = true;
        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          onAuthErrorRef.current?.(err);
        }
        setState((prev) => {
          // If disk cache already populated usable songs, keep them visible alongside non-destructive error state.
          if (prev.allSongs.length > 0 && !isAuthError(err)) {
            return {
              ...prev,
              loadingInitial: false,
              refreshing: false,
              error: err,
            };
          }
          return {
            ...createInitialPaginatedState(),
            hasLoadedOnce: true,
            error: err,
            failedCursor: null,
          };
        });
      }
    },
    [persistSnapshot]
  );

  // Automatically hydrate from memory cache + silent refresh, OR cold-start parallel cache + live load.
  useEffect(() => {
    if (!enabled || !sessionId) {
      resetList();
      return;
    }

    const store = cacheStoreRef.current;
    const kind = cacheKindRef.current;
    const cached = store && kind ? store.get(sessionId, kind) : null;
    const todayKey = getLocalDayKey();
    const isValidMemoryCache = Boolean(
      cached && (kind !== 'daily' || cached.dayKey === todayKey)
    );

    if (cached && isValidMemoryCache) {
      loadGenRef.current += 1;
      selectAllGenRef.current += 1;
      refreshInFlightRef.current = null;
      refreshQueuedRef.current = false;
      dayKeyRef.current = cached.dayKey;
      dataSourceRef.current = cached.source;

      const cacheable = cached.allSongs.filter(isSelectableSong);
      if (cacheable.length > 0) {
        onSongsLoadedRef.current?.(cacheable);
      }

      const hydratedState: PaginatedSongsState = {
        ownerSessionId: sessionId,
        listId: cached.listId,
        pages: cached.pages,
        allSongs: cached.allSongs,
        total: cached.total,
        nextCursor: cached.nextCursor,
        currentPageIndex: Math.min(
          cached.currentPageIndex,
          Math.max(0, cached.pages.length - 1)
        ),
        selectedMids: new Set(cached.selectedMids),
        loadingInitial: false,
        loadingMore: false,
        refreshing: false,
        selectingAll: false,
        selectAllProgressPages: 0,
        hasLoadedOnce: true,
        error: null,
        failedCursor: null,
      };
      stateRef.current = hydratedState;
      setState(hydratedState);

      // Immediately run silent background refresh without flashing empty loading!
      void silentRefresh();
      return;
    }

    // Cold start (no valid in-memory cache yet): run parallel disk-cache + live fetch when supported.
    void loadInitial({ allowDiskCache: Boolean(fetchCachedPageRef.current) });
  }, [enabled, sessionId, queryKey, loadInitial, silentRefresh, resetList]);

  const loadNextPage = useCallback(async (navigateToNewPage = true): Promise<boolean> => {
    const current = stateRef.current;
    const activeSessionId = sessionIdRef.current;
    const cursorToFetch = current.failedCursor ?? current.nextCursor;

    if (!activeSessionId || !cursorToFetch || current.loadingInitial || current.loadingMore) {
      return false;
    }

    const gen = loadGenRef.current;
    const expectedListId = current.listId;

    setState((prev) => ({
      ...prev,
      loadingMore: true,
      error: null,
    }));

    try {
      const page = await fetchPageRef.current(activeSessionId, cursorToFetch);
      if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
        return false;
      }

      if (expectedListId && page.listId !== expectedListId) {
        setState((prev) => ({
          ...prev,
          loadingMore: false,
          error: { code: 'STALE_LIST', retryable: true },
          failedCursor: null,
        }));
        return false;
      }

      // Compute deduplicated items synchronously so cache receives Page 2+ songs immediately.
      const precomputed = appendDeduplicatedSongs(stateRef.current.allSongs, page.items);
      const cacheable = precomputed.newUniqueItems.filter(isSelectableSong);
      if (cacheable.length > 0) {
        onSongsLoadedRef.current?.(cacheable);
      }

      setState((prev) => {
        if (loadGenRef.current !== gen) {
          return prev;
        }
        const { newUniqueItems, allSongs } = appendDeduplicatedSongs(
          prev.allSongs,
          page.items
        );
        const nextPages =
          newUniqueItems.length > 0 ? [...prev.pages, newUniqueItems] : prev.pages;
        const nextPageIndex =
          navigateToNewPage && newUniqueItems.length > 0
            ? nextPages.length - 1
            : prev.currentPageIndex;

        return {
          ...prev,
          listId: prev.listId ?? page.listId,
          pages: nextPages,
          allSongs,
          total: page.total ?? prev.total,
          nextCursor: page.nextCursor,
          currentPageIndex: nextPageIndex,
          // Preserve existing selection; newly loaded items remain unselected.
          selectedMids: prev.selectedMids,
          loadingMore: false,
          error: null,
          failedCursor: null,
        };
      });

      return true;
    } catch (rawError) {
      if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
        return false;
      }
      const err = normalizeContractError(rawError);
      if (isAuthError(err)) {
        onAuthErrorRef.current?.(err);
      }
      // Preserve previously loaded pages, existing selection, and original failed cursor for retry.
      setState((prev) => ({
        ...prev,
        loadingMore: false,
        error: err,
        failedCursor: cursorToFetch,
      }));
      return false;
    }
  }, []);

  const retry = useCallback(async () => {
    const current = stateRef.current;
    if (current.failedCursor && current.allSongs.length > 0) {
      await loadNextPage(true);
    } else {
      await loadInitial();
    }
  }, [loadInitial, loadNextPage]);

  const goToPage = useCallback((pageIndex: number) => {
    setState((prev) => {
      if (pageIndex < 0 || pageIndex >= prev.pages.length) {
        return prev;
      }
      return { ...prev, currentPageIndex: pageIndex };
    });
  }, []);

  const goPrevPage = useCallback(() => {
    setState((prev) => ({
      ...prev,
      currentPageIndex: Math.max(0, prev.currentPageIndex - 1),
    }));
  }, []);

  const goNextPage = useCallback(async () => {
    const current = stateRef.current;
    if (current.currentPageIndex < current.pages.length - 1) {
      setState((prev) => ({
        ...prev,
        currentPageIndex: Math.min(prev.pages.length - 1, prev.currentPageIndex + 1),
      }));
      return;
    }
    if (current.nextCursor || current.failedCursor) {
      await loadNextPage(true);
    }
  }, [loadNextPage]);

  const toggleMid = useCallback((mid: string, shiftKey = false) => {
    // Contract rule: empty-MID records are NOT selectable.
    if (!mid || mid.trim().length === 0) {
      return;
    }

    // Manual selection invalidates any in-flight selectAll so it cannot clobber user choice.
    selectAllGenRef.current += 1;

    setState((prev) => {
      const next = new Set(prev.selectedMids);
      const currentPageItems = prev.pages[prev.currentPageIndex] ?? [];

      if (shiftKey && lastClickedMidRef.current) {
        const anchorIdx = currentPageItems.findIndex(
          (s) => s.mid === lastClickedMidRef.current
        );
        const targetIdx = currentPageItems.findIndex((s) => s.mid === mid);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const shouldSelect = !next.has(mid);
          for (let i = start; i <= end; i += 1) {
            const candidate = currentPageItems[i];
            if (!isSelectableSong(candidate)) {
              continue;
            }
            if (shouldSelect) {
              next.add(candidate.mid);
            } else {
              next.delete(candidate.mid);
            }
          }
          lastClickedMidRef.current = mid;
          return { ...prev, selectingAll: false, selectedMids: next };
        }
      }

      if (next.has(mid)) {
        next.delete(mid);
      } else {
        next.add(mid);
      }
      lastClickedMidRef.current = mid;
      return { ...prev, selectingAll: false, selectedMids: next };
    });
  }, []);

  const deselectAll = useCallback(() => {
    // Immediately clear selection and invalidate any in-flight selectAll.
    selectAllGenRef.current += 1;
    lastClickedMidRef.current = null;
    setState((prev) => ({
      ...prev,
      selectingAll: false,
      selectAllProgressPages: 0,
      selectedMids: new Set<string>(),
    }));
  }, []);

  /**
   * Contract rules:
   * - 全选覆盖当前查询的全部页，先读完再一次性应用，失败保留原选择。
   * - mid: "" 的记录在全选时跳过。
   * - 取消全选清空并使在途全选失效。
   * - 分页失败时保留原游标以供重试。
   */
  const selectAll = useCallback(async (): Promise<boolean> => {
    const activeSessionId = sessionIdRef.current;
    const snapshot = stateRef.current;
    if (!activeSessionId || snapshot.loadingInitial) {
      return false;
    }

    const gen = loadGenRef.current;
    selectAllGenRef.current += 1;
    const selectGen = selectAllGenRef.current;
    const expectedListId = snapshot.listId;

    // Fast path: all pages are already loaded and no failed cursor pending.
    if (!snapshot.nextCursor && !snapshot.failedCursor) {
      const selectableMids = snapshot.allSongs
        .filter(isSelectableSong)
        .map((s) => s.mid);
      if (selectableMids.length === 0) {
        return false;
      }
      setState((prev) => {
        if (loadGenRef.current !== gen || selectAllGenRef.current !== selectGen) {
          return prev;
        }
        return {
          ...prev,
          selectingAll: false,
          selectedMids: new Set(
            prev.allSongs.filter(isSelectableSong).map((s) => s.mid)
          ),
        };
      });
      return true;
    }

    setState((prev) => ({
      ...prev,
      selectingAll: true,
      selectAllProgressPages: prev.pages.length,
      error: null,
    }));

    let workingPages = [...snapshot.pages];
    let workingSongs = [...snapshot.allSongs];
    let workingTotal = snapshot.total;
    let cursor: string | null = snapshot.failedCursor ?? snapshot.nextCursor;
    let resolvedListId = expectedListId;

    while (cursor) {
      try {
        const page = await fetchPageRef.current(activeSessionId, cursor);

        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return false;
        }
        if (selectAllGenRef.current !== selectGen) {
          setState((prev) => (prev.selectingAll ? { ...prev, selectingAll: false } : prev));
          return false;
        }

        if (resolvedListId && page.listId !== resolvedListId) {
          setState((prev) => ({
            ...prev,
            selectingAll: false,
            error: { code: 'STALE_LIST', retryable: true },
          }));
          return false;
        }
        resolvedListId = resolvedListId ?? page.listId;

        const { newUniqueItems, allSongs } = appendDeduplicatedSongs(
          workingSongs,
          page.items
        );
        workingSongs = allSongs;
        if (newUniqueItems.length > 0) {
          workingPages = [...workingPages, newUniqueItems];
          const cacheable = newUniqueItems.filter(isSelectableSong);
          if (cacheable.length > 0) {
            onSongsLoadedRef.current?.(cacheable);
          }
        }
        workingTotal = page.total ?? workingTotal;
        cursor = page.nextCursor;

        const pagesSnapshot = workingPages;
        const songsSnapshot = workingSongs;
        const totalSnapshot = workingTotal;
        const nextCursorSnapshot = cursor;
        const listIdSnapshot = resolvedListId;

        setState((prev) => {
          if (loadGenRef.current !== gen || selectAllGenRef.current !== selectGen) {
            return prev;
          }
          return {
            ...prev,
            listId: listIdSnapshot,
            pages: pagesSnapshot,
            allSongs: songsSnapshot,
            total: totalSnapshot,
            nextCursor: nextCursorSnapshot,
            failedCursor: null,
            selectAllProgressPages: pagesSnapshot.length,
          };
        });
      } catch (rawError) {
        if (loadGenRef.current !== gen || sessionIdRef.current !== activeSessionId) {
          return false;
        }
        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          onAuthErrorRef.current?.(err);
        }
        // Keep already-loaded pages, preserve ORIGINAL selectedMids, and store original failed cursor!
        const failedAt = cursor;
        setState((prev) => ({
          ...prev,
          selectingAll: false,
          error: err,
          failedCursor: failedAt,
        }));
        return false;
      }
    }

    if (
      loadGenRef.current !== gen ||
      sessionIdRef.current !== activeSessionId ||
      selectAllGenRef.current !== selectGen
    ) {
      return false;
    }

    const finalSelected = new Set(
      workingSongs.filter(isSelectableSong).map((s) => s.mid)
    );
    setState((prev) => {
      if (
        loadGenRef.current !== gen ||
        sessionIdRef.current !== activeSessionId ||
        selectAllGenRef.current !== selectGen
      ) {
        return prev;
      }
      return {
        ...prev,
        selectingAll: false,
        selectAllProgressPages: prev.pages.length,
        selectedMids: finalSelected,
      };
    });
    return true;
  }, []);

  const currentPageSongs = useMemo(
    () => state.pages[state.currentPageIndex] ?? [],
    [state.pages, state.currentPageIndex]
  );

  const selectableCount = useMemo(() => {
    let count = 0;
    for (const song of state.allSongs) {
      if (isSelectableSong(song)) {
        count += 1;
      }
    }
    return count;
  }, [state.allSongs]);

  const unselectableCount = state.allSongs.length - selectableCount;

  const orderedSelectedMids = useMemo(() => {
    if (state.selectedMids.size === 0) {
      return [] as string[];
    }
    const ordered: string[] = [];
    for (const song of state.allSongs) {
      if (isSelectableSong(song) && state.selectedMids.has(song.mid)) {
        ordered.push(song.mid);
      }
    }
    return ordered;
  }, [state.allSongs, state.selectedMids]);

  const isAllLoadedAndSelected = useMemo(() => {
    return (
      !state.nextCursor &&
      !state.failedCursor &&
      selectableCount > 0 &&
      state.selectedMids.size === selectableCount
    );
  }, [state.nextCursor, state.failedCursor, selectableCount, state.selectedMids.size]);

  return {
    state,
    currentPageSongs,
    selectableCount,
    unselectableCount,
    orderedSelectedMids,
    isAllLoadedAndSelected,
    loadInitial,
    silentRefresh,
    loadNextPage,
    retry,
    goToPage,
    goPrevPage,
    goNextPage,
    toggleMid,
    selectAll,
    deselectAll,
    resetList,
  };
}
