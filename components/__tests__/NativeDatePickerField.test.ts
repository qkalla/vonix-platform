import {
  formatNativeDate,
  latestAdultBirthDate,
} from "../../services/nativeDatePicker";

describe("native birth date picker helpers", () => {
  it("formats picker values as a local YYYY-MM-DD calendar date", () => {
    expect(formatNativeDate(new Date(2001, 0, 9, 23, 45))).toBe("2001-01-09");
  });

  it("caps selectable birth dates at the user's eighteenth birthday", () => {
    expect(formatNativeDate(latestAdultBirthDate(new Date(2026, 9, 25)))).toBe(
      "2008-10-25",
    );
  });
});
