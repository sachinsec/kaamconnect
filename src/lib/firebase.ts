/**
 * Compatibility exports for legacy imports. Initialization is centralized in
 * `firebase/client`, which safely returns null until public Firebase settings
 * are configured and connects emulators only in the browser.
 */
import { getFirebaseApp, getFirebaseAuth, getFirebaseFirestore, getFirebaseStorage } from "./firebase/client";

const app = getFirebaseApp();

export const auth = getFirebaseAuth();
export const db = getFirebaseFirestore();
export const storage = getFirebaseStorage();
export default app;
