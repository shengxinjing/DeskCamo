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
});
