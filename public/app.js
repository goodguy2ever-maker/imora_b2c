const STORAGE_USER_KEY = "imora_user";
const STORAGE_TOKEN_KEY = "imora_token";
const STORAGE_SESSION_META_KEY = "imora_session_meta";
const STORAGE_PROJECTS_KEY = "imora_projects";
const STORAGE_FAVORITES_KEY = "imora_favorites";
const STORAGE_GUEST_TRIAL_KEY = "imora_guest_trial_used";
const STORAGE_GUEST_PLAN_KEY = "imora_guest_last_plan";
const STORAGE_PLAN_2D_KEY = "imora_plan_2d";
const STORAGE_PLAN_2D_SVG_KEY = "imora_plan_2d_svg";

let currentUser = JSON.parse(localStorage.getItem(STORAGE_USER_KEY) || "null");
let authToken = localStorage.getItem(STORAGE_TOKEN_KEY) || "";
let currentPlan = JSON.parse(localStorage.getItem(STORAGE_GUEST_PLAN_KEY) || "null");
try {
  window.__imoraPlan2D = JSON.parse(localStorage.getItem(STORAGE_PLAN_2D_KEY) || "null");
} catch (_e) {
  window.__imoraPlan2D = null;
}
window.__imoraPlan2DSvg = localStorage.getItem(STORAGE_PLAN_2D_SVG_KEY) || "";
let pendingStudio2DMessages = [];
let studio2DFrameReady = false;
let pendingSurveyPlanResolver = null;
let expectedSurvey2DSpec = null;
let aiLoadingTimers = [];

function waitForFresh2DPlan(timeoutMs = 2800) {
  if (window.__imoraPlan2D && (!expectedSurvey2DSpec || Number(window.__imoraPlan2D.floors?.length || window.__imoraPlan2D.spec?.floors || 1) === expectedSurvey2DSpec.floors)) {
    return Promise.resolve(window.__imoraPlan2D);
  }
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      pendingSurveyPlanResolver = null;
      resolve(window.__imoraPlan2D || null);
    }, timeoutMs);
    pendingSurveyPlanResolver = plan => {
      clearTimeout(timer);
      pendingSurveyPlanResolver = null;
      resolve(plan);
    };
  });
}

let aiLoadingElapsedTimer = null;
const AI_LOAD_TIPS = [
  "Maslahat: Smeta tayyor bo‘lgach 3D modelda tomni yechib ichki xonalarni tekshirishingiz mumkin.",
  "Maslahat: Hududiy narxlar (Toshkent va viloyatlar) Bill of Quantities jadvaliga avtomatik tatbiq etiladi.",
  "Maslahat: Natija tayyor bo‘lgach «Chop etish / PDF» tugmasi orqali to‘liq smetani saqlab oling."
];

function updateAiStepPills(activeStep) {
  document.querySelectorAll("#aiLoadSteps .aiStepPill").forEach(pill => {
    const stepNum = Number(pill.dataset.step || 0);
    pill.classList.toggle("active", stepNum === activeStep);
    pill.classList.toggle("done", stepNum > 0 && stepNum < activeStep);
  });
}

function setAiLoadingState(active) {
  aiLoadingTimers.forEach(t => clearTimeout(t));
  aiLoadingTimers = [];
  if (aiLoadingElapsedTimer) {
    clearInterval(aiLoadingElapsedTimer);
    aiLoadingElapsedTimer = null;
  }
  const card = byId("aiLoadingCard");
  const bar = byId("aiLoadBar");
  const sub = byId("aiLoadSubtitle");
  const elapsed = byId("aiLoadElapsed");
  const tip = byId("aiLoadTip");
  const out = byId("projectOutput");
  const intro = byId("resultIntroHead");
  const insight = byId("aiInsight");

  if (active) {
    const startedAt = Date.now();
    out?.classList.add("hidden");
    intro?.classList.add("hidden");
    insight?.classList.add("hidden");
    card?.classList.remove("hidden");
    updateAiStepPills(1);
    if (bar) bar.style.width = "24%";
    if (sub) sub.textContent = "1/3 · 2D reja geometriyasi, devor va proyomlar tayyorlanmoqda...";
    if (elapsed) elapsed.textContent = "0s";
    if (tip) tip.textContent = AI_LOAD_TIPS[0];
    aiLoadingElapsedTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      if (elapsed) elapsed.textContent = `${secs}s`;
    }, 1000);
    aiLoadingTimers.push(setTimeout(() => {
      updateAiStepPills(2);
      if (bar) bar.style.width = "58%";
      if (sub) sub.textContent = "2/3 · SHNK me’yorlari va hududiy narxlar asosida QTO + Bill of Quantities hisoblanmoqda...";
      if (tip) tip.textContent = AI_LOAD_TIPS[1];
    }, 1600));
    aiLoadingTimers.push(setTimeout(() => {
      updateAiStepPills(3);
      if (bar) bar.style.width = "84%";
      if (sub) sub.textContent = "3/3 · Gemini AI smeta tahlili va tavsiyalari shakllanmoqda...";
      if (tip) tip.textContent = AI_LOAD_TIPS[2];
    }, 4500));
  } else {
    updateAiStepPills(4);
    if (bar) bar.style.width = "100%";
    card?.classList.add("hidden");
    insight?.classList.remove("hidden");
  }
}

function activeWorkspaceSidebar() {
  const prov = byId("providerSidebar");
  if (prov && !prov.classList.contains("hidden")) return prov;
  return byId("customerSidebar");
}

function closeMobileSidebar() {
  byId("customerSidebar")?.classList.remove("mobileMenuOpen");
  byId("providerSidebar")?.classList.remove("mobileMenuOpen");
  byId("mobileMenuBackdrop")?.classList.add("hidden");
}

function toggleMobileSidebar() {
  const sb = activeWorkspaceSidebar();
  if (!sb) return;
  const opening = !sb.classList.contains("mobileMenuOpen");
  closeMobileSidebar();
  if (opening) {
    sb.classList.add("mobileMenuOpen");
    byId("mobileMenuBackdrop")?.classList.remove("hidden");
  }
}

function toggleDesktopSidebar() {
  const layout = document.querySelector(".appLayout");
  if (!layout) return;
  const collapsed = layout.classList.toggle("sidebarCollapsed");
  try { localStorage.setItem("imora_sidebar_collapsed", collapsed ? "1" : "0"); } catch (_e) {}
  setTimeout(() => {
    if (typeof window.build3D === "function" && (currentActivePage === "result" || currentActivePage === "ai3d")) {
      window.build3D(currentActivePage === "result" ? "resultViewer3d" : "viewer3d");
    }
  }, 220);
}

window.addEventListener("DOMContentLoaded", () => {
  if (typeof syncListingCatalogOptions === "function") syncListingCatalogOptions();
  const layout = document.querySelector(".appLayout");
  if (layout) {
    try {
      const saved = localStorage.getItem("imora_sidebar_collapsed");
      layout.classList.toggle("sidebarCollapsed", saved !== "0");
    } catch (_e) {}
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 1050) closeMobileSidebar();
});

function postToStudio2D(type, payload) {
  const frame = document.getElementById("imora2dFrame");
  if (!frame || !frame.contentWindow) {
    pendingStudio2DMessages.push({ type, payload });
    return false;
  }
  try {
    frame.contentWindow.postMessage({ type, payload }, window.location.origin);
    return true;
  } catch (_e) {
    return false;
  }
}

window.setStudio2DLang = function setStudio2DLang(lang) {
  const safeLang = ["uz", "ru", "en"].includes(lang) ? lang : "uz";
  postToStudio2D("IMORA_SET_LANG", safeLang);
  const frame = document.getElementById("imora2dFrame");
  if (frame && !studio2DFrameReady) {
    const url = new URL(frame.getAttribute("src") || "/studio2d/?embed=true", window.location.origin);
    url.searchParams.set("embed", "true");
    url.searchParams.set("lang", safeLang);
    frame.src = url.pathname + url.search;
  }
};

function syncPlannerInputsFrom2D(plan, svg) {
  if (!plan || !Array.isArray(plan.floors) || !plan.floors.length) return;
  window.__imoraPlan2D = plan;
  try {
    localStorage.setItem(STORAGE_PLAN_2D_KEY, JSON.stringify(plan));
  } catch (_e) {}

  if (typeof svg === "string" && svg.includes("<svg")) {
    window.__imoraPlan2DSvg = svg;
    try {
      localStorage.setItem(STORAGE_PLAN_2D_SVG_KEY, svg);
    } catch (_e) {}
  }

  const floors = Math.max(1, Number(plan.spec?.floors || plan.floors.length || 1));
  const totalAreaM2 = Number(plan.metadata?.totalAreaM2 || plan.spec?.totalArea || 160);
  const perFloorArea = Math.max(20, Math.round((totalAreaM2 / floors) * 10) / 10);
  const roomCount = plan.floors.reduce(
    (sum, fl) => sum + (Array.isArray(fl.rooms) ? fl.rooms.length : 0),
    0
  );
  const floorHeightM = Number(plan.metadata?.floorHeightM || 2.95);

  if (byId("area")) byId("area").value = String(perFloorArea);
  if (byId("pTotalArea")) byId("pTotalArea").value = String(Math.round(totalAreaM2));
  if (byId("floors")) byId("floors").value = String(floors);
  if (byId("pFloors")) byId("pFloors").value = String(floors);
  if (byId("rooms")) byId("rooms").value = String(Math.max(1, roomCount));
  if (byId("pHeight")) byId("pHeight").value = String(floorHeightM);

  const specPrompt = typeof plan.spec?.promptText === "string" ? plan.spec.promptText.trim() : "";
  const promptEl = byId("prompt");
  if (promptEl && specPrompt && !promptEl.value.includes(specPrompt)) {
    promptEl.value = specPrompt;
  }

  const summary = byId("plannerLiveSummary");
  if (summary) {
    summary.textContent = `${Math.round(totalAreaM2)} m² · ${floors} qavat · ${roomCount} xona`;
  }

  if (currentActivePage === "ai3d" && typeof window.build3D === "function") {
    window.build3D();
  }
}

window.addEventListener("message", event => {
  if (event.origin && event.origin !== window.location.origin && event.origin !== "null") return;
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "IMORA_PLAN_GENERATED" && msg.payload) {
    studio2DFrameReady = true;
    byId("studio2dFrameLoader")?.classList.add("hidden");
    const { plan, svg } = msg.payload;
    if (expectedSurvey2DSpec && plan) {
      const genFloors = Number(plan.spec?.floors || plan.floors?.length || 1);
      if (genFloors !== expectedSurvey2DSpec.floors) {
        return;
      }
      expectedSurvey2DSpec = null;
    } else if (currentActivePage !== "planner" && currentPlan?.project && plan) {
      const curFl = Number(currentPlan.project.floors || 1);
      const genFl = Number(plan.spec?.floors || plan.floors?.length || 1);
      if (curFl !== genFl) return;
    }
    syncPlannerInputsFrom2D(plan, svg);
    if (pendingSurveyPlanResolver) {
      pendingSurveyPlanResolver(plan);
    }
    if (pendingStudio2DMessages.length) {
      const queue = pendingStudio2DMessages.splice(0, pendingStudio2DMessages.length);
      queue.forEach(item => postToStudio2D(item.type, item.payload));
    }
  }
});

window.addEventListener("DOMContentLoaded", () => {
  const frame = document.getElementById("imora2dFrame");
  if (frame) {
    frame.addEventListener("load", () => {
      studio2DFrameReady = true;
      setTimeout(() => byId("studio2dFrameLoader")?.classList.add("hidden"), 250);
      const langSel = document.getElementById("studio2dLang");
      if (langSel?.value) postToStudio2D("IMORA_SET_LANG", langSel.value);
      if (expectedSurvey2DSpec) {
        postToStudio2D("IMORA_SET_SPEC", expectedSurvey2DSpec);
      } else if (pendingStudio2DMessages.length) {
        const queue = pendingStudio2DMessages.splice(0, pendingStudio2DMessages.length);
        queue.forEach(item => postToStudio2D(item.type, item.payload));
      } else {
        postToStudio2D("IMORA_REQUEST_PLAN", {});
      }
    });
  }
  if (window.__imoraPlan2D) {
    syncPlannerInputsFrom2D(window.__imoraPlan2D, window.__imoraPlan2DSvg);
  }
});
let roleMode = currentUser?.role || "customer";
let currentPartnerProfile = JSON.parse(localStorage.getItem("imora_partner_profile") || "null");
let currentListings = [];
let currentOwnListings = [];
let currentOrders = [];
let editingListingId = null;
let savedProjects = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_PROJECTS_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_e) {
    return [];
  }
})();
let favoriteListingIds = JSON.parse(localStorage.getItem(STORAGE_FAVORITES_KEY) || "[]");
let telegramPollTimer = null;
let phoneOtpState = { phone: "", requestId: "" };
let guestCity = "Toshkent";
let guestTrialCount = Number(localStorage.getItem("imora_guest_trial_count") || (localStorage.getItem(STORAGE_GUEST_TRIAL_KEY) === "1" ? 1 : 0));
let guestTrialLimit = 3;
let guestTrialUsed = guestTrialCount >= guestTrialLimit;
let guestSessionActive = false;
let preferredAuthRole = "customer";
let preferredPartnerType = "";
let pendingAuthReturnPage = "";
let currentActivePage = "customer-home";
let marketplaceCatalog = { regions: [], categories: [], items: [], synonyms: [] };
let marketplaceCounts = { service: 0, product: 0, rental: 0 };
let activeMarketplaceTab = "service";
let partnerDashboardState = { partnerProfile: null, listings: [], orders: [], moderationNotes: [], stats: {} };
let listingDraftPhotos = [];
let partnerAvatarDraft = "";
let adminCatalogState = { categories: [], items: [], synonyms: [] };
let cachedBotUsername = "";
let currentSurveyStep = 1;
let surveyAnswers = {
  city: "Toshkent",
  floors: 2,
  area: 0,
  style: "Modern",
  wallType: "brick",
  budget: 0,
  prompt: ""
};

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  return headers;
}

const ROLE_HOME = {
  customer: "customer-home",
  provider: "provider",
  admin: "admin"
};

const ROLE_PAGES = {
  customer: new Set([
    "customer-home",
    "projects",
    "tenders",
    "marketplace-all",
    // "ready-projects",
    // "messages",
    // "favorites",
    "settings",
    "planner",
    "market",
    "equipment",
    "ai3d",
    "result"
  ]),
  provider: new Set(["provider", "provider-home", "market", "settings"]),
  admin: new Set([
    "admin",
    "customer-home",
    "projects",
    "tenders",
    "marketplace-all",
    // "ready-projects",
    // "messages",
    // "favorites",
    "settings",
    "planner",
    "market",
    "equipment",
    "ai3d",
    "result",
    "provider-home",
    "provider"
  ])
};

function byId(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const el = byId(id);
  if (el) el.textContent = value;
}

function showLogin(event, directLogin = false, reason = "") {
  if (event) event.preventDefault();
  const wantsLogova = window.location.pathname === "/logova";
  if (wantsLogova || directLogin) {
    openLoginCard(reason, wantsLogova ? "logova" : "login");
    return;
  }
  if (guestTrialCount >= guestTrialLimit && currentPlan?.project) {
    preferredAuthRole = "customer";
    enterGuestApp("result");
    showToast("Bepul sinov loyihalari limiti tugadi (3/3). Yuklab olish yoki yangisi uchun ro‘yxatdan o‘ting.");
    return;
  }
  byId("landingPage")?.classList.add("hidden");
  byId("app")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  chooseVisitorTrack("customer", true);
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

window.startFreshGuestSurvey = function startFreshGuestSurvey() {
  if (currentUser) {
    openPage("planner");
    return;
  }
  if (guestTrialCount >= guestTrialLimit) {
    requireRegisteredUser("Bepul sinov limiti tugadi (3/3). Yangi loyiha hisoblash va yuklab olish uchun ro‘yxatdan o‘ting.", currentActivePage || "result");
    return;
  }
  showLogin(null, false);
};

function openPartnerGate(event) {
  if (event) event.preventDefault();
  cancelTelegramAuth();
  preferredAuthRole = "provider";
  preferredPartnerType = "";
  pendingAuthReturnPage = "";
  byId("guestSurveyBox")?.classList.add("hidden");
  byId("tgStepForm")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  byId("authGateBanner")?.classList.add("hidden");
  byId("entryGate")?.classList.remove("hidden");
  byId("partnerTypeChooser")?.classList.remove("hidden");
  byId("landingPage")?.classList.add("hidden");
  byId("app")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function returnFromLoginForm() {
  if (preferredAuthRole === "provider") {
    openPartnerGate();
    return;
  }
  if (guestTrialUsed || currentUser) {
    backToLanding();
    return;
  }
  showLogin(null, false);
}

function showPartnerTypeChooser() {
  byId("partnerTypeChooser")?.classList.remove("hidden");
  byId("partnerTypeChooser")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function choosePartnerTrack(partnerType) {
  preferredAuthRole = "provider";
  preferredPartnerType = partnerType === "business" ? "business" : "master";
  openLoginCard("", "provider");
}

function backToEntryGate() {
  cancelTelegramAuth();
  preferredAuthRole = "customer";
  preferredPartnerType = "";
  pendingAuthReturnPage = "";
  byId("tgStepForm")?.classList.add("hidden");
  byId("guestSurveyBox")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  byId("authGateBanner")?.classList.add("hidden");
  byId("partnerTypeChooser")?.classList.add("hidden");
  byId("entryGate")?.classList.remove("hidden");
}

async function ensureAuthBotLink() {
  try {
    if (!cachedBotUsername) {
      const cfg = await fetch("/api/auth/config").then(r => r.json()).catch(() => ({}));
      if (cfg.botUsername) cachedBotUsername = cfg.botUsername;
    }
    const directBtn = byId("partnerBotDirectLink");
    if (directBtn && cachedBotUsername && preferredAuthRole === "provider") {
      const startParam = preferredPartnerType === "business" ? "partner_business" : "partner_master";
      directBtn.href = `https://t.me/${cachedBotUsername}?start=${startParam}`;
      directBtn.textContent = preferredPartnerType === "business"
        ? `🤖 @${cachedBotUsername} botida Biznes hamkor sifatida qo‘shilish →`
        : `🤖 @${cachedBotUsername} botida Usta sifatida qo‘shilish →`;
      directBtn.classList.remove("hidden");
    } else {
      directBtn?.classList.add("hidden");
    }
  } catch (_e) {}
}

function openLoginCard(reason = "", track = "login") {
  cancelTelegramAuth();
  byId("entryGate")?.classList.add("hidden");
  byId("guestSurveyBox")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  byId("tgStepForm")?.classList.remove("hidden");
  byId("phoneRequestStage")?.classList.remove("hidden");
  byId("phoneOtpPanel")?.classList.add("hidden");

  const banner = byId("authGateBanner");
  const isProvider = track === "provider";
  if (isProvider) preferredAuthRole = "provider";

  const bannerMsg = reason || (isProvider
    ? (preferredPartnerType === "business"
      ? "Biznes hamkor sifatida kirish (Material sotish va/yoki Texnika ijarasi). Telegram botda yoki telefon orqali kiring."
      : "Usta / Brigada sifatida kirish. Telegram botda bosqichma-bosqich ro‘yxatdan o‘tish eng oson yo‘l.")
    : "");
  if (banner) {
    if (bannerMsg) {
      banner.textContent = bannerMsg;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
      banner.textContent = "";
    }
  }

  ensureAuthBotLink();

  const backBtn = byId("backToGateBtn");
  if (backBtn) {
    backBtn.classList.toggle("hidden", window.location.pathname === "/logova");
  }
  const homeBackBtn = byId("regBackToHomeBtn");
  if (homeBackBtn) {
    homeBackBtn.textContent = pendingAuthReturnPage ? "← Natijaga / Kabinetga qaytish" : "← Bosh sahifaga qaytish";
  }

  byId("landingPage")?.classList.add("hidden");
  byId("app")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function chooseVisitorTrack(track, forceFresh = false) {
  if (track === "provider") {
    openLoginCard("", "provider");
    return;
  }

  preferredAuthRole = "customer";
  if (!forceFresh && guestTrialCount >= guestTrialLimit && currentPlan?.project) {
    enterGuestApp("result");
    showToast("Bepul sinov limiti tugadi (3/3). Yuklab olish yoki yangi hisob uchun ro‘yxatdan o‘ting.");
    return;
  }

  byId("entryGate")?.classList.add("hidden");
  byId("tgStepForm")?.classList.add("hidden");
  byId("guestSurveyBox")?.classList.remove("hidden");
  currentSurveyStep = 1;
  renderSurveyStep();
}

function pickSurveyOption(key, value, btnEl) {
  surveyAnswers[key] = value;
  const group = btnEl?.closest(".surveyChips");
  if (group) {
    group.querySelectorAll(".sChip").forEach(btn => btn.classList.remove("active"));
    btnEl.classList.add("active");
  }
  if (key === "area" && byId("surveyAreaCustom")) {
    byId("surveyAreaCustom").value = String(value);
  }
}

function renderSurveyStep() {
  for (let i = 1; i <= 4; i++) {
    byId(`surveyStep${i}`)?.classList.toggle("hidden", i !== currentSurveyStep);
  }
  setText("surveyStepBadge", `${currentSurveyStep} / 4`);
  const bar = byId("surveyProgressBar");
  if (bar) bar.style.width = `${currentSurveyStep * 25}%`;

  const prevBtn = byId("surveyPrevBtn");
  const nextBtn = byId("surveyNextBtn");
  if (prevBtn) prevBtn.textContent = currentSurveyStep === 1 ? "← Bosh sahifaga" : "← Ortga";
  if (nextBtn) nextBtn.textContent = currentSurveyStep === 4 ? "📊 AI smeta natijasini ko‘rish →" : "Keyingi →";
}

function prevSurveyStep() {
  if (currentSurveyStep <= 1) {
    backToLanding();
    return;
  }
  currentSurveyStep -= 1;
  renderSurveyStep();
}

function nextSurveyStep() {
  if (currentSurveyStep === 2) {
    const enteredArea = Number(byId("surveyAreaCustom")?.value || surveyAnswers.area || 0);
    if (!Number.isFinite(enteredArea) || enteredArea < 30 || enteredArea > 1500) {
      showToast("Iltimos, uy maydonini kiriting (30–1500 m²).", false);
      byId("surveyAreaCustom")?.focus();
      return;
    }
    surveyAnswers.area = enteredArea;
  }
  if (currentSurveyStep < 4) {
    currentSurveyStep += 1;
    renderSurveyStep();
    return;
  }
  surveyAnswers.budget = 0;
  finishGuestSurvey();
}

async function finishGuestSurvey() {
  const customArea = Number(byId("surveyAreaCustom")?.value || surveyAnswers.area);
  if (Number.isFinite(customArea) && customArea >= 30) {
    surveyAnswers.area = customArea;
  }
  surveyAnswers.budget = 0;
  const promptText = inputValue("surveyPromptInput").trim();
  const wallLabelMap = { brick: "Pishiq g‘isht", gazoblock: "Gazoblok", monolith: "Monolit" };
  surveyAnswers.prompt = promptText ||
    `${surveyAnswers.city} shahrida ${surveyAnswers.area} m², ${surveyAnswers.floors} qavatli ${surveyAnswers.style} uslubidagi uy (${wallLabelMap[surveyAnswers.wallType] || "g‘isht"}).`;

  guestCity = surveyAnswers.city || "Toshkent";
  const surveyFloors = Math.max(1, Number(surveyAnswers.floors || 2));
  const perFloorSurveyArea = Math.max(20, Math.round((Number(surveyAnswers.area || 160) / surveyFloors) * 10) / 10);
  const areaInput = byId("pTotalArea");
  if (areaInput) areaInput.value = String(surveyAnswers.area);
  if (byId("area")) byId("area").value = String(perFloorSurveyArea);
  if (byId("pFloors")) byId("pFloors").value = String(surveyAnswers.floors);
  if (byId("floors")) byId("floors").value = String(surveyAnswers.floors);
  if (byId("pStyle")) byId("pStyle").value = surveyAnswers.style;
  if (byId("style")) byId("style").value = surveyAnswers.style;
  if (byId("pWall")) byId("pWall").value = surveyAnswers.wallType;
  if (byId("wallType")) byId("wallType").value = surveyAnswers.wallType;
  if (byId("prompt")) byId("prompt").value = surveyAnswers.prompt;

  if (typeof window.setPlannerTotalArea === "function") window.setPlannerTotalArea(surveyAnswers.area);
  if (typeof window.setPlannerParam === "function") {
    window.setPlannerParam("floors", surveyAnswers.floors);
    window.setPlannerParam("style", surveyAnswers.style);
    window.setPlannerParam("wallType", surveyAnswers.wallType);
  }

  const specPatch = {
    totalArea: Number(surveyAnswers.area || 160),
    floors: Math.min(3, surveyFloors),
    promptText: surveyAnswers.prompt
  };
  // Clear stale 2D floorplan before generating the fresh survey geometry
  window.__imoraPlan2D = null;
  window.__imoraPlan2DSvg = "";
  try {
    localStorage.removeItem(STORAGE_PLAN_2D_KEY);
    localStorage.removeItem(STORAGE_PLAN_2D_SVG_KEY);
  } catch (_e) {}
  expectedSurvey2DSpec = { ...specPatch };

  const frame2d = byId("imora2dFrame");
  if (frame2d) {
    const lang = byId("studio2dLang")?.value || "uz";
    const url = new URL("/studio2d/", window.location.origin);
    url.searchParams.set("embed", "true");
    url.searchParams.set("lang", lang);
    url.searchParams.set("area", String(specPatch.totalArea));
    url.searchParams.set("floors", String(specPatch.floors));
    if (surveyAnswers.prompt) url.searchParams.set("prompt", surveyAnswers.prompt);
    frame2d.src = url.pathname + url.search;
    studio2DFrameReady = false;
  }
  postToStudio2D("IMORA_SET_SPEC", specPatch);
  if (surveyAnswers.prompt) postToStudio2D("IMORA_SET_PROMPT", surveyAnswers.prompt);

  // Clear previous plan output while computing fresh survey estimate
  currentPlan = null;
  window.__imoraExpectedFloors = surveyFloors;
  await enterGuestApp("result", { skipRenderExisting: true });
  // Re-assert user survey choices after any DOM/app initialization
  if (byId("pStyle")) byId("pStyle").value = surveyAnswers.style;
  if (byId("style")) byId("style").value = surveyAnswers.style;
  if (byId("pWall")) byId("pWall").value = surveyAnswers.wallType;
  if (byId("wallType")) byId("wallType").value = surveyAnswers.wallType;
  if (typeof window.setPlannerParam === "function") {
    window.setPlannerParam("floors", surveyAnswers.floors);
    window.setPlannerParam("style", surveyAnswers.style);
    window.setPlannerParam("wallType", surveyAnswers.wallType);
  }
  setAiLoadingState(true);
  await waitForFresh2DPlan(2800);
  await createPlan();
}

function requireRegisteredUser(reason = "Bu imkoniyatdan foydalanish uchun ro‘yxatdan o‘ting.", returnPage = "") {
  if (currentUser) return true;
  pendingAuthReturnPage = returnPage || currentActivePage || "result";
  preferredAuthRole = "customer";
  openLoginCard(reason, "gate");
  showToast(reason, false);
  return false;
}

function backToLanding() {
  cancelTelegramAuth();
  if (!currentUser && guestSessionActive && pendingAuthReturnPage) {
    byId("registerPage")?.classList.add("hidden");
    byId("app")?.classList.remove("hidden");
    openPage(pendingAuthReturnPage);
    pendingAuthReturnPage = "";
    return;
  }
  byId("registerPage")?.classList.add("hidden");
  byId("landingPage")?.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showAuthError(message) {
  const box = byId("tgAuthError");
  if (!box) return;
  if (!message) {
    box.classList.add("hidden");
    box.textContent = "";
    return;
  }
  box.textContent = message;
  box.classList.remove("hidden");
}

function cancelTelegramAuth() {
  if (telegramPollTimer) {
    clearInterval(telegramPollTimer);
    telegramPollTimer = null;
  }
  showAuthError("");
  byId("phoneOtpPanel")?.classList.add("hidden");
  byId("phoneOtpBotLinkRow")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  if (byId("entryGate")?.classList.contains("hidden") && byId("guestSurveyBox")?.classList.contains("hidden")) {
    byId("tgStepForm")?.classList.remove("hidden");
  byId("phoneRequestStage")?.classList.remove("hidden");
  byId("phoneOtpPanel")?.classList.add("hidden");
  }
  const startBtn = byId("tgStartBtn");
  if (startBtn) startBtn.disabled = false;
  const reqBtn = byId("requestOtpBtn");
  if (reqBtn) reqBtn.disabled = false;
  const verifyBtn = byId("verifyPhoneOtpBtn");
  if (verifyBtn) verifyBtn.disabled = false;
}

function resetPhoneOtp() {
  phoneOtpState = { phone: "", requestId: "" };
  showAuthError("");
  byId("phoneOtpPanel")?.classList.add("hidden");
  byId("phoneOtpBotLinkRow")?.classList.add("hidden");
  byId("phoneRequestStage")?.classList.remove("hidden");
  if (byId("phoneOtpCodeInput")) byId("phoneOtpCodeInput").value = "";
  byId("authPhoneInput")?.focus();
}

async function requestPhoneOtp() {
  showAuthError("");
  const rawPhone = inputValue("authPhoneInput").trim();
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 9) {
    showAuthError("Telefon raqamni to‘g‘ri kiriting (masalan: +998 90 123 45 67).");
    byId("authPhoneInput")?.focus();
    return;
  }

  const reqBtn = byId("requestOtpBtn");
  if (reqBtn) reqBtn.disabled = true;

  try {
    const response = await fetch("/api/auth/phone/request-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        phone: rawPhone,
        intendedRole: preferredAuthRole,
        partnerType: preferredPartnerType
      })
    });
    const data = await response.json();

    if (!response.ok || data.error) {
      showAuthError(data.error || "Kod yuborishda xatolik yuz berdi.");
      return;
    }

    phoneOtpState = {
      phone: data.phone || rawPhone,
      requestId: data.requestId || ""
    };
    if (byId("authPhoneInput") && data.phone) {
      byId("authPhoneInput").value = data.phone;
    }

    const panel = byId("phoneOtpPanel");
    const notice = byId("phoneOtpNotice");
    const botLinkRow = byId("phoneOtpBotLinkRow");
    const botLinkBtn = byId("phoneOtpBotLinkBtn");

    if (data.mode === "sent") {
      if (notice) {
        notice.textContent = `✅ 6 xonali tasdiqlash kodi @${data.botUsername} botiga avtomatik yuborildi! Telegramdan kodni olib kiriting.`;
      }
      botLinkRow?.classList.add("hidden");
    } else {
      if (notice) {
        notice.textContent = `📲 Bu raqam bilan birinchi marta kirilmoqda. Tugmani bosib @${data.botUsername} da «Start» -> «Raqamni tasdiqlash» ni bosing — kod darhol botga keladi:`;
      }
      if (botLinkBtn) {
        botLinkBtn.href = data.deepLink;
        botLinkBtn.textContent = `📲 @${data.botUsername} ni ochish va kod olish →`;
      }
      botLinkRow?.classList.remove("hidden");
    }

    byId("phoneRequestStage")?.classList.add("hidden");
    panel?.classList.remove("hidden");
    if (byId("phoneOtpCodeInput")) {
      byId("phoneOtpCodeInput").value = "";
      byId("phoneOtpCodeInput").focus();
    }
  } catch (_e) {
    showAuthError("Server bilan bog‘lanib bo‘lmadi.");
  } finally {
    if (reqBtn) reqBtn.disabled = false;
  }
}

async function verifyPhoneOtp() {
  showAuthError("");
  const code = inputValue("phoneOtpCodeInput").replace(/\D/g, "");
  const phone = inputValue("authPhoneInput").trim() || phoneOtpState.phone;
  if (!/^\d{6}$/.test(code)) {
    showAuthError("Telegram botdan kelgan 6 xonali kodni kiriting.");
    byId("phoneOtpCodeInput")?.focus();
    return;
  }

  const btn = byId("verifyPhoneOtpBtn");
  if (btn) btn.disabled = true;

  try {
    const response = await fetch("/api/auth/phone/verify-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        phone,
        code,
        requestId: phoneOtpState.requestId,
        intendedRole: preferredAuthRole,
        partnerType: preferredPartnerType
      })
    });
    const data = await response.json();
    if (!response.ok || data.error) {
      showAuthError(data.error || "Kod noto‘g‘ri yoki eskirgan.");
      return;
    }
    resetPhoneOtp();
    await handleAuthenticatedUser(data.user, data.token, data.partnerProfile || null);
  } catch (_e) {
    showAuthError("Kod tekshirishda xatolik.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function toggleOnboardPartnerType() {
  const roleVal = inputValue("onboardRole", "customer");
  byId("onboardPartnerTypeWrap")?.classList.toggle("hidden", roleVal !== "provider");
}

async function handleAuthenticatedUser(user, token, partnerProfile = null) {
  if (token) {
    authToken = token;
    localStorage.setItem(STORAGE_TOKEN_KEY, authToken);
  }
  currentUser = user;
  localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
  if (partnerProfile) {
    currentPartnerProfile = partnerProfile;
    localStorage.setItem("imora_partner_profile", JSON.stringify(currentPartnerProfile));
  }

  // If existing customer explicitly entered via "Hamkor bo'lish", upgrade/switch role so they never get stuck in customer panel
  if (preferredAuthRole === "provider" && currentUser.role === "customer" && !currentUser.isAdmin) {
    try {
      const switched = await requestJson("/api/auth/switch-role", {
        method: "POST",
        body: JSON.stringify({
          role: "provider",
          partnerType: preferredPartnerType || "master"
        })
      });
      if (switched.user) {
        currentUser = switched.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
      }
      if (switched.partnerProfile) {
        currentPartnerProfile = switched.partnerProfile;
        localStorage.setItem("imora_partner_profile", JSON.stringify(currentPartnerProfile));
      }
    } catch (_e) {}
  }

  if (!currentUser.profileCompleted && !currentUser.isAdmin) {
    byId("landingPage")?.classList.add("hidden");
    byId("app")?.classList.add("hidden");
    byId("registerPage")?.classList.remove("hidden");
    byId("entryGate")?.classList.add("hidden");
    byId("guestSurveyBox")?.classList.add("hidden");
    byId("tgStepForm")?.classList.add("hidden");
    byId("tgStepWait")?.classList.add("hidden");
    byId("tgStepOnboarding")?.classList.remove("hidden");
    if (byId("onboardName")) byId("onboardName").value = currentUser.name || "";
    if (byId("onboardPhone")) byId("onboardPhone").value = currentUser.phone || "";
    if (byId("onboardCity")) byId("onboardCity").value = currentUser.city || guestCity || "Toshkent";
    const defaultRole = preferredAuthRole === "provider" || currentUser.role === "provider" ? "provider" : "customer";
    if (byId("onboardRole")) byId("onboardRole").value = defaultRole;
    if (byId("onboardPartnerType") && preferredPartnerType) {
      byId("onboardPartnerType").value = preferredPartnerType;
    }
    toggleOnboardPartnerType();
    return;
  }

  await enterApp();
  showToast(`Xush kelibsiz, ${currentUser.name}!`);
}

async function completeOnboarding() {
  showAuthError("");
  const btn = byId("onboardSaveBtn");
  const name = inputValue("onboardName").trim();
  const phone = inputValue("onboardPhone").trim();
  const city = inputValue("onboardCity", "Toshkent");
  const role = inputValue("onboardRole", "customer");
  const partnerType = role === "provider" ? inputValue("onboardPartnerType", preferredPartnerType || "master") : "";

  if (!name) {
    showAuthError("Ismingizni kiriting.");
    return;
  }
  if (btn) btn.disabled = true;

  try {
    const data = await requestJson("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify({ name, phone, city, role, partnerType })
    });
    if (data.error) {
      showAuthError(data.error);
      if (btn) btn.disabled = false;
      return;
    }
    if (data.user) {
      currentUser = data.user;
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
    }
    if (data.partnerProfile) {
      currentPartnerProfile = data.partnerProfile;
      localStorage.setItem("imora_partner_profile", JSON.stringify(currentPartnerProfile));
    }
    await enterApp();
    showToast(`Xush kelibsiz, ${currentUser.name}!`);
  } catch (_e) {
    showAuthError("Profilni saqlashda xatolik.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function startTelegramAuth() {
  showAuthError("");
  const startBtn = byId("tgStartBtn");
  if (startBtn) startBtn.disabled = true;

  try {
    const response = await fetch("/api/auth/telegram/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        intendedRole: preferredAuthRole,
        partnerType: preferredPartnerType
      })
    });
    const data = await response.json();

    if (!response.ok || data.error) {
      showAuthError(data.error || "Telegram kirishni boshlashda xatolik.");
      if (startBtn) startBtn.disabled = false;
      return;
    }

    const linkBtn = byId("tgDeepLinkBtn");
    if (linkBtn) {
      linkBtn.href = data.deepLink;
      linkBtn.textContent = `@${data.botUsername} orqali ochish →`;
    }
    setText("tgWaitShortCode", data.shortCode || "------");
    setText("tgPollStatus", "Telegramda tasdiqlash kutilmoqda...");
    byId("tgStepForm")?.classList.add("hidden");
    byId("tgStepWait")?.classList.remove("hidden");

    if (telegramPollTimer) clearInterval(telegramPollTimer);
    telegramPollTimer = setInterval(() => pollTelegramStatus(data.code), 2000);
  } catch (_error) {
    showAuthError("Server bilan bog‘lanib bo‘lmadi.");
    if (startBtn) startBtn.disabled = false;
  }
}

async function pollTelegramStatus(code) {
  try {
    const response = await fetch(`/api/auth/telegram/status?code=${encodeURIComponent(code)}`, {
      credentials: "same-origin"
    });
    const data = await response.json();

    if (data.status === "blocked") {
      clearInterval(telegramPollTimer);
      telegramPollTimer = null;
      cancelTelegramAuth();
      showAuthError(data.error || "Hisobingiz administrator tomonidan cheklangan.");
      return;
    }

    if (data.status === "verified" && data.user) {
      clearInterval(telegramPollTimer);
      telegramPollTimer = null;
      await handleAuthenticatedUser(data.user, data.token || "", data.partnerProfile || null);
      return;
    }

    if (data.status === "expired" || data.status === "not_found") {
      clearInterval(telegramPollTimer);
      telegramPollTimer = null;
      cancelTelegramAuth();
      showAuthError("Tasdiqlash vaqti tugadi. Qaytadan urinib ko‘ring.");
    }
  } catch (_err) {}
}

function inputValue(id, fallback = "") {
  return byId(id)?.value ?? fallback;
}

function inputNumber(id, fallback = 0) {
  const value = Number(inputValue(id, fallback));
  return Number.isFinite(value) ? value : fallback;
}

function money(value) {
  return `${Math.round(value).toLocaleString("uz-UZ")} so‘m`;
}

function compactMillion(value) {
  return `${Math.round(value / 1000000)} mln`;
}

function currentUserLabel() {
  if (!currentUser) return "";
  const handle = currentUser.telegramUsername ? `@${currentUser.telegramUsername}` : currentUser.phone || "";
  const roleLabel = currentUser.isAdmin ? "Logova" : (currentUser.role === "provider" ? "E’lon beruvchi" : "Uy quruvchi");
  const premLabel = currentUser.isPremium ? "💎 Premium" : "";
  return [currentUser.name, handle, currentUser.city, roleLabel, premLabel]
    .filter(Boolean)
    .join(" · ");
}

let managerContactInfo = { telegram: "nazarov_df", phone: "+998338988017" };

function syncUserProjectLimit(limitInfo, managerInfo) {
  if (managerInfo && (managerInfo.telegram || managerInfo.phone)) {
    managerContactInfo = {
      telegram: String(managerInfo.telegram || "nazarov_df").replace(/^@/, ""),
      phone: String(managerInfo.phone || "+998338988017")
    };
  }
  if (currentUser && limitInfo && typeof limitInfo === "object") {
    currentUser.projectLimit = limitInfo;
    currentUser.isPremium = Boolean(limitInfo.isPremium ?? currentUser.isPremium);
    try {
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
    } catch (_e) {}
  }
  updateProjectLimitUI();
}

function getEffectiveProjectLimit() {
  if (!currentUser) return null;
  const info = currentUser.projectLimit || {};
  const isUnlimited = Boolean(currentUser.isAdmin || currentUser.isPremium || info.isUnlimited);
  const limit = Number(info.limit || 5);
  const used = Number.isFinite(Number(info.used)) ? Number(info.used) : 0;
  const remaining = isUnlimited ? null : Math.max(0, limit - used);
  return { limit, used, remaining, isPremium: Boolean(currentUser.isPremium || info.isPremium), isUnlimited };
}

function isMonthlyProjectLimitReached() {
  const info = getEffectiveProjectLimit();
  return Boolean(info && !info.isUnlimited && info.used >= info.limit);
}

function updateProjectLimitUI() {
  const info = getEffectiveProjectLimit();
  const homeBadge = byId("homeProjectLimitBadge");
  const projBadge = byId("projectsLimitBadge");
  const setBadge = byId("settingsPlanBadge");
  const setDesc = byId("settingsPlanDesc");
  const setBtn = byId("settingsPremiumBtn");

  if (!info) {
    homeBadge?.classList.add("hidden");
    projBadge?.classList.add("hidden");
    return;
  }

  const labelText = info.isUnlimited
    ? (currentUser?.isAdmin ? "🛡 Logova · Cheksiz" : "💎 Premium · Cheksiz loyiha")
    : `Oylik limit: ${info.used} / ${info.limit} ta loyiha`;
  const badgeCls = info.isUnlimited
    ? "badge premiumPill"
    : (info.used >= info.limit ? "badge limitWarn" : "badge");

  if (homeBadge) {
    homeBadge.textContent = labelText;
    homeBadge.className = badgeCls;
  }
  if (projBadge) {
    projBadge.textContent = labelText;
    projBadge.className = badgeCls;
  }
  if (setBadge) {
    setBadge.textContent = info.isUnlimited ? "Tarif: 💎 IMORA Premium (Cheksiz)" : `Tarif: Bepul (${info.used} / ${info.limit} loyiha)`;
    setBadge.className = info.isUnlimited ? "badge premiumPill" : "badge";
  }
  if (setDesc) {
    setDesc.textContent = info.isUnlimited
      ? `Hisobingizda cheksiz loyiha yaratish imkoniyati yoqilgan (ushbu oyda ${info.used} ta loyiha yaratilgan).`
      : `Ushbu oyda ${info.used} / ${info.limit} ta bepul loyiha ishlatdingiz. Qolgani: ${info.remaining} ta. Cheksiz loyiha uchun menejer orqali Premium oling.`;
  }
  if (setBtn) {
    setBtn.classList.toggle("hidden", info.isUnlimited);
  }
  setText("userMini", currentUserLabel());
}

function startNewProjectOrLimit() {
  if (isMonthlyProjectLimitReached()) {
    openPremiumLimitModal(false);
    return;
  }
  openPage("planner");
}

function openPremiumLimitModal(showManagerImmediately = false) {
  const modal = byId("premiumLimitModal");
  if (!modal) return;
  const info = getEffectiveProjectLimit();
  const badge = byId("premiumModalBadge");
  if (badge && info) {
    badge.textContent = `Oylik limit · ${info.used} / ${info.limit}`;
  }
  const tgLink = byId("premiumMgrTgLink");
  if (tgLink) {
    const tg = managerContactInfo.telegram || "nazarov_df";
    tgLink.href = `https://t.me/${encodeURIComponent(tg)}`;
    tgLink.textContent = `✈️ Telegram (@${tg})`;
  }
  const phLink = byId("premiumMgrPhoneLink");
  if (phLink) {
    const ph = managerContactInfo.phone || "+998338988017";
    phLink.href = `tel:${ph.replace(/\s+/g, "")}`;
    phLink.textContent = `📞 ${ph}`;
  }
  const reqBtn = byId("premiumReqBtn");
  if (reqBtn) {
    reqBtn.disabled = false;
    reqBtn.textContent = "📲 Menejerga so‘rov yuborish";
  }
  byId("premiumManagerBox")?.classList.toggle("hidden", !showManagerImmediately);
  byId("premiumPrimaryActions")?.classList.toggle("hidden", Boolean(showManagerImmediately));
  modal.classList.remove("hidden");
}

function revealPremiumManagerContact() {
  byId("premiumManagerBox")?.classList.remove("hidden");
  byId("premiumPrimaryActions")?.classList.add("hidden");
}

function closePremiumLimitModal() {
  byId("premiumLimitModal")?.classList.add("hidden");
}

async function sendPremiumRequestToManager() {
  if (!currentUser) {
    closePremiumLimitModal();
    requireRegisteredUser("Menejerga so‘rov yuborish uchun tizimga kiring.", "customer-home");
    return;
  }
  const btn = byId("premiumReqBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Yuborilmoqda...";
  }
  try {
    const data = await postJson("/api/premium/request", {});
    if (data.error) {
      showToast(data.error, false);
      if (btn) {
        btn.disabled = false;
        btn.textContent = "📲 Menejerga so‘rov yuborish";
      }
      return;
    }
    if (data.managerContact || data.projectLimit) {
      syncUserProjectLimit(data.projectLimit, data.managerContact);
    }
    showToast(data.message || "So‘rovingiz menejerga yuborildi!");
    if (btn) {
      btn.textContent = "✅ So‘rov menejerga yuborildi";
    }
  } catch (_e) {
    showToast("Tarmoq xatoligi. Qayta urinib ko‘ring.", false);
    if (btn) {
      btn.disabled = false;
      btn.textContent = "📲 Menejerga so‘rov yuborish";
    }
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[char]);
}

function sanitizeSvgMarkup(svg) {
  const raw = String(svg || "");
  if (!raw || !raw.includes("<svg")) return "";
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function statusClass(score) {
  if (score >= 90) return "ok";
  if (score >= 75) return "warn";
  return "bad";
}

function statusText(score) {
  if (score >= 90) return "Ishonchli";
  if (score >= 75) return "O‘rtacha";
  return "Tekshirish kerak";
}

async function loadUserWorkspaceData() {
  if (!currentUser) return;
  try {
    const [projRes, favRes] = await Promise.all([
      fetch("/api/projects", { headers: authHeaders(), credentials: "same-origin" }),
      fetch("/api/favorites", { headers: authHeaders(), credentials: "same-origin" })
    ]);
    if (projRes.ok) {
      const projData = await projRes.json();
      if (Array.isArray(projData.projects)) {
        savedProjects = dedupeSavedProjects(projData.projects);
        localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects));
      }
      if (projData.projectLimit || projData.managerContact) {
        syncUserProjectLimit(projData.projectLimit, projData.managerContact);
      }
    }
    if (favRes.ok) {
      const favData = await favRes.json();
      if (Array.isArray(favData.favoriteIds)) {
        favoriteListingIds = favData.favoriteIds;
        localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(favoriteListingIds));
      }
    }
  } catch (_e) {}
}

let activeProviderTab = "listings";
let providerDataFetchedAt = 0;
let pageHistory = [];
let providerTabHistory = [];
let sessionKeepaliveTimer = null;
let sessionClockTimer = null;

function getSessionMeta() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_SESSION_META_KEY) || "null");
  } catch (_e) {
    return null;
  }
}

function recordSessionMeta(expiresAt) {
  const existing = getSessionMeta();
  const now = Date.now();
  const next = {
    startedAt: existing?.startedAt || now,
    lastKeepaliveAt: now,
    expiresAt: expiresAt || existing?.expiresAt || new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString()
  };
  try {
    localStorage.setItem(STORAGE_SESSION_META_KEY, JSON.stringify(next));
  } catch (_e) {}
  updateSessionTimersUi();
}

function updateSessionTimersUi() {
  const badge = byId("sessionTimerBadge");
  const details = byId("settingsSessionDetails");
  if (!currentUser) {
    badge?.classList.add("hidden");
    return;
  }
  const meta = getSessionMeta() || { startedAt: Date.now(), expiresAt: new Date(Date.now() + 365 * 86400000).toISOString() };
  const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(meta.startedAt || Date.now())) / 1000));
  const hrs = Math.floor(elapsedSec / 3600);
  const mins = Math.floor((elapsedSec % 3600) / 60);
  const secs = elapsedSec % 60;
  const pad = n => String(n).padStart(2, "0");
  const clock = hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  const daysLeft = Math.max(1, Math.ceil((new Date(meta.expiresAt).getTime() - Date.now()) / 86400000));

  if (badge) {
    badge.classList.add("hidden");
  }
  if (details) {
    details.textContent = `Faol seans vaqti: ${clock} · Muddati: ${daysLeft} kun (har 5 daqiqada avtomatik uzaytiriladi, «Chiqish» bosilmaguncha tizimdan chiqmaydi).`;
  }
}

async function pingSessionKeepalive(silent = true) {
  if (!currentUser) return;
  try {
    const res = await fetch("/api/auth/keepalive", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      credentials: "same-origin",
      body: "{}"
    });
    if (res.ok) {
      const data = await res.json();
      if (data.user) {
        currentUser = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
        syncUserProjectLimit(data.projectLimit || data.user.projectLimit, data.managerContact);
      }
      recordSessionMeta(data.sessionExpiresAt);
      if (!silent) showToast("Seans yana 365 kunga uzaytirildi.");
    }
  } catch (_e) {}
}

window.refreshSessionNow = function refreshSessionNow() {
  pingSessionKeepalive(false);
};

function startSessionKeepaliveTimers() {
  if (!currentUser) return;
  recordSessionMeta();
  if (!sessionClockTimer) {
    sessionClockTimer = setInterval(updateSessionTimersUi, 1000);
  }
  if (!sessionKeepaliveTimer) {
    sessionKeepaliveTimer = setInterval(() => pingSessionKeepalive(true), 5 * 60 * 1000);
  }
}

function stopSessionKeepaliveTimers() {
  if (sessionClockTimer) {
    clearInterval(sessionClockTimer);
    sessionClockTimer = null;
  }
  if (sessionKeepaliveTimer) {
    clearInterval(sessionKeepaliveTimer);
    sessionKeepaliveTimer = null;
  }
  byId("sessionTimerBadge")?.classList.add("hidden");
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && currentUser) {
    const meta = getSessionMeta();
    if (!meta || Date.now() - Number(meta.lastKeepaliveAt || 0) > 2 * 60 * 1000) {
      pingSessionKeepalive(true);
    }
  }
});

function updateSwitchRoleButton() {
  const btn = byId("switchRoleBtn");
  btn?.classList.add("hidden");
}

async function toggleWorkspaceRole() {
  showToast("Ro‘yxatdan o‘tishdagi profilingiz o‘zgarmaydi.", false);
}

let marketplaceCatalogPending = null;
async function loadMarketplaceCatalog() {
  if (marketplaceCatalog.categories?.length) return marketplaceCatalog;
  if (!marketplaceCatalogPending) marketplaceCatalogPending = (async () => {
    try {
      const res = await fetch("/api/marketplace/catalog", { credentials: "same-origin" });
      const data = await res.json();
      if (res.ok && Array.isArray(data.categories)) marketplaceCatalog = data;
    } catch (_e) {}
    return marketplaceCatalog;
  })().finally(() => { marketplaceCatalogPending = null; });
  return marketplaceCatalogPending;
}

function adaptProviderSidebarAndTabs() {
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile;
  const pType = p?.partnerType === "business" ? "business" : "master";
  const isBrigade = pType === "master" && p?.masterKind === "brigade";

  setText("providerSideBadge", pType === "business" ? "BIZNES" : "USTA");
  setText("partnerCabinetBadge", pType === "business" ? "Biznes Hamkor Kabineti" : "Usta Kabineti");
  setText(
    "partnerCabinetHeading",
    p?.displayName
      ? `${p.displayName} — ${pType === "business" ? "Biznes boshqaruvi" : (isBrigade ? "Brigada kabineti" : "Usta kabineti")}`
      : (pType === "business" ? "Biznes Hamkor Kabineti" : "Usta Kabineti")
  );
  byId("providerTgLinkedPill")?.classList.toggle("hidden", !p?.telegramLinked);

  const masterOnlyTabs = new Set(["portfolio"]);
  const businessOnlyTabs = new Set(["products"]);
  const brigadeOnlyTabs = new Set(["team"]);

  document.querySelectorAll("#providerSidebar [data-pvnav]").forEach(el => {
    const tab = el.dataset.pvnav;
    let visible = true;
    if (masterOnlyTabs.has(tab)) visible = pType === "master";
    if (businessOnlyTabs.has(tab)) visible = pType === "business";
    if (brigadeOnlyTabs.has(tab)) visible = isBrigade;
    el.classList.toggle("hidden", !visible);
  });

  const listingsBtnLabel = pType === "master" ? "Xizmatlarim" : "Mening e’lonlarim";
  document.querySelectorAll("[data-pvnav='listings']").forEach(el => {
    const lbl = el.querySelector(".sideLabel");
    if (lbl) lbl.textContent = listingsBtnLabel;
    else el.textContent = listingsBtnLabel;
    el.title = listingsBtnLabel;
  });
  document.querySelectorAll("[data-pvnav='profile']").forEach(el => {
    const lbl = el.querySelector(".sideLabel");
    if (lbl) lbl.textContent = "Sozlamalar";
    else el.textContent = "Sozlamalar";
    el.title = "Sozlamalar";
  });

  // Form mode selector: hidden for Usta (only service), 2 options on 1 row for Biznes (product / rental)
  const kindRow = byId("listingKindChooserRow");
  if (kindRow) {
    kindRow.classList.toggle("hidden", pType !== "business");
    kindRow.querySelectorAll("[data-lkind]").forEach(btn => {
      btn.classList.toggle("hidden", pType === "business" && btn.dataset.lkind === "service");
    });
  }

  const addGroup = byId("partnerPrimaryAddGroup");
  if (addGroup) {
    addGroup.innerHTML = pType === "business"
      ? `<button type="button" class="btn small" onclick="openPartnerCreateModal('product')">+ Material sotish</button>
         <button type="button" class="btn ghost small" onclick="openPartnerCreateModal('rental')">+ Texnika ijarasi</button>`
      : `<button type="button" class="btn small" onclick="openPartnerCreateModal('service')">+ Xizmat qo‘shish</button>`;
  }
}

function prefillProviderFormDefaults() {
  if (typeof syncListingCatalogOptions === "function") syncListingCatalogOptions();
  if (!currentUser) return;
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile;
  if (byId("listingBusiness") && !byId("listingBusiness").value.trim()) {
    byId("listingBusiness").value = p?.displayName || currentUser.name || "";
  }
  if (byId("listingPhone") && !byId("listingPhone").value.trim()) {
    byId("listingPhone").value = p?.phone || currentUser.phone || "";
  }
  if (byId("listingCity") && (p?.city || currentUser.city)) {
    const cityVal = p?.city || currentUser.city;
    const cityOpt = Array.from(byId("listingCity").options || []).find(o => o.value === cityVal || o.text === cityVal);
    if (cityOpt) byId("listingCity").value = cityOpt.value;
  }
}

function openProviderTab(tabName = "overview", options = {}) {
  closeMobileSidebar();
  let panelTarget = tabName;
  if (tabName === "products") {
    setListingFormKind("product");
    panelTarget = "listings";
  } else if (tabName === "rentals") {
    setListingFormKind("rental");
    panelTarget = "listings";
  }
  const validPanels = new Set(["overview", "profile", "listings", "team", "portfolio", "stats"]);
  const nextPanel = validPanels.has(panelTarget) ? panelTarget : "overview";
  if (!options.fromBack && currentActivePage === "provider" && activeProviderTab && activeProviderTab !== tabName) {
    providerTabHistory.push(activeProviderTab);
    if (providerTabHistory.length > 20) providerTabHistory.shift();
  }
  activeProviderTab = tabName;
  try { sessionStorage.setItem("imora_active_pvtab", tabName); } catch (_e) {}
  if (currentActivePage !== "provider" && canOpenPage("provider")) {
    openPage("provider", { fromBack: options.fromBack });
  }
  document.querySelectorAll(".pvTab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pvtab === tabName);
  });
  document.querySelectorAll(".pvTabPanel").forEach(panel => {
    panel.classList.toggle("hidden", panel.id !== `pvtab-${nextPanel}`);
  });
  document.querySelectorAll("#providerSidebar [data-pvnav]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pvnav === tabName);
  });
  if (nextPanel === "listings") {
    const kind = tabName === "products" ? "product" : (tabName === "rentals" ? "rental" : (currentPartnerProfile?.partnerType === "business" ? inputValue("listingKindInput", "product") : "service"));
    if (!editingListingId) setListingFormKind(kind);
    renderPartnerOwnCards(tabName === "products" ? "product" : (tabName === "rentals" ? "rental" : ""));
  }
  if (nextPanel === "profile") renderPartnerProfileForm();
  if (nextPanel === "team") renderPartnerTeamList();
  if (nextPanel === "portfolio") renderBuilderPhotoGrid();
  if (nextPanel === "stats") renderPartnerStatsTable();
}

function goBackProvider() {
  if (currentActivePage !== "provider") {
    goBackWorkspace();
    return;
  }
  if (providerTabHistory.length > 0) {
    const prevTab = providerTabHistory.pop();
    openProviderTab(prevTab, { fromBack: true });
    return;
  }
  if (activeProviderTab !== "overview") {
    openProviderTab("overview", { fromBack: true });
    return;
  }
  openPage("marketplace-all");
}

function goBackWorkspace() {
  while (pageHistory.length > 0) {
    const prevPage = pageHistory.pop();
    if (prevPage && prevPage !== currentActivePage && canOpenPage(prevPage)) {
      openPage(prevPage, { fromBack: true });
      return;
    }
  }
  openHome();
}

function updateProviderKpis() {
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile;
  const stats = partnerDashboardState.stats || {};
  const isBiz = p?.partnerType === "business";

  if (isBiz) {
    setText("pkpiLabel1", "Faol mahsulotlar");
    setText("provKpi1", String(stats.activeProducts || 0));
    setText("pkpiLabel2", "Faol texnikalar");
    setText("provKpi2", String(stats.activeRentals || 0));
    setText("pkpiLabel3", "Tekshiruvdagi e’lonlar");
    setText("provKpi3", String(stats.pendingCount || 0));
    setText("pkpiLabel4", "Ko‘rishlar soni");
    setText("provKpi4", String(stats.totalViews || 0));
  } else {
    setText("pkpiLabel1", "Faol xizmatlarim");
    setText("provKpi1", String(stats.activeServices || 0));
    setText("pkpiLabel2", "Tekshiruvdagi e’lonlar");
    setText("provKpi2", String(stats.pendingCount || 0));
    setText("pkpiLabel3", "E’lon ko‘rishlari");
    setText("provKpi3", String(stats.totalViews || 0));
    setText("pkpiLabel4", "Qaytarilgan / Izohlar");
    setText("provKpi4", String(stats.rejectedCount || 0));
  }
}

async function loadPartnerDashboard() {
  if (typeof loadServiceInbox === 'function') loadServiceInbox();
  if (!currentUser) return;
  providerDataFetchedAt = Date.now();
  try {
    const [data] = await Promise.all([
      requestJson("/api/partner/dashboard"),
      loadMarketplaceCatalog()
    ]);
    if (data && !data.error) {
      partnerDashboardState = data;
      if (data.partnerProfile) {
        currentPartnerProfile = data.partnerProfile;
        builderDraftPhotos = Array.isArray(data.partnerProfile.portfolioPhotos)
          ? data.partnerProfile.portfolioPhotos.slice(0, 6)
          : [];
        localStorage.setItem("imora_partner_profile", JSON.stringify(currentPartnerProfile));
      }
      currentOwnListings = Array.isArray(data.listings) ? data.listings : [];
      currentOrders = Array.isArray(data.orders) ? data.orders : [];
      adaptProviderSidebarAndTabs();
      updateProviderKpis();
      renderPartnerModNotes();
      renderPartnerListingsTable();
      renderPartnerOwnCards();
      renderPartnerProfileForm();
      renderPartnerTeamList();
      renderBuilderPhotoGrid();
      renderPartnerStatsTable();
      renderProviderOrders();
    }
  } catch (_e) {}
}

async function loadProviderDashboard() {
  return loadPartnerDashboard();
}

async function refreshProviderDashboard() {
  await loadPartnerDashboard();
  showToast("Kabinet ma’lumotlari yangilandi.");
}

async function enterGuestApp(initialPage = "customer-home", options = {}) {
  guestSessionActive = true;
  byId("landingPage")?.classList.add("hidden");
  byId("registerPage")?.classList.add("hidden");
  byId("app")?.classList.remove("hidden");
  const left = Math.max(0, guestTrialLimit - guestTrialCount);
  setText("userMini", `Mehmon (${guestCity}) · ${left} ta sinov qoldi`);
  const bannerSub = byId("guestTrialBannerSub");
  if (bannerSub) {
    bannerSub.textContent = left > 0
      ? `AI smeta, 3D model va bozordan foydalanishingiz mumkin (cookie bo‘yicha yana ${left} ta bepul sinov qoldi). Yuklab olish va sotuvchi raqamlari kirishdan keyin ochiladi.`
      : `Bepul sinov limiti tugadi (${guestTrialCount}/${guestTrialLimit}). Yangi smeta va yuklab olish uchun ro‘yxatdan o‘ting.`;
  }
  setText("authActionBtn", "Kirish / Ro‘yxat");
  byId("adminNavBtn")?.classList.add("hidden");
  byId("adminSideBtn")?.classList.add("hidden");
  byId("guestTrialBanner")?.classList.remove("hidden");
  byId("customerSidebar")?.classList.remove("hidden");
  byId("providerSidebar")?.classList.add("hidden");
  document.querySelector(".appLayout")?.classList.remove("providerMode");
  updateSwitchRoleButton();

  setRoleMode("customer");
  if (!options.skipRenderExisting && currentPlan?.project) {
    renderResult(currentPlan);
  }
  openPage(initialPage);
}

function handleTopAuthAction() {
  if (currentUser) {
    logout();
    return;
  }
  requireRegisteredUser("Barcha imkoniyatlarni ochish va hisobingizni saqlash uchun ro‘yxatdan o‘ting.", currentActivePage);
}

async function enterApp() {
  if (!currentUser) return;
  guestSessionActive = false;
  startSessionKeepaliveTimers();

  byId("landingPage")?.classList.add("hidden");
  byId("registerPage")?.classList.add("hidden");
  byId("app")?.classList.remove("hidden");
  setText("userMini", currentUserLabel());
  setText("authActionBtn", "Chiqish");
  byId("adminNavBtn")?.classList.toggle("hidden", !currentUser.isAdmin);
  byId("adminSideBtn")?.classList.toggle("hidden", !currentUser.isAdmin);
  byId("guestTrialBanner")?.classList.add("hidden");

  const isProviderOnly = currentUser.role === "provider" && !currentUser.isAdmin;
  byId("customerSidebar")?.classList.toggle("hidden", isProviderOnly);
  byId("providerSidebar")?.classList.toggle("hidden", !isProviderOnly);
  document.querySelector(".appLayout")?.classList.remove("providerMode");
  updateSwitchRoleButton();
  fillSettingsForm();

  setRoleMode(currentUser.role || "customer");

  if (isProviderOnly) {
    adaptProviderSidebarAndTabs();
    prefillProviderFormDefaults();
    if (window.innerWidth > 1050) {
      document.querySelector(".appLayout")?.classList.add("sidebarCollapsed");
    }
    const savedPvTab = (() => { try { return sessionStorage.getItem("imora_active_pvtab") || ""; } catch (_e) { return ""; } })();
    const targetPvTab = savedPvTab || (activeProviderTab === "listings" ? "overview" : (activeProviderTab || "overview"));
    openProviderTab(targetPvTab);
    localStorage.removeItem(STORAGE_GUEST_PLAN_KEY);
    loadPartnerDashboard();
    return;
  }

  // Open target/saved page immediately, load customer data in parallel
  const returnTarget = pendingAuthReturnPage;
  pendingAuthReturnPage = "";
  const savedPage = (() => { try { return sessionStorage.getItem("imora_active_page") || ""; } catch (_e) { return ""; } })();
  if (returnTarget && canOpenPage(returnTarget)) {
    openPage(returnTarget);
  } else if (savedPage && savedPage !== "landing" && canOpenPage(savedPage)) {
    if (savedPage === "result") {
      if (!currentPlan?.project) {
        try {
          const cachedPlan = JSON.parse(sessionStorage.getItem("imora_current_plan") || "null");
          if (cachedPlan?.project) currentPlan = cachedPlan;
        } catch (_e) {}
      }
      if (currentPlan?.project) {
        if (currentPlan.plan2d) {
          window.__imoraPlan2D = currentPlan.plan2d;
          window.__imoraPlan2DSvg = currentPlan.plan2dSvg || "";
        }
        openPage("result");
        renderResult(currentPlan);
      } else {
        openPage("projects");
      }
    } else {
      openPage(savedPage);
    }
  } else {
    openHome();
  }

  const workspaceTask = loadUserWorkspaceData();
  if (currentUser.isAdmin) {
    loadMyBuilderProfile();
    loadTendersData();
  }

  await workspaceTask;
  if (currentActivePage === "customer-home") renderHomeProjects();
  if (currentActivePage === "projects") renderSavedProjects();
  if (currentActivePage === "favorites") renderFavorites();

  // Persist guest trial plan seamlessly into the newly authenticated user's account
  const guestPlanJson = localStorage.getItem(STORAGE_GUEST_PLAN_KEY);
  if (guestPlanJson) {
    localStorage.removeItem(STORAGE_GUEST_PLAN_KEY);
    try {
      const parsedGuestPlan = JSON.parse(guestPlanJson);
      if (parsedGuestPlan?.project) {
        currentPlan = parsedGuestPlan;
        await saveProjectSnapshot(parsedGuestPlan);
        if (parsedGuestPlan.suppliers?.some(s => s.phoneLocked) || parsedGuestPlan.masters?.some(m => m.phoneLocked)) {
          const freshPlan = await fetchPlan().catch(() => null);
          if (freshPlan && !freshPlan.error) {
            currentPlan = freshPlan;
            renderResult(freshPlan);
          }
        }
      }
    } catch (_e) {}
  }
}

async function init() {
  const wantsLogova = window.location.pathname === "/logova";
  const hadCachedUser = Boolean(currentUser && currentUser.id);

  // Render cached workspace synchronously before /api/auth/me network roundtrip
  if (hadCachedUser && (currentUser.profileCompleted || currentUser.isAdmin)) {
    byId("landingPage")?.classList.add("hidden");
    byId("registerPage")?.classList.add("hidden");
    byId("app")?.classList.remove("hidden");
    setText("userMini", currentUserLabel());
    setText("authActionBtn", "Chiqish");
    byId("adminNavBtn")?.classList.toggle("hidden", !currentUser.isAdmin);
    byId("adminSideBtn")?.classList.toggle("hidden", !currentUser.isAdmin);
    const isProvOnly = currentUser.role === "provider" && !currentUser.isAdmin;
    byId("customerSidebar")?.classList.toggle("hidden", isProvOnly);
    byId("providerSidebar")?.classList.toggle("hidden", !isProvOnly);
    const sp = (() => { try { return sessionStorage.getItem("imora_active_page") || ""; } catch (_e) { return ""; } })();
    if (!isProvOnly && sp && sp !== "landing" && canOpenPage(sp)) {
      if (sp === "result") {
        try {
          const cp = JSON.parse(sessionStorage.getItem("imora_current_plan") || "null");
          if (cp?.project) {
            currentPlan = cp;
            if (cp.plan2d) {
              window.__imoraPlan2D = cp.plan2d;
              window.__imoraPlan2DSvg = cp.plan2dSvg || "";
            }
            openPage("result");
            renderResult(cp);
          }
        } catch (_e) {}
      } else {
        openPage(sp);
      }
    } else if (!isProvOnly) {
      renderHomeProjects();
    }
  }

  try {
    let response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.status === 401 && authToken) {
      response = await fetch("/api/auth/me", { headers: authHeaders(), credentials: "same-origin" });
    }
    if (response.ok) {
      const data = await response.json();
      if (data.user) {
        // /auth/me refreshes the HttpOnly session cookie after successful validation.
        authToken = "";
        localStorage.removeItem(STORAGE_TOKEN_KEY);
        currentUser = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
        syncUserProjectLimit(data.projectLimit || data.user.projectLimit, data.managerContact);
        if (data.partnerProfile) {
          currentPartnerProfile = data.partnerProfile;
          localStorage.setItem("imora_partner_profile", JSON.stringify(currentPartnerProfile));
        }
        recordSessionMeta(data.sessionExpiresAt);
        setText("userMini", currentUserLabel());
        updateSwitchRoleButton();
        if (currentUser.profileCompleted || currentUser.isAdmin) {
          await enterApp();
        } else {
          await handleAuthenticatedUser(currentUser, "", data.partnerProfile || null);
        }
        if (wantsLogova && data.user.isAdmin) openAdminPanel();
        return;
      }
    }
    // Only sign out if server explicitly rejects token/cookie (401/403)
    if (response.status === 401 || response.status === 403) {
      try {
        const guestMeta = await response.json();
        if (typeof guestMeta.guestTrialCount === "number") {
          guestTrialCount = guestMeta.guestTrialCount;
          guestTrialLimit = guestMeta.guestTrialLimit || 3;
          guestTrialUsed = guestTrialCount >= guestTrialLimit;
          localStorage.setItem("imora_guest_trial_count", String(guestTrialCount));
          if (guestTrialUsed) localStorage.setItem(STORAGE_GUEST_TRIAL_KEY, "1");
          else localStorage.removeItem(STORAGE_GUEST_TRIAL_KEY);
        }
      } catch (_e) {}
    }
    if (response.status !== 401 && response.status !== 403) {
      return;
    }
  } catch (_e) {
    if (hadCachedUser) {
      showToast("Sessiyani tekshirib bo‘lmadi. Internetni tekshirib sahifani yangilang.", false);
      return;
    }
  }

  stopSessionKeepaliveTimers();
  currentUser = null;
  authToken = "";
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_SESSION_META_KEY);
  if (wantsLogova || hadCachedUser) showLogin();
}

async function logout() {
  stopSessionKeepaliveTimers();
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: authHeaders(),
      credentials: "same-origin"
    });
  } catch (_e) {}
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_SESSION_META_KEY);
  localStorage.removeItem("imora_partner_profile");
  try {
    sessionStorage.removeItem("imora_active_page");
    sessionStorage.removeItem("imora_active_pvtab");
  } catch (_e) {}
  location.reload();
}

function openPage(name, options = {}) {
  closeMobileSidebar();
  if (!canOpenPage(name)) {
    if (!currentUser) {
      requireRegisteredUser("Bu bo‘limdan foydalanish uchun ro‘yxatdan o‘ting.", name);
      return;
    }
    openHome();
    showToast("Bu bo‘lim sizning rolingiz uchun yopiq.", false);
    return;
  }

  if (!options.fromBack && currentActivePage && currentActivePage !== name) {
    pageHistory.push(currentActivePage);
    if (pageHistory.length > 20) pageHistory.shift();
  }
  currentActivePage = name;
  try { sessionStorage.setItem("imora_active_page", name); } catch (_e) {}
  document.querySelectorAll(".page").forEach(page => page.classList.remove("active"));
  byId(`page-${name}`)?.classList.add("active");
  updateSidebarActive(name);
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (name === "customer-home") renderHomeProjects();
  if (name === "planner") {
    const aiBtn = byId("plannerAiBtn");
    if (aiBtn) {
      aiBtn.textContent = (!currentUser && guestTrialUsed)
        ? "🔐 Yangi smeta hisoblash (Ro‘yxatdan o‘tish)"
        : "📊 AI hisob-kitob (material, smeta, ustalar)";
    }
    if (studio2DFrameReady) {
      byId("studio2dFrameLoader")?.classList.add("hidden");
    }
    if (currentPlan?.project) {
      const p = currentPlan.project;
      const spec2d = currentPlan.plan2d?.spec;
      const targetFloors = Number(spec2d?.floors || p.floors || 1);
      const targetTotal = Number(spec2d?.totalArea || (Number(p.area || 100) * Number(p.floors || 1)));
      const curFloors = Number(window.__imoraPlan2D?.spec?.floors || 0);
      const curTotal = Number(window.__imoraPlan2D?.spec?.totalArea || 0);
      if (!window.__imoraPlan2D || curFloors !== targetFloors || Math.abs(curTotal - targetTotal) > 2) {
        postToStudio2D("IMORA_SET_SPEC", spec2d || {
          totalArea: targetTotal,
          floors: Math.min(3, Math.max(1, targetFloors)),
          promptText: p.prompt || ""
        });
      }
    }
  }
  if (name === "projects") renderSavedProjects();
  if (name === "tenders") loadTendersData();
  if (name === "marketplace-all") {
    loadMarketplaceCatalog().then(() => {
      syncMarketplaceFilterOptions();
      renderMarketplaceActiveTab();
    });
  }
  if (name === "provider") {
    loadPartnerDashboard();
  }
  if (name === "favorites") {
    renderFavorites();
    loadListings().then(renderFavorites);
  }
  if (name === "market" || name === "equipment") loadListings();
  if (name === "settings") {
    fillSettingsForm();
    updateProjectLimitUI();
  }
  if (name === "admin") loadAdminAll();

  if (typeof window.onPageOpen === "function") {
    window.onPageOpen(name);
  }
}

function openHome() {
  if (currentUser?.isAdmin) {
    openPage("admin");
    return;
  }
  const role = currentUser?.role || "customer";
  openPage(ROLE_HOME[role] || ROLE_HOME.customer);
}

function canOpenPage(name) {
  if (!currentUser) {
    return new Set([
      "customer-home",
      "planner",
      "result",
      "ai3d",
      "market",
      "equipment",
      "marketplace-all",
      // "ready-projects",
      // "messages",
      // "favorites",
      "projects"
    ]).has(name);
  }
  if (currentUser.isAdmin) return ROLE_PAGES.admin.has(name);
  const role = currentUser.role || "customer";
  return ROLE_PAGES[role]?.has(name);
}

function setRoleMode(role) {
  roleMode = role;
}

function updateSidebarActive(name) {
  const activePage = {
    planner: "projects",
    result: "projects",
    ai3d: "projects",
    market: "projects",
    equipment: "marketplace-all"
  }[name] || name;

  document.querySelectorAll(".sideLink").forEach(link => {
    if (link.dataset.pvnav) {
      link.classList.toggle("active", activePage === "provider" && link.dataset.pvnav === activeProviderTab);
    } else {
      link.classList.toggle("active", link.dataset.page === activePage);
    }
  });
}

function openResultOutput() {
  openPage("result");
  setTimeout(() => {
    byId("projectOutput")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 80);
}

function buildPlanPayload() {
  return {
    user: currentUser,
    prompt: inputValue("prompt"),
    area: inputNumber("area"),
    floors: inputNumber("floors"),
    rooms: inputNumber("rooms"),
    budget: inputNumber("budget", 0),
    city: currentUser?.city || guestCity || "Toshkent",
    style: inputValue("style") || inputValue("pStyle") || "Modern",
    wallType: inputValue("wallType") || inputValue("pWall") || "brick",
    foundationType: inputValue("foundationType", "strip"),
    roofType: inputValue("roofType", "metal"),
    seismicZone: inputNumber("seismicZone", 8),
    wallThickness: inputNumber("wallThickness", 0.38),
    slabType: inputValue("slabType", "monolith"),
    foundationDepth: inputNumber("foundationDepth", 1.0),
    plan2d: window.__imoraPlan2D || null
  };
}

async function fetchPlan() {
  const response = await fetch("/api/plan", {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    credentials: "same-origin",
    body: JSON.stringify(buildPlanPayload())
  });
  return response.json();
}

async function createPlan() {
  if (!currentUser && guestTrialCount >= guestTrialLimit) {
    requireRegisteredUser(
      `Bepul AI smeta sinov limiti tugadi (${guestTrialCount}/${guestTrialLimit}). Yangi smeta hisoblash va yuklab olish uchun ro‘yxatdan o‘ting.`,
      "planner"
    );
    return null;
  }
  if (currentUser && isMonthlyProjectLimitReached()) {
    openPremiumLimitModal(false);
    return null;
  }

  setText("aiText", "AI hisob-kitob tayyorlayapti...");
  openPage("result");
  setAiLoadingState(true);

  let data;
  try {
    data = await fetchPlan();
  } catch (error) {
    setAiLoadingState(false);
    setText("aiText", "Serverga ulanishda xatolik. `npm run dev` ishlayotganini tekshiring.");
    return null;
  }

  setAiLoadingState(false);
  if (data.error) {
    if (data.projectLimit || data.managerContact) {
      syncUserProjectLimit(data.projectLimit, data.managerContact);
    }
    if (data.monthlyLimitReached) {
      openPage("customer-home");
      openPremiumLimitModal(false);
      return null;
    }
    if (data.guestTrialUsed) {
      guestTrialCount = data.guestTrialCount ?? guestTrialLimit;
      guestTrialUsed = true;
      localStorage.setItem("imora_guest_trial_count", String(guestTrialCount));
      localStorage.setItem(STORAGE_GUEST_TRIAL_KEY, "1");
      requireRegisteredUser(data.error, "planner");
      return null;
    }
    setText("aiText", data.error);
    return null;
  }
  if (data.projectLimit || data.managerContact) {
    syncUserProjectLimit(data.projectLimit, data.managerContact);
  }

  if (window.__imoraPlan2D) {
    data.plan2d = window.__imoraPlan2D;
  }
  if (window.__imoraPlan2DSvg) {
    data.plan2dSvg = window.__imoraPlan2DSvg;
  }

  currentPlan = data;
  if (!currentUser) {
    guestTrialCount = Number(data.guestTrialCount ?? (guestTrialCount + 1));
    guestTrialLimit = Number(data.guestTrialLimit ?? 3);
    guestTrialUsed = guestTrialCount >= guestTrialLimit;
    localStorage.setItem("imora_guest_trial_count", String(guestTrialCount));
    if (guestTrialUsed) localStorage.setItem(STORAGE_GUEST_TRIAL_KEY, "1");
    const left = Math.max(0, guestTrialLimit - guestTrialCount);
    setText("userMini", `Mehmon (${guestCity}) · ${left} ta sinov qoldi`);
    try {
      localStorage.setItem(STORAGE_GUEST_PLAN_KEY, JSON.stringify(data));
    } catch (_e) {
      const compact = { ...data };
      delete compact.plan2dSvg;
      try { localStorage.setItem(STORAGE_GUEST_PLAN_KEY, JSON.stringify(compact)); } catch (_e2) {}
    }
  }

  renderResult(data);
  await saveProjectSnapshot(data);
  return data;
}

let activeBlueprintFloorIndex = 0;

function generateUpperFloorSchematicSvg(floorData, floorNumber, totalFloors, project) {
  const flArea = Math.max(36, Math.round(Number(floorData?.floorAreaM2 || project?.area || 80)));
  const ratio = 1.25;
  const widthM = +(Math.sqrt(flArea * ratio)).toFixed(2);
  const depthM = +(flArea / widthM).toFixed(2);
  const padX = 150;
  const padY = 100;
  const drawW = 700;
  const drawH = Math.max(340, Math.min(500, Math.round(drawW * (depthM / widthM))));
  const rooms = Array.isArray(floorData?.rooms) && floorData.rooms.length ? floorData.rooms : null;
  const walls = Array.isArray(floorData?.walls) && floorData.walls.length ? floorData.walls : null;
  const openings = Array.isArray(floorData?.openings) ? floorData.openings : [];
  const stairs = Array.isArray(floorData?.stairs) ? floorData.stairs : [];

  let bodySvg = "";
  if (rooms && walls) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    walls.forEach(w => {
      minX = Math.min(minX, Number(w.x1 || 0), Number(w.x2 || 0));
      maxX = Math.max(maxX, Number(w.x1 || 0), Number(w.x2 || 0));
      minY = Math.min(minY, Number(w.y1 || 0), Number(w.y2 || 0));
      maxY = Math.max(maxY, Number(w.y1 || 0), Number(w.y2 || 0));
    });
    const spanX = Math.max(2, maxX - minX);
    const spanY = Math.max(2, maxY - minY);
    const outerThick = Number(walls.find(w => w.kind === "exterior")?.thicknessM || 0.38);
    const fullW = Number(floorData?.widthM || (spanX + outerThick));
    const fullH = Number(floorData?.depthM || (spanY + outerThick));
    const scale = Math.min(drawW / spanX, drawH / spanY);
    const ox = padX + (drawW - spanX * scale) / 2;
    const oy = padY + (drawH - spanY * scale) / 2;
    const sx = x => +(ox + (Number(x || 0) - minX) * scale).toFixed(1);
    const sy = y => +(oy + (Number(y || 0) - minY) * scale).toFixed(1);

    const renderStudioFurniture = f => {
      if (!f || !Number.isFinite(Number(f.x)) || !Number.isFinite(Number(f.y))) return "";
      const x = sx(f.x), y = sy(f.y);
      const w = +(Number(f.width || 0.6) * scale).toFixed(1);
      const h = +(Number(f.depth || 0.6) * scale).toFixed(1);
      const cx = +(x + w / 2).toFixed(1), cy = +(y + h / 2).toFixed(1);
      const tr = f.rotationDeg ? ` transform="rotate(${f.rotationDeg} ${cx} ${cy})"` : "";
      const tan = "#D8B994", cream = "#F4EAD9", st = "#334155";
      switch (f.type) {
        case "bed-double": {
          const pw = Math.min(w * 0.22, 20), ph = h * 0.34;
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${tan}" stroke="${st}" stroke-width="1"/><line x1="${x + w * 0.28}" y1="${y}" x2="${x + w * 0.28}" y2="${y + h}" stroke="${st}" stroke-width="0.9"/><rect x="${x + 4}" y="${y + h * 0.1}" width="${pw}" height="${ph}" fill="#fff" stroke="${st}" stroke-width="0.8"/><rect x="${x + 4}" y="${y + h * 0.56}" width="${pw}" height="${ph}" fill="#fff" stroke="${st}" stroke-width="0.8"/></g>`;
        }
        case "bed-single":
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${tan}" stroke="${st}" stroke-width="1"/><rect x="${x + 4}" y="${y + 4}" width="${Math.max(8, w - 8)}" height="${Math.min(h * 0.32, 18)}" fill="#fff" stroke="${st}" stroke-width="0.8"/></g>`;
        case "nightstand":
          return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${tan}" stroke="${st}" stroke-width="0.9"${tr}/>`;
        case "wardrobe": {
          const horiz = w >= h;
          const cnt = Math.max(4, Math.floor((horiz ? w : h) / 10));
          const bars = Array.from({ length: cnt - 1 }, (_, k) => {
            if (horiz) { const lx = x + w * (k + 1) / cnt; return `<line x1="${lx}" y1="${y + 2}" x2="${lx + (k % 2 ? -3 : 3)}" y2="${y + h - 2}" stroke="${st}" stroke-width="0.7"/>`; }
            const ly = y + h * (k + 1) / cnt; return `<line x1="${x + 2}" y1="${ly}" x2="${x + w - 2}" y2="${ly + (k % 2 ? -3 : 3)}" stroke="${st}" stroke-width="0.7"/>`;
          }).join("");
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#FAF8F4" stroke="${st}" stroke-width="1"/>${bars}</g>`;
        }
        case "desk-chair": {
          const dw = h * 0.54, cs = Math.min(w * 0.2, 12);
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${dw}" fill="#fff" stroke="${st}" stroke-width="1"/><rect x="${x + w * 0.5 - cs}" y="${y + dw + 4}" width="${cs * 2}" height="${cs * 1.6}" rx="4" fill="${tan}" stroke="${st}" stroke-width="0.9"/></g>`;
        }
        case "bathtub":
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#fff" stroke="${st}" stroke-width="1"/><rect x="${x + 4}" y="${y + 4}" width="${Math.max(6, w - 8)}" height="${Math.max(6, h - 8)}" rx="7" fill="${cream}" stroke="${st}" stroke-width="0.8"/></g>`;
        case "shower-corner":
          return `<g${tr}><path d="M ${x} ${y} H ${x + w} A ${w} ${h} 0 0 1 ${x} ${y + h} Z" fill="#fff" stroke="${st}" stroke-width="1"/><path d="M ${x + 3} ${y + 3} H ${x + w - 4} A ${Math.max(4, w - 7)} ${Math.max(4, h - 7)} 0 0 1 ${x + 3} ${y + h - 4} Z" fill="${cream}" stroke="${st}" stroke-width="0.75"/></g>`;
        case "vanity-double":
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${st}" stroke-width="1"/><ellipse cx="${x + w * 0.28}" cy="${cy}" rx="${w * 0.16}" ry="${h * 0.32}" fill="${cream}" stroke="${st}" stroke-width="0.8"/><ellipse cx="${x + w * 0.72}" cy="${cy}" rx="${w * 0.16}" ry="${h * 0.32}" fill="${cream}" stroke="${st}" stroke-width="0.8"/></g>`;
        case "vanity-single":
          return `<g${tr}><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="${st}" stroke-width="1"/><ellipse cx="${cx}" cy="${cy}" rx="${Math.max(4, w * 0.32)}" ry="${Math.max(4, h * 0.32)}" fill="${cream}" stroke="${st}" stroke-width="0.8"/></g>`;
        case "toilet":
          return `<g${tr}><rect x="${x + 1}" y="${y}" width="${Math.max(6, w - 2)}" height="${h * 0.3}" rx="1.5" fill="#fff" stroke="${st}" stroke-width="0.9"/><ellipse cx="${cx}" cy="${y + h * 0.64}" rx="${w * 0.4}" ry="${h * 0.34}" fill="#fff" stroke="${st}" stroke-width="0.9"/></g>`;
        case "sofa-corner": {
          const sw = Math.min(w, h) * 0.36;
          return `<path d="M ${x} ${y} H ${x + w} V ${y + h} H ${x + w - sw} V ${y + sw} H ${x} Z" fill="${tan}" stroke="${st}" stroke-width="1"${tr}/>`;
        }
        case "coffee-table":
          return `<circle cx="${cx}" cy="${cy}" r="${Math.min(w, h) / 2}" fill="#fff" stroke="${st}" stroke-width="1"/>`;
        default:
          return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${cream}" stroke="${st}" stroke-width="0.85"${tr}/>`;
      }
    };

    const roomsFillArr = [];
    const roomsLabelArr = [];
    rooms.forEach(r => {
      const fill = r.zoneTone === "wet" ? "#EFE4D4" : ((r.zoneTone === "service" || r.zoneTone === "outdoor") ? "#F6EFE3" : "#FCFBF7");
      const label = escapeHtml(r.label || r.name || ({ bedroom: "Yotoqxona", bathroom: "Sanuzel", wc: "Hojatxona", living: "Mehmonxona", kitchen: "Oshxona", hallway: "Koridor", study: "Kabinet", wardrobe: "Garderob", utility: "Qozonxona", entry: "Kirish", terrace: "Terrasa" }[r.category] || "Xona"));
      const textBlock = (cxPx, cyPx, areaVal, dimsTxt) =>
        `<g paint-order="stroke" stroke="#FCFBF7" stroke-width="3.2" stroke-linejoin="round">` +
        `<text x="${cxPx}" y="${cyPx - 8}" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${label}</text>` +
        `<text x="${cxPx}" y="${cyPx + 8}" text-anchor="middle" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#475569">${areaVal} m²</text>` +
        (dimsTxt ? `<text x="${cxPx}" y="${cyPx + 22}" text-anchor="middle" font-size="9.5" font-weight="600" font-family="Arial,sans-serif" fill="#64748b">${dimsTxt}</text>` : "") +
        `</g>`;
      if (Array.isArray(r.polygon) && r.polygon.length >= 3) {
        const pts = r.polygon.map(p => `${sx(p.x)},${sy(p.y)}`).join(" ");
        const cx = r.polygon.reduce((s, p) => s + Number(p.x || 0), 0) / r.polygon.length;
        const cy = r.polygon.reduce((s, p) => s + Number(p.y || 0), 0) / r.polygon.length;
        const areaVal = Math.abs(r.polygon.reduce((acc, p, idx) => {
          const n = r.polygon[(idx + 1) % r.polygon.length];
          return acc + (Number(p.x) * Number(n.y) - Number(n.x) * Number(p.y));
        }, 0) / 2).toFixed(1);
        const dimsTxt = (Number.isFinite(Number(r.width)) && Number.isFinite(Number(r.depth)))
          ? `${Number(r.width).toFixed(2).replace(".", ",")}×${Number(r.depth).toFixed(2).replace(".", ",")} m`
          : "";
        roomsFillArr.push(`<polygon points="${pts}" fill="${fill}" stroke="none"/>`);
        roomsLabelArr.push(textBlock(sx(cx), sy(cy), areaVal, dimsTxt));
        return;
      }
      if (Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y)) && Number.isFinite(Number(r.width)) && Number.isFinite(Number(r.depth))) {
        const rx = sx(r.x), ry = sy(r.y);
        const rw = +(Number(r.width) * scale).toFixed(1);
        const rh = +(Number(r.depth) * scale).toFixed(1);
        const cx = +(rx + rw / 2).toFixed(1);
        const cy = +(ry + rh / 2).toFixed(1);
        const areaVal = Number(r.areaM2 || (Number(r.width) * Number(r.depth))).toFixed(1);
        const dimsTxt = `${Number(r.width).toFixed(2).replace(".", ",")}×${Number(r.depth).toFixed(2).replace(".", ",")} m`;
        roomsFillArr.push(`<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fill}" stroke="none"/>`);
        roomsLabelArr.push(textBlock(cx, cy, areaVal, dimsTxt));
      }
    });
    const roomsFillMarkup = roomsFillArr.join("");
    const roomsLabelMarkup = roomsLabelArr.join("");

    const furnitureMarkup = Array.isArray(floorData?.furniture)
      ? floorData.furniture.map(renderStudioFurniture).join("")
      : "";

    const stairsMarkup = stairs.map(st => {
      const x = sx(st.x || minX + spanX * 0.42);
      const y = sy(st.y || minY + 0.4);
      const w = Math.max(46, Number(st.widthM || st.width || 1.2) * scale);
      const h = Math.max(85, Number(st.lengthM || st.depth || 2.8) * scale);
      const treads = Array.from({ length: 10 }, (_, k) => {
        const ty = y + (h / 10) * (k + 1);
        return `<line x1="${x}" y1="${ty}" x2="${x + w}" y2="${ty}" stroke="#334155" stroke-width="1"/>`;
      }).join("");
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#11182B" stroke-width="1.6"/>${treads}<line x1="${x + w / 2}" y1="${y + h - 8}" x2="${x + w / 2}" y2="${y + 8}" stroke="#11182B" stroke-width="1.4"/><polyline points="${x + w / 2 - 5},${y + 15} ${x + w / 2},${y + 8} ${x + w / 2 + 5},${y + 15}" fill="none" stroke="#11182B" stroke-width="1.4"/>`;
    }).join("");

    const wallsMarkup = walls.map(w => {
      const x1 = sx(w.x1), y1 = sy(w.y1), x2 = sx(w.x2), y2 = sy(w.y2);
      const isExt = w.kind === "exterior";
      const thickPx = Math.max(isExt ? 11 : 5.5, Number(w.thicknessM || (isExt ? 0.38 : 0.14)) * scale);
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
      if (len < 1) return "";
      const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      return isExt
        ? `<g transform="translate(${x1},${y1}) rotate(${ang.toFixed(2)})"><rect x="${(-thickPx / 2).toFixed(1)}" y="${(-thickPx / 2).toFixed(1)}" width="${(len + thickPx).toFixed(1)}" height="${thickPx.toFixed(1)}" fill="url(#imoraWallHatch)" stroke="#11182B" stroke-width="1.6"/></g>`
        : `<g transform="translate(${x1},${y1}) rotate(${ang.toFixed(2)})"><rect x="0" y="${(-thickPx / 2).toFixed(1)}" width="${len.toFixed(1)}" height="${thickPx.toFixed(1)}" fill="#E2E8F0" stroke="#11182B" stroke-width="1.2"/></g>`;
    }).join("");

    const planMidX = (minX + maxX) / 2;
    const planMidY = (minY + maxY) / 2;
    const opMarkup = openings.map(op => {
      const cxRaw = Number(op.cx ?? ((Number(op.x1 || 0) + Number(op.x2 || 0)) / 2 || op.x || 0));
      const cyRaw = Number(op.cy ?? ((Number(op.y1 || 0) + Number(op.y2 || 0)) / 2 || op.y || 0));
      const x = sx(cxRaw);
      const y = sy(cyRaw);
      let horiz = op.orientation
        ? op.orientation === "horizontal"
        : (Math.abs(Number(op.x2 || 0) - Number(op.x1 || 0)) >= Math.abs(Number(op.y2 || 0) - Number(op.y1 || 0)));
      // Match host wall for exact thickness & orientation
      let hostWall = null;
      let bestDist = 0.55;
      walls.forEach(w => {
        const dx = w.x2 - w.x1, dy = w.y2 - w.y1, l2 = dx * dx + dy * dy;
        if (l2 < 0.01) return;
        const t = Math.max(0, Math.min(1, ((cxRaw - w.x1) * dx + (cyRaw - w.y1) * dy) / l2));
        const dist = Math.hypot(cxRaw - (w.x1 + t * dx), cyRaw - (w.y1 + t * dy));
        if (dist < bestDist) { bestDist = dist; hostWall = w; }
      });
      if (hostWall && !op.orientation) {
        horiz = Math.abs(hostWall.x2 - hostWall.x1) >= Math.abs(hostWall.y2 - hostWall.y1);
      }
      const isExtHost = hostWall ? hostWall.kind === "exterior" : false;
      const hostThickPx = Math.max(isExtHost ? 11 : 5.5, Number(hostWall?.thicknessM || (isExtHost ? 0.38 : 0.14)) * scale);
      const cutThick = +(hostThickPx + 2.6).toFixed(1);

      if (op.kind === "window") {
        const winLen = Math.max(20, Number(op.widthM || 1.4) * scale);
        return horiz
          ? `<rect x="${(x - winLen / 2).toFixed(1)}" y="${(y - hostThickPx / 2).toFixed(1)}" width="${winLen.toFixed(1)}" height="${hostThickPx.toFixed(1)}" fill="#ffffff" stroke="#11182B" stroke-width="1.4"/><line x1="${(x - winLen / 2).toFixed(1)}" y1="${y}" x2="${(x + winLen / 2).toFixed(1)}" y2="${y}" stroke="#475569" stroke-width="1.1"/>`
          : `<rect x="${(x - hostThickPx / 2).toFixed(1)}" y="${(y - winLen / 2).toFixed(1)}" width="${hostThickPx.toFixed(1)}" height="${winLen.toFixed(1)}" fill="#ffffff" stroke="#11182B" stroke-width="1.4"/><line x1="${x}" y1="${(y - winLen / 2).toFixed(1)}" x2="${x}" y2="${(y + winLen / 2).toFixed(1)}" stroke="#475569" stroke-width="1.1"/>`;
      }

      const doorLen = Math.max(15, Math.min(44, Number(op.widthM || 0.85) * scale));
      const half = +(doorLen / 2).toFixed(1);
      const cutSvg = horiz
        ? `<rect x="${(x - half).toFixed(1)}" y="${(y - cutThick / 2).toFixed(1)}" width="${doorLen.toFixed(1)}" height="${cutThick}" fill="#FCFBF7" stroke="none"/>` +
          `<line x1="${(x - half).toFixed(1)}" y1="${(y - hostThickPx / 2).toFixed(1)}" x2="${(x - half).toFixed(1)}" y2="${(y + hostThickPx / 2).toFixed(1)}" stroke="#11182B" stroke-width="1.3"/>` +
          `<line x1="${(x + half).toFixed(1)}" y1="${(y - hostThickPx / 2).toFixed(1)}" x2="${(x + half).toFixed(1)}" y2="${(y + hostThickPx / 2).toFixed(1)}" stroke="#11182B" stroke-width="1.3"/>`
        : `<rect x="${(x - cutThick / 2).toFixed(1)}" y="${(y - half).toFixed(1)}" width="${cutThick}" height="${doorLen.toFixed(1)}" fill="#FCFBF7" stroke="none"/>` +
          `<line x1="${(x - hostThickPx / 2).toFixed(1)}" y1="${(y - half).toFixed(1)}" x2="${(x + hostThickPx / 2).toFixed(1)}" y2="${(y - half).toFixed(1)}" stroke="#11182B" stroke-width="1.3"/>` +
          `<line x1="${(x - hostThickPx / 2).toFixed(1)}" y1="${(y + half).toFixed(1)}" x2="${(x + hostThickPx / 2).toFixed(1)}" y2="${(y + half).toFixed(1)}" stroke="#11182B" stroke-width="1.3"/>`;

      if (op.kind === "double-door") {
        const rLeaf = +(doorLen / 2).toFixed(1);
        const dir = horiz ? (cyRaw >= planMidY ? -1 : 1) : (cxRaw >= planMidX ? -1 : 1);
        if (horiz) {
          const ly = +(y + dir * rLeaf).toFixed(1);
          const sweep1 = dir > 0 ? 0 : 1;
          const sweep2 = dir > 0 ? 1 : 0;
          return `${cutSvg}<path d="M ${(x - half).toFixed(1)} ${y} L ${(x - half).toFixed(1)} ${ly} A ${rLeaf} ${rLeaf} 0 0 ${sweep1} ${x} ${y}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/><path d="M ${(x + half).toFixed(1)} ${y} L ${(x + half).toFixed(1)} ${ly} A ${rLeaf} ${rLeaf} 0 0 ${sweep2} ${x} ${y}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/>`;
        }
        const lx = +(x + dir * rLeaf).toFixed(1);
        const sweep1 = dir > 0 ? 1 : 0;
        const sweep2 = dir > 0 ? 0 : 1;
        return `${cutSvg}<path d="M ${x} ${(y - half).toFixed(1)} L ${lx} ${(y - half).toFixed(1)} A ${rLeaf} ${rLeaf} 0 0 ${sweep1} ${x} ${y}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/><path d="M ${x} ${(y + half).toFixed(1)} L ${lx} ${(y + half).toFixed(1)} A ${rLeaf} ${rLeaf} 0 0 ${sweep2} ${x} ${y}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/>`;
      }

      const rArc = +doorLen.toFixed(1);
      if (horiz) {
        const dir = op.swing === "out" ? 1 : (op.swing === "in" ? -1 : (cyRaw >= planMidY ? -1 : 1));
        const hx = +(x - half).toFixed(1);
        const oxEnd = +(x + half).toFixed(1);
        const ly = +(y + dir * rArc).toFixed(1);
        const sweep = dir > 0 ? 0 : 1;
        return `${cutSvg}<path d="M ${hx} ${y} L ${hx} ${ly} A ${rArc} ${rArc} 0 0 ${sweep} ${oxEnd} ${y}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/><line x1="${hx}" y1="${y}" x2="${hx}" y2="${ly}" stroke="#11182B" stroke-width="1.8"/>`;
      }
      const dir = op.swing === "out" ? 1 : (op.swing === "in" ? -1 : (cxRaw >= planMidX ? -1 : 1));
      const hy = +(y - half).toFixed(1);
      const oyEnd = +(y + half).toFixed(1);
      const lx = +(x + dir * rArc).toFixed(1);
      const sweep = dir > 0 ? 1 : 0;
      return `${cutSvg}<path d="M ${x} ${hy} L ${lx} ${hy} A ${rArc} ${rArc} 0 0 ${sweep} ${x} ${oyEnd}" fill="#F8FAFC" fill-opacity="0.55" stroke="#11182B" stroke-width="1.15"/><line x1="${x}" y1="${hy}" x2="${lx}" y2="${hy}" stroke="#11182B" stroke-width="1.8"/>`;
    }).join("");

    // Structural Grid Axes (O'qlar) & Millimeter Dimension Chains
    const clusterCoords = coords => {
      const sorted = coords.slice().sort((a, b) => a - b);
      const res = [];
      sorted.forEach(v => {
        if (!res.length || Math.abs(v - res[res.length - 1]) > 0.65) res.push(v);
      });
      return res;
    };
    const xRaw = [minX, maxX], yRaw = [minY, maxY];
    walls.filter(w => w.kind === "exterior" || Math.hypot(w.x2 - w.x1, w.y2 - w.y1) >= 2.2).forEach(w => {
      if (Math.abs(w.x2 - w.x1) < 0.15) xRaw.push(Number(w.x1));
      if (Math.abs(w.y2 - w.y1) < 0.15) yRaw.push(Number(w.y1));
    });
    const xAxes = clusterCoords(xRaw);
    const yAxes = clusterCoords(yRaw);
    const rightX = ox + spanX * scale;
    const botY = oy + spanY * scale;

    const axesSvg = [
      ...xAxes.map((xv, idx) => {
        const px = sx(xv);
        const lbl = idx + 1;
        return `<line x1="${px}" y1="${oy - 22}" x2="${px}" y2="${botY + 22}" stroke="#94A3B8" stroke-width="0.9" stroke-dasharray="6 4"/>
          <circle cx="${px}" cy="${oy - 32}" r="11" fill="#fff" stroke="#11182B" stroke-width="1.3"/><text x="${px}" y="${oy - 28}" text-anchor="middle" font-size="11" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${lbl}</text>
          <circle cx="${px}" cy="${botY + 32}" r="11" fill="#fff" stroke="#11182B" stroke-width="1.3"/><text x="${px}" y="${botY + 36}" text-anchor="middle" font-size="11" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${lbl}</text>`;
      }),
      ...yAxes.map((yv, idx) => {
        const py = sy(yv);
        const lbl = String.fromCharCode(65 + idx);
        return `<line x1="${ox - 22}" y1="${py}" x2="${rightX + 22}" y2="${py}" stroke="#94A3B8" stroke-width="0.9" stroke-dasharray="6 4"/>
          <circle cx="${ox - 32}" cy="${py}" r="11" fill="#fff" stroke="#11182B" stroke-width="1.3"/><text x="${ox - 32}" y="${py + 4}" text-anchor="middle" font-size="11" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${lbl}</text>
          <circle cx="${rightX + 32}" cy="${py}" r="11" fill="#fff" stroke="#11182B" stroke-width="1.3"/><text x="${rightX + 32}" y="${py + 4}" text-anchor="middle" font-size="11" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${lbl}</text>`;
      })
    ].join("");

    const dimTick = (tx, ty) => `<line x1="${tx - 4}" y1="${ty + 4}" x2="${tx + 4}" y2="${ty - 4}" stroke="#11182B" stroke-width="1.5"/>`;
    const xSegDims = xAxes.length > 1 ? xAxes.slice(0, -1).map((xv, i) => {
      const a = sx(xv), b = sx(xAxes[i + 1]);
      const mm = Math.round((xAxes[i + 1] - xv) * 1000);
      return `${dimTick(a, botY + 52)}${dimTick(b, botY + 52)}<text x="${((a + b) / 2).toFixed(1)}" y="${botY + 49}" text-anchor="middle" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${mm}</text>`;
    }).join("") : "";
    const ySegDims = yAxes.length > 1 ? yAxes.slice(0, -1).map((yv, i) => {
      const a = sy(yv), b = sy(yAxes[i + 1]);
      const mm = Math.round((yAxes[i + 1] - yv) * 1000);
      return `${dimTick(ox - 52, a)}${dimTick(ox - 52, b)}<text x="${ox - 56}" y="${((a + b) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 ${ox - 56} ${((a + b) / 2).toFixed(1)})" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${mm}</text>`;
    }).join("") : "";

    const totalWmm = Math.round(fullW * 1000);
    const totalHmm = Math.round(fullH * 1000);
    const elevVal = floorNumber === 1 ? "+0.000" : `+${((floorNumber - 1) * Number(project?.floorHeight || 2.95)).toFixed(3)}`;
    const elevBox = `<g transform="translate(${(ox + spanX * scale * 0.45).toFixed(1)}, ${(oy + spanY * scale * 0.72).toFixed(1)})"><rect x="-24" y="-10" width="48" height="20" fill="#fff" stroke="#11182B" stroke-width="1.2"/><text x="0" y="4" text-anchor="middle" font-size="10.5" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${elevVal}</text></g>`;

    bodySvg = `
      <defs>
        <pattern id="imoraWallHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill="#FFFFFF"/>
          <line x1="0" y1="0" x2="0" y2="7" stroke="#334155" stroke-width="1.6"/>
        </pattern>
      </defs>
      ${axesSvg}
      ${roomsFillMarkup}
      ${furnitureMarkup}
      ${stairsMarkup}
      ${wallsMarkup}
      ${opMarkup}
      ${roomsLabelMarkup}
      ${elevBox}
      ${xAxes.length > 1 ? `<line x1="${ox}" y1="${botY + 52}" x2="${rightX}" y2="${botY + 52}" stroke="#11182B" stroke-width="1.1"/>${xSegDims}` : ""}
      <line x1="${ox}" y1="${botY + 74}" x2="${rightX}" y2="${botY + 74}" stroke="#11182B" stroke-width="1.5"/>
      ${dimTick(ox, botY + 74)}${dimTick(rightX, botY + 74)}
      <text x="${((ox + rightX) / 2).toFixed(1)}" y="${botY + 70}" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${totalWmm} mm (${fullW.toFixed(2).replace(".", ",")} m)</text>
      ${yAxes.length > 1 ? `<line x1="${ox - 52}" y1="${oy}" x2="${ox - 52}" y2="${botY}" stroke="#11182B" stroke-width="1.1"/>${ySegDims}` : ""}
      <line x1="${ox - 74}" y1="${oy}" x2="${ox - 74}" y2="${botY}" stroke="#11182B" stroke-width="1.5"/>
      ${dimTick(ox - 74, oy)}${dimTick(ox - 74, botY)}
      <text x="${ox - 79}" y="${((oy + botY) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 ${ox - 79} ${((oy + botY) / 2).toFixed(1)})" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${totalHmm} mm (${fullH.toFixed(2).replace(".", ",")} m)</text>
    `;
  } else {
    const x0 = 160, y0 = 100, w = 680, h = 440;
    const bedrooms = floorNumber === totalFloors && totalFloors >= 3
      ? [
          { lbl: "Yotoqxona 1", x: x0, y: y0, w: 290, h: 220, a: (flArea * 0.30).toFixed(1) },
          { lbl: "Zina / Xoll", x: x0 + 290, y: y0, w: 120, h: 440, a: (flArea * 0.14).toFixed(1) },
          { lbl: "Master yotoqxona", x: x0 + 410, y: y0, w: 270, h: 250, a: (flArea * 0.34).toFixed(1) },
          { lbl: "Sanuzel", x: x0, y: y0 + 220, w: 290, h: 220, a: (flArea * 0.10).toFixed(1), wet: true },
          { lbl: "Garderob / Balkon", x: x0 + 410, y: y0 + 250, w: 270, h: 190, a: (flArea * 0.12).toFixed(1) }
        ]
      : [
          { lbl: "Yotoqxona A", x: x0, y: y0, w: 280, h: 220, a: (flArea * 0.28).toFixed(1) },
          { lbl: "Zina / Koridor", x: x0 + 280, y: y0, w: 120, h: 440, a: (flArea * 0.16).toFixed(1) },
          { lbl: "Yotoqxona B", x: x0 + 400, y: y0, w: 280, h: 230, a: (flArea * 0.28).toFixed(1) },
          { lbl: "Sanuzel", x: x0, y: y0 + 220, w: 280, h: 220, a: (flArea * 0.11).toFixed(1), wet: true },
          { lbl: "Kabinet / Bolalar xonasi", x: x0 + 400, y: y0 + 230, w: 280, h: 210, a: (flArea * 0.17).toFixed(1) }
        ];
    bodySvg = bedrooms.map(r => `
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.wet ? "#EFE4D4" : "#FCFBF7"}" stroke="#11182B" stroke-width="5"/>
      <text x="${r.x + r.w / 2}" y="${r.y + r.h / 2 - 6}" text-anchor="middle" font-size="14" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${r.lbl}</text>
      <text x="${r.x + r.w / 2}" y="${r.y + r.h / 2 + 14}" text-anchor="middle" font-size="13" font-weight="700" font-family="Arial,sans-serif" fill="#475569">${r.a} m²</text>
    `).join("") + `
      <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#11182B" stroke-width="11"/>
      <text x="${x0 + w / 2}" y="${y0 + h + 52}" text-anchor="middle" font-size="18" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${widthM.toFixed(2).replace(".", ",")} m</text>
      <text x="${x0 - 46}" y="${y0 + h / 2}" text-anchor="middle" transform="rotate(-90 ${x0 - 46} ${y0 + h / 2})" font-size="18" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${depthM.toFixed(2).replace(".", ",")} m</text>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">
    <rect x="0" y="0" width="1000" height="700" fill="#FFFFFF"/>
    <text x="500" y="42" text-anchor="middle" font-size="20" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${floorNumber}-QAVAT ARXITEKTURA REJASI (${flArea} m²)</text>
    ${bodySvg}
  </svg>`;
}

function buildBlueprintSheetsForPlan(planData) {
  const project = planData?.project || {};
  const floors = Math.max(1, Number(project.floors || 1));
  const rawSvg = planData?.plan2dSvg || window.__imoraPlan2DSvg || "";
  const plan2dFloors = Array.isArray(planData?.plan2d?.floors)
    ? planData.plan2d.floors
    : (Array.isArray(window.__imoraPlan2D?.floors) ? window.__imoraPlan2D.floors : []);

  const f0Area = plan2dFloors[0]?.rooms?.[0]?.areaM2 != null ? `${Number(plan2dFloors[0].rooms[0].areaM2).toFixed(1)} m²` : "";
  const f1Area = plan2dFloors[1]?.rooms?.[0]?.areaM2 != null ? `${Number(plan2dFloors[1].rooms[0].areaM2).toFixed(1)} m²` : "";
  const rawLooksLikeFloor2 = floors > 1 && rawSvg && f1Area && rawSvg.includes(f1Area) && (!f0Area || !rawSvg.includes(f0Area));

  const sheets = [];
  for (let i = 0; i < floors; i++) {
    const floorObj = plan2dFloors[i] || plan2dFloors[0] || null;
    const hasStructuredFloor = Boolean(floorObj && Array.isArray(floorObj.rooms) && floorObj.rooms.length);
    const useRaw = !hasStructuredFloor && rawSvg && ((i === 0 && !rawLooksLikeFloor2) || (i === 1 && rawLooksLikeFloor2));
    const baseSvg = useRaw
      ? rawSvg
      : generateUpperFloorSchematicSvg(floorObj, i + 1, floors, project);
    const stamped = buildStampedBlueprintSvg(baseSvg, planData, i + 1, floors);
    if (stamped) {
      sheets.push({ floorNum: i + 1, label: `${i + 1}-qavat`, svg: stamped });
    }
  }
  return sheets;
}

function scrollToBlueprintFloor(idx) {
  activeBlueprintFloorIndex = Math.max(0, Number(idx || 0));
  document.querySelectorAll(".res2dFloorBtn").forEach(b => {
    b.classList.toggle("active", Number(b.dataset.floor) === activeBlueprintFloorIndex);
  });
  const track = byId("res2dSideScroll");
  const slide = track?.querySelector(`[data-floor-idx="${activeBlueprintFloorIndex}"]`);
  if (slide && track) {
    track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
  }
}

function buildStampedBlueprintSvg(rawSvg, planData, sheetNum = 1, totalSheets = 1) {
  const clean = sanitizeSvgMarkup(rawSvg);
  if (!clean) return "";

  const vbMatch = clean.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  let innerVb = vbMatch ? vbMatch[1] : "";
  if (!innerVb) {
    const wMatch = clean.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)/i);
    const hMatch = clean.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)/i);
    innerVb = `0 0 ${wMatch ? wMatch[1] : 1000} ${hMatch ? hMatch[1] : 700}`;
  }
  const innerBody = clean
    .replace(/^[\s\S]*?<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");

  const project = planData?.project || {};
  const boqGeo = planData?.boq?.geometrySummary || {};
  const floors = Number(project.floors || 1);
  const totalArea = Math.round(boqGeo.totalFloorAreaM2 || (Number(project.area || 0) * floors) || 160);
  const style = escapeHtml(project.style || "Modern");
  const city = escapeHtml(project.city || guestCity || "Toshkent");
  const wallMap = { brick: "Pishiq g‘isht", gazoblock: "Gazoblok", monolith: "Monolit" };
  const wallLabel = escapeHtml(wallMap[project.wallType] || "Gazoblok");
  const floorHeight = Number(planData?.plan2d?.metadata?.floorHeightM || 3.0);
  const ownerName = escapeHtml(currentUser?.name || "Buyurtmachi");
  const todayStr = new Date().toISOString().slice(0, 10);

  const cols = ["1", "2", "3", "4", "5"].map((lbl, i) => {
    const x = 160 + i * 270;
    return `<line x1="${x}" y1="18" x2="${x}" y2="30" stroke="#11182B" stroke-width="1"/><text x="${x}" y="27" text-anchor="middle" font-size="11" font-family="Arial,sans-serif" fill="#475569">${lbl}</text><line x1="${x}" y1="960" x2="${x}" y2="972" stroke="#11182B" stroke-width="1"/><text x="${x}" y="970" text-anchor="middle" font-size="11" font-family="Arial,sans-serif" fill="#475569">${lbl}</text>`;
  }).join("");
  const rows = ["A", "B", "C", "D"].map((lbl, i) => {
    const y = 140 + i * 225;
    return `<line x1="18" y1="${y}" x2="30" y2="${y}" stroke="#11182B" stroke-width="1"/><text x="24" y="${y + 4}" text-anchor="middle" font-size="11" font-family="Arial,sans-serif" fill="#475569">${lbl}</text><line x1="1370" y1="${y}" x2="1382" y2="${y}" stroke="#11182B" stroke-width="1"/><text x="1376" y="${y + 4}" text-anchor="middle" font-size="11" font-family="Arial,sans-serif" fill="#475569">${lbl}</text>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 990" style="background:#ffffff;width:100%;height:auto">
  <rect x="0" y="0" width="1400" height="990" fill="#FFFFFF"/>
  <rect x="18" y="18" width="1364" height="954" fill="none" stroke="#11182B" stroke-width="1.4"/>
  <rect x="30" y="30" width="1340" height="930" fill="none" stroke="#11182B" stroke-width="2.2"/>
  ${cols}
  ${rows}

  <g transform="translate(1312, 82)">
    <text x="0" y="-26" text-anchor="middle" font-size="15" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">N</text>
    <polygon points="0,-20 9,12 0,5 -9,12" fill="#11182B"/>
    <polygon points="0,-20 9,12 0,5" fill="#D48024"/>
  </g>

  <svg x="52" y="46" width="1296" height="726" viewBox="${escapeHtml(innerVb)}" preserveAspectRatio="xMidYMid meet">
    ${innerBody}
  </svg>

  <g id="imora-title-block" transform="translate(766, 784)">
    <rect x="0" y="0" width="604" height="176" fill="#FFFFFF" stroke="#11182B" stroke-width="2"/>
    <line x1="210" y1="0" x2="210" y2="176" stroke="#11182B" stroke-width="1.5"/>
    <line x1="210" y1="48" x2="604" y2="48" stroke="#11182B" stroke-width="1.2"/>
    <line x1="210" y1="84" x2="604" y2="84" stroke="#11182B" stroke-width="1.2"/>
    <line x1="210" y1="136" x2="604" y2="136" stroke="#11182B" stroke-width="1.2"/>
    <line x1="444" y1="84" x2="444" y2="176" stroke="#11182B" stroke-width="1.2"/>
    <line x1="498" y1="84" x2="498" y2="136" stroke="#11182B" stroke-width="1.2"/>
    <line x1="550" y1="84" x2="550" y2="136" stroke="#11182B" stroke-width="1.2"/>

    <g transform="translate(18, 16)">
      <path d="M16 2 L30 13 L30 28 L2 28 L2 13 Z" fill="none" stroke="#D48024" stroke-width="2.4"/>
      <rect x="12" y="18" width="8" height="10" fill="none" stroke="#D48024" stroke-width="1.8"/>
      <text x="42" y="21" font-size="18" font-weight="900" font-family="Arial,sans-serif" fill="#11182B">IMORA AI</text>
    </g>

    <line x1="0" y1="62" x2="210" y2="62" stroke="#11182B" stroke-width="1.2"/>
    <line x1="0" y1="90" x2="210" y2="90" stroke="#11182B" stroke-width="1"/>
    <line x1="0" y1="118" x2="210" y2="118" stroke="#11182B" stroke-width="1"/>
    <line x1="0" y1="147" x2="210" y2="147" stroke="#11182B" stroke-width="1"/>
    <line x1="92" y1="62" x2="92" y2="176" stroke="#11182B" stroke-width="1"/>

    <text x="10" y="80" font-size="11" font-family="Arial,sans-serif" fill="#334155">Ishlab chiqdi</text>
    <text x="100" y="80" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">IMORA AI</text>
    <text x="10" y="108" font-size="11" font-family="Arial,sans-serif" fill="#334155">Tekshirdi</text>
    <text x="100" y="108" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">SHNK Engine</text>
    <text x="10" y="137" font-size="11" font-family="Arial,sans-serif" fill="#334155">Buyurtmachi</text>
    <text x="100" y="137" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${ownerName.slice(0, 14)}</text>
    <text x="10" y="165" font-size="11" font-family="Arial,sans-serif" fill="#334155">Sana</text>
    <text x="100" y="165" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">${todayStr}</text>

    <text x="407" y="30" text-anchor="middle" font-size="15" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${floors} qavatli ${style} turar-joy · ${sheetNum}-qavat rejasi</text>
    <text x="407" y="70" text-anchor="middle" font-size="13" font-weight="700" font-family="Arial,sans-serif" fill="#334155">${city} sh. · H = ${floorHeight} m</text>
    <text x="327" y="108" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">Umumiy maydon: ${totalArea} m²</text>
    <text x="327" y="126" text-anchor="middle" font-size="12" font-family="Arial,sans-serif" fill="#334155">Devor: ${wallLabel}</text>
    <text x="327" y="161" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">Arxitektura va Rejalashtirish Qismi</text>

    <text x="471" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Masshtab</text>
    <text x="471" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">1:100</text>
    <text x="524" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Varaq</text>
    <text x="524" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${sheetNum}/${Math.max(1, totalSheets)}</text>
    <text x="577" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Bosqich</text>
    <text x="577" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#D48024">EP</text>
    <text x="524" y="161" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">imoraspace.uz</text>
  </g>
</svg>`;
}

function downloadStampedBlueprint(format = "png") {
  if (!requireRegisteredUser("Burchak shtampli 2D arxitektura chizmasini yuklab olish uchun ro‘yxatdan o‘ting.", "result")) return;
  const sheets = buildBlueprintSheetsForPlan(currentPlan);
  const chosen = sheets[activeBlueprintFloorIndex] || sheets[0];
  if (!chosen?.svg) {
    showToast("Avval 2D reja yarating.", false);
    return;
  }
  const stamped = chosen.svg;
  const totalArea = Math.round(currentPlan?.boq?.geometrySummary?.totalFloorAreaM2 || (Number(currentPlan?.project?.area || 0) * Number(currentPlan?.project?.floors || 1)) || 160);

  if (format === "pdf") {
    const win = window.open("", "_blank");
    if (!win) {
      showToast("Brauzerda pop-up oynaga ruxsat bering yoki SVG yuklab oling.", false);
      return;
    }
    const allPagesHtml = sheets.map(sh => `<div class="pdfSheet">${sh.svg}</div>`).join("");
    win.document.write(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>IMORA Arxitektura Chizmasi — ${totalArea} m²</title><style>@page{size:A3 landscape;margin:6mm}body{margin:0;background:#fff}.pdfSheet{display:flex;align-items:center;justify-content:center;page-break-after:always}.pdfSheet:last-child{page-break-after:auto}svg{width:100%;height:auto;max-height:100vh}</style></head><body>${allPagesHtml}<script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script></body></html>`);
    win.document.close();
    showToast(`A3 formatdagi PDF (${sheets.length} qavat) chop etish oynasi ochildi!`);
    return;
  }

  if (format === "png") {
    const svgBlob = new Blob([stamped], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 2800;
        canvas.height = 1980;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(pngBlob => {
          URL.revokeObjectURL(url);
          if (!pngBlob) {
            downloadStampedBlueprint("svg");
            return;
          }
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `imora-arxitektura-chizma-${totalArea}m2.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
          showToast("GOST shtampli 2D arxitektura chizmasi (PNG) yuklab olindi!");
        }, "image/png");
      } catch (_e) {
        URL.revokeObjectURL(url);
        downloadStampedBlueprint("svg");
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      downloadStampedBlueprint("svg");
    };
    img.src = url;
    return;
  }

  const blob = new Blob([stamped], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `imora-arxitektura-chizma-${totalArea}m2.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Burchak shtampli 2D chizma (SVG) yuklab olindi!");
}

function getPlanValidation(data) {
  if (data?.validation?.benchmark && data?.validation?.basisOfEstimate) {
    return data.validation;
  }
  const project = data?.project || {};
  const geo = data?.boq?.geometrySummary || {};
  const costs = data?.costs || {};
  const floors = Math.max(1, Number(project.floors || 1));
  const totalArea = Number(geo.totalFloorAreaM2 || (Number(project.area || 100) * floors));
  const actualPerSqm = Math.round(Number(costs.totalCost || 0) / Math.max(1, totalArea));
  const has2D = Boolean(geo.hasPlan2D ?? data?.plan2d);
  const estimateClass = has2D ? "Class 3" : "Class 4";
  const accuracyRange = has2D ? "±8–12%" : "±15–25%";
  const city = project.city || guestCity || "Toshkent";
  const regF = city === "Toshkent" ? 1.08 : (city === "Samarqand" || city === "Buxoro" ? 0.98 : 0.92);
  const wallMult = { brick: 1.0, gazoblock: 0.9, monolith: 1.08 }[project.wallType] || 1.0;
  const seisMult = Number(project.seismicZone || 8) >= 9 ? 1.18 : Number(project.seismicZone || 8) >= 8 ? 1.1 : 1.0;
  const benchMin = Math.round(2900000 * regF * wallMult * seisMult);
  const benchMax = Math.round(4200000 * regF * wallMult * seisMult);
  const benchMid = Math.round((benchMin + benchMax) / 2);
  const deviationPct = Math.round(((actualPerSqm - benchMid) / Math.max(1, benchMid)) * 100);
  let status = "passed";
  let badgeText = "Bozor me’yorida";
  if (actualPerSqm < benchMin * 0.92) {
    status = "warn";
    badgeText = "Bozordan past";
  } else if (actualPerSqm > benchMax * 1.08) {
    status = "info";
    badgeText = "Yuqori segment";
  }
  const wallMap = { brick: "Pishiq g‘isht", gazoblock: "Gazoblok", monolith: "Monolit" };
  return {
    standardRef: "AACE 31R-03 + SHNK",
    estimateClass,
    accuracyRange,
    classDesc: has2D ? "2D Chizma QTO + SHNK bozor bazasi" : "Maydon normativi",
    benchmark: {
      actualPerSqm,
      benchMin,
      benchMax,
      benchMid,
      deviationPct,
      status,
      badgeText,
      note: `1 m² narxi (${actualPerSqm.toLocaleString("uz-UZ")} so‘m) ${city} bozor diapazoni (${(benchMin / 1e6).toFixed(1)}–${(benchMax / 1e6).toFixed(1)} mln/m²) bilan solishtirildi.`
    },
    reviewChecks: [
      { key: "qto", label: has2D ? "2D QTO geometriya" : "Maydon normativi", status: has2D ? "ok" : "warn", detail: has2D ? `Devorlar va proyomlar 2D chizmadan olingan` : "2D reja kiritilmagan" },
      { key: "stairs", label: floors >= 2 ? "Qavatlararo bog‘lanish" : "1-qavat konstruksiyasi", status: floors >= 2 && Number(geo.stairsCount || 0) === 0 ? "warn" : "ok", detail: "Karkas va yuklama nazorati" },
      { key: "openings", label: "Tabiiy yorug‘lik / Proyom", status: "ok", detail: `${geo.windowsCount || 0} deraza · ${geo.doorsCount || 0} eshik` },
      { key: "seismic", label: "Seysmik va zaxira nazorati", status: "ok", detail: `${project.seismicZone || 8} ball zaxira` }
    ],
    basisOfEstimate: {
      scopeBasis: has2D ? "2D Studio vektor rejasi (devor, deraza/eshik, nam va quruq zonalar)" : "Umumiy maydon va qavatlar normativi",
      pricingBasis: String(data?.marketPricing?.summaryLabel || "SHNK bozor bazaviy narxlari").replace(/\s+va\s+Logova/gi, "").replace(/\s*\/\s*Logova/gi, ""),
      assumptions: [`Devor: ${wallMap[project.wallType] || "Pishiq g‘isht"}`, `Seysmika: ${project.seismicZone || 8} ball`, `Shahar: ${city}`],
      allowances: "Beton +3%, Devor/Sement +5%, Tom +6–14%, Armatura +10%, Kabel/Truba +12%",
      exclusions: "Yer uchastkasi qiymati, tashqi kommunal tarmoqlarga ulanish (TU), mebel va landshaft ishlari kiritilmagan."
    }
  };
}

function isEstimateUnlocked() {
  // ponytail: paywall temporarily disabled per user request; restore `Boolean(currentUser?.isPremium || currentUser?.isAdmin)` to re-enable
  return true;
}

function buildExtraPassportSectionsHtml(plan) {
  const { project = {}, boq = null, plan2d = null } = plan || {};
  const floorsList = Array.isArray(plan2d?.floors) && plan2d.floors.length ? plan2d.floors : [];
  const f0 = floorsList[0];
  const floorsCount = Math.max(1, Number(project.floors || floorsList.length || 1));
  const floorH = Number(plan2d?.metadata?.floorHeightM || project.floorHeight || 2.95);
  const totalArea = Math.round(boq?.geometrySummary?.totalFloorAreaM2 || (Number(project.area || 0) * floorsCount));
  const footArea = Math.round(Number(f0?.areaM2 || project.area || (totalArea / floorsCount)));
  const wallLabel = { brick: "Pishiq g‘isht", gazoblock: "Gazoblok", monolith: "Monolit beton" }[project.wallType] || "Pishiq g‘isht";
  const roofLabel = { metal: "Metall cherepitsa / Proflist", soft: "Yumshoq tom (shinglas)", flat: "Yassi tom (monolit)" }[project.roofType] || "Metall cherepitsa";

  // 1. Live 3D snapshot (or existing saved snapshot)
  let snap3d = plan?.snapshot3d || "";
  if (!snap3d) {
    try {
      const cvs = byId("resultViewer3d")?.querySelector("canvas");
      if (cvs) snap3d = cvs.toDataURL("image/png");
    } catch (_e) {}
  }
  const view3dHtml = snap3d
    ? `<div class="box" style="margin:14px 0;background:#fff"><h3 style="margin:0 0 8px">Bino tashqi ko‘rinishi (3D)</h3><img src="${snap3d}" alt="3D ko‘rinish" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid #DCE4EF"/></div>`
    : "";

  // 2. TEI + Room Schedule
  const roomRows = [];
  floorsList.forEach((fl, fi) => {
    (fl.rooms || []).forEach(r => {
      const name = escapeHtml(r.label || r.name || "Xona");
      const area = Number(r.areaM2 || (Number(r.width || 0) * Number(r.depth || 0))).toFixed(1);
      const dims = (Number(r.width) > 0 && Number(r.depth) > 0)
        ? `${Number(r.width).toFixed(2)} × ${Number(r.depth).toFixed(2)} m`
        : "—";
      roomRows.push(`<tr><td>${roomRows.length + 1}</td><td>${fi + 1}-qavat</td><td>${name}</td><td><b>${area} m²</b></td><td>${dims}</td></tr>`);
    });
  });
  const teiAndRoomsHtml = `
    <div style="display:grid;grid-template-columns:1fr 1.35fr;gap:14px;margin:16px 0;align-items:start">
      <div>
        <h3 style="margin:0 0 8px">Texnik-iqtisodiy ko‘rsatkichlar</h3>
        <table style="margin:0">
          <tbody>
            <tr><td>Qurilish osti maydoni (1-qavat)</td><td><b>${footArea} m²</b></td></tr>
            <tr><td>Umumiy bino maydoni</td><td><b>${totalArea} m²</b></td></tr>
            <tr><td>Qavatlar soni</td><td><b>${floorsCount} qavat</b></td></tr>
            <tr><td>Qavat balandligi</td><td><b>${floorH.toFixed(2)} m</b></td></tr>
            <tr><td>Devor konstruksiyasi</td><td><b>${escapeHtml(wallLabel)}</b></td></tr>
            <tr><td>Tom yopma turi</td><td><b>${escapeHtml(roofLabel)}</b></td></tr>
            <tr><td>Seysmik hudud</td><td><b>${Number(project.seismicZone || 8)} ball</b></td></tr>
          </tbody>
        </table>
      </div>
      <div>
        <h3 style="margin:0 0 8px">Xonalar tasnifi</h3>
        <table style="margin:0">
          <thead><tr><th>№</th><th>Qavat</th><th>Xona nomi</th><th>Maydon</th><th>O‘lchami</th></tr></thead>
          <tbody>${roomRows.length ? roomRows.join("") : `<tr><td colspan="5">Xonalar 2D rejadan hisoblanadi (${project.rooms || "-"} ta xona)</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;

  // 3. Poydevor rejasi + Bino old fasadi + Qirqim 1-1 SVG (derived from 2D bounds/walls)
  let minX = 0, maxX = 12, minY = 0, maxY = 10;
  const walls0 = Array.isArray(f0?.walls) ? f0.walls : [];
  if (walls0.length) {
    const xs = walls0.flatMap(w => [Number(w.x1), Number(w.x2)]).filter(Number.isFinite);
    const ys = walls0.flatMap(w => [Number(w.y1), Number(w.y2)]).filter(Number.isFinite);
    if (xs.length && ys.length) {
      minX = Math.min(...xs); maxX = Math.max(...xs);
      minY = Math.min(...ys); maxY = Math.max(...ys);
    }
  }
  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  const fScale = Math.min(340 / spanX, 220 / spanY);
  const fOx = (440 - spanX * fScale) / 2;
  const fOy = (280 - spanY * fScale) / 2;
  const fsx = v => +(fOx + (v - minX) * fScale).toFixed(1);
  const fsy = v => +(fOy + (v - minY) * fScale).toFixed(1);
  const foundWallsSvg = walls0.length
    ? walls0.map(w => {
        const x1 = fsx(w.x1), y1 = fsy(w.y1), x2 = fsx(w.x2), y2 = fsy(w.y2);
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 1) return "";
        const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
        const tw = w.kind === "exterior" ? 13 : 8;
        return `<g transform="translate(${x1},${y1}) rotate(${ang.toFixed(1)})"><rect x="${(-tw / 2).toFixed(1)}" y="${(-tw / 2).toFixed(1)}" width="${(len + tw).toFixed(1)}" height="${tw}" fill="#E2E8F0" stroke="#1E3A8A" stroke-width="1.2"/></g>`;
      }).join("")
    : `<rect x="70" y="55" width="300" height="170" fill="none" stroke="#1E3A8A" stroke-width="12"/><rect x="70" y="55" width="300" height="170" fill="none" stroke="#93C5FD" stroke-width="6"/>`;
  const foundationSvg = `<svg viewBox="0 0 440 290" width="100%" style="background:#fff;border:1px solid #DCE4EF;border-radius:8px">
    <text x="220" y="20" text-anchor="middle" font-size="13" font-weight="800" fill="#11182B">Poydevor rejasi (Lentali temir-beton)</text>
    ${foundWallsSvg}
    <line x1="${fsx(minX)}" y1="${fsy(maxY) + 22}" x2="${fsx(maxX)}" y2="${fsy(maxY) + 22}" stroke="#11182B" stroke-width="1"/>
    <text x="${((fsx(minX) + fsx(maxX)) / 2).toFixed(1)}" y="${fsy(maxY) + 18}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#11182B">${Math.round(spanX * 1000)} mm</text>
  </svg>`;

  // Front facade elevation SVG
  const wallPxW = 320;
  const plinthPx = 14;
  const flPx = 58;
  const totalWallPx = flPx * floorsCount;
  const roofH = project.roofType === "flat" ? 10 : 48;
  const baseLineY = 232;
  const wallTopY = baseLineY - plinthPx - totalWallPx;
  const frontOps = (f0?.openings || []).filter(op => op.orientation === "horizontal" && Number(op.cy || 0) >= (minY + spanY * 0.65));
  const winCount = Math.max(3, Math.min(5, frontOps.filter(o => o.kind === "window").length || 4));
  const facadeWins = Array.from({ length: winCount }, (_, i) => {
    const wx = 78 + i * (276 / winCount);
    const isDoor = i === 0;
    return Array.from({ length: floorsCount }, (__, fi) => {
      const fy = baseLineY - plinthPx - fi * flPx - (isDoor && fi === 0 ? 44 : 42);
      const fh = (isDoor && fi === 0) ? 44 : 28;
      return `<rect x="${wx.toFixed(1)}" y="${fy}" width="${isDoor && fi === 0 ? 28 : 34}" height="${fh}" fill="${isDoor && fi === 0 ? "#475569" : "#BFDBFE"}" stroke="#11182B" stroke-width="1.4"/>`;
    }).join("");
  }).join("");
  const roofShape = project.roofType === "flat"
    ? `<rect x="54" y="${wallTopY - roofH}" width="${wallPxW + 12}" height="${roofH}" fill="#475569" stroke="#11182B" stroke-width="1.4"/>`
    : `<polygon points="48,${wallTopY} ${60 + wallPxW / 2},${wallTopY - roofH} ${60 + wallPxW + 12},${wallTopY}" fill="#475569" stroke="#11182B" stroke-width="1.5"/>`;
  const ridgeLevel = (floorsCount * floorH + (project.roofType === "flat" ? 0.35 : 1.65)).toFixed(3);
  const facadeSvg = `<svg viewBox="0 0 440 290" width="100%" style="background:#fff;border:1px solid #DCE4EF;border-radius:8px">
    <text x="220" y="20" text-anchor="middle" font-size="13" font-weight="800" fill="#11182B">Bino old fasad ko‘rinishi</text>
    <line x1="28" y1="${baseLineY}" x2="412" y2="${baseLineY}" stroke="#11182B" stroke-width="1.8"/>
    <rect x="60" y="${baseLineY - plinthPx}" width="${wallPxW}" height="${plinthPx}" fill="#94A3B8" stroke="#11182B" stroke-width="1.3"/>
    <rect x="60" y="${wallTopY}" width="${wallPxW}" height="${totalWallPx}" fill="#F6EFE3" stroke="#11182B" stroke-width="1.4"/>
    ${facadeWins}
    ${roofShape}
    <text x="394" y="${baseLineY - 4}" text-anchor="end" font-size="10" font-weight="700" fill="#11182B">±0.000</text>
    <text x="394" y="${wallTopY + 4}" text-anchor="end" font-size="10" font-weight="700" fill="#11182B">+${(floorsCount * floorH).toFixed(3)}</text>
    <text x="394" y="${wallTopY - roofH + 10}" text-anchor="end" font-size="10" font-weight="700" fill="#11182B">+${ridgeLevel}</text>
    <text x="220" y="264" text-anchor="middle" font-size="10.5" font-weight="700" fill="#11182B">${Math.round(spanX * 1000)} mm</text>
  </svg>`;

  // Qirqim 1-1 SVG
  const sectionSvg = `<svg viewBox="0 0 920 250" width="100%" style="background:#fff;border:1px solid #DCE4EF;border-radius:8px;margin-top:14px">
    <text x="460" y="22" text-anchor="middle" font-size="13" font-weight="800" fill="#11182B">Qirqim 1-1 (Konstruktiv kesim)</text>
    <line x1="60" y1="205" x2="540" y2="205" stroke="#11182B" stroke-width="1.8"/>
    <rect x="115" y="195" width="24" height="34" fill="#94A3B8" stroke="#11182B" stroke-width="1.2"/>
    <rect x="445" y="195" width="24" height="34" fill="#94A3B8" stroke="#11182B" stroke-width="1.2"/>
    <rect x="120" y="95" width="16" height="100" fill="#E2E8F0" stroke="#11182B" stroke-width="1.3"/>
    <rect x="448" y="95" width="16" height="100" fill="#E2E8F0" stroke="#11182B" stroke-width="1.3"/>
    <rect x="120" y="195" width="344" height="10" fill="#CBD5E1" stroke="#11182B" stroke-width="1.1"/>
    <polygon points="98,95 292,50 486,95 466,95 292,58 118,95" fill="#475569" stroke="#11182B" stroke-width="1.3"/>
    <text x="58" y="203" font-size="10.5" font-weight="700" fill="#11182B">±0.000</text>
    <text x="58" y="227" font-size="10" font-weight="700" fill="#475569">-0.600</text>
    <text x="58" y="98" font-size="10.5" font-weight="700" fill="#11182B">+${(floorsCount * floorH).toFixed(3)}</text>
    <text x="58" y="56" font-size="10.5" font-weight="700" fill="#11182B">+${ridgeLevel}</text>
    <text x="292" y="224" text-anchor="middle" font-size="10.5" font-weight="700" fill="#11182B">${Math.round(spanX * 1000)} mm</text>
    <g transform="translate(565,55)" font-size="11.5" fill="#11182B">
      <text x="0" y="14" font-weight="800">Konstruksiya tarkibi:</text>
      <text x="0" y="38">1. Tom qoplamasi: ${escapeHtml(roofLabel)}</text>
      <text x="0" y="58">2. Issiqlik izolyatsiyasi: mineral vata (100–150 mm)</text>
      <text x="0" y="78">3. Tashqi devor: ${escapeHtml(wallLabel)}</text>
      <text x="0" y="98">4. Qavatlararo / pol plitasi: monolit beton</text>
      <text x="0" y="118">5. Poydevor: lentali temir-beton (B22.5 / B25)</text>
    </g>
  </svg>`;

  return `
    ${view3dHtml}
    ${teiAndRoomsHtml}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:14px 0">
      ${foundationSvg}
      ${facadeSvg}
    </div>
    ${sectionSvg}`;
}

function downloadProjectEstimate() {
  if (!requireRegisteredUser("Smeta hisobotini yuklab olish uchun ro‘yxatdan o‘ting.", "result")) return;
  if (!currentPlan?.project) {
    showToast("Avval loyiha smetasini yarating.", false);
    return;
  }
  if (!isEstimateUnlocked()) {
    openPremiumLimitModal(true);
    showToast("To‘liq smeta hisobotini yuklab olish uchun Premium faollashtiring.", false);
    return;
  }

  const { project, materials = [], costs = {}, aiText = "", boq = null } = currentPlan;
  const totalArea = Math.round(boq?.geometrySummary?.totalFloorAreaM2 || (Number(project.area || 0) * Number(project.floors || 1)));
  const sheets = buildBlueprintSheetsForPlan(currentPlan);
  const stampedSvgHtml = sheets.length
    ? sheets.map(sh => `<div class="sheetBreak"><h2>Arxitektura Rejasi — ${escapeHtml(sh.label)}</h2><div class="svgBox">${sh.svg}</div></div>`).join("")
    : "";
  const stageGroups = [
    { key: "poydevor", title: "1. Poydevor va karkas betoni materiallari" },
    { key: "karkas", title: "2. Devor ko‘tarish va qorishma materiallari" },
    { key: "tom", title: "3. Tom va issiqlik izolyatsiyasi materiallari" },
    { key: "muhandislik", title: "4. Elektr, santexnika va isitish tizimi" },
    { key: "pardoz", title: "5. Deraza, eshik va ichki pardoz materiallari" }
  ];
  const usedKeys = new Set();
  const stageSectionsHtml = stageGroups.map(sg => {
    const items = materials.filter(m => m.stage === sg.key);
    items.forEach(m => usedKeys.add(m.key));
    if (!items.length) return "";
    const subTotal = items.reduce((sum, m) => sum + Number(m.total || 0), 0);
    const rows = items.map(m => `<tr>
      <td><b>${escapeHtml(m.name)}</b>${m.type ? ` (${escapeHtml(m.type)})` : ""}<br><small>${escapeHtml(m.basis || "")}</small></td>
      <td><b>${Number(m.qty).toLocaleString("uz-UZ")} ${escapeHtml(m.unit)}</b></td>
      <td>${escapeHtml(m.packLabel || "-")}${m.wastePct ? ` (+${m.wastePct}% zaxira)` : ""}</td>
      <td>${money(m.total)}</td>
    </tr>`).join("");
    return `
      <tr class="stageHeadRow"><td colspan="4">${escapeHtml(sg.title)}</td></tr>
      ${rows}
      <tr class="stageSumRow"><td colspan="3"><b>Bosqich bo‘yicha materiallar jami:</b></td><td><b>${money(subTotal)}</b></td></tr>
    `;
  }).join("");
  const otherItems = materials.filter(m => !usedKeys.has(m.key));
  const otherHtml = otherItems.length
    ? `<tr class="stageHeadRow"><td colspan="4">Qo‘shimcha materiallar</td></tr>` + otherItems.map(m => `<tr>
        <td><b>${escapeHtml(m.name)}</b><br><small>${escapeHtml(m.basis || "")}</small></td>
        <td><b>${Number(m.qty).toLocaleString("uz-UZ")} ${escapeHtml(m.unit)}</b></td>
        <td>${escapeHtml(m.packLabel || "-")}</td>
        <td>${money(m.total)}</td>
      </tr>`).join("")
    : "";
  const boqGeoHtml = boq?.geometrySummary ? `
    <div class="kpi">
      <div class="box"><b>Devor uzunligi:</b><br>Tashqi ${boq.geometrySummary.extWallLenM} m · Ichki ${boq.geometrySummary.intWallLenM} m</div>
      <div class="box"><b>Sof devor &amp; Proyomlar:</b><br>${boq.geometrySummary.extNetWallAreaM2} m² · ${boq.geometrySummary.windowsCount} deraza (${boq.geometrySummary.windowsAreaM2} m²)</div>
      <div class="box"><b>Tom &amp; Nam zona:</b><br>Tom ${boq.geometrySummary.roofProjAreaM2} m² · Sanuzel ${boq.geometrySummary.wetAreaM2} m²</div>
    </div>` : "";
  const extraPassportHtml = buildExtraPassportSectionsHtml(currentPlan);
  const html = `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>IMORA Loyiha Pasporti va Bill of Quantities — ${totalArea} m²</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;max-width:980px;margin:28px auto;padding:0 20px;color:#11182B}
h1,h2{color:#11182B;border-bottom:3px solid #D48024;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin:18px 0}
th,td{border:1px solid #DCE4EF;padding:9px 12px;text-align:left;vertical-align:top}th{background:#11182B;color:#fff}
.stageHeadRow td{background:#FAF3EA;color:#11182B;font-weight:800;font-size:14px;border-top:2px solid #D48024}
.stageSumRow td{background:#F8FAFC;font-size:13px}
small{color:#526079}
.printBtn{background:#11182B;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:700;cursor:pointer;float:right}
@media print{.printBtn{display:none}}
.kpi{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0}.box{padding:12px;border:1px solid #E4C399;border-radius:10px;background:#FAF5EE}
.ai{white-space:pre-line;background:#F4F8FC;padding:14px;border-radius:10px;border:1px solid #DCE4EF}
.sheetBreak{margin-top:28px;page-break-before:always}
.svgBox{border:1px solid #DCE4EF;border-radius:10px;overflow:hidden;background:#fff}</style></head>
<body><button class="printBtn" onclick="window.print()">🖨 PDF sifatida chop etish</button>
<h1>IMORA — Loyiha Pasporti va Bill of Quantities</h1>
<p><b>Buyurtmachi:</b> ${escapeHtml(currentUser?.name || "")} (${escapeHtml(currentUser?.phone || "")}) · <b>Shahar:</b> ${escapeHtml(project.city)}</p>
<div class="kpi"><div class="box"><b>Maydon:</b><br>${totalArea} m² (${project.floors} qavat)</div>
<div class="box"><b>Umumiy smeta:</b><br>${money(costs.totalCost || 0)}</div>
<div class="box"><b>Materiallar jami:</b><br>${money(costs.materialTotal || 0)}</div></div>
${boqGeoHtml}
${extraPassportHtml}
<h2>Bill of Quantities — Bosqichlar bo‘yicha materiallar</h2>
<table><thead><tr><th>Bosqich va material nomi</th><th>Aniq miqdor</th><th>Qadoq / Zakup</th><th>Summasi</th></tr></thead><tbody>${stageSectionsHtml}${otherHtml}</tbody></table>
<h3>AI Muhandis Xulosasi</h3><div class="ai">${escapeHtml(aiText)}</div>${stampedSvgHtml}
<p style="margin-top:18px;font-size:12px;color:#64748B">AI yordamida tayyorlangan loyiha ma’lumotnomasi; rasmiy tasdiq va mutaxassis imzosini almashtirmaydi.</p></body></html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `imora-smeta-${totalArea}m2.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Smeta va barcha qavat chizmalari yuklab olindi!");
}

function handleDownload3DSnapshot() {
  if (!requireRegisteredUser("3D model rasmini yuklab olish uchun ro‘yxatdan o‘ting.", currentActivePage || "result")) return;
  if (typeof window.download3DSnapshot === "function") {
    window.download3DSnapshot();
  }
}

function buildPlanSignature(data) {
  const p = data?.project || {};
  const area = Math.round(Number(p.area || 0) * Number(p.floors || 1));
  const total = Math.round(Number(data?.costs?.totalCost || 0));
  return [
    String(p.city || "").trim().toLowerCase(),
    area,
    Number(p.floors || 1),
    Number(p.rooms || 0),
    String(p.style || "").trim().toLowerCase(),
    String(p.wallType || "").trim().toLowerCase(),
    String(p.foundationType || "").trim().toLowerCase(),
    String(p.roofType || "").trim().toLowerCase(),
    total
  ].join("|");
}

function dedupeSavedProjects(list) {
  const out = [];
  const seenIds = new Set();
  const seenSigs = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item !== "object") continue;
    const idKey = item.dbId ? `db:${item.dbId}` : (item.id ? `id:${item.id}` : "");
    const sig = buildPlanSignature(item.plan);
    if ((idKey && seenIds.has(idKey)) || (sig && seenSigs.has(sig))) continue;
    if (idKey) seenIds.add(idKey);
    if (sig) seenSigs.add(sig);
    out.push(item);
  }
  return out;
}

async function saveCurrentProjectManually() {
  if (!requireRegisteredUser("Loyihani profilingizga saqlash uchun ro‘yxatdan o‘ting.", "result")) return;
  if (!currentPlan?.project) {
    showToast("Avval loyiha smetasini yarating.", false);
    return;
  }
  const result = await saveProjectSnapshot(currentPlan);
  showToast(result?.alreadySaved ? "Ushbu loyiha allaqachon saqlangan!" : "Loyiha profilingizga saqlandi!");
}

async function saveProjectSnapshot(data) {
  if (!data?.project || !currentUser) return { saved: false };

  const sig = buildPlanSignature(data);
  const existingIdx = savedProjects.findIndex(
    p => (data._savedProjectId && p.id === data._savedProjectId) || buildPlanSignature(p.plan) === sig
  );
  if (existingIdx !== -1) {
    const existing = savedProjects[existingIdx];
    data._savedProjectId = existing.id;
    savedProjects[existingIdx] = { ...existing, plan: data };
    savedProjects = dedupeSavedProjects(savedProjects);
    localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects));
    renderHomeProjects();
    renderSavedProjects();
    return { saved: true, alreadySaved: true, item: savedProjects[existingIdx] };
  }

  const totalArea = Math.round(Number(data.project.area) * Number(data.project.floors));
  const title = `${totalArea} m² ${data.project.style || "uy"} loyihasi`;
  let item = {
    id: `PR-${Date.now().toString(36).toUpperCase()}`,
    title,
    city: currentUser.city || data.project.city || "Toshkent",
    createdAt: new Date().toISOString(),
    plan: data
  };

  try {
    const res = await postJson("/api/projects", { title, plan: data });
    if (res.projectLimit || res.managerContact) {
      syncUserProjectLimit(res.projectLimit, res.managerContact);
    }
    if (res.monthlyLimitReached || res.error) {
      if (res.monthlyLimitReached) openPremiumLimitModal(false);
      return { saved: false, monthlyLimitReached: Boolean(res.monthlyLimitReached), error: res.error };
    }
    if (res.project) item = res.project;
  } catch (_e) {}

  data._savedProjectId = item.id;
  savedProjects = dedupeSavedProjects([item, ...savedProjects]).slice(0, 12);
  localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects));
  renderHomeProjects();
  renderSavedProjects();
  return { saved: true, alreadySaved: false, item };
}

function projectCard(project, index, compact = false) {
  const data = project.plan || {};
  const p = data.project || {};
  const totalArea = Math.round(Number(p.area || 0) * Number(p.floors || 1));
  const totalCost = data.costs?.totalCost || 0;
  return `
    <div class="projectCard">
      <div class="projectImage">
        <span>🏠</span>
      </div>
      <div class="projectBody">
        <h3>${escapeHtml(project.title || "Uy loyihasi")}</h3>
        <p>${totalArea || "-"} m² · ${p.floors || "-"} qavat · ${escapeHtml(project.city || p.city || "")}</p>
        <span class="tag blue">${totalCost ? compactMillion(totalCost) : "Hisoblangan"}</span>
        ${compact ? "" : `
          <div class="projectActions">
            <button onclick="restoreProject(${index}, 'result')" class="ord">AI xulosa</button>
          </div>
        `}
      </div>
    </div>
  `;
}

function newProjectCard() {
  const limited = isMonthlyProjectLimitReached();
  return `
    <button class="projectCard newProject" onclick="startNewProjectOrLimit()">
      <span class="plus">${limited ? "💎" : "＋"}</span>
      <b>${limited ? "Limit tugadi · Premium olish" : "Yangi prayekt yaratish"}</b>
    </button>
  `;
}

function displayedProjects() {
  if (savedProjects.length) return savedProjects;
  if (!currentUser && currentPlan?.project) {
    const p = currentPlan.project;
    const totalArea = Math.round(Number(p.area || 0) * Number(p.floors || 1));
    return [{
      id: "GUEST-TRIAL",
      title: `${totalArea} m² ${p.style || "uy"} (Sinov)`,
      city: p.city || guestCity || "Toshkent",
      plan: currentPlan
    }];
  }
  return [];
}

function renderHomeProjects() {
  const box = byId("homeProjects");
  if (!box) return;
  const list = displayedProjects();
  const cards = list.slice(0, 3).map((project, index) => projectCard(project, index, true));
  box.innerHTML = cards.join("") + newProjectCard();
}

function renderSavedProjects() {
  const box = byId("savedProjects");
  if (!box) return;
  const list = displayedProjects();
  box.innerHTML = list.length
    ? list.map((project, index) => projectCard(project, index)).join("") + newProjectCard()
    : `<div class="emptyState"><h3>Hali saqlangan prayekt yo‘q.</h3><p>Planner orqali AI hisob-kitob qilsangiz, natija avtomatik shu yerga tushadi.</p></div>${newProjectCard()}`;
}

function restoreProject(index, target = "result") {
  const list = displayedProjects();
  const item = list[index];
  if (!item?.plan) return;
  currentPlan = item.plan;
  if (item.plan.plan2d) {
    window.__imoraPlan2D = item.plan.plan2d;
    window.__imoraPlan2DSvg = item.plan.plan2dSvg || "";
    syncPlannerInputsFrom2D(item.plan.plan2d, item.plan.plan2dSvg || "");
  }
  openPage(target);
  renderResult(currentPlan);
  if (target === "ai3d" && typeof build3D === "function") {
    setTimeout(() => build3D("viewer3d"), 60);
  }
}

window.__onImora3DSnapshot = function (snapUrl) {
  if (!snapUrl || !currentPlan) return;
  currentPlan.snapshot3d = snapUrl;
  const sig = buildPlanSignature(currentPlan);
  let changed = false;
  savedProjects = (savedProjects || []).map(p => {
    if ((currentPlan._savedProjectId && p.id === currentPlan._savedProjectId) || buildPlanSignature(p.plan) === sig) {
      changed = true;
      return { ...p, plan: { ...p.plan, snapshot3d: snapUrl } };
    }
    return p;
  });
  if (changed) {
    try { localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects)); } catch (_e) {}
    if (currentActivePage === "home") renderHomeProjects();
    if (currentActivePage === "projects") renderSavedProjects();
  }
};

function drawPlan(project) {
  const svg = byId("floorPlan");
  if (!svg) return;

  const floorArea = Number(project.area);
  const floors = Number(project.floors);
  const totalArea = floorArea * floors;
  const roomCount = Number(project.rooms);

  svg.innerHTML = `
    <rect width="560" height="340" fill="#F8FBFF"/>
    <rect x="22" y="22" width="516" height="286" fill="none" stroke="#D48024" stroke-width="3"/>
  `;

  addSvgRoom(svg, 35, 35, 200, 112, "Mehmonxona", Math.round(floorArea * 0.22));
  addSvgRoom(svg, 235, 35, 135, 112, "Oshxona", Math.round(floorArea * 0.15), "room2");
  addSvgRoom(svg, 370, 35, 150, 75, "Hammom", Math.max(7, Math.round(floorArea * 0.05)), "room2");
  addSvgRoom(svg, 370, 110, 150, 185, "Yotoqxona", Math.round(floorArea * 0.14));
  addSvgRoom(svg, 35, 147, 155, 148, "Yotoqxona 2", Math.round(floorArea * 0.13));
  addSvgRoom(svg, 190, 147, 180, 148, "Koridor/Garaj", Math.round(floorArea * 0.18), "room2");

  svg.innerHTML += `
    <text x="280" y="328" fill="#526079" font-size="13" text-anchor="middle">
      ${Math.round(totalArea)} m² umumiy · ${floors} qavat · ${roomCount} xona · ${escapeHtml(project.style)}
    </text>
  `;
}

function addSvgRoom(svg, x, y, width, height, name, area, className = "room") {
  svg.innerHTML += `
    <rect class="${className}" x="${x}" y="${y}" width="${width}" height="${height}" rx="8"/>
    <text x="${x + width / 2}" y="${y + height / 2 - 5}" fill="#11182B" font-size="14" text-anchor="middle">${name}</text>
    <text x="${x + width / 2}" y="${y + height / 2 + 14}" fill="#D48024" font-size="12" text-anchor="middle">${area} m²</text>
  `;
}

function switchPlannerTab(tab) {
  document.querySelectorAll(".pTab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.ptab === tab);
  });
  document.querySelectorAll(".pTabPanel").forEach(panel => {
    panel.classList.toggle("hidden", panel.id !== `ptab-${tab}`);
  });
}

function appendPromptTag(text) {
  const el = byId("prompt");
  if (!el) return;
  const current = el.value.trim();
  if (current.toLowerCase().includes(text.toLowerCase())) return;
  el.value = current ? `${current} ${text}` : text;
}

function renderResult(data) {
  if (data?.project) {
    try { sessionStorage.setItem("imora_current_plan", JSON.stringify(data)); } catch (_e) {}
  }
  selectedResultTierKey = "";
  drawPlan(data.project);
  renderProjectOutput(data);

  const { costs, prediction, project } = data;
  const totalArea = Math.round(project.area * project.floors);

  setText("rTotal", compactMillion(costs.totalCost));
  setText("rDuration", `${prediction.months} oy`);
  setText("rWorkers", `${prediction.workers} ta`);
  setText("rArea", `${totalArea} m²`);

  setText("totalCost", compactMillion(costs.totalCost));
  setText("materialCost", compactMillion(costs.materialTotal));
  setText("workersCount", `${prediction.workers} ta`);
  setText("duration", `${prediction.months} oy`);

  renderCostBreakdown(costs);
  renderNeedsList(data.materials);
  renderMaterialsTable(data.materials, data.suppliers[0]);
  renderSuppliers(data.suppliers);
  renderTools(data.tools);
  renderMasters(data.masters);
  renderStages(prediction.stages);
  renderAiInsight(data.aiText);

  const badge = byId("aiProviderBadge");
  if (badge) {
    const labelMap = {
      gemini: `Gemini AI · ${data.aiModel || ""}`.trim(),
      openai: `OpenAI · ${data.aiModel || ""}`.trim(),
      "rule-engine": "IMORA SHNK Rule-Engine"
    };
    badge.textContent = labelMap[data.aiProvider] || "AI xulosa";
  }
  const ansBox = byId("aiFollowupAnswer");
  if (ansBox) {
    ansBox.classList.add("hidden");
    ansBox.textContent = "";
  }
}

async function askAiFollowup() {
  if (!requireRegisteredUser("AI maslahatchi bilan davomiy savol-javob uchun ro‘yxatdan o‘ting.", "result")) return;
  const input = byId("aiFollowupInput");
  const btn = byId("aiFollowupBtn");
  const ansBox = byId("aiFollowupAnswer");
  const question = input?.value.trim() || "";
  if (!question) {
    showToast("Savolingizni yozing.", false);
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Javob yozilmoqda...";
  }
  if (ansBox) {
    ansBox.classList.remove("hidden");
    ansBox.innerHTML = `<div class="inlineLoadPill"><span class="miniSpin" aria-hidden="true"></span><span>IMORA AI loyihangiz kontekstini tahlil qilmoqda...</span></div>`;
  }
  try {
    const data = await postJson("/api/ai/ask", {
      question,
      planContext: currentPlan
    });
    if (data.error) {
      if (ansBox) ansBox.textContent = data.error;
    } else if (ansBox) {
      ansBox.textContent = data.answer || "";
    }
  } catch (_e) {
    if (ansBox) ansBox.textContent = "AI bilan bog‘lanishda xatolik.";
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "AI dan so‘rash";
    }
  }
}

let selectedResultTierKey = "";
let activeResultVisualMode = "3d";

function renderAiInsight(text) {
  const box = byId("aiText");
  if (!box) return;

  const raw = String(text || "").trim();
  if (!raw) {
    box.textContent = "AI xulosa hali tayyor emas.";
    return;
  }

  const lines = raw
    .split(/\n+/)
    .map(l => l.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter(l => l.length > 14 && !/^ai xulosa/i.test(l));
  const bullets = (lines.length ? lines : [raw]).slice(0, 3);

  box.innerHTML = `<ul>${bullets.map(b => {
    const colonIdx = b.indexOf(":");
    if (colonIdx > 2 && colonIdx < 36) {
      return `<li><b>${escapeHtml(b.slice(0, colonIdx))}:</b> ${escapeHtml(b.slice(colonIdx + 1).trim())}</li>`;
    }
    return `<li>${escapeHtml(b)}</li>`;
  }).join("")}</ul>`;
}

function formatAiParagraph(value) {
  return escapeHtml(value)
    .replace(/\n- /g, "<br><span>• </span>")
    .replace(/\n/g, "<br>");
}

function switchResultVisual(mode) {
  activeResultVisualMode = mode === "2d" ? "2d" : "3d";
  const pane3d = byId("result3dPane");
  const pane2d = byId("result2dPane");
  pane3d?.classList.toggle("hidden", activeResultVisualMode !== "3d");
  pane2d?.classList.toggle("hidden", activeResultVisualMode !== "2d");
  document.querySelectorAll(".resSwitchBtn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mode === activeResultVisualMode);
  });
  if (activeResultVisualMode === "3d" && typeof window.build3D === "function") {
    setTimeout(() => window.build3D("resultViewer3d"), 40);
  }
}

function selectResultTier(tierKey) {
  selectedResultTierKey = tierKey;
  if (currentPlan) renderProjectOutput(currentPlan);
}

function renderProjectOutput(data) {
  const box = byId("projectOutput");
  if (!box) return;

  byId("resultIntroHead")?.classList.add("hidden");
  const { project, costs, prediction, stageCosts = [], tiers = [], promptAnalysis } = data;
  const totalArea = Math.round(data.boq?.geometrySummary?.totalFloorAreaM2 || (Number(project.area) * Number(project.floors)));
  const recKey = promptAnalysis?.recommendedTier || "standart";
  const activeTierKey = selectedResultTierKey || recKey;
  const selectedTier = tiers.find(t => t.key === activeTierKey) || tiers.find(t => t.key === recKey);
  const displayCost = selectedTier?.cost || costs.totalCost || 0;
  const baseTotal = Math.max(1, costs.totalCost || displayCost);
  const scaleRatio = displayCost / baseTotal;
  const totalStageSum = Math.max(1, stageCosts.reduce((s, st) => s + Number(st.cost || 0), 0));
  const rawSvg = data.plan2dSvg || window.__imoraPlan2DSvg || "";
  const floors = Math.max(1, Number(project.floors || 1));
  const blueprintSheets = buildBlueprintSheetsForPlan({ ...data, plan2dSvg: rawSvg });
  activeBlueprintFloorIndex = 0;
  const floorViewButtonsHtml = Array.from({ length: Math.min(5, floors) }, (_, idx) =>
    `<button type="button" class="res3dBtn" data-view="floor${idx + 1}" onclick="set3DFloorView('floor${idx + 1}')">${idx + 1}-qavat</button>`
  ).join("");
  window.__imoraExpectedFloors = floors;
  if (data.plan2d && Array.isArray(data.plan2d.floors) && data.plan2d.floors.length) {
    window.__imoraPlan2D = data.plan2d;
  }
  if (typeof window.setPlannerParam === "function") {
    window.setPlannerParam("floors", floors);
    if (project.style) window.setPlannerParam("style", project.style);
    if (project.wallType) window.setPlannerParam("wallType", project.wallType);
    if (project.roofType) window.setPlannerParam("roofType", project.roofType);
  }
  const val = getPlanValidation(data);
  const benchPerSqmMln = (val.benchmark.actualPerSqm / 1e6).toFixed(2);
  const benchMinMln = (val.benchmark.benchMin / 1e6).toFixed(1);
  const benchMaxMln = (val.benchmark.benchMax / 1e6).toFixed(1);

  const unlocked = isEstimateUnlocked();
  const blurCls = unlocked ? "" : "imoraBlurVal";
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="resExecBar">
      <div class="resExecLeft">
        <h2 class="resExecTitle">${floors} qavatli uy · ${totalArea} m² · ${escapeHtml(project.city || guestCity || "Toshkent")}</h2>
        <div class="resExecPills">
          <span class="resKpiPill gold">Umumiy smeta: <b>${compactMillion(displayCost)} so‘m</b></span>
        </div>
      </div>
      <div class="resExecActions">
        <button type="button" class="btn ghost small" onclick="saveCurrentProjectManually()">Saqlash</button>
        <button type="button" class="btn small" onclick="downloadProjectEstimate()">Chop etish / PDF</button>
      </div>
    </div>

    <div class="resExecSplit">
      <div class="resLeftCol">
        <div class="resVisualCard">
          <div class="resVisualViewport">
            <div id="result3dPane">
              <div id="resultViewer3d" class="res3dStage"></div>
              <div id="resSunPopover" class="resSunPopover hidden">
                <label class="sunSliderWrap">
                  <span>☀️ Soat:</span>
                  <input id="res3dSunSlider" type="range" min="6" max="21" step="0.25" value="15.5" oninput="set3DSunHour(this.value)">
                  <b id="res3dSunTime">15:30</b>
                </label>
                <div class="resCamChips">
                  <button type="button" class="res3dBtn" onclick="set3DCameraPreset('facade')">Fasad</button>
                  <button type="button" class="res3dBtn" onclick="set3DCameraPreset('courtyard')">Hovli</button>
                  <button type="button" class="res3dBtn" onclick="set3DCameraPreset('top')">Tepadan</button>
                </div>
              </div>
              <div class="res3dControls">
                <button type="button" class="res3dBtn active" data-view="all" onclick="set3DFloorView('all')">Fasad</button>
                ${floorViewButtonsHtml}
                <button type="button" class="res3dBtn" data-view="cutaway" onclick="set3DFloorView('cutaway')">Tomni yechish</button>
                <button type="button" class="res3dBtn" id="res3dSunBtn" onclick="toggleResSunPopover()">Quyosh</button>
                <button type="button" class="res3dBtn" onclick="handleDownload3DSnapshot()">Snapshot</button>
                <button type="button" class="res3dBtn" onclick="openPage('ai3d')">AR</button>
              </div>
            </div>
          </div>
        </div>

        <div id="result2dPane" class="res2dCard">
          <div class="blueprintDraftOverlay">
            <div class="blueprintDraftScan"></div>
            <div class="aiSpinRing" aria-hidden="true"></div>
            <b>Arxitektura rejasi chizilmoqda...</b>
          </div>
          <div class="res2dTopBar">
            <span class="badge">Arxitektura chizmasi</span>
            <div class="resExportMenu">
              <button type="button" class="btn small" onclick="downloadStampedBlueprint('pdf')">PDF (A3)</button>
              <button type="button" class="btn ghost small" onclick="downloadStampedBlueprint('svg')">SVG</button>
            </div>
          </div>
          ${blueprintSheets.length > 1
            ? `<div class="res2dFloorBar">
                <div class="res2dFloorPills">${blueprintSheets.map((sh, idx) => `<button type="button" class="res2dFloorBtn ${idx === 0 ? "active" : ""}" data-floor="${idx}" onclick="scrollToBlueprintFloor(${idx})">${escapeHtml(sh.label)}</button>`).join("")}</div>
                <small style="color:var(--muted)">Yon tomonga surib barcha ${blueprintSheets.length} qavat rejasini ko‘ring →</small>
              </div>
              <div id="res2dSideScroll" class="stampedSideScroll">
                ${blueprintSheets.map((sh, idx) => `<div class="stampedSheetSlide" data-floor-idx="${idx}"><div class="stampedPreviewWrap">${sh.svg}</div></div>`).join("")}
              </div>`
            : (blueprintSheets[0]?.svg
                ? `<div class="stampedPreviewWrap">${blueprintSheets[0].svg}</div>`
                : `<div class="emptyState"><p>2D chizma hali yuklanmadi. Planner orqali qayta yarating.</p></div>`)
          }
        </div>
      </div>

      <div class="resRightCol">
        ${tiers.length ? `
          <div class="resCard">
            <h3>Loyiha paketi</h3>
            <div class="resTierGrid">
              ${tiers.map(tier => `
                <button type="button" class="resTierCard ${tier.key === activeTierKey ? "active" : ""}" onclick="selectResultTier('${escapeHtml(tier.key)}')">
                  <div class="resTierTop">
                    <b>${escapeHtml(tier.title)}</b>
                    ${tier.key === recKey ? `<span class="resTierBadge">Tavsiya</span>` : ""}
                  </div>
                  <div class="resTierCost">${compactMillion(tier.cost)} so‘m</div>
                  <small>${tier.perSqm.toLocaleString("uz-UZ")} so‘m / m²</small>
                  <p>${escapeHtml(tier.desc)}</p>
                </button>
              `).join("")}
            </div>
          </div>
        ` : ""}

        <div class="resCard resStagesCard">
          <div>
            <h3>Qurilish bosqichlari</h3>
            <div class="resStageList">
              ${stageCosts.map((st, idx) => {
                const stCost = Math.round(Number(st.cost || 0) * scaleRatio);
                const pct = Math.max(8, Math.round((Number(st.cost || 0) / totalStageSum) * 100));
                const stageTitle = String(st.name || "").replace(/^\d+\.\s*/, "");
                return `
                  <div>
                    <div class="resStageHead">
                      <span>${idx + 1}. ${escapeHtml(stageTitle)} — ${pct}%</span>
                      <b class="${blurCls}">${compactMillion(stCost)} so‘m</b>
                    </div>
                    <div class="resStageTrack"><div class="resStageFill" style="width:${pct}%"></div></div>
                  </div>
                `;
              }).join("")}
            </div>
            ${unlocked ? "" : `
              <div class="imoraPaywallBanner">
                <div>
                  <b>🔒 Batafsil smeta yopiq</b>
                  <small>Har bir bosqich va material summalarini ko‘rish hamda PDF yuklash uchun Premium oling.</small>
                </div>
                <button type="button" class="btn small" onclick="openPremiumLimitModal(true)">💎 Premium olish</button>
              </div>
            `}
          </div>

          <div class="resCtaGroup">
            <button type="button" class="resMarketCta" onclick="openPage('market')">To‘liq Material (Bill of Quantities) va Brigada tanlash →</button>
            <div class="resSubActions">
              <button type="button" class="btn ghost small" onclick="openMapPage('boq')">Eng yaqin do‘konlar</button>
              <button type="button" class="btn ghost small" onclick="downloadProjectEstimate()">📄 Basis of Estimate / PDF</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  if (activeResultVisualMode === "3d" && currentActivePage === "result" && typeof window.build3D === "function") {
    setTimeout(() => window.build3D("resultViewer3d"), 60);
  }
}

function renderCostBreakdown(costs) {
  const box = byId("costBreakdown");
  if (!box) return;

  const rows = [
    ["Materiallar", costs.materialTotal],
    ["Ustalar ish haqi", costs.workCost],
    ["Texnika ijarasi", costs.rentCost],
    ["Transport", costs.transportCost]
  ];
  const max = Math.max(...rows.map(row => row[1]), 1);

  box.innerHTML = rows.map(([label, value]) => `
    <div class="bd">
      <div class="bdtop"><span>${label}</span><b>${money(value)}</b></div>
      <div class="bar"><i style="width:${Math.round(value / max * 100)}%"></i></div>
    </div>
  `).join("") + `
    <div class="bd total">
      <div class="bdtop"><span>Jami</span><b>${money(costs.totalCost)}</b></div>
    </div>
  `;
}

function renderNeedsList(materials) {
  const box = byId("needsList");
  if (!box) return;

  box.innerHTML = materials.slice(0, 6).map(material => `
    <div class="need">
      <span class="nq">${material.qty.toLocaleString("uz-UZ")} ${escapeHtml(material.unit)}</span>
      <div>
        <b>${escapeHtml(material.name)}</b>
        <small>${escapeHtml(material.type)}</small>
      </div>
      <b class="np">${money(material.total)}</b>
    </div>
  `).join("");
}

function renderMaterialsTable(materials, _supplier) {
  const tableBody = byId("materialsBody");
  if (!tableBody) return;

  const unlocked = isEstimateUnlocked();
  const blurCls = unlocked ? "" : "imoraBlurVal";
  byId("materialCost")?.classList.toggle("imoraBlurVal", !unlocked);

  tableBody.innerHTML = materials.map((material, index) => {
    const offers = Array.isArray(material.marketOffers) ? material.marketOffers : [];
    const bestOffer = offers[0] || null;
    const src = material.priceSource;
    const isLiveSrc = Boolean(bestOffer && src && (src.sourceType === "city-market" || src.sourceType === "national-market"));
    const srcLabel = bestOffer
      ? String(src?.sourceLabel || "Marketplace do‘koni").replace(/\s*\/\s*Logova/gi, "")
      : "SHNK bazaviy hisobi (Bozorda hali yo‘q)";
    const liveTotal = bestOffer
      ? money(Math.round(Number(bestOffer.normalizedPrice || material.unitPrice || 0) * Number(material.qty || 1)))
      : "— so‘m";

    return `
      <tr>
        <td><b>${escapeHtml(material.name)}</b></td>
        <td>
          ${escapeHtml(material.type)}<br><small>${escapeHtml(material.basis || "")}</small>
          <br><span class="priceSourceTag ${isLiveSrc ? "live" : ""}">${escapeHtml(srcLabel)}</span>
        </td>
        <td>${material.qty.toLocaleString("uz-UZ")} ${escapeHtml(material.unit)}</td>
        <td><b>${escapeHtml(material.packLabel || "-")}</b>${material.wastePct ? `<br><small>+${material.wastePct}% zaxira</small>` : ""}</td>
        <td><b class="${bestOffer ? blurCls : ""}">${liveTotal}</b></td>
        <td>
          ${bestOffer
            ? `<b>${escapeHtml(bestOffer.business)}</b><br><small class="${blurCls}">${money(bestOffer.normalizedPrice)} / ${escapeHtml(material.unit)}</small><br><button type="button" class="marketChooseBtn" onclick="openMaterialOffersModal(${index})">Yetkazib beruvchilar (${offers.length})</button>`
            : `<span style="color:var(--muted)">Marketda hali yo‘q</span>`
          }
        </td>
        <td>
          ${bestOffer
            ? `<span class="status ok">Mavjud</span>`
            : `<span class="status warn">Tez orada qo‘shiladi</span>`
          }
        </td>
        <td>
          ${offers.length
            ? `<button type="button" class="ord" id="ord${index}" onclick="openMaterialOffersModal(${index})">Yetkazib beruvchini ko‘rish</button>`
            : `<span class="muted" style="font-size:12px">Tez orada</span>`
          }
        </td>
      </tr>
    `;
  }).join("");
}

function openMaterialOffersModal(materialIndex) {
  const material = currentPlan?.materials?.[materialIndex];
  const modal = byId("marketOfferModal");
  if (!material || !modal) return;

  const offers = Array.isArray(material.marketOffers) ? material.marketOffers : [];
  setText("offerModalTitle", `${material.name} — Do‘kon takliflari`);
  setText(
    "offerModalSub",
    `Kerakli hajm: ${Number(material.qty).toLocaleString("uz-UZ")} ${material.unit} (${material.packLabel || "-"}) · ${material.priceSource?.sourceLabel || "Bozor takliflari"}`
  );

  const list = byId("offerModalList");
  if (list) {
    list.innerHTML = offers.length
      ? offers.map((offer, oi) => {
          const estTotal = Math.round(Number(offer.normalizedPrice || material.unitPrice) * Number(material.qty || 1));
          const locked = !currentUser || offer.phoneLocked;
          return `
            <div class="offerStoreRow">
              <div>
                <b>${escapeHtml(offer.business)} · ${escapeHtml(offer.city)}</b>
                <small>${escapeHtml(offer.title)} · ${money(offer.price)} / ${escapeHtml(offer.unit)} (${money(offer.normalizedPrice)} / ${escapeHtml(material.unit)})</small>
                <small>Aloqa: ${locked ? "+998 •• ••• •• ••" : escapeHtml(offer.phone || "-")}</small>
              </div>
              <div style="text-align:right">
                <div style="font-weight:800;color:var(--navy);margin-bottom:6px">${money(estTotal)}</div>
                ${locked
                  ? `<button type="button" class="btn small" onclick="closeMaterialOffersModal(); requireRegisteredUser('Do‘kon raqamini ko‘rish va buyurtma berish uchun ro‘yxatdan o‘ting.', 'market')">🔓 Kirish / Buyurtma</button>`
                  : `<button type="button" class="ord" id="offerOrd_${materialIndex}_${oi}" onclick="orderMaterialFromOffer(${materialIndex}, ${oi})">Shu do‘kondan buyurtma</button>`
                }
              </div>
            </div>
          `;
        }).join("")
      : `<p>Bu material uchun hozircha mos do‘kon topilmadi.</p>`;
  }
  modal.classList.remove("hidden");
}

function closeMaterialOffersModal() {
  byId("marketOfferModal")?.classList.add("hidden");
}

async function orderMaterialFromOffer(materialIndex, offerIndex) {
  if (!requireRegisteredUser("Do‘kondan buyurtma berish uchun ro‘yxatdan o‘ting.", "market")) return;
  const material = currentPlan?.materials?.[materialIndex];
  const offer = material?.marketOffers?.[offerIndex];
  if (!material || !offer) return;

  const estTotal = Math.round(Number(offer.normalizedPrice || material.unitPrice) * Number(material.qty || 1));
  const btn = setButtonBusy(`offerOrd_${materialIndex}_${offerIndex}`);
  const result = await postJson("/api/order", {
    item: `${material.name} (${offer.title})`,
    qty: `${material.qty} ${material.unit}`,
    supplier: offer.business,
    price: estTotal,
    phone: offer.phone,
    listingId: offer.id,
    providerPhone: offer.phone,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Shu do‘kondan buyurtma";
    }
    return;
  }

  showToast(`${offer.business} ga buyurtma yuborildi (${result.order.id})`);
  markButtonDone(btn, "Buyurtma berildi");
}

function renderSuppliers(suppliers) {
  const box = byId("supplierCards");
  if (!box) return;

  const LEGACY_MOCK_NAMES = new Set(["Orange Build Market", "Farg‘ona Master Beton", "Samarqand House Pro"]);
  const realSuppliers = (Array.isArray(suppliers) ? suppliers : []).filter(s => s && !LEGACY_MOCK_NAMES.has(s.name));

  if (!realSuppliers.length) {
    box.innerHTML = `
      <div class="emptyState" style="grid-column:1/-1">
        <h3>Tasdiqlangan tadbirkorlar va brigadirlar qo‘shilmoqda</h3>
        <p>Hozircha hududingizda bu materiallar bo‘yicha tasdiqlangan e’lonlar kam. Marketplace bo‘limidan mavjud e’lonlarni ko‘ring yoki hamkor sifatida qo‘shiling.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn small" onclick="openPage('marketplace-all')">Marketplace ochish</button>
          <button type="button" class="btn ghost small" onclick="openPartnerGate()">Hamkor bo‘lish</button>
        </div>
      </div>
    `;
    return;
  }

  box.innerHTML = realSuppliers.slice(0, 6).map(supplier => {
    const locked = !currentUser || supplier.phoneLocked;
    const listingId = escapeHtml(supplier.primaryListingId || supplier.id || "");
    return `
      <div class="itemCard">
        <div class="mpCardTopRow">
          <span class="status ok">${escapeHtml(supplier.partnerRoleLabel || "Tasdiqlangan hamkor")}</span>
          <span class="badge">${escapeHtml(supplier.city || "")}</span>
        </div>
        <h3 style="margin-top:8px">${escapeHtml(supplier.name)}</h3>
        <p>${escapeHtml(supplier.delivery || "Kelishiladi")} · ${supplier.listingCount || 1} ta tasdiqlangan e’lon</p>
        ${Array.isArray(supplier.sampleTitles) && supplier.sampleTitles.length
          ? `<p><small>${escapeHtml(supplier.sampleTitles.join(", "))}</small></p>`
          : ""}
        <p><b>Telefon:</b> ${locked ? "+998 •• ••• •• ••" : escapeHtml(supplier.phone)}</p>
        <div class="adminActionRow">
          ${listingId
            ? `<button type="button" class="btn small" onclick="openMarketplaceDetailModal('${listingId}')">Yetkazib beruvchini ko‘rish</button>`
            : `<button type="button" class="btn small" onclick="openPage('marketplace-all')">Marketplace’da ko‘rish</button>`}
          ${locked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Hamkor raqamini ko‘rish uchun ro‘yxatdan o‘ting.', 'market')">Raqam</button>` : ""}
        </div>
      </div>
    `;
  }).join("");
}

function renderTools(tools) {
  const box = byId("toolsCards");
  if (!box) return;

  box.innerHTML = tools.map((tool, index) => `
    <div class="itemCard">
      <h3>${escapeHtml(tool.name)}</h3>
      <p>${escapeHtml(tool.purpose)}</p>
      <p><b>Tur:</b> ${escapeHtml(tool.category)}</p>
      <p><b>Kerak:</b> ${tool.qty} ta · <b>Muddat:</b> taxminan ${tool.days} kun</p>
      <p><b>Ijara:</b> ${money(tool.pricePerDay)} / kun</p>
      <p class="big">Jami: <b>${money(tool.total)}</b></p>
      <span class="status ok">Band qilish mumkin</span>
      <button class="ord wide" id="eq${index}" onclick="bookEquipment(${index})">Band qilish</button>
    </div>
  `).join("");
}

function renderMasters(masters) {
  const box = byId("mastersCards");
  if (!box) return;

  box.innerHTML = masters.map((master, index) => {
    const locked = !currentUser || master.phoneLocked;
    return `
    <div class="itemCard">
      <h3>${escapeHtml(master.role)}</h3>
      <p>${escapeHtml(master.city)} · ${master.rating} reyting</p>
      <p><b>Hajm:</b> ${escapeHtml(master.basis)}</p>
      <p><b>Narx:</b> ${money(master.rate)} / ${escapeHtml(master.unit)}</p>
      <p class="big">Jami: <b>${money(master.total)}</b></p>
      <span class="status ${master.available ? "ok" : "warn"}">${master.available ? "Band qilish mumkin" : "Hozir band"}</span>
      <p><b>Telefon:</b> ${locked ? "+998 •• ••• •• ••" : escapeHtml(master.phone)}</p>
      ${locked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Usta telefon raqamini ko‘rish uchun ro‘yxatdan o‘ting.', 'equipment')">🔓 Raqamni ko‘rish</button>` : ""}
      <button class="ord wide" id="ms${index}" ${master.available ? "" : "disabled"} onclick="bookMaster(${index})">
        ${master.available ? "Ustani band qilish" : "Navbatga yozilish"}
      </button>
    </div>
  `;
  }).join("");
}

function renderStages(stages) {
  const box = byId("stages");
  if (!box) return;

  box.innerHTML = stages.map((stage, index) => `
    <div class="stage"><b>${index + 1}</b><span>${escapeHtml(stage)}</span></div>
  `).join("");
}

function showToast(message, ok = true) {
  let toast = byId("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }

  toast.className = `toast ${ok ? "ok" : "bad"} show`;
  toast.textContent = message;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => toast.classList.remove("show"), 3800);
}

async function postJson(url, body, timeoutMs = 20000) {
  const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
  const response = await fetch(url, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    credentials: "same-origin",
    signal,
    body: JSON.stringify(body)
  });
  return response.json();
}

async function requestJson(url, options = {}) {
  const signal = options.signal || (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined);
  const response = await fetch(url, {
    credentials: "same-origin",
    signal,
    ...options,
    headers: authHeaders({ "Content-Type": "application/json", ...(options.headers || {}) })
  });
  return response.json();
}

function setButtonBusy(id, label = "...") {
  const button = byId(id);
  if (!button) return null;

  button.disabled = true;
  button.textContent = label;
  return button;
}

function markButtonDone(button, label) {
  if (!button) return;
  button.textContent = label;
  button.classList.add("done");
}

async function orderMaterial(index) {
  if (!requireRegisteredUser("Material buyurtma berish uchun ro‘yxatdan o‘ting.", "market")) return;
  const material = currentPlan?.materials?.[index];
  if (!material) return;

  const supplier = currentPlan.suppliers[0];
  const button = setButtonBusy(`ord${index}`);
  const result = await postJson("/api/order", {
    item: material.name,
    qty: `${material.qty} ${material.unit}`,
    supplier: supplier?.name,
    price: material.total,
    phone: supplier?.phone,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (button) {
      button.disabled = false;
      button.textContent = "Buyurtma";
    }
    return;
  }

  showToast(`${material.name} buyurtma qilindi (${result.order.id})`);
  markButtonDone(button, "Buyurtma berildi");
}

async function orderSupplier(index) {
  if (!requireRegisteredUser("Sotuvchidan buyurtma berish uchun ro‘yxatdan o‘ting.", "market")) return;
  const supplier = currentPlan?.suppliers?.[index];
  if (!supplier) return;

  const button = setButtonBusy(`sup${index}`);
  const result = await postJson("/api/order", {
    item: "Materiallar to‘plami",
    qty: "loyiha bo‘yicha",
    supplier: supplier.name,
    price: currentPlan.costs.materialTotal,
    phone: supplier.phone,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (button) {
      button.disabled = false;
      button.textContent = "Shu sotuvchidan buyurtma";
    }
    return;
  }

  showToast(`${supplier.name}ga buyurtma yuborildi (${result.order.id})`);
  markButtonDone(button, "Yuborildi");
}

async function bookEquipment(index) {
  if (!requireRegisteredUser("Texnikani band qilish uchun ro‘yxatdan o‘ting.", "equipment")) return;
  const tool = currentPlan?.tools?.[index];
  if (!tool) return;

  const button = setButtonBusy(`eq${index}`);
  const result = await postJson("/api/book", {
    kind: "equipment",
    target: tool.name,
    role: tool.category,
    days: tool.days,
    total: tool.total,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (button) {
      button.disabled = false;
      button.textContent = "Band qilish";
    }
    return;
  }

  showToast(`${tool.name} band qilindi (${result.booking.id})`);
  markButtonDone(button, "Band qilindi");
}

async function bookMaster(index) {
  if (!requireRegisteredUser("Ustani band qilish uchun ro‘yxatdan o‘ting.", "equipment")) return;
  const master = currentPlan?.masters?.[index];
  if (!master) return;

  const button = setButtonBusy(`ms${index}`);
  const result = await postJson("/api/book", {
    kind: "master",
    target: master.role,
    role: master.role,
    total: master.total,
    phone: master.phone,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (button) {
      button.disabled = false;
      button.textContent = "Ustani band qilish";
    }
    return;
  }

  showToast(`${master.role} band qilindi (${result.booking.id})`);
  markButtonDone(button, "Band qilindi");
}

function isOwnListing(item) {
  if (!currentUser) return false;
  if (item.userId && currentUser.id) return item.userId === currentUser.id;
  return Boolean(currentUser.phone) && (item.ownerPhone === currentUser.phone || item.phone === currentUser.phone);
}

function isFavoriteListing(id) {
  return favoriteListingIds.includes(String(id));
}

async function toggleFavoriteListing(id) {
  if (!requireRegisteredUser("Yoqtirgan e’lonlarni saqlash uchun ro‘yxatdan o‘ting.", "marketplace-all")) return;
  const strId = String(id);
  if (isFavoriteListing(strId)) {
    favoriteListingIds = favoriteListingIds.filter(itemId => itemId !== strId);
    showToast("Yoqtirganlardan olib tashlandi.");
  } else {
    favoriteListingIds = [strId, ...favoriteListingIds];
    showToast("Yoqtirganlarga saqlandi.");
  }

  localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(favoriteListingIds));
  renderListings();
  renderFavorites();

  if (currentUser && /^\d+$/.test(strId)) {
    try {
      await postJson(`/api/favorites/${strId}`, {});
    } catch (_e) {}
  }
}

function moderationBadge(modStatus) {
  const map = {
    draft: { label: "Qoralama", cls: "warn" },
    pending: { label: "Tekshiruvda", cls: "warn" },
    approved: { label: "Tasdiqlangan", cls: "ok" },
    rejected: { label: "Qaytarilgan", cls: "bad" },
    paused: { label: "To‘xtatilgan", cls: "warn" }
  };
  return map[modStatus] || map.pending;
}

function renderMasterCard(item) {
  const safeId = escapeHtml(item.id);
  const p = item.partner || {};
  const phoneLocked = !currentUser || item.phoneLocked;
  const kindBadge = p.masterKind === "brigade" ? `Brigada (${p.teamSize || 4} kishi)` : "Yakka usta";
  const avatar = p.avatarUrl || (item.photos && item.photos[0]) || "logo/imora-logo.jpg";
  const thumbs = (item.photos?.length ? item.photos : p.portfolioPhotos || []).slice(0, 3);
  const tags = (item.hashtags || []).slice(0, 4);
  const priceText = Number(item.price) > 0 ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m <small>/ ${escapeHtml(item.unit)}</small>` : "Kelishiladi";

  return `
    <div class="itemCard mpCard">
      <div class="mpCardTopRow">
        <div class="mpAvatarRow">
          <img class="mpAvatarImg" src="${escapeHtml(avatar)}" alt="${escapeHtml(item.business)}">
          <div>
            <span class="status warn">${kindBadge}</span>
            <h3 style="margin:4px 0 0">${escapeHtml(p.brigadeName || item.business)}</h3>
            <small style="color:var(--muted)">${escapeHtml(item.categoryName || item.typeLabel)} · ${escapeHtml(item.city)}</small>
          </div>
        </div>
        ${p.identityVerified ? `<span class="status ok" title="Shaxsi va malakasi alohida tekshirilgan">Tekshirilgan</span>` : ""}
      </div>
      <p><b>Xizmat:</b> ${escapeHtml(item.title)} · <b>Tajriba:</b> ${p.experienceYears || 1} yil</p>
      <div class="mpPriceLine">${priceText}</div>
      ${tags.length ? `<div class="mpHashtagRow">${tags.map(t => `<span class="mpHashtag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      ${thumbs.length ? renderThumbStrip(thumbs) : ""}
      <p style="font-size:12.5px;color:var(--muted)"><b>Tel:</b> ${phoneLocked ? "+998 •• ••• •• ••" : escapeHtml(item.phone)}</p>
      <div class="adminActionRow">
        <button type="button" class="btn small" onclick="openMarketplaceDetailModal('${safeId}')">Profilni ko‘rish</button>
        ${phoneLocked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Usta telefon raqamini olish uchun ro‘yxatdan o‘ting.', 'marketplace-all')">Raqam</button>` : ""}
      </div>
    </div>
  `;
}

function renderMaterialCard(item) {
  const safeId = escapeHtml(item.id);
  const canOrder = currentUser?.role !== "provider";
  const liked = isFavoriteListing(item.id);
  const phoneLocked = !currentUser || item.phoneLocked;
  const cover = item.photos?.[0] || "";
  const tags = (item.hashtags || []).slice(0, 4);

  return `
    <div class="itemCard mpCard">
      ${"" /* canOrder ? `<button class="favBtn ${liked ? "active" : ""}" onclick="toggleFavoriteListing('${safeId}')" title="Yoqtirganlarga saqlash">☆</button>` : "" */}
      ${cover ? `<img class="mpCardCoverImg" src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}">` : ""}
      <span class="status ${item.deliveryAvailable ? "ok" : "warn"}">${item.deliveryAvailable ? "Yetkazib berish bor" : "Olib ketish"}</span>
      <h3 style="margin-top:6px">${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
      <div class="mpPriceLine">${Number(item.price).toLocaleString("uz-UZ")} so‘m <small>/ ${escapeHtml(item.unit)}</small></div>
      ${tags.length ? `<div class="mpHashtagRow">${tags.map(t => `<span class="mpHashtag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      <div class="adminActionRow">
        <button type="button" class="btn ghost small" onclick="openMarketplaceDetailModal('${safeId}')">Batafsil ko‘rish</button>
        ${canOrder ? `<button type="button" class="ord" id="listingOrder-${safeId}" onclick="orderListing('${safeId}')">Buyurtma berish</button>` : ""}
        ${phoneLocked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Sotuvchi raqamini olish uchun ro‘yxatdan o‘ting.', 'marketplace-all')">Raqam</button>` : ""}
      </div>
    </div>
  `;
}

function renderRentalCard(item) {
  const safeId = escapeHtml(item.id);
  const canOrder = currentUser?.role !== "provider";
  const phoneLocked = !currentUser || item.phoneLocked;
  const cover = item.photos?.[0] || "";
  const availLabel = item.availabilityStatus === "busy" ? "Band" : "Mavjud";
  const opLabel = item.withOperator === true ? "Operator bilan" : (item.withOperator === false ? "Operatorsiz" : "Operator kelishiladi");

  return `
    <div class="itemCard mpCard">
      ${cover ? `<img class="mpCardCoverImg" src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}">` : ""}
      <div class="mpCardTopRow">
        <span class="status ${item.availabilityStatus === "busy" ? "warn" : "ok"}">${availLabel}</span>
        <span class="badge">${opLabel}</span>
      </div>
      <h3>${escapeHtml(item.brandModel ? `${item.title} · ${item.brandModel}` : item.title)}</h3>
      <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
      <div class="mpPriceLine">${Number(item.price).toLocaleString("uz-UZ")} so‘m <small>/ ${escapeHtml(item.unit)}</small></div>
      ${item.minRentalPeriod ? `<p><b>Minimal muddat:</b> ${escapeHtml(item.minRentalPeriod)}</p>` : ""}
      <div class="adminActionRow">
        <button type="button" class="btn ghost small" onclick="openMarketplaceDetailModal('${safeId}')">Batafsil ko‘rish</button>
        ${canOrder ? `<button type="button" class="ord" id="listingOrder-${safeId}" onclick="orderListing('${safeId}')">Buyurtma / Band</button>` : ""}
        ${phoneLocked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Hamkor raqamini olish uchun ro‘yxatdan o‘ting.', 'marketplace-all')">Raqam</button>` : ""}
      </div>
    </div>
  `;
}

function listingCard(item, editable = false) {
  if (editable) {
    const safeId = escapeHtml(item.id);
    const mod = moderationBadge(item.moderationStatus || "pending");
    return `
      <div class="itemCard">
        <div class="mpCardTopRow">
          <span class="status ${mod.cls}">${mod.label}</span>
          <small style="color:var(--muted)">${item.viewsCount || 0} ko‘rish</small>
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.categoryName || item.typeLabel)} · ${escapeHtml(item.city)}</p>
        <p><b>Narx:</b> ${Number(item.price) > 0 ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${escapeHtml(item.unit)}` : "Kelishiladi"}</p>
        ${item.rejectionReason ? `<p style="color:#B91C1C;font-size:12.5px"><b>Qaytarish sababi:</b> ${escapeHtml(item.rejectionReason)}</p>` : ""}
        <div class="partnerTblActions mt">
          <button type="button" class="ord" onclick="openMarketplaceDetailModal('${safeId}', true)">Ko‘rish</button>
          <button type="button" class="ord" onclick="editListing('${safeId}')">Tahrirlash</button>
          ${item.moderationStatus === "approved" ? `<button type="button" class="ord" onclick="togglePartnerListingPause('${safeId}','pause')">To‘xtatish</button>` : ""}
          ${item.moderationStatus === "paused" ? `<button type="button" class="ord" onclick="togglePartnerListingPause('${safeId}','resume')">Yoqish</button>` : ""}
          <button type="button" class="ord danger" onclick="deleteListing('${safeId}')">O‘chirish</button>
        </div>
      </div>
    `;
  }
  const kind = item.listingKind || (item.type === "service" ? "service" : (item.type === "equipment" ? "rental" : "product"));
  if (kind === "service") return renderMasterCard(item);
  if (kind === "rental") return renderRentalCard(item);
  return renderMaterialCard(item);
}

function tabToDomain(tab) {
  if (tab === "service") return "master";
  if (tab === "rental") return "rental";
  return "material";
}

function toggleMarketplaceFiltersDrawer(forceState) {
  const box = byId("mpAdvancedFilters");
  const btn = byId("mpExtraFiltersToggle");
  if (!box) return;
  const open = typeof forceState === "boolean" ? forceState : box.classList.contains("hidden");
  box.classList.toggle("hidden", !open);
  btn?.classList.toggle("active", open);
}

function syncMarketplaceFilterOptions() {
  const domain = tabToDomain(activeMarketplaceTab);
  const cats = (marketplaceCatalog.categories || []).filter(c => c.domain === domain);
  const catSel = byId("mpFilterCategory");
  const itemSel = byId("mpFilterItem");
  if (catSel) {
    const prev = catSel.value;
    catSel.innerHTML = `<option value="">Barcha kategoriyalar</option>` +
      cats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
    if (cats.some(c => String(c.id) === prev)) catSel.value = prev;
  }
  onMarketplaceCategoryChange(false);

  byId("mpFilterMasterKind")?.classList.toggle("hidden", activeMarketplaceTab !== "service");
  byId("mpFilterExp")?.classList.toggle("hidden", activeMarketplaceTab !== "service");
  byId("mpFilterOperator")?.classList.toggle("hidden", activeMarketplaceTab !== "rental");
  byId("mpFilterAvailability")?.classList.toggle("hidden", activeMarketplaceTab !== "rental");
  byId("mpFilterDeliveryWrap")?.classList.toggle("hidden", activeMarketplaceTab !== "product");
  if (itemSel) itemSel.classList.toggle("hidden", activeMarketplaceTab === "rental");
}

function onMarketplaceCategoryChange(shouldFetch = true) {
  const domain = tabToDomain(activeMarketplaceTab);
  const catId = Number(inputValue("mpFilterCategory", 0));
  const itemSel = byId("mpFilterItem");
  if (itemSel) {
    const catIds = new Set((marketplaceCatalog.categories || []).filter(c => c.domain === domain).map(c => Number(c.id)));
    const items = (marketplaceCatalog.items || []).filter(i =>
      catId ? Number(i.category_id) === catId : catIds.has(Number(i.category_id))
    );
    itemSel.innerHTML = `<option value="">Barcha turlar</option>` +
      items.map(i => `<option value="${i.id}">${escapeHtml(i.name)}</option>`).join("");
  }
  if (shouldFetch) renderMarketplaceActiveTab();
}

function switchMarketplaceTab(tab) {
  activeMarketplaceTab = ["service", "product", "rental"].includes(tab) ? tab : "service";
  document.querySelectorAll(".mpTabBtn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mptab === activeMarketplaceTab);
  });
  syncMarketplaceFilterOptions();
  renderMarketplaceActiveTab();
}

let mpSearchDebounce = null;
function onMarketplaceSearchInput() {
  clearTimeout(mpSearchDebounce);
  mpSearchDebounce = setTimeout(() => renderMarketplaceActiveTab(), 220);
}

function resetMarketplaceFilters() {
  if (byId("listingSearch")) byId("listingSearch").value = "";
  if (byId("mpFilterCategory")) byId("mpFilterCategory").value = "";
  if (byId("mpFilterItem")) byId("mpFilterItem").value = "";
  if (byId("listingCityFilter")) byId("listingCityFilter").value = "all";
  if (byId("mpFilterMasterKind")) byId("mpFilterMasterKind").value = "all";
  if (byId("mpFilterUnit")) byId("mpFilterUnit").value = "all";
  if (byId("mpFilterExp")) byId("mpFilterExp").value = "0";
  if (byId("mpFilterOperator")) byId("mpFilterOperator").value = "all";
  if (byId("mpFilterAvailability")) byId("mpFilterAvailability").value = "all";
  if (byId("mpFilterDelivery")) byId("mpFilterDelivery").checked = false;
  if (byId("listingPriceMin")) byId("listingPriceMin").value = "";
  if (byId("listingPriceMax")) byId("listingPriceMax").value = "";
  if (byId("listingSortFilter")) byId("listingSortFilter").value = "newest";
  renderMarketplaceActiveTab();
}

let marketplaceRenderVersion = 0;
let marketplaceFetchController = null;
async function renderMarketplaceActiveTab() {
  const version = ++marketplaceRenderVersion;
  const tab = activeMarketplaceTab;
  const params = new URLSearchParams();
  params.set("kind", activeMarketplaceTab);
  const q = inputValue("listingSearch").trim();
  if (q) params.set("q", q);
  const catId = inputValue("mpFilterCategory", "");
  if (catId) params.set("categoryId", catId);
  const itemId = inputValue("mpFilterItem", "");
  if (itemId) params.set("itemId", itemId);
  const city = inputValue("listingCityFilter", "all");
  if (city !== "all") params.set("city", city);
  if (activeMarketplaceTab === "service") {
    const mk = inputValue("mpFilterMasterKind", "all");
    if (mk !== "all") params.set("masterKind", mk);
    const exp = inputValue("mpFilterExp", "0");
    if (Number(exp) > 0) params.set("expMin", exp);
  }
  if (activeMarketplaceTab === "rental") {
    const op = inputValue("mpFilterOperator", "all");
    if (op !== "all") params.set("withOperator", op);
    const av = inputValue("mpFilterAvailability", "all");
    if (av !== "all") params.set("availability", av);
  }
  if (activeMarketplaceTab === "product" && byId("mpFilterDelivery")?.checked) {
    params.set("deliveryAvailable", "true");
  }
  const unit = inputValue("mpFilterUnit", "all");
  if (unit !== "all") params.set("unit", unit);
  const pMin = inputValue("listingPriceMin").trim();
  const pMax = inputValue("listingPriceMax").trim();
  if (pMin) params.set("priceMin", pMin);
  if (pMax) params.set("priceMax", pMax);

  let items = [];
  marketplaceFetchController?.abort();
  const controller = new AbortController();
  marketplaceFetchController = controller;
  const directoryTask = getMasterDirectory();
  try {
    const res = await fetch(`/api/listings?${params.toString()}`, {
      headers: authHeaders(),
      credentials: "same-origin",
      signal: controller.signal
    });
    const data = await res.json();
    if (Array.isArray(data.listings)) items = data.listings;
    if (data.groupedCounts) marketplaceCounts = data.groupedCounts;
  } catch (_e) {
    if (controller.signal.aborted) return;
  }

  const directory = await directoryTask;
  if (version !== marketplaceRenderVersion || tab !== activeMarketplaceTab) return;
  currentListings = items;
  const masterTotal = (marketplaceCounts.service || 0) + directory.length;
  setText("mpTabCountService", String(masterTotal));
  setText("mpTabCountProduct", String(marketplaceCounts.product || 0));
  setText("mpTabCountRental", String(marketplaceCounts.rental || 0));

  const sortMode = inputValue("listingSortFilter", "newest");
  const sorted = items.slice().sort((a, b) => {
    if (sortMode === "price_asc") return Number(a.price || 0) - Number(b.price || 0);
    if (sortMode === "price_desc") return Number(b.price || 0) - Number(a.price || 0);
    if (sortMode === "views_desc") return Number(b.viewsCount || 0) - Number(a.viewsCount || 0);
    return 0;
  });

  const hint = byId("marketSearchCrossHint");
  if (hint) {
    if (q) {
      hint.textContent = `Qidiruv natijasi: Ustalar (${masterTotal}) · Materiallar (${marketplaceCounts.product || 0}) · Texnika (${marketplaceCounts.rental || 0})`;
      hint.classList.remove("hidden");
    } else {
      hint.classList.add("hidden");
    }
  }
  const directoryMatches = tab === 'service' ? filterMasterDirectory(directory, { q, city, catId, itemId, pMin, pMax, unit }) : [];
  const resultCount = sorted.length + directoryMatches.length;
  setText("marketResultCount", `Topildi: ${resultCount} ta natija`);

  const allBox = byId("allListings");
  if (allBox) {
    if (!resultCount) {
      allBox.innerHTML = `<div class="emptyState" style="grid-column:1/-1"><h3>Bu bo‘limda mos tasdiqlangan e’lon topilmadi.</h3><p>Boshqa tabni ko‘ring yoki filtrlarni tozalang.</p><button type="button" class="btn small" onclick="resetMarketplaceFilters()">Tozalash</button></div>`;
    } else {
      const combinedHtml = [
        ...sorted.map(item => listingCard(item)),
        ...directoryMatches.map(renderDirectoryMasterCard)
      ];
      const PAGE_SIZE = 24;
      window.__mpRemainingCards = combinedHtml.slice(PAGE_SIZE);
      allBox.innerHTML = combinedHtml.slice(0, PAGE_SIZE).join("") + (
        window.__mpRemainingCards.length
          ? `<div id="mpLoadMoreWrap" style="grid-column:1/-1;text-align:center;padding:12px 0"><button type="button" class="btn ghost small" onclick="loadMoreMarketplaceCards()">Ko‘proq ko‘rsatish (yana ${window.__mpRemainingCards.length} ta)</button></div>`
          : ""
      );
    }
  }
  window.renderEmbeddedMarketplaceMap?.(sorted);
}

function loadMoreMarketplaceCards() {
  const box = byId("allListings");
  const wrap = byId("mpLoadMoreWrap");
  if (!box || !Array.isArray(window.__mpRemainingCards) || !window.__mpRemainingCards.length) {
    wrap?.remove();
    return;
  }
  const nextChunk = window.__mpRemainingCards.splice(0, 24);
  wrap?.remove();
  box.insertAdjacentHTML("beforeend", nextChunk.join("") + (
    window.__mpRemainingCards.length
      ? `<div id="mpLoadMoreWrap" style="grid-column:1/-1;text-align:center;padding:12px 0"><button type="button" class="btn ghost small" onclick="loadMoreMarketplaceCards()">Ko‘proq ko‘rsatish (yana ${window.__mpRemainingCards.length} ta)</button></div>`
      : ""
  ));
}

async function openMarketplaceDetailModal(id, fromOwn = false) {
  const pool = fromOwn ? [...currentOwnListings, ...currentListings] : [...currentListings, ...currentOwnListings];
  const item = pool.find(x => String(x.id) === String(id));
  if (!item) return;

  if (!fromOwn) {
    fetch(`/api/listings/${encodeURIComponent(id)}/view`, {
      method: "POST",
      headers: authHeaders(),
      credentials: "same-origin"
    }).catch(() => {});
  }

  const p = item.partner || {};
  const photos = item.photos?.length ? item.photos : (p.portfolioPhotos || []);
  const phoneLocked = !fromOwn && (!currentUser || item.phoneLocked);
  setText("mpDetailKindBadge", item.categoryName || item.typeLabel || "E’lon");
  setText("mpDetailTitle", item.brandModel ? `${item.title} (${item.brandModel})` : item.title);

  const body = byId("mpDetailBody");
  if (body) {
    body.innerHTML = `
      ${photos.length ? `<div class="mpDetailGallery">${photos.map(src => `<img src="${escapeHtml(src)}" alt="Foto" onclick="openPhotoLightbox(this.src)">`).join("")}</div>` : ""}
      <div class="mpPriceLine">${Number(item.price) > 0 ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m <small>/ ${escapeHtml(item.unit)}</small>` : "Narx kelishiladi"}</div>
      <p><b>Hamkor:</b> ${escapeHtml(p.brigadeName || item.business)} ${p.identityVerified ? "(Shaxsi tekshirilgan)" : ""}</p>
      <p><b>Hudud:</b> ${escapeHtml([item.region, item.city].filter(Boolean).join(" · "))} ${(item.workAreas || []).length ? `(${escapeHtml(item.workAreas.join(", "))})` : ""}</p>
      ${item.listingKind === "service" ? `<p><b>Turi:</b> ${p.masterKind === "brigade" ? `Brigada (${p.teamSize || 4} kishi)` : "Yakka usta"} · <b>Tajriba:</b> ${p.experienceYears || 1} yil</p>` : ""}
      ${item.listingKind === "product" ? `<p><b>Yetkazib berish:</b> ${item.deliveryAvailable ? "Bor" : "Olib ketish"}</p>` : ""}
      ${item.listingKind === "rental" ? `<p><b>Operator:</b> ${item.withOperator ? "Bor" : "Yo‘q"} · <b>Minimal muddat:</b> ${escapeHtml(item.minRentalPeriod || "Kelishiladi")}</p>` : ""}
      ${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}
      ${(item.hashtags || []).length ? `<div class="mpHashtagRow">${item.hashtags.map(t => `<span class="mpHashtag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      <p><b>Aloqa:</b> ${phoneLocked ? "+998 •• ••• •• ••" : escapeHtml(item.phone)}</p>
      <div class="adminActionRow">
        ${phoneLocked ? `<button type="button" class="btn small" onclick="closeMarketplaceDetailModal(); requireRegisteredUser('Telefon raqamini ko‘rish uchun kiring.', 'marketplace-all')">Telefonni ochish</button>` : ""}
        ${!fromOwn && currentUser?.role !== "provider" ? `<button type="button" class="btn small" onclick="orderListing('${escapeHtml(item.id)}')">Buyurtma berish</button>` : ""}
      </div>
    `;
  }
  byId("marketplaceDetailModal")?.classList.remove("hidden");
}

function closeMarketplaceDetailModal() {
  byId("marketplaceDetailModal")?.classList.add("hidden");
}

function renderListings() {
  const marketSearch = inputValue("marketOfferSearch").trim().toLowerCase();
  const marketCity = inputValue("marketOfferCity", "all");
  const marketSort = inputValue("marketOfferSort", "nearest_cheap");
  const targetCity = String(currentPlan?.project?.city || currentUser?.city || guestCity || "Toshkent").toLowerCase();
  const materialListings = currentListings
    .filter(item => {
      if (item.type !== "material") return false;
      const hay = `${item.title} ${item.business} ${item.city} ${item.note}`.toLowerCase();
      return (!marketSearch || hay.includes(marketSearch)) && (marketCity === "all" || item.city === marketCity);
    })
    .slice()
    .sort((a, b) => {
      if (marketSort === "price_asc") return Number(a.price || 0) - Number(b.price || 0);
      if (marketSort === "price_desc") return Number(b.price || 0) - Number(a.price || 0);
      const aNear = String(a.city || "").toLowerCase() === targetCity ? 0 : 1;
      const bNear = String(b.city || "").toLowerCase() === targetCity ? 0 : 1;
      if (aNear !== bNear) return aNear - bNear;
      const pa = Number(a.price) > 0 ? Number(a.price) : Infinity;
      const pb = Number(b.price) > 0 ? Number(b.price) : Infinity;
      return pa - pb;
    })
    .slice(0, 6);

  const marketBox = byId("marketListings");
  if (marketBox) {
    marketBox.innerHTML = materialListings.length
      ? materialListings.map(item => listingCard(item)).join("")
      : "<p>Bu filter bo‘yicha tasdiqlangan material e’loni topilmadi.</p>";
  }
  if (currentActivePage === "marketplace-all") renderMarketplaceActiveTab();
  renderFavorites();
}

window.syncListingsFromMap = function syncListingsFromMap(items) {
  if (!Array.isArray(items) || !items.length) return;
  if (!currentListings.length) currentListings = items;
};

window.getImoraMapBridgeState = function getImoraMapBridgeState() {
  return {
    listings: currentListings || [],
    plan: currentPlan || null,
    user: currentUser || null,
    city: currentUser?.city || guestCity || currentPlan?.project?.city || "Toshkent"
  };
};

window.openMapPage = function openMapPage(mode = "marketplace") {
  if (mode === "boq" && typeof window.openNearbyBookingMap === "function") {
    window.openNearbyBookingMap({ mode: "boq" });
    return;
  }
  window.__imoraRequestedBoqFocus = mode === "boq";
  openPage("marketplace-all");
  setTimeout(() => {
    window.setMarketplaceView?.("map", mode === "boq");
  }, 40);
};

function renderFavorites() {
  const box = byId("favoriteListings");
  if (!box) return;
  const favoriteListings = currentListings.filter(item => isFavoriteListing(item.id));
  box.innerHTML = favoriteListings.length
    ? favoriteListings.map(item => listingCard(item)).join("")
    : `<div class="emptyState"><h3>Hali yoqtirilgan e’lon yo‘q.</h3><p>Marketplace bo‘limida ☆ belgisini bosib e’lonlarni shu yerga saqlang.</p><button class="btn" onclick="openPage('marketplace-all')">Marketplace ochish</button></div>`;
}

async function loadListings() {
  try {
    const response = await fetch("/api/listings", {
      headers: authHeaders(),
      credentials: "same-origin"
    });
    const data = await response.json();
    currentListings = data.listings || [];
    if (data.groupedCounts) marketplaceCounts = data.groupedCounts;
    renderListings();
    renderProviderOrders();
  } catch (_e) {}
}

async function loadOrders() {
  if (!currentUser) return;
  try {
    const response = await fetch(`/api/orders?phone=${encodeURIComponent(currentUser.phone || "")}`, {
      headers: authHeaders(),
      credentials: "same-origin"
    });
    const data = await response.json();
    currentOrders = data.orders || [];
    renderProviderOrders();
  } catch (_e) {
    currentOrders = [];
    renderProviderOrders();
  }
}

function renderProviderOrders() {
  const box = byId("providerOrders");
  if (!box) return;
  const ownIds = new Set(currentOwnListings.map(item => item.id));
  const providerOrders = currentOrders.filter(order =>
    order.providerPhone === currentUser?.phone ||
    order.phone === currentUser?.phone ||
    ownIds.has(order.listingId)
  );
  if (!providerOrders.length) {
    box.innerHTML = "<p>Hali buyurtma yo‘q.</p>";
    return;
  }
  box.innerHTML = providerOrders.map(order => `
    <div class="itemCard orderNotice">
      <h3>${escapeHtml(order.item)}</h3>
      <p><b>Mijoz:</b> ${escapeHtml(order.user?.name || "Noma’lum")} · ${escapeHtml(order.user?.phone || "telefon yo‘q")}</p>
      <p><b>Miqdor:</b> ${escapeHtml(order.qty || "-")}</p>
      <p><b>Summa:</b> ${money(order.price || 0)}</p>
      <span class="status warn">${escapeHtml(order.status || "Qabul qilindi")}</span>
    </div>
  `).join("");
}

/* ===== Partner Dashboard Helpers (Usta & Biznes Hamkor) ===== */

function renderPartnerModNotes() {
  const box = byId("partnerModNotesBox");
  if (!box) return;
  const rejected = currentOwnListings.filter(l => l.moderationStatus === "rejected");
  if (!rejected.length) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  box.innerHTML = `
    <h3>⚠️ Moderator izohlari (${rejected.length})</h3>
    ${rejected.map(l => `
      <div class="authGateBanner" style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div><b>${escapeHtml(l.title)}:</b> ${escapeHtml(l.rejectionReason || "Ma’lumotlarni to‘ldiring")}</div>
        <button type="button" class="btn small" onclick="editListing('${escapeHtml(l.id)}')">Tuzatish</button>
      </div>
    `).join("")}
  `;
}

function renderPartnerListingsTable() {
  const wrap = byId("partnerOverviewTableWrap");
  if (!wrap) return;
  const q = inputValue("ownListingSearch").trim().toLowerCase();
  const st = inputValue("ownListingStatusFilter", "all");
  const filtered = currentOwnListings.filter(item => {
    const hay = `${item.title} ${item.categoryName} ${item.city} ${item.note}`.toLowerCase();
    return (!q || hay.includes(q)) && (st === "all" || item.moderationStatus === st);
  });
  if (!filtered.length) {
    wrap.innerHTML = "<p style='padding:12px'>Hozircha e’lonlar yo‘q. Yuqoridagi «＋» tugma orqali qo‘shing.</p>";
    return;
  }
  wrap.innerHTML = `
    <table>
      <thead><tr><th>Nomi</th><th>Tur / Kategoriya</th><th>Narx</th><th>Hudud</th><th>Holat</th><th>Ko‘rish</th><th>Amal</th></tr></thead>
      <tbody>
        ${filtered.map(item => {
          const mod = moderationBadge(item.moderationStatus);
          const id = escapeHtml(item.id);
          return `
            <tr>
              <td><b>${escapeHtml(item.title)}</b></td>
              <td>${escapeHtml(item.categoryName || item.typeLabel)}</td>
              <td>${Number(item.price) > 0 ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${escapeHtml(item.unit)}` : "Kelishiladi"}</td>
              <td>${escapeHtml(item.city)}</td>
              <td><span class="status ${mod.cls}">${mod.label}</span></td>
              <td>👁 ${item.viewsCount || 0}</td>
              <td>
                <div class="partnerTblActions">
                  <button type="button" class="ord" onclick="openMarketplaceDetailModal('${id}', true)">Ko‘rish</button>
                  <button type="button" class="ord" onclick="editListing('${id}')">Tahrirlash</button>
                  ${item.moderationStatus === "approved" ? `<button type="button" class="ord" onclick="togglePartnerListingPause('${id}','pause')">To‘xtatish</button>` : ""}
                  ${item.moderationStatus === "paused" ? `<button type="button" class="ord" onclick="togglePartnerListingPause('${id}','resume')">Yoqish</button>` : ""}
                  ${item.moderationStatus === "draft" || item.moderationStatus === "rejected" ? `<button type="button" class="ord" onclick="togglePartnerListingPause('${id}','submit')">Yuborish</button>` : ""}
                </div>
              </td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  `;
}

function renderPartnerOwnCards(filterKind = "") {
  const box = byId("listingCards");
  if (!box) return;

  if (filterKind) {
    const rows = currentOwnListings.filter(l => l.listingKind === filterKind);
    box.innerHTML = rows.length
      ? rows.map(item => listingCard(item, true)).join("")
      : "<p>Bu yo‘nalishda hali e’lon yo‘q. Chapdagi forma orqali qo‘shing.</p>";
    return;
  }

  if (!currentOwnListings.length) {
    box.innerHTML = "<p>Hali e’lon yo‘q. Chapdagi forma orqali birinchi e’loningizni yarating.</p>";
    return;
  }

  const groups = [
    { key: "service", title: "Xizmatlar (Usta / Brigada)" },
    { key: "product", title: "Qurilish materiallari" },
    { key: "rental", title: "Texnika ijarasi" }
  ];

  box.innerHTML = groups.map(grp => {
    const rows = currentOwnListings.filter(l => {
      const k = l.listingKind || (l.type === "service" ? "service" : (l.type === "equipment" ? "rental" : "product"));
      return k === grp.key;
    });
    return `
      <div class="partnerGroupSection">
        <div class="partnerGroupHeader">
          <b>${escapeHtml(grp.title)}</b>
          <span class="badge">${rows.length} ta</span>
        </div>
        ${rows.length
          ? `<div class="cards oneCol">${rows.map(item => listingCard(item, true)).join("")}</div>`
          : `<p class="muted" style="font-size:12.5px;margin:4px 0 8px">Bu tur bo‘yicha hali e’lon qo‘shilmagan.</p>`}
      </div>
    `;
  }).join("");
}

function renderPartnerStatsTable() {
  const wrap = byId("partnerStatsTableWrap");
  if (!wrap) return;
  if (!currentOwnListings.length) {
    wrap.innerHTML = "<p style='padding:12px'>Statistika uchun avval e’lon joylang.</p>";
    return;
  }
  wrap.innerHTML = `
    <table>
      <thead><tr><th>E’lon</th><th>Tur</th><th>Holat</th><th>Ko‘rishlar</th><th>Yaratilgan</th></tr></thead>
      <tbody>
        ${currentOwnListings.map(l => {
          const mod = moderationBadge(l.moderationStatus);
          return `<tr>
            <td><b>${escapeHtml(l.title)}</b></td>
            <td>${escapeHtml(l.typeLabel)}</td>
            <td><span class="status ${mod.cls}">${mod.label}</span></td>
            <td><b>${l.viewsCount || 0}</b></td>
            <td>${new Date(l.createdAt).toLocaleDateString("uz-UZ")}</td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
  `;
}

function syncPartnerRegionCities(selectedCity = "") {
  const regName = inputValue("ppRegion", "");
  const reg = (marketplaceCatalog.regions || []).find(r => r.region === regName) || marketplaceCatalog.regions?.[0];
  const citySel = byId("ppCity");
  if (!citySel || !reg) return;
  citySel.innerHTML = reg.cities.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if (selectedCity && reg.cities.includes(selectedCity)) citySel.value = selectedCity;
}

function onPartnerMasterKindChange() {
  const mk = inputValue("ppMasterKind", "solo");
  byId("ppBrigadeMetaRow")?.classList.toggle("hidden", mk !== "brigade");
}

function renderPartnerProfileForm() {
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile || { partnerType: "master", masterKind: "solo" };
  const isBiz = p.partnerType === "business";
  setText("partnerProfileTypeBadge", isBiz ? "Biznes Hamkor" : "Usta / Brigada");
  byId("masterKindRow")?.classList.toggle("hidden", isBiz);
  byId("ppBrigadeMetaRow")?.classList.toggle("hidden", isBiz || p.masterKind !== "brigade");
  byId("ppAddressWrap")?.classList.toggle("hidden", !isBiz);
  byId("ppBusinessActivitiesWrap")?.classList.toggle("hidden", !isBiz);
  byId("ppMasterServicesPicker")?.classList.toggle("hidden", isBiz);

  const regSel = byId("ppRegion");
  if (regSel && marketplaceCatalog.regions?.length) {
    regSel.innerHTML = marketplaceCatalog.regions.map(r => `<option value="${escapeHtml(r.region)}">${escapeHtml(r.region)}</option>`).join("");
    if (p.region) regSel.value = p.region;
    syncPartnerRegionCities(p.city || currentUser?.city || "Toshkent");
  }

  if (byId("ppMasterKind")) byId("ppMasterKind").value = p.masterKind || "solo";
  if (byId("ppExpYears")) byId("ppExpYears").value = p.experienceYears ?? 2;
  if (byId("ppBrigadeName")) byId("ppBrigadeName").value = p.brigadeName || "";
  if (byId("ppTeamSize")) byId("ppTeamSize").value = p.teamSize || 4;
  if (byId("ppDisplayName")) byId("ppDisplayName").value = p.displayName || currentUser?.name || "";
  if (byId("ppContactPerson")) byId("ppContactPerson").value = p.contactPerson || currentUser?.name || "";
  if (byId("ppPhone")) byId("ppPhone").value = p.phone || currentUser?.phone || "";
  if (byId("ppAddress")) byId("ppAddress").value = p.address || "";
  if (byId("ppWorkAreas")) byId("ppWorkAreas").value = (p.workAreas || []).join(", ");
  if (byId("ppBio")) byId("ppBio").value = p.bio || "";
  if (byId("ppActProduct")) byId("ppActProduct").checked = !p.businessActivities?.length || p.businessActivities.includes("product");
  if (byId("ppActRental")) byId("ppActRental").checked = Boolean(p.businessActivities?.includes("rental"));
  if (byId("ppDeliveryAvail")) byId("ppDeliveryAvail").checked = Boolean(p.deliveryAvailable);
  if (byId("ppDeliveryTerms")) byId("ppDeliveryTerms").value = p.deliveryTerms || "";

  partnerAvatarDraft = p.avatarUrl || "";
  const avPrev = byId("ppAvatarPreview");
  if (avPrev) {
    avPrev.src = partnerAvatarDraft;
    avPrev.classList.toggle("hidden", !partnerAvatarDraft);
  }

  const tree = byId("ppServicesCheckTree");
  if (tree && !isBiz) {
    const selectedSet = new Set((p.selectedServices || []).map(s => Number(s.itemId)));
    const masterCats = (marketplaceCatalog.categories || []).filter(c => c.domain === "master");
    tree.innerHTML = masterCats.map(cat => {
      const items = (marketplaceCatalog.items || []).filter(i => Number(i.category_id) === Number(cat.id));
      return `
        <div class="svcCatGroup">
          <div class="svcCatHead">${escapeHtml(cat.name)}</div>
          <div class="svcItemChecks">
            ${items.map(it => `
              <label class="mpCheckPill">
                <input type="checkbox" class="ppServiceCheck" value="${it.id}" ${selectedSet.has(Number(it.id)) ? "checked" : ""}>
                ${escapeHtml(it.name)}
              </label>
            `).join("")}
          </div>
        </div>
      `;
    }).join("");
  }
}

async function handlePartnerAvatarUpload(input) {
  const file = input?.files?.[0];
  if (!file) return;
  partnerAvatarDraft = await compressImageToDataUrl(file, 500, 0.78);
  const avPrev = byId("ppAvatarPreview");
  if (avPrev) {
    avPrev.src = partnerAvatarDraft;
    avPrev.classList.remove("hidden");
  }
}

async function switchPartnerProfileKind(_nextType) {
  showToast("Hamkor yo‘nalishi ro‘yxatdan o‘tishda tanlanadi va kabinet ichida o‘zgartirilmaydi.", false);
}

async function savePartnerProfileForm() {
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile || { partnerType: "master" };
  const isBiz = p.partnerType === "business";
  const selectedItemIds = isBiz
    ? undefined
    : Array.from(document.querySelectorAll(".ppServiceCheck:checked")).map(el => Number(el.value));
  const activities = [];
  if (isBiz) {
    if (byId("ppActProduct")?.checked) activities.push("product");
    if (byId("ppActRental")?.checked) activities.push("rental");
    if (!activities.length) activities.push("product");
  }

  const payload = {
    partnerType: p.partnerType || "master",
    masterKind: inputValue("ppMasterKind", "solo"),
    experienceYears: inputNumber("ppExpYears", 1),
    brigadeName: inputValue("ppBrigadeName").trim(),
    teamSize: inputNumber("ppTeamSize", 4),
    displayName: inputValue("ppDisplayName").trim() || currentUser?.name,
    contactPerson: inputValue("ppContactPerson").trim() || currentUser?.name,
    phone: inputValue("ppPhone").trim() || currentUser?.phone,
    region: inputValue("ppRegion", "Toshkent shahri"),
    city: inputValue("ppCity", "Toshkent"),
    address: inputValue("ppAddress").trim(),
    workAreas: inputValue("ppWorkAreas").split(",").map(s => s.trim()).filter(Boolean),
    bio: inputValue("ppBio").trim(),
    avatarUrl: partnerAvatarDraft,
    deliveryAvailable: Boolean(byId("ppDeliveryAvail")?.checked),
    deliveryTerms: inputValue("ppDeliveryTerms").trim(),
    businessActivities: isBiz ? activities : undefined,
    selectedItemIds
  };

  const data = await requestJson("/api/partner/profile", {
    method: "PUT",
    body: JSON.stringify(payload)
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  if (currentUser) {
    currentUser = {
      ...currentUser,
      name: payload.displayName || currentUser.name,
      phone: payload.phone || currentUser.phone,
      city: payload.city || currentUser.city
    };
    localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
    setText("userMini", currentUserLabel());
  }
  showToast("Sozlamalar va profil saqlandi!");
  await loadPartnerDashboard();
}

function renderPartnerTeamList() {
  const box = byId("partnerTeamList");
  if (!box) return;
  const members = currentPartnerProfile?.teamMembers || [];
  if (!members.length) {
    box.innerHTML = "<p>Hali brigada a’zolari kiritilmagan. Yuqoridagi forma orqali qo‘shing.</p>";
    return;
  }
  box.innerHTML = members.map((m, idx) => `
    <div class="itemCard">
      <h3>${escapeHtml(m.name)}</h3>
      <p>${escapeHtml(m.role || "Usta")} · ${escapeHtml(m.phone || "-")}</p>
      <button type="button" class="ord danger" onclick="removeTeamMember(${idx})">O‘chirish</button>
    </div>
  `).join("");
}

async function addTeamMember() {
  const name = inputValue("teamMemberName").trim();
  const role = inputValue("teamMemberRole").trim();
  const phone = inputValue("teamMemberPhone").trim();
  if (!name) return showToast("Usta ismini kiriting.", false);
  const members = [...(currentPartnerProfile?.teamMembers || []), { name, role, phone }];
  await requestJson("/api/partner/profile", {
    method: "PUT",
    body: JSON.stringify({
      partnerType: "master",
      masterKind: "brigade",
      displayName: currentPartnerProfile?.displayName || currentUser?.name,
      teamMembers: members,
      teamSize: Math.max(members.length, currentPartnerProfile?.teamSize || 2)
    })
  });
  if (byId("teamMemberName")) byId("teamMemberName").value = "";
  if (byId("teamMemberRole")) byId("teamMemberRole").value = "";
  if (byId("teamMemberPhone")) byId("teamMemberPhone").value = "";
  await loadPartnerDashboard();
}

async function removeTeamMember(idx) {
  const members = (currentPartnerProfile?.teamMembers || []).filter((_, i) => i !== idx);
  await requestJson("/api/partner/profile", {
    method: "PUT",
    body: JSON.stringify({
      partnerType: "master",
      masterKind: "brigade",
      displayName: currentPartnerProfile?.displayName || currentUser?.name,
      teamMembers: members
    })
  });
  await loadPartnerDashboard();
}

async function savePartnerPortfolioOnly() {
  const data = await requestJson("/api/partner/profile", {
    method: "PUT",
    body: JSON.stringify({
      partnerType: "master",
      displayName: currentPartnerProfile?.displayName || currentUser?.name,
      portfolioPhotos: builderDraftPhotos
    })
  });
  if (data.error) return showToast(data.error, false);
  showToast("Ish namunalari saqlandi!");
  await loadPartnerDashboard();
}

function openPartnerCreateModal(kind = "") {
  resetListingForm();
  const targetKind = kind || (currentPartnerProfile?.partnerType === "business" ? "product" : "service");
  setListingFormKind(targetKind);
  openProviderTab("listings");
  byId("listingTitle")?.focus();
}

function setListingFormKind(kind = "product") {
  const p = partnerDashboardState.partnerProfile || currentPartnerProfile;
  const pType = p?.partnerType === "business" ? "business" : "master";
  let safeKind = ["service", "product", "rental"].includes(kind) ? kind : "product";
  if (pType === "master") safeKind = "service";
  else if (pType === "business" && safeKind === "service") safeKind = "product";
  if (byId("listingKindInput")) byId("listingKindInput").value = safeKind;
  if (byId("listingType")) byId("listingType").value = safeKind === "service" ? "service" : (safeKind === "rental" ? "equipment" : "material");

  document.querySelectorAll("#listingKindChooserRow [data-lkind]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.lkind === safeKind);
  });

  byId("listingRentalFields")?.classList.toggle("hidden", safeKind !== "rental");
  byId("listingRentalOpRow")?.classList.toggle("hidden", safeKind !== "rental");
  byId("listingDeliveryWrap")?.classList.toggle("hidden", safeKind === "service");

  const domain = safeKind === "service" ? "master" : (safeKind === "rental" ? "rental" : "material");
  const cats = (marketplaceCatalog.categories || []).filter(c => c.domain === domain);
  const catSel = byId("listingCategoryId");
  if (catSel) {
    catSel.innerHTML = cats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
    onListingCategorySelect();
  }
}

function onListingCategorySelect(selectedItemId = "") {
  const catId = Number(inputValue("listingCategoryId", 0));
  const items = (marketplaceCatalog.items || []).filter(i => Number(i.category_id) === catId);
  const itemSel = byId("listingItemId");
  if (itemSel) {
    itemSel.innerHTML = items.map(i => `<option value="${i.id}">${escapeHtml(i.name)}</option>`).join("");
    if (selectedItemId && items.some(i => String(i.id) === String(selectedItemId))) {
      itemSel.value = String(selectedItemId);
    }
    onListingItemSelect();
  }
}

function onListingItemSelect(selectedUnit = "") {
  const itemId = Number(inputValue("listingItemId", 0));
  const item = (marketplaceCatalog.items || []).find(i => Number(i.id) === itemId);
  const unitSel = byId("listingUnit");
  if (unitSel) {
    const units = Array.isArray(item?.allowed_units) && item.allowed_units.length
      ? item.allowed_units
      : ["dona", "qop", "m²", "m³", "metr", "soat", "kun", "kelishiladi"];
    unitSel.innerHTML = units.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join("");
    if (selectedUnit && units.includes(selectedUnit)) unitSel.value = selectedUnit;
    else if (item?.default_unit) unitSel.value = item.default_unit;
  }
  const titleEl = byId("listingTitle");
  if (titleEl && !editingListingId && item?.name) {
    titleEl.placeholder = item.name;
  }
}

async function handleListingPhotosUpload(input) {
  const files = Array.from(input?.files || []).slice(0, 6);
  for (const file of files) {
    if (listingDraftPhotos.length >= 6) break;
    try {
      const url = await compressImageToDataUrl(file);
      listingDraftPhotos.push(url);
    } catch (_e) {}
  }
  if (input) input.value = "";
  renderListingPhotoGrid();
}

function removeListingPhoto(idx) {
  listingDraftPhotos.splice(idx, 1);
  renderListingPhotoGrid();
}

function renderListingPhotoGrid() {
  const grid = byId("listingPhotoGrid");
  if (!grid) return;
  grid.innerHTML = listingDraftPhotos.length
    ? listingDraftPhotos.map((src, i) => `
        <div class="portfolioThumb">
          <img src="${escapeHtml(src)}" alt="Foto ${i + 1}" onclick="openPhotoLightbox(this.src)">
          <button type="button" class="portfolioDelBtn" onclick="removeListingPhoto(${i})">✕</button>
        </div>
      `).join("")
    : "<small style='color:var(--muted)'>Rasmlar ixtiyoriy (1–6 tagacha yuklash mumkin).</small>";
}

function syncListingCatalogOptions() {}

function listingPayloadFromForm(submitAction = "submit") {
  return {
    listingKind: inputValue("listingKindInput", "product"),
    type: inputValue("listingType", "material"),
    categoryId: Number(inputValue("listingCategoryId", 0)) || null,
    itemId: Number(inputValue("listingItemId", 0)) || null,
    business: inputValue("listingBusiness").trim() || currentPartnerProfile?.displayName || currentUser?.name,
    title: inputValue("listingTitle").trim(),
    brandModel: inputValue("listingBrandModel").trim(),
    withOperator: inputValue("listingWithOperator", "true") === "true",
    minRentalPeriod: inputValue("listingMinPeriod").trim(),
    availabilityStatus: inputValue("listingAvailability", "available"),
    price: inputNumber("listingPrice", 0),
    unit: inputValue("listingUnit", "dona"),
    stock: 1,
    phone: inputValue("listingPhone").trim() || currentUser?.phone,
    city: inputValue("listingCity", currentUser?.city || "Toshkent"),
    address: inputValue("listingAddress").trim(),
    lat: inputValue("listingLat").trim(),
    lng: inputValue("listingLng").trim(),
    deliveryAvailable: Boolean(byId("listingDeliveryAvail")?.checked),
    note: inputValue("listingNote").trim(),
    photos: listingDraftPhotos,
    submitAction
  };
}

function fillListingForm(item) {
  setListingFormKind(item.listingKind || "product");
  if (byId("listingCategoryId") && item.categoryId) {
    byId("listingCategoryId").value = String(item.categoryId);
    onListingCategorySelect(item.itemId || "");
  }
  if (byId("listingBusiness")) byId("listingBusiness").value = item.business || "";
  if (byId("listingTitle")) byId("listingTitle").value = item.title || "";
  if (byId("listingBrandModel")) byId("listingBrandModel").value = item.brandModel || "";
  if (byId("listingMinPeriod")) byId("listingMinPeriod").value = item.minRentalPeriod || "";
  if (byId("listingWithOperator")) byId("listingWithOperator").value = String(item.withOperator !== false);
  if (byId("listingAvailability")) byId("listingAvailability").value = item.availabilityStatus || "available";
  if (byId("listingCity") && item.city) byId("listingCity").value = item.city;
  if (byId("listingAddress")) byId("listingAddress").value = item.address || "";
  if (byId("listingLat")) byId("listingLat").value = item.hasExactCoords && item.lat != null ? String(item.lat) : "";
  if (byId("listingLng")) byId("listingLng").value = item.hasExactCoords && item.lng != null ? String(item.lng) : "";
  if (byId("listingPrice")) byId("listingPrice").value = item.price || 0;
  onListingItemSelect(item.unit || "");
  if (byId("listingPhone")) byId("listingPhone").value = item.phone || currentUser?.phone || "";
  if (byId("listingDeliveryAvail")) byId("listingDeliveryAvail").checked = Boolean(item.deliveryAvailable);
  if (byId("listingNote")) byId("listingNote").value = item.note || "";
  listingDraftPhotos = Array.isArray(item.photos) ? item.photos.slice(0, 6) : [];
  renderListingPhotoGrid();
}

function resetListingForm() {
  editingListingId = null;
  setText("listingFormHeading", "Yangi e’lon joylash");
  byId("listingCancelEdit")?.classList.add("hidden");
  ["listingTitle", "listingBrandModel", "listingMinPeriod", "listingAddress", "listingLat", "listingLng", "listingNote"].forEach(id => {
    const input = byId(id);
    if (input) input.value = "";
  });
  listingDraftPhotos = [];
  renderListingPhotoGrid();
  prefillProviderFormDefaults();
}

function editListing(id) {
  const item = currentOwnListings.find(listing => listing.id === id) || currentListings.find(listing => listing.id === id);
  if (!item) return;
  editingListingId = id;
  fillListingForm(item);
  openProviderTab("listings");
  setText("listingFormHeading", `Tahrirlash: ${item.title}`);
  byId("listingCancelEdit")?.classList.remove("hidden");
  setText("listingStatus", "E’lon tahrirlash rejimida (muhim o‘zgarishlar qayta moderatorga yuboriladi).");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function createListing(submitAction = "submit") {
  const url = editingListingId ? `/api/listings/${editingListingId}` : "/api/listings";
  const method = editingListingId ? "PUT" : "POST";
  setText("listingStatus", "Saqlanmoqda...");

  const response = await fetch(url, {
    method,
    headers: authHeaders({ "Content-Type": "application/json" }),
    credentials: "same-origin",
    body: JSON.stringify(listingPayloadFromForm(submitAction))
  });
  const data = await response.json();
  if (data.error) {
    setText("listingStatus", data.error);
    return;
  }
  setText("listingStatus", submitAction === "draft" ? "Qoralama saqlandi." : "E’lon moderatorga yuborildi!");
  resetListingForm();
  await loadPartnerDashboard();
}

async function togglePartnerListingPause(id, action) {
  const data = await requestJson(`/api/listings/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ action })
  });
  if (data.error) return showToast(data.error, false);
  showToast(action === "pause" ? "E’lon to‘xtatildi." : (action === "resume" ? "E’lon qayta yoqildi." : "Moderatorga yuborildi."));
  await loadPartnerDashboard();
}

async function deleteListing(id) {
  const item = currentOwnListings.find(listing => listing.id === id) || currentListings.find(listing => listing.id === id);
  if (!item) return;
  if (!confirm(`${item.title} e’lonini o‘chirasizmi?`)) return;
  const data = await requestJson(`/api/listings/${id}`, { method: "DELETE" });
  if (data.error) return setText("listingStatus", data.error);
  showToast("E’lon o‘chirildi.");
  await loadPartnerDashboard();
}

async function orderListing(id) {
  if (!requireRegisteredUser("Buyurtma berish va sotuvchi bilan bog‘lanish uchun ro‘yxatdan o‘ting.", "marketplace-all")) return;
  const item = currentListings.find(listing => listing.id === id);
  if (!item) return;

  const button = setButtonBusy(`listingOrder-${id}`);
  const result = await postJson("/api/order", {
    listingId: item.id,
    item: item.title,
    qty: `1 ${item.unit || "dona"}`,
    supplier: item.business,
    price: Number(item.price) || 0,
    phone: item.phone,
    providerPhone: item.ownerPhone || item.phone,
    user: currentUser
  });

  if (result.error) {
    showToast(result.error, false);
    if (button) {
      button.disabled = false;
      button.textContent = "Buyurtma berish";
    }
    return;
  }

  showToast("Buyurtma sotuvchiga yuborildi.");
  if (button) markButtonDone(button, "Yuborildi");
  await loadOrders();
}

function fillSettingsForm() {
  if (!currentUser) return;
  const name = byId("setName");
  const phone = byId("setPhone");
  const city = byId("setCity");
  if (name) name.value = currentUser.name || "";
  if (phone) phone.value = currentUser.phone || "";
  if (city) city.value = currentUser.city || "Toshkent";
}

async function saveSettings() {
  const name = inputValue("setName").trim();
  const phone = inputValue("setPhone").trim();
  const city = inputValue("setCity", "Toshkent");

  if (!name) {
    showToast("Ismingizni kiriting.", false);
    return;
  }

  try {
    const data = await requestJson("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify({ name, phone, city })
    });
    if (data.error) {
      showToast(data.error, false);
      return;
    }
    if (data.user) {
      currentUser = data.user;
    } else {
      currentUser = { ...currentUser, name, phone, city };
    }
    localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
    setText("userMini", currentUserLabel());
    showToast("Profil ma’lumotlari Supabase’ga saqlandi.");
  } catch (_e) {
    showToast("Profilni saqlashda xatolik.", false);
  }
}

init();

/* ===== Admin Panel Logic ===== */
let adminState = { listings: [], users: [], orders: [], bookings: [], prices: {} };

function openAdminPanel() {
  if (!currentUser?.isAdmin) {
    showToast("Bu bo‘lim faqat administratorlar uchun.", false);
    return;
  }
  openPage("admin");
}

function switchAdminTab(tab) {
  document.querySelectorAll(".aTab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.atab === tab);
  });
  document.querySelectorAll(".aTabPanel").forEach(panel => {
    panel.classList.toggle("hidden", panel.id !== `atab-${tab}`);
  });
}

async function loadAdminAll() {
  if (!currentUser?.isAdmin) return;
  try {
    const [ov, lst, usr, ord, pr, cat] = await Promise.all([
      requestJson("/api/admin/overview"),
      requestJson("/api/admin/listings"),
      requestJson("/api/admin/users"),
      requestJson("/api/admin/orders"),
      requestJson("/api/admin/prices"),
      requestJson("/api/admin/catalog")
    ]);

    if (ov.stats) {
      setText("admStatUsers", `${ov.stats.usersTotal} (${ov.stats.providersCount} ta hamkor)`);
      setText("admStatListings", `${ov.stats.listingsTotal} (${ov.stats.listingsModeration} teksh / ${ov.stats.listingsPublished} tasd)`);
      setText("admStatOrders", `${ov.stats.ordersTotal} / ${ov.stats.bookingsTotal}`);
      setText("admStatProjects", `${ov.stats.projectsTotal}`);
    }
    adminState.listings = lst.listings || [];
    adminState.users = usr.users || [];
    adminState.orders = ord.orders || [];
    adminState.bookings = ord.bookings || [];
    adminState.prices = pr.prices || {};
    adminCatalogState = cat || { categories: [], items: [], synonyms: [] };

    renderAdminListings();
    renderAdminCatalogPanel();
    renderAdminOrders();
    renderAdminUsers();
    renderAdminPrices();
    loadAdminBuilders();
  } catch (_e) {
    showToast("Admin ma’lumotlarini yuklashda xatolik.", false);
  }
}

function renderAdminListings() {
  const box = byId("adminListingsList");
  if (!box) return;
  const q = inputValue("adminListingSearch").trim().toLowerCase();
  const st = inputValue("adminListingStatusFilter", "all");

  const items = adminState.listings.filter(item => {
    const hay = `${item.title} ${item.business} ${item.categoryName} ${item.city} ${item.phone}`.toLowerCase();
    return (!q || hay.includes(q)) && (st === "all" || item.moderationStatus === st);
  });

  if (!items.length) {
    box.innerHTML = "<p>Mos e’lonlar topilmadi.</p>";
    return;
  }

  box.innerHTML = items.map(item => {
    const mod = moderationBadge(item.moderationStatus || "pending");
    const safeId = escapeHtml(item.id);
    const photos = (item.photos || []).slice(0, 4);
    const partnerVerified = Boolean(item.partner?.identityVerified);
    return `
      <div class="itemCard">
        <div class="mpCardTopRow">
          <span class="status ${mod.cls}">${mod.label}</span>
          ${item.hasApprovedSnapshot ? `<span class="badge">Qayta tekshiruv</span>` : ""}
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
        <p><b>Kategoriya:</b> ${escapeHtml(item.categoryName || item.typeLabel)} · <b>Narx:</b> ${Number(item.price) > 0 ? `${money(item.price)} / ${escapeHtml(item.unit)}` : "Kelishiladi"}</p>
        <p><b>Tel:</b> ${escapeHtml(item.phone)}</p>
        ${item.note ? `<p style="font-size:12.5px">${escapeHtml(item.note)}</p>` : ""}
        ${photos.length ? renderThumbStrip(photos) : ""}
        <input id="admRejectReason_${safeId}" class="admModNoteBox" placeholder="Qaytarish sababi (rad etganda majburiy)..." value="${escapeHtml(item.rejectionReason || "")}">
        <div class="adminActionRow">
          ${item.moderationStatus !== "approved" ? `<button type="button" class="ord" onclick="setAdminListingStatus('${safeId}','approved')">✅ Tasdiqlash</button>` : ""}
          ${item.moderationStatus !== "rejected" ? `<button type="button" class="ord danger" onclick="setAdminListingStatus('${safeId}','rejected')">⛔ Qaytarish</button>` : ""}
          ${item.moderationStatus === "approved" ? `<button type="button" class="ord" onclick="setAdminListingStatus('${safeId}','pending')">🔄 Qayta tekshirish</button>` : ""}
          ${item.partnerId ? `<button type="button" class="ord" onclick="adminVerifyPartner('${escapeHtml(item.partnerId)}', ${!partnerVerified})">${partnerVerified ? "✅ Shaxsi tasdiqlangan" : "☑️ Shaxsini tasdiqlash"}</button>` : ""}
          <button type="button" class="ord danger" onclick="deleteAdminListing('${safeId}')">🗑 O‘chirish</button>
        </div>
      </div>
    `;
  }).join("");
}

async function setAdminListingStatus(id, moderationStatus) {
  const reason = String(byId(`admRejectReason_${id}`)?.value || "").trim();
  if (moderationStatus === "rejected" && !reason) {
    showToast("Qaytarish sababini yozing.", false);
    byId(`admRejectReason_${id}`)?.focus();
    return;
  }
  const data = await requestJson(`/api/admin/listings/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ moderationStatus, reason })
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast(`E’lon holati "${moderationStatus}" ga o‘zgardi.`);
  await loadAdminAll();
  loadListings();
}

async function adminVerifyPartner(partnerId, identityVerified) {
  const data = await requestJson(`/api/admin/partners/${partnerId}/verify`, {
    method: "PATCH",
    body: JSON.stringify({ identityVerified })
  });
  if (data.error) return showToast(data.error, false);
  showToast(identityVerified ? "Hamkor shaxsi tasdiqlandi." : "Tasdiq olib tashlandi.");
  await loadAdminAll();
}

function renderAdminCatalogPanel() {
  const catSel = byId("admItemCatId");
  if (catSel) {
    catSel.innerHTML = (adminCatalogState.categories || [])
      .map(c => `<option value="${c.id}">[${escapeHtml(c.domain)}] ${escapeHtml(c.name)}</option>`)
      .join("");
  }
  const sum = byId("adminCatalogSummary");
  if (sum) {
    const syns = adminCatalogState.synonyms || [];
    sum.innerHTML = `
      <p><b>Jami kategoriyalar:</b> ${(adminCatalogState.categories || []).length} · <b>Xizmat/mahsulot turlari:</b> ${(adminCatalogState.items || []).length}</p>
      <div class="cards oneCol" style="max-height:240px;overflow-y:auto">
        ${syns.map(s => `
          <div class="itemCard" style="padding:10px 12px">
            <b>${escapeHtml(s.canonical_term)}</b> <small>(${escapeHtml(s.domain)})</small>
            <p style="margin:4px 0;font-size:12px">${escapeHtml((s.synonyms || []).join(", "))}</p>
            <button type="button" class="ord danger" onclick="adminDeleteSynonym(${s.id})">O‘chirish</button>
          </div>
        `).join("")}
      </div>
    `;
  }
}

async function adminCreateCategory() {
  const domain = inputValue("admCatDomain", "master");
  const name = inputValue("admCatName").trim();
  if (!name) return showToast("Kategoriya nomini kiriting.", false);
  const data = await requestJson("/api/admin/categories", { method: "POST", body: JSON.stringify({ domain, name }) });
  if (data.error) return showToast(data.error, false);
  if (byId("admCatName")) byId("admCatName").value = "";
  marketplaceCatalog = { regions: [], categories: [], items: [], synonyms: [] };
  showToast("Kategoriya qo‘shildi!");
  await loadAdminAll();
}

async function adminCreateItem() {
  const categoryId = Number(inputValue("admItemCatId", 0));
  const name = inputValue("admItemName").trim();
  const defaultUnit = inputValue("admItemUnit", "m²").trim();
  if (!categoryId || !name) return showToast("Kategoriya va nomni kiriting.", false);
  const data = await requestJson("/api/admin/items", { method: "POST", body: JSON.stringify({ categoryId, name, defaultUnit }) });
  if (data.error) return showToast(data.error, false);
  if (byId("admItemName")) byId("admItemName").value = "";
  marketplaceCatalog = { regions: [], categories: [], items: [], synonyms: [] };
  showToast("Xizmat/mahsulot qo‘shildi!");
  await loadAdminAll();
}

async function adminCreateSynonym() {
  const canonicalTerm = inputValue("admSynCanonical").trim();
  const domain = inputValue("admSynDomain", "all");
  const synonyms = inputValue("admSynList").trim();
  if (!canonicalTerm || !synonyms) return showToast("Atama va sinonimlarni kiriting.", false);
  const data = await requestJson("/api/admin/synonyms", { method: "POST", body: JSON.stringify({ canonicalTerm, domain, synonyms }) });
  if (data.error) return showToast(data.error, false);
  if (byId("admSynCanonical")) byId("admSynCanonical").value = "";
  if (byId("admSynList")) byId("admSynList").value = "";
  marketplaceCatalog = { regions: [], categories: [], items: [], synonyms: [] };
  showToast("Sinonim qo‘shildi!");
  await loadAdminAll();
}

async function adminDeleteSynonym(id) {
  const data = await requestJson(`/api/admin/synonyms/${id}`, { method: "DELETE" });
  if (data.error) return showToast(data.error, false);
  marketplaceCatalog = { regions: [], categories: [], items: [], synonyms: [] };
  showToast("Sinonim o‘chirildi.");
  await loadAdminAll();
}

async function deleteAdminListing(id) {
  if (!confirm("E’lonni butunlay o‘chirasizmi?")) return;
  const data = await requestJson(`/api/admin/listings/${id}`, { method: "DELETE" });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast("E’lon o‘chirildi.");
  await loadAdminAll();
  loadListings();
}

function renderAdminOrders() {
  const box = byId("adminOrdersList");
  if (!box) return;
  const orderHtml = adminState.orders.map(o => `
    <div class="itemCard orderNotice">
      <h3>🛒 ${escapeHtml(o.item)} (${escapeHtml(o.qty || "1")})</h3>
      <p><b>Sotuvchi:</b> ${escapeHtml(o.supplier || "-")} · ${escapeHtml(o.phone || "-")}</p>
      <p><b>Mijoz:</b> ${escapeHtml(o.user?.name || "Noma’lum")} · ${escapeHtml(o.user?.phone || "-")}</p>
      <p><b>Summa:</b> ${money(o.price)}</p>
      <div class="adminActionRow">
        <select class="miniSelectInline" onchange="updateAdminOrderStatus(${o.dbId}, this.value)">
          ${["Qabul qilindi", "Bog‘lanildi", "Yakunlandi", "Bekor qilindi"].map(s => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}
        </select>
        <small>${new Date(o.createdAt).toLocaleString("uz-UZ")}</small>
      </div>
    </div>
  `);
  const bookingHtml = adminState.bookings.map(b => `
    <div class="itemCard">
      <h3>📅 ${escapeHtml(b.target)} (${escapeHtml(b.kind)})</h3>
      <p><b>Mijoz:</b> ${escapeHtml(b.customer_snapshot?.name || "Noma’lum")} · ${escapeHtml(b.customer_snapshot?.phone || b.phone || "-")}</p>
      <p><b>Summa:</b> ${money(b.total)} · <b>Muddat:</b> ${b.days || 0} kun</p>
      <span class="status ok">${escapeHtml(b.status)}</span>
    </div>
  `);
  box.innerHTML = [...orderHtml, ...bookingHtml].join("") || "<p>Hozircha buyurtmalar yo‘q.</p>";
}

async function updateAdminOrderStatus(dbId, status) {
  const data = await requestJson(`/api/admin/orders/${dbId}`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast("Buyurtma statusi yangilandi.");
}

function renderAdminUsers() {
  const tbody = byId("adminUsersBody");
  if (!tbody) return;
  tbody.innerHTML = adminState.users.map(u => {
    const used = Number(u.monthlyUsed || 0);
    const limit = Number(u.monthlyLimit || 5);
    const isUnlimited = Boolean(u.isAdmin || u.isPremium);
    return `
      <tr>
        <td><b>${escapeHtml(u.name)}</b><br><small>${u.telegramUsername ? `@${escapeHtml(u.telegramUsername)}` : `ID: ${u.telegramId}`}</small></td>
        <td>${escapeHtml(u.phone || "-")}</td>
        <td>${escapeHtml(u.city)}</td>
        <td>
          <select class="miniSelectInline" onchange="updateAdminUser(${u.id}, { role: this.value })">
            ${["customer", "provider", "admin"].map(r => `<option value="${r}" ${u.role === r ? "selected" : ""}>${r}</option>`).join("")}
          </select>
        </td>
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span class="badge ${u.isPremium ? "premiumPill" : ""}">${u.isAdmin ? "Admin (∞)" : (u.isPremium ? "💎 Premium (∞)" : `Bepul · ${used}/${limit}`)}</span>
            ${u.isAdmin ? "" : `
              <button class="ord ${u.isPremium ? "" : "primary"}" onclick="updateAdminUser(${u.id}, { isPremium: ${!u.isPremium} })">
                ${u.isPremium ? "Premiumni olish" : "💎 Premium berish"}
              </button>
            `}
          </div>
        </td>
        <td>
          <button class="ord ${u.isBlocked ? "" : "danger"}" onclick="updateAdminUser(${u.id}, { isBlocked: ${!u.isBlocked} })">
            ${u.isBlocked ? "Faollashtirish" : "Bloklash"}
          </button>
        </td>
      </tr>
    `;
  }).join("");
}

async function updateAdminUser(userId, patch) {
  const data = await requestJson(`/api/admin/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(patch)
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast("Foydalanuvchi yangilandi.");
  await loadAdminAll();
}

function renderAdminPrices() {
  const grid = byId("adminPricesGrid");
  if (!grid) return;
  const labels = {
    cement: "Sement (1 qop)",
    brick: "Pishiq g‘isht (1 dona)",
    gazoblock: "Gazoblok (1 blok)",
    monolith: "Monolit blok (1 blok)",
    rebar: "Armatura (1 tonna)",
    concrete: "Beton (1 m³)",
    sand: "Qum (1 m³)",
    gravel: "Shag‘al (1 m³)",
    roof: "Tom materiali (1 m²)",
    windows: "Deraza/eshik (1 dona)",
    insulation: "Izolyatsiya (1 m²)",
    engineering: "Elektr/santexnika (1 m²)",
    finishing: "Ichki pardoz (1 m²)"
  };
  grid.innerHTML = Object.entries(labels).map(([key, label]) => `
    <div>
      <label>${label}</label>
      <input id="admPrice_${key}" type="number" min="0" value="${Number(adminState.prices[key] || 0)}">
    </div>
  `).join("");
}

async function saveAdminPrices() {
  const payload = {};
  Object.keys(adminState.prices || {}).forEach(key => {
    const el = byId(`admPrice_${key}`);
    if (el) payload[key] = Number(el.value) || 0;
  });
  const data = await requestJson("/api/admin/prices", {
    method: "PUT",
    body: JSON.stringify({ prices: payload })
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast("Bozor narxlari saqlandi!");
}

/* ===== Verified Builders, Portfolio & Home-Building Tenders ===== */
let verifiedBuilders = [];
let builderDraftPhotos = [];
let myBuilderProfile = null;

let adminBuilders = [];

function renderThumbStrip(photos = []) {
  if (!Array.isArray(photos) || !photos.length) return "";
  return `
    <div class="thumbStrip">
      ${photos.slice(0, 4).map(src => `<img src="${escapeHtml(src)}" alt="Ish namunasi" class="thumbImg" onclick="openPhotoLightbox(this.src)">`).join("")}
    </div>
  `;
}

function openPhotoLightbox(src) {
  if (!src) return;
  let box = byId("photoLightboxModal");
  if (!box) {
    box = document.createElement("div");
    box.id = "photoLightboxModal";
    box.className = "photoLightbox";
    box.onclick = () => box.remove();
    document.body.appendChild(box);
  }
  box.innerHTML = `<img src="${escapeHtml(src)}" alt="Brigada ishi">`;
}

function builderStatusLabel(status) {
  const map = {
    pending: { text: "🟡 Kutilmoqda (Operator qo‘ng‘iroq qiladi)", cls: "warn" },
    called: { text: "🔵 Qo‘ng‘iroq qilindi (Tekshiruvda)", cls: "warn" },
    verified: { text: "🟢 Tasdiqlangan Brigada ✓", cls: "ok" },
    rejected: { text: "🔴 Rad etilgan", cls: "bad" },
    none: { text: "To‘ldirilmagan", cls: "warn" }
  };
  return map[status] || map.none;
}

function compressImageToDataUrl(file, maxSide = 800, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleBuilderPhotos(input) {
  const files = Array.from(input?.files || []).slice(0, 4);
  if (!files.length) return;
  for (const file of files) {
    if (builderDraftPhotos.length >= 4) break;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      builderDraftPhotos.push(dataUrl);
    } catch (_e) {
      showToast("Rasmni o‘qishda xatolik.", false);
    }
  }
  if (input) input.value = "";
  renderBuilderPhotoGrid();
}

function removeBuilderPhoto(index) {
  builderDraftPhotos.splice(index, 1);
  renderBuilderPhotoGrid();
}

function renderBuilderPhotoGrid() {
  const grid = byId("builderPhotoGrid");
  if (!grid) return;
  if (!builderDraftPhotos.length) {
    grid.innerHTML = "<p style='grid-column:1/-1;font-size:12.5px;color:var(--muted)'>Hali rasm yuklanmagan (kamida 1–2 ta qurgan uyingiz rasmini qo‘shing).</p>";
    return;
  }
  grid.innerHTML = builderDraftPhotos.map((src, idx) => `
    <div class="portfolioThumb">
      <img src="${escapeHtml(src)}" alt="Portfolio ${idx + 1}" onclick="openPhotoLightbox(this.src)">
      <button type="button" class="portfolioDelBtn" onclick="removeBuilderPhoto(${idx})" title="O‘chirish">✕</button>
    </div>
  `).join("");
}

function applyBuilderProfileToDom(builder) {
  if (!builder) return;
  myBuilderProfile = builder;
  if (byId("builderCompany")) byId("builderCompany").value = myBuilderProfile.companyName || currentUser?.name || "";
  if (byId("builderSpecialty")) byId("builderSpecialty").value = myBuilderProfile.specialty || "karobka";
  if (byId("builderCity")) byId("builderCity").value = myBuilderProfile.city || currentUser?.city || "Toshkent";
  if (byId("builderExp")) byId("builderExp").value = myBuilderProfile.experienceYears || 2;
  if (byId("builderTeamSize")) byId("builderTeamSize").value = myBuilderProfile.teamSize || 5;
  if (byId("builderBio")) byId("builderBio").value = myBuilderProfile.bio || "";
  builderDraftPhotos = Array.isArray(myBuilderProfile.portfolioPhotos) ? myBuilderProfile.portfolioPhotos.slice(0, 4) : [];
  renderBuilderPhotoGrid();

  const info = builderStatusLabel(myBuilderProfile.verificationStatus);
  ["builderVerifyBadge", "providerTopVerifyPill"].forEach(id => {
    const badge = byId(id);
    if (badge) {
      badge.className = `status ${info.cls}`;
      badge.textContent = info.text;
    }
  });

  const noteBox = byId("builderOperatorNoteBox");
  if (noteBox) {
    if (myBuilderProfile.operatorNotes) {
      noteBox.textContent = `Operator izohi: ${myBuilderProfile.operatorNotes}`;
      noteBox.classList.remove("hidden");
    } else {
      noteBox.classList.add("hidden");
    }
  }
}

async function loadMyBuilderProfile() {
  if (!currentUser) return;
  try {
    const data = await requestJson("/api/builders/me");
    if (!data?.builder) return;
    applyBuilderProfileToDom(data.builder);
  } catch (_e) {}
}

async function saveBuilderProfile() {
  if (!requireRegisteredUser("Brigada profilini saqlash uchun tizimga kiring.", "provider")) return;
  const companyName = inputValue("builderCompany").trim();
  if (!companyName) {
    showToast("Brigada yoki prorab nomini kiriting.", false);
    return;
  }
  const btn = setButtonBusy("saveBuilderBtn", "Saqlanmoqda...");
  try {
    const data = await requestJson("/api/builders/me", {
      method: "PUT",
      body: JSON.stringify({
        companyName,
        specialty: inputValue("builderSpecialty", "karobka"),
        city: inputValue("builderCity", "Toshkent"),
        experienceYears: inputNumber("builderExp", 2),
        teamSize: inputNumber("builderTeamSize", 4),
        bio: inputValue("builderBio").trim(),
        portfolioPhotos: builderDraftPhotos
      })
    });
    if (data.error) {
      showToast(data.error, false);
      return;
    }
    showToast(data.message || "Quruvchi profili saqlandi!");
    await loadMyBuilderProfile();
    loadVerifiedBuilders();
  } catch (_e) {
    showToast("Profilni saqlashda xatolik.", false);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✅ Profil va rasmlarni yuborish (Operator tekshiruvi)";
    }
  }
}

async function loadVerifiedBuilders() {
  try {
    const response = await fetch("/api/builders", {
      headers: authHeaders(),
      credentials: "same-origin"
    });
    const data = await response.json();
    verifiedBuilders = data.builders || [];
    renderVerifiedBuilders();
  } catch (_e) {
    renderVerifiedBuilders();
  }
}

function renderVerifiedBuilders() {
  const box = byId("verifiedBuildersGrid");
  if (!box) return;
  const q = inputValue("listingSearch").trim().toLowerCase();
  const city = inputValue("listingCityFilter", "all");
  const spec = inputValue("builderSpecFilter", "all");

  const items = verifiedBuilders.filter(b => {
    const hay = `${b.companyName} ${b.ownerName} ${b.specialtyLabel} ${b.city} ${b.bio}`.toLowerCase();
    return (!q || hay.includes(q)) &&
      (city === "all" || b.city === city) &&
      (spec === "all" || b.specialty === spec);
  });

  if (!items.length) {
    box.innerHTML = "<p>Hozircha bu filter bo‘yicha operator tasdiqlagan brigada topilmadi.</p>";
    return;
  }

  box.innerHTML = items.map(b => {
    const locked = !currentUser || b.phoneLocked;
    return `
      <div class="itemCard">
        <span class="status ok">Tasdiqlangan Brigada ✓</span>
        <h3>${escapeHtml(b.companyName || b.ownerName)}</h3>
        <p>${escapeHtml(b.specialtyLabel)} · ${escapeHtml(b.city)}</p>
        <p><b>Tajriba:</b> ${b.experienceYears} yil · <b>Jamoa:</b> ${b.teamSize} kishi</p>
        ${b.bio ? `<p>${escapeHtml(b.bio)}</p>` : ""}
        ${renderThumbStrip(b.portfolioPhotos)}
        <p><b>Telefon:</b> ${locked ? "+998 •• ••• •• ••" : escapeHtml(b.phone || "-")}</p>
        ${locked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Brigada telefon raqamini olish uchun ro‘yxatdan o‘ting.', 'marketplace-all')">🔓 Raqamni olish</button>` : ""}
      </div>
    `;
  }).join("");
}

function openTenderFromPlan() {
  if (!requireRegisteredUser("Servis uchun ariza qoldirishga tizimga kiring.", "tenders")) return;
  openPage("tenders");
  const p = currentPlan?.project;
  const details = byId("srDetails");
  if (p && details && !details.value) {
    details.value = `Loyiha: ${p.style || "Modern"}, ${p.floors || 1} qavat, ${p.area || ""} m².`;
  }
}
async function loadTendersData() { return loadServiceRequestPage(); }

/* ===== IMORA Logova Admin Builder Sorting & Operator Calls ===== */
async function loadAdminBuilders() {
  if (!currentUser?.isAdmin) return;
  const status = inputValue("adminBuilderStatusFilter", "all");
  const sort = inputValue("adminBuilderSort", "newest");
  const q = inputValue("adminBuilderSearch").trim();
  try {
    const data = await requestJson(`/api/admin/builders?status=${encodeURIComponent(status)}&sort=${encodeURIComponent(sort)}&q=${encodeURIComponent(q)}`);
    if (data.error) return;
    adminBuilders = data.builders || [];
    const c = data.counts || {};
    const countsBox = byId("admBuilderCounts");
    if (countsBox) {
      countsBox.innerHTML = `
        <span class="countChip">Jami: ${c.total || 0}</span>
        <span class="countChip">🟡 Kutilmoqda: ${c.pending || 0}</span>
        <span class="countChip">🔵 Qo‘ng‘iroq qilindi: ${c.called || 0}</span>
        <span class="countChip">🟢 Tasdiqlangan: ${c.verified || 0}</span>
        <span class="countChip">🔴 Rad etilgan: ${c.rejected || 0}</span>
      `;
    }
    renderAdminBuilders();
  } catch (_e) {}
}

function renderAdminBuilders() {
  const box = byId("adminBuildersList");
  if (!box) return;
  if (!adminBuilders.length) {
    box.innerHTML = "<p>Bu filter bo‘yicha quruvchi/brigadalar topilmadi.</p>";
    return;
  }

  box.innerHTML = adminBuilders.map(b => {
    const info = builderStatusLabel(b.verificationStatus);
    return `
      <div class="itemCard">
        <span class="status ${info.cls}">${info.text}</span>
        <h3>${escapeHtml(b.companyName || b.ownerName)}</h3>
        <p><b>Egasi:</b> ${escapeHtml(b.ownerName)} ${b.telegramUsername ? `(@${escapeHtml(b.telegramUsername)})` : ""}</p>
        <p><b>Qo‘ng‘iroq uchun Tel:</b> <a href="tel:${escapeHtml(b.phone)}">${escapeHtml(b.phone || "-")}</a></p>
        <p><b>Yo‘nalish:</b> ${escapeHtml(b.specialtyLabel)} · <b>Shahar:</b> ${escapeHtml(b.city)}</p>
        <p><b>Tajriba:</b> ${b.experienceYears} yil · <b>Jamoa:</b> ${b.teamSize} kishi</p>
        ${b.bio ? `<p>${escapeHtml(b.bio)}</p>` : ""}
        ${renderThumbStrip(b.portfolioPhotos)}
        <textarea id="opNote_${escapeHtml(b.id)}" placeholder="Operator qo‘ng‘iroq natijasi / izoh...">${escapeHtml(b.operatorNotes || "")}</textarea>
        <div class="adminActionRow">
          <button type="button" class="ord" onclick="updateAdminBuilder('${escapeHtml(b.id)}','called')">📞 Qo‘ng‘iroq qilindi</button>
          <button type="button" class="ord" onclick="updateAdminBuilder('${escapeHtml(b.id)}','verified')">✅ Tasdiqlash</button>
          <button type="button" class="ord danger" onclick="updateAdminBuilder('${escapeHtml(b.id)}','rejected')">⛔ Rad etish</button>
        </div>
      </div>
    `;
  }).join("");
}

async function updateAdminBuilder(builderId, nextStatus) {
  const operatorNotes = String(byId(`opNote_${builderId}`)?.value || "").trim();
  const data = await requestJson(`/api/admin/builders/${builderId}`, {
    method: "PATCH",
    body: JSON.stringify({ verificationStatus: nextStatus, operatorNotes })
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast(`Quruvchi holati "${nextStatus}" ga yangilandi!`);
  await loadAdminBuilders();
  loadVerifiedBuilders();
}
