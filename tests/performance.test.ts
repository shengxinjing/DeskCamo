import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedditAdapter } from '../src/adapters/reddit';
import { V2exAdapter } from '../src/adapters/v2ex';
import { XAdapter } from '../src/adapters/x';
import { XueqiuAdapter } from '../src/adapters/xueqiu';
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

  it('ignores unrelated mutations and incrementally caches unchanged Reddit feed cards', async () => {
    vi.useFakeTimers();
    const feed = document.createElement('shreddit-feed');
    const makeRedditCard = (idx: number) => {
      const card = document.createElement('shreddit-post');
      card.setAttribute('id', `t3_perf_${idx}`);
      card.setAttribute('post-title', `Reddit Post ${idx}`);
      card.setAttribute('author', `redditor_${idx}`);
      card.setAttribute('subreddit-prefixed-name', 'r/typescript');
      card.setAttribute('permalink', `/r/typescript/comments/perf_${idx}/post/`);
      card.setAttribute('score', String(10 + idx));
      card.setAttribute('comment-count', String(idx % 20));
      const body = document.createElement('div');
      body.setAttribute('slot', 'text-body');
      body.innerHTML = `<p>Body copy for Reddit item ${idx}.</p>`;
      card.appendChild(body);
      return card;
    };

    for (let i = 0; i < 120; i += 1) {
      feed.appendChild(makeRedditCard(i));
    }
    document.body.appendChild(feed);

    const adapter = new RedditAdapter(document, window);
    const parseSpy = vi.spyOn(
      adapter as unknown as { parseShredditCard: (...args: unknown[]) => unknown },
      'parseShredditCard',
    );
    let latestPosts: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });

    expect(latestPosts).toHaveLength(120);
    expect(parseSpy).toHaveBeenCalledTimes(120);
    const initialSnapshot = [...latestPosts];
    parseSpy.mockClear();

    // Unrelated sidebar mutation outside shreddit-feed/shreddit-post triggers zero scans.
    const sidebar = document.createElement('aside');
    sidebar.className = 'sidebar-promo';
    sidebar.innerHTML = '<div><span>Live users: 999</span></div>';
    document.body.appendChild(sidebar);
    await Promise.resolve();
    vi.advanceTimersByTime(600);
    expect(parseSpy).toHaveBeenCalledTimes(0);

    // Appending 1 new post parses only that 1 new card and reuses all 120 cached posts.
    feed.appendChild(makeRedditCard(120));
    await Promise.resolve();
    vi.advanceTimersByTime(600);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(latestPosts).toHaveLength(121);
    expect(
      initialSnapshot.every((post, idx) => post === latestPosts[idx]),
    ).toBe(true);

    stop();
    vi.useRealTimers();
  });

  it('ignores unrelated mutations and incrementally caches Xueqiu cards and ad checks across loadMore', async () => {
    vi.useFakeTimers();
    const list = document.createElement('div');
    list.className = 'style_home__timeline_list';
    const makeXueqiuCard = (idx: number) => {
      const card = document.createElement('article');
      card.className = 'style_timeline__item_perf';
      card.innerHTML = `
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1">投资者${idx}</a>
          <a class="style_date-and-source_ds1" data-id="${900000 + idx}" href="/100/${900000 + idx}">10分钟前</a>
        </div>
        <div class="style_timeline__item__content_c1">
          <div class="style_content--description_cd1">雪球长列表性能回归验证内容 ${idx}</div>
        </div>
      `;
      return card;
    };

    for (let i = 0; i < 120; i += 1) {
      list.appendChild(makeXueqiuCard(i));
    }
    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.className = 'style_load-more_lm1';
    loadMoreBtn.textContent = '加载更多';
    loadMoreBtn.addEventListener('click', () => {
      list.appendChild(makeXueqiuCard(120));
    });
    document.body.append(list, loadMoreBtn);

    const adapter = new XueqiuAdapter(document, window);
    const parseSpy = vi.spyOn(
      adapter as unknown as { parseTimelineCard: (...args: unknown[]) => unknown },
      'parseTimelineCard',
    );
    const adSpy = vi.spyOn(
      adapter as unknown as { computeIsAdCard: (...args: unknown[]) => unknown },
      'computeIsAdCard',
    );
    let latestPosts: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });

    expect(latestPosts).toHaveLength(120);
    expect(parseSpy).toHaveBeenCalledTimes(120);
    expect(adSpy).toHaveBeenCalledTimes(120);
    const initialSnapshot = [...latestPosts];
    parseSpy.mockClear();
    adSpy.mockClear();

    // Unrelated ticker mutation outside feed triggers zero parses or ad checks.
    const ticker = document.createElement('div');
    ticker.className = 'market-ticker-banner';
    ticker.textContent = 'SH000001 +0.42%';
    document.body.appendChild(ticker);
    await Promise.resolve();
    vi.advanceTimersByTime(600);
    expect(parseSpy).toHaveBeenCalledTimes(0);
    expect(adSpy).toHaveBeenCalledTimes(0);

    // loadMore appends 1 card and runs follow-ups without reparsing the 120 cached cards.
    adapter.loadMore();
    await Promise.resolve();
    vi.advanceTimersByTime(1000);
    expect(latestPosts).toHaveLength(121);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(adSpy).toHaveBeenCalledTimes(1);
    expect(
      initialSnapshot.every((post, idx) => post === latestPosts[idx]),
    ).toBe(true);

    stop();
    vi.useRealTimers();
  });

  it('ignores unrelated sidebar mutations on V2EX pages', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <div id="Main">
        <div class="box">
          <div class="cell item">
            <span class="item_title"><a class="topic-link" href="/t/1001">V2EX Perf Topic</a></span>
            <span class="topic_info"><strong><a>alice</a></strong></span>
          </div>
        </div>
      </div>
      <div id="Rightbar"></div>
    `;

    const adapter = new V2exAdapter(document, window);
    const parseSpy = vi.spyOn(
      adapter as unknown as { parseTopicRow: (...args: unknown[]) => unknown },
      'parseTopicRow',
    );
    const stop = adapter.start(() => {});
    expect(parseSpy).toHaveBeenCalledTimes(1);
    parseSpy.mockClear();

    const rightbar = document.getElementById('Rightbar')!;
    const adWidget = document.createElement('div');
    adWidget.className = 'box';
    adWidget.textContent = 'Sidebar update';
    rightbar.appendChild(adWidget);
    await Promise.resolve();
    vi.advanceTimersByTime(600);
    expect(parseSpy).toHaveBeenCalledTimes(0);

    stop();
    vi.useRealTimers();
  });

  it('keeps X adapter action-state maps bounded by actual posts and excludes detail replies', () => {
    window.history.replaceState({}, '', '/user0/status/1000000');

    const frag = document.createDocumentFragment();
    frag.appendChild(createTweetNode(0, true));
    for (let i = 1; i <= 250; i += 1) {
      frag.appendChild(createTweetNode(i, false));
    }
    mainEl.appendChild(frag);

    const adapter = new XAdapter(document, window);
    let latestPosts: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });

    expect(latestPosts).toHaveLength(1);
    expect(latestPosts[0]?.id).toBe('1000000');
    expect(latestPosts[0]?.comments).toHaveLength(60);

    const internal = adapter as unknown as {
      likedState: Map<string, boolean>;
      bookmarkedState: Map<string, boolean>;
      expandableState: Map<string, boolean>;
      liveArticles: Map<string, HTMLElement>;
    };
    expect(internal.likedState.size).toBe(1);
    expect(internal.bookmarkedState.size).toBe(1);
    expect(internal.expandableState.size).toBe(1);
    expect(internal.liveArticles.size).toBe(1);
    expect(adapter.canExpandPost('1000000')).toBe(true);

    stop();
  });
});
