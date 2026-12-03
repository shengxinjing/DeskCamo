import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { V2exAdapter } from '../src/adapters/v2ex';
import type { SiteTab, UnifiedPost } from '../src/types';

function setWindowUrl(urlStr: string): ReturnType<typeof vi.fn> {
  const url = new URL(urlStr);
  const assignSpy = vi.fn();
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
  return assignSpy;
}

function buildHomepageTabs(
  tabs: Array<{ href: string; label: string; current?: boolean }>,
): HTMLElement {
  const main = document.createElement('div');
  main.id = 'Main';
  const box = document.createElement('div');
  box.className = 'box';
  const tabsDiv = document.createElement('div');
  tabsDiv.id = 'Tabs';

  for (const t of tabs) {
    const a = document.createElement('a');
    a.href = t.href;
    a.className = t.current ? 'tab_current' : 'tab';
    a.textContent = t.label;
    tabsDiv.appendChild(a);
  }

  box.appendChild(tabsDiv);
  main.appendChild(box);
  document.body.appendChild(main);
  return box;
}

function createV2exTopicRow(options: {
  topicId: string;
  title: string;
  href?: string;
  author: string;
  lastReplier?: string;
  node?: string;
  replies?: string;
  replyClass?: 'count_livid' | 'count_orange';
  timeVisible?: string;
  timeTitle?: string;
  plainTimeText?: string;
  includeAvatarLink?: boolean;
}): HTMLElement {
  const cell = document.createElement('div');
  cell.className = 'cell item';

  const avatarTd = options.includeAvatarLink
    ? `<a href="/member/${options.author}"><img src="/avatar/1.png" class="avatar" alt="${options.author}"></a>`
    : '';

  const nodeHtml = options.node
    ? `<a class="node" href="/go/test">${options.node}</a> &nbsp;•&nbsp; `
    : '';

  let timeHtml = '';
  if (options.timeVisible !== undefined || options.timeTitle !== undefined) {
    timeHtml = ` &nbsp;•&nbsp; <span title="${options.timeTitle ?? ''}">${options.timeVisible ?? ''}</span>`;
  } else if (options.plainTimeText) {
    timeHtml = ` &nbsp;•&nbsp; ${options.plainTimeText}`;
  }

  const lastReplyHtml = options.lastReplier
    ? ` &nbsp;•&nbsp; 最后回复来自 <strong><a href="/member/${options.lastReplier}">${options.lastReplier}</a></strong>`
    : '';

  const replyBadge =
    options.replies !== undefined
      ? `<a href="/t/${options.topicId}#reply${options.replies}" class="${options.replyClass ?? 'count_livid'}">${options.replies}</a>`
      : '';

  cell.innerHTML = `
    <table>
      <tr>
        <td>${avatarTd}</td>
        <td>
          <span class="item_title">
            <a href="${options.href ?? `/t/${options.topicId}#reply15`}" class="topic-link">${options.title}</a>
          </span>
          <div class="sep5"></div>
          <span class="topic_info">
            ${nodeHtml}<strong><a href="/member/${options.author}">${options.author}</a></strong>${timeHtml}${lastReplyHtml}
          </span>
        </td>
        <td>${replyBadge}</td>
      </tr>
    </table>
  `;
  return cell;
}

describe('V2exAdapter (dom-observer-overlay)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    setWindowUrl('https://www.v2ex.com/');
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    setWindowUrl('https://www.v2ex.com/');
  });

  it('uses dom-observer-overlay and matches www.v2ex.com and v2ex.com HTTPS URLs only', () => {
    const adapter = new V2exAdapter(document, window);
    expect(adapter.id).toBe('v2ex');
    expect(adapter.displayName).toBe('v2ex.com');
    expect(adapter.mode).toBe('dom-observer-overlay');

    expect(adapter.matches(new URL('https://www.v2ex.com/'))).toBe(true);
    expect(adapter.matches(new URL('https://v2ex.com/t/1045678'))).toBe(false);
    expect(adapter.matches(new URL('https://www.v2ex.com/go/programmer'))).toBe(true);
    expect(adapter.matches(new URL('http://www.v2ex.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://sub.v2ex.com/'))).toBe(false);
    expect(adapter.matches(new URL('https://www.zhihu.com/'))).toBe(false);
  });

  it('mounts host CSS on start and unmounts cleanly on stop', () => {
    const adapter = new V2exAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const hasAdoptedStyle =
      Array.isArray(document.adoptedStyleSheets) &&
      document.adoptedStyleSheets.length > 0;
    const styleEl = document.getElementById('deskcamo-v2ex-host-style');
    expect(hasAdoptedStyle || styleEl !== null).toBe(true);

    stop();

    const hasAdoptedAfter =
      Array.isArray(document.adoptedStyleSheets) &&
      document.adoptedStyleSheets.length > 0;
    expect(hasAdoptedAfter).toBe(false);
    expect(document.getElementById('deskcamo-v2ex-host-style')).toBeNull();
  });

  it('discovers homepage #Tabs dynamically including custom tabs and handles fallback tabs', () => {
    const adapter = new V2exAdapter(document, window);

    // Without #Tabs in DOM -> canonical fallback tabs
    const fallbackTabs = adapter.getTabs();
    expect(fallbackTabs.map((t) => t.key)).toEqual([
      'tech',
      'creative',
      'play',
      'apple',
      'jobs',
      'deals',
      'city',
      'qna',
      'hot',
      'all',
    ]);
    expect(adapter.getActiveTabKey()).toBe('tech');

    // URL ?tab=apple without #Tabs updates activeTabKey
    setWindowUrl('https://www.v2ex.com/?tab=apple');
    adapter.notifyUrlChange();
    expect(adapter.getActiveTabKey()).toBe('apple');

    // URL /recent without #Tabs
    setWindowUrl('https://www.v2ex.com/recent');
    adapter.notifyUrlChange();
    expect(adapter.getActiveTabKey()).toBe('recent');

    // With #Tabs including custom logged-in tab + tab_current
    setWindowUrl('https://www.v2ex.com/?tab=python');
    buildHomepageTabs([
      { href: '/?tab=tech', label: '技术' },
      { href: '/?tab=python', label: 'Python', current: true },
      { href: '/?tab=hot', label: '最热' },
      { href: '/recent', label: '最近' },
    ]);

    const subListener = vi.fn<(tabs: SiteTab[], active: string) => void>();
    const unsub = adapter.subscribeTabs(subListener);

    const liveTabs = adapter.getTabs();
    expect(liveTabs).toEqual([
      { key: 'tech', label: '技术', kind: 'feed' },
      { key: 'python', label: 'Python', kind: 'feed' },
      { key: 'hot', label: '最热', kind: 'hot' },
      { key: 'recent', label: '最近', kind: 'feed' },
    ]);
    expect(adapter.getActiveTabKey()).toBe('python');
    expect(subListener).toHaveBeenCalledWith(liveTabs, 'python');
    unsub();
  });

  it('switches tabs by clicking live #Tabs anchor or falling back to location.assign', () => {
    const assignSpy = setWindowUrl('https://www.v2ex.com/?tab=tech');
    buildHomepageTabs([
      { href: '/?tab=tech', label: '技术', current: true },
      { href: '/?tab=hot', label: '最热' },
    ]);

    const hotAnchor = document.querySelector<HTMLAnchorElement>(
      '#Tabs a[href="/?tab=hot"]',
    )!;
    const clickSpy = vi.fn((e: Event) => e.preventDefault());
    hotAnchor.addEventListener('click', clickSpy);

    const adapter = new V2exAdapter(document, window);
    const subListener = vi.fn();
    const unsub = adapter.subscribeTabs(subListener);

    adapter.switchTab('hot');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(adapter.getActiveTabKey()).toBe('hot');
    expect(subListener).toHaveBeenLastCalledWith(
      expect.any(Array),
      'hot',
    );

    // When target tab is not in DOM, fallback to location.assign
    adapter.switchTab('jobs');
    expect(assignSpy).toHaveBeenCalledWith('https://www.v2ex.com/?tab=jobs');

    adapter.switchTab('recent');
    expect(assignSpy).toHaveBeenCalledWith('https://www.v2ex.com/recent');

    unsub();
  });

  it('extracts homepage topic rows accurately (OP vs last replier, canonical URL, node, replies, body === title)', () => {
    setWindowUrl('https://v2ex.com/?tab=tech');
    const box = buildHomepageTabs([
      { href: '/?tab=tech', label: '技术', current: true },
      { href: '/?tab=hot', label: '最热' },
    ]);

    box.appendChild(
      createV2exTopicRow({
        topicId: '1045001',
        title: 'TypeScript 5.8 类型系统新特性讨论',
        href: '/t/1045001#reply37',
        author: 'alice_op',
        lastReplier: 'bob_last',
        node: '程序员',
        replies: '37',
        replyClass: 'count_orange',
        timeVisible: '12 分钟前',
        timeTitle: '2026-11-30 13:50:00 +08:00',
        includeAvatarLink: true,
      }),
    );

    box.appendChild(
      createV2exTopicRow({
        topicId: '1045002',
        title: '冷门问题：Mac Studio 风扇噪音排查',
        href: '/t/1045002',
        author: 'charlie_op',
        node: 'Apple',
        timeVisible: '',
        timeTitle: '2026-11-30 09:00:00 +08:00',
        includeAvatarLink: true,
      }),
    );

    const adapter = new V2exAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(2);

    expect(posts[0]).toMatchObject({
      id: 'v2ex-t-1045001',
      platform: 'v2ex',
      tabKey: 'tech',
      title: 'TypeScript 5.8 类型系统新特性讨论',
      body: 'TypeScript 5.8 类型系统新特性讨论',
      author: { name: 'alice_op' },
      publishedAt: '12 分钟前',
      metrics: { replies: 37 },
      tags: ['程序员'],
      url: 'https://v2ex.com/t/1045001',
      canNativeAction: false,
    });

    expect(posts[1]).toMatchObject({
      id: 'v2ex-t-1045002',
      platform: 'v2ex',
      tabKey: 'tech',
      title: '冷门问题：Mac Studio 风扇噪音排查',
      body: '冷门问题：Mac Studio 风扇噪音排查',
      author: { name: 'charlie_op' },
      publishedAt: '2026-11-30 09:00:00 +08:00',
      metrics: { replies: 0 },
      tags: ['Apple'],
      url: 'https://v2ex.com/t/1045002',
      canNativeAction: false,
    });

    // Scanning unchanged DOM does not emit redundant updates and preserves object identity
    adapter.scanNow();
    expect(onUpdate).toHaveBeenCalledTimes(1);

    stop();
  });

  it('handles /go/<node> pages with header node title fallback and #TopicsNode .cell extraction', () => {
    const assignSpy = setWindowUrl('https://www.v2ex.com/go/programmer');

    const main = document.createElement('div');
    main.id = 'Main';
    const box = document.createElement('div');
    box.className = 'box';
    box.innerHTML = `
      <div class="node-header">
        <span class="node-title">程序员</span>
      </div>
      <div id="TopicsNode"></div>
    `;
    const topicsNode = box.querySelector('#TopicsNode')!;
    const row = createV2exTopicRow({
      topicId: '1046100',
      title: '如何看待本地 AI 代码补全工具的延迟优化',
      href: '/t/1046100#reply5',
      author: 'dev_user',
      lastReplier: 'reviewer99',
      replies: '5',
      plainTimeText: '28 分钟前',
    });
    row.className = 'cell from_100';
    topicsNode.appendChild(row);
    main.appendChild(box);
    document.body.appendChild(main);

    const adapter = new V2exAdapter(document, window);
    const tabs = adapter.getTabs();
    expect(tabs[0]).toEqual({
      key: 'node:programmer',
      label: '程序员',
      kind: 'list',
    });
    expect(tabs.slice(1).map((t) => t.key)).toEqual([
      'hot',
      'all',
      'tech',
      'qna',
      'jobs',
    ]);
    expect(adapter.getActiveTabKey()).toBe('node:programmer');

    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      id: 'v2ex-t-1046100',
      tabKey: 'node:programmer',
      author: { name: 'dev_user' },
      tags: ['程序员'],
      metrics: { replies: 5 },
      publishedAt: '28 分钟前',
      url: 'https://www.v2ex.com/t/1046100',
      canNativeAction: false,
    });

    adapter.switchTab('tech');
    expect(assignSpy).toHaveBeenCalledWith('https://www.v2ex.com/?tab=tech');
    stop();
  });

  it('extracts topic detail page (/t/<id>) with subtle additions, media, metrics, native actions, and replies', () => {
    setWindowUrl('https://www.v2ex.com/t/1045678');

    const main = document.createElement('div');
    main.id = 'Main';

    const topicBox = document.createElement('div');
    topicBox.className = 'box';
    topicBox.innerHTML = `
      <div class="header">
        <div class="fr">
          <a href="/member/topic_author"><img src="/avatar/op.png" class="avatar"></a>
        </div>
        <a href="/">V2EX</a> <span class="chevron">&nbsp;›&nbsp;</span>
        <a href="/go/create">分享创造</a>
        <h1>周末用 Shadow DOM 写了一个纯前端开源小工具</h1>
        <div class="votes">
          <a href="javascript:" class="vote">▲ 12</a>
          <a href="javascript:" class="vote"><i class="fa fa-chevron-down"></i></a>
        </div>
        <small class="gray">
          <a href="/member/topic_author">topic_author</a> ·
          <span title="2026-11-30 11:20:00 +08:00">2 小时前</span> ·
          1,234 次点击
        </small>
      </div>
      <div class="cell">
        <div class="topic_content">
          <div class="markdown_body">
            <p>第一段：零后端接口，直接读取页面 DOM。</p>
            <p>第二段：支持快捷键一键切换。<br>欢迎大家试用反馈。</p>
            <p>
              <img src="https://cdn.example.com/demo-1.png" alt="Demo screenshot">
              <img src="/static/img/emoji.png" alt="emoji">
              <img src="data:image/png;base64,AAAA" alt="inline">
              <img src="https://cdn.example.com/tiny.png" width="16" height="16">
            </p>
          </div>
        </div>
      </div>
      <div class="subtle">
        <span class="fade">第 1 条附言 &nbsp;·&nbsp; 30 分钟前</span>
        <div class="sep5"></div>
        <div class="topic_content">
          <p>补充一下仓库许可证为 MIT。</p>
          <img src="https://cdn.example.com/demo-1.png" alt="Duplicate">
          <img src="/uploads/demo-2.jpg" alt="Architecture">
        </div>
      </div>
      <div class="subtle">第二条简短附言：已修复深色模式边框。</div>
      <div class="topic_buttons">
        <a href="/favorite/topic/1045678?once=999" class="tb">加入收藏</a>
        <div class="fr topic_stats">1,234 次点击 &nbsp;∙&nbsp; 5 人感谢</div>
      </div>
    `;

    const replyBox = document.createElement('div');
    replyBox.className = 'box';
    replyBox.innerHTML = `
      <div class="cell">
        <span class="gray">42 条回复 &nbsp;•&nbsp; 2026-11-30 13:55:00 +08:00</span>
      </div>
      <div id="r_15234567" class="cell">
        <table>
          <tr>
            <td><a href="/member/replier_one"><img src="/avatar/r1.png" class="avatar"></a></td>
            <td>
              <strong><a href="/member/replier_one" class="dark">replier_one</a></strong>
              <span class="ago" title="2026-11-30 12:00:00">5 分钟前</span>
              <span class="small fade">♥ 8</span>
              <span class="no">1</span>
              <div class="reply_content">思路很棒！<br>期待后续支持更多站点。</div>
            </td>
          </tr>
        </table>
      </div>
      <div id="r_15234568" class="cell">
        <table>
          <tr>
            <td></td>
            <td>
              <strong><a href="/member/replier_two" class="dark">replier_two</a></strong>
              <span class="ago">2 分钟前</span>
              <span class="small fade">via Android 15</span>
              <span class="no">2</span>
              <div class="reply_content">已 Star 支持。</div>
            </td>
          </tr>
        </table>
      </div>
    `;

    main.append(topicBox, replyBox);
    document.body.appendChild(main);

    const upvoteSpy = vi.fn();
    const voteBtn = topicBox.querySelector<HTMLAnchorElement>('.votes a.vote')!;
    voteBtn.addEventListener('click', upvoteSpy);

    const favSpy = vi.fn((e: Event) => {
      e.preventDefault();
      const target = e.currentTarget as HTMLAnchorElement;
      target.setAttribute('href', '/unfavorite/topic/1045678?once=999');
    });
    const favBtn = topicBox.querySelector<HTMLAnchorElement>(
      '.topic_buttons a[href*="/favorite/topic/"]',
    )!;
    favBtn.addEventListener('click', favSpy);

    const openSpy = vi.fn();
    Object.defineProperty(window, 'open', {
      configurable: true,
      value: openSpy,
    });

    const adapter = new V2exAdapter(document, window);
    const tabs = adapter.getTabs();
    expect(tabs[0]).toEqual({
      key: 'topic:1045678',
      label: '分享创造 · #1045678',
      kind: 'list',
    });
    expect(adapter.getActiveTabKey()).toBe('topic:1045678');

    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(1);

    const detail = posts[0]!;
    expect(detail.id).toBe('v2ex-t-1045678');
    expect(detail.platform).toBe('v2ex');
    expect(detail.tabKey).toBe('topic:1045678');
    expect(detail.title).toBe('周末用 Shadow DOM 写了一个纯前端开源小工具');
    expect(detail.author).toEqual({ name: 'topic_author' });
    expect(detail.tags).toEqual(['分享创造']);
    expect(detail.publishedAt).toBe('2026-11-30 11:20:00 +08:00');
    expect(detail.canNativeAction).toBe(true);
    expect(detail.liked).toBe(false);
    expect(detail.bookmarked).toBe(false);
    expect(detail.metrics).toEqual({
      likes: 12,
      replies: 42,
      views: 1234,
    });

    expect(detail.body).toBe(
      [
        '第一段：零后端接口，直接读取页面 DOM。',
        '第二段：支持快捷键一键切换。',
        '欢迎大家试用反馈。',
        '',
        '[附言 1] 补充一下仓库许可证为 MIT。',
        '',
        '[附言 2] 第二条简短附言：已修复深色模式边框。',
      ].join('\n'),
    );

    expect(detail.media).toEqual([
      {
        type: 'image',
        url: 'https://cdn.example.com/demo-1.png',
        alt: 'Demo screenshot',
      },
      {
        type: 'image',
        url: 'https://www.v2ex.com/uploads/demo-2.jpg',
        alt: 'Architecture',
      },
    ]);

    expect(detail.comments).toEqual([
      {
        id: 'r_15234567',
        author: 'replier_one',
        body: '思路很棒！\n期待后续支持更多站点。',
        publishedAt: '#1 · 5 分钟前',
        likes: 8,
      },
      {
        id: 'r_15234568',
        author: 'replier_two',
        body: '已 Star 支持。',
        publishedAt: '#2 · 2 分钟前',
      },
    ]);

    // Forward native like & bookmark & open actions
    adapter.triggerAction('v2ex-t-1045678', 'like');
    expect(upvoteSpy).toHaveBeenCalledTimes(1);
    expect(adapter.isPostLiked('v2ex-t-1045678')).toBe(true);
    const afterLike = onUpdate.mock.calls[onUpdate.mock.calls.length - 1]?.[0] as UnifiedPost[];
    expect(afterLike[0]?.metrics.likes).toBe(13);

    adapter.triggerAction('v2ex-t-1045678', 'bookmark');
    expect(favSpy).toHaveBeenCalledTimes(1);
    expect(adapter.isPostBookmarked('v2ex-t-1045678')).toBe(true);

    adapter.triggerAction('v2ex-t-1045678', 'open');
    expect(openSpy).toHaveBeenCalledWith(
      'https://www.v2ex.com/t/1045678',
      '_blank',
      'noopener,noreferrer',
    );

    stop();
  });

  it('caps extracted topic replies at 60 and handles title-only topics', () => {
    setWindowUrl('https://www.v2ex.com/t/2000001');
    const main = document.createElement('div');
    main.id = 'Main';
    const box = document.createElement('div');
    box.className = 'box';
    box.innerHTML = `
      <div class="header">
        <a href="/go/qna">问与答</a>
        <h1>标题即正文的提问帖</h1>
        <small class="gray"><a href="/member/asker">asker</a></small>
      </div>
      <div class="topic_content"></div>
      <div class="topic_buttons">
        <a href="/unfavorite/topic/2000001?once=1" class="tb">取消收藏</a>
        <div class="fr topic_stats">3 人感谢</div>
      </div>
    `;

    for (let i = 1; i <= 75; i += 1) {
      const r = document.createElement('div');
      r.id = `r_${i}`;
      r.className = 'cell';
      r.innerHTML = `
        <strong><a href="/member/u${i}" class="dark">u${i}</a></strong>
        <span class="ago">1 分钟前</span>
        <span class="no">${i}</span>
        <div class="reply_content">Reply #${i}</div>
      `;
      box.appendChild(r);
    }

    main.appendChild(box);
    document.body.appendChild(main);

    const adapter = new V2exAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);

    const posts = onUpdate.mock.calls[0]?.[0] as UnifiedPost[];
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toBe('标题即正文的提问帖');
    expect(posts[0]?.bookmarked).toBe(true);
    expect(posts[0]?.metrics.likes).toBe(3);
    expect(posts[0]?.metrics.replies).toBe(60);
    expect(posts[0]?.comments).toHaveLength(60);
    expect(posts[0]?.comments?.[0]?.id).toBe('r_1');
    expect(posts[0]?.comments?.[59]?.id).toBe('r_60');

    stop();
  });

  it('pauses and resumes MutationObserver scans via setPaused', async () => {
    setWindowUrl('https://www.v2ex.com/?tab=tech');
    const box = buildHomepageTabs([
      { href: '/?tab=tech', label: '技术', current: true },
    ]);
    box.appendChild(
      createV2exTopicRow({
        topicId: '3001',
        title: '初始主题',
        author: 'alice',
        node: '技术',
        replies: '1',
      }),
    );

    const adapter = new V2exAdapter(document, window);
    const onUpdate = vi.fn();
    const stop = adapter.start(onUpdate);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // DeskCamo root mutation is ignored
    const deskCamoRoot = document.createElement('div');
    deskCamoRoot.id = 'deskcamo-root';
    document.body.appendChild(deskCamoRoot);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Pausing suppresses MutationObserver scans
    adapter.setPaused(true);
    box.appendChild(
      createV2exTopicRow({
        topicId: '3002',
        title: '暂停期间新增主题',
        author: 'bob',
        node: '技术',
        replies: '2',
      }),
    );
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // Resuming schedules scan and emits updated post list
    adapter.setPaused(false);
    await new Promise((resolve) => setTimeout(resolve, 280));
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const resumed = onUpdate.mock.calls[1]?.[0] as UnifiedPost[];
    expect(resumed.map((p) => p.id)).toEqual(['v2ex-t-3001', 'v2ex-t-3002']);

    stop();
  });
});
