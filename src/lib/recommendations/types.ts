export type ServiceCategory = {
  id: string;
  label: string;
  hindiLabel: string;
  aliases: string[];
  related: string[];
};

export type SearchIntent = {
  query: string;
  mainCategory: string | null;
  projectType: string | null;
  requiredSkills: string[];
  relatedCategories: string[];
  location: string | null;
  minPrice?: number;
  maxPrice?: number;
  language: "en" | "hi" | "unknown";
};

export type ProviderService = {
  categoryId: string;
  subcategoryIds?: string[];
  skills?: string[];
  description?: string;
  minPrice?: number;
  maxPrice?: number;
};

export type RecommendationProvider = {
  id: string;
  businessName: string;
  ownerId: string;
  contactPhone?: string;
  description?: string;
  profilePhotoUrl?: string;
  portfolioImages?: string[];
  workingDays?: string[];
  availableHours?: string;
  status: "pending" | "verified" | "rejected" | "suspended";
  published: boolean;
  skills: string[];
  serviceCategoryIds: string[];
  services: ProviderService[];
  experienceYears?: number;
  location: { city?: string; district?: string; state?: string; pincode?: string; geohash?: string };
  serviceRadiusKm?: number;
  availability: { status: "available" | "busy" | "unavailable" | "unknown"; lastConfirmedAt?: number };
  rating?: { average: number; count: number };
  reviewCount?: number;
  trustScore?: number;
  createdAt?: number;
};

export type InteractionType = "profile_view" | "save" | "enquiry" | "booking_request" | "booking_completed" | "positive_review" | "cancellation" | "complaint" | "recommendation_impression";

export type UserInteraction = {
  userId: string;
  providerId: string;
  type: InteractionType;
  categoryIds?: string[];
  createdAt: number;
  bookingId?: string;
  reviewId?: string;
  outcome?: "customer_cancelled" | "provider_cancelled" | "resolved" | "unresolved";
  recommendationId?: string;
  section?: string;
  position?: number;
};

export type ProviderScore = {
  provider: RecommendationProvider;
  content: number;
  collaborative: number;
  context: number;
  trust: number;
  final: number;
  reasons: string[];
};

export type RecommendationWeights = {
  content: number;
  collaborative: number;
  context: number;
  trust: number;
};
