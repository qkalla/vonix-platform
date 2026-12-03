import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveSeasonalTheme } from "../src/routes/adminRemoteConfig.js";

const base = {
  seasonalTheme: "NEW_YEAR",
  seasonalThemeStartsAt: new Date("2026-12-15T00:00:00.000Z"),
  seasonalThemeEndsAt: new Date("2027-01-10T00:00:00.000Z"),
};

test("seasonal theme stays DEFAULT before the window opens", () => {
  assert.equal(
    effectiveSeasonalTheme(base, new Date("2026-12-01T00:00:00.000Z")),
    "DEFAULT",
  );
});

test("seasonal theme is active inside the window", () => {
  assert.equal(
    effectiveSeasonalTheme(base, new Date("2026-12-25T12:00:00.000Z")),
    "NEW_YEAR",
  );
});

test("seasonal theme reverts to DEFAULT after the window closes", () => {
  assert.equal(
    effectiveSeasonalTheme(base, new Date("2027-02-01T00:00:00.000Z")),
    "DEFAULT",
  );
});

test("DEFAULT theme ignores any window", () => {
  assert.equal(
    effectiveSeasonalTheme(
      { ...base, seasonalTheme: "DEFAULT" },
      new Date("2026-12-25T00:00:00.000Z"),
    ),
    "DEFAULT",
  );
});
