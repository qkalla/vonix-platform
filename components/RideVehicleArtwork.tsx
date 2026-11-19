import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import React, { useCallback } from "react";
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import * as THREE from "three";
import { ModelPreviewArtwork } from "@/components/ModelPreviewArtwork";
import { useAppTheme } from "@/services/theme";
import { createExpoWebGLRenderer } from "@/services/expoWebGLRenderer";
import { useWebGLFallback } from "@/services/useWebGLFallback";

export type RideVehicleType =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "multi_place"
  | "business"
  | "electro";

type Point = readonly [number, number];

type VehicleModel = {
  label: string;
  paint: number;
  width: number;
  grille: "classic" | "sport" | "wide" | "sealed";
  wheelSpokes: 5 | 7;
  panoramicRoof?: boolean;
  body: readonly Point[];
  cabin: readonly Point[];
  glass: readonly Point[];
  wheelZ: number;
  wheelRadius: number;
};

const models: Record<RideVehicleType, VehicleModel> = {
  start: {
    label: "Compact hatchback · 2019",
    paint: 0xbccadb,
    width: 1.66,
    grille: "classic",
    wheelSpokes: 5,
    body: [
      [-1.78, 0.3], [-1.7, 0.56], [-1.28, 0.65], [-0.66, 0.68],
      [0.85, 0.62], [1.45, 0.55], [1.72, 0.38], [1.66, 0.22],
      [-1.62, 0.22],
    ],
    cabin: [
      [-1.02, 0.62], [-0.68, 1.02], [-0.36, 1.22], [0.4, 1.22],
      [0.78, 1.04], [1.08, 0.62],
    ],
    glass: [
      [-0.88, 0.78], [-0.6, 1.05], [-0.32, 1.15], [0.33, 1.15],
      [0.62, 1.03], [0.9, 0.78],
    ],
    wheelZ: 1.22,
    wheelRadius: 0.3,
  },
  comfort: {
    label: "Premium sedan · 2019",
    paint: 0x9db4c9,
    width: 1.74,
    grille: "sport",
    wheelSpokes: 5,
    body: [
      [-1.96, 0.26], [-1.87, 0.52], [-1.48, 0.62], [-0.78, 0.66],
      [0.9, 0.6], [1.58, 0.52], [1.94, 0.34], [1.88, 0.21],
      [-1.83, 0.21],
    ],
    cabin: [
      [-1.12, 0.58], [-0.66, 1.0], [-0.3, 1.22], [0.48, 1.22],
      [0.98, 0.98], [1.3, 0.58],
    ],
    glass: [
      [-0.96, 0.73], [-0.58, 1.03], [-0.26, 1.15], [0.4, 1.15],
      [0.74, 0.99], [0.95, 0.73],
    ],
    wheelZ: 1.28,
    wheelRadius: 0.31,
  },
  comfort_plus: {
    label: "Premium sedan · 2022",
    paint: 0xa4b0bd,
    width: 1.72,
    grille: "sport",
    wheelSpokes: 5,
    panoramicRoof: true,
    body: [
      [-1.94, 0.27], [-1.85, 0.53], [-1.4, 0.64], [-0.69, 0.69],
      [1.02, 0.64], [1.62, 0.55], [1.92, 0.36], [1.86, 0.22],
      [-1.8, 0.22],
    ],
    cabin: [
      [-1.19, 0.6], [-0.78, 1.11], [-0.34, 1.3], [0.4, 1.3],
      [0.86, 1.09], [1.22, 0.6],
    ],
    glass: [
      [-1.01, 0.77], [-0.69, 1.13], [-0.3, 1.22], [0.31, 1.22],
      [0.69, 1.05], [0.98, 0.77],
    ],
    wheelZ: 1.27,
    wheelRadius: 0.32,
  },
  multi_place: {
    label: "8 seater minivan",
    paint: 0x8ba0b8,
    width: 1.9,
    grille: "wide",
    wheelSpokes: 7,
    panoramicRoof: true,
    body: [
      [-2.0, 0.3], [-1.9, 0.6], [-1.45, 0.72], [-0.7, 0.76],
      [1.05, 0.7], [1.68, 0.6], [1.98, 0.4], [1.9, 0.24],
      [-1.85, 0.24],
    ],
    cabin: [
      [-1.25, 0.68], [-0.8, 1.28], [-0.35, 1.52], [0.42, 1.52],
      [0.9, 1.26], [1.3, 0.68],
    ],
    glass: [
      [-1.05, 0.86], [-0.72, 1.3], [-0.3, 1.44], [0.34, 1.44],
      [0.74, 1.24], [1.08, 0.86],
    ],
    wheelZ: 1.32,
    wheelRadius: 0.34,
  },
  business: {
    label: "Executive sedan · 2022",
    paint: 0x17212b,
    width: 1.78,
    grille: "wide",
    wheelSpokes: 7,
    body: [
      [-2.08, 0.28], [-1.98, 0.57], [-1.52, 0.66], [-0.74, 0.69],
      [1.07, 0.64], [1.77, 0.56], [2.06, 0.37], [1.98, 0.22],
      [-1.92, 0.22],
    ],
    cabin: [
      [-1.3, 0.61], [-0.84, 1.14], [-0.4, 1.32], [0.44, 1.32],
      [0.91, 1.13], [1.34, 0.61],
    ],
    glass: [
      [-1.11, 0.79], [-0.76, 1.15], [-0.36, 1.24], [0.34, 1.24],
      [0.75, 1.1], [1.1, 0.79],
    ],
    wheelZ: 1.38,
    wheelRadius: 0.34,
  },
  electro: {
    label: "Modern electric vehicle",
    paint: 0xd4e2ec,
    width: 1.82,
    grille: "sealed",
    wheelSpokes: 7,
    panoramicRoof: true,
    body: [
      [-1.98, 0.29], [-1.88, 0.59], [-1.43, 0.7], [-0.8, 0.75],
      [0.98, 0.7], [1.66, 0.59], [1.98, 0.38], [1.91, 0.22],
      [-1.82, 0.22],
    ],
    cabin: [
      [-1.35, 0.67], [-1.02, 1.13], [-0.53, 1.42], [0.35, 1.42],
      [0.93, 1.14], [1.39, 0.67],
    ],
    glass: [
      [-1.17, 0.83], [-0.93, 1.15], [-0.48, 1.34], [0.29, 1.34],
      [0.82, 1.12], [1.17, 0.83],
    ],
    wheelZ: 1.3,
    wheelRadius: 0.34,
  },
};

export function rideVehicleLabel(type: RideVehicleType) {
  return models[type].label;
}

function createSideMesh(
  points: readonly Point[],
  width: number,
  material: THREE.Material,
) {
  const shape = new THREE.Shape();
  points.forEach(([z, y], index) => {
    if (index === 0) shape.moveTo(z, y);
    else shape.lineTo(z, y);
  });
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.035,
    bevelThickness: 0.035,
    curveSegments: 8,
    steps: 1,
  });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-width / 2, 0, 0);
  return new THREE.Mesh(geometry, material);
}

function addWheels(group: THREE.Group, model: VehicleModel) {
  const tireMaterial = new THREE.MeshStandardMaterial({
    color: 0x18212b,
    roughness: 0.84,
  });
  const hubMaterial = new THREE.MeshStandardMaterial({
    color: 0xcbd5df,
    metalness: 0.75,
    roughness: 0.27,
  });
  const spokeMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.82,
    roughness: 0.24,
  });

  for (const side of [-1, 1]) {
    for (const z of [-model.wheelZ, model.wheelZ]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(
          model.wheelRadius,
          model.wheelRadius,
          0.2,
          28,
        ),
        tireMaterial,
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * (model.width / 2 - 0.035), 0.31, z);
      group.add(wheel);

      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(
          model.wheelRadius * 0.49,
          model.wheelRadius * 0.49,
          0.215,
          20,
        ),
        hubMaterial,
      );
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * (model.width / 2 + 0.015), 0.31, z);
      group.add(hub);

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(model.wheelRadius * 0.43, 0.018, 6, 24),
        spokeMaterial,
      );
      rim.rotation.y = Math.PI / 2;
      rim.position.set(side * (model.width / 2 + 0.027), 0.31, z);
      group.add(rim);

      for (let spoke = 0; spoke < model.wheelSpokes; spoke += 1) {
        const angle = (spoke / model.wheelSpokes) * Math.PI * 2;
        const spokeMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.025, model.wheelRadius * 0.68, 0.026),
          spokeMaterial,
        );
        spokeMesh.position.set(
          side * (model.width / 2 + 0.029),
          0.31,
          z,
        );
        spokeMesh.rotation.x = angle;
        group.add(spokeMesh);
      }
    }
  }
}

function addBumpersAndLights(
  group: THREE.Group,
  model: VehicleModel,
) {
  const { width, grille } = model;
  const bumperMaterial = new THREE.MeshStandardMaterial({
    color: 0x263342,
    metalness: 0.35,
    roughness: 0.48,
  });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff4cd,
    emissive: 0x776130,
    emissiveIntensity: 0.32,
    roughness: 0.3,
  });
  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xe14445,
    emissive: 0x601010,
    emissiveIntensity: 0.28,
    roughness: 0.35,
  });
  const grilleMaterial = new THREE.MeshStandardMaterial({
    color: grille === "sealed" ? 0xd7e0e8 : 0x17212b,
    metalness: grille === "sealed" ? 0.25 : 0.65,
    roughness: 0.38,
  });
  const front = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.76, 0.09, 0.12),
    bumperMaterial,
  );
  front.position.set(0, 0.34, 1.84);
  group.add(front);

  const rear = front.clone();
  rear.position.z = -1.85;
  group.add(rear);

  if (grille !== "sealed") {
    const grilleWidth = grille === "wide" ? 0.58 : grille === "sport" ? 0.5 : 0.38;
    const frontGrille = new THREE.Mesh(
      new THREE.BoxGeometry(grilleWidth, grille === "wide" ? 0.22 : 0.17, 0.055),
      grilleMaterial,
    );
    frontGrille.position.set(0, 0.52, 1.89);
    group.add(frontGrille);

    for (const y of [0.47, 0.52, 0.57]) {
      const slat = new THREE.Mesh(
        new THREE.BoxGeometry(grilleWidth * 0.9, 0.012, 0.06),
        bumperMaterial,
      );
      slat.position.set(0, y, 1.922);
      group.add(slat);
    }
  } else {
    const frontBadge = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 12, 8),
      grilleMaterial,
    );
    frontBadge.scale.set(1, 0.65, 0.28);
    frontBadge.position.set(0, 0.59, 1.78);
    group.add(frontBadge);
  }

  for (const side of [-1, 1]) {
    const headlight = new THREE.Mesh(
      new THREE.BoxGeometry(
        grille === "classic" ? 0.23 : 0.3,
        grille === "classic" ? 0.105 : 0.075,
        0.045,
      ),
      headlightMaterial,
    );
    headlight.position.set(side * width * 0.34, 0.51, 1.86);
    headlight.rotation.y = side * (grille === "sport" ? -0.16 : 0.08);
    group.add(headlight);

    const tailLight = new THREE.Mesh(
      new THREE.BoxGeometry(
        grille === "wide" ? 0.3 : 0.24,
        0.1,
        0.045,
      ),
      tailLightMaterial,
    );
    tailLight.position.set(side * width * 0.34, 0.51, -1.85);
    group.add(tailLight);

    const mirror = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 12, 8),
      bumperMaterial,
    );
    mirror.scale.set(0.68, 0.42, 1);
    mirror.position.set(side * (width * 0.54), 0.83, 0.72);
    group.add(mirror);

    for (const doorZ of [-0.62, 0.35]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.035, 0.16),
        grilleMaterial,
      );
      handle.position.set(side * (width / 2 + 0.016), 0.62, doorZ);
      group.add(handle);
    }

    for (const doorZ of [-0.95, -0.12, 0.82]) {
      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(0.012, 0.32, 0.014),
        bumperMaterial,
      );
      seam.position.set(side * (width / 2 + 0.009), 0.52, doorZ);
      group.add(seam);
    }
  }
}

function createVehicle(model: VehicleModel) {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: model.paint,
    metalness: 0.28,
    roughness: 0.3,
    clearcoat: 0.82,
    clearcoatRoughness: 0.2,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x243b50,
    metalness: 0.2,
    roughness: 0.18,
    clearcoat: 0.7,
    side: THREE.DoubleSide,
  });
  group.add(createSideMesh(model.body, model.width, paint));
  group.add(
    createSideMesh(model.cabin, model.width * 0.76, paint),
  );
  if (model.panoramicRoof) {
    const roofGlass = new THREE.Mesh(
      new THREE.BoxGeometry(model.width * 0.64, 0.025, 0.76),
      glass,
    );
    roofGlass.position.set(0, 1.415, -0.09);
    group.add(roofGlass);
  }
  for (const side of [-1, 1]) {
    const windows = createSideMesh(model.glass, 0.022, glass);
    windows.position.x = side * model.width * 0.39;
    group.add(windows);
  }
  addWheels(group, model);
  addBumpersAndLights(group, model);
  return group;
}

function renderVehicle(
  gl: ExpoWebGLRenderingContext,
  model: VehicleModel,
  darkMode: boolean,
  transparent: boolean,
) {
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const scene = new THREE.Scene();
  const background = transparent ? null : darkMode ? "#1B2430" : "#F1F5F9";
  scene.background = background ? new THREE.Color(background) : null;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x768399, 2.5));
  const keyLight = new THREE.DirectionalLight(0xffffff, 3);
  keyLight.position.set(-4, 8, 5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xdbeafe, 1.5);
  rimLight.position.set(5, 4, -5);
  scene.add(rimLight);
  const studioFill = new THREE.DirectionalLight(0xffe1bd, 0.85);
  studioFill.position.set(4, 2, 5);
  scene.add(studioFill);

  const vehicle = createVehicle(model);
  vehicle.rotation.y = -0.19;
  scene.add(vehicle);
  vehicle.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(vehicle);
  const center = bounds.getCenter(new THREE.Vector3());
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
  const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const horizontalHalfFov = Math.atan(
    Math.tan(verticalHalfFov) * camera.aspect,
  );
  const limitingHalfFov = Math.min(verticalHalfFov, horizontalHalfFov);
  const cameraDistance =
    (sphere.radius / Math.sin(limitingHalfFov)) * 1.18;
  const cameraDirection = new THREE.Vector3(1, 0.58, 1).normalize();
  camera.position
    .copy(center)
    .addScaledVector(cameraDirection, cameraDistance);
  camera.lookAt(center);
  camera.updateProjectionMatrix();

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({
      color: 0x101828,
      transparent,
      opacity: transparent ? 0.12 : 1,
      depthWrite: !transparent,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.scale.set(1.55, 2.55, 1);
  ground.position.y = 0.075;
  scene.add(ground);

  const renderer = createExpoWebGLRenderer(gl, width, height, background);
  renderer.toneMappingExposure = 1.15;
  renderer.render(scene, camera);
  gl.endFrameEXP();
}

export function RideVehicleArtwork({
  type,
  style,
  transparent = false,
  photorealistic = false,
  imageScale = 1,
}: {
  type: RideVehicleType;
  style: StyleProp<ViewStyle>;
  transparent?: boolean;
  photorealistic?: boolean;
  imageScale?: number;
}) {
  const model = models[type];
  const { darkMode } = useAppTheme();
  const { useFallback, markReady, markFailed } =
    useWebGLFallback("Ride vehicle artwork");
  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        renderVehicle(gl, model, darkMode, transparent);
        markReady();
      } catch (cause) {
        markFailed(cause);
      }
    },
    [darkMode, markFailed, markReady, model, transparent],
  );

  if (photorealistic) {
    return <ModelPreviewArtwork model={type} style={style} imageScale={imageScale} />;
  }

  return (
    <View
      accessible
      accessibilityLabel={`3D model: ${model.label}`}
      style={[
        styles.viewport,
        { backgroundColor: transparent ? "transparent" : darkMode ? "#1B2430" : "#F1F5F9" },
        style,
      ]}
    >
      {useFallback ? (
        <ModelPreviewArtwork model={type} style={StyleSheet.absoluteFill} />
      ) : (
        <GLView
          msaaSamples={4}
          onContextCreate={onContextCreate}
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
  },
  canvasSize: {
    width: "100%",
    height: "100%",
  },
});
