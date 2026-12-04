import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installGlobalApiFetchGuard, purgeApiServiceWorkerCaches } from './lib/safeJson.ts';
import './index.css';

installGlobalApiFetchGuard();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const host = window.location.hostname.toLowerCase();
    const isDevPreview =
      host.startsWith('ais-dev-') || host === 'localhost' || host === '127.0.0.1';

    void purgeApiServiceWorkerCaches();

    if (isDevPreview) {
      // Unregister stale SW registrations on dev preview hosts so Vite live modules and /api/* responses are never stale-cached
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .catch(() => {
          // Non-fatal in sandboxed iframe previews
        });
    } else {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => {
          // Non-fatal in sandboxed iframe previews
        });
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
