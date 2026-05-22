/* ============================================================
   BuildAI — Interaktiv Planner + 3D uy modeli (Three.js)
   ============================================================ */

const ORANGE = "#ff7a00";
const GRID_M = 0.25;            // snap qadami (metr)
const WORLD_PAD = 2;            // chizmada atrofdagi bo'sh joy (metr)

/* Planner holati (localStorage da saqlanadi) */
let planner = loadPlanner();

function defaultPlanner() {
  return {
    floors: 2,
    floorHeight: 3,
    wallThickness: 0.25,
    style: "Modern",
    wallType: "brick",
    roofType: "metal",
    rooms: [
      { id: rid(), name: "Mehmonxona", x: 0,   y: 0,   w: 5, l: 4 },
      { id: rid(), name: "Oshxona",    x: 5,   y: 0,   w: 3.5, l: 4 },
      { id: rid(), name: "Yotoqxona",  x: 0,   y: 4,   w: 4,  l: 3.5 },
      { id: rid(), name: "Hammom",     x: 4,   y: 4,   w: 2,  l: 3.5 },
      { id: rid(), name: "Koridor",    x: 6,   y: 4,   w: 2.5, l: 3.5 }
    ]
  };
}
function rid() { return "r" + Math.random().toString(36).slice(2, 8); }
function loadPlanner() {
  try {
    const s = JSON.parse(localStorage.getItem("buildai_plan") || "null");
    if (s && Array.isArray(s.rooms) && s.rooms.length) return s;
  } catch (e) {}
  return defaultPlanner();
}
function savePlanner() {
  localStorage.setItem("buildai_plan", JSON.stringify(planner));
  syncFormFromPlanner();
}

/* Planner ma'lumotini eski forma inputlari bilan sinxronlash
   (AI smeta /api/plan shu inputlardan o'qiydi) */
function syncFormFromPlanner() {
  const floorArea = footprintArea();
  const area = totalArea();
  const rooms = planner.rooms.length;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set("area", +floorArea.toFixed(1));
  set("pTotalArea", +area.toFixed(1));
  set("rooms", rooms);
  set("floors", planner.floors);
  // selectlarni ham moslab qo'yamiz
  const sel = (id, v) => { const el = document.getElementById(id); if (el) { el.value = v; } };
  sel("style", planner.style);
  sel("wallType", planner.wallType);
  sel("roofType", planner.roofType);
}
function footprintArea() {
  let a = 0;
  planner.rooms.forEach(r => a += r.w * r.l);
  return a;
}
function totalArea() {
  // bir qavat maydoni × qavatlar soni
  return footprintArea() * planner.floors;
}

/* ============================================================
   2D PLANNER — canvas chizish + drag/resize
   ============================================================ */
let selectedId = null;
let pcv, pctx, view = { scale: 30, ox: 20, oy: 20 };

function bounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  planner.rooms.forEach(r => {
    minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.l);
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

function drawPlanner() {
  if (!pctx) return;
  if (!drag) fitView();
  const W = pcv.width, H = pcv.height;
  pctx.clearRect(0, 0, W, H);
  pctx.fillStyle = "#fffdfa";
  pctx.fillRect(0, 0, W, H);

  // grid (1 metr)
  pctx.strokeStyle = "rgba(255,122,0,.10)";
  pctx.lineWidth = 1;
  const b = bounds();
  for (let m = Math.floor(b.minX - WORLD_PAD); m <= Math.ceil(b.maxX + WORLD_PAD); m++) {
    const p = w2s(m, 0);
    pctx.beginPath(); pctx.moveTo(p.x, 0); pctx.lineTo(p.x, H); pctx.stroke();
  }
  for (let m = Math.floor(b.minY - WORLD_PAD); m <= Math.ceil(b.maxY + WORLD_PAD); m++) {
    const p = w2s(0, m);
    pctx.beginPath(); pctx.moveTo(0, p.y); pctx.lineTo(W, p.y); pctx.stroke();
  }

  // xonalar
  planner.rooms.forEach(r => {
    const p = w2s(r.x, r.y);
    const w = r.w * view.scale, h = r.l * view.scale;
    const sel = r.id === selectedId;
    pctx.fillStyle = sel ? "rgba(255,122,0,.18)" : "rgba(255,122,0,.07)";
    pctx.strokeStyle = sel ? ORANGE : "#ffb45d";
    pctx.lineWidth = sel ? 3 : 2;
    roundRect(pctx, p.x, p.y, w, h, 6); pctx.fill(); pctx.stroke();

    // nom va o'lcham
    pctx.fillStyle = "#27180a";
    pctx.font = "600 13px Inter, Arial";
    pctx.textAlign = "center";
    pctx.fillText(r.name, p.x + w / 2, p.y + h / 2 - 2);
    pctx.fillStyle = ORANGE;
    pctx.font = "11px Inter, Arial";
    pctx.fillText(`${r.w}×${r.l} m`, p.x + w / 2, p.y + h / 2 + 14);

    // resize handle (pastki o'ng burchak)
    if (sel) {
      pctx.fillStyle = ORANGE;
      pctx.fillRect(p.x + w - 9, p.y + h - 9, 9, 9);
    }
  });

  // o'lcham masshtabi
  pctx.fillStyle = "#7a5d42";
  pctx.font = "11px Inter, Arial";
  pctx.textAlign = "left";
  pctx.fillText(`Jami: ${Math.round(totalArea())} m² · ${planner.rooms.length} xona · ${planner.floors} qavat`, 12, H - 12);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* pointer interaksiyalari */
let drag = null; // {id, mode:'move'|'resize', offx, offy}
function setupCanvas() {
  pcv = document.getElementById("plannerCanvas");
  if (!pcv) return;
  pctx = pcv.getContext("2d");
  resizeCanvas();
  window.addEventListener("resize", () => { resizeCanvas(); drawPlanner(); });

  pcv.addEventListener("pointerdown", e => {
    const rect = pcv.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (pcv.width / rect.width);
    const py = (e.clientY - rect.top) * (pcv.height / rect.height);
    // tepadan pastga: oxirgi (ustki) xonani birinchi tekshiramiz
    for (let i = planner.rooms.length - 1; i >= 0; i--) {
      const r = planner.rooms[i];
      const p = w2s(r.x, r.y);
      const w = r.w * view.scale, h = r.l * view.scale;
      // resize handle?
      if (r.id === selectedId && px >= p.x + w - 12 && px <= p.x + w + 4 && py >= p.y + h - 12 && py <= p.y + h + 4) {
        drag = { id: r.id, mode: "resize" };
        pcv.setPointerCapture(e.pointerId);
        return;
      }
      if (px >= p.x && px <= p.x + w && py >= p.y && py <= p.y + h) {
        selectedId = r.id;
        const wpt = s2w(px, py);
        drag = { id: r.id, mode: "move", offx: wpt.x - r.x, offy: wpt.y - r.y };
        renderRoomList(); drawPlanner();
        pcv.setPointerCapture(e.pointerId);
        return;
      }
    }
    selectedId = null; renderRoomList(); drawPlanner();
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
    drawPlanner(); renderRoomList();
  });

  const end = e => { if (drag) { drag = null; savePlanner(); } };
  pcv.addEventListener("pointerup", end);
  pcv.addEventListener("pointercancel", end);
}

function resizeCanvas() {
  if (!pcv) return;
  const parent = pcv.parentElement;
  const w = parent.clientWidth - 0;
  pcv.width = Math.max(320, w);
  pcv.height = Math.round(pcv.width * 0.62);
  pcv.style.width = "100%";
  pcv.style.height = pcv.height + "px";
}

/* xona ro'yxati + tahrirlash paneli */
function renderRoomList() {
  const box = document.getElementById("roomList");
  if (!box) return;
  box.innerHTML = planner.rooms.map(r => {
    const sel = r.id === selectedId;
    return `<div class="roomRow ${sel ? "sel" : ""}" onclick="selectRoom('${r.id}')">
      <div class="rn">${r.name}</div>
      <div class="rd">
        <input type="number" step="0.25" value="${r.w}" onchange="editRoom('${r.id}','w',this.value)" onclick="event.stopPropagation()">
        <span>×</span>
        <input type="number" step="0.25" value="${r.l}" onchange="editRoom('${r.id}','l',this.value)" onclick="event.stopPropagation()">
        <span>m</span>
      </div>
      <button class="rdel" onclick="event.stopPropagation();deleteRoom('${r.id}')">✕</button>
    </div>`;
  }).join("");
}
window.selectRoom = id => { selectedId = id; renderRoomList(); drawPlanner(); };
window.editRoom = (id, key, val) => {
  const r = planner.rooms.find(x => x.id === id); if (!r) return;
  const v = parseFloat(val); if (isFinite(v) && v > 0) r[key] = Math.round(v / GRID_M) * GRID_M;
  savePlanner(); drawPlanner(); renderRoomList();
};
window.deleteRoom = id => {
  planner.rooms = planner.rooms.filter(x => x.id !== id);
  if (selectedId === id) selectedId = null;
  savePlanner(); drawPlanner(); renderRoomList();
};
window.addRoom = () => {
  const b = bounds();
  const room = { id: rid(), name: "Yangi xona", x: snap(b.maxX + 0.5), y: snap(b.minY), w: 3, l: 3 };
  planner.rooms.push(room); selectedId = room.id;
  savePlanner(); drawPlanner(); renderRoomList();
};
window.renameSelected = () => {
  const r = planner.rooms.find(x => x.id === selectedId);
  if (!r) { alert("Avval xonani tanlang"); return; }
  const n = prompt("Xona nomi:", r.name);
  if (n) { r.name = n.trim().slice(0, 24); savePlanner(); drawPlanner(); renderRoomList(); }
};
window.resetPlanner = () => {
  if (!confirm("Rejani boshlang'ich holatga qaytarish?")) return;
  planner = defaultPlanner(); selectedId = null;
  savePlanner(); drawPlanner(); renderRoomList(); syncPlannerControls();
};

/* yuqori parametrlar (qavat, balandlik, material, tom) */
window.setPlannerParam = (key, val) => {
  if (key === "floors") planner.floors = Math.max(1, Math.min(5, +val));
  else if (key === "floorHeight") planner.floorHeight = Math.max(2.4, Math.min(4, +val));
  else planner[key] = val;
  savePlanner(); drawPlanner();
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
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set("pFloors", planner.floors);
  set("pHeight", planner.floorHeight);
  set("pWall", planner.wallType);
  set("pRoof", planner.roofType);
  set("pStyle", planner.style);
  set("pTotalArea", +totalArea().toFixed(1));
}

/* ============================================================
   3D MODEL — Three.js
   ============================================================ */
let three = null; // {scene,camera,renderer,controls,raf}
let arSessionState = null;

function wallColor(type) {
  return { brick: 0xc46a4a, gazoblock: 0xd9d3c6, monolith: 0xb9bdc6 }[type] || 0xc46a4a;
}
function roofColor(type) {
  return { metal: 0xb2532a, soft: 0x55524d, flat: 0xcfc9bd }[type] || 0xb2532a;
}

window.build3D = function () {
  const wrap = document.getElementById("viewer3d");
  if (!wrap || typeof THREE === "undefined") return;

  // eski sahnani tozalash
  if (three && three.raf) cancelAnimationFrame(three.raf);
  wrap.innerHTML = "";

  const W = wrap.clientWidth, H = Math.max(420, Math.round(wrap.clientWidth * 0.6));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeaf1f7);

  const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 2000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  wrap.appendChild(renderer.domElement);

  // yorug'lik
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75);
  sun.position.set(30, 50, 25); sun.castShadow = true; scene.add(sun);

  const house = new THREE.Group();
  scene.add(house);

  const b = bounds();
  const cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2;
  const bw = b.maxX - b.minX, bd = b.maxY - b.minY;
  const fh = planner.floorHeight, th = planner.wallThickness;

  const matWall = new THREE.MeshStandardMaterial({ color: wallColor(planner.wallType), roughness: 0.9 });
  const matWallIn = new THREE.MeshStandardMaterial({ color: 0xf1ece4, roughness: 1 });
  const matFloor = new THREE.MeshStandardMaterial({ color: 0xd8c4a8, roughness: 0.95 });
  const matFloorAlt = new THREE.MeshStandardMaterial({ color: 0xcdb492, roughness: 0.95 });
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x9fd0e8, transparent: true, opacity: 0.55, roughness: 0.2, metalness: 0.1 });
  const matFrame = new THREE.MeshStandardMaterial({ color: 0x8a8a8a });
  const matDoor = new THREE.MeshStandardMaterial({ color: 0x6e4326, roughness: 0.8 });

  // helper: koordinatani markazga nisbatan
  const X = x => x - cx;
  const Z = y => y - cz;

  // --- yer maydoni (hovli) ---
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.max(bw, bd) * 3 + 20, Math.max(bw, bd) * 3 + 20),
    new THREE.MeshStandardMaterial({ color: 0xbcd49a, roughness: 1 })
  );
  ground.name = "buildaiGround";
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true;
  house.add(ground);

  /* Devorni teshiklar bilan quradi.
     Lokal: devor +X bo'ylab 0..len, qalinlik Z bo'yicha, baseY dan boshlanadi. */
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
      m.castShadow = true; m.receiveShadow = true;
      m.position.set(sx + w / 2, yb + h / 2, 0);
      g.add(m);
    };

    const ops = (openings || []).slice().sort((a, c) => a.center - c.center);
    let cursor = 0;
    ops.forEach(o => {
      const half = o.width / 2;
      const s = Math.max(0, o.center - half), e = Math.min(len, o.center + half);
      if (s > cursor) segBox(cursor, s, 0, height);     // teshikgacha to'liq devor
      segBox(s, e, 0, o.sill);                            // teshik ostidagi (deraza tagligi)
      segBox(s, e, o.sill + o.openH, height);            // teshik ustidagi (lintel)
      // shisha yoki eshik
      if (o.type === "window") {
        const glass = new THREE.Mesh(new THREE.BoxGeometry(e - s - 0.06, o.openH - 0.06, 0.05), matGlass);
        glass.position.set((s + e) / 2, o.sill + o.openH / 2, 0); g.add(glass);
        const fr = new THREE.Mesh(new THREE.BoxGeometry(e - s, o.openH, 0.07), matFrame);
        fr.position.set((s + e) / 2, o.sill + o.openH / 2, 0); fr.scale.set(1, 1, 0.6); g.add(fr);
      } else {
        const door = new THREE.Mesh(new THREE.BoxGeometry(e - s - 0.06, o.openH - 0.04, 0.06), matDoor);
        door.position.set((s + e) / 2, o.openH / 2, 0); g.add(door);
      }
      cursor = e;
    });
    if (cursor < len) segBox(cursor, len, 0, height);
    house.add(g);
  }

  // --- xona qirralarini yig'ish (dedup): count 1 = tashqi, count > 1 = ichki ---
  function collectRoomEdges() {
    const map = new Map();
    const addSegment = (x1, y1, x2, y2) => {
      const ax = Math.round(x1 / GRID_M), ay = Math.round(y1 / GRID_M);
      const bx = Math.round(x2 / GRID_M), by = Math.round(y2 / GRID_M);
      const f = (ax < bx || (ax === bx && ay <= by));
      const A = f ? [ax, ay] : [bx, by], B = f ? [bx, by] : [ax, ay];
      const k = A.join(",") + "|" + B.join(",");
      if (map.has(k)) map.get(k).count++;
      else map.set(k, { ax:A[0], ay:A[1], bx:B[0], by:B[1], count:1 });
    };
    const splitEdge = (x1, y1, x2, y2) => {
      const steps = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / GRID_M));
      for (let i = 0; i < steps; i++) {
        const t1 = i / steps, t2 = (i + 1) / steps;
        addSegment(
          x1 + (x2 - x1) * t1,
          y1 + (y2 - y1) * t1,
          x1 + (x2 - x1) * t2,
          y1 + (y2 - y1) * t2
        );
      }
    };
    planner.rooms.forEach(r => {
      const edges = [
        [r.x, r.y, r.x + r.w, r.y],
        [r.x + r.w, r.y, r.x + r.w, r.y + r.l],
        [r.x + r.w, r.y + r.l, r.x, r.y + r.l],
        [r.x, r.y + r.l, r.x, r.y]
      ];
      edges.forEach(([a, c, d, e]) => splitEdge(a, c, d, e));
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
    const merge = source => {
      const out = [];
      source.forEach(g => {
        const spans = g.spans.sort((u, v) => u[0] - v[0]);
        let cur = null;
        spans.forEach(s => {
          if (!cur) cur = s.slice();
          else if (s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1]);
          else { out.push(toEdge(g, cur)); cur = s.slice(); }
        });
        if (cur) out.push(toEdge(g, cur));
      });
      return out;
    };
    const toEdge = (g, span) => {
      if (g.horizontal) return { a: span[0] * GRID_M, c: g.fixed * GRID_M, d: span[1] * GRID_M, e: g.fixed * GRID_M };
      return { a: g.fixed * GRID_M, c: span[0] * GRID_M, d: g.fixed * GRID_M, e: span[1] * GRID_M };
    };
    return {
      external: merge(groups.external),
      interior: merge(groups.interior)
    };
  }

  const roomEdges = collectRoomEdges();
  const frontEdgeKey = (() => {
    const edges = roomEdges.external.slice().sort((u, v) => {
      const uy = Math.max(u.c, u.e), vy = Math.max(v.c, v.e);
      if (Math.abs(vy - uy) > 0.01) return vy - uy;
      return Math.hypot(v.d - v.a, v.e - v.c) - Math.hypot(u.d - u.a, u.e - u.c);
    });
    const e = edges[0];
    return e ? `${e.a},${e.c},${e.d},${e.e}` : "";
  })();

  // --- har qavat uchun quramiz ---
  for (let f = 0; f < planner.floors; f++) {
    const baseY = f * fh;

    // pol plitalari xonalar bo'yicha quriladi, shunda L-shape va notekis planlar aniqroq ko'rinadi
    planner.rooms.forEach((r, idx) => {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.12, r.l), idx % 2 ? matFloorAlt : matFloor);
      slab.position.set(X(r.x + r.w / 2), baseY + 0.06, Z(r.y + r.l / 2));
      slab.receiveShadow = true;
      house.add(slab);
    });

    const win = (len) => len > 2.6
      ? [{ type: "window", center: len / 2, width: 1.5, sill: 1.0, openH: 1.3 }]
      : [];

    roomEdges.external.forEach(o => {
      const len = Math.hypot(o.d - o.a, o.e - o.c);
      const key = `${o.a},${o.c},${o.d},${o.e}`;
      const openings = key === frontEdgeKey
        ? (f === 0 ? [{ type: "door", center: len / 2, width: 1.1, sill: 0, openH: 2.1 }] : win(len))
        : win(len);
      addWall(o.a, o.c, o.d, o.e, baseY, fh, th, matWall, openings);
    });

    // ichki devorlar (eshik bilan)
    roomEdges.interior.forEach(o => {
      const len = Math.hypot(o.d - o.a, o.e - o.c);
      const opening = len > 1.6 ? [{ type: "door", center: len / 2, width: 0.9, sill: 0, openH: 2.0 }] : [];
      addWall(o.a, o.c, o.d, o.e, baseY, fh, 0.12, matWallIn, opening);
    });
  }

  // --- TOM ---
  const topY = planner.floors * fh;
  if (planner.roofType === "flat") {
    const r = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.4, 0.3, bd + 0.4),
      new THREE.MeshStandardMaterial({ color: roofColor("flat"), roughness: 1 }));
    r.position.set(X(cx), topY + 0.15, Z(cz)); r.castShadow = true; house.add(r);
    // parapet
    const par = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.4, 0.4, bd + 0.4),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d6, transparent: true, opacity: 0.0 }));
    par.position.set(X(cx), topY + 0.45, Z(cz)); house.add(par);
  } else {
    // ikki yonli (gable) tom — uzunroq o'q bo'ylab
    const along = bw >= bd ? "x" : "z";
    const span = along === "x" ? bd : bw;     // qiyalik eni
    const ridge = along === "x" ? bw : bd;    // tepa uzunligi
    const rh = Math.max(1.4, span * 0.4);     // tom balandligi
    const half = span / 2 + 0.4;

    const shape = new THREE.Shape();
    shape.moveTo(-half, 0); shape.lineTo(half, 0); shape.lineTo(0, rh); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: ridge + 0.8, bevelEnabled: false });
    geo.translate(0, 0, -(ridge + 0.8) / 2);
    const roof = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: roofColor(planner.roofType), roughness: 0.7 }));
    roof.castShadow = true;
    roof.position.set(X(cx), topY, Z(cz));
    if (along === "x") roof.rotation.y = Math.PI / 2;
    house.add(roof);
  }

  // --- kamera & controls ---
  const span = Math.max(bw, bd, topY) ;
  camera.position.set(span * 1.4, span * 1.2, span * 1.7);
  camera.lookAt(0, topY / 2, 0);

  let controls = null;
  if (THREE.OrbitControls) {
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, topY / 2, 0);
    controls.maxPolarAngle = Math.PI / 2.05;
  }

  let auto = true;
  renderer.domElement.addEventListener("pointerdown", () => { auto = false; });

  function loop() {
    three.raf = requestAnimationFrame(loop);
    if (auto) house.rotation.y += 0.0035;
    if (controls) controls.update();
    renderer.render(scene, camera);
  }
  three = { scene, camera, renderer, controls, raf: null };
  window.__buildaiHouseTemplate = house.clone(true);
  window.__buildaiHouseTemplate.children
    .filter(child => child.name === "buildaiGround")
    .forEach(child => window.__buildaiHouseTemplate.remove(child));
  window.__buildaiHouseMeta = { width: bw, depth: bd, height: topY };
  loop();

  // info paneli
  const info = document.getElementById("model3dInfo");
  if (info) {
    info.innerHTML =
      `<b>${Math.round(totalArea())} m²</b> umumiy · <b>${planner.floors}</b> qavat · <b>${planner.rooms.length}</b> xona<br>` +
      `Devor: ${({brick:"Pishiq g'isht",gazoblock:"Gazoblok",monolith:"Monolit"})[planner.wallType]} · ` +
      `Tom: ${({metal:"Metallocherepitsa",soft:"Yumshoq",flat:"Yassi"})[planner.roofType]} · ` +
      `Balandlik: ${planner.floorHeight} m`;
  }
};

window.startHouseAR = async function () {
  const status = document.getElementById("arStatus");
  const setStatus = msg => {
    if (!status) return;
    status.classList.remove("hidden");
    status.textContent = msg;
  };

  if (typeof THREE === "undefined") {
    setStatus("Three.js yuklanmagan. Internet/CDN ulanishini tekshiring.");
    return;
  }
  if (!navigator.xr) {
    setStatus("Bu brauzer WebXR AR ni qo‘llamaydi. Android Chrome yoki ARCore qo‘llaydigan qurilmada sinab ko‘ring.");
    return;
  }

  let supported = false;
  try {
    supported = await navigator.xr.isSessionSupported("immersive-ar");
  } catch (e) {}
  if (!supported) {
    setStatus("Bu qurilmada immersive AR topilmadi. iPhone uchun keyingi bosqichda GLB/USDZ model-viewer fallback kerak bo‘ladi.");
    return;
  }

  if (!window.__buildaiHouseTemplate) {
    window.build3D();
  }
  if (!window.__buildaiHouseTemplate) {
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
  close.style.cssText = "position:absolute;top:16px;right:16px;z-index:2;border:0;border-radius:14px;padding:12px 16px;background:#fff;color:#ff7a00;font-weight:900";
  overlay.appendChild(close);

  const hint = document.createElement("div");
  hint.textContent = "Telefonni sekin harakatlantiring. Sirt belgisi chiqqanda ekranga bosing.";
  hint.style.cssText = "position:absolute;left:16px;right:16px;bottom:22px;z-index:2;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.9);color:#27180a;font-weight:800;text-align:center";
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
  const model = window.__buildaiHouseTemplate.clone(true);
  model.visible = false;
  model.scale.setScalar(arScale);
  scene.add(model);

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.22, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff7a00 })
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const controller = renderer.xr.getController(0);
  controller.addEventListener("select", () => {
    if (!reticle.visible) return;
    model.position.setFromMatrixPosition(reticle.matrix);
    model.visible = true;
    hint.textContent = "Model joylashtirildi. Telefonni aylantirib real muhitda ko‘ring.";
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
  } catch (e) {
    renderer.dispose();
    overlay.remove();
    setStatus("AR sessiyani ochib bo‘lmadi. Kamera ruxsati, HTTPS/localhost va qurilma ARCore qo‘llashini tekshiring.");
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
  } catch (e) {
    session.end();
    setStatus("AR reference space ochilmadi. Brauzer WebXR hit-testni to‘liq qo‘llamasligi mumkin.");
    return;
  }

  function onResize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener("resize", onResize);
  session.addEventListener("end", () => window.removeEventListener("resize", onResize));

  renderer.setAnimationLoop((timestamp, frame) => {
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

/* ============================================================
   Sahifa ochilganda ishga tushirish
   ============================================================ */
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
  // planner allaqachon ochiq bo'lsa
  if (document.getElementById("page-planner")?.classList.contains("active")) {
    window.onPageOpen("planner");
  }
});
