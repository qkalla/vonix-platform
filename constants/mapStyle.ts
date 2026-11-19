import type { StyleSpecification } from "@maplibre/maplibre-react-native";
import type { ExpressionSpecification, FilterSpecification } from "@maplibre/maplibre-gl-style-spec";

const asExpr = (value: unknown): ExpressionSpecification =>
  value as ExpressionSpecification;

// CARTO basemaps API key (public basemap key — safe to embed in client
// bundles; override via EXPO_PUBLIC_CARTO_API_KEY if rotated).
const CARTO_API_KEY =
  process.env.EXPO_PUBLIC_CARTO_API_KEY?.trim() ||
  "eyJhbGciOiJIUzI1NiJ9.eyJhIjoiYWNfZzI5b3g5dDAiLCJqdGk6IjVmOWMxODYwNWYwNWM0YzRmM2JkNzA4NjdjY2M4ZjM4In0.2qRDEng1soyQa9ydB0fJFLmDZIWaDyYUFjOwEM-xPbk";
const CARTO_TILESET_VERSION = "20261026-01";
const cartoTilesUrl = `https://tiles.basemaps.cartocdn.com/v/${CARTO_TILESET_VERSION}/vectortiles/carto.streets/v2/{z}/{x}/{y}.mvt?key=${CARTO_API_KEY}`;
const cartoAttribution = "© OpenStreetMap contributors · © CARTO";
const fontStack = ["Noto Sans Regular"];
type MapLanguage = "en" | "ru" | "hy" | "fr";

// Protomaps name model: `name` holds the local-script name (Armenian for AM),
// `name:xx` holds per-language exonyms. `name:hy` does not exist, so the
// Armenian UI naturally falls back to the local `name`.
function localizedName(language: MapLanguage): ExpressionSpecification {
  return (language === "hy"
    ? ["coalesce", ["get", "name"], ["get", "name:en"]]
    : ["coalesce", ["get", `name:${language}`], ["get", "name:en"], ["get", "name"]]
  ) as ExpressionSpecification;
}

const PARK_KINDS = [
  "literal",
  [
    "grass", "garden", "park", "playground", "pitch", "wood", "grassland",
    "scrub", "meadow", "forest", "nature_reserve", "national_park", "wetland",
  ],
];
const URBAN_LANDUSE_KINDS = [
  "literal",
  [
    "residential", "commercial", "industrial", "school", "hospital",
    "university", "kindergarten", "cemetery", "aerodrome", "airfield",
    "railway", "military", "pedestrian", "farmland", "other",
  ],
];

const ROAD_KINDS = ["literal", ["major_road", "minor_road", "path"]];

const POI_HEALTH = [
  "literal",
  ["hospital", "clinic", "doctors", "pharmacy", "chemist", "dentist"],
];
const POI_TRANSIT = [
  "literal",
  ["bus_stop", "station", "subway", "train_station", "tram_stop", "taxi", "parking", "fuel"],
];
const POI_FOOD_RETAIL = [
  "literal",
  [
    "supermarket", "convenience", "greengrocer", "butcher", "bakery", "deli",
    "dairy", "seafood", "confectionery", "pastry", "spices", "nuts", "tea",
    "coffee", "beverages", "alcohol", "wine", "fast_food", "restaurant",
    "cafe", "bar", "pub", "food_court", "ice_cream", "variety_store",
    "marketplace", "shop", "store", "mall", "department_store",
  ],
];
const POI_ALL = [
  "literal",
  [
    ...POI_HEALTH[1],
    ...POI_TRANSIT[1],
    ...POI_FOOD_RETAIL[1],
    "school", "university", "kindergarten", "library", "museum", "theatre",
    "cinema", "arts_centre", "gallery", "hotel", "hostel", "bank", "atm",
    "post_office", "police", "park", "playground", "stadium", "attraction",
    "place_of_worship",
  ],
];

export function createVonixMapStyle(
  darkMode: boolean,
  language: MapLanguage = "hy",
): StyleSpecification {
  const land = darkMode ? "#0A0A0A" : "#F3F5F8";
  const road = darkMode ? "#202020" : "#FFFFFF";
  const roadOutline = darkMode ? "#353535" : "#BFC8D4";
  const text = darkMode ? "#F5F5F5" : "#202B3A";
  const mutedText = darkMode ? "#B8B8B8" : "#465568";
  const park = darkMode ? "#14231B" : "#D6E8D5";
  const building = darkMode ? "#171717" : "#D5DBE3";

  return {
    version: 8,
    name: "Vonix Yerevan",
    glyphs: `https://tiles.basemaps.cartocdn.com/v/${CARTO_TILESET_VERSION}/fonts/{fontstack}/{range}.pbf?key=${CARTO_API_KEY}`,
    sources: {
      carto: {
        type: "vector",
        tiles: [cartoTilesUrl],
        minzoom: 0,
        maxzoom: 15,
        attribution: cartoAttribution,
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": land },
      },
      {
        id: "water",
        type: "fill",
        source: "carto",
        "source-layer": "water",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": darkMode ? "#10202A" : "#ACD6EA" },
      },
      {
        id: "waterway",
        type: "line",
        source: "carto",
        "source-layer": "water",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": darkMode ? "#1B3442" : "#9CC8DC",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            0.6,
            15,
            2.2,
          ],
        },
      },
      {
        id: "park",
        type: "fill",
        source: "carto",
        "source-layer": "landuse",
        filter: ["in", ["get", "kind"], PARK_KINDS] as unknown as FilterSpecification,
        paint: { "fill-color": park, "fill-opacity": 0.85 },
      },
      {
        id: "landcover",
        type: "fill",
        source: "carto",
        "source-layer": "landuse",
        filter: ["in", ["get", "kind"], URBAN_LANDUSE_KINDS] as unknown as FilterSpecification,
        paint: {
          "fill-color": darkMode ? "#111A14" : "#E5ECE3",
          "fill-opacity": 0.7,
        },
      },
      {
        id: "building-footprints",
        type: "fill",
        source: "carto",
        "source-layer": "buildings",
        filter: ["==", ["get", "kind"], "building"],
        minzoom: 13,
        paint: {
          "fill-color": building,
          "fill-outline-color": darkMode ? "#2A2A2A" : "#BBC5D1",
          "fill-opacity": 0.9,
        },
      },
      {
        id: "road-casing",
        type: "line",
        source: "carto",
        "source-layer": "roads",
        filter: ["in", ["get", "kind"], ROAD_KINDS] as unknown as FilterSpecification,
        paint: {
          "line-color": asExpr([
            "match",
            ["get", "kind_detail"],
            ["motorway", "motorway_link", "trunk", "trunk_link"],
            darkMode ? "#9D7138" : "#E2AD58",
            ["primary", "primary_link"],
            darkMode ? "#766548" : "#EAD1A5",
            roadOutline,
          ]),
          "line-width": asExpr([
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            ["match", ["get", "kind_detail"],
              ["motorway", "motorway_link", "trunk", "trunk_link"], 1.6,
              ["primary", "primary_link"], 1.3,
              0.6],
            15,
            ["match", ["get", "kind_detail"],
              ["motorway", "motorway_link", "trunk", "trunk_link"], 7,
              ["primary", "primary_link"], 6,
              2.5],
          ]),
        },
      },
      {
        id: "road",
        type: "line",
        source: "carto",
        "source-layer": "roads",
        filter: ["in", ["get", "kind"], ROAD_KINDS] as unknown as FilterSpecification,
        paint: {
          "line-color": asExpr([
            "match",
            ["get", "kind_detail"],
            ["motorway", "motorway_link", "trunk", "trunk_link"],
            darkMode ? "#334155" : "#DCE3EE",
            ["primary", "primary_link"],
            darkMode ? "#374151" : "#F1F5F9",
            ["secondary", "secondary_link", "tertiary", "tertiary_link"],
            darkMode ? "#2B2B2B" : "#E4E9F0",
            road,
          ]),
          "line-width": asExpr([
            "interpolate",
            ["linear"],
            ["zoom"],
            10,
            ["match", ["get", "kind_detail"],
              ["motorway", "motorway_link", "trunk", "trunk_link"], 1.1,
              ["primary", "primary_link"], 0.9,
              ["secondary", "secondary_link", "tertiary", "tertiary_link"], 0.7,
              0.4],
            15,
            ["match", ["get", "kind_detail"],
              ["motorway", "motorway_link", "trunk", "trunk_link"], 5,
              ["primary", "primary_link"], 4,
              ["secondary", "secondary_link", "tertiary", "tertiary_link"], 3,
              1.6],
          ]),
        },
      },
      {
        id: "road-label",
        type: "symbol",
        source: "carto",
        "source-layer": "roads",
        minzoom: 11,
        filter: [
          "all",
          ["has", "name"],
          ["in", ["get", "kind_detail"], [
            "literal",
            ["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
             "secondary", "secondary_link", "tertiary", "tertiary_link", "residential",
             "unclassified", "living_street"],
          ]],
        ],
        layout: {
          "symbol-placement": "line",
          "text-field": localizedName(language),
          "text-font": fontStack,
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            9,
            15,
            11,
          ],
        },
        paint: {
          "text-color": mutedText,
          "text-halo-color": land,
          "text-halo-width": 1,
        },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "carto",
        "source-layer": "places",
        filter: ["==", ["get", "kind"], "locality"],
        layout: {
          "text-field": localizedName(language),
          "text-font": fontStack,
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            10,
            12,
            14,
          ],
        },
        paint: {
          "text-color": text,
          "text-halo-color": land,
          "text-halo-width": 1.2,
        },
      },
      {
        id: "district-label",
        type: "symbol",
        source: "carto",
        "source-layer": "places",
        minzoom: 9,
        maxzoom: 14.5,
        filter: ["==", ["get", "kind"], "neighbourhood"],
        layout: {
          "text-field": localizedName(language),
          "text-font": fontStack,
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            12,
            13,
            17,
          ],
          "text-max-width": 8,
          "text-letter-spacing": 0.04,
        },
        paint: {
          "text-color": text,
          "text-halo-color": land,
          "text-halo-width": 1.4,
        },
      },
      {
        id: "poi-symbols",
        type: "circle",
        source: "carto",
        "source-layer": "pois",
        minzoom: 13,
        filter: ["in", ["get", "kind"], POI_ALL] as unknown as FilterSpecification,
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            13,
            3,
            17,
            6,
          ],
          "circle-color": asExpr([
            "match",
            ["get", "kind"],
            ["hospital", "clinic", "doctors", "pharmacy", "chemist", "dentist"],
            darkMode ? "#F87171" : "#DC2626",
            ["bus_stop", "station", "subway", "train_station", "tram_stop", "taxi", "parking", "fuel"],
            darkMode ? "#60A5FA" : "#2563EB",
            darkMode ? "#60A5FA" : "#2563EB",
          ]),
          "circle-stroke-color": darkMode ? "#121820" : "#FFFFFF",
          "circle-stroke-width": 1.5,
        },
      },
      {
        id: "poi-icons",
        type: "symbol",
        source: "carto",
        "source-layer": "pois",
        minzoom: 13,
        filter: ["in", ["get", "kind"], POI_ALL] as unknown as FilterSpecification,
        layout: {
          "text-field": asExpr([
            "match",
            ["get", "kind"],
            ["hospital", "clinic", "doctors", "pharmacy", "chemist", "dentist"],
            "+",
            ["bus_stop", "station", "subway", "train_station", "tram_stop", "taxi"],
            "⇄",
            ["parking", "fuel"],
            "P",
            ["supermarket", "convenience", "department_store", "mall"],
            "▤",
            ["restaurant", "cafe", "fast_food", "bar", "pub", "food_court"],
            "✦",
            ["school", "university", "kindergarten"],
            "A",
            ["bank", "atm"],
            "$",
            ["hotel", "hostel"],
            "H",
            ["park", "playground", "stadium"],
            "♣",
            "•",
          ]),
          "text-font": fontStack,
          "text-size": 10,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#FFFFFF",
          "text-halo-color": "rgba(0,0,0,0)",
          "text-halo-width": 0,
        },
      },
      {
        id: "poi-label",
        type: "symbol",
        source: "carto",
        "source-layer": "pois",
        minzoom: 14,
        filter: ["in", ["get", "kind"], POI_ALL] as unknown as FilterSpecification,
        layout: {
          "text-field": localizedName(language),
          "text-font": fontStack,
          "text-size": 10,
          "text-anchor": "top",
          "text-offset": [0, 0.8],
          "text-max-width": 9,
          "text-optional": true,
        },
        paint: {
          "text-color": text,
          "text-halo-color": land,
          "text-halo-width": 1.5,
        },
      },
    ],
  };
}
