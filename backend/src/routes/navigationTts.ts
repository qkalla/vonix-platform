import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { redis } from "../redis.js";

const TTS_LANGUAGES = new Set(["en", "ru", "hy", "fr"]);
const TTS_GENDERS = new Set(["female", "male"]);
const MAX_TEXT_LENGTH = 220;
const UPSTREAM_TIMEOUT_MS = 6_000;
const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

const querySchema = z.object({
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  lang: z.string().trim().toLowerCase().default("en"),
  gender: z.string().trim().toLowerCase().default("female"),
});

/**
 * GET /v1/navigation/tts?text=...&lang=en|ru|hy|fr&gender=female|male
 *
 * Streams real synthesized speech (MP3) for turn-by-turn guidance on devices
 * where the ExpoSpeech native module is not linked. Audio is cached in Redis
 * for 7 days per text+lang hash so repeated maneuvers never re-hit upstream.
 */
export async function navigationTtsRoutes(app: FastifyInstance) {
  app.get("/tts", async (request, reply) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: "BAD_REQUEST", message: "Invalid TTS parameters." },
      });
    }
    const { text, gender } = parsed.data;
    const lang = TTS_LANGUAGES.has(parsed.data.lang) ? parsed.data.lang : "en";
    const voiceGender = TTS_GENDERS.has(gender) ? gender : "female";

    const cacheKey = `tts:${createHash("sha1")
      .update(`${lang}|${voiceGender}|${text}`)
      .digest("hex")}`;
    try {
      const cached = await redis.getBuffer(cacheKey);
      if (cached && cached.length > 0) {
        return reply
          .header("content-type", "audio/mpeg")
          .header("cache-control", "public, max-age=86400")
          .send(cached);
      }
    } catch {
      // Redis optional — continue without cache.
    }

    const fetchSpeech = async (ttsLang: string): Promise<ArrayBuffer | null> => {
      const url = new URL("https://translate.google.com/translate_tts");
      url.searchParams.set("ie", "UTF-8");
      url.searchParams.set("client", "gtx");
      url.searchParams.set("tl", ttsLang);
      url.searchParams.set("q", text);
      try {
        const response = await fetch(url, {
          headers: {
            "user-agent":
              "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
            accept: "audio/mpeg,*/*",
          },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return await response.arrayBuffer();
      } catch {
        return null;
      }
    };

    // Upstream has no Armenian voice — retry unsupported languages with the
    // English voice so guidance is never silent (hy strings are English).
    let audio = await fetchSpeech(lang);
    if ((!audio || audio.byteLength === 0) && lang !== "en") {
      audio = await fetchSpeech("en");
    }
    if (!audio || audio.byteLength === 0) {
      request.log.warn({ lang }, "Navigation TTS upstream unavailable.");
      return reply.code(502).send({
        error: { code: "TTS_UNAVAILABLE", message: "Speech is unavailable." },
      });
    }
    if (audio.byteLength === 0) {
      return reply.code(502).send({
        error: { code: "TTS_UNAVAILABLE", message: "Speech is unavailable." },
      });
    }

    const buffer = Buffer.from(audio);
    try {
      await redis.set(cacheKey, buffer, "EX", CACHE_TTL_SECONDS);
    } catch {
      // cache write failure is non-fatal
    }
    return reply
      .header("content-type", "audio/mpeg")
      .header("cache-control", "public, max-age=86400")
      .send(buffer);
  });
}
