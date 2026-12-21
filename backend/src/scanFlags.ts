/**
 * Idle-aware scheduling flags for the Neon-touching background scans.
 *
 * Each flag starts optimistic (true) so the boot-time hydration scan always
 * runs once. A successful scan that finds zero candidate rows parks the flag;
 * the next interval tick skips Prisma entirely until a wake*() helper re-arms
 * it. A scan that throws never clears the flag, so a transient DB error can
 * never silently disable recovery work.
 *
 * wake*() helpers must be called from every code path that creates an order or
 * transitions an order/scheduled order/pending merchant acceptance into a
 * state the corresponding scan cares about.
 */
export const idleScanFlags: {
  merchantDispatch: boolean;
  rideSearchTimeout: boolean;
  driverRecovery: boolean;
  merchantAcceptance: boolean;
} = {
  merchantDispatch: true,
  rideSearchTimeout: true,
  driverRecovery: true,
  merchantAcceptance: true,
};

/** A new order was created or returned to REQUESTED — dispatch scans may have work. */
export function wakeOrderRequestScans(): void {
  idleScanFlags.rideSearchTimeout = true;
  idleScanFlags.merchantDispatch = true;
  idleScanFlags.merchantAcceptance = true;
}

/** An order entered (or re-entered) a driver-assigned pickup/in-transit phase. */
export function wakeDriverRecoveryScan(): void {
  idleScanFlags.driverRecovery = true;
}
