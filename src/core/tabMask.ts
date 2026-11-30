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

const ALL_MASKED_FAVICONS = new Set<string>([
  getMaskedFaviconDataUri('ide'),
  getMaskedFaviconDataUri('sheet'),
]);

const WRITE_WINDOW_MS = 1000;
const MAX_WRITES_PER_WINDOW = 10;
const COALESCED_RETRY_DELAY_MS = 120;

function isTitleNode(node: Node | null): boolean {
  if (!node) {
    return false;
  }
  if (node.nodeType === 1) {
    return (node as Element).tagName === 'TITLE';
  }
  return node.parentElement?.tagName === 'TITLE';
}

function nodeTouchesTitleOrLink(node: Node): boolean {
  if (node.nodeType === 3) {
    return node.parentElement?.tagName === 'TITLE';
  }
  if (node.nodeType !== 1) {
    return false;
  }
  const el = node as Element;
  if (el.tagName === 'TITLE' || el.tagName === 'LINK') {
    return true;
  }
  return el.querySelector('title, link') !== null;
}

function isRelevantHeadMutation(record: MutationRecord): boolean {
  if (record.type === 'characterData') {
    return isTitleNode(record.target);
  }

  if (record.type === 'attributes') {
    if (record.target.nodeType !== 1) {
      return false;
    }
    const el = record.target as Element;
    if (el.tagName !== 'LINK') {
      return false;
    }
    if (el.getAttribute('data-deskcamo-favicon') === 'true') {
      return false;
    }
    if (record.attributeName === 'rel') {
      return true;
    }
    return (el.getAttribute('rel') ?? '').toLowerCase().includes('icon');
  }

  if (record.type === 'childList') {
    if (isTitleNode(record.target)) {
      return true;
    }
    for (const node of Array.from(record.addedNodes)) {
      if (nodeTouchesTitleOrLink(node)) {
        return true;
      }
    }
    for (const node of Array.from(record.removedNodes)) {
      if (nodeTouchesTitleOrLink(node)) {
        return true;
      }
    }
  }

  return false;
}

interface SnapshotIconLink {
  href: string;
  rel: string;
  type: string;
}

export class TabMaskController {
  private doc: Document;
  private active = false;
  private currentSkin: SkinMode = 'ide';
  private originalTitle: string | null = null;
  private originalIcons = new Map<HTMLLinkElement, SnapshotIconLink>();
  private injectedIconEl: HTMLLinkElement | null = null;
  private headObserver: MutationObserver | null = null;
  private isApplying = false;
  private recentWriteTimestamps: number[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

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
    const isInitialActivation = !this.active;
    if (isInitialActivation) {
      this.originalTitle = this.doc.title;
      this.active = true;
    }

    this.currentSkin = skin;
    this.syncTitleAndIcons();

    if (isInitialActivation) {
      this.startHeadObserver();
    }
  }

  restore(): void {
    if (!this.active) {
      return;
    }

    this.active = false;
    this.stopHeadObserver();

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

    for (const [el, snapshot] of this.originalIcons.entries()) {
      if (!el.isConnected) {
        continue;
      }
      if (snapshot.href) {
        el.setAttribute('href', snapshot.href);
      } else {
        el.removeAttribute('href');
      }
      el.setAttribute('rel', snapshot.rel);
      if (snapshot.type) {
        el.setAttribute('type', snapshot.type);
      } else {
        el.removeAttribute('type');
      }
    }
    this.originalIcons.clear();
  }

  destroy(): void {
    this.restore();
  }

  private syncTitleAndIcons(): boolean {
    if (!this.active || this.isApplying) {
      return false;
    }

    const expectedTitle = MASKED_TITLES[this.currentSkin];
    const expectedDataUri = getMaskedFaviconDataUri(this.currentSkin);

    for (const el of Array.from(this.originalIcons.keys())) {
      if (!el.isConnected) {
        this.originalIcons.delete(el);
      }
    }

    const headScope = this.doc.head ?? this.doc.documentElement ?? this.doc;
    const siteLinks = Array.from(
      headScope.querySelectorAll<HTMLLinkElement>(
        'link[rel*="icon"]:not([data-deskcamo-favicon="true"])',
      ),
    );

    const currentTitle = this.doc.title;
    if (
      currentTitle &&
      currentTitle !== MASKED_TITLES.ide &&
      currentTitle !== MASKED_TITLES.sheet &&
      !this.originalTitle
    ) {
      this.originalTitle = currentTitle;
    }

    const needsTitleWrite = currentTitle !== expectedTitle;
    const needsSiteIconWrite = siteLinks.some((el) => {
      const currentHref = el.getAttribute('href') ?? '';
      return (
        !this.originalIcons.has(el) ||
        currentHref !== expectedDataUri ||
        el.getAttribute('type') !== 'image/svg+xml'
      );
    });
    const needsInjectedCleanup =
      siteLinks.length > 0 && this.injectedIconEl !== null;
    const needsInjectedWrite =
      siteLinks.length === 0 &&
      (!this.injectedIconEl ||
        !this.injectedIconEl.isConnected ||
        this.injectedIconEl.getAttribute('href') !== expectedDataUri);

    if (
      !needsTitleWrite &&
      !needsSiteIconWrite &&
      !needsInjectedCleanup &&
      !needsInjectedWrite
    ) {
      return false;
    }

    let wroteDom = false;
    this.isApplying = true;
    try {
      if (needsTitleWrite) {
        this.doc.title = expectedTitle;
        wroteDom = true;
      }

      for (const el of siteLinks) {
        const currentHref = el.getAttribute('href') ?? '';
        const existingSnap = this.originalIcons.get(el);
        if (!existingSnap) {
          this.originalIcons.set(el, {
            href: ALL_MASKED_FAVICONS.has(currentHref) ? '' : currentHref,
            rel: el.getAttribute('rel') ?? 'icon',
            type: el.getAttribute('type') ?? '',
          });
        } else if (
          currentHref !== expectedDataUri &&
          !ALL_MASKED_FAVICONS.has(currentHref)
        ) {
          existingSnap.href = currentHref;
          existingSnap.rel = el.getAttribute('rel') ?? existingSnap.rel;
          existingSnap.type = el.getAttribute('type') ?? existingSnap.type;
        }

        if (currentHref !== expectedDataUri) {
          el.setAttribute('href', expectedDataUri);
          wroteDom = true;
        }
        if (el.getAttribute('type') !== 'image/svg+xml') {
          el.setAttribute('type', 'image/svg+xml');
          wroteDom = true;
        }
      }

      if (siteLinks.length > 0) {
        if (this.injectedIconEl) {
          this.injectedIconEl.remove();
          this.injectedIconEl = null;
          wroteDom = true;
        }
      } else {
        if (!this.injectedIconEl || !this.injectedIconEl.isConnected) {
          const link = this.doc.createElement('link');
          link.rel = 'icon';
          link.type = 'image/svg+xml';
          link.setAttribute('data-deskcamo-favicon', 'true');
          const head = this.doc.head ?? this.doc.documentElement;
          head?.appendChild(link);
          this.injectedIconEl = link;
          wroteDom = true;
        }
        if (this.injectedIconEl.getAttribute('href') !== expectedDataUri) {
          this.injectedIconEl.setAttribute('href', expectedDataUri);
          wroteDom = true;
        }
      }
    } finally {
      this.isApplying = false;
    }
    return wroteDom;
  }

  private handleHeadMutations(records: MutationRecord[]): void {
    if (!this.active || this.isApplying) {
      return;
    }
    if (!records.some((record) => isRelevantHeadMutation(record))) {
      return;
    }

    const now = Date.now();
    this.recentWriteTimestamps = this.recentWriteTimestamps.filter(
      (ts) => now - ts <= WRITE_WINDOW_MS,
    );

    if (this.recentWriteTimestamps.length >= MAX_WRITES_PER_WINDOW) {
      if (this.retryTimer === null) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (!this.active) {
            return;
          }
          const wrote = this.syncTitleAndIcons();
          if (wrote) {
            this.recentWriteTimestamps.push(Date.now());
          }
        }, COALESCED_RETRY_DELAY_MS);
      }
      return;
    }

    const wrote = this.syncTitleAndIcons();
    if (wrote) {
      this.recentWriteTimestamps.push(now);
    }
  }

  private startHeadObserver(): void {
    if (this.headObserver || typeof MutationObserver === 'undefined') {
      return;
    }
    const target = this.doc.head ?? this.doc.documentElement;
    if (!target) {
      return;
    }

    this.headObserver = new MutationObserver((records) => {
      this.handleHeadMutations(records);
    });

    this.headObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['href', 'rel'],
    });
  }

  private stopHeadObserver(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.recentWriteTimestamps = [];
    if (this.headObserver) {
      this.headObserver.disconnect();
      this.headObserver = null;
    }
  }
}
