import type { AppRole } from "@/lib/firebase/server-auth";

export type MarketplaceTimestamp = Date | { seconds: number; nanoseconds: number };
export type ProviderStatus = "pending" | "verified" | "rejected" | "suspended";
export type AvailabilityStatus = "available" | "busy" | "unavailable" | "unknown";
export type BookingStatus = "pending" | "accepted" | "rejected" | "cancelled" | "completed";

export type UserProfile = {
  uid: string;
  role: AppRole;
  displayName: string;
  email: string;
  phone: string;
  createdAt: MarketplaceTimestamp;
  updatedAt: MarketplaceTimestamp;
};

export type MarketplaceService = {
  id: string;
  providerId: string;
  categoryId: string;
  skills: string[];
  description: string;
  minPrice: number;
  maxPrice: number;
  active: boolean;
  createdAt?: MarketplaceTimestamp;
  updatedAt: MarketplaceTimestamp;
};

export type ProviderProfile = {
  id: string;
  ownerId: string;
  businessName: string;
  phone: string;
  email: string;
  profilePhotoUrl: string;
  serviceCategoryIds: string[];
  skills: string[];
  description: string;
  experienceYears: number;
  location: { city: string; district: string; state: string; pincode: string };
  serviceRadiusKm: number;
  workingDays: string[];
  availableHours: string;
  portfolioImages: string[];
  availability: { status: AvailabilityStatus; lastConfirmedAt?: MarketplaceTimestamp };
  status: ProviderStatus;
  published: boolean;
  createdAt: MarketplaceTimestamp;
  updatedAt: MarketplaceTimestamp;
};

export type BookingRecord = {
  id: string;
  customerId: string;
  providerId: string;
  serviceId: string;
  serviceCategoryId: string;
  description: string;
  requestedDate: string;
  requestedTime: string;
  address: string;
  budget: number;
  status: BookingStatus;
  createdAt: MarketplaceTimestamp;
  updatedAt: MarketplaceTimestamp;
};

export type FavouriteRecord = {
  id: string;
  userId: string;
  providerId: string;
  createdAt: MarketplaceTimestamp;
};

export type SearchHistoryRecord = {
  id: string;
  userId: string;
  query: string;
  categoryIds: string[];
  location: string | null;
  createdAt: MarketplaceTimestamp;
};

export type ReviewRecord = {
  id: string;
  customerId: string;
  providerId: string;
  bookingId: string;
  rating: number;
  comment: string;
  published: boolean;
  createdAt: MarketplaceTimestamp;
};
