import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  ContractError,
  DesktopApi,
  Page,
  Session,
  Song,
  Task,
} from '../api/contract';

function makeSong(index: number, overrides: Partial<Song> = {}): Song {
  const num = String(index).padStart(3, '0');
  return {
    mid: `mid_${num}`,
    title: `测试歌曲 ${num}`,
    artists: [`歌手 ${index % 5}`],
    albumMid: `alb_${num}`,
    albumTitle: `专辑 ${num}`,
    coverUrl: `https://y.qq.com/music/photo_new/T002R800x800M000alb_${num}.jpg?max_age=2592000`,
    qualities: ['flac', '320', '128'],
    ...overrides,
  };
}

function createMockApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const defaultSession: Session = {
    state: 'signedIn',
    sessionId: 'sess_1',
    displayName: '测试用户',
  };

  return {
    mode: 'tauri',
    sessionGet: vi.fn().mockResolvedValue(defaultSession),
    logout: vi.fn().mockResolvedValue({
      state: 'signedOut',
      sessionId: null,
      displayName: null,
    }),
    loginStart: vi.fn().mockResolvedValue({
      loginId: 'l1',
      state: 'waiting',
      qrDataUrl: 'data:image/png;base64,AAA',
      session: null,
    }),
    loginPoll: vi.fn().mockResolvedValue({
      loginId: 'l1',
      state: 'waiting',
      qrDataUrl: 'data:image/png;base64,AAA',
      session: null,
    }),
    loginVerify: vi.fn().mockResolvedValue({
      loginId: 'l1',
      state: 'signedIn',
      qrDataUrl: null,
      session: defaultSession,
    }),
    loginCancel: vi.fn().mockResolvedValue(null),
    favoritesPage: vi.fn().mockResolvedValue({
      listId: 'fav_list_1',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    searchSongs: vi.fn().mockResolvedValue({
      listId: 'search_song_1',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    searchCollections: vi.fn().mockResolvedValue({
      listId: 'search_col_1',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    collectionPage: vi.fn().mockResolvedValue({
      listId: 'col_1',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'dest_1',
      displayPath: 'D:\\TempMusic',
    }),
    downloadStart: vi.fn().mockImplementation(async ({ selectedMids, quality }) => {
      if (!selectedMids.length) {
        return { batchId: null, tasks: [] };
      }
      const tasks: Task[] = selectedMids.map((mid: string, idx: number) => ({
        batchId: 'batch_1',
        taskId: `task_${idx + 1}`,
        mid,
        seq: 1,
        state: 'queued',
        bytesDone: 0,
        bytesTotal: null,
        qualityRequested: quality,
        qualityUsed: null,
        outputPath: null,
        errorCode: null,
      }));
      return { batchId: 'batch_1', tasks };
    }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockRejectedValue({ code: 'UNAVAILABLE', retryable: false }),
    ...overrides,
  };
}

describe('Favorites pagination, selection contract, and zero-download guarantees', () => {
  it('handles 0 favorite songs cleanly without creating download tasks', async () => {
    const api = createMockApi();
    render(<App api={api} />);

    expect(await screen.findByText('你的收藏列表目前为空')).toBeInTheDocument();
    expect(screen.getByTestId('hero-download-selected')).toBeDisabled();
    expect(screen.getByTestId('dock-download-selected')).toBeDisabled();
    expect(api.downloadStart).not.toHaveBeenCalled();
  });

  it('handles 100 songs on a single page, default unselected, loading never triggers downloads', async () => {
    const songs100 = Array.from({ length: 100 }, (_, i) => makeSong(i + 1));
    const api = createMockApi({
      favoritesPage: vi.fn().mockResolvedValue({
        listId: 'fav_100',
        items: songs100,
        total: 100,
        nextCursor: null,
      } satisfies Page<Song>),
    });

    render(<App api={api} />);

    expect(await screen.findByText('测试歌曲 001')).toBeInTheDocument();
    expect(screen.getByText('测试歌曲 100')).toBeInTheDocument();
    expect(screen.getByTestId('list-count-pill')).toHaveTextContent('共 100 首');

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(100);
    expect(checkboxes.every((cb) => !(cb as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByTestId('hero-download-selected')).toBeDisabled();
    expect(api.downloadStart).not.toHaveBeenCalled();
  });

  it('covers 201 songs across 3 pages, preserves cross-page selection, downloads ONLY selected mids, and select-all covers page 3', async () => {
    const user = userEvent.setup();
    const all201 = Array.from({ length: 201 }, (_, i) => makeSong(i + 1));

    const favoritesPage = vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
      if (!cursor) {
        return {
          listId: 'fav_201',
          items: all201.slice(0, 100),
          total: 201,
          nextCursor: 'cursor_p2',
        };
      }
      if (cursor === 'cursor_p2') {
        return {
          listId: 'fav_201',
          items: all201.slice(100, 200),
          total: 201,
          nextCursor: 'cursor_p3',
        };
      }
      return {
        listId: 'fav_201',
        items: all201.slice(200, 201),
        total: 201,
        nextCursor: null,
      };
    });

    const api = createMockApi({ favoritesPage });
    render(<App api={api} />);

    // Page 1 loads without downloading or selecting anything.
    expect(await screen.findByText('测试歌曲 001')).toBeInTheDocument();
    expect(api.downloadStart).not.toHaveBeenCalled();

    // Select 1 song on Page 1.
    await user.click(screen.getByLabelText('选择 测试歌曲 002'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Load Page 2 -> Page 2 defaults to unselected, Page 1 selection preserved.
    await user.click(screen.getByTestId('next-page-btn'));
    expect(await screen.findByText('测试歌曲 101')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 测试歌曲 101') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Select 1 song on Page 2.
    await user.click(screen.getByLabelText('选择 测试歌曲 105'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 2 首');

    // Download ONLY the 2 selected songs across pages.
    await user.click(screen.getByTestId('hero-download-selected'));
    await waitFor(() => {
      expect(api.downloadStart).toHaveBeenCalledTimes(1);
    });
    expect(api.downloadStart).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_1',
        listId: 'fav_201',
        selectedMids: ['mid_002', 'mid_105'],
      })
    );

    // Go back to Page 1 -> song 002 is still checked.
    await user.click(screen.getByTestId('prev-page-btn'));
    expect(await screen.findByText('测试歌曲 002')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 测试歌曲 002') as HTMLInputElement).checked).toBe(true);

    // Select All loads remaining Page 3 and selects ALL 201 songs (including 201st).
    await user.click(screen.getByTestId('select-all-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 201 首');
    });

    // Navigate to Page 3 -> 201st song is checked.
    await user.click(screen.getByRole('button', { name: '3' }));
    expect(await screen.findByText('测试歌曲 201')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 测试歌曲 201') as HTMLInputElement).checked).toBe(true);

    // Deselect All clears all 201 selections.
    await user.click(screen.getByTestId('deselect-all-btn'));
    expect(screen.queryByTestId('selected-count-pill')).not.toBeInTheDocument();
    expect(screen.getByTestId('hero-download-selected')).toBeDisabled();
  });

  it('deduplicates cross-page duplicates and handles missing total (total: null)', async () => {
    const user = userEvent.setup();
    const s1 = makeSong(1);
    const s2 = makeSong(2);
    const s3 = makeSong(3);

    const favoritesPage = vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
      if (!cursor) {
        return {
          listId: 'fav_dup',
          items: [s1, s2],
          total: null,
          nextCursor: 'p2',
        };
      }
      // Page 2 repeats s2 and adds s3.
      return {
        listId: 'fav_dup',
        items: [s2, s3],
        total: null,
        nextCursor: null,
      };
    });

    const api = createMockApi({ favoritesPage });
    render(<App api={api} />);

    expect(await screen.findByText('测试歌曲 001')).toBeInTheDocument();
    expect(screen.getByTestId('list-count-pill')).toHaveTextContent('已加载 2 首 · 还有更多');

    await user.click(screen.getByTestId('next-page-btn'));
    expect(await screen.findByText('测试歌曲 003')).toBeInTheDocument();
    // Only 3 unique songs total (s2 deduplicated).
    expect(screen.getByTestId('list-count-pill')).toHaveTextContent('共 3 首');
    expect(screen.queryByText('测试歌曲 002')).not.toBeInTheDocument();
  });

  it('preserves loaded pages and original selection on INCOMPLETE_PAGE failure and recovers on retry', async () => {
    const user = userEvent.setup();
    const page1 = [makeSong(1), makeSong(2)];
    const page2 = [makeSong(3), makeSong(4)];
    let page2Attempts = 0;

    const favoritesPage = vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
      if (!cursor) {
        return { listId: 'fav_retry', items: page1, total: 4, nextCursor: 'p2' };
      }
      page2Attempts += 1;
      if (page2Attempts === 1) {
        throw { code: 'INCOMPLETE_PAGE', retryable: true } satisfies ContractError;
      }
      return { listId: 'fav_retry', items: page2, total: 4, nextCursor: null };
    });

    const api = createMockApi({ favoritesPage });
    render(<App api={api} />);

    expect(await screen.findByText('测试歌曲 001')).toBeInTheDocument();
    await user.click(screen.getByLabelText('选择 测试歌曲 001'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Trigger selectAll -> page 2 fails with INCOMPLETE_PAGE -> original 1 selection MUST stay intact!
    await user.click(screen.getByTestId('select-all-btn'));
    expect(await screen.findByRole('alert')).toHaveTextContent('分页数据读取不完整');
    expect(screen.getByLabelText('选择 测试歌曲 001')).toBeChecked();
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Retry loads Page 2 cleanly while keeping Page 1's selection.
    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('测试歌曲 003')).toBeInTheDocument();
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');
    expect((screen.getByLabelText('选择 测试歌曲 003') as HTMLInputElement).checked).toBe(false);
  });

  it('invalidates in-flight selectAll when user clicks deselectAll so late page response never restores selection', async () => {
    const user = userEvent.setup();
    let resolvePage2!: (page: Page<Song>) => void;
    const page2Promise = new Promise<Page<Song>>((resolve) => {
      resolvePage2 = resolve;
    });

    const favoritesPage = vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
      if (!cursor) {
        return {
          listId: 'fav_race',
          items: [makeSong(1), makeSong(2)],
          total: 4,
          nextCursor: 'p2',
        };
      }
      return page2Promise;
    });

    const api = createMockApi({ favoritesPage });
    render(<App api={api} />);

    expect(await screen.findByText('测试歌曲 001')).toBeInTheDocument();

    // Start selectAll (will suspend awaiting page 2).
    await user.click(screen.getByTestId('select-all-btn'));
    expect(await screen.findByText(/正在读取全部页/)).toBeInTheDocument();

    // User clicks deselectAll while selectAll is still in flight.
    await user.click(screen.getByTestId('deselect-all-btn'));

    // Late page 2 response resolves afterwards.
    resolvePage2({
      listId: 'fav_race',
      items: [makeSong(3), makeSong(4)],
      total: 4,
      nextCursor: null,
    });

    // Wait a tick and verify selection stayed strictly empty (0 selected).
    await waitFor(() => {
      expect(screen.queryByText(/正在读取全部页/)).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('selected-count-pill')).not.toBeInTheDocument();
    expect(screen.getByTestId('hero-download-selected')).toBeDisabled();
  });

  it('drops old snapshots, clears selections, and isolates tasks when switching accounts', async () => {
    const user = userEvent.setup();
    let resolveLateOldPage!: (page: Page<Song>) => void;
    const lateOldPagePromise = new Promise<Page<Song>>((resolve) => {
      resolveLateOldPage = resolve;
    });

    const api = createMockApi({
      favoritesPage: vi.fn().mockImplementation(async ({ sessionId, cursor }) => {
        if (sessionId === 'sess_1' && !cursor) {
          return {
            listId: 'fav_s1',
            items: [makeSong(1, { title: '旧账号歌曲' })],
            total: 2,
            nextCursor: 'old_p2',
          };
        }
        if (sessionId === 'sess_1' && cursor === 'old_p2') {
          return lateOldPagePromise;
        }
        return {
          listId: 'fav_s2',
          items: [makeSong(99, { title: '新账号歌曲' })],
          total: 1,
          nextCursor: null,
        };
      }),
      loginStart: vi.fn().mockResolvedValue({
        loginId: 'login_switch',
        state: 'signedIn',
        qrDataUrl: null,
        session: {
          state: 'signedIn',
          sessionId: 'sess_2',
          displayName: '新账号',
        },
      }),
      downloadList: vi.fn().mockImplementation(async ({ sessionId }) => {
        if (sessionId === 'sess_1') {
          return [
            {
              batchId: 'b_old',
              taskId: 't_old',
              mid: 'mid_001',
              seq: 2,
              state: 'downloading',
              bytesDone: 500,
              bytesTotal: 1000,
              qualityRequested: 'flac',
              qualityUsed: 'flac',
              outputPath: null,
              errorCode: null,
            },
          ];
        }
        return [];
      }),
    });

    render(<App api={api} />);

    expect(await screen.findByText('旧账号歌曲')).toBeInTheDocument();
    await user.click(screen.getByLabelText('选择 旧账号歌曲'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Trigger page 2 on old session (stays in-flight).
    await user.click(screen.getByTestId('next-page-btn'));

    // Switch account via account menu.
    await user.click(screen.getByTestId('account-pill'));
    await user.click(screen.getByRole('menuitem', { name: '切换账号' }));

    // New session loads cleanly with 0 selections and no old tasks.
    expect(await screen.findByText('新账号歌曲')).toBeInTheDocument();
    expect(screen.queryByTestId('selected-count-pill')).not.toBeInTheDocument();

    // Late response from old session resolves -> must be ignored!
    resolveLateOldPage({
      listId: 'fav_s1',
      items: [makeSong(2, { title: '迟到的旧账号曲目' })],
      total: 2,
      nextCursor: null,
    });

    await waitFor(() => {
      expect(screen.queryByText('迟到的旧账号曲目')).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('nav-downloads-badge')).not.toBeInTheDocument();
  });
});
