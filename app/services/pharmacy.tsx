import { Redirect } from "expo-router";
import React from "react";

/**
 * Pharmacy lives in the retail catalog. This route keeps old deep links and the
 * Home tile working by redirecting into the pharmacy vertical.
 */
export default function PharmacyRoute() {
  return (
    <Redirect
      href={{
        pathname: "/services/retail",
        params: { vertical: "pharmacy" },
      }}
    />
  );
}
