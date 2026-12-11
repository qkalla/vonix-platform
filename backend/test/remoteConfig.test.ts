import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effectiveSeasonalTheme,
  effectiveAmbientEffect,
} from "../src/routes/adminRemoteConfig.js";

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

test("CLASSIC is an alias for DEFAULT", () => {
  assert.equal(
    effectiveSeasonalTheme(
      { ...base, seasonalTheme: "CLASSIC" },
      new Date("2026-12-25T00:00:00.000Z"),
    ),
    "DEFAULT",
  );
});

test("ambient effect is NONE whenever the theme is off", () => {
  // Off-window NEW_YEAR with SNOW set must still push NONE so snow stops OTA.
  assert.equal(
    effectiveAmbientEffect(
      { ...base, ambientEffect: "SNOW" },
      new Date("2027-02-01T00:00:00.000Z"),
    ),
    "NONE",
  );
  assert.equal(
    effectiveAmbientEffect(
      { ...base, seasonalTheme: "DEFAULT", ambientEffect: "SNOW" },
      new Date("2026-12-25T00:00:00.000Z"),
    ),
    "NONE",
  );
});

test("ambient effect passes through for an active theme", () => {
  assert.equal(
    effectiveAmbientEffect(
      { ...base, ambientEffect: "SNOW" },
      new Date("2026-12-25T12:00:00.000Z"),
    ),
    "SNOW",
  );
});

test("unknown ambient effect degrades to NONE", () => {
  assert.equal(
    effectiveAmbientEffect(
      { ...base, ambientEffect: "LASERS" },
      new Date("2026-12-25T12:00:00.000Z"),
    ),
    "NONE",
  );
});
