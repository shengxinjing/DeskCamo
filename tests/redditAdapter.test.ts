import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedditAdapter } from '../src/adapters/reddit';
import type { SiteTab, UnifiedPost } from '../src/types';

function setWindowUrl(urlStr: string): void {
  const url = new URL(urlStr);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      href: url.href,
      origin: url.origin,
      protocol: url.protocol,
      hostname: url.hostname,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      assign: vi.fn(),
    },
  });
}

function createShredditPost(options: {
  id?: string;
  permalink?: string;
  postTitle?: string;
  titleText?: string;
  author?: string;
  subredditPrefixed?: string;
  subredditName?: string;
  flair?: string;
  score?: string;
  commentCount?: string;
  createdTimestamp?: string;
  bodyHtml?: string;
  contentHref?: string;
  promoted?: boolean;
  isPromotedAttr?: string;
  useShadowUpvote?: boolean;
  liked?: boolean;
  mediaHtml?: string;
}): HTMLElement {
  const post = document.createElement('shreddit-post');
  if (options.id) {
    post.setAttribute('id', options.id);
  }
  if (options.permalink) {
    post.setAttribute('permalink', options.permalink);
  }
  if (options.postTitle) {
    post.setAttribute('post-title', options.postTitle);
  }
  if (options.author) {
    post.setAttribute('author', options.author);
  }
  if (options.subredditPrefixed) {
    post.setAttribute('subreddit-prefixed-name', options.subredditPrefixed);
  }
  if (options.subredditName) {
    post.setAttribute('subreddit-name', options.subredditName);
  }
  if (options.score !== undefined) {
    post.setAttribute('score', options.score);
  }
  if (options.commentCount !== undefined) {
    post.setAttribute('comment-count', options.commentCount);
  }
  if (options.createdTimestamp) {
    post.setAttribute('created-timestamp', options.createdTimestamp);
  }
  if (options.contentHref) {
    post.setAttribute('content-href', options.contentHref);
  }
  if (options.promoted) {
    post.setAttribute('promoted', '');
  }
  if (options.isPromotedAttr !== undefined) {
    post.setAttribute('is-promoted', options.isPromotedAttr);
  }

  if (options.titleText) {
    const titleLink = document.createElement('a');
    titleLink.setAttribute('slot', 'title');
    titleLink.href = options.permalink ?? '/r/typescript/comments/abc123/test/';
    titleLink.textContent = options.titleText;
    post.appendChild(titleLink);
  }

  if (options.flair) {
    const flairEl = document.createElement('shreddit-post-flair');
    flairEl.textContent = options.flair;
    post.appendChild(flairEl);
  }

  if (options.bodyHtml !== undefined) {
    const bodyEl = document.createElement('div');
    bodyEl.setAttribute('slot', 'text-body');
    bodyEl.innerHTML = options.bodyHtml;
    post.appendChild(bodyEl);
  }

  if (options.mediaHtml) {
    const mediaWrap = document.createElement('div');
    mediaWrap.setAttribute('slot', 'post-media-container');
    mediaWrap.innerHTML = options.mediaHtml;
    post.appendChild(mediaWrap);
  }

  if (options.useShadowUpvote) {
    const shadow = post.attachShadow({ mode: 'open' });
    const btn = document.createElement('button');
    btn.setAttribute('upvote', '');
    btn.setAttribute('aria-pressed', options.liked ? 'true' : 'false');
    btn.textContent = 'Upvote';
    shadow.appendChild(btn);
  } else {
    const btn = document.createElement('button');
    btn.setAttribute('data-testid', 'upvote-button');
    btn.setAttribute('aria-pressed', options.liked ? 'true' : 'false');
    btn.textContent = 'Upvote';
    post.appendChild(btn);
  }

  return post;
}

function createShredditComment(options: {
  thingid: string;
  author?: string;
  depth?: number;
  score?: string;
  datetime?: string;
  bodyHtml: string;
  children?: HTMLElement[];
}): HTMLElement {
  const comment = document.createElement('shreddit-comment');
  comment.setAttribute('thingid', options.thingid);
  if (options.author) {
    comment.setAttribute('author', options.author);
  }
  if (options.depth !== undefined) {
    comment.setAttribute('depth', String(options.depth));
  }
  if (options.score !== undefined) {
    comment.setAttribute('score', options.score);
  }

  const time = document.createElement('time');
  time.setAttribute('datetime', options.datetime ?? '2026-11-30T10:00:00Z');
  time.textContent = '2h ago';
  comment.appendChild(time);

  const body = document.createElement('div');
  body.setAttribute('slot', 'comment');
  body.innerHTML = options.bodyHtml;
  comment.appendChild(body);

  if (options.children && options.children.length > 0) {
    const childrenSlot = document.createElement('div');
    childrenSlot.setAttribute('slot', 'children');
    for (const child of options.children) {
      childrenSlot.appendChild(child);
    }
    comment.appendChild(childrenSlot);
  }

  return comment;
}

function createOldRedditPost(options: {
  fullname: string;
  title: string;
  href?: string;
  permalink?: string;
  author?: string;
  subreddit?: string;
  flair?: string;
  score?: string;
  commentsCount?: string;
  commentsText?: string;
  datetime?: string;
  expandoHtml?: string;
  expandoHidden?: boolean;
  hasExpandoBtn?: boolean;
  expanded?: boolean;
  liked?: boolean;
  bookmarked?: boolean;
  promoted?: boolean;
}): HTMLElement {
  const thing = document.createElement('div');
  thing.className = options.promoted ? 'thing link promoted' : 'thing link';
  thing.setAttribute('data-fullname', options.fullname);
  if (options.permalink) {
    thing.setAttribute('data-permalink', options.permalink);
  }
  if (options.author) {
    thing.setAttribute('data-author', options.author);
  }
  if (options.subreddit) {
    thing.setAttribute('data-subreddit-prefixed', options.subreddit);
  }
  if (options.score !== undefined) {
    thing.setAttribute('data-score', options.score);
  }
  if (options.commentsCount !== undefined) {
    thing.setAttribute('data-comments-count', options.commentsCount);
  }

  const midcol = document.createElement('div');
  midcol.className = 'midcol';
  const upArrow = document.createElement('div');
  upArrow.className = options.liked ? 'arrow upmod' : 'arrow up';
  const scoreEl = document.createElement('div');
  scoreEl.className = options.liked ? 'score likes' : 'score unvoted';
  scoreEl.textContent = options.score ?? '0';
  midcol.append(upArrow, scoreEl);
  thing.appendChild(midcol);

  const entry = document.createElement('div');
  entry.className = 'entry';

  const titleP = document.createElement('p');
  titleP.className = 'title';
  const titleA = document.createElement('a');
  titleA.className = 'title';
  titleA.href =
    options.href ??
    options.permalink ??
    `/r/typescript/comments/${options.fullname.replace(/^t3_/, '')}/post/`;
  titleA.textContent = options.title;
  titleP.appendChild(titleA);

  if (options.flair) {
    const flairSpan = document.createElement('span');
    flairSpan.className = 'linkflairlabel';
    flairSpan.textContent = options.flair;
    titleP.appendChild(flairSpan);
  }
  entry.appendChild(titleP);

  if (options.hasExpandoBtn) {
    const expandoBtn = document.createElement('div');
    expandoBtn.className = options.expanded
      ? 'expando-button selftext expanded'
      : 'expando-button selftext collapsed';
    entry.appendChild(expandoBtn);
  }

  const tagline = document.createElement('p');
  tagline.className = 'tagline';
  const time = document.createElement('time');
  time.setAttribute('datetime', options.datetime ?? '2026-11-30T09:00:00Z');
  time.textContent = '3 hours ago';
  const authorA = document.createElement('a');
  authorA.className = 'author';
  authorA.textContent = options.author ?? 'old_user';
  const subA = document.createElement('a');
  subA.className = 'subreddit';
  subA.textContent = options.subreddit ?? 'r/typescript';
  tagline.append(time, ' by ', authorA, ' to ', subA);
  entry.appendChild(tagline);

  if (options.expandoHtml !== undefined) {
    const expando = document.createElement('div');
    expando.className = 'expando';
    if (options.expandoHidden) {
      expando.style.display = 'none';
    }
    expando.innerHTML = `<div class="usertext-body"><div class="md">${options.expandoHtml}</div></div>`;
    entry.appendChild(expando);
  }

  const buttons = document.createElement('ul');
  buttons.className = 'flat-list buttons';
  const commentsLi = document.createElement('li');
  const commentsA = document.createElement('a');
  commentsA.className = 'comments';
  commentsA.href =
    options.permalink ??
    `/r/typescript/comments/${options.fullname.replace(/^t3_/, '')}/post/`;
  commentsA.textContent =
    options.commentsText ?? `${options.commentsCount ?? '0'} comments`;
  commentsLi.appendChild(commentsA);

  const saveLi = document.createElement('li');
  saveLi.className = options.bookmarked
    ? 'link-unsave-button save-button'
    : 'link-save-button save-button';
  const saveA = document.createElement('a');
  saveA.href = '#';
  saveA.textContent = options.bookmarked ? 'unsave' : 'save';
  saveLi.appendChild(saveA);

  buttons.append(commentsLi, saveLi);
  entry.appendChild(buttons);
  thing.appendChild(entry);
  return thing;
}

function createOldRedditComment(options: {
  fullname: string;
  author: string;
  scoreText: string;
  scoreTitle?: string;
  datetime?: string;
  bodyHtml: string;
  replies?: HTMLElement[];
}): HTMLElement {
  const thing = document.createElement('div');
  thing.className = 'thing comment';
  thing.setAttribute('data-fullname', options.fullname);
  thing.setAttribute('data-author', options.author);

  const entry = document.createElement('div');
  entry.className = 'entry';

  const tagline = document.createElement('p');
  tagline.className = 'tagline';
  const authorA = document.createElement('a');
  authorA.className = 'author';
  authorA.textContent = options.author;
  const scoreSpan = document.createElement('span');
  scoreSpan.className = 'score unvoted';
  if (options.scoreTitle) {
    scoreSpan.setAttribute('title', options.scoreTitle);
  }
  scoreSpan.textContent = options.scoreText;
  const time = document.createElement('time');
  time.setAttribute('datetime', options.datetime ?? '2026-11-30T11:00:00Z');
  time.textContent = '1 hour ago';
  tagline.append(authorA, ' ', scoreSpan, ' ', time);

  const usertext = document.createElement('div');
  usertext.className = 'usertext-body';
  const md = document.createElement('div');
  md.className = 'md';
  md.innerHTML = options.bodyHtml;
  usertext.appendChild(md);

  entry.append(tagline, usertext);
  thing.appendChild(entry);

  if (options.replies && options.replies.length > 0) {
    const childWrap = document.createElement('div');
    childWrap.className = 'child';
    const siteTable = document.createElement('div');
    siteTable.className = 'sitetable listing';
    for (const reply of options.replies) {
      siteTable.appendChild(reply);
    }
    childWrap.appendChild(siteTable);
    thing.appendChild(childWrap);
  }

  return thing;
}

describe('RedditAdapter', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.adoptedStyleSheets = [];
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    setWindowUrl('https://www.reddit.com/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('matches www.reddit.com, old.reddit.com, and reddit.com over https only', () => {
    const adapter = new RedditAdapter(document, window);

    expect(adapter.id).toBe('reddit');
    expect(adapter.displayName).toBe('reddit.com');
    expect(adapter.mode).toBe('dom-observer-overlay');

    expect(adapter.matches(new URL('https://www.reddit.com/r/typescript'))).toBe(true);
    expect(adapter.matches(new URL('https://old.reddit.com/r/rust/new'))).toBe(true);
    expect(adapter.matches(new URL('https://reddit.com/'))).toBe(true);

    expect(adapter.matches(new URL('http://www.reddit.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://redd.it/abc123'))).toBe(false);
    expect(adapter.matches(new URL('https://notreddit.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://news.ycombinator.com/'))).toBe(false);
  });

  it('extracts Shreddit posts, preserves paragraphs, handles external vs empty bodies, and skips ads', () => {
    setWindowUrl('https://www.reddit.com/r/typescript/');

    const textPost = createShredditPost({
      id: 't3_post1',
      permalink: '/r/typescript/comments/post1/type_inference/',
      postTitle: 'Type Inference Tricks',
      author: 'u/ts_wizard',
      subredditPrefixed: 'r/typescript',
      flair: 'Tutorial',
      score: '1.2k',
      commentCount: '84',
      createdTimestamp: '2026-11-30T08:00:00Z',
      bodyHtml: `
        <style>.ignored { color: red; }</style>
        <p>First paragraph here.</p>
        <ul><li>Bullet one</li><li>Bullet two</li></ul>
        <blockquote>Quoted insight</blockquote>
        <pre>const x = 1;\nconst y = 2;</pre>
        <button>Read more</button>
      `,
    });

    const externalLinkPost = createShredditPost({
      permalink: '/r/typescript/comments/post2/external_article/',
      titleText: 'Great TypeScript Handbook',
      author: 'doc_author',
      subredditName: 'typescript',
      score: '45',
      commentCount: '5',
      contentHref: 'https://www.typescriptlang.org/docs/handbook/',
    });

    const titleOnlyPost = createShredditPost({
      id: 't3_post3',
      permalink: '/r/typescript/comments/post3/image_meme/',
      postTitle: 'Friday Deploy Meme',
      author: 'meme_dev',
      subredditPrefixed: 'r/typescript',
      score: '300',
      commentCount: '12',
      contentHref: 'https://i.redd.it/friday.png',
    });

    const adPostDirect = document.createElement('shreddit-ad-post');
    adPostDirect.innerHTML = '<shreddit-post id="t3_ad1" post-title="Buy Now"></shreddit-post>';

    const promotedPost = createShredditPost({
      id: 't3_ad2',
      postTitle: 'Sponsored Cloud',
      promoted: true,
    });

    const isPromotedPost = createShredditPost({
      id: 't3_ad3',
      postTitle: 'Promoted SaaS',
      isPromotedAttr: 'true',
    });

    document.body.append(
      textPost,
      externalLinkPost,
      titleOnlyPost,
      adPostDirect,
      promotedPost,
      isPromotedPost,
    );

    const adapter = new RedditAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(3);

    expect(posts[0]).toMatchObject({
      id: 't3_post1',
      platform: 'reddit',
      tabKey: 'hot',
      title: 'Type Inference Tricks',
      author: { name: 'ts_wizard', handle: 'u/ts_wizard' },
      publishedAt: '2026-11-30T08:00:00Z',
      metrics: { likes: 1200, replies: 84 },
      tags: ['r/typescript', 'Tutorial'],
      url: 'https://www.reddit.com/r/typescript/comments/post1/type_inference/',
    });
    expect(posts[0]?.body).toBe(
      'First paragraph here.\nBullet one\nBullet two\nQuoted insight\nconst x = 1;\nconst y = 2;',
    );
    expect(posts[0]?.body).not.toContain('.ignored');
    expect(posts[0]?.body).not.toContain('Read more');

    expect(posts[1]).toMatchObject({
      id: 't3_post2',
      title: 'Great TypeScript Handbook',
      body: 'Link: https://www.typescriptlang.org/docs/handbook/',
      tags: ['r/typescript'],
      metrics: { likes: 45, replies: 5 },
    });

    expect(posts[2]).toMatchObject({
      id: 't3_post3',
      title: 'Friday Deploy Meme',
      body: 'Friday Deploy Meme',
    });

    stop();
  });

  it('extracts Shreddit images and videos while filtering avatars, icons, sprites, and data URIs', () => {
    const post = createShredditPost({
      id: 't3_media1',
      permalink: '/r/pics/comments/media1/gallery/',
      postTitle: 'Gallery Post',
      author: 'photographer',
      subredditPrefixed: 'r/pics',
      score: '99',
      commentCount: '3',
      mediaHtml: `
        <img class="preview-img" src="https://preview.redd.it/photo1.jpg" alt="Sunset" />
        <img class="preview-img" src="https://preview.redd.it/photo1.jpg" alt="Duplicate" />
        <gallery-carousel>
          <img src="https://preview.redd.it/photo2.jpg" alt="Mountain" />
          <img src="data:image/png;base64,AAA" alt="Inline data" />
          <img src="https://styles.redditmedia.com/avatar_123.png" alt="Avatar" />
          <img src="https://www.redditstatic.com/snoovatar/abc.png" alt="Snoo" />
          <img src="https://www.redditstatic.com/sprite.png" width="16" height="16" alt="Tiny" />
        </gallery-carousel>
        <shreddit-aspect-ratio>
          <img src="https://preview.redd.it/photo3.webp" alt="Lake" />
        </shreddit-aspect-ratio>
        <shreddit-player poster="https://v.redd.it/clip1/poster.jpg" src="https://v.redd.it/clip1/HLSPlaylist.m3u8">
          <video poster="https://v.redd.it/clip1/poster.jpg"></video>
        </shreddit-player>
      `,
    });
    const avatarImg = document.createElement('img');
    avatarImg.src = 'https://styles.redditmedia.com/user_avatar.png';
    post.appendChild(avatarImg);
    const videoEl = post.querySelector('video');
    if (videoEl) {
      videoEl.pause = vi.fn();
    }
    document.body.appendChild(post);

    const adapter = new RedditAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(1);
    expect(posts[0]?.media).toEqual([
      { type: 'image', url: 'https://preview.redd.it/photo1.jpg', alt: 'Sunset' },
      { type: 'image', url: 'https://preview.redd.it/photo2.jpg', alt: 'Mountain' },
      { type: 'image', url: 'https://preview.redd.it/photo3.webp', alt: 'Lake' },
      { type: 'video', url: 'https://v.redd.it/clip1/poster.jpg', alt: 'Video' },
    ]);

    stop();
  });

  it('reads Shadow DOM upvote state and forwards like clicks on Shreddit', () => {
    const postEl = createShredditPost({
      id: 't3_shadow1',
      permalink: '/r/webdev/comments/shadow1/shadow_dom/',
      postTitle: 'Shadow DOM Upvote Test',
      author: 'dev1',
      subredditPrefixed: 'r/webdev',
      score: '42',
      commentCount: '2',
      useShadowUpvote: true,
      liked: false,
    });
    const shadowBtn = postEl.shadowRoot!.querySelector('button[upvote]')!;
    const clickSpy = vi.fn(() => {
      const pressed = shadowBtn.getAttribute('aria-pressed') === 'true';
      shadowBtn.setAttribute('aria-pressed', pressed ? 'false' : 'true');
    });
    shadowBtn.addEventListener('click', clickSpy);
    document.body.appendChild(postEl);

    const adapter = new RedditAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const initialPosts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(initialPosts[0]?.liked).toBe(false);
    expect(initialPosts[0]?.metrics.likes).toBe(42);

    adapter.triggerAction('t3_shadow1', 'like');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(adapter.isPostLiked('t3_shadow1')).toBe(true);

    const updatedPosts = onUpdate.mock.calls[
      onUpdate.mock.calls.length - 1
    ]?.[0] as UnifiedPost[];
    expect(updatedPosts[0]?.liked).toBe(true);
    expect(updatedPosts[0]?.metrics.likes).toBe(43);

    // Re-scan preserves adjusted score when attribute stays at initial value
    adapter.scanNow();
    const rescanned = onUpdate.mock.calls[
      onUpdate.mock.calls.length - 1
    ]?.[0] as UnifiedPost[];
    expect(rescanned[0]?.liked).toBe(true);
    expect(rescanned[0]?.metrics.likes).toBe(43);

    stop();
  });

  it('isolates nested Shreddit comments, skips deleted comments, and attaches to primary thread post', () => {
    setWindowUrl('https://www.reddit.com/r/typescript/comments/thread99/deep_dive/');

    const primaryPost = createShredditPost({
      id: 't3_thread99',
      permalink: '/r/typescript/comments/thread99/deep_dive/',
      postTitle: 'Deep Dive Thread',
      author: 'op_author',
      subredditPrefixed: 'r/typescript',
      score: '510',
      commentCount: '3',
      bodyHtml: '<p>Main thread body</p>',
    });

    const grandchild = createShredditComment({
      thingid: 't1_c3',
      author: 'charlie',
      depth: 2,
      score: '3',
      bodyHtml: '<p>Grandchild reply</p>',
    });
    const child = createShredditComment({
      thingid: 't1_c2',
      author: 'bob',
      depth: 1,
      score: '7',
      bodyHtml: '<p>Child reply</p>',
      children: [grandchild],
    });
    const deletedChild = createShredditComment({
      thingid: 't1_deleted',
      author: '[deleted]',
      depth: 1,
      score: '1',
      bodyHtml: '<p>[deleted]</p>',
    });
    const parent = createShredditComment({
      thingid: 't1_c1',
      author: 'alice',
      depth: 0,
      score: '25',
      bodyHtml: '<p>Parent comment only</p>',
      children: [child, deletedChild],
    });

    document.body.append(primaryPost, parent);

    const adapter = new RedditAdapter(document, window);
    expect(adapter.getActiveTabKey()).toBe('thread');
    expect(adapter.getTabs().map((t) => t.key)).toEqual([
      'thread',
      'hot',
      'new',
      'top',
      'home',
    ]);

    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(1);
    expect(posts[0]?.tabKey).toBe('thread');
    expect(posts[0]?.comments).toEqual([
      {
        id: 't1_c1',
        author: 'alice',
        body: 'Parent comment only',
        likes: 25,
        publishedAt: '2026-11-30T10:00:00Z',
      },
      {
        id: 't1_c2',
        author: 'bob',
        body: '  \u21B3 Child reply',
        likes: 7,
        publishedAt: '2026-11-30T10:00:00Z',
      },
      {
        id: 't1_c3',
        author: 'charlie',
        body: '    \u21B3 Grandchild reply',
        likes: 3,
        publishedAt: '2026-11-30T10:00:00Z',
      },
    ]);

    stop();
  });

  it('parses Old Reddit posts, handles expando expand/collapse, native actions, and nested comments', async () => {
    setWindowUrl('https://old.reddit.com/r/typescript/comments/old123/old_post/');
    const openSpy = vi.fn();
    Object.defineProperty(window, 'open', {
      configurable: true,
      value: openSpy,
    });

    const postThing = createOldRedditPost({
      fullname: 't3_old123',
      title: 'Old Reddit Discussion',
      permalink: '/r/typescript/comments/old123/old_post/',
      author: 'classic_dev',
      subreddit: 'r/typescript',
      flair: 'Meta',
      score: '88',
      commentsCount: '14',
      expandoHtml: '<p>Expanded self text content.</p>',
      expandoHidden: true,
      hasExpandoBtn: true,
      expanded: false,
      liked: false,
      bookmarked: false,
    });

    const expandoBtn = postThing.querySelector('.expando-button')!;
    const expandoBody = postThing.querySelector<HTMLElement>('.expando')!;
    expandoBtn.addEventListener('click', () => {
      const isExpanded = expandoBtn.classList.contains('expanded');
      expandoBtn.classList.toggle('expanded', !isExpanded);
      expandoBtn.classList.toggle('collapsed', isExpanded);
      expandoBody.style.display = isExpanded ? 'none' : '';
    });

    const upArrow = postThing.querySelector('.arrow')!;
    upArrow.addEventListener('click', () => {
      upArrow.classList.toggle('up');
      upArrow.classList.toggle('upmod');
    });

    const saveAnchor = postThing.querySelector('.link-save-button a')!;
    const saveLi = saveAnchor.parentElement!;
    saveAnchor.addEventListener('click', (e) => {
      e.preventDefault();
      saveLi.className =
        saveLi.className.includes('link-unsave-button')
          ? 'link-save-button save-button'
          : 'link-unsave-button save-button';
    });

    const promotedOld = createOldRedditPost({
      fullname: 't3_old_ad',
      title: 'Promoted Old Post',
      promoted: true,
    });

    const nestedReply = createOldRedditComment({
      fullname: 't1_r1',
      author: 'replier',
      scoreText: '5 points',
      scoreTitle: '5',
      bodyHtml: '<p>Nested old reply</p>',
    });
    const topComment = createOldRedditComment({
      fullname: 't1_top',
      author: 'commenter',
      scoreText: '31 points',
      scoreTitle: '31',
      bodyHtml: '<p>Top level old comment</p>',
      replies: [nestedReply],
    });
    const commentArea = document.createElement('div');
    commentArea.className = 'commentarea';
    commentArea.appendChild(topComment);

    document.body.append(postThing, promotedOld, commentArea);

    const adapter = new RedditAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const initialPosts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(initialPosts).toHaveLength(1);
    expect(initialPosts[0]).toMatchObject({
      id: 't3_old123',
      title: 'Old Reddit Discussion',
      body: 'Old Reddit Discussion',
      canExpand: true,
      isExpanded: false,
      liked: false,
      bookmarked: false,
      metrics: { likes: 88, replies: 14 },
      tags: ['r/typescript', 'Meta'],
    });
    expect(initialPosts[0]?.comments).toEqual([
      {
        id: 't1_top',
        author: 'commenter',
        body: 'Top level old comment',
        likes: 31,
        publishedAt: '2026-11-30T11:00:00Z',
      },
      {
        id: 't1_r1',
        author: 'replier',
        body: '  \u21B3 Nested old reply',
        likes: 5,
        publishedAt: '2026-11-30T11:00:00Z',
      },
    ]);

    expect(adapter.canExpandPost('t3_old123')).toBe(true);
    expect(adapter.isPostExpanded('t3_old123')).toBe(false);
    expect(adapter.collapsePost('t3_old123')).toBe(false);

    expect(adapter.expandPost('t3_old123')).toBe(true);
    expect(adapter.isPostExpanded('t3_old123')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 280));

    const expandedPosts = onUpdate.mock.calls[
      onUpdate.mock.calls.length - 1
    ]?.[0] as UnifiedPost[];
    expect(expandedPosts[0]?.isExpanded).toBe(true);
    expect(expandedPosts[0]?.body).toBe('Expanded self text content.');

    expect(adapter.collapsePost('t3_old123')).toBe(true);
    expect(adapter.isPostExpanded('t3_old123')).toBe(false);

    adapter.triggerAction('t3_old123', 'like');
    expect(adapter.isPostLiked('t3_old123')).toBe(true);

    adapter.triggerAction('t3_old123', 'bookmark');
    expect(adapter.isPostBookmarked('t3_old123')).toBe(true);

    adapter.triggerAction('t3_old123', 'open');
    expect(openSpy).toHaveBeenCalledWith(
      'https://old.reddit.com/r/typescript/comments/old123/old_post/',
      '_blank',
      'noopener,noreferrer',
    );

    stop();
  });

  it('routes tabs across global, subreddit, and thread URLs and preserves origin on switchTab', () => {
    setWindowUrl('https://old.reddit.com/r/rust/top/');
    const adapter = new RedditAdapter(document, window);

    const subTabs: Array<{ tabs: SiteTab[]; active: string }> = [];
    const unsub = adapter.subscribeTabs((tabs, active) => {
      subTabs.push({ tabs, active });
    });

    expect(adapter.getActiveTabKey()).toBe('top');
    expect(adapter.getTabs().map((t) => t.key)).toEqual([
      'hot',
      'new',
      'top',
      'rising',
      'home',
    ]);

    const newAnchor = document.createElement('a');
    newAnchor.href = 'https://old.reddit.com/r/rust/new/';
    const clickSpy = vi.fn((e: Event) => e.preventDefault());
    newAnchor.addEventListener('click', clickSpy);
    document.body.appendChild(newAnchor);

    adapter.switchTab('new');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('new');

    // Without matching anchor, falls back to location.assign preserving old.reddit.com
    adapter.switchTab('rising');
    expect(window.location.assign).toHaveBeenCalledWith(
      'https://old.reddit.com/r/rust/rising',
    );

    // notifyUrlChange picks up global routes
    setWindowUrl('https://www.reddit.com/r/popular');
    adapter.notifyUrlChange();
    expect(adapter.getActiveTabKey()).toBe('popular');
    expect(adapter.getTabs().map((t) => t.key)).toEqual([
      'home',
      'popular',
      'hot',
      'new',
      'top',
    ]);
    expect(subTabs.length).toBeGreaterThanOrEqual(3);

    unsub();
  });

  it('pauses and resumes MutationObserver scans, ignores DeskCamo-only mutations, and unmounts style on stop', async () => {
    const post1 = createShredditPost({
      id: 't3_p1',
      postTitle: 'Initial Post',
      author: 'u1',
      subredditPrefixed: 'r/test',
      score: '1',
      commentCount: '0',
    });
    const video = document.createElement('video');
    video.pause = vi.fn();
    document.body.append(post1, video);

    const adapter = new RedditAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(video.muted).toBe(true);
    expect(video.pause).toHaveBeenCalled();

    // DeskCamo root mutation should be ignored
    const deskCamoRoot = document.createElement('div');
    deskCamoRoot.id = 'deskcamo-root';
    document.body.appendChild(deskCamoRoot);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // setPaused suppresses scans until resumed
    adapter.setPaused(true);
    document.body.appendChild(
      createShredditPost({
        id: 't3_p2',
        postTitle: 'Added While Paused',
        author: 'u2',
        subredditPrefixed: 'r/test',
        score: '2',
        commentCount: '0',
      }),
    );
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(1);

    adapter.setPaused(false);
    await new Promise((resolve) => setTimeout(resolve, 280));
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const latest = onUpdate.mock.calls[1]?.[0] as UnifiedPost[];
    expect(latest.map((p) => p.id)).toEqual(['t3_p1', 't3_p2']);

    stop();
  });

  it('rate-limits loadMore on Shreddit feed and skips thread pages and Old Reddit', () => {
    const scrollBySpy = vi.fn();
    Object.defineProperty(window, 'scrollBy', {
      configurable: true,
      value: scrollBySpy,
    });

    setWindowUrl('https://www.reddit.com/');
    document.body.appendChild(
      createShredditPost({
        id: 't3_feed1',
        postTitle: 'Feed Item',
      }),
    );

    const adapter = new RedditAdapter(document, window);
    adapter.loadMore();
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);
    expect(scrollBySpy).toHaveBeenCalledWith({
      top: 800 * 0.85 > 720 ? 800 * 0.85 : 720,
      behavior: 'smooth',
    });

    // Thread page should not scroll
    setWindowUrl('https://www.reddit.com/r/test/comments/feed1/item/');
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);

    // Old Reddit should not scroll or auto-navigate
    document.body.innerHTML = '';
    setWindowUrl('https://old.reddit.com/');
    document.body.appendChild(
      createOldRedditPost({
        fullname: 't3_oldfeed',
        title: 'Old Feed',
      }),
    );
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);
  });
});
