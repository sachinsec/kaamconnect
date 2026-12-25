import { describe, expect, it } from "vitest";
import {
  createEmailOtp,
  matchesEmailOtp,
  normalizeEmail,
} from "../src/lib/identity/email";
import { emailOtpConfigurationError, missingEmailOtpConfiguration } from "../src/lib/identity/email-otp-config";

describe("email identity helpers", () => {
  it("normalizes email addresses before identity checks", () => {
    expect(normalizeEmail("  User.Name+tag@Example.com ")).toBe("user.name+tag@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizeEmail("a".repeat(250) + "@example.com")).toBeNull();
  });

  it("creates a six-digit OTP and stores only a non-reversible hash", () => {
    const secret = "local-test-secret-with-at-least-32-characters";
    const result = createEmailOtp("person@example.com", secret);
    expect(result.code).toMatch(/^\d{6}$/);
    expect(result.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(matchesEmailOtp("person@example.com", result.code, result.hash, secret)).toBe(true);
    expect(matchesEmailOtp("person@example.com", "000000", result.hash, secret)).toBe(false);
    expect(matchesEmailOtp("other@example.com", result.code, result.hash, secret)).toBe(false);
  });

  it("reports missing email delivery configuration by variable name without exposing values", () => {
    const keys = ["EMAIL_OTP_HASH_SECRET", "RESEND_API_KEY", "EMAIL_FROM"] as const;
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      for (const key of keys) delete process.env[key];
      const missing = missingEmailOtpConfiguration({ firestoreAvailable: true, deliveryRequired: true });
      expect(missing).toEqual(["EMAIL_OTP_HASH_SECRET (32+ characters)", "RESEND_API_KEY", "EMAIL_FROM"]);
      expect(emailOtpConfigurationError(missing)).not.toContain("test");
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });
});
