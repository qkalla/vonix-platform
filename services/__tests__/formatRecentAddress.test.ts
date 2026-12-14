import { formatRecentAddress } from "../formatRecentAddress";

describe("formatRecentAddress", () => {
  it("splits street/number as title and district/city as subtitle", () => {
    expect(formatRecentAddress("4th street, 12, Nor Kharberd, Armenia")).toEqual({
      title: "4th street, 12",
      subtitle: "Nor Kharberd",
    });
  });

  it("drops the country suffix", () => {
    expect(formatRecentAddress("Erebuni street, 3, Erebuni, Yerevan, Armenia")).toEqual({
      title: "Erebuni street, 3",
      subtitle: "Erebuni, Yerevan",
    });
  });

  it("drops consecutive duplicate parts case-insensitively", () => {
    expect(
      formatRecentAddress("Erebuni street, Erebuni street, 3, 3, Erebuni, Yerevan"),
    ).toEqual({
      title: "Erebuni street, 3",
      subtitle: "Erebuni, Yerevan",
    });
  });

  it("handles the dot-separated duplicate form", () => {
    expect(
      formatRecentAddress("Erebuni street, 3 · Erebuni street, 3, Erebuni, Yerevan"),
    ).toEqual({
      title: "Erebuni street, 3 · Erebuni street",
      subtitle: "3, Erebuni, Yerevan",
    });
  });

  it("falls back gracefully when there are fewer than two parts", () => {
    expect(formatRecentAddress("Yerevan")).toEqual({
      title: "Yerevan",
      subtitle: "",
    });
  });
});
