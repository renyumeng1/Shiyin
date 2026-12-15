import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ContractError,
  DesktopApi,
  DownloadClearResult,
  DownloadStartResult,
  Quality,
  Task,
  isAuthError,
  normalizeContractError,
} from '../api/contract';
import { createRequestId } from '../utils/format';

export interface BatchOrigin {
  listId: string;
  destinationId: string;
  quality: Quality;
  concurrency: number;
}

export const MIN_CONCURRENCY = 1;
export const MAX_CONCURRENCY = 10;
export const DEFAULT_CONCURRENCY = 4;

export function clampConcurrency(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_CONCURRENCY;
  }
  return Math.max(MIN_CONCURRENCY, Math.min(MAX_CONCURRENCY, Math.round(value)));
}

/**
 * Contract rule:
 * 每次更新发送完整 Task，按 taskId 取最大 seq。
 */
export function mergeTaskByMaxSeq(
  current: ReadonlyMap<string, Task>,
  incoming: Task
): Map<string, Task> {
  const existing = current.get(incoming.taskId);
  if (existing && incoming.seq < existing.seq) {
    return new Map(current);
  }
  const next = new Map(current);
  next.set(incoming.taskId, incoming);
  return next;
}

export function mergeTasksByMaxSeq(
  current: ReadonlyMap<string, Task>,
  incomingList: readonly Task[]
): Map<string, Task> {
  if (incomingList.length === 0) {
    return new Map(current);
  }
  const next = new Map(current);
  for (const incoming of incomingList) {
    const existing = next.get(incoming.taskId);
    if (!existing || incoming.seq >= existing.seq) {
      next.set(incoming.taskId, incoming);
    }
  }
  return next;
}

interface DownloadStoreState {
  taskMap: Map<string, Task>;
  taskOrder: string[];
  batchOrigins: Map<string, BatchOrigin>;
}

function createEmptyStore(): DownloadStoreState {
  return {
    taskMap: new Map(),
    taskOrder: [],
    batchOrigins: new Map(),
  };
}

export interface StartDownloadArgs {
  listId: string;
  selectedMids: readonly string[];
  quality: Quality;
  destinationId: string;
  concurrency: number;
  requestId?: string;
}

export interface UseDownloadsOptions {
  api: DesktopApi;
  sessionId: string | null;
  onAuthError?: (error: ContractError) => void;
}

export function useDownloads({ api, sessionId, onAuthError }: UseDownloadsOptions) {
  const [store, setStore] = useState<DownloadStoreState>(createEmptyStore);
  const [syncing, setSyncing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [watchError, setWatchError] = useState<ContractError | null>(null);

  const watchGenRef = useRef(0);
  const sessionIdRef = useRef<string | null>(sessionId);
  sessionIdRef.current = sessionId;

  const batchOriginsRef = useRef<Map<string, BatchOrigin>>(store.batchOrigins);
  batchOriginsRef.current = store.batchOrigins;

  // Tracks taskIds explicitly cleared by download_clear in the current session
  // so late download_progress events or stale snapshots cannot resurrect them or their batches.
  const clearedTaskIdsRef = useRef<Set<string>>(new Set());
  const clearingRef = useRef(false);

  const onAuthErrorRef = useRef(onAuthError);
  onAuthErrorRef.current = onAuthError;

  const upsertTasks = useCallback(
    (
      incomingList: readonly Task[],
      batchOriginEntry?: { batchId: string; origin: BatchOrigin }
    ) => {
      const surviving = incomingList.filter(
        (task) => !clearedTaskIdsRef.current.has(task.taskId)
      );
      if (surviving.length === 0) {
        return;
      }

      setStore((prev) => {
        const nextMap = mergeTasksByMaxSeq(prev.taskMap, surviving);
        const existingOrder = new Set(prev.taskOrder);
        const added: string[] = [];
        for (const task of surviving) {
          if (!existingOrder.has(task.taskId)) {
            existingOrder.add(task.taskId);
            added.push(task.taskId);
          }
        }
        const nextOrder = added.length > 0 ? [...added, ...prev.taskOrder] : prev.taskOrder;

        let nextBatchOrigins = prev.batchOrigins;
        if (batchOriginEntry) {
          const hasBatchTask = surviving.some(
            (t) => t.batchId === batchOriginEntry.batchId
          );
          if (hasBatchTask) {
            nextBatchOrigins = new Map(prev.batchOrigins);
            nextBatchOrigins.set(batchOriginEntry.batchId, batchOriginEntry.origin);
          }
        }

        return {
          taskMap: nextMap,
          taskOrder: nextOrder,
          batchOrigins: nextBatchOrigins,
        };
      });
    },
    []
  );

  /**
   * Contract rule:
   * 先订阅 download_watch 再查 download_list 快照，重连同理。
   * 替换旧订阅，退出或换号时释放并清空旧账号任务视图。
   */
  const connectWatchAndSnapshot = useCallback(
    async (activeSessionId: string) => {
      watchGenRef.current += 1;
      const gen = watchGenRef.current;

      setSyncing(true);
      setWatchError(null);

      let unsubscribe: (() => void) | null = null;
      try {
        unsubscribe = await api.downloadWatch({
          sessionId: activeSessionId,
          onProgress: (task: Task) => {
            if (
              watchGenRef.current !== gen ||
              sessionIdRef.current !== activeSessionId
            ) {
              return;
            }
            upsertTasks([task]);
          },
        });

        if (
          watchGenRef.current !== gen ||
          sessionIdRef.current !== activeSessionId
        ) {
          unsubscribe();
          return null;
        }

        const snapshot = await api.downloadList({ sessionId: activeSessionId });
        if (
          watchGenRef.current !== gen ||
          sessionIdRef.current !== activeSessionId
        ) {
          unsubscribe();
          return null;
        }

        upsertTasks(snapshot);
        setSyncing(false);
        return unsubscribe;
      } catch (rawError) {
        unsubscribe?.();
        if (
          watchGenRef.current !== gen ||
          sessionIdRef.current !== activeSessionId
        ) {
          return null;
        }
        const err = normalizeContractError(rawError);
        setWatchError(err);
        setSyncing(false);
        if (isAuthError(err)) {
          onAuthErrorRef.current?.(err);
        }
        return null;
      }
    },
    [api, upsertTasks]
  );

  const unsubscribeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    watchGenRef.current += 1;
    clearedTaskIdsRef.current = new Set();
    clearingRef.current = false;
    setClearing(false);
    setStore(createEmptyStore());
    setWatchError(null);

    if (!sessionId) {
      setSyncing(false);
      return;
    }

    let cancelled = false;
    void connectWatchAndSnapshot(sessionId).then((unsub) => {
      if (cancelled) {
        unsub?.();
        return;
      }
      unsubscribeRef.current = unsub;
    });

    return () => {
      cancelled = true;
      watchGenRef.current += 1;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    };
  }, [sessionId, connectWatchAndSnapshot]);

  const reconnect = useCallback(async () => {
    const activeSessionId = sessionIdRef.current;
    if (!activeSessionId) {
      return;
    }
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    const unsub = await connectWatchAndSnapshot(activeSessionId);
    unsubscribeRef.current = unsub;
  }, [connectWatchAndSnapshot]);

  const startDownload = useCallback(
    async ({
      listId,
      selectedMids,
      quality,
      destinationId,
      concurrency,
      requestId,
    }: StartDownloadArgs): Promise<DownloadStartResult> => {
      const activeSessionId = sessionIdRef.current;
      const safeConcurrency = clampConcurrency(concurrency);

      // Freeze, filter out any empty MIDs, and deduplicate selectedMids at click time.
      const frozenMids: string[] = [];
      const seen = new Set<string>();
      for (const mid of selectedMids) {
        const cleaned = mid.trim();
        if (cleaned.length > 0 && !seen.has(cleaned)) {
          seen.add(cleaned);
          frozenMids.push(cleaned);
        }
      }

      // Contract rule: 空选不调用 download_start，绝不将缺省选择扩展成整表；
      // 含空 MID 的请求绝不发出。
      if (!activeSessionId || frozenMids.length === 0) {
        return { batchId: null, tasks: [] };
      }

      const effectiveRequestId = requestId ?? createRequestId();
      setStarting(true);
      try {
        const result = await api.downloadStart({
          sessionId: activeSessionId,
          listId,
          selectedMids: frozenMids,
          quality,
          destinationId,
          requestId: effectiveRequestId,
          concurrency: safeConcurrency,
        });

        if (sessionIdRef.current === activeSessionId && result.tasks.length > 0) {
          upsertTasks(
            result.tasks,
            result.batchId
              ? {
                  batchId: result.batchId,
                  origin: {
                    listId,
                    destinationId,
                    quality,
                    concurrency: safeConcurrency,
                  },
                }
              : undefined
          );
        }
        return result;
      } catch (rawError) {
        const err = normalizeContractError(rawError);
        if (isAuthError(err)) {
          onAuthErrorRef.current?.(err);
        }
        throw err;
      } finally {
        setStarting(false);
      }
    },
    [api, upsertTasks]
  );

  /**
   * Contract rule:
   * 一键清空已结束记录（仅 succeeded/failed，不影响下载中/排队中及本地文件），
   * 按后端返回的 removedIds 清理前端任务、批次与计数，并阻止迟到事件恢复。
   */
  const clearFinished = useCallback(async (): Promise<DownloadClearResult> => {
    const activeSessionId = sessionIdRef.current;
    if (!activeSessionId || !api.downloadClear || clearingRef.current) {
      return { removedIds: [] };
    }

    clearingRef.current = true;
    setClearing(true);
    try {
      const result = await api.downloadClear({ sessionId: activeSessionId });
      const removedIds = Array.isArray(result?.removedIds)
        ? result.removedIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        : [];

      if (sessionIdRef.current !== activeSessionId) {
        return { removedIds: [] };
      }

      if (removedIds.length > 0) {
        const removedSet = new Set(removedIds);
        for (const id of removedSet) {
          clearedTaskIdsRef.current.add(id);
        }

        setStore((prev) => {
          const nextMap = new Map(prev.taskMap);
          for (const id of removedSet) {
            nextMap.delete(id);
          }

          const nextOrder = prev.taskOrder.filter((id) => !removedSet.has(id));

          // Prune any batch metadata whose tasks have all been cleared so stale batches cannot linger.
          const remainingBatchIds = new Set<string>();
          for (const task of nextMap.values()) {
            remainingBatchIds.add(task.batchId);
          }
          const nextBatchOrigins = new Map<string, BatchOrigin>();
          for (const [batchId, origin] of prev.batchOrigins.entries()) {
            if (remainingBatchIds.has(batchId)) {
              nextBatchOrigins.set(batchId, origin);
            }
          }

          return {
            taskMap: nextMap,
            taskOrder: nextOrder,
            batchOrigins: nextBatchOrigins,
          };
        });
      }

      return { removedIds };
    } catch (rawError) {
      const err = normalizeContractError(rawError);
      if (isAuthError(err)) {
        onAuthErrorRef.current?.(err);
      }
      throw err;
    } finally {
      clearingRef.current = false;
      setClearing(false);
    }
  }, [api]);

  /**
   * Contract rule (58d78fb):
   * 任务已经失败时用新 requestId 仅提交失败歌曲，原批次保留结果，并透传并发参数。
   */
  const retryFailedTasks = useCallback(
    async (
      failedTasks: readonly Task[],
      options?: {
        quality?: Quality;
        destinationId?: string;
        concurrency?: number;
      }
    ): Promise<DownloadStartResult[]> => {
      const onlyFailed = failedTasks.filter(
        (t) =>
          t.state === 'failed' &&
          t.mid.trim().length > 0 &&
          !clearedTaskIdsRef.current.has(t.taskId)
      );
      if (onlyFailed.length === 0) {
        return [];
      }

      const groups = new Map<
        string,
        { origin: BatchOrigin; mids: string[] }
      >();

      for (const task of onlyFailed) {
        const origin = batchOriginsRef.current.get(task.batchId);
        if (!origin) {
          continue;
        }
        const effectiveOrigin: BatchOrigin = {
          listId: origin.listId,
          destinationId: options?.destinationId ?? origin.destinationId,
          quality: options?.quality ?? origin.quality,
          concurrency: clampConcurrency(
            options?.concurrency ?? origin.concurrency
          ),
        };
        const key = `${effectiveOrigin.listId}::${effectiveOrigin.destinationId}::${effectiveOrigin.quality}::${effectiveOrigin.concurrency}`;
        const bucket = groups.get(key) ?? { origin: effectiveOrigin, mids: [] };
        if (!bucket.mids.includes(task.mid)) {
          bucket.mids.push(task.mid);
        }
        groups.set(key, bucket);
      }

      const results: DownloadStartResult[] = [];
      for (const { origin, mids } of groups.values()) {
        const result = await startDownload({
          listId: origin.listId,
          selectedMids: mids,
          quality: origin.quality,
          destinationId: origin.destinationId,
          concurrency: origin.concurrency,
          requestId: createRequestId(), // Always a NEW requestId for retrying failed tasks!
        });
        results.push(result);
      }
      return results;
    },
    [startDownload]
  );

  const canRetryTask = useCallback(
    (task: Task): boolean => {
      return (
        task.state === 'failed' &&
        task.mid.trim().length > 0 &&
        !clearedTaskIdsRef.current.has(task.taskId) &&
        store.batchOrigins.has(task.batchId)
      );
    },
    [store.batchOrigins]
  );

  const tasks = useMemo(() => {
    const list: Task[] = [];
    for (const id of store.taskOrder) {
      const item = store.taskMap.get(id);
      if (item) {
        list.push(item);
      }
    }
    return list;
  }, [store.taskMap, store.taskOrder]);

  const stats = useMemo(() => {
    let active = 0;
    let queued = 0;
    let downloading = 0;
    let processing = 0;
    let succeeded = 0;
    let failed = 0;

    for (const t of tasks) {
      if (t.state === 'queued') {
        queued += 1;
        active += 1;
      } else if (t.state === 'downloading') {
        downloading += 1;
        active += 1;
      } else if (t.state === 'processing') {
        processing += 1;
        active += 1;
      } else if (t.state === 'succeeded') {
        succeeded += 1;
      } else if (t.state === 'failed') {
        failed += 1;
      }
    }

    return {
      total: tasks.length,
      active,
      queued,
      downloading,
      processing,
      succeeded,
      failed,
    };
  }, [tasks]);

  const retryableFailedTasks = useMemo(
    () => tasks.filter((t) => canRetryTask(t)),
    [tasks, canRetryTask]
  );

  const canClearFinished = Boolean(api.downloadClear);

  return {
    tasks,
    stats,
    retryableFailedTasks,
    syncing,
    starting,
    clearing,
    canClearFinished,
    watchError,
    canRetryTask,
    startDownload,
    clearFinished,
    retryFailedTasks,
    reconnect,
  };
}
