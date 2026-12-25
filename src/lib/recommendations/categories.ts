import type { ServiceCategory } from "./types";

export const SERVICE_CATEGORIES: ServiceCategory[] = [
  { id: "mason", label: "Mason / Raj Mistri", hindiLabel: "राज मिस्त्री", aliases: ["mason", "raj mistri", "masonry", "brickwork", "ईंट", "राजमिस्त्री", "मकान बनाना", "घर बनाना"], related: ["construction_labour", "construction_helper", "plumber", "electrician", "painter", "carpenter"] },
  { id: "construction_labour", label: "Construction Labour", hindiLabel: "निर्माण मज़दूर", aliases: ["construction labour", "construction labor", "building worker", "निर्माण मजदूर", "मज़दूर"], related: ["mason", "construction_helper", "painter", "carpenter"] },
  { id: "construction_helper", label: "Construction Helper", hindiLabel: "निर्माण सहायक", aliases: ["construction helper", "mistri helper", "building helper", "निर्माण सहायक"], related: ["mason", "construction_labour"] },
  { id: "plumber", label: "Plumber", hindiLabel: "प्लंबर", aliases: ["plumber", "plumbing", "pipe", "नल", "पाइप", "पानी", "टंकी"], related: ["mason", "construction_labour"] },
  { id: "electrician", label: "Electrician", hindiLabel: "इलेक्ट्रीशियन", aliases: ["electrician", "electrical", "wiring", "बिजली", "तार", "पंखा"], related: ["mason", "construction_labour"] },
  { id: "painter", label: "Painter", hindiLabel: "पेंटर", aliases: ["painter", "painting", "paint", "पेंट", "रंगाई", "रंग"], related: ["mason", "construction_labour", "carpenter"] },
  { id: "carpenter", label: "Carpenter", hindiLabel: "बढ़ई", aliases: ["carpenter", "carpentry", "furniture", "बढ़ई", "लकड़ी", "दरवाजा"], related: ["mason", "construction_labour", "painter"] },
  { id: "home_repair", label: "Home Repairs", hindiLabel: "घर की मरम्मत", aliases: ["home repair", "repair", "fix", "घर की मरम्मत", "ठीक करना"], related: ["electrician", "plumber", "carpenter", "painter"] },
  { id: "appliance_repair", label: "Appliance Repair", hindiLabel: "उपकरण मरम्मत", aliases: ["appliance repair", "fridge", "washing machine", "मिक्सर", "फ्रिज", "वॉशिंग मशीन"], related: ["electrician"] },
  { id: "cleaning", label: "Cleaning", hindiLabel: "सफाई", aliases: ["cleaning", "cleaner", "सफाई", "साफ"], related: ["home_repair"] },
  { id: "gardening", label: "Gardening", hindiLabel: "बागवानी", aliases: ["gardener", "gardening", "बागवानी", "माली"], related: [] },
  { id: "pest_control", label: "Pest Control", hindiLabel: "कीट नियंत्रण", aliases: ["pest control", "termite", "cockroach", "दीमक", "कीड़े"], related: ["home_repair"] },
  { id: "vehicle_repair", label: "Vehicle Repair", hindiLabel: "वाहन मरम्मत", aliases: ["mechanic", "vehicle repair", "bike repair", "गाड़ी", "मोटरसाइकिल", "मैकेनिक"], related: [] },
  { id: "tailoring", label: "Tailoring", hindiLabel: "दर्जी", aliases: ["tailor", "tailoring", "alteration", "दर्जी", "कपड़े सिलना"], related: [] },
];

export const CATEGORY_BY_ID = new Map(SERVICE_CATEGORIES.map((category) => [category.id, category]));

export function validCategoryIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && CATEGORY_BY_ID.has(id)))];
}

export function getRelatedCategories(categoryIds: string[], limit = 8): ServiceCategory[] {
  const unique = [...new Set(categoryIds)];
  const related = new Set<string>();
  for (const id of unique) {
    for (const relatedId of CATEGORY_BY_ID.get(id)?.related ?? []) related.add(relatedId);
  }
  for (const id of unique) related.delete(id);
  return [...related].slice(0, limit).map((id) => CATEGORY_BY_ID.get(id)).filter((value): value is ServiceCategory => Boolean(value));
}

export function inferCategoryIds(text: string): string[] {
  const normalized = text.toLocaleLowerCase();
  return SERVICE_CATEGORIES.filter((category) => category.aliases.some((alias) => normalized.includes(alias.toLocaleLowerCase())) || normalized.includes(category.id.replaceAll("_", " "))).map((category) => category.id);
}
