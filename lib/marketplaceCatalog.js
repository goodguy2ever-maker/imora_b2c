import { hasSupabase, supabase } from "./supabase.js";

export const UZBEKISTAN_REGIONS = [
  { region: "Toshkent shahri", cities: ["Toshkent", "Chilonzor", "Yunusobod", "Mirzo Ulug‘bek", "Yakkasaroy", "Sergeli"] },
  { region: "Toshkent viloyati", cities: ["Nurafshon", "Chirchiq", "Olmaliq", "Angren", "Qibray", "Zangiota"] },
  { region: "Farg‘ona viloyati", cities: ["Farg‘ona", "Qo‘qon", "Marg‘ilon", "Quvasoy"] },
  { region: "Andijon viloyati", cities: ["Andijon", "Asaka", "Shahrixon"] },
  { region: "Namangan viloyati", cities: ["Namangan", "Chust", "Kosonsoy"] },
  { region: "Samarqand viloyati", cities: ["Samarqand", "Kattaqo‘rg‘on", "Urgut"] },
  { region: "Buxoro viloyati", cities: ["Buxoro", "G‘ijduvon", "Kogon"] },
  { region: "Qashqadaryo viloyati", cities: ["Qarshi", "Shahrisabz", "Kitob"] },
  { region: "Surxondaryo viloyati", cities: ["Termiz", "Denov", "Sherobod"] },
  { region: "Xorazm viloyati", cities: ["Urganch", "Xiva", "Hazorasp"] },
  { region: "Navoiy viloyati", cities: ["Navoiy", "Zarafshon", "Nurota"] },
  { region: "Jizzax viloyati", cities: ["Jizzax", "Zomin", "G‘allaorol"] },
  { region: "Sirdaryo viloyati", cities: ["Guliston", "Yangiyer", "Sirdaryo"] },
  { region: "Qoraqalpog‘iston", cities: ["Nukus", "Xo‘jayli", "Beruniy"] }
];

export const ALL_CITIES = [
  "Toshkent",
  "Farg‘ona",
  "Samarqand",
  "Buxoro",
  "Andijon",
  "Namangan",
  "Qo‘qon",
  "Nukus",
  "Urganch",
  "Qarshi",
  "Navoiy",
  "Termiz",
  "Jizzax",
  "Guliston",
  "Beruniy",
  "Xiva",
  "Chirchiq",
  "Olmaliq",
  "Marg‘ilon"
];

export const CITY_CENTERS = {
  "Toshkent": { lat: 41.2995, lng: 69.2401 },
  "Chilonzor": { lat: 41.2752, lng: 69.2036 },
  "Yunusobod": { lat: 41.3667, lng: 69.2869 },
  "Mirzo Ulug‘bek": { lat: 41.3358, lng: 69.3364 },
  "Yakkasaroy": { lat: 41.2856, lng: 69.2554 },
  "Sergeli": { lat: 41.2248, lng: 69.2226 },
  "Nurafshon": { lat: 41.0319, lng: 69.3422 },
  "Chirchiq": { lat: 41.4689, lng: 69.5822 },
  "Olmaliq": { lat: 40.8447, lng: 69.5983 },
  "Angren": { lat: 41.0167, lng: 70.1436 },
  "Farg‘ona": { lat: 40.3864, lng: 71.7864 },
  "Marg‘ilon": { lat: 40.4711, lng: 71.7247 },
  "Andijon": { lat: 40.7821, lng: 72.3442 },
  "Asaka": { lat: 40.6419, lng: 72.2389 },
  "Namangan": { lat: 40.9983, lng: 71.6726 },
  "Qo‘qon": { lat: 40.5286, lng: 70.9425 },
  "Nukus": { lat: 42.4531, lng: 59.6103 },
  "Beruniy": { lat: 41.6911, lng: 60.7525 },
  "Urganch": { lat: 41.5503, lng: 60.6317 },
  "Xiva": { lat: 41.3783, lng: 60.3639 },
  "Qarshi": { lat: 38.8606, lng: 65.7975 },
  "Shahrisabz": { lat: 39.0578, lng: 66.8342 },
  "Navoiy": { lat: 40.1039, lng: 65.3792 },
  "Termiz": { lat: 37.2242, lng: 67.2783 },
  "Denov": { lat: 38.2672, lng: 67.8989 },
  "Jizzax": { lat: 40.1158, lng: 67.8422 },
  "Guliston": { lat: 40.4897, lng: 68.7842 },
  "Samarqand": { lat: 39.6542, lng: 66.9597 },
  "Buxoro": { lat: 39.7747, lng: 64.4286 },
  "G‘ijduvon": { lat: 40.1006, lng: 64.6778 }
};

export function resolveListingCoords(city = "Toshkent", seedId = 1, rawLat = null, rawLng = null) {
  const latNum = rawLat !== null && rawLat !== undefined && rawLat !== "" ? Number(rawLat) : NaN;
  const lngNum = rawLng !== null && rawLng !== undefined && rawLng !== "" ? Number(rawLng) : NaN;
  if (Number.isFinite(latNum) && Number.isFinite(lngNum) && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180) {
    return { lat: Number(latNum.toFixed(6)), lng: Number(lngNum.toFixed(6)), hasExactCoords: true };
  }
  const base = CITY_CENTERS[city] || CITY_CENTERS["Toshkent"];
  const n = Math.abs(Number(seedId) || 1);
  const angle = (n * 137.5) * (Math.PI / 180);
  const radius = 0.008 + ((n % 5) * 0.004);
  return {
    lat: Number((base.lat + Math.sin(angle) * radius).toFixed(6)),
    lng: Number((base.lng + Math.cos(angle) * (radius * 1.25)).toFixed(6)),
    hasExactCoords: false
  };
}

export const LISTING_KIND_TO_TYPE = {
  service: "service",
  product: "material",
  rental: "equipment"
};

export const TYPE_TO_LISTING_KIND = {
  service: "service",
  material: "product",
  equipment: "rental"
};

export const LISTING_KIND_LABELS = {
  service: "Usta / brigada",
  product: "Material sotuvchi",
  rental: "Texnika ijarasi"
};

export const MODERATION_STATUSES = new Set(["draft", "pending", "approved", "rejected", "paused"]);

export function moderationToLegacyStatus(modStatus) {
  if (modStatus === "approved") return "Published";
  if (modStatus === "rejected" || modStatus === "paused" || modStatus === "draft") return "Rejected";
  return "Moderation";
}

export function legacyToModerationStatus(row) {
  if (row?.moderation_status && MODERATION_STATUSES.has(row.moderation_status)) {
    return row.moderation_status;
  }
  if (row?.status === "Published") return "approved";
  if (row?.status === "Rejected") return "rejected";
  return "pending";
}

const CYRILLIC_TO_LATIN = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh",
  ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya",
  ў: "o", қ: "q", ғ: "g", ҳ: "h"
};

/**
 * Normalizes Uzbek Latin, Cyrillic, and Russian query strings for cross-script matching.
 */
export function normalizeSearchText(raw) {
  const lower = String(raw || "")
    .toLowerCase()
    .replace(/['‘’`ʻ]/g, "")
    .replace(/o‘|o'|g‘|g'/g, m => m[0]);
  let out = "";
  for (const ch of lower) {
    out += CYRILLIC_TO_LATIN[ch] !== undefined ? CYRILLIC_TO_LATIN[ch] : ch;
  }
  return out.replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ").trim();
}

function toHashtagToken(raw) {
  const cleaned = normalizeSearchText(raw);
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

/**
 * Builds display/search hashtags from selected category, service, region, and partner type.
 */
export function buildListingHashtags({ itemName = "", categoryName = "", city = "", masterKind = "", listingKind = "service" }) {
  const tags = [];
  const pushTag = label => {
    const token = toHashtagToken(label);
    if (token && token.length >= 2) {
      const tag = `#${token}`;
      if (!tags.includes(tag)) tags.push(tag);
    }
  };
  pushTag(itemName);
  pushTag(categoryName);
  pushTag(city);
  if (listingKind === "service") {
    pushTag(masterKind === "brigade" ? "Brigada" : "YakkaUsta");
  } else if (listingKind === "rental") {
    pushTag("TexnikaIjarasi");
  } else {
    pushTag("QurilishMateriallari");
  }
  return tags.slice(0, 6);
}

let catalogCache = null;
let catalogCacheAt = 0;
let catalogPending = null;
let catalogGeneration = 0;
const CATALOG_CACHE_TTL_MS = 15000;

export function invalidateCatalogCache() {
  catalogGeneration++;
  catalogCache = null;
  catalogCacheAt = 0;
  catalogPending = null;
}

/**
 * Loads active categories, items, and multilingual synonyms from Supabase with short-TTL caching.
 */
export async function getMarketplaceCatalog(includeInactive = false) {
  if (!hasSupabase()) {
    return { categories: [], items: [], synonyms: [] };
  }
  const now = Date.now();
  if (!includeInactive && catalogCache && now - catalogCacheAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache;
  }
  if (!includeInactive && catalogPending) return catalogPending;
  const generation = catalogGeneration;
  const load = async () => {
  const [catRes, itemRes, synRes] = await Promise.all([
    supabase.from("marketplace_categories").select("*").order("sort_order", { ascending: true }).order("id", { ascending: true }),
    supabase.from("marketplace_items").select("*").order("sort_order", { ascending: true }).order("id", { ascending: true }),
    supabase.from("search_synonyms").select("*").order("id", { ascending: true })
  ]);
  if (catRes.error) throw catRes.error;
  if (itemRes.error) throw itemRes.error;
  if (synRes.error) throw synRes.error;

  const full = {
    categories: catRes.data || [],
    items: itemRes.data || [],
    synonyms: synRes.data || []
  };
  if (!includeInactive) {
    const filtered = {
      categories: full.categories.filter(c => c.is_active !== false),
      items: full.items.filter(i => i.is_active !== false),
      synonyms: full.synonyms.filter(s => s.is_active !== false)
    };
    if (generation === catalogGeneration) {
      catalogCache = filtered;
      catalogCacheAt = Date.now();
    }
    return filtered;
  }
  return full;
  };
  if (includeInactive) return load();
  const pending = load().finally(() => {
    if (catalogPending === pending) catalogPending = null;
  });
  catalogPending = pending;
  return pending;
}

/**
 * Expands a search string into normalized terms using database synonyms (Latin, Cyrillic, Russian).
 */
export function expandSearchTerms(query, synonyms = [], domain = "all") {
  const rawLower = String(query || "").toLowerCase().trim();
  const norm = normalizeSearchText(query);
  if (!norm && !rawLower) return { rawLower: "", normalized: "", expandedTerms: [], matchedItemIds: new Set() };

  const expanded = new Set();
  if (norm) expanded.add(norm);
  const matchedItemIds = new Set();

  for (const synRow of synonyms || []) {
    if (synRow.domain && synRow.domain !== "all" && domain !== "all" && synRow.domain !== domain) {
      continue;
    }
    const variants = [synRow.canonical_term, ...(Array.isArray(synRow.synonyms) ? synRow.synonyms : [])];
    const hit = variants.some(v => {
      const nv = normalizeSearchText(v);
      return (nv && (nv.includes(norm) || norm.includes(nv))) || (rawLower && String(v).toLowerCase().includes(rawLower));
    });
    if (hit) {
      variants.forEach(v => {
        const nv = normalizeSearchText(v);
        if (nv) expanded.add(nv);
      });
      if (synRow.item_id) matchedItemIds.add(Number(synRow.item_id));
    }
  }

  return { rawLower, normalized: norm, expandedTerms: [...expanded], matchedItemIds };
}

export function buildPublishedSnapshot(row) {
  return {
    business: row.business || "",
    type: row.type || "material",
    type_label: row.type_label || "",
    listing_kind: row.listing_kind || TYPE_TO_LISTING_KIND[row.type] || "product",
    category_id: row.category_id || null,
    item_id: row.item_id || null,
    catalog_key: row.catalog_key || null,
    title: row.title || "",
    price: Number(row.price) || 0,
    unit: row.unit || "dona",
    stock: Number(row.stock) || 0,
    phone: row.phone || "",
    region: row.region || "",
    city: row.city || "Toshkent",
    work_areas: Array.isArray(row.work_areas) ? row.work_areas : [],
    note: row.note || "",
    delivery_available: Boolean(row.delivery_available),
    delivery_terms: row.delivery_terms || "",
    brand_model: row.brand_model || "",
    with_operator: typeof row.with_operator === "boolean" ? row.with_operator : null,
    min_rental_period: row.min_rental_period || "",
    availability_status: row.availability_status || "available",
    photos: Array.isArray(row.photos) ? row.photos : [],
    hashtags: Array.isArray(row.hashtags) ? row.hashtags : []
  };
}

export function hasMaterialEditChange(existingRow, nextValues) {
  const fields = [
    ["title", String(existingRow.title || "") !== String(nextValues.title || "")],
    ["price", Number(existingRow.price || 0) !== Number(nextValues.price || 0)],
    ["unit", String(existingRow.unit || "") !== String(nextValues.unit || "")],
    ["category_id", Number(existingRow.category_id || 0) !== Number(nextValues.category_id || 0)],
    ["item_id", Number(existingRow.item_id || 0) !== Number(nextValues.item_id || 0)],
    ["city", String(existingRow.city || "") !== String(nextValues.city || "")],
    ["note", String(existingRow.note || "") !== String(nextValues.note || "")],
    ["brand_model", String(existingRow.brand_model || "") !== String(nextValues.brand_model || "")],
    ["photos", JSON.stringify(existingRow.photos || []) !== JSON.stringify(nextValues.photos || [])]
  ];
  return fields.some(([, changed]) => changed);
}
