import { useMemo, useRef } from 'react';
import { BRAND_CONFIG } from '../config/brand';
import type {
  DeskCamoSettings,
  MediaPeekInfo,
  PlatformAdapter,
  SheetDensity,
  SiteTab,
  UnifiedPost,
} from '../types';
import { useInfiniteLoadMore } from './useInfiniteLoadMore';

export type SortMode = 'default' | 'likes' | 'replies';

export interface CloudSheetViewProps {
  adapter: PlatformAdapter;
  settings: DeskCamoSettings;
  tabs: SiteTab[];
  activeTabKey: string;
  posts: UnifiedPost[];
  selectedPostId: string | null;
  drawerOpen: boolean;
  searchQuery: string;
  minLikes: number;
  sortMode: SortMode;
  onlyBookmarks: boolean;
  onSelectPost: (postId: string) => void;
  onToggleDrawer: () => void;
  onSwitchTab: (tabKey: string) => void;
  onSearchChange: (q: string) => void;
  onMinLikesChange: (minLikes: number) => void;
  onSortModeChange: (sortMode: SortMode) => void;
  onChangeDensity: (density: SheetDensity) => void;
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

export function CloudSheetView({
  adapter,
  settings,
  tabs,
  activeTabKey,
  posts,
  selectedPostId,
  drawerOpen,
  searchQuery,
  minLikes,
  sortMode,
  onlyBookmarks,
  onSelectPost,
  onToggleDrawer,
  onSwitchTab,
  onSearchChange,
  onMinLikesChange,
  onSortModeChange,
  onChangeDensity,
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

  const selectedIndex = useMemo(() => {
    if (!selectedPostId) {
      return posts.length > 0 ? 0 : -1;
    }
    const idx = posts.findIndex((p) => p.id === selectedPostId);
    return idx >= 0 ? idx : posts.length > 0 ? 0 : -1;
  }, [posts, selectedPostId]);

  const selectedPost = selectedIndex >= 0 ? posts[selectedIndex] ?? null : null;
  const readSet = useMemo(
    () => new Set(settings.readPostIds),
    [settings.readPostIds],
  );

  useInfiniteLoadMore({
    enabled: isOverlayMode && Boolean(adapter.loadMore),
    rootRef: scrollRootRef,
    sentinelRef,
    onLoadMore: () => adapter.loadMore?.(),
    itemCount: posts.length,
  });

  const rowPadClass =
    settings.sheetDensity === 'compact' ? 'py-[5px]' : 'py-[9px]';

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

          <div className="flex items-center gap-[2px] rounded border border-[#cbd5e1] bg-[#ffffff] p-[2px]">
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
          </div>

          {isOverlayMode ? (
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
        </div>
      </header>

      {/* Top fx Formula Bar (32px) */}
      <div className="flex h-[32px] shrink-0 items-center border-b border-[#e2e8f0] bg-[#ffffff] px-[10px] text-[12px] pointer-events-auto">
        <span className="w-[46px] shrink-0 border-r border-[#e2e8f0] pr-[8px] text-center font-mono text-[11px] font-semibold text-[#475569]">
          D{selectedIndex >= 0 ? selectedIndex + 1 : 1}
        </span>
        <span className="shrink-0 px-[8px] font-serif italic text-[#64748b]">
          fx
        </span>
        <div
          onClick={() => {
            if (isOverlayMode) {
              onToggleDrawer();
            } else if (selectedPost) {
              adapter.expandPost?.(selectedPost.id);
            }
          }}
          className="flex-1 cursor-pointer truncate text-[12px] text-[#1e293b]"
          title={selectedPost?.body ?? ''}
        >
          {selectedPost
            ? `${selectedPost.title ? `[${selectedPost.title}] ` : ''}${selectedPost.body}`
            : 'Select a row to inspect details (j/k to move, Space to toggle)'}
        </div>
        {isOverlayMode ? (
          <button
            type="button"
            onClick={onToggleDrawer}
            className="ml-[8px] shrink-0 rounded border border-[#cbd5e1] bg-[#f8fafc] px-[7px] py-[2px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
          >
            {drawerOpen ? 'Hide Inspector' : 'Inspector (Space)'}
          </button>
        ) : null}
      </div>

      {/* Column Headers (28px) */}
      {isOverlayMode ? (
        <div className="grid h-[28px] shrink-0 grid-cols-[44px_110px_140px_1fr_115px_86px] items-center border-b border-[#cbd5e1] bg-[#f1f5f9] text-[11px] font-semibold text-[#475569] pointer-events-auto select-none">
          <div className="border-r border-[#cbd5e1] px-[6px] text-center">A #</div>
          <div className="border-r border-[#cbd5e1] px-[8px]">B Category</div>
          <div className="border-r border-[#cbd5e1] px-[8px]">C Author</div>
          <div className="border-r border-[#cbd5e1] px-[8px]">
            D Title / Summary
          </div>
          <div className="border-r border-[#cbd5e1] px-[8px] text-right">
            E Metrics
          </div>
          <div className="px-[8px] text-center">F Status</div>
        </div>
      ) : (
        <div className="grid h-[28px] shrink-0 grid-cols-[48px_1fr_196px] items-center border-b border-[#cbd5e1] bg-[#f1f5f9] text-[11px] font-semibold text-[#475569] pointer-events-auto select-none">
          <div className="border-r border-[#cbd5e1] px-[6px] text-center">A #</div>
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
                  No rows extracted yet for {adapter.displayName} / {activeTabKey}.
                </div>
                <div className="text-[11px]">
                  Scroll or switch tabs to capture rendered DOM posts.
                </div>
              </div>
            ) : (
              <div>
                {posts.map((post, idx) => {
                  const isSelected = selectedPost?.id === post.id;
                  const isSaved = Boolean(settings.localBookmarks[post.id]);
                  const isRead = readSet.has(post.id);
                  const authorText = post.author.handle
                    ? `${post.author.name} (${post.author.handle})`
                    : post.author.name;

                  return (
                    <div
                      key={post.id}
                      onClick={() => {
                        onSelectPost(post.id);
                      }}
                      onDoubleClick={() => {
                        onSelectPost(post.id);
                        if (!drawerOpen) {
                          onToggleDrawer();
                        }
                      }}
                      className={`grid cursor-pointer grid-cols-[44px_110px_140px_1fr_115px_86px] items-center border-b border-[#e2e8f0] text-[12px] transition-colors ${
                        isSelected
                          ? 'bg-[#f0fdf4] ring-1 ring-inset ring-[#16a34a]'
                          : idx % 2 === 1
                            ? 'bg-[#f8fafc] hover:bg-[#f1f5f9]'
                            : 'bg-[#ffffff] hover:bg-[#f1f5f9]'
                      }`}
                    >
                      <div
                        className={`border-r border-[#e2e8f0] px-[6px] text-center font-mono text-[11px] text-[#64748b] ${rowPadClass}`}
                      >
                        {idx + 1}
                      </div>
                      <div className={`border-r border-[#e2e8f0] px-[8px] ${rowPadClass}`}>
                        <span className="inline-block max-w-full truncate rounded-full bg-[#e0f2fe] px-[7px] py-[1px] text-[10.5px] font-medium text-[#0369a1]">
                          {post.tabKey}
                        </span>
                      </div>
                      <div
                        className={`truncate border-r border-[#e2e8f0] px-[8px] text-[#334155] ${rowPadClass}`}
                        title={authorText}
                      >
                        {authorText}
                      </div>
                      <div
                        className={`flex items-center gap-[6px] min-w-0 border-r border-[#e2e8f0] px-[8px] ${rowPadClass}`}
                      >
                        <span
                          className={`truncate ${
                            isRead ? 'text-[#64748b]' : 'font-medium text-[#0f172a]'
                          }`}
                        >
                          {post.body || post.title || post.id}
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
                      </div>
                      <div
                        className={`border-r border-[#e2e8f0] px-[8px] text-right font-mono text-[11px] tabular-nums text-[#475569] ${rowPadClass}`}
                      >
                        L:{formatCompactMetric(post.metrics.likes)} R:
                        {formatCompactMetric(post.metrics.replies)}
                      </div>
                      <div
                        className={`flex items-center justify-center gap-[4px] px-[6px] text-[11px] ${rowPadClass}`}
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
                })}

                <div
                  ref={sentinelRef}
                  className="flex items-center justify-center py-[12px]"
                >
                  <button
                    type="button"
                    onClick={() => adapter.loadMore?.()}
                    className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-[12px] py-[5px] text-[11px] text-[#334155] hover:bg-[#f1f5f9]"
                  >
                    Load More Rows
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Detail Drawer */}
          {drawerOpen && selectedPost ? (
            <aside className="flex w-[360px] shrink-0 flex-col border-l border-[#cbd5e1] bg-[#f8fafc] pointer-events-auto">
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
                <div className="whitespace-pre-wrap text-[#0f172a]">
                  {selectedPost.body}
                </div>

                {selectedPost.media && selectedPost.media.length > 0 ? (
                  <div className="mt-[10px]">
                    {settings.mediaMode === 'collapsed' ? (
                      <div
                        onMouseEnter={() => {
                          const first = selectedPost.media?.[0];
                          if (first) {
                            onHoverMedia({
                              url: first.url,
                              type: first.type,
                              alt: first.alt,
                              label: 'Hold Shift to peek media',
                            });
                          }
                        }}
                        onMouseLeave={() => onHoverMedia(null)}
                        className="rounded border border-dashed border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[6px] font-mono text-[11px] text-[#64748b]"
                      >
                        // [media: {selectedPost.media.length} item(s) - hold
                        Shift to peek]
                      </div>
                    ) : (
                      <div className="space-y-[8px]">
                        {selectedPost.media.map((m, idx) => (
                          <img
                            key={idx}
                            src={m.url}
                            alt={m.alt ?? 'Attachment'}
                            className="max-h-[200px] w-full rounded border border-[#cbd5e1] object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Native & Local Actions */}
                <div className="mt-[12px] flex flex-wrap gap-[6px] border-t border-[#e2e8f0] pt-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerNativeAction(selectedPost.id, 'like')
                    }
                    className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                  >
                    {adapter.isPostLiked?.(selectedPost.id) ? '♥ Liked' : '♡ Like'}{' '}
                    ({selectedPost.metrics.likes ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerNativeAction(selectedPost.id, 'bookmark')
                    }
                    className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                  >
                    {adapter.isPostBookmarked?.(selectedPost.id)
                      ? 'Bookmarked'
                      : 'Bookmark'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLocalBookmark(selectedPost)}
                    className="rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[4px] text-[11px] hover:bg-[#f1f5f9]"
                  >
                    {settings.localBookmarks[selectedPost.id]
                      ? '★ Saved'
                      : '☆ Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerNativeAction(selectedPost.id, 'open')
                    }
                    className="rounded border border-[#16a34a] bg-[#f0fdf4] px-[8px] py-[4px] text-[11px] font-medium text-[#15803d] hover:bg-[#dcfce7]"
                  >
                    Open Thread -&gt;
                  </button>
                </div>

                {/* Comments Log */}
                <div className="mt-[14px] border-t border-[#e2e8f0] pt-[10px]">
                  <div className="mb-[6px] text-[11px] font-semibold text-[#475569]">
                    Comments ({selectedPost.comments?.length ?? 0})
                  </div>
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
                          <div className="mt-[2px] text-[#0f172a]">{c.body}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#64748b]">
                      Click "Open Thread -&gt;" to load replies from /status/id.
                    </div>
                  )}
                </div>
              </div>
            </aside>
          ) : null}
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

        <button
          type="button"
          onClick={onToggleFollow}
          className="shrink-0 rounded border border-[#cbd5e1] bg-[#ffffff] px-[8px] py-[2px] text-[11px] font-medium text-[#15803d] hover:bg-[#f0fdf4]"
        >
          ★ {BRAND_CONFIG.followBarLabelZh}
        </button>
      </footer>
    </div>
  );
}
