import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createAdapterForSite } from '../src/adapters';
import {
  ALL_SITE_ORIGINS,
  detectSiteFromUrl,
  matchesOriginPattern,
} from '../src/config/sites';
import { BossKeyController } from '../src/core/bossKey';
import {
  DEFAULT_SETTINGS,
  getSettings,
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
  SiteId,
} from '../src/types';
import { DeskCamoApp } from '../src/ui/DeskCamoApp';

declare global {
  interface Window {
    __DESKCAMO_MOUNTED__?: boolean;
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

export default defineContentScript({
  registration: 'runtime',
  matches: [...ALL_SITE_ORIGINS],
  runAt: 'document_idle',
  main() {
    const siteId = detectSiteFromUrl(window.location.href);
    if (!siteId || window.__DESKCAMO_MOUNTED__) {
      return;
    }
    window.__DESKCAMO_MOUNTED__ = true;

    let currentSettings: DeskCamoSettings = DEFAULT_SETTINGS;
    let lastSiteEnabled = currentSettings.enabledSites[siteId];
    let activeOverride: boolean | null = null;
    let bossActive = false;

    let adapter: PlatformAdapter | null = null;
    let hostEl: HTMLDivElement | null = null;
    let mountContainer: HTMLDivElement | null = null;
    let reactRoot: Root | null = null;

    const tabMask = new TabMaskController(document);

    const isCurrentlyActive = (): boolean =>
      activeOverride ?? currentSettings.enabledSites[siteId];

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
      setHostAttributes(siteId, active, bossActive, currentSettings);

      if (!active) {
        bossActive = false;
        bossKey.setEnabled(false);
        tabMask.restore();
        unmountUi();
        return;
      }

      bossKey.setEnabled(currentSettings.bossKeyEnabled);
      if (currentSettings.maskTab) {
        tabMask.apply(currentSettings.skin);
      } else {
        tabMask.restore();
      }

      ensureMountedUi();
      if (reactRoot && adapter) {
        reactRoot.render(
          createElement(DeskCamoApp, {
            adapter,
            settings: currentSettings,
            bossActive,
            onToggleBoss: toggleBoss,
            onUpdateSettings: async (partial) => {
              await updateSettings(partial);
            },
          }),
        );
      }
    };

    const toggleBoss = () => {
      if (!isCurrentlyActive()) {
        return;
      }
      bossActive = !bossActive;
      renderUi();
    };

    const bossKey = new BossKeyController({
      target: window,
      onTrigger: toggleBoss,
    });

    const applySettings = (nextSettings: DeskCamoSettings) => {
      const nextSiteEnabled = nextSettings.enabledSites[siteId];
      if (nextSiteEnabled !== lastSiteEnabled) {
        lastSiteEnabled = nextSiteEnabled;
        activeOverride = null;
      }
      currentSettings = nextSettings;
      renderUi();
    };

    void getSettings().then(applySettings);
    const unsubscribeSettings = subscribeSettings(applySettings);

    // Watch SPA URL transitions on X and Zhihu
    let lastHref = window.location.href;
    const handleUrlCheck = () => {
      if (window.location.href === lastHref) {
        return;
      }
      lastHref = window.location.href;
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
        });
        return false;
      }

      if (message.type === 'TOGGLE_BOSS_KEY') {
        if (!isCurrentlyActive()) {
          activeOverride = true;
        }
        bossActive = !bossActive;
        renderUi();
        sendResponse({
          ok: true,
          injected: isCurrentlyActive(),
          bossActive,
        });
        return false;
      }

      if (message.type === 'INJECT_ACTIVE_TAB') {
        activeOverride =
          typeof message.active === 'boolean'
            ? message.active
            : !isCurrentlyActive();
        if (!activeOverride) {
          bossActive = false;
        }
        renderUi();
        sendResponse({
          ok: true,
          injected: isCurrentlyActive(),
          bossActive,
        });
        return false;
      }

      if (message.type === 'SITE_PERMISSION_REVOKED') {
        if (
          message.revokedOrigins.some((pattern) =>
            matchesOriginPattern(window.location.href, pattern),
          )
        ) {
          activeOverride = false;
          bossActive = false;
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
      chrome.runtime.onMessage.removeListener(messageListener);
      window.removeEventListener('popstate', handleUrlCheck);
      window.removeEventListener('hashchange', handleUrlCheck);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      history.pushState = origPushState;
      history.replaceState = origReplaceState;
      unsubscribeSettings();
      bossKey.destroy();
      tabMask.destroy();
      unmountUi();
      setHostAttributes(siteId, false, false, currentSettings);
      window.__DESKCAMO_MOUNTED__ = false;
    };

    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted) {
        bossKey.setEnabled(false);
        tabMask.restore();
        unmountUi();
        setHostAttributes(siteId, false, false, currentSettings);
        return;
      }
      destroyAll();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) {
        return;
      }
      void getSettings().then(applySettings);
      handleUrlCheck();
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
  },
});
