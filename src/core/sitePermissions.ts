import {
  matchesOriginPattern,
  SITE_IDS,
  SITE_REGISTRY,
} from '../config/sites';
import type { SiteId } from '../types';

export type SitePermissionState = 'none' | 'partial' | 'full';

export interface SitePermissionStatus {
  siteId: SiteId;
  state: SitePermissionState;
  grantedOrigins: string[];
  missingOrigins: string[];
  hasAnyGranted: boolean;
  isFullyGranted: boolean;
}

/**
 * Checks whether a single configured site origin pattern (e.g. `https://xueqiu.com/*`)
 * is covered by the currently granted extension origin patterns.
 */
export function isOriginGranted(
  siteOrigin: string,
  grantedOrigins: readonly string[],
): boolean {
  if (grantedOrigins.includes(siteOrigin)) {
    return true;
  }
  const siteBaseUrl = siteOrigin.replace(/\*$/, '');
  return grantedOrigins.some((pattern) =>
    matchesOriginPattern(siteBaseUrl, pattern),
  );
}

/**
 * Checks whether a concrete page URL is covered by at least one granted origin pattern.
 */
export function isUrlOriginGranted(
  url: string | null | undefined,
  grantedOrigins: readonly string[],
): boolean {
  if (!url) {
    return false;
  }
  return grantedOrigins.some((pattern) => matchesOriginPattern(url, pattern));
}

/**
 * Computes the permission status (`none`, `partial`, `full`) for a single site.
 */
export function getSitePermissionStatus(
  siteId: SiteId,
  grantedOrigins: readonly string[],
): SitePermissionStatus {
  const configuredOrigins = SITE_REGISTRY[siteId].origins;
  const coveredOrigins: string[] = [];
  const missingOrigins: string[] = [];

  for (const origin of configuredOrigins) {
    if (isOriginGranted(origin, grantedOrigins)) {
      coveredOrigins.push(origin);
    } else {
      missingOrigins.push(origin);
    }
  }

  const hasAnyGranted = coveredOrigins.length > 0;
  const isFullyGranted = missingOrigins.length === 0 && hasAnyGranted;
  const state: SitePermissionState = !hasAnyGranted
    ? 'none'
    : isFullyGranted
      ? 'full'
      : 'partial';

  return {
    siteId,
    state,
    grantedOrigins: coveredOrigins,
    missingOrigins,
    hasAnyGranted,
    isFullyGranted,
  };
}

/**
 * Computes permission statuses for every registered site.
 */
export function getAllSitePermissionStatuses(
  grantedOrigins: readonly string[],
): Record<SiteId, SitePermissionStatus> {
  return SITE_IDS.reduce((acc, siteId) => {
    acc[siteId] = getSitePermissionStatus(siteId, grantedOrigins);
    return acc;
  }, {} as Record<SiteId, SitePermissionStatus>);
}

/**
 * Computes the active site IDs and origin patterns to register for dynamic content scripts.
 */
export function computeRegisteredSitesAndOriginsFromState(
  grantedOrigins: readonly string[],
  enabledSites: Record<SiteId, boolean>,
): { sites: SiteId[]; origins: string[] } {
  const sites: SiteId[] = [];
  const origins: string[] = [];

  for (const siteId of SITE_IDS) {
    if (!enabledSites[siteId]) {
      continue;
    }
    const status = getSitePermissionStatus(siteId, grantedOrigins);
    if (status.hasAnyGranted) {
      sites.push(siteId);
      origins.push(...status.grantedOrigins);
    }
  }

  return { sites, origins };
}

/**
 * Checks whether a configured site origin pattern overlaps with any revoked origin pattern.
 */
export function originTouchedByRevoked(
  siteOrigin: string,
  revokedOrigins: readonly string[],
): boolean {
  if (revokedOrigins.includes(siteOrigin)) {
    return true;
  }
  const siteBaseUrl = siteOrigin.replace(/\*$/, '');
  return revokedOrigins.some((pattern) => {
    const patternBaseUrl = pattern.replace(/\*$/, '');
    return (
      matchesOriginPattern(siteBaseUrl, pattern) ||
      matchesOriginPattern(patternBaseUrl, siteOrigin)
    );
  });
}

/**
 * Returns site IDs whose configured origins were touched by `revokedOrigins`
 * and no longer have any remaining granted origin.
 */
export function computeSitesToDisableOnRevoke(
  revokedOrigins: readonly string[],
  remainingOrigins: readonly string[],
): SiteId[] {
  if (revokedOrigins.length === 0) {
    return [];
  }
  const sitesToDisable: SiteId[] = [];
  for (const siteId of SITE_IDS) {
    const siteOrigins = SITE_REGISTRY[siteId].origins;
    const touched = siteOrigins.some((origin) =>
      originTouchedByRevoked(origin, revokedOrigins),
    );
    const status = getSitePermissionStatus(siteId, remainingOrigins);
    if (touched && !status.hasAnyGranted) {
      sitesToDisable.push(siteId);
    }
  }
  return sitesToDisable;
}
