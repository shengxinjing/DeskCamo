import { useCallback, useEffect, useState } from 'react';
import { BRAND_CONFIG } from '../../src/config/brand';
import { AuthorModal } from '../../src/ui/AuthorModal';
import {
  detectSiteFromUrl,
  getSiteOrigins,
  SITE_IDS,
  SITE_REGISTRY,
} from '../../src/config/sites';
import {
  DEFAULT_SETTINGS,
  getSettings,
  isPagePaused,
  setPagePaused,
  subscribeSettings,
  updateSettings,
} from '../../src/core/storage';
import type {
  CodeTemplate,
  DeskCamoSettings,
  RuntimeMessage,
  RuntimeResponse,
  SiteId,
  SkinMode,
} from '../../src/types';

type GrantedMap = Record<SiteId, boolean>;

const TEMPLATE_OPTIONS: Array<{ value: CodeTemplate; label: string }> = [
  { value: 'ts', label: 'TS' },
  { value: 'python', label: 'Python' },
  { value: 'go', label: 'Go' },
  { value: 'json', label: 'JSON' },
];

async function sendRuntimeMessage(message: RuntimeMessage): Promise<RuntimeResponse> {
  try {
    return (await chrome.runtime.sendMessage(message)) as RuntimeResponse;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const SUPPORTED_SITES_LABEL = SITE_IDS.map(
  (id) => SITE_REGISTRY[id].shortName,
).join(' / ');

function createEmptyGrantedMap(): GrantedMap {
  return SITE_IDS.reduce((acc, siteId) => {
    acc[siteId] = false;
    return acc;
  }, {} as GrantedMap);
}

async function readGrantedSites(): Promise<GrantedMap> {
  const perms = await chrome.permissions.getAll();
  const grantedSet = new Set(perms.origins ?? []);
  return SITE_IDS.reduce((acc, siteId) => {
    acc[siteId] = SITE_REGISTRY[siteId].origins.every((origin) =>
      grantedSet.has(origin),
    );
    return acc;
  }, {} as GrantedMap);
}

export default function App() {
  const [settings, setSettings] = useState<DeskCamoSettings>(DEFAULT_SETTINGS);
  const [grantedSites, setGrantedSites] = useState<GrantedMap>(() =>
    createEmptyGrantedMap(),
  );
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [activeTabUrl, setActiveTabUrl] = useState<string | null>(null);
  const [activeSiteId, setActiveSiteId] = useState<SiteId | null>(null);
  const [tabInjected, setTabInjected] = useState(false);
  const [bossActive, setBossActive] = useState(false);
  const [bossEditorOpen, setBossEditorOpen] = useState(false);
  const [authorOpen, setAuthorOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshBrowserState = useCallback(async () => {
    const [nextSettings, nextGranted, tabs] = await Promise.all([
      getSettings(),
      readGrantedSites(),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);
    setSettings(nextSettings);
    setGrantedSites(nextGranted);

    const activeTab = tabs[0];
    const tabId = typeof activeTab?.id === 'number' ? activeTab.id : null;
    const detected = activeTab?.url ? detectSiteFromUrl(activeTab.url) : null;
    setActiveTabId(tabId);
    setActiveTabUrl(activeTab?.url ?? null);
    setActiveSiteId(detected);

    if (tabId !== null && detected !== null) {
      try {
        const ping = (await chrome.tabs.sendMessage(tabId, {
          type: 'PING_CONTENT_SCRIPT',
        } satisfies RuntimeMessage)) as RuntimeResponse | undefined;
        setTabInjected(Boolean(ping?.ok && ping?.injected));
        setBossActive(Boolean(ping?.bossActive));
      } catch {
        setTabInjected(false);
        setBossActive(false);
      }
    } else {
      setTabInjected(false);
      setBossActive(false);
    }
  }, []);

  useEffect(() => {
    void refreshBrowserState();
    const unsubscribe = subscribeSettings((next) => {
      setSettings(next);
    });
    return unsubscribe;
  }, [refreshBrowserState]);

  const patchSettings = async (partial: Partial<DeskCamoSettings>) => {
    const updated = await updateSettings(partial);
    setSettings(updated);
  };

  const handleGrantSite = async (siteId: SiteId) => {
    // Call chrome.permissions.request directly inside user click gesture.
    const granted = await chrome.permissions.request({
      origins: getSiteOrigins(siteId),
    });
    if (!granted) {
      setStatusNotice(`未授予 ${SITE_REGISTRY[siteId].displayName} 访问权限`);
      return;
    }

    setBusy(true);
    try {
      await patchSettings({
        enabledSites: {
          ...settings.enabledSites,
          [siteId]: true,
        },
      });
      await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });
      await refreshBrowserState();
      setStatusNotice(`已启用 ${SITE_REGISTRY[siteId].displayName}`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSiteEnabled = async (siteId: SiteId) => {
    setBusy(true);
    try {
      const nextEnabled = !settings.enabledSites[siteId];
      await patchSettings({
        enabledSites: {
          ...settings.enabledSites,
          [siteId]: nextEnabled,
        },
      });
      await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });
      await refreshBrowserState();
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSite = async (siteId: SiteId) => {
    setBusy(true);
    try {
      await patchSettings({
        enabledSites: {
          ...settings.enabledSites,
          [siteId]: false,
        },
      });
      await chrome.permissions.remove({
        origins: getSiteOrigins(siteId),
      });
      await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });
      await refreshBrowserState();
      setStatusNotice(`已移除 ${SITE_REGISTRY[siteId].displayName} 域名权限`);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickActionCurrentTab = async () => {
    if (activeTabId === null || activeSiteId === null) {
      return;
    }

    const currentlyActive =
      grantedSites[activeSiteId] &&
      settings.enabledSites[activeSiteId] &&
      !pagePaused &&
      tabInjected;
    const desiredActive = !currentlyActive;

    if (desiredActive && !grantedSites[activeSiteId]) {
      // Request optional host permission synchronously in the click handler.
      const granted = await chrome.permissions.request({
        origins: getSiteOrigins(activeSiteId),
      });
      if (!granted) {
        setStatusNotice('需要授予当前站点权限才能应用皮肤');
        return;
      }
    }

    setBusy(true);
    try {
      if (!desiredActive) {
        if (activeTabUrl) {
          await patchSettings({
            pausedPages: setPagePaused(settings.pausedPages, activeTabUrl, true),
          });
        }
      } else {
        const updates: Partial<DeskCamoSettings> = {};
        if (activeTabUrl && isPagePaused(settings.pausedPages, activeTabUrl)) {
          updates.pausedPages = setPagePaused(
            settings.pausedPages,
            activeTabUrl,
            false,
          );
        }
        if (!settings.enabledSites[activeSiteId]) {
          updates.enabledSites = {
            ...settings.enabledSites,
            [activeSiteId]: true,
          };
        }
        if (Object.keys(updates).length > 0) {
          await patchSettings(updates);
        }
        await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });
      }
      const res = await sendRuntimeMessage({
        type: 'INJECT_ACTIVE_TAB',
        tabId: activeTabId,
        siteId: activeSiteId,
        active: desiredActive,
      });
      if (res.ok) {
        setTabInjected(Boolean(res.injected));
        setStatusNotice(
          !desiredActive
            ? '已暂停当前页（刷新后仍保持原样）'
            : pagePaused
              ? '已恢复当前页皮肤'
              : null,
        );
      } else if (res.error) {
        setStatusNotice(res.error);
      }
      await refreshBrowserState();
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerBossKey = async () => {
    if (activeTabId === null || activeSiteId === null) {
      setStatusNotice(
        `请在已支持站点 (${SUPPORTED_SITES_LABEL}) 标签页中使用老板键`,
      );
      return;
    }
    if (!grantedSites[activeSiteId]) {
      const granted = await chrome.permissions.request({
        origins: getSiteOrigins(activeSiteId),
      });
      if (!granted) {
        return;
      }
    }
    setBusy(true);
    try {
      const res = await sendRuntimeMessage({
        type: 'TOGGLE_BOSS_KEY',
        tabId: activeTabId,
      });
      if (res.ok) {
        setBossActive(Boolean(res.bossActive));
      } else if (res.error) {
        setStatusNotice(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const activeSiteConfig = activeSiteId ? SITE_REGISTRY[activeSiteId] : null;
  const activeSiteReady =
    activeSiteId !== null &&
    grantedSites[activeSiteId] &&
    settings.enabledSites[activeSiteId];
  const pagePaused = Boolean(
    activeTabUrl && isPagePaused(settings.pausedPages, activeTabUrl),
  );
  const currentPageActive = activeSiteReady && !pagePaused && tabInjected;

  return (
    <div className="w-[340px] bg-slate-950 text-slate-100 p-3.5 space-y-3 select-none">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/icon/48.png"
            alt="DeskCamo"
            className="w-8 h-8 rounded-lg border border-slate-800 bg-slate-900"
          />
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100">
              {BRAND_CONFIG.name} · {BRAND_CONFIG.zhName}
            </div>
            <div className="text-[11px] text-slate-400">
              v{BRAND_CONFIG.version} · Local-First MV3
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              activeSiteConfig
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                : 'bg-slate-900 text-slate-400 border-slate-800'
            }`}
          >
            {activeSiteConfig ? activeSiteConfig.shortName : 'Idle'}
          </span>
          <button
            type="button"
            onClick={() => setAuthorOpen(true)}
            title={BRAND_CONFIG.followBarTitleZh}
            className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 transition-colors cursor-pointer"
          >
            ★ {BRAND_CONFIG.followButtonCompactLabelZh}
          </button>
        </div>
      </header>

      {/* Current Tab Quick Action */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-200">
              {activeSiteConfig
                ? `当前站点: ${activeSiteConfig.displayName}`
                : '当前标签页暂不支持'}
            </div>
            <div
              className={`text-[11px] ${
                activeSiteConfig && pagePaused
                  ? 'text-amber-300/90'
                  : 'text-slate-400'
              }`}
            >
              {activeSiteConfig
                ? pagePaused
                  ? '当前页已暂停 · 刷新保持原样'
                  : activeSiteConfig.mode === 'css-skin'
                    ? '纯 CSS 换皮 · 保留原生交互'
                    : 'DOM Observer + Shadow DOM 隔离'
                : `支持站点: ${SUPPORTED_SITES_LABEL}`}
            </div>
          </div>

          {activeSiteConfig && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickActionCurrentTab()}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                currentPageActive
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  : 'bg-sky-600 hover:bg-sky-500 text-white'
              } disabled:opacity-50`}
            >
              {!grantedSites[activeSiteConfig.id]
                ? '授权并启用'
                : currentPageActive
                  ? '暂停当前页'
                  : pagePaused
                    ? '恢复当前页'
                    : '立即启用'}
            </button>
          )}
        </div>
      </section>

      {/* Skin Selector */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          阅读皮肤 Skin
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(['ide', 'sheet'] as SkinMode[]).map((skinKey) => {
            const selected = settings.skin === skinKey;
            return (
              <button
                key={skinKey}
                type="button"
                onClick={() => void patchSettings({ skin: skinKey })}
                className={`p-2 rounded-lg border text-left transition-all ${
                  selected
                    ? 'border-sky-500 bg-sky-950/40 text-slate-100'
                    : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">
                  {BRAND_CONFIG.skinLabels[skinKey]}
                </div>
                <div className="text-[10px] opacity-80 mt-0.5">
                  {skinKey === 'ide' ? '深色代码注释流' : '工作表行 + fx 栏'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* IDE Code Template */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            IDE 代码模板
          </span>
          <span className="text-[10px] text-slate-500">
            {settings.skin === 'ide' ? '生效中' : '切回 IDE 后生效'}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {TEMPLATE_OPTIONS.map((tpl) => {
            const selected = settings.codeTemplate === tpl.value;
            return (
              <button
                key={tpl.value}
                type="button"
                onClick={() => void patchSettings({ codeTemplate: tpl.value })}
                className={`py-1 rounded text-xs font-mono border transition-colors ${
                  selected
                    ? 'border-sky-500 bg-sky-950/60 text-sky-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                }`}
              >
                {tpl.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Shield Toggles & Boss Key */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          防社死护盾 Privacy Shield
        </div>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-slate-200">默认折叠图片/视频 (Shift 微窥)</span>
          <input
            type="checkbox"
            checked={settings.mediaMode === 'collapsed'}
            onChange={(e) =>
              void patchSettings({
                mediaMode: e.target.checked ? 'collapsed' : 'visible',
              })
            }
            className="accent-sky-500 h-3.5 w-3.5"
          />
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-slate-200">伪装标签页 Title 与图标</span>
          <input
            type="checkbox"
            checked={settings.maskTab}
            onChange={(e) => void patchSettings({ maskTab: e.target.checked })}
            className="accent-sky-500 h-3.5 w-3.5"
          />
        </label>

        <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-800/80">
          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={settings.bossKeyEnabled}
              onChange={(e) =>
                void patchSettings({ bossKeyEnabled: e.target.checked })
              }
              className="accent-sky-500 h-3.5 w-3.5"
            />
            <span className="text-slate-300">老板键 (Alt+V / Esc×2)</span>
          </label>

          <button
            type="button"
            disabled={busy || activeSiteId === null}
            onClick={() => void handleTriggerBossKey()}
            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
              bossActive
                ? 'border-amber-500 bg-amber-950/60 text-amber-300'
                : 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
            } disabled:opacity-40`}
          >
            {bossActive ? '退出工作屏' : '立即切工作屏'}
          </button>
        </div>
      </section>

      {/* Supported Sites Permissions */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          按需站点权限 Site Permissions
        </div>
        <div className="space-y-1.5">
          {SITE_IDS.map((siteId) => {
            const site = SITE_REGISTRY[siteId];
            const granted = grantedSites[siteId];
            const enabled = settings.enabledSites[siteId];
            return (
              <div
                key={siteId}
                className="flex items-center justify-between text-xs py-1 px-2 rounded bg-slate-950/60 border border-slate-800/70"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      granted && enabled
                        ? 'bg-emerald-400'
                        : granted
                          ? 'bg-amber-400'
                          : 'bg-slate-600'
                    }`}
                  />
                  <div>
                    <span className="font-medium text-slate-200">
                      {site.displayName}
                    </span>{' '}
                    <span className="text-[11px] text-slate-500">
                      {site.hostLabel}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {!granted ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGrantSite(siteId)}
                      className="px-2 py-0.5 rounded bg-sky-600/90 hover:bg-sky-500 text-white text-[11px]"
                    >
                      授权
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleSiteEnabled(siteId)}
                        className={`px-1.5 py-0.5 rounded text-[11px] border ${
                          enabled
                            ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                            : 'border-slate-700 bg-slate-800 text-slate-400'
                        }`}
                      >
                        {enabled ? '已开启' : '已暂停'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRevokeSite(siteId)}
                        className="px-1.5 py-0.5 rounded text-[11px] border border-slate-800 text-slate-400 hover:text-rose-300 hover:border-rose-800"
                      >
                        撤销
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Collapsible Custom Boss Screen */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
        <button
          type="button"
          onClick={() => setBossEditorOpen((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-slate-100"
        >
          <span>自定义老板键工作屏 (本地脱敏模板)</span>
          <span className="text-[11px] text-slate-500">
            {bossEditorOpen ? '收起' : '展开'}
          </span>
        </button>

        {bossEditorOpen && (
          <div className="mt-2 space-y-2">
            <div>
              <div className="text-[10px] text-slate-400 mb-1">
                {settings.skin === 'ide'
                  ? 'Dark IDE 伪装源码 (留空使用内置 TypeScript 工具代码)'
                  : 'Cloud Sheet 伪装行 CSV (留空使用内置 Q4 指标表)'}
              </div>
              <textarea
                rows={4}
                value={
                  settings.skin === 'ide'
                    ? settings.customBossCode
                    : settings.customBossSheet
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (settings.skin === 'ide') {
                    void patchSettings({ customBossCode: val });
                  } else {
                    void patchSettings({ customBossSheet: val });
                  }
                }}
                placeholder={
                  settings.skin === 'ide'
                    ? '粘贴脱敏后的工作代码片段...'
                    : '粘贴脱敏后的表格行, 例如: Q4-01,Parser,99.7%,Done'
                }
                className="w-full rounded border border-slate-700 bg-slate-950 p-2 text-[11px] font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>
        )}
      </section>

      {statusNotice && (
        <div className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-800/50 rounded px-2 py-1">
          {statusNotice}
        </div>
      )}

      {/* Footer */}
      <footer className="pt-1 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
        <span>{BRAND_CONFIG.taglineZh}</span>
        <span>MIT</span>
      </footer>

      <AuthorModal
        isOpen={authorOpen}
        onClose={() => setAuthorOpen(false)}
        subtitle={`${BRAND_CONFIG.zhName} · ${BRAND_CONFIG.taglineZh}`}
        compact
      />
    </div>
  );
}
