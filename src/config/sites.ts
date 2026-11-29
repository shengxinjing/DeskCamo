import type { SiteId } from '../types';

export interface SiteConfig {
  id: SiteId;
  displayName: string;
  shortName: string;
  hostLabel: string;
  mode: 'css-skin' | 'dom-observer-overlay';
  origins: readonly string[];
  hosts: readonly string[];
}

export const SITE_REGISTRY: Record<SiteId, SiteConfig> = {
  zhihu: {
    id: 'zhihu',
    displayName: '知乎',
    shortName: 'Zhihu',
    hostLabel: 'zhihu.com',
    mode: 'css-skin',
    origins: ['https://www.zhihu.com/*', 'https://zhuanlan.zhihu.com/*'],
    hosts: ['www.zhihu.com', 'zhuanlan.zhihu.com'],
  },
  x: {
    id: 'x',
    displayName: 'X / Twitter',
    shortName: 'X',
    hostLabel: 'x.com',
    mode: 'dom-observer-overlay',
    origins: ['https://x.com/*', 'https://twitter.com/*'],
    hosts: ['x.com', 'twitter.com'],
  },
};

export const SITE_IDS: readonly SiteId[] = ['zhihu', 'x'] as const;

export const ALL_SITE_ORIGINS: readonly string[] = SITE_IDS.flatMap(
  (siteId) => SITE_REGISTRY[siteId].origins,
);

export function getSiteConfig(siteId: SiteId): SiteConfig {
  return SITE_REGISTRY[siteId];
}

export function getSiteOrigins(siteId: SiteId): string[] {
  return [...SITE_REGISTRY[siteId].origins];
}

export function detectSiteFromUrl(url: string): SiteId | null {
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
      if (SITE_REGISTRY[siteId].hosts.includes(hostname)) {
        return siteId;
      }
    }
    return null;
  } catch {
    return null;
  }
}
