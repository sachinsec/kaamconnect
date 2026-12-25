export function normalizeIndianPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const phone = value.trim();
  if (!/^(?:\+91)?[6-9]\d{9}$/.test(phone)) return null;
  return phone.startsWith("+91") ? phone : `+91${phone}`;
}

export function indianPhoneDigits(value: string): string {
  const normalized = normalizeIndianPhone(value);
  return normalized ? normalized.slice(3) : "";
}
