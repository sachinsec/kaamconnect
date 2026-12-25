import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const uid = process.argv[2];
const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replaceAll("\\n", "\n");

if (!uid || uid.includes("/") || uid.length > 128) {
  console.error("Usage: node scripts/set-admin.mjs <firebase-auth-uid>");
  process.exitCode = 1;
} else {
  const options = projectId ? { projectId } : {};
  const credential = clientEmail && privateKey ? cert({ projectId, clientEmail, privateKey }) : applicationDefault();
  const app = getApps()[0] ?? initializeApp({ ...options, credential });
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const user = await auth.getUser(uid);
  await Promise.all([
    auth.setCustomUserClaims(uid, { ...user.customClaims, admin: true }),
    firestore.collection("users").doc(uid).set({ role: "admin", email: user.email ?? "", updatedAt: new Date() }, { merge: true }),
  ]);
  console.log(`Granted admin access to Firebase Auth user ${uid}. Ask them to sign out and back in.`);
}
