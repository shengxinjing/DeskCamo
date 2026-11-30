import { describe, expect, it } from 'vitest';
import {
  buildRawOriginalPostUrl,
  hasRawViewBypass,
  isDirectPlayableVideoUrl,
  isGifVideoUrl,
  isRenderableImageUrl,
  resolveVideoDisplay,
} from '../src/core/mediaUtils';

describe('mediaUtils', () => {
  describe('isDirectPlayableVideoUrl', () => {
    it('accepts direct http/https video files and X tweet_video GIF URLs', () => {
      expect(isDirectPlayableVideoUrl('https://cdn.example.com/clip.mp4')).toBe(
        true,
      );
      expect(
        isDirectPlayableVideoUrl('http://cdn.example.com/clip.WEBM?token=1'),
      ).toBe(true);
      expect(isDirectPlayableVideoUrl('https://cdn.example.com/clip.mov')).toBe(
        true,
      );
      expect(isDirectPlayableVideoUrl('https://cdn.example.com/clip.m4v')).toBe(
        true,
      );
      expect(isDirectPlayableVideoUrl('https://cdn.example.com/clip.ogv')).toBe(
        true,
      );
      expect(
        isDirectPlayableVideoUrl(
          'https://video.twimg.com/tweet_video/DemoGif123.mp4',
        ),
      ).toBe(true);
      expect(
        isDirectPlayableVideoUrl(
          'https://video.twimg.com/tweet_video/DemoGifNoExt',
        ),
      ).toBe(true);
    });

    it('rejects blob:, data:, streaming manifests (.m3u8/.mpd), images, and invalid URLs', () => {
      expect(isDirectPlayableVideoUrl(null)).toBe(false);
      expect(isDirectPlayableVideoUrl(undefined)).toBe(false);
      expect(isDirectPlayableVideoUrl('')).toBe(false);
      expect(
        isDirectPlayableVideoUrl('blob:https://x.com/12345-67890-abcdef'),
      ).toBe(false);
      expect(isDirectPlayableVideoUrl('data:video/mp4;base64,AAAA')).toBe(
        false,
      );
      expect(
        isDirectPlayableVideoUrl('https://video.twimg.com/ext_tw_video/1.m3u8'),
      ).toBe(false);
      expect(
        isDirectPlayableVideoUrl('https://video.twimg.com/tweet_video/1.m3u8'),
      ).toBe(false);
      expect(
        isDirectPlayableVideoUrl('https://cdn.example.com/stream/manifest.mpd'),
      ).toBe(false);
      expect(
        isDirectPlayableVideoUrl('https://pbs.twimg.com/media/photo.jpg'),
      ).toBe(false);
      expect(isDirectPlayableVideoUrl('/relative/video.mp4')).toBe(false);
    });
  });

  describe('isRenderableImageUrl', () => {
    it('accepts http/https image URLs and raster data:image/ URLs', () => {
      expect(
        isRenderableImageUrl('https://pbs.twimg.com/media/sample.jpg'),
      ).toBe(true);
      expect(
        isRenderableImageUrl(
          'https://pbs.twimg.com/ext_tw_video_thumb/123/pu/img/abc.jpg',
        ),
      ).toBe(true);
      expect(isRenderableImageUrl('http://example.com/pic.webp?w=800')).toBe(
        true,
      );
      expect(
        isRenderableImageUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='),
      ).toBe(true);
      expect(
        isRenderableImageUrl('data:image/webp;base64,UklGRh4AAABXRUJQ'),
      ).toBe(true);
    });

    it('rejects empty strings, blob:, javascript:, data:image/svg+xml, and video/stream extensions', () => {
      expect(isRenderableImageUrl('')).toBe(false);
      expect(isRenderableImageUrl('   ')).toBe(false);
      expect(isRenderableImageUrl(null)).toBe(false);
      expect(isRenderableImageUrl('blob:https://x.com/abc-def')).toBe(false);
      expect(isRenderableImageUrl('javascript:alert(1)')).toBe(false);
      expect(
        isRenderableImageUrl('data:image/svg+xml;utf8,<svg></svg>'),
      ).toBe(false);
      expect(isRenderableImageUrl('data:text/html,<script></script>')).toBe(
        false,
      );
      expect(
        isRenderableImageUrl('https://video.twimg.com/tweet_video/demo.mp4'),
      ).toBe(false);
      expect(isRenderableImageUrl('https://cdn.example.com/clip.webm')).toBe(
        false,
      );
      expect(isRenderableImageUrl('https://cdn.example.com/clip.mov')).toBe(
        false,
      );
      expect(isRenderableImageUrl('https://cdn.example.com/clip.m4v')).toBe(
        false,
      );
      expect(isRenderableImageUrl('https://cdn.example.com/clip.ogv')).toBe(
        false,
      );
      expect(isRenderableImageUrl('https://cdn.example.com/live.m3u8')).toBe(
        false,
      );
      expect(isRenderableImageUrl('https://cdn.example.com/live.mpd')).toBe(
        false,
      );
    });
  });

  describe('isGifVideoUrl', () => {
    it('matches X tweet_video URLs only', () => {
      expect(
        isGifVideoUrl('https://video.twimg.com/tweet_video/sample.mp4'),
      ).toBe(true);
      expect(
        isGifVideoUrl('https://video.twimg.com/ext_tw_video/123/vid.mp4'),
      ).toBe(false);
      expect(isGifVideoUrl('blob:https://x.com/tweet_video/123')).toBe(false);
    });
  });

  describe('resolveVideoDisplay', () => {
    it('resolves X GIF with poster and direct MP4 playableUrl', () => {
      expect(
        resolveVideoDisplay({
          url: 'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
          playableUrl: 'https://video.twimg.com/tweet_video/demo.mp4',
        }),
      ).toEqual({
        posterUrl: 'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
        playableUrl: 'https://video.twimg.com/tweet_video/demo.mp4',
        isGif: true,
      });
    });

    it('resolves direct .mp4 when passed in url without separate playableUrl', () => {
      expect(
        resolveVideoDisplay({
          url: 'https://cdn.example.com/video.mp4',
        }),
      ).toEqual({
        posterUrl: null,
        playableUrl: 'https://cdn.example.com/video.mp4',
        isGif: false,
      });
    });

    it('rejects blob: URLs and preserves null poster for posterless videos', () => {
      expect(
        resolveVideoDisplay({
          url: '',
        }),
      ).toEqual({
        posterUrl: null,
        playableUrl: null,
        isGif: false,
      });

      expect(
        resolveVideoDisplay({
          url: 'blob:https://x.com/1111-2222',
          playableUrl: 'blob:https://x.com/1111-2222',
        }),
      ).toEqual({
        posterUrl: null,
        playableUrl: null,
        isGif: false,
      });
    });
  });

  describe('raw original-post view helpers', () => {
    it('appends #deskcamo-raw to safe http(s) URLs without clobbering existing fragments', () => {
      expect(buildRawOriginalPostUrl('https://x.com/alice/status/123')).toBe(
        'https://x.com/alice/status/123#deskcamo-raw',
      );
      expect(
        buildRawOriginalPostUrl('https://x.com/alice/status/123#deskcamo-raw'),
      ).toBe('https://x.com/alice/status/123#deskcamo-raw');
      expect(
        buildRawOriginalPostUrl('https://www.v2ex.com/t/100#reply12'),
      ).toBe('https://www.v2ex.com/t/100#reply12');
      expect(buildRawOriginalPostUrl('javascript:alert(1)')).toBeNull();
      expect(buildRawOriginalPostUrl('')).toBeNull();
    });

    it('detects #deskcamo-raw bypass fragment accurately', () => {
      expect(
        hasRawViewBypass('https://x.com/alice/status/123#deskcamo-raw'),
      ).toBe(true);
      expect(hasRawViewBypass('https://x.com/alice/status/123')).toBe(false);
      expect(hasRawViewBypass('https://x.com/alice/status/123#other')).toBe(
        false,
      );
      expect(hasRawViewBypass('javascript:void(0)#deskcamo-raw')).toBe(false);
    });
  });
});
