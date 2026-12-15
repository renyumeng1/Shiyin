import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createTauriClient } from '../api/tauriClient';
import {
  Collection,
  DesktopApi,
  Destination,
  Page,
  PlayResolveParams,
  Session,
  Song,
  Task,
} from '../api/contract';
import { findActiveLyricIndex, parseLyrics } from '../utils/lrc';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createTestableAudio() {
  const audio = document.createElement('audio');
  let durationValue = 0;
  let currentTimeValue = 0;
  let pausedValue = true;
  let endedValue = false;

  Object.defineProperty(audio, 'duration', {
    configurable: true,
    get: () => durationValue,
  });
  Object.defineProperty(audio, 'currentTime', {
    configurable: true,
    get: () => currentTimeValue,
    set: (val: number) => {
      currentTimeValue = val;
    },
  });
  Object.defineProperty(audio, 'paused', {
    configurable: true,
    get: () => pausedValue,
  });
  Object.defineProperty(audio, 'ended', {
    configurable: true,
    get: () => endedValue,
  });

  const playSpy = vi.fn().mockImplementation(async () => {
    pausedValue = false;
    endedValue = false;
    audio.dispatchEvent(new Event('playing'));
  });
  const pauseSpy = vi.fn().mockImplementation(() => {
    const wasPlaying = !pausedValue;
    pausedValue = true;
    if (wasPlaying) {
      audio.dispatchEvent(new Event('pause'));
    }
  });
  const loadSpy = vi.fn().mockImplementation(() => {
    pausedValue = true;
    endedValue = false;
    currentTimeValue = 0;
    durationValue = 0;
  });

  audio.play = playSpy;
  audio.pause = pauseSpy;
  audio.load = loadSpy;

  return {
    audio,
    playSpy,
    pauseSpy,
    emitMetadata(seconds: number) {
      durationValue = seconds;
      audio.dispatchEvent(new Event('loadedmetadata'));
    },
    emitTimeUpdate(seconds: number) {
      currentTimeValue = seconds;
      audio.dispatchEvent(new Event('timeupdate'));
    },
  };
}

function makeSong(id: string, title: string, extra: Partial<Song> = {}): Song {
  return {
    mid: id,
    title,
    artists: ['周深'],
    albumMid: '0008htf31RWknJ',
    albumTitle: `${title} 专辑`,
    coverUrl: `https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?id=${id}`,
    qualities: ['MASTER', 'flac', '320'],
    ...extra,
  };
}

function createAndroidMockApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_android_v102',
    displayName: '拾音安卓用户',
    avatarUrl: 'data:image/png;base64,AAA',
  };

  return {
    mode: 'android',
    sessionGet: vi.fn().mockResolvedValue(session),
    logout: vi.fn().mockResolvedValue({
      state: 'signedOut',
      sessionId: null,
      displayName: null,
      avatarUrl: null,
    }),
    loginStart: vi.fn(),
    loginPoll: vi.fn(),
    loginVerify: vi.fn(),
    loginCancel: vi.fn().mockResolvedValue(null),
    favoritesPage: vi.fn().mockResolvedValue({
      listId: 'fav_live_1',
      items: [makeSong('m1', '桂花谣'), makeSong('m2', '起风了')],
      total: 2,
      nextCursor: null,
    }),
    searchSongs: vi.fn().mockResolvedValue({
      listId: 'search_1',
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
      listId: 'daily_live_1',
      items: [makeSong('d1', '今日推荐曲一')],
      total: 1,
      nextCursor: null,
    }),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'saf_manual',
      displayPath: '内部存储/Music/手动目录',
    }),
    destinationRestore: vi.fn().mockResolvedValue(null),
    libraryCached: vi.fn().mockResolvedValue(null),
    favoritePlaylists: vi.fn().mockResolvedValue({
      listId: 'favpl_1',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    lyricsGet: vi.fn().mockResolvedValue({
      lyric: [
        '[00:02.00] 第一句主歌词',
        '[00:08.50] 第二句高潮歌词',
        '[00:15.00] 第三句尾声歌词',
      ].join('\n'),
      translation: [
        '[00:02.00] First line translation',
        '[00:08.50] Second chorus translation',
      ].join('\n'),
    }),
    downloadStart: vi.fn().mockResolvedValue({ batchId: 'b_1', tasks: [] }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    downloadClear: vi.fn().mockResolvedValue({ removedIds: [] }),
    playResolve: vi.fn().mockImplementation(async ({ mid, quality }: PlayResolveParams) => ({
      url: `https://stream.android.invalid/${mid}/${quality ?? '320'}`,
      quality: quality === 'MASTER' ? 'flac' : (quality ?? '320'),
    })),
    ...overrides,
  };
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
}

afterEach(() => {
  setDocumentVisibility('visible');
  delete window.__shiyinBack;
  vi.useRealTimers();
});

describe('Android v1.0.2 features & Windows backward compatibility', () => {
  it('restores saved destination on startup via destination_restore, while prioritizing user manual choice over late restore', async () => {
    const user = userEvent.setup();

    // Case 1: Normal startup restore populates destination automatically.
    const apiRestore = createAndroidMockApi({
      destinationRestore: vi.fn().mockResolvedValue({
        destinationId: 'saf_restored',
        displayPath: '内部存储/Music/恢复目录',
      }),
    });
    const first = render(<App api={apiRestore} />);

    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('dock-destination-btn')).toHaveTextContent(
        '内部存储/Music/恢复目录'
      );
    });
    first.unmount();

    // Case 2: Slow destination_restore resolves AFTER user manually picks a folder -> user selection wins!
    const lateRestore = createDeferred<Destination | null>();
    const apiPriority = createAndroidMockApi({
      destinationRestore: vi.fn().mockReturnValue(lateRestore.promise),
      destinationChoose: vi.fn().mockResolvedValue({
        destinationId: 'saf_user_new',
        displayPath: '内部存储/Music/用户新选目录',
      }),
    });

    render(<App api={apiPriority} />);
    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    await user.click(screen.getByTestId('dock-destination-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('dock-destination-btn')).toHaveTextContent(
        '内部存储/Music/用户新选目录'
      );
    });

    await act(async () => {
      lateRestore.resolve({
        destinationId: 'saf_old_restored',
        displayPath: '内部存储/Music/迟到旧目录',
      });
    });

    // Late restore must NEVER overwrite the user's new selection.
    expect(screen.getByTestId('dock-destination-btn')).toHaveTextContent(
      '内部存储/Music/用户新选目录'
    );
  });

  it('cold-starts with parallel library_cached usable immediately, never lets late cache overwrite live data, and instant-hydrates on tab switch + shiyin-resume + 15s polling', async () => {
    const user = userEvent.setup();

    // Subcase A: Fast cold-start disk cache displays immediately & can be selected/downloaded while live request finishes.
    const liveDef1 = createDeferred<Page<Song>>();
    const diskCachePage: Page<Song> = {
      listId: 'fav_disk_1',
      items: [makeSong('m_cached', '冷启动缓存歌')],
      total: 1,
      nextCursor: null,
    };

    const apiCold = createAndroidMockApi({
      libraryCached: vi.fn().mockResolvedValue(diskCachePage),
      favoritesPage: vi.fn().mockReturnValueOnce(liveDef1.promise),
    });

    const viewA = render(<App api={apiCold} />);
    expect(await screen.findByLabelText('选择 冷启动缓存歌')).toBeInTheDocument();

    // User selects cached song while live request is still running.
    await user.click(screen.getByLabelText('选择 冷启动缓存歌'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Live request arrives with newly added red-heart song + existing song -> updates cleanly preserving selection!
    await act(async () => {
      liveDef1.resolve({
        listId: 'fav_live_2',
        items: [makeSong('m_new_heart', '刚点的红心新歌'), makeSong('m_cached', '冷启动缓存歌')],
        total: 2,
        nextCursor: null,
      });
    });

    expect(await screen.findByLabelText('选择 刚点的红心新歌')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 冷启动缓存歌') as HTMLInputElement).checked).toBe(true);
    viewA.unmount();

    // Subcase B: Late/slow disk cache resolving AFTER live data must NEVER overwrite newer live data!
    const lateCacheDef = createDeferred<Page<Song> | null>();
    const apiLateCache = createAndroidMockApi({
      libraryCached: vi.fn().mockReturnValue(lateCacheDef.promise),
      favoritesPage: vi.fn().mockResolvedValue({
        listId: 'fav_live_newer',
        items: [makeSong('m_live_fresh', '最新实时红心曲')],
        total: 1,
        nextCursor: null,
      }),
    });

    const viewB = render(<App api={apiLateCache} />);
    expect(await screen.findByLabelText('选择 最新实时红心曲')).toBeInTheDocument();

    await act(async () => {
      lateCacheDef.resolve({
        listId: 'fav_stale_disk',
        items: [makeSong('m_stale_disk', '迟到的旧缓存曲')],
        total: 1,
        nextCursor: null,
      });
    });

    expect(screen.getByLabelText('选择 最新实时红心曲')).toBeInTheDocument();
    expect(screen.queryByLabelText('选择 迟到的旧缓存曲')).not.toBeInTheDocument();
    viewB.unmount();

    // Subcase C: Tab switch instant display (no empty flash), shiyin-resume + visibilitychange coalesced refresh,
    // and foreground timer polling paused when hidden & resumed when visible.
    let favFetchCount = 0;
    const silentTabRefresh = createDeferred<Page<Song>>();
    const apiLive = createAndroidMockApi({
      favoritesPage: vi.fn().mockImplementation(async ({ cursor }) => {
        if (cursor === 'p2') {
          return {
            listId: favFetchCount >= 3 ? 'fav_v3' : 'fav_v1',
            items: [makeSong('m_p2', '第二页收藏曲')],
            total: 2,
            nextCursor: null,
          };
        }
        favFetchCount += 1;
        if (favFetchCount === 1) {
          return {
            listId: 'fav_v1',
            items: [makeSong('m1', '桂花谣')],
            total: 2,
            nextCursor: 'p2',
          };
        }
        if (favFetchCount === 2) {
          return silentTabRefresh.promise;
        }
        return {
          listId: 'fav_v3',
          items: [makeSong('m_qq_return', '从QQ音乐返回新增红心'), makeSong('m1', '桂花谣')],
          total: 3,
          nextCursor: 'p2',
        };
      }),
    });

    render(<App api={apiLive} favoritesPollIntervalMs={80} />);

    // Load Page 1 & Page 2, select song on Page 2.
    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();
    await user.click(screen.getByTestId('next-page-btn'));
    expect(await screen.findByLabelText('选择 第二页收藏曲')).toBeInTheDocument();
    await user.click(screen.getByLabelText('选择 第二页收藏曲'));

    // Switch to Daily, then back to Favorites -> MUST immediately show cached Page 2 without empty loading flash!
    await user.click(screen.getByRole('button', { name: /每日推荐/ }));
    expect(await screen.findByLabelText('选择 今日推荐曲一')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /我喜欢的音乐/ }));
    // Cached Page 2 song & selection appear IMMEDIATELY even while silent refresh #2 is still pending!
    expect(screen.getByLabelText('选择 第二页收藏曲')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 第二页收藏曲') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('正在读取曲目列表...')).not.toBeInTheDocument();

    // Resolve silent refresh #2.
    await act(async () => {
      silentTabRefresh.resolve({
        listId: 'fav_v1',
        items: [makeSong('m1', '桂花谣')],
        total: 2,
        nextCursor: 'p2',
      });
    });

    // Pause polling while hidden -> verify count stops advancing.
    setDocumentVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const countWhenHidden = favFetchCount;
    await new Promise((r) => setTimeout(r, 150));
    expect(favFetchCount).toBe(countWhenHidden);

    // Return from QQ Music: visibilitychange(visible) + shiyin-resume fire back-to-back -> coalesced refresh!
    setDocumentVisibility('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('shiyin-resume'));
    });

    // Stays on Page 2 with selection preserved, and Page 1 now contains the newly added song from QQ Music!
    await waitFor(() => {
      expect(favFetchCount).toBeGreaterThanOrEqual(3);
    });
    expect(screen.getByLabelText('选择 第二页收藏曲')).toBeInTheDocument();
    expect((screen.getByLabelText('选择 第二页收藏曲') as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByTestId('prev-page-btn'));
    expect(await screen.findByLabelText('选择 从QQ音乐返回新增红心')).toBeInTheDocument();
  });

  it('persists independent playback quality, immediately switches active playback quality preserving currentTime & play state, and displays actual quality', async () => {
    const user = userEvent.setup();
    const media = createTestableAudio();
    const api = createAndroidMockApi({
      playResolve: vi.fn().mockImplementation(async ({ mid, quality }: PlayResolveParams) => ({
        url: `https://stream.android.invalid/${mid}/${quality}`,
        // Simulate fallback when MASTER is unavailable -> backend returns actual 'flac'
        quality: quality === 'MASTER' ? 'flac' : (quality ?? '320'),
      })),
    });

    render(<App api={api} audioElement={media.audio} />);
    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    // Start playing song 1 -> default playback quality is '320', independent from download quality ('flac').
    await user.click(screen.getByLabelText('播放 桂花谣'));
    await waitFor(() => {
      expect(api.playResolve).toHaveBeenCalledWith({
        sessionId: 'sess_android_v102',
        listId: 'fav_live_1',
        mid: 'm1',
        quality: '320',
      });
    });

    // Advance audio playback to 42.5s.
    act(() => {
      media.emitMetadata(210);
      media.emitTimeUpdate(42.5);
    });
    expect(screen.getByTestId('player-quality-badge')).toHaveTextContent('320k');

    // Change playback quality to MASTER via Settings (independent from download quality!).
    await user.click(screen.getByRole('button', { name: /下载设置/ }));
    const playQualityGroup = await screen.findByTestId('play-quality-radiogroup');
    await user.click(within(playQualityGroup).getByRole('radio', { name: /臻品母带/ }));

    // Persisted independently without touching download quality!
    expect(window.localStorage.getItem('musicdown.ui.playQuality')).toBe('MASTER');
    expect(window.localStorage.getItem('musicdown.ui.quality')).not.toBe('MASTER');

    // Immediately re-resolves current track with MASTER, preserves ~42.5s seek offset, and shows actual fallback 'FLAC'!
    await waitFor(() => {
      expect(api.playResolve).toHaveBeenLastCalledWith({
        sessionId: 'sess_android_v102',
        listId: 'fav_live_1',
        mid: 'm1',
        quality: 'MASTER',
      });
    });

    act(() => {
      media.emitMetadata(210);
    });
    expect(media.audio.currentTime).toBeCloseTo(42.5, 1);
    expect(screen.getByTestId('player-quality-badge')).toHaveTextContent('FLAC');
  });

  it('opens immersive lyrics overlay from bottom-left cover, syncs LRC + translation, seeks on lyric click, handles empty lyrics, and supports window.__shiyinBack', async () => {
    const user = userEvent.setup();
    const media = createTestableAudio();
    const api = createAndroidMockApi({
      lyricsGet: vi.fn().mockImplementation(async ({ mid }) => {
        if (mid === 'm2') {
          return { lyric: '', translation: '' };
        }
        return {
          lyric: [
            '[00:02.00] 第一句主歌词',
            '[00:08.50] 第二句高潮歌词',
            '[00:15.00] 第三句尾声歌词',
          ].join('\n'),
          translation: [
            '[00:02.00] First line translation',
            '[00:08.50] Second chorus translation',
          ].join('\n'),
        };
      }),
    });

    render(<App api={api} audioElement={media.audio} />);
    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    // Normally (lyrics closed) Android system back returns false.
    expect(window.__shiyinBack?.()).toBe(false);

    // Play song 1 and click bottom-left cover to open immersive lyrics page.
    await user.click(screen.getByLabelText('播放 桂花谣'));
    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'playing');
    });
    act(() => {
      media.emitMetadata(180);
      media.emitTimeUpdate(9.1);
    });

    await user.click(screen.getByTestId('player-cover-btn'));
    const overlay = await screen.findByTestId('lyrics-overlay');

    expect(api.lyricsGet).toHaveBeenCalledWith({
      sessionId: 'sess_android_v102',
      listId: 'fav_live_1',
      mid: 'm1',
    });

    // Synced highlight matches 9.1s (line 2: 8.5s) along with translation!
    await waitFor(() => {
      const line2 = within(overlay).getByText('第二句高潮歌词').closest('button')!;
      expect(line2).toHaveAttribute('data-active', 'true');
    });
    expect(within(overlay).getByText('Second chorus translation')).toBeInTheDocument();

    // Clicking lyric line 3 jumps audio.currentTime to 15.0s!
    await user.click(within(overlay).getByText('第三句尾声歌词'));
    expect(media.audio.currentTime).toBeCloseTo(15.0, 1);

    // Switch to song 2 (empty lyrics) -> displays clean empty state.
    await user.click(within(overlay).getByTestId('lyrics-next-btn'));
    expect(await within(overlay).findByTestId('lyrics-empty-state')).toHaveTextContent('暂无歌词');

    // Android hardware back closes lyrics overlay and returns true, then returns false afterward!
    let backHandled = false;
    act(() => {
      backHandled = Boolean(window.__shiyinBack?.());
    });
    expect(backHandled).toBe(true);
    expect(screen.queryByTestId('lyrics-overlay')).not.toBeInTheDocument();
    expect(window.__shiyinBack?.()).toBe(false);
  });

  it('loads account favorite playlists with songCount & pagination and drills down via collection_page for selection, playback, and download', async () => {
    const user = userEvent.setup();
    const page1Playlists: Collection[] = [
      {
        id: 'pl_101',
        title: '深夜循环民谣',
        coverUrl: 'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg',
        songCount: 42,
      },
    ];
    const page2Playlists: Collection[] = [
      {
        id: 'pl_102',
        title: '通勤轻音乐合集',
        coverUrl: null,
        songCount: 19,
      },
    ];

    const api = createAndroidMockApi({
      favoritePlaylists: vi.fn().mockImplementation(async ({ cursor }) => {
        if (cursor === 'pl_next') {
          return {
            listId: 'favpl_all',
            items: page2Playlists,
            total: 2,
            nextCursor: null,
          };
        }
        return {
          listId: 'favpl_all',
          items: page1Playlists,
          total: 2,
          nextCursor: 'pl_next',
        };
      }),
      collectionPage: vi.fn().mockResolvedValue({
        listId: 'col_pl_102',
        items: [makeSong('m_pl_song', '歌单内单曲')],
        total: 1,
        nextCursor: null,
      }),
    });

    render(<App api={api} />);
    await user.click(screen.getByRole('button', { name: /歌单与链接/ }));

    expect(await screen.findByText('深夜循环民谣')).toBeInTheDocument();
    expect(screen.getByText('42 首')).toBeInTheDocument();

    // Load page 2 of favorite playlists.
    await user.click(screen.getByTestId('favorite-playlists-load-more'));
    expect(await screen.findByText('通勤轻音乐合集')).toBeInTheDocument();
    expect(screen.getByText('19 首')).toBeInTheDocument();

    // Drill down into playlist -> calls existing collection_page and supports selection.
    await user.click(screen.getByText('通勤轻音乐合集'));
    expect(await screen.findByLabelText('选择 歌单内单曲')).toBeInTheDocument();
    expect(api.collectionPage).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_android_v102',
        kind: 'playlist',
        id: 'pl_102',
      })
    );

    await user.click(screen.getByLabelText('选择 歌单内单曲'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');

    // Back returns to already-loaded favorite playlists grid.
    await user.click(screen.getByTestId('playlist-back-btn'));
    expect(await screen.findByText('深夜循环民谣')).toBeInTheDocument();
  });

  it('clears finished download history via download_clear preserving active tasks & local files, and blocks late progress/snapshot events from resurrecting removed tasks or batches', async () => {
    const user = userEvent.setup();
    let pushProgress!: (task: Task) => void;

    const initialTasks: Task[] = [
      {
        batchId: 'batch_finished',
        taskId: 't_done_1',
        mid: 'm1',
        seq: 5,
        state: 'succeeded',
        bytesDone: 10000,
        bytesTotal: 10000,
        qualityRequested: 'flac',
        qualityUsed: 'flac',
        outputPath: 'Music/拾音/我喜欢/桂花谣.flac',
        errorCode: null,
      },
      {
        batchId: 'batch_finished',
        taskId: 't_fail_2',
        mid: 'm2',
        seq: 4,
        state: 'failed',
        bytesDone: 0,
        bytesTotal: null,
        qualityRequested: 'flac',
        qualityUsed: null,
        outputPath: null,
        errorCode: 'NETWORK',
      },
      {
        batchId: 'batch_active',
        taskId: 't_active_3',
        mid: 'm_active',
        seq: 2,
        state: 'downloading',
        bytesDone: 4000,
        bytesTotal: 10000,
        qualityRequested: '320',
        qualityUsed: '320',
        outputPath: null,
        errorCode: null,
      },
    ];

    const api = createAndroidMockApi({
      downloadWatch: vi.fn().mockImplementation(async ({ onProgress }) => {
        pushProgress = onProgress;
        return () => {};
      }),
      downloadList: vi.fn().mockResolvedValue(initialTasks),
      downloadClear: vi.fn().mockResolvedValue({
        removedIds: ['t_done_1', 't_fail_2'],
      }),
    });

    render(<App api={api} />);
    await user.click(screen.getByRole('button', { name: /下载中心/ }));

    expect(await screen.findByTestId('downloads-total-count')).toHaveTextContent('3');
    expect(screen.getByTestId('downloads-clear-hint')).toHaveTextContent('本地已保存的歌曲文件会完整保留');

    const clearBtn = screen.getByTestId('clear-finished-downloads-btn');
    expect(clearBtn).toHaveTextContent('清空已结束 (2)');

    await user.click(clearBtn);

    expect(api.downloadClear).toHaveBeenCalledWith({
      sessionId: 'sess_android_v102',
    });

    // Removed finished tasks & counts disappear immediately; active task stays intact!
    await waitFor(() => {
      expect(screen.getByTestId('downloads-total-count')).toHaveTextContent('1');
    });
    expect(screen.getByTestId('downloads-active-downloading-count')).toHaveTextContent('1');
    const taskList = screen.getByTestId('download-task-list');
    expect(taskList.querySelector('[data-task-id="t_done_1"]')).toBeNull();
    expect(taskList.querySelector('[data-task-id="t_fail_2"]')).toBeNull();
    expect(taskList.querySelector('[data-batch-id="batch_finished"]')).toBeNull();
    expect(taskList.querySelector('[data-task-id="t_active_3"]')).toBeTruthy();
    expect(clearBtn).toBeDisabled();

    // Late download_progress events for cleared tasks (even with higher seq!) MUST NOT resurrect tasks or batch_finished!
    act(() => {
      pushProgress({
        ...initialTasks[0],
        seq: 99,
      });
      pushProgress({
        ...initialTasks[1],
        seq: 99,
      });
    });

    expect(screen.getByTestId('downloads-total-count')).toHaveTextContent('1');
    expect(taskList.querySelector('[data-task-id="t_done_1"]')).toBeNull();
    expect(taskList.querySelector('[data-task-id="t_fail_2"]')).toBeNull();
    expect(taskList.querySelector('[data-batch-id="batch_finished"]')).toBeNull();

    // Reconnect returning stale snapshot still containing cleared IDs MUST ALSO NOT resurrect them!
    await user.click(screen.getByRole('button', { name: '同步队列' }));
    await waitFor(() => {
      expect(api.downloadList).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId('downloads-total-count')).toHaveTextContent('1');
    expect(taskList.querySelector('[data-task-id="t_done_1"]')).toBeNull();
    expect(taskList.querySelector('[data-task-id="t_fail_2"]')).toBeNull();
  });

  it('exposes the same library and playback functions on Windows', () => {
    const tauriApi = createTauriClient();
    expect(tauriApi.mode).toBe('tauri');
    expect(tauriApi.destinationRestore).toBeTypeOf('function');
    expect(tauriApi.libraryCached).toBeTypeOf('function');
    expect(tauriApi.favoritePlaylists).toBeTypeOf('function');
    expect(tauriApi.lyricsGet).toBeTypeOf('function');
    expect(tauriApi.downloadClear).toBeTypeOf('function');
  });

  it('parses bilingual LRC timestamps, multi-tag lines, offsets, and active line binary search accurately', () => {
    const parsed = parseLyrics(
      [
        '[ti:测试曲]',
        '[offset:500]',
        '[00:05.00][00:20.00] 重复副歌',
        '[00:10.50] 中间主歌',
      ].join('\n'),
      '[00:05.10] Repeated chorus'
    );

    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toHaveLength(3);
    // Offset +500ms shifts 5.0s -> 4.5s, 10.5s -> 10.0s, 20.0s -> 19.5s.
    expect(parsed.lines[0].timeSec).toBeCloseTo(4.5, 2);
    expect(parsed.lines[0].translation).toBe('Repeated chorus');
    expect(parsed.lines[1].text).toBe('中间主歌');
    expect(parsed.lines[2].timeSec).toBeCloseTo(19.5, 2);

    expect(findActiveLyricIndex(parsed.lines, 2.0)).toBe(-1);
    expect(findActiveLyricIndex(parsed.lines, 4.6)).toBe(0);
    expect(findActiveLyricIndex(parsed.lines, 12.0)).toBe(1);
    expect(findActiveLyricIndex(parsed.lines, 25.0)).toBe(2);
  });
});
