import { ErrorUtils } from "react-native";

import {
  installGlobalErrorHandler,
  persistErrorDiagnostic,
} from "@/services/errorHandler";

jest.mock("expo-file-system", () => {
  const write = jest.fn();
  const file = jest.fn().mockImplementation(() => ({ write }));
  return {
    File: file,
    Paths: { document: "/documents" },
    __test: { file, write },
  };
});

jest.mock("react-native", () => ({
  ErrorUtils: {
    setGlobalHandler: jest.fn(),
  },
  Platform: { OS: "ios" },
}));

const { file, write } = jest.requireMock("expo-file-system").__test as {
  file: jest.Mock;
  write: jest.Mock;
};

describe("persistErrorDiagnostic", () => {
  beforeEach(() => {
    write.mockClear();
    file.mockClear();
  });

  it("stores error and React component stacks in the app document directory", () => {
    persistErrorDiagnostic(
      new TypeError("Cannot read property"),
      false,
      "\n    in HomeScreen\n    in RootLayout",
    );

    expect(file).toHaveBeenCalledWith("/documents", "vonix-last-error.txt");
    const record = JSON.parse(write.mock.calls[0][0]) as {
      name: string;
      message: string;
      stack: string | null;
      componentStack: string | null;
      wasFatal: boolean;
    };
    expect(record).toMatchObject({
      name: "TypeError",
      message: "Cannot read property",
      componentStack: "\n    in HomeScreen\n    in RootLayout",
      wasFatal: false,
    });
    expect(record.stack).toContain("TypeError: Cannot read property");
  });
});

describe("installGlobalErrorHandler", () => {
  beforeEach(() => {
    write.mockClear();
    file.mockClear();
    delete (globalThis as unknown as { RN$handleException?: unknown }).RN$handleException;
    jest.spyOn(ErrorUtils, "setGlobalHandler");
  });

  afterEach(() => {
    delete (globalThis as unknown as { RN$handleException?: unknown }).RN$handleException;
    (ErrorUtils.setGlobalHandler as jest.Mock).mockRestore();
  });

  it("installs ErrorUtils.setGlobalHandler and RN$handleException safety net", () => {
    installGlobalErrorHandler();

    expect(ErrorUtils.setGlobalHandler).toHaveBeenCalled();
    expect(
      (globalThis as unknown as { RN$handleException?: unknown }).RN$handleException,
    ).toBeDefined();
  });

  it("RN$handleException returns true to prevent reportFatal→abort and persists the fatal error", () => {
    installGlobalErrorHandler();

    const handler = (globalThis as unknown as {
      RN$handleException?: (
        error: unknown,
        isFatal: boolean,
        reportToConsole: boolean,
      ) => boolean;
    }).RN$handleException;

    expect(handler).toBeDefined();

    const result = handler!(new Error("Native TurboModule fatal"), true, true);

    expect(result).toBe(true);

    expect(file).toHaveBeenCalledWith("/documents", "vonix-last-error.txt");
    const record = JSON.parse(write.mock.calls[write.mock.calls.length - 1][0]) as {
      name: string;
      message: string;
      wasFatal: boolean;
      componentStack: string | null;
    };
    expect(record.wasFatal).toBe(true);
    expect(record.componentStack).toBe("RN$handleException");
  });
});
