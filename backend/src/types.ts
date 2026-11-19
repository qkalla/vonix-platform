import type { Role } from "@prisma/client";

export type AccessClaims = {
  sub: string;
  sid: string;
  roles: Role[];
  fleetPartnerId?: string;
  demoMode?: boolean;
};

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AccessClaims;
    user: AccessClaims;
  }
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (request: import("fastify").FastifyRequest) => Promise<void>;
  }
}
