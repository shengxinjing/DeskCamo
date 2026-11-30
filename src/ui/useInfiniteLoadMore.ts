import { useEffect, useRef, useState, type RefObject } from 'react';

export interface UseInfiniteLoadMoreOptions {
  enabled: boolean;
  paused?: boolean;
  rootRef: RefObject<HTMLElement | null>;
  sentinelRef: RefObject<HTMLElement | null>;
  onLoadMore?: () => void;
  itemCount: number;
}

const RETRY_INTERVAL_MS = 900;
const MAX_IDLE_TICKS = 3;
const NEAR_BOTTOM_PX = 240;

function readHostScrollMetrics(): { scrollY: number; scrollHeight: number } {
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
  const scrollHeight =
    typeof document !== 'undefined'
      ? (document.documentElement?.scrollHeight ?? 0)
      : 0;
  return { scrollY, scrollHeight };
}

/**
 * Triggers infinite pagination when the sentinel enters view or the user scrolls
 * near the bottom, retrying on a bounded interval only while progress continues.
 */
export function useInfiniteLoadMore({
  enabled,
  paused = false,
  rootRef,
  sentinelRef,
  onLoadMore,
  itemCount,
}: UseInfiniteLoadMoreOptions): void {
  const [isPageHidden, setIsPageHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.hidden) : false,
  );

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleVisibilityChange = () => {
      setIsPageHidden(Boolean(document.hidden));
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const active = enabled && !paused && !isPageHidden;

  const activeRef = useRef(active);
  activeRef.current = active;

  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  const itemCountRef = useRef(itemCount);
  itemCountRef.current = itemCount;

  const lastCountRef = useRef(itemCount);
  const lastHostScrollYRef = useRef(0);
  const lastHostScrollHeightRef = useRef(0);
  const idleTicksRef = useRef(0);
  const lastTriggerAtRef = useRef(0);
  const isIntersectingRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopRetryLoop = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const triggerLoadMore = () => {
    lastTriggerAtRef.current = Date.now();
    onLoadMoreRef.current?.();
  };

  const snapshotProgressBaseline = () => {
    const hostMetrics = readHostScrollMetrics();
    lastCountRef.current = itemCountRef.current;
    lastHostScrollYRef.current = hostMetrics.scrollY;
    lastHostScrollHeightRef.current = hostMetrics.scrollHeight;
    idleTicksRef.current = 0;
  };

  const startRetryLoop = () => {
    if (!activeRef.current || intervalRef.current !== null) {
      return;
    }
    intervalRef.current = setInterval(() => {
      if (!activeRef.current || !isIntersectingRef.current) {
        stopRetryLoop();
        return;
      }

      const hostMetrics = readHostScrollMetrics();
      const countAdvanced = itemCountRef.current > lastCountRef.current;
      const hostAdvanced =
        hostMetrics.scrollY > lastHostScrollYRef.current ||
        hostMetrics.scrollHeight > lastHostScrollHeightRef.current;

      if (countAdvanced || hostAdvanced) {
        lastCountRef.current = itemCountRef.current;
        lastHostScrollYRef.current = hostMetrics.scrollY;
        lastHostScrollHeightRef.current = hostMetrics.scrollHeight;
        idleTicksRef.current = 0;
      } else {
        idleTicksRef.current += 1;
      }

      if (idleTicksRef.current > MAX_IDLE_TICKS) {
        stopRetryLoop();
        return;
      }

      triggerLoadMore();
    }, RETRY_INTERVAL_MS);
  };

  // Sync baseline when list resets (e.g. tab switch or filter cleared) without starting retries.
  useEffect(() => {
    if (itemCount < lastCountRef.current) {
      lastCountRef.current = itemCount;
      idleTicksRef.current = 0;
    }
  }, [itemCount]);

  const hasItems = itemCount > 0;

  useEffect(() => {
    if (!active || !hasItems || !onLoadMoreRef.current) {
      isIntersectingRef.current = false;
      stopRetryLoop();
      return;
    }

    const sentinel = sentinelRef.current;
    const root = rootRef.current;
    if (!sentinel || !root) {
      return;
    }

    const handleScroll = () => {
      if (!activeRef.current || intervalRef.current !== null) {
        return;
      }
      if (Date.now() - lastTriggerAtRef.current < RETRY_INTERVAL_MS) {
        return;
      }
      const remaining = root.scrollHeight - root.scrollTop - root.clientHeight;
      if (remaining <= NEAR_BOTTOM_PX && isIntersectingRef.current) {
        snapshotProgressBaseline();
        triggerLoadMore();
        startRetryLoop();
      }
    };

    root.addEventListener('scroll', handleScroll, { passive: true });

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const intersecting = entries.some((entry) => entry.isIntersecting);
          const wasIntersecting = isIntersectingRef.current;
          isIntersectingRef.current = intersecting;

          if (intersecting && !wasIntersecting && activeRef.current) {
            snapshotProgressBaseline();
            triggerLoadMore();
            startRetryLoop();
          } else if (!intersecting) {
            stopRetryLoop();
          }
        },
        { root, rootMargin: '220px' },
      );
      observer.observe(sentinel);
    }

    return () => {
      root.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
      isIntersectingRef.current = false;
      stopRetryLoop();
    };
  }, [active, rootRef, sentinelRef, hasItems]);
}
