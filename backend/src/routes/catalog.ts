import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CatalogCategory } from "@prisma/client";
import {
  CATALOG_TEMPLATES,
  catalogIconUrl,
  isCatalogIconKey,
} from "../catalogTemplates.js";

const ICONS_DIR = fileURLToPath(new URL("../../assets/category-icons/", import.meta.url));

const templatesQuerySchema = z.object({
  category: z.nativeEnum(CatalogCategory),
});

/**
 * GET /v1/catalog/templates?category=FOOD|GROCERY|SHOP|PHARMACY|BEAUTY|FLOWERS
 * Public curated category library merchants can apply with one tap.
 * GET /v1/category-icons/:key.png serves the bundled category artwork.
 */
export async function catalogRoutes(app: FastifyInstance) {
  app.get("/catalog/templates", async (request, reply) => {
    const parsed = templatesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: "BAD_REQUEST", message: "Invalid catalog category." },
      });
    }
    const sections = CATALOG_TEMPLATES[parsed.data.category] ?? [];
    return {
      category: parsed.data.category,
      sections: sections.map((section) => ({
        key: section.key,
        name: section.name,
        iconKey: section.iconKey,
        iconUrl: catalogIconUrl(section.iconKey),
        i18n: section.i18n,
      })),
    };
  });

  app.get("/category-icons/:key.png", async (request, reply) => {
    const { key } = request.params as { key: string };
    const iconKey = key.replace(/\.png$/, "");
    if (!isCatalogIconKey(iconKey)) {
      return reply.code(404).send({
        error: { code: "NOT_FOUND", message: "Icon not found." },
      });
    }
    const filePath = join(ICONS_DIR, `${iconKey}.png`);
    if (!existsSync(filePath)) {
      return reply.code(404).send({
        error: { code: "NOT_FOUND", message: "Icon not found." },
      });
    }
    return reply
      .header("content-type", "image/png")
      .header("cache-control", "public, max-age=86400")
      .send(createReadStream(filePath));
  });
}
