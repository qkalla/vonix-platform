import { useEffect, useState } from "react";

let splashHidden = false;
const listeners = new Set<() => void>();

/** Called once the native splash has been dismissed. */
export function markSplashHidden(): void {
  if (splashHidden) return;
  splashHidden = true;
  listeners.forEach((listener) => listener());
}

export function isSplashHidden(): boolean {
  return splashHidden;
}

/**
 * True after the splash screen has been dismissed, so screens can play their
 * one-time entrance animation without a flash of unstyled content.
 */
export function useSplashEntrance(): boolean {
  const [hidden, setHidden] = useState(isSplashHidden);
  useEffect(() => {
    if (hidden) return;
    const listener = () => setHidden(true);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [hidden]);
  return hidden || isSplashHidden();
}
