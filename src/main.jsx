import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { migrateLegacySettings } from '@/lib/settingsStore'
import { initPerfMonitor } from '@/lib/perfMonitor'

// Start lightweight zero-UI Web Vitals observer
initPerfMonitor();

// Suppress harmless ResizeObserver loop errors globally
window.addEventListener('error', (e) => {
  if (e.message && e.message.includes('ResizeObserver')) {
    e.stopImmediatePropagation();
  }
});

// Prevent Firebase Auth's internal gapi iframe ping timeout from surfacing as an
// uncaught promise rejection; explicit sign-in flows handle network errors directly.
window.addEventListener('unhandledrejection', (e) => {
  const reason = e?.reason;
  if (
    reason &&
    reason.name === 'FirebaseError' &&
    reason.code === 'auth/network-request-failed'
  ) {
    e.preventDefault();
  }
});

// Migrate old dev_* localStorage keys to new system
migrateLegacySettings();

// Apply dark mode instantly before render (from new key, fallback old key)
try {
  const newDark = localStorage.getItem("devs_dark_mode");
  const oldDark = localStorage.getItem("dev_dark_mode");
  if ((newDark || oldDark) === "true") {
    document.documentElement.classList.add("dark");
  }
} catch(e) {}

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)

// Register Service Worker for PWA (installable app + offline support).
// In dev we do NOT register a worker — we unregister any existing one and
// wipe caches, so a stale worker from a prior session can't cache-serve an
// old/broken Vite bundle (the root cause of "dispatcher.useState is null").
// Inside the Android app (Capacitor) the files are bundled locally, so a service
// worker is unnecessary and could serve stale copies after an app update.
const isNativeApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

if ("serviceWorker" in navigator && !isNativeApp) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});
    if (window.caches) {
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
    }
  } else {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((registration) => {
          window.addEventListener("online", () => {
            registration.update().catch(() => {});
          });
        })
        .catch(() => {});

      // Ask the browser to persist IndexedDB & CacheStorage so downloaded books aren't evicted
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        navigator.storage.persisted?.()
          .then((already) => {
            if (!already) return navigator.storage.persist();
            return true;
          })
          .catch(() => {});
      }
    });
  }
}