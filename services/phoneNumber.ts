const E164_PATTERN = /^\+[1-9]\d{7,14}$/u;

export function normalizePhoneInput(value: string): string {
  const digits = value.replace(/\D/gu, "");
  if (!digits) return "";
  const internationalDigits = digits.startsWith("00") ? digits.slice(2) : digits;
  return internationalDigits ? `+${internationalDigits}` : "";
}

export function isValidE164Phone(value: string): boolean {
  return E164_PATTERN.test(normalizePhoneInput(value));
}

export function requireE164Phone(value: string): string {
  const normalized = normalizePhoneInput(value);
  if (!E164_PATTERN.test(normalized)) {
    throw new Error("Enter a valid international phone number in E.164 format.");
  }
  return normalized;
}
