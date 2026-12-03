import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectSiteFromUrl, matchesOriginPattern } from '../src/config/sites';
import {
  clampTerminalHeight,
  createReadPostIdBatcher,
  DEFAULT_SETTINGS,
  DEFAULT_TERMINAL_HEIGHT,
  getSettings,
  isPagePaused,
  MAX_PAUSED_PAGES,
  MAX_READ_POST_IDS,
  MAX_TERMINAL_HEIGHT,
  MIN_TERMINAL_HEIGHT,
  normalizePausedPageKey,
  normalizeSettings,
  resetMemoryStorageForTests,
  setPagePaused,
  setSiteSkin,
  STORAGE_KEY,
  subscribeSettings,
  updateReadPostIds,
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
      sheetWrap: true,
      enabledSites: {
        ...DEFAULT_SETTINGS.enabledSites,
        zhihu: true,
        x: false,
      },
    });

    expect(initial.sheetWrap).toBe(false);
    expect(updated.skin).toBe('sheet');
    expect(updated.codeTemplate).toBe('python');
    expect(updated.sheetWrap).toBe(true);
    expect(updated.enabledSites).toEqual({
      zhihu: true,
      x: false,
      reddit: true,
      v2ex: true,
      xueqiu: true,
      binance: true,
      weibo: true,
    });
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
      sheetWrap: 'always',
      enabledSites: { zhihu: false },
      localBookmarks: 'not-an-object',
    });

    expect(sanitized.skin).toBe(DEFAULT_SETTINGS.skin);
    expect(sanitized.codeTemplate).toBe(DEFAULT_SETTINGS.codeTemplate);
    expect(sanitized.mediaMode).toBe(DEFAULT_SETTINGS.mediaMode);
    expect(sanitized.maskTab).toBe(DEFAULT_SETTINGS.maskTab);
    expect(sanitized.sheetWrap).toBe(false);
    expect(sanitized.enabledSites).toEqual({
      zhihu: false,
      x: true,
      reddit: true,
      v2ex: true,
      xueqiu: true,
      binance: true,
      weibo: true,
    });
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

  it('detects supported sites accurately from URL', () => {
    expect(detectSiteFromUrl('https://www.zhihu.com/hot')).toBe('zhihu');
    expect(detectSiteFromUrl('https://zhuanlan.zhihu.com/p/123')).toBeNull();
    expect(detectSiteFromUrl('https://x.com/home')).toBe('x');
    expect(detectSiteFromUrl('https://twitter.com/explore')).toBe('x');
    expect(detectSiteFromUrl('https://www.reddit.com/r/programming/')).toBe('reddit');
    expect(detectSiteFromUrl('https://old.reddit.com/r/rust/')).toBe('reddit');
    expect(detectSiteFromUrl('https://reddit.com/')).toBe('reddit');
    expect(detectSiteFromUrl('https://www.v2ex.com/?tab=tech')).toBe('v2ex');
    expect(detectSiteFromUrl('https://v2ex.com/t/100001')).toBeNull();
    expect(detectSiteFromUrl('http://www.v2ex.com/')).toBeNull();
    expect(detectSiteFromUrl('https://xueqiu.com/')).toBe('xueqiu');
    expect(detectSiteFromUrl('https://xueqiu.com/S/SH600519')).toBeNull();
    expect(detectSiteFromUrl('https://www.xueqiu.com/9502031395/355593874')).toBeNull();
    expect(detectSiteFromUrl('http://xueqiu.com/')).toBeNull();
    expect(detectSiteFromUrl('https://www.binance.com/zh-CN/square?tab=latest')).toBe('binance');
    expect(detectSiteFromUrl('https://www.binance.com/en/square/post/123')).toBeNull();
    expect(detectSiteFromUrl('https://www.binance.com/square/profile/example')).toBeNull();
    expect(detectSiteFromUrl('https://www.binance.com/zh-CN/square/creatorpad')).toBeNull();
    expect(detectSiteFromUrl('https://www.binance.com/zh-CN/trade/BTC_USDT')).toBeNull();
    expect(detectSiteFromUrl('http://www.zhihu.com/')).toBeNull();
    expect(detectSiteFromUrl('https://example.com/')).toBeNull();
    expect(detectSiteFromUrl('not-a-url')).toBeNull();
  });

  it.each([
    ['x.com', '/i/lists/123', '/reader', '/settings/account', '/reader/status/42'],
    ['www.zhihu.com', '/follow/', '/people/reader', '/settings/profile', '/question/42'],
    ['old.reddit.com', '/r/typescript/new/?t=day', '/user/reader', '/r/typescript/about', '/r/typescript/comments/id/title'],
    ['v2ex.com', '/go/programmer?p=2', '/member/reader', '/settings', '/t/42'],
    ['xueqiu.com', '/hots', '/u/101', '/setting', '/101/42'],
    ['www.binance.com', '/zh-CN/square/hashtag/test', '/square/profile/reader', '/en/my/dashboard', '/square/post/42'],
    ['weibo.com', '/hot/search', '/u/101', '/newlogin?tabtype=other', '/hot/search/other'],
  ])('limits automatic skins on %s to feed routes', (host, feed, ...nativePages) => {
    const origin = 'https://' + host;
    expect(detectSiteFromUrl(origin + feed)).toBeTruthy();
    for (const path of nativePages) expect(detectSiteFromUrl(origin + path)).toBeNull();
  });

  it('allows X lists and history routes while keeping profiles and settings native', () => {
    for (const path of [
      '/home',
      '/explore',
      '/explore/tabs/trending',
      '/alice/lists',
      '/alice/lists/',
      '/i/lists',
      '/i/lists/12345',
      '/i/history',
      '/i/history/',
    ]) {
      expect(detectSiteFromUrl(`https://x.com${path}`), path).toBe('x');
    }

    for (const path of [
      '/alice',
      '/alice/with_replies',
      '/alice/status/123',
      '/settings',
      '/messages',
      '/search',
    ]) {
      expect(detectSiteFromUrl(`https://x.com${path}`), path).toBeNull();
    }
  });

  it('inherits the old theme until a site saves a view, including simultaneous switches', async () => {
    await updateSettings({ skin: 'sheet' });
    expect((await getSettings('x')).skin).toBe('sheet');
    const changed = vi.fn();
    const stop = subscribeSettings(changed, 'x');
    await Promise.all([setSiteSkin('x', 'ide'), setSiteSkin('weibo', 'sheet')]);
    await updateSettings({ skin: 'ide', sheetWrap: true });
    expect((await getSettings('x')).skin).toBe('ide');
    expect((await getSettings('weibo')).skin).toBe('sheet');
    expect((await getSettings('reddit')).skin).toBe('ide');
    expect(changed.mock.lastCall?.[0]).toMatchObject({ skin: 'ide', sheetWrap: true });
    stop();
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

  it('normalizes paused page keys and rejects unsupported schemes', () => {
    expect(normalizePausedPageKey('HTTPS://WWW.ZHIHU.COM/hot/?utm=1#top')).toBe(
      'https://www.zhihu.com/hot',
    );
    expect(normalizePausedPageKey('https://x.com///?lang=en#hash')).toBe(
      'https://x.com/',
    );
    expect(normalizePausedPageKey('http://localhost:3000/feed///')).toBe(
      'http://localhost:3000/feed',
    );
    expect(normalizePausedPageKey('chrome://extensions/')).toBeNull();
    expect(normalizePausedPageKey('about:blank')).toBeNull();
    expect(normalizePausedPageKey('not-a-url')).toBeNull();
  });

  it('manages pausedPages with deduplication, removal, and MAX_PAUSED_PAGES cap', () => {
    let paused = setPagePaused([], 'https://www.zhihu.com/hot/?a=1', true);
    expect(paused).toEqual(['https://www.zhihu.com/hot']);
    expect(isPagePaused(paused, 'https://www.zhihu.com/hot/#section')).toBe(true);
    expect(isPagePaused(paused, 'https://www.zhihu.com/explore')).toBe(false);
    expect(isPagePaused(paused, 'chrome://settings')).toBe(false);

    // Idempotent deduplication moves/keeps single normalized key
    paused = setPagePaused(paused, 'https://x.com/home', true);
    paused = setPagePaused(paused, 'HTTPS://www.zhihu.com/hot/', true);
    expect(paused).toEqual([
      'https://x.com/home',
      'https://www.zhihu.com/hot',
    ]);

    // Remove matching entry regardless of query/hash/trailing slash
    paused = setPagePaused(paused, 'https://www.zhihu.com/hot/?x=2#y', false);
    expect(paused).toEqual(['https://x.com/home']);
    expect(isPagePaused(paused, 'https://www.zhihu.com/hot')).toBe(false);

    // Non-http(s) URL leaves list unchanged
    expect(setPagePaused(paused, 'chrome://extensions', true)).toEqual(paused);

    // Cap at MAX_PAUSED_PAGES keeping latest entries
    let capped: string[] = [];
    for (let i = 0; i < MAX_PAUSED_PAGES + 15; i += 1) {
      capped = setPagePaused(capped, `https://x.com/post/${i}`, true);
    }
    expect(capped.length).toBe(MAX_PAUSED_PAGES);
    expect(capped[0]).toBe('https://x.com/post/15');
    expect(capped[capped.length - 1]).toBe(
      `https://x.com/post/${MAX_PAUSED_PAGES + 14}`,
    );
  });

  it('normalizes malformed and duplicate pausedPages in normalizeSettings', () => {
    const rawExcess = Array.from(
      { length: MAX_PAUSED_PAGES + 10 },
      (_, i) => `https://www.zhihu.com/question/${i}`,
    );
    const sanitized = normalizeSettings({
      pausedPages: [
        123,
        'chrome://settings',
        'https://www.zhihu.com/hot/?a=1',
        ...rawExcess,
        'HTTPS://www.zhihu.com/hot/#anchor',
      ],
    });

    expect(sanitized.pausedPages.length).toBe(MAX_PAUSED_PAGES);
    expect(sanitized.pausedPages[sanitized.pausedPages.length - 1]).toBe(
      'https://www.zhihu.com/hot',
    );
    expect(
      sanitized.pausedPages.filter((u) => u === 'https://www.zhihu.com/hot')
        .length,
    ).toBe(1);
    expect(normalizeSettings({ pausedPages: 'invalid' }).pausedPages).toEqual(
      [],
    );
  });

  it('persists and clears pausedPages via updateSettings in memory and chrome.storage.local', async () => {
    const pausedUrl = 'https://www.zhihu.com/question/12345?sort=created';
    const afterPauseMem = await updateSettings({
      pausedPages: setPagePaused([], pausedUrl, true),
    });
    expect(isPagePaused(afterPauseMem.pausedPages, pausedUrl)).toBe(true);
    expect((await getSettings()).pausedPages).toEqual([
      'https://www.zhihu.com/question/12345',
    ]);

    const afterClearMem = await updateSettings({
      pausedPages: setPagePaused(afterPauseMem.pausedPages, pausedUrl, false),
    });
    expect(afterClearMem.pausedPages).toEqual([]);
    expect((await getSettings()).pausedPages).toEqual([]);

    const store: Record<string, unknown> = {};
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(store, items);
          }),
        },
      },
    });

    const xUrl = 'https://x.com/home?tab=following';
    await updateSettings({
      pausedPages: setPagePaused([], xUrl, true),
    });
    const storedAfterPause = await getSettings();
    expect(storedAfterPause.pausedPages).toEqual(['https://x.com/home']);
    expect(isPagePaused(storedAfterPause.pausedPages, xUrl)).toBe(true);

    await updateSettings({
      pausedPages: setPagePaused(storedAfterPause.pausedPages, xUrl, false),
    });
    const storedAfterClear = await getSettings();
    expect(storedAfterClear.pausedPages).toEqual([]);
  });

  it('merges readPostIds incrementally via updateReadPostIds and skips no-op storage writes', async () => {
    const store: Record<string, unknown> = {};
    const setSpy = vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    });
    const changeListeners = new Set<
      (changes: Record<string, { newValue?: unknown }>, areaName: string) => void
    >();

    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: async (items: Record<string, unknown>) => {
            await setSpy(items);
            for (const cb of changeListeners) {
              cb({ [STORAGE_KEY]: { newValue: store[STORAGE_KEY] } }, 'local');
            }
          },
        },
        onChanged: {
          addListener: vi.fn((cb) => changeListeners.add(cb)),
          removeListener: vi.fn((cb) => changeListeners.delete(cb)),
        },
      },
    });

    const onUpdate = vi.fn();
    const unsubscribe = subscribeSettings(onUpdate);

    const first = await updateReadPostIds({ add: ['p1', 'p2', 'p1'] });
    expect(first.readPostIds).toEqual(['p2', 'p1']);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Adding the tail item again or removing a missing item is a strict no-op
    const noop = await updateReadPostIds({ add: ['p1'], remove: ['missing'] });
    expect(noop.readPostIds).toEqual(['p2', 'p1']);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Concurrent delta updates serialize cleanly without overwriting each other
    const [afterA, afterB] = await Promise.all([
      updateReadPostIds({ add: ['p3'], remove: ['p2'] }),
      updateReadPostIds({ add: ['p4'] }),
    ]);
    expect(afterA.readPostIds).toEqual(['p1', 'p3']);
    expect(afterB.readPostIds).toEqual(['p1', 'p3', 'p4']);
    expect(setSpy).toHaveBeenCalledTimes(3);

    // Exceeding MAX_READ_POST_IDS caps to latest entries
    const bulk = Array.from({ length: MAX_READ_POST_IDS + 20 }, (_, i) => `b-${i}`);
    const capped = await updateReadPostIds({ add: bulk });
    expect(capped.readPostIds).toHaveLength(MAX_READ_POST_IDS);
    expect(capped.readPostIds[0]).toBe('b-20');
    expect(capped.readPostIds[MAX_READ_POST_IDS - 1]).toBe(
      `b-${MAX_READ_POST_IDS + 19}`,
    );

    unsubscribe();
  });

  it('batches rapid markRead and toggleRead calls into one write via createReadPostIdBatcher', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSettings(listener);
    const batcher = createReadPostIdBatcher(30);

    batcher.markRead('a1');
    batcher.markRead('a2');
    batcher.toggleRead('a1', false);
    batcher.toggleRead('a3', true);
    expect(listener).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(listener).toHaveBeenCalledTimes(1);
    expect((await getSettings()).readPostIds).toEqual(['a2', 'a3']);

    // Flush writes immediately without waiting for timer
    batcher.markRead('a4');
    await batcher.flush();
    expect(listener).toHaveBeenCalledTimes(2);
    expect((await getSettings()).readPostIds).toEqual(['a2', 'a3', 'a4']);

    // Cancel discards pending changes
    batcher.markRead('a5');
    batcher.cancel();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(listener).toHaveBeenCalledTimes(2);
    expect((await getSettings()).readPostIds).toEqual(['a2', 'a3', 'a4']);

    unsubscribe();
  });

  it('clamps, normalizes, and persists custom terminalHeight', async () => {
    expect(DEFAULT_SETTINGS.terminalHeight).toBe(DEFAULT_TERMINAL_HEIGHT);
    expect(clampTerminalHeight(undefined)).toBe(DEFAULT_TERMINAL_HEIGHT);
    expect(clampTerminalHeight('tall')).toBe(DEFAULT_TERMINAL_HEIGHT);
    expect(clampTerminalHeight(Number.NaN)).toBe(DEFAULT_TERMINAL_HEIGHT);
    expect(clampTerminalHeight(40)).toBe(MIN_TERMINAL_HEIGHT);
    expect(clampTerminalHeight(2000)).toBe(MAX_TERMINAL_HEIGHT);
    expect(clampTerminalHeight(312.6)).toBe(313);

    expect(normalizeSettings({ terminalHeight: 50 }).terminalHeight).toBe(
      MIN_TERMINAL_HEIGHT,
    );
    expect(normalizeSettings({ terminalHeight: 999 }).terminalHeight).toBe(
      MAX_TERMINAL_HEIGHT,
    );
    expect(normalizeSettings({ terminalHeight: 340 }).terminalHeight).toBe(340);

    const updated = await updateSettings({ terminalHeight: 360 });
    expect(updated.terminalHeight).toBe(360);
    expect((await getSettings()).terminalHeight).toBe(360);
  });

  it('merges concurrent bookmarkDelta additions and deletions without dropping entries', async () => {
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
      updateSettings({
        bookmarkDelta: {
          id: 'post-1',
          bookmark: {
            id: 'post-1',
            title: 'First post',
            url: 'https://x.com/i/status/1',
            platform: 'x',
            savedAt: 100,
          },
        },
      }),
      updateSettings({
        bookmarkDelta: {
          id: 'post-2',
          bookmark: {
            id: 'post-2',
            title: 'Second post',
            url: 'https://x.com/i/status/2',
            platform: 'x',
            savedAt: 200,
          },
        },
      }),
    ]);

    const afterAdd = await getSettings();
    expect(Object.keys(afterAdd.localBookmarks).sort()).toEqual([
      'post-1',
      'post-2',
    ]);

    await Promise.all([
      updateSettings({
        bookmarkDelta: { id: 'post-1', bookmark: null },
      }),
      updateSettings({
        bookmarkDelta: {
          id: 'post-3',
          bookmark: {
            id: 'post-3',
            title: 'Third post',
            url: 'https://x.com/i/status/3',
            platform: 'x',
            savedAt: 300,
          },
        },
      }),
    ]);

    const afterDelete = await getSettings();
    expect(Object.keys(afterDelete.localBookmarks).sort()).toEqual([
      'post-2',
      'post-3',
    ]);
    expect(afterDelete.localBookmarks['post-1']).toBeUndefined();
  });
});
