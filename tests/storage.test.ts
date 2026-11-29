import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectSiteFromUrl, matchesOriginPattern } from '../src/config/sites';
import {
  DEFAULT_SETTINGS,
  getSettings,
  MAX_READ_POST_IDS,
  normalizeSettings,
  resetMemoryStorageForTests,
  STORAGE_KEY,
  subscribeSettings,
  updateSettings,
} from '../src/core/storage';

describe('storage and site detection', () => {
  beforeEach(() => {
    resetMemoryStorageForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns default settings and updates partially in memory fallback', async () => {
    const initial = await getSettings();
    expect(initial).toEqual(DEFAULT_SETTINGS);

    const listener = vi.fn();
    const unsubscribe = subscribeSettings(listener);

    const updated = await updateSettings({
      skin: 'sheet',
      codeTemplate: 'python',
      enabledSites: { zhihu: true, x: false },
    });

    expect(updated.skin).toBe('sheet');
    expect(updated.codeTemplate).toBe('python');
    expect(updated.enabledSites).toEqual({ zhihu: true, x: false });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    await updateSettings({ maskTab: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('deduplicates and caps readPostIds at MAX_READ_POST_IDS', async () => {
    const rawIds = Array.from({ length: MAX_READ_POST_IDS + 50 }, (_, i) => `id-${i}`);
    rawIds.push('id-10'); // duplicate should move/keep latest unique set

    const updated = await updateSettings({ readPostIds: rawIds });
    expect(updated.readPostIds.length).toBe(MAX_READ_POST_IDS);
    expect(updated.readPostIds[updated.readPostIds.length - 1]).toBe('id-10');
  });

  it('normalizes corrupted storage payloads safely', () => {
    const sanitized = normalizeSettings({
      skin: 'invalid-skin',
      codeTemplate: 'ruby',
      mediaMode: 123,
      maskTab: 'yes',
      enabledSites: { zhihu: false },
      localBookmarks: 'not-an-object',
    });

    expect(sanitized.skin).toBe(DEFAULT_SETTINGS.skin);
    expect(sanitized.codeTemplate).toBe(DEFAULT_SETTINGS.codeTemplate);
    expect(sanitized.mediaMode).toBe(DEFAULT_SETTINGS.mediaMode);
    expect(sanitized.maskTab).toBe(DEFAULT_SETTINGS.maskTab);
    expect(sanitized.enabledSites).toEqual({ zhihu: false, x: true });
    expect(sanitized.localBookmarks).toEqual({});
  });

  it('delegates to chrome.storage.local when available', async () => {
    const store: Record<string, unknown> = {};
    const changeListeners = new Set<
      (changes: Record<string, { newValue?: unknown }>, areaName: string) => void
    >();

    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(store, items);
            for (const cb of changeListeners) {
              cb({ [STORAGE_KEY]: { newValue: store[STORAGE_KEY] } }, 'local');
            }
          }),
        },
        onChanged: {
          addListener: vi.fn((cb) => changeListeners.add(cb)),
          removeListener: vi.fn((cb) => changeListeners.delete(cb)),
        },
      },
    });

    const onUpdate = vi.fn();
    const unsubscribe = subscribeSettings(onUpdate);

    await updateSettings({ skin: 'sheet' });
    const loaded = await getSettings();

    expect(loaded.skin).toBe('sheet');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('detects supported MVP sites accurately from URL', () => {
    expect(detectSiteFromUrl('https://www.zhihu.com/hot')).toBe('zhihu');
    expect(detectSiteFromUrl('https://zhuanlan.zhihu.com/p/123')).toBeNull();
    expect(detectSiteFromUrl('https://x.com/home')).toBe('x');
    expect(detectSiteFromUrl('https://twitter.com/explore')).toBe('x');
    expect(detectSiteFromUrl('http://www.zhihu.com/')).toBeNull();
    expect(detectSiteFromUrl('https://example.com/')).toBeNull();
    expect(detectSiteFromUrl('not-a-url')).toBeNull();
  });

  it('serializes concurrent updateSettings calls so no fields are lost', async () => {
    const store: Record<string, unknown> = {};
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            return { [key]: store[key] };
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            Object.assign(store, items);
          }),
        },
      },
    });

    await Promise.all([
      updateSettings({ skin: 'sheet' }),
      updateSettings({ maskTab: false }),
    ]);

    const final = await getSettings();
    expect(final.skin).toBe('sheet');
    expect(final.maskTab).toBe(false);
  });

  it('matches origin patterns accurately against URLs', () => {
    expect(matchesOriginPattern('https://x.com/home', 'https://x.com/*')).toBe(true);
    expect(matchesOriginPattern('https://twitter.com/explore', 'https://twitter.com/*')).toBe(true);
    expect(matchesOriginPattern('https://www.zhihu.com/hot', 'https://www.zhihu.com/*')).toBe(true);
    expect(matchesOriginPattern('https://zhuanlan.zhihu.com/p/1', 'https://www.zhihu.com/*')).toBe(false);
    expect(matchesOriginPattern('http://x.com/home', 'https://x.com/*')).toBe(false);
    expect(matchesOriginPattern('invalid-url', 'https://x.com/*')).toBe(false);
  });
});
