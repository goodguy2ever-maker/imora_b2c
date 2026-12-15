/* ============================================================
   IMORA — Interaktiv 2D Planner + Arxitektura 3D Model (Three.js)
   ============================================================ */

const ACCENT = "#D48024";
const NAVY = "#11182B";
const GRID_M = 0.25;
const WORLD_PAD = 2;

let planner = loadPlanner();

function rid() {
  return "r" + Math.random().toString(36).slice(2, 8);
}

function defaultPlanner() {
  return {
    floors: 2,
    floorHeight: 3,
    wallThickness: 0.25,
    style: "Modern",
    wallType: "brick",
    roofType: "metal",
    rooms: [
      { id: rid(), name: "Mehmonxona", x: 0, y: 0, w: 5.5, l: 4.5 },
      { id: rid(), name: "Oshxona", x: 5.5, y: 0, w: 4, l: 4.5 },
      { id: rid(), name: "Yotoqxona", x: 0, y: 4.5, w: 4.5, l: 4 },
      { id: rid(), name: "Hammom", x: 4.5, y: 4.5, w: 2.25, l: 4 },
      { id: rid(), name: "Koridor", x: 6.75, y: 4.5, w: 2.75, l: 4 }
    ]
  };
}

function loadPlanner() {
  try {
    const s = JSON.parse(localStorage.getItem("imora_plan") || "null");
    if (s && Array.isArray(s.rooms) && s.rooms.length) return s;
  } catch (_e) {}
  return defaultPlanner();
}

function savePlanner() {
  localStorage.setItem("imora_plan", JSON.stringify(planner));
  syncFormFromPlanner();
}

function footprintArea() {
  return planner.rooms.reduce((sum, r) => sum + r.w * r.l, 0);
}

function totalArea() {
  return footprintArea() * planner.floors;
}

function syncFormFromPlanner() {
  const floorArea = footprintArea();
  const area = totalArea();
  const rooms = planner.rooms.length;
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  set("area", +floorArea.toFixed(1));
  set("pTotalArea", +area.toFixed(1));
  set("rooms", rooms);
  set("floors", planner.floors);
  set("style", planner.style);
  set("wallType", planner.wallType);
  set("roofType", planner.roofType);

  const badge = document.getElementById("plannerLiveSummary");
  if (badge) {
    badge.textContent = `${Math.round(area)} m² · ${planner.floors} qavat · ${rooms} xona`;
  }
}

/* ============================================================
   2D PLANNER — IMORA Blueprint Canvas
   ============================================================ */
let selectedId = null;
let pcv, pctx, view = { scale: 30, ox: 20, oy: 20 };

function bounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  planner.rooms.forEach(r => {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.l);
  });
  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  return { minX, minY, maxX, maxY };
}

function fitView() {
  if (!pcv) return;
  const b = bounds();
  const wW = (b.maxX - b.minX) + WORLD_PAD * 2;
  const wH = (b.maxY - b.minY) + WORLD_PAD * 2;
  const sx = pcv.width / wW, sy = pcv.height / wH;
  view.scale = Math.min(sx, sy);
  const drawW = (b.maxX - b.minX) * view.scale;
  const drawH = (b.maxY - b.minY) * view.scale;
  view.ox = (pcv.width - drawW) / 2 - b.minX * view.scale;
  view.oy = (pcv.height - drawH) / 2 - b.minY * view.scale;
}

const w2s = (mx, my) => ({ x: view.ox + mx * view.scale, y: view.oy + my * view.scale });
const s2w = (px, py) => ({ x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale });
const snap = v => Math.round(v / GRID_M) * GRID_M;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawPlanner() {
  if (!pctx) return;
  if (!drag) fitView();
  const W = pcv.width, H = pcv.height;
  pctx.clearRect(0, 0, W, H);
  pctx.fillStyle = "#F8FBFF";
  pctx.fillRect(0, 0, W, H);

  pctx.strokeStyle = "rgba(17, 24, 43, 0.08)";
  pctx.lineWidth = 1;
  const b = bounds();
  for (let m = Math.floor(b.minX - WORLD_PAD); m <= Math.ceil(b.maxX + WORLD_PAD); m++) {
    const p = w2s(m, 0);
    pctx.beginPath();
    pctx.moveTo(p.x, 0);
    pctx.lineTo(p.x, H);
    pctx.stroke();
  }
  for (let m = Math.floor(b.minY - WORLD_PAD); m <= Math.ceil(b.maxY + WORLD_PAD); m++) {
    const p = w2s(0, m);
    pctx.beginPath();
    pctx.moveTo(0, p.y);
    pctx.lineTo(W, p.y);
    pctx.stroke();
  }

  planner.rooms.forEach(r => {
    const p = w2s(r.x, r.y);
    const w = r.w * view.scale, h = r.l * view.scale;
    const sel = r.id === selectedId;
    pctx.fillStyle = sel ? "rgba(212, 128, 36, 0.16)" : "rgba(17, 24, 43, 0.04)";
    pctx.strokeStyle = sel ? ACCENT : NAVY;
    pctx.lineWidth = sel ? 2.5 : 1.5;
    roundRect(pctx, p.x, p.y, w, h, 5);
    pctx.fill();
    pctx.stroke();

    pctx.fillStyle = NAVY;
    pctx.font = "700 13px 'Plus Jakarta Sans', Inter, Arial";
    pctx.textAlign = "center";
    pctx.fillText(r.name, p.x + w / 2, p.y + h / 2 - 7);
    pctx.fillStyle = ACCENT;
    pctx.font = "600 11px 'Plus Jakarta Sans', Inter, Arial";
    pctx.fillText(`${r.w}×${r.l} m (${(r.w * r.l).toFixed(1)} m²)`, p.x + w / 2, p.y + h / 2 + 11);

    if (sel) {
      pctx.fillStyle = ACCENT;
      pctx.fillRect(p.x + w - 10, p.y + h - 10, 10, 10);
    }
  });

  pctx.fillStyle = "#526079";
  pctx.font = "600 11.5px 'Plus Jakarta Sans', Inter, Arial";
  pctx.textAlign = "left";
  pctx.fillText(
    `Umumiy: ${Math.round(totalArea())} m² · ${planner.rooms.length} xona · ${planner.floors} qavat · ${planner.style}`,
    12,
    H - 12
  );
}

let drag = null;
function setupCanvas() {
  pcv = document.getElementById("plannerCanvas");
  if (!pcv) return;
  pctx = pcv.getContext("2d");
  resizeCanvas();
  window.addEventListener("resize", () => {
    resizeCanvas();
    drawPlanner();
  });

  pcv.addEventListener("pointerdown", e => {
    const rect = pcv.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (pcv.width / rect.width);
    const py = (e.clientY - rect.top) * (pcv.height / rect.height);
    for (let i = planner.rooms.length - 1; i >= 0; i--) {
      const r = planner.rooms[i];
      const p = w2s(r.x, r.y);
      const w = r.w * view.scale, h = r.l * view.scale;
      if (r.id === selectedId && px >= p.x + w - 14 && px <= p.x + w + 6 && py >= p.y + h - 14 && py <= p.y + h + 6) {
        drag = { id: r.id, mode: "resize" };
        pcv.setPointerCapture(e.pointerId);
        return;
      }
      if (px >= p.x && px <= p.x + w && py >= p.y && py <= p.y + h) {
        selectedId = r.id;
        const wpt = s2w(px, py);
        drag = { id: r.id, mode: "move", offx: wpt.x - r.x, offy: wpt.y - r.y };
        renderRoomList();
        drawPlanner();
        pcv.setPointerCapture(e.pointerId);
        return;
      }
    }
    selectedId = null;
    renderRoomList();
    drawPlanner();
  });

  pcv.addEventListener("pointermove", e => {
    if (!drag) return;
    const rect = pcv.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (pcv.width / rect.width);
    const py = (e.clientY - rect.top) * (pcv.height / rect.height);
    const wpt = s2w(px, py);
    const r = planner.rooms.find(x => x.id === drag.id);
    if (!r) return;
    if (drag.mode === "move") {
      r.x = snap(wpt.x - drag.offx);
      r.y = snap(wpt.y - drag.offy);
    } else {
      r.w = Math.max(1, snap(wpt.x - r.x));
      r.l = Math.max(1, snap(wpt.y - r.y));
    }
    drawPlanner();
    renderRoomList();
  });

  const end = () => {
    if (drag) {
      drag = null;
      savePlanner();
    }
  };
  pcv.addEventListener("pointerup", end);
  pcv.addEventListener("pointercancel", end);
}

function resizeCanvas() {
  if (!pcv) return;
  const parent = pcv.parentElement;
  const w = parent.clientWidth;
  pcv.width = Math.max(320, w);
  pcv.height = Math.round(pcv.width * 0.64);
  pcv.style.width = "100%";
  pcv.style.height = pcv.height + "px";
}

function renderRoomList() {
  const box = document.getElementById("roomList");
  if (!box) return;
  box.innerHTML = planner.rooms
    .map(r => {
      const sel = r.id === selectedId;
      const safeName = String(r.name || "").replace(/"/g, "&quot;");
      return `<div class="roomRow ${sel ? "sel" : ""}" onclick="selectRoom('${r.id}')">
        <input class="roomNameInput" value="${safeName}" onchange="renameRoom('${r.id}', this.value)" onclick="event.stopPropagation()" aria-label="Xona nomi">
        <div class="rd">
          <input type="number" step="0.25" value="${r.w}" onchange="editRoom('${r.id}','w',this.value)" onclick="event.stopPropagation()">
          <span>×</span>
          <input type="number" step="0.25" value="${r.l}" onchange="editRoom('${r.id}','l',this.value)" onclick="event.stopPropagation()">
          <span>m</span>
        </div>
        <button type="button" class="rdel" onclick="event.stopPropagation();deleteRoom('${r.id}')">✕</button>
      </div>`;
    })
    .join("");
}

window.selectRoom = id => {
  selectedId = id;
  renderRoomList();
  drawPlanner();
};

window.renameRoom = (id, val) => {
  const r = planner.rooms.find(x => x.id === id);
  if (!r) return;
  const clean = String(val || "").trim().slice(0, 28);
  if (clean) r.name = clean;
  savePlanner();
  drawPlanner();
};

window.editRoom = (id, key, val) => {
  const r = planner.rooms.find(x => x.id === id);
  if (!r) return;
  const v = parseFloat(val);
  if (isFinite(v) && v > 0) r[key] = Math.max(1, Math.round(v / GRID_M) * GRID_M);
  savePlanner();
  drawPlanner();
  renderRoomList();
};

window.deleteRoom = id => {
  planner.rooms = planner.rooms.filter(x => x.id !== id);
  if (selectedId === id) selectedId = null;
  savePlanner();
  drawPlanner();
  renderRoomList();
};

window.addRoom = (name = "Yangi xona", w = 3.5, l = 3.5) => {
  const b = bounds();
  const room = {
    id: rid(),
    name: String(name || "Yangi xona"),
    x: snap(b.maxX),
    y: snap(b.minY),
    w: Number(w) || 3.5,
    l: Number(l) || 3.5
  };
  planner.rooms.push(room);
  selectedId = room.id;
  savePlanner();
  drawPlanner();
  renderRoomList();
};

window.resetPlanner = () => {
  planner = defaultPlanner();
  selectedId = null;
  savePlanner();
  drawPlanner();
  renderRoomList();
  syncPlannerControls();
};

window.applyPlannerPreset = key => {
  const presets = {
    compact1: {
      floors: 1,
      floorHeight: 3,
      wallThickness: 0.25,
      style: "Minimal",
      wallType: "gazoblock",
      roofType: "metal",
      budget: 420,
      rooms: [
        { id: rid(), name: "Mehmonxona", x: 0, y: 0, w: 6, l: 4.5 },
        { id: rid(), name: "Oshxona", x: 6, y: 0, w: 4, l: 4.5 },
        { id: rid(), name: "Yotoqxona 1", x: 0, y: 4.5, w: 4.5, l: 4 },
        { id: rid(), name: "Yotoqxona 2", x: 4.5, y: 4.5, w: 3.5, l: 4 },
        { id: rid(), name: "Hammom", x: 8, y: 4.5, w: 2, l: 4 }
      ]
    },
    cottage2: {
      floors: 2,
      floorHeight: 3,
      wallThickness: 0.25,
      style: "Modern",
      wallType: "brick",
      roofType: "soft",
      budget: 780,
      rooms: [
        { id: rid(), name: "Mehmonxona", x: 0, y: 0, w: 5.5, l: 4.5 },
        { id: rid(), name: "Oshxona", x: 5.5, y: 0, w: 4, l: 4.5 },
        { id: rid(), name: "Yotoqxona", x: 0, y: 4.5, w: 4.5, l: 4 },
        { id: rid(), name: "Hammom", x: 4.5, y: 4.5, w: 2.25, l: 4 },
        { id: rid(), name: "Koridor", x: 6.75, y: 4.5, w: 2.75, l: 4 }
      ]
    },
    villa2: {
      floors: 2,
      floorHeight: 3.2,
      wallThickness: 0.3,
      style: "Modern",
      wallType: "monolith",
      roofType: "flat",
      budget: 1350,
      rooms: [
        { id: rid(), name: "Katta zal", x: 0, y: 0, w: 6.5, l: 5 },
        { id: rid(), name: "Oshxona", x: 6.5, y: 0, w: 4.5, l: 5 },
        { id: rid(), name: "Garaj", x: 11, y: 0, w: 4, l: 6 },
        { id: rid(), name: "Yotoqxona", x: 0, y: 5, w: 4.5, l: 4.5 },
        { id: rid(), name: "Hammom", x: 4.5, y: 5, w: 2.5, l: 4.5 },
        { id: rid(), name: "Terassa", x: 7, y: 5, w: 4, l: 4.5 }
      ]
    }
  };

  const preset = presets[key];
  if (!preset) return;
  const { budget, ...rest } = preset;
  planner = rest;
  selectedId = null;
  const budgetEl = document.getElementById("budget");
  if (budgetEl && budget) budgetEl.value = budget;
  savePlanner();
  fitView();
  drawPlanner();
  renderRoomList();
  syncPlannerControls();
  if (typeof showToast === "function") showToast("Shablon qo‘llandi!");
};

window.setPlannerParam = (key, val) => {
  if (key === "floors") planner.floors = Math.max(1, Math.min(5, +val));
  else if (key === "floorHeight") planner.floorHeight = Math.max(2.4, Math.min(4.5, +val));
  else planner[key] = val;
  savePlanner();
  drawPlanner();
};

window.setPlannerTotalArea = val => {
  const targetTotal = Math.max(20, Math.min(5000, Number(val) || totalArea()));
  const currentFloorArea = Math.max(1, footprintArea());
  const targetFloorArea = targetTotal / Math.max(1, planner.floors);
  const scale = Math.sqrt(targetFloorArea / currentFloorArea);
  planner.rooms.forEach(r => {
    r.x = snap(r.x * scale);
    r.y = snap(r.y * scale);
    r.w = Math.max(1, snap(r.w * scale));
    r.l = Math.max(1, snap(r.l * scale));
  });
  savePlanner();
  fitView();
  drawPlanner();
  renderRoomList();
};

function syncPlannerControls() {
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  set("pFloors", planner.floors);
  set("pHeight", planner.floorHeight);
  set("pWall", planner.wallType);
  set("pRoof", planner.roofType);
  set("pStyle", planner.style);
  set("pTotalArea", +totalArea().toFixed(1));
}

/* ============================================================
   3D ARCHITECTURAL MODEL — Procedural Textures + Realistic Details
   ============================================================ */
let three = null;
let arSessionState = null;
let cutawayMode = false;
let eveningMode = false;

function makeTexture(width, height, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
  return tex;
}

function facadeTexture(wallType) {
  if (wallType === "brick") {
    return makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#B95C3E";
      ctx.fillRect(0, 0, w, h);
      const rows = 8, cols = 4;
      const rh = h / rows, cw = w / cols;
      ctx.strokeStyle = "rgba(244, 236, 224, 0.45)";
      ctx.lineWidth = 2;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        const offset = (r % 2) * (cw / 2);
        for (let c = 0; c <= cols; c++) {
          const x = (c * cw + offset) % w;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + rh);
          ctx.stroke();
        }
      }
    }, 3, 2);
  }
  if (wallType === "gazoblock") {
    return makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#ECE6DA";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(17, 24, 43, 0.03)";
      for (let i = 0; i < 450; i++) {
        ctx.fillRect((i * 73) % w, (i * 137) % h, 2, 2);
      }
      ctx.strokeStyle = "rgba(17, 24, 43, 0.08)";
      ctx.lineWidth = 1.5;
      for (let y = 0; y < h; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }, 2, 2);
  }
  return makeTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#CFD6E0";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(17, 24, 43, 0.12)";
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
  }, 2, 2);
}

function roofTexture(roofType) {
  if (roofType === "metal") {
    return makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#8C431C";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
        ctx.fillRect(x, 0, 4, h);
        ctx.fillStyle = "rgba(255, 220, 180, 0.14)";
        ctx.fillRect(x + 4, 0, 3, h);
      }
    }, 4, 2);
  }
  if (roofType === "soft") {
    return makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#3E434D";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 24) {
        ctx.fillStyle = y % 48 === 0 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.14)";
        ctx.fillRect(0, y, w, 12);
      }
    }, 3, 3);
  }
  return makeTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#C6CCD6";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(17, 24, 43, 0.10)";
    ctx.strokeRect(0, 0, w, h);
  }, 4, 4);
}

function woodFloorTexture() {
  return makeTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#CFA97E";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(92, 58, 28, 0.25)";
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }, 3, 3);
}

function courtyardTexture() {
  return makeTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#A9C08B";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(70, 95, 50, 0.08)";
    for (let i = 0; i < 600; i++) {
      ctx.fillRect((i * 97) % w, (i * 53) % h, 4, 4);
    }
    ctx.fillStyle = "#D8DEE6";
    ctx.fillRect(w * 0.25, h * 0.25, w * 0.5, h * 0.5);
    ctx.strokeStyle = "rgba(17, 24, 43, 0.08)";
    for (let x = w * 0.25; x <= w * 0.75; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, h * 0.25);
      ctx.lineTo(x, h * 0.75);
      ctx.stroke();
    }
    for (let y = h * 0.25; y <= h * 0.75; y += 24) {
      ctx.beginPath();
      ctx.moveTo(w * 0.25, y);
      ctx.lineTo(w * 0.75, y);
      ctx.stroke();
    }
  }, 1, 1);
}

function wallColor(type) {
  return { brick: 0xffffff, gazoblock: 0xffffff, monolith: 0xffffff }[type] || 0xffffff;
}

window.toggleCutaway3D = function () {
  cutawayMode = !cutawayMode;
  const btn = document.getElementById("cutawayBtn");
  if (btn) btn.textContent = cutawayMode ? "🏠 Tomni ko‘rsatish" : "◫ Ichki reja (tomni yechish)";
  if (three?.roofGroup) {
    three.roofGroup.visible = !cutawayMode;
  }
  if (three?.topCeilings) {
    three.topCeilings.visible = !cutawayMode;
  }
};

window.toggleLighting3D = function () {
  eveningMode = !eveningMode;
  const btn = document.getElementById("lightingBtn");
  if (btn) btn.textContent = eveningMode ? "☀️ Kunduzgi yorug‘lik" : "🌙 Kechki yorug‘lik";
  window.build3D();
};

window.download3DSnapshot = function () {
  if (!three?.renderer) return;
  three.renderer.render(three.scene, three.camera);
  const url = three.renderer.domElement.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `imora-3d-${Math.round(totalArea())}m2.png`;
  a.click();
};

window.build3D = function () {
  const wrap = document.getElementById("viewer3d");
  if (!wrap || typeof THREE === "undefined") return;

  if (three && three.raf) cancelAnimationFrame(three.raf);
  wrap.innerHTML = "";

  const W = wrap.clientWidth, H = Math.max(440, Math.round(wrap.clientWidth * 0.6));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(eveningMode ? 0x0e1629 : 0xeaf1f7);
  scene.fog = new THREE.Fog(eveningMode ? 0x0e1629 : 0xeaf1f7, 45, 160);

  const camera = new THREE.PerspectiveCamera(46, W / H, 0.1, 2000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (THREE.ACESFilmicToneMapping) renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = eveningMode ? 0.95 : 1.06;
  if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
  wrap.appendChild(renderer.domElement);

  const hemi = new THREE.HemisphereLight(
    eveningMode ? 0x5c76a8 : 0xeef6ff,
    eveningMode ? 0x1a202c : 0x7b856b,
    eveningMode ? 0.55 : 0.85
  );
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(eveningMode ? 0xffb36b : 0xfff8ed, eveningMode ? 0.8 : 1.05);
  sun.position.set(28, 44, 24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 140;
  const d = 28;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  scene.add(sun);

  const house = new THREE.Group();
  scene.add(house);
  const roofGroup = new THREE.Group();
  roofGroup.visible = !cutawayMode;
  house.add(roofGroup);
  const topCeilings = new THREE.Group();
  topCeilings.visible = !cutawayMode;
  house.add(topCeilings);

  const b = bounds();
  const cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2;
  const bw = b.maxX - b.minX, bd = b.maxY - b.minY;
  const fh = planner.floorHeight, th = planner.wallThickness;
  const plinthH = 0.42;

  const matWall = new THREE.MeshStandardMaterial({
    color: wallColor(planner.wallType),
    map: facadeTexture(planner.wallType),
    roughness: 0.88
  });
  const matWallIn = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.95 });
  const matPlinth = new THREE.MeshStandardMaterial({ color: 0x2a3447, roughness: 0.85 });
  const matTrim = new THREE.MeshStandardMaterial({ color: 0x161f33, roughness: 0.55, metalness: 0.25 });
  const matSill = new THREE.MeshStandardMaterial({ color: 0xd9dee6, roughness: 0.65 });
  const matFloor = new THREE.MeshStandardMaterial({ map: woodFloorTexture(), roughness: 0.8 });
  const matFloorTile = new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.6 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: eveningMode ? 0xffd28a : 0x92c8e8,
    emissive: eveningMode ? 0xffa63d : 0x000000,
    emissiveIntensity: eveningMode ? 0.75 : 0,
    transparent: true,
    opacity: eveningMode ? 0.88 : 0.6,
    roughness: 0.15,
    metalness: 0.25
  });
  const matFrame = new THREE.MeshStandardMaterial({ color: 0x1b2436, roughness: 0.45, metalness: 0.35 });
  const matDoor = new THREE.MeshStandardMaterial({ color: 0x4a2e1b, roughness: 0.7 });
  const matGold = new THREE.MeshStandardMaterial({ color: 0xd48024, roughness: 0.35, metalness: 0.75 });

  const X = x => x - cx;
  const Z = y => y - cz;

  // Hovli va yo'lak
  const groundSize = Math.max(bw, bd) * 3.2 + 18;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({ map: courtyardTexture(), roughness: 0.98 })
  );
  ground.name = "imoraGround";
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  ground.receiveShadow = true;
  house.add(ground);

  // Poydevor sokol
  planner.rooms.forEach(r => {
    const sok = new THREE.Mesh(new THREE.BoxGeometry(r.w + 0.34, plinthH, r.l + 0.34), matPlinth);
    sok.position.set(X(r.x + r.w / 2), plinthH / 2, Z(r.y + r.l / 2));
    sok.castShadow = true;
    sok.receiveShadow = true;
    house.add(sok);
  });

  function addWall(x1, z1, x2, z2, baseY, height, thickness, mat, openings) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    const ang = Math.atan2(dz, dx);
    const g = new THREE.Group();
    g.position.set(X(x1), baseY, Z(z1));
    g.rotation.y = -ang;

    const segBox = (sx, ex, yb, yt) => {
      const w = ex - sx, h = yt - yb;
      if (w <= 0.001 || h <= 0.001) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, thickness), mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.position.set(sx + w / 2, yb + h / 2, 0);
      g.add(m);
    };

    const ops = (openings || []).slice().sort((a, c) => a.center - c.center);
    let cursor = 0;
    ops.forEach(o => {
      const half = o.width / 2;
      const s = Math.max(0, o.center - half), e = Math.min(len, o.center + half);
      if (s > cursor) segBox(cursor, s, 0, height);
      segBox(s, e, 0, o.sill);
      segBox(s, e, o.sill + o.openH, height);

      const ow = e - s;
      const mid = (s + e) / 2;
      if (o.type === "window") {
        const glass = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.1, o.openH - 0.1, 0.04), matGlass);
        glass.position.set(mid, o.sill + o.openH / 2, 0);
        g.add(glass);

        const fThick = 0.05;
        const fDepth = thickness * 0.48;
        const addBar = (bx, by, bw2, bh2, bz = 0) => {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(bw2, bh2, fDepth), matFrame);
          bar.position.set(bx, by, bz);
          g.add(bar);
        };
        addBar(mid, o.sill + fThick / 2, ow, fThick);
        addBar(mid, o.sill + o.openH - fThick / 2, ow, fThick);
        addBar(s + fThick / 2, o.sill + o.openH / 2, fThick, o.openH);
        addBar(e - fThick / 2, o.sill + o.openH / 2, fThick, o.openH);
        addBar(mid, o.sill + o.openH / 2, 0.04, o.openH);
        addBar(mid, o.sill + o.openH * 0.62, ow, 0.04);

        const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.14, 0.06, thickness + 0.12), matSill);
        sillMesh.position.set(mid, o.sill - 0.01, 0);
        sillMesh.castShadow = true;
        g.add(sillMesh);
      } else {
        const door = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.08, o.openH - 0.04, 0.07), matDoor);
        door.position.set(mid, o.openH / 2, 0);
        door.castShadow = true;
        g.add(door);

        const frameTop = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.08, 0.07, thickness + 0.04), matFrame);
        frameTop.position.set(mid, o.openH, 0);
        g.add(frameTop);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.12), matGold);
        handle.position.set(mid + ow * 0.28, 1.05, 0);
        g.add(handle);
      }
      cursor = e;
    });
    if (cursor < len) segBox(cursor, len, 0, height);
    house.add(g);
  }

  function collectRoomEdges() {
    const map = new Map();
    const addSegment = (x1, y1, x2, y2) => {
      const ax = Math.round(x1 / GRID_M), ay = Math.round(y1 / GRID_M);
      const bx = Math.round(x2 / GRID_M), by = Math.round(y2 / GRID_M);
      const f = ax < bx || (ax === bx && ay <= by);
      const A = f ? [ax, ay] : [bx, by], B = f ? [bx, by] : [ax, ay];
      const k = A.join(",") + "|" + B.join(",");
      if (map.has(k)) map.get(k).count++;
      else map.set(k, { ax: A[0], ay: A[1], bx: B[0], by: B[1], count: 1 });
    };
    const splitEdge = (x1, y1, x2, y2) => {
      const steps = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / GRID_M));
      for (let i = 0; i < steps; i++) {
        const t1 = i / steps, t2 = (i + 1) / steps;
        addSegment(x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1, x1 + (x2 - x1) * t2, y1 + (y2 - y1) * t2);
      }
    };
    planner.rooms.forEach(r => {
      [
        [r.x, r.y, r.x + r.w, r.y],
        [r.x + r.w, r.y, r.x + r.w, r.y + r.l],
        [r.x + r.w, r.y + r.l, r.x, r.y + r.l],
        [r.x, r.y + r.l, r.x, r.y]
      ].forEach(([a, c, d, e]) => splitEdge(a, c, d, e));
    });
    const groups = { external: new Map(), interior: new Map() };
    const push = (kind, line, start, end, fixed, horizontal) => {
      const k = `${horizontal ? "h" : "v"}|${line}|${kind}`;
      if (!groups[kind].has(k)) groups[kind].set(k, { horizontal, line, fixed, spans: [] });
      groups[kind].get(k).spans.push([start, end]);
    };
    map.forEach(o => {
      const kind = o.count > 1 ? "interior" : "external";
      if (o.ay === o.by) push(kind, o.ay, o.ax, o.bx, o.ay, true);
      else push(kind, o.ax, o.ay, o.by, o.ax, false);
    });
    const toEdge = (g, span) => {
      if (g.horizontal) return { a: span[0] * GRID_M, c: g.fixed * GRID_M, d: span[1] * GRID_M, e: g.fixed * GRID_M };
      return { a: g.fixed * GRID_M, c: span[0] * GRID_M, d: g.fixed * GRID_M, e: span[1] * GRID_M };
    };
    const merge = source => {
      const out = [];
      source.forEach(g => {
        const spans = g.spans.sort((u, v) => u[0] - v[0]);
        let cur = null;
        spans.forEach(s => {
          if (!cur) cur = s.slice();
          else if (s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1]);
          else {
            out.push(toEdge(g, cur));
            cur = s.slice();
          }
        });
        if (cur) out.push(toEdge(g, cur));
      });
      return out;
    };
    return { external: merge(groups.external), interior: merge(groups.interior) };
  }

  const roomEdges = collectRoomEdges();
  const frontEdge = (() => {
    const edges = roomEdges.external.slice().sort((u, v) => {
      const uy = Math.max(u.c, u.e), vy = Math.max(v.c, v.e);
      if (Math.abs(vy - uy) > 0.01) return vy - uy;
      return Math.hypot(v.d - v.a, v.e - v.c) - Math.hypot(u.d - u.a, u.e - u.c);
    });
    return edges[0] || null;
  })();
  const frontEdgeKey = frontEdge ? `${frontEdge.a},${frontEdge.c},${frontEdge.d},${frontEdge.e}` : "";

  for (let f = 0; f < planner.floors; f++) {
    const baseY = plinthH + f * fh;

    planner.rooms.forEach(r => {
      const isWet = /hammom|oshxona|garaj|sanuzel/i.test(r.name);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(r.w, 0.14, r.l),
        isWet ? matFloorTile : matFloor
      );
      slab.position.set(X(r.x + r.w / 2), baseY + 0.07, Z(r.y + r.l / 2));
      slab.receiveShadow = true;
      house.add(slab);
    });

    if (f > 0) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.36, 0.16, bd + 0.36), matTrim);
      band.position.set(X(cx), baseY, Z(cz));
      band.castShadow = true;
      house.add(band);
    }

    const winOpenings = len => {
      if (len >= 6.5) {
        return [
          { type: "window", center: len * 0.28, width: 1.5, sill: 0.95, openH: 1.4 },
          { type: "window", center: len * 0.72, width: 1.5, sill: 0.95, openH: 1.4 }
        ];
      }
      return len > 2.4 ? [{ type: "window", center: len / 2, width: 1.5, sill: 0.95, openH: 1.4 }] : [];
    };

    roomEdges.external.forEach(o => {
      const len = Math.hypot(o.d - o.a, o.e - o.c);
      const key = `${o.a},${o.c},${o.d},${o.e}`;
      const openings =
        key === frontEdgeKey && f === 0
          ? [
              { type: "door", center: len / 2, width: 1.25, sill: 0, openH: 2.2 },
              ...(len > 5 ? [{ type: "window", center: len * 0.2, width: 1.3, sill: 0.95, openH: 1.4 }] : []),
              ...(len > 5 ? [{ type: "window", center: len * 0.8, width: 1.3, sill: 0.95, openH: 1.4 }] : [])
            ]
          : winOpenings(len);
      addWall(o.a, o.c, o.d, o.e, baseY, fh, th, matWall, openings);
    });

    roomEdges.interior.forEach(o => {
      const len = Math.hypot(o.d - o.a, o.e - o.c);
      const opening = len > 1.6 ? [{ type: "door", center: len / 2, width: 0.95, sill: 0, openH: 2.05 }] : [];
      addWall(o.a, o.c, o.d, o.e, baseY, fh, 0.14, matWallIn, opening);
    });
  }

  // Kirish zinasi va ayvoncha
  if (frontEdge) {
    const mx = (frontEdge.a + frontEdge.d) / 2;
    const mz = (frontEdge.c + frontEdge.e) / 2;
    const dx = frontEdge.d - frontEdge.a;
    const dz = frontEdge.e - frontEdge.c;
    const ang = Math.atan2(dz, dx);
    const nx = -Math.sin(ang);
    const nz = Math.cos(ang);
    const porchGroup = new THREE.Group();
    porchGroup.position.set(X(mx + nx * 0.95), 0, Z(mz + nz * 0.95));
    porchGroup.rotation.y = -ang;

    const porchBase = new THREE.Mesh(new THREE.BoxGeometry(2.4, plinthH, 1.7), matPlinth);
    porchBase.position.set(0, plinthH / 2, 0);
    porchBase.castShadow = true;
    porchBase.receiveShadow = true;
    porchGroup.add(porchBase);

    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.8, plinthH / 3, 0.34), matSill);
      step.position.set(0, (plinthH / 3) * (2.5 - s) - (plinthH / 3) * 0.5, 0.85 + s * 0.32);
      step.castShadow = true;
      step.receiveShadow = true;
      porchGroup.add(step);
    }

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 1.5), matTrim);
    canopy.position.set(0, plinthH + 2.45, -0.1);
    canopy.castShadow = true;
    porchGroup.add(canopy);
    house.add(porchGroup);
  }

  // Yuqori qavat shift plitasi + tom
  const topY = plinthH + planner.floors * fh;
  const ceilingSlab = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.25, 0.14, bd + 0.25), matTrim);
  ceilingSlab.position.set(X(cx), topY + 0.07, Z(cz));
  ceilingSlab.castShadow = true;
  topCeilings.add(ceilingSlab);

  const matRoof = new THREE.MeshStandardMaterial({
    map: roofTexture(planner.roofType),
    roughness: planner.roofType === "metal" ? 0.45 : 0.82,
    metalness: planner.roofType === "metal" ? 0.35 : 0.05
  });

  if (planner.roofType === "flat") {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.5, 0.24, bd + 0.5), matRoof);
    deck.position.set(X(cx), topY + 0.18, Z(cz));
    deck.castShadow = true;
    deck.receiveShadow = true;
    roofGroup.add(deck);

    const pH = 0.55, pT = 0.22;
    const addParapet = (px, pz, pw, pd) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(pw, pH, pd), matWall);
      wall.position.set(px, topY + 0.3 + pH / 2, pz);
      wall.castShadow = true;
      roofGroup.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.06, 0.07, pd + 0.06), matTrim);
      cap.position.set(px, topY + 0.3 + pH + 0.035, pz);
      roofGroup.add(cap);
    };
    addParapet(X(cx), Z(b.minY) - 0.14, bw + 0.5, pT);
    addParapet(X(cx), Z(b.maxY) + 0.14, bw + 0.5, pT);
    addParapet(X(b.minX) - 0.14, Z(cz), pT, bd + 0.5);
    addParapet(X(b.maxX) + 0.14, Z(cz), pT, bd + 0.5);
  } else {
    const along = bw >= bd ? "x" : "z";
    const spanW = along === "x" ? bd : bw;
    const ridgeL = along === "x" ? bw : bd;
    const overhang = 0.55;
    const rh = Math.max(1.6, spanW * 0.36);
    const half = spanW / 2 + overhang;

    // Gable ichki devor uchburchagi (fasad materialida)
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-spanW / 2, 0);
    gableShape.lineTo(spanW / 2, 0);
    gableShape.lineTo(0, rh - 0.08);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: ridgeL, bevelEnabled: false });
    gableGeo.translate(0, 0, -ridgeL / 2);
    const gableMesh = new THREE.Mesh(gableGeo, matWall);
    gableMesh.position.set(X(cx), topY + 0.14, Z(cz));
    if (along === "x") gableMesh.rotation.y = Math.PI / 2;
    gableMesh.castShadow = true;
    roofGroup.add(gableMesh);

    // Ikki qiyalik tom qoplamasi (karniz bilan)
    const slopeLen = Math.hypot(half, rh) + 0.12;
    const slopeAng = Math.atan2(rh, half);
    const roofWrap = new THREE.Group();
    roofWrap.position.set(X(cx), topY + 0.14, Z(cz));
    if (along === "x") roofWrap.rotation.y = Math.PI / 2;

    [-1, 1].forEach(side => {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(slopeLen, 0.14, ridgeL + overhang * 2),
        matRoof
      );
      panel.position.set((side * half) / 2, rh / 2, 0);
      panel.rotation.z = -side * slopeAng;
      panel.castShadow = true;
      panel.receiveShadow = true;
      roofWrap.add(panel);
    });

    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, ridgeL + overhang * 2 + 0.06), matTrim);
    ridgeCap.position.set(0, rh + 0.04, 0);
    roofWrap.add(ridgeCap);

    // Mo'ri (chimney)
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.65, rh * 0.75 + 0.7, 0.65), matPlinth);
    chimney.position.set(half * 0.35, rh * 0.55 + 0.25, -ridgeL * 0.25);
    chimney.castShadow = true;
    roofWrap.add(chimney);
    const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.09, 0.82), matGold);
    chimneyCap.position.set(half * 0.35, rh * 0.55 + (rh * 0.75 + 0.7) / 2 + 0.28, -ridgeL * 0.25);
    roofWrap.add(chimneyCap);

    roofGroup.add(roofWrap);
  }

  const span = Math.max(bw, bd, topY);
  camera.position.set(span * 1.35, span * 1.05, span * 1.55);
  camera.lookAt(0, topY / 2, 0);

  let controls = null;
  if (THREE.OrbitControls) {
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, topY / 2, 0);
    controls.maxPolarAngle = Math.PI / 2.03;
  }

  let auto = true;
  renderer.domElement.addEventListener("pointerdown", () => {
    auto = false;
  });

  function loop() {
    three.raf = requestAnimationFrame(loop);
    if (auto) house.rotation.y += 0.0025;
    if (controls) controls.update();
    renderer.render(scene, camera);
  }

  three = { scene, camera, renderer, controls, roofGroup, topCeilings, raf: null };
  window.__imoraHouseTemplate = house.clone(true);
  window.__imoraHouseTemplate.children
    .filter(child => child.name === "imoraGround")
    .forEach(child => window.__imoraHouseTemplate.remove(child));
  window.__imoraHouseMeta = { width: bw, depth: bd, height: topY };
  loop();

  const info = document.getElementById("model3dInfo");
  if (info) {
    info.innerHTML =
      `<b>${Math.round(totalArea())} m²</b> umumiy · <b>${planner.floors}</b> qavat · <b>${planner.rooms.length}</b> xona<br>` +
      `Devor: ${({ brick: "Pishiq g‘isht", gazoblock: "Gazoblok", monolith: "Monolit" })[planner.wallType]} · ` +
      `Tom: ${({ metal: "Metallocherepitsa", soft: "Yumshoq", flat: "Yassi" })[planner.roofType]} · ` +
      `Balandlik: ${planner.floorHeight} m`;
  }
};

/* ============================================================
   WebXR AR — Real kamerada joylashtirish
   ============================================================ */
window.startHouseAR = async function () {
  const statusEl = document.getElementById("arStatus");
  const setStatus = msg => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.classList.remove("hidden");
  };

  if (typeof THREE === "undefined") {
    setStatus("3D kutubxona yuklanmadi.");
    return;
  }
  if (!navigator.xr) {
    setStatus("Bu brauzerda WebXR AR qo‘llab-quvvatlanmaydi. Android Chrome + ARCore da sinab ko‘ring.");
    return;
  }

  let supported = false;
  try {
    supported = await navigator.xr.isSessionSupported("immersive-ar");
  } catch (_e) {}
  if (!supported) {
    setStatus("Bu qurilmada immersive AR topilmadi.");
    return;
  }

  if (!window.__imoraHouseTemplate) {
    window.build3D();
  }
  if (!window.__imoraHouseTemplate) {
    setStatus("Avval 3D modelni yarating.");
    return;
  }

  if (arSessionState?.session) {
    arSessionState.session.end();
    return;
  }

  setStatus("AR kamera ochilmoqda...");

  const overlay = document.createElement("div");
  overlay.className = "arOverlay";
  overlay.style.cssText = "position:fixed;inset:0;z-index:9998;background:#000;overflow:hidden";
  document.body.appendChild(overlay);

  const close = document.createElement("button");
  close.textContent = "AR dan chiqish";
  close.style.cssText = "position:absolute;top:16px;right:16px;z-index:2;border:0;border-radius:14px;padding:12px 16px;background:#fff;color:#D48024;font-weight:900";
  overlay.appendChild(close);

  const hint = document.createElement("div");
  hint.textContent = "Telefonni sekin harakatlantiring. Sirt belgisi chiqqanda ekranga bosing.";
  hint.style.cssText = "position:absolute;left:16px;right:16px;bottom:22px;z-index:2;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.94);color:#11182B;font-weight:800;text-align:center";
  overlay.appendChild(hint);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  overlay.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbff, 1.6));
  const light = new THREE.DirectionalLight(0xffffff, 0.75);
  light.position.set(2, 6, 3);
  scene.add(light);

  const scaleEl = document.getElementById("arScale");
  const arScale = Number(scaleEl?.value || 0.05);
  const model = window.__imoraHouseTemplate.clone(true);
  model.visible = false;
  model.scale.setScalar(arScale);
  scene.add(model);

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.22, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xD48024 })
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const controller = renderer.xr.getController(0);
  controller.addEventListener("select", () => {
    if (reticle.visible) {
      model.position.setFromMatrixPosition(reticle.matrix);
      model.visible = true;
      hint.textContent = "Uy joylandi. Boshqa joyga qo‘yish uchun yana bosing.";
    }
  });
  scene.add(controller);

  let hitTestSource = null;
  let hitTestSourceRequested = false;
  let localSpace = null;

  const sessionInit = {
    requiredFeatures: ["hit-test"],
    optionalFeatures: ["dom-overlay", "local-floor"],
    domOverlay: { root: overlay }
  };
  let session;
  try {
    session = await navigator.xr.requestSession("immersive-ar", sessionInit);
  } catch (_e) {
    renderer.dispose();
    overlay.remove();
    setStatus("AR sessiyani ochib bo‘lmadi. Kamera ruxsati, HTTPS/localhost va ARCore qo‘llashini tekshiring.");
    return;
  }
  arSessionState = { session, renderer, overlay };
  close.onclick = () => session.end();

  session.addEventListener("end", () => {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    overlay.remove();
    arSessionState = null;
    setStatus("AR sessiya tugadi.");
  });

  try {
    await renderer.xr.setSession(session);
    localSpace = await session.requestReferenceSpace("local");
  } catch (_e) {
    session.end();
    setStatus("AR reference space ochilmadi.");
    return;
  }

  function onResize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener("resize", onResize);
  session.addEventListener("end", () => window.removeEventListener("resize", onResize));

  renderer.setAnimationLoop((_timestamp, frame) => {
    if (frame) {
      const xrSession = renderer.xr.getSession();
      if (!hitTestSourceRequested) {
        xrSession.requestReferenceSpace("viewer").then(viewerSpace => {
          xrSession.requestHitTestSource({ space: viewerSpace }).then(source => {
            hitTestSource = source;
          });
        });
        xrSession.addEventListener("end", () => {
          hitTestSourceRequested = false;
          hitTestSource = null;
        });
        hitTestSourceRequested = true;
      }

      if (hitTestSource && localSpace) {
        const hitTestResults = frame.getHitTestResults(hitTestSource);
        if (hitTestResults.length) {
          const hit = hitTestResults[0];
          const pose = hit.getPose(localSpace);
          reticle.visible = true;
          reticle.matrix.fromArray(pose.transform.matrix);
        } else {
          reticle.visible = false;
        }
      }
    }
    renderer.render(scene, camera);
  });
};

window.openModelFromPlanner = function () {
  savePlanner();
  openPage("ai3d");
  setTimeout(() => window.build3D(), 60);
};

window.onPageOpen = function (name) {
  if (name === "planner") {
    if (!pcv) setupCanvas();
    else resizeCanvas();
    syncPlannerControls();
    renderRoomList();
    drawPlanner();
  }
};

document.addEventListener("DOMContentLoaded", () => {
  syncFormFromPlanner();
  if (document.getElementById("page-planner")?.classList.contains("active")) {
    window.onPageOpen("planner");
  }
});
