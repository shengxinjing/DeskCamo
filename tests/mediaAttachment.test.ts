import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaPeekInfo, UnifiedMediaItem, UnifiedPost } from '../src/types';
import { MediaAttachment } from '../src/ui/MediaAttachment';
import {
  createMediaPeekStore,
  MediaPeekPreview,
  MediaPeekPreviewHost,
} from '../src/ui/MediaPeekPreview';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

describe('MediaAttachment and MediaPeekPreview', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it.each(['ide', 'sheet'] as const)(
    'renders direct-playable GIF as looping <video> in %s theme and stops click propagation',
    (theme) => {
      const parentClick = vi.fn();
      const media: UnifiedMediaItem = {
        type: 'video',
        url: 'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
        playableUrl: 'https://video.twimg.com/tweet_video/demo.mp4',
        isGif: true,
        alt: 'GIF',
      };

      act(() => {
        root.render(
          createElement(
            'div',
            { onClick: parentClick },
            createElement(MediaAttachment, {
              media,
              theme,
              postUrl: 'https://x.com/alice/status/1',
            }),
          ),
        );
      });

      expect(container.querySelector('img')).toBeNull();
      const video = container.querySelector('video');
      expect(video).not.toBeNull();
      expect(video?.getAttribute('src')).toBe(
        'https://video.twimg.com/tweet_video/demo.mp4',
      );
      expect(video?.getAttribute('poster')).toBe(
        'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
      );
      expect(video?.muted).toBe(true);
      expect(video?.loop).toBe(true);
      expect(video?.autoplay).toBe(true);
      expect(video?.controls).toBe(true);
      expect(container.textContent).toContain('GIF');
      expect(container.textContent).not.toContain('MUTED');

      act(() => {
        video!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(parentClick).not.toHaveBeenCalled();
    },
  );

  it.each(['ide', 'sheet'] as const)(
    'renders direct-playable non-GIF .mp4 unmuted with VIDEO badge and no autoplay in %s theme',
    (theme) => {
      const media: UnifiedMediaItem = {
        type: 'video',
        url: 'https://cdn.example.com/poster.jpg',
        playableUrl: 'https://cdn.example.com/clip.mp4',
        alt: 'Video',
      };

      act(() => {
        root.render(
          createElement(MediaAttachment, {
            media,
            theme,
            postUrl: 'https://x.com/alice/status/2',
          }),
        );
      });

      const video = container.querySelector('video');
      expect(video).not.toBeNull();
      expect(video?.muted).toBe(false);
      expect(video?.loop).toBe(false);
      expect(video?.autoplay).toBe(false);
      expect(video?.controls).toBe(true);
      expect(container.textContent).toContain('VIDEO');
      expect(container.textContent).not.toContain('MUTED');
    },
  );

  it.each(['ide', 'sheet'] as const)(
    'renders MSE stream video with poster as <img> + raw post link + VIDEO badge in %s theme',
    (theme) => {
      const media: UnifiedMediaItem = {
        type: 'video',
        url: 'https://pbs.twimg.com/ext_tw_video_thumb/stream-poster.jpg',
        alt: 'Video',
      };

      act(() => {
        root.render(
          createElement(MediaAttachment, {
            media,
            theme,
            postUrl: 'https://x.com/alice/status/3',
          }),
        );
      });

      expect(container.querySelector('video')).toBeNull();
      const link = container.querySelector('a');
      expect(link?.getAttribute('href')).toBe(
        'https://x.com/alice/status/3#deskcamo-raw',
      );
      const img = container.querySelector('img');
      expect(img?.getAttribute('src')).toBe(
        'https://pbs.twimg.com/ext_tw_video_thumb/stream-poster.jpg',
      );
      expect(container.textContent).toContain('VIDEO');
      expect(container.textContent).toContain('Play on original ↗');
    },
  );

  it.each(['ide', 'sheet'] as const)(
    'renders posterless MSE video as fallback card with raw post link and zero <img> elements in %s theme',
    (theme) => {
      const media: UnifiedMediaItem = {
        type: 'video',
        url: '',
        alt: 'Video',
      };

      act(() => {
        root.render(
          createElement(MediaAttachment, {
            media,
            theme,
            postUrl: 'https://x.com/alice/status/4',
          }),
        );
      });

      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('video')).toBeNull();
      const link = container.querySelector('a');
      expect(link?.getAttribute('href')).toBe(
        'https://x.com/alice/status/4#deskcamo-raw',
      );
      expect(container.textContent).toContain('VIDEO (stream)');
      expect(container.textContent).toContain('Open original post to play ↗');
    },
  );

  it('MediaPeekPreview never renders <img src="blob:..."> or <img src="...mp4">', () => {
    const blobMedia: MediaPeekInfo = {
      type: 'video',
      url: 'blob:https://x.com/1111-2222',
      alt: 'Video',
    };
    act(() => {
      root.render(
        createElement(MediaPeekPreview, {
          shiftHeld: true,
          media: blobMedia,
          skin: 'ide',
        }),
      );
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('▶ VIDEO · click to view');

    const mp4Media: MediaPeekInfo = {
      type: 'video',
      url: 'https://video.twimg.com/tweet_video/demo.mp4',
      playableUrl: 'https://video.twimg.com/tweet_video/demo.mp4',
      isGif: true,
      alt: 'GIF',
    };
    act(() => {
      root.render(
        createElement(MediaPeekPreview, {
          shiftHeld: true,
          media: mp4Media,
          skin: 'sheet',
        }),
      );
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('▶ GIF');

    const posterGifMedia: MediaPeekInfo = {
      type: 'video',
      url: 'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
      playableUrl: 'https://video.twimg.com/tweet_video/demo.mp4',
      isGif: true,
      alt: 'GIF',
    };
    act(() => {
      root.render(
        createElement(MediaPeekPreview, {
          shiftHeld: true,
          media: posterGifMedia,
          skin: 'ide',
        }),
      );
    });
    const posterImg = container.querySelector('img');
    expect(posterImg?.getAttribute('src')).toBe(
      'https://pbs.twimg.com/tweet_video_thumb/demo.jpg',
    );
    expect(container.textContent).toContain('GIF');
    expect(container.textContent).not.toContain('MUTED');
  });

  it('MediaPeekPreviewHost keeps peek visible for posterless videos across different posts', () => {
    const store = createMediaPeekStore();
    const posts: UnifiedPost[] = [
      {
        id: 'post-a',
        platform: 'x',
        tabKey: 'for-you',
        body: 'Post A',
        author: { name: 'A' },
        publishedAt: '',
        metrics: {},
        url: 'https://x.com/a/status/1',
        media: [{ type: 'video', url: '', alt: 'Video' }],
      },
      {
        id: 'post-b',
        platform: 'x',
        tabKey: 'for-you',
        body: 'Post B',
        author: { name: 'B' },
        publishedAt: '',
        metrics: {},
        url: 'https://x.com/b/status/2',
        media: [{ type: 'video', url: '', alt: 'Video' }],
      },
    ];

    act(() => {
      store.set({
        type: 'video',
        url: '',
        alt: 'Video',
        label: '1 attachment(s)',
      });
      root.render(
        createElement(MediaPeekPreviewHost, {
          store,
          shiftHeld: true,
          revealedMediaPostId: 'post-a',
          posts,
          skin: 'ide',
        }),
      );
    });

    expect(container.textContent).toContain('▶ VIDEO · click to view');
    expect(container.querySelector('img')).toBeNull();
  });
});
