import type { FastifyInstance } from "fastify";
import { registerAuthRoutes } from "../auth.js";

export async function authRoutes(app: FastifyInstance): Promise<void> {
  await app.register(registerAuthRoutes);
}
