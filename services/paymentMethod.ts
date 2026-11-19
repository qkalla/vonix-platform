import AsyncStorage from "@react-native-async-storage/async-storage";

export type PaymentMethodChoice = "cash" | "card" | "business";

const STORAGE_KEY = "vonix.paymentMethod";
const DEFAULT_METHOD: PaymentMethodChoice = "cash";

const METHODS: readonly PaymentMethodChoice[] = ["cash", "card", "business"];

export async function getStoredPaymentMethod(): Promise<PaymentMethodChoice> {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    return METHODS.includes(saved as PaymentMethodChoice)
      ? (saved as PaymentMethodChoice)
      : DEFAULT_METHOD;
  } catch {
    return DEFAULT_METHOD;
  }
}

export async function setStoredPaymentMethod(
  method: PaymentMethodChoice,
): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, method);
  } catch (cause) {
    console.warn("Could not persist the selected payment method.", cause);
  }
}
