import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XAdapter } from '../src/adapters/x';
import { getCachedPostCodeLines } from '../src/core/codeTemplates';
import type { MediaPeekInfo, UnifiedPost } from '../src/types';
import { createMediaPeekStore } from '../src/ui/MediaPeekPreview';
import { getCachedSheetRowText } from '../src/ui/sheetFormat';

function createTweetNode(index: number, expandable = false): HTMLElement {
  const id = String(1000000 + index);
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');

  const userName = document.createElement('div');
  userName.setAttribute('data-testid', 'User-Name');
  userName.innerHTML = `<a href="/user${index}"><span>Author ${index}</span></a><span>@user${index}</span>`;
  article.appendChild(userName);

  const statusLink = document.createElement('a');
  statusLink.href = `/user${index}/status/${id}`;
  const time = document.createElement('time');
  time.setAttribute('datetime', '2026-11-30T08:00:00.000Z');
  time.textContent = '1h';
  statusLink.appendChild(time);
  article.appendChild(statusLink);

  const tweetText = document.createElement('div');
  tweetText.setAttribute('data-testid', 'tweetText');
  tweetText.textContent = `Post content number ${index} with deterministic payload.`;
  article.appendChild(tweetText);

  if (expandable) {
    const showMore = document.createElement('button');
    showMore.setAttribute('data-testid', 'tweet-text-show-more-link');
    showMore.textContent = 'Show more';
    article.appendChild(showMore);
  }

  const replyBtn = document.createElement('button');
  replyBtn.setAttribute('data-testid', 'reply');
  replyBtn.textContent = '3';
  article.appendChild(replyBtn);

  const likeBtn = document.createElement('button');
  likeBtn.setAttribute('data-testid', 'like');
  likeBtn.textContent = '42';
  article.appendChild(likeBtn);

  const bookmarkBtn = document.createElement('button');
  bookmarkBtn.setAttribute('data-testid', 'bookmark');
  article.appendChild(bookmarkBtn);

  return article;
}

function makeUnifiedPost(index: number, longBody = false): UnifiedPost {
  const paragraph =
    'Structured feed content line designed to exercise wrapping across wide paragraphs. ';
  const body = longBody
    ? `${paragraph.repeat(40)}\n\n${paragraph.repeat(40)}`
    : `Short post body #${index}`;

  return {
    id: `post-${index}`,
    platform: 'x',
    tabKey: 'for-you',
    title: `Title for post ${index}`,
    body,
    author: {
      name: `User ${index}`,
      handle: `@user${index}`,
    },
    publishedAt: '1h',
    metrics: {
      likes: index * 3,
      replies: index,
    },
    url: `https://x.com/user${index}/status/${1000000 + index}`,
  };
}

describe('Phase 2 performance regressions', () => {
  let mainEl: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    mainEl = document.createElement('main');
    document.body.appendChild(mainEl);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    window.history.replaceState({}, '', '/');
  });

  it('performs zero DOM queries across 500 canExpandPost calls when 470 posts are unmounted', () => {
    const adapter = new XAdapter(document, window);
    let latestPosts: UnifiedPost[] = [];

    // Batch 1: mount 470 tweets
    const frag1 = document.createDocumentFragment();
    for (let i = 0; i < 470; i += 1) {
      frag1.appendChild(createTweetNode(i, i % 10 === 0));
    }
    mainEl.appendChild(frag1);

    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });
    expect(latestPosts).toHaveLength(470);

    // Batch 2: unmount the 470 tweets and mount 30 live tweets (simulating virtualized DOM)
    mainEl.innerHTML = '';
    const frag2 = document.createDocumentFragment();
    for (let i = 470; i < 500; i += 1) {
      frag2.appendChild(createTweetNode(i, i % 5 === 0));
    }
    mainEl.appendChild(frag2);

    adapter.scanNow();
    expect(latestPosts).toHaveLength(500);

    const querySpy = vi.spyOn(document, 'querySelectorAll');
    for (const post of latestPosts) {
      adapter.canExpandPost(post.id);
    }

    expect(querySpy).toHaveBeenCalledTimes(0);
    // Off-DOM unmounted posts report false without querying DOM; live DOM posts reflect their snapshot
    expect(adapter.canExpandPost(String(1000000))).toBe(false);
    expect(adapter.canExpandPost(String(1000471))).toBe(false);
    expect(adapter.canExpandPost(String(1000475))).toBe(true);

    stop();
  });

  it('skips redundant onUpdate emissions and reuses 100% post references across unchanged scanNow runs', () => {
    const adapter = new XAdapter(document, window);
    const emissions: UnifiedPost[][] = [];

    const frag = document.createDocumentFragment();
    for (let i = 0; i < 40; i += 1) {
      frag.appendChild(createTweetNode(i));
    }
    mainEl.appendChild(frag);

    const stop = adapter.start((posts) => {
      emissions.push(posts);
    });
    expect(emissions).toHaveLength(1);
    const initialSnapshot = [...emissions[0]!];

    for (let i = 0; i < 5; i += 1) {
      adapter.scanNow();
    }

    // Zero additional emissions when DOM state is unchanged
    expect(emissions).toHaveLength(1);
    // Reference stability check across stored snapshot
    expect(emissions[0]!.every((post, idx) => post === initialSnapshot[idx])).toBe(
      true,
    );

    stop();
  });

  it('caches formatted code lines across 500 posts including 5,000+ char long posts', () => {
    const posts = Array.from({ length: 500 }, (_, i) =>
      makeUnifiedPost(i, i < 10),
    );
    expect(posts[0]!.body.length).toBeGreaterThan(5000);

    const firstPass = posts.map((post) =>
      getCachedPostCodeLines(post, 'ts', 110),
    );
    // Long multi-paragraph posts must wrap into multiple lines
    expect(firstPass[0]!.length).toBeGreaterThan(50);

    // Replace only 1 post out of 500
    const updatedPosts = [...posts];
    updatedPosts[250] = {
      ...posts[250]!,
      body: 'Updated body for single post #250',
    };

    const secondPass = updatedPosts.map((post) =>
      getCachedPostCodeLines(post, 'ts', 110),
    );

    let cacheHits = 0;
    for (let i = 0; i < 500; i += 1) {
      if (i !== 250 && secondPass[i] === firstPass[i]) {
        cacheHits += 1;
      }
    }

    expect(cacheHits).toBe(499);
    expect(secondPass[250]).not.toBe(firstPass[250]);
  });

  it('returns identical cached SheetRowText objects for unchanged UnifiedPost instances', () => {
    const post = makeUnifiedPost(1, false);
    const first = getCachedSheetRowText(post);
    const second = getCachedSheetRowText(post);

    expect(second).toBe(first);
    expect(first.distinctTitle).toBe('Title for post 1');
    expect(first.body).toBe('Short post body #1');

    const clonedPost: UnifiedPost = { ...post };
    const third = getCachedSheetRowText(clonedPost);
    expect(third).not.toBe(first);
    expect(third).toEqual(first);
  });

  it('notifies MediaPeekStore subscribers on change and stops after unsubscribe', () => {
    const store = createMediaPeekStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const sampleA: MediaPeekInfo = {
      url: 'https://example.com/a.jpg',
      type: 'image',
      alt: 'Sample A',
      label: '1 attachment(s)',
    };

    expect(store.get()).toBeNull();

    store.set(sampleA);
    expect(store.get()).toEqual(sampleA);
    expect(listener).toHaveBeenCalledTimes(1);

    // Setting structurally identical payload does not trigger duplicate notification
    store.set({ ...sampleA });
    expect(listener).toHaveBeenCalledTimes(1);

    store.set(null);
    expect(store.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.set(sampleA);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
