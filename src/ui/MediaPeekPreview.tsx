import { useMemo, useSyncExternalStore } from 'react';
import { isRenderableImageUrl, resolveVideoDisplay } from '../core/mediaUtils';
import type { MediaPeekInfo, SkinMode, UnifiedPost } from '../types';

export interface MediaPeekStore {
  get: () => MediaPeekInfo | null;
  set: (media: MediaPeekInfo | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createMediaPeekStore(): MediaPeekStore {
  let current: MediaPeekInfo | null = null;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
    set: (media: MediaPeekInfo | null) => {
      if (
        current === media ||
        (current !== null &&
          media !== null &&
          current.url === media.url &&
          current.type === media.type &&
          current.alt === media.alt &&
          current.label === media.label &&
          current.playableUrl === media.playableUrl &&
          current.isGif === media.isGif)
      ) {
        return;
      }
      current = media;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface MediaPeekPreviewProps {
  shiftHeld: boolean;
  media: MediaPeekInfo | null;
  skin: SkinMode;
}

export function MediaPeekPreview({
  shiftHeld,
  media,
  skin,
}: MediaPeekPreviewProps) {
  if (!shiftHeld || !media) {
    return null;
  }

  const isDark = skin === 'ide';

  if (media.type === 'image') {
    if (!isRenderableImageUrl(media.url)) {
      return null;
    }

    return (
      <div
        className={`fixed bottom-[34px] right-[16px] z-[2147483646] w-[160px] overflow-hidden rounded-[6px] border p-[6px] shadow-2xl pointer-events-none ${
          isDark
            ? 'bg-[#252526] border-[#3c3c3c] text-[#cccccc]'
            : 'bg-[#ffffff] border-[#cbd5e1] text-[#334155]'
        }`}
      >
        <div className="relative overflow-hidden rounded-[4px] bg-[#111827]">
          <img
            src={media.url}
            alt={media.alt ?? 'Media peek'}
            decoding="async"
            style={{ filter: 'grayscale(85%) contrast(0.92)' }}
            className="block max-h-[140px] w-full object-cover"
          />
        </div>
        <div className="mt-[4px] truncate text-[10px] opacity-80">
          {media.label ?? 'Shift held - release to hide'}
        </div>
      </div>
    );
  }

  const { posterUrl, isGif } = resolveVideoDisplay(media);

  return (
    <div
      className={`fixed bottom-[34px] right-[16px] z-[2147483646] w-[160px] overflow-hidden rounded-[6px] border p-[6px] shadow-2xl pointer-events-none ${
        isDark
          ? 'bg-[#252526] border-[#3c3c3c] text-[#cccccc]'
          : 'bg-[#ffffff] border-[#cbd5e1] text-[#334155]'
      }`}
    >
      <div className="relative overflow-hidden rounded-[4px] bg-[#111827]">
        {posterUrl ? (
          <>
            <img
              src={posterUrl}
              alt={media.alt ?? 'Media peek'}
              decoding="async"
              style={{ filter: 'grayscale(85%) contrast(0.92)' }}
              className="block max-h-[140px] w-full object-cover"
            />
            <span className="absolute right-[4px] top-[4px] rounded bg-black/70 px-[4px] py-[1px] text-[9px] text-white">
              {isGif ? 'GIF' : 'VIDEO'}
            </span>
          </>
        ) : (
          <div className="flex h-[84px] w-full flex-col items-center justify-center gap-[4px] px-[8px] text-center text-[#e2e8f0]">
            <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-white/15 pl-[1px] text-[10px]">
              ▶
            </span>
            <span className="text-[10px] font-medium">
              {isGif ? '▶ GIF' : '▶ VIDEO · click to view'}
            </span>
          </div>
        )}
      </div>
      <div className="mt-[4px] truncate text-[10px] opacity-80">
        {media.label ?? 'Shift held - release to hide'}
      </div>
    </div>
  );
}

export interface MediaPeekPreviewHostProps {
  store: MediaPeekStore;
  shiftHeld: boolean;
  revealedMediaPostId: string | null;
  posts: readonly UnifiedPost[];
  skin: SkinMode;
}

export function MediaPeekPreviewHost({
  store,
  shiftHeld,
  revealedMediaPostId,
  posts,
  skin,
}: MediaPeekPreviewHostProps) {
  const hoveredMedia = useSyncExternalStore(
    store.subscribe,
    store.get,
    store.get,
  );

  const effectiveMedia = useMemo(() => {
    if (!hoveredMedia) {
      return null;
    }
    if (
      revealedMediaPostId &&
      (hoveredMedia.url || hoveredMedia.playableUrl) &&
      posts
        .find((p) => p.id === revealedMediaPostId)
        ?.media?.some(
          (m) =>
            m.type === hoveredMedia.type &&
            m.url === hoveredMedia.url &&
            m.playableUrl === hoveredMedia.playableUrl,
        )
    ) {
      return null;
    }
    return hoveredMedia;
  }, [hoveredMedia, posts, revealedMediaPostId]);

  return (
    <MediaPeekPreview
      shiftHeld={shiftHeld}
      media={effectiveMedia}
      skin={skin}
    />
  );
}
