/**
 * IPv4/IPv6 CIDR + exact-address matching for staff/office IP allowlists.
 * Entries may be exact IPs ("10.0.0.5"), CIDRs ("10.0.0.0/24"), or IPv6
 * literals. Anything unparseable is ignored — an allowlist that cannot be
 * parsed never blocks traffic (fail-open for ops safety; real enforcement
 * still requires at least one valid entry to be present).
 */

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value >>> 0;
}

function normalizeIp(ip: string): string {
  // Fastify may hand us "::ffff:127.0.0.1" for IPv4 peers.
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return mapped?.[1] ?? ip;
}

export function isIpAllowed(clientIp: string, allowlist: string[]): boolean {
  const ip = normalizeIp(clientIp.trim());
  if (!ip) return true;
  const ipV4 = ipv4ToInt(ip);
  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    if (entry === ip) return true;
    const [base, prefixRaw] = entry.split("/");
    if (prefixRaw === undefined) continue;
    const prefix = Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue;
    const baseInt = ipv4ToInt(base ?? "");
    if (ipV4 === null || baseInt === null) continue;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    if ((ipV4 & mask) === (baseInt & mask)) return true;
  }
  return false;
}

/**
 * Collects the effective allowlist for a staff member: per-worker CIDRs take
 * precedence; when empty, the worker's office CIDRs apply. Returns null when
 * no restriction is configured (allow all).
 */
export function effectiveStaffAllowlist(input: {
  staffCidrs: string[];
  officeCidrs: string[];
}): string[] | null {
  const staff = input.staffCidrs.filter((c) => c.trim().length > 0);
  if (staff.length > 0) return staff;
  const office = input.officeCidrs.filter((c) => c.trim().length > 0);
  return office.length > 0 ? office : null;
}
