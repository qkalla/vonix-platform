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
const studioAssetRoot = join(portalRoot, "..", "assets");
const STUDIO_ARTWORK: Record<string, string> = {
  "food-meals": "partner-artwork/restaurant-meals.png",
  burger: "categories/food/burgers.png",
  pizza: "categories/food/pizza.png",
  shawarma: "categories/food/shawarma.png",
  grocery: "categories/food/grocery.png",
  fruits: "categories/market/fruits_veg.png",
  dairy: "categories/market/dairy_eggs.png",
  pharmacy: "categories/market/pharmacy.png",
  beauty: "3d/categories/beauty.png",
  moped: "3d/delivery_moped.png",
  cargo: "3d/cargo_xl_van.png",
};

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

const SECURITY_HEADERS: Record<string, string> = {
  // No 'unsafe-inline' and no nonces for scripts: every executable script must
  // be a same-origin external file (app.js / support-widget.js) served with a
  // versioned URL. `script-src-attr 'none'` also blocks inline event handlers
  // (onclick=…), so any inline <script> the edge/renderer injects is refused
  // and stripped server-side before it can even reach the client.
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://unpkg.com; " +
    "script-src-attr 'none'; script-src-elem 'self' https://challenges.cloudflare.com https://unpkg.com; " +
    "style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: blob: https:; " +
    "connect-src 'self' https://challenges.cloudflare.com https://events.maplibre.org; " +
    "font-src 'self'; worker-src 'self' blob:; object-src 'none'; child-src https://challenges.cloudflare.com; " +
    "frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Robots-Tag": "noindex, nofollow",
};

/**
 * The portal HTML must never contain an executable inline <script>. Cloudflare
 * bot-management or an analytics injector can append one at the edge, which
 * then trips the CSP (`Refused to execute a script … line 57`). We strip any
 * inline <script> block (no src) and any inline event attribute (onclick=…) from
 * the served document. External, allow-listed scripts are preserved.
 */
function stripInlineScripts(html: string): string {
  return html
    .replace(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b(?![^>]*\bsrc=)[^>]*\/>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

/** Ensure the app bundle is deferred so parsing never blocks on it. */
function deferScript(src: string, html: string): string {
  const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return html.replace(
    new RegExp(`<script\\b([^>]*src=["']${escaped}"[^>]*)>`, "i"),
    (_match, attrs: string) =>
      /\bdefer\b/i.test(attrs)
        ? `<script${attrs}>`
        : `<script${attrs} defer>`,
  );
}

export async function adminPortalRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onSend", async (_request, reply, payload) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(name, value);
    }
    return payload;
  });

  app.get("/", async (_request, reply) => {
    let html = await readFile(join(portalRoot, "index.html"), "utf8");
    // Cache-bust the OPS bundle: append the deploy SHA (or a fixed build tag)
    // so a reload can never pair fresh HTML with a stale cached app.js.
    // Handles both the bare and already-versioned src forms idempotently.
    const version =
      process.env.RENDER_GIT_COMMIT?.slice(0, 12) ??
      process.env.GIT_COMMIT?.slice(0, 12) ??
      "20261212b";
    html = html.replace(
      /src="\/admin\/app\.js(?:\?v=[^"]*)?"/g,
      `src="/admin/app.js?v=${version}"`,
    );
    // Defense in depth against edge-injected inline scripts (the CSP line-57
    // violation) and ensure the bundle is deferred.
    html = stripInlineScripts(html);
    html = deferScript("/admin/app.js?v=" + version, html);
    html = deferScript("/admin/support-widget.js", html);
    return reply
      .type("text/html; charset=utf-8")
      .header("Cache-Control", "no-store, must-revalidate")
      .header("ETag", `"${version}"`)
      .send(html);
  });

  const ALLOWED_FONTS = new Set([
    "Inter-Regular.ttf",
    "Inter-Medium.ttf",
    "Inter-SemiBold.ttf",
    "Inter-Bold.ttf",
    "Inter-ExtraBold.ttf",
  ]);

  app.get("/fonts/:name", async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!ALLOWED_FONTS.has(name)) {
      return reply.code(404).send({ error: "Not found" });
    }
    try {
      const body = await readFile(join(portalRoot, "fonts", name));
      return reply.type("font/ttf").send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });

  app.get("/studio-assets/:name", async (request, reply) => {
    const { name } = request.params as { name: string };
    const assetPath = STUDIO_ARTWORK[name];
    if (!assetPath) return reply.code(404).send({ error: "Not found" });
    try {
      const body = await readFile(join(studioAssetRoot, assetPath));
      return reply
        .type("image/png")
        .header("Cache-Control", "public, max-age=86400")
        .send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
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
      return reply
        .type(CONTENT_TYPES[ext] ?? "text/plain")
        .header("Cache-Control", "no-store, must-revalidate")
        .send(body);
    } catch {
      return reply.code(404).send({ error: "Not found" });
    }
  });
}
