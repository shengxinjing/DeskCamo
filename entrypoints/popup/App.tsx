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
  setSiteSkin,
  subscribeSettings,
  updateSettings,
} from '../../src/core/storage';
import {
  getAllSitePermissionStatuses,
  isUrlOriginGranted,
} from '../../src/core/sitePermissions';
import type {
  CodeTemplate,
  DeskCamoSettings,
  RuntimeMessage,
  RuntimeResponse,
  SettingsPatch,
  SiteId,
  SkinMode,
} from '../../src/types';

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

export default function App() {
  const [settings, setSettings] = useState<DeskCamoSettings>(DEFAULT_SETTINGS);
  const [grantedOrigins, setGrantedOrigins] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [activeTabUrl, setActiveTabUrl] = useState<string | null>(null);
  const [activeSiteId, setActiveSiteId] = useState<SiteId | null>(null);
  const [tabInjected, setTabInjected] = useState(false);
  const [bossActive, setBossActive] = useState(false);
  const [readingComments, setReadingComments] = useState(false);
  const [sitesExpanded, setSitesExpanded] = useState(false);
  const [bossEditorOpen, setBossEditorOpen] = useState(false);
  const [authorOpen, setAuthorOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshBrowserState = useCallback(async (): Promise<string[]> => {
    const [perms, tabs] = await Promise.all([
      chrome.permissions.getAll(),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);
    const nextOrigins = perms.origins ?? [];
    setGrantedOrigins(nextOrigins);

    const activeTab = tabs[0];
    const tabId = typeof activeTab?.id === 'number' ? activeTab.id : null;
    const url = activeTab?.url ?? '';
    const detected = detectSiteFromUrl(url, { watchNavigation: true });
    const feedPage = detectSiteFromUrl(url) !== null;
    setActiveTabId(tabId);
    setActiveTabUrl(activeTab?.url ?? null);

    if (tabId !== null && detected !== null) {
      try {
        const ping = (await chrome.tabs.sendMessage(tabId, {
          type: 'PING_CONTENT_SCRIPT',
        } satisfies RuntimeMessage)) as RuntimeResponse | undefined;
        const injected = Boolean(ping?.ok && ping?.injected);
        setTabInjected(injected);
        setBossActive(Boolean(ping?.bossActive));
        setReadingComments(!feedPage && injected && Boolean(ping?.readingComments));
      } catch {
        setTabInjected(false);
        setBossActive(false);
        setReadingComments(false);
      }
    } else {
      setTabInjected(false);
      setBossActive(false);
      setReadingComments(false);
    }

    setActiveSiteId(detected);
    setSettings(await getSettings(detected));
    return nextOrigins;
  }, []);

  useEffect(() => {
    void refreshBrowserState();
  }, [refreshBrowserState]);

  useEffect(() => {
    const unsubscribe = subscribeSettings((next) => {
      setSettings(next);
    }, activeSiteId);
    return unsubscribe;
  }, [activeSiteId]);

  const patchSettings = async (partial: SettingsPatch) => {
    await updateSettings(partial);
    setSettings(await getSettings(activeSiteId));
  };

  const isFeedPage = detectSiteFromUrl(activeTabUrl ?? '') !== null;
  const siteStatuses = getAllSitePermissionStatuses(grantedOrigins);
  const activeSiteConfig = activeSiteId ? SITE_REGISTRY[activeSiteId] : null;
  const activeSiteStatus = activeSiteId ? siteStatuses[activeSiteId] : null;
  const activeUrlGranted =
    activeSiteId !== null && isUrlOriginGranted(activeTabUrl, grantedOrigins);
  const activeSiteReady =
    activeSiteId !== null &&
    activeUrlGranted &&
    settings.enabledSites[activeSiteId];
  const pagePaused = Boolean(
    activeTabUrl && isPagePaused(settings.pausedPages, activeTabUrl),
  );
  const currentPageActive = activeSiteReady && !pagePaused && tabInjected;
  const sitePaused = activeSiteId && activeSiteStatus?.hasAnyGranted && !settings.enabledSites[activeSiteId];

  const isSiteOn = (siteId: SiteId): boolean =>
    siteStatuses[siteId].hasAnyGranted && settings.enabledSites[siteId];

  const totalEnabledCount = SITE_IDS.filter(isSiteOn).length;
  const otherSiteIds = activeSiteId
    ? SITE_IDS.filter((id) => id !== activeSiteId)
    : [...SITE_IDS];
  const otherEnabledCount = otherSiteIds.filter(isSiteOn).length;

  const handleToggleSiteSwitch = async (siteId: SiteId) => {
    const site = SITE_REGISTRY[siteId];
    const status = siteStatuses[siteId];
    const currentlyOn = isSiteOn(siteId);
    const desiredOn = !currentlyOn;

    if (desiredOn && status.missingOrigins.length > 0) {
      // Request optional host permission synchronously inside the click gesture.
      const granted = await chrome.permissions.request({
        origins: status.missingOrigins,
      });
      if (!granted) {
        setStatusNotice(`已取消开启 ${site.displayName}`);
        return;
      }
    }

    setBusy(true);
    try {
      const updates: SettingsPatch = {
        enabledSites: { [siteId]: desiredOn },
      };
      if (
        desiredOn &&
        siteId === activeSiteId &&
        activeTabUrl &&
        isPagePaused(settings.pausedPages, activeTabUrl)
      ) {
        updates.pagePause = { url: activeTabUrl, paused: false };
      }
      await patchSettings(updates);
      await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });

      if (siteId === activeSiteId && activeTabId !== null) {
        await sendRuntimeMessage({
          type: 'INJECT_ACTIVE_TAB',
          tabId: activeTabId,
          siteId,
          active: desiredOn,
        });
      }

      await refreshBrowserState();
      setStatusNotice(
        desiredOn
          ? `已开启 ${site.displayName}`
          : `已关闭 ${site.displayName}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteSiteOrigins = async (siteId: SiteId) => {
    const site = SITE_REGISTRY[siteId];
    const status = siteStatuses[siteId];
    const originsToRequest =
      status.missingOrigins.length > 0
        ? status.missingOrigins
        : getSiteOrigins(siteId);

    // Call chrome.permissions.request directly inside user click gesture.
    const granted = await chrome.permissions.request({
      origins: originsToRequest,
    });
    if (!granted) {
      setStatusNotice(`已取消补全 ${site.displayName}`);
      return;
    }

    setBusy(true);
    try {
      await sendRuntimeMessage({ type: 'SYNC_SITE_REGISTRATION' });
      if (
        siteId === activeSiteId &&
        activeTabId !== null &&
        isSiteOn(siteId) &&
        !pagePaused
      ) {
        await sendRuntimeMessage({
          type: 'INJECT_ACTIVE_TAB',
          tabId: activeTabId,
          siteId,
          active: true,
        });
      }
      await refreshBrowserState();
      setStatusNotice(`已开启 ${site.displayName} 支持的列表页`);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickActionCurrentTab = async () => {
    if (activeTabId === null || activeSiteId === null) {
      return;
    }

    const desiredActive = !currentPageActive;

    if (desiredActive && !activeUrlGranted) {
      const requestOrigins =
        activeSiteStatus && activeSiteStatus.missingOrigins.length > 0
          ? activeSiteStatus.missingOrigins
          : getSiteOrigins(activeSiteId);
      // Request optional host permission synchronously in the click handler.
      const granted = await chrome.permissions.request({
        origins: requestOrigins,
      });
      if (!granted) {
        setStatusNotice('已取消开启当前站点皮肤');
        return;
      }
    }

    setBusy(true);
    try {
      if (!desiredActive) {
        if (activeTabUrl) {
          await patchSettings({
            pagePause: { url: activeTabUrl, paused: true },
          });
        }
      } else {
        const updates: SettingsPatch = {};
        if (activeTabUrl && isPagePaused(settings.pausedPages, activeTabUrl)) {
          updates.pagePause = { url: activeTabUrl, paused: false };
        }
        if (!settings.enabledSites[activeSiteId]) {
          updates.enabledSites = { [activeSiteId]: true };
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
            : !isFeedPage
              ? null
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

  const handleClearCurrentPagePause = async () => {
    if (!activeTabUrl) {
      return;
    }
    setBusy(true);
    try {
      await patchSettings({
        pagePause: { url: activeTabUrl, paused: false },
      });
      setStatusNotice('已清除本页暂停');
      await refreshBrowserState();
    } finally {
      setBusy(false);
    }
  };

  const handleExitCommentOverlay = async () => {
    if (activeTabId === null || activeSiteId === null) {
      return;
    }
    setBusy(true);
    try {
      const res = await sendRuntimeMessage({
        type: 'INJECT_ACTIVE_TAB',
        tabId: activeTabId,
        siteId: activeSiteId,
        active: false,
      });
      if (res.ok) {
        setTabInjected(false);
        setReadingComments(false);
        setBossActive(false);
        setStatusNotice('已退出评论视图（查看原贴）');
      } else if (res.error) {
        setStatusNotice(res.error);
      }
      await refreshBrowserState();
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerBossKey = async () => {
    if (
      activeTabId === null ||
      activeSiteId === null ||
      (!isFeedPage && !tabInjected)
    ) {
      setStatusNotice(
        activeSiteId !== null && !isFeedPage && !tabInjected
          ? '当前为详情/非列表页 · 仅列表/热榜页或评论视图可使用老板键'
          : `请在已支持站点 (${SUPPORTED_SITES_LABEL}) 标签页中使用老板键`,
      );
      return;
    }
    if (!activeUrlGranted) {
      const requestOrigins =
        activeSiteStatus && activeSiteStatus.missingOrigins.length > 0
          ? activeSiteStatus.missingOrigins
          : getSiteOrigins(activeSiteId);
      const granted = await chrome.permissions.request({
        origins: requestOrigins,
      });
      if (!granted) {
        return;
      }
      const perms = await chrome.permissions.getAll();
      setGrantedOrigins(perms.origins ?? []);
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
      await refreshBrowserState();
    } finally {
      setBusy(false);
    }
  };

  const renderSiteRow = (siteId: SiteId, isPinned: boolean) => {
    const site = SITE_REGISTRY[siteId];
    const status = siteStatuses[siteId];
    const siteOn = isSiteOn(siteId);
    const isPartialOn = siteOn && status.state === 'partial';
    const dotClass = isPartialOn
      ? 'bg-amber-400'
      : siteOn
        ? 'bg-emerald-400'
        : 'bg-slate-600';

    return (
      <div
        key={siteId}
        className={`flex items-center justify-between gap-2 text-xs py-1.5 px-2 rounded border ${
          isPinned
            ? 'border-sky-500/40 bg-sky-950/20'
            : 'bg-slate-950/60 border-slate-800/70'
        }`}
      >
        <div className="min-w-0 flex items-center gap-2">
          <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${dotClass}`} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-medium text-slate-200 truncate">
                {site.displayName}
              </span>
              {isPinned && (
                <span className="shrink-0 px-1 py-px rounded text-[9px] font-medium bg-sky-500/20 text-sky-300 border border-sky-500/30">
                  当前
                </span>
              )}
            </div>
            <div
              className={`text-[10px] truncate ${
                isPartialOn ? 'text-amber-300/90' : 'text-slate-500'
              }`}
            >
              {isPartialOn
                ? `${site.hostLabel} · 部分网址生效 (${status.grantedOrigins.length}/${site.origins.length})`
                : site.hostLabel}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-1.5">
          {isPartialOn && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCompleteSiteOrigins(siteId)}
              className="px-1.5 py-0.5 rounded bg-sky-600/90 hover:bg-sky-500 text-white text-[10px] disabled:opacity-50"
            >
              补全
            </button>
          )}
          <span
            className={`text-[11px] ${
              siteOn ? 'text-emerald-300' : 'text-slate-500'
            }`}
          >
            {siteOn ? '开启' : '关闭'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={siteOn}
            aria-label={`${site.displayName} 开关`}
            disabled={busy}
            onClick={() => void handleToggleSiteSwitch(siteId)}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors focus:outline-none focus:ring-1 focus:ring-sky-400 disabled:opacity-50 cursor-pointer ${
              siteOn ? 'bg-emerald-500' : 'bg-slate-700'
            }`}
          >
            <span
              aria-hidden="true"
              className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                siteOn ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>
    );
  };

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
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200">
              {activeSiteConfig
                ? `当前站点: ${activeSiteConfig.displayName}`
                : '当前标签页暂不支持'}
            </div>
            <div
              className={`text-[11px] ${
                activeSiteConfig &&
                !readingComments &&
                (pagePaused ||
                  (!activeUrlGranted && activeSiteStatus?.state === 'partial'))
                  ? 'text-amber-300/90'
                  : 'text-slate-400'
              }`}
            >
              {activeSiteConfig
                ? sitePaused
                  ? '本站已暂停 · 刷新或打开其他页面仍保持原样'
                  : readingComments
                    ? '伪装皮肤已生效 · 正在查看评论（Alt+V 切工作屏）'
                    : !isFeedPage
                      ? pagePaused
                        ? '仅此页已暂停 · 其他列表/热榜页仍使用阅读皮肤'
                        : !activeUrlGranted && activeSiteStatus?.state === 'partial'
                          ? '当前网址待开启 · 点击右侧启用'
                          : activeSiteReady
                            ? '当前为详情/非列表页 · 保持原网页，仅列表/热榜页自动换肤'
                            : '点击右侧开启本站 · 列表/热榜页自动应用皮肤'
                      : pagePaused
                        ? '仅此页已暂停 · 其他页面仍使用阅读皮肤'
                        : !activeUrlGranted && activeSiteStatus?.state === 'partial'
                          ? '当前网址待开启 · 点击右侧启用'
                          : currentPageActive
                            ? '伪装皮肤已生效 · Alt+V 切工作屏'
                            : activeSiteReady
                              ? '本站已开启 · 当前页尚未应用皮肤'
                              : '点击右侧一键开启伪装皮肤'
                : `支持站点: ${SUPPORTED_SITES_LABEL}`}
            </div>
          </div>

          {activeSiteConfig && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void (activeSiteReady
                ? handleToggleSiteSwitch(activeSiteConfig.id)
                : handleQuickActionCurrentTab())}
              className={`shrink-0 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                currentPageActive || readingComments || (activeSiteReady && !isFeedPage)
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  : 'bg-sky-600 hover:bg-sky-500 text-white'
              } disabled:opacity-50`}
            >
              {activeSiteReady ? '暂停本站' : sitePaused ? '恢复本站' : '开启皮肤'}
            </button>
          )}
        </div>
        {readingComments ? (
          <button type="button" disabled={busy} onClick={() => void handleExitCommentOverlay()}
            className="text-[11px] text-slate-400 underline hover:text-slate-200 disabled:opacity-50">
            退出评论视图（查看原贴）
          </button>
        ) : activeSiteReady && !isFeedPage ? (
          pagePaused ? (
            <button type="button" disabled={busy} onClick={() => void handleClearCurrentPagePause()}
              className="text-[11px] text-slate-400 underline hover:text-slate-200 disabled:opacity-50">
              清除本页暂停
            </button>
          ) : null
        ) : activeSiteReady ? (
          <button type="button" disabled={busy} onClick={() => void handleQuickActionCurrentTab()}
            className="text-[11px] text-slate-400 underline hover:text-slate-200 disabled:opacity-50">
            {currentPageActive ? '仅暂停当前页' : pagePaused ? '恢复当前页' : '开启当前页'}
          </button>
        ) : null}
      </section>

      {/* Skin Selector */}
      <section className="space-y-1.5">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          {activeSiteConfig ? `${activeSiteConfig.shortName} 阅读皮肤` : '默认阅读皮肤'}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(['ide', 'sheet'] as SkinMode[]).map((skinKey) => {
            const selected = settings.skin === skinKey;
            return (
              <button
                key={skinKey}
                type="button"
                onClick={() => void (activeSiteId ? setSiteSkin(activeSiteId, skinKey) : patchSettings({ skin: skinKey }))}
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
            disabled={busy || activeSiteId === null || (!isFeedPage && !tabInjected)}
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

      {/* Supported Sites */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            支持站点 Sites
          </div>
          <div className="flex items-center gap-1.5 shrink-0 text-[10px] text-slate-400">
            <span>
              已开启 {totalEnabledCount}/{SITE_IDS.length}
            </span>
          </div>
        </div>

        {activeSiteId !== null && renderSiteRow(activeSiteId, true)}

        <button
          type="button"
          aria-expanded={sitesExpanded}
          onClick={() => setSitesExpanded((prev) => !prev)}
          className="w-full flex items-center justify-between text-xs text-slate-300 hover:text-slate-100 py-1 px-1.5 rounded bg-slate-950/40 border border-slate-800/60 transition-colors"
        >
          <span className="truncate">
            {activeSiteId !== null
              ? `其他站点 (${otherSiteIds.length}) · 已开启 ${otherEnabledCount}/${otherSiteIds.length}`
              : `全部站点 (${SITE_IDS.length}) · 已开启 ${totalEnabledCount}/${SITE_IDS.length}`}
          </span>
          <span className="shrink-0 text-[11px] text-slate-500 ml-2">
            {sitesExpanded ? '收起' : '展开'}
          </span>
        </button>

        {sitesExpanded && (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {otherSiteIds.map((siteId) => renderSiteRow(siteId, false))}
          </div>
        )}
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
