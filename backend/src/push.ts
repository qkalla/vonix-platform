import { prisma } from "./db.js";

/** Best-effort Expo push to a user's registered device token. */
export async function sendUserPush(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    if (!user?.expoPushToken) return;
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: user.expoPushToken,
        title,
        body,
        sound: "default",
        priority: "high",
        data: data ?? {},
      }),
    });
    if (!res.ok) {
      console.warn("sendUserPush failed", res.status, (await res.text()).slice(0, 200));
    }
  } catch (error) {
    console.warn("sendUserPush error", error);
  }
}
