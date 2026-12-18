import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './kuberix-theme.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installApiBaseInterceptor } from './services/autoTrack';
import { clearLegacyAuthStorage } from './services/authSession';

installApiBaseInterceptor();
clearLegacyAuthStorage();

// Register Service Worker in external module script (CSP-safe, no inline script in index.html)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting) {
          window.dispatchEvent(new CustomEvent('kuberix:sw-update', { detail: { registration: reg } }));
        }
        // Periodic + on-resume update checks; the update prompt itself is
        // shown by App and only reloads after controllerchange.
        const checkForUpdate = () => void reg.update().catch(() => {});
        window.setInterval(checkForUpdate, 60 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate();
        });
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent('kuberix:sw-update', { detail: { registration: reg } }));
            }
          });
        });
      })
      .catch(() => {
        // Ignore registration failure in restricted webviews
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
