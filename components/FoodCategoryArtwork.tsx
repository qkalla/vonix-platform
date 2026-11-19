import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import React, { useCallback, type ComponentProps } from "react";
import { Image, StyleSheet, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as THREE from "three";
import { Theme } from "@/constants/Theme";
import { ModelPreviewArtwork } from "@/components/ModelPreviewArtwork";
import { useAppTheme } from "@/services/theme";
import { createExpoWebGLRenderer } from "@/services/expoWebGLRenderer";
import { useWebGLFallback } from "@/services/useWebGLFallback";

export type FoodArtworkCategory =
  | "nearby"
  | "pizza"
  | "burger"
  | "coffee"
  | "bar"
  | "pharmacy"
  | "groceries"
  | "beauty"
  | "retail"
  | "armenian"
  | "dairy"
  | "bakery"
  | "meat"
  | "produce"
  | "household"
  | "sandwich"
  | "soup"
  | "salad"
  | "dessert";

type ArtworkIconName = ComponentProps<typeof Ionicons>["name"];

const fallbackIcons: Record<FoodArtworkCategory, ArtworkIconName> = {
  nearby: "restaurant-outline",
  pizza: "pizza-outline",
  burger: "fast-food-outline",
  coffee: "cafe-outline",
  bar: "wine-outline",
  pharmacy: "medkit-outline",
  groceries: "basket-outline",
  beauty: "color-palette-outline",
  retail: "bag-handle-outline",
  armenian: "restaurant-outline",
  dairy: "nutrition-outline",
  bakery: "restaurant-outline",
  meat: "nutrition-outline",
  produce: "leaf-outline",
  household: "home-outline",
  sandwich: "fast-food-outline",
  soup: "restaurant-outline",
  salad: "leaf-outline",
  dessert: "ice-cream-outline",
};

const labels: Record<FoodArtworkCategory, string> = {
  nearby: "3D restaurant meal",
  pizza: "3D pizza",
  burger: "3D burger",
  coffee: "3D coffee cup",
  bar: "3D bar drink",
  pharmacy: "3D pharmacy sign and bottle",
  groceries: "3D grocery basket",
  beauty: "3D beauty and cosmetics collection",
  retail: "3D shopping bag with pharmacy and beauty essentials",
  armenian: "3D Armenian dolma, lavash, and pomegranate",
  dairy: "3D cheese and milk",
  bakery: "3D bread and croissant",
  meat: "3D butcher meat and poultry",
  produce: "3D fresh vegetables and fruit",
  household: "3D household cleaning essentials",
  sandwich: "3D stacked deli sandwich",
  soup: "3D soup bowl",
  salad: "3D fresh salad bowl",
  dessert: "3D pastry dessert",
};

function addCatalogCategory(
  scene: THREE.Scene,
  category: Extract<
    FoodArtworkCategory,
    "dairy" | "bakery" | "meat" | "produce" | "household" |
    "sandwich" | "soup" | "salad" | "dessert"
  >,
) {
  const material = (color: number, roughness = 0.55) =>
    new THREE.MeshStandardMaterial({ color, roughness });
  const addSphere = (
    color: number,
    position: [number, number, number],
    scale: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 28, 20),
      material(color),
    );
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    scene.add(mesh);
  };
  const addBlock = (
    color: number,
    position: [number, number, number],
    size: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(...size, 2, 2, 2),
      material(color),
    );
    mesh.position.set(...position);
    scene.add(mesh);
  };
  const leaf = material(0x4c9448);
  switch (category) {
    case "dairy": {
      const cheese = new THREE.Mesh(
        new THREE.ConeGeometry(0.7, 0.78, 4),
        material(0xffc94d, 0.44),
      );
      cheese.position.set(-0.34, 0.55, 0.08);
      cheese.rotation.y = Math.PI / 4;
      scene.add(cheese);
      addSphere(0xfffcf4, [0.45, 0.53, 0], [0.4, 0.55, 0.36]);
      addBlock(0x2563eb, [0.45, 0.53, 0.37], [0.27, 0.12, 0.025]);
      addBlock(0x2563eb, [0.45, 0.53, 0.38], [0.055, 0.24, 0.03]);
      break;
    }
    case "bakery":
      addSphere(0xd99a4b, [-0.27, 0.47, 0], [0.88, 0.62, 0.53]);
      for (const x of [-0.45, -0.12, 0.2]) {
        const score = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.48, 0.05),
          material(0xf5d59a),
        );
        score.position.set(x, 0.55, 0.42);
        score.rotation.z = -0.35;
        scene.add(score);
      }
      addSphere(0xf0b765, [0.48, 0.43, 0.05], [0.53, 0.36, 0.37]);
      break;
    case "meat":
      addSphere(0xa63e39, [-0.28, 0.45, 0.02], [0.75, 0.45, 0.5]);
      addSphere(0xffd4bf, [0.5, 0.47, 0.03], [0.48, 0.53, 0.38]);
      addBlock(0xf7e7d3, [0.72, 0.72, 0.05], [0.11, 0.42, 0.1]);
      break;
    case "produce":
      addSphere(0xef594f, [-0.38, 0.46, 0.05], [0.52, 0.54, 0.5]);
      addSphere(0xffa82f, [0.34, 0.42, 0.05], [0.48, 0.42, 0.45]);
      addSphere(0x59a94f, [0.05, 0.53, -0.22], [0.51, 0.5, 0.48]);
      for (const [x, z] of [[-0.38, 0.05], [0.05, -0.22], [0.34, 0.05]] as const) {
        const stem = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 8), leaf);
        stem.position.set(x, 0.84, z);
        scene.add(stem);
      }
      break;
    case "household":
      addBlock(0x70a9ed, [-0.38, 0.56, 0.02], [0.42, 0.82, 0.36]);
      addBlock(0xf7fafc, [0.2, 0.54, 0.02], [0.4, 0.75, 0.35]);
      addBlock(0x2563eb, [0.2, 0.91, 0.02], [0.23, 0.14, 0.23]);
      addBlock(0x39a876, [-0.38, 1.03, 0.02], [0.23, 0.16, 0.23]);
      break;
    case "sandwich":
      addBlock(0xd89b55, [0, 0.38, 0], [1.2, 0.2, 0.68]);
      addBlock(0x5c963f, [0, 0.52, 0.02], [1.12, 0.1, 0.66]);
      addBlock(0xb74837, [0, 0.63, 0.02], [1.08, 0.12, 0.62]);
      addBlock(0xffcf52, [0, 0.74, 0.02], [1.12, 0.09, 0.66]);
      addBlock(0xd89b55, [0, 0.89, 0], [1.2, 0.2, 0.68]);
      break;
    case "soup":
      addPlate(scene);
      addSphere(0xc56e35, [0, 0.48, 0.05], [0.75, 0.3, 0.66]);
      for (const [x, z] of [[-0.3, -0.1], [0.14, 0.18], [0.32, -0.22]] as const) {
        addSphere(0xf2d795, [x, 0.66, z], [0.16, 0.11, 0.14]);
      }
      break;
    case "salad":
      addPlate(scene);
      for (let index = 0; index < 8; index += 1) {
        const angle = (index / 8) * Math.PI * 2;
        const leafMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.35, 18, 12),
          leaf,
        );
        leafMesh.scale.set(1.1, 0.25, 0.65);
        leafMesh.position.set(Math.cos(angle) * 0.38, 0.43, Math.sin(angle) * 0.38);
        leafMesh.rotation.y = angle;
        scene.add(leafMesh);
      }
      addSphere(0xed6852, [0.06, 0.52, 0.04], [0.17, 0.17, 0.17]);
      break;
    case "dessert": {
      const pastry = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.65, 0.55, 32),
        material(0xd79b57),
      );
      pastry.position.y = 0.47;
      scene.add(pastry);
      addSphere(0xffe4bb, [0, 0.85, 0], [0.58, 0.25, 0.58]);
      addSphere(0xc84049, [0.06, 1.1, 0.02], [0.18, 0.16, 0.18]);
      break;
    }
  }
}

function addPlate(scene: THREE.Scene) {
  const ceramic = new THREE.MeshStandardMaterial({
    color: 0xfffdf8,
    roughness: 0.27,
    metalness: 0.04,
  });
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.96, 0.9, 0.1, 56),
    ceramic,
  );
  plate.position.y = 0.16;
  scene.add(plate);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.83, 0.025, 8, 56),
    new THREE.MeshStandardMaterial({
      color: 0xd9b66f,
      metalness: 0.42,
      roughness: 0.3,
    }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.22;
  scene.add(rim);
}

function addPizza(scene: THREE.Scene) {
  const crust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.89, 0.9, 0.17, 64),
    new THREE.MeshStandardMaterial({ color: 0xd99a45, roughness: 0.75 }),
  );
  crust.position.y = 0.3;
  scene.add(crust);

  const sauce = new THREE.Mesh(
    new THREE.CylinderGeometry(0.79, 0.79, 0.018, 64),
    new THREE.MeshStandardMaterial({ color: 0xb83c2d, roughness: 0.74 }),
  );
  sauce.position.y = 0.393;
  scene.add(sauce);

  const cheese = new THREE.Mesh(
    new THREE.CylinderGeometry(0.73, 0.76, 0.035, 64),
    new THREE.MeshStandardMaterial({ color: 0xffd96a, roughness: 0.62 }),
  );
  cheese.position.y = 0.415;
  scene.add(cheese);

  const pepperoni = new THREE.MeshStandardMaterial({
    color: 0xa93128,
    roughness: 0.58,
  });
  const basil = new THREE.MeshStandardMaterial({
    color: 0x438044,
    roughness: 0.68,
  });
  const olives = new THREE.MeshStandardMaterial({
    color: 0x34342a,
    roughness: 0.45,
  });
  const toppings: readonly [number, number, number, number][] = [
    [-0.42, 0.46, -0.32, 0],
    [0.03, 0.46, -0.49, 0.2],
    [0.46, 0.46, -0.25, 0],
    [-0.55, 0.46, 0.08, 0.2],
    [-0.18, 0.46, 0.05, 0],
    [0.28, 0.46, 0.08, 0.2],
    [0.55, 0.46, 0.24, 0],
    [-0.35, 0.46, 0.42, 0],
    [0.08, 0.46, 0.49, 0.2],
    [0.4, 0.46, 0.45, 0],
  ];

  toppings.forEach(([x, y, z, kind], index) => {
    const topping = new THREE.Mesh(
      kind === 0
        ? new THREE.CylinderGeometry(0.105, 0.105, 0.035, 20)
        : new THREE.SphereGeometry(0.075, 14, 10),
      kind === 0 ? pepperoni : basil,
    );
    topping.position.set(x, y, z);
    if (kind === 0) topping.rotation.x = Math.PI / 2;
    else topping.scale.set(1.2, 0.4, 0.65);
    scene.add(topping);

    if (index % 3 === 0) {
      const olive = new THREE.Mesh(
        new THREE.TorusGeometry(0.035, 0.014, 6, 12),
        olives,
      );
      olive.rotation.x = Math.PI / 2;
      olive.position.set(x + 0.1, y + 0.025, z + 0.08);
      scene.add(olive);
    }
  });
}

function addCoffee(scene: THREE.Scene) {
  const saucerMaterial = new THREE.MeshStandardMaterial({
    color: 0xfffdf8,
    roughness: 0.25,
  });
  const saucer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.66, 0.09, 48),
    saucerMaterial,
  );
  saucer.position.y = 0.16;
  scene.add(saucer);

  const cupMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf8f5ed,
    roughness: 0.2,
    clearcoat: 0.68,
  });
  const profile = [
    new THREE.Vector2(0.32, 0.22),
    new THREE.Vector2(0.36, 0.26),
    new THREE.Vector2(0.43, 0.86),
    new THREE.Vector2(0.4, 0.91),
    new THREE.Vector2(0.32, 0.89),
  ];
  const cup = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 40),
    cupMaterial,
  );
  cup.position.y = 0.19;
  scene.add(cup);

  const coffee = new THREE.Mesh(
    new THREE.CircleGeometry(0.345, 40),
    new THREE.MeshStandardMaterial({ color: 0x55321f, roughness: 0.3 }),
  );
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 1.055;
  scene.add(coffee);

  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.23, 0.065, 12, 32, Math.PI * 1.55),
    cupMaterial,
  );
  handle.position.set(0.47, 0.66, 0);
  handle.rotation.z = -Math.PI / 2;
  scene.add(handle);

  const steamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.65,
  });
  for (const offset of [-0.12, 0.12]) {
    const points = [
      new THREE.Vector3(offset, 1.18, 0),
      new THREE.Vector3(offset - 0.07, 1.34, 0),
      new THREE.Vector3(offset + 0.06, 1.5, 0),
      new THREE.Vector3(offset, 1.65, 0),
    ];
    const curve = new THREE.CatmullRomCurve3(points);
    scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 0.018, 6, false),
        steamMaterial,
      ),
    );
  }
}

function addBurger(scene: THREE.Scene) {
    const bun = new THREE.MeshStandardMaterial({ color: 0xd99a48, roughness: 0.72 });
    const patty = new THREE.MeshStandardMaterial({ color: 0x513126, roughness: 0.9 });
    const cheese = new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.62 });
    const lettuce = new THREE.MeshStandardMaterial({ color: 0x4b8c3c, roughness: 0.8 });
    const layers: readonly [THREE.BufferGeometry, THREE.Material, number][] = [
      [new THREE.SphereGeometry(0.8, 36, 20), bun, 0.33],
      [new THREE.CylinderGeometry(0.72, 0.74, 0.2, 40), patty, 0.72],
      [new THREE.CylinderGeometry(0.77, 0.77, 0.08, 40), cheese, 0.86],
      [new THREE.CylinderGeometry(0.7, 0.68, 0.1, 40), lettuce, 0.96],
      [new THREE.SphereGeometry(0.78, 36, 20), bun, 1.25],
    ];
    layers.forEach(([geometry, material, y], index) => {
      const layer = new THREE.Mesh(geometry, material);
      layer.position.y = y;
      if (index === 0 || index === layers.length - 1) {
        layer.scale.set(1, index === 0 ? 0.38 : 0.42, 1);
      }
      scene.add(layer);
    });

    const sesame = new THREE.MeshStandardMaterial({ color: 0xffedbd, roughness: 0.85 });
    for (const [x, z] of [[-0.3, -0.32], [0.05, -0.48], [0.36, -0.25], [-0.12, 0.12], [0.32, 0.2]] as const) {
      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), sesame);
      seed.position.set(x, 1.82, z);
      scene.add(seed);
    }
}

function addBarDrink(scene: THREE.Scene) {
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xe9f3ff,
      transparent: true,
      opacity: 0.38,
      roughness: 0.08,
      transmission: 0.45,
      thickness: 0.3,
    });
    const drink = new THREE.MeshStandardMaterial({ color: 0x8f2d37, roughness: 0.26 });
    const bowl = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.12, 0.2),
          new THREE.Vector2(0.3, 0.24),
          new THREE.Vector2(0.42, 0.75),
          new THREE.Vector2(0.35, 0.88),
          new THREE.Vector2(0.31, 0.89),
        ],
        36,
      ),
      glass,
    );
    bowl.position.y = 0.18;
    scene.add(bowl);
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.36, 0.46, 32),
      drink,
    );
    liquid.position.y = 0.68;
    scene.add(liquid);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.58, 12), glass);
    stem.position.y = 0.04;
    scene.add(stem);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.06, 28), glass);
    foot.position.y = -0.27;
    scene.add(foot);
}

function addPharmacy(scene: THREE.Scene) {
    const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42 });
    const green = new THREE.MeshStandardMaterial({ color: 0x1b9b67, roughness: 0.38 });
    const bottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.34, 0.82, 28),
      white,
    );
    bottle.position.set(-0.4, 0.56, 0);
    scene.add(bottle);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.17, 20), green);
    cap.position.set(-0.4, 1.04, 0);
    scene.add(cap);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.18), white);
    sign.position.set(0.45, 0.78, 0);
    scene.add(sign);
    const vertical = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.64, 0.22), green);
    vertical.position.set(0.45, 0.78, 0.11);
    scene.add(vertical);
    const horizontal = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.2, 0.22), green);
    horizontal.position.set(0.45, 0.78, 0.11);
    scene.add(horizontal);
}

function addGroceries(scene: THREE.Scene) {
  const basket = new THREE.Group();
  const wicker = new THREE.MeshStandardMaterial({
    color: 0xb7793f,
    roughness: 0.83,
  });
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 0.13, 0.77),
    wicker,
  );
  base.position.y = 0.25;
  basket.add(base);

  for (let index = 0; index < 5; index += 1) {
    const slat = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.075, 0.055),
      wicker,
    );
    slat.position.set(0, 0.34 + index * 0.11, -0.32 + index * 0.16);
    basket.add(slat);
  }

  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.54, 0.72),
      wicker,
    );
    wall.position.set(side * 0.59, 0.51, 0);
    basket.add(wall);
  }
  scene.add(basket);

  const produce: readonly {
    position: readonly [number, number, number];
    color: number;
    scale?: readonly [number, number, number];
  }[] = [
    { position: [-0.36, 0.76, -0.1], color: 0xd9362c },
    { position: [-0.05, 0.83, -0.12], color: 0xffa62b, scale: [0.6, 1.35, 0.6] },
    { position: [0.3, 0.78, -0.13], color: 0x72a94b },
    { position: [-0.38, 0.72, 0.18], color: 0xe8c944 },
    { position: [0.02, 0.73, 0.18], color: 0x9c3a79 },
    { position: [0.38, 0.82, 0.15], color: 0x4b9a55, scale: [0.75, 1.2, 0.75] },
  ];
  produce.forEach(({ position, color, scale }) => {
    const fruit = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 20, 16),
      new THREE.MeshStandardMaterial({ color, roughness: 0.56 }),
    );
    fruit.position.set(...position);
    if (scale) fruit.scale.set(...scale);
    scene.add(fruit);
  });

  const leafMaterial = new THREE.MeshStandardMaterial({
    color: 0x3f8043,
    roughness: 0.68,
  });
  for (const x of [-0.3, 0.05, 0.36]) {
    const leaf = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.52, 8),
      leafMaterial,
    );
    leaf.position.set(x, 0.94, 0.02);
    leaf.rotation.z = x * 0.48;
    scene.add(leaf);
  }
}

function addBeauty(scene: THREE.Scene) {
  const rose = new THREE.MeshPhysicalMaterial({
    color: 0xc76d89,
    roughness: 0.25,
    metalness: 0.12,
    clearcoat: 0.8,
  });
  const cream = new THREE.MeshPhysicalMaterial({
    color: 0xf4e8da,
    roughness: 0.3,
    clearcoat: 0.65,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xd8b66d,
    metalness: 0.72,
    roughness: 0.24,
  });
  const bottle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.3, 0.86, 32),
    rose,
  );
  bottle.position.set(-0.4, 0.58, 0);
  scene.add(bottle);
  const shoulder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.25, 0.19, 32),
    rose,
  );
  shoulder.position.set(-0.4, 1.1, 0);
  scene.add(shoulder);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.24, 24),
    gold,
  );
  cap.position.set(-0.4, 1.31, 0);
  scene.add(cap);
  const jar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.31, 0.52, 32),
    cream,
  );
  jar.position.set(0.42, 0.42, 0.06);
  scene.add(jar);
  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.11, 32),
    gold,
  );
  lid.position.set(0.42, 0.74, 0.06);
  scene.add(lid);
  const compact = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.12, 36),
    rose,
  );
  compact.rotation.x = Math.PI / 2;
  compact.position.set(0.38, 0.2, 0.2);
  scene.add(compact);
}

function addRetail(scene: THREE.Scene) {
  const bagMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.5,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xe7bb63,
    metalness: 0.56,
    roughness: 0.3,
  });
  const bag = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.02, 0.48), bagMaterial);
  bag.position.set(0, 0.64, 0);
  bag.rotation.y = -0.1;
  scene.add(bag);

  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.31, 0.065, 12, 40, Math.PI),
    gold,
  );
  handle.position.set(0, 1.13, 0.01);
  scene.add(handle);

  for (const x of [-0.34, 0.34]) {
    const eyelet = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 20), gold);
    eyelet.rotation.x = Math.PI / 2;
    eyelet.position.set(x, 1.09, 0.27);
    scene.add(eyelet);
  }

  const bottleMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.25,
    clearcoat: 0.8,
  });
  const bottle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.19, 0.73, 28),
    bottleMaterial,
  );
  bottle.position.set(-0.39, 1.42, 0.02);
  bottle.rotation.z = -0.12;
  scene.add(bottle);
  const bottleShoulder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.17, 0.12, 24),
    bottleMaterial,
  );
  bottleShoulder.position.set(-0.39, 1.84, 0.02);
  bottleShoulder.rotation.z = -0.12;
  scene.add(bottleShoulder);
  const greenCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.16, 24),
    new THREE.MeshStandardMaterial({ color: 0x25a875, roughness: 0.32 }),
  );
  greenCap.position.set(-0.39, 1.97, 0.02);
  greenCap.rotation.z = -0.12;
  scene.add(greenCap);

  const crossMaterial = new THREE.MeshStandardMaterial({
    color: 0x25a875,
    roughness: 0.35,
  });
  const crossVertical = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.28, 0.025),
    crossMaterial,
  );
  crossVertical.position.set(-0.39, 1.43, 0.29);
  crossVertical.rotation.z = -0.12;
  scene.add(crossVertical);
  const crossHorizontal = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.07, 0.025),
    crossMaterial,
  );
  crossHorizontal.position.set(-0.39, 1.43, 0.29);
  crossHorizontal.rotation.z = -0.12;
  scene.add(crossHorizontal);

  const lipstick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.13, 0.64, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xc84b70,
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 0.8,
    }),
  );
  lipstick.position.set(0.42, 1.39, 0.08);
  lipstick.rotation.z = 0.16;
  scene.add(lipstick);
  const lipstickBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.11, 24),
    gold,
  );
  lipstickBase.position.set(0.42, 1.12, 0.08);
  lipstickBase.rotation.z = 0.16;
  scene.add(lipstickBase);
  const lipstickTip = new THREE.Mesh(
    new THREE.ConeGeometry(0.105, 0.22, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xc84b70,
      roughness: 0.2,
      clearcoat: 0.8,
    }),
  );
  lipstickTip.position.set(0.47, 1.81, 0.08);
  lipstickTip.rotation.z = 0.16;
  scene.add(lipstickTip);
}

function addArmenianMeal(scene: THREE.Scene) {
  addPlate(scene);
  const grapeLeaf = new THREE.MeshStandardMaterial({
    color: 0x477647,
    roughness: 0.78,
  });
  const leafHighlight = new THREE.MeshStandardMaterial({
    color: 0x628d4a,
    roughness: 0.72,
  });

  for (let index = 0; index < 10; index += 1) {
    const angle = (index / 10) * Math.PI * 2;
    const dolma = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.09, 0.35, 16),
      index % 2 ? grapeLeaf : leafHighlight,
    );
    dolma.rotation.z = Math.PI / 2;
    dolma.rotation.y = angle * 0.2;
    dolma.position.set(
      Math.cos(angle) * 0.47,
      0.31,
      Math.sin(angle) * 0.47,
    );
    scene.add(dolma);
  }

  const lavash = new THREE.MeshStandardMaterial({
    color: 0xd9b276,
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  for (let index = 0; index < 3; index += 1) {
    const sheet = new THREE.Mesh(
      new THREE.CircleGeometry(0.37, 32),
      lavash,
    );
    sheet.rotation.x = -Math.PI / 2;
    sheet.rotation.z = -0.12 + index * 0.17;
    sheet.scale.set(1.15, 0.56, 1);
    sheet.position.set(-0.36, 0.32 + index * 0.018, -0.32);
    scene.add(sheet);
  }

  const pomegranate = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 24, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0x9d2037,
      roughness: 0.29,
      clearcoat: 0.5,
    }),
  );
  pomegranate.scale.set(1, 1.08, 1);
  pomegranate.position.set(0.48, 0.4, -0.15);
  scene.add(pomegranate);

  const crown = new THREE.Mesh(
    new THREE.ConeGeometry(0.085, 0.12, 5),
    new THREE.MeshStandardMaterial({ color: 0x75202e, roughness: 0.7 }),
  );
  crown.position.set(0.48, 0.59, -0.15);
  scene.add(crown);
}

function addNearbyMeal(scene: THREE.Scene) {
  addPlate(scene);
  const rice = new THREE.Mesh(
    new THREE.SphereGeometry(0.44, 32, 24),
    new THREE.MeshStandardMaterial({ color: 0xf2e5ca, roughness: 0.9 }),
  );
  rice.scale.set(1.2, 0.42, 0.9);
  rice.position.set(-0.08, 0.34, 0.04);
  scene.add(rice);

  const kebab = new THREE.MeshStandardMaterial({
    color: 0x8d4930,
    roughness: 0.78,
  });
  for (let index = 0; index < 5; index += 1) {
    const piece = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 18, 14),
      index % 2 ? kebab : new THREE.MeshStandardMaterial({
        color: 0xa65334,
        roughness: 0.76,
      }),
    );
    const angle = (index / 5) * Math.PI * 2;
    piece.scale.set(1.25, 0.78, 0.8);
    piece.position.set(
      Math.cos(angle) * 0.48,
      0.42,
      Math.sin(angle) * 0.48,
    );
    scene.add(piece);
  }

  const greens = new THREE.MeshStandardMaterial({
    color: 0x467748,
    roughness: 0.78,
  });
  for (let index = 0; index < 4; index += 1) {
    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 12, 10),
      greens,
    );
    leaf.scale.set(1.7, 0.22, 0.7);
    leaf.rotation.y = index * 0.6;
    leaf.position.set(-0.48 + index * 0.15, 0.3, -0.45);
    scene.add(leaf);
  }
}

function renderFood(
  gl: ExpoWebGLRenderingContext,
  category: FoodArtworkCategory,
  darkMode: boolean,
  transparent: boolean,
) {
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const scene = new THREE.Scene();
  const background = transparent ? null : darkMode ? "#1B2430" : "#F1F5F9";
  scene.background = background ? new THREE.Color(background) : null;

  const camera = new THREE.PerspectiveCamera(37, width / height, 0.1, 100);
  camera.position.set(3.5, 3.2, 4.6);
  camera.lookAt(0, 0.55, 0);
  scene.add(new THREE.HemisphereLight(0xfff9ee, 0x76695b, 2.5));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
  keyLight.position.set(-3, 7, 4);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xffe5bc, 1.1);
  fillLight.position.set(4, 3, -3);
  scene.add(fillLight);
  const studioRim = new THREE.DirectionalLight(0xffffff, 1.15);
  studioRim.position.set(-4, 3, -5);
  scene.add(studioRim);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({
      color: 0x101828,
      transparent,
      opacity: transparent ? 0.1 : 1,
      depthWrite: !transparent,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.45, 1.55, 1);
  shadow.position.y = 0.055;
  scene.add(shadow);

  switch (category) {
    case "nearby":
      addNearbyMeal(scene);
      break;
    case "pizza":
      addPizza(scene);
      break;
    case "burger":
      addBurger(scene);
      break;
    case "coffee":
      addCoffee(scene);
      break;
    case "bar":
      addBarDrink(scene);
      break;
    case "pharmacy":
      addPharmacy(scene);
      break;
    case "groceries":
      addGroceries(scene);
      break;
    case "beauty":
      addBeauty(scene);
      break;
    case "retail":
      addRetail(scene);
      break;
    case "armenian":
      addArmenianMeal(scene);
      break;
    case "dairy":
    case "bakery":
    case "meat":
    case "produce":
    case "household":
    case "sandwich":
    case "soup":
    case "salad":
    case "dessert":
      addCatalogCategory(scene, category);
      break;
  }

  const renderer = createExpoWebGLRenderer(gl, width, height, background);
  renderer.toneMappingExposure = 1.12;
  renderer.render(scene, camera);
  gl.endFrameEXP();
}

export function FoodCategoryArtwork({
  category,
  style,
  transparent = false,
  photorealistic = false,
}: {
  category: FoodArtworkCategory;
  style: ViewStyle;
  transparent?: boolean;
  photorealistic?: boolean;
}) {
  const { darkMode } = useAppTheme();
  const { useFallback, markReady, markFailed } =
    useWebGLFallback("Food category artwork");
  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        renderFood(gl, category, darkMode, transparent);
        markReady();
      } catch (cause) {
        markFailed(cause);
      }
    },
    [category, darkMode, markFailed, markReady, transparent],
  );

  if (photorealistic && category === "nearby") {
    return <ModelPreviewArtwork model="food" style={style} />;
  }
  if (photorealistic && category === "pizza") {
    return <ModelPreviewArtwork model="pizza" style={style} />;
  }

  if (category === "beauty" || category === "groceries") {
    return (
      <View
        accessible
        accessibilityLabel={labels[category]}
        style={[
          styles.viewport,
          {
            backgroundColor: transparent
              ? "transparent"
              : darkMode
                ? "#1B2430"
                : "#F1F5F9",
          },
          style,
        ]}
      >
        <Image
          source={
            category === "beauty"
              ? require("@/assets/food/beauty-shopping.png")
              : require("@/assets/food/shopping-cart.png")
          }
          resizeMode="contain"
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={labels[category]}
      style={[
        styles.viewport,
        { backgroundColor: transparent ? "transparent" : darkMode ? "#1B2430" : "#F1F5F9" },
        style,
      ]}
    >
      {useFallback ? (
        category === "pizza" ? (
          <ModelPreviewArtwork model="pizza" style={StyleSheet.absoluteFill} />
        ) : category === "nearby" ? (
          <ModelPreviewArtwork model="food" style={StyleSheet.absoluteFill} />
        ) : (
          <Ionicons
            name={fallbackIcons[category]}
            size={42}
            color={
              category === "retail" || category === "pharmacy"
                ? Theme.colors.blue
                : Theme.colors.amber
            }
          />
        )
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
