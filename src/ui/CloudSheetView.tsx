import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_CONFIG } from '../config/brand';
import { XCommentControls } from './XCommentControls';
import type {
  DeskCamoSettings,
  MediaPeekInfo,
  PlatformAdapter,
  SheetDensity,
  SiteTab,
  UnifiedPost,
} from '../types';
import { MediaAttachment } from './MediaAttachment';
import {
  getCachedSheetRowText,
  hasDistinctTitle,
  isSafeExternalUrl,
} from './sheetFormat';
import { useInfiniteLoadMore } from './useInfiniteLoadMore';
import { useVirtualList } from './useVirtualList';

export type SortMode = 'default' | 'likes' | 'replies';

export interface CloudSheetViewProps {
  adapter: PlatformAdapter;
  settings: DeskCamoSettings;
  tabs: SiteTab[];
  activeTabKey: string;
  posts: UnifiedPost[];
  selectedPostId: string | null;
  revealedMediaPostId: string | null;
  drawerOpen: boolean;
  searchQuery: string;
  minLikes: number;
  sortMode: SortMode;
  onlyBookmarks: boolean;
  autoLoadPaused?: boolean;
  onSelectPost: (postId: string) => void;
  onOpenDrawer: () => void;
  onToggleDrawer: () => void;
  onTogglePostMediaReveal: (postId: string) => void;
  onSwitchTab: (tabKey: string) => void;
  onSearchChange: (q: string) => void;
  onMinLikesChange: (minLikes: number) => void;
  onSortModeChange: (sortMode: SortMode) => void;
  onChangeDensity: (density: SheetDensity) => void;
  onToggleWrap: () => void;
  onToggleMediaMode: () => void;
  onToggleOnlyBookmarks: () => void;
  onSwitchToIde: () => void;
  onToggleBoss: () => void;
  onToggleLocalBookmark: (post: UnifiedPost) => void;
  onToggleReadPost: (postId: string) => void;
  onTriggerNativeAction: (
    postId: string,
    action: 'like' | 'bookmark' | 'open',
  ) => void;
  onHoverMedia: (media: MediaPeekInfo | null) => void;
  onToggleFollow: () => void;
}

function formatCompactMetric(n?: number): string {
  if (n === undefined || n === null) {
    return '-';
  }
  if (n >= 10000) {
    return `${(n / 1000).toFixed(1)}k`;
  }
  return String(n);
}

function hasActiveSelection(target: EventTarget | null): boolean {
  const root = target instanceof Node ? target.getRootNode() : null;
  const shadowSel =
    root && 'getSelection' in root
      ? (root as unknown as { getSelection?: () => Selection | null }).getSelection?.()
      : null;
  if (shadowSel?.toString()) {
    return true;
  }
  return Boolean(window.getSelection()?.toString());
}

interface SheetRowProps {
  post: UnifiedPost;
  rowIndex: number;
  isSelected: boolean;
  isSaved: boolean;
  isRead: boolean;
  sheetDensity: SheetDensity;
  sheetWrap: boolean;
  measureElement: (key: string, el: HTMLElement | null) => void;
  onSelectFromRow: (postId: string) => void;
  onReadReplies: (postId: string) => void;
  onOpenDrawer: () => void;
  onToggleLocalBookmark: (post: UnifiedPost) => void;
  onToggleReadPost: (postId: string) => void;
  onHoverMedia: (media: MediaPeekInfo | null) => void;
}

const SheetRow = memo(function SheetRow({
  post,
  rowIndex,
  isSelected,
  isSaved,
  isRead,
  sheetDensity,
  sheetWrap,
  measureElement,
  onSelectFromRow,
  onReadReplies,
  onOpenDrawer,
  onToggleLocalBookmark,
  onToggleReadPost,
  onHoverMedia,
}: SheetRowProps) {
  const rowRef = useCallback(
    (el: HTMLElement | null) => {
      measureElement(post.id, el);
    },
    [measureElement, post.id],
  );

  const authorText = post.author.handle
    ? `${post.author.name} (${post.author.handle})`
    : post.author.name;
  const rowText = getCachedSheetRowText(post);

  const fixedHeightClass = !sheetWrap
    ? sheetDensity === 'compact'
      ? 'h-[32px]'
      : 'h-[44px]'
    : '';
  const rowPadClass = sheetWrap
    ? sheetDensity === 'compact'
      ? 'py-[5px]'
      : 'py-[9px]'
    : 'flex items-center';

  return (
    <div
      ref={rowRef}
      onClick={(e) => {
        if (hasActiveSelection(e.target)) {
          return;
        }
        onSelectFromRow(post.id);
        onOpenDrawer();
      }}
      className={`grid cursor-pointer grid-cols-[44px_110px_140px_1fr_115px_86px] ${
        sheetWrap ? 'items-stretch' : 'items-center overflow-hidden'
      } ${fixedHeightClass} border-b border-[#e2e8f0] text-[12px] transition-colors ${
        isSelected
          ? 'bg-[#f0fdf4] ring-1 ring-inset ring-[#16a34a]'
          : rowIndex % 2 === 1
            ? 'bg-[#f8fafc] hover:bg-[#f1f5f9]'
            : 'bg-[#ffffff] hover:bg-[#f1f5f9]'
      }`}
    >
      <div
        className={`border-r border-[#e2e8f0] px-[6px] text-center font-mono text-[11px] text-[#64748b] ${
          sheetWrap ? rowPadClass : 'flex h-full items-center justify-center'
        }`}
      >
        {rowIndex + 1}
      </div>
      <div
        className={`border-r border-[#e2e8f0] px-[8px] ${
          sheetWrap ? rowPadClass : 'flex h-full items-center overflow-hidden'
        }`}
      >
        <span className="inline-block max-w-full truncate rounded-full bg-[#e0f2fe] px-[7px] py-[1px] text-[10.5px] font-medium text-[#0369a1]">
          {post.tabKey}
        </span>
      </div>
      <div
        className={`truncate border-r border-[#e2e8f0] px-[8px] text-[#334155] ${
          sheetWrap ? rowPadClass : 'flex h-full items-center'
        }`}
        title={authorText}
      >
        <span className="truncate">{authorText}</span>
      </div>
      <div
        className={`min-w-0 border-r border-[#e2e8f0] px-[8px] ${
          sheetWrap
            ? rowPadClass
            : 'flex h-full items-center gap-[6px] overflow-hidden'
        }`}
      >
        {sheetWrap ? (
          <div className="min-w-0">
            {rowText.distinctTitle ? (
              <div className="mb-[2px] whitespace-pre-wrap break-words font-semibold leading-[1.45] text-[#0f172a]">
                {rowText.distinctTitle}
              </div>
            ) : null}
            <div
              className={`whitespace-pre-wrap break-words leading-[1.6] ${
                isRead && !isSelected ? 'text-[#64748b]' : 'text-[#0f172a]'
              }`}
            >
              {rowText.body}
            </div>

            {post.media && post.media.length > 0 ? (
              <div className="mt-[4px]">
                <span
                  onMouseEnter={() => {
                    const first = post.media?.[0];
                    if (first) {
                      onHoverMedia({
                        url: first.url,
                        type: first.type,
                        alt: first.alt,
                        playableUrl: first.playableUrl,
                        isGif: first.isGif,
                        label: `${post.media?.length ?? 1} attachment(s)`,
                      });
                    }
                  }}
                  onMouseLeave={() => onHoverMedia(null)}
                  className="inline-block rounded border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-[5px] py-[1px] font-mono text-[10px] text-[#64748b]"
                >
                  [{post.media.length} media]
                </span>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <span
              className={`truncate ${
                isRead ? 'text-[#64748b]' : 'font-medium text-[#0f172a]'
              }`}
            >
              {rowText.singleLine}
            </span>
            {post.media && post.media.length > 0 ? (
              <span
                onMouseEnter={() => {
                  const first = post.media?.[0];
                  if (first) {
                    onHoverMedia({
                      url: first.url,
                      type: first.type,
                      alt: first.alt,
                      playableUrl: first.playableUrl,
                      isGif: first.isGif,
                      label: `${post.media?.length ?? 1} attachment(s)`,
                    });
                  }
                }}
                onMouseLeave={() => onHoverMedia(null)}
                className="shrink-0 rounded border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-[5px] py-[1px] font-mono text-[10px] text-[#64748b]"
              >
                [{post.media.length} media]
              </span>
            ) : null}
          </>
        )}
      </div>
      <div
        className={`border-r border-[#e2e8f0] px-[8px] text-right font-mono text-[11px] tabular-nums text-[#475569] ${
          sheetWrap ? rowPadClass : 'flex h-full items-center justify-end'
        }`}
      >
        {post.platform === 'x' ? (
          <>
            L:{formatCompactMetric(post.metrics.likes)}
            <button type="button" aria-label="Read replies" title="Read replies" className="ml-[6px] underline" onClick={e => {
              e.stopPropagation();
              onReadReplies(post.id);
            }}>
              R:{formatCompactMetric(post.metrics.replies)}
            </button>
          </>
        ) : post.platform === 'weibo' ? (post.metrics.heat || '-')
          : post.metrics.likes === undefined && post.metrics.heat ? post.metrics.heat
          : `L:${formatCompactMetric(post.metrics.likes)} R:${formatCompactMetric(post.metrics.replies)}`}
      </div>
      <div
        className={`flex justify-center gap-[4px] px-[6px] text-[11px] ${
          sheetWrap ? `items-start ${rowPadClass}` : 'h-full items-center'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleLocalBookmark(post);
          }}
          title="Save locally"
          className={
            isSaved ? 'text-[#eab308]' : 'text-[#94a3b8] hover:text-[#475569]'
          }
        >
          {isSaved ? '★' : '☆'}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleReadPost(post.id);
          }}
          title="Mark read"
          className={`rounded px-[4px] py-[1px] text-[10px] ${
            isRead
              ? 'bg-[#dcfce7] text-[#15803d]'
              : 'bg-[#f1f5f9] text-[#64748b]'
          }`}
        >
          {isRead ? 'Read' : 'New'}
        </button>
      </div>
    </div>
  );
});

export function CloudSheetView({
  adapter,
  settings,
  tabs,
  activeTabKey,
  posts,
  selectedPostId,
  revealedMediaPostId,
  drawerOpen,
  searchQuery,
  minLikes,
  sortMode,
  onlyBookmarks,
  autoLoadPaused = false,
  onSelectPost,
  onOpenDrawer,
  onToggleDrawer,
  onTogglePostMediaReveal,
  onSwitchTab,
  onSearchChange,
  onMinLikesChange,
  onSortModeChange,
  onChangeDensity,
  onToggleWrap,
  onToggleMediaMode,
  onToggleOnlyBookmarks,
  onSwitchToIde,
  onToggleBoss,
  onToggleLocalBookmark,
  onToggleReadPost,
  onTriggerNativeAction,
  onHoverMedia,
  onToggleFollow,
}: CloudSheetViewProps) {
  const isOverlayMode = adapter.mode === 'dom-observer-overlay';
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const mouseSelectedIdRef = useRef<string | null>(null);
  const prevSelectedPostIdRef = useRef<string | null>(selectedPostId);
  const [formulaExpanded, setFormulaExpanded] = useState(false);

  const selectedIndex = useMemo(() => {
    if (!selectedPostId) {
      return posts.length > 0 ? 0 : -1;
    }
    const idx = posts.findIndex((p) => p.id === selectedPostId);
    return idx >= 0 ? idx : posts.length > 0 ? 0 : -1;
  }, [posts, selectedPostId]);

  const selectedPost =
    selectedIndex >= 0 ? (posts[selectedIndex] ?? null) : null;
  const selectedRowText = useMemo(
    () => (selectedPost ? getCachedSheetRowText(selectedPost) : null),
    [selectedPost],
  );
  const selectedHasDistinctTitle = useMemo(
    () =>
      selectedPost
        ? hasDistinctTitle(selectedPost.title, selectedPost.body)
        : false,
    [selectedPost],
  );
  const readSet = useMemo(
    () => new Set(settings.readPostIds),
    [settings.readPostIds],
  );

  const fixedRowHeight = !settings.sheetWrap
    ? settings.sheetDensity === 'compact'
      ? 32
      : 44
    : undefined;

  const getItemKey = useCallback((post: UnifiedPost) => post.id, []);

  const estimateHeight = useCallback(
    (post: UnifiedPost) => {
      if (!settings.sheetWrap) {
        return settings.sheetDensity === 'compact' ? 32 : 44;
      }
      const rowText = getCachedSheetRowText(post);
      const chars =
        rowText.body.length + (rowText.distinctTitle?.length ?? 0);
      const approxLines = Math.max(1, Math.ceil(chars / 56));
      const mediaExtra = post.media && post.media.length > 0 ? 22 : 0;
      const basePad = settings.sheetDensity === 'compact' ? 14 : 22;
      return basePad + approxLines * 20 + mediaExtra;
    },
    [settings.sheetDensity, settings.sheetWrap],
  );

  const virtualList = useVirtualList({
    items: posts,
    scrollRootRef,
    getItemKey,
    estimateHeight,
    fixedItemHeight: fixedRowHeight,
    overscan: 6,
    resetKey: `${activeTabKey}:${settings.sheetWrap ? 'wrap' : 'nowrap'}:${settings.sheetDensity}`,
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

  const handleSelectFromRow = useCallback(
    (postId: string) => {
      mouseSelectedIdRef.current = postId;
      onSelectPost(postId);
    },
    [onSelectPost],
  );

  const handleManualLoadMore = useCallback(() => {
    adapter.loadMore?.();
  }, [adapter]);

  const handleReadReplies = useCallback((id: string) => {
    handleSelectFromRow(id);
    onOpenDrawer();
    adapter.loadComments?.(id);
  }, [adapter, handleSelectFromRow, onOpenDrawer]);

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
      className={`fixed inset-0 z-[2147483640] flex flex-col text-[#0f172a] ${
        isOverlayMode
          ? 'bg-[#ffffff] pointer-events-auto'
          : 'bg-transparent pointer-events-none'
      }`}
    >
      {/* Top Minimal Toolbar (38px) */}
      <header className="flex h-[38px] shrink-0 items-center justify-between gap-[8px] border-b border-[#e2e8f0] bg-[#f8fafc] px-[10px] text-[12px] pointer-events-auto">
        <div className="flex items-center gap-[8px] min-w-0">
          <span className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded bg-[#16a34a] text-[11px] font-bold text-white">
            S
          </span>
          <span className="hidden sm:inline font-semibold text-[#0f172a]">
            Cloud Sheet
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter keywords..."
            className="h-[26px] w-[170px] rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] text-[11.5px] text-[#0f172a] outline-none focus:border-[#16a34a]"
          />

          {adapter.id !== 'weibo' && <div className="flex items-center gap-[2px] rounded border border-[#cbd5e1] bg-[#ffffff] p-[2px]">
            {[
              { label: 'All', val: 0 },
              { label: '50+', val: 50 },
              { label: '500+', val: 500 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onMinLikesChange(opt.val)}
                className={`rounded px-[6px] py-[1px] text-[10.5px] ${
                  minLikes === opt.val
                    ? 'bg-[#16a34a] text-white'
                    : 'text-[#475569] hover:bg-[#f1f5f9]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>}

          {isOverlayMode && adapter.id !== 'weibo' ? (
            <select
              aria-label="Sort rows"
              value={sortMode}
              onChange={(e) => onSortModeChange(e.target.value as SortMode)}
              className="h-[26px] rounded border border-[#cbd5e1] bg-[#ffffff] px-[6px] text-[11px] text-[#334155] outline-none"
            >
              <option value="default">Sort: Default</option>
              <option value="likes">Sort: Likes</option>
              <option value="replies">Sort: Replies</option>
            </select>
          ) : null}

          <button
            type="button"
            onClick={onToggleOnlyBookmarks}
            className={`h-[26px] rounded border px-[7px] text-[11px] ${
              onlyBookmarks
                ? 'border-[#eab308] bg-[#fef9c3] text-[#854d0e]'
                : 'border-[#cbd5e1] bg-[#ffffff] text-[#475569] hover:bg-[#f1f5f9]'
            }`}
          >
            ★ Saved
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-[6px]">
          <button
            type="button"
            onClick={() =>
              onChangeDensity(
                settings.sheetDensity === 'compact' ? 'comfortable' : 'compact',
              )
            }
            className="h-[26px] rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
          >
            {settings.sheetDensity === 'compact' ? 'Compact' : 'Comfy'}
          </button>
          <button
            type="button"
            onClick={onToggleWrap}
            className={`h-[26px] rounded border px-[8px] text-[11px] ${
              settings.sheetWrap
                ? 'border-[#16a34a] bg-[#f0fdf4] font-medium text-[#15803d]'
                : 'border-[#cbd5e1] bg-[#ffffff] text-[#334155] hover:bg-[#f1f5f9]'
            }`}
          >
            {settings.sheetWrap ? 'Wrap: On' : 'Wrap: Off'}
          </button>
          <button
            type="button"
            onClick={onToggleMediaMode}
            className="h-[26px] rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
          >
            Media:{' '}
            {settings.mediaMode === 'collapsed' ? 'Collapsed' : 'Visible'}
          </button>
          <button
            type="button"
            onClick={onSwitchToIde}
            className="h-[26px] rounded border border-[#cbd5e1] bg-[#1e293b] px-[8px] text-[11px] font-medium text-[#e2e8f0] hover:bg-[#0f172a]"
          >
            Dark IDE
          </button>
          <button
            type="button"
            onClick={onToggleBoss}
            className="h-[26px] rounded border border-[#fecaca] bg-[#fef2f2] px-[8px] text-[11px] font-medium text-[#dc2626] hover:bg-[#fee2e2]"
          >
            Alt+V
          </button>
          <button
            type="button"
            onClick={onToggleFollow}
            title={BRAND_CONFIG.followBarTitleZh}
            className="h-[26px] rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] text-[11px] font-medium text-[#15803d] hover:bg-[#f0fdf4]"
          >
            ★ {BRAND_CONFIG.followButtonLabelZh}
          </button>
        </div>
      </header>

      {/* Top fx Formula Bar */}
      <div
        className={`flex shrink-0 border-b border-[#e2e8f0] bg-[#ffffff] px-[10px] text-[12px] pointer-events-auto ${
          formulaExpanded ? 'min-h-[32px] items-start' : 'h-[32px] items-center'
        }`}
      >
        <span
          className={`w-[46px] shrink-0 border-r border-[#e2e8f0] pr-[8px] text-center font-mono text-[11px] font-semibold text-[#475569] ${
            formulaExpanded ? 'py-[6px]' : ''
          }`}
        >
          D{selectedIndex >= 0 ? selectedIndex + 1 : 1}
        </span>
        <span
          className={`shrink-0 px-[8px] font-serif italic text-[#64748b] ${
            formulaExpanded ? 'py-[6px]' : ''
          }`}
        >
          fx
        </span>
        <div
          onClick={(e) => {
            if (hasActiveSelection(e.target)) {
              return;
            }
            setFormulaExpanded((prev) => !prev);
          }}
          className={`flex-1 cursor-pointer text-[12px] text-[#1e293b] ${
            formulaExpanded
              ? 'max-h-[120px] overflow-y-auto whitespace-pre-wrap break-words py-[6px] leading-[1.5] dc-scroll-light'
              : 'truncate'
          }`}
          title={selectedRowText?.body ?? ''}
        >
          {selectedRowText
            ? formulaExpanded
              ? selectedRowText.distinctTitle
                ? selectedRowText.body
                  ? `${selectedRowText.distinctTitle}\n${selectedRowText.body}`
                  : selectedRowText.distinctTitle
                : selectedRowText.body
              : selectedRowText.singleLine
            : 'Select a row to inspect details (j/k to move, Space to toggle)'}
        </div>
        <button
          type="button"
          aria-label="Toggle formula bar height"
          onClick={() => setFormulaExpanded((prev) => !prev)}
          className={`ml-[6px] shrink-0 rounded border border-[#cbd5e1] bg-[#f8fafc] px-[6px] py-[2px] text-[11px] text-[#334155] hover:bg-[#f1f5f9] ${
            formulaExpanded ? 'mt-[4px]' : ''
          }`}
        >
          {formulaExpanded ? '^' : 'v'}
        </button>
        {isOverlayMode ? (
          <button
            type="button"
            onClick={onToggleDrawer}
            className={`ml-[6px] shrink-0 rounded border border-[#cbd5e1] bg-[#f8fafc] px-[7px] py-[2px] text-[11px] text-[#334155] hover:bg-[#f1f5f9] ${
              formulaExpanded ? 'mt-[4px]' : ''
            }`}
          >
            {drawerOpen ? 'Hide Inspector' : 'Inspector (Space)'}
          </button>
        ) : null}
        {selectedPost && isSafeExternalUrl(selectedPost.url) ? (
          <a
            href={selectedPost.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`ml-[6px] shrink-0 rounded border border-[#16a34a] bg-[#f0fdf4] px-[7px] py-[2px] text-[11px] font-medium text-[#15803d] no-underline hover:bg-[#dcfce7] ${
              formulaExpanded ? 'mt-[4px]' : ''
            }`}
          >
            Original ↗
          </a>
        ) : null}
      </div>

      {/* Column Headers (28px) */}
      {isOverlayMode ? (
        <div className="grid h-[28px] shrink-0 grid-cols-[44px_110px_140px_1fr_115px_86px] items-center border-b border-[#cbd5e1] bg-[#f1f5f9] text-[11px] font-semibold text-[#475569] pointer-events-auto select-none">
          <div className="border-r border-[#cbd5e1] px-[6px] text-center">
            A #
          </div>
          <div className="border-r border-[#cbd5e1] px-[8px]">B Category</div>
          <div className="border-r border-[#cbd5e1] px-[8px]">{adapter.id === 'weibo' ? 'C 排名' : 'C Author'}</div>
          <div className="border-r border-[#cbd5e1] px-[8px]">
            {adapter.id === 'weibo' ? 'D 热搜话题' : 'D Title / Summary'}
          </div>
          <div className="border-r border-[#cbd5e1] px-[8px] text-right">
            {adapter.id === 'weibo' ? 'E 热度' : 'E Metrics'}
          </div>
          <div className="px-[8px] text-center">F Status</div>
        </div>
      ) : (
        <div className="grid h-[28px] shrink-0 grid-cols-[48px_1fr_196px] items-center border-b border-[#cbd5e1] bg-[#f1f5f9] text-[11px] font-semibold text-[#475569] pointer-events-auto select-none">
          <div className="border-r border-[#cbd5e1] px-[6px] text-center">
            A #
          </div>
          <div className="border-r border-[#cbd5e1] px-[12px]">
            B-D Category · Author · Title / Native Feed
          </div>
          <div className="px-[10px] text-right">E-F Metrics · Status</div>
        </div>
      )}

      {/* Main Content Area */}
      {isOverlayMode ? (
        <div className="flex flex-1 min-h-0 pointer-events-auto">
          {/* Spreadsheet Rows */}
          <div
            ref={scrollRootRef}
            className="flex-1 overflow-y-auto bg-[#ffffff] dc-scroll-light"
          >
            {posts.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-[6px] text-[12px] text-[#64748b]">
                <div>
                  No rows extracted yet for {adapter.displayName} /{' '}
                  {activeTabKey}.
                </div>
                <div className="text-[11px]">
                  Scroll or switch tabs to capture rendered DOM posts.
                </div>
              </div>
            ) : (
              <div>
                {virtualList.topSpacerHeight > 0 ? (
                  <div
                    aria-hidden="true"
                    style={{ height: `${virtualList.topSpacerHeight}px` }}
                  />
                ) : null}

                {virtualList.visibleItems.map(({ item: post, index }) => (
                  <SheetRow
                    key={post.id}
                    post={post}
                    rowIndex={index}
                    isSelected={selectedPost?.id === post.id}
                    isSaved={Boolean(settings.localBookmarks[post.id])}
                    isRead={readSet.has(post.id)}
                    sheetDensity={settings.sheetDensity}
                    sheetWrap={settings.sheetWrap}
                    measureElement={virtualList.measureElement}
                    onSelectFromRow={handleSelectFromRow}
                    onReadReplies={handleReadReplies}
                    onOpenDrawer={onOpenDrawer}
                    onToggleLocalBookmark={onToggleLocalBookmark}
                    onToggleReadPost={onToggleReadPost}
                    onHoverMedia={onHoverMedia}
                  />
                ))}

                {virtualList.bottomSpacerHeight > 0 ? (
                  <div
                    aria-hidden="true"
                    style={{ height: `${virtualList.bottomSpacerHeight}px` }}
                  />
                ) : null}

                {adapter.loadMore && <div
                  ref={sentinelRef}
                  className="flex items-center justify-center py-[12px]"
                >
                  <button
                    type="button"
                    onClick={handleManualLoadMore}
                    className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-[12px] py-[5px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    Load More Rows
                  </button>
                </div>}
              </div>
            )}
          </div>

          {/* Right Detail Drawer */}
          {drawerOpen && selectedPost ? (() => {
            const showInspectorMedia =
              settings.mediaMode === 'visible' ||
              revealedMediaPostId === selectedPost.id;
            const isLiked =
              selectedPost.liked ??
              adapter.isPostLiked?.(selectedPost.id) ??
              false;
            const isBookmarked =
              selectedPost.bookmarked ??
              adapter.isPostBookmarked?.(selectedPost.id) ??
              false;
            const canExpand =
              selectedPost.canExpand ??
              adapter.canExpandPost?.(selectedPost.id) ??
              false;
            const isExpanded =
              selectedPost.isExpanded ??
              adapter.isPostExpanded?.(selectedPost.id) ??
              false;

            return (
              <aside className="flex w-[420px] max-w-[44vw] shrink-0 flex-col border-l border-[#cbd5e1] bg-[#f8fafc] pointer-events-auto">
                <div className="flex items-center justify-between border-b border-[#e2e8f0] px-[12px] py-[8px]">
                  <span className="text-[12px] font-semibold text-[#0f172a]">
                    Row Inspector ({selectedPost.author.name})
                  </span>
                  <button
                    type="button"
                    onClick={onToggleDrawer}
                    className="rounded px-[6px] py-[2px] text-[11px] text-[#64748b] hover:bg-[#e2e8f0]"
                  >
                    x
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-[12px] text-[12.5px] leading-[1.6] dc-scroll-light">
                  <div className="mb-[6px] text-[11px] text-[#64748b]">
                    {selectedPost.author.name}{' '}
                    {selectedPost.author.handle ?? ''} · {selectedPost.publishedAt}
                  </div>
                  {selectedHasDistinctTitle && selectedRowText?.distinctTitle ? (
                    <h3 className="mb-[6px] text-[13px] font-semibold leading-[1.45] text-[#0f172a]">
                      {selectedRowText.distinctTitle}
                    </h3>
                  ) : null}
                  <div className="whitespace-pre-wrap break-words text-[#0f172a]">
                    {selectedRowText?.body ?? selectedPost.body}
                  </div>

                  {selectedPost.media && selectedPost.media.length > 0 ? (
                    <div className="mt-[10px]">
                      {showInspectorMedia ? (
                        <div className="space-y-[8px]">
                          {settings.mediaMode === 'collapsed' ? (
                            <div className="flex items-center justify-between rounded border border-[#bbf7d0] bg-[#f0fdf4] px-[8px] py-[4px] text-[11px] text-[#15803d]">
                              <span>Media shown · Press Shift to hide</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onTogglePostMediaReveal(selectedPost.id)
                                }
                                className="rounded border border-[#86efac] bg-[#ffffff] px-[6px] py-[1px] text-[10.5px] font-medium text-[#15803d] hover:bg-[#dcfce7]"
                              >
                                Hide
                              </button>
                            </div>
                          ) : null}
                          {selectedPost.media.map((m, idx) => (
                            <MediaAttachment
                              key={`${selectedPost.id}-media-${idx}`}
                              media={m}
                              theme="sheet"
                              postUrl={selectedPost.url}
                            />
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onHoverMedia(null);
                            onTogglePostMediaReveal(selectedPost.id);
                          }}
                          onMouseEnter={() => {
                            const first = selectedPost.media?.[0];
                            if (first) {
                              onHoverMedia({
                                url: first.url,
                                type: first.type,
                                alt: first.alt,
                                playableUrl: first.playableUrl,
                                isGif: first.isGif,
                                label: 'Hold Shift to peek media',
                              });
                            }
                          }}
                          onMouseLeave={() => onHoverMedia(null)}
                          className="block w-full cursor-pointer rounded border border-dashed border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[6px] text-left font-mono text-[11px] text-[#64748b] transition-colors hover:border-[#16a34a] hover:bg-[#f0fdf4]"
                        >
                          // [media: {selectedPost.media.length} item(s) hidden
                          - press Shift or click to show]
                        </button>
                      )}
                    </div>
                  ) : null}

                  {/* Native & Local Actions */}
                  <div className="mt-[12px] flex flex-wrap gap-[6px] border-t border-[#e2e8f0] pt-[10px]">
                    {selectedPost.platform !== 'weibo' && <>
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerNativeAction(selectedPost.id, 'like')
                      }
                      className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                    >
                      {isLiked ? '♥ Liked' : '♡ Like'} (
                      {selectedPost.metrics.likes ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerNativeAction(selectedPost.id, 'bookmark')
                      }
                      className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                    >
                      {isBookmarked ? 'Bookmarked' : 'Bookmark'}
                    </button>
                    </>}
                    <button
                      type="button"
                      onClick={() => onToggleLocalBookmark(selectedPost)}
                      className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                    >
                      {settings.localBookmarks[selectedPost.id]
                        ? '★ Saved'
                        : '☆ Save'}
                    </button>
                    {canExpand ? (
                      <button
                        type="button"
                        onClick={() => adapter.expandPost?.(selectedPost.id)}
                        className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                      >
                        Expand Full
                      </button>
                    ) : isExpanded ? (
                      <button
                        type="button"
                        onClick={() => adapter.collapsePost?.(selectedPost.id)}
                        className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                      >
                        Collapse
                      </button>
                    ) : null}
                    {adapter.loadComments && selectedPost.platform !== 'x' ? (
                      <button
                        type="button"
                        onClick={() => adapter.loadComments?.(selectedPost.id)}
                        className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                      >
                        Load Comments
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerNativeAction(selectedPost.id, 'open')
                      }
                      className="rounded border border-[#16a34a] bg-[#f0fdf4] px-[8px] py-[4px] text-[11px] font-medium text-[#15803d] hover:bg-[#dcfce7]"
                    >
                      {selectedPost.platform === 'weibo' ? 'Open topic ↗' : 'Open Thread ->'}
                    </button>
                    {selectedPost.platform !== 'x' && selectedPost.platform !== 'weibo' && isSafeExternalUrl(selectedPost.url) ? (
                      <a
                        href={selectedPost.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded border border-[#16a34a] bg-[#f0fdf4] px-[8px] py-[4px] text-[11px] font-medium text-[#15803d] no-underline hover:bg-[#dcfce7]"
                      >
                        Original ↗
                      </a>
                    ) : null}
                  </div>

                  {/* Comments Log */}
                  {selectedPost.platform !== 'weibo' && <div className="mt-[14px] border-t border-[#e2e8f0] pt-[10px]">
                    <div className="mb-[6px] text-[11px] font-semibold text-[#475569]">
                      {(() => {
                        const loaded = selectedPost.comments?.length ?? 0;
                        const total = Math.max(
                          selectedPost.metrics.replies ?? 0,
                          loaded,
                        );
                        return loaded > 0 && total > loaded
                          ? `Comments (${loaded} / ${total})`
                          : `Comments (${total})`;
                      })()}
                    </div>
                    {selectedPost.platform === 'x' && <XCommentControls adapter={adapter} post={selectedPost} />}
                    {selectedPost.comments && selectedPost.comments.length > 0 ? (
                      <div className="space-y-[8px]">
                        {selectedPost.comments.map((c) => (
                          <div
                            key={c.id}
                            className="rounded border border-[#e2e8f0] bg-[#ffffff] p-[8px] text-[11.5px]"
                          >
                            <div className="font-medium text-[#334155]">
                              {c.author} · likes={c.likes ?? 0}
                            </div>
                            <div className="mt-[2px] text-[#0f172a]">
                              {c.body}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : selectedPost.platform === 'x' ? null : (
                      <div className="text-[11px] text-[#64748b]">
                        {adapter.loadComments
                          ? 'Click "Load Comments" to load native comments here.'
                          : 'Click "Open Thread ->" to load replies from /status/id.'}
                      </div>
                    )}
                  </div>}
                </div>
              </aside>
            );
          })() : null}
        </div>
      ) : (
        /* Mode A (Zhihu): transparent middle passes clicks/scrolls straight to Zhihu DOM */
        <div className="flex-1 min-h-0 pointer-events-none" />
      )}

      {/* Bottom Sheet Tab Bar (30px) */}
      <footer className="flex h-[30px] shrink-0 items-center justify-between border-t border-[#cbd5e1] bg-[#f1f5f9] px-[10px] text-[11.5px] text-[#475569] pointer-events-auto select-none">
        <div className="flex items-center gap-[4px] overflow-x-auto">
          {tabs.map((tab, idx) => {
            const isActive = tab.key === activeTabKey;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSwitchTab(tab.key)}
                className={`flex h-[24px] shrink-0 items-center gap-[4px] rounded-t border px-[10px] text-[11px] transition-colors ${
                  isActive
                    ? 'border-[#cbd5e1] border-b-[#ffffff] bg-[#ffffff] font-semibold text-[#15803d]'
                    : 'border-transparent text-[#64748b] hover:bg-[#e2e8f0]/70'
                }`}
              >
                {idx < 9 ? (
                  <span className="text-[9.5px] opacity-60">{idx + 1}</span>
                ) : null}
                <span>{tab.label}</span>
              </button>
            );
          })}
          <span className="ml-[8px] text-[10.5px] text-[#64748b]">
            {posts.length} rows
          </span>
        </div>
      </footer>
    </div>
  );
}
