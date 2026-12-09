import { useSyncExternalStore } from "react";

let currentOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
const subscribers = new Set();
let listenerAttached = false;

function ensureGlobalListeners() {
  if (listenerAttached || typeof window === "undefined") return;
  listenerAttached = true;
  const handleOnline = () => {
    currentOnline = true;
    subscribers.forEach((cb) => cb());
  };
  const handleOffline = () => {
    currentOnline = false;
    subscribers.forEach((cb) => cb());
  };
  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);
}

function subscribe(callback) {
  ensureGlobalListeners();
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
}

function getSnapshot() {
  return currentOnline;
}

/**
 * Hook to track online/offline status using a single shared global listener.
 * Returns { isOnline }
 */
export function useOnlineStatus() {
  const isOnline = useSyncExternalStore(subscribe, getSnapshot, () => true);
  return { isOnline };
}