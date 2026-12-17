/**
 * Lightweight, zero-PII client performance monitor.
 * Records Core Web Vitals (FCP, LCP, CLS, INP) and optional JS heap snapshot
 * quietly onto `window.__dauPerfMetrics` for engineering diagnostics without
 * rendering any UI chrome or sending network traffic.
 */

let _initialized = false;

export function initPerfMonitor() {
  if (_initialized || typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return;
  }
  _initialized = true;

  const metrics = {
    fcpMs: null,
    lcpMs: null,
    cls: 0,
    inpMs: 0,
    longTaskCount: 0,
    maxLongTaskMs: 0,
    getMemoryMB() {
      const mem = performance && /** @type {any} */ (performance).memory;
      if (!mem) return null;
      return {
        usedMB: Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10,
        totalMB: Math.round((mem.totalJSHeapSize / (1024 * 1024)) * 10) / 10,
        limitMB: Math.round((mem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10,
      };
    },
  };

  /** @type {any} */ (window).__dauPerfMetrics = metrics;

  const observeSafe = (options, cb) => {
    try {
      const po = new PerformanceObserver((list) => {
        cb(list.getEntries());
      });
      po.observe(options);
      return po;
    } catch {
      return null;
    }
  };

  // First Contentful Paint
  observeSafe({ type: "paint", buffered: true }, (entries) => {
    for (const entry of entries) {
      if (entry.name === "first-contentful-paint") {
        metrics.fcpMs = Math.round(entry.startTime);
      }
    }
  });

  // Largest Contentful Paint
  observeSafe({ type: "largest-contentful-paint", buffered: true }, (entries) => {
    const last = entries[entries.length - 1];
    if (last) {
      metrics.lcpMs = Math.round(last.startTime);
    }
  });

  // Cumulative Layout Shift
  observeSafe({ type: "layout-shift", buffered: true }, (entries) => {
    for (const entry of entries) {
      const ls = /** @type {any} */ (entry);
      if (!ls.hadRecentInput) {
        metrics.cls = Math.round((metrics.cls + (ls.value || 0)) * 10000) / 10000;
      }
    }
  });

  // Interaction to Next Paint (worst event duration)
  observeSafe({ type: "event", buffered: true, durationThreshold: 40 }, (entries) => {
    for (const entry of entries) {
      const dur = Math.round(entry.duration || 0);
      if (dur > metrics.inpMs) metrics.inpMs = dur;
    }
  });

  // Long Tasks (>50ms main thread blocks)
  observeSafe({ type: "longtask", buffered: true }, (entries) => {
    for (const entry of entries) {
      metrics.longTaskCount += 1;
      const dur = Math.round(entry.duration || 0);
      if (dur > metrics.maxLongTaskMs) metrics.maxLongTaskMs = dur;
    }
  });
}
