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
  "Guliston"
];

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
const CATALOG_CACHE_TTL_MS = 15000;

export function invalidateCatalogCache() {
  catalogCache = null;
  catalogCacheAt = 0;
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
    catalogCache = filtered;
    catalogCacheAt = now;
    return filtered;
  }
  return full;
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
