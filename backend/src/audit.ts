import type { FastifyRequest } from "fastify";
import { prisma } from "./db.js";

/**
 * Best-effort immutable audit trail for privileged admin actions.
 * Never throws — auditing must not break the operation it records.
 */
export async function recordAdminAudit(
  request: FastifyRequest,
  input: {
    action: string;
    entityType?: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const actorId = request.user?.sub ?? null;
    let actorEmail: string | null = null;
    if (actorId) {
      const user = await prisma.user.findUnique({
        where: { id: actorId },
        select: { email: true },
      });
      actorEmail = user?.email ?? null;
    }
    await prisma.auditLog.create({
      data: {
        actorId,
        actorEmail,
        action: input.action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        metadata: (input.metadata ?? undefined) as never,
        ip: request.ip ?? null,
      },
    });
  } catch {
    // Audit writes are best-effort by design.
  }
}
