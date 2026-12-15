import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { isAndroidRuntime } from './api/androidClient';
import { App } from './App';

try {
  const savedTheme = window.localStorage.getItem('musicdown.ui.theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    document.documentElement.dataset.theme = savedTheme;
  }
} catch {
  // Ignore storage access errors in restricted WebViews.
}

document.documentElement.dataset.platform = isAndroidRuntime() ? 'android' : 'desktop';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root mount element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>
);
