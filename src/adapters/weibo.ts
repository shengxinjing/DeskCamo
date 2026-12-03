import { detectSiteFromUrl } from '../config/sites';
import type { PlatformAdapter, SiteTab, UnifiedPost } from '../types';
import { arePostsEqual, createThrottledRunner } from './utils';

const BOARD = '#pl_top_realtimehot';
const HOT_TAB: SiteTab = { key: 'hot', label: '热搜榜', kind: 'hot' };
const TOPIC_LINK = 'a[href^="/weibo?"], a[href^="https://s.weibo.com/weibo?"], a[href^="//s.weibo.com/weibo?"]';
const DESKTOP_RANK = '[class*="_ranknum_"], img[class*="_ranktop_"], img[src$="/hotRankTop.png"]';

function desktopRows(doc: Document) {
  // HotTopic uses CSS modules. The class hash changes between desktop releases.
  return Array.from(doc.querySelectorAll(DESKTOP_RANK)).flatMap(marker => {
    if (marker.closest('aside, nav, [hidden], [aria-hidden="true"]')) return [];
    const row = marker.closest('[tabindex], [class*="_item_"]');
    return row?.querySelector(TOPIC_LINK) ? [row] : [];
  });
}

function resolveWeiboPageHref(doc: Document, pageHref?: string): string {
  if (pageHref) return pageHref;
  const locHref = doc.defaultView?.location?.href || doc.location?.href || '';
  return locHref.startsWith('https://') ? locHref : 'https://weibo.com/';
}

function extractWeiboTopicLink(
  row: Element,
  classic: boolean,
  pageHref: string,
): { link: HTMLAnchorElement; title: string; url: URL; topic: string } | null {
  const cell = classic ? row.querySelector('.td-02') : row;
  const link = cell?.querySelector<HTMLAnchorElement>(TOPIC_LINK);
  const title = link?.textContent?.trim();
  if (!link || !title) return null;
  const rawHref = link.getAttribute('href');
  if (!rawHref) return null;
  try {
    const url = new URL(rawHref, pageHref);
    const topic = url.searchParams.get('q');
    if (url.origin !== 'https://s.weibo.com' || url.pathname !== '/weibo' || !topic) {
      return null;
    }
    return { link, title, url, topic };
  } catch {
    return null;
  }
}

export function hasWeiboHotBoard(doc: Document, pageHref?: string): boolean {
  const baseHref = resolveWeiboPageHref(doc, pageHref);
  let classic = false;
  try {
    classic = new URL(baseHref).hostname === 's.weibo.com';
  } catch {
    classic = false;
  }
  const rows = classic ? Array.from(doc.querySelectorAll(BOARD + ' tbody tr')) : desktopRows(doc);
  return rows.some((row) => extractWeiboTopicLink(row, classic, baseHref) !== null);
}

export class WeiboHotAdapter implements PlatformAdapter {
  readonly id = 'weibo';
  readonly displayName = '微博热搜';
  readonly mode = 'dom-observer-overlay' as const;
  private links = new Map<string, HTMLAnchorElement>();

  constructor(private doc: Document = document, private win: Window = window) {}

  matches(url: URL) { return detectSiteFromUrl(url.href) === 'weibo'; }
  getTabs() { return [HOT_TAB]; }
  switchTab() {} // The board has one ranking.

  start(onUpdate: (posts: UnifiedPost[]) => void) {
    let previous: UnifiedPost[] = [];
    const scan = () => {
      const posts: UnifiedPost[] = [];
      this.links.clear();
      const pageHref = this.win.location.href;
      const classic = this.win.location.hostname === 's.weibo.com';
      const rows = classic ? this.doc.querySelectorAll(BOARD + ' tbody tr') : desktopRows(this.doc);
      for (const row of rows) {
        const extracted = extractWeiboTopicLink(row, classic, pageHref);
        if (!extracted) continue;
        const { link, title, url, topic } = extracted;
        const id = 'weibo:' + topic;
        if (this.links.has(id)) continue;
        this.links.set(id, link);
        const rank = row.querySelector(classic ? '.td-01' : '[class*="_ranknum_"]')?.textContent?.trim();
        const badge = row.querySelector(classic ? '.td-03' : '.wbpro-icon-search-2')?.textContent?.trim();
        const heat = row.querySelector(classic ? '.td-02 span' : '[class*="_num_"]')?.textContent?.trim();
        posts.push({
          id, title, platform: this.id, tabKey: HOT_TAB.key, body: title,
          author: { name: rank ? '热搜第 ' + rank + ' 名' : '置顶' },
          metrics: heat ? { heat } : {}, tags: badge ? [badge] : [],
          publishedAt: '', url: url.href,
        });
      }
      if (posts.length !== previous.length || posts.some((p, i) => !arePostsEqual(p, previous[i]!))) {
        previous = posts;
        onUpdate(posts);
      }
    };
    scan();
    const runner = createThrottledRunner(scan, 150);
    const observer = new MutationObserver(runner.schedule);
    observer.observe(this.doc.body ?? this.doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['href'] });
    return () => {
      observer.disconnect();
      runner.cancel();
      this.links.clear();
    };
  }

  triggerAction(id: string, action: 'open' | 'like' | 'bookmark') {
    if (action === 'open') this.links.get(id)?.click();
  }
}
