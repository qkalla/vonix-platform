/**
 * Normalizes a service identifier to its canonical form.
 * Returns "" for missing/unknown services instead of defaulting to "taxi".
 * This ensures strict cross-service isolation.
 */
export function normalizeService(value: string | null | undefined): "" | "taxi" | "cargo" | "moped" | "food" | "market" {
  if (!value) return "";
  const v = String(value).toLowerCase().trim();
  switch (v) {
    case "taxi":
    case "ride":
      return "taxi";
    case "cargo":
      return "cargo";
    case "moped":
    case "delivery":
    case "express_moped":
      return "moped";
    case "food":
    case "food_delivery":
      return "food";
    case "market":
    case "grocery":
    case "grocery_pickup":
    case "market_pickup":
      return "market";
    default:
      return "";
  }
}

/**
 * Checks if two service values represent the same canonical service.
 */
export function servicesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizeService(a) !== "" && normalizeService(a) === normalizeService(b);
}