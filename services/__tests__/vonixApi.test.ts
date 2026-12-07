import { api } from "@/services/api";
import { getBookingStatus, parseAvailableVehicles } from "../vonixApi";

jest.mock("@/services/api", () => ({
  ApiError: class ApiError extends Error {},
  api: { get: jest.fn() },
  clearApiAccessToken: jest.fn(),
  getApiAccessToken: jest.fn(),
  setApiAccessToken: jest.fn(),
  registerGuestSessionRecovery: jest.fn(),
}));

afterEach(() => {
  jest.clearAllMocks();
});

const option = {
  id: "vehicle-1",
  driverName: "Driver name",
  driverPhotoUrl: "https://cdn.vonix.am/drivers/vehicle-1.jpg",
  smoothRidePercent: 98,
  vehicle: "Toyota Prius",
  etaMinutes: 4,
  fareAmd: 1800,
};

describe("available vehicle contract", () => {
  it("parses validated server-provided vehicle options", () => {
    expect(parseAvailableVehicles({ options: [option] })).toEqual([option]);
  });

  it("allows driver options when no verified profile photo is available", () => {
    const { driverPhotoUrl: _driverPhotoUrl, ...optionWithoutPhoto } = option;
    expect(parseAvailableVehicles({ options: [optionWithoutPhoto] })).toEqual([
      optionWithoutPhoto,
    ]);
  });

  describe("booking status request deduplication", () => {
    it("shares an in-flight status request for the same order", async () => {
      let resolveRequest!: (value: unknown) => void;
      jest.mocked(api.get).mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve;
        }) as ReturnType<typeof api.get>,
      );

      const first = getBookingStatus("ord_123");
      const second = getBookingStatus("ord_123");
      expect(api.get).toHaveBeenCalledTimes(1);

      resolveRequest({ order: { status: "REQUESTED", driver: null } });
      await expect(Promise.all([first, second])).resolves.toEqual([
        { status: "matching", driver: null, location: null },
        { status: "matching", driver: null, location: null },
      ]);
    });

    it("hydrates assigned driver details and coordinates after acceptance", async () => {
      jest.mocked(api.get).mockResolvedValue({
        order: {
          status: "ACCEPTED",
          driver: {
            userId: "usr_driver",
            vehicleType: "CAR",
            vehicleMake: "Toyota",
            vehicleModel: "Prius",
            serviceTier: "START",
            vehicleRegistration: "ԱՄ 123 Ա",
            latitude: 40.1792,
            longitude: 44.5151,
            rating: 4.9,
            user: { firstName: "Ani", lastName: "Driver" },
          },
        },
      } as Awaited<ReturnType<typeof api.get>>);

      await expect(getBookingStatus("ord_accepted")).resolves.toEqual({
        status: "driver_assigned",
        driver: {
          id: "usr_driver",
          name: "Ani Driver",
          phone: null,
          vehicle: "Toyota Prius · ԱՄ 123 Ա",
          vehicleRegistration: "ԱՄ 123 Ա",
          vehicleMakeModel: null,
          vehicleColor: null,
          plateNumber: "ԱՄ 123 Ա",
          rating: 4.9,
          serviceTier: "START",
        },
        location: { lat: 40.1792, lng: 44.5151 },
      });
    });

    it("allows an acceptance event to bypass an older in-flight status read", async () => {
      let resolveInitial!: (value: unknown) => void;
      jest.mocked(api.get)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveInitial = resolve;
          }) as ReturnType<typeof api.get>,
        )
        .mockResolvedValueOnce({
          order: {
            status: "ACCEPTED",
            driver: {
              userId: "usr_driver",
              vehicleType: "CAR",
              serviceTier: "START",
              vehicleRegistration: null,
              latitude: 40.1792,
              longitude: 44.5151,
              rating: 4.9,
              user: { firstName: "Ani", lastName: "Driver" },
            },
          },
        } as Awaited<ReturnType<typeof api.get>>);

      const staleRead = getBookingStatus("ord-fresh");
      const acceptedRead = getBookingStatus("ord-fresh", { fresh: true });

      expect(api.get).toHaveBeenCalledTimes(2);
      resolveInitial({ order: { status: "SEARCHING_DRIVER", driver: null } });
      await expect(staleRead).resolves.toMatchObject({ status: "matching" });
      await expect(acceptedRead).resolves.toMatchObject({
        status: "driver_assigned",
        driver: { name: "Ani Driver" },
        location: { lat: 40.1792, lng: 44.5151 },
      });
    });

    it("normalizes FINDING and EN_ROUTE lifecycle aliases", async () => {
      jest.mocked(api.get)
        .mockResolvedValueOnce({
          order: { status: "FINDING", driver: null },
        } as Awaited<ReturnType<typeof api.get>>)
        .mockResolvedValueOnce({
          order: { status: "EN_ROUTE", driver: null },
        } as Awaited<ReturnType<typeof api.get>>);

      await expect(getBookingStatus("ord-finding")).resolves.toMatchObject({
        status: "matching",
      });
      await expect(getBookingStatus("ord-en-route")).resolves.toMatchObject({
        status: "en_route",
      });
    });
  });

  it("rejects malformed driver photo URLs with a contract error", () => {
    expect(() =>
      parseAvailableVehicles({
        options: [{ ...option, driverPhotoUrl: "not-a-url" }],
      }),
    ).toThrow("Vonix API returned an invalid driver photo URL.");
  });

  it("rejects non-HTTPS images and invalid metrics", () => {
    expect(() =>
      parseAvailableVehicles({
        options: [{ ...option, driverPhotoUrl: "http://cdn.vonix.am/photo.jpg" }],
      }),
    ).toThrow("Vonix API returned an invalid vehicle option.");

    expect(() =>
      parseAvailableVehicles({
        options: [{ ...option, smoothRidePercent: 101 }],
      }),
    ).toThrow("Vonix API returned an invalid vehicle option.");
  });

  it("accepts a vetted vehicle photo and rejects insecure image URLs", () => {
    expect(
      parseAvailableVehicles({
        options: [
          {
            ...option,
            vehiclePhotoUrl: "https://cdn.vonix.am/fleet/camry.jpg",
          },
        ],
      })[0]?.vehiclePhotoUrl,
    ).toBe("https://cdn.vonix.am/fleet/camry.jpg");

    expect(() =>
      parseAvailableVehicles({
        options: [
          { ...option, vehiclePhotoUrl: "http://cdn.vonix.am/camry.jpg" },
        ],
      }),
    ).toThrow("Vonix API returned an invalid vehicle photo URL.");
  });
});
