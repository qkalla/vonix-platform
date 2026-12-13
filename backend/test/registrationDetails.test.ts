import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseRegistrationDetails,
  synthesizeRegistrationDetails,
} from "../src/registrationDetails.js";

test("parseRegistrationDetails never throws on a null payload", () => {
  assert.deepEqual(parseRegistrationDetails(null), {
    details: {},
    hadUnreadablePayload: false,
  });
  assert.deepEqual(parseRegistrationDetails(undefined), {
    details: {},
    hadUnreadablePayload: false,
  });
});

test("parseRegistrationDetails degrades an undecryptable payload to {}", () => {
  const parsed = parseRegistrationDetails("not-a-valid-ciphertext");
  assert.deepEqual(parsed.details, {});
  assert.equal(parsed.hadUnreadablePayload, true);
});

test("synthesizeRegistrationDetails builds a merchant object from columns", () => {
  const details = synthesizeRegistrationDetails({
    roles: [],
    firstName: "Ani",
    lastName: "Petrosyan",
    phone: "+37499111222",
    email: "ani@example.com",
    merchant: {
      id: "m1",
      businessName: "Ani Bakery",
      category: "FOOD",
      address: "Mashtots 12, Yerevan",
      latitude: "40.1792",
      longitude: "44.5151",
    },
    driver: null,
    fleet: null,
  });
  assert.equal(details.businessName, "Ani Bakery");
  assert.equal(details.businessAddress, "Mashtots 12, Yerevan");
  assert.equal(details.category, "FOOD");
  assert.equal(details.latitude, 40.1792);
  assert.equal(details.longitude, 44.5151);
  assert.equal(details.ownerName, "Ani Petrosyan");
});

test("synthesizeRegistrationDetails builds a driver object from columns", () => {
  const details = synthesizeRegistrationDetails({
    roles: [],
    firstName: "Davit",
    lastName: "Sargsyan",
    merchant: null,
    driver: {
      id: "d1",
      vehicleType: "CAR",
      vehicleMake: "Toyota",
      vehicleModel: "Prius",
      vehicleColor: "White",
      vehicleRegistration: "AB123CD",
    },
    fleet: null,
  });
  assert.equal(details.vehicleType, "CAR");
  assert.equal(details.vehicleMakeModel, "Toyota Prius");
  assert.equal(details.plateNumber, "AB123CD");
  assert.equal(details.vehicleColor, "White");
});

test("synthesizeRegistrationDetails drops undefined keys (clean JSON)", () => {
  const details = synthesizeRegistrationDetails({
    roles: [],
    merchant: {
      id: "m2",
      businessName: null,
      category: null,
      address: null,
      latitude: null,
      longitude: null,
    },
    driver: null,
    fleet: null,
  });
  assert.equal(Object.values(details).includes(undefined), false);
});
