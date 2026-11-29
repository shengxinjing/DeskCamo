import { useCallback, useEffect, useMemo, useState } from 'react';
import { isEditableTarget } from '../core/bossKey';
import { MAX_READ_POST_IDS } from '../core/storage';
import type {
  CodeTemplate,
  DeskCamoSettings,
  MediaPeekInfo,
  PlatformAdapter,
  SheetDensity,
  SiteTab,
  UnifiedPost,
} from '../types';
import { BossScreenOverlay } from './BossScreenOverlay';
import { CloudSheetView, type SortMode } from './CloudSheetView';
import { DarkIdeView } from './DarkIdeView';
import { FollowPopover } from './FollowPopover';
import { MediaPeekPreview } from './MediaPeekPreview';

export interface DeskCamoAppProps {
  adapter: PlatformAdapter;
  settings: DeskCamoSettings;
  bossActive: boolean;
  onToggleBoss: () => void;
  onUpdateSettings: (partial: Partial<DeskCamoSettings>) => Promise<void>;
}

export function DeskCamoApp({
  adapter,
  settings,
  bossActive,
  onToggleBoss,
  onUpdateSettings,
}: DeskCamoAppProps) {
  const [posts, setPosts] = useState<UnifiedPost[]>([]);
  const [tabs, setTabs] = useState<SiteTab[]>(() => adapter.getTabs());
  const [activeTabKey, setActiveTabKey] = useState<string>(
    () => adapter.getActiveTabKey?.() ?? adapter.getTabs()[0]?.key ?? 'default',
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [minLikes, setMinLikes] = useState(0);
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [onlyBookmarks, setOnlyBookmarks] = useState(false);

  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [followOpen, setFollowOpen] = useState(false);

  const [shiftHeld, setShiftHeld] = useState(false);
  const [hoveredMedia, setHoveredMedia] = useState<MediaPeekInfo | null>(null);

  // Start adapter observation & tab subscription
  useEffect(() => {
    const stopAdapter = adapter.start((nextPosts) => {
      setPosts(nextPosts);
    });
    const unsubTabs = adapter.subscribeTabs?.((nextTabs, nextActive) => {
      setTabs(nextTabs);
      setActiveTabKey(nextActive);
    });
    const unsubHover = adapter.onMediaHover?.((media) => {
      setHoveredMedia(media);
    });

    return () => {
      unsubHover?.();
      unsubTabs?.();
      stopAdapter();
    };
  }, [adapter]);

  // Sync Mode A CSS frame bounds dynamically when Explorer/Search/Terminal collapse or expand
  useEffect(() => {
    if (adapter.mode !== 'css-skin') {
      return;
    }
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--dc-ide-top', searchOpen ? '74px' : '38px');
    rootStyle.setProperty('--dc-ide-left', explorerOpen ? '268px' : '48px');
    rootStyle.setProperty('--dc-ide-bottom', terminalOpen ? '192px' : '24px');
    rootStyle.setProperty('--dc-sheet-top', '98px');
    rootStyle.setProperty('--dc-sheet-bottom', '30px');

    return () => {
      rootStyle.removeProperty('--dc-ide-top');
      rootStyle.removeProperty('--dc-ide-left');
      rootStyle.removeProperty('--dc-ide-bottom');
      rootStyle.removeProperty('--dc-sheet-top');
      rootStyle.removeProperty('--dc-sheet-bottom');
    };
  }, [adapter.mode, explorerOpen, searchOpen, terminalOpen]);

  const bookmarkedIdSet = useMemo(
    () => new Set(Object.keys(settings.localBookmarks)),
    [settings.localBookmarks],
  );

  const readPostIdSet = useMemo(
    () => new Set(settings.readPostIds),
    [settings.readPostIds],
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = posts.filter((post) => {
      if (onlyBookmarks && !bookmarkedIdSet.has(post.id)) {
        return false;
      }
      if ((post.metrics.likes ?? 0) < minLikes) {
        return false;
      }
      if (q) {
        const text = `${post.title ?? ''} ${post.body} ${post.author.name} ${post.author.handle ?? ''}`.toLowerCase();
        if (!text.includes(q)) {
          return false;
        }
      }
      return true;
    });

    if (adapter.mode === 'dom-observer-overlay') {
      if (sortMode === 'likes') {
        list = [...list].sort(
          (a, b) => (b.metrics.likes ?? 0) - (a.metrics.likes ?? 0),
        );
      } else if (sortMode === 'replies') {
        list = [...list].sort(
          (a, b) => (b.metrics.replies ?? 0) - (a.metrics.replies ?? 0),
        );
      }
    }

    return list;
  }, [
    adapter.mode,
    posts,
    searchQuery,
    minLikes,
    sortMode,
    onlyBookmarks,
    bookmarkedIdSet,
  ]);

  // Keep selectedPostId aligned with filteredPosts
  useEffect(() => {
    if (filteredPosts.length === 0) {
      setSelectedPostId(null);
      return;
    }
    if (
      !selectedPostId ||
      !filteredPosts.some((post) => post.id === selectedPostId)
    ) {
      setSelectedPostId(filteredPosts[0]?.id ?? null);
    }
  }, [filteredPosts, selectedPostId]);

  // Push filter + selection + read status down to Mode A host DOM
  useEffect(() => {
    adapter.setFilterState?.({
      query: searchQuery,
      minLikes,
      bookmarkedIds: bookmarkedIdSet,
      readPostIds: readPostIdSet,
      onlyBookmarks,
      selectedPostId,
    });
  }, [
    adapter,
    searchQuery,
    minLikes,
    bookmarkedIdSet,
    readPostIdSet,
    onlyBookmarks,
    selectedPostId,
  ]);

  // Sync mediaMode to host adapter
  useEffect(() => {
    adapter.setMediaMode?.(settings.mediaMode);
  }, [adapter, settings.mediaMode]);

  const handleSwitchTab = useCallback(
    (tabKey: string) => {
      setActiveTabKey(tabKey);
      adapter.switchTab(tabKey);
    },
    [adapter],
  );

  const handleToggleLocalBookmark = useCallback(
    (post: UnifiedPost) => {
      const next = { ...settings.localBookmarks };
      if (next[post.id]) {
        delete next[post.id];
      } else {
        next[post.id] = {
          id: post.id,
          title: post.title ?? post.body.slice(0, 60),
          url: post.url,
          platform: post.platform,
          savedAt: Date.now(),
        };
      }
      void onUpdateSettings({ localBookmarks: next });
    },
    [settings.localBookmarks, onUpdateSettings],
  );

  const handleToggleReadPost = useCallback(
    (postId: string) => {
      const exists = settings.readPostIds.includes(postId);
      const next = exists
        ? settings.readPostIds.filter((id) => id !== postId)
        : [...settings.readPostIds, postId].slice(-MAX_READ_POST_IDS);
      void onUpdateSettings({ readPostIds: next });
    },
    [settings.readPostIds, onUpdateSettings],
  );

  const handleSelectPost = useCallback(
    (postId: string) => {
      setSelectedPostId(postId);
      if (!settings.readPostIds.includes(postId)) {
        const next = [...settings.readPostIds, postId].slice(-MAX_READ_POST_IDS);
        void onUpdateSettings({ readPostIds: next });
      }
    },
    [settings.readPostIds, onUpdateSettings],
  );

  // Sync native card clicks in Mode A back to selectedPostId
  useEffect(() => {
    return adapter.onSelectPost?.((postId) => {
      handleSelectPost(postId);
    });
  }, [adapter, handleSelectPost]);

  // Track Shift key state & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        setShiftHeld(true);
      }
      if (bossActive) {
        return;
      }
      const target =
        (typeof event.composedPath === 'function'
          ? event.composedPath()[0]
          : null) ?? event.target;
      if (isEditableTarget(target)) {
        return;
      }

      // IDE tab switching: Alt+1..9
      if (
        settings.skin === 'ide' &&
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        /^[1-9]$/.test(event.key)
      ) {
        const idx = Number.parseInt(event.key, 10) - 1;
        const tab = tabs[idx];
        if (tab) {
          event.preventDefault();
          handleSwitchTab(tab.key);
        }
        return;
      }

      const allowFastNav =
        settings.skin === 'sheet' || adapter.mode === 'css-skin';
      if (!allowFastNav) {
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        /^[1-9]$/.test(event.key)
      ) {
        const idx = Number.parseInt(event.key, 10) - 1;
        const tab = tabs[idx];
        if (tab) {
          event.preventDefault();
          handleSwitchTab(tab.key);
        }
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'j' || event.key === 'ArrowDown')
      ) {
        if (filteredPosts.length === 0) {
          return;
        }
        event.preventDefault();
        const currIdx = filteredPosts.findIndex((p) => p.id === selectedPostId);
        const nextIdx = Math.min(
          filteredPosts.length - 1,
          currIdx >= 0 ? currIdx + 1 : 0,
        );
        const nextPost = filteredPosts[nextIdx];
        if (nextPost) {
          handleSelectPost(nextPost.id);
          if (adapter.mode === 'css-skin' && nextPost.nativeElement) {
            nextPost.nativeElement.scrollIntoView({
              block: 'nearest',
              behavior: 'smooth',
            });
          }
        }
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'k' || event.key === 'ArrowUp')
      ) {
        if (filteredPosts.length === 0) {
          return;
        }
        event.preventDefault();
        const currIdx = filteredPosts.findIndex((p) => p.id === selectedPostId);
        const prevIdx = Math.max(0, currIdx >= 0 ? currIdx - 1 : 0);
        const prevPost = filteredPosts[prevIdx];
        if (prevPost) {
          handleSelectPost(prevPost.id);
          if (adapter.mode === 'css-skin' && prevPost.nativeElement) {
            prevPost.nativeElement.scrollIntoView({
              block: 'nearest',
              behavior: 'smooth',
            });
          }
        }
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.code === 'Space'
      ) {
        if (adapter.mode === 'css-skin' && selectedPostId) {
          const expanded = adapter.expandPost?.(selectedPostId) ?? false;
          if (expanded) {
            event.preventDefault();
          }
        } else if (settings.skin === 'sheet') {
          event.preventDefault();
          setDrawerOpen((prev) => !prev);
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        setShiftHeld(false);
      }
    };

    const onBlur = () => {
      setShiftHeld(false);
      setHoveredMedia(null);
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [
    adapter,
    bossActive,
    filteredPosts,
    handleSelectPost,
    handleSwitchTab,
    selectedPostId,
    settings.skin,
    tabs,
  ]);

  return (
    <div className="dc-shadow-root">
      {settings.skin === 'ide' ? (
        <DarkIdeView
          adapter={adapter}
          settings={settings}
          tabs={tabs}
          activeTabKey={activeTabKey}
          posts={filteredPosts}
          selectedPostId={selectedPostId}
          searchQuery={searchQuery}
          onlyBookmarks={onlyBookmarks}
          explorerOpen={explorerOpen}
          terminalOpen={terminalOpen}
          searchOpen={searchOpen}
          onSelectPost={handleSelectPost}
          onSwitchTab={handleSwitchTab}
          onChangeTemplate={(template: CodeTemplate) => {
            void onUpdateSettings({ codeTemplate: template });
          }}
          onToggleMediaMode={() => {
            void onUpdateSettings({
              mediaMode:
                settings.mediaMode === 'collapsed' ? 'visible' : 'collapsed',
            });
          }}
          onSwitchToSheet={() => {
            void onUpdateSettings({ skin: 'sheet' });
          }}
          onToggleBoss={onToggleBoss}
          onToggleExplorer={() => setExplorerOpen((v) => !v)}
          onToggleTerminal={() => setTerminalOpen((v) => !v)}
          onToggleSearch={() => setSearchOpen((v) => !v)}
          onToggleOnlyBookmarks={() => setOnlyBookmarks((v) => !v)}
          onSearchChange={setSearchQuery}
          onToggleLocalBookmark={handleToggleLocalBookmark}
          onTriggerNativeAction={(postId, action) => {
            adapter.triggerAction?.(postId, action);
          }}
          onHoverMedia={setHoveredMedia}
          onToggleFollow={() => setFollowOpen((v) => !v)}
        />
      ) : (
        <CloudSheetView
          adapter={adapter}
          settings={settings}
          tabs={tabs}
          activeTabKey={activeTabKey}
          posts={filteredPosts}
          selectedPostId={selectedPostId}
          drawerOpen={drawerOpen}
          searchQuery={searchQuery}
          minLikes={minLikes}
          sortMode={sortMode}
          onlyBookmarks={onlyBookmarks}
          onSelectPost={handleSelectPost}
          onToggleDrawer={() => setDrawerOpen((v) => !v)}
          onSwitchTab={handleSwitchTab}
          onSearchChange={setSearchQuery}
          onMinLikesChange={setMinLikes}
          onSortModeChange={setSortMode}
          onChangeDensity={(density: SheetDensity) => {
            void onUpdateSettings({ sheetDensity: density });
          }}
          onToggleMediaMode={() => {
            void onUpdateSettings({
              mediaMode:
                settings.mediaMode === 'collapsed' ? 'visible' : 'collapsed',
            });
          }}
          onToggleOnlyBookmarks={() => setOnlyBookmarks((v) => !v)}
          onSwitchToIde={() => {
            void onUpdateSettings({ skin: 'ide' });
          }}
          onToggleBoss={onToggleBoss}
          onToggleLocalBookmark={handleToggleLocalBookmark}
          onToggleReadPost={handleToggleReadPost}
          onTriggerNativeAction={(postId, action) => {
            adapter.triggerAction?.(postId, action);
          }}
          onHoverMedia={setHoveredMedia}
          onToggleFollow={() => setFollowOpen((v) => !v)}
        />
      )}

      {!bossActive ? (
        <>
          <MediaPeekPreview
            shiftHeld={shiftHeld}
            media={hoveredMedia}
            skin={settings.skin}
          />
          <FollowPopover
            open={followOpen}
            skin={settings.skin}
            onClose={() => setFollowOpen(false)}
          />
        </>
      ) : null}

      <BossScreenOverlay
        active={bossActive}
        skin={settings.skin}
        customBossCode={settings.customBossCode}
        customBossSheet={settings.customBossSheet}
        onResume={onToggleBoss}
      />
    </div>
  );
}
