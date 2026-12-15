import https from "node:https";
import { hasSupabase, supabase } from "./supabase.js";

const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
let botUsername = (process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "").trim();
let pollingActive = false;
let updateOffset = 0;

const CITIES = ["Toshkent", "Farg‘ona", "Samarqand", "Buxoro", "Andijon", "Qo‘qon", "Namangan", "Nukus"];

const LISTING_TYPE_LABELS = {
  material: "Material sotuvchi",
  equipment: "Texnika ijara",
  service: "Usta / brigada"
};

const QUICK_TITLES = {
  equipment: ["Ekskavator", "Beton mixer", "Avtokran", "Yuk mashina (Samosval)", "Perforator va asboblar"],
  service: ["Poydevorchi brigada", "G‘isht teruvchi (banno)", "Tom yopuvchi usta", "Suvoqchi / pardozchi", "Elektrik", "Santexnik"],
  material: ["M400 Sement", "Pishiq g‘isht", "Gazoblok", "Armatura A500C", "Tayyor beton M300", "Qum va shag‘al"]
};

const QUICK_UNITS = {
  equipment: ["kun", "soat", "smena"],
  service: ["m²", "loyiha", "kun", "nuqta"],
  material: ["qop", "dona", "tonna", "m³", "m²"]
};

export function isTelegramConfigured() {
  return Boolean(BOT_TOKEN);
}

export function getBotUsername() {
  return botUsername;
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

export async function registerTelegramWebhook(webhookUrl, secretToken = "") {
  if (!BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN kiritilmagan.");
  const payload = {
    url: webhookUrl,
    allowed_updates: ["message", "callback_query"]
  };
  if (secretToken) payload.secret_token = secretToken;
  await callTelegram("setWebhook", payload);
  await ensureBotUsername();
  await callTelegram("setMyCommands", {
    commands: [
      { command: "start", description: "Boshlash / Ro‘yxatdan o‘tish" },
      { command: "menu", description: "Asosiy menyu" },
      { command: "new", description: "Yangi texnika/usta/material e’loni" },
      { command: "my", description: "Mening e’lonlarim" },
      { command: "orders", description: "Buyurtmalarim" },
      { command: "cancel", description: "Joriy amalni bekor qilish" }
    ]
  }).catch(() => {});
  return { ok: true, botUsername, webhookUrl };
}

function callTelegram(method, payload = {}) {
  if (!BOT_TOKEN) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: "api.telegram.org",
        port: 443,
        path: `/bot${BOT_TOKEN}/${method}`,
        method: "POST",
        family: 4,
        timeout: 35000,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body)
        }
      },
      res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks).toString("utf8");
            const data = JSON.parse(raw);
            if (!data.ok) {
              return reject(new Error(data.description || `Telegram API error (${method})`));
            }
            resolve(data.result);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`Telegram API timeout (${method})`));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function sendMsg(chatId, text, extra = {}) {
  return callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    ...extra
  });
}

function formatMoney(value) {
  return `${Math.round(Number(value) || 0).toLocaleString("uz-UZ")} so‘m`;
}

function tgDisplayName(from) {
  const full = [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim();
  return full || (from?.username ? `@${from.username}` : `Foydalanuvchi ${from?.id || ""}`.trim());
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
  await supabase.from("telegram_bot_states").upsert({
    telegram_id: telegramId,
    step,
    draft,
    updated_at: new Date().toISOString()
  });
}

async function clearBotState(telegramId) {
  await setBotState(telegramId, "idle", {});
}

async function getDbUser(telegramId) {
  if (!hasSupabase()) return null;
  const { data } = await supabase
    .from("users")
    .select("*")
    .eq("telegram_id", telegramId)
    .maybeSingle();
  return data || null;
}

async function upsertDbUser(from, fields) {
  const existing = await getDbUser(from.id);
  const nowIso = new Date().toISOString();
  if (existing) {
    const { data, error } = await supabase
      .from("users")
      .update({
        telegram_username: from.username || existing.telegram_username || "",
        name: fields.name || existing.name,
        phone: fields.phone !== undefined ? fields.phone : existing.phone,
        city: fields.city || existing.city || "Toshkent",
        role: fields.role || existing.role || "customer",
        updated_at: nowIso,
        last_login_at: nowIso
      })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from("users")
    .insert({
      telegram_id: from.id,
      telegram_username: from.username || "",
      name: fields.name || tgDisplayName(from),
      phone: fields.phone || "",
      city: fields.city || "Toshkent",
      role: fields.role || "customer",
      last_login_at: nowIso
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

function roleChoiceKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "🚜 Maxsus texnika egasi", callback_data: "role:provider:equipment" }],
      [{ text: "👷 Quruvchi / Usta / Brigada", callback_data: "role:provider:service" }],
      [{ text: "🧱 Material sotuvchi", callback_data: "role:provider:material" }],
      [{ text: "🏠 Uy quruvchi (Mijoz)", callback_data: "role:customer:none" }]
    ]
  };
}

function cityKeyboard(prefix = "city") {
  const rows = [];
  for (let i = 0; i < CITIES.length; i += 2) {
    rows.push(
      CITIES.slice(i, i + 2).map(city => ({
        text: city,
        callback_data: `${prefix}:${city}`
      }))
    );
  }
  return { inline_keyboard: rows };
}

function providerMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "➕ Yangi e’lon qo‘shish", callback_data: "menu:new_listing" }],
      [
        { text: "📋 Mening e’lonlarim", callback_data: "menu:my_listings" },
        { text: "📦 Buyurtmalarim", callback_data: "menu:my_orders" }
      ],
      [{ text: "⚙️ Profil / Rolni almashtirish", callback_data: "menu:switch_role" }]
    ]
  };
}

function customerMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "👷 Texnika / Usta / Sotuvchi sifatida qo‘shilish", callback_data: "menu:switch_role" }]
    ]
  };
}

async function sendMainMenu(chatId, user) {
  const roleTitle = user.role === "provider" ? "Tadbirkor / Usta / Texnika egasi" : "Uy quruvchi";
  const phoneLabel = user.phone || "Kiritilmagan";
  const summary =
    `🏠 IMORA kabinetingiz\n\n` +
    `• Ism / Biznes: ${user.name}\n` +
    `• Shahar: ${user.city}\n` +
    `• Telefon: ${phoneLabel}\n` +
    `• Rol: ${roleTitle}`;

  if (user.role === "provider") {
    await sendMsg(
      chatId,
      `${summary}\n\nSaytga kirmasdan turib shu bot orqali texnika, usta xizmati yoki material e’lonini joylashingiz mumkin:`,
      { reply_markup: providerMenuKeyboard() }
    );
  } else {
    await sendMsg(
      chatId,
      `${summary}\n\n2D/3D loyihalash va AI smeta uchun IMORA saytidan foydalanishingiz mumkin. Agar siz usta, texnika egasi yoki sotuvchi bo‘lsangiz, pastdagi tugma orqali rolingizni o‘zgartirib e’lon joylang:`,
      { reply_markup: customerMenuKeyboard() }
    );
  }
}

async function beginListingCreation(chatId, telegramId, user, presetType = "") {
  if (presetType && LISTING_TYPE_LABELS[presetType]) {
    const draft = { type: presetType };
    await setBotState(telegramId, "listing_business", draft);
    await sendMsg(
      chatId,
      `📝 Yangi e’lon (${LISTING_TYPE_LABELS[presetType]})\n\n1/6. Biznes, kompaniya yoki brigada nomini yozing:`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: `✅ "${user.name}" nomidan foydalanish`, callback_data: "l_biz_use_user" }]]
        }
      }
    );
    return;
  }

  await setBotState(telegramId, "listing_type", {});
  await sendMsg(chatId, "Qaysi turdagi e’lon qo‘shmoqchisiz?", {
    reply_markup: {
      inline_keyboard: [
        [{ text: "🚜 Maxsus texnika ijarasi", callback_data: "l_type:equipment" }],
        [{ text: "👷 Usta / Quruvchi brigada", callback_data: "l_type:service" }],
        [{ text: "🧱 Qurilish materiallari", callback_data: "l_type:material" }]
      ]
    }
  });
}

async function askListingTitle(chatId, telegramId, draft) {
  await setBotState(telegramId, "listing_title", draft);
  const suggestions = QUICK_TITLES[draft.type] || [];
  const rows = suggestions.map(item => [{ text: item, callback_data: `l_title:${item}` }]);
  await sendMsg(
    chatId,
    `2/6. Texnika, xizmat yoki mahsulot nomini yozing (yoki tayyor variantlardan tanlang):`,
    { reply_markup: { inline_keyboard: rows } }
  );
}

async function askListingUnit(chatId, telegramId, draft) {
  await setBotState(telegramId, "listing_unit", draft);
  const units = QUICK_UNITS[draft.type] || ["dona", "kun", "m²"];
  await sendMsg(chatId, "3/6. Narx birligini tanlang yoki yozing (masalan: kun, m², qop):", {
    reply_markup: {
      inline_keyboard: [units.map(u => ({ text: u, callback_data: `l_unit:${u}` }))]
    }
  });
}

async function askListingPrice(chatId, telegramId, draft) {
  await setBotState(telegramId, "listing_price", draft);
  await sendMsg(
    chatId,
    `4/6. Narxni so‘mda kiriting (1 ${draft.unit} uchun, faqat raqam, masalan: 1200000):`
  );
}

async function askListingStock(chatId, telegramId, draft) {
  await setBotState(telegramId, "listing_stock", draft);
  const promptText =
    draft.type === "equipment"
      ? "5/6. Nechta texnika mavjud? (sonini yozing):"
      : draft.type === "service"
      ? "5/6. Brigada quvvati yoki ishchi soni (sonini yozing):"
      : "5/6. Ombordagi miqdor (sonini yozing):";

  const quick =
    draft.type === "material" ? ["100", "500", "1000"] : ["1", "2", "5"];

  await sendMsg(chatId, promptText, {
    reply_markup: {
      inline_keyboard: [quick.map(n => ({ text: n, callback_data: `l_stock:${n}` }))]
    }
  });
}

async function askListingNote(chatId, telegramId, draft) {
  await setBotState(telegramId, "listing_note", draft);
  await sendMsg(
    chatId,
    "6/6. Qisqacha izoh yozing (yetkazib berish, ish tajribasi, ish hududi):",
    {
      reply_markup: {
        inline_keyboard: [[{ text: "⏭ O‘tkazib yuborish", callback_data: "l_note_skip" }]]
      }
    }
  );
}

async function finalizeListing(chatId, from, draft) {
  const user = await getDbUser(from.id);
  if (!user) {
    await clearBotState(from.id);
    await sendMsg(chatId, "Profil topilmadi. /start ni bosing.");
    return;
  }

  const { data: created, error } = await supabase
    .from("listings")
    .insert({
      user_id: user.id,
      business: draft.business || user.name,
      type: draft.type,
      type_label: LISTING_TYPE_LABELS[draft.type] || "E’lon",
      title: draft.title,
      price: Number(draft.price) || 0,
      unit: draft.unit || "dona",
      stock: Number(draft.stock) || 1,
      phone: user.phone || "Telegram orqali",
      city: user.city || "Toshkent",
      note: draft.note || "",
      owner_phone: user.phone || "",
      status: "Moderation"
    })
    .select("*")
    .single();

  await clearBotState(from.id);
  if (error) throw error;

  await sendMsg(
    chatId,
    `✅ E’loningiz IMORA bazasiga saqlandi va sayt Marketplace’ida ko‘rinadi!\n\n` +
      `• Turi: ${created.type_label}\n` +
      `• Biznes: ${created.business}\n` +
      `• Nomi: ${created.title}\n` +
      `• Narx: ${formatMoney(created.price)} / ${created.unit}\n` +
      `• Soni/Ombor: ${created.stock}\n` +
      `• Shahar: ${created.city}\n` +
      `• Aloqa: ${created.phone}`,
    { reply_markup: providerMenuKeyboard() }
  );
}

async function showMyListings(chatId, user) {
  const { data: rows, error } = await supabase
    .from("listings")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) throw error;
  if (!rows || !rows.length) {
    await sendMsg(chatId, "Sizda hali e’lonlar yo‘q. Yangi e’lon qo‘shishingiz mumkin:", {
      reply_markup: providerMenuKeyboard()
    });
    return;
  }

  for (const item of rows) {
    await sendMsg(
      chatId,
      `📌 ${item.title}\n` +
        `• Tur: ${item.type_label}\n` +
        `• Narx: ${formatMoney(item.price)} / ${item.unit}\n` +
        `• Ombor/soni: ${item.stock} · Shahar: ${item.city}\n` +
        `• Holat: ${item.status}`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: "🗑 O‘chirish", callback_data: `del_listing:${item.id}` }]]
        }
      }
    );
  }
}

async function showMyOrders(chatId, user) {
  const { data: ownListings } = await supabase
    .from("listings")
    .select("id")
    .eq("user_id", user.id);
  const ownIds = new Set((ownListings || []).map(x => x.id));

  const { data: orders, error } = await supabase
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;

  const matched = (orders || []).filter(
    o =>
      (o.listing_id && ownIds.has(o.listing_id)) ||
      (user.phone && (o.provider_phone === user.phone || o.phone === user.phone))
  );

  if (!matched.length) {
    await sendMsg(chatId, "Hozircha sizga kelgan buyurtmalar yo‘q.", {
      reply_markup: providerMenuKeyboard()
    });
    return;
  }

  const text = matched
    .slice(0, 8)
    .map(o => {
      const cust = o.customer_snapshot || {};
      return (
        `🛒 ${o.item} (${o.qty || "1"})\n` +
        `• Summa: ${formatMoney(o.price)}\n` +
        `• Mijoz: ${cust.name || "Noma’lum"} · ${cust.phone || "Telegram orqali"}\n` +
        `• Kod: ${o.order_code}`
      );
    })
    .join("\n\n");

  await sendMsg(chatId, `📦 Oxirgi buyurtmalar (${matched.length} ta):\n\n${text}`, {
    reply_markup: providerMenuKeyboard()
  });
}

async function handleWebAuthDeepLink(message, sessionCode) {
  const chatId = message.chat?.id;
  const from = message.from;

  const { data: session, error: sessionErr } = await supabase
    .from("telegram_auth_sessions")
    .select("*")
    .eq("code", sessionCode)
    .maybeSingle();

  if (sessionErr || !session) {
    await sendMsg(chatId, "Kirish havolasi topilmadi yoki eskirgan. Saytdan yangi havola oling.");
    return;
  }

  if (session.status !== "pending") {
    await sendMsg(chatId, "Bu kirish havolasi allaqachon ishlatilgan. Saytdan qaytadan kirishingiz mumkin.");
    return;
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await supabase
      .from("telegram_auth_sessions")
      .update({ status: "expired" })
      .eq("id", session.id);

    await sendMsg(chatId, "Kirish havolasining vaqti tugagan (10 daqiqa). Saytda qayta bosing.");
    return;
  }

  const user = await upsertDbUser(from, {
    name: (session.requested_name || "").trim() || undefined,
    city: session.city,
    role: session.role
  });

  const { error: verifyErr } = await supabase
    .from("telegram_auth_sessions")
    .update({
      status: "verified",
      user_id: user.id,
      telegram_id: from.id
    })
    .eq("id", session.id);

  if (verifyErr) throw verifyErr;

  const extraNote = user.phone
    ? ""
    : "\n\nIxtiyoriy: buyurtmalarda bog‘lanish uchun pastdagi tugma orqali telefon raqamingizni ham ulashing.";

  const payload = {
    text: `✅ IMORA platformasiga muvaffaqiyatli kirdingiz, ${user.name}!\n\nBrauzerga qayting — kabinetingiz avtomatik ochiladi.${extraNote}`
  };

  if (!user.phone) {
    payload.reply_markup = {
      keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    };
  }

  await sendMsg(chatId, payload.text, payload.reply_markup ? { reply_markup: payload.reply_markup } : {});
}

async function handleDirectStart(chatId, from) {
  if (!hasSupabase()) {
    await sendMsg(chatId, "Serverda Supabase bazasi hali sozlanmagan.");
    return;
  }

  await clearBotState(from.id);
  const existing = await getDbUser(from.id);
  if (existing && existing.phone) {
    await sendMainMenu(chatId, existing);
    return;
  }

  await sendMsg(
    chatId,
    "👋 IMORA platformasining rasmiy botiga xush kelibsiz!\n\n" +
      "Saytga kirmasdan turib ro‘yxatdan o‘tish va xizmat/texnika e’lonlarini joylash uchun rolingizni tanlang:",
    { reply_markup: roleChoiceKeyboard() }
  );
}

async function handleContactMessage(message) {
  const contact = message.contact;
  const from = message.from;
  const chatId = message.chat?.id;
  if (!contact || !from || !chatId || !hasSupabase()) return;
  if (contact.user_id && Number(contact.user_id) !== Number(from.id)) return;

  const raw = String(contact.phone_number || "").trim();
  if (!raw) return;
  const normalizedPhone = raw.startsWith("+") ? raw : `+${raw}`;

  const state = await getBotState(from.id);
  if (state.step === "await_phone") {
    const draft = state.draft || {};
    const user = await upsertDbUser(from, {
      name: draft.name,
      city: draft.city || "Toshkent",
      role: draft.role || "customer",
      phone: normalizedPhone
    });
    await clearBotState(from.id);
    await sendMsg(chatId, `✅ Ro‘yxatdan o‘tish yakunlandi! Telefon: ${normalizedPhone}`, {
      reply_markup: { remove_keyboard: true }
    });
    if (user.role === "provider" && draft.defaultType) {
      await beginListingCreation(chatId, from.id, user, draft.defaultType);
    } else {
      await sendMainMenu(chatId, user);
    }
    return;
  }

  await upsertDbUser(from, { phone: normalizedPhone });
  await sendMsg(chatId, `📱 Telefon raqamingiz (${normalizedPhone}) IMORA profilingizga saqlandi.`, {
    reply_markup: { remove_keyboard: true }
  });
}

async function handleTextStep(message, state) {
  const chatId = message.chat.id;
  const from = message.from;
  const text = String(message.text || "").trim();
  const draft = state.draft || {};

  if (state.step === "await_name") {
    draft.name = text.slice(0, 120);
    await setBotState(from.id, "await_city", draft);
    await sendMsg(chatId, "Shahringizni tanlang:", { reply_markup: cityKeyboard("onboard_city") });
    return;
  }

  if (state.step === "await_phone") {
    const digits = text.replace(/\D/g, "");
    if (digits.length < 9) {
      await sendMsg(chatId, "Iltimos, to‘g‘ri telefon raqam kiriting (masalan: +998901234567) yoki pastdagi tugmani bosing.");
      return;
    }
    const normalizedPhone = text.startsWith("+") ? text : `+${digits}`;
    const user = await upsertDbUser(from, {
      name: draft.name,
      city: draft.city || "Toshkent",
      role: draft.role || "customer",
      phone: normalizedPhone
    });
    await clearBotState(from.id);
    await sendMsg(chatId, `✅ Ro‘yxatdan o‘tish yakunlandi!`, {
      reply_markup: { remove_keyboard: true }
    });
    if (user.role === "provider" && draft.defaultType) {
      await beginListingCreation(chatId, from.id, user, draft.defaultType);
    } else {
      await sendMainMenu(chatId, user);
    }
    return;
  }

  if (state.step === "listing_business") {
    draft.business = text.slice(0, 120);
    await askListingTitle(chatId, from.id, draft);
    return;
  }

  if (state.step === "listing_title") {
    draft.title = text.slice(0, 150);
    await askListingUnit(chatId, from.id, draft);
    return;
  }

  if (state.step === "listing_unit") {
    draft.unit = text.slice(0, 30);
    await askListingPrice(chatId, from.id, draft);
    return;
  }

  if (state.step === "listing_price") {
    const cleaned = Number(text.replace(/[\s,_]/g, ""));
    if (!Number.isFinite(cleaned) || cleaned < 0 || cleaned > 100000000000) {
      await sendMsg(chatId, "Narxni faqat musbat raqam bilan kiriting (masalan: 850000).");
      return;
    }
    draft.price = Math.round(cleaned);
    await askListingStock(chatId, from.id, draft);
    return;
  }

  if (state.step === "listing_stock") {
    const cleaned = Number(text.replace(/[\s,_]/g, ""));
    if (!Number.isFinite(cleaned) || cleaned < 0 || cleaned > 100000000) {
      await sendMsg(chatId, "Miqdorni butun son bilan kiriting (masalan: 1 yoki 500).");
      return;
    }
    draft.stock = Math.round(cleaned);
    await askListingNote(chatId, from.id, draft);
    return;
  }

  if (state.step === "listing_note") {
    draft.note = text.slice(0, 400);
    await finalizeListing(chatId, from, draft);
    return;
  }

  const user = await getDbUser(from.id);
  if (user) {
    await sendMainMenu(chatId, user);
  } else {
    await handleDirectStart(chatId, from);
  }
}

async function handleCallbackQuery(query) {
  const data = String(query.data || "");
  const from = query.from;
  const chatId = query.message?.chat?.id;
  await callTelegram("answerCallbackQuery", { callback_query_id: query.id }).catch(() => {});
  if (!chatId || !from || !hasSupabase()) return;

  if (data.startsWith("role:")) {
    const [, role, defaultType] = data.split(":");
    const existing = await getDbUser(from.id);
    if (existing && existing.phone) {
      const updated = await upsertDbUser(from, { role });
      await clearBotState(from.id);
      if (role === "provider" && defaultType && defaultType !== "none") {
        await beginListingCreation(chatId, from.id, updated, defaultType);
      } else {
        await sendMainMenu(chatId, updated);
      }
      return;
    }

    const draft = {
      role,
      defaultType: defaultType === "none" ? "" : defaultType
    };
    await setBotState(from.id, "await_name", draft);
    const tgName = tgDisplayName(from);
    await sendMsg(
      chatId,
      "Ismingiz yoki biznes/brigada nomini kiriting:",
      {
        reply_markup: {
          inline_keyboard: [[{ text: `✅ "${tgName}" dan foydalanish`, callback_data: "onboard_name_tg" }]]
        }
      }
    );
    return;
  }

  if (data === "onboard_name_tg") {
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), name: tgDisplayName(from) };
    await setBotState(from.id, "await_city", draft);
    await sendMsg(chatId, "Shahringizni tanlang:", { reply_markup: cityKeyboard("onboard_city") });
    return;
  }

  if (data.startsWith("onboard_city:")) {
    const city = data.slice("onboard_city:".length);
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), city };
    await setBotState(from.id, "await_phone", draft);
    await sendMsg(
      chatId,
      "📞 Telefon raqamingizni yuboring (pastdagi tugmani bosing yoki +998... ko‘rinishida yozing):",
      {
        reply_markup: {
          keyboard: [[{ text: "📱 Telefon raqamni ulashish", request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      }
    );
    return;
  }

  if (data === "menu:switch_role") {
    await clearBotState(from.id);
    await sendMsg(chatId, "Yangi rolni tanlang:", { reply_markup: roleChoiceKeyboard() });
    return;
  }

  if (data === "menu:new_listing") {
    const user = await getDbUser(from.id);
    if (!user) {
      await handleDirectStart(chatId, from);
      return;
    }
    await beginListingCreation(chatId, from.id, user);
    return;
  }

  if (data === "menu:my_listings") {
    const user = await getDbUser(from.id);
    if (!user) {
      await handleDirectStart(chatId, from);
      return;
    }
    await showMyListings(chatId, user);
    return;
  }

  if (data === "menu:my_orders") {
    const user = await getDbUser(from.id);
    if (!user) {
      await handleDirectStart(chatId, from);
      return;
    }
    await showMyOrders(chatId, user);
    return;
  }

  if (data.startsWith("del_listing:")) {
    const listingId = Number(data.slice("del_listing:".length));
    const user = await getDbUser(from.id);
    if (!user || !Number.isInteger(listingId)) return;
    await supabase.from("listings").delete().eq("id", listingId).eq("user_id", user.id);
    await sendMsg(chatId, "🗑 E’lon o‘chirildi.", { reply_markup: providerMenuKeyboard() });
    return;
  }

  if (data.startsWith("l_type:")) {
    const type = data.slice("l_type:".length);
    const user = await getDbUser(from.id);
    if (!user) return;
    await beginListingCreation(chatId, from.id, user, type);
    return;
  }

  if (data === "l_biz_use_user") {
    const state = await getBotState(from.id);
    const user = await getDbUser(from.id);
    if (!user) return;
    const draft = { ...(state.draft || {}), business: user.name };
    await askListingTitle(chatId, from.id, draft);
    return;
  }

  if (data.startsWith("l_title:")) {
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), title: data.slice("l_title:".length) };
    await askListingUnit(chatId, from.id, draft);
    return;
  }

  if (data.startsWith("l_unit:")) {
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), unit: data.slice("l_unit:".length) };
    await askListingPrice(chatId, from.id, draft);
    return;
  }

  if (data.startsWith("l_stock:")) {
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), stock: Number(data.slice("l_stock:".length)) || 1 };
    await askListingNote(chatId, from.id, draft);
    return;
  }

  if (data === "l_note_skip") {
    const state = await getBotState(from.id);
    const draft = { ...(state.draft || {}), note: "" };
    await finalizeListing(chatId, from, draft);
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

  const text = String(message.text || "").trim();
  const chatId = message.chat?.id;
  const from = message.from;
  if (!chatId || !from) return;

  if (text.startsWith("/start")) {
    const code = text.split(/\s+/)[1] || "";
    if (code) {
      await handleWebAuthDeepLink(message, code);
      return;
    }
    await handleDirectStart(chatId, from);
    return;
  }

  if (text === "/cancel") {
    await clearBotState(from.id);
    const user = await getDbUser(from.id);
    await sendMsg(chatId, "Amal bekor qilindi.", { reply_markup: { remove_keyboard: true } });
    if (user) await sendMainMenu(chatId, user);
    return;
  }

  if (text === "/menu") {
    await clearBotState(from.id);
    const user = await getDbUser(from.id);
    if (user) await sendMainMenu(chatId, user);
    else await handleDirectStart(chatId, from);
    return;
  }

  if (text === "/new") {
    if (!hasSupabase()) return;
    const user = await getDbUser(from.id);
    if (!user || !user.phone) {
      await handleDirectStart(chatId, from);
      return;
    }
    if (user.role !== "provider") {
      await upsertDbUser(from, { role: "provider" });
    }
    await beginListingCreation(chatId, from.id, user);
    return;
  }

  if (text === "/my") {
    const user = await getDbUser(from.id);
    if (user) await showMyListings(chatId, user);
    else await handleDirectStart(chatId, from);
    return;
  }

  if (text === "/orders") {
    const user = await getDbUser(from.id);
    if (user) await showMyOrders(chatId, user);
    else await handleDirectStart(chatId, from);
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
        await processUpdate(update).catch(err => {
          console.error("Telegram update xatoligi:", err.message);
        });
      }
    } catch (error) {
      console.error("Telegram polling xatoligi:", error.message);
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
  }
}

export async function startTelegramBot() {
  if (!BOT_TOKEN) {
    console.log("Telegram bot token kiritilmagan (TELEGRAM_BOT_TOKEN). Bot polling o'chirilgan.");
    return;
  }

  try {
    const me = await callTelegram("getMe");
    if (me?.username) {
      botUsername = me.username;
    }
    await callTelegram("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
    await callTelegram("setMyCommands", {
      commands: [
        { command: "start", description: "Boshlash / Ro‘yxatdan o‘tish" },
        { command: "menu", description: "Asosiy menyu" },
        { command: "new", description: "Yangi texnika/usta/material e’loni" },
        { command: "my", description: "Mening e’lonlarim" },
        { command: "orders", description: "Buyurtmalarim" },
        { command: "cancel", description: "Joriy amalni bekor qilish" }
      ]
    }).catch(() => {});
    pollingActive = true;
    console.log(`IMORA Telegram Bot faol: @${botUsername}`);
    pollLoop();
  } catch (error) {
    console.error("Telegram botni ishga tushirishda xatolik:", error.message);
  }
}
