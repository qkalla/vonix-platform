import { useCallback, useEffect, useRef, useState } from "react";

type PressAction = () => void | Promise<void>;

export function useLockedPress(action: PressAction, cooldownMs = 600) {
  const actionRef = useRef(action);
  const lockedRef = useRef(false);
  const mountedRef = useRef(true);
  const cooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (cooldownRef.current) clearTimeout(cooldownRef.current);
    };
  }, []);

  const run = useCallback(async () => {
    if (lockedRef.current) return;
    lockedRef.current = true;

    try {
      const result = actionRef.current();
      if (result && typeof result.then === "function") {
        if (mountedRef.current) setBusy(true);
        await result;
      }
    } finally {
      if (mountedRef.current) setBusy(false);
      cooldownRef.current = setTimeout(() => {
        lockedRef.current = false;
        cooldownRef.current = null;
      }, cooldownMs);
    }
  }, [cooldownMs]);

  return { run, busy };
}
