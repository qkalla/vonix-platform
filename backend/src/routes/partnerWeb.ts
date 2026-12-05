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

const ALLOWED_FONTS = new Set([
  "Inter-Regular.ttf",
  "Inter-Medium.ttf",
  "Inter-SemiBold.ttf",
  "Inter-Bold.ttf",
  "Inter-ExtraBold.ttf",
]);

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://unpkg.com; " +
    "style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: blob: https:; " +
    "connect-src 'self' https://challenges.cloudflare.com https://events.maplibre.org; " +
    "font-src 'self'; worker-src 'self' blob:; child-src https://challenges.cloudflare.com; " +
    "frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export async function partnerWebRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onSend", async (_request, reply, payload) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(name, value);
    }
    return payload;
  });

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

  app.get("/fonts/:name", async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!ALLOWED_FONTS.has(name)) {
      return reply.code(404).send({ error: "Not found" });
    }
    try {
      const body = await readFile(join(webRoot, "fonts", name));
      return reply.type("font/ttf").send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });
}
