import assert from "node:assert/strict";
import { test } from "node:test";
import {
  orderCreateDemoSchema,
  orderCreateSchema,
} from "../src/schemas.js";

const order = {
  type: "RIDE",
  pickupLabel: "Republic Square",
  pickupLatitude: 40.1792,
  pickupLongitude: 44.5151,
  dropoffLabel: "Northern Avenue",
  dropoffLatitude: 40.1872,
  dropoffLongitude: 44.5152,
  fareAmd: 1_500,
};

test("production order schema requires canonical labeled stop objects", () => {
  const result = orderCreateSchema.safeParse({
    ...order,
    stops: [{
      location: { lat: 40.183, lng: 44.515 },
      label: "Opera Theatre",
    }],
  });

  test("ride creation normalizes missing, null, empty, nullable-item, and coordinate stops", async () => {
    const { rideRequestSchema } = await import("../src/schemas.js");
    const base = {
      service: "taxi",
      origin: { lat: 40.1792, lng: 44.5151 },
      destination: { lat: 40.1872, lng: 44.5152 },
      pickupLabel: "Republic Square",
      dropoffLabel: "Northern Avenue",
      quoteId: "123e4567-e89b-42d3-a456-426614174000",
      paymentMethod: "cash",
    };

    for (const stops of [undefined, null]) {
      const result = rideRequestSchema.safeParse({
        ...base,
        ...(stops === undefined ? {} : { stops }),
      });
      assert.equal(result.success, true);
      if (result.success) assert.deepEqual(result.data.stops, undefined);
    }
    assert.deepEqual(
      rideRequestSchema.parse({ ...base, stops: [] }).stops,
      [],
    );

    const result = rideRequestSchema.safeParse({
      ...base,
      stops: [
        null,
        { lat: 40.182, lng: 44.516 },
        {
          location: { lat: 40.184, lng: 44.517 },
          description: "Cascade",
        },
        { latitude: 40.185, longitude: 44.518 },
      ],
    });
    assert.equal(result.success, true);
    if (result.success) {
      assert.deepEqual(result.data.stops, [
        {
          location: { lat: 40.182, lng: 44.516 },
          label: "Intermediate stop",
        },
        {
          location: { lat: 40.184, lng: 44.517 },
          label: "Cascade",
        },
        {
          location: { lat: 40.185, lng: 44.518 },
          label: "Intermediate stop",
        },
      ]);
    }

    assert.equal(
      rideRequestSchema.safeParse({
        ...base,
        stops: [{ lat: 91, lng: 44.516 }],
      }).success,
      false,
    );
    assert.equal(
      rideRequestSchema.safeParse({
        ...base,
        stops: Array.from({ length: 7 }, (_, index) => ({
          lat: 40.18 + index * 0.001,
          lng: 44.515,
        })),
      }).success,
      false,
    );
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.data.stops, [{
      location: { lat: 40.183, lng: 44.515 },
      label: "Opera Theatre",
    }]);
  }
  assert.equal(orderCreateSchema.safeParse({
    ...order,
    stops: [[44.515, 40.183]],
  }).success, false);
});

test("demo order schema normalizes supported coordinate formats", () => {
  const result = orderCreateDemoSchema.safeParse({
    ...order,
    stops: [
      [44.515, 40.183],
      { latitude: 40.184, longitude: 44.516, label: "Cascade" },
      {
        type: "Point",
        coordinates: [44.517, 40.185],
      },
    ],
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.data.stops, [
      {
        location: { lat: 40.183, lng: 44.515 },
        label: "Intermediate stop",
      },
      {
        location: { lat: 40.184, lng: 44.516 },
        label: "Cascade",
      },
      {
        location: { lat: 40.185, lng: 44.517 },
        label: "Intermediate stop",
      },
    ]);
  }
});

test("demo order schema still rejects invalid or excessive stops", () => {
  assert.equal(orderCreateDemoSchema.safeParse({
    ...order,
    stops: [[44.515, 95]],
  }).success, false);
  assert.equal(orderCreateDemoSchema.safeParse({
    ...order,
    stops: Array.from({ length: 7 }, (_, index) => [
      44.515 + index / 1_000,
      40.183 + index / 1_000,
    ]),
  }).success, false);
});
