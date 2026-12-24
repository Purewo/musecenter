
import React, { useState, useEffect, useMemo, useRef } from 'react';

interface VirtualListOptions {
  itemHeight: number;
  overscan?: number; // How many items to render outside the viewport
  resetKey?: string;
}

export const useVirtualList = <T>(
  items: T[],
  containerRef: React.RefObject<HTMLElement>,
  options: VirtualListOptions
) => {
  const { itemHeight, overscan = 5, resetKey } = options;
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);

  useEffect(() => {
    if (resetKey === undefined || !containerRef.current) return;
    const parent = containerRef.current.closest<HTMLElement>('.overflow-y-auto') ?? window;
    if (parent instanceof HTMLElement) parent.scrollTop = 0;
    else parent.scrollTo(0, 0);
    setScrollTop(0);
  }, [containerRef, resetKey]);

  useEffect(() => {
    if (!containerRef.current) return;

    // Find the nearest scrollable parent
    const scrollParent = containerRef.current.closest('.overflow-y-auto') as HTMLElement || window;
    
    const handleScroll = () => {
      const top = scrollParent === window ? window.scrollY : (scrollParent as HTMLElement).scrollTop;
      setScrollTop(top);
    };

    const handleResize = () => {
        const height = scrollParent === window ? window.innerHeight : (scrollParent as HTMLElement).clientHeight;
        setContainerHeight(height);
    };

    // Initial measure
    handleScroll();
    handleResize();

    scrollParent.addEventListener('scroll', handleScroll);
    window.addEventListener('resize', handleResize);

    return () => {
      scrollParent.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, [containerRef]);

  const { virtualItems, totalHeight, translateY } = useMemo(() => {
    const safeItems = items || [];
    const totalHeight = safeItems.length * itemHeight;
    
    if (containerHeight === 0 && safeItems.length > 0) {
        return {
            virtualItems: safeItems.slice(0, 20).map((item, index) => ({ item, index })),
            totalHeight,
            translateY: 0
        };
    }

    // Simple scrollTop is usually sufficient when the containerRef is inside the scrollable area
    const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const endIndex = Math.min(
      safeItems.length,
      Math.ceil((scrollTop + containerHeight) / itemHeight) + overscan
    );

    const virtualItems = safeItems.slice(startIndex, endIndex).map((item, index) => ({
      item,
      index: startIndex + index,
    }));

    const translateY = startIndex * itemHeight;

    return { virtualItems, totalHeight, translateY };
  }, [items, itemHeight, scrollTop, containerHeight, overscan]);

  return {
    virtualItems,
    totalHeight,
    translateY,
    isNearEnd: (items && items.length > 0) && (items.length * itemHeight < scrollTop + containerHeight + (itemHeight * 10))
  };
};
