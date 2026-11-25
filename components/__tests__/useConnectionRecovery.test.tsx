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

jest.mock("@/components/ui/useTokens", () => ({
  useTokens: () => ({
    colors: { divider: "#E8ECF2", surface: "#FFFFFF", surfaceMuted: "#F3F6FA", text: "#0F172A", textMuted: "#4E5D73" },
    radii: { button: 12 },
  }),
}));

jest.mock("@/components/useLockedPress", () => ({
  useLockedPress: (action: any) => ({
    run: action,
    busy: false,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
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
  beforeEach(() => {
    jest.clearAllMocks();
    hookResult = null;
    mockGetConnectionState.mockReturnValue("online");
    mockSubscribeToConnectionState.mockImplementation(() => () => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
  });

  it("starts offline when connection state is offline", () => {
    mockGetConnectionState.mockReturnValue("offline");
    renderer.create(<ProbeComponent />);
    expect(hookResult.isOffline).toBe(true);
  });

  it("runs up to 5 checks and stops on first success", async () => {
    mockGetConnectionState.mockReturnValue("offline");
    mockCheckServerConnection
      .mockResolvedValueOnce("offline")
      .mockResolvedValueOnce("offline")
      .mockResolvedValueOnce("online");

    renderer.create(<ProbeComponent />);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(mockCheckServerConnection).toHaveBeenCalledTimes(3);
    expect(hookResult.isOffline).toBe(false);
  });

  it("stops polling after 5 failed checks", async () => {
    mockGetConnectionState.mockReturnValue("offline");
    mockCheckServerConnection.mockResolvedValue("offline");

    renderer.create(<ProbeComponent />);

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
    mockCheckServerConnection.mockResolvedValue("online");

    function TestWithReconnect() {
      const { useConnectionRecovery } = require("@/components/ui/useConnectionRecovery");
      const r = useConnectionRecovery();
      r.registerOnReconnect(onReconnect);
      return null;
    }

    renderer.create(<TestWithReconnect />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it("does not run two loops at once", async () => {
    mockGetConnectionState.mockReturnValue("offline");
    mockCheckServerConnection.mockResolvedValue("offline");

    renderer.create(<ProbeComponent />);

    await act(async () => {
      void hookResult.retry();
      void hookResult.retry();
    });

    expect(mockCheckServerConnection).toHaveBeenCalledTimes(1);
  });

  it("clears timers on unmount", () => {
    mockGetConnectionState.mockReturnValue("offline");
    mockCheckServerConnection.mockResolvedValue("offline");

    const tree = renderer.create(<ProbeComponent />);
    tree.unmount();

    jest.advanceTimersByTime(10000);
    expect(mockCheckServerConnection).toHaveBeenCalledTimes(1);
  });
});
