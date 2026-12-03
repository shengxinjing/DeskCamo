import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isEditableTarget } from '../core/bossKey';
import {
  createInitialShiftRevealState,
  onOtherKeyDownDuringShift,
  onShiftKeyDown,
  onShiftKeyUp,
  resetShiftReveal,
  togglePostMediaReveal,
  type ShiftRevealState,
} from '../core/mediaReveal';
import { createReadPostIdBatcher } from '../core/storage';
import type {
  CodeTemplate,
  DeskCamoSettings,
  MediaPeekInfo,
  PlatformAdapter,
  SettingsPatch,
  SheetDensity,
  SiteTab,
  UnifiedPost,
} from '../types';
import { BossScreenOverlay } from './BossScreenOverlay';
import { CloudSheetView, type SortMode } from './CloudSheetView';
import { DarkIdeView } from './DarkIdeView';
import { FollowPopover } from './FollowPopover';
import { MediaPlaybackPausedContext } from './MediaAttachment';
import {
  createMediaPeekStore,
  MediaPeekPreviewHost,
  type MediaPeekStore,
} from './MediaPeekPreview';

export interface DeskCamoAppProps {
  adapter: PlatformAdapter;
  settings: DeskCamoSettings;
  bossActive: boolean;
  onToggleBoss: () => void;
  onUpdateSettings: (partial: SettingsPatch) => Promise<void>;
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

  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.hidden) : false,
  );

  const [shiftReveal, setShiftReveal] = useState<ShiftRevealState>(() =>
    createInitialShiftRevealState(),
  );

  const mediaPeekStoreRef = useRef<MediaPeekStore | null>(null);
  if (!mediaPeekStoreRef.current) {
    mediaPeekStoreRef.current = createMediaPeekStore();
  }
  const mediaPeekStore = mediaPeekStoreRef.current;

  const readBatcherRef = useRef(createReadPostIdBatcher(250));
  const [optimisticReadOverrides, setOptimisticReadOverrides] = useState<
    Record<string, boolean>
  >({});

  // Track document visibility to pause background observation and auto-loading.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleVisibilityChange = () => {
      setIsDocumentHidden(Boolean(document.hidden));
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Pause adapter observation while Boss Screen is active or tab is hidden.
  useEffect(() => {
    adapter.setPaused?.(bossActive || isDocumentHidden);
    return () => {
      adapter.setPaused?.(false);
    };
  }, [adapter, bossActive, isDocumentHidden]);

  // Flush batched readPostIds on pagehide and component unmount.
  useEffect(() => {
    const batcher = readBatcherRef.current;
    const handlePageHide = () => {
      void batcher.flush();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      void batcher.flush();
    };
  }, []);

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
      mediaPeekStore.set(media);
    });

    return () => {
      unsubHover?.();
      unsubTabs?.();
      stopAdapter();
    };
  }, [adapter, mediaPeekStore]);

  // Sync Mode A CSS frame bounds dynamically when Explorer/Search/Terminal collapse or expand
  useEffect(() => {
    if (adapter.mode !== 'css-skin') {
      return;
    }
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--dc-ide-top', searchOpen ? '74px' : '38px');
    rootStyle.setProperty('--dc-ide-left', explorerOpen ? '268px' : '48px');
    rootStyle.setProperty(
      '--dc-ide-bottom',
      terminalOpen ? `${settings.terminalHeight + 24}px` : '24px',
    );
    rootStyle.setProperty('--dc-sheet-top', '98px');
    rootStyle.setProperty('--dc-sheet-bottom', '30px');

    return () => {
      rootStyle.removeProperty('--dc-ide-top');
      rootStyle.removeProperty('--dc-ide-left');
      rootStyle.removeProperty('--dc-ide-bottom');
      rootStyle.removeProperty('--dc-sheet-top');
      rootStyle.removeProperty('--dc-sheet-bottom');
    };
  }, [
    adapter.mode,
    explorerOpen,
    searchOpen,
    settings.terminalHeight,
    terminalOpen,
  ]);

  // Reconcile optimistic read overrides once storage catches up.
  useEffect(() => {
    setOptimisticReadOverrides((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) {
        return prev;
      }
      const storedSet = new Set(settings.readPostIds);
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const id of keys) {
        if (storedSet.has(id) !== prev[id]) {
          next[id] = prev[id]!;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [settings.readPostIds]);

  const effectiveReadPostIds = useMemo(() => {
    const entries = Object.entries(optimisticReadOverrides);
    if (entries.length === 0) {
      return settings.readPostIds;
    }
    const nextSet = new Set(settings.readPostIds);
    for (const [id, isRead] of entries) {
      if (isRead) {
        nextSet.add(id);
      } else {
        nextSet.delete(id);
      }
    }
    return Array.from(nextSet);
  }, [settings.readPostIds, optimisticReadOverrides]);

  const effectiveSettings = useMemo(
    () =>
      effectiveReadPostIds === settings.readPostIds
        ? settings
        : { ...settings, readPostIds: effectiveReadPostIds },
    [settings, effectiveReadPostIds],
  );

  const bookmarkedIdSet = useMemo(
    () => new Set(Object.keys(settings.localBookmarks)),
    [settings.localBookmarks],
  );

  const readPostIdSet = useMemo(
    () => new Set(effectiveReadPostIds),
    [effectiveReadPostIds],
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

  const effectiveSelectedPostId = useMemo(
    () =>
      selectedPostId && filteredPosts.some((p) => p.id === selectedPostId)
        ? selectedPostId
        : (filteredPosts[0]?.id ?? null),
    [filteredPosts, selectedPostId],
  );

  const activeShiftPostId =
    settings.skin === 'sheet' && !drawerOpen ? null : effectiveSelectedPostId;

  useEffect(() => {
    if (!adapter.returnFromComments) return;
    const thread = posts.find(post => post.commentStatus);
    const panelOpen = settings.skin === 'sheet' ? drawerOpen : terminalOpen;
    if (thread && (!panelOpen || thread.id !== effectiveSelectedPostId)) {
      adapter.returnFromComments();
    }
  }, [adapter, posts, drawerOpen, terminalOpen, settings.skin, effectiveSelectedPostId]);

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

  // Reset Shift reveal when active post changes, drawer closes, boss key triggers, or mediaMode changes
  useEffect(() => {
    setShiftReveal((s) =>
      s.revealedPostId && s.revealedPostId !== activeShiftPostId
        ? resetShiftReveal(s)
        : s,
    );
  }, [activeShiftPostId]);

  useEffect(() => {
    if (bossActive) {
      setShiftReveal((s) => resetShiftReveal(s));
      mediaPeekStore.set(null);
      setFollowOpen(false);
    }
  }, [bossActive, mediaPeekStore]);

  useEffect(() => {
    setShiftReveal((s) => resetShiftReveal(s));
  }, [settings.mediaMode, settings.skin]);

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

  const localBookmarksRef = useRef(settings.localBookmarks);
  localBookmarksRef.current = settings.localBookmarks;

  const readPostIdSetRef = useRef(readPostIdSet);
  readPostIdSetRef.current = readPostIdSet;

  const selectedPostIdRef = useRef(selectedPostId);
  selectedPostIdRef.current = selectedPostId;

  const mediaModeRef = useRef(settings.mediaMode);
  mediaModeRef.current = settings.mediaMode;

  const sheetWrapRef = useRef(settings.sheetWrap);
  sheetWrapRef.current = settings.sheetWrap;

  const handleHoverMedia = useCallback(
    (media: MediaPeekInfo | null) => {
      mediaPeekStore.set(media);
    },
    [mediaPeekStore],
  );

  const handleSwitchTab = useCallback(
    (tabKey: string) => {
      setShiftReveal((s) => resetShiftReveal(s));
      setActiveTabKey(tabKey);
      adapter.switchTab(tabKey);
    },
    [adapter],
  );

  const handleToggleLocalBookmark = useCallback(
    (post: UnifiedPost) => {
      const alreadySaved = Boolean(localBookmarksRef.current[post.id]);
      void onUpdateSettings({
        bookmarkDelta: {
          id: post.id,
          bookmark: alreadySaved
            ? null
            : {
                id: post.id,
                title: post.title ?? post.body.slice(0, 60),
                url: post.url,
                platform: post.platform,
                savedAt: Date.now(),
              },
        },
      });
    },
    [onUpdateSettings],
  );

  const handleToggleReadPost = useCallback((postId: string) => {
    const nextRead = !readPostIdSetRef.current.has(postId);
    setOptimisticReadOverrides((prev) => ({ ...prev, [postId]: nextRead }));
    readBatcherRef.current.toggleRead(postId, nextRead);
  }, []);

  const handleSelectPost = useCallback((postId: string) => {
    if (postId !== selectedPostIdRef.current) {
      setShiftReveal((s) => resetShiftReveal(s));
    }
    setSelectedPostId(postId);
    if (!readPostIdSetRef.current.has(postId)) {
      setOptimisticReadOverrides((prev) => ({ ...prev, [postId]: true }));
      readBatcherRef.current.markRead(postId);
    }
  }, []);

  const handleTogglePostMediaReveal = useCallback((postId: string) => {
    setShiftReveal((s) => togglePostMediaReveal(s, postId));
  }, []);

  const handleChangeTemplate = useCallback(
    (template: CodeTemplate) => {
      void onUpdateSettings({ codeTemplate: template });
    },
    [onUpdateSettings],
  );

  const handleToggleMediaMode = useCallback(() => {
    void onUpdateSettings({
      mediaMode: mediaModeRef.current === 'collapsed' ? 'visible' : 'collapsed',
    });
  }, [onUpdateSettings]);

  const handleSwitchToSheet = useCallback(() => {
    void onUpdateSettings({ skin: 'sheet' });
  }, [onUpdateSettings]);

  const handleSwitchToIde = useCallback(() => {
    void onUpdateSettings({ skin: 'ide' });
  }, [onUpdateSettings]);

  const handleToggleExplorer = useCallback(() => {
    setExplorerOpen((v) => !v);
  }, []);

  const handleToggleTerminal = useCallback(() => {
    setTerminalOpen((v) => !v);
  }, []);

  const handleChangeTerminalHeight = useCallback(
    (height: number) => {
      void onUpdateSettings({ terminalHeight: height });
    },
    [onUpdateSettings],
  );

  const handleToggleSearch = useCallback(() => {
    setSearchOpen((v) => !v);
  }, []);

  const handleToggleOnlyBookmarks = useCallback(() => {
    setOnlyBookmarks((v) => !v);
  }, []);

  const handleTriggerNativeAction = useCallback(
    (postId: string, action: 'like' | 'bookmark' | 'open') => {
      adapter.triggerAction?.(postId, action);
    },
    [adapter],
  );

  const handleToggleFollow = useCallback(() => {
    setFollowOpen((v) => !v);
  }, []);

  const handleCloseFollow = useCallback(() => {
    setFollowOpen(false);
  }, []);

  const handleOpenDrawer = useCallback(() => {
    setDrawerOpen(true);
  }, []);

  const handleToggleDrawer = useCallback(() => {
    setDrawerOpen((v) => !v);
  }, []);

  const handleChangeDensity = useCallback(
    (density: SheetDensity) => {
      void onUpdateSettings({ sheetDensity: density });
    },
    [onUpdateSettings],
  );

  const handleToggleWrap = useCallback(() => {
    void onUpdateSettings({ sheetWrap: !sheetWrapRef.current });
  }, [onUpdateSettings]);

  // Sync native card clicks in Mode A back to selectedPostId
  useEffect(() => {
    return adapter.onSelectPost?.((postId) => {
      handleSelectPost(postId);
    });
  }, [adapter, handleSelectPost]);

  const latestStateRef = useRef({
    activeShiftPostId,
    bossActive,
    filteredPosts,
    followOpen,
    handleSelectPost,
    handleSwitchTab,
    selectedPostId,
    skin: settings.skin,
    tabs,
  });
  latestStateRef.current = {
    activeShiftPostId,
    bossActive,
    filteredPosts,
    followOpen,
    handleSelectPost,
    handleSwitchTab,
    selectedPostId,
    skin: settings.skin,
    tabs,
  };

  // Track Shift key state & keyboard shortcuts using a single stable window listener.
  useEffect(() => {
    const getEventTarget = (event: KeyboardEvent) =>
      (typeof event.composedPath === 'function'
        ? event.composedPath()[0]
        : null) ?? event.target;

    const onKeyDown = (event: KeyboardEvent) => {
      const state = latestStateRef.current;
      if (state.bossActive || state.followOpen) {
        return;
      }
      const target = getEventTarget(event);
      if (isEditableTarget(target)) {
        return;
      }

      if (event.key === 'Shift') {
        if (!event.ctrlKey && !event.metaKey && !event.altKey) {
          setShiftReveal((s) =>
            onShiftKeyDown(s, state.activeShiftPostId, Date.now(), event.repeat),
          );
        }
        return;
      }

      setShiftReveal((s) => onOtherKeyDownDuringShift(s));

      // IDE tab switching: Alt+1..9
      if (
        state.skin === 'ide' &&
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        /^[1-9]$/.test(event.key)
      ) {
        const idx = Number.parseInt(event.key, 10) - 1;
        const tab = state.tabs[idx];
        if (tab) {
          event.preventDefault();
          state.handleSwitchTab(tab.key);
        }
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.code === 'Space'
      ) {
        if (state.skin === 'ide' && state.selectedPostId) {
          if (adapter.canExpandPost?.(state.selectedPostId)) {
            event.preventDefault();
            adapter.expandPost?.(state.selectedPostId);
          } else if (adapter.isPostExpanded?.(state.selectedPostId)) {
            event.preventDefault();
            adapter.collapsePost?.(state.selectedPostId);
          }
          return;
        }
        if (adapter.mode === 'css-skin' && state.selectedPostId) {
          const expanded = adapter.expandPost?.(state.selectedPostId) ?? false;
          if (expanded) {
            event.preventDefault();
          }
        } else if (state.skin === 'sheet') {
          event.preventDefault();
          setDrawerOpen((prev) => !prev);
        }
        return;
      }

      const allowFastNav =
        state.skin === 'sheet' || adapter.mode === 'css-skin';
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
        const tab = state.tabs[idx];
        if (tab) {
          event.preventDefault();
          state.handleSwitchTab(tab.key);
        }
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'j' || event.key === 'ArrowDown')
      ) {
        if (state.filteredPosts.length === 0) {
          return;
        }
        event.preventDefault();
        const currIdx = state.filteredPosts.findIndex(
          (p) => p.id === state.selectedPostId,
        );
        const nextIdx = Math.min(
          state.filteredPosts.length - 1,
          currIdx >= 0 ? currIdx + 1 : 0,
        );
        const nextPost = state.filteredPosts[nextIdx];
        if (nextPost) {
          state.handleSelectPost(nextPost.id);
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
        if (state.filteredPosts.length === 0) {
          return;
        }
        event.preventDefault();
        const currIdx = state.filteredPosts.findIndex(
          (p) => p.id === state.selectedPostId,
        );
        const prevIdx = Math.max(0, currIdx >= 0 ? currIdx - 1 : 0);
        const prevPost = state.filteredPosts[prevIdx];
        if (prevPost) {
          state.handleSelectPost(prevPost.id);
          if (adapter.mode === 'css-skin' && prevPost.nativeElement) {
            prevPost.nativeElement.scrollIntoView({
              block: 'nearest',
              behavior: 'smooth',
            });
          }
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Shift') {
        return;
      }
      const state = latestStateRef.current;
      if (state.bossActive || isEditableTarget(getEventTarget(event))) {
        setShiftReveal((s) => (s.shiftHeld ? resetShiftReveal(s) : s));
        return;
      }
      setShiftReveal((s) =>
        onShiftKeyUp(s, state.activeShiftPostId, Date.now()),
      );
    };

    const onBlur = () => {
      setShiftReveal((s) => resetShiftReveal(s));
      mediaPeekStore.set(null);
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [adapter, mediaPeekStore]);

  const revealedMediaPostId =
    shiftReveal.revealedPostId ??
    (shiftReveal.shiftHeld && !shiftReveal.suppressHoldReveal
      ? activeShiftPostId
      : null);

  const autoLoadPaused =
    bossActive ||
    isDocumentHidden ||
    Boolean(searchQuery.trim()) ||
    onlyBookmarks ||
    minLikes > 0;

  const mediaPlaybackPaused = bossActive || isDocumentHidden;

  return (
    <div className="dc-shadow-root">
      <MediaPlaybackPausedContext.Provider value={mediaPlaybackPaused}>
        {settings.skin === 'ide' ? (
          <DarkIdeView
            adapter={adapter}
            settings={effectiveSettings}
            tabs={tabs}
            activeTabKey={activeTabKey}
            posts={filteredPosts}
            selectedPostId={selectedPostId}
            revealedMediaPostId={revealedMediaPostId}
            searchQuery={searchQuery}
            onlyBookmarks={onlyBookmarks}
            explorerOpen={explorerOpen}
            terminalOpen={terminalOpen}
            searchOpen={searchOpen}
            autoLoadPaused={autoLoadPaused}
            onSelectPost={handleSelectPost}
            onTogglePostMediaReveal={handleTogglePostMediaReveal}
            onSwitchTab={handleSwitchTab}
            onChangeTemplate={handleChangeTemplate}
            onToggleMediaMode={handleToggleMediaMode}
            onSwitchToSheet={handleSwitchToSheet}
            onToggleBoss={onToggleBoss}
            onToggleExplorer={handleToggleExplorer}
            onToggleTerminal={handleToggleTerminal}
            onChangeTerminalHeight={handleChangeTerminalHeight}
            onToggleSearch={handleToggleSearch}
            onToggleOnlyBookmarks={handleToggleOnlyBookmarks}
            onSearchChange={setSearchQuery}
            onToggleLocalBookmark={handleToggleLocalBookmark}
            onTriggerNativeAction={handleTriggerNativeAction}
            onHoverMedia={handleHoverMedia}
            onToggleFollow={handleToggleFollow}
          />
        ) : (
          <CloudSheetView
            adapter={adapter}
            settings={effectiveSettings}
            tabs={tabs}
            activeTabKey={activeTabKey}
            posts={filteredPosts}
            selectedPostId={selectedPostId}
            revealedMediaPostId={revealedMediaPostId}
            drawerOpen={drawerOpen}
            searchQuery={searchQuery}
            minLikes={minLikes}
            sortMode={sortMode}
            onlyBookmarks={onlyBookmarks}
            autoLoadPaused={autoLoadPaused}
            onSelectPost={handleSelectPost}
            onOpenDrawer={handleOpenDrawer}
            onToggleDrawer={handleToggleDrawer}
            onTogglePostMediaReveal={handleTogglePostMediaReveal}
            onSwitchTab={handleSwitchTab}
            onSearchChange={setSearchQuery}
            onMinLikesChange={setMinLikes}
            onSortModeChange={setSortMode}
            onChangeDensity={handleChangeDensity}
            onToggleWrap={handleToggleWrap}
            onToggleMediaMode={handleToggleMediaMode}
            onToggleOnlyBookmarks={handleToggleOnlyBookmarks}
            onSwitchToIde={handleSwitchToIde}
            onToggleBoss={onToggleBoss}
            onToggleLocalBookmark={handleToggleLocalBookmark}
            onToggleReadPost={handleToggleReadPost}
            onTriggerNativeAction={handleTriggerNativeAction}
            onHoverMedia={handleHoverMedia}
            onToggleFollow={handleToggleFollow}
          />
        )}
      </MediaPlaybackPausedContext.Provider>

      {!bossActive ? (
        <>
          <MediaPeekPreviewHost
            store={mediaPeekStore}
            shiftHeld={shiftReveal.shiftHeld && !shiftReveal.suppressHoldReveal}
            revealedMediaPostId={revealedMediaPostId}
            posts={filteredPosts}
            skin={settings.skin}
          />
          <FollowPopover
            open={followOpen}
            skin={settings.skin}
            onClose={handleCloseFollow}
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
