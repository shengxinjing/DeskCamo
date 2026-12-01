import { detectSiteFromUrl, getSiteConfig } from '../config/sites';
import {
  buildRawOriginalPostUrl,
  isDirectPlayableVideoUrl,
  isRenderableImageUrl,
} from '../core/mediaUtils';
import type {
  PlatformAdapter,
  SiteTab,
  UnifiedMediaItem,
  UnifiedPost,
} from '../types';
import {
  arePostsEqual,
  createThrottledRunner,
  isDeskCamoOnlyMutation,
  parseMetricCount,
  VideoMuteGuard,
} from './utils';

const MAIN_SELECTOR =
  '.feed-layout-widget-content, .feed-layout-widget-main, main, [role="main"]';
const OUTSIDE_FEED_SELECTOR =
  'aside, [role="complementary"], .feed-layout-widget-sidebar, [hidden], [aria-hidden="true"]';
const CARD_SELECTOR = [
  'article', '[data-post-id]', '[data-testid="post-card"]',
  '.feed-card', '.feed-item', '.post-card',
].join(', ');
const BODY_SELECTOR = [
  '[data-testid="post-content"]', '[itemprop="articleBody"]',
  '.feed-card-content', '.post-content', '.article-content',
].join(', ');
const POST_LINK_SELECTOR = 'a[href*="/square/post/"]';
const AUTHOR_SELECTOR = 'a[href*="/square/profile/"], [itemprop="author"]';
const TAB_SELECTOR = '[role="tab"], .bn-tab';
const LIKE_SELECTOR =
  '[data-testid="like-button"], [aria-label="Like" i], [aria-label="Unlike" i], [aria-label="点赞"], [aria-label="取消点赞"], .feed-card-like';
const BOOKMARK_SELECTOR =
  '[data-testid="bookmark-button"], [aria-label="Bookmark" i], [aria-label="Remove bookmark" i], [aria-label="收藏"], [aria-label="取消收藏"]';
const REPLY_SELECTOR =
  '[data-testid="comment-button"], [aria-label="Comment" i], [aria-label="评论"], .feed-card-comment';
const VIEWS_SELECTOR = '[data-testid="view-count"], .feed-card-views';
const DEFAULT_TAB: SiteTab = { key: 'feed', label: 'Feed', kind: 'feed' };

function text(node: HTMLElement | null): string {
  return (node?.innerText || node?.textContent || '').trim();
}

function postIdFromPath(path: string): string | undefined {
  return path.match(/\/square\/post\/(\d+)\/?$/)?.[1];
}

function localPostUrl(anchor: HTMLAnchorElement, pageUrl: URL): URL | null {
  try {
    const url = new URL(anchor.getAttribute('href') ?? '', pageUrl);
    return url.origin === pageUrl.origin && detectSiteFromUrl(url.href) === 'binance'
      && postIdFromPath(url.pathname) ? url : null;
  } catch {
    return null;
  }
}

function feedRoot(doc: Document): ParentNode {
  return doc.querySelector('.feed-layout-widget-content, .feed-layout-widget-main')
    ?? doc.querySelector('main, [role="main"]')
    ?? doc;
}

function findLinkedCard(anchor: HTMLAnchorElement, root: ParentNode): HTMLElement {
  const explicit = anchor.closest<HTMLElement>(CARD_SELECTOR);
  if (explicit && root.contains(explicit)) {
    return explicit;
  }

  let candidate = anchor.parentElement;
  while (candidate && candidate !== root && !candidate.matches(MAIN_SELECTOR)) {
    const otherPosts = Array.from(candidate.querySelectorAll(POST_LINK_SELECTOR)).some(
      (link) => link.getAttribute('href') !== anchor.getAttribute('href'),
    );
    if (otherPosts) {
      break;
    }
    if (candidate.querySelector(AUTHOR_SELECTOR) && candidate.children.length > 1) {
      return candidate;
    }
    candidate = candidate.parentElement;
  }
  return anchor;
}

function mediaUrl(raw: string | null | undefined, pageUrl: URL): string {
  if (!raw) {
    return '';
  }
  try {
    return new URL(raw, pageUrl).href;
  } catch {
    return '';
  }
}

function readMedia(root: HTMLElement, pageUrl: URL): UnifiedMediaItem[] {
  const media: UnifiedMediaItem[] = [];
  const seenImages = new Set<string>();
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
    if (img.closest(OUTSIDE_FEED_SELECTOR) || img.closest(AUTHOR_SELECTOR)
      || img.closest('[class*="avatar" i], [class*="emoji" i], [class*="badge" i]')) {
      continue;
    }

    const url = mediaUrl(img.dataset.src || img.currentSrc || img.getAttribute('src'), pageUrl);
    if (isRenderableImageUrl(url) && !seenImages.has(url)) {
      media.push({ type: 'image', url, alt: img.alt || undefined });
      seenImages.add(url);
    }
  }
  for (const video of root.querySelectorAll('video')) {
    if (video.closest(OUTSIDE_FEED_SELECTOR)) {
      continue;
    }
    const poster = mediaUrl(video.getAttribute('poster'), pageUrl);
    const source = mediaUrl(
      video.currentSrc || video.getAttribute('src') || video.querySelector('source')?.getAttribute('src'),
      pageUrl,
    );
    media.push({
      type: 'video',
      url: isRenderableImageUrl(poster) ? poster : '',
      playableUrl: isDirectPlayableVideoUrl(source) ? source : undefined,
    });
  }
  return media;
}

function readCount(el: HTMLElement | null): number | undefined {
  return parseMetricCount(el?.dataset.count || text(el) || el?.getAttribute('aria-label'));
}

function isPressed(el: HTMLElement | null): boolean {
  return el?.getAttribute('aria-pressed') === 'true'
    || /^(Unlike|Remove bookmark|取消点赞|取消收藏)$/i.test(el?.getAttribute('aria-label') ?? '');
}

export function hasBinanceSquareContent(doc: Document): boolean {
  const root = feedRoot(doc);
  return Array.from(root.querySelectorAll(`${POST_LINK_SELECTOR}, ${BODY_SELECTOR}, [data-post-id]`))
    .some((node) => !node.closest(OUTSIDE_FEED_SELECTOR));
}

export class BinanceSquareAdapter implements PlatformAdapter {
  readonly id = 'binance';
  readonly displayName = getSiteConfig(this.id).displayName;
  readonly mode = 'dom-observer-overlay';
  private cards = new Map<string, HTMLElement>();
  private posts: UnifiedPost[] = [];
  private tabs: SiteTab[] = [DEFAULT_TAB];
  private tabElements = new Map<string, HTMLElement>();
  private activeTabKey = DEFAULT_TAB.key;
  private tabListeners = new Set<(tabs: SiteTab[], active: string) => void>();
  private onUpdate: ((posts: UnifiedPost[]) => void) | null = null;
  private paused = false;
  private lastLoadMoreAt = 0;
  private videoGuard = new VideoMuteGuard();
  private runner = createThrottledRunner(() => this.scan(), 240);

  constructor(
    private doc: Document = document,
    private win: Window = window,
  ) {}

  matches(url: URL): boolean {
    return detectSiteFromUrl(url.href) === this.id;
  }

  getTabs(): SiteTab[] {
    return this.tabs;
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  subscribeTabs(cb: (tabs: SiteTab[], active: string) => void): () => void {
    this.tabListeners.add(cb);
    cb(this.tabs, this.activeTabKey);
    return () => this.tabListeners.delete(cb);
  }

  switchTab(tabKey: string): void {
    const element = this.tabElements.get(tabKey);
    if (element?.isConnected) {
      element.click();
      this.runner.schedule();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdate = onUpdate;
    const observer = new MutationObserver((records) => {
      if (!this.paused && !isDeskCamoOnlyMutation(records)) {
        this.runner.schedule();
      }
    });
    observer.observe(this.doc.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-selected', 'aria-current', 'aria-pressed', 'aria-label',
        'aria-hidden', 'class', 'hidden', 'href', 'data-count', 'src', 'poster'],
    });
    this.doc.addEventListener('play', this.stopNativeVideo, true);
    this.scan();
    this.runner.markRun();

    return () => {
      observer.disconnect();
      this.doc.removeEventListener('play', this.stopNativeVideo, true);
      this.runner.cancel();
      this.videoGuard.restoreAll();
      this.onUpdate = null;
      this.posts = [];
      this.cards.clear();
      this.tabElements.clear();
      this.lastLoadMoreAt = 0;
    };
  }

  notifyUrlChange(): void {
    this.lastLoadMoreAt = 0;
    if (!this.paused) {
      this.runner.schedule();
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.runner.cancel();
    } else if (this.onUpdate) {
      this.runner.schedule();
    }
  }

  loadMore(): void {
    const path = this.win.location.pathname;
    const now = Date.now();
    if (this.paused || postIdFromPath(path) || now - this.lastLoadMoreAt < 450) {
      return;
    }
    this.lastLoadMoreAt = now;
    const lastPost = this.posts.at(-1);
    const lastCard = lastPost ? this.cards.get(lastPost.id) : null;
    for (let parent = lastCard?.parentElement; parent && parent !== this.doc.body; parent = parent.parentElement) {
      if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(this.win.getComputedStyle(parent).overflowY)) {
        parent.scrollBy({ top: parent.clientHeight * 0.9 });
        return;
      }
    }
    this.win.scrollBy({ top: this.win.innerHeight * 0.9 });
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const post = this.posts.find(({ id }) => id === postId);
    if (!post) {
      return;
    }
    if (action === 'open') {
      this.win.open(buildRawOriginalPostUrl(post.url) ?? post.url, '_blank', 'noopener,noreferrer');
      return;
    }
    const card = this.cards.get(postId);
    if (!card?.isConnected) {
      return;
    }
    const pageUrl = new URL(this.win.location.href);
    const postLink = card.matches(POST_LINK_SELECTOR)
      ? (card as HTMLAnchorElement)
      : card.querySelector<HTMLAnchorElement>(POST_LINK_SELECTOR);
    const linkUrl = postLink ? localPostUrl(postLink, pageUrl) : null;
    const liveId = card.dataset.postId
      || postIdFromPath(pageUrl.pathname)
      || postIdFromPath(linkUrl?.pathname ?? '');
    if (postId === `binance-${liveId}`) {
      card.querySelector<HTMLElement>(action === 'like' ? LIKE_SELECTOR : BOOKMARK_SELECTOR)?.click();
      this.runner.schedule();
    }
  }

  private stopNativeVideo = (event: Event): void => {
    if (event.target instanceof HTMLVideoElement && !event.target.paused) {
      this.videoGuard.muteAndPause(feedRoot(this.doc));
    }
  };

  private updateTabs(root: ParentNode, detail: boolean): void {
    const options = new Map<string, { tab: SiteTab; element: HTMLElement }>();
    if (!detail) {
      for (const element of root.querySelectorAll<HTMLElement>(TAB_SELECTOR)) {
        const label = text(element);
        if (!label || label.length > 40 || element.closest(`${OUTSIDE_FEED_SELECTOR}, ${CARD_SELECTOR}`)) {
          continue;
        }
        const key = label.toLowerCase();
        options.set(key, { tab: { key, label, kind: 'feed' }, element });
      }
    }
    const entries = Array.from(options.values());
    this.tabElements = new Map(entries.map(({ tab, element }) => [tab.key, element]));
    const active = entries.find(({ element }) =>
      element.matches('[aria-selected="true"], [aria-current="page"], .active, .selected, .bn-tab__active'),
    )?.tab.key ?? (options.has(this.activeTabKey) ? this.activeTabKey : entries[0]?.tab.key ?? DEFAULT_TAB.key);
    const tabs = entries.length ? entries.map(({ tab }) => tab) : [DEFAULT_TAB];
    if (active !== this.activeTabKey || tabs.length !== this.tabs.length
      || tabs.some((tab, index) => tab.label !== this.tabs[index]?.label)) {
      this.activeTabKey = active;
      this.tabs = tabs;
      for (const cb of this.tabListeners) {
        cb(tabs, active);
      }
    }
  }

  private scan(): void {
    if (this.paused || !this.onUpdate) {
      return;
    }
    const pageUrl = new URL(this.win.location.href);
    const root = feedRoot(this.doc);
    const detailId = postIdFromPath(pageUrl.pathname);
    this.updateTabs(root, Boolean(detailId));
    const targets = new Map<HTMLElement, { url: URL; link?: HTMLAnchorElement }>();
    const squarePath = pageUrl.pathname.split('/square')[0] + '/square';

    if (detailId) {
      const detail = root.querySelector<HTMLElement>(BODY_SELECTOR);
      if (detail && !detail.closest(OUTSIDE_FEED_SELECTOR)) {
        const detailCard = detail.closest<HTMLElement>(CARD_SELECTOR)
          ?? detail.closest<HTMLElement>(MAIN_SELECTOR)
          ?? detail;
        targets.set(detailCard, { url: pageUrl });
      }
    } else {
      for (const link of root.querySelectorAll<HTMLAnchorElement>(POST_LINK_SELECTOR)) {
        const url = localPostUrl(link, pageUrl);
        if (!url || link.closest(OUTSIDE_FEED_SELECTOR)) {
          continue;
        }
        const card = findLinkedCard(link, root);
        if (!targets.has(card)) {
          targets.set(card, { url, link });
        }
      }
      for (const card of root.querySelectorAll<HTMLElement>('[data-post-id]')) {
        const id = card.dataset.postId;
        if (id && /^\d+$/.test(id) && !targets.has(card) && !card.closest(OUTSIDE_FEED_SELECTOR)) {
          targets.set(card, { url: new URL(`${squarePath}/post/${id}`, pageUrl) });
        }
      }
    }

    const posts: UnifiedPost[] = [];
    const orderedTargets = Array.from(targets).sort(([a], [b]) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1,
    );
    this.cards.clear();
    for (const [card, { url, link }] of orderedTargets) {
      const id = `binance-${postIdFromPath(url.pathname)}`;
      if (this.cards.has(id)) {
        continue;
      }
      const heading = card.querySelector<HTMLElement>('h1, h2, h3, [itemprop="headline"]');
      const content = card.querySelector<HTMLElement>(BODY_SELECTOR)
        ?? link ?? card.querySelector<HTMLElement>('p') ?? heading;
      const title = text(heading);
      const body = text(content);
      const media = readMedia(content ?? card, pageUrl);
      if (content !== card && !media.length) {
        media.push(...readMedia(card, pageUrl));
      }
      if (!body && !title && !media.length) {
        continue;
      }
      const author = Array.from(card.querySelectorAll<HTMLElement>(AUTHOR_SELECTOR))
        .map(text).find(Boolean);
      const time = card.querySelector<HTMLElement>('time, [data-testid="post-time"], .feed-card-time');
      const like = card.querySelector<HTMLElement>(LIKE_SELECTOR);
      const bookmark = card.querySelector<HTMLElement>(BOOKMARK_SELECTOR);
      this.cards.set(id, card);
      posts.push({
        id, platform: this.id, tabKey: this.activeTabKey, body: body || title,
        title: title || undefined,
        author: { name: author ?? this.displayName },
        publishedAt: text(time) || time?.getAttribute('datetime') || '',
        metrics: {
          likes: readCount(like),
          replies: readCount(card.querySelector<HTMLElement>(REPLY_SELECTOR)),
          views: readCount(card.querySelector<HTMLElement>(VIEWS_SELECTOR)),
        },
        ...(media.length ? { media } : {}),
        url: url.href,
        liked: isPressed(like),
        bookmarked: isPressed(bookmark),
      });
    }
    this.videoGuard.muteAndPause(root);
    if (posts.length !== this.posts.length
      || posts.some((post, index) => !arePostsEqual(post, this.posts[index]!))) {
      this.posts = posts;
      this.onUpdate(posts);
    }
  }
}
