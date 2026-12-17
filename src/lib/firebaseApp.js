import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Initialize Auth WITHOUT popupRedirectResolver on startup so Firebase does not
// proactively open a cross-origin gapi auth iframe (`/__/auth/iframe`) on mobile,
// Safari, iOS, or inside preview iframes before the user initiates sign-in.
// Pass `browserPopupRedirectResolver` on-demand to signInWithPopup / signInWithRedirect / getRedirectResult.
let authInstance;
try {
  authInstance = initializeAuth(firebaseApp, {
    persistence: [
      indexedDBLocalPersistence,
      browserLocalPersistence,
      browserSessionPersistence,
    ],
  });
} catch {
  authInstance = getAuth(firebaseApp);
}

export const auth = authInstance;
export { browserPopupRedirectResolver };

const PENDING_REDIRECT_PREFIX = 'dau_fb_pending_redirect_';

export function markRedirectSignInPending(scope = 'google') {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${PENDING_REDIRECT_PREFIX}${scope}`, String(Date.now()));
    }
  } catch {
    // ignore storage errors
  }
}

export function consumeRedirectSignInPending(scope = 'google') {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const key = `${PENDING_REDIRECT_PREFIX}${scope}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return false;
    sessionStorage.removeItem(key);
    const ts = Number(raw);
    // Only consider redirects initiated within the last 10 minutes
    return Number.isFinite(ts) && Date.now() - ts < 10 * 60 * 1000;
  } catch {
    return false;
  }
}
