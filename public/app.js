const STORAGE_USER_KEY = "imora_user";
const STORAGE_TOKEN_KEY = "imora_token";
const STORAGE_PROJECTS_KEY = "imora_projects";
const STORAGE_FAVORITES_KEY = "imora_favorites";

let currentUser = JSON.parse(localStorage.getItem(STORAGE_USER_KEY) || "null");
let authToken = localStorage.getItem(STORAGE_TOKEN_KEY) || "";
let currentPlan = null;
let roleMode = currentUser?.role || "customer";
let currentListings = [];
let currentOrders = [];
let editingListingId = null;
let savedProjects = JSON.parse(localStorage.getItem(STORAGE_PROJECTS_KEY) || "[]");
let favoriteListingIds = JSON.parse(localStorage.getItem(STORAGE_FAVORITES_KEY) || "[]");
let telegramPollTimer = null;
let phoneOtpState = { phone: "", requestId: "" };

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  return headers;
}

const ROLE_HOME = {
  customer: "customer-home",
  provider: "provider-home",
  admin: "admin"
};

const ROLE_PAGES = {
  customer: new Set([
    "customer-home",
    "projects",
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
  provider: new Set(["provider-home", "provider", "market"]),
  admin: new Set([
    "admin",
    "customer-home",
    "projects",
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

function showLogin(event) {
  if (event) event.preventDefault();
  cancelTelegramAuth();
  byId("landingPage")?.classList.add("hidden");
  const registerPage = byId("registerPage");
  registerPage?.classList.remove("hidden");
  registerPage?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function backToLanding() {
  cancelTelegramAuth();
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
  byId("tgStepForm")?.classList.remove("hidden");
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
    byId("registerPage")?.classList.remove("hidden");
    byId("tgStepForm")?.classList.add("hidden");
    byId("tgStepWait")?.classList.add("hidden");
    byId("tgStepOnboarding")?.classList.remove("hidden");
    if (byId("onboardName")) byId("onboardName").value = currentUser.name || "";
    if (byId("onboardPhone")) byId("onboardPhone").value = currentUser.phone || "";
    if (byId("onboardCity")) byId("onboardCity").value = currentUser.city || "Toshkent";
    if (byId("onboardRole")) byId("onboardRole").value = currentUser.role === "provider" ? "provider" : "customer";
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

async function enterApp() {
  if (!currentUser) return;

  byId("landingPage")?.classList.add("hidden");
  byId("registerPage")?.classList.add("hidden");
  byId("app")?.classList.remove("hidden");
  setText("userMini", currentUserLabel());
  byId("adminNavBtn")?.classList.toggle("hidden", !currentUser.isAdmin);
  byId("adminSideBtn")?.classList.toggle("hidden", !currentUser.isAdmin);

  const isProviderOnly = currentUser.role === "provider" && !currentUser.isAdmin;
  byId("customerSidebar")?.classList.toggle("hidden", isProviderOnly);
  document.querySelector(".appLayout")?.classList.toggle("providerMode", isProviderOnly);
  fillSettingsForm();

  setRoleMode(currentUser.role || "customer");
  await loadUserWorkspaceData();
  openHome();
  loadListings();
  loadOrders();
}

async function init() {
  const wantsLogova = window.location.pathname === "/logova";
  if (!authToken && !currentUser) {
    if (wantsLogova) showLogin();
    return;
  }

  try {
    const response = await fetch("/api/auth/me", {
      headers: authHeaders(),
      credentials: "same-origin"
    });
    if (response.ok) {
      const data = await response.json();
      if (data.user) {
        await handleAuthenticatedUser(data.user, "");
        if (wantsLogova && data.user.isAdmin) openAdminPanel();
        return;
      }
    }
  } catch (_e) {}

  currentUser = null;
  authToken = "";
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  if (wantsLogova) showLogin();
}

async function logout() {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: authHeaders(),
      credentials: "same-origin"
    });
  } catch (_e) {}
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  location.reload();
}

function openPage(name) {
  if (!canOpenPage(name)) {
    openHome();
    showToast("Bu bo‘lim sizning rolingiz uchun yopiq.", false);
    return;
  }

  document.querySelectorAll(".page").forEach(page => page.classList.remove("active"));
  byId(`page-${name}`)?.classList.add("active");
  updateSidebarActive(name);
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (name === "customer-home") renderHomeProjects();
  if (name === "projects") renderSavedProjects();
  if (name === "marketplace-all") renderListings();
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
  if (!currentUser) return name === "customer-home";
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
    link.classList.toggle("active", link.dataset.page === activePage);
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
    city: currentUser?.city || "Toshkent",
    style: inputValue("style", "Modern"),
    wallType: inputValue("wallType", "brick"),
    foundationType: inputValue("foundationType", "strip"),
    roofType: inputValue("roofType", "metal"),
    seismicZone: inputNumber("seismicZone", 8)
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
  setText("aiText", "AI hisob-kitob tayyorlayapti...");
  openPage("result");

  let data;
  try {
    data = await fetchPlan();
  } catch (error) {
    setText("aiText", "Serverga ulanishda xatolik. `npm run dev` ishlayotganini tekshiring.");
    return null;
  }

  if (data.error) {
    setText("aiText", data.error);
    return null;
  }

  currentPlan = data;
  renderResult(data);
  await saveProjectSnapshot(data);
  return data;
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

function renderHomeProjects() {
  const box = byId("homeProjects");
  if (!box) return;
  const cards = savedProjects.slice(0, 3).map((project, index) => projectCard(project, index, true));
  box.innerHTML = cards.join("") + newProjectCard();
}

function renderSavedProjects() {
  const box = byId("savedProjects");
  if (!box) return;
  box.innerHTML = savedProjects.length
    ? savedProjects.map((project, index) => projectCard(project, index)).join("") + newProjectCard()
    : `<div class="emptyState"><h3>Hali saqlangan prayekt yo‘q.</h3><p>Planner orqali AI hisob-kitob qilsangiz, natija avtomatik shu yerga tushadi.</p></div>${newProjectCard()}`;
}

function restoreProject(index, target = "result") {
  const item = savedProjects[index];
  if (!item?.plan) return;
  currentPlan = item.plan;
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
    ansBox.textContent = "IMORA AI loyihangizni tahlil qilmoqda...";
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

function renderAiInsight(text) {
  const box = byId("aiText");
  if (!box) return;

  const raw = String(text || "").trim();
  if (!raw) {
    box.textContent = "AI xulosa hali tayyor emas.";
    return;
  }

  const sections = [
    { key: "summary", title: "Asosiy xulosa", tone: "orange", match: ["AI xulosa", "Loyiha:", "Tanlangan konstruktiv"] },
    { key: "cost", title: "Smeta signallari", tone: "violet", match: ["Materiallar", "Budjet", "1 m²", "Eng mos"] },
    { key: "risk", title: "Risk va tekshiruvlar", tone: "red", match: ["Risk", "Muhim ogohlantirish", "Knowledge base", "Standart"] },
    { key: "next", title: "Keyingi qadamlar", tone: "green", match: ["Keyingi", "Boshlashdan oldin", "hujjat"] }
  ];
  const paragraphs = raw.split(/\n{2,}/).map(item => item.trim()).filter(Boolean);
  const grouped = sections.map(section => ({ ...section, items: [] }));
  const fallback = [];

  paragraphs.forEach(paragraph => {
    const target = grouped.find(section =>
      section.match.some(word => paragraph.toLowerCase().includes(word.toLowerCase()))
    );
    if (target) target.items.push(paragraph);
    else fallback.push(paragraph);
  });

  if (fallback.length) grouped[0].items.push(...fallback);

  box.innerHTML = grouped
    .filter(section => section.items.length)
    .map(section => `
      <article class="aiInsightCard ${section.tone}">
        <h3>${section.title}</h3>
        ${section.items.map(item => `<p>${formatAiParagraph(item)}</p>`).join("")}
      </article>
    `).join("");
}

function formatAiParagraph(value) {
  return escapeHtml(value)
    .replace(/\n- /g, "<br><span>• </span>")
    .replace(/\n/g, "<br>");
}

function renderProjectOutput(data) {
  const box = byId("projectOutput");
  if (!box) return;

  const { project, materials, costs, prediction, stageCosts = [], tiers = [], promptAnalysis } = data;
  const totalArea = Math.round(Number(project.area) * Number(project.floors));
  const budget = Number(project.budget || 0);
  const materialRows = materials.slice(0, 5);
  const maxTotal = Math.max(...materialRows.map(item => item.total || 0), 1);
  const steps = (prediction.stages || []).slice(0, 4);
  const activeTierKey = promptAnalysis?.recommendedTier || "standart";

  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="project-header">
      <button class="projectBack" onclick="openPage('planner')">←</button>
      <h2>Proyekt va rejalashtirish</h2>
    </div>

    ${tiers.length ? `
      <div class="tierGrid">
        ${tiers.map(tier => `
          <div class="tierCard ${tier.key === activeTierKey ? "recommended" : ""}">
            <div class="tierTop">
              <b>${escapeHtml(tier.title)}</b>
              ${tier.key === activeTierKey ? `<span class="badge">AI Tavsiya</span>` : ""}
            </div>
            <div class="tierCost">${compactMillion(tier.cost)} so‘m</div>
            <small>${tier.perSqm.toLocaleString("uz-UZ")} so‘m / m²</small>
            <p>${escapeHtml(tier.desc)}</p>
          </div>
        `).join("")}
      </div>
    ` : ""}

    <div class="project-grid">
      <div class="info-card">
        <h3>Proyekt parametrlari</h3>
        <p><b>Obyekt turi</b><br>Shaxsiy uy</p>
        <p><b>Maydon</b><br>${totalArea} m² (${escapeHtml(project.city)})</p>
        <p><b>Qavat</b><br>${escapeHtml(project.floors)} qavat</p>
        <p><b>Uslub</b><br>${escapeHtml(project.style || "Modern")}</p>
        <p><b>Jami smeta</b><br>${money(costs.totalCost)}</p>
        <p><b>Kiritilgan budjet</b><br>${budget ? `${budget.toLocaleString("uz-UZ")} mln so‘m` : "Kiritilmagan"}</p>
        <button onclick="openPage('planner')">Tahrirlash</button>
      </div>

      <div class="info-card">
        <h3>AI material hisob-kitobi</h3>
        ${materialRows.map(material => `
          <div class="material">
            <span>${escapeHtml(material.name)} — <b>${Number(material.qty).toLocaleString("uz-UZ")} ${escapeHtml(material.unit)}</b> (${compactMillion(material.total)})</span>
            <div class="bar"><div style="width:${Math.max(12, Math.round((material.total || 0) / maxTotal * 100))}%"></div></div>
          </div>
        `).join("")}
        <button class="link-btn" onclick="openPage('market')">To‘liq smeta va materiallar (${materials.length} ta)</button>
      </div>

      <div class="info-card">
        <h3>3D model</h3>
        <div class="modelPreview">
          <div class="miniHouse">
            <span class="miniRoof"></span>
            <span class="miniBody"></span>
          </div>
        </div>
        <button class="purple-btn" onclick="openPage('ai3d')">3D/AR ochish</button>
      </div>
    </div>

    ${stageCosts.length ? `
      <div class="steps">
        <h3>Bosqichma-bosqich xarajat taqsimoti</h3>
        <div class="stageCostGrid">
          ${stageCosts.map(st => `
            <div class="stageCostCard">
              <span>${escapeHtml(st.name)}</span>
              <b>${compactMillion(st.cost)} so‘m</b>
            </div>
          `).join("")}
        </div>
      </div>
    ` : ""}

    <div class="steps" id="projectSteps">
      <h3>Qurilish yo‘riqnomasi</h3>
      <div class="step-list">
        ${steps.map((step, index) => `<span>${index + 1}. ${escapeHtml(step)}</span>`).join("")}
      </div>
    </div>
  `;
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
    const stock = supplier?.stock?.[material.key] || 0;
    const hasEnoughStock = stock >= material.qty;

    return `
      <tr>
        <td><b>${escapeHtml(material.name)}</b></td>
        <td>${escapeHtml(material.type)}<br><small>${escapeHtml(material.basis || "")}</small></td>
        <td>${material.qty.toLocaleString("uz-UZ")} ${escapeHtml(material.unit)}</td>
        <td><b>${money(material.total)}</b></td>
        <td>${escapeHtml(supplier?.name || "-")}<br><small>Ombor: ${stock.toLocaleString("uz-UZ")}</small></td>
        <td><span class="status ${hasEnoughStock ? "ok" : "bad"}">${hasEnoughStock ? "Bor" : "Yetmaydi"}</span></td>
        <td><button class="ord" id="ord${index}" onclick="orderMaterial(${index})">Buyurtma</button></td>
      </tr>
    `;
  }).join("");
}

function renderSuppliers(suppliers) {
  const box = byId("supplierCards");
  if (!box) return;

  box.innerHTML = suppliers.slice(0, 3).map((supplier, index) => `
    <div class="itemCard">
      <h3>${escapeHtml(supplier.name)}</h3>
      <p>${escapeHtml(supplier.city)} · ${supplier.rating} reyting · ${escapeHtml(supplier.delivery)}</p>
      <p><b>Status:</b> ${escapeHtml(supplier.status)}</p>
      <p><b>Ombor mosligi:</b> ${supplier.inventoryFit}%</p>
      <span class="status ${statusClass(supplier.score)}">${statusText(supplier.score)} · ${supplier.score}%</span>
      <p>${escapeHtml(supplier.phone)}</p>
      <button class="ord wide" id="sup${index}" onclick="orderSupplier(${index})">Shu sotuvchidan buyurtma</button>
    </div>
  `).join("");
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

  box.innerHTML = masters.map((master, index) => `
    <div class="itemCard">
      <h3>${escapeHtml(master.role)}</h3>
      <p>${escapeHtml(master.city)} · ${master.rating} reyting</p>
      <p><b>Hajm:</b> ${escapeHtml(master.basis)}</p>
      <p><b>Narx:</b> ${money(master.rate)} / ${escapeHtml(master.unit)}</p>
      <p class="big">Jami: <b>${money(master.total)}</b></p>
      <span class="status ${master.available ? "ok" : "warn"}">${master.available ? "Band qilish mumkin" : "Hozir band"}</span>
      <p>${escapeHtml(master.phone)}</p>
      <button class="ord wide" id="ms${index}" ${master.available ? "" : "disabled"} onclick="bookMaster(${index})">
        ${master.available ? "Ustani band qilish" : "Navbatga yozilish"}
      </button>
    </div>
  `).join("");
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
  if (!currentUser) return true;
  if (item.userId && currentUser.id) return item.userId === currentUser.id;
  return Boolean(currentUser.phone) && (item.ownerPhone === currentUser.phone || item.phone === currentUser.phone);
}

function isFavoriteListing(id) {
  return favoriteListingIds.includes(String(id));
}

async function toggleFavoriteListing(id) {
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
  return `
    <div class="itemCard">
      ${canOrder ? `<button class="favBtn ${liked ? "active" : ""}" onclick="toggleFavoriteListing('${safeId}')" title="Yoqtirganlarga saqlash">☆</button>` : ""}
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.business)} · ${escapeHtml(item.city)}</p>
      <p><b>Tur:</b> ${escapeHtml(item.typeLabel)}</p>
      <p><b>Narx:</b> ${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${escapeHtml(item.unit)}</p>
      <p><b>Ombor:</b> ${Number(item.stock).toLocaleString("uz-UZ")}</p>
      <p><b>Telefon:</b> ${escapeHtml(item.phone)}</p>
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

function renderListings() {
  const ownListings = currentListings.filter(isOwnListing);
  const materialListings = currentListings.filter(item => item.type === "material");
  const equipmentListings = currentListings.filter(item => item.type === "equipment" || item.type === "service");
  const search = inputValue("listingSearch").trim().toLowerCase();
  const typeFilter = inputValue("listingTypeFilter", "all");
  const cityFilter = inputValue("listingCityFilter", "all");
  const filteredListings = currentListings.filter(item => {
    const text = `${item.title} ${item.business} ${item.typeLabel} ${item.city} ${item.note}`.toLowerCase();
    return (!search || text.includes(search)) &&
      (typeFilter === "all" || item.type === typeFilter) &&
      (cityFilter === "all" || item.city === cityFilter);
  });

  const providerBox = byId("listingCards");
  if (providerBox) {
    providerBox.innerHTML = ownListings.length
      ? ownListings.map(item => listingCard(item, true)).join("")
      : "<p>Sizda hali e’lon yo‘q.</p>";
  }

  const marketBox = byId("marketListings");
  if (marketBox) {
    marketBox.innerHTML = materialListings.length
      ? materialListings.map(item => listingCard(item)).join("")
      : "<p>Hali material e’loni yo‘q.</p>";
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
      : "<p>Filter bo‘yicha e’lon topilmadi.</p>";
  }

  setText(
    "listingStatus",
    ownListings.length
      ? "E’lonlaringiz yuklandi. Tahrirlash uchun karta ichidagi tugmani bosing."
      : "Hali e’lon qo‘shilmagan."
  );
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
    const response = await fetch("/api/listings");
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

function listingPayloadFromForm() {
  return {
    business: inputValue("listingBusiness").trim() || currentUser?.name,
    type: inputValue("listingType"),
    title: inputValue("listingTitle").trim(),
    price: inputNumber("listingPrice"),
    unit: inputValue("listingUnit").trim(),
    stock: inputNumber("listingStock"),
    phone: inputValue("listingPhone").trim() || currentUser?.phone,
    city: currentUser?.city || "Toshkent",
    note: inputValue("listingNote").trim(),
    owner: currentUser
  };
}

function fillListingForm(item) {
  byId("listingBusiness").value = item.business || "";
  byId("listingType").value = item.type || "material";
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

  ["listingTitle", "listingNote"].forEach(id => {
    const input = byId(id);
    if (input) input.value = "";
  });
}

function editListing(id) {
  const item = currentListings.find(listing => listing.id === id);
  if (!item) return;

  editingListingId = id;
  fillListingForm(item);

  const submit = byId("listingSubmit");
  if (submit) submit.textContent = "E’lonni saqlash";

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
