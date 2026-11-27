import { SHOP_VERTICALS } from "@/constants/shopCatalog";

export type RetailMerchantCategory = "SHOP" | "PHARMACY" | "BEAUTY";

/**
 * Product-section names the server catalog may send. Keep these aligned with
 * the 15 shop verticals so an unknown section still renders under something.
 */

export const retailCatalogCategories: Record<
  RetailMerchantCategory,
  readonly string[]
> = {
  SHOP: SHOP_VERTICALS.flatMap((vertical) =>
    vertical.subcategories.map((sub) => sub.label),
  ),
  PHARMACY: [
    "Prescription",
    "OTC Medicines",
    "Vitamins & Supplements",
    "Personal Care",
    "Baby Care",
    "Medical Supplies",
  ],
  BEAUTY: [
    "Skincare",
    "Makeup",
    "Haircare",
    "Fragrance",
    "Bath & Body",
    "Tools & Accessories",
  ],
};

/** Map a free-form section name to one of the 15 verticals (undefined if unknown). */
export function shopVerticalForSection(section: string | null | undefined): string | undefined {
  const value = (section ?? "").trim().toLowerCase();
  if (!value) return undefined;
  return SHOP_VERTICALS.find((vertical) =>
    vertical.subcategories.some((sub) => sub.label.toLowerCase() === value)
    || vertical.label.toLowerCase() === value,
  )?.id;
}
