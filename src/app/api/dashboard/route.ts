import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser } from "@/lib/firebase/server-auth";

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user) return NextResponse.json({ error: "Sign in to view your dashboard." }, { status: 401 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  if (user.role === "admin") {
    const pending = await db.collection("providers").where("status", "==", "pending").limit(100).get();
    return NextResponse.json({ user, pendingProviders: pending.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
  }
  const provider = user.role === "provider" ? await db.collection("providers").doc(user.uid).get() : null;
  const bookingsField = user.role === "customer" ? "customerId" : "providerId";
  const [bookingsSnapshot, searchesSnapshot, favouritesSnapshot] = await Promise.all([
    db.collection("bookings").where(bookingsField, "==", user.uid).limit(100).get(),
    user.role === "customer" ? db.collection("searchHistory").where("userId", "==", user.uid).limit(10).get() : Promise.resolve(null),
    user.role === "customer" ? db.collection("favourites").where("userId", "==", user.uid).limit(30).get() : Promise.resolve(null),
  ]);
  const bookings = bookingsSnapshot.docs.sort((a, b) => {
    const aTime = a.data().createdAt instanceof Timestamp ? (a.data().createdAt as Timestamp).toMillis() : 0;
    const bTime = b.data().createdAt instanceof Timestamp ? (b.data().createdAt as Timestamp).toMillis() : 0;
    return bTime - aTime;
  }).map((doc) => ({ id: doc.id, ...doc.data() }));
  const favourites = favouritesSnapshot ? await Promise.all(favouritesSnapshot.docs.map(async (doc) => {
    const providerId = doc.data().providerId;
    if (typeof providerId !== "string") return null;
    const result = await db.collection("providers").doc(providerId).get();
    const data = result.data();
    return result.exists && data?.status === "verified" && data.published === true
      ? { id: result.id, businessName: data.businessName }
      : null;
  })) : [];
  return NextResponse.json({
    user,
    provider: provider?.exists ? { id: provider.id, ...provider.data() } : null,
    bookings,
    recentSearches: searchesSnapshot?.docs.map((doc) => {
      const { query, location, createdAt } = doc.data();
      return { query, location, createdAt: createdAt instanceof Timestamp ? createdAt.toMillis() : null };
    }).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)) ?? [],
    favourites: favourites.filter(Boolean),
  });
}
