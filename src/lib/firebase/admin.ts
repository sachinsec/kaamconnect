import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

let cachedApp: App | null | undefined;

export function getFirebaseAdminApp(): App | null {
  if (process.env.NODE_ENV === "production"
    && (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)) {
    throw new Error("Firebase emulator hosts must not be configured in production.");
  }
  if (cachedApp !== undefined) return cachedApp;
  const existing = getApps()[0];
  if (existing) return (cachedApp = existing);
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replaceAll("\\n", "\n");
  const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (projectId && clientEmail && privateKey) {
    cachedApp = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId, storageBucket });
  } else if (projectId) {
    cachedApp = initializeApp({ projectId, storageBucket });
  } else {
    cachedApp = null;
  }
  return cachedApp;
}

export function getFirestoreAdmin(): Firestore | null {
  const app = getFirebaseAdminApp();
  return app ? getFirestore(app) : null;
}

export async function verifyBearerToken(request: Request): Promise<{ uid: string; token: string } | null> {
  const app = getFirebaseAdminApp();
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!app || !token) return null;
  try {
    const decoded = await getAuth(app).verifyIdToken(token, true);
    return { uid: decoded.uid, token };
  } catch {
    return null;
  }
}

export function firebaseUnavailableResponse() {
  return Response.json({ error: "Service search is temporarily unavailable because Firebase server configuration is missing." }, { status: 503 });
}
