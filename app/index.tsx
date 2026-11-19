import { Redirect } from "expo-router";
import React from "react";
import { APP_VARIANT } from "@/services/appVariant";
import { useSelector } from "react-redux";
import { selectBooking } from "@/store/vonixSlices";

export default function AppEntry() {
  const booking = useSelector(selectBooking);
  if (APP_VARIANT === "business") return <Redirect href="/driver" />;
  return <Redirect href={booking.requestId ? "/map" : "/(tabs)"} />;
}
