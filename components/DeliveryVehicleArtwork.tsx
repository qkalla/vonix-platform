import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import React, { useCallback } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as THREE from "three";
import { useTokens } from "@/components/ui/useTokens";
import { ModelPreviewArtwork } from "@/components/ModelPreviewArtwork";
import { createExpoWebGLRenderer } from "@/services/expoWebGLRenderer";
import { useAppTheme } from "@/services/theme";
import { useWebGLFallback } from "@/services/useWebGLFallback";

export type DeliveryVehicle =
  | "moped"
  | "cargo"
  | "small_van"
  | "xl_sprinter"
  | "medium_truck"
  | "heavy_mover";

function renderDeliveryVehicle(
  gl: ExpoWebGLRenderingContext,
  type: DeliveryVehicle,
  darkMode: boolean,
  transparent: boolean,
) {
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  if (width <= 0 || height <= 0) return;

  const scene = new THREE.Scene();
  const background = transparent ? null : darkMode ? "#1B2430" : "#F1F5F9";
  scene.background = background ? new THREE.Color(background) : null;
  scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x526071, 2.5));
  const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
  keyLight.position.set(3, 7, 5);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x83b8ff, 1.1);
  fillLight.position.set(-5, 3, -4);
  scene.add(fillLight);
  const studioFill = new THREE.DirectionalLight(0xffdfc4, 0.9);
  studioFill.position.set(4, 2, 5);
  scene.add(studioFill);

  const isMoped = type === "moped";
  const vehicleClass =
    type === "cargo"
      ? "medium_truck"
      : type === "xl_sprinter"
        ? "heavy_mover"
        : type;
  const blue = new THREE.MeshStandardMaterial({
    color: isMoped ? 0xe33f3f : 0x2563eb,
    metalness: 0.38,
    roughness: 0.24,
    envMapIntensity: 1.25,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x202a36,
    metalness: 0.1,
    roughness: 0.55,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x9bc8e8,
    metalness: 0.05,
    roughness: 0.18,
    transparent: true,
    opacity: 0.82,
  });
  const rubber = new THREE.MeshStandardMaterial({
    color: 0x111820,
    roughness: 0.78,
  });
  const silver = new THREE.MeshStandardMaterial({
    color: 0xd4dde5,
    metalness: 0.7,
    roughness: 0.25,
  });

  const vehicle = new THREE.Group();
  const addBox = (
    size: [number, number, number],
    position: [number, number, number],
    material: THREE.Material,
    bevel = 0,
  ) => {
    const geometry = bevel
      ? new THREE.BoxGeometry(...size, 2, 2, 2)
      : new THREE.BoxGeometry(...size);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (bevel) {
      const edges = new THREE.EdgesGeometry(geometry);
      mesh.add(
        new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({
            color: darkMode ? 0x718096 : 0x94a3b8,
            transparent: true,
            opacity: 0.18,
          }),
        ),
      );
    }
    vehicle.add(mesh);
    return mesh;
  };
  const addWheel = (x: number, z: number, radius: number) => {
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 0.16, 24),
      rubber,
    );
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, radius, z);
    vehicle.add(tire);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.47, radius * 0.47, 0.18, 16),
      silver,
    );
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, radius, z);
    vehicle.add(hub);
  };

  if (isMoped) {
    addWheel(-1.05, 0, 0.34);
    addWheel(0.88, 0, 0.34);
    addBox([1.4, 0.16, 0.3], [-0.02, 0.48, 0], dark);
    addBox([0.55, 0.56, 0.44], [-0.2, 0.78, 0], blue, 1);
    addBox([0.54, 0.13, 0.4], [-0.48, 1.12, 0], dark);
    addBox([0.46, 0.48, 0.08], [0.1, 0.9, 0.22], silver);
    addBox([0.18, 0.64, 0.12], [0.58, 1.08, 0], dark);
    addBox([0.26, 0.42, 0.3], [0.68, 1.5, 0], blue, 1);
    addBox([0.12, 0.12, 0.34], [0.84, 1.3, 0], silver);
    addBox([0.12, 0.08, 0.42], [0.35, 1.5, 0], dark);
    addBox(
      [0.52, 0.54, 0.5],
      [-0.78, 1.48, 0],
      new THREE.MeshStandardMaterial({
        color: 0xb42336,
        metalness: 0.08,
        roughness: 0.58,
      }),
      1,
    );
    addBox([0.38, 0.1, 0.52], [-0.78, 1.76, 0], dark);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfff1b8,
        emissive: 0xffdc6b,
        emissiveIntensity: 0.45,
      }),
    );
    lamp.position.set(0.83, 1.23, 0);
    vehicle.add(lamp);
  } else if (vehicleClass === "small_van") {
    addWheel(-0.78, 0, 0.31);
    addWheel(1.0, 0, 0.31);
    addBox([0.92, 0.74, 0.9], [0.92, 0.91, 0], blue, 1);
    addBox([0.56, 0.43, 0.83], [0.98, 1.18, 0], glass);
    addBox([1.45, 0.95, 0.94], [-0.18, 1.0, 0], silver, 1);
    addBox([0.04, 0.74, 0.96], [0.57, 1.0, 0], dark);
    addBox([0.14, 0.13, 0.11], [1.39, 0.7, 0.4], silver);
    addBox([0.14, 0.13, 0.11], [1.39, 0.7, -0.4], silver);
  } else if (vehicleClass === "heavy_mover") {
    addWheel(-1.42, 0, 0.39);
    addWheel(1.36, 0, 0.39);
    addBox([1.02, 1.12, 1.02], [1.05, 1.16, 0], blue, 1);
    addBox([0.65, 0.55, 0.94], [1.1, 1.44, 0], glass);
    addBox([2.72, 1.72, 1.12], [-0.62, 1.28, 0], silver, 1);
    addBox([2.28, 0.08, 1.14], [-0.66, 2.16, 0], silver);
    addBox([0.05, 1.04, 1.15], [0.51, 1.28, 0], dark);
    addBox([0.2, 0.18, 0.12], [1.76, 0.76, 0.45], silver);
    addBox([0.2, 0.18, 0.12], [1.76, 0.76, -0.45], silver);
    addBox([0.07, 1.08, 0.04], [-1.98, 1.25, 0.57], dark);
    addBox([0.07, 1.08, 0.04], [-1.98, 1.25, -0.57], dark);
  } else {
    addWheel(-1.1, 0, 0.39);
    addWheel(1.12, 0, 0.39);
    addBox([1.05, 0.56, 0.9], [1.02, 1.04, 0], blue, 1);
    addBox([0.62, 0.4, 0.85], [1.08, 1.18, 0], glass);
    addBox([2.05, 1.1, 1.05], [-0.45, 1.05, 0], silver, 1);
    addBox([0.05, 0.79, 1.08], [0.58, 1.05, 0], dark);
    addBox([0.18, 0.16, 0.12], [1.56, 0.78, 0.39], silver);
    addBox([0.18, 0.16, 0.12], [1.56, 0.78, -0.39], silver);
    addBox([0.12, 0.24, 0.12], [-1.0, 0.8, 0.47], blue);
    addBox([0.12, 0.24, 0.12], [-1.0, 0.8, -0.47], blue);
  }

  vehicle.rotation.y = -0.5;
  scene.add(vehicle);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 40),
    new THREE.MeshBasicMaterial({
      color: 0x101828,
      transparent: true,
      opacity: transparent ? 0.12 : 0.72,
      depthWrite: !transparent,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.scale.set(1.1, 1.9, 1);
  ground.position.y = 0.03;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
  const bounds = new THREE.Box3().setFromObject(vehicle);
  const center = bounds.getCenter(new THREE.Vector3());
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const distance = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(17))) * 1.16;
  camera.position.copy(center).add(new THREE.Vector3(1, 0.72, 1).normalize().multiplyScalar(distance));
  camera.lookAt(center);

  const renderer = createExpoWebGLRenderer(
    gl,
    width,
    height,
    background,
  );
  renderer.render(scene, camera);
  gl.endFrameEXP();
}

export function DeliveryVehicleArtwork({
  type,
  style,
  transparent = false,
  photorealistic = false,
}: {
  type: DeliveryVehicle;
  style: ViewStyle;
  transparent?: boolean;
  photorealistic?: boolean;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const { useFallback, markReady, markFailed } =
    useWebGLFallback("Delivery vehicle artwork");
  const render = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        renderDeliveryVehicle(gl, type, darkMode, transparent);
        markReady();
      } catch (cause) {
        markFailed(cause);
      }
    },
    [darkMode, markFailed, markReady, type, transparent],
  );

  if (photorealistic && type === "moped") {
    return <ModelPreviewArtwork model="moped" style={style} />;
  }
  if (photorealistic && type === "xl_sprinter") {
    return <ModelPreviewArtwork model="cargo_xl" style={style} />;
  }
  if (photorealistic && type === "medium_truck") {
    return <ModelPreviewArtwork model="cargo_medium" style={style} />;
  }
  if (photorealistic && (type === "cargo" || type === "small_van")) {
    return <ModelPreviewArtwork model="cargo" style={style} />;
  }

  return (
    <View
      accessible
      accessibilityLabel={
        type === "moped"
          ? "3D express courier scooter"
          : type === "small_van"
            ? "3D small cargo van"
            : type === "heavy_mover" || type === "xl_sprinter"
              ? "3D XL commercial cargo van"
              : "3D medium cargo truck"
      }
      style={[
        styles.viewport,
        { backgroundColor: transparent ? "transparent" : darkMode ? "#1B2430" : "#F1F5F9" },
        style,
      ]}
    >
      {useFallback ? (
        type === "moped" ? (
          <ModelPreviewArtwork model="moped" style={StyleSheet.absoluteFill} />
        ) : type === "medium_truck" ? (
          <ModelPreviewArtwork model="cargo_medium" style={StyleSheet.absoluteFill} />
        ) : type === "cargo" || type === "small_van" ? (
          <ModelPreviewArtwork model="cargo" style={StyleSheet.absoluteFill} />
        ) : (
          <Ionicons
            name="cube-outline"
            size={42}
            color={tokens.colors.monochrome}
          />
        )
      ) : (
        <GLView
          msaaSamples={4}
          onContextCreate={render}
          style={[StyleSheet.absoluteFill, styles.canvasSize]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    position: "relative",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
    borderRadius: 20,
  },
  canvasSize: {
    width: "100%",
    height: "100%",
  },
});
