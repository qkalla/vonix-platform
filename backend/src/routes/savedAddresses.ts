import { Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";

const latSchema = z.number().finite().min(-90).max(90);
const lngSchema = z.number().finite().min(-180).max(180);

const createSchema = z
  .object({
    label: z.string().trim().min(1).max(32),
    description: z.string().trim().max(300).default(""),
    lat: latSchema,
    lng: lngSchema,
  })
  .strict();

const updateSchema = z
  .object({
    label: z.string().trim().min(1).max(32).optional(),
    description: z.string().trim().max(300).optional(),
    lat: latSchema.optional(),
    lng: lngSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.label !== undefined ||
      value.description !== undefined ||
      value.lat !== undefined ||
      value.lng !== undefined,
    { message: "At least one field is required." },
  );

const idParams = z.object({ id: z.string().cuid() }).strict();

async function clientProfileIdFor(userId: string): Promise<string> {
  const profile = await prisma.clientProfile.upsert({
    where: { userId },
    update: {},
    create: { userId },
    select: { id: true },
  });
  return profile.id;
}

function serializeAddress(address: {
  id: string;
  label: string;
  description: string;
  latitude: unknown;
  longitude: unknown;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: address.id,
    label: address.label,
    description: address.description,
    lat: Number(address.latitude),
    lng: Number(address.longitude),
    createdAt: address.createdAt.toISOString(),
    updatedAt: address.updatedAt.toISOString(),
  };
}

export async function savedAddressesRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);
  app.addHook("preHandler", async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(
        403,
        "CLIENT_ACCESS_REQUIRED",
        "A customer account is required to manage saved addresses.",
      );
    }
    if (request.user.isGuest) {
      throw new ApiError(
        403,
        "GUEST_NOT_ALLOWED",
        "Create an account or sign in to manage saved addresses.",
      );
    }
  });

  app.get("/", async (request) => {
    const clientProfileId = await clientProfileIdFor(request.user.sub);
    const addresses = await prisma.savedAddress.findMany({
      where: { clientProfileId },
      orderBy: { createdAt: "desc" },
    });
    return { addresses: addresses.map(serializeAddress) };
  });

  app.post("/", async (request, reply) => {
    const body = createSchema.parse(request.body);
    const clientProfileId = await clientProfileIdFor(request.user.sub);
    const count = await prisma.savedAddress.count({ where: { clientProfileId } });
    if (count >= 20) {
      throw new ApiError(
        409,
        "SAVED_ADDRESS_LIMIT",
        "You can save up to 20 addresses.",
      );
    }
    try {
      const created = await prisma.savedAddress.create({
        data: {
          clientProfileId,
          label: body.label,
          description: body.description,
          latitude: body.lat,
          longitude: body.lng,
        },
      });
      return reply.code(201).send({ address: serializeAddress(created) });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        (error as { code?: string }).code === "P2002"
      ) {
        throw new ApiError(
          409,
          "SAVED_ADDRESS_EXISTS",
          "An address with this name is already saved.",
        );
      }
      throw error;
    }
  });

  app.patch("/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const body = updateSchema.parse(request.body);
    const clientProfileId = await clientProfileIdFor(request.user.sub);
    const current = await prisma.savedAddress.findFirst({
      where: { id, clientProfileId },
    });
    if (!current) {
      throw new ApiError(404, "NOT_FOUND", "Saved address not found.");
    }
    const updated = await prisma.savedAddress.update({
      where: { id },
      data: {
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.lat !== undefined ? { latitude: body.lat } : {}),
        ...(body.lng !== undefined ? { longitude: body.lng } : {}),
      },
    });
    return { address: serializeAddress(updated) };
  });

  app.delete("/:id", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const clientProfileId = await clientProfileIdFor(request.user.sub);
    const current = await prisma.savedAddress.findFirst({
      where: { id, clientProfileId },
    });
    if (!current) {
      throw new ApiError(404, "NOT_FOUND", "Saved address not found.");
    }
    await prisma.savedAddress.delete({ where: { id } });
    return reply.code(204).send();
  });
}
