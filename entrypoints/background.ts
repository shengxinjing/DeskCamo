import {
  matchesOriginPattern,
  SITE_IDS,
  SITE_REGISTRY,
} from '../src/config/sites';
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

async function computeRegisteredSitesAndOrigins(): Promise<{
  sites: SiteId[];
  origins: string[];
}> {
  const [permissions, settings] = await Promise.all([
    chrome.permissions.getAll(),
    getSettings(),
  ]);
  const grantedOrigins = new Set(permissions.origins ?? []);

  const sites: SiteId[] = [];
  const origins: string[] = [];

  for (const siteId of SITE_IDS) {
    if (!settings.enabledSites[siteId]) {
      continue;
    }
    const siteOrigins = SITE_REGISTRY[siteId].origins.filter((origin) =>
      grantedOrigins.has(origin),
    );
    if (siteOrigins.length > 0) {
      sites.push(siteId);
      origins.push(...siteOrigins);
    }
  }

  return { sites, origins };
}

async function performSync(): Promise<SiteId[]> {
  const { sites, origins } = await computeRegisteredSitesAndOrigins();
  const uniqueSortedOrigins = Array.from(new Set(origins)).sort();
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [DYNAMIC_SCRIPT_ID],
  });

  if (uniqueSortedOrigins.length === 0 && existing.length === 0) {
    return sites;
  }

  if (existing.length === 1) {
    const existingMatches = Array.from(
      new Set(existing[0]?.matches ?? []),
    ).sort();
    const matchesIdentical =
      existing[0]?.runAt === CONTENT_SCRIPT_RUN_AT &&
      existingMatches.length === uniqueSortedOrigins.length &&
      existingMatches.every(
        (origin, idx) => origin === uniqueSortedOrigins[idx],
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

  if (uniqueSortedOrigins.length > 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: DYNAMIC_SCRIPT_ID,
        matches: uniqueSortedOrigins,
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

function originTouchedByRevoked(
  siteOrigin: string,
  revokedOrigins: string[],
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

export async function handlePermissionsRemoved(
  removed: chrome.permissions.Permissions,
): Promise<void> {
  await syncDynamicContentScripts();

  const revokedOrigins = removed.origins ?? [];
  const permissions = await chrome.permissions.getAll();
  const grantedOrigins = new Set(permissions.origins ?? []);

  const sitesToDisable: SiteId[] = [];
  for (const siteId of SITE_IDS) {
    const siteOrigins = SITE_REGISTRY[siteId].origins;
    const touched =
      revokedOrigins.length > 0 &&
      siteOrigins.some((origin) =>
        originTouchedByRevoked(origin, revokedOrigins),
      );
    const hasRemaining = siteOrigins.some((origin) =>
      grantedOrigins.has(origin),
    );
    if (touched && !hasRemaining) {
      sitesToDisable.push(siteId);
    }
  }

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

async function ensureInjected(tabId: number): Promise<boolean> {
  try {
    const ping = (await chrome.tabs.sendMessage(tabId, {
      type: 'PING_CONTENT_SCRIPT',
    } satisfies RuntimeMessage)) as RuntimeResponse | undefined;
    if (ping?.ok) {
      return false;
    }
  } catch {
    // Content script is not active in this tab yet.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: [CONTENT_SCRIPT_FILE],
  });
  return true;
}

async function injectMatchingOpenTabs(): Promise<void> {
  const [{ origins }, settings] = await Promise.all([
    computeRegisteredSitesAndOrigins(),
    getSettings(),
  ]);
  if (origins.length === 0) {
    return;
  }

  const tabs = await chrome.tabs.query({ url: origins });
  await Promise.all(
    tabs.map(async (tab) => {
      if (typeof tab.id !== 'number') {
        return;
      }
      if (tab.url && isPagePaused(settings.pausedPages, tab.url)) {
        return;
      }
      try {
        await ensureInjected(tab.id);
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
