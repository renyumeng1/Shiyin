import { describe, expect, it, vi, beforeEach } from 'vitest';

const { invokeMock, MockChannel } = vi.hoisted(() => {
  const invokeMock = vi.fn();
  class MockChannel<T> {
    onmessage: ((message: T) => void) | null = null;
  }
  return { invokeMock, MockChannel };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
  Channel: MockChannel,
}));

import { createTauriClient } from '../api/tauriClient';
import { Task } from '../api/contract';

describe('tauriClient contract bindings', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('invokes snake_case commands with exact camelCase args and empty {} for parameterless commands', async () => {
    const client = createTauriClient();
    invokeMock.mockResolvedValue({ state: 'signedOut', sessionId: null, displayName: null });

    await client.sessionGet();
    expect(invokeMock).toHaveBeenLastCalledWith('session_get', {});

    await client.logout();
    expect(invokeMock).toHaveBeenLastCalledWith('logout', {});

    invokeMock.mockResolvedValue({ destinationId: 'd1', displayPath: 'D:\\Music' });
    await client.destinationChoose();
    expect(invokeMock).toHaveBeenLastCalledWith('destination_choose', {});

    invokeMock.mockResolvedValue({ listId: 'l1', items: [], total: 0, nextCursor: null });
    await client.favoritesPage({ sessionId: 's1' });
    expect(invokeMock).toHaveBeenLastCalledWith('favorites_page', { sessionId: 's1' });

    await client.favoritesPage({ sessionId: 's1', cursor: 'c2' });
    expect(invokeMock).toHaveBeenLastCalledWith('favorites_page', {
      sessionId: 's1',
      cursor: 'c2',
    });

    await client.searchSongs({ sessionId: 's1', keyword: '周深' });
    expect(invokeMock).toHaveBeenLastCalledWith('search', {
      sessionId: 's1',
      kind: 'song',
      keyword: '周深',
    });

    await client.collectionPage({
      sessionId: 's1',
      kind: 'playlist',
      shareUrl: 'https://y.qq.com/n/ryqq/playlist/7503734031',
    });
    expect(invokeMock).toHaveBeenLastCalledWith('collection_page', {
      sessionId: 's1',
      kind: 'playlist',
      shareUrl: 'https://y.qq.com/n/ryqq/playlist/7503734031',
    });

    invokeMock.mockResolvedValue({ batchId: 'b1', tasks: [] });
    await client.downloadStart({
      sessionId: 's1',
      listId: 'l1',
      selectedMids: ['m1', 'm2'],
      quality: 'flac',
      destinationId: 'd1',
      requestId: 'req-1',
      concurrency: 4,
    });
    expect(invokeMock).toHaveBeenLastCalledWith('download_start', {
      sessionId: 's1',
      listId: 'l1',
      selectedMids: ['m1', 'm2'],
      quality: 'flac',
      destinationId: 'd1',
      requestId: 'req-1',
      concurrency: 4,
    });

    invokeMock.mockResolvedValue({
      url: 'https://stream.example.invalid/temp-audio.flac',
      quality: 'flac',
    });
    const resolved = await client.playResolve({
      sessionId: 's1',
      listId: 'l1',
      mid: 'm1',
    });
    expect(invokeMock).toHaveBeenLastCalledWith('play_resolve', {
      sessionId: 's1',
      listId: 'l1',
      mid: 'm1',
    });
    expect(resolved).toEqual({
      url: 'https://stream.example.invalid/temp-audio.flac',
      quality: 'flac',
    });
  });

  it('registers Tauri Channel for download_watch and stops delivering after dispose', async () => {
    const client = createTauriClient();
    let capturedChannel: { onmessage: ((message: Task) => void) | null } | null = null;
    invokeMock.mockImplementation(
      (_cmd: string, args: { onProgress?: { onmessage: ((message: Task) => void) | null } }) => {
        capturedChannel = args.onProgress ?? null;
        return Promise.resolve(null);
      }
    );

    const received: Task[] = [];
    const dispose = await client.downloadWatch({
      sessionId: 's1',
      onProgress: (task) => received.push(task),
    });

    expect(invokeMock).toHaveBeenCalledWith(
      'download_watch',
      expect.objectContaining({ sessionId: 's1', onProgress: expect.any(MockChannel) })
    );

    const sampleTask: Task = {
      batchId: 'b1',
      taskId: 't1',
      mid: 'm1',
      seq: 1,
      state: 'downloading',
      bytesDone: 500,
      bytesTotal: 1000,
      qualityRequested: 'flac',
      qualityUsed: 'flac',
      outputPath: null,
      errorCode: null,
    };

    capturedChannel!.onmessage?.(sampleTask);
    expect(received).toHaveLength(1);

    dispose();
    capturedChannel!.onmessage?.({ ...sampleTask, seq: 2 });
    expect(received).toHaveLength(1);
  });

  it('normalizes rejected errors safely without leaking raw upstream text', async () => {
    const client = createTauriClient();
    invokeMock.mockRejectedValueOnce({ code: 'INCOMPLETE_PAGE', retryable: true });
    await expect(client.favoritesPage({ sessionId: 's1' })).rejects.toEqual({
      code: 'INCOMPLETE_PAGE',
      retryable: true,
    });

    invokeMock.mockRejectedValueOnce(new Error('secret raw upstream token=xyz'));
    await expect(client.sessionGet()).rejects.toEqual({
      code: 'UNAVAILABLE',
      retryable: false,
    });
  });
});
