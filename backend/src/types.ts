import type { Role } from "@prisma/client";

export type AccessClaims = {
  sub: string;
  sid: string;
  roles: Role[];
  fleetPartnerId?: string;
  demoMode?: boolean;
  isGuest?: boolean;
};

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AccessClaims;
    user: AccessClaims;
  }
}

declare module "fastify" {
  interface FastifyRequest {
    authenticatedByHook?: boolean;
  }
  interface FastifyInstance {
    authenticate: (request: import("fastify").FastifyRequest) => Promise<void>;
    requireRegisteredUser: (request: import("fastify").FastifyRequest) => Promise<void>;
    routeTable: { method: string; url: string }[];
  }
}
