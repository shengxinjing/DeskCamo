import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZhihuAdapter } from '../src/adapters/zhihu';
import type { UnifiedPost } from '../src/types';

function createZhihuRecommendCard(options: {
  id: string;
  title?: string;
  author?: string;
  zop?: Record<string, unknown>;
  bodyHtml?: string;
  bodyText?: string;
  votesText: string;
  liked?: boolean;
  bookmarkText?: string;
  bookmarked?: boolean;
  commentsText: string;
  expandable?: boolean;
  collapsible?: boolean;
  imageUrl?: string;
}): HTMLElement {
  const card = document.createElement('div');
  card.className = 'Card TopstoryItem';
  card.setAttribute(
    'data-zop',
    JSON.stringify(options.zop ?? { itemId: options.id }),
  );

  if (options.title) {
    const titleEl = document.createElement('h2');
    titleEl.className = 'ContentItem-title';
    const titleLink = document.createElement('a');
    titleLink.href = `/question/12345/answer/${options.id}`;
    titleLink.textContent = options.title;
    titleEl.appendChild(titleLink);
    card.appendChild(titleEl);
  }

  if (options.author) {
    const authorEl = document.createElement('span');
    authorEl.className = 'AuthorInfo-name';
    authorEl.textContent = options.author;
    card.appendChild(authorEl);
  }

  const rich = document.createElement('div');
  rich.className = 'RichContent-inner';
  if (options.bodyHtml !== undefined) {
    rich.innerHTML = options.bodyHtml;
  } else {
    rich.textContent = options.bodyText ?? '';
  }

  if (options.imageUrl) {
    const figure = document.createElement('figure');
    const img = document.createElement('img');
    img.setAttribute('data-actualsrc', options.imageUrl);
    img.alt = 'Diagram';
    figure.appendChild(img);
    rich.appendChild(figure);
  }

  if (options.expandable) {
    const moreBtn = document.createElement('button');
    moreBtn.className = 'ContentItem-more';
    moreBtn.textContent = '阅读全文';
    rich.appendChild(moreBtn);
  }

  card.appendChild(rich);

  const actions = document.createElement('div');
  actions.className = 'ContentItem-actions';

  const voteBtn = document.createElement('button');
  voteBtn.className = options.liked
    ? 'VoteButton VoteButton--up is-active'
    : 'VoteButton VoteButton--up';
  if (options.liked) {
    voteBtn.setAttribute('aria-pressed', 'true');
  }
  voteBtn.textContent = options.votesText;
  actions.appendChild(voteBtn);

  const commentBtn = document.createElement('button');
  commentBtn.className = 'ContentItem-action';
  commentBtn.textContent = options.commentsText;
  actions.appendChild(commentBtn);

  const bookmarkBtn = document.createElement('button');
  bookmarkBtn.className = options.bookmarked
    ? 'ContentItem-action is-active'
    : 'ContentItem-action';
  bookmarkBtn.textContent = options.bookmarkText ?? (options.bookmarked ? '已收藏' : '收藏');
  actions.appendChild(bookmarkBtn);

  if (options.collapsible) {
    const collapseBtn = document.createElement('button');
    collapseBtn.className = 'ContentItem-rightButton';
    collapseBtn.textContent = '收起';
    actions.appendChild(collapseBtn);
  }

  card.appendChild(actions);
  return card;
}

function createZhihuHotCard(options: {
  href: string;
  title: string;
  excerpt: string;
  heat: string;
}): HTMLElement {
  const item = document.createElement('section');
  item.className = 'HotItem';
  item.innerHTML = `
    <div class="HotItem-content">
      <a href="${options.href}">
        <h2 class="HotItem-title">${options.title}</h2>
        <p class="HotItem-excerpt">${options.excerpt}</p>
      </a>
      <div class="HotItem-metrics">${options.heat}</div>
    </div>
  `;
  return item;
}

describe('ZhihuAdapter (Mode B dom-observer-overlay)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    window.history.replaceState({}, '', '/');
  });

  it('uses Mode B dom-observer-overlay and matches www.zhihu.com HTTPS URLs only', () => {
    const adapter = new ZhihuAdapter(document, window);
    expect(adapter.mode).toBe('dom-observer-overlay');
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(true);
    expect(adapter.matches(new URL('https://zhuanlan.zhihu.com/p/123'))).toBe(false);
    expect(adapter.matches(new URL('https://x.com/home'))).toBe(false);
    expect(adapter.matches(new URL('http://www.zhihu.com/'))).toBe(false);
  });

  it('mounts minimal host CSS and unmounts cleanly on stop', () => {
    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    const hostStyle = document.getElementById('deskcamo-zhihu-host-style');
    expect(hostStyle).not.toBeNull();
    expect(hostStyle?.textContent).toContain('html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"]');
    expect(hostStyle?.textContent).toContain('scrollbar-width: none');
    expect(hostStyle?.textContent).toContain('visibility: hidden');
    expect(hostStyle?.textContent).not.toContain('.Topstory-mainColumn');

    stop();
    expect(document.getElementById('deskcamo-zhihu-host-style')).toBeNull();
  });

  it('extracts data-zop fallbacks, multi-paragraph body, strips buttons/prefix, and skips ads/nested/modal items', () => {
    // Card 1: data-zop author fallback + collapsed author prefix stripped + button text ignored
    const card1 = createZhihuRecommendCard({
      id: '9001',
      zop: { itemId: '9001', authorName: 'ZopAuthor', title: 'Zop 标题' },
      bodyHtml:
        '<style>.x{}</style><span>ZopAuthor：第一段摘要内容<button class="ContentItem-more">阅读全文</button></span>',
      votesText: '赞同 1.2K',
      commentsText: '48 条评论',
      imageUrl: 'https://picx.zhimg.com/v2-sample.png',
    });

    // Card 2: Multi-paragraph preservation
    const card2 = createZhihuRecommendCard({
      id: '9002',
      title: '多段落回答',
      author: '程序员小张',
      bodyHtml:
        '<div class="RichContent-cover">封面占位</div><p>第一段内容。</p><blockquote><p>引用段落。</p></blockquote><ul><li>要点一</li></ul><script>console.log(1)</script>',
      votesText: '赞同 300',
      commentsText: '10 条评论',
      collapsible: true,
    });

    // Card 3: Ad cards & modal List-item & nested card should all be skipped
    const adCard1 = document.createElement('div');
    adCard1.className = 'Card TopstoryItem TopstoryItem--advertCard';
    adCard1.textContent = '广告卡片 1';

    const adCard2 = document.createElement('div');
    adCard2.className = 'Card TopstoryItem';
    adCard2.innerHTML = '<div class="AdvertImg">广告图</div><h2 class="ContentItem-title">广告 2</h2>';

    const adCard3 = document.createElement('div');
    adCard3.className = 'TopstoryItem';
    adCard3.setAttribute('data-za-detail-view-path-module', 'AdItem');
    adCard3.innerHTML = '<h2 class="ContentItem-title">商业推广</h2>';

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.innerHTML = '<div class="List-item"><div class="CommentContent">弹窗评论不应被当作主贴</div></div>';

    const nestedWrapper = document.createElement('div');
    nestedWrapper.className = 'TopstoryItem';
    nestedWrapper.setAttribute('data-zop', JSON.stringify({ itemId: '9003', title: '外层卡片' }));
    nestedWrapper.innerHTML = '<h2 class="ContentItem-title">外层卡片</h2><div class="RichContent-inner">外层正文</div><div class="List-item"><div class="RichContent-inner">内层嵌套项</div></div>';

    const hotCard = createZhihuHotCard({
      href: 'https://www.zhihu.com/question/88888',
      title: '2026 前端工程化有哪些新趋势？',
      excerpt: '轻量打包与原生 DOM 交互回归主流。',
      heat: '1280 万热度',
    });

    document.body.append(card1, card2, adCard1, adCard2, adCard3, modal, nestedWrapper, hotCard);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.map((p) => p.id)).toEqual(['9001', '9002', '9003', 'question-88888']);

    expect(latest[0]).toMatchObject({
      id: '9001',
      title: 'Zop 标题',
      author: { name: 'ZopAuthor' },
      body: '第一段摘要内容',
      metrics: { likes: 1200, replies: 48 },
    });
    expect(latest[0]?.body).not.toContain('阅读全文');

    expect(latest[1]?.body).toBe('第一段内容。\n引用段落。\n要点一');
    expect(latest[1]?.body).not.toContain('封面占位');
    expect(latest[1]?.body).not.toContain('console.log');

    expect(latest[3]?.author.name).toBe('知乎热榜');
    expect(latest[3]?.metrics.heat).toBe('1280 万热度');

    stop();
  });

  it('uses .QuestionHeader-title fallback for .List-item on /question/ pages', () => {
    window.history.replaceState({}, '', '/question/555666');

    const headerTitle = document.createElement('h1');
    headerTitle.className = 'QuestionHeader-title';
    headerTitle.textContent = '为什么说本地优先架构更稳健？';

    const answerItem = document.createElement('div');
    answerItem.className = 'List-item';
    answerItem.setAttribute('data-zop', JSON.stringify({ itemId: '777888', authorName: '回答者A' }));
    answerItem.innerHTML = '<div class="RichContent-inner"><p>因为没有单点后端故障。</p></div>';

    document.body.append(headerTitle, answerItem);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({
      id: '777888',
      title: '为什么说本地优先架构更稳健？',
      author: { name: '回答者A' },
      body: '因为没有单点后端故障。',
    });

    stop();
  });

  it('supports canExpandPost, expandPost, isPostExpanded, collapsePost and ignores 收起评论', () => {
    const expandableCard = createZhihuRecommendCard({
      id: '9101',
      title: '可展开回答',
      author: '作者甲',
      bodyText: '折叠预览...',
      votesText: '赞同 10',
      commentsText: '收起评论',
      expandable: true,
    });
    const expandedCard = createZhihuRecommendCard({
      id: '9102',
      title: '已展开回答',
      author: '作者乙',
      bodyHtml: '<p>完整内容</p>',
      votesText: '赞同 20',
      commentsText: '5 条评论',
      collapsible: true,
    });
    const expandClick = vi.fn();
    const collapseClick = vi.fn();
    expandableCard.querySelector('.ContentItem-more')!.addEventListener('click', expandClick);
    expandedCard.querySelector('.ContentItem-rightButton')!.addEventListener('click', collapseClick);
    document.body.append(expandableCard, expandedCard);

    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    expect(adapter.canExpandPost('9101')).toBe(true);
    expect(adapter.isPostExpanded('9101')).toBe(false);
    expect(adapter.expandPost('9101')).toBe(true);
    expect(expandClick).toHaveBeenCalledTimes(1);

    expect(adapter.canExpandPost('9102')).toBe(false);
    expect(adapter.isPostExpanded('9102')).toBe(true);
    expect(adapter.collapsePost('9102')).toBe(true);
    expect(collapseClick).toHaveBeenCalledTimes(1);

    // Ensure 收起评论 is never mistaken for post collapse button
    expect(adapter.collapsePost('9101')).toBe(false);

    stop();
  });

  it('tracks isPostLiked/isPostBookmarked and forwards triggerAction clicks', () => {
    const card = createZhihuRecommendCard({
      id: '9201',
      title: '交互转发测试',
      author: '用户A',
      bodyText: '测试内容',
      votesText: '赞同 42',
      liked: false,
      bookmarkText: '收藏',
      bookmarked: false,
      commentsText: '3 条评论',
    });
    const likeClick = vi.fn();
    const bookmarkClick = vi.fn();
    const openClick = vi.fn((e: Event) => e.preventDefault());
    card.querySelector('.VoteButton--up')!.addEventListener('click', likeClick);
    Array.from(card.querySelectorAll('.ContentItem-actions button'))
      .find((b) => b.textContent?.includes('收藏'))!
      .addEventListener('click', bookmarkClick);
    card.querySelector('.ContentItem-title a')!.addEventListener('click', openClick);
    document.body.appendChild(card);

    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    expect(adapter.isPostLiked('9201')).toBe(false);
    expect(adapter.isPostBookmarked('9201')).toBe(false);

    adapter.triggerAction('9201', 'like');
    expect(likeClick).toHaveBeenCalledTimes(1);
    expect(adapter.isPostLiked('9201')).toBe(true);

    adapter.triggerAction('9201', 'bookmark');
    expect(bookmarkClick).toHaveBeenCalledTimes(1);
    expect(adapter.isPostBookmarked('9201')).toBe(true);

    adapter.triggerAction('9201', 'open');
    expect(openClick).toHaveBeenCalledTimes(1);

    stop();
  });

  it('loads inline and modal comments via loadComments(postId) and caps deduplicated items at 40', () => {
    const card1 = createZhihuRecommendCard({
      id: '9301',
      title: '内联评论测试',
      author: '作者1',
      bodyText: '正文1',
      votesText: '赞同 15',
      commentsText: '2 条评论',
    });
    const card2 = createZhihuRecommendCard({
      id: '9302',
      title: '弹窗评论测试',
      author: '作者2',
      bodyText: '正文2',
      votesText: '赞同 30',
      commentsText: '1 条评论',
    });

    const card1CommentBtn = Array.from(card1.querySelectorAll('.ContentItem-actions button'))
      .find((b) => b.textContent?.includes('评论'))!;
    card1CommentBtn.addEventListener('click', () => {
      const container = document.createElement('div');
      container.className = 'Comments-container';
      container.innerHTML = `
        <div class="CommentItemV2" data-id="c-1">
          <div class="CommentItemV2-meta"><a class="UserLink-link">评论者甲</a></div>
          <div class="CommentContent">很赞的分析</div>
          <button class="CommentItemV2-likeBtn">12</button>
          <span class="CommentItemV2-time">2026-11-29</span>
        </div>
        <div class="CommentItemV2" data-id="c-1">
          <div class="CommentItemV2-meta"><a class="UserLink-link">重复ID</a></div>
          <div class="CommentContent">应被去重</div>
        </div>
      `;
      card1.appendChild(container);
    });

    const card2CommentBtn = Array.from(card2.querySelectorAll('.ContentItem-actions button'))
      .find((b) => b.textContent?.includes('评论'))!;
    const modalCloseClick = vi.fn();
    card2CommentBtn.addEventListener('click', () => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      const closeBtn = document.createElement('button');
      closeBtn.className = 'Modal-closeButton';
      closeBtn.addEventListener('click', () => {
        modalCloseClick();
        dialog.remove();
      });
      dialog.appendChild(closeBtn);
      const list = document.createElement('div');
      list.className = 'CommentListV2';
      for (let i = 1; i <= 45; i += 1) {
        const item = document.createElement('div');
        item.setAttribute('data-id', `mc-${i}`);
        item.innerHTML = `<a class="UserLink-link">用户${i}</a><div class="CommentContent">弹窗评论 ${i}</div>`;
        list.appendChild(item);
      }
      dialog.appendChild(list);
      document.body.appendChild(dialog);
    });

    document.body.append(card1, card2);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    adapter.loadComments('9301');
    adapter.scanNow();
    expect(latest.find((p) => p.id === '9301')?.comments).toEqual([
      {
        id: 'c-1',
        author: '评论者甲',
        body: '很赞的分析',
        likes: 12,
        publishedAt: '2026-11-29',
      },
    ]);

    // Switching to card2 loads modal comments and caps at 40
    adapter.loadComments('9302');
    adapter.scanNow();
    const post2Comments = latest.find((p) => p.id === '9302')?.comments ?? [];
    expect(post2Comments).toHaveLength(40);
    expect(post2Comments[0]?.id).toBe('mc-1');

    // Switching back to card1 closes open modal
    adapter.loadComments('9301');
    expect(modalCloseClick).toHaveBeenCalledTimes(1);

    stop();
  });

  it('discovers tabs skipping AppHeader logo, guards pendingTabSwitch against stale DOM, and rate-limits loadMore', () => {
    const header = document.createElement('header');
    header.className = 'AppHeader';
    const logoLink = document.createElement('a');
    logoLink.href = '/';
    logoLink.textContent = '知乎';
    const logoClick = vi.fn((e: Event) => e.preventDefault());
    logoLink.addEventListener('click', logoClick);
    header.appendChild(logoLink);

    const nav = document.createElement('nav');
    nav.className = 'TopstoryTabs';
    const recTab = document.createElement('a');
    recTab.className = 'TopstoryTabs-link is-active';
    recTab.href = '/';
    recTab.textContent = '推荐';
    const recClick = vi.fn((e: Event) => e.preventDefault());
    recTab.addEventListener('click', recClick);

    const hotTab = document.createElement('a');
    hotTab.className = 'TopstoryTabs-link';
    hotTab.href = '/hot';
    hotTab.textContent = '热榜';
    const hotClick = vi.fn((e: Event) => e.preventDefault());
    hotTab.addEventListener('click', hotClick);

    nav.append(recTab, hotTab);
    document.body.append(header, nav);

    const oldCard = createZhihuRecommendCard({
      id: '9401',
      title: '推荐旧贴',
      author: '作者',
      bodyText: '旧内容',
      votesText: '赞同 5',
      commentsText: '0 条评论',
    });
    document.body.appendChild(oldCard);

    const scrollToSpy = vi.fn();
    const scrollBySpy = vi.fn();
    vi.stubGlobal('scrollTo', scrollToSpy);
    vi.stubGlobal('scrollBy', scrollBySpy);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(adapter.getTabs().map((t) => t.key)).toEqual(['recommend', 'hot', 'follow']);
    expect(latest.map((p) => p.id)).toEqual(['9401']);

    // Switch to hot while oldCard is still in DOM and is-active hasn't flipped yet
    adapter.switchTab('hot');
    expect(hotClick).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 });
    expect(adapter.getActiveTabKey()).toBe('hot');
    expect(latest).toEqual([]);

    // Premature scanNow must NOT emit old recommend card into hot tab
    adapter.scanNow();
    expect(adapter.getActiveTabKey()).toBe('hot');
    expect(latest).toEqual([]);

    // Once DOM updates to hot tab card, it ingests cleanly
    oldCard.remove();
    recTab.classList.remove('is-active');
    hotTab.classList.add('is-active');
    const hotCard = createZhihuHotCard({
      href: 'https://www.zhihu.com/question/9402',
      title: '热榜新贴',
      excerpt: '热榜摘要',
      heat: '999 万热度',
    });
    document.body.appendChild(hotCard);
    adapter.scanNow();
    expect(latest.map((p) => p.id)).toEqual(['question-9402']);

    // Switching back to recommend clicks TopstoryTabs-link, never AppHeader logo
    adapter.switchTab('recommend');
    expect(recClick).toHaveBeenCalledTimes(1);
    expect(logoClick).not.toHaveBeenCalled();

    // loadMore cooldown
    adapter.loadMore();
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);

    stop();
  });

  it('mutes videos in collapsed mode, restores in visible mode, and cleans up on stop', () => {
    const card = createZhihuRecommendCard({
      id: '9501',
      title: '视频卡片测试',
      author: '视频作者',
      bodyText: '包含原生视频',
      votesText: '赞同 10',
      commentsText: '1 条评论',
    });
    const video = document.createElement('video');
    video.muted = false;
    video.autoplay = true;
    video.pause = vi.fn();
    card.appendChild(video);
    document.body.appendChild(card);

    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    expect(video.muted).toBe(true);
    expect(video.autoplay).toBe(false);
    expect(video.pause).toHaveBeenCalledTimes(1);

    adapter.setMediaMode('visible');
    expect(video.muted).toBe(false);
    expect(video.autoplay).toBe(true);

    adapter.scanNow();
    expect(video.muted).toBe(false);
    expect(video.pause).toHaveBeenCalledTimes(1);

    adapter.setMediaMode('collapsed');
    expect(video.muted).toBe(true);
    expect(video.pause).toHaveBeenCalledTimes(2);

    stop();
    expect(video.muted).toBe(false);
    expect(video.autoplay).toBe(true);
  });

  it('guards against HotItem colon excerpts, author badge images, and non-comment modal items', () => {
    const hotCard = createZhihuHotCard({
      href: 'https://www.zhihu.com/question/9601',
      title: '热榜冒号摘要测试',
      excerpt: '官方回应：新版本已进入灰度阶段',
      heat: '680 万热度',
    });

    const answerCard = createZhihuRecommendCard({
      id: '9602',
      title: '无图纯文字回答',
      author: '认证作者',
      bodyText: '这是一段没有正文的纯文字回答',
      votesText: '赞同 12',
      commentsText: '3 条评论',
    });
    const authorInfo = document.createElement('div');
    authorInfo.className = 'AuthorInfo';
    const badgeImg = document.createElement('img');
    badgeImg.src = 'https://pic1.zhimg.com/badge-verified.png';
    authorInfo.appendChild(badgeImg);
    answerCard.prepend(authorInfo);

    const svgPlaceholder = document.createElement('img');
    svgPlaceholder.src = 'data:image/svg+xml;utf8,<svg></svg>';
    answerCard.querySelector('.RichContent-inner')?.appendChild(svgPlaceholder);

    const bookmarkModal = document.createElement('div');
    bookmarkModal.setAttribute('role', 'dialog');
    bookmarkModal.innerHTML = `
      <div class="Favlists-item" data-id="fav-1">
        <span class="Favlists-title">默认收藏夹</span>
      </div>
    `;

    document.body.append(hotCard, answerCard, bookmarkModal);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    const parsedHot = latest.find((p) => p.id === 'question-9601');
    expect(parsedHot?.author.name).toBe('知乎热榜');
    expect(parsedHot?.body).toBe('官方回应：新版本已进入灰度阶段');

    const parsedAnswer = latest.find((p) => p.id === '9602');
    expect(parsedAnswer?.media).toBeUndefined();

    adapter.loadComments('9602');
    adapter.scanNow();
    const afterModalScan = latest.find((p) => p.id === '9602');
    expect(afterModalScan?.comments).toBeUndefined();

    stop();
  });

  it('skips emitPosts on unchanged scanNow, reuses references, and checks expand state without DOM queries', () => {
    const card = createZhihuRecommendCard({
      id: '9701',
      title: '稳定卡片',
      author: '作者',
      bodyText: '内容不变',
      votesText: '赞同 50',
      commentsText: '2 条评论',
      expandable: true,
    });
    document.body.appendChild(card);

    const adapter = new ZhihuAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const firstSnapshot = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(firstSnapshot[0]).toMatchObject({
      id: '9701',
      canExpand: true,
      isExpanded: false,
      canNativeAction: true,
    });

    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(1);

    const querySpy = vi.spyOn(document, 'querySelectorAll');
    expect(adapter.canExpandPost('9701')).toBe(true);
    expect(adapter.isPostExpanded('9701')).toBe(false);
    expect(querySpy).not.toHaveBeenCalled();
    querySpy.mockRestore();

    const card2 = createZhihuRecommendCard({
      id: '9702',
      title: '新增卡片',
      author: '作者2',
      bodyText: '新增内容',
      votesText: '赞同 10',
      commentsText: '0 条评论',
    });
    document.body.appendChild(card2);
    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const secondSnapshot = onUpdate.mock.calls[1]?.[0] as UnifiedPost[];
    expect(secondSnapshot[0]).toBe(firstSnapshot[0]);

    stop();
  });

  it('verifies card identity in findLiveCard when DOM nodes are recycled and supports setPaused', async () => {
    const recycledCard = createZhihuRecommendCard({
      id: '9801',
      title: '原始卡片 9801',
      author: '作者',
      bodyText: '正文',
      votesText: '赞同 10',
      commentsText: '1 条评论',
    });
    const wrongLike = vi.fn();
    recycledCard.querySelector('.VoteButton--up')!.addEventListener('click', wrongLike);
    document.body.appendChild(recycledCard);

    const adapter = new ZhihuAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    // Simulate Zhihu recycling the same DOM element for another answer without scanNow having run yet
    recycledCard.setAttribute('data-zop', JSON.stringify({ itemId: '9899' }));
    const trueCard = createZhihuRecommendCard({
      id: '9801',
      title: '真正卡片 9801',
      author: '作者',
      bodyText: '正文',
      votesText: '赞同 10',
      commentsText: '1 条评论',
    });
    const trueLike = vi.fn();
    trueCard.querySelector('.VoteButton--up')!.addEventListener('click', trueLike);
    document.body.appendChild(trueCard);

    adapter.triggerAction('9801', 'like');
    expect(wrongLike).not.toHaveBeenCalled();
    expect(trueLike).toHaveBeenCalledTimes(1);

    // setPaused suppresses MutationObserver scans until resumed
    const callsBeforePause = onUpdate.mock.calls.length;
    adapter.setPaused(true);
    const pausedCard = createZhihuRecommendCard({
      id: '9802',
      title: '暂停期间新增',
      author: '作者',
      bodyText: '暂不扫描',
      votesText: '赞同 1',
      commentsText: '0 条评论',
    });
    document.body.appendChild(pausedCard);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(callsBeforePause);

    adapter.setPaused(false);
    await new Promise((resolve) => setTimeout(resolve, 280));
    expect(onUpdate.mock.calls.length).toBeGreaterThan(callsBeforePause);
    const latest = onUpdate.mock.calls[onUpdate.mock.calls.length - 1]?.[0] as UnifiedPost[];
    expect(latest.some((p) => p.id === '9802')).toBe(true);

    stop();
  });

  it('discovers 关注/推荐/热榜 inside redesigned AppHeader (skipping Zhihu logo) and clicks in-place without location.assign', () => {
    const header = document.createElement('header');
    header.className = 'AppHeader';

    const logoLink = document.createElement('a');
    logoLink.href = '//www.zhihu.com';
    logoLink.innerHTML = '<svg class="ZhihuLogo"></svg><span>知乎</span>';
    const logoClick = vi.fn((e: Event) => e.preventDefault());
    logoLink.addEventListener('click', logoClick);

    const followLink = document.createElement('a');
    followLink.href = '//www.zhihu.com/follow';
    followLink.textContent = '关注';
    const followClick = vi.fn((e: Event) => e.preventDefault());
    followLink.addEventListener('click', followClick);

    const recommendLink = document.createElement('a');
    recommendLink.href = '//www.zhihu.com/';
    recommendLink.className = 'is-active';
    recommendLink.textContent = '推荐';
    const recommendClick = vi.fn((e: Event) => e.preventDefault());
    recommendLink.addEventListener('click', recommendClick);

    const hotLink = document.createElement('a');
    hotLink.href = 'https://www.zhihu.com/hot';
    hotLink.textContent = '热榜';
    const hotClick = vi.fn((e: Event) => e.preventDefault());
    hotLink.addEventListener('click', hotClick);

    header.append(logoLink, followLink, recommendLink, hotLink);
    document.body.appendChild(header);

    const assignSpy = vi.fn();
    const fakeWin = Object.create(window) as Window;
    Object.defineProperty(fakeWin, 'location', {
      value: {
        ...window.location,
        pathname: '/',
        assign: assignSpy,
      },
    });
    vi.stubGlobal('scrollTo', vi.fn());

    const adapter = new ZhihuAdapter(document, fakeWin);
    const tabs = adapter.getTabs();
    expect(tabs.map((t) => ({ key: t.key, label: t.label }))).toEqual([
      { key: 'follow', label: '关注' },
      { key: 'recommend', label: '推荐' },
      { key: 'hot', label: '热榜' },
    ]);
    expect(adapter.getActiveTabKey()).toBe('recommend');

    adapter.switchTab('follow');
    expect(followClick).toHaveBeenCalledTimes(1);
    expect(logoClick).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();

    adapter.switchTab('recommend');
    expect(recommendClick).toHaveBeenCalledTimes(1);
    expect(logoClick).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();

    adapter.switchTab('hot');
    expect(hotClick).toHaveBeenCalledTimes(1);
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('expands modern Zhihu collapsed cards (.ContentItem-expandButton and .RichContent.is-collapsed) inline without navigating', () => {
    // Card 1: modern .ContentItem-expandButton
    const card1 = document.createElement('div');
    card1.className = 'Card TopstoryItem';
    card1.setAttribute('data-zop', JSON.stringify({ itemId: '9901', authorName: '作者甲' }));
    card1.innerHTML = `
      <h2 class="ContentItem-title"><a href="/question/100/answer/9901">展开按钮测试一</a></h2>
      <div class="RichContent is-collapsed">
        <div class="RichContent-inner">
          <span class="RichText">这是很短的摘要...</span>
          <button type="button" class="Button ContentItem-expandButton">展开阅读全文</button>
        </div>
      </div>
      <div class="ContentItem-actions">
        <button class="VoteButton VoteButton--up">赞同 12</button>
        <button class="ContentItem-action">3 条评论</button>
      </div>
    `;
    const expandClick1 = vi.fn(() => {
      const rich = card1.querySelector('.RichContent')!;
      rich.classList.remove('is-collapsed');
      card1.querySelector('.RichContent-inner')!.innerHTML =
        '<p>第一段完整回答</p><p>第二段完整回答</p>';
      const collapse = document.createElement('button');
      collapse.className = 'ContentItem-rightButton';
      collapse.textContent = '收起';
      card1.querySelector('.ContentItem-actions')!.appendChild(collapse);
    });
    card1.querySelector('.ContentItem-expandButton')!.addEventListener('click', expandClick1);

    // Card 2: collapsed RichContent with no explicit button (clickable RichContent-inner)
    const card2 = document.createElement('div');
    card2.className = 'Card TopstoryItem';
    card2.setAttribute('data-zop', JSON.stringify({ itemId: '9902', authorName: '作者乙' }));
    card2.innerHTML = `
      <h2 class="ContentItem-title"><a href="/question/200/answer/9902">展开容器测试二</a></h2>
      <div class="RichContent is-collapsed">
        <div class="RichContent-inner"><span class="RichText">折叠摘要内容</span></div>
      </div>
      <div class="ContentItem-actions">
        <button class="VoteButton VoteButton--up">赞同 8</button>
        <button class="ContentItem-action">1 条评论</button>
      </div>
    `;
    const expandClick2 = vi.fn(() => {
      card2.querySelector('.RichContent')!.classList.remove('is-collapsed');
      card2.querySelector('.RichContent-inner')!.innerHTML = '<p>完整展开的正文</p>';
      const collapse = document.createElement('button');
      collapse.className = 'ContentItem-rightButton';
      collapse.textContent = '收起';
      card2.querySelector('.ContentItem-actions')!.appendChild(collapse);
    });
    card2.querySelector('.RichContent')!.addEventListener('click', expandClick2);

    document.body.append(card1, card2);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.find((p) => p.id === '9901')).toMatchObject({
      canExpand: true,
      isExpanded: false,
      body: '这是很短的摘要...',
    });
    expect(latest.find((p) => p.id === '9902')).toMatchObject({
      canExpand: true,
      isExpanded: false,
      body: '折叠摘要内容',
    });

    expect(adapter.expandPost('9901')).toBe(true);
    expect(expandClick1).toHaveBeenCalledTimes(1);
    adapter.scanNow();
    expect(latest.find((p) => p.id === '9901')).toMatchObject({
      canExpand: false,
      isExpanded: true,
      body: '第一段完整回答\n第二段完整回答',
    });

    expect(adapter.expandPost('9902')).toBe(true);
    expect(expandClick2).toHaveBeenCalledTimes(1);
    adapter.scanNow();
    expect(latest.find((p) => p.id === '9902')).toMatchObject({
      canExpand: false,
      isExpanded: true,
      body: '完整展开的正文',
    });

    stop();
  });

  it('parses accurate Zhihu likes and comment counts across zero-width spaces, SVG icons, aria-label, microdata, and open comments', () => {
    // Card A: zero-width spaces + SVG digit + abbreviated button + exact microdata + icon-only comment button
    const cardA = document.createElement('div');
    cardA.className = 'Card TopstoryItem';
    cardA.setAttribute('data-zop', JSON.stringify({ itemId: '9951', authorName: '大圣' }));
    cardA.innerHTML = `
      <div class="ContentItem AnswerItem">
        <meta itemprop="upvoteCount" content="12345" />
        <meta itemprop="commentCount" content="286" />
        <h2 class="ContentItem-title"><a href="/question/500/answer/9951">精确数据测试A</a></h2>
        <div class="RichContent"><div class="RichContent-inner"><p>正文内容A</p></div></div>
        <div class="ContentItem-actions">
          <button class="VoteButton VoteButton--up" aria-label="赞同 1.2 万"><svg><title>1</title></svg>&#8203;赞同 1.2&#8203; 万</button>
          <button class="VoteButton VoteButton--down" aria-label="反对"></button>
          <button class="ContentItem-action" aria-label="评论 286"><svg class="Zi--Comment"></svg>286</button>
        </div>
      </div>
    `;

    // Card B: data-za-extra-module fallback + aria-label-only VoteButton + comment button switching to 收起评论
    const cardB = document.createElement('div');
    cardB.className = 'Card TopstoryItem';
    cardB.setAttribute('data-zop', JSON.stringify({ itemId: '9952', authorName: '测试员' }));
    cardB.innerHTML = `
      <div class="ContentItem AnswerItem" data-za-extra-module='${JSON.stringify({
        card: { content: { upvote_num: 456, comment_num: 78 } },
      })}'>
        <h2 class="ContentItem-title"><a href="/question/501/answer/9952">精确数据测试B</a></h2>
        <div class="RichContent"><div class="RichContent-inner"><p>正文内容B</p></div></div>
        <div class="ContentItem-actions">
          <button class="VoteButton" aria-label="赞同 456"><svg><title>9</title></svg></button>
          <button class="ContentItem-action"><svg class="Zi--ChatBubble"></svg>78</button>
        </div>
      </div>
    `;

    const commentClickA = vi.fn(() => {
      const btn = cardA.querySelector<HTMLElement>('.ContentItem-actions button[aria-label*="评论"]')!;
      btn.setAttribute('aria-label', '收起评论');
      btn.textContent = '收起评论';
    });
    cardA.querySelector('.ContentItem-actions button[aria-label*="评论"]')!.addEventListener('click', commentClickA);

    const voteBtnA = cardA.querySelector<HTMLElement>('.VoteButton--up')!;
    voteBtnA.addEventListener('click', () => {
      voteBtnA.classList.toggle('is-active');
    });

    document.body.append(cardA, cardB);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    expect(latest.find((p) => p.id === '9951')?.metrics).toMatchObject({
      likes: 12345,
      replies: 286,
    });
    expect(latest.find((p) => p.id === '9952')?.metrics).toMatchObject({
      likes: 456,
      replies: 78,
    });

    // Clicking like on abbreviated button updates exact count optimistically and stays 12346 after rescan
    adapter.triggerAction('9951', 'like');
    expect(latest.find((p) => p.id === '9951')).toMatchObject({
      liked: true,
      metrics: { likes: 12346, replies: 286 },
    });
    adapter.scanNow();
    expect(latest.find((p) => p.id === '9951')).toMatchObject({
      liked: true,
      metrics: { likes: 12346, replies: 286 },
    });

    // Clicking comments on icon-only/aria-label button works and preserves total count when text changes to 收起评论
    adapter.loadComments('9951');
    expect(commentClickA).toHaveBeenCalledTimes(1);
    adapter.scanNow();
    expect(latest.find((p) => p.id === '9951')?.metrics.replies).toBe(286);

    stop();
  });
});
