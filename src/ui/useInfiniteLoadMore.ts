import { useEffect, useRef, type RefObject } from 'react';

export interface UseInfiniteLoadMoreOptions {
  enabled: boolean;
  rootRef: RefObject<HTMLElement | null>;
  sentinelRef: RefObject<HTMLElement | null>;
  onLoadMore?: () => void;
  itemCount: number;
}

const RETRY_INTERVAL_MS = 600;
const MAX_IDLE_TICKS = 6;
const NEAR_BOTTOM_PX = 240;

/**
 * Triggers infinite pagination when the sentinel enters view and retries on a
 * bounded interval if the host feed has not yielded new items yet.
 */
export function useInfiniteLoadMore({
  enabled,
  rootRef,
  sentinelRef,
  onLoadMore,
  itemCount,
}: UseInfiniteLoadMoreOptions): void {
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  const itemCountRef = useRef(itemCount);
  itemCountRef.current = itemCount;

  const lastCountRef = useRef(itemCount);
  const idleTicksRef = useRef(0);
  const isIntersectingRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopRetryLoop = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const startRetryLoop = () => {
    if (intervalRef.current !== null) {
      return;
    }
    intervalRef.current = setInterval(() => {
      if (!isIntersectingRef.current) {
        stopRetryLoop();
        return;
      }
      if (itemCountRef.current > lastCountRef.current) {
        lastCountRef.current = itemCountRef.current;
        idleTicksRef.current = 0;
      } else {
        idleTicksRef.current += 1;
      }

      if (idleTicksRef.current > MAX_IDLE_TICKS) {
        stopRetryLoop();
        return;
      }
      onLoadMoreRef.current?.();
    }, RETRY_INTERVAL_MS);
  };

  // Reset idle retry budget when itemCount grows or resets on tab change.
  useEffect(() => {
    if (itemCount > lastCountRef.current) {
      lastCountRef.current = itemCount;
      idleTicksRef.current = 0;
      if (enabled && isIntersectingRef.current && onLoadMoreRef.current) {
        startRetryLoop();
      }
    } else if (itemCount < lastCountRef.current) {
      lastCountRef.current = itemCount;
      idleTicksRef.current = 0;
    }
  }, [itemCount, enabled]);

  const hasItems = itemCount > 0;

  useEffect(() => {
    if (!enabled || !onLoadMoreRef.current) {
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
      const remaining = root.scrollHeight - root.scrollTop - root.clientHeight;
      if (remaining <= NEAR_BOTTOM_PX) {
        idleTicksRef.current = 0;
        if (isIntersectingRef.current) {
          onLoadMoreRef.current?.();
          startRetryLoop();
        }
      }
    };

    root.addEventListener('scroll', handleScroll, { passive: true });

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const intersecting = entries.some((entry) => entry.isIntersecting);
          isIntersectingRef.current = intersecting;
          if (intersecting) {
            idleTicksRef.current = 0;
            lastCountRef.current = itemCountRef.current;
            onLoadMoreRef.current?.();
            startRetryLoop();
          } else {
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
  }, [enabled, rootRef, sentinelRef, hasItems]);
}
