import type { PlatformAdapter, SiteId } from '../types';
import { XAdapter } from './x';
import { ZhihuAdapter } from './zhihu';

export function createAdapterForSite(
  siteId: SiteId,
  doc: Document = document,
  win: Window = window,
): PlatformAdapter {
  switch (siteId) {
    case 'x':
      return new XAdapter(doc, win);
    case 'zhihu':
      return new ZhihuAdapter(doc, win);
  }
}

export { XAdapter } from './x';
export { ZhihuAdapter } from './zhihu';
