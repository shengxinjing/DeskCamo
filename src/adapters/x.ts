import type {
  PlatformAdapter,
  SiteTab,
  UnifiedComment,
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

const X_HOST_STYLE_ID = 'deskcamo-x-host-style';
const X_HOST_CSS = `
html[data-deskcamo-site="x"][data-deskcamo-active="true"],
html[data-deskcamo-site="x"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="x"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="x"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="x"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const DEFAULT_X_TABS: SiteTab[] = [
  { key: 'for-you', label: 'For you', kind: 'feed' },
  { key: 'following', label: 'Following', kind: 'feed' },
];

const SCAN_THROTTLE_MS = 120;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;

function isInsideQuoteContainer(link: HTMLElement, article: HTMLElement): boolean {
  let cur: HTMLElement | null = link.parentElement;
  while (cur && cur !== article) {
    if (
      cur.getAttribute('role') === 'link' ||
      cur.getAttribute('data-testid') === 'quoteTweet'
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function extractStatusInfo(
  article: HTMLElement,
): { id: string; url: string; linkEl: HTMLAnchorElement | null } | null {
  const validLinks = Array.from(
    article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]'),
  ).filter((link) => /\/status\/\d+/.test(link.getAttribute('href') ?? ''));

  if (validLinks.length === 0) {
    return null;
  }

  // Prefer the outer tweet's timestamp permalink over any nested quoted-tweet links.
  const timeLink =
    validLinks.find(
      (link) =>
        link.querySelector('time') !== null &&
        !isInsideQuoteContainer(link, article),
    ) ??
    validLinks.find((link) => link.querySelector('time') !== null) ??
    validLinks.find((link) => !isInsideQuoteContainer(link, article)) ??
    validLinks[0] ??
    null;

  if (!timeLink) {
    return null;
  }

  const href = timeLink.getAttribute('href') ?? '';
  const idMatch = href.match(/\/status\/(\d+)/);
  if (!idMatch || !idMatch[1]) {
    return null;
  }

  const id = idMatch[1];
  let canonicalUrl = `https://x.com/i/status/${id}`;
  try {
    const parsed = new URL(href, 'https://x.com');
    const cleanPath = parsed.pathname.replace(
      /\/(analytics|photo\/\d+|video\/\d+|likes|retweets|quotes)$/,
      '',
    );
    canonicalUrl = `https://x.com${cleanPath}`;
  } catch {
    // Keep fallback canonicalUrl
  }

  return { id, url: canonicalUrl, linkEl: timeLink };
}

function extractAuthor(article: HTMLElement): { name: string; handle?: string } {
  const userNameEl = article.querySelector<HTMLElement>('[data-testid="User-Name"]');
  if (!userNameEl) {
    return { name: 'X User' };
  }

  const textCandidates = Array.from(userNameEl.querySelectorAll('span, a'))
    .map((node) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter((text) => text.length > 0 && text !== '·');

  let handle: string | undefined;
  let name: string | undefined;

  for (const text of textCandidates) {
    if (/^@[A-Za-z0-9_]{1,30}$/.test(text)) {
      if (!handle) {
        handle = text;
      }
      continue;
    }
    if (
      !name &&
      !text.startsWith('@') &&
      !/^\d+[smhd]$/.test(text) &&
      text.toLowerCase() !== 'verified account'
    ) {
      name = text;
    }
  }

  if (!handle) {
    const profileLink = userNameEl.querySelector<HTMLAnchorElement>('a[href^="/"]');
    const href = profileLink?.getAttribute('href') ?? '';
    const seg = href.split('/').filter(Boolean)[0];
    if (seg && /^[A-Za-z0-9_]{1,30}$/.test(seg)) {
      handle = `@${seg}`;
    }
  }

  return {
    name: name ?? (handle ? handle.slice(1) : 'X User'),
    ...(handle ? { handle } : {}),
  };
}

function extractBody(article: HTMLElement): string {
  const textEls = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="tweetText"]'),
  );
  if (textEls.length === 0) {
    return '';
  }

  const mainText = textEls[0]?.textContent?.trim() ?? '';
  const quoteParts = textEls
    .slice(1)
    .map((el) => el.textContent?.trim() ?? '')
    .filter((text) => text.length > 0);

  if (quoteParts.length === 0) {
    return mainText;
  }

  const quoteBlock = quoteParts.map((q) => `> Quote: ${q}`).join('\n');
  return mainText ? `${mainText}\n${quoteBlock}` : quoteBlock;
}

function readButtonMetric(
  article: HTMLElement,
  selector: string,
): number | undefined {
  const el = article.querySelector<HTMLElement>(selector);
  if (!el) {
    return undefined;
  }
  const textVal = parseMetricCount(el.textContent);
  if (textVal !== undefined) {
    return textVal;
  }
  return parseMetricCount(el.getAttribute('aria-label'));
}

function extractMedia(
  article: HTMLElement,
): Array<{ type: 'image' | 'video'; url: string; alt?: string }> | undefined {
  const items: Array<{ type: 'image' | 'video'; url: string; alt?: string }> = [];
  const seenUrls = new Set<string>();

  const imgs = article.querySelectorAll<HTMLImageElement>(
    '[data-testid="tweetPhoto"] img, [data-testid="card.layoutLarge.media"] img',
  );
  for (const img of imgs) {
    const url = img.getAttribute('src') || img.src || '';
    if (!url || seenUrls.has(url)) {
      continue;
    }
    seenUrls.add(url);
    const alt = img.getAttribute('alt')?.trim();
    items.push({
      type: 'image',
      url,
      ...(alt ? { alt } : {}),
    });
  }

  const videos = article.querySelectorAll<HTMLVideoElement>(
    '[data-testid="videoPlayer"] video, video',
  );
  for (const video of videos) {
    const url =
      video.getAttribute('poster') ||
      video.getAttribute('src') ||
      video.currentSrc ||
      '';
    if (!url || seenUrls.has(url)) {
      continue;
    }
    seenUrls.add(url);
    items.push({
      type: 'video',
      url,
      alt: 'Video',
    });
  }

  return items.length > 0 ? items : undefined;
}

function normalizeXTab(label: string, index: number): SiteTab {
  const trimmed = label.replace(/\s+/g, ' ').trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'for you' || trimmed === '为你推荐' || trimmed === '推荐') {
    return { key: 'for-you', label: trimmed, kind: 'feed' };
  }
  if (lower === 'following' || trimmed === '正在关注' || trimmed === '关注') {
    return { key: 'following', label: trimmed, kind: 'feed' };
  }
  return {
    key: `list-${slugifyTabLabel(trimmed, index + 1)}`,
    label: trimmed,
    kind: 'list',
  };
}

export class XAdapter implements PlatformAdapter {
  readonly id = 'x';
  readonly displayName = 'x.com';
  readonly mode = 'dom-observer-overlay' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;
  private postsByTab = new Map<string, Map<string, UnifiedPost>>();
  private likedState = new Map<string, boolean>();
  private bookmarkedState = new Map<string, boolean>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...DEFAULT_X_TABS];
  private activeTabKey = 'for-you';
  private pendingTabSwitch: {
    targetKey: string;
    fromKey: string;
    previousIds: Set<string>;
    startedAt: number;
    sawEmpty: boolean;
  } | null = null;

  private observer: MutationObserver | null = null;
  private onUpdateCb: ((posts: UnifiedPost[]) => void) | null = null;
  private tabListeners = new Set<(tabs: SiteTab[], activeTabKey: string) => void>();
  private lastLoadMoreAt = 0;

  constructor(doc: Document = document, win: Window = window) {
    this.doc = doc;
    this.win = win;
    this.scanRunner = createThrottledRunner(() => this.scanNow(), SCAN_THROTTLE_MS);
  }

  matches(url: URL): boolean {
    if (url.protocol !== 'https:') {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return host === 'x.com' || host === 'twitter.com';
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  getTabs(): SiteTab[] {
    const tabEls = Array.from(
      this.doc.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'),
    );
    const listLinks = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        'a[data-testid="AppTabBar_Lists_Link"], nav a[href$="/lists"], a[href*="/i/lists/"]',
      ),
    );
    if (tabEls.length === 0 && listLinks.length === 0) {
      return [...this.cachedTabs];
    }

    const nextTabs: SiteTab[] = [];
    const nextElements = new Map<string, HTMLElement>();
    const seenKeys = new Set<string>();
    const seenPathnames = new Set<string>();
    let detectedActive: string | null = null;

    tabEls.forEach((el, idx) => {
      const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (!label) {
        return;
      }
      const tab = normalizeXTab(label, idx);
      let uniqueKey = tab.key;
      if (seenKeys.has(uniqueKey)) {
        uniqueKey = `${tab.key}-${idx + 1}`;
      }
      seenKeys.add(uniqueKey);
      const rawHref =
        el.getAttribute('href') ??
        el.querySelector<HTMLAnchorElement>('a[href]')?.getAttribute('href') ??
        '';
      if (rawHref) {
        try {
          seenPathnames.add(new URL(rawHref, 'https://x.com').pathname);
        } catch {
          // Ignore malformed href.
        }
      }

      const finalTab: SiteTab = { ...tab, key: uniqueKey };
      nextTabs.push(finalTab);
      nextElements.set(uniqueKey, el);

      if (el.getAttribute('aria-selected') === 'true') {
        detectedActive = uniqueKey;
      }
    });

    for (const el of listLinks) {
      if (el.closest('[role="tablist"]') !== null) {
        continue;
      }
      const rawHref = el.getAttribute('href') ?? '';
      if (!rawHref) {
        continue;
      }
      let pathname = '';
      try {
        pathname = new URL(rawHref, 'https://x.com').pathname;
      } catch {
        continue;
      }
      if (!pathname || seenPathnames.has(pathname)) {
        continue;
      }

      const rawLabel = (
        el.textContent ||
        el.getAttribute('aria-label') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();

      let listTab: SiteTab | null = null;
      const listIdMatch = pathname.match(/\/i\/lists\/(\d+)/);
      if (listIdMatch?.[1]) {
        listTab = {
          key: `list-${listIdMatch[1]}`,
          label: rawLabel || `List ${listIdMatch[1]}`,
          kind: 'list',
        };
      } else if (pathname.endsWith('/lists')) {
        listTab = {
          key: 'lists',
          label: rawLabel || 'Lists',
          kind: 'list',
        };
      }

      if (!listTab || seenKeys.has(listTab.key)) {
        continue;
      }
      seenKeys.add(listTab.key);
      seenPathnames.add(pathname);
      nextTabs.push(listTab);
      nextElements.set(listTab.key, el);
    }

    if (nextTabs.length > 0) {
      this.cachedTabs = nextTabs;
      this.tabElements = nextElements;

      if (!detectedActive) {
        try {
          const pathname = this.win.location.pathname;
          const listIdMatch = pathname.match(/\/i\/lists\/(\d+)/);
          if (listIdMatch?.[1] && nextElements.has(`list-${listIdMatch[1]}`)) {
            detectedActive = `list-${listIdMatch[1]}`;
          } else if (pathname.endsWith('/lists') && nextElements.has('lists')) {
            detectedActive = 'lists';
          }
        } catch {
          // Ignore invalid location access.
        }
      }

      const guardActive =
        this.pendingTabSwitch !== null &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;

      if (
        guardActive &&
        detectedActive === this.pendingTabSwitch?.fromKey
      ) {
        this.activeTabKey = this.pendingTabSwitch.targetKey;
      } else if (detectedActive) {
        this.activeTabKey = detectedActive;
      } else if (!nextElements.has(this.activeTabKey) && nextTabs[0]) {
        this.activeTabKey = nextTabs[0].key;
      }
    }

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
    const prevKey = this.activeTabKey;
    this.getTabs();
    const targetEl = this.tabElements.get(tabKey);

    if (tabKey !== prevKey) {
      const currentArticles = Array.from(
        this.doc.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
      );
      const previousIds = new Set<string>();
      for (const article of currentArticles) {
        const info = extractStatusInfo(article);
        if (info?.id) {
          previousIds.add(info.id);
        }
      }
      this.pendingTabSwitch =
        previousIds.size > 0
          ? {
              targetKey: tabKey,
              fromKey: prevKey,
              previousIds,
              startedAt: Date.now(),
              sawEmpty: false,
            }
          : null;
    }

    this.activeTabKey = tabKey;

    if (targetEl && targetEl.isConnected) {
      targetEl.click();
    }
    try {
      this.win.scrollTo({ top: 0 });
    } catch {
      // Ignore environments where window.scrollTo is not implemented.
    }

    this.notifyTabListeners();
    this.emitPosts();
    this.scheduleScan();
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, X_HOST_STYLE_ID, X_HOST_CSS);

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
      this.videoGuard.restoreAll();
      this.onUpdateCb = null;
      unmountHostStyle(this.doc, X_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
    const now = Date.now();
    if (now - this.lastLoadMoreAt < LOAD_MORE_COOLDOWN_MS) {
      return;
    }
    this.lastLoadMoreAt = now;
    const step = Math.max((this.win.innerHeight || 800) * 0.85, 720);
    try {
      this.win.scrollBy({
        top: step,
        behavior: 'instant' as ScrollBehavior,
      });
    } catch {
      // Ignore environments where window.scrollBy is not implemented.
    }
  }

  isPostLiked(postId: string): boolean {
    return this.likedState.get(postId) ?? false;
  }

  isPostBookmarked(postId: string): boolean {
    return this.bookmarkedState.get(postId) ?? false;
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const article = this.findLiveArticle(postId);
    const post = this.getOrCreateTabMap(this.activeTabKey).get(postId);

    if (action === 'like') {
      const btn = article?.querySelector<HTMLElement>(
        '[data-testid="like"], [data-testid="unlike"]',
      );
      if (btn) {
        btn.click();
        const wasLiked = btn.getAttribute('data-testid') === 'unlike';
        this.likedState.set(postId, !wasLiked);
        this.scheduleScan();
      }
      return;
    }

    if (action === 'bookmark') {
      const btn = article?.querySelector<HTMLElement>(
        '[data-testid="bookmark"], [data-testid="removeBookmark"]',
      );
      if (btn) {
        btn.click();
        const wasBookmarked =
          btn.getAttribute('data-testid') === 'removeBookmark';
        this.bookmarkedState.set(postId, !wasBookmarked);
        this.scheduleScan();
      }
      return;
    }

    if (action === 'open') {
      const statusLink = article
        ? extractStatusInfo(article)?.linkEl ?? null
        : null;
      if (statusLink && statusLink.isConnected) {
        statusLink.click();
        return;
      }
      if (post?.url) {
        try {
          this.win.location.assign(post.url);
        } catch {
          // Ignore navigation errors in synthetic environments.
        }
      }
    }
  }

  notifyUrlChange(): void {
    this.scheduleScan();
  }

  /** Exposed for deterministic unit testing and immediate refresh. */
  scanNow(): void {
    this.scanRunner.markRun();
    this.videoGuard.muteAndPause(this.doc);

    const prevTabsJson = JSON.stringify(this.cachedTabs);
    const prevActiveTab = this.activeTabKey;
    this.getTabs();
    if (
      JSON.stringify(this.cachedTabs) !== prevTabsJson ||
      this.activeTabKey !== prevActiveTab
    ) {
      this.notifyTabListeners();
    }

    const tabKey = this.activeTabKey;
    const articles = Array.from(
      this.doc.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
    );
    const parsedArticles: UnifiedPost[] = [];
    for (const article of articles) {
      const parsed = this.parseArticle(article, tabKey);
      if (parsed) {
        parsedArticles.push(parsed);
      }
    }

    if (this.pendingTabSwitch) {
      if (parsedArticles.length === 0) {
        this.pendingTabSwitch.sawEmpty = true;
        this.emitPosts();
        return;
      }
      const hasFreshTweet = parsedArticles.some(
        (p) => !this.pendingTabSwitch!.previousIds.has(p.id),
      );
      if (
        !hasFreshTweet &&
        !this.pendingTabSwitch.sawEmpty &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS
      ) {
        this.emitPosts();
        return;
      }
      this.pendingTabSwitch = null;
    }

    const tabMap = this.getOrCreateTabMap(tabKey);
    const focalStatusId = this.getDetailFocalStatusId();
    let seenFocal = false;
    const focalReplies: UnifiedComment[] = [];

    for (const parsed of parsedArticles) {
      if (focalStatusId && parsed.id === focalStatusId) {
        seenFocal = true;
        const existing = tabMap.get(parsed.id);
        tabMap.set(parsed.id, {
          ...parsed,
          comments: existing?.comments ?? parsed.comments,
        });
        continue;
      }

      if (focalStatusId && seenFocal) {
        const authorLabel = parsed.author.handle
          ? `${parsed.author.name} (${parsed.author.handle})`
          : parsed.author.name;
        focalReplies.push({
          id: parsed.id,
          author: authorLabel,
          body: parsed.body,
          publishedAt: parsed.publishedAt,
          likes: parsed.metrics.likes,
        });
        continue;
      }

      const existing = tabMap.get(parsed.id);
      tabMap.set(parsed.id, {
        ...parsed,
        comments: existing?.comments ?? parsed.comments,
      });
    }

    if (focalStatusId && focalReplies.length > 0) {
      const focalPost = tabMap.get(focalStatusId);
      if (focalPost) {
        const merged = mergeComments(focalPost.comments ?? [], focalReplies);
        tabMap.set(focalStatusId, {
          ...focalPost,
          comments: merged,
          metrics: {
            ...focalPost.metrics,
            replies: Math.max(focalPost.metrics.replies ?? 0, merged.length),
          },
        });
      }
    }

    this.emitPosts();
  }

  private scheduleScan(): void {
    this.scanRunner.schedule();
  }

  private getOrCreateTabMap(tabKey: string): Map<string, UnifiedPost> {
    let map = this.postsByTab.get(tabKey);
    if (!map) {
      map = new Map<string, UnifiedPost>();
      this.postsByTab.set(tabKey, map);
    }
    return map;
  }

  private emitPosts(): void {
    if (!this.onUpdateCb) {
      return;
    }
    const posts = Array.from(this.getOrCreateTabMap(this.activeTabKey).values());
    this.onUpdateCb(posts);
  }

  private notifyTabListeners(): void {
    const tabs = [...this.cachedTabs];
    for (const listener of this.tabListeners) {
      listener(tabs, this.activeTabKey);
    }
  }

  private getDetailFocalStatusId(): string | null {
    try {
      const match = this.win.location.pathname.match(/\/status\/(\d+)/);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }

  private findLiveArticle(postId: string): HTMLElement | null {
    const cached = this.getOrCreateTabMap(this.activeTabKey).get(postId)
      ?.nativeElement;
    if (
      cached &&
      cached.isConnected &&
      extractStatusInfo(cached)?.id === postId
    ) {
      return cached;
    }
    const articles = Array.from(
      this.doc.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
    );
    for (const article of articles) {
      if (extractStatusInfo(article)?.id === postId) {
        return article;
      }
    }
    return null;
  }

  private parseArticle(
    article: HTMLElement,
    tabKey: string,
  ): UnifiedPost | null {
    const statusInfo = extractStatusInfo(article);
    if (!statusInfo) {
      return null;
    }

    const author = extractAuthor(article);
    const body = extractBody(article);
    const timeEl =
      statusInfo.linkEl?.querySelector('time') ?? article.querySelector('time');
    const publishedAt =
      timeEl?.getAttribute('datetime') ?? timeEl?.textContent?.trim() ?? '';

    const likes = readButtonMetric(
      article,
      '[data-testid="like"], [data-testid="unlike"]',
    );
    const replies = readButtonMetric(article, '[data-testid="reply"]');
    const views = readButtonMetric(article, 'a[href*="/analytics"]');
    const media = extractMedia(article);

    const isLiked = article.querySelector('[data-testid="unlike"]') !== null;
    const isBookmarked =
      article.querySelector('[data-testid="removeBookmark"]') !== null;
    this.likedState.set(statusInfo.id, isLiked);
    this.bookmarkedState.set(statusInfo.id, isBookmarked);

    const firstLine = body
      .split('\n')[0]
      ?.trim()
      .slice(0, 72);

    return {
      id: statusInfo.id,
      platform: 'x',
      tabKey,
      title: firstLine || (author.handle ? `${author.name} (${author.handle})` : author.name),
      body: body || (media ? `[${media.length} media attachment(s)]` : ''),
      author,
      publishedAt,
      metrics: {
        ...(likes !== undefined ? { likes } : {}),
        ...(replies !== undefined ? { replies } : {}),
        ...(views !== undefined ? { views } : {}),
      },
      ...(media ? { media } : {}),
      url: statusInfo.url,
      nativeElement: article,
    };
  }
}

function mergeComments(
  existing: UnifiedComment[],
  incoming: UnifiedComment[],
): UnifiedComment[] {
  const map = new Map<string, UnifiedComment>();
  for (const item of existing) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}
