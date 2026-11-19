export type MerchantCategoryGroup = "restaurant" | "grocery";

export const merchantCatalogCategories: Record<
  MerchantCategoryGroup,
  readonly string[]
> = {
  restaurant: [
    "Pizza",
    "Burgers",
    "Sandwiches",
    "Salads",
    "Soups",
    "Desserts",
    "Drinks",
  ],
  grocery: [
    "Dairy",
    "Vegetables & Fruits",
    "Meat & Poultry",
    "Bakery",
    "Beverages",
    "Household Essentials",
  ],
};

export function normalizeMerchantCategory(value: string): string {
  const normalized = value.trim().toLocaleLowerCase();
  if (normalized === "burger") return "burgers";
  if (normalized === "drink") return "drinks";
  if (normalized === "vegetables and fruits") return "vegetables & fruits";
  return normalized;
}
