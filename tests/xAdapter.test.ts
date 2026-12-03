import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoMuteGuard } from '../src/adapters/utils';
import { parseXDetailRouteId, XAdapter } from '../src/adapters/x';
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
    expect(latest[0]?.nativeElement).toBeUndefined();
    expect(latest[0]?.canNativeAction).toBe(false);

    // Virtualizer re-mounts tweet1 with updated likes
    const tweet1Updated = createTweetElement({
      id: '2001',
      handle: '@dev1',
      name: 'Dev One',
      body: 'First virtual tweet',
      likesText: '42',
    });
    const updatedLikeClick = vi.fn();
    tweet1Updated
      .querySelector('[data-testid="like"]')!
      .addEventListener('click', updatedLikeClick);
    mainEl.appendChild(tweet1Updated);
    adapter.scanNow();

    expect(latest.map((p) => p.id)).toEqual(['2001', '2002']);
    expect(latest[0]?.metrics.likes).toBe(42);
    expect(latest[0]?.nativeElement).toBeUndefined();
    expect(latest[0]?.canNativeAction).toBe(true);

    adapter.triggerAction('2001', 'like');
    expect(updatedLikeClick).toHaveBeenCalledTimes(1);

    const querySpy = vi.spyOn(document, 'querySelectorAll');
    expect(adapter.canExpandPost('2001')).toBe(false);
    expect(querySpy).not.toHaveBeenCalled();

    stop();
  });

  it('loads replies with one native click, ignores the old timeline during navigation and restores the feed', () => {
    window.history.replaceState({}, '', '/home');
    const tweet = (id: string) => createTweetElement({ id, name: 'A', handle: '@a', body: 'Post ' + id, repliesText: '2' });
    const focal = tweet('11');
    const feedOnly = tweet('12');
    mainEl.append(focal, feedOnly);
    const open = vi.fn((e: Event) => {
      e.preventDefault();
      window.history.pushState({}, '', '/a/status/11');
    });
    focal.querySelector('time')!.parentElement!.addEventListener('click', open);
    const adapter = new XAdapter();
    let posts: UnifiedPost[] = [];
    const stop = adapter.start(next => { posts = next; });
    const current = () => posts.find(p => p.id === '11');
    try {
      adapter.loadComments('11');
      adapter.loadComments('11');
      adapter.scanNow();
      expect(open).toHaveBeenCalledTimes(1);
      expect(current()?.commentStatus).toBe('loading');
      expect(current()?.comments).toBeUndefined();
      const reply = tweet('13');
      const suggestions = document.createElement('h2');
      suggestions.textContent = 'Discover more';
      mainEl.replaceChildren(tweet('11'), reply, suggestions, tweet('90'));
      adapter.scanNow();
      expect(current()?.commentStatus).toBe('ready');
      expect(current()?.comments?.map(c => c.id)).toEqual(['13']);
      mainEl.replaceChildren(reply, tweet('14'));
      adapter.scanNow();
      expect(current()?.comments?.map(c => c.id)).toEqual(['13', '14']);
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {
        window.history.replaceState({}, '', '/home');
      });
      adapter.returnFromComments();
      adapter.scanNow();
      expect(back).toHaveBeenCalledOnce();
      expect(current()?.commentStatus).toBeUndefined();
      expect(posts.map(p => p.id)).toEqual(['11', '12']);
    } finally { stop(); }
  });

  it('lets a stalled request retry and distinguishes a rendered empty thread', () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/home');
    const focal = createTweetElement({ id: '91', name: 'A', handle: '@a', body: 'Post', repliesText: '0' });
    mainEl.append(focal);
    const link = focal.querySelector('time')!.parentElement!;
    const click = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener('click', click);
    const adapter = new XAdapter();
    let latest: UnifiedPost[] = [];
    const stop = adapter.start(posts => { latest = posts; });
    try {
      adapter.loadComments('91');
      vi.advanceTimersByTime(7000);
      expect(latest[0]?.commentStatus).toBe('unavailable');
      adapter.loadComments('91');
      expect(click).toHaveBeenCalledTimes(2);
      window.history.pushState({}, '', '/a/status/91');
      adapter.scanNow();
      expect(latest[0]?.commentStatus).toBe('empty');
    } finally {
      stop();
      vi.useRealTimers();
    }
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
      'history',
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
      { key: 'history', label: '收藏夹', kind: 'list' },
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

  it('clicks outer Show more button and ignores quoted tweet Show more links', () => {
    const outerTweet = createTweetElement({
      id: '5001',
      handle: '@longwriter',
      name: 'Long Writer',
      body: 'Truncated outer tweet...',
      quoteBody: 'Truncated quoted tweet...',
    });
    const outerShowMore = document.createElement('button');
    outerShowMore.setAttribute('data-testid', 'tweet-text-show-more-link');
    outerShowMore.textContent = 'Show more';
    const outerShowMoreClick = vi.fn();
    outerShowMore.addEventListener('click', outerShowMoreClick);
    outerTweet.appendChild(outerShowMore);

    const quoteBox = outerTweet.querySelector('[role="link"]')!;
    const quoteShowMore = document.createElement('button');
    quoteShowMore.setAttribute('data-testid', 'tweet-text-show-more-link');
    quoteShowMore.textContent = 'Show more';
    const quoteShowMoreClick = vi.fn();
    quoteShowMore.addEventListener('click', quoteShowMoreClick);
    quoteBox.appendChild(quoteShowMore);

    const quoteOnlyTweet = createTweetElement({
      id: '5002',
      handle: '@quoter',
      name: 'Quoter',
      body: 'Short outer tweet',
      quoteBody: 'Long quoted tweet...',
    });
    const nestedOnlyShowMore = document.createElement('button');
    nestedOnlyShowMore.setAttribute(
      'data-testid',
      'tweet-text-show-more-link',
    );
    nestedOnlyShowMore.textContent = 'Show more';
    const nestedOnlyClick = vi.fn();
    nestedOnlyShowMore.addEventListener('click', nestedOnlyClick);
    quoteOnlyTweet.querySelector('[role="link"]')!.appendChild(nestedOnlyShowMore);

    mainEl.append(outerTweet, quoteOnlyTweet);

    const adapter = new XAdapter(document, window);
    const stop = adapter.start(() => {});

    expect(adapter.canExpandPost('5001')).toBe(true);
    expect(adapter.canExpandPost('5002')).toBe(false);
    expect(adapter.canExpandPost('9999')).toBe(false);

    expect(adapter.expandPost('5002')).toBe(false);
    expect(nestedOnlyClick).not.toHaveBeenCalled();

    expect(adapter.expandPost('5001')).toBe(true);
    expect(outerShowMoreClick).toHaveBeenCalledTimes(1);
    expect(quoteShowMoreClick).not.toHaveBeenCalled();

    stop();
  });

  it('exposes history (收藏夹) tab and supports round-trip navigation with /i/history', () => {
    window.history.replaceState({}, '', '/home');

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

    const nav = document.createElement('nav');
    const homeLink = document.createElement('a');
    homeLink.setAttribute('data-testid', 'AppTabBar_Home_Link');
    homeLink.href = '/home';
    const homeLinkClick = vi.fn((e: Event) => e.preventDefault());
    homeLink.addEventListener('click', homeLinkClick);

    const historyLink = document.createElement('a');
    historyLink.href = '/i/history';
    historyLink.textContent = 'History';
    const historyLinkClick = vi.fn((e: Event) => e.preventDefault());
    historyLink.addEventListener('click', historyLinkClick);
    nav.append(homeLink, historyLink);
    mainEl.append(tablist, nav);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(adapter.getTabs().map((t) => ({ key: t.key, label: t.label }))).toEqual([
      { key: 'for-you', label: 'For you' },
      { key: 'following', label: 'Following' },
      { key: 'history', label: '收藏夹' },
    ]);

    adapter.switchTab('history');
    expect(historyLinkClick).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('history');

    // Simulate /i/history page with unrelated sub-tabs and a bookmarked/history tweet
    tablist.innerHTML = '';
    const unrelatedTab = document.createElement('button');
    unrelatedTab.setAttribute('role', 'tab');
    unrelatedTab.setAttribute('aria-selected', 'true');
    unrelatedTab.textContent = 'Recent';
    tablist.appendChild(unrelatedTab);

    window.history.replaceState({}, '', '/i/history');
    const historyTweet = createTweetElement({
      id: '7001',
      handle: '@saved_dev',
      name: 'Saved Dev',
      body: 'Tweet captured on history tab',
    });
    mainEl.appendChild(historyTweet);
    adapter.scanNow();

    expect(adapter.getTabs().map((t) => ({ key: t.key, label: t.label }))).toEqual([
      { key: 'for-you', label: 'For you' },
      { key: 'following', label: 'Following' },
      { key: 'history', label: '收藏夹' },
    ]);
    expect(adapter.getActiveTabKey()).toBe('history');
    expect(latest.map((p) => p.id)).toEqual(['7001']);

    // Round-trip back to Following clicks AppTabBar_Home_Link, then auto-selects Following on /home
    const followingClick = vi.fn();
    adapter.switchTab('following');
    expect(homeLinkClick).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('following');

    // Simulate landing on /home where For you is initially active with a For you tweet
    window.history.replaceState({}, '', '/home');
    historyTweet.remove();
    tablist.innerHTML = '';
    const nextForYou = document.createElement('button');
    nextForYou.setAttribute('role', 'tab');
    nextForYou.setAttribute('aria-selected', 'true');
    nextForYou.textContent = 'For you';
    const nextFollowing = document.createElement('button');
    nextFollowing.setAttribute('role', 'tab');
    nextFollowing.setAttribute('aria-selected', 'false');
    nextFollowing.textContent = 'Following';
    nextFollowing.addEventListener('click', followingClick);
    tablist.append(nextForYou, nextFollowing);
    const homeForYouTweet = createTweetElement({
      id: '7002',
      handle: '@foryou_dev',
      name: 'ForYou Dev',
      body: 'Should not leak into Following',
    });
    mainEl.appendChild(homeForYouTweet);
    adapter.scanNow();

    expect(followingClick).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('following');
    expect(latest).toEqual([]);

    // Verify location.assign fallback when no live a[href="/i/history"] link exists
    const assignSpy = vi.fn();
    const fakeWin = {
      location: { pathname: '/home', assign: assignSpy },
      scrollTo: vi.fn(),
      scrollBy: vi.fn(),
      innerHeight: 900,
    } as unknown as Window;
    historyLink.remove();
    const fallbackAdapter = new XAdapter(document, fakeWin);
    fallbackAdapter.switchTab('history');
    expect(assignSpy).toHaveBeenCalledWith('https://x.com/i/history');

    // Clicking history when already on /i/history should not reload the page
    assignSpy.mockClear();
    (fakeWin.location as { pathname: string }).pathname = '/i/history';
    fallbackAdapter.switchTab('history');
    expect(assignSpy).not.toHaveBeenCalled();

    stop();
  });

  it('skips emitPosts on unchanged scanNow, reuses post references, and reads canExpandPost without DOM queries', () => {
    const tweet = createTweetElement({
      id: '8001',
      handle: '@steady',
      name: 'Steady',
      body: 'Unchanged tweet content',
      likesText: '15',
    });
    const showMore = document.createElement('button');
    showMore.setAttribute('data-testid', 'tweet-text-show-more-link');
    tweet.appendChild(showMore);
    mainEl.appendChild(tweet);

    const adapter = new XAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const firstSnapshot = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(firstSnapshot[0]).toMatchObject({
      id: '8001',
      canExpand: true,
      canNativeAction: true,
    });

    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(1);

    const querySpy = vi.spyOn(document, 'querySelectorAll');
    expect(adapter.canExpandPost('8001')).toBe(true);
    expect(querySpy).not.toHaveBeenCalled();
    querySpy.mockRestore();

    // Update likes -> triggers new emit, while untouched tweet2 reuses reference
    const tweet2 = createTweetElement({
      id: '8002',
      handle: '@other',
      name: 'Other',
      body: 'Second tweet',
      likesText: '5',
    });
    mainEl.appendChild(tweet2);
    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const secondSnapshot = onUpdate.mock.calls[1]?.[0] as UnifiedPost[];
    expect(secondSnapshot[0]).toBe(firstSnapshot[0]);

    stop();
  });

  it('caps per-tab cache at 500 posts keeping head 32 + newest and caps detail replies at 60', () => {
    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    // Ingest 540 posts in batches of 180
    for (let batch = 0; batch < 3; batch += 1) {
      mainEl.innerHTML = '';
      for (let i = 0; i < 180; i += 1) {
        const idNum = batch * 180 + i + 1;
        mainEl.appendChild(
          createTweetElement({
            id: String(idNum),
            handle: `@u${idNum}`,
            name: `User ${idNum}`,
            body: `Post ${idNum}`,
            liked: true,
          }),
        );
      }
      adapter.scanNow();
    }

    expect(latest).toHaveLength(500);
    // Head 32 preserved
    expect(latest[0]?.id).toBe('1');
    expect(latest[31]?.id).toBe('32');
    // Middle oldest (33..72) evicted, newest kept
    expect(latest[32]?.id).toBe('73');
    expect(latest[499]?.id).toBe('540');
    expect(adapter.isPostLiked('33')).toBe(false);
    expect(adapter.isPostLiked('540')).toBe(true);

    // Detail page reply cap at 60
    window.history.replaceState({}, '', '/alice/status/9000');
    mainEl.innerHTML = '';
    mainEl.appendChild(
      createTweetElement({
        id: '9000',
        handle: '@alice',
        name: 'Alice',
        body: 'Focal post',
      }),
    );
    for (let r = 1; r <= 75; r += 1) {
      mainEl.appendChild(
        createTweetElement({
          id: `9${String(r).padStart(3, '0')}`,
          handle: `@reply${r}`,
          name: `Reply ${r}`,
          body: `Reply body ${r}`,
        }),
      );
    }
    adapter.scanNow();
    const focal = latest.find((p) => p.id === '9000');
    expect(focal?.comments).toHaveLength(60);
    expect(focal?.comments?.[0]?.id).toBe('9016');
    expect(focal?.comments?.[59]?.id).toBe('9075');

    stop();
  });

  it('pauses and resumes MutationObserver scans via setPaused and prunes disconnected videos', async () => {
    const adapter = new XAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    adapter.setPaused(true);
    mainEl.appendChild(
      createTweetElement({
        id: '9501',
        handle: '@paused',
        name: 'Paused',
        body: 'Should wait until unpaused',
      }),
    );
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(1);

    adapter.setPaused(false);
    await new Promise((resolve) => setTimeout(resolve, 280));
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const resumedPosts = onUpdate.mock.calls[1]?.[0] as UnifiedPost[];
    expect(resumedPosts.map((p) => p.id)).toEqual(['9501']);

    // VideoMuteGuard prunes disconnected video elements
    const guard = new VideoMuteGuard();
    const v1 = document.createElement('video');
    v1.pause = vi.fn();
    const v2 = document.createElement('video');
    v2.pause = vi.fn();
    mainEl.append(v1, v2);
    guard.muteAndPause(document);
    expect(guard.getTrackedCount()).toBe(2);

    v1.remove();
    guard.muteAndPause(document);
    expect(guard.getTrackedCount()).toBe(1);

    stop();
  });

  it('extracts X Article timeline preview card title, excerpt, and cover image without tweetText', () => {
    const article = document.createElement('article');
    article.setAttribute('data-testid', 'tweet');
    article.innerHTML = `
      <div data-testid="User-Name">
        <span>数字生命卡兹克</span>
        <span>@Khazix0918</span>
      </div>
      <a href="/Khazix0918/status/2127239354338971897">
        <time datetime="2026-11-30T03:00:00.000Z">2h</time>
      </a>
      <div role="link">
        <div>
          <div data-testid="article-cover-image">
            <img src="https://pbs.twimg.com/media/article-cover-1.jpg" alt="Cover" />
          </div>
          <div><span>𝕏 Article</span></div>
        </div>
        <div>
          <div dir="auto"><span>我去了中国AI公司最密集的街头，看到了一个被折叠的真实世界 | ChatGPT四周年特辑。</span></div>
          <div dir="auto"><span>今天，已经是ChatGPT诞生的四周年了。4年前的今天，2022年11月30日，ChatGPT正式上线，从此，人类开始迈向了大AI时代。</span></div>
        </div>
      </div>
      <div role="group">
        <button data-testid="reply"><span>18</span></button>
        <button data-testid="like"><span>320</span></button>
      </div>
    `;
    mainEl.appendChild(article);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    expect(latest[0]?.id).toBe('2127239354338971897');
    expect(latest[0]?.author).toEqual({
      name: '数字生命卡兹克',
      handle: '@Khazix0918',
    });
    expect(latest[0]?.title).toBe(
      '我去了中国AI公司最密集的街头，看到了一个被折叠的真实世界 | ChatGPT四周年特辑。',
    );
    expect(latest[0]?.body).toContain('今天，已经是ChatGPT诞生的四周年了。');
    expect(latest[0]?.media).toEqual([
      {
        type: 'image',
        url: 'https://pbs.twimg.com/media/article-cover-1.jpg',
        alt: 'Cover',
      },
    ]);

    stop();
  });

  it('extracts full X Article detail page title, multi-paragraph body, inline images, and excludes embedded tweets and composer text', () => {
    window.history.replaceState(
      {},
      '',
      '/Khazix0918/status/2127239354338971897',
    );
    const focalArticle = document.createElement('article');
    focalArticle.setAttribute('data-testid', 'tweet');
    focalArticle.innerHTML = `
      <div data-testid="User-Name">
        <span>数字生命卡兹克</span>
        <span>@Khazix0918</span>
      </div>
      <a href="/Khazix0918/status/2127239354338971897">
        <time datetime="2026-11-30T03:00:00.000Z">Nov 30, 2026</time>
      </a>
      <div data-testid="twitterArticleReadView">
        <div data-testid="article-cover-image">
          <img src="https://pbs.twimg.com/media/detail-cover.jpg" alt="Cover" />
        </div>
        <div data-testid="twitter-article-title">
          <span>我去了中国AI公司最密集的街头，看到了一个被折叠的真实世界</span>
        </div>
        <div data-testid="twitterArticleRichTextView">
          <div data-block="true"><span>第一段正文：中关村与模速空间的深夜灯光。</span></div>
          <div data-block="true"><h2>二、被折叠的另一面</h2></div>
          <ul>
            <li><div data-block="true"><span>算力与租金双重挤压</span></div></li>
          </ul>
          <div data-testid="tweetPhoto">
            <img src="https://pbs.twimg.com/media/detail-inline-1.jpg" alt="Street" />
          </div>
          <div data-testid="simpleTweet">
            <div data-testid="tweetText">Embedded tweet inside article</div>
          </div>
          <div data-testid="markdown-code-block"><pre>const year = 2026;</pre></div>
        </div>
      </div>
      <a href="/Khazix0918/status/2127239354338971897/analytics"><span>12.4K Views</span></a>
      <div role="group">
        <button data-testid="like"><span>512</span></button>
      </div>
    `;
    // Reply composer on the same detail page must never pollute article body
    const composer = document.createElement('div');
    composer.setAttribute('role', 'textbox');
    composer.setAttribute('contenteditable', 'true');
    composer.innerHTML =
      '<div data-contents="true"><div data-block="true"><span>Draft reply text should be ignored</span></div></div>';

    const reply = createTweetElement({
      id: '2127239354338999999',
      handle: '@reader1',
      name: 'Reader One',
      body: '写得太真实了',
    });
    mainEl.append(focalArticle, composer, reply);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    const post = latest[0]!;
    expect(post.title).toBe(
      '我去了中国AI公司最密集的街头，看到了一个被折叠的真实世界',
    );
    expect(post.body).toContain('第一段正文：中关村与模速空间的深夜灯光。');
    expect(post.body).toContain('二、被折叠的另一面');
    expect(post.body).toContain('- 算力与租金双重挤压');
    expect(post.body).toContain('const year = 2026;');
    expect(post.body).not.toContain('Draft reply text');
    expect(post.body).not.toContain('12.4K Views');
    expect(post.media?.map((m) => m.url)).toEqual([
      'https://pbs.twimg.com/media/detail-cover.jpg',
      'https://pbs.twimg.com/media/detail-inline-1.jpg',
    ]);
    expect(post.comments).toHaveLength(1);
    expect(post.comments?.[0]?.body).toBe('写得太真实了');

    stop();
  });

  it('enriches focal status when article body sits outside <article> and supports standalone /article/<id> semantic chunks', () => {
    // Case 1: Focal tweet article has only images while reader body sits as sibling under <main>
    window.history.replaceState({}, '', '/Khazix0918/status/3001001');
    const bareFocal = document.createElement('article');
    bareFocal.setAttribute('data-testid', 'tweet');
    bareFocal.innerHTML = `
      <div data-testid="User-Name">
        <span>数字生命卡兹克</span>
        <span>@Khazix0918</span>
      </div>
      <a href="/Khazix0918/status/3001001"><time datetime="2026-11-30T04:00:00.000Z">1h</time></a>
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/focal-1.jpg" /></div>
    `;
    const siblingReader = document.createElement('section');
    siblingReader.setAttribute('data-testid', 'twitterArticleReadView');
    siblingReader.innerHTML = `
      <h1 data-article-part="title">Sibling Reader Title</h1>
      <div data-article-body-html="0"><p>Chunk one paragraph.</p></div>
      <div data-article-body-html="1"><p>Chunk two paragraph.</p><img src="https://pbs.twimg.com/media/chunk-img.jpg" /></div>
    `;
    mainEl.append(bareFocal, siblingReader);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    expect(latest[0]?.title).toBe('Sibling Reader Title');
    expect(latest[0]?.body).toBe('Chunk one paragraph.\n\nChunk two paragraph.');
    expect(latest[0]?.media?.map((m) => m.url)).toEqual([
      'https://pbs.twimg.com/media/focal-1.jpg',
      'https://pbs.twimg.com/media/chunk-img.jpg',
    ]);
    stop();

    // Case 2: Standalone /<user>/article/<id> page with no focal <article data-testid="tweet">
    mainEl.innerHTML = '';
    window.history.replaceState({}, '', '/Yapie0/article/3002002');
    const standalone = document.createElement('div');
    standalone.innerHTML = `
      <div data-testid="User-Name">
        <span>Yapie程序员哥</span>
        <span>@Yapie0</span>
      </div>
      <time datetime="2026-11-30T05:00:00.000Z">30m</time>
      <div data-article-part="title">独立文章页标题</div>
      <div data-article-part="body">
        <p>独立文章页第一段内容。</p>
        <p>独立文章页第二段内容。</p>
        <img src="https://pbs.twimg.com/media/standalone-1.jpg" />
      </div>
    `;
    const standaloneReply = createTweetElement({
      id: '3002099',
      handle: '@commenter',
      name: 'Commenter',
      body: 'Standalone reply comment',
    });
    mainEl.append(standalone, standaloneReply);

    const adapter2 = new XAdapter(document, window);
    let latest2: UnifiedPost[] = [];
    const stop2 = adapter2.start((posts) => {
      latest2 = posts;
    });

    expect(latest2).toHaveLength(1);
    expect(latest2[0]?.id).toBe('3002002');
    expect(latest2[0]?.author).toEqual({
      name: 'Yapie程序员哥',
      handle: '@Yapie0',
    });
    expect(latest2[0]?.title).toBe('独立文章页标题');
    expect(latest2[0]?.body).toBe('独立文章页第一段内容。\n\n独立文章页第二段内容。');
    expect(latest2[0]?.comments).toHaveLength(1);
    expect(latest2[0]?.comments?.[0]?.body).toBe('Standalone reply comment');
    stop2();
  });

  it('falls back cleanly for link cards without tweetText, quoted X Articles, and unlabeled cards', () => {
    // 1. Link card without tweetText (card.wrapper)
    const linkCardTweet = document.createElement('article');
    linkCardTweet.setAttribute('data-testid', 'tweet');
    linkCardTweet.innerHTML = `
      <div data-testid="User-Name"><span>Yapie程序员哥</span><span>@Yapie0</span></div>
      <a href="/Yapie0/status/4001"><time datetime="2026-11-30T06:00:00.000Z">10m</time></a>
      <div data-testid="card.wrapper">
        <div data-testid="card.layoutSmall.media">
          <img src="https://pbs.twimg.com/card_img/thumb-4001.jpg" alt="Thumb" />
        </div>
        <div data-testid="card.layoutSmall.detail">
          <div dir="auto">github.com</div>
          <div dir="auto">Open Source Virtualizer Benchmark</div>
          <div dir="auto">Comparing DOM node reuse strategies at 60fps</div>
        </div>
      </div>
    `;

    // 2. Tweet quoting an X Article card
    const quotedArticleTweet = document.createElement('article');
    quotedArticleTweet.setAttribute('data-testid', 'tweet');
    quotedArticleTweet.innerHTML = `
      <div data-testid="User-Name"><span>Reviewer</span><span>@rev</span></div>
      <a href="/rev/status/4002"><time datetime="2026-11-30T06:05:00.000Z">5m</time></a>
      <div data-testid="tweetText">强烈推荐这篇长文</div>
      <div role="link">
        <div data-testid="User-Name"><span>Author</span><span>@auth</span></div>
        <div data-testid="articleCard">
          <div dir="auto">Quoted Longform Title</div>
          <div dir="auto">Quoted longform excerpt line</div>
        </div>
      </div>
    `;

    // 3. Unlabeled card fallback (no tweetText, no known card testid)
    const unlabeledCardTweet = document.createElement('article');
    unlabeledCardTweet.setAttribute('data-testid', 'tweet');
    unlabeledCardTweet.innerHTML = `
      <div data-testid="User-Name"><span>Mystery</span><span>@myst</span></div>
      <a href="/myst/status/4003"><time datetime="2026-11-30T06:10:00.000Z">1m</time></a>
      <div>
        <div dir="auto">Future X Card Headline</div>
        <div dir="auto">Summary text inside an unknown wrapper</div>
      </div>
      <div role="group"><button data-testid="like"><span>42</span></button></div>
    `;

    mainEl.append(linkCardTweet, quotedArticleTweet, unlabeledCardTweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(3);

    expect(latest[0]?.title).toBe('Open Source Virtualizer Benchmark');
    expect(latest[0]?.body).toContain('Comparing DOM node reuse strategies at 60fps');
    expect(latest[0]?.body).toContain('(github.com)');
    expect(latest[0]?.media?.[0]?.url).toBe('https://pbs.twimg.com/card_img/thumb-4001.jpg');

    expect(latest[1]?.title).toBe('强烈推荐这篇长文');
    expect(latest[1]?.body).toContain('> Quote: Quoted Longform Title');
    expect(latest[1]?.body).toContain('> Quote: Quoted longform excerpt line');

    expect(latest[2]?.title).toBe('Future X Card Headline');
    expect(latest[2]?.body).toBe('Summary text inside an unknown wrapper');

    stop();
  });

  it('never flashes concatenated rolling like counts (81 -> 8281 -> 82) during X counter transitions', () => {
    const tweet = createTweetElement({
      id: '6001',
      handle: '@coder',
      name: 'Coder',
      body: 'Rolling counter animation test',
      likesText: '81',
    });
    const likeBtn = tweet.querySelector<HTMLButtonElement>('[data-testid="like"]')!;
    likeBtn.setAttribute('aria-label', '81 Likes. Like');
    likeBtn.innerHTML =
      '<span data-testid="app-text-transition-container"><span><span>81</span></span></span>';

    // Simulate X's real rolling transition where "82" and "81" coexist in the DOM
    likeBtn.addEventListener('click', () => {
      likeBtn.setAttribute('data-testid', 'unlike');
      likeBtn.setAttribute('aria-label', '82 Likes. Liked');
      likeBtn.innerHTML = `
        <span data-testid="app-text-transition-container">
          <span style="transform: translateY(0px)"><span>82</span></span>
          <span style="transform: translateY(100%)"><span>81</span></span>
        </span>
      `;
    });

    // Also verify a rolling container without aria-label does not concatenate "8281"
    const noAriaTweet = createTweetElement({
      id: '6002',
      handle: '@noaria',
      name: 'NoAria',
      body: 'No aria-label transition test',
      likesText: '81',
    });
    const noAriaLikeBtn = noAriaTweet.querySelector<HTMLButtonElement>(
      '[data-testid="like"]',
    )!;
    noAriaLikeBtn.innerHTML = `
      <span data-testid="app-text-transition-container">
        <span style="transform: translateY(100%)"><span>81</span></span>
        <span style="transform: translateY(0px)"><span>82</span></span>
      </span>
    `;

    // Verify localized labels starting with M/B/K words (e.g. "82 Me gusta") are not scaled
    const localizedTweet = createTweetElement({
      id: '6003',
      handle: '@esuser',
      name: 'ES User',
      body: 'Localized aria-label count',
      likesText: '82',
    });
    const localizedLikeBtn = localizedTweet.querySelector<HTMLButtonElement>(
      '[data-testid="like"]',
    )!;
    localizedLikeBtn.setAttribute('aria-label', '82 Me gusta. Me gusta');

    // Verify 1 -> 0 unlike animation with digit-free aria-label resolves to 0
    const unlikeZeroTweet = createTweetElement({
      id: '6004',
      handle: '@zero',
      name: 'Zero',
      body: 'Unlike to zero transition',
      likesText: '1',
      liked: true,
    });
    const zeroBtn = unlikeZeroTweet.querySelector<HTMLButtonElement>(
      '[data-testid="unlike"]',
    )!;
    zeroBtn.setAttribute('aria-label', 'Like');
    zeroBtn.innerHTML =
      '<span data-testid="app-text-transition-container"><span style="transform: translateY(100%)"><span>1</span></span></span>';

    mainEl.append(tweet, noAriaTweet, localizedTweet, unlikeZeroTweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.find((p) => p.id === '6001')?.metrics.likes).toBe(81);
    expect(latest.find((p) => p.id === '6002')?.metrics.likes).toBe(82);
    expect(latest.find((p) => p.id === '6003')?.metrics.likes).toBe(82);
    expect(latest.find((p) => p.id === '6004')?.metrics.likes).toBe(0);

    // Click like -> must jump cleanly 81 -> 82 with zero "8281" flash
    adapter.triggerAction('6001', 'like');
    expect(latest.find((p) => p.id === '6001')?.liked).toBe(true);
    expect(latest.find((p) => p.id === '6001')?.metrics.likes).toBe(82);

    adapter.scanNow();
    expect(latest.find((p) => p.id === '6001')?.metrics.likes).toBe(82);

    stop();
  });

  it('never leaks blob: URLs for posterless MSE videos', () => {
    const tweet = createTweetElement({
      id: '9601',
      handle: '@stream_user',
      name: 'Stream User',
      body: 'MSE stream video without poster',
    });
    const comp = document.createElement('div');
    comp.setAttribute('data-testid', 'videoComponent');
    const player = document.createElement('div');
    player.setAttribute('data-testid', 'videoPlayer');
    const video = document.createElement('video');
    video.setAttribute('src', 'blob:https://x.com/9b7f4a22-1111-4444-8888-abcdef');
    video.pause = vi.fn();
    player.appendChild(video);
    comp.appendChild(player);
    tweet.appendChild(comp);
    mainEl.appendChild(tweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    expect(latest[0]?.media).toEqual([
      {
        type: 'video',
        url: '',
        alt: 'Video',
      },
    ]);
    expect(latest[0]?.media?.[0]?.playableUrl).toBeUndefined();
    expect(latest[0]?.media?.[0]?.url).not.toContain('blob:');

    stop();
  });

  it('extracts video posters from sibling <img> and inline CSS background-image without duplicating as image items', () => {
    const siblingPosterTweet = createTweetElement({
      id: '9602',
      handle: '@poster_img',
      name: 'Poster Img',
      body: 'Video with sibling img poster',
    });
    siblingPosterTweet.innerHTML += `
      <div data-testid="tweetPhoto">
        <div data-testid="videoComponent">
          <div data-testid="videoPlayer">
            <img src="https://pbs.twimg.com/ext_tw_video_thumb/sibling-poster.jpg" alt="Embedded video" />
            <video src="blob:https://x.com/stream-1"></video>
          </div>
        </div>
      </div>
    `;
    siblingPosterTweet.querySelector('video')!.pause = vi.fn();

    const bgPosterTweet = createTweetElement({
      id: '9603',
      handle: '@poster_bg',
      name: 'Poster Bg',
      body: 'Video with CSS background-image poster',
    });
    const bgComp = document.createElement('div');
    bgComp.setAttribute('data-testid', 'videoComponent');
    const bgPlayer = document.createElement('div');
    bgPlayer.setAttribute('data-testid', 'videoPlayer');
    const bgOverlay = document.createElement('div');
    bgOverlay.style.backgroundImage =
      'url("https://pbs.twimg.com/ext_tw_video_thumb/bg-poster.jpg")';
    const bgVideo = document.createElement('video');
    bgVideo.setAttribute('src', 'blob:https://x.com/stream-2');
    bgVideo.pause = vi.fn();
    bgPlayer.append(bgOverlay, bgVideo);
    bgComp.appendChild(bgPlayer);
    bgPosterTweet.appendChild(bgComp);

    mainEl.append(siblingPosterTweet, bgPosterTweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    const p1 = latest.find((p) => p.id === '9602');
    expect(p1?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/ext_tw_video_thumb/sibling-poster.jpg',
        alt: 'Video',
      },
    ]);

    const p2 = latest.find((p) => p.id === '9603');
    expect(p2?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/ext_tw_video_thumb/bg-poster.jpg',
        alt: 'Video',
      },
    ]);

    stop();
  });

  it('extracts X GIFs from video[src] and nested <source src> with poster, playableUrl, and isGif', () => {
    const gifSrcTweet = createTweetElement({
      id: '9604',
      handle: '@gif_src',
      name: 'Gif Src',
      body: 'GIF via video src',
    });
    gifSrcTweet.innerHTML += `
      <div data-testid="videoComponent">
        <div data-testid="videoPlayer">
          <video
            poster="https://pbs.twimg.com/tweet_video_thumb/demo-src.jpg"
            src="https://video.twimg.com/tweet_video/demo-src.mp4"
          ></video>
          <div><span>GIF</span></div>
        </div>
      </div>
    `;
    gifSrcTweet.querySelector('video')!.pause = vi.fn();

    const gifSourceTweet = createTweetElement({
      id: '9605',
      handle: '@gif_source',
      name: 'Gif Source',
      body: 'GIF via nested source',
    });
    gifSourceTweet.innerHTML += `
      <div data-testid="videoComponent">
        <div data-testid="videoPlayer" aria-label="GIF">
          <video poster="https://pbs.twimg.com/tweet_video_thumb/demo-source.jpg">
            <source src="https://video.twimg.com/tweet_video/demo-source.mp4" type="video/mp4" />
          </video>
        </div>
      </div>
    `;
    gifSourceTweet.querySelector('video')!.pause = vi.fn();

    mainEl.append(gifSrcTweet, gifSourceTweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.find((p) => p.id === '9604')?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/tweet_video_thumb/demo-src.jpg',
        alt: 'GIF',
        playableUrl: 'https://video.twimg.com/tweet_video/demo-src.mp4',
        isGif: true,
      },
    ]);

    expect(latest.find((p) => p.id === '9605')?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/tweet_video_thumb/demo-source.jpg',
        alt: 'GIF',
        playableUrl: 'https://video.twimg.com/tweet_video/demo-source.mp4',
        isGif: true,
      },
    ]);

    stop();
  });

  it('merges progressive video enrichment in place without duplicating items and deduplicates sibling poster imgs', () => {
    const tweet = createTweetElement({
      id: '9606',
      handle: '@progressive_gif',
      name: 'Progressive Gif',
      body: 'GIF loads poster first, then mp4 src later',
    });
    tweet.innerHTML += `
      <div data-testid="tweetPhoto">
        <img src="https://pbs.twimg.com/tweet_video_thumb/enrich.jpg" alt="Poster" />
      </div>
      <div data-testid="videoComponent">
        <div data-testid="videoPlayer">
          <video poster="https://pbs.twimg.com/tweet_video_thumb/enrich.jpg"></video>
        </div>
      </div>
    `;
    const videoEl = tweet.querySelector('video')!;
    videoEl.pause = vi.fn();
    mainEl.appendChild(tweet);

    const adapter = new XAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.find((p) => p.id === '9606')?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/tweet_video_thumb/enrich.jpg',
        alt: 'GIF',
        isGif: true,
      },
    ]);

    videoEl.setAttribute(
      'src',
      'https://video.twimg.com/tweet_video/enrich.mp4',
    );
    adapter.scanNow();

    expect(latest.find((p) => p.id === '9606')?.media).toEqual([
      {
        type: 'video',
        url: 'https://pbs.twimg.com/tweet_video_thumb/enrich.jpg',
        alt: 'GIF',
        playableUrl: 'https://video.twimg.com/tweet_video/enrich.mp4',
        isGif: true,
      },
    ]);

    stop();
  });

  it('matches all supported X detail routes consistently in parseXDetailRouteId and isReadingRequestedComments', () => {
    expect(parseXDetailRouteId('/alice/status/4242')).toBe('4242');
    expect(parseXDetailRouteId('/alice/status/4242/')).toBe('4242');
    expect(parseXDetailRouteId('/alice/article/4242')).toBe('4242');
    expect(parseXDetailRouteId('/i/web/status/4242')).toBe('4242');
    expect(parseXDetailRouteId('/i/articles/4242')).toBe('4242');
    expect(parseXDetailRouteId('/article/4242')).toBe('4242');
    expect(parseXDetailRouteId('/article/4242/')).toBe('4242');
    expect(parseXDetailRouteId('/alice/status/4242/photo/1')).toBeNull();
    expect(parseXDetailRouteId('/home')).toBeNull();
    expect(parseXDetailRouteId('/alice/lists')).toBeNull();

    window.history.replaceState({}, '', '/home');
    const focal = createTweetElement({
      id: '4242',
      name: 'Alice',
      handle: '@alice',
      body: 'Article post',
    });
    mainEl.append(focal);
    focal.querySelector('time')!.parentElement!.addEventListener('click', (e) => {
      e.preventDefault();
      window.history.pushState({}, '', '/article/4242');
    });

    const adapter = new XAdapter(document, window);
    const stop = adapter.start(() => {});
    try {
      expect(adapter.isReadingRequestedComments()).toBe(false);
      adapter.loadComments('4242');
      expect(adapter.isReadingRequestedComments()).toBe(true);

      window.history.replaceState({}, '', '/alice/article/4242/');
      expect(adapter.isReadingRequestedComments()).toBe(true);

      window.history.replaceState({}, '', '/i/articles/4242');
      expect(adapter.isReadingRequestedComments()).toBe(true);

      window.history.replaceState({}, '', '/article/9999');
      expect(adapter.isReadingRequestedComments()).toBe(false);

      window.history.replaceState({}, '', '/home');
      expect(adapter.isReadingRequestedComments()).toBe(false);
    } finally {
      stop();
    }
  });
});
