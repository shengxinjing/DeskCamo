import type {
  CodeTemplate,
  DeskCamoSettings,
  LocalBookmark,
  MediaMode,
  SheetDensity,
  SiteId,
  SkinMode,
} from '../types';

export const STORAGE_KEY = 'deskcamo_settings_v1';
export const MAX_READ_POST_IDS = 500;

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
  },
  localBookmarks: {},
  readPostIds: [],
  sheetDensity: 'compact',
};

let memorySettings: DeskCamoSettings = cloneSettings(DEFAULT_SETTINGS);
const memoryListeners = new Set<(settings: DeskCamoSettings) => void>();
let writeQueue: Promise<void> = Promise.resolve();

function cloneSettings(settings: DeskCamoSettings): DeskCamoSettings {
  return {
    ...settings,
    enabledSites: { ...settings.enabledSites },
    localBookmarks: { ...settings.localBookmarks },
    readPostIds: [...settings.readPostIds],
  };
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
    enabledSites: {
      zhihu:
        typeof rawSites.zhihu === 'boolean'
          ? rawSites.zhihu
          : DEFAULT_SETTINGS.enabledSites.zhihu,
      x:
        typeof rawSites.x === 'boolean'
          ? rawSites.x
          : DEFAULT_SETTINGS.enabledSites.x,
    },
    localBookmarks: normalizeBookmarks(input.localBookmarks),
    readPostIds: normalizeReadPostIds(input.readPostIds),
    sheetDensity: isValidSheetDensity(input.sheetDensity)
      ? input.sheetDensity
      : DEFAULT_SETTINGS.sheetDensity,
  };
}

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage !== 'undefined' &&
    typeof chrome.storage.local !== 'undefined'
  );
}

export async function getSettings(): Promise<DeskCamoSettings> {
  if (!hasChromeStorage()) {
    return cloneSettings(memorySettings);
  }
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeSettings(stored[STORAGE_KEY]);
}

export function updateSettings(
  partial: Partial<DeskCamoSettings>,
): Promise<DeskCamoSettings> {
  const run = async (): Promise<DeskCamoSettings> => {
    const current = await getSettings();
    const next = normalizeSettings({
      ...current,
      ...partial,
      enabledSites: {
        ...current.enabledSites,
        ...(partial.enabledSites ?? {}),
      },
      localBookmarks: partial.localBookmarks ?? current.localBookmarks,
      readPostIds: partial.readPostIds ?? current.readPostIds,
    });

    if (!hasChromeStorage()) {
      memorySettings = cloneSettings(next);
      for (const listener of memoryListeners) {
        listener(cloneSettings(next));
      }
      return cloneSettings(next);
    }

    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    return cloneSettings(next);
  };

  const queued = writeQueue.then(run, run);
  writeQueue = queued.then(
    () => undefined,
    () => undefined,
  );
  return queued;
}

export function subscribeSettings(
  cb: (settings: DeskCamoSettings) => void,
): () => void {
  if (!hasChromeStorage() || typeof chrome.storage.onChanged === 'undefined') {
    memoryListeners.add(cb);
    return () => {
      memoryListeners.delete(cb);
    };
  }

  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) {
      return;
    }
    cb(normalizeSettings(changes[STORAGE_KEY].newValue));
  };

  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged.removeListener(listener);
  };
}

export function resetMemoryStorageForTests(): void {
  memorySettings = cloneSettings(DEFAULT_SETTINGS);
  memoryListeners.clear();
  writeQueue = Promise.resolve();
}
