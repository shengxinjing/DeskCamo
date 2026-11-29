import type { SkinMode } from '../types';

export const MASKED_TITLES: Record<SkinMode, string> = {
  ide: 'useFeedParser.ts - workspace',
  sheet: 'Q4-Metrics-Sheet',
};

const IDE_FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
  '<rect width="16" height="16" rx="3" fill="#1e293b"/>' +
  '<path d="M6.2 4.5L2.8 8l3.4 3.5M9.8 4.5L13.2 8l-3.4 3.5" ' +
  'fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';

const SHEET_FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
  '<rect width="16" height="16" rx="3" fill="#065f46"/>' +
  '<rect x="3" y="3.5" width="10" height="9" rx="1" fill="none" stroke="#a7f3d0" stroke-width="1.3"/>' +
  '<line x1="3" y1="6.8" x2="13" y2="6.8" stroke="#a7f3d0" stroke-width="1.2"/>' +
  '<line x1="7.5" y1="3.5" x2="7.5" y2="12.5" stroke="#a7f3d0" stroke-width="1.2"/>' +
  '</svg>';

export function getMaskedFaviconDataUri(skin: SkinMode): string {
  const svg = skin === 'ide' ? IDE_FAVICON_SVG : SHEET_FAVICON_SVG;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface SnapshotIconLink {
  el: HTMLLinkElement;
  href: string;
  rel: string;
  type: string;
}

export class TabMaskController {
  private doc: Document;
  private active = false;
  private currentSkin: SkinMode = 'ide';
  private originalTitle: string | null = null;
  private originalIcons: SnapshotIconLink[] = [];
  private injectedIconEl: HTMLLinkElement | null = null;
  private titleObserver: MutationObserver | null = null;
  private isApplying = false;

  constructor(doc: Document = document) {
    this.doc = doc;
  }

  isActive(): boolean {
    return this.active;
  }

  getCurrentTitle(): string {
    return MASKED_TITLES[this.currentSkin];
  }

  apply(skin: SkinMode): void {
    if (!this.active) {
      this.originalTitle = this.doc.title;
      this.captureOriginalIcons();
      this.active = true;
      this.startTitleObserver();
    }

    this.currentSkin = skin;
    this.applyMaskedTitle(MASKED_TITLES[skin]);
    this.applyMaskedFavicon(getMaskedFaviconDataUri(skin));
  }

  restore(): void {
    if (!this.active) {
      return;
    }

    this.active = false;
    this.stopTitleObserver();

    if (this.originalTitle !== null) {
      this.isApplying = true;
      try {
        this.doc.title = this.originalTitle;
      } finally {
        this.isApplying = false;
      }
      this.originalTitle = null;
    }

    if (this.injectedIconEl) {
      this.injectedIconEl.remove();
      this.injectedIconEl = null;
    }

    for (const snapshot of this.originalIcons) {
      snapshot.el.href = snapshot.href;
      snapshot.el.rel = snapshot.rel;
      if (snapshot.type) {
        snapshot.el.type = snapshot.type;
      } else {
        snapshot.el.removeAttribute('type');
      }
    }
    this.originalIcons = [];
  }

  destroy(): void {
    this.restore();
  }

  private captureOriginalIcons(): void {
    const links = Array.from(
      this.doc.querySelectorAll<HTMLLinkElement>('link[rel*="icon"]'),
    );
    this.originalIcons = links.map((el) => ({
      el,
      href: el.getAttribute('href') ?? '',
      rel: el.getAttribute('rel') ?? 'icon',
      type: el.getAttribute('type') ?? '',
    }));
  }

  private applyMaskedTitle(maskedTitle: string): void {
    this.isApplying = true;
    try {
      if (this.doc.title !== maskedTitle) {
        this.doc.title = maskedTitle;
      }
    } finally {
      this.isApplying = false;
    }
  }

  private applyMaskedFavicon(dataUri: string): void {
    if (this.originalIcons.length > 0) {
      for (const snapshot of this.originalIcons) {
        snapshot.el.href = dataUri;
        snapshot.el.type = 'image/svg+xml';
      }
      return;
    }

    if (!this.injectedIconEl) {
      const link = this.doc.createElement('link');
      link.rel = 'icon';
      link.type = 'image/svg+xml';
      link.setAttribute('data-deskcamo-favicon', 'true');
      const head = this.doc.head ?? this.doc.documentElement;
      head?.appendChild(link);
      this.injectedIconEl = link;
    }
    this.injectedIconEl.href = dataUri;
  }

  private startTitleObserver(): void {
    if (this.titleObserver || typeof MutationObserver === 'undefined') {
      return;
    }
    const target = this.doc.head ?? this.doc.documentElement;
    if (!target) {
      return;
    }

    this.titleObserver = new MutationObserver(() => {
      if (!this.active || this.isApplying) {
        return;
      }
      const expectedTitle = MASKED_TITLES[this.currentSkin];
      if (this.doc.title !== expectedTitle) {
        this.applyMaskedTitle(expectedTitle);
      }
    });

    this.titleObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  private stopTitleObserver(): void {
    if (this.titleObserver) {
      this.titleObserver.disconnect();
      this.titleObserver = null;
    }
  }
}
