import AsyncStorage from "@react-native-async-storage/async-storage";
import { getRecentPlaces, rememberRecentPlace } from "../recentPlaces";

jest.mock(
  "@react-native-async-storage/async-storage",
  () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

const place = {
  location: { lat: 40.1792, lng: 44.5151 },
  description: "12 Mashtots Avenue, Yerevan",
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

it("keeps recent locations newest first and deduplicates by coordinates", async () => {
  await rememberRecentPlace("Mashtots Avenue", place);
  await rememberRecentPlace("Home", {
    location: { lat: 40.2, lng: 44.52 },
    description: "Home",
  });
  await rememberRecentPlace("Mashtots 12", place);

  await expect(getRecentPlaces()).resolves.toEqual([
    { id: "40.17920,44.51510", label: "Mashtots 12", place },
    {
      id: "40.20000,44.52000",
      label: "Home",
      place: { location: { lat: 40.2, lng: 44.52 }, description: "Home" },
    },
  ]);
});
