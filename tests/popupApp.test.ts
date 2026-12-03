import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../entrypoints/popup/App';
import {
  DEFAULT_SETTINGS,
  getSettings,
  resetMemoryStorageForTests,
  updateSettings,
} from '../src/core/storage';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

interface MockChromeOptions {
  tabUrl: string;
  grantedOrigins: string[];
  tabInjected?: boolean;
  bossActive?: boolean;
  readingComments?: boolean;
  requestResult?: boolean;
  removeResult?: boolean;
}

function setupMockChrome(options: MockChromeOptions) {
  let grantedOrigins = [...options.grantedOrigins];
  const tabInjected = options.tabInjected ?? false;
  const bossActive = options.bossActive ?? false;
  const readingComments = options.readingComments ?? false;

  const requestMock = vi.fn(async ({ origins }: { origins?: string[] }) => {
    if (options.requestResult === false) {
      return false;
    }
    if (origins) {
      for (const origin of origins) {
        if (!grantedOrigins.includes(origin)) {
          grantedOrigins.push(origin);
        }
      }
    }
    return true;
  });

  const removeMock = vi.fn(async ({ origins }: { origins?: string[] }) => {
    if (options.removeResult === false) {
      return false;
    }
    if (origins) {
      grantedOrigins = grantedOrigins.filter((o) => !origins.includes(o));
    }
    return true;
  });

  const sendMessageMock = vi.fn(async () => ({
    ok: true,
    injected: true,
  }));

  const tabSendMessageMock = vi.fn(
    async (_tabId: number, msg: { type: string }) => {
      if (msg.type === 'PING_CONTENT_SCRIPT') {
        return { ok: true, injected: tabInjected, bossActive, readingComments };
      }
      return { ok: true };
    },
  );

  vi.stubGlobal('chrome', {
    permissions: {
      getAll: vi.fn(async () => ({ origins: [...grantedOrigins] })),
      request: requestMock,
      remove: removeMock,
    },
    tabs: {
      query: vi.fn(async () => [{ id: 101, url: options.tabUrl }]),
      sendMessage: tabSendMessageMock,
    },
    runtime: {
      sendMessage: sendMessageMock,
    },
  });

  return {
    requestMock,
    removeMock,
    sendMessageMock,
    tabSendMessageMock,
    getGrantedOrigins: () => [...grantedOrigins],
  };
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function findButtonByText(
  container: HTMLElement,
  text: string,
  exact = false,
): HTMLButtonElement | undefined {
  const buttons = Array.from(container.querySelectorAll('button'));
  return buttons.find((btn) => {
    const content = btn.textContent?.trim() ?? '';
    return exact ? content === text : content.includes(text);
  });
}

function findSwitchBySiteLabel(
  container: HTMLElement,
  siteDisplayName: string,
): HTMLButtonElement | undefined {
  const switches = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[role="switch"]'),
  );
  return switches.find((btn) =>
    (btn.getAttribute('aria-label') ?? '').includes(siteDisplayName),
  );
}

describe('Popup App site toggle switches & collapsible site list', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    resetMemoryStorageForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderApp() {
    await act(async () => {
      root.render(createElement(App));
    });
    await flushMicrotasks();
  }

  it('pauses all Reddit paths from the primary action and keeps V2EX enabled', async () => {
    setupMockChrome({
      tabUrl: 'https://www.reddit.com/',
      grantedOrigins: ['https://www.reddit.com/*'],
      tabInjected: true,
    });
    await renderApp();
    const pause = findButtonByText(container, '暂停本站', true)!;
    await act(async () => pause.click());
    const saved = await getSettings();
    expect(saved.enabledSites).toMatchObject({ reddit: false, v2ex: true });
    expect(saved.pausedPages).toEqual([]);
    const resume = findButtonByText(container, '恢复本站', true)!;
    await act(async () => resume.click());
    expect((await getSettings()).enabledSites.reddit).toBe(true);
  });

  it('pins active supported site at the top with a plain toggle switch and collapses remaining 4 sites by default', async () => {
    setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: [],
    });

    await renderApp();

    expect(container.textContent).toContain('支持站点 Sites');
    expect(container.textContent).toContain('xueqiu.com');
    expect(container.textContent).toContain('当前');
    expect(container.textContent).not.toContain('授权');
    expect(container.textContent).not.toContain('撤销');
    expect(container.textContent).not.toContain('v2ex.com');
    expect(container.textContent).not.toContain('reddit.com');

    const xueqiuSwitch = findSwitchBySiteLabel(container, 'xueqiu.com');
    expect(xueqiuSwitch).toBeDefined();
    expect(xueqiuSwitch?.getAttribute('aria-checked')).toBe('false');

    const toggleBtn = findButtonByText(container, '其他站点 (6)');
    expect(toggleBtn).toBeDefined();
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn?.textContent).toContain('展开');

    await act(async () => {
      toggleBtn?.click();
    });
    await flushMicrotasks();

    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn?.textContent).toContain('收起');
    expect(container.textContent).toContain('zhihu.com');
    expect(container.textContent).toContain('v2ex.com');
    expect(container.textContent).toContain('reddit.com');
    expect(container.textContent).toContain('x.com');

    await act(async () => {
      toggleBtn?.click();
    });
    await flushMicrotasks();

    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('v2ex.com');
  });

  it('requests Chrome permission once on first switch ON, then toggles OFF/ON without reprompting or revoking', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: [],
      tabInjected: false,
    });

    await renderApp();

    const xueqiuSwitch = findSwitchBySiteLabel(container, 'xueqiu.com');
    expect(xueqiuSwitch?.getAttribute('aria-checked')).toBe('false');

    // First toggle ON: requests all origins for xueqiu once and injects active tab.
    await act(async () => {
      xueqiuSwitch?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledTimes(1);
    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://xueqiu.com/*', 'https://www.xueqiu.com/*'],
    });
    expect(mocks.sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'INJECT_ACTIVE_TAB',
        siteId: 'xueqiu',
        active: true,
      }),
    );
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(container.textContent).toContain('已开启 1/7');

    // Toggle OFF: disables site cleanly WITHOUT removing host permission.
    await act(async () => {
      findSwitchBySiteLabel(container, 'xueqiu.com')?.click();
    });
    await flushMicrotasks();

    expect(mocks.removeMock).not.toHaveBeenCalled();
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('false');
    expect(container.textContent).toContain('已开启 0/7');

    // Toggle back ON: instant enable with zero additional Chrome permission prompt.
    await act(async () => {
      findSwitchBySiteLabel(container, 'xueqiu.com')?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledTimes(1);
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(container.textContent).toContain('已开启 1/7');
  });

  it('keeps switch OFF and shows non-technical cancel notice if user declines Chrome prompt', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: [],
      requestResult: false,
    });

    await renderApp();

    await act(async () => {
      findSwitchBySiteLabel(container, 'xueqiu.com')?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledTimes(1);
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('false');
    expect(container.textContent).toContain('已取消开启 xueqiu.com');
  });

  it('collapses all supported sites on unsupported tabs and expands on click', async () => {
    setupMockChrome({
      tabUrl: 'https://example.com/',
      grantedOrigins: ['https://www.zhihu.com/*'],
    });

    await renderApp();

    expect(container.textContent).toContain('当前标签页暂不支持');
    expect(container.textContent).toContain('已开启 1/7');

    const siteSection = Array.from(container.querySelectorAll('section')).find(
      (sec) => sec.textContent?.includes('支持站点 Sites'),
    );
    expect(siteSection).toBeDefined();
    const pinnedBadges = Array.from(
      siteSection?.querySelectorAll('span') ?? [],
    ).filter((el) => el.textContent?.trim() === '当前');
    expect(pinnedBadges).toHaveLength(0);
    expect(siteSection?.textContent).not.toContain('zhihu.com');
    expect(siteSection?.textContent).not.toContain('v2ex.com');

    const toggleBtn = findButtonByText(container, '全部站点 (7)');
    expect(toggleBtn).toBeDefined();
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      toggleBtn?.click();
    });
    await flushMicrotasks();

    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true');
    expect(siteSection?.textContent).toContain('zhihu.com');
    expect(siteSection?.textContent).toContain('x.com');
    expect(siteSection?.textContent).toContain('reddit.com');
    expect(siteSection?.textContent).toContain('v2ex.com');
    expect(siteSection?.textContent).toContain('xueqiu.com');
    expect(siteSection?.textContent).toContain('binance.com/square');
    expect(siteSection?.textContent).toContain('微博热搜');
  });

  it('handles partial grant cleanly: shows 补全 button when ON and requests only missing origins on click', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: ['https://xueqiu.com/*'],
      tabInjected: true,
    });

    await renderApp();

    expect(findButtonByText(container, '暂停本站', true)).toBeDefined();
    expect(findButtonByText(container, '仅暂停当前页', true)).toBeDefined();
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(container.textContent).toContain('部分网址生效 (1/2)');

    const completeBtn = findButtonByText(container, '补全', true);
    expect(completeBtn).toBeDefined();

    await act(async () => {
      completeBtn?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledTimes(1);
    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://www.xueqiu.com/*'],
    });
    expect(container.textContent).toContain('已开启 xueqiu.com 支持的列表页');
  });

  it('requests missing alias origin when clicking 开启皮肤 on an ungranted alias', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://www.xueqiu.com/hots',
      grantedOrigins: ['https://xueqiu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    expect(container.textContent).toContain('当前网址待开启 · 点击右侧启用');

    const enableBtn = findButtonByText(container, '开启皮肤', true);
    expect(enableBtn).toBeDefined();

    await act(async () => {
      enableBtn?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledTimes(1);
    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://www.xueqiu.com/*'],
    });
    expect(mocks.sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'INJECT_ACTIVE_TAB',
        siteId: 'xueqiu',
        active: true,
      }),
    );
  });

  it('requests missing origins when toggling a paused partially-granted site back ON', async () => {
    await updateSettings({
      enabledSites: {
        ...DEFAULT_SETTINGS.enabledSites,
        xueqiu: false,
      },
    });

    const mocks = setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: ['https://xueqiu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    const xueqiuSwitch = findSwitchBySiteLabel(container, 'xueqiu.com');
    expect(xueqiuSwitch?.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      xueqiuSwitch?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://www.xueqiu.com/*'],
    });
    expect(
      findSwitchBySiteLabel(container, 'xueqiu.com')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
  });

  it('requests missing alias permission before triggering boss key on an ungranted alias', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://www.xueqiu.com/hots',
      grantedOrigins: ['https://xueqiu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    const bossBtn = findButtonByText(container, '立即切工作屏', true);
    expect(bossBtn).toBeDefined();

    await act(async () => {
      bossBtn?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://www.xueqiu.com/*'],
    });
    expect(mocks.sendMessageMock).toHaveBeenCalledWith({
      type: 'TOGGLE_BOSS_KEY',
      tabId: 101,
    });
  });

  it('does not unpause a manually paused active page when completing missing site origins', async () => {
    await updateSettings({
      pausedPages: ['https://xueqiu.com/hots'],
    });

    const mocks = setupMockChrome({
      tabUrl: 'https://xueqiu.com/hots',
      grantedOrigins: ['https://xueqiu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    const completeBtn = findButtonByText(container, '补全', true);
    expect(completeBtn).toBeDefined();

    await act(async () => {
      completeBtn?.click();
    });
    await flushMicrotasks();

    expect(mocks.requestMock).toHaveBeenCalledWith({
      origins: ['https://www.xueqiu.com/*'],
    });
    expect(mocks.sendMessageMock).toHaveBeenCalledWith({
      type: 'SYNC_SITE_REGISTRATION',
    });
    expect(mocks.sendMessageMock).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'INJECT_ACTIVE_TAB',
        active: true,
      }),
    );
  });

  it('recognizes supported non-feed pages, edits site skin, disables boss key, and toggles site cleanly', async () => {
    setupMockChrome({
      tabUrl: 'https://www.zhihu.com/question/123',
      grantedOrigins: ['https://www.zhihu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    expect(container.textContent).toContain('当前站点: zhihu.com');
    expect(container.textContent).toContain('zhihu.com 阅读皮肤');
    expect(container.textContent).toContain('当前');
    expect(container.textContent).toContain('当前为详情/非列表页 · 保持原网页，仅列表/热榜页自动换肤');
    expect(findButtonByText(container, '仅暂停当前页', true)).toBeUndefined();
    expect(findButtonByText(container, '开启当前页', true)).toBeUndefined();
    expect(findButtonByText(container, '立即切工作屏', true)?.disabled).toBe(true);

    // Edit Zhihu's site skin from the non-feed page
    const sheetBtn = findButtonByText(container, 'Cloud Sheet');
    expect(sheetBtn).toBeDefined();
    await act(async () => {
      sheetBtn?.click();
    });
    await flushMicrotasks();
    expect((await getSettings('zhihu')).skin).toBe('sheet');
    expect((await getSettings('x')).skin).toBe('ide');

    // Pause and resume site cleanly without claiming the non-feed page failed to apply skin
    await act(async () => {
      findButtonByText(container, '暂停本站', true)?.click();
    });
    await flushMicrotasks();
    expect((await getSettings()).enabledSites.zhihu).toBe(false);
    expect(container.textContent).toContain('本站已暂停 · 刷新或打开其他页面仍保持原样');

    await act(async () => {
      findButtonByText(container, '恢复本站', true)?.click();
    });
    await flushMicrotasks();
    expect((await getSettings()).enabledSites.zhihu).toBe(true);
    expect(container.textContent).toContain('当前为详情/非列表页 · 保持原网页，仅列表/热榜页自动换肤');
    expect(container.textContent).not.toContain('当前页尚未应用皮肤');
    expect(container.textContent).not.toContain('已恢复当前页皮肤');
  });

  it('allows clearing a stale pausedPages entry on a supported non-feed page', async () => {
    await updateSettings({
      pausedPages: ['https://www.zhihu.com/question/123'],
    });

    setupMockChrome({
      tabUrl: 'https://www.zhihu.com/question/123',
      grantedOrigins: ['https://www.zhihu.com/*'],
      tabInjected: false,
    });

    await renderApp();

    const clearBtn = findButtonByText(container, '清除本页暂停', true);
    expect(clearBtn).toBeDefined();

    await act(async () => {
      clearBtn?.click();
    });
    await flushMicrotasks();

    expect((await getSettings()).pausedPages).toEqual([]);
  });

  it('recognizes active X comment overlay and exits cleanly without stranding pausedPages', async () => {
    const mocks = setupMockChrome({
      tabUrl: 'https://x.com/alice/status/123',
      grantedOrigins: ['https://x.com/*', 'https://twitter.com/*'],
      tabInjected: true,
      readingComments: true,
    });

    await renderApp();

    expect(container.textContent).toContain('当前站点: x.com');
    expect(container.textContent).toContain('伪装皮肤已生效 · 正在查看评论（Alt+V 切工作屏）');
    expect(findButtonByText(container, '立即切工作屏', true)?.disabled).toBe(false);

    const exitBtn = findButtonByText(container, '退出评论视图（查看原贴）', true);
    expect(exitBtn).toBeDefined();

    await act(async () => {
      exitBtn?.click();
    });
    await flushMicrotasks();

    expect(mocks.sendMessageMock).toHaveBeenCalledWith({
      type: 'INJECT_ACTIVE_TAB',
      tabId: 101,
      siteId: 'x',
      active: false,
    });
    expect((await getSettings()).pausedPages).toEqual([]);
    expect(container.textContent).toContain('当前站点: x.com');
  });
});
