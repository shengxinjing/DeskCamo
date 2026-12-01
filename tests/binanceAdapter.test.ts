import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BinanceSquareAdapter, hasBinanceSquareContent } from '../src/adapters/binance';

const home = 'https://www.binance.com/zh-CN/square';

function makeAdapter(href = home) {
  const open = vi.fn();
  const win = { location: new URL(href), open } as unknown as Window;
  return { adapter: new BinanceSquareAdapter(document, win), open };
}

describe('BinanceSquareAdapter', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads rendered feed cards in order and ignores the sidebar and unrelated URLs', () => {
    document.body.innerHTML = `
      <main>
        <div data-post-id="10"><p>Post with a DOM ID and no link.</p></div>
        <div>
          <a href="/zh-CN/square/profile/reader"><img src="/avatar.png"></a>
          <a href="/zh-CN/square/profile/reader">Reader</a>
          <time datetime="2026-12-01">1h</time>
          <a href="/zh-CN/square/post/20">Post linked by its body.</a>
          <img src="/chart.png" alt="Chart">
          <button aria-label="点赞" aria-pressed="false">1.2万</button>
        </div>
        <a href="https://example.com/zh-CN/square/post/30">External</a>
        <aside><a href="/zh-CN/square/post/40">Sidebar</a></aside>
      </main>`;

    const onUpdate = vi.fn();
    const { adapter, open } = makeAdapter();
    const stop = adapter.start(onUpdate);
    expect(onUpdate).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'binance-10', body: 'Post with a DOM ID and no link.' }),
      expect.objectContaining({
        id: 'binance-20',
        body: 'Post linked by its body.',
        author: { name: 'Reader' },
        publishedAt: '1h',
        metrics: { likes: 12000, replies: undefined, views: undefined },
        media: [{ type: 'image', url: 'https://www.binance.com/chart.png', alt: 'Chart' }],
        url: `${home}/post/20`,
      }),
    ]);
    expect(hasBinanceSquareContent(document)).toBe(true);
    adapter.triggerAction('binance-20', 'open');
    expect(open).toHaveBeenCalledWith(`${home}/post/20#deskcamo-raw`, '_blank', 'noopener,noreferrer');
    stop();
  });

  it('forwards only live native controls and observes tab and like changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <main>
        <button role="tab" aria-selected="true">推荐</button>
        <button role="tab" aria-selected="false">关注</button>
        <article><a href="/zh-CN/square/post/20">Post</a><button aria-label="点赞">5</button></article>
      </main>`;
    const [first, second, like] = document.querySelectorAll('button');
    second!.addEventListener('click', () => {
      first!.setAttribute('aria-selected', 'false');
      second!.setAttribute('aria-selected', 'true');
    });
    like!.addEventListener('click', () => {
      like!.setAttribute('aria-pressed', 'true');
      like!.textContent = '6';
    });

    const onUpdate = vi.fn();
    const onTabs = vi.fn();
    const { adapter } = makeAdapter();
    const unsubscribe = adapter.subscribeTabs(onTabs);
    const stop = adapter.start(onUpdate);
    adapter.switchTab('关注');
    adapter.triggerAction('binance-20', 'like');
    await vi.advanceTimersByTimeAsync(500);
    expect(onTabs).toHaveBeenLastCalledWith(
      [expect.objectContaining({ key: '推荐' }), expect.objectContaining({ key: '关注' })],
      '关注',
    );
    expect(onUpdate).toHaveBeenLastCalledWith([
      expect.objectContaining({
        id: 'binance-20',
        tabKey: '关注',
        liked: true,
        metrics: expect.objectContaining({ likes: 6 }),
      }),
    ]);
    const clickAgain = vi.fn();
    like!.addEventListener('click', clickAgain);
    document.querySelector('article a')!.setAttribute('href', '/zh-CN/square/post/21');
    adapter.triggerAction('binance-20', 'like');
    expect(clickAgain).not.toHaveBeenCalled();
    unsubscribe();
    stop();
  });

  it('reads the open thread and waits for actual post content on its page', () => {
    document.body.innerHTML = '<main><p>Loading</p></main>';
    expect(hasBinanceSquareContent(document)).toBe(false);
    document.querySelector('main')!.innerHTML = `
      <article><h1>Thread title</h1><div itemprop="articleBody">Thread body.</div></article>
      <aside><a href="/zh-CN/square/post/30">Other post</a></aside>`;
    expect(hasBinanceSquareContent(document)).toBe(true);

    const onUpdate = vi.fn();
    const { adapter } = makeAdapter(`${home}/post/20`);
    const stop = adapter.start(onUpdate);
    expect(onUpdate).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'binance-20', title: 'Thread title', body: 'Thread body.' }),
    ]);
    stop();
  });
});
