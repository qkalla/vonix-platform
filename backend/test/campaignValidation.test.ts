import assert from "node:assert/strict";
import { test } from "node:test";
import {
  campaignWindowSchema,
  localizedCampaignCopy,
} from "../src/campaignValidation.js";

test("campaign date window requires end after start and accepts no end date", () => {
  const startsAt = "2026-07-01T10:00:00.000Z";
  assert.equal(
    campaignWindowSchema.safeParse({ startsAt, endsAt: null }).success,
    true,
  );
  const invalidWindow = campaignWindowSchema.safeParse({
    startsAt,
    endsAt: "2026-07-01T10:00:00.000Z",
  });
  assert.equal(invalidWindow.success, false);
  if (!invalidWindow.success) {
    assert.deepEqual(invalidWindow.error.issues[0]?.path, ["endsAt"]);
  }
});

test("campaign copy trims English and uses it for blank secondary locales", () => {
  assert.deepEqual(
    localizedCampaignCopy({
      titleEn: "  Summer offer  ",
      titleHy: "   ",
      titleRu: "Летнее предложение",
      bodyEn: "  Save on delivery  ",
      bodyFr: "",
    }),
    {
      titleEn: "Summer offer",
      titleHy: "Summer offer",
      titleRu: "Летнее предложение",
      titleFr: "Summer offer",
      bodyEn: "Save on delivery",
      bodyHy: "Save on delivery",
      bodyRu: "Save on delivery",
      bodyFr: "Save on delivery",
    },
  );
});
