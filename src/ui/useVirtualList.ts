import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';

export interface VirtualLayout {
  offsets: number[];
  totalHeight: number;
}

export interface VisibleRange {
  startIndex: number;
  endIndex: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
}

export interface VirtualItem<T> {
  item: T;
  index: number;
  key: string;
}

export interface UseVirtualListOptions<T> {
  items: readonly T[];
  scrollRootRef: RefObject<HTMLElement | null>;
  getItemKey: (item: T, index: number) => string;
  estimateHeight: (item: T, index: number) => number;
  fixedItemHeight?: number;
  overscan?: number;
  resetKey?: string;
}

export interface UseVirtualListResult<T> {
  visibleItems: Array<VirtualItem<T>>;
  startIndex: number;
  endIndex: number;
  totalHeight: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  measureElement: (key: string, el: HTMLElement | null) => void;
  scrollToIndex: (index: number, block?: 'nearest' | 'start') => void;
}

const DEFAULT_OVERSCAN = 6;
const DEFAULT_FALLBACK_COUNT = 40;

export function computeVirtualLayout(
  count: number,
  getHeight: (index: number) => number,
): VirtualLayout {
  const safeCount = Math.max(0, count);
  const offsets = new Array<number>(safeCount + 1);
  offsets[0] = 0;

  let running = 0;
  for (let i = 0; i < safeCount; i += 1) {
    const raw = getHeight(i);
    const height = Number.isFinite(raw) && raw > 0 ? raw : 0;
    running += height;
    offsets[i + 1] = running;
  }

  return {
    offsets,
    totalHeight: running,
  };
}

function findFirstVisibleIndex(
  offsets: readonly number[],
  count: number,
  scrollTop: number,
): number {
  if (scrollTop <= 0) {
    return 0;
  }

  let low = 0;
  let high = count - 1;
  let answer = count - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if ((offsets[mid + 1] ?? 0) > scrollTop) {
      answer = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  return answer;
}

function findLastVisibleIndex(
  offsets: readonly number[],
  count: number,
  minIndex: number,
  viewportBottom: number,
): number {
  let low = minIndex;
  let high = count - 1;
  let answer = minIndex;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if ((offsets[mid] ?? 0) < viewportBottom) {
      answer = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return answer;
}

export function computeVisibleRange(
  offsets: readonly number[],
  totalHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = DEFAULT_OVERSCAN,
  fallbackCount = DEFAULT_FALLBACK_COUNT,
): VisibleRange {
  const count = Math.max(0, offsets.length - 1);
  if (count === 0) {
    return {
      startIndex: 0,
      endIndex: -1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    };
  }

  const safeOverscan = Math.max(0, overscan);
  const safeFallback = Math.max(1, fallbackCount);

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    const endIndex = Math.min(count, safeFallback) - 1;
    const endOffset = offsets[endIndex + 1] ?? totalHeight;
    return {
      startIndex: 0,
      endIndex,
      topSpacerHeight: 0,
      bottomSpacerHeight: Math.max(0, totalHeight - endOffset),
    };
  }

  const safeScrollTop = Math.max(0, scrollTop);
  const viewportBottom = safeScrollTop + viewportHeight;

  const firstVisible = findFirstVisibleIndex(offsets, count, safeScrollTop);
  const lastVisible = findLastVisibleIndex(
    offsets,
    count,
    firstVisible,
    viewportBottom,
  );

  const startIndex = Math.max(0, firstVisible - safeOverscan);
  const endIndex = Math.min(count - 1, lastVisible + safeOverscan);
  const topSpacerHeight = offsets[startIndex] ?? 0;
  const endOffset = offsets[endIndex + 1] ?? totalHeight;
  const bottomSpacerHeight = Math.max(0, totalHeight - endOffset);

  return {
    startIndex,
    endIndex,
    topSpacerHeight,
    bottomSpacerHeight,
  };
}

export function computeFixedVisibleRange(
  count: number,
  fixedItemHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = DEFAULT_OVERSCAN,
  fallbackCount = DEFAULT_FALLBACK_COUNT,
): VisibleRange {
  const safeCount = Math.max(0, count);
  if (safeCount === 0 || fixedItemHeight <= 0) {
    return {
      startIndex: 0,
      endIndex: -1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    };
  }

  const totalHeight = safeCount * fixedItemHeight;
  const safeOverscan = Math.max(0, overscan);
  const safeFallback = Math.max(1, fallbackCount);

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    const endIndex = Math.min(safeCount, safeFallback) - 1;
    return {
      startIndex: 0,
      endIndex,
      topSpacerHeight: 0,
      bottomSpacerHeight: Math.max(0, totalHeight - (endIndex + 1) * fixedItemHeight),
    };
  }

  const safeScrollTop = Math.max(0, scrollTop);
  const firstVisible = Math.max(
    0,
    Math.min(safeCount - 1, Math.floor(safeScrollTop / fixedItemHeight)),
  );
  const lastVisible = Math.max(
    firstVisible,
    Math.min(
      safeCount - 1,
      Math.ceil((safeScrollTop + viewportHeight) / fixedItemHeight) - 1,
    ),
  );

  const startIndex = Math.max(0, firstVisible - safeOverscan);
  const endIndex = Math.min(safeCount - 1, lastVisible + safeOverscan);
  const topSpacerHeight = startIndex * fixedItemHeight;
  const bottomSpacerHeight = Math.max(
    0,
    totalHeight - (endIndex + 1) * fixedItemHeight,
  );

  return {
    startIndex,
    endIndex,
    topSpacerHeight,
    bottomSpacerHeight,
  };
}

export function computeScrollAnchorDelta(
  itemTop: number,
  scrollTop: number,
  prevHeight: number,
  nextHeight: number,
): number {
  if (itemTop + prevHeight <= scrollTop) {
    return nextHeight - prevHeight;
  }
  return 0;
}

export function computeScrollToIndexTop(
  offsets: readonly number[],
  totalHeight: number,
  index: number,
  scrollTop: number,
  viewportHeight: number,
  block: 'nearest' | 'start' = 'nearest',
): number | null {
  const count = Math.max(0, offsets.length - 1);
  if (index < 0 || index >= count) {
    return null;
  }

  const itemTop = offsets[index] ?? 0;
  const itemBottom = offsets[index + 1] ?? itemTop;
  const safeViewportHeight = Math.max(0, viewportHeight);
  const maxScroll = Math.max(0, totalHeight - safeViewportHeight);

  if (block === 'start') {
    return Math.min(maxScroll, Math.max(0, itemTop));
  }

  if (safeViewportHeight <= 0) {
    return Math.max(0, itemTop);
  }

  if (itemTop < scrollTop) {
    return Math.max(0, itemTop);
  }

  if (itemBottom > scrollTop + safeViewportHeight) {
    return Math.min(maxScroll, Math.max(0, itemBottom - safeViewportHeight));
  }

  return null;
}

export function useVirtualList<T>({
  items,
  scrollRootRef,
  getItemKey,
  estimateHeight,
  fixedItemHeight,
  overscan = DEFAULT_OVERSCAN,
  resetKey,
}: UseVirtualListOptions<T>): UseVirtualListResult<T> {
  const isFixed =
    typeof fixedItemHeight === 'number' &&
    Number.isFinite(fixedItemHeight) &&
    fixedItemHeight > 0;

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [measureVersion, setMeasureVersion] = useState(0);

  const measuredHeightsRef = useRef<Map<string, number>>(new Map());
  const prevResetKeyRef = useRef<string | undefined>(resetKey);
  if (prevResetKeyRef.current !== resetKey) {
    prevResetKeyRef.current = resetKey;
    measuredHeightsRef.current.clear();
  }

  const elementToKeyRef = useRef<Map<Element, string>>(new Map());
  const keyToElementRef = useRef<Map<string, HTMLElement>>(new Map());
  const itemResizeObserverRef = useRef<ResizeObserver | null>(null);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const fixedItemHeightRef = useRef(fixedItemHeight);
  fixedItemHeightRef.current = fixedItemHeight;

  const itemKeys = useMemo(
    () => items.map((item, idx) => getItemKey(item, idx)),
    [items, getItemKey],
  );

  // Prune stale measured height entries when items change
  useEffect(() => {
    const activeKeys = new Set(itemKeys);
    const measured = measuredHeightsRef.current;
    for (const key of measured.keys()) {
      if (!activeKeys.has(key)) {
        measured.delete(key);
      }
    }
  }, [itemKeys]);

  // Dynamic height layout computation
  const dynamicLayout = useMemo(() => {
    if (isFixed) {
      return null;
    }

    const estimatedByKey = new Map<string, number>();

    const layout = computeVirtualLayout(items.length, (i) => {
      const key = itemKeys[i]!;
      const est = estimateHeight(items[i]!, i);
      estimatedByKey.set(key, est);
      const measured = measuredHeightsRef.current.get(key);
      return measured ?? est;
    });

    const topsByKey = new Map<string, number>();
    for (let i = 0; i < items.length; i += 1) {
      topsByKey.set(itemKeys[i]!, layout.offsets[i]!);
    }

    return {
      offsets: layout.offsets,
      totalHeight: layout.totalHeight,
      topsByKey,
      estimatedByKey,
    };
    // measureVersion intentionally invalidates offsets when ResizeObserver records changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFixed, items, itemKeys, estimateHeight, measureVersion, resetKey]);

  const layoutSnapshotRef = useRef<{
    offsets: number[];
    totalHeight: number;
    topsByKey: Map<string, number>;
    estimatedByKey: Map<string, number>;
  }>({
    offsets: [0],
    totalHeight: 0,
    topsByKey: new Map(),
    estimatedByKey: new Map(),
  });

  if (dynamicLayout) {
    layoutSnapshotRef.current = dynamicLayout;
  }

  const totalHeight = isFixed
    ? items.length * (fixedItemHeight as number)
    : (dynamicLayout?.totalHeight ?? 0);

  const range = useMemo(() => {
    if (isFixed) {
      return computeFixedVisibleRange(
        items.length,
        fixedItemHeight as number,
        scrollTop,
        viewportHeight,
        overscan,
      );
    }
    return computeVisibleRange(
      dynamicLayout?.offsets ?? [0],
      dynamicLayout?.totalHeight ?? 0,
      scrollTop,
      viewportHeight,
      overscan,
    );
  }, [
    isFixed,
    items.length,
    fixedItemHeight,
    dynamicLayout,
    scrollTop,
    viewportHeight,
    overscan,
  ]);

  const visibleItems = useMemo(() => {
    if (range.endIndex < range.startIndex) {
      return [];
    }
    const result: Array<VirtualItem<T>> = [];
    for (let i = range.startIndex; i <= range.endIndex; i += 1) {
      const item = items[i];
      if (item === undefined) {
        continue;
      }
      result.push({
        item,
        index: i,
        key: itemKeys[i]!,
      });
    }
    return result;
  }, [items, itemKeys, range.startIndex, range.endIndex]);

  // Track scrollTop and viewportHeight on the scroll container
  const hasItems = items.length > 0;
  useEffect(() => {
    const root = scrollRootRef.current;
    if (!root) {
      return;
    }

    let rafId: number | null = null;
    const syncViewport = () => {
      const nextHeight = root.clientHeight;
      setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    };

    const syncScroll = () => {
      const nextTop = root.scrollTop;
      setScrollTop((prev) => (Math.abs(prev - nextTop) < 0.5 ? prev : nextTop));
    };

    syncViewport();
    syncScroll();

    const handleScroll = () => {
      if (typeof requestAnimationFrame !== 'function') {
        syncScroll();
        return;
      }
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncScroll();
      });
    };

    root.addEventListener('scroll', handleScroll, { passive: true });

    let rootObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      rootObserver = new ResizeObserver(() => {
        syncViewport();
      });
      rootObserver.observe(root);
    }

    return () => {
      root.removeEventListener('scroll', handleScroll);
      rootObserver?.disconnect();
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [scrollRootRef, hasItems]);

  // Re-measure mounted dynamic elements and sync scrollTop after resetKey changes
  useEffect(() => {
    const root = scrollRootRef.current;
    if (root) {
      const nextTop = root.scrollTop;
      setScrollTop((prev) => (Math.abs(prev - nextTop) < 0.5 ? prev : nextTop));
    }
    if (isFixed) {
      return;
    }
    let measuredAny = false;
    for (const [key, el] of keyToElementRef.current.entries()) {
      const rawHeight = el.getBoundingClientRect?.().height ?? 0;
      if (Number.isFinite(rawHeight) && rawHeight > 0) {
        measuredHeightsRef.current.set(key, Math.round(rawHeight * 100) / 100);
        measuredAny = true;
      }
    }
    if (measuredAny) {
      setMeasureVersion((v) => v + 1);
    }
  }, [resetKey, isFixed, scrollRootRef]);

  // Shared item ResizeObserver for dynamic height mode
  useEffect(() => {
    if (isFixed || typeof ResizeObserver === 'undefined') {
      itemResizeObserverRef.current?.disconnect();
      itemResizeObserverRef.current = null;
      keyToElementRef.current.clear();
      elementToKeyRef.current.clear();
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const snapshot = layoutSnapshotRef.current;
      const root = scrollRootRef.current;
      const currentScrollTop = root ? root.scrollTop : 0;
      let changed = false;
      let scrollDelta = 0;

      for (const entry of entries) {
        const key = elementToKeyRef.current.get(entry.target);
        if (!key) {
          continue;
        }
        const borderBlockSize = entry.borderBoxSize?.[0]?.blockSize;
        const rawHeight =
          typeof borderBlockSize === 'number' && borderBlockSize > 0
            ? borderBlockSize
            : (entry.target as HTMLElement).getBoundingClientRect?.().height ||
              entry.contentRect.height;

        if (!Number.isFinite(rawHeight) || rawHeight <= 0) {
          continue;
        }

        const nextHeight = Math.round(rawHeight * 100) / 100;
        const prevHeight =
          measuredHeightsRef.current.get(key) ??
          snapshot.estimatedByKey.get(key);

        if (
          prevHeight !== undefined &&
          Math.abs(nextHeight - prevHeight) < 0.5
        ) {
          continue;
        }

        measuredHeightsRef.current.set(key, nextHeight);
        changed = true;

        if (prevHeight !== undefined && root) {
          const itemTop = snapshot.topsByKey.get(key);
          if (itemTop !== undefined) {
            scrollDelta += computeScrollAnchorDelta(
              itemTop,
              currentScrollTop,
              prevHeight,
              nextHeight,
            );
          }
        }
      }

      if (scrollDelta !== 0 && root) {
        root.scrollTop = Math.max(0, root.scrollTop + scrollDelta);
      }

      if (changed) {
        setMeasureVersion((v) => v + 1);
      }
    });

    itemResizeObserverRef.current = observer;
    for (const el of keyToElementRef.current.values()) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      if (itemResizeObserverRef.current === observer) {
        itemResizeObserverRef.current = null;
      }
    };
  }, [isFixed, scrollRootRef]);

  const measureElement = useCallback(
    (key: string, el: HTMLElement | null) => {
      if (isFixed) {
        return;
      }
      const prevEl = keyToElementRef.current.get(key);
      if (prevEl === el) {
        return;
      }
      if (prevEl) {
        itemResizeObserverRef.current?.unobserve(prevEl);
        elementToKeyRef.current.delete(prevEl);
        keyToElementRef.current.delete(key);
      }
      if (el) {
        keyToElementRef.current.set(key, el);
        elementToKeyRef.current.set(el, key);
        itemResizeObserverRef.current?.observe(el);
      }
    },
    [isFixed],
  );

  const scrollToIndex = useCallback(
    (index: number, block: 'nearest' | 'start' = 'nearest') => {
      const root = scrollRootRef.current;
      const count = itemsRef.current.length;
      if (!root || index < 0 || index >= count) {
        return;
      }

      const currentViewportHeight = root.clientHeight;
      const currentScrollTop = root.scrollTop;
      let targetTop: number | null = null;

      const fh = fixedItemHeightRef.current;
      if (typeof fh === 'number' && Number.isFinite(fh) && fh > 0) {
        const total = count * fh;
        const itemTop = index * fh;
        const itemBottom = (index + 1) * fh;
        const maxScroll = Math.max(0, total - Math.max(0, currentViewportHeight));

        if (block === 'start') {
          targetTop = Math.min(maxScroll, Math.max(0, itemTop));
        } else if (currentViewportHeight <= 0) {
          targetTop = itemTop;
        } else if (itemTop < currentScrollTop) {
          targetTop = Math.max(0, itemTop);
        } else if (itemBottom > currentScrollTop + currentViewportHeight) {
          targetTop = Math.min(
            maxScroll,
            Math.max(0, itemBottom - currentViewportHeight),
          );
        }
      } else {
        const { offsets, totalHeight: total } = layoutSnapshotRef.current;
        targetTop = computeScrollToIndexTop(
          offsets,
          total,
          index,
          currentScrollTop,
          currentViewportHeight,
          block,
        );
      }

      if (targetTop !== null && Math.abs(targetTop - currentScrollTop) >= 0.5) {
        root.scrollTop = targetTop;
        setScrollTop(targetTop);
      }
    },
    [scrollRootRef],
  );

  return {
    visibleItems,
    startIndex: range.startIndex,
    endIndex: range.endIndex,
    totalHeight,
    topSpacerHeight: range.topSpacerHeight,
    bottomSpacerHeight: range.bottomSpacerHeight,
    measureElement,
    scrollToIndex,
  };
}
