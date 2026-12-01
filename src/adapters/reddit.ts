import type {
  MediaMode,
  PlatformAdapter,
  SiteTab,
  UnifiedComment,
  UnifiedPost,
} from '../types';
import {
  areCommentsEqual,
  arePostsEqual,
  createThrottledRunner,
  isDeskCamoOnlyMutation,
  mountHostStyle,
  parseMetricCount,
  type ThrottledRunner,
  unmountHostStyle,
  VideoMuteGuard,
} from './utils';

const REDDIT_HOST_STYLE_ID = 'deskcamo-reddit-host-style';
const REDDIT_HOST_CSS = `
html[data-deskcamo-site="reddit"][data-deskcamo-active="true"],
html[data-deskcamo-site="reddit"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="reddit"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="reddit"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="reddit"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const SCAN_THROTTLE_MS = 240;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;
const MAX_COMMENTS_PER_POST = 60;

const ALLOWED_HOSTNAMES = new Set([
  'www.reddit.com',
  'old.reddit.com',
  'reddit.com',
]);

const BLOCK_CHILD_SELECTOR = 'p, li, blockquote, pre, h1, h2, h3, h4';
const IGNORED_BODY_SELECTOR = 'style, script, button';
const UPVOTE_BUTTON_SELECTOR =
  'button[upvote], [data-testid="upvote-button"], button[aria-label*="upvote" i]';
const SAVE_BUTTON_SELECTOR =
  'button[data-testid="save-button"], button[aria-label*="save" i]';
const SHREDDIT_MEDIA_IMG_SELECTOR =
  '[slot="post-media-container"] img, gallery-carousel img, img.preview-img, shreddit-aspect-ratio img';

const REDDIT_CARD_SELECTOR = 'shreddit-post, .thing.link';
const REDDIT_COMMENT_SELECTOR =
  'shreddit-comment, shreddit-comment-tree, .commentarea, .thing.comment';
const REDDIT_TAB_SELECTOR = 'shreddit-sort-dropdown, .tabmenu';
const REDDIT_FEED_CONTAINER_SELECTOR =
  'shreddit-feed, #siteTable, faceplate-batch';
const REDDIT_RELEVANT_NODE_SELECTOR = [
  REDDIT_CARD_SELECTOR,
  REDDIT_COMMENT_SELECTOR,
  REDDIT_TAB_SELECTOR,
  REDDIT_FEED_CONTAINER_SELECTOR,
].join(', ');

interface CachedRedditCard {
  id: string;
  post: UnifiedPost;
  tabKey: string;
  routeKey: string;
  hasThreadComments: boolean;
  liked: boolean;
  bookmarked?: boolean;
  expandable: boolean;
  expanded: boolean;
}

const MEDIA_EXTENSION_RE =
  /\.(?:png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m3u8)(?:$|[?#])/i;
const MEDIA_HOST_RE =
  /^(?:i\.redd\.it|v\.redd\.it|preview\.redd\.it|external-preview\.redd\.it|i\.imgur\.com|redgifs\.com|www\.redgifs\.com)$/i;
const AVATAR_OR_ICON_RE =
  /(?:avatar|snoovatar|community[-_]?icon|subreddit[-_]?icon|award|emoji|badge)/i;

interface RouteContext {
  kind: 'thread' | 'subreddit' | 'global';
  subName?: string;
  postId?: string;
  activeTabKey: string;
  tabs: SiteTab[];
}

function normalizeInlineWhitespace(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function stripZeroWidth(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function isRedditDomain(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'reddit.com' ||
    lower.endsWith('.reddit.com') ||
    lower === 'redd.it' ||
    lower.endsWith('.redd.it')
  );
}

function resolveUrl(rawHref: string | null | undefined, origin: string): string {
  const trimmed = rawHref?.trim();
  if (!trimmed) {
    return origin;
  }
  try {
    return new URL(trimmed, origin).href;
  } catch {
    return origin;
  }
}

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

function cleanAuthorName(raw: string | null | undefined): string {
  const normalized = normalizeInlineWhitespace(raw)
    .replace(/^\/?(?:u|user)\//i, '')
    .trim();
  return normalized;
}

function normalizeSubredditName(raw: string | null | undefined): string {
  const normalized = normalizeInlineWhitespace(raw);
  if (!normalized) {
    return '';
  }
  const stripped = normalized.replace(/^\/?r\//i, '').replace(/\/.*$/, '').trim();
  return stripped ? `r/${stripped}` : '';
}

function extractExternalLinkBody(
  rawHref: string | null | undefined,
  origin: string,
): string | undefined {
  const trimmed = rawHref?.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    if (isRedditDomain(parsed.hostname)) {
      return undefined;
    }
    if (
      MEDIA_HOST_RE.test(parsed.hostname) ||
      MEDIA_EXTENSION_RE.test(parsed.pathname)
    ) {
      return undefined;
    }
    const displayHref = /^https?:\/\//i.test(trimmed) ? trimmed : parsed.href;
    return `Link: ${displayHref}`;
  } catch {
    return undefined;
  }
}

function collectCleanText(
  root: Node,
  preserveNewlines: boolean,
  ownerComment?: HTMLElement,
): string {
  const parts: string[] = [];

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1) {
      return;
    }
    const el = node as HTMLElement;
    if (el.matches(IGNORED_BODY_SELECTOR)) {
      return;
    }
    if (
      ownerComment &&
      el.tagName.toLowerCase() === 'shreddit-comment' &&
      el !== ownerComment
    ) {
      return;
    }
    if (el.tagName === 'BR') {
      parts.push(preserveNewlines ? '\n' : ' ');
      return;
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  walk(root);
  const raw = stripZeroWidth(parts.join(''));
  if (preserveNewlines) {
    return raw
      .split('\n')
      .map((line) => line.replace(/[ \t\r]+/g, ' ').trimEnd())
      .join('\n')
      .trim();
  }
  return raw.replace(/\s+/g, ' ').trim();
}

function extractRichBodyText(
  container: HTMLElement | null | undefined,
  ownerComment?: HTMLElement,
): string {
  if (!container) {
    return '';
  }

  const blockNodes = Array.from(
    container.querySelectorAll<HTMLElement>(BLOCK_CHILD_SELECTOR),
  ).filter((el) => {
    if (el.closest(IGNORED_BODY_SELECTOR) !== null) {
      return false;
    }
    if (ownerComment && el.closest('shreddit-comment') !== ownerComment) {
      return false;
    }
    return el.querySelector(BLOCK_CHILD_SELECTOR) === null;
  });

  if (blockNodes.length > 0) {
    const lines = blockNodes
      .map((block) => {
        const isPre = block.tagName === 'PRE';
        return collectCleanText(block, isPre, ownerComment);
      })
      .filter((line) => line.length > 0);
    if (lines.length > 0) {
      return lines.join('\n');
    }
  }

  return collectCleanText(container, false, ownerComment);
}

function isDeletedOrEmptyBody(body: string): boolean {
  const trimmed = body.trim();
  return !trimmed || trimmed === '[deleted]' || trimmed === '[removed]';
}

function formatCommentWithDepth(body: string, depth: number): string {
  if (depth <= 0) {
    return body;
  }
  const indent = '  '.repeat(Math.min(depth, 3));
  return `${indent}\u21B3 ${body}`;
}

function isSkippableShredditImage(img: HTMLImageElement, src: string): boolean {
  if (!src || src.startsWith('data:')) {
    return true;
  }
  if (AVATAR_OR_ICON_RE.test(src)) {
    return true;
  }
  const alt = img.getAttribute('alt') ?? '';
  const cls = img.className ?? '';
  if (AVATAR_OR_ICON_RE.test(alt) || AVATAR_OR_ICON_RE.test(cls)) {
    return true;
  }
  if (
    img.closest('[slot="credit-bar"], [slot="authorName"], faceplate-tracker[noun="user_avatar"]') !==
    null
  ) {
    return true;
  }
  const widthAttr = img.getAttribute('width');
  const heightAttr = img.getAttribute('height');
  const w = widthAttr ? Number.parseInt(widthAttr, 10) : Number.NaN;
  const h = heightAttr ? Number.parseInt(heightAttr, 10) : Number.NaN;
  if ((Number.isFinite(w) && w > 0 && w <= 24) || (Number.isFinite(h) && h > 0 && h <= 24)) {
    return true;
  }
  return false;
}

function extractRouteContext(pathname: string): RouteContext {
  const threadMatch = pathname.match(/^\/r\/([^/]+)\/comments\/([a-z0-9]+)/i);
  if (threadMatch && threadMatch[1] && threadMatch[2]) {
    const subName = threadMatch[1];
    const postId = `t3_${threadMatch[2]}`;
    return {
      kind: 'thread',
      subName,
      postId,
      activeTabKey: 'thread',
      tabs: [
        { key: 'thread', label: `r/${subName} · Thread`, kind: 'list' },
        { key: 'hot', label: `r/${subName} · Hot`, kind: 'hot' },
        { key: 'new', label: 'New', kind: 'feed' },
        { key: 'top', label: 'Top', kind: 'hot' },
        { key: 'home', label: 'Home', kind: 'feed' },
      ],
    };
  }

  const subMatch = pathname.match(/^\/r\/([^/]+)(?:\/([^/]+))?/i);
  if (subMatch && subMatch[1]) {
    const subName = subMatch[1];
    const lowerSub = subName.toLowerCase();
    const segment = (subMatch[2] ?? '').toLowerCase();

    if (lowerSub !== 'popular' && lowerSub !== 'all') {
      let activeTabKey = 'hot';
      if (segment === 'new') {
        activeTabKey = 'new';
      } else if (segment === 'top') {
        activeTabKey = 'top';
      } else if (segment === 'rising') {
        activeTabKey = 'rising';
      }
      return {
        kind: 'subreddit',
        subName,
        activeTabKey,
        tabs: [
          { key: 'hot', label: `r/${subName} · Hot`, kind: 'hot' },
          { key: 'new', label: 'New', kind: 'feed' },
          { key: 'top', label: 'Top', kind: 'hot' },
          { key: 'rising', label: 'Rising', kind: 'feed' },
          { key: 'home', label: 'Home', kind: 'feed' },
        ],
      };
    }

    let globalSubTab = 'popular';
    if (segment === 'new') {
      globalSubTab = 'new';
    } else if (segment === 'top') {
      globalSubTab = 'top';
    } else if (segment === 'hot') {
      globalSubTab = 'hot';
    }
    return {
      kind: 'global',
      activeTabKey: globalSubTab,
      tabs: [
        { key: 'home', label: 'Home', kind: 'feed' },
        { key: 'popular', label: 'Popular', kind: 'hot' },
        { key: 'hot', label: 'Hot', kind: 'hot' },
        { key: 'new', label: 'New', kind: 'feed' },
        { key: 'top', label: 'Top', kind: 'hot' },
      ],
    };
  }

  const clean = normalizePath(pathname).toLowerCase();
  let activeTabKey = 'home';
  if (clean === '/hot' || clean.startsWith('/hot/')) {
    activeTabKey = 'hot';
  } else if (clean === '/new' || clean.startsWith('/new/')) {
    activeTabKey = 'new';
  } else if (clean === '/top' || clean.startsWith('/top/')) {
    activeTabKey = 'top';
  }

  return {
    kind: 'global',
    activeTabKey,
    tabs: [
      { key: 'home', label: 'Home', kind: 'feed' },
      { key: 'popular', label: 'Popular', kind: 'hot' },
      { key: 'hot', label: 'Hot', kind: 'hot' },
      { key: 'new', label: 'New', kind: 'feed' },
      { key: 'top', label: 'Top', kind: 'hot' },
    ],
  };
}

export class RedditAdapter implements PlatformAdapter {
  readonly id = 'reddit';
  readonly displayName = 'reddit.com';
  readonly mode = 'dom-observer-overlay' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;
  private posts: UnifiedPost[] = [];
  private postsById = new Map<string, UnifiedPost>();
  private liveCards = new Map<string, HTMLElement>();
  private cardCache = new WeakMap<HTMLElement, CachedRedditCard>();
  private dirtyCards = new Set<HTMLElement>();
  private dirtyAll = true;
  private commentsDirty = true;
  private lastRouteKey: string | null = null;
  private lastScannedTabKey: string | null = null;
  private cachedThreadComments: UnifiedComment[] = [];
  private cachedThreadCommentsTargetId: string | null = null;
  private hasCachedThreadComments = false;
  private likedState = new Map<string, boolean>();
  private initialLikedState = new Map<string, boolean>();
  private initialExactLikes = new Map<string, number>();
  private bookmarkedState = new Map<string, boolean>();
  private expandableState = new Map<string, boolean>();
  private expandedState = new Map<string, boolean>();
  private followUpTimers = new Set<ReturnType<typeof setTimeout>>();
  private cachedTabs: SiteTab[] = [];
  private activeTabKey = 'home';
  private mediaMode: MediaMode = 'collapsed';
  private paused = false;
  private lastEmittedTabKey: string | null = null;
  private lastEmittedPosts: UnifiedPost[] = [];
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
    const ctx = this.readRouteContext();
    this.cachedTabs = ctx.tabs;
    this.activeTabKey = ctx.activeTabKey;
    this.scanRunner = createThrottledRunner(
      () => this.performScan(false),
      SCAN_THROTTLE_MS,
    );
  }

  matches(url: URL): boolean {
    if (url.protocol !== 'https:') {
      return false;
    }
    return ALLOWED_HOSTNAMES.has(url.hostname.toLowerCase());
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  getTabs(): SiteTab[] {
    const ctx = this.readRouteContext();
    this.cachedTabs = ctx.tabs;

    const guardActive =
      this.pendingTabSwitch !== null &&
      Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;

    if (guardActive && this.pendingTabSwitch) {
      if (ctx.activeTabKey === this.pendingTabSwitch.fromKey) {
        this.activeTabKey = this.pendingTabSwitch.targetKey;
      } else {
        this.activeTabKey = ctx.activeTabKey;
      }
    } else {
      this.activeTabKey = ctx.activeTabKey;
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
    const ctx = this.readRouteContext();
    this.cachedTabs = ctx.tabs;

    if (tabKey !== prevKey) {
      const previousIds = new Set<string>(this.posts.map((post) => post.id));
      for (const [idx, card] of this.queryShredditCards().entries()) {
        previousIds.add(this.extractShredditCardId(card, idx));
      }
      for (const [idx, card] of this.queryOldRedditCards().entries()) {
        previousIds.add(this.extractOldRedditCardId(card, idx));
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
    this.clearFollowUpScans();
    this.resetIncrementalCache();
    this.posts = [];
    this.postsById = new Map();
    this.liveCards.clear();
    this.initialLikedState.clear();
    this.initialExactLikes.clear();

    const origin = this.getOrigin();
    const targetPaths = this.resolveTabPaths(tabKey, ctx);
    const liveAnchor = this.findMatchingTabAnchor(targetPaths, origin);

    if (liveAnchor && liveAnchor.isConnected) {
      liveAnchor.click();
    } else if (targetPaths.length > 0) {
      const targetUrl = resolveUrl(targetPaths[0], origin);
      try {
        this.win.location.assign(targetUrl);
      } catch {
        // Ignore navigation errors in synthetic DOM tests.
      }
    }

    try {
      this.win.scrollTo({ top: 0 });
    } catch {
      // Ignore environments where window.scrollTo is unimplemented.
    }

    this.notifyTabListeners();
    this.emitPostsIfChanged();
    this.scheduleScan();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      this.scanRunner.cancel();
      this.clearFollowUpScans();
    } else {
      this.dirtyAll = true;
      this.commentsDirty = true;
      this.scheduleScan();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, REDDIT_HOST_STYLE_ID, REDDIT_HOST_CSS);

    this.scanNow();

    if (typeof MutationObserver !== 'undefined') {
      const root = this.doc.body ?? this.doc.documentElement;
      if (root) {
        this.observer = new MutationObserver((records) => {
          if (this.paused || isDeskCamoOnlyMutation(records)) {
            return;
          }
          if (!this.markRelevantMutations(records)) {
            return;
          }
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
      this.clearFollowUpScans();
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.videoGuard.restoreAll();
      this.resetIncrementalCache();
      this.liveCards.clear();
      this.initialLikedState.clear();
      this.initialExactLikes.clear();
      this.onUpdateCb = null;
      this.lastEmittedTabKey = null;
      this.lastEmittedPosts = [];
      this.paused = false;
      unmountHostStyle(this.doc, REDDIT_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
    if (this.isThreadPage()) {
      return;
    }
    const isShredditFeed = this.doc.querySelector('shreddit-post') !== null;
    if (!isShredditFeed) {
      return;
    }

    const now = Date.now();
    if (now - this.lastLoadMoreAt < LOAD_MORE_COOLDOWN_MS) {
      return;
    }
    this.lastLoadMoreAt = now;

    const docEl = this.doc.documentElement;
    const viewportHeight = this.win.innerHeight || 800;
    const scrollHeight = docEl?.scrollHeight ?? 0;
    const scrollY = this.win.scrollY ?? docEl?.scrollTop ?? 0;
    const nearBottom =
      scrollHeight > 0 && scrollY + viewportHeight >= scrollHeight - 80;

    try {
      if (nearBottom) {
        this.win.scrollTo({
          top: scrollHeight,
          behavior: 'smooth',
        });
      } else {
        const step = Math.max(viewportHeight * 0.85, 720);
        this.win.scrollBy({
          top: step,
          behavior: 'smooth',
        });
      }
    } catch {
      // Ignore environments where window.scrollBy/scrollTo is unimplemented.
    }
  }

  setMediaMode(mode: MediaMode): void {
    this.mediaMode = mode;
    if (mode === 'visible') {
      this.videoGuard.restoreAll();
    } else {
      this.videoGuard.muteAndPause(this.doc);
    }
  }

  isPostLiked(postId: string): boolean {
    return this.likedState.get(postId) ?? false;
  }

  isPostBookmarked(postId: string): boolean {
    return this.bookmarkedState.get(postId) ?? false;
  }

  canExpandPost(postId: string): boolean {
    return this.expandableState.get(postId) ?? false;
  }

  isPostExpanded(postId: string): boolean {
    return this.expandedState.get(postId) ?? false;
  }

  expandPost(postId: string): boolean {
    const card = this.findLiveCard(postId);
    if (!card || !card.classList.contains('thing')) {
      return false;
    }
    const btn = card.querySelector<HTMLElement>('.expando-button');
    if (!btn || btn.classList.contains('expanded')) {
      return false;
    }
    btn.click();
    this.expandedState.set(postId, btn.classList.contains('expanded'));
    this.markCardDirty(card);
    this.scheduleScan();
    this.scheduleFollowUpScans({ card });
    return true;
  }

  collapsePost(postId: string): boolean {
    const card = this.findLiveCard(postId);
    if (!card || !card.classList.contains('thing')) {
      return false;
    }
    const btn = card.querySelector<HTMLElement>('.expando-button');
    if (!btn || !btn.classList.contains('expanded')) {
      return false;
    }
    btn.click();
    this.expandedState.set(postId, btn.classList.contains('expanded'));
    this.markCardDirty(card);
    this.scheduleScan();
    this.scheduleFollowUpScans({ card });
    return true;
  }

  loadComments(_postId: string): void {
    this.commentsDirty = true;
    this.scheduleScan();
    this.scheduleFollowUpScans({ comments: true });
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const card = this.findLiveCard(postId);
    const post = this.postsById.get(postId);

    if (action === 'like') {
      if (!card) {
        return;
      }
      const isOldReddit = card.classList.contains('thing');
      const upvoteBtn = isOldReddit
        ? card.querySelector<HTMLElement>('.arrow.up, .arrow.upmod')
        : this.findShredditUpvoteButton(card);
      if (!upvoteBtn) {
        return;
      }

      const wasLiked = isOldReddit
        ? upvoteBtn.classList.contains('upmod')
        : upvoteBtn.getAttribute('aria-pressed') === 'true';
      const nextLiked = !wasLiked;

      upvoteBtn.click();
      this.likedState.set(postId, nextLiked);

      if (post && post.liked !== nextLiked) {
        const prevLikes = post.metrics.likes;
        const nextLikes =
          prevLikes !== undefined
            ? Math.max(0, prevLikes + (nextLiked ? 1 : -1))
            : nextLiked
              ? 1
              : 0;
        const updated: UnifiedPost = {
          ...post,
          liked: nextLiked,
          metrics: {
            ...post.metrics,
            likes: nextLikes,
          },
        };
        this.postsById.set(postId, updated);
        this.posts = this.posts.map((item) =>
          item.id === postId ? updated : item,
        );
        this.emitPostsIfChanged();
      }
      this.markCardDirty(card);
      this.scheduleScan();
      this.scheduleFollowUpScans({ card });
      return;
    }

    if (action === 'bookmark') {
      if (!card) {
        return;
      }
      const isOldReddit = card.classList.contains('thing');
      const saveBtn = isOldReddit
        ? card.querySelector<HTMLElement>(
            '.link-save-button a, .link-unsave-button a',
          )
        : this.findShredditSaveButton(card);
      if (!saveBtn) {
        return;
      }

      const wasBookmarked = isOldReddit
        ? card.querySelector('.link-unsave-button') !== null
        : saveBtn.getAttribute('aria-pressed') === 'true';
      const nextBookmarked = !wasBookmarked;

      saveBtn.click();
      this.bookmarkedState.set(postId, nextBookmarked);

      if (post && post.bookmarked !== nextBookmarked) {
        const updated: UnifiedPost = { ...post, bookmarked: nextBookmarked };
        this.postsById.set(postId, updated);
        this.posts = this.posts.map((item) =>
          item.id === postId ? updated : item,
        );
        this.emitPostsIfChanged();
      }
      this.markCardDirty(card);
      this.scheduleScan();
      return;
    }

    if (action === 'open' && post?.url) {
      try {
        if (typeof this.win.open === 'function') {
          this.win.open(post.url, '_blank', 'noopener,noreferrer');
          return;
        }
      } catch {
        // Fallback to location.assign when window.open fails.
      }
      try {
        this.win.location.assign(post.url);
      } catch {
        // Ignore navigation errors in synthetic DOM tests.
      }
    }
  }

  notifyUrlChange(): void {
    const ctx = this.readRouteContext();
    this.cachedTabs = ctx.tabs;
    const guardActive =
      this.pendingTabSwitch !== null &&
      Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;
    if (guardActive && ctx.activeTabKey === this.pendingTabSwitch?.fromKey) {
      this.activeTabKey = this.pendingTabSwitch.targetKey;
    } else {
      this.activeTabKey = ctx.activeTabKey;
      if (this.pendingTabSwitch && ctx.activeTabKey === this.pendingTabSwitch.targetKey) {
        this.pendingTabSwitch = null;
      }
    }
    this.notifyTabListeners();
    this.scanNow();
  }

  scanNow(): void {
    this.performScan(true);
  }

  private performScan(forceFull: boolean): void {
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

    let routeKey = '/';
    try {
      routeKey = normalizePath(this.win.location?.pathname ?? '/');
    } catch {
      routeKey = '/';
    }

    const fullReparse =
      forceFull ||
      this.dirtyAll ||
      this.lastRouteKey !== routeKey ||
      this.lastScannedTabKey !== this.activeTabKey ||
      this.pendingTabSwitch !== null;

    const shredditCards = this.queryShredditCards();
    const oldRedditCards =
      shredditCards.length === 0 ? this.queryOldRedditCards() : [];
    const parsedEntries: Array<{
      card: HTMLElement;
      post: UnifiedPost;
      hasThreadComments: boolean;
      fromCache: boolean;
    }> = [];
    const seenIds = new Set<string>();
    this.liveCards.clear();

    if (shredditCards.length > 0) {
      const cardIds = shredditCards.map((c, idx) =>
        this.extractShredditCardId(c, idx),
      );
      const targetPostId = this.resolvePrimaryThreadPostId(cardIds);
      const shouldRefreshComments =
        fullReparse ||
        this.commentsDirty ||
        !this.hasCachedThreadComments ||
        this.cachedThreadCommentsTargetId !== targetPostId;

      if (shouldRefreshComments) {
        this.cachedThreadComments = this.extractShredditComments(
          this.readRouteContext().postId ?? cardIds[0]!,
        );
        this.cachedThreadCommentsTargetId = targetPostId;
        this.hasCachedThreadComments = true;
      }
      const threadComments = this.cachedThreadComments;

      shredditCards.forEach((card, index) => {
        const id = cardIds[index]!;
        const attachComments =
          threadComments.length > 0 && id === targetPostId
            ? threadComments
            : undefined;
        const hasThreadComments = attachComments !== undefined;
        const cached =
          !fullReparse && !this.dirtyCards.has(card)
            ? this.cardCache.get(card)
            : undefined;

        if (
          cached &&
          cached.id === id &&
          cached.tabKey === this.activeTabKey &&
          cached.routeKey === routeKey &&
          cached.hasThreadComments === hasThreadComments &&
          (!attachComments ||
            areCommentsEqual(cached.post.comments, attachComments))
        ) {
          if (seenIds.has(cached.id)) {
            return;
          }
          seenIds.add(cached.id);
          this.liveCards.set(cached.id, card);
          this.likedState.set(cached.id, cached.liked);
          if (cached.bookmarked !== undefined) {
            this.bookmarkedState.set(cached.id, cached.bookmarked);
          }
          this.expandableState.set(cached.id, cached.expandable);
          this.expandedState.set(cached.id, cached.expanded);
          parsedEntries.push({
            card,
            post: cached.post,
            hasThreadComments,
            fromCache: true,
          });
          return;
        }

        const parsed = this.parseShredditCard(card, index, attachComments);
        if (!parsed || seenIds.has(parsed.id)) {
          return;
        }
        seenIds.add(parsed.id);
        this.liveCards.set(parsed.id, card);
        parsedEntries.push({
          card,
          post: parsed,
          hasThreadComments,
          fromCache: false,
        });
      });
    } else if (oldRedditCards.length > 0) {
      const cardIds = oldRedditCards.map((c, idx) =>
        this.extractOldRedditCardId(c, idx),
      );
      const targetPostId = this.resolvePrimaryThreadPostId(cardIds);
      const shouldRefreshComments =
        fullReparse ||
        this.commentsDirty ||
        !this.hasCachedThreadComments ||
        this.cachedThreadCommentsTargetId !== targetPostId;

      if (shouldRefreshComments) {
        this.cachedThreadComments = this.extractOldRedditComments(
          this.readRouteContext().postId ?? cardIds[0]!,
        );
        this.cachedThreadCommentsTargetId = targetPostId;
        this.hasCachedThreadComments = true;
      }
      const threadComments = this.cachedThreadComments;

      oldRedditCards.forEach((card, index) => {
        const id = cardIds[index]!;
        const attachComments =
          threadComments.length > 0 && id === targetPostId
            ? threadComments
            : undefined;
        const hasThreadComments = attachComments !== undefined;
        const cached =
          !fullReparse && !this.dirtyCards.has(card)
            ? this.cardCache.get(card)
            : undefined;

        if (
          cached &&
          cached.id === id &&
          cached.tabKey === this.activeTabKey &&
          cached.routeKey === routeKey &&
          cached.hasThreadComments === hasThreadComments &&
          (!attachComments ||
            areCommentsEqual(cached.post.comments, attachComments))
        ) {
          if (seenIds.has(cached.id)) {
            return;
          }
          seenIds.add(cached.id);
          this.liveCards.set(cached.id, card);
          this.likedState.set(cached.id, cached.liked);
          if (cached.bookmarked !== undefined) {
            this.bookmarkedState.set(cached.id, cached.bookmarked);
          }
          this.expandableState.set(cached.id, cached.expandable);
          this.expandedState.set(cached.id, cached.expanded);
          parsedEntries.push({
            card,
            post: cached.post,
            hasThreadComments,
            fromCache: true,
          });
          return;
        }

        const parsed = this.parseOldRedditCard(card, index, attachComments);
        if (!parsed || seenIds.has(parsed.id)) {
          return;
        }
        seenIds.add(parsed.id);
        this.liveCards.set(parsed.id, card);
        parsedEntries.push({
          card,
          post: parsed,
          hasThreadComments,
          fromCache: false,
        });
      });
    } else {
      this.cachedThreadComments = [];
      this.cachedThreadCommentsTargetId = null;
      this.hasCachedThreadComments = false;
    }

    if (this.pendingTabSwitch) {
      if (parsedEntries.length === 0) {
        this.pendingTabSwitch.sawEmpty = true;
        this.emitPostsIfChanged();
        return;
      }
      const hasFreshPost = parsedEntries.some(
        (entry) => !this.pendingTabSwitch!.previousIds.has(entry.post.id),
      );
      if (
        !hasFreshPost &&
        !this.pendingTabSwitch.sawEmpty &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS
      ) {
        this.emitPostsIfChanged();
        return;
      }
      this.pendingTabSwitch = null;
    }

    const nextPosts: UnifiedPost[] = [];
    const nextMap = new Map<string, UnifiedPost>();
    for (const {
      card,
      post: parsed,
      hasThreadComments,
      fromCache,
    } of parsedEntries) {
      const existing = this.postsById.get(parsed.id);
      const finalPost = fromCache
        ? parsed
        : existing && arePostsEqual(existing, parsed)
          ? existing
          : parsed;
      if (!fromCache) {
        this.cardCache.set(card, {
          id: finalPost.id,
          post: finalPost,
          tabKey: this.activeTabKey,
          routeKey,
          hasThreadComments,
          liked: this.likedState.get(finalPost.id) ?? Boolean(finalPost.liked),
          bookmarked: this.bookmarkedState.get(finalPost.id),
          expandable:
            this.expandableState.get(finalPost.id) ??
            Boolean(finalPost.canExpand),
          expanded:
            this.expandedState.get(finalPost.id) ??
            Boolean(finalPost.isExpanded),
        });
      }
      nextMap.set(finalPost.id, finalPost);
      nextPosts.push(finalPost);
    }

    for (const id of Array.from(this.likedState.keys())) {
      if (!seenIds.has(id)) {
        this.likedState.delete(id);
        this.initialLikedState.delete(id);
        this.initialExactLikes.delete(id);
      }
    }
    for (const id of Array.from(this.bookmarkedState.keys())) {
      if (!seenIds.has(id)) {
        this.bookmarkedState.delete(id);
      }
    }
    for (const id of Array.from(this.expandableState.keys())) {
      if (!seenIds.has(id)) {
        this.expandableState.delete(id);
      }
    }
    for (const id of Array.from(this.expandedState.keys())) {
      if (!seenIds.has(id)) {
        this.expandedState.delete(id);
      }
    }

    this.dirtyAll = false;
    this.commentsDirty = false;
    this.dirtyCards.clear();
    this.lastRouteKey = routeKey;
    this.lastScannedTabKey = this.activeTabKey;
    this.posts = nextPosts;
    this.postsById = nextMap;
    this.emitPostsIfChanged();
  }

  private getOrigin(): string {
    try {
      const origin = this.win.location?.origin;
      if (origin && origin !== 'null' && !origin.startsWith('about:')) {
        return origin;
      }
    } catch {
      // Fallback below.
    }
    return 'https://www.reddit.com';
  }

  private readRouteContext(): RouteContext {
    try {
      return extractRouteContext(this.win.location?.pathname ?? '/');
    } catch {
      return extractRouteContext('/');
    }
  }

  private isThreadPage(): boolean {
    try {
      return /^\/r\/[^/]+\/comments\/[a-z0-9]+/i.test(
        this.win.location?.pathname ?? '',
      );
    } catch {
      return false;
    }
  }

  private resolvePrimaryThreadPostId(cardIds: string[]): string | null {
    if (cardIds.length === 0) {
      return null;
    }
    const routePostId = this.readRouteContext().postId;
    if (routePostId && cardIds.includes(routePostId)) {
      return routePostId;
    }
    return cardIds[0] ?? null;
  }

  private resolveTabPaths(tabKey: string, ctx: RouteContext): string[] {
    if (tabKey === 'home') {
      return ['/'];
    }
    if (tabKey === 'popular') {
      return ['/r/popular'];
    }
    if (tabKey === 'thread') {
      try {
        return [normalizePath(this.win.location?.pathname ?? '/')];
      } catch {
        return ['/'];
      }
    }

    if (ctx.subName && (ctx.kind === 'subreddit' || ctx.kind === 'thread')) {
      const sub = ctx.subName;
      if (tabKey === 'hot') {
        return [`/r/${sub}/hot`, `/r/${sub}`];
      }
      if (tabKey === 'new' || tabKey === 'top' || tabKey === 'rising') {
        return [`/r/${sub}/${tabKey}`];
      }
    }

    if (tabKey === 'hot' || tabKey === 'new' || tabKey === 'top') {
      return [`/${tabKey}`];
    }
    return ['/'];
  }

  private findMatchingTabAnchor(
    targetPaths: string[],
    origin: string,
  ): HTMLAnchorElement | null {
    if (targetPaths.length === 0) {
      return null;
    }
    const anchors = Array.from(this.doc.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const targetPath of targetPaths) {
      const normalizedTarget = normalizePath(targetPath).toLowerCase();
      for (const anchor of anchors) {
        if (
          anchor.closest(
            '#deskcamo-root, shreddit-post, shreddit-comment, .thing.link, .thing.comment',
          ) !== null
        ) {
          continue;
        }
        const href = anchor.getAttribute('href');
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) {
          continue;
        }
        try {
          const parsed = new URL(href, origin);
          if (normalizePath(parsed.pathname).toLowerCase() === normalizedTarget) {
            return anchor;
          }
        } catch {
          // Ignore malformed anchor href.
        }
      }
    }
    return null;
  }

  private resetIncrementalCache(): void {
    this.cardCache = new WeakMap();
    this.dirtyCards.clear();
    this.dirtyAll = true;
    this.commentsDirty = true;
    this.lastRouteKey = null;
    this.lastScannedTabKey = null;
    this.cachedThreadComments = [];
    this.cachedThreadCommentsTargetId = null;
    this.hasCachedThreadComments = false;
  }

  private markCardDirty(card: HTMLElement | null | undefined): void {
    if (card) {
      this.dirtyCards.add(card);
    }
  }

  private markRelevantMutations(records: MutationRecord[]): boolean {
    let relevant = false;

    for (const record of records) {
      const targetEl =
        record.target.nodeType === 1
          ? (record.target as HTMLElement)
          : record.target.parentElement;
      if (targetEl?.closest('#deskcamo-root') !== null && targetEl !== null) {
        continue;
      }

      if (targetEl) {
        const owningCard = targetEl.closest<HTMLElement>(REDDIT_CARD_SELECTOR);
        if (owningCard) {
          this.dirtyCards.add(owningCard);
          relevant = true;
        }
        if (targetEl.closest(REDDIT_COMMENT_SELECTOR) !== null) {
          this.commentsDirty = true;
          relevant = true;
        }
        if (targetEl.closest(REDDIT_TAB_SELECTOR) !== null) {
          relevant = true;
        }
      }

      const inspectNodes = (nodes: NodeList) => {
        for (const node of Array.from(nodes)) {
          if (node.nodeType !== 1) {
            continue;
          }
          const el = node as HTMLElement;
          if (el.id === 'deskcamo-root' || el.closest('#deskcamo-root') !== null) {
            continue;
          }
          if (el.matches(REDDIT_CARD_SELECTOR)) {
            if (el.isConnected) {
              this.dirtyCards.add(el);
            }
            relevant = true;
            continue;
          }
          if (el.matches(REDDIT_COMMENT_SELECTOR)) {
            this.commentsDirty = true;
            relevant = true;
            continue;
          }
          if (el.matches(REDDIT_TAB_SELECTOR)) {
            relevant = true;
            continue;
          }
          if (
            el.matches(REDDIT_FEED_CONTAINER_SELECTOR) ||
            el.querySelector(REDDIT_RELEVANT_NODE_SELECTOR) !== null
          ) {
            if (el.isConnected) {
              for (const card of Array.from(
                el.querySelectorAll<HTMLElement>(REDDIT_CARD_SELECTOR),
              )) {
                this.dirtyCards.add(card);
              }
            }
            if (el.querySelector(REDDIT_COMMENT_SELECTOR) !== null) {
              this.commentsDirty = true;
            }
            relevant = true;
          }
        }
      };

      inspectNodes(record.addedNodes);
      inspectNodes(record.removedNodes);
    }

    return relevant;
  }

  private scheduleScan(): void {
    if (this.paused) {
      return;
    }
    this.scanRunner.schedule();
  }

  private scheduleFollowUpScans(options?: {
    card?: HTMLElement;
    comments?: boolean;
  }): void {
    if (this.paused || !this.onUpdateCb) {
      return;
    }
    for (const delay of [350, 900]) {
      const timer = setTimeout(() => {
        this.followUpTimers.delete(timer);
        if (!this.paused && this.onUpdateCb) {
          if (options?.card) {
            this.markCardDirty(options.card);
          }
          if (options?.comments) {
            this.commentsDirty = true;
          }
          if (!options?.card && !options?.comments) {
            this.dirtyAll = true;
            this.commentsDirty = true;
          }
          this.scheduleScan();
        }
      }, delay);
      this.followUpTimers.add(timer);
    }
  }

  private clearFollowUpScans(): void {
    for (const timer of this.followUpTimers) {
      clearTimeout(timer);
    }
    this.followUpTimers.clear();
  }

  private notifyTabListeners(): void {
    const tabs = [...this.cachedTabs];
    for (const listener of this.tabListeners) {
      listener(tabs, this.activeTabKey);
    }
  }

  private emitPostsIfChanged(): void {
    if (!this.onUpdateCb) {
      return;
    }
    if (
      this.lastEmittedTabKey === this.activeTabKey &&
      this.posts.length === this.lastEmittedPosts.length &&
      this.posts.every((post, idx) => post === this.lastEmittedPosts[idx])
    ) {
      return;
    }
    const snapshot = [...this.posts];
    this.lastEmittedTabKey = this.activeTabKey;
    this.lastEmittedPosts = snapshot;
    this.onUpdateCb(snapshot);
  }

  private queryShredditCards(): HTMLElement[] {
    const raw = Array.from(this.doc.querySelectorAll<HTMLElement>('shreddit-post'));
    const rawSet = new Set(raw);
    return raw.filter((el) => {
      if (el.closest('shreddit-ad-post') !== null) {
        return false;
      }
      const promotedAttr =
        el.getAttribute('promoted') ?? el.getAttribute('is-promoted');
      if (promotedAttr !== null && promotedAttr.toLowerCase() !== 'false') {
        return false;
      }
      if (el.getAttribute('post-type')?.toLowerCase() === 'ad') {
        return false;
      }
      let parent = el.parentElement;
      while (parent) {
        if (rawSet.has(parent)) {
          return false;
        }
        parent = parent.parentElement;
      }
      return true;
    });
  }

  private queryOldRedditCards(): HTMLElement[] {
    const raw = Array.from(this.doc.querySelectorAll<HTMLElement>('.thing.link'));
    return raw.filter((el) => {
      if (
        el.classList.contains('promoted') ||
        el.classList.contains('promotedlink') ||
        el.closest('.organic-listing') !== null
      ) {
        return false;
      }
      const promotedAttr =
        el.getAttribute('data-promoted') ?? el.getAttribute('promoted');
      if (promotedAttr !== null && promotedAttr.toLowerCase() !== 'false') {
        return false;
      }
      return true;
    });
  }

  private extractShredditCardId(card: HTMLElement, index: number): string {
    const attrId = card.getAttribute('id')?.trim();
    if (attrId) {
      return attrId;
    }
    const permalink =
      card.getAttribute('permalink') ??
      card
        .querySelector<HTMLAnchorElement>('a[slot="full-post-link"], a[slot="title"]')
        ?.getAttribute('href') ??
      '';
    const match = permalink.match(/\/comments\/([a-z0-9]+)/i);
    if (match && match[1]) {
      return `t3_${match[1]}`;
    }
    return `reddit-${index + 1}`;
  }

  private extractOldRedditCardId(card: HTMLElement, index: number): string {
    const fullname = card.getAttribute('data-fullname')?.trim();
    if (fullname) {
      return fullname;
    }
    const domId = card.getAttribute('id')?.trim();
    if (domId) {
      return domId;
    }
    return `reddit-${index + 1}`;
  }

  private findLiveCard(postId: string): HTMLElement | null {
    const cached = this.liveCards.get(postId);
    if (cached && cached.isConnected) {
      const isOld = cached.classList.contains('thing');
      const currentId = isOld
        ? this.extractOldRedditCardId(cached, 0)
        : this.extractShredditCardId(cached, 0);
      if (currentId === postId) {
        return cached;
      }
    }

    const shredditCards = this.queryShredditCards();
    for (let i = 0; i < shredditCards.length; i += 1) {
      const card = shredditCards[i]!;
      if (this.extractShredditCardId(card, i) === postId) {
        this.liveCards.set(postId, card);
        return card;
      }
    }

    const oldCards = this.queryOldRedditCards();
    for (let i = 0; i < oldCards.length; i += 1) {
      const card = oldCards[i]!;
      if (this.extractOldRedditCardId(card, i) === postId) {
        this.liveCards.set(postId, card);
        return card;
      }
    }

    return null;
  }

  private findShredditUpvoteButton(card: HTMLElement): HTMLElement | null {
    const shadowBtn =
      card.shadowRoot?.querySelector<HTMLElement>(UPVOTE_BUTTON_SELECTOR) ?? null;
    if (shadowBtn) {
      return shadowBtn;
    }
    const lightCandidates = Array.from(
      card.querySelectorAll<HTMLElement>(UPVOTE_BUTTON_SELECTOR),
    );
    return (
      lightCandidates.find((btn) => btn.closest('shreddit-comment') === null) ??
      null
    );
  }

  private findShredditSaveButton(card: HTMLElement): HTMLElement | null {
    const shadowBtn =
      card.shadowRoot?.querySelector<HTMLElement>(SAVE_BUTTON_SELECTOR) ?? null;
    if (shadowBtn) {
      return shadowBtn;
    }
    const lightCandidates = Array.from(
      card.querySelectorAll<HTMLElement>(SAVE_BUTTON_SELECTOR),
    );
    return (
      lightCandidates.find((btn) => btn.closest('shreddit-comment') === null) ??
      null
    );
  }

  private computeAdjustedLikes(
    id: string,
    isLiked: boolean,
    rawScore: number | undefined,
  ): number | undefined {
    if (!this.initialLikedState.has(id)) {
      this.initialLikedState.set(id, isLiked);
    }
    const initialLiked = this.initialLikedState.get(id) ?? isLiked;
    const likedDelta = (isLiked ? 1 : 0) - (initialLiked ? 1 : 0);
    this.likedState.set(id, isLiked);

    if (rawScore !== undefined && !this.initialExactLikes.has(id)) {
      this.initialExactLikes.set(id, rawScore);
    }
    if (rawScore !== undefined) {
      if (rawScore === this.initialExactLikes.get(id)) {
        return Math.max(0, rawScore + likedDelta);
      }
      return rawScore;
    }
    return undefined;
  }

  private parseShredditCard(
    card: HTMLElement,
    index: number,
    comments?: UnifiedComment[],
  ): UnifiedPost | null {
    const origin = this.getOrigin();
    const id = this.extractShredditCardId(card, index);

    const titleEl = card.querySelector<HTMLElement>(
      'a[slot="title"], h1[slot="title"], [id^="post-title-"]',
    );
    const title =
      normalizeInlineWhitespace(card.getAttribute('post-title')) ||
      normalizeInlineWhitespace(titleEl?.textContent) ||
      undefined;

    const authorLink = Array.from(
      card.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"], a[href*="/u/"]'),
    ).find((a) => a.closest('shreddit-comment') === null);
    const authorName =
      cleanAuthorName(card.getAttribute('author')) ||
      cleanAuthorName(authorLink?.textContent);

    const subLink = Array.from(
      card.querySelectorAll<HTMLAnchorElement>('a[href^="/r/"]'),
    ).find((a) => !a.getAttribute('href')?.includes('/comments/'));
    const subreddit =
      normalizeSubredditName(card.getAttribute('subreddit-prefixed-name')) ||
      normalizeSubredditName(card.getAttribute('subreddit-name')) ||
      normalizeSubredditName(subLink?.textContent ?? subLink?.getAttribute('href'));

    const flairEl = card.querySelector<HTMLElement>(
      'shreddit-post-flair, [slot="post-flair"], .flair',
    );
    const flair = normalizeInlineWhitespace(flairEl?.textContent);

    const tags: string[] = [];
    if (subreddit) {
      tags.push(subreddit);
    }
    if (flair && !tags.includes(flair)) {
      tags.push(flair);
    }

    const linkEl = card.querySelector<HTMLAnchorElement>(
      'a[slot="full-post-link"], a[slot="title"]',
    );
    const url = resolveUrl(
      card.getAttribute('permalink') ?? linkEl?.getAttribute('href'),
      origin,
    );

    const bodyContainer = card.querySelector<HTMLElement>(
      '[slot="text-body"], [id$="-post-rtjson-content"], .md',
    );
    let body = extractRichBodyText(bodyContainer);
    if (!body) {
      const externalLinkBody = extractExternalLinkBody(
        card.getAttribute('content-href'),
        origin,
      );
      body = externalLinkBody ?? title ?? '';
    }

    if (!title && !body) {
      return null;
    }

    const timeEl = Array.from(
      card.querySelectorAll<HTMLElement>('faceplate-timeago time, time'),
    ).find((t) => t.closest('shreddit-comment') === null);
    const publishedAt =
      normalizeInlineWhitespace(card.getAttribute('created-timestamp')) ||
      normalizeInlineWhitespace(timeEl?.getAttribute('datetime')) ||
      normalizeInlineWhitespace(timeEl?.textContent) ||
      '';

    const upvoteBtn = this.findShredditUpvoteButton(card);
    const isLiked =
      upvoteBtn !== null && upvoteBtn.getAttribute('aria-pressed') === 'true';

    const shadowScoreEl =
      card.shadowRoot?.querySelector<HTMLElement>(
        'faceplate-number, [data-testid="score"]',
      ) ?? null;
    const lightScoreEl = card.querySelector<HTMLElement>(
      'faceplate-number, [data-testid="score"]',
    );
    const rawLikes =
      parseMetricCount(card.getAttribute('score')) ??
      parseMetricCount(
        shadowScoreEl?.getAttribute('number') ?? shadowScoreEl?.textContent,
      ) ??
      parseMetricCount(
        lightScoreEl?.getAttribute('number') ?? lightScoreEl?.textContent,
      ) ??
      parseMetricCount(
        upvoteBtn?.textContent || upvoteBtn?.getAttribute('aria-label'),
      );
    const likes = this.computeAdjustedLikes(id, isLiked, rawLikes);

    const commentLink = card.querySelector<HTMLElement>(
      'a[data-testid="comments-page-link-num-comments"], a[slot="comments-button"], [name="comments-action-button"]',
    );
    const replies =
      parseMetricCount(card.getAttribute('comment-count')) ??
      parseMetricCount(
        commentLink?.textContent || commentLink?.getAttribute('aria-label'),
      );

    const saveBtn = this.findShredditSaveButton(card);
    const isBookmarked =
      saveBtn !== null && saveBtn.getAttribute('aria-pressed') === 'true';
    this.bookmarkedState.set(id, isBookmarked);

    const media = this.extractShredditMedia(card, origin);

    this.expandableState.set(id, false);
    this.expandedState.set(id, false);

    return {
      id,
      platform: 'reddit',
      tabKey: this.activeTabKey,
      ...(title ? { title } : {}),
      body,
      author: {
        name: authorName || 'redditor',
        ...(authorName ? { handle: `u/${authorName}` } : {}),
      },
      publishedAt,
      metrics: {
        ...(likes !== undefined ? { likes } : {}),
        ...(replies !== undefined ? { replies } : {}),
      },
      ...(tags.length > 0 ? { tags } : {}),
      ...(media.length > 0 ? { media } : {}),
      ...(comments && comments.length > 0 ? { comments } : {}),
      url,
      liked: isLiked,
      ...(saveBtn !== null ? { bookmarked: isBookmarked } : {}),
      canExpand: false,
      isExpanded: false,
      canNativeAction: true,
    };
  }

  private extractShredditMedia(
    card: HTMLElement,
    origin: string,
  ): NonNullable<UnifiedPost['media']> {
    const media: NonNullable<UnifiedPost['media']> = [];
    const seenUrls = new Set<string>();

    const imgs = Array.from(
      card.querySelectorAll<HTMLImageElement>(SHREDDIT_MEDIA_IMG_SELECTOR),
    );
    for (const img of imgs) {
      if (img.closest('shreddit-comment') !== null) {
        continue;
      }
      const rawSrc =
        img.getAttribute('src') || img.getAttribute('data-src') || img.src || '';
      if (!rawSrc || rawSrc.startsWith('data:')) {
        continue;
      }
      const resolvedSrc = resolveUrl(rawSrc, origin);
      if (
        isSkippableShredditImage(img, resolvedSrc) ||
        seenUrls.has(resolvedSrc)
      ) {
        continue;
      }
      seenUrls.add(resolvedSrc);
      const alt = normalizeInlineWhitespace(img.getAttribute('alt'));
      media.push({
        type: 'image',
        url: resolvedSrc,
        ...(alt ? { alt } : {}),
      });
    }

    const players = Array.from(
      card.querySelectorAll<HTMLElement>('shreddit-player'),
    );
    for (const player of players) {
      if (player.closest('shreddit-comment') !== null) {
        continue;
      }
      const innerVideo = player.querySelector<HTMLVideoElement>('video');
      const innerSource = player.querySelector<HTMLSourceElement>('source[src]');
      const rawUrl =
        player.getAttribute('poster') ||
        innerVideo?.getAttribute('poster') ||
        player.getAttribute('src') ||
        innerVideo?.getAttribute('src') ||
        innerSource?.getAttribute('src') ||
        '';
      if (!rawUrl) {
        continue;
      }
      const resolved = resolveUrl(rawUrl, origin);
      if (seenUrls.has(resolved)) {
        continue;
      }
      seenUrls.add(resolved);
      media.push({
        type: 'video',
        url: resolved,
        alt: 'Video',
      });
    }

    const videos = Array.from(card.querySelectorAll<HTMLVideoElement>('video'));
    for (const video of videos) {
      if (
        video.closest('shreddit-comment') !== null ||
        video.closest('shreddit-player') !== null
      ) {
        continue;
      }
      const sourceEl = video.querySelector<HTMLSourceElement>('source[src]');
      const rawUrl =
        video.getAttribute('poster') ||
        video.getAttribute('src') ||
        sourceEl?.getAttribute('src') ||
        video.currentSrc ||
        '';
      if (!rawUrl) {
        continue;
      }
      const resolved = resolveUrl(rawUrl, origin);
      if (seenUrls.has(resolved)) {
        continue;
      }
      seenUrls.add(resolved);
      media.push({
        type: 'video',
        url: resolved,
        alt: 'Video',
      });
    }

    return media;
  }

  private extractShredditComments(postId: string): UnifiedComment[] {
    const commentEls = Array.from(
      this.doc.querySelectorAll<HTMLElement>('shreddit-comment'),
    );
    const comments: UnifiedComment[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < commentEls.length; i += 1) {
      if (comments.length >= MAX_COMMENTS_PER_POST) {
        break;
      }
      const commentEl = commentEls[i]!;
      const commentId =
        commentEl.getAttribute('thingid')?.trim() ||
        commentEl.getAttribute('id')?.trim() ||
        `comment-${postId}-${i + 1}`;
      if (seenIds.has(commentId)) {
        continue;
      }

      const ownBodyContainer = Array.from(
        commentEl.querySelectorAll<HTMLElement>('[slot="comment"]'),
      ).find((el) => el.closest('shreddit-comment') === commentEl);
      const rawBody = extractRichBodyText(ownBodyContainer, commentEl);
      if (isDeletedOrEmptyBody(rawBody)) {
        continue;
      }

      const depthAttr = Number.parseInt(
        commentEl.getAttribute('depth') ?? '0',
        10,
      );
      const depth = Number.isFinite(depthAttr) && depthAttr > 0 ? depthAttr : 0;

      const ownAuthorLink = Array.from(
        commentEl.querySelectorAll<HTMLAnchorElement>(
          'a[href*="/user/"], a[href*="/u/"]',
        ),
      ).find((a) => a.closest('shreddit-comment') === commentEl);
      const author =
        cleanAuthorName(commentEl.getAttribute('author')) ||
        cleanAuthorName(ownAuthorLink?.textContent) ||
        'redditor';

      const ownScoreEl = Array.from(
        commentEl.querySelectorAll<HTMLElement>(
          'faceplate-number, [slot="score"], [data-testid="score"]',
        ),
      ).find((el) => el.closest('shreddit-comment') === commentEl);
      const likes =
        parseMetricCount(commentEl.getAttribute('score')) ??
        parseMetricCount(
          ownScoreEl?.getAttribute('number') ?? ownScoreEl?.textContent,
        );

      const ownTimeEl = Array.from(
        commentEl.querySelectorAll<HTMLElement>('faceplate-timeago time, time'),
      ).find((t) => t.closest('shreddit-comment') === commentEl);
      const publishedAt =
        normalizeInlineWhitespace(ownTimeEl?.getAttribute('datetime')) ||
        normalizeInlineWhitespace(ownTimeEl?.textContent) ||
        undefined;

      seenIds.add(commentId);
      comments.push({
        id: commentId,
        author,
        body: formatCommentWithDepth(rawBody, depth),
        ...(likes !== undefined ? { likes } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      });
    }

    return comments;
  }

  private parseOldRedditCard(
    card: HTMLElement,
    index: number,
    comments?: UnifiedComment[],
  ): UnifiedPost | null {
    const origin = this.getOrigin();
    const id = this.extractOldRedditCardId(card, index);

    const titleAnchor = card.querySelector<HTMLAnchorElement>('a.title');
    const title = normalizeInlineWhitespace(titleAnchor?.textContent) || undefined;

    const commentsLink = card.querySelector<HTMLAnchorElement>('a.comments');
    const rawUrl =
      card.getAttribute('data-permalink') ??
      commentsLink?.getAttribute('href') ??
      titleAnchor?.getAttribute('href');
    const url = resolveUrl(rawUrl, origin);

    const authorEl = card.querySelector<HTMLElement>('.tagline a.author');
    const authorName =
      cleanAuthorName(card.getAttribute('data-author')) ||
      cleanAuthorName(authorEl?.textContent);

    const subEl = card.querySelector<HTMLElement>('a.subreddit');
    const subreddit =
      normalizeSubredditName(card.getAttribute('data-subreddit-prefixed')) ||
      normalizeSubredditName(card.getAttribute('data-subreddit')) ||
      normalizeSubredditName(subEl?.textContent ?? subEl?.getAttribute('href'));

    const flairEl = card.querySelector<HTMLElement>('.linkflairlabel');
    const flair = normalizeInlineWhitespace(flairEl?.textContent);

    const tags: string[] = [];
    if (subreddit) {
      tags.push(subreddit);
    }
    if (flair && !tags.includes(flair)) {
      tags.push(flair);
    }

    const expandoEl = card.querySelector<HTMLElement>('.expando');
    const expandoHidden =
      expandoEl !== null &&
      (expandoEl.hidden || expandoEl.style.display === 'none');
    const mdBodyEl =
      expandoEl && !expandoHidden
        ? expandoEl.querySelector<HTMLElement>('.usertext-body .md')
        : null;
    let body = extractRichBodyText(mdBodyEl);
    if (!body) {
      const externalLinkBody = extractExternalLinkBody(
        titleAnchor?.getAttribute('href'),
        origin,
      );
      body = externalLinkBody ?? title ?? '';
    }

    if (!title && !body) {
      return null;
    }

    const timeEl = card.querySelector<HTMLElement>('.tagline time');
    const publishedAt =
      normalizeInlineWhitespace(timeEl?.getAttribute('datetime')) ||
      normalizeInlineWhitespace(timeEl?.textContent) ||
      '';

    const isLiked = card.querySelector('.arrow.upmod') !== null;
    const scoreEl = card.querySelector<HTMLElement>(
      isLiked ? '.score.likes, .score.unvoted' : '.score.unvoted, .score.likes',
    );
    const rawLikes =
      parseMetricCount(card.getAttribute('data-score')) ??
      parseMetricCount(scoreEl?.getAttribute('title') ?? scoreEl?.textContent);
    const likes = this.computeAdjustedLikes(id, isLiked, rawLikes);

    const commentsText = normalizeInlineWhitespace(commentsLink?.textContent);
    let replies =
      parseMetricCount(card.getAttribute('data-comments-count')) ??
      parseMetricCount(commentsText);
    if (replies === undefined && /^comments?$/i.test(commentsText)) {
      replies = 0;
    }

    const isBookmarked = card.querySelector('.link-unsave-button') !== null;
    this.bookmarkedState.set(id, isBookmarked);

    const expandoBtn = card.querySelector<HTMLElement>('.expando-button');
    const canExpand = expandoBtn !== null;
    const isExpanded =
      expandoBtn !== null && expandoBtn.classList.contains('expanded');
    this.expandableState.set(id, canExpand);
    this.expandedState.set(id, isExpanded);

    return {
      id,
      platform: 'reddit',
      tabKey: this.activeTabKey,
      ...(title ? { title } : {}),
      body,
      author: {
        name: authorName || 'redditor',
        ...(authorName ? { handle: `u/${authorName}` } : {}),
      },
      publishedAt,
      metrics: {
        ...(likes !== undefined ? { likes } : {}),
        ...(replies !== undefined ? { replies } : {}),
      },
      ...(tags.length > 0 ? { tags } : {}),
      ...(comments && comments.length > 0 ? { comments } : {}),
      url,
      liked: isLiked,
      bookmarked: isBookmarked,
      canExpand,
      isExpanded,
      canNativeAction: true,
    };
  }

  private extractOldRedditComments(postId: string): UnifiedComment[] {
    const commentEls = Array.from(
      this.doc.querySelectorAll<HTMLElement>('.commentarea .thing.comment'),
    );
    const comments: UnifiedComment[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < commentEls.length; i += 1) {
      if (comments.length >= MAX_COMMENTS_PER_POST) {
        break;
      }
      const commentEl = commentEls[i]!;
      const commentId =
        commentEl.getAttribute('data-fullname')?.trim() ||
        commentEl.getAttribute('id')?.trim() ||
        `comment-${postId}-${i + 1}`;
      if (seenIds.has(commentId)) {
        continue;
      }

      const directEntry = Array.from(commentEl.children).find((child) =>
        child.classList.contains('entry'),
      ) as HTMLElement | undefined;
      if (!directEntry) {
        continue;
      }

      const mdEl = directEntry.querySelector<HTMLElement>('.usertext-body .md');
      const rawBody = extractRichBodyText(mdEl);
      if (isDeletedOrEmptyBody(rawBody)) {
        continue;
      }

      let depth = 0;
      let parent = commentEl.parentElement;
      while (parent) {
        if (parent.matches('.thing.comment')) {
          depth += 1;
        }
        parent = parent.parentElement;
      }

      const authorEl = directEntry.querySelector<HTMLElement>('.tagline a.author');
      const author =
        cleanAuthorName(commentEl.getAttribute('data-author')) ||
        cleanAuthorName(authorEl?.textContent) ||
        'redditor';

      const scoreEl = directEntry.querySelector<HTMLElement>(
        '.score.unvoted, .score.likes',
      );
      const likes = parseMetricCount(
        scoreEl?.getAttribute('title') ?? scoreEl?.textContent,
      );

      const timeEl = directEntry.querySelector<HTMLElement>('.tagline time');
      const publishedAt =
        normalizeInlineWhitespace(timeEl?.getAttribute('datetime')) ||
        normalizeInlineWhitespace(timeEl?.textContent) ||
        undefined;

      seenIds.add(commentId);
      comments.push({
        id: commentId,
        author,
        body: formatCommentWithDepth(rawBody, depth),
        ...(likes !== undefined ? { likes } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      });
    }

    return comments;
  }
}
