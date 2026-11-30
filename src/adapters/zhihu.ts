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

const ZHIHU_HOST_STYLE_ID = 'deskcamo-zhihu-host-style';
const ZHIHU_HOST_CSS = `
html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"],
html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const SCAN_THROTTLE_MS = 240;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;
const MAX_COMMENTS_PER_POST = 40;

const PRIMARY_CARD_SELECTOR =
  '.TopstoryItem, .HotItem, .List-item, .SearchResult-Card';
const FALLBACK_CARD_SELECTOR = '.AnswerCard, .Post-Main';
const AD_CARD_SELECTOR =
  '.TopstoryItem--advertCard, .Pc-feedAd-container, .Pc-card, .Pc-Business-Card-PcTopFeedBanner, .MCNLinkCard, [data-za-detail-view-path-module="AdItem"]';
const COMMENT_CONTAINER_SELECTOR = '.Comments-container, .CommentListV2';
const COMMENT_DRAWER_SELECTOR =
  '.Comments-container, .CommentListV2, [role="dialog"], .Modal-content';
const BLOCK_CHILD_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, pre';
const IGNORED_BODY_SELECTOR =
  'button, .ContentItem-more, .ContentItem-expandButton, style, script, .RichContent-cover';
const COLLAPSED_RICH_CONTENT_SELECTOR =
  '.RichContent.is-collapsed, .RichContent--isCollapsed, .RichContent-inner--collapsed';
const ABBREVIATED_METRIC_RE = /\d\s*(?:万|亿|千|[KkMmBb](?![A-Za-z]))/;
const EXPAND_TEXT_RE =
  /^(?:展开)?阅读全文$|^展开全文$|^查看全文$|^查看全部$/;

const CANONICAL_ZHIHU_TABS: SiteTab[] = [
  { key: 'recommend', label: '推荐', kind: 'feed' },
  { key: 'follow', label: '关注', kind: 'feed' },
  { key: 'hot', label: '热榜', kind: 'hot' },
];

interface ZopMeta {
  itemId?: string;
  authorName?: string;
  title?: string;
}

function safeParseJsonId(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.itemId !== undefined && parsed.itemId !== null && parsed.itemId !== '') {
      return String(parsed.itemId);
    }
    const card = parsed.card as Record<string, unknown> | undefined;
    const content = card?.content as Record<string, unknown> | undefined;
    if (content?.id !== undefined && content.id !== null && content.id !== '') {
      return String(content.id);
    }
  } catch {
    // Ignore malformed tracking JSON.
  }
  return null;
}

function parseZopMeta(card: HTMLElement): ZopMeta {
  const zopEl = card.hasAttribute('data-zop')
    ? card
    : card.querySelector<HTMLElement>('[data-zop]');
  const rawZop = zopEl?.getAttribute('data-zop') ?? null;
  const meta: ZopMeta = {};

  if (rawZop) {
    try {
      const parsed = JSON.parse(rawZop) as Record<string, unknown>;
      if (
        parsed.itemId !== undefined &&
        parsed.itemId !== null &&
        String(parsed.itemId).trim() !== ''
      ) {
        meta.itemId = String(parsed.itemId).trim();
      }
      if (typeof parsed.authorName === 'string' && parsed.authorName.trim()) {
        meta.authorName = parsed.authorName.replace(/\s+/g, ' ').trim();
      }
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        meta.title = parsed.title.replace(/\s+/g, ' ').trim();
      }
    } catch {
      // Ignore malformed data-zop JSON.
    }
  }

  if (!meta.itemId) {
    const zaEl = card.hasAttribute('data-za-extra-module')
      ? card
      : card.querySelector<HTMLElement>('[data-za-extra-module]');
    const fallbackId = safeParseJsonId(
      zaEl?.getAttribute('data-za-extra-module') ?? null,
    );
    if (fallbackId) {
      meta.itemId = fallbackId;
    }
  }

  return meta;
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

function isZhihuLogoLink(el: HTMLElement): boolean {
  if (el.querySelector('svg.ZhihuLogo, .ZhihuLogo') !== null) {
    return true;
  }
  const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const ariaLabel = el.getAttribute('aria-label')?.trim() ?? '';
  if (!label || label === '知乎' || ariaLabel === '知乎') {
    return true;
  }
  return false;
}

function matchCanonicalZhihuNavLink(
  el: HTMLElement,
  allowHomeAlias = false,
): SiteTab | null {
  if (isZhihuLogoLink(el)) {
    return null;
  }
  const rawHref = el.getAttribute('href') ?? '';
  if (!rawHref) {
    return null;
  }
  let pathname = '';
  try {
    const parsed = new URL(rawHref, 'https://www.zhihu.com');
    if (parsed.hostname.toLowerCase() !== 'www.zhihu.com') {
      return null;
    }
    pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }

  const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  if (
    pathname === '/' &&
    (label.includes('推荐') || (allowHomeAlias && label === '首页'))
  ) {
    return { key: 'recommend', label: label.includes('推荐') ? label : '推荐', kind: 'feed' };
  }
  if (pathname === '/follow' && label.includes('关注')) {
    return { key: 'follow', label, kind: 'feed' };
  }
  if (pathname === '/hot' && label.includes('热榜')) {
    return { key: 'hot', label, kind: 'hot' };
  }
  return null;
}

function isTabElementActive(el: HTMLElement): boolean {
  return (
    el.classList.contains('is-active') ||
    el.getAttribute('aria-selected') === 'true' ||
    el.getAttribute('aria-current') === 'page'
  );
}

function resolveTabKeyFromLink(
  el: HTMLElement,
  label: string,
  index: number,
): SiteTab {
  const href = el.getAttribute('href') ?? '';
  if (href === '/hot' || href.endsWith('/hot') || label.includes('热榜')) {
    return { key: 'hot', label: label || '热榜', kind: 'hot' };
  }
  if (href === '/follow' || href.endsWith('/follow') || label.includes('关注')) {
    return { key: 'follow', label: label || '关注', kind: 'feed' };
  }
  if (
    href === '/' ||
    href === 'https://www.zhihu.com/' ||
    label.includes('推荐')
  ) {
    return { key: 'recommend', label: label || '推荐', kind: 'feed' };
  }
  return {
    key: slugifyTabLabel(label, index + 1),
    label: label || `Tab ${index + 1}`,
    kind: 'feed',
  };
}

function stripZeroWidth(raw: string): string {
  return raw.replace(/[​-‍﻿]/g, '');
}

function readCleanControlText(el: HTMLElement): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1) {
      return;
    }
    const childEl = node as HTMLElement;
    const tag = childEl.tagName.toUpperCase();
    if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') {
      return;
    }
    for (const child of Array.from(childEl.childNodes)) {
      walk(child);
    }
  };
  walk(el);
  return stripZeroWidth(parts.join('')).replace(/\s+/g, ' ').trim();
}

function readMetricFromControl(el: HTMLElement | null): {
  value?: number;
  abbreviated: boolean;
} {
  if (!el) {
    return { abbreviated: false };
  }
  const ariaRaw = stripZeroWidth(el.getAttribute('aria-label') ?? '').trim();
  if (ariaRaw) {
    const ariaVal = parseMetricCount(ariaRaw);
    if (ariaVal !== undefined) {
      return {
        value: ariaVal,
        abbreviated: ABBREVIATED_METRIC_RE.test(ariaRaw),
      };
    }
  }
  const cleanText = readCleanControlText(el);
  if (cleanText) {
    const textVal = parseMetricCount(cleanText);
    if (textVal !== undefined) {
      return {
        value: textVal,
        abbreviated: ABBREVIATED_METRIC_RE.test(cleanText),
      };
    }
  }
  return { abbreviated: false };
}

function parseExactNonNegativeInt(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = stripZeroWidth(raw).replace(/,/g, '').trim();
    if (/^\d+$/.test(cleaned)) {
      const parsed = Number.parseInt(cleaned, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return parsed;
      }
    }
  }
  return undefined;
}

function readMetaCount(
  card: HTMLElement,
  itemprop: 'upvoteCount' | 'commentCount',
): number | undefined {
  const metas = Array.from(
    card.querySelectorAll<HTMLMetaElement>(`meta[itemprop="${itemprop}"]`),
  );
  for (const meta of metas) {
    if (meta.closest(COMMENT_CONTAINER_SELECTOR) !== null) {
      continue;
    }
    const parsed = parseExactNonNegativeInt(meta.getAttribute('content'));
    if (parsed !== undefined) {
      return parsed;
    }
  }
  return undefined;
}

function parseZaMetrics(card: HTMLElement): {
  upvoteNum?: number;
  commentNum?: number;
} {
  const candidates: HTMLElement[] = [];
  if (card.hasAttribute('data-za-extra-module')) {
    candidates.push(card);
  }
  for (const el of Array.from(
    card.querySelectorAll<HTMLElement>('[data-za-extra-module]'),
  )) {
    if (el.closest(COMMENT_CONTAINER_SELECTOR) === null) {
      candidates.push(el);
    }
  }

  let upvoteNum: number | undefined;
  let commentNum: number | undefined;

  for (const el of candidates) {
    const raw = el.getAttribute('data-za-extra-module');
    if (!raw) {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const zaCard = parsed.card as Record<string, unknown> | undefined;
      const content = zaCard?.content as Record<string, unknown> | undefined;
      if (upvoteNum === undefined) {
        upvoteNum =
          parseExactNonNegativeInt(content?.upvote_num) ??
          parseExactNonNegativeInt(parsed.upvote_num);
      }
      if (commentNum === undefined) {
        commentNum =
          parseExactNonNegativeInt(content?.comment_num) ??
          parseExactNonNegativeInt(parsed.comment_num);
      }
      if (upvoteNum !== undefined && commentNum !== undefined) {
        break;
      }
    } catch {
      // Ignore malformed tracking JSON.
    }
  }

  return {
    ...(upvoteNum !== undefined ? { upvoteNum } : {}),
    ...(commentNum !== undefined ? { commentNum } : {}),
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

function collectCleanInlineText(root: Node): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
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
    if (el.tagName === 'BR') {
      parts.push(' ');
      return;
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  walk(root);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function extractCommentsFromContainer(
  container: ParentNode,
  postId: string,
): UnifiedComment[] {
  const rawNodes = Array.from(
    container.querySelectorAll<HTMLElement>('.CommentItemV2, [data-id]'),
  ).filter((el) => {
    const parentItem = el.parentElement?.closest('.CommentItemV2');
    if (parentItem && parentItem !== el) {
      return false;
    }
    if (!el.classList.contains('CommentItemV2')) {
      if (el.querySelector('.CommentItemV2')) {
        return false;
      }
      if (
        el.querySelector('.CommentContent, .CommentItemV2-content, .RichText') ===
        null
      ) {
        return false;
      }
    }
    return true;
  });

  const nodes =
    rawNodes.length > 0
      ? rawNodes
      : Array.from(container.querySelectorAll<HTMLElement>('.CommentContent')).map(
          (el) => el.closest<HTMLElement>('.List-item, li') ?? el.parentElement ?? el,
        );

  const comments: UnifiedComment[] = [];
  const seenIds = new Set<string>();

  nodes.forEach((node, idx) => {
    if (comments.length >= MAX_COMMENTS_PER_POST) {
      return;
    }
    const contentEl = node.querySelector<HTMLElement>(
      '.CommentContent, .CommentItemV2-content, .RichText',
    );
    const body = (contentEl?.textContent ?? node.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!body) {
      return;
    }

    const commentId =
      node.getAttribute('data-id')?.trim() ||
      node.getAttribute('id')?.trim() ||
      `comment-${postId}-${idx + 1}`;
    if (seenIds.has(commentId)) {
      return;
    }
    seenIds.add(commentId);

    const authorEl = node.querySelector<HTMLElement>(
      '.UserLink-link, .CommentItemV2-meta a, .AuthorInfo-name',
    );
    const author =
      authorEl?.textContent?.replace(/\s+/g, ' ').trim() || '知乎用户';

    const likeEl = node.querySelector<HTMLElement>(
      '.CommentItemV2-likeBtn, .VoteButton, button[aria-label*="赞"]',
    );
    const likes = readMetricFromControl(likeEl).value;

    const timeEl = node.querySelector<HTMLElement>('time, .CommentItemV2-time');
    const publishedAt =
      (
        timeEl?.getAttribute('datetime') ??
        timeEl?.textContent ??
        ''
      )
        .replace(/\s+/g, ' ')
        .trim() || undefined;

    comments.push({
      id: commentId,
      author,
      body,
      ...(likes !== undefined ? { likes } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    });
  });

  return comments;
}

export class ZhihuAdapter implements PlatformAdapter {
  readonly id = 'zhihu';
  readonly displayName = 'zhihu.com';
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
  private expandableState = new Map<string, boolean>();
  private expandedState = new Map<string, boolean>();
  private followUpTimers = new Set<ReturnType<typeof setTimeout>>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...CANONICAL_ZHIHU_TABS];
  private activeTabKey = 'recommend';
  private activeCommentsPostId: string | null = null;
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

      if (isTabElementActive(el)) {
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
          'a[href="/"], a[href="/follow"], a[href="/hot"], a[href*="zhihu.com/"]',
        ),
      );
      for (const el of tier2) {
        if (isInsideAppHeader(el)) {
          continue;
        }
        const tab = matchCanonicalZhihuNavLink(el, false);
        if (!tab || seenKeys.has(tab.key)) {
          continue;
        }
        seenKeys.add(tab.key);
        discovered.push(tab);
        nextEls.set(tab.key, el);

        if (!activeFromDom && isTabElementActive(el)) {
          activeFromDom = tab.key;
        }
      }
    }

    // Tier 3: Redesigned Zhihu header places 关注 / 推荐 / 热榜 directly inside AppHeader.
    // Match only missing canonical tabs and strictly skip the Zhihu logo link.
    if (
      !seenKeys.has('recommend') ||
      !seenKeys.has('follow') ||
      !seenKeys.has('hot')
    ) {
      const tier3 = Array.from(
        this.doc.querySelectorAll<HTMLElement>(
          'header a[href], .AppHeader a[href], .AppHeader-inner a[href]',
        ),
      );
      for (const el of tier3) {
        const tab = matchCanonicalZhihuNavLink(el, true);
        if (!tab || seenKeys.has(tab.key)) {
          continue;
        }
        seenKeys.add(tab.key);
        discovered.push(tab);
        nextEls.set(tab.key, el);

        if (!activeFromDom && isTabElementActive(el)) {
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

      const locationTab = this.detectTabFromLocation();
      const detectedActive =
        activeFromDom ??
        (locationTab !== 'recommend' ? locationTab : this.detectTabFromLocation());

      const guardActive =
        this.pendingTabSwitch !== null &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;

      if (guardActive && this.pendingTabSwitch) {
        if (
          (this.pendingTabSwitch.targetKey === 'hot' ||
            this.pendingTabSwitch.targetKey === 'follow') &&
          locationTab === this.pendingTabSwitch.targetKey
        ) {
          this.activeTabKey = this.pendingTabSwitch.targetKey;
        } else if (detectedActive === this.pendingTabSwitch.fromKey) {
          this.activeTabKey = this.pendingTabSwitch.targetKey;
        } else {
          this.activeTabKey = detectedActive;
        }
      } else {
        this.activeTabKey = detectedActive;
      }
    } else {
      this.cachedTabs = [...CANONICAL_ZHIHU_TABS];
      this.tabElements = new Map();
      const locationTab = this.detectTabFromLocation();
      if (locationTab === 'hot' || locationTab === 'follow') {
        this.activeTabKey = locationTab;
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
      const previousIds = new Set<string>(this.posts.map((post) => post.id));
      for (const [idx, card] of this.queryFeedCards().entries()) {
        const cardId = this.extractCardId(card, idx);
        if (cardId) {
          previousIds.add(cardId);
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
    this.activeCommentsPostId = null;
    this.clearFollowUpScans();
    this.posts = [];
    this.postsById = new Map();
    this.liveCards.clear();
    this.initialLikedState.clear();
    this.initialExactLikes.clear();

    if (targetEl && targetEl.isConnected) {
      targetEl.click();
    } else {
      const fallbackUrl =
        tabKey === 'hot'
          ? 'https://www.zhihu.com/hot'
          : tabKey === 'follow'
            ? 'https://www.zhihu.com/follow'
            : 'https://www.zhihu.com/';
      try {
        this.win.location.assign(fallbackUrl);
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
      this.clearFollowUpScans();
    } else {
      this.scheduleScan();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, ZHIHU_HOST_STYLE_ID, ZHIHU_HOST_CSS);

    this.scanNow();

    if (typeof MutationObserver !== 'undefined') {
      const root = this.doc.body ?? this.doc.documentElement;
      if (root) {
        this.observer = new MutationObserver((records) => {
          if (this.paused || isDeskCamoOnlyMutation(records)) {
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
      this.liveCards.clear();
      this.initialLikedState.clear();
      this.initialExactLikes.clear();
      this.onUpdateCb = null;
      this.lastEmittedTabKey = null;
      this.lastEmittedPosts = [];
      this.paused = false;
      unmountHostStyle(this.doc, ZHIHU_HOST_STYLE_ID);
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

  canExpandPost(postId: string): boolean {
    return this.expandableState.get(postId) ?? false;
  }

  isPostExpanded(postId: string): boolean {
    return this.expandedState.get(postId) ?? false;
  }

  expandPost(postId: string): boolean {
    const card = this.findLiveCard(postId);
    const btn = card ? this.findExpandButton(card) : null;
    if (btn) {
      btn.click();
      this.scheduleScan();
      this.scheduleFollowUpScans();
      return true;
    }
    return false;
  }

  collapsePost(postId: string): boolean {
    const card = this.findLiveCard(postId);
    const btn = card ? this.findCollapseButton(card) : null;
    if (btn) {
      btn.click();
      this.scheduleScan();
      this.scheduleFollowUpScans();
      return true;
    }
    return false;
  }

  loadComments(postId: string): void {
    if (this.activeCommentsPostId && this.activeCommentsPostId !== postId) {
      const closeBtn = this.doc.querySelector<HTMLElement>(
        '.Modal-closeButton, [role="dialog"] button[aria-label="关闭"]',
      );
      closeBtn?.click();
    }

    this.activeCommentsPostId = postId;
    const card = this.findLiveCard(postId);
    if (card) {
      const hasInlineComments = card.querySelector(COMMENT_CONTAINER_SELECTOR) !== null;
      if (!hasInlineComments) {
        const commentBtn = this.findCommentButton(card);
        if (commentBtn) {
          const label = `${commentBtn.getAttribute('aria-label') ?? ''} ${readCleanControlText(commentBtn)}`;
          if (!label.includes('收起评论')) {
            commentBtn.click();
          }
        }
      }
    }
    this.scheduleScan();
    this.scheduleFollowUpScans();
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const card = this.findLiveCard(postId);
    const post = this.postsById.get(postId);

    if (action === 'like') {
      const voteBtn = card ? this.findLikeButton(card) : null;
      if (voteBtn) {
        const wasLiked =
          voteBtn.classList.contains('is-active') ||
          voteBtn.getAttribute('aria-pressed') === 'true';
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
        this.scheduleFollowUpScans();
      }
      return;
    }

    if (action === 'bookmark') {
      const collectBtn = card ? this.findBookmarkButton(card) : null;
      if (collectBtn) {
        const wasBookmarked =
          collectBtn.classList.contains('is-active') ||
          collectBtn.getAttribute('aria-pressed') === 'true' ||
          (collectBtn.textContent ?? '').includes('已收藏');
        const nextBookmarked = !wasBookmarked;
        collectBtn.click();
        this.bookmarkedState.set(postId, nextBookmarked);
        if (post && post.bookmarked !== nextBookmarked) {
          const updated: UnifiedPost = { ...post, bookmarked: nextBookmarked };
          this.postsById.set(postId, updated);
          this.posts = this.posts.map((item) =>
            item.id === postId ? updated : item,
          );
          this.emitPostsIfChanged();
        }
        this.scheduleScan();
      }
      return;
    }

    if (action === 'open') {
      const link = card?.querySelector<HTMLAnchorElement>(
        '.ContentItem-title a, .HotItem-content a, .Post-Title a',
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
    const detected = this.detectTabFromLocation();
    const guardActive =
      this.pendingTabSwitch !== null &&
      Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;
    if (!(guardActive && detected === this.pendingTabSwitch?.fromKey)) {
      this.activeTabKey = detected;
    }
    this.activeCommentsPostId = null;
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

    const cards = this.queryFeedCards();
    const parsedEntries: Array<{ card: HTMLElement; post: UnifiedPost }> = [];
    const seenIds = new Set<string>();
    this.liveCards.clear();

    cards.forEach((card, index) => {
      const parsed = this.parseCard(card, index);
      if (!parsed || seenIds.has(parsed.id)) {
        return;
      }
      seenIds.add(parsed.id);
      this.liveCards.set(parsed.id, card);
      parsedEntries.push({ card, post: parsed });
    });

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

    this.posts = nextPosts;
    this.postsById = nextMap;
    this.emitPostsIfChanged();
  }

  private scheduleScan(): void {
    if (this.paused) {
      return;
    }
    this.scanRunner.schedule();
  }

  private scheduleFollowUpScans(): void {
    if (this.paused || !this.onUpdateCb) {
      return;
    }
    for (const delay of [350, 900]) {
      const timer = setTimeout(() => {
        this.followUpTimers.delete(timer);
        if (!this.paused && this.onUpdateCb) {
          this.scanNow();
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
      // Ignore invalid location access.
    }
    return 'recommend';
  }

  private isQuestionPage(): boolean {
    try {
      return this.win.location.pathname.includes('/question/');
    } catch {
      return false;
    }
  }

  private notifyTabListeners(): void {
    const tabs = [...this.cachedTabs];
    for (const listener of this.tabListeners) {
      listener(tabs, this.activeTabKey);
    }
  }

  private queryFeedCards(): HTMLElement[] {
    let rawCards = Array.from(
      this.doc.querySelectorAll<HTMLElement>(PRIMARY_CARD_SELECTOR),
    );
    if (rawCards.length === 0) {
      rawCards = Array.from(
        this.doc.querySelectorAll<HTMLElement>(FALLBACK_CARD_SELECTOR),
      );
    }

    const candidateSet = new Set(rawCards);
    return rawCards.filter((card) => {
      if (card.closest(COMMENT_DRAWER_SELECTOR) !== null) {
        return false;
      }
      if (
        card.matches(AD_CARD_SELECTOR) ||
        card.closest(AD_CARD_SELECTOR) !== null ||
        card.querySelector('.AdvertImg, .Pc-feedAd-container') !== null
      ) {
        return false;
      }
      let parent = card.parentElement;
      while (parent) {
        if (candidateSet.has(parent)) {
          return false;
        }
        parent = parent.parentElement;
      }
      return true;
    });
  }

  private extractCardId(card: HTMLElement, index: number): string {
    const zop = parseZopMeta(card);
    if (zop.itemId) {
      return zop.itemId;
    }
    const titleLink = card.querySelector<HTMLAnchorElement>(
      '.ContentItem-title a, .HotItem-content a, .Post-Title a, a[href*="/answer/"], a[href*="/question/"], a[href*="/p/"]',
    );
    const url = resolveZhihuUrl(
      titleLink?.getAttribute('href'),
      this.win.location?.href ?? 'https://www.zhihu.com/',
    );
    const urlIdMatch = url.match(/\/(answer|question|p)\/(\d+)/);
    return urlIdMatch ? `${urlIdMatch[1]}-${urlIdMatch[2]}` : `zhihu-${index + 1}`;
  }

  private findLiveCard(postId: string): HTMLElement | null {
    const cached = this.liveCards.get(postId);
    if (
      cached &&
      cached.isConnected &&
      this.extractCardId(cached, 0) === postId
    ) {
      return cached;
    }
    const cards = this.queryFeedCards();
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      if (card && this.extractCardId(card, i) === postId) {
        this.liveCards.set(postId, card);
        return card;
      }
    }
    return null;
  }

  private findExpandButton(card: HTMLElement): HTMLElement | null {
    const explicit = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.ContentItem-more, .ContentItem-expandButton, [class*="ContentItem-more"], [class*="ContentItem-expandButton"], [class*="MoreButton" i]',
      ),
    ).find(
      (el) =>
        el.closest(COMMENT_CONTAINER_SELECTOR) === null &&
        el.closest('a[href]') === null,
    );
    if (explicit) {
      return explicit;
    }

    const semanticCandidates = Array.from(
      card.querySelectorAll<HTMLElement>(
        'button, [role="button"], span, div',
      ),
    ).filter((el) => {
      if (
        el.closest(COMMENT_CONTAINER_SELECTOR) !== null ||
        el.closest('.ContentItem-actions') !== null ||
        el.closest('a[href]') !== null
      ) {
        return false;
      }
      if (
        el.tagName !== 'BUTTON' &&
        el.getAttribute('role') !== 'button' &&
        el.querySelector('button, [role="button"]') !== null
      ) {
        return false;
      }
      const aria = stripZeroWidth(el.getAttribute('aria-label') ?? '').trim();
      if (
        aria.includes('阅读全文') ||
        aria.includes('展开全文') ||
        aria.includes('展开阅读') ||
        aria.includes('查看全文')
      ) {
        return true;
      }
      const text = readCleanControlText(el);
      if (!text || text.length > 16) {
        return false;
      }
      if (EXPAND_TEXT_RE.test(text)) {
        return true;
      }
      if (
        text === '展开' &&
        (el.tagName === 'BUTTON' ||
          el.getAttribute('role') === 'button' ||
          el.closest('.RichContent') !== null)
      ) {
        return true;
      }
      return false;
    });
    if (semanticCandidates.length > 0) {
      return semanticCandidates[semanticCandidates.length - 1] ?? null;
    }

    if (this.findCollapseButton(card) === null) {
      const collapsed = Array.from(
        card.querySelectorAll<HTMLElement>(COLLAPSED_RICH_CONTENT_SELECTOR),
      ).find(
        (el) =>
          el.closest(COMMENT_CONTAINER_SELECTOR) === null &&
          el.closest('a[href]') === null,
      );
      if (collapsed) {
        const inner = collapsed.querySelector<HTMLElement>('.RichContent-inner');
        if (inner && inner.closest('a[href]') === null) {
          return inner;
        }
        return collapsed;
      }
    }

    return null;
  }

  private findCollapseButton(card: HTMLElement): HTMLElement | null {
    const rightBtn = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.ContentItem-rightButton, [class*="ContentItem-rightButton"]',
      ),
    ).find((btn) => {
      if (btn.closest(COMMENT_CONTAINER_SELECTOR) !== null) {
        return false;
      }
      return !readCleanControlText(btn).includes('收起评论');
    });
    if (rightBtn) {
      return rightBtn;
    }
    return (
      Array.from(
        card.querySelectorAll<HTMLElement>('button, [role="button"]'),
      ).find((btn) => {
        if (btn.closest(COMMENT_CONTAINER_SELECTOR) !== null) {
          return false;
        }
        const text = readCleanControlText(btn);
        return text.includes('收起') && !text.includes('收起评论');
      }) ?? null
    );
  }

  private findLikeButton(card: HTMLElement): HTMLElement | null {
    const isUpCandidate = (el: HTMLElement) =>
      el.closest(COMMENT_CONTAINER_SELECTOR) === null &&
      !el.classList.contains('VoteButton--down') &&
      !(el.getAttribute('aria-label') ?? '').includes('反对');

    const explicit = Array.from(
      card.querySelectorAll<HTMLElement>('.VoteButton--up'),
    ).find(isUpCandidate);
    if (explicit) {
      return explicit;
    }

    const byAria = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.VoteButton[aria-label*="赞同"], button[aria-label*="赞同"]',
      ),
    ).find(isUpCandidate);
    if (byAria) {
      return byAria;
    }

    return (
      Array.from(
        card.querySelectorAll<HTMLElement>(
          '.ContentItem-actions button, .ContentItem-actions [role="button"]',
        ),
      ).find((btn) => {
        if (!isUpCandidate(btn)) {
          return false;
        }
        return readCleanControlText(btn).includes('赞同');
      }) ?? null
    );
  }

  private findCommentButton(card: HTMLElement): HTMLElement | null {
    const actionButtons = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.ContentItem-actions button, .ContentItem-actions [role="button"]',
      ),
    ).filter((btn) => btn.closest(COMMENT_CONTAINER_SELECTOR) === null);

    const byTextOrAria = actionButtons.find((btn) => {
      const aria = stripZeroWidth(btn.getAttribute('aria-label') ?? '');
      const text = readCleanControlText(btn);
      return aria.includes('评论') || text.includes('评论');
    });
    if (byTextOrAria) {
      return byTextOrAria;
    }

    const byIcon = actionButtons.find(
      (btn) =>
        btn.querySelector('svg[class*="Comment" i], svg[class*="ChatBubble" i]') !==
        null,
    );
    if (byIcon) {
      return byIcon;
    }

    return (
      actionButtons.find((btn) => /comment/i.test(btn.className)) ?? null
    );
  }

  private findBookmarkButton(card: HTMLElement): HTMLElement | null {
    return (
      Array.from(
        card.querySelectorAll<HTMLElement>('.ContentItem-actions button'),
      ).find((btn) => {
        if (btn.closest(COMMENT_CONTAINER_SELECTOR) !== null) {
          return false;
        }
        const aria = stripZeroWidth(btn.getAttribute('aria-label') ?? '');
        const text = readCleanControlText(btn);
        return aria.includes('收藏') || text.includes('收藏');
      }) ?? null
    );
  }

  private extractBodyAndAuthor(
    card: HTMLElement,
    zop: ZopMeta,
    isHot: boolean,
  ): { authorName: string; bodyText: string } {
    const authorEl = Array.from(
      card.querySelectorAll<HTMLElement>('.AuthorInfo-name, .UserLink-link'),
    ).find((el) => el.closest(COMMENT_CONTAINER_SELECTOR) === null);
    const domAuthor = authorEl?.textContent?.replace(/\s+/g, ' ').trim();

    const bodyEl = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.RichContent-inner, .HotItem-excerpt, .RichText',
      ),
    ).find((el) => el.closest(COMMENT_CONTAINER_SELECTOR) === null);

    let blockBody = '';
    let collapsedInline = '';

    if (bodyEl) {
      const blockNodes = Array.from(
        bodyEl.querySelectorAll<HTMLElement>(BLOCK_CHILD_SELECTOR),
      ).filter(
        (el) =>
          el.closest(IGNORED_BODY_SELECTOR) === null &&
          el.querySelector(BLOCK_CHILD_SELECTOR) === null,
      );

      if (blockNodes.length > 0) {
        blockBody = blockNodes
          .map((block) => collectCleanInlineText(block))
          .filter((text) => text.length > 0)
          .join('\n');
      }

      if (!blockBody) {
        collapsedInline = collectCleanInlineText(bodyEl);
      }
    }

    let authorName = domAuthor || zop.authorName || '';
    if (!authorName && !isHot && collapsedInline) {
      const prefixMatch = collapsedInline.match(/^([^\n:：]{1,24}?)\s*[:：](?!\/\/)/);
      const candidate = prefixMatch?.[1]?.trim();
      if (candidate && candidate.length > 0 && candidate.length <= 24) {
        authorName = candidate;
      }
    }
    if (!authorName) {
      authorName = isHot ? '知乎热榜' : '知乎用户';
    }

    let bodyText = blockBody;
    if (!bodyText && collapsedInline) {
      const escapedAuthor = authorName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      bodyText = collapsedInline.replace(
        new RegExp(`^${escapedAuthor}\\s*[:：]\\s*`),
        '',
      );
    }

    return { authorName, bodyText };
  }

  private extractCardComments(
    card: HTMLElement,
    postId: string,
  ): UnifiedComment[] {
    const merged = new Map<string, UnifiedComment>();

    const inlineContainers = Array.from(
      card.querySelectorAll<HTMLElement>(COMMENT_CONTAINER_SELECTOR),
    );
    for (const container of inlineContainers) {
      for (const comment of extractCommentsFromContainer(container, postId)) {
        if (merged.size >= MAX_COMMENTS_PER_POST) {
          break;
        }
        if (!merged.has(comment.id)) {
          merged.set(comment.id, comment);
        }
      }
    }

    if (this.activeCommentsPostId === postId) {
      const modals = Array.from(
        this.doc.querySelectorAll<HTMLElement>('[role="dialog"], .Modal-content'),
      );
      for (const modal of modals) {
        for (const comment of extractCommentsFromContainer(modal, postId)) {
          if (merged.size >= MAX_COMMENTS_PER_POST) {
            break;
          }
          if (!merged.has(comment.id)) {
            merged.set(comment.id, comment);
          }
        }
      }
    }

    return Array.from(merged.values());
  }

  private parseCard(card: HTMLElement, index: number): UnifiedPost | null {
    const isHot = card.classList.contains('HotItem');
    const zop = parseZopMeta(card);

    const titleLink = card.querySelector<HTMLAnchorElement>(
      '.ContentItem-title a, .HotItem-content a, .Post-Title a, a[href*="/answer/"], a[href*="/question/"], a[href*="/p/"]',
    );
    const titleEl = Array.from(
      card.querySelectorAll<HTMLElement>(
        '.ContentItem-title, .HotItem-title, .QuestionHeader-title, .Post-Title',
      ),
    ).find((el) => el.closest(COMMENT_CONTAINER_SELECTOR) === null);

    let title =
      titleEl?.textContent?.replace(/\s+/g, ' ').trim() || zop.title || undefined;

    if (!title && card.classList.contains('List-item') && this.isQuestionPage()) {
      title =
        this.doc
          .querySelector<HTMLElement>('.QuestionHeader-title')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim() || undefined;
    }

    const { authorName, bodyText } = this.extractBodyAndAuthor(card, zop, isHot);
    const body = bodyText || title || '';

    if (!title && !body) {
      return null;
    }

    const url = resolveZhihuUrl(
      titleLink?.getAttribute('href'),
      this.win.location?.href ?? 'https://www.zhihu.com/',
    );

    const urlIdMatch = url.match(/\/(answer|question|p)\/(\d+)/);
    const id =
      zop.itemId ??
      (urlIdMatch ? `${urlIdMatch[1]}-${urlIdMatch[2]}` : `zhihu-${index + 1}`);

    const zaMetrics = parseZaMetrics(card);

    const voteEl = this.findLikeButton(card);
    const isLiked =
      voteEl !== null &&
      (voteEl.classList.contains('is-active') ||
        voteEl.getAttribute('aria-pressed') === 'true');
    if (!this.initialLikedState.has(id)) {
      this.initialLikedState.set(id, isLiked);
    }
    const initialLiked = this.initialLikedState.get(id) ?? isLiked;
    const likedDelta = (isLiked ? 1 : 0) - (initialLiked ? 1 : 0);
    this.likedState.set(id, isLiked);

    const voteMetric = readMetricFromControl(voteEl);
    const exactMetaLikes =
      readMetaCount(card, 'upvoteCount') ?? zaMetrics.upvoteNum;
    if (exactMetaLikes !== undefined && !this.initialExactLikes.has(id)) {
      this.initialExactLikes.set(id, exactMetaLikes);
    }
    const exactLikesAdjusted =
      exactMetaLikes !== undefined
        ? exactMetaLikes === this.initialExactLikes.get(id)
          ? Math.max(0, exactMetaLikes + likedDelta)
          : exactMetaLikes
        : undefined;

    let likes: number | undefined;
    if (voteMetric.value !== undefined) {
      likes =
        voteMetric.abbreviated && exactLikesAdjusted !== undefined
          ? exactLikesAdjusted
          : voteMetric.value;
    } else if (exactLikesAdjusted !== undefined) {
      likes = exactLikesAdjusted;
    } else if (voteEl !== null) {
      const voteLabel = `${voteEl.getAttribute('aria-label') ?? ''} ${readCleanControlText(voteEl)}`;
      if (voteLabel.includes('赞同')) {
        likes = isLiked ? 1 : 0;
      }
    }

    const collectBtn = this.findBookmarkButton(card);
    const isBookmarked =
      collectBtn !== null &&
      (collectBtn.classList.contains('is-active') ||
        collectBtn.getAttribute('aria-pressed') === 'true' ||
        readCleanControlText(collectBtn).includes('已收藏'));
    this.bookmarkedState.set(id, isBookmarked);

    const commentBtn = this.findCommentButton(card);
    const commentMetric = readMetricFromControl(commentBtn);
    const exactMetaReplies =
      readMetaCount(card, 'commentCount') ?? zaMetrics.commentNum;

    let replies: number | undefined;
    if (exactMetaReplies !== undefined) {
      replies =
        commentMetric.value !== undefined &&
        !commentMetric.abbreviated &&
        commentMetric.value > exactMetaReplies
          ? commentMetric.value
          : exactMetaReplies;
    } else if (commentMetric.value !== undefined) {
      replies = commentMetric.value;
    } else if (commentBtn !== null) {
      const commentBtnLabel = `${commentBtn.getAttribute('aria-label') ?? ''} ${readCleanControlText(commentBtn)}`;
      if (commentBtnLabel.includes('收起评论')) {
        replies = this.postsById.get(id)?.metrics.replies;
      } else if (commentBtnLabel.includes('添加评论')) {
        replies = 0;
      }
    }

    const heatEl = card.querySelector<HTMLElement>('.HotItem-metrics');
    const heat = heatEl?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

    const media: Array<{ type: 'image' | 'video'; url: string; alt?: string }> = [];
    const seenMedia = new Set<string>();
    const imgs = card.querySelectorAll<HTMLImageElement>('img:not(.Avatar)');
    for (const img of imgs) {
      if (
        img.closest(
          `${COMMENT_CONTAINER_SELECTOR}, .AuthorInfo, .ContentItem-actions`,
        ) !== null
      ) {
        continue;
      }
      const src = extractImageSrc(img);
      if (!src || src.startsWith('data:image/svg+xml') || seenMedia.has(src)) {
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
      if (video.closest(COMMENT_CONTAINER_SELECTOR) !== null) {
        continue;
      }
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

    const extractedComments = this.extractCardComments(card, id);
    const existingComments = this.postsById.get(id)?.comments;
    const comments =
      extractedComments.length > 0 ? extractedComments : existingComments;

    const canExpand = this.findExpandButton(card) !== null;
    const isExpanded = !canExpand && this.findCollapseButton(card) !== null;
    this.expandableState.set(id, canExpand);
    this.expandedState.set(id, isExpanded);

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
      ...(comments && comments.length > 0 ? { comments } : {}),
      url,
      liked: isLiked,
      bookmarked: isBookmarked,
      canExpand,
      isExpanded,
      canNativeAction: true,
    };
  }
}
