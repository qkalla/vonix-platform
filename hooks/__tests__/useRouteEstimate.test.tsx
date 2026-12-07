import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { useRouteEstimate } from "../useRouteEstimate";
import { requestRouteQuote } from "@/services/vonixApi";

let mockState: {
  vonix: {
    origin: {
      location: { lat: number; lng: number };
      description: string;
    } | null;
    destination: {
      location: { lat: number; lng: number };
      description: string;
    } | null;
    stops: null[];
    service: "taxi" | "moped" | "cargo";
    quote: unknown;
    quoteStatus: "idle" | "loading" | "ready" | "failed";
    quoteError: string | null;
  };
};

jest.mock("@/services/vonixApi", () => ({
  requestRouteQuote: jest.fn(),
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
          if (action.type === "vonix/quoteStarted") {
            mockState = {
              ...mockState,
              vonix: { ...mockState.vonix, quoteStatus: "loading" },
            };
          } else if (action.type === "vonix/quoteSucceeded") {
            mockState = {
              ...mockState,
              vonix: {
                ...mockState.vonix,
                quote: action.payload,
                quoteStatus: "ready",
              },
            };
          } else if (action.type === "vonix/quoteFailed") {
            mockState = {
              ...mockState,
              vonix: {
                ...mockState.vonix,
                quote: null,
                quoteStatus: "failed",
                quoteError:
                  typeof action.payload === "string" ? action.payload : null,
              },
            };
          }
          forceRender();
        },
        [forceRender],
      );
    },
    useSelector: (selector: (state: typeof mockState) => unknown) =>
      selector(mockState),
  };
});

function RouteEstimateProbe() {
  useRouteEstimate();
  return null;
}

function MopedRouteEstimateProbe() {
  useRouteEstimate(undefined, 0, "start", {
    packageType: "small_box",
    packageWeightKg: 2,
  });
  return null;
}

function DisabledRouteEstimateProbe() {
  useRouteEstimate(undefined, 0, "start", undefined, undefined, undefined, false);
  return null;
}

describe("useRouteEstimate", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("does not restart the route request when quote state updates", async () => {
    mockState = {
      vonix: {
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Republic Square",
        },
        destination: {
          location: { lat: 40.19, lng: 44.52 },
          description: "Cascade",
        },
        stops: [],
        service: "taxi",
        quote: null,
        quoteStatus: "idle",
        quoteError: null,
      },
    };
    jest.mocked(requestRouteQuote).mockResolvedValue({
      id: "quote-id",
      distanceMeters: 1200,
      durationSeconds: 240,
      fareAmd: 600,
      route: [
        { lat: 40.1792, lng: 44.5151 },
        { lat: 40.19, lng: 44.52 },
      ],
    });

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(RouteEstimateProbe));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(requestRouteQuote).toHaveBeenCalledTimes(1);
    expect(mockState.vonix.quoteStatus).toBe("ready");
    act(() => renderer?.unmount());
  });

  it("keeps the moped quote request stable when capacity is passed inline", async () => {
    mockState = {
      vonix: {
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Republic Square",
        },
        destination: {
          location: { lat: 40.19, lng: 44.52 },
          description: "Cascade",
        },
        stops: [],
        service: "moped",
        quote: null,
        quoteStatus: "idle",
        quoteError: null,
      },
    };
    jest.mocked(requestRouteQuote).mockResolvedValue({
      id: "moped-quote-id",
      dispatchCapacity: "moped",
      distanceMeters: 1200,
      durationSeconds: 240,
      fareAmd: 600,
      route: [
        { lat: 40.1792, lng: 44.5151 },
        { lat: 40.19, lng: 44.52 },
      ],
    });

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(MopedRouteEstimateProbe),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(requestRouteQuote).toHaveBeenCalledTimes(1);
    expect(mockState.vonix.quoteStatus).toBe("ready");
    act(() => renderer?.unmount());
  });

  it("does not refresh an active trip quote", async () => {
    mockState = {
      vonix: {
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Republic Square",
        },
        destination: {
          location: { lat: 40.19, lng: 44.52 },
          description: "Cascade",
        },
        stops: [],
        service: "taxi",
        quote: { id: "locked-quote", fareAmd: 900 },
        quoteStatus: "ready",
        quoteError: null,
      },
    };

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DisabledRouteEstimateProbe),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(requestRouteQuote).not.toHaveBeenCalled();
    expect(mockState.vonix.quoteStatus).toBe("ready");
    expect(mockState.vonix.quote).toEqual({
      id: "locked-quote",
      fareAmd: 900,
    });
    act(() => renderer?.unmount());
  });

  it("fails cleanly without requesting a route for identical pickup and drop-off", async () => {
    mockState = {
      vonix: {
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Republic Square",
        },
        destination: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Republic Square",
        },
        stops: [],
        service: "taxi",
        quote: null,
        quoteStatus: "idle",
        quoteError: null,
      },
    };

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(RouteEstimateProbe));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(requestRouteQuote).not.toHaveBeenCalled();
    expect(mockState.vonix.quoteStatus).toBe("failed");
    expect(mockState.vonix.quoteError).toBe(
      "Route waypoints must be different locations.",
    );
    act(() => renderer?.unmount());
  });
});
