import { SITE_IDS } from '../config/sites';
import { hasRawViewBypass } from './mediaUtils';
import { isPagePaused } from './storage';
import type { DeskCamoSettings, SiteId, SkinMode } from '../types';

export const PRECLOAK_STYLE_ID = 'deskcamo-precloak';
export const PRECLOAK_ATTR = 'data-deskcamo-precloak';
export const PRECLOAK_STORAGE_KEY = 'deskcamo:precloak:v1';

const PRECLOAK_SAFETY_TIMEOUT_MS = 1500;

export interface PreCloakHint {
  siteId: SiteId;
  enabled: boolean;
  skin: SkinMode;
  pausedPages: string[];
}

function getBackgroundForSkin(skin: SkinMode): string {
  return skin === 'sheet' ? '#f8fafc' : '#1e1e1e';
}

export function readPreCloakHint(win: Window): PreCloakHint | null {
  try {
    const raw = win.sessionStorage?.getItem(PRECLOAK_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PreCloakHint>;
    if (
      typeof parsed.siteId !== 'string' ||
      !(SITE_IDS as readonly string[]).includes(parsed.siteId as string) ||
      typeof parsed.enabled !== 'boolean' ||
      (parsed.skin !== 'ide' && parsed.skin !== 'sheet')
    ) {
      return null;
    }
    return {
      siteId: parsed.siteId,
      enabled: parsed.enabled,
      skin: parsed.skin,
      pausedPages: Array.isArray(parsed.pausedPages)
        ? parsed.pausedPages.filter((u): u is string => typeof u === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

export function savePreCloakHint(
  win: Window,
  siteId: SiteId,
  settings: DeskCamoSettings,
): void {
  try {
    const currentOrigin = win.location?.origin?.toLowerCase() ?? '';
    const sameOriginPausedPages = currentOrigin
      ? settings.pausedPages.filter((entry) => {
          try {
            return new URL(entry).origin.toLowerCase() === currentOrigin;
          } catch {
            return false;
          }
        })
      : [];
    const hint: PreCloakHint = {
      siteId,
      enabled: Boolean(settings.enabledSites[siteId]),
      skin: settings.skin,
      pausedPages: sameOriginPausedPages,
    };
    win.sessionStorage?.setItem(PRECLOAK_STORAGE_KEY, JSON.stringify(hint));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

/**
 * Synchronously cloaks the host <body> at document_start before first paint
 * so full-page navigations and reloads never flash the unstyled host page.
 * Returns an idempotent cleanup callback; also self-clears on a safety timer.
 */
export function applyPreCloakIfNeeded(
  doc: Document,
  win: Window,
  siteId: SiteId,
): () => void {
  if (doc.readyState !== 'loading') {
    return () => {};
  }

  const root = doc.documentElement;
  if (!root) {
    return () => {};
  }

  if (hasRawViewBypass(win.location?.href)) {
    return () => {};
  }

  const hint = readPreCloakHint(win);
  if (hint && hint.siteId === siteId) {
    if (!hint.enabled || isPagePaused(hint.pausedPages, win.location.href)) {
      return () => {};
    }
  }

  const bg = getBackgroundForSkin(hint?.skin ?? 'ide');
  root.setAttribute(PRECLOAK_ATTR, 'true');

  let styleEl = doc.getElementById(PRECLOAK_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = PRECLOAK_STYLE_ID;
    root.appendChild(styleEl);
  }
  styleEl.textContent = [
    `html[${PRECLOAK_ATTR}="true"] { background-color: ${bg} !important; }`,
    `html[${PRECLOAK_ATTR}="true"] > body { visibility: hidden !important; opacity: 0 !important; }`,
  ].join('\n');

  let cleared = false;
  let safetyTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    safetyTimer = null;
    clear();
  }, PRECLOAK_SAFETY_TIMEOUT_MS);

  const clear = () => {
    if (cleared) {
      return;
    }
    cleared = true;
    if (safetyTimer !== null) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    root.removeAttribute(PRECLOAK_ATTR);
    const currentStyle = doc.getElementById(PRECLOAK_STYLE_ID);
    if (currentStyle) {
      currentStyle.remove();
    }
  };

  return clear;
}
