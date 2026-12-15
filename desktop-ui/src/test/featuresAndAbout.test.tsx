import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DesktopApi, Session, Song, Task } from '../api/contract';

function createBaseApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_main',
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
    loginStart: vi.fn().mockResolvedValue({
      loginId: 'login_1',
      state: 'codeSent',
      qrDataUrl: null,
      session: null,
    }),
    loginPoll: vi.fn().mockResolvedValue({
      loginId: 'login_1',
      state: 'waiting',
      qrDataUrl: null,
      session: null,
    }),
    loginVerify: vi.fn().mockResolvedValue({
      loginId: 'login_1',
      state: 'signedIn',
      qrDataUrl: null,
      session,
    }),
    loginCancel: vi.fn().mockResolvedValue(null),
    favoritesPage: vi.fn().mockResolvedValue({
      listId: 'fav_1',
      items: [
        {
          mid: 'm_real',
          title: '桂花谣',
          artists: ['周深'],
          albumMid: '0008htf31RWknJ',
          albumTitle: '桂花谣',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?max_age=2592000',
          qualities: ['MASTER', 'flac', '320'],
        },
        {
          mid: 'm_null_cover',
          title: '缺图曲目',
          artists: ['独立歌手'],
          albumMid: null,
          albumTitle: null,
          coverUrl: null,
          qualities: [],
        },
      ] satisfies Song[],
      total: 2,
      nextCursor: null,
    }),
    searchSongs: vi.fn().mockResolvedValue({
      listId: 'search_song_1',
      items: [
        {
          mid: 'm_search_1',
          title: '起风了',
          artists: ['周深'],
          albumMid: '000CVCqK4aEW0M',
          albumTitle: '起风了',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M000000CVCqK4aEW0M.jpg?max_age=2592000',
          qualities: ['flac', '320'],
        },
      ],
      total: 1,
      nextCursor: null,
    }),
    searchCollections: vi.fn().mockResolvedValue({
      listId: 'search_album_1',
      items: [
        {
          id: '0008htf31RWknJ',
          title: '桂花谣 专辑',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?max_age=2592000',
        },
      ],
      total: 1,
      nextCursor: null,
    }),
    collectionPage: vi.fn().mockResolvedValue({
      listId: 'col_detail_1',
      items: [
        {
          mid: 'm_col_1',
          title: '每日精选曲',
          artists: ['周深'],
          albumMid: '00406KUN2ZVEPM',
          albumTitle: '小深情',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M00000406KUN2ZVEPM.jpg?max_age=2592000',
          qualities: ['320'],
        },
      ],
      total: 1,
      nextCursor: null,
    }),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'dest_1',
      displayPath: 'D:\\Music',
    }),
    downloadStart: vi.fn().mockResolvedValue({ batchId: null, tasks: [] }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockRejectedValue({ code: 'UNAVAILABLE', retryable: false }),
    ...overrides,
  };
}

describe('Core views, download watch ordering, covers, login, and About page', () => {
  it('subscribes download_watch BEFORE querying download_list and merges updates strictly by max seq', async () => {
    const user = userEvent.setup();
    const callOrder: string[] = [];
    let pushProgress!: (task: Task) => void;

    const api = createBaseApi({
      downloadWatch: vi.fn().mockImplementation(async ({ onProgress }) => {
        callOrder.push('download_watch');
        pushProgress = onProgress;
        return () => {};
      }),
      downloadList: vi.fn().mockImplementation(async () => {
        callOrder.push('download_list');
        return [
          {
            batchId: 'b1',
            taskId: 't1',
            mid: 'm_real',
            seq: 3,
            state: 'downloading',
            bytesDone: 7000,
            bytesTotal: 10000,
            qualityRequested: 'MASTER',
            qualityUsed: 'flac',
            outputPath: null,
            errorCode: null,
          },
        ] satisfies Task[];
      }),
    });

    render(<App api={api} />);

    await waitFor(() => {
      expect(callOrder).toEqual(['download_watch', 'download_list']);
    });

    // Send a newer seq=5 completion over channel, then an out-of-order older seq=2.
    act(() => {
      pushProgress({
        batchId: 'b1',
        taskId: 't1',
        mid: 'm_real',
        seq: 5,
        state: 'succeeded',
        bytesDone: 10000,
        bytesTotal: 10000,
        qualityRequested: 'MASTER',
        qualityUsed: 'flac',
        outputPath: 'D:\\Music\\桂花谣.flac',
        errorCode: null,
      });
      pushProgress({
        batchId: 'b1',
        taskId: 't1',
        mid: 'm_real',
        seq: 2,
        state: 'downloading',
        bytesDone: 2000,
        bytesTotal: 10000,
        qualityRequested: 'MASTER',
        qualityUsed: 'flac',
        outputPath: null,
        errorCode: null,
      });
    });

    await user.click(screen.getByRole('button', { name: /下载中心/ }));
    const taskList = await screen.findByTestId('download-task-list');
    expect(within(taskList).getByText('D:\\Music\\桂花谣.flac', { exact: false })).toBeInTheDocument();
    expect(within(taskList).getByText('已完成')).toBeInTheDocument();
    // Quality fallback badge shows MASTER -> flac (母带 -> FLAC).
    expect(within(taskList).getByText(/母带/)).toBeInTheDocument();
    expect(within(taskList).getByText(/FLAC/)).toBeInTheDocument();
  });

  it('displays real album covers with no-referrer and isolates broken/missing covers without borrowing others', async () => {
    const api = createBaseApi();
    const { container } = render(<App api={api} />);

    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    const realRow = container.querySelector('[data-mid="m_real"]') as HTMLElement;
    const realImg = realRow.querySelector('img') as HTMLImageElement;
    expect(realImg).toBeTruthy();
    expect(realImg.getAttribute('src')).toContain('0008htf31RWknJ.jpg');
    expect(realImg.getAttribute('referrerpolicy')).toBe('no-referrer');

    // Missing cover renders placeholder without any <img>.
    const nullRow = container.querySelector('[data-mid="m_null_cover"]') as HTMLElement;
    expect(nullRow.querySelector('img')).toBeNull();
    expect(nullRow.querySelector('[data-cover-state="missing"]')).toBeTruthy();

    // Image load error degrades cleanly to missing placeholder.
    fireEvent.error(realImg);
    await waitFor(() => {
      expect(realRow.querySelector('[data-cover-state="missing"]')).toBeTruthy();
    });
  });

  it('supports search (song & album drilldown), playlist link parsing, and daily recommendations', async () => {
    const user = userEvent.setup();
    const api = createBaseApi();
    render(<App api={api} />);

    // Search songs via header search bar.
    const headerInput = screen.getByLabelText('全局曲库搜索');
    await user.type(headerInput, '周深{enter}');
    expect(await screen.findByLabelText('选择 起风了')).toBeInTheDocument();

    // Switch to album tab and open album detail.
    await user.click(screen.getByRole('tab', { name: '专辑' }));
    expect(await screen.findByText('桂花谣 专辑')).toBeInTheDocument();
    await user.click(screen.getByText('桂花谣 专辑'));
    expect(await screen.findByText('每日精选曲')).toBeInTheDocument();
    expect(api.collectionPage).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_main',
        kind: 'album',
        id: '0008htf31RWknJ',
      })
    );

    // Navigate to Daily Recommendations.
    await user.click(screen.getByRole('button', { name: '每日推荐' }));
    await waitFor(() => {
      expect(api.collectionPage).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'sess_main',
          kind: 'daily',
        })
      );
    });

    // Navigate to Playlist & Link view and parse a QQ playlist link.
    await user.click(screen.getByRole('button', { name: '歌单与链接' }));
    const linkInput = screen.getByLabelText('QQ 音乐歌单链接或歌单 ID');
    await user.type(linkInput, 'https://y.qq.com/n/ryqq/playlist/7503734031');
    await user.click(screen.getByRole('button', { name: '解析歌单' }));
    await waitFor(() => {
      expect(api.collectionPage).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'sess_main',
          kind: 'playlist',
          shareUrl: 'https://y.qq.com/n/ryqq/playlist/7503734031',
        })
      );
    });
  });

  it('supports phone verification login flow passing verification code as string', async () => {
    const user = userEvent.setup();
    const api = createBaseApi({
      sessionGet: vi.fn().mockResolvedValue({
        state: 'signedOut',
        sessionId: null,
        displayName: null,
      }),
    });

    render(<App api={api} />);

    await user.click(await screen.findByTestId('header-login-btn'));
    await user.click(screen.getByRole('tab', { name: '手机号' }));

    await user.type(screen.getByPlaceholderText('输入手机号'), '13800138000');
    await user.click(screen.getByRole('button', { name: '发送验证码' }));

    expect(api.loginStart).toHaveBeenCalledWith({
      method: 'phone',
      phone: '13800138000',
      countryCode: '86',
    });

    const codeInput = await screen.findByPlaceholderText('输入收到的验证码');
    await user.type(codeInput, '042918');
    await user.click(screen.getByRole('button', { name: '验证并登录' }));

    expect(api.loginVerify).toHaveBeenCalledWith({
      loginId: 'login_1',
      code: '042918',
    });
  });

  it('renders About page with ONLY Amamiyaren as developer and required license notices', async () => {
    const user = userEvent.setup();
    const api = createBaseApi();
    render(<App api={api} />);

    await user.click(screen.getByRole('button', { name: '关于' }));

    const developerEl = await screen.findByTestId('about-developer');
    expect(developerEl).toHaveTextContent(/^Amamiyaren$/);
    expect(screen.getByTestId('about-version')).toHaveTextContent(/^v1\.0\.2$/);
    expect(screen.queryByText(/alien/i)).not.toBeInTheDocument();

    const licensesEl = screen.getByTestId('about-licenses');
    expect(licensesEl).toHaveTextContent('MIT License');
    expect(licensesEl).toHaveTextContent('Apache-2.0');
    expect(licensesEl).toHaveTextContent('ISC License');
  });
});
