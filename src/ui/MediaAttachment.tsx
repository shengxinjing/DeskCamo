import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  buildRawOriginalPostUrl,
  isRenderableImageUrl,
  resolveVideoDisplay,
} from '../core/mediaUtils';
import type { UnifiedMediaItem } from '../types';
import { isSafeExternalUrl } from './sheetFormat';

export const MediaPlaybackPausedContext = createContext<boolean>(false);

export interface MediaAttachmentProps {
  media: UnifiedMediaItem;
  theme: 'ide' | 'sheet';
  postUrl?: string;
}

interface DirectVideoAttachmentProps {
  playableUrl: string;
  posterUrl: string | null;
  isGif: boolean;
  isIde: boolean;
}

function DirectVideoAttachment({
  playableUrl,
  posterUrl,
  isGif,
  isIde,
}: DirectVideoAttachmentProps) {
  const playbackPaused = useContext(MediaPlaybackPausedContext);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isInView, setIsInView] = useState(
    () => !isGif || typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (!isGif || typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }
    const target = containerRef.current;
    if (!target) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) {
          return;
        }
        setIsInView(entry.isIntersecting);
      },
      {
        rootMargin: '60px 0px',
        threshold: 0.05,
      },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [isGif]);

  const shouldPlayGif = isGif && isInView && !playbackPaused;
  const prevShouldPlayGifRef = useRef(shouldPlayGif);
  const prevPlaybackPausedRef = useRef(playbackPaused);

  useEffect(() => {
    const video = videoRef.current;
    const prevShouldPlayGif = prevShouldPlayGifRef.current;
    const prevPlaybackPaused = prevPlaybackPausedRef.current;
    prevShouldPlayGifRef.current = shouldPlayGif;
    prevPlaybackPausedRef.current = playbackPaused;

    if (!video) {
      return;
    }

    if (playbackPaused) {
      if (!prevPlaybackPaused || !video.paused) {
        try {
          video.pause();
        } catch {
          // Ignore pause failures in synthetic DOM environments.
        }
      }
      return;
    }

    if (isGif) {
      if (shouldPlayGif) {
        if (!prevShouldPlayGif && video.paused) {
          try {
            const maybePromise = video.play();
            if (maybePromise && typeof maybePromise.catch === 'function') {
              maybePromise.catch(() => {});
            }
          } catch {
            // Ignore autoplay restrictions in synthetic DOM environments.
          }
        }
      } else if (prevShouldPlayGif || !video.paused) {
        try {
          video.pause();
        } catch {
          // Ignore pause failures in synthetic DOM environments.
        }
      }
    }
  }, [isGif, playbackPaused, shouldPlayGif]);

  const effectiveSrc = isGif
    ? shouldPlayGif
      ? playableUrl
      : undefined
    : playableUrl;
  const effectivePreload = isGif
    ? shouldPlayGif
      ? 'metadata'
      : 'none'
    : 'metadata';

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      className={
        isIde
          ? 'relative inline-block max-w-full overflow-hidden rounded border border-[#3c3c3c] bg-[#141414]'
          : 'relative overflow-hidden rounded border border-[#cbd5e1] bg-[#0f172a]'
      }
    >
      <video
        ref={videoRef}
        src={effectiveSrc}
        poster={posterUrl ?? undefined}
        muted={isGif}
        playsInline
        controls
        loop={isGif}
        autoPlay={shouldPlayGif}
        preload={effectivePreload}
        onClick={(e) => e.stopPropagation()}
        className={
          isIde
            ? 'block max-h-[240px] max-w-full bg-[#141414] object-contain'
            : 'block max-h-[280px] w-full bg-[#0f172a] object-contain'
        }
      />
      <span className="pointer-events-none absolute right-[6px] top-[6px] rounded bg-black/75 px-[5px] py-[1px] text-[9.5px] font-medium text-white">
        {isGif ? 'GIF' : 'VIDEO'}
      </span>
    </div>
  );
}

export function MediaAttachment({
  media,
  theme,
  postUrl,
}: MediaAttachmentProps) {
  const isIde = theme === 'ide';

  if (media.type === 'image') {
    if (!isRenderableImageUrl(media.url)) {
      return null;
    }

    if (isIde) {
      return (
        <img
          src={media.url}
          alt={media.alt ?? 'Attachment'}
          loading="lazy"
          decoding="async"
          className="max-h-[240px] rounded border border-[#3c3c3c] bg-[#141414] object-contain"
        />
      );
    }

    const sheetImgCard = (
      <div className="relative overflow-hidden rounded border border-[#cbd5e1] bg-[#f1f5f9]">
        <img
          src={media.url}
          alt={media.alt ?? 'Attachment'}
          loading="lazy"
          decoding="async"
          className="block max-h-[280px] w-full object-contain"
        />
      </div>
    );

    if (isSafeExternalUrl(media.url)) {
      return (
        <a
          href={media.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="block no-underline"
        >
          {sheetImgCard}
        </a>
      );
    }

    return sheetImgCard;
  }

  const { posterUrl, playableUrl, isGif } = resolveVideoDisplay(media);

  if (playableUrl) {
    return (
      <DirectVideoAttachment
        playableUrl={playableUrl}
        posterUrl={posterUrl}
        isGif={isGif}
        isIde={isIde}
      />
    );
  }

  const externalPostUrl = isSafeExternalUrl(postUrl)
    ? (buildRawOriginalPostUrl(postUrl) ?? postUrl!)
    : null;

  const streamContent = posterUrl ? (
    <div
      className={
        isIde
          ? 'group relative inline-block max-w-full overflow-hidden rounded border border-[#3c3c3c] bg-[#141414]'
          : 'group relative overflow-hidden rounded border border-[#cbd5e1] bg-[#0f172a]'
      }
    >
      <img
        src={posterUrl}
        alt={media.alt ?? 'Video'}
        loading="lazy"
        decoding="async"
        className={
          isIde
            ? 'block max-h-[240px] max-w-full object-contain'
            : 'block max-h-[280px] w-full object-contain'
        }
      />
      <div className="pointer-events-none absolute inset-0 bg-black/25 transition-colors group-hover:bg-black/35" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 flex h-[36px] w-[36px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/70 pl-[2px] text-[13px] text-white shadow-lg"
      >
        ▶
      </span>
      <span className="pointer-events-none absolute right-[6px] top-[6px] rounded bg-black/75 px-[5px] py-[1px] text-[9.5px] font-medium text-white">
        VIDEO
      </span>
      {externalPostUrl ? (
        <span className="pointer-events-none absolute bottom-[6px] left-[6px] rounded bg-black/75 px-[6px] py-[2px] text-[10px] font-medium text-white">
          Play on original ↗
        </span>
      ) : null}
    </div>
  ) : (
    <div
      className={
        isIde
          ? 'flex min-w-[220px] flex-col items-start gap-[6px] rounded border border-[#3c3c3c] bg-[#1e1e1e] px-[12px] py-[10px] text-[11.5px] text-[#cccccc] transition-colors hover:border-[#007acc]'
          : 'flex w-full flex-col items-start gap-[6px] rounded border border-[#cbd5e1] bg-[#f8fafc] px-[12px] py-[10px] text-[12px] text-[#334155] transition-colors hover:border-[#16a34a] hover:bg-[#f0fdf4]'
      }
    >
      <div className="flex items-center gap-[8px]">
        <span
          aria-hidden="true"
          className={
            isIde
              ? 'inline-flex h-[24px] w-[24px] items-center justify-center rounded-full border border-[#3c3c3c] bg-[#252526] pl-[1px] text-[10px] text-[#4ec9b0]'
              : 'inline-flex h-[24px] w-[24px] items-center justify-center rounded-full border border-[#cbd5e1] bg-[#ffffff] pl-[1px] text-[10px] text-[#15803d]'
          }
        >
          ▶
        </span>
        <span className="font-mono text-[11px] font-semibold">
          VIDEO (stream)
        </span>
      </div>
      {externalPostUrl ? (
        <span
          className={
            isIde
              ? 'text-[11px] text-[#9cdcfe]'
              : 'text-[11px] font-medium text-[#15803d]'
          }
        >
          Open original post to play ↗
        </span>
      ) : null}
    </div>
  );

  if (externalPostUrl) {
    return (
      <a
        href={externalPostUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={isIde ? 'inline-block no-underline' : 'block no-underline'}
      >
        {streamContent}
      </a>
    );
  }

  return streamContent;
}
