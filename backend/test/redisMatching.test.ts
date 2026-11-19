import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimMopedDispatchOffer,
  claimDispatchOfferTarget,
  dispatchAttemptedDriversKey,
  dispatchOfferKey,
  DISPATCH_ATTEMPT_TTL_SECONDS,
  DISPATCH_OFFER_TTL_SECONDS,
  DRIVER_LOCATION_GEO_KEY,
  DRIVER_LOCATION_UPDATES_CHANNEL,
  getMopedDispatchOffer,
  MOPED_OFFER_TTL_SECONDS,
  publishDriverLocationUpdate,
  redis,
  releaseDispatchOfferTarget,
  searchNearbyDrivers,
} from "../src/redis.js";

test("claims moped offers for 90 seconds and returns their expiry", async (context) => {
  const startedAtMs = 1_800_000_000_000;
  let commandArgs: unknown[] = [];
  context.mock.method(redis, "eval", async (...args: unknown[]) => {
    commandArgs = args;
    return ["driver-a", String(startedAtMs)];
  });

  const offer = await claimMopedDispatchOffer("order-a", "driver-a");

  assert.equal(offer.targetDriverId, "driver-a");
  assert.equal(offer.startedAtMs, startedAtMs);
  assert.equal(
    offer.expiresAt,
    new Date(startedAtMs + MOPED_OFFER_TTL_SECONDS * 1_000).toISOString(),
  );
  assert.equal(MOPED_OFFER_TTL_SECONDS, 90);
  assert.equal(commandArgs[1], 3);
  assert.equal(commandArgs[6], MOPED_OFFER_TTL_SECONDS);
  assert.match(String(commandArgs[0]), /now - tonumber\(startedAt\) < ttl/);
  assert.match(String(commandArgs[0]), /SADD/);
});

test("reads an active moped offer with its original timeout", async (context) => {
  const startedAtMs = 1_800_000_000_000;
  context.mock.method(redis, "eval", async () => [
    "driver-a",
    String(startedAtMs),
  ]);

  assert.deepEqual(await getMopedDispatchOffer("order-a"), {
    targetDriverId: "driver-a",
    startedAtMs,
    expiresAt: new Date(
      startedAtMs + MOPED_OFFER_TTL_SECONDS * 1_000,
    ).toISOString(),
  });
});

test("publishes driver location and updates the GEO index in one ordered pipeline", async (context) => {
  const pipeline = redis.pipeline();
  const commands: string[] = [];
  context.mock.method(redis, "pipeline", () => pipeline);
  context.mock.method(pipeline, "geoadd", () => {
    commands.push("geoadd");
    return pipeline;
  });
  context.mock.method(pipeline, "publish", () => {
    commands.push("publish");
    return pipeline;
  });
  context.mock.method(pipeline, "exec", async () => [
    [null, 1],
    [null, 1],
  ]);

  await publishDriverLocationUpdate({
    driverId: "driver-a",
    latitude: 40.1792,
    longitude: 44.5151,
    recordedAt: "2026-01-01T00:00:00.000Z",
  });

  assert.deepEqual(commands, ["geoadd", "publish"]);
  assert.equal(DRIVER_LOCATION_GEO_KEY, "drivers:locations");
  assert.equal(DRIVER_LOCATION_UPDATES_CHANNEL, "driver:location:updates");
});

test("atomically assigns a temporary driver target and records each attempted driver", async (context) => {
  let commandArgs: unknown[] = [];
  context.mock.method(redis, "eval", async (...args: unknown[]) => {
    commandArgs = args;
    return "driver-a";
  });

  const target = await claimDispatchOfferTarget("order-a", "driver-a");

  assert.equal(target, "driver-a");
  assert.equal(commandArgs[1], 2);
  assert.equal(commandArgs[2], dispatchOfferKey("order-a"));
  assert.equal(commandArgs[3], dispatchAttemptedDriversKey("order-a"));
  assert.equal(commandArgs[4], "driver-a");
  assert.equal(commandArgs[5], DISPATCH_OFFER_TTL_SECONDS);
  assert.ok(
    DISPATCH_OFFER_TTL_SECONDS >= 15,
    "dispatch target must outlive the driver's 15-second response window",
  );
  assert.equal(commandArgs[6], DISPATCH_ATTEMPT_TTL_SECONDS);
  assert.match(String(commandArgs[0]), /SADD/);
  assert.match(String(commandArgs[0]), /EXPIRE/);
});

test("releases a dispatch target only when the driver still owns it", async (context) => {
  let commandArgs: unknown[] = [];
  context.mock.method(redis, "eval", async (...args: unknown[]) => {
    commandArgs = args;
    return 1;
  });

  await releaseDispatchOfferTarget("order-a", "driver-a");

  assert.equal(commandArgs[1], 1);
  assert.equal(commandArgs[2], dispatchOfferKey("order-a"));
  assert.equal(commandArgs[3], "driver-a");
  assert.match(String(commandArgs[0]), /redis\.call\("GET", KEYS\[1\]\) == ARGV\[1\]/);
});

test("searches the Redis GEO index with GEOSEARCH and parses distances", async (context) => {
  const call = context.mock.method(redis, "call", async (...args: unknown[]) => {
    assert.equal(args[0], "GEOSEARCH");
    assert.equal(args[1], "drivers:locations");
    assert.ok(args.includes("WITHDIST"));
    return ["driver-a", "120.5", "driver-b", "850"];
  });

  const nearby = await searchNearbyDrivers({
    latitude: 40.1792,
    longitude: 44.5151,
    radiusMeters: 5_000,
  });

  assert.deepEqual(nearby, [
    { driverId: "driver-a", distanceMeters: 120.5 },
    { driverId: "driver-b", distanceMeters: 850 },
  ]);
  assert.equal(call.mock.callCount(), 1);
});

test("parses the nested GEOSEARCH response returned by ioredis", async (context) => {
  context.mock.method(redis, "call", async () => [
    ["driver-a", "120.5"],
    ["driver-b", "850"],
  ]);

  const nearby = await searchNearbyDrivers({
    latitude: 40.1792,
    longitude: 44.5151,
    radiusMeters: 5_000,
  });

  assert.deepEqual(nearby, [
    { driverId: "driver-a", distanceMeters: 120.5 },
    { driverId: "driver-b", distanceMeters: 850 },
  ]);
});

test("falls back to GEORADIUS only when GEOSEARCH is unsupported", async (context) => {
  const commands: unknown[][] = [];
  context.mock.method(redis, "call", async (...args: unknown[]) => {
    commands.push(args);
    if (args[0] === "GEOSEARCH") throw new Error("ERR unknown command 'GEOSEARCH'");
    return ["driver-a", "80"];
  });

  const nearby = await searchNearbyDrivers({
    latitude: 40.1792,
    longitude: 44.5151,
    radiusMeters: 2_000,
  });

  assert.deepEqual(nearby, [{ driverId: "driver-a", distanceMeters: 80 }]);
  assert.deepEqual(commands.map((args) => args[0]), ["GEOSEARCH", "GEORADIUS"]);
});

test("rejects malformed Redis geospatial results", async (context) => {
  context.mock.method(redis, "call", async () => ["driver-a"]);
  await assert.rejects(
    searchNearbyDrivers({
      latitude: 40.1792,
      longitude: 44.5151,
      radiusMeters: 2_000,
    }),
    /invalid driver entry/i,
  );
});
