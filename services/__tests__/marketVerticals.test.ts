import {
  isGroceryMarketCategory,
  isGroceryMarketStore,
} from "@/services/marketVerticals";

describe("market vertical isolation", () => {
  it("allows grocery departments but excludes pharmacy, beauty, salons, and fashion", () => {
    expect(isGroceryMarketCategory("fruits_veg")).toBe(true);
    expect(isGroceryMarketCategory("household_cleaning")).toBe(true);
    expect(isGroceryMarketCategory("pharmacy")).toBe(false);
    expect(isGroceryMarketCategory("beauty_cosmetics")).toBe(false);
    expect(isGroceryMarketCategory("salon_barber")).toBe(false);
    expect(isGroceryMarketCategory("womens_fashion")).toBe(false);
  });

  it("includes only grocery merchants in the Markets feed", () => {
    expect(isGroceryMarketStore({ category: "grocery" })).toBe(true);
    expect(
      isGroceryMarketStore({ category: "grocery", retailCategory: "grocery" }),
    ).toBe(true);
    expect(
      isGroceryMarketStore({ category: "grocery", retailCategory: "beauty" }),
    ).toBe(false);
    expect(
      isGroceryMarketStore({ category: "grocery", retailCategory: "pharmacy" }),
    ).toBe(false);
    expect(
      isGroceryMarketStore({ category: "restaurant", retailCategory: "grocery" }),
    ).toBe(false);
  });
});
