import { detectSiteFromUrl } from '../config/sites';
import {
  isDirectPlayableVideoUrl,
  isGifVideoUrl,
  isRenderableImageUrl,
} from '../core/mediaUtils';
import type {
  PlatformAdapter,
  SiteTab,
  UnifiedComment,
  UnifiedMediaItem,
  UnifiedPost,
} from '../types';
import {
  areCommentsEqual,
  arePostsEqual,
  createThrottledRunner,
  isDeskCamoOnlyMutation,
  mountHostStyle,
  parseMetricCount,
  slugifyTabLabel,
  type ThrottledRunner,
  unmountHostStyle,
  VideoMuteGuard,
} from './utils';

const X_HOST_STYLE_ID = 'deskcamo-x-host-style';
const X_HOST_CSS = `
html[data-deskcamo-site="x"][data-deskcamo-active="true"],
html[data-deskcamo-site="x"][data-deskcamo-active="true"] body {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
html[data-deskcamo-site="x"][data-deskcamo-active="true"]::-webkit-scrollbar,
html[data-deskcamo-site="x"][data-deskcamo-active="true"] body::-webkit-scrollbar {
  display: none !important;
}
html[data-deskcamo-site="x"][data-deskcamo-active="true"] video {
  visibility: hidden !important;
  pointer-events: none !important;
}
`;

const X_HOME_URL = 'https://x.com/home';
const X_HISTORY_URL = 'https://x.com/i/history';
const HISTORY_TAB: SiteTab = { key: 'history', label: '收藏夹', kind: 'list' };

const DEFAULT_X_TABS: SiteTab[] = [
  { key: 'for-you', label: 'For you', kind: 'feed' },
  { key: 'following', label: 'Following', kind: 'feed' },
  HISTORY_TAB,
];

function isHistoryPath(pathname: string): boolean {
  return pathname === '/i/history' || pathname.startsWith('/i/history/');
}

const X_DETAIL_ROUTE_RE =
  /^\/(?:[A-Za-z0-9_]+\/(?:status|article)|i\/web\/status|i\/articles|article)\/(\d+)\/?$/;

export function parseXDetailRouteId(pathname: string): string | null {
  const match = pathname.match(X_DETAIL_ROUTE_RE);
  return match?.[1] ?? null;
}

const SCAN_THROTTLE_MS = 240;
const LOAD_MORE_COOLDOWN_MS = 450;
const TAB_SWITCH_GUARD_MS = 2500;
const MAX_POSTS_PER_TAB = 500;
const MAX_TOTAL_POSTS = 1000;
const MAX_COMMENTS_PER_POST = 60;
const HEAD_KEEP_COUNT = 32;

function isInsideQuoteContainer(link: HTMLElement, article: HTMLElement): boolean {
  let cur: HTMLElement | null = link.parentElement;
  while (cur && cur !== article) {
    if (
      cur.getAttribute('role') === 'link' ||
      cur.getAttribute('data-testid') === 'quoteTweet'
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function findShowMoreButton(article: HTMLElement): HTMLElement | null {
  const candidates = Array.from(
    article.querySelectorAll<HTMLElement>(
      '[data-testid="tweet-text-show-more-link"]',
    ),
  );
  return candidates.find((el) => !isInsideQuoteContainer(el, article)) ?? null;
}

function isInsideQuotedTweetContainer(
  el: HTMLElement,
  article: HTMLElement,
): boolean {
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== article) {
    if (cur.getAttribute('data-testid') === 'quoteTweet') {
      return true;
    }
    if (
      cur.getAttribute('role') === 'link' &&
      cur.querySelector('[data-testid="User-Name"], [data-testid="tweetText"]') !==
        null
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

const ARTICLE_VIEW_SELECTOR =
  '[data-testid$="ArticleReadView"], [data-testid$="ArticleRichTextView"], [data-testid="longformRichTextComponent"], [data-testid="articleRichContent"], [data-testid$="ArticleReader"], [data-article-part="body"], [data-article-body-html], .x-article-body';

const ARTICLE_TITLE_SELECTOR =
  '[data-testid$="-article-title"], [data-testid$="ArticleTitle"], [data-article-part="title"]';

const STRUCTURED_BLOCK_SELECTOR =
  '[data-block="true"], .public-DraftStyleDefault-block, .longform-unstyled, [data-testid="markdown-code-block"], h1, h2, h3, h4, p, li, blockquote, pre';

const TEXT_BLOCK_FALLBACK_SELECTOR =
  'h1, h2, h3, h4, p, div[dir="auto"], div[dir="ltr"], div[dir="rtl"]';

const SKIP_TEXT_ANCESTOR_SELECTOR =
  '[data-testid="User-Name"], [data-testid="socialContext"], [data-testid="tweet-text-show-more-link"], [data-testid="tweetPhoto"], [contenteditable="true"], [role="textbox"], [role="group"], a[href*="/analytics"], a[href$="/likes"], a[href$="/retweets"], a[href$="/quotes"], button, svg, style, script, nav';

const NOISE_TEXT_RE =
  /^(?:(?:𝕏|X)\s*)?Article$|^(?:文章|长文|\d+\s*min\s*read|·|•|\.{2,}|…|Show more|显示更多|Read more|阅读全文|Translate post|翻译帖子|Ad|Promoted|推广)$/i;

const BARE_DOMAIN_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const PURE_METRIC_RE = /^\d+(?:[.,]\d+)?\s*(?:[KkMmBb]|万|亿)?$/;
const PURE_REL_TIME_RE = /^\d+\s*[smhd]$/i;

function normalizeInlineText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function isNoiseText(text: string): boolean {
  const trimmed = text.trim();
  return !trimmed || NOISE_TEXT_RE.test(trimmed);
}

function isExcludedByRoots(
  el: Element,
  excludeRoots: readonly HTMLElement[],
): boolean {
  for (const root of excludeRoots) {
    if (el === root || root.contains(el)) {
      return true;
    }
  }
  return false;
}

function extractTextWithLineBreaks(
  root: HTMLElement,
  excludeRoots: readonly HTMLElement[] = [],
  skipArticleTitle = false,
): string[] {
  let buffer = '';

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      buffer += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1) {
      return;
    }
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'BR') {
      buffer += '\n';
      return;
    }
    if (tag === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      if (src.includes('/emoji/')) {
        const alt = el.getAttribute('alt') ?? '';
        if (alt) {
          buffer += alt;
        }
      }
      return;
    }
    if (
      tag === 'BUTTON' ||
      tag === 'SVG' ||
      tag === 'STYLE' ||
      tag === 'SCRIPT' ||
      tag === 'NAV' ||
      tag === 'TIME' ||
      el.getAttribute('contenteditable') === 'true' ||
      el.getAttribute('role') === 'textbox' ||
      isExcludedByRoots(el, excludeRoots)
    ) {
      return;
    }
    if (tag === 'A') {
      const href = el.getAttribute('href') ?? '';
      if (/\/(?:analytics|likes|retweets|quotes)(?:[/?#]|$)/.test(href)) {
        return;
      }
    }
    const testId = el.getAttribute('data-testid') ?? '';
    if (
      testId === 'User-Name' ||
      testId === 'socialContext' ||
      testId === 'article-cover-image' ||
      testId === 'tweetPhoto' ||
      testId === 'tweet-text-show-more-link' ||
      (skipArticleTitle &&
        (testId.endsWith('-article-title') ||
          testId.endsWith('ArticleTitle') ||
          el.getAttribute('data-article-part') === 'title'))
    ) {
      return;
    }
    if (el.getAttribute('role') === 'group') {
      return;
    }
    const isBlock =
      tag === 'DIV' ||
      tag === 'P' ||
      tag === 'LI' ||
      tag === 'H1' ||
      tag === 'H2' ||
      tag === 'H3' ||
      tag === 'H4' ||
      tag === 'BLOCKQUOTE' ||
      tag === 'PRE';
    if (isBlock && buffer.length > 0 && !buffer.endsWith('\n')) {
      buffer += '\n';
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
    if (isBlock && buffer.length > 0 && !buffer.endsWith('\n')) {
      buffer += '\n';
    }
  };

  walk(root);

  return buffer
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => !isNoiseText(line));
}

function dedupeSequentialLines(lines: readonly string[]): string[] {
  const result: string[] = [];
  for (const line of lines) {
    if (!line || isNoiseText(line)) {
      continue;
    }
    if (result[result.length - 1] !== line) {
      result.push(line);
    }
  }
  return result;
}

function extractBlockTextLines(
  container: HTMLElement,
  options: {
    excludeRoots?: readonly HTMLElement[];
    skipArticleTitle?: boolean;
    structuredFirst?: boolean;
  } = {},
): string[] {
  const excludeRoots = options.excludeRoots ?? [];
  const skipArticleTitle = options.skipArticleTitle ?? false;
  const structuredFirst = options.structuredFirst ?? true;

  const isSkipped = (el: HTMLElement): boolean => {
    if (isExcludedByRoots(el, excludeRoots)) {
      return true;
    }
    if (el.closest(SKIP_TEXT_ANCESTOR_SELECTOR) !== null) {
      return true;
    }
    if (el.closest('[data-testid="article-cover-image"]') !== null) {
      return true;
    }
    if (skipArticleTitle && el.closest(ARTICLE_TITLE_SELECTOR) !== null) {
      return true;
    }
    return false;
  };

  if (structuredFirst) {
    const rawStructured = Array.from(
      container.querySelectorAll<HTMLElement>(STRUCTURED_BLOCK_SELECTOR),
    ).filter((el) => !isSkipped(el));

    if (rawStructured.length > 0) {
      const codeRoots = rawStructured.filter(
        (el) =>
          el.tagName === 'PRE' ||
          el.getAttribute('data-testid') === 'markdown-code-block',
      );
      const filtered = rawStructured.filter((el) => {
        for (const codeRoot of codeRoots) {
          if (codeRoot !== el && codeRoot.contains(el)) {
            return false;
          }
        }
        return true;
      });
      const leafBlocks = filtered.filter((el) => {
        if (
          el.tagName === 'PRE' ||
          el.getAttribute('data-testid') === 'markdown-code-block'
        ) {
          return true;
        }
        return !filtered.some((other) => other !== el && el.contains(other));
      });

      const lines: string[] = [];
      for (const block of leafBlocks) {
        if (
          block.tagName === 'PRE' ||
          block.getAttribute('data-testid') === 'markdown-code-block'
        ) {
          const codeText = (block.textContent ?? '').trim();
          if (codeText && !isNoiseText(codeText)) {
            lines.push(codeText);
          }
          continue;
        }

        const blockLines = extractTextWithLineBreaks(
          block,
          excludeRoots,
          skipArticleTitle,
        );
        const text = blockLines.join(' ').trim();
        if (!text || isNoiseText(text)) {
          continue;
        }

        const closestLi = block.closest('li');
        const insideLi = closestLi !== null && container.contains(closestLi);
        const closestQuote = block.closest('blockquote');
        const insideQuote =
          closestQuote !== null && container.contains(closestQuote);

        let formatted = text;
        if (insideLi && !/^(?:[-•*]|\d+[.)])\s/.test(formatted)) {
          formatted = `- ${formatted}`;
        } else if (insideQuote && !formatted.startsWith('>')) {
          formatted = `> ${formatted}`;
        }
        lines.push(formatted);
      }

      const deduped = dedupeSequentialLines(lines);
      if (deduped.length > 0) {
        return deduped;
      }
    }
  }

  const dirBlocks = Array.from(
    container.querySelectorAll<HTMLElement>(TEXT_BLOCK_FALLBACK_SELECTOR),
  ).filter((el) => !isSkipped(el));

  if (dirBlocks.length > 0) {
    const leafDirBlocks = dirBlocks.filter(
      (el) => !dirBlocks.some((other) => other !== el && el.contains(other)),
    );
    const lines: string[] = [];
    for (const block of leafDirBlocks) {
      lines.push(
        ...extractTextWithLineBreaks(block, excludeRoots, skipArticleTitle),
      );
    }
    const deduped = dedupeSequentialLines(lines);
    if (deduped.length > 0) {
      return deduped;
    }
  }

  return dedupeSequentialLines(
    extractTextWithLineBreaks(container, excludeRoots, skipArticleTitle),
  );
}

interface ExtractedArticleText {
  title?: string;
  body: string;
}

function isInsideComposerOrOtherArticle(
  el: Element,
  focalStatusId?: string | null,
): boolean {
  if (el.closest('[contenteditable="true"], [role="textbox"]') !== null) {
    return true;
  }
  if (!focalStatusId) {
    return false;
  }
  const enclosingArticle = el.closest<HTMLElement>(
    'article[data-testid="tweet"]',
  );
  if (!enclosingArticle) {
    return false;
  }
  const statusId = extractStatusInfo(enclosingArticle)?.id;
  return Boolean(statusId && statusId !== focalStatusId);
}

function extractFullXArticle(
  root: ParentNode,
  focalStatusId?: string | null,
): ExtractedArticleText | null {
  const titleCandidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      `${ARTICLE_TITLE_SELECTOR}, [data-testid$="ArticleReadView"] h1, [data-testid$="ArticleReader"] h1`,
    ),
  );
  const titleEl =
    titleCandidates.find(
      (el) => !isInsideComposerOrOtherArticle(el, focalStatusId),
    ) ?? null;

  const bodyChunks = Array.from(
    root.querySelectorAll<HTMLElement>('[data-article-body-html]'),
  ).filter((el) => !isInsideComposerOrOtherArticle(el, focalStatusId));

  let bodyRoot: HTMLElement | null = null;
  if (bodyChunks.length === 0) {
    const bodyCandidates = Array.from(
      root.querySelectorAll<HTMLElement>(
        '[data-testid="longformRichTextComponent"], [data-testid$="ArticleRichTextView"], [data-testid="articleRichContent"], .x-article-body, [data-article-part="body"], [data-testid$="ArticleReadView"], [data-testid$="ArticleReader"], [data-contents="true"]',
      ),
    );
    bodyRoot =
      bodyCandidates.find(
        (el) => !isInsideComposerOrOtherArticle(el, focalStatusId),
      ) ?? null;
  }

  if (!titleEl && bodyChunks.length === 0 && !bodyRoot) {
    return null;
  }

  const rawTitle = normalizeInlineText(titleEl?.textContent);
  let title = rawTitle && !isNoiseText(rawTitle) ? rawTitle : undefined;

  const containers = bodyChunks.length > 0 ? bodyChunks : bodyRoot ? [bodyRoot] : [];
  const paragraphs: string[] = [];
  for (const container of containers) {
    paragraphs.push(
      ...extractBlockTextLines(container, {
        skipArticleTitle: true,
        structuredFirst: true,
      }),
    );
  }

  const cleanedParagraphs = dedupeSequentialLines(paragraphs);
  if (
    title &&
    cleanedParagraphs.length > 0 &&
    normalizeInlineText(cleanedParagraphs[0]) === title
  ) {
    cleanedParagraphs.shift();
  } else if (
    !title &&
    cleanedParagraphs.length >= 2 &&
    cleanedParagraphs[0]!.length <= 180
  ) {
    title = cleanedParagraphs.shift();
  }

  if (!title && cleanedParagraphs.length === 0) {
    return null;
  }

  return {
    ...(title ? { title } : {}),
    body: cleanedParagraphs.join('\n\n'),
  };
}

function extractArticlePreviewCard(
  article: HTMLElement,
): (ExtractedArticleText & { isQuoted: boolean }) | null {
  const tweetTextEls = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="tweetText"]'),
  );

  // 1. Direct articleCard testid
  const directCard = article.querySelector<HTMLElement>(
    '[data-testid="articleCard"]',
  );
  if (directCard) {
    const lines = extractBlockTextLines(directCard, {
      excludeRoots: tweetTextEls,
      structuredFirst: false,
    });
    if (lines.length > 0) {
      return {
        title: lines[0],
        body: lines.slice(1).join('\n'),
        isQuoted: isInsideQuotedTweetContainer(directCard, article),
      };
    }
  }

  // 2. Climb from [data-testid="article-cover-image"] to the enclosing card box
  const coverEls = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="article-cover-image"]'),
  );
  for (const coverEl of coverEls) {
    let cur: HTMLElement | null = coverEl.parentElement;
    while (cur && cur !== article) {
      if (
        cur.querySelector('[data-testid="User-Name"], [role="group"]') !== null
      ) {
        break;
      }
      const lines = extractBlockTextLines(cur, {
        excludeRoots: [coverEl, ...tweetTextEls],
        structuredFirst: false,
      });
      if (lines.length > 0) {
        return {
          title: lines[0],
          body: lines.slice(1).join('\n'),
          isQuoted: isInsideQuotedTweetContainer(cur, article),
        };
      }
      cur = cur.parentElement;
    }
  }

  // 3. Coverless X Article link (/article/<id> or /i/articles/<id>)
  const articleLinks = Array.from(
    article.querySelectorAll<HTMLAnchorElement>(
      'a[href*="/article/"], a[href*="/i/articles/"]',
    ),
  );
  for (const link of articleLinks) {
    let container: HTMLElement = link;
    const parent = link.parentElement;
    if (
      parent &&
      parent !== article &&
      parent.querySelector('[data-testid="User-Name"], [role="group"]') === null &&
      extractBlockTextLines(link, {
        excludeRoots: tweetTextEls,
        structuredFirst: false,
      }).length === 0
    ) {
      container = parent;
    }
    const lines = extractBlockTextLines(container, {
      excludeRoots: tweetTextEls,
      structuredFirst: false,
    });
    if (lines.length > 0) {
      return {
        title: lines[0],
        body: lines.slice(1).join('\n'),
        isQuoted: isInsideQuotedTweetContainer(container, article),
      };
    }
  }

  return null;
}

function extractLinkCardFallback(
  article: HTMLElement,
): ExtractedArticleText | null {
  const cardWrapper = article.querySelector<HTMLElement>(
    '[data-testid="card.wrapper"]',
  );
  if (cardWrapper && !isInsideQuotedTweetContainer(cardWrapper, article)) {
    const detailEl = cardWrapper.querySelector<HTMLElement>(
      '[data-testid="card.layoutLarge.detail"], [data-testid="card.layoutSmall.detail"]',
    );
    const lines = detailEl
      ? extractBlockTextLines(detailEl, { structuredFirst: false })
      : extractBlockTextLines(cardWrapper, { structuredFirst: false });

    if (lines.length > 0) {
      if (lines.length >= 2 && BARE_DOMAIN_RE.test(lines[0]!)) {
        const domain = lines[0]!;
        const title = lines[1]!;
        const rest = lines.slice(2);
        return {
          title,
          body:
            rest.length > 0
              ? `${rest.join('\n')}\n(${domain})`
              : `${title} (${domain})`,
        };
      }
      return {
        title: lines[0],
        body: lines.slice(1).join('\n') || lines[0]!,
      };
    }
  }

  const pollEl = article.querySelector<HTMLElement>('[data-testid="cardPoll"]');
  if (pollEl && !isInsideQuotedTweetContainer(pollEl, article)) {
    const lines = extractBlockTextLines(pollEl, { structuredFirst: false });
    if (lines.length > 0) {
      const joined = lines.join(' / ');
      return {
        title: `Poll: ${joined.slice(0, 72)}`,
        body: `Poll: ${joined}`,
      };
    }
  }

  return null;
}

function extractLastResortCardText(
  article: HTMLElement,
  author: { name: string; handle?: string },
): ExtractedArticleText | null {
  const lines = extractBlockTextLines(article, {
    structuredFirst: false,
  }).filter((line) => {
    if (
      line === author.name ||
      (author.handle && line === author.handle) ||
      PURE_METRIC_RE.test(line) ||
      PURE_REL_TIME_RE.test(line)
    ) {
      return false;
    }
    return line.length >= 2;
  });

  if (lines.length === 0) {
    return null;
  }

  return {
    title: lines[0],
    body: lines.slice(1).join('\n') || lines[0]!,
  };
}

function extractStatusInfo(
  article: HTMLElement,
): { id: string; url: string; linkEl: HTMLAnchorElement | null } | null {
  const statusLinks = Array.from(
    article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]'),
  ).filter((link) => /\/status\/\d+/.test(link.getAttribute('href') ?? ''));

  const articleLinks =
    statusLinks.length === 0
      ? Array.from(
          article.querySelectorAll<HTMLAnchorElement>(
            'a[href*="/article/"], a[href*="/i/articles/"]',
          ),
        ).filter((link) =>
          /\/(?:article|i\/articles)\/\d+/.test(link.getAttribute('href') ?? ''),
        )
      : [];

  const validLinks = statusLinks.length > 0 ? statusLinks : articleLinks;

  if (validLinks.length === 0) {
    return null;
  }

  // Prefer the outer tweet's timestamp permalink over any nested quoted-tweet links.
  const timeLink =
    validLinks.find(
      (link) =>
        link.querySelector('time') !== null &&
        !isInsideQuoteContainer(link, article),
    ) ??
    validLinks.find((link) => link.querySelector('time') !== null) ??
    validLinks.find((link) => !isInsideQuoteContainer(link, article)) ??
    validLinks[0] ??
    null;

  if (!timeLink) {
    return null;
  }

  const href = timeLink.getAttribute('href') ?? '';
  const idMatch = href.match(/\/(?:status|articles?)\/(\d+)/);
  if (!idMatch || !idMatch[1]) {
    return null;
  }

  const id = idMatch[1];
  let canonicalUrl = `https://x.com/i/status/${id}`;
  try {
    const parsed = new URL(href, 'https://x.com');
    const cleanPath = parsed.pathname.replace(
      /\/(analytics|photo\/\d+|video\/\d+|likes|retweets|quotes)$/,
      '',
    );
    canonicalUrl = `https://x.com${cleanPath}`;
  } catch {
    // Keep fallback canonicalUrl
  }

  return { id, url: canonicalUrl, linkEl: timeLink };
}

function extractAuthor(article: ParentNode): { name: string; handle?: string } {
  const userNameEl = article.querySelector<HTMLElement>('[data-testid="User-Name"]');
  if (!userNameEl) {
    return { name: 'X User' };
  }

  const textCandidates = Array.from(userNameEl.querySelectorAll('span, a'))
    .map((node) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter((text) => text.length > 0 && text !== '·');

  let handle: string | undefined;
  let name: string | undefined;

  for (const text of textCandidates) {
    if (/^@[A-Za-z0-9_]{1,30}$/.test(text)) {
      if (!handle) {
        handle = text;
      }
      continue;
    }
    if (
      !name &&
      !text.startsWith('@') &&
      !/^\d+[smhd]$/.test(text) &&
      text.toLowerCase() !== 'verified account'
    ) {
      name = text;
    }
  }

  if (!handle) {
    const profileLink = userNameEl.querySelector<HTMLAnchorElement>('a[href^="/"]');
    const href = profileLink?.getAttribute('href') ?? '';
    const seg = href.split('/').filter(Boolean)[0];
    if (seg && /^[A-Za-z0-9_]{1,30}$/.test(seg)) {
      handle = `@${seg}`;
    }
  }

  return {
    name: name ?? (handle ? handle.slice(1) : 'X User'),
    ...(handle ? { handle } : {}),
  };
}

function extractPostContent(
  article: HTMLElement,
  author: { name: string; handle?: string },
): { explicitTitle?: string; body: string } {
  // Ignore embedded tweets nested inside a full X Article rich-text body.
  const textEls = Array.from(
    article.querySelectorAll<HTMLElement>('[data-testid="tweetText"]'),
  ).filter((el) => el.closest(ARTICLE_VIEW_SELECTOR) === null);

  let mainTweetText = '';
  const quoteParts: string[] = [];

  if (textEls.length > 0) {
    const outerEls = textEls.filter((el) => !isInsideQuoteContainer(el, article));
    const quotedEls = textEls.filter((el) => isInsideQuoteContainer(el, article));

    if (outerEls.length > 0) {
      mainTweetText = outerEls
        .map((el) => el.textContent?.trim() ?? '')
        .filter(Boolean)
        .join('\n');
      for (const el of quotedEls) {
        const text = el.textContent?.trim() ?? '';
        if (text) {
          quoteParts.push(text);
        }
      }
    } else {
      // Preserve single/quoted tweetText behavior when tweet only contains quoted text.
      mainTweetText = textEls[0]?.textContent?.trim() ?? '';
      for (const el of textEls.slice(1)) {
        const text = el.textContent?.trim() ?? '';
        if (text) {
          quoteParts.push(text);
        }
      }
    }
  }

  let explicitTitle: string | undefined;
  let primaryBody = mainTweetText;

  // 1. Full X Article read view inside <article> (e.g. /status/<id> detail page)
  const fullArticle = extractFullXArticle(article);
  if (fullArticle) {
    explicitTitle = fullArticle.title;
    const bodyPieces = [mainTweetText, fullArticle.body].filter(Boolean);
    primaryBody = bodyPieces.join('\n\n') || fullArticle.title || '';
  } else {
    // 2. X Article timeline preview card
    const previewCard = extractArticlePreviewCard(article);
    if (previewCard) {
      if (previewCard.isQuoted) {
        if (previewCard.title) {
          quoteParts.push(previewCard.title);
        }
        if (previewCard.body && previewCard.body !== previewCard.title) {
          quoteParts.push(previewCard.body);
        }
      } else {
        explicitTitle = previewCard.title;
        if (mainTweetText) {
          const cardText = previewCard.body || previewCard.title || '';
          primaryBody =
            cardText && !mainTweetText.includes(cardText)
              ? `${mainTweetText}\n\n${cardText}`
              : mainTweetText;
        } else {
          primaryBody = previewCard.body || previewCard.title || '';
        }
      }
    }
  }

  // 3. Standard link card / poll fallback when no tweetText or article body exists
  if (!primaryBody && !explicitTitle) {
    const linkCard = extractLinkCardFallback(article);
    if (linkCard) {
      explicitTitle = linkCard.title;
      primaryBody = linkCard.body || linkCard.title || '';
    }
  }

  // 4. Last-resort filtered text fallback for unlabeled cards / future X DOM changes
  if (!primaryBody && !explicitTitle && quoteParts.length === 0) {
    const fallbackCard = extractLastResortCardText(article, author);
    if (fallbackCard) {
      explicitTitle = fallbackCard.title;
      primaryBody = fallbackCard.body || fallbackCard.title || '';
    }
  }

  if (quoteParts.length === 0) {
    return {
      ...(explicitTitle ? { explicitTitle } : {}),
      body: primaryBody,
    };
  }

  const quoteBlock = quoteParts
    .flatMap((q) => q.split('\n'))
    .map((line) => line.trim())
    .filter(Boolean)
    .map((q) => `> Quote: ${q}`)
    .join('\n');

  return {
    ...(explicitTitle ? { explicitTitle } : {}),
    body: primaryBody ? `${primaryBody}\n${quoteBlock}` : quoteBlock,
  };
}

function readTransitionContainerText(container: HTMLElement): string {
  const children = Array.from(container.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  if (children.length <= 1) {
    return container.textContent ?? '';
  }
  // During X's rolling counter animation, incoming and outgoing spans (e.g. "82" and "81")
  // coexist inside the container. Read only the active/resting child instead of concatenating
  // them into "8281".
  const visibleChildren = children.filter(
    (child) =>
      child.getAttribute('aria-hidden') !== 'true' &&
      child.style.opacity !== '0',
  );
  const candidates = visibleChildren.length > 0 ? visibleChildren : children;
  const resting = candidates.find((child) => {
    const transform = child.style.transform.trim();
    return (
      !transform ||
      /^translate(?:Y|3d)?\(\s*0(?:px|%)?(?:\s*,\s*0(?:px|%)?)*\s*\)/i.test(
        transform,
      )
    );
  });
  return (resting ?? candidates[0])?.textContent ?? '';
}

function readButtonMetric(
  article: HTMLElement,
  selector: string,
): number | undefined {
  const el = article.querySelector<HTMLElement>(selector);
  if (!el) {
    return undefined;
  }

  // Prefer aria-label first: X updates it atomically with the canonical count,
  // avoiding mid-animation concatenation (e.g. "8281") inside the rolling counter.
  const ariaLabel = el.getAttribute('aria-label')?.trim() ?? '';
  if (ariaLabel) {
    const ariaVal = parseMetricCount(ariaLabel);
    if (ariaVal !== undefined) {
      return ariaVal;
    }
  }

  const transitionContainer = el.querySelector<HTMLElement>(
    '[data-testid="app-text-transition-container"]',
  );
  if (transitionContainer) {
    // On X, a button with app-text-transition-container and a digit-free
    // aria-label (e.g. "Like" / "喜欢") means the count is 0 even while an
    // outgoing "1" span is still animating out.
    if (ariaLabel) {
      return 0;
    }
    return parseMetricCount(readTransitionContainerText(transitionContainer));
  }

  return parseMetricCount(el.textContent);
}

const BG_URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

function isExcludedMediaUrl(url: string): boolean {
  if (
    !isRenderableImageUrl(url) ||
    url.includes('/emoji/') ||
    url.includes('profile_images')
  ) {
    return true;
  }
  try {
    const parsed = new URL(url);
    if (parsed.pathname.toLowerCase().endsWith('.svg')) {
      return true;
    }
  } catch {
    // data:image/ URLs are already validated by isRenderableImageUrl
  }
  return false;
}

function extractVideoPosterUrl(
  container: HTMLElement,
  videoEl: HTMLVideoElement | null,
): string | null {
  const posterAttr = (
    videoEl?.getAttribute('poster') ||
    videoEl?.poster ||
    ''
  ).trim();
  if (posterAttr && !isExcludedMediaUrl(posterAttr)) {
    return posterAttr;
  }

  const imgs = container.querySelectorAll<HTMLImageElement>('img');
  for (const img of imgs) {
    if (
      img.closest(
        '[data-testid="User-Name"], [data-testid="Tweet-User-Avatar"], svg',
      ) !== null
    ) {
      continue;
    }
    const src = (img.getAttribute('src') || img.src || '').trim();
    if (src && !isExcludedMediaUrl(src)) {
      return src;
    }
  }

  const bgElements = [
    container,
    ...Array.from(container.querySelectorAll<HTMLElement>('*')),
  ];
  for (const el of bgElements) {
    const bgImage = el.style?.backgroundImage;
    if (!bgImage || !bgImage.includes('url(')) {
      continue;
    }
    BG_URL_RE.lastIndex = 0;
    let match = BG_URL_RE.exec(bgImage);
    while (match) {
      const candidate = (match[2] ?? '').trim();
      if (candidate && !isExcludedMediaUrl(candidate)) {
        return candidate;
      }
      match = BG_URL_RE.exec(bgImage);
    }
  }

  return null;
}

function extractPlayableVideoUrl(
  videoEl: HTMLVideoElement | null,
): string | null {
  if (!videoEl) {
    return null;
  }
  const candidates: Array<string | null | undefined> = [
    videoEl.getAttribute('src'),
    videoEl.currentSrc,
    ...Array.from(
      videoEl.querySelectorAll<HTMLSourceElement>('source[src]'),
    ).map((source) => source.getAttribute('src')),
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && isDirectPlayableVideoUrl(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

function hasGifMarker(container: HTMLElement): boolean {
  if (/gif/i.test(container.getAttribute('aria-label') ?? '')) {
    return true;
  }
  const labeled = container.querySelectorAll<HTMLElement>('[aria-label]');
  for (const el of labeled) {
    if (/gif/i.test(el.getAttribute('aria-label') ?? '')) {
      return true;
    }
  }
  const leaves = container.querySelectorAll<HTMLElement>('span, div');
  for (const el of leaves) {
    if (
      el.children.length === 0 &&
      el.textContent?.trim().toUpperCase() === 'GIF'
    ) {
      return true;
    }
  }
  return false;
}

function extractMedia(root: ParentNode): UnifiedMediaItem[] | undefined {
  const items: UnifiedMediaItem[] = [];
  const seenImageUrls = new Set<string>();

  const imgs = root.querySelectorAll<HTMLImageElement>(
    '[data-testid="tweetPhoto"] img, [data-testid="article-cover-image"] img, [data-testid="card.layoutLarge.media"] img, [data-testid="card.layoutSmall.media"] img, [data-testid$="ArticleReadView"] img, [data-testid$="ArticleRichTextView"] img, [data-article-part="body"] img, [data-article-body-html] img, img[src*="pbs.twimg.com/media/"], img[src*="pbs.twimg.com/card_img/"]',
  );
  for (const img of imgs) {
    if (
      img.closest(
        '[data-testid="User-Name"], [data-testid="Tweet-User-Avatar"], [data-testid="videoPlayer"], [data-testid="videoComponent"]',
      ) !== null
    ) {
      continue;
    }
    const url = (img.getAttribute('src') || img.src || '').trim();
    if (!url || isExcludedMediaUrl(url) || seenImageUrls.has(url)) {
      continue;
    }
    seenImageUrls.add(url);
    const alt = img.getAttribute('alt')?.trim();
    items.push({
      type: 'image',
      url,
      ...(alt ? { alt } : {}),
    });
  }

  const videoComponents = Array.from(
    root.querySelectorAll<HTMLElement>('[data-testid="videoComponent"]'),
  ).filter(
    (comp, _idx, all) =>
      !all.some((other) => other !== comp && other.contains(comp)),
  );
  const videoPlayers = Array.from(
    root.querySelectorAll<HTMLElement>('[data-testid="videoPlayer"]'),
  ).filter(
    (player) =>
      !videoComponents.some(
        (comp) => comp === player || comp.contains(player),
      ),
  );
  const videoContainers: HTMLElement[] = [...videoComponents, ...videoPlayers];
  const standaloneVideos = Array.from(
    root.querySelectorAll<HTMLVideoElement>('video'),
  ).filter(
    (video) =>
      !videoContainers.some(
        (container) => container === video || container.contains(video),
      ),
  );

  const videoUnits: Array<{
    container: HTMLElement;
    video: HTMLVideoElement | null;
  }> = [
    ...videoContainers.map((container) => ({
      container,
      video: container.querySelector<HTMLVideoElement>('video'),
    })),
    ...standaloneVideos.map((video) => ({
      container: video,
      video,
    })),
  ];

  const seenVideoKeys = new Set<string>();
  let emittedPosterlessVideo = false;

  for (const unit of videoUnits) {
    const videoEl = unit.video;
    const posterUrl = extractVideoPosterUrl(unit.container, videoEl);
    const playableUrl = extractPlayableVideoUrl(videoEl);
    const hasPlayButton =
      unit.container.querySelector('[data-testid="playButton"]') !== null;

    if (!videoEl && !posterUrl && !playableUrl && !hasPlayButton) {
      continue;
    }

    const videoKey = posterUrl || playableUrl || '';
    if (videoKey) {
      if (seenVideoKeys.has(videoKey)) {
        continue;
      }
      seenVideoKeys.add(videoKey);
    } else {
      if (emittedPosterlessVideo) {
        continue;
      }
      emittedPosterlessVideo = true;
    }

    const isGif =
      isGifVideoUrl(playableUrl) ||
      Boolean(posterUrl?.includes('tweet_video_thumb')) ||
      hasGifMarker(unit.container);

    if (posterUrl && seenImageUrls.has(posterUrl)) {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (items[i]?.type === 'image' && items[i]?.url === posterUrl) {
          items.splice(i, 1);
        }
      }
      seenImageUrls.delete(posterUrl);
    }

    items.push({
      type: 'video',
      url: posterUrl ?? '',
      alt: isGif ? 'GIF' : 'Video',
      ...(playableUrl ? { playableUrl } : {}),
      ...(isGif ? { isGif: true } : {}),
    });
  }

  return items.length > 0 ? items : undefined;
}

function mediaDedupeKey(item: UnifiedMediaItem): string {
  return `${item.type}|${item.url}|${item.playableUrl ?? ''}`;
}

function isPosterlessVideoPlaceholder(item: UnifiedMediaItem): boolean {
  return item.type === 'video' && !item.url && !item.playableUrl;
}

function mergeMediaItems(
  base: UnifiedPost['media'],
  extra: UnifiedPost['media'],
): UnifiedPost['media'] {
  if (!extra || extra.length === 0) {
    return base;
  }
  if (!base || base.length === 0) {
    return extra;
  }
  let merged = [...base];
  const seen = new Set(merged.map(mediaDedupeKey));
  for (const item of extra) {
    if (item.type === 'video' && !isPosterlessVideoPlaceholder(item)) {
      if (merged.some(isPosterlessVideoPlaceholder)) {
        merged = merged.filter((m) => !isPosterlessVideoPlaceholder(m));
        seen.delete('video||');
      }

      const matchIdx = merged.findIndex(
        (m) =>
          m.type === 'video' &&
          ((item.url && m.url === item.url) ||
            (item.playableUrl && m.playableUrl === item.playableUrl)),
      );
      if (matchIdx !== -1) {
        const prev = merged[matchIdx]!;
        const isGif = Boolean(prev.isGif || item.isGif);
        const updated: UnifiedMediaItem = {
          type: 'video',
          url: prev.url || item.url,
          alt: isGif ? 'GIF' : (prev.alt ?? item.alt),
          ...(prev.playableUrl || item.playableUrl
            ? { playableUrl: prev.playableUrl || item.playableUrl }
            : {}),
          ...(isGif ? { isGif: true } : {}),
        };
        seen.delete(mediaDedupeKey(prev));
        merged[matchIdx] = updated;
        seen.add(mediaDedupeKey(updated));
        continue;
      }
    } else if (
      isPosterlessVideoPlaceholder(item) &&
      merged.some((m) => m.type === 'video' && !isPosterlessVideoPlaceholder(m))
    ) {
      continue;
    }

    const key = mediaDedupeKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

function extractArticleContainerMedia(
  root: ParentNode,
  focalStatusId: string,
): UnifiedPost['media'] {
  const containers = Array.from(
    root.querySelectorAll<HTMLElement>(
      `${ARTICLE_VIEW_SELECTOR}, [data-testid="article-cover-image"]`,
    ),
  ).filter((el) => !isInsideComposerOrOtherArticle(el, focalStatusId));

  let collected: UnifiedPost['media'];
  for (const container of containers) {
    collected = mergeMediaItems(collected, extractMedia(container));
  }
  return collected;
}

function extractStandaloneArticleAuthor(
  root: ParentNode,
  pathname: string,
): { name: string; handle?: string } {
  const userNameEls = Array.from(
    root.querySelectorAll<HTMLElement>('[data-testid="User-Name"]'),
  );
  const focalUserName =
    userNameEls.find((el) => el.closest('article[data-testid="tweet"]') === null) ??
    null;
  if (focalUserName) {
    const parent = focalUserName.parentElement ?? focalUserName;
    const author = extractAuthor(parent);
    if (author.name !== 'X User' || author.handle) {
      return author;
    }
  }
  const seg = pathname.split('/').filter(Boolean)[0];
  if (seg && seg !== 'i' && /^[A-Za-z0-9_]{1,30}$/.test(seg)) {
    return { name: seg, handle: `@${seg}` };
  }
  return { name: 'X Article' };
}

function normalizeXTab(label: string, index: number): SiteTab {
  const trimmed = label.replace(/\s+/g, ' ').trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'for you' || trimmed === '为你推荐' || trimmed === '推荐') {
    return { key: 'for-you', label: trimmed, kind: 'feed' };
  }
  if (lower === 'following' || trimmed === '正在关注' || trimmed === '关注') {
    return { key: 'following', label: trimmed, kind: 'feed' };
  }
  return {
    key: `list-${slugifyTabLabel(trimmed, index + 1)}`,
    label: trimmed,
    kind: 'list',
  };
}

export class XAdapter implements PlatformAdapter {
  readonly id = 'x';
  readonly displayName = 'x.com';
  readonly mode = 'dom-observer-overlay' as const;

  private readonly doc: Document;
  private readonly win: Window;
  private readonly videoGuard = new VideoMuteGuard();
  private readonly scanRunner: ThrottledRunner;
  private postsByTab = new Map<string, Map<string, UnifiedPost>>();
  private tabTouchOrder: string[] = [];
  private liveArticles = new Map<string, HTMLElement>();
  private likedState = new Map<string, boolean>();
  private bookmarkedState = new Map<string, boolean>();
  private expandableState = new Map<string, boolean>();
  private tabElements = new Map<string, HTMLElement>();
  private cachedTabs: SiteTab[] = [...DEFAULT_X_TABS];
  private activeTabKey = 'for-you';
  private paused = false;
  private lastEmittedTabKey: string | null = null;
  private lastEmittedPosts: UnifiedPost[] = [];
  private pendingTabSwitch: {
    targetKey: string;
    fromKey: string;
    previousIds: Set<string>;
    startedAt: number;
    sawEmpty: boolean;
  } | null = null;
  private pendingHomeSubTab: {
    key: 'for-you' | 'following';
    startedAt: number;
  } | null = null;

  private observer: MutationObserver | null = null;
  private onUpdateCb: ((posts: UnifiedPost[]) => void) | null = null;
  private tabListeners = new Set<(tabs: SiteTab[], activeTabKey: string) => void>();
  private lastLoadMoreAt = 0;
  private commentRequest: {
    id: string;
    from: string;
    scrollY: number;
    entered: boolean;
    returning: boolean;
    previousCards: Map<string, HTMLElement>;
    previousReplyIds: Set<string>;
    status: NonNullable<UnifiedPost['commentStatus']>;
  } | null = null;
  private commentTimer: ReturnType<typeof setTimeout> | undefined;
  private nextCommentId: string | null = null;
  private replyCards = new WeakMap<HTMLElement, { id: string; threadId: string }>();

  constructor(doc: Document = document, win: Window = window) {
    this.doc = doc;
    this.win = win;
    this.scanRunner = createThrottledRunner(() => this.scanNow(), SCAN_THROTTLE_MS);
  }

  matches(url: URL): boolean {
    return detectSiteFromUrl(url.href) === this.id;
  }

  getActiveTabKey(): string {
    return this.activeTabKey;
  }

  private getLocationPathname(): string {
    try {
      return this.win.location?.pathname ?? '';
    } catch {
      return '';
    }
  }

  getTabs(): SiteTab[] {
    if (this.commentRequest) return [...this.cachedTabs];
    const currentPath = this.getLocationPathname();
    const onHistoryPage = isHistoryPath(currentPath);
    const historyLink = this.doc.querySelector<HTMLAnchorElement>(
      'a[href="/i/history"], a[href^="https://x.com/i/history"]',
    );

    const tabEls = Array.from(
      this.doc.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'),
    );
    const listLinks = Array.from(
      this.doc.querySelectorAll<HTMLElement>(
        'a[data-testid="AppTabBar_Lists_Link"], nav a[href$="/lists"], a[href*="/i/lists/"]',
      ),
    );
    if (tabEls.length === 0 && listLinks.length === 0) {
      if (!this.cachedTabs.some((t) => t.key === HISTORY_TAB.key)) {
        this.cachedTabs = [...this.cachedTabs, HISTORY_TAB];
      }
      if (historyLink) {
        this.tabElements.set('history', historyLink);
      }
      if (onHistoryPage) {
        this.tabElements.delete('for-you');
        this.tabElements.delete('following');
        const guardActive =
          this.pendingTabSwitch !== null &&
          Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;
        if (!(guardActive && this.pendingTabSwitch?.fromKey === 'history')) {
          this.activeTabKey = 'history';
        }
      }
      return [...this.cachedTabs];
    }

    const nextTabs: SiteTab[] = [];
    const nextElements = new Map<string, HTMLElement>();
    const seenKeys = new Set<string>();
    const seenPathnames = new Set<string>();
    let detectedActive: string | null = null;

    if (onHistoryPage) {
      const homeSeeds: SiteTab[] = [
        { key: 'for-you', label: 'For you', kind: 'feed' },
        { key: 'following', label: 'Following', kind: 'feed' },
      ];
      for (const seed of homeSeeds) {
        seenKeys.add(seed.key);
        nextTabs.push(seed);
      }
      detectedActive = 'history';
    } else {
      tabEls.forEach((el, idx) => {
        const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        if (!label) {
          return;
        }
        const tab = normalizeXTab(label, idx);
        let uniqueKey = tab.key;
        if (seenKeys.has(uniqueKey)) {
          uniqueKey = `${tab.key}-${idx + 1}`;
        }
        seenKeys.add(uniqueKey);
        const rawHref =
          el.getAttribute('href') ??
          el.querySelector<HTMLAnchorElement>('a[href]')?.getAttribute('href') ??
          '';
        if (rawHref) {
          try {
            seenPathnames.add(new URL(rawHref, 'https://x.com').pathname);
          } catch {
            // Ignore malformed href.
          }
        }

        const finalTab: SiteTab = { ...tab, key: uniqueKey };
        nextTabs.push(finalTab);
        nextElements.set(uniqueKey, el);

        if (el.getAttribute('aria-selected') === 'true') {
          detectedActive = uniqueKey;
        }
      });
    }

    for (const el of listLinks) {
      if (el.closest('[role="tablist"]') !== null) {
        continue;
      }
      const rawHref = el.getAttribute('href') ?? '';
      if (!rawHref) {
        continue;
      }
      let pathname = '';
      try {
        pathname = new URL(rawHref, 'https://x.com').pathname;
      } catch {
        continue;
      }
      if (!pathname || seenPathnames.has(pathname)) {
        continue;
      }

      const rawLabel = (
        el.textContent ||
        el.getAttribute('aria-label') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();

      let listTab: SiteTab | null = null;
      const listIdMatch = pathname.match(/\/i\/lists\/(\d+)/);
      if (listIdMatch?.[1]) {
        listTab = {
          key: `list-${listIdMatch[1]}`,
          label: rawLabel || `List ${listIdMatch[1]}`,
          kind: 'list',
        };
      } else if (pathname.endsWith('/lists')) {
        listTab = {
          key: 'lists',
          label: rawLabel || 'Lists',
          kind: 'list',
        };
      }

      if (!listTab || seenKeys.has(listTab.key)) {
        continue;
      }
      seenKeys.add(listTab.key);
      seenPathnames.add(pathname);
      nextTabs.push(listTab);
      nextElements.set(listTab.key, el);
    }

    if (!seenKeys.has(HISTORY_TAB.key)) {
      seenKeys.add(HISTORY_TAB.key);
      nextTabs.push(HISTORY_TAB);
    }
    if (historyLink) {
      nextElements.set(HISTORY_TAB.key, historyLink);
    }

    if (nextTabs.length > 0) {
      this.cachedTabs = nextTabs;
      this.tabElements = nextElements;

      if (!detectedActive) {
        const listIdMatch = currentPath.match(/\/i\/lists\/(\d+)/);
        if (listIdMatch?.[1] && nextElements.has(`list-${listIdMatch[1]}`)) {
          detectedActive = `list-${listIdMatch[1]}`;
        } else if (currentPath.endsWith('/lists') && nextElements.has('lists')) {
          detectedActive = 'lists';
        }
      }

      const guardActive =
        this.pendingTabSwitch !== null &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS;

      if (
        guardActive &&
        detectedActive === this.pendingTabSwitch?.fromKey
      ) {
        this.activeTabKey = this.pendingTabSwitch.targetKey;
      } else if (detectedActive) {
        this.activeTabKey = detectedActive;
      } else if (!nextTabs.some((t) => t.key === this.activeTabKey) && nextTabs[0]) {
        this.activeTabKey = nextTabs[0].key;
      }
    }

    return [...this.cachedTabs];
  }

  subscribeTabs(
    cb: (tabs: SiteTab[], activeTabKey: string) => void,
  ): () => void {
    this.tabListeners.add(cb);
    cb(this.getTabs(), this.activeTabKey);
    return () => {
      this.tabListeners.delete(cb);
    };
  }

  switchTab(tabKey: string): void {
    this.nextCommentId = null;
    this.clearCommentRequest();
    const prevKey = this.activeTabKey;
    this.getTabs();
    const targetEl = this.tabElements.get(tabKey);

    if (tabKey !== prevKey) {
      const currentArticles = Array.from(
        this.doc.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
      );
      const previousIds = new Set<string>();
      for (const article of currentArticles) {
        const info = extractStatusInfo(article);
        if (info?.id) {
          previousIds.add(info.id);
        }
      }
      this.pendingTabSwitch = {
        targetKey: tabKey,
        fromKey: prevKey,
        previousIds,
        startedAt: Date.now(),
        sawEmpty: false,
      };
    }

    this.activeTabKey = tabKey;

    if (targetEl && targetEl.isConnected) {
      this.pendingHomeSubTab = null;
      targetEl.click();
    } else if (tabKey === 'history') {
      this.pendingHomeSubTab = null;
      if (!isHistoryPath(this.getLocationPathname())) {
        const liveHistoryLink = this.doc.querySelector<HTMLAnchorElement>(
          'a[href="/i/history"], a[href^="https://x.com/i/history"]',
        );
        if (liveHistoryLink && liveHistoryLink.isConnected) {
          liveHistoryLink.click();
        } else {
          try {
            this.win.location.assign(X_HISTORY_URL);
          } catch {
            // Ignore navigation errors in synthetic environments.
          }
        }
      }
    } else if (tabKey === 'for-you' || tabKey === 'following') {
      this.pendingHomeSubTab = { key: tabKey, startedAt: Date.now() };
      const homeLink = this.doc.querySelector<HTMLElement>(
        'a[data-testid="AppTabBar_Home_Link"], nav a[href="/home"]',
      );
      if (homeLink && homeLink.isConnected) {
        homeLink.click();
      } else {
        try {
          this.win.location.assign(X_HOME_URL);
        } catch {
          // Ignore navigation errors in synthetic environments.
        }
      }
    }
    try {
      this.win.scrollTo({ top: 0 });
    } catch {
      // Ignore environments where window.scrollTo is not implemented.
    }

    this.notifyTabListeners();
    this.touchTab(tabKey);
    this.emitPostsIfChanged();
    this.scheduleScan();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      this.scanRunner.cancel();
    } else {
      this.scheduleScan();
    }
  }

  start(onUpdate: (posts: UnifiedPost[]) => void): () => void {
    this.onUpdateCb = onUpdate;
    mountHostStyle(this.doc, X_HOST_STYLE_ID, X_HOST_CSS);

    this.scanNow();

    if (typeof MutationObserver !== 'undefined') {
      const root = this.doc.body ?? this.doc.documentElement;
      if (root) {
        this.observer = new MutationObserver((records) => {
          if (this.paused || isDeskCamoOnlyMutation(records)) {
            return;
          }
          this.scheduleScan();
        });
        this.observer.observe(root, {
          childList: true,
          subtree: true,
        });
      }
    }

    return () => {
      this.nextCommentId = null;
      this.clearCommentRequest();
      this.scanRunner.cancel();
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.videoGuard.restoreAll();
      this.liveArticles.clear();
      this.onUpdateCb = null;
      this.lastEmittedTabKey = null;
      this.lastEmittedPosts = [];
      this.paused = false;
      unmountHostStyle(this.doc, X_HOST_STYLE_ID);
    };
  }

  loadMore(): void {
    if (this.commentRequest) return;
    this.scrollHost();
  }

  private scrollHost(): void {
    const now = Date.now();
    if (now - this.lastLoadMoreAt < LOAD_MORE_COOLDOWN_MS) {
      return;
    }
    this.lastLoadMoreAt = now;
    const step = Math.max((this.win.innerHeight || 800) * 0.85, 720);
    try {
      this.win.scrollBy({
        top: step,
        behavior: 'instant' as ScrollBehavior,
      });
    } catch {
      // Ignore environments where window.scrollBy is not implemented.
    }
  }

  isPostLiked(postId: string): boolean {
    return this.likedState.get(postId) ?? false;
  }

  loadComments(postId: string): void {
    const post = this.getOrCreateTabMap(this.activeTabKey).get(postId);
    if (!post) return;
    const onThread = this.getDetailFocalStatusId() === postId;
    const prior = this.commentRequest;
    if (prior?.id === postId && prior.status === 'loading') return;
    // Switching cached posts while X is on a different thread would lose the return path.
    if (prior && prior.id !== postId && prior.entered && this.win.location.href !== prior.from) {
      this.nextCommentId = postId;
      this.returnFromComments();
      return;
    }
    const request = prior?.id === postId ? prior : {
      id: postId, from: this.win.location.href, scrollY: this.win.scrollY,
      entered: onThread, returning: false, previousCards: new Map(onThread ? [] : this.liveArticles),
      previousReplyIds: new Set<string>(),
      status: 'loading' as const,
    };
    this.commentRequest = request;
    request.previousReplyIds = new Set(post.comments?.map(c => c.id));
    request.status = 'loading';
    clearTimeout(this.commentTimer);
    this.commentTimer = setTimeout(() => {
      if (this.commentRequest === request) {
        request.status = 'unavailable';
        this.emitPostsIfChanged();
      }
    }, 6500);
    if (onThread) {
      if (prior || post.comments?.length) this.scrollHost();
      this.scheduleScan();
    } else {
      const article = this.findLiveArticle(postId);
      const link = article && extractStatusInfo(article)?.linkEl;
      if (link) link.click();
      else {
        clearTimeout(this.commentTimer);
        request.status = 'unavailable';
      }
    }
    this.emitPostsIfChanged();
  }

  isReadingRequestedComments(): boolean {
    const target = this.commentRequest;
    if (!target) return false;
    return parseXDetailRouteId(this.getLocationPathname()) === target.id;
  }

  returnFromComments(): void {
    const request = this.commentRequest;
    if (!request) return;
    if (this.getDetailFocalStatusId() === request.id && this.win.location.href !== request.from) {
      if (request.returning) return;
      request.returning = true;
      this.win.history.back();
    } else {
      this.clearCommentRequest();
      this.emitPostsIfChanged();
    }
  }

  private clearCommentRequest(): void {
    clearTimeout(this.commentTimer);
    this.commentRequest = null;
  }

  isPostBookmarked(postId: string): boolean {
    return this.bookmarkedState.get(postId) ?? false;
  }

  canExpandPost(postId: string): boolean {
    return this.expandableState.get(postId) ?? false;
  }

  expandPost(postId: string): boolean {
    const article = this.findLiveArticle(postId);
    if (!article) {
      return false;
    }
    const btn = findShowMoreButton(article);
    if (!btn) {
      return false;
    }
    btn.click();
    this.scheduleScan();
    return true;
  }

  triggerAction(postId: string, action: 'like' | 'bookmark' | 'open'): void {
    const article = this.findLiveArticle(postId);
    const post = this.getOrCreateTabMap(this.activeTabKey).get(postId);

    if (action === 'like') {
      const btn = article?.querySelector<HTMLElement>(
        '[data-testid="like"], [data-testid="unlike"]',
      );
      if (btn) {
        const wasLiked = btn.getAttribute('data-testid') === 'unlike';
        const nextLiked = !wasLiked;
        btn.click();
        this.likedState.set(postId, nextLiked);
        if (post) {
          const domLikes = article
            ? readButtonMetric(
                article,
                '[data-testid="like"], [data-testid="unlike"]',
              )
            : undefined;
          const fallbackLikes =
            post.metrics.likes !== undefined
              ? Math.max(0, post.metrics.likes + (nextLiked ? 1 : -1))
              : nextLiked
                ? 1
                : 0;
          const nextLikes =
            domLikes !== undefined && domLikes !== post.metrics.likes
              ? domLikes
              : fallbackLikes;
          if (post.liked !== nextLiked || post.metrics.likes !== nextLikes) {
            this.getOrCreateTabMap(this.activeTabKey).set(postId, {
              ...post,
              liked: nextLiked,
              metrics: {
                ...post.metrics,
                likes: nextLikes,
              },
            });
            this.emitPostsIfChanged();
          }
        }
        this.scheduleScan();
      }
      return;
    }

    if (action === 'bookmark') {
      const btn = article?.querySelector<HTMLElement>(
        '[data-testid="bookmark"], [data-testid="removeBookmark"]',
      );
      if (btn) {
        const wasBookmarked =
          btn.getAttribute('data-testid') === 'removeBookmark';
        const nextBookmarked = !wasBookmarked;
        btn.click();
        this.bookmarkedState.set(postId, nextBookmarked);
        if (post && post.bookmarked !== nextBookmarked) {
          this.getOrCreateTabMap(this.activeTabKey).set(postId, {
            ...post,
            bookmarked: nextBookmarked,
          });
          this.emitPostsIfChanged();
        }
        this.scheduleScan();
      }
      return;
    }

    if (action === 'open') {
      const statusLink = article
        ? extractStatusInfo(article)?.linkEl ?? null
        : null;
      if (statusLink && statusLink.isConnected) {
        statusLink.click();
        return;
      }
      if (post?.url) {
        try {
          this.win.location.assign(post.url);
        } catch {
          // Ignore navigation errors in synthetic environments.
        }
      }
    }
  }

  notifyUrlChange(): void {
    this.scheduleScan();
  }

  /** Exposed for deterministic unit testing and immediate refresh. */
  scanNow(): void {
    this.scanRunner.markRun();
    this.videoGuard.muteAndPause(this.doc);
    const request = this.commentRequest;
    if (request) {
      if (this.getDetailFocalStatusId() === request.id) {
        request.entered = true;
      } else if (request.entered || this.win.location.href !== request.from) {
        if (this.win.location.href === request.from && request.scrollY !== this.win.scrollY) {
          this.win.scrollTo({ top: request.scrollY, behavior: 'instant' });
        }
        this.clearCommentRequest();
        if (this.win.location.href !== request.from) this.nextCommentId = null;
      }
    }

    const prevTabsJson = JSON.stringify(this.cachedTabs);
    const prevActiveTab = this.activeTabKey;
    this.getTabs();
    if (this.pendingHomeSubTab) {
      if (Date.now() - this.pendingHomeSubTab.startedAt >= TAB_SWITCH_GUARD_MS) {
        this.pendingHomeSubTab = null;
      } else if (!isHistoryPath(this.getLocationPathname())) {
        const targetHomeKey = this.pendingHomeSubTab.key;
        const homeTabEl = this.tabElements.get(targetHomeKey);
        if (homeTabEl && homeTabEl.isConnected) {
          this.pendingHomeSubTab = null;
          if (homeTabEl.getAttribute('aria-selected') !== 'true') {
            this.switchTab(targetHomeKey);
            return;
          }
          this.activeTabKey = targetHomeKey;
        }
      }
    }
    if (
      JSON.stringify(this.cachedTabs) !== prevTabsJson ||
      this.activeTabKey !== prevActiveTab
    ) {
      this.notifyTabListeners();
    }

    const tabKey = this.activeTabKey;
    this.touchTab(tabKey);
    const focalStatusId = this.getDetailFocalStatusId();
    const articleRoot = focalStatusId
      ? this.doc.querySelector('[data-testid="primaryColumn"]') ?? this.doc.querySelector('main') ?? this.doc
      : this.doc;
    const articles = Array.from(
      articleRoot.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
    );
    const parsedEntries: Array<{ article: HTMLElement; post: UnifiedPost }> = [];
    const suggestedHeading = focalStatusId && Array.from(articleRoot.querySelectorAll('h2, [role="heading"]'))
      .find(el => /^(discover more|more posts|发现更多|探索更多|更多帖子)$/i.test(el.textContent?.trim() || ''));
    this.liveArticles.clear();
    for (const article of articles) {
      if (suggestedHeading && (suggestedHeading.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      if (article.parentElement?.closest('article[data-testid="tweet"]')) continue;
      if (focalStatusId && article.querySelector('[data-testid="promotedIndicator"]')) continue;
      const parsed = this.parseArticle(article, tabKey);
      if (parsed) {
        if (!focalStatusId && this.replyCards.get(article)?.id === parsed.id) continue;
        this.liveArticles.set(parsed.id, article);
        parsedEntries.push({ article, post: parsed });
      }
    }

    if (this.pendingTabSwitch) {
      if (parsedEntries.length === 0) {
        this.pendingTabSwitch.sawEmpty = true;
        this.emitPostsIfChanged();
        return;
      }
      const hasFreshTweet = parsedEntries.some(
        (entry) => !this.pendingTabSwitch!.previousIds.has(entry.post.id),
      );
      if (
        !hasFreshTweet &&
        !this.pendingTabSwitch.sawEmpty &&
        Date.now() - this.pendingTabSwitch.startedAt < TAB_SWITCH_GUARD_MS
      ) {
        this.emitPostsIfChanged();
        return;
      }
      this.pendingTabSwitch = null;
    }

    const tabMap = this.getOrCreateTabMap(tabKey);
    const primaryRoot = focalStatusId
      ? (this.doc.querySelector<HTMLElement>(
          '[data-testid="primaryColumn"], main',
        ) ?? this.doc.body)
      : null;
    const docArticle =
      focalStatusId && primaryRoot
        ? extractFullXArticle(primaryRoot, focalStatusId)
        : null;

    let seenFocal = false;
    let seenReply = false;
    const focalReplies: UnifiedComment[] = [];
    const seenInDomIds = new Set<string>();

    // Standalone /article/<id> or /i/articles/<id> view without a focal <article data-testid="tweet">.
    if (
      focalStatusId &&
      docArticle &&
      !parsedEntries.some((entry) => entry.post.id === focalStatusId)
    ) {
      seenFocal = true;
      seenInDomIds.add(focalStatusId);
      const existing = tabMap.get(focalStatusId);
      const pathname = this.getLocationPathname();
      const author = primaryRoot
        ? extractStandaloneArticleAuthor(primaryRoot, pathname)
        : { name: 'X Article' };
      const media = primaryRoot
        ? extractArticleContainerMedia(primaryRoot, focalStatusId)
        : undefined;
      const standaloneTime = primaryRoot
        ? (Array.from(primaryRoot.querySelectorAll<HTMLElement>('time')).find(
            (el) => el.closest('article[data-testid="tweet"]') === null,
          ) ?? null)
        : null;
      const publishedAt =
        standaloneTime?.getAttribute('datetime') ??
        standaloneTime?.textContent?.trim() ??
        existing?.publishedAt ??
        '';
      const resolvedBody =
        docArticle.body ||
        docArticle.title ||
        (media ? `[${media.length} media attachment(s)]` : '');
      const firstLine = resolvedBody.split('\n')[0]?.trim().slice(0, 72);
      const resolvedTitle =
        docArticle.title?.slice(0, 180) ||
        firstLine ||
        (author.handle ? `${author.name} (${author.handle})` : author.name);
      const mergedMedia = mergeMediaItems(existing?.media, media);

      const standalonePost: UnifiedPost = {
        id: focalStatusId,
        platform: 'x',
        tabKey,
        title: resolvedTitle,
        body: resolvedBody,
        author:
          author.name !== 'X Article'
            ? author
            : (existing?.author ?? author),
        publishedAt,
        metrics: existing?.metrics ?? {},
        ...(mergedMedia ? { media: mergedMedia } : {}),
        ...(existing?.comments ? { comments: existing.comments } : {}),
        url: pathname ? `https://x.com${pathname}` : `https://x.com/i/status/${focalStatusId}`,
        liked: existing?.liked ?? false,
        bookmarked: existing?.bookmarked ?? false,
        canExpand: false,
        isExpanded: false,
        canNativeAction: false,
      };
      if (!existing || !arePostsEqual(existing, standalonePost)) {
        tabMap.set(focalStatusId, standalonePost);
      }
      this.syncPostActionState(standalonePost);
    }

    for (const { article, post: parsed } of parsedEntries) {
      if (focalStatusId && parsed.id === focalStatusId) {
        seenFocal = true;
        seenInDomIds.add(parsed.id);
        const existing = tabMap.get(parsed.id);
        let enriched: UnifiedPost = {
          ...parsed,
          comments: existing?.comments ?? parsed.comments,
        };
        if (docArticle) {
          const isPlaceholderBody =
            !enriched.body || /^\[\d+ media attachment\(s\)\]$/.test(enriched.body);
          const nextTitle =
            docArticle.title &&
            (isPlaceholderBody ||
              enriched.title ===
                (enriched.author.handle
                  ? `${enriched.author.name} (${enriched.author.handle})`
                  : enriched.author.name) ||
              docArticle.body.length > enriched.body.length)
              ? docArticle.title.slice(0, 180)
              : enriched.title;
          let nextBody = enriched.body;
          if (docArticle.body && (isPlaceholderBody || docArticle.body.length > enriched.body.length)) {
            nextBody = docArticle.body;
          } else if (isPlaceholderBody && docArticle.title) {
            nextBody = docArticle.title;
          }
          const extraMedia = primaryRoot
            ? extractArticleContainerMedia(primaryRoot, focalStatusId)
            : undefined;
          const mergedMedia = mergeMediaItems(enriched.media, extraMedia);
          enriched = {
            ...enriched,
            title: nextTitle,
            body: nextBody,
            ...(mergedMedia ? { media: mergedMedia } : {}),
          };
        }
        if (!existing || !arePostsEqual(existing, enriched)) {
          tabMap.set(parsed.id, enriched);
        }
        this.syncPostActionState(enriched);
        continue;
      }

      if (focalStatusId && this.commentRequest?.previousCards.get(parsed.id) === article) continue;
      const known = this.replyCards.get(article);
      if (focalStatusId && (seenFocal || seenReply || (known?.threadId === focalStatusId && known.id === parsed.id))) {
        seenReply = true;
        this.replyCards.set(article, { id: parsed.id, threadId: focalStatusId });
        this.liveArticles.delete(parsed.id);
        const authorLabel = parsed.author.handle
          ? `${parsed.author.name} (${parsed.author.handle})`
          : parsed.author.name;
        focalReplies.push({
          id: parsed.id,
          author: authorLabel,
          body: parsed.body,
          publishedAt: parsed.publishedAt,
          likes: parsed.metrics.likes,
        });
        continue;
      }

      if (focalStatusId && this.commentRequest) continue;
      seenInDomIds.add(parsed.id);
      const existing = tabMap.get(parsed.id);
      const nextPost: UnifiedPost = {
        ...parsed,
        comments: existing?.comments ?? parsed.comments,
      };
      if (!existing || !arePostsEqual(existing, nextPost)) {
        tabMap.set(parsed.id, nextPost);
      }
      this.syncPostActionState(nextPost);
    }

    // Off-screen virtualized posts lose live DOM buttons until re-mounted.
    for (const [id, existing] of tabMap.entries()) {
      if (seenInDomIds.has(id)) {
        continue;
      }
      this.expandableState.set(id, false);
      if (existing.canExpand || existing.canNativeAction) {
        tabMap.set(id, {
          ...existing,
          canExpand: false,
          canNativeAction: false,
        });
      }
    }

    if (focalStatusId && focalReplies.length > 0) {
      const focalPost = tabMap.get(focalStatusId);
      if (focalPost) {
        const merged = mergeComments(focalPost.comments ?? [], focalReplies);
        const nextRepliesCount = Math.max(
          focalPost.metrics.replies ?? 0,
          merged.length,
        );
        if (
          !areCommentsEqual(focalPost.comments, merged) ||
          focalPost.metrics.replies !== nextRepliesCount
        ) {
          tabMap.set(focalStatusId, {
            ...focalPost,
            comments: merged,
            metrics: {
              ...focalPost.metrics,
              replies: nextRepliesCount,
            },
          });
        }
      }
    }

    this.evictIfNeeded(tabKey);
    if (this.commentRequest && this.commentRequest.id === focalStatusId && (seenFocal || seenReply)) {
      const focal = tabMap.get(focalStatusId);
      if (focal?.comments?.some(c => !this.commentRequest?.previousReplyIds.has(c.id)) || focal?.metrics.replies === 0) {
        this.commentRequest.status = focal.comments?.length ? 'ready' : 'empty';
        clearTimeout(this.commentTimer);
      }
    }
    this.emitPostsIfChanged();
    if (!this.commentRequest && this.nextCommentId && this.liveArticles.has(this.nextCommentId)) {
      const nextId = this.nextCommentId;
      this.nextCommentId = null;
      this.loadComments(nextId);
    }
  }

  private syncPostActionState(post: UnifiedPost): void {
    this.likedState.set(post.id, Boolean(post.liked));
    this.bookmarkedState.set(post.id, Boolean(post.bookmarked));
    this.expandableState.set(post.id, Boolean(post.canExpand));
  }

  private scheduleScan(): void {
    if (this.paused) {
      return;
    }
    this.scanRunner.schedule();
  }

  private touchTab(tabKey: string): void {
    const idx = this.tabTouchOrder.indexOf(tabKey);
    if (idx !== -1) {
      this.tabTouchOrder.splice(idx, 1);
    }
    this.tabTouchOrder.push(tabKey);
  }

  private evictIfNeeded(activeTabKey: string): void {
    const evictedIds: string[] = [];
    const activeMap = this.postsByTab.get(activeTabKey);
    if (activeMap && activeMap.size > MAX_POSTS_PER_TAB) {
      let excess = activeMap.size - MAX_POSTS_PER_TAB;
      let idx = 0;
      for (const id of Array.from(activeMap.keys())) {
        if (idx >= HEAD_KEEP_COUNT && excess > 0) {
          activeMap.delete(id);
          evictedIds.push(id);
          excess -= 1;
        }
        idx += 1;
      }
    }

    let totalPosts = 0;
    for (const map of this.postsByTab.values()) {
      totalPosts += map.size;
    }

    if (totalPosts > MAX_TOTAL_POSTS) {
      for (const candidateTabKey of [...this.tabTouchOrder]) {
        if (totalPosts <= MAX_TOTAL_POSTS) {
          break;
        }
        if (candidateTabKey === activeTabKey) {
          continue;
        }
        const candidateMap = this.postsByTab.get(candidateTabKey);
        if (!candidateMap || candidateMap.size === 0) {
          this.postsByTab.delete(candidateTabKey);
          continue;
        }
        const excess = totalPosts - MAX_TOTAL_POSTS;
        if (candidateMap.size <= excess) {
          for (const id of candidateMap.keys()) {
            evictedIds.push(id);
          }
          totalPosts -= candidateMap.size;
          this.postsByTab.delete(candidateTabKey);
          this.tabTouchOrder = this.tabTouchOrder.filter(
            (key) => key !== candidateTabKey,
          );
        } else {
          let remainingToTrim = excess;
          for (const id of Array.from(candidateMap.keys())) {
            if (remainingToTrim <= 0) {
              break;
            }
            candidateMap.delete(id);
            evictedIds.push(id);
            remainingToTrim -= 1;
            totalPosts -= 1;
          }
        }
      }
    }

    if (evictedIds.length > 0) {
      for (const id of evictedIds) {
        let stillPresent = false;
        for (const map of this.postsByTab.values()) {
          if (map.has(id)) {
            stillPresent = true;
            break;
          }
        }
        if (!stillPresent) {
          this.likedState.delete(id);
          this.bookmarkedState.delete(id);
          this.expandableState.delete(id);
        }
      }
    }
  }

  private getOrCreateTabMap(tabKey: string): Map<string, UnifiedPost> {
    let map = this.postsByTab.get(tabKey);
    if (!map) {
      map = new Map<string, UnifiedPost>();
      this.postsByTab.set(tabKey, map);
    }
    return map;
  }

  private emitPostsIfChanged(): void {
    if (!this.onUpdateCb) {
      return;
    }
    const posts = Array.from(this.getOrCreateTabMap(this.activeTabKey).values());
    const request = this.commentRequest;
    if (request) {
      const index = posts.findIndex(post => post.id === request.id);
      if (index >= 0) {
        const post = posts[index]!;
        const previous = this.lastEmittedPosts[index];
        posts[index] = previous?.commentStatus === request.status && arePostsEqual(previous, post)
          ? previous : { ...post, commentStatus: request.status };
      }
    }
    if (
      this.lastEmittedTabKey === this.activeTabKey &&
      posts.length === this.lastEmittedPosts.length &&
      posts.every((post, idx) => post === this.lastEmittedPosts[idx])
    ) {
      return;
    }
    this.lastEmittedTabKey = this.activeTabKey;
    this.lastEmittedPosts = posts;
    this.onUpdateCb(posts);
  }

  private notifyTabListeners(): void {
    const tabs = [...this.cachedTabs];
    for (const listener of this.tabListeners) {
      listener(tabs, this.activeTabKey);
    }
  }

  private getDetailFocalStatusId(): string | null {
    return parseXDetailRouteId(this.getLocationPathname());
  }

  private findLiveArticle(postId: string): HTMLElement | null {
    const cached = this.liveArticles.get(postId);
    if (
      cached &&
      cached.isConnected &&
      extractStatusInfo(cached)?.id === postId
    ) {
      return cached;
    }
    const articles = Array.from(
      this.doc.querySelectorAll<HTMLElement>('article[data-testid="tweet"]'),
    );
    for (const article of articles) {
      if (extractStatusInfo(article)?.id === postId) {
        this.liveArticles.set(postId, article);
        return article;
      }
    }
    return null;
  }

  private parseArticle(
    article: HTMLElement,
    tabKey: string,
  ): UnifiedPost | null {
    const statusInfo = extractStatusInfo(article);
    if (!statusInfo) {
      return null;
    }

    const author = extractAuthor(article);
    const { explicitTitle, body } = extractPostContent(article, author);
    const timeEl =
      statusInfo.linkEl?.querySelector('time') ?? article.querySelector('time');
    const publishedAt =
      timeEl?.getAttribute('datetime') ?? timeEl?.textContent?.trim() ?? '';

    const likes = readButtonMetric(
      article,
      '[data-testid="like"], [data-testid="unlike"]',
    );
    const replies = readButtonMetric(article, '[data-testid="reply"]');
    const views = readButtonMetric(article, 'a[href*="/analytics"]');
    const media = extractMedia(article);

    const isLiked = article.querySelector('[data-testid="unlike"]') !== null;
    const isBookmarked =
      article.querySelector('[data-testid="removeBookmark"]') !== null;
    const canExpand = findShowMoreButton(article) !== null;

    const firstLine = body
      .split('\n')[0]
      ?.trim()
      .slice(0, 72);
    const resolvedTitle =
      explicitTitle?.slice(0, 180) ||
      firstLine ||
      (author.handle ? `${author.name} (${author.handle})` : author.name);

    return {
      id: statusInfo.id,
      platform: 'x',
      tabKey,
      title: resolvedTitle,
      body: body || (media ? `[${media.length} media attachment(s)]` : ''),
      author,
      publishedAt,
      metrics: {
        ...(likes !== undefined ? { likes } : {}),
        ...(replies !== undefined ? { replies } : {}),
        ...(views !== undefined ? { views } : {}),
      },
      ...(media ? { media } : {}),
      url: statusInfo.url,
      liked: isLiked,
      bookmarked: isBookmarked,
      canExpand,
      isExpanded: false,
      canNativeAction: true,
    };
  }
}

function mergeComments(
  existing: UnifiedComment[],
  incoming: UnifiedComment[],
): UnifiedComment[] {
  const map = new Map<string, UnifiedComment>();
  for (const item of existing) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    map.set(item.id, item);
  }
  const values = Array.from(map.values());
  return values.length > MAX_COMMENTS_PER_POST
    ? values.slice(-MAX_COMMENTS_PER_POST)
    : values;
}
