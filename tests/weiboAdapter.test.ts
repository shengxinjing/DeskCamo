import { afterEach, expect, it, vi } from 'vitest';
import { hasWeiboHotBoard, WeiboHotAdapter } from '../src/adapters/weibo';
import { detectSiteFromUrl } from '../src/config/sites';
import type { UnifiedPost } from '../src/types';

const boardUrl = 'https://s.weibo.com/top/summary?cate=realtimehot';
const desktopUrl = 'https://weibo.com/hot/search';

afterEach(() => { document.body.replaceChildren(); });

it('limits activation to the hot board and leaves visitor pages visible', () => {
  expect(detectSiteFromUrl(boardUrl)).toBe('weibo');
  expect(detectSiteFromUrl('https://s.weibo.com/weibo?q=test')).toBeNull();
  expect(detectSiteFromUrl('https://weibo.com/')).toBeNull();
  expect(hasWeiboHotBoard(document)).toBe(false);
});

it('recognizes the desktop and guest search routes without claiming other Weibo pages', () => {
  for (const url of [desktopUrl, 'https://www.weibo.com/hot/search/?from=nav', 'https://weibo.com/newlogin?gid=&tabtype=search']) {
    expect(detectSiteFromUrl(url)).toBe('weibo');
  }
  for (const url of ['https://weibo.com/messages', 'https://weibo.com/newlogin?tabtype=weibo', 'https://s.weibo.com/hot/search', 'https://weibo.com/top/summary']) {
    expect(detectSiteFromUrl(url)).toBeNull();
  }
});

it('reads the numbered desktop HotTopic rows, skips unranked ads and forwards topic clicks', () => {
  const link = '<a class="_tit_demo" href="//s.weibo.com/weibo?q=';
  document.body.innerHTML = `<main>
    <div tabindex="1"><div class="_item_demo"><img class="_ranktop_demo">${link}pinned">置顶话题</a></div></div>
    <div tabindex="2"><div class="_item_demo"><span class="_ranknum_demo">1</span>${link}topic"><span>热搜话题</span></a><span class="wbpro-icon-search-2">新</span><div class="_num_demo">1127006</div></div></div>
    <div tabindex="3"><div class="_item_demo"><i class="_doticon_demo"></i>${link}ad">推广</a></div></div>
    </main><aside>${link}sidebar">侧栏</a></aside>`;
  const adapter = new WeiboHotAdapter(document, { location: new URL(desktopUrl) } as unknown as Window);
  let posts: UnifiedPost[] = [];
  expect(hasWeiboHotBoard(document)).toBe(true);
  const stop = adapter.start(next => { posts = next; });
  try {
    expect(posts.map(p => p.id)).toEqual(['weibo:pinned', 'weibo:topic']);
    expect(posts[1]).toMatchObject({ title: '热搜话题', author: { name: '热搜第 1 名' }, metrics: { heat: '1127006' }, tags: ['新'] });
    const click = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('a[href$="q=topic"]')!.addEventListener('click', click);
    adapter.triggerAction('weibo:topic', 'open');
    expect(click).toHaveBeenCalledOnce();
  } finally { stop(); }
});

it('keeps ranked topics in order, skips ads, and forwards the original topic link', async () => {
  document.body.innerHTML = `<div id="pl_top_realtimehot"><table><tbody>
    <tr><td class="td-01"><i class="icon-top"></i></td><td class="td-02"><a href="/weibo?q=pinned">置顶话题</a></td></tr>
    <tr><td class="td-01">1</td><td class="td-02"><a href="/weibo?q=topic&band_rank=1">今日话题</a><span> 12345</span></td><td class="td-03">新</td></tr>
    <tr><td class="td-02"><a href="javascript:void(0)" href_to="/weibo?q=ad">广告</a></td></tr>
    </tbody></table></div>`;
  const adapter = new WeiboHotAdapter(document, { location: new URL(boardUrl) } as unknown as Window);
  let posts: UnifiedPost[] = [];
  const stop = adapter.start(next => { posts = next; });
  try {
    expect(posts.map(p => p.id)).toEqual(['weibo:pinned', 'weibo:topic']);
    expect(posts[1]).toMatchObject({ author: { name: '热搜第 1 名' }, metrics: { heat: '12345' }, tags: ['新'] });
    const click = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('a[href*="q=topic"]')!.addEventListener('click', click);
    adapter.triggerAction('weibo:topic', 'open');
    expect(click).toHaveBeenCalledOnce();
    document.querySelector('.td-02 span')!.textContent = '15000';
    await vi.waitFor(() => expect(posts[1]?.metrics.heat).toBe('15000'));
  } finally { stop(); }
});

it('rejects relative /weibo?q= links on desktop weibo.com while accepting valid s.weibo.com links on both hosts', () => {
  document.body.innerHTML = `<main>
    <div tabindex="1"><div class="_item_demo"><span class="_ranknum_demo">1</span><a href="/weibo?q=relative">Relative</a></div></div>
  </main>`;
  expect(hasWeiboHotBoard(document, desktopUrl)).toBe(false);

  const adapter = new WeiboHotAdapter(document, { location: new URL(desktopUrl) } as unknown as Window);
  let posts: UnifiedPost[] = [];
  const stop = adapter.start(next => { posts = next; });
  try {
    expect(posts).toEqual([]);
  } finally { stop(); }

  document.body.innerHTML = `<div id="pl_top_realtimehot"><table><tbody>
    <tr><td class="td-01">1</td><td class="td-02"><a href="/weibo?q=classic">Classic</a></td></tr>
  </tbody></table></div>`;
  expect(hasWeiboHotBoard(document, boardUrl)).toBe(true);
  expect(hasWeiboHotBoard(document, desktopUrl)).toBe(false);

  document.body.innerHTML = `<main>
    <div tabindex="1"><div class="_item_demo"><span class="_ranknum_demo">1</span><a href="https://s.weibo.com/weibo?q=desktop">Desktop</a></div></div>
  </main>`;
  expect(hasWeiboHotBoard(document, desktopUrl)).toBe(true);
});
