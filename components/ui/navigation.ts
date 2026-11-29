import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { useRouter, type Href } from "expo-router";
import { IS_BUSINESS_APP } from "@/services/appVariant";

const NAVIGATION_LOCK_MS = 500;

export function getDefaultBackFallback(): Href {
  return IS_BUSINESS_APP ? "/driver" : "/(tabs)";
}

/**
 * Prevents rapid double pushes or duplicate back transitions.
 */
export function useLockedNavigation(cooldownMs = NAVIGATION_LOCK_MS) {
  const router = useRouter();
  const lockedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const runWithLock = useCallback(
    (action: () => void) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      try {
        action();
      } finally {
        timerRef.current = setTimeout(() => {
          lockedRef.current = false;
          timerRef.current = null;
        }, cooldownMs);
      }
    },
    [cooldownMs],
  );

  const push = useCallback(
    (href: Href) => {
      runWithLock(() => router.push(href));
    },
    [router, runWithLock],
  );

  const replace = useCallback(
    (href: Href) => {
      runWithLock(() => router.replace(href));
    },
    [router, runWithLock],
  );

  const back = useCallback(
    (fallback?: Href) => {
      runWithLock(() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace(fallback ?? getDefaultBackFallback());
        }
      });
    },
    [router, runWithLock],
  );

  return { push, replace, back, router };
}

/**
 * Shared back handler: returns to exact previous screen when history exists,
 * falling back cleanly only when opened at root depth. Syncs Android hardware back.
 */
export function useSafeBack(options?: {
  fallback?: Href;
  onBack?: () => boolean | void;
  listenHardwareBack?: boolean;
}) {
  const { back } = useLockedNavigation();
  const fallback = options?.fallback;
  const onBack = options?.onBack;
  const listenHardwareBack = options?.listenHardwareBack ?? false;

  const handleBack = useCallback(() => {
    if (onBack) {
      const handled = onBack();
      if (handled === true) return;
    }
    back(fallback);
  }, [back, fallback, onBack]);

  useEffect(() => {
    if (!listenHardwareBack || Platform.OS !== "android") return undefined;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        handleBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [handleBack, listenHardwareBack]);

  return handleBack;
}
