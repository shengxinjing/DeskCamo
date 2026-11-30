import { describe, expect, it } from 'vitest';
import { matchesOriginPattern, SITE_IDS } from '../src/config/sites';
import {
  computeRegisteredSitesAndOriginsFromState,
  computeSitesToDisableOnRevoke,
  getAllSitePermissionStatuses,
  getSitePermissionStatus,
  isOriginGranted,
  isUrlOriginGranted,
  originTouchedByRevoked,
} from '../src/core/sitePermissions';
import { DEFAULT_SETTINGS } from '../src/core/storage';

describe('matchesOriginPattern wildcard host support', () => {
  it('supports wildcard host patterns for https and any http/https scheme', () => {
    expect(matchesOriginPattern('https://xueqiu.com/hots', 'https://*/*')).toBe(
      true,
    );
    expect(matchesOriginPattern('http://xueqiu.com/hots', 'https://*/*')).toBe(
      false,
    );
    expect(matchesOriginPattern('http://xueqiu.com/hots', '*://*/*')).toBe(
      true,
    );
    expect(matchesOriginPattern('https://www.zhihu.com/hot', '*://*/*')).toBe(
      true,
    );
    expect(matchesOriginPattern('chrome://extensions', '*://*/*')).toBe(false);
  });

  it('supports subdomain wildcard host patterns alongside exact hosts', () => {
    expect(
      matchesOriginPattern('https://old.reddit.com/r/all', 'https://*.reddit.com/*'),
    ).toBe(true);
    expect(
      matchesOriginPattern('https://reddit.com/r/all', 'https://*.reddit.com/*'),
    ).toBe(true);
    expect(
      matchesOriginPattern('https://notreddit.com/r/all', 'https://*.reddit.com/*'),
    ).toBe(false);
  });
});

describe('sitePermissions shared helpers', () => {
  it('evaluates isOriginGranted and isUrlOriginGranted accurately', () => {
    const granted = ['https://xueqiu.com/*', 'https://*.reddit.com/*'];

    expect(isOriginGranted('https://xueqiu.com/*', granted)).toBe(true);
    expect(isOriginGranted('https://www.xueqiu.com/*', granted)).toBe(false);
    expect(isOriginGranted('https://old.reddit.com/*', granted)).toBe(true);
    expect(isOriginGranted('https://www.zhihu.com/*', ['https://*/*'])).toBe(
      true,
    );

    expect(isUrlOriginGranted('https://xueqiu.com/u/123', granted)).toBe(true);
    expect(isUrlOriginGranted('https://www.xueqiu.com/u/123', granted)).toBe(
      false,
    );
    expect(isUrlOriginGranted('https://old.reddit.com/r/ts', granted)).toBe(
      true,
    );
    expect(isUrlOriginGranted('', granted)).toBe(false);
    expect(isUrlOriginGranted(null, granted)).toBe(false);
    expect(isUrlOriginGranted(undefined, granted)).toBe(false);
  });

  it('computes none, partial, and full statuses for single and all sites', () => {
    const statuses = getAllSitePermissionStatuses([
      'https://xueqiu.com/*',
      'https://www.zhihu.com/*',
    ]);

    expect(Object.keys(statuses)).toEqual([...SITE_IDS]);

    expect(statuses.zhihu).toEqual({
      siteId: 'zhihu',
      state: 'full',
      grantedOrigins: ['https://www.zhihu.com/*'],
      missingOrigins: [],
      hasAnyGranted: true,
      isFullyGranted: true,
    });

    expect(statuses.xueqiu).toEqual({
      siteId: 'xueqiu',
      state: 'partial',
      grantedOrigins: ['https://xueqiu.com/*'],
      missingOrigins: ['https://www.xueqiu.com/*'],
      hasAnyGranted: true,
      isFullyGranted: false,
    });

    expect(statuses.v2ex).toEqual({
      siteId: 'v2ex',
      state: 'none',
      grantedOrigins: [],
      missingOrigins: ['https://www.v2ex.com/*', 'https://v2ex.com/*'],
      hasAnyGranted: false,
      isFullyGranted: false,
    });

    expect(
      getSitePermissionStatus('reddit', ['https://*.reddit.com/*']),
    ).toEqual({
      siteId: 'reddit',
      state: 'full',
      grantedOrigins: [
        'https://www.reddit.com/*',
        'https://old.reddit.com/*',
        'https://reddit.com/*',
      ],
      missingOrigins: [],
      hasAnyGranted: true,
      isFullyGranted: true,
    });
  });

  it('registers only granted origins for enabled sites', () => {
    const enabledSites = {
      ...DEFAULT_SETTINGS.enabledSites,
      v2ex: false,
    };
    const grantedOrigins = [
      'https://xueqiu.com/*',
      'https://www.v2ex.com/*',
      'https://www.zhihu.com/*',
    ];

    const result = computeRegisteredSitesAndOriginsFromState(
      grantedOrigins,
      enabledSites,
    );

    expect(result.sites).toEqual(['zhihu', 'xueqiu']);
    expect(result.origins).toEqual([
      'https://www.zhihu.com/*',
      'https://xueqiu.com/*',
    ]);
  });

  it('handles partial vs full revoke accurately via originTouchedByRevoked and computeSitesToDisableOnRevoke', () => {
    expect(
      originTouchedByRevoked('https://xueqiu.com/*', ['https://xueqiu.com/*']),
    ).toBe(true);
    expect(
      originTouchedByRevoked('https://www.xueqiu.com/*', ['https://xueqiu.com/*']),
    ).toBe(false);
    expect(
      originTouchedByRevoked('https://xueqiu.com/*', ['https://*/*']),
    ).toBe(true);

    // Partial revoke of xueqiu keeps it enabled because www.xueqiu.com remains.
    expect(
      computeSitesToDisableOnRevoke(
        ['https://xueqiu.com/*'],
        ['https://www.xueqiu.com/*', 'https://www.zhihu.com/*'],
      ),
    ).toEqual([]);

    // Full revoke of xueqiu (no remaining origins) disables it.
    expect(
      computeSitesToDisableOnRevoke(
        ['https://xueqiu.com/*'],
        ['https://www.zhihu.com/*'],
      ),
    ).toEqual(['xueqiu']);

    // Wildcard revoke disables all previously touched sites with no remaining grants.
    expect(computeSitesToDisableOnRevoke(['https://*/*'], [])).toEqual([
      ...SITE_IDS,
    ]);
  });
});
