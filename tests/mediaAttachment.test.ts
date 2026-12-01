import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaPeekInfo, UnifiedMediaItem, UnifiedPost } from '../src/types';
import {
  MediaAttachment,
  MediaPlaybackPausedContext,
} from '../src/ui/MediaAttachment';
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

  it('defers offscreen GIF src until intersecting and pauses when scrolled out of view', () => {
    let ioCallback: IntersectionObserverCallback | null = null;
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
      takeRecords = () => [];
      root = null;
      rootMargin = '';
      thresholds = [];
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    const media: UnifiedMediaItem = {
      type: 'video',
      url: 'https://pbs.twimg.com/tweet_video_thumb/lazy.jpg',
      playableUrl: 'https://video.twimg.com/tweet_video/lazy.mp4',
      isGif: true,
      alt: 'GIF',
    };

    act(() => {
      root.render(
        createElement(MediaAttachment, {
          media,
          theme: 'ide',
          postUrl: 'https://x.com/alice/status/99',
        }),
      );
    });

    const video = container.querySelector('video')!;
    const playSpy = vi.fn(() => Promise.resolve());
    const pauseSpy = vi.fn();
    video.play = playSpy;
    video.pause = pauseSpy;

    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(video.getAttribute('src')).toBeNull();
    expect(video.getAttribute('poster')).toBe(
      'https://pbs.twimg.com/tweet_video_thumb/lazy.jpg',
    );
    expect(video.autoplay).toBe(false);
    expect(video.preload).toBe('none');

    // Scroll into view -> attaches src, enables autoplay, and calls play()
    act(() => {
      ioCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(video.getAttribute('src')).toBe(
      'https://video.twimg.com/tweet_video/lazy.mp4',
    );
    expect(video.autoplay).toBe(true);
    expect(video.preload).toBe('metadata');
    expect(playSpy).toHaveBeenCalledTimes(1);

    // Scroll back offscreen -> pauses and releases src
    act(() => {
      ioCallback?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(video.getAttribute('src')).toBeNull();
    expect(video.autoplay).toBe(false);
    expect(video.preload).toBe('none');

    vi.unstubAllGlobals();
  });

  it('pauses both GIF and direct MP4 videos when MediaPlaybackPausedContext is true (Boss Key / hidden tab)', () => {
    const gifMedia: UnifiedMediaItem = {
      type: 'video',
      url: 'https://pbs.twimg.com/tweet_video_thumb/boss.jpg',
      playableUrl: 'https://video.twimg.com/tweet_video/boss.mp4',
      isGif: true,
      alt: 'GIF',
    };
    const mp4Media: UnifiedMediaItem = {
      type: 'video',
      url: 'https://cdn.example.com/poster.jpg',
      playableUrl: 'https://cdn.example.com/clip.mp4',
      alt: 'Video',
    };

    const renderWithPaused = (paused: boolean) => {
      act(() => {
        root.render(
          createElement(
            MediaPlaybackPausedContext.Provider,
            { value: paused },
            createElement(MediaAttachment, {
              media: gifMedia,
              theme: 'ide',
            }),
            createElement(MediaAttachment, {
              media: mp4Media,
              theme: 'sheet',
            }),
          ),
        );
      });
    };

    renderWithPaused(false);
    const videos = Array.from(container.querySelectorAll('video'));
    expect(videos).toHaveLength(2);
    const [gifVideo, mp4Video] = videos as [HTMLVideoElement, HTMLVideoElement];

    const gifPause = vi.fn();
    const gifPlay = vi.fn(() => Promise.resolve());
    const mp4Pause = vi.fn();
    const mp4Play = vi.fn(() => Promise.resolve());
    gifVideo.pause = gifPause;
    gifVideo.play = gifPlay;
    mp4Video.pause = mp4Pause;
    mp4Video.play = mp4Play;
    Object.defineProperty(mp4Video, 'paused', {
      configurable: true,
      get: () => false,
    });

    // Activating Boss Key / hiding tab pauses both videos and stops GIF autoplay.
    renderWithPaused(true);
    expect(gifPause).toHaveBeenCalledTimes(1);
    expect(mp4Pause).toHaveBeenCalledTimes(1);
    expect(gifVideo.getAttribute('src')).toBeNull();
    expect(gifVideo.autoplay).toBe(false);

    // Dismissing Boss Key resumes GIF only, keeping non-GIF MP4 paused.
    renderWithPaused(false);
    expect(gifVideo.getAttribute('src')).toBe(
      'https://video.twimg.com/tweet_video/boss.mp4',
    );
    expect(gifPlay).toHaveBeenCalledTimes(1);
    expect(mp4Play).not.toHaveBeenCalled();
  });
});
