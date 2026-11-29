import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  checkServerConnection,
  getConnectionState,
  subscribeToConnectionState,
} from "@/services/connectivity";

const MAX_CHECKS = 5;
const BASE_INTERVAL_MS = 3000;
const MAX_JITTER_MS = 1000;

function jitterDelay(): number {
  return BASE_INTERVAL_MS + Math.floor(Math.random() * MAX_JITTER_MS);
}

export function useConnectionRecovery() {
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [retrying, setRetrying] = useState<boolean>(false);
  const [checksRemaining, setChecksRemaining] = useState<number>(MAX_CHECKS);

  const loopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequenceRef = useRef<number>(0);
  const appActiveRef = useRef<boolean>(AppState.currentState === "active");
  const wasOfflineRef = useRef<boolean>(getConnectionState() === "offline");
  const onReconnectRef = useRef<(() => void) | null>(null);
  const checkingRef = useRef<boolean>(false);

  const stopLoop = useCallback(() => {
    if (loopRef.current) {
      clearTimeout(loopRef.current);
      loopRef.current = null;
    }
    sequenceRef.current = 0;
    setChecksRemaining(MAX_CHECKS);
    setRetrying(false);
    checkingRef.current = false;
  }, []);

  const registerOnReconnect = useCallback((cb: () => void) => {
    onReconnectRef.current = cb;
  }, []);

  const runSequence = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    sequenceRef.current = MAX_CHECKS;
    setChecksRemaining(MAX_CHECKS);
    setRetrying(true);

    let succeeded = false;

    try {
      for (let i = 0; i < MAX_CHECKS; i++) {
        if (!appActiveRef.current) {
          checkingRef.current = false;
          return;
        }

        const state = await checkServerConnection();

        if (state === "online") {
          succeeded = true;
          setIsOffline(false);
          setRetrying(false);
          sequenceRef.current = 0;
          setChecksRemaining(MAX_CHECKS);
          if (onReconnectRef.current) {
            onReconnectRef.current();
          }
          return;
        }

        sequenceRef.current = MAX_CHECKS - (i + 1);
        setChecksRemaining(MAX_CHECKS - (i + 1));

        if (i < MAX_CHECKS - 1) {
          await new Promise<void>((resolve) => {
            loopRef.current = setTimeout(resolve, jitterDelay());
          });
        }
      }
    } finally {
      checkingRef.current = false;
      if (!succeeded && sequenceRef.current === 0) {
        setIsOffline(true);
        setRetrying(false);
        setChecksRemaining(0);
      }
    }
  }, []);

  useEffect(() => {
    const initialOffline = getConnectionState() === "offline";
    wasOfflineRef.current = initialOffline;
    setIsOffline(initialOffline);
  }, []);

  useEffect(() => {
    const unsub = subscribeToConnectionState((state) => {
      const wasOffline = wasOfflineRef.current;
      const nextOffline = state === "offline";
      wasOfflineRef.current = nextOffline;
      setIsOffline(nextOffline);

      if (nextOffline) {
        void runSequence();
      } else if (state === "online" && wasOffline) {
        stopLoop();
        setRetrying(false);
        sequenceRef.current = 0;
        setChecksRemaining(MAX_CHECKS);
        if (onReconnectRef.current) {
          onReconnectRef.current();
        }
      }
    });
    return () => unsub();
  }, [runSequence, stopLoop]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const active = next === "active";
      appActiveRef.current = active;

      if (active && isOffline) {
        stopLoop();
        void runSequence();
      }

      if (!active) {
        stopLoop();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [isOffline, stopLoop, runSequence]);

  useEffect(() => {
    return () => {
      stopLoop();
    };
  }, [stopLoop]);

  const retry = useCallback(async () => {
    stopLoop();
    void runSequence();
  }, [stopLoop, runSequence]);

  return {
    isOffline,
    retrying,
    checksRemaining,
    registerOnReconnect,
    retry,
  };
}
