import {
  BrandTokens,
  DarkPalette,
  LightPalette,
  getTokens,
} from "@/constants/tokens";
import {
  formatCountLabel,
  formatCurrencyAMD,
  formatDurationMinutes,
} from "@/components/ui/format";

describe("Phase 0 design tokens and formatters", () => {
  it("preserves Vonix blue and white in light and dark palettes", () => {
    const light = getTokens(false);
    const dark = getTokens(true);

    expect(BrandTokens.blue).toBe("#0066FF");
    expect(BrandTokens.white).toBe("#FFFFFF");
    // Uber canvas surfaces are intentional: cool #F6F7F9 light, deep #0A0D12 dark.
    expect(light.colors.background).toBe("#F6F7F9");
    expect(light.colors.primary).toBe("#0066FF");
    expect(dark.colors.background).toBe("#0A0D12");
    expect(dark.colors.primary).toBe("#0066FF");
    expect(light.colors.scrim).toBe("rgba(0,0,0,0.4)");
    expect(dark.colors.scrim).toBe("rgba(0,0,0,0.4)");
    expect(light.colors.text).not.toBe(dark.colors.text);
    expect(LightPalette.background).not.toBe(DarkPalette.background);
  });

  it("uses Inter typography scale and flat radii", () => {
    const tokens = getTokens(false);
    expect(tokens.typography.screenTitle.fontSize).toBe(28);
    expect(tokens.typography.sectionTitle.fontSize).toBe(20);
    expect(tokens.typography.cardTitle.fontSize).toBe(17);
    expect(tokens.typography.body.fontSize).toBe(16);
    // Uber-style control geometry: 14 px buttons/inputs, 20 px sheets.
    expect(tokens.radii.button).toBe(14);
    expect(tokens.radii.input).toBe(14);
    expect(tokens.radii.dialog).toBe(20);
    expect(tokens.radii.sheet).toBe(20);
    expect(tokens.sizes.touchTarget).toBe(44);
  });

  it("formats AMD currency, counts, and durations cleanly", () => {
    expect(formatCurrencyAMD(1100)).toBe("1 100 ֏");
    expect(formatCurrencyAMD(0)).toBe("0 ֏");
    expect(formatCurrencyAMD(NaN)).toBe("0 ֏");
    expect(formatCountLabel(1, "item", "items")).toBe("1 item");
    expect(formatCountLabel(3, "item", "items")).toBe("3 items");
    expect(formatDurationMinutes(12.4)).toBe("12 min");
    expect(formatDurationMinutes(null)).toBe("—");
  });
});
