import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import "dotenv/config";
import { hashToken, requireSupabase } from "../lib/supabase.js";

const PORT = 5055;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/marketplace/catalog`);
      if (r.ok) return;
    } catch (_e) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error("Test server did not start within timeout");
}

async function apiJson(path, { method = "GET", token = "", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_e) {
    data = { raw: text };
  }
  return { status: res.status, ok: res.ok, data };
}

async function run() {
  const db = requireSupabase();
  const createdUserIds = [];
  const createdListingIds = [];

  const serverProc = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: String(PORT), VERCEL: "", TELEGRAM_BOT_POLLING: "0", NODE_ENV: "test" },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let serverLogs = "";
  serverProc.stdout.on("data", d => { serverLogs += d.toString(); });
  serverProc.stderr.on("data", d => { serverLogs += d.toString(); });

  try {
    await waitForServer(BASE_URL);

    // 1. Catalog check
    const catRes = await apiJson("/api/marketplace/catalog");
    assert.equal(catRes.status, 200, "Catalog endpoint must return 200");
    const masterCats = catRes.data.categories.filter(c => c.domain === "master");
    const materialCats = catRes.data.categories.filter(c => c.domain === "material");
    const rentalCats = catRes.data.categories.filter(c => c.domain === "rental");
    assert.ok(masterCats.length >= 12, `Expected >=12 master categories, got ${masterCats.length}`);
    assert.ok(materialCats.length >= 10, `Expected >=10 material categories, got ${materialCats.length}`);
    assert.ok(rentalCats.length >= 11, `Expected >=11 rental categories, got ${rentalCats.length}`);
    assert.ok((catRes.data.synonyms || []).length >= 10, "Expected >=10 synonym groups");

    // 1b. 2GIS Map config check
    const mapCfg = await apiJson("/api/map/config");
    assert.equal(mapCfg.status, 200, "Map config endpoint must return 200");
    assert.ok(mapCfg.data.apiKey && mapCfg.data.apiKey.length >= 10, "2GIS API key must be served");
    assert.ok(mapCfg.data.cityCenters?.Toshkent?.lat, "City centers must include Toshkent");

    // 2. Guest Marketplace check (existing Avtokran preserved & phone masked)
    const guestListings = await apiJson("/api/listings?kind=rental&q=%D0%B0%D0%B2%D1%82%D0%BE%D0%BA%D1%80%D0%B0%D0%BD");
    assert.equal(guestListings.status, 200);
    const avtokran = (guestListings.data.listings || []).find(l => Number(l.id) === 2 || /avtokran/i.test(l.title));
    assert.ok(avtokran, "Existing approved Avtokran listing should be discoverable via Russian search");
    assert.equal(avtokran.phoneLocked, true, "Guest should see masked contact");
    assert.ok(guestListings.data.groupedCounts && typeof guestListings.data.groupedCounts.rental === "number");

    // 3. Create ephemeral test users + sessions (partner & admin)
    const nowSuffix = Date.now().toString().slice(-6);
    const expIso = new Date(Date.now() + 3600 * 1000).toISOString();

    const baseTgId = -Number(`99${nowSuffix}`);
    const { data: partnerUser, error: u1Err } = await db
      .from("users")
      .insert({
        telegram_id: baseTgId,
        name: "Test Usta Verify",
        phone: `+998 90 001 ${nowSuffix.slice(0, 2)} ${nowSuffix.slice(2, 4)}`,
        city: "Toshkent",
        role: "customer"
      })
      .select("*")
      .single();
    if (u1Err) throw u1Err;
    createdUserIds.push(partnerUser.id);

    const { data: otherUser, error: u2Err } = await db
      .from("users")
      .insert({
        telegram_id: baseTgId - 1,
        name: "Test Intruder Verify",
        phone: `+998 90 002 ${nowSuffix.slice(0, 2)} ${nowSuffix.slice(2, 4)}`,
        city: "Samarqand",
        role: "customer"
      })
      .select("*")
      .single();
    if (u2Err) throw u2Err;
    createdUserIds.push(otherUser.id);

    const { data: adminUser, error: u3Err } = await db
      .from("users")
      .insert({
        telegram_id: baseTgId - 2,
        name: "Test Admin Verify",
        phone: `+998 90 003 ${nowSuffix.slice(0, 2)} ${nowSuffix.slice(2, 4)}`,
        city: "Toshkent",
        role: "admin"
      })
      .select("*")
      .single();
    if (u3Err) throw u3Err;
    createdUserIds.push(adminUser.id);

    const partnerToken = crypto.randomBytes(24).toString("hex");
    const otherToken = crypto.randomBytes(24).toString("hex");
    const adminToken = crypto.randomBytes(24).toString("hex");
    await db.from("user_sessions").insert([
      { user_id: partnerUser.id, token_hash: hashToken(partnerToken), expires_at: expIso },
      { user_id: otherUser.id, token_hash: hashToken(otherToken), expires_at: expIso },
      { user_id: adminUser.id, token_hash: hashToken(adminToken), expires_at: expIso }
    ]);

    // 4. Role switch + Profile update + Admin escalation guard
    const switchRes = await apiJson("/api/auth/switch-role", {
      method: "POST",
      token: partnerToken,
      body: { role: "provider", partnerType: "master" }
    });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.data.user.role, "provider");
    assert.equal(switchRes.data.user.isAdmin, false, "Partner switch must NEVER grant admin privileges");
    assert.equal(switchRes.data.partnerProfile.partnerType, "master");
    assert.equal(switchRes.data.partnerProfile.masterKind, "solo");

    const profRes = await apiJson("/api/partner/profile", {
      method: "PUT",
      token: partnerToken,
      body: { masterKind: "brigade", teamSize: 5, brigadeName: "Test Brigada", experienceYears: 6 }
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.data.partnerProfile.masterKind, "brigade");
    assert.equal(profRes.data.partnerProfile.teamSize, 5);
    assert.equal(profRes.data.partnerProfile.brigadeName, "Test Brigada");

    const escalateRes = await apiJson("/api/auth/switch-role", {
      method: "POST",
      token: partnerToken,
      body: { role: "admin", isAdmin: true }
    });
    assert.equal(escalateRes.data.user.isAdmin, false, "Sending role=admin must never escalate privileges");

    // 5. Create service listing as pending (must NOT leak to public yet)
    const brickCat = masterCats.find(c => /devor/i.test(c.name)) || masterCats[0];
    const brickItem = (catRes.data.items || []).find(i => i.category_id === brickCat.id && /g‘isht|gisht/i.test(i.name))
      || (catRes.data.items || []).find(i => i.category_id === brickCat.id);

    const createRes = await apiJson("/api/listings", {
      method: "POST",
      token: partnerToken,
      body: {
        listingKind: "service",
        categoryId: brickCat.id,
        itemId: brickItem.id,
        title: "Test Sifatli G‘isht Terish",
        price: 120000,
        unit: "m²",
        city: "Toshkent",
        address: "Chilonzor tumani, Qatortol 12",
        lat: 41.2855,
        lng: 69.2036,
        workAreas: ["Toshkent", "Chilonzor"],
        note: "Tez va toza xizmat",
        submitAction: "pending"
      }
    });
    assert.equal(createRes.status, 201, `Create failed: ${JSON.stringify(createRes.data)}`);
    const newListing = createRes.data.listing;
    assert.equal(newListing.lat, 41.2855);
    assert.equal(newListing.lng, 69.2036);
    assert.equal(newListing.hasExactCoords, true);
    createdListingIds.push(newListing.id);
    assert.equal(newListing.moderationStatus, "pending");

    const publicBeforeApprove = await apiJson("/api/listings?kind=service");
    assert.ok(!(publicBeforeApprove.data.listings || []).some(l => String(l.id) === String(newListing.id)),
      "Pending listing must remain hidden from public Marketplace");

    // Ownership security check
    const hijackRes = await apiJson(`/api/listings/${newListing.id}`, {
      method: "PUT",
      token: otherToken,
      body: { price: 1, submitAction: "pending" }
    });
    assert.equal(hijackRes.status, 403, "Non-owner must get 403 when editing another partner's listing");

    const nonAdminModRes = await apiJson(`/api/admin/listings/${newListing.id}/status`, {
      method: "PATCH",
      token: partnerToken,
      body: { moderationStatus: "approved" }
    });
    assert.equal(nonAdminModRes.status, 403, "Non-admin must get 403 on admin moderation");

    // Admin approves listing
    const approveRes = await apiJson(`/api/admin/listings/${newListing.id}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { moderationStatus: "approved" }
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.listing.moderationStatus, "approved");

    // Cyrillic synonym query ("каменщик") should now return it
    const publicCyrillic = await apiJson("/api/listings?kind=service&q=%D0%BA%D0%B0%D0%BC%D0%B5%D0%BD%D1%89%D0%B8%D0%BA");
    const foundPublic = (publicCyrillic.data.listings || []).find(l => String(l.id) === String(newListing.id));
    assert.ok(foundPublic, "Approved service listing must appear for Cyrillic synonym 'каменщик'");
    assert.equal(foundPublic.price, 120000);

    // Edit approved listing -> keeps old price in public snapshot while new edit is pending!
    const editRes = await apiJson(`/api/listings/${newListing.id}`, {
      method: "PUT",
      token: partnerToken,
      body: { price: 155000, submitAction: "pending" }
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.listing.moderationStatus, "pending");

    const publicDuringReReview = await apiJson("/api/listings?kind=service");
    const snapshotPublic = (publicDuringReReview.data.listings || []).find(l => String(l.id) === String(newListing.id));
    assert.ok(snapshotPublic, "Published snapshot should remain visible publicly during re-review");
    assert.equal(snapshotPublic.price, 120000, "Public should see old approved price until re-review approves");

    // View counter + deduplication
    const view1 = await apiJson(`/api/listings/${newListing.id}/view`, { method: "POST", body: {} });
    const view2 = await apiJson(`/api/listings/${newListing.id}/view`, { method: "POST", body: {} });
    assert.equal(view1.data.counted, true);
    assert.equal(view1.data.viewsCount, 1);
    assert.equal(view2.data.counted, false, "Repeated views within 30 min window must deduplicate");

    // Admin rejection requires non-empty reason
    const emptyReject = await apiJson(`/api/admin/listings/${newListing.id}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { moderationStatus: "rejected", reason: "" }
    });
    assert.equal(emptyReject.status, 400);

    const realReject = await apiJson(`/api/admin/listings/${newListing.id}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { moderationStatus: "rejected", reason: "Rasm va narxni aniqlashtiring" }
    });
    assert.equal(realReject.status, 200);
    assert.equal(realReject.data.listing.moderationStatus, "rejected");
    assert.equal(realReject.data.listing.rejectionReason, "Rasm va narxni aniqlashtiring");

    // Partner dashboard reflects real KPIs
    const dashRes = await apiJson("/api/partner/dashboard", { token: partnerToken });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.stats.totalViews, 1);
    assert.equal(dashRes.data.stats.rejectedCount, 1);

    // Media proxy safety check (invalid fileId never hits Telegram / leaks token)
    const badMedia = await fetch(`${BASE_URL}/api/media/tg/invalid!id`);
    assert.equal(badMedia.status, 404);
    const badBody = await badMedia.text();
    assert.ok(!badBody.includes("bot") && !badBody.includes("AAH"));

    // Monthly 5-project free limit + Manager Premium request + Logova Admin Premium grant/revoke
    for (let i = 1; i <= 5; i++) {
      const pr = await apiJson("/api/projects", {
        method: "POST",
        token: otherToken,
        body: { title: `Limit Test ${i}`, plan: { project: { area: 100 + i, floors: 1, rooms: 3, city: "Samarqand", style: "Modern" }, costs: { totalCost: 300000000 } } }
      });
      assert.equal(pr.status, 201, `Project ${i}/5 should succeed`);
      assert.equal(pr.data.projectLimit.used, i);
      assert.equal(pr.data.projectLimit.remaining, 5 - i);
    }
    const sixthProj = await apiJson("/api/projects", {
      method: "POST",
      token: otherToken,
      body: { title: "Limit Test 6", plan: { project: { area: 150, floors: 1, rooms: 4, city: "Samarqand", style: "Modern" }, costs: { totalCost: 350000000 } } }
    });
    assert.equal(sixthProj.status, 403, "6th project in same month must be blocked");
    assert.equal(sixthProj.data.monthlyLimitReached, true);

    const sixthPlan = await apiJson("/api/plan", {
      method: "POST",
      token: otherToken,
      body: { area: 120, floors: 1, rooms: 4, city: "Samarqand", style: "Modern", wallType: "brick", foundationType: "strip", roofType: "metal", seismicZone: 8 }
    });
    assert.equal(sixthPlan.status, 403, "6th AI plan in same month must be blocked");
    assert.equal(sixthPlan.data.monthlyLimitReached, true);

    const premReq = await apiJson("/api/premium/request", { method: "POST", token: otherToken, body: {} });
    assert.equal(premReq.status, 200);
    assert.ok(premReq.data.managerContact?.telegram);

    const grantPrem = await apiJson(`/api/admin/users/${otherUser.id}`, {
      method: "PATCH",
      token: adminToken,
      body: { isPremium: true }
    });
    assert.equal(grantPrem.status, 200);
    assert.equal(grantPrem.data.user.isPremium, true);

    const admUsersAfter = await apiJson("/api/admin/users", { token: adminToken });
    assert.equal(admUsersAfter.status, 200);
    const matchedOther = (admUsersAfter.data.users || []).find(u => u.id === otherUser.id);
    assert.equal(matchedOther?.isPremium, true);
    assert.equal(matchedOther?.monthlyUsed, 5);

    const sixthWithPrem = await apiJson("/api/projects", {
      method: "POST",
      token: otherToken,
      body: { title: "Premium Unlimited 6", plan: { project: { area: 150, floors: 1, rooms: 4, city: "Samarqand", style: "Modern" }, costs: { totalCost: 350000000 } } }
    });
    assert.equal(sixthWithPrem.status, 201, "Premium user must bypass 5/month limit");
    assert.equal(sixthWithPrem.data.projectLimit.isUnlimited, true);

    const revokePrem = await apiJson(`/api/admin/users/${otherUser.id}`, {
      method: "PATCH",
      token: adminToken,
      body: { isPremium: false }
    });
    assert.equal(revokePrem.status, 200);
    assert.equal(revokePrem.data.user.isPremium, false);

    console.log("ALL_PARTNERS_MARKETPLACE_E2E_CHECKS_PASSED");
  } finally {
    // Cleanup temporary test rows so production Supabase DB stays clean
    try {
      if (createdListingIds.length) {
        await db.from("listing_view_events").delete().in("listing_id", createdListingIds);
        await db.from("moderation_logs").delete().in("listing_id", createdListingIds);
        await db.from("telegram_notifications").delete().in("listing_id", createdListingIds);
        await db.from("listings").delete().in("id", createdListingIds);
      }
      if (createdUserIds.length) {
        await db.from("projects").delete().in("user_id", createdUserIds);
        await db.from("telegram_notifications").delete().in("user_id", createdUserIds);
        const { data: pIds } = await db.from("partner_profiles").select("id").in("user_id", createdUserIds);
        const ids = (pIds || []).map(x => x.id);
        if (ids.length) {
          await db.from("partner_services").delete().in("partner_id", ids);
          await db.from("partner_profiles").delete().in("id", ids);
        }
        await db.from("user_sessions").delete().in("user_id", createdUserIds);
        await db.from("users").delete().in("id", createdUserIds);
      }
    } catch (cleanErr) {
      console.error("Cleanup warning:", cleanErr.message);
    }

    serverProc.kill();
    if (serverLogs) {
      console.log("Server logs:", serverLogs.slice(-1000));
    }
  }
}

run().catch(err => {
  console.error("E2E_CHECK_FAILED:", err);
  process.exit(1);
});
