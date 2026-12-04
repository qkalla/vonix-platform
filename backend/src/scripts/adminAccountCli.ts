/**
 * Terminal admin CLI — create/upsert accounts and set verification status.
 *
 * Usage:
 *   npx tsx src/scripts/adminAccountCli.ts \
 *     --phone +37491234567 --email ops@vonix.am \
 *     --first-name "Aram" --last-name "Petrosyan" \
 *     --roles RIDE_DRIVER,RESTAURANT_OWNER \
 *     --status VERIFIED \
 *     [--password "Secret!"] [--kind driver|merchant|client] \
 *     [--tin 12345678] [--entity LLC] [--iban AM...] [--idram +374...]
 *
 * Requires DATABASE_URL. Safe to run against production — every mutation
 * writes an AuditLog row.
 */
import { randomBytes } from "node:crypto";
import { prisma } from "../db.js";
import { createAccountId } from "../accountId.js";
import { Role, VerificationStatus, type Prisma } from "@prisma/client";

const VALID_ROLES = new Set(Object.values(Role));
const VALID_STATUS = new Set(Object.values(VerificationStatus));

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}
function args(name: string): string[] {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx < 0) return [];
  const out: string[] = [];
  for (let i = idx + 1; i < process.argv.length; i += 1) {
    const value = process.argv[i];
    if (value === undefined || value.startsWith("--")) break;
    out.push(value);
  }
  return out;
}

async function hashPassword(password: string): Promise<string> {
  // Matches backend/src/security.ts hashSecret format (argon2id).
  const argon2 = await import("argon2");
  return argon2.hash(password, { type: argon2.argon2id });
}

async function main(): Promise<void> {
  const phone = arg("phone")?.trim();
  const email = arg("email")?.trim().toLowerCase();
  const firstName = arg("first-name")?.trim() ?? "Admin";
  const lastName = arg("last-name")?.trim() ?? "Account";
  const rolesRaw = (arg("roles") ?? "CLIENT").split(",").map((r) => r.trim().toUpperCase());
  const statusRaw = (arg("status") ?? "VERIFIED").toUpperCase();
  const kind = arg("kind") ?? "client";
  const password = arg("password");
  const tin = arg("tin");
  const entity = arg("entity");
  const iban = arg("iban");
  const idram = arg("idram");

  if (!phone && !email) {
    console.error("Provide --phone and/or --email.");
    process.exit(1);
  }
  const roles = rolesRaw.filter((r): r is Role => VALID_ROLES.has(r as Role));
  if (!roles.length) {
    console.error(`Invalid roles: ${rolesRaw.join(",")}. Valid: ${[...VALID_ROLES].join(", ")}`);
    process.exit(1);
  }
  if (!VALID_STATUS.has(statusRaw as VerificationStatus)) {
    console.error(`Invalid status: ${statusRaw}. Valid: ${[...VALID_STATUS].join(", ")}`);
    process.exit(1);
  }
  const status = statusRaw as VerificationStatus;

  const where: Prisma.UserWhereInput = phone
    ? { phone }
    : { email: email! };
  const existing = await prisma.user.findFirst({ where, select: { id: true } });

  const data: Prisma.UserUncheckedUpdateInput = {
    firstName,
    lastName,
    roles,
    verificationStatus: status,
    ...(phone ? { phoneVerifiedAt: new Date() } : {}),
    ...(email ? { emailVerifiedAt: new Date() } : {}),
    ...(password ? { passwordHash: await hashPassword(password) } : {}),
  };

  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data })
    : await prisma.user.create({
        data: {
          accountId: createAccountId(kind === "merchant" ? "business" : "individual"),
          phone: phone ?? null,
          email: email ?? null,
          passwordHash: password
            ? await hashPassword(password)
            : await hashPassword(randomBytes(24).toString("base64url")),
          firstName,
          lastName,
          roles,
          verificationStatus: status,
          ...(phone ? { phoneVerifiedAt: new Date() } : {}),
          ...(email ? { emailVerifiedAt: new Date() } : {}),
          ...(kind === "client" ? { clientProfile: { create: {} } } : {}),
        },
      });

  // Profile stubs so driver/merchant surfaces resolve immediately.
  if (kind === "driver" || roles.some((r) => ["RIDE_DRIVER", "MOPED_COURIER", "CARGO_DRIVER"].includes(r))) {
    await prisma.driverProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        verificationStatus: status,
        isVerified: status === VerificationStatus.VERIFIED,
      },
      update: {
        verificationStatus: status,
        ...(status === VerificationStatus.VERIFIED ? { isVerified: true } : {}),
      },
    });
  }
  if (kind === "merchant" || roles.some((r) => ["RESTAURANT_OWNER", "GROCERY_OWNER", "PHARMA_BEAUTY_OWNER"].includes(r))) {
    await prisma.merchantProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        businessName: `${firstName} ${lastName} Co.`,
        category: (arg("category") ?? "FOOD") as "FOOD" | "GROCERY" | "PHARMACY" | "BEAUTY" | "SHOP",
        address: arg("address") ?? "Yerevan, Armenia",
        latitude: Number(arg("lat") ?? "40.1792"),
        longitude: Number(arg("lng") ?? "44.5152"),
        verificationStatus: status,
        isVerified: status === VerificationStatus.VERIFIED,
      },
      update: { verificationStatus: status },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorEmail: "admin-cli",
      action: existing ? "admin.cli.account_update" : "admin.cli.account_create",
      entityType: "User",
      entityId: user.id,
      metadata: { roles, status, kind, phone, email },
    },
  });

  console.log(JSON.stringify({
    ok: true,
    userId: user.id,
    accountId: (user as { accountId?: string }).accountId,
    created: !existing,
    roles,
    verificationStatus: status,
  }, null, 2));
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
