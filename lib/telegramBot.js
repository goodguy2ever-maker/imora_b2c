import crypto from "node:crypto";
import { hasSupabase, randomCode, supabase } from "./supabase.js";
import { getCatalogItem, inferCatalogKey } from "./marketplacePricing.js";
import {
  ALL_CITIES,
  LISTING_KIND_LABELS,
  LISTING_KIND_TO_TYPE,
  UZBEKISTAN_REGIONS,
  buildListingHashtags,
  getMarketplaceCatalog,
  moderationToLegacyStatus
} from "./marketplaceCatalog.js";
import { ensurePartnerProfileForUser, notifyPartnerEvent, recordModerationLog } from "./partnerService.js";

const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
let botUsername = (process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "").trim();
let pollingActive = false;
let updateOffset = 0;

function getPublicSiteUrl() {
  return (process.env.PUBLIC_SITE_URL || "https://www.imoraspace.uz").replace(/\/+$/, "");
}

export function parseAdminTelegramIds() {
  return new Set(
    String(process.env.ADMIN_TELEGRAM_IDS || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
  );
}

export function isAdminTelegramId(telegramId) {
  return Boolean(telegramId) && parseAdminTelegramIds().has(String(telegramId));
}

export function isTelegramConfigured() {
  return Boolean(BOT_TOKEN);
}

export function getBotUsername() {
  return botUsername;
}

async function callTelegram(method, payload = {}) {
  if (!BOT_TOKEN) return null;
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35000)
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.description || `Telegram API error (${method})`);
  }
  return data.result;
}

export async function ensureBotUsername() {
  if (botUsername) return botUsername;
  if (!BOT_TOKEN) return "";
  try {
    const me = await callTelegram("getMe");
    if (me?.username) botUsername = me.username;
  } catch (err) {
    console.error("Telegram getMe xatoligi:", err.message);
  }
  return botUsername;
}

export function sendBotMessage(chatId, text, extra = {}) {
  return callTelegram("sendMessage", { chat_id: chatId, text, ...extra });
}

/**
 * Fetches a Telegram photo binary server-side so BOT_TOKEN is never exposed to clients.
 */
export async function fetchTelegramMedia(fileId) {
  if (!BOT_TOKEN || !/^[A-Za-z0-9_-]{12,180}$/.test(String(fileId || ""))) {
    return null;
  }
  const fileInfo = await callTelegram("getFile", { file_id: fileId });
  if (!fileInfo?.file_path) return null;
  const fileRes = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${fileInfo.file_path}`, {
    signal: AbortSignal.timeout(20000)
  });
  if (!fileRes.ok) return null;
  const arrayBuffer = await fileRes.arrayBuffer();
  const contentType = fileRes.headers.get("content-type") || "image/jpeg";
  return { buffer: Buffer.from(arrayBuffer), contentType };
}

/**
 * Normalizes Uzbekistan and international phone numbers to canonical +digits format.
 */
export function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 9 && /^[0-9]{9}$/.test(digits)) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith("998")) return `+${digits}`;
  if (digits.length >= 9 && digits.length <= 15) return `+${digits}`;
  return "";
}

export async function findUserByPhone(rawPhone) {
  if (!hasSupabase()) return null;
  const normalized = normalizePhone(rawPhone);
  const digits = String(rawPhone || "").replace(/\D/g, "");
  const last9 = digits.length >= 9 ? digits.slice(-9) : "";
  const matches = val => {
    const vNorm = normalizePhone(val);
    const vDigits = String(val || "").replace(/\D/g, "");
    if (normalized && vNorm === normalized) return true;
    if (last9 && vDigits.endsWith(last9)) return true;
    return false;
  };

  const { data: users, error } = await supabase.from("users").select("*").limit(500);
  if (!error && users?.length) {
    const found = users.find(u => u.telegram_id && matches(u.phone));
    if (found) return found;
  }

  // Fallback: check partner_profiles.phone -> resolve linked users row
  const { data: partners } = await supabase.from("partner_profiles").select("user_id, phone").limit(500);
  const matchedPartner = (partners || []).find(p => matches(p.phone));
  if (matchedPartner?.user_id) {
    const { data: userRow } = await supabase
      .from("users")
      .select("*")
      .eq("id", matchedPartner.user_id)
      .maybeSingle();
    if (userRow?.telegram_id) return userRow;
  }
  return null;
}

function formatMoney(value) {
  const num = Math.round(Number(value) || 0);
  return num > 0 ? `${num.toLocaleString("uz-UZ")} so‘m` : "Kelishiladi";
}

function tgDisplayName(from) {
  const full = [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim();
  return full || (from?.username ? `@${from.username}` : `Foydalanuvchi ${from?.id || ""}`.trim());
}

export function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 999999));
}

async function getBotState(telegramId) {
  if (!hasSupabase()) return { telegram_id: telegramId, step: "idle", draft: {} };
  const { data } = await supabase
    .from("telegram_bot_states")
    .select("*")
    .eq("telegram_id", telegramId)
    .maybeSingle();
  return data || { telegram_id: telegramId, step: "idle", draft: {} };
}

async function setBotState(telegramId, step, draft = {}) {
  if (!hasSupabase()) return;
  await supabase.from("telegram_bot_states").upsert(
    { telegram_id: telegramId, step, draft, updated_at: new Date().toISOString() },
    { onConflict: "telegram_id" }
  );
}

async function clearBotState(telegramId) {
  await setBotState(telegramId, "idle", {});
}

async function getDbUser(telegramId) {
  if (!hasSupabase()) return null;
  const { data } = await supabase.from("users").select("*").eq("telegram_id", telegramId).maybeSingle();
  return data || null;
}

async function getPartnerByUserId(userId) {
  if (!hasSupabase() || !userId) return null;
  const { data } = await supabase.from("partner_profiles").select("*").eq("user_id", userId).maybeSingle();
  return data || null;
}

async function upsertDbUser(from, overrides = {}) {
  const nowIso = new Date().toISOString();
  const existing = await getDbUser(from.id);

  // Security: self-service bot flows cannot elevate a user to admin unless configured in ADMIN_TELEGRAM_IDS
  let safeRole = overrides.role !== undefined ? overrides.role : (existing?.role || "customer");
  if (isAdminTelegramId(from.id)) safeRole = "admin";
  else if (safeRole === "admin" && existing?.role !== "admin") safeRole = "provider";

  const payload = {
    telegram_id: from.id,
    telegram_username: from.username || existing?.telegram_username || "",
    name: overrides.name || existing?.name || tgDisplayName(from),
    city: overrides.city || existing?.city || "Toshkent",
    role: safeRole,
    phone: overrides.phone !== undefined ? overrides.phone : (existing?.phone || ""),
    profile_completed: overrides.profile_completed !== undefined
      ? Boolean(overrides.profile_completed)
      : Boolean(existing?.profile_completed),
    last_login_at: nowIso,
    updated_at: nowIso
  };

  const { data, error } = await supabase
    .from("users")
    .upsert(payload, { onConflict: "telegram_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

/* ==================== ADMIN & SYSTEM NOTIFICATIONS ==================== */

export async function notifyAdminsNewListing(listing) {
  const admins = [...parseAdminTelegramIds()];
  if (!BOT_TOKEN || !admins.length) return;
  const kind = listing.listing_kind || "product";
  const text =
    `🆕 Yangi e’lon moderatsiyada (#${listing.id})\n\n` +
    `• Tur: ${LISTING_KIND_LABELS[kind] || listing.type_label || kind}\n` +
    `• Hamkor: ${listing.business}\n` +
    `• Nomi: ${listing.title}\n` +
    `• Narx: ${formatMoney(listing.price)} / ${listing.unit}\n` +
    `• Hudud: ${listing.city}\n` +
    `• Tel: ${listing.phone || "-"}`;

  const extra = {
    reply_markup: {
      inline_keyboard: [[
        { text: "✅ Tasdiqlash", callback_data: `adm_approve:${listing.id}` },
        { text: "⛔ Rad etish", callback_data: `adm_reject:${listing.id}` }
      ]]
    }
  };
  await Promise.allSettled(admins.map(id => sendBotMessage(id, text, extra)));
}

export async function notifyAdminsNewOrder(order) {
  const admins = [...parseAdminTelegramIds()];
  if (!BOT_TOKEN || !admins.length) return;
  const text =
    `🛒 Yangi buyurtma (${order.order_code || order.id})\n\n` +
    `• Mahsulot: ${order.item} (${order.qty || "-"})\n` +
    `• Sotuvchi: ${order.supplier || "-"}\n` +
    `• Mijoz tel: ${order.customer_snapshot?.phone || order.phone || "-"}`;
  await Promise.allSettled(admins.map(id => sendBotMessage(id, text)));
}

export async function notifyAdminsNewBuilder(profile, userRow) {
  const admins = [...parseAdminTelegramIds()];
  if (!BOT_TOKEN || !admins.length) return;
  const text =
    `👷 Yangi quruvchi / hamkor anketasi\n\n` +
    `• Nomi: ${profile.company_name || profile.display_name}\n` +
    `• Shahar: ${profile.city}\n` +
    `• Tel: ${userRow?.phone || profile.phone || "-"}`;
  await Promise.allSettled(admins.map(id => sendBotMessage(id, text)));
}

export async function notifyAdminsPremiumRequest(user, limitInfo = {}) {
  const admins = [...parseAdminTelegramIds()];
  if (!BOT_TOKEN || !admins.length) return false;
  const text =
    `💎 Premium so‘rovi (#${user.id})\n\n` +
    `• Foydalanuvchi: ${user.name || "Mijoz"}\n` +
    `• Tel: ${user.phone || "-"}\n` +
    `• Telegram: ${user.telegramUsername ? `@${user.telegramUsername}` : `ID: ${user.telegramId || "-"}`}\n` +
    `• Shahar: ${user.city || "-"}\n` +
    `• Oylik loyihalar: ${limitInfo.used ?? 5} / ${limitInfo.limit ?? 5}\n\n` +
    `Logova → Foydalanuvchilar bo‘limidan «Premium berish» tugmasini bosing.`;
  await Promise.allSettled(admins.map(id => sendBotMessage(id, text)));
  return true;
}

export async function notifyUserPremiumStatus(telegramId, enabled) {
  if (!BOT_TOKEN || !telegramId) return;
  const text = enabled
    ? `💎 Tabriklaymiz!\n\nIMORA hisobingizga Premium statusi faollashtirildi. Endi oylik cheklovsiz uy loyihalarini yaratishingiz mumkin.`
    : `ℹ️ IMORA hisobingiz oddiy (oyiga 5 ta bepul loyiha) tarifiga o‘tkazildi.`;
  await sendBotMessage(telegramId, text).catch(() => {});
}

// Preserved export for backward compatibility with existing tender API imports
export async function notifyBuildersNewTender() {
  return;
}

/* ==================== KEYBOARDS & MENUS ==================== */

function roleChoiceKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "👷 Usta sifatida qo‘shilish", callback_data: "pstart:master" }],
      [{ text: "🏪 Biznes hamkor sifatida qo‘shilish", callback_data: "pstart:business" }],
      [{ text: "🏠 Oddiy foydalanuvchi (Uy quruvchi)", callback_data: "role:customer" }]
    ]
  };
}

function masterMenuKeyboard(isBrigade = false) {
  const rows = [
    [{ text: "👤 Profilim", callback_data: "mmenu:profile" }, { text: "🛠 Xizmatlarim", callback_data: "mmenu:services" }],
    [{ text: "➕ Xizmat qo‘shish", callback_data: "lst_start:service" }, { text: "🖼 Ish namunalari", callback_data: "mmenu:photos" }]
  ];
  if (isBrigade) {
    rows.push([{ text: "👥 Brigadam", callback_data: "mmenu:brigade" }, { text: "📋 E’lon holati", callback_data: "menu:my_listings" }]);
  } else {
    rows.push([{ text: "📋 E’lon holati", callback_data: "menu:my_listings" }]);
  }
  rows.push([{ text: "🌐 Kabinetni ochish", url: getPublicSiteUrl() }]);
  return { inline_keyboard: rows };
}

function businessMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "🏪 Biznes profilim", callback_data: "bmenu:profile" }],
      [{ text: "🧱 Mahsulotlarim", callback_data: "bmenu:products" }, { text: "➕ Mahsulot qo‘shish", callback_data: "lst_start:product" }],
      [{ text: "🚜 Texnika ijarasi", callback_data: "bmenu:rentals" }, { text: "➕ Texnika qo‘shish", callback_data: "lst_start:rental" }],
      [{ text: "📋 E’lon holati", callback_data: "menu:my_listings" }],
      [{ text: "🌐 Kabinetni ochish", url: getPublicSiteUrl() }]
    ]
  };
}

function customerMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "👷 Usta sifatida qo‘shilish", callback_data: "pstart:master" }],
      [{ text: "🏪 Biznes hamkor sifatida qo‘shilish", callback_data: "pstart:business" }],
      [{ text: "🌐 Saytni ochish", url: getPublicSiteUrl() }]
    ]
  };
}

function regionKeyboard(prefix) {
  const rows = [];
  for (let i = 0; i < UZBEKISTAN_REGIONS.length; i += 2) {
    rows.push(
      UZBEKISTAN_REGIONS.slice(i, i + 2).map((r, offset) => ({
        text: r.region,
        callback_data: `${prefix}:${i + offset}`
      }))
    );
  }
  return { inline_keyboard: rows };
}

function regionCitiesKeyboard(regionIdx, prefix) {
  const reg = UZBEKISTAN_REGIONS[regionIdx] || UZBEKISTAN_REGIONS[0];
  const rows = [];
  for (let i = 0; i < reg.cities.length; i += 2) {
    rows.push(
      reg.cities.slice(i, i + 2).map(city => ({
        text: city,
        callback_data: `${prefix}:${city}`
      }))
    );
  }
  return { inline_keyboard: rows };
}

async function sendMainMenu(chatId, user) {
  const partner = await getPartnerByUserId(user.id);
  if (partner?.partner_type === "master") {
    const kindLabel = partner.master_kind === "brigade" ? `Brigada (${partner.team_size} kishi)` : "Yakka usta";
    await sendBotMessage(
      chatId,
      `👷 *IMORA Usta Kabineti*\n\n` +
        `• Ism / Brigada: ${partner.brigade_name || partner.display_name || user.name}\n` +
        `• Turi: ${kindLabel}\n` +
        `• Hudud: ${partner.region || ""} · ${partner.city || user.city}\n` +
        `• Telefon: ${partner.phone || user.phone || "-"}\n\n` +
        `Bot orqali yangi xizmat qo‘shing, ish namunalari yuklang yoki e’lon holatini kuzating:`,
      { parse_mode: "Markdown", reply_markup: masterMenuKeyboard(partner.master_kind === "brigade") }
    );
    return;
  }

  if (partner?.partner_type === "business") {
    const acts = (partner.business_activities || [])
      .map(a => (a === "rental" ? "Texnika ijarasi" : "Material sotish"))
      .join(" + ") || "Material sotish";
    await sendBotMessage(
      chatId,
      `🏪 *IMORA Biznes Hamkor Kabineti*\n\n` +
        `• Kompaniya: ${partner.display_name || user.name}\n` +
        `• Mas’ul: ${partner.contact_person || user.name}\n` +
        `• Yo‘nalish: ${acts}\n` +
        `• Hudud: ${partner.city || user.city}\n` +
        `• Telefon: ${partner.phone || user.phone || "-"}\n\n` +
        `Mahsulot yoki texnika ijarasi e’lonlarini boshqaring:`,
      { parse_mode: "Markdown", reply_markup: businessMenuKeyboard() }
    );
    return;
  }

  await sendBotMessage(
    chatId,
    `🏠 *IMORA Kabinetingiz*\n\n` +
      `• Ism: ${user.name}\n` +
      `• Shahar: ${user.city}\n` +
      `• Telefon: ${user.phone || "Kiritilmagan"}\n\n` +
      `Hamkor sifatida xizmat yoki mahsulot joylash uchun quyidan tanlang:`,
    { parse_mode: "Markdown", reply_markup: customerMenuKeyboard() }
  );

  if (!user.phone) {
    await sendBotMessage(
      chatId,
      "📲 Saytga telefon raqam bilan kirganda 6 xonali kod avtomatik kelishi uchun bir marta raqamingizni ulang:",
      {
        reply_markup: {
          keyboard: [[{ text: "📱 Telefon raqamni ulash (Kod olish)", request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      }
    );
  }
}

/* ==================== PARTNER ONBOARDING (MASTER & BUSINESS) ==================== */

async function startMasterOnboarding(chatId, from) {
  await setBotState(from.id, "m_kind", { partnerType: "master", selectedItemIds: [], workAreas: [] });
  await sendBotMessage(
    chatId,
    "👷 *Usta sifatida ro‘yxatdan o‘tish — 1/5 qadam*\n\nUsta turini tanlang:",
    {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [{ text: "👤 Yakka usta", callback_data: "mkind:solo" }],
          [{ text: "👷 Brigada", callback_data: "mkind:brigade" }],
          [{ text: "❌ Bekor qilish", callback_data: "flow:cancel" }]
        ]
      }
    }
  );
}

async function startBusinessOnboarding(chatId, from) {
  const existing = await getDbUser(from.id);
  const draft = { partnerType: "business", activities: [] };
  await setBotState(from.id, "b_company", draft);
  const rows = [];
  if (existing?.name) {
    rows.push([{ text: `✅ "${existing.name}" nomidan foydalanish`, callback_data: "b_use_name" }]);
  }
  rows.push([{ text: "❌ Bekor qilish", callback_data: "flow:cancel" }]);
  await sendBotMessage(
    chatId,
    "🏪 *Biznes hamkor registratsiyasi — 1/7 qadam*\n\nTadbirkor yoki kompaniya nomini kiriting:",
    { parse_mode: "Markdown", reply_markup: { inline_keyboard: rows } }
  );
}

async function showMasterServiceCategories(chatId, telegramId, draft) {
  const catalog = await getMarketplaceCatalog(false);
  const masterCats = catalog.categories.filter(c => c.domain === "master");
  const selectedIds = new Set((draft.selectedItemIds || []).map(Number));

  const rows = [];
  for (let i = 0; i < masterCats.length; i += 2) {
    rows.push(
      masterCats.slice(i, i + 2).map(c => ({
        text: `${c.icon || "🛠"} ${c.name}`,
        callback_data: `mcat:${c.id}`
      }))
    );
  }
  if (selectedIds.size > 0) {
    rows.push([{ text: `✅ Tanlovni yakunlash (${selectedIds.size} ta xizmat) →`, callback_data: "msvc_done" }]);
  }
  rows.push([{ text: "⬅️ Orqaga", callback_data: "mback:profile" }]);

  await setBotState(telegramId, "m_services", draft);
  await sendBotMessage(
    chatId,
    `🛠 *3/5 qadam: Mutaxassislik va xizmatlarni tanlang*\n\nTanlangan xizmatlar: *${selectedIds.size} ta*\nKategoriyani bosib o‘zingiz bajaradigan xizmatlarni belgilang:`,
    { parse_mode: "Markdown", reply_markup: { inline_keyboard: rows } }
  );
}

async function showCategoryServicesChecklist(chatId, telegramId, draft, categoryId) {
  const catalog = await getMarketplaceCatalog(false);
  const cat = catalog.categories.find(c => Number(c.id) === Number(categoryId));
  const items = catalog.items.filter(i => Number(i.category_id) === Number(categoryId));
  const selectedIds = new Set((draft.selectedItemIds || []).map(Number));

  const rows = items.map(item => {
    const picked = selectedIds.has(Number(item.id));
    return [{ text: `${picked ? "✅" : "⬜"} ${item.name} (${item.default_unit})`, callback_data: `msvc_tgl:${categoryId}:${item.id}` }];
  });
  rows.push([{ text: "⬅️ Kategoriyalarga qaytish", callback_data: "msvc_cats" }]);
  if (selectedIds.size > 0) {
    rows.push([{ text: `✅ Davom etish (${selectedIds.size} ta xizmat) →`, callback_data: "msvc_done" }]);
  }

  await sendBotMessage(
    chatId,
    `*${cat?.name || "Xizmatlar"}* bo‘limidan o‘zingiz bajaradigan xizmatlarni tanlang:`,
    { parse_mode: "Markdown", reply_markup: { inline_keyboard: rows } }
  );
}

async function promptNextMasterServiceDetail(chatId, telegramId, draft) {
  const queue = draft.svcQueue || [];
  const idx = Number(draft.svcIndex || 0);
  if (idx >= queue.length) {
    // Step 5: Final Review before sending to moderation
    await setBotState(telegramId, "m_review", draft);
    const itemsSummary = (draft.svcDetails || [])
      .map((s, n) => `${n + 1}. *${s.itemName}* — ${formatMoney(s.price)} / ${s.unit} (${(s.photos || []).length} ta rasm)`)
      .join("\n");
    await sendBotMessage(
      chatId,
      `📋 *5/5 qadam: Ma’lumotlarni tekshiring*\n\n` +
        `• Turi: ${draft.masterKind === "brigade" ? `Brigada (${draft.brigadeName}, ${draft.teamSize} kishi)` : "Yakka usta"}\n` +
        `• Ism: ${draft.name}\n` +
        `• Telefon: ${draft.phone}\n` +
        `• Hudud: ${draft.region} · ${draft.city}\n` +
        `• Tajriba: ${draft.experienceYears} yil\n\n` +
        `*Xizmatlar:*\n${itemsSummary}`,
      {
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✅ Moderatorga yuborish", callback_data: "m_submit_all" }],
            [{ text: "🛠 Xizmatlarni qayta tanlash", callback_data: "msvc_cats" }],
            [{ text: "❌ Bekor qilish", callback_data: "flow:cancel" }]
          ]
        }
      }
    );
    return;
  }

  const currentItemId = queue[idx];
  const catalog = await getMarketplaceCatalog(false);
  const item = catalog.items.find(i => Number(i.id) === Number(currentItemId));
  const cat = item ? catalog.categories.find(c => Number(c.id) === Number(item.category_id)) : null;

  draft.currentSvc = {
    itemId: Number(currentItemId),
    categoryId: Number(item?.category_id || 0),
    itemName: item?.name || "Xizmat",
    categoryName: cat?.name || "",
    defaultUnit: item?.default_unit || "m²",
    allowedUnits: Array.isArray(item?.allowed_units) && item.allowed_units.length ? item.allowed_units : ["m²", "kelishiladi"],
    photos: [],
    workAreas: draft.workAreas?.length ? draft.workAreas : [draft.city || "Toshkent"]
  };
  await setBotState(telegramId, "m_svc_price", draft);
  await sendBotMessage(
    chatId,
    `💰 *4/5 qadam (${idx + 1}/${queue.length}): ${draft.currentSvc.itemName}*\n\nXizmat narxini so‘mda yozing (masalan: \`85000\`), yoki «Kelishiladi» tugmasini bosing:`,
    {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [[{ text: "🤝 Kelishiladi (0)", callback_data: "msvc_price_neg" }]]
      }
    }
  );
}

/* ==================== UNIFIED BOT LISTING WIZARD ==================== */

async function startListingWizard(chatId, from, user, listingKind = "product") {
  const catalog = await getMarketplaceCatalog(false);
  const domain = listingKind === "service" ? "master" : (listingKind === "rental" ? "rental" : "material");
  const cats = catalog.categories.filter(c => c.domain === domain);
  const partner = await getPartnerByUserId(user.id);

  const draft = {
    listingKind,
    domain,
    business: partner?.display_name || user.name,
    city: partner?.city || user.city || "Toshkent",
    region: partner?.region || "",
    photos: []
  };

  const rows = [];
  for (let i = 0; i < cats.length; i += 2) {
    rows.push(
      cats.slice(i, i + 2).map(c => ({
        text: `${c.icon || "•"} ${c.name}`,
        callback_data: `lst_cat:${c.id}`
      }))
    );
  }
  rows.push([{ text: "❌ Bekor qilish", callback_data: "flow:cancel" }]);
  await setBotState(from.id, "lst_cat", draft);
  await sendBotMessage(
    chatId,
    `➕ *Yangi ${LISTING_KIND_LABELS[listingKind] || "e’lon"}*\n\nKategoriyani tanlang:`,
    { parse_mode: "Markdown", reply_markup: { inline_keyboard: rows } }
  );
}

async function saveStructuredBotListing(chatId, from, user, partner, draft) {
  const catalog = await getMarketplaceCatalog(false);
  const item = draft.itemId ? catalog.items.find(i => Number(i.id) === Number(draft.itemId)) : null;
  const cat = draft.categoryId ? catalog.categories.find(c => Number(c.id) === Number(draft.categoryId)) : null;
  const listingKind = draft.listingKind || "product";
  const legacyType = LISTING_KIND_TO_TYPE[listingKind] || "material";
  const title = draft.title || item?.name || "E’lon";
  const catalogKey = item?.catalog_key || inferCatalogKey({ type: legacyType, title });
  const hashtags = buildListingHashtags({
    itemName: item?.name || title,
    categoryName: cat?.name || "",
    city: draft.city || user.city || "Toshkent",
    masterKind: partner?.master_kind || "solo",
    listingKind
  });

  const { data: created, error } = await supabase
    .from("listings")
    .insert({
      user_id: user.id,
      partner_id: partner?.id || null,
      business: partner?.display_name || draft.business || user.name,
      type: legacyType,
      listing_kind: listingKind,
      type_label: LISTING_KIND_LABELS[listingKind] || "E’lon",
      category_id: cat ? Number(cat.id) : null,
      item_id: item ? Number(item.id) : null,
      catalog_key: catalogKey || null,
      title,
      price: Number(draft.price) || 0,
      unit: draft.unit || item?.default_unit || "dona",
      stock: Number(draft.stock) || 1,
      phone: user.phone || partner?.phone || "",
      region: partner?.region || draft.region || "",
      city: draft.city || partner?.city || user.city || "Toshkent",
      address: draft.address || partner?.address || "",
      lat: draft.lat ?? partner?.lat ?? null,
      lng: draft.lng ?? partner?.lng ?? null,
      work_areas: draft.workAreas || partner?.work_areas || [draft.city || user.city || "Toshkent"],
      note: draft.note || "",
      owner_phone: user.phone || partner?.phone || "",
      delivery_available: Boolean(draft.deliveryAvailable ?? partner?.delivery_available),
      delivery_terms: draft.deliveryTerms || partner?.delivery_terms || "",
      brand_model: draft.brandModel || "",
      with_operator: typeof draft.withOperator === "boolean" ? draft.withOperator : null,
      min_rental_period: draft.minRentalPeriod || "",
      availability_status: "available",
      photos: draft.photos || [],
      hashtags,
      status: "Moderation",
      moderation_status: "pending"
    })
    .select("*")
    .single();
  if (error) throw error;

  if (partner && listingKind === "service" && item) {
    await supabase
      .from("partner_services")
      .upsert(
        { partner_id: partner.id, category_id: Number(item.category_id), item_id: Number(item.id) },
        { onConflict: "partner_id,item_id" }
      );
  }

  await recordModerationLog({
    db: supabase,
    listingId: created.id,
    fromStatus: "new",
    toStatus: "pending",
    reason: "Telegram bot orqali moderatorga yuborildi"
  });

  await notifyAdminsNewListing(created);
  await notifyPartnerEvent({
    userId: user.id,
    telegramId: from.id,
    listingId: created.id,
    eventType: "listing_submitted",
    dedupeKey: `submitted:${created.id}:v1`,
    text:
      `⏳ *E’loningiz moderatorga yuborildi!*\n\n` +
      `• Nomi: ${created.title}\n` +
      `• Narx: ${formatMoney(created.price)} / ${created.unit}\n` +
      `• Holat: Tekshiruvda (tasdiqlangach Marketplace’da ko‘rinadi)\n` +
      `• Teglar: ${hashtags.join(" ")}`,
    replyMarkup: partner?.partner_type === "business"
      ? businessMenuKeyboard()
      : masterMenuKeyboard(partner?.master_kind === "brigade")
  });
}

/* ==================== PARTNER SUBVIEWS ==================== */

async function showMyListings(chatId, user, filterKind = "") {
  let query = supabase
    .from("listings")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);
  if (filterKind) query = query.eq("listing_kind", filterKind);
  const { data: rows, error } = await query;
  if (error) throw error;

  const partner = await getPartnerByUserId(user.id);
  const kb = partner?.partner_type === "business"
    ? businessMenuKeyboard()
    : masterMenuKeyboard(partner?.master_kind === "brigade");

  if (!rows?.length) {
    await sendBotMessage(chatId, "Hali e’lonlaringiz yo‘q. Quyidagi tugma orqali qo‘shishingiz mumkin:", { reply_markup: kb });
    return;
  }

  const badgeMap = {
    draft: "📝 Qoralama",
    pending: "🟡 Tekshiruvda",
    approved: "✅ Marketplace’da faol",
    rejected: "🔴 Qaytarilgan",
    paused: "⏸ To‘xtatilgan"
  };

  const lines = rows.map((r, i) => {
    const ms = r.moderation_status || (r.status === "Published" ? "approved" : "pending");
    const reason = ms === "rejected" && r.rejection_reason ? `\n   Sabab: ${r.rejection_reason}` : "";
    return `${i + 1}. *${r.title}* — ${formatMoney(r.price)} / ${r.unit} · ${badgeMap[ms] || ms} · 👁 ${r.views_count || 0}${reason}`;
  });

  const actionRows = rows.slice(0, 6).map(r => {
    const ms = r.moderation_status || "pending";
    const rowBtns = [];
    if (ms === "approved") {
      rowBtns.push({ text: `⏸ To‘xtatish (${r.title.slice(0, 14)})`, callback_data: `p_pause:${r.id}` });
    } else if (ms === "paused") {
      rowBtns.push({ text: `▶️ Yoqish (${r.title.slice(0, 14)})`, callback_data: `p_resume:${r.id}` });
    }
    rowBtns.push({ text: `🗑`, callback_data: `del_listing:${r.id}` });
    return rowBtns;
  });

  await sendBotMessage(chatId, `📋 *E’lonlaringiz (${rows.length}):*\n\n${lines.join("\n")}`, {
    parse_mode: "Markdown",
    reply_markup: { inline_keyboard: [...actionRows, ...(kb.inline_keyboard || [])] }
  });
}

/* ==================== AUTH / DEEP-LINKS ==================== */

async function verifyWebAuthByTokenOrShortCode(message, rawToken) {
  const chatId = message.chat?.id;
  const from = message.from;
  if (!hasSupabase()) return false;

  const clean = String(rawToken || "").trim();
  if (!clean) return false;

  const isSixDigits = /^\d{6}$/.test(clean);
  const query = supabase.from("telegram_auth_sessions").select("*").eq("source", "web").eq("status", "pending");
  const { data: rows, error } = isSixDigits
    ? await query.eq("short_code", clean).order("created_at", { ascending: false }).limit(1)
    : await query.eq("code", clean).limit(1);
  if (error) throw error;

  const session = rows?.[0] || null;
  if (!session) return false;

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await supabase.from("telegram_auth_sessions").update({ status: "expired" }).eq("id", session.id);
    await sendBotMessage(chatId, "Kirish kodining vaqti tugagan (10 daqiqa). Saytda yangi kod oling.");
    return true;
  }

  let user = await getDbUser(from.id);
  const sessionPartnerType = ["master", "business"].includes(session.partner_type) ? session.partner_type : "";
  const desiredRole = session.role === "provider" || sessionPartnerType ? "provider" : (user?.role || "customer");
  user = await upsertDbUser(from, {
    role: user?.role === "admin" ? "admin" : desiredRole
  });

  if (user.is_blocked) {
    await sendBotMessage(chatId, "⛔ Hisobingiz administrator tomonidan cheklangan.");
    return true;
  }

  if (sessionPartnerType) {
    await ensurePartnerProfileForUser(supabase, user, sessionPartnerType);
  }

  await supabase
    .from("telegram_auth_sessions")
    .update({ status: "verified", user_id: user.id, telegram_id: from.id })
    .eq("id", session.id);

  await sendBotMessage(
    chatId,
    `✅ Saytga kirish tasdiqlandi, ${user.name}!\n\nBrauzerga qayting — kabinetingiz avtomatik ochiladi.`,
    !user.phone
      ? {
          reply_markup: {
            keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
            resize_keyboard: true,
            one_time_keyboard: true
          }
        }
      : {}
  );
  return true;
}

async function handleOtpLinkStart(message, sessionCode) {
  const chatId = message.chat?.id;
  const from = message.from;
  if (!chatId || !from || !hasSupabase()) return;

  const { data: session, error } = await supabase
    .from("telegram_auth_sessions")
    .select("*")
    .eq("code", String(sessionCode || "").trim())
    .in("source", ["phone_link", "phone_otp"])
    .maybeSingle();
  if (error) throw error;

  if (!session || session.status === "consumed" || session.status === "expired" || new Date(session.expires_at).getTime() <= Date.now()) {
    await sendBotMessage(chatId, "⏳ Bu kirish so‘rovi topilmadi yoki eskirgan. Saytga qaytib «Kod olish» tugmasini qayta bosing.");
    return;
  }

  let existing = await getDbUser(from.id);
  if (existing?.is_blocked) {
    await sendBotMessage(chatId, "⛔ Hisobingiz administrator tomonidan cheklangan.");
    return;
  }

  if (existing && normalizePhone(existing.phone) && normalizePhone(existing.phone) === normalizePhone(session.phone)) {
    const partnerType = ["master", "business"].includes(session.partner_type) ? session.partner_type : "";
    if (partnerType) {
      existing = await upsertDbUser(from, { role: existing.role === "admin" ? "admin" : "provider" });
      await ensurePartnerProfileForUser(supabase, existing, partnerType);
    }
    await supabase
      .from("telegram_auth_sessions")
      .update({ status: "verified", user_id: existing.id, telegram_id: from.id })
      .eq("id", session.id);
    await clearBotState(from.id);
    await sendBotMessage(
      chatId,
      `🔑 IMORA tasdiqlash kodingiz:\n\n\`${session.short_code}\`\n\nSaytga qaytib ushbu 6 xonali kodni kiriting.`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  await setBotState(from.id, "await_otp_contact", { sessionCode: session.code, expectedPhone: session.phone });
  await sendBotMessage(
    chatId,
    `📱 Tasdiqlash kodini olish uchun telefon raqamingizni yuboring (${session.phone || "raqamingiz"}):`,
    {
      reply_markup: {
        keyboard: [[{ text: "📱 Raqamni tasdiqlash va kod olish", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    }
  );
}

/* ==================== CONTACT & PHOTO & TEXT HANDLERS ==================== */

async function handleContactMessage(message) {
  const contact = message.contact;
  const from = message.from;
  const chatId = message.chat?.id;
  if (!contact || !from || !chatId || !hasSupabase()) return;
  if (contact.user_id && Number(contact.user_id) !== Number(from.id)) return;

  const raw = String(contact.phone_number || "").trim();
  const normalizedPhone = normalizePhone(raw) || (raw.startsWith("+") ? raw : `+${raw}`);
  if (!normalizedPhone) return;

  const state = await getBotState(from.id);
  const draft = state.draft || {};

  if (state.step === "await_otp_contact") {
    const sessionCode = String(draft.sessionCode || "").trim();
    await clearBotState(from.id);
    const { data: session } = await supabase.from("telegram_auth_sessions").select("*").eq("code", sessionCode).maybeSingle();
    if (!session || session.status === "consumed" || session.status === "expired" || new Date(session.expires_at).getTime() <= Date.now()) {
      await sendBotMessage(chatId, "⏳ Kirish so‘rovining vaqti tugagan.", { reply_markup: { remove_keyboard: true } });
      return;
    }
    const existing = await getDbUser(from.id);
    const partnerType = ["master", "business"].includes(session.partner_type) ? session.partner_type : "";
    const desiredRole = session.role === "provider" || partnerType ? "provider" : (existing?.role || "customer");
    const user = await upsertDbUser(from, {
      phone: normalizedPhone,
      role: existing?.role === "admin" ? "admin" : desiredRole,
      profile_completed: existing ? existing.profile_completed : isAdminTelegramId(from.id)
    });
    if (partnerType) await ensurePartnerProfileForUser(supabase, user, partnerType, { phone: normalizedPhone });
    await supabase.from("telegram_auth_sessions").update({
      status: "verified",
      user_id: user.id,
      telegram_id: from.id,
      phone: normalizedPhone
    }).eq("id", session.id);
    await sendBotMessage(
      chatId,
      `✅ Telefon tasdiqlandi!\n🔑 Kod: \`${session.short_code}\`\nSaytga qaytib kodni kiriting.`,
      { parse_mode: "Markdown", reply_markup: { remove_keyboard: true } }
    );
    return;
  }

  if (state.step === "m_phone") {
    draft.phone = normalizedPhone;
    await setBotState(from.id, "m_region", draft);
    await sendBotMessage(chatId, `✅ Telefon: ${normalizedPhone}\nViloyatingizni tanlang:`, {
      reply_markup: { ...regionKeyboard("mreg") }
    });
    return;
  }

  if (state.step === "b_phone") {
    draft.phone = normalizedPhone;
    await setBotState(from.id, "b_region", draft);
    await sendBotMessage(chatId, `✅ Telefon: ${normalizedPhone}\nViloyatingizni tanlang:`, {
      reply_markup: { ...regionKeyboard("breg") }
    });
    return;
  }

  const user = await upsertDbUser(from, { phone: normalizedPhone });
  // Check if user just requested an OTP login code on the website for this exact phone
  const { data: pendingOtps } = await supabase
    .from("telegram_auth_sessions")
    .select("*")
    .in("source", ["phone_link", "phone_otp"])
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(20);

  const phoneLast9 = normalizedPhone.replace(/\D/g, "").slice(-9);
  const matchedOtp = (pendingOtps || []).find(s => {
    const sLast9 = String(s.phone || "").replace(/\D/g, "").slice(-9);
    return phoneLast9 && sLast9 === phoneLast9;
  });

  if (matchedOtp) {
    await supabase
      .from("telegram_auth_sessions")
      .update({
        status: "verified",
        user_id: user.id,
        telegram_id: from.id,
        phone: normalizedPhone
      })
      .eq("id", matchedOtp.id);
    await sendBotMessage(
      chatId,
      `✅ Telefon raqamingiz ulandi!\n\n🔑 IMORA kirish kodingiz:\n\`${matchedOtp.short_code}\`\n\nSaytga qaytib ushbu 6 xonali kodni kiriting.`,
      { parse_mode: "Markdown", reply_markup: { remove_keyboard: true } }
    );
    return;
  }

  await sendBotMessage(chatId, `📱 Telefon raqamingiz (${normalizedPhone}) saqlandi. Endi saytdan kod olishingiz mumkin.`, {
    reply_markup: { remove_keyboard: true }
  });
}

async function handlePhotoMessage(message) {
  const from = message.from;
  const chatId = message.chat?.id;
  const photos = message.photo;
  if (!from || !chatId || !Array.isArray(photos) || !photos.length || !hasSupabase()) return;

  const largest = photos[photos.length - 1];
  const fileId = largest?.file_id;
  if (!fileId) return;
  const mediaUrl = `/api/media/tg/${fileId}`;

  const state = await getBotState(from.id);
  const draft = state.draft || {};

  if (state.step === "m_avatar") {
    draft.avatarUrl = mediaUrl;
    if (draft.masterKind === "brigade") {
      await setBotState(from.id, "m_brigade_name", draft);
      await sendBotMessage(chatId, "✅ Profil rasmi saqlandi!\nBrigadangiz nomini yozing:");
    } else {
      await showMasterServiceCategories(chatId, from.id, draft);
    }
    return;
  }

  if (state.step === "b_avatar") {
    draft.avatarUrl = mediaUrl;
    await askBusinessActivities(chatId, from.id, draft);
    return;
  }

  if (state.step === "m_svc_photos" && draft.currentSvc) {
    draft.currentSvc.photos = [...(draft.currentSvc.photos || []), mediaUrl].slice(0, 4);
    await setBotState(from.id, "m_svc_photos", draft);
    await sendBotMessage(
      chatId,
      `📸 Rasm qo‘shildi (${draft.currentSvc.photos.length}/4). Yana rasm yuboring yoki «Davom etish» ni bosing:`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: "✅ Rasmlar tayyor, davom etish →", callback_data: "msvc_photos_done" }]]
        }
      }
    );
    return;
  }

  if (state.step === "lst_photos") {
    draft.photos = [...(draft.photos || []), mediaUrl].slice(0, 4);
    await setBotState(from.id, "lst_photos", draft);
    await sendBotMessage(
      chatId,
      `📸 Rasm qo‘shildi (${draft.photos.length}/4). Yana yuboring yoki tasdiqlang:`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: "✅ E’lonni moderatorga yuborish →", callback_data: "lst_submit" }]]
        }
      }
    );
  }
}

async function askBusinessActivities(chatId, telegramId, draft) {
  await setBotState(telegramId, "b_activities", draft);
  await sendBotMessage(
    chatId,
    "🏬 *7/7 qadam: Biznes yo‘nalishingizni tanlang:*\nKeyinchalik qo‘shimcha yo‘nalish ham qo‘shishingiz mumkin.",
    {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🧱 Material sotish", callback_data: "bact:product" }],
          [{ text: "🚜 Texnika ijarasi", callback_data: "bact:rental" }],
          [{ text: "🔀 Ikkalasi ham (Material + Texnika)", callback_data: "bact:both" }]
        ]
      }
    }
  );
}

async function handleTextStep(message, state) {
  const chatId = message.chat.id;
  const from = message.from;
  const text = String(message.text || "").trim();
  const draft = state.draft || {};

  if (state.step === "idle" && /^\d{6}$/.test(text)) {
    const matched = await verifyWebAuthByTokenOrShortCode(message, text);
    if (matched) return;
  }

  // MASTER STEPS
  if (state.step === "m_name") {
    draft.name = text.slice(0, 120);
    await setBotState(from.id, "m_phone", draft);
    await sendBotMessage(chatId, "📞 Telefon raqamingizni yuboring (tugmani bosing yoki +998... yozing):", {
      reply_markup: {
        keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    });
    return;
  }
  if (state.step === "m_phone") {
    const p = normalizePhone(text);
    if (!p) {
      await sendBotMessage(chatId, "To‘g‘ri telefon raqam kiriting (masalan: +998901234567).");
      return;
    }
    draft.phone = p;
    await setBotState(from.id, "m_region", draft);
    await sendBotMessage(chatId, "Viloyatingizni tanlang:", {
      reply_markup: regionKeyboard("mreg")
    });
    return;
  }
  if (state.step === "m_exp") {
    const yrs = Number(text.replace(/[^\d]/g, ""));
    if (!Number.isFinite(yrs) || yrs > 60) {
      await sendBotMessage(chatId, "Tajribani yil hisobida kiriting (0–60).");
      return;
    }
    draft.experienceYears = yrs;
    await setBotState(from.id, "m_avatar", draft);
    await sendBotMessage(chatId, "📸 Profil rasmingizni yuboring (ixtiyoriy):", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "m_skip_avatar" }]] }
    });
    return;
  }
  if (state.step === "m_brigade_name") {
    draft.brigadeName = text.slice(0, 120);
    await setBotState(from.id, "m_team_size", draft);
    await sendBotMessage(chatId, "👥 Brigadada nechta usta bor? (raqam yozing, masalan: 6)");
    return;
  }
  if (state.step === "m_team_size") {
    const sz = Math.max(2, Math.min(200, parseInt(text.replace(/[^\d]/g, ""), 10) || 4));
    draft.teamSize = sz;
    await showMasterServiceCategories(chatId, from.id, draft);
    return;
  }
  if (state.step === "m_svc_price" && draft.currentSvc) {
    const clean = Number(text.replace(/[\s,_]/g, ""));
    if (!Number.isFinite(clean) || clean < 0) {
      await sendBotMessage(chatId, "Narxni musbat raqam bilan kiriting (yoki 0 — kelishiladi).");
      return;
    }
    draft.currentSvc.price = Math.round(clean);
    await setBotState(from.id, "m_svc_unit", draft);
    await sendBotMessage(chatId, `📏 *${draft.currentSvc.itemName}* uchun narx birligini tanlang:`, {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [draft.currentSvc.allowedUnits.map(u => ({ text: u, callback_data: `msvc_unit:${u}` }))]
      }
    });
    return;
  }
  if (state.step === "m_svc_note" && draft.currentSvc) {
    draft.currentSvc.note = text.slice(0, 400);
    await setBotState(from.id, "m_svc_photos", draft);
    await sendBotMessage(chatId, "🖼 Ish namunalaringiz rasmlarini yuboring (1–4 ta foto) yoki o‘tkazib yuboring:", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ Rasmsiz davom etish →", callback_data: "msvc_photos_done" }]] }
    });
    return;
  }

  // BUSINESS STEPS
  if (state.step === "b_company") {
    draft.displayName = text.slice(0, 120);
    await setBotState(from.id, "b_contact", draft);
    await sendBotMessage(chatId, "👤 Mas’ul shaxs ismi va familiyasini kiriting:", {
      reply_markup: { inline_keyboard: [[{ text: `✅ "${tgDisplayName(from)}"`, callback_data: "b_use_contact_tg" }]] }
    });
    return;
  }
  if (state.step === "b_contact") {
    draft.contactPerson = text.slice(0, 120);
    await setBotState(from.id, "b_phone", draft);
    await sendBotMessage(chatId, "📞 Telefon raqamingizni yuboring:", {
      reply_markup: {
        keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    });
    return;
  }
  if (state.step === "b_phone") {
    const p = normalizePhone(text);
    if (!p) {
      await sendBotMessage(chatId, "To‘g‘ri telefon raqam kiriting (+998...).");
      return;
    }
    draft.phone = p;
    await setBotState(from.id, "b_region", draft);
    await sendBotMessage(chatId, "Viloyatingizni tanlang:", { reply_markup: regionKeyboard("breg") });
    return;
  }
  if (state.step === "b_address") {
    draft.address = text.slice(0, 200);
    await setBotState(from.id, "b_delivery", draft);
    await sendBotMessage(chatId, "🚚 Yetkazib berish xizmati mavjudmi?", {
      reply_markup: {
        inline_keyboard: [[
          { text: "✅ Ha, yetkazib berish bor", callback_data: "bdel:yes" },
          { text: "🚫 Yo‘q, olib ketish", callback_data: "bdel:no" }
        ]]
      }
    });
    return;
  }

  // LISTING WIZARD TEXT STEPS
  if (state.step === "lst_title") {
    draft.title = text.slice(0, 150);
    if (draft.listingKind === "rental") {
      await setBotState(from.id, "lst_brand", draft);
      await sendBotMessage(chatId, "🚜 Texnika marka va modelini yozing (masalan: JCB 3CX yoki XCMG 25t):");
    } else {
      await setBotState(from.id, "lst_price", draft);
      await sendBotMessage(chatId, "💰 Narxini so‘mda kiriting (masalan: 68000):");
    }
    return;
  }
  if (state.step === "lst_brand") {
    draft.brandModel = text.slice(0, 120);
    await setBotState(from.id, "lst_price", draft);
    await sendBotMessage(chatId, "💰 Ijara narxini so‘mda kiriting (masalan: 1200000):");
    return;
  }
  if (state.step === "lst_price") {
    const clean = Number(text.replace(/[\s,_]/g, ""));
    if (!Number.isFinite(clean) || clean < 0) {
      await sendBotMessage(chatId, "Narxni musbat raqam bilan kiriting.");
      return;
    }
    draft.price = Math.round(clean);
    const catalog = await getMarketplaceCatalog(false);
    const item = draft.itemId ? catalog.items.find(i => Number(i.id) === Number(draft.itemId)) : null;
    const units = Array.isArray(item?.allowed_units) && item.allowed_units.length
      ? item.allowed_units
      : (draft.listingKind === "rental" ? ["soat", "kun"] : ["dona", "qop", "m³", "m²", "tonna"]);
    await setBotState(from.id, "lst_unit", draft);
    await sendBotMessage(chatId, "📏 O‘lchov / narx birligini tanlang:", {
      reply_markup: { inline_keyboard: [units.map(u => ({ text: u, callback_data: `lst_unit:${u}` }))] }
    });
    return;
  }
  if (state.step === "lst_stock") {
    draft.stock = Math.max(0, Math.round(Number(text.replace(/[\s,_]/g, "")) || 1));
    await setBotState(from.id, "lst_note", draft);
    await sendBotMessage(chatId, "📝 Qisqacha tavsif yoki yetkazib berish shartini yozing:", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "lst_note_skip" }]] }
    });
    return;
  }
  if (state.step === "lst_min_period") {
    draft.minRentalPeriod = text.slice(0, 80);
    await setBotState(from.id, "lst_note", draft);
    await sendBotMessage(chatId, "📝 Texnika tavsifi va yetkazib berish shartini yozing:", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "lst_note_skip" }]] }
    });
    return;
  }
  if (state.step === "lst_note") {
    draft.note = text.slice(0, 400);
    await setBotState(from.id, "lst_photos", draft);
    await sendBotMessage(chatId, "📸 E’lon rasmlarini yuboring (ixtiyoriy, 1–4 ta foto) yoki tasdiqlang:", {
      reply_markup: { inline_keyboard: [[{ text: "✅ Rasmsiz moderatorga yuborish →", callback_data: "lst_submit" }]] }
    });
    return;
  }

  const user = await getDbUser(from.id);
  if (user && user.profile_completed) {
    await sendMainMenu(chatId, user);
  } else {
    await sendBotMessage(
      chatId,
      "👋 *IMORA Hamkor & Qurilish platformasiga xush kelibsiz!*\n\nYo‘nalishingizni tanlang:",
      { parse_mode: "Markdown", reply_markup: roleChoiceKeyboard() }
    );
  }
}

/* ==================== CALLBACK HANDLER ==================== */

async function handleCallbackQuery(query) {
  const data = String(query.data || "");
  const from = query.from;
  const chatId = query.message?.chat?.id;
  await callTelegram("answerCallbackQuery", { callback_query_id: query.id }).catch(() => {});
  if (!chatId || !from || !hasSupabase()) return;

  if (data === "flow:cancel") {
    await clearBotState(from.id);
    const user = await getDbUser(from.id);
    await sendBotMessage(chatId, "Bekor qilindi.", { reply_markup: { remove_keyboard: true } });
    if (user) await sendMainMenu(chatId, user);
    return;
  }

  // Admin quick moderation inside Telegram
  if (data.startsWith("adm_approve:") || data.startsWith("adm_reject:")) {
    const dbUser = await getDbUser(from.id);
    if (!isAdminTelegramId(from.id) && dbUser?.role !== "admin") {
      await sendBotMessage(chatId, "⛔ Faqat administrator moderatsiya qila oladi.");
      return;
    }
    const [action, idStr] = data.split(":");
    const listingId = Number(idStr);
    if (!Number.isInteger(listingId)) return;
    const modStatus = action === "adm_approve" ? "approved" : "rejected";
    const legacyStatus = moderationToLegacyStatus(modStatus);
    const { data: existing } = await supabase.from("listings").select("*").eq("id", listingId).maybeSingle();
    if (!existing) {
      await sendBotMessage(chatId, "E’lon topilmadi.");
      return;
    }
    const patch = {
      status: legacyStatus,
      moderation_status: modStatus,
      rejection_reason: modStatus === "rejected" ? "Moderator tomonidan qaytarildi — ma’lumotlarni tekshirib qayta yuboring." : "",
      updated_at: new Date().toISOString()
    };
    const { data: updated, error } = await supabase.from("listings").update(patch).eq("id", listingId).select("*").single();
    if (error) return;
    await recordModerationLog({
      db: supabase,
      listingId: updated.id,
      moderatorUserId: dbUser?.id || null,
      fromStatus: existing.moderation_status || "pending",
      toStatus: modStatus,
      reason: patch.rejection_reason
    });
    await sendBotMessage(
      chatId,
      modStatus === "approved"
        ? `✅ Tasdiqlandi va Marketplace’ga chiqdi: ${updated.title} (#${updated.id})`
        : `⛔ Rad etildi: ${updated.title} (#${updated.id})`
    );
    const { data: owner } = updated.user_id
      ? await supabase.from("users").select("id, telegram_id").eq("id", updated.user_id).maybeSingle()
      : { data: null };
    if (owner?.telegram_id) {
      await notifyPartnerEvent({
        userId: owner.id,
        telegramId: owner.telegram_id,
        listingId: updated.id,
        eventType: `listing_${modStatus}`,
        dedupeKey: `mod:${updated.id}:${modStatus}:${updated.updated_at}`,
        text: modStatus === "approved"
          ? `✅ *E’loningiz tasdiqlandi!*\n\n*${updated.title}* endi Marketplace’da faol.`
          : `⚠️ *E’loningiz qaytarildi*\n\n*${updated.title}*\nSabab: ${patch.rejection_reason}\n\nTuzatib qayta yuborishingiz mumkin.`,
        replyMarkup: {
          inline_keyboard: [[
            { text: "📋 E’lonlarim", callback_data: "menu:my_listings" },
            { text: "🌐 Ko‘rish", url: getPublicSiteUrl() }
          ]]
        }
      });
    }
    return;
  }

  // Partner onboarding starters
  if (data === "pstart:master") {
    await startMasterOnboarding(chatId, from);
    return;
  }
  if (data === "pstart:business") {
    await startBusinessOnboarding(chatId, from);
    return;
  }
  if (data === "role:customer") {
    await upsertDbUser(from, { role: "customer", profile_completed: true });
    await clearBotState(from.id);
    const u = await getDbUser(from.id);
    await sendMainMenu(chatId, u);
    return;
  }

  // Master onboarding callbacks
  const state = await getBotState(from.id);
  const draft = state.draft || {};

  if (data.startsWith("mkind:")) {
    draft.masterKind = data.slice(6) === "brigade" ? "brigade" : "solo";
    await setBotState(from.id, "m_name", draft);
    await sendBotMessage(chatId, "👤 *2/5 qadam*\n\nIsm va familiyangizni kiriting:", {
      parse_mode: "Markdown",
      reply_markup: { inline_keyboard: [[{ text: `✅ "${tgDisplayName(from)}" dan foydalanish`, callback_data: "m_use_tg_name" }]] }
    });
    return;
  }
  if (data === "m_use_tg_name") {
    draft.name = tgDisplayName(from);
    await setBotState(from.id, "m_phone", draft);
    await sendBotMessage(chatId, "📞 Telefon raqamingizni yuboring:", {
      reply_markup: {
        keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    });
    return;
  }
  if (data.startsWith("mreg:")) {
    const idx = Number(data.slice(5));
    const reg = UZBEKISTAN_REGIONS[idx] || UZBEKISTAN_REGIONS[0];
    draft.region = reg.region;
    draft.regionIdx = idx;
    await setBotState(from.id, "m_city", draft);
    await sendBotMessage(chatId, `📍 *${reg.region}* — tuman yoki shahringizni tanlang:`, {
      parse_mode: "Markdown",
      reply_markup: regionCitiesKeyboard(idx, "mcity")
    });
    return;
  }
  if (data.startsWith("mcity:")) {
    draft.city = data.slice(6);
    draft.workAreas = [draft.city];
    await setBotState(from.id, "m_exp", draft);
    await sendBotMessage(chatId, "⏳ Necha yillik tajribangiz bor?", {
      reply_markup: {
        inline_keyboard: [[
          { text: "1–2 yil", callback_data: "mexp:2" },
          { text: "3–5 yil", callback_data: "mexp:4" },
          { text: "6–10 yil", callback_data: "mexp:8" },
          { text: "10+ yil", callback_data: "mexp:12" }
        ]]
      }
    });
    return;
  }
  if (data.startsWith("mexp:")) {
    draft.experienceYears = Number(data.slice(5)) || 2;
    await setBotState(from.id, "m_avatar", draft);
    await sendBotMessage(chatId, "📸 Profil rasmingizni yuboring (ixtiyoriy):", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "m_skip_avatar" }]] }
    });
    return;
  }
  if (data === "m_skip_avatar") {
    if (draft.masterKind === "brigade") {
      await setBotState(from.id, "m_brigade_name", draft);
      await sendBotMessage(chatId, "👥 Brigadangiz nomini yozing (masalan: Bunyodkor Brigada):");
    } else {
      await showMasterServiceCategories(chatId, from.id, draft);
    }
    return;
  }
  if (data === "mback:profile") {
    await setBotState(from.id, "m_exp", draft);
    await sendBotMessage(chatId, "Tajriba yillaringizni tanlang:", {
      reply_markup: { inline_keyboard: [[{ text: "3–5 yil", callback_data: "mexp:4" }, { text: "6–10 yil", callback_data: "mexp:8" }]] }
    });
    return;
  }
  if (data === "msvc_cats") {
    await showMasterServiceCategories(chatId, from.id, draft);
    return;
  }
  if (data.startsWith("mcat:")) {
    await showCategoryServicesChecklist(chatId, from.id, draft, Number(data.slice(5)));
    return;
  }
  if (data.startsWith("msvc_tgl:")) {
    const [, catIdStr, itemIdStr] = data.split(":");
    const itemId = Number(itemIdStr);
    const set = new Set((draft.selectedItemIds || []).map(Number));
    if (set.has(itemId)) set.delete(itemId);
    else set.add(itemId);
    draft.selectedItemIds = [...set];
    await setBotState(from.id, "m_services", draft);
    await showCategoryServicesChecklist(chatId, from.id, draft, Number(catIdStr));
    return;
  }
  if (data === "msvc_done") {
    if (!draft.selectedItemIds?.length) {
      await sendBotMessage(chatId, "Kamida 1 ta xizmatni tanlang.");
      return;
    }
    draft.svcQueue = [...draft.selectedItemIds];
    draft.svcIndex = 0;
    draft.svcDetails = [];
    await promptNextMasterServiceDetail(chatId, from.id, draft);
    return;
  }
  if (data === "msvc_price_neg" && draft.currentSvc) {
    draft.currentSvc.price = 0;
    await setBotState(from.id, "m_svc_unit", draft);
    await sendBotMessage(chatId, `📏 *${draft.currentSvc.itemName}* uchun narx birligini tanlang:`, {
      parse_mode: "Markdown",
      reply_markup: { inline_keyboard: [draft.currentSvc.allowedUnits.map(u => ({ text: u, callback_data: `msvc_unit:${u}` }))] }
    });
    return;
  }
  if (data.startsWith("msvc_unit:") && draft.currentSvc) {
    draft.currentSvc.unit = data.slice(10);
    await setBotState(from.id, "m_svc_note", draft);
    await sendBotMessage(chatId, `📝 *${draft.currentSvc.itemName}* bo‘yicha qisqa tavsif yozing:`, {
      parse_mode: "Markdown",
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "msvc_note_skip" }]] }
    });
    return;
  }
  if (data === "msvc_note_skip" && draft.currentSvc) {
    draft.currentSvc.note = "";
    await setBotState(from.id, "m_svc_photos", draft);
    await sendBotMessage(chatId, "🖼 Ish namunalaringiz rasmlarini yuboring (1–4 ta foto) yoki davom eting:", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ Rasmsiz davom etish →", callback_data: "msvc_photos_done" }]] }
    });
    return;
  }
  if (data === "msvc_photos_done" && draft.currentSvc) {
    draft.svcDetails = [...(draft.svcDetails || []), draft.currentSvc];
    draft.currentSvc = null;
    draft.svcIndex = Number(draft.svcIndex || 0) + 1;
    await promptNextMasterServiceDetail(chatId, from.id, draft);
    return;
  }
  if (data === "m_submit_all") {
    const user = await upsertDbUser(from, {
      name: draft.name || tgDisplayName(from),
      phone: draft.phone || "",
      city: draft.city || "Toshkent",
      role: "provider",
      profile_completed: true
    });
    const partner = await ensurePartnerProfileForUser(supabase, user, "master", {
      masterKind: draft.masterKind || "solo",
      displayName: draft.brigadeName || draft.name || user.name,
      contactPerson: draft.name || user.name,
      phone: draft.phone || user.phone,
      region: draft.region || "Toshkent shahri",
      city: draft.city || "Toshkent",
      workAreas: draft.workAreas?.length ? draft.workAreas : [draft.city || "Toshkent"],
      experienceYears: draft.experienceYears || 1,
      brigadeName: draft.brigadeName || "",
      teamSize: draft.masterKind === "brigade" ? (draft.teamSize || 4) : 1,
      avatarUrl: draft.avatarUrl || ""
    });

    // Replace selected services cleanly with only what the master selected
    await supabase.from("partner_services").delete().eq("partner_id", partner.id);
    if (draft.svcDetails?.length) {
      await supabase.from("partner_services").insert(
        draft.svcDetails.map(s => ({
          partner_id: partner.id,
          category_id: Number(s.categoryId),
          item_id: Number(s.itemId)
        }))
      );
      for (const s of draft.svcDetails) {
        await saveStructuredBotListing(chatId, from, user, partner, {
          listingKind: "service",
          categoryId: s.categoryId,
          itemId: s.itemId,
          title: s.itemName,
          price: s.price || 0,
          unit: s.unit || s.defaultUnit || "m²",
          stock: 1,
          note: s.note || "",
          photos: s.photos || [],
          city: partner.city,
          region: partner.region,
          workAreas: partner.work_areas
        });
      }
    }

    await clearBotState(from.id);
    await notifyPartnerEvent({
      userId: user.id,
      telegramId: from.id,
      eventType: "master_registered",
      dedupeKey: `reg:${user.id}:master`,
      text: `🎉 *Usta registratsiyasi yakunlandi!*\n\nXizmatlaringiz moderatorga yuborildi. Tasdiqlangach Marketplace’da ko‘rinadi.`,
      replyMarkup: masterMenuKeyboard(partner.master_kind === "brigade")
    });
    return;
  }

  // Business onboarding callbacks
  if (data === "b_use_name") {
    const u = await getDbUser(from.id);
    draft.displayName = u?.name || tgDisplayName(from);
    await setBotState(from.id, "b_contact", draft);
    await sendBotMessage(chatId, "👤 Mas’ul shaxs ismi va familiyasini kiriting:", {
      reply_markup: { inline_keyboard: [[{ text: `✅ "${tgDisplayName(from)}"`, callback_data: "b_use_contact_tg" }]] }
    });
    return;
  }
  if (data === "b_use_contact_tg") {
    draft.contactPerson = tgDisplayName(from);
    await setBotState(from.id, "b_phone", draft);
    await sendBotMessage(chatId, "📞 Telefon raqamingizni yuboring:", {
      reply_markup: {
        keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true
      }
    });
    return;
  }
  if (data.startsWith("breg:")) {
    const idx = Number(data.slice(5));
    const reg = UZBEKISTAN_REGIONS[idx] || UZBEKISTAN_REGIONS[0];
    draft.region = reg.region;
    await setBotState(from.id, "b_city", draft);
    await sendBotMessage(chatId, `📍 *${reg.region}* — tuman/shaharni tanlang:`, {
      parse_mode: "Markdown",
      reply_markup: regionCitiesKeyboard(idx, "bcity")
    });
    return;
  }
  if (data.startsWith("bcity:")) {
    draft.city = data.slice(6);
    await setBotState(from.id, "b_address", draft);
    await sendBotMessage(chatId, "📍 Do‘kon yoki baza manzilini yozing (masalan: Chilonzor 12-mavze):");
    return;
  }
  if (data.startsWith("bdel:")) {
    draft.deliveryAvailable = data.slice(5) === "yes";
    await setBotState(from.id, "b_avatar", draft);
    await sendBotMessage(chatId, "🖼 Kompaniya logotipi yoki profil rasmini yuboring (ixtiyoriy):", {
      reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "b_skip_avatar" }]] }
    });
    return;
  }
  if (data === "b_skip_avatar") {
    await askBusinessActivities(chatId, from.id, draft);
    return;
  }
  if (data.startsWith("bact:")) {
    const act = data.slice(5);
    const businessActivities = act === "both" ? ["product", "rental"] : [act];
    const user = await upsertDbUser(from, {
      name: draft.displayName || draft.contactPerson || tgDisplayName(from),
      phone: draft.phone || "",
      city: draft.city || "Toshkent",
      role: "provider",
      profile_completed: true
    });
    const partner = await ensurePartnerProfileForUser(supabase, user, "business", {
      displayName: draft.displayName || user.name,
      contactPerson: draft.contactPerson || user.name,
      phone: draft.phone || user.phone,
      region: draft.region || "Toshkent shahri",
      city: draft.city || "Toshkent",
      address: draft.address || "",
      deliveryAvailable: Boolean(draft.deliveryAvailable),
      avatarUrl: draft.avatarUrl || "",
      businessActivities
    });
    await clearBotState(from.id);
    await notifyPartnerEvent({
      userId: user.id,
      telegramId: from.id,
      eventType: "business_registered",
      dedupeKey: `reg:${user.id}:business`,
      text: `🎉 *Biznes hamkor registratsiyasi yakunlandi!*\n\nEndi mahsulot yoki texnika e’lonlarini qo‘shishingiz mumkin.`,
      replyMarkup: businessMenuKeyboard()
    });
    await startListingWizard(chatId, from, user, businessActivities.includes("product") ? "product" : "rental");
    return;
  }

  // Unified Listing Wizard callbacks
  if (data.startsWith("lst_start:")) {
    const kind = data.slice(10);
    const user = await getDbUser(from.id);
    if (!user) return;
    await startListingWizard(chatId, from, user, kind);
    return;
  }
  if (data.startsWith("lst_cat:")) {
    const catId = Number(data.slice(8));
    const catalog = await getMarketplaceCatalog(false);
    const items = catalog.items.filter(i => Number(i.category_id) === catId);
    draft.categoryId = catId;
    await setBotState(from.id, "lst_item", draft);
    await sendBotMessage(chatId, "Turini tanlang:", {
      reply_markup: {
        inline_keyboard: [
          ...items.map(i => [{ text: `${i.name} (${i.default_unit})`, callback_data: `lst_item:${i.id}` }]),
          [{ text: "❌ Bekor qilish", callback_data: "flow:cancel" }]
        ]
      }
    });
    return;
  }
  if (data.startsWith("lst_item:")) {
    const itemId = Number(data.slice(9));
    const catalog = await getMarketplaceCatalog(false);
    const item = catalog.items.find(i => Number(i.id) === itemId);
    draft.itemId = itemId;
    draft.title = item?.name || "E’lon";
    if (draft.listingKind === "service") {
      await setBotState(from.id, "lst_price", draft);
      await sendBotMessage(chatId, `💰 *${draft.title}* narxini so‘mda kiriting:`, { parse_mode: "Markdown" });
    } else {
      await setBotState(from.id, "lst_title", draft);
      await sendBotMessage(
        chatId,
        `📝 E’lon nomini yozing (masalan: *${draft.title}*) yoki tayyor nomdan foydalaning:`,
        {
          parse_mode: "Markdown",
          reply_markup: { inline_keyboard: [[{ text: `✅ "${draft.title}"`, callback_data: "lst_use_item_title" }]] }
        }
      );
    }
    return;
  }
  if (data === "lst_use_item_title") {
    if (draft.listingKind === "rental") {
      await setBotState(from.id, "lst_brand", draft);
      await sendBotMessage(chatId, "🚜 Texnika marka va modelini yozing (masalan: JCB 3CX):");
    } else {
      await setBotState(from.id, "lst_price", draft);
      await sendBotMessage(chatId, "💰 Narxini so‘mda kiriting (masalan: 68000):");
    }
    return;
  }
  if (data.startsWith("lst_unit:")) {
    draft.unit = data.slice(9);
    if (draft.listingKind === "rental") {
      await setBotState(from.id, "lst_operator", draft);
      await sendBotMessage(chatId, "👷 Texnika operator (haydovchi) bilan beriladimi?", {
        reply_markup: {
          inline_keyboard: [[
            { text: "✅ Operator bilan", callback_data: "lst_op:yes" },
            { text: "🔑 Operatorsiz", callback_data: "lst_op:no" }
          ]]
        }
      });
    } else if (draft.listingKind === "product") {
      draft.stock = 1;
      await setBotState(from.id, "lst_note", draft);
      await sendBotMessage(chatId, "📝 Qisqacha tavsif yoki yetkazib berish shartini yozing:", {
        reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "lst_note_skip" }]] }
      });
    } else {
      await setBotState(from.id, "lst_note", draft);
      await sendBotMessage(chatId, "📝 Xizmat tavsifi va tajribangizni yozing:", {
        reply_markup: { inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "lst_note_skip" }]] }
      });
    }
    return;
  }
  if (data.startsWith("lst_op:")) {
    draft.withOperator = data.slice(7) === "yes";
    await setBotState(from.id, "lst_min_period", draft);
    await sendBotMessage(chatId, "⏱ Minimal ijara muddatini yozing (masalan: 4 soat yoki 1 kun):");
    return;
  }
  if (data === "lst_note_skip") {
    draft.note = "";
    await setBotState(from.id, "lst_photos", draft);
    await sendBotMessage(chatId, "📸 E’lon rasmlarini yuboring (1–4 ta foto) yoki tasdiqlang:", {
      reply_markup: { inline_keyboard: [[{ text: "✅ Rasmsiz moderatorga yuborish →", callback_data: "lst_submit" }]] }
    });
    return;
  }
  if (data === "lst_submit") {
    const user = await getDbUser(from.id);
    if (!user) return;
    const partner = await getPartnerByUserId(user.id);
    await saveStructuredBotListing(chatId, from, user, partner, draft);
    await clearBotState(from.id);
    return;
  }

  // Bot partner menu actions
  if (data === "menu:my_listings" || data === "mmenu:services" || data === "bmenu:products" || data === "bmenu:rentals") {
    const user = await getDbUser(from.id);
    if (!user) return;
    const kind = data === "bmenu:products" ? "product" : (data === "bmenu:rentals" ? "rental" : "");
    await showMyListings(chatId, user, kind);
    return;
  }
  if (data === "mmenu:profile" || data === "bmenu:profile" || data === "mmenu:brigade" || data === "mmenu:photos") {
    const user = await getDbUser(from.id);
    if (user) await sendMainMenu(chatId, user);
    return;
  }
  if (data.startsWith("p_pause:") || data.startsWith("p_resume:")) {
    const listingId = Number(data.split(":")[1]);
    const user = await getDbUser(from.id);
    if (!user || !Number.isInteger(listingId)) return;
    const nextMod = data.startsWith("p_pause:") ? "paused" : "approved";
    const { data: updated } = await supabase
      .from("listings")
      .update({
        moderation_status: nextMod,
        status: moderationToLegacyStatus(nextMod),
        updated_at: new Date().toISOString()
      })
      .eq("id", listingId)
      .eq("user_id", user.id)
      .select("*")
      .maybeSingle();
    if (updated) {
      await notifyPartnerEvent({
        userId: user.id,
        telegramId: from.id,
        listingId: updated.id,
        eventType: nextMod === "paused" ? "listing_paused" : "listing_resumed",
        dedupeKey: `${nextMod}:${updated.id}:${updated.updated_at}`,
        text: nextMod === "paused"
          ? `⏸ *E’lon vaqtincha to‘xtatildi:* ${updated.title}`
          : `▶️ *E’lon qayta faollashtirildi:* ${updated.title}`
      });
    }
    return;
  }
  if (data.startsWith("del_listing:")) {
    const listingId = Number(data.slice(12));
    const user = await getDbUser(from.id);
    if (!user || !Number.isInteger(listingId)) return;
    await supabase.from("listings").delete().eq("id", listingId).eq("user_id", user.id);
    await sendBotMessage(chatId, "🗑 E’lon o‘chirildi.");
  }
}

export async function processUpdate(update) {
  if (update.callback_query) {
    await handleCallbackQuery(update.callback_query);
    return;
  }
  const message = update.message;
  if (!message) return;

  if (message.contact) {
    await handleContactMessage(message);
    return;
  }
  if (message.location && from?.id) {
    const { latitude, longitude } = message.location;
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      const state = await getBotState(from.id);
      const draft = state?.draft || {};
      draft.lat = Number(latitude.toFixed(6));
      draft.lng = Number(longitude.toFixed(6));
      const user = await getDbUser(from.id);
      if (user) {
        await supabase
          .from("partner_profiles")
          .update({ lat: draft.lat, lng: draft.lng, updated_at: new Date().toISOString() })
          .eq("user_id", user.id);
      }
      await setBotState(from.id, state?.step || "idle", draft);
      await sendBotMessage(
        message.chat.id,
        `📍 Lokatsiya saqlandi (${draft.lat}, ${draft.lng}) — e’lonlaringiz 2GIS xaritasida aniq nuqtada ko‘rinadi!`
      );
    }
    return;
  }
  if (Array.isArray(message.photo) && message.photo.length) {
    await handlePhotoMessage(message);
    return;
  }

  const text = String(message.text || "").trim();
  const chatId = message.chat?.id;
  const from = message.from;
  if (!chatId || !from) return;

  if (text.startsWith("/start")) {
    const code = text.split(/\s+/)[1] || "";
    if (code.startsWith("otp_")) {
      await handleOtpLinkStart(message, code.slice(4));
      return;
    }
    if (code === "partner_master") {
      await startMasterOnboarding(chatId, from);
      return;
    }
    if (code === "partner_business") {
      await startBusinessOnboarding(chatId, from);
      return;
    }
    if (code) {
      const matched = await verifyWebAuthByTokenOrShortCode(message, code);
      if (!matched) {
        await sendBotMessage(chatId, "Kirish havolasi topilmadi yoki eskirgan. Saytdan yangi havola oling.");
      }
      return;
    }
    await clearBotState(from.id);
    const existing = await getDbUser(from.id);
    if (existing && existing.profile_completed) {
      await sendMainMenu(chatId, existing);
    } else {
      await sendBotMessage(
        chatId,
        "👋 *IMORA rasmiy botiga xush kelibsiz!*\n\nYo‘nalishingizni tanlang:",
        { parse_mode: "Markdown", reply_markup: roleChoiceKeyboard() }
      );
    }
    return;
  }

  if (text === "/cancel") {
    await clearBotState(from.id);
    const user = await getDbUser(from.id);
    await sendBotMessage(chatId, "Amal bekor qilindi.", { reply_markup: { remove_keyboard: true } });
    if (user) await sendMainMenu(chatId, user);
    return;
  }

  if (text === "/menu") {
    await clearBotState(from.id);
    const user = await getDbUser(from.id);
    if (user) await sendMainMenu(chatId, user);
    else await sendBotMessage(chatId, "Yo‘nalishingizni tanlang:", { reply_markup: roleChoiceKeyboard() });
    return;
  }

  if (text === "/new") {
    if (!hasSupabase()) return;
    const user = await getDbUser(from.id);
    const partner = user ? await getPartnerByUserId(user.id) : null;
    if (!user || !partner) {
      await sendBotMessage(chatId, "Avval hamkor sifatida ro‘yxatdan o‘ting:", { reply_markup: roleChoiceKeyboard() });
      return;
    }
    await startListingWizard(chatId, from, user, partner.partner_type === "master" ? "service" : "product");
    return;
  }

  if (text === "/my") {
    const user = await getDbUser(from.id);
    if (user) await showMyListings(chatId, user);
    return;
  }

  if (!hasSupabase()) return;
  const state = await getBotState(from.id);
  await handleTextStep(message, state);
}

async function pollLoop() {
  while (pollingActive) {
    try {
      const updates = await callTelegram("getUpdates", {
        offset: updateOffset,
        timeout: 25,
        allowed_updates: ["message", "callback_query"]
      });
      for (const update of updates || []) {
        updateOffset = Math.max(updateOffset, update.update_id + 1);
        await processUpdate(update);
      }
    } catch (err) {
      console.error("Telegram polling xatoligi:", err.message);
      await new Promise(resolve => setTimeout(resolve, 3500));
    }
  }
}

export async function getTelegramStatus() {
  if (!BOT_TOKEN) return { configured: false, mode: "disabled", botUsername: "" };
  try {
    const [me, webhookInfo] = await Promise.all([
      callTelegram("getMe").catch(() => null),
      callTelegram("getWebhookInfo").catch(() => null)
    ]);
    if (me?.username) botUsername = me.username;
    return {
      configured: true,
      mode: webhookInfo?.url ? "webhook" : (pollingActive ? "polling" : "ready"),
      botUsername,
      webhookUrl: webhookInfo?.url || "",
      pendingUpdates: webhookInfo?.pending_update_count || 0
    };
  } catch (err) {
    return { configured: true, mode: "error", botUsername, error: err.message };
  }
}

export async function setupTelegramWebhook(webhookUrl, secretToken = "") {
  if (!BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN sozlanmagan.");
  const payload = {
    url: webhookUrl,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: false
  };
  if (secretToken) payload.secret_token = secretToken;
  await callTelegram("setWebhook", payload);
  pollingActive = false;
  return getTelegramStatus();
}

export async function startTelegramBot() {
  if (!BOT_TOKEN) return;
  await ensureBotUsername();
  // Never clear the production webhook unless local polling is explicitly requested
  if (process.env.VERCEL || process.env.TELEGRAM_BOT_POLLING !== "1") return;
  try {
    const info = await callTelegram("getWebhookInfo");
    if (info?.url) {
      await callTelegram("deleteWebhook", { drop_pending_updates: false });
    }
    pollingActive = true;
    pollLoop();
  } catch (err) {
    console.error("Telegram botni ishga tushirishda xatolik:", err.message);
  }
}
