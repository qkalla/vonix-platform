import {
  isValidE164Phone,
  normalizePhoneInput,
  requireE164Phone,
} from "../phoneNumber";

describe("international phone number input", () => {
  it("keeps only a leading plus and phone digits while editing", () => {
    expect(normalizePhoneInput("+1 (415) 555-0101")).toBe("+14155550101");
    expect(normalizePhoneInput("374 99 123 456")).toBe("+37499123456");
    expect(normalizePhoneInput("00 213 555 123 456")).toBe("+213555123456");
    expect(normalizePhoneInput("")).toBe("");
  });

  it("accepts E.164 numbers across country codes", () => {
    expect(isValidE164Phone("+37499123456")).toBe(true);
    expect(isValidE164Phone("+213555123456")).toBe(true);
    expect(isValidE164Phone("+14155550101")).toBe(true);
    expect(isValidE164Phone("+012345678")).toBe(false);
    expect(isValidE164Phone("+1234567")).toBe(false);
    expect(isValidE164Phone("+1234567890123456")).toBe(false);
  });

  it("rejects invalid values before request payloads are built", () => {
    expect(() => requireE164Phone("not a number")).toThrow(
      "Enter a valid international phone number in E.164 format.",
    );
    expect(requireE164Phone(" +213 (555) 123-456 ")).toBe("+213555123456");
  });
});
