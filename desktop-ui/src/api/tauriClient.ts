import { Channel, invoke } from '@tauri-apps/api/core';
import {
  Collection,
  CollectionPageParams,
  DesktopApi,
  Destination,
  DownloadClearResult,
  LyricsResult,
  DownloadListParams,
  DownloadStartParams,
  DownloadStartResult,
  DownloadWatchParams,
  FavoritesPageParams,
  Login,
  LoginStartParams,
  Page,
  PlayResolveParams,
  PlayResolveResult,
  SearchParams,
  Session,
  Song,
  Task,
  normalizeContractError,
} from './contract';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in window
  );
}

function stripUndefined<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

async function invokeContract<T>(
  command: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  try {
    return await invoke<T>(command, stripUndefined(args));
  } catch (err) {
    throw normalizeContractError(err);
  }
}

export function createTauriClient(): DesktopApi {
  return {
    mode: 'tauri',

    sessionGet(): Promise<Session> {
      return invokeContract<Session>('session_get', {});
    },

    logout(): Promise<Session> {
      return invokeContract<Session>('logout', {});
    },

    loginStart(params: LoginStartParams): Promise<Login> {
      return invokeContract<Login>('login_start', {
        method: params.method,
        phone: params.phone,
        countryCode: params.countryCode,
      });
    },

    loginPoll(params: { loginId: string }): Promise<Login> {
      return invokeContract<Login>('login_poll', { loginId: params.loginId });
    },

    loginVerify(params: { loginId: string; code: string }): Promise<Login> {
      return invokeContract<Login>('login_verify', {
        loginId: params.loginId,
        code: params.code,
      });
    },

    loginCancel(params: { loginId: string }): Promise<null> {
      return invokeContract<null>('login_cancel', { loginId: params.loginId });
    },

    favoritesPage(params: FavoritesPageParams): Promise<Page<Song>> {
      return invokeContract<Page<Song>>('favorites_page', {
        sessionId: params.sessionId,
        cursor: params.cursor,
      });
    },

    searchSongs(params: Omit<SearchParams, 'kind'>): Promise<Page<Song>> {
      return invokeContract<Page<Song>>('search', {
        sessionId: params.sessionId,
        kind: 'song',
        keyword: params.keyword,
        cursor: params.cursor,
      });
    },

    searchCollections(
      params: Omit<SearchParams, 'kind'> & { kind: 'album' | 'playlist' }
    ): Promise<Page<Collection>> {
      return invokeContract<Page<Collection>>('search', {
        sessionId: params.sessionId,
        kind: params.kind,
        keyword: params.keyword,
        cursor: params.cursor,
      });
    },

    collectionPage(params: CollectionPageParams): Promise<Page<Song>> {
      return invokeContract<Page<Song>>('collection_page', {
        sessionId: params.sessionId,
        kind: params.kind,
        id: params.id,
        shareUrl: params.shareUrl,
        cursor: params.cursor,
      });
    },

    destinationChoose(): Promise<Destination | null> {
      return invokeContract<Destination | null>('destination_choose', {});
    },

    destinationRestore: () => invokeContract<Destination | null>('destination_restore'),
    libraryCached: ({ sessionId, kind }) =>
      invokeContract<Page<Song> | null>('library_cached', { sessionId, kind }),
    favoritePlaylists: ({ sessionId, cursor }) =>
      invokeContract<Page<Collection>>('favorite_playlists', { sessionId, cursor }),
    lyricsGet: ({ sessionId, listId, mid }) =>
      invokeContract<LyricsResult>('lyrics_get', { sessionId, listId, mid }),
    downloadClear: ({ sessionId }) =>
      invokeContract<DownloadClearResult>('download_clear', { sessionId }),

    downloadStart(params: DownloadStartParams): Promise<DownloadStartResult> {
      return invokeContract<DownloadStartResult>('download_start', {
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
      return invokeContract<Task[]>('download_list', {
        sessionId: params.sessionId,
        batchId: params.batchId,
      });
    },

    async downloadWatch(params: DownloadWatchParams): Promise<() => void> {
      let disposed = false;
      const onProgress = new Channel<Task>();
      onProgress.onmessage = (task: Task) => {
        if (!disposed) {
          params.onProgress(task);
        }
      };

      await invokeContract<null>('download_watch', {
        sessionId: params.sessionId,
        onProgress,
      });

      return () => {
        disposed = true;
        onProgress.onmessage = () => {};
      };
    },

    playResolve(params: PlayResolveParams): Promise<PlayResolveResult> {
      return invokeContract<PlayResolveResult>('play_resolve', {
        sessionId: params.sessionId,
        listId: params.listId,
        mid: params.mid,
        quality: params.quality,
      });
    },
  };
}
