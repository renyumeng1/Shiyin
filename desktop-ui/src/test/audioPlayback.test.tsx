import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createPreviewClient } from '../api/previewClient';
import {
  ContractError,
  DesktopApi,
  PlayResolveParams,
  PlayResolveResult,
  Session,
  Song,
} from '../api/contract';

function createTestableAudioElement() {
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
    loadSpy,
    emitMetadata(seconds: number) {
      durationValue = seconds;
      audio.dispatchEvent(new Event('loadedmetadata'));
    },
    emitTimeUpdate(seconds: number) {
      currentTimeValue = seconds;
      audio.dispatchEvent(new Event('timeupdate'));
    },
    emitEnded() {
      pausedValue = true;
      endedValue = true;
      currentTimeValue = durationValue;
      audio.dispatchEvent(new Event('ended'));
    },
    emitMediaError() {
      pausedValue = true;
      audio.dispatchEvent(new Event('error'));
    },
  };
}

const SAMPLE_SONGS: Song[] = [
  {
    mid: 'mid_play_1',
    title: '桂花谣',
    artists: ['周深'],
    albumMid: '0008htf31RWknJ',
    albumTitle: '桂花谣',
    coverUrl:
      'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?max_age=2592000',
    qualities: ['MASTER', 'flac', '320'],
  },
  {
    mid: 'mid_play_2',
    title: '起风了',
    artists: ['周深'],
    albumMid: '000CVCqK4aEW0M',
    albumTitle: '起风了',
    coverUrl:
      'https://y.qq.com/music/photo_new/T002R800x800M000000CVCqK4aEW0M.jpg?max_age=2592000',
    qualities: ['flac', '320'],
  },
  {
    mid: 'mid_play_3',
    title: '若梦',
    artists: ['周深'],
    albumMid: '0025JWkx1h0vuU',
    albumTitle: '若梦',
    coverUrl:
      'https://y.qq.com/music/photo_new/T002R800x800M0000025JWkx1h0vuU.jpg?max_age=2592000',
    qualities: ['320'],
  },
  {
    mid: '',
    title: '失效无MID曲目',
    artists: ['未知'],
    albumMid: null,
    albumTitle: null,
    coverUrl: null,
    qualities: [],
  },
];

function createPlaybackMockApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_play_1',
    displayName: 'Amamiyaren',
    avatarUrl: 'data:image/png;base64,AAA',
  };

  return {
    mode: 'tauri',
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
      listId: 'fav_play_list',
      items: SAMPLE_SONGS,
      total: SAMPLE_SONGS.length,
      nextCursor: null,
    }),
    searchSongs: vi.fn().mockResolvedValue({
      listId: 'search_play_list',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    searchCollections: vi.fn().mockResolvedValue({
      listId: 'col_search',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    collectionPage: vi.fn().mockResolvedValue({
      listId: 'col_page',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'dest_play',
      displayPath: 'D:\\Music\\拾音',
    }),
    downloadStart: vi.fn().mockResolvedValue({ batchId: null, tasks: [] }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockImplementation(
      async ({ mid }: PlayResolveParams): Promise<PlayResolveResult> => ({
        url: `https://stream.qq.invalid/signed/${mid}?vkey=SECRET_TOKEN_${mid}`,
        quality: mid === 'mid_play_1' ? 'flac' : '320',
      })
    ),
    ...overrides,
  };
}

describe('Direct audio playback, independence from selection, session cleanup, and Settings directory hints', () => {
  it('plays via real HTMLAudioElement without altering download selection, supports pause/seek/volume/prev/next/auto-next, and never leaks URL to DOM or storage', async () => {
    const user = userEvent.setup();
    const media = createTestableAudioElement();
    const api = createPlaybackMockApi();

    const { container } = render(<App api={api} audioElement={media.audio} />);

    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    // Empty-MID record play button is strictly disabled.
    expect(screen.getByLabelText('失效无MID曲目 不可播放')).toBeDisabled();

    // Check song 2 for download -> must NEVER trigger playResolve!
    await user.click(screen.getByLabelText('选择 起风了'));
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');
    expect(api.playResolve).not.toHaveBeenCalled();

    // Playback uses the listening preference without changing the selection.
    await user.click(screen.getByLabelText('播放 桂花谣'));

    await waitFor(() => {
      expect(api.playResolve).toHaveBeenCalledWith({
        sessionId: 'sess_play_1',
        listId: 'fav_play_list',
        mid: 'mid_play_1',
        quality: '320',
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute(
        'data-player-status',
        'playing'
      );
    });

    // Selection is completely unaffected (song 2 still selected, song 1 still unselected).
    expect((screen.getByLabelText('选择 桂花谣') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('选择 起风了') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 1 首');
    expect(screen.getByTestId('dock-download-selected')).toBeEnabled();

    // Bottom player displays cover, title, artist, quality badge.
    const playerBar = screen.getByTestId('player-bar');
    expect(within(playerBar).getByTestId('player-track-title')).toHaveTextContent('桂花谣');
    expect(within(playerBar).getByTestId('player-quality-badge')).toHaveTextContent('FLAC');
    expect(within(playerBar).getByAltText('桂花谣')).toHaveAttribute(
      'src',
      expect.stringContaining('0008htf31RWknJ.jpg')
    );

    // Security invariant: temporary signed URL exists ONLY in memory on detached audio element,
    // NEVER in DOM innerHTML and NEVER in localStorage!
    expect(media.audio.src).toContain('SECRET_TOKEN_mid_play_1');
    expect(container.innerHTML).not.toContain('SECRET_TOKEN_mid_play_1');
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i)!;
      expect(window.localStorage.getItem(k)).not.toContain('SECRET_TOKEN_');
    }

    // Metadata + timeupdate + Seek slider dragging/changing updates audio.currentTime.
    act(() => {
      media.emitMetadata(215);
      media.emitTimeUpdate(32);
    });
    expect(screen.getByTestId('player-duration')).toHaveTextContent('03:35');
    expect(screen.getByTestId('player-current-time')).toHaveTextContent('00:32');

    const seekSlider = screen.getByTestId('player-seek-slider') as HTMLInputElement;
    expect(seekSlider).toBeEnabled();
    fireEvent.change(seekSlider, { target: { value: '95' } });
    expect(media.audio.currentTime).toBe(95);
    expect(screen.getByTestId('player-current-time')).toHaveTextContent('01:35');

    // Volume slider & Mute toggle update real HTMLAudioElement.
    const volumeSlider = screen.getByTestId('player-volume-slider') as HTMLInputElement;
    fireEvent.change(volumeSlider, { target: { value: '0.45' } });
    expect(media.audio.volume).toBeCloseTo(0.45, 2);
    expect(media.audio.muted).toBe(false);

    await user.click(screen.getByTestId('player-mute-btn'));
    expect(media.audio.muted).toBe(true);
    expect(media.audio.volume).toBe(0);

    await user.click(screen.getByTestId('player-mute-btn'));
    expect(media.audio.muted).toBe(false);
    expect(media.audio.volume).toBeCloseTo(0.45, 2);

    // Pause and resume via bottom bar button.
    await user.click(screen.getByTestId('player-play-pause-btn'));
    expect(media.pauseSpy).toHaveBeenCalled();
    expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'paused');

    await user.click(screen.getByTestId('player-play-pause-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute(
        'data-player-status',
        'playing'
      );
    });

    // Ended event automatically advances to next song (起风了)!
    act(() => {
      media.emitEnded();
    });
    await waitFor(() => {
      expect(api.playResolve).toHaveBeenCalledWith({
        sessionId: 'sess_play_1',
        listId: 'fav_play_list',
        mid: 'mid_play_2',
        quality: '320',
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId('player-track-title')).toHaveTextContent('起风了');
      expect(screen.getByTestId('player-quality-badge')).toHaveTextContent('320k');
    });

    // Next button -> 若梦; Prev button -> 起风了.
    await user.click(screen.getByTestId('player-next-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('player-track-title')).toHaveTextContent('若梦');
    });
    expect(screen.getByTestId('player-next-btn')).toBeDisabled();

    await user.click(screen.getByTestId('player-prev-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('player-track-title')).toHaveTextContent('起风了');
    });
  });

  it('stops playback, wipes audio src, and clears player state on sign-out and account switch', async () => {
    const user = userEvent.setup();
    const media = createTestableAudioElement();

    const api = createPlaybackMockApi({
      loginStart: vi.fn().mockResolvedValue({
        loginId: 'switch_1',
        state: 'signedIn',
        qrDataUrl: null,
        session: {
          state: 'signedIn',
          sessionId: 'sess_play_2',
          displayName: '新账号用户',
          avatarUrl: null,
        },
      }),
    });

    render(<App api={api} audioElement={media.audio} />);

    // Start playing song 1.
    await user.click(await screen.findByLabelText('播放 桂花谣'));
    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute(
        'data-player-status',
        'playing'
      );
    });
    expect(media.audio.getAttribute('src')).toContain('SECRET_TOKEN_mid_play_1');

    // Switch account -> must immediately pause, clear src, and reset player to idle.
    await user.click(screen.getByTestId('account-pill'));
    await user.click(screen.getByRole('menuitem', { name: '切换账号' }));

    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'idle');
    });
    expect(media.audio.getAttribute('src')).toBeNull();
    expect(media.loadSpy).toHaveBeenCalled();
    expect(screen.getByTestId('player-track-title')).toHaveTextContent('未在播放');

    // Play again under new session, then sign out -> stops and clears again.
    await user.click(await screen.findByLabelText('播放 桂花谣'));
    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute(
        'data-player-status',
        'playing'
      );
    });

    await user.click(screen.getByTestId('account-pill'));
    await user.click(screen.getByRole('menuitem', { name: '退出登录' }));

    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'idle');
    });
    expect(media.audio.getAttribute('src')).toBeNull();
    expect(screen.getByTestId('player-track-title')).toHaveTextContent('未在播放');
  });

  it('gives clear user feedback when no playback source is available or media fails to load', async () => {
    const user = userEvent.setup();
    const media = createTestableAudioElement();

    const api = createPlaybackMockApi({
      playResolve: vi.fn().mockImplementation(async ({ mid }: PlayResolveParams) => {
        if (mid === 'mid_play_1') {
          throw { code: 'UNAVAILABLE', retryable: false } satisfies ContractError;
        }
        return {
          url: 'https://stream.qq.invalid/broken.flac',
          quality: 'flac',
        };
      }),
    });

    render(<App api={api} audioElement={media.audio} />);

    // Case 1: play_resolve rejects with UNAVAILABLE.
    await user.click(await screen.findByLabelText('播放 桂花谣'));
    expect(await screen.findByTestId('player-error-text')).toHaveTextContent(
      '《桂花谣》暂无可用播放源'
    );
    expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'error');
    expect(media.audio.getAttribute('src')).toBeNull();

    // Case 2: audio element fires media error after loading.
    await user.click(screen.getByLabelText('播放 起风了'));
    await waitFor(() => {
      expect(screen.getByTestId('player-bar')).toHaveAttribute(
        'data-player-status',
        'playing'
      );
    });
    act(() => {
      media.emitMediaError();
    });
    expect(await screen.findByTestId('player-error-text')).toHaveTextContent(
      '《起风了》暂无可用播放源或音频加载失败'
    );
    expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'error');
    expect(media.audio.getAttribute('src')).toBeNull();
  });

  it('never fakes playback in browser preview mode and displays updated Settings directory hints', async () => {
    const user = userEvent.setup();
    const media = createTestableAudioElement();
    const previewApi = createPreviewClient();

    render(<App api={previewApi} audioElement={media.audio} />);

    const playBtn = await screen.findByLabelText('播放 桂花谣');
    await user.click(playBtn);

    expect(await screen.findByTestId('player-error-text')).toHaveTextContent(
      '浏览器预览模式暂不支持真实音频播放'
    );
    expect(screen.getByTestId('player-bar')).toHaveAttribute('data-player-status', 'error');
    expect(media.playSpy).not.toHaveBeenCalled();
    expect(media.audio.getAttribute('src')).toBeNull();

    // Navigate to Settings and verify automatic subdirectory classification hints.
    await user.click(screen.getByRole('button', { name: '下载设置' }));
    const hints = await screen.findByTestId('dir-layout-hints');
    expect(hints).toHaveTextContent('我喜欢');
    expect(hints).toHaveTextContent('每日推荐/日期');
    expect(hints).toHaveTextContent('歌单名');
  });
});
