
import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import crypto from "node:crypto";
import { installServiceRequests } from "./lib/service-requests.js";
import fs from "node:fs";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { cached, invalidateCache, getCacheStats } from "./lib/runtimeCache.js";
import { constructionKnowledge } from "./data/constructionKnowledge.js";
import { hasSupabase, hashToken, randomCode, requireSupabase, supabase } from "./lib/supabase.js";
import {
  ensureBotUsername,
  fetchTelegramMedia,
  findUserByPhone,
  generateSixDigitCode,
  getBotUsername,
  getTelegramStatus,
  isAdminTelegramId,
  isTelegramConfigured,
  normalizePhone,
  notifyAdminsNewBuilder,
  notifyAdminsNewListing,
  notifyAdminsNewOrder,
  notifyAdminsPremiumRequest,
  notifyUserPremiumStatus,
  notifyBuildersNewTender,
  processUpdate,
  sendBotMessage,
  setupTelegramWebhook,
  startTelegramBot
} from "./lib/telegramBot.js";
import { answerFollowupQuestion, generateAiAdvice, getAiConfig, parseBlueprintImageWithAi, parseHousePromptWithAi } from "./lib/aiAdvisor.js";
import { calculateBoqEstimate } from "./lib/boqCalculator.js";
import { buildEstimateValidation, inferCatalogKey, resolveMarketplacePricing } from "./lib/marketplacePricing.js";
import {
  CITY_CENTERS,
  LISTING_KIND_LABELS,
  LISTING_KIND_TO_TYPE,
  MODERATION_STATUSES,
  TYPE_TO_LISTING_KIND,
  UZBEKISTAN_REGIONS,
  buildListingHashtags,
  buildPublishedSnapshot,
  expandSearchTerms,
  getMarketplaceCatalog,
  hasMaterialEditChange,
  invalidateCatalogCache,
  legacyToModerationStatus,
  moderationToLegacyStatus,
  normalizeSearchText
} from "./lib/marketplaceCatalog.js";
import {
  ensurePartnerProfileForUser,
  fetchPartnersAndUsersMap,
  loadListingJoinContext,
  maskPhoneForGuest,
  notifyPartnerEvent,
  recordModerationLog,
  sanitizeMediaList,
  sanitizeMediaUrl,
  serializeMarketplaceListing,
  serializePartnerProfile
} from "./lib/partnerService.js";

const app = express();
const ALLOWED_ORIGINS = new Set([
  "https://www.imoraspace.uz",
  "https://imoraspace.uz",
  "https://imoraspace.vercel.app",
  "http://localhost:5002",
  "http://127.0.0.1:5002",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  if (process.env.VERCEL || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.has(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));
app.use(express.json({ limit: "6mb" }));

if (!process.env.VERCEL) {
  app.use(express.static("public"));
}

const rateLimitBuckets = new Map();
function createRateLimiter({ windowMs, maxRequests, keyPrefix, message }) {
  return (req, res, next) => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
    }
    bucket.count += 1;
    rateLimitBuckets.set(key, bucket);
    if (rateLimitBuckets.size > 4000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (v.resetAt <= now) rateLimitBuckets.delete(k);
      }
    }
    if (bucket.count > maxRequests) {
      return res.status(429).json({ error: message || "Juda ko‘p so‘rov yuborildi. Biroz kutib qayta urinib ko‘ring." });
    }
    next();
  };
}

const authInitLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: "auth_init",
  message: "Kirish so‘rovlari juda ko‘payib ketdi. 10 daqiqadan keyin urinib ko‘ring."
});
const authVerifyLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: "auth_verify",
  message: "Kod kiritish urinishlari limiti tugadi. Yangi kod oling yoki biroz kuting."
});
const aiLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: "ai_req",
  message: "AI so‘rovlari limiti vaqtincha tugadi. Birozdan so‘ng qayta urinib ko‘ring."
});

app.get(["/", "/logova"], (_req, res) => {
  const htmlPath = new URL("./public/index.html", import.meta.url);
  res.type("html").send(fs.readFileSync(htmlPath, "utf8"));
});

const SESSION_COOKIE = "imora_session";
const GUEST_TRIAL_COOKIE = "imora_guest_trial";
const GUEST_TRIAL_LIMIT = 3;
const SESSION_DAYS = 365;
const SESSION_SLIDE_THRESHOLD_MS = 350 * 24 * 60 * 60 * 1000;
const AUTH_CODE_MINUTES = 10;

function guestTrialSecret() {
  return process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN || process.env.SUPABASE_SERVICE_ROLE_KEY || "imora-guest-trial-key";
}

function signGuestCount(count) {
  const payload = String(Math.max(0, Math.min(99, Math.round(Number(count) || 0))));
  const sig = crypto.createHmac("sha256", guestTrialSecret()).update(payload).digest("hex").slice(0, 24);
  return `${payload}.${sig}`;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readGuestTrialCount(req) {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[GUEST_TRIAL_COOKIE] || "";
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return 0;
  const expected = crypto.createHmac("sha256", guestTrialSecret()).update(payload).digest("hex").slice(0, 24);
  if (!safeEqual(sig, expected)) return 0;
  const num = Number(payload);
  return Number.isInteger(num) && num >= 0 ? num : 0;
}

function setGuestTrialCookie(req, res, count) {
  const maxAge = 30 * 24 * 60 * 60;
  const isSecure = Boolean(process.env.VERCEL) || req.headers["x-forwarded-proto"] === "https";
  res.append(
    "Set-Cookie",
    `${GUEST_TRIAL_COOKIE}=${encodeURIComponent(signGuestCount(count))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure ? "; Secure" : ""}`
  );
}

function parseCookies(header = "") {
  const result = {};
  for (const part of String(header).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch (_e) {
      result[key] = rawVal;
    }
  }
  return result;
}

function extractSessionToken(req) {
  const auth = String(req.headers.authorization || "");
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || "";
}

function setSessionCookie(req, res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const isSecure = Boolean(process.env.VERCEL) || req.headers["x-forwarded-proto"] === "https";
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure ? "; Secure" : ""}`
  );
}

function clearSessionCookie(req, res) {
  const isSecure = Boolean(process.env.VERCEL) || req.headers["x-forwarded-proto"] === "https";
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure ? "; Secure" : ""}`
  );
}

const MONTHLY_FREE_PROJECT_LIMIT = 5;
const MANAGER_TELEGRAM = (process.env.MANAGER_TELEGRAM || "nazarov_df").replace(/^@/, "").trim();
const MANAGER_PHONE = (process.env.MANAGER_PHONE || "+998338988017").trim();

function getManagerContact() {
  return { telegram: MANAGER_TELEGRAM, phone: MANAGER_PHONE };
}

function getCurrentMonthStartIso() {
  const nowTashkent = new Date(Date.now() + 5 * 3600 * 1000);
  return new Date(Date.UTC(nowTashkent.getUTCFullYear(), nowTashkent.getUTCMonth(), 1, -5, 0, 0)).toISOString();
}

async function getPremiumUsersMap(db = supabase) {
  if (!hasSupabase() || !db) return {};
  return cached("premium_users", 30000, async () => {
    try {
      const { data } = await db
        .from("imora_settings")
        .select("value")
        .eq("key", "premium_users")
        .maybeSingle();
      return data?.value && typeof data.value === "object" ? data.value : {};
    } catch (_e) {
      return {};
    }
  });
}

async function setUserPremiumStatus(db, userId, enabled, adminId = null) {
  invalidateCache("premium_users");
  const current = await getPremiumUsersMap(db);
  const next = { ...current };
  const key = String(userId);
  if (enabled) {
    next[key] = { grantedAt: new Date().toISOString(), grantedBy: adminId || null };
  } else {
    delete next[key];
  }
  const { error } = await db.from("imora_settings").upsert({
    key: "premium_users",
    value: next,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
  invalidateCache("premium_users");
  return next;
}

async function getUserMonthlyProjectLimit(db, user, premiumMap = null) {
  const isAdmin = Boolean(user?.isAdmin || user?.role === "admin" || isAdminTelegramId(user?.telegramId || user?.telegram_id));
  const map = premiumMap || (await getPremiumUsersMap(db));
  const isPremium = Boolean(map[String(user?.id)]);
  const isUnlimited = isAdmin || isPremium;
  let used = 0;
  if (db && user?.id) {
    try {
      const { count } = await db
        .from("projects")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", getCurrentMonthStartIso());
      used = Number(count || 0);
    } catch (_e) {}
  }
  return {
    limit: MONTHLY_FREE_PROJECT_LIMIT,
    used,
    remaining: isUnlimited ? null : Math.max(0, MONTHLY_FREE_PROJECT_LIMIT - used),
    isPremium,
    isUnlimited
  };
}

function serializeUser(row, premiumMap = {}) {
  if (!row) return null;
  const isAdmin = row.role === "admin" || isAdminTelegramId(row.telegram_id);
  const isPremium = Boolean(premiumMap && premiumMap[String(row.id)]);
  return {
    id: row.id,
    telegramId: row.telegram_id,
    telegramUsername: row.telegram_username || "",
    name: row.name,
    phone: row.phone || "",
    city: row.city || "Toshkent",
    role: row.role || "customer",
    isAdmin,
    isPremium,
    isBlocked: Boolean(row.is_blocked),
    profileCompleted: Boolean(row.profile_completed)
  };
}

function serializeListing(row, includeContact = true) {
  const realPhone = row.phone || "";
  const realOwnerPhone = row.owner_phone || row.phone || "";
  return {
    id: String(row.id),
    userId: row.user_id || null,
    business: row.business,
    type: row.type,
    listingKind: row.listing_kind || TYPE_TO_LISTING_KIND[row.type] || "product",
    typeLabel: row.type_label,
    catalogKey: row.catalog_key || inferCatalogKey({ type: row.type, title: row.title }),
    title: row.title,
    price: Number(row.price) || 0,
    unit: row.unit || "dona",
    stock: Number(row.stock) || 0,
    phone: includeContact ? realPhone : maskPhoneForGuest(realPhone),
    city: row.city || "Toshkent",
    note: row.note || "",
    ownerPhone: includeContact ? realOwnerPhone : "",
    phoneLocked: !includeContact,
    status: row.status || "Moderation",
    moderationStatus: legacyToModerationStatus(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at || null
  };
}

async function getPublishedListingsForPricing() {
  if (hasSupabase()) {
    return cached("published_listings_pricing", 20000, async () => {
      try {
        const { data, error } = await supabase
          .from("listings")
          .select("id, user_id, business, type, listing_kind, type_label, catalog_key, title, price, unit, stock, phone, owner_phone, city, note, status, moderation_status, created_at, updated_at")
          .eq("status", "Published");
        if (!error && Array.isArray(data)) {
          return data.map(row => serializeListing(row, true));
        }
      } catch (_e) {}
      return [];
    });
  }
  return listings.filter(l => (l.status || "Published") === "Published");
}

async function loadPartnerBundleForUser(db, userId) {
  if (!db || !userId) return null;
  const { data: profile } = await db
    .from("partner_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile) return null;
  const [{ data: services }, { data: userRow }] = await Promise.all([
    db.from("partner_services").select("category_id, item_id").eq("partner_id", profile.id),
    db.from("users").select("id, name, phone, city, telegram_id, telegram_username").eq("id", userId).maybeSingle()
  ]);
  return serializePartnerProfile(profile, userRow, services || [], true);
}

function serializeOrder(row) {
  return {
    id: row.order_code || String(row.id),
    item: row.item,
    qty: row.qty || "",
    supplier: row.supplier || "",
    price: Number(row.price) || 0,
    phone: row.phone || "",
    listingId: row.listing_id ? String(row.listing_id) : "",
    providerPhone: row.provider_phone || "",
    user: row.customer_snapshot || null,
    status: row.status || "Qabul qilindi",
    createdAt: row.created_at
  };
}

async function attachAuth(req, _res, next) {
  req.user = null;
  req.sessionId = null;
  req.sessionExpiresAt = null;
  req.rawSessionToken = "";
  let token;
  try { token = extractSessionToken(req); } catch (_e) { return next(); }
  if (!token || !hasSupabase()) return next();

  try {
    const lookupSession = async value => {
      const { data, error } = await supabase.from("user_sessions")
        .select("id, user_id, expires_at").eq("token_hash", hashToken(value)).maybeSingle();
      if (error) throw error;
      return data;
    };
    let session = await lookupSession(token);
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
      const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE] || "";
      if (cookieToken && cookieToken !== token) {
        session = await lookupSession(cookieToken);
        token = cookieToken;
      }
    }

    const expMs = session ? new Date(session.expires_at).getTime() : 0;
    if (!session || expMs <= Date.now()) {
      return next();
    }

    const { data: user } = await supabase
      .from("users")
      .select("*")
      .eq("id", session.user_id)
      .maybeSingle();

    if (user && !user.is_blocked) {
      const premiumMap = await getPremiumUsersMap(supabase);
      req.premiumMap = premiumMap;
      req.user = serializeUser(user, premiumMap);
      req.sessionId = session.id;
      req.sessionExpiresAt = session.expires_at;
      req.rawSessionToken = token;

      // Sliding session renewal: automatically extend expiry when older than 15 days
      if (expMs - Date.now() < SESSION_SLIDE_THRESHOLD_MS) {
        const nextExp = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
        req.sessionExpiresAt = nextExp;
        supabase
          .from("user_sessions")
          .update({ expires_at: nextExp })
          .eq("id", session.id)
          .then(() => {})
          .catch(() => {});
      }
    }
  } catch (err) {
    console.error("Auth lookup error:", err.message);
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Avval Telegram orqali tizimga kiring." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Avval Telegram orqali tizimga kiring." });
  }
  if (!req.user.isAdmin) {
    return res.status(403).json({ error: "Bu bo‘lim faqat administratorlar uchun." });
  }
  next();
}

app.use((req, res, next) => {
  if (req.method === "GET" && ["/api/master-directory", "/api/service-catalog", "/api/marketplace/catalog"].includes(req.path)) return next();
  return attachAuth(req, res, next);
});

// Protected service routes must run after the session has been resolved.
installServiceRequests(app, { requireAuth, requireSupabase });

// Bozor hamkorlari faqat Supabase listings (Published) jadvalidan olinadi — statik mock ro‘yxat ishlatilmaydi
const suppliers = [];

const defaultPrices = {
  cement: 68000,
  brick: 1850,
  gazoblock: 24000,
  monolith: 21000,
  rebar: 9200000,
  concrete: 720000,
  sand: 180000,
  gravel: 210000,
  roof: 125000,
  windows: 1850000,
  insulation: 115000,
  engineering: 165000,
  finishing: 210000
};

async function getLivePrices() {
  if (!hasSupabase()) return { ...defaultPrices };
  return cached("material_prices", 60000, async () => {
    try {
      const { data } = await supabase
        .from("imora_settings")
        .select("value")
        .eq("key", "material_prices")
        .maybeSingle();
      if (data?.value && typeof data.value === "object") {
        return { ...defaultPrices, ...data.value };
      }
    } catch (_e) {}
    return { ...defaultPrices };
  });
}
const listings = [];
const orders = [];   // material buyurtmalari
const bookings = []; // usta / texnika band qilish

// Texnika ijara narxlari (so'm / kun)
const rentPerDay = {excavator:1200000, mixer:850000, truck:650000, crane:2400000, tools:120000};

// Ustalar / brigadalar katalogi (demo)
const masterCatalog = [
  {key:"foundation", role:"Poydevorchi brigada", rate:4200000, unit:"loyiha", rating:4.8, city:"Toshkent", phone:"+998 90 700 11 22", available:true},
  {key:"mason",      role:"G‘isht teruvchi (banno)", rate:95000,  unit:"m²",      rating:4.9, city:"Toshkent", phone:"+998 90 700 33 44", available:true},
  {key:"concrete",   role:"Beton ustasi",            rate:3200000, unit:"loyiha", rating:4.7, city:"Farg‘ona", phone:"+998 91 700 55 66", available:true},
  {key:"roofer",     role:"Tomchi usta",             rate:78000,   unit:"m²",      rating:4.6, city:"Toshkent", phone:"+998 93 700 77 88", available:true},
  {key:"electric",   role:"Elektrik",                rate:65000,   unit:"m²",      rating:4.8, city:"Samarqand", phone:"+998 94 700 99 00", available:true},
  {key:"plumber",    role:"Santexnik",               rate:60000,   unit:"m²",      rating:4.7, city:"Toshkent", phone:"+998 90 701 12 34", available:false},
  {key:"plaster",    role:"Suvoqchi / pardozchi",    rate:88000,   unit:"m²",      rating:4.9, city:"Toshkent", phone:"+998 90 701 56 78", available:true},
  {key:"tiler",      role:"Kafel ustasi",            rate:92000,   unit:"m²",      rating:4.6, city:"Andijon", phone:"+998 95 701 90 12", available:true}
];

const listingTypeLabels = {material:"Material sotuvchi", equipment:"Texnika ijara", service:"Usta / brigada"};

function asPositiveNumber(value, field, min = 1, max = 1000000){
  const number = Number(value);
  if(!Number.isFinite(number) || number < min || number > max){
    const err = new Error(`${field} noto‘g‘ri kiritilgan`);
    err.status = 400;
    throw err;
  }
  return number;
}

function cleanText(value, fallback = ""){
  return String(value ?? fallback).trim().slice(0, 500);
}

function parseCoord(val, maxAbs = 180) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || Math.abs(num) > maxAbs) return null;
  return Number(num.toFixed(6));
}

function normalizeProject(body){
  const wallType = cleanText(body.wallType, "brick");
  const foundationType = cleanText(body.foundationType, "strip");
  const roofType = cleanText(body.roofType, "metal");
  const seismicZone = asPositiveNumber(body.seismicZone || 8, "Seysmik zona", 6, 10);
  const rawBudget = Number(body.budget);
  const budget = Number.isFinite(rawBudget) && rawBudget > 0 ? Math.min(100000, rawBudget) : 0;
  return {
    prompt: cleanText(body.prompt),
    user: body.user || null,
    area: asPositiveNumber(body.area, "Maydon", 20, 1000),
    floors: asPositiveNumber(body.floors, "Qavat", 1, 5),
    rooms: asPositiveNumber(body.rooms, "Xona", 1, 30),
    budget,
    city: cleanText(body.city, "Toshkent"),
    style: cleanText(body.style, "Modern"),
    wallType: ["brick", "gazoblock", "monolith"].includes(wallType) ? wallType : "brick",
    foundationType: ["strip", "slab", "pile"].includes(foundationType) ? foundationType : "strip",
    roofType: ["metal", "soft", "flat"].includes(roofType) ? roofType : "metal",
    seismicZone
  };
}

const wallProfiles = {
  brick: { label:"Pishiq g‘isht", brickPerSqm:145, cement:1, sand:1, concrete:1, rebar:1 },
  gazoblock: { label:"Gazoblok", brickPerSqm:18, cement:.78, sand:.75, concrete:1, rebar:.96 },
  monolith: { label:"Monolit karkas + to‘ldiruvchi devor", brickPerSqm:16, cement:1.16, sand:1.05, concrete:1.22, rebar:1.28 }
};
const foundationProfiles = {
  strip: { label:"Lentasimon poydevor", cement:1, concrete:1, rebar:1, sand:1, gravel:1 },
  slab: { label:"Plita poydevor", cement:1.12, concrete:1.28, rebar:1.32, sand:1.1, gravel:1.12 },
  pile: { label:"Qoziqli poydevor", cement:1.08, concrete:1.18, rebar:1.38, sand:.92, gravel:.9 }
};
const roofProfiles = {
  metal: { label:"Metallocherepitsa", areaCoef:1.25, priceCoef:1, extraConcrete:0, extraRebar:0 },
  soft: { label:"Yumshoq tom", areaCoef:1.18, priceCoef:1.12, extraConcrete:0, extraRebar:0 },
  flat: { label:"Yassi tom + gidroizolyatsiya", areaCoef:1.08, priceCoef:1.24, extraConcrete:.035, extraRebar:.002 }
};
function seismicCoef(zone){
  if(Number(zone) >= 9) return { label:"9 ball", structural:1.18, general:1.06 };
  if(Number(zone) >= 8) return { label:"8 ball", structural:1.1, general:1.03 };
  return { label:"7 ball", structural:1, general:1 };
}
function cityCoef(city){
  const c = cleanText(city, "Toshkent");
  if(c === "Toshkent") return { label: c, factor: 1.08, transportRate: 0.08 };
  if(c === "Samarqand" || c === "Buxoro") return { label: c, factor: 0.98, transportRate: 0.07 };
  return { label: c, factor: 0.92, transportRate: 0.065 };
}

function parsePromptIntent(prompt){
  const text = String(prompt || "").toLowerCase();
  const notes = [];
  let recommendedTier = "standart";
  let tierLabel = "Standart (Optimal)";

  if(/arzon|tejam|ekonom|kam chiqim|byudjet|budjet/.test(text)){
    recommendedTier = "ekonom";
    tierLabel = "Ekonom (Tejamkor)";
    notes.push("Matnda tejamkorlik so‘ralgani uchun Ekonom ssenariy va gazoblok / metallocherepitsa kombinatsiyasi ustuvor qilindi.");
  } else if(/premium|hashamat|lyuks|lux|qimmat|yuqori sifat/.test(text)){
    recommendedTier = "premium";
    tierLabel = "Premium (Yuqori sifat)";
    notes.push("Premium sifat so‘ralgani uchun yaxshilangan izolyatsiya, energotejamkor oynalar va pardoz zaxirasi qo‘shildi.");
  }

  if(/issiq|sovuq|izolyatsiya|teplo|energiya/.test(text)){
    notes.push("Issiqlik saqlash talabi bo‘yicha fasad va tom izolyatsiyasi (bazalt/penoplex) alohida smetaga kiritildi.");
  }
  if(/oshxona|kuxnya|keng|zal|mehmonxona/.test(text)){
    notes.push("Katta oshxona va keng yashash zonasi uchun ventilyatsiya, gaz/suv nuqtalari va kengaytirilgan elektr tarmog‘i hisobga olindi.");
  }
  if(/garaj|podval|yerto‘la|ombor/.test(text)){
    notes.push("Qo‘shimcha texnik/garaj zonasi uchun mustahkamlangan pol plitasi va gidroizolyatsiya tavsiya etiladi.");
  }
  if(/tez|shoshilinch|qisqa muddat/.test(text)){
    notes.push("Tez bitirish maqsadida tayyor gazoblok va parallel brigada rejimi bilan muddatni 15–20% qisqartirish mumkin.");
  }
  if(/mustahkam|poydevor|seysmik|zilzila/.test(text)){
    notes.push("Mustahkam poydevor va seysmik xavfsizlik uchun A500C armatura va M300 beton zaxirasi saqlandi.");
  }

  if(!notes.length){
    notes.push("Sizning parametrlaringiz bo‘yicha muvozanatli Standart smeta va konstruksiya tavsiya qilindi.");
  }

  return { recommendedTier, tierLabel, notes };
}

function materialsCalc({area,floors,rooms,style,wallType,foundationType,roofType,seismicZone,city,activePrices = defaultPrices}){
  const prices = activePrices || defaultPrices;
  const totalArea = Number(area) * Number(floors);
  const coef = {Modern:1.06,Minimal:0.96,Classic:1.12,Milliy:1.14}[style] || 1;
  const wall = wallProfiles[wallType] || wallProfiles.brick;
  const foundation = foundationProfiles[foundationType] || foundationProfiles.strip;
  const roof = roofProfiles[roofType] || roofProfiles.metal;
  const seismic = seismicCoef(seismicZone);
  const region = cityCoef(city);
  const structuralCoef = seismic.structural;
  const generalCoef = seismic.general;
  const wallUnitPrice = prices[wallType] || prices.brick;
  const wallUnitLabel = wallType === "brick" ? "dona" : "blok";
  const concreteQty = Math.ceil((totalArea*.34*wall.concrete*foundation.concrete*structuralCoef) + (Number(area)*roof.extraConcrete));
  const rebarQty = +((totalArea*.018*wall.rebar*foundation.rebar*structuralCoef) + (Number(area)*roof.extraRebar)).toFixed(1);
  const insulationArea = Math.ceil(totalArea * 0.95);
  const list = [
    {key:"cement", name:"Sement", type:"M400/M500", qty:Math.ceil(totalArea*.55*wall.cement*foundation.cement*generalCoef), unit:"qop", unitPrice:prices.cement, stage:"karkas", basis:`${wall.label}, ${foundation.label}, ${seismic.label}`},
    {key:"brick", name:"Devor materiali", type:wall.label, qty:Math.ceil(totalArea*wall.brickPerSqm), unit:wallUnitLabel, unitPrice:wallUnitPrice, stage:"karkas", basis:`${wall.label} bo‘yicha real bozor narxi (${wallUnitPrice.toLocaleString("uz-UZ")} so‘m/${wallUnitLabel})`},
    {key:"rebar", name:"Armatura", type:"A500C 12-16 mm", qty:rebarQty, unit:"tonna", unitPrice:prices.rebar, stage:"poydevor", basis:`Poydevor/karkas va seysmik ${seismic.label} zaxirasi`},
    {key:"concrete", name:"Beton", type:"M250/M300", qty:concreteQty, unit:"m³", unitPrice:prices.concrete, stage:"poydevor", basis:`${foundation.label}, tom/karkas yuklamasi`},
    {key:"sand", name:"Qum", type:"Yuvilgan qurilish qumi", qty:Math.ceil(totalArea*.28*wall.sand*foundation.sand*generalCoef), unit:"m³", unitPrice:prices.sand, stage:"karkas", basis:"Qorishma va poydevor ishlari"},
    {key:"gravel", name:"Shag‘al", type:"5-20 fraksiya", qty:Math.ceil(totalArea*.22*foundation.gravel*generalCoef), unit:"m³", unitPrice:prices.gravel, stage:"poydevor", basis:"Beton va asos tayyorlash"},
    {key:"roof", name:"Tom materiali", type:roof.label, qty:Math.ceil(Number(area)*roof.areaCoef), unit:"m²", unitPrice:Math.round(prices.roof*coef*roof.priceCoef), stage:"tom", basis:"SHNK 2.03.10-24 bo‘yicha tom turi alohida tekshiriladi"},
    {key:"insulation", name:"Issiqlik va gidroizolyatsiya", type:"Bazalt plita + membrana", qty:insulationArea, unit:"m²", unitPrice:prices.insulation, stage:"tom", basis:"Energiya tejash va namlikdan himoya qatlami"},
    {key:"windows", name:"Deraza/eshik", type:"PVC energotejamkor + kirish eshigi", qty:Math.max(8, Number(rooms)+Number(floors)*3), unit:"ta", unitPrice:Math.round(prices.windows*coef), stage:"pardoz", basis:"Xona va qavat soni bo‘yicha hisob"},
    {key:"engineering", name:"Elektr va santexnika to‘plami", type:"Kabel, avtomat, truba, isitish", qty:Math.round(totalArea), unit:"m²", unitPrice:Math.round(prices.engineering * region.factor), stage:"muhandislik", basis:`${region.label} hududi bo‘yicha muhandislik tarmoqlari`},
    {key:"finishing", name:"Ichki pardoz materiallari", type:"Suvoq, shpaklyovka, kafel, bo‘yoq", qty:Math.round(totalArea), unit:"m²", unitPrice:Math.round(prices.finishing * coef * region.factor), stage:"pardoz", basis:`${style} uslubi bo‘yicha bazaviy pardoz paketi`}
  ];
  return list.map(x=>({...x,total:Math.round(x.qty*x.unitPrice)}));
}
function toolsCalc({area,floors,resolvedRent = rentPerDay}){
  const totalArea = Number(area)*Number(floors);
  const digDays = Math.max(3, Math.min(7, Math.ceil(Number(area)/70)+2));
  const concreteDays = Math.max(3, Math.min(8, Math.ceil(totalArea/75)+1));
  const haulDays = Math.max(5, Math.min(12, Math.ceil(totalArea/45)));
  const craneDays = Math.max(3, Number(floors)*3);
  const tools = [
    {key:"excavator", name:"Ekskavator", category:"Texnika", qty:area>280?2:1, days:digDays, purpose:"Poydevor va yer qazish"},
    {key:"mixer", name:"Beton mixer", category:"Texnika", qty:floors>=3?2:1, days:concreteDays, purpose:"Poydevor va seysmik kamar betonlash"},
    {key:"truck", name:"Yuk mashina", category:"Texnika", qty:area>220?2:1, days:haulDays, purpose:"Material yetkazish va tuproq tashish"},
    {key:"tools", name:"Perforator", category:"Asbob", qty:2, days:Math.min(10, Math.max(4, Math.ceil(totalArea/35))), purpose:"Montaj va muhandislik ishlari"},
    {key:"tools", name:"Bolgarka", category:"Asbob", qty:2, days:Math.min(10, Math.max(4, Math.ceil(totalArea/35))), purpose:"Armatura va tom kesish"},
    {key:"tools", name:"Lazer nivelir", category:"Asbob", qty:1, days:Math.min(10, Math.max(4, Math.ceil(totalArea/40))), purpose:"Aniq geometrik o‘lchov"}
  ];
  if(Number(floors)>=2) tools.push({key:"crane", name:"Kran", category:"Texnika", qty:1, days:craneDays, purpose:"Yuqori qavatga yuk ko‘tarish"});
  return tools.map(t=>{
    const pricePerDay = resolvedRent[t.key] || rentPerDay[t.key] || 100000;
    const total = pricePerDay * t.qty * t.days;
    return {...t, pricePerDay, total};
  });
}
function mastersCalc({area,floors,wallType,roofType,city,geometry,resolvedMasterRates = {}}){
  const totalArea = geometry ? Number(geometry.totalFloorAreaM2 || Number(area)*Number(floors)) : Number(area)*Number(floors);
  const region = cityCoef(city);
  const wallArea = geometry
    ? Math.round(Number(geometry.extNetWallAreaM2 || 0) + Number(geometry.intNetWallAreaM2 || 0))
    : Math.round(totalArea*2.4);
  const roofArea = geometry
    ? Math.round(Number(geometry.roofProjAreaM2 || area) * (roofType === "flat" ? 1.04 : 1.13))
    : Math.round(Number(area)*(roofProfiles[roofType]?.areaCoef||1.2));
  const finishArea = geometry
    ? Math.round(Number(geometry.extNetWallAreaM2 || 0) * 1.05 + Number(geometry.intNetWallAreaM2 || 0) * 2)
    : Math.round(totalArea*1.65);
  const tileArea = geometry
    ? Math.round(Number(geometry.wetAreaM2 || 0) + Number(geometry.wetWallTileAreaM2 || 0) + Number(geometry.outdoorAreaM2 || 0))
    : Math.round(totalArea*0.35);
  const need = {
    foundation: {qty:1, basisQty:1, basis:"Butun loyiha"},
    mason:      {qty:wallArea, basisQty:wallArea, basis:`Devor yuzasi ${geometry?.hasPlan2D ? "(2D aniq)" : "~"}${wallArea} m²`},
    concrete:   {qty:1, basisQty:1, basis:"Poydevor va karkas"},
    roofer:     {qty:roofArea, basisQty:roofArea, basis:`Tom yuzasi ${geometry?.hasPlan2D ? "(2D aniq)" : "~"}${roofArea} m²`},
    electric:   {qty:Math.round(totalArea), basisQty:Math.round(totalArea), basis:`Umumiy maydon ~${Math.round(totalArea)} m²`},
    plumber:    {qty:Math.round(totalArea), basisQty:Math.round(totalArea), basis:`Umumiy maydon ~${Math.round(totalArea)} m²`},
    plaster:    {qty:finishArea, basisQty:finishArea, basis:`Suvoq/pardoz ${geometry?.hasPlan2D ? "(2D aniq)" : "~"}${finishArea} m²`},
    tiler:      {qty:tileArea, basisQty:tileArea, basis:`Kafel (sanuzel/oshxona/terassa) ${tileArea} m²`}
  };
  return masterCatalog.map(m=>{
    const n = need[m.key] || {qty:1, basis:""};
    const baseRate = resolvedMasterRates[m.key] || m.rate;
    const regionalRate = Math.round(baseRate * region.factor);
    const total = Math.round(regionalRate * n.qty);
    return {
      key:m.key, role:m.role, rating:m.rating, city:m.city, phone:m.phone,
      available:m.available, rate:regionalRate, unit:m.unit,
      qty:n.qty, basis:n.basis, total
    };
  });
}
function buildStageCosts({materials, workCost, rentCost, transportCost}){
  const byStage = { poydevor: 0, karkas: 0, tom: 0, muhandislik: 0, pardoz: 0 };
  for(const m of materials){
    const k = byStage[m.stage] !== undefined ? m.stage : "karkas";
    byStage[k] += m.total;
  }
  const extra = rentCost + transportCost;
  return [
    { key:"poydevor", name:"1. Poydevor va karkas betoni", cost: Math.round(byStage.poydevor + workCost * 0.22 + extra * 0.35) },
    { key:"karkas", name:"2. Devor ko‘tarish (quti)", cost: Math.round(byStage.karkas + workCost * 0.25 + extra * 0.35) },
    { key:"tom", name:"3. Tom va issiqlik izolyatsiyasi", cost: Math.round(byStage.tom + workCost * 0.14 + extra * 0.12) },
    { key:"muhandislik", name:"4. Elektr, santexnika va isitish", cost: Math.round(byStage.muhandislik + workCost * 0.14 + extra * 0.08) },
    { key:"pardoz", name:"5. Deraza, eshik va ichki pardoz", cost: Math.round(byStage.pardoz + workCost * 0.25 + extra * 0.10) }
  ];
}
function buildBudgetTiers({totalCost, totalArea, wallType = "brick", materials = [], priceSources = {}}){
  let econDelta = 0;
  let premDelta = 0;
  let marketSpreadCount = 0;
  for (const m of materials) {
    const k = m.key === "brick" ? (wallType || "brick") : m.key;
    const src = priceSources[k];
    if (src && src.sampleCount >= 2 && src.effectivePrice > 0) {
      marketSpreadCount += 1;
      econDelta += m.total * ((src.p25 / src.effectivePrice) - 1);
      premDelta += m.total * ((src.p75 / src.effectivePrice) - 1);
    } else {
      econDelta += m.total * -0.16;
      premDelta += m.total * 0.24;
    }
  }
  const nonMaterialCost = Math.max(0, totalCost - materials.reduce((s, m) => s + Number(m.total || 0), 0));
  const econCost = Math.round(totalCost + econDelta - nonMaterialCost * 0.14);
  const premCost = Math.round(totalCost + premDelta + nonMaterialCost * 0.20);
  const make = (key, title, cost, desc) => ({
    key,
    title,
    cost: Math.max(1000000, cost),
    perSqm: Math.round(Math.max(1000000, cost) / Math.max(1, totalArea)),
    marketBacked: marketSpreadCount > 0,
    desc
  });
  return [
    make("ekonom", "Ekonom", econCost, marketSpreadCount ? "Bozordagi arzon takliflar (P25) va tejamkor pardoz" : "Gazoblok / iqtisodiy tom va bazaviy pardoz bilan tejamkor variant"),
    make("standart", "Standart", Math.round(totalCost), marketSpreadCount ? "Shahardagi do‘konlar medianasi va me’yoriy smeta" : "Tanlangan parametrlar bo‘yicha muvozanatli me’yoriy smeta"),
    make("premium", "Premium", premCost, marketSpreadCount ? "Yuqori segment (P75) materiallar va to‘liq dizayn pardoz" : "Kuchaytirilgan izolyatsiya, premium fasad va to‘liq dizayn pardoz")
  ];
}
function matchSuppliers(materials, tools, city, publishedListings = []) {
  const byPartner = new Map();
  const needKeys = new Set([
    ...(materials || []).map(m => String(m.catalogKey || m.key || "")),
    ...(tools || []).map(t => String(t.key || ""))
  ]);

  for (const item of publishedListings || []) {
    const biz = String(item.business || "").trim();
    if (!biz) continue;
    const key = `${item.userId || item.partnerId || biz.toLowerCase()}::${item.city || ""}`;
    if (!byPartner.has(key)) {
      byPartner.set(key, {
        id: String(item.id),
        primaryListingId: String(item.id),
        name: biz,
        city: item.city || city || "Toshkent",
        status: "Tasdiqlangan hamkor",
        partnerRoleLabel: item.listingKind === "service"
          ? "Brigada / Usta"
          : (item.listingKind === "rental" ? "Texnika hamkori" : "Tadbirkor (Material)"),
        delivery: item.deliveryAvailable ? "Yetkazib berish bor" : "Kelishiladi",
        phone: item.phone || "",
        listingIds: [],
        coveredKeys: new Set(),
        sampleTitles: []
      });
    }
    const entry = byPartner.get(key);
    entry.listingIds.push(String(item.id));
    if (entry.sampleTitles.length < 3 && item.title) entry.sampleTitles.push(item.title);
    const k = String(item.catalogKey || item.key || "");
    if (k && needKeys.has(k)) entry.coveredKeys.add(k);
  }

  return Array.from(byPartner.values())
    .map(p => {
      const coveredCount = p.coveredKeys.size || Math.min(needKeys.size, p.listingIds.length);
      const inventoryFit = Math.min(100, Math.round((coveredCount / Math.max(1, needKeys.size)) * 100));
      const sameCity = String(p.city || "").toLowerCase() === String(city || "").toLowerCase();
      const score = Math.min(100, Math.round(inventoryFit * 0.65 + (sameCity ? 35 : 15)));
      return {
        ...p,
        listingCount: p.listingIds.length,
        inventoryFit,
        score
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}
function prediction({area,floors}){
  const totalArea=Number(area)*Number(floors);
  return {workers:Math.max(5,Math.ceil(totalArea/45)), months:Math.max(2,Math.ceil(totalArea/65)),
    stages:["Arxitektura loyiha","Poydevor qazish","Beton va armatura","Devor ko‘tarish","Tom yopish","Elektr/santexnika","Ichki pardoz"]};
}
function projectTypeFrom(project){
  if(Number(project.floors) >= 2) return "private_house_2f";
  return "private_house_1f";
}
function applicableKnowledgeRules(project){
  const projectType = projectTypeFrom(project);
  return constructionKnowledge.knowledgeRules
    .filter(rule => rule.appliesTo.includes(projectType))
    .slice(0, 8);
}
function imoraAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched}){
  const totalArea = Number(project.area) * Number(project.floors);
  const perSqm = Math.round(totalCost / totalArea);
  const budgetSom = Number(project.budget) > 0 ? Number(project.budget) * 1000000 : 0;
  const budgetGap = budgetSom > 0 ? budgetSom - totalCost : null;
  const topSupplier = suppliersMatched[0];
  const wall = wallProfiles[project.wallType]?.label || wallProfiles.brick.label;
  const foundation = foundationProfiles[project.foundationType]?.label || foundationProfiles.strip.label;
  const roof = roofProfiles[project.roofType]?.label || roofProfiles.metal.label;
  const rules = applicableKnowledgeRules(project);
  const requiredDocuments = constructionKnowledge.requiredDocuments
    .filter(doc => doc.requiredFor.includes("private_house"));
  const engineeringSystems = constructionKnowledge.engineeringSystems.map(system => ({
    id: system.id,
    name: system.name,
    standardCode: system.standardCode,
    requiredInputs: system.requiredInputs.slice(0, 4)
  }));
  const riskFlags = [];
  if(Number(project.floors) >= 2) riskFlags.push("2 qavat va undan yuqori uy uchun konstruktor hisob-kitobi shart.");
  if(Number(project.seismicZone) >= 9) riskFlags.push("9 ball seysmik zona konstruktiv yechim va armatura zaxirasini mutaxassis bilan tekshirishni talab qiladi.");
  if(project.foundationType === "slab" || project.foundationType === "pile") riskFlags.push(`${foundation} uchun geologiya xulosasi va grunt ko‘rsatkichlari ayniqsa muhim.`);
  if(project.roofType === "flat") riskFlags.push("Yassi tomda gidroizolyatsiya, suv chiqarish va ekspluatatsiya qatlamlari alohida tekshiriladi.");
  if(budgetSom > 0 && budgetGap < 0) riskFlags.push("Kiritilgan budjet dastlabki hisobdan past; scope yoki material variantlarini qayta tanlash kerak.");
  if(suppliersMatched.length && topSupplier?.inventoryFit < 75) riskFlags.push("Eng mos hamkorda ham barcha material/texnika to‘liq jamlanmagan bo‘lishi mumkin.");
  else if(!suppliersMatched.length) riskFlags.push("Tanlangan shaharda tasdiqlangan bozor hamkorlari hali qo‘shilmoqda.");
  const missingInputs = [
    "yer uchastkasi o‘lchami va chegaralari",
    "geologiya xulosasi",
    "topos’yomka",
    "texnik shartlar: elektr, gaz, suv, kanalizatsiya",
    "xona joylashuvi va konstruktiv sxema",
    "tom qiyaligi va tom materiali spetsifikatsiyasi"
  ];
  const readinessScore = Math.max(35, Math.min(86,
    45 +
    (project.area ? 8 : 0) +
    (project.floors ? 8 : 0) +
    (project.rooms ? 6 : 0) +
    (project.wallType ? 5 : 0) +
    (project.foundationType ? 5 : 0) +
    (project.roofType ? 5 : 0) -
    riskFlags.length * 4
  ));
  const assumptions = [
    "Hisob dastlabki smeta uchun, yakuniy loyiha yoki ekspertiza xulosasi emas.",
    "Narxlar hozircha demo va provider e’lonlari bilan kalibrlanishi kerak.",
    "Material sarfi loyiha chizmasi, grunt, seysmik zona va muhandislik tarmoqlari aniqlangandan keyin o‘zgaradi."
  ];
  const nextSteps = [
    "Kadastr, mulk huquqi, topos’yomka va geologiya fayllarini yig‘ish.",
    "Arxitektor bilan xonalar rejasini va konstruktiv sxemani aniqlash.",
    "Elektr, gaz, suv va kanalizatsiya texnik shartlarini olish.",
    "Provider e’lonlari orqali real narxlarni solishtirish.",
    "Konstruktor va smetachi bilan yakuniy material vedomostini tekshirish."
  ];
  return {
    projectType: projectTypeFrom(project),
    totalArea,
    perSqm,
    budgetSom,
    budgetGap,
    selectedProfiles: { wall, foundation, roof, seismicZone: `${project.seismicZone} ball` },
    readinessScore,
    assumptions,
    missingInputs,
    riskFlags,
    nextSteps,
    requiredDocuments,
    engineeringSystems,
    knowledgeRules: rules,
    topSupplier: topSupplier ? { name: topSupplier.name, score: topSupplier.score, inventoryFit: topSupplier.inventoryFit, city: topSupplier.city } : null
  };
}
function localAiAdvice({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched,assessment,promptAnalysis}){
  const ai = assessment || imoraAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched});
  const requiredDocs = ai.requiredDocuments.map(doc => doc.name).join(", ");
  const standards = ai.knowledgeRules.map(rule => `${rule.rule}${rule.sourceCode ? ` (${rule.sourceCode})` : ""}`);
  const engineering = ai.engineeringSystems
    .map(system => `${system.name}: ${system.requiredInputs.slice(0,3).join(", ")}`)
    .join("; ");
  const budgetLine = (ai.budgetSom > 0 && ai.budgetGap !== null)
    ? (ai.budgetGap >= 0
      ? `Kiritilgan budjet bilan dastlabki hisob orasida ${ai.budgetGap.toLocaleString("uz-UZ")} so‘m zaxira bor.`
      : `Budjet taxminan ${Math.abs(ai.budgetGap).toLocaleString("uz-UZ")} so‘mga yetmayapti; scope, tom materiali, pardoz va yetkazib berish variantlarini qayta ko‘rish kerak.`)
    : "";
  const promptNoteLine = promptAnalysis?.notes?.length
    ? `Sizning so‘rovingiz bo‘yicha (${promptAnalysis.tierLabel}):\n- ${promptAnalysis.notes.join("\n- ")}`
    : "";
  return [
    `AI xulosa: loyiha tayyorgarlik darajasi ${ai.readinessScore}%. Bu hali yakuniy loyiha emas, lekin dastlabki smeta va qaror qabul qilish uchun yetarli boshlang‘ich hisob.`,
    ...(promptNoteLine ? [promptNoteLine] : []),
    `Loyiha: ${project.area} m² maydon, ${project.floors} qavat, ${project.rooms} xona. Umumiy qurilish maydoni ${ai.totalArea} m² deb olindi.`,
    `Tanlangan konstruktiv parametrlar: devor - ${ai.selectedProfiles.wall}, poydevor - ${ai.selectedProfiles.foundation}, tom - ${ai.selectedProfiles.roof}, seysmik zona - ${ai.selectedProfiles.seismicZone}.`,
    `Materiallar taxminiy qiymati ${materialTotal.toLocaleString("uz-UZ")} so‘m, ishchi kuchi, ijara va transport bilan jami ${totalCost.toLocaleString("uz-UZ")} so‘m. 1 m² uchun o‘rtacha ${ai.perSqm.toLocaleString("uz-UZ")} so‘m chiqmoqda.`,
    ...(budgetLine ? [budgetLine] : []),
    `Eng mos ta’minotchi: ${ai.topSupplier?.name || "hali tanlanmagan"} (${ai.topSupplier?.score || 0}% moslik, ombor mosligi ${ai.topSupplier?.inventoryFit || 0}%).`,
    `Kerakli texnika: ${tools.map(t=>`${t.name} ${t.qty} ta`).join(", ")}.`,
    `Boshlashdan oldin kerak bo‘ladigan hujjatlar: ${requiredDocs}.`,
    `Muhandislik tizimlari uchun so‘raladigan boshlang‘ich ma’lumotlar: ${engineering}.`,
    "Knowledge base bo‘yicha tekshiruvlar:\n- " + standards.join("\n- "),
    "Risklar:\n- " + (ai.riskFlags.length ? ai.riskFlags.join("\n- ") : "Hozircha katta risk belgilanmadi, lekin loyiha hujjatlari bilan tekshirish kerak."),
    "Keyingi amaliy qadamlar:\n- " + ai.nextSteps.join("\n- "),
    `Muhim ogohlantirish: bu real qurilishni boshlash uchun yakuniy loyiha emas; geologiya, konstruktor hisobi, yong‘in/sanitariya talablari va arxitektura ruxsati mutaxassislar tomonidan tasdiqlanishi kerak.`
  ].join("\n\n");
}

app.get("/api/auth/config", async (_req, res) => {
  const username = await ensureBotUsername();
  res.json({
    supabaseConfigured: hasSupabase(),
    telegramConfigured: isTelegramConfigured(),
    botUsername: username || getBotUsername()
  });
});

app.get("/api/telegram/health", async (_req, res) => {
  const status = await getTelegramStatus();
  res.json(status);
});

app.post("/api/telegram/setup-webhook", requireAdmin, async (req, res) => {
  try {
    const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
    const fallbackUrl = host ? `${proto}://${host}/api/telegram/webhook` : "";
    const webhookUrl = cleanText(req.body?.url, fallbackUrl);
    const secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
    const result = await setupTelegramWebhook(webhookUrl, secretToken);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message || "Webhook sozlashda xatolik" });
  }
});

app.post("/api/telegram/webhook", async (req, res) => {
  try {
    const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
    if (expectedSecret) {
      const provided = String(req.headers["x-telegram-bot-api-secret-token"] || "");
      if (!safeEqual(provided, expectedSecret)) {
        return res.status(401).json({ ok: false, error: "Invalid secret token" });
      }
    }
    if (req.body && typeof req.body === "object") {
      await processUpdate(req.body);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error("Telegram webhook error:", e);
    res.status(200).json({ ok: false });
  }
});

app.post("/api/auth/telegram/init", authInitLimiter, async (req, res) => {
  try {
    const db = requireSupabase();
    if (!isTelegramConfigured()) {
      const err = new Error("Telegram bot ulanmagan: TELEGRAM_BOT_TOKEN ni kiriting.");
      err.status = 503;
      throw err;
    }

    const botUsername = await ensureBotUsername();
    if (!botUsername) {
      const err = new Error("Telegram bot username aniqlanmadi. Bot tokenini tekshiring.");
      err.status = 503;
      throw err;
    }

    const partnerType = ["master", "business"].includes(req.body?.partnerType) ? req.body.partnerType : "";
    const intendedRole = (req.body?.intendedRole === "provider" || partnerType) ? "provider" : "customer";
    const code = randomCode(16);
    const shortCode = generateSixDigitCode();
    const expiresAt = new Date(Date.now() + AUTH_CODE_MINUTES * 60 * 1000).toISOString();

    const { error } = await db.from("telegram_auth_sessions").insert({
      code,
      short_code: shortCode,
      source: "web",
      status: "pending",
      role: intendedRole,
      partner_type: partnerType,
      expires_at: expiresAt
    });
    if (error) throw error;

    res.status(201).json({
      code,
      shortCode,
      botUsername,
      deepLink: `https://t.me/${botUsername}?start=${shortCode}`,
      partnerDeepLinks: {
        master: `https://t.me/${botUsername}?start=partner_master`,
        business: `https://t.me/${botUsername}?start=partner_business`
      },
      expiresAt
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Telegram kirishni boshlashda xatolik" });
  }
});

async function issueUserSession(req, res, db, userRow) {
  const rawToken = randomCode(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error: sessionErr } = await db.from("user_sessions").insert({
    user_id: userRow.id,
    token_hash: tokenHash,
    expires_at: expiresAt
  });
  if (sessionErr) throw sessionErr;
  setSessionCookie(req, res, rawToken);
  const [partnerProfile, premiumMap] = await Promise.all([
    loadPartnerBundleForUser(db, userRow.id),
    getPremiumUsersMap(db)
  ]);
  const serialized = serializeUser(userRow, premiumMap);
  const projectLimit = await getUserMonthlyProjectLimit(db, serialized, premiumMap);
  return {
    token: rawToken,
    user: { ...serialized, projectLimit },
    partnerProfile,
    projectLimit,
    managerContact: getManagerContact()
  };
}

app.post("/api/auth/phone/request-code", authInitLimiter, async (req, res) => {
  try {
    const db = requireSupabase();
    if (!isTelegramConfigured()) {
      const err = new Error("Telegram bot ulanmagan: TELEGRAM_BOT_TOKEN ni kiriting.");
      err.status = 503;
      throw err;
    }

    const phone = normalizePhone(req.body?.phone);
    if (!phone) {
      return res.status(400).json({ error: "Telefon raqamni to‘g‘ri kiriting (masalan: +998 90 123 45 67)." });
    }

    const botUsername = await ensureBotUsername();
    if (!botUsername) {
      const err = new Error("Telegram bot username aniqlanmadi. Bot tokenini tekshiring.");
      err.status = 503;
      throw err;
    }

    await db
      .from("telegram_auth_sessions")
      .update({ status: "expired" })
      .eq("phone", phone)
      .in("source", ["phone_otp", "phone_link"])
      .in("status", ["pending", "verified"]);

    const code = randomCode(16);
    const shortCode = generateSixDigitCode();
    const expiresAt = new Date(Date.now() + AUTH_CODE_MINUTES * 60 * 1000).toISOString();
    const partnerType = ["master", "business"].includes(req.body?.partnerType) ? req.body.partnerType : "";
    const intendedRole = (req.body?.intendedRole === "provider" || partnerType) ? "provider" : "";
    const existingUser = await findUserByPhone(phone);

    if (existingUser) {
      if (existingUser.is_blocked) {
        return res.status(403).json({ error: "Hisobingiz administrator tomonidan cheklangan." });
      }

      const { error: insertErr } = await db.from("telegram_auth_sessions").insert({
        code,
        short_code: shortCode,
        source: "phone_otp",
        status: "verified",
        phone,
        requested_name: existingUser.name || "",
        city: existingUser.city || "Toshkent",
        role: intendedRole || existingUser.role || "customer",
        partner_type: partnerType,
        user_id: existingUser.id,
        telegram_id: existingUser.telegram_id,
        expires_at: expiresAt
      });
      if (insertErr) throw insertErr;

      try {
        await sendBotMessage(
          existingUser.telegram_id,
          `🔐 IMORA kirish kodingiz:\n\n\`${shortCode}\`\n\nSaytdagi «6 xonali kod» maydoniga shu raqamni kiriting (10 daqiqa amal qiladi).`,
          { parse_mode: "Markdown" }
        );
        return res.status(201).json({
          ok: true,
          mode: "sent",
          phone,
          requestId: code,
          botUsername,
          expiresAt
        });
      } catch (sendErr) {
        console.warn("Direct Telegram OTP delivery failed, falling back to deep link:", sendErr.message);
        await db
          .from("telegram_auth_sessions")
          .update({ source: "phone_link", status: "pending" })
          .eq("code", code);
      }
    } else {
      const { error: insertErr } = await db.from("telegram_auth_sessions").insert({
        code,
        short_code: shortCode,
        source: "phone_link",
        status: "pending",
        phone,
        role: intendedRole || "customer",
        partner_type: partnerType,
        expires_at: expiresAt
      });
      if (insertErr) throw insertErr;
    }

    res.status(201).json({
      ok: true,
      mode: "link_bot",
      phone,
      requestId: code,
      botUsername,
      deepLink: `https://t.me/${botUsername}?start=otp_${code}`,
      expiresAt
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Kod yuborishda xatolik" });
  }
});

app.post("/api/auth/phone/verify-code", authVerifyLimiter, async (req, res) => {
  try {
    const db = requireSupabase();
    const shortCode = cleanText(req.body?.code || req.body?.shortCode, "").replace(/\D/g, "");
    const phone = normalizePhone(req.body?.phone);
    const requestId = cleanText(req.body?.requestId, "");

    if (!/^\d{6}$/.test(shortCode)) {
      return res.status(400).json({ error: "6 xonali kodni to‘g‘ri kiriting." });
    }
    if (!requestId && !phone) {
      return res.status(400).json({ error: "Avval telefon raqamingizni kiriting va kod oling." });
    }

    let query = db
      .from("telegram_auth_sessions")
      .select("*")
      .eq("short_code", shortCode)
      .in("source", ["phone_otp", "phone_link"]);

    if (requestId) {
      query = query.eq("code", requestId);
    } else {
      query = query.eq("phone", phone);
    }

    const { data: rows, error } = await query.order("created_at", { ascending: false }).limit(1);
    if (error) throw error;

    const authRow = rows?.[0];
    if (!authRow) {
      return res.status(404).json({ error: "Kod noto‘g‘ri. Telegram botdan kelgan 6 xonali kodni tekshiring." });
    }

    if (authRow.status === "consumed") {
      return res.status(409).json({ error: "Bu kod allaqachon ishlatilgan. Yangi kod oling." });
    }
    if (authRow.status === "expired" || new Date(authRow.expires_at).getTime() <= Date.now()) {
      await db.from("telegram_auth_sessions").update({ status: "expired" }).eq("id", authRow.id);
      return res.status(400).json({ error: "Kodning amal qilish muddati tugagan. «Kod olish» tugmasini qayta bosing." });
    }
    if (authRow.status === "pending") {
      return res.status(400).json({
        error: "Hali Telegram botda raqam tasdiqlanmadi. Botni ochib «Raqamni tasdiqlash va kod olish» tugmasini bosing."
      });
    }
    if (authRow.status !== "verified" || !authRow.user_id) {
      return res.status(400).json({ error: "Kod tasdiqlanmagan." });
    }

    const { data: claimed, error: claimErr } = await db
      .from("telegram_auth_sessions")
      .update({ status: "consumed" })
      .eq("id", authRow.id)
      .eq("status", "verified")
      .select("*")
      .maybeSingle();
    if (claimErr) throw claimErr;
    if (!claimed) {
      return res.status(409).json({ error: "Bu kod allaqachon ishlatilgan." });
    }

    let { data: userRow, error: userErr } = await db
      .from("users")
      .select("*")
      .eq("id", authRow.user_id)
      .single();
    if (userErr) throw userErr;
    if (userRow.is_blocked) {
      return res.status(403).json({ error: "Hisobingiz administrator tomonidan cheklangan." });
    }

    const reqPartnerType = ["master", "business"].includes(req.body?.partnerType)
      ? req.body.partnerType
      : (["master", "business"].includes(authRow.partner_type) ? authRow.partner_type : "");
    const reqRole = req.body?.intendedRole || authRow.role;
    if ((reqRole === "provider" || reqPartnerType) && userRow.role === "customer") {
      const { data: updatedUser } = await db
        .from("users")
        .update({ role: "provider", updated_at: new Date().toISOString() })
        .eq("id", userRow.id)
        .select("*")
        .single();
      if (updatedUser) userRow = updatedUser;
    } else if (reqRole === "customer" && userRow.role === "provider" && req.body?.forceRole) {
      const { data: updatedUser } = await db
        .from("users")
        .update({ role: "customer", updated_at: new Date().toISOString() })
        .eq("id", userRow.id)
        .select("*")
        .single();
      if (updatedUser) userRow = updatedUser;
    }
    if (reqPartnerType && userRow.role !== "admin") {
      await ensurePartnerProfileForUser(db, userRow, reqPartnerType);
    }

    const sessionPayload = await issueUserSession(req, res, db, userRow);
    res.json(sessionPayload);
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Kod bilan kirishda xatolik" });
  }
});

app.post("/api/auth/telegram/verify-code", authVerifyLimiter, async (req, res) => {
  try {
    const db = requireSupabase();
    const shortCode = cleanText(req.body?.shortCode, "").replace(/\D/g, "");
    if (!/^\d{6}$/.test(shortCode)) {
      return res.status(400).json({ error: "6 xonali kodni to‘g‘ri kiriting." });
    }

    const { data: rows, error } = await db
      .from("telegram_auth_sessions")
      .select("*")
      .eq("short_code", shortCode)
      .eq("status", "verified")
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) throw error;
    const authRow = rows?.[0];
    if (!authRow || !authRow.user_id) {
      return res.status(404).json({ error: "Kod topilmadi yoki hali tasdiqlanmagan." });
    }
    if (new Date(authRow.expires_at).getTime() <= Date.now()) {
      await db.from("telegram_auth_sessions").update({ status: "expired" }).eq("id", authRow.id);
      return res.status(400).json({ error: "Kodning amal qilish muddati tugagan. Botda /login ni qayta bosing." });
    }

    const { data: claimed, error: claimErr } = await db
      .from("telegram_auth_sessions")
      .update({ status: "consumed" })
      .eq("id", authRow.id)
      .eq("status", "verified")
      .select("*")
      .maybeSingle();
    if (claimErr) throw claimErr;
    if (!claimed) {
      return res.status(409).json({ error: "Bu kod allaqachon ishlatilgan." });
    }

    let { data: userRow, error: userErr } = await db
      .from("users")
      .select("*")
      .eq("id", authRow.user_id)
      .single();
    if (userErr) throw userErr;
    if (userRow.is_blocked) {
      return res.status(403).json({ error: "Hisobingiz administrator tomonidan cheklangan." });
    }

    const reqPartnerType = ["master", "business"].includes(req.body?.partnerType)
      ? req.body.partnerType
      : (["master", "business"].includes(authRow.partner_type) ? authRow.partner_type : "");
    const reqRole = req.body?.intendedRole || authRow.role;
    if ((reqRole === "provider" || reqPartnerType) && userRow.role === "customer") {
      const { data: updatedUser } = await db
        .from("users")
        .update({ role: "provider", updated_at: new Date().toISOString() })
        .eq("id", userRow.id)
        .select("*")
        .single();
      if (updatedUser) userRow = updatedUser;
    } else if (reqRole === "customer" && userRow.role === "provider" && req.body?.forceRole) {
      const { data: updatedUser } = await db
        .from("users")
        .update({ role: "customer", updated_at: new Date().toISOString() })
        .eq("id", userRow.id)
        .select("*")
        .single();
      if (updatedUser) userRow = updatedUser;
    }
    if (reqPartnerType && userRow.role !== "admin") {
      await ensurePartnerProfileForUser(db, userRow, reqPartnerType);
    }

    const sessionPayload = await issueUserSession(req, res, db, userRow);
    res.json(sessionPayload);
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Kod bilan kirishda xatolik" });
  }
});

app.get("/api/auth/telegram/status", async (req, res) => {
  try {
    const db = requireSupabase();
    const code = cleanText(req.query.code, "");
    if (!code) {
      return res.status(400).json({ error: "Auth kodi kerak" });
    }

    const { data: authRow, error } = await db
      .from("telegram_auth_sessions")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (error) throw error;
    if (!authRow) {
      return res.status(404).json({ status: "not_found", error: "Sessiya topilmadi" });
    }

    if (authRow.status === "pending" && new Date(authRow.expires_at).getTime() <= Date.now()) {
      await db.from("telegram_auth_sessions").update({ status: "expired" }).eq("id", authRow.id);
      return res.json({ status: "expired" });
    }

    if (authRow.status === "pending") {
      return res.json({ status: "pending" });
    }

    if (authRow.status === "expired" || authRow.status === "consumed") {
      return res.json({ status: authRow.status });
    }

    if (authRow.status === "verified" && authRow.user_id) {
      const { data: claimed, error: claimErr } = await db
        .from("telegram_auth_sessions")
        .update({ status: "consumed" })
        .eq("id", authRow.id)
        .eq("status", "verified")
        .select("*")
        .maybeSingle();

      if (claimErr) throw claimErr;
      if (!claimed) {
        return res.json({ status: "consumed" });
      }

      const { data: userRow, error: userErr } = await db
        .from("users")
        .select("*")
        .eq("id", authRow.user_id)
        .single();
      if (userErr) throw userErr;
      if (userRow.is_blocked) {
        return res.status(403).json({ status: "blocked", error: "Hisobingiz administrator tomonidan cheklangan." });
      }

      const sessionPayload = await issueUserSession(req, res, db, userRow);
      return res.json({
        status: "verified",
        ...sessionPayload
      });
    }

    res.json({ status: authRow.status });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Statusni tekshirishda xatolik" });
  }
});

app.get("/api/auth/me", async (req, res) => {
  const guestTrialCount = readGuestTrialCount(req);
  if (!req.user) {
    return res.status(401).json({
      error: "Tizimga kirilmagan",
      guestTrialCount,
      guestTrialLimit: GUEST_TRIAL_LIMIT
    });
  }
  if (req.rawSessionToken) {
    setSessionCookie(req, res, req.rawSessionToken);
  }
  const [partnerProfile, premiumMap] = hasSupabase()
    ? await Promise.all([
        loadPartnerBundleForUser(supabase, req.user.id).catch(() => null),
        Promise.resolve(req.premiumMap || {})
      ])
    : [null, {}];
  const projectLimit = await getUserMonthlyProjectLimit(hasSupabase() ? supabase : null, req.user, premiumMap);
  res.json({
    user: { ...req.user, projectLimit },
    partnerProfile,
    projectLimit,
    managerContact: getManagerContact(),
    sessionExpiresAt: req.sessionExpiresAt
  });
});

app.post("/api/auth/keepalive", requireAuth, async (req, res) => {
  try {
    const nextExp = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    if (req.sessionId && hasSupabase()) {
      await supabase
        .from("user_sessions")
        .update({ expires_at: nextExp })
        .eq("id", req.sessionId);
    }
    if (req.rawSessionToken) {
      setSessionCookie(req, res, req.rawSessionToken);
    }
    res.json({
      ok: true,
      user: req.user,
      sessionExpiresAt: nextExp
    });
  } catch (e) {
    res.status(200).json({ ok: true, user: req.user, sessionExpiresAt: req.sessionExpiresAt });
  }
});

app.post("/api/auth/switch-role", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    if (req.user.isAdmin && req.user.role === "admin") {
      const partnerProfile = await loadPartnerBundleForUser(db, req.user.id);
      return res.json({ user: req.user, partnerProfile });
    }
    const targetRole = req.body?.role === "provider" ? "provider" : "customer";
    const partnerType = ["master", "business"].includes(req.body?.partnerType) ? req.body.partnerType : "";

    const { data: updatedUser, error } = await db
      .from("users")
      .update({ role: targetRole, updated_at: new Date().toISOString() })
      .eq("id", req.user.id)
      .select("*")
      .single();
    if (error) throw error;

    if (targetRole === "provider" && partnerType) {
      await ensurePartnerProfileForUser(db, updatedUser, partnerType);
    }
    const [partnerProfile, premiumMap] = await Promise.all([
      loadPartnerBundleForUser(db, updatedUser.id),
      getPremiumUsersMap(db)
    ]);
    res.json({ user: serializeUser(updatedUser, premiumMap), partnerProfile });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Rolni almashtirishda xatolik" });
  }
});

app.get("/api/media/tg/:fileId", async (req, res) => {
  try {
    const fileId = String(req.params.fileId || "");
    if (!/^[A-Za-z0-9_-]{8,160}$/.test(fileId)) {
      return res.status(404).end();
    }
    const media = await fetchTelegramMedia(fileId);
    if (!media) {
      return res.status(404).end();
    }
    const safeType = String(media.contentType || "").startsWith("image/") ? media.contentType : "image/jpeg";
    res.setHeader("Content-Type", safeType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(media.buffer);
  } catch (_e) {
    res.status(404).end();
  }
});

app.put("/api/auth/profile", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const name = cleanText(req.body.name, req.user.name);
    const phone = normalizePhone(req.body.phone) || cleanText(req.body.phone, req.user.phone);
    const city = cleanText(req.body.city, req.user.city);
    const requestedRole = cleanText(req.body.role, req.user.role);
    const partnerType = ["master", "business"].includes(req.body?.partnerType) ? req.body.partnerType : "";
    const nextRole = req.user.isAdmin && req.user.role === "admin"
      ? "admin"
      : ((requestedRole === "provider" || partnerType) ? "provider" : "customer");

    if (!name) {
      return res.status(400).json({ error: "Ism bo‘sh bo‘lishi mumkin emas." });
    }

    const { data, error } = await db
      .from("users")
      .update({
        name,
        phone,
        city,
        role: nextRole,
        profile_completed: true,
        updated_at: new Date().toISOString()
      })
      .eq("id", req.user.id)
      .select("*")
      .single();

    if (error) throw error;
    if (nextRole === "provider" && partnerType) {
      await ensurePartnerProfileForUser(db, data, partnerType, { displayName: name, phone, city });
    }
    const [partnerProfile, premiumMap] = await Promise.all([
      loadPartnerBundleForUser(db, data.id),
      getPremiumUsersMap(db)
    ]);
    res.json({ user: serializeUser(data, premiumMap), partnerProfile });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Profilni saqlashda xatolik" });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  try {
    if (req.sessionId && hasSupabase()) {
      await supabase.from("user_sessions").delete().eq("id", req.sessionId);
    }
  } catch (e) {
    console.error(e);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get("/api/projects", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const { data, error } = await db
      .from("projects")
      .select("*")
      .eq("user_id", req.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;

    const projects = (data || []).map(row => ({
      id: `PR-${row.id}`,
      dbId: row.id,
      title: row.title,
      city: row.plan_data?.project?.city || req.user.city,
      createdAt: row.created_at,
      plan: row.plan_data
    }));
    const projectLimit = await getUserMonthlyProjectLimit(db, req.user);
    res.json({ projects, projectLimit, managerContact: getManagerContact() });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Prayektlarni yuklashda xatolik" });
  }
});

app.post("/api/projects", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const limitInfo = await getUserMonthlyProjectLimit(db, req.user);
    if (!limitInfo.isUnlimited && limitInfo.used >= MONTHLY_FREE_PROJECT_LIMIT) {
      return res.status(403).json({
        error: `Oylik ${MONTHLY_FREE_PROJECT_LIMIT} ta bepul loyiha limiti tugadi. Yana loyiha yaratish uchun Premium oling.`,
        monthlyLimitReached: true,
        projectLimit: limitInfo,
        managerContact: getManagerContact()
      });
    }
    const title = cleanText(req.body.title, "Uy loyihasi");
    const plan = req.body.plan;
    if (!plan || typeof plan !== "object") {
      return res.status(400).json({ error: "Loyiha ma’lumoti kerak" });
    }

    const { data, error } = await db
      .from("projects")
      .insert({
        user_id: req.user.id,
        title,
        plan_data: plan
      })
      .select("*")
      .single();
    if (error) throw error;

    const nextUsed = limitInfo.used + 1;
    const nextProjectLimit = {
      ...limitInfo,
      used: nextUsed,
      remaining: limitInfo.isUnlimited ? null : Math.max(0, MONTHLY_FREE_PROJECT_LIMIT - nextUsed)
    };
    res.status(201).json({
      project: {
        id: `PR-${data.id}`,
        dbId: data.id,
        title: data.title,
        city: data.plan_data?.project?.city || req.user.city,
        createdAt: data.created_at,
        plan: data.plan_data
      },
      projectLimit: nextProjectLimit
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Prayektni saqlashda xatolik" });
  }
});

app.post("/api/premium/request", requireAuth, async (req, res) => {
  try {
    const db = hasSupabase() ? supabase : null;
    const limitInfo = await getUserMonthlyProjectLimit(db, req.user);
    await notifyAdminsPremiumRequest(req.user, limitInfo);
    res.json({
      ok: true,
      message: "Premium so‘rovingiz menejerga yuborildi. Tez orada siz bilan bog‘lanamiz!",
      managerContact: getManagerContact(),
      projectLimit: limitInfo
    });
  } catch (e) {
    res.status(500).json({ error: "So‘rov yuborishda xatolik" });
  }
});

app.get("/api/favorites", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const { data, error } = await db
      .from("favorites")
      .select("listing_id")
      .eq("user_id", req.user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    res.json({ favoriteIds: (data || []).map(row => String(row.listing_id)) });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Yoqtirganlarni yuklashda xatolik" });
  }
});

app.post("/api/favorites/:listingId", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.listingId);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "Noto‘g‘ri e’lon ID" });
    }

    const { data: existing } = await db
      .from("favorites")
      .select("listing_id")
      .eq("user_id", req.user.id)
      .eq("listing_id", listingId)
      .maybeSingle();

    let liked = false;
    if (existing) {
      await db.from("favorites").delete().eq("user_id", req.user.id).eq("listing_id", listingId);
      liked = false;
    } else {
      await db.from("favorites").insert({ user_id: req.user.id, listing_id: listingId });
      liked = true;
    }
    res.json({ liked });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Yoqtirganlarni yangilashda xatolik" });
  }
});

app.get("/api/knowledge", (req,res)=>{
  res.json(constructionKnowledge);
});

app.post("/api/plan", aiLimiter, async (req,res)=>{
  try{
    const currentGuestCount = req.user ? 0 : readGuestTrialCount(req);
    if (!req.user && currentGuestCount >= GUEST_TRIAL_LIMIT) {
      return res.status(403).json({
        error: `Bepul sinov limiti tugadi (${GUEST_TRIAL_LIMIT} ta loyiha). Yangi loyiha hisoblash va yuklab olish uchun ro‘yxatdan o‘ting.`,
        guestTrialUsed: true,
        guestTrialCount: currentGuestCount,
        guestTrialLimit: GUEST_TRIAL_LIMIT
      });
    }
    let currentUserProjectLimit = null;
    if (req.user) {
      currentUserProjectLimit = await getUserMonthlyProjectLimit(hasSupabase() ? supabase : null, req.user);
      if (!currentUserProjectLimit.isUnlimited && currentUserProjectLimit.used >= MONTHLY_FREE_PROJECT_LIMIT) {
        return res.status(403).json({
          error: `Oylik ${MONTHLY_FREE_PROJECT_LIMIT} ta bepul loyiha limiti tugadi. Yana loyiha yaratish uchun Premium oling.`,
          monthlyLimitReached: true,
          projectLimit: currentUserProjectLimit,
          managerContact: getManagerContact()
        });
      }
    }
    const project = normalizeProject(req.body);
    const {prompt,area,floors,rooms,budget,city,style,user,wallType,foundationType,roofType,seismicZone}=project;
    const region = cityCoef(city);
    const [activePrices, publishedListings] = await Promise.all([
      getLivePrices(),
      getPublishedListingsForPricing()
    ]);
    const pricing = resolveMarketplacePricing({
      listings: publishedListings,
      city,
      regionFactor: region.factor,
      basePrices: activePrices,
      rentPerDay,
      masterCatalog
    });
    const plan2d = req.body?.plan2d && Array.isArray(req.body.plan2d.floors) ? req.body.plan2d : null;
    const engineering = {
      wallThickness: req.body?.wallThickness,
      foundationDepth: req.body?.foundationDepth,
      slabType: req.body?.slabType,
      roofPitch: req.body?.roofPitch
    };
    const { materials: rawMaterials, boq, geometry } = calculateBoqEstimate({
      project,
      plan2d,
      engineering,
      activePrices: pricing.resolvedMaterials,
      wallProfiles,
      foundationProfiles,
      roofProfiles,
      seismicCoef,
      cityCoef
    });
    const includeContact = Boolean(req.user);
    const maskOffers = offers => (offers || []).map(o => ({
      ...o,
      phone: includeContact ? o.phone : maskPhoneForGuest(o.phone),
      phoneLocked: !includeContact
    }));
    const materials = rawMaterials.map(m => {
      const lookupKey = m.key === "brick" ? (wallType || "brick") : m.key;
      const src = pricing.priceSources[lookupKey] || null;
      return {
        ...m,
        catalogKey: lookupKey,
        priceSource: src ? { sourceType: src.sourceType, sourceLabel: src.sourceLabel, sampleCount: src.sampleCount } : null,
        marketOffers: maskOffers(pricing.offersByKey[lookupKey])
      };
    });
    const tools = toolsCalc({area:Number(area),floors:Number(floors),resolvedRent:pricing.resolvedRent}).map(t => ({
      ...t,
      priceSource: pricing.priceSources[t.key]?.sourceLabel || null,
      marketOffers: maskOffers(pricing.offersByKey[t.key])
    }));
    const masters = mastersCalc({area:Number(area),floors:Number(floors),wallType,roofType,city,geometry,resolvedMasterRates:pricing.resolvedMasterRates}).map(ms => {
      const k = ms.key === "concrete" ? "concrete_work" : ms.key;
      return {
        ...ms,
        priceSource: pricing.priceSources[k]?.sourceLabel || null,
        marketOffers: maskOffers(pricing.offersByKey[k])
      };
    });
    const suppliersMatched=matchSuppliers(materials,tools,city,publishedListings);
    const pred=prediction({area,floors});
    const materialTotal=materials.reduce((s,m)=>s+m.total,0);
    const rentCost=tools.reduce((s,t)=>s+t.total,0);          // texnika ijarasi (itemlangan)
    const workCost=masters.reduce((s,m)=>s+m.total,0);        // ustalar ish haqi (itemlangan)
    const transportCost=Math.round(materialTotal * region.transportRate);
    const totalCost=materialTotal+workCost+rentCost+transportCost;
    const totalArea = geometry?.totalFloorAreaM2 || (Number(area) * Number(floors));
    const promptAnalysis = parsePromptIntent(prompt);
    const stageCosts = buildStageCosts({materials, workCost, rentCost, transportCost});
    const tiers = buildBudgetTiers({totalCost, totalArea, wallType, materials, priceSources: pricing.priceSources});
    const validation = buildEstimateValidation({
      project,
      geometry,
      costs: { materialTotal, workCost, rentCost, transportCost, totalCost },
      marketPricing: pricing.marketSummary,
      region,
      wallProfiles,
      foundationProfiles,
      roofProfiles,
      seismic: seismicCoef(seismicZone),
      engineering
    });
    const assessment = imoraAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched});

    const fallbackText = localAiAdvice({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched,assessment,promptAnalysis});
    const aiResult = await generateAiAdvice(
      {project,materials,tools,costs:{materialTotal,workCost,rentCost,transportCost,totalCost},stageCosts,assessment,promptAnalysis},
      fallbackText
    );
    const safeSuppliers = includeContact
      ? suppliersMatched
      : suppliersMatched.map(s => ({ ...s, phone: maskPhoneForGuest(s.phone), phoneLocked: true }));
    const safeMasters = includeContact
      ? masters
      : masters.map(m => ({ ...m, phone: maskPhoneForGuest(m.phone), phoneLocked: true }));

    const nextGuestCount = req.user ? 0 : currentGuestCount + 1;
    if (!req.user) {
      setGuestTrialCookie(req, res, nextGuestCount);
    }

    res.json({
      project,materials,boq,tools,masters:safeMasters,prediction:pred,suppliers:safeSuppliers,assessment,
      knowledgeRules:assessment.knowledgeRules,stageCosts,tiers,promptAnalysis,validation,
      marketPricing: pricing.marketSummary,
      costs:{materialTotal,workCost,rentCost,transportCost,totalCost},
      aiText: aiResult.text,
      aiProvider: aiResult.provider,
      aiModel: aiResult.model,
      guestTrialCount: nextGuestCount,
      guestTrialLimit: GUEST_TRIAL_LIMIT,
      projectLimit: currentUserProjectLimit,
      managerContact: getManagerContact()
    });
  }catch(e){console.error(e);res.status(e.status || 500).json({error:e.status ? e.message : "Plan yaratishda xatolik"})}
});

app.post("/api/ai/ask", aiLimiter, async (req,res)=>{
  try{
    const result = await answerFollowupQuestion(req.body?.question, req.body?.planContext);
    res.json(result);
  }catch(e){
    res.status(e.status || 500).json({error:e.status ? e.message : "AI javob berishda xatolik"});
  }
});

app.post("/api/plan-2d-parse", aiLimiter, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) {
      return res.status(400).json({ error: "Tavsif matni kerak" });
    }
    const lang = ["uz", "ru", "en"].includes(req.body?.lang) ? req.body.lang : "uz";
    const result = await parseHousePromptWithAi(prompt, req.body?.currentSpec || {}, lang);
    res.json(result || { spec: null });
  } catch (e) {
    res.status(200).json({ spec: null });
  }
});

app.post("/api/plan-2d-from-blueprint", aiLimiter, async (req, res) => {
  try {
    const imageDataUrl = String(req.body?.imageDataUrl || "").trim();
    if (!imageDataUrl) {
      return res.status(400).json({ error: "Chizma rasmi yuklanmadi" });
    }
    const lang = ["uz", "ru", "en"].includes(req.body?.lang) ? req.body.lang : "uz";
    const result = await parseBlueprintImageWithAi(imageDataUrl, req.body?.currentSpec || {}, lang);
    res.json(result);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Chizmani tahlil qilishda xatolik" });
  }
});

app.post("/api/order", requireAuth, async (req,res)=>{
  try{
    const item = cleanText(req.body.item);
    if(!item){ const e=new Error("Mahsulot nomi kerak"); e.status=400; throw e; }
    const listingIdRaw = cleanText(req.body.listingId, "");
    const userPayload = req.user || req.body.user || null;

    if (hasSupabase()) {
      const listingNumericId = /^\d+$/.test(listingIdRaw) ? Number(listingIdRaw) : null;
      let listing = null;
      if (listingNumericId) {
        const { data } = await supabase.from("listings").select("*").eq("id", listingNumericId).maybeSingle();
        listing = data;
      }
      const orderCode = "ORD-" + Date.now().toString(36).toUpperCase();
      const { data: created, error } = await supabase
        .from("orders")
        .insert({
          order_code: orderCode,
          user_id: req.user?.id || null,
          listing_id: listing?.id || null,
          item,
          qty: cleanText(req.body.qty, ""),
          supplier: cleanText(req.body.supplier, listing?.business || ""),
          price: Number(req.body.price) || 0,
          phone: cleanText(req.body.phone, listing?.phone || ""),
          provider_phone: cleanText(req.body.providerPhone, listing?.owner_phone || listing?.phone || ""),
          customer_snapshot: userPayload,
          status: "Qabul qilindi"
        })
        .select("*")
        .single();
      if (error) throw error;
      const order = serializeOrder(created);
      notifyAdminsNewOrder(created).catch(() => {});
      return res.status(201).json({ order, message: `Buyurtma qabul qilindi. Sotuvchi tez orada bog‘lanadi (${order.supplier || "sotuvchi"}).` });
    }

    const listing = listingIdRaw ? listings.find(x => x.id === listingIdRaw) : null;
    const order = {
      id: "ORD-" + Date.now().toString(36).toUpperCase(),
      item,
      qty: cleanText(req.body.qty, ""),
      supplier: cleanText(req.body.supplier, listing?.business || ""),
      price: Number(req.body.price)||0,
      phone: cleanText(req.body.phone, listing?.phone || ""),
      listingId: listingIdRaw,
      providerPhone: cleanText(req.body.providerPhone, listing?.ownerPhone || listing?.phone || ""),
      user: userPayload,
      status: "Qabul qilindi",
      createdAt: new Date().toISOString()
    };
    orders.push(order);
    res.status(201).json({order, message:`Buyurtma qabul qilindi. Sotuvchi tez orada bog‘lanadi (${order.supplier||"sotuvchi"}).`});
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:"Buyurtmada xatolik"})}
});

app.get("/api/orders", requireAuth, async (req,res)=>{
  try{
    const phone = cleanText(req.query.phone, req.user?.phone || "");
    if (hasSupabase()) {
      let ownListingIds = new Set();
      const { data: ownRows } = await supabase
        .from("listings")
        .select("id")
        .eq("user_id", req.user.id);
      ownListingIds = new Set((ownRows || []).map(r => String(r.id)));
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      const serialized = (data || []).map(serializeOrder);
      const filtered = serialized.filter(order => {
        if (req.user.isAdmin) return true;
        if (order.user?.id === req.user.id || ownListingIds.has(order.listingId)) return true;
        if (req.user.phone && (order.providerPhone === req.user.phone || order.phone === req.user.phone)) return true;
        return false;
      });
      return res.json({ orders: filtered });
    }
    const filtered = orders.filter(order => {
      if (req.user.isAdmin) return true;
      if (order.user?.id === req.user.id) return true;
      if (phone && (order.providerPhone === phone || order.phone === phone || order.user?.phone === phone)) return true;
      return false;
    });
    res.json({orders:filtered.slice().reverse()});
  }catch(e){res.status(500).json({error:"Buyurtmalarni yuklashda xatolik"})}
});

app.post("/api/book", requireAuth, async (req,res)=>{
  try{
    const target = cleanText(req.body.target);
    const kind = cleanText(req.body.kind, "master"); // master | equipment
    if(!target){ const e=new Error("Nomi kerak"); e.status=400; throw e; }
    const userPayload = req.user || req.body.user || null;

    if (hasSupabase()) {
      const bookingCode = "BK-" + Date.now().toString(36).toUpperCase();
      const { data: created, error } = await supabase
        .from("bookings")
        .insert({
          booking_code: bookingCode,
          user_id: req.user?.id || null,
          kind,
          target,
          role: cleanText(req.body.role, ""),
          days: Number(req.body.days) || 0,
          total: Number(req.body.total) || 0,
          phone: cleanText(req.body.phone, ""),
          customer_snapshot: userPayload,
          status: "Band qilindi"
        })
        .select("*")
        .single();
      if (error) throw error;
      const label = kind === "equipment" ? "Texnika band qilindi" : "Usta band qilindi";
      return res.status(201).json({
        booking: { ...created, id: created.booking_code },
        message: `${label}: ${target}. Tasdiqlash uchun qo‘ng‘iroq qilinadi.`
      });
    }

    const booking = {
      id: "BK-" + Date.now().toString(36).toUpperCase(),
      kind,
      target,
      role: cleanText(req.body.role, ""),
      days: Number(req.body.days)||0,
      total: Number(req.body.total)||0,
      phone: cleanText(req.body.phone, ""),
      user: userPayload,
      status: "Band qilindi",
      createdAt: new Date().toISOString()
    };
    bookings.push(booking);
    const label = kind==="equipment" ? "Texnika band qilindi" : "Usta band qilindi";
    res.status(201).json({booking, message:`${label}: ${target}. Tasdiqlash uchun qo‘ng‘iroq qilinadi.`});
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:"Band qilishda xatolik"})}
});

app.get("/api/marketplace/catalog", async (_req, res) => {
  try {
    const catalog = await getMarketplaceCatalog(false);
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    res.json({
      regions: UZBEKISTAN_REGIONS,
      categories: catalog.categories,
      items: catalog.items,
      synonyms: catalog.synonyms
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Katalogni yuklashda xatolik" });
  }
});

function matchesSearchFilter(listingDto, searchCtx) {
  if (!searchCtx.normalized && !searchCtx.rawLower) return true;
  if (listingDto.itemId && searchCtx.matchedItemIds.has(Number(listingDto.itemId))) return true;
  const hayRaw = [
    listingDto.title,
    listingDto.business,
    listingDto.categoryName,
    listingDto.itemName,
    listingDto.note,
    listingDto.brandModel,
    listingDto.city,
    listingDto.region,
    ...(listingDto.hashtags || []),
    listingDto.partner?.brigadeName || ""
  ].join(" ").toLowerCase();
  const hayNorm = normalizeSearchText(hayRaw);
  if (searchCtx.rawLower && hayRaw.includes(searchCtx.rawLower)) return true;
  return searchCtx.expandedTerms.some(term => hayNorm.includes(term));
}

app.get("/api/map/config", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({
    apiKey: process.env.DGIS_API_KEY || process.env.MAP_2GIS_API_KEY || "049b8100-1f2a-45e2-afa7-12449a09277a",
    cityCenters: CITY_CENTERS
  });
});

app.get("/api/listings", async (req, res) => {
  try {
    const includeContact = Boolean(req.user);
    if (!hasSupabase()) {
      return res.json({ listings: [], groupedCounts: { service: 0, product: 0, rental: 0 } });
    }
    const db = requireSupabase();
    const mineOnly = req.query.mine === "1" && Boolean(req.user);

    let query = db
      .from("listings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);

    if (mineOnly) {
      query = query.eq("user_id", req.user.id);
    } else {
      query = query.or("moderation_status.eq.approved,and(moderation_status.eq.pending,published_snapshot.not.is.null)");
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = data || [];
    const { catalog, categoriesById, itemsById } = await loadListingJoinContext();
    const { partnersByUserId, usersById } = await fetchPartnersAndUsersMap(db, rows.map(r => r.user_id));

    let items = rows
      .filter(r => mineOnly || !usersById.get(Number(r.user_id))?.is_blocked)
      .map(row =>
        serializeMarketplaceListing(row, {
          categoriesById,
          itemsById,
          partnersByUserId,
          usersById,
          includeContact: mineOnly ? true : includeContact,
          forOwnerOrAdmin: mineOnly
        })
      );

    if (!mineOnly) {
      items = items.filter(it => it.availabilityStatus !== "paused");
    }

    const q = cleanText(req.query.q, "");
    const searchCtx = expandSearchTerms(q, catalog.synonyms, "all");
    const searched = q ? items.filter(it => matchesSearchFilter(it, searchCtx)) : items;

    const groupedCounts = {
      service: searched.filter(it => it.listingKind === "service").length,
      product: searched.filter(it => it.listingKind === "product").length,
      rental: searched.filter(it => it.listingKind === "rental").length
    };

    const kind = cleanText(req.query.kind, "");
    const categoryId = Number(req.query.categoryId || 0);
    const itemId = Number(req.query.itemId || 0);
    const city = cleanText(req.query.city, "");
    const region = cleanText(req.query.region, "");
    const masterKind = cleanText(req.query.masterKind, "");
    const unit = cleanText(req.query.unit, "");
    const withOperator = req.query.withOperator;
    const deliveryOnly = req.query.deliveryAvailable === "true";
    const availability = cleanText(req.query.availability, "");
    const expMin = Number(req.query.expMin || 0);
    const priceMin = req.query.priceMin !== undefined && req.query.priceMin !== "" ? Number(req.query.priceMin) : null;
    const priceMax = req.query.priceMax !== undefined && req.query.priceMax !== "" ? Number(req.query.priceMax) : null;

    const filtered = searched.filter(it => {
      if (kind && kind !== "all" && it.listingKind !== kind) return false;
      if (categoryId && Number(it.categoryId) !== categoryId) return false;
      if (itemId && Number(it.itemId) !== itemId) return false;
      if (city && city !== "all" && it.city !== city && !(it.workAreas || []).includes(city)) return false;
      if (region && region !== "all" && it.region !== region) return false;
      if (masterKind && masterKind !== "all" && it.partner?.masterKind !== masterKind) return false;
      if (unit && unit !== "all" && it.unit !== unit) return false;
      if (withOperator === "true" && it.withOperator !== true) return false;
      if (withOperator === "false" && it.withOperator !== false) return false;
      if (deliveryOnly && !it.deliveryAvailable) return false;
      if (availability && availability !== "all" && it.availabilityStatus !== availability) return false;
      if (expMin > 0 && Number(it.partner?.experienceYears || 0) < expMin) return false;
      if (priceMin !== null && Number.isFinite(priceMin) && it.price < priceMin) return false;
      if (priceMax !== null && Number.isFinite(priceMax) && it.price > priceMax) return false;
      return true;
    });

    res.json({ listings: filtered, groupedCounts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "E’lonlarni yuklashda xatolik" });
  }
});

app.post("/api/listings/:id/view", async (req, res) => {
  try {
    if (!hasSupabase()) return res.json({ ok: true });
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId)) return res.status(400).json({ error: "Noto‘g‘ri ID" });

    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "anon").split(",")[0].trim();
    const viewerKey = req.user ? `u:${req.user.id}` : `ip:${ip}`;
    const recentCutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();

    const { data: recent } = await db
      .from("listing_view_events")
      .select("id")
      .eq("listing_id", listingId)
      .eq("viewer_key", viewerKey)
      .gte("created_at", recentCutoff)
      .limit(1);

    if (recent?.length) return res.json({ ok: true, counted: false });

    const { data: listing } = await db.from("listings").select("id, views_count").eq("id", listingId).maybeSingle();
    if (!listing) return res.status(404).json({ error: "Topilmadi" });

    const nextCount = Number(listing.views_count || 0) + 1;
    await Promise.all([
      db.from("listing_view_events").insert({ listing_id: listingId, viewer_key: viewerKey }),
      db.from("listings").update({ views_count: nextCount }).eq("id", listingId)
    ]);
    res.json({ ok: true, counted: true, viewsCount: nextCount });
  } catch (_e) {
    res.status(200).json({ ok: true, counted: false });
  }
});

app.get("/api/partner/dashboard", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const [partnerRes, listingsRes, ordersRes] = await Promise.all([
      db.from("partner_profiles").select("*").eq("user_id", req.user.id).maybeSingle(),
      db.from("listings").select("*").eq("user_id", req.user.id).order("created_at", { ascending: false }),
      db.from("orders").select("*").order("created_at", { ascending: false }).limit(100)
    ]);
    if (partnerRes.error) throw partnerRes.error;
    if (listingsRes.error) throw listingsRes.error;

    const partnerRow = partnerRes.data || null;
    let selectedServices = [];
    if (partnerRow) {
      const { data: svcRows } = await db
        .from("partner_services")
        .select("category_id, item_id")
        .eq("partner_id", partnerRow.id);
      selectedServices = svcRows || [];
    }

    const rows = listingsRes.data || [];
    const { categoriesById, itemsById } = await loadListingJoinContext();
    const partnersByUserId = new Map(partnerRow ? [[Number(req.user.id), partnerRow]] : []);
    const usersById = new Map([[Number(req.user.id), { ...req.user, telegram_id: req.user.telegramId, telegram_username: req.user.telegramUsername }]]);

    const myListings = rows.map(row =>
      serializeMarketplaceListing(row, {
        categoriesById,
        itemsById,
        partnersByUserId,
        usersById,
        includeContact: true,
        forOwnerOrAdmin: true
      })
    );

    const listingIds = rows.map(r => r.id);
    let moderationNotes = [];
    if (listingIds.length) {
      const { data: logRows } = await db
        .from("moderation_logs")
        .select("*")
        .in("listing_id", listingIds)
        .order("created_at", { ascending: false })
        .limit(20);
      moderationNotes = (logRows || []).filter(l => l.reason);
    }

    const ownIds = new Set(rows.map(r => String(r.id)));
    const orders = (ordersRes.data || [])
      .map(serializeOrder)
      .filter(order =>
        req.user.isAdmin ||
        order.user?.id === req.user.id ||
        ownIds.has(order.listingId) ||
        (req.user.phone && (order.providerPhone === req.user.phone || order.phone === req.user.phone))
      );

    const stats = {
      activeServices: myListings.filter(l => l.listingKind === "service" && l.moderationStatus === "approved").length,
      activeProducts: myListings.filter(l => l.listingKind === "product" && l.moderationStatus === "approved").length,
      activeRentals: myListings.filter(l => l.listingKind === "rental" && l.moderationStatus === "approved").length,
      pendingCount: myListings.filter(l => l.moderationStatus === "pending").length,
      rejectedCount: myListings.filter(l => l.moderationStatus === "rejected").length,
      pausedCount: myListings.filter(l => l.moderationStatus === "paused").length,
      totalViews: myListings.reduce((sum, l) => sum + (Number(l.viewsCount) || 0), 0),
      ordersCount: orders.length
    };

    res.json({
      partnerProfile: serializePartnerProfile(partnerRow, { ...req.user, telegram_id: req.user.telegramId, telegram_username: req.user.telegramUsername }, selectedServices, true),
      listings: myListings,
      orders,
      moderationNotes,
      stats
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Hamkor kabinetini yuklashda xatolik" });
  }
});

app.put("/api/partner/profile", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const { data: userRow, error: uErr } = await db.from("users").select("*").eq("id", req.user.id).single();
    if (uErr || !userRow) return res.status(404).json({ error: "Foydalanuvchi topilmadi." });

    const partnerType = req.body?.partnerType === "business" ? "business" : "master";
    const displayName = cleanText(req.body?.displayName, userRow.name).slice(0, 120);
    if (!displayName) return res.status(400).json({ error: "Ism yoki kompaniya nomini kiriting." });

    const patch = {
      partnerType,
      masterKind: partnerType === "master" ? (req.body?.masterKind === "brigade" ? "brigade" : "solo") : null,
      displayName,
      contactPerson: cleanText(req.body?.contactPerson, displayName).slice(0, 120),
      phone: normalizePhone(req.body?.phone) || cleanText(req.body?.phone, userRow.phone),
      region: cleanText(req.body?.region, "Toshkent shahri").slice(0, 80),
      city: cleanText(req.body?.city, userRow.city || "Toshkent").slice(0, 80),
      address: cleanText(req.body?.address, "").slice(0, 200),
      lat: parseCoord(req.body?.lat, 90),
      lng: parseCoord(req.body?.lng, 180),
      workAreas: Array.isArray(req.body?.workAreas)
        ? req.body.workAreas.map(s => cleanText(s)).filter(Boolean).slice(0, 15)
        : undefined,
      experienceYears: req.body?.experienceYears !== undefined
        ? Math.max(0, Math.min(60, Math.round(Number(req.body.experienceYears) || 0)))
        : undefined,
      brigadeName: cleanText(req.body?.brigadeName, "").slice(0, 120),
      teamSize: req.body?.teamSize !== undefined
        ? Math.max(1, Math.min(200, Math.round(Number(req.body.teamSize) || 1)))
        : undefined,
      teamMembers: Array.isArray(req.body?.teamMembers)
        ? req.body.teamMembers
            .map(m => ({
              name: cleanText(m?.name, "").slice(0, 80),
              role: cleanText(m?.role, "").slice(0, 80),
              phone: cleanText(m?.phone, "").slice(0, 30)
            }))
            .filter(m => m.name)
            .slice(0, 30)
        : undefined,
      avatarUrl: req.body?.avatarUrl !== undefined ? sanitizeMediaUrl(req.body.avatarUrl) : undefined,
      bio: cleanText(req.body?.bio, "").slice(0, 1000),
      portfolioPhotos: Array.isArray(req.body?.portfolioPhotos)
        ? sanitizeMediaList(req.body.portfolioPhotos, 6)
        : undefined,
      deliveryAvailable: req.body?.deliveryAvailable !== undefined ? Boolean(req.body.deliveryAvailable) : undefined,
      deliveryTerms: req.body?.deliveryTerms !== undefined ? cleanText(req.body.deliveryTerms, "").slice(0, 300) : undefined,
      businessActivities: Array.isArray(req.body?.businessActivities)
        ? req.body.businessActivities.filter(a => a === "product" || a === "rental")
        : undefined
    };

    const saved = await ensurePartnerProfileForUser(db, userRow, partnerType, patch);

    let selectedServices = [];
    if (partnerType === "master" && Array.isArray(req.body?.selectedItemIds)) {
      const catalog = await getMarketplaceCatalog(false);
      const validItems = new Map(catalog.items.map(i => [Number(i.id), i]));
      const uniqueItemIds = [...new Set(req.body.selectedItemIds.map(Number).filter(id => validItems.has(id)))];
      await db.from("partner_services").delete().eq("partner_id", saved.id);
      if (uniqueItemIds.length) {
        const rowsToInsert = uniqueItemIds.map(itemId => ({
          partner_id: saved.id,
          category_id: Number(validItems.get(itemId).category_id),
          item_id: itemId
        }));
        await db.from("partner_services").insert(rowsToInsert);
        selectedServices = rowsToInsert;
      }
    } else {
      const { data: svcRows } = await db.from("partner_services").select("category_id, item_id").eq("partner_id", saved.id);
      selectedServices = svcRows || [];
    }

    const [{ data: freshUser }, premiumMap] = await Promise.all([
      db.from("users").select("*").eq("id", req.user.id).single(),
      getPremiumUsersMap(db)
    ]);
    res.json({
      user: serializeUser(freshUser || userRow, premiumMap),
      partnerProfile: serializePartnerProfile(saved, freshUser || userRow, selectedServices, true),
      message: "Hamkor profili saqlandi!"
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Hamkor profilini saqlashda xatolik" });
  }
});

async function parseStructuredListingInput(req, partnerProfile = null, existing = null) {
  const catalog = await getMarketplaceCatalog(false);
  const rawKind = cleanText(req.body?.listingKind, existing?.listing_kind || "");
  const rawType = cleanText(req.body?.type, existing?.type || "");
  const listingKind = ["service", "product", "rental"].includes(rawKind)
    ? rawKind
    : (TYPE_TO_LISTING_KIND[rawType] || "product");
  const legacyType = LISTING_KIND_TO_TYPE[listingKind] || "material";

  const itemId = req.body?.itemId !== undefined
    ? (Number(req.body.itemId || 0) || null)
    : (Number(existing?.item_id || 0) || null);
  const item = itemId ? catalog.items.find(i => Number(i.id) === itemId) : null;
  const categoryId = req.body?.categoryId !== undefined
    ? (Number(req.body.categoryId || item?.category_id || 0) || null)
    : (Number(existing?.category_id || item?.category_id || 0) || null);
  const category = categoryId ? catalog.categories.find(c => Number(c.id) === categoryId) : null;

  const title = cleanText(req.body?.title, existing?.title || item?.name || "");
  const business = cleanText(req.body?.business, existing?.business || partnerProfile?.display_name || req.user?.name || "");
  const phone = normalizePhone(req.body?.phone) || cleanText(req.body?.phone, existing?.phone || partnerProfile?.phone || req.user?.phone || "");
  if (!title || !business || !phone) {
    const err = new Error("Nomi, hamkor/biznes nomi va telefon raqami majburiy.");
    err.status = 400;
    throw err;
  }

  const price = asPositiveNumber(req.body?.price ?? existing?.price ?? 0, "Narx", 0, 100000000000);
  const stock = asPositiveNumber(req.body?.stock ?? existing?.stock ?? 1, "Miqdor", 0, 100000000);
  const unit = cleanText(req.body?.unit, existing?.unit || item?.default_unit || "dona").slice(0, 40);
  const region = cleanText(req.body?.region, existing?.region || partnerProfile?.region || "").slice(0, 80);
  const city = cleanText(req.body?.city, existing?.city || partnerProfile?.city || req.user?.city || "Toshkent").slice(0, 80);
  const address = req.body?.address !== undefined
    ? cleanText(req.body.address, "").slice(0, 240)
    : cleanText(existing?.address, partnerProfile?.address || "").slice(0, 240);
  const lat = req.body?.lat !== undefined
    ? parseCoord(req.body.lat, 90)
    : (existing?.lat ?? partnerProfile?.lat ?? null);
  const lng = req.body?.lng !== undefined
    ? parseCoord(req.body.lng, 180)
    : (existing?.lng ?? partnerProfile?.lng ?? null);
  const workAreas = Array.isArray(req.body?.workAreas) && req.body.workAreas.length
    ? req.body.workAreas.map(s => cleanText(s)).filter(Boolean).slice(0, 15)
    : (Array.isArray(existing?.work_areas) && existing.work_areas.length
      ? existing.work_areas
      : (partnerProfile?.work_areas?.length ? partnerProfile.work_areas : [city]));
  const note = req.body?.note !== undefined
    ? cleanText(req.body.note, "").slice(0, 800)
    : cleanText(existing?.note, "").slice(0, 800);
  const catalogKey = cleanText(req.body?.catalogKey, existing?.catalog_key || item?.catalog_key || inferCatalogKey({ type: legacyType, title })) || null;
  const ownerPhone = cleanText(existing?.owner_phone || req.user?.phone || partnerProfile?.phone || phone, "");
  const photos = req.body?.photos !== undefined
    ? sanitizeMediaList(req.body.photos, 6)
    : sanitizeMediaList(existing?.photos, 6);
  const brandModel = req.body?.brandModel !== undefined
    ? cleanText(req.body.brandModel, "").slice(0, 120)
    : cleanText(existing?.brand_model, "").slice(0, 120);
  const withOperator = req.body?.withOperator !== undefined
    ? (typeof req.body.withOperator === "boolean"
      ? req.body.withOperator
      : (req.body.withOperator === "true" ? true : (req.body.withOperator === "false" ? false : null)))
    : (typeof existing?.with_operator === "boolean" ? existing.with_operator : null);
  const minRentalPeriod = req.body?.minRentalPeriod !== undefined
    ? cleanText(req.body.minRentalPeriod, "").slice(0, 80)
    : cleanText(existing?.min_rental_period, "").slice(0, 80);
  const availabilityStatus = ["available", "busy", "out_of_stock"].includes(req.body?.availabilityStatus)
    ? req.body.availabilityStatus
    : (["available", "busy", "out_of_stock"].includes(existing?.availability_status) ? existing.availability_status : "available");
  const deliveryAvailable = req.body?.deliveryAvailable !== undefined
    ? Boolean(req.body.deliveryAvailable)
    : (existing?.delivery_available !== undefined ? Boolean(existing.delivery_available) : Boolean(partnerProfile?.delivery_available));
  const deliveryTerms = req.body?.deliveryTerms !== undefined
    ? cleanText(req.body.deliveryTerms, "").slice(0, 300)
    : cleanText(existing?.delivery_terms, partnerProfile?.delivery_terms || "").slice(0, 300);

  const hashtags = buildListingHashtags({
    itemName: item?.name || title,
    categoryName: category?.name || "",
    city,
    masterKind: partnerProfile?.master_kind || "solo",
    listingKind
  });

  return {
    legacyType,
    listingKind,
    typeLabel: LISTING_KIND_LABELS[listingKind] || "E’lon",
    categoryId: category ? Number(category.id) : null,
    itemId: item ? Number(item.id) : null,
    catalogKey,
    title,
    business,
    price,
    unit,
    stock,
    phone,
    ownerPhone,
    region,
    city,
    address,
    lat: lat === undefined ? null : lat,
    lng: lng === undefined ? null : lng,
    workAreas,
    note,
    photos,
    brandModel,
    withOperator,
    minRentalPeriod,
    availabilityStatus,
    deliveryAvailable,
    deliveryTerms,
    hashtags
  };
}

app.post("/api/listings", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const partnerType = req.body?.listingKind === "service" || req.body?.type === "service" ? "master" : "business";
    const { data: userRow } = await db.from("users").select("*").eq("id", req.user.id).single();
    const partnerProfile = await ensurePartnerProfileForUser(db, userRow || req.user, partnerType);
    const parsed = await parseStructuredListingInput(req, partnerProfile);

    const isDraft = req.body?.submitAction === "draft";
    const modStatus = isDraft ? "draft" : "pending";
    const legacyStatus = moderationToLegacyStatus(modStatus);

    const { data, error } = await db
      .from("listings")
      .insert({
        user_id: req.user.id,
        partner_id: partnerProfile.id,
        business: parsed.business,
        type: parsed.legacyType,
        listing_kind: parsed.listingKind,
        type_label: parsed.typeLabel,
        category_id: parsed.categoryId,
        item_id: parsed.itemId,
        catalog_key: parsed.catalogKey,
        title: parsed.title,
        price: parsed.price,
        unit: parsed.unit,
        stock: parsed.stock,
        phone: parsed.phone,
        region: parsed.region,
        city: parsed.city,
        address: parsed.address,
        lat: parsed.lat,
        lng: parsed.lng,
        work_areas: parsed.workAreas,
        note: parsed.note,
        owner_phone: parsed.ownerPhone,
        delivery_available: parsed.deliveryAvailable,
        delivery_terms: parsed.deliveryTerms,
        brand_model: parsed.brandModel,
        with_operator: parsed.withOperator,
        min_rental_period: parsed.minRentalPeriod,
        availability_status: parsed.availabilityStatus,
        photos: parsed.photos,
        hashtags: parsed.hashtags,
        status: legacyStatus,
        moderation_status: modStatus
      })
      .select("*")
      .single();
    if (error) throw error;

    if (parsed.listingKind === "service" && parsed.itemId && parsed.categoryId) {
      await db.from("partner_services").upsert(
        { partner_id: partnerProfile.id, category_id: parsed.categoryId, item_id: parsed.itemId },
        { onConflict: "partner_id,item_id" }
      );
    }

    if (!isDraft) {
      await recordModerationLog({
        db,
        listingId: data.id,
        fromStatus: "new",
        toStatus: "pending",
        reason: "Moderatorga yuborildi"
      });
      notifyAdminsNewListing(data).catch(() => {});
      if (userRow?.telegram_id) {
        notifyPartnerEvent({
          userId: userRow.id,
          telegramId: userRow.telegram_id,
          listingId: data.id,
          eventType: "listing_submitted",
          dedupeKey: `submitted:${data.id}:web:v1`,
          text: `⏳ *E’loningiz moderatorga yuborildi!*\n\n• *${data.title}* (${data.price.toLocaleString("uz-UZ")} so‘m / ${data.unit})\nTasdiqlangach Marketplace’da ko‘rinadi.`
        }).catch(() => {});
      }
    }

    const { categoriesById, itemsById } = await loadListingJoinContext();
    res.status(201).json({
      listing: serializeMarketplaceListing(data, {
        categoriesById,
        itemsById,
        partnersByUserId: new Map([[req.user.id, partnerProfile]]),
        usersById: new Map([[req.user.id, userRow || req.user]]),
        includeContact: true,
        forOwnerOrAdmin: true
      })
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "E’lon yaratishda xatolik" });
  }
});

app.put("/api/listings/:id", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "Noto‘g‘ri e’lon ID" });
    }
    const { data: existing, error: findErr } = await db
      .from("listings")
      .select("*")
      .eq("id", listingId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return res.status(404).json({ error: "E’lon topilmadi" });

    const isOwner = (existing.user_id && existing.user_id === req.user.id)
      || (!existing.user_id && req.user.phone && existing.owner_phone === req.user.phone);
    if (!isOwner && !req.user.isAdmin) {
      return res.status(403).json({ error: "Faqat o‘zingiz qo‘ygan e’lonni tahrirlashingiz mumkin" });
    }

    const { data: partnerProfile } = await db.from("partner_profiles").select("*").eq("user_id", existing.user_id || req.user.id).maybeSingle();
    const parsed = await parseStructuredListingInput(req, partnerProfile, existing);

    const prevModStatus = legacyToModerationStatus(existing);
    const nextPatchValues = {
      title: parsed.title,
      price: parsed.price,
      unit: parsed.unit,
      category_id: parsed.categoryId,
      item_id: parsed.itemId,
      city: parsed.city,
      note: parsed.note,
      brand_model: parsed.brandModel,
      photos: parsed.photos
    };
    const isMaterialEdit = hasMaterialEditChange(existing, nextPatchValues);
    const forceDraft = req.body?.submitAction === "draft";

    let nextModStatus = prevModStatus;
    let nextPublishedSnapshot = existing.published_snapshot || null;
    if (forceDraft) {
      nextModStatus = "draft";
    } else if (prevModStatus === "approved" && isMaterialEdit) {
      if (!nextPublishedSnapshot) nextPublishedSnapshot = buildPublishedSnapshot(existing);
      nextModStatus = "pending";
    } else if (prevModStatus === "rejected" || prevModStatus === "draft") {
      nextModStatus = "pending";
    }

    const { data: updated, error: updErr } = await db
      .from("listings")
      .update({
        business: parsed.business,
        type: parsed.legacyType,
        listing_kind: parsed.listingKind,
        type_label: parsed.typeLabel,
        category_id: parsed.categoryId,
        item_id: parsed.itemId,
        catalog_key: parsed.catalogKey,
        title: parsed.title,
        price: parsed.price,
        unit: parsed.unit,
        stock: parsed.stock,
        phone: parsed.phone,
        region: parsed.region,
        city: parsed.city,
        address: parsed.address,
        lat: parsed.lat,
        lng: parsed.lng,
        work_areas: parsed.workAreas,
        note: parsed.note,
        delivery_available: parsed.deliveryAvailable,
        delivery_terms: parsed.deliveryTerms,
        brand_model: parsed.brandModel,
        with_operator: parsed.withOperator,
        min_rental_period: parsed.minRentalPeriod,
        availability_status: parsed.availabilityStatus,
        photos: parsed.photos,
        hashtags: parsed.hashtags,
        status: moderationToLegacyStatus(nextModStatus),
        moderation_status: nextModStatus,
        rejection_reason: nextModStatus === "pending" ? "" : existing.rejection_reason,
        published_snapshot: nextPublishedSnapshot,
        updated_at: new Date().toISOString()
      })
      .eq("id", listingId)
      .select("*")
      .single();
    if (updErr) throw updErr;

    if (nextModStatus === "pending" && prevModStatus !== "pending") {
      await recordModerationLog({
        db,
        listingId: updated.id,
        fromStatus: prevModStatus,
        toStatus: "pending",
        reason: prevModStatus === "approved" ? "Muhim o‘zgarish sabab qayta tekshiruvga yuborildi" : "Qayta yuborildi"
      });
      notifyAdminsNewListing(updated).catch(() => {});
    }

    const { categoriesById, itemsById } = await loadListingJoinContext();
    res.json({
      listing: serializeMarketplaceListing(updated, {
        categoriesById,
        itemsById,
        partnersByUserId: partnerProfile ? new Map([[req.user.id, partnerProfile]]) : new Map(),
        usersById: new Map([[req.user.id, req.user]]),
        includeContact: true,
        forOwnerOrAdmin: true
      })
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "E’lon tahrirlashda xatolik" });
  }
});

app.patch("/api/listings/:id/status", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "Noto‘g‘ri e’lon ID" });
    }
    const { data: existing } = await db.from("listings").select("*").eq("id", listingId).maybeSingle();
    if (!existing) return res.status(404).json({ error: "E’lon topilmadi" });
    if (existing.user_id !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: "Ruxsat yo‘q" });
    }

    const cur = legacyToModerationStatus(existing);
    const action = cleanText(req.body?.action, "");
    const nextAvailability = ["available", "busy", "out_of_stock"].includes(req.body?.availabilityStatus)
      ? req.body.availabilityStatus
      : existing.availability_status;

    let nextMod = cur;
    if (action === "pause" && cur === "approved") nextMod = "paused";
    else if (action === "resume" && cur === "paused") nextMod = "approved";
    else if (action === "submit" && (cur === "draft" || cur === "rejected")) nextMod = "pending";

    const { data: updated, error } = await db
      .from("listings")
      .update({
        moderation_status: nextMod,
        status: moderationToLegacyStatus(nextMod),
        availability_status: nextAvailability,
        updated_at: new Date().toISOString()
      })
      .eq("id", listingId)
      .select("*")
      .single();
    if (error) throw error;

    if (nextMod !== cur) {
      await recordModerationLog({ db, listingId, fromStatus: cur, toStatus: nextMod });
      if (nextMod === "pending") notifyAdminsNewListing(updated).catch(() => {});
    }

    res.json({ listing: serializeListing(updated, true) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Holatni o‘zgartirishda xatolik" });
  }
});

app.delete("/api/listings/:id", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: "Noto‘g‘ri e’lon ID" });
    }
    const { data: existing, error: findErr } = await db
      .from("listings")
      .select("*")
      .eq("id", listingId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return res.status(404).json({ error: "E’lon topilmadi" });

    const isOwner = (existing.user_id && existing.user_id === req.user.id)
      || (!existing.user_id && req.user.phone && existing.owner_phone === req.user.phone);
    if (!isOwner && !req.user.isAdmin) {
      return res.status(403).json({ error: "Faqat o‘zingiz qo‘ygan e’lonni o‘chirishingiz mumkin" });
    }
    const { error: delErr } = await db.from("listings").delete().eq("id", listingId);
    if (delErr) throw delErr;
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "E’lon o‘chirishda xatolik" });
  }
});

app.get("/api/admin/overview", requireAdmin, async (_req, res) => {
  try {
    const db = requireSupabase();
    const [usersRes, listingsRes, ordersRes, bookingsRes, projectsRes] = await Promise.all([
      db.from("users").select("id, role, is_blocked"),
      db.from("listings").select("id, status, moderation_status, type, listing_kind"),
      db.from("orders").select("id, price, status"),
      db.from("bookings").select("id, total, status"),
      db.from("projects").select("id", { count: "exact", head: true })
    ]);

    const allUsers = usersRes.data || [];
    const allListings = listingsRes.data || [];
    const allOrders = ordersRes.data || [];
    const allBookings = bookingsRes.data || [];
    const ordersVolume = allOrders.reduce((s, o) => s + (Number(o.price) || 0), 0);

    res.json({
      stats: {
        usersTotal: allUsers.length,
        customersCount: allUsers.filter(u => u.role === "customer").length,
        providersCount: allUsers.filter(u => u.role === "provider").length,
        listingsTotal: allListings.length,
        listingsModeration: allListings.filter(l => legacyToModerationStatus(l) === "pending").length,
        listingsPublished: allListings.filter(l => legacyToModerationStatus(l) === "approved").length,
        listingsRejected: allListings.filter(l => legacyToModerationStatus(l) === "rejected").length,
        ordersTotal: allOrders.length,
        bookingsTotal: allBookings.length,
        projectsTotal: projectsRes.count || 0,
        ordersVolume
      }
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Admin statistikada xatolik" });
  }
});

app.get("/api/admin/listings", requireAdmin, async (_req, res) => {
  try {
    const db = requireSupabase();
    const { data, error } = await db
      .from("listings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(250);
    if (error) throw error;
    const rows = data || [];
    const { categoriesById, itemsById } = await loadListingJoinContext();
    const { partnersByUserId, usersById } = await fetchPartnersAndUsersMap(db, rows.map(r => r.user_id));

    res.json({
      listings: rows.map(row =>
        serializeMarketplaceListing(row, {
          categoriesById,
          itemsById,
          partnersByUserId,
          usersById,
          includeContact: true,
          forOwnerOrAdmin: true
        })
      )
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "E’lonlarni yuklashda xatolik" });
  }
});

app.patch("/api/admin/listings/:id/status", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    const rawMod = cleanText(req.body?.moderationStatus, "");
    const rawLegacy = cleanText(req.body?.status, "");
    let modStatus = MODERATION_STATUSES.has(rawMod) ? rawMod : "";
    if (!modStatus) {
      if (rawLegacy === "Published") modStatus = "approved";
      else if (rawLegacy === "Rejected") modStatus = "rejected";
      else if (rawLegacy === "Moderation") modStatus = "pending";
    }
    if (!modStatus) {
      return res.status(400).json({ error: "Noto‘g‘ri moderatsiya statusi" });
    }

    const reason = cleanText(req.body?.reason, "").slice(0, 600);
    if (modStatus === "rejected" && !reason) {
      return res.status(400).json({ error: "Qaytarish sababini kiriting." });
    }

    const { data: existing } = await db.from("listings").select("*").eq("id", listingId).maybeSingle();
    if (!existing) return res.status(404).json({ error: "E’lon topilmadi" });
    const prevMod = legacyToModerationStatus(existing);

    const patch = {
      moderation_status: modStatus,
      status: moderationToLegacyStatus(modStatus),
      rejection_reason: modStatus === "rejected" ? reason : "",
      updated_at: new Date().toISOString()
    };
    if (modStatus === "approved") {
      patch.published_snapshot = null;
    }

    const { data, error } = await db
      .from("listings")
      .update(patch)
      .eq("id", listingId)
      .select("*")
      .single();
    if (error) throw error;

    await recordModerationLog({
      db,
      listingId: data.id,
      moderatorUserId: req.user.id,
      fromStatus: prevMod,
      toStatus: modStatus,
      reason: reason || (modStatus === "approved" ? "Moderator tomonidan tasdiqlandi" : ""),
      snapshot: buildPublishedSnapshot(data)
    });

    if (data.user_id) {
      const { data: owner } = await db.from("users").select("id, telegram_id").eq("id", data.user_id).maybeSingle();
      if (owner?.telegram_id) {
        const msgMap = {
          approved: `✅ *E’loningiz tasdiqlandi!*\n\n*${data.title}* Marketplace’da faol.`,
          rejected: `⚠️ *E’loningiz qaytarildi*\n\n*${data.title}*\nSabab: ${reason}\n\nMa’lumotlarni tuzatib qayta yuboring.`,
          paused: `⏸ *E’loningiz vaqtincha to‘xtatildi:* ${data.title}`,
          pending: `🔄 *E’loningiz qayta tekshiruvga o‘tkazildi:* ${data.title}`
        };
        if (msgMap[modStatus]) {
          notifyPartnerEvent({
            userId: owner.id,
            telegramId: owner.telegram_id,
            listingId: data.id,
            eventType: `listing_${modStatus}`,
            dedupeKey: `admin_mod:${data.id}:${modStatus}:${data.updated_at}`,
            text: msgMap[modStatus],
            replyMarkup: {
              inline_keyboard: [[
                { text: "📋 E’lonlarim", callback_data: "menu:my_listings" },
                { text: "🌐 Saytda ochish", url: process.env.PUBLIC_SITE_URL || "https://www.imoraspace.uz" }
              ]]
            }
          }).catch(() => {});
        }
      }
    }

    const { categoriesById, itemsById } = await loadListingJoinContext();
    const { partnersByUserId, usersById } = await fetchPartnersAndUsersMap(db, [data.user_id]);
    res.json({
      listing: serializeMarketplaceListing(data, {
        categoriesById,
        itemsById,
        partnersByUserId,
        usersById,
        includeContact: true,
        forOwnerOrAdmin: true
      })
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Statusni yangilashda xatolik" });
  }
});

app.patch("/api/admin/partners/:id/verify", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const partnerId = Number(req.params.id);
    const verified = Boolean(req.body?.identityVerified);
    const { data, error } = await db
      .from("partner_profiles")
      .update({ identity_verified: verified, updated_at: new Date().toISOString() })
      .eq("id", partnerId)
      .select("*")
      .single();
    if (error) throw error;
    res.json({ partnerProfile: serializePartnerProfile(data, null, [], true) });
  } catch (e) {
    res.status(500).json({ error: "Hamkor tasdig‘ini yangilashda xatolik" });
  }
});

app.get("/api/admin/catalog", requireAdmin, async (_req, res) => {
  try {
    const catalog = await getMarketplaceCatalog(true);
    res.json(catalog);
  } catch (e) {
    res.status(500).json({ error: "Katalogni yuklashda xatolik" });
  }
});

app.post("/api/admin/categories", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const domain = ["master", "material", "rental"].includes(req.body?.domain) ? req.body.domain : "master";
    const name = cleanText(req.body?.name, "").slice(0, 120);
    if (!name) return res.status(400).json({ error: "Kategoriya nomi kerak" });
    const slug = `${domain}-${normalizeSearchText(name).replace(/\s+/g, "-")}-${Date.now().toString(36).slice(-4)}`;
    const { data, error } = await db
      .from("marketplace_categories")
      .insert({
        slug,
        domain,
        name,
        icon: cleanText(req.body?.icon, domain === "master" ? "🛠" : (domain === "rental" ? "🚜" : "🧱")).slice(0, 8),
        sort_order: Number(req.body?.sortOrder) || 50,
        is_active: true
      })
      .select("*")
      .single();
    if (error) throw error;
    invalidateCatalogCache();
    res.status(201).json({ category: data });
  } catch (e) {
    res.status(500).json({ error: "Kategoriya qo‘shishda xatolik" });
  }
});

app.patch("/api/admin/categories/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const patch = {};
    if (req.body?.name) patch.name = cleanText(req.body.name, "").slice(0, 120);
    if (typeof req.body?.isActive === "boolean") patch.is_active = req.body.isActive;
    const { data, error } = await db
      .from("marketplace_categories")
      .update(patch)
      .eq("id", Number(req.params.id))
      .select("*")
      .single();
    if (error) throw error;
    invalidateCatalogCache();
    res.json({ category: data });
  } catch (e) {
    res.status(500).json({ error: "Kategoriyani tahrirlashda xatolik" });
  }
});

app.post("/api/admin/items", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const categoryId = Number(req.body?.categoryId);
    const name = cleanText(req.body?.name, "").slice(0, 120);
    const defaultUnit = cleanText(req.body?.defaultUnit, "dona").slice(0, 30);
    if (!categoryId || !name) return res.status(400).json({ error: "Kategoriya va xizmat/mahsulot nomi kerak" });
    const allowedUnits = Array.isArray(req.body?.allowedUnits) && req.body.allowedUnits.length
      ? req.body.allowedUnits
      : [defaultUnit, "kelishiladi"];
    const slug = `item-${normalizeSearchText(name).replace(/\s+/g, "-")}-${Date.now().toString(36).slice(-4)}`;
    const { data, error } = await db
      .from("marketplace_items")
      .insert({
        category_id: categoryId,
        slug,
        name,
        default_unit: defaultUnit,
        allowed_units: allowedUnits,
        sort_order: Number(req.body?.sortOrder) || 50,
        is_active: true
      })
      .select("*")
      .single();
    if (error) throw error;
    invalidateCatalogCache();
    res.status(201).json({ item: data });
  } catch (e) {
    res.status(500).json({ error: "Element qo‘shishda xatolik" });
  }
});

app.post("/api/admin/synonyms", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const canonicalTerm = cleanText(req.body?.canonicalTerm, "").slice(0, 120);
    const domain = ["all", "master", "material", "rental"].includes(req.body?.domain) ? req.body.domain : "all";
    const rawSyns = Array.isArray(req.body?.synonyms)
      ? req.body.synonyms
      : String(req.body?.synonyms || "").split(",");
    const synonyms = rawSyns.map(s => cleanText(s, "")).filter(Boolean).slice(0, 30);
    if (!canonicalTerm || !synonyms.length) {
      return res.status(400).json({ error: "Asosiy atama va kamida 1 ta sinonim kiriting" });
    }
    const { data, error } = await db
      .from("search_synonyms")
      .insert({
        canonical_term: canonicalTerm,
        domain,
        item_id: Number(req.body?.itemId) || null,
        synonyms,
        is_active: true
      })
      .select("*")
      .single();
    if (error) throw error;
    invalidateCatalogCache();
    res.status(201).json({ synonym: data });
  } catch (e) {
    res.status(500).json({ error: "Sinonim qo‘shishda xatolik" });
  }
});

app.delete("/api/admin/synonyms/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const { error } = await db.from("search_synonyms").delete().eq("id", Number(req.params.id));
    if (error) throw error;
    invalidateCatalogCache();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "Sinonimni o‘chirishda xatolik" });
  }
});

app.delete("/api/admin/listings/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const listingId = Number(req.params.id);
    const { error } = await db.from("listings").delete().eq("id", listingId);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "E’lonni o‘chirishda xatolik" });
  }
});

app.get("/api/admin/users", requireAdmin, async (_req, res) => {
  try {
    const db = requireSupabase();
    const [usersRes, premiumMap, monthProjectsRes] = await Promise.all([
      db.from("users").select("*").order("created_at", { ascending: false }).limit(200),
      getPremiumUsersMap(db),
      db.from("projects").select("user_id").gte("created_at", getCurrentMonthStartIso())
    ]);
    if (usersRes.error) throw usersRes.error;
    const monthCounts = new Map();
    for (const p of monthProjectsRes.data || []) {
      const uid = Number(p.user_id);
      if (uid) monthCounts.set(uid, (monthCounts.get(uid) || 0) + 1);
    }
    res.json({
      users: (usersRes.data || []).map(row => ({
        ...serializeUser(row, premiumMap),
        monthlyUsed: monthCounts.get(Number(row.id)) || 0,
        monthlyLimit: MONTHLY_FREE_PROJECT_LIMIT
      }))
    });
  } catch (e) {
    res.status(500).json({ error: "Foydalanuvchilarni yuklashda xatolik" });
  }
});

app.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const userId = Number(req.params.id);
    const patch = { updated_at: new Date().toISOString() };
    if (req.body?.role && ["customer", "provider", "admin"].includes(req.body.role)) {
      patch.role = req.body.role;
    }
    if (typeof req.body?.isBlocked === "boolean") {
      patch.is_blocked = req.body.isBlocked;
    }
    if (req.body?.city) {
      patch.city = cleanText(req.body.city, "Toshkent");
    }
    const { data, error } = await db
      .from("users")
      .update(patch)
      .eq("id", userId)
      .select("*")
      .single();
    if (error) throw error;

    let premiumMap = await getPremiumUsersMap(db);
    if (typeof req.body?.isPremium === "boolean") {
      premiumMap = await setUserPremiumStatus(db, userId, req.body.isPremium, req.user?.id);
      if (data?.telegram_id) {
        notifyUserPremiumStatus(data.telegram_id, req.body.isPremium).catch(() => {});
      }
    }
    res.json({ user: serializeUser(data, premiumMap) });
  } catch (e) {
    res.status(500).json({ error: "Foydalanuvchini yangilashda xatolik" });
  }
});

app.get("/api/admin/orders", requireAdmin, async (_req, res) => {
  try {
    const db = requireSupabase();
    const [ordersRes, bookingsRes] = await Promise.all([
      db.from("orders").select("*").order("created_at", { ascending: false }).limit(150),
      db.from("bookings").select("*").order("created_at", { ascending: false }).limit(150)
    ]);
    if (ordersRes.error) throw ordersRes.error;
    if (bookingsRes.error) throw bookingsRes.error;
    res.json({
      orders: (ordersRes.data || []).map(row => ({ ...serializeOrder(row), dbId: row.id })),
      bookings: bookingsRes.data || []
    });
  } catch (e) {
    res.status(500).json({ error: "Buyurtmalarni yuklashda xatolik" });
  }
});

app.patch("/api/admin/orders/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const orderId = Number(req.params.id);
    const status = cleanText(req.body?.status, "");
    if (!status) return res.status(400).json({ error: "Status kerak" });
    const { data, error } = await db
      .from("orders")
      .update({ status })
      .eq("id", orderId)
      .select("*")
      .single();
    if (error) throw error;
    res.json({ order: { ...serializeOrder(data), dbId: data.id } });
  } catch (e) {
    res.status(500).json({ error: "Buyurtma statusini yangilashda xatolik" });
  }
});

app.get("/api/admin/prices", requireAdmin, async (_req, res) => {
  const active = await getLivePrices();
  res.json({ prices: active, defaults: defaultPrices });
});

app.put("/api/admin/prices", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const incoming = req.body?.prices;
    if (!incoming || typeof incoming !== "object") {
      return res.status(400).json({ error: "Narxlar obyekti kerak" });
    }
    const sanitized = { ...(await getLivePrices()) };
    for (const key of Object.keys(defaultPrices)) {
      if (incoming[key] !== undefined) {
        sanitized[key] = asPositiveNumber(incoming[key], key, 0, 1000000000);
      }
    }
    const { error } = await db.from("imora_settings").upsert({
      key: "material_prices",
      value: sanitized,
      updated_at: new Date().toISOString()
    });
    if (error) throw error;
    res.json({ prices: sanitized });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Narxlarni saqlashda xatolik" });
  }
});

const BUILDER_SPECIALTIES = {
  pod_klyuch: "Pod klyuch (Kalitgacha)",
  karobka: "Karobka (Poydevor, devor, tom)",
  pardoz: "Ichki pardoz / Remont",
  engineering: "Muhandislik (Elektr, santexnika)"
};

const BUILDER_STATUSES = new Set(["pending", "called", "verified", "rejected"]);

function sanitizePortfolioPhotos(rawList) {
  if (!Array.isArray(rawList)) return [];
  const safe = [];
  for (const item of rawList.slice(0, 4)) {
    const val = String(item || "").trim();
    if (!val) continue;
    const isSafeDataImage = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(val) && val.length <= 450000;
    const isHttpsUrl = /^https:\/\/.+/i.test(val) && val.length <= 500;
    if (isSafeDataImage || isHttpsUrl) safe.push(val);
  }
  return safe;
}

function serializeBuilderProfile(profile, userRow = null, includeContact = true, includeOperatorNotes = false) {
  const realPhone = userRow?.phone || "";
  return {
    id: String(profile.id),
    userId: profile.user_id,
    companyName: profile.company_name || "",
    specialty: profile.specialty || "karobka",
    specialtyLabel: BUILDER_SPECIALTIES[profile.specialty] || profile.specialty || "Quruvchi",
    city: profile.city || userRow?.city || "Toshkent",
    experienceYears: Number(profile.experience_years) || 1,
    teamSize: Number(profile.team_size) || 4,
    bio: profile.bio || "",
    portfolioPhotos: Array.isArray(profile.portfolio_photos) ? profile.portfolio_photos : [],
    verificationStatus: profile.verification_status || "pending",
    operatorNotes: includeOperatorNotes ? (profile.operator_notes || "") : "",
    verifiedAt: profile.verified_at || null,
    createdAt: profile.created_at || null,
    updatedAt: profile.updated_at || null,
    ownerName: userRow?.name || "",
    telegramUsername: userRow?.telegram_username || "",
    phone: includeContact ? realPhone : maskPhoneForGuest(realPhone),
    phoneLocked: !includeContact,
    isBlocked: Boolean(userRow?.is_blocked)
  };
}

// Public marketplace endpoint: returns ONLY operator-verified builders
app.get("/api/builders", async (req, res) => {
  try {
    if (!hasSupabase()) return res.json({ builders: [] });
    const db = requireSupabase();
    const cityFilter = cleanText(req.query.city, "");
    const specFilter = cleanText(req.query.specialty, "");

    let query = db
      .from("builder_profiles")
      .select("*")
      .eq("verification_status", "verified")
      .order("verified_at", { ascending: false, nullsFirst: false })
      .limit(100);

    if (cityFilter && cityFilter !== "all") query = query.eq("city", cityFilter);
    if (specFilter && specFilter !== "all" && BUILDER_SPECIALTIES[specFilter]) {
      query = query.eq("specialty", specFilter);
    }

    const { data: profiles, error } = await query;
    if (error) throw error;
    if (!profiles?.length) return res.json({ builders: [] });

    const userIds = profiles.map(p => p.user_id);
    const { data: usersRows, error: usersErr } = await db
      .from("users")
      .select("id, name, phone, city, telegram_username, is_blocked")
      .in("id", userIds);
    if (usersErr) throw usersErr;

    const userMap = new Map((usersRows || []).map(u => [u.id, u]));
    const includeContact = Boolean(req.user);
    const builders = profiles
      .filter(p => !userMap.get(p.user_id)?.is_blocked)
      .map(p => serializeBuilderProfile(p, userMap.get(p.user_id), includeContact, false));

    res.json({ builders });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Tasdiqlangan quruvchilarni yuklashda xatolik" });
  }
});

app.get("/api/provider/dashboard", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const [listingsRes, ownListingIdsRes, ordersRes, builderRes] = await Promise.all([
      db.from("listings").select("*").neq("status", "Rejected").order("created_at", { ascending: false }),
      db.from("listings").select("id").eq("user_id", req.user.id),
      db.from("orders").select("*").order("created_at", { ascending: false }).limit(100),
      db.from("builder_profiles").select("*").eq("user_id", req.user.id).maybeSingle()
    ]);
    if (listingsRes.error) throw listingsRes.error;
    if (ownListingIdsRes.error) throw ownListingIdsRes.error;
    if (ordersRes.error) throw ordersRes.error;
    if (builderRes.error) throw builderRes.error;

    const ownIds = new Set((ownListingIdsRes.data || []).map(r => String(r.id)));
    const listingsData = (listingsRes.data || []).map(row => serializeListing(row, true));
    const ordersData = (ordersRes.data || [])
      .map(serializeOrder)
      .filter(order =>
        req.user.isAdmin ||
        order.user?.id === req.user.id ||
        ownIds.has(order.listingId) ||
        (req.user.phone && (order.providerPhone === req.user.phone || order.phone === req.user.phone))
      );

    const builderData = builderRes.data
      ? serializeBuilderProfile(builderRes.data, req.user, true, true)
      : {
          id: null,
          userId: req.user.id,
          companyName: "",
          specialty: "karobka",
          specialtyLabel: BUILDER_SPECIALTIES.karobka,
          city: req.user.city || "Toshkent",
          experienceYears: 2,
          teamSize: 5,
          bio: "",
          portfolioPhotos: [],
          verificationStatus: "none",
          operatorNotes: "",
          ownerName: req.user.name,
          phone: req.user.phone || "",
          phoneLocked: false
        };

    res.json({
      listings: listingsData,
      orders: ordersData,
      builder: builderData
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Provider kabinetini yuklashda xatolik" });
  }
});

app.get("/api/builders/me", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const { data, error } = await db
      .from("builder_profiles")
      .select("*")
      .eq("user_id", req.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.json({
        builder: {
          id: null,
          userId: req.user.id,
          companyName: "",
          specialty: "karobka",
          specialtyLabel: BUILDER_SPECIALTIES.karobka,
          city: req.user.city || "Toshkent",
          experienceYears: 2,
          teamSize: 5,
          bio: "",
          portfolioPhotos: [],
          verificationStatus: "none",
          operatorNotes: "",
          ownerName: req.user.name,
          phone: req.user.phone || "",
          phoneLocked: false
        }
      });
    }
    res.json({ builder: serializeBuilderProfile(data, req.user, true, true) });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Quruvchi profilini yuklashda xatolik" });
  }
});

app.put("/api/builders/me", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const companyName = cleanText(req.body?.companyName, req.user.name).slice(0, 120);
    const specialty = cleanText(req.body?.specialty, "karobka");
    if (!BUILDER_SPECIALTIES[specialty]) {
      return res.status(400).json({ error: "Qurilish yo‘nalishi noto‘g‘ri." });
    }
    if (!companyName) {
      return res.status(400).json({ error: "Brigada yoki kompaniya nomini kiriting." });
    }

    const city = cleanText(req.body?.city, req.user.city || "Toshkent");
    const experienceYears = asPositiveNumber(req.body?.experienceYears ?? 2, "Tajriba (yil)", 0, 60);
    const teamSize = Math.max(1, Math.round(asPositiveNumber(req.body?.teamSize ?? 4, "Jamoa soni", 1, 200)));
    const bio = cleanText(req.body?.bio, "").slice(0, 1000);
    const portfolioPhotos = sanitizePortfolioPhotos(req.body?.portfolioPhotos);
    const nowIso = new Date().toISOString();

    const { data: existing } = await db
      .from("builder_profiles")
      .select("*")
      .eq("user_id", req.user.id)
      .maybeSingle();

    const nextStatus = existing?.verification_status === "verified"
      ? "verified"
      : (existing?.verification_status === "called" ? "called" : "pending");

    const { data: saved, error } = await db
      .from("builder_profiles")
      .upsert({
        user_id: req.user.id,
        company_name: companyName,
        specialty,
        city,
        experience_years: experienceYears,
        team_size: teamSize,
        bio,
        portfolio_photos: portfolioPhotos,
        verification_status: nextStatus,
        updated_at: nowIso
      }, { onConflict: "user_id" })
      .select("*")
      .single();

    if (error) throw error;

    // Ensure role upgrades cleanly to provider if still customer
    if (req.user.role === "customer" && !req.user.isAdmin) {
      await db.from("users").update({ role: "provider", updated_at: nowIso }).eq("id", req.user.id);
    }

    if (!existing || saved.verification_status === "pending") {
      notifyAdminsNewBuilder(saved, req.user).catch(() => {});
    }

    res.json({
      builder: serializeBuilderProfile(saved, req.user, true, true),
      message: saved.verification_status === "verified"
        ? "Quruvchi profilingiz yangilandi."
        : "Profilingiz saqlandi! Operator tez orada qo‘ng‘iroq qilib tasdiqlaydi."
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Quruvchi profilini saqlashda xatolik" });
  }
});

// Private Home-Building Tender Exchange APIs
app.get("/api/tenders", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const [tendersRes, myBuilderRes] = await Promise.all([
      db.from("construction_tenders").select("*").order("created_at", { ascending: false }).limit(120),
      db.from("builder_profiles").select("*").eq("user_id", req.user.id).maybeSingle()
    ]);
    if (tendersRes.error) throw tendersRes.error;
    if (myBuilderRes.error) throw myBuilderRes.error;

    const allTenders = tendersRes.data || [];
    const tenderIds = allTenders.map(t => t.id);

    let allBids = [];
    if (tenderIds.length) {
      const { data: bidsData, error: bidsErr } = await db
        .from("tender_bids")
        .select("*")
        .in("tender_id", tenderIds)
        .order("created_at", { ascending: true });
      if (bidsErr) throw bidsErr;
      allBids = bidsData || [];
    }

    const bidderIds = [...new Set(allBids.map(b => b.builder_user_id))];
    const builderMap = new Map();
    const userMap = new Map();
    if (bidderIds.length) {
      const [bpRes, uRes] = await Promise.all([
        db.from("builder_profiles").select("*").in("user_id", bidderIds),
        db.from("users").select("id, name, phone, city, telegram_username, is_blocked").in("id", bidderIds)
      ]);
      for (const bp of bpRes.data || []) builderMap.set(bp.user_id, bp);
      for (const u of uRes.data || []) userMap.set(u.id, u);
    }

    const bidsByTender = new Map();
    for (const bid of allBids) {
      const list = bidsByTender.get(bid.tender_id) || [];
      list.push(bid);
      bidsByTender.set(bid.tender_id, list);
    }

    const myTenders = [];
    const openTenders = [];

    for (const t of allTenders) {
      const tBids = bidsByTender.get(t.id) || [];
      const isOwner = t.user_id === req.user.id || req.user.isAdmin;
      const myBid = tBids.find(b => b.builder_user_id === req.user.id) || null;
      const myBidAccepted = myBid?.status === "accepted";

      const base = {
        id: String(t.id),
        tenderCode: t.tender_code,
        userId: t.user_id,
        title: t.title,
        scope: t.scope,
        scopeLabel: BUILDER_SPECIALTIES[t.scope] || t.scope,
        city: t.city,
        area: Number(t.area) || 0,
        floors: Number(t.floors) || 1,
        wallType: t.wall_type || "brick",
        budgetEst: Number(t.budget_est) || 0,
        planSummary: t.plan_summary || {},
        contactPhone: (isOwner || myBidAccepted) ? (t.contact_phone || "") : maskPhoneForGuest(t.contact_phone || "+998900000000"),
        phoneLocked: !(isOwner || myBidAccepted),
        status: t.status,
        selectedBidId: t.selected_bid_id ? String(t.selected_bid_id) : null,
        maxBids: Number(t.max_bids) || 7,
        bidsCount: tBids.length,
        createdAt: t.created_at
      };

      if (t.user_id === req.user.id) {
        base.bids = tBids.map(b => {
          const bp = builderMap.get(b.builder_user_id);
          const u = userMap.get(b.builder_user_id);
          const revealPhone = b.status === "accepted" || req.user.isAdmin;
          return {
            id: String(b.id),
            price: Number(b.price) || 0,
            durationDays: Number(b.duration_days) || 30,
            note: b.note || "",
            status: b.status,
            createdAt: b.created_at,
            builder: bp
              ? serializeBuilderProfile(bp, u, revealPhone, false)
              : {
                  companyName: u?.name || "Quruvchi",
                  specialtyLabel: "Quruvchi",
                  city: u?.city || t.city,
                  experienceYears: 1,
                  teamSize: 3,
                  portfolioPhotos: [],
                  verificationStatus: "verified",
                  phone: revealPhone ? (u?.phone || "") : maskPhoneForGuest(u?.phone || "+998900000000"),
                  phoneLocked: !revealPhone
                }
          };
        });
        myTenders.push(base);
      } else if (t.status === "open" || myBid) {
        base.myBid = myBid ? {
          id: String(myBid.id),
          price: Number(myBid.price) || 0,
          durationDays: Number(myBid.duration_days) || 30,
          note: myBid.note || "",
          status: myBid.status,
          createdAt: myBid.created_at
        } : null;
        openTenders.push(base);
      }
    }

    res.json({
      myTenders,
      openTenders,
      myBuilderStatus: myBuilderRes.data?.verification_status || "none"
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Tenderlarni yuklashda xatolik" });
  }
});

app.post("/api/tenders", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const scope = cleanText(req.body?.scope, "karobka");
    if (!BUILDER_SPECIALTIES[scope]) {
      return res.status(400).json({ error: "Qurilish bosqichi noto‘g‘ri tanlangan." });
    }

    const { count: activeCount } = await db
      .from("construction_tenders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", req.user.id)
      .eq("status", "open");
    if ((activeCount || 0) >= 5) {
      return res.status(429).json({ error: "Bir vaqtda ko‘pi bilan 5 ta ochiq zakaz joylash mumkin." });
    }

    const area = asPositiveNumber(req.body?.area ?? 120, "Maydon", 20, 5000);
    const floors = Math.max(1, Math.min(4, Math.round(Number(req.body?.floors) || 1)));
    const city = cleanText(req.body?.city, req.user.city || "Toshkent");
    const wallType = cleanText(req.body?.wallType, "brick");
    const budgetEst = asPositiveNumber(req.body?.budgetEst ?? 0, "Taxminiy budjet", 0, 100000000000);
    const title = cleanText(req.body?.title, `${Math.round(area * floors)} m² ${floors} qavatli uy — ${BUILDER_SPECIALTIES[scope]}`).slice(0, 140);
    const contactPhone = normalizePhone(req.body?.contactPhone || req.user.phone) || cleanText(req.user.phone, "");
    if (!contactPhone) {
      return res.status(400).json({ error: "Zakaz berish uchun profilingizda telefon raqam bo‘lishi shart." });
    }

    const tenderCode = "TND-" + Date.now().toString(36).toUpperCase();
    const { data: created, error } = await db
      .from("construction_tenders")
      .insert({
        tender_code: tenderCode,
        user_id: req.user.id,
        title,
        scope,
        city,
        area,
        floors,
        wall_type: wallType,
        budget_est: budgetEst,
        plan_summary: req.body?.planSummary && typeof req.body.planSummary === "object" ? req.body.planSummary : {},
        contact_phone: contactPhone,
        status: "open",
        max_bids: 7
      })
      .select("*")
      .single();
    if (error) throw error;

    // Notify verified builders in the same city via Telegram Bot
    const { data: verifiedBuilders } = await db
      .from("builder_profiles")
      .select("user_id, city")
      .eq("verification_status", "verified")
      .limit(100);
    const matchingUserIds = (verifiedBuilders || [])
      .filter(b => !b.city || b.city === city)
      .map(b => b.user_id);
    if (matchingUserIds.length) {
      const { data: builderUsers } = await db
        .from("users")
        .select("telegram_id")
        .in("id", matchingUserIds);
      const tgIds = (builderUsers || []).map(u => u.telegram_id).filter(Boolean);
      notifyBuildersNewTender(created, tgIds).catch(() => {});
    }

    res.status(201).json({
      tender: created,
      message: `Zakaz yaratildi (${tenderCode})! Shahringizdagi tasdiqlangan brigadalarga xabar yuborildi.`
    });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Zakaz yaratishda xatolik" });
  }
});

app.post("/api/tenders/:id/bids", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const tenderId = Number(req.params.id);
    if (!Number.isInteger(tenderId) || tenderId <= 0) {
      return res.status(400).json({ error: "Noto‘g‘ri zakaz ID" });
    }

    // Security Gate: ONLY operator-verified builders can bid
    const { data: builderProfile } = await db
      .from("builder_profiles")
      .select("*")
      .eq("user_id", req.user.id)
      .maybeSingle();

    if (!req.user.isAdmin && (!builderProfile || builderProfile.verification_status !== "verified")) {
      return res.status(403).json({
        error: "Taklif yuborish uchun avval Quruvchi profilingizni to‘ldiring va operator tasdiqlashini kuting."
      });
    }

    const { data: tender, error: tErr } = await db
      .from("construction_tenders")
      .select("*")
      .eq("id", tenderId)
      .maybeSingle();
    if (tErr) throw tErr;
    if (!tender || tender.status !== "open") {
      return res.status(404).json({ error: "Bu zakaz topilmadi yoki yopilgan." });
    }
    if (tender.user_id === req.user.id) {
      return res.status(400).json({ error: "O‘z zakazingizga taklif yubora olmaysiz." });
    }

    const { count: bidsCount } = await db
      .from("tender_bids")
      .select("id", { count: "exact", head: true })
      .eq("tender_id", tenderId);
    if ((bidsCount || 0) >= (Number(tender.max_bids) || 7)) {
      return res.status(409).json({ error: "Ushbu zakaz bo‘yicha takliflar limiti to‘lgan." });
    }

    const price = asPositiveNumber(req.body?.price, "Taklif narxi", 100000, 100000000000);
    const durationDays = Math.max(1, Math.min(730, Math.round(asPositiveNumber(req.body?.durationDays ?? 45, "Muddat (kun)", 1, 730))));
    const note = cleanText(req.body?.note, "").slice(0, 600);

    const { data: bid, error: bidErr } = await db
      .from("tender_bids")
      .insert({
        tender_id: tenderId,
        builder_user_id: req.user.id,
        price,
        duration_days: durationDays,
        note,
        status: "pending"
      })
      .select("*")
      .single();

    if (bidErr) {
      if (bidErr.code === "23505") {
        return res.status(409).json({ error: "Siz ushbu zakazga allaqachon taklif yuborgansiz." });
      }
      throw bidErr;
    }

    // Notify homeowner in Telegram (keeping phones masked until homeowner accepts)
    const { data: ownerRow } = await db.from("users").select("telegram_id").eq("id", tender.user_id).maybeSingle();
    if (ownerRow?.telegram_id) {
      sendBotMessage(
        ownerRow.telegram_id,
        `📩 Yangi brigada taklifi (${tender.tender_code})!\n\n` +
          `• Brigada: ${builderProfile?.company_name || req.user.name}\n` +
          `• Taklif narxi: ${Math.round(price).toLocaleString("uz-UZ")} so‘m\n` +
          `• Muddat: ${durationDays} kun\n\n` +
          `Saytdagi «Zakazlarim» bo‘limida portfolio va rasmlarni ko‘rib tanlashingiz mumkin.`
      ).catch(() => {});
    }

    res.status(201).json({ bid, message: "Taklifingiz mijozga yuborildi!" });
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Taklif yuborishda xatolik" });
  }
});

app.post("/api/tenders/:id/bids/:bidId/select", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const tenderId = Number(req.params.id);
    const bidId = Number(req.params.bidId);

    const { data: tender } = await db.from("construction_tenders").select("*").eq("id", tenderId).maybeSingle();
    if (!tender) return res.status(404).json({ error: "Zakaz topilmadi" });
    if (tender.user_id !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: "Faqat zakaz egasi brigadani tanlay oladi." });
    }

    const { data: bid } = await db
      .from("tender_bids")
      .select("*")
      .eq("id", bidId)
      .eq("tender_id", tenderId)
      .maybeSingle();
    if (!bid) return res.status(404).json({ error: "Taklif topilmadi" });

    const nowIso = new Date().toISOString();
    await db.from("tender_bids").update({ status: "rejected" }).eq("tender_id", tenderId).neq("id", bidId);
    await db.from("tender_bids").update({ status: "accepted" }).eq("id", bidId);
    await db
      .from("construction_tenders")
      .update({ status: "in_progress", selected_bid_id: bidId, updated_at: nowIso })
      .eq("id", tenderId);

    const { data: builderUser } = await db.from("users").select("name, phone, telegram_id").eq("id", bid.builder_user_id).maybeSingle();
    if (builderUser?.telegram_id) {
      sendBotMessage(
        builderUser.telegram_id,
        `🎉 Tabriklaymiz! Sizning brigadangiz «${tender.title}» (${tender.tender_code}) zakaziga tanlandi!\n\n` +
          `• Kelishilgan narx: ${Math.round(Number(bid.price) || 0).toLocaleString("uz-UZ")} so‘m\n` +
          `• Mijoz bilan bog‘lanish: ${tender.contact_phone}`
      ).catch(() => {});
    }

    res.json({
      ok: true,
      builderPhone: builderUser?.phone || "",
      message: `Brigada tanlandi! Aloqa raqami ochildi: ${builderUser?.phone || "-"}`
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Brigadani tanlashda xatolik" });
  }
});

app.patch("/api/tenders/:id/cancel", requireAuth, async (req, res) => {
  try {
    const db = requireSupabase();
    const tenderId = Number(req.params.id);
    const { data: tender } = await db.from("construction_tenders").select("*").eq("id", tenderId).maybeSingle();
    if (!tender) return res.status(404).json({ error: "Zakaz topilmadi" });
    if (tender.user_id !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: "Ruxsat yo‘q" });
    }
    await db
      .from("construction_tenders")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", tenderId);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "Zakazni bekor qilishda xatolik" });
  }
});

// Logova Admin: Builder Sorting & Operator Verification
app.get("/api/admin/builders", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const statusFilter = cleanText(req.query.status, "all");
    const sortMode = cleanText(req.query.sort, "newest");
    const q = cleanText(req.query.q, "").toLowerCase();

    const { data: profiles, error } = await db
      .from("builder_profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    const userIds = (profiles || []).map(p => p.user_id);
    const userMap = new Map();
    if (userIds.length) {
      const { data: usersRows, error: uErr } = await db
        .from("users")
        .select("id, name, phone, city, telegram_username, is_blocked")
        .in("id", userIds);
      if (uErr) throw uErr;
      for (const u of usersRows || []) userMap.set(u.id, u);
    }

    const allSerialized = (profiles || []).map(p => serializeBuilderProfile(p, userMap.get(p.user_id), true, true));
    const counts = {
      total: allSerialized.length,
      pending: allSerialized.filter(b => b.verificationStatus === "pending").length,
      called: allSerialized.filter(b => b.verificationStatus === "called").length,
      verified: allSerialized.filter(b => b.verificationStatus === "verified").length,
      rejected: allSerialized.filter(b => b.verificationStatus === "rejected").length
    };

    let filtered = allSerialized.filter(b => {
      if (statusFilter !== "all" && b.verificationStatus !== statusFilter) return false;
      if (q) {
        const hay = `${b.companyName} ${b.ownerName} ${b.phone} ${b.city} ${b.specialtyLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === "experience") {
      filtered.sort((a, b) => b.experienceYears - a.experienceYears);
    } else if (sortMode === "city") {
      filtered.sort((a, b) => a.city.localeCompare(b.city));
    } else if (sortMode === "status") {
      const rank = { pending: 0, called: 1, verified: 2, rejected: 3 };
      filtered.sort((a, b) => (rank[a.verificationStatus] ?? 9) - (rank[b.verificationStatus] ?? 9));
    }

    res.json({ builders: filtered, counts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Quruvchilarni yuklashda xatolik" });
  }
});

app.patch("/api/admin/builders/:id", requireAdmin, async (req, res) => {
  try {
    const db = requireSupabase();
    const builderId = Number(req.params.id);
    const nextStatus = cleanText(req.body?.verificationStatus, "");
    if (!BUILDER_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: "Noto‘g‘ri verifikatsiya holati." });
    }

    const patch = {
      verification_status: nextStatus,
      updated_at: new Date().toISOString()
    };
    if (req.body?.operatorNotes !== undefined) {
      patch.operator_notes = cleanText(req.body.operatorNotes, "").slice(0, 600);
    }
    if (nextStatus === "verified") {
      patch.verified_at = new Date().toISOString();
    }

    const { data: updated, error } = await db
      .from("builder_profiles")
      .update(patch)
      .eq("id", builderId)
      .select("*")
      .single();
    if (error) throw error;

    const { data: userRow } = await db.from("users").select("*").eq("id", updated.user_id).maybeSingle();
    if (userRow?.telegram_id) {
      const statusMessages = {
        called: `📞 IMORA operatori siz bilan bog‘landi. Yakuniy tekshiruvdan so‘ng profilingiz Marketda faollashadi.`,
        verified: `✅ Tabriklaymiz, ${updated.company_name}! IMORA operatorlari brigadangizni tasdiqladi — endi Marketda ko‘rinasiz va Tenderlarga taklif yubora olasiz.`,
        rejected: `⛔ Afsuski, brigada so‘rovingiz rad etildi.${updated.operator_notes ? ` Sabab: ${updated.operator_notes}` : ""}`
      };
      if (statusMessages[nextStatus]) {
        sendBotMessage(userRow.telegram_id, statusMessages[nextStatus]).catch(() => {});
      }
    }

    res.json({ builder: serializeBuilderProfile(updated, userRow, true, true) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Quruvchi holatini yangilashda xatolik" });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    db: hasSupabase(),
    uptimeSec: Math.round(process.uptime()),
    cache: getCacheStats()
  });
});

// Global error boundary & process crash guards
app.use((err, _req, res, _next) => {
  console.error("Unhandled Express error:", err?.message || err);
  if (res.headersSent) return;
  res.status(err?.status || 500).json({
    error: err?.status ? err.message : "Serverda kutilmagan xatolik yuz berdi."
  });
});

if (!process.env.VERCEL) {
  process.on("unhandledRejection", reason => {
    console.error("Unhandled rejection:", reason);
  });
  process.on("uncaughtException", err => {
    console.error("Uncaught exception:", err);
  });
  const port = Number(process.env.PORT || 5001);
  const host = process.env.HOST || "0.0.0.0";
  app
    .listen(port, host, () => {
      console.log("IMORA Premium: http://" + (host === "0.0.0.0" ? "localhost" : host) + ":" + port);
      console.log("Supabase DB:", hasSupabase() ? "Connected" : "Missing SUPABASE_SERVICE_ROLE_KEY in .env");
      const aiCfg = getAiConfig();
      console.log("IMORA AI:", aiCfg.configured ? `${aiCfg.provider} (${aiCfg.model})` : "Rule-engine fallback (add GEMINI_API_KEY or OPENAI_API_KEY for LLM)");
      startTelegramBot();
    })
    .on("error", error => {
      if (error.code === "EADDRINUSE") {
        console.error(`Port ${port} band. Boshqa terminal/server shu portni ishlatyapti.`);
        console.error(`Yechim: PORT=5002 npm run dev yoki band processni to'xtating.`);
        return;
      }
      console.error("Server start bo'lmadi:", error.message);
    });
}

export default app;
