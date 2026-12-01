import type { PlatformAdapter, SiteId } from '../types';
import { BinanceSquareAdapter } from './binance';
import { RedditAdapter } from './reddit';
import { V2exAdapter } from './v2ex';
import { WeiboHotAdapter } from './weibo';
import { XAdapter } from './x';
import { XueqiuAdapter } from './xueqiu';
import { ZhihuAdapter } from './zhihu';

export function createAdapterForSite(
  siteId: SiteId,
  doc: Document = document,
  win: Window = window,
): PlatformAdapter {
  switch (siteId) {
    case 'x':
      return new XAdapter(doc, win);
    case 'weibo':
      return new WeiboHotAdapter(doc, win);
    case 'zhihu':
      return new ZhihuAdapter(doc, win);
    case 'reddit':
      return new RedditAdapter(doc, win);
    case 'v2ex':
      return new V2exAdapter(doc, win);
    case 'xueqiu':
      return new XueqiuAdapter(doc, win);
    case 'binance':
      return new BinanceSquareAdapter(doc, win);
  }
}

export { RedditAdapter } from './reddit';
export { V2exAdapter } from './v2ex';
export { XAdapter } from './x';
export { XueqiuAdapter } from './xueqiu';
export { ZhihuAdapter } from './zhihu';
