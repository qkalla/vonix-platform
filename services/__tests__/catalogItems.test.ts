import type { FoodMenuItem } from "@/services/foodOrders";
import { customerFacingMenu } from "@/components/commerce/catalogItems";

const item = (
  id: string,
  name: string,
  description: string,
): FoodMenuItem => ({
  id,
  name,
  description,
  priceAmd: 1200,
  requiresPrescription: false,
  optionGroups: [],
});

describe("customerFacingMenu", () => {
  it("does not expose bundled catalog fallback items", () => {
    const result = customerFacingMenu({
      source: "bundled_catalog",
      items: [item("fallback", "Lavash", "Traditional bread")],
    });

    expect(result).toEqual({ items: [], unavailable: true });
  });

  it("filters placeholder menu rows while preserving real items", () => {
    const realItem = item("real", "Armenian coffee", "Freshly ground");
    const result = customerFacingMenu({
      source: "network",
      items: [
        realItem,
        item("demo", "Demo item", "Demo item from catalog seed"),
        item("signature", "Signature Dish", "A sample description"),
      ],
    });

    expect(result).toEqual({ items: [realItem], unavailable: false });
  });

  it("distinguishes a truly empty live menu from unavailable fallback data", () => {
    expect(
      customerFacingMenu({ source: "network", items: [] }),
    ).toEqual({ items: [], unavailable: false });
  });
});
