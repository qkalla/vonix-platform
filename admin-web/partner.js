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
      </tbody></table></div>`;
  initPartnerFleetLive(root);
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
      </tbody></table></div>`;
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
    center: [44.5151, 40.1792],
    zoom: 11,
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
