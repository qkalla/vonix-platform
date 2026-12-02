import {
  applyQuantityDelta,
  quantityForMenuItem,
} from "@/services/basketQuantities";
import {
  isBrandHeroStore,
  storeBrandTint,
  storeRatingLabel,
} from "@/services/storePresentation";
import type { DraftBasketItem } from "@/services/draftBaskets";

const line = (menuItemId: string, quantity: number): DraftBasketItem =>
  ({
    key: `${menuItemId}-`,
    menuItemId,
    quantity,
    selectedAddons: [],
    item: { id: menuItemId } as DraftBasketItem["item"],
    addons: [],
  }) as DraftBasketItem;

describe("inline [- 1 +] basket quantities", () => {
  const items = [line("a", 2), line("b", 1)];

  it("sums quantities across addon-variant lines for one menu item", () => {
    expect(quantityForMenuItem(items, "a")).toBe(2);
    expect(quantityForMenuItem(items, "missing")).toBe(0);
  });

  it("increments and decrements without mutating the source", () => {
    const incremented = applyQuantityDelta(items, "a", 1);
    expect(quantityForMenuItem(incremented, "a")).toBe(3);
    expect(items[0].quantity).toBe(2);

    const decremented = applyQuantityDelta(incremented, "a", -1);
    expect(quantityForMenuItem(decremented, "a")).toBe(2);
  });

  it("drops lines that reach zero and leaves other items untouched", () => {
    const next = applyQuantityDelta(items, "b", -1);
    expect(next.map((l) => l.menuItemId)).toEqual(["a"]);
    expect(quantityForMenuItem(next, "a")).toBe(2);

    const emptied = applyQuantityDelta(items, "a", -5);
    expect(emptied.map((l) => l.menuItemId)).toEqual(["b"]);
  });
});

describe("store rating gate", () => {
  it("hides ratings below 5 reviews (no 0.0 ★)", () => {
    expect(storeRatingLabel({ rating: 4.9, ratingCount: 4 })).toBeNull();
    expect(storeRatingLabel({ rating: 0, ratingCount: 0 })).toBeNull();
    expect(storeRatingLabel({ rating: 4.8, ratingCount: 12 })).toBe(
      "4.8 (12)",
    );
  });
});

describe("store brand hero", () => {
  it("tints only grocery/retail storefronts and stays deterministic", () => {
    expect(isBrandHeroStore({ category: "grocery" })).toBe(true);
    expect(isBrandHeroStore({ category: "restaurant" })).toBe(false);
    expect(
      isBrandHeroStore({ category: "restaurant", retailCategory: "beauty" }),
    ).toBe(true);
    expect(storeBrandTint("store-1")).toBe(storeBrandTint("store-1"));
    expect(storeBrandTint("store-1")).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
});
