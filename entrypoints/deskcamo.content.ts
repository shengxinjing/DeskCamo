import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createAdapterForSite } from '../src/adapters';
import { hasBinanceSquareContent } from '../src/adapters/binance';
import { hasWeiboHotBoard } from '../src/adapters/weibo';
import {
  ALL_CONTENT_MATCHES,
  detectSiteFromUrl,
  matchesOriginPattern,
} from '../src/config/sites';
import { BossKeyController } from '../src/core/bossKey';
import { hasRawViewBypass } from '../src/core/mediaUtils';
import { applyPreCloakIfNeeded, savePreCloakHint } from '../src/core/preCloak';
import {
  DEFAULT_SETTINGS,
  getSettings,
  isPagePaused,
  setSiteSkin,
  subscribeSettings,
  updateSettings,
} from '../src/core/storage';
import { TabMaskController } from '../src/core/tabMask';
import shadowCss from '../src/styles/shadow.css?inline';
import type {
  DeskCamoSettings,
  PlatformAdapter,
  RuntimeMessage,
  RuntimeResponse,
  SettingsPatch,
  SiteId,
} from '../src/types';
import { DeskCamoApp } from '../src/ui/DeskCamoApp';

declare global {
  interface Window {
    __DESKCAMO_MOUNTED__?: boolean;
    navigation?: EventTarget;
  }
}

const SHADOW_HOST_ID = 'deskcamo-root';

function injectShadowStyles(shadowRoot: ShadowRoot, cssText: string): void {
  try {
    if (
      typeof CSSStyleSheet !== 'undefined' &&
      'adoptedStyleSheets' in shadowRoot
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      shadowRoot.adoptedStyleSheets = [sheet];
      return;
    }
  } catch {
    // Fallback to <style> element when constructable stylesheets are unavailable.
  }

  const styleEl = document.createElement('style');
  styleEl.textContent = cssText;
  shadowRoot.appendChild(styleEl);
}

function setHostAttributes(
  siteId: SiteId,
  active: boolean,
  bossActive: boolean,
  settings: DeskCamoSettings,
): void {
  const root = document.documentElement;
  if (!active) {
    root.removeAttribute('data-deskcamo-site');
    root.removeAttribute('data-deskcamo-active');
    root.removeAttribute('data-deskcamo-skin');
    root.removeAttribute('data-deskcamo-template');
    root.removeAttribute('data-deskcamo-media');
    root.removeAttribute('data-deskcamo-density');
    root.removeAttribute('data-deskcamo-boss');
    return;
  }

  root.setAttribute('data-deskcamo-site', siteId);
  root.setAttribute('data-deskcamo-active', 'true');
  root.setAttribute('data-deskcamo-skin', settings.skin);
  root.setAttribute('data-deskcamo-template', settings.codeTemplate);
  root.setAttribute('data-deskcamo-media', settings.mediaMode);
  root.setAttribute('data-deskcamo-density', settings.sheetDensity);
  root.setAttribute('data-deskcamo-boss', bossActive ? 'true' : 'false');
}

function createHostAttributeSetter(siteId: SiteId) {
  let lastSignature: string | null = null;
  return (
    active: boolean,
    bossActive: boolean,
    settings: DeskCamoSettings,
  ): void => {
    const signature = active
      ? `1|${siteId}|${settings.skin}|${settings.codeTemplate}|${settings.mediaMode}|${settings.sheetDensity}|${bossActive ? '1' : '0'}`
      : '0';
    if (signature === lastSignature) {
      return;
    }
    lastSignature = signature;
    setHostAttributes(siteId, active, bossActive, settings);
  };
}

export default defineContentScript({
  registration: 'runtime',
  matches: [...ALL_CONTENT_MATCHES],
  runAt: 'document_start',
  main() {
    const siteId = detectSiteFromUrl(window.location.href, { watchNavigation: true });
    if (!siteId || window.__DESKCAMO_MOUNTED__) {
      return;
    }
    window.__DESKCAMO_MOUNTED__ = true;
    const hasSiteContent = siteId === 'binance' ? hasBinanceSquareContent
      : siteId === 'weibo' ? hasWeiboHotBoard : null;
    let siteReady = !hasSiteContent;
    const onFeedPage = () => detectSiteFromUrl(window.location.href) === siteId;
    const clearPreCloak = siteReady && onFeedPage()
      ? applyPreCloakIfNeeded(document, window, siteId)
      : () => {};
    let preCloakRafId: number | null = null;
    const releasePreCloak = (waitForPaint: boolean) => {
      if (preCloakRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(preCloakRafId);
        preCloakRafId = null;
      }
      if (!waitForPaint || typeof requestAnimationFrame !== 'function') {
        clearPreCloak();
        return;
      }
      preCloakRafId = requestAnimationFrame(() => {
        preCloakRafId = null;
        clearPreCloak();
      });
    };

    let currentSettings: DeskCamoSettings = DEFAULT_SETTINGS;
    let settingsLoaded = false;
    let permissionRevoked = false;
    let lastSiteEnabled = currentSettings.enabledSites[siteId];
    let lastPagePaused = false;
    let lastRenderedActive = false;
    let activeOverride: boolean | null = null;
    let rawBypassPath: string | null = hasRawViewBypass(window.location.href)
      ? `${window.location.pathname}${window.location.search}`
      : null;
    let bossActive = false;
    let bossTemporaryActive = false;

    let adapter: PlatformAdapter | null = null;
    let hostEl: HTMLDivElement | null = null;
    let mountContainer: HTMLDivElement | null = null;
    let reactRoot: Root | null = null;
    let lastTabMaskState: string | null = null;

    const tabMask = new TabMaskController(document);
    const applyHostAttributes = createHostAttributeSetter(siteId);
    const handleUpdateSettings = async (partial: SettingsPatch) => {
      const { skin, ...other } = partial;
      if (skin) await setSiteSkin(siteId, skin);
      if (Object.keys(other).length) await updateSettings(other);
    };

    const isCurrentlyActive = (): boolean => {
      if (
        !siteReady || permissionRevoked ||
        (!onFeedPage() && !adapter?.isReadingRequestedComments?.())
      ) {
        return false;
      }
      if (bossTemporaryActive && bossActive) {
        return true;
      }
      if (activeOverride !== null) {
        return activeOverride;
      }
      if (rawBypassPath !== null) {
        return false;
      }
      if (!settingsLoaded) {
        return false;
      }
      return (
        currentSettings.enabledSites[siteId] &&
        !isPagePaused(currentSettings.pausedPages, window.location.href)
      );
    };

    const ensureMountedUi = () => {
      if (!hostEl) {
        hostEl = document.createElement('div');
        hostEl.id = SHADOW_HOST_ID;
        const shadowRoot = hostEl.attachShadow({ mode: 'open' });
        injectShadowStyles(shadowRoot, shadowCss);

        mountContainer = document.createElement('div');
        shadowRoot.appendChild(mountContainer);
        (document.documentElement ?? document.body).appendChild(hostEl);
      }

      if (!adapter) {
        adapter = createAdapterForSite(siteId, document, window);
      }

      if (!reactRoot && mountContainer) {
        reactRoot = createRoot(mountContainer);
      }
    };

    const unmountUi = () => {
      if (reactRoot) {
        reactRoot.unmount();
        reactRoot = null;
      }
      if (hostEl) {
        hostEl.remove();
        hostEl = null;
        mountContainer = null;
      }
      adapter = null;
    };

    const renderUi = () => {
      const active = isCurrentlyActive();
      lastRenderedActive = active;
      applyHostAttributes(active, bossActive, currentSettings);

      if (!active) {
        bossActive = false;
        bossTemporaryActive = false;
        bossKey.setEnabled(false);
        if (lastTabMaskState !== 'restored') {
          lastTabMaskState = 'restored';
          tabMask.restore();
        }
        unmountUi();
        return;
      }

      bossKey.setEnabled(currentSettings.bossKeyEnabled);
      const nextTabMaskState = currentSettings.maskTab
        ? `apply:${currentSettings.skin}`
        : 'restored';
      if (nextTabMaskState !== lastTabMaskState) {
        lastTabMaskState = nextTabMaskState;
        if (currentSettings.maskTab) {
          tabMask.apply(currentSettings.skin);
        } else {
          tabMask.restore();
        }
      }

      ensureMountedUi();
      if (reactRoot && adapter) {
        reactRoot.render(
          createElement(DeskCamoApp, {
            adapter,
            settings: currentSettings,
            bossActive,
            onToggleBoss: toggleBoss,
            onUpdateSettings: handleUpdateSettings,
          }),
        );
      }
    };

    const toggleBoss = () => {
      if (!isCurrentlyActive()) {
        return;
      }
      if (bossActive) {
        bossActive = false;
        bossTemporaryActive = false;
      } else {
        bossActive = true;
      }
      renderUi();
    };

    const bossKey = new BossKeyController({
      target: window,
      onTrigger: toggleBoss,
    });

    const applySettings = (nextSettings: DeskCamoSettings) => {
      const nextSiteEnabled = nextSettings.enabledSites[siteId];
      const nextPagePaused = isPagePaused(
        nextSettings.pausedPages,
        window.location.href,
      );
      if (
        !settingsLoaded ||
        nextSiteEnabled !== lastSiteEnabled ||
        nextPagePaused !== lastPagePaused
      ) {
        lastSiteEnabled = nextSiteEnabled;
        lastPagePaused = nextPagePaused;
        activeOverride = null;
        bossTemporaryActive = false;
      }
      settingsLoaded = true;
      currentSettings = nextSettings;
      if (!hasSiteContent) savePreCloakHint(window, siteId, nextSettings);
      renderUi();
      releasePreCloak(isCurrentlyActive());
    };

    const siteReadyObserver = hasSiteContent ? new MutationObserver(() => {
      if (!hasSiteContent(document)) return;
      siteReady = true;
      siteReadyObserver?.disconnect();
      renderUi();
    }) : null;
    const checkSiteContent = () => {
      if (!hasSiteContent || !siteReadyObserver) return;
      siteReadyObserver.disconnect();
      const supported = onFeedPage();
      siteReady = supported && hasSiteContent(document);
      if (supported && !siteReady) {
        siteReadyObserver.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'href'] });
      }
    };
    checkSiteContent();

    void getSettings(siteId)
      .then(applySettings)
      .catch(() => {
        releasePreCloak(false);
      });
    const unsubscribeSettings = subscribeSettings(applySettings, siteId);

    const handleDomContentLoaded = () => {
      adapter?.notifyUrlChange?.();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', handleDomContentLoaded, {
        once: true,
      });
    }

    // Watch SPA URL transitions on X and Zhihu
    let lastHref = window.location.href;
    const handleUrlCheck = () => {
      if (window.location.href === lastHref) {
        return;
      }
      lastHref = window.location.href;
      checkSiteContent();
      if (!onFeedPage()) releasePreCloak(false);
      const nextPathKey = `${window.location.pathname}${window.location.search}`;
      if (hasRawViewBypass(window.location.href)) {
        rawBypassPath = nextPathKey;
      } else if (rawBypassPath !== null && nextPathKey !== rawBypassPath) {
        rawBypassPath = null;
      }
      lastPagePaused = isPagePaused(
        currentSettings.pausedPages,
        window.location.href,
      );
      if (activeOverride !== null) {
        activeOverride = null;
      }
      bossTemporaryActive = false;
      if (isCurrentlyActive() !== lastRenderedActive) {
        renderUi();
      }
      adapter?.notifyUrlChange?.();
    };

    const origPushState = history.pushState.bind(history);
    const origReplaceState = history.replaceState.bind(history);

    history.pushState = (...args: Parameters<History['pushState']>) => {
      origPushState(...args);
      handleUrlCheck();
    };
    history.replaceState = (...args: Parameters<History['replaceState']>) => {
      origReplaceState(...args);
      handleUrlCheck();
    };

    window.addEventListener('popstate', handleUrlCheck);
    window.addEventListener('hashchange', handleUrlCheck);
    const siteNavigation = window.navigation;
    siteNavigation?.addEventListener('currententrychange', handleUrlCheck);

    const messageListener = (
      message: RuntimeMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: RuntimeResponse) => void,
    ) => {
      if (message.type === 'PING_CONTENT_SCRIPT') {
        sendResponse({
          ok: true,
          injected: isCurrentlyActive(),
          bossActive,
          permissionRevoked,
          readingComments: Boolean(adapter?.isReadingRequestedComments?.()),
        });
        return false;
      }

      if (message.type === 'TOGGLE_BOSS_KEY') {
        if (bossActive) {
          bossActive = false;
          bossTemporaryActive = false;
        } else {
          if (!isCurrentlyActive()) {
            permissionRevoked = false;
            rawBypassPath = null;
            bossTemporaryActive = true;
          }
          bossActive = true;
        }
        renderUi();
        sendResponse({
          ok: true,
          injected: isCurrentlyActive(),
          bossActive,
          permissionRevoked,
          readingComments: Boolean(adapter?.isReadingRequestedComments?.()),
        });
        return false;
      }

      if (message.type === 'INJECT_ACTIVE_TAB') {
        const nextActive =
          typeof message.active === 'boolean'
            ? message.active
            : !isCurrentlyActive();
        bossTemporaryActive = false;
        if (nextActive) {
          permissionRevoked = false;
          rawBypassPath = null;
        } else {
          bossActive = false;
        }
        activeOverride = nextActive;
        renderUi();
        sendResponse({
          ok: true,
          injected: isCurrentlyActive(),
          bossActive,
          permissionRevoked,
          readingComments: Boolean(adapter?.isReadingRequestedComments?.()),
        });
        return false;
      }

      if (message.type === 'SITE_PERMISSION_REVOKED') {
        if (
          message.revokedOrigins.some((pattern) =>
            matchesOriginPattern(window.location.href, pattern),
          )
        ) {
          permissionRevoked = true;
          activeOverride = false;
          bossActive = false;
          bossTemporaryActive = false;
          renderUi();
        }
        sendResponse({
          ok: true,
          injected: false,
          bossActive: false,
        });
        return false;
      }

      return false;
    };

    chrome.runtime.onMessage.addListener(messageListener);

    const destroyAll = () => {
      siteReadyObserver?.disconnect();
      releasePreCloak(false);
      document.removeEventListener('DOMContentLoaded', handleDomContentLoaded);
      chrome.runtime.onMessage.removeListener(messageListener);
      window.removeEventListener('popstate', handleUrlCheck);
      window.removeEventListener('hashchange', handleUrlCheck);
      siteNavigation?.removeEventListener('currententrychange', handleUrlCheck);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      history.pushState = origPushState;
      history.replaceState = origReplaceState;
      unsubscribeSettings();
      bossKey.destroy();
      tabMask.destroy();
      lastTabMaskState = 'restored';
      unmountUi();
      applyHostAttributes(false, false, currentSettings);
      window.__DESKCAMO_MOUNTED__ = false;
    };

    const handlePageHide = (event: PageTransitionEvent) => {
      releasePreCloak(false);
      if (event.persisted) {
        if (bossTemporaryActive) {
          bossActive = false;
        }
        bossTemporaryActive = false;
        bossKey.setEnabled(false);
        tabMask.restore();
        lastTabMaskState = 'restored';
        unmountUi();
        applyHostAttributes(false, false, currentSettings);
        return;
      }
      bossTemporaryActive = false;
      destroyAll();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) {
        return;
      }
      void getSettings(siteId).then(applySettings);
      handleUrlCheck();
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
  },
});
