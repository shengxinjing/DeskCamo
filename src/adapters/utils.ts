export function parseMetricCount(raw: string | null | undefined): number | undefined {
  if (!raw) {
    return undefined;
  }
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return undefined;
  }

  const match = normalized.match(/(\d+(?:[.,]\d+)?)\s*(万|亿|[KkMmBb])?/);
  if (!match || !match[1]) {
    return undefined;
  }

  const rawNum = match[1];
  // Treat commas as thousands separators when followed by groups of 3 digits,
  // otherwise handle decimal commas gracefully.
  const cleanedNum = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(rawNum)
    ? rawNum.replace(/,/g, '')
    : rawNum.replace(/,/g, '');

  const base = Number.parseFloat(cleanedNum);
  if (!Number.isFinite(base)) {
    return undefined;
  }

  const unit = match[2];
  if (!unit) {
    return Math.round(base);
  }

  switch (unit.toLowerCase()) {
    case 'k':
      return Math.round(base * 1_000);
    case 'm':
      return Math.round(base * 1_000_000);
    case 'b':
      return Math.round(base * 1_000_000_000);
    case '万':
      return Math.round(base * 10_000);
    case '亿':
      return Math.round(base * 100_000_000);
    default:
      return Math.round(base);
  }
}

export function slugifyTabLabel(label: string, fallbackIndex: number): string {
  const ascii = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || String(fallbackIndex);
}

const adoptedSheetsByDoc = new WeakMap<Document, Map<string, CSSStyleSheet>>();

function canUseAdoptedStyleSheets(doc: Document): boolean {
  return (
    typeof CSSStyleSheet !== 'undefined' &&
    'adoptedStyleSheets' in doc &&
    Array.isArray(doc.adoptedStyleSheets)
  );
}

export function mountHostStyle(
  doc: Document,
  styleId: string,
  cssText: string,
): HTMLStyleElement | CSSStyleSheet | null {
  if (canUseAdoptedStyleSheets(doc)) {
    try {
      let sheetMap = adoptedSheetsByDoc.get(doc);
      if (!sheetMap) {
        sheetMap = new Map<string, CSSStyleSheet>();
        adoptedSheetsByDoc.set(doc, sheetMap);
      }
      let sheet = sheetMap.get(styleId);
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        sheetMap.set(styleId, sheet);
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
      } else {
        sheet.replaceSync(cssText);
        if (!doc.adoptedStyleSheets.includes(sheet)) {
          doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
        }
      }
      return sheet;
    } catch {
      // Fall back to <style> element when constructable stylesheets are unavailable.
    }
  }

  const existing = doc.getElementById(styleId);
  if (existing && existing.tagName === 'STYLE') {
    if (existing.textContent !== cssText) {
      existing.textContent = cssText;
    }
    return existing as HTMLStyleElement;
  }
  const parent = doc.head ?? doc.documentElement;
  if (!parent) {
    return null;
  }
  const styleEl = doc.createElement('style');
  styleEl.id = styleId;
  styleEl.textContent = cssText;
  parent.appendChild(styleEl);
  return styleEl;
}

export function unmountHostStyle(doc: Document, styleId: string): void {
  const sheetMap = adoptedSheetsByDoc.get(doc);
  const sheet = sheetMap?.get(styleId);
  if (sheet && canUseAdoptedStyleSheets(doc)) {
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet);
    sheetMap?.delete(styleId);
  }
  const existing = doc.getElementById(styleId);
  if (existing) {
    existing.remove();
  }
}

interface VideoOriginalState {
  muted: boolean;
  autoplay: boolean;
}

export class VideoMuteGuard {
  private tracked = new Map<HTMLVideoElement, VideoOriginalState>();

  muteAndPause(root: ParentNode): void {
    const videos = root.querySelectorAll<HTMLVideoElement>('video');
    for (const video of videos) {
      if (!this.tracked.has(video)) {
        this.tracked.set(video, {
          muted: video.muted,
          autoplay: video.autoplay,
        });
      }
      video.muted = true;
      video.autoplay = false;
      try {
        video.pause();
      } catch {
        // Ignore environments (such as jsdom) where HTMLMediaElement.pause is unimplemented.
      }
    }
  }

  restoreAll(): void {
    for (const [video, original] of this.tracked.entries()) {
      video.muted = original.muted;
      video.autoplay = original.autoplay;
    }
    this.tracked.clear();
  }
}

export function muteAndPauseVideos(root: ParentNode): void {
  const guard = new VideoMuteGuard();
  guard.muteAndPause(root);
}

export interface ThrottledRunner {
  schedule: () => void;
  markRun: () => void;
  cancel: () => void;
}

export function createThrottledRunner(
  fn: () => void,
  intervalMs: number,
): ThrottledRunner {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRunAt = 0;

  const run = () => {
    lastRunAt = Date.now();
    fn();
  };

  return {
    schedule: () => {
      const elapsed = Date.now() - lastRunAt;
      if (elapsed >= intervalMs && timer === null) {
        run();
        return;
      }
      if (timer !== null) {
        return;
      }
      const waitMs = Math.max(16, intervalMs - elapsed);
      timer = setTimeout(() => {
        timer = null;
        run();
      }, waitMs);
    },
    markRun: () => {
      lastRunAt = Date.now();
    },
    cancel: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
