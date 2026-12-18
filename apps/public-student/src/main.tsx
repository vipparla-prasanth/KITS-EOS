import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import {
  attemptChunkErrorRecovery,
  hasAttemptedChunkRecovery,
} from './utils/chunkRecovery.ts'

// Controlled once-only recovery from stale dynamic chunk imports following new deployments
window.addEventListener('vite:preloadError', (event) => {
  const payload = event.payload;
  if (hasAttemptedChunkRecovery()) {
    console.error('[Vite] Chunk preload failed after recovery reload; rendering fallback UI.', payload ?? event);
    return;
  }
  console.warn('[Vite] Stale chunk detected after deployment, clearing cache and reloading once...', payload ?? event);
  void attemptChunkErrorRecovery('vite:preloadError', payload);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.warn('[PWA] Service worker registration error (non-fatal):', err);
      });
  });
}
