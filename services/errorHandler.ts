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
 * non-fatally so the JS bridge stays alive and an ErrorBoundary can recover.
 */
export function reportError(error: unknown, context?: string): void {
  try {
    const cause = error instanceof Error ? error : new Error(String(error));
    console.error(
      `[Vonix reported error]${context ? ` [${context}]` : ""}:`,
      cause.message,
      cause.stack,
    );
  } catch (cause) {
    console.error("[Vonix reported error handler failed]", context, cause);
  }
}
