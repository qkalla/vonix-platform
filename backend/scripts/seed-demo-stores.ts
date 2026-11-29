import "dotenv/config";
import argon2 from "argon2";
import {
  CatalogCategory,
  PrismaClient,
  Role,
  ServiceTier,
  VehicleType,
  VerificationStatus,
} from "@prisma/client";
import { redis } from "../src/redis.js";
import {
  CATALOG_TEMPLATES,
  catalogIconUrl,
  seedMerchantCatalogTemplate,
} from "../src/catalogTemplates.js";
import { Prisma } from "@prisma/client";
import { createAccountId } from "../src/accountId.js";
import { randomYerevanCoordinate } from "../src/yerevanCoordinates.js";

const databaseUrl = new URL(process.env.DATABASE_URL ?? "http://invalid");
const redisUrl = new URL(process.env.REDIS_URL ?? "http://invalid");
const remoteSeedAllowed = process.env.VONIX_SEED_REMOTE === "1";
const loopbackHosts = ["127.0.0.1", "localhost", "::1"];
if (
  process.env.NODE_ENV !== "development" ||
  process.env.VONIX_DEMO_SEED !== "1" ||
  (!remoteSeedAllowed &&
    (!databaseUrl.pathname.includes("vonix_test") ||
      !loopbackHosts.includes(databaseUrl.hostname) ||
      !loopbackHosts.includes(redisUrl.hostname)))
) {
  throw new Error(
    "Demo seeding requires NODE_ENV=development, VONIX_DEMO_SEED=1, and loopback Vonix test database/Redis services (or VONIX_SEED_REMOTE=1 for an explicitly approved remote seed).",
  );
}

const password = process.env.VONIX_DEMO_PASSWORD;
if (!password || password.length < 8) {
  throw new Error("Set VONIX_DEMO_PASSWORD to a local demo password of at least 8 characters.");
}
const cargoPassword = process.env.VONIX_CARGO_DEMO_PASSWORD ?? password;

const prisma = new PrismaClient();
const verifiedAt = new Date();
const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

async function upsertUser(input: {
  email: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  password?: string;
}) {
  const hash = input.password && input.password !== password
    ? await argon2.hash(input.password, { type: argon2.argon2id })
    : passwordHash;
  return prisma.user.upsert({
    where: { email: input.email },
    create: {
      accountId: createAccountId(),
      email: input.email,
      emailVerifiedAt: verifiedAt,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash: hash,
      roles: input.roles,
    },
    update: {
      emailVerifiedAt: verifiedAt,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash: hash,
      roles: input.roles,
      failedLoginCount: 0,
      lockedUntil: null,
    },
    select: { id: true },
  });
}

function resolveRealisticDescription(productName: string, storeName: string): string {
  const map: Record<string, string> = {
    "Compact Umbrella": "Windproof automatic compact umbrella",
    "Antiseptic Wipes": "Antiseptic alcohol-free wipes · 40 pcs",
    "Vitamin C": "1,000 mg vitamin C · 20 effervescent tablets",
    "Adhesive Bandages": "24 waterproof breathable strips",
    "Double Cheeseburger": "Double beef patty, aged cheddar & house sauce",
    "Karas Classic Burger": "Prime beef patty, fresh lettuce, tomato & brioche bun",
    "French Fries": "Crispy golden cut potatoes with sea salt",
    "Tarragon Lemonade": "Traditional Armenian refreshing tarragon blend · 500 ml",
    "Armenian Matsoni": "Cultured creamy whole milk matsoni · 450 g",
    "Fresh Lavash": "Stone-baked soft Armenian thin flatbread · 3 sheets",
    "Jermuk Mineral Water": "Natural sparkling mineral spring water · 500 ml glass",
    "Apricot Juice": "100% natural Ararat valley apricot nectar · 1 L",
    "Daily Hydration Cream": "Hyaluronic deep moisture cream · 50 ml jar",
    "Gentle Facial Cleanser": "Calming pH-balanced foam wash with chamomile · 150 ml",
    "Reusable Water Bottle": "Double-wall insulated stainless steel flask · 750 ml",
    "Armenian Churchkhela": "Traditional walnut sausage dipped in grape syrup · 250 g",
    "Chocolate Truffle Box": "Handcrafted dark & milk chocolate pralines · 12 pcs",
    "Glazed Walnuts": "Crisp caramelized mountain walnuts · 200 g pack",
    "Fruit Jellies": "Pectin-based natural fruit slices · 250 g box",
    "Yerevan Classic Burger": "Grilled beef patty, sharp cheddar & pickled cucumbers",
    "Sevan Veggie Burger": "Crispy chickpea patty, avocado salsa & vegan aioli",
  };
  return map[productName] ?? `${productName} · Premium quality selection at ${storeName}`;
}

const stores = [
  {
    email: "karas.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Karas Demo",
    ownerRole: Role.RESTAURANT_OWNER,
    category: CatalogCategory.FOOD,
    businessName: "Karas Burger · Dalma",
    address: "Dalma Garden Mall, Tsitsernakaberd Highway, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.karas.demo@vonix.local",
    courierLastName: "Karas Courier",
    courierTier: ServiceTier.FOOD_DELIVERY,
    vehicleRegistration: "DEMO-KARAS-01",
    sections: [
      {
        name: "Burgers",
        products: [
          { name: "Karas Classic Burger", sku: "DEMO-KARAS-CLASSIC", priceAmd: 2900, imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80" },
          { name: "Double Cheeseburger", sku: "DEMO-KARAS-DOUBLE-CHEESE", priceAmd: 3500, imageUrl: "https://images.unsplash.com/photo-1586190848861-99aa4a171e90?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Sides & Drinks",
        products: [
          { name: "French Fries", sku: "DEMO-KARAS-FRIES", priceAmd: 900, imageUrl: "https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=800&q=80" },
          { name: "Tarragon Lemonade", sku: "DEMO-KARAS-LEMONADE", priceAmd: 950, imageUrl: "https://images.unsplash.com/photo-1513558161293-cdaf765edfd7?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "grocery.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Grocery Demo",
    ownerRole: Role.GROCERY_OWNER,
    category: CatalogCategory.GROCERY,
    businessName: "Vonix Express Supermarket",
    address: "12 Northern Avenue, Kentron, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.grocery.demo@vonix.local",
    courierLastName: "Grocery Courier",
    courierTier: ServiceTier.GROCERY,
    vehicleRegistration: "DEMO-GROCERY-01",
    sections: [
      {
        name: "Dairy & Bakery",
        products: [
          { name: "Armenian Matsoni", sku: "DEMO-GROCERY-MATSONI", priceAmd: 650, imageUrl: "https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=800&q=80" },
          { name: "Fresh Lavash", sku: "DEMO-GROCERY-LAVASH", priceAmd: 450, imageUrl: "https://images.unsplash.com/photo-1586444248902-2f64eddc13df?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Beverages",
        products: [
          { name: "Jermuk Mineral Water", sku: "DEMO-GROCERY-JERMUK", priceAmd: 500, imageUrl: "https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=800&q=80" },
          { name: "Apricot Juice", sku: "DEMO-GROCERY-APRICOT-JUICE", priceAmd: 850, imageUrl: "https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "pharmacy.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Cascade Pharmacy",
    ownerRole: Role.PHARMA_BEAUTY_OWNER,
    category: CatalogCategory.PHARMACY,
    businessName: "Vonix Cascade Pharmacy",
    address: "9 Tamanyan Street, Cascade, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1576602976047-174e57a47881?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.pharmacy.demo@vonix.local",
    courierLastName: "Pharmacy Courier",
    courierTier: ServiceTier.PHARMACY,
    vehicleRegistration: "DEMO-PHARMACY-01",
    sections: [
      {
        name: "First Aid",
        products: [
          { name: "Adhesive Bandages", sku: "DEMO-PHARMACY-BANDAGES", priceAmd: 850, imageUrl: "https://images.unsplash.com/photo-1603398938378-e54eab446dde?auto=format&fit=crop&w=800&q=80" },
          { name: "Antiseptic Wipes", sku: "DEMO-PHARMACY-WIPES", priceAmd: 700, imageUrl: "https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Vitamins",
        products: [
          { name: "Vitamin C", sku: "DEMO-PHARMACY-VITAMIN-C", priceAmd: 1800, imageUrl: "https://images.unsplash.com/photo-1584017911766-d451b3d0e843?auto=format&fit=crop&w=800&q=80" },
          { name: "Vitamin D3 Drops", sku: "DEMO-PHARMACY-VITAMIN-D3", priceAmd: 2600, imageUrl: "https://images.unsplash.com/photo-1550572017-edd951b55104?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Pain & Fever",
        products: [
          { name: "Ibuprofen 400mg", sku: "DEMO-PHARMACY-IBUPROFEN", priceAmd: 900, imageUrl: "https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=800&q=80" },
          { name: "Paracetamol 500mg", sku: "DEMO-PHARMACY-PARACETAMOL", priceAmd: 650, imageUrl: "https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Cold & Allergy",
        products: [
          { name: "Allergy Relief 10mg", sku: "DEMO-PHARMACY-ALLERGY", priceAmd: 1200, imageUrl: "https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=800&q=80" },
          { name: "Throat Lozenges · Honey", sku: "DEMO-PHARMACY-LOZENGES", priceAmd: 750, imageUrl: "https://images.unsplash.com/photo-1607619056574-7b8d3ee536b2?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Baby",
        products: [
          { name: "Baby Gentle Shampoo", sku: "DEMO-PHARMACY-BABY-SHAMPOO", priceAmd: 1900, imageUrl: "https://images.unsplash.com/photo-1519689680058-324335c77eba?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "beauty.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Beauty Demo",
    ownerRole: Role.PHARMA_BEAUTY_OWNER,
    category: CatalogCategory.BEAUTY,
    businessName: "Vonix Beauty Studio",
    address: "5 Abovyan Street, Kentron, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.beauty.demo@vonix.local",
    courierLastName: "Beauty Courier",
    courierTier: ServiceTier.PHARMACY,
    vehicleRegistration: "DEMO-BEAUTY-01",
    sections: [
      {
        name: "Skincare",
        products: [
          { name: "Daily Hydration Cream", sku: "DEMO-BEAUTY-HYDRATION", priceAmd: 4200, imageUrl: "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=800&q=80" },
          { name: "Gentle Facial Cleanser", sku: "DEMO-BEAUTY-CLEANSER", priceAmd: 3100, imageUrl: "https://images.unsplash.com/photo-1556229010-6c3f2c9ca5f8?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "shop.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Retail Demo",
    ownerRole: Role.PHARMA_BEAUTY_OWNER,
    category: CatalogCategory.SHOP,
    businessName: "Vonix Everyday Shop",
    address: "22 Tumanyan Street, Kentron, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1472851294608-062f824d29cc?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.shop.demo@vonix.local",
    courierLastName: "Retail Courier",
    courierTier: ServiceTier.GROCERY,
    vehicleRegistration: "DEMO-SHOP-01",
    sections: [
      {
        name: "Everyday Essentials",
        products: [
          { name: "Reusable Water Bottle", sku: "DEMO-SHOP-BOTTLE", priceAmd: 2800, imageUrl: "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=800&q=80" },
          { name: "Compact Umbrella", sku: "DEMO-SHOP-UMBRELLA", priceAmd: 3900, imageUrl: "https://images.unsplash.com/photo-1534353436294-0dbd4bdac845?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "sweets.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Sweets Demo",
    ownerRole: Role.PHARMA_BEAUTY_OWNER,
    category: CatalogCategory.SHOP,
    businessName: "Sweet House · Candy & Chocolates",
    address: "14 Abovyan Street, Kentron, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.sweets.demo@vonix.local",
    courierLastName: "Sweets Courier",
    courierTier: ServiceTier.GROCERY,
    vehicleRegistration: "DEMO-SWEETS-01",
    sections: [
      {
        name: "Sweets & Chocolates",
        products: [
          { name: "Armenian Churchkhela", sku: "DEMO-SWEETS-CHURCHKHELA", priceAmd: 1200, imageUrl: "https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80" },
          { name: "Chocolate Truffle Box", sku: "DEMO-SWEETS-TRUFFLES", priceAmd: 4500, imageUrl: "https://images.unsplash.com/photo-1549007994-cb92caebd54b?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Candy & Snacks",
        products: [
          { name: "Glazed Walnuts", sku: "DEMO-SWEETS-WALNUTS", priceAmd: 1600, imageUrl: "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?auto=format&fit=crop&w=800&q=80" },
          { name: "Fruit Jellies", sku: "DEMO-SWEETS-JELLIES", priceAmd: 950, imageUrl: "https://images.unsplash.com/photo-1606312619070-d48b4c652a52?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
  {
    email: "restaurant.demo@vonix.local",
    ownerFirst: "Vonix",
    ownerLast: "Kitchen Demo",
    ownerRole: Role.RESTAURANT_OWNER,
    category: CatalogCategory.FOOD,
    businessName: "Vonix Gourmet Kitchen",
    address: "18 Arshakunyats Avenue, near Yerevan Mall, Yerevan",
    imageUrl: "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80",
    courierEmail: "courier.food.demo@vonix.local",
    courierLastName: "Food Courier",
    courierTier: ServiceTier.FOOD_DELIVERY,
    vehicleRegistration: "DEMO-FOOD-01",
    sections: [
      {
        name: "Burgers",
        products: [
          { name: "Yerevan Classic Burger", sku: "DEMO-FOOD-CLASSIC-BURGER", priceAmd: 2900, imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80" },
          { name: "Sevan Veggie Burger", sku: "DEMO-FOOD-VEGGIE-BURGER", priceAmd: 2600, imageUrl: "https://images.unsplash.com/photo-1520072959219-c595dc870360?auto=format&fit=crop&w=800&q=80" },
        ],
      },
      {
        name: "Beverages",
        products: [
          { name: "Tarragon Lemonade", sku: "DEMO-FOOD-TARRAGON-LEMONADE", priceAmd: 950, imageUrl: "https://images.unsplash.com/photo-1513558161293-cdaf765edfd7?auto=format&fit=crop&w=800&q=80" },
        ],
      },
    ],
  },
] as const;

try {
  const customer = await upsertUser({
    email: "customer.demo@vonix.local",
    firstName: "Vonix",
    lastName: "Demo Customer",
    roles: [Role.CLIENT],
  });

  const rideDriver = await upsertUser({
    email: "driver.e2e@vonix.local",
    firstName: "Vonix",
    lastName: "Ride Driver",
    roles: [Role.RIDE_DRIVER],
  });
  const rideDriverLocation = randomYerevanCoordinate();
  await prisma.driverProfile.upsert({
    where: { userId: rideDriver.id },
    create: {
      userId: rideDriver.id,
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.CAR,
      serviceTier: ServiceTier.START,
      vehicleRegistration: "VN-RIDE-DEMO",
      latitude: rideDriverLocation.latitude,
      longitude: rideDriverLocation.longitude,
    },
    update: {
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.CAR,
      serviceTier: ServiceTier.START,
      vehicleRegistration: "VN-RIDE-DEMO",
      latitude: rideDriverLocation.latitude,
      longitude: rideDriverLocation.longitude,
    },
  });

  const cargoDriver = await upsertUser({
    email: "cargo.demo@vonix.am",
    firstName: "Vonix",
    lastName: "Cargo Demo",
    roles: [Role.CARGO_DRIVER],
    password: cargoPassword,
  });
  const cargoDriverLocation = randomYerevanCoordinate();
  await prisma.driverProfile.upsert({
    where: { userId: cargoDriver.id },
    create: {
      userId: cargoDriver.id,
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.SPRINTER,
      serviceTier: ServiceTier.CARGO,
      vehicleRegistration: "VN-CARGO-DEMO",
      latitude: cargoDriverLocation.latitude,
      longitude: cargoDriverLocation.longitude,
    },
    update: {
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.SPRINTER,
      serviceTier: ServiceTier.CARGO,
      vehicleRegistration: "VN-CARGO-DEMO",
      latitude: cargoDriverLocation.latitude,
      longitude: cargoDriverLocation.longitude,
    },
  });

  for (const store of stores) {
    const storeLocation = randomYerevanCoordinate();
    const owner = await upsertUser({
      email: store.email,
      firstName: store.ownerFirst,
      lastName: store.ownerLast,
      roles: [store.ownerRole],
    });
    const merchant = await prisma.merchantProfile.upsert({
      where: { userId: owner.id },
      create: {
        userId: owner.id,
        businessName: store.businessName,
        category: store.category,
        address: store.address,
        latitude: storeLocation.latitude,
        longitude: storeLocation.longitude,
        isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
        acceptsOrders: true,
        imageUrl: store.imageUrl,
      },
      update: {
        businessName: store.businessName,
        category: store.category,
        address: store.address,
        latitude: storeLocation.latitude,
        longitude: storeLocation.longitude,
        isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
        acceptsOrders: true,
        imageUrl: store.imageUrl,
      },
      select: { id: true },
    });

    for (const [sortOrder, sectionData] of store.sections.entries()) {
      const section = await prisma.menuSection.upsert({
        where: { merchantId_name: { merchantId: merchant.id, name: sectionData.name } },
        create: {
          merchantId: merchant.id,
          name: sectionData.name,
          sortOrder,
        },
        update: { sortOrder },
        select: { id: true },
      });
      for (const product of sectionData.products) {
        await prisma.catalogItem.upsert({
          where: { sectionId_sku: { sectionId: section.id, sku: product.sku } },
          create: {
            sectionId: section.id,
            name: product.name,
            description: resolveRealisticDescription(product.name, store.businessName),
            category: store.category,
            priceAmd: product.priceAmd,
            imageUrl: product.imageUrl,
            sku: product.sku,
            isInStock: true,
          },
          update: {
            name: product.name,
            description: resolveRealisticDescription(product.name, store.businessName),
            category: store.category,
            priceAmd: product.priceAmd,
            imageUrl: product.imageUrl,
            isInStock: true,
          },
        });
      }
    }
    // Attach curated 3D-category artwork + i18n names to seeded sections that
    // match the template library, then materialize any missing template
    // categories so every demo merchant exposes the full curated library.
    const template = CATALOG_TEMPLATES[store.category] ?? [];
    for (const entry of template) {
      const match = await prisma.menuSection.findFirst({
        where: { merchantId: merchant.id, name: entry.name },
        select: { id: true, iconUrl: true },
      });
      if (match && !match.iconUrl) {
        await prisma.menuSection.update({
          where: { id: match.id },
          data: {
            iconUrl: catalogIconUrl(entry.iconKey),
            i18n: entry.i18n as unknown as Prisma.InputJsonValue,
          },
        });
      }
    }
    await seedMerchantCatalogTemplate(merchant.id, store.category);
    await redis.del(`catalog:merchant:${merchant.id}:v1`);

    const courierUser = await upsertUser({
      email: store.courierEmail,
      firstName: "Vonix",
      lastName: store.courierLastName,
      roles: [Role.MOPED_COURIER],
    });
    const courierLocation = storeLocation;
    await prisma.driverProfile.upsert({
      where: { userId: courierUser.id },
      create: {
        userId: courierUser.id,
        isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
        isOnline: false,
        vehicleType: VehicleType.MOPED,
        serviceTier: store.courierTier,
        vehicleRegistration: store.vehicleRegistration,
        latitude: courierLocation.latitude,
        longitude: courierLocation.longitude,
      },
      update: {
        isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
        isOnline: false,
        vehicleType: VehicleType.MOPED,
        serviceTier: store.courierTier,
        vehicleRegistration: store.vehicleRegistration,
        latitude: courierLocation.latitude,
        longitude: courierLocation.longitude,
      },
    });
    console.info(`Seeded ${store.businessName}, its available catalog, and its tier-qualified moped courier.`);
  }

  const sharedCourier = await upsertUser({
    email: "courier.demo@vonix.local",
    firstName: "Vonix",
    lastName: "All-Service Courier",
    roles: [Role.MOPED_COURIER],
  });
  const sharedCourierLocation = randomYerevanCoordinate();
  await prisma.driverProfile.upsert({
    where: { userId: sharedCourier.id },
    create: {
      userId: sharedCourier.id,
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.MOPED,
      serviceTier: ServiceTier.MOPED_EXPRESS,
      vehicleRegistration: "VN-COURIER-DEMO",
      latitude: sharedCourierLocation.latitude,
      longitude: sharedCourierLocation.longitude,
    },
    update: {
      isVerified: true,
      verificationStatus: VerificationStatus.VERIFIED,
      isOnline: false,
      vehicleType: VehicleType.MOPED,
      serviceTier: ServiceTier.MOPED_EXPRESS,
      vehicleRegistration: "VN-COURIER-DEMO",
      latitude: sharedCourierLocation.latitude,
      longitude: sharedCourierLocation.longitude,
    },
  });

  console.info("Seeded customer.demo@vonix.local. Demo account passwords are supplied via VONIX_DEMO_PASSWORD.");
  console.info("Seeded verified START-tier ride driver driver.e2e@vonix.local.");
  console.info("Seeded verified CARGO-tier partner cargo.demo@vonix.am (offline until enabled).");
  console.info("Seeded shared moped courier courier.demo@vonix.local for direct, food, grocery, pharmacy, beauty, and shop dispatch.");
  console.info("Seeded pharmacy.demo@vonix.local, beauty.demo@vonix.local, and shop.demo@vonix.local retail demo accounts.");
  console.info(`Seeded customer ID ${customer.id}.`);
} finally {
  await prisma.$disconnect();
  await redis.quit();
}
