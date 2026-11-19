export const DRIVER_CASH_DEBT_LIMIT_AMD = 10_000;

export type DriverCashDispatchStatus =
  | "OFFLINE"
  | "AVAILABLE"
  | "BLOCKED_PENDING_CASH_SETTLEMENT"
  | "SUSPENDED";

export function driverCashDispatchStatus(
  cashDebtAmd: number,
  isOnline: boolean,
  dispatchBlockedUntil: Date | null,
  now = Date.now(),
): DriverCashDispatchStatus {
  if (cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
    return "BLOCKED_PENDING_CASH_SETTLEMENT";
  }
  if (dispatchBlockedUntil && dispatchBlockedUntil.getTime() > now) {
    return "SUSPENDED";
  }
  return isOnline ? "AVAILABLE" : "OFFLINE";
}
