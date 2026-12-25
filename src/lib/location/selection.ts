import type { IndianLocationSelection } from "@/types/location";

export function resolveServiceLocation(value: unknown): IndianLocationSelection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const city = typeof source.city === "string" ? source.city.trim() : "";
  const district = typeof source.district === "string" ? source.district.trim() : "";
  const state = typeof source.state === "string" ? source.state.trim() : "";
  const pincode = typeof source.pincode === "string" ? source.pincode.trim() : "";
  if (city.length < 2 || city.length > 100 || district.length < 2 || district.length > 100
    || state.length < 2 || state.length > 100 || (pincode && !/^\d{6}$/.test(pincode))) return null;
  return { city, district, state, pincode };
}
