(function () {
  const MAPGL_URLS = [
    "https://mapgl.2gis.com/api/js/v1",
    "https://mapgl.2gis.com/api/js"
  ];

  let mapConfig = null;
  let sdkPromise = null;
  let mapInstance = null;
  let markerObjects = [];
  let houseMarker = null;
  let houseCoords = null; // { lat, lng }
  let activeMode = "marketplace"; // "marketplace" | "boq"
  let activeKindFilter = "all"; // "all" | "product" | "rental" | "service" | "boq_only"
  let isNightTheme = false;
  let isPlacingHousePin = false;
  let selectedListingId = "";

  function esc(v) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(v);
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    }[ch]));
  }

  function el(id) {
    return document.getElementById(id);
  }

  function toast(msg, ok = true) {
    if (typeof window.showToast === "function") window.showToast(msg, ok);
  }

  function compactPrice(price) {
    const n = Number(price) || 0;
    if (n <= 0) return "Kelishiladi";
    if (n >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1)}M`;
    if (n >= 1000) return `${Math.round(n / 1000)}k`;
    return String(n);
  }

  function haversineKm(a, b) {
    if (!a || !b) return null;
    const lat1 = Number(a.lat);
    const lng1 = Number(a.lng);
    const lat2 = Number(b.lat);
    const lng2 = Number(b.lng);
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const s = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return Number((2 * R * Math.asin(Math.sqrt(s))).toFixed(1));
  }

  async function ensureMapConfig() {
    if (mapConfig) return mapConfig;
    const res = await fetch("/api/map/config", { credentials: "same-origin" });
    mapConfig = await res.json();
    return mapConfig;
  }

  function loadMapGlSdk() {
    if (window.mapgl) return Promise.resolve(window.mapgl);
    if (sdkPromise) return sdkPromise;
    sdkPromise = (async () => {
      for (const src of MAPGL_URLS) {
        try {
          await new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.async = true;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
          });
          if (window.mapgl) return window.mapgl;
        } catch (_e) {}
      }
      throw new Error("2GIS MapGL SDK yuklanmadi");
    })();
    return sdkPromise;
  }

  function kindShortBadge(item) {
    if (item.listingKind === "service") return "👷";
    if (item.listingKind === "rental") return "🚜";
    return "🧱";
  }

  function shortLabel(item) {
    const raw = String(item.itemName || item.title || "Taklif").trim();
    return raw.length > 14 ? `${raw.slice(0, 13)}…` : raw;
  }

  function buildBoqMatchMap(plan) {
    const materials = Array.isArray(plan?.materials) ? plan.materials : [];
    const tools = Array.isArray(plan?.tools) ? plan.tools : [];
    return { materials, tools };
  }

  function matchListingAgainstBoq(item, boqInfo) {
    if (!boqInfo || (!boqInfo.materials.length && !boqInfo.tools.length)) return null;
    const catalogKey = String(item.catalogKey || "").toLowerCase();
    const titleLower = `${item.title || ""} ${item.itemName || ""}`.toLowerCase();

    for (const mat of boqInfo.materials) {
      const mKey = String(mat.catalogKey || "").toLowerCase();
      const mName = String(mat.name || "").toLowerCase();
      const matched = (catalogKey && mKey && catalogKey === mKey) ||
        (mName && (titleLower.includes(mName.split(" ")[0]) || mName.includes(titleLower.split(" ")[0])));
      if (matched) {
        const qty = Number(mat.qty || mat.packQty || 0);
        const unitPrice = Number(item.price) || 0;
        return {
          boqName: mat.name,
          boqQty: qty,
          boqUnit: mat.unit || item.unit,
          estimatedTotal: qty > 0 && unitPrice > 0 ? Math.round(qty * unitPrice) : 0
        };
      }
    }

    if (item.listingKind === "rental") {
      for (const tool of boqInfo.tools) {
        const tName = String(tool.name || "").toLowerCase();
        if (tName && (titleLower.includes(tName.split(" ")[0]) || tName.includes(titleLower.split(" ")[0]))) {
          const days = Number(tool.days || 1);
          const unitPrice = Number(item.price) || 0;
          return {
            boqName: tool.name,
            boqQty: days,
            boqUnit: "kun",
            estimatedTotal: days > 0 && unitPrice > 0 ? Math.round(days * unitPrice) : 0
          };
        }
      }
    }

    return null;
  }

  function enrichMapItems() {
    const state = typeof window.getImoraMapBridgeState === "function"
      ? window.getImoraMapBridgeState()
      : { listings: [], plan: null, city: "Toshkent" };
    const boqInfo = buildBoqMatchMap(state.plan);
    const items = (state.listings || []).map(item => {
      const boqMatch = matchListingAgainstBoq(item, boqInfo);
      const distanceKm = houseCoords ? haversineKm(houseCoords, { lat: item.lat, lng: item.lng }) : null;
      return { ...item, boqMatch, distanceKm };
    });

    const filtered = items.filter(it => {
      if (activeKindFilter === "product") return it.listingKind === "product";
      if (activeKindFilter === "rental") return it.listingKind === "rental";
      if (activeKindFilter === "service") return it.listingKind === "service";
      if (activeKindFilter === "boq_only") return Boolean(it.boqMatch);
      return true;
    });

    filtered.sort((a, b) => {
      if (activeMode === "boq") {
        const ab = a.boqMatch ? 1 : 0;
        const bb = b.boqMatch ? 1 : 0;
        if (ab !== bb) return bb - ab;
      }
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      return 0;
    });

    return { filtered, allCount: items.length, state };
  }

  function clearMapMarkers() {
    markerObjects.forEach(m => {
      try { m.destroy(); } catch (_e) {}
    });
    markerObjects = [];
    if (houseMarker) {
      try { houseMarker.destroy(); } catch (_e) {}
      houseMarker = null;
    }
  }

  function renderMapBoqBanner(state, filtered) {
    const box = el("mapBoqSummaryBanner");
    if (!box) return;
    if (activeMode !== "boq") {
      box.classList.add("hidden");
      return;
    }
    const plan = state.plan;
    const boqMatchedCount = filtered.filter(i => i.boqMatch).length;
    box.classList.remove("hidden");
    box.innerHTML = plan?.project
      ? `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">
          <span><b>🏠 Faol loyiha Bill of Quantities:</b> ${Math.round(Number(plan.project.area || 0) * Number(plan.project.floors || 1))} m² (${esc(plan.project.city || "Toshkent")}) · Mos takliflar: <b>${boqMatchedCount}</b> ta</span>
          <small style="color:var(--muted)">To‘q sariq markerlar — loyihangizga mos material/texnikalar. Masofa tanlangan uy nuqtasidan hisoblanadi.</small>
        </div>`
      : `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">
          <span><b>🏠 Uy + Bill of Quantities rejimi:</b> Xaritada uy nuqtasini belgilang va eng yaqin do‘konlarni ko‘ring.</span>
          <button type="button" class="btn ghost small" onclick="openPage('planner')">📐 Loyiha smetasini tuzish</button>
        </div>`;
  }

  function renderBottomCard(item) {
    const card = el("mapBottomCard");
    if (!card) return;
    if (!item) {
      card.classList.add("hidden");
      card.innerHTML = "";
      return;
    }
    const priceText = Number(item.price) > 0
      ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${esc(item.unit || "dona")}`
      : "Kelishiladi";
    const distBadge = item.distanceKm !== null
      ? `<span class="badge">📍 ${item.distanceKm} km</span>`
      : "";
    const boqHtml = item.boqMatch
      ? `<p style="margin:6px 0 0;font-size:12.5px;color:#b45309;font-weight:700">🎯 Bill of Quantities: ${esc(item.boqMatch.boqName)} (${item.boqMatch.boqQty} ${esc(item.boqMatch.boqUnit)})${item.boqMatch.estimatedTotal ? ` ≈ ${item.boqMatch.estimatedTotal.toLocaleString("uz-UZ")} so‘m` : ""}</p>`
      : "";

    card.classList.remove("hidden");
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px">
            <span class="badge">${kindShortBadge(item)} ${esc(item.typeLabel || "E’lon")}</span>
            ${distBadge}
            <span style="font-size:12px;color:var(--muted)">${esc(item.city)}${item.address ? ` · ${esc(item.address)}` : ""}</span>
          </div>
          <h4 style="margin:2px 0;font-size:16px">${esc(item.title)} — <span style="color:#d48024">${priceText}</span></h4>
          <p style="margin:2px 0;font-size:13px;color:var(--muted)">Hamkor: <b>${esc(item.business)}</b> · Tel: <b>${esc(item.phone || "+998 •• ••• •• ••")}</b></p>
          ${boqHtml}
        </div>
        <button type="button" class="sideCloseBtn" style="display:inline-flex" onclick="closeMapBottomCard()">✕</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
        <button type="button" class="btn small" onclick="openMarketplaceDetailModal('${esc(item.id)}')">Batafsil</button>
        <button type="button" class="btn ghost small" onclick="orderListing('${esc(item.id)}')">Buyurtma / Aloqa</button>
      </div>
    `;
  }

  function renderSideList(items) {
    const listBox = el("mapSideList");
    const countEl = el("mapSideCount");
    if (countEl) countEl.textContent = `${items.length} ta`;
    if (!listBox) return;

    if (!items.length) {
      listBox.innerHTML = `<div class="itemCard"><p style="margin:0;color:var(--muted)">Tanlangan filtr bo‘yicha xaritada tasdiqlangan e’lon topilmadi.</p></div>`;
      return;
    }

    listBox.innerHTML = items.map(item => {
      const activeCls = String(item.id) === String(selectedListingId) ? "border:1.5px solid #d48024;" : "";
      const priceText = Number(item.price) > 0
        ? `${Number(item.price).toLocaleString("uz-UZ")} so‘m / ${esc(item.unit)}`
        : "Kelishiladi";
      return `
        <div class="itemCard" style="padding:12px;cursor:pointer;${activeCls}" onclick="focusMapListing('${esc(item.id)}')">
          <div style="display:flex;justify-content:space-between;gap:6px;align-items:center">
            <span class="badge">${kindShortBadge(item)} ${esc(item.typeLabel || "E’lon")}</span>
            ${item.distanceKm !== null ? `<b style="font-size:12px;color:#0f766e">📍 ${item.distanceKm} km</b>` : ""}
          </div>
          <h4 style="margin:6px 0 3px;font-size:14.5px">${esc(item.title)}</h4>
          <p style="margin:0;font-size:12.5px;color:var(--muted)">${esc(item.business)} · ${esc(item.city)}</p>
          <p style="margin:4px 0 0;font-size:13px;font-weight:800;color:#11182b">${priceText}</p>
          ${item.boqMatch ? `<small style="display:block;margin-top:4px;color:#b45309;font-weight:700">⭐ BOQ mos: ${item.boqMatch.boqQty} ${esc(item.boqMatch.boqUnit)}</small>` : ""}
        </div>
      `;
    }).join("");
  }

  function renderMapMarkers(items) {
    if (!mapInstance || !window.mapgl) return;
    clearMapMarkers();

    if (houseCoords) {
      houseMarker = new window.mapgl.HtmlMarker(mapInstance, {
        coordinates: [houseCoords.lng, houseCoords.lat],
        html: `<div class="imoraHousePin">🏠 Qurilish joyi</div>`
      });
    }

    items.forEach(item => {
      const lng = Number(item.lng);
      const lat = Number(item.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
      const isBoq = Boolean(item.boqMatch);
      const isSelected = String(item.id) === String(selectedListingId);
      const pillText = item.distanceKm !== null && isBoq
        ? `⭐ ${item.distanceKm} km · ${compactPrice(item.price)}`
        : `${kindShortBadge(item)} ${shortLabel(item)} · ${compactPrice(item.price)}`;

      const marker = new window.mapgl.HtmlMarker(mapInstance, {
        coordinates: [lng, lat],
        html: `<button type="button" class="imoraMapPill ${isBoq ? "boqMatch" : ""} ${isSelected ? "active" : ""}">${esc(pillText)}</button>`
      });
      const contentEl = marker.getContent?.();
      if (contentEl) {
        contentEl.addEventListener("click", e => {
          e.stopPropagation();
          selectedListingId = String(item.id);
          renderBottomCard(item);
          renderSideList(items);
          mapInstance.setCenter([lng, lat], { animate: true });
        });
      }
      markerObjects.push(marker);
    });
  }

  function refreshMapView() {
    const { filtered, state } = enrichMapItems();
    renderMapBoqBanner(state, filtered);
    renderSideList(filtered);
    renderMapMarkers(filtered);
    const selected = filtered.find(i => String(i.id) === String(selectedListingId));
    if (selected) renderBottomCard(selected);
  }

  window.initAndRender2GisMap = async function initAndRender2GisMap() {
    if (window.__imoraRequestedMapMode) {
      activeMode = window.__imoraRequestedMapMode;
      window.__imoraRequestedMapMode = "";
    }
    el("mapModeAllBtn")?.classList.toggle("active", activeMode !== "boq");
    el("mapModeBoqBtn")?.classList.toggle("active", activeMode === "boq");

    const { filtered, state } = enrichMapItems();
    const cfg = await ensureMapConfig();
    const cityName = state.plan?.project?.city || state.city || "Toshkent";
    const citySelect = el("mapCityJump");
    if (citySelect && cfg.cityCenters?.[cityName]) {
      citySelect.value = cityName;
    }

    if (activeMode === "boq" && !houseCoords && cfg.cityCenters?.[cityName]) {
      houseCoords = { ...cfg.cityCenters[cityName] };
    }

    const centerObj = houseCoords ||
      (filtered[0] ? { lat: filtered[0].lat, lng: filtered[0].lng } : null) ||
      cfg.cityCenters?.[cityName] ||
      { lat: 41.2995, lng: 69.2401 };

    const container = el("imora2gisMap");
    const fallbackEl = el("mapFallbackOverlay");
    if (!container) return;

    try {
      const mapgl = await loadMapGlSdk();
      fallbackEl?.classList.add("hidden");
      if (!mapInstance) {
        mapInstance = new mapgl.Map("imora2gisMap", {
          center: [Number(centerObj.lng), Number(centerObj.lat)],
          zoom: 12,
          key: cfg.apiKey
        });
        mapInstance.on("click", ev => {
          if (isPlacingHousePin && Array.isArray(ev?.lngLat)) {
            houseCoords = {
              lng: Number(ev.lngLat[0].toFixed(6)),
              lat: Number(ev.lngLat[1].toFixed(6))
            };
            isPlacingHousePin = false;
            activeMode = "boq";
            el("mapPinHintBanner")?.classList.add("hidden");
            el("mapModeAllBtn")?.classList.remove("active");
            el("mapModeBoqBtn")?.classList.add("active");
            refreshMapView();
            toast("🏠 Qurilish joyi xaritada belgilandi! Masofalar hisoblandi.");
            return;
          }
          selectedListingId = "";
          renderBottomCard(null);
        });
      } else {
        setTimeout(() => {
          try { mapInstance.invalidateSize(); } catch (_e) {}
        }, 80);
      }
    } catch (err) {
      if (fallbackEl) {
        fallbackEl.classList.remove("hidden");
        fallbackEl.innerHTML = `<p><b>2GIS xaritasi yuklanmadi:</b> ${esc(err.message || "Tarmoq cheklovi")}</p><p style="color:var(--muted)">O‘ng tarafdagi do‘kon va texnika ro‘yxatidan foydalanishingiz mumkin.</p>`;
      }
    }

    refreshMapView();
  };

  window.setMapMode = function setMapMode(mode = "marketplace") {
    activeMode = mode === "boq" ? "boq" : "marketplace";
    el("mapModeAllBtn")?.classList.toggle("active", activeMode !== "boq");
    el("mapModeBoqBtn")?.classList.toggle("active", activeMode === "boq");
    if (activeMode === "boq" && !houseCoords && mapConfig?.cityCenters) {
      const city = el("mapCityJump")?.value || "Toshkent";
      if (mapConfig.cityCenters[city]) houseCoords = { ...mapConfig.cityCenters[city] };
    }
    refreshMapView();
  };

  window.setMapKindFilter = function setMapKindFilter(kind = "all") {
    activeKindFilter = kind;
    document.querySelectorAll("#mapKindChips [data-mapkind]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.mapkind === kind);
    });
    if (kind === "boq_only") activeMode = "boq";
    el("mapModeAllBtn")?.classList.toggle("active", activeMode !== "boq");
    el("mapModeBoqBtn")?.classList.toggle("active", activeMode === "boq");
    refreshMapView();
  };

  window.jumpMapToCity = function jumpMapToCity(city) {
    const center = mapConfig?.cityCenters?.[city];
    if (center && mapInstance) {
      mapInstance.setCenter([center.lng, center.lat], { animate: true });
      mapInstance.setZoom(12);
    }
  };

  window.toggleHousePinPlacement = function toggleHousePinPlacement(forceVal) {
    isPlacingHousePin = typeof forceVal === "boolean" ? forceVal : !isPlacingHousePin;
    el("mapPinHintBanner")?.classList.toggle("hidden", !isPlacingHousePin);
    if (isPlacingHousePin) {
      toast("Xaritadan uy qurilayotgan joy ustiga bosing.");
    }
  };

  window.locateUserOnMap = function locateUserOnMap() {
    if (!navigator.geolocation) {
      toast("Brauzer geolokatsiyani qo‘llamaydi.", false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        houseCoords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6))
        };
        activeMode = "boq";
        el("mapModeAllBtn")?.classList.remove("active");
        el("mapModeBoqBtn")?.classList.add("active");
        if (mapInstance) {
          mapInstance.setCenter([houseCoords.lng, houseCoords.lat], { animate: true });
          mapInstance.setZoom(13);
        }
        refreshMapView();
        toast("📡 Joriy joylashuvingiz qurilish nuqtasi sifatida belgilandi.");
      },
      () => toast("Joylashuvga ruxsat berilmadi.", false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  window.toggleMapTheme = function toggleMapTheme() {
    isNightTheme = !isNightTheme;
    el("imora2gisMap")?.classList.toggle("mapNightMode", isNightTheme);
    const btn = el("mapThemeToggleBtn");
    if (btn) btn.textContent = isNightTheme ? "☀️ Yorug‘ xarita" : "🌙 Tungi xarita";
  };

  window.focusMapListing = function focusMapListing(id) {
    const { filtered } = enrichMapItems();
    const item = filtered.find(x => String(x.id) === String(id));
    if (!item) return;
    selectedListingId = String(item.id);
    if (mapInstance && Number.isFinite(Number(item.lng)) && Number.isFinite(Number(item.lat))) {
      mapInstance.setCenter([Number(item.lng), Number(item.lat)], { animate: true });
      mapInstance.setZoom(14);
    }
    renderBottomCard(item);
    renderSideList(filtered);
    renderMapMarkers(filtered);
  };

  window.closeMapBottomCard = function closeMapBottomCard() {
    selectedListingId = "";
    renderBottomCard(null);
  };

  window.useCurrentCoordsForListing = function useCurrentCoordsForListing() {
    if (!navigator.geolocation) {
      toast("Brauzer geolokatsiyani qo‘llamaydi.", false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        if (el("listingLat")) el("listingLat").value = pos.coords.latitude.toFixed(6);
        if (el("listingLng")) el("listingLng").value = pos.coords.longitude.toFixed(6);
        toast("📍 GPS koordinata formaga qo‘yildi.");
      },
      () => toast("Joylashuv olinmadi, qo‘lda kiriting yoki shaharni tanlang.", false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };
})();
