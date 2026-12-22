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
  let houseCoords = null;
  let activeView = "list"; // "list" | "split" | "map"
  let boqFocusEnabled = false;
  let isNightTheme = false;
  let isPlacingHousePin = false;
  let selectedListingId = "";
  let latestItems = [];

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

  function matchListingAgainstBoq(item, plan) {
    const materials = Array.isArray(plan?.materials) ? plan.materials : [];
    const tools = Array.isArray(plan?.tools) ? plan.tools : [];
    if (!materials.length && !tools.length) return null;

    const catalogKey = String(item.catalogKey || "").toLowerCase();
    const titleLower = `${item.title || ""} ${item.itemName || ""}`.toLowerCase();

    for (const mat of materials) {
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
      for (const tool of tools) {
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

  function enrichItems(itemsInput) {
    const state = typeof window.getImoraMapBridgeState === "function"
      ? window.getImoraMapBridgeState()
      : { listings: [], plan: null, city: "Toshkent" };
    const sourceList = Array.isArray(itemsInput) ? itemsInput : (latestItems.length ? latestItems : state.listings || []);
    const enriched = sourceList.map(item => ({
      ...item,
      boqMatch: matchListingAgainstBoq(item, state.plan),
      distanceKm: houseCoords ? haversineKm(houseCoords, { lat: item.lat, lng: item.lng }) : null
    }));

    const displayed = boqFocusEnabled
      ? enriched.filter(i => i.boqMatch || enriched.every(x => !x.boqMatch))
      : enriched;

    displayed.sort((a, b) => {
      if (boqFocusEnabled) {
        const diff = (b.boqMatch ? 1 : 0) - (a.boqMatch ? 1 : 0);
        if (diff !== 0) return diff;
      }
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      return 0;
    });

    return { items: displayed, state };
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

  function renderBoqHintBanner(state, items) {
    const box = el("mapBoqSummaryBanner");
    if (!box) return;
    if (!boqFocusEnabled && !houseCoords) {
      box.classList.add("hidden");
      return;
    }
    const plan = state.plan;
    const matched = items.filter(i => i.boqMatch).length;
    box.classList.remove("hidden");
    box.innerHTML = plan?.project
      ? `<b>🏠 Uyim + Bill of Quantities:</b> ${Math.round(Number(plan.project.area || 0) * Number(plan.project.floors || 1))} m² (${esc(plan.project.city || "Toshkent")}) · Smetaga mos: <b>${matched} ta</b> e’lon.${houseCoords ? " Masofalar belgilangan uy nuqtasidan hisoblandi." : ""}`
      : `<b>📍 Uy joyi belgilandi:</b> Barcha markerlarda uyingizdan bo‘lgan masofa (km) ko‘rsatildi.`;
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
    const distBadge = item.distanceKm !== null ? `<span class="badge">📍 ${item.distanceKm} km</span>` : "";
    const boqHtml = item.boqMatch
      ? `<p style="margin:4px 0 0;font-size:12px;color:#b45309;font-weight:700">🎯 BOQ: ${esc(item.boqMatch.boqName)} (${item.boqMatch.boqQty} ${esc(item.boqMatch.boqUnit)})${item.boqMatch.estimatedTotal ? ` ≈ ${item.boqMatch.estimatedTotal.toLocaleString("uz-UZ")} so‘m` : ""}</p>`
      : "";

    card.classList.remove("hidden");
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:3px">
            <span class="badge">${kindShortBadge(item)} ${esc(item.typeLabel || "E’lon")}</span>
            ${distBadge}
            <span style="font-size:12px;color:var(--muted)">${esc(item.city)}${item.address ? ` · ${esc(item.address)}` : ""}</span>
          </div>
          <h4 style="margin:2px 0;font-size:15px">${esc(item.title)} — <span style="color:#d48024">${priceText}</span></h4>
          <p style="margin:0;font-size:12.5px;color:var(--muted)">Hamkor: <b>${esc(item.business)}</b> · Tel: <b>${esc(item.phone || "+998 •• ••• •• ••")}</b></p>
          ${boqHtml}
        </div>
        <button type="button" class="sideCloseBtn" style="display:inline-flex" onclick="closeMapBottomCard()">✕</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">
        <button type="button" class="btn small" onclick="openMarketplaceDetailModal('${esc(item.id)}')">Batafsil</button>
        <button type="button" class="btn ghost small" onclick="orderListing('${esc(item.id)}')">Buyurtma / Aloqa</button>
      </div>
    `;
  }

  function renderMarkers(items) {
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
      const pillText = item.distanceKm !== null
        ? `${isBoq ? "⭐" : kindShortBadge(item)} ${item.distanceKm} km · ${compactPrice(item.price)}`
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
          renderMarkers(items);
          mapInstance.setCenter([lng, lat], { animate: true });
        });
      }
      markerObjects.push(marker);
    });
  }

  async function ensureAndRenderMap(itemsInput) {
    if (activeView === "list") return;
    const pane = el("mpMapPane");
    const container = el("imora2gisMap");
    const fallbackEl = el("mapFallbackOverlay");
    if (!pane || !container) return;

    pane.classList.remove("hidden");
    const { items, state } = enrichItems(itemsInput);
    renderBoqHintBanner(state, items);

    const cfg = await ensureMapConfig();
    const cityName = state.plan?.project?.city || state.city || "Toshkent";
    if (boqFocusEnabled && !houseCoords && cfg.cityCenters?.[cityName]) {
      houseCoords = { ...cfg.cityCenters[cityName] };
    }

    const first = items.find(i => Number.isFinite(Number(i.lng)) && Number.isFinite(Number(i.lat)));
    const centerObj = first
      ? { lat: first.lat, lng: first.lng }
      : (houseCoords || cfg.cityCenters?.[cityName] || { lat: 41.2995, lng: 69.2401 });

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
            boqFocusEnabled = true;
            el("mapPinHintBanner")?.classList.add("hidden");
            el("mapBoqFilterBtn")?.classList.add("active");
            refreshEmbeddedMap();
            toast("🏠 Qurilish joyi belgilandi! Masofalar hisoblandi.");
            return;
          }
          selectedListingId = "";
          renderBottomCard(null);
        });
      } else {
        setTimeout(() => {
          try {
            mapInstance.invalidateSize();
            if (first) mapInstance.setCenter([Number(first.lng), Number(first.lat)], { animate: true });
          } catch (_e) {}
        }, 70);
      }
    } catch (err) {
      if (fallbackEl) {
        fallbackEl.classList.remove("hidden");
        fallbackEl.innerHTML = `<p><b>2GIS xaritasi yuklanmadi:</b> ${esc(err.message || "Tarmoq xatoligi")}</p>`;
      }
    }

    refreshEmbeddedMap();
  }

  function refreshEmbeddedMap() {
    const { items, state } = enrichItems(latestItems);
    renderBoqHintBanner(state, items);
    renderMarkers(items);
    const sel = items.find(i => String(i.id) === String(selectedListingId));
    if (sel) renderBottomCard(sel);
  }

  window.renderEmbeddedMarketplaceMap = function renderEmbeddedMarketplaceMap(filteredItems = []) {
    latestItems = Array.isArray(filteredItems) ? filteredItems : [];
    if (activeView !== "list") {
      ensureAndRenderMap(latestItems);
    }
  };

  window.setMarketplaceView = function setMarketplaceView(view = "list", enableBoq = false) {
    activeView = ["list", "split", "map"].includes(view) ? view : "list";
    if (enableBoq || window.__imoraRequestedBoqFocus) {
      boqFocusEnabled = true;
      window.__imoraRequestedBoqFocus = false;
      el("mapBoqFilterBtn")?.classList.add("active");
    }

    const container = el("mpSplitContainer");
    const pane = el("mpMapPane");
    if (container) container.setAttribute("data-view", activeView);
    pane?.classList.toggle("hidden", activeView === "list");

    document.querySelectorAll("#mpViewSwitch [data-mpview]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.mpview === activeView);
    });

    const fab = el("mpMobileMapFab");
    if (fab) {
      fab.textContent = activeView === "map" ? "📋 Ro‘yxatni ko‘rish" : "🗺️ Xarita";
    }

    if (activeView !== "list") {
      const state = typeof window.getImoraMapBridgeState === "function"
        ? window.getImoraMapBridgeState()
        : { listings: [] };
      if (!latestItems.length && state.listings?.length) latestItems = state.listings;
      ensureAndRenderMap(latestItems);
    }
  };

  window.toggleMobileMarketplaceMap = function toggleMobileMarketplaceMap() {
    window.setMarketplaceView(activeView === "map" ? "list" : "map");
  };

  window.toggleMapBoqHighlight = function toggleMapBoqHighlight() {
    boqFocusEnabled = !boqFocusEnabled;
    el("mapBoqFilterBtn")?.classList.toggle("active", boqFocusEnabled);
    if (boqFocusEnabled && !houseCoords && mapConfig?.cityCenters) {
      const state = typeof window.getImoraMapBridgeState === "function" ? window.getImoraMapBridgeState() : {};
      const city = state.plan?.project?.city || state.city || "Toshkent";
      if (mapConfig.cityCenters[city]) houseCoords = { ...mapConfig.cityCenters[city] };
    }
    refreshEmbeddedMap();
  };

  window.toggleHousePinPlacement = function toggleHousePinPlacement(forceVal) {
    isPlacingHousePin = typeof forceVal === "boolean" ? forceVal : !isPlacingHousePin;
    el("mapPinHintBanner")?.classList.toggle("hidden", !isPlacingHousePin);
    if (isPlacingHousePin) {
      if (activeView === "list") window.setMarketplaceView("split", true);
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
        boqFocusEnabled = true;
        el("mapBoqFilterBtn")?.classList.add("active");
        if (activeView === "list") window.setMarketplaceView("split", true);
        if (mapInstance) {
          mapInstance.setCenter([houseCoords.lng, houseCoords.lat], { animate: true });
          mapInstance.setZoom(13);
        }
        refreshEmbeddedMap();
        toast("📡 Joriy joylashuv belgilandi.");
      },
      () => toast("Joylashuvga ruxsat berilmadi.", false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  window.toggleMapTheme = function toggleMapTheme() {
    isNightTheme = !isNightTheme;
    el("imora2gisMap")?.classList.toggle("mapNightMode", isNightTheme);
    const btn = el("mapThemeToggleBtn");
    if (btn) btn.textContent = isNightTheme ? "☀️ Yorug‘" : "🌙 Tungi";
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
      () => toast("Joylashuv olinmadi, qo‘lda kiriting.", false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };
})();
