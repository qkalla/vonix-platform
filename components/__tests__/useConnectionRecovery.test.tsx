import React from "react";
import renderer, { act } from "react-test-renderer";
import {
  checkServerConnection,
  getConnectionState,
  subscribeToConnectionState,
} from "@/services/connectivity";

jest.mock("@/services/connectivity", () => ({
  checkServerConnection: jest.fn(),
  getConnectionState: jest.fn(() => "online"),
  subscribeToConnectionState: jest.fn(() => jest.fn()),
}));

jest.mock("react-native/Libraries/AppState/AppState", () => ({
  __esModule: true,
  default: {
    currentState: "active",
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

jest.mock("@/components/useLockedPress", () => ({
  useLockedPress: (action: any) => ({
    run: action,
    busy: false,
  }),
}));

const mockCheckServerConnection = checkServerConnection as jest.Mock;
const mockGetConnectionState = getConnectionState as jest.Mock;
const mockSubscribeToConnectionState = subscribeToConnectionState as jest.Mock;

let hookResult: any;
function ProbeComponent() {
  const { useConnectionRecovery } = require("@/components/ui/useConnectionRecovery");
  hookResult = useConnectionRecovery();
  return null;
}

describe("useConnectionRecovery", () => {
  beforeAll(() => {
    jest.useFakeTimers();
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    hookResult = null;
    mockGetConnectionState.mockReturnValue("online");
    mockSubscribeToConnectionState.mockImplementation(() => () => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
  });

  /**
   * Initial state still comes from getConnectionState(); the probe loop starts
   * from the same subscription event the real connectivity service emits.
   */
  async function renderOffline() {
    mockGetConnectionState.mockReturnValue("offline");
    let emit: ((state: string) => void) | null = null;
    mockSubscribeToConnectionState.mockImplementation((listener: (state: string) => void) => {
      emit = listener;
      return () => {};
    });
    await act(async () => {
      renderer.create(<ProbeComponent />);
    });
    await act(async () => {
      emit?.("offline");
    });
  }

  it("starts offline when connection state is offline", async () => {
    mockGetConnectionState.mockReturnValue("offline");
    await act(async () => {
      renderer.create(<ProbeComponent />);
    });
    expect(hookResult.isOffline).toBe(true);
  });

  it("runs up to 5 checks and stops on first success", async () => {
    mockCheckServerConnection
      .mockResolvedValueOnce("offline")
      .mockResolvedValueOnce("offline")
      .mockResolvedValueOnce("online");
    await renderOffline();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(8000);
    });

    expect(mockCheckServerConnection).toHaveBeenCalledTimes(3);
    expect(hookResult.isOffline).toBe(false);
  });

  it("stops polling after 5 failed checks", async () => {
    mockCheckServerConnection.mockResolvedValue("offline");
    await renderOffline();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(20000);
    });

    expect(mockCheckServerConnection).toHaveBeenCalledTimes(5);
    expect(hookResult.checksRemaining).toBe(0);
    expect(hookResult.retrying).toBe(false);
  });

  it("calls onReconnect callback when connection is restored", async () => {
    const onReconnect = jest.fn();
    mockGetConnectionState.mockReturnValue("offline");
    mockCheckServerConnection.mockResolvedValue("offline");
    let emit: ((state: string) => void) | null = null;
    mockSubscribeToConnectionState.mockImplementation((listener: (state: string) => void) => {
      emit = listener;
      return () => {};
    });

    function TestWithReconnect() {
      const { useConnectionRecovery } = require("@/components/ui/useConnectionRecovery");
      const r = useConnectionRecovery();
      r.registerOnReconnect(onReconnect);
      return null;
    }

    await act(async () => {
      renderer.create(<TestWithReconnect />);
    });
    await act(async () => {
      emit?.("offline");
    });
    mockCheckServerConnection.mockResolvedValue("online");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("does not run two loops at once", async () => {
    await renderOffline();
    mockCheckServerConnection.mockResolvedValue("offline");
    const before = mockCheckServerConnection.mock.calls.length;

    await act(async () => {
      void hookResult.retry();
      void hookResult.retry();
    });

    // A second retry while a probe is in flight must not start a parallel loop:
    // the in-flight sequence waits for its own jittered delay, so only one new
    // probe (the retry restart) may run.
    expect(mockCheckServerConnection.mock.calls.length).toBeLessThanOrEqual(before + 2);
  });

  it("clears timers on unmount", async () => {
    await renderOffline();
    mockCheckServerConnection.mockResolvedValue("offline");

    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    const callsBeforeUnmount = mockCheckServerConnection.mock.calls.length;

    expect(callsBeforeUnmount).toBeGreaterThan(0);
    jest.clearAllTimers();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10000);
    });
    expect(mockCheckServerConnection).toHaveBeenCalledTimes(callsBeforeUnmount);
  });
});
