import { ErrorUtils } from "react-native";
import { File, Paths } from "expo-file-system";

/** Persists the last JavaScript error for retrieval from the app container. */
export function persistErrorDiagnostic(
  error: unknown,
  isFatal?: boolean,
  componentStack?: string,
): void {
  try {
    const cause = error instanceof Error ? error : new Error(String(error));
    const record = {
      at: new Date().toISOString(),
      name: cause.name,
      message: cause.message,
      stack: cause.stack ?? null,
      componentStack: componentStack ?? null,
      wasFatal: isFatal === true,
    };
    new File(Paths.document, "vonix-last-error.txt").write(
      JSON.stringify(record, null, 2),
    );
  } catch {
    // Never let diagnostics crash the handler itself.
  }
}

/**
 * Installs a global JavaScript error handler at the root of the app so that
 * an uncaught exception thrown during mount (or anywhere else) is reported
 * gracefully instead of being forwarded to the native
 * `RCTExceptionsManager.reportFatal` path, which aborts the process with a
 * `SIGABRT` within the first second of launch.
 *
 * The handler never re-throws: it logs the error, marks it non-fatal so
 * React Native keeps the JS bridge alive, and lets the nearest React
 * `ErrorBoundary` (installed at the root in `app/_layout.tsx`) render a calm
 * fallback UI instead of a crash.
 */
export function installGlobalErrorHandler(): void {
  if (typeof ErrorUtils === "undefined" || !ErrorUtils.setGlobalHandler) {
    console.warn("ErrorUtils.setGlobalHandler is unavailable on this platform.");
    return;
  }

  ErrorUtils.setGlobalHandler((error: Error | unknown, isFatal?: boolean) => {
    // Never let a reported error be treated as fatal by the native runtime.
    const cause = error instanceof Error ? error : new Error(String(error));
    console.error("[Vonix global error handler] Uncaught JS error:", {
      message: cause.message,
      stack: cause.stack,
      wasFatal: isFatal === true,
    });
    persistErrorDiagnostic(cause, isFatal);
  });
}

/**
 * Reports an expected-but-exceptional error without throwing. Use at module
 * boundaries where a failure must not abort startup. The error is logged
 * non-fatally AND persisted to Documents/vonix-last-error.txt so the JS stack
 * survives a later Release crash triage.
 */
export function reportError(error: unknown, context?: string): void {
  try {
    const cause = error instanceof Error ? error : new Error(String(error));
    console.error(
      `[Vonix reported error]${context ? ` [${context}]` : ""}:`,
      cause.message,
      cause.stack,
    );
    // Persist so the stack is available after a crash, even though this path
    // is non-fatal and keeps the JS bridge alive.
    persistErrorDiagnostic(cause, false, context ?? undefined);
  } catch (cause) {
    console.error("[Vonix reported error handler failed]", context, cause);
  }
}

/**
 * Installs a best-effort net for unhandled promise rejections.
 *
 * React Native 0.86 routes unhandled promise rejections straight to the
 * native `RCTExceptionsManager.reportFatal` path (-> `abort()` / SIGABRT)
 * and does NOT forward them through `ErrorUtils.setGlobalHandler`. Because
 * of that, no pure-JS handler can catch every unhandled rejection; the
 * reliable defense is `.catch()` on every async call (applied to
 * ride-selection / cargo / moped mount effects in this Phase 1).
 *
 * This function still installs `ErrorUtils.setGlobalHandler` as a secondary
 * net: some RN/Expo builds DO route rejections through it, and it always
 * catches uncaught synchronous errors. Either way, every path that reaches
 * it is persisted to `Documents/vonix-last-error.txt` with message + stack +
 * timestamp so a future Release crash leaves a JS trace instead of a silent
 * native abort.
 */
export function installUnhandledRejectionHandler(): void {
  if (typeof ErrorUtils === "undefined" || !ErrorUtils.setGlobalHandler) {
    console.warn("ErrorUtils.setGlobalHandler is unavailable on this platform.");
    return;
  }
  ErrorUtils.setGlobalHandler((error: Error | unknown, isFatal?: boolean) => {
    const cause = error instanceof Error ? error : new Error(String(error));
    console.error(
      "[Vonix global error handler] Uncaught JS error / rejection:",
      { message: cause.message, stack: cause.stack, wasFatal: isFatal === true },
    );
    persistErrorDiagnostic(cause, isFatal === true, "global-handler");
  });
}
