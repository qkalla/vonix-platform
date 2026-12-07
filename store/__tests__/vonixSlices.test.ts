import reducer, {
  addRouteStop,
  bookingSucceeded,
  bookingEtaUpdated,
  dismissCompletedRideRating,
  driverAssigned,
  driverLocationChanged,
  moveRouteStop,
  quoteSucceeded,
  requestRematched,
  restoreActiveTrip,
  removeRouteStop,
  requestStatusChanged,
  setCargoVehicleClass,
  setDriverNavigationMinimized,
  setDestination,
  setOrigin,
  setRouteStop,
  swapRouteEndpoints,
  setService,
} from "../vonixSlices";

describe("Vonix booking state", () => {
  it("restores an active trip and clears a previous driver when the order is re-dispatched", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      restoreActiveTrip({
        requestId: "ord_123e4567-e89b-42d3-a456-426614174000",
        status: "en_route",
        service: "moped",
        origin: {
          description: "Republic Square",
          location: { lat: 40.1776, lng: 44.5126 },
        },
        destination: {
          description: "Northern Avenue",
          location: { lat: 40.1814, lng: 44.5152 },
        },
        startedAt: "2026-11-02T18:00:00.000Z",
        quoteId: "route-quote-moped-1",
        fareAmd: 900,
        etaAt: "2026-11-02T18:05:00.000Z",
        routeDurationSeconds: 300,
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: state.requestId!,
        driver: {
          id: "drv_123e4567-e89b-42d3-a456-426614174000",
          name: "Aram",
          vehicle: "Moped",
          rating: 4.9,
        },
        location: { lat: 40.18, lng: 44.51 },
      }),
    );

    state = reducer(
      state,
      requestRematched({ requestId: "ord_123e4567-e89b-42d3-a456-426614174000" }),
    );

    expect(state.lockedQuoteId).toBe("route-quote-moped-1");
    expect(state.lockedFareAmd).toBe(900);
    expect(state.requestStatus).toBe("matching");
    expect(state.bookingStatus).toBe("active");
    expect(state.driver).toBeNull();
    expect(state.driverLocation).toBeNull();
    expect(state.rematchGeneration).toBe(1);
    expect(state.activeStartedAt).toBe("2026-11-02T18:00:00.000Z");
    expect(state.etaAt).toBeNull();
    expect(state.routeDurationSeconds).toBeNull();
    state = reducer(
      state,
      requestRematched({ requestId: "ord_123e4567-e89b-42d3-a456-426614174000" }),
    );
    expect(state.rematchGeneration).toBe(1);

    state = reducer(
      state,
      bookingEtaUpdated({
        requestId: "ord_123e4567-e89b-42d3-a456-426614174000",
        etaAt: "2026-11-02T18:04:30.000Z",
        routeDurationSeconds: 270,
      }),
    );
    expect(state.etaAt).toBe("2026-11-02T18:04:30.000Z");
    expect(state.routeDurationSeconds).toBe(270);

    state = reducer(
      state,
      restoreActiveTrip({
        requestId: "ord_123e4567-e89b-42d3-a456-426614174000",
        status: "matching",
        service: "moped",
        origin: {
          description: "Republic Square",
          location: { lat: 40.1776, lng: 44.5126 },
        },
        destination: {
          description: "Northern Avenue",
          location: { lat: 40.1814, lng: 44.5152 },
        },
        startedAt: "2026-11-02T18:00:00.000Z",
      }),
    );
    expect(state.lockedQuoteId).toBe("route-quote-moped-1");
    expect(state.lockedFareAmd).toBe(900);
  });

  it("keeps the selected ride tier with its exact confirmed fare", () => {
    const state = reducer(
      undefined,
      bookingSucceeded({
        requestId: "request-locked-fare",
        status: "matching",
        quoteId: "route-quote-comfort-1",
        fareAmd: 900,
        fareTier: "comfort",
      }),
    );

    expect(state.lockedQuoteId).toBe("route-quote-comfort-1");
    expect(state.lockedFareAmd).toBe(900);
    expect(state.lockedFareTier).toBe("comfort");
  });

  it("retains the selected cargo vehicle and minimized driver navigation state", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(state, setCargoVehicleClass("medium_truck"));
    state = reducer(state, setDriverNavigationMinimized(true));

    expect(state.cargoVehicleClass).toBe("medium_truck");
    expect(state.driverNavigationMinimized).toBe(true);
  });

  it("adds, fills, reorders, and removes intermediate route stops", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(state, addRouteStop());
    state = reducer(state, addRouteStop());
    state = reducer(state, setRouteStop({
      index: 0,
      place: {
        location: { lat: 40.185, lng: 44.518 },
        description: "Opera Square",
      },
    }));
    state = reducer(state, setRouteStop({
      index: 1,
      place: {
        location: { lat: 40.188, lng: 44.519 },
        description: "Cascade",
      },
    }));
    state = reducer(state, moveRouteStop({ index: 0, direction: 1 }));

    expect(state.stops.map((stop) => stop?.description)).toEqual([
      "Cascade",
      "Opera Square",
    ]);

    state = reducer(state, removeRouteStop(0));
    expect(state.stops.map((stop) => stop?.description)).toEqual(["Opera Square"]);
  });

  it("invalidates a route quote when the service or places change", () => {
    const quote = {
      id: "quote-1",
      distanceMeters: 1200,
      durationSeconds: 420,
      fareAmd: 900,
      route: [
        { lat: 40.18, lng: 44.5 },
        { lat: 40.19, lng: 44.51 },
      ],
    };
    let state = reducer(undefined, { type: "init" });
    state = { ...state, quote, quoteStatus: "ready" };
    state = reducer(state, setService("moped"));

    expect(state.service).toBe("moped");
    expect(state.quote).toBeNull();
    expect(state.quoteStatus).toBe("idle");

    state = reducer(state, setOrigin({
      location: { lat: 40.18, lng: 44.5 },
      description: "Pickup",
    }));
    state = reducer(state, setDestination({
      location: { lat: 40.19, lng: 44.51 },
      description: "Dropoff",
    }));
    expect(state.origin?.description).toBe("Pickup");
    expect(state.destination?.description).toBe("Dropoff");
  });

  it("tracks ordered booking progress and clears terminal bookings", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      bookingSucceeded({
        requestId: "request-1",
        status: "matching",
        quoteId: "quote-test",
        fareAmd: 900,
      })
    );
    state = reducer(
      state,
      setOrigin({
        location: { lat: 40.18, lng: 44.5 },
        description: "Pickup",
      })
    );
    state = reducer(
      state,
      setDestination({
        location: { lat: 40.19, lng: 44.51 },
        description: "Dropoff",
      })
    );
    state = reducer(
      state,
      quoteSucceeded({
        id: "quote-1",
        distanceMeters: 1200,
        durationSeconds: 420,
        fareAmd: 900,
        route: [
          { lat: 40.18, lng: 44.5 },
          { lat: 40.19, lng: 44.51 },
        ],
      })
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-1",
        driver: {
          id: "driver-1",
          name: "Aram",
          vehicle: "Moped",
          rating: 4.9,
        },
        location: { lat: 40.18, lng: 44.5 },
      })
    );
    state = reducer(
      state,
      driverLocationChanged({
        requestId: "request-1",
        location: { lat: 40.181, lng: 44.501 },
      })
    );

    expect(state.driver?.name).toBe("Aram");
    expect(state.driverLocation).toEqual({ lat: 40.181, lng: 44.501 });

    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "driver_assigned",
        occurredAt: "2026-10-20T08:55:00.000Z",
      })
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "en_route",
        occurredAt: "2026-10-20T08:56:00.000Z",
      })
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "in_progress",
        occurredAt: "2026-10-20T08:57:00.000Z",
      })
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "completed",
        occurredAt: "2026-10-20T09:00:00.000Z",
      })
    );
    expect(state.requestId).toBeNull();
    expect(state.completedRequestId).toBe("request-1");
    expect(state.bookingStatus).toBe("idle");
    expect(state.history).toHaveLength(1);
    state = reducer(state, dismissCompletedRideRating());
    expect(state.completedRequestId).toBeNull();
  });

  it("ignores skipped, repeated, and post-terminal booking transitions", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      bookingSucceeded({
        requestId: "request-1",
        status: "matching",
        quoteId: "quote-test",
        fareAmd: 900,
      })
    );

    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "in_progress",
        occurredAt: "2026-10-20T08:57:00.000Z",
      })
    );
    expect(state.requestStatus).toBe("matching");
    expect(state.bookingError).toBe(
      "Received an out-of-order booking status update."
    );

    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "driver_assigned",
        occurredAt: "2026-10-20T08:58:00.000Z",
      })
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "driver_assigned",
        occurredAt: "2026-10-20T08:59:00.000Z",
      })
    );
    expect(state.requestStatus).toBe("driver_assigned");

    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "cancelled",
        occurredAt: "2026-10-20T09:00:00.000Z",
      })
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "en_route",
        occurredAt: "2026-10-20T09:01:00.000Z",
      })
    );
    expect(state.requestId).toBeNull();
    expect(state.requestStatus).toBe("cancelled");
  });

  it("ignores events from another request and driver updates without an active assignment", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      bookingSucceeded({
        requestId: "request-current",
        status: "matching",
        quoteId: "quote-test",
        fareAmd: 900,
      }),
    );

    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-stale",
        status: "driver_assigned",
        occurredAt: "2026-10-20T08:58:00.000Z",
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-stale",
        driver: {
          id: "driver-stale",
          name: "Stale driver",
          vehicle: "Car",
          rating: 5,
        },
        location: { lat: 40.18, lng: 44.5 },
      }),
    );
    state = reducer(
      state,
      driverLocationChanged({
        requestId: "request-current",
        location: { lat: 40.19, lng: 44.51 },
      }),
    );

    expect(state.requestStatus).toBe("matching");
    expect(state.driver).toBeNull();
    expect(state.driverLocation).toBeNull();
  });

  it("ignores delayed driver updates after the request becomes terminal", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      bookingSucceeded({
        requestId: "request-1",
        status: "matching",
        quoteId: "quote-test",
        fareAmd: 900,
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-1",
        driver: {
          id: "driver-1",
          name: "Aram",
          vehicle: "Moped",
          rating: 4.9,
        },
        location: { lat: 40.18, lng: 44.5 },
      }),
    );
    state = reducer(
      state,
      requestStatusChanged({
        requestId: "request-1",
        status: "cancelled",
        occurredAt: "2026-10-20T09:00:00.000Z",
      }),
    );
    const terminalState = state;

    state = reducer(
      state,
      driverLocationChanged({
        requestId: "request-1",
        location: { lat: 40.2, lng: 44.6 },
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-1",
        driver: {
          id: "driver-2",
          name: "Different driver",
          vehicle: "Car",
          rating: 4.8,
        },
        location: { lat: 40.2, lng: 44.6 },
      }),
    );

    expect(state).toEqual(terminalState);
  });

  it("keeps the original driver when a duplicate assignment names another driver", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(
      state,
      bookingSucceeded({
        requestId: "request-1",
        status: "matching",
        quoteId: "quote-test",
        fareAmd: 900,
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-1",
        driver: {
          id: "driver-1",
          name: "Aram",
          vehicle: "Moped",
          rating: 4.9,
        },
        location: { lat: 40.18, lng: 44.5 },
      }),
    );
    state = reducer(
      state,
      driverAssigned({
        requestId: "request-1",
        driver: {
          id: "driver-2",
          name: "Different driver",
          vehicle: "Car",
          rating: 4.8,
        },
        location: { lat: 40.2, lng: 44.6 },
      }),
    );

    expect(state.driver?.id).toBe("driver-1");
    expect(state.driverLocation).toEqual({ lat: 40.18, lng: 44.5 });
  });

  it("swaps pickup and drop-off atomically, reversing intermediate stops and invalidating the quote", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(state, setOrigin({
      location: { lat: 40.18, lng: 44.5 },
      description: "Pickup",
    }));
    state = reducer(state, setDestination({
      location: { lat: 40.19, lng: 44.51 },
      description: "Dropoff",
    }));
    state = reducer(state, addRouteStop());
    state = reducer(state, setRouteStop({
      index: 0,
      place: {
        location: { lat: 40.185, lng: 44.518 },
        description: "Opera",
      },
    }));
    state = { ...state, quote: { id: "q", distanceMeters: 1, durationSeconds: 1, fareAmd: 1, route: [] }, quoteStatus: "ready" as const };

    state = reducer(state, swapRouteEndpoints());

    expect(state.origin?.description).toBe("Dropoff");
    expect(state.destination?.description).toBe("Pickup");
    expect(state.stops.map((stop) => stop?.description)).toEqual(["Opera"]);
    expect(state.quote).toBeNull();
    expect(state.quoteStatus).toBe("idle");
  });

  it("adds and removes intermediate stops, invalidating the quote each time", () => {
    let state = reducer(undefined, { type: "init" });
    state = reducer(state, setOrigin({
      location: { lat: 40.18, lng: 44.5 },
      description: "Pickup",
    }));
    state = reducer(state, setDestination({
      location: { lat: 40.19, lng: 44.51 },
      description: "Dropoff",
    }));
    state = { ...state, quote: { id: "q", distanceMeters: 1, durationSeconds: 1, fareAmd: 1, route: [] }, quoteStatus: "ready" as const };

    state = reducer(state, addRouteStop());
    expect(state.stops).toEqual([null]);
    expect(state.quote).toBeNull();
    expect(state.quoteStatus).toBe("idle");

    state = reducer(state, setRouteStop({
      index: 0,
      place: { location: { lat: 40.185, lng: 44.51 }, description: "Opera" },
    }));
    expect(state.stops[0]?.description).toBe("Opera");

    state = reducer(state, addRouteStop());
    state = reducer(state, addRouteStop());
    expect(state.stops).toHaveLength(3);

    state = reducer(state, removeRouteStop(1));
    expect(state.stops).toHaveLength(2);
    expect(state.stops[0]?.description).toBe("Opera");
    expect(state.quote).toBeNull();

    // out-of-range removals are no-ops
    state = reducer(state, removeRouteStop(9));
    expect(state.stops).toHaveLength(2);
  });
});
