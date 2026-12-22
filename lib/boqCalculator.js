function dist2D(x1, y1, x2, y2) {
  return Math.hypot(Number(x2 || 0) - Number(x1 || 0), Number(y2 || 0) - Number(y1 || 0));
}

function polygonArea(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Number(a.x || 0) * Number(b.y || 0) - Number(b.x || 0) * Number(a.y || 0);
  }
  return Math.abs(sum) / 2;
}

function polygonPerimeter(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let len = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    len += dist2D(a.x, a.y, b.x, b.y);
  }
  return len;
}

function pointToSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return dist2D(px, py, x1, y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return dist2D(px, py, x1 + t * dx, y1 + t * dy);
}

export function extractGeometryFromPlan2D(plan2d, fallback = {}) {
  const area = Number(fallback.area || 100);
  const floorsCount = Math.max(1, Number(fallback.floors || 1));
  const roomsCount = Math.max(1, Number(fallback.rooms || 5));

  if (!plan2d || !Array.isArray(plan2d.floors) || !plan2d.floors.length) {
    const totalAreaM2 = +(area * floorsCount).toFixed(1);
    const estExtPerim = +(4 * Math.sqrt(area) * 1.12).toFixed(1);
    const estIntPerim = +(estExtPerim * 0.72).toFixed(1);
    const floorH = 2.95;
    const extGrossM2 = +(estExtPerim * floorsCount * floorH).toFixed(1);
    const intGrossM2 = +(estIntPerim * floorsCount * floorH).toFixed(1);
    const windowsCount = Math.max(6, roomsCount + floorsCount * 2);
    const windowsAreaM2 = +(windowsCount * 1.95).toFixed(1);
    const doorsCount = Math.max(4, roomsCount);
    const wetAreaM2 = +(totalAreaM2 * 0.14).toFixed(1);
    const dryAreaM2 = +(totalAreaM2 - wetAreaM2).toFixed(1);

    return {
      hasPlan2D: false,
      shape: "rectangle",
      floorsCount,
      floorHeightM: floorH,
      footprintAreaM2: +area.toFixed(1),
      totalFloorAreaM2: totalAreaM2,
      floor0ExtWallLenM: estExtPerim,
      floor0IntWallLenM: estIntPerim,
      extWallLenM: +(estExtPerim * floorsCount).toFixed(1),
      intWallLenM: +(estIntPerim * floorsCount).toFixed(1),
      extNetWallAreaM2: +Math.max(12, extGrossM2 - windowsAreaM2 - 3).toFixed(1),
      intNetWallAreaM2: +Math.max(8, intGrossM2 - (doorsCount - 1) * 1.8).toFixed(1),
      windowsCount,
      windowsAreaM2,
      entryDoorsCount: 1,
      doubleDoorsCount: 0,
      interiorDoorsCount: Math.max(3, doorsCount - 1),
      doorsCount,
      lintelCount: windowsCount + doorsCount,
      lintelLengthM: +((windowsCount + doorsCount) * 1.65).toFixed(1),
      wetAreaM2,
      wetWallTileAreaM2: +(Math.sqrt(wetAreaM2) * 4 * 2.5).toFixed(1),
      dryAreaM2,
      dryPerimeterM: +(estExtPerim * floorsCount + estIntPerim * floorsCount * 0.5).toFixed(1),
      outdoorAreaM2: 0,
      roofProjAreaM2: +(area * 1.12).toFixed(1),
      roofPerimeterM: +(estExtPerim * 1.08).toFixed(1),
      pillarsCount: 0,
      stairsCount: floorsCount > 1 ? floorsCount - 1 : 0,
      roomsCount
    };
  }

  let totalFloorAreaM2 = 0;
  let footprintAreaM2 = 0;
  let floor0ExtWallLenM = 0;
  let floor0IntWallLenM = 0;
  let extWallLenM = 0;
  let intWallLenM = 0;
  let extWallGrossM2 = 0;
  let intWallGrossM2 = 0;
  let extOpeningsAreaM2 = 0;
  let intOpeningsAreaM2 = 0;
  let windowsCount = 0;
  let windowsAreaM2 = 0;
  let entryDoorsCount = 0;
  let doubleDoorsCount = 0;
  let interiorDoorsCount = 0;
  let lintelCount = 0;
  let lintelLengthM = 0;
  let wetAreaM2 = 0;
  let wetPerimeterM = 0;
  let dryAreaM2 = 0;
  let dryPerimeterM = 0;
  let outdoorAreaM2 = 0;
  let pillarsCount = 0;
  let stairsCount = 0;
  let totalRooms = 0;
  let roofProjAreaM2 = 0;
  let roofPerimeterM = 0;

  const floorHeightM = Number(plan2d.metadata?.floorHeightM || 2.95);

  plan2d.floors.forEach((floor, fi) => {
    const flPolyArea = polygonArea(floor.footprintPolygon);
    const flRoomArea = (floor.rooms || []).reduce((s, r) => s + Number(r.width || 0) * Number(r.depth || 0), 0);
    const flArea = Number(floor.floorAreaM2 || flPolyArea || flRoomArea || area);
    totalFloorAreaM2 += flArea;
    if (fi === 0) footprintAreaM2 = flPolyArea || flArea;

    const walls = Array.isArray(floor.walls) ? floor.walls : [];
    const extWalls = [];
    const intWalls = [];

    walls.forEach(w => {
      const len = dist2D(w.x1, w.y1, w.x2, w.y2);
      const h = Number(w.heightM || floor.heightM || floorHeightM);
      if (w.kind === "exterior") {
        extWalls.push(w);
        extWallLenM += len;
        extWallGrossM2 += len * h;
        if (fi === 0) floor0ExtWallLenM += len;
      } else {
        intWalls.push(w);
        intWallLenM += len;
        intWallGrossM2 += len * h;
        if (fi === 0) floor0IntWallLenM += len;
      }
    });

    (floor.openings || []).forEach(op => {
      const w = Math.max(0.5, Number(op.widthM || 1.0));
      const h = Math.max(0.6, Number(op.heightM || (op.kind === "window" ? 1.45 : 2.1)));
      const opArea = w * h;
      lintelCount += 1;
      lintelLengthM += w + 0.5;

      let onExterior = op.kind === "window" || op.kind === "entry-door";
      if (op.kind === "double-door" || op.kind === "door") {
        let minExt = Infinity;
        let minInt = Infinity;
        extWalls.forEach(ew => {
          const d = pointToSegDist(op.cx, op.cy, ew.x1, ew.y1, ew.x2, ew.y2);
          if (d < minExt) minExt = d;
        });
        intWalls.forEach(iw => {
          const d = pointToSegDist(op.cx, op.cy, iw.x1, iw.y1, iw.x2, iw.y2);
          if (d < minInt) minInt = d;
        });
        onExterior = minExt < minInt && minExt < 0.45;
      }

      if (onExterior) extOpeningsAreaM2 += opArea;
      else intOpeningsAreaM2 += opArea;

      if (op.kind === "window") {
        windowsCount += 1;
        windowsAreaM2 += opArea;
      } else if (op.kind === "entry-door") {
        entryDoorsCount += 1;
      } else if (op.kind === "double-door") {
        doubleDoorsCount += 1;
      } else {
        interiorDoorsCount += 1;
      }
    });

    (floor.rooms || []).forEach(r => {
      totalRooms += 1;
      const rw = Number(r.width || 0);
      const rd = Number(r.depth || 0);
      const rArea = Array.isArray(r.polygon) && r.polygon.length >= 3 ? polygonArea(r.polygon) : rw * rd;
      const rPerim = Array.isArray(r.polygon) && r.polygon.length >= 3 ? polygonPerimeter(r.polygon) : 2 * (rw + rd);
      if (r.zoneTone === "outdoor") {
        outdoorAreaM2 += rArea;
      } else if (r.zoneTone === "wet") {
        wetAreaM2 += rArea;
        wetPerimeterM += rPerim;
      } else {
        dryAreaM2 += rArea;
        dryPerimeterM += rPerim;
      }
    });

    pillarsCount += Array.isArray(floor.pillars) ? floor.pillars.length : 0;
    stairsCount += Array.isArray(floor.stairs) ? floor.stairs.length : 0;

    if (fi === plan2d.floors.length - 1) {
      const roofPoly = (floor.overhangPolygon && floor.overhangPolygon.length >= 3)
        ? floor.overhangPolygon
        : floor.footprintPolygon;
      roofProjAreaM2 = polygonArea(roofPoly) || flArea * 1.1;
      roofPerimeterM = polygonPerimeter(roofPoly) || Math.sqrt(flArea) * 4.4;
    }
  });

  const doorsCount = entryDoorsCount + doubleDoorsCount + interiorDoorsCount;
  const wetWallTileAreaM2 = Math.max(0, wetPerimeterM * 2.55 - Math.max(1, Math.round(wetAreaM2 / 6)) * 1.7);

  return {
    hasPlan2D: true,
    shape: plan2d.spec?.shape || "l-shape",
    floorsCount: plan2d.floors.length,
    floorHeightM,
    footprintAreaM2: +footprintAreaM2.toFixed(1),
    totalFloorAreaM2: +totalFloorAreaM2.toFixed(1),
    floor0ExtWallLenM: +floor0ExtWallLenM.toFixed(1),
    floor0IntWallLenM: +floor0IntWallLenM.toFixed(1),
    extWallLenM: +extWallLenM.toFixed(1),
    intWallLenM: +intWallLenM.toFixed(1),
    extNetWallAreaM2: +Math.max(10, extWallGrossM2 - extOpeningsAreaM2).toFixed(1),
    intNetWallAreaM2: +Math.max(4, intWallGrossM2 - intOpeningsAreaM2).toFixed(1),
    windowsCount,
    windowsAreaM2: +windowsAreaM2.toFixed(1),
    entryDoorsCount,
    doubleDoorsCount,
    interiorDoorsCount,
    doorsCount,
    lintelCount,
    lintelLengthM: +lintelLengthM.toFixed(1),
    wetAreaM2: +wetAreaM2.toFixed(1),
    wetWallTileAreaM2: +wetWallTileAreaM2.toFixed(1),
    dryAreaM2: +dryAreaM2.toFixed(1),
    dryPerimeterM: +dryPerimeterM.toFixed(1),
    outdoorAreaM2: +outdoorAreaM2.toFixed(1),
    roofProjAreaM2: +roofProjAreaM2.toFixed(1),
    roofPerimeterM: +roofPerimeterM.toFixed(1),
    pillarsCount,
    stairsCount,
    roomsCount: Math.max(1, totalRooms)
  };
}

export function calculateBoqEstimate({
  project,
  plan2d = null,
  engineering = {},
  activePrices,
  wallProfiles,
  foundationProfiles,
  roofProfiles,
  seismicCoef,
  cityCoef
}) {
  const prices = activePrices;
  const g = extractGeometryFromPlan2D(plan2d, project);

  const wallType = project.wallType || "brick";
  const foundationType = project.foundationType || "strip";
  const roofType = project.roofType || "metal";
  const styleCoef = { Modern: 1.06, Minimal: 0.96, Classic: 1.12, Milliy: 1.14 }[project.style] || 1;
  const wall = wallProfiles[wallType] || wallProfiles.brick;
  const foundation = foundationProfiles[foundationType] || foundationProfiles.strip;
  const roof = roofProfiles[roofType] || roofProfiles.metal;
  const seismic = seismicCoef(project.seismicZone);
  const region = cityCoef(project.city);

  const defaultWallThick = wallType === "brick" ? 0.38 : (wallType === "gazoblock" ? 0.30 : 0.25);
  const extThickM = Math.max(0.2, Math.min(0.6, Number(engineering.wallThickness || defaultWallThick)));
  const foundationDepthM = Math.max(0.6, Math.min(2.2, Number(engineering.foundationDepth || 1.0)));
  const slabType = engineering.slabType === "hollow_pk" ? "hollow_pk" : "monolith";
  const roofPitchDeg = roofType === "flat" ? 2 : Math.max(12, Math.min(45, Number(engineering.roofPitch || 28)));

  // 1. Concrete volume (m³) by structural elements + 3% pump/pouring reserve
  const loadBearingLenM = g.floor0ExtWallLenM + g.floor0IntWallLenM * 0.65;
  const stripWidthM = Math.max(0.4, extThickM + 0.06);
  let foundationConcreteM3 = 0;
  if (foundationType === "slab") {
    foundationConcreteM3 = g.footprintAreaM2 * 0.26 + g.floor0ExtWallLenM * 0.4 * 0.35;
  } else if (foundationType === "pile") {
    const pileCount = Math.max(12, Math.ceil(loadBearingLenM / 2.4));
    foundationConcreteM3 = pileCount * (Math.PI * 0.175 * 0.175 * (foundationDepthM + 1.5)) + loadBearingLenM * 0.4 * 0.55;
  } else {
    foundationConcreteM3 = loadBearingLenM * stripWidthM * foundationDepthM;
  }

  const seismicBeltM3 = g.extWallLenM * extThickM * 0.24;
  const lintelsM3 = g.lintelLengthM * extThickM * 0.18;
  const stairsPillarsM3 = g.stairsCount * 1.45 + g.pillarsCount * 0.34;
  const upperSlabAreaM2 = Math.max(0, g.totalFloorAreaM2 - g.footprintAreaM2);
  const slabConcreteM3 = slabType === "monolith"
    ? upperSlabAreaM2 * 0.17 + (roofType === "flat" ? g.footprintAreaM2 * 0.16 : 0)
    : upperSlabAreaM2 * 0.035; // tie-beams around hollow-core slabs
  const monolithFrameExtra = wallType === "monolith" ? g.totalFloorAreaM2 * 0.08 : 0;

  const netConcreteM3 = foundationConcreteM3 + seismicBeltM3 + lintelsM3 + stairsPillarsM3 + slabConcreteM3 + monolithFrameExtra;
  const concreteQty = Math.ceil(netConcreteM3 * 1.03);
  const concreteMixers = Math.max(1, Math.ceil(concreteQty / 7));

  // 2. Rebar A500C (tonna) + 11.7m cutting bars + 10% overlap waste
  const foundationRebarKg = loadBearingLenM * (foundationType === "slab" ? 18 : 13.5) + (foundationType === "slab" ? g.footprintAreaM2 * 9.5 : 0);
  const beltRebarKg = g.extWallLenM * 6.8 + g.lintelLengthM * 5.2 + g.stairsCount * 125 + g.pillarsCount * 38;
  const slabRebarKg = slabType === "monolith" ? upperSlabAreaM2 * 10.5 : upperSlabAreaM2 * 2.8;
  const monolithRebarKg = wallType === "monolith" ? g.totalFloorAreaM2 * 9.0 : 0;
  const netRebarKg = (foundationRebarKg + beltRebarKg + slabRebarKg + monolithRebarKg) * seismic.structural;
  const rebarWithWasteKg = netRebarKg * 1.10;
  const rebarQty = +(rebarWithWasteKg / 1000).toFixed(2);
  const rebarBars117 = Math.ceil(rebarWithWasteKg / 10.4); // avg 11.7m bar ~10.4kg across Ø12 & Ø8

  // 3. Wall material (brick / gazoblock / monolith infill) + 5% waste + pallets
  let wallQty = 0;
  let wallUnitLabel = wallType === "brick" ? "dona" : "blok";
  let wallPackQty = 0;
  let wallPackLabel = "poddon";
  let masonryMortarM3 = 0;

  if (wallType === "brick") {
    const extBricksPerM2 = extThickM >= 0.45 ? 204 : (extThickM >= 0.34 ? 153 : 102);
    const intBricksPerM2 = 51;
    const netBricks = g.extNetWallAreaM2 * extBricksPerM2 + g.intNetWallAreaM2 * intBricksPerM2;
    wallQty = Math.ceil(netBricks * 1.05);
    wallPackQty = Math.ceil(wallQty / 400);
    wallPackLabel = `${wallPackQty} poddon (400 talik)`;
    masonryMortarM3 = (g.extNetWallAreaM2 * extThickM + g.intNetWallAreaM2 * 0.12) * 0.23;
  } else {
    const wallVolM3 = g.extNetWallAreaM2 * extThickM * (wallType === "monolith" ? 0.78 : 1.0) + g.intNetWallAreaM2 * 0.12;
    const netBlocks = wallVolM3 / 0.036; // 600x300x200mm block
    wallQty = Math.ceil(netBlocks * 1.05);
    wallPackQty = Math.ceil(wallQty / 40);
    wallPackLabel = `${wallPackQty} poddon (40 talik)`;
    masonryMortarM3 = wallVolM3 * 0.04; // thin-bed adhesive equivalent
  }

  // 4. Cement, sand, gravel (site masonry + plaster + screed + blinding)
  const plasterAreaM2 = g.extNetWallAreaM2 * 1.05 + g.intNetWallAreaM2 * 2;
  const screedAreaM2 = g.dryAreaM2 + g.wetAreaM2 + g.outdoorAreaM2;
  const mortarCementKg = masonryMortarM3 * 330;
  const plasterCementKg = plasterAreaM2 * 0.016 * 300;
  const screedCementKg = screedAreaM2 * 0.045 * 280;
  const netCementBags = (mortarCementKg + plasterCementKg + screedCementKg) / 50;
  const cementQty = Math.ceil(netCementBags * 1.05 * seismic.general);

  const sandQty = Math.ceil((masonryMortarM3 * 1.05 + plasterAreaM2 * 0.018 + screedAreaM2 * 0.055 + loadBearingLenM * 0.08) * 1.05);
  const gravelQty = Math.ceil((loadBearingLenM * stripWidthM * 0.12 + g.footprintAreaM2 * 0.08) * foundation.gravel * 1.05);

  // 5. Roof geometry & cutting sheets
  const pitchRad = (roofPitchDeg * Math.PI) / 180;
  const netRoofSlopeM2 = g.roofProjAreaM2 / Math.max(0.65, Math.cos(pitchRad));
  const roofWasteMult = roofType === "flat" ? 1.06 : (g.shape === "l-shape" ? 1.14 : 1.09);
  const roofWastePct = Math.round((roofWasteMult - 1) * 100);
  const roofQty = Math.ceil(netRoofSlopeM2 * roofWasteMult);
  const roofSheets = Math.ceil(roofQty / 4.2); // avg 1.18m x 3.6m sheet

  // 6. Insulation & waterproofing
  const insulationArea = Math.ceil(g.roofProjAreaM2 * 1.06 + g.wetAreaM2 * 1.2 + g.extNetWallAreaM2 * 0.25);
  const insulationPacks = Math.ceil(insulationArea / 5.76);

  // 7. Windows & doors
  const openingsQty = Math.max(4, g.windowsCount + g.doorsCount);
  const windowsAreaFactor = Math.max(0.85, g.windowsAreaM2 / Math.max(1, openingsQty * 1.8));
  const winUnitPrice = Math.round(prices.windows * styleCoef * (0.7 + 0.3 * windowsAreaFactor));

  // 8. Engineering & finishing
  const engQty = Math.round(g.totalFloorAreaM2);
  const cableMeters = Math.round(g.totalFloorAreaM2 * 3.8 * 1.12);
  const pipeMeters = Math.round((g.wetAreaM2 * 6.5 + g.floorsCount * 22) * 1.12);

  const tileTotalM2 = Math.ceil((g.wetAreaM2 + g.wetWallTileAreaM2 + g.outdoorAreaM2) * 1.10);
  const tileBoxes = Math.ceil(tileTotalM2 / 1.44);
  const dryFloorM2 = Math.ceil(g.dryAreaM2 * 1.07);
  const finishQty = Math.round(dryFloorM2 * 0.72 + tileTotalM2 * 0.55 + plasterAreaM2 * 0.22);

  const wallUnitPrice = prices[wallType] || prices.brick;
  const sourceLabel = g.hasPlan2D ? "2D chizma QTO" : "m² norma";

  const list = [
    {
      key: "concrete",
      name: "Beton",
      type: "M250/M300",
      qty: concreteQty,
      unit: "m³",
      unitPrice: prices.concrete,
      stage: "poydevor",
      wastePct: 3,
      packLabel: `${concreteMixers} ta mikser (7 m³)`,
      basis: `${sourceLabel}: ${foundation.label} (${foundationDepthM}m), seysmopoyas, peremichka${slabType === "monolith" ? ", monolit yopma" : ", PK plita"}`
    },
    {
      key: "rebar",
      name: "Armatura",
      type: "A500C (Ø8–Ø16)",
      qty: rebarQty,
      unit: "tonna",
      unitPrice: prices.rebar,
      stage: "poydevor",
      wastePct: 10,
      packLabel: `${rebarBars117} ta xlist (11.7 m)`,
      basis: `${sourceLabel}: poydevor + ${g.extWallLenM} p.m. seysmopoyas + ${seismic.label} (+10% naxlyost)`
    },
    {
      key: "brick",
      name: "Devor materiali",
      type: wall.label,
      qty: wallQty,
      unit: wallUnitLabel,
      unitPrice: wallUnitPrice,
      stage: "karkas",
      wastePct: 5,
      packLabel: wallPackLabel,
      basis: `${sourceLabel}: tashqi ${g.extNetWallAreaM2} m² (${Math.round(extThickM * 100)} sm) + ichki ${g.intNetWallAreaM2} m² (proyomlar ayirildi, +5% zaxira)`
    },
    {
      key: "cement",
      name: "Sement",
      type: "M400/M500",
      qty: cementQty,
      unit: "qop",
      unitPrice: prices.cement,
      stage: "karkas",
      wastePct: 5,
      packLabel: `${cementQty} qop (50 kg)`,
      basis: `${sourceLabel}: terim qorishmasi, ${Math.round(plasterAreaM2)} m² suvoq va ${Math.round(screedAreaM2)} m² styajka`
    },
    {
      key: "sand",
      name: "Qum",
      type: "Yuvilgan qurilish qumi",
      qty: sandQty,
      unit: "m³",
      unitPrice: prices.sand,
      stage: "karkas",
      wastePct: 5,
      packLabel: `${Math.max(1, Math.ceil(sandQty / 10))} ta HOWO/Kamaz`,
      basis: "Terim, suvoq, styajka va asos tayyorlash"
    },
    {
      key: "gravel",
      name: "Shag‘al",
      type: "5-20 fraksiya",
      qty: gravelQty,
      unit: "m³",
      unitPrice: prices.gravel,
      stage: "poydevor",
      wastePct: 5,
      packLabel: `${Math.max(1, Math.ceil(gravelQty / 10))} ta samosval`,
      basis: "Poydevor osti yostiqcha va maydon betoni"
    },
    {
      key: "roof",
      name: "Tom materiali",
      type: roof.label,
      qty: roofQty,
      unit: "m²",
      unitPrice: Math.round(prices.roof * styleCoef * roof.priceCoef),
      stage: "tom",
      wastePct: roofWastePct,
      packLabel: `${roofSheets} ta list · perimetr ${g.roofPerimeterM} m`,
      basis: `${sourceLabel}: proeksiya ${g.roofProjAreaM2} m², qiyalik ${roofPitchDeg}° (+${roofWastePct}% kesim/naxlyost)`
    },
    {
      key: "insulation",
      name: "Issiqlik va gidroizolyatsiya",
      type: "Bazalt plita + membrana",
      qty: insulationArea,
      unit: "m²",
      unitPrice: prices.insulation,
      stage: "tom",
      wastePct: 6,
      packLabel: `${insulationPacks} quti (5.76 m²)`,
      basis: `${sourceLabel}: tom ${g.roofProjAreaM2} m² + nam zona ${g.wetAreaM2} m²`
    },
    {
      key: "windows",
      name: "Deraza / Eshik",
      type: "PVC energotejamkor + kirish",
      qty: openingsQty,
      unit: "ta",
      unitPrice: winUnitPrice,
      stage: "pardoz",
      wastePct: 0,
      packLabel: `${g.windowsCount} deraza (${g.windowsAreaM2} m²) · ${g.doorsCount} eshik`,
      basis: `${sourceLabel}: ${g.windowsCount} ta deraza (${g.windowsAreaM2} m²) + ${g.entryDoorsCount} kirish + ${g.interiorDoorsCount + g.doubleDoorsCount} ichki eshik`
    },
    {
      key: "engineering",
      name: "Elektr va santexnika",
      type: "Kabel, avtomat, truba, isitish",
      qty: engQty,
      unit: "m²",
      unitPrice: Math.round(prices.engineering * region.factor),
      stage: "muhandislik",
      wastePct: 12,
      packLabel: `~${cableMeters} m kabel · ~${pipeMeters} m truba`,
      basis: `${g.roomsCount} ta xona va ${g.wetAreaM2} m² sanuzel nuqtalari (+12% trassa)`
    },
    {
      key: "finishing",
      name: "Ichki pardoz materiallari",
      type: "Suvoq, kafel, laminat, bo‘yoq",
      qty: finishQty,
      unit: "m²",
      unitPrice: Math.round(prices.finishing * styleCoef * region.factor),
      stage: "pardoz",
      wastePct: 8,
      packLabel: `${tileBoxes} quti kafel · ${dryFloorM2} m² pol`,
      basis: `${sourceLabel}: quruq zona ${g.dryAreaM2} m², kafel zona ${tileTotalM2} m² (nam + terassa)`
    }
  ];

  const materials = list.map(x => ({ ...x, total: Math.round(x.qty * x.unitPrice) }));

  const boq = {
    method: g.hasPlan2D ? "plan2d-qto-boq" : "area-boq-fallback",
    methodLabel: g.hasPlan2D
      ? "2D Chizma QTO + Bill of Quantities Raskroy (±5–8% aniqlik)"
      : "Maydon bo‘yicha Bill of Quantities smeta (fallback)",
    geometrySummary: g,
    engineeringParams: {
      wallThicknessM: extThickM,
      foundationDepthM,
      slabType,
      roofPitchDeg
    },
    cuttingAndLogistics: [
      { title: "Beton yetkazish", value: `${concreteMixers} ta mikser`, sub: `${concreteQty} m³ (7 m³ sig‘imli)` },
      { title: "Armatura kesimi", value: `${rebarBars117} ta xlist`, sub: `11.7 m standart · ${rebarQty} t (+10%)` },
      { title: "Devor yuklamasi", value: `${wallPackQty} poddon`, sub: `${wallQty.toLocaleString("uz-UZ")} ${wallUnitLabel} (+5%)` },
      { title: "Tom va vodostok", value: `${roofSheets} ta list`, sub: `${roofQty} m² · tarnov ${g.roofPerimeterM} m` },
      { title: "Kafel va pol", value: `${tileBoxes} quti kafel`, sub: `${tileTotalM2} m² nam/terassa · ${dryFloorM2} m² pol` },
      { title: "Kabel va truba", value: `${cableMeters} m / ${pipeMeters} m`, sub: "Elektr kabeli / suv-isitish (+12%)" }
    ]
  };

  return { materials, boq, geometry: g };
}
