import type { ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";

export function createExpoWebGLRenderer(
  gl: ExpoWebGLRenderingContext,
  width: number,
  height: number,
  background: string | null,
) {
  const canvas = {
    width,
    height,
    style: {},
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    clientHeight: height,
  } as unknown as HTMLCanvasElement;

  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    if (
      typeof args[0] === "string" &&
      args[0].includes("WebGL 1 support was deprecated in r153")
    ) {
      return;
    }
    originalWarn(...args);
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: true,
    });
  } finally {
    console.warn = originalWarn;
  }

  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.setClearColor(background ?? 0x000000, background === null ? 0 : 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  return renderer;
}
