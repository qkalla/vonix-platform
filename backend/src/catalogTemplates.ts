import type { CatalogCategory, Prisma } from "@prisma/client";
import { prisma } from "./db.js";

export type CategoryI18n = {
  name?: Partial<Record<"en" | "hy" | "ru" | "fr", string>>;
};

export type CatalogTemplateSection = {
  key: string;
  name: string;
  iconKey: string;
  i18n: CategoryI18n;
};

const iconUrl = (key: string) => `/v1/category-icons/${key}.png`;

// hy is included only where a verified native translation exists; consumers
// fall back to `name`/en for the rest.
const L = (
  en: string,
  ru: string,
  fr: string,
  hy?: string,
): CategoryI18n => ({
  name: { en, ru, fr, ...(hy ? { hy } : {}) },
});

export const CATALOG_TEMPLATES: Record<
  CatalogCategory,
  readonly CatalogTemplateSection[]
> = {
  FOOD: [
    { key: "burgers", name: "Burgers", iconKey: "sub_snacks", i18n: L("Burgers", "Бургеры", "Burgers") },
    { key: "pizza", name: "Pizza", iconKey: "sub_snacks", i18n: L("Pizza", "Пицца", "Pizza") },
    { key: "armgrill", name: "Armenian Grill & Khorovats", iconKey: "sub_meat", i18n: L("Armenian Grill & Khorovats", "Армянский гриль и хороват", "Grill arménien et khorovats", "Հայկական") },
    { key: "sushi", name: "Sushi & Japanese", iconKey: "sub_snacks", i18n: L("Sushi & Japanese", "Суши и японская кухня", "Sushi et cuisine japonaise") },
    { key: "wraps", name: "Wraps & Shawarma", iconKey: "sub_snacks", i18n: L("Wraps & Shawarma", "Роллы и шаурма", "Wraps et shawarma", "Շավերմա") },
    { key: "salads", name: "Salads & Bowls", iconKey: "sub_vegetables", i18n: L("Salads & Bowls", "Салаты и боулы", "Salades et bowls") },
    { key: "khachapuri", name: "Khachapuri & Lavash", iconKey: "sub_bakery", i18n: L("Khachapuri & Lavash", "Хачапури и лаваш", "Khatchapouri et lavash", "Խաչապուրի") },
    { key: "desserts", name: "Desserts", iconKey: "sub_sweets", i18n: L("Desserts", "Десерты", "Desserts") },
    { key: "drinks", name: "Drinks", iconKey: "sub_beverages", i18n: L("Drinks", "Напитки", "Boissons") },
    { key: "breakfast", name: "Breakfast", iconKey: "sub_bakery", i18n: L("Breakfast", "Завтраки", "Petit-déjeuner") },
  ],
  GROCERY: [
    { key: "produce", name: "Vegetables & Fruits", iconKey: "sub_vegetables", i18n: L("Vegetables & Fruits", "Овощи и фрукты", "Fruits et légumes") },
    { key: "dairy", name: "Dairy & Eggs", iconKey: "sub_dairy", i18n: L("Dairy & Eggs", "Молочные продукты и яйца", "Produits laitiers et œufs") },
    { key: "bakery", name: "Bakery & Lavash", iconKey: "sub_bakery", i18n: L("Bakery & Lavash", "Выпечка и лаваш", "Boulangerie et lavash") },
    { key: "meat", name: "Meat & Poultry", iconKey: "sub_meat", i18n: L("Meat & Poultry", "Мясо и птица", "Viandes et volailles") },
    { key: "seafood", name: "Seafood", iconKey: "sub_seafood", i18n: L("Seafood", "Морепродукты", "Fruits de mer") },
    { key: "beverages", name: "Beverages", iconKey: "sub_beverages", i18n: L("Beverages", "Напитки", "Boissons") },
    { key: "snacks", name: "Snacks & Sweets", iconKey: "sub_snacks", i18n: L("Snacks & Sweets", "Снеки и сладости", "Snacks et confiseries") },
    { key: "organic", name: "Organic / Bio", iconKey: "sub_organic", i18n: L("Organic / Bio", "Органические продукты", "Produits bio") },
    { key: "household", name: "Household", iconKey: "sub_household", i18n: L("Household", "Товары для дома", "Maison et entretien") },
  ],
  PHARMACY: [
    { key: "coldflu", name: "Cold & Flu", iconKey: "sub_coldflu", i18n: L("Cold & Flu", "Простуда и грипп", "Rhume et grippe") },
    { key: "pain", name: "Pain Relief", iconKey: "sub_pain", i18n: L("Pain Relief", "Обезболивающие", "Soulagement de la douleur") },
    { key: "vitamins", name: "Vitamins & Supplements", iconKey: "sub_vitamins", i18n: L("Vitamins & Supplements", "Витамины и БАДы", "Vitamines et compléments") },
    { key: "skincare", name: "Skin Care", iconKey: "sub_skincare", i18n: L("Skin Care", "Уход за кожей", "Soins de la peau") },
    { key: "firstaid", name: "First Aid", iconKey: "sub_firstaid", i18n: L("First Aid", "Первая помощь", "Premiers secours") },
    { key: "baby", name: "Baby Care", iconKey: "sub_baby", i18n: L("Baby Care", "Уход за малышом", "Soins bébé") },
    { key: "allergy", name: "Allergy", iconKey: "sub_allergy", i18n: L("Allergy", "Аллергия", "Allergies", "Ալերգիաներ") },
    { key: "cosmetics", name: "Cosmetics", iconKey: "sub_cosmetics", i18n: L("Cosmetics", "Косметика", "Cosmétiques", "Կոսմետիկա") },
  ],
  BEAUTY: [
    { key: "skincare", name: "Skin Care", iconKey: "sub_skincare", i18n: L("Skin Care", "Уход за кожей", "Soins de la peau") },
    { key: "makeup", name: "Makeup", iconKey: "sub_makeup", i18n: L("Makeup", "Макияж", "Maquillage") },
    { key: "haircare", name: "Haircare", iconKey: "sub_haircare", i18n: L("Haircare", "Уход за волосами", "Soins des cheveux") },
    { key: "fragrance", name: "Fragrance", iconKey: "sub_perfume", i18n: L("Fragrance", "Парфюмерия", "Parfums") },
    { key: "cosmetics", name: "Cosmetics", iconKey: "sub_cosmetics", i18n: L("Cosmetics", "Косметика", "Cosmétiques", "Կոսմետիկա") },
    { key: "firstaid", name: "Personal Care", iconKey: "sub_firstaid", i18n: L("Personal Care", "Личная гигиена", "Hygiène personnelle") },
  ],
  SHOP: [
    { key: "bouquets", name: "Bouquets", iconKey: "sub_bouquets", i18n: L("Bouquets", "Букеты", "Bouquets") },
    { key: "roses", name: "Roses", iconKey: "sub_roses", i18n: L("Roses", "Розы", "Roses") },
    { key: "plants", name: "Potted Plants", iconKey: "sub_plants", i18n: L("Potted Plants", "Комнатные растения", "Plantes d'intérieur") },
    { key: "gifts", name: "Gift Sets", iconKey: "sub_gifts", i18n: L("Gift Sets", "Подарочные наборы", "Coffrets cadeaux") },
    { key: "sweets", name: "Sweets & Chocolates", iconKey: "sub_sweets", i18n: L("Sweets & Chocolates", "Сладости и шоколад", "Confiseries et chocolats") },
    { key: "occasions", name: "Occasions", iconKey: "sub_occasions", i18n: L("Occasions", "Праздники и события", "Occasions") },
    { key: "fashion", name: "Fashion", iconKey: "sub_fashion", i18n: L("Fashion", "Мода и одежда", "Mode et vêtements") },
    { key: "electronics", name: "Electronics", iconKey: "sub_electronics", i18n: L("Electronics", "Электроника", "Électronique") },
    { key: "home", name: "Home & Living", iconKey: "sub_home", i18n: L("Home & Living", "Товары для дома", "Maison et déco") },
    { key: "toys", name: "Toys", iconKey: "sub_toys", i18n: L("Toys", "Игрушки", "Jouets") },
    { key: "sports", name: "Sports", iconKey: "sub_sports", i18n: L("Sports", "Спорт", "Sport") },
    { key: "books", name: "Books", iconKey: "sub_books", i18n: L("Books", "Книги", "Livres") },
    { key: "pet", name: "Pet Supplies", iconKey: "sub_pet", i18n: L("Pet Supplies", "Товары для животных", "Animalerie") },
    { key: "stationery", name: "Stationery", iconKey: "sub_stationery", i18n: L("Stationery", "Канцелярия", "Papeterie") },
  ],
};

const ICON_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{1,60}$/;

export function isCatalogIconKey(key: string): boolean {
  return ICON_KEY_PATTERN.test(key);
}

export function catalogIconUrl(key: string): string {
  return iconUrl(key);
}

export async function seedMerchantCatalogTemplate(
  merchantId: string,
  category: CatalogCategory,
): Promise<void> {
  const template = CATALOG_TEMPLATES[category];
  if (!template?.length) return;
  await prisma.menuSection.createMany({
    data: template.map((section, index) => ({
      merchantId,
      name: section.name,
      iconUrl: iconUrl(section.iconKey),
      i18n: section.i18n as unknown as Prisma.InputJsonValue,
      sortOrder: index,
    })),
    skipDuplicates: true,
  });
}
