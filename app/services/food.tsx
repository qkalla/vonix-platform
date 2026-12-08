import { Redirect } from "expo-router";
import React from "react";
import { useLocalSearchParams } from "expo-router";
import { getShopVertical } from "@/constants/shopCatalog";

type LegacyFoodParams = {
  category?: string | string[];
  hub?: string | string[];
  retailCategory?: string | string[];
  merchantId?: string | string[];
  store?: string | string[];
  subcategory?: string | string[];
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function safeId(value: string | undefined): string | undefined {
  return value && /^[a-zA-Z0-9._-]{1,128}$/.test(value) ? value : undefined;
}

/** Legacy deep links now resolve to the canonical vertical/store routes. */
export default function LegacyFoodRedirect() {
  const params = useLocalSearchParams<LegacyFoodParams>();
  const storeId = safeId(firstParam(params.store) ?? firstParam(params.merchantId));
  if (storeId) {
    return (
      <Redirect
        href={{ pathname: "/store/[id]", params: { id: storeId } } as never}
      />
    );
  }

  const retailCategory = firstParam(params.retailCategory);
  const vertical = retailCategory ? getShopVertical(retailCategory) : undefined;
  if (vertical) {
    return (
      <Redirect
        href={{
          pathname: "/services/shops/[vertical]",
          params: { vertical: vertical.id },
        } as never}
      />
    );
  }

  const category = firstParam(params.category);
  const hub = firstParam(params.hub);
  if (category === "grocery" || hub === "grocery" || hub === "market") {
    return <Redirect href="/services/markets" />;
  }
  if (hub === "shop" || hub === "retail") {
    return <Redirect href="/services/shops" />;
  }
  return <Redirect href="/services/restaurants" />;
}
