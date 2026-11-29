import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XAdapter } from '../src/adapters/x';
import type { UnifiedPost } from '../src/types';

function createTweetElement(options: {
  id: string;
  handle: string;
  name: string;
  body: string;
  quoteBody?: string;
  datetime?: string;
  likesText?: string;
  liked?: boolean;
  repliesText?: string;
  viewsText?: string;
  bookmarked?: boolean;
  imageUrl?: string;
  videoPoster?: string;
}): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');

  const userName = document.createElement('div');
  userName.setAttribute('data-testid', 'User-Name');
  userName.innerHTML = `<a href="/${options.handle.replace(/^@/, '')}"><span>${options.name}</span></a><span>${options.handle}</span>`;
  article.appendChild(userName);

  const statusLink = document.createElement('a');
  statusLink.href = `/${options.handle.replace(/^@/, '')}/status/${options.id}`;
  const time = document.createElement('time');
  time.setAttribute('datetime', options.datetime ?? '2026-11-29T08:30:00.000Z');
  time.textContent = '2h';
  statusLink.appendChild(time);
  article.appendChild(statusLink);

  const tweetText = document.createElement('div');
  tweetText.setAttribute('data-testid', 'tweetText');
  tweetText.textContent = options.body;
  article.appendChild(tweetText);

  if (options.quoteBody) {
    const quoteBox = document.createElement('div');
    quoteBox.setAttribute('role', 'link');
    const quoteStatus = document.createElement('a');
    quoteStatus.href = '/other/status/999999';
    quoteBox.appendChild(quoteStatus);
    const quoteText = document.createElement('div');
    quoteText.setAttribute('data-testid', 'tweetText');
    quoteText.textContent = options.quoteBody;
    quoteBox.appendChild(quoteText);
    article.appendChild(quoteBox);
  }

  if (options.imageUrl) {
    const photo = document.createElement('div');
    photo.setAttribute('data-testid', 'tweetPhoto');
    const img = document.createElement('img');
    img.src = options.imageUrl;
    img.alt = 'Preview photo';
    photo.appendChild(img);
    article.appendChild(photo);
  }

  if (options.videoPoster) {
    const player = document.createElement('div');
    player.setAttribute('data-testid', 'videoPlayer');
    const video = document.createElement('video');
    video.poster = options.videoPoster;
    video.muted = false;
    video.pause = vi.fn();
    player.appendChild(video);
    article.appendChild(player);
  }

  const replyBtn = document.createElement('button');
  replyBtn.setAttribute('data-testid', 'reply');
  replyBtn.textContent = options.repliesText ?? '0';
  article.appendChild(replyBtn);

  const likeBtn = document.createElement('button');
  likeBtn.setAttribute('data-testid', options.liked ? 'unlike' : 'like');
  likeBtn.textContent = options.likesText ?? '0';
  article.appendChild(likeBtn);

  const bookmarkBtn = document.createElement('button');
  bookmarkBtn.setAttribute(
    'data-testid',
    options.bookmarked ? 'removeBookmark' : 'bookmark',
  );
  article.appendChild(bookmarkBtn);

  if (options.viewsText) {
    const analytics = document.createElement('a');
    analytics.href = `/${options.handle.replace(/^@/, '')}/status/${options.id}/analytics`;
    analytics.textContent = options.viewsText;
    article.appendChild(analytics);
  }

  return article;
}

describe('XAdapter (Mode B dom-observer-overlay)', () => {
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

  it('matches x.com and twitter.com HTTPS URLs only', () => {
    const adapter = new XAdapter(document, window);
    expect(adapter.matches(new URL('https://x.com/home'))).toBe(true);
    expect(adapter.matches(new URL('https://twitter.com/explore'))).toBe(true);
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(false);
    expect(adapter.matches(new URL('http://x.com/home'))).toBe(false);
  });

  it('extracts standard tweets, quoted tweets, media, metrics, and mutes videos', () => {
    const tweet1 = createTweetElement({
      id: '1001',
      handle: '@alice_dev',
      name: 'Alice',
      body: 'Building zero-API browser themes.',
      quoteBody: 'Keep host DOM clean.',
      likesText: '1.2K',
      repliesText: '1.5万',
      viewsText: '3.4M',
      imageUrl: 'https://pbs.twimg.com/media/sample.jpg',
      videoPoster: 'https://pbs.twimg.com/ext_tw_video_thumb/vid.jpg',
    });
    const tweet2 = createTweetElement({
      id: '1002',
      handle: '@bob_ops',
      name: 'Bob',
      body: 'Plain text status update.',
      likesText: '1,234',
      repliesText: '18',
      liked: true,
      bookmarked: true,
    });
    mainEl.append(tweet1, tweet2);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(2);
    expect(latest[0]?.id).toBe('1001');
    expect(latest[0]?.author).toEqual({ name: 'Alice', handle: '@alice_dev' });
    expect(latest[0]?.body).toContain('Building zero-API browser themes.');
    expect(latest[0]?.body).toContain('> Quote: Keep host DOM clean.');
    expect(latest[0]?.metrics).toEqual({
      likes: 1200,
      replies: 15000,
      views: 3400000,
    });
    expect(latest[0]?.media).toEqual([
      {
        type: 'image',
        url: 'https://pbs.twimg.com/media/sample.jpg',
        alt: 'Preview photo',
      },
      {
        type: 'video',
        url: 'https://pbs.twimg.com/ext_tw_video_thumb/vid.jpg',
        alt: 'Video',
      },
    ]);

    const videoEl = tweet1.querySelector('video')!;
    expect(videoEl.muted).toBe(true);
    expect(videoEl.pause).toHaveBeenCalled();

    expect(latest[1]?.metrics.likes).toBe(1234);
    expect(adapter.isPostLiked('1002')).toBe(true);
    expect(adapter.isPostBookmarked('1002')).toBe(true);
    expect(document.getElementById('deskcamo-x-host-style')).not.toBeNull();

    stop();
    expect(document.getElementById('deskcamo-x-host-style')).toBeNull();
  });

  it('preserves off-screen virtualized tweets and refreshes live DOM references', () => {
    const tweet1 = createTweetElement({
      id: '2001',
      handle: '@dev1',
      name: 'Dev One',
      body: 'First virtual tweet',
      likesText: '10',
    });
    mainEl.appendChild(tweet1);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);

    // Virtualizer unmounts tweet1 and mounts tweet2
    tweet1.remove();
    const tweet2 = createTweetElement({
      id: '2002',
      handle: '@dev2',
      name: 'Dev Two',
      body: 'Second virtual tweet',
      likesText: '20',
    });
    mainEl.appendChild(tweet2);
    adapter.scanNow();

    expect(latest.map((p) => p.id)).toEqual(['2001', '2002']);

    // Virtualizer re-mounts tweet1 with updated likes
    const tweet1Updated = createTweetElement({
      id: '2001',
      handle: '@dev1',
      name: 'Dev One',
      body: 'First virtual tweet',
      likesText: '42',
    });
    mainEl.appendChild(tweet1Updated);
    adapter.scanNow();

    expect(latest.map((p) => p.id)).toEqual(['2001', '2002']);
    expect(latest[0]?.metrics.likes).toBe(42);
    expect(latest[0]?.nativeElement).toBe(tweet1Updated);

    stop();
  });

  it('extracts detail page replies into focal post comments on /status/<id>', () => {
    window.history.replaceState({}, '', '/alice/status/3001');

    const focal = createTweetElement({
      id: '3001',
      handle: '@alice',
      name: 'Alice',
      body: 'Root thread post',
      likesText: '100',
      repliesText: '2',
    });
    const reply1 = createTweetElement({
      id: '3002',
      handle: '@carol',
      name: 'Carol',
      body: 'First reply comment',
      likesText: '12',
    });
    const reply2 = createTweetElement({
      id: '3003',
      handle: '@dave',
      name: 'Dave',
      body: 'Second reply comment',
      likesText: '5',
    });
    mainEl.append(focal, reply1, reply2);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    expect(latest[0]?.id).toBe('3001');
    expect(latest[0]?.comments).toHaveLength(2);
    expect(latest[0]?.comments?.[0]).toMatchObject({
      id: '3002',
      author: 'Carol (@carol)',
      body: 'First reply comment',
      likes: 12,
    });
    expect(latest[0]?.comments?.[1]?.id).toBe('3003');

    stop();
  });

  it('discovers native tabs, forwards clicks, and rate-limits loadMore()', () => {
    const tablist = document.createElement('div');
    tablist.setAttribute('role', 'tablist');

    const forYouTab = document.createElement('button');
    forYouTab.setAttribute('role', 'tab');
    forYouTab.setAttribute('aria-selected', 'true');
    forYouTab.textContent = 'For you';
    const forYouClick = vi.fn();
    forYouTab.addEventListener('click', forYouClick);

    const followingTab = document.createElement('button');
    followingTab.setAttribute('role', 'tab');
    followingTab.setAttribute('aria-selected', 'false');
    followingTab.textContent = 'Following';
    const followingClick = vi.fn();
    followingTab.addEventListener('click', followingClick);

    const listTab = document.createElement('button');
    listTab.setAttribute('role', 'tab');
    listTab.setAttribute('aria-selected', 'false');
    listTab.textContent = 'AI Agents';
    tablist.append(forYouTab, followingTab, listTab);
    mainEl.appendChild(tablist);

    const tweet = createTweetElement({
      id: '4001',
      handle: '@eve',
      name: 'Eve',
      body: 'Click forwarding test',
    });
    const likeClick = vi.fn();
    const bookmarkClick = vi.fn();
    const openClick = vi.fn((e: Event) => e.preventDefault());
    tweet.querySelector('[data-testid="like"]')!.addEventListener('click', likeClick);
    tweet
      .querySelector('[data-testid="bookmark"]')!
      .addEventListener('click', bookmarkClick);
    tweet.querySelector('a[href*="/status/4001"]')!.addEventListener('click', openClick);
    mainEl.appendChild(tweet);

    const scrollToSpy = vi.fn();
    const scrollBySpy = vi.fn();
    vi.stubGlobal('scrollTo', scrollToSpy);
    vi.stubGlobal('scrollBy', scrollBySpy);

    const adapter = new XAdapter(document, window);
    const stop = adapter.start(() => {});

    const tabs = adapter.getTabs();
    expect(tabs.map((t) => t.key)).toEqual([
      'for-you',
      'following',
      'list-ai-agents',
    ]);
    expect(adapter.getActiveTabKey()).toBe('for-you');

    adapter.switchTab('following');
    expect(followingClick).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('following');
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 });

    // Switch back so cached tweet is active and test action forwarding
    adapter.switchTab('for-you');
    expect(forYouClick).toHaveBeenCalledTimes(1);

    adapter.triggerAction('4001', 'like');
    adapter.triggerAction('4001', 'bookmark');
    adapter.triggerAction('4001', 'open');
    expect(likeClick).toHaveBeenCalledTimes(1);
    expect(bookmarkClick).toHaveBeenCalledTimes(1);
    expect(openClick).toHaveBeenCalledTimes(1);

    adapter.loadMore();
    adapter.loadMore(); // within 450ms cooldown -> ignored
    expect(scrollBySpy).toHaveBeenCalledTimes(1);

    stop();
  });

  it('matches exact canonical tweet IDs and never collides on prefixes or quoted tweets', () => {
    const tweet100 = createTweetElement({
      id: '100',
      handle: '@user100',
      name: 'User 100',
      body: 'Original tweet 100',
    });
    const tweet1000 = createTweetElement({
      id: '1000',
      handle: '@user1000',
      name: 'User 1000',
      body: 'Different tweet 1000',
    });
    const tweet2000 = createTweetElement({
      id: '2000',
      handle: '@user2000',
      name: 'User 2000',
      body: 'Quoting 100 here',
    });
    const quoteBox = document.createElement('div');
    quoteBox.setAttribute('role', 'link');
    const quotedStatusLink = document.createElement('a');
    quotedStatusLink.href = '/user100/status/100';
    quoteBox.appendChild(quotedStatusLink);
    tweet2000.appendChild(quoteBox);

    const like100 = vi.fn();
    const like1000 = vi.fn();
    const like2000 = vi.fn();
    tweet100.querySelector('[data-testid="like"]')!.addEventListener('click', like100);
    tweet1000.querySelector('[data-testid="like"]')!.addEventListener('click', like1000);
    tweet2000.querySelector('[data-testid="like"]')!.addEventListener('click', like2000);

    mainEl.append(tweet100, tweet1000, tweet2000);

    const adapter = new XAdapter(document, window);
    const stop = adapter.start(() => {});

    // Detach tweet 100 from DOM -> triggerAction('100') must NOT match 1000 or quoted 2000
    tweet100.remove();
    adapter.triggerAction('100', 'like');
    expect(like100).not.toHaveBeenCalled();
    expect(like1000).not.toHaveBeenCalled();
    expect(like2000).not.toHaveBeenCalled();

    // Re-attach tweet 100 alongside 1000 -> clicks ONLY 100
    mainEl.prepend(tweet100);
    adapter.triggerAction('100', 'like');
    expect(like100).toHaveBeenCalledTimes(1);
    expect(like1000).not.toHaveBeenCalled();
    expect(like2000).not.toHaveBeenCalled();

    stop();
  });

  it('discovers Lists links outside [role="tablist"] and tracks active list URL', () => {
    const tablist = document.createElement('div');
    tablist.setAttribute('role', 'tablist');
    const forYouTab = document.createElement('button');
    forYouTab.setAttribute('role', 'tab');
    forYouTab.setAttribute('aria-selected', 'true');
    forYouTab.textContent = 'For you';
    tablist.appendChild(forYouTab);

    const nav = document.createElement('nav');
    const listsBarLink = document.createElement('a');
    listsBarLink.setAttribute('data-testid', 'AppTabBar_Lists_Link');
    listsBarLink.href = '/alice/lists';
    listsBarLink.textContent = 'Lists';

    const specificListLink = document.createElement('a');
    specificListLink.href = '/i/lists/12345';
    specificListLink.textContent = 'Frontend Feed';

    nav.append(listsBarLink, specificListLink);
    mainEl.append(tablist, nav);

    const adapter = new XAdapter(document, window);
    const tabs = adapter.getTabs();
    expect(tabs.map((t) => ({ key: t.key, label: t.label, kind: t.kind }))).toEqual([
      { key: 'for-you', label: 'For you', kind: 'feed' },
      { key: 'lists', label: 'Lists', kind: 'list' },
      { key: 'list-12345', label: 'Frontend Feed', kind: 'list' },
    ]);

    forYouTab.setAttribute('aria-selected', 'false');
    window.history.replaceState({}, '', '/i/lists/12345');
    adapter.getTabs();
    expect(adapter.getActiveTabKey()).toBe('list-12345');
  });

  it('prevents cross-tab feed mixing when scanNow runs before DOM updates on switchTab', () => {
    const tablist = document.createElement('div');
    tablist.setAttribute('role', 'tablist');

    const forYouTab = document.createElement('button');
    forYouTab.setAttribute('role', 'tab');
    forYouTab.setAttribute('aria-selected', 'true');
    forYouTab.textContent = 'For you';

    const followingTab = document.createElement('button');
    followingTab.setAttribute('role', 'tab');
    followingTab.setAttribute('aria-selected', 'false');
    followingTab.textContent = 'Following';

    tablist.append(forYouTab, followingTab);
    mainEl.appendChild(tablist);

    const tweet101 = createTweetElement({
      id: '101',
      handle: '@a',
      name: 'A',
      body: 'For you tweet 101',
    });
    const tweet102 = createTweetElement({
      id: '102',
      handle: '@b',
      name: 'B',
      body: 'For you tweet 102',
    });
    mainEl.append(tweet101, tweet102);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.map((p) => p.id)).toEqual(['101', '102']);

    // Switch tab while old DOM (101, 102) is still present and aria-selected hasn't flipped yet
    adapter.switchTab('following');
    adapter.scanNow();
    expect(adapter.getActiveTabKey()).toBe('following');
    expect(latest).toEqual([]);

    // Once DOM updates to Following timeline (tweet 201), it is ingested cleanly
    forYouTab.setAttribute('aria-selected', 'false');
    followingTab.setAttribute('aria-selected', 'true');
    tweet101.remove();
    tweet102.remove();
    const tweet201 = createTweetElement({
      id: '201',
      handle: '@c',
      name: 'C',
      body: 'Following tweet 201',
    });
    mainEl.appendChild(tweet201);

    adapter.scanNow();
    expect(latest.map((p) => p.id)).toEqual(['201']);

    stop();
  });
});
