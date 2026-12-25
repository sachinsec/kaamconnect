type EmailOtpConfigurationOptions = {
  firestoreAvailable: boolean;
  deliveryRequired: boolean;
};

/** Return names only; never expose configured secret values in API responses. */
export function missingEmailOtpConfiguration({ firestoreAvailable, deliveryRequired }: EmailOtpConfigurationOptions): string[] {
  const missing: string[] = [];
  const secret = process.env.EMAIL_OTP_HASH_SECRET;
  if (!secret || secret.length < 32) missing.push("EMAIL_OTP_HASH_SECRET (32+ characters)");
  if (deliveryRequired) {
    if (!process.env.RESEND_API_KEY?.trim()) missing.push("RESEND_API_KEY");
    if (!process.env.EMAIL_FROM?.trim()) missing.push("EMAIL_FROM");
  }
  if (!firestoreAvailable) missing.push("FIREBASE_ADMIN_PROJECT_ID and Firebase Admin credentials/ADC");
  return missing;
}

export function emailOtpConfigurationError(missing: string[]): string {
  return `Email verification is not configured on the server. Missing or invalid settings: ${missing.join(", ")}.`;
}
