import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { LoginModal } from '../components/LoginModal';
import {
  ContractError,
  DesktopApi,
  DownloadStartParams,
  Login,
  Session,
  Song,
  Task,
} from '../api/contract';

function createMockApi(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_v2',
    displayName: '林深见鹿',
    avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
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
      listId: 'fav_v2',
      items: [
        {
          mid: 'mid_null_q',
          title: '未知音质可下载曲',
          artists: ['周深'],
          albumMid: '0008htf31RWknJ',
          albumTitle: '桂花谣',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?max_age=2592000',
          qualities: null,
        },
        {
          mid: 'mid_empty_q',
          title: '缺音质标注可下载曲',
          artists: ['独立歌手'],
          albumMid: '000CVCqK4aEW0M',
          albumTitle: '起风了',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M000000CVCqK4aEW0M.jpg?max_age=2592000',
          qualities: [],
        },
      ] satisfies Song[],
      total: 2,
      nextCursor: null,
    }),
    searchSongs: vi.fn(),
    searchCollections: vi.fn(),
    collectionPage: vi.fn(),
    destinationChoose: vi.fn().mockResolvedValue({
      destinationId: 'dest_v2',
      displayPath: 'D:\\Music\\拾音',
    }),
    downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => ({
      batchId: 'b_1',
      tasks: params.selectedMids.map((mid, idx) => ({
        batchId: 'b_1',
        taskId: `t_${idx + 1}`,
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
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockRejectedValue({ code: 'UNAVAILABLE', retryable: false }),
    ...overrides,
  };
}

describe('Concurrency persistence, QR polling stability, user avatar, quality fallback & queued vs downloading', () => {
  it('defaults concurrency to 4, persists 1-10 updates, and passes concurrency on normal, submission retry, and failed-task retry calls', async () => {
    const user = userEvent.setup();
    const calls: DownloadStartParams[] = [];
    let pushProgress!: (task: Task) => void;
    let submitAttempt = 0;

    const api = createMockApi({
      downloadWatch: vi.fn().mockImplementation(async ({ onProgress }) => {
        pushProgress = onProgress;
        return () => {};
      }),
      downloadStart: vi.fn().mockImplementation(async (params: DownloadStartParams) => {
        calls.push(params);
        submitAttempt += 1;
        if (submitAttempt === 1) {
          throw { code: 'NETWORK', retryable: true } satisfies ContractError;
        }
        const batchId = `batch_${submitAttempt}`;
        return {
          batchId,
          tasks: params.selectedMids.map((mid, idx) => ({
            batchId,
            taskId: `${batchId}_t_${idx + 1}`,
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

    const { unmount } = render(<App api={api} />);

    // Open Settings and verify default concurrency is 4, then change to 6.
    await user.click(screen.getByRole('button', { name: '下载设置' }));
    expect(screen.getByTestId('concurrency-value')).toHaveTextContent('4');

    await user.click(screen.getByRole('button', { name: '6 首' }));
    expect(screen.getByTestId('concurrency-value')).toHaveTextContent('6');
    expect(window.localStorage.getItem('musicdown.ui.concurrency')).toBe('6');

    // Remount app and confirm persisted concurrency = 6.
    unmount();
    render(<App api={api} />);

    // Both unknown-quality and empty-quality songs (non-empty mid) are selectable & downloadable!
    const cbNullQ = await screen.findByLabelText('选择 未知音质可下载曲');
    const cbEmptyQ = screen.getByLabelText('选择 缺音质标注可下载曲');
    expect(cbNullQ).toBeEnabled();
    expect(cbEmptyQ).toBeEnabled();
    expect(screen.getByLabelText('下载 缺音质标注可下载曲')).toBeEnabled();

    await user.click(screen.getByTestId('select-all-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('selected-count-pill')).toHaveTextContent('已选 2 首');
    });

    // First download_start fails retryably -> must send concurrency: 6.
    await user.click(screen.getByTestId('hero-download-selected'));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].concurrency).toBe(6);

    // Retry submission reuses exact requestId AND concurrency: 6.
    await user.click(await screen.findByTestId('retry-submission-btn'));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].requestId).toBe(calls[0].requestId);
    expect(calls[1].concurrency).toBe(6);

    // Mark second task as failed, then retry failed task -> sends NEW requestId + concurrency: 6.
    act(() => {
      pushProgress({
        batchId: 'batch_2',
        taskId: 'batch_2_t_2',
        mid: 'mid_empty_q',
        seq: 3,
        state: 'failed',
        bytesDone: 0,
        bytesTotal: null,
        qualityRequested: 'flac',
        qualityUsed: null,
        outputPath: null,
        errorCode: 'NETWORK',
      });
    });

    await user.click(screen.getByRole('button', { name: /下载中心/ }));
    await user.click(await screen.findByTestId('retry-all-failed-btn'));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].requestId).not.toBe(calls[1].requestId);
    expect(calls[2].selectedMids).toEqual(['mid_empty_q']);
    expect(calls[2].concurrency).toBe(6);
  });

  it('displays real user displayName and avatarUrl (data:image/https) and gracefully falls back on image error', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    render(<App api={api} />);

    const accountPill = await screen.findByTestId('account-pill');
    expect(accountPill).toHaveTextContent('林深见鹿');

    const avatarImg = within(accountPill).getByAltText('林深见鹿 头像') as HTMLImageElement;
    expect(avatarImg.getAttribute('src')).toContain('data:image/png;base64,');

    // Open popover -> shows real avatar and displayName there too.
    await user.click(accountPill);
    expect(screen.getByRole('menu')).toHaveTextContent('林深见鹿');

    // Simulate avatar error -> falls back cleanly to initial without losing displayName.
    fireEvent.error(avatarImg);
    await waitFor(() => {
      expect(accountPill.querySelector('[data-avatar-state="fallback"]')).toBeTruthy();
    });
    expect(accountPill).toHaveTextContent('林深见鹿');
  });

  it('preserves QR across waiting/scanned polls with null or empty qrDataUrl, retries transient errors without clearing QR, stops polling on expired with overlay & one-click refresh', async () => {
    const user = userEvent.setup();
    let pollStep = 0;
    let startStep = 0;
    const onClose = vi.fn();
    const onSignedIn = vi.fn();

    const loginStart = vi.fn().mockImplementation(async (): Promise<Login> => {
      startStep += 1;
      return {
        loginId: `qr_${startStep}`,
        state: 'waiting',
        qrDataUrl: `data:image/png;base64,QR_IMAGE_DATA_${startStep}`,
        session: null,
      };
    });

    const loginPoll = vi.fn().mockImplementation(async ({ loginId }: { loginId: string }): Promise<Login> => {
      if (loginId === 'qr_2') {
        return {
          loginId,
          state: 'waiting',
          qrDataUrl: null,
          session: null,
        };
      }
      pollStep += 1;
      if (pollStep === 1) {
        // Backend omits qrDataUrl (null) during waiting poll -> UI MUST preserve QR!
        return {
          loginId,
          state: 'waiting',
          qrDataUrl: null,
          session: null,
        };
      }
      if (pollStep === 2) {
        // Backend returns empty string qrDataUrl during waiting poll -> UI MUST STILL preserve QR!
        return {
          loginId,
          state: 'waiting',
          qrDataUrl: '',
          session: null,
        };
      }
      if (pollStep === 3) {
        // Transient network error -> UI MUST keep QR & retry automatically!
        throw { code: 'NETWORK', retryable: true } satisfies ContractError;
      }
      if (pollStep === 4) {
        // Scanned poll with null qrDataUrl -> UI MUST STILL preserve QR!
        return {
          loginId,
          state: 'scanned',
          qrDataUrl: null,
          session: null,
        };
      }
      // Truly expired -> stop polling, show expired mask & one-click refresh.
      return {
        loginId,
        state: 'expired',
        qrDataUrl: null,
        session: null,
      };
    });

    const api = createMockApi({ loginStart, loginPoll });

    const { rerender } = render(
      <LoginModal
        open
        api={api}
        onClose={onClose}
        onSignedIn={onSignedIn}
        pollIntervalMs={20}
      />
    );

    // QR initially rendered.
    const qrImg = await screen.findByAltText('QQ登录二维码');
    expect(qrImg).toHaveAttribute('src', 'data:image/png;base64,QR_IMAGE_DATA_1');

    // Parent re-render with fresh inline callbacks must NOT re-trigger loginStart!
    rerender(
      <LoginModal
        open
        api={api}
        onClose={() => onClose()}
        onSignedIn={(s) => onSignedIn(s)}
        pollIntervalMs={20}
      />
    );
    expect(loginStart).toHaveBeenCalledTimes(1);

    // Accidental backdrop click while QR is waiting must NOT close modal.
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();

    // Polls 1 (null qr), 2 ("" qr), 3 (NETWORK transient), 4 (scanned, null qr): QR stays visible!
    await waitFor(
      () => {
        expect(screen.getByTestId('qr-state-text')).toHaveTextContent('已扫描');
      },
      { timeout: 4000 }
    );
    expect(screen.getByAltText('QQ登录二维码')).toHaveAttribute(
      'src',
      'data:image/png;base64,QR_IMAGE_DATA_1'
    );

    // Poll 5 (expired) -> shows expired overlay mask + one-click refresh button, clears expired <img>.
    await waitFor(
      () => {
        expect(screen.getByTestId('qr-expired-overlay')).toBeInTheDocument();
      },
      { timeout: 4000 }
    );
    expect(screen.getByTestId('qr-expired-overlay')).toHaveTextContent('二维码已过期');
    expect(screen.getByTestId('qr-state-text')).toHaveTextContent('二维码已过期');
    expect(screen.queryByAltText('QQ登录二维码')).not.toBeInTheDocument();
    expect(screen.getByTestId('refresh-qr-btn')).toHaveTextContent('重新获取二维码');

    // Confirm NO infinite polling after expiry: poll count stays frozen!
    const pollsAtExpiry = loginPoll.mock.calls.length;
    await new Promise((r) => setTimeout(r, 90));
    expect(loginPoll.mock.calls.length).toBe(pollsAtExpiry);

    // One-click refresh right on the expired overlay fetches a brand-new QR cleanly.
    await user.click(screen.getByTestId('qr-expired-refresh-btn'));
    const refreshedImg = await screen.findByAltText('QQ登录二维码');
    expect(refreshedImg).toHaveAttribute('src', 'data:image/png;base64,QR_IMAGE_DATA_2');
    expect(loginStart).toHaveBeenCalledTimes(2);
  });

  it('keeps QR image visible without blanking even when repeated network poll failures pause auto-polling, and allows resuming', async () => {
    const user = userEvent.setup();
    let failCount = 0;
    const loginPoll = vi.fn().mockImplementation(async (): Promise<Login> => {
      failCount += 1;
      if (failCount <= 7) {
        throw { code: 'NETWORK', retryable: true } satisfies ContractError;
      }
      return {
        loginId: 'qr_net',
        state: 'waiting',
        qrDataUrl: null,
        session: null,
      };
    });

    const api = createMockApi({
      loginStart: vi.fn().mockResolvedValue({
        loginId: 'qr_net',
        state: 'waiting',
        qrDataUrl: 'data:image/png;base64,QR_NET_STAY',
        session: null,
      } satisfies Login),
      loginPoll,
    });

    render(
      <LoginModal
        open
        api={api}
        onClose={vi.fn()}
        onSignedIn={vi.fn()}
        pollIntervalMs={5}
      />
    );

    expect(await screen.findByAltText('QQ登录二维码')).toHaveAttribute(
      'src',
      'data:image/png;base64,QR_NET_STAY'
    );

    // Wait for bounded retries to finish and show error banner with "继续检测".
    const resumeBtn = await screen.findByTestId('resume-poll-btn', undefined, {
      timeout: 15000,
    });
    // QR image MUST still be visible — NEVER cleared on network failures!
    expect(screen.getByAltText('QQ登录二维码')).toHaveAttribute(
      'src',
      'data:image/png;base64,QR_NET_STAY'
    );

    // No runaway infinite requests after stopping.
    const callsAfterPause = loginPoll.mock.calls.length;
    await new Promise((r) => setTimeout(r, 80));
    expect(loginPoll.mock.calls.length).toBe(callsAfterPause);

    // Clicking "继续检测" resumes polling and clears the error once network recovers.
    await user.click(resumeBtn);
    await waitFor(
      () => {
        expect(screen.queryByTestId('resume-poll-btn')).not.toBeInTheDocument();
      },
      { timeout: 3000 }
    );
    expect(screen.getByAltText('QQ登录二维码')).toHaveAttribute(
      'src',
      'data:image/png;base64,QR_NET_STAY'
    );
  }, 20000);

  it('clearly distinguishes queued vs actively downloading tasks and displays actual fallback quality', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      downloadList: vi.fn().mockResolvedValue([
        {
          batchId: 'b_mix',
          taskId: 't_downloading',
          mid: 'mid_null_q',
          seq: 2,
          state: 'downloading',
          bytesDone: 5_000_000,
          bytesTotal: 10_000_000,
          qualityRequested: 'MASTER',
          qualityUsed: '320',
          outputPath: null,
          errorCode: null,
        },
        {
          batchId: 'b_mix',
          taskId: 't_queued',
          mid: 'mid_empty_q',
          seq: 1,
          state: 'queued',
          bytesDone: 0,
          bytesTotal: null,
          qualityRequested: 'MASTER',
          qualityUsed: null,
          outputPath: null,
          errorCode: null,
        },
      ] satisfies Task[]),
    });

    render(<App api={api} />);

    // Bottom dock transfer pill distinguishes downloading vs queued.
    expect(await screen.findByTestId('dock-transfer-pill')).toHaveTextContent(
      '下载中 1 · 排队 1'
    );

    await user.click(screen.getByRole('button', { name: /下载中心/ }));

    expect(screen.getByTestId('downloads-active-downloading-count')).toHaveTextContent('1');
    expect(screen.getByTestId('downloads-queued-count')).toHaveTextContent('1');

    const list = screen.getByTestId('download-task-list');
    const downloadingCard = list.querySelector('[data-task-id="t_downloading"]') as HTMLElement;
    const queuedCard = list.querySelector('[data-task-id="t_queued"]') as HTMLElement;

    expect(downloadingCard).toHaveTextContent('50%');
    expect(downloadingCard).toHaveTextContent('回退');
    expect(downloadingCard).toHaveTextContent('母带');
    expect(downloadingCard).toHaveTextContent('320k');

    expect(queuedCard).toHaveTextContent('等待并发槽位，尚未开始下载');
    expect(queuedCard).toHaveTextContent('首选 母带');
  });
});
