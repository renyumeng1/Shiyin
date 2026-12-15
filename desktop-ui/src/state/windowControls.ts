import { MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauriRuntime } from '../api/tauriClient';

export interface WindowController {
  readonly supported: boolean;
  isMaximized(): Promise<boolean>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  startDragging(): Promise<void>;
  onResized(listener: () => void): Promise<() => void>;
}

const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'a',
  'label',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menu"]',
  '[role="dialog"]',
  '[role="listbox"]',
  '[role="option"]',
  '[contenteditable="true"]',
  '[data-no-drag="true"]',
].join(',');

export function isWindowDragBlockedTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) {
    return false;
  }
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

export function createTauriWindowController(): WindowController {
  const appWindow = getCurrentWindow();
  return {
    supported: true,
    isMaximized: () => appWindow.isMaximized(),
    minimize: () => appWindow.minimize(),
    toggleMaximize: () => appWindow.toggleMaximize(),
    close: () => appWindow.close(),
    startDragging: () => appWindow.startDragging(),
    onResized: (listener) => appWindow.onResized(() => listener()),
  };
}

export function createPreviewWindowController(): WindowController {
  let maximized = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) {
      fn();
    }
  };

  return {
    supported: false,
    async isMaximized() {
      return maximized;
    },
    async minimize() {
      // No-op in browser preview mode.
    },
    async toggleMaximize() {
      maximized = !maximized;
      notify();
    },
    async close() {
      // No-op in browser preview mode.
    },
    async startDragging() {
      // No-op in browser preview mode.
    },
    async onResized(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createDefaultWindowController(): WindowController {
  return isTauriRuntime()
    ? createTauriWindowController()
    : createPreviewWindowController();
}

export function useWindowControls(injected?: WindowController) {
  const controller = useMemo(
    () => injected ?? createDefaultWindowController(),
    [injected]
  );

  const [isMaximized, setIsMaximized] = useState(false);
  const [isFocused, setIsFocused] = useState(() =>
    typeof document !== 'undefined' ? document.hasFocus() : true
  );
  const mountedRef = useRef(true);

  const syncMaximized = useCallback(async () => {
    try {
      const next = await controller.isMaximized();
      if (mountedRef.current) {
        setIsMaximized(next);
      }
    } catch {
      // Ignore transient window query errors.
    }
  }, [controller]);

  useEffect(() => {
    mountedRef.current = true;
    void syncMaximized();

    let unlistenTauri: (() => void) | null = null;
    let active = true;

    void controller
      .onResized(() => {
        void syncMaximized();
      })
      .then((unsub) => {
        if (!active) {
          unsub();
          return;
        }
        unlistenTauri = unsub;
      })
      .catch(() => {});

    const handleResize = () => {
      void syncMaximized();
    };
    const handleFocus = () => setIsFocused(true);
    const handleBlur = () => setIsFocused(false);

    window.addEventListener('resize', handleResize);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      active = false;
      mountedRef.current = false;
      unlistenTauri?.();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [controller, syncMaximized]);

  const minimize = useCallback(async () => {
    try {
      await controller.minimize();
    } catch {
      // Ignore if window is unavailable.
    }
  }, [controller]);

  const toggleMaximize = useCallback(async () => {
    try {
      await controller.toggleMaximize();
      await syncMaximized();
    } catch {
      // Ignore if window is unavailable.
    }
  }, [controller, syncMaximized]);

  const close = useCallback(async () => {
    try {
      await controller.close();
    } catch {
      // Ignore if window is unavailable.
    }
  }, [controller]);

  const handleDragMouseDown = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (e.button !== 0) {
        return;
      }
      if (isWindowDragBlockedTarget(e.target)) {
        return;
      }
      if (e.detail === 2) {
        e.preventDefault();
        void toggleMaximize();
        return;
      }
      if (e.detail === 1) {
        void controller.startDragging().catch(() => {});
      }
    },
    [controller, toggleMaximize]
  );

  return {
    isMaximized,
    isFocused,
    supported: controller.supported,
    minimize,
    toggleMaximize,
    close,
    handleDragMouseDown,
  };
}
