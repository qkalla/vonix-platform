jest.mock("expo-file-system", () => {
  const write = jest.fn();
  const file = jest.fn().mockImplementation(() => ({ write }));
  return {
    File: file,
    Paths: { document: "/documents" },
    __test: { file, write },
  };
});

import { persistErrorDiagnostic } from "@/services/errorHandler";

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
