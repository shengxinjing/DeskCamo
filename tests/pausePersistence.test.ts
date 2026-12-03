import { afterEach, expect, it, vi } from 'vitest';
import type { DeskCamoSettings, RuntimeMessage, RuntimeResponse } from '../src/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it.each(['page', 'site'])('keeps V2EX %s pause when a different tab finishes a pending read-marker write', async scope => {
  const url = 'https://www.v2ex.com/t/123';
  const stored: Record<string, DeskCamoSettings> = {};
  let started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  let respond!: (message: RuntimeMessage, sender: object, reply: (response: RuntimeResponse) => void) => void;
  vi.stubGlobal('defineBackground', (setup: () => void) => setup());
  const event = { addListener: vi.fn() };
  vi.stubGlobal('chrome', {
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
      set: async (entries: Record<string, DeskCamoSettings>) => {
        if (Object.values(entries).some(value => value.readPostIds.includes('topic-123'))) {
          started();
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        Object.assign(stored, entries);
      },
    }, onChanged: event },
    runtime: {
      id: 'deskcamo-test', onStartup: event, onInstalled: event,
      onMessage: { addListener: (fn: typeof respond) => { respond = fn; } },
      sendMessage: (msg: RuntimeMessage) => new Promise(resolve => respond(msg, {}, resolve)),
    },
    permissions: { onAdded: event, onRemoved: event },
    tabs: { onUpdated: event },
  });
  await import('../entrypoints/background');
  vi.resetModules();
  const tab = await import('../src/core/storage');
  vi.resetModules();
  const popup = await import('../src/core/storage');
  const pendingRead = tab.updateReadPostIds({ add: ['topic-123'] });
  await writing;
  const pause = scope === 'page'
    ? { pausedPages: popup.setPagePaused([], url, true) }
    : { enabledSites: { ...popup.DEFAULT_SETTINGS.enabledSites, v2ex: false } };
  await Promise.all([popup.updateSettings(pause), pendingRead]);

  const saved = await tab.getSettings();
  expect(saved.enabledSites.v2ex && !tab.isPagePaused(saved.pausedPages, url)).toBe(false);
  expect(saved.readPostIds).toContain('topic-123');
});

it('keeps bookmarks from two tabs when bookmarkDelta writes overlap', async () => {
  const stored: Record<string, DeskCamoSettings> = {};
  let firstStarted!: () => void;
  const writingFirst = new Promise<void>(resolve => { firstStarted = resolve; });
  let respond!: (message: RuntimeMessage, sender: object, reply: (response: RuntimeResponse) => void) => void;
  vi.stubGlobal('defineBackground', (setup: () => void) => setup());
  const event = { addListener: vi.fn() };
  vi.stubGlobal('chrome', {
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(stored[key]) }),
      set: async (entries: Record<string, DeskCamoSettings>) => {
        if (Object.values(entries).some(value => Boolean(value.localBookmarks?.['x:1']))) {
          firstStarted();
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        Object.assign(stored, entries);
      },
    }, onChanged: event },
    runtime: {
      id: 'deskcamo-test', onStartup: event, onInstalled: event,
      onMessage: { addListener: (fn: typeof respond) => { respond = fn; } },
      sendMessage: (msg: RuntimeMessage) => new Promise(resolve => respond(msg, {}, resolve)),
    },
    permissions: { onAdded: event, onRemoved: event },
    tabs: { onUpdated: event },
  });
  await import('../entrypoints/background');
  vi.resetModules();
  const tabA = await import('../src/core/storage');
  vi.resetModules();
  const tabB = await import('../src/core/storage');

  const writeA = tabA.updateSettings({
    bookmarkDelta: {
      id: 'x:1',
      bookmark: { id: 'x:1', title: 'A', url: 'https://x.com/i/status/1', platform: 'x', savedAt: 1 },
    },
  });
  await writingFirst;
  const writeB = tabB.updateSettings({
    bookmarkDelta: {
      id: 'x:2',
      bookmark: { id: 'x:2', title: 'B', url: 'https://x.com/i/status/2', platform: 'x', savedAt: 2 },
    },
  });
  await Promise.all([writeA, writeB]);

  const saved = await tabA.getSettings();
  expect(Object.keys(saved.localBookmarks).sort()).toEqual(['x:1', 'x:2']);
});
