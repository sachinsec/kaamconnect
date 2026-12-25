import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getFirestoreAdmin } from "@/lib/firebase/admin";
import { getServerUser, isProviderStorageUrl, verifyProviderStorageUrl } from "@/lib/firebase/server-auth";
import { normalizeEmail } from "@/lib/identity/email";
import { normalizeIndianPhone } from "@/lib/identity/phone";
import { validCategoryIds } from "@/lib/recommendations/categories";
import { consumeRateLimit, rateLimitedResponse } from "@/lib/security/rate-limit";

function strings(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems || value.some((entry) => typeof entry !== "string" || entry.trim().length > maxLength)) return null;
  return value.map((entry) => (entry as string).trim()).filter(Boolean);
}

export async function GET(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "provider") return NextResponse.json({ error: "A provider account is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  const snapshot = await db.collection("providers").where("ownerId", "==", user.uid).limit(1).get();
  if (snapshot.empty) return NextResponse.json({ provider: null });
  const provider = { ...snapshot.docs[0].data() };
  delete provider.ownerId;
  return NextResponse.json({ provider: { id: snapshot.docs[0].id, ...provider } });
}

export async function POST(request: Request) {
  const user = await getServerUser(request);
  if (!user || user.role !== "provider") return NextResponse.json({ error: "A provider account is required." }, { status: 403 });
  const db = getFirestoreAdmin();
  if (!db) return NextResponse.json({ error: "Firebase server configuration is unavailable." }, { status: 503 });
  if (!user.emailVerified || !user.phoneVerified) return NextResponse.json({ error: "Verify your account email and mobile number before provider onboarding." }, { status: 403 });
  const throttle = await consumeRateLimit(db, "provider-onboarding", user.uid, 10, 60 * 60 * 1000);
  if (!throttle.allowed) return rateLimitedResponse(throttle.retryAfterSeconds);

  let value: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const businessName = typeof value.businessName === "string" ? value.businessName.trim() : "";
  const phone = normalizeIndianPhone(user.phone);
  const email = normalizeEmail(user.email);
  const categoryIds = validCategoryIds(value.serviceCategoryIds);
  const skills = strings(value.skills, 30, 60);
  const description = typeof value.description === "string" ? value.description.trim() : "";
  const experienceYears = value.experienceYears;
  const locationValue = value.location && typeof value.location === "object" ? value.location as Record<string, unknown> : {};
  const city = typeof locationValue.city === "string" ? locationValue.city.trim() : "";
  const district = typeof locationValue.district === "string" ? locationValue.district.trim() : "";
  const state = typeof locationValue.state === "string" ? locationValue.state.trim() : "";
  const pincode = typeof locationValue.pincode === "string" ? locationValue.pincode.trim() : "";
  const serviceRadiusKm = value.serviceRadiusKm;
  const minPrice = value.minPrice;
  const maxPrice = value.maxPrice;
  const workingDays = strings(value.workingDays, 7, 20);
  const availableHours = typeof value.availableHours === "string" ? value.availableHours.trim() : "";
  const portfolioImages = strings(value.portfolioImages, 8, 2048);
  const profilePhotoUrl = typeof value.profilePhotoUrl === "string" ? value.profilePhotoUrl : "";
  const invalidFields: string[] = [];
  if (businessName.length < 2 || businessName.length > 100) invalidFields.push("businessName");
  if (!phone) invalidFields.push("phone");
  if (!email) invalidFields.push("email");
  if (categoryIds.length === 0) invalidFields.push("serviceCategoryIds");
  if (!skills || skills.length === 0) invalidFields.push("skills");
  if (description.length < 20 || description.length > 1500) invalidFields.push("description");
  if (typeof experienceYears !== "number" || !Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 80) invalidFields.push("experienceYears");
  if (city.length < 2 || city.length > 100) invalidFields.push("location.city");
  if (district.length < 2 || district.length > 100) invalidFields.push("location.district");
  if (state.length < 2 || state.length > 100) invalidFields.push("location.state");
  if (pincode && !/^\d{6}$/.test(pincode)) invalidFields.push("location.pincode");
  if (typeof serviceRadiusKm !== "number" || !Number.isFinite(serviceRadiusKm) || serviceRadiusKm < 1 || serviceRadiusKm > 500) invalidFields.push("serviceRadiusKm");
  if (typeof minPrice !== "number" || !Number.isFinite(minPrice) || minPrice < 0) invalidFields.push("minPrice");
  if (typeof maxPrice !== "number" || !Number.isFinite(maxPrice) || maxPrice < (typeof minPrice === "number" ? minPrice : 0) || maxPrice > 10_000_000) invalidFields.push("maxPrice");
  if (!workingDays || workingDays.length === 0) invalidFields.push("workingDays");
  if (!availableHours || availableHours.length > 80) invalidFields.push("availableHours");
  if (!portfolioImages) invalidFields.push("portfolioImages");
  if (!profilePhotoUrl || !isProviderStorageUrl(profilePhotoUrl, user.uid)) invalidFields.push("profilePhotoUrl");
  if (invalidFields.length || !phone || !email || !workingDays || !portfolioImages) {
    return NextResponse.json({ error: "Check the highlighted provider profile fields.", fields: invalidFields }, { status: 400 });
  }
  const [validPhoto, ...validPortfolio] = await Promise.all([profilePhotoUrl, ...portfolioImages].map((url) => verifyProviderStorageUrl(url, user.uid)));
  if (!validPhoto || validPortfolio.some((isValid) => !isValid)) {
    return NextResponse.json({ error: "Upload valid image files to your provider profile before submitting.", fields: [!validPhoto ? "profilePhotoUrl" : "", ...validPortfolio.map((valid, index) => valid ? "" : `portfolioImages.${index}`)].filter(Boolean) }, { status: 400 });
  }

  const providerRef = db.collection("providers").doc(user.uid);
  const existing = await providerRef.get();
  const providerData = {
    ownerId: user.uid,
    businessName,
    phone,
    email,
    profilePhotoUrl,
    serviceCategoryIds: categoryIds,
    skills,
    description,
    experienceYears,
    location: {
      city,
      district,
      state,
      pincode,
    },
    serviceRadiusKm,
    services: categoryIds.map((categoryId) => ({ categoryId, skills, description, minPrice, maxPrice })),
    workingDays,
    availableHours,
    portfolioImages,
    availability: { status: "unknown" },
    status: existing.exists ? existing.data()?.status ?? "pending" : "pending",
    published: existing.exists ? existing.data()?.published === true : false,
    onboardingComplete: true,
    createdAt: existing.data()?.createdAt ?? Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
  const activeServices = providerData.status === "verified" && providerData.published;
  const existingServices = await db.collection("services").where("providerId", "==", user.uid).get();
  const batch = db.batch();
  existingServices.docs.forEach((service) => batch.delete(service.ref));
  categoryIds.forEach((categoryId) => {
    batch.set(db.collection("services").doc(`${user.uid}_${categoryId}`), {
      providerId: user.uid,
      categoryId,
      skills,
      description,
      minPrice,
      maxPrice,
      active: activeServices,
      updatedAt: Timestamp.now(),
    });
  });
  batch.set(providerRef, providerData, { merge: true });
  await batch.commit();
  return NextResponse.json({ providerId: providerRef.id, status: providerData.status }, { status: existing.exists ? 200 : 201 });
}
