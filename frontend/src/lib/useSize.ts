import { useCallback, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
}

// The element's rendered size in pixels, kept up to date as it changes (window resize,
// full screen, font size). Attach `ref` to the element; `size` is null until it is measured.
export function useSize<T extends HTMLElement>() {
  const [size, setSize] = useState<Size | null>(null);

  const observer = useRef<ResizeObserver | null>(null);

  const ref = useCallback((element: T | null) => {
    observer.current?.disconnect();
    observer.current = null;

    if (!element) {
      return;
    }

    observer.current = new ResizeObserver(() => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;

      setSize((previous) =>
        previous && previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    });

    observer.current.observe(element);
  }, []);

  return [ref, size] as const;
}
