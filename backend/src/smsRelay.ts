import { randomUUID } from "node:crypto";
import { redis } from "./redis.js";

/**
 * SMS dispatch queue for Armenian (+374) numbers.
 *
 * Primary delivery goes through the configured SMS provider
 * (sendInfobipSms / OTP_DELIVERY_URL). When that fails — or when
 * SMS_RELAY_PRIMARY=true — jobs are queued here for a local Android SIM
 * relay device that polls GET /v1/auth/sms-queue/pending with the
 * X-SMS-Relay-Token header and reports delivery via
 * POST /v1/auth/sms-queue/:id/status. Dexatel/Nikita/SMS.am can be added
 * as additional consumers of the same queue.
 */

const QUEUE_SET = "sms:queue:pending";
const JOB_PREFIX = "sms:job:";
const JOB_TTL_S = 15 * 60;
const MAX_PENDING_SCAN = 50;

export type SmsRelayJob = {
  id: string;
  to: string;
  body: string;
  createdAt: string;
};

export function smsRelayEnabled(): boolean {
  return Boolean(process.env.SMS_RELAY_TOKEN);
}

export async function enqueueSmsJob(input: {
  to: string;
  body: string;
}): Promise<string | null> {
  try {
    const id = randomUUID();
    const key = `${JOB_PREFIX}${id}`;
    await redis.hset(key, {
      to: input.to,
      body: input.body,
      status: "pending",
      createdAt: new Date().toISOString(),
    });
    await redis.expire(key, JOB_TTL_S);
    await redis.sadd(QUEUE_SET, id);
    await redis.expire(QUEUE_SET, JOB_TTL_S);
    return id;
  } catch {
    return null;
  }
}

export async function pendingSmsJobs(limit = 10): Promise<SmsRelayJob[]> {
  const ids = await redis.smembers(QUEUE_SET);
  const jobs: SmsRelayJob[] = [];
  for (const id of ids.slice(0, MAX_PENDING_SCAN)) {
    const hash = await redis.hgetall(`${JOB_PREFIX}${id}`);
    if (!hash || hash.status !== "pending") {
      await redis.srem(QUEUE_SET, id).catch(() => undefined);
      continue;
    }
    jobs.push({
      id,
      to: hash.to ?? "",
      body: hash.body ?? "",
      createdAt: hash.createdAt ?? "",
    });
    if (jobs.length >= limit) break;
  }
  return jobs;
}

export async function markSmsJob(
  id: string,
  status: "delivered" | "failed",
): Promise<boolean> {
  const key = `${JOB_PREFIX}${id}`;
  if ((await redis.exists(key)) === 0) return false;
  await redis.hset(key, {
    status,
    finishedAt: new Date().toISOString(),
  });
  await redis.srem(QUEUE_SET, id);
  return true;
}
