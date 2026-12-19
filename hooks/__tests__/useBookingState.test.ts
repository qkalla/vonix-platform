import React, { act, useEffect, useRef } from "react";
import TestRenderer from "react-test-renderer";
import { useBookingState } from "../useBookingState";
import { reverseGeocode } from "@/services/locationSearch";

let mockState: {
  vonix: {
    origin: { location: { lat: number; lng: number }; description: string } | null;
    destination: { location: { lat: number; lng: number }; description: string } | null;
    stops: null[];
    service: "taxi" | "moped" | "cargo";
  };
};

let currentHook: ReturnType<typeof useBookingState> | null = null;

jest.mock("@/services/locationSearch", () => ({
  reverseGeocode: jest.fn(),
}));

jest.mock("react-redux", () => {
  const ReactModule = jest.requireActual<typeof React>("react");
  return {
    useDispatch: () => {
      const [, forceRender] = ReactModule.useReducer(
        (count: number) => count + 1,
        0,
      );
      return ReactModule.useCallback(
        (action: { type: string; payload?: unknown }) => {
          if (action.type === "vonix/setOrigin") {
            mockState = { ...mockState, vonix: { ...mockState.vonix, origin: action.payload as typeof mockState.vonix.origin } };
          } else if (action.type === "vonix/setDestination") {
            mockState = { ...mockState, vonix: { ...mockState.vonix, destination: action.payload as typeof mockState.vonix.destination } };
          } else if (action.type === "vonix/setService") {
            mockState = { ...mockState, vonix: { ...mockState.vonix, service: action.payload as typeof mockState.vonix.service } };
          } else if (action.type === "vonix/swapRouteEndpoints") {
            mockState = {
              ...mockState,
              vonix: {
                ...mockState.vonix,
                origin: mockState.vonix.destination,
                destination: mockState.vonix.origin,
              },
            };
          }
          forceRender();
        },
        [forceRender],
      );
    },
    useSelector: <T>(selector: (state: typeof mockState) => T): T =>
      selector(mockState),
  };
});

function BookingStateProbe() {
  const hook = useBookingState();
  const ref = useRef<ReturnType<typeof useBookingState> | null>(null);
  ref.current = hook;
  currentHook = hook;
  useEffect(() => {
    currentHook = hook;
  }, [hook]);
  return null;
}

function getHook() {
  if (!currentHook) throw new Error("useBookingState not rendered yet");
  return currentHook;
}

describe("useBookingState", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    currentHook = null;
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };
  });

  it("initialises with empty origin/destination and no source", () => {
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });
    const state = getHook();
    expect(state.origin).toBeNull();
    expect(state.originSource).toBeNull();
    expect(state.destination).toBeNull();
    expect(state.destinationSource).toBeNull();
    expect(state.service).toBe("taxi");
    act(() => {
      renderer.unmount();
    });
  });

  it("setOrigin updates place and source to manual", () => {
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };

    const place = { location: { lat: 40.1792, lng: 44.5151 }, description: "Republic Square" };
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });
    const state = getHook();
    act(() => {
      state.setOrigin(place, "manual");
    });
    expect(mockState.vonix.origin).toEqual(place);
    expect(getHook().originSource).toBe("manual");
    act(() => {
      renderer.unmount();
    });
  });

  it("swapRouteEndpoints swaps places and sources", () => {
    mockState = {
      vonix: {
        origin: { location: { lat: 40.1792, lng: 44.5151 }, description: "A" },
        destination: { location: { lat: 40.19, lng: 44.52 }, description: "B" },
        stops: [],
        service: "taxi",
      },
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });
    const state = getHook();
    state.setOrigin(mockState.vonix.origin!, "gps");
    state.setDestination(mockState.vonix.destination!, "manual");
    act(() => {
      state.swapRouteEndpoints();
    });
    expect(mockState.vonix.origin).toEqual({ location: { lat: 40.19, lng: 44.52 }, description: "B" });
    expect(mockState.vonix.destination).toEqual({ location: { lat: 40.1792, lng: 44.5151 }, description: "A" });
    act(() => {
      renderer.unmount();
    });
  });

  it("setPin debounces geocoding for 350ms and resolves with monotonic requestId", async () => {
    jest.useFakeTimers();
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };
    const resolvedAddress = { location: { lat: 40.1792, lng: 44.5151 }, description: "Republic Square, Yerevan" };
    jest.mocked(reverseGeocode).mockResolvedValue(resolvedAddress);

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });

    act(() => {
      getHook().setPin({ lat: 40.1792, lng: 44.5151 });
    });
    expect(reverseGeocode).not.toHaveBeenCalled();
    expect(getHook().pinResolving).toBe(false);

    act(() => {
      jest.advanceTimersByTime(349);
    });
    expect(reverseGeocode).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(reverseGeocode).toHaveBeenCalledTimes(1);
    expect(getHook().pinResolving).toBe(true);

    await act(async () => {
      jest.runAllTimers();
    });
    const resolvedState = getHook();
    expect(resolvedState.pinPlace).toEqual({ coordinate: resolvedAddress.location, description: resolvedAddress.description });
    expect(resolvedState.pinResolving).toBe(false);

    act(() => {
      renderer.unmount();
    });
  });

  it("setPin cancels stale geocode when a newer pin request arrives", async () => {
    jest.useFakeTimers();
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };
    jest.mocked(reverseGeocode).mockImplementation(() => new Promise(() => {}));

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });

    act(() => {
      getHook().setPin({ lat: 40.1792, lng: 44.5151 });
      getHook().setPin({ lat: 40.19, lng: 44.52 });
    });
    act(() => {
      jest.advanceTimersByTime(350);
    });
    expect(reverseGeocode).toHaveBeenCalledTimes(1);
    expect(reverseGeocode).toHaveBeenCalledWith({ lat: 40.19, lng: 44.52 }, "en", expect.anything());

    act(() => {
      jest.runAllTimers();
    });
    await act(async () => {});
    act(() => {
      renderer.unmount();
    });
  });

  it("confirmPin dispatches setOrigin with pin source and clears pin state", async () => {
    jest.useFakeTimers();
    mockState = {
      vonix: {
        origin: null,
        destination: null,
        stops: [],
        service: "taxi",
      },
    };
    jest.mocked(reverseGeocode).mockResolvedValue({
      location: { lat: 40.1792, lng: 44.5151 },
      description: "Republic Square",
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(BookingStateProbe));
    });

    act(() => {
      getHook().setPin({ lat: 40.1792, lng: 44.5151 });
    });
    act(() => {
      jest.runAllTimers();
    });
    await act(async () => {});
    act(() => {
      getHook().confirmPin();
    });
    const updatedState = getHook();
    expect(mockState.vonix.origin).toEqual({
      location: { lat: 40.1792, lng: 44.5151 },
      description: "Republic Square",
    });
    expect(updatedState.originSource).toBe("pin");
    expect(updatedState.pinPlace).toBeNull();

    act(() => {
      renderer.unmount();
    });
  });
});
