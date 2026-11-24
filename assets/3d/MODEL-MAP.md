# 3D model placement

The local PNGs are transparent, tightly cropped renders. Ride-tier PNGs are
offline renders of the Kenney Car Kit GLB models (CC0, fully generic — no
manufacturer branding) using the shared `kenney/colormap.png` texture, an
isometric camera, studio lighting, and a soft ground shadow. Source GLBs,
texture, and license are kept in `assets/3d/kenney/` for provenance. The app uses the PNGs for lightweight
React Native cards and map markers; the full GLB files remain available locally
but are not decoded at runtime by the native map/card components.

| UI placement | Source asset | Render used by the app |
| --- | --- | --- |
| Vonix Start | Custom render — `start.png` (white-bg cutout) | `ride_start.png` |
| Vonix Comfort | Custom render — `Comfortpng.png` (white-bg cutout) | `ride_fusion.png` |
| Vonix Comfort+ | Kenney Car Kit `sedan-sports.glb` (CC0) | `ride_comfort.png` |
| Vonix Multi-place | Custom render — `mulitiplace.png` (white-bg cutout) | `ride_multiplace.png` |
| Vonix Business | Custom render — `bussines.png` (white-bg cutout) | `ride_business.png` |
| Vonix Electro | Custom render — `Electro.png` (white-bg cutout) | `ride_electric.png` |
| Cargo / small van | `ford_transit_connect_lwb.glb` | `cargo_transit.png` |
| Moped Express | `f96b6fdc-5c1b-402e-8e24-21344eee8158.psd` | `delivery_moped.png` |
| Food discovery | `japanese_ramen.glb` | `food_ramen.png` |
| Pizza food artwork | `pizza.glb` | `food_pizza.png` |
| Food section entry | Local Vonix pizza courier character, `Unknown-5.jpeg` | `Unknown-5-cutout.png` |
| Groceries / retail section entry | Local Vonix shopping courier, `vnxfood.jpeg` | `vnxfood-cutout.png` (transparent, locally background-removed) |
| Ride section entry | Local Vonix ride character car, `carvnx.jpeg` | `carvnx-cutout.png` (transparent, locally background-removed) |
| Moped section entry | Local Vonix moped courier character, `Unknown-2.jpeg` | `Unknown-2-cutout.png` |
| Cargo vehicle card | `ford_transit_connect_lwb.glb` | `cargo_transit.png` |
| Cargo section entry | Local Vonix parcel-courier illustration, `cargocarton.jpeg` | `cargocarton-cutout.png` (transparent, locally background-removed) |

Moped uses the supplied PSD because the directory contains no scooter GLB. Its
checkerboard preview was removed to produce the transparent card render, and
the remaining white-matted edge colors were decontaminated for clean compositing.
Moped selection and tracking therefore use the scooter render; no car model is
substituted for a scooter. The coffee-cup GLB's current render is not suitable
for the coffee artwork, so that category continues to use its existing Three.js
render. The UV-checker Tesla, unspecified generic car, and stylized burger are
not assigned to ride tiers. The GLB set contains no pickup-bag or destination
flag models, so those map pins remain native custom markers.

No source license or creator metadata was present in the supplied asset
directory. Confirm usage rights for the original assets before redistributing
the app or its bundled renders.

Retailer marks used by the grocery catalog are the official Yerevan City and
SAS logos, sourced from `https://yerevan-city.am/assets/images/logo.png` and
`https://www.sas.am/local/assets/images/markup-images/logo.png`.
