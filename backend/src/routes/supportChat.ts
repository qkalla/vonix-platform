import { Prisma, Role, SupportTicketStatus } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { redis } from "../redis.js";
import { formatSectorOrderNumber } from "../entityIds.js";
import { ApiError } from "../errors.js";
import { publishSupportEvent } from "../redis.js";
import { recordSecurityStrike } from "../requestSecurity.js";
import { inspectUpload, MAX_UPLOAD_BYTES, sanitizeChatText } from "../uploadGuard.js";

const STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.SUPERVISOR,
  Role.SUPPORT_AGENT,
] as const;

const attachmentSchema = z
  .object({
    fileId: z.string().trim().min(8).max(64),
    name: z.string().trim().min(1).max(200),
    mime: z.string().trim().min(3).max(80),
    size: z.number().int().min(1).max(8 * 1024 * 1024),
  })
  .strict();

const chatMessageSchema = z
  .object({
    message: z.string().trim().min(1).max(2_000),
    orderId: z.string().trim().max(64).optional(),
    ticketId: z.string().trim().max(64).optional(),
    attachments: z.array(attachmentSchema).max(4).optional(),
  })
  .strict();

const replySchema = z
  .object({
    body: z.string().trim().min(1).max(4_000),
    attachments: z.array(attachmentSchema).max(4).optional(),
  })
  .strict();
const ticketIdParams = z.object({ ticketId: z.string().trim().min(1).max(64) }).strict();

const UPLOAD_DIR = path.resolve(process.cwd(), "uploads", "support");
const QUARANTINE_DIR = path.join(UPLOAD_DIR, "quarantine");
const ALLOWED_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const FILE_ID_RE = /^[a-f0-9-]{36}$/;
const SUPPORT_SESSION_TTL_MS = 25 * 60 * 1000;

export async function generateSupportReferenceId(): Promise<string> {
  const count = await prisma.supportTicket.count();
  return formatSectorOrderNumber("support", count + 1);
}

/** Mark OPEN/IN_PROGRESS tickets EXPIRED when the customer has been silent
 *  for 25 minutes after the last agent/bot message. Returns count expired. */
export async function expireStaleSupportTickets(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - SUPPORT_SESSION_TTL_MS);
  const stale = await prisma.supportTicket.findMany({
    where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
    select: {
      id: true,
      chatMessages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { author: true, createdAt: true },
      },
    },
    take: 500,
  });
  const toExpire = stale.filter((t) => {
    const last = t.chatMessages[0];
    if (!last) return false;
    return last.author !== "CUSTOMER" && last.createdAt < cutoff;
  });
  if (!toExpire.length) return 0;
  const result = await prisma.supportTicket.updateMany({
    where: { id: { in: toExpire.map((t) => t.id) }, status: { in: ["OPEN", "IN_PROGRESS"] } },
    data: { status: "EXPIRED", updatedAt: now },
  });
  for (const t of toExpire) {
    void publishSupportEvent({
      type: "support.ticket",
      ticketId: t.id,
      status: "EXPIRED",
      at: now.toISOString(),
    });
  }
  return result.count;
}

async function quarantineUpload(
  buffer: Buffer,
  ext: string,
  reason: string,
  ip: string,
): Promise<void> {
  try {
    await mkdir(QUARANTINE_DIR, { recursive: true });
    await writeFile(path.join(QUARANTINE_DIR, `${randomUUID()}.${ext}`), buffer);
    console.warn(
      JSON.stringify({
        event: "support_upload_quarantined",
        reason,
        ip,
        size: buffer.length,
        at: new Date().toISOString(),
      }),
    );
  } catch { /* quarantine is best-effort; rejection still enforced */ }
  void recordSecurityStrike(ip);
}

type Intent =
  | "greeting"
  | "thanks"
  | "ride_issue"
  | "payment"
  | "rating"
  | "agent"
  | "other";

function classifyIntent(text: string): Intent {
  const t = text.toLowerCase();
  if (/(agent|human|person|operator|support team|representative|live chat)/.test(t)) return "agent";
  if (/(complaint|complain|refund|charged|billing|payment|paid|card|tip.*wrong)/.test(t)) return "payment";
  if (/(late|delay|waiting|driver.*(no show|not arrive|cancel)|cancelled|canceled|where.*driver|track)/.test(t)) return "ride_issue";
  if (/(rating|review|stars|feedback|thumbs|kudos|thank|thanks|great|awesome|excellent)/.test(t)) return t.includes("thank") || /\b(thanks|great|awesome|excellent)\b/.test(t) ? "thanks" : "rating";
  if (/^(hi|hello|hey|bonjour|barev|օperti|добр)/.test(t.trim())) return "greeting";
  return "other";
}

const BOT_REPLIES: Record<Intent, string> = {
  greeting:
    "Hello! I'm the Vonix assistant. I can help with ride status, payments, ratings, or connect you to a human agent. What do you need?",
  thanks:
    "You're welcome! Glad we could help. Anything else I can do for you today?",
  ride_issue:
    "Sorry about the trouble with your ride. I can look into it — could you share your order ID or a short description of what happened (driver late, cancelled, wrong pickup)? For urgent issues I can connect you to a live agent right away.",
  payment:
    "For payment questions I can check the ledger on your order. Please share the order ID and what looks wrong (double charge, missing refund, tip issue) and I'll escalate it to our finance team if needed.",
  rating:
    "Thanks for the feedback! Driver and courier ratings directly shape our service quality. If something went wrong, tell me what happened and I'll make sure the right team reviews it.",
  agent:
    "Of course — I'm connecting you with a live support agent now. Your conversation and order context will be attached so you won't need to repeat yourself.",
  other:
    "I can help with ride tracking, order issues, payments, refunds, and feedback. If this needs a human, just say 'agent' and I'll hand you over with full context.",
};

const ESCALATING: ReadonlySet<Intent> = new Set(["agent", "payment", "ride_issue"]);

function isStaff(roles: Role[]): boolean {
  return roles.some((r) => (STAFF_ROLES as readonly Role[]).includes(r));
}

function isAdmin(roles: Role[]): boolean {
  return roles.includes(Role.ADMIN) || roles.includes(Role.SUPER_ADMIN);
}

/** StaffProfile-backed identity shown to customers as "Agent Name (ID: code)". */
async function staffIdentity(userId: string): Promise<{
  id: string;
  code: string | null;
  name: string;
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      firstName: true,
      lastName: true,
      staffProfile: { select: { employeeCode: true } },
    },
  });
  const name =
    `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim() || "Support agent";
  return { id: userId, code: user?.staffProfile?.employeeCode ?? null, name };
}

async function appendMessage(input: {
  ticketId: string | null;
  userId: string;
  author: "CUSTOMER" | "AGENT" | "BOT";
  body: string;
  metadata?: Prisma.InputJsonValue | undefined;
  attachments?: z.infer<typeof attachmentSchema>[] | undefined;
}) {
  const message = await prisma.supportChatMessage.create({
    data: {
      ticketId: input.ticketId,
      userId: input.userId,
      author: input.author,
      body: input.body,
      ...(input.metadata ? { metadata: input.metadata } : {}),
      ...(input.attachments?.length
        ? { attachments: input.attachments as unknown as Prisma.InputJsonValue }
        : {}),
    },
  });
  void publishSupportEvent({
    type: "support.message",
    ticketId: input.ticketId,
    messageId: message.id,
    author: input.author,
    at: message.createdAt.toISOString(),
  });
  return message;
}

export async function supportChatRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    if (queryToken && !request.headers.authorization) {
      request.headers.authorization = `Bearer ${queryToken}`;
    }
    await app.authenticate(request);
  });

  app.post("/chat/attachments", async (request) => {
    const file = await request.file();
    if (!file) {
      throw new ApiError(400, "NO_FILE", "Attach a file to upload.");
    }
    const mime = (file.mimetype || "").toLowerCase();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of file.file) {
      size += (chunk as Buffer).length;
      if (size > MAX_UPLOAD_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", "Files must be 8 MB or smaller.");
      }
      chunks.push(chunk as Buffer);
    }
    if (size === 0) {
      throw new ApiError(400, "EMPTY_FILE", "The uploaded file is empty.");
    }
    const raw = Buffer.concat(chunks);
    let inspected;
    try {
      inspected = await inspectUpload(raw, mime);
    } catch (err) {
      const ext = ALLOWED_MIMES[mime] ?? "bin";
      await quarantineUpload(raw, ext, err instanceof ApiError ? err.code : "UNKNOWN", request.ip);
      throw err;
    }
    const fileId = randomUUID();
    const safeName = path.basename(file.filename || "file").replace(/[^\w.\- ()]/g, "_").slice(0, 120);
    await mkdir(UPLOAD_DIR, { recursive: true });
    await writeFile(path.join(UPLOAD_DIR, `${fileId}.${ALLOWED_MIMES[inspected.mime]}`), inspected.buffer);
    return {
      fileId,
      name: safeName || `attachment.${ALLOWED_MIMES[inspected.mime]}`,
      mime: inspected.mime,
      size: inspected.size,
      url: `/v1/support/files/${fileId}`,
    };
  });

  app.get("/files/:fileId", async (request, reply) => {
    const { fileId } = z.object({ fileId: z.string().regex(FILE_ID_RE) }).strict().parse(request.params);
    for (const [mime, ext] of Object.entries(ALLOWED_MIMES)) {
      try {
        const data = await readFile(path.join(UPLOAD_DIR, `${fileId}.${ext}`));
        return reply
          .type(mime)
          .header("Cache-Control", "private, max-age=3600")
          .header("X-Content-Type-Options", "nosniff")
          .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
          .send(data);
      } catch { /* try next extension */ }
    }
    throw new ApiError(404, "FILE_NOT_FOUND", "Attachment not found.");
  });

  app.post("/chat", async (request) => {
    const parsed = chatMessageSchema.parse(request.body ?? {});
    const message = sanitizeChatText(parsed.message);
    if (!message) {
      throw new ApiError(400, "EMPTY_MESSAGE", "Message contains no usable text.");
    }
    const input = { ...parsed, message };
    const userId = request.user.sub;
    const staff = isStaff(request.user.roles);
    const author = staff ? "AGENT" : "CUSTOMER";

    let ticketId: string | null = input.ticketId ?? null;
    if (ticketId) {
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, status: true, customerId: true },
      });
      if (!ticket || (!staff && ticket.customerId !== userId)) {
        throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
      }
      if (ticket.status === "CLOSED" || ticket.status === "RESOLVED" || ticket.status === "EXPIRED") {
        ticketId = null;
      }
    }

    let orderContext: Record<string, unknown> | null = null;
    if (input.orderId) {
      const order = await prisma.order.findUnique({
        where: { id: input.orderId },
        select: {
          id: true, status: true, type: true, serviceTier: true,
          pickupLabel: true, dropoffLabel: true, fareAmd: true,
          createdAt: true, completedAt: true,
          customerId: true,
          driver: { select: { user: { select: { firstName: true, lastName: true } } } },
        },
      });
      if (order && (staff || order.customerId === userId)) {
        orderContext = {
          orderId: order.id,
          status: order.status,
          type: order.type,
          serviceTier: order.serviceTier,
          pickupLabel: order.pickupLabel,
          dropoffLabel: order.dropoffLabel,
          fareAmd: order.fareAmd,
          createdAt: order.createdAt,
          completedAt: order.completedAt,
          driverName: order.driver?.user
            ? `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim()
            : null,
        };
        if (!ticketId) ticketId = null;
      }
    }

    const intent = classifyIntent(input.message);
    const shouldEscalate = ESCALATING.has(intent);

    // Only escalate-worthy or order-linked conversations become tickets;
    // trivial bot exchanges stay ephemeral (ticketId: null).
    if (!ticketId && (shouldEscalate || input.orderId)) {
      const ticket = await prisma.supportTicket.create({
        data: {
          referenceId: await generateSupportReferenceId(),
          customerId: userId,
          orderId: input.orderId ?? null,
          subject: `[${intent.toUpperCase()}] ${input.message.slice(0, 80)}`,
          message: input.message.slice(0, 2_000),
          status: "OPEN",
        },
      });
      ticketId = ticket.id;
      void publishSupportEvent({
        type: "support.ticket",
        ticketId,
        status: "OPEN",
        customerId: userId,
        at: new Date().toISOString(),
      });
    } else if (ticketId) {
      await prisma.supportTicket.update({
        where: { id: ticketId },
        data: { status: "IN_PROGRESS", updatedAt: new Date() },
      });
    }

    const userMessage = await appendMessage({
      ticketId, userId, author,
      body: input.message,
      metadata: orderContext
        ? ({ order: orderContext } as Prisma.InputJsonValue)
        : undefined,
      attachments: input.attachments,
    });

    let reply = BOT_REPLIES[intent];
    if (orderContext) {
      const o = orderContext as { status?: string; orderId?: string };
      reply += `\n\nContext: order ${o.orderId} is currently ${String(o.status).replaceAll("_", " ").toLowerCase()}.`;
    }
    if (shouldEscalate) {
      reply += "\n\nI've flagged this for our live support team — a human agent will pick it up shortly with your full context attached.";
    }
    const botMessage = await appendMessage({
      ticketId, userId: "system", author: "BOT", body: reply,
      metadata: { intent, escalated: shouldEscalate, aiAssisted: true },
    });

    return {
      ticketId,
      reply,
      intent,
      escalated: shouldEscalate,
      aiAssisted: true,
      messageId: botMessage.id,
      userMessageId: userMessage.id,
    };
  });

  /* Customer's active support session — restored when reopening the screen. */
  app.get("/chat/active", async (request) => {
    const staff = isStaff(request.user.roles);
    const ticket = await prisma.supportTicket.findFirst({
      where: staff
        ? { status: { in: ["OPEN", "IN_PROGRESS"] } }
        : { customerId: request.user.sub, status: { in: ["OPEN", "IN_PROGRESS"] } },
      orderBy: { updatedAt: "desc" },
      include: {
        rating: { select: { rating: true } },
        _count: { select: { chatMessages: true } },
      },
    });
    if (!ticket) return { ticket: null, messages: [] };
    if (staff && !isAdmin(request.user.roles) && ticket.rating) {
      ticket.rating = null;
    }
    const messages = await prisma.supportChatMessage.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    return { ticket, messages };
  });

  app.get("/chat/tickets", async (request) => {
    const staff = isStaff(request.user.roles);
    const tickets = await prisma.supportTicket.findMany({
      where: staff ? {} : { customerId: request.user.sub },
      include: {
        customer: { select: { firstName: true, lastName: true } },
        order: { select: { id: true, status: true, type: true } },
        _count: { select: { chatMessages: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return { tickets };
  });

  app.get("/chat/:ticketId", async (request) => {
    const { ticketId } = ticketIdParams.parse(request.params);
    const staff = isStaff(request.user.roles);
    // Ratings + user notes are Admin/Super-Admin only — support agents must
    // never see feedback about themselves or other agents' tickets.
    const canViewRatingNotes = !staff || isAdmin(request.user.roles);
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        customer: { select: { id: true, firstName: true, lastName: true } },
        assignedAgent: { select: { id: true, firstName: true, lastName: true } },
        rating: { select: { rating: true, feedback: true } },
        order: {
          select: {
            id: true, status: true, type: true, serviceTier: true,
            pickupLabel: true, dropoffLabel: true, fareAmd: true,
          },
        },
      },
    });
    if (!ticket || (!staff && ticket.customerId !== request.user.sub)) {
      throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    }
    const messages = await prisma.supportChatMessage.findMany({
      where: { ticketId },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    if (!canViewRatingNotes && ticket.rating) {
      // Ratings and user notes are Admin/Super-Admin only.
      ticket.rating = null;
    }
    return { ticket, messages };
  });

  app.post("/chat/:ticketId/reply", async (request) => {
    const { ticketId } = ticketIdParams.parse(request.params);
    const parsed = replySchema.parse(request.body ?? {});
    const body = sanitizeChatText(parsed.body);
    if (!body) {
      throw new ApiError(400, "EMPTY_MESSAGE", "Message contains no usable text.");
    }
    const input = { ...parsed, body };
    const staff = isStaff(request.user.roles);
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, status: true, customerId: true, assignedAgentId: true },
    });
    if (!ticket || (!staff && ticket.customerId !== request.user.sub)) {
      throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    }
    if (ticket.status === "CLOSED" || ticket.status === "RESOLVED" || ticket.status === "EXPIRED") {
      throw new ApiError(409, "TICKET_CLOSED", "This conversation is closed.");
    }
    const author = staff ? "AGENT" : "CUSTOMER";
    const message = await appendMessage({
      ticketId, userId: request.user.sub, author, body: input.body,
      attachments: input.attachments,
    });
    const agentJoined = staff && !ticket.assignedAgentId;
    const identity = agentJoined ? await staffIdentity(request.user.sub) : null;
    const nextStatus = staff ? "IN_PROGRESS" : ticket.status;
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        status: nextStatus,
        updatedAt: new Date(),
        ...(staff && !ticket.assignedAgentId
          ? {
              assignedAgentId: request.user.sub,
              assignedStaffId: identity?.id ?? null,
              assignedStaffCode: identity?.code ?? null,
              assignedStaffName: identity?.name ?? null,
            }
          : {}),
      },
    });
    if (identity) {
      await appendMessage({
        ticketId,
        userId: "system",
        author: "BOT",
        body: `Agent ${identity.name}${identity.code ? ` (ID: ${identity.code})` : ""} joined the chat.`,
        metadata: {
          systemEvent: "agent_joined",
          staffId: identity.id,
          staffCode: identity.code,
        } as Prisma.InputJsonValue,
      });
    }
    void publishSupportEvent({
      type: "support.ticket",
      ticketId,
      status: nextStatus,
      at: new Date().toISOString(),
    });
    return { message };
  });

  app.post("/chat/:ticketId/resolve", async (request) => {
    const { ticketId } = ticketIdParams.parse(request.params);
    const staff = isStaff(request.user.roles);
    if (!staff) {
      throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
    }
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, assignedAgentId: true },
    });
    if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        status: SupportTicketStatus.RESOLVED,
        resolvedAt: new Date(),
        updatedAt: new Date(),
        ...(!ticket.assignedAgentId ? { assignedAgentId: request.user.sub } : {}),
      },
    });
    void publishSupportEvent({
      type: "support.ticket",
      ticketId,
      status: "RESOLVED",
      at: new Date().toISOString(),
    });
    return updated;
  });

  /* Agent-initiated end of conversation (CLOSED without resolution flow). */
  app.post("/chat/:ticketId/close", async (request) => {
    const { ticketId } = ticketIdParams.parse(request.params);
    if (!isStaff(request.user.roles)) {
      throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
    }
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, status: true, assignedAgentId: true },
    });
    if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    if (ticket.status === "CLOSED" || ticket.status === "RESOLVED") {
      return { ticketId, status: ticket.status };
    }
    const identity = await staffIdentity(request.user.sub);
    const closedAt = new Date();
    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        status: SupportTicketStatus.CLOSED,
        resolvedAt: closedAt,
        closedAt,
        closedByStaffId: identity.id,
        closedByStaffName: identity.name,
        updatedAt: closedAt,
        ...(!ticket.assignedAgentId
          ? {
              assignedAgentId: request.user.sub,
              assignedStaffId: identity.id,
              assignedStaffCode: identity.code,
              assignedStaffName: identity.name,
            }
          : {}),
      },
    });
    await appendMessage({
      ticketId,
      userId: "system",
      author: "BOT",
      body: `Chat ended by ${identity.name}. You can view this conversation or start a new ticket anytime.`,
      metadata: {
        systemEvent: "chat_ended",
        staffId: identity.id,
        staffCode: identity.code,
        closedAt: closedAt.toISOString(),
      } as Prisma.InputJsonValue,
    });
    void publishSupportEvent({
      type: "support.ticket",
      ticketId,
      status: "CLOSED",
      at: closedAt.toISOString(),
    });
    return updated;
  });

  const rateSchema = z
    .object({
      rating: z.number().int().min(1).max(5),
      feedback: z.string().trim().max(500).optional(),
    })
    .strict();

  /* Customer rates a finished conversation; feeds agent quality stats. */
  app.post("/chat/:ticketId/rate", async (request) => {
    const { ticketId } = ticketIdParams.parse(request.params);
    const input = rateSchema.parse(request.body ?? {});
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: {
        id: true, customerId: true, status: true, assignedAgentId: true,
        rating: { select: { id: true } },
      },
    });
    if (!ticket || ticket.customerId !== request.user.sub) {
      throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    }
    if (!["RESOLVED", "EXPIRED", "CLOSED"].includes(ticket.status)) {
      throw new ApiError(409, "TICKET_ACTIVE", "You can rate the conversation once it ends.");
    }
    if (ticket.rating) {
      throw new ApiError(409, "ALREADY_RATED", "This conversation was already rated.");
    }
    const cleanFeedback = input.feedback ? sanitizeChatText(input.feedback) : "";
    const rating = await prisma.supportTicketRating.create({
      data: {
        ticketId,
        userId: request.user.sub,
        agentId: ticket.assignedAgentId,
        rating: input.rating,
        ...(cleanFeedback ? { feedback: cleanFeedback } : {}),
      },
    });
    return { rating };
  });
}

/* ------------------------------------------------------------------ */
/* Guest support intake — unauthenticated, contact-gated, rate-limited */
/* ------------------------------------------------------------------ */

const guestIntakeSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(200),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s\-()]{6,17}$/, "Enter a valid phone number."),
    message: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict();

const guestMessageSchema = z
  .object({
    guestToken: z.string().trim().min(32).max(64),
    message: z.string().trim().min(1).max(2_000),
  })
  .strict();

const GUEST_RL_PER_HOUR = 5;
const GUEST_MSG_RL_PER_HOUR = 30;

async function guestRateLimit(
  request: { ip: string },
  scope: string,
  limit: number,
): Promise<void> {
  const key = `support:guest:${scope}:${request.ip}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 3600);
  if (count > limit) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again later.");
  }
}

function guestTicketView(ticket: {
  id: string;
  referenceId: string;
  status: string;
  guestName: string | null;
  assignedStaffName?: string | null;
  assignedStaffCode?: string | null;
  closedByStaffName?: string | null;
}) {
  return {
    id: ticket.id,
    referenceId: ticket.referenceId,
    status: ticket.status,
    guestName: ticket.guestName,
    assignedStaffName: ticket.assignedStaffName ?? null,
    assignedStaffCode: ticket.assignedStaffCode ?? null,
    closedByStaffName: ticket.closedByStaffName ?? null,
  };
}

async function guestBotReply(ticketId: string | null, userId: string, text: string) {
  const intent = classifyIntent(text);
  const shouldEscalate = ESCALATING.has(intent);
  let reply = BOT_REPLIES[intent];
  if (shouldEscalate) {
    reply += "\n\nI've flagged this for our live support team — a human agent will pick it up shortly.";
  }
  await appendMessage({
    ticketId, userId, author: "BOT", body: reply,
    metadata: { intent, escalated: shouldEscalate, guest: true, aiAssisted: true },
  });
  if (ticketId && shouldEscalate) {
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status: "IN_PROGRESS", updatedAt: new Date() },
    });
    void publishSupportEvent({
      type: "support.ticket",
      ticketId,
      status: "IN_PROGRESS",
      at: new Date().toISOString(),
    });
  }
  return { reply, intent, escalated: shouldEscalate };
}

export async function guestSupportRoutes(app: FastifyInstance): Promise<void> {
  // NOTE: no authenticate hook — guests are unauthenticated by design.
  // Access is gated by the unguessable guestToken issued at intake.

  app.post("/guest/intake", async (request) => {
    await guestRateLimit(request, "intake", GUEST_RL_PER_HOUR);
    const input = guestIntakeSchema.parse(request.body ?? {});
    const message = input.message ? sanitizeChatText(input.message) : "";
    const guestToken = randomBytes(32).toString("base64url");
    const ticket = await prisma.supportTicket.create({
      data: {
        referenceId: await generateSupportReferenceId(),
        customerId: null,
        guestName: input.name,
        guestEmail: input.email,
        guestPhone: input.phone,
        guestToken,
        subject: `[GUEST] ${input.name} — ${input.email}`,
        message: (message || "Guest support request").slice(0, 2_000),
        status: "OPEN",
      },
    });
    void publishSupportEvent({
      type: "support.ticket",
      ticketId: ticket.id,
      status: "OPEN",
      guest: true,
      at: new Date().toISOString(),
    });
    const userId = `guest:${ticket.id}`;
    if (message) {
      await appendMessage({
        ticketId: ticket.id, userId, author: "CUSTOMER", body: message,
      });
    }
    const bot = await guestBotReply(ticket.id, "system", message || "hello");
    return {
      ticketId: ticket.id,
      guestToken,
      referenceId: ticket.referenceId,
      reply: bot.reply,
      intent: bot.intent,
      escalated: bot.escalated,
    };
  });

  app.post("/guest/message", async (request) => {
    await guestRateLimit(request, "message", GUEST_MSG_RL_PER_HOUR);
    const input = guestMessageSchema.parse(request.body ?? {});
    const text = sanitizeChatText(input.message);
    if (!text) throw new ApiError(400, "EMPTY_MESSAGE", "Message is empty.");
    const ticket = await prisma.supportTicket.findUnique({
      where: { guestToken: input.guestToken },
      select: {
        id: true, status: true, referenceId: true, guestName: true,
      },
    });
    if (!ticket) {
      throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    }
    if (["CLOSED", "RESOLVED", "EXPIRED"].includes(ticket.status)) {
      throw new ApiError(409, "TICKET_CLOSED", "This conversation has ended.");
    }
    const userId = `guest:${ticket.id}`;
    await appendMessage({
      ticketId: ticket.id, userId, author: "CUSTOMER", body: text,
    });
    const bot = await guestBotReply(ticket.id, "system", text);
    return {
      ticket: guestTicketView(ticket),
      reply: bot.reply,
      intent: bot.intent,
      escalated: bot.escalated,
    };
  });

  app.get("/guest/ticket", async (request) => {
    const { guestToken } = z
      .object({ guestToken: z.string().trim().min(32).max(64) })
      .parse(request.query ?? {});
    const ticket = await prisma.supportTicket.findUnique({
      where: { guestToken },
      select: {
        id: true, referenceId: true, status: true, guestName: true,
        assignedStaffName: true, assignedStaffCode: true, closedByStaffName: true,
      },
    });
    if (!ticket) {
      throw new ApiError(404, "TICKET_NOT_FOUND", "Support conversation not found.");
    }
    const messages = await prisma.supportChatMessage.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: "asc" },
      take: 500,
      select: { id: true, author: true, body: true, createdAt: true },
    });
    return { ticket: guestTicketView(ticket), messages };
  });
}
