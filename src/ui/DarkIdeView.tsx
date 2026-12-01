import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { BRAND_CONFIG } from '../config/brand';
import { XCommentControls } from './XCommentControls';
import {
  formatFileFooter,
  formatFileHeader,
  getCachedPostCodeLines,
  type CodeLine,
} from '../core/codeTemplates';
import {
  DEFAULT_TERMINAL_HEIGHT,
  MAX_TERMINAL_HEIGHT,
  MIN_TERMINAL_HEIGHT,
} from '../core/storage';
import type {
  CodeTemplate,
  DeskCamoSettings,
  MediaPeekInfo,
  PlatformAdapter,
  SiteTab,
  UnifiedPost,
} from '../types';
import { MediaAttachment } from './MediaAttachment';
import { useInfiniteLoadMore } from './useInfiniteLoadMore';
import { useVirtualList } from './useVirtualList';

export interface DarkIdeViewProps {
  adapter: PlatformAdapter;
  settings: DeskCamoSettings;
  tabs: SiteTab[];
  activeTabKey: string;
  posts: UnifiedPost[];
  selectedPostId: string | null;
  revealedMediaPostId: string | null;
  searchQuery: string;
  onlyBookmarks: boolean;
  explorerOpen: boolean;
  terminalOpen: boolean;
  searchOpen: boolean;
  autoLoadPaused?: boolean;
  onSelectPost: (postId: string) => void;
  onTogglePostMediaReveal: (postId: string) => void;
  onSwitchTab: (tabKey: string) => void;
  onChangeTemplate: (template: CodeTemplate) => void;
  onToggleMediaMode: () => void;
  onSwitchToSheet: () => void;
  onToggleBoss: () => void;
  onToggleExplorer: () => void;
  onToggleTerminal: () => void;
  onChangeTerminalHeight: (height: number) => void;
  onToggleSearch: () => void;
  onToggleOnlyBookmarks: () => void;
  onSearchChange: (q: string) => void;
  onToggleLocalBookmark: (post: UnifiedPost) => void;
  onTriggerNativeAction: (
    postId: string,
    action: 'like' | 'bookmark' | 'open',
  ) => void;
  onHoverMedia: (media: MediaPeekInfo | null) => void;
  onToggleFollow: () => void;
}

interface IdeBlockEntry {
  post: UnifiedPost;
  lines: readonly CodeLine[];
  startLine: number;
}

const TEMPLATE_EXT: Record<CodeTemplate, string> = {
  ts: 'ts',
  python: 'py',
  go: 'go',
  json: 'json',
};

const TEMPLATE_PILLS: Array<{ value: CodeTemplate; label: string }> = [
  { value: 'ts', label: 'TS' },
  { value: 'python', label: 'Python' },
  { value: 'go', label: 'Go' },
  { value: 'json', label: 'JSON' },
];

function formatCommentTime(raw?: string): string {
  if (!raw) {
    return '09:42:10';
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw.slice(0, 8) || '09:42:10';
  }
  return parsed.toTimeString().slice(0, 8);
}

function buildMediaChipText(post: UnifiedPost): string {
  const media = post.media ?? [];
  const imgCount = media.filter((m) => m.type === 'image').length;
  const vidCount = media.filter((m) => m.type === 'video').length;
  const parts: string[] = [];
  if (imgCount > 0) {
    parts.push(`${imgCount} image${imgCount > 1 ? 's' : ''}`);
  }
  if (vidCount > 0) {
    parts.push(`${vidCount} video${vidCount > 1 ? 's' : ''}`);
  }
  return `// [media: ${parts.join(', ')} - press Shift or click to show]`;
}

function renderCodeLine(
  line: CodeLine,
  displayLineNumber: number,
  reactKey: string,
) {
  const firstToken = line.tokens[0];
  const hasIndent =
    line.tokens.length > 1 &&
    firstToken?.kind === 'plain' &&
    /^[ \t]+$/.test(firstToken.text);
  const contentTokens = hasIndent ? line.tokens.slice(1) : line.tokens;

  return (
    <div key={reactKey} className="flex hover:bg-[#2a2d2e]/70">
      <span className="w-[40px] shrink-0 select-none pr-[10px] text-right text-[11px] text-[#858585]">
        {displayLineNumber}
      </span>
      {hasIndent ? (
        <span className="shrink-0 whitespace-pre">{firstToken.text}</span>
      ) : null}
      <span className="min-w-0 flex-1 max-w-[120ch] whitespace-pre-wrap break-words">
        {contentTokens.map((tok, idx) => (
          <span key={idx} className={`dc-tok-${tok.kind}`}>
            {tok.text}
          </span>
        ))}
      </span>
    </div>
  );
}

interface IdePostBlockProps {
  post: UnifiedPost;
  lines: readonly CodeLine[];
  startLine: number;
  isSelected: boolean;
  isLocalSaved: boolean;
  isLiked: boolean;
  isBookmarked: boolean;
  canExpand: boolean;
  isExpanded: boolean;
  showMedia: boolean;
  isCollapsedMediaMode: boolean;
  measureElement: (key: string, el: HTMLElement | null) => void;
  onSelectFromBlock: (postId: string) => void;
  onTogglePostMediaReveal: (postId: string) => void;
  onToggleLocalBookmark: (post: UnifiedPost) => void;
  onTriggerNativeAction: (
    postId: string,
    action: 'like' | 'bookmark' | 'open',
  ) => void;
  onExpandPost: (postId: string) => void;
  onCollapsePost: (postId: string) => void;
  onOpenPostTerminal: (postId: string) => void;
  onHoverMedia: (media: MediaPeekInfo | null) => void;
}

const IdePostBlock = memo(function IdePostBlock({
  post,
  lines,
  startLine,
  isSelected,
  isLocalSaved,
  isLiked,
  isBookmarked,
  canExpand,
  isExpanded,
  showMedia,
  isCollapsedMediaMode,
  measureElement,
  onSelectFromBlock,
  onTogglePostMediaReveal,
  onToggleLocalBookmark,
  onTriggerNativeAction,
  onExpandPost,
  onCollapsePost,
  onOpenPostTerminal,
  onHoverMedia,
}: IdePostBlockProps) {
  const wrapperRef = useCallback(
    (el: HTMLElement | null) => {
      measureElement(post.id, el);
    },
    [measureElement, post.id],
  );

  const commentCount = Math.max(
    post.metrics.replies ?? 0,
    post.comments?.length ?? 0,
  );

  return (
    <div ref={wrapperRef} style={{ paddingBottom: '8px' }}>
      <article
        onClick={() => onSelectFromBlock(post.id)}
        className={`rounded-[4px] border-l-2 py-[6px] pl-[6px] pr-[10px] transition-colors ${
          isSelected
            ? 'border-l-[#007acc] bg-[#252526]/70'
            : 'border-l-transparent hover:bg-[#252526]/40'
        }`}
      >
        {/* CodeLens Action Strip */}
        <div className="mb-[4px] ml-[48px] flex flex-wrap items-center gap-[10px] text-[11px] text-[#858585]">
          {post.platform !== 'weibo' && <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTriggerNativeAction(post.id, 'like');
            }}
            className={`hover:text-[#ffffff] ${isLiked ? 'text-[#f87171]' : ''}`}
          >
            {isLiked ? '♥ Liked' : '♡ Like'} ({post.metrics.likes ?? 0})
          </button>
          <span>|</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTriggerNativeAction(post.id, 'bookmark');
            }}
            className={`hover:text-[#ffffff] ${
              isBookmarked ? 'text-[#38bdf8]' : ''
            }`}
          >
            {isBookmarked ? 'Bookmark: On' : 'Bookmark'}
          </button>
          <span>|</span>
          </>}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLocalBookmark(post);
            }}
            className={`hover:text-[#ffffff] ${
              isLocalSaved ? 'text-[#facc15]' : ''
            }`}
          >
            {isLocalSaved ? '★ Saved' : '☆ Save Local'}
          </button>
          <span>|</span>
          {canExpand ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpandPost(post.id);
                }}
                className="text-[#4ec9b0] hover:text-[#ffffff]"
              >
                Expand Full
              </button>
              <span>|</span>
            </>
          ) : isExpanded ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCollapsePost(post.id);
                }}
                className="text-[#9cdcfe] hover:text-[#ffffff]"
              >
                Collapse
              </button>
              <span>|</span>
            </>
          ) : null}
          {post.platform !== 'weibo' && <><button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPostTerminal(post.id);
            }}
            className="hover:text-[#ffffff]"
          >
            Comments ({commentCount})
          </button>
          <span>|</span></>}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTriggerNativeAction(post.id, 'open');
            }}
            className="hover:text-[#ffffff]"
          >
            Open -&gt;
          </button>
        </div>

        {/* Formatted Code Lines */}
        <div className="text-[12.5px] leading-[1.55]">
          {lines.map((line, lineIdx) =>
            renderCodeLine(
              line,
              startLine + lineIdx,
              `${post.id}-line-${lineIdx}`,
            ),
          )}
        </div>

        {/* Inline Expand / Collapse Trigger */}
        {canExpand ? (
          <div className="mt-[4px] ml-[48px]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onExpandPost(post.id);
              }}
              className="inline-flex cursor-pointer items-center gap-[6px] rounded border border-[#2d4f3c] bg-[#1b2e24]/80 px-[8px] py-[2px] text-[11px] text-[#4ec9b0] hover:border-[#4ec9b0] hover:bg-[#1f3b2c] hover:text-[#ffffff]"
            >
              <span>// ▸ Expand full content (in-place)</span>
            </button>
          </div>
        ) : isExpanded ? (
          <div className="mt-[4px] ml-[48px]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCollapsePost(post.id);
              }}
              className="inline-flex cursor-pointer items-center gap-[6px] rounded border border-[#3c3c3c] bg-[#252526] px-[8px] py-[2px] text-[11px] text-[#9cdcfe] hover:border-[#007acc] hover:text-[#ffffff]"
            >
              <span>// ▾ Collapse full content</span>
            </button>
          </div>
        ) : null}

        {/* Media Shield (Collapsed vs Visible) */}
        {post.media && post.media.length > 0 ? (
          <div className="mt-[6px] ml-[48px]">
            {!showMedia ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onHoverMedia(null);
                  onSelectFromBlock(post.id);
                  onTogglePostMediaReveal(post.id);
                }}
                onMouseEnter={() => {
                  const first = post.media?.[0];
                  if (first) {
                    onHoverMedia({
                      url: first.url,
                      type: first.type,
                      alt: first.alt,
                      playableUrl: first.playableUrl,
                      isGif: first.isGif,
                      label: `${post.media?.length ?? 1} attachment(s) - release Shift to hide`,
                    });
                  }
                }}
                onMouseLeave={() => onHoverMedia(null)}
                className="inline-flex cursor-pointer items-center gap-[8px] rounded border border-dashed border-[#3c3c3c] bg-[#252526] px-[8px] py-[3px] text-[11px] text-[#94a3b8] hover:border-[#007acc] hover:text-[#d4d4d4]"
              >
                <span>{buildMediaChipText(post)}</span>
              </button>
            ) : (
              <div className="space-y-[6px]">
                {isCollapsedMediaMode ? (
                  <div className="inline-flex items-center gap-[8px] rounded border border-[#2d4f3c] bg-[#1b2e24] px-[8px] py-[2px] text-[11px] text-[#4ec9b0]">
                    <span>// media visible - press Shift to hide</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePostMediaReveal(post.id);
                      }}
                      className="rounded border border-[#3c3c3c] bg-[#252526] px-[5px] py-[1px] text-[10px] text-[#d4d4d4] hover:border-[#007acc]"
                    >
                      [Hide]
                    </button>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-[8px]">
                  {post.media.map((m, idx) => (
                    <MediaAttachment
                      key={`${post.id}-media-${idx}`}
                      media={m}
                      theme="ide"
                      postUrl={post.url}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </article>
    </div>
  );
});

export function DarkIdeView({
  adapter,
  settings,
  tabs,
  activeTabKey,
  posts,
  selectedPostId,
  revealedMediaPostId,
  searchQuery,
  onlyBookmarks,
  explorerOpen,
  terminalOpen,
  searchOpen,
  autoLoadPaused = false,
  onSelectPost,
  onTogglePostMediaReveal,
  onSwitchTab,
  onChangeTemplate,
  onToggleMediaMode,
  onSwitchToSheet,
  onToggleBoss,
  onToggleExplorer,
  onToggleTerminal,
  onChangeTerminalHeight,
  onToggleSearch,
  onToggleOnlyBookmarks,
  onSearchChange,
  onToggleLocalBookmark,
  onTriggerNativeAction,
  onHoverMedia,
  onToggleFollow,
}: DarkIdeViewProps) {
  const isOverlayMode = adapter.mode === 'dom-observer-overlay';
  const [terminalTab, setTerminalTab] = useState<'comments' | 'problems'>(
    'comments',
  );
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );
  const [draftTerminalHeight, setDraftTerminalHeight] = useState<number | null>(
    null,
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const mouseSelectedIdRef = useRef<string | null>(null);
  const prevSelectedPostIdRef = useRef<string | null>(selectedPostId);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const terminalOpenRef = useRef(terminalOpen);
  terminalOpenRef.current = terminalOpen;

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleResize = () => {
      setViewportHeight(window.innerHeight || 800);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const maxTerminalHeight = Math.max(
    MIN_TERMINAL_HEIGHT,
    Math.min(MAX_TERMINAL_HEIGHT, viewportHeight - 160),
  );
  const clampLiveTerminalHeight = useCallback(
    (rawHeight: number) =>
      Math.round(
        Math.min(maxTerminalHeight, Math.max(MIN_TERMINAL_HEIGHT, rawHeight)),
      ),
    [maxTerminalHeight],
  );
  const effectiveTerminalHeight = clampLiveTerminalHeight(
    draftTerminalHeight ?? settings.terminalHeight,
  );
  const isResizingTerminal = draftTerminalHeight !== null;

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      dragCleanupRef.current?.();
      const handleEl = event.currentTarget;
      const pointerId = event.pointerId;
      const startY = event.clientY;
      const startHeight = effectiveTerminalHeight;
      let latestHeight = startHeight;

      setDraftTerminalHeight(startHeight);

      try {
        handleEl.setPointerCapture(pointerId);
      } catch {
        // Ignore pointer capture errors in synthetic environments.
      }

      const bodyStyle =
        typeof document !== 'undefined' ? document.body?.style : null;
      const prevCursor = bodyStyle?.cursor ?? '';
      const prevUserSelect = bodyStyle?.userSelect ?? '';
      if (bodyStyle) {
        bodyStyle.cursor = 'ns-resize';
        bodyStyle.userSelect = 'none';
      }

      let finished = false;
      const onPointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) {
          return;
        }
        latestHeight = clampLiveTerminalHeight(
          startHeight + (startY - moveEvent.clientY),
        );
        setDraftTerminalHeight(latestHeight);
      };

      const finish = (commit: boolean) => {
        if (finished) {
          return;
        }
        finished = true;
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        try {
          if (handleEl.hasPointerCapture(pointerId)) {
            handleEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore pointer capture release errors.
        }
        if (bodyStyle) {
          bodyStyle.cursor = prevCursor;
          bodyStyle.userSelect = prevUserSelect;
        }
        dragCleanupRef.current = null;
        setDraftTerminalHeight(null);
        if (commit && latestHeight !== settings.terminalHeight) {
          onChangeTerminalHeight(latestHeight);
        }
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) {
          return;
        }
        finish(true);
      };

      const onPointerCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) {
          return;
        }
        finish(true);
      };

      dragCleanupRef.current = () => finish(false);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [
      clampLiveTerminalHeight,
      effectiveTerminalHeight,
      onChangeTerminalHeight,
      settings.terminalHeight,
    ],
  );

  const handleResizeDoubleClick = useCallback(() => {
    const resetHeight = clampLiveTerminalHeight(DEFAULT_TERMINAL_HEIGHT);
    onChangeTerminalHeight(resetHeight);
  }, [clampLiveTerminalHeight, onChangeTerminalHeight]);

  const handleResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        onChangeTerminalHeight(
          clampLiveTerminalHeight(effectiveTerminalHeight + 24),
        );
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        onChangeTerminalHeight(
          clampLiveTerminalHeight(effectiveTerminalHeight - 24),
        );
      }
    },
    [
      clampLiveTerminalHeight,
      effectiveTerminalHeight,
      onChangeTerminalHeight,
    ],
  );

  const ext = TEMPLATE_EXT[settings.codeTemplate];
  const bookmarkCount = Object.keys(settings.localBookmarks).length;

  const selectedIndex = useMemo(() => {
    if (!selectedPostId) {
      return posts.length > 0 ? 0 : -1;
    }
    const idx = posts.findIndex((p) => p.id === selectedPostId);
    return idx >= 0 ? idx : posts.length > 0 ? 0 : -1;
  }, [posts, selectedPostId]);

  const selectedPost =
    selectedIndex >= 0 ? (posts[selectedIndex] ?? null) : null;

  const headerLines = useMemo(
    () => formatFileHeader(adapter.id, activeTabKey, settings.codeTemplate),
    [adapter.id, activeTabKey, settings.codeTemplate],
  );

  const { blockEntries, footerLines } = useMemo(() => {
    let lineCursor = headerLines.length > 0 ? headerLines.length + 1 : 1;
    const entries: IdeBlockEntry[] = posts.map((post) => {
      const lines = getCachedPostCodeLines(post, settings.codeTemplate, 110);
      const startLine = lineCursor;
      lineCursor += lines.length;
      return { post, lines, startLine };
    });
    const footer = formatFileFooter(settings.codeTemplate, lineCursor);
    return { blockEntries: entries, footerLines: footer };
  }, [headerLines.length, posts, settings.codeTemplate]);

  const getItemKey = useCallback((entry: IdeBlockEntry) => entry.post.id, []);

  const estimateHeight = useCallback(
    (entry: IdeBlockEntry) => {
      const showMedia =
        settings.mediaMode === 'visible' ||
        revealedMediaPostId === entry.post.id;
      return (
        48 +
        entry.lines.length * 20 +
        (entry.post.canExpand || entry.post.isExpanded ? 28 : 0) +
        (entry.post.media?.length ? (showMedia ? 260 : 34) : 0)
      );
    },
    [revealedMediaPostId, settings.mediaMode],
  );

  const virtualList = useVirtualList({
    items: blockEntries,
    scrollRootRef,
    getItemKey,
    estimateHeight,
    overscan: 6,
    resetKey: `${activeTabKey}:${settings.codeTemplate}`,
  });
  const { scrollToIndex } = virtualList;

  useEffect(() => {
    const prevId = prevSelectedPostIdRef.current;
    prevSelectedPostIdRef.current = selectedPostId;
    if (!isOverlayMode || !selectedPostId || selectedPostId === prevId) {
      mouseSelectedIdRef.current = null;
      return;
    }
    if (mouseSelectedIdRef.current === selectedPostId) {
      mouseSelectedIdRef.current = null;
      return;
    }
    if (selectedIndex >= 0) {
      scrollToIndex(selectedIndex, 'nearest');
    }
  }, [isOverlayMode, scrollToIndex, selectedIndex, selectedPostId]);

  const handleSelectFromBlock = useCallback(
    (postId: string) => {
      mouseSelectedIdRef.current = postId;
      onSelectPost(postId);
    },
    [onSelectPost],
  );

  const handleExpandPost = useCallback(
    (postId: string) => {
      adapter.expandPost?.(postId);
    },
    [adapter],
  );

  const handleCollapsePost = useCallback(
    (postId: string) => {
      adapter.collapsePost?.(postId);
    },
    [adapter],
  );

  const handleOpenPostTerminal = useCallback(
    (postId: string) => {
      mouseSelectedIdRef.current = postId;
      onSelectPost(postId);
      setTerminalTab('comments');
      adapter.loadComments?.(postId);
      if (!terminalOpenRef.current) {
        onToggleTerminal();
      }
    },
    [adapter, onSelectPost, onToggleTerminal],
  );

  const handleManualLoadMore = useCallback(() => {
    adapter.loadMore?.();
  }, [adapter]);

  useInfiniteLoadMore({
    enabled: isOverlayMode && Boolean(adapter.loadMore),
    paused: autoLoadPaused,
    rootRef: scrollRootRef,
    sentinelRef,
    onLoadMore: handleManualLoadMore,
    itemCount: posts.length,
  });

  return (
    <div
      className={`fixed inset-0 z-[2147483640] flex flex-col dc-mono text-[#d4d4d4] ${
        isOverlayMode
          ? 'bg-[#1e1e1e] pointer-events-auto'
          : 'bg-transparent pointer-events-none'
      }`}
    >
      {/* Main Horizontal Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Left Activity Bar (48px) */}
        <aside className="flex w-[48px] shrink-0 flex-col items-center justify-between border-r border-[#2d2d2d] bg-[#333333] py-[8px] pointer-events-auto select-none">
          <div className="flex flex-col items-center gap-[6px]">
            <button
              type="button"
              title="Explorer"
              onClick={onToggleExplorer}
              className={`flex h-[34px] w-[34px] items-center justify-center rounded text-[12px] transition-colors ${
                explorerOpen
                  ? 'border-l-2 border-[#007acc] bg-[#252526] text-[#ffffff]'
                  : 'text-[#858585] hover:text-[#ffffff]'
              }`}
            >
              []
            </button>
            <button
              type="button"
              title="Search Filter"
              onClick={onToggleSearch}
              className={`flex h-[34px] w-[34px] items-center justify-center rounded text-[12px] transition-colors ${
                searchOpen || searchQuery
                  ? 'border-l-2 border-[#007acc] bg-[#252526] text-[#ffffff]'
                  : 'text-[#858585] hover:text-[#ffffff]'
              }`}
            >
              /?
            </button>
            <button
              type="button"
              title={`Bookmarks (${bookmarkCount})`}
              onClick={onToggleOnlyBookmarks}
              className={`flex h-[34px] w-[34px] items-center justify-center rounded text-[12px] transition-colors ${
                onlyBookmarks
                  ? 'border-l-2 border-[#eab308] bg-[#252526] text-[#facc15]'
                  : 'text-[#858585] hover:text-[#ffffff]'
              }`}
            >
              ★
            </button>
            <button
              type="button"
              title="Comments Panel"
              onClick={onToggleTerminal}
              className={`flex h-[34px] w-[34px] items-center justify-center rounded text-[12px] transition-colors ${
                terminalOpen
                  ? 'border-l-2 border-[#007acc] bg-[#252526] text-[#ffffff]'
                  : 'text-[#858585] hover:text-[#ffffff]'
              }`}
            >
              &gt;_
            </button>
          </div>

          <div className="flex flex-col items-center gap-[6px]">
            <button
              type="button"
              title="Switch to Cloud Sheet"
              onClick={onSwitchToSheet}
              className="flex h-[34px] w-[34px] items-center justify-center rounded text-[11px] font-bold text-[#4ade80] hover:bg-[#252526]"
            >
              #
            </button>
            <button
              type="button"
              title="Boss Key (Alt+V)"
              onClick={onToggleBoss}
              className="flex h-[34px] w-[34px] items-center justify-center rounded text-[11px] font-bold text-[#f87171] hover:bg-[#252526]"
            >
              !
            </button>
          </div>
        </aside>

        {/* Collapsible Explorer File Tree (220px) */}
        {explorerOpen ? (
          <aside className="flex w-[220px] shrink-0 flex-col border-r border-[#2d2d2d] bg-[#252526] text-[12px] pointer-events-auto select-none">
            <div className="flex h-[38px] items-center justify-between border-b border-[#2d2d2d] px-[12px] text-[11px] font-semibold tracking-wider text-[#bbbbbb]">
              <span>EXPLORER</span>
              <span className="text-[10px] text-[#858585]">{adapter.id}</span>
            </div>

            <div className="flex-1 overflow-y-auto py-[6px] dc-scroll-dark">
              <div className="px-[10px] py-[4px] text-[11px] font-semibold text-[#cccccc]">
                v deskcamo-workspace
              </div>
              <div className="px-[18px] py-[2px] text-[11px] text-[#9cdcfe]">
                v src/{adapter.id}
              </div>

              <div className="mt-[2px]">
                {tabs.map((tab, idx) => {
                  const isActive = tab.key === activeTabKey;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      title={`${tab.key}.${ext} (${tab.label})`}
                      onClick={() => onSwitchTab(tab.key)}
                      className={`flex w-full items-center justify-between px-[26px] py-[4px] text-left text-[11.5px] transition-colors ${
                        isActive
                          ? 'bg-[#37373d] text-[#ffffff]'
                          : 'text-[#cccccc] hover:bg-[#2a2d2e]'
                      }`}
                    >
                      <span className="truncate">
                        {tab.key}.{ext}
                      </span>
                      <span className="ml-[6px] shrink-0 text-[10px] text-[#858585]">
                        {idx < 9 ? `Alt+${idx + 1}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-[12px] border-t border-[#2d2d2d] px-[10px] pt-[8px]">
                <div className="mb-[4px] flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#858585]">
                  <span>Bookmarks ({bookmarkCount})</span>
                  {onlyBookmarks ? (
                    <button
                      type="button"
                      onClick={onToggleOnlyBookmarks}
                      className="text-[#007acc] hover:underline"
                    >
                      All
                    </button>
                  ) : null}
                </div>
                {bookmarkCount === 0 ? (
                  <div className="text-[11px] text-[#6b7280]">
                    No local bookmarks yet
                  </div>
                ) : (
                  <div className="space-y-[2px]">
                    {Object.values(settings.localBookmarks)
                      .slice(0, 8)
                      .map((bm) => (
                        <a
                          key={bm.id}
                          href={bm.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate rounded px-[4px] py-[2px] text-[11px] text-[#9cdcfe] no-underline hover:bg-[#2a2d2e]"
                        >
                          * {bm.title || bm.id}
                        </a>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        ) : null}

        {/* Editor Column */}
        <div
          className={`flex flex-1 flex-col min-w-0 ${
            isOverlayMode ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {/* Top Editor Tabs & Template Switcher (38px) */}
          <header className="flex h-[38px] shrink-0 items-center justify-between border-b border-[#2d2d2d] bg-[#252526] pointer-events-auto">
            <div className="flex flex-1 items-center overflow-x-auto dc-scroll-dark">
              {tabs.map((tab) => {
                const isActive = tab.key === activeTabKey;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => onSwitchTab(tab.key)}
                    className={`flex h-[38px] shrink-0 items-center gap-[6px] border-r border-[#2d2d2d] px-[12px] text-[12px] transition-colors ${
                      isActive
                        ? 'border-t-2 border-t-[#007acc] bg-[#1e1e1e] text-[#ffffff]'
                        : 'bg-[#2d2d2d] text-[#969696] hover:bg-[#2a2d2e] hover:text-[#d4d4d4]'
                    }`}
                  >
                    <span className="text-[#4ec9b0]">
                      {tab.kind === 'hot' ? '!' : '#'}
                    </span>
                    <span>
                      {tab.key}.{ext}
                    </span>
                    <span className="text-[10px] opacity-60">({tab.label})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-[4px] border-l border-[#2d2d2d] px-[8px]">
              {TEMPLATE_PILLS.map((pill) => {
                const active = settings.codeTemplate === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    onClick={() => onChangeTemplate(pill.value)}
                    className={`rounded px-[6px] py-[2px] text-[11px] transition-colors ${
                      active
                        ? 'bg-[#0e639c] text-[#ffffff]'
                        : 'bg-[#2d2d2d] text-[#9ca3af] hover:text-[#ffffff]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onSwitchToSheet}
                className="ml-[4px] rounded border border-[#3c3c3c] bg-[#2d2d2d] px-[7px] py-[2px] text-[11px] text-[#4ade80] hover:bg-[#3c3c3c]"
              >
                Sheet
              </button>
              <button
                type="button"
                onClick={onToggleFollow}
                title={BRAND_CONFIG.followBarTitleZh}
                className="ml-[2px] rounded border border-[#3c3c3c] bg-[#2d2d2d] px-[7px] py-[2px] text-[11px] font-medium text-[#fcd34d] hover:bg-[#3c3c3c]"
              >
                ★ {BRAND_CONFIG.followButtonLabelZh}
              </button>
            </div>
          </header>

          {/* Optional Search Bar */}
          {searchOpen ? (
            <div className="flex h-[36px] shrink-0 items-center gap-[8px] border-b border-[#2d2d2d] bg-[#252526] px-[12px] pointer-events-auto">
              <span className="text-[11px] text-[#858585]">FILTER:</span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter posts by keyword or author..."
                className="flex-1 rounded border border-[#3c3c3c] bg-[#1e1e1e] px-[8px] py-[3px] text-[12px] text-[#d4d4d4] outline-none focus:border-[#007acc]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="rounded px-[6px] py-[2px] text-[11px] text-[#9ca3af] hover:bg-[#3c3c3c]"
                >
                  Clear
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Editor Canvas */}
          {isOverlayMode ? (
            <div
              ref={scrollRootRef}
              className="flex-1 overflow-y-auto bg-[#1e1e1e] px-[10px] py-[8px] dc-scroll-dark pointer-events-auto"
            >
              {blockEntries.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-[8px] text-[12px] text-[#858585]">
                  <div>
                    // Waiting for feed nodes in DOM ({adapter.displayName} /{' '}
                    {activeTabKey})...
                  </div>
                  <div className="text-[11px]">
                    Zero-API mode reads rendered posts directly from the active
                    tab.
                  </div>
                </div>
              ) : (
                <div>
                  {headerLines.length > 0 ? (
                    <div className="mb-[8px] border-l-2 border-l-transparent pl-[6px] pr-[10px] text-[12.5px] leading-[1.55]">
                      {headerLines.map((line) =>
                        renderCodeLine(
                          line,
                          line.lineNumber,
                          `header-${line.lineNumber}`,
                        ),
                      )}
                    </div>
                  ) : null}

                  {virtualList.topSpacerHeight > 0 ? (
                    <div
                      aria-hidden="true"
                      style={{ height: `${virtualList.topSpacerHeight}px` }}
                    />
                  ) : null}

                  {virtualList.visibleItems.map(({ item: entry }) => {
                    const { post, lines, startLine } = entry;
                    const isSelected = selectedPost?.id === post.id;
                    const isLocalSaved = Boolean(
                      settings.localBookmarks[post.id],
                    );
                    const isLiked =
                      post.liked ?? adapter.isPostLiked?.(post.id) ?? false;
                    const isBookmarked =
                      post.bookmarked ??
                      adapter.isPostBookmarked?.(post.id) ??
                      false;
                    const canExpand =
                      post.canExpand ?? adapter.canExpandPost?.(post.id) ?? false;
                    const isExpanded =
                      post.isExpanded ??
                      adapter.isPostExpanded?.(post.id) ??
                      false;
                    const showMedia =
                      settings.mediaMode === 'visible' ||
                      revealedMediaPostId === post.id;

                    return (
                      <IdePostBlock
                        key={post.id}
                        post={post}
                        lines={lines}
                        startLine={startLine}
                        isSelected={isSelected}
                        isLocalSaved={isLocalSaved}
                        isLiked={isLiked}
                        isBookmarked={isBookmarked}
                        canExpand={canExpand}
                        isExpanded={isExpanded}
                        showMedia={showMedia}
                        isCollapsedMediaMode={settings.mediaMode === 'collapsed'}
                        measureElement={virtualList.measureElement}
                        onSelectFromBlock={handleSelectFromBlock}
                        onTogglePostMediaReveal={onTogglePostMediaReveal}
                        onToggleLocalBookmark={onToggleLocalBookmark}
                        onTriggerNativeAction={onTriggerNativeAction}
                        onExpandPost={handleExpandPost}
                        onCollapsePost={handleCollapsePost}
                        onOpenPostTerminal={handleOpenPostTerminal}
                        onHoverMedia={onHoverMedia}
                      />
                    );
                  })}

                  {virtualList.bottomSpacerHeight > 0 ? (
                    <div
                      aria-hidden="true"
                      style={{ height: `${virtualList.bottomSpacerHeight}px` }}
                    />
                  ) : null}

                  {footerLines.length > 0 ? (
                    <div className="border-l-2 border-l-transparent pl-[6px] pr-[10px] text-[12.5px] leading-[1.55]">
                      {footerLines.map((line) =>
                        renderCodeLine(
                          line,
                          line.lineNumber,
                          `footer-${line.lineNumber}`,
                        ),
                      )}
                    </div>
                  ) : null}

                  {adapter.loadMore && <div
                    ref={sentinelRef}
                    className="flex items-center justify-center py-[12px]"
                  >
                    <button
                      type="button"
                      onClick={handleManualLoadMore}
                      className="rounded border border-[#3c3c3c] bg-[#252526] px-[12px] py-[5px] text-[11px] text-[#cccccc] hover:border-[#007acc]"
                    >
                      // Sync More Posts from Host Stream
                    </button>
                  </div>}
                </div>
              )}
            </div>
          ) : (
            /* Mode A (Zhihu): transparent center passes clicks/scrolls straight to native DOM */
            <div className="flex-1 min-h-0 pointer-events-none" />
          )}

          {/* Collapsible Resizable Bottom COMMENTS / PROBLEMS Panel */}
          {terminalOpen ? (
            <section
              style={{ height: `${effectiveTerminalHeight}px` }}
              className="relative flex shrink-0 flex-col border-t border-[#3c3c3c] bg-[#1e1e1e] text-[11.5px] pointer-events-auto"
            >
              {/* Vertical Resize Handle */}
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="horizontal"
                aria-label="Resize comments panel height"
                aria-valuemin={MIN_TERMINAL_HEIGHT}
                aria-valuemax={maxTerminalHeight}
                aria-valuenow={effectiveTerminalHeight}
                title="Drag to resize height (double-click to reset)"
                onPointerDown={handleResizePointerDown}
                onDoubleClick={handleResizeDoubleClick}
                onKeyDown={handleResizeKeyDown}
                className={`group absolute inset-x-0 top-[-3px] z-10 flex h-[7px] cursor-ns-resize items-center justify-center touch-none select-none focus:outline-none ${
                  isResizingTerminal ? 'bg-[#007acc]/35' : ''
                }`}
              >
                <div
                  className={`h-[2px] w-full transition-colors ${
                    isResizingTerminal
                      ? 'bg-[#007acc]'
                      : 'bg-transparent group-hover:bg-[#007acc]/80 group-focus-visible:bg-[#007acc]'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute h-[3px] w-[36px] rounded-full transition-colors ${
                    isResizingTerminal
                      ? 'bg-[#38bdf8]'
                      : 'bg-[#4b5563]/70 group-hover:bg-[#38bdf8]'
                  }`}
                />
              </div>

              <div className="flex h-[28px] shrink-0 items-center justify-between border-b border-[#2d2d2d] px-[12px] select-none">
                <div className="flex items-center gap-[16px] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTerminalTab('comments')}
                    className={`pb-[2px] ${
                      terminalTab === 'comments'
                        ? 'border-b border-[#007acc] text-[#ffffff]'
                        : 'text-[#858585] hover:text-[#cccccc]'
                    }`}
                  >
                    {selectedPost
                      ? `COMMENTS (${Math.max(
                          selectedPost.metrics.replies ?? 0,
                          selectedPost.comments?.length ?? 0,
                        )})`
                      : 'COMMENTS'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTerminalTab('problems')}
                    className={`pb-[2px] ${
                      terminalTab === 'problems'
                        ? 'border-b border-[#007acc] text-[#ffffff]'
                        : 'text-[#858585] hover:text-[#cccccc]'
                    }`}
                  >
                    PROBLEMS (0)
                  </button>
                </div>
                <div className="flex items-center gap-[8px]">
                  {isResizingTerminal ? (
                    <span className="text-[10px] text-[#38bdf8]">
                      {effectiveTerminalHeight}px
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={onToggleTerminal}
                    className="rounded px-[6px] py-[1px] text-[11px] text-[#858585] hover:bg-[#2d2d2d] hover:text-[#ffffff]"
                  >
                    x
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-[12px] py-[8px] dc-scroll-dark">
                {terminalTab === 'comments' && selectedPost?.platform === 'x' && (
                  <XCommentControls adapter={adapter} post={selectedPost} />
                )}
                {terminalTab === 'problems' ? (
                  <div className="text-[#858585]">
                    No problems have been detected in the workspace.
                  </div>
                ) : selectedPost ? (
                  selectedPost.comments && selectedPost.comments.length > 0 ? (
                    <div className="space-y-[4px]">
                      {selectedPost.comments.map((c) => (
                        <div key={c.id} className="leading-[1.5]">
                          <span className="text-[#6a9955]">
                            [{formatCommentTime(c.publishedAt)} INFO]
                          </span>{' '}
                          <span className="text-[#9cdcfe]">{c.author}</span>{' '}
                          <span className="text-[#b5cea8]">
                            (likes={c.likes ?? 0}):
                          </span>{' '}
                          <span className="text-[#d4d4d4]">{c.body}</span>
                        </div>
                      ))}
                    </div>
                  ) : selectedPost.platform === 'x' || selectedPost.platform === 'weibo' ? null : (
                    <div className="space-y-[4px] text-[#cccccc]">
                      <div>
                        <span className="text-[#6a9955]">[INFO]</span> Selected:{' '}
                        <span className="text-[#4ec9b0]">
                          {selectedPost.title ?? selectedPost.id}
                        </span>
                      </div>
                      <div className="text-[#9ca3af]">
                        author={selectedPost.author.name}{' '}
                        {selectedPost.author.handle ?? ''} | likes=
                        {selectedPost.metrics.likes ?? 0} | comments=
                        {selectedPost.metrics.replies ?? 0}
                      </div>
                      <div className="text-[#858585]">
                        {adapter.loadComments
                          ? '// Tip: Click "Comments (N)" on a post to load native comments here.'
                          : isOverlayMode
                            ? '// Tip: Click "Open ->" on a post to load its /status/<id> thread replies into COMMENTS.'
                            : '// Tip: Click native comment button on the Zhihu card below to expand comments.'}
                      </div>
                    </div>
                  )
                ) : (
                  <div className="text-[#858585]">
                    // Select any post to inspect comments.
                  </div>
                )}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* Bottom Status Bar (24px) */}
      <footer className="flex h-[24px] shrink-0 items-center justify-between bg-[#007acc] px-[10px] text-[11px] text-[#ffffff] pointer-events-auto select-none">
        <div className="flex items-center gap-[12px] overflow-hidden">
          <span className="font-semibold">main*</span>
          <span className="truncate">
            {adapter.id}/{activeTabKey}.{ext}
          </span>
          <span className="opacity-85">{posts.length} items</span>
        </div>

        <div className="flex shrink-0 items-center gap-[10px]">
          <button
            type="button"
            onClick={onToggleMediaMode}
            className="rounded px-[4px] hover:bg-white/15"
          >
            Media:{' '}
            {settings.mediaMode === 'collapsed' ? 'Collapsed' : 'Visible'}
          </button>
          <button
            type="button"
            onClick={onToggleTerminal}
            className="rounded px-[4px] hover:bg-white/15"
          >
            Comments
          </button>
          <button
            type="button"
            onClick={onToggleBoss}
            className="rounded px-[4px] hover:bg-white/15"
          >
            Boss: Alt+V
          </button>
        </div>
      </footer>
    </div>
  );
}
