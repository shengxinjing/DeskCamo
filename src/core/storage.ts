import { SITE_IDS } from '../config/sites';
import type {
  CodeTemplate,
  DeskCamoSettings,
  LocalBookmark,
  MediaMode,
  ReadPostDelta,
  RuntimeResponse,
  SettingsPatch,
  SettingsWrite,
  SheetDensity,
  SiteId,
  SkinMode,
} from '../types';

export const STORAGE_KEY = 'deskcamo_settings_v1';
export const MAX_READ_POST_IDS = 500;
export const MAX_PAUSED_PAGES = 200;
export const DEFAULT_TERMINAL_HEIGHT = 200;
export const MIN_TERMINAL_HEIGHT = 120;
export const MAX_TERMINAL_HEIGHT = 720;

export function clampTerminalHeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_TERMINAL_HEIGHT;
  }
  return Math.round(
    Math.min(MAX_TERMINAL_HEIGHT, Math.max(MIN_TERMINAL_HEIGHT, value)),
  );
}

export const DEFAULT_SETTINGS: DeskCamoSettings = {
  skin: 'ide',
  codeTemplate: 'ts',
  mediaMode: 'collapsed',
  maskTab: true,
  bossKeyEnabled: true,
  customBossCode: '',
  customBossSheet: '',
  enabledSites: {
    zhihu: true,
    x: true,
    reddit: true,
    v2ex: true,
    xueqiu: true,
    binance: true,
    weibo: true,
  },
  localBookmarks: {},
  readPostIds: [],
  pausedPages: [],
  sheetDensity: 'compact',
  sheetWrap: false,
  terminalHeight: DEFAULT_TERMINAL_HEIGHT,
};

let memorySettings: DeskCamoSettings = cloneSettings(DEFAULT_SETTINGS);
const memorySkins = new Map<SiteId, SkinMode>();
const siteSkinKey = (site: SiteId) => `deskcamo_skin_${site}`;
const memoryListeners = new Set<(settings: DeskCamoSettings) => void>();
let writeQueue: Promise<void> = Promise.resolve();

function cloneSettings(settings: DeskCamoSettings): DeskCamoSettings {
  return {
    ...settings,
    enabledSites: { ...settings.enabledSites },
    localBookmarks: { ...settings.localBookmarks },
    readPostIds: [...settings.readPostIds],
    pausedPages: [...settings.pausedPages],
  };
}

export function normalizePausedPageKey(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const cleanPath =
      parsed.pathname.length > 1
        ? parsed.pathname.replace(/\/+$/, '') || '/'
        : '/';
    return `${parsed.origin.toLowerCase()}${cleanPath}`;
  } catch {
    return null;
  }
}

export function isPagePaused(
  pausedPages: readonly string[],
  rawUrl: string,
): boolean {
  const key = normalizePausedPageKey(rawUrl);
  if (!key) {
    return false;
  }
  return pausedPages.some((entry) => normalizePausedPageKey(entry) === key);
}

export function setPagePaused(
  pausedPages: readonly string[],
  rawUrl: string,
  paused: boolean,
): string[] {
  const key = normalizePausedPageKey(rawUrl);
  if (!key) {
    return [...pausedPages];
  }
  const filtered = pausedPages.filter(
    (entry) => normalizePausedPageKey(entry) !== key,
  );
  if (!paused) {
    return filtered;
  }
  return [...filtered, key].slice(-MAX_PAUSED_PAGES);
}

function isValidSkin(value: unknown): value is SkinMode {
  return value === 'ide' || value === 'sheet';
}

function isValidCodeTemplate(value: unknown): value is CodeTemplate {
  return value === 'ts' || value === 'python' || value === 'go' || value === 'json';
}

function isValidMediaMode(value: unknown): value is MediaMode {
  return value === 'collapsed' || value === 'visible';
}

function isValidSheetDensity(value: unknown): value is SheetDensity {
  return value === 'compact' || value === 'comfortable';
}

function normalizeReadPostIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) {
    return [];
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = ids.length - 1; i >= 0; i -= 1) {
    const item = ids[i];
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
      if (unique.length >= MAX_READ_POST_IDS) {
        break;
      }
    }
  }
  return unique.reverse();
}

function normalizePausedPages(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    const item = raw[i];
    if (typeof item !== 'string') {
      continue;
    }
    const key = normalizePausedPageKey(item);
    if (key && !seen.has(key)) {
      seen.add(key);
      unique.push(key);
      if (unique.length >= MAX_PAUSED_PAGES) {
        break;
      }
    }
  }
  return unique.reverse();
}

function normalizeBookmarks(raw: unknown): Record<string, LocalBookmark> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, LocalBookmark> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') {
      continue;
    }
    const candidate = val as Partial<LocalBookmark>;
    if (
      typeof candidate.id === 'string' &&
      typeof candidate.title === 'string' &&
      typeof candidate.url === 'string' &&
      typeof candidate.platform === 'string' &&
      typeof candidate.savedAt === 'number'
    ) {
      result[key] = {
        id: candidate.id,
        title: candidate.title,
        url: candidate.url,
        platform: candidate.platform,
        savedAt: candidate.savedAt,
      };
    }
  }
  return result;
}

export function normalizeSettings(raw: unknown): DeskCamoSettings {
  if (!raw || typeof raw !== 'object') {
    return cloneSettings(DEFAULT_SETTINGS);
  }
  const input = raw as Partial<DeskCamoSettings>;
  const rawSites = (input.enabledSites ?? {}) as Partial<Record<SiteId, unknown>>;
  const enabledSites = {} as Record<SiteId, boolean>;
  for (const siteId of SITE_IDS) {
    const candidate = rawSites[siteId];
    enabledSites[siteId] =
      typeof candidate === 'boolean'
        ? candidate
        : DEFAULT_SETTINGS.enabledSites[siteId];
  }

  return {
    skin: isValidSkin(input.skin) ? input.skin : DEFAULT_SETTINGS.skin,
    codeTemplate: isValidCodeTemplate(input.codeTemplate)
      ? input.codeTemplate
      : DEFAULT_SETTINGS.codeTemplate,
    mediaMode: isValidMediaMode(input.mediaMode)
      ? input.mediaMode
      : DEFAULT_SETTINGS.mediaMode,
    maskTab:
      typeof input.maskTab === 'boolean' ? input.maskTab : DEFAULT_SETTINGS.maskTab,
    bossKeyEnabled:
      typeof input.bossKeyEnabled === 'boolean'
        ? input.bossKeyEnabled
        : DEFAULT_SETTINGS.bossKeyEnabled,
    customBossCode:
      typeof input.customBossCode === 'string'
        ? input.customBossCode
        : DEFAULT_SETTINGS.customBossCode,
    customBossSheet:
      typeof input.customBossSheet === 'string'
        ? input.customBossSheet
        : DEFAULT_SETTINGS.customBossSheet,
    enabledSites,
    localBookmarks: normalizeBookmarks(input.localBookmarks),
    readPostIds: normalizeReadPostIds(input.readPostIds),
    pausedPages: normalizePausedPages(input.pausedPages),
    sheetDensity: isValidSheetDensity(input.sheetDensity)
      ? input.sheetDensity
      : DEFAULT_SETTINGS.sheetDensity,
    sheetWrap:
      typeof input.sheetWrap === 'boolean'
        ? input.sheetWrap
        : DEFAULT_SETTINGS.sheetWrap,
    terminalHeight: clampTerminalHeight(input.terminalHeight),
  };
}

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage !== 'undefined' &&
    typeof chrome.storage.local !== 'undefined'
  );
}

export async function getSettings(site?: SiteId | null): Promise<DeskCamoSettings> {
  if (!hasChromeStorage()) {
    const settings = cloneSettings(memorySettings);
    settings.skin = (site && memorySkins.get(site)) || settings.skin;
    return settings;
  }
  const stored = await chrome.storage.local.get(site ? [STORAGE_KEY, siteSkinKey(site)] : STORAGE_KEY);
  const settings = normalizeSettings(stored[STORAGE_KEY]);
  const override = site && stored[siteSkinKey(site)];
  if (isValidSkin(override)) settings.skin = override;
  return settings;
}

// One key per site lets different tabs save their view independently.
export async function setSiteSkin(site: SiteId, skin: SkinMode): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [siteSkinKey(site)]: skin });
  } else {
    memorySkins.set(site, skin);
    for (const listener of memoryListeners) listener(cloneSettings(memorySettings));
  }
}

function enqueueWrite(
  run: () => Promise<DeskCamoSettings>,
): Promise<DeskCamoSettings> {
  const queued = writeQueue.then(run, run);
  writeQueue = queued.then(
    () => undefined,
    () => undefined,
  );
  return queued;
}

async function persistSettings(
  next: DeskCamoSettings,
): Promise<DeskCamoSettings> {
  if (!hasChromeStorage()) {
    memorySettings = cloneSettings(next);
    for (const listener of memoryListeners) {
      listener(cloneSettings(next));
    }
    return cloneSettings(next);
  }

  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return cloneSettings(next);
}

// All extension contexts share the service worker's queue for the settings object.
async function requestSettingsWrite(message: SettingsWrite): Promise<DeskCamoSettings> {
  if (!hasChromeStorage() || !chrome.runtime?.sendMessage) {
    return applySettingsWrite(message);
  }
  const result: RuntimeResponse = await chrome.runtime.sendMessage(message);
  if (!result?.ok || !result.settings) throw new Error(result?.error ?? 'Could not save settings');
  return result.settings;
}

export function updateSettings(patch: SettingsPatch) {
  return requestSettingsWrite({ type: 'UPDATE_SETTINGS', patch });
}

export function updateReadPostIds(delta: ReadPostDelta) {
  return requestSettingsWrite({ type: 'UPDATE_READ_POSTS', delta });
}

export function applySettingsWrite(message: SettingsWrite): Promise<DeskCamoSettings> {
  return message.type === 'UPDATE_READ_POSTS'
    ? applyReadPostDelta(message.delta)
    : applySettingsPatch(message.patch);
}

function applySettingsPatch(
  partial: SettingsPatch,
): Promise<DeskCamoSettings> {
  return enqueueWrite(async () => {
    const current = await getSettings();
    let nextBookmarks = partial.localBookmarks ?? current.localBookmarks;
    if (partial.bookmarkDelta) {
      const { id, bookmark } = partial.bookmarkDelta;
      if (id) {
        const updated = { ...nextBookmarks };
        if (bookmark) {
          updated[id] = bookmark;
        } else {
          delete updated[id];
        }
        nextBookmarks = updated;
      }
    }
    const next = normalizeSettings({
      ...current,
      ...partial,
      enabledSites: {
        ...current.enabledSites,
        ...(partial.enabledSites ?? {}),
      },
      localBookmarks: nextBookmarks,
      readPostIds: partial.readPostIds ?? current.readPostIds,
      pausedPages: partial.pagePause
        ? setPagePaused(current.pausedPages, partial.pagePause.url, partial.pagePause.paused)
        : partial.pausedPages ?? current.pausedPages,
    });

    return persistSettings(next);
  });
}

function applyReadPostDelta(delta: ReadPostDelta): Promise<DeskCamoSettings> {
  const addList = delta.add ?? [];
  const removeList = delta.remove ?? [];

  return enqueueWrite(async () => {
    const current = await getSettings();
    if (addList.length === 0 && removeList.length === 0) {
      return cloneSettings(current);
    }

    const removeSet = new Set(
      removeList.filter((id) => typeof id === 'string' && id.length > 0),
    );
    const addValid = addList.filter(
      (id) => typeof id === 'string' && id.length > 0,
    );
    const addSet = new Set(addValid);

    const base = current.readPostIds.filter(
      (id) => !removeSet.has(id) && !addSet.has(id),
    );
    const dedupedAdd: string[] = [];
    const seenAdd = new Set<string>();
    for (let i = addValid.length - 1; i >= 0; i -= 1) {
      const id = addValid[i]!;
      if (!seenAdd.has(id)) {
        seenAdd.add(id);
        dedupedAdd.push(id);
      }
    }
    dedupedAdd.reverse();

    const combined = [...base, ...dedupedAdd];
    const nextReadIds =
      combined.length > MAX_READ_POST_IDS
        ? combined.slice(-MAX_READ_POST_IDS)
        : combined;

    const isIdentical =
      nextReadIds.length === current.readPostIds.length &&
      nextReadIds.every((id, idx) => id === current.readPostIds[idx]);

    if (isIdentical) {
      return cloneSettings(current);
    }

    const next = normalizeSettings({
      ...current,
      readPostIds: nextReadIds,
    });
    return persistSettings(next);
  });
}

export interface ReadPostIdBatcher {
  markRead: (id: string) => void;
  toggleRead: (id: string, shouldBeRead: boolean) => void;
  flush: () => Promise<void>;
  cancel: () => void;
}

export function createReadPostIdBatcher(delayMs = 250): ReadPostIdBatcher {
  const safeDelay = Math.max(0, delayMs);
  const pendingAdds = new Set<string>();
  const pendingRemoves = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pendingAdds.size === 0 && pendingRemoves.size === 0) {
      return;
    }
    const add = Array.from(pendingAdds);
    const remove = Array.from(pendingRemoves);
    pendingAdds.clear();
    pendingRemoves.clear();
    await updateReadPostIds({ add, remove });
  };

  const scheduleFlush = () => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, safeDelay);
  };

  return {
    markRead: (id: string) => {
      if (!id) {
        return;
      }
      pendingRemoves.delete(id);
      pendingAdds.delete(id);
      pendingAdds.add(id);
      scheduleFlush();
    },
    toggleRead: (id: string, shouldBeRead: boolean) => {
      if (!id) {
        return;
      }
      if (shouldBeRead) {
        pendingRemoves.delete(id);
        pendingAdds.delete(id);
        pendingAdds.add(id);
      } else {
        pendingAdds.delete(id);
        pendingRemoves.add(id);
      }
      scheduleFlush();
    },
    flush,
    cancel: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pendingAdds.clear();
      pendingRemoves.clear();
    },
  };
}

export function subscribeSettings(
  cb: (settings: DeskCamoSettings) => void,
  site?: SiteId | null,
): () => void {
  if (!hasChromeStorage() || typeof chrome.storage.onChanged === 'undefined') {
    const listener = (settings: DeskCamoSettings) =>
      cb({ ...settings, skin: (site && memorySkins.get(site)) || settings.skin });
    memoryListeners.add(listener);
    return () => {
      memoryListeners.delete(listener);
    };
  }

  let revision = 0;
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    if (site && (changes[STORAGE_KEY] || changes[siteSkinKey(site)])) {
      const current = ++revision;
      void getSettings(site).then(settings => {
        if (current === revision) cb(settings);
      });
      return;
    }
    if (!changes[STORAGE_KEY]) {
      return;
    }
    cb(normalizeSettings(changes[STORAGE_KEY].newValue));
  };

  chrome.storage.onChanged.addListener(listener);
  return () => {
    revision++;
    chrome.storage.onChanged.removeListener(listener);
  };
}

export function resetMemoryStorageForTests(): void {
  memorySettings = cloneSettings(DEFAULT_SETTINGS);
  memorySkins.clear();
  memoryListeners.clear();
  writeQueue = Promise.resolve();
}
