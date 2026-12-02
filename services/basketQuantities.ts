import type { DraftBasketItem } from "@/services/draftBaskets";

/**
 * Pure basket line math shared by the storefront and vertical screens so the
 * inline [- 1 +] steppers behave identically everywhere.
 */
export function quantityForMenuItem(
  items: readonly Pick<DraftBasketItem, "menuItemId" | "quantity">[],
  menuItemId: string,
): number {
  return items
    .filter((line) => line.menuItemId === menuItemId)
    .reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * Applies a +/- delta to every basket line matching `menuItemId`, dropping
 * lines that reach zero. Returns a new array; the input is never mutated.
 */
export function applyQuantityDelta<T extends Pick<DraftBasketItem, "menuItemId" | "quantity">>(
  items: readonly T[],
  menuItemId: string,
  delta: number,
): T[] {
  return items
    .map((line) =>
      line.menuItemId === menuItemId
        ? { ...line, quantity: line.quantity + delta }
        : line,
    )
    .filter((line) => line.quantity > 0);
}
