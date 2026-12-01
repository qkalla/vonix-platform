import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { TripRatingSheet } from "@/components/TripRatingSheet";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  dismissCompletedRideRating,
  selectBooking,
} from "@/store/vonixSlices";

export default function RateScreen() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const booking = useSelector(selectBooking);
  const params = useLocalSearchParams<{ orderId?: string; stars?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : "";
  const stars = Number(params.stars);
  const initialRating = Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : undefined;
  const [ready, setReady] = useState(false);

  // When a completed booking exists the global CompletedRideRatingHost already
  // presents the sheet — this route only exists for deep links / banner taps.
  const handledByHost = booking.completedRequestId !== null;

  useEffect(() => {
    if (handledByHost || !orderId) {
      router.replace("/(tabs)");
      return;
    }
    setReady(true);
  }, [handledByHost, orderId, router]);

  if (!ready || handledByHost) return null;
  return (
    <TripRatingSheet
      requestId={orderId}
      visible
      initialRating={initialRating}
      onDismiss={() => {
        dispatch(dismissCompletedRideRating());
        if (router.canGoBack()) router.back();
        else router.replace("/(tabs)");
      }}
    />
  );
}
