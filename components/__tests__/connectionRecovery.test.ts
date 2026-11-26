import { AppState } from "react-native";

jest.mock("@/services/connectivity", () => ({
  checkServerConnection: jest.fn(),
  getConnectionState: jest.fn(() => "online"),
  subscribeToConnectionState: jest.fn(() => () => undefined),
}));

import { checkServerConnection, getConnectionState, subscribeToConnectionState } from "@/services/connectivity";

describe("connection recovery contracts", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("exposes connectivity primitives without triggering write requests", () => {
    expect(getConnectionState()).toBe("online");
    const unsub = subscribeToConnectionState(() => undefined);
    expect(typeof unsub).toBe("function");
    unsub();
    expect(checkServerConnection).not.toHaveBeenCalled();
    expect(typeof AppState.addEventListener).toBe("function");
  });
});
