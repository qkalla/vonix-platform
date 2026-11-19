import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getZoneConditions } from "../geoConditions.js";

const batchSchema = z
  .object({
    points: z
      .array(
        z.tuple([
          z.number().finite().min(-90).max(90),
          z.number().finite().min(-180).max(180),
        ]),
      )
      .min(1)
      .max(60),
  })
  .strict();

/**
 * Batch route-condition lookup for traffic-colored polylines. Accepts up to
 * 60 [lat,lng] samples, dedupes by H3 pricing cell, and returns the cached
 * per-cell weather/traffic state so callers can color each segment.
 */
export async function geoConditionsRoutes(app: FastifyInstance) {
  app.post("/conditions/batch", async (request) => {
    const { points } = batchSchema.parse(request.body);
    const byCell = new Map<
      string,
      Awaited<ReturnType<typeof getZoneConditions>>
    >();
    const results = await Promise.all(
      points.map(async ([lat, lng]) => {
        const conditions = await getZoneConditions(lat, lng);
        byCell.set(conditions.h3Cell, conditions);
        return {
          lat,
          lng,
          h3Cell: conditions.h3Cell,
          weather: conditions.weather,
          traffic: conditions.traffic,
          speedRatio: conditions.speedRatio,
        };
      }),
    );
    return { points: results, cells: byCell.size };
  });
}
