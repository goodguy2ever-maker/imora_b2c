import { hasSupabase, supabase } from "./supabase.js";
import {
  ALL_CITIES,
  LISTING_KIND_LABELS,
  LISTING_KIND_TO_TYPE,
  TYPE_TO_LISTING_KIND,
  buildListingHashtags,
  buildPublishedSnapshot,
  getMarketplaceCatalog,
  legacyToModerationStatus,
  moderationToLegacyStatus,
  resolveListingCoords
} from "./marketplaceCatalog.js";

export function maskPhoneForGuest(phone) {
  return phone ? "+998 •• ••• •• ••" : "";
}

export function sanitizeMediaUrl(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s) && s.length <= 450000) return s;
  if (/^https:\/\/.+/i.test(s) && s.length <= 500) return s;
  if (/^\/api\/media\/tg\/[A-Za-z0-9_-]{12,180}$/.test(s)) return s;
  return "";
}

export function sanitizeMediaList(rawList, maxCount = 6) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    const clean = sanitizeMediaUrl(item);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function serializePartnerProfile(profile, userRow = null, selectedServices = [], includeContact = true) {
  if (!profile) return null;
  const realPhone = profile.phone || userRow?.phone || "";
  const workAreas = Array.isArray(profile.work_areas) && profile.work_areas.length
    ? profile.work_areas
    : [profile.city || userRow?.city || "Toshkent"];
  const activities = Array.isArray(profile.business_activities) ? profile.business_activities : [];
  const photos = sanitizeMediaList(profile.portfolio_photos, 6);

  return {
    id: String(profile.id),
    userId: profile.user_id,
    partnerType: profile.partner_type,
    masterKind: profile.master_kind || (profile.partner_type === "master" ? "solo" : null),
    displayName: profile.display_name || userRow?.name || "",
    contactPerson: profile.contact_person || userRow?.name || "",
    phone: includeContact ? realPhone : maskPhoneForGuest(realPhone),
    phoneLocked: !includeContact,
    region: profile.region || "Toshkent shahri",
    city: profile.city || userRow?.city || "Toshkent",
    address: profile.address || "",
    lat: profile.lat !== null && profile.lat !== undefined ? Number(profile.lat) : null,
    lng: profile.lng !== null && profile.lng !== undefined ? Number(profile.lng) : null,
    workAreas,
    experienceYears: Number(profile.experience_years) || 0,
    brigadeName: profile.brigade_name || "",
    teamSize: Number(profile.team_size) || 1,
    teamMembers: Array.isArray(profile.team_members) ? profile.team_members : [],
    avatarUrl: sanitizeMediaUrl(profile.avatar_url),
    bio: profile.bio || "",
    portfolioPhotos: photos,
    deliveryAvailable: Boolean(profile.delivery_available),
    deliveryTerms: profile.delivery_terms || "",
    businessActivities: activities,
    identityVerified: Boolean(profile.identity_verified),
    status: profile.status || "active",
    telegramLinked: Boolean(userRow?.telegram_id),
    telegramUsername: userRow?.telegram_username || "",
    selectedServices: (selectedServices || []).map(s => ({
      categoryId: Number(s.category_id),
      itemId: Number(s.item_id)
    })),
    createdAt: profile.created_at || null,
    updatedAt: profile.updated_at || null
  };
}

export function serializeMarketplaceListing(row, {
  categoriesById = new Map(),
  itemsById = new Map(),
  partnersByUserId = new Map(),
  usersById = new Map(),
  includeContact = true,
  forOwnerOrAdmin = false
} = {}) {
  const modStatus = legacyToModerationStatus(row);
  // If an approved listing was edited and sits in pending re-review, show the previously approved snapshot publicly.
  const source = !forOwnerOrAdmin && modStatus === "pending" && row.published_snapshot
    ? { ...row, ...row.published_snapshot }
    : row;

  const listingKind = source.listing_kind || TYPE_TO_LISTING_KIND[source.type] || "product";
  const category = source.category_id ? categoriesById.get(Number(source.category_id)) : null;
  const item = source.item_id ? itemsById.get(Number(source.item_id)) : null;
  const partner = source.user_id ? partnersByUserId.get(Number(source.user_id)) : null;
  const userRow = source.user_id ? usersById.get(Number(source.user_id)) : null;

  const realPhone = source.phone || partner?.phone || userRow?.phone || "";
  const realOwnerPhone = source.owner_phone || realPhone;
  const photos = sanitizeMediaList(source.photos, 6);
  const workAreas = Array.isArray(source.work_areas) && source.work_areas.length
    ? source.work_areas
    : (Array.isArray(partner?.work_areas) && partner.work_areas.length ? partner.work_areas : [source.city || "Toshkent"]);

  const hashtags = Array.isArray(source.hashtags) && source.hashtags.length
    ? source.hashtags
    : buildListingHashtags({
        itemName: item?.name || source.title || "",
        categoryName: category?.name || "",
        city: source.city || "Toshkent",
        masterKind: partner?.master_kind || "solo",
        listingKind
      });

  const coords = resolveListingCoords(
    source.city || "Toshkent",
    row.id,
    source.lat ?? partner?.lat,
    source.lng ?? partner?.lng
  );

  return {
    id: String(row.id),
    userId: row.user_id || null,
    partnerId: row.partner_id ? String(row.partner_id) : (partner ? String(partner.id) : null),
    business: source.business || partner?.display_name || userRow?.name || "",
    type: source.type || LISTING_KIND_TO_TYPE[listingKind] || "material",
    listingKind,
    typeLabel: source.type_label || LISTING_KIND_LABELS[listingKind] || "E’lon",
    categoryId: source.category_id ? Number(source.category_id) : null,
    categoryName: category?.name || "",
    categoryIcon: category?.icon || "",
    itemId: source.item_id ? Number(source.item_id) : null,
    itemName: item?.name || "",
    catalogKey: source.catalog_key || item?.catalog_key || "",
    title: source.title || item?.name || "",
    price: Number(source.price) || 0,
    unit: source.unit || item?.default_unit || "dona",
    stock: Number(source.stock) || 0,
    phone: includeContact ? realPhone : maskPhoneForGuest(realPhone),
    ownerPhone: includeContact ? realOwnerPhone : "",
    phoneLocked: !includeContact,
    region: source.region || partner?.region || "",
    city: source.city || "Toshkent",
    address: source.address || partner?.address || "",
    lat: coords.lat,
    lng: coords.lng,
    hasExactCoords: coords.hasExactCoords,
    workAreas,
    note: source.note || "",
    deliveryAvailable: Boolean(source.delivery_available || partner?.delivery_available),
    deliveryTerms: source.delivery_terms || partner?.delivery_terms || "",
    brandModel: source.brand_model || "",
    withOperator: typeof source.with_operator === "boolean" ? source.with_operator : null,
    minRentalPeriod: source.min_rental_period || "",
    availabilityStatus: source.availability_status || "available",
    photos,
    hashtags,
    status: row.status || moderationToLegacyStatus(modStatus),
    moderationStatus: modStatus,
    rejectionReason: forOwnerOrAdmin ? (row.rejection_reason || "") : "",
    hasApprovedSnapshot: Boolean(row.published_snapshot),
    viewsCount: Number(row.views_count) || 0,
    partner: partner
      ? {
          partnerType: partner.partner_type,
          masterKind: partner.master_kind,
          displayName: partner.display_name,
          brigadeName: partner.brigade_name,
          experienceYears: Number(partner.experience_years) || 1,
          teamSize: Number(partner.team_size) || 1,
          avatarUrl: sanitizeMediaUrl(partner.avatar_url),
          identityVerified: Boolean(partner.identity_verified),
          portfolioPhotos: sanitizeMediaList(partner.portfolio_photos, 4)
        }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || null
  };
}

export async function loadListingJoinContext() {
  const catalog = await getMarketplaceCatalog(false);
  const categoriesById = new Map(catalog.categories.map(c => [Number(c.id), c]));
  const itemsById = new Map(catalog.items.map(i => [Number(i.id), i]));
  return { catalog, categoriesById, itemsById };
}

export async function fetchPartnersAndUsersMap(db, userIds = []) {
  const uniqueIds = [...new Set((userIds || []).filter(Boolean).map(Number))];
  const partnersByUserId = new Map();
  const usersById = new Map();
  if (!uniqueIds.length) return { partnersByUserId, usersById };

  const [pRes, uRes] = await Promise.all([
    db.from("partner_profiles").select("*").in("user_id", uniqueIds),
    db.from("users").select("id, name, phone, city, role, telegram_id, telegram_username, is_blocked").in("id", uniqueIds)
  ]);
  for (const p of pRes.data || []) partnersByUserId.set(Number(p.user_id), p);
  for (const u of uRes.data || []) usersById.set(Number(u.id), u);
  return { partnersByUserId, usersById };
}

export async function recordModerationLog({
  db,
  listingId,
  moderatorUserId = null,
  fromStatus = "",
  toStatus,
  reason = "",
  snapshot = null
}) {
  try {
    await db.from("moderation_logs").insert({
      listing_id: listingId,
      moderator_user_id: moderatorUserId,
      from_status: fromStatus,
      to_status: toStatus,
      reason: String(reason || "").slice(0, 600),
      snapshot_json: snapshot
    });
  } catch (err) {
    console.warn("Moderation log insert warning:", err.message);
  }
}

/**
 * Sends a deduplicated Telegram notification to a partner and tracks delivery/failures in DB.
 */
export async function notifyPartnerEvent({
  userId = null,
  telegramId = null,
  listingId = null,
  eventType,
  dedupeKey,
  text,
  replyMarkup = null
}) {
  if (!hasSupabase() || !telegramId || !text) return false;
  try {
    if (dedupeKey) {
      const { data: existing } = await supabase
        .from("telegram_notifications")
        .select("id, status, attempts")
        .eq("dedupe_key", dedupeKey)
        .maybeSingle();
      if (existing?.status === "sent") return false;
    }

    const { data: notifRow } = await supabase
      .from("telegram_notifications")
      .upsert(
        {
          user_id: userId,
          telegram_id: telegramId,
          listing_id: listingId,
          event_type: eventType,
          dedupe_key: dedupeKey || null,
          payload: { text, replyMarkup },
          status: "pending"
        },
        { onConflict: "dedupe_key" }
      )
      .select("id, attempts")
      .maybeSingle();

    const { sendBotMessage } = await import("./telegramBot.js");
    const extra = { parse_mode: "Markdown" };
    if (replyMarkup) extra.reply_markup = replyMarkup;

    try {
      await sendBotMessage(telegramId, text, extra);
      if (notifRow?.id) {
        await supabase
          .from("telegram_notifications")
          .update({
            status: "sent",
            attempts: Number(notifRow.attempts || 0) + 1,
            sent_at: new Date().toISOString(),
            error_message: ""
          })
          .eq("id", notifRow.id);
      }
      return true;
    } catch (sendErr) {
      if (notifRow?.id) {
        await supabase
          .from("telegram_notifications")
          .update({
            status: "failed",
            attempts: Number(notifRow.attempts || 0) + 1,
            error_message: String(sendErr.message || "Send failed").slice(0, 400)
          })
          .eq("id", notifRow.id);
      }
      console.warn("Partner Telegram notify failed:", sendErr.message);
      return false;
    }
  } catch (err) {
    console.warn("Partner notification tracking error:", err.message);
    return false;
  }
}

export async function ensurePartnerProfileForUser(db, userRow, partnerType, patch = {}) {
  const safeType = partnerType === "business" ? "business" : "master";
  const nowIso = new Date().toISOString();

  const { data: existing } = await db
    .from("partner_profiles")
    .select("*")
    .eq("user_id", userRow.id)
    .maybeSingle();

  const payload = {
    user_id: userRow.id,
    partner_type: patch.partnerType || existing?.partner_type || safeType,
    master_kind: patch.masterKind !== undefined
      ? patch.masterKind
      : (existing?.master_kind || (safeType === "master" ? "solo" : null)),
    display_name: patch.displayName !== undefined ? patch.displayName : (existing?.display_name || userRow.name || ""),
    contact_person: patch.contactPerson !== undefined ? patch.contactPerson : (existing?.contact_person || userRow.name || ""),
    phone: patch.phone !== undefined ? patch.phone : (existing?.phone || userRow.phone || ""),
    region: patch.region !== undefined ? patch.region : (existing?.region || "Toshkent shahri"),
    city: patch.city !== undefined ? patch.city : (existing?.city || userRow.city || ALL_CITIES[0]),
    address: patch.address !== undefined ? patch.address : (existing?.address || ""),
    lat: patch.lat !== undefined ? patch.lat : (existing?.lat ?? null),
    lng: patch.lng !== undefined ? patch.lng : (existing?.lng ?? null),
    work_areas: Array.isArray(patch.workAreas) ? patch.workAreas : (existing?.work_areas || [userRow.city || "Toshkent"]),
    experience_years: patch.experienceYears !== undefined ? patch.experienceYears : (existing?.experience_years ?? 1),
    brigade_name: patch.brigadeName !== undefined ? patch.brigadeName : (existing?.brigade_name || ""),
    team_size: patch.teamSize !== undefined ? patch.teamSize : (existing?.team_size ?? 1),
    team_members: Array.isArray(patch.teamMembers) ? patch.teamMembers : (existing?.team_members || []),
    avatar_url: patch.avatarUrl !== undefined ? patch.avatarUrl : (existing?.avatar_url || ""),
    bio: patch.bio !== undefined ? patch.bio : (existing?.bio || ""),
    portfolio_photos: Array.isArray(patch.portfolioPhotos) ? patch.portfolioPhotos : (existing?.portfolio_photos || []),
    delivery_available: patch.deliveryAvailable !== undefined ? Boolean(patch.deliveryAvailable) : Boolean(existing?.delivery_available),
    delivery_terms: patch.deliveryTerms !== undefined ? patch.deliveryTerms : (existing?.delivery_terms || ""),
    business_activities: Array.isArray(patch.businessActivities)
      ? patch.businessActivities
      : (existing?.business_activities?.length ? existing.business_activities : (safeType === "business" ? ["product"] : [])),
    updated_at: nowIso
  };

  const { data: saved, error } = await db
    .from("partner_profiles")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();
  if (error) throw error;

  // Upgrade customer -> provider without ever granting admin privileges
  if (userRow.role === "customer") {
    await db.from("users").update({ role: "provider", updated_at: nowIso }).eq("id", userRow.id);
  }
  return saved;
}
