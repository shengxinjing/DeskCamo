import type { UnifiedPost } from '../types';

function normalizeWhitespace(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function hasDistinctTitle(
  title: string | undefined,
  body: string | undefined,
): boolean {
  const normalizedTitle = normalizeWhitespace(title);
  if (!normalizedTitle) {
    return false;
  }

  const normalizedBody = normalizeWhitespace(body);
  if (!normalizedBody) {
    return true;
  }

  return !normalizedBody.startsWith(normalizedTitle);
}

export interface SheetRowText {
  distinctTitle?: string;
  body: string;
  singleLine: string;
}

const sheetRowTextCache = new WeakMap<UnifiedPost, SheetRowText>();

export function formatSheetRowText(
  post: Pick<UnifiedPost, 'id' | 'title' | 'body'>,
): SheetRowText {
  if (hasDistinctTitle(post.title, post.body)) {
    const distinctTitle = post.title!.trim();
    const body = post.body.trim();
    const singleLine = body
      ? `${distinctTitle} - ${body.replace(/\s+/g, ' ')}`
      : distinctTitle;
    return {
      distinctTitle,
      body,
      singleLine,
    };
  }

  const body = post.body.trim() || post.title?.trim() || post.id;
  return {
    distinctTitle: undefined,
    body,
    singleLine: body.replace(/\s+/g, ' '),
  };
}

/**
 * Returns memoized row text per UnifiedPost object reference so table renders
 * avoid re-running whitespace normalization regexes for unchanged rows.
 */
export function getCachedSheetRowText(post: UnifiedPost): SheetRowText {
  const cached = sheetRowTextCache.get(post);
  if (cached) {
    return cached;
  }
  const formatted = formatSheetRowText(post);
  sheetRowTextCache.set(post, formatted);
  return formatted;
}

export function isSafeExternalUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
