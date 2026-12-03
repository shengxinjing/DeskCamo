export type SkinMode = 'ide' | 'sheet';

export type CodeTemplate = 'ts' | 'python' | 'go' | 'json';

export type MediaMode = 'collapsed' | 'visible';

export type SiteId = 'zhihu' | 'x' | 'reddit' | 'v2ex' | 'xueqiu' | 'binance' | 'weibo';

export type SheetDensity = 'compact' | 'comfortable';

export interface UnifiedComment {
  id: string;
  author: string;
  body: string;
  publishedAt?: string;
  likes?: number;
}

export interface UnifiedMediaItem {
  type: 'image' | 'video';
  /** Image URL or video poster thumbnail URL; empty string allowed for posterless videos. */
  url: string;
  alt?: string;
  /** Optional direct-playable video URL (https/http .mp4/.webm etc., never blob: or .m3u8/.mpd). */
  playableUrl?: string;
  /** True when the video is a looping GIF (such as X tweet_video GIF). */
  isGif?: boolean;
}

export interface UnifiedPost {
  id: string;
  platform: 'x' | 'zhihu' | 'v2ex' | 'hn' | 'reddit' | 'xueqiu' | 'linuxdo' | 'rss' | string;
  tabKey: string;
  title?: string;
  body: string;
  author: {
    name: string;
    handle?: string;
  };
  publishedAt: string;
  metrics: {
    likes?: number;
    replies?: number;
    views?: number;
    heat?: string;
  };
  tags?: string[];
  media?: UnifiedMediaItem[];
  url: string;
  comments?: UnifiedComment[];
  commentStatus?: 'loading' | 'ready' | 'empty' | 'unavailable';
  liked?: boolean;
  bookmarked?: boolean;
  canExpand?: boolean;
  isExpanded?: boolean;
  canNativeAction?: boolean;
  /** Optional native DOM hook for zero-API click forwarding */
  nativeElement?: HTMLElement;
}

export interface SiteTab {
  key: string;
  label: string;
  kind: 'feed' | 'hot' | 'list';
}

export interface MediaPeekInfo {
  url: string;
  type: 'image' | 'video';
  alt?: string;
  label?: string;
  playableUrl?: string;
  isGif?: boolean;
}

export interface AdapterFilterState {
  query?: string;
  minLikes?: number;
  bookmarkedIds?: Set<string>;
  readPostIds?: Set<string>;
  onlyBookmarks?: boolean;
  selectedPostId?: string | null;
}

export interface PlatformAdapter {
  id: string;
  displayName: string;
  mode: 'css-skin' | 'dom-observer-overlay';
  matches(url: URL): boolean;
  getTabs(): SiteTab[];
  switchTab(tabKey: string): void;
  start(onUpdate: (posts: UnifiedPost[]) => void): () => void;
  loadMore?(): void;
  triggerAction?(postId: string, action: 'like' | 'bookmark' | 'open'): void;
  getActiveTabKey?(): string;
  subscribeTabs?(cb: (tabs: SiteTab[], activeTabKey: string) => void): () => void;
  isPostLiked?(postId: string): boolean;
  isPostBookmarked?(postId: string): boolean;
  setFilterState?(state: AdapterFilterState): void;
  setMediaMode?(mode: MediaMode): void;
  canExpandPost?(postId: string): boolean;
  isPostExpanded?(postId: string): boolean;
  expandPost?(postId: string): boolean;
  collapsePost?(postId: string): boolean;
  loadComments?(postId: string): void;
  isReadingRequestedComments?(): boolean;
  returnFromComments?(): void;
  onMediaHover?(cb: (media: MediaPeekInfo | null) => void): () => void;
  onSelectPost?(cb: (postId: string) => void): () => void;
  notifyUrlChange?(): void;
  setPaused?(paused: boolean): void;
}

export interface LocalBookmark {
  id: string;
  title: string;
  url: string;
  platform: string;
  savedAt: number;
}

export interface DeskCamoSettings {
  skin: SkinMode;
  codeTemplate: CodeTemplate;
  mediaMode: MediaMode;
  maskTab: boolean;
  bossKeyEnabled: boolean;
  customBossCode: string;
  customBossSheet: string;
  enabledSites: Record<SiteId, boolean>;
  localBookmarks: Record<string, LocalBookmark>;
  readPostIds: string[];
  pausedPages: string[];
  sheetDensity: SheetDensity;
  sheetWrap: boolean;
  terminalHeight: number;
}

export type SettingsPatch = Omit<Partial<DeskCamoSettings>, 'enabledSites'> & {
  enabledSites?: Partial<Record<SiteId, boolean>>;
  pagePause?: { url: string; paused: boolean };
  bookmarkDelta?: { id: string; bookmark: LocalBookmark | null };
};

export type ReadPostDelta = { add?: readonly string[]; remove?: readonly string[] };

export type SettingsWrite =
  | { type: 'UPDATE_SETTINGS'; patch: SettingsPatch }
  | { type: 'UPDATE_READ_POSTS'; delta: ReadPostDelta };

export type RuntimeMessage =
  | SettingsWrite
  | {
      type: 'SYNC_SITE_REGISTRATION';
    }
  | {
      type: 'INJECT_ACTIVE_TAB';
      tabId: number;
      siteId?: SiteId;
      active?: boolean;
    }
  | {
      type: 'TOGGLE_BOSS_KEY';
      tabId?: number;
    }
  | {
      type: 'PING_CONTENT_SCRIPT';
    }
  | {
      type: 'SITE_PERMISSION_REVOKED';
      revokedOrigins: string[];
    };

export interface RuntimeResponse {
  ok: boolean;
  settings?: DeskCamoSettings;
  error?: string;
  injected?: boolean;
  bossActive?: boolean;
  permissionRevoked?: boolean;
  readingComments?: boolean;
  registeredSites?: SiteId[];
}
