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
import { encryptPII } from "../fieldCrypto.js";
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
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(`Vonix admin account CLI

Usage: npm run admin:account -- [options]

Identity (at least one required):
  --phone +37491234567     E.164 phone
  --email user@example.com
Profile:
  --first-name NAME --last-name NAME   (default: Admin Account)
  --password SECRET         sets password hash on create/update
  --roles RIDE_DRIVER,RESTAURANT_OWNER comma-separated Role enum values
  --status VERIFIED         UNVERIFIED|PENDING_REVIEW|PENDING_OFFICE_VISIT|VERIFIED|REJECTED
Partner provisioning:
  --kind client|driver|merchant   (default: client)
  --category FOOD|GROCERY|PHARMACY|BEAUTY|SHOP   (merchant, default FOOD)
  --address ADDRESS --lat LATITUDE --lng LONGITUDE   (required for merchants)
  --tin 12345678 --entity LLC|IE|SOLE_PROPRIETOR|OTHER
  --iban AM00... --idram +374XXXXXXXX   (stored on merchant profile fields)

Requires DATABASE_URL. Every mutation writes an AuditLog row.`);
    return;
  }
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
  const merchantProvisioning =
    kind === "merchant" ||
    roles.some((role) =>
      ["RESTAURANT_OWNER", "GROCERY_OWNER", "PHARMA_BEAUTY_OWNER"].includes(role),
    );
  const merchantLocation = merchantProvisioning
    ? {
        address: arg("address")?.trim() ?? "",
        latitude: Number(arg("lat")),
        longitude: Number(arg("lng")),
      }
    : null;
  if (
    merchantLocation &&
    (!merchantLocation.address ||
      merchantLocation.address.length > 300 ||
      !Number.isFinite(merchantLocation.latitude) ||
      merchantLocation.latitude < -90 ||
      merchantLocation.latitude > 90 ||
      !Number.isFinite(merchantLocation.longitude) ||
      merchantLocation.longitude < -180 ||
      merchantLocation.longitude > 180)
  ) {
    console.error("Provide a valid --address, --lat, and --lng for merchant provisioning.");
    process.exit(1);
  }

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
    if (!merchantLocation) {
      throw new Error("Merchant location was not validated.");
    }
    const merchantFields: {
      taxRegistrationNumber?: string;
      bankIban?: string;
      storeSettings?: Prisma.InputJsonValue;
    } = {};
    if (tin) merchantFields.taxRegistrationNumber = encryptPII(tin);
    if (iban) merchantFields.bankIban = iban;
    if (entity || idram) {
      const current = await prisma.merchantProfile.findUnique({
        where: { userId: user.id },
        select: { storeSettings: true },
      });
      const settings =
        typeof current?.storeSettings === "object" &&
        current.storeSettings !== null &&
        !Array.isArray(current.storeSettings)
          ? { ...(current.storeSettings as Record<string, unknown>) }
          : {};
      if (entity) settings.legalEntityType = entity;
      if (idram) settings.idramPhone = idram;
      merchantFields.storeSettings = settings as Prisma.InputJsonValue;
    }
    await prisma.merchantProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        businessName: `${firstName} ${lastName} Co.`,
        category: (arg("category") ?? "FOOD") as "FOOD" | "GROCERY" | "PHARMACY" | "BEAUTY" | "SHOP",
        address: merchantLocation.address,
        latitude: merchantLocation.latitude,
        longitude: merchantLocation.longitude,
        verificationStatus: status,
        isVerified: status === VerificationStatus.VERIFIED,
        ...merchantFields,
      },
      update: {
        verificationStatus: status,
        ...(status === VerificationStatus.VERIFIED ? { isVerified: true } : {}),
        ...merchantFields,
      },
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
