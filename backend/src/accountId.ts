import { randomInt } from "node:crypto";

const accountAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export function createAccountId(
  kind: "individual" | "business" = "individual",
): string {
  let suffix = "";
  for (let index = 0; index < 5; index += 1) {
    suffix += accountAlphabet[randomInt(accountAlphabet.length)];
  }
  return kind === "business" ? `VNX-BIZ-${suffix}` : `VNX-${suffix}`;
}
