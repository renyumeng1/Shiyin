import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  ContractError,
  DesktopApi,
  DownloadStartParams,
  Page,
  Session,
  Song,
  Task,
} from '../api/contract';

function makeSong(index: number, overrides: Partial<Song> = {}): Song {
  const num = String(index).padStart(3, '0');
  return {
    mid: `mid_${num}`,
    title: `曲目 ${num}`,
    artists: ['周深'],
    albumMid: `alb_${num}`,
    albumTitle: `专辑 ${num}`,
    coverUrl: `https://y.qq.com/music/photo_new/T002R800x800M000alb_${num}.jpg?max_age=2592000`,
    qualities: ['flac', '320'],
    ...overrides,
  };
}

function createApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_retry_1',
    displayName: 'Amamiyaren',
  };

  return {
    mode: 'tauri',
    sessionGet: vi.fn().mockResolvedValue(session),
    logout: vi.fn().mockResolvedValue({
      state: 'signedOut',
      sessionId: null,
      displayName: null,
    }),
    loginStart: vi.fn(),
    loginPoll: vi.fn(),
    loginVerify: vi.fn(),
    loginCancel: vi.fn().mockResolvedValue(null),
    favoritesPage: vi.fn().mockResolvedValue({
      listId: 'fav_empty_mid',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    searchSongs: vi.fn(),
    searchCollections: vi.fn(),
    collectionPage: vi.fn(),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'dest_auth_1',
      displayPath: 'D:\\Music\\test',
    }),
    downloadStart: vi.fn().mockResolvedValue({ batchId: null, tasks: [] }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockRejectedValue({ code: 'UNAVAILABLE', retryable: false }),
    ...overrides,
  };
}

describe('58d78fb contract: empty-MID records and exact retry semantics', () => {
  it('preserves multiple empty-MID records in order & total, disables their checkboxes/downloads, and skips them on Select All', async () => {
    const user = userEvent.setup();
    const itemsPage1: Song[] = [
      makeSong(1, { title: '可选歌曲 A' }),
      {
        mid: '',
        title: '无 MID 记录一',
        artists: ['歌手甲'],
        albumMid: null,
        albumTitle: null,
        coverUrl: null,
        qualities: [],
      },
      {
        mid: '',
        title: '无 MID 记录二',
        artists: ['歌手乙'],
        albumMid: null,
        albumTitle: null,
        coverUrl: null,
        qualities: [],
      },
    ];
    const itemsPage2: Song[] = [
      {
        mid: '',
        title: '跨页无 MID 记录三',
        artists: ['歌手丙'],
        albumMid: null,
        albumTitle: null,
        coverUrl: null,
        qualities: [],
      },
      makeSong(2, { title: '可选歌曲 B' }),
    ];

    const downloadCalls: DownloadStartParams[] = [];
    const api = createApi({
      favoritesPage: vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
        if (!cursor) {
          return {
            listId: 'fav_mix',
            items: itemsPage1,
            total: 5,
            nextCursor: 'p2_mix',
          } satisfies Page<Song>;
        }
        return {
          listId: 'fav_mix',
          items: itemsPage2,
          total: 5,
          nextCursor: null,
        } satisfies Page<Song>;
      }),
      downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => {
        downloadCalls.push(params);
        return {
          batchId: 'b_mix',
          tasks: params.selectedMids.map((mid, i) => ({
            batchId: 'b_mix',
            taskId: `t_${i + 1}`,
            mid,
            seq: 1,
            state: 'queued',
            bytesDone: 0,
            bytesTotal: null,
            qualityRequested: params.quality,
            qualityUsed: null,
            outputPath: null,
            errorCode: null,
          })),
        };
      }),
    });

    const { container } = render(<App api={api} />);

    // Both empty-MID records on Page 1 are rendered in order (not deduplicated away!).
    expect(await screen.findByText('无 MID 记录一')).toBeInTheDocument();
    expect(screen.getByText('无 MID 记录二')).toBeInTheDocument();
    const listItems = container.querySelectorAll('[role="listitem"]');
    expect(listItems).toHaveLength(3);
    expect(listItems[0]).toHaveTextContent('可选歌曲 A');
    expect(listItems[1]).toHaveTextContent('无 MID 记录一');
    expect(listItems[2]).toHaveTextContent('无 MID 记录二');

    // Empty-MID checkboxes and row download buttons are strictly disabled.
    const emptyCb1 = screen.getByLabelText('无 MID 记录一 无 MID 不可勾选');
    const emptyCb2 = screen.getByLabelText('无 MID 记录二 无 MID 不可勾选');
    expect(emptyCb1).toBeDisabled();
    expect(emptyCb2).toBeDisabled();
    expect(screen.getByLabelText('无 MID 记录一 不可下载')).toBeDisabled();

    // Clicking an empty-MID row does NOT select anything.
    await user.click(screen.getByText('无 MID 记录一'));
    expect(screen.queryByTestId('selected-count-pill')).not.toBeInTheDocument();

    // Select All loads Page 2 and selects ONLY the 2 non-empty MIDs (skipping all 3 empty-MID entries).
    await user.click(screen.getByTestId('select-all-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 2 首');
    });
    expect(screen.getByTestId('list-count-pill')).toHaveTextContent('共 5 首');

    // Download sends ONLY non-empty MIDs, never "".
    await user.click(screen.getByTestId('hero-download-selected'));
    await waitFor(() => {
      expect(downloadCalls).toHaveLength(1);
    });
    expect(downloadCalls[0].selectedMids).toEqual(['mid_001', 'mid_002']);
    expect(downloadCalls[0].selectedMids.every((m) => m.length > 0)).toBe(true);
  });

  it('disables Select All and Download when a list contains ONLY empty-MID records', async () => {
    const api = createApi({
      favoritesPage: vi.fn().mockResolvedValue({
        listId: 'fav_only_empty',
        items: [
          {
            mid: '',
            title: '仅剩失效曲目',
            artists: ['未知'],
            albumMid: null,
            albumTitle: null,
            coverUrl: null,
            qualities: [],
          },
        ],
        total: 1,
        nextCursor: null,
      }),
    });

    render(<App api={api} />);
    expect(await screen.findByText('仅剩失效曲目')).toBeInTheDocument();
    expect(screen.getByTestId('select-all-btn')).toBeDisabled();
    expect(screen.getByTestId('hero-download-selected')).toBeDisabled();
    expect(api.downloadStart).not.toHaveBeenCalled();
  });

  it('resends exact original cursor on pagination failure retry and caches Page 2 metadata for Downloads view', async () => {
    const user = userEvent.setup();
    const cursorsSent: Array<string | undefined> = [];
    let p2FailOnce = true;

    const api = createApi({
      favoritesPage: vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
        cursorsSent.push(cursor);
        if (!cursor) {
          return {
            listId: 'fav_cursor_retry',
            items: [makeSong(1, { title: '第一页歌曲' })],
            total: 2,
            nextCursor: 'exact_cursor_page_2',
          };
        }
        if (p2FailOnce) {
          p2FailOnce = false;
          throw { code: 'INCOMPLETE_PAGE', retryable: true } satisfies ContractError;
        }
        return {
          listId: 'fav_cursor_retry',
          items: [makeSong(2, { title: '第二页真实标题' })],
          total: 2,
          nextCursor: null,
        };
      }),
      downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => ({
        batchId: 'b_p2',
        tasks: params.selectedMids.map((mid, i) => ({
          batchId: 'b_p2',
          taskId: `t_p2_${i}`,
          mid,
          seq: 1,
          state: 'queued',
          bytesDone: 0,
          bytesTotal: null,
          qualityRequested: params.quality,
          qualityUsed: null,
          outputPath: null,
          errorCode: null,
        })),
      })),
    });

    render(<App api={api} />);
    expect(await screen.findByText('第一页歌曲')).toBeInTheDocument();

    // First attempt to load page 2 fails.
    await user.click(screen.getByTestId('next-page-btn'));
    expect(await screen.findByRole('alert')).toHaveTextContent('分页数据读取不完整');

    // Retry resends exact original cursor 'exact_cursor_page_2'.
    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('第二页真实标题')).toBeInTheDocument();
    expect(cursorsSent).toEqual([undefined, 'exact_cursor_page_2', 'exact_cursor_page_2']);

    // Download Page 2 song and confirm Downloads view resolves its real title (not raw MID).
    await user.click(screen.getByLabelText('选择 第二页真实标题'));
    await user.click(screen.getByTestId('hero-download-selected'));
    await waitFor(() => expect(api.downloadStart).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: /下载中心/ }));
    const list = await screen.findByTestId('download-task-list');
    expect(within(list).getByText('第二页真实标题')).toBeInTheDocument();
  });

  it('reuses the exact original requestId when retrying a lost/failed retryable download_start submission', async () => {
    const user = userEvent.setup();
    const calls: DownloadStartParams[] = [];
    let attempt = 0;

    const api = createApi({
      favoritesPage: vi.fn().mockResolvedValue({
        listId: 'fav_req_reuse',
        items: [makeSong(1, { title: '重放验证曲目' })],
        total: 1,
        nextCursor: null,
      }),
      downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => {
        calls.push(params);
        attempt += 1;
        if (attempt === 1) {
          throw { code: 'NETWORK', retryable: true } satisfies ContractError;
        }
        return {
          batchId: 'b_recovered',
          tasks: [
            {
              batchId: 'b_recovered',
              taskId: 't_rec_1',
              mid: params.selectedMids[0],
              seq: 1,
              state: 'queued',
              bytesDone: 0,
              bytesTotal: null,
              qualityRequested: params.quality,
              qualityUsed: null,
              outputPath: null,
              errorCode: null,
            },
          ],
        };
      }),
    });

    render(<App api={api} />);
    await user.click(await screen.findByLabelText('选择 重放验证曲目'));
    await user.click(screen.getByTestId('hero-download-selected'));

    // Persistent retry banner appears on retryable download_start failure.
    expect(await screen.findByTestId('pending-retry-banner')).toBeInTheDocument();

    // Clicking "重试提交" reuses the EXACT SAME requestId.
    await user.click(screen.getByTestId('retry-submission-btn'));
    await waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[1].requestId).toBe(calls[0].requestId);
    expect(calls[1].selectedMids).toEqual(['mid_001']);
    expect(calls[1].listId).toBe('fav_req_reuse');
    expect(screen.queryByTestId('pending-retry-banner')).not.toBeInTheDocument();
  });

  it('retries failed tasks using a NEW requestId for ONLY failed songs while preserving original batch results', async () => {
    const user = userEvent.setup();
    const calls: DownloadStartParams[] = [];
    let pushProgress!: (task: Task) => void;
    let batchSeq = 0;

    const api = createApi({
      favoritesPage: vi.fn().mockResolvedValue({
        listId: 'fav_failed_retry',
        items: [
          makeSong(1, { title: '成功曲目一' }),
          makeSong(2, { title: '失败曲目二' }),
        ],
        total: 2,
        nextCursor: null,
      }),
      downloadWatch: vi.fn().mockImplementation(async ({ onProgress }) => {
        pushProgress = onProgress;
        return () => {};
      }),
      downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => {
        calls.push(params);
        batchSeq += 1;
        const batchId = `batch_${batchSeq}`;
        return {
          batchId,
          tasks: params.selectedMids.map((mid, i) => ({
            batchId,
            taskId: `${batchId}_task_${i + 1}`,
            mid,
            seq: 1,
            state: 'queued',
            bytesDone: 0,
            bytesTotal: null,
            qualityRequested: params.quality,
            qualityUsed: null,
            outputPath: null,
            errorCode: null,
          })),
        };
      }),
    });

    render(<App api={api} />);

    // Select both songs and start Batch 1.
    await user.click(await screen.findByLabelText('选择 成功曲目一'));
    await user.click(screen.getByLabelText('选择 失败曲目二'));
    await user.click(screen.getByTestId('hero-download-selected'));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].selectedMids).toEqual(['mid_001', 'mid_002']);

    // Simulate task 1 succeeded and task 2 failed in Batch 1.
    act(() => {
      pushProgress({
        batchId: 'batch_1',
        taskId: 'batch_1_task_1',
        mid: 'mid_001',
        seq: 4,
        state: 'succeeded',
        bytesDone: 10000,
        bytesTotal: 10000,
        qualityRequested: 'flac',
        qualityUsed: 'flac',
        outputPath: 'D:\\Music\\test\\成功曲目一.flac',
        errorCode: null,
      });
      pushProgress({
        batchId: 'batch_1',
        taskId: 'batch_1_task_2',
        mid: 'mid_002',
        seq: 3,
        state: 'failed',
        bytesDone: 3000,
        bytesTotal: 10000,
        qualityRequested: 'flac',
        qualityUsed: 'flac',
        outputPath: null,
        errorCode: 'NETWORK',
      });
    });

    // Open Downloads Center and click "重试失败曲目 (1)".
    await user.click(screen.getByRole('button', { name: /下载中心/ }));
    const retryAllBtn = await screen.findByTestId('retry-all-failed-btn');
    expect(retryAllBtn).toHaveTextContent('重试失败曲目 (1)');
    await user.click(retryAllBtn);

    await waitFor(() => expect(calls).toHaveLength(2));

    // Must use a BRAND NEW requestId and submit ONLY the failed song ('mid_002').
    expect(calls[1].requestId).not.toBe(calls[0].requestId);
    expect(calls[1].selectedMids).toEqual(['mid_002']);

    // Original batch 1 tasks (succeeded + failed) are BOTH preserved alongside new batch 2 task!
    const taskList = screen.getByTestId('download-task-list');
    expect(taskList.querySelector('[data-task-id="batch_1_task_1"]')).toHaveAttribute(
      'data-task-state',
      'succeeded'
    );
    expect(taskList.querySelector('[data-task-id="batch_1_task_2"]')).toHaveAttribute(
      'data-task-state',
      'failed'
    );
    expect(taskList.querySelector('[data-task-id="batch_2_task_1"]')).toHaveAttribute(
      'data-task-state',
      'queued'
    );
    expect(screen.getByTestId('downloads-total-count')).toHaveTextContent('3');
  });
});
