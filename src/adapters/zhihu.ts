import zhihuSkinCss from '../styles/zhihu-skin.css?inline';
import type {
  AdapterFilterState,
  MediaMode,
  MediaPeekInfo,
  PlatformAdapter,
  SiteTab,
  UnifiedPost,
} from '../types';
import {
  createThrottledRunner,
  mountHostStyle,
  parseMetricCount,
  slugifyTabLabel,
  type ThrottledRunner,
  unmountHostStyle,
  VideoMuteGuard,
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

function isInsideAppHeader(el: HTMLElement): boolean {
  return (
    el.closest('header.AppHeader, .AppHeader, .AppHeader-inner') !== null ||
    el.querySelector('svg.ZhihuLogo, .ZhihuLogo') !== null
  );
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

function formatCompactCount(value: number | undefined): string {
  if (value === undefined || value === null) {
    return '0';
  }
  if (value >= 10000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  return String(value);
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
  readonly displayName = 'zhihu.com';
  readonly mode = 'css-skin' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;
  private posts: UnifiedPost[] = [];
  private postsById = new Map<string, UnifiedPost>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...CANONICAL_ZHIHU_TABS];
  private activeTabKey = 'recommend';
  private filterState: AdapterFilterState = {};
  private mediaMode: MediaMode = 'collapsed';

  private observer: MutationObserver | null = null;
  private onUpdateCb: ((posts: UnifiedPost[]) => void) | null = null;
  private tabListeners = new Set<(tabs: SiteTab[], activeTabKey: string) => void>();
  private mediaHoverListeners = new Set<(media: MediaPeekInfo | null) => void>();
  private selectPostListeners = new Set<(postId: string) => void>();

  private readonly handleDocClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    const card = target?.closest?.(
      '.TopstoryItem, .HotItem, .List-item',
    ) as HTMLElement | null;
    if (!card) {
      return;
    }
    for (const post of this.posts) {
      if (post.nativeElement === card) {
        for (const listener of this.selectPostListeners) {
          listener(post.id);
        }
        break;
      }
    }
  };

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
    this.scanRunner = createThrottledRunner(() => this.scanNow(), SCAN_THROTTLE_MS);
  }

  matches(url: URL): boolean {
    if (url.protocol !== 'https:') {
      return false;
    }
    return url.hostname.toLowerCase() === 'www.zhihu.com';
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  getTabs(): SiteTab[] {
    const discovered: SiteTab[] = [];
    const nextEls = new Map<string, HTMLElement>();
    const seenKeys = new Set<string>();
    let activeFromDom: string | null = null;

    // Tier 1: Explicit timeline/tab selectors, skipping AppHeader chrome.
    const tier1 = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        '.TopstoryTabs-link, .TopstoryTabs a, .Tabs-link, [role="tablist"] [role="tab"]',
      ),
    );
    tier1.forEach((el, idx) => {
      if (isInsideAppHeader(el)) {
        return;
      }
      const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const tab = resolveTabKeyFromLink(el, label, idx);
      if (seenKeys.has(tab.key)) {
        return;
      }
      seenKeys.add(tab.key);
      discovered.push(tab);
      nextEls.set(tab.key, el);

      if (
        el.classList.contains('is-active') ||
        el.getAttribute('aria-selected') === 'true'
      ) {
        activeFromDom = tab.key;
      }
    });

    // Tier 2: Fallback only for canonical keys missing from Tier 1, requiring matching text outside AppHeader.
    if (
      !seenKeys.has('recommend') ||
      !seenKeys.has('follow') ||
      !seenKeys.has('hot')
    ) {
      const tier2 = Array.from(
        this.doc.querySelectorAll<HTMLElement>(
          'a[href="/"], a[href="/follow"], a[href="/hot"]',
        ),
      );
      for (const el of tier2) {
        if (isInsideAppHeader(el)) {
          continue;
        }
        const href = el.getAttribute('href') ?? '';
        const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        let tab: SiteTab | null = null;
        if (
          (href === '/' || href === 'https://www.zhihu.com/') &&
          label.includes('推荐')
        ) {
          tab = { key: 'recommend', label, kind: 'feed' };
        } else if (
          (href === '/follow' || href.endsWith('/follow')) &&
          label.includes('关注')
        ) {
          tab = { key: 'follow', label, kind: 'feed' };
        } else if (
          (href === '/hot' || href.endsWith('/hot')) &&
          label.includes('热榜')
        ) {
          tab = { key: 'hot', label, kind: 'hot' };
        }
        if (!tab || seenKeys.has(tab.key)) {
          continue;
        }
        seenKeys.add(tab.key);
        discovered.push(tab);
        nextEls.set(tab.key, el);

        if (
          !activeFromDom &&
          (el.classList.contains('is-active') ||
            el.getAttribute('aria-selected') === 'true')
        ) {
          activeFromDom = tab.key;
        }
      }
    }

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
    this.doc.addEventListener('click', this.handleDocClick, { passive: true });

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
      this.scanRunner.cancel();
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.doc.removeEventListener('mouseover', this.handleMouseOver);
      this.doc.removeEventListener('mouseout', this.handleMouseOut);
      this.doc.removeEventListener('click', this.handleDocClick);
      this.videoGuard.restoreAll();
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

  onSelectPost(cb: (postId: string) => void): () => void {
    this.selectPostListeners.add(cb);
    return () => {
      this.selectPostListeners.delete(cb);
    };
  }

  setMediaMode(mode: MediaMode): void {
    this.mediaMode = mode;
    if (mode === 'visible') {
      this.videoGuard.restoreAll();
    } else {
      this.videoGuard.muteAndPause(this.doc);
    }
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
    this.scanRunner.markRun();
    if (this.mediaMode === 'collapsed') {
      this.videoGuard.muteAndPause(this.doc);
    }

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
    this.scanRunner.schedule();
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

  private resolveCategoryLabel(tabKey: string): string {
    const found = this.cachedTabs.find((tab) => tab.key === tabKey);
    if (found?.label) {
      return found.label;
    }
    if (tabKey === 'hot') {
      return '热榜';
    }
    if (tabKey === 'follow') {
      return '关注';
    }
    if (tabKey === 'recommend') {
      return '推荐';
    }
    return tabKey;
  }

  private applyDomFilterAndSelection(): void {
    const query = this.filterState.query?.trim().toLowerCase() ?? '';
    const minLikes = this.filterState.minLikes ?? 0;
    const onlyBookmarks = Boolean(this.filterState.onlyBookmarks);
    const bookmarkedIds = this.filterState.bookmarkedIds;
    const readPostIds = this.filterState.readPostIds;
    const selectedPostId = this.filterState.selectedPostId ?? null;

    let visibleRow = 0;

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
        visibleRow += 1;
        el.setAttribute('data-deskcamo-row', String(visibleRow).padStart(2, '0'));
      } else {
        el.setAttribute('data-deskcamo-filtered-out', 'true');
        el.removeAttribute('data-deskcamo-row');
      }

      const categoryLabel = this.resolveCategoryLabel(post.tabKey);
      el.setAttribute('data-deskcamo-tab', categoryLabel);

      const isSaved = Boolean(bookmarkedIds?.has(post.id));
      const isRead = Boolean(readPostIds?.has(post.id));
      const statusText = isSaved ? '★ Saved' : isRead ? 'Read' : 'New';
      const metricsStatus = post.metrics.heat
        ? `${post.metrics.heat} · ${statusText}`
        : `L:${formatCompactCount(post.metrics.likes)} R:${formatCompactCount(post.metrics.replies)} · ${statusText}`;
      el.setAttribute('data-deskcamo-metrics-status', metricsStatus);

      const titleEl = el.querySelector<HTMLElement>(
        '.ContentItem-title, .HotItem-title',
      );
      if (titleEl) {
        titleEl.setAttribute('data-deskcamo-cat', categoryLabel);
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
      '[data-deskcamo-filtered-out], [data-deskcamo-selected], [data-deskcamo-media-src], [data-deskcamo-row], [data-deskcamo-tab], [data-deskcamo-metrics-status], [data-deskcamo-cat]',
    );
    for (const el of marked) {
      el.removeAttribute('data-deskcamo-filtered-out');
      el.removeAttribute('data-deskcamo-selected');
      el.removeAttribute('data-deskcamo-media-src');
      el.removeAttribute('data-deskcamo-media-type');
      el.removeAttribute('data-deskcamo-media-alt');
      el.removeAttribute('data-deskcamo-row');
      el.removeAttribute('data-deskcamo-tab');
      el.removeAttribute('data-deskcamo-metrics-status');
      el.removeAttribute('data-deskcamo-cat');
    }
  }
}
