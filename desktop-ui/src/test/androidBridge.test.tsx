import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  createAndroidClient,
  createDesktopApi,
  isAndroidRuntime,
} from '../api';
import { Task } from '../api/contract';

interface SentBridgeRequest {
  id: number;
  command: string;
  args: Record<string, unknown>;
}

function installMockAndroidHost(
  responder: (req: SentBridgeRequest) => { result?: unknown; error?: unknown } | null
) {
  const sent: SentBridgeRequest[] = [];
  const postMessage = vi.fn((raw: string) => {
    const parsed = JSON.parse(raw) as SentBridgeRequest;
    sent.push(parsed);
    const reply = responder(parsed);
    if (reply) {
      queueMicrotask(() => {
        if ('error' in reply && reply.error !== undefined) {
          window.__shiyinReceive?.({
            id: parsed.id,
            error: reply.error as { code?: string; retryable?: boolean },
          });
        } else {
          window.__shiyinReceive?.({
            id: parsed.id,
            result: reply.result ?? null,
          });
        }
      });
    }
  });

  window.ShiyinAndroid = { postMessage };
  return { sent, postMessage };
}

afterEach(() => {
  delete window.ShiyinAndroid;
  delete window.__shiyinReceive;
  document.documentElement.dataset.platform = 'desktop';
});

describe('Android WebView JS bridge (window.ShiyinAndroid / window.__shiyinReceive)', () => {
  it('detects Android runtime via window.ShiyinAndroid and creates real android client (never preview)', () => {
    expect(isAndroidRuntime()).toBe(false);
    expect(createDesktopApi().mode).toBe('preview');

    installMockAndroidHost(() => ({ result: null }));
    expect(isAndroidRuntime()).toBe(true);
    const client = createDesktopApi();
    expect(client.mode).toBe('android');
    expect(typeof window.__shiyinReceive).toBe('function');
  });

  it('sends all 19 Android commands with integer ids and exact args, including sessionId-only download_watch and play_resolve quality', async () => {
    const { sent } = installMockAndroidHost((req) => {
      switch (req.command) {
        case 'session_get':
        case 'logout':
          return { result: { state: 'signedOut', sessionId: null, displayName: null } };
        case 'login_start':
        case 'login_poll':
        case 'login_verify':
          return {
            result: { loginId: 'l1', state: 'waiting', qrDataUrl: null, session: null },
          };
        case 'login_cancel':
        case 'download_watch':
          return { result: null };
        case 'favorites_page':
        case 'search':
        case 'collection_page':
        case 'library_cached':
        case 'favorite_playlists':
          return { result: { listId: 'list_1', items: [], total: 0, nextCursor: null } };
        case 'destination_choose':
        case 'destination_restore':
          return {
            result: {
              destinationId: 'tree_uri_1',
              displayPath: '内部存储/Music/拾音',
            },
          };
        case 'lyrics_get':
          return {
            result: {
              lyric: '[00:01.00] 歌词示例',
              translation: '[00:01.00] Lyric sample',
            },
          };
        case 'download_start':
          return { result: { batchId: 'b1', tasks: [] } };
        case 'download_list':
          return { result: [] };
        case 'download_clear':
          return { result: { removedIds: ['t_done_1'] } };
        case 'play_resolve':
          return {
            result: {
              url: 'https://stream.example.invalid/android-audio.flac',
              quality: 'flac',
            },
          };
        default:
          return { error: { code: 'UNAVAILABLE', retryable: false } };
      }
    });

    const client = createAndroidClient();

    await client.sessionGet();
    await client.logout();
    await client.loginStart({ method: 'phone', phone: '13800138000', countryCode: '86' });
    await client.loginPoll({ loginId: 'l1' });
    await client.loginVerify({ loginId: 'l1', code: '123456' });
    await client.loginCancel({ loginId: 'l1' });
    await client.favoritesPage({ sessionId: 's1', cursor: 'p2' });
    await client.searchSongs({ sessionId: 's1', keyword: '周深' });
    await client.searchCollections({ sessionId: 's1', kind: 'playlist', keyword: '周深' });
    await client.collectionPage({
      sessionId: 's1',
      kind: 'playlist',
      shareUrl: 'https://y.qq.com/n/ryqq/playlist/7503734031',
    });
    const dest = await client.destinationChoose();
    expect(dest).toEqual({
      destinationId: 'tree_uri_1',
      displayPath: '内部存储/Music/拾音',
    });
    const restoredDest = await client.destinationRestore?.();
    expect(restoredDest).toEqual({
      destinationId: 'tree_uri_1',
      displayPath: '内部存储/Music/拾音',
    });
    await client.libraryCached?.({ sessionId: 's1', kind: 'favorites' });
    await client.favoritePlaylists?.({ sessionId: 's1', cursor: 'pl_p2' });
    const lyrics = await client.lyricsGet?.({
      sessionId: 's1',
      listId: 'list_1',
      mid: 'm1',
    });
    expect(lyrics).toEqual({
      lyric: '[00:01.00] 歌词示例',
      translation: '[00:01.00] Lyric sample',
    });
    await client.downloadStart({
      sessionId: 's1',
      listId: 'list_1',
      selectedMids: ['m1'],
      quality: 'flac',
      destinationId: 'tree_uri_1',
      requestId: 'req_a1',
      concurrency: 4,
    });
    await client.downloadList({ sessionId: 's1' });
    const cleared = await client.downloadClear?.({ sessionId: 's1' });
    expect(cleared).toEqual({ removedIds: ['t_done_1'] });

    const receivedTasks: Task[] = [];
    const dispose = await client.downloadWatch({
      sessionId: 's1',
      onProgress: (task) => receivedTasks.push(task),
    });

    const resolved = await client.playResolve({
      sessionId: 's1',
      listId: 'list_1',
      mid: 'm1',
      quality: 'MASTER',
    });
    expect(resolved).toEqual({
      url: 'https://stream.example.invalid/android-audio.flac',
      quality: 'flac',
    });

    // Verify monotonically increasing integer IDs for every command.
    expect(sent.map((r) => r.id)).toEqual(
      Array.from({ length: sent.length }, (_, i) => i + 1)
    );

    // Verify all 19 distinct command names were invoked with exact contracts.
    const byCommand = new Map<string, SentBridgeRequest[]>();
    for (const req of sent) {
      const arr = byCommand.get(req.command) ?? [];
      arr.push(req);
      byCommand.set(req.command, arr);
    }
    expect(Array.from(byCommand.keys()).sort()).toEqual([
      'collection_page',
      'destination_choose',
      'destination_restore',
      'download_clear',
      'download_list',
      'download_start',
      'download_watch',
      'favorite_playlists',
      'favorites_page',
      'library_cached',
      'login_cancel',
      'login_poll',
      'login_start',
      'login_verify',
      'logout',
      'lyrics_get',
      'play_resolve',
      'search',
      'session_get',
    ]);

    // Verify exact args for new & existing Android bridge commands.
    expect(byCommand.get('download_watch')?.[0].args).toEqual({ sessionId: 's1' });
    expect(byCommand.get('destination_choose')?.[0].args).toEqual({});
    expect(byCommand.get('destination_restore')?.[0].args).toEqual({});
    expect(byCommand.get('library_cached')?.[0].args).toEqual({
      sessionId: 's1',
      kind: 'favorites',
    });
    expect(byCommand.get('favorite_playlists')?.[0].args).toEqual({
      sessionId: 's1',
      cursor: 'pl_p2',
    });
    expect(byCommand.get('lyrics_get')?.[0].args).toEqual({
      sessionId: 's1',
      listId: 'list_1',
      mid: 'm1',
    });
    expect(byCommand.get('download_clear')?.[0].args).toEqual({
      sessionId: 's1',
    });
    expect(byCommand.get('download_start')?.[0].args).toEqual({
      sessionId: 's1',
      listId: 'list_1',
      selectedMids: ['m1'],
      quality: 'flac',
      destinationId: 'tree_uri_1',
      requestId: 'req_a1',
      concurrency: 4,
    });
    expect(byCommand.get('play_resolve')?.[0].args).toEqual({
      sessionId: 's1',
      listId: 'list_1',
      mid: 'm1',
      quality: 'MASTER',
    });

    // Verify download_progress event push via window.__shiyinReceive (object & JSON string)
    // and that dispose() unsubscribes cleanly.
    const sampleTask: Task = {
      batchId: 'b1',
      taskId: 't1',
      mid: 'm1',
      seq: 2,
      state: 'downloading',
      bytesDone: 1024,
      bytesTotal: 2048,
      qualityRequested: 'flac',
      qualityUsed: 'flac',
      outputPath: null,
      errorCode: null,
    };

    window.__shiyinReceive?.({ event: 'download_progress', task: sampleTask });
    window.__shiyinReceive?.(
      JSON.stringify({ event: 'download_progress', task: { ...sampleTask, seq: 3 } })
    );
    expect(receivedTasks).toHaveLength(2);
    expect(receivedTasks[1].seq).toBe(3);

    dispose();
    window.__shiyinReceive?.({
      event: 'download_progress',
      task: { ...sampleTask, seq: 4 },
    });
    expect(receivedTasks).toHaveLength(2);
  });

  it('normalizes bridge errors safely and handles null destination_choose cancel', async () => {
    installMockAndroidHost((req) => {
      if (req.command === 'destination_choose') {
        return { result: null };
      }
      if (req.command === 'favorites_page') {
        return { error: { code: 'INCOMPLETE_PAGE', retryable: true } };
      }
      return { error: { code: 'RAW_SENSITIVE_UPSTREAM_LEAK', retryable: true } };
    });

    const client = createAndroidClient();
    await expect(client.destinationChoose()).resolves.toBeNull();
    await expect(client.favoritesPage({ sessionId: 's1' })).rejects.toEqual({
      code: 'INCOMPLETE_PAGE',
      retryable: true,
    });
    await expect(client.sessionGet()).rejects.toEqual({
      code: 'UNAVAILABLE',
      retryable: false,
    });
  });

  it('renders App on Android with real bridge data, removes desktop window buttons, and updates live download progress', async () => {
    const user = userEvent.setup();

    installMockAndroidHost((req) => {
      switch (req.command) {
        case 'session_get':
          return {
            result: {
              state: 'signedIn',
              sessionId: 'android_sess_1',
              displayName: '安卓真机账号',
              avatarUrl: 'data:image/png;base64,AAA',
            },
          };
        case 'favorites_page':
          return {
            result: {
              listId: 'android_fav_1',
              items: [
                {
                  mid: 'mid_and_1',
                  title: '安卓真实收藏曲',
                  artists: ['周深'],
                  albumMid: '0008htf31RWknJ',
                  albumTitle: '安卓真机专辑',
                  coverUrl: null,
                  qualities: ['flac', '320'],
                },
              ],
              total: 1,
              nextCursor: null,
            },
          };
        case 'download_watch':
          return { result: null };
        case 'download_list':
          return { result: [] };
        case 'destination_choose':
          return {
            result: {
              destinationId: 'saf_dir_1',
              displayPath: 'Music/拾音',
            },
          };
        case 'download_start':
          return {
            result: {
              batchId: 'android_b1',
              tasks: [
                {
                  batchId: 'android_b1',
                  taskId: 'android_t1',
                  mid: 'mid_and_1',
                  seq: 1,
                  state: 'queued',
                  bytesDone: 0,
                  bytesTotal: null,
                  qualityRequested: 'flac',
                  qualityUsed: null,
                  outputPath: null,
                  errorCode: null,
                },
              ],
            },
          };
        default:
          return { result: null };
      }
    });

    const { container } = render(<App />);

    // Real Android data renders (never preview data, never preview badge).
    expect(await screen.findByLabelText('选择 安卓真实收藏曲')).toBeInTheDocument();
    expect(screen.getByTestId('account-pill')).toHaveTextContent('安卓真机账号');
    expect(screen.queryByText('界面预览模式')).not.toBeInTheDocument();
    expect(screen.queryByText('桂花谣')).not.toBeInTheDocument();

    // Desktop window controls are completely absent on Android!
    expect(screen.queryByTestId('win-minimize-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('win-maximize-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('win-close-btn')).not.toBeInTheDocument();
    expect(container.querySelector('.app-shell')).toHaveAttribute(
      'data-platform',
      'android'
    );

    // Select song, pick Android SAF folder, start download, receive live event.
    await user.click(screen.getByLabelText('选择 安卓真实收藏曲'));
    await user.click(screen.getByTestId('dock-download-selected'));

    await waitFor(() => {
      expect(screen.getByTestId('dock-destination-btn')).toHaveTextContent('Music/拾音');
    });

    act(() => {
      window.__shiyinReceive?.({
        event: 'download_progress',
        task: {
          batchId: 'android_b1',
          taskId: 'android_t1',
          mid: 'mid_and_1',
          seq: 2,
          state: 'downloading',
          bytesDone: 5_000_000,
          bytesTotal: 10_000_000,
          qualityRequested: 'flac',
          qualityUsed: 'flac',
          outputPath: null,
          errorCode: null,
        },
      });
    });

    expect(await screen.findByTestId('dock-transfer-pill')).toHaveTextContent('下载中 1');

    // Open Downloads Center and confirm live progress card.
    await user.click(screen.getByRole('button', { name: /下载中心/ }));
    const taskList = await screen.findByTestId('download-task-list');
    expect(within(taskList).getByText('安卓真实收藏曲')).toBeInTheDocument();
    expect(within(taskList).getByText('50%')).toBeInTheDocument();

    // Open About page and confirm Android WebView runtime label + brand + v1.0.2 version.
    await user.click(screen.getByRole('button', { name: '关于' }));
    expect(await screen.findByTestId('about-runtime')).toHaveTextContent('Android WebView');
    expect(screen.getByTestId('about-developer')).toHaveTextContent(/^Amamiyaren$/);
    expect(screen.getByTestId('about-version')).toHaveTextContent(/^v1\.0\.2$/);
  });
});
