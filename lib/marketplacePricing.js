// IMORA Marketplace -> BOQ Dynamic Pricing Engine
// 1) Standardized catalog keys & unit normalization
// 2) Published-only filtering + outlier guardrails around baseline
// 3) Median / P25 / P75 aggregation with 3-tier fallback (City -> National*Region -> Base)

export const CATALOG_ITEMS = {
  material: [
    { key: "brick", label: "Pishiq g‘isht", unit: "dona", packUnit: "poddon", packQty: 400, pattern: /g['‘’`]?isht|kirpich/i },
    { key: "gazoblock", label: "Gazoblok / Penoblok", unit: "blok", packUnit: "poddon", packQty: 40, pattern: /gazoblo|penoblo|gazobeton/i },
    { key: "monolith", label: "Monolit / Karkas blok", unit: "blok", packUnit: "poddon", packQty: 40, pattern: /monolit/i },
    { key: "cement", label: "Sement M400/M500", unit: "qop", packUnit: "tonna", packQty: 20, pattern: /sement|tsement|m400|m500/i },
    { key: "concrete", label: "Tayyor beton M250/M300", unit: "m³", pattern: /\bbeton\b/i },
    { key: "rebar", label: "Armatura A500C", unit: "tonna", pattern: /armatura|xlist|prokat/i },
    { key: "sand", label: "Qurilish qumi", unit: "m³", pattern: /\bqum\b/i },
    { key: "gravel", label: "Shag‘al / Sheben", unit: "m³", pattern: /shag|sheben|graviy/i },
    { key: "roof", label: "Tom qoplama (Cherepitsa/Profnastil)", unit: "m²", pattern: /tom|cherepitsa|profnastil|shifer/i },
    { key: "insulation", label: "Issiqlik / Gidroizolyatsiya", unit: "m²", pattern: /izolyats|bazalt|penoplast|penopolistirol|membrana/i },
    { key: "windows", label: "Deraza / Eshik", unit: "ta", pattern: /deraza|eshik|akfa|pvc/i },
    { key: "engineering", label: "Elektr va santexnika to‘plami", unit: "m²", pattern: /elektr|kabel|santexnik|truba|isitish|kotel/i },
    { key: "finishing", label: "Ichki pardoz / Kafel / Bo‘yoq", unit: "m²", pattern: /pardoz|kafel|suvoq|shpaklyovka|bo['‘’`]?yoq|laminat/i }
  ],
  equipment: [
    { key: "excavator", label: "Ekskavator", unit: "kun", pattern: /ekskavator|qazish/i },
    { key: "mixer", label: "Beton mikser", unit: "kun", pattern: /mikser|mixer/i },
    { key: "truck", label: "Yuk mashina / Samosval", unit: "kun", pattern: /yuk|samosval|kamaz|howo/i },
    { key: "crane", label: "Avtokran", unit: "kun", pattern: /kran|avtokran/i },
    { key: "tools", label: "Qurilish asboblari (Perforator/Nivelir)", unit: "kun", pattern: /perforator|bolgarka|nivelir|asbob/i }
  ],
  service: [
    { key: "foundation", label: "Poydevorchi brigada", unit: "loyiha", pattern: /poydevor/i },
    { key: "mason", label: "G‘isht teruvchi (banno)", unit: "m²", pattern: /teruvchi|banno|kladka/i },
    { key: "concrete_work", label: "Beton ustasi", unit: "loyiha", pattern: /betonchi|beton usta/i },
    { key: "roofer", label: "Tom yopuvchi usta", unit: "m²", pattern: /tomchi|tom yop/i },
    { key: "electric", label: "Elektrik", unit: "m²", pattern: /elektrik|elektr/i },
    { key: "plumber", label: "Santexnik", unit: "m²", pattern: /santexnik|isitish/i },
    { key: "plaster", label: "Suvoqchi / Pardozchi", unit: "m²", pattern: /suvoq|pardoz|malyar/i },
    { key: "tiler", label: "Kafel ustasi", unit: "m²", pattern: /kafel/i }
  ]
};

const ALL_CATALOG_MAP = new Map();
for (const [groupType, items] of Object.entries(CATALOG_ITEMS)) {
  for (const item of items) {
    ALL_CATALOG_MAP.set(item.key, { ...item, groupType });
  }
}

export function getCatalogItem(key) {
  return ALL_CATALOG_MAP.get(String(key || "").trim()) || null;
}

export function inferCatalogKey({ type, title = "", catalogKey = "" }) {
  const explicit = String(catalogKey || "").trim();
  if (explicit && ALL_CATALOG_MAP.has(explicit)) return explicit;
  const list = CATALOG_ITEMS[type] || [];
  const hay = String(title || "").toLowerCase();
  for (const item of list) {
    if (item.pattern.test(hay)) return item.key;
  }
  return "";
}

function normalizeUnit(unit) {
  return String(unit || "")
    .toLowerCase()
    .trim()
    .replace(/m2|m\^2|kv\.?m|м²|м2/g, "m²")
    .replace(/m3|m\^3|kub|м³|м3/g, "m³")
    .replace(/t\b|tn|ton/g, "tonna")
    .replace(/shtuk|sht/g, "dona")
    .replace(/sutka/g, "kun");
}

export function normalizeListingUnitPrice(listing, targetItem) {
  const rawPrice = Number(listing?.price || 0);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0 || !targetItem) return null;

  const u = normalizeUnit(listing.unit);
  const targetU = normalizeUnit(targetItem.unit);
  if (u === targetU) return rawPrice;

  // Safe deterministic conversions (e.g. poddon -> dona/blok, tonna -> qop, smena/soat -> kun)
  if (targetItem.packUnit && u.includes(targetItem.packUnit) && targetItem.packQty > 0) {
    return rawPrice / targetItem.packQty;
  }
  if (targetItem.key === "cement" && u === "tonna") {
    return rawPrice / 20; // 20 x 50kg bag = 1 ton
  }
  if (targetItem.key === "rebar" && u === "kg") {
    return rawPrice * 1000;
  }
  if (targetU === "kun" && u === "soat") {
    return rawPrice * 8;
  }
  if (targetU === "kun" && u === "smena") {
    return rawPrice;
  }
  // Ignore incompatible units (e.g. "loyiha" vs "m²") so estimates are never skewed
  return null;
}

function quantile(sortedNums, q) {
  if (!sortedNums.length) return 0;
  if (sortedNums.length === 1) return sortedNums[0];
  const pos = (sortedNums.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sortedNums[base + 1] !== undefined) {
    return sortedNums[base] + rest * (sortedNums[base + 1] - sortedNums[base]);
  }
  return sortedNums[base];
}

export function resolveMarketplacePricing({
  listings = [],
  city = "Toshkent",
  regionFactor = 1,
  basePrices = {},
  rentPerDay = {},
  masterCatalog = []
}) {
  const published = (listings || []).filter(item => (item.status || "Published") === "Published");

  const resolvedMaterials = { ...basePrices };
  const resolvedRent = { ...rentPerDay };
  const masterRates = {};
  (masterCatalog || []).forEach(m => {
    masterRates[m.key] = m.rate;
  });

  const priceSources = {};
  const offersByKey = {};
  let cityBackedCount = 0;
  let nationalBackedCount = 0;

  for (const item of ALL_CATALOG_MAP.values()) {
    const baseline =
      item.groupType === "material"
        ? Number(basePrices[item.key] || 0)
        : item.groupType === "equipment"
          ? Number(rentPerDay[item.key] || 0)
          : Number((masterRates[item.key === "concrete_work" ? "concrete" : item.key] || 0) * regionFactor);

    if (!baseline) continue;

    // Outlier guardrail: only accept prices within [0.55x .. 1.55x] of baseline
    const minValid = baseline * 0.55;
    const maxValid = baseline * 1.55;

    const matchingAll = published
      .filter(l => {
        const key = inferCatalogKey({ type: l.type, title: l.title, catalogKey: l.catalogKey || l.catalog_key });
        return key === item.key;
      })
      .map(l => {
        const normalizedPrice = normalizeListingUnitPrice(l, item);
        return normalizedPrice !== null ? { listing: l, normalizedPrice: Math.round(normalizedPrice) } : null;
      })
      .filter(x => x && x.normalizedPrice >= minValid && x.normalizedPrice <= maxValid);

    const matchingCity = matchingAll.filter(x => String(x.listing.city || "").trim() === String(city || "").trim());

    let effectivePrice = baseline;
    let p25 = Math.round(baseline * 0.84);
    let median = baseline;
    let p75 = Math.round(baseline * 1.24);
    let sourceType = "base-catalog";
    let sourceLabel = "SHNK / Logova bazaviy narxi";
    let sampleCount = 0;

    if (matchingCity.length >= 1) {
      const sorted = matchingCity.map(x => x.normalizedPrice).sort((a, b) => a - b);
      median = Math.round(quantile(sorted, 0.5));
      p25 = sorted.length >= 2 ? Math.round(quantile(sorted, 0.25)) : Math.round(median * 0.9);
      p75 = sorted.length >= 2 ? Math.round(quantile(sorted, 0.75)) : Math.round(median * 1.15);
      effectivePrice = median;
      sourceType = "city-market";
      sourceLabel = `${city} · ${sorted.length} ta do‘kon medianasi`;
      sampleCount = sorted.length;
      cityBackedCount += 1;
    } else if (matchingAll.length >= 1) {
      const sorted = matchingAll.map(x => Math.round(x.normalizedPrice * regionFactor)).sort((a, b) => a - b);
      median = Math.round(quantile(sorted, 0.5));
      p25 = sorted.length >= 2 ? Math.round(quantile(sorted, 0.25)) : Math.round(median * 0.9);
      p75 = sorted.length >= 2 ? Math.round(quantile(sorted, 0.75)) : Math.round(median * 1.15);
      effectivePrice = median;
      sourceType = "national-market";
      sourceLabel = `Bozor medianasi (${sorted.length} ta e’lon · ×hudud)`;
      sampleCount = sorted.length;
      nationalBackedCount += 1;
    }

    const storeOffers = (matchingCity.length ? matchingCity : matchingAll)
      .slice()
      .sort((a, b) => a.normalizedPrice - b.normalizedPrice)
      .slice(0, 6)
      .map(x => ({
        id: String(x.listing.id),
        business: x.listing.business,
        title: x.listing.title,
        city: x.listing.city,
        price: Number(x.listing.price || 0),
        unit: x.listing.unit,
        normalizedPrice: x.normalizedPrice,
        stock: Number(x.listing.stock || 0),
        phone: x.listing.phone || "",
        phoneLocked: Boolean(x.listing.phoneLocked)
      }));

    if (item.groupType === "material") resolvedMaterials[item.key] = effectivePrice;
    else if (item.groupType === "equipment") resolvedRent[item.key] = effectivePrice;
    else {
      const masterKey = item.key === "concrete_work" ? "concrete" : item.key;
      masterRates[masterKey] = Math.round(effectivePrice / Math.max(0.5, regionFactor));
    }

    priceSources[item.key] = {
      key: item.key,
      label: item.label,
      unit: item.unit,
      sourceType,
      sourceLabel,
      sampleCount,
      effectivePrice,
      p25,
      median,
      p75
    };
    offersByKey[item.key] = storeOffers;
  }

  const summaryLabel = cityBackedCount > 0
    ? `${city}dagi ${cityBackedCount} ta kategoriya jonli bozor narxi + SHNK baza`
    : nationalBackedCount > 0
      ? `Respublika bozoridan ${nationalBackedCount} ta jonli narx + SHNK baza`
      : "SHNK va Logova bozor bazaviy narxlari";

  return {
    resolvedMaterials,
    resolvedRent,
    resolvedMasterRates: masterRates,
    priceSources,
    offersByKey,
    marketSummary: {
      city,
      cityBackedCount,
      nationalBackedCount,
      summaryLabel
    }
  };
}
