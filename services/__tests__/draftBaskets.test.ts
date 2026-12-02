import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DRAFT_BASKET_TTL_MS,
  deleteDraftBasket,
  draftBasketExpiresAt,
  draftBasketFromCart,
  isDraftBasketExpired,
  loadDraftBaskets,
  purgeExpiredDraftBaskets,
  saveDraftBasket,
  type DraftBasket,
} from "../draftBaskets";

const mockStore = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

const item = {
  key: "item-1",
  menuItemId: "mi-1",
  quantity: 2,
  selectedAddons: [],
  item: { id: "mi-1", name: "Khachapuri", priceAmd: 1200 } as never,
  addons: [],
};

function makeBasket(overrides: Partial<DraftBasket> = {}): DraftBasket {
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  return {
    id: "merchant-1",
    merchantId: "merchant-1",
    merchantName: "Cafe",
    merchantImageUrl: null,
    storeCategory: "restaurant",
    retailCategory: null,
    items: [item],
    itemCount: 2,
    totalAmd: 2400,
    deliveryMinutes: 30,
    updatedAt: createdAt,
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + DRAFT_BASKET_TTL_MS).toISOString(),
    ...overrides,
  };
}

describe("draft basket 48h TTL", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStore.clear();
  });

  it("stamps createdAt and expiresAt = createdAt + 48h", () => {
    const draft = draftBasketFromCart({
      merchantId: "m1",
      merchantName: "Store",
      merchantImageUrl: null,
      storeCategory: null,
      retailCategory: null,
      items: [item],
      deliveryMinutes: 20,
      createdAt: "2026-11-01T00:00:00.000Z",
    });
    expect(draft).not.toBeNull();
    expect(Date.parse(draft!.expiresAt) - Date.parse(draft!.createdAt)).toBe(
      DRAFT_BASKET_TTL_MS,
    );
    expect(DRAFT_BASKET_TTL_MS).toBe(48 * 60 * 60 * 1000);
  });

  it("purges baskets older than 48 hours on load", async () => {
    const now = Date.parse("2026-11-04T00:00:00.000Z");
    const expired = makeBasket({
      createdAt: "2026-11-01T00:00:00.000Z",
      expiresAt: "2026-11-03T00:00:00.000Z", // exactly 48h later
    });
    const fresh = makeBasket({
      id: "merchant-2",
      merchantId: "merchant-2",
      createdAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now - 1000 + DRAFT_BASKET_TTL_MS).toISOString(),
    });
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify([expired, fresh]));

    const realNow = Date.now;
    Date.now = () => now;
    try {
      const loaded = await loadDraftBaskets();
      expect(loaded.map((b) => b.merchantId)).toEqual(["merchant-2"]);
    } finally {
      Date.now = realNow;
    }
  });

  it("preserves the original createdAt when a basket is updated", async () => {
    const existing = makeBasket();
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify([existing]));

    const updated = draftBasketFromCart({
      merchantId: "merchant-1",
      merchantName: "Cafe",
      merchantImageUrl: null,
      storeCategory: "restaurant",
      retailCategory: null,
      items: [{ ...item, quantity: 5 }],
      deliveryMinutes: 30,
    });
    await saveDraftBasket(updated!);

    const saved = JSON.parse(
      jest.mocked(AsyncStorage.setItem).mock.calls.at(-1)![1] as string,
    )[0];
    expect(saved.createdAt).toBe(existing.createdAt);
    expect(saved.expiresAt).toBe(existing.expiresAt);
  });

  it("expiresAt falls back to createdAt/updatedAt + 48h for legacy baskets", () => {
    const legacy = makeBasket();
    delete (legacy as Partial<DraftBasket>).createdAt;
    delete (legacy as Partial<DraftBasket>).expiresAt;
    const expires = draftBasketExpiresAt(legacy);
    expect(expires).toBe(Date.parse(legacy.updatedAt) + DRAFT_BASKET_TTL_MS);
  });

  it("isDraftBasketExpired respects the expiry instant", () => {
    const basket = makeBasket();
    const expiry = Date.parse(basket.expiresAt);
    expect(isDraftBasketExpired(basket, expiry - 1)).toBe(false);
    expect(isDraftBasketExpired(basket, expiry)).toBe(true);
  });

  it("purgeExpiredDraftBaskets removes only expired entries", async () => {
    const expired = makeBasket({
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const fresh = makeBasket({
      id: "merchant-2",
      merchantId: "merchant-2",
      expiresAt: new Date(Date.now() + DRAFT_BASKET_TTL_MS).toISOString(),
    });
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify([expired, fresh]));

    const purged = await purgeExpiredDraftBaskets();
    expect(purged).toBe(1);
    const written = JSON.parse(
      jest.mocked(AsyncStorage.setItem).mock.calls.at(-1)![1] as string,
    );
    expect(written).toHaveLength(1);
    expect(written[0].merchantId).toBe("merchant-2");
  });

  it("deleteDraftBasket removes a single merchant basket", async () => {
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify([makeBasket()]));
    await deleteDraftBasket("merchant-1");
    const written = JSON.parse(
      jest.mocked(AsyncStorage.setItem).mock.calls.at(-1)![1] as string,
    );
    expect(written).toHaveLength(0);
  });
});
