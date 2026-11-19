import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";

const webRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "admin-web",
);

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

const ALLOWED_FILES = new Set([
  "partner.html",
  "partner.js",
  "support-widget.js",
  "styles.css",
]);

export async function partnerWebRoutes(app: FastifyInstance): Promise<void> {
  app.get("/", async (_request, reply) => {
    const html = await readFile(join(webRoot, "partner.html"), "utf8");
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/:file", async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!ALLOWED_FILES.has(file) || file.includes("..") || file.includes("/")) {
      return reply.code(404).send({ error: "Not found" });
    }
    try {
      const body = await readFile(join(webRoot, file), "utf8");
      const ext = file.slice(file.lastIndexOf("."));
      return reply.type(CONTENT_TYPES[ext] ?? "text/plain").send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });
}
