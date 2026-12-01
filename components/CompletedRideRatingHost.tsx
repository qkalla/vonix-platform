import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import { dismissCompletedRideRating, selectBooking } from "@/store/vonixSlices";
import { TripRatingSheet } from "@/components/TripRatingSheet";
import { flushPendingRideReviews } from "@/services/pendingRideReviews";

/**
 * Presents the post-ride summary & rating sheet the moment a ride reaches
 * `completed`, regardless of which screen the rider is on. The rider only
 * returns to the main flow after submitting or skipping.
 */
export function CompletedRideRatingHost() {
  const dispatch = useDispatch<AppDispatch>();
  const booking = useSelector(selectBooking);
  const completedRequestId = booking.completedRequestId;

  useEffect(() => {
    void flushPendingRideReviews().catch((cause: unknown) => {
      console.error("Could not flush pending ride reviews.", cause);
    });
  }, []);

  if (!completedRequestId) return null;
  return (
    <TripRatingSheet
      key={completedRequestId}
      requestId={completedRequestId}
      summary={booking.completedTrip}
      visible
      onDismiss={() => dispatch(dismissCompletedRideRating())}
    />
  );
}
