import {
  Collection,
  CollectionPageParams,
  ContractError,
  DesktopApi,
  Destination,
  DownloadClearParams,
  DownloadClearResult,
  DownloadListParams,
  DownloadStartParams,
  DownloadStartResult,
  DownloadWatchParams,
  FavoritePlaylistsParams,
  FavoritesPageParams,
  LibraryCachedParams,
  Login,
  LoginStartParams,
  LyricsGetParams,
  LyricsResult,
  Page,
  PlayResolveParams,
  PlayResolveResult,
  SearchParams,
  Session,
  Song,
  Task,
  normalizeContractError,
} from './contract';

export interface ShiyinAndroidHost {
  postMessage: (payload: string) => void;
}

export interface AndroidBridgeResultMessage {
  id: number;
  result: unknown;
}

export interface AndroidBridgeErrorMessage {
  id: number;
  error: ContractError | { code?: string; retryable?: boolean };
}

export interface AndroidBridgeDownloadProgressEvent {
  event: 'download_progress';
  task: Task;
}

export type AndroidBridgeIncoming =
  | AndroidBridgeResultMessage
  | AndroidBridgeErrorMessage
  | AndroidBridgeDownloadProgressEvent;

declare global {
  interface Window {
    ShiyinAndroid?: ShiyinAndroidHost;
    __shiyinReceive?: (payload: AndroidBridgeIncoming | string) => void;
    __shiyinBack?: () => boolean;
  }
}

export function isAndroidRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.ShiyinAndroid !== 'undefined' &&
    window.ShiyinAndroid !== null
  );
}

function stripUndefined<T extends Record<string, unknown>>(
  input: T
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function parseIncomingPayload(
  raw: AndroidBridgeIncoming | string
): AndroidBridgeIncoming | null {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object'
        ? (parsed as AndroidBridgeIncoming)
        : null;
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === 'object') {
    return raw;
  }
  return null;
}

export function createAndroidClient(): DesktopApi {
  let nextRequestId = 0;

  const pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (reason: ContractError) => void;
    }
  >();

  const progressListeners = new Set<(task: Task) => void>();

  const receiveFromAndroid = (rawPayload: AndroidBridgeIncoming | string): void => {
    const msg = parseIncomingPayload(rawPayload);
    if (!msg) {
      return;
    }

    if ('event' in msg && msg.event === 'download_progress') {
      const task = msg.task;
      if (task && typeof task === 'object') {
        for (const listener of Array.from(progressListeners)) {
          try {
            listener(task);
          } catch {
            // Isolate individual listener exceptions so bridge dispatch stays intact.
          }
        }
      }
      return;
    }

    if ('id' in msg && typeof msg.id === 'number' && Number.isInteger(msg.id)) {
      const waiter = pending.get(msg.id);
      if (!waiter) {
        return;
      }
      pending.delete(msg.id);

      if ('error' in msg && msg.error !== undefined && msg.error !== null) {
        waiter.reject(normalizeContractError(msg.error));
      } else {
        waiter.resolve((msg as AndroidBridgeResultMessage).result);
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.__shiyinReceive = receiveFromAndroid;
  }

  function invokeAndroid<T>(
    command: string,
    args: Record<string, unknown> = {}
  ): Promise<T> {
    if (typeof window !== 'undefined' && window.__shiyinReceive !== receiveFromAndroid) {
      window.__shiyinReceive = receiveFromAndroid;
    }

    const host = typeof window !== 'undefined' ? window.ShiyinAndroid : undefined;
    if (!host || typeof host.postMessage !== 'function') {
      return Promise.reject({ code: 'UNAVAILABLE', retryable: false } satisfies ContractError);
    }

    nextRequestId += 1;
    const id = nextRequestId;
    const payload = JSON.stringify({
      id,
      command,
      args: stripUndefined(args),
    });

    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });

      try {
        host.postMessage(payload);
      } catch {
        pending.delete(id);
        reject({ code: 'UNAVAILABLE', retryable: false } satisfies ContractError);
      }
    });
  }

  return {
    mode: 'android',

    sessionGet(): Promise<Session> {
      return invokeAndroid<Session>('session_get', {});
    },

    logout(): Promise<Session> {
      return invokeAndroid<Session>('logout', {});
    },

    loginStart(params: LoginStartParams): Promise<Login> {
      return invokeAndroid<Login>('login_start', {
        method: params.method,
        phone: params.phone,
        countryCode: params.countryCode,
      });
    },

    loginPoll(params: { loginId: string }): Promise<Login> {
      return invokeAndroid<Login>('login_poll', {
        loginId: params.loginId,
      });
    },

    loginVerify(params: { loginId: string; code: string }): Promise<Login> {
      return invokeAndroid<Login>('login_verify', {
        loginId: params.loginId,
        code: params.code,
      });
    },

    loginCancel(params: { loginId: string }): Promise<null> {
      return invokeAndroid<null>('login_cancel', {
        loginId: params.loginId,
      });
    },

    favoritesPage(params: FavoritesPageParams): Promise<Page<Song>> {
      return invokeAndroid<Page<Song>>('favorites_page', {
        sessionId: params.sessionId,
        cursor: params.cursor,
      });
    },

    searchSongs(params: Omit<SearchParams, 'kind'>): Promise<Page<Song>> {
      return invokeAndroid<Page<Song>>('search', {
        sessionId: params.sessionId,
        kind: 'song',
        keyword: params.keyword,
        cursor: params.cursor,
      });
    },

    searchCollections(
      params: Omit<SearchParams, 'kind'> & { kind: 'album' | 'playlist' }
    ): Promise<Page<Collection>> {
      return invokeAndroid<Page<Collection>>('search', {
        sessionId: params.sessionId,
        kind: params.kind,
        keyword: params.keyword,
        cursor: params.cursor,
      });
    },

    collectionPage(params: CollectionPageParams): Promise<Page<Song>> {
      return invokeAndroid<Page<Song>>('collection_page', {
        sessionId: params.sessionId,
        kind: params.kind,
        id: params.id,
        shareUrl: params.shareUrl,
        cursor: params.cursor,
      });
    },

    destinationChoose(): Promise<Destination | null> {
      return invokeAndroid<Destination | null>('destination_choose', {});
    },

    destinationRestore(): Promise<Destination | null> {
      return invokeAndroid<Destination | null>('destination_restore', {});
    },

    libraryCached(params: LibraryCachedParams): Promise<Page<Song> | null> {
      return invokeAndroid<Page<Song> | null>('library_cached', {
        sessionId: params.sessionId,
        kind: params.kind,
      });
    },

    favoritePlaylists(params: FavoritePlaylistsParams): Promise<Page<Collection>> {
      return invokeAndroid<Page<Collection>>('favorite_playlists', {
        sessionId: params.sessionId,
        cursor: params.cursor,
      });
    },

    lyricsGet(params: LyricsGetParams): Promise<LyricsResult> {
      return invokeAndroid<LyricsResult>('lyrics_get', {
        sessionId: params.sessionId,
        listId: params.listId,
        mid: params.mid,
      });
    },

    downloadStart(params: DownloadStartParams): Promise<DownloadStartResult> {
      return invokeAndroid<DownloadStartResult>('download_start', {
        sessionId: params.sessionId,
        listId: params.listId,
        selectedMids: params.selectedMids,
        quality: params.quality,
        destinationId: params.destinationId,
        requestId: params.requestId,
        concurrency: params.concurrency,
      });
    },

    downloadList(params: DownloadListParams): Promise<Task[]> {
      return invokeAndroid<Task[]>('download_list', {
        sessionId: params.sessionId,
        batchId: params.batchId,
      });
    },

    async downloadWatch(params: DownloadWatchParams): Promise<() => void> {
      let disposed = false;
      const listener = (task: Task) => {
        if (!disposed) {
          params.onProgress(task);
        }
      };

      // Subscribe before issuing download_watch so early progress pushes are never missed.
      progressListeners.add(listener);

      try {
        await invokeAndroid<null>('download_watch', {
          sessionId: params.sessionId,
        });
      } catch (err) {
        disposed = true;
        progressListeners.delete(listener);
        throw err;
      }

      return () => {
        disposed = true;
        progressListeners.delete(listener);
      };
    },

    downloadClear(params: DownloadClearParams): Promise<DownloadClearResult> {
      return invokeAndroid<DownloadClearResult>('download_clear', {
        sessionId: params.sessionId,
      });
    },

    playResolve(params: PlayResolveParams): Promise<PlayResolveResult> {
      return invokeAndroid<PlayResolveResult>('play_resolve', {
        sessionId: params.sessionId,
        listId: params.listId,
        mid: params.mid,
        quality: params.quality,
      });
    },
  };
}
