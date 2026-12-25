import { describe, expect, it } from "vitest";
import { indianPhoneDigits, normalizeIndianPhone } from "../src/lib/identity/phone";

describe("Indian mobile number normalization", () => {
  it("normalizes a 10-digit Indian mobile number to E.164", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+919876543210")).toBe("+919876543210");
  });

  it.each(["1234567890", "5876543210", "987654321", "09876543210", "+9198765432100", "98765abc10"])(
    "rejects invalid Indian mobile number %s",
    (phone) => expect(normalizeIndianPhone(phone)).toBeNull(),
  );

  it("extracts the local digits from an E.164 number", () => {
    expect(indianPhoneDigits("+919876543210")).toBe("9876543210");
    expect(indianPhoneDigits("invalid")).toBe("");
  });
});
