import type { UnifiedComment, UnifiedPost } from '../types';

export function parseMetricCount(raw: string | null | undefined): number | undefined {
  if (!raw) {
    return undefined;
  }
  const normalized = raw
    .replace(/[​-‍﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return undefined;
  }

  const match = normalized.match(
    /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)\s*(万|亿|千|[KkMmBb](?![A-Za-z]))?/,
  );
  if (!match || !match[1]) {
    return undefined;
  }

  const rawNum = match[1];
  // Treat commas as thousands separators when followed by groups of 3 digits,
  // otherwise handle decimal commas (e.g. "1,2K") gracefully.
  const cleanedNum = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(rawNum)
    ? rawNum.replace(/,/g, '')
    : /^\d+,\d{1,2}$/.test(rawNum)
      ? rawNum.replace(',', '.')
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
    case '千':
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

  pruneDisconnected(): void {
    for (const video of this.tracked.keys()) {
      if (!video.isConnected) {
        this.tracked.delete(video);
      }
    }
  }

  getTrackedCount(): number {
    return this.tracked.size;
  }

  muteAndPause(root: ParentNode): void {
    this.pruneDisconnected();
    const videos = root.querySelectorAll<HTMLVideoElement>('video');
    for (const video of videos) {
      const isTracked = this.tracked.has(video);
      if (!isTracked) {
        this.tracked.set(video, {
          muted: video.muted,
          autoplay: video.autoplay,
        });
      }
      if (!isTracked || !video.muted || video.autoplay || !video.paused) {
        video.muted = true;
        video.autoplay = false;
        try {
          video.pause();
        } catch {
          // Ignore environments (such as jsdom) where HTMLMediaElement.pause is unimplemented.
        }
      }
    }
  }

  restoreAll(): void {
    for (const [video, original] of this.tracked.entries()) {
      if (!video.isConnected) {
        continue;
      }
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

export interface ThrottledRunnerOptions {
  maxBackoffMs?: number;
  yieldDelayMs?: number;
}

export interface ThrottledRunner {
  schedule: () => void;
  markRun: () => void;
  cancel: () => void;
  isPending: () => boolean;
}

export function createThrottledRunner(
  fn: () => void,
  intervalMs: number,
  options: ThrottledRunnerOptions = {},
): ThrottledRunner {
  const maxBackoffMs = options.maxBackoffMs ?? 1500;
  const yieldDelayMs = options.yieldDelayMs ?? 16;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastFinishedAt = 0;
  let lastDurationMs = 0;

  const getEffectiveInterval = () =>
    Math.min(maxBackoffMs, Math.max(intervalMs, Math.ceil(lastDurationMs * 2)));

  const run = () => {
    const startedAt = Date.now();
    try {
      fn();
    } finally {
      const finishedAt = Date.now();
      lastDurationMs = Math.max(0, finishedAt - startedAt);
      lastFinishedAt = finishedAt;
    }
  };

  return {
    schedule: () => {
      if (timer !== null) {
        return;
      }
      const elapsed = Date.now() - lastFinishedAt;
      const effectiveInterval = getEffectiveInterval();
      const waitMs =
        elapsed >= effectiveInterval
          ? yieldDelayMs
          : Math.max(16, effectiveInterval - elapsed);
      timer = setTimeout(() => {
        timer = null;
        run();
      }, waitMs);
    },
    markRun: () => {
      lastFinishedAt = Date.now();
    },
    cancel: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    isPending: () => timer !== null,
  };
}

function isInsideDeskCamoRoot(node: Node | null): boolean {
  if (!node) {
    return false;
  }
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return el !== null && el.closest('#deskcamo-root') !== null;
}

export function isDeskCamoOnlyMutation(records: MutationRecord[]): boolean {
  if (records.length === 0) {
    return false;
  }
  return records.every((record) => {
    if (isInsideDeskCamoRoot(record.target)) {
      return true;
    }
    if (record.type === 'childList') {
      const nodes = [
        ...Array.from(record.addedNodes),
        ...Array.from(record.removedNodes),
      ];
      return (
        nodes.length > 0 &&
        nodes.every(
          (n) => n.nodeType === 1 && (n as Element).id === 'deskcamo-root',
        )
      );
    }
    return false;
  });
}

export function areCommentsEqual(
  a?: readonly UnifiedComment[],
  b?: readonly UnifiedComment[],
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const ca = a[i]!;
    const cb = b[i]!;
    if (
      ca.id !== cb.id ||
      ca.author !== cb.author ||
      ca.body !== cb.body ||
      ca.publishedAt !== cb.publishedAt ||
      ca.likes !== cb.likes
    ) {
      return false;
    }
  }
  return true;
}

function areMediaEqual(
  a?: UnifiedPost['media'],
  b?: UnifiedPost['media'],
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const ma = a[i]!;
    const mb = b[i]!;
    if (
      ma.type !== mb.type ||
      ma.url !== mb.url ||
      ma.alt !== mb.alt ||
      ma.playableUrl !== mb.playableUrl ||
      ma.isGif !== mb.isGif
    ) {
      return false;
    }
  }
  return true;
}

function areTagsEqual(a?: readonly string[], b?: readonly string[]): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function arePostsEqual(a: UnifiedPost, b: UnifiedPost): boolean {
  if (a === b) {
    return true;
  }
  return (
    a.id === b.id &&
    a.platform === b.platform &&
    a.tabKey === b.tabKey &&
    a.title === b.title &&
    a.body === b.body &&
    a.publishedAt === b.publishedAt &&
    a.url === b.url &&
    a.author.name === b.author.name &&
    a.author.handle === b.author.handle &&
    a.metrics.likes === b.metrics.likes &&
    a.metrics.replies === b.metrics.replies &&
    a.metrics.views === b.metrics.views &&
    a.metrics.heat === b.metrics.heat &&
    a.liked === b.liked &&
    a.bookmarked === b.bookmarked &&
    a.canExpand === b.canExpand &&
    a.isExpanded === b.isExpanded &&
    a.canNativeAction === b.canNativeAction &&
    areTagsEqual(a.tags, b.tags) &&
    areMediaEqual(a.media, b.media) &&
    areCommentsEqual(a.comments, b.comments)
  );
}
