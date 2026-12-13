import { addressReducer, createAddressState } from "../addressState";

function place(
  lat: number,
  lng: number,
  description: string,
): { location: { lat: number; lng: number }; description: string } {
  return { location: { lat, lng }, description };
}

describe("address reducer", () => {
  it("sets a manual pickup and preserves it against a later GPS update", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_MANUAL",
      target: "pickup",
      payload: place(40.1776, 44.5126, "Republic Square, Yerevan"),
    });
    state = addressReducer(state, {
      type: "SET_GPS",
      target: "pickup",
      payload: place(40.2, 44.6, "GPS resolved"),
    });
    expect(state.pickup?.description).toBe("Republic Square, Yerevan");
    expect(state.pickup?.source).toBe("manual");
  });

  it("GPS never overwrites manual", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_MANUAL",
      target: "dropoff",
      payload: place(40.1776, 44.5126, "Republic Square, Yerevan"),
    });
    state = addressReducer(state, {
      type: "SET_GPS",
      target: "dropoff",
      payload: place(40.2, 44.6, "GPS resolved"),
    });
    expect(state.dropoff?.description).toBe("Republic Square, Yerevan");
    expect(state.dropoff?.source).toBe("manual");
  });

  it("pin overwrites gps but not manual, honoring monotonic requestId", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_PIN",
      target: "pickup",
      payload: { coordinate: { lat: 40.1776, lng: 44.5126 }, requestId: 1 },
    });
    expect(state.pickup?.source).toBe("pin");
    expect(state.pickup?.requestId).toBe(1);

    state = addressReducer(state, {
      type: "SET_PIN",
      target: "pickup",
      payload: { coordinate: { lat: 40.18, lng: 44.51 }, requestId: 2 },
    });
    expect(state.pickup?.requestId).toBe(2);

    state = addressReducer(state, {
      type: "SET_PIN",
      target: "pickup",
      payload: { coordinate: { lat: 40.19, lng: 44.52 }, requestId: 1 },
    });
    expect(state.pickup?.requestId).toBe(2);
    expect(state.pickup?.description).toBe("");
  });

  it("out-of-order geocode responses do not clobber a newer request", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_PIN",
      target: "dropoff",
      payload: { coordinate: { lat: 40.18, lng: 44.51 }, requestId: 2 },
    });
    state = addressReducer(state, {
      type: "GEOCODE_RESULT",
      target: "dropoff",
      payload: { requestId: 1, description: "Old Street, Yerevan" },
    });
    expect(state.dropoff?.description).toBe("");

    state = addressReducer(state, {
      type: "GEOCODE_RESULT",
      target: "dropoff",
      payload: { requestId: 2, description: "New Street, Yerevan" },
    });
    expect(state.dropoff?.description).toBe("New Street, Yerevan");
  });

  it("empty geocode does not clear a street address", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_MANUAL",
      target: "pickup",
      payload: place(40.1776, 44.5126, "Republic Square, Yerevan"),
    });
    state = addressReducer(state, {
      type: "SET_PIN",
      target: "pickup",
      payload: { coordinate: { lat: 40.18, lng: 44.51 }, requestId: 3 },
    });
    state = addressReducer(state, {
      type: "GEOCODE_RESULT",
      target: "pickup",
      payload: { requestId: 3, description: null },
    });
    expect(state.pickup?.description).toBe("Republic Square, Yerevan");
    expect(state.pickup?.source).toBe("manual");
  });

  it("never replaces a street address with generic Yerevan, Armenia", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_MANUAL",
      target: "dropoff",
      payload: place(40.1776, 44.5126, "Republic Square, Yerevan"),
    });
    state = addressReducer(state, {
      type: "SET_PIN",
      target: "dropoff",
      payload: { coordinate: { lat: 40.18, lng: 44.51 }, requestId: 4 },
    });
    state = addressReducer(state, {
      type: "GEOCODE_RESULT",
      target: "dropoff",
      payload: { requestId: 4, description: "Yerevan, Armenia" },
    });
    expect(state.dropoff?.description).toBe("Republic Square, Yerevan");
  });

  it("gps initial value is overwritten by manual", () => {
    let state = createAddressState();
    state = addressReducer(state, {
      type: "SET_GPS",
      target: "pickup",
      payload: place(40.2, 44.6, "GPS resolved"),
    });
    expect(state.pickup?.source).toBe("gps");
    state = addressReducer(state, {
      type: "SET_MANUAL",
      target: "pickup",
      payload: place(40.1776, 44.5126, "Republic Square, Yerevan"),
    });
    expect(state.pickup?.source).toBe("manual");
  });
});
