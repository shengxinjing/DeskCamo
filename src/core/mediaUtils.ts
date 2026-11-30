import type { UnifiedMediaItem } from '../types';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)$/i;
const STREAM_MANIFEST_EXT_RE = /\.(m3u8|mpd)$/i;
const NON_IMAGE_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|m3u8|mpd)$/i;

export const RAW_VIEW_HASH_TOKEN = 'deskcamo-raw';

/**
 * Returns true when a URL carries the local-only #deskcamo-raw fragment used
 * to open an original post in unskinned mode for native video playback.
 */
export function hasRawViewBypass(url: string | null | undefined): boolean {
  const parsed = parseSafeUrl(url);
  if (!parsed || !isHttpOrHttps(parsed)) {
    return false;
  }
  return parsed.hash === `#${RAW_VIEW_HASH_TOKEN}`;
}

/**
 * Appends the client-only #deskcamo-raw fragment to a safe http(s) post URL
 * (when no other fragment is present) so opening a stream video opens the
 * original page without re-applying the DeskCamo overlay.
 */
export function buildRawOriginalPostUrl(
  url: string | null | undefined,
): string | null {
  const parsed = parseSafeUrl(url);
  if (!parsed || !isHttpOrHttps(parsed)) {
    return null;
  }
  if (!parsed.hash) {
    parsed.hash = RAW_VIEW_HASH_TOKEN;
  }
  return parsed.toString();
}

function parseSafeUrl(raw: string | null | undefined): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

function isHttpOrHttps(parsed: URL): boolean {
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

/** Returns true only for direct-playable HTTP(S) video files or X tweet_video GIF MP4s. */
export function isDirectPlayableVideoUrl(
  url: string | null | undefined,
): boolean {
  const parsed = parseSafeUrl(url);
  if (!parsed || !isHttpOrHttps(parsed)) {
    return false;
  }
  const pathname = parsed.pathname.toLowerCase();
  if (STREAM_MANIFEST_EXT_RE.test(pathname)) {
    return false;
  }
  if (VIDEO_EXT_RE.test(pathname)) {
    return true;
  }
  return (
    parsed.hostname.toLowerCase() === 'video.twimg.com' &&
    pathname.includes('/tweet_video/')
  );
}

/** Returns true when a URL is safe and renderable inside an <img> tag. */
export function isRenderableImageUrl(
  url: string | null | undefined,
): boolean {
  const trimmed = url?.trim();
  if (!trimmed) {
    return false;
  }
  const parsed = parseSafeUrl(trimmed);
  if (!parsed) {
    return false;
  }
  if (parsed.protocol === 'data:') {
    const lower = trimmed.toLowerCase();
    return (
      lower.startsWith('data:image/') &&
      !lower.startsWith('data:image/svg+xml')
    );
  }
  if (!isHttpOrHttps(parsed)) {
    return false;
  }
  return !NON_IMAGE_EXT_RE.test(parsed.pathname);
}

/** Returns true for X tweet_video looping GIF URLs. */
export function isGifVideoUrl(url: string | null | undefined): boolean {
  const parsed = parseSafeUrl(url);
  if (!parsed || !isHttpOrHttps(parsed)) {
    return false;
  }
  const pathname = parsed.pathname.toLowerCase();
  if (STREAM_MANIFEST_EXT_RE.test(pathname)) {
    return false;
  }
  return (
    parsed.hostname.toLowerCase() === 'video.twimg.com' &&
    pathname.includes('/tweet_video/')
  );
}

export interface ResolvedVideoDisplay {
  posterUrl: string | null;
  playableUrl: string | null;
  isGif: boolean;
}

/** Resolves normalized poster image, direct playable stream, and GIF flag for a video item. */
export function resolveVideoDisplay(
  media: Pick<UnifiedMediaItem, 'url' | 'playableUrl' | 'isGif'>,
): ResolvedVideoDisplay {
  const posterUrl = isRenderableImageUrl(media.url) ? media.url : null;
  const playableUrl = isDirectPlayableVideoUrl(media.playableUrl)
    ? media.playableUrl!
    : isDirectPlayableVideoUrl(media.url)
      ? media.url
      : null;
  const isGif = Boolean(
    media.isGif ||
      isGifVideoUrl(playableUrl) ||
      (posterUrl && posterUrl.includes('tweet_video_thumb')),
  );

  return {
    posterUrl,
    playableUrl,
    isGif,
  };
}
