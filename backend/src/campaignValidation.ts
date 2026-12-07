import { z } from "zod";

export const campaignWindowSchema = z.object({
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().nullable().optional(),
}).strict().superRefine((value, context) => {
  if (
    value.endsAt &&
    Date.parse(value.endsAt) <= Date.parse(value.startsAt)
  ) {
    context.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "Campaign end date must be after its start date.",
    });
  }
});

export function localizedCampaignCopy(input: {
  titleEn: string;
  titleHy?: string | null | undefined;
  titleRu?: string | null | undefined;
  titleFr?: string | null | undefined;
  bodyEn: string;
  bodyHy?: string | null | undefined;
  bodyRu?: string | null | undefined;
  bodyFr?: string | null | undefined;
}) {
  const titleEn = input.titleEn.trim();
  const bodyEn = input.bodyEn.trim();
  return {
    titleEn,
    titleHy: input.titleHy?.trim() || titleEn,
    titleRu: input.titleRu?.trim() || titleEn,
    titleFr: input.titleFr?.trim() || titleEn,
    bodyEn,
    bodyHy: input.bodyHy?.trim() || bodyEn,
    bodyRu: input.bodyRu?.trim() || bodyEn,
    bodyFr: input.bodyFr?.trim() || bodyEn,
  };
}
