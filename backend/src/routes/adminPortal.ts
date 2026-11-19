import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";

const portalRoot = join(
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
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const ALLOWED_FILES = new Set([
  "index.html",
  "app.js",
  "support-widget.js",
  "styles.css",
]);

export async function adminPortalRoutes(app: FastifyInstance): Promise<void> {
  app.get("/", async (_request, reply) => {
    const html = await readFile(join(portalRoot, "index.html"), "utf8");
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/:file", async (request, reply) => {
    const { file } = request.params as { file: string };
    const name = file.endsWith(".js") || file.endsWith(".css") ? file : `${file}`;
    if (!ALLOWED_FILES.has(name) || name.includes("..") || name.includes("/")) {
      return reply.code(404).send({ error: "Not found" });
    }
    try {
      const body = await readFile(join(portalRoot, name), "utf8");
      const ext = name.slice(name.lastIndexOf("."));
      return reply.type(CONTENT_TYPES[ext] ?? "text/plain").send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });
}
