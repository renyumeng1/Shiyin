import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DesktopApi, Session } from '../api/contract';
import { WindowController } from '../state/windowControls';

function createMockApi(): DesktopApi {
  const session: Session = {
    state: 'signedIn',
    sessionId: 'sess_brand_1',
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
      listId: 'fav_brand',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    searchSongs: vi.fn().mockResolvedValue({
      listId: 'search_brand',
      items: [
        {
          mid: 'm_1',
          title: '桂花谣',
          artists: ['周深'],
          albumMid: '0008htf31RWknJ',
          albumTitle: '桂花谣',
          coverUrl:
            'https://y.qq.com/music/photo_new/T002R800x800M0000008htf31RWknJ.jpg?max_age=2592000',
          qualities: ['flac'],
        },
      ],
      total: 1,
      nextCursor: null,
    }),
    searchCollections: vi.fn().mockResolvedValue({
      listId: 'col_brand',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    collectionPage: vi.fn().mockResolvedValue({
      listId: 'col_p_brand',
      items: [],
      total: 0,
      nextCursor: null,
    }),
    destinationChoose: vi.fn().mockResolvedValue(null),
    downloadStart: vi.fn().mockResolvedValue({ batchId: null, tasks: [] }),
    downloadList: vi.fn().mockResolvedValue([]),
    downloadWatch: vi.fn().mockResolvedValue(() => {}),
    playResolve: vi.fn().mockRejectedValue({ code: 'UNAVAILABLE', retryable: false }),
  };
}

function createMockWindowController() {
  let maximized = false;
  let resizeCb: (() => void) | null = null;

  const controller: WindowController = {
    supported: true,
    isMaximized: vi.fn(async () => maximized),
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {
      maximized = !maximized;
    }),
    close: vi.fn(async () => {}),
    startDragging: vi.fn(async () => {}),
    onResized: vi.fn(async (listener: () => void) => {
      resizeCb = listener;
      return () => {
        resizeCb = null;
      };
    }),
  };

  return {
    controller,
    triggerExternalMaximize(next: boolean) {
      maximized = next;
      resizeCb?.();
    },
  };
}

describe('拾音 brand overhaul and integrated frameless titlebar', () => {
  it('replaces musicdown with 拾音 and shiyin icon across main shell and About page', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const { controller } = createMockWindowController();

    const { container } = render(<App api={api} windowController={controller} />);

    // Sidebar displays 拾音 + custom shiyin.png logo, no visible musicdown text.
    expect(screen.getByText('拾音')).toBeInTheDocument();
    expect(screen.getByAltText('拾音')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/musicdown/i);

    // About page displays 拾音, shiyin icon, developer ONLY Amamiyaren, and no musicdown.
    await user.click(screen.getByRole('button', { name: '关于' }));
    expect(await screen.findByTestId('about-brand-title')).toHaveTextContent(/^拾音$/);
    expect(screen.getByAltText('拾音 应用图标')).toBeInTheDocument();
    expect(screen.getByTestId('about-developer')).toHaveTextContent(/^Amamiyaren$/);
    expect(screen.getByTestId('about-version')).toHaveTextContent(/^v1\.0\.1$/);
    expect(container.textContent).not.toMatch(/musicdown/i);
  });

  it('wires minimize, maximize/restore, close, external resize sync, and focus state cleanly', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const { controller, triggerExternalMaximize } = createMockWindowController();

    const { container } = render(<App api={api} windowController={controller} />);

    const minBtn = screen.getByTestId('win-minimize-btn');
    const maxBtn = screen.getByTestId('win-maximize-btn');
    const closeBtn = screen.getByTestId('win-close-btn');

    expect(minBtn).toHaveAttribute('aria-label', '最小化窗口');
    expect(maxBtn).toHaveAttribute('aria-label', '最大化窗口');
    expect(closeBtn).toHaveAttribute('aria-label', '关闭窗口');

    await user.click(minBtn);
    expect(controller.minimize).toHaveBeenCalledTimes(1);

    await user.click(maxBtn);
    expect(controller.toggleMaximize).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(maxBtn).toHaveAttribute('aria-label', '还原窗口');
      expect(maxBtn).toHaveAttribute('aria-pressed', 'true');
      expect(container.querySelector('.app-shell')).toHaveAttribute('data-maximized', 'true');
    });

    // External OS Snap / unmaximize via onResized syncs UI back to maximize state.
    act(() => {
      triggerExternalMaximize(false);
    });
    await waitFor(() => {
      expect(maxBtn).toHaveAttribute('aria-label', '最大化窗口');
      expect(maxBtn).toHaveAttribute('aria-pressed', 'false');
      expect(container.querySelector('.app-shell')).toHaveAttribute('data-maximized', 'false');
    });

    // Focus / blur updates unfocused state on shell and window controls.
    fireEvent.blur(window);
    expect(container.querySelector('.app-shell')).toHaveAttribute('data-focused', 'false');
    fireEvent.focus(window);
    expect(container.querySelector('.app-shell')).toHaveAttribute('data-focused', 'true');

    await user.click(closeBtn);
    expect(controller.close).toHaveBeenCalledTimes(1);
  });

  it('drags and double-clicks on empty titlebar areas without interfering with search or account controls', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const { controller } = createMockWindowController();

    render(<App api={api} windowController={controller} />);

    // Single left mousedown on empty spacer triggers startDragging.
    const spacer = screen.getByTestId('titlebar-drag-spacer');
    fireEvent.mouseDown(spacer, { button: 0, detail: 1 });
    expect(controller.startDragging).toHaveBeenCalledTimes(1);

    // Double mousedown on empty spacer toggles maximize.
    fireEvent.mouseDown(spacer, { button: 0, detail: 2 });
    await waitFor(() => {
      expect(controller.toggleMaximize).toHaveBeenCalledTimes(1);
    });

    // Dragging/clicking on Search input NEVER triggers window drag or maximize, and search works!
    const searchInput = screen.getByLabelText('全局曲库搜索');
    fireEvent.mouseDown(searchInput, { button: 0, detail: 1 });
    fireEvent.mouseDown(searchInput, { button: 0, detail: 2 });
    expect(controller.startDragging).toHaveBeenCalledTimes(1);
    expect(controller.toggleMaximize).toHaveBeenCalledTimes(1);

    await user.type(searchInput, '周深{enter}');
    expect(await screen.findByLabelText('选择 桂花谣')).toBeInTheDocument();

    // Clicking Account pill opens account menu and NEVER triggers window drag.
    const accountPill = await screen.findByTestId('account-pill');
    fireEvent.mouseDown(accountPill, { button: 0, detail: 1 });
    await user.click(accountPill);
    expect(screen.getByRole('menuitem', { name: '退出登录' })).toBeInTheDocument();
    expect(controller.startDragging).toHaveBeenCalledTimes(1);
  });
});
