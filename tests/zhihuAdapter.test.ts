import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZhihuAdapter } from '../src/adapters/zhihu';
import type { MediaPeekInfo, UnifiedPost } from '../src/types';

function createZhihuRecommendCard(options: {
  id: string;
  title: string;
  author: string;
  body: string;
  votesText: string;
  commentsText: string;
  imageUrl?: string;
}): HTMLElement {
  const card = document.createElement('div');
  card.className = 'Card TopstoryItem';
  card.setAttribute('data-zop', JSON.stringify({ itemId: options.id }));

  const titleEl = document.createElement('h2');
  titleEl.className = 'ContentItem-title';
  const titleLink = document.createElement('a');
  titleLink.href = `/question/12345/answer/${options.id}`;
  titleLink.textContent = options.title;
  titleEl.appendChild(titleLink);
  card.appendChild(titleEl);

  const authorEl = document.createElement('span');
  authorEl.className = 'AuthorInfo-name';
  authorEl.textContent = options.author;
  card.appendChild(authorEl);

  const rich = document.createElement('div');
  rich.className = 'RichContent-inner';
  rich.textContent = options.body;

  if (options.imageUrl) {
    const figure = document.createElement('figure');
    const img = document.createElement('img');
    img.setAttribute('data-actualsrc', options.imageUrl);
    img.alt = 'Diagram';
    figure.appendChild(img);
    rich.appendChild(figure);
  }
  card.appendChild(rich);

  const actions = document.createElement('div');
  actions.className = 'ContentItem-actions';

  const voteBtn = document.createElement('button');
  voteBtn.className = 'VoteButton VoteButton--up';
  voteBtn.textContent = options.votesText;
  actions.appendChild(voteBtn);

  const commentBtn = document.createElement('button');
  commentBtn.className = 'ContentItem-action';
  commentBtn.textContent = options.commentsText;
  actions.appendChild(commentBtn);

  const moreBtn = document.createElement('button');
  moreBtn.className = 'ContentItem-more';
  moreBtn.textContent = '阅读全文';
  card.appendChild(moreBtn);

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

describe('ZhihuAdapter (Mode A css-skin)', () => {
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

  it('matches www.zhihu.com HTTPS URLs only (excludes zhuanlan)', () => {
    const adapter = new ZhihuAdapter(document, window);
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(true);
    expect(adapter.matches(new URL('https://zhuanlan.zhihu.com/p/123'))).toBe(false);
    expect(adapter.matches(new URL('https://x.com/home'))).toBe(false);
    expect(adapter.matches(new URL('http://www.zhihu.com/'))).toBe(false);
  });

  it('extracts recommend and hot-list items, mounts/unmounts host CSS cleanly', () => {
    const recommendCard = createZhihuRecommendCard({
      id: '9001',
      title: '如何优雅地写浏览器插件？',
      author: '程序员小张',
      body: '优先使用 Shadow DOM 隔离样式，并坚持零接口原则。',
      votesText: '赞同 1.2K',
      commentsText: '48 条评论',
      imageUrl: 'https://picx.zhimg.com/v2-sample.png',
    });
    const hotCard = createZhihuHotCard({
      href: 'https://www.zhihu.com/question/88888',
      title: '2026 前端工程化有哪些新趋势？',
      excerpt: '轻量打包与原生活性 DOM 交互回归主流。',
      heat: '1280 万热度',
    });
    document.body.append(recommendCard, hotCard);

    const adapter = new ZhihuAdapter(document, window);
    let latest: UnifiedPost[] = [];
    const stop = adapter.start((posts) => {
      latest = posts;
    });

    const hostStyle = document.getElementById('deskcamo-zhihu-host-style');
    expect(hostStyle).not.toBeNull();
    expect(hostStyle?.textContent).toContain('html[data-deskcamo-site="zhihu"][data-deskcamo-active="true"]');

    expect(latest).toHaveLength(2);
    expect(latest[0]).toMatchObject({
      id: '9001',
      platform: 'zhihu',
      title: '如何优雅地写浏览器插件？',
      author: { name: '程序员小张' },
      metrics: { likes: 1200, replies: 48 },
    });
    expect(latest[0]?.media?.[0]?.url).toBe('https://picx.zhimg.com/v2-sample.png');

    expect(latest[1]?.title).toBe('2026 前端工程化有哪些新趋势？');
    expect(latest[1]?.metrics.heat).toBe('1280 万热度');

    // Media collapse tagging + hover peek emission
    const figure = recommendCard.querySelector('figure')!;
    expect(figure.getAttribute('data-deskcamo-media-src')).toBe(
      'https://picx.zhimg.com/v2-sample.png',
    );
    const hoverEvents: Array<MediaPeekInfo | null> = [];
    const unsubHover = adapter.onMediaHover((media) => hoverEvents.push(media));
    figure.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(hoverEvents[0]).toMatchObject({
      url: 'https://picx.zhimg.com/v2-sample.png',
      type: 'image',
    });
    figure.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect(hoverEvents[1]).toBeNull();
    unsubHover();

    stop();
    expect(document.getElementById('deskcamo-zhihu-host-style')).toBeNull();
    expect(figure.getAttribute('data-deskcamo-media-src')).toBeNull();
  });

  it('discovers Zhihu tabs, switches tabs via .click(), filters, selects, and expands', () => {
    const nav = document.createElement('nav');
    const recLink = document.createElement('a');
    recLink.className = 'TopstoryTabs-link is-active';
    recLink.href = '/';
    recLink.textContent = '推荐';
    recLink.addEventListener('click', (e) => e.preventDefault());

    const hotLink = document.createElement('a');
    hotLink.className = 'TopstoryTabs-link';
    hotLink.href = '/hot';
    hotLink.textContent = '热榜';
    const hotClick = vi.fn((e: Event) => e.preventDefault());
    hotLink.addEventListener('click', hotClick);

    nav.append(recLink, hotLink);
    document.body.appendChild(nav);

    const card1 = createZhihuRecommendCard({
      id: '9101',
      title: 'TypeScript 类型体操实战',
      author: 'TS 玩家',
      body: '深入理解条件类型与 infer。',
      votesText: '赞同 300',
      commentsText: '12 条评论',
    });
    const card2 = createZhihuRecommendCard({
      id: '9102',
      title: '周末露营装备清单',
      author: '户外达人',
      body: '轻量帐篷和咖啡壶推荐。',
      votesText: '赞同 25',
      commentsText: '3 条评论',
    });
    const moreClick = vi.fn();
    card1.querySelector('.ContentItem-more')!.addEventListener('click', moreClick);
    document.body.append(card1, card2);

    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    const tabs = adapter.getTabs();
    expect(tabs.map((t) => t.key)).toEqual(['recommend', 'hot', 'follow']);
    expect(adapter.getActiveTabKey()).toBe('recommend');

    adapter.switchTab('hot');
    expect(hotClick).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('hot');

    adapter.setFilterState({
      query: 'typescript',
      minLikes: 100,
      selectedPostId: '9101',
    });
    expect(card1.hasAttribute('data-deskcamo-filtered-out')).toBe(false);
    expect(card1.getAttribute('data-deskcamo-selected')).toBe('true');
    expect(card2.getAttribute('data-deskcamo-filtered-out')).toBe('true');

    expect(adapter.expandPost('9101')).toBe(true);
    expect(moreClick).toHaveBeenCalledTimes(1);

    stop();
  });

  it('skips AppHeader home logo when discovering and switching to recommend tab', () => {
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
    recTab.className = 'TopstoryTabs-link';
    recTab.href = '/';
    recTab.textContent = '推荐';
    const recClick = vi.fn((e: Event) => e.preventDefault());
    recTab.addEventListener('click', recClick);
    nav.appendChild(recTab);

    document.body.append(header, nav);

    const adapter = new ZhihuAdapter(document, window);
    adapter.getTabs();
    adapter.switchTab('recommend');

    expect(recClick).toHaveBeenCalledTimes(1);
    expect(logoClick).not.toHaveBeenCalled();
  });

  it('mutes videos in collapsed mode, restores in visible mode, and cleans up on stop', () => {
    const card = createZhihuRecommendCard({
      id: '9201',
      title: '视频卡片测试',
      author: '视频作者',
      body: '包含原生视频',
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

  it('applies structured Cloud Sheet data attributes and removes them on stop', () => {
    const card1 = createZhihuRecommendCard({
      id: '9301',
      title: '结构化列对齐测试',
      author: '作者甲',
      body: '内容详情',
      votesText: '赞同 42',
      commentsText: '7 条评论',
    });
    const card2 = createZhihuHotCard({
      href: 'https://www.zhihu.com/question/9302',
      title: '热榜条目测试',
      excerpt: '热榜摘要',
      heat: '880 万热度',
    });
    document.body.append(card1, card2);

    const adapter = new ZhihuAdapter(document, window);
    const stop = adapter.start(() => {});

    adapter.setFilterState({
      bookmarkedIds: new Set(['9301']),
      readPostIds: new Set(['question-9302']),
      selectedPostId: '9301',
    });

    expect(card1.getAttribute('data-deskcamo-row')).toBe('01');
    expect(card1.getAttribute('data-deskcamo-tab')).toBe('推荐');
    expect(card1.getAttribute('data-deskcamo-metrics-status')).toBe('L:42 R:7 · ★ Saved');
    expect(card1.querySelector('.ContentItem-title')?.getAttribute('data-deskcamo-cat')).toBe('推荐');

    expect(card2.getAttribute('data-deskcamo-row')).toBe('02');
    expect(card2.getAttribute('data-deskcamo-tab')).toBe('热榜');
    expect(card2.getAttribute('data-deskcamo-metrics-status')).toBe('880 万热度 · Read');
    expect(card2.querySelector('.HotItem-title')?.getAttribute('data-deskcamo-cat')).toBe('热榜');

    stop();
    expect(card1.hasAttribute('data-deskcamo-row')).toBe(false);
    expect(card1.hasAttribute('data-deskcamo-tab')).toBe(false);
    expect(card1.hasAttribute('data-deskcamo-metrics-status')).toBe(false);
    expect(card1.querySelector('.ContentItem-title')?.hasAttribute('data-deskcamo-cat')).toBe(false);
    expect(card2.hasAttribute('data-deskcamo-row')).toBe(false);
    expect(card2.hasAttribute('data-deskcamo-metrics-status')).toBe(false);
    expect(card2.querySelector('.HotItem-title')?.hasAttribute('data-deskcamo-cat')).toBe(false);
  });
});
