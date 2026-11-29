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

export function mountHostStyle(
  doc: Document,
  styleId: string,
  cssText: string,
): HTMLStyleElement | null {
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
  const existing = doc.getElementById(styleId);
  if (existing) {
    existing.remove();
  }
}

export function muteAndPauseVideos(root: ParentNode): void {
  const videos = root.querySelectorAll<HTMLVideoElement>('video');
  for (const video of videos) {
    video.muted = true;
    video.autoplay = false;
    try {
      video.pause();
    } catch {
      // Ignore environments (such as jsdom) where HTMLMediaElement.pause is unimplemented.
    }
  }
}
