import { createVonixMapStyle } from "../../constants/mapStyle";

describe("Vonix map language styling", () => {
  it.each(["en", "ru", "hy", "fr"] as const)(
    "uses the active %s map language for road, place, and POI labels",
    (language) => {
      const style = createVonixMapStyle(false, language);
      for (const layerId of ["road-label", "place-label", "poi-label"]) {
        const labelLayer = style.layers.find((layer) => layer.id === layerId);
        const serializedLayer = JSON.stringify(labelLayer ?? {});
        expect(labelLayer).toBeDefined();
        expect(serializedLayer).toContain(`name:${language}`);
        expect(serializedLayer).toContain("name:hy");
        expect(serializedLayer).toContain("name:en");
      }
    },
  );
});
