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
  "Maslahat: Hududiy narxlar (Toshkent va viloyatlar) BOQ jadvaliga avtomatik tatbiq etiladi.",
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
      if (sub) sub.textContent = "2/3 · SHNK me’yorlari va hududiy narxlar asosida QTO + BOQ hisoblanmoqda...";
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
let currentListings = [];
let currentOrders = [];
let editingListingId = null;
let savedProjects = JSON.parse(localStorage.getItem(STORAGE_PROJECTS_KEY) || "[]");
let favoriteListingIds = JSON.parse(localStorage.getItem(STORAGE_FAVORITES_KEY) || "[]");
let telegramPollTimer = null;
let phoneOtpState = { phone: "", requestId: "" };
let guestCity = "Toshkent";
let guestTrialUsed = localStorage.getItem(STORAGE_GUEST_TRIAL_KEY) === "1";
let guestSessionActive = false;
let preferredAuthRole = "customer";
let pendingAuthReturnPage = "";
let currentActivePage = "customer-home";
let currentSurveyStep = 1;
let surveyAnswers = {
  city: "Toshkent",
  floors: 2,
  area: 160,
  style: "Modern",
  wallType: "brick",
  budget: 650,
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
    "ready-projects",
    "messages",
    "favorites",
    "settings",
    "planner",
    "market",
    "equipment",
    "ai3d",
    "result"
  ]),
  provider: new Set(["provider", "provider-home", "marketplace-all", "market", "settings"]),
  admin: new Set([
    "admin",
    "customer-home",
    "projects",
    "tenders",
    "marketplace-all",
    "ready-projects",
    "messages",
    "favorites",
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
  backToEntryGate();
  byId("landingPage")?.classList.add("hidden");
  byId("app")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function backToEntryGate() {
  cancelTelegramAuth();
  preferredAuthRole = "customer";
  pendingAuthReturnPage = "";
  byId("tgStepForm")?.classList.add("hidden");
  byId("guestSurveyBox")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  byId("authGateBanner")?.classList.add("hidden");
  byId("entryGate")?.classList.remove("hidden");
}

function openLoginCard(reason = "", track = "login") {
  cancelTelegramAuth();
  byId("entryGate")?.classList.add("hidden");
  byId("guestSurveyBox")?.classList.add("hidden");
  byId("tgStepWait")?.classList.add("hidden");
  byId("tgStepOnboarding")?.classList.add("hidden");
  byId("tgStepForm")?.classList.remove("hidden");

  const banner = byId("authGateBanner");
  const isProvider = track === "provider";
  if (isProvider) preferredAuthRole = "provider";

  const bannerMsg = reason || (isProvider
    ? "🚜 Xizmat ko‘rsatuvchi (Usta, Texnika, Material do‘koni) sifatida kirish. Kirganingizdan so‘ng e’lon va buyurtmalar kabineti ochiladi."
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

  const backBtn = byId("backToGateBtn");
  if (backBtn) {
    backBtn.classList.toggle("hidden", window.location.pathname === "/logova");
  }

  byId("landingPage")?.classList.add("hidden");
  byId("app")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function chooseVisitorTrack(track) {
  if (track === "provider") {
    openLoginCard("", "provider");
    return;
  }

  preferredAuthRole = "customer";
  if (guestTrialUsed && currentPlan?.project) {
    enterGuestApp("result");
    showToast("Sizning bepul sinov loyihangiz tiklandi. Yuklab olish yoki yangi hisob uchun ro‘yxatdan o‘ting.");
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
  if (key === "budget" && byId("surveyBudgetCustom")) {
    byId("surveyBudgetCustom").value = String(value);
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
  if (prevBtn) prevBtn.textContent = currentSurveyStep === 1 ? "← Tanlovga" : "← Ortga";
  if (nextBtn) nextBtn.textContent = currentSurveyStep === 4 ? "📊 Natija va 3D modelni ko‘rish →" : "Keyingi →";
}

function prevSurveyStep() {
  if (currentSurveyStep <= 1) {
    backToEntryGate();
    return;
  }
  currentSurveyStep -= 1;
  renderSurveyStep();
}

function nextSurveyStep() {
  if (currentSurveyStep < 4) {
    currentSurveyStep += 1;
    renderSurveyStep();
    return;
  }
  finishGuestSurvey();
}

async function finishGuestSurvey() {
  const customArea = Number(byId("surveyAreaCustom")?.value);
  if (Number.isFinite(customArea) && customArea >= 40) {
    surveyAnswers.area = customArea;
  }
  const customBudget = Number(byId("surveyBudgetCustom")?.value);
  if (Number.isFinite(customBudget) && customBudget >= 50) {
    surveyAnswers.budget = customBudget;
  }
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
  if (byId("budget")) byId("budget").value = String(surveyAnswers.budget);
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

  await enterGuestApp("result");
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
      body: JSON.stringify({ phone: rawPhone })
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

    panel?.classList.remove("hidden");
    if (byId("phoneOtpCodeInput")) {
      byId("phoneOtpCodeInput").value = "";
      if (data.mode === "sent") byId("phoneOtpCodeInput").focus();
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
        requestId: phoneOtpState.requestId
      })
    });
    const data = await response.json();
    if (!response.ok || data.error) {
      showAuthError(data.error || "Kod noto‘g‘ri yoki eskirgan.");
      return;
    }
    resetPhoneOtp();
    await handleAuthenticatedUser(data.user, data.token);
  } catch (_e) {
    showAuthError("Kod tekshirishda xatolik.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleAuthenticatedUser(user, token) {
  if (token) {
    authToken = token;
    localStorage.setItem(STORAGE_TOKEN_KEY, authToken);
  }
  currentUser = user;
  localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));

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

  if (!name) {
    showAuthError("Ismingizni kiriting.");
    return;
  }
  if (btn) btn.disabled = true;

  try {
    const data = await requestJson("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify({ name, phone, city, role })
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
      body: JSON.stringify({})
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
      await handleAuthenticatedUser(data.user, data.token || "");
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
  return [currentUser.name, handle, currentUser.city, roleLabel]
    .filter(Boolean)
    .join(" · ");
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
        savedProjects = projData.projects;
        localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects));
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
    badge.classList.remove("hidden");
    badge.textContent = `🟢 Seans ${clock} · ${daysLeft} kun`;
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

function prefillProviderFormDefaults() {
  if (typeof syncListingCatalogOptions === "function") syncListingCatalogOptions();
  if (!currentUser) return;
  if (byId("listingBusiness") && !byId("listingBusiness").value.trim()) {
    byId("listingBusiness").value = currentUser.name || "";
  }
  if (byId("listingPhone") && !byId("listingPhone").value.trim()) {
    byId("listingPhone").value = currentUser.phone || "";
  }
  if (byId("listingCity") && currentUser.city) {
    const cityOpt = Array.from(byId("listingCity").options || []).find(o => o.value === currentUser.city || o.text === currentUser.city);
    if (cityOpt) byId("listingCity").value = cityOpt.value;
  }
}

function openProviderTab(tabName = "listings", options = {}) {
  closeMobileSidebar();
  const nextTab = ["listings", "orders", "builder", "tenders"].includes(tabName) ? tabName : "listings";
  if (!options.fromBack && currentActivePage === "provider" && activeProviderTab && activeProviderTab !== nextTab) {
    providerTabHistory.push(activeProviderTab);
    if (providerTabHistory.length > 20) providerTabHistory.shift();
  }
  activeProviderTab = nextTab;
  if (currentActivePage !== "provider" && canOpenPage("provider")) {
    openPage("provider", { fromBack: options.fromBack });
  }
  document.querySelectorAll(".pvTab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pvtab === activeProviderTab);
  });
  document.querySelectorAll(".pvTabPanel").forEach(panel => {
    panel.classList.toggle("hidden", panel.id !== `pvtab-${activeProviderTab}`);
  });
  document.querySelectorAll("#providerSidebar [data-pvnav]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pvnav === activeProviderTab);
  });
  if (activeProviderTab === "tenders" && currentUser) {
    loadTendersData();
  }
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
  if (activeProviderTab !== "listings") {
    openProviderTab("listings", { fromBack: true });
    return;
  }
  if (pageHistory.length > 0) {
    const prevPage = pageHistory.pop();
    if (prevPage && prevPage !== "provider" && canOpenPage(prevPage)) {
      openPage(prevPage, { fromBack: true });
      return;
    }
  }
  if (currentUser?.isAdmin) {
    openPage("admin", { fromBack: true });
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
  const own = currentListings.filter(isOwnListing);
  const approved = own.filter(item => (item.status || "Published") === "Published");
  const ownIds = new Set(own.map(item => item.id));
  const ownOrders = currentOrders.filter(order =>
    order.providerPhone === currentUser?.phone ||
    order.phone === currentUser?.phone ||
    ownIds.has(order.listingId)
  );
  const openTendersCount = (tendersState?.openTenders || []).length;

  setText("provKpiListings", String(own.length));
  setText("provKpiApproved", String(approved.length));
  setText("provKpiOrders", String(ownOrders.length));
  setText("provKpiTenders", String(openTendersCount));
  setText("orderCountTab", String(ownOrders.length));
  setText("provSideOrderCount", String(ownOrders.length));
  setText("tenderCountTab", String(openTendersCount));
}

async function loadProviderDashboard() {
  if (!currentUser) return;
  providerDataFetchedAt = Date.now();
  try {
    const data = await requestJson("/api/provider/dashboard");
    if (data && !data.error) {
      if (Array.isArray(data.listings)) currentListings = data.listings;
      if (Array.isArray(data.orders)) currentOrders = data.orders;
      if (data.builder) applyBuilderProfileToDom(data.builder);
      renderListings();
      renderProviderOrders();
      updateProviderKpis();
      try {
        localStorage.setItem(`imora_provider_cache_${currentUser.id}`, JSON.stringify({
          listings: currentListings.filter(isOwnListing),
          orders: currentOrders,
          builder: data.builder || null
        }));
      } catch (_e) {}
      return;
    }
  } catch (_e) {}
  await Promise.allSettled([loadListings(), loadOrders(), loadMyBuilderProfile()]);
}

async function refreshProviderDashboard() {
  await Promise.allSettled([loadProviderDashboard(), loadTendersData()]);
  showToast("Kabinet ma’lumotlari yangilandi.");
}

async function enterGuestApp(initialPage = "customer-home") {
  guestSessionActive = true;
  byId("landingPage")?.classList.add("hidden");
  byId("registerPage")?.classList.add("hidden");
  byId("app")?.classList.remove("hidden");
  setText("userMini", `Mehmon (${guestCity}) · 1 bepul sinov`);
  setText("authActionBtn", "Kirish / Ro‘yxat");
  byId("adminNavBtn")?.classList.add("hidden");
  byId("adminSideBtn")?.classList.add("hidden");
  byId("guestTrialBanner")?.classList.remove("hidden");
  byId("customerSidebar")?.classList.remove("hidden");
  byId("providerSidebar")?.classList.add("hidden");
  document.querySelector(".appLayout")?.classList.remove("providerMode");

  setRoleMode("customer");
  if (currentPlan?.project) {
    renderResult(currentPlan);
  }
  openPage(initialPage);
  loadListings();
  loadVerifiedBuilders();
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
  fillSettingsForm();

  setRoleMode(currentUser.role || "customer");

  if (isProviderOnly) {
    prefillProviderFormDefaults();
    try {
      const cached = JSON.parse(localStorage.getItem(`imora_provider_cache_${currentUser.id}`) || "null");
      if (cached) {
        if (Array.isArray(cached.listings) && !currentListings.length) currentListings = cached.listings;
        if (Array.isArray(cached.orders) && !currentOrders.length) currentOrders = cached.orders;
        if (cached.builder) applyBuilderProfileToDom(cached.builder);
        renderListings();
        renderProviderOrders();
      }
    } catch (_e) {}

    openHome();
    openProviderTab(activeProviderTab || "listings");
    localStorage.removeItem(STORAGE_GUEST_PLAN_KEY);
    Promise.allSettled([loadProviderDashboard(), loadTendersData(), loadVerifiedBuilders()]);
    return;
  }

  // Open home/target immediately, load customer data in parallel
  const returnTarget = pendingAuthReturnPage;
  pendingAuthReturnPage = "";
  if (returnTarget && canOpenPage(returnTarget)) {
    openPage(returnTarget);
  } else {
    openHome();
  }

  const workspaceTask = loadUserWorkspaceData();
  loadListings();
  loadVerifiedBuilders();
  loadOrders();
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
    localStorage.removeItem(STORAGE_GUEST_PLAN_KEY);
  }
}

async function init() {
  const wantsLogova = window.location.pathname === "/logova";
  const hadCachedUser = Boolean(currentUser && currentUser.id);

  // Instant zero-flicker restore: if logged in before, stay straight inside the workspace immediately
  if (hadCachedUser) {
    if (currentUser.profileCompleted || currentUser.isAdmin) {
      await enterApp();
      if (wantsLogova && currentUser.isAdmin) openAdminPanel();
    } else {
      await handleAuthenticatedUser(currentUser, "");
    }
  }

  try {
    const response = await fetch("/api/auth/me", {
      headers: authHeaders(),
      credentials: "same-origin"
    });
    if (response.ok) {
      const data = await response.json();
      if (data.user) {
        currentUser = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
        recordSessionMeta(data.sessionExpiresAt);
        setText("userMini", currentUserLabel());
        if (!hadCachedUser) {
          if (currentUser.profileCompleted || currentUser.isAdmin) {
            await enterApp();
          } else {
            await handleAuthenticatedUser(currentUser, "");
          }
          if (wantsLogova && data.user.isAdmin) openAdminPanel();
        }
        return;
      }
    }
    // Only sign out if server explicitly rejects token/cookie (401/403)
    if (response.status !== 401 && response.status !== 403) {
      return;
    }
  } catch (_e) {
    // Transient network/server error: keep cached session active and retry on keepalive timer
    if (hadCachedUser) return;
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
    renderListings();
    if (!verifiedBuilders.length) loadVerifiedBuilders();
    else renderVerifiedBuilders();
  }
  if (name === "provider") {
    prefillProviderFormDefaults();
    updateProviderKpis();
    if (Date.now() - providerDataFetchedAt > 4000) {
      loadProviderDashboard();
      loadTendersData();
    }
  }
  if (name === "favorites") renderFavorites();
  if (name === "settings") fillSettingsForm();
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
      "tenders",
      "ready-projects",
      "messages",
      "favorites",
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
    budget: inputNumber("budget"),
    city: currentUser?.city || guestCity || "Toshkent",
    style: inputValue("style", "Modern"),
    wallType: inputValue("wallType", "brick"),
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
  if (!currentUser && guestTrialUsed) {
    requireRegisteredUser(
      "1 martalik bepul AI smeta sinovingiz ishlatildi. Yangi smeta hisoblash va saqlash uchun ro‘yxatdan o‘ting.",
      "planner"
    );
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
    setText("aiText", data.error);
    return null;
  }

  if (window.__imoraPlan2D) {
    data.plan2d = window.__imoraPlan2D;
  }
  if (window.__imoraPlan2DSvg) {
    data.plan2dSvg = window.__imoraPlan2DSvg;
  }

  currentPlan = data;
  if (!currentUser) {
    guestTrialUsed = true;
    localStorage.setItem(STORAGE_GUEST_TRIAL_KEY, "1");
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

function buildStampedBlueprintSvg(rawSvg, planData) {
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
    <text x="0" y="-8" font-size="11" font-weight="700" font-family="Arial,sans-serif" fill="#64748B">GOST / SHNK BURCHAK SHTAMPI</text>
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

    <text x="407" y="30" text-anchor="middle" font-size="15" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">${floors} qavatli ${style} turar-joy loyihasi</text>
    <text x="407" y="70" text-anchor="middle" font-size="13" font-weight="700" font-family="Arial,sans-serif" fill="#334155">${city} sh. · H = ${floorHeight} m</text>
    <text x="327" y="108" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">Umumiy maydon: ${totalArea} m²</text>
    <text x="327" y="126" text-anchor="middle" font-size="12" font-family="Arial,sans-serif" fill="#334155">Devor: ${wallLabel}</text>
    <text x="327" y="161" text-anchor="middle" font-size="12" font-weight="700" font-family="Arial,sans-serif" fill="#11182B">Arxitektura va Rejalashtirish Qismi</text>

    <text x="471" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Masshtab</text>
    <text x="471" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">1:100</text>
    <text x="524" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Varaq</text>
    <text x="524" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">1</text>
    <text x="577" y="102" text-anchor="middle" font-size="10" font-family="Arial,sans-serif" fill="#64748B">Bosqich</text>
    <text x="577" y="124" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#D48024">EP</text>
    <text x="524" y="161" text-anchor="middle" font-size="13" font-weight="800" font-family="Arial,sans-serif" fill="#11182B">imoraspace.uz</text>
  </g>
</svg>`;
}

function downloadStampedBlueprint(format = "png") {
  if (!requireRegisteredUser("Burchak shtampli 2D arxitektura chizmasini yuklab olish uchun ro‘yxatdan o‘ting.", "result")) return;
  const rawSvg = currentPlan?.plan2dSvg || window.__imoraPlan2DSvg;
  if (!rawSvg) {
    showToast("Avval 2D reja yarating.", false);
    return;
  }
  const stamped = buildStampedBlueprintSvg(rawSvg, currentPlan);
  const totalArea = Math.round(currentPlan?.boq?.geometrySummary?.totalFloorAreaM2 || (Number(currentPlan?.project?.area || 0) * Number(currentPlan?.project?.floors || 1)) || 160);

  if (format === "pdf") {
    const win = window.open("", "_blank");
    if (!win) {
      showToast("Brauzerda pop-up oynaga ruxsat bering yoki PNG/SVG yuklab oling.", false);
      return;
    }
    win.document.write(`<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>IMORA 2D Arxitektura Chizmasi — ${totalArea} m²</title><style>@page{size:A3 landscape;margin:6mm}body{margin:0;display:flex;align-items:center;justify-content:center;background:#fff}svg{width:100%;height:auto;max-height:100vh}</style></head><body>${stamped}<script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script></body></html>`);
    win.document.close();
    showToast("A3 formatdagi PDF chop etish oynasi ochildi!");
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
      pricingBasis: data?.marketPricing?.summaryLabel || "SHNK va Logova bozor bazaviy narxlari",
      assumptions: [`Devor: ${wallMap[project.wallType] || "Pishiq g‘isht"}`, `Seysmika: ${project.seismicZone || 8} ball`, `Shahar: ${city}`],
      allowances: "Beton +3%, Devor/Sement +5%, Tom +6–14%, Armatura +10%, Kabel/Truba +12%",
      exclusions: "Yer uchastkasi qiymati, tashqi kommunal tarmoqlarga ulanish (TU), mebel va landshaft ishlari kiritilmagan."
    }
  };
}

function downloadProjectEstimate() {
  if (!requireRegisteredUser("Smeta hisobotini yuklab olish uchun ro‘yxatdan o‘ting.", "result")) return;
  if (!currentPlan?.project) {
    showToast("Avval loyiha smetasini yarating.", false);
    return;
  }

  const { project, materials = [], costs = {}, aiText = "", boq = null } = currentPlan;
  const val = getPlanValidation(currentPlan);
  const totalArea = Math.round(boq?.geometrySummary?.totalFloorAreaM2 || (Number(project.area || 0) * Number(project.floors || 1)));
  const rawSvg = currentPlan.plan2dSvg || window.__imoraPlan2DSvg || "";
  const stampedSvgHtml = rawSvg ? `<div class="sheetBreak"><h2>2D Arxitektura Rejasi (Burchak shtampi bilan)</h2><div class="svgBox">${buildStampedBlueprintSvg(rawSvg, currentPlan)}</div></div>` : "";
  const boeHtml = `
    <div class="boeBox">
      <h2>Basis of Estimate (Smeta Asosi — ${escapeHtml(val.standardRef || "AACE 31R-03")})</h2>
      <div class="boeGrid">
        <div><b>Aniqlik sinfi:</b> ${escapeHtml(val.estimateClass)} (${escapeHtml(val.accuracyRange)})<br><small>${escapeHtml(val.classDesc || "")}</small></div>
        <div><b>Benchmark validatsiya:</b> ${escapeHtml(val.benchmark.badgeText)} (${val.benchmark.deviationPct >= 0 ? "+" : ""}${val.benchmark.deviationPct}%)<br><small>${escapeHtml(val.benchmark.note || "")}</small></div>
        <div><b>Hajm asosi (Scope):</b> ${escapeHtml(val.basisOfEstimate.scopeBasis)}</div>
        <div><b>Narx manbasi:</b> ${escapeHtml(val.basisOfEstimate.pricingBasis)}</div>
        <div><b>Konstruktiv farazlar:</b> ${(val.basisOfEstimate.assumptions || []).map(a => escapeHtml(a)).join(" · ")}</div>
        <div><b>Normativ zaxiralar:</b> ${escapeHtml(val.basisOfEstimate.allowances)}</div>
      </div>
      <p style="margin:8px 0 6px"><b>Kiritilmagan xarajatlar (Exclusions):</b> ${escapeHtml(val.basisOfEstimate.exclusions)}</p>
      <div class="boeChecks">${(val.reviewChecks || []).map(c => `<span class="chk ${c.status}">${c.status === "ok" ? "✅" : "⚠️"} ${escapeHtml(c.label)}: ${escapeHtml(c.detail)}</span>`).join("")}</div>
    </div>`;
  const rowsHtml = materials
    .map(m => `<tr>
      <td><b>${escapeHtml(m.name)}</b><br><small>${escapeHtml(m.basis || "")}</small></td>
      <td>${Number(m.qty).toLocaleString("uz-UZ")} ${escapeHtml(m.unit)}</td>
      <td>${escapeHtml(m.packLabel || "-")}${m.wastePct ? ` (+${m.wastePct}% zaxira)` : ""}</td>
      <td>${money(m.total)}</td>
    </tr>`)
    .join("");
  const boqGeoHtml = boq?.geometrySummary ? `
    <div class="kpi">
      <div class="box"><b>Devor uzunligi:</b><br>Tashqi ${boq.geometrySummary.extWallLenM} m · Ichki ${boq.geometrySummary.intWallLenM} m</div>
      <div class="box"><b>Sof devor &amp; Proyomlar:</b><br>${boq.geometrySummary.extNetWallAreaM2} m² · ${boq.geometrySummary.windowsCount} deraza (${boq.geometrySummary.windowsAreaM2} m²)</div>
      <div class="box"><b>Tom &amp; Nam zona:</b><br>Tom ${boq.geometrySummary.roofProjAreaM2} m² · Sanuzel ${boq.geometrySummary.wetAreaM2} m²</div>
    </div>` : "";
  const html = `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>IMORA BOQ Smeta — ${totalArea} m²</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;max-width:980px;margin:28px auto;padding:0 20px;color:#11182B}
h1,h2{color:#11182B;border-bottom:3px solid #D48024;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin:18px 0}
th,td{border:1px solid #DCE4EF;padding:9px 12px;text-align:left;vertical-align:top}th{background:#11182B;color:#fff}
small{color:#526079}
.kpi{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0}.box{padding:12px;border:1px solid #E4C399;border-radius:10px;background:#FAF5EE}
.boeBox{padding:14px 16px;border:1px solid #CBD5E1;border-radius:12px;background:#F8FAFC;margin:16px 0}
.boeBox h2{margin:0 0 10px;font-size:16px}
.boeGrid{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;font-size:13px}
.boeChecks{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.chk{padding:4px 8px;border-radius:6px;font-size:12px;font-weight:700;background:#ECFDF5;color:#065F46;border:1px solid #A7F3D0}
.chk.warn{background:#FEF3C7;color:#92400E;border-color:#FCD34D}
.ai{white-space:pre-line;background:#F4F8FC;padding:14px;border-radius:10px;border:1px solid #DCE4EF}
.sheetBreak{margin-top:28px;page-break-before:always}
.svgBox{border:1px solid #DCE4EF;border-radius:10px;overflow:hidden;background:#fff}</style></head>
<body><h1>IMORA — Muhandislik BOQ va Qurilish Smeta Vedomosti</h1>
<p><b>Buyurtmachi:</b> ${escapeHtml(currentUser?.name || "")} (${escapeHtml(currentUser?.phone || "")}) · <b>Shahar:</b> ${escapeHtml(project.city)} · <b>Usul:</b> ${escapeHtml(boq?.methodLabel || "BOQ")}</p>
<div class="kpi"><div class="box"><b>Maydon:</b><br>${totalArea} m² (${project.floors} qavat)</div>
<div class="box"><b>Jami smeta:</b><br>${money(costs.totalCost || 0)}</div>
<div class="box"><b>Materiallar:</b><br>${money(costs.materialTotal || 0)}</div></div>
${boeHtml}
${boqGeoHtml}
<table><thead><tr><th>Material va asos (QTO)</th><th>Miqdor</th><th>Qadoq / Zakup (BOQ)</th><th>Summasi</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<h3>AI Xulosa</h3><div class="ai">${escapeHtml(aiText)}</div>${stampedSvgHtml}</body></html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `imora-smeta-${totalArea}m2.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Smeta va shtampli 2D chizma yuklab olindi!");
}

function handleDownload3DSnapshot() {
  if (!requireRegisteredUser("3D model rasmini yuklab olish uchun ro‘yxatdan o‘ting.", currentActivePage || "result")) return;
  if (typeof window.download3DSnapshot === "function") {
    window.download3DSnapshot();
  }
}

async function saveCurrentProjectManually() {
  if (!requireRegisteredUser("Loyihani profilingizga saqlash uchun ro‘yxatdan o‘ting.", "result")) return;
  if (!currentPlan?.project) {
    showToast("Avval loyiha smetasini yarating.", false);
    return;
  }
  await saveProjectSnapshot(currentPlan);
  showToast("Loyiha profilingizga saqlandi!");
}

async function saveProjectSnapshot(data) {
  if (!data?.project || !currentUser) return;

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
    if (res.project) item = res.project;
  } catch (_e) {}

  savedProjects = [item, ...savedProjects].slice(0, 12);
  localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(savedProjects));
  renderHomeProjects();
  renderSavedProjects();
}

function projectCard(project, index, compact = false) {
  const data = project.plan || {};
  const p = data.project || {};
  const totalArea = Math.round(Number(p.area || 0) * Number(p.floors || 1));
  const totalCost = data.costs?.totalCost || 0;
  const months = data.prediction?.months || 0;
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
            <button onclick="restoreProject(${index}, 'ai3d')" class="ord ghostAction">3D model</button>
          </div>
          <small>${months ? `${months} oy taxmin` : "Smeta va maslahat saqlangan"}</small>
        `}
      </div>
    </div>
  `;
}

function newProjectCard() {
  return `
    <button class="projectCard newProject" onclick="openPage('planner')">
      <span class="plus">＋</span>
      <b>Yangi prayekt yaratish</b>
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
    syncPlannerInputsFrom2D(item.plan.plan2d, item.plan.plan2dSvg || "");
    if (item.plan.plan2d.spec) {
      postToStudio2D("IMORA_SET_SPEC", item.plan.plan2d.spec);
    }
  }
  renderResult(currentPlan);
  openPage(target);
  if (target === "ai3d" && typeof build3D === "function") {
    setTimeout(build3D, 120);
  }
}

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
  const stampedSvg = rawSvg ? buildStampedBlueprintSvg(rawSvg, data) : "";
  const floors = Number(project.floors || 1);
  const val = getPlanValidation(data);
  const benchPerSqmMln = (val.benchmark.actualPerSqm / 1e6).toFixed(2);
  const benchMinMln = (val.benchmark.benchMin / 1e6).toFixed(1);
  const benchMaxMln = (val.benchmark.benchMax / 1e6).toFixed(1);

  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="resExecBar">
      <div class="resExecLeft">
        <h2 class="resExecTitle">${floors} qavatli ${escapeHtml(project.style || "Modern")} uy · ${totalArea} m² · ${escapeHtml(project.city || guestCity || "Toshkent")}</h2>
        <div class="resExecPills">
          <span class="resKpiPill gold">💰 Umumiy smeta: <b>${compactMillion(displayCost)} so‘m</b></span>
          <span class="resKpiPill">⏱ Muddat: <b>${prediction.months || 6} oy</b></span>
          <span class="resKpiPill">👷 Brigada: <b>${prediction.workers || 5} usta</b></span>
          <span class="resKpiPill ${val.estimateClass === "Class 3" ? "ok" : "warn"}" title="${escapeHtml(val.classDesc || "")}">🎯 <b>${escapeHtml(val.estimateClass)}</b> (${escapeHtml(val.accuracyRange)})</span>
          <span class="resKpiPill ${val.benchmark.status === "passed" ? "ok" : "warn"}" title="${escapeHtml(val.benchmark.note || "")}">${val.benchmark.status === "passed" ? "✅" : "⚠️"} <b>${escapeHtml(val.benchmark.badgeText)}</b></span>
          <span class="resKpiPill" title="Smeta narx manbasi">📊 ${escapeHtml(data.marketPricing?.summaryLabel || "SHNK va Logova bozor bazaviy narxlari")}</span>
        </div>
      </div>
      <div class="resExecActions">
        <button type="button" class="btn ghost small" onclick="saveCurrentProjectManually()">💾 Saqlash</button>
        <button type="button" class="btn small" onclick="downloadProjectEstimate()">📥 Chop etish / PDF</button>
      </div>
    </div>

    <div class="resExecSplit">
      <div class="resVisualCard">
        <div class="resVisualViewport">
          <div id="result3dPane" class="${activeResultVisualMode === "3d" ? "" : "hidden"}">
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
              <button type="button" class="res3dBtn" data-view="floor1" onclick="set3DFloorView('floor1')">1-qavat</button>
              ${floors >= 2 ? `<button type="button" class="res3dBtn" data-view="floor2" onclick="set3DFloorView('floor2')">2-qavat</button>` : ""}
              <button type="button" class="res3dBtn" data-view="cutaway" onclick="set3DFloorView('cutaway')">Tomni yechish</button>
              <button type="button" class="res3dBtn" id="res3dSunBtn" onclick="toggleResSunPopover()">☀️ Quyosh</button>
              <button type="button" class="res3dBtn" onclick="handleDownload3DSnapshot()">📸 Snapshot</button>
              <button type="button" class="res3dBtn" onclick="openPage('ai3d')">AR</button>
            </div>
          </div>

          <div id="result2dPane" class="res2dStage ${activeResultVisualMode === "2d" ? "" : "hidden"}">
            <div class="res2dTopBar">
              <span class="badge">GOST / SHNK Burchak shtampli chizma</span>
              <div class="resExportMenu">
                <button type="button" class="btn small" onclick="downloadStampedBlueprint('pdf')">📄 PDF (A3)</button>
                <button type="button" class="btn ghost small" onclick="downloadStampedBlueprint('png')">🖼️ HD PNG</button>
                <button type="button" class="btn ghost small" onclick="downloadStampedBlueprint('svg')">📐 SVG</button>
              </div>
            </div>
            ${stampedSvg
              ? `<div class="stampedPreviewWrap">${stampedSvg}</div>`
              : `<div class="emptyState"><p>2D chizma hali yuklanmadi. Planner orqali qayta yarating.</p></div>`
            }
          </div>
        </div>

        <div class="resViewSwitchWrap">
          <div class="resViewSwitch">
            <button type="button" class="resSwitchBtn ${activeResultVisualMode === "3d" ? "active" : ""}" data-mode="3d" onclick="switchResultVisual('3d')">3D Model</button>
            <button type="button" class="resSwitchBtn ${activeResultVisualMode === "2d" ? "active" : ""}" data-mode="2d" onclick="switchResultVisual('2d')">2D Arxitektura chizmasi</button>
          </div>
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
                      <b>${compactMillion(stCost)} so‘m</b>
                    </div>
                    <div class="resStageTrack"><div class="resStageFill" style="width:${pct}%"></div></div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <div class="resCtaGroup">
            <button type="button" class="resMarketCta" onclick="openPage('market')">To‘liq Material (BOQ) va Brigada tanlash →</button>
            <div class="resSubActions">
              <button type="button" class="btn ghost small" onclick="openTenderFromPlan()">👷 Brigadalardan taklif</button>
              <button type="button" class="btn ghost small" onclick="downloadStampedBlueprint('png')">📐 2D Chizma (PNG)</button>
            </div>
          </div>
        </div>

        <div class="resCard resValCard">
          <div class="resValHead">
            <h3>Sifat va Validatsiya (${escapeHtml(val.standardRef || "AACE 31R-03")})</h3>
            <span class="badge">${escapeHtml(val.estimateClass)} · ${escapeHtml(val.accuracyRange)}</span>
          </div>
          <div class="resValMetrics">
            <div>
              <b>${benchPerSqmMln} mln / m²</b>
              <small>Hududiy me’yor: ${benchMinMln}–${benchMaxMln} mln/m² (${val.benchmark.deviationPct >= 0 ? "+" : ""}${val.benchmark.deviationPct}%)</small>
            </div>
            <span class="status ${val.benchmark.status === "passed" ? "ok" : "warn"}">${escapeHtml(val.benchmark.badgeText)}</span>
          </div>
          <div class="resValChecks">
            ${(val.reviewChecks || []).map(c => `<span class="valCheckPill ${c.status}" title="${escapeHtml(c.detail)}">${c.status === "ok" ? "✅" : "⚠️"} ${escapeHtml(c.label)}</span>`).join("")}
          </div>
          <div class="resValFoot">
            <span>Basis of Estimate PDF hisobotga kiritilgan</span>
            <button type="button" class="btn ghost small" onclick="downloadProjectEstimate()">📄 BOE / PDF</button>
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

function renderMaterialsTable(materials, supplier) {
  const tableBody = byId("materialsBody");
  if (!tableBody) return;

  tableBody.innerHTML = materials.map((material, index) => {
    const offers = Array.isArray(material.marketOffers) ? material.marketOffers : [];
    const bestOffer = offers[0] || null;
    const stock = bestOffer ? Number(bestOffer.stock || 0) : (supplier?.stock?.[material.key] || 0);
    const hasEnoughStock = stock >= material.qty;
    const src = material.priceSource;
    const isLiveSrc = src && (src.sourceType === "city-market" || src.sourceType === "national-market");
    const srcLabel = src?.sourceLabel || "SHNK / Logova bazaviy narxi";

    return `
      <tr>
        <td><b>${escapeHtml(material.name)}</b></td>
        <td>
          ${escapeHtml(material.type)}<br><small>${escapeHtml(material.basis || "")}</small>
          <br><span class="priceSourceTag ${isLiveSrc ? "live" : ""}">${escapeHtml(srcLabel)}</span>
        </td>
        <td>${material.qty.toLocaleString("uz-UZ")} ${escapeHtml(material.unit)}</td>
        <td><b>${escapeHtml(material.packLabel || "-")}</b>${material.wastePct ? `<br><small>+${material.wastePct}% zaxira</small>` : ""}</td>
        <td><b>${money(material.total)}</b></td>
        <td>
          ${bestOffer
            ? `<b>🏪 ${escapeHtml(bestOffer.business)}</b><br><small>${money(bestOffer.normalizedPrice)} / ${escapeHtml(material.unit)} · Ombor: ${stock.toLocaleString("uz-UZ")}</small><br><button type="button" class="marketChooseBtn" onclick="openMaterialOffersModal(${index})">Do‘kon tanlash (${offers.length})</button>`
            : `${escapeHtml(supplier?.name || "-")}<br><small>Ombor: ${stock.toLocaleString("uz-UZ")}</small>`
          }
        </td>
        <td><span class="status ${hasEnoughStock ? "ok" : "bad"}">${hasEnoughStock ? "Bor" : "Yetmaydi"}</span></td>
        <td><button class="ord" id="ord${index}" onclick="${offers.length ? `openMaterialOffersModal(${index})` : `orderMaterial(${index})`}">${offers.length ? "Tanlash" : "Buyurtma"}</button></td>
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
                <small>Ombor: ${Number(offer.stock || 0).toLocaleString("uz-UZ")} · Aloqa: ${locked ? "+998 •• ••• •• ••" : escapeHtml(offer.phone || "-")}</small>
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

  box.innerHTML = suppliers.slice(0, 3).map((supplier, index) => {
    const locked = !currentUser || supplier.phoneLocked;
    return `
    <div class="itemCard">
      <h3>${escapeHtml(supplier.name)}</h3>
      <p>${escapeHtml(supplier.city)} · ${supplier.rating} reyting · ${escapeHtml(supplier.delivery)}</p>
      <p><b>Status:</b> ${escapeHtml(supplier.status)}</p>
      <p><b>Ombor mosligi:</b> ${supplier.inventoryFit}%</p>
      <span class="status ${statusClass(supplier.score)}">${statusText(supplier.score)} · ${supplier.score}%</span>
      <p><b>Telefon:</b> ${locked ? "+998 •• ••• •• ••" : escapeHtml(supplier.phone)}</p>
      ${locked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Sotuvchi raqamini ko‘rish uchun ro‘yxatdan o‘ting.', 'market')">🔓 Raqamni ko‘rish</button>` : ""}
      <button class="ord wide" id="sup${index}" onclick="orderSupplier(${index})">Shu sotuvchidan buyurtma</button>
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

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    credentials: "same-origin",
    body: JSON.stringify(body)
  });
  return response.json();
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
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

function listingCard(item, editable = false) {
  const canOrder = !editable && currentUser?.role !== "provider";
  const safeId = escapeHtml(item.id);
  const status = item.status || "Published";
  const statusTextLabel = status === "Published" ? "Tasdiqlangan ✓" : (status === "Moderation" ? "Moderatsiyada" : status);
  const liked = isFavoriteListing(item.id);
  const phoneLocked = !currentUser || item.phoneLocked;
  return `
    <div class="itemCard">
      ${canOrder ? `<button class="favBtn ${liked ? "active" : ""}" onclick="toggleFavoriteListing('${safeId}')" title="Yoqtirganlarga saqlash">☆</button>` : ""}
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
      <p><b>Tur:</b> ${escapeHtml(item.typeLabel)}</p>
      <p><b>Narx:</b> ${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${escapeHtml(item.unit)}</p>
      <p><b>Ombor:</b> ${Number(item.stock).toLocaleString("uz-UZ")}</p>
      <p><b>Telefon:</b> ${phoneLocked ? "+998 •• ••• •• ••" : escapeHtml(item.phone)}</p>
      ${!editable && phoneLocked ? `<button type="button" class="unlockPhoneBtn" onclick="requireRegisteredUser('Sotuvchi / usta telefon raqamini olish uchun ro‘yxatdan o‘ting.', 'marketplace-all')">🔓 Raqamni olish</button>` : ""}
      <span class="status ${status === "Moderation" ? "warn" : "ok"}">${escapeHtml(statusTextLabel)}</span>
      ${editable ? `
        <div class="listingActions">
          <button class="ord" onclick="editListing('${safeId}')">Edit</button>
          <button class="ord danger" onclick="deleteListing('${safeId}')">Delete</button>
        </div>
      ` : ""}
      ${canOrder ? `<button class="ord wide" id="listingOrder-${safeId}" onclick="orderListing('${safeId}')">Buyurtma berish</button>` : ""}
    </div>
  `;
}

function applyMarketQuickChip(chip) {
  document.querySelectorAll(".mChip").forEach(el => {
    el.classList.toggle("active", el.dataset.mchip === chip);
  });
  if (chip === "all") {
    if (byId("listingTypeFilter")) byId("listingTypeFilter").value = "all";
    if (byId("listingStatusFilter")) byId("listingStatusFilter").value = "all";
  } else if (["material", "equipment", "service"].includes(chip)) {
    if (byId("listingTypeFilter")) byId("listingTypeFilter").value = chip;
    if (byId("listingStatusFilter")) byId("listingStatusFilter").value = "all";
  } else if (chip === "verified") {
    if (byId("listingTypeFilter")) byId("listingTypeFilter").value = "all";
    if (byId("listingStatusFilter")) byId("listingStatusFilter").value = "published";
  } else if (chip === "favorites") {
    if (byId("listingTypeFilter")) byId("listingTypeFilter").value = "all";
    if (byId("listingStatusFilter")) byId("listingStatusFilter").value = "favorites";
  }
  renderListings();
  renderVerifiedBuilders();
}

function syncMarketChipsFromSelect() {
  const typeVal = inputValue("listingTypeFilter", "all");
  const statusVal = inputValue("listingStatusFilter", "all");
  let active = "all";
  if (statusVal === "favorites") active = "favorites";
  else if (statusVal === "published") active = "verified";
  else if (typeVal !== "all") active = typeVal;
  document.querySelectorAll(".mChip").forEach(el => {
    el.classList.toggle("active", el.dataset.mchip === active);
  });
}

function resetMarketplaceFilters() {
  if (byId("listingSearch")) byId("listingSearch").value = "";
  if (byId("listingTypeFilter")) byId("listingTypeFilter").value = "all";
  if (byId("listingCityFilter")) byId("listingCityFilter").value = "all";
  if (byId("listingStatusFilter")) byId("listingStatusFilter").value = "all";
  if (byId("listingPriceMin")) byId("listingPriceMin").value = "";
  if (byId("listingPriceMax")) byId("listingPriceMax").value = "";
  if (byId("listingSortFilter")) byId("listingSortFilter").value = "newest";
  if (byId("builderSpecFilter")) byId("builderSpecFilter").value = "all";
  syncMarketChipsFromSelect();
  renderListings();
  renderVerifiedBuilders();
}

function renderListings() {
  const ownListings = currentListings.filter(isOwnListing);
  const ownSearch = inputValue("ownListingSearch").trim().toLowerCase();
  const ownStatus = inputValue("ownListingStatusFilter", "all");
  const filteredOwnListings = ownListings.filter(item => {
    const hay = `${item.title} ${item.business} ${item.city} ${item.note}`.toLowerCase();
    return (!ownSearch || hay.includes(ownSearch)) &&
      (ownStatus === "all" || (item.status || "Published") === ownStatus);
  });

  const marketSearch = inputValue("marketOfferSearch").trim().toLowerCase();
  const marketCity = inputValue("marketOfferCity", "all");
  const marketSort = inputValue("marketOfferSort", "newest");
  const materialListings = currentListings
    .filter(item => {
      if (item.type !== "material") return false;
      const hay = `${item.title} ${item.business} ${item.city} ${item.note}`.toLowerCase();
      return (!marketSearch || hay.includes(marketSearch)) &&
        (marketCity === "all" || item.city === marketCity);
    })
    .slice()
    .sort((a, b) => {
      if (marketSort === "price_asc") return Number(a.price || 0) - Number(b.price || 0);
      if (marketSort === "price_desc") return Number(b.price || 0) - Number(a.price || 0);
      return 0;
    });

  const equipmentListings = currentListings.filter(item => item.type === "equipment" || item.type === "service");

  const search = inputValue("listingSearch").trim().toLowerCase();
  const typeFilter = inputValue("listingTypeFilter", "all");
  const cityFilter = inputValue("listingCityFilter", "all");
  const statusFilter = inputValue("listingStatusFilter", "all");
  const priceMinRaw = inputValue("listingPriceMin", "").trim();
  const priceMaxRaw = inputValue("listingPriceMax", "").trim();
  const priceMin = priceMinRaw ? Number(priceMinRaw) : null;
  const priceMax = priceMaxRaw ? Number(priceMaxRaw) : null;
  const sortMode = inputValue("listingSortFilter", "newest");

  const filteredListings = currentListings
    .filter(item => {
      const text = `${item.title} ${item.business} ${item.typeLabel} ${item.city} ${item.note}`.toLowerCase();
      const price = Number(item.price || 0);
      const status = item.status || "Published";
      return (!search || text.includes(search)) &&
        (typeFilter === "all" || item.type === typeFilter) &&
        (cityFilter === "all" || item.city === cityFilter) &&
        (statusFilter === "all" ||
          (statusFilter === "published" && status === "Published") ||
          (statusFilter === "favorites" && isFavoriteListing(item.id))) &&
        (priceMin === null || !Number.isFinite(priceMin) || price >= priceMin) &&
        (priceMax === null || !Number.isFinite(priceMax) || price <= priceMax);
    })
    .slice()
    .sort((a, b) => {
      if (sortMode === "price_asc") return Number(a.price || 0) - Number(b.price || 0);
      if (sortMode === "price_desc") return Number(b.price || 0) - Number(a.price || 0);
      if (sortMode === "stock_desc") return Number(b.stock || 0) - Number(a.stock || 0);
      return 0;
    });

  const resultBadge = byId("marketResultCount");
  if (resultBadge) {
    resultBadge.textContent = `Topildi: ${filteredListings.length} ta e’lon`;
  }

  const providerBox = byId("listingCards");
  if (providerBox) {
    providerBox.innerHTML = filteredOwnListings.length
      ? filteredOwnListings.map(item => listingCard(item, true)).join("")
      : (ownListings.length
        ? "<p>Filter bo‘yicha o‘zingizning e’lonlaringiz topilmadi.</p>"
        : "<p>Sizda hali e’lon yo‘q. Chapdagi forma orqali birinchi e’loningizni joylang.</p>");
  }

  const marketBox = byId("marketListings");
  if (marketBox) {
    marketBox.innerHTML = materialListings.length
      ? materialListings.map(item => listingCard(item)).join("")
      : "<p>Bu filter bo‘yicha material e’loni topilmadi.</p>";
  }

  const equipmentBox = byId("equipmentListings");
  if (equipmentBox) {
    equipmentBox.innerHTML = equipmentListings.length
      ? equipmentListings.map(item => listingCard(item)).join("")
      : "<p>Hali texnika yoki usta e’loni yo‘q.</p>";
  }

  const allBox = byId("allListings");
  if (allBox) {
    allBox.innerHTML = filteredListings.length
      ? filteredListings.map(item => listingCard(item)).join("")
      : `<div class="emptyState" style="grid-column:1/-1"><h3>Filter bo‘yicha e’lon topilmadi.</h3><p>Qidiruv so‘zini o‘zgartiring yoki filterlarni tozalang.</p><button type="button" class="btn small" onclick="resetMarketplaceFilters()">↺ Filterlarni tozalash</button></div>`;
  }

  setText(
    "listingStatus",
    ownListings.length
      ? `${ownListings.length} ta e’loningiz faol. Tahrirlash uchun karta ichidagi «Edit» tugmasini bosing.`
      : "Hali e’lon qo‘shilmagan."
  );
  updateProviderKpis();
  renderFavorites();
}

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
    renderListings();
    renderProviderOrders();
  } catch (error) {
    setText("listingStatus", "E’lonlarni yuklashda xatolik yuz berdi.");
  }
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
  } catch (error) {
    currentOrders = [];
    renderProviderOrders();
  }
}

function renderProviderOrders() {
  const box = byId("providerOrders");
  const count = byId("orderCount");
  if (!box || !count) return;

  const ownListings = currentListings.filter(isOwnListing);
  const ownListingIds = new Set(ownListings.map(item => item.id));
  const providerOrders = currentOrders.filter(order =>
    order.providerPhone === currentUser?.phone ||
    order.phone === currentUser?.phone ||
    ownListingIds.has(order.listingId)
  );

  count.textContent = providerOrders.length;
  count.className = `status ${providerOrders.length ? "warn" : "ok"}`;
  updateProviderKpis();

  if (!providerOrders.length) {
    box.innerHTML = "<p>Hali buyurtma yo‘q.</p>";
    return;
  }

  box.innerHTML = providerOrders.map(order => `
    <div class="itemCard orderNotice">
      <h3>${escapeHtml(order.item)}</h3>
      <p><b>Mijoz:</b> ${escapeHtml(order.user?.name || "Noma’lum")} · ${escapeHtml(order.user?.phone || "telefon yo‘q")}</p>
      <p><b>Miqdor:</b> ${escapeHtml(order.qty || "loyiha bo‘yicha")}</p>
      <p><b>Summa:</b> ${money(order.price || 0)}</p>
      <span class="status warn">${escapeHtml(order.status || "Qabul qilindi")}</span>
      <p>${new Date(order.createdAt).toLocaleString("uz-UZ")}</p>
    </div>
  `).join("");
}

const MARKET_CATALOG_OPTIONS = {
  material: [
    { key: "brick", label: "Pishiq g‘isht (dona)", unit: "dona", sample: "Pishiq g‘isht M150" },
    { key: "gazoblock", label: "Gazoblok / Penoblok (blok)", unit: "blok", sample: "Gazoblok 600×300×200" },
    { key: "monolith", label: "Monolit / Karkas blok (blok)", unit: "blok", sample: "Monolit karkas bloki" },
    { key: "cement", label: "Sement M400/M500 (50 kg qop)", unit: "qop", sample: "M400 Sement 50 kg" },
    { key: "concrete", label: "Tayyor beton M250/M300 (m³)", unit: "m³", sample: "Tayyor beton M300" },
    { key: "rebar", label: "Armatura A500C (tonna)", unit: "tonna", sample: "Armatura A500C 12mm" },
    { key: "sand", label: "Qurilish qumi (m³)", unit: "m³", sample: "Yuvilgan daryo qumi" },
    { key: "gravel", label: "Shag‘al / Sheben (m³)", unit: "m³", sample: "5-20 fraksiya shag‘al" },
    { key: "roof", label: "Tom qoplama (m²)", unit: "m²", sample: "Metallocherepitsa 0.45mm" },
    { key: "insulation", label: "Issiqlik / Gidroizolyatsiya (m²)", unit: "m²", sample: "Bazalt plita 50mm" },
    { key: "windows", label: "Deraza / Eshik (ta)", unit: "ta", sample: "PVC energotejamkor deraza" },
    { key: "engineering", label: "Elektr va santexnika to‘plami (m²)", unit: "m²", sample: "Elektr + santexnika komplekt" },
    { key: "finishing", label: "Ichki pardoz / Kafel (m²)", unit: "m²", sample: "Kafel va pardoz paketi" }
  ],
  equipment: [
    { key: "excavator", label: "Ekskavator (kun)", unit: "kun", sample: "Ekskavator ijarasi" },
    { key: "mixer", label: "Beton mikser (kun)", unit: "kun", sample: "Beton mikser 7 m³" },
    { key: "truck", label: "Yuk mashina / Samosval (kun)", unit: "kun", sample: "HOWO samosval" },
    { key: "crane", label: "Avtokran (kun)", unit: "kun", sample: "Avtokran 25t" },
    { key: "tools", label: "Qurilish asboblari (kun)", unit: "kun", sample: "Perforator va lazer nivelir" }
  ],
  service: [
    { key: "foundation", label: "Poydevorchi brigada (loyiha)", unit: "loyiha", sample: "Poydevor quyish brigadasi" },
    { key: "mason", label: "G‘isht teruvchi / banno (m²)", unit: "m²", sample: "G‘isht va gazoblok terish" },
    { key: "concrete_work", label: "Beton ustasi (loyiha)", unit: "loyiha", sample: "Monolit va kamar betonlash" },
    { key: "roofer", label: "Tom yopuvchi usta (m²)", unit: "m²", sample: "Tom yopish brigadasi" },
    { key: "electric", label: "Elektrik (m²)", unit: "m²", sample: "Ichki elektr montaji" },
    { key: "plumber", label: "Santexnik (m²)", unit: "m²", sample: "Santexnika va issiq pol" },
    { key: "plaster", label: "Suvoqchi / Pardozchi (m²)", unit: "m²", sample: "Suvoq va malyar ishlari" },
    { key: "tiler", label: "Kafel ustasi (m²)", unit: "m²", sample: "Kafel terish xizmati" }
  ]
};

function syncListingCatalogOptions(selectedKey = "") {
  const typeEl = byId("listingType");
  const catEl = byId("listingCatalogKey");
  if (!typeEl || !catEl) return;
  const list = MARKET_CATALOG_OPTIONS[typeEl.value] || MARKET_CATALOG_OPTIONS.material;
  catEl.innerHTML = `<option value="">Avtomatik aniqlash</option>` +
    list.map(opt => `<option value="${opt.key}">${escapeHtml(opt.label)}</option>`).join("");
  if (selectedKey && list.some(o => o.key === selectedKey)) {
    catEl.value = selectedKey;
  } else if (!selectedKey && list[0]) {
    catEl.value = list[0].key;
    onListingCatalogChange(list[0].key, true);
  }
}

function onListingCatalogChange(key, keepTitle = false) {
  const typeEl = byId("listingType");
  const list = MARKET_CATALOG_OPTIONS[typeEl?.value || "material"] || [];
  const item = list.find(o => o.key === key);
  if (!item) return;
  const unitEl = byId("listingUnit");
  if (unitEl) unitEl.value = item.unit;
  const titleEl = byId("listingTitle");
  if (titleEl && !keepTitle && !titleEl.value.trim()) {
    titleEl.placeholder = item.sample;
  }
}

function listingPayloadFromForm() {
  return {
    business: inputValue("listingBusiness").trim() || currentUser?.name,
    type: inputValue("listingType"),
    catalogKey: inputValue("listingCatalogKey"),
    title: inputValue("listingTitle").trim(),
    price: inputNumber("listingPrice"),
    unit: inputValue("listingUnit").trim(),
    stock: inputNumber("listingStock"),
    phone: inputValue("listingPhone").trim() || currentUser?.phone,
    city: inputValue("listingCity", currentUser?.city || "Toshkent"),
    note: inputValue("listingNote").trim(),
    owner: currentUser
  };
}

function fillListingForm(item) {
  byId("listingBusiness").value = item.business || "";
  byId("listingType").value = item.type || "material";
  syncListingCatalogOptions(item.catalogKey || "");
  if (byId("listingCity") && item.city) byId("listingCity").value = item.city;
  byId("listingTitle").value = item.title || "";
  byId("listingPrice").value = item.price || 0;
  byId("listingUnit").value = item.unit || "";
  byId("listingStock").value = item.stock || 0;
  byId("listingPhone").value = item.phone || currentUser?.phone || "";
  byId("listingNote").value = item.note || "";
}

function resetListingForm() {
  editingListingId = null;

  const submit = byId("listingSubmit");
  if (submit) submit.textContent = "E’lonni joylash";
  setText("listingFormHeading", "Yangi e’lon joylash");
  byId("listingCancelEdit")?.classList.add("hidden");

  ["listingTitle", "listingNote"].forEach(id => {
    const input = byId(id);
    if (input) input.value = "";
  });
  prefillProviderFormDefaults();
}

function editListing(id) {
  const item = currentListings.find(listing => listing.id === id);
  if (!item) return;

  editingListingId = id;
  fillListingForm(item);
  openProviderTab("listings");

  const submit = byId("listingSubmit");
  if (submit) submit.textContent = "E’lonni saqlash";
  setText("listingFormHeading", `Tahrirlash: ${item.title}`);
  byId("listingCancelEdit")?.classList.remove("hidden");

  setText("listingStatus", "E’lon tahrirlash rejimida.");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function createListing() {
  const url = editingListingId ? `/api/listings/${editingListingId}` : "/api/listings";
  const method = editingListingId ? "PUT" : "POST";

  setText("listingStatus", editingListingId ? "E’lon saqlanmoqda..." : "E’lon yuborilmoqda...");

  const response = await fetch(url, {
    method,
    headers: authHeaders({ "Content-Type": "application/json" }),
    credentials: "same-origin",
    body: JSON.stringify(listingPayloadFromForm())
  });
  const data = await response.json();

  if (data.error) {
    setText("listingStatus", data.error);
    return;
  }

  setText("listingStatus", editingListingId ? "E’lon yangilandi." : "E’lon qabul qilindi.");
  resetListingForm();
  await loadListings();
}

async function deleteListing(id) {
  const item = currentListings.find(listing => listing.id === id);
  if (!item) return;
  if (!confirm(`${item.title} e’lonini o‘chirasizmi?`)) return;

  const data = await requestJson(`/api/listings/${id}?phone=${encodeURIComponent(currentUser?.phone || "")}`, {
    method: "DELETE",
    body: JSON.stringify({ owner: currentUser })
  });

  if (data.error) {
    setText("listingStatus", data.error);
    return;
  }

  showToast("E’lon o‘chirildi.");
  await loadListings();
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
    const [ov, lst, usr, ord, pr] = await Promise.all([
      requestJson("/api/admin/overview"),
      requestJson("/api/admin/listings"),
      requestJson("/api/admin/users"),
      requestJson("/api/admin/orders"),
      requestJson("/api/admin/prices")
    ]);

    if (ov.stats) {
      setText("admStatUsers", `${ov.stats.usersTotal} (${ov.stats.providersCount} ta usta/sotuvchi)`);
      setText("admStatListings", `${ov.stats.listingsTotal} (${ov.stats.listingsModeration} / ${ov.stats.listingsPublished})`);
      setText("admStatOrders", `${ov.stats.ordersTotal} / ${ov.stats.bookingsTotal}`);
      setText("admStatProjects", `${ov.stats.projectsTotal}`);
    }
    adminState.listings = lst.listings || [];
    adminState.users = usr.users || [];
    adminState.orders = ord.orders || [];
    adminState.bookings = ord.bookings || [];
    adminState.prices = pr.prices || {};

    renderAdminListings();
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
    const hay = `${item.title} ${item.business} ${item.city} ${item.phone}`.toLowerCase();
    return (!q || hay.includes(q)) && (st === "all" || item.status === st);
  });

  if (!items.length) {
    box.innerHTML = "<p>Mos e’lonlar topilmadi.</p>";
    return;
  }

  box.innerHTML = items.map(item => {
    const badgeClass = item.status === "Published" ? "ok" : (item.status === "Rejected" ? "bad" : "warn");
    return `
      <div class="itemCard">
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
        <p><b>Tur:</b> ${escapeHtml(item.typeLabel)} · <b>Narx:</b> ${money(item.price)} / ${escapeHtml(item.unit)}</p>
        <p><b>Ombor:</b> ${item.stock} · <b>Tel:</b> ${escapeHtml(item.phone)}</p>
        <span class="status ${badgeClass}">${escapeHtml(item.status)}</span>
        <div class="adminActionRow">
          ${item.status !== "Published" ? `<button class="ord" onclick="setAdminListingStatus('${escapeHtml(item.id)}','Published')">✅ Tasdiqlash</button>` : ""}
          ${item.status !== "Rejected" ? `<button class="ord danger" onclick="setAdminListingStatus('${escapeHtml(item.id)}','Rejected')">⛔ Rad etish</button>` : ""}
          <button class="ord danger" onclick="deleteAdminListing('${escapeHtml(item.id)}')">🗑 O‘chirish</button>
        </div>
      </div>
    `;
  }).join("");
}

async function setAdminListingStatus(id, status) {
  const data = await requestJson(`/api/admin/listings/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast(`E’lon holati "${status}" ga o‘zgardi.`);
  await loadAdminAll();
  loadListings();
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
  tbody.innerHTML = adminState.users.map(u => `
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
        <button class="ord ${u.isBlocked ? "" : "danger"}" onclick="updateAdminUser(${u.id}, { isBlocked: ${!u.isBlocked} })">
          ${u.isBlocked ? "Faollashtirish" : "Bloklash"}
        </button>
      </td>
    </tr>
  `).join("");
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
let tendersState = { myTenders: [], openTenders: [], myBuilderStatus: "none" };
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
  if (!requireRegisteredUser("Brigadalardan narx taklifi (Tender) olish uchun ro‘yxatdan o‘ting.", "tenders")) return;
  if (currentPlan?.project) {
    const p = currentPlan.project;
    const totalArea = Math.round(Number(p.area || 150) * Number(p.floors || 1));
    if (byId("tenderTitleInput")) {
      byId("tenderTitleInput").value = `${totalArea} m² ${p.floors || 1} qavatli ${p.style || "Modern"} uy`;
    }
    if (byId("tenderCityInput")) byId("tenderCityInput").value = p.city || currentUser?.city || "Toshkent";
    if (byId("tenderAreaInput")) byId("tenderAreaInput").value = String(totalArea);
    if (byId("tenderFloorsInput")) byId("tenderFloorsInput").value = String(p.floors || 2);
    if (byId("tenderBudgetInput")) byId("tenderBudgetInput").value = String(Math.round(currentPlan.costs?.totalCost || 400000000));
  }
  openPage("tenders");
}

async function submitTenderFromForm() {
  if (!requireRegisteredUser("Zakaz joylash uchun ro‘yxatdan o‘ting.", "tenders")) return;
  const title = inputValue("tenderTitleInput").trim();
  const scope = inputValue("tenderScopeInput", "karobka");
  const city = inputValue("tenderCityInput", currentUser?.city || "Toshkent");
  const area = inputNumber("tenderAreaInput", 150);
  const floors = inputNumber("tenderFloorsInput", 2);
  const budgetEst = inputNumber("tenderBudgetInput", 0);

  if (!title) {
    showToast("Zakaz nomini kiriting.", false);
    return;
  }

  const btn = setButtonBusy("createTenderBtn", "Yuborilmoqda...");
  try {
    const data = await postJson("/api/tenders", {
      title,
      scope,
      city,
      area,
      floors,
      wallType: currentPlan?.project?.wallType || "brick",
      budgetEst,
      planSummary: currentPlan ? {
        style: currentPlan.project?.style,
        wallType: currentPlan.project?.wallType,
        totalCost: currentPlan.costs?.totalCost
      } : {}
    });
    if (data.error) {
      showToast(data.error, false);
      return;
    }
    showToast(data.message || "Zakaz e’lon qilindi!");
    await loadTendersData();
  } catch (_e) {
    showToast("Zakaz yuborishda xatolik.", false);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "👷 Zakazni e’lon qilish (Brigadalarga yuborish)";
    }
  }
}

async function loadTendersData() {
  const myBox = byId("myTendersList");
  const builderBox = byId("openTendersForBuilder");
  if (!currentUser) {
    if (myBox) myBox.innerHTML = "<p>Zakaz yaratish va kelgan takliflarni ko‘rish uchun ro‘yxatdan o‘ting.</p>";
    return;
  }
  try {
    const data = await requestJson("/api/tenders");
    if (data.error) return;
    tendersState = data;
    renderMyTenders();
    renderOpenTendersForBuilder();
    updateProviderKpis();
  } catch (_e) {}
}

function renderMyTenders() {
  const box = byId("myTendersList");
  if (!box) return;
  const list = tendersState.myTenders || [];
  if (!list.length) {
    box.innerHTML = "<p>Hali uy qurish zakazi bermagansiz. Chapdagi forma orqali yoki AI Smeta natijasidan zakaz yarating.</p>";
    return;
  }

  box.innerHTML = list.map(t => {
    const bids = t.bids || [];
    const statusLabel = t.status === "open" ? "Ochiq (Taklif yig‘ilmoqda)" : (t.status === "in_progress" ? "Brigada tanlangan ✓" : "Bekor qilingan");
    const statusCls = t.status === "in_progress" ? "ok" : (t.status === "open" ? "warn" : "bad");
    return `
      <div class="itemCard">
        <span class="status ${statusCls}">${statusLabel} · ${bids.length}/${t.maxBids} taklif</span>
        <h3>${escapeHtml(t.title)}</h3>
        <p><b>Yo‘nalish:</b> ${escapeHtml(t.scopeLabel)} · <b>Shahar:</b> ${escapeHtml(t.city)}</p>
        <p><b>Hajm:</b> ${t.area} m² (${t.floors} qavat) · <b>Smeta:</b> ${money(t.budgetEst)}</p>
        ${t.status === "open" ? `<button type="button" class="ord danger" onclick="cancelTender('${escapeHtml(t.id)}')">Zakazni bekor qilish</button>` : ""}
        <div class="tenderBidList">
          ${bids.length ? bids.map(b => {
            const br = b.builder || {};
            const isAccepted = b.status === "accepted";
            return `
              <div class="tenderBidCard ${isAccepted ? "accepted" : ""}">
                <b>${escapeHtml(br.companyName || "Brigada")}</b> · ${escapeHtml(br.city || t.city)} (${br.experienceYears || 1} yil, ${br.teamSize || 4} kishi)
                <p><b>Taklif:</b> ${money(b.price)} · <b>Muddat:</b> ${b.durationDays} kun</p>
                ${b.note ? `<p>${escapeHtml(b.note)}</p>` : ""}
                ${renderThumbStrip(br.portfolioPhotos)}
                ${isAccepted
                  ? `<p><b>✅ Tanlangan! Telefon:</b> ${escapeHtml(br.phone || "-")}</p>`
                  : (t.status === "open" ? `<button type="button" class="btn small" onclick="selectTenderBid('${escapeHtml(t.id)}','${escapeHtml(b.id)}')">✅ Shu brigadani tanlash</button>` : "")
                }
              </div>
            `;
          }).join("") : "<small>Hali brigadalardan taklif kelmagan. Tasdiqlangan brigadalarga xabar yuborilgan.</small>"}
        </div>
      </div>
    `;
  }).join("");
}

function renderOpenTendersForBuilder() {
  const box = byId("openTendersForBuilder");
  if (!box) return;
  const list = tendersState.openTenders || [];
  const isVerified = tendersState.myBuilderStatus === "verified" || currentUser?.isAdmin;

  if (!list.length) {
    box.innerHTML = "<p>Hozircha ochiq uy qurish zakazlari yo‘q.</p>";
    return;
  }

  box.innerHTML = list.map(t => {
    const myBid = t.myBid;
    const isAccepted = myBid?.status === "accepted";
    return `
      <div class="itemCard">
        <span class="status ${isAccepted ? "ok" : "warn"}">${escapeHtml(t.scopeLabel)} · ${t.bidsCount}/${t.maxBids} taklif</span>
        <h3>${escapeHtml(t.title)}</h3>
        <p><b>Shahar:</b> ${escapeHtml(t.city)} · <b>Maydon:</b> ${t.area} m² (${t.floors} qavat)</p>
        <p><b>Mijoz taxminiy byudjeti:</b> ${money(t.budgetEst)}</p>
        <p><b>Mijoz telefoni:</b> ${isAccepted ? escapeHtml(t.contactPhone) : "+998 •• ••• •• •• (Mijoz sizni tanlagach ochiladi)"}</p>
        ${myBid ? `
          <div class="tenderBidCard ${isAccepted ? "accepted" : ""}">
            <b>Sizning taklifingiz:</b> ${money(myBid.price)} · ${myBid.durationDays} kun (${escapeHtml(myBid.status)})
          </div>
        ` : (isVerified ? `
          <div class="bidFormGrid">
            <input id="bidPrice_${escapeHtml(t.id)}" type="number" min="100000" placeholder="Taklif narxi (so‘m)">
            <input id="bidDays_${escapeHtml(t.id)}" type="number" min="1" max="730" placeholder="Muddat (kun)" value="60">
          </div>
          <input id="bidNote_${escapeHtml(t.id)}" placeholder="Tajriba, kafolat yoki izohingiz">
          <button type="button" class="btn small mt" onclick="submitTenderBid('${escapeHtml(t.id)}')">📩 Taklif yuborish</button>
        ` : `<p style="color:var(--orange);font-weight:700">⚠ Taklif yuborish uchun yuqoridagi Quruvchi profilingizni yuboring va operator tasdiqlashini kuting.</p>`)}
      </div>
    `;
  }).join("");
}

async function submitTenderBid(tenderId) {
  const price = Number(byId(`bidPrice_${tenderId}`)?.value || 0);
  const durationDays = Number(byId(`bidDays_${tenderId}`)?.value || 45);
  const note = String(byId(`bidNote_${tenderId}`)?.value || "").trim();
  if (!price || price < 100000) {
    showToast("To‘g‘ri taklif narxini kiriting.", false);
    return;
  }
  const data = await postJson(`/api/tenders/${tenderId}/bids`, { price, durationDays, note });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast(data.message || "Taklifingiz yuborildi!");
  await loadTendersData();
}

async function selectTenderBid(tenderId, bidId) {
  if (!confirm("Ushbu brigadani tanlaysizmi? Tanlangach telefon raqamlaringiz ochiladi.")) return;
  const data = await postJson(`/api/tenders/${tenderId}/bids/${bidId}/select`, {});
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast(data.message || "Brigada tanlandi!");
  await loadTendersData();
}

async function cancelTender(tenderId) {
  if (!confirm("Zakazni bekor qilasizmi?")) return;
  const data = await requestJson(`/api/tenders/${tenderId}/cancel`, { method: "PATCH" });
  if (data.error) {
    showToast(data.error, false);
    return;
  }
  showToast("Zakaz bekor qilindi.");
  await loadTendersData();
}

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
