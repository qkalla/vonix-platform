/* global fetch, localStorage, document, window */
"use strict";

const TOKEN_KEY = "vonix_partner_token";
let token = localStorage.getItem(TOKEN_KEY) || null;
let partnerRoles = [];
let fleetPartnerId = null;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtAmd(value) {
  return `${Number(value ?? 0).toLocaleString("en-US")} AMD`;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errBody = data.error;
    const message =
      (errBody && typeof errBody === "object" ? errBody.message : errBody) ||
      data.message ||
      `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.code = errBody && typeof errBody === "object" ? errBody.code : data.code;
    throw err;
  }
  return data;
}

async function renderFleet(root) {
  const data = await api("GET", "/v1/partner/fleet/overview");
  const fleet = data.fleet;
  const stats = data.stats;
  root.innerHTML = `
    <h1>${esc(fleet.name)}</h1>
    <p class="subtitle">Sector: ${esc(fleet.sector)} · Payout share ${fleet.payoutSharePercent}% · Agency share ${fleet.agencySharePercent}%</p>
    <div class="grid">
      <div class="metric"><div class="value">${stats.totalDrivers}</div><div class="label">Drivers</div></div>
      <div class="metric"><div class="value">${stats.onlineNow}</div><div class="label">Online now</div></div>
      <div class="metric"><div class="value">${stats.verified}</div><div class="label">Verified</div></div>
      <div class="metric"><div class="value">${stats.tripsCompleted}</div><div class="label">Trips completed</div></div>
      <div class="metric"><div class="value">${stats.activeOrders}</div><div class="label">Active orders</div></div>
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Live fleet map</h3>
      <div id="partner-fleet-map" style="height:320px;border-radius:8px;overflow:hidden;background:#0d0d0f"></div>
      <div class="muted" style="margin-top:6px;font-size:11px">Assigned drivers · live stream · ring = congestion</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Assigned drivers</h3>
      <table><thead><tr><th>Driver</th><th>Status</th><th>Tier</th><th>Vehicle</th><th>Rating</th></tr></thead>
      <tbody>${data.drivers.map((d) => `
        <tr data-driver-id="${esc(d.driverId)}">
          <td>${esc(d.name)}</td>
          <td><span class="pill ${d.isOnline ? "ok" : ""}">${d.isOnline ? "online" : "offline"}${d.isVerified ? "" : " · unverified"}</span></td>
          <td><span class="pill">${esc(d.serviceTier || "—")}</span></td>
          <td>${esc(d.vehicleType || "—")}</td>
          <td>${esc(d.rating ?? "—")}</td>
        </tr>`).join("") || `<tr><td colspan="5" class="empty">No drivers assigned yet</td></tr>`}
      </tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Fleet vehicles</h3>
      <div id="fleet-vehicles"><div class="empty">Loading…</div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-top:10px">
        <select id="fv-type" class="drawer-input"><option value="CAR">Car</option><option value="MOPED">Moped</option><option value="VAN">Van</option><option value="TRUCK">Truck</option><option value="MOTORCYCLE">Motorcycle</option><option value="SPRINTER">Sprinter</option></select>
        <input id="fv-makemodel" class="drawer-input" placeholder="Make & model" />
        <input id="fv-color" class="drawer-input" placeholder="Color" />
        <input id="fv-plate" class="drawer-input" placeholder="Plate" />
        <input id="fv-ins" class="drawer-input" type="date" title="Insurance expiry" />
        <input id="fv-insp" class="drawer-input" type="date" title="Inspection expiry" />
        <button class="btn primary" id="fv-add">Add vehicle</button>
      </div></div>
    <div class="card"><h3 style="margin-bottom:10px">Revenue split &amp; earnings (30d)</h3>
      <div id="fleet-earnings"><div class="empty">Loading…</div></div></div>`;
  initPartnerFleetLive(root);
  loadFleetVehicles(root).catch(() => {});
  loadFleetEarnings(root).catch(() => {});
  root.querySelector("#fv-add")?.addEventListener("click", async () => {
    const body = {
      serviceType: root.querySelector("#fv-type").value,
      makeModel: root.querySelector("#fv-makemodel").value.trim(),
      color: root.querySelector("#fv-color").value.trim() || undefined,
      plateNumber: root.querySelector("#fv-plate").value.trim() || undefined,
      insuranceExpiresAt: root.querySelector("#fv-ins").value || undefined,
      inspectionExpiresAt: root.querySelector("#fv-insp").value || undefined,
    };
    if (!body.makeModel) return alert("Make & model is required.");
    try {
      await api("POST", "/v1/partner/fleet/vehicles", body);
      loadFleetVehicles(root).catch(() => {});
    } catch (err) { alert(err.message); }
  });
}

async function loadFleetVehicles(root) {
  const box = root.querySelector("#fleet-vehicles");
  if (!box) return;
  const { vehicles } = await api("GET", "/v1/partner/fleet/vehicles");
  box.innerHTML = vehicles.length
    ? `<table><thead><tr><th>Vehicle</th><th>Class</th><th>Plate</th><th>Docs</th><th>Status</th><th>Active shifts</th><th></th></tr></thead><tbody>${
        vehicles.map((v) => `<tr>
          <td><b>${esc(v.makeModel)}</b><br/><span class="muted">${esc(v.serviceType)}${v.color ? " · " + esc(v.color) : ""}</span></td>
          <td>${esc(v.vehicleClass || "—")}</td>
          <td>${esc(v.plateNumber || "—")}</td>
          <td>${v.docsExpired ? '<span class="pill bad">expired</span>' : '<span class="pill ok">valid</span>'}<br/><span class="muted" style="font-size:11px">ins ${v.insuranceExpiresAt ? esc(String(v.insuranceExpiresAt).slice(0,10)) : "—"} · insp ${v.inspectionExpiresAt ? esc(String(v.inspectionExpiresAt).slice(0,10)) : "—"}</span></td>
          <td><span class="pill ${v.isActive ? "ok" : "bad"}">${v.isActive ? "active" : "suspended"}</span> <span class="pill">${esc(v.verificationStatus)}</span></td>
          <td>${v.activeShifts}</td>
          <td><button class="btn small" data-veh-docs="${esc(v.id)}">Docs</button> <button class="btn small" data-veh-toggle="${esc(v.id)}" data-active="${v.isActive}">${v.isActive ? "Suspend" : "Reactivate"}</button></td>
        </tr>`).join("")
      }</tbody></table>`
    : `<div class="empty">No fleet vehicles yet — add the first one above.</div>`;
  box.querySelectorAll("[data-veh-docs]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = prompt("Document kind — VEHICLE_REGISTRATION, INSURANCE, or INSPECTION:");
      if (!kind) return;
      const normalized = kind.trim().toUpperCase();
      if (!["VEHICLE_REGISTRATION", "INSURANCE", "INSPECTION"].includes(normalized)) {
        return alert("Kind must be VEHICLE_REGISTRATION, INSURANCE, or INSPECTION.");
      }
      const expiresAt = prompt("Expiry date (YYYY-MM-DD, optional):");
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) return alert("Image must be under 8 MB.");
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read file."));
          reader.readAsDataURL(file);
        });
        try {
          await api("POST", `/v1/partner/fleet/vehicles/${btn.dataset.vehDocs}/documents`, {
            kind: normalized,
            imageBase64: dataUrl,
            ...(expiresAt && /^\d{4}-\d{2}-\d{2}/.test(expiresAt.trim())
              ? { expiresAt: new Date(`${expiresAt.trim()}T00:00:00Z`).toISOString() }
              : {}),
          });
          alert("Document submitted to the VONIX OPS verification queue.");
          loadFleetVehicles(root).catch(() => {});
        } catch (err) { alert(err.message); }
      };
      input.click();
    });
  });
  box.querySelectorAll("[data-veh-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api("PATCH", `/v1/partner/fleet/vehicles/${btn.dataset.vehToggle}`, { isActive: btn.dataset.active !== "true" });
        loadFleetVehicles(root).catch(() => {});
      } catch (err) { alert(err.message); }
    });
  });
}

async function loadFleetEarnings(root) {
  const box = root.querySelector("#fleet-earnings");
  if (!box) return;
  const data = await api("GET", "/v1/partner/fleet/earnings?days=30");
  const t = data.totals;
  box.innerHTML = `
    <div class="grid" style="margin-bottom:10px">
      <div class="metric"><div class="value">${t.trips}</div><div class="label">Trips</div></div>
      <div class="metric"><div class="value">${fmtAmd(t.grossAmd)}</div><div class="label">Gross fare</div></div>
      <div class="metric"><div class="value">${fmtAmd(t.driverAmd)}</div><div class="label">Driver share</div></div>
      <div class="metric"><div class="value">${fmtAmd(t.fleetAmd)}</div><div class="label">Fleet share</div></div>
    </div>
    <table><thead><tr><th>Driver</th><th>Split</th><th>Trips</th><th>Gross</th><th>Driver AMD</th><th>Fleet AMD</th><th>Set split</th></tr></thead>
    <tbody>${data.drivers.map((d) => `<tr>
      <td>${esc(d.name)}</td>
      <td><span class="pill">${d.driverSharePercent}% driver</span></td>
      <td>${d.trips}</td>
      <td>${fmtAmd(d.grossAmd)}</td>
      <td>${fmtAmd(d.driverAmd)}</td>
      <td>${fmtAmd(d.fleetAmd)}</td>
      <td><input type="number" min="1" max="95" value="${d.driverSharePercent}" data-split="${esc(d.driverProfileId)}" style="width:64px" />
        <button class="btn small" data-save-split="${esc(d.driverProfileId)}">Save</button></td>
    </tr>`).join("") || `<tr><td colspan="7" class="empty">No completed fleet trips in this period</td></tr>`}
    </tbody></table>`;
  box.querySelectorAll("[data-save-split]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const input = box.querySelector(`[data-split="${CSS.escape(btn.dataset.saveSplit)}"]`);
      const pct = parseInt(input?.value ?? "", 10);
      if (!Number.isFinite(pct) || pct < 1 || pct > 95) return alert("Split must be 1–95%.");
      try {
        await api("PATCH", `/v1/partner/fleet/drivers/${btn.dataset.saveSplit}/split`, { driverSharePercent: pct });
        loadFleetEarnings(root).catch(() => {});
      } catch (err) { alert(err.message); }
    });
  });
}

async function renderMerchant(root) {
  const data = await api("GET", "/v1/partner/merchant/overview");
  const m = data.merchant;
  const stats = data.stats;
  root.innerHTML = `
    <h1>${esc(m.businessName)}</h1>
    <p class="subtitle">${esc(m.category)} · ${esc(m.verificationStatus)}${m.isSponsored ? " · sponsored" : ""}</p>
    <div class="grid">
      <div class="metric"><div class="value">${stats.pendingOrders}</div><div class="label">Pending orders</div></div>
      <div class="metric"><div class="value">${stats.completedOrders}</div><div class="label">Completed</div></div>
      <div class="metric"><div class="value">${fmtAmd(stats.totalRevenueAmd)}</div><div class="label">Total revenue</div></div>
      <div class="metric"><div class="value">${m.branches.length}</div><div class="label">Branches</div></div>
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Branches</h3>
      <table><thead><tr><th>Name</th><th>Address</th><th>Status</th></tr></thead>
      <tbody>${m.branches.map((b) => `
        <tr><td>${esc(b.name)}</td><td>${esc(b.address)}</td>
        <td><span class="pill ${b.isActive ? "ok" : "bad"}">${b.isActive ? "active" : "inactive"}</span></td></tr>`).join("")
        || `<tr><td colspan="3" class="empty">No branches</td></tr>`}
      </tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Request courier (delivery-only)</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px">
        <input id="md-drop-label" class="drawer-input" placeholder="Drop-off address" />
        <input id="md-drop-lat" class="drawer-input" placeholder="Drop-off lat" />
        <input id="md-drop-lng" class="drawer-input" placeholder="Drop-off lng" />
        <input id="md-recipient" class="drawer-input" placeholder="Recipient name" />
        <input id="md-phone" class="drawer-input" placeholder="Recipient phone (+374…)" />
        <select id="md-package" class="drawer-input"><option value="MOPED">Moped</option><option value="CAR">Car</option><option value="CARGO">Cargo</option></select>
        <input id="md-cod" class="drawer-input" type="number" min="0" placeholder="COD amount AMD (optional)" />
        <button class="btn primary" id="md-dispatch">Dispatch courier</button>
      </div>
      <div id="md-result" class="muted" style="margin-top:8px;font-size:12px"></div></div>
    <div class="card"><h3 style="margin-bottom:10px">External delivery API keys</h3>
      <div id="merchant-keys"><div class="empty">Loading…</div></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <input id="mk-label" class="drawer-input" placeholder="Key label (e.g. POS system)" />
        <input id="mk-webhook" class="drawer-input" placeholder="Webhook URL (https://…, optional)" />
        <button class="btn primary" id="mk-create">Create key</button>
      </div>
      <div id="mk-new" class="muted" style="margin-top:8px;font-size:12px"></div></div>`;
  root.querySelector("#md-dispatch")?.addEventListener("click", async () => {
    const out = root.querySelector("#md-result");
    const lat = parseFloat(root.querySelector("#md-drop-lat").value);
    const lng = parseFloat(root.querySelector("#md-drop-lng").value);
    const cod = parseInt(root.querySelector("#md-cod").value, 10);
    const dropLabel = root.querySelector("#md-drop-label").value.trim();
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !dropLabel) {
      out.textContent = "Drop-off label, lat and lng are required.";
      return;
    }
    out.textContent = "Dispatching…";
    try {
      // Pickup is the merchant storefront location; drop-off is what the
      // merchant typed. Distance-based fare is computed server-side.
      const overview = await api("GET", "/v1/partner/merchant/overview");
      const storeLat = Number(overview?.merchant?.latitude);
      const storeLng = Number(overview?.merchant?.longitude);
      if (!Number.isFinite(storeLat) || !Number.isFinite(storeLng)) {
        out.textContent = "Store location is not configured — set your storefront address/coordinates first.";
        return;
      }
      const result = await api("POST", "/v1/merchant/quick-dispatch", {
        pickup: {
          lat: storeLat,
          lng: storeLng,
          label: overview?.merchant?.businessName ?? "Merchant pickup",
        },
        dropoff: { lat, lng: lng, label: dropLabel },
        packageSize: root.querySelector("#md-package").value,
        recipientName: root.querySelector("#md-recipient").value.trim() || undefined,
        recipientPhone: root.querySelector("#md-phone").value.trim() || undefined,
        codAmountAmd: Number.isFinite(cod) && cod > 0 ? cod : undefined,
      });
      out.innerHTML = `Dispatched — order <b>${esc(result.orderId)}</b> · ${fmtAmd(result.fareAmd)} · tracking: <a href="${esc(result.trackingUrl)}" target="_blank">${esc(result.trackingUrl)}</a>${result.recipientLinked ? " · recipient has Vonix app (notified)" : ""}`;
    } catch (err) {
      out.textContent = `Dispatch failed: ${err.message}`;
    }
  });
  loadMerchantKeys(root).catch(() => {});
  root.querySelector("#mk-create")?.addEventListener("click", async () => {
    const label = root.querySelector("#mk-label").value.trim();
    const webhookUrl = root.querySelector("#mk-webhook").value.trim();
    if (!label) return alert("Key label is required.");
    if (webhookUrl && !/^https:\/\//.test(webhookUrl)) return alert("Webhook URL must start with https://");
    try {
      const { key } = await api("POST", "/v1/merchant/api-keys", {
        label,
        ...(webhookUrl ? { webhookUrl } : {}),
      });
      const box = root.querySelector("#mk-new");
      box.innerHTML = `New key (shown once — store it safely):<br/><code style="word-break:break-all">${esc(key.apiKey)}</code>`;
      loadMerchantKeys(root).catch(() => {});
    } catch (err) { alert(err.message); }
  });
}

async function loadMerchantKeys(root) {
  const box = root.querySelector("#merchant-keys");
  if (!box) return;
  const { keys } = await api("GET", "/v1/merchant/api-keys");
  box.innerHTML = keys.length
    ? `<table><thead><tr><th>Label</th><th>Prefix</th><th>Webhook</th><th>Status</th><th>Last used</th><th></th></tr></thead><tbody>${
        keys.map((k) => `<tr>
          <td>${esc(k.label)}</td>
          <td><code>${esc(k.keyPrefix)}…</code></td>
          <td>${k.webhookUrl ? `<a href="${esc(k.webhookUrl)}" target="_blank" rel="noopener">webhook</a>` : '<span class="muted">—</span>'}</td>
          <td><span class="pill ${k.isActive ? "ok" : "bad"}">${k.isActive ? "active" : "revoked"}</span></td>
          <td class="muted">${k.lastUsedAt ? esc(String(k.lastUsedAt).slice(0, 10)) : "never"}</td>
          <td>${k.isActive ? `<button class="btn small" data-key-revoke="${esc(k.id)}">Revoke</button>` : ""}</td>
        </tr>`).join("")
      }</tbody></table>`
    : `<div class="empty">No API keys yet.</div>`;
  box.querySelectorAll("[data-key-revoke]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api("DELETE", `/v1/merchant/api-keys/${btn.dataset.keyRevoke}`);
        loadMerchantKeys(root).catch(() => {});
      } catch (err) { alert(err.message); }
    });
  });
}

/* ---------- Live fleet stream ---------- */

const PARTNER_TOMTOM_KEY = "ZyrEM0WrxrnXc7dX3g8CQ0nVh9HQzUKw";
const PARTNER_MAP_STYLE = (() => {
  const nightRaster = {
    "raster-opacity": 1,
    "raster-brightness-max": 0.9,
    "raster-saturation": -0.15,
    "raster-contrast": 0.12,
  };
  return {
    version: 8,
    sources: {
      "tomtom-basemap": {
        type: "raster",
        tiles: [`https://api.tomtom.com/map/1/tile/basic/night/{z}/{x}/{y}.png?key=${PARTNER_TOMTOM_KEY}&tileSize=256`],
        tileSize: 256,
        attribution: "© TomTom",
        maxzoom: 22,
      },
      "tomtom-labels": {
        type: "raster",
        tiles: [`https://api.tomtom.com/map/1/tile/labels/main/{z}/{x}/{y}.png?key=${PARTNER_TOMTOM_KEY}&tileSize=256`],
        tileSize: 256,
        maxzoom: 22,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0A0A0A" } },
      { id: "tomtom-basemap", type: "raster", source: "tomtom-basemap", paint: nightRaster },
      { id: "tomtom-labels", type: "raster", source: "tomtom-labels", paint: { ...nightRaster, "raster-opacity": 0.95 } },
    ],
  };
})();
const PARTNER_SECTOR_COLORS = { ride: "#0066ff", cargo: "#22d3ee", moped: "#4ade80" };
const PARTNER_CONGESTION = { low: "#22c55e", moderate: "#f97316", high: "#ef4444" };

let partnerMapLibreLoading = null;
function loadPartnerMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  if (!partnerMapLibreLoading) {
    partnerMapLibreLoading = new Promise((resolve, reject) => {
      const js = document.createElement("script");
      js.src = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js";
      js.onload = resolve;
      js.onerror = () => reject(new Error("Map library failed to load"));
      document.head.appendChild(js);
    });
  }
  return partnerMapLibreLoading;
}

function partnerSectorOf(tier) {
  const t = (tier || "").toUpperCase();
  if (t === "CARGO") return "cargo";
  if (["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"].includes(t)) return "moped";
  return "ride";
}

function partnerDriverName(d) {
  return `${d.user?.firstName ?? ""} ${d.user?.lastName ?? ""}`.trim() || d.id?.slice(0, 8);
}

function partnerMarkerEl(color, ringed) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:relative;width:0;height:0";
  if (ringed) {
    const ring = document.createElement("div");
    ring.className = "pm-ring";
    ring.style.cssText =
      "position:absolute;left:-11px;top:-11px;width:22px;height:22px;border-radius:50%;" +
      "border:2px solid #22c55e;opacity:0.9;transition:border-color .4s;pointer-events:none";
    wrap.appendChild(ring);
  }
  const dot = document.createElement("div");
  dot.style.cssText =
    "position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;cursor:pointer;" +
    `background:${color};border:2px solid #fff;box-shadow:0 0 8px ${color}`;
  wrap.appendChild(dot);
  return { wrap, dot };
}

function partnerPatchRow(driverId, online) {
  const row = document.querySelector(`tr[data-driver-id="${CSS.escape(driverId)}"]`);
  if (!row) return;
  const pill = row.querySelector("td:nth-child(2) .pill");
  if (pill) {
    pill.textContent = online ? "online" : "offline";
    pill.className = `pill ${online ? "ok" : ""}`;
  }
}

async function initPartnerFleetLive(root) {
  const el = document.getElementById("partner-fleet-map");
  if (!el) return;
  try {
    await loadPartnerMapLibre();
  } catch {
    el.innerHTML = `<div class="empty" style="padding:30px">Map unavailable.</div>`;
    return;
  }
  if (el._map) { el._map.remove(); el._map = null; }
  const markers = new Map();
  const drivers = new Map();
  const pts = [];
  const map = new maplibregl.Map({
    container: el,
    style: PARTNER_MAP_STYLE,
    attributionControl: { compact: true },
  });
  el._map = map;
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  /* Live traffic geo-layer — congestion heat circles from the fleet stream. */
  const congestionPoints = new Map();
  const pushTraffic = () => {
    const src = map.getSource("partner-traffic");
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: [...congestionPoints.entries()].map(([id, p]) => ({
        type: "Feature",
        properties: { level: p.level || "low" },
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      })),
    });
  };
  const installTraffic = () => {
    if (map.getSource("partner-traffic")) return;
    map.addSource("partner-traffic", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const colorExpr = ["match", ["get", "level"], "high", "#ef4444", "moderate", "#f97316", "#22c55e"];
    map.addLayer({
      id: "partner-traffic-halo", type: "circle", source: "partner-traffic",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 160, 13, 380, 16, 800],
        "circle-color": colorExpr,
        "circle-opacity": ["match", ["get", "level"], "high", 0.20, "moderate", 0.14, 0.08],
        "circle-blur": 1,
      },
    });
    map.addLayer({
      id: "partner-traffic-core", type: "circle", source: "partner-traffic",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 60, 13, 140, 16, 300],
        "circle-color": colorExpr,
        "circle-opacity": ["match", ["get", "level"], "high", 0.34, "moderate", 0.24, 0.12],
        "circle-blur": 0.55,
      },
    });
  };
  if (map.loaded && map.loaded()) installTraffic();
  else map.once("load", installTraffic);

  /* External live-traffic raster (TomTom flow tiles) above the dark basemap. */
  let externalTrafficTileUrl = null;
  const ensureExternalTraffic = () => {
    if (!map.getSource || map.getSource("external-traffic") || !externalTrafficTileUrl) return;
    try {
      map.addSource("external-traffic", {
        type: "raster",
        tiles: [externalTrafficTileUrl],
        tileSize: 256,
      });
      map.addLayer({
        id: "external-traffic-raster", type: "raster", source: "external-traffic",
        paint: { "raster-opacity": 0.9 },
      });
      // TomTom raster is authoritative — hide the blurry fleet heat blobs.
      for (const id of ["partner-traffic-halo", "partner-traffic-core"]) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      }
      const badge = document.createElement("div");
      badge.className = "traffic-feed-badge";
      badge.textContent = "Traffic Feed: TomTom connecting…";
      el.style.position = "relative";
      el.appendChild(badge);
      const markLive = () => {
        if (map.isSourceLoaded?.("external-traffic")) {
          badge.textContent = "Traffic Feed: TomTom Live (200 OK)";
          map.off("sourcedata", onData);
          map.off("idle", onIdle);
        }
      };
      const onData = (e) => { if (e.sourceId === "external-traffic") markLive(); };
      const onIdle = () => markLive();
      map.on("sourcedata", onData);
      map.on("idle", onIdle);
    } catch { /* style not ready */ }
  };
  api("GET", "/v1/admin/map/config")
    .then((cfg) => {
      externalTrafficTileUrl = typeof cfg?.trafficTileUrl === "string" && cfg.trafficTileUrl ? cfg.trafficTileUrl : null;
      if (externalTrafficTileUrl) {
        if (map.loaded && map.loaded()) ensureExternalTraffic();
        else map.once("load", ensureExternalTraffic);
      }
    })
    .catch(() => { /* fleet-derived traffic only */ });

  const nameOf = (id) => {
    const d = drivers.get(id);
    return d ? partnerDriverName(d) : `Driver ${String(id).slice(0, 8)}`;
  };

  const upsertDriver = (id, lat, lng, meta = {}, animate = false) => {
    const prev = drivers.get(id) || {};
    const merged = { ...prev, ...meta, id };
    drivers.set(id, merged);
    const cat = partnerSectorOf(merged.serviceTier);
    const color = PARTNER_SECTOR_COLORS[cat];
    const popup = new maplibregl.Popup({ offset: 14, closeButton: false })
      .setHTML(`<strong>${esc(nameOf(id))}</strong><br/>Tier: ${esc(merged.serviceTier || "—")}<br/>Vehicle: ${esc(merged.vehicleType || "—")}`);
    let rec = markers.get(id);
    if (!rec) {
      const { wrap, dot } = partnerMarkerEl(color, true);
      const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
        .setLngLat([lng, lat]).addTo(map);
      wrap.addEventListener("click", (e) => {
        e.stopPropagation();
        popup.setLngLat([lng, lat]).addTo(map);
      });
      wrap.addEventListener("mouseenter", () => popup.setLngLat([lng, lat]).addTo(map));
      wrap.addEventListener("mouseleave", () => popup.remove());
      rec = { marker, wrap, _from: [lng, lat] };
      markers.set(id, rec);
    } else {
      if (animate && rec._from) {
        const from = rec._from;
        cancelAnimationFrame(rec._anim);
        const start = performance.now();
        const step = (t) => {
          const k = Math.min(1, (t - start) / 700);
          const e = 1 - Math.pow(1 - k, 3);
          rec.marker.setLngLat([from[0] + (lng - from[0]) * e, from[1] + (lat - from[1]) * e]);
          rec._anim = k < 1 ? requestAnimationFrame(step) : null;
        };
        rec._anim = requestAnimationFrame(step);
      } else {
        rec.marker.setLngLat([lng, lat]);
      }
      rec._from = [lng, lat];
      const dot = rec.wrap.querySelector("div:last-child");
      if (dot) { dot.style.background = color; dot.style.boxShadow = `0 0 8px ${color}`; }
    }
    pts.push([lat, lng]);
  };

  if (!token) return;
  try {
    const es = new EventSource(`/v1/partner/fleet/stream?token=${encodeURIComponent(token)}`);
    el._fleetES = es;
    es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "snapshot") {
        markers.forEach((rec) => rec.marker.remove());
        markers.clear();
        drivers.clear();
        pts.length = 0;
        (msg.drivers || []).forEach((d) => {
          if (d.latitude == null || d.longitude == null) return;
          congestionPoints.set(d.id, { lng: Number(d.longitude), lat: Number(d.latitude), level: "low" });
          upsertDriver(d.id, Number(d.latitude), Number(d.longitude), d);
        });
        pushTraffic();
        if (pts.length > 1) {
          const b = pts.reduce((acc, [lat, lng]) => acc.extend([lng, lat]), new maplibregl.LngLatBounds());
          map.fitBounds(b, { padding: 60, maxZoom: 13, duration: 600 });
        } else if (pts.length === 1) {
          map.flyTo({
            center: [pts[0][1], pts[0][0]],
            zoom: 13,
            duration: 600,
          });
        }
      } else if (msg.type === "driver.location") {
        if (msg.latitude == null) return;
        const prev = drivers.get(msg.driverId);
        upsertDriver(msg.driverId, Number(msg.latitude), Number(msg.longitude), {
          serviceTier: msg.serviceTier ?? prev?.serviceTier,
          vehicleType: msg.vehicleType ?? prev?.vehicleType,
        }, true);
        const ring = markers.get(msg.driverId)?.wrap.querySelector(".pm-ring");
        if (ring && msg.congestion) {
          ring.style.borderColor = PARTNER_CONGESTION[msg.congestion.level] || "#22c55e";
          congestionPoints.set(msg.driverId, {
            lng: Number(msg.longitude), lat: Number(msg.latitude), level: msg.congestion.level,
          });
          pushTraffic();
        }
      } else if (msg.type === "driver.presence" && msg.online === false) {
        const rec = markers.get(msg.driverId);
        if (rec) { rec.marker.remove(); markers.delete(msg.driverId); }
        drivers.delete(msg.driverId);
        congestionPoints.delete(msg.driverId);
        pushTraffic();
        partnerPatchRow(msg.driverId, false);
      } else if (msg.type === "driver.presence" && msg.online === true) {
        partnerPatchRow(msg.driverId, true);
      }
    };
    es.onerror = () => { el._fleetES = null; };
  } catch { /* SSE unsupported */ }
}

function isLocalDevHost() {
  return ["localhost", "127.0.0.1", "::1"].includes(location.hostname);
}

function watchTurnstileWidget() {
  const form = document.getElementById("login-form");
  const widget = form && form.querySelector(".cf-turnstile");
  if (!widget) return;
  if (isLocalDevHost()) {
    // Local dev: backend bypasses Turnstile for loopback clients — hide the
    // widget so an unreachable Cloudflare endpoint never blocks or alarms.
    widget.style.display = "none";
    return;
  }
  const started = Date.now();
  const timer = setInterval(() => {
    const input = document.querySelector('[name="cf-turnstile-response"]');
    if (input || Date.now() - started > 8000) {
      clearInterval(timer);
      if (!input) {
        const errEl = document.getElementById("login-error");
        if (errEl) {
          errEl.textContent =
            "Security verification could not load. Check your connection and reload the page.";
          errEl.classList.remove("hidden");
        }
      }
    }
  }, 500);
  // api.js loads with render=explicit — render once the library is ready.
  const renderTimer = setInterval(() => {
    if (window.turnstile && typeof window.turnstile.render === "function") {
      clearInterval(renderTimer);
      window.turnstile.render(widget, {
        sitekey: widget.dataset.sitekey,
        theme: widget.dataset.theme || "dark",
      });
    } else if (Date.now() - started > 10000) {
      clearInterval(renderTimer);
    }
  }, 250);
}

async function boot() {
  watchTurnstileWidget();
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("login-error");
    errEl.classList.add("hidden");
    const turnstileToken = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
    const isLocalDev = isLocalDevHost();
    if (!turnstileToken && !isLocalDev) {
      errEl.textContent = "Please complete the security verification challenge.";
      errEl.classList.remove("hidden");
      return;
    }
    try {
      const data = await api("POST", "/v1/auth/partner/login", {
        identifier: document.getElementById("identifier").value.trim(),
        password: document.getElementById("password").value,
        cfTurnstileResponse: turnstileToken,
      });
      token = data.accessToken;
      partnerRoles = data.roles || [];
      fleetPartnerId = data.fleetPartnerId || null;
      localStorage.setItem(TOKEN_KEY, token);
      enterApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    }
  });

  document.getElementById("logout-btn").addEventListener("click", () => {
    token = null;
    localStorage.removeItem(TOKEN_KEY);
    location.reload();
  });

  if (token) {
    try {
      const me = await api("GET", "/v1/auth/me");
      partnerRoles = me.user?.roles || [];
      fleetPartnerId = me.user?.fleetPartnerId || null;
      enterApp();
    } catch {
      token = null;
      localStorage.removeItem(TOKEN_KEY);
    }
  }
}

function enterApp() {
  document.getElementById("login-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  const root = document.getElementById("view-root");
  const isFleet = partnerRoles.includes("FLEET_PARTNER_ADMIN");
  const isMerchant = partnerRoles.some((r) =>
    ["RESTAURANT_OWNER", "GROCERY_OWNER", "PHARMA_BEAUTY_OWNER"].includes(r));
  const render = isFleet ? renderFleet : isMerchant ? renderMerchant : null;
  if (!render) {
    root.innerHTML = `<div class="card empty">No partner dashboard available for this account.</div>`;
    return;
  }
  render(root).catch((err) => {
    root.innerHTML = `<div class="card empty">${esc(err.message)}</div>`;
  });
}

boot();
