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

  it('matches www.zhihu.com and zhuanlan.zhihu.com HTTPS URLs only', () => {
    const adapter = new ZhihuAdapter(document, window);
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(true);
    expect(adapter.matches(new URL('https://zhuanlan.zhihu.com/p/123'))).toBe(true);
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
});
