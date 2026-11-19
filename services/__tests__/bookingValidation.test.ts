import { isValidBookingPlace } from "../bookingValidation";

describe("booking place validation", () => {
  it("accepts a selected address with valid coordinates", () => {
    expect(
      isValidBookingPlace({
        description: "Yerevan, Armenia",
        location: { lat: 40.1792, lng: 44.5151 },
      }),
    ).toBe(true);
  });

  it("rejects missing addresses and invalid coordinates", () => {
    expect(
      isValidBookingPlace({
        description: " ",
        location: { lat: 40.1792, lng: 44.5151 },
      }),
    ).toBe(false);
    expect(
      isValidBookingPlace({
        description: "Invalid",
        location: { lat: 91, lng: 44.5151 },
      }),
    ).toBe(false);
    expect(isValidBookingPlace(null)).toBe(false);
  });
});
