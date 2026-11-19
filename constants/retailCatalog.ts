export type RetailMerchantCategory = "SHOP" | "PHARMACY" | "BEAUTY";

export const retailCatalogCategories: Record<
  RetailMerchantCategory,
  readonly string[]
> = {
  SHOP: [
    "Electronics",
    "Home & Kitchen",
    "Fashion & Accessories",
    "Personal Care",
    "Stationery",
    "Pet Supplies",
  ],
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
