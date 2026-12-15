import { GeoJSONSource, Layer } from "@maplibre/maplibre-react-native";
import React, { useMemo } from "react";
import { useTokens } from "@/components/ui/useTokens";
import type { Coordinate } from "@/type";

export type RouteSegment = {
  coordinates: Coordinate[];
  color: string;
};

export const VonixRoute = React.memo(function VonixRoute({
  coordinates,
  segments,
  id = "vonix-route",
  color,
}: {
  coordinates: Coordinate[];
  segments?: RouteSegment[];
  id?: string;
  color?: string;
}) {
  const tokens = useTokens();
  const resolvedColor = color ?? tokens.colors.primary;
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(() => {
    if (segments && segments.length > 0) {
      return {
        type: "FeatureCollection",
        features: segments
          .filter((segment) => segment.coordinates.length >= 2)
          .map((segment) => ({
            type: "Feature" as const,
            properties: { color: segment.color },
            geometry: {
              type: "LineString" as const,
              coordinates: segment.coordinates.map(({ lng, lat }) => [
                lng,
                lat,
              ]),
            },
          })),
      };
    }
    return {
      type: "FeatureCollection",
      features:
        coordinates.length >= 2
          ? [
              {
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: coordinates.map(({ lng, lat }) => [lng, lat]),
                },
              },
            ]
          : [],
    };
  }, [coordinates, segments]);

  const colored = Boolean(segments && segments.length > 0);
  if (!colored && coordinates.length < 2) return null;
  if (colored && data.features.length === 0) return null;

  return (
    <GeoJSONSource id={`${id}-source`} data={data}>
      <Layer
        id={`${id}-casing`}
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": tokens.colors.primaryPressed,
          "line-width": 7,
        }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": colored ? ["get", "color"] : resolvedColor,
          "line-width": 4.5,
          "line-opacity": 0.98,
        }}
      />
    </GeoJSONSource>
  );
});
