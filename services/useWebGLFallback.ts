import { useCallback, useEffect, useRef, useState } from "react";

export function useWebGLFallback(label: string) {
  const [useFallback, setUseFallback] = useState(false);
  const contextReady = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    timeout.current = setTimeout(() => {
      if (contextReady.current) return;
      console.info(`${label} WebGL is unavailable; using bundled artwork.`);
      setUseFallback(true);
    }, 4000);
    return () => {
      if (timeout.current) clearTimeout(timeout.current);
    };
  }, [label]);

  const markReady = useCallback(() => {
    contextReady.current = true;
    if (timeout.current) clearTimeout(timeout.current);
  }, []);

  const markFailed = useCallback(
    (cause: unknown) => {
      console.warn(`Could not render ${label} in WebGL; using bundled artwork.`, cause);
      if (timeout.current) clearTimeout(timeout.current);
      setUseFallback(true);
    },
    [label],
  );

  return { useFallback, markReady, markFailed };
}
