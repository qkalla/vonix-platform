import { getShopVertical } from "@/constants/shopCatalog";
import { Redirect, useLocalSearchParams } from "expo-router";
import React from "react";

type LegacyRetailParams = {
  category?: string | string[];
  retailCategory?: string | string[];
  vertical?: string | string[];
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function LegacyRetailRedirect() {
  const params = useLocalSearchParams<LegacyRetailParams>();
  const category = firstParam(params.category);
  if (category === "grocery") return <Redirect href="/services/markets" />;

  const vertical = getShopVertical(
    firstParam(params.vertical) ?? firstParam(params.retailCategory) ?? "",
  );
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
  return <Redirect href="/services/shops" />;
}
