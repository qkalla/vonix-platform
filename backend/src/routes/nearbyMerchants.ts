import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";

const nearbyQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  radiusMeters: z.coerce.number().int().min(250).max(20_000).default(5_000),
});

type NearbyMerchantRow = {
  id: string;
  businessName: string;
  category: string;
  address: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  completedOrders: number;
};

type NearbyMerchantLookup = (
  lat: number,
  lng: number,
  radiusMeters: number,
) => Promise<NearbyMerchantRow[]>;

const lookupNearbyMerchants: NearbyMerchantLookup = (lat, lng, radiusMeters) =>
  prisma.$queryRaw<NearbyMerchantRow[]>`
      SELECT
        merchant."id",
        merchant."businessName",
        merchant."category",
        merchant."address",
        merchant."latitude"::double precision AS "latitude",
        merchant."longitude"::double precision AS "longitude",
        ST_Distance(
          merchant."location"::geography,
          ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
        ) AS "distanceMeters",
        COUNT(order_record."id")::integer AS "completedOrders"
      FROM "MerchantProfile" AS merchant
      LEFT JOIN "Order" AS order_record
        ON order_record."merchantId" = merchant."id"
        AND order_record."status" IN ('COMPLETED', 'DELIVERED')
      WHERE merchant."isVerified" = true
        AND merchant."location" IS NOT NULL
        AND ST_DWithin(
          merchant."location"::geography,
          ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography,
          ${radiusMeters}
        )
      GROUP BY merchant."id"
      ORDER BY merchant."isSponsored" DESC,
        merchant."featuredRank" ASC NULLS LAST,
        "completedOrders" DESC, "distanceMeters" ASC
      LIMIT 12
    `;

export function createNearbyMerchantRoutes(
  lookup: NearbyMerchantLookup = lookupNearbyMerchants,
): FastifyPluginAsync {
  return async (app) => {
    app.get("/nearby", async (request) => {
      const { lat, lng, radiusMeters } = nearbyQuerySchema.parse(request.query);
      const merchants = await lookup(lat, lng, radiusMeters);
      return {
        merchants: merchants.map((merchant) => ({
          id: merchant.id,
          name: merchant.businessName,
          category: merchant.category,
          address: merchant.address,
          location: {
            lat: merchant.latitude,
            lng: merchant.longitude,
          },
          distanceMeters: Number(merchant.distanceMeters),
          completedOrders: merchant.completedOrders,
        })),
      };
    });
  };
}

export const nearbyMerchantRoutes = createNearbyMerchantRoutes();
