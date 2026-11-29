import zhihuSkinCss from '../styles/zhihu-skin.css?inline';
import type {
  AdapterFilterState,
  MediaPeekInfo,
  PlatformAdapter,
  SiteTab,
  UnifiedPost,
} from '../types';
import {
  mountHostStyle,
  muteAndPauseVideos,
  parseMetricCount,
  slugifyTabLabel,
  unmountHostStyle,
} from './utils';

const ZHIHU_HOST_STYLE_ID = 'deskcamo-zhihu-host-style';
const SCAN_THROTTLE_MS = 120;

const CANONICAL_ZHIHU_TABS: SiteTab[] = [
  { key: 'recommend', label: '推荐', kind: 'feed' },
  { key: 'follow', label: '关注', kind: 'feed' },
  { key: 'hot', label: '热榜', kind: 'hot' },
];

function safeParseJsonId(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.itemId !== undefined) {
      return String(parsed.itemId);
    }
    const card = parsed.card as Record<string, unknown> | undefined;
    const content = card?.content as Record<string, unknown> | undefined;
    if (content?.id !== undefined) {
      return String(content.id);
    }
  } catch {
    // Ignore malformed tracking JSON.
  }
  return null;
}

function resolveZhihuUrl(rawHref: string | null | undefined, fallback: string): string {
  if (!rawHref) {
    return fallback;
  }
  try {
    return new URL(rawHref, 'https://www.zhihu.com').href;
  } catch {
    return fallback;
  }
}

function resolveTabKeyFromLink(el: HTMLElement, label: string, index: number): SiteTab {
  const href = el.getAttribute('href') ?? '';
  if (href === '/hot' || href.endsWith('/hot') || label.includes('热榜')) {
    return { key: 'hot', label: label || '热榜', kind: 'hot' };
  }
  if (href === '/follow' || href.endsWith('/follow') || label.includes('关注')) {
    return { key: 'follow', label: label || '关注', kind: 'feed' };
  }
  if (href === '/' || href === 'https://www.zhihu.com/' || label.includes('推荐')) {
    return { key: 'recommend', label: label || '推荐', kind: 'feed' };
  }
  return {
    key: slugifyTabLabel(label, index + 1),
    label: label || `Tab ${index + 1}`,
    kind: 'feed',
  };
}

function extractImageSrc(img: HTMLImageElement): string {
  return (
    img.getAttribute('data-actualsrc') ||
    img.getAttribute('data-original') ||
    img.getAttribute('src') ||
    img.src ||
    ''
  );
}

export class ZhihuAdapter implements PlatformAdapter {
  readonly id = 'zhihu';
  readonly displayName = '知乎';
  readonly mode = 'css-skin' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private posts: UnifiedPost[] = [];
  private postsById = new Map<string, UnifiedPost>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...CANONICAL_ZHIHU_TABS];
  private activeTabKey = 'recommend';
  private filterState: AdapterFilterState = {};

  private observer: MutationObserver | null = null;
  private onUpdateCb: ((posts: UnifiedPost[]) => void) | null = null;
  private tabListeners = new Set<(tabs: SiteTab[], activeTabKey: string) => void>();
  private mediaHoverListeners = new Set<(media: MediaPeekInfo | null) => void>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private lastScanAt = 0;

  private readonly handleMouseOver = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const holder = target?.closest?.('[data-deskcamo-media-src]') as HTMLElement | null;
    if (!holder) {
      return;
    }
    const url = holder.getAttribute('data-deskcamo-media-src') ?? '';
    if (!url) {
      return;
    }
    const type =
      holder.getAttribute('data-deskcamo-media-type') === 'video' ? 'video' : 'image';
    const alt = holder.getAttribute('data-deskcamo-media-alt') ?? undefined;
    for (const listener of this.mediaHoverListeners) {
      listener({ url, type, ...(alt ? { alt } : {}) });
    }
  };

  private readonly handleMouseOut = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const holder = target?.closest?.('[data-deskcamo-media-src]') as HTMLElement | null;
    if (!holder) {
      return;
    }
    const related = event.relatedTarget as Node | null;
    if (related && holder.contains(related)) {
      return;
    }
    for (const listener of this.mediaHoverListeners) {
      listener(null);
    }
  };

  constructor(doc: Document = document, win: Window = window) {
    this.doc = doc;
    this.win = win;
    this.activeTabKey = this.detectTabFromLocation();
  }

  matches(url: URL): boolean {
    if (url.protocol !== 'https:') {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return host === 'www.zhihu.com' || host === 'zhuanlan.zhihu.com';
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  getTabs(): SiteTab[] {
    const candidates = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        '.TopstoryTabs-link, .Tabs-link, a[href="/"], a[href="/follow"], a[href="/hot"]',
      ),
    );

    const discovered: SiteTab[] = [];
    const nextEls = new Map<string, HTMLElement>();
    const seenKeys = new Set<string>();
    let activeFromDom: string | null = null;

    candidates.forEach((el, idx) => {
      const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const tab = resolveTabKeyFromLink(el, label, idx);
      if (seenKeys.has(tab.key)) {
        return;
      }
      seenKeys.add(tab.key);
      discovered.push(tab);
      nextEls.set(tab.key, el);

      if (el.classList.contains('is-active')) {
        activeFromDom = tab.key;
      }
    });

    if (discovered.length > 0) {
      for (const fallback of CANONICAL_ZHIHU_TABS) {
        if (!seenKeys.has(fallback.key)) {
          discovered.push(fallback);
        }
      }
      this.cachedTabs = discovered;
      this.tabElements = nextEls;
    } else {
      this.cachedTabs = [...CANONICAL_ZHIHU_TABS];
      this.tabElements = new Map();
    }

    this.activeTabKey = activeFromDom ?? this.detectTabFromLocation();
    return [...this.cachedTabs];
  }

  subscribeTabs(
    cb: (tabs: SiteTab[], activeTabKey: string) => void,
  ): () => void {
    this.tabListeners.add(cb);
    cb(this.getTabs(), this.activeTabKey);
    return () => {
      this.tabListeners.delete(cb);
    };
  }

  switchTab(tabKey: string): void {
    this.getTabs();
    this.activeTabKey = tabKey;
    const targetEl = this.tabElements.get(tabKey);

    if (targetEl && targetEl.isConnected) {
      targetEl.click();
      this.notifyTabListeners();
      this.scheduleScan();
      return;
    }

    const fallbackUrl =
      tabKey === 'hot'
        ? 'https://www.zhihu.com/hot'
        : tabKey === 'follow'
          ? 'https://www.zhihu.com/follow'
          : 'https://www.zhihu.com/';

    this.notifyTabListeners();
    try {
      this.win.location.assign(fallbackUrl);
    } catch {
      // Ignore navigation errors in synthetic DOM tests.
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, ZHIHU_HOST_STYLE_ID, zhihuSkinCss);

    this.doc.addEventListener('mouseover', this.handleMouseOver);
    this.doc.addEventListener('mouseout', this.handleMouseOut);

    this.scanNow();

    if (typeof MutationObserver !== 'undefined') {
      const root = this.doc.body ?? this.doc.documentElement;
      if (root) {
        this.observer = new MutationObserver(() => {
          this.scheduleScan();
        });
        this.observer.observe(root, {
          childList: true,
          subtree: true,
        });
      }
    }

    return () => {
      if (this.scanTimer !== null) {
        clearTimeout(this.scanTimer);
        this.scanTimer = null;
      }
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.doc.removeEventListener('mouseover', this.handleMouseOver);
      this.doc.removeEventListener('mouseout', this.handleMouseOut);
      this.clearCardMarkers();
      this.onUpdateCb = null;
      unmountHostStyle(this.doc, ZHIHU_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
    const step = Math.max((this.win.innerHeight || 800) * 0.85, 720);
    try {
      this.win.scrollBy({ top: step });
    } catch {
      // Ignore environments where scrollBy is unimplemented.
    }
  }

  onMediaHover(cb: (media: MediaPeekInfo | null) => void): () => void {
    this.mediaHoverListeners.add(cb);
    return () => {
      this.mediaHoverListeners.delete(cb);
    };
  }

  setFilterState(state: AdapterFilterState): void {
    this.filterState = state;
    this.applyDomFilterAndSelection();
  }

  expandPost(postId: string): boolean {
    const post = this.postsById.get(postId);
    const el = post?.nativeElement;
    if (!el || !el.isConnected) {
      return false;
    }
    const moreBtn = el.querySelector<HTMLElement>('.ContentItem-more');
    if (moreBtn) {
      moreBtn.click();
      this.scheduleScan();
      return true;
    }
    return false;
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const post = this.postsById.get(postId);
    const el = post?.nativeElement;
    if (!el) {
      return;
    }

    if (action === 'like') {
      const voteBtn = el.querySelector<HTMLElement>('.VoteButton--up');
      voteBtn?.click();
      this.scheduleScan();
      return;
    }

    if (action === 'bookmark') {
      const buttons = Array.from(
        el.querySelectorAll<HTMLElement>('.ContentItem-actions button'),
      );
      const collectBtn = buttons.find((btn) =>
        (btn.textContent ?? '').includes('收藏'),
      );
      collectBtn?.click();
      return;
    }

    if (action === 'open') {
      const link = el.querySelector<HTMLAnchorElement>(
        '.ContentItem-title a, .HotItem-content a',
      );
      if (link && link.isConnected) {
        link.click();
        return;
      }
      if (post?.url) {
        try {
          this.win.location.assign(post.url);
        } catch {
          // Ignore navigation errors in synthetic DOM tests.
        }
      }
    }
  }

  notifyUrlChange(): void {
    this.activeTabKey = this.detectTabFromLocation();
    this.notifyTabListeners();
    this.scanNow();
  }

  scanNow(): void {
    this.lastScanAt = Date.now();
    muteAndPauseVideos(this.doc);

    const prevTabsJson = JSON.stringify(this.cachedTabs);
    const prevActive = this.activeTabKey;
    this.getTabs();
    if (
      JSON.stringify(this.cachedTabs) !== prevTabsJson ||
      this.activeTabKey !== prevActive
    ) {
      this.notifyTabListeners();
    }

    this.tagAllMediaElements();

    const cards = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        '.TopstoryItem, .HotItem, .List-item',
      ),
    );

    const nextPosts: UnifiedPost[] = [];
    const nextMap = new Map<string, UnifiedPost>();

    cards.forEach((card, index) => {
      const parsed = this.parseCard(card, index);
      if (!parsed || nextMap.has(parsed.id)) {
        return;
      }
      nextMap.set(parsed.id, parsed);
      nextPosts.push(parsed);
    });

    this.posts = nextPosts;
    this.postsById = nextMap;
    this.applyDomFilterAndSelection();

    if (this.onUpdateCb) {
      this.onUpdateCb(nextPosts);
    }
  }

  private scheduleScan(): void {
    const elapsed = Date.now() - this.lastScanAt;
    if (elapsed >= SCAN_THROTTLE_MS && this.scanTimer === null) {
      this.scanNow();
      return;
    }
    if (this.scanTimer !== null) {
      return;
    }
    const waitMs = Math.max(16, SCAN_THROTTLE_MS - elapsed);
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scanNow();
    }, waitMs);
  }

  private detectTabFromLocation(): string {
    try {
      const path = this.win.location.pathname;
      if (path.startsWith('/hot')) {
        return 'hot';
      }
      if (path.startsWith('/follow')) {
        return 'follow';
      }
    } catch {
      // Ignore invalid location access
    }
    return 'recommend';
  }

  private notifyTabListeners(): void {
    const tabs = [...this.cachedTabs];
    for (const listener of this.tabListeners) {
      listener(tabs, this.activeTabKey);
    }
  }

  private tagAllMediaElements(): void {
    const containers = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        '.RichContent-cover, .HotItem-img, .VideoAnswerPlayer, .ZVideoItem, .RichText figure, .RichContent-inner figure',
      ),
    );
    for (const container of containers) {
      const img = container.querySelector<HTMLImageElement>('img:not(.Avatar)');
      const video = container.querySelector<HTMLVideoElement>('video');
      if (img) {
        const src = extractImageSrc(img);
        if (src) {
          container.setAttribute('data-deskcamo-media-src', src);
          container.setAttribute('data-deskcamo-media-type', 'image');
          const alt = img.getAttribute('alt')?.trim();
          if (alt) {
            container.setAttribute('data-deskcamo-media-alt', alt);
          }
          img.setAttribute('data-deskcamo-media-src', src);
          img.setAttribute('data-deskcamo-media-type', 'image');
        }
      } else if (video) {
        const src =
          video.getAttribute('poster') ||
          video.getAttribute('src') ||
          video.currentSrc ||
          '';
        if (src) {
          container.setAttribute('data-deskcamo-media-src', src);
          container.setAttribute('data-deskcamo-media-type', 'video');
          video.setAttribute('data-deskcamo-media-src', src);
          video.setAttribute('data-deskcamo-media-type', 'video');
        }
      }
    }

    const looseImages = Array.from(
      this.doc.querySelectorAll<HTMLImageElement>(
        '.RichText img:not(.Avatar), .ContentItem img:not(.Avatar)',
      ),
    );
    for (const img of looseImages) {
      if (img.hasAttribute('data-deskcamo-media-src')) {
        continue;
      }
      const src = extractImageSrc(img);
      if (src) {
        img.setAttribute('data-deskcamo-media-src', src);
        img.setAttribute('data-deskcamo-media-type', 'image');
      }
    }
  }

  private parseCard(card: HTMLElement, index: number): UnifiedPost | null {
    const isHot = card.classList.contains('HotItem');
    const titleLink = card.querySelector<HTMLAnchorElement>(
      '.ContentItem-title a, .HotItem-content a',
    );
    const titleEl = card.querySelector<HTMLElement>(
      '.ContentItem-title, .HotItem-title, .QuestionHeader-title, .Post-Title',
    );
    const title = titleEl?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

    const bodyEl = card.querySelector<HTMLElement>(
      '.RichContent-inner, .HotItem-excerpt, .RichText',
    );
    const body = bodyEl?.textContent?.replace(/\s+/g, ' ').trim() || title || '';

    if (!title && !body) {
      return null;
    }

    const url = resolveZhihuUrl(
      titleLink?.getAttribute('href'),
      this.win.location?.href ?? 'https://www.zhihu.com/',
    );

    const contentItem = card.querySelector<HTMLElement>('[data-zop], [data-za-extra-module]') ?? card;
    const jsonId =
      safeParseJsonId(contentItem.getAttribute('data-zop')) ??
      safeParseJsonId(contentItem.getAttribute('data-za-extra-module'));

    const urlIdMatch = url.match(/\/(answer|question|p)\/(\d+)/);
    const id = jsonId ?? (urlIdMatch ? `${urlIdMatch[1]}-${urlIdMatch[2]}` : `zhihu-${index + 1}`);

    const authorEl = card.querySelector<HTMLElement>(
      '.AuthorInfo-name, .UserLink-link',
    );
    const authorName =
      authorEl?.textContent?.replace(/\s+/g, ' ').trim() ||
      (isHot ? '知乎热榜' : '知乎用户');

    const voteEl = card.querySelector<HTMLElement>('.VoteButton--up');
    const likes = parseMetricCount(
      voteEl?.textContent ?? voteEl?.getAttribute('aria-label'),
    );

    const commentBtn = Array.from(
      card.querySelectorAll<HTMLElement>('.ContentItem-actions button'),
    ).find((btn) => (btn.textContent ?? '').includes('评论'));
    const replies = parseMetricCount(commentBtn?.textContent);

    const heatEl = card.querySelector<HTMLElement>('.HotItem-metrics');
    const heat = heatEl?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

    const media: Array<{ type: 'image' | 'video'; url: string; alt?: string }> = [];
    const seenMedia = new Set<string>();
    const imgs = card.querySelectorAll<HTMLImageElement>('img:not(.Avatar)');
    for (const img of imgs) {
      const src = extractImageSrc(img);
      if (!src || seenMedia.has(src)) {
        continue;
      }
      seenMedia.add(src);
      const alt = img.getAttribute('alt')?.trim();
      media.push({
        type: 'image',
        url: src,
        ...(alt ? { alt } : {}),
      });
    }
    const videos = card.querySelectorAll<HTMLVideoElement>('video');
    for (const video of videos) {
      const src =
        video.getAttribute('poster') ||
        video.getAttribute('src') ||
        video.currentSrc ||
        '';
      if (!src || seenMedia.has(src)) {
        continue;
      }
      seenMedia.add(src);
      media.push({
        type: 'video',
        url: src,
        alt: 'Video',
      });
    }

    return {
      id,
      platform: 'zhihu',
      tabKey: isHot ? 'hot' : this.activeTabKey,
      ...(title ? { title } : {}),
      body,
      author: { name: authorName },
      publishedAt: '',
      metrics: {
        ...(likes !== undefined ? { likes } : {}),
        ...(replies !== undefined ? { replies } : {}),
        ...(heat ? { heat } : {}),
      },
      ...(media.length > 0 ? { media } : {}),
      url,
      nativeElement: card,
    };
  }

  private applyDomFilterAndSelection(): void {
    const query = this.filterState.query?.trim().toLowerCase() ?? '';
    const minLikes = this.filterState.minLikes ?? 0;
    const onlyBookmarks = Boolean(this.filterState.onlyBookmarks);
    const bookmarkedIds = this.filterState.bookmarkedIds;
    const selectedPostId = this.filterState.selectedPostId ?? null;

    for (const post of this.posts) {
      const el = post.nativeElement;
      if (!el) {
        continue;
      }

      const haystack = `${post.title ?? ''} ${post.body} ${post.author.name}`.toLowerCase();
      const matchesQuery = !query || haystack.includes(query);
      const matchesLikes = (post.metrics.likes ?? 0) >= minLikes;
      const matchesBookmark = !onlyBookmarks || Boolean(bookmarkedIds?.has(post.id));
      const visible = matchesQuery && matchesLikes && matchesBookmark;

      if (visible) {
        el.removeAttribute('data-deskcamo-filtered-out');
      } else {
        el.setAttribute('data-deskcamo-filtered-out', 'true');
      }

      if (selectedPostId && post.id === selectedPostId) {
        el.setAttribute('data-deskcamo-selected', 'true');
      } else {
        el.removeAttribute('data-deskcamo-selected');
      }
    }
  }

  private clearCardMarkers(): void {
    const marked = this.doc.querySelectorAll(
      '[data-deskcamo-filtered-out], [data-deskcamo-selected], [data-deskcamo-media-src]',
    );
    for (const el of marked) {
      el.removeAttribute('data-deskcamo-filtered-out');
      el.removeAttribute('data-deskcamo-selected');
      el.removeAttribute('data-deskcamo-media-src');
      el.removeAttribute('data-deskcamo-media-type');
      el.removeAttribute('data-deskcamo-media-alt');
    }
  }
}
