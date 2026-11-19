import "dotenv/config";
import argon2 from "argon2";
import { PrismaClient, Role } from "@prisma/client";
import { createAccountId } from "../src/accountId.js";

const remoteSeedAllowed = process.env.VONIX_SEED_REMOTE === "1";
const databasePath = new URL(
  process.env.DATABASE_URL ?? "http://invalid",
).pathname;
if (
  process.env.NODE_ENV !== "development" ||
  (!remoteSeedAllowed && !databasePath.includes("vonix_test"))
) {
  throw new Error(
    "Staff seeding requires NODE_ENV=development on vonix_test, or VONIX_SEED_REMOTE=1 for an approved remote seed.",
  );
}

const staffPassword =
  process.env.VONIX_STAFF_PASSWORD ??
  `Vx!${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}9Z`;
if (staffPassword.length < 12) {
  throw new Error("VONIX_STAFF_PASSWORD must be at least 12 characters.");
}

const prisma = new PrismaClient();
const passwordHash = await argon2.hash(staffPassword, { type: argon2.argon2id });
const verifiedAt = new Date();

const STAFF = [
  { email: "admin@vonix.am", firstName: "Vonix", lastName: "Admin", role: Role.ADMIN },
  { email: "support@vonix.am", firstName: "Vonix", lastName: "Support", role: Role.SUPPORT_AGENT },
  { email: "ops@vonix.am", firstName: "Vonix", lastName: "Operations", role: Role.OPERATIONS_AGENT },
  { email: "kyc@vonix.am", firstName: "Vonix", lastName: "KYC Verifier", role: Role.IN_OFFICE_VERIFIER },
  { email: "finance@vonix.am", firstName: "Vonix", lastName: "Finance", role: Role.FINANCE_MANAGER },
] as const;

try {
  for (const member of STAFF) {
    const user = await prisma.user.upsert({
      where: { email: member.email },
      create: {
        accountId: createAccountId(),
        email: member.email,
        emailVerifiedAt: verifiedAt,
        firstName: member.firstName,
        lastName: member.lastName,
        passwordHash,
        roles: [member.role],
      },
      update: {
        emailVerifiedAt: verifiedAt,
        passwordHash,
        roles: [member.role],
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    console.log(`staff ready: ${member.email} (${member.role}) id=${user.id}`);
  }
  console.log(`Shared staff password: ${staffPassword}`);
} finally {
  await prisma.$disconnect();
}
