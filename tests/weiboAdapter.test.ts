import { afterEach, expect, it, vi } from 'vitest';
import { hasWeiboHotBoard, WeiboHotAdapter } from '../src/adapters/weibo';
import { detectSiteFromUrl } from '../src/config/sites';
import type { UnifiedPost } from '../src/types';

const boardUrl = 'https://s.weibo.com/top/summary?cate=realtimehot';

afterEach(() => { document.body.replaceChildren(); });

it('limits activation to the hot board and leaves visitor pages visible', () => {
  expect(detectSiteFromUrl(boardUrl)).toBe('weibo');
  expect(detectSiteFromUrl('https://s.weibo.com/weibo?q=test')).toBeNull();
  expect(detectSiteFromUrl('https://weibo.com/')).toBeNull();
  expect(hasWeiboHotBoard(document)).toBe(false);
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
