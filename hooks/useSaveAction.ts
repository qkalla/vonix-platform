import { useCallback, useRef, useState } from "react";
import {
  assertServerAvailable,
  getConnectionState,
  ServerUnavailableError,
} from "@/services/connectivity";

export function useSaveAction<T>() {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<T>): Promise<T | null> => {
    if (locked.current) return null;
    locked.current = true;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (getConnectionState() === "offline") {
        throw new ServerUnavailableError();
      }
      assertServerAvailable();
      const result = await action();
      setSaved(true);
      return result;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The save could not be completed.",
      );
      return null;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, []);

  const clearSaved = useCallback(() => setSaved(false), []);

  return { busy, saved, error, run, clearSaved };
}
