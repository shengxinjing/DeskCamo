import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  DEFAULT_TERMINAL_HEIGHT,
} from '../src/core/storage';
import type { PlatformAdapter, UnifiedPost } from '../src/types';
import { DarkIdeView } from '../src/ui/DarkIdeView';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function createMockAdapter(
  overrides: Partial<PlatformAdapter> = {},
): PlatformAdapter {
  return {
    id: 'zhihu',
    displayName: 'zhihu.com',
    mode: 'dom-observer-overlay',
    matches: () => true,
    getTabs: () => [{ key: 'recommend', label: '推荐', kind: 'feed' }],
    switchTab: vi.fn(),
    start: () => () => {},
    expandPost: vi.fn(() => true),
    collapsePost: vi.fn(() => true),
    loadComments: vi.fn(),
    ...overrides,
  };
}

describe('DarkIdeView comments label, inline expand, and resizable comments drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 900,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders Comments (N) with full reply count, inline expand button, and resizable persisted comments drawer', () => {
    const adapter = createMockAdapter();
    const onChangeTerminalHeight = vi.fn();
    const onToggleTerminal = vi.fn();
    const onToggleFollow = vi.fn();
    const post: UnifiedPost = {
      id: 'ans-1',
      platform: 'zhihu',
      tabKey: 'recommend',
      title: '测试知乎问题',
      body: '这是一个折叠后的简短摘要...',
      author: { name: '答主' },
      publishedAt: '',
      metrics: { likes: 1234, replies: 250 },
      comments: [
        { id: 'c1', author: '路人甲', body: '第一条评论', likes: 5 },
        { id: 'c2', author: '路人乙', body: '第二条评论', likes: 2 },
      ],
      url: 'https://www.zhihu.com/question/1/answer/1',
      canExpand: true,
      isExpanded: false,
      canNativeAction: true,
    };

    act(() => {
      root.render(
        createElement(DarkIdeView, {
          adapter,
          settings: { ...DEFAULT_SETTINGS, terminalHeight: 240 },
          tabs: [{ key: 'recommend', label: '推荐', kind: 'feed' }],
          activeTabKey: 'recommend',
          posts: [post],
          selectedPostId: post.id,
          revealedMediaPostId: null,
          searchQuery: '',
          onlyBookmarks: false,
          explorerOpen: false,
          terminalOpen: true,
          searchOpen: false,
          onSelectPost: vi.fn(),
          onTogglePostMediaReveal: vi.fn(),
          onSwitchTab: vi.fn(),
          onChangeTemplate: vi.fn(),
          onToggleMediaMode: vi.fn(),
          onSwitchToSheet: vi.fn(),
          onToggleBoss: vi.fn(),
          onToggleExplorer: vi.fn(),
          onToggleTerminal,
          onChangeTerminalHeight,
          onToggleSearch: vi.fn(),
          onToggleOnlyBookmarks: vi.fn(),
          onSearchChange: vi.fn(),
          onToggleLocalBookmark: vi.fn(),
          onTriggerNativeAction: vi.fn(),
          onHoverMedia: vi.fn(),
          onToggleFollow,
        }),
      );
    });

    // Author button is in top-right header, not in bottom footer
    const headerAuthorBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('header button'),
    ).find((btn) => (btn.textContent ?? '').includes('关于作者'));
    expect(headerAuthorBtn).toBeDefined();
    const footerAuthorBtn = Array.from(
      container.querySelectorAll('footer button'),
    ).find(
      (btn) =>
        (btn.textContent ?? '').includes('关于作者') ||
        (btn.textContent ?? '').includes('关注作者'),
    );
    expect(footerAuthorBtn).toBeUndefined();
    act(() => {
      headerAuthorBtn!.click();
    });
    expect(onToggleFollow).toHaveBeenCalledTimes(1);

    const text = container.textContent ?? '';
    // Uses Comments (250) rather than Terminal (2)
    expect(text).toContain('Comments (250)');
    expect(text).toContain('COMMENTS (250)');
    expect(text).not.toContain('Terminal (');

    // Inline expand button triggers adapter.expandPost without navigating
    const inlineExpandBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => (btn.textContent ?? '').includes('Expand full content'),
    );
    expect(inlineExpandBtn).toBeDefined();
    act(() => {
      inlineExpandBtn!.click();
    });
    expect(adapter.expandPost).toHaveBeenCalledWith('ans-1');

    // Bottom drawer respects saved terminalHeight
    const separator = container.querySelector<HTMLElement>(
      '[role="separator"][aria-orientation="horizontal"]',
    );
    expect(separator).not.toBeNull();
    const drawerSection = separator!.closest('section');
    expect(drawerSection?.style.height).toBe('240px');

    // Dragging handle upward by 110px updates height live and persists 350px on pointerup
    act(() => {
      separator!.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          button: 0,
          clientY: 600,
        }),
      );
    });
    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointermove', {
          bubbles: true,
          clientY: 490,
        }),
      );
    });
    expect(drawerSection?.style.height).toBe('350px');

    act(() => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          clientY: 490,
        }),
      );
    });
    expect(onChangeTerminalHeight).toHaveBeenCalledWith(350);

    // Double-click resets back to default height
    act(() => {
      separator!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(onChangeTerminalHeight).toHaveBeenCalledWith(
      DEFAULT_TERMINAL_HEIGHT,
    );
  });
});
