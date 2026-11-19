import "dotenv/config";
import argon2 from "argon2";
import { PrismaClient, Role, VehicleType } from "@prisma/client";
import { createAccountId } from "../src/accountId.js";

if (
  process.env.NODE_ENV !== "development" ||
  process.env.VONIX_E2E_SEED !== "1" ||
  !new URL(process.env.DATABASE_URL ?? "http://invalid").pathname.includes("vonix_test")
) {
  throw new Error("E2E seeding is limited to the isolated development vonix_test database.");
}

const password = process.env.VONIX_E2E_PASSWORD;
if (!password || password.length < 16) {
  throw new Error("Set VONIX_E2E_PASSWORD to a unique value of at least 16 characters.");
}

const prisma = new PrismaClient();
const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
const verifiedAt = new Date();

try {
  await prisma.user.upsert({
    where: { email: "client.e2e@vonix.local" },
    create: {
      accountId: createAccountId(),
      email: "client.e2e@vonix.local",
      emailVerifiedAt: verifiedAt,
      firstName: "Vonix",
      lastName: "Test Client",
      passwordHash,
      roles: [Role.CLIENT],
    },
    update: {
      emailVerifiedAt: verifiedAt,
      passwordHash,
      roles: [Role.CLIENT],
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  const driver = await prisma.user.upsert({
    where: { email: "driver.e2e@vonix.local" },
    create: {
      accountId: createAccountId(),
      email: "driver.e2e@vonix.local",
      emailVerifiedAt: verifiedAt,
      firstName: "Vonix",
      lastName: "Test Driver",
      passwordHash,
      roles: [Role.RIDE_DRIVER],
    },
    update: {
      emailVerifiedAt: verifiedAt,
      passwordHash,
      roles: [Role.RIDE_DRIVER],
      failedLoginCount: 0,
      lockedUntil: null,
    },
    select: { id: true },
  });
  await prisma.driverProfile.upsert({
    where: { userId: driver.id },
    create: {
      userId: driver.id,
      isVerified: true,
      isOnline: false,
      vehicleType: VehicleType.CAR,
      vehicleRegistration: "E2E-TEST",
    },
    update: {
      isVerified: true,
      isOnline: false,
      vehicleType: VehicleType.CAR,
      vehicleRegistration: "E2E-TEST",
    },
  });
  console.info("Seeded local E2E accounts: client.e2e@vonix.local, driver.e2e@vonix.local");
} finally {
  await prisma.$disconnect();
}
