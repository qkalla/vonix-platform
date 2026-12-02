import AsyncStorage from "@react-native-async-storage/async-storage";
import { submitRideReview } from "@/services/vonixApi";
import { AuthRequiredError } from "@/services/authGuard";

const STORAGE_KEY = "vonix.pendingRideReviews.v1";
const MAX_PENDING = 20;

export type PendingRideReview = {
  requestId: string;
  rating: number;
  tipAmd: number;
  tags: string[];
  comment?: string;
};

async function readPending(): Promise<PendingRideReview[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingRideReview =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as PendingRideReview).requestId === "string" &&
        Number.isInteger((item as PendingRideReview).rating) &&
        Number.isInteger((item as PendingRideReview).tipAmd),
    );
  } catch {
    return [];
  }
}

async function writePending(items: PendingRideReview[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_PENDING)));
  } catch (cause) {
    console.error("Could not persist the pending ride review queue.", cause);
  }
}

export async function queueRideReview(review: PendingRideReview): Promise<void> {
  const pending = await readPending();
  if (pending.some((item) => item.requestId === review.requestId)) return;
  await writePending([...pending, review]);
}

export async function flushPendingRideReviews(): Promise<void> {
  const pending = await readPending();
  if (!pending.length) return;
  const remaining: PendingRideReview[] = [];
  for (const review of pending) {
    try {
      await submitRideReview(review);
    } catch (cause) {
      if (!(cause instanceof AuthRequiredError)) remaining.push(review);
    }
  }
  await writePending(remaining);
}
