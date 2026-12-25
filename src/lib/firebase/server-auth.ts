import "server-only";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { getFirestoreAdmin, getFirebaseAdminApp, verifyBearerToken } from "./admin";
import { normalizeEmail } from "@/lib/identity/email";
import { normalizeIndianPhone } from "@/lib/identity/phone";

const ALLOWED_PROVIDER_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function imageContentMatches(bytes: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === "image/gif") return bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"));
  if (contentType === "image/webp") return bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

export type AppRole = "customer" | "provider" | "admin";

export type ServerUser = {
  uid: string;
  role: AppRole;
  email: string;
  emailVerified: boolean;
  displayName: string;
  phone: string;
  phoneVerified: boolean;
};

export async function getServerUser(request: Request): Promise<ServerUser | null> {
  const identity = await verifyBearerToken(request);
  const db = getFirestoreAdmin();
  if (!identity || !db) return null;

  const [user, account] = await Promise.all([
    getAuth(getFirebaseAdminApp()!).getUser(identity.uid),
    db.collection("users").doc(identity.uid).get(),
  ]);
  const data = account.data();
  if (!data || data.emailVerified !== true || data.phoneVerified !== true
    || !user.emailVerified || !user.phoneNumber
    || normalizeEmail(data.email) !== normalizeEmail(user.email)
    || normalizeIndianPhone(data.phone) !== normalizeIndianPhone(user.phoneNumber)) return null;
  const role = user.customClaims?.admin === true ? "admin" : data?.role === "customer" || data?.role === "provider" ? data.role : null;
  if (role !== "customer" && role !== "provider" && role !== "admin") return null;

  return {
    uid: identity.uid,
    role,
    email: user.email ?? "",
    emailVerified: user.emailVerified,
    displayName: typeof data?.displayName === "string" ? data.displayName : user.displayName ?? "",
    phone: user.phoneNumber ?? "",
    phoneVerified: Boolean(user.phoneNumber),
  };
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isProviderStorageUrl(value: string, uid: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  const isFirebaseStorage = url.protocol === "https:" && url.hostname === "firebasestorage.googleapis.com";
  const isLocalEmulator = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "9199";
  if (!isFirebaseStorage && !isLocalEmulator) return false;
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return false; }
  const objectName = path.split("/o/")[1];
  if (!objectName || !objectName.startsWith(`provider-assets/${uid}/`)) return false;
  const configuredBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  return isLocalEmulator || Boolean(configuredBucket && path.startsWith(`/v0/b/${configuredBucket}/o/`));
}

export async function verifyProviderStorageUrl(value: string, uid: string): Promise<boolean> {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (!isProviderStorageUrl(value, uid)) return false;
  const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
  if (!match) return false;
  let bucketName: string;
  let objectName: string;
  try {
    bucketName = decodeURIComponent(match[1]);
    objectName = decodeURIComponent(match[2]);
  } catch {
    return false;
  }
  if (!objectName.startsWith(`provider-assets/${uid}/`)) return false;
  const downloadToken = url.searchParams.get("token");
  if (!downloadToken) return false;
  const app = getFirebaseAdminApp();
  if (!app) return false;
  try {
    const file = getStorage(app).bucket(bucketName).file(objectName);
    const [metadata] = await file.getMetadata();
    const tokenValue = metadata.metadata?.firebaseStorageDownloadTokens;
    const fileTokens = typeof tokenValue === "string" ? tokenValue.split(",") : [];
    const size = Number(metadata.size);
    if (!fileTokens.includes(downloadToken) || typeof metadata.contentType !== "string"
      || !ALLOWED_PROVIDER_IMAGE_TYPES.has(metadata.contentType) || !Number.isFinite(size) || size > 5 * 1024 * 1024) return false;
    const [bytes] = await file.download();
    return imageContentMatches(bytes, metadata.contentType);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === 404 || error.code === "404")) return false;
    throw error;
  }
}
