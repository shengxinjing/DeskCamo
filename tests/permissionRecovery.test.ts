import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  resetMemoryStorageForTests,
  updateSettings,
} from '../src/core/storage';
import type { RuntimeMessage, RuntimeResponse } from '../src/types';

type MessageListener = (
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: RuntimeResponse) => void,
) => boolean | void;

describe('Permission revocation and re-activation recovery', () => {
  beforeEach(() => {
    resetMemoryStorageForTests();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    delete (window as { __DESKCAMO_MOUNTED__?: boolean }).__DESKCAMO_MOUNTED__;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    delete (window as { __DESKCAMO_MOUNTED__?: boolean }).__DESKCAMO_MOUNTED__;
  });

  it('clears permissionRevoked in content script when re-activated via INJECT_ACTIVE_TAB or TOGGLE_BOSS_KEY', async () => {
    vi.stubGlobal('defineContentScript', (def: unknown) => def);

    const listeners: MessageListener[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: {
          addListener: vi.fn((fn: MessageListener) => {
            listeners.push(fn);
          }),
          removeListener: vi.fn((fn: MessageListener) => {
            const idx = listeners.indexOf(fn);
            if (idx >= 0) {
              listeners.splice(idx, 1);
            }
          }),
        },
      },
    });

    // Point window.location at a supported site (zhihu.com)
    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL('https://www.zhihu.com/'),
    });

    try {
      await updateSettings({
        ...DEFAULT_SETTINGS,
        enabledSites: {
          ...DEFAULT_SETTINGS.enabledSites,
          zhihu: true,
        },
      });

      const mod = await import('../entrypoints/deskcamo.content');
      const contentDef = mod.default as unknown as { main: () => void };
      contentDef.main();

      // Wait for initial getSettings().then(applySettings)
      await Promise.resolve();
      await Promise.resolve();

      expect(listeners).toHaveLength(1);
      const sendToContent = (msg: RuntimeMessage): RuntimeResponse => {
        let result: RuntimeResponse = { ok: false };
        listeners[0]!(msg, {} as chrome.runtime.MessageSender, (res) => {
          result = res;
        });
        return result;
      };

      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        ok: true,
        injected: true,
        permissionRevoked: false,
      });

      // Simulate permission revocation
      const revokeRes = sendToContent({
        type: 'SITE_PERMISSION_REVOKED',
        revokedOrigins: ['https://www.zhihu.com/*'],
      });
      expect(revokeRes).toMatchObject({ ok: true, injected: false });

      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        ok: true,
        injected: false,
        permissionRevoked: true,
      });

      // Re-grant + INJECT_ACTIVE_TAB must clear permissionRevoked and restore active UI
      const reactivateRes = sendToContent({
        type: 'INJECT_ACTIVE_TAB',
        tabId: 1,
        siteId: 'zhihu',
        active: true,
      });
      expect(reactivateRes).toMatchObject({
        ok: true,
        injected: true,
        permissionRevoked: false,
      });

      // Revoke a second time and verify TOGGLE_BOSS_KEY also clears permissionRevoked
      sendToContent({
        type: 'SITE_PERMISSION_REVOKED',
        revokedOrigins: ['https://www.zhihu.com/*'],
      });
      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        injected: false,
        permissionRevoked: true,
      });

      const bossRes = sendToContent({ type: 'TOGGLE_BOSS_KEY', tabId: 1 });
      expect(bossRes).toMatchObject({
        ok: true,
        injected: true,
        bossActive: true,
        permissionRevoked: false,
      });

      window.dispatchEvent(new Event('beforeunload'));
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: origLocation,
      });
    }
  });

  it('wakes up previously revoked open tabs during SYNC_SITE_REGISTRATION in background script', async () => {
    let backgroundEntry: (() => void) | null = null;
    vi.stubGlobal('defineBackground', (fn: () => void) => {
      backgroundEntry = fn;
      return fn;
    });

    const runtimeListeners: MessageListener[] = [];
    const executeScriptMock = vi.fn(async () => []);
    const tabSendMessageMock = vi.fn(
      async (tabId: number, msg: RuntimeMessage): Promise<RuntimeResponse> => {
        if (msg.type === 'PING_CONTENT_SCRIPT') {
          if (tabId === 10) {
            return {
              ok: true,
              injected: false,
              bossActive: false,
              permissionRevoked: true,
            };
          }
          if (tabId === 20) {
            return {
              ok: true,
              injected: true,
              bossActive: false,
              permissionRevoked: false,
            };
          }
          throw new Error('No content script');
        }
        return { ok: true, injected: true, bossActive: false };
      },
    );

    vi.stubGlobal('chrome', {
      permissions: {
        getAll: vi.fn(async () => ({
          origins: ['https://www.zhihu.com/*'],
        })),
        onAdded: { addListener: vi.fn() },
        onRemoved: { addListener: vi.fn() },
      },
      scripting: {
        getRegisteredContentScripts: vi.fn(async () => []),
        registerContentScripts: vi.fn(async () => {}),
        unregisterContentScripts: vi.fn(async () => {}),
        executeScript: executeScriptMock,
      },
      tabs: {
        onUpdated: { addListener: vi.fn() },
        query: vi.fn(async () => [
          { id: 10, url: 'https://www.zhihu.com/' },
          { id: 20, url: 'https://www.zhihu.com/hot' },
          { id: 30, url: 'https://www.zhihu.com/follow' },
        ]),
        sendMessage: tabSendMessageMock,
      },
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: {
          addListener: vi.fn((fn: MessageListener) => {
            runtimeListeners.push(fn);
          }),
        },
      },
    });

    await updateSettings({
      ...DEFAULT_SETTINGS,
      enabledSites: {
        ...DEFAULT_SETTINGS.enabledSites,
        zhihu: true,
      },
    });

    await import('../entrypoints/background');
    expect(backgroundEntry).not.toBeNull();
    backgroundEntry!();
    expect(runtimeListeners).toHaveLength(1);

    const response = await new Promise<RuntimeResponse>((resolve) => {
      runtimeListeners[0]!(
        { type: 'SYNC_SITE_REGISTRATION' },
        {} as chrome.runtime.MessageSender,
        resolve,
      );
    });

    expect(response.ok).toBe(true);
    // Tab 10 had permissionRevoked: true -> re-activated via INJECT_ACTIVE_TAB without executeScript
    expect(tabSendMessageMock).toHaveBeenCalledWith(10, {
      type: 'INJECT_ACTIVE_TAB',
      tabId: 10,
      active: true,
    });
    // Tab 20 was already healthy -> no extra INJECT_ACTIVE_TAB sent
    expect(tabSendMessageMock).not.toHaveBeenCalledWith(
      20,
      expect.objectContaining({ type: 'INJECT_ACTIVE_TAB' }),
    );
    // Tab 30 had no content script -> injected via executeScript
    expect(executeScriptMock).toHaveBeenCalledTimes(1);
    expect(executeScriptMock).toHaveBeenCalledWith({
      target: { tabId: 30 },
      files: ['content-scripts/deskcamo.js'],
    });
  });

  it('restores paused state when exiting TOGGLE_BOSS_KEY and does not remount after bfcache pageshow', async () => {
    vi.stubGlobal('defineContentScript', (def: unknown) => def);

    const listeners: MessageListener[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: {
          addListener: vi.fn((fn: MessageListener) => {
            listeners.push(fn);
          }),
          removeListener: vi.fn((fn: MessageListener) => {
            const idx = listeners.indexOf(fn);
            if (idx >= 0) {
              listeners.splice(idx, 1);
            }
          }),
        },
      },
    });

    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL('https://www.zhihu.com/'),
    });

    try {
      const storage = await import('../src/core/storage');
      await storage.updateSettings({
        ...storage.DEFAULT_SETTINGS,
        pausedPages: ['https://www.zhihu.com/'],
      });

      const mod = await import('../entrypoints/deskcamo.content');
      const contentDef = mod.default as unknown as { main: () => void };
      contentDef.main();

      await Promise.resolve();
      await Promise.resolve();

      const sendToContent = (msg: RuntimeMessage): RuntimeResponse => {
        let result: RuntimeResponse = { ok: false };
        listeners[0]!(msg, {} as chrome.runtime.MessageSender, (res) => {
          result = res;
        });
        return result;
      };

      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        ok: true,
        injected: false,
        bossActive: false,
      });

      // Enter Focus Screen on a paused page
      expect(sendToContent({ type: 'TOGGLE_BOSS_KEY', tabId: 1 })).toMatchObject({
        ok: true,
        injected: true,
        bossActive: true,
        permissionRevoked: false,
      });

      // Second TOGGLE_BOSS_KEY must exit back to paused & unmounted
      expect(sendToContent({ type: 'TOGGLE_BOSS_KEY', tabId: 1 })).toMatchObject({
        ok: true,
        injected: false,
        bossActive: false,
      });

      // Re-enter Focus Screen, then exit via in-page Alt+V hotkey
      expect(sendToContent({ type: 'TOGGLE_BOSS_KEY', tabId: 1 })).toMatchObject({
        ok: true,
        injected: true,
        bossActive: true,
      });
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'v', altKey: true, bubbles: true }),
      );
      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        ok: true,
        injected: false,
        bossActive: false,
      });

      // Re-enter Focus Screen, then simulate bfcache pagehide + pageshow
      expect(sendToContent({ type: 'TOGGLE_BOSS_KEY', tabId: 1 })).toMatchObject({
        ok: true,
        injected: true,
        bossActive: true,
      });
      const pageHide = new Event('pagehide') as PageTransitionEvent;
      Object.defineProperty(pageHide, 'persisted', { value: true });
      window.dispatchEvent(pageHide);

      const pageShow = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(pageShow, 'persisted', { value: true });
      window.dispatchEvent(pageShow);

      await Promise.resolve();
      await Promise.resolve();

      expect(sendToContent({ type: 'PING_CONTENT_SCRIPT' })).toMatchObject({
        ok: true,
        injected: false,
        bossActive: false,
      });

      window.dispatchEvent(new Event('pagehide'));
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: origLocation,
      });
    }
  });

  it('honors pausedPages and wakes permissionRevoked tabs on Binance Square SPA tabs.onUpdated', async () => {
    let backgroundEntry: (() => void) | null = null;
    vi.stubGlobal('defineBackground', (fn: () => void) => {
      backgroundEntry = fn;
      return fn;
    });

    type TabUpdatedListener = (tabId: number, change: { url?: string }) => void;
    const updatedListeners: TabUpdatedListener[] = [];
    const executeScriptMock = vi.fn(async () => []);
    const tabSendMessageMock = vi.fn(
      async (tabId: number, msg: RuntimeMessage): Promise<RuntimeResponse> => {
        if (msg.type === 'PING_CONTENT_SCRIPT' && tabId === 55) {
          return {
            ok: true,
            injected: false,
            bossActive: false,
            permissionRevoked: true,
          };
        }
        return { ok: true, injected: true, bossActive: false };
      },
    );

    vi.stubGlobal('chrome', {
      permissions: {
        getAll: vi.fn(async () => ({ origins: ['https://www.binance.com/*'] })),
        contains: vi.fn(async () => true),
        onAdded: { addListener: vi.fn() },
        onRemoved: { addListener: vi.fn() },
      },
      scripting: {
        getRegisteredContentScripts: vi.fn(async () => []),
        registerContentScripts: vi.fn(async () => {}),
        unregisterContentScripts: vi.fn(async () => {}),
        executeScript: executeScriptMock,
      },
      tabs: {
        onUpdated: {
          addListener: vi.fn((fn: TabUpdatedListener) => {
            updatedListeners.push(fn);
          }),
        },
        query: vi.fn(async () => []),
        sendMessage: tabSendMessageMock,
      },
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
      },
    });

    const storage = await import('../src/core/storage');
    await storage.updateSettings({
      ...storage.DEFAULT_SETTINGS,
      pausedPages: ['https://www.binance.com/zh-CN/square'],
      enabledSites: {
        ...storage.DEFAULT_SETTINGS.enabledSites,
        binance: true,
      },
    });

    await import('../entrypoints/background');
    backgroundEntry!();
    expect(updatedListeners).toHaveLength(1);

    // 1. Paused page: tabs.onUpdated must NOT inject or activate
    updatedListeners[0]!(55, { url: 'https://www.binance.com/zh-CN/square' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(tabSendMessageMock).not.toHaveBeenCalled();
    expect(executeScriptMock).not.toHaveBeenCalled();

    // 2. Unpaused SPA route with permissionRevoked: true -> wakes via INJECT_ACTIVE_TAB
    await storage.updateSettings({ pausedPages: [] });
    updatedListeners[0]!(55, { url: 'https://www.binance.com/zh-CN/square' });
    await vi.waitFor(() => {
      expect(tabSendMessageMock).toHaveBeenCalledWith(55, {
        type: 'INJECT_ACTIVE_TAB',
        tabId: 55,
        siteId: 'binance',
        active: true,
      });
    });
    expect(executeScriptMock).not.toHaveBeenCalled();
  });
});
