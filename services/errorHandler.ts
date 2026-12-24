import { ErrorUtils } from "react-native";
import { File, Paths } from "expo-file-system";

type RNHandleException = (
  error: unknown,
  isFatal: boolean,
  reportToConsole: boolean,
) => boolean;

/** Persists the last JavaScript error for retrieval from the app container. */
export function persistErrorDiagnostic(
  error: unknown,
  isFatal?: boolean,
  componentStack?: string,
): void {
  try {
    const cause = error instanceof Error ? error : new Error(String(error));
    const record = {
      timestamp: new Date().toISOString(),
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
 * `SIGABRT`.
 *
 * Two layers:
 * 1. `ErrorUtils.setGlobalHandler` catches uncaught synchronous JS exceptions
 *    that flow through React Native's require guard.
 * 2. `global.RN$handleException` is a safety net for every fatal exception
 *    that reaches RN's exception dispatcher — including unhandled promise
 *    rejections and native Obj-C exceptions thrown from TurboModule methods
 *    (e.g. expo-location). These bypass `ErrorUtils` entirely and would
 *    otherwise call `RCTExceptionsManager.reportFatal` → `abort()`. Returning
 *    `true` from `RN$handleException` tells RN the exception is handled and
 *    prevents `reportFatal` from being invoked.
 *
 * The handler never re-throws: it logs the error, marks it non-fatal so the
 * JS bridge stays alive, and persists it to Documents/vonix-last-error.txt so
 * the stack survives a later Release crash triage.
 */
export function installGlobalErrorHandler(): void {
  if (typeof ErrorUtils === "undefined" || !ErrorUtils.setGlobalHandler) {
    console.warn("ErrorUtils.setGlobalHandler is unavailable on this platform.");
    return;
  }

  ErrorUtils.setGlobalHandler((error: Error | unknown, isFatal?: boolean) => {
    const cause = error instanceof Error ? error : new Error(String(error));
    console.error("[Vonix global error handler] Uncaught JS error:", {
      message: cause.message,
      stack: cause.stack,
      wasFatal: isFatal === true,
    });
    persistErrorDiagnostic(cause, isFatal === true, "global-handler");
  });

  installRNHandleExceptionSafetyNet();
}

/**
 * Installs `global.RN$handleException` as a terminal safety net. RN calls this
 * before `ExceptionsManager.handleException` for every fatal exception —
 * including unhandled promise rejections and native TurboModule throws that
 * bypass `ErrorUtils.setGlobalHandler`. Returning `true` prevents
 * `RCTExceptionsManager.reportFatal` → `abort()`.
 */
function installRNHandleExceptionSafetyNet(): void {
  if ((globalThis as unknown as { RN$handleException?: RNHandleException }).RN$handleException) {
    return;
  }

  const handler: RNHandleException = (_error, _isFatal, _reportToConsole) => {
    try {
      persistErrorDiagnostic(
        new Error("Fatal exception intercepted by RN$handleException safety net"),
        true,
        "RN$handleException",
      );
    } catch {
      // Never let the safety net itself throw.
    }
    return true; // Tell RN the exception is handled — do NOT call reportFatal.
  };

  (globalThis as unknown as { RN$handleException?: RNHandleException }).RN$handleException =
    handler;
}

/**
 * Alias for `installGlobalErrorHandler`, kept for call sites that want to
 * express intent about unhandled-rejection coverage. Installs both the
 * `ErrorUtils.setGlobalHandler` net (sync errors) and the `RN$handleException`
 * safety net (fatal exceptions incl. unhandled rejections and TurboModule
 * throws). The primary defense against unhandled promise rejections remains
 * `.catch()` on every async call.
 */
export const installUnhandledRejectionHandler = installGlobalErrorHandler;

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

// Self-install the global JS error safety net as soon as this module is first
// imported, so global.RN$handleException and ErrorUtils.setGlobalHandler are
// active BEFORE any expo-router / screen module can trigger
// RCTExceptionsManager.reportFatal → abort(). Idempotent: re-imports are
// no-ops once global.RN$handleException is set.
installGlobalErrorHandler();
