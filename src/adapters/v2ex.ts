import type {
  MediaMode,
  PlatformAdapter,
  SiteTab,
  UnifiedComment,
  UnifiedPost,
} from '../types';
import {
  arePostsEqual,
  createThrottledRunner,
  isDeskCamoOnlyMutation,
  mountHostStyle,
  parseMetricCount,
  slugifyTabLabel,
  type ThrottledRunner,
  unmountHostStyle,
  VideoMuteGuard,
} from './utils';

const V2EX_HOST_STYLE_ID = 'deskcamo-v2ex-host-style';
const V2EX_HOST_CSS = `
html[data-deskcamo-site="v2ex"][data-deskcamo-active="true"],
html[data-deskcamo-site="v2ex"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="v2ex"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="v2ex"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="v2ex"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const SCAN_THROTTLE_MS = 240;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;
const MAX_COMMENTS_PER_POST = 60;

const ALLOWED_HOSTNAMES = new Set(['www.v2ex.com', 'v2ex.com']);

const CANONICAL_V2EX_TABS: SiteTab[] = [
  { key: 'tech', label: '技术', kind: 'feed' },
  { key: 'creative', label: '创意', kind: 'feed' },
  { key: 'play', label: '好玩', kind: 'feed' },
  { key: 'apple', label: 'Apple', kind: 'feed' },
  { key: 'jobs', label: '酷工作', kind: 'feed' },
  { key: 'deals', label: '交易', kind: 'feed' },
  { key: 'city', label: '城市', kind: 'feed' },
  { key: 'qna', label: '问与答', kind: 'feed' },
  { key: 'hot', label: '最热', kind: 'hot' },
  { key: 'all', label: '全部', kind: 'feed' },
];

const CANONICAL_QUICK_TABS: SiteTab[] = [
  { key: 'hot', label: '最热', kind: 'hot' },
  { key: 'all', label: '全部', kind: 'feed' },
  { key: 'tech', label: '技术', kind: 'feed' },
  { key: 'qna', label: '问与答', kind: 'feed' },
  { key: 'jobs', label: '酷工作', kind: 'feed' },
];

const TOPIC_ROW_SELECTOR = '#Main .box .cell.item, #TopicsNode .cell';
const V2EX_RELEVANT_SELECTOR = '#Main, #TopicsNode, #Tabs, .cell.item';
const TOPIC_LINK_SELECTOR =
  '.item_title a.topic-link, .item_title a[href*="/t/"], a.topic-link';
const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'BLOCKQUOTE',
  'PRE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
]);
const IGNORED_TEXT_SELECTOR = 'style, script, button';
const SKIPPABLE_IMAGE_SRC_RE =
  /(?:\/avatar\/|\/static\/img\/|gravatar\.com\/avatar|emoji)/i;
const SKIPPABLE_IMAGE_META_RE = /(?:^|\b)(?:avatar|emoji|badge|icon)(?:\b|$)/i;

interface RouteInfo {
  kind: 'topic' | 'node' | 'home';
  topicId?: string;
  nodeName?: string;
  tabParam?: string;
  isRecent?: boolean;
}

function normalizeInlineWhitespace(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function stripZeroWidth(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function resolveV2exUrl(
  rawHref: string | null | undefined,
  origin: string,
  stripReplyHash = false,
): string {
  const trimmed = rawHref?.trim();
  if (!trimmed) {
    return origin;
  }
  try {
    const parsed = new URL(trimmed, origin);
    if (stripReplyHash && /^#reply\d+/i.test(parsed.hash)) {
      parsed.hash = '';
    }
    return parsed.href;
  } catch {
    return origin;
  }
}

function extractFormattedText(root: Node | null | undefined): string {
  if (!root) {
    return '';
  }

  const lines: string[] = [];
  let currentLine = '';

  const flushLine = (preserveLeading = false) => {
    const cleaned = stripZeroWidth(currentLine);
    const trimmed = preserveLeading ? cleaned.trimEnd() : cleaned.trim();
    if (trimmed.trim().length > 0) {
      lines.push(trimmed);
    }
    currentLine = '';
  };

  const walk = (node: Node, inPre: boolean): void => {
    if (node.nodeType === 3) {
      const text = node.textContent ?? '';
      if (inPre) {
        const preLines = text.split('\n');
        preLines.forEach((part, idx) => {
          currentLine += part;
          if (idx < preLines.length - 1) {
            flushLine(true);
          }
        });
      } else {
        currentLine += text.replace(/\s+/g, ' ');
      }
      return;
    }

    if (node.nodeType !== 1) {
      return;
    }

    const el = node as HTMLElement;
    if (el.matches(IGNORED_TEXT_SELECTOR)) {
      return;
    }

    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      flushLine(inPre);
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) {
      flushLine(inPre);
    }

    const childInPre = inPre || tag === 'PRE';
    for (const child of Array.from(el.childNodes)) {
      walk(child, childInPre);
    }

    if (isBlock) {
      flushLine(childInPre);
    }
  };

  walk(root, false);
  flushLine(false);
  return lines.join('\n');
}

function extractFirstNonEmptyMemberName(
  container: ParentNode,
  preferStrong: boolean,
): string {
  if (preferStrong) {
    const strongLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('strong a[href^="/member/"]'),
    );
    for (const link of strongLinks) {
      const text = normalizeInlineWhitespace(link.textContent);
      if (text) {
        return text;
      }
    }
  }

  const memberLinks = Array.from(
    container.querySelectorAll<HTMLAnchorElement>('a[href^="/member/"]'),
  );
  for (const link of memberLinks) {
    const text = normalizeInlineWhitespace(link.textContent);
    if (text) {
      return text;
    }
  }

  return '';
}

function isSkippableContentImage(img: HTMLImageElement, src: string): boolean {
  if (!src || src.startsWith('data:')) {
    return true;
  }
  if (SKIPPABLE_IMAGE_SRC_RE.test(src)) {
    return true;
  }
  if (img.closest('a[href^="/member/"]') !== null) {
    return true;
  }
  const cls = img.className ?? '';
  const alt = img.getAttribute('alt') ?? '';
  if (SKIPPABLE_IMAGE_META_RE.test(cls) || SKIPPABLE_IMAGE_META_RE.test(alt)) {
    return true;
  }
  const widthAttr = img.getAttribute('width');
  const heightAttr = img.getAttribute('height');
  const w = widthAttr ? Number.parseInt(widthAttr, 10) : Number.NaN;
  const h = heightAttr ? Number.parseInt(heightAttr, 10) : Number.NaN;
  if (
    (Number.isFinite(w) && w > 0 && w <= 24) ||
    (Number.isFinite(h) && h > 0 && h <= 24)
  ) {
    return true;
  }
  return false;
}

function extractSubtleText(subtleEl: HTMLElement): string {
  const innerContent = subtleEl.querySelector<HTMLElement>(
    '.topic_content .markdown_body, .topic_content, .markdown_body',
  );
  if (innerContent) {
    return extractFormattedText(innerContent);
  }

  const clone = subtleEl.cloneNode(true) as HTMLElement;
  for (const fade of Array.from(clone.querySelectorAll('.fade, .sep5'))) {
    fade.remove();
  }
  const withoutFade = extractFormattedText(clone);
  return withoutFade || extractFormattedText(subtleEl);
}

function parseExactDigits(raw: string | undefined): number | undefined {
  if (!raw) {
    return undefined;
  }
  const cleaned = raw.replace(/,/g, '').trim();
  if (!/^\d+$/.test(cleaned)) {
    return undefined;
  }
  const value = Number.parseInt(cleaned, 10);
  return Number.isFinite(value) ? value : undefined;
}

function isVoteActive(el: HTMLElement): boolean {
  return (
    el.classList.contains('is-active') ||
    el.classList.contains('voted') ||
    el.classList.contains('active') ||
    el.getAttribute('aria-pressed') === 'true'
  );
}

export class V2exAdapter implements PlatformAdapter {
  readonly id = 'v2ex';
  readonly displayName = 'v2ex.com';
  readonly mode = 'dom-observer-overlay' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;

  private posts: UnifiedPost[] = [];
  private postsById = new Map<string, UnifiedPost>();
  private liveCards = new Map<string, HTMLElement>();
  private likedState = new Map<string, boolean>();
  private initialLikedState = new Map<string, boolean>();
  private initialExactLikes = new Map<string, number>();
  private bookmarkedState = new Map<string, boolean>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...CANONICAL_V2EX_TABS];
  private activeTabKey = 'tech';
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
    this.scanRunner = createThrottledRunner(() => this.scanNow(), SCAN_THROTTLE_MS);
    this.getTabs();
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
    const route = this.readRouteInfo();
    const nextEls = new Map<string, HTMLElement>();
    let tabs: SiteTab[];
    let detectedActive: string;

    if (route.kind === 'topic') {
      const topicId = route.topicId ?? 'topic';
      const nodeLabel = this.readTopicHeaderNodeLabel();
      const topicTab: SiteTab = {
        key: `topic:${topicId}`,
        label: nodeLabel ? `${nodeLabel} · #${topicId}` : `Topic #${topicId}`,
        kind: 'list',
      };
      tabs = [topicTab, ...CANONICAL_QUICK_TABS];
      detectedActive = topicTab.key;
    } else if (route.kind === 'node') {
      const nodeName = route.nodeName ?? 'node';
      const nodeTitle = this.readNodeHeaderTitle(nodeName);
      const nodeTab: SiteTab = {
        key: `node:${nodeName}`,
        label: nodeTitle || nodeName,
        kind: 'list',
      };
      tabs = [nodeTab, ...CANONICAL_QUICK_TABS];
      detectedActive = nodeTab.key;
    } else {
      const origin = this.getOrigin();
      const tabAnchors = Array.from(
        this.doc.querySelectorAll<HTMLElement>('#Tabs a.tab, #Tabs a.tab_current'),
      );
      const discovered: SiteTab[] = [];
      const seenKeys = new Set<string>();
      let activeFromDom: string | null = null;

      tabAnchors.forEach((el, idx) => {
        const label = normalizeInlineWhitespace(el.textContent);
        const key = this.resolveTabKey(el, label, idx, origin);
        if (seenKeys.has(key)) {
          return;
        }
        seenKeys.add(key);
        discovered.push({
          key,
          label: label || key,
          kind: key === 'hot' ? 'hot' : 'feed',
        });
        nextEls.set(key, el);
        if (el.classList.contains('tab_current')) {
          activeFromDom = key;
        }
      });

      if (discovered.length > 0) {
        tabs = discovered;
        const fallbackKey = seenKeys.has('tech') ? 'tech' : discovered[0]!.key;
        detectedActive =
          activeFromDom ??
          route.tabParam ??
          (route.isRecent ? 'recent' : fallbackKey);
      } else {
        tabs = [...CANONICAL_V2EX_TABS];
        detectedActive = route.tabParam ?? (route.isRecent ? 'recent' : 'tech');
      }
    }

    this.cachedTabs = tabs;
    this.tabElements = nextEls;

    const guardActive =
      this.pendingTabSwitch !== null &&
      Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;

    if (guardActive && this.pendingTabSwitch) {
      if (detectedActive === this.pendingTabSwitch.fromKey) {
        this.activeTabKey = this.pendingTabSwitch.targetKey;
      } else {
        this.activeTabKey = detectedActive;
        if (detectedActive === this.pendingTabSwitch.targetKey) {
          this.pendingTabSwitch = null;
        }
      }
    } else {
      this.activeTabKey = detectedActive;
      this.pendingTabSwitch = null;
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
      const previousIds = new Set<string>(this.posts.map((post) => post.id));
      for (const [idx, row] of this.queryTopicRows().entries()) {
        const rowId = this.extractListRowId(row, idx);
        if (rowId) {
          previousIds.add(rowId);
        }
      }
      this.pendingTabSwitch = {
        targetKey: tabKey,
        fromKey: prevKey,
        previousIds,
        startedAt: Date.now(),
        sawEmpty: false,
      };
    }

    this.activeTabKey = tabKey;
    this.posts = [];
    this.postsById = new Map();
    this.liveCards.clear();

    if (targetEl && targetEl.isConnected) {
      targetEl.click();
    } else {
      const targetUrl = this.buildTabTargetUrl(tabKey);
      try {
        this.win.location.assign(targetUrl);
      } catch {
        // Ignore navigation errors in synthetic DOM tests.
      }
    }

    try {
      this.win.scrollTo({ top: 0 });
    } catch {
      // Ignore environments where window.scrollTo is not implemented.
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
    } else {
      this.scheduleScan();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, V2EX_HOST_STYLE_ID, V2EX_HOST_CSS);

    this.scanNow();

    if (typeof MutationObserver !== 'undefined') {
      const root = this.doc.body ?? this.doc.documentElement;
      if (root) {
        this.observer = new MutationObserver((records) => {
          if (this.paused || isDeskCamoOnlyMutation(records)) {
            return;
          }
          if (!this.hasRelevantMutation(records)) {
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
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.videoGuard.restoreAll();
      this.liveCards.clear();
      this.initialLikedState.clear();
      this.initialExactLikes.clear();
      this.onUpdateCb = null;
      this.lastEmittedTabKey = null;
      this.lastEmittedPosts = [];
      this.paused = false;
      unmountHostStyle(this.doc, V2EX_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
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
          behavior: 'instant' as ScrollBehavior,
        });
      } else {
        const step = Math.max(viewportHeight * 0.85, 720);
        this.win.scrollBy({
          top: step,
          behavior: 'instant' as ScrollBehavior,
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

  loadComments(_postId: string): void {
    this.scheduleScan();
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const liveEl = this.findLiveCard(postId);
    const post = this.postsById.get(postId);

    if (action === 'like') {
      const voteBtn = this.findTopicUpvoteButton(liveEl);
      if (!voteBtn) {
        return;
      }
      const wasLiked =
        this.likedState.get(postId) ?? isVoteActive(voteBtn);
      const nextLiked = !wasLiked;
      voteBtn.click();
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
      this.scheduleScan();
      return;
    }

    if (action === 'bookmark') {
      const bookmarkLink = this.findTopicBookmarkButton(liveEl);
      if (!bookmarkLink) {
        return;
      }
      const href = bookmarkLink.getAttribute('href') ?? '';
      const wasBookmarked =
        href.includes('/unfavorite/topic/') ||
        (this.bookmarkedState.get(postId) ?? false);
      const nextBookmarked = !wasBookmarked;
      bookmarkLink.click();
      this.bookmarkedState.set(postId, nextBookmarked);

      if (post && post.bookmarked !== nextBookmarked) {
        const updated: UnifiedPost = {
          ...post,
          bookmarked: nextBookmarked,
        };
        this.postsById.set(postId, updated);
        this.posts = this.posts.map((item) =>
          item.id === postId ? updated : item,
        );
        this.emitPostsIfChanged();
      }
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
    const prevTabsJson = JSON.stringify(this.cachedTabs);
    const prevActive = this.activeTabKey;
    this.getTabs();
    if (
      JSON.stringify(this.cachedTabs) !== prevTabsJson ||
      this.activeTabKey !== prevActive
    ) {
      this.notifyTabListeners();
    }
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

    const route = this.readRouteInfo();
    const parsedEntries: Array<{ el: HTMLElement; post: UnifiedPost }> = [];
    const seenIds = new Set<string>();
    this.liveCards.clear();

    if (route.kind === 'topic') {
      const detail = this.parseTopicDetail(route);
      if (detail) {
        seenIds.add(detail.post.id);
        this.liveCards.set(detail.post.id, detail.el);
        parsedEntries.push(detail);
      }
    } else {
      const rows = this.queryTopicRows();
      rows.forEach((row, index) => {
        const parsed = this.parseTopicRow(row, index, route);
        if (!parsed || seenIds.has(parsed.id)) {
          return;
        }
        seenIds.add(parsed.id);
        this.liveCards.set(parsed.id, row);
        parsedEntries.push({ el: row, post: parsed });
      });
    }

    if (this.pendingTabSwitch && this.pendingTabSwitch.previousIds.size > 0) {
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
    for (const { post: parsed } of parsedEntries) {
      const existing = this.postsById.get(parsed.id);
      const finalPost =
        existing && arePostsEqual(existing, parsed) ? existing : parsed;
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

    this.posts = nextPosts;
    this.postsById = nextMap;
    this.emitPostsIfChanged();
  }

  private hasRelevantMutation(records: MutationRecord[]): boolean {
    for (const record of records) {
      const targetEl =
        record.target.nodeType === 1
          ? (record.target as HTMLElement)
          : record.target.parentElement;
      if (targetEl && targetEl.closest('#deskcamo-root') !== null) {
        continue;
      }
      if (targetEl && targetEl.closest(V2EX_RELEVANT_SELECTOR) !== null) {
        return true;
      }

      const checkNodes = (nodes: NodeList): boolean => {
        for (const node of Array.from(nodes)) {
          if (node.nodeType !== 1) {
            continue;
          }
          const el = node as HTMLElement;
          if (el.id === 'deskcamo-root' || el.closest('#deskcamo-root') !== null) {
            continue;
          }
          if (
            el.matches(V2EX_RELEVANT_SELECTOR) ||
            el.querySelector(V2EX_RELEVANT_SELECTOR) !== null
          ) {
            return true;
          }
        }
        return false;
      };

      if (checkNodes(record.addedNodes) || checkNodes(record.removedNodes)) {
        return true;
      }
    }
    return false;
  }

  private scheduleScan(): void {
    if (this.paused) {
      return;
    }
    this.scanRunner.schedule();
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

  private getOrigin(): string {
    try {
      const origin = this.win.location?.origin;
      if (origin && origin !== 'null' && !origin.startsWith('about:')) {
        return origin;
      }
    } catch {
      // Fallback below.
    }
    return 'https://www.v2ex.com';
  }

  private readRouteInfo(): RouteInfo {
    let pathname = '/';
    let search = '';
    try {
      pathname = this.win.location?.pathname || '/';
      search = this.win.location?.search || '';
    } catch {
      // Ignore location read errors.
    }

    const topicMatch = pathname.match(/^\/t\/(\d+)/);
    if (topicMatch && topicMatch[1]) {
      return {
        kind: 'topic',
        topicId: topicMatch[1],
      };
    }

    const hasTopicDom =
      this.doc.querySelector('#Main .box .header h1') !== null &&
      this.doc.querySelector('.topic_content') !== null;
    if (hasTopicDom) {
      const domTopicId = this.extractTopicIdFromDom();
      return {
        kind: 'topic',
        topicId: domTopicId ?? 'topic',
      };
    }

    const nodeMatch = pathname.match(/^\/go\/([^/?#]+)/);
    if (nodeMatch && nodeMatch[1]) {
      let nodeName = nodeMatch[1];
      try {
        nodeName = decodeURIComponent(nodeMatch[1]);
      } catch {
        // Keep raw segment if decoding fails.
      }
      return {
        kind: 'node',
        nodeName,
      };
    }

    let tabParam: string | undefined;
    try {
      const params = new URLSearchParams(search);
      const rawTab = params.get('tab')?.trim();
      if (rawTab) {
        tabParam = rawTab;
      }
    } catch {
      // Ignore invalid search params.
    }

    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    return {
      kind: 'home',
      ...(tabParam ? { tabParam } : {}),
      isRecent: cleanPath === '/recent',
    };
  }

  private extractTopicIdFromDom(): string | undefined {
    const canonicalHref =
      this.doc
        .querySelector<HTMLLinkElement>('link[rel="canonical"]')
        ?.getAttribute('href') ?? '';
    const canonicalMatch = canonicalHref.match(/\/t\/(\d+)/);
    if (canonicalMatch?.[1]) {
      return canonicalMatch[1];
    }

    const buttonLink =
      this.doc
        .querySelector<HTMLAnchorElement>('.topic_buttons a[href*="/topic/"]')
        ?.getAttribute('href') ?? '';
    const buttonMatch = buttonLink.match(/\/topic\/(\d+)/);
    if (buttonMatch?.[1]) {
      return buttonMatch[1];
    }

    return undefined;
  }

  private resolveTabKey(
    el: HTMLElement,
    label: string,
    index: number,
    origin: string,
  ): string {
    const href = el.getAttribute('href') ?? '';
    if (href) {
      try {
        const parsed = new URL(href, origin);
        const tabParam = parsed.searchParams.get('tab')?.trim();
        if (tabParam) {
          return tabParam;
        }
        const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
        if (cleanPath === '/recent') {
          return 'recent';
        }
      } catch {
        // Fall through to label slugification.
      }
    }
    if (label === '全部') {
      return 'all';
    }
    return slugifyTabLabel(label, index + 1);
  }

  private buildTabTargetUrl(tabKey: string): string {
    const origin = this.getOrigin();
    if (tabKey === 'recent') {
      return `${origin}/recent`;
    }
    if (tabKey.startsWith('node:')) {
      return `${origin}/go/${encodeURIComponent(tabKey.slice(5))}`;
    }
    if (tabKey.startsWith('topic:')) {
      return `${origin}/t/${encodeURIComponent(tabKey.slice(6))}`;
    }
    return `${origin}/?tab=${encodeURIComponent(tabKey)}`;
  }

  private readNodeHeaderTitle(fallbackNodeName?: string): string {
    const selectors = [
      '.node-header .node-title',
      '#Main .box .header .chevron + span:not(.topic-count):not(.fr)',
      '#Main .box .header a[href^="/go/"]',
    ];
    for (const selector of selectors) {
      const el = this.doc.querySelector<HTMLElement>(selector);
      const text = normalizeInlineWhitespace(el?.textContent);
      if (text) {
        return text;
      }
    }

    const chevron = this.doc.querySelector('#Main .box .header .chevron');
    if (chevron?.nextSibling && chevron.nextSibling.nodeType === 3) {
      const text = normalizeInlineWhitespace(chevron.nextSibling.textContent);
      if (text) {
        return text;
      }
    }

    return fallbackNodeName ?? '';
  }

  private readTopicHeaderNodeLabel(): string {
    const header = this.doc.querySelector('#Main .box .header');
    if (!header) {
      return '';
    }
    const goLinks = Array.from(
      header.querySelectorAll<HTMLAnchorElement>('a[href^="/go/"]'),
    );
    for (const link of goLinks) {
      const text = normalizeInlineWhitespace(link.textContent);
      if (text) {
        return text;
      }
    }
    return '';
  }

  private queryTopicRows(): HTMLElement[] {
    const raw = Array.from(
      this.doc.querySelectorAll<HTMLElement>(TOPIC_ROW_SELECTOR),
    );
    const candidateSet = new Set(raw);
    return raw.filter((row) => {
      let parent = row.parentElement;
      while (parent) {
        if (candidateSet.has(parent)) {
          return false;
        }
        parent = parent.parentElement;
      }
      return row.querySelector(TOPIC_LINK_SELECTOR) !== null;
    });
  }

  private extractListRowId(row: HTMLElement, index: number): string {
    const link = row.querySelector<HTMLAnchorElement>(TOPIC_LINK_SELECTOR);
    const href = link?.getAttribute('href') ?? '';
    const match = href.match(/\/t\/(\d+)/);
    return match?.[1] ? `v2ex-t-${match[1]}` : `v2ex-${index + 1}`;
  }

  private findLiveCard(postId: string): HTMLElement | null {
    const cached = this.liveCards.get(postId);
    if (cached && cached.isConnected) {
      return cached;
    }

    const route = this.readRouteInfo();
    if (route.kind === 'topic') {
      const expectedId = `v2ex-t-${route.topicId ?? 'topic'}`;
      if (expectedId === postId) {
        const h1 = this.doc.querySelector('#Main .box .header h1');
        const box =
          h1?.closest<HTMLElement>('.box') ??
          this.doc.querySelector<HTMLElement>('#Main .box');
        if (box) {
          this.liveCards.set(postId, box);
          return box;
        }
      }
      return null;
    }

    const rows = this.queryTopicRows();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (row && this.extractListRowId(row, i) === postId) {
        this.liveCards.set(postId, row);
        return row;
      }
    }
    return null;
  }

  private findTopicUpvoteButton(box: HTMLElement | null): HTMLElement | null {
    const scope = box ?? this.doc;
    const votes = Array.from(
      scope.querySelectorAll<HTMLElement>('.votes a.vote'),
    );
    for (const btn of votes) {
      const onclick = btn.getAttribute('onclick') ?? '';
      if (
        onclick.includes('downVote') ||
        btn.querySelector('.fa-chevron-down') !== null
      ) {
        continue;
      }
      return btn;
    }
    return null;
  }

  private findTopicBookmarkButton(box: HTMLElement | null): HTMLElement | null {
    const scope = box ?? this.doc;
    return scope.querySelector<HTMLElement>(
      '.topic_buttons a[href*="/unfavorite/topic/"], .topic_buttons a[href*="/favorite/topic/"]',
    );
  }

  private parseTopicRow(
    row: HTMLElement,
    index: number,
    route: RouteInfo,
  ): UnifiedPost | null {
    const origin = this.getOrigin();
    const topicLink = row.querySelector<HTMLAnchorElement>(TOPIC_LINK_SELECTOR);
    if (!topicLink) {
      return null;
    }

    const title = normalizeInlineWhitespace(topicLink.textContent);
    if (!title) {
      return null;
    }

    const rawHref = topicLink.getAttribute('href');
    const url = resolveV2exUrl(rawHref, origin, true);
    const id = this.extractListRowId(row, index);

    const rowNodeLabel = normalizeInlineWhitespace(
      row.querySelector('a.node')?.textContent,
    );
    const nodeLabel =
      rowNodeLabel ||
      (route.kind === 'node'
        ? this.readNodeHeaderTitle(route.nodeName)
        : '');

    const infoEl = row.querySelector<HTMLElement>('.topic_info') ?? row;
    const authorName =
      extractFirstNonEmptyMemberName(infoEl, true) ||
      extractFirstNonEmptyMemberName(row, true) ||
      'v2ex';

    const replies =
      parseMetricCount(
        row.querySelector('a.count_livid, a.count_orange')?.textContent,
      ) ?? 0;

    const publishedAt = this.extractRowPublishedAt(infoEl);

    return {
      id,
      platform: 'v2ex',
      tabKey: this.activeTabKey,
      title,
      body: title,
      author: { name: authorName },
      publishedAt,
      metrics: {
        replies,
      },
      ...(nodeLabel ? { tags: [nodeLabel] } : {}),
      url,
      canNativeAction: false,
    };
  }

  private extractRowPublishedAt(infoEl: HTMLElement): string {
    const spanWithTitle = infoEl.querySelector<HTMLElement>('span[title]');
    if (spanWithTitle) {
      const visible = normalizeInlineWhitespace(spanWithTitle.textContent);
      const titleAttr = normalizeInlineWhitespace(
        spanWithTitle.getAttribute('title'),
      );
      if (visible || titleAttr) {
        return visible || titleAttr;
      }
    }

    const rawInfo = normalizeInlineWhitespace(infoEl.textContent);
    if (!rawInfo) {
      return '';
    }
    const segments = rawInfo
      .split(/[•·]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const segment of segments) {
      if (segment.includes('最后回复来自')) {
        continue;
      }
      if (
        /(?:刚刚|秒前|分钟前|小时.*前|天前|\d{4}-\d{2}-\d{2}|ago|just now)/i.test(
          segment,
        )
      ) {
        return segment;
      }
    }

    return '';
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
    return isLiked ? 1 : undefined;
  }

  private parseTopicDetail(
    route: RouteInfo,
  ): { el: HTMLElement; post: UnifiedPost } | null {
    const origin = this.getOrigin();
    const h1 = this.doc.querySelector<HTMLElement>('#Main .box .header h1');
    const topicBox =
      h1?.closest<HTMLElement>('.box') ??
      this.doc.querySelector<HTMLElement>('#Main .box');
    if (!topicBox) {
      return null;
    }

    const topicId = route.topicId ?? 'topic';
    const id = `v2ex-t-${topicId}`;
    const title = normalizeInlineWhitespace(h1?.textContent);
    const url = resolveV2exUrl(`/t/${topicId}`, origin, true);

    const headerEl = topicBox.querySelector<HTMLElement>('.header');
    const headerGrayEl = headerEl?.querySelector<HTMLElement>('.gray') ?? null;

    const authorName =
      (headerGrayEl ? extractFirstNonEmptyMemberName(headerGrayEl, false) : '') ||
      (headerEl ? extractFirstNonEmptyMemberName(headerEl, false) : '') ||
      'v2ex';

    const nodeLabel = this.readTopicHeaderNodeLabel();

    const headerTimeEl = headerGrayEl?.querySelector<HTMLElement>('span[title]');
    const publishedAt =
      normalizeInlineWhitespace(headerTimeEl?.getAttribute('title')) ||
      normalizeInlineWhitespace(headerTimeEl?.textContent) ||
      '';

    const grayText = normalizeInlineWhitespace(headerGrayEl?.textContent);
    const viewsMatch = grayText.match(/(\d[\d,]*)\s*次点击/);
    const views = parseExactDigits(viewsMatch?.[1]);

    const upvoteBtn = this.findTopicUpvoteButton(topicBox);
    const voteLikes = parseMetricCount(upvoteBtn?.textContent);
    const buttonsText = normalizeInlineWhitespace(
      topicBox.querySelector('.topic_buttons')?.textContent,
    );
    const thanksMatch = buttonsText.match(/(\d[\d,]*)\s*人感谢/);
    const thanksLikes = parseExactDigits(thanksMatch?.[1]);
    const rawLikes = voteLikes ?? thanksLikes;

    const domLiked = upvoteBtn !== null && isVoteActive(upvoteBtn);
    const isLiked = domLiked || (this.likedState.get(id) ?? false);
    const likes = this.computeAdjustedLikes(id, isLiked, rawLikes);

    const bookmarkLink = this.findTopicBookmarkButton(topicBox);
    const isBookmarked =
      bookmarkLink !== null &&
      (bookmarkLink.getAttribute('href') ?? '').includes('/unfavorite/topic/');
    this.bookmarkedState.set(id, isBookmarked);

    const mainContentEl = Array.from(
      topicBox.querySelectorAll<HTMLElement>(
        '.topic_content .markdown_body, .topic_content',
      ),
    ).find((el) => el.closest('.subtle') === null);

    let body = extractFormattedText(mainContentEl);

    const subtleEls = Array.from(
      topicBox.querySelectorAll<HTMLElement>('.subtle'),
    );
    const subtleParts: string[] = [];
    subtleEls.forEach((subtleEl, idx) => {
      const subtleText = extractSubtleText(subtleEl);
      if (subtleText) {
        subtleParts.push(`[附言 ${idx + 1}] ${subtleText}`);
      }
    });

    if (subtleParts.length > 0) {
      body = body
        ? `${body}\n\n${subtleParts.join('\n\n')}`
        : subtleParts.join('\n\n');
    }

    if (!body) {
      body = title;
    }

    if (!title && !body) {
      return null;
    }

    const media = this.extractTopicMedia(topicBox, origin);
    const comments = this.extractTopicComments(id);

    let replies: number | undefined;
    const cellGrays = Array.from(
      this.doc.querySelectorAll<HTMLElement>('#Main .box .cell .gray'),
    );
    for (const grayEl of cellGrays) {
      const text = normalizeInlineWhitespace(grayEl.textContent);
      const replyMatch = text.match(/(\d[\d,]*)\s*条回复/);
      if (replyMatch?.[1]) {
        replies = parseExactDigits(replyMatch[1]);
        break;
      }
    }
    if (replies === undefined) {
      replies = comments.length;
    }

    return {
      el: topicBox,
      post: {
        id,
        platform: 'v2ex',
        tabKey: this.activeTabKey,
        ...(title ? { title } : {}),
        body,
        author: { name: authorName },
        publishedAt,
        metrics: {
          ...(likes !== undefined ? { likes } : {}),
          ...(replies !== undefined ? { replies } : {}),
          ...(views !== undefined ? { views } : {}),
        },
        ...(nodeLabel ? { tags: [nodeLabel] } : {}),
        ...(media.length > 0 ? { media } : {}),
        ...(comments.length > 0 ? { comments } : {}),
        url,
        liked: isLiked,
        bookmarked: isBookmarked,
        canNativeAction: true,
      },
    };
  }

  private extractTopicMedia(
    topicBox: HTMLElement,
    origin: string,
  ): Array<{ type: 'image' | 'video'; url: string; alt?: string }> {
    const media: Array<{ type: 'image' | 'video'; url: string; alt?: string }> =
      [];
    const seenUrls = new Set<string>();

    const imgs = Array.from(
      topicBox.querySelectorAll<HTMLImageElement>(
        '.topic_content img, .subtle img',
      ),
    );
    for (const img of imgs) {
      const rawSrc =
        img.getAttribute('src') ||
        img.getAttribute('data-original') ||
        img.src ||
        '';
      const resolved = resolveV2exUrl(rawSrc, origin);
      if (
        !rawSrc ||
        rawSrc.startsWith('data:') ||
        isSkippableContentImage(img, resolved) ||
        seenUrls.has(resolved)
      ) {
        continue;
      }
      seenUrls.add(resolved);
      const alt = normalizeInlineWhitespace(img.getAttribute('alt'));
      media.push({
        type: 'image',
        url: resolved,
        ...(alt ? { alt } : {}),
      });
    }

    return media;
  }

  private extractTopicComments(postId: string): UnifiedComment[] {
    const replyEls = Array.from(
      this.doc.querySelectorAll<HTMLElement>('#Main .box div[id^="r_"].cell'),
    );
    const comments: UnifiedComment[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < replyEls.length; i += 1) {
      if (comments.length >= MAX_COMMENTS_PER_POST) {
        break;
      }
      const replyEl = replyEls[i]!;
      const commentId =
        replyEl.getAttribute('id')?.trim() || `comment-${postId}-${i + 1}`;
      if (seenIds.has(commentId)) {
        continue;
      }

      const contentEl = replyEl.querySelector<HTMLElement>('.reply_content');
      const body = extractFormattedText(contentEl);
      if (!body) {
        continue;
      }

      const author =
        this.extractReplyAuthor(replyEl) || 'v2ex';

      const floorRaw = normalizeInlineWhitespace(
        replyEl.querySelector('span.no')?.textContent,
      ).replace(/^#/, '');
      const agoEl = replyEl.querySelector<HTMLElement>('span.ago');
      const ago =
        normalizeInlineWhitespace(agoEl?.textContent) ||
        normalizeInlineWhitespace(agoEl?.getAttribute('title')) ||
        '';

      let publishedAt: string | undefined;
      if (floorRaw && ago) {
        publishedAt = `#${floorRaw} · ${ago}`;
      } else if (floorRaw) {
        publishedAt = `#${floorRaw}`;
      } else if (ago) {
        publishedAt = ago;
      }

      const likes = this.extractReplyThanksCount(replyEl);

      seenIds.add(commentId);
      comments.push({
        id: commentId,
        author,
        body,
        ...(publishedAt ? { publishedAt } : {}),
        ...(likes !== undefined ? { likes } : {}),
      });
    }

    return comments;
  }

  private extractReplyAuthor(replyEl: HTMLElement): string {
    const darkLinks = Array.from(
      replyEl.querySelectorAll<HTMLAnchorElement>('strong a.dark[href^="/member/"]'),
    );
    for (const link of darkLinks) {
      const text = normalizeInlineWhitespace(link.textContent);
      if (text) {
        return text;
      }
    }
    return extractFirstNonEmptyMemberName(replyEl, false);
  }

  private extractReplyThanksCount(replyEl: HTMLElement): number | undefined {
    const fadeSpans = Array.from(
      replyEl.querySelectorAll<HTMLElement>('span.small.fade'),
    );
    for (const span of fadeSpans) {
      const text = normalizeInlineWhitespace(span.textContent);
      const hasHeartText = /[♥❤♡]/.test(text);
      const hasHeartImg =
        span.querySelector('img[src*="heart"], img[alt*="heart" i]') !== null;

      if (hasHeartText || hasHeartImg) {
        const match = text.match(/(\d[\d,]*)/);
        const count = parseExactDigits(match?.[1]);
        if (count !== undefined) {
          return count;
        }
      }
    }
    return undefined;
  }
}
