import { detectSiteFromUrl, getSiteConfig, SITE_IDS } from '../src/config/sites';
import {
  computeRegisteredSitesAndOriginsFromState,
  computeSitesToDisableOnRevoke,
} from '../src/core/sitePermissions';
import {
  getSettings,
  isPagePaused,
  subscribeSettings,
  updateSettings,
} from '../src/core/storage';
import type { RuntimeMessage, RuntimeResponse, SiteId } from '../src/types';

const DYNAMIC_SCRIPT_ID = 'deskcamo-site-skin';
const CONTENT_SCRIPT_FILE = 'content-scripts/deskcamo.js';
const CONTENT_SCRIPT_RUN_AT = 'document_start' as const;

let syncChain: Promise<SiteId[]> = Promise.resolve([]);

async function computeRegisteredSitesAndMatches(): Promise<{
  sites: SiteId[];
  matches: string[];
}> {
  const [permissions, settings] = await Promise.all([
    chrome.permissions.getAll(),
    getSettings(),
  ]);
  const { sites, origins } = computeRegisteredSitesAndOriginsFromState(
    permissions.origins ?? [],
    settings.enabledSites,
  );
  const matches = sites.flatMap((siteId) => {
    const config = getSiteConfig(siteId);
    return config.contentMatches ?? config.origins.filter((origin) => origins.includes(origin));
  });
  return { sites, matches };
}

async function performSync(): Promise<SiteId[]> {
  const { sites, matches } = await computeRegisteredSitesAndMatches();
  const uniqueSortedMatches = Array.from(new Set(matches)).sort();
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [DYNAMIC_SCRIPT_ID],
  });

  if (uniqueSortedMatches.length === 0 && existing.length === 0) {
    return sites;
  }

  if (existing.length === 1) {
    const existingMatches = Array.from(
      new Set(existing[0]?.matches ?? []),
    ).sort();
    const matchesIdentical =
      existing[0]?.runAt === CONTENT_SCRIPT_RUN_AT &&
      existingMatches.length === uniqueSortedMatches.length &&
      existingMatches.every(
        (origin, idx) => origin === uniqueSortedMatches[idx],
      );
    if (matchesIdentical) {
      return sites;
    }
  }

  if (existing.length > 0) {
    await chrome.scripting.unregisterContentScripts({
      ids: [DYNAMIC_SCRIPT_ID],
    });
  }

  if (uniqueSortedMatches.length > 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: DYNAMIC_SCRIPT_ID,
        matches: uniqueSortedMatches,
        js: [CONTENT_SCRIPT_FILE],
        runAt: CONTENT_SCRIPT_RUN_AT,
        persistAcrossSessions: true,
      },
    ]);
  }

  return sites;
}

export function syncDynamicContentScripts(): Promise<SiteId[]> {
  syncChain = syncChain.then(performSync, performSync);
  return syncChain;
}

export async function handlePermissionsRemoved(
  removed: chrome.permissions.Permissions,
): Promise<void> {
  await syncDynamicContentScripts();

  const revokedOrigins = removed.origins ?? [];
  const permissions = await chrome.permissions.getAll();
  const sitesToDisable = computeSitesToDisableOnRevoke(
    revokedOrigins,
    permissions.origins ?? [],
  );

  if (sitesToDisable.length > 0) {
    const current = await getSettings();
    const nextEnabledSites = { ...current.enabledSites };
    let changed = false;
    for (const siteId of sitesToDisable) {
      if (nextEnabledSites[siteId]) {
        nextEnabledSites[siteId] = false;
        changed = true;
      }
    }
    if (changed) {
      await updateSettings({ enabledSites: nextEnabledSites });
    }
  }

  if (revokedOrigins.length > 0) {
    const tabs = await chrome.tabs.query({});
    await Promise.all(
      tabs.map(async (tab) => {
        if (typeof tab.id !== 'number') {
          return;
        }
        try {
          await chrome.tabs.sendMessage(tab.id, {
            type: 'SITE_PERMISSION_REVOKED',
            revokedOrigins,
          } satisfies RuntimeMessage);
        } catch {
          // Ignore tabs without an active DeskCamo content script.
        }
      }),
    );
  }
}

async function pingContentScript(
  tabId: number,
): Promise<RuntimeResponse | undefined> {
  try {
    return (await chrome.tabs.sendMessage(tabId, {
      type: 'PING_CONTENT_SCRIPT',
    } satisfies RuntimeMessage)) as RuntimeResponse | undefined;
  } catch {
    return undefined;
  }
}

async function ensureInjected(tabId: number): Promise<boolean> {
  const ping = await pingContentScript(tabId);
  if (ping?.ok) {
    return false;
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: [CONTENT_SCRIPT_FILE],
  });
  return true;
}

async function injectMatchingOpenTabs(): Promise<void> {
  const [{ matches }, settings] = await Promise.all([
    computeRegisteredSitesAndMatches(),
    getSettings(),
  ]);
  if (matches.length === 0) {
    return;
  }

  const tabs = await chrome.tabs.query({ url: matches });
  await Promise.all(
    tabs.map(async (tab) => {
      if (typeof tab.id !== 'number') {
        return;
      }
      if (!tab.url || !detectSiteFromUrl(tab.url) || isPagePaused(settings.pausedPages, tab.url)) {
        return;
      }
      try {
        const ping = await pingContentScript(tab.id);
        if (ping?.ok) {
          if (ping.permissionRevoked) {
            await chrome.tabs.sendMessage(tab.id, {
              type: 'INJECT_ACTIVE_TAB',
              tabId: tab.id,
              active: true,
            } satisfies RuntimeMessage);
          }
          return;
        }
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: [CONTENT_SCRIPT_FILE],
        });
      } catch {
        // Ignore restricted or discarded tabs.
      }
    }),
  );
}

async function handleRuntimeMessage(
  message: RuntimeMessage,
): Promise<RuntimeResponse> {
  if (message.type === 'SYNC_SITE_REGISTRATION') {
    const registeredSites = await syncDynamicContentScripts();
    await injectMatchingOpenTabs();
    return { ok: true, registeredSites };
  }

  if (message.type === 'INJECT_ACTIVE_TAB') {
    if (message.active === false) {
      try {
        const response = (await chrome.tabs.sendMessage(
          message.tabId,
          message,
        )) as RuntimeResponse;
        return response;
      } catch {
        return { ok: true, injected: false, bossActive: false };
      }
    }
    const newlyInjected = await ensureInjected(message.tabId);
    if (newlyInjected) {
      return { ok: true, injected: true };
    }
    const response = (await chrome.tabs.sendMessage(
      message.tabId,
      message,
    )) as RuntimeResponse;
    return response;
  }

  if (message.type === 'TOGGLE_BOSS_KEY') {
    let targetTabId = message.tabId;
    if (typeof targetTabId !== 'number') {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      targetTabId = activeTab?.id;
    }
    if (typeof targetTabId !== 'number') {
      return { ok: false, error: 'No active tab available.' };
    }
    await ensureInjected(targetTabId);
    const response = (await chrome.tabs.sendMessage(targetTabId, {
      type: 'TOGGLE_BOSS_KEY',
      tabId: targetTabId,
    } satisfies RuntimeMessage)) as RuntimeResponse;
    return response;
  }

  return { ok: false, error: 'Unsupported runtime message.' };
}

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => {
    void syncDynamicContentScripts();
  });

  chrome.runtime.onStartup.addListener(() => {
    void syncDynamicContentScripts();
  });

  chrome.permissions.onAdded.addListener(() => {
    void syncDynamicContentScripts();
  });

  chrome.permissions.onRemoved.addListener((removed) => {
    void handlePermissionsRemoved(removed);
  });

  let lastEnabledSites: Record<SiteId, boolean> | null = null;
  void getSettings()
    .then((initial) => {
      if (lastEnabledSites === null) {
        lastEnabledSites = { ...initial.enabledSites };
      }
    })
    .catch(() => {
      // Ignore initial settings read errors on background startup.
    });

  subscribeSettings((nextSettings) => {
    const nextSites = nextSettings.enabledSites;
    if (
      lastEnabledSites !== null &&
      SITE_IDS.every((siteId) => lastEnabledSites![siteId] === nextSites[siteId])
    ) {
      return;
    }
    lastEnabledSites = { ...nextSites };
    void syncDynamicContentScripts();
  });

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeMessage,
      _sender,
      sendResponse: (response: RuntimeResponse) => void,
    ) => {
      void handleRuntimeMessage(message)
        .then(sendResponse)
        .catch((err: unknown) => {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      return true;
    },
  );
});
