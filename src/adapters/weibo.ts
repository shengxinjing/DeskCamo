import { detectSiteFromUrl } from '../config/sites';
import type { PlatformAdapter, SiteTab, UnifiedPost } from '../types';
import { arePostsEqual, createThrottledRunner } from './utils';

const BOARD = '#pl_top_realtimehot';
const HOT_TAB: SiteTab = { key: 'hot', label: '热搜榜', kind: 'hot' };

export function hasWeiboHotBoard(doc: Document): boolean {
  return Boolean(doc.querySelector(BOARD + ' .td-02 a[href*="/weibo?"]'));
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
      for (const row of this.doc.querySelectorAll(BOARD + ' tbody tr')) {
        const link = row.querySelector<HTMLAnchorElement>('.td-02 a[href^="/weibo?"], .td-02 a[href^="https://s.weibo.com/weibo?"]');
        const title = link?.textContent?.trim();
        if (!link || !title) continue;
        const url = new URL(link.getAttribute('href')!, this.win.location.href);
        const topic = url.searchParams.get('q');
        if (url.origin !== 'https://s.weibo.com' || url.pathname !== '/weibo' || !topic) continue;
        const id = 'weibo:' + topic;
        if (this.links.has(id)) continue;
        this.links.set(id, link);
        const rank = row.querySelector('.td-01')?.textContent?.trim();
        const badge = row.querySelector('.td-03')?.textContent?.trim();
        const heat = row.querySelector('.td-02 span')?.textContent?.trim();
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
