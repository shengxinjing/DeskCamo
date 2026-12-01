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

const XUEQIU_HOST_STYLE_ID = 'deskcamo-xueqiu-host-style';
const XUEQIU_HOST_CSS = `
html[data-deskcamo-site="xueqiu"][data-deskcamo-active="true"],
html[data-deskcamo-site="xueqiu"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="xueqiu"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="xueqiu"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="xueqiu"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const SCAN_THROTTLE_MS = 240;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;
const MAX_COMMENTS_PER_POST = 60;
const MAX_TAGS_PER_POST = 4;

const ALLOWED_HOSTNAMES = new Set(['xueqiu.com', 'www.xueqiu.com']);

const CANONICAL_HOME_TABS: SiteTab[] = [
  { key: 'hot', label: '热门', kind: 'hot' },
  { key: 'live', label: '7x24', kind: 'hot' },
  { key: 'follow', label: '关注', kind: 'feed' },
  { key: 'news', label: '资讯', kind: 'feed' },
  { key: 'fund', label: '基金', kind: 'feed' },
  { key: 'etf', label: 'ETF', kind: 'feed' },
];

const DATA_TYPE_BY_TAB_KEY: Record<string, string> = {
  hot: '0',
  live: '6',
  news: '9',
  fund: '5',
  etf: '8',
};

const TAB_KEY_BY_DATA_TYPE: Record<string, string> = {
  '0': 'hot',
  '6': 'live',
  '9': 'news',
  '5': 'fund',
  '8': 'etf',
};

const HOME_TAB_SELECTOR = [
  '[class*="home__timeline__tabs"] a',
  '[class*="home__timeline__tabs"] [role="tab"]',
  '[class*="home__timeline__tabs"] [data-type]',
  '[class*="timeline__tab"] a',
  '[class*="timeline__tab"] [role="tab"]',
  '[class*="AnonymousHome"] [class*="tab"] a',
  '[class*="AnonymousHome"] [data-type]',
  '[class*="status-tab"] a',
].join(', ');

const STOCK_TAB_SELECTOR = [
  '[class*="stock__timeline"] [class*="tab"] a',
  '[class*="stock-timeline"] [class*="tab"] a',
  '[class*="status__tabs"] a',
  '[class*="stock"] [class*="tabs"] a',
].join(', ');

const SEARCH_TAB_SELECTOR = '[class*="search__tabs"] a';

const PROFILE_TAB_SELECTOR = [
  '[class*="profiles__timeline__tabs"] a',
  '[class*="profiles__timeline"] [class*="tab"] a',
].join(', ');

const FEED_CARD_SELECTOR = [
  'article[class*="timeline__item"]:not([class*="timeline__item__"])',
  'div[class*="timeline__item"]:not([class*="timeline__item__"])',
  'div[class*="home__timeline__item"]:not([class*="item__ft"]):not([class*="item__main"]):not([class*="item__hd"]):not([class*="item__bd"]):not([class*="timeline__item__"])',
  'div[class*="timeline__live__item"]:not([class*="timeline__live__item__"])',
  'li[class*="timeline__live__item"]:not([class*="timeline__live__item__"])',
  '[class*="timeline-live"] > div',
].join(', ');

const ARTICLE_CONTAINER_SELECTOR = [
  '[class*="article__container"]:not([class*="article__container__"])',
  'article[class*="article__bd"]:not([class*="article__bd__"])',
  '[class*="article__bd"]:not([class*="article__bd__"])',
].join(', ');

const XUEQIU_COMMENT_CONTAINER_SELECTOR =
  '[class*="comment__list"], [class*="timeline__item__comment"], [class*="comment__item"]';

const XUEQIU_TAB_CONTAINER_SELECTOR = [
  '[class*="home__timeline__tabs"]',
  '[class*="timeline__tab"]',
  '[class*="AnonymousHome"]',
  '[class*="status-tab"]',
  '[class*="stock__timeline"]',
  '[class*="stock-timeline"]',
  '[class*="status__tabs"]',
  '[class*="search__tabs"]',
  '[class*="profiles__timeline"]',
].join(', ');

const XUEQIU_FEED_CONTAINER_SELECTOR = [
  '[class*="home__timeline"]',
  '[class*="timeline-live"]',
  '[class*="timeline__list"]',
  '[class*="stock__timeline"]',
  '[class*="profiles__timeline"]',
].join(', ');

const XUEQIU_RELEVANT_NODE_SELECTOR = [
  FEED_CARD_SELECTOR,
  ARTICLE_CONTAINER_SELECTOR,
  XUEQIU_COMMENT_CONTAINER_SELECTOR,
  XUEQIU_TAB_CONTAINER_SELECTOR,
  XUEQIU_FEED_CONTAINER_SELECTOR,
].join(', ');

interface CachedXueqiuCard {
  id: string;
  post: UnifiedPost;
  tabKey: string;
  routeKey: string;
  liked: boolean;
  bookmarked: boolean;
  expandable: boolean;
  expanded: boolean;
}

const ACTIVE_TAB_CLASS_RE =
  /(?:^|[\s_-])(?:active|router-link-exact-active|current|selected)(?:$|[\s_-])/i;
const AD_CLASS_RE =
  /(?:timeline__item--ad|ad-item|ad_card|advert|promoted|sponsor)/i;
const HIDDEN_CLASS_RE = /(?:^|[\s_-])(?:hide|hidden|d-none)(?:$|[\s_-])/i;
const SKIPPABLE_IMAGE_SRC_RE =
  /(?:\/face\/|\/emoji\/|avatar|default_avatar)/i;
const SKIPPABLE_IMAGE_CLASS_RE =
  /(?:avatar|user-auth|auth-icon|emoji|badge)/i;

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

type RouteInfo =
  | { kind: 'article'; userId: string; statusId: string }
  | { kind: 'stock'; symbol: string }
  | { kind: 'profile'; userId: string }
  | { kind: 'search'; query: string }
  | { kind: 'home' };

interface FooterControls {
  commentBtn: HTMLElement | null;
  likeBtn: HTMLElement | null;
  bookmarkBtn: HTMLElement | null;
}

function normalizeInlineWhitespace(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function stripZeroWidth(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function isElementHidden(el: HTMLElement | null): boolean {
  if (!el) {
    return true;
  }
  if (el.hasAttribute('hidden')) {
    return true;
  }
  if (
    el.style.display === 'none' ||
    el.style.visibility === 'hidden' ||
    el.getAttribute('aria-hidden') === 'true'
  ) {
    return true;
  }
  if (HIDDEN_CLASS_RE.test(el.className ?? '')) {
    return true;
  }
  return false;
}

function resolveXueqiuUrl(
  rawHref: string | null | undefined,
  origin: string,
): string {
  const trimmed = rawHref?.trim();
  if (!trimmed || trimmed.startsWith('javascript:')) {
    return origin;
  }
  try {
    return new URL(trimmed, origin).href;
  } catch {
    return origin;
  }
}

function deterministicHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function isInsideSubtree(
  el: Element,
  boundary: Element,
  pattern: RegExp,
): boolean {
  let cur: Element | null = el;
  while (cur && cur !== boundary) {
    if (pattern.test(cur.className ?? '')) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function isExcludedFromMainPost(
  el: Element,
  card: HTMLElement,
  excludeForward = true,
): boolean {
  let cur: Element | null = el;
  while (cur && cur !== card) {
    const cls = cur.className ?? '';
    if (/comment/i.test(cls)) {
      return true;
    }
    if (excludeForward && /timeline__item__forward/i.test(cls)) {
      return true;
    }
    if (cur.id === 'deskcamo-root') {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function queryScopedAll(
  card: HTMLElement,
  selector: string,
  excludeForward = true,
): HTMLElement[] {
  return Array.from(card.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !isExcludedFromMainPost(el, card, excludeForward),
  );
}

function queryScopedFirst(
  card: HTMLElement,
  selector: string,
  excludeForward = true,
): HTMLElement | null {
  return queryScopedAll(card, selector, excludeForward)[0] ?? null;
}

function readCleanControlText(el: HTMLElement | null): string {
  if (!el) {
    return '';
  }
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

function stripAppAttribution(raw: string): string {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^来源[：:]\s*雪球\s*App(?:[，,\s].*)?$/i.test(line),
    )
    .join('\n')
    .replace(/\s*来源[：:]\s*雪球\s*App(?:[，,]\s*作者[：:].*)?$/i, '')
    .trim();
}

function stripExpandCollapseSuffix(raw: string): string {
  return raw
    .replace(/\s*(?:展开全文|收起全文|查看全文|展开|收起)\s*$/, '')
    .trim();
}

function extractFormattedText(
  root: Node | null | undefined,
  extraIgnoredSelector = '',
): string {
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

  const ignoredSelector = extraIgnoredSelector
    ? `style, script, button, [class*="timeline__expand__control"], [class*="timeline__unfold__control"], ${extraIgnoredSelector}`
    : 'style, script, button, [class*="timeline__expand__control"], [class*="timeline__unfold__control"]';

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
    if (el.matches(ignoredSelector) || isElementHidden(el)) {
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
  return stripAppAttribution(lines.join('\n'));
}

function classifyTabKind(label: string, key: string): SiteTab['kind'] {
  const combined = `${label} ${key}`.toLowerCase();
  if (
    combined.includes('热门') ||
    combined.includes('热帖') ||
    combined.includes('7x24') ||
    combined.includes('7×24') ||
    combined.includes('快讯') ||
    key === 'hot' ||
    key === 'live'
  ) {
    return 'hot';
  }
  if (
    combined.includes('专栏') ||
    combined.includes('公告') ||
    combined.includes('研报') ||
    combined.includes('交易') ||
    combined.includes('自选')
  ) {
    return 'list';
  }
  return 'feed';
}

function isTabActive(el: HTMLElement): boolean {
  if (
    el.getAttribute('aria-selected') === 'true' ||
    el.getAttribute('aria-current') === 'page'
  ) {
    return true;
  }
  if (ACTIVE_TAB_CLASS_RE.test(el.className ?? '')) {
    return true;
  }
  const parent = el.parentElement;
  if (
    parent &&
    (parent.tagName === 'LI' || parent.getAttribute('role') === 'tab') &&
    ACTIVE_TAB_CLASS_RE.test(parent.className ?? '')
  ) {
    return true;
  }
  return false;
}

function resolveTabKeyFromElement(
  el: HTMLElement,
  label: string,
  index: number,
  origin: string,
): string {
  const dataType = el.getAttribute('data-type')?.trim();
  if (dataType && TAB_KEY_BY_DATA_TYPE[dataType]) {
    return TAB_KEY_BY_DATA_TYPE[dataType]!;
  }

  const normalized = label.toLowerCase();
  if (normalized === '热门' || normalized === '热帖') {
    return 'hot';
  }
  if (normalized === '7x24' || normalized === '7×24' || normalized === '快讯') {
    return 'live';
  }
  if (normalized === '关注') {
    return 'follow';
  }
  if (normalized === '资讯') {
    return 'news';
  }
  if (normalized === '基金') {
    return 'fund';
  }
  if (normalized === 'etf') {
    return 'etf';
  }
  if (normalized === '全部') {
    return 'all';
  }
  if (normalized === '讨论') {
    return 'discussion';
  }
  if (normalized === '专栏') {
    return 'column';
  }
  if (normalized === '公告') {
    return 'notice';
  }
  if (normalized === '研报') {
    return 'research';
  }
  if (normalized === '新闻') {
    return 'news';
  }
  if (normalized === '交易') {
    return 'trade';
  }
  if (normalized === '原帖') {
    return 'original';
  }
  if (normalized === '问答') {
    return 'qa';
  }

  const href = el.getAttribute('href')?.trim() ?? '';
  if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
    try {
      const parsed = new URL(href, origin);
      const typeParam = parsed.searchParams.get('type')?.trim();
      if (typeParam && TAB_KEY_BY_DATA_TYPE[typeParam]) {
        return TAB_KEY_BY_DATA_TYPE[typeParam]!;
      }
      if (typeParam) {
        return typeParam.toLowerCase();
      }
      const tabParam = parsed.searchParams.get('tab')?.trim();
      if (tabParam) {
        return tabParam.toLowerCase();
      }
      const lastSeg = parsed.pathname
        .split('/')
        .filter(Boolean)
        .pop()
        ?.toLowerCase();
      if (lastSeg && /^[a-z0-9_-]+$/.test(lastSeg)) {
        return lastSeg;
      }
    } catch {
      // Ignore malformed hrefs.
    }
  }

  if (dataType) {
    return `type-${dataType}`;
  }

  return slugifyTabLabel(label, index + 1);
}

function isSkippableMediaImage(img: HTMLImageElement, src: string): boolean {
  if (!src || src.startsWith('data:image/svg+xml')) {
    return true;
  }
  if (SKIPPABLE_IMAGE_SRC_RE.test(src)) {
    return true;
  }
  const cls = img.className ?? '';
  const alt = img.getAttribute('alt') ?? '';
  if (SKIPPABLE_IMAGE_CLASS_RE.test(cls) || /emoji/i.test(alt)) {
    return true;
  }
  if (
    img.closest(
      '[class*="avatar"], [class*="user-auth"], [class*="emoji"], [class*="comment"], [class*="timeline__item__ft"], [class*="timeline__item__info"]',
    ) !== null
  ) {
    return true;
  }
  return false;
}

function extractSymbolFromHref(rawHref: string | null | undefined): string | null {
  if (!rawHref) {
    return null;
  }
  const match = rawHref.match(/\/s\/([^/?#]+)/i);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]).toUpperCase();
  } catch {
    return match[1].toUpperCase();
  }
}

function extractControlRole(
  el: HTMLElement,
): 'retweet' | 'comment' | 'like' | 'bookmark' | 'report' | null {
  const cls = el.className ?? '';
  const aria = stripZeroWidth(el.getAttribute('aria-label') ?? '');
  const title = stripZeroWidth(el.getAttribute('title') ?? '');
  const dataType = el.getAttribute('data-type') ?? '';
  const text = readCleanControlText(el);
  const meta = `${cls} ${aria} ${title} ${dataType}`.toLowerCase();

  // Check bookmark before like because some Xueqiu views use class "like-count" for "收藏 N".
  if (
    /favorite|collect|bookmark/i.test(meta) ||
    text.includes('收藏')
  ) {
    return 'bookmark';
  }
  if (
    /replay-count|replay|reply|comment|discuss/i.test(meta) ||
    text.includes('讨论') ||
    text.includes('评论')
  ) {
    return 'comment';
  }
  if (
    /(?:^|[\s_-])(?:like|praise|thumb)(?:$|[\s_-])|like/i.test(meta) ||
    text.includes('已赞') ||
    /^赞(?:\d|$|\s)/.test(text) ||
    text === '点赞'
  ) {
    return 'like';
  }
  if (
    /retweet|repost|forward|share/i.test(meta) ||
    text.includes('转发') ||
    text.includes('分享')
  ) {
    return 'retweet';
  }
  if (/report|complaint/i.test(meta) || text.includes('举报')) {
    return 'report';
  }
  return null;
}

function isControlLiked(el: HTMLElement | null): boolean {
  if (!el) {
    return false;
  }
  if (
    el.getAttribute('aria-pressed') === 'true' ||
    /(?:^|[\s_-])(?:active|liked|is-active|is-liked)(?:$|[\s_-])/i.test(
      el.className ?? '',
    )
  ) {
    return true;
  }
  return readCleanControlText(el).includes('已赞');
}

function isControlBookmarked(el: HTMLElement | null): boolean {
  if (!el) {
    return false;
  }
  if (
    el.getAttribute('aria-pressed') === 'true' ||
    /(?:^|[\s_-])(?:active|collected|favorited|bookmarked|is-active)(?:$|[\s_-])/i.test(
      el.className ?? '',
    )
  ) {
    return true;
  }
  return readCleanControlText(el).includes('已收藏');
}

function readControlCount(el: HTMLElement | null): number | undefined {
  if (!el) {
    return undefined;
  }
  const text = readCleanControlText(el);
  const fromText = parseMetricCount(text);
  if (fromText !== undefined) {
    return fromText;
  }
  const aria = stripZeroWidth(el.getAttribute('aria-label') ?? '').trim();
  return parseMetricCount(aria);
}

function cleanPublishedAt(rawEl: HTMLElement | null): string {
  if (!rawEl) {
    return '';
  }
  const clone = rawEl.cloneNode(true) as HTMLElement;
  for (const source of Array.from(clone.querySelectorAll('[class*="source"]'))) {
    source.remove();
  }
  const text = normalizeInlineWhitespace(stripZeroWidth(clone.textContent));
  return text
    .replace(/^发布于\s*/, '')
    .replace(/\s*来自.*$/, '')
    .replace(/[·•]\s*$/, '')
    .trim();
}

export class XueqiuAdapter implements PlatformAdapter {
  readonly id = 'xueqiu';
  readonly displayName = 'xueqiu.com';
  readonly mode = 'dom-observer-overlay' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;

  private posts: UnifiedPost[] = [];
  private postsById = new Map<string, UnifiedPost>();
  private liveCards = new Map<string, HTMLElement>();
  private cardCache = new WeakMap<HTMLElement, CachedXueqiuCard>();
  private adCardCache = new WeakMap<HTMLElement, boolean>();
  private dirtyCards = new Set<HTMLElement>();
  private dirtyAll = true;
  private lastRouteKey: string | null = null;
  private lastScannedTabKey: string | null = null;
  private likedState = new Map<string, boolean>();
  private bookmarkedState = new Map<string, boolean>();
  private expandableState = new Map<string, boolean>();
  private expandedState = new Map<string, boolean>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...CANONICAL_HOME_TABS];
  private activeTabKey = 'hot';
  private tabSwitchGuardUntil = 0;
  private mediaMode: MediaMode = 'collapsed';
  private paused = false;
  private started = false;
  private lastEmittedTabKey: string | null = null;
  private lastEmittedPosts: UnifiedPost[] = [];
  private followUpTimers = new Set<ReturnType<typeof setTimeout>>();

  private observer: MutationObserver | null = null;
  private onUpdateCb: ((posts: UnifiedPost[]) => void) | null = null;
  private tabListeners = new Set<
    (tabs: SiteTab[], activeTabKey: string) => void
  >();
  private lastLoadMoreAt = 0;

  constructor(doc: Document = document, win: Window = window) {
    this.doc = doc;
    this.win = win;
    this.scanRunner = createThrottledRunner(
      () => this.performScan(false),
      SCAN_THROTTLE_MS,
    );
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

  parseRoute(): RouteInfo {
    let pathname = '/';
    let search = '';
    try {
      pathname = this.win.location?.pathname || '/';
      search = this.win.location?.search || '';
    } catch {
      // Ignore location access errors.
    }

    const articleMatch = pathname.match(/^\/(\d+)\/(\d+)\/?$/);
    if (articleMatch?.[1] && articleMatch[2]) {
      return {
        kind: 'article',
        userId: articleMatch[1],
        statusId: articleMatch[2],
      };
    }

    const stockMatch = pathname.match(/^\/s\/([^/?#]+)/i);
    if (stockMatch?.[1]) {
      let symbol = stockMatch[1];
      try {
        symbol = decodeURIComponent(symbol);
      } catch {
        // Keep raw symbol if decode fails.
      }
      return {
        kind: 'stock',
        symbol: symbol.toUpperCase(),
      };
    }

    const profileMatch =
      pathname.match(/^\/u\/(\d+)/) ?? pathname.match(/^\/(\d+)\/?$/);
    if (profileMatch?.[1]) {
      return {
        kind: 'profile',
        userId: profileMatch[1],
      };
    }

    if (/^\/k\/?$/.test(pathname)) {
      let query = '';
      try {
        query = new URLSearchParams(search).get('q')?.trim() ?? '';
      } catch {
        // Ignore invalid search params.
      }
      return {
        kind: 'search',
        query,
      };
    }

    return { kind: 'home' };
  }

  getTabs(): SiteTab[] {
    const route = this.parseRoute();
    const origin = this.getOrigin();
    const nextEls = new Map<string, HTMLElement>();
    let tabs: SiteTab[] = [];
    let detectedActive: string | null = null;

    if (route.kind === 'article') {
      tabs = [
        { key: 'article', label: '正文详情', kind: 'feed' },
        { key: 'home', label: '雪球首页', kind: 'feed' },
      ];
      detectedActive = 'article';
    } else if (route.kind === 'stock') {
      const discovered = this.discoverTabsFromSelector(
        STOCK_TAB_SELECTOR,
        origin,
        nextEls,
      );
      if (discovered.tabs.length > 0) {
        tabs = discovered.tabs;
        detectedActive = discovered.activeKey ?? tabs[0]!.key;
      } else {
        const stockLabel = this.readStockTabLabel(route.symbol);
        tabs = [
          { key: 'stock-discussion', label: stockLabel, kind: 'feed' },
          { key: 'home', label: '雪球首页', kind: 'feed' },
        ];
        detectedActive = 'stock-discussion';
      }
    } else if (route.kind === 'search') {
      const discovered = this.discoverTabsFromSelector(
        SEARCH_TAB_SELECTOR,
        origin,
        nextEls,
      );
      if (discovered.tabs.length > 0) {
        tabs = discovered.tabs;
        detectedActive = discovered.activeKey ?? tabs[0]!.key;
      } else {
        const searchLabel = route.query
          ? `搜索: ${route.query}`
          : '搜索结果';
        tabs = [
          { key: 'search', label: searchLabel, kind: 'feed' },
          { key: 'home', label: '雪球首页', kind: 'feed' },
        ];
        detectedActive = 'search';
      }
    } else if (route.kind === 'profile') {
      const discovered = this.discoverTabsFromSelector(
        PROFILE_TAB_SELECTOR,
        origin,
        nextEls,
      );
      if (discovered.tabs.length > 0) {
        tabs = discovered.tabs;
        detectedActive = discovered.activeKey ?? tabs[0]!.key;
      } else {
        const profileName = this.readProfileName();
        tabs = [
          {
            key: 'profile',
            label: profileName || '用户主页',
            kind: 'feed',
          },
          { key: 'home', label: '雪球首页', kind: 'feed' },
        ];
        detectedActive = 'profile';
      }
    } else {
      const discovered = this.discoverTabsFromSelector(
        HOME_TAB_SELECTOR,
        origin,
        nextEls,
      );
      if (discovered.tabs.length > 0) {
        tabs = discovered.tabs;
        detectedActive =
          discovered.activeKey ??
          this.detectHomeTabFromLocation() ??
          (tabs.some((t) => t.key === 'hot') ? 'hot' : tabs[0]!.key);
      } else {
        tabs = [...CANONICAL_HOME_TABS];
        detectedActive = this.detectHomeTabFromLocation() ?? 'hot';
      }
    }

    this.cachedTabs = tabs;
    this.tabElements = nextEls;

    const now = Date.now();
    if (now < this.tabSwitchGuardUntil) {
      if (
        detectedActive === this.activeTabKey ||
        !tabs.some((tab) => tab.key === this.activeTabKey)
      ) {
        this.activeTabKey = detectedActive ?? tabs[0]?.key ?? 'hot';
        this.tabSwitchGuardUntil = 0;
      }
    } else {
      this.activeTabKey = detectedActive ?? tabs[0]?.key ?? 'hot';
      this.tabSwitchGuardUntil = 0;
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
    const route = this.parseRoute();
    const origin = this.getOrigin();
    this.getTabs();

    const targetEl = this.tabElements.get(tabKey);
    if (targetEl && targetEl.isConnected) {
      this.activeTabKey = tabKey;
      this.tabSwitchGuardUntil = Date.now() + TAB_SWITCH_GUARD_MS;
      this.resetFeedStateForTabSwitch();
      targetEl.click();
      this.notifyTabListeners();
      this.emitPostsIfChanged();
      this.scheduleRescans([120, 420], { full: true });
      return;
    }

    if (tabKey === 'home' && route.kind !== 'home') {
      this.activeTabKey = 'hot';
      this.tabSwitchGuardUntil = Date.now() + TAB_SWITCH_GUARD_MS;
      this.resetFeedStateForTabSwitch();
      this.navigateTo(`${origin}/`);
      this.notifyTabListeners();
      this.emitPostsIfChanged();
      return;
    }

    const dataType = DATA_TYPE_BY_TAB_KEY[tabKey];
    const fallbackEl = dataType
      ? this.doc.querySelector<HTMLElement>(`[data-type="${dataType}"]`)
      : null;

    if (fallbackEl && fallbackEl.isConnected) {
      this.activeTabKey = tabKey;
      this.tabSwitchGuardUntil = Date.now() + TAB_SWITCH_GUARD_MS;
      this.resetFeedStateForTabSwitch();
      fallbackEl.click();
      this.notifyTabListeners();
      this.emitPostsIfChanged();
      this.scheduleRescans([120, 420], { full: true });
      return;
    }

    if (tabKey === 'home') {
      this.activeTabKey = 'hot';
      this.navigateTo(`${origin}/`);
    } else if (route.kind !== 'home') {
      this.navigateTo(`${origin}/`);
    } else {
      this.activeTabKey = tabKey;
      this.tabSwitchGuardUntil = Date.now() + TAB_SWITCH_GUARD_MS;
      this.resetFeedStateForTabSwitch();
      this.notifyTabListeners();
      this.emitPostsIfChanged();
      this.scheduleRescans([120, 420], { full: true });
    }
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      this.scanRunner.cancel();
      this.clearFollowUpScans();
      this.videoGuard.restoreAll();
      unmountHostStyle(this.doc, XUEQIU_HOST_STYLE_ID);
    } else {
      if (this.started) {
        mountHostStyle(this.doc, XUEQIU_HOST_STYLE_ID, XUEQIU_HOST_CSS);
      }
      if (this.mediaMode === 'collapsed') {
        this.videoGuard.muteAndPause(this.doc);
      }
      this.dirtyAll = true;
      this.scheduleScan();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.started = true;
    this.onUpdateCb = onUpdate;
    if (!this.paused) {
      mountHostStyle(this.doc, XUEQIU_HOST_STYLE_ID, XUEQIU_HOST_CSS);
    }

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
      this.started = false;
      this.scanRunner.cancel();
      this.clearFollowUpScans();
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.videoGuard.restoreAll();
      this.resetIncrementalCache();
      this.liveCards.clear();
      this.onUpdateCb = null;
      this.lastEmittedTabKey = null;
      this.lastEmittedPosts = [];
      this.paused = false;
      this.tabSwitchGuardUntil = 0;
      unmountHostStyle(this.doc, XUEQIU_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
    const now = Date.now();
    if (now - this.lastLoadMoreAt < LOAD_MORE_COOLDOWN_MS) {
      return;
    }
    this.lastLoadMoreAt = now;

    const route = this.parseRoute();
    if (route.kind === 'article') {
      return;
    }

    const loadMoreBtn = this.findVisibleLoadMoreButton();
    if (loadMoreBtn) {
      loadMoreBtn.click();
      this.scheduleScan();
      this.scheduleRescans([250, 550], { throttled: true });
      return;
    }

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
    this.scheduleScan();
  }

  setMediaMode(mode: MediaMode): void {
    this.mediaMode = mode;
    if (mode === 'visible') {
      this.videoGuard.restoreAll();
    } else if (!this.paused) {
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
    if (!btn) {
      return false;
    }
    btn.click();
    this.markCardDirty(card);
    this.scheduleRescans([80, 260, 600], { card: card ?? undefined });
    return true;
  }

  collapsePost(postId: string): boolean {
    const card = this.findLiveCard(postId);
    const btn = card ? this.findCollapseButton(card) : null;
    if (!btn) {
      return false;
    }
    btn.click();
    this.markCardDirty(card);
    this.scheduleRescans([80, 260, 600], { card: card ?? undefined });
    return true;
  }

  loadComments(postId: string): void {
    const card = this.findLiveCard(postId);
    const post = this.postsById.get(postId);
    if (!card) {
      this.dirtyAll = true;
      this.scheduleScan();
      return;
    }
    const existingInline = this.extractCardComments(card, postId);
    if (
      existingInline.length === 0 &&
      (!post?.comments || post.comments.length === 0)
    ) {
      const { commentBtn } = this.findFooterControls(card, false);
      if (commentBtn) {
        commentBtn.click();
      }
    }
    this.markCardDirty(card);
    this.scheduleRescans([150, 450, 900], { card });
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const card = this.findLiveCard(postId);
    const post = this.postsById.get(postId);
    const route = this.parseRoute();
    const isArticle = route.kind === 'article';

    if (action === 'like') {
      const { likeBtn } = card
        ? this.findFooterControls(card, isArticle)
        : { likeBtn: null };
      if (!likeBtn) {
        return;
      }
      const wasLiked =
        this.likedState.get(postId) ?? isControlLiked(likeBtn);
      const nextLiked = !wasLiked;
      likeBtn.click();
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
      this.scheduleRescans([80, 260], { card: card ?? undefined });
      return;
    }

    if (action === 'bookmark') {
      const { bookmarkBtn } = card
        ? this.findFooterControls(card, isArticle)
        : { bookmarkBtn: null };
      if (!bookmarkBtn) {
        return;
      }
      const wasBookmarked =
        this.bookmarkedState.get(postId) ?? isControlBookmarked(bookmarkBtn);
      const nextBookmarked = !wasBookmarked;
      bookmarkBtn.click();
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
      this.markCardDirty(card);
      this.scheduleRescans([80, 260], { card: card ?? undefined });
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
      this.navigateTo(post.url);
    }
  }

  notifyUrlChange(): void {
    this.tabSwitchGuardUntil = 0;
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
    this.performScan(true);
  }

  private performScan(forceFull: boolean): void {
    this.scanRunner.markRun();
    if (!this.paused && this.mediaMode === 'collapsed') {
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

    const route = this.parseRoute();
    const routeKey = this.getRouteKey(route);
    const fullReparse =
      forceFull ||
      this.dirtyAll ||
      this.lastRouteKey !== routeKey ||
      this.lastScannedTabKey !== this.activeTabKey;

    const parsedEntries: Array<{
      el: HTMLElement;
      post: UnifiedPost;
      fromCache: boolean;
    }> = [];
    const seenIds = new Set<string>();
    this.liveCards.clear();

    if (route.kind === 'article') {
      const detail = this.parseArticleDetail(route);
      if (detail) {
        seenIds.add(detail.post.id);
        this.liveCards.set(detail.post.id, detail.el);
        parsedEntries.push({ ...detail, fromCache: false });
      }
    } else {
      const cards = this.queryFeedCards(fullReparse);
      cards.forEach((card, index) => {
        const cached =
          !fullReparse && !this.dirtyCards.has(card)
            ? this.cardCache.get(card)
            : undefined;
        if (
          cached &&
          cached.tabKey === this.activeTabKey &&
          cached.routeKey === routeKey
        ) {
          if (seenIds.has(cached.id)) {
            return;
          }
          seenIds.add(cached.id);
          this.liveCards.set(cached.id, card);
          this.likedState.set(cached.id, cached.liked);
          this.bookmarkedState.set(cached.id, cached.bookmarked);
          this.expandableState.set(cached.id, cached.expandable);
          this.expandedState.set(cached.id, cached.expanded);
          parsedEntries.push({ el: card, post: cached.post, fromCache: true });
          return;
        }

        const parsed = this.parseTimelineCard(card, index, route);
        if (!parsed || seenIds.has(parsed.id)) {
          return;
        }
        seenIds.add(parsed.id);
        this.liveCards.set(parsed.id, card);
        parsedEntries.push({ el: card, post: parsed, fromCache: false });
      });
    }

    const nextPosts: UnifiedPost[] = [];
    const nextMap = new Map<string, UnifiedPost>();
    for (const { el, post: parsed, fromCache } of parsedEntries) {
      const existing = this.postsById.get(parsed.id);
      const finalPost = fromCache
        ? parsed
        : existing && arePostsEqual(existing, parsed)
          ? existing
          : parsed;
      if (!fromCache && route.kind !== 'article') {
        this.cardCache.set(el, {
          id: finalPost.id,
          post: finalPost,
          tabKey: this.activeTabKey,
          routeKey,
          liked: this.likedState.get(finalPost.id) ?? Boolean(finalPost.liked),
          bookmarked:
            this.bookmarkedState.get(finalPost.id) ??
            Boolean(finalPost.bookmarked),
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
    return 'https://xueqiu.com';
  }

  private navigateTo(url: string): void {
    try {
      this.win.location.assign(url);
    } catch {
      // Ignore navigation errors in synthetic DOM tests.
    }
  }

  private resetIncrementalCache(): void {
    this.cardCache = new WeakMap();
    this.adCardCache = new WeakMap();
    this.dirtyCards.clear();
    this.dirtyAll = true;
    this.lastRouteKey = null;
    this.lastScannedTabKey = null;
  }

  private markCardDirty(card: HTMLElement | null | undefined): void {
    if (card) {
      this.dirtyCards.add(card);
      this.adCardCache.delete(card);
    }
  }

  private getRouteKey(route: RouteInfo): string {
    switch (route.kind) {
      case 'article':
        return `article:${route.userId}:${route.statusId}`;
      case 'stock':
        return `stock:${route.symbol}`;
      case 'profile':
        return `profile:${route.userId}`;
      case 'search':
        return `search:${route.query}`;
      default:
        return 'home';
    }
  }

  private markRelevantMutations(records: MutationRecord[]): boolean {
    let relevant = false;

    for (const record of records) {
      const targetEl =
        record.target.nodeType === 1
          ? (record.target as HTMLElement)
          : record.target.parentElement;
      if (targetEl && targetEl.closest('#deskcamo-root') !== null) {
        continue;
      }

      let owningCard: HTMLElement | null = null;
      if (targetEl) {
        owningCard = targetEl.closest<HTMLElement>(FEED_CARD_SELECTOR);
        if (owningCard) {
          this.markCardDirty(owningCard);
          relevant = true;
        }
        if (targetEl.closest(ARTICLE_CONTAINER_SELECTOR) !== null) {
          this.dirtyAll = true;
          relevant = true;
        }
        if (
          !owningCard &&
          targetEl.closest(XUEQIU_COMMENT_CONTAINER_SELECTOR) !== null
        ) {
          this.dirtyAll = true;
          relevant = true;
        }
        if (targetEl.closest(XUEQIU_TAB_CONTAINER_SELECTOR) !== null) {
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
          if (el.matches(FEED_CARD_SELECTOR)) {
            if (el.isConnected) {
              this.markCardDirty(el);
            }
            relevant = true;
            continue;
          }
          if (el.matches(ARTICLE_CONTAINER_SELECTOR)) {
            this.dirtyAll = true;
            relevant = true;
            continue;
          }
          if (el.matches(XUEQIU_COMMENT_CONTAINER_SELECTOR)) {
            if (!owningCard) {
              this.dirtyAll = true;
            }
            relevant = true;
            continue;
          }
          if (el.matches(XUEQIU_TAB_CONTAINER_SELECTOR)) {
            relevant = true;
            continue;
          }
          if (
            el.matches(XUEQIU_FEED_CONTAINER_SELECTOR) ||
            el.querySelector(XUEQIU_RELEVANT_NODE_SELECTOR) !== null
          ) {
            if (el.isConnected) {
              for (const card of Array.from(
                el.querySelectorAll<HTMLElement>(FEED_CARD_SELECTOR),
              )) {
                this.markCardDirty(card);
              }
              if (el.querySelector(ARTICLE_CONTAINER_SELECTOR) !== null) {
                this.dirtyAll = true;
              }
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

  private resetFeedStateForTabSwitch(): void {
    this.clearFollowUpScans();
    this.resetIncrementalCache();
    this.posts = [];
    this.postsById = new Map();
    this.liveCards.clear();
    try {
      this.win.scrollTo({ top: 0 });
    } catch {
      // Ignore environments where window.scrollTo is unimplemented.
    }
  }

  private scheduleScan(): void {
    if (this.paused) {
      return;
    }
    this.scanRunner.schedule();
  }

  private scheduleRescans(
    delays: number[],
    options?: { card?: HTMLElement; full?: boolean; throttled?: boolean },
  ): void {
    if (this.paused) {
      return;
    }
    for (const delay of delays) {
      const timer = setTimeout(() => {
        this.followUpTimers.delete(timer);
        if (!this.paused) {
          if (options?.card) {
            this.markCardDirty(options.card);
          }
          if (options?.full) {
            this.dirtyAll = true;
          }
          if (options?.throttled) {
            this.scheduleScan();
          } else {
            this.performScan(false);
          }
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

  private detectHomeTabFromLocation(): string | null {
    try {
      const pathname = this.win.location?.pathname || '/';
      if (/^\/(?:today|hots)\/?$/i.test(pathname)) {
        return 'hot';
      }
    } catch {
      // Ignore location access errors.
    }
    return null;
  }

  private discoverTabsFromSelector(
    selector: string,
    origin: string,
    nextEls: Map<string, HTMLElement>,
  ): { tabs: SiteTab[]; activeKey: string | null } {
    const candidates = Array.from(
      this.doc.querySelectorAll<HTMLElement>(selector),
    ).filter((el) => el.closest('#deskcamo-root') === null && !isElementHidden(el));

    const tabs: SiteTab[] = [];
    const seenKeys = new Set<string>();
    let activeKey: string | null = null;

    candidates.forEach((el, idx) => {
      const label = readCleanControlText(el);
      if (!label) {
        return;
      }
      const key = resolveTabKeyFromElement(el, label, idx, origin);
      if (seenKeys.has(key)) {
        return;
      }
      seenKeys.add(key);
      tabs.push({
        key,
        label,
        kind: classifyTabKind(label, key),
      });
      nextEls.set(key, el);
      if (isTabActive(el)) {
        activeKey = key;
      }
    });

    return { tabs, activeKey };
  }

  private readStockTabLabel(symbol: string): string {
    const nameEl = this.doc.querySelector<HTMLElement>(
      '.stock-name, [class*="stock-name"]',
    );
    const rawName = normalizeInlineWhitespace(nameEl?.textContent);
    if (rawName) {
      if (rawName.toUpperCase().includes(symbol)) {
        return rawName;
      }
      return `${rawName} (${symbol})`;
    }
    return `${symbol} · 讨论`;
  }

  private readProfileName(): string {
    const el = this.doc.querySelector<HTMLElement>(
      '[class*="profiles__hd"] [class*="name"], [class*="profiles__info"] [class*="user-name"], [class*="profiles"] h1',
    );
    return normalizeInlineWhitespace(el?.textContent);
  }

  private findVisibleLoadMoreButton(): HTMLElement | null {
    const explicit = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        'a[class*="load-more"], button[class*="load-more"], [class*="home__timeline__more"], [class*="timeline__more"]',
      ),
    ).find(
      (el) => el.closest('#deskcamo-root') === null && !isElementHidden(el),
    );
    if (explicit) {
      return explicit;
    }

    return (
      Array.from(
        this.doc.querySelectorAll<HTMLElement>('a, button, [role="button"]'),
      ).find((el) => {
        if (el.closest('#deskcamo-root') !== null || isElementHidden(el)) {
          return false;
        }
        const text = readCleanControlText(el);
        return text === '加载更多' || text === '查看更多';
      }) ?? null
    );
  }

  private queryFeedCards(forceFull = false): HTMLElement[] {
    const rawCards = Array.from(
      this.doc.querySelectorAll<HTMLElement>(FEED_CARD_SELECTOR),
    );
    const candidateSet = new Set(rawCards);

    return rawCards.filter((card) => {
      if (card.closest('#deskcamo-root') !== null) {
        return false;
      }
      if (
        card.closest('[class*="comment__list"], [class*="timeline__item__comment"]') !==
        null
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
      return !this.isAdCard(card, forceFull);
    });
  }

  private isAdCard(card: HTMLElement, forceFull = false): boolean {
    if (!forceFull && !this.dirtyCards.has(card)) {
      const cached = this.adCardCache.get(card);
      if (cached !== undefined) {
        return cached;
      }
    }
    const result = this.computeIsAdCard(card);
    this.adCardCache.set(card, result);
    return result;
  }

  private computeIsAdCard(card: HTMLElement): boolean {
    if (AD_CLASS_RE.test(card.className ?? '')) {
      return true;
    }
    if (card.hasAttribute('data-ad')) {
      return true;
    }
    const adAttrChild = card.querySelector('[data-ad]');
    if (
      adAttrChild &&
      !isExcludedFromMainPost(adAttrChild, card, true)
    ) {
      return true;
    }
    const badgeCandidates = queryScopedAll(
      card,
      '[class*="timeline__item__info"] span, [class*="timeline__item__hd"] span, [class*="ad-tag"], [class*="ad__tag"], [class*="badge"]',
      true,
    );
    for (const badge of badgeCandidates) {
      if (
        isInsideSubtree(badge, card, /timeline__item__content/i)
      ) {
        continue;
      }
      const text = normalizeInlineWhitespace(badge.textContent);
      if (text === '广告' || text === '推广') {
        return true;
      }
    }
    return false;
  }

  private findLiveCard(postId: string): HTMLElement | null {
    const cached = this.liveCards.get(postId);
    if (cached && cached.isConnected) {
      return cached;
    }

    const route = this.parseRoute();
    if (route.kind === 'article') {
      const container = this.findArticleContainer();
      if (container) {
        this.liveCards.set(postId, container);
      }
      return container;
    }

    const cards = this.queryFeedCards();
    const origin = this.getOrigin();
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i]!;
      const parsed = this.parseTimelineCard(card, i, route, origin);
      if (parsed && parsed.id === postId) {
        this.liveCards.set(postId, card);
        return card;
      }
    }
    return null;
  }

  private findArticleContainer(): HTMLElement | null {
    const containers = Array.from(
      this.doc.querySelectorAll<HTMLElement>(ARTICLE_CONTAINER_SELECTOR),
    ).filter((el) => el.closest('#deskcamo-root') === null);

    const primary = containers.find((el) =>
      /article__container/i.test(el.className ?? ''),
    );
    return primary ?? containers[0] ?? null;
  }

  private findExpandButton(card: HTMLElement): HTMLElement | null {
    const explicit = queryScopedAll(
      card,
      '[class*="timeline__expand__control"]',
      true,
    ).find((el) => !isElementHidden(el));
    if (explicit) {
      return explicit;
    }

    const contentScope = queryScopedFirst(
      card,
      '[class*="timeline__item__content"]',
      true,
    );
    if (!contentScope) {
      return null;
    }
    return (
      Array.from(
        contentScope.querySelectorAll<HTMLElement>('a, button, span, [role="button"]'),
      ).find((el) => {
        if (isElementHidden(el) || isExcludedFromMainPost(el, card, true)) {
          return false;
        }
        const text = readCleanControlText(el);
        return (
          text === '展开' || text === '展开全文' || text === '查看全文'
        );
      }) ?? null
    );
  }

  private findCollapseButton(card: HTMLElement): HTMLElement | null {
    const explicit = queryScopedAll(
      card,
      '[class*="timeline__unfold__control"]',
      true,
    ).find((el) => !isElementHidden(el));
    if (explicit) {
      return explicit;
    }

    const contentScope = queryScopedFirst(
      card,
      '[class*="timeline__item__content"]',
      true,
    );
    if (!contentScope) {
      return null;
    }
    return (
      Array.from(
        contentScope.querySelectorAll<HTMLElement>('a, button, span, [role="button"]'),
      ).find((el) => {
        if (isElementHidden(el) || isExcludedFromMainPost(el, card, true)) {
          return false;
        }
        const text = readCleanControlText(el);
        return text === '收起' || text === '收起全文';
      }) ?? null
    );
  }

  private findFooterControls(
    card: HTMLElement,
    allowDocumentFallback: boolean,
  ): FooterControls {
    let footerEl = queryScopedFirst(
      card,
      '[class*="timeline__item__ft"], [class*="article__ft"], [class*="article__action"], [class*="status__ft"]',
      true,
    );
    if (!footerEl && allowDocumentFallback) {
      footerEl =
        Array.from(
          this.doc.querySelectorAll<HTMLElement>(
            '[class*="article__ft"], [class*="article__action"], [class*="status__ft"]',
          ),
        ).find(
          (el) =>
            el.closest('#deskcamo-root') === null &&
            el.closest('[class*="comment"]') === null,
        ) ?? null;
    }
    if (!footerEl) {
      return { commentBtn: null, likeBtn: null, bookmarkBtn: null };
    }

    const candidateSubContainer = footerEl.querySelector<HTMLElement>(
      '[class*="timeline__item__control"]',
    );
    const controlContainer =
      candidateSubContainer &&
      !candidateSubContainer.matches('a, button, [role="button"]') &&
      candidateSubContainer.querySelector('a, button, [role="button"]') !== null
        ? candidateSubContainer
        : footerEl;

    const rawButtons = Array.from(
      controlContainer.querySelectorAll<HTMLElement>(
        'a, button, [role="button"], span[class*="like-count"], span[class*="retweet-count"]',
      ),
    ).filter((el) => {
      if (
        el.closest(
          '[class*="comment__list"], [class*="timeline__item__comment"], [class*="comment__item"]',
        ) !== null
      ) {
        return false;
      }
      if (allowDocumentFallback) {
        return true;
      }
      return !isExcludedFromMainPost(el, card, true);
    });

    const buttonSet = new Set(rawButtons);
    const controls = rawButtons.filter((el) => {
      let parent = el.parentElement;
      while (parent && parent !== controlContainer) {
        if (buttonSet.has(parent)) {
          return false;
        }
        parent = parent.parentElement;
      }
      return true;
    });

    let commentBtn: HTMLElement | null = null;
    let likeBtn: HTMLElement | null = null;
    let bookmarkBtn: HTMLElement | null = null;
    const roles = controls.map((el) => extractControlRole(el));

    controls.forEach((el, idx) => {
      const role = roles[idx];
      if (role === 'comment' && !commentBtn) {
        commentBtn = el;
      } else if (role === 'like' && !likeBtn) {
        likeBtn = el;
      } else if (role === 'bookmark' && !bookmarkBtn) {
        bookmarkBtn = el;
      }
    });

    // Positional fallback for standard [retweet, comment, like, favorite, report] layout.
    if (controls.length >= 4) {
      if (!commentBtn && roles[1] === null) {
        commentBtn = controls[1] ?? null;
      }
      if (!likeBtn && roles[2] === null) {
        likeBtn = controls[2] ?? null;
      }
      if (!bookmarkBtn && roles[3] === null) {
        bookmarkBtn = controls[3] ?? null;
      }
    }

    return { commentBtn, likeBtn, bookmarkBtn };
  }

  private extractTags(
    scope: HTMLElement,
    title: string | undefined,
    body: string,
    route: RouteInfo,
    excludeForward: boolean,
  ): string[] {
    const tags: string[] = [];
    const seenNormalized = new Set<string>();

    const pushTag = (rawTag: string, symbolKey?: string | null) => {
      const cleaned = normalizeInlineWhitespace(rawTag);
      if (!cleaned || tags.length >= MAX_TAGS_PER_POST) {
        return;
      }
      const key = (symbolKey || cleaned).toUpperCase();
      if (seenNormalized.has(key) || seenNormalized.has(cleaned.toUpperCase())) {
        return;
      }
      seenNormalized.add(key);
      seenNormalized.add(cleaned.toUpperCase());
      tags.push(cleaned);
    };

    const columnTags = queryScopedAll(
      scope,
      '[class*="timeline__tag"], [class*="article__tag"]',
      excludeForward,
    );
    for (const tagEl of columnTags) {
      pushTag(readCleanControlText(tagEl));
    }

    const stockLinks = Array.from(
      scope.querySelectorAll<HTMLAnchorElement>('a[href*="/S/"], a[href*="/s/"]'),
    ).filter(
      (el) =>
        !isExcludedFromMainPost(el, scope, false) &&
        el.closest(
          '[class*="timeline__item__info"], [class*="timeline__item__hd"], [class*="article__author"]',
        ) === null &&
        !/user-name/i.test(el.className ?? ''),
    );

    for (const link of stockLinks) {
      const symbol = extractSymbolFromHref(link.getAttribute('href'));
      const text = normalizeInlineWhitespace(link.textContent);
      const label = text || (symbol ? `$${symbol}` : '');
      if (label) {
        pushTag(label, symbol);
      }
    }

    const combinedText = `${title ?? ''}\n${body}`;
    const dollarMatches = combinedText.match(/\$[^$\n]{1,36}\$/g) ?? [];
    for (const token of dollarMatches) {
      const codeMatch = token.match(/\(([A-Za-z0-9.]+)\)\$$/);
      pushTag(token, codeMatch?.[1]?.toUpperCase() ?? null);
    }

    if (
      route.kind === 'stock' &&
      tags.length < MAX_TAGS_PER_POST &&
      !seenNormalized.has(route.symbol)
    ) {
      const alreadyHasSymbol = tags.some((tag) =>
        tag.toUpperCase().includes(route.symbol),
      );
      if (!alreadyHasSymbol) {
        pushTag(route.symbol, route.symbol);
      }
    }

    return tags;
  }

  private extractMedia(
    scope: HTMLElement,
    origin: string,
    excludeComment = true,
  ): Array<{ type: 'image' | 'video'; url: string; alt?: string }> {
    const media: Array<{ type: 'image' | 'video'; url: string; alt?: string }> =
      [];
    const seenUrls = new Set<string>();

    const imgs = Array.from(scope.querySelectorAll<HTMLImageElement>('img'));
    for (const img of imgs) {
      if (excludeComment && img.closest('[class*="comment"]') !== null) {
        continue;
      }
      const rawSrc =
        img.getAttribute('data-original') ||
        img.getAttribute('data-src') ||
        img.getAttribute('src') ||
        img.src ||
        '';
      const resolved = resolveXueqiuUrl(rawSrc, origin);
      if (
        !rawSrc ||
        isSkippableMediaImage(img, resolved) ||
        isSkippableMediaImage(img, rawSrc) ||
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

    const videos = Array.from(scope.querySelectorAll<HTMLVideoElement>('video'));
    for (const video of videos) {
      if (excludeComment && video.closest('[class*="comment"]') !== null) {
        continue;
      }
      const rawSrc =
        video.getAttribute('poster') ||
        video.getAttribute('src') ||
        video.currentSrc ||
        '';
      if (!rawSrc) {
        continue;
      }
      const resolved = resolveXueqiuUrl(rawSrc, origin);
      if (!resolved || seenUrls.has(resolved)) {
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

  private extractCommentsFromRoot(
    root: ParentNode,
    postId: string,
  ): UnifiedComment[] {
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>(
        '[class*="comment__item"]:not([class*="comment__item__"]), [class*="reply__item"]:not([class*="reply__item__"])',
      ),
    );
    const comments: UnifiedComment[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < nodes.length; i += 1) {
      if (comments.length >= MAX_COMMENTS_PER_POST) {
        break;
      }
      const node = nodes[i]!;
      const isReply = /reply__item/i.test(node.className ?? '');
      const hasParentComment =
        isReply &&
        node.parentElement?.closest(
          '[class*="comment__item"]:not([class*="comment__item__"])',
        ) !== null;

      const commentId =
        node.getAttribute('data-id')?.trim() ||
        node.getAttribute('id')?.trim() ||
        `xq-comment-${postId}-${i + 1}`;
      if (seenIds.has(commentId)) {
        continue;
      }

      const authorEl = this.findCommentAuthorEl(node, isReply);
      const author =
        normalizeInlineWhitespace(authorEl?.textContent) || '雪球用户';

      const bodyRaw = this.extractCommentBodyText(node, isReply);
      if (!bodyRaw) {
        continue;
      }
      const body = isReply || hasParentComment ? `↳ ${bodyRaw}` : bodyRaw;

      const timeEl = this.findCommentScopedEl(
        node,
        '[class*="comment__item__time"], [class*="reply__item__time"], [class*="date-and-source"], [class*="time"], time',
        isReply,
      );
      const publishedAt = cleanPublishedAt(timeEl) || undefined;

      const likeEl = this.findCommentScopedEl(
        node,
        '[class*="comment__item__like"], [class*="reply__item__like"], [class*="like"], button[aria-label*="赞"]',
        isReply,
      );
      const likes = readControlCount(likeEl);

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

  private isInsideNestedReply(el: Element, owner: HTMLElement, isReply: boolean): boolean {
    if (isReply) {
      return false;
    }
    let cur: Element | null = el;
    while (cur && cur !== owner) {
      if (/reply__item|reply__list/i.test(cur.className ?? '')) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  private findCommentScopedEl(
    node: HTMLElement,
    selector: string,
    isReply: boolean,
  ): HTMLElement | null {
    return (
      Array.from(node.querySelectorAll<HTMLElement>(selector)).find(
        (el) => !this.isInsideNestedReply(el, node, isReply),
      ) ?? null
    );
  }

  private findCommentAuthorEl(
    node: HTMLElement,
    isReply: boolean,
  ): HTMLElement | null {
    return this.findCommentScopedEl(
      node,
      '[class*="comment__item__user"] a, [class*="reply__item__user"] a, [class*="user-name"], a[href*="/u/"], a[class*="name"]',
      isReply,
    );
  }

  private extractCommentBodyText(
    node: HTMLElement,
    isReply: boolean,
  ): string {
    const contentSelector = isReply
      ? '[class*="reply__item__content"], [class*="reply__item__text"], [class*="reply__item__bd"]'
      : '[class*="comment__item__content"], [class*="comment__item__text"], [class*="comment__item__bd"], [class*="comment__item__main"] p';

    const contentEl = this.findCommentScopedEl(node, contentSelector, isReply);
    if (contentEl) {
      const text = extractFormattedText(
        contentEl,
        isReply ? '' : '[class*="reply__list"], [class*="reply__item"]',
      );
      if (text) {
        return text;
      }
    }

    const clone = node.cloneNode(true) as HTMLElement;
    if (!isReply) {
      for (const nested of Array.from(
        clone.querySelectorAll('[class*="reply__list"], [class*="reply__item"]'),
      )) {
        nested.remove();
      }
    }
    for (const meta of Array.from(
      clone.querySelectorAll(
        '[class*="user-name"], [class*="time"], [class*="date-and-source"], [class*="like"], [class*="comment__item__hd"], [class*="comment__item__ft"], [class*="reply__item__ft"], button',
      ),
    )) {
      meta.remove();
    }
    return extractFormattedText(clone);
  }

  private extractCardComments(
    card: HTMLElement,
    postId: string,
  ): UnifiedComment[] {
    const inlineContainer = card.querySelector<HTMLElement>(
      '[class*="timeline__item__comment"], [class*="comment__list"]',
    );
    if (!inlineContainer) {
      return [];
    }
    return this.extractCommentsFromRoot(inlineContainer, postId);
  }

  private parseArticleDetail(
    route: Extract<RouteInfo, { kind: 'article' }>,
  ): { el: HTMLElement; post: UnifiedPost } | null {
    const container = this.findArticleContainer();
    if (!container) {
      return null;
    }

    const origin = this.getOrigin();
    const id = `xq-${route.statusId}`;
    const url = `${origin}/${route.userId}/${route.statusId}`;

    const titleEl = container.querySelector<HTMLElement>(
      'h1[class*="article__bd__title"], [class*="article__bd__title"], [class*="article__title"]',
    );
    const title = normalizeInlineWhitespace(titleEl?.textContent) || undefined;

    const authorScope =
      container.querySelector<HTMLElement>('[class*="article__author"]') ??
      this.doc.querySelector<HTMLElement>('[class*="article__author"]') ??
      container;
    const authorEl = authorScope.querySelector<HTMLElement>(
      'a[class*="name"], a[class*="user-name"], [class*="name"], [class*="user-name"]',
    );
    const authorName =
      normalizeInlineWhitespace(authorEl?.textContent) || '雪球用户';
    const authorSymbol = extractSymbolFromHref(authorEl?.getAttribute('href'));

    const timeEl = container.querySelector<HTMLElement>(
      '[class*="article__bd__from"], [class*="article__meta"] [class*="time"], a[class*="date-and-source"], [class*="time"]',
    );
    const publishedAt = cleanPublishedAt(timeEl);

    const detailEl = container.querySelector<HTMLElement>(
      '[class*="article__bd__detail"]',
    );
    let body = detailEl
      ? extractFormattedText(detailEl)
      : extractFormattedText(
          container,
          '[class*="article__bd__title"], [class*="article__title"], [class*="article__bd__from"], [class*="article__author"], [class*="article__ft"], [class*="comment"]',
        );

    if (!body && title) {
      body = title;
    }
    if (!title && !body) {
      return null;
    }

    const tags = this.extractTags(container, title, body, route, false);
    const media = this.extractMedia(detailEl ?? container, origin, true);

    const { commentBtn, likeBtn, bookmarkBtn } = this.findFooterControls(
      container,
      true,
    );
    const isLiked = isControlLiked(likeBtn);
    const isBookmarked = isControlBookmarked(bookmarkBtn);
    this.likedState.set(id, isLiked);
    this.bookmarkedState.set(id, isBookmarked);
    this.expandableState.set(id, false);
    this.expandedState.set(id, false);

    const likes = readControlCount(likeBtn);
    const commentListRoot =
      this.doc.querySelector<HTMLElement>('[class*="comment__list"]') ??
      this.doc;
    const comments = this.extractCommentsFromRoot(commentListRoot, id);
    const replies =
      readControlCount(commentBtn) ??
      (comments.length > 0 ? comments.length : undefined);

    return {
      el: container,
      post: {
        id,
        platform: 'xueqiu',
        tabKey: this.activeTabKey,
        ...(title ? { title } : {}),
        body,
        author: {
          name: authorName,
          ...(authorSymbol ? { handle: `$${authorSymbol}` } : {}),
        },
        publishedAt,
        metrics: {
          ...(likes !== undefined ? { likes } : {}),
          ...(replies !== undefined ? { replies } : {}),
        },
        ...(tags.length > 0 ? { tags } : {}),
        ...(media.length > 0 ? { media } : {}),
        ...(comments.length > 0 ? { comments } : {}),
        url,
        liked: isLiked,
        bookmarked: isBookmarked,
        canExpand: false,
        isExpanded: false,
        canNativeAction: likeBtn !== null || bookmarkBtn !== null,
      },
    };
  }

  private parseTimelineCard(
    card: HTMLElement,
    _index: number,
    route: RouteInfo,
    origin = this.getOrigin(),
  ): UnifiedPost | null {
    const isLiveItem =
      /timeline__live__item|timeline-live/i.test(card.className ?? '') ||
      card.parentElement?.className.includes('timeline-live') === true;

    const dateAnchor = queryScopedFirst(
      card,
      'a[class*="date-and-source"]',
      true,
    ) as HTMLAnchorElement | null;

    const fallbackLink = queryScopedAll(card, 'a[href]', true).find((a) =>
      /\/\d+\/\d+/.test(a.getAttribute('href') ?? ''),
    ) as HTMLAnchorElement | undefined;

    const rawHref =
      dateAnchor?.getAttribute('href') ?? fallbackLink?.getAttribute('href');
    const url = rawHref
      ? resolveXueqiuUrl(rawHref, origin)
      : this.win.location?.href || `${origin}/`;

    const urlIdMatch = url.match(/\/(\d+)\/(\d+)/);
    const dataId =
      dateAnchor?.getAttribute('data-id')?.trim() ||
      card.getAttribute('data-id')?.trim();

    const infoEl = queryScopedFirst(
      card,
      '[class*="timeline__item__info"], [class*="timeline__item__hd"]',
      true,
    );
    const authorEl =
      (infoEl
        ? queryScopedFirst(
            infoEl,
            'a[class*="user-name"], [class*="user-name"]',
            true,
          )
        : null) ??
      queryScopedFirst(card, 'a[class*="user-name"], [class*="user-name"]', true);

    const authorName =
      normalizeInlineWhitespace(authorEl?.textContent) ||
      (isLiveItem ? '7x24 快讯' : '雪球用户');
    const authorSymbol = extractSymbolFromHref(authorEl?.getAttribute('href'));

    const timeEl =
      dateAnchor ??
      queryScopedFirst(
        card,
        '[class*="date-and-source"], [class*="timestamp"], [class*="time"], time',
        true,
      );
    const publishedAt = cleanPublishedAt(timeEl);

    const titleEl = queryScopedFirst(
      card,
      '[class*="timeline__item__title"]',
      true,
    );
    const contentContainer = queryScopedFirst(
      card,
      '[class*="timeline__item__content"]',
      true,
    );

    const headingInContent =
      !titleEl && contentContainer
        ? contentContainer.querySelector<HTMLElement>('h1, h2, h3, h4')
        : null;
    const title =
      normalizeInlineWhitespace((titleEl ?? headingInContent)?.textContent) ||
      undefined;

    let body = '';
    if (contentContainer) {
      const detailEl = Array.from(
        contentContainer.querySelectorAll<HTMLElement>(
          '[class*="content--detail"]',
        ),
      ).find((el) => !isElementHidden(el));
      const descEl = Array.from(
        contentContainer.querySelectorAll<HTMLElement>(
          '[class*="content--description"]',
        ),
      ).find((el) => !isElementHidden(el));

      const chosenContent = detailEl ?? descEl ?? contentContainer;
      body = stripExpandCollapseSuffix(
        extractFormattedText(
          chosenContent,
          chosenContent === contentContainer
            ? '[class*="timeline__item__title"], h2, h3'
            : '',
        ),
      );
    } else if (isLiveItem) {
      const liveTextEl =
        queryScopedFirst(
          card,
          '[class*="timeline__live__item__content"], [class*="live__content"], p',
          true,
        ) ?? card;
      body = stripExpandCollapseSuffix(
        extractFormattedText(
          liveTextEl,
          '[class*="timestamp"], [class*="time"], [class*="timeline__tag"]',
        ),
      );
    }

    const forwardBlock = queryScopedFirst(
      card,
      '[class*="timeline__item__forward"]:not([class*="timeline__item__forward__"])',
      false,
    );
    if (forwardBlock) {
      const fwdAuthorEl = forwardBlock.querySelector<HTMLElement>(
        '[class*="user-name"]',
      );
      const fwdAuthor =
        normalizeInlineWhitespace(fwdAuthorEl?.textContent) || '雪球用户';
      const fwdContentEl =
        forwardBlock.querySelector<HTMLElement>(
          '[class*="timeline__item__forward__content"]',
        ) ??
        Array.from(
          forwardBlock.querySelectorAll<HTMLElement>(
            '[class*="content--detail"], [class*="content--description"]',
          ),
        ).find((el) => !isElementHidden(el)) ??
        forwardBlock;

      const fwdBody = stripExpandCollapseSuffix(
        extractFormattedText(
          fwdContentEl,
          fwdContentEl === forwardBlock
            ? '[class*="user-name"], [class*="timeline__item__ft"]'
            : '',
        ),
      );

      if (fwdBody) {
        if (body) {
          body = `${body}\n\n> @${fwdAuthor}: ${fwdBody}`;
        } else {
          body = `转发 @${fwdAuthor}: ${fwdBody}`;
        }
      }
    }

    if (!body && title) {
      body = title;
    }

    if (!title && !body) {
      return null;
    }

    const id = dataId
      ? `xq-${dataId}`
      : urlIdMatch?.[2]
        ? `xq-${urlIdMatch[2]}`
        : `xq-live-${deterministicHash(`${authorName}|${publishedAt}|${body.slice(0, 120)}`)}`;

    const tags = this.extractTags(card, title, body, route, true);
    const media = this.extractMedia(card, origin, true);

    const { commentBtn, likeBtn, bookmarkBtn } = this.findFooterControls(
      card,
      false,
    );
    const isLiked = isControlLiked(likeBtn);
    const isBookmarked = isControlBookmarked(bookmarkBtn);
    this.likedState.set(id, isLiked);
    this.bookmarkedState.set(id, isBookmarked);

    const likes = readControlCount(likeBtn);
    const replies = readControlCount(commentBtn);

    const canExpand = this.findExpandButton(card) !== null;
    const isExpanded = !canExpand && this.findCollapseButton(card) !== null;
    this.expandableState.set(id, canExpand);
    this.expandedState.set(id, isExpanded);

    const extractedComments = this.extractCardComments(card, id);
    const existingComments = this.postsById.get(id)?.comments;
    const comments =
      extractedComments.length > 0 ? extractedComments : existingComments;

    return {
      id,
      platform: 'xueqiu',
      tabKey: this.activeTabKey,
      ...(title ? { title } : {}),
      body,
      author: {
        name: authorName,
        ...(authorSymbol ? { handle: `$${authorSymbol}` } : {}),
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
      bookmarked: isBookmarked,
      canExpand,
      isExpanded,
      canNativeAction: likeBtn !== null || bookmarkBtn !== null,
    };
  }
}
