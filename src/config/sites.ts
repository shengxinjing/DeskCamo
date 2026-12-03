import type { SiteId } from '../types';

export interface SiteConfig {
  id: SiteId;
  displayName: string;
  shortName: string;
  hostLabel: string;
  mode: 'css-skin' | 'dom-observer-overlay';
  origins: readonly string[];
  hosts: readonly string[];
  contentMatches?: readonly string[];
  matchesPage: (url: URL) => boolean;
}


export const SITE_REGISTRY: Record<SiteId, SiteConfig> = {
  zhihu: {
    id: 'zhihu',
    displayName: 'zhihu.com',
    shortName: 'zhihu.com',
    hostLabel: '问答流',
    mode: 'dom-observer-overlay',
    origins: ['https://www.zhihu.com/*'],
    hosts: ['www.zhihu.com'],
    matchesPage: ({ pathname }) => pathname === '/' || /^\/(?:follow|hot)\/?$/.test(pathname),
  },
  x: {
    id: 'x',
    displayName: 'x.com',
    shortName: 'x.com',
    hostLabel: '时间线',
    mode: 'dom-observer-overlay',
    origins: ['https://x.com/*', 'https://twitter.com/*'],
    hosts: ['x.com', 'twitter.com'],
    matchesPage: ({ pathname }) => /^\/(?:home|explore(?:\/tabs\/(?:for-you|trending|news|sports|entertainment))?|i\/history|i\/lists(?:\/\d+)?|[A-Za-z0-9_]+\/lists)\/?$/.test(pathname),
  },
  reddit: {
    id: 'reddit',
    displayName: 'reddit.com',
    shortName: 'reddit.com',
    hostLabel: '社区帖子',
    mode: 'dom-observer-overlay',
    origins: [
      'https://www.reddit.com/*',
      'https://old.reddit.com/*',
      'https://reddit.com/*',
    ],
    hosts: ['www.reddit.com', 'old.reddit.com', 'reddit.com'],
    matchesPage: ({ pathname }) => pathname === '/'
      || /^\/(?:best|hot|new|top|rising)\/?$/i.test(pathname)
      || /^\/r\/(?!u_)[a-z0-9_]+(?:\/(?:best|hot|new|top|rising))?\/?$/i.test(pathname),
  },
  v2ex: {
    id: 'v2ex',
    displayName: 'v2ex.com',
    shortName: 'v2ex.com',
    hostLabel: '技术论坛',
    mode: 'dom-observer-overlay',
    origins: ['https://www.v2ex.com/*', 'https://v2ex.com/*'],
    hosts: ['www.v2ex.com', 'v2ex.com'],
    matchesPage: ({ pathname }) => pathname === '/' || /^\/(?:recent|go\/[\w-]+)\/?$/.test(pathname),
  },
  xueqiu: {
    id: 'xueqiu',
    displayName: 'xueqiu.com',
    shortName: 'xueqiu.com',
    hostLabel: '投资社区',
    mode: 'dom-observer-overlay',
    origins: ['https://xueqiu.com/*', 'https://www.xueqiu.com/*'],
    hosts: ['xueqiu.com', 'www.xueqiu.com'],
    matchesPage: ({ pathname }) => pathname === '/' || /^\/(?:today|hots)\/?$/.test(pathname),
  },
  binance: {
    id: 'binance',
    displayName: 'binance.com/square',
    shortName: 'binance.com/square',
    hostLabel: '币安广场',
    mode: 'dom-observer-overlay',
    origins: ['https://www.binance.com/*'],
    hosts: ['www.binance.com'],
    contentMatches: [
      'https://www.binance.com/square',
      'https://www.binance.com/square?*',
      'https://www.binance.com/square/*',
      'https://www.binance.com/*/square',
      'https://www.binance.com/*/square?*',
      'https://www.binance.com/*/square/*',
    ],
    matchesPage: ({ pathname }) => /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?square(?:\/hashtag\/[^/]+)?\/?$/.test(pathname),
  },
  weibo: {
    id: 'weibo',
    displayName: '微博热搜',
    shortName: '微博热搜',
    hostLabel: '主站热搜 / 搜索热搜榜',
    mode: 'dom-observer-overlay',
    origins: ['https://s.weibo.com/*', 'https://weibo.com/*', 'https://www.weibo.com/*'],
    hosts: ['s.weibo.com', 'weibo.com', 'www.weibo.com'],
    contentMatches: [
      'https://s.weibo.com/top/summary', 'https://s.weibo.com/top/summary?*', 'https://s.weibo.com/top/summary/*',
      'https://weibo.com/*', 'https://www.weibo.com/*',
    ],
    matchesPage: url => url.hostname === 's.weibo.com'
      ? /^\/top\/summary\/?$/.test(url.pathname)
      : /^\/hot\/search\/?$/.test(url.pathname)
        || (/^\/newlogin\/?$/.test(url.pathname) && url.searchParams.get('tabtype') === 'search'),
  },
};

export const SITE_IDS: readonly SiteId[] = ['zhihu', 'x', 'reddit', 'v2ex', 'xueqiu', 'binance', 'weibo'] as const;

export const ALL_SITE_ORIGINS: readonly string[] = SITE_IDS.flatMap(
  (siteId) => SITE_REGISTRY[siteId].origins,
);

export const ALL_CONTENT_MATCHES: readonly string[] = SITE_IDS.flatMap(
  (siteId) => SITE_REGISTRY[siteId].contentMatches ?? SITE_REGISTRY[siteId].origins,
);

export function getSiteConfig(siteId: SiteId): SiteConfig {
  return SITE_REGISTRY[siteId];
}

export function getSiteOrigins(siteId: SiteId): string[] {
  return [...SITE_REGISTRY[siteId].origins];
}

export function detectSiteFromUrl(url: string, { watchNavigation = false } = {}): SiteId | null {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    for (const siteId of SITE_IDS) {
      const { hosts, matchesPage } = SITE_REGISTRY[siteId];
      if (hosts.includes(hostname) && (watchNavigation || matchesPage(parsed))) {
        return siteId;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function matchesOriginPattern(url: string, pattern: string): boolean {
  if (!url || !pattern) {
    return false;
  }
  try {
    const parsedUrl = new URL(url);
    const match = pattern.trim().match(/^(\*|https?):\/\/([^/]+)(\/.*)?$/i);
    if (!match || !match[1] || !match[2]) {
      return false;
    }

    const patternScheme = match[1].toLowerCase();
    const patternHost = match[2].toLowerCase();
    const patternPath = match[3] ?? '/*';

    if (patternScheme === '*') {
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return false;
      }
    } else if (parsedUrl.protocol !== `${patternScheme}:`) {
      return false;
    }

    const urlHost = parsedUrl.hostname.toLowerCase();
    if (patternHost === '*') {
      if (!urlHost) {
        return false;
      }
    } else if (patternHost.startsWith('*.')) {
      const baseHost = patternHost.slice(2);
      if (!baseHost || (urlHost !== baseHost && !urlHost.endsWith(`.${baseHost}`))) {
        return false;
      }
    } else if (urlHost !== patternHost) {
      return false;
    }

    if (patternPath === '/*' || patternPath === '/') {
      return true;
    }

    const urlPath = parsedUrl.pathname || '/';
    if (patternPath.endsWith('*')) {
      const prefix = patternPath.slice(0, -1);
      return urlPath.startsWith(prefix);
    }
    return urlPath === patternPath;
  } catch {
    return false;
  }
}
