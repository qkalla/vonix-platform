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
    remoteSeedAllowed
      ? "Remote seeding requires NODE_ENV=development and VONIX_SEED_REMOTE=1."
      : "Admin/zone seeding is limited to the isolated development vonix_test database.",
  );
}

const adminPassword = process.env.VONIX_ADMIN_PASSWORD;
if (!adminPassword || adminPassword.length < 16) {
  throw new Error(
    "Set VONIX_ADMIN_PASSWORD to a unique value of at least 16 characters.",
  );
}

const prisma = new PrismaClient();
const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
const verifiedAt = new Date();

const YEREVAN_ZONES = [
  { name: "Kentron", latitude: 40.1792, longitude: 44.5151, radiusMeters: 3000, baseMultiplier: 1.15 },
  { name: "Erebuni", latitude: 40.15, longitude: 44.535, radiusMeters: 2500, baseMultiplier: 1.05 },
  { name: "Arabkir", latitude: 40.2, longitude: 44.495, radiusMeters: 2500, baseMultiplier: 1 },
  { name: "Zvartnots Airport", latitude: 40.1472, longitude: 44.3959, radiusMeters: 4000, baseMultiplier: 1.4 },
  { name: "Abovyan", latitude: 40.263, longitude: 44.536, radiusMeters: 3000, baseMultiplier: 1.1 },
  { name: "Nor Nork", latitude: 40.133, longitude: 44.483, radiusMeters: 2500, baseMultiplier: 1 },
  { name: "Shengavit", latitude: 40.157, longitude: 44.503, radiusMeters: 2500, baseMultiplier: 1 },
  { name: "Malatia-Sebastia", latitude: 40.171, longitude: 44.49, radiusMeters: 2500, baseMultiplier: 1 },
] as const;

const PROVINCE_ZONES = [
  { name: "Gyumri", latitude: 40.795, longitude: 43.851, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Vanadzor", latitude: 40.803, longitude: 44.493, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Kapan", latitude: 39.208, longitude: 46.408, radiusMeters: 10000, baseMultiplier: 1 },
  { name: "Dilijan", latitude: 40.816, longitude: 44.873, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Ijevan", latitude: 40.879, longitude: 45.153, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Armavir", latitude: 40.155, longitude: 44.038, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Masis", latitude: 40.085, longitude: 44.417, radiusMeters: 8000, baseMultiplier: 1.05 },
  { name: "Artashat", latitude: 39.953, longitude: 44.55, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Charentsavan", latitude: 40.397, longitude: 44.497, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Ejmiatsin", latitude: 40.332, longitude: 44.041, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Hrazdan", latitude: 40.5, longitude: 44.7, radiusMeters: 8000, baseMultiplier: 1 },
  { name: "Gavar", latitude: 40.35, longitude: 45.12, radiusMeters: 8000, baseMultiplier: 1 },
] as const;

try {
  const admin = await prisma.user.upsert({
    where: { email: "admin@vonix.local" },
    create: {
      accountId: createAccountId(),
      email: "admin@vonix.local",
      emailVerifiedAt: verifiedAt,
      firstName: "Vonix",
      lastName: "Super Admin",
      passwordHash,
      roles: [Role.SUPER_ADMIN],
    },
    update: {
      emailVerifiedAt: verifiedAt,
      passwordHash,
      roles: [Role.SUPER_ADMIN],
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  console.log(`SUPER_ADMIN ready: ${admin.email} (id ${admin.id})`);

  for (const zone of [...YEREVAN_ZONES, ...PROVINCE_ZONES]) {
    await prisma.pricingZone.upsert({
      where: { id: `zone_${zone.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}` },
      create: {
        id: `zone_${zone.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        name: zone.name,
        latitude: zone.latitude,
        longitude: zone.longitude,
        radiusMeters: zone.radiusMeters,
        baseMultiplier: zone.baseMultiplier,
        isActive: true,
      },
      update: {
        latitude: zone.latitude,
        longitude: zone.longitude,
        radiusMeters: zone.radiusMeters,
        baseMultiplier: zone.baseMultiplier,
        isActive: true,
      },
    });
  }
  console.log(
    `Pricing zones seeded: ${YEREVAN_ZONES.length} Yerevan + ${PROVINCE_ZONES.length} provinces.`,
  );
} finally {
  await prisma.$disconnect();
}
