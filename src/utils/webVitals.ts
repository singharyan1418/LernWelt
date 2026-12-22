/**
 * Privacy-safe client Web Vitals & startup timing instrumentation.
 * Collects strictly numeric timing metrics (no tokens, emails, passwords, or PII).
 */
export interface LernWeltPerfSnapshot {
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number;
  inpMs: number | null;
  dashboardUsableMs: number | null;
  firstScreenMs: number | null;
}

declare global {
  interface Window {
    __LERNWELT_PERF__?: LernWeltPerfSnapshot;
  }
}

let initialized = false;
let clsTotal = 0;
let worstInpMs: number | null = null;

function ensureSnapshot(): LernWeltPerfSnapshot {
  if (!window.__LERNWELT_PERF__) {
    window.__LERNWELT_PERF__ = {
      ttfbMs: null,
      fcpMs: null,
      lcpMs: null,
      cls: 0,
      inpMs: null,
      dashboardUsableMs: null,
      firstScreenMs: null
    };
  }
  return window.__LERNWELT_PERF__;
}

export function initWebVitalsMonitoring(): void {
  if (initialized || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return;
  }
  initialized = true;
  const snap = ensureSnapshot();

  try {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navEntries[0]) {
      snap.ttfbMs = Math.round(navEntries[0].responseStart - navEntries[0].requestStart);
    }
  } catch {
    // Ignore unsupported navigation timing
  }

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') {
          snap.fcpMs = Math.round(entry.startTime);
        }
      }
    }).observe({ type: 'paint', buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        snap.lcpMs = Math.round(last.startTime);
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsTotal += entry.value;
          snap.cls = Number(clsTotal.toFixed(4));
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { duration?: number }>) {
        const dur = Math.round(entry.duration || 0);
        if (dur > 0 && (worstInpMs === null || dur > worstInpMs)) {
          worstInpMs = dur;
          snap.inpMs = worstInpMs;
        }
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 40 } as PerformanceObserverInit);
  } catch {}
}

export function markFirstScreenVisible(): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return;
  const snap = ensureSnapshot();
  if (snap.firstScreenMs === null) {
    snap.firstScreenMs = Math.round(performance.now());
  }
}

export function markDashboardUsable(): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return;
  const snap = ensureSnapshot();
  if (snap.dashboardUsableMs === null) {
    snap.dashboardUsableMs = Math.round(performance.now());
  }
}

export function getPerfSnapshot(): LernWeltPerfSnapshot | null {
  if (typeof window === 'undefined') return null;
  return window.__LERNWELT_PERF__ ? { ...window.__LERNWELT_PERF__ } : null;
}
