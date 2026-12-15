import { DesktopApi } from './contract';
import { createAndroidClient, isAndroidRuntime } from './androidClient';
import { createPreviewClient } from './previewClient';
import { createTauriClient, isTauriRuntime } from './tauriClient';

export * from './contract';
export {
  isAndroidRuntime,
  createAndroidClient,
  isTauriRuntime,
  createTauriClient,
  createPreviewClient,
};

export function createDesktopApi(): DesktopApi {
  if (isAndroidRuntime()) {
    return createAndroidClient();
  }
  if (isTauriRuntime()) {
    return createTauriClient();
  }
  return createPreviewClient();
}
