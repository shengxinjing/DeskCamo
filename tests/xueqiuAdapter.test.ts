import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XueqiuAdapter } from '../src/adapters/xueqiu';
import type { SiteTab, UnifiedPost } from '../src/types';

function setWindowUrl(urlStr: string): {
  assignSpy: ReturnType<typeof vi.fn>;
  openSpy: ReturnType<typeof vi.fn>;
} {
  const url = new URL(urlStr);
  const assignSpy = vi.fn();
  const openSpy = vi.fn();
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
      assign: assignSpy,
    },
  });
  Object.defineProperty(window, 'open', {
    configurable: true,
    value: openSpy,
  });
  return { assignSpy, openSpy };
}

function hasHostStyle(): boolean {
  const hasAdopted =
    Array.isArray(document.adoptedStyleSheets) &&
    document.adoptedStyleSheets.length > 0;
  return hasAdopted || document.getElementById('deskcamo-xueqiu-host-style') !== null;
}

describe('XueqiuAdapter (dom-observer-overlay)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    setWindowUrl('https://xueqiu.com/');
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(window, 'scrollBy', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    setWindowUrl('https://xueqiu.com/');
  });

  it('matches xueqiu.com and www.xueqiu.com HTTPS URLs only, and manages host style + VideoMuteGuard', () => {
    const video = document.createElement('video');
    video.muted = false;
    video.autoplay = true;
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});
    document.body.appendChild(video);

    const adapter = new XueqiuAdapter(document, window);
    expect(adapter.id).toBe('xueqiu');
    expect(adapter.displayName).toBe('xueqiu.com');
    expect(adapter.mode).toBe('dom-observer-overlay');

    expect(adapter.matches(new URL('https://xueqiu.com/'))).toBe(true);
    expect(adapter.matches(new URL('https://www.xueqiu.com/S/SH600519'))).toBe(false);
    expect(adapter.matches(new URL('http://xueqiu.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://sub.xueqiu.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(false);

    const stop = adapter.start(vi.fn());
    expect(hasHostStyle()).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.autoplay).toBe(false);
    expect(pauseSpy).toHaveBeenCalled();

    adapter.setPaused(true);
    expect(hasHostStyle()).toBe(false);
    expect(video.muted).toBe(false);
    expect(video.autoplay).toBe(true);

    adapter.setPaused(false);
    expect(hasHostStyle()).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.autoplay).toBe(false);

    stop();
    expect(hasHostStyle()).toBe(false);
    expect(video.muted).toBe(false);
    expect(video.autoplay).toBe(true);
  });

  it('extracts CSS Modules hashed timeline items and skips ads/promoted cards', () => {
    document.body.innerHTML = `
      <div class="style_home-timeline_xyz">
        <article class="style_timeline__item_a1b">
          <div class="style_timeline__item__main_lHD">
            <div class="style_timeline__item__info_q1w">
              <a class="style_user-name_Gwq" href="/u/123456">价值投研君</a>
              <a class="style_date-and-source_x9k" data-id="987654321" href="/123456/987654321">
                5小时前 <span class="style_source_s1">来自iPad</span>
              </a>
              <span class="style_timeline__tag_t1">专栏</span>
            </div>
            <h3 class="style_timeline__item__title_tt1">三季报现金流分析</h3>
            <div class="style_timeline__item__content_p2q">
              <div class="style_content--description_d1">
                <p>自由现金流同比增长 18%，经营稳健。</p>
                <p style="display:none">来源：雪球App</p>
              </div>
            </div>
            <div class="style_timeline__item__ft_z3w">
              <div class="style_timeline__item__control_c1">
                <a class="style_control-item_1"><span>转发</span></a>
                <a class="style_replay-count_2"><span>14</span></a>
                <a class="style_like_3"><span>68</span></a>
                <a class="style_favorite_4"><span>收藏</span></a>
              </div>
            </div>
          </div>
        </article>
        <div class="style_timeline__item_ad1 style_timeline__item--ad_x9">
          <div class="style_timeline__item__content_p2q">广告内容1</div>
        </div>
        <div class="style_timeline__item_ad2" data-ad="1">
          <div class="style_timeline__item__content_p2q">广告内容2</div>
        </div>
        <div class="style_timeline__item_ad3">
          <div class="style_timeline__item__info_q1w">
            <a class="style_user-name_Gwq" href="/u/99">推广号</a>
            <span class="style_badge_b1">推广</span>
          </div>
          <div class="style_timeline__item__content_p2q">推广内容3</div>
        </div>
      </div>
    `;

    let latestPosts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });

    expect(latestPosts).toHaveLength(1);
    const post = latestPosts[0]!;
    expect(post.id).toBe('xq-987654321');
    expect(post.platform).toBe('xueqiu');
    expect(post.author.name).toBe('价值投研君');
    expect(post.publishedAt).toBe('5小时前');
    expect(post.title).toBe('三季报现金流分析');
    expect(post.body).toBe('自由现金流同比增长 18%，经营稳健。');
    expect(post.body).not.toContain('来源：雪球App');
    expect(post.url).toBe('https://xueqiu.com/123456/987654321');
    expect(post.tags).toEqual(['专栏']);
    expect(post.metrics).toEqual({ likes: 68, replies: 14 });
    expect(post.canNativeAction).toBe(true);
    stop();
  });

  it('isolates forwarded block from main author/timestamp/footer, extracts stock tags, and filters media', () => {
    document.body.innerHTML = `
      <div class="style_timeline__item_f1">
        <div class="style_timeline__item__info_i1">
          <img class="style_avatar_av1" src="https://xavatar.imedao.com/avatar1.jpg" />
          <img class="style_user-auth_au1" src="https://assets.imedao.com/auth.png" />
          <a class="style_user-name_u1" href="/S/SH600519">贵州茅台官号</a>
          <a class="style_date-and-source_ds1" data-id="555001" href="/10001/555001">2小时前</a>
        </div>
        <div class="style_timeline__item__content_c1">
          <div class="style_content--description_cd1">
            转发评论：关注 <a href="/S/SH600519">$贵州茅台(SH600519)$</a> 与 $腾讯控股(00700)$ 的分红节奏。
            <img class="style_emoji_em1" src="https://assets.imedao.com/face/smile.png" alt="smile" />
            <img src="data:image/svg+xml,<svg></svg>" />
            <img data-original="https://xqimg.imedao.com/chart-main.png" src="https://xqimg.imedao.com/thumb.png" alt="财报图表" />
            <img src="https://xqimg.imedao.com/chart-main.png" alt="重复图" />
          </div>
        </div>
        <div class="style_timeline__item__forward_fw1">
          <a class="style_user-name_u1" href="/u/8888">原帖大V</a>
          <a class="style_date-and-source_ds1" data-id="444001" href="/8888/444001">昨天</a>
          <div class="style_timeline__item__forward__content_fc1">
            原帖观点：<a href="/S/AAPL">$苹果(AAPL)$</a> 现金流充沛。
            <img data-src="https://xqimg.imedao.com/forward-chart.png" alt="引用图" />
          </div>
          <div class="style_timeline__item__ft_ft1">
            <a class="style_like_l1"><span>999</span></a>
          </div>
        </div>
        <div class="style_timeline__item__comment_cm1">
          <img src="https://xqimg.imedao.com/comment-only.png" />
        </div>
        <div class="style_timeline__item__ft_ft1">
          <div class="style_timeline__item__control_ctrl1">
            <a><span>转发</span></a>
            <a><span>3</span></a>
            <a><span>12</span></a>
            <a class="item__min"><span>收藏</span></a>
          </div>
        </div>
      </div>
    `;

    let posts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const stop = adapter.start((next) => {
      posts = next;
    });

    expect(posts).toHaveLength(1);
    const post = posts[0]!;
    expect(post.id).toBe('xq-555001');
    expect(post.author.name).toBe('贵州茅台官号');
    expect(post.author.handle).toBe('$SH600519');
    expect(post.publishedAt).toBe('2小时前');
    expect(post.url).toBe('https://xueqiu.com/10001/555001');
    expect(post.body).toContain('转发评论：关注 $贵州茅台(SH600519)$ 与 $腾讯控股(00700)$ 的分红节奏。');
    expect(post.body).toContain('> @原帖大V: 原帖观点：$苹果(AAPL)$ 现金流充沛。');
    expect(post.metrics.likes).toBe(12);
    expect(post.metrics.replies).toBe(3);
    expect(post.tags).toEqual([
      '$贵州茅台(SH600519)$',
      '$苹果(AAPL)$',
      '$腾讯控股(00700)$',
    ]);
    expect(post.media).toEqual([
      {
        type: 'image',
        url: 'https://xqimg.imedao.com/chart-main.png',
        alt: '财报图表',
      },
      {
        type: 'image',
        url: 'https://xqimg.imedao.com/forward-chart.png',
        alt: '引用图',
      },
    ]);
    stop();
  });

  it('supports positional + semantic footer buttons and triggers like, bookmark, and open actions', () => {
    vi.useFakeTimers();
    const { openSpy } = setWindowUrl('https://xueqiu.com/');

    document.body.innerHTML = `
      <article class="style_timeline__item_act1">
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1" href="/u/202">测试作者</a>
          <a class="style_date-and-source_ds1" data-id="777888" href="/202/777888">10分钟前</a>
        </div>
        <div class="style_timeline__item__content_c1">
          <div class="style_content--description_cd1">测试点赞与收藏按钮交互。</div>
        </div>
        <div class="style_timeline__item__ft_ft1">
          <div class="style_timeline__item__control_ctrl1">
            <a><span>转发</span></a>
            <a><span>2</span></a>
            <a><span>5</span></a>
            <a class="item__min"><span>收藏</span></a>
            <a><span>举报</span></a>
          </div>
        </div>
      </article>
    `;

    const controls = document.querySelectorAll<HTMLAnchorElement>(
      '.style_timeline__item__control_ctrl1 a',
    );
    const likeAnchor = controls[2]!;
    const favAnchor = controls[3]!;

    likeAnchor.addEventListener('click', () => {
      const liked = likeAnchor.classList.toggle('style_liked_1');
      likeAnchor.innerHTML = `<span>${liked ? '6' : '5'}</span>`;
    });
    favAnchor.addEventListener('click', () => {
      const fav = favAnchor.classList.toggle('style_collected_1');
      favAnchor.innerHTML = `<span>${fav ? '已收藏' : '收藏'}</span>`;
    });

    let latestPosts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const stop = adapter.start((posts) => {
      latestPosts = posts;
    });

    expect(latestPosts[0]!.metrics).toEqual({ replies: 2, likes: 5 });
    expect(adapter.isPostLiked('xq-777888')).toBe(false);
    expect(adapter.isPostBookmarked('xq-777888')).toBe(false);

    adapter.triggerAction('xq-777888', 'like');
    expect(adapter.isPostLiked('xq-777888')).toBe(true);
    expect(latestPosts[0]!.metrics.likes).toBe(6);

    vi.advanceTimersByTime(300);
    expect(latestPosts[0]!.liked).toBe(true);
    expect(latestPosts[0]!.metrics.likes).toBe(6);

    adapter.triggerAction('xq-777888', 'bookmark');
    expect(adapter.isPostBookmarked('xq-777888')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(latestPosts[0]!.bookmarked).toBe(true);

    adapter.triggerAction('xq-777888', 'open');
    expect(openSpy).toHaveBeenCalledWith(
      'https://xueqiu.com/202/777888',
      '_blank',
      'noopener,noreferrer',
    );
    stop();
  });

  it('supports in-place expandPost/collapsePost and loadComments with nested replies', () => {
    vi.useFakeTimers();

    document.body.innerHTML = `
      <div class="style_timeline__item_exp1">
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1" href="/u/303">长文作者</a>
          <a class="style_date-and-source_ds1" data-id="303001" href="/303/303001">1小时前</a>
        </div>
        <div class="style_timeline__item__content_c1">
          <div class="style_content--description_cd1">摘要文本...</div>
          <div class="style_content--detail_dt1" style="display:none">完整深度长文第一段。\n完整深度长文第二段。</div>
          <a class="style_timeline__expand__control_ex1">展开</a>
          <a class="style_timeline__unfold__control_uf1" style="display:none">收起</a>
        </div>
        <div class="style_timeline__item__ft_ft1">
          <div class="style_timeline__item__control_ctrl1">
            <a><span>转发</span></a>
            <a class="style_replay-count_rc1"><span>2</span></a>
            <a class="style_like_lk1"><span>10</span></a>
            <a class="style_favorite_fv1"><span>收藏</span></a>
          </div>
        </div>
      </div>
    `;

    const card = document.querySelector<HTMLElement>('.style_timeline__item_exp1')!;
    const descEl = card.querySelector<HTMLElement>('.style_content--description_cd1')!;
    const detailEl = card.querySelector<HTMLElement>('.style_content--detail_dt1')!;
    const expandBtn = card.querySelector<HTMLElement>('.style_timeline__expand__control_ex1')!;
    const collapseBtn = card.querySelector<HTMLElement>('.style_timeline__unfold__control_uf1')!;
    const commentBtn = card.querySelector<HTMLElement>('.style_replay-count_rc1')!;

    expandBtn.addEventListener('click', () => {
      descEl.style.display = 'none';
      detailEl.style.display = 'block';
      expandBtn.style.display = 'none';
      collapseBtn.style.display = 'inline';
    });
    collapseBtn.addEventListener('click', () => {
      descEl.style.display = 'block';
      detailEl.style.display = 'none';
      expandBtn.style.display = 'inline';
      collapseBtn.style.display = 'none';
    });

    const commentClickSpy = vi.fn(() => {
      const commentBox = document.createElement('div');
      commentBox.className = 'style_timeline__item__comment_cm1';
      commentBox.innerHTML = `
        <div class="style_comment__item_ci1" data-id="c-1">
          <a class="style_user-name_u1">路人甲</a>
          <div class="style_comment__item__content_cc1">写得很透彻</div>
          <span class="style_comment__item__time_ct1">30分钟前</span>
          <span class="style_comment__item__like_cl1">4</span>
          <div class="style_reply__list_rl1">
            <div class="style_reply__item_ri1" data-id="r-1">
              <a class="style_user-name_u1">长文作者</a>
              <div class="style_reply__item__content_rc1">感谢支持</div>
              <span class="style_reply__item__time_ct1">10分钟前</span>
            </div>
          </div>
        </div>
      `;
      card.appendChild(commentBox);
    });
    commentBtn.addEventListener('click', commentClickSpy);

    let posts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const stop = adapter.start((next) => {
      posts = next;
    });

    expect(adapter.canExpandPost('xq-303001')).toBe(true);
    expect(adapter.isPostExpanded('xq-303001')).toBe(false);
    expect(posts[0]!.body).toBe('摘要文本...');

    expect(adapter.expandPost('xq-303001')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(adapter.canExpandPost('xq-303001')).toBe(false);
    expect(adapter.isPostExpanded('xq-303001')).toBe(true);
    expect(posts[0]!.body).toContain('完整深度长文第一段');

    expect(adapter.collapsePost('xq-303001')).toBe(true);
    vi.advanceTimersByTime(300);
    expect(adapter.canExpandPost('xq-303001')).toBe(true);
    expect(adapter.isPostExpanded('xq-303001')).toBe(false);
    expect(posts[0]!.body).toBe('摘要文本...');

    adapter.loadComments('xq-303001');
    vi.advanceTimersByTime(200);
    expect(commentClickSpy).toHaveBeenCalledTimes(1);
    expect(posts[0]!.comments).toHaveLength(2);
    expect(posts[0]!.comments![0]).toMatchObject({
      id: 'c-1',
      author: '路人甲',
      body: '写得很透彻',
      publishedAt: '30分钟前',
      likes: 4,
    });
    // Parent comment body must not absorb nested reply text.
    expect(posts[0]!.comments![0]!.body).not.toContain('感谢支持');
    expect(posts[0]!.comments![1]).toMatchObject({
      id: 'r-1',
      author: '长文作者',
      body: '↳ 感谢支持',
      publishedAt: '10分钟前',
    });

    // Second call when comments already exist should not click native button again.
    adapter.loadComments('xq-303001');
    expect(commentClickSpy).toHaveBeenCalledTimes(1);
    stop();
  });

  it('parses article detail page, caps comments at 60, provides contextual tabs, and switches home', () => {
    const { assignSpy } = setWindowUrl('https://xueqiu.com/9502031395/355593874');

    const commentItemsHtml = Array.from({ length: 65 }, (_, idx) => {
      return `
        <div class="comment__item" data-id="art-c-${idx + 1}">
          <a class="user-name">评论者${idx + 1}</a>
          <div class="comment__item__content">第 ${idx + 1} 条评论</div>
          <span class="comment__item__like">${idx}</span>
        </div>
      `;
    }).join('');

    document.body.innerHTML = `
      <div class="article__container">
        <div class="article__author">
          <a class="name" href="/u/9502031395">段永平观察</a>
        </div>
        <article class="article__bd">
          <h1 class="article__bd__title">商业模式与护城河思考</h1>
          <div class="article__bd__from">2026-11-28 09:30 <span class="source">来自雪球</span></div>
          <div class="article__bd__detail">
            <p>好生意的核心在于长期自由现金流与 <a href="/S/SH600519">$贵州茅台(SH600519)$</a> 的品牌壁垒。</p>
            <p>第二段补充说明。</p>
            <p style="display:none">来源：雪球App</p>
          </div>
        </article>
        <div class="article__ft">
          <a class="article__like is-active"><span>已赞 120</span></a>
          <a class="article__comment"><span>88</span></a>
          <a class="article__favorite"><span>收藏</span></a>
        </div>
      </div>
      <div class="comment__list">
        ${commentItemsHtml}
      </div>
    `;

    let posts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const tabs = adapter.getTabs();
    expect(tabs).toEqual([
      { key: 'article', label: '正文详情', kind: 'feed' },
      { key: 'home', label: '雪球首页', kind: 'feed' },
    ]);
    expect(adapter.getActiveTabKey()).toBe('article');

    const stop = adapter.start((next) => {
      posts = next;
    });

    expect(posts).toHaveLength(1);
    const article = posts[0]!;
    expect(article.id).toBe('xq-355593874');
    expect(article.title).toBe('商业模式与护城河思考');
    expect(article.author.name).toBe('段永平观察');
    expect(article.publishedAt).toBe('2026-11-28 09:30');
    expect(article.body).toContain('好生意的核心在于长期自由现金流与 $贵州茅台(SH600519)$ 的品牌壁垒。');
    expect(article.body).toContain('第二段补充说明。');
    expect(article.body).not.toContain('来源：雪球App');
    expect(article.tags).toEqual(['$贵州茅台(SH600519)$']);
    expect(article.liked).toBe(true);
    expect(article.bookmarked).toBe(false);
    expect(article.metrics).toEqual({ likes: 120, replies: 88 });
    expect(article.comments).toHaveLength(60);

    adapter.switchTab('home');
    expect(assignSpy).toHaveBeenCalledWith('https://xueqiu.com/');
    stop();
  });

  it('handles stock pages, logged-out homepage items, and 7x24 live news items', () => {
    // 1. Stock page without live stock tabs
    setWindowUrl('https://xueqiu.com/S/SH600519');
    document.body.innerHTML = `
      <div class="style_stock-name_s1">贵州茅台</div>
      <div class="style_timeline__item_st1">
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1">茅台研究</a>
          <a class="style_date-and-source_ds1" data-id="60051901" href="/111/60051901">1小时前</a>
        </div>
        <div class="style_timeline__item__content_c1">
          <div class="style_content--description_cd1">批价保持稳定。</div>
        </div>
      </div>
    `;
    let stockPosts: UnifiedPost[] = [];
    const stockAdapter = new XueqiuAdapter(document, window);
    expect(stockAdapter.getTabs()).toEqual([
      { key: 'stock-discussion', label: '贵州茅台 (SH600519)', kind: 'feed' },
      { key: 'home', label: '雪球首页', kind: 'feed' },
    ]);
    const stopStock = stockAdapter.start((p) => {
      stockPosts = p;
    });
    expect(stockPosts).toHaveLength(1);
    expect(stockPosts[0]!.tags).toEqual(['SH600519']);
    stopStock();

    // 2. Logged-out homepage + 7x24 live news
    setWindowUrl('https://xueqiu.com/');
    document.body.innerHTML = `
      <div class="style_AnonymousHome_tabs_1">
        <a class="style_active_1" data-type="0">热门</a>
        <a data-type="6">7x24</a>
      </div>
      <div class="style_home__timeline__item_h1">
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1">匿名首页大V</a>
          <a class="style_date-and-source_ds1" data-id="880011" href="/55/880011">刚刚</a>
        </div>
        <div class="style_timeline__item__content_c1">市场情绪回暖。</div>
      </div>
      <div class="style_timeline-live_l1">
        <div class="style_timeline__live__item_li1">
          <span class="style_timestamp_ts1">18:05</span>
          <p class="style_live__content_lc1">央行今日开展逆回购操作。</p>
        </div>
      </div>
    `;
    let homePosts: UnifiedPost[] = [];
    const homeAdapter = new XueqiuAdapter(document, window);
    const stopHome = homeAdapter.start((p) => {
      homePosts = p;
    });

    expect(homePosts).toHaveLength(2);
    expect(homePosts[0]).toMatchObject({
      id: 'xq-880011',
      author: { name: '匿名首页大V' },
      body: '市场情绪回暖。',
    });
    expect(homePosts[1]).toMatchObject({
      author: { name: '7x24 快讯' },
      publishedAt: '18:05',
      body: '央行今日开展逆回购操作。',
    });
    expect(homePosts[1]!.id).toMatch(/^xq-live-/);
    stopHome();
  });

  it('discovers tabs, switches via live DOM click or data-type fallback, and updates on notifyUrlChange', () => {
    vi.useFakeTimers();
    const { assignSpy } = setWindowUrl('https://xueqiu.com/');

    document.body.innerHTML = `
      <div class="style_home__timeline__tabs_t1">
        <a class="style_active_1" data-type="0">热门</a>
        <a data-type="6">7x24</a>
        <a data-type="9">资讯</a>
        <a data-type="5">基金</a>
        <a data-type="8">ETF</a>
      </div>
    `;

    const tabListener = vi.fn();
    const adapter = new XueqiuAdapter(document, window);
    const unsubscribe = adapter.subscribeTabs(tabListener);

    const initialTabs: SiteTab[] = tabListener.mock.calls[0]![0];
    expect(initialTabs.map((t) => t.key)).toEqual(['hot', 'live', 'news', 'fund', 'etf']);
    expect(initialTabs.find((t) => t.key === 'hot')!.kind).toBe('hot');
    expect(initialTabs.find((t) => t.key === 'live')!.kind).toBe('hot');
    expect(adapter.getActiveTabKey()).toBe('hot');

    const liveTabEl = document.querySelector<HTMLElement>('[data-type="6"]')!;
    const liveClickSpy = vi.fn();
    liveTabEl.addEventListener('click', liveClickSpy);

    const stop = adapter.start(vi.fn());
    adapter.switchTab('live');
    expect(liveClickSpy).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('live');

    // Tab switch guard keeps 'live' active while DOM still shows 'hot' active.
    vi.advanceTimersByTime(150);
    expect(adapter.getActiveTabKey()).toBe('live');

    // Simulate navigation to stock page and notifyUrlChange.
    const { assignSpy: stockAssignSpy } = setWindowUrl('https://xueqiu.com/S/AAPL');
    document.body.innerHTML = `
      <div class="stock__timeline">
        <div class="tabs">
          <a class="active">全部</a>
          <a>公告</a>
          <a>研报</a>
        </div>
      </div>
    `;
    adapter.notifyUrlChange();
    const lastCall = tabListener.mock.calls[tabListener.mock.calls.length - 1]!;
    expect(lastCall[0].map((t: SiteTab) => t.kind)).toEqual(['feed', 'list', 'list']);
    expect(lastCall[1]).toBe('all');

    adapter.switchTab('home');
    expect(stockAssignSpy).toHaveBeenCalledWith('https://xueqiu.com/');

    unsubscribe();
    stop();
  });

  it('ignores DOM mutations while paused and handles loadMore with cooldown and article no-op', () => {
    vi.useFakeTimers();
    const scrollBySpy = vi.fn();
    Object.defineProperty(window, 'scrollBy', {
      configurable: true,
      value: scrollBySpy,
    });

    const adapter = new XueqiuAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    onUpdate.mockClear();

    // Paused state ignores DOM mutations and #deskcamo-root mutations.
    adapter.setPaused(true);
    const card = document.createElement('article');
    card.className = 'style_timeline__item_p1';
    card.innerHTML = `
      <div class="style_timeline__item__info_i1">
        <a class="style_user-name_u1">暂停测试</a>
        <a class="style_date-and-source_ds1" data-id="9001" href="/1/9001">刚刚</a>
      </div>
      <div class="style_timeline__item__content_c1">暂停期间新增帖子</div>
    `;
    document.body.appendChild(card);
    vi.advanceTimersByTime(500);
    expect(onUpdate).not.toHaveBeenCalled();

    // Unpause triggers rescan and emits new post.
    adapter.setPaused(false);
    vi.advanceTimersByTime(300);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0]![0][0].id).toBe('xq-9001');

    // loadMore clicks native button if present, otherwise scrolls, with 450ms cooldown.
    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.className = 'style_load-more_lm1';
    loadMoreBtn.textContent = '加载更多';
    const loadMoreClickSpy = vi.fn();
    loadMoreBtn.addEventListener('click', loadMoreClickSpy);
    document.body.appendChild(loadMoreBtn);

    adapter.loadMore();
    expect(loadMoreClickSpy).toHaveBeenCalledTimes(1);
    adapter.loadMore();
    expect(loadMoreClickSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(500);
    loadMoreBtn.remove();
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);

    // Article route makes loadMore a no-op.
    vi.advanceTimersByTime(500);
    setWindowUrl('https://xueqiu.com/123/456');
    adapter.loadMore();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);

    stop();
  });

  it('parses profile/search routes, canonical home fallback tabs, zero-digit labels, and preserves unchanged post references', () => {
    vi.useFakeTimers();

    setWindowUrl('https://xueqiu.com/u/987654');
    const adapter = new XueqiuAdapter(document, window);
    expect(adapter.parseRoute()).toEqual({ kind: 'profile', userId: '987654' });
    expect(adapter.getTabs().map((t) => t.key)).toEqual(['profile', 'home']);

    setWindowUrl('https://xueqiu.com/987654');
    expect(adapter.parseRoute()).toEqual({ kind: 'profile', userId: '987654' });

    setWindowUrl('https://xueqiu.com/k/?q=%E8%8C%85%E5%8F%B0');
    expect(adapter.parseRoute()).toEqual({ kind: 'search', query: '茅台' });
    expect(adapter.getTabs()).toEqual([
      { key: 'search', label: '搜索: 茅台', kind: 'feed' },
      { key: 'home', label: '雪球首页', kind: 'feed' },
    ]);

    // Canonical home fallback tabs + data-type fallback switch + zero-digit footer labels
    setWindowUrl('https://xueqiu.com/');
    document.body.innerHTML = `
      <div class="style_other-nav_n1" data-type="5">基金</div>
      <div class="style_timeline__item_r1">
        <div class="style_timeline__item__info_i1">
          <a class="style_user-name_u1">参考作者</a>
          <a class="style_date-and-source_ds1" data-id="112233" href="/11/112233">刚刚</a>
        </div>
        <div class="style_timeline__item__content_c1">测试零数字按钮与引用稳定。</div>
        <div class="style_timeline__item__ft_ft1">
          <div class="style_timeline__item__control_ctrl1">
            <a><span>转发</span></a>
            <a><span>讨论</span></a>
            <a><span>赞</span></a>
            <a><span>收藏</span></a>
          </div>
        </div>
      </div>
    `;

    expect(adapter.getTabs().map((t) => t.key)).toEqual([
      'hot',
      'live',
      'follow',
      'news',
      'fund',
      'etf',
    ]);

    const fundBtn = document.querySelector<HTMLElement>('[data-type="5"]')!;
    const fundClickSpy = vi.fn();
    fundBtn.addEventListener('click', fundClickSpy);

    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    const firstPostRef = onUpdate.mock.calls[0]![0][0] as UnifiedPost;
    expect(firstPostRef.metrics.likes).toBeUndefined();
    expect(firstPostRef.metrics.replies).toBeUndefined();

    // DeskCamo-only mutation inside #deskcamo-root is ignored.
    const deskRoot = document.createElement('div');
    deskRoot.id = 'deskcamo-root';
    deskRoot.innerHTML = '<span>overlay</span>';
    document.body.appendChild(deskRoot);
    vi.advanceTimersByTime(400);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Unchanged DOM rescan preserves exact post object reference.
    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(firstPostRef).toBe(onUpdate.mock.calls[0]![0][0]);

    adapter.switchTab('fund');
    expect(fundClickSpy).toHaveBeenCalledTimes(1);
    expect(adapter.getActiveTabKey()).toBe('fund');

    stop();
  });

  it('handles direct anchor timeline__item__control footers, like-count bookmarks, full attribution notice, and forward__editor siblings', () => {
    setWindowUrl('https://xueqiu.com/k?q=test');
    document.body.innerHTML = `
      <article class="timeline__item">
        <div class="timeline__item__main">
          <div class="timeline__item__info">
            <a class="user-name" href="/9502031395">实盘观察</a>
            <a class="date-and-source" data-id="355593874" href="/9502031395/355593874">
              2025-10-07 17:02 <span class="source">来自Android</span>
            </a>
          </div>
          <div class="timeline__item__content">
            <div class="content content--description">
              <p>来源：雪球App，作者：实盘观察，著作权归作者所有</p>
              <p>财报现金流改善明显。</p>
            </div>
          </div>
          <div class="timeline__item__ft timeline__item__ft--other">
            <a class="timeline__item__control"><span>转发</span></a>
            <a class="timeline__item__control"><span>2</span></a>
            <a class="timeline__item__control"><span>5</span></a>
            <a class="timeline__item__control item__min"><span class="like-count">收藏 563</span></a>
            <a class="timeline__item__control item__min timeline__item__control--control"><span>举报</span></a>
          </div>
        </div>
        <div class="timeline__item__forward__editor"><span>草稿输入框</span></div>
      </article>
    `;

    const anchors = Array.from(
      document.querySelectorAll<HTMLElement>('.timeline__item__ft a.timeline__item__control'),
    );
    const likeSpy = vi.fn(() => anchors[2]!.classList.add('active'));
    const bookmarkSpy = vi.fn(() => anchors[3]!.classList.add('active'));
    anchors[2]!.addEventListener('click', likeSpy);
    anchors[3]!.addEventListener('click', bookmarkSpy);

    let posts: UnifiedPost[] = [];
    const adapter = new XueqiuAdapter(document, window);
    const stop = adapter.start((next) => {
      posts = next;
    });

    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      id: 'xq-355593874',
      author: { name: '实盘观察' },
      publishedAt: '2025-10-07 17:02',
      body: '财报现金流改善明显。',
      metrics: { likes: 5, replies: 2 },
      canNativeAction: true,
    });
    expect(posts[0]!.body).not.toContain('来源：雪球App');
    expect(posts[0]!.body).not.toContain('草稿输入框');

    adapter.triggerAction('xq-355593874', 'like');
    expect(likeSpy).toHaveBeenCalledTimes(1);
    expect(adapter.isPostLiked('xq-355593874')).toBe(true);

    adapter.triggerAction('xq-355593874', 'bookmark');
    expect(bookmarkSpy).toHaveBeenCalledTimes(1);
    expect(adapter.isPostBookmarked('xq-355593874')).toBe(true);

    stop();
  });
});
