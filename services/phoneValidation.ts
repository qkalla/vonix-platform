export type PhoneCountry = "AM" | "RU";

export const PHONE_COUNTRIES: { code: PhoneCountry; prefix: string; label: string }[] = [
  { code: "AM", prefix: "+374", label: "AM" },
  { code: "RU", prefix: "+7", label: "RU" },
];

export const normalizeArmeniaPhone = (raw: string): string => {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 9) {
    return "+374" + digits.slice(1);
  }
  return digits;
};

export const normalizeRussiaPhone = (raw: string): string => {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("8") && digits.length === 11) {
    return "+7" + digits.slice(1);
  }
  return digits;
};

export const validatePhone = (country: PhoneCountry, raw: string): boolean => {
  if (country === "AM") {
    return /^\+374\d{8}$/.test(normalizeArmeniaPhone(raw));
  }
  return /^\+7\d{10}$/.test(normalizeRussiaPhone(raw));
};

export const formatPhoneInput = (country: PhoneCountry, raw: string): string => {
  if (country === "AM") {
    return normalizeArmeniaPhone(raw);
  }
  return normalizeRussiaPhone(raw);
};
