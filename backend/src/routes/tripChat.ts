import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { OrderStatus } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError, unauthorized } from "../errors.js";
import { sanitizeChatText } from "../uploadGuard.js";

const LOCKED_STATUSES = new Set<OrderStatus>([
  OrderStatus.COMPLETED,
  OrderStatus.CANCELLED,
  OrderStatus.DELIVERED,
]);

const paramsSchema = z.object({ orderId: z.string().trim().min(1).max(64) }).strict();
const sendSchema = z
  .object({ body: z.string().trim().min(1).max(2_000) })
  .strict();

function participantOrderInclude() {
  return {
    customer: { select: { id: true, name: true, phone: true } },
    driver: {
      select: {
        userId: true,
        user: { select: { id: true, name: true, phone: true } },
      },
    },
  } as const;
}

type Participant = {
  role: "CUSTOMER" | "DRIVER";
  order: {
    id: string;
    status: OrderStatus;
    type: string;
    customerId: string;
    customer: { id: string; name: string | null; phone: string | null };
    driver: {
      userId: string;
      user: { id: string; name: string | null; phone: string | null };
    } | null;
  };
};

async function requireParticipant(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<Participant> {
  await app.authenticate(request);
  const user = request.user;
  if (!user?.sub || user.isGuest) throw unauthorized();
  const params = paramsSchema.parse(request.params);
  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    include: participantOrderInclude(),
  });
  if (!order) throw new ApiError(404, "NOT_FOUND", "Trip not found.");
  const isCustomer =
    order.customerId === user.sub || order.recipientUserId === user.sub;
  const isDriver = order.driver?.userId === user.sub;
  if (!isCustomer && !isDriver) {
    throw new ApiError(403, "FORBIDDEN", "You are not part of this trip.");
  }
  return {
    role: isCustomer ? "CUSTOMER" : "DRIVER",
    order: order as Participant["order"],
  };
}

function chatPayload(participant: Participant, unreadCount?: number) {
  const { order } = participant;
  const isActive = !LOCKED_STATUSES.has(order.status);
  const peer =
    participant.role === "CUSTOMER"
      ? order.driver?.user
        ? {
            id: order.driver.user.id,
            name: order.driver.user.name,
            // Only expose the counterparty phone while the trip is active.
            phone: isActive ? order.driver.user.phone : null,
          }
        : null
      : {
          id: order.customer.id,
          name: order.customer.name,
          phone: isActive ? order.customer.phone : null,
        };
  return {
    orderId: order.id,
    status: order.status,
    locked: LOCKED_STATUSES.has(order.status),
    peer,
    ...(unreadCount !== undefined ? { unreadCount } : {}),
  };
}

export async function tripChatRoutes(app: FastifyInstance) {
  // Full thread + peer info for the chat screen; marks incoming read.
  app.get("/orders/:orderId/chat", async (request) => {
    const participant = await requireParticipant(app, request);
    const messages = await prisma.tripChatMessage.findMany({
      where: { orderId: participant.order.id },
      orderBy: { createdAt: "asc" },
      take: 300,
      select: {
        id: true,
        senderId: true,
        senderRole: true,
        body: true,
        readAt: true,
        createdAt: true,
      },
    });
    const userId = request.user.sub;
    await prisma.tripChatMessage.updateMany({
      where: {
        orderId: participant.order.id,
        senderId: { not: userId },
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    return {
      ...chatPayload(participant),
      messages: messages.map((m) => ({
        ...m,
        mine: m.senderId === userId,
      })),
    };
  });

  // Lightweight unread badge for the Discussion button.
  app.get("/orders/:orderId/chat/unread", async (request) => {
    const participant = await requireParticipant(app, request);
    const unreadCount = await prisma.tripChatMessage.count({
      where: {
        orderId: participant.order.id,
        senderId: { not: request.user.sub },
        readAt: null,
      },
    });
    return { unreadCount };
  });

  // Send a message; rejected once the trip reaches a terminal state.
  app.post("/orders/:orderId/chat", async (request) => {
    const participant = await requireParticipant(app, request);
    if (LOCKED_STATUSES.has(participant.order.status)) {
      throw new ApiError(
        409,
        "TRIP_CLOSED",
        "Trip finished — discussion closed.",
      );
    }
    const { body } = sendSchema.parse(request.body);
    const message = await prisma.tripChatMessage.create({
      data: {
        orderId: participant.order.id,
        senderId: request.user.sub,
        senderRole: participant.role,
        body: sanitizeChatText(body),
      },
      select: {
        id: true,
        senderId: true,
        senderRole: true,
        body: true,
        readAt: true,
        createdAt: true,
      },
    });
    return {
      ...chatPayload(participant),
      message: { ...message, mine: true },
    };
  });
}
