"use strict";
/* global L */

const API = "/v1";

const STAFF_ROLES = {
  SUPER_ADMIN: ["verification", "partners", "operations", "maps", "system", "finance", "support", "pricing", "promos", "promo-codes", "ehdm", "fleet", "fleets", "staff", "remoteconfig", "auditlog", "celebrations", "offices", "workers", "announcements", "legal", "compliance", "orders"],
  ADMIN: ["verification", "partners", "operations", "maps", "system", "finance", "support", "pricing", "promos", "promo-codes", "ehdm", "fleet", "fleets", "staff", "remoteconfig", "auditlog", "celebrations", "offices", "workers", "announcements", "legal", "compliance", "orders"],
  OPERATIONS_AGENT: ["partners", "operations", "maps", "support", "pricing", "promos", "promo-codes", "fleet", "auditlog", "orders"],
  OPERATIONS_MANAGER: ["verification", "partners", "operations", "maps", "system", "support", "pricing", "promos", "promo-codes", "fleet", "fleets", "auditlog", "celebrations", "offices", "workers", "announcements", "legal", "compliance", "orders"],
  SUPERVISOR: ["partners", "operations", "maps", "pricing", "auditlog", "orders"],
  IN_OFFICE_VERIFIER: ["verification", "partners", "compliance"],
  FINANCE_MANAGER: ["finance", "promos", "promo-codes", "ehdm", "auditlog", "legal", "fleets"],
  FINANCE_ACCOUNTANT: ["finance", "orders", "fleets", "auditlog"],
  FINANCE_OPS: ["finance", "orders", "fleets", "auditlog"],
  SUPPORT_AGENT: ["support", "operations", "orders", "auditlog"],
  OFFICE_MANAGER: ["staff", "offices", "workers", "auditlog"],
  OPS_DISPATCHER: ["operations", "maps", "fleet", "auditlog", "orders"],
  KYC_OFFICER: ["verification", "legal", "auditlog", "compliance"],
  KYC_VERIFIER: ["verification", "legal", "auditlog", "compliance"],
  MARKETING_MANAGER: ["promos", "promo-codes", "announcements", "celebrations", "auditlog"],
  LIVE_OPS_LEAD: ["operations", "maps", "system", "fleet", "auditlog", "orders", "offices", "workers", "announcements"],
  GROWTH_PRICING: ["pricing", "promos", "promo-codes", "celebrations", "announcements", "auditlog"],
  SYSTEM_SRE: ["system", "remoteconfig", "maps", "auditlog"],
};

const NAV = [
  { id: "verification", label: "Verification", icon: "◈" },
  { id: "partners", label: "Partners & users", icon: "◉" },
  { id: "operations", label: "Live operations", icon: "◎" },
  { id: "maps", label: "Live maps", icon: "⌖" },
  { id: "system", label: "System health", icon: "⚙" },
  { id: "support", label: "Support & disputes", icon: "✉" },
  { id: "pricing", label: "Geofence & surge", icon: "▲" },
  { id: "promos", label: "Promotions", icon: "✦" },
  { id: "promo-codes", label: "Promo Codes", icon: "✦" },
  { id: "ehdm", label: "e-HDM Fiscal", icon: "🧾" },
  { id: "fleet", label: "Sub-fleets", icon: "⛟" },
  { id: "finance", label: "Finance ledger", icon: "₴" },
  { id: "staff", label: "Staff", icon: "♟" },
  { id: "remoteconfig", label: "Remote config", icon: "⚡" },
  { id: "auditlog", label: "Audit log", icon: "≣" },
  { id: "celebrations", label: "Celebrations", icon: "❄" },
  { id: "offices", label: "Offices", icon: "⌂" },
  { id: "workers", label: "Workers", icon: "♟" },
  { id: "announcements", label: "Announcements", icon: "📣" },
  { id: "legal", label: "Legal & KYC", icon: "§" },
  { id: "compliance", label: "Doc compliance", icon: "🛡" },
  { id: "orders", label: "Orders & rides", icon: "⇄" },
  { id: "fleets", label: "Fleets", icon: "⛟" },
];

let token = null;
let sessionActive = false;
let staffSub = "";
let staffRoles = [];
let staffName = "";
let staffDepartment = null;
let staffPermissions = [];
let currentView = null;
let currentViewReady = false;
const OPS_IDLE_TIMEOUT_MS = 40 * 60 * 1000;
const nativeSetInterval = window.setInterval.bind(window);
const nativeClearInterval = window.clearInterval.bind(window);
const managedIntervals = new Set();
let opsIdleTimer = null;
let opsIdleSleeping = false;
let pendingVisibleRefresh = false;
let lastLiveUpdateAt = null;
let liveStatusTimer = null;
let operationalRefreshTimer = null;
let operationalRefreshRunning = false;

function isOpsUiBlockingPolling() {
  const active = document.activeElement;
  const activeIsVisible = active instanceof HTMLElement &&
    active.getClientRects().length > 0 &&
    !active.closest(".hidden");
  const textEntryFocused = activeIsVisible &&
    active.matches("input:not([type=button]):not([type=submit]), textarea, select, [contenteditable=true]");
  const visibleModal = [...document.querySelectorAll(".drawer-overlay, [role=dialog]")]
    .some((element) => !element.classList.contains("hidden") &&
      element.getAttribute("aria-hidden") !== "true");
  return textEntryFocused || visibleModal;
}

function managedIntervalsCanRun() {
  return document.visibilityState !== "hidden" &&
    !opsIdleSleeping;
}

function managedIntervalShouldRun(interval) {
  return managedIntervalsCanRun() &&
    (!interval.pauseWhenUiBusy || !sessionActive || !isOpsUiBlockingPolling());
}

function syncManagedIntervals() {
  for (const interval of managedIntervals) {
    if (interval.cancelled) continue;
    const shouldRun = managedIntervalShouldRun(interval);
    if (shouldRun && interval.timer === null) {
      interval.timer = nativeSetInterval(interval.callback, interval.delay, ...interval.args);
    } else if (!shouldRun && interval.timer !== null) {
      nativeClearInterval(interval.timer);
      interval.timer = null;
    }
  }
}

function createManagedInterval(callback, delay, args, pauseWhenUiBusy) {
  const interval = { callback, delay, args, timer: null, cancelled: false, pauseWhenUiBusy };
  managedIntervals.add(interval);
  if (managedIntervalShouldRun(interval)) {
    interval.timer = nativeSetInterval(callback, delay, ...args);
  }
  return interval;
}

// NOTE: these must stay `const` (lexical) bindings, never `function`
// declarations — top-level function declarations are assigned to window
// before this script runs, which would make nativeSetInterval above capture
// the wrapper itself and recurse forever inside syncManagedIntervals.
const setInterval = (callback, delay, ...args) =>
  createManagedInterval(callback, delay, args, true);

const setInteractiveInterval = (callback, delay, ...args) =>
  createManagedInterval(callback, delay, args, false);

const clearInterval = (interval) => {
  if (!interval || !managedIntervals.has(interval)) {
    nativeClearInterval(interval);
    return;
  }
  interval.cancelled = true;
  if (interval.timer !== null) nativeClearInterval(interval.timer);
  interval.timer = null;
  managedIntervals.delete(interval);
};

function stopOperationalStreams() {
  if (opsEventSource) {
    opsEventSource.close();
    opsEventSource = null;
  }
  for (const element of liveFleetElements) {
    const stream = element._fleet?.es;
    if (stream) stream.close();
    if (element._fleet) element._fleet.es = null;
  }
  const root = document.getElementById("view-root");
  if (root?._supportES) {
    root._supportES.close();
    root._supportES = null;
  }
}

function updateLiveStatus() {
  const status = document.getElementById("live-status");
  if (!status) return;
  if (opsIdleSleeping) {
    status.textContent = "Paused · live updates stopped";
    return;
  }
  const seconds = lastLiveUpdateAt === null
    ? null
    : Math.max(0, Math.floor((Date.now() - lastLiveUpdateAt) / 1000));
  status.textContent = seconds === null
    ? "Live · waiting for update"
    : `Live · updated ${seconds}s ago`;
}

function markLiveUpdated() {
  lastLiveUpdateAt = Date.now();
  updateLiveStatus();
}

function reconnectOperationalStreams() {
  if (!sessionActive || document.visibilityState === "hidden" || opsIdleSleeping) return;
  if (currentView === "operations") {
    connectOpsEvents();
    const map = document.getElementById("fleet-map");
    if (map) connectFleetStream(map);
  } else if (currentView === "maps") {
    for (const element of liveFleetElements) {
      if (element.isConnected && element._fleet?.viewId === "maps") {
        connectFleetStream(element);
      }
    }
  }
}

function refreshVisibleView() {
  if (!sessionActive || !currentView || document.visibilityState === "hidden" ||
      !currentViewReady || opsIdleSleeping || isOpsUiBlockingPolling()) {
    pendingVisibleRefresh = true;
    return;
  }
  pendingVisibleRefresh = false;
  reconnectOperationalStreams();
  void refreshActiveOperationalView();
}

async function refreshActiveOperationalView() {
  if (
    !sessionActive ||
    !currentView ||
    !currentViewReady ||
    document.visibilityState === "hidden" ||
    opsIdleSleeping ||
    isOpsUiBlockingPolling() ||
    operationalRefreshRunning
  ) return;
  const root = document.getElementById("view-root");
  if (!root) return;
  operationalRefreshRunning = true;
  const scrollTop = root.scrollTop;
  try {
    if (currentView === "verification") {
      await refreshQueue(root);
    } else if (currentView === "partners") {
      await loadPartners(root);
    } else if (currentView === "operations") {
      const data = await refreshLiveOpsTables();
      const map = document.getElementById("fleet-map");
      if (data && map) applyFleetSnapshot(map, data);
    } else if (currentView === "maps") {
      const data = await api("/dispatch/admin/overview");
      for (const element of liveFleetElements) {
        if (element.isConnected && element._fleet?.viewId === "maps") {
          applyFleetSnapshot(element, data);
        }
      }
    } else if (currentView === "system") {
      await root._sysRefresh?.();
    } else if (currentView === "orders" || currentView === "support") {
      await root._quietRefresh?.();
    }
  } catch (error) {
    console.warn("OPS background refresh failed.", error);
  } finally {
    if (root.isConnected) root.scrollTop = scrollTop;
    operationalRefreshRunning = false;
  }
}

function setOpsIdleSleeping(sleeping) {
  opsIdleSleeping = sleeping;
  const banner = document.getElementById("ops-pause-banner");
  banner?.classList.toggle("hidden", !sleeping);
  if (sleeping) stopOperationalStreams();
  syncManagedIntervals();
  updateLiveStatus();
}

function resetOpsIdleTimer() {
  if (!sessionActive || opsIdleSleeping) return;
  if (opsIdleTimer !== null) window.clearTimeout(opsIdleTimer);
  opsIdleTimer = window.setTimeout(() => {
    opsIdleTimer = null;
    setOpsIdleSleeping(true);
  }, OPS_IDLE_TIMEOUT_MS);
}

function resumeOpsLiveUpdates() {
  if (opsIdleTimer !== null) window.clearTimeout(opsIdleTimer);
  opsIdleTimer = null;
  setOpsIdleSleeping(false);
  resetOpsIdleTimer();
  refreshVisibleView();
}

function handleOpsActivity() {
  if (!sessionActive || opsIdleSleeping) return;
  resetOpsIdleTimer();
}

function handlePollingUiChange() {
  syncManagedIntervals();
  if (pendingVisibleRefresh && !isOpsUiBlockingPolling()) {
    refreshVisibleView();
  }
}

document.addEventListener("mousemove", handleOpsActivity, { passive: true });
document.addEventListener("mousedown", handleOpsActivity, { passive: true });
document.addEventListener("keydown", handleOpsActivity);
document.addEventListener("touchstart", handleOpsActivity, { passive: true });
document.addEventListener("scroll", handleOpsActivity, { passive: true, capture: true });
document.addEventListener("focusin", handlePollingUiChange);
document.addEventListener("focusout", () => window.setTimeout(handlePollingUiChange, 0));
document.addEventListener("click", () => window.setTimeout(handlePollingUiChange, 0), true);
document.addEventListener("visibilitychange", () => {
  syncManagedIntervals();
  if (document.visibilityState === "hidden") {
    stopOperationalStreams();
  } else if (!opsIdleSleeping) {
    refreshVisibleView();
  }
});

function allowedViews() {
  const views = new Set();
  for (const role of staffRoles) {
    for (const v of STAFF_ROLES[role] || []) views.add(v);
  }
  return views;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sessionExpired() {
  token = null;
  sessionActive = false;
  staffSub = "";
  if (opsIdleTimer !== null) window.clearTimeout(opsIdleTimer);
  opsIdleTimer = null;
  opsIdleSleeping = false;
  if (liveStatusTimer !== null) clearInterval(liveStatusTimer);
  liveStatusTimer = null;
  if (operationalRefreshTimer !== null) clearInterval(operationalRefreshTimer);
  operationalRefreshTimer = null;
  const root = document.getElementById("view-root");
  if (root?._sysTimer) {
    clearInterval(root._sysTimer);
    root._sysTimer = null;
  }
  clearInterval(supportThreadTimer);
  supportThreadTimer = null;
  stopOperationalStreams();
  syncManagedIntervals();
  const banner = document.getElementById("session-banner");
  if (banner) banner.classList.remove("hidden");
  document.getElementById("login-view").classList.remove("hidden");
  document.getElementById("app-view").classList.add("hidden");
}

function apiErrorMessage(body, status) {
  const err = body && body.error;
  if (err && typeof err === "object") {
    const base = err.message || err.code || `HTTP ${status}`;
    // Surface the specific Zod field errors (path: message) so a 400 shows
    // exactly what failed instead of a generic "Request validation failed."
    const issues = Array.isArray(err.issues) ? err.issues : [];
    if (issues.length) {
      const detail = issues
        .map((issue) => {
          const path = Array.isArray(issue?.path)
            ? issue.path.filter(Boolean).join(".")
            : typeof issue?.path === "string"
              ? issue.path
              : "";
          const message = issue?.message || issue?.code || "invalid";
          return path ? `${path}: ${message}` : message;
        })
        .filter(Boolean)
        .slice(0, 4)
        .join("; ");
      if (detail) return `${base} — ${detail}`;
    }
    const fields = Array.isArray(err.fields) ? err.fields.filter(Boolean) : [];
    if (fields.length) return `${base} — ${fields.slice(0, 4).join(", ")}`;
    return base;
  }
  return err || (body && body.message) || `HTTP ${status}`;
}

function apiErrorCode(body) {
  const err = body && body.error;
  if (err && typeof err === "object" && err.code) return err.code;
  return body && body.code;
}

async function api(path, options = {}, attempt = 0) {
  let res;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20_000);
  const abortFromCaller = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", abortFromCaller, { once: true });
  }
  try {
    res = await fetch(`${API}${path}`, {
      credentials: "same-origin",
      ...options,
      signal: controller.signal,
      cache: "no-store",
      headers: {
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        "X-Vonix-CSRF": "1",
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("The request timed out. Check the connection and try again.");
    }
    // Transient network failure (server rebooting) — retry with backoff.
    if (attempt < 3 && document.visibilityState !== "hidden" && !opsIdleSleeping) {
      await sleep(400 * 2 ** attempt);
      if (document.visibilityState !== "hidden" && !opsIdleSleeping) {
        return api(path, options, attempt + 1);
      }
    }
    showOfflineBanner(true);
    throw err;
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener?.("abort", abortFromCaller);
  }
  showOfflineBanner(false);
  if (res.status === 401 && path !== "/auth/login" && !options._retried) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return api(path, { ...options, _retried: true }, attempt);
    }
  }
  if (res.status === 401) {
    // Only a 401 ends the OPS session (token expired / not authenticated).
    if (sessionActive) sessionExpired();
    const body = await res.json().catch(() => ({}));
    const code = apiErrorCode(body);
    const error = new Error(apiErrorMessage(body, res.status));
    error.status = res.status;
    error.code = code;
    error.fields = body?.error?.fields ?? [];
    error.issues = body?.error?.issues ?? [];
    throw error;
  }
  if (res.status === 403) {
    // 403 is a permission / business-rule rejection (e.g. "no KYC docs",
    // "another officer must review this"). Show the error and KEEP the admin
    // signed in — never log out on 403.
    const body = await res.json().catch(() => ({}));
    const code = apiErrorCode(body);
    const error = new Error(apiErrorMessage(body, res.status));
    error.status = res.status;
    error.code = code;
    error.fields = body?.error?.fields ?? [];
    error.issues = body?.error?.issues ?? [];
    throw error;
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    if (attempt < 3 && document.visibilityState !== "hidden" && !opsIdleSleeping) {
      await sleep(400 * 2 ** attempt);
      if (document.visibilityState !== "hidden" && !opsIdleSleeping) {
        return api(path, options, attempt + 1);
      }
    }
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(apiErrorMessage(body, res.status));
    err.status = res.status;
    err.code = apiErrorCode(body);
    err.fields = body?.error?.fields ?? [];
    err.issues = body?.error?.issues ?? [];
    throw err;
  }
  if (sessionActive) markLiveUpdated();
  return body;
}

function showOfflineBanner(visible) {
  let banner = document.getElementById("offline-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "offline-banner";
    banner.className = "banner warn hidden";
    banner.textContent = "Reconnecting to Vonix API…";
    document.body.prepend(banner);
  }
  banner.classList.toggle("hidden", !visible);
}

function esc(value) {
  return String(value ?? "—").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtAmd(value) {
  return `${Number(value ?? 0).toLocaleString("en-US")} AMD`;
}

/** Reads an image File's intrinsic pixel dimensions via an object URL. */
function readImageDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode the image."));
    };
    img.src = url;
  });
}

function fmtDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

/* ---------- Views ---------- */

const SECTOR_TABS = [
  { id: "all", label: "All" },
  { id: "Consumer KYC", label: "Consumer KYC" },
  { id: "Rides", label: "Rides" },
  { id: "Cargo & Moped", label: "Cargo & Moped" },
  { id: "Restaurant", label: "Restaurant" },
  { id: "Grocery", label: "Grocery" },
  { id: "Pharmacy", label: "Pharmacy" },
  { id: "Shop", label: "Shop" },
  { id: "Beauty", label: "Beauty" },
];

let queueItems = [];
let queueSearch = "";
let queueSector = "all";
let queueStatus = "PENDING_REVIEW";
let queueCounts = {};
let queueSearchTimer = null;

function queueItemMatches(item) {
  if (queueSector !== "all" && item.sector !== queueSector) return false;
  if (!queueSearch) return true;
  const q = queueSearch.toLowerCase();
  return [item.name, item.contact, item.accountId, item.kind, item.sector, item.tier, item.detail]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

function verificationRow(item, reviewerId) {
  const accountId = item.accountId;
  const docs = (item.documents || []).map((d) =>
    d.openable
      ? `<button type="button" class="doc-chip doc-link" data-doc="${esc(d.id || "")}" data-case="${esc(item.caseId || "")}" title="Open document">${esc(d.type)} · ${esc(d.status)}</button>`
      : `<span class="doc-chip">${esc(d.type)} · ${esc(d.status)}</span>`).join("");
  const noKycDocs = !(item.documents && item.documents.length > 0);
  const advisory = item.aiAdvisory && typeof item.aiAdvisory === "object"
    ? `Available · ${esc(item.aiAdvisory.status || "review required")}`
    : "Not provided";
  return `
    <tr data-account="${esc(accountId)}" data-case="${esc(item.caseId)}">
      <td><strong>${esc(item.name)}</strong>${item.detail ? `<br/><span class="muted">${esc(item.detail)}</span>` : ""}<br/>
        <span class="muted">${esc(accountId || "")} · ${esc(item.contact || "—")}</span></td>
      <td><span class="pill">${esc(item.kind)}</span><br/>
        <span class="muted">${esc(item.activity || item.sector || "—")}</span></td>
      <td><span class="pill accent">${esc(item.source || "—")}</span></td>
      <td>${docs || '<span class="muted">none uploaded</span>'}</td>
      <td><span class="pill">${advisory}</span><br/><span class="muted">Human OPS decision required</span></td>
      <td>${fmtDate(item.submittedAt)}</td>
      <td><span class="pill ${item.status === "ON_HOLD" ? "warn" : item.status === "APPROVED" ? "ok" : item.status === "DECLINED" ? "bad" : ""}">${esc(item.status)}</span></td>
      <td><div class="row-actions">
        <button class="btn small ghost" data-act="registration">Inspect</button>
        ${item.status === "PENDING_REVIEW" || item.status === "ON_HOLD" ? `
          <button class="btn small approve" data-act="approve"${noKycDocs ? ' disabled title="No KYC docs uploaded — use Put on Hold or Decline instead"' : ''}>Approve &amp; Activate</button>
          <button class="btn small ghost" data-act="hold-toggle">Put on Hold</button>
          <button class="btn small reject" data-act="reject-toggle">Decline</button>` : ""}
      </div>
      <div class="hold-box hidden" data-hold-box style="margin-top:8px">
        <select multiple data-hold-items class="drawer-input" aria-label="Items to re-upload">
          ${["SELFIE","GOVERNMENT_ID_FRONT","GOVERNMENT_ID_BACK","DRIVER_LICENSE","VEHICLE_REGISTRATION","BUSINESS_LICENSE","TAX_REGISTRATION","STOREFRONT_PHOTO"].map((item) => `<option value="${item}">${item.replaceAll("_"," ")}</option>`).join("")}
        </select>
        <textarea data-hold-message class="drawer-input" placeholder="Required message to applicant"></textarea>
        <textarea data-hold-note class="drawer-input" placeholder="Required internal audit note"></textarea>
        <button class="btn small ghost" data-act="hold">Save hold</button>
      </div>
      <div class="reject-box hidden" data-reject-box>
        <select data-reason>
          ${["Invalid or expired ID document","Selfie does not match ID photo","Suspected altered or fraudulent document","Ineligible vehicle or missing license","Duplicate or previously suspended account","Incomplete or invalid business registration","Other"].map((reason) => `<option>${esc(reason)}</option>`).join("")}
        </select>
        <textarea data-decline-reason class="drawer-input" placeholder="Custom decline reason (shown to applicant)"></textarea>
        <textarea data-audit-note class="drawer-input" placeholder="Required internal audit note"></textarea>
        <button class="btn small reject" data-act="reject">Decline with reason</button>
      </div></td>
    </tr>`;
}

function openDocumentViewer(docId, caseId) {
  let overlay = document.getElementById("doc-viewer-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "doc-viewer-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;z-index:9999;cursor:zoom-out";
    overlay.innerHTML = `<img alt="Document" style="max-width:92vw;max-height:92vh;border-radius:8px;background:#fff" /><iframe title="KYC document" style="display:none;width:92vw;height:92vh;border:0;border-radius:8px;background:#fff"></iframe>`;
    overlay.addEventListener("click", () => overlay.remove());
    document.body.appendChild(overlay);
  }
  const img = overlay.querySelector("img");
  const frame = overlay.querySelector("iframe");
  img.src = "";
  img.alt = "Loading document…";
  frame.src = "about:blank";
  frame.style.display = "none";
  img.style.display = "block";
  api(`/admin/verification/review-cases/${encodeURIComponent(caseId)}/documents/${encodeURIComponent(docId)}/url`)
    .then((r) => {
      if (r.contentType === "application/pdf") {
        img.style.display = "none";
        frame.src = r.url;
        frame.style.display = "block";
      } else {
        img.src = r.url;
        img.alt = "KYC document";
      }
    })
    .catch((err) => { img.alt = `Failed to load: ${err.message}`; });
}

/** Open an already-signed image/PDF URL in the shared document lightbox. */
function openUrlViewer(url, contentType) {
  if (!url) return;
  let overlay = document.getElementById("doc-viewer-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "doc-viewer-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;z-index:9999;cursor:zoom-out";
    overlay.innerHTML = `<img alt="Document" style="max-width:92vw;max-height:92vh;border-radius:8px;background:#fff" /><iframe title="KYC document" style="display:none;width:92vw;height:92vh;border:0;border-radius:8px;background:#fff"></iframe>`;
    overlay.addEventListener("click", () => overlay.remove());
    document.body.appendChild(overlay);
  }
  const img = overlay.querySelector("img");
  const frame = overlay.querySelector("iframe");
  if (contentType === "application/pdf") {
    img.style.display = "none";
    frame.src = url;
    frame.style.display = "block";
  } else {
    frame.style.display = "none";
    frame.src = "about:blank";
    img.style.display = "block";
    img.src = url;
    img.alt = "KYC document";
  }
}

function kvRows(rows) {
  return rows
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(([label, value]) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid var(--line, #e5e7eb)"><span class="muted">${esc(label)}</span><strong style="text-align:right;overflow-wrap:anywhere;font-weight:600">${esc(String(value))}</strong></div>`)
    .join("");
}

/**
 * Structured, two-column detail cards for the KYC Inspect drawer. Replaces the
 * raw JSON dump with readable Applicant / Vehicle-or-Business / Source cards.
 * The Raw JSON remains available in a collapsed <details>.
 */
function renderKycProfileCards(host, data, queueItem) {
  if (!host) return;
  const applicant = data?.applicant || {};
  const details = data?.registrationDetails || {};
  const driver = applicant.driver || null;
  const merchant = applicant.merchant || null;
  const fleet = applicant.fleet || null;
  const roles = Array.isArray(applicant.roles) ? applicant.roles.join(", ") : applicant.roles;

  const applicantCard = `
    <div class="card" style="margin:0">
      <strong>Applicant Info</strong>
      <div style="margin-top:8px">${kvRows([
        ["Name", [applicant.firstName, applicant.lastName].filter(Boolean).join(" ")],
        ["Account ID", applicant.accountId],
        ["Email", applicant.email],
        ["Phone", applicant.phone],
        ["Roles", roles],
        ["Owner name", details.ownerName],
      ])}</div>
    </div>`;

  const businessRows = merchant
    ? [
        ["Business name", merchant.businessName || details.businessName],
        ["Category", merchant.category || details.category],
        ["Address", merchant.address || details.businessAddress],
        ["Tax ID (TIN)", details.taxId],
        ["Owner ID", details.ownerIdNumber],
        ["Shop activity", details.shopActivity],
      ]
    : fleet
      ? [
          ["Fleet name", fleet.name || details.businessName],
          ["Fleet capacity", fleet.fleetCapacity ?? details.fleetCapacity],
          ["Tax ID (TIN)", details.taxId],
        ]
      : [
          ["Vehicle type", details.vehicleType || driver?.vehicleType],
          ["Make / model", details.vehicleMakeModel || [driver?.vehicleMake, driver?.vehicleModel].filter(Boolean).join(" ")],
          ["Plate", details.plateNumber || driver?.vehicleRegistration],
          ["Color", details.vehicleColor || driver?.vehicleColor],
        ];
  const businessCard = `
    <div class="card" style="margin:0">
      <strong>${merchant ? "Business Info" : fleet ? "Fleet Info" : "Vehicle Info"}</strong>
      <div style="margin-top:8px">${kvRows(businessRows)}</div>
    </div>`;

  const sourceCard = `
    <div class="card" style="margin:0;grid-column:1/-1">
      <strong>Registration Source &amp; Status</strong>
      <div style="margin-top:8px">${kvRows([
        ["Source", queueItem?.source],
        ["Applicant role", queueItem?.applicantRole || queueItem?.kind],
        ["Sector", queueItem?.sector],
        ["Verification status", applicant.verificationStatus],
        ["Review status", queueItem?.status],
        ["Submitted", queueItem?.submittedAt ? fmtDate(queueItem.submittedAt) : ""],
        ["Hold items", Array.isArray(queueItem?.holdChecklist) ? queueItem.holdChecklist.join(", ") : ""],
        ["Applicant message", queueItem?.applicantMessage],
        ["Rejection reason", queueItem?.rejectionReason],
      ])}</div>
    </div>`;

  host.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">${applicantCard}${businessCard}${sourceCard}</div>`;
}

async function openKycRegistrationDetails(accountId, queueItem) {
  let overlay = document.getElementById("kyc-registration-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "kyc-registration-overlay";
    overlay.className = "drawer-overlay";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `<div class="drawer"><div class="empty">Loading application details…</div></div>`;
  overlay.onclick = (event) => {
    if (event.target === overlay) overlay.classList.add("hidden");
  };
  try {
    const data = await api(
      `/admin/verification/accounts/${encodeURIComponent(accountId)}/registration-details`,
    );
    const drawer = overlay.querySelector(".drawer");
    drawer.innerHTML = `
      <div class="drawer-head">
        <div><h3>Applicant verification</h3><span class="muted">${esc(accountId)} · ${esc(queueItem?.source || "—")}</span></div>
        <button class="btn ghost small" id="kyc-registration-close">Close</button>
      </div>
      <div class="drawer-body">
        <div class="card">
          <h3>Applicant profile &amp; submitted form</h3>
          <div id="kyc-registration-cards"></div>
          <details style="margin-top:12px">
            <summary class="muted" style="cursor:pointer;font-size:12px">Raw JSON</summary>
            <pre id="kyc-registration-json" class="muted" style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px"></pre>
          </details>
        </div>
        <div class="card" style="margin-top:12px">
          <h3>Documents &amp; live selfie</h3>
          <div id="kyc-document-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px"></div>
        </div>
        <div class="card" style="margin-top:12px">
          <strong>AI Advisory Check — Human OPS Decision Required</strong>
          <pre id="kyc-advisory" class="muted" style="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0"></pre>
        </div>
        ${queueItem?.status === "PENDING_REVIEW" || queueItem?.status === "ON_HOLD" ? `
        <div class="card" style="margin-top:12px">
          <h3>Decline Application</h3>
          <select id="kyc-drawer-reason" class="drawer-input" style="width:100%;margin-bottom:8px">
            ${["Invalid or expired ID document","Selfie does not match ID photo","Suspected altered or fraudulent document","Ineligible vehicle or missing license","Duplicate or previously suspended account","Incomplete or invalid business registration","Other"].map((reason) => `<option>${esc(reason)}</option>`).join("")}
          </select>
          <textarea id="kyc-drawer-custom-reason" class="drawer-input" placeholder="Custom decline reason (shown to applicant)" style="width:100%;margin-bottom:8px"></textarea>
          <textarea id="kyc-drawer-audit-note" class="drawer-input" placeholder="Required internal audit note" style="width:100%;margin-bottom:8px"></textarea>
          <button class="btn small reject" id="kyc-drawer-decline">Decline with reason</button>
        </div>` : ""}
      </div>`;
    renderKycProfileCards(drawer.querySelector("#kyc-registration-cards"), data, queueItem);
    drawer.querySelector("#kyc-registration-json").textContent =
      JSON.stringify(
        {
          applicant: data.applicant ?? null,
          registrationDetails: data.registrationDetails ?? null,
          profile: queueItem?.profile ?? null,
          status: queueItem?.status ?? null,
          holdChecklist: queueItem?.holdChecklist ?? null,
          applicantMessage: queueItem?.applicantMessage ?? null,
          rejectionReason: queueItem?.rejectionReason ?? null,
        },
        null,
        2,
      );
    drawer.querySelector("#kyc-advisory").textContent = queueItem?.aiAdvisory
      ? JSON.stringify(queueItem.aiAdvisory, null, 2)
      : "Advisory analysis is not available for this application. No automated approval or decline has been applied.";
    drawer.querySelector("#kyc-registration-close").onclick = () =>
      overlay.classList.add("hidden");
    const drawerDecline = drawer.querySelector("#kyc-drawer-decline");
    if (drawerDecline) {
      drawerDecline.onclick = async () => {
        const presetReason = drawer.querySelector("#kyc-drawer-reason").value.trim();
        const customReason = drawer.querySelector("#kyc-drawer-custom-reason").value.trim();
        const auditNote = drawer.querySelector("#kyc-drawer-audit-note").value.trim();
        if (!auditNote) return alert("An audit note is required.");
        const declineReason = customReason || presetReason || "Declined by KYC review";
        drawerDecline.disabled = true;
        try {
          await api("/admin/verification/reject", {
            method: "POST",
            body: JSON.stringify({ accountId, verifiedByWorkerId: staffSub, reason: `${declineReason}: ${auditNote}` }),
          });
          overlay.classList.add("hidden");
          await refreshQueue(document.getElementById("verification-root") || document);
        } catch (err) {
          alert(`Reject failed: ${err.message}`);
          drawerDecline.disabled = false;
        }
      };
    }
    const documentGrid = drawer.querySelector("#kyc-document-grid");
    const documents = queueItem?.documents || [];
    if (!documents.length) {
      documentGrid.textContent = "No documents have been uploaded.";
    } else {
      documentGrid.innerHTML = documents.map((document, index) => `
        <div class="card" style="margin:0;padding:10px">
          <strong>${esc(document.type || "Document")}</strong>
          <div class="muted" style="font-size:12px;margin:4px 0 8px">${esc(document.status || "—")}</div>
          <div data-preview-state="${index}" class="muted">Loading secure preview…</div>
          <img data-preview-image="${index}" alt="${esc(document.type || "KYC document")}" style="display:none;width:100%;max-height:240px;object-fit:contain;background:#f1f5f9;border-radius:8px;cursor:zoom-in" />
          <button type="button" class="btn small ghost" data-preview-open="${index}">Open full document</button>
        </div>`).join("");
      documents.forEach(async (document, index) => {
        try {
          const preview = await api(
            `/admin/verification/review-cases/${encodeURIComponent(queueItem.caseId)}/documents/${encodeURIComponent(document.id)}/url`,
          );
          const state = documentGrid.querySelector(`[data-preview-state="${index}"]`);
          const image = documentGrid.querySelector(`[data-preview-image="${index}"]`);
          if (preview.contentType?.startsWith("image/")) {
            image.src = preview.url;
            image.style.display = "block";
            state.textContent = "";
          } else {
            state.textContent = preview.contentType === "application/pdf"
              ? "PDF document — open to inspect."
              : "Document preview available — open to inspect.";
          }
          documentGrid.querySelector(`[data-preview-open="${index}"]`).onclick =
            () => openDocumentViewer(document.id, queueItem.caseId);
          image.onclick = () => openDocumentViewer(document.id, queueItem.caseId);
        } catch (error) {
          const state = documentGrid.querySelector(`[data-preview-state="${index}"]`);
          state.textContent = error.message || "Secure preview is unavailable.";
        }
      });
    }
  } catch (error) {
    overlay.querySelector(".drawer").innerHTML =
      `<div class="empty">${esc(error.message || "Could not load application details.")}</div>`;
  }
}

function bindVerificationRows(root, reviewerId) {
  root.querySelectorAll("[data-doc]").forEach((chip) => {
    chip.addEventListener("click", () =>
      openDocumentViewer(chip.dataset.doc, chip.dataset.case),
    );
  });
  root.querySelectorAll("tr[data-account]").forEach((row) => {
    const accountId = row.dataset.account;
    const queueItem = queueItems.find((item) => item.caseId === row.dataset.case);
    row.addEventListener("click", (event) => {
      if (event.target.closest("button, select, textarea, input")) return;
      void openKycRegistrationDetails(accountId, queueItem);
    });
    row.querySelector('[data-act="registration"]').addEventListener("click", () => {
      void openKycRegistrationDetails(accountId, queueItem);
    });
    row.querySelector('[data-act="approve"]')?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      if (!window.confirm(`Confirm KYC and activate ${accountId} in Vonix Business?`)) return;
      btn.disabled = true;
      try {
        await api("/admin/verification/manual-approve", {
          method: "POST",
          body: JSON.stringify({ accountId, verifiedByWorkerId: reviewerId }),
        });
        await refreshQueue(root);
      } catch (err) {
        if (err.code === "KYC_DOCUMENTS_REQUIRED") {
          alert("No KYC documents have been uploaded. Put the application on Hold or Decline it instead of approving.");
        } else {
          alert(`Approve failed: ${err.message}`);
        }
        btn.disabled = false;
      }
    });
    row.querySelector('[data-act="reject-toggle"]')?.addEventListener("click", () => {
      row.querySelector("[data-reject-box]").classList.toggle("hidden");
    });
    row.querySelector('[data-act="hold-toggle"]')?.addEventListener("click", () => {
      row.querySelector("[data-hold-box]").classList.toggle("hidden");
    });
    row.querySelector('[data-act="hold"]')?.addEventListener("click", async (e) => {
      const checklist = Array.from(row.querySelector("[data-hold-items]").selectedOptions, (option) => option.value);
      const message = row.querySelector("[data-hold-message]").value.trim();
      const reviewerNote = row.querySelector("[data-hold-note]").value.trim();
      if (!checklist.length || !message || !reviewerNote) {
        alert("Select at least one item and provide both the applicant message and audit note.");
        return;
      }
      e.target.disabled = true;
      try {
        await api("/admin/verification/hold", {
          method: "POST",
          body: JSON.stringify({ accountId, checklist, message, reviewerNote }),
        });
        await refreshQueue(root);
      } catch (err) {
        alert(`Hold failed: ${err.message}`);
        e.target.disabled = false;
      }
    });
    row.querySelector('[data-act="reject"]')?.addEventListener("click", async (e) => {
      const presetReason = row.querySelector("[data-reason]").value.trim();
      const customReason = row.querySelector("[data-decline-reason]").value.trim();
      const auditNote = row.querySelector("[data-audit-note]").value.trim();
      if (!auditNote) return alert("An audit note is required.");
      const declineReason = customReason || presetReason || "Declined by KYC review";
      e.target.disabled = true;
      try {
        await api("/admin/verification/reject", {
          method: "POST",
          body: JSON.stringify({ accountId, verifiedByWorkerId: reviewerId, reason: `${declineReason}: ${auditNote}` }),
        });
        await refreshQueue(root);
      } catch (err) {
        alert(`Reject failed: ${err.message}`);
        e.target.disabled = false;
      }
    });
  });
}

function paintVerification(root, reviewerId) {
  const results = root.querySelector("#queue-results") || root;
  const visible = queueItems.filter(queueItemMatches);
  if (!visible.length) {
    results.innerHTML = `<div class="card empty">${queueItems.length ? "No applicants match the current filters." : "No pending applications."}</div>`;
    return;
  }
  results.innerHTML = `<div class="card"><table>
    <thead><tr><th>Applicant &amp; Business</th><th>Role / Activity</th><th>Source</th><th>Docs &amp; Selfie</th><th>AI Advisory Check</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>${visible.map((item) => verificationRow(item, reviewerId)).join("")}
    </tbody></table></div>`;
  bindVerificationRows(results, reviewerId);
}

async function openKycScanModal(root, options = {}) {
  const inlineHost = options.inlineHost;
  let overlay;
  if (inlineHost) {
    overlay = document.createElement("div");
    overlay.className = "card";
    inlineHost.replaceChildren(overlay);
  } else {
    overlay = document.getElementById("kyc-scan-overlay");
  }
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "kyc-scan-overlay";
    overlay.className = "drawer-overlay";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `<div class="drawer" style="max-width:${inlineHost ? "none" : "420px"}"><div class="empty">Creating scan session…</div></div>`;
  if (!inlineHost) {
    overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add("hidden"); };
  }
  try {
    const { token, pairingCode, scanPath, expiresAt } = await api("/admin/kyc/scan-sessions", {
      method: "POST",
      body: JSON.stringify({
        ...(options.targetUserId ? { targetUserId: options.targetUserId } : {}),
        ...(options.partnerRole ? { applicantRole: options.partnerRole } : {}),
        ...(options.note ? { note: options.note } : {}),
      }),
    });
    const origin = location.origin;
    const url = `${origin}${scanPath}`;
    const qr = await api(`/admin/kyc/scan-sessions/${encodeURIComponent(token)}/qr`, {
      method: "POST",
      body: JSON.stringify({ url }),
    });
    overlay.querySelector(".drawer").innerHTML = `
      <h3 style="margin-bottom:8px">Scan KYC documents with phone</h3>
      <p class="muted" style="font-size:13px">Point the phone camera at this QR code. The phone will show a pairing code — approve it below before any uploads are accepted.</p>
      ${options.partnerRole && KYC_DOCUMENT_CHECKLISTS[options.partnerRole]
        ? `<p class="muted" style="font-size:12px;margin:8px 0"><strong>Required checklist:</strong> ${KYC_DOCUMENT_CHECKLISTS[options.partnerRole].map(esc).join(" · ")}</p>`
        : ""}
      <div style="text-align:center;margin:12px 0">
        <img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}" alt="KYC scan QR" style="border-radius:12px" />
      </div>
      <p class="muted" style="font-size:12px;word-break:break-all">${esc(url)}</p>
      <div style="text-align:center;margin:10px 0;padding:10px;border:2px dashed #4f8cff;border-radius:12px;background:rgba(79,140,255,.08)">
        <div class="muted" style="font-size:11px;letter-spacing:1px;text-transform:uppercase">Pairing code</div>
        <div style="font-size:26px;font-weight:800;letter-spacing:4px;color:#4f8cff">${esc(pairingCode || "———")}</div>
        <div class="muted" style="font-size:11px">Expires ${fmtDate(expiresAt)}</div>
      </div>
      <div id="kyc-scan-status" class="empty">Waiting for phone…</div>
      <div id="kyc-incoming" style="display:none;margin-top:10px;padding:12px;border:1px solid #f59e0b55;border-radius:12px;background:rgba(245,158,11,.08)">
        <div style="font-weight:700;color:#f59e0b;margin-bottom:6px">📲 Incoming Phone Scan Request</div>
        <div id="kyc-device" class="muted" style="font-size:12px;margin-bottom:8px"></div>
        <div style="font-size:22px;font-weight:800;letter-spacing:3px;color:#f59e0b;margin-bottom:8px" id="kyc-incoming-code"></div>
        <button class="btn primary" id="kyc-approve" style="width:100%">Approve Phone Scan</button>
        <button class="btn" id="kyc-reject" style="width:100%;margin-top:6px">Reject</button>
      </div>
      <div id="kyc-finish-wrap" style="display:none;margin-top:10px">
        <button class="btn" id="kyc-finish" style="width:100%">Finish &amp; Burn Link</button>
      </div>
      <div id="kyc-submit-wrap" style="display:none;margin-top:10px">
        <button class="btn primary" id="kyc-submit" style="width:100%">Submit to KYC</button>
      </div>
      <div id="kyc-extract-wrap" style="display:none;margin-top:10px">
        <button class="btn" id="kyc-extract" style="width:100%">Auto-Fill Profile from Scanned Docs</button>
        <pre id="kyc-extract-out" class="muted" style="display:none;font-size:11px;white-space:pre-wrap;background:rgba(127,127,127,.08);padding:8px;border-radius:8px;margin-top:8px"></pre>
      </div>`;
    let approved = false;
    let extractedFields = {};
    const fileListHtml = (files) => files.map((f, i) =>
      `<div class="muted" style="font-size:12px;margin-top:4px">📄 ${esc(f.name)} (${Math.round((f.size || 0) / 1024)} KB) <a href="#" data-kycfile="${i}" style="color:#4f8cff">view</a></div>`).join("");
    const bindFileLinks = () => {
      overlay.querySelectorAll("[data-kycfile]").forEach((a) => {
        a.addEventListener("click", async (e) => {
          e.preventDefault();
          try {
            const r = await api(`/admin/kyc/scan-sessions/${token}/files/${a.dataset.kycfile}/url`);
            window.open(r.url, "_blank", "noopener");
          } catch (err) { alert(err.message); }
        });
      });
    };
    const poll = setInteractiveInterval(async () => {
      try {
        const s = await api(`/admin/kyc/scan-sessions/${token}`);
        const box = overlay.querySelector("#kyc-scan-status");
        const incoming = overlay.querySelector("#kyc-incoming");
        const finishWrap = overlay.querySelector("#kyc-finish-wrap");
        if (!box || !overlay.isConnected) { clearInterval(poll); return; }
        const files = s.files || [];
        if (s.status === "COMPLETED" && options.targetUserId) {
          approved = true;
          if (incoming) incoming.style.display = "none";
          box.innerHTML = `<div class="pill ok">Phone upload complete — ${files.length} document(s) ready for partner KYC</div>${fileListHtml(files)}`;
          bindFileLinks();
          if (finishWrap) finishWrap.style.display = "none";
          const submitWrap = overlay.querySelector("#kyc-submit-wrap");
          if (submitWrap) submitWrap.style.display = files.length ? "block" : "none";
          const extractWrap = overlay.querySelector("#kyc-extract-wrap");
          if (extractWrap) extractWrap.style.display = files.length ? "block" : "none";
          clearInterval(poll);
          return;
        }
        if (s.status === "KYC_SUBMITTED" || s.status === "COMPLETED" || s.status === "EXPIRED" || s.status === "REJECTED") {
          clearInterval(poll);
          box.innerHTML = `<div class="pill ${s.status === "COMPLETED" ? "ok" : "warn"}">${esc(s.status)} — ${files.length} file(s)</div>
            ${fileListHtml(files)}
            <button class="btn btn-sm" id="kyc-scan-close" style="margin-top:10px">Close</button>`;
          bindFileLinks();
          overlay.querySelector("#kyc-scan-close")?.addEventListener("click", () => overlay.classList.add("hidden"));
          return;
        }
        if (s.status === "APPROVED") {
          approved = true;
          if (incoming) incoming.style.display = "none";
          box.innerHTML = files.length
            ? `<div class="pill ok">Camera unlocked on phone — ${files.length} photo(s) received</div>${fileListHtml(files)}`
            : `<div class="pill ok">Camera unlocked on phone — waiting for photos…</div>`;
          bindFileLinks();
          if (finishWrap) finishWrap.style.display = files.length && !options.targetUserId ? "block" : "none";
          const submitWrap = overlay.querySelector("#kyc-submit-wrap");
          if (submitWrap) submitWrap.style.display = files.length && options.targetUserId ? "block" : "none";
          const extractWrap = overlay.querySelector("#kyc-extract-wrap");
          if (extractWrap) extractWrap.style.display = files.length ? "block" : "none";
          return;
        }
        // PENDING_APPROVAL — show the incoming request card once the phone checks in
        if (s.phoneOpenedAt || s.deviceInfo) {
          const d = s.deviceInfo || {};
          if (incoming) incoming.style.display = "block";
          overlay.querySelector("#kyc-device").textContent =
            `Phone checked in — ${d.kind || "device"} · IP ${d.ipMasked || "?"}`;
          overlay.querySelector("#kyc-incoming-code").textContent = s.pairingCode || "";
          box.innerHTML = `<div class="pill warn">Waiting for operator approval…</div>`;
        } else {
          if (incoming) incoming.style.display = "none";
          box.innerHTML = `<div class="pill">Waiting for phone to open the scan page…</div>`;
        }
      } catch { /* keep polling */ }
    }, 2000);
    overlay.querySelector("#kyc-approve")?.addEventListener("click", async () => {
      try {
        await api(`/admin/kyc/scan-sessions/${token}/approve`, { method: "POST", body: "{}" });
        approved = true;
        const incoming = overlay.querySelector("#kyc-incoming");
        if (incoming) incoming.style.display = "none";
        overlay.querySelector("#kyc-scan-status").innerHTML = `<div class="pill ok">Approved — camera unlocked on phone</div>`;
      } catch (e) { alert(e.message); }
    });
    overlay.querySelector("#kyc-reject")?.addEventListener("click", async () => {
      try {
        await api(`/admin/kyc/scan-sessions/${token}/reject`, { method: "POST", body: "{}" });
        clearInterval(poll);
        overlay.querySelector("#kyc-scan-status").innerHTML = `<div class="pill warn">Rejected</div>`;
        const incoming = overlay.querySelector("#kyc-incoming");
        if (incoming) incoming.style.display = "none";
      } catch (e) { alert(e.message); }
    });
    overlay.querySelector("#kyc-extract")?.addEventListener("click", async () => {
      const out = overlay.querySelector("#kyc-extract-out");
      const btn = overlay.querySelector("#kyc-extract");
      try {
        btn.disabled = true;
        btn.textContent = "Extracting…";
        const r = await api(`/admin/kyc/scan-sessions/${token}/extract`, { method: "POST", body: "{}" });
        extractedFields = r.fields && typeof r.fields === "object" ? r.fields : {};
        out.style.display = "block";
        out.textContent = JSON.stringify(extractedFields, null, 2) + "\n\n" + (r.note || "");
        // Auto-fill the Create Partner form with the OCR result so staff do not
        // retype identity/business fields. Only empty inputs are written.
        if (activeCreateFormControls && typeof activeCreateFormControls.applyFields === "function") {
          activeCreateFormControls.applyFields(extractedFields);
          const filledCount = Object.values(extractedFields).filter(
            (value) => typeof value === "string" && value.trim(),
          ).length;
          if (filledCount > 0) {
            out.textContent += `\n\nApplied ${filledCount} field(s) to the Create Partner form. Review and edit before submitting.`;
          }
        }
      } catch (e) {
        if (out) { out.style.display = "block"; out.textContent = e.message; }
      } finally {
        btn.disabled = false;
        btn.textContent = "Auto-Fill Profile from Scanned Docs";
      }
    });
    overlay.querySelector("#kyc-submit")?.addEventListener("click", async () => {
      const btn = overlay.querySelector("#kyc-submit");
      btn.disabled = true;
      btn.textContent = "Submitting securely…";
      try {
        const result = await api(`/admin/kyc/scan-sessions/${token}/submit`, {
          method: "POST",
          body: JSON.stringify({ extractedFields }),
        });
        clearInterval(poll);
        overlay.querySelector("#kyc-scan-status").innerHTML =
          `<div class="pill ok">KYC submitted · ${Number(result.documentCount) || 0} document(s) · pending review</div>`;
        overlay.querySelector("#kyc-submit-wrap").style.display = "none";
        options.onSubmitted?.();
      } catch (e) {
        const box = overlay.querySelector("#kyc-scan-status");
        if (box) box.innerHTML = `<div class="pill warn">${esc(e.message)}</div>`;
        btn.disabled = false;
        btn.textContent = "Submit to KYC";
      }
    });
    overlay.querySelector("#kyc-finish")?.addEventListener("click", async () => {
      try {
        await api(`/admin/kyc/scan-sessions/${token}/finish`, { method: "POST", body: "{}" });
        clearInterval(poll);
        overlay.querySelector("#kyc-scan-status").innerHTML = `<div class="pill ok">Link burned — session closed</div>`;
        const finishWrap = overlay.querySelector("#kyc-finish-wrap");
        if (finishWrap) finishWrap.style.display = "none";
      } catch (e) { alert(e.message); }
    });
  } catch (err) {
    overlay.querySelector(".drawer").innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function refreshQueue(root) {
  const params = new URLSearchParams({ status: queueStatus });
  if (queueSearch) params.set("q", queueSearch);
  const data = await api(`/admin/verification/review-cases?${params}`);
  queueCounts = data.counts || {};
  queueItems = (data.queue || []).map((item) => ({
    caseId: item.caseId,
    accountId: item.accountId,
    name: item.applicant,
    detail: item.businessName,
    activity: item.sector,
    contact: item.contact,
    kind: item.applicantRole,
    sector: item.sector,
    source: item.source,
    status: item.status,
    submittedAt: item.submittedAt,
    profile: item.profile,
    holdChecklist: item.holdChecklist,
    applicantMessage: item.applicantMessage,
    rejectionReason: item.rejectionReason,
    aiAdvisory: item.aiAdvisory,
    documents: (item.documents || []).map((document) => ({
      id: document.id,
      type: document.kind,
      status: document.status,
      caseId: item.caseId,
      openable: true,
    })),
  }));
  paintVerification(root, staffSub);
}

async function renderVerification(root) {
  root.innerHTML = `<div class="empty">Loading queue…</div>`;
  await refreshQueue(root);
  const reviewerId = staffSub;

  const toolbar = document.createElement("div");
  toolbar.className = "queue-toolbar";
  toolbar.innerHTML = `
    <input type="search" id="queue-search" placeholder="Search name, email, phone, account ID, tier…" />
    <div class="sector-tabs" id="queue-status-tabs">
      ${[
        ["PENDING_REVIEW", "Pending Review"],
        ["ON_HOLD", "On Hold"],
        ["APPROVED", "Approved"],
        ["DECLINED", "Declined"],
        ["ALL", "All"],
      ].map(([status, label]) => {
        const count = status === "ALL"
          ? Object.values(queueCounts).reduce((total, value) => total + Number(value || 0), 0)
          : Number(queueCounts[status] || 0);
        return `<button class="sector-tab ${queueStatus === status ? "active" : ""}" data-status="${status}">${label}<span class="muted" style="margin-left:5px">${count}</span></button>`;
      }).join("")}
    </div>
    <div class="sector-tabs">${SECTOR_TABS.map((t) =>
      `<button class="sector-tab ${queueSector === t.id ? "active" : ""}" data-sector="${t.id}">${t.label}</button>`).join("")}
    </div>
    <div id="queue-results"></div>
    <p class="muted" style="margin-top:10px">AI checks are advisory only. Every application requires a human OPS decision.</p>`;
  root.innerHTML = "";
  root.appendChild(toolbar);
  paintVerification(root, reviewerId);

  toolbar.querySelector("#queue-search").addEventListener("input", (e) => {
    clearTimeout(queueSearchTimer);
    queueSearch = e.target.value.trim();
    queueSearchTimer = setTimeout(() => refreshQueue(root).catch((err) => {
      toolbar.querySelector("#queue-results").innerHTML = `<div class="card empty">${esc(err.message)}</div>`;
    }), 250);
  });
  toolbar.querySelectorAll("[data-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      queueStatus = btn.dataset.status;
      toolbar.querySelectorAll("[data-status]").forEach((b) => b.classList.toggle("active", b === btn));
      void refreshQueue(root);
    });
  });
  toolbar.querySelectorAll("[data-sector]").forEach((btn) => {
    btn.addEventListener("click", () => {
      queueSector = btn.dataset.sector;
      toolbar.querySelectorAll("[data-sector]").forEach((b) => b.classList.toggle("active", b === btn));
      void refreshQueue(root);
    });
  });
  root._quietRefresh = () => refreshQueue(root);
}

function orderRowsHtml(orders) {
  return (orders || []).slice(0, 50).map((o) => {
    const inDelivery = o.status === "IN_TRANSIT";
    const actions = `
      ${o.isOnHold
        ? `<button class="btn small ghost oc-resume" data-order="${esc(o.id)}">Resume</button>`
        : `<button class="btn small ghost oc-hold" data-order="${esc(o.id)}">Hold</button>`}
      ${!inDelivery
        ? `<button class="btn small ghost oc-cancel" data-order="${esc(o.id)}" style="color:#e5484d">Cancel</button>`
        : `<span class="muted" style="font-size:11px">in delivery — hold only</span>`}`;
    return `<tr data-order-id="${esc(o.id)}"><td>${esc(o.id?.slice(0, 8))}</td><td>${esc(o.type)}</td>
      <td><span class="pill ${o.isOnHold ? "warn" : ""}">${esc(o.status)}${o.isOnHold ? " · HOLD" : ""}</span></td>
      <td>${esc(o.driver ? `${o.driver.user?.firstName ?? ""} ${o.driver.user?.lastName ?? ""}`.trim() || "assigned" : "unassigned")}</td>
      <td>${fmtAmd(o.fareAmd)}</td><td>${esc(o.pickupLabel || "—")}</td><td>${fmtDate(o.createdAt)}</td>
      <td style="white-space:nowrap">${actions}</td></tr>`;
  }).join("") || `<tr><td colspan="8" class="empty">No active orders</td></tr>`;
}

function driverRowsHtml(drivers) {
  return (drivers || []).slice(0, 50).map((d) => `
    <tr data-driver-id="${esc(d.id)}"><td>${esc(`${d.user?.firstName ?? ""} ${d.user?.lastName ?? ""}`.trim() || d.id?.slice(0, 8))}</td>
    <td>${esc(d.vehicleType || "—")}</td><td><span class="pill">${esc(d.serviceTier || "—")}</span></td>
    <td><span class="pill ${d.isVerified ? "ok" : "bad"}">${d.isVerified ? "verified" : "unverified"}</span></td>
    <td>${esc(d.latitude != null ? `${Number(d.latitude).toFixed(4)}, ${Number(d.longitude).toFixed(4)}` : "—")}</td>
    <td>${fmtDate(d.locationRecordedAt ?? d.updatedAt)}</td></tr>`).join("")
    || `<tr><td colspan="6" class="empty">No drivers online</td></tr>`;
}

async function refreshLiveOpsTables() {
  if (document.visibilityState === "hidden" || opsIdleSleeping || isOpsUiBlockingPolling()) return null;
  const ordersBody = document.querySelector('[data-table="orders"] tbody');
  const driversBody = document.querySelector('[data-table="drivers"] tbody');
  if (!ordersBody && !driversBody) return null;
  try {
    const data = await api("/dispatch/admin/overview");
    if (ordersBody) {
      ordersBody.innerHTML = orderRowsHtml(data.orders || []);
      bindOrderControls(document);
      document.querySelector('[data-metric="activeOrders"]')?.replaceChildren(
        document.createTextNode(String((data.orders || []).length)),
      );
    }
    if (driversBody) {
      driversBody.innerHTML = driverRowsHtml(data.drivers || []);
      document.querySelector('[data-metric="onlineDrivers"]')?.replaceChildren(
        document.createTextNode(String((data.drivers || []).length)),
      );
    }
    return data;
  } catch (error) {
    console.warn("Unable to refresh live operations data", error);
    return null;
  }
}

let opsTableRefreshTimer = null;
function scheduleLiveOpsRefresh() {
  if (document.visibilityState === "hidden" || opsIdleSleeping || isOpsUiBlockingPolling()) return;
  if (opsTableRefreshTimer) return;
  opsTableRefreshTimer = setTimeout(() => {
    opsTableRefreshTimer = null;
    if (document.visibilityState === "hidden" || opsIdleSleeping || isOpsUiBlockingPolling()) return;
    void refreshLiveOpsTables();
  }, 400);
}

function bindOrderControls(root) {
  root.querySelectorAll("[data-order]").forEach((btn) => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", async () => {
      const action = btn.classList.contains("oc-hold")
        ? "hold"
        : btn.classList.contains("oc-resume")
          ? "resume"
          : "cancel";
      const reason = window.prompt(`Reason for ${action} (logged to audit):`);
      if (reason === null || reason.trim().length < 3) return;
      try {
        await api(`/dispatch/admin/orders/${btn.dataset.order}/control`, {
          method: "POST",
          body: JSON.stringify({ action, reason: reason.trim() }),
        });
      } catch (err) {
        alert(err.message || "Order control failed.");
      }
      void refreshLiveOpsTables();
    });
  });
}

async function renderOperations(root) {
  root.innerHTML = `<div class="empty">Loading live operations…</div>`;
  const data = await api("/dispatch/admin/overview");
  const drivers = data.drivers || [];
  const orders = data.orders || [];
  const metrics = [
    ["Active orders", orders.length, "activeOrders"],
    ["Online drivers", drivers.length, "onlineDrivers"],
    ["Open tickets", "—", "openTickets"],
    ["Pending verification", "—", "pendingVerification"],
  ];
  root.innerHTML = `
    <div class="grid">${metrics.map(([label, value, key]) => `
      <div class="metric"><div class="value" data-metric="${key}">${value}</div><div class="label">${label}</div></div>`).join("")}
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Active orders</h3>
      <table data-table="orders"><thead><tr><th>Order</th><th>Type</th><th>Status</th><th>Driver</th><th>Fare</th><th>Pickup</th><th>Created</th><th>Actions</th></tr></thead>
      <tbody>${orderRowsHtml(orders)}</tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Online drivers / fleet</h3>
      <table data-table="drivers"><thead><tr><th>Driver</th><th>Vehicle</th><th>Tier</th><th>Verified</th><th>Location</th><th>Last update</th></tr></thead>
      <tbody>${driverRowsHtml(drivers)}</tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Fleet map · live</h3>
      <div class="fleet-filters" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
        ${[["ride","Rides","#0066ff"],["cargo","Cargo","#22d3ee"],["moped","Moped","#4ade80"],["pickup","Pickups","#ffffff"],["dropoff","Dropoffs","#4ade80"],["merchant","Merchants","#fbbf24"],["traffic","Traffic","#f97316"]]
          .map(([cat,label,color]) => `<button class="sector-tab active" data-fleet-cat="${cat}"><span style="color:${color}">●</span> ${label}</button>`).join("")}
      </div>
      <div id="fleet-map" style="height:440px;border-radius:8px;overflow:hidden;background:#0d0d0f"></div>
      <div class="muted" style="margin-top:6px;font-size:11px">
        Live stream · ring color = area congestion
        (<span style="color:#22c55e">green</span> normal ·
        <span style="color:#f97316">orange</span> moderate ·
        <span style="color:#ef4444">red</span> high)
      </div></div>`;
  initFleetMap(data);
  bindFleetFilters();
  bindOrderControls(root);
  connectOpsEvents();
  void renderSurgePanel(root);
  void renderAntifraudPanel(root);
}

const HEAT_COLORS = ["#22c55e", "#84cc16", "#eab308", "#f97316", "#ef4444"];

async function renderSurgePanel(root) {
  const host = document.createElement("div");
  host.innerHTML = `<div class="card"><h3 style="margin-bottom:10px">Zone surge heatmap</h3><div class="empty">Loading…</div></div>`;
  root.appendChild(host);
  try {
    const { zones = [], evaluatedAt } = await api("/admin/security/surge");
    const sorted = [...zones].sort((a, b) => b.multiplier - a.multiplier).slice(0, 40);
    host.innerHTML = `<div class="card"><h3 style="margin-bottom:10px">Zone surge heatmap</h3>
      <p class="muted" style="font-size:12px;margin-bottom:8px">${zones.length} active zones · evaluated ${evaluatedAt ? esc(fmtDate(evaluatedAt)) : "—"}</p>
      <div class="bento-grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">
      ${sorted.map((z) => `
        <div class="card bento" style="border-left:4px solid ${HEAT_COLORS[z.heat] || "#64748b"}">
          <div style="font-weight:700;font-size:13px">×${z.multiplier}</div>
          <div class="muted" style="font-size:11px">${z.onlineDrivers} drivers · ${z.openDemand} open</div>
          <div class="muted" style="font-size:10px">ratio ${z.demandRatio} · heat ${z.heat}/4</div>
        </div>`).join("") || `<div class="empty">No zone data yet — evaluator warms up every 30s</div>`}
      </div></div>`;
  } catch (err) {
    host.innerHTML = `<div class="card"><h3>Zone surge heatmap</h3><div class="empty">${esc(err.message)}</div></div>`;
  }
}

async function renderAntifraudPanel(root) {
  const host = document.createElement("div");
  host.innerHTML = `<div class="card"><h3 style="margin-bottom:10px">Anti-fraud flags</h3><div class="empty">Loading…</div></div>`;
  root.appendChild(host);
  const canWrite = staffRoles.some((r) => ["SUPER_ADMIN", "ADMIN", "SUPPORT_AGENT", "OPERATIONS_MANAGER"].includes(r));
  try {
    const { flags = [] } = await api("/admin/security/antifraud");
    host.innerHTML = `<div class="card"><h3 style="margin-bottom:10px">Anti-fraud flags</h3>
      <table><thead><tr><th>Kind</th><th>Subject</th><th>User</th><th>IP</th><th>When</th><th></th></tr></thead><tbody>
      ${flags.slice(0, 50).map((f) => `
        <tr><td><span class="tag">${esc(f.kind)}</span></td>
        <td class="muted">${esc(f.subjectType)}:${esc((f.subjectId || "").slice(0, 12))}</td>
        <td class="muted">${esc((f.userId || "—").slice(0, 10))}</td>
        <td class="muted">${esc(f.ip || "—")}</td>
        <td class="muted">${fmtDate(f.createdAt)}</td>
        <td>${canWrite ? `<button class="btn small ghost af-dismiss" data-id="${esc(f.id)}">Dismiss</button>` : ""}</td></tr>`).join("")
        || `<tr><td colspan="6" class="empty">No flags — all clear</td></tr>`}
      </tbody></table></div>`;
    host.querySelectorAll(".af-dismiss").forEach((b) => b.addEventListener("click", async () => {
      await api(`/admin/security/antifraud/${b.dataset.id}/dismiss`, { method: "POST", body: "{}" });
      renderAntifraudPanel(root);
    }));
  } catch (err) {
    host.innerHTML = `<div class="card"><h3>Anti-fraud flags</h3><div class="empty">${esc(err.message)}</div></div>`;
  }
}

let opsEventSource = null;
function connectOpsEvents() {
  if (opsEventSource) { opsEventSource.close(); opsEventSource = null; }
  if (!sessionActive || document.visibilityState === "hidden" || opsIdleSleeping) return;
  try {
    opsEventSource = new EventSource(`/v1/admin/events`);
    opsEventSource.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type !== "metrics") return;
      Object.entries({
        activeOrders: msg.activeOrders,
        onlineDrivers: msg.onlineDrivers,
        openTickets: msg.openTickets,
        pendingVerification: msg.pendingVerification,
      }).forEach(([key, value]) => {
        const el = document.querySelector(`[data-metric="${key}"]`);
        if (el) el.textContent = value;
      });
      scheduleLiveOpsRefresh();
    };
    opsEventSource.onerror = () => {
      opsEventSource?.close();
      opsEventSource = null;
    };
  } catch { /* SSE unsupported — 15s polling remains */ }
}

const TOMTOM_KEY = "ZyrEM0WrxrnXc7dX3g8CQ0nVh9HQzUKw";

// Full TomTom basemap — official night style raster + labels, 100% TomTom
// road geometry. Traffic flow tiles render above via external-traffic-raster.
// A Carto Voyager (OSM) raster sits UNDER the TomTom layer so a missing/expired
// TomTom key or a blocked tile request still renders real roads instead of a
// black box, and the background is a neutral slate rather than near-black.
const FLEET_MAP_STYLE = (() => {
  const nightRaster = {
    "raster-opacity": 1,
    "raster-brightness-max": 0.9,
    "raster-saturation": -0.15,
    "raster-contrast": 0.12,
  };
  return {
    version: 8,
    sources: {
      "carto-voyager": {
        type: "raster",
        tiles: [
          "https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
          "https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
          "https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
        ],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors © CARTO",
        maxzoom: 20,
      },
      "tomtom-basemap": {
        type: "raster",
        tiles: [`https://api.tomtom.com/map/1/tile/basic/night/{z}/{x}/{y}.png?key=${TOMTOM_KEY}&tileSize=256`],
        tileSize: 256,
        attribution: "© TomTom",
        maxzoom: 22,
      },
      "tomtom-labels": {
        type: "raster",
        tiles: [`https://api.tomtom.com/map/1/tile/labels/main/{z}/{x}/{y}.png?key=${TOMTOM_KEY}&tileSize=256`],
        tileSize: 256,
        maxzoom: 22,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#1F2937" } },
      { id: "carto-voyager", type: "raster", source: "carto-voyager", minzoom: 0, maxzoom: 20 },
      { id: "tomtom-basemap", type: "raster", source: "tomtom-basemap", paint: nightRaster },
      { id: "tomtom-labels", type: "raster", source: "tomtom-labels", paint: { ...nightRaster, "raster-opacity": 0.95 } },
    ],
  };
})();

let mapLibreLoading = null;
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  if (!mapLibreLoading) {
    mapLibreLoading = new Promise((resolve, reject) => {
      const js = document.createElement("script");
      js.src = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js";
      js.onload = resolve;
      js.onerror = () => reject(new Error("Map library failed to load"));
      document.head.appendChild(js);
    });
  }
  return mapLibreLoading;
}

const DRIVER_SECTOR_COLORS = { ride: "#0066ff", cargo: "#22d3ee", moped: "#4ade80" };

/* ---------- Live fleet map (SSE-driven, in-place patching) ---------- */

const FLEET_CATEGORIES = ["ride", "cargo", "moped", "pickup", "dropoff", "merchant", "traffic"];
const CONGESTION_COLORS = { low: "#22c55e", moderate: "#f97316", high: "#ef4444" };
const TERMINAL_ORDER_STATUSES = new Set(["COMPLETED", "DELIVERED", "CANCELLED"]);

const liveFleetElements = new Set();

function fleetStore(el) {
  liveFleetElements.add(el);
  if (!el._fleet) {
    el._fleet = {
      el,
      markers: new Map(),
      drivers: new Map(),
      orders: new Map(),
      es: null,
      filter: null,
      fitted: false,
      filters: Object.fromEntries(FLEET_CATEGORIES.map((c) => [c, true])),
    };
  }
  return el._fleet;
}

function sectorOfTier(tier) {
  const t = (tier || "").toUpperCase();
  if (t === "CARGO") return "cargo";
  if (["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"].includes(t)) return "moped";
  return "ride";
}

/* Live traffic geo-layer — MapLibre circle heat driven by per-driver
   congestion scores from the fleet stream. */
function ensureTrafficLayer(el) {
  const store = fleetStore(el);
  const map = el._map;
  if (!store || !map || store.trafficReady) return;
  store.trafficReady = true;
  store.congestionPoints = new Map();
  const install = () => {
    if (map.getSource("fleet-traffic")) return;
    map.addSource("fleet-traffic", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addSource("fleet-road-traffic", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addSource("fleet-road-lines", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    const colorExpr = ["match", ["get", "level"], "high", "#ef4444", "moderate", "#f97316", "#22c55e"];
    map.addLayer({
      id: "fleet-traffic-halo", type: "circle", source: "fleet-traffic",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 160, 13, 380, 16, 800],
        "circle-color": colorExpr,
        "circle-opacity": ["match", ["get", "level"], "high", 0.20, "moderate", 0.14, 0.08],
        "circle-blur": 1,
      },
    });
    map.addLayer({
      id: "fleet-traffic-core", type: "circle", source: "fleet-traffic",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 60, 13, 140, 16, 300],
        "circle-color": colorExpr,
        "circle-opacity": ["match", ["get", "level"], "high", 0.34, "moderate", 0.24, 0.12],
        "circle-blur": 0.55,
      },
    });
    // Road-grid circulation layer — per-segment congestion cells broadcast by
    // the fleet stream (Yandex/Mapbox-style traffic overlay).
    map.addLayer({
      id: "fleet-road-traffic-fill", type: "fill", source: "fleet-road-traffic",
      paint: {
        "fill-color": ["match", ["get", "level"], "high", "#ef4444", "moderate", "#f97316", "#22c55e"],
        "fill-opacity": ["match", ["get", "level"], "high", 0.34, "moderate", 0.26, 0.16],
      },
    });
    // Street-level flow lines — colored strokes across each congested cell,
    // resembling Yandex/Mapbox traffic ribbons over the road network.
    map.addLayer({
      id: "fleet-road-lines", type: "line", source: "fleet-road-lines",
      paint: {
        "line-color": ["match", ["get", "level"], "high", "#ef4444", "moderate", "#f97316", "#22c55e"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 13, 5, 16, 9],
        "line-opacity": 0.85,
      },
    });
    applyTrafficVisibility(store);
    void loadExternalTrafficConfig().then(() => ensureExternalTrafficLayer(store));
  };
  // Re-install layers if the vector style ever reloads.
  map.on("style.load", install);
  if (map.loaded && map.loaded()) install();
  else map.once("load", install);
}

let externalTrafficTileUrl = null;
let externalTrafficRequested = false;

async function loadExternalTrafficConfig() {
  if (externalTrafficRequested || !token) return;
  externalTrafficRequested = true;
  try {
    const cfg = await api("/admin/map/config");
    externalTrafficTileUrl = typeof cfg.trafficTileUrl === "string" && cfg.trafficTileUrl ? cfg.trafficTileUrl : null;
  } catch { /* keep fleet-derived traffic only */ }
}

function ensureTrafficFeedBadge(store) {
  const el = store?.el;
  if (!el || el.querySelector(".traffic-feed-badge")) return;
  el.style.position = "relative";
  const badge = document.createElement("div");
  badge.className = "traffic-feed-badge";
  badge.textContent = "Traffic feed: standby";
  el.appendChild(badge);
}

function setTrafficFeedStatus(store, text) {
  const badge = store?.el?.querySelector?.(".traffic-feed-badge");
  if (badge) badge.textContent = `Traffic Feed: ${text}`;
}

function ensureExternalTrafficLayer(store) {
  const map = store?.el?._map;
  if (!map?.addSource || !externalTrafficTileUrl) return;
  ensureTrafficFeedBadge(store);
  setTrafficFeedStatus(store, "TomTom connecting…");
  if (map.getSource("external-traffic")) return;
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
    const markLive = () => {
      if (map.isSourceLoaded?.("external-traffic")) {
        setTrafficFeedStatus(store, "TomTom Live (200 OK)");
        map.off("sourcedata", onData);
        map.off("idle", onIdle);
      }
    };
    const onData = (e) => { if (e.sourceId === "external-traffic") markLive(); };
    const onIdle = () => markLive();
    map.on("sourcedata", onData);
    map.on("idle", onIdle);
    applyTrafficVisibility(store);
  } catch { /* style not ready — retried on next event */ }
}

function applyTrafficVisibility(store) {
  const map = store?.el?._map;
  if (!map?.getLayer) return;
  const vis = store.filters.traffic === false ? "none" : "visible";
  // When the TomTom raster feed is configured it is the authoritative traffic
  // layer — suppress the blurry fleet-derived heat blobs so the crisp
  // green/orange/red street flow stays readable.
  const derivedVis = externalTrafficTileUrl ? "none" : vis;
  for (const id of ["fleet-traffic-halo", "fleet-traffic-core", "fleet-road-traffic-fill", "fleet-road-lines"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", derivedVis);
  }
  if (map.getLayer("external-traffic-raster")) {
    map.setLayoutProperty("external-traffic-raster", "visibility", vis);
  }
}

function pushTrafficData(el) {
  const store = fleetStore(el);
  const map = el._map;
  const src = map?.getSource?.("fleet-traffic");
  if (!src || !store.congestionPoints) return;
  src.setData({
    type: "FeatureCollection",
    features: [...store.congestionPoints.entries()].map(([id, p]) => ({
      type: "Feature",
      properties: { level: p.level || "low" },
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
    })),
  });
}

const TRAFFIC_GRID_CELL_DEG = 0.0025;

function trafficGridFC(cells) {
  const half = TRAFFIC_GRID_CELL_DEG / 2;
  return {
    type: "FeatureCollection",
    features: (cells || []).map((c) => {
      const dLng = half / Math.max(0.2, Math.cos((Number(c.lat) * Math.PI) / 180));
      const ring = [
        [c.lng - dLng, c.lat - half], [c.lng + dLng, c.lat - half],
        [c.lng + dLng, c.lat + half], [c.lng - dLng, c.lat + half],
        [c.lng - dLng, c.lat - half],
      ];
      return {
        type: "Feature",
        properties: { level: c.level || "low", drivers: c.drivers || 0 },
        geometry: { type: "Polygon", coordinates: [ring] },
      };
    }),
  };
}

function trafficGridLinesFC(cells) {
  const half = TRAFFIC_GRID_CELL_DEG / 2;
  const features = [];
  for (const c of cells || []) {
    const dLng = half / Math.max(0.2, Math.cos((Number(c.lat) * Math.PI) / 180));
    const level = c.level || "low";
    const props = { level };
    // Horizontal + vertical strokes per cell — reads as colored road segments.
    features.push({
      type: "Feature", properties: props,
      geometry: { type: "LineString", coordinates: [[c.lng - dLng, c.lat], [c.lng + dLng, c.lat]] },
    });
    features.push({
      type: "Feature", properties: props,
      geometry: { type: "LineString", coordinates: [[c.lng, c.lat - half], [c.lng, c.lat + half]] },
    });
  }
  return { type: "FeatureCollection", features };
}

function applyTrafficGrid(el, cells) {
  const fillSrc = el._map?.getSource?.("fleet-road-traffic");
  if (fillSrc) fillSrc.setData(trafficGridFC(cells));
  const lineSrc = el._map?.getSource?.("fleet-road-lines");
  if (lineSrc) lineSrc.setData(trafficGridLinesFC(cells));
}

function fleetMarkerShell(shape, ringed) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:relative;width:0;height:0;pointer-events:none";
  if (ringed) {
    const ring = document.createElement("div");
    ring.className = "fm-ring";
    ring.style.cssText =
      "position:absolute;left:-11px;top:-11px;width:22px;height:22px;border-radius:50%;" +
      "border:2px solid #22c55e;opacity:0;transition:border-color .4s,opacity .4s;pointer-events:none";
    wrap.appendChild(ring);
  }
  const dot = document.createElement("div");
  dot.className = "fm-dot";
  dot.style.cssText = shape === "diamond"
    ? "position:absolute;left:-5px;top:-5px;width:10px;height:10px;cursor:pointer"
    : shape === "square"
      ? "position:absolute;left:-4.5px;top:-4.5px;width:9px;height:9px;cursor:pointer"
      : "position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;cursor:pointer";
  wrap.appendChild(dot);
  return { wrap, dot };
}

function paintFleetMarker(rec) {
  const { dot } = rec.shell;
  dot.style.background = rec.color;
  dot.style.border = rec.shape === "dot"
    ? "2px solid #fff"
    : rec.shape === "diamond"
      ? "1.5px solid #fff"
      : "1.5px solid #0a0a0a";
  if (rec.shape === "dot") dot.style.boxShadow = `0 0 8px ${rec.color}`;
  else if (rec.shape === "diamond") dot.style.transform = "rotate(45deg)";
  applyFleetFilter(rec);
}

function applyFleetFilter(rec) {
  const store = rec.store;
  rec.marker.getElement().style.display = store.filters[rec.cat] === false ? "none" : "";
  const ring = rec.marker.getElement().querySelector(".fm-ring");
  if (ring) ring.style.opacity = store.filters.traffic === false ? "0" : "0.9";
}

function animateFleetMarkerTo(rec, lng, lat) {
  if (rec._anim) cancelAnimationFrame(rec._anim);
  const from = rec.marker.getLngLat();
  const start = performance.now();
  const duration = 700;
  const step = (t) => {
    const k = Math.min(1, (t - start) / duration);
    const e = 1 - Math.pow(1 - k, 3);
    rec.marker.setLngLat([
      from.lng + (lng - from.lng) * e,
      from.lat + (lat - from.lat) * e,
    ]);
    rec._anim = k < 1 ? requestAnimationFrame(step) : null;
  };
  rec._anim = requestAnimationFrame(step);
}

function upsertFleetMarker(store, map, key, rec) {
  rec.store = store;
  const existing = store.markers.get(key);
  if (existing) {
    Object.assign(existing, rec, { marker: existing.marker, shell: existing.shell });
    paintFleetMarker(existing);
    if (rec.animate) animateFleetMarkerTo(existing, rec.lng, rec.lat);
    else existing.marker.setLngLat([rec.lng, rec.lat]);
    return existing;
  }
  const { wrap, dot } = fleetMarkerShell(rec.shape, rec.ringed);
  dot.style.pointerEvents = "auto";
  const marker = new maplibregl.Marker({ element: wrap, anchor: "center" })
    .setLngLat([rec.lng, rec.lat])
    .addTo(map);
  const full = { ...rec, marker, shell: { wrap, dot }, store };
  store.markers.set(key, full);
  paintFleetMarker(full);
  if (rec.popupHtml || rec.hoverHtml) {
    const popup = new maplibregl.Popup({ offset: 14, closeButton: false, closeOnClick: false });
    const html = () => rec.popupHtml || rec.hoverHtml || "";
    const show = () => popup.setLngLat([rec.lng, rec.lat]).setHTML(html()).addTo(map);
    const hide = () => popup.remove();
    wrap.addEventListener("mouseenter", () => { if (rec.hoverHtml) show(); });
    wrap.addEventListener("mouseleave", hide);
    wrap.addEventListener("click", (e) => { e.stopPropagation(); if (rec.popupHtml) show(); });
    map.on("click", hide);
  }
  return full;
}

function removeFleetMarker(store, key) {
  const rec = store.markers.get(key);
  if (!rec) return;
  rec.marker.remove();
  store.markers.delete(key);
}

function fleetDriverPopup(d) {
  const name = `${d.user?.firstName ?? ""} ${d.user?.lastName ?? ""}`.trim() || d.id?.slice(0, 8);
  return `<strong>${esc(name)}</strong><br/>Tier: ${esc(d.serviceTier || "—")}<br/>Vehicle: ${esc(d.vehicleType || "—")}<br/>Verified: ${d.isVerified ? "yes" : "no"}<br/>Last update: ${fmtDate(d.locationRecordedAt ?? d.updatedAt)}`;
}

function fleetDriverHover(d) {
  const name = `${d.user?.firstName ?? ""} ${d.user?.lastName ?? ""}`.trim() || d.id?.slice(0, 8);
  return `${esc(name)} · ${esc(d.serviceTier || "—")} · ${esc(d.vehicleType || "")}`;
}

function applyFleetSnapshot(el, snap, { fit = false } = {}) {
  const map = el._map;
  if (!map || !snap) return;
  if (snap.traffic) applyTrafficGrid(el, snap.traffic);
  const store = fleetStore(el);
  const f = store.filter;
  const pts = [];
  (snap.drivers || []).forEach((d) => {
    if (d.latitude == null || d.longitude == null) return;
    const cat = sectorOfTier(d.serviceTier);
    if (f?.driverSectors && !f.driverSectors.has(cat)) {
      removeFleetMarker(store, `driver:${d.id}`);
      return;
    }
    const lat = Number(d.latitude), lng = Number(d.longitude);
    store.drivers.set(d.id, d);
    store.congestionPoints?.set(d.id, { lng, lat, level: "low" });
    upsertFleetMarker(store, map, `driver:${d.id}`, {
      cat, color: DRIVER_SECTOR_COLORS[cat], shape: "dot", ringed: true,
      lng, lat,
      popupHtml: fleetDriverPopup(d), hoverHtml: fleetDriverHover(d),
    });
    pts.push([lat, lng]);
  });
  (snap.orders || []).forEach((o) => {
    if (f?.orderTypes && !f.orderTypes.has(o.type)) {
      removeFleetMarker(store, `pickup:${o.id}`);
      removeFleetMarker(store, `dropoff:${o.id}`);
      return;
    }
    store.orders.set(o.id, o);
    if (o.pickupLatitude != null && o.pickupLongitude != null && !TERMINAL_ORDER_STATUSES.has(o.status)) {
      upsertFleetMarker(store, map, `pickup:${o.id}`, {
        cat: "pickup", color: "#ffffff", shape: "diamond", ringed: false,
        lng: Number(o.pickupLongitude), lat: Number(o.pickupLatitude),
        hoverHtml: `Pickup · ${esc(o.pickupLabel || o.id?.slice(0, 8))}`,
      });
    } else {
      removeFleetMarker(store, `pickup:${o.id}`);
    }
    if (o.dropoffLatitude != null && o.dropoffLongitude != null && !TERMINAL_ORDER_STATUSES.has(o.status)) {
      upsertFleetMarker(store, map, `dropoff:${o.id}`, {
        cat: "dropoff", color: "#4ade80", shape: "square", ringed: false,
        lng: Number(o.dropoffLongitude), lat: Number(o.dropoffLatitude),
        hoverHtml: `Dropoff · ${esc(o.dropoffLabel || "")}`,
      });
    } else {
      removeFleetMarker(store, `dropoff:${o.id}`);
    }
  });
  (snap.merchants || []).forEach((m) => {
    if (f && f.merchants === false) return;
    (m.branches || []).slice(0, 3).forEach((b, i) => {
      if (b.latitude == null || b.longitude == null) return;
      upsertFleetMarker(store, map, `merchant:${m.id}:${i}`, {
        cat: "merchant", color: "#fbbf24", shape: "square", ringed: false,
        lng: Number(b.longitude), lat: Number(b.latitude),
        hoverHtml: `Merchant · ${esc(m.businessName)}`,
      });
    });
  });
  pushTrafficData(el);
  if (fit && pts.length) {
    const bounds = pts.reduce((b, [lat, lng]) => b.extend([lng, lat]), new maplibregl.LngLatBounds());
    map.fitBounds(bounds, { padding: 60, maxZoom: 14, duration: 0 });
  }
}

function applyFleetDriverEvent(el, msg) {
  const map = el._map;
  if (!map) return;
  const store = fleetStore(el);
  const key = `driver:${msg.driverId}`;
  if (msg.online === false) {
    removeFleetMarker(store, key);
    store.drivers.delete(msg.driverId);
    store.congestionPoints?.delete(msg.driverId);
    pushTrafficData(el);
    patchDriverRow(msg.driverId, { online: false });
    return;
  }
  if (msg.latitude == null || msg.longitude == null) return;
  const lat = Number(msg.latitude), lng = Number(msg.longitude);
  let d = store.drivers.get(msg.driverId);
  if (!d) {
    d = {
      id: msg.driverId,
      serviceTier: msg.serviceTier,
      vehicleType: msg.vehicleType,
      user: { firstName: "", lastName: "" },
    };
    store.drivers.set(msg.driverId, d);
  } else {
    if (msg.serviceTier) d.serviceTier = msg.serviceTier;
    if (msg.vehicleType) d.vehicleType = msg.vehicleType;
  }
  const cat = sectorOfTier(d.serviceTier);
  if (store.filter?.driverSectors && !store.filter.driverSectors.has(cat)) {
    removeFleetMarker(store, key);
    return;
  }
  const rec = upsertFleetMarker(store, map, key, {
    cat, color: DRIVER_SECTOR_COLORS[cat], shape: "dot", ringed: true,
    lng, lat, animate: true,
    popupHtml: fleetDriverPopup(d), hoverHtml: fleetDriverHover(d),
  });
  const ring = rec.marker.getElement().querySelector(".fm-ring");
  if (ring && msg.congestion) {
    ring.style.borderColor = CONGESTION_COLORS[msg.congestion.level] || CONGESTION_COLORS.low;
    ring.title = `Traffic: ${msg.congestion.level} · ${msg.congestion.neighbors} nearby`;
    store.congestionPoints?.set(msg.driverId, {
      lng, lat, level: msg.congestion.level,
    });
    pushTrafficData(el);
  }
  patchDriverRow(msg.driverId, {
    lat: msg.latitude, lng: msg.longitude,
    recordedAt: msg.recordedAt,
  });
}

function applyFleetOrderEvent(el, msg) {
  const map = el._map;
  if (!map) return;
  const store = fleetStore(el);
  const orderId = msg.orderId;
  if (!orderId) return;
  const prev = store.orders.get(orderId);
  const merged = { ...(prev || {}), ...msg };
  store.orders.set(orderId, merged);
  patchOrderRow(orderId, msg);
  const terminal = TERMINAL_ORDER_STATUSES.has(String(msg.status || ""));
  if (terminal || prev == null) {
    // Reconcile markers: terminal removes them; unknown orders get a throttled
    // overview refetch to obtain pickup/dropoff coordinates.
    if (terminal) {
      removeFleetMarker(store, `pickup:${orderId}`);
      removeFleetMarker(store, `dropoff:${orderId}`);
    } else if (prev == null) {
      scheduleOverviewRefresh(el);
    }
  } else if (msg.status && prev.status !== msg.status) {
    scheduleOverviewRefresh(el);
  }
}

let overviewRefreshTimer = null;
function scheduleOverviewRefresh(el) {
  if (document.visibilityState === "hidden" || opsIdleSleeping || isOpsUiBlockingPolling()) return;
  if (overviewRefreshTimer) return;
  overviewRefreshTimer = setTimeout(async () => {
    overviewRefreshTimer = null;
    if (document.visibilityState === "hidden" || opsIdleSleeping || isOpsUiBlockingPolling()) return;
    try {
      const data = await api("/dispatch/admin/overview");
      applyFleetSnapshot(el, data);
      patchOperationsTables(data);
    } catch { /* transient — next event retries */ }
  }, 2500);
}

function patchOrderRow(orderId, msg) {
  const row = document.querySelector(`tr[data-order-id="${CSS.escape(orderId)}"]`);
  if (!row) return;
  const pill = row.querySelector("td:nth-child(3) .pill");
  if (pill && msg.status) {
    pill.textContent = `${msg.status}${msg.isOnHold ? " · HOLD" : ""}`;
    pill.className = `pill ${msg.isOnHold ? "warn" : ""}`;
  }
}

function patchDriverRow(driverId, patch) {
  const row = document.querySelector(`tr[data-driver-id="${CSS.escape(driverId)}"]`);
  if (!row) return;
  if (patch.online === false) {
    const pill = row.querySelector("td:nth-child(2) .pill");
    if (pill) { pill.textContent = "offline"; pill.className = "pill"; }
    return;
  }
  if (patch.lat != null && patch.lng != null) {
    const loc = row.querySelector("td:nth-child(5)");
    if (loc) loc.textContent = `${Number(patch.lat).toFixed(4)}, ${Number(patch.lng).toFixed(4)}`;
  }
  if (patch.recordedAt) {
    const ts = row.querySelector("td:nth-child(6)");
    if (ts) ts.textContent = fmtDate(patch.recordedAt);
  }
}

function patchOperationsTables(data) {
  const root = document.getElementById("view-root");
  if (!root) return;
  const ordersBody = root.querySelector("[data-table='orders'] tbody");
  const driversBody = root.querySelector("[data-table='drivers'] tbody");
  if (ordersBody && data.orders) {
    ordersBody.innerHTML = data.orders.slice(0, 50).map((o) => `
      <tr data-order-id="${esc(o.id)}"><td>${esc(o.id?.slice(0, 8))}</td><td>${esc(o.type)}</td>
      <td><span class="pill ${o.isOnHold ? "warn" : ""}">${esc(o.status)}${o.isOnHold ? " · HOLD" : ""}</span></td>
      <td>${esc(o.driver ? `${o.driver.user?.firstName ?? ""} ${o.driver.user?.lastName ?? ""}`.trim() || "assigned" : "unassigned")}</td>
      <td>${fmtAmd(o.fareAmd)}</td><td>${esc(o.pickupLabel || "—")}</td><td>${fmtDate(o.createdAt)}</td></tr>`).join("")
      || `<tr><td colspan="7" class="empty">No active orders</td></tr>`;
  }
  if (driversBody && data.drivers) {
    driversBody.innerHTML = data.drivers.slice(0, 50).map((d) => `
      <tr data-driver-id="${esc(d.id)}"><td>${esc(`${d.user?.firstName ?? ""} ${d.user?.lastName ?? ""}`.trim() || d.id?.slice(0, 8))}</td>
      <td>${esc(d.vehicleType || "—")}</td><td><span class="pill">${esc(d.serviceTier || "—")}</span></td>
      <td><span class="pill ${d.isVerified ? "ok" : "bad"}">${d.isVerified ? "verified" : "unverified"}</span></td>
      <td>${esc(d.latitude != null ? `${Number(d.latitude).toFixed(4)}, ${Number(d.longitude).toFixed(4)}` : "—")}</td>
      <td>${fmtDate(d.updatedAt ?? d.locationRecordedAt)}</td></tr>`).join("")
      || `<tr><td colspan="6" class="empty">No drivers online</td></tr>`;
  }
}

function connectFleetStream(el) {
  const store = fleetStore(el);
  if (store.es) { store.es.close(); store.es = null; }
  if (!sessionActive || document.visibilityState === "hidden" || opsIdleSleeping) return;
  try {
    store.es = new EventSource(`/v1/admin/fleet/stream`);
    store.es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "snapshot") applyFleetSnapshot(el, msg);
      else if (msg.type === "driver.location" || msg.type === "driver.presence") applyFleetDriverEvent(el, msg);
      else if (msg.type === "order.status") applyFleetOrderEvent(el, msg);
      else if (msg.type === "traffic.grid") applyTrafficGrid(el, msg.cells);
    };
    store.es.onerror = () => {
      // EventSource auto-reconnects; only drop the reference so a later
      // initFleetMap can rebind cleanly.
      store.es = null;
    };
  } catch { /* SSE unsupported — polling/manual refresh remains */ }
}

function bindFleetFilters() {
  document.querySelectorAll("[data-fleet-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const el = document.getElementById("fleet-map");
      if (!el || !el._fleet) return;
      const cat = btn.dataset.fleetCat;
      el._fleet.filters[cat] = !el._fleet.filters[cat];
      btn.classList.toggle("active", el._fleet.filters[cat]);
      if (cat === "traffic") applyTrafficVisibility(el._fleet);
      el._fleet.markers.forEach((rec) => {
        if (rec.cat === cat || (cat === "traffic" && rec.ringed)) applyFleetFilter(rec);
      });
    });
  });
}

async function initFleetMap(data) {
  const el = document.getElementById("fleet-map");
  if (!el) return;
  try {
    await loadMapLibre();
  } catch {
    el.innerHTML = `<div class="empty" style="padding:40px">Map tiles unavailable (offline).</div>`;
    return;
  }
  if (el._map) { el._map.remove(); el._map = null; }
  const store = fleetStore(el);
  store.viewId = "operations";
  store.markers.forEach((rec) => rec.marker.remove());
  store.markers.clear();
  store.drivers.clear();
  store.orders.clear();
  const map = new maplibregl.Map({
    container: el,
    style: FLEET_MAP_STYLE,
    zoom: 2,
    attributionControl: { compact: true },
  });
  el._map = map;
  ensureTrafficLayer(el);
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  applyFleetSnapshot(el, data, { fit: true });
  connectFleetStream(el);
}

async function initFleetSectionMap() {
  const el = document.getElementById("fleet-section-map");
  if (!el) return;
  try {
    await loadMapLibre();
  } catch {
    el.innerHTML = `<div class="empty" style="padding:30px">Map unavailable.</div>`;
    return;
  }
  if (el._map) { el._map.remove(); el._map = null; }
  const store = fleetStore(el);
  store.viewId = "fleet";
  if (store.es) { store.es.close(); store.es = null; }
  store.markers.forEach((rec) => rec.marker.remove());
  store.markers.clear();
  store.drivers.clear();
  store.orders.clear();
  const map = new maplibregl.Map({
    container: el,
    style: FLEET_MAP_STYLE,
    zoom: 2,
    attributionControl: { compact: true },
  });
  el._map = map;
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  if (!sessionActive) return;
  try {
    store.es = new EventSource(`/v1/admin/fleet/stream`);
    store.es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "snapshot") {
        applyFleetSnapshot(el, { drivers: msg.drivers, orders: [], merchants: [], traffic: msg.traffic }, { fit: !store.fitted });
        store.fitted = true;
      } else if (msg.type === "driver.location" || msg.type === "driver.presence") {
        applyFleetDriverEvent(el, msg);
      } else if (msg.type === "traffic.grid") {
        applyTrafficGrid(el, msg.cells);
      }
    };
    store.es.onerror = () => { store.es = null; };
  } catch { /* SSE unsupported */ }
}

/* ---------- Live vertical maps ---------- */

const MAP_VERTICALS = [
  { id: "master", label: "Master", hint: "All categories" },
  { id: "rides", label: "Rides", hint: "Taxi & passenger tracking" },
  { id: "moped", label: "Moped & Food", hint: "Couriers & deliveries" },
  { id: "cargo", label: "Cargo", hint: "Freight & transport" },
  { id: "merchants", label: "Merchants", hint: "Storefronts & queues" },
];

const VERTICAL_FILTERS = {
  master: null,
  rides: {
    driverSectors: new Set(["ride"]),
    orderTypes: new Set(["RIDE"]),
    merchants: false,
  },
  moped: {
    driverSectors: new Set(["moped"]),
    orderTypes: new Set(["EXPRESS_MOPED", "FOOD_DELIVERY", "GROCERY_PICKUP", "PHARMA_PRESCRIPTION"]),
    merchants: false,
  },
  cargo: {
    driverSectors: new Set(["cargo"]),
    orderTypes: new Set(["CARGO"]),
    merchants: false,
  },
  merchants: {
    driverSectors: new Set(),
    orderTypes: null,
    merchants: true,
  },
};

let activeVerticalMap = null;

async function renderMaps(root) {
  root.innerHTML = `
    <div class="sector-tabs" id="map-vertical-tabs">
      ${MAP_VERTICALS.map((v) => `<button class="sector-tab ${v.id === "master" ? "active" : ""}" data-vertical="${v.id}">${v.label}<span class="muted" style="font-size:10px"> ${v.hint}</span></button>`).join("")}
    </div>
    ${MAP_VERTICALS.map((v) => `
      <div class="card" data-vertical-pane="${v.id}" style="display:${v.id === "master" ? "" : "none"};padding:0;overflow:hidden">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid #1c1c1e">
          <div><strong>${v.label}</strong> <span class="muted" style="font-size:11px">${v.hint}</span></div>
          <button class="btn small ghost" data-fs="${v.id}" title="Toggle fullscreen">⛶ Fullscreen</button>
        </div>
        <div id="vmap-${v.id}" style="height:calc(100vh - 280px);min-height:440px;background:#0d0d0f"></div>
        <div class="muted" style="padding:6px 14px;font-size:11px">
          ${v.id === "master" ? "All categories · use toggles to isolate layers · " : ""}
          Live stream · ring = per-driver congestion · <span style="color:#22c55e">green</span>/<span style="color:#f97316">orange</span>/<span style="color:#ef4444">red</span> heat = traffic density
        </div>
      </div>`).join("")}`;

  root.querySelectorAll("[data-fs]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pane = btn.closest("[data-vertical-pane]");
      if (!pane) return;
      if (document.fullscreenElement) void document.exitFullscreen();
      else void pane.requestFullscreen?.();
    });
  });

  root.querySelectorAll("[data-vertical]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.vertical;
      activeVerticalMap = id;
      root.querySelectorAll("[data-vertical]").forEach((b) => b.classList.toggle("active", b === btn));
      root.querySelectorAll("[data-vertical-pane]").forEach((p) => {
        p.style.display = p.dataset.verticalPane === id ? "" : "none";
      });
      void initVerticalFleetMap(document.getElementById(`vmap-${id}`), VERTICAL_FILTERS[id] || null, id === "master");
    });
  });
  await initVerticalFleetMap(document.getElementById("vmap-master"), null, true);
}

async function initVerticalFleetMap(el, filter, withChips) {
  if (!el) return;
  if (el._mapInit) return;
  el._mapInit = true;
  try {
    await loadMapLibre();
  } catch {
    el.innerHTML = `<div class="empty" style="padding:40px">Map tiles unavailable (offline).</div>`;
    return;
  }
  const store = fleetStore(el);
  store.viewId = "maps";
  store.filter = filter;
  store.markers.forEach((rec) => rec.marker.remove());
  store.markers.clear();
  store.drivers.clear();
  store.orders.clear();
  const map = new maplibregl.Map({
    container: el,
    style: FLEET_MAP_STYLE,
    zoom: 2,
    attributionControl: { compact: true },
  });
  el._map = map;
  ensureTrafficLayer(el);
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  document.addEventListener("fullscreenchange", () => map.resize());
  if (withChips) {
    const bar = document.createElement("div");
    bar.className = "fleet-filters";
    bar.style.cssText = "position:absolute;top:10px;left:10px;z-index:5;display:flex;flex-wrap:wrap;gap:6px";
    bar.innerHTML = [["ride","Rides","#0066ff"],["cargo","Cargo","#22d3ee"],["moped","Moped","#4ade80"],["pickup","Pickups","#fff"],["dropoff","Dropoffs","#4ade80"],["merchant","Merchants","#fbbf24"],["traffic","Traffic","#f97316"]]
      .map(([cat,label,color]) => `<button class="sector-tab active" data-fleet-cat="${cat}"><span style="color:${color}">●</span> ${label}</button>`).join("");
    el.appendChild(bar);
    bar.querySelectorAll("[data-fleet-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.fleetCat;
        store.filters[cat] = !store.filters[cat];
        btn.classList.toggle("active", store.filters[cat]);
        if (cat === "traffic") applyTrafficVisibility(store);
        store.markers.forEach((rec) => {
          if (rec.cat === cat || (cat === "traffic" && rec.ringed)) applyFleetFilter(rec);
        });
      });
    });
  }
  if (!sessionActive) return;
  try {
    store.es = new EventSource(`/v1/admin/fleet/stream`);
    store.es.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "snapshot") {
        applyFleetSnapshot(el, msg, { fit: !store.fitted });
        store.fitted = true;
      } else if (msg.type === "driver.location" || msg.type === "driver.presence") {
        applyFleetDriverEvent(el, msg);
      } else if (msg.type === "order.status") {
        applyFleetOrderEvent(el, msg);
      } else if (msg.type === "traffic.grid") {
        applyTrafficGrid(el, msg.cells);
      }
    };
    store.es.onerror = () => { store.es = null; };
  } catch { /* SSE unsupported */ }
}

/* ---------- System health & security posture ---------- */

async function renderSystem(root) {
  root.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div><h3>Database &amp; storage connections</h3><p class="muted" style="font-size:12px;margin-top:3px">Live checks use configured providers; optional databases fall back to DATABASE_URL.</p></div>
        ${staffRoles.includes("SUPER_ADMIN") ? '<button class="sector-tab" id="sys-add-connection">+ Add / Upgrade DB or Server</button>' : ""}
      </div>
      <div id="sys-connection-cards" class="grid" style="margin-top:12px"><div class="empty">Checking connections…</div></div>
      <div id="sys-connection-drawer" class="card hidden" style="margin-top:12px">
        <h3 style="margin-bottom:8px">Test a connection candidate</h3>
        <p class="muted" style="font-size:12px;margin-bottom:10px">Credentials are sent only to this authenticated test request and are not saved. Runtime promotion and dual-write are disabled until a schema/data cutover plan is deployed.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px">
          <label class="muted" style="font-size:12px">Target slot
            <select id="sys-connection-slot" class="drawer-input" style="margin-top:4px">
              <option value="CORE_MOBILITY_DB">Core Mobility DB</option>
              <option value="COMMERCE_STORE_DB">Commerce &amp; Stores DB</option>
              <option value="AUDIT_ANALYTICS_DB">Audit DB</option>
              <option value="REALTIME_REDIS">Realtime Redis</option>
              <option value="MEDIA_OBJECT_STORE">Cloudflare R2 Storage</option>
            </select>
          </label>
          <label id="sys-connection-uri-wrap" class="muted" style="font-size:12px">Connection URI
            <input id="sys-connection-uri" type="password" class="drawer-input" autocomplete="off" style="margin-top:4px" /></label>
          <label id="sys-connection-endpoint-wrap" class="muted hidden" style="font-size:12px">R2 endpoint
            <input id="sys-connection-endpoint" type="url" class="drawer-input" placeholder="https://<accountId>.r2.cloudflarestorage.com" autocomplete="off" style="margin-top:4px" /></label>
          <label id="sys-connection-bucket-wrap" class="muted hidden" style="font-size:12px">Bucket
            <input id="sys-connection-bucket" class="drawer-input" value="vonix-media1" autocomplete="off" style="margin-top:4px" /></label>
          <label id="sys-connection-access-wrap" class="muted hidden" style="font-size:12px">R2 access key ID
            <input id="sys-connection-access" class="drawer-input" autocomplete="off" style="margin-top:4px" /></label>
          <label id="sys-connection-secret-wrap" class="muted hidden" style="font-size:12px">R2 secret access key
            <input id="sys-connection-secret" type="password" class="drawer-input" autocomplete="new-password" style="margin-top:4px" /></label>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap">
          <button class="sector-tab active" id="sys-test-connection">Test Connection &amp; Latency</button>
          <label class="muted" style="font-size:12px"><input type="checkbox" disabled /> Dual-Write Sync</label>
          <button class="sector-tab" type="button" disabled title="Requires a deployed data cutover plan">Promote to Active</button>
          <button class="sector-tab" id="sys-close-connection">Close</button>
          <span id="sys-connection-result" class="muted" role="status"></span>
        </div>
      </div>
    </div>
    <div class="grid" id="sys-metrics"><div class="empty">Loading system status…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Components</h3><div id="sys-components" class="empty">…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Security posture</h3><div id="sys-security" class="empty">…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Security &amp; threat alarm feed</h3><div id="sys-threats" class="empty">…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Settlement schedule</h3><div id="sys-settlements" class="empty">…</div></div>`;

  const paint = async () => {
    if (!document.getElementById("sys-metrics")) return;
    try {
      const [health, posture, settlements, threats] = await Promise.all([
        api("/admin/system/health"),
        api("/admin/security/posture"),
        api("/admin/finance/settlements"),
        api("/admin/security/threats").catch(() => ({ threats: [] })),
      ]);
      const c = health.components || {};
      const compRow = (label, ok, detail) => `
        <tr><td>${esc(label)}</td>
        <td><span class="pill ${ok ? "ok" : "bad"}">${ok ? "healthy" : "degraded"}</span></td>
        <td class="muted">${esc(detail || "—")}</td></tr>`;
      const r = health.resources || {};
      const connections = c.connections || {};
      const connectionCard = (name, data, detail = "") => {
        const isFallback = data?.fallback || data?.configured === false;
        const status = isFallback ? "FALLBACK" : data?.ok ? "HEALTHY" : "DEGRADED";
        const statusClass = data?.ok ? (isFallback ? "warn" : "ok") : "bad";
        const latency = data?.latencyMs;
        const provider = data?.provider || "Provider unavailable";
        return `<div class="metric">
          <div class="value" style="font-size:15px">${esc(name)}</div>
          <div style="margin:5px 0"><span class="pill ${statusClass}">${status}</span></div>
          <div class="label">${esc(provider)} · ${latency == null ? "—" : `${Number(latency)} ms`}${detail ? ` · ${esc(detail)}` : ""}</div>
        </div>`;
      };
      document.getElementById("sys-connection-cards").innerHTML = [
        connectionCard("Core Mobility DB", connections.coreMobility),
        connectionCard("Commerce & Stores DB", connections.commerceStores),
        connectionCard("Audit DB", connections.auditAnalytics),
        connectionCard("Realtime Redis", connections.realtimeRedis),
        connectionCard("Cloudflare R2 Storage", connections.mediaObjectStore, connections.mediaObjectStore?.bucket || "bucket unavailable"),
      ].join("");
      document.getElementById("sys-metrics").innerHTML = `
        <div class="metric"><div class="value" style="color:${health.status === "ok" ? "#22c55e" : "#ef4444"}">${esc(health.status)}</div><div class="label">Overall status</div></div>
        <div class="metric"><div class="value">${Math.floor(health.uptimeSeconds / 60)}m</div><div class="label">Uptime</div></div>
        <div class="metric"><div class="value">${(r.cpuLoad || []).join(" / ") || "—"}</div><div class="label">CPU load (1/5/15m)</div></div>
        <div class="metric"><div class="value">${r.ramUsedMb ?? "—"} / ${r.ramTotalMb ?? "—"} MB</div><div class="label">RAM (${r.ramPct ?? "—"}%)</div></div>
        <div class="metric"><div class="value">${r.heapUsedMb ?? "—"} MB</div><div class="label">Heap used</div></div>
        <div class="metric"><div class="value">${r.eventLoopLagMs ?? "—"} ms</div><div class="label">Event-loop lag</div></div>
        <div class="metric"><div class="value">${c.eventStreams?.activeSseClients ?? 0}</div><div class="label">Live streams</div></div>`;
      document.getElementById("sys-components").innerHTML = `<table><tbody>
        ${compRow("API gateway", c.api?.ok, `${c.api?.latencyMs ?? "—"} ms`)}
        ${compRow("PostgreSQL", c.database?.ok, `${c.database?.ms ?? "—"} ms pool latency`)}
        ${compRow("Redis", c.redis?.ok, `${c.redis?.usedMemoryMb != null ? c.redis.usedMemoryMb + " MB · " : ""}ping ${c.redis?.latencyMs ?? "—"} ms`)}
        ${compRow("Event streams", true, `${c.eventStreams?.activeSseClients ?? 0} SSE clients`)}
      </tbody></table>
      <p class="muted" style="margin-top:8px;font-size:12px">${esc(health.failSafe?.note || "")}</p>`;
      const controls = posture.controls || {};
      document.getElementById("sys-security").innerHTML = `<table><tbody>
        ${Object.entries(controls).map(([k, v]) => `
          <tr><td>${esc(k.replaceAll(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()))}</td>
          <td class="muted">${esc(typeof v === "object" ? JSON.stringify(v) : String(v))}</td></tr>`).join("")}
      </tbody></table>`;
      const threatRows = (threats.threats || []).slice(0, 40).map((t) => `
        <tr>
          <td class="muted">${esc(String(t.at || "").slice(11, 19))}</td>
          <td><span class="pill ${t.banned ? "bad" : t.kind === "sentinel_signal" ? "warn" : ""}">${esc(t.kind)}</span></td>
          <td class="muted">${esc(t.ip)}</td>
          <td class="muted">${esc(t.detail || "")}</td>
          <td>${t.banned
            ? `<button class="btn btn-sm" data-unban="${esc(t.ip)}">Unban</button>`
            : `<button class="btn btn-sm" data-ban="${esc(t.ip)}">Ban IP</button>`}</td>
        </tr>`).join("");
      const threatBox = document.getElementById("sys-threats");
      threatBox.innerHTML = threatRows
        ? `<table><thead><tr><th>Time</th><th>Type</th><th>IP</th><th>Detail</th><th></th></tr></thead><tbody>${threatRows}</tbody></table>`
        : `<div class="empty">No active threats.</div>`;
      threatBox.querySelectorAll("[data-ban]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/admin/security/threats/ban", { method: "POST", body: JSON.stringify({ ip: b.dataset.ban }) }); paint(); }
        catch (e) { alert(e.message); }
      }));
      threatBox.querySelectorAll("[data-unban]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/admin/security/threats/unban", { method: "POST", body: JSON.stringify({ ip: b.dataset.unban }) }); paint(); }
        catch (e) { alert(e.message); }
      }));
      const stRow = (s) => `
        <tr><td>${esc(s.driver || s.merchant)}</td><td>${esc(s.periodStart?.slice(0, 10))} → ${esc(s.periodEnd?.slice(0, 10))}</td>
        <td>${esc(s.status)}</td><td>${fmtAmd(s.transferAmountAmd ?? s.payoutAmountAmd)}</td></tr>`;
      document.getElementById("sys-settlements").innerHTML = `
        <table><thead><tr><th>Party</th><th>Period</th><th>Status</th><th>Amount</th></tr></thead>
        <tbody>${[...(settlements.drivers || []).slice(0, 10).map(stRow), ...(settlements.merchants || []).slice(0, 10).map(stRow)].join("")
          || `<tr><td colspan="4" class="empty">No settlements</td></tr>`}</tbody></table>`;
    } catch (err) {
      document.getElementById("sys-metrics").innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
  };
  const drawer = root.querySelector("#sys-connection-drawer");
  root.querySelector("#sys-add-connection")?.addEventListener("click", () => {
    drawer?.classList.remove("hidden");
  });
  root.querySelector("#sys-close-connection")?.addEventListener("click", () => {
    drawer?.classList.add("hidden");
  });
  const slot = root.querySelector("#sys-connection-slot");
  const syncConnectionFields = () => {
    const isR2 = slot.value === "MEDIA_OBJECT_STORE";
    root.querySelector("#sys-connection-uri-wrap")?.classList.toggle("hidden", isR2);
    for (const selector of [
      "#sys-connection-endpoint-wrap", "#sys-connection-bucket-wrap",
      "#sys-connection-access-wrap", "#sys-connection-secret-wrap",
    ]) root.querySelector(selector)?.classList.toggle("hidden", !isR2);
    root.querySelector("#sys-connection-uri").placeholder =
      slot.value === "REALTIME_REDIS" ? "rediss://…" : "postgresql://…";
  };
  slot?.addEventListener("change", syncConnectionFields);
  syncConnectionFields();
  root.querySelector("#sys-test-connection")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const result = root.querySelector("#sys-connection-result");
    const isR2 = slot.value === "MEDIA_OBJECT_STORE";
    const payload = {
      slot: slot.value,
      ...(isR2 ? {
        endpoint: root.querySelector("#sys-connection-endpoint").value.trim(),
        bucket: root.querySelector("#sys-connection-bucket").value.trim(),
        accessKeyId: root.querySelector("#sys-connection-access").value.trim(),
        secretAccessKey: root.querySelector("#sys-connection-secret").value,
      } : {
        connectionString: root.querySelector("#sys-connection-uri").value.trim(),
      }),
    };
    button.disabled = true;
    result.textContent = "Testing…";
    try {
      const tested = await api("/admin/system/connections/test", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      result.textContent = tested.ok
        ? `Connected · ${tested.latencyMs} ms`
        : `Connection failed · ${tested.latencyMs} ms`;
    } catch (error) {
      result.textContent = error.message || "Connection test failed.";
    } finally {
      button.disabled = false;
      if (isR2) root.querySelector("#sys-connection-secret").value = "";
      else root.querySelector("#sys-connection-uri").value = "";
    }
  });
  await paint();
  root._sysRefresh = paint;
}

async function renderFinance(root) {
  root.innerHTML = `<div class="empty">Loading finance…</div>`;
  const [pl, settlements, summary, debtAccounts] = await Promise.all([
    api("/admin/finance/pl"),
    api("/admin/finance/settlements"),
    api("/admin/finance/summary"),
    api("/admin/finance/accounts?take=100").catch(() => ({ accounts: [] })),
  ]);
  const maxDay = Math.max(1, ...(pl.inflow?.daily || []).map((d) => d.inflowAmd));
  const splitRows = Object.entries(pl.commission?.splits || {}).map(([key, v]) => {
    const [party, type] = key.split(":");
    return `<tr><td>${esc(party)}</td><td><span class="pill">${esc(type)}</span></td>
      <td>${fmtAmd(v.grossAmd)}</td><td>${fmtAmd(v.payoutAmd)}</td><td>${fmtAmd(v.commissionAmd)}</td></tr>`;
  }).join("");
  const zoneRows = (pl.geoTax?.zones || []).map((z) => `
    <tr><td>${esc(z.zone)}</td><td>${z.orders}</td><td>${fmtAmd(z.grossAmd)}</td>
    <td>${(z.rate * 100).toFixed(0)}%</td><td>${fmtAmd(z.estimatedTaxAmd)}</td></tr>`).join("");
  const geoTaxAvailable = pl.geoTax?.available === true;
  const estimatedTax = geoTaxAvailable && Number.isFinite(pl.outflow?.estimatedTaxAmd)
    ? fmtAmd(pl.outflow.estimatedTaxAmd)
    : "Not configured";
  const netPosition = geoTaxAvailable && Number.isFinite(pl.outflow?.netAmd)
    ? fmtAmd(pl.outflow.netAmd)
    : "Unavailable";
  const stRow = (s, name) => `
    <tr><td>${esc(name(s))}</td><td>${esc(s.periodStart?.slice(0, 10))} → ${esc(s.periodEnd?.slice(0, 10))}</td>
    <td><span class="pill ${s.status === "PAID" ? "ok" : ""}">${esc(s.status)}</span></td>
    <td>${fmtAmd(s.transferAmountAmd ?? s.payoutAmountAmd)}</td><td>${fmtDate(s.paidAt)}</td></tr>`;
  root.innerHTML = `
    <div class="grid">
      <div class="metric"><div class="value">${fmtAmd(pl.inflow?.grossAmd)}</div><div class="label">Gross inflow (${pl.periodDays}d)</div></div>
      <div class="metric"><div class="value">${fmtAmd(pl.outflow?.driverPayoutAmd)}</div><div class="label">Driver payouts</div></div>
      <div class="metric"><div class="value">${fmtAmd(pl.outflow?.merchantPayoutAmd)}</div><div class="label">Merchant payouts</div></div>
      <div class="metric"><div class="value">${fmtAmd(pl.commission?.platformCommissionAmd)}</div><div class="label">Platform commission</div></div>
      <div class="metric"><div class="value">${estimatedTax}</div><div class="label">Est. geo-tax</div></div>
      <div class="metric"><div class="value" style="color:${Number.isFinite(pl.outflow?.netAmd) ? (pl.outflow.netAmd >= 0 ? "#22c55e" : "#ef4444") : "#64748b"}">${netPosition}</div><div class="label">Net position</div></div>
      <div class="metric"><div class="value">${fmtAmd(summary?.escrowBalanceAmd)}</div><div class="label">Escrow balance</div></div>
      <div class="metric"><div class="value">${fmtAmd(summary?.cashDebtOutstandingAmd)}</div><div class="label">Cash debt outstanding</div></div>
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Daily inflow — last ${pl.periodDays} days</h3>
      <div style="display:flex;align-items:flex-end;gap:3px;height:120px">
        ${(pl.inflow?.daily || []).map((d) => `
          <div title="${d.date}: ${fmtAmd(d.inflowAmd)} · ${d.orders} orders" style="flex:1;background:#0066ff;border-radius:2px 2px 0 0;height:${Math.max(2, (d.inflowAmd / maxDay) * 100)}%;opacity:${d.inflowAmd ? 0.9 : 0.15}"></div>`).join("")}
      </div></div>
    <div class="card"><h3 style="margin-bottom:10px">Commission &amp; fee split engine</h3>
      <table><thead><tr><th>Party</th><th>Entry</th><th>Gross</th><th>Payout</th><th>Commission</th></tr></thead>
      <tbody>${splitRows || `<tr><td colspan="5" class="empty">No settlements in period</td></tr>`}</tbody></table>
      <p class="muted" style="margin-top:8px;font-size:12px">Effective platform take: ${((pl.commission?.commissionRate ?? 0) * 100).toFixed(1)}% of gross</p></div>
    <div class="card"><h3 style="margin-bottom:10px">Geo-tax estimates by region</h3>
      <table><thead><tr><th>Zone</th><th>Orders</th><th>Gross</th><th>Rate</th><th>Est. tax</th></tr></thead>
      <tbody>${zoneRows || `<tr><td colspan="5" class="empty">${geoTaxAvailable ? "No completed orders in period" : "Finance-approved regional rates are required"}</td></tr>`}</tbody></table>
      <p class="muted" style="margin-top:8px;font-size:12px">${esc(pl.geoTax?.disclaimer || "")}</p></div>
    <div class="card"><h3 style="margin-bottom:10px">Payout ledger — drivers &amp; merchants</h3>
      <table><thead><tr><th>Party</th><th>Period</th><th>Status</th><th>Amount</th><th>Paid</th></tr></thead>
      <tbody>${[...(settlements.drivers || []).slice(0, 15).map((s) => stRow(s, (x) => x.driver)),
        ...(settlements.merchants || []).slice(0, 15).map((s) => stRow(s, (x) => x.merchant))].join("")
        || `<tr><td colspan="5" class="empty">No settlements yet</td></tr>`}</tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Recent ledger entries</h3>
      <table><thead><tr><th>Time</th><th>Party</th><th>Type</th><th>Gross</th><th>Payout</th><th>Commission</th><th>Order</th></tr></thead>
      <tbody>${(summary?.recentLedger || []).map((e) => `
        <tr><td>${fmtDate(e.createdAt)}</td><td>${esc(e.party)}</td>
        <td><span class="pill">${esc(e.type)}</span></td>
        <td>${fmtAmd(e.grossAmd)}</td><td>${fmtAmd(e.payoutAmd)}</td>
        <td>comm. ${fmtAmd(e.commissionAmd)}</td>
        <td>${esc(e.order?.id?.slice(0, 8) || "—")} <span class="muted">${esc(e.order?.type || "")}</span></td></tr>`).join("")
        || `<tr><td colspan="7" class="empty">No ledger entries yet</td></tr>`}
      </tbody></table></div>
    <div class="card"><h3 style="margin-bottom:10px">Account debt &amp; deletion status</h3>
      <table><thead><tr><th>Account</th><th>Outstanding debt</th><th>Credit limit</th><th>Pending payout</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${(debtAccounts.accounts || []).map((a) => `
        <tr>
          <td><strong>${esc(`${a.firstName ?? ""} ${a.lastName ?? ""}`.trim() || a.id)}</strong><br><span class="muted">${esc(a.email || a.phone || a.id)}</span></td>
          <td>${fmtAmd(a.outstandingDebtAmd)}${a.debtBlocked ? ' <span class="chip chip-warn">DEBT_BLOCKED</span>' : ""}</td>
          <td>${fmtAmd(a.creditLimitAmd)}</td>
          <td>${fmtAmd(a.pendingPayoutAmd)}</td>
          <td>${a.deletionStatus === "PENDING_DELETION" ? '<span class="chip chip-warn">PENDING_DELETION</span>' : '<span class="muted">—</span>'}</td>
          <td style="white-space:nowrap">
            ${a.outstandingDebtAmd > 0 ? `<button class="btn btn-sm" data-settle="${esc(a.id)}">Settle debt</button>` : ""}
            <button class="btn btn-sm btn-ghost" data-ledger="${esc(a.id)}">Ledger</button>
            <button class="btn btn-sm btn-ghost" data-limit="${esc(a.id)}">Limit</button>
          </td>
        </tr>`).join("") || `<tr><td colspan="6" class="empty">No accounts</td></tr>`}
      </tbody></table></div>`;

  root.querySelectorAll("[data-settle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const amount = prompt("Debt payment amount (AMD):");
      if (!amount) return;
      const receipt = prompt("Receipt / transfer reference:");
      if (!receipt) return;
      try {
        await api(`/admin/finance/accounts/${btn.dataset.settle}/settle-debt`, {
          method: "POST",
          body: JSON.stringify({ amountAmd: Number(amount), method: "BANK_TRANSFER", receiptReference: receipt }),
        });
        renderFinance(root);
      } catch (e) { alert(e.message); }
    });
  });
  root.querySelectorAll("[data-limit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const value = prompt("New credit limit (AMD):");
      if (value === null) return;
      try {
        await api(`/admin/finance/accounts/${btn.dataset.limit}/credit-limit`, {
          method: "PATCH",
          body: JSON.stringify({ creditLimitAmd: Number(value) || 0 }),
        });
        renderFinance(root);
      } catch (e) { alert(e.message); }
    });
  });
  root.querySelectorAll("[data-ledger]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const { entries } = await api(`/admin/finance/accounts/${btn.dataset.ledger}/ledger`);
        const lines = (entries || []).slice(0, 30).map((e) =>
          `${fmtDate(e.createdAt)} · ${e.kind} · ${e.amountAmd} AMD · ${e.reference || ""}`).join("\n");
        alert(lines || "No ledger entries.");
      } catch (e) { alert(e.message); }
    });
  });
}

/* ---------- Partners & users directory ---------- */

const PARTNER_KINDS = [
  { id: "all", label: "All" },
  { id: "driver", label: "Drivers" },
  { id: "merchant", label: "Merchants" },
  { id: "user", label: "Users" },
];

const PARTNER_SECTORS = [
  "all", "Rides", "Cargo & Moped", "Restaurant", "Grocery", "Pharmacy", "Shop", "Beauty", "Client",
];

const DRIVER_TIERS_BY_VEHICLE = {
  CAR: ["START", "COMFORT", "BUSINESS"],
  MOPED: ["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"],
  MOTORCYCLE: ["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"],
  VAN: ["CARGO"],
  SPRINTER: ["CARGO"],
  TRUCK: ["CARGO"],
};

const MERCHANT_CATEGORIES = ["FOOD", "GROCERY", "PHARMACY", "SHOP", "BEAUTY"];
const VEHICLE_TYPES = ["CAR", "MOTORCYCLE", "MOPED", "VAN", "SPRINTER", "TRUCK"];

let partnerItems = [];
let partnerQuery = { q: "", kind: "all", sector: "all", suspended: "" };
let partnerSearchTimer = null;

async function loadPartners(root) {
  const params = new URLSearchParams();
  if (partnerQuery.q) params.set("q", partnerQuery.q);
  if (partnerQuery.kind !== "all") params.set("kind", partnerQuery.kind);
  if (partnerQuery.sector !== "all") params.set("sector", partnerQuery.sector);
  if (partnerQuery.suspended) params.set("suspended", partnerQuery.suspended);
  const data = await api(`/admin/partners?${params.toString()}`);
  partnerItems = data.partners || [];
  paintPartners(root);
}

const STAFF_DEPARTMENT_LABELS = {
  OPERATIONS_MANAGEMENT: "Operations Management",
  USER_OPERATIONS: "User Operations / Support",
  PARTNER_ONBOARDING: "Partner Onboarding / Merchant & Fleet Ops",
  FINANCE: "Finance",
  MARKETING: "Marketing",
  ANALYST: "Read-Only Analyst",
};

function canCreateConsumerAccount() {
  return staffRoles.includes("SUPER_ADMIN") ||
    staffRoles.includes("ADMIN") ||
    staffPermissions.includes("users:create") ||
    staffDepartment === "OPERATIONS_MANAGEMENT" ||
    staffDepartment === "USER_OPERATIONS";
}

function canCreatePartnerAccount() {
  return staffRoles.includes("SUPER_ADMIN") ||
    staffRoles.includes("ADMIN") ||
    staffPermissions.includes("partners:create") ||
    staffDepartment === "OPERATIONS_MANAGEMENT" ||
    staffDepartment === "PARTNER_ONBOARDING";
}

function registrationSourceLabel(p) {
  if (p.registeredSource === "OPS_STAFF") {
    const who = p.createdByStaffName || "staff";
    const dept = p.createdByStaffDepartment
      ? STAFF_DEPARTMENT_LABELS[p.createdByStaffDepartment] ||
        String(p.createdByStaffDepartment).replaceAll("_", " ")
      : "";
    const id = p.createdByStaffCode || "";
    return `Registered by ${who}${dept ? ` · ${dept}` : ""}${id ? ` (ID: ${id})` : ""}`;
  }
  if (p.registeredSource === "SELF_WEB") return "Registered via Web";
  return "Registered via App";
}

function paintPartners(root) {
  const results = root.querySelector("#partners-results") || root;
  if (!partnerItems.length) {
    results.innerHTML = `<div class="card empty">No partners match the current filters.</div>`;
    return;
  }
  results.innerHTML = `<div class="card"><table>
    <thead><tr><th>Partner</th><th>Kind</th><th>Sector / Tier</th><th>Contact</th><th>Status</th><th>Registration source</th><th>Flags</th></tr></thead>
    <tbody>${partnerItems.map((p) => `
      <tr class="clickable" data-kind="${esc(p.kind)}" data-id="${esc(p.id)}">
        <td><strong>${esc(p.name)}</strong><br/><span class="muted">${esc(p.accountId || "")}</span></td>
        <td><span class="pill">${esc(p.kind)}</span></td>
        <td><span class="pill accent">${esc(p.sector || "—")}</span><br/>
          <span class="muted">${esc(p.tier || p.vehicleType || "")}</span></td>
        <td>${esc(p.contact || "—")}</td>
        <td>${p.suspended
          ? '<span class="pill bad">suspended</span>'
          : p.isVerified
            ? '<span class="pill ok">verified</span>'
            : `<span class="pill">${esc(p.verificationStatus || "pending")}</span>`}
          ${p.kind === "driver" && p.isOnline ? '<span class="pill ok">online</span>' : ""}</td>
        <td><span class="muted" style="font-size:12px">${esc(registrationSourceLabel(p))}</span></td>
        <td>${p.isSponsored ? '<span class="pill accent">sponsored</span>' : ""}
          ${p.featuredRank != null ? `<span class="pill">#${p.featuredRank}</span>` : ""}
          ${p.kind === "merchant" && Number(p.priorityScore) > 0 ? `<span class="pill">priority ${Number(p.priorityScore)}</span>` : ""}
          ${p.isPinned && (!p.pinnedUntil || new Date(p.pinnedUntil) > new Date()) ? '<span class="pill ok">pinned</span>' : ""}
          ${p.isPinned && p.pinRank != null ? `<span class="pill">pin #${p.pinRank}</span>` : ""}
          ${p.kind === "merchant" && !p.acceptsOrders ? '<span class="pill warn">orders off</span>' : ""}</td>
      </tr>`).join("")}
    </tbody></table></div>`;
  results.querySelectorAll("tr.clickable").forEach((row) => {
    row.addEventListener("click", () => {
      openPartnerDrawer(row.dataset.kind, row.dataset.id, root);
    });
  });
}

/* ---------- Merchant branch delivery-zone editor ---------- */

/**
 * Leaflet-based delivery-zone editor for a merchant branch. Supports a radius
 * circle (1–25 km) and tap-to-draw polygon vertices, persisted to neondb via
 * PUT /admin/merchants/:id/delivery-zone. Uses the same Leaflet build already
 * loaded by the platform Geofence editor.
 */
async function openMerchantDeliveryZoneEditor(merchantId, merchantName) {
  let overlay = document.getElementById("merchant-zone-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "merchant-zone-overlay";
    overlay.className = "drawer-overlay";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `<div class="drawer" style="max-width:820px"><div class="empty">Loading delivery zone…</div></div>`;
  overlay.onclick = (event) => { if (event.target === overlay) overlay.classList.add("hidden"); };
  let zone;
  try {
    zone = await api(`/admin/merchants/${encodeURIComponent(merchantId)}/delivery-zone`);
  } catch (error) {
    overlay.querySelector(".drawer").innerHTML =
      `<div class="empty">${esc(error.message || "Could not load the delivery zone.")}</div>`;
    return;
  }
  const z = zone.deliveryZone || {};
  const center = z.center || { lat: 40.1792, lng: 44.4991 };
  const state = {
    mode: z.deliveryZonePolygon?.coordinates?.length ? "polygon" : "radius",
    radiusKm: Number(z.deliveryRadiusKm) || 5,
    polygon: Array.isArray(z.deliveryZonePolygon?.coordinates?.[0])
      ? z.deliveryZonePolygon.coordinates[0].map(([lng, lat]) => ({ lat, lng }))
      : [],
    tiers: Array.isArray(z.deliveryFeeTiers) ? [...z.deliveryFeeTiers] : [],
  };
  const drawer = overlay.querySelector(".drawer");
  drawer.innerHTML = `
    <div class="drawer-head">
      <div><h3>Delivery zone</h3><span class="muted">${esc(merchantName)} · ${esc(z.name || "")}</span></div>
      <button class="btn ghost small" id="mz-close">Close</button>
    </div>
    <div class="drawer-body">
      <div style="display:flex;gap:8px;margin-bottom:10px">
        <button class="sector-tab ${state.mode === "radius" ? "active" : ""}" data-mz-mode="radius">Radius</button>
        <button class="sector-tab ${state.mode === "polygon" ? "active" : ""}" data-mz-mode="polygon">Draw zone</button>
      </div>
      <div id="mz-map" style="height:360px;border-radius:12px;overflow:hidden;background:#0d0d0f"></div>
      <div id="mz-radius-wrap" style="margin-top:12px;${state.mode === "radius" ? "" : "display:none"}">
        <label class="muted" style="font-size:12px">Delivery radius: <strong id="mz-radius-val">${state.radiusKm} km</strong>
          <input id="mz-radius" type="range" min="1" max="25" step="0.5" value="${state.radiusKm}" style="width:100%;margin-top:6px" />
        </label>
      </div>
      <div id="mz-poly-wrap" style="margin-top:12px;${state.mode === "polygon" ? "" : "display:none"}">
        <p class="muted" style="font-size:12px;margin:0 0 6px">Tap the map to add zone corners (min 3). Drag markers to fine-tune.</p>
        <button class="btn ghost small" id="mz-undo">Undo last corner</button>
        <button class="btn ghost small" id="mz-clear">Clear</button>
        <span class="muted" style="font-size:12px;margin-left:8px"><span id="mz-vertices">${Math.max(0, state.polygon.length)}</span> corners</span>
      </div>
      <div style="margin-top:14px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:13px">Distance fee tiers</strong>
          <button class="btn ghost small" id="mz-add-tier">+ Add tier</button>
        </div>
        <div id="mz-tiers" style="margin-top:8px;display:flex;flex-direction:column;gap:6px"></div>
      </div>
      <div class="hidden" id="mz-error" style="color:#e5484d;margin-top:10px;font-size:13px"></div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="btn primary" id="mz-save">Save delivery zone</button>
      </div>
    </div>`;
  drawer.querySelector("#mz-close").onclick = () => overlay.classList.add("hidden");

  const renderTiers = () => {
    const host = drawer.querySelector("#mz-tiers");
    host.innerHTML = state.tiers.length
      ? state.tiers.map((tier, index) => `
        <div style="display:flex;align-items:center;gap:8px">
          <span class="muted" style="font-size:12px">≤ km</span>
          <input type="number" min="1" max="50" value="${Number(tier.maxKm) || 1}" data-mz-tier-km="${index}" class="drawer-input" style="width:90px" />
          <span class="muted" style="font-size:12px">fee AMD</span>
          <input type="number" min="0" max="100000" value="${Number(tier.feeAmd) || 0}" data-mz-tier-fee="${index}" class="drawer-input" style="width:130px" />
          <button class="btn ghost small" data-mz-tier-remove="${index}">Remove</button>
        </div>`).join("")
      : `<span class="muted" style="font-size:12px">Optional — add 0–3, 3–6, 6–10 km bands.</span>`;
    host.querySelectorAll("[data-mz-tier-km]").forEach((input) => {
      input.addEventListener("input", () => {
        state.tiers[Number(input.dataset.mzTierKm)].maxKm = Number(input.value) || 1;
      });
    });
    host.querySelectorAll("[data-mz-tier-fee]").forEach((input) => {
      input.addEventListener("input", () => {
        state.tiers[Number(input.dataset.mzTierFee)].feeAmd = Number(input.value) || 0;
      });
    });
    host.querySelectorAll("[data-mz-tier-remove]").forEach((button) => {
      button.addEventListener("click", () => {
        state.tiers.splice(Number(button.dataset.mzTierRemove), 1);
        renderTiers();
      });
    });
  };
  renderTiers();
  drawer.querySelector("#mz-add-tier").addEventListener("click", () => {
    const last = state.tiers[state.tiers.length - 1];
    state.tiers.push({ maxKm: Math.min(50, (last?.maxKm || 2) + 2), feeAmd: last?.feeAmd || 500 });
    renderTiers();
  });

  await loadMapLibre();
  const map = new maplibregl.Map({
    container: drawer.querySelector("#mz-map"),
    style: FLEET_MAP_STYLE,
    center: [center.lng, center.lat],
    zoom: 13,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl(), "top-right");

  const circleSourceId = "mz-radius";
  const polygonSourceId = "mz-polygon";
  const vertices = [];
  const polygonMarkers = [];
  let radiusSourceAdded = false;

  const buildCircle = (km) => {
    const latDelta = km / 111.32;
    const lngDelta = km / (111.32 * Math.cos((center.lat * Math.PI) / 180));
    const ring = [];
    for (let i = 0; i <= 64; i += 1) {
      const a = (i / 64) * Math.PI * 2;
      ring.push([center.lng + lngDelta * Math.cos(a), center.lat + latDelta * Math.sin(a)]);
    }
    return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
  };

  const drawCircle = () => {
    if (!map.isStyleLoaded()) return;
    const data = buildCircle(state.radiusKm);
    if (!map.getSource(circleSourceId)) {
      map.addSource(circleSourceId, { type: "geojson", data });
      map.addLayer({ id: `${circleSourceId}-fill`, type: "fill", source: circleSourceId, paint: { "fill-color": "#0066FF", "fill-opacity": 0.14 } });
      map.addLayer({ id: `${circleSourceId}-line`, type: "line", source: circleSourceId, paint: { "line-color": "#0066FF", "line-width": 1.5 } });
      radiusSourceAdded = true;
    } else {
      map.getSource(circleSourceId).setData(data);
    }
    const vis = state.mode === "radius" ? "visible" : "none";
    for (const layerId of [`${circleSourceId}-fill`, `${circleSourceId}-line`]) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, "visibility", vis);
    }
  };

  const drawPolygon = () => {
    if (!map.isStyleLoaded()) return;
    const ring = state.polygon.map((p) => [p.lng, p.lat]);
    if (ring.length >= 3) ring.push([...ring[0]]);
    const data = { type: "FeatureCollection", features: state.polygon.length >= 3
      ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }]
      : [] };
    if (!map.getSource(polygonSourceId)) {
      map.addSource(polygonSourceId, { type: "geojson", data });
      map.addLayer({ id: `${polygonSourceId}-fill`, type: "fill", source: polygonSourceId, paint: { "fill-color": "#22C55E", "fill-opacity": 0.18 } });
      map.addLayer({ id: `${polygonSourceId}-line`, type: "line", source: polygonSourceId, paint: { "line-color": "#16A34A", "line-width": 2 } });
    } else {
      map.getSource(polygonSourceId).setData(data);
    }
    for (const marker of polygonMarkers) marker.remove();
    polygonMarkers.length = 0;
    if (state.mode === "polygon") {
      state.polygon.forEach((point, index) => {
        const marker = new maplibregl.Marker({ color: "#16A34A" })
          .setLngLat([point.lng, point.lat])
          .addTo(map);
        marker.getElement().addEventListener("click", () => {
          state.polygon.splice(index, 1);
          drawPolygon();
          drawer.querySelector("#mz-vertices").textContent = String(Math.max(0, state.polygon.length));
        });
        polygonMarkers.push(marker);
      });
    }
    const vis = state.mode === "polygon" ? "visible" : "none";
    for (const layerId of [`${polygonSourceId}-fill`, `${polygonSourceId}-line`]) {
      if (map.getLayer(layerId)) map.setLayoutProperty(layerId, "visibility", vis);
    }
  };

  map.on("load", () => { drawCircle(); drawPolygon(); refineStoreMarker(); });
  map.on("style.load", () => { drawCircle(); drawPolygon(); });

  // Store pin.
  let storeMarker = null;
  function refineStoreMarker() {
    if (storeMarker) storeMarker.remove();
    storeMarker = new maplibregl.Marker({ color: "#0066FF" })
      .setLngLat([center.lng, center.lat])
      .addTo(map);
  }

  map.on("click", (event) => {
    if (state.mode !== "polygon") return;
    state.polygon.push({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    drawer.querySelector("#mz-vertices").textContent = String(Math.max(0, state.polygon.length));
    drawPolygon();
  });

  drawer.querySelectorAll("[data-mz-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      state.mode = button.dataset.mzMode;
      drawer.querySelectorAll("[data-mz-mode]").forEach((b) => b.classList.toggle("active", b === button));
      drawer.querySelector("#mz-radius-wrap").style.display = state.mode === "radius" ? "" : "none";
      drawer.querySelector("#mz-poly-wrap").style.display = state.mode === "polygon" ? "" : "none";
      drawCircle();
      drawPolygon();
    });
  });
  drawer.querySelector("#mz-radius").addEventListener("input", (event) => {
    state.radiusKm = Number(event.target.value) || 5;
    drawer.querySelector("#mz-radius-val").textContent = `${state.radiusKm} km`;
    drawCircle();
  });
  drawer.querySelector("#mz-undo").addEventListener("click", () => {
    state.polygon.pop();
    drawer.querySelector("#mz-vertices").textContent = String(Math.max(0, state.polygon.length));
    drawPolygon();
  });
  drawer.querySelector("#mz-clear").addEventListener("click", () => {
    state.polygon = [];
    drawer.querySelector("#mz-vertices").textContent = "0";
    drawPolygon();
  });
  drawer.querySelector("#mz-save").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const err = drawer.querySelector("#mz-error");
    err.classList.add("hidden");
    if (state.mode === "polygon" && state.polygon.length < 3) {
      err.textContent = "Add at least 3 corners to the polygon zone, or switch to Radius.";
      err.classList.remove("hidden");
      return;
    }
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      const ring = state.polygon.map((p) => [p.lng, p.lat]);
      if (ring.length >= 3) ring.push([...ring[0]]);
      await api(`/admin/merchants/${encodeURIComponent(merchantId)}/delivery-zone`, {
        method: "PUT",
        body: JSON.stringify({
          deliveryRadiusKm: state.radiusKm,
          deliveryZonePolygon: state.mode === "polygon" ? { type: "Polygon", coordinates: [ring] } : null,
          deliveryFeeTiers: state.tiers.length ? state.tiers : null,
        }),
      });
      button.textContent = "Saved ✓";
      setTimeout(() => { button.disabled = false; button.textContent = "Save delivery zone"; }, 1800);
    } catch (error) {
      err.textContent = error.message || "Could not save the delivery zone.";
      err.classList.remove("hidden");
      button.disabled = false;
      button.textContent = "Save delivery zone";
    }
  });
}

async function renderPartners(root) {
  root.innerHTML = `<div class="empty">Loading partners…</div>`;
  const toolbar = document.createElement("div");
  toolbar.className = "queue-toolbar";
  toolbar.innerHTML = `
    <input type="search" id="partner-search" placeholder="Search name, email, phone, account ID, business…" />
    <div class="sector-tabs" id="partner-kinds">${PARTNER_KINDS.map((k) =>
      `<button class="sector-tab ${partnerQuery.kind === k.id ? "active" : ""}" data-kind="${k.id}">${k.label}</button>`).join("")}
    </div>
    <div class="sector-tabs" id="partner-sectors">${PARTNER_SECTORS.map((s) =>
      `<button class="sector-tab ${partnerQuery.sector === s ? "active" : ""}" data-sector="${s}">${s === "all" ? "All sectors" : s}</button>`).join("")}
    </div>
    <label class="muted" style="display:flex;gap:8px;align-items:center;font-size:12px">
      <input type="checkbox" id="partner-suspended" ${partnerQuery.suspended === "true" ? "checked" : ""} style="width:auto" />
      Show suspended only
    </label>
    <div style="margin-left:auto;display:flex;gap:8px">
      ${canCreateConsumerAccount() ? '<button class="sector-tab" id="partner-create-user">+ Create User</button>' : ""}
      ${canCreatePartnerAccount() ? '<button class="sector-tab active" id="partner-create-business">+ Create Partner</button>' : ""}
    </div>
    <div id="partner-create" class="card hidden"></div>
    <div id="partners-results"></div>`;
  root.innerHTML = "";
  root.appendChild(toolbar);

  toolbar.querySelector("#partner-search").addEventListener("input", (e) => {
    clearTimeout(partnerSearchTimer);
    partnerSearchTimer = setTimeout(() => {
      partnerQuery.q = e.target.value.trim();
      loadPartners(root).catch((err) => alert(err.message));
    }, 250);
  });
  toolbar.querySelectorAll("#partner-kinds [data-kind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      partnerQuery.kind = btn.dataset.kind;
      toolbar.querySelectorAll("#partner-kinds [data-kind]").forEach((b) => b.classList.toggle("active", b === btn));
      loadPartners(root).catch((err) => alert(err.message));
    });
  });
  toolbar.querySelectorAll("#partner-sectors [data-sector]").forEach((btn) => {
    btn.addEventListener("click", () => {
      partnerQuery.sector = btn.dataset.sector;
      toolbar.querySelectorAll("#partner-sectors [data-sector]").forEach((b) => b.classList.toggle("active", b === btn));
      loadPartners(root).catch((err) => alert(err.message));
    });
  });
  toolbar.querySelector("#partner-suspended").addEventListener("change", (e) => {
    partnerQuery.suspended = e.target.checked ? "true" : "";
    loadPartners(root).catch((err) => alert(err.message));
  });
  const createHost = toolbar.querySelector("#partner-create");
  toolbar.querySelector("#partner-create-user")?.addEventListener("click", () => {
    createHost.classList.remove("hidden");
    renderCreateAccountForm(createHost, () => loadPartners(root).catch(() => {}), "consumer", root);
  });
  toolbar.querySelector("#partner-create-business")?.addEventListener("click", () => {
    createHost.classList.remove("hidden");
    renderCreateAccountForm(createHost, () => loadPartners(root).catch(() => {}), "partner", root);
  });

  try {
    await loadPartners(root);
    root._quietRefresh = () => loadPartners(root);
  } catch (err) {
    const results = root.querySelector("#partners-results");
    if (results) results.innerHTML = `<div class="card empty">${esc(err.message)}</div>`;
  }
}

/* ---------- Staff-assisted account creation ---------- */

const DRIVER_ROLES = new Set(["ride_driver", "cargo_driver", "moped_courier"]);
const FLEET_ROLES = new Set(["fleet_partner"]);
const MERCHANT_ROLES = new Set(["restaurant", "grocery_store", "pharmacy", "shop", "beauty"]);
const ONBOARDING_VEHICLE_TYPES = ["CAR", "MOPED", "VAN", "TRUCK"];
const SHOP_ACTIVITIES = [
  "Clothing & Shoes",
  "Electronics & Smartphones",
  "Flowers & Bouquets",
  "Gifts, Souvenirs & Party",
  "Home Decor & Kitchenware",
  "Kids, Toys & Baby Gear",
  "Books, Stationery & Office",
  "Sports & Fitness",
  "Auto Parts & Accessories",
  "Jewelry, Watches & Optics",
  "Pet Shop",
  "Other / Else",
];
const KYC_DOCUMENT_CHECKLISTS = {
  consumer: ["ID front", "ID back", "Live selfie"],
  ride_driver: ["ID front", "ID back", "Driver's license", "Vehicle registration", "Live selfie"],
  cargo_driver: ["ID front", "ID back", "Driver's license", "Vehicle registration", "Live selfie"],
  moped_courier: ["ID front", "ID back", "Courier license", "Moped registration", "Live selfie"],
  fleet_partner: ["Owner ID", "Business registration", "Tax registration", "Fleet vehicle records", "Live selfie"],
  restaurant: ["Owner ID", "Business registration", "Tax registration", "Storefront photo"],
  grocery_store: ["Owner ID", "Business registration", "Tax registration", "Storefront photo"],
  pharmacy: ["Owner ID", "Business registration", "Tax registration", "Storefront photo"],
  shop: ["Owner ID", "Business registration", "Tax registration", "Storefront photo"],
  beauty: ["Owner ID", "Business registration", "Tax registration", "Storefront photo"],
};

/**
 * Reference handle to the live control methods of the currently-open
 * #partner-create form. Set by renderCreateAccountForm so the KYC scan modal
 * (and any document-scan flow) can auto-fill the form without re-querying or
 * assuming the form is still mounted.
 */
let activeCreateFormControls = null;

/**
 * Delegated binding for #partner-create. Using document-level event delegation
 * guarantees role switching, submit, and cancel work regardless of when the
 * form is (re)rendered — the inline per-element listeners were the reason the
 * card sometimes appeared inert after a re-render. Inputs are identified by
 * id; the submit/cancel buttons by data attributes.
 */
const PARTNER_ROLE_SELECT = "#ca-role";
const PARTNER_VEHICLE_IDS = ["ca-vehicle-wrap", "ca-plate-wrap", "ca-make-wrap", "ca-model-wrap", "ca-color-wrap"];

function syncPartnerRoleVisibility() {
  const card = document.getElementById("partner-create");
  if (!card || card.classList.contains("hidden")) return;
  const roleSelect = card.querySelector(PARTNER_ROLE_SELECT);
  if (!roleSelect) return;
  const role = roleSelect.value;
  const isFleet = FLEET_ROLES.has(role);
  const isMerchant = MERCHANT_ROLES.has(role);
  const isDriver = DRIVER_ROLES.has(role);
  const show = (id, visible) => {
    const el = card.querySelector(`#${id}`);
    if (el) el.style.display = visible ? "" : "none";
  };
  for (const id of PARTNER_VEHICLE_IDS) show(id, isDriver);
  show("ca-fleetcap-wrap", isFleet);
  show("ca-biz-wrap", isMerchant || isFleet);
  show("ca-tax-wrap", isMerchant || isFleet);
  show("ca-owner-id-wrap", isMerchant);
  show("ca-addr-wrap", isMerchant);
  show("ca-commission-wrap", isMerchant);
  show("ca-lat-wrap", isMerchant);
  show("ca-lng-wrap", isMerchant);
  show("ca-shop-activity-wrap", role === "shop");
  const bizLabel = card.querySelector("#ca-biz-label");
  if (bizLabel) bizLabel.textContent = isFleet ? "Company / Fleet name" : "Business name";
  if (isDriver) {
    const veh = card.querySelector("#ca-veh");
    if (veh) veh.value = role === "moped_courier" ? "MOPED" : role === "cargo_driver" ? "VAN" : "CAR";
  }
}

document.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.matches(PARTNER_ROLE_SELECT)) {
    syncPartnerRoleVisibility();
  }
});

/**
 * Delegated submit/cancel for #partner-create. Matches every supported
 * selector so the buttons work regardless of when the form was rendered:
 *   submit → #partner-create-submit, [data-action="partner-create-submit"],
 *            #ca-submit, button[type=submit] inside #partner-create
 *   cancel → #partner-create-cancel, [data-action="partner-create-cancel"],
 *            #ca-cancel
 */
const PARTNER_SUBMIT_SELECTOR =
  "#partner-create-submit, [data-action=\"partner-create-submit\"], #ca-submit";
const PARTNER_CANCEL_SELECTOR =
  "#partner-create-cancel, [data-action=\"partner-create-cancel\"], #ca-cancel";

function resetAndClosePartnerCreate() {
  const host = document.getElementById("partner-create");
  if (!host) return;
  host.innerHTML = "";
  host.classList.add("hidden");
  activeCreateFormControls = null;
  const anchor = document.getElementById("partners-results") || host;
  anchor.scrollIntoView?.({ block: "start", behavior: "smooth" });
}

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const cancelBtn = target.closest(PARTNER_CANCEL_SELECTOR);
  if (cancelBtn) {
    event.preventDefault();
    resetAndClosePartnerCreate();
    return;
  }
  const submitBtn = target.closest(PARTNER_SUBMIT_SELECTOR) ||
    target.closest("#partner-create button[type=\"submit\"]");
  if (submitBtn) {
    event.preventDefault();
    const host = document.getElementById("partner-create");
    const fn = host?.__submitCreateAccountForm;
    if (typeof fn === "function") void fn();
  }
}, true);

document.addEventListener("submit", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return;
  if (!target.matches("#partner-create form, form[data-partner-create-form]")) return;
  event.preventDefault();
  const host = document.getElementById("partner-create");
  const fn = host?.__submitCreateAccountForm;
  if (typeof fn === "function") void fn();
}, true);

/**
 * Mirrors the backend `createAccountSchema` so an invalid form never submits
 * and every failure is explained inline instead of disappearing in the network
 * tab. Returns `{ fieldId, message }` or `null`.
 */
function validateCreateAccountInput(body, kind) {
  const fail = (fieldId, message) => ({ fieldId, message });
  const email = body.email || "";
  if (!email) return fail("ca-email", "Email is required.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail("ca-email", "Enter a valid email address.");
  }
  const phone = body.phone || "";
  if (!phone) return fail("ca-phone", "Phone number is required.");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    return fail("ca-phone", "Phone must be in E.164 format (e.g. +37499123456).");
  }
  const password = body.password || "";
  if (password.length < 12) return fail("ca-pass", "Password must be at least 12 characters.");
  if (password.length > 128) return fail("ca-pass", "Password must be 128 characters or fewer.");
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return fail("ca-pass", "Password must contain a lowercase letter, an uppercase letter and a digit.");
  }
  if (!body.firstName || body.firstName.length < 2) {
    return fail("ca-first", "First name must be at least 2 characters.");
  }
  if (!body.lastName || body.lastName.length < 2) {
    return fail("ca-last", "Last name must be at least 2 characters.");
  }
  if (!body.reason || body.reason.length < 5) {
    return fail("ca-reason", "Reason must be at least 5 characters (it is stored in the audit log).");
  }
  if (kind !== "partner") return null;
  if (!body.partnerRole) return fail("ca-role", "Select a partner role.");
  if (DRIVER_ROLES.has(body.partnerRole)) {
    if (!body.vehicleType) return fail("ca-veh", "Select a vehicle type.");
    if (!body.vehicleRegistration) return fail("ca-plate", "Vehicle plate / registration is required.");
    if (!body.vehicleMake) return fail("ca-make", "Vehicle make is required.");
    if (!body.vehicleModel) return fail("ca-model", "Vehicle model is required.");
    if (!body.vehicleColor) return fail("ca-color", "Vehicle color is required.");
    return null;
  }
  if (!body.businessName || body.businessName.length < 2) {
    return fail("ca-biz", "Business name must be at least 2 characters.");
  }
  if (!body.taxId || body.taxId.length < 3) {
    return fail("ca-tax", "Tax ID (TIN) is required.");
  }
  if (FLEET_ROLES.has(body.partnerRole)) {
    if (!Number.isFinite(body.fleetCapacity) || body.fleetCapacity < 1) {
      return fail("ca-fleetcap", "Fleet capacity must be at least 1 vehicle.");
    }
    return null;
  }
  if (!body.address || body.address.length < 5) {
    return fail("ca-addr", "Enter the business address.");
  }
  if (!Number.isFinite(body.latitude) || !Number.isFinite(body.longitude)) {
    return fail("ca-addr", "Choose a business address from the suggestions, or enter valid latitude and longitude.");
  }
  if (body.partnerRole === "shop" && !body.registrationDetails?.shopActivity) {
    return fail("ca-shop-activity", "Select a shop activity.");
  }
  return null;
}

function renderCreateAccountForm(host, onCreated, kind, root) {
  const canCreate = kind === "consumer"
    ? canCreateConsumerAccount()
    : canCreatePartnerAccount();
  if (!canCreate) {
    host.innerHTML = `<div class="empty">Your role cannot create this account type.</div>`;
    return;
  }
  const partnerFields = kind === "partner" ? `
    <label class="muted" style="font-size:12px;grid-column:1/-1">Partner role
      <select id="ca-role" class="drawer-input" style="margin-top:4px">
        <optgroup label="Drivers &amp; Couriers">
          <option value="ride_driver">Ride Driver</option>
          <option value="moped_courier">Moped Courier</option>
          <option value="cargo_driver">Cargo Driver</option>
          <option value="fleet_partner">Fleet Owner</option>
        </optgroup>
        <optgroup label="Merchants &amp; Businesses">
          <option value="restaurant">Restaurant</option>
          <option value="grocery_store">Grocery / Market</option>
          <option value="pharmacy">Pharmacy</option>
          <option value="shop">Shop</option>
          <option value="beauty">Beauty</option>
        </optgroup>
      </select>
    </label>
    <div id="ca-driver-fields" style="display:contents">
      <label class="muted" style="font-size:12px" id="ca-vehicle-wrap">Vehicle type
        <select id="ca-veh" class="drawer-input" style="margin-top:4px">${ONBOARDING_VEHICLE_TYPES.map((v) => `<option value="${v}">${v}</option>`).join("")}</select></label>
      <label class="muted" style="font-size:12px" id="ca-plate-wrap">Vehicle plate / registration
        <input id="ca-plate" class="drawer-input" style="margin-top:4px" /></label>
      <label class="muted" style="font-size:12px" id="ca-make-wrap">Vehicle make
        <input id="ca-make" class="drawer-input" style="margin-top:4px" /></label>
      <label class="muted" style="font-size:12px" id="ca-model-wrap">Vehicle model
        <input id="ca-model" class="drawer-input" style="margin-top:4px" /></label>
      <label class="muted" style="font-size:12px" id="ca-color-wrap">Vehicle color
        <input id="ca-color" class="drawer-input" style="margin-top:4px" /></label>
    </div>
    <div id="ca-fleet-fields" style="display:contents">
      <label class="muted" style="font-size:12px;display:none" id="ca-fleetcap-wrap">Fleet capacity (vehicles)
        <input id="ca-fleetcap" type="number" min="1" class="drawer-input" style="margin-top:4px" /></label>
    </div>
    <div id="ca-merchant-fields" style="display:contents">
      <label class="muted" style="font-size:12px;display:none" id="ca-biz-wrap"><span id="ca-biz-label">Business name</span>
        <input id="ca-biz" class="drawer-input" style="margin-top:4px" /></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-addr-wrap">Business address
        <input id="ca-addr" class="drawer-input" style="margin-top:4px" autocomplete="off" />
        <div id="ca-address-suggestions" class="hidden" style="margin-top:4px"></div></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-tax-wrap">Tax ID (TIN)
        <input id="ca-tax" class="drawer-input" style="margin-top:4px" /></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-owner-id-wrap">Owner ID / legal reference
        <input id="ca-owner-id" class="drawer-input" style="margin-top:4px" autocomplete="off" /></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-shop-activity-wrap">Shop Activity
        <select id="ca-shop-activity" class="drawer-input" style="margin-top:4px"><option value="" selected disabled>Select shop activity</option>${SHOP_ACTIVITIES.map((activity) => `<option value="${esc(activity)}">${esc(activity)}</option>`).join("")}</select></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-commission-wrap">Commission %
        <input id="ca-commission" type="number" min="0" max="100" step="0.1" class="drawer-input" style="margin-top:4px" placeholder="e.g. 15" /></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-lat-wrap">Latitude
        <input id="ca-lat" class="drawer-input" style="margin-top:4px" placeholder="Select an address above" /></label>
      <label class="muted" style="font-size:12px;display:none" id="ca-lng-wrap">Longitude
        <input id="ca-lng" class="drawer-input" style="margin-top:4px" placeholder="Select an address above" /></label>
    </div>
  ` : "";
  host.innerHTML = `
    <h3 style="margin-bottom:6px">${kind === "consumer" ? "Create user" : "Create partner"}</h3>
    ${kind === "partner" ? '<p class="muted" style="margin:0 0 12px">Partner accounts remain unverified until documents are submitted and approved by a separate KYC officer.</p>' : ""}
    <form id="partner-create-form" data-partner-create-form novalidate autocomplete="off" style="display:contents">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
      <label class="muted" style="font-size:12px">First name
        <input id="ca-first" class="drawer-input" style="margin-top:4px" autocomplete="given-name" required /></label>
      <label class="muted" style="font-size:12px">Last name
        <input id="ca-last" class="drawer-input" style="margin-top:4px" autocomplete="family-name" required /></label>
      <label class="muted" style="font-size:12px">Email
        <input id="ca-email" type="email" class="drawer-input" style="margin-top:4px" autocomplete="email" required /></label>
      <label class="muted" style="font-size:12px">Phone E.164
        <input id="ca-phone" class="drawer-input" style="margin-top:4px" placeholder="+37499123456" autocomplete="tel" required /></label>
      <label class="muted" style="font-size:12px">Password (min 12, mixed)
        <input id="ca-pass" type="password" class="drawer-input" style="margin-top:4px" autocomplete="new-password" required /></label>
      ${partnerFields}
      <label class="muted" style="font-size:12px;grid-column:1/-1">Reason
        <input id="ca-reason" class="drawer-input" style="margin-top:4px" required /></label>
    </div>
    <div style="margin-top:10px;display:flex;flex-wrap:wrap;align-items:center;gap:8px">
      <div id="ca-error" class="hidden" role="alert" aria-live="polite" style="flex-basis:100%;color:var(--bad,#e5484d);font-size:12px;line-height:1.45;margin:0 0 4px"></div>
      ${kind === "consumer" ? '<label class="muted" style="display:flex;align-items:center;gap:6px"><input id="ca-consumer-kyc" type="checkbox" style="width:auto" /> Continue with Phone (Consumer ID KYC)</label>' : ""}
      <button type="submit" class="sector-tab active" id="ca-submit" data-action="partner-create-submit">${kind === "consumer" ? "Create user" : "Create Partner & Submit for Verification"}</button>
      <button type="button" class="sector-tab" id="ca-cancel" data-action="partner-create-cancel">Cancel</button>
    </div>
    </form>`;

  const $ = (id) => host.querySelector(`#${id}`);
  let selectedBusinessLocation = null;
  let addressSearchTimer = null;
  activeCreateFormControls = {
    host,
    kind,
    applyFields: (fields) => {
      if (!fields || typeof fields !== "object") return;
      const softSet = (id, value) => {
        if (typeof value !== "string" || !value.trim()) return;
        const input = host.querySelector(`#${id}`);
        if (input instanceof HTMLInputElement && !input.value.trim()) {
          input.value = value.trim();
        }
      };
      softSet("ca-first", fields.firstName ?? fields.ownerFirstName);
      softSet("ca-last", fields.lastName ?? fields.ownerLastName);
      softSet("ca-owner-id", fields.ownerIdNumber ?? fields.driverLicenseNumber);
      softSet("ca-plate", fields.plateNumber);
      softSet("ca-color", fields.vehicleColor);
      softSet("ca-biz", fields.businessName);
      softSet("ca-tax", fields.tinHvhh);
      softSet("ca-addr", fields.businessAddress);
      if (typeof fields.vehicleMakeModel === "string" && fields.vehicleMakeModel.trim()) {
        const parts = fields.vehicleMakeModel.trim().split(/\s+/);
        softSet("ca-make", parts[0]);
        if (parts.length > 1) softSet("ca-model", parts.slice(1).join(" "));
      }
    },
  };
  if (kind === "partner") {
    syncPartnerRoleVisibility();
    $("ca-role").addEventListener("change", syncPartnerRoleVisibility);
    $("ca-addr").addEventListener("input", (event) => {
      selectedBusinessLocation = null;
      const input = event.target.value.trim();
      const suggestions = $("ca-address-suggestions");
      clearTimeout(addressSearchTimer);
      if (input.length < 2) {
        suggestions.replaceChildren();
        suggestions.classList.add("hidden");
        return;
      }
      addressSearchTimer = setTimeout(async () => {
        try {
          const result = await api("/places/autocomplete", {
            method: "POST",
            body: JSON.stringify({ input, languageCode: "en" }),
          });
          if ($("ca-addr").value.trim() !== input) return;
          const items = Array.isArray(result.suggestions) ? result.suggestions : [];
          suggestions.innerHTML = items.map((item, index) =>
            `<button type="button" class="sector-tab" data-place-index="${index}" style="display:block;width:100%;text-align:left;margin-top:4px">${esc(item.label)}${item.subtitle ? `<br/><span class="muted">${esc(item.subtitle)}</span>` : ""}</button>`
          ).join("") || '<span class="muted">No address matches found.</span>';
          suggestions.classList.remove("hidden");
          suggestions.querySelectorAll("[data-place-index]").forEach((button) => {
            button.addEventListener("click", () => {
              const selected = items[Number(button.dataset.placeIndex)];
              if (!selected || typeof selected.location?.lat !== "number" || typeof selected.location?.lng !== "number") return;
              selectedBusinessLocation = selected.location;
              $("ca-addr").value = selected.label;
              if ($("ca-lat")) $("ca-lat").value = String(selected.location.lat);
              if ($("ca-lng")) $("ca-lng").value = String(selected.location.lng);
              suggestions.classList.add("hidden");
              suggestions.replaceChildren();
            });
          });
        } catch (error) {
          if ($("ca-addr").value.trim() !== input) return;
          suggestions.innerHTML = `<span class="muted">${esc(error.message || "Address search is unavailable.")}</span>`;
          suggestions.classList.remove("hidden");
        }
      }, 300);
    });
  }
  // Cancel is handled by the document-level delegated listener
  // (resetAndClosePartnerCreate) so it works across re-renders.
  let submitting = false;
  const setSubmitting = (busy) => {
    const button = $("ca-submit");
    if (!button) return;
    if (busy) {
      button.dataset.idleLabel = button.textContent;
      button.textContent = kind === "consumer" ? "Creating user…" : "Creating partner…";
    } else if (button.dataset.idleLabel) {
      button.textContent = button.dataset.idleLabel;
      delete button.dataset.idleLabel;
    }
    button.disabled = busy;
    button.setAttribute("aria-busy", busy ? "true" : "false");
  };
  const clearError = () => {
    const err = $("ca-error");
    if (err) {
      err.textContent = "";
      err.classList.add("hidden");
    }
    host.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
  };
  const showError = (message, fieldId) => {
    const err = $("ca-error");
    if (err) {
      err.textContent = message;
      err.classList.remove("hidden");
      err.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
    const field = fieldId ? $(fieldId) : null;
    if (field instanceof HTMLElement) {
      field.setAttribute("aria-invalid", "true");
      field.focus({ preventScroll: true });
      field.addEventListener("input", () => field.removeAttribute("aria-invalid"), { once: true });
    }
  };
  const submitCreateAccountForm = async () => {
    if (submitting) return;
    clearError();
    const body = {
      kind,
      email: $("ca-email").value.trim(),
      password: $("ca-pass").value,
      firstName: $("ca-first").value.trim(),
      lastName: $("ca-last").value.trim(),
      phone: $("ca-phone").value.trim(),
      reason: $("ca-reason").value.trim(),
    };
    if (kind === "partner") {
      body.partnerRole = $("ca-role").value;
      const registrationDetails = {};
      if (DRIVER_ROLES.has(body.partnerRole)) {
        body.vehicleType = $("ca-veh").value;
        body.vehicleRegistration = $("ca-plate").value.trim();
        body.vehicleMake = $("ca-make").value.trim();
        body.vehicleModel = $("ca-model").value.trim();
        body.vehicleColor = $("ca-color").value.trim();
      } else {
        body.businessName = $("ca-biz").value.trim();
        body.taxId = $("ca-tax").value.trim();
        if (FLEET_ROLES.has(body.partnerRole)) {
          body.fleetCapacity = Number($("ca-fleetcap").value);
        } else {
          body.category = {
            restaurant: "FOOD",
            grocery_store: "GROCERY",
            pharmacy: "PHARMACY",
            shop: "SHOP",
            beauty: "BEAUTY",
          }[body.partnerRole];
          body.address = $("ca-addr").value.trim();
          if (selectedBusinessLocation) {
            body.latitude = selectedBusinessLocation.lat;
            body.longitude = selectedBusinessLocation.lng;
          }
          if (body.partnerRole === "shop") {
            registrationDetails.shopActivity = $("ca-shop-activity").value;
          }
          if ($("ca-owner-id").value.trim()) {
            registrationDetails.ownerIdNumber = $("ca-owner-id").value.trim();
          }
          const commissionRaw = $("ca-commission") ? $("ca-commission").value.trim() : "";
          if (commissionRaw) {
            const commission = Number(commissionRaw);
            if (Number.isFinite(commission) && commission >= 0 && commission <= 100) {
              registrationDetails.merchantCommissionPercent = commission;
            }
          }
          // Manual lat/lng entry as a fallback to geocoding.
          const latRaw = $("ca-lat") ? $("ca-lat").value.trim() : "";
          const lngRaw = $("ca-lng") ? $("ca-lng").value.trim() : "";
          if (!selectedBusinessLocation && latRaw && lngRaw) {
            const lat = Number(latRaw);
            const lng = Number(lngRaw);
            if (Number.isFinite(lat) && Number.isFinite(lng) &&
                lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
              body.latitude = lat;
              body.longitude = lng;
            }
          }
        }
      }
      body.registrationDetails = registrationDetails;
    }

    const invalid = validateCreateAccountInput(body, kind);
    if (invalid) {
      showError(invalid.message, invalid.fieldId);
      return;
    }

    submitting = true;
    setSubmitting(true);
    try {
      const result = await api("/admin/partners/create-account", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const account = result && result.account;
      if (!account || typeof account.id !== "string" || !account.id) {
        throw new Error("The server did not return the created account. Refresh the partner list to confirm.");
      }
      if (kind === "partner") {
        host.innerHTML = `
          <div class="pill ok">Partner profile created · ${esc(account.accountId || account.id)}</div>
          <p class="muted" style="margin:8px 0">Keep this panel open to pair a phone and attach documents to this profile.</p>
          <div id="partner-inline-scan"></div>`;
        onCreated();
        openKycScanModal(root, {
          targetUserId: account.id,
          partnerRole: body.partnerRole,
          note: `OPS onboarding ${body.partnerRole}`,
          inlineHost: host.querySelector("#partner-inline-scan"),
          onSubmitted: onCreated,
        });
      } else if ($("ca-consumer-kyc")?.checked) {
        host.innerHTML = `
          <div class="pill ok">Consumer created · ${esc(account.accountId || account.id)}</div>
          <p class="muted" style="margin:8px 0">Keep this panel open to pair a phone and attach identity documents.</p>
          <div id="partner-inline-scan"></div>`;
        onCreated();
        openKycScanModal(root, {
          targetUserId: account.id,
          partnerRole: "consumer",
          note: "OPS consumer identity KYC",
          inlineHost: host.querySelector("#partner-inline-scan"),
          onSubmitted: onCreated,
        });
      } else {
        host.classList.add("hidden");
        host.innerHTML = "";
        onCreated();
        alert(`User created: ${account.email || body.email} (${account.accountId || account.id})`);
      }
    } catch (error) {
      showError(error && error.message ? error.message : "Could not create the account. Check the connection and try again.");
    } finally {
      submitting = false;
      setSubmitting(false);
    }
  };

  // Submit is handled by the document-level delegated listeners above, so it
  // keeps working after any re-render. Register the live handler for them.
  host.__submitCreateAccountForm = submitCreateAccountForm;
}

/* ---------- Partner drawer ---------- */

function fieldRow(label, control) {
  return `<div class="drawer-field"><label>${esc(label)}</label>${control}</div>`;
}

function selectControl(name, options, current) {
  return `<select name="${name}" class="drawer-input">${options.map((o) =>
    `<option value="${esc(o)}" ${o === current ? "selected" : ""}>${esc(String(o).replaceAll("_", " "))}</option>`).join("")}
    ${current != null && !options.includes(current) ? `<option value="${esc(current)}" selected>${esc(String(current).replaceAll("_", " "))}</option>` : ""}
  </select>`;
}

function textControl(name, value, placeholder = "") {
  return `<input name="${name}" class="drawer-input" value="${esc(value ?? "")}" placeholder="${esc(placeholder)}" />`;
}

async function openPartnerDrawer(kind, id, root = document.getElementById("view-root")) {
  let overlay = document.getElementById("drawer-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "drawer-overlay";
    overlay.className = "drawer-overlay hidden";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `<div class="drawer"><div class="empty">Loading…</div></div>`;
  overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add("hidden"); };

  try {
    const { partner } = await api(`/admin/partners/${kind}/${id}`);
    renderDrawer(overlay, kind, id, partner, root);
  } catch (err) {
    overlay.querySelector(".drawer").innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

function renderDrawer(overlay, kind, id, p, root) {
  const docs = (p.documents || []).map((d) =>
    `<span class="doc-chip ${d.type.includes("ID") || d.type.includes("LICENSE") ? "sensitive" : ""}">${esc(d.type)} · ${esc(d.status)}</span>`).join("") || '<span class="muted">none</span>';
  const partnerDocuments = Array.isArray(p.partnerDocuments) ? p.partnerDocuments : [];
  const partnerUserId = p.user?.id || (kind === "user" && p.isPartner ? p.id : null);
  const partnerRoles = p.user?.roles || p.roles || [];
  const partnerDocumentRows = partnerDocuments.length
    ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;margin-top:8px">${partnerDocuments.map((doc, index) => `
        <figure data-partner-doc-card="${esc(doc.id)}" style="margin:0;display:flex;flex-direction:column;gap:6px">
          <img data-partner-doc-thumb="${index}" alt="${esc(doc.kind)}" style="display:none;width:100%;height:110px;object-fit:cover;background:#f1f5f9;border-radius:8px;cursor:zoom-in" />
          <div class="muted" data-partner-doc-state="${index}" style="font-size:12px">Loading preview…</div>
          <figcaption>
            <strong style="font-size:12px">${esc((doc.kind || "DOCUMENT").replaceAll("_", " "))}</strong>
            <div class="muted" style="font-size:11px">${esc(doc.status || "—")}${doc.createdAt ? ` · ${esc(fmtDate(doc.createdAt))}` : ""}</div>
          </figcaption>
          <button class="btn btn-sm ghost" data-partner-document="${esc(doc.id)}">Enlarge</button>
        </figure>`).join("")}</div>`
    : '<span class="muted">No phone scans attached yet.</span>';
  const canRunPartnerKycScan = staffRoles.some((role) =>
    ["SUPER_ADMIN", "ADMIN", "KYC_OFFICER", "KYC_VERIFIER", "KYC_ONBOARDING_OFFICER", "IN_OFFICE_VERIFIER", "OPERATIONS_MANAGER"].includes(role));

  let editFields = "";
  if (kind === "driver") {
    const tiers = DRIVER_TIERS_BY_VEHICLE[p.vehicleType] || ["START", "COMFORT", "BUSINESS", "MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY", "CARGO"];
    editFields = `
      ${fieldRow("Vehicle type", selectControl("vehicleType", VEHICLE_TYPES, p.vehicleType))}
      ${fieldRow("Service tier", selectControl("serviceTier", tiers, p.serviceTier))}
      ${fieldRow("Vehicle make", textControl("vehicleMake", p.vehicleMake, "e.g. Toyota, Kia, Mercedes-Benz"))}
      ${fieldRow("Vehicle model", textControl("vehicleModel", p.vehicleModel, "e.g. Camry, Elantra, E-Class"))}
      ${fieldRow("Vehicle year", textControl("vehicleYear", p.vehicleYear ?? "", "e.g. 2022"))}
      ${fieldRow("Vehicle color", textControl("vehicleColor", p.vehicleColor, "e.g. white"))}
      ${fieldRow("Plate / registration", textControl("vehicleRegistration", p.vehicleRegistration, "e.g. 123-ABC"))}`;
  } else if (kind === "merchant") {
    editFields = `
      ${fieldRow("Category", selectControl("category", MERCHANT_CATEGORIES, p.category))}
      ${fieldRow("Owner / operator name", textControl("ownerName", p.ownerName || "", "Full legal owner name"))}
      ${fieldRow("Owner ID / legal reference", textControl("ownerId", p.ownerId || "", "Private OPS-only reference"))}
      ${fieldRow("Tax ID / TIN", textControl("taxId", p.taxId || "", "Tax registration number"))}
      ${fieldRow("Phone", textControl("phone", p.phone || "", "+374…"))}
      ${fieldRow("Email", textControl("email", p.email || "", "business@example.com"))}
      ${fieldRow("Sponsored", `<label class="drawer-check"><input type="checkbox" name="isSponsored" ${p.isSponsored ? "checked" : ""} /> Sponsored placement</label>`)}
      ${fieldRow("Featured rank", textControl("featuredRank", p.featuredRank ?? "", "lower = higher (blank = unranked)"))}
      ${fieldRow("Store pin", `<label class="drawer-check"><input type="checkbox" name="isPinned" ${p.isPinned ? "checked" : ""} /> Pin ahead of organic results</label>`)}
      ${fieldRow("Pin rank", textControl("pinRank", p.pinRank ?? "", "lower = higher (blank = default)"))}
      ${fieldRow("Pin expiry", `<input type="datetime-local" name="pinnedUntil" class="drawer-input" value="${esc(p.pinnedUntil ? new Date(new Date(p.pinnedUntil).getTime() - new Date(p.pinnedUntil).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "")}" />`)}
      ${fieldRow("Priority score", `<input type="number" name="priorityScore" min="0" max="999" step="1" class="drawer-input" value="${esc(p.priorityScore ?? 0)}" />`)}
      ${fieldRow("Accepting orders", `<label class="drawer-check"><input type="checkbox" name="acceptsOrders" ${p.acceptsOrders !== false ? "checked" : ""} /> Visible & dispatchable</label>`)}`;
  }

  overlay.querySelector(".drawer").innerHTML = `
    <div class="drawer-head">
      <div><h3>${esc(p.businessName || `${p.user?.firstName ?? ""} ${p.user?.lastName ?? ""}`.trim() || p.name || "Partner")}</h3>
      <span class="muted">${esc(p.accountId || p.user?.accountId || "")} · ${esc(kind)}</span></div>
      <button class="btn ghost small" id="drawer-close">✕</button>
    </div>
    <div class="drawer-body">
      <div class="grid">
        <div class="metric"><div class="value" style="font-size:15px">${esc(p.sector || "—")}</div><div class="label">Sector</div></div>
        <div class="metric"><div class="value" style="font-size:15px">${esc(p.tier || p.vehicleType || "—")}</div><div class="label">Tier / vehicle</div></div>
        <div class="metric"><div class="value" style="font-size:15px">${p.suspended ? "suspended" : p.isVerified ? "verified" : esc(p.verificationStatus || "pending")}</div><div class="label">Verification</div></div>
        <div class="metric"><div class="value" style="font-size:15px">${esc(p.contact || p.user?.email || p.user?.phone || "—")}</div><div class="label">Contact</div></div>
      </div>
      ${kind === "driver" ? `
        <div class="card" style="margin-top:12px"><h3 style="margin-bottom:8px">Dispatch & wallet</h3>
          <table><tbody>
            <tr><td class="muted">Online</td><td>${p.isOnline ? "yes" : "no"}</td></tr>
            <tr><td class="muted">Cash debt</td><td>${fmtAmd(p.cashDebtAmd)}</td></tr>
            <tr><td class="muted">Escrow</td><td>${fmtAmd(p.wallet?.escrowBalanceAmd)}</td></tr>
            <tr><td class="muted">Rating / trips</td><td>${p.rating ?? "—"} / ${p.completedTrips ?? "—"}</td></tr>
            <tr><td class="muted">Vehicle</td><td>${[p.vehicleYear, p.vehicleMake, p.vehicleModel, p.vehicleColor].filter(Boolean).join(" ") || "—"}${p.vehicleRegistration ? ` · ${esc(p.vehicleRegistration)}` : ""}</td></tr>
            <tr><td class="muted">Dispatch blocked until</td><td>${fmtDate(p.dispatchBlockedUntil)}</td></tr>
          </tbody></table></div>` : ""}
      ${kind === "merchant" ? `
        <div class="card" style="margin-top:12px"><h3 style="margin-bottom:8px">Merchant</h3>
          <table><tbody>
            <tr><td class="muted">Address</td><td>${esc(p.address || "—")}</td></tr>
            <tr><td class="muted">Coords</td><td>${p.latitude != null ? `${Number(p.latitude).toFixed(4)}, ${Number(p.longitude).toFixed(4)}` : "—"}</td></tr>
            <tr><td class="muted">Branches</td><td>${(p.branches || []).length}</td></tr>
          </tbody></table>
          <button class="btn primary" id="merchant-zone-edit" style="margin-top:10px">Edit delivery zone</button></div>` : ""}
      <div class="card" style="margin-top:12px"><h3 style="margin-bottom:8px">Verification documents</h3><div>${docs}</div>
        <div style="margin-top:10px"><strong>Phone-scanned partner documents</strong>${partnerDocumentRows}</div>
        ${canRunPartnerKycScan && partnerUserId ? '<button class="btn primary" id="partner-detail-scan" style="margin-top:10px">Scan with Phone</button>' : ""}
        ${p.verificationReason ? `<p class="muted" style="margin-top:8px">Reason: ${esc(p.verificationReason)}</p>` : ""}</div>
      ${editFields ? `<div class="card" style="margin-top:12px"><h3 style="margin-bottom:10px">Manage</h3><div class="drawer-form">${editFields}</div>
        <button class="btn primary" id="drawer-save" style="margin-top:12px">Save changes</button></div>` : ""}
      <div class="card" style="margin-top:12px"><h3 style="margin-bottom:10px">Account control</h3>
        ${p.suspended
          ? `<p class="muted" style="margin-bottom:8px">Suspended${p.suspensionReason ? `: ${esc(p.suspensionReason)}` : ""}</p>
             <button class="btn approve" id="drawer-unfreeze">Unfreeze account</button>`
          : `<div class="reject-box"><input type="text" id="freeze-reason" placeholder="Suspension reason (required)" />
             <button class="btn reject" id="drawer-freeze">Freeze account</button></div>`}
      </div>
    </div>`;

  overlay.querySelector("#drawer-close").onclick = () => overlay.classList.add("hidden");
  overlay.querySelector("#merchant-zone-edit")?.addEventListener("click", () => {
    openMerchantDeliveryZoneEditor(p.id, p.businessName || p.name || "Merchant");
  });
  overlay.querySelector("#partner-detail-scan")?.addEventListener("click", () => {
    const role = Object.keys(KYC_DOCUMENT_CHECKLISTS).find((candidate) =>
      partnerRoles.includes({
        ride_driver: "RIDE_DRIVER",
        moped_courier: "MOPED_COURIER",
        cargo_driver: "CARGO_DRIVER",
        fleet_partner: "FLEET_PARTNER_ADMIN",
        restaurant: "RESTAURANT_OWNER",
        grocery_store: "GROCERY_OWNER",
        pharmacy: "PHARMA_BEAUTY_OWNER",
        shop: "PHARMA_BEAUTY_OWNER",
        beauty: "PHARMA_BEAUTY_OWNER",
      }[candidate]));
    openKycScanModal(root, {
      targetUserId: partnerUserId,
      partnerRole: role,
      note: `Partner profile ${id}`,
      onSubmitted: () => openPartnerDrawer(kind, id),
    });
  });
  const partnerDocUrl = async (docId) =>
    api(`/admin/verification/documents/${encodeURIComponent(docId)}/url`);
  overlay.querySelectorAll("[data-partner-doc-thumb]").forEach((image) => {
    const docId = image.closest("[data-partner-doc-card]")?.dataset.partnerDocCard;
    const stateEl = overlay.querySelector(`[data-partner-doc-state="${image.dataset.partnerDocThumb}"]`);
    if (!docId) return;
    partnerDocUrl(docId)
      .then(({ url, contentType }) => {
        if (contentType && contentType.startsWith("image/")) {
          image.src = url;
          image.style.display = "block";
          if (stateEl) stateEl.textContent = "";
          image.onclick = () => openUrlViewer(url, contentType);
        } else if (stateEl) {
          stateEl.textContent = contentType === "application/pdf" ? "PDF — use Enlarge." : "Preview available.";
        }
      })
      .catch((error) => { if (stateEl) stateEl.textContent = error.message || "Preview unavailable."; });
  });
  overlay.querySelectorAll("[data-partner-document]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const { url, contentType } = await partnerDocUrl(button.dataset.partnerDocument);
        openUrlViewer(url, contentType);
      } catch (error) {
        alert(error.message || "Could not open the document.");
      } finally {
        button.disabled = false;
      }
    });
  });

  const saveBtn = overlay.querySelector("#drawer-save");
  if (saveBtn) {
    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      try {
        const form = overlay.querySelector(".drawer-form");
        const body = {};
        const NULLABLE_NUM = new Set(["vehicleYear", "featuredRank", "pinRank", "priorityScore"]);
        const NULLABLE_DATE = new Set(["pinnedUntil"]);
        const NULLABLE_TXT = new Set([
          "vehicleMake", "vehicleModel", "vehicleColor",
          "ownerName", "ownerId", "taxId", "phone", "email",
        ]);
        form.querySelectorAll("input[name], select[name]").forEach((el) => {
          if (el.type === "checkbox") {
            body[el.name] = el.checked;
          } else if (NULLABLE_DATE.has(el.name)) {
            body[el.name] = el.value ? new Date(el.value).toISOString() : null;
          } else if (el.value !== "") {
            body[el.name] = NULLABLE_NUM.has(el.name) ? Number(el.value) : el.value;
          } else if (NULLABLE_NUM.has(el.name) || NULLABLE_TXT.has(el.name)) {
            body[el.name] = null;
          }
        });
        await api(`/admin/partners/${kind}/${id}`, { method: "PATCH", body: JSON.stringify(body) });
        alert("Partner details saved.");
        overlay.classList.add("hidden");
        showView(currentView);
      } catch (err) {
        alert(`Save failed: ${err.message}`);
        saveBtn.disabled = false;
      }
    };
  }

  const freezeBtn = overlay.querySelector("#drawer-freeze");
  if (freezeBtn) {
    freezeBtn.onclick = async () => {
      const reason = overlay.querySelector("#freeze-reason").value.trim();
      if (reason.length < 3) return alert("Suspension reason is required.");
      freezeBtn.disabled = true;
      try {
        await api(`/admin/partners/${kind}/${id}/freeze`, {
          method: "POST", body: JSON.stringify({ reason }),
        });
        overlay.classList.add("hidden");
        showView(currentView);
      } catch (err) {
        alert(`Freeze failed: ${err.message}`);
        freezeBtn.disabled = false;
      }
    };
  }
  const unfreezeBtn = overlay.querySelector("#drawer-unfreeze");
  if (unfreezeBtn) {
    unfreezeBtn.onclick = async () => {
      unfreezeBtn.disabled = true;
      try {
        await api(`/admin/partners/${kind}/${id}/unfreeze`, { method: "POST" });
        overlay.classList.add("hidden");
        showView(currentView);
      } catch (err) {
        alert(`Unfreeze failed: ${err.message}`);
        unfreezeBtn.disabled = false;
      }
    };
  }
}

/* ---------- Support & disputes ---------- */

function supportFileUrl(fileId) {
  return `/v1/support/files/${encodeURIComponent(fileId)}`;
}

function supportAttachmentHtml(a) {
  const name = esc(a.name || "attachment");
  if (String(a.mime || "").startsWith("image/")) {
    return `<a href="${supportFileUrl(a.fileId)}" target="_blank" rel="noopener"><img src="${supportFileUrl(a.fileId)}" alt="${name}" style="max-width:220px;max-height:220px;border-radius:8px;margin-top:6px;display:block;border:1px solid #2a2a2a" /></a>`;
  }
  return `<a class="pill" href="${supportFileUrl(a.fileId)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:5px;margin-top:6px;text-decoration:none">📎 ${name} <span class="muted">${a.size ? Math.ceil(a.size / 1024) + " KB" : ""}</span></a>`;
}

function supportMsgHtml(m) {
  const mine = m.author === "AGENT";
  const attachments = Array.isArray(m.attachments) ? m.attachments : [];
  return `
    <div class="vx-msg ${m.author === "BOT" ? "bot" : mine ? "agent" : "user"}" style="max-width:88%">
      <div style="font-size:10px;color:#666;margin-bottom:3px;text-transform:uppercase;letter-spacing:.4px">${esc(m.author)} · ${fmtDate(m.createdAt)}</div>
      <div style="white-space:pre-wrap;word-break:break-word">${esc(m.body || "")}</div>
      ${attachments.map(supportAttachmentHtml).join("")}
    </div>`;
}

async function uploadSupportFile(file) {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${API}/support/chat/attachments`, {
    method: "POST",
    headers: { "X-Vonix-CSRF": "1" },
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.message || `Upload failed (${res.status})`);
  }
  return data;
}

let openSupportTicketId = null;
let supportThreadTimer = null;

async function refreshSupportThread(ticketId, scrollBottom = true) {
  const box = document.getElementById("support-thread");
  if (!box || openSupportTicketId !== ticketId) return;
  try {
    const data = await api(`/support/chat/${encodeURIComponent(ticketId)}`);
    const ticket = data.ticket || {};
    const head = document.getElementById("support-thread-head");
    if (head) {
      const agentName = ticket.assignedAgent ? `${ticket.assignedAgent.firstName} ${ticket.assignedAgent.lastName}`.trim() : null;
      const rating = ticket.rating ? `${"★".repeat(ticket.rating.rating)}${"☆".repeat(5 - ticket.rating.rating)}` : null;
      head.innerHTML = `
        <div><strong>${esc(ticket.subject || "Support conversation")}</strong>
        <div class="muted" style="font-size:11px;margin-top:3px">
          ${ticket.referenceId ? `<span class="pill" style="margin-right:6px">${esc(ticket.referenceId)}</span>` : ""}
          ${esc(ticket.customer ? `${ticket.customer.firstName} ${ticket.customer.lastName}` : "")} ${ticket.customer?.phone ? "· " + esc(ticket.customer.phone) : ""}
          ${agentName ? ` · agent ${esc(agentName)}` : ""}
          ${rating ? ` · ${rating}` : ""}
          ${ticket.order ? ` · order ${esc(ticket.order.id.slice(0, 8))} (${esc(ticket.order.status)}) ${fmtAmd(ticket.order.fareAmd)}` : ""}
          ${ticket.escalatedTo ? ` · <span class="pill warn">escalated → ${esc(ticket.escalatedTo)}</span>` : ""}
        </div></div>
        <span class="pill ${ticket.status === "OPEN" ? "warn" : ["RESOLVED", "CLOSED"].includes(ticket.status) ? "ok" : ticket.status === "EXPIRED" ? "" : ""}">${esc(ticket.status)}</span>`;
    }
    box.innerHTML = (data.messages || []).map(supportMsgHtml).join("")
      || `<div class="empty">No messages yet.</div>`;
    if (scrollBottom) box.scrollTop = box.scrollHeight;
    const composer = document.getElementById("support-composer");
    if (composer) composer.style.display = ["RESOLVED", "CLOSED", "EXPIRED"].includes(ticket.status) ? "none" : "";
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

function openSupportDrawer(ticketId) {
  openSupportTicketId = ticketId;
  let overlay = document.getElementById("drawer-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "drawer-overlay";
    overlay.className = "drawer-overlay hidden";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `
    <div class="drawer support-drawer" style="width:min(560px,100%)">
      <div class="drawer-head" id="support-thread-head"><div class="empty">Loading conversation…</div></div>
      <div id="support-thread" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:4px 2px;min-height:200px"></div>
      <div id="support-composer" class="drawer-form" style="margin-top:12px;border-top:1px solid #1c1c1e;padding-top:12px">
        <div id="support-attach-list" style="display:flex;flex-wrap:wrap;gap:6px"></div>
        <textarea id="support-reply" class="drawer-input" rows="3" placeholder="Reply to customer… (Enter to send, Shift+Enter for newline)" maxlength="4000"></textarea>
        <div style="display:flex;gap:8px;align-items:center">
          <label class="btn small ghost" style="cursor:pointer">📎 Attach<input id="support-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden /></label>
          <button class="btn primary" id="support-send" style="flex:1">Send reply</button>
          <button class="btn ghost" id="support-resolve">Resolve</button>
          <button class="btn ghost" id="support-close" title="End conversation without resolving">End chat</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;margin-top:8px">
          <span class="muted" style="font-size:11px">Escalate:</span>
          <button class="btn btn-sm ghost" data-esc="FINANCE">Finance</button>
          <button class="btn btn-sm ghost" data-esc="ENGINEERING">Engineering</button>
          <button class="btn btn-sm ghost" data-esc="KYC">KYC</button>
        </div>
        <div class="muted" style="font-size:11px">JPG, PNG, WebP or official Vonix PDF — max 8 MB each.</div>
      </div>
    </div>`;
  const pendingFiles = [];
  const attachList = overlay.querySelector("#support-attach-list");
  overlay.querySelector("#support-file").addEventListener("change", async (e) => {
    for (const f of e.target.files || []) {
      const chip = document.createElement("span");
      chip.className = "pill";
      chip.textContent = `⏳ ${f.name}`;
      attachList.appendChild(chip);
      try {
        const meta = await uploadSupportFile(f);
        pendingFiles.push(meta);
        chip.className = "pill ok";
        chip.textContent = `✓ ${meta.name}`;
      } catch (err) {
        chip.className = "pill warn";
        chip.textContent = `✗ ${f.name}: ${err.message}`;
      }
    }
    e.target.value = "";
  });
  overlay.querySelector("#support-reply").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      overlay.querySelector("#support-send").click();
    }
  });
  overlay.querySelector("#support-send").onclick = async () => {
    const body = overlay.querySelector("#support-reply").value.trim();
    if (!body && !pendingFiles.length) return;
    const btn = overlay.querySelector("#support-send");
    btn.disabled = true;
    try {
      await api(`/support/chat/${encodeURIComponent(ticketId)}/reply`, {
        method: "POST",
        body: JSON.stringify({
          body: body || "📎 Attachment",
          ...(pendingFiles.length ? { attachments: pendingFiles.splice(0) } : {}),
        }),
      });
      overlay.querySelector("#support-reply").value = "";
      attachList.innerHTML = "";
      await refreshSupportThread(ticketId);
      patchTicketRow(ticketId, { status: "IN_PROGRESS" });
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
    }
  };
  overlay.querySelector("#support-resolve").onclick = () => {
    overlay.classList.add("hidden");
    openSupportTicketId = null;
    resolveTicket(ticketId, document.getElementById("view-root"));
  };
  overlay.querySelectorAll("[data-esc]").forEach((b) => {
    b.addEventListener("click", async () => {
      try {
        await api(`/admin/support/tickets/${encodeURIComponent(ticketId)}/escalate`, {
          method: "POST",
          body: JSON.stringify({ department: b.dataset.esc }),
        });
        await refreshSupportThread(ticketId);
      } catch (e) { alert(e.message); }
    });
  });
  overlay.querySelector("#support-close").onclick = async () => {
    try {
      await api(`/support/chat/${encodeURIComponent(ticketId)}/close`, { method: "POST" });
      overlay.classList.add("hidden");
      openSupportTicketId = null;
      await refreshSupportThread(ticketId);
      patchTicketRow(ticketId, { status: "CLOSED" });
    } catch (err) {
      alert(err.message);
    }
  };
  overlay.onclick = (e) => { if (e.target === overlay) { overlay.classList.add("hidden"); openSupportTicketId = null; } };
  void refreshSupportThread(ticketId);
  clearInterval(supportThreadTimer);
  supportThreadTimer = setInterval(() => {
    if (openSupportTicketId) void refreshSupportThread(openSupportTicketId, false);
  }, 4_000);
}

function patchTicketRow(ticketId, patch) {
  const row = document.querySelector(`tr[data-ticket-id="${CSS.escape(ticketId)}"]`);
  if (!row) return;
  if (patch.status) {
    const pill = row.querySelector("td:nth-child(4) .pill");
    if (pill) {
      pill.textContent = patch.status;
      pill.className = `pill ${patch.status === "OPEN" ? "warn" : patch.status === "RESOLVED" || patch.status === "CLOSED" ? "ok" : ""}`;
    }
  }
}

async function renderSupport(root) {
  root.innerHTML = `<div class="queue-toolbar">
    <input type="search" id="ticket-q" placeholder="Search tickets, customers, orders…" />
    <div class="sector-tabs" id="ticket-status">
      ${["", "OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED", "EXPIRED"].map((s) =>
        `<button class="sector-tab ${!s ? "active" : ""}" data-status="${s}">${s || "All"}</button>`).join("")}
    </div>
    <div id="support-results"></div></div>`;
  const results = root.querySelector("#support-results");
  let status = "";
  let reloadTimer = null;
  const load = async () => {
    const params = new URLSearchParams();
    const q = root.querySelector("#ticket-q").value.trim();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    const [data, statsData, perfData] = await Promise.all([
      api(`/admin/support/tickets?${params}`),
      api("/admin/support/agent-stats").catch(() => ({ agents: [] })),
      (staffRoles.some((r) => ["SUPER_ADMIN", "ADMIN"].includes(r))
        ? api("/admin/support/ratings").catch(() => ({ agents: [] }))
        : Promise.resolve({ agents: [] })),
    ]);
    const tickets = data.tickets || [];
    const flagged = (statsData.agents || []).filter((a) => a.flagged);
    const perfAgents = perfData.agents || [];
    results.innerHTML = `
      ${perfAgents.length ? `<div class="card"><h3 style="margin-bottom:10px">Support agent performance (admin only)</h3>
        <table><thead><tr><th>Agent</th><th>Staff ID</th><th>Closed</th><th>Avg rating</th><th>Avg first reply</th><th>User notes</th></tr></thead><tbody>
        ${perfAgents.map((a) => `<tr>
          <td><strong>${esc(a.name)}</strong></td>
          <td class="muted">${esc(a.staffCode || "—")}</td>
          <td>${a.closedTickets ?? 0}</td>
          <td>${a.avgRating != null ? "★".repeat(Math.round(a.avgRating)) + " " + a.avgRating : "—"} <span class="muted">(${a.ratedTickets} rated)</span></td>
          <td>${a.avgResponseMinutes != null ? a.avgResponseMinutes + " min" : "—"}</td>
          <td class="muted" style="font-size:11px;max-width:280px">${(a.notes || []).map((n) => `#${esc(n.ticketId.slice(0, 8))} ${"★".repeat(n.rating)}${n.feedback ? " — " + esc(n.feedback) : ""}`).join("<br/>") || "—"}</td>
        </tr>`).join("")}
        </tbody></table></div>` : ""}
      ${flagged.length ? `<div class="card" style="border-color:#7f1d1d"><strong style="color:#fca5a5">⚠ Agent quality alerts</strong>
        <div class="muted" style="margin-top:4px;font-size:12px">${flagged.map((a) => `${esc(a.name)} — avg ${a.avgRating}★ across ${a.totalRatings} ratings (${a.lowRatings} low)`).join(" · ")}</div></div>` : ""}
      ${tickets.length ? `<div class="card"><table>
      <thead><tr><th>Ticket</th><th>Customer</th><th>Agent</th><th>Order</th><th>Status</th><th>Created</th><th></th></tr></thead>
      <tbody>${tickets.map((t) => `
        <tr data-ticket-id="${esc(t.id)}" data-ticket-row style="cursor:pointer">
          <td><strong>${esc(t.referenceId || t.subject)}</strong><br/><span class="muted">${esc(t.subject)}</span></td>
          <td>${esc(t.customer ? `${t.customer.firstName} ${t.customer.lastName}` : "—")}<br/><span class="muted">${esc(t.customer?.phone || "")}</span></td>
          <td>${t.assignedAgent ? esc(`${t.assignedAgent.firstName} ${t.assignedAgent.lastName}`) : "—"}${t.rating ? `<br/><span class="muted">${"★".repeat(t.rating.rating)}${"☆".repeat(5 - t.rating.rating)}</span>` : ""}</td>
          <td>${t.order ? `${esc(t.order.id.slice(0, 8))} · ${esc(t.order.status)} · ${fmtAmd(t.order.fareAmd)}` : "—"}</td>
          <td><span class="pill ${t.status === "OPEN" ? "warn" : ["RESOLVED", "CLOSED"].includes(t.status) ? "ok" : ""}">${esc(t.status)}</span></td>
          <td>${fmtDate(t.createdAt)}</td>
          <td><button class="btn small ghost" data-resolve="${esc(t.id)}">Resolve</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div class="card empty">No tickets found.</div>`}`;
    results.querySelectorAll("[data-ticket-row]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("[data-resolve]")) return;
        openSupportDrawer(tr.dataset.ticketId);
      };
    });
    results.querySelectorAll("[data-resolve]").forEach((btn) => {
      btn.onclick = (e) => { e.stopPropagation(); resolveTicket(btn.dataset.resolve, results); };
    });
  };
  root._quietRefresh = load;
  root.querySelector("#ticket-q").addEventListener("input", debounce(load, 300));
  root.querySelectorAll("#ticket-status [data-status]").forEach((b) => {
    b.onclick = () => {
      status = b.dataset.status;
      root.querySelectorAll("#ticket-status [data-status]").forEach((x) => x.classList.toggle("active", x === b));
      load().catch((e) => alert(e.message));
    };
  });
  // Live ticket/message sync over the admin fleet SSE channel.
  if (token && !root._supportES && document.visibilityState !== "hidden" && !opsIdleSleeping) {
    try {
      const es = new EventSource(`/v1/admin/fleet/stream`);
      root._supportES = es;
      es.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "support.ticket" && msg.ticketId) {
          patchTicketRow(msg.ticketId, { status: msg.status });
          clearTimeout(reloadTimer);
          reloadTimer = setTimeout(() => {
            if (root.isConnected && !isOpsUiBlockingPolling()) void load();
          }, 800);
        } else if (msg.type === "support.message" && msg.ticketId) {
          if (openSupportTicketId === msg.ticketId && !isOpsUiBlockingPolling()) {
            void refreshSupportThread(msg.ticketId);
          }
        }
      };
    } catch { /* SSE unsupported — manual refresh remains */ }
  }
  await load();
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function resolveTicket(ticketId, container) {
  const status = prompt("Resolution status (RESOLVED / CLOSED / IN_PROGRESS):", "RESOLVED");
  if (!status) return;
  const resolution = prompt("Resolution notes:", "");
  if (!resolution || resolution.trim().length < 3) return alert("Resolution notes required.");
  const refundRaw = prompt("Refund amount AMD (0 for none):", "0");
  const refundAmd = Math.max(0, parseInt(refundRaw || "0", 10) || 0);
  try {
    await api(`/admin/support/tickets/${ticketId}/resolve`, {
      method: "POST",
      body: JSON.stringify({ status, resolution: resolution.trim(), refundAmd }),
    });
    if (container) container.innerHTML = "";
    renderSupport(document.getElementById("view-root"));
  } catch (err) {
    alert(`Resolve failed: ${err.message}`);
  }
}

/* ---------- Geofence & surge zones ---------- */

/* Live pricing map — order-density heat + traffic congestion + surge zones. */
async function initPricingMap(el) {
  if (!el || el._mapInit) return;
  el._mapInit = true;
  try {
    await loadMapLibre();
  } catch {
    el.innerHTML = `<div class="empty" style="padding:40px">Map tiles unavailable (offline).</div>`;
    return;
  }
  const store = fleetStore(el);
  store.viewId = "pricing";
  const map = new maplibregl.Map({
    container: el,
    style: FLEET_MAP_STYLE,
    zoom: 2,
    attributionControl: { compact: true },
  });
  el._map = map;
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  ensureTrafficLayer(el);
  // The Geofence & surge tab can mount into a container that was hidden (zero
  // size) when the map was created — force a resize once it is visible so the
  // canvas never stays a black box.
  requestAnimationFrame(() => map.resize());
  setTimeout(() => map.resize(), 250);
  const zoneFC = { type: "FeatureCollection", features: [] };
  map.on("load", () => {
    map.addSource("pricing-density", { type: "geojson", data: densityFC });
    map.addSource("pricing-zones", { type: "geojson", data: zoneFC });
    map.addLayer({
      id: "pricing-density-fill", type: "circle", source: "pricing-density",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["get", "orders24h"], 0, 70, 5, 150, 15, 260, 40, 420],
        "circle-color": ["interpolate", ["linear"], ["get", "orders24h"], 0, "#1d4ed8", 8, "#0066ff", 20, "#f97316", 45, "#ef4444"],
        "circle-opacity": ["interpolate", ["linear"], ["get", "orders24h"], 0, 0.10, 10, 0.20, 40, 0.34],
        "circle-blur": 0.85,
      },
    });
    map.addLayer({
      id: "pricing-zone-fill", type: "fill", source: "pricing-zones",
      paint: { "fill-color": "rgba(96,165,250,0.05)", "fill-outline-color": "rgba(96,165,250,0.55)" },
    });
    map.addLayer({
      id: "pricing-zone-line", type: "line", source: "pricing-zones",
      paint: { "line-color": "#60a5fa", "line-width": 1.5, "line-opacity": 0.8 },
    });
  });

  try {
    const data = await api("/admin/pricing/density");
    densityFC.features = (data.cells || []).map((c) => ({
      type: "Feature",
      properties: { orders24h: c.orders24h, active: c.active },
      geometry: { type: "Point", coordinates: [c.lng, c.lat] },
    }));
    const toRad = (d) => (d * Math.PI) / 180;
    zoneFC.features = (data.zones || []).map((z) => {
      const ring = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * 2 * Math.PI;
        const dLat = (z.radiusMeters / 6_371_000) * Math.cos(a);
        const dLng = (z.radiusMeters / (6_371_000 * Math.cos(toRad(z.lat)))) * Math.sin(a);
        ring.push([z.lng + (dLng * 180) / Math.PI, z.lat + (dLat * 180) / Math.PI]);
      }
      return {
        type: "Feature",
        properties: { name: z.name, mult: z.baseMultiplier },
        geometry: { type: "Polygon", coordinates: [ring] },
      };
    });
    const srcD = map.getSource("pricing-density");
    const srcZ = map.getSource("pricing-zones");
    if (srcD) srcD.setData(densityFC);
    if (srcZ) srcZ.setData(zoneFC);
    const points = [
      ...(data.cells || []).map((cell) => [Number(cell.lng), Number(cell.lat)]),
      ...(data.zones || []).map((zone) => [Number(zone.lng), Number(zone.lat)]),
    ].filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat));
    if (points.length === 1) {
      map.flyTo({ center: points[0], zoom: 12, duration: 0 });
    } else if (points.length > 1) {
      const bounds = points.reduce(
        (result, point) => result.extend(point),
        new maplibregl.LngLatBounds(points[0], points[0]),
      );
      map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
    }
  } catch { /* density unavailable — traffic layer still streams */ }

  if (token && document.visibilityState !== "hidden" && !opsIdleSleeping) {
    try {
      store.es = new EventSource(`/v1/admin/fleet/stream`);
      store.es.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === "driver.location" || msg.type === "driver.presence") {
          if (msg.online === false) {
            store.congestionPoints?.delete(msg.driverId);
            pushTrafficData(el);
            return;
          }
          if (msg.latitude == null || !msg.congestion) return;
          store.congestionPoints?.set(msg.driverId, {
            lng: Number(msg.longitude), lat: Number(msg.latitude), level: msg.congestion.level,
          });
          pushTrafficData(el);
        } else if (msg.type === "traffic.grid") {
          applyTrafficGrid(el, msg.cells);
        }
      };
      store.es.onerror = () => { store.es = null; };
    } catch { /* SSE unsupported */ }
  }
}

async function renderPricing(root) {
  root.innerHTML = `<div class="card" style="padding:0;overflow:hidden">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid #1c1c1e">
        <div><strong>Live demand &amp; congestion</strong> <span class="muted" style="font-size:11px">order density (24h) · traffic heat · surge zone rings</span></div>
        <button class="btn small ghost" id="pricing-map-fs" title="Toggle fullscreen">⛶ Fullscreen</button>
      </div>
      <div id="pricing-live-map" style="height:52vh;min-height:380px;background:#0d0d0f"></div>
      <div class="muted" style="padding:6px 14px;font-size:11px">Blue→red bubbles = order volume per pickup cell · green/orange/red glow = live driver congestion · blue rings = active surge zones</div>
    </div>
    <div class="card"><h3 style="margin-bottom:10px">Surge zones</h3>
    <div id="zones-results" class="empty">Loading…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Add zone</h3>
      <div class="drawer-form">
        <input id="zone-name" class="drawer-input" placeholder="Zone name" />
        <div style="display:flex;gap:8px">
          <input id="zone-lat" class="drawer-input" placeholder="Latitude" inputmode="decimal" />
          <input id="zone-lng" class="drawer-input" placeholder="Longitude" inputmode="decimal" />
        </div>
        <div style="display:flex;gap:8px">
          <input id="zone-radius" class="drawer-input" placeholder="Radius m" inputmode="numeric" />
          <input id="zone-mult" class="drawer-input" placeholder="Base multiplier (1.0–2.5)" inputmode="decimal" />
        </div>
        <button class="btn primary" id="zone-add">Create zone</button>
      </div></div>`;
  const mapPane = root.querySelector(".card");
  root.querySelector("#pricing-map-fs")?.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void mapPane?.requestFullscreen?.();
  });
  document.addEventListener("fullscreenchange", () => document.getElementById("pricing-live-map")?._map?.resize());
  await initPricingMap(document.getElementById("pricing-live-map"));
  // Observe the container: when the Geofence & surge tab becomes visible (or
  // the window resizes), the canvas must resize or it stays a black box.
  const mapEl = document.getElementById("pricing-live-map");
  if (mapEl?._map && typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => mapEl._map?.resize());
    ro.observe(mapEl);
    mapEl._mapResizeObserver = ro;
  }
  const results = root.querySelector("#zones-results");
  const load = async () => {
    const [data, liveData] = await Promise.all([
      api("/admin/pricing/zones"),
      api("/admin/pricing/zones/live").catch(() => ({ zones: [] })),
    ]);
    const zones = data.zones || [];
    const liveById = new Map((liveData.zones || []).map((z) => [z.id, z]));
    results.className = "";
    results.innerHTML = zones.length ? `<table>
      <thead><tr><th>Zone</th><th>H3 cell</th><th>Weather</th><th>Traffic</th><th>Center</th><th>Radius</th><th>Multiplier</th><th>Cap / Lock</th><th>Status</th><th></th></tr></thead>
      <tbody>${zones.map((z) => {
        const live = liveById.get(z.id);
        const cond = live
          ? `${live.weather}${live.traffic !== "none" ? ` · ${live.traffic}` : ""}`
          : "—";
        return `
        <tr><td><strong>${esc(z.name)}</strong></td>
        <td class="muted" style="font-size:11px">${live ? esc(String(live.h3Cell).slice(0, 7)) : "—"}</td>
        <td>${live ? `<span class="pill ${live.weather === "clear" ? "ok" : "warn"}">${esc(live.weather)}</span>` : "—"}</td>
        <td>${live ? `<span class="pill ${live.traffic === "none" ? "ok" : "warn"}">${esc(live.traffic)}</span>` : "—"}</td>
        <td>${Number(z.latitude).toFixed(4)}, ${Number(z.longitude).toFixed(4)}</td>
        <td>${z.radiusMeters} m</td><td>${Number(z.baseMultiplier).toFixed(2)}×${z.manualOverrideUntil && new Date(z.manualOverrideUntil) > new Date()
          ? ` <span class="pill warn">manual until ${new Date(z.manualOverrideUntil).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>` : ""}</td>
        <td class="row-actions" style="gap:4px">
          <input class="drawer-input" data-zone-cap="${esc(z.id)}" placeholder="cap" inputmode="decimal" style="width:56px;padding:4px 6px;font-size:11px" value="${z.multiplierCap ?? ""}" />
          <button class="btn small ghost" data-zone-capset="${esc(z.id)}">Set</button>
          <button class="btn small ${z.pricingLocked ? "primary" : "ghost"}" data-zone-lock="${esc(z.id)}|${z.pricingLocked ? 0 : 1}">${z.pricingLocked ? "Locked" : "Lock"}</button>
        </td>
        <td><span class="pill ${z.isActive ? "ok" : ""}">${z.isActive ? "active" : "off"}</span></td>
        <td class="row-actions">
          <button class="btn small ghost" data-zone-toggle="${esc(z.id)}|${z.isActive ? 0 : 1}">${z.isActive ? "Disable" : "Enable"}</button>
          <button class="btn small reject" data-zone-del="${esc(z.id)}">Delete</button>
        </td></tr>`;
      }).join("")}
      </tbody></table>` : `<div class="empty">No zones configured — demand/weather surge still applies globally.</div>`;
    results.querySelectorAll("[data-zone-capset]").forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.zoneCapset;
        const raw = results.querySelector(`[data-zone-cap="${id}"]`)?.value.trim();
        const cap = raw === "" ? null : parseFloat(raw);
        if (cap !== null && (!Number.isFinite(cap) || cap < 1 || cap > 2.5)) {
          alert("Cap must be between 1.0 and 2.5 (leave empty for default).");
          return;
        }
        await api(`/admin/pricing/zones/${id}`, {
          method: "PATCH",
          body: JSON.stringify(cap === null ? { multiplierCap: 2.5 } : { multiplierCap: cap }),
        });
        load();
      };
    });
    results.querySelectorAll("[data-zone-lock]").forEach((b) => {
      b.onclick = async () => {
        const [id, locked] = b.dataset.zoneLock.split("|");
        await api(`/admin/pricing/zones/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ pricingLocked: locked === "1" }),
        });
        load();
      };
    });
    results.querySelectorAll("[data-zone-toggle]").forEach((b) => {
      b.onclick = async () => {
        const [id, active] = b.dataset.zoneToggle.split("|");
        await api(`/admin/pricing/zones/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: active === "1" }) });
        load();
      };
    });
    results.querySelectorAll("[data-zone-del]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("Delete this zone?")) return;
        await api(`/admin/pricing/zones/${b.dataset.zoneDel}`, { method: "DELETE" });
        load();
      };
    });
  };
  root.querySelector("#zone-add").onclick = async () => {
    try {
      await api("/admin/pricing/zones", {
        method: "POST",
        body: JSON.stringify({
          name: root.querySelector("#zone-name").value.trim(),
          latitude: parseFloat(root.querySelector("#zone-lat").value),
          longitude: parseFloat(root.querySelector("#zone-lng").value),
          radiusMeters: parseInt(root.querySelector("#zone-radius").value, 10) || 2000,
          baseMultiplier: parseFloat(root.querySelector("#zone-mult").value) || 1,
        }),
      });
      load();
    } catch (err) { alert(err.message); }
  };
  await load();
  const deliveryPricingRoot = document.createElement("div");
  root.appendChild(deliveryPricingRoot);
  void renderDeliveryZonePricing(deliveryPricingRoot).catch((err) => {
    deliveryPricingRoot.innerHTML = `<div class="card"><div class="error">${esc(err.message || "Could not load delivery zone pricing.")}</div></div>`;
  });
}

async function renderDeliveryZonePricing(root) {
  root.innerHTML = `<div class="card">
    <h2>Delivery zones &amp; distance pricing</h2>
    <p class="muted">Draw service polygons on the live map, edit zone rates, and maintain the universal distance fallback.</p>
    <div id="delivery-zones-map" style="height:48vh;min-height:340px;border-radius:12px;overflow:hidden;background:#0d0d0f"></div>
    <div id="delivery-zone-map-status" class="muted" role="status">Click the map to add polygon vertices. Select Store or Drop-off to test a quote.</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0">
      <button class="btn small primary" type="button" data-map-mode="draw">Draw / reshape zone</button>
      <button class="btn small ghost" type="button" data-map-mode="store">Set store point</button>
      <button class="btn small ghost" type="button" data-map-mode="customer">Set drop-off point</button>
      <button class="btn small ghost" type="button" id="delivery-zone-undo">Undo vertex</button>
      <button class="btn small ghost" type="button" id="delivery-zone-clear">Clear draft</button>
    </div>
    <div id="delivery-zone-list" class="drawer-form"><span class="muted">Loading delivery zones…</span></div>
  </div>
  <div class="card">
    <h3 id="delivery-zone-form-title">Create delivery zone</h3>
    <div class="drawer-form">
      <label>Zone name<input id="delivery-zone-name" class="drawer-input" maxlength="120" /></label>
      <fieldset style="border:1px solid #293142;border-radius:10px;padding:10px">
        <legend>Applicable services</legend>
        <div style="display:flex;flex-wrap:wrap;gap:12px">
          ${[
            ["RESTAURANT", "Restaurants"],
            ["MARKET", "Markets"],
            ["PHARMACY", "Pharmacy"],
            ["SHOP", "Shops"],
            ["BEAUTY", "Beauty"],
          ].map(([value, label]) => `<label><input type="checkbox" data-delivery-vertical="${value}" checked /> ${label}</label>`).join("")}
        </div>
      </fieldset>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
        <label>Base fee · AMD<input id="delivery-zone-base" class="drawer-input" type="number" min="0" step="50" value="500" /></label>
        <label>Included distance · km<input id="delivery-zone-included" class="drawer-input" type="number" min="0" step="0.1" value="2" /></label>
        <label>Extra rate · AMD/km<input id="delivery-zone-per-km" class="drawer-input" type="number" min="0" step="50" value="150" /></label>
        <label>Minimum order · AMD<input id="delivery-zone-minimum" class="drawer-input" type="number" min="0" step="100" value="0" /></label>
        <label>Free delivery above · AMD<input id="delivery-zone-free" class="drawer-input" type="number" min="0" step="100" placeholder="Not set" /></label>
        <label>Surge multiplier<input id="delivery-zone-surge" class="drawer-input" type="number" min="1" max="5" step="0.05" value="1" /></label>
        <label>Maximum delivery distance · km<input id="delivery-zone-max" class="drawer-input" type="number" min="0.1" step="0.5" value="25" /></label>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="btn primary" type="button" id="delivery-zone-save">Create zone from map</button>
        <button class="btn ghost" type="button" id="delivery-zone-cancel" hidden>Cancel edit</button>
        <span id="delivery-zone-save-status" class="muted" role="status"></span>
      </div>
    </div>
  </div>
  <div class="card">
    <h3>Global default distance rule</h3>
    <p class="muted">Automatically applies outside matching active polygons.</p>
    <div class="drawer-form">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
        <label>Base fee · AMD<input id="default-delivery-base" class="drawer-input" type="number" min="0" step="50" /></label>
        <label>Included distance · km<input id="default-delivery-included" class="drawer-input" type="number" min="0" step="0.1" /></label>
        <label>Extra rate · AMD/km<input id="default-delivery-per-km" class="drawer-input" type="number" min="0" step="50" /></label>
        <label>Minimum order · AMD<input id="default-delivery-minimum" class="drawer-input" type="number" min="0" step="100" /></label>
        <label>Free delivery above · AMD<input id="default-delivery-free" class="drawer-input" type="number" min="0" step="100" placeholder="Not set" /></label>
        <label>Surge multiplier<input id="default-delivery-surge" class="drawer-input" type="number" min="1" max="5" step="0.05" /></label>
        <label>Maximum delivery distance · km<input id="default-delivery-max" class="drawer-input" type="number" min="0.1" step="0.5" /></label>
      </div>
      <button class="btn primary" type="button" id="default-delivery-save">Save default rule</button>
      <span id="default-delivery-status" class="muted" role="status"></span>
    </div>
  </div>
  <div class="card">
    <h3>Live quote preview</h3>
    <p class="muted">Select Store point and Drop-off point above, then calculate the active route quote.</p>
    <div id="delivery-quote-points" class="muted">Choose both points on the map.</div>
    <label>Service vertical<select id="delivery-quote-vertical" class="drawer-input">
      <option value="RESTAURANT">Restaurants</option>
      <option value="MARKET">Markets</option>
      <option value="PHARMACY">Pharmacy</option>
      <option value="SHOP">Shops</option>
      <option value="BEAUTY">Beauty</option>
    </select></label>
    <label>Cart subtotal · AMD<input id="delivery-quote-subtotal" class="drawer-input" type="number" min="0" step="100" value="0" /></label>
    <button class="btn primary" type="button" id="delivery-quote-run">Test connection &amp; quote</button>
    <div id="delivery-quote-result" class="muted" role="status"></div>
  </div>`;

  const mapElement = root.querySelector("#delivery-zones-map");
  const sourceMap = document.getElementById("pricing-live-map")?._map;
  if (!sourceMap || !mapElement || !window.maplibregl) {
    throw new Error("Live operations map is unavailable.");
  }
  const map = new maplibregl.Map({
    container: mapElement,
    style: FLEET_MAP_STYLE,
    center: sourceMap.getCenter().toArray(),
    zoom: sourceMap.getZoom(),
    attributionControl: { compact: true },
  });
  mapElement._map = map;
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  const status = root.querySelector("#delivery-zone-map-status");
  const zoneList = root.querySelector("#delivery-zone-list");
  const saveStatus = root.querySelector("#delivery-zone-save-status");
  const quotePoints = root.querySelector("#delivery-quote-points");
  const quoteResult = root.querySelector("#delivery-quote-result");
  const editor = {
    mode: "draw",
    points: [],
    selectedZone: null,
    zones: [],
    store: null,
    customer: null,
    pointMarkers: [],
    vertexMarkers: [],
  };
  const numberValue = (selector, nullable = false) => {
    const raw = root.querySelector(selector).value.trim();
    if (nullable && raw === "") return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error("Enter valid numeric pricing values.");
    return value;
  };
  const drawPolygon = () => {
    if (!map?.getSource("delivery-zone-editor")) return;
    const points = editor.points;
    const ring = points.length >= 3
      ? [...points.map((point) => [point.lng, point.lat]), [points[0].lng, points[0].lat]]
      : [];
    map.getSource("delivery-zone-editor").setData({
      type: "FeatureCollection",
      features: ring.length ? [{
        type: "Feature",
        properties: { id: editor.selectedZone?.id || "draft" },
        geometry: { type: "Polygon", coordinates: [ring] },
      }] : [],
    });
  };
  const updateMarkers = () => {
    editor.vertexMarkers.forEach((marker) => marker.remove());
    editor.vertexMarkers = [];
    if (!map || editor.mode !== "draw") return;
    editor.points.forEach((point, index) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "delivery-zone-vertex";
      element.setAttribute("aria-label", `Move polygon vertex ${index + 1}`);
      const marker = new maplibregl.Marker({ element, draggable: true })
        .setLngLat([point.lng, point.lat])
        .addTo(map);
      marker.on("dragend", () => {
        const moved = marker.getLngLat();
        editor.points[index] = { lat: moved.lat, lng: moved.lng };
        drawPolygon();
      });
      editor.vertexMarkers.push(marker);
    });
  };
  const setPointMarkers = () => {
    editor.pointMarkers.forEach((marker) => marker.remove());
    editor.pointMarkers = [];
    for (const [kind, point, color] of [
      ["Store", editor.store, "#2563eb"],
      ["Drop-off", editor.customer, "#16a34a"],
    ]) {
      if (!point || !map) continue;
      const element = document.createElement("div");
      element.className = "delivery-quote-marker";
      element.style.backgroundColor = color;
      element.textContent = kind === "Store" ? "S" : "D";
      editor.pointMarkers.push(
        new maplibregl.Marker({ element })
          .setLngLat([point.lng, point.lat])
          .setPopup(new maplibregl.Popup({ offset: 18 }).setText(kind))
          .addTo(map),
      );
    }
    quotePoints.textContent = `Store: ${editor.store ? `${editor.store.lat.toFixed(5)}, ${editor.store.lng.toFixed(5)}` : "not set"} · Drop-off: ${editor.customer ? `${editor.customer.lat.toFixed(5)}, ${editor.customer.lng.toFixed(5)}` : "not set"}`;
  };
  const loadZones = async () => {
    const result = await api("/admin/delivery-zones");
    editor.zones = Array.isArray(result.zones) ? result.zones : [];
    zoneList.innerHTML = editor.zones.length
      ? editor.zones.map((zone) => `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px;border-bottom:1px solid #293142">
          <button type="button" class="btn small ghost" data-zone-select="${esc(zone.id)}">${esc(zone.name)}</button>
          <span class="muted">${zone.serviceTypes.map((vertical) => esc(vertical)).join(" · ")} · ${Number(zone.baseFeeAmd)} AMD + ${Number(zone.perKmAmd)} AMD/km</span>
          <span class="pill ${zone.isActive ? "ok" : ""}">${zone.isActive ? "Active" : "Inactive"}</span>
          <button type="button" class="btn small ghost" data-zone-toggle="${esc(zone.id)}">${zone.isActive ? "Disable" : "Enable"}</button>
          <button type="button" class="btn small reject" data-zone-delete="${esc(zone.id)}">Delete</button>
        </div>`).join("")
      : `<div class="empty">No delivery zones configured. The global default rule remains active.</div>`;
    zoneList.querySelectorAll("[data-zone-select]").forEach((button) => {
      button.onclick = () => selectZone(editor.zones.find((zone) => zone.id === button.dataset.zoneSelect));
    });
    zoneList.querySelectorAll("[data-zone-toggle]").forEach((button) => {
      button.onclick = async () => {
        try {
          const zone = editor.zones.find((candidate) => candidate.id === button.dataset.zoneToggle);
          await api(`/admin/delivery-zones/${encodeURIComponent(zone.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive: !zone.isActive }),
          });
          await loadZones();
        } catch (err) {
          status.textContent = err.message || "Could not update the zone.";
        }
      };
    });
    zoneList.querySelectorAll("[data-zone-delete]").forEach((button) => {
      button.onclick = async () => {
        if (!confirm("Delete this delivery zone?")) return;
        try {
          await api(`/admin/delivery-zones/${encodeURIComponent(button.dataset.zoneDelete)}`, { method: "DELETE" });
          if (editor.selectedZone?.id === button.dataset.zoneDelete) clearEditor();
          await loadZones();
        } catch (err) {
          status.textContent = err.message || "Could not delete the zone.";
        }
      };
    });
    updateZoneFeatures();
  };
  const updateZoneFeatures = () => {
    if (!map?.getSource("delivery-zones-active")) return;
    map.getSource("delivery-zones-active").setData({
      type: "FeatureCollection",
      features: editor.zones.flatMap((zone) => {
        if (!zone.polygon || zone.polygon.type !== "Polygon") return [];
        return [{
          type: "Feature",
          properties: { id: zone.id, name: zone.name, active: zone.isActive },
          geometry: zone.polygon,
        }];
      }),
    });
    drawPolygon();
  };
  const clearEditor = () => {
    editor.selectedZone = null;
    editor.points = [];
    root.querySelector("#delivery-zone-form-title").textContent = "Create delivery zone";
    root.querySelector("#delivery-zone-save").textContent = "Create zone from map";
    root.querySelector("#delivery-zone-cancel").hidden = true;
    root.querySelector("#delivery-zone-name").value = "";
    root.querySelectorAll("[data-delivery-vertical]").forEach((input) => { input.checked = true; });
    for (const [selector, value] of [
      ["#delivery-zone-base", "500"],
      ["#delivery-zone-included", "2"],
      ["#delivery-zone-per-km", "150"],
      ["#delivery-zone-minimum", "0"],
      ["#delivery-zone-free", ""],
      ["#delivery-zone-surge", "1"],
      ["#delivery-zone-max", "25"],
    ]) root.querySelector(selector).value = value;
    editor.vertexMarkers.forEach((marker) => marker.remove());
    editor.vertexMarkers = [];
    drawPolygon();
    saveStatus.textContent = "";
  };
  const selectZone = (zone) => {
    if (!zone?.polygon?.coordinates?.[0]) return;
    editor.selectedZone = zone;
    editor.points = zone.polygon.coordinates[0].slice(0, -1).map(([lng, lat]) => ({ lat, lng }));
    root.querySelector("#delivery-zone-form-title").textContent = `Edit ${zone.name}`;
    root.querySelector("#delivery-zone-save").textContent = "Save zone changes";
    root.querySelector("#delivery-zone-cancel").hidden = false;
    root.querySelector("#delivery-zone-name").value = zone.name;
    root.querySelectorAll("[data-delivery-vertical]").forEach((input) => {
      input.checked = zone.serviceTypes.includes(input.dataset.deliveryVertical);
    });
    root.querySelector("#delivery-zone-base").value = zone.baseFeeAmd;
    root.querySelector("#delivery-zone-included").value = zone.includedKm;
    root.querySelector("#delivery-zone-per-km").value = zone.perKmAmd;
    root.querySelector("#delivery-zone-minimum").value = zone.minOrderAmd;
    root.querySelector("#delivery-zone-free").value = zone.freeDeliveryThresholdAmd ?? "";
    root.querySelector("#delivery-zone-surge").value = zone.surgeMultiplier;
    root.querySelector("#delivery-zone-max").value = zone.maxDeliveryKm;
    updateMarkers();
    drawPolygon();
    if (editor.points.length && map) {
      map.fitBounds(editor.points.reduce((bounds, point) => bounds.extend([point.lng, point.lat]), new maplibregl.LngLatBounds()), { padding: 48, maxZoom: 14 });
    }
  };
  const saveZone = async () => {
    try {
      if (editor.points.length < 3) throw new Error("Add at least three map vertices to define the zone.");
      const verticals = Array.from(root.querySelectorAll("[data-delivery-vertical]:checked"))
        .map((input) => input.dataset.deliveryVertical);
      if (!verticals.length) throw new Error("Select at least one service vertical.");
      const ring = editor.points.map((point) => [point.lng, point.lat]);
      ring.push(ring[0]);
      if (editor.selectedZone?.polygon?.coordinates?.length > 1) {
        editor.selectedZone.polygon.coordinates[0] = ring;
      }
      const polygon = {
        type: "Polygon",
        coordinates: editor.selectedZone?.polygon?.coordinates?.length > 1
          ? editor.selectedZone.polygon.coordinates
          : [ring],
      };
      const body = {
        name: root.querySelector("#delivery-zone-name").value.trim(),
        polygon,
        serviceTypes: verticals,
        baseFeeAmd: numberValue("#delivery-zone-base"),
        includedKm: numberValue("#delivery-zone-included"),
        perKmAmd: numberValue("#delivery-zone-per-km"),
        minOrderAmd: numberValue("#delivery-zone-minimum"),
        freeDeliveryThresholdAmd: numberValue("#delivery-zone-free", true),
        surgeMultiplier: numberValue("#delivery-zone-surge"),
        maxDeliveryKm: numberValue("#delivery-zone-max"),
      };
      saveStatus.textContent = "Saving…";
      const editing = editor.selectedZone;
      await api(
        editing ? `/admin/delivery-zones/${encodeURIComponent(editing.id)}` : "/admin/delivery-zones",
        { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) },
      );
      saveStatus.textContent = "Zone saved.";
      clearEditor();
      await loadZones();
    } catch (err) {
      saveStatus.textContent = err.message || "Could not save this zone.";
    }
  };
  const loadDefaultRule = async () => {
    const { rule } = await api("/admin/delivery-zones/default-rule");
    root.querySelector("#default-delivery-base").value = rule.baseFeeAmd;
    root.querySelector("#default-delivery-included").value = rule.includedKm;
    root.querySelector("#default-delivery-per-km").value = rule.perKmAmd;
    root.querySelector("#default-delivery-minimum").value = rule.minOrderAmd;
    root.querySelector("#default-delivery-free").value = rule.freeDeliveryThresholdAmd ?? "";
    root.querySelector("#default-delivery-surge").value = rule.surgeMultiplier;
    root.querySelector("#default-delivery-max").value = rule.maxDeliveryKm;
  };
  const saveDefaultRule = async () => {
    const message = root.querySelector("#default-delivery-status");
    try {
      const body = {
        baseFeeAmd: numberValue("#default-delivery-base"),
        includedKm: numberValue("#default-delivery-included"),
        perKmAmd: numberValue("#default-delivery-per-km"),
        minOrderAmd: numberValue("#default-delivery-minimum"),
        freeDeliveryThresholdAmd: numberValue("#default-delivery-free", true),
        surgeMultiplier: numberValue("#default-delivery-surge"),
        maxDeliveryKm: numberValue("#default-delivery-max"),
      };
      message.textContent = "Saving…";
      await api("/admin/delivery-zones/default-rule", { method: "PATCH", body: JSON.stringify(body) });
      message.textContent = "Default distance rule saved.";
    } catch (err) {
      message.textContent = err.message || "Could not save the default rule.";
    }
  };

  root.querySelectorAll("[data-map-mode]").forEach((button) => {
    button.onclick = () => {
      editor.mode = button.dataset.mapMode;
      root.querySelectorAll("[data-map-mode]").forEach((item) => item.classList.toggle("primary", item === button));
      status.textContent = editor.mode === "draw"
        ? "Click the map to add polygon vertices. Drag a vertex to reshape the selected zone."
        : `Click the map to set the ${editor.mode === "store" ? "store" : "drop-off"} point for the quote preview.`;
      updateMarkers();
    };
  });
  root.querySelector("#delivery-zone-undo").onclick = () => {
    if (!editor.points.length) return;
    editor.points.pop();
    updateMarkers();
    drawPolygon();
  };
  root.querySelector("#delivery-zone-clear").onclick = clearEditor;
  root.querySelector("#delivery-zone-cancel").onclick = clearEditor;
  root.querySelector("#delivery-zone-save").onclick = saveZone;
  root.querySelector("#default-delivery-save").onclick = saveDefaultRule;
  root.querySelector("#delivery-quote-run").onclick = async () => {
    try {
      if (!editor.store || !editor.customer) throw new Error("Set both map points first.");
      quoteResult.textContent = "Calculating route and quote…";
      const result = await api("/admin/delivery-zones/quote-preview", {
        method: "POST",
        body: JSON.stringify({
          vertical: root.querySelector("#delivery-quote-vertical").value,
          store: editor.store,
          customer: editor.customer,
          subtotalAmd: numberValue("#delivery-quote-subtotal"),
        }),
      });
      quoteResult.textContent = `${result.zoneName} · ${Number(result.distanceKm).toFixed(2)} km · ${result.etaMinutes} min · ${result.deliveryFeeAmd} AMD${result.minOrderAmd > 0 ? ` · min order ${result.minOrderAmd} AMD` : ""}`;
    } catch (err) {
      quoteResult.textContent = err.message || "Could not calculate the live quote.";
    }
  };

  await Promise.all([loadZones(), loadDefaultRule()]);
  await new Promise((resolve) => {
    if (map.loaded()) resolve();
    else map.once("load", resolve);
  });
  if (!map.getSource("delivery-zones-active")) {
    map.addSource("delivery-zones-active", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "delivery-zones-active-fill",
      type: "fill",
      source: "delivery-zones-active",
      paint: { "fill-color": ["case", ["get", "active"], "#2563eb", "#64748b"], "fill-opacity": 0.18 },
    });
    map.addLayer({
      id: "delivery-zones-active-line",
      type: "line",
      source: "delivery-zones-active",
      paint: { "line-color": ["case", ["get", "active"], "#3b82f6", "#94a3b8"], "line-width": 2 },
    });
  }
  if (!map.getSource("delivery-zone-editor")) {
    map.addSource("delivery-zone-editor", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "delivery-zone-editor-fill",
      type: "fill",
      source: "delivery-zone-editor",
      paint: { "fill-color": "#f59e0b", "fill-opacity": 0.24 },
    });
    map.addLayer({
      id: "delivery-zone-editor-line",
      type: "line",
      source: "delivery-zone-editor",
      paint: { "line-color": "#fbbf24", "line-width": 3 },
    });
  }
  updateZoneFeatures();
  map.on("click", (event) => {
    if (!root.isConnected) return;
    const point = { lat: event.lngLat.lat, lng: event.lngLat.lng };
    if (editor.mode === "store") editor.store = point;
    else if (editor.mode === "customer") editor.customer = point;
    else {
      editor.points.push(point);
      updateMarkers();
      drawPolygon();
    }
    setPointMarkers();
  });
}

/* ---------- Promotions ---------- */

async function renderPromos(root) {
  const merchantOptions = await loadMerchantOptions();
  const studioArtwork = [
    ["food-meals", "Restaurant meals"],
    ["burger", "Burger"],
    ["pizza", "Pizza"],
    ["shawarma", "Shawarma"],
    ["grocery", "Grocery"],
    ["fruits", "Fresh produce"],
    ["dairy", "Dairy"],
    ["pharmacy", "Pharmacy"],
    ["beauty", "Beauty"],
    ["moped", "Moped"],
    ["cargo", "Cargo"],
  ];
  root.innerHTML = `<div class="card"><h2 style="margin-bottom:6px">Campaigns &amp; promotions</h2>
    <p class="muted" style="margin:0 0 12px">Schedule localized ads and offers for customer app placements. Pausing takes effect immediately; scheduled and expired states follow the server clock.</p>
    <div id="promo-slots-panel" class="promo-slots-panel">
      <div class="promo-slots-head">
        <h3 style="margin:0">Promotions &amp; Header Banners</h3>
        <span class="muted" style="font-size:12px">Live sync · the app refreshes within ~60 s</span>
      </div>
      <div class="promo-slots-grid">
        ${[{"id":"FOOD_HEADER","label":"Food Header"},{"id":"MARKET_HEADER","label":"Market Header"}]
          .map((rail) => `<div class="promo-slots-rail" data-rail="${rail.id}">
            <h4 class="promo-slots-rail-title">${rail.label}</h4>
            <div class="promo-slots-cards">
              ${[1,2,3].map((slot) => `<div class="promo-slot-card" data-slot="${rail.id}:${slot}">
                <div class="promo-slot-empty" data-empty>
                  <strong>Slot ${slot}</strong>
                  <span>Empty Promo Card</span>
                  <button type="button" class="promo-slot-add" data-add-slot="${rail.id}:${slot}">＋ Add promo</button>
                </div>
                <div class="promo-slot-filled" data-filled hidden>
                  <img data-slot-img alt="" />
                  <div class="promo-slot-body">
                    <strong data-slot-title></strong>
                    <span data-slot-subtitle></span>
                    <em data-slot-state></em>
                  </div>
                  <div class="promo-slot-actions">
                    <button type="button" data-edit-slot="${rail.id}:${slot}">Edit</button>
                    <button type="button" data-clear-slot="${rail.id}:${slot}">Clear Slot</button>
                  </div>
                </div>
              </div>`).join("")}
            </div>
          </div>`).join("")}
      </div>
    </div>
    <div id="campaigns-results" class="empty">Loading campaigns…</div></div>
    <div class="card"><h3 style="margin-bottom:10px" id="campaign-form-title">Create campaign</h3>
      <div class="drawer-form">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px">
          <label>Placement<select id="campaign-placement" class="drawer-input">
            ${ANN_PLACEMENTS.map((p) => `<option value="${p}">${esc(ANN_PLACEMENT_LABELS[p])}</option>`).join("")}
          </select></label>
          <label>Target service<select id="campaign-service" class="drawer-input">
            ${["ALL","RIDE","MOPED","CARGO","RESTAURANT","GROCERY","PHARMACY","SHOP","BEAUTY"].map((s) => `<option value="${s}">${s === "ALL" ? "All services" : s}</option>`).join("")}
          </select></label>
          <label>Target store<select id="campaign-merchant" class="drawer-input">
            <option value="">All stores</option>
            ${merchantOptions.map((m) => `<option value="${esc(m.id)}">${esc(m.businessName || m.name || m.id)}</option>`).join("")}
          </select></label>
          <label>Target delivery zone<select id="campaign-zone" class="drawer-input">
            <option value="">All areas</option>
          </select><span id="campaign-zone-status" class="muted" role="status"></span></label>
          <label>Priority<input id="campaign-priority" type="number" min="0" max="100" value="10" class="drawer-input" /></label>
          <label>Promo card slot<select id="campaign-slot" class="drawer-input">
            <option value="">— none (not a header card) —</option>
            <option value="1">Slot 1 (first)</option>
            <option value="2">Slot 2</option>
            <option value="3">Slot 3</option>
          </select></label>
          <label>Promo badge<input id="campaign-badge" maxlength="50" class="drawer-input" placeholder="Free delivery" /></label>
          <label>Promo code<input id="campaign-code" maxlength="40" class="drawer-input" placeholder="WELCOME" /></label>
          <label>Accent color<input id="campaign-accent" type="color" value="#2563EB" class="drawer-input" /></label>
          <label>Banner image URL<input id="campaign-image" class="drawer-input" placeholder="https://…" /></label>
          <label>Upload campaign image<input id="campaign-upload" type="file" accept="image/*" class="drawer-input" /><span id="campaign-upload-status" class="muted" role="status">Choose an image from this computer · up to 5 MB</span></label>
          <label>Starts<input id="campaign-start" type="datetime-local" class="drawer-input" /><span class="campaign-field-error" data-campaign-error="campaign-start" role="alert"></span></label>
          <label>Ends (optional)<input id="campaign-end" type="datetime-local" class="drawer-input" /><span class="campaign-field-error" data-campaign-error="campaign-end" role="alert"></span></label>
          <label>Frequency cap / 24h<input id="campaign-cap" type="number" min="1" max="100" value="3" class="drawer-input" /></label>
          <label>CTA route<input id="campaign-route" class="drawer-input ai-creative-input" placeholder="/services/food" /><span class="campaign-field-error" data-campaign-error="campaign-route" role="alert"></span></label>
          <label>CTA label<input id="campaign-cta" maxlength="80" class="drawer-input ai-creative-input" /><span class="campaign-field-error" data-campaign-error="campaign-cta" role="alert"></span></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:8px">
          ${["En","Ru","Hy","Fr"].map((locale) => `<div>
            <label>Title (${locale.toUpperCase()})<input id="campaign-title-${locale.toLowerCase()}" maxlength="200" class="drawer-input ai-creative-input" /><span class="campaign-field-error" data-campaign-error="campaign-title-${locale.toLowerCase()}" role="alert"></span></label>
            <label>Copy (${locale.toUpperCase()})<textarea id="campaign-body-${locale.toLowerCase()}" maxlength="2000" rows="2" class="drawer-input ai-creative-input"></textarea><span class="campaign-field-error" data-campaign-error="campaign-body-${locale.toLowerCase()}" role="alert"></span></label>
          </div>`).join("")}
        </div>
        <div class="campaign-studio">
          <div class="campaign-studio-heading">
            <div><strong>Campaign image studio</strong><span class="muted">Choose approved Vonix artwork, a real merchant image, or upload campaign photography. No third-party logos.</span></div>
          </div>
          <div id="campaign-gallery" class="campaign-gallery">${studioArtwork.map(([key, label]) => `
            <button type="button" class="campaign-gallery-item" data-studio-image="${key}" aria-label="Use ${label}">
              <img src="/admin/studio-assets/${key}" alt="" loading="lazy" />
              <span>${label}</span>
            </button>`).join("")}
            ${merchantOptions.filter((merchant) => merchant.imageUrl || merchant.coverImageUrl).map((merchant) => {
              const imageUrl = merchant.coverImageUrl || merchant.imageUrl;
              return `<button type="button" class="campaign-gallery-item" data-merchant-image="${esc(merchant.id)}" aria-label="Use ${esc(merchant.businessName)} image">
                <img src="${esc(imageUrl)}" alt="" loading="lazy" />
                <span>${esc(merchant.businessName)} ${merchant.coverImageUrl ? "· cover" : "· logo"}</span>
              </button>`;
            }).join("")}
          </div>
          <div class="campaign-phone-preview" aria-live="polite">
            <div class="campaign-phone-preview-image" id="campaign-preview-image" hidden>
              <img id="campaign-preview-photo" alt="" />
            </div>
            <div class="campaign-phone-preview-copy">
              <span id="campaign-preview-placement">Main home banner</span>
              <strong id="campaign-preview-title">Campaign title preview</strong>
              <p id="campaign-preview-body">Campaign copy will appear here.</p>
              <span class="campaign-phone-preview-cta" id="campaign-preview-cta">Explore Vonix</span>
            </div>
          </div>
        </div>
        <div class="campaign-ai-studio">
          <label>AI creative brief<input id="campaign-ai-prompt" class="drawer-input ai-creative-input" maxlength="500" placeholder="e.g. Weekend food delivery offer" /></label>
          <label>Discount hint<input id="campaign-ai-discount" class="drawer-input ai-creative-input" maxlength="120" placeholder="Free delivery, 15% off…" /></label>
          <button type="button" class="btn ghost" id="campaign-ai-generate">Generate campaign copy</button>
          <span id="campaign-ai-status" class="muted" role="status"></span>
        </div>
        <p id="campaign-form-error" class="error" role="alert" aria-live="polite"></p>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn primary" id="campaign-save">Publish campaign</button>
          <button class="btn ghost" id="campaign-reset" type="button">Clear form</button>
        </div>
      </div></div>
    <div class="card"><h3 style="margin-bottom:10px">Promo codes</h3>
    <div id="promos-results" class="empty">Loading…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Create promo code</h3>
      <div class="drawer-form">
        <div style="display:flex;gap:8px">
          <input id="promo-code" class="drawer-input" placeholder="CODE" style="text-transform:uppercase" />
          <select id="promo-type" class="drawer-input" style="max-width:160px">
            <option value="PERCENT">% off</option><option value="FIXED_AMD">AMD off</option>
          </select>
          <input id="promo-value" class="drawer-input" placeholder="Value" inputmode="numeric" style="max-width:120px" />
        </div>
        <div style="display:flex;gap:8px">
          <input id="promo-max" class="drawer-input" placeholder="Max uses (blank = ∞)" inputmode="numeric" />
          <input id="promo-max-user" class="drawer-input" placeholder="Max uses / user" inputmode="numeric" />
          <input id="promo-segment" class="drawer-input" placeholder="Segment (e.g. CLIENT)" />
        </div>
        <div style="display:flex;gap:8px">
          <input id="promo-start" class="drawer-input" type="datetime-local" />
          <input id="promo-end" class="drawer-input" type="datetime-local" />
        </div>
        <button class="btn primary" id="promo-add">Create promo</button>
      </div></div>`;
  const campaignResults = root.querySelector("#campaigns-results");
  const results = root.querySelector("#promos-results");
  let campaigns = [];
  let campaignZones = [];
  let editingCampaignId = null;
  const clearCampaignErrors = () => {
    root.querySelectorAll("[data-campaign-error]").forEach((element) => {
      element.textContent = "";
    });
    root.querySelector("#campaign-form-error").textContent = "";
  };
  const showCampaignError = (fieldId, message) => {
    const field = root.querySelector(`[data-campaign-error="${fieldId}"]`);
    if (field) field.textContent = message;
    else root.querySelector("#campaign-form-error").textContent = message;
  };
  const campaignDateToIso = (value, fieldId) => {
    if (!value) {
      showCampaignError(fieldId, "A start date is required.");
      return null;
    }
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) {
      showCampaignError(fieldId, "Enter a valid date and time.");
      return null;
    }
    return date.toISOString();
  };
  const clearCampaignForm = () => {
    clearCampaignErrors();
    editingCampaignId = null;
    root.querySelector("#campaign-form-title").textContent = "Create campaign";
    root.querySelector("#campaign-save").textContent = "Publish campaign";
    root.querySelector("#campaign-priority").value = "10";
    root.querySelector("#campaign-slot").value = "";
    root.querySelector("#campaign-cap").value = "3";
    root.querySelector("#campaign-accent").value = "#2563EB";
    root.querySelector("#campaign-start").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    root.querySelector("#campaign-end").value = "";
    root.querySelector("#campaign-placement").value = "MAIN_HOME_BANNER";
    root.querySelector("#campaign-service").value = "ALL";
    root.querySelector("#campaign-merchant").value = "";
    root.querySelector("#campaign-zone").value = "";
    root.querySelector("#campaign-zone-status").textContent = "";
    root.querySelector("#campaign-badge").value = "";
    root.querySelector("#campaign-code").value = "";
    root.querySelector("#campaign-image").value = "";
    root.querySelector("#campaign-upload").value = "";
    root.querySelector("#campaign-ai-prompt").value = "";
    root.querySelector("#campaign-ai-discount").value = "";
    root.querySelector("#campaign-ai-status").textContent = "";
    root.querySelector("#campaign-route").value = "";
    root.querySelector("#campaign-cta").value = "";
    for (const locale of ["en", "ru", "hy", "fr"]) {
      root.querySelector(`#campaign-title-${locale}`).value = "";
      root.querySelector(`#campaign-body-${locale}`).value = "";
    }
    updateCampaignPreview();
  };
  const updateCampaignPreview = () => {
    const imageUrl = root.querySelector("#campaign-image").value.trim();
    const previewImage = root.querySelector("#campaign-preview-image");
    const previewPhoto = root.querySelector("#campaign-preview-photo");
    previewImage.hidden = !imageUrl;
    root.querySelector(".campaign-phone-preview").classList.toggle("has-image", Boolean(imageUrl));
    if (imageUrl) previewPhoto.src = imageUrl;
    else previewPhoto.removeAttribute("src");
    root.querySelector("#campaign-preview-placement").textContent =
      ANN_PLACEMENT_LABELS[root.querySelector("#campaign-placement").value] || "Campaign";
    root.querySelector("#campaign-preview-title").textContent =
      root.querySelector("#campaign-title-en").value.trim() || "Campaign title preview";
    root.querySelector("#campaign-preview-body").textContent =
      root.querySelector("#campaign-body-en").value.trim() || "Campaign copy will appear here.";
    root.querySelector("#campaign-preview-cta").textContent =
      root.querySelector("#campaign-cta").value.trim() || "Explore Vonix";
  };
  const merchantImage = (merchant) => merchant?.coverImageUrl || merchant?.imageUrl || "";
  const setCampaignImage = (imageUrl) => {
    root.querySelector("#campaign-image").value = imageUrl;
    updateCampaignPreview();
  };
  for (const selector of [
    "#campaign-placement", "#campaign-image", "#campaign-cta",
    "#campaign-title-en", "#campaign-body-en",
  ]) {
    root.querySelector(selector).addEventListener("input", updateCampaignPreview);
    root.querySelector(selector).addEventListener("change", updateCampaignPreview);
  }
  root.querySelector("#campaign-merchant").addEventListener("change", (event) => {
    const selected = merchantOptions.find((merchant) => merchant.id === event.target.value);
    if (selected && merchantImage(selected)) {
      setCampaignImage(merchantImage(selected));
      root.querySelector("#campaign-upload-status").textContent =
        selected.coverImageUrl ? "Merchant cover loaded." : "Merchant logo loaded.";
    }
  });
  root.querySelector("#campaign-gallery").addEventListener("click", (event) => {
    const artworkButton = event.target.closest("[data-studio-image]");
    if (artworkButton) {
      setCampaignImage(new URL(`/admin/studio-assets/${artworkButton.dataset.studioImage}`, location.origin).href);
      root.querySelector("#campaign-upload-status").textContent = "Approved Vonix artwork selected.";
      return;
    }
    const merchantButton = event.target.closest("[data-merchant-image]");
    if (merchantButton) {
      const selected = merchantOptions.find((merchant) => merchant.id === merchantButton.dataset.merchantImage);
      if (!selected) return;
      root.querySelector("#campaign-merchant").value = selected.id;
      setCampaignImage(merchantImage(selected));
      root.querySelector("#campaign-upload-status").textContent =
        selected.coverImageUrl ? "Merchant cover loaded." : "Merchant logo loaded.";
    }
  });
  root.querySelector("#campaign-upload").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const status = root.querySelector("#campaign-upload-status");
    const uploadButton = root.querySelector("#campaign-upload");
    status.textContent = "Uploading and optimizing…";
    uploadButton.disabled = true;
    try {
      const formData = new FormData();
      formData.append("image", file);
      const uploaded = await api("/ops/promotions/upload-image", {
        method: "POST",
        body: formData,
      });
      setCampaignImage(uploaded.imageUrl);
      status.textContent = "Image uploaded and optimized.";
    } catch (error) {
      status.textContent = error.message || "Image upload failed.";
    } finally {
      uploadButton.disabled = false;
    }
  });
  root.querySelector("#campaign-ai-generate").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const status = root.querySelector("#campaign-ai-status");
    const prompt = root.querySelector("#campaign-ai-prompt").value.trim();
    if (prompt.length < 3) {
      status.textContent = "Enter a campaign brief (at least 3 characters).";
      return;
    }
    button.disabled = true;
    status.textContent = "Generating localized copy…";
    try {
      const generated = await api("/admin/announcements/ai-generate", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          placement: root.querySelector("#campaign-placement").value,
          merchantId: root.querySelector("#campaign-merchant").value || undefined,
          discountHint: root.querySelector("#campaign-ai-discount").value.trim() || undefined,
        }),
      });
      const creative = generated.creative;
      for (const locale of ["en", "ru", "hy", "fr"]) {
        const suffix = locale[0].toUpperCase() + locale.slice(1);
        root.querySelector(`#campaign-title-${locale}`).value = creative[`title${suffix}`] || "";
        root.querySelector(`#campaign-body-${locale}`).value = creative[`body${suffix}`] || "";
      }
      root.querySelector("#campaign-cta").value = creative.ctaLabel || "";
      root.querySelector("#campaign-route").value = creative.ctaRoute || "";
      if (!root.querySelector("#campaign-image").value.trim()) {
        setCampaignImage(creative.bannerImageUrl || "");
      }
      updateCampaignPreview();
      status.textContent = "Localized copy is ready. Choose a gallery image or upload campaign photography.";
    } catch (error) {
      status.textContent = error.message || "Campaign copy generation failed.";
    } finally {
      button.disabled = false;
    }
  });
  updateCampaignPreview();
  const loadCampaignZones = async () => {
    const zoneSelect = root.querySelector("#campaign-zone");
    const zoneStatus = root.querySelector("#campaign-zone-status");
    try {
      const zoneData = await api("/admin/delivery-zones");
      campaignZones = Array.isArray(zoneData.zones) ? zoneData.zones : [];
      zoneSelect.disabled = false;
      zoneSelect.innerHTML = `<option value="">All areas</option>${campaignZones.map((zone) =>
        `<option value="${esc(zone.id)}" ${zone.isActive ? "" : "disabled"}>${esc(zone.name)}${zone.isActive ? "" : " · inactive"}</option>`
      ).join("")}`;
      zoneStatus.textContent = "";
    } catch (error) {
      zoneSelect.disabled = true;
      zoneStatus.textContent =
        `Delivery zones unavailable: ${error.message || "try again before targeting a zone."}`;
    }
  };
  const loadCampaigns = async () => {
    await loadCampaignZones();
    const data = await api("/admin/promotions");
    campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
    campaignResults.className = "";
    campaignResults.innerHTML = campaigns.length ? `<table>
      <thead><tr><th>Campaign</th><th>Placement / target</th><th>Schedule</th><th>Performance</th><th>Owner / updated by</th><th>State</th><th>Actions</th></tr></thead>
      <tbody>${campaigns.map((c) => {
        const ctr = Number(c.impressions) > 0 ? `${((Number(c.clicks || 0) / Number(c.impressions)) * 100).toFixed(1)}%` : "—";
        const owner = c.createdBy?.email || [c.createdBy?.firstName, c.createdBy?.lastName].filter(Boolean).join(" ") || "—";
        const updater = c.updatedBy?.email || [c.updatedBy?.firstName, c.updatedBy?.lastName].filter(Boolean).join(" ") || "—";
        const campaignImage = [c.bannerImageUrl, c.imageUrl].find(
          (url) => typeof url === "string" && /^https:\/\//i.test(url),
        );
        const featured = Number(c.priority) >= 90;
        return `<tr>
            <td><div style="display:flex;align-items:center;gap:10px">
              ${campaignImage ? `<img src="${esc(campaignImage)}" alt="" loading="lazy" style="width:68px;height:46px;object-fit:cover;border-radius:8px;flex:none" />` : ""}
              <div><strong>${esc(c.titleEn)}</strong><br/><span class="muted">${esc(c.badgeText || c.promoCode || "")}</span></div>
            </div></td>
          <td>${esc(ANN_PLACEMENT_LABELS[c.placement] || c.placement || "—")}<br/><span class="muted">${esc(c.service || "ALL")}${c.merchantId ? ` · store ${esc(c.merchantId)}` : ""}</span></td>
          <td>${fmtDate(c.startsAt)}<br/>${c.endsAt ? `→ ${fmtDate(c.endsAt)}` : "No end date"}</td>
          <td>${Number(c.impressions || 0).toLocaleString()} views · ${Number(c.clicks || 0).toLocaleString()} clicks (${ctr})<br/><span class="muted">${Number(c.attributedOrdersCount || 0).toLocaleString()} orders</span></td>
          <td>${esc(owner)}<br/><span class="muted">Updated: ${esc(updater)}</span></td>
            <td><span class="pill ${c.state === "LIVE" ? "ok" : c.state === "PAUSED" ? "bad" : "warn"}">${esc(c.state || "—")}</span><br/><span class="pill ${featured ? "ok" : ""}">${featured ? "Featured" : "Standard"}</span></td>
          <td style="white-space:nowrap">
            <button class="btn small ghost" data-campaign-edit="${esc(c.id)}">Edit</button>
            <button class="btn small ghost" data-campaign-toggle="${esc(c.id)}|${c.isActive ? 0 : 1}">${c.isActive ? "Pause" : "Publish"}</button>
              <button class="btn small ghost" data-campaign-feature="${esc(c.id)}|${featured ? 0 : 1}" aria-pressed="${featured}">${featured ? "Unfeature" : "Feature"}</button>
            <button class="btn small reject" data-campaign-delete="${esc(c.id)}">Delete</button>
          </td></tr>`;
      }).join("")}</tbody></table>` : `<div class="empty">No campaigns are configured.</div>`;
    renderPromoSlots();
    campaignResults.querySelectorAll("[data-campaign-edit]").forEach((button) => {
      button.onclick = () => {
        const campaign = campaigns.find((item) => item.id === button.dataset.campaignEdit);
        if (!campaign) return;
        clearCampaignErrors();
        editingCampaignId = campaign.id;
        root.querySelector("#campaign-form-title").textContent = "Edit campaign";
        root.querySelector("#campaign-save").textContent = "Save campaign";
        root.querySelector("#campaign-placement").value = campaign.placement || "MAIN_HOME_BANNER";
        root.querySelector("#campaign-service").value = campaign.service || "ALL";
        root.querySelector("#campaign-merchant").value = campaign.merchantId || "";
        root.querySelector("#campaign-zone").value =
          campaign.targetZoneId &&
          campaignZones.some((zone) => zone.id === campaign.targetZoneId && zone.isActive)
            ? campaign.targetZoneId
            : "";
        if (campaign.targetZoneId && !root.querySelector("#campaign-zone").value) {
          root.querySelector("#campaign-zone-status").textContent =
            "The saved target zone is no longer active; choose another zone or All areas.";
        }
        root.querySelector("#campaign-priority").value = String(campaign.priority ?? 10);
        root.querySelector("#campaign-slot").value = campaign.slot ? String(campaign.slot) : "";
        root.querySelector("#campaign-cap").value = String(campaign.frequencyCap ?? 3);
        root.querySelector("#campaign-badge").value = campaign.badgeText || "";
        root.querySelector("#campaign-code").value = campaign.promoCode || "";
        root.querySelector("#campaign-accent").value = campaign.accentColor || "#2563EB";
        root.querySelector("#campaign-image").value = campaign.bannerImageUrl || "";
        root.querySelector("#campaign-start").value = campaign.startsAt ? new Date(new Date(campaign.startsAt).getTime() - new Date(campaign.startsAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
        root.querySelector("#campaign-end").value = campaign.endsAt ? new Date(new Date(campaign.endsAt).getTime() - new Date(campaign.endsAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
        root.querySelector("#campaign-route").value = campaign.ctaRoute || "";
        root.querySelector("#campaign-cta").value = campaign.ctaLabel || "";
        for (const locale of ["en", "ru", "hy", "fr"]) {
          const suffix = locale[0].toUpperCase() + locale.slice(1);
          root.querySelector(`#campaign-title-${locale}`).value = campaign[`title${suffix}`] || "";
          root.querySelector(`#campaign-body-${locale}`).value = campaign[`body${suffix}`] || "";
        }
        updateCampaignPreview();
        root.querySelector("#campaign-form-title").scrollIntoView({ behavior: "smooth" });
      };
    });
    campaignResults.querySelectorAll("[data-campaign-toggle]").forEach((button) => {
      button.onclick = async () => {
        const [id, active] = button.dataset.campaignToggle.split("|");
        try {
          await api(`/admin/promotions/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: active === "1" }) });
          await loadCampaigns();
        } catch (error) {
          alert(error.message || "Campaign status could not be updated.");
        }
      };
    });
    campaignResults.querySelectorAll("[data-campaign-feature]").forEach((button) => {
      button.onclick = async () => {
        const [id, featured] = button.dataset.campaignFeature.split("|");
        try {
          await api(`/admin/promotions/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ priority: featured === "1" ? 100 : 10 }),
          });
          await loadCampaigns();
        } catch (error) {
          alert(error.message || "Campaign featured status could not be updated.");
        }
      };
    });
    campaignResults.querySelectorAll("[data-campaign-delete]").forEach((button) => {
      button.onclick = async () => {
        if (!confirm("Delete this campaign and its frequency history?")) return;
        await api(`/admin/promotions/${button.dataset.campaignDelete}`, { method: "DELETE" });
        if (editingCampaignId === button.dataset.campaignDelete) clearCampaignForm();
        await loadCampaigns();
      };
    });
  };
  const loadPromoCodes = async () => {
    const data = await api("/admin/promos");
    const promos = data.promos || [];
    results.className = "";
    results.innerHTML = promos.length ? `<table>
      <thead><tr><th>Code</th><th>Discount</th><th>Uses</th><th>Window</th><th>Status</th><th></th></tr></thead>
      <tbody>${promos.map((p) => `
        <tr><td><strong>${esc(p.code)}</strong><br/><span class="muted">${esc(p.description || p.segment || "")}</span></td>
        <td>${p.discountType === "PERCENT" ? `${p.discountValue}%` : fmtAmd(p.discountValue)}</td>
        <td>${p.usedCount}${p.maxUses != null ? ` / ${p.maxUses}` : ""}${p.maxUsesPerUser != null ? ` · ≤${p.maxUsesPerUser}/user` : ""}</td>
        <td>${fmtDate(p.startsAt)} → ${fmtDate(p.endsAt)}</td>
        <td><span class="pill ${p.isActive ? "ok" : ""}">${p.isActive ? "active" : "off"}</span></td>
        <td><button class="btn small ghost" data-promo-toggle="${esc(p.id)}|${p.isActive ? 0 : 1}">${p.isActive ? "Disable" : "Enable"}</button></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">No promo codes yet.</div>`;
    results.querySelectorAll("[data-promo-toggle]").forEach((b) => {
      b.onclick = async () => {
        const [id, active] = b.dataset.promoToggle.split("|");
        await api(`/admin/promos/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: active === "1" }) });
        loadPromoCodes();
      };
    });
  };
  /** Renders the Food/Market header rails as 3 fixed, ordered promo slots. */
  const renderPromoSlots = () => {
    root.querySelectorAll("[data-slot]").forEach((card) => {
      const [railId, slotRaw] = card.dataset.slot.split(":");
      const slot = Number(slotRaw);
      const campaign = campaigns.find(
        (item) => item.placement === railId && Number(item.slot) === slot,
      );
      const emptyBox = card.querySelector("[data-empty]");
      const filledBox = card.querySelector("[data-filled]");
      if (!campaign) {
        emptyBox.hidden = false;
        filledBox.hidden = true;
        card.classList.remove("is-filled");
        return;
      }
      emptyBox.hidden = true;
      filledBox.hidden = false;
      card.classList.add("is-filled");
      const img = filledBox.querySelector("[data-slot-img]");
      const src = campaign.bannerImageUrl || campaign.imageUrl || "";
      img.src = src;
      img.hidden = !src;
      filledBox.querySelector("[data-slot-title]").textContent = campaign.titleEn || "Untitled promo";
      filledBox.querySelector("[data-slot-subtitle]").textContent = campaign.bodyEn || "";
      const state = campaign.isActive ? (campaign.state || "LIVE") : "PAUSED";
      const stateEl = filledBox.querySelector("[data-slot-state]");
      stateEl.textContent = state;
      stateEl.dataset.state = state;
      filledBox.querySelector("[data-edit-slot]").onclick = () => {
        const editButton = root.querySelector(`[data-campaign-edit="${CSS.escape(campaign.id)}"]`);
        if (editButton) editButton.click();
      };
      filledBox.querySelector("[data-clear-slot]").onclick = async () => {
        if (!confirm(`Clear Slot ${slot} for ${railId === "FOOD_HEADER" ? "Food" : "Market"} Header? The card will stop showing in the app.`)) return;
        try {
          await api(`/admin/promotions/${campaign.id}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive: false, slot: null }),
          });
          await loadCampaigns();
        } catch (error) {
          alert(error.message || "Could not clear this slot.");
        }
      };
    });
    root.querySelectorAll("[data-add-slot]").forEach((button) => {
      button.onclick = () => {
        const [railId, slotRaw] = button.dataset.addSlot.split(":");
        clearCampaignForm();
        root.querySelector("#campaign-placement").value = railId;
        root.querySelector("#campaign-slot").value = slotRaw;
        root.querySelector("#campaign-start").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const firstField = root.querySelector("#campaign-title-en");
        firstField?.focus?.();
        firstField?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      };
    });
  };
  root.querySelector("#campaign-save").onclick = async () => {
    const value = (id) => root.querySelector(id).value.trim();
    clearCampaignErrors();
    try {
      const currentCampaign = editingCampaignId
        ? campaigns.find((campaign) => campaign.id === editingCampaignId)
        : null;
      const placement = value("#campaign-placement");
      const start = value("#campaign-start");
      const startsAt = campaignDateToIso(start, "campaign-start");
      const end = value("#campaign-end");
      const endsAt = end ? campaignDateToIso(end, "campaign-end") : null;
      const titleEn = value("#campaign-title-en");
      const bodyEn = value("#campaign-body-en");
      if (titleEn.length < 2) showCampaignError("campaign-title-en", "Enter an English title (at least 2 characters).");
      if (bodyEn.length < 2) showCampaignError("campaign-body-en", "Enter English campaign copy (at least 2 characters).");
      const slotRaw = value("#campaign-slot");
      const slot = slotRaw ? Number(slotRaw) : null;
      const isHeaderRail = placement === "FOOD_HEADER" || placement === "MARKET_HEADER";
      if (isHeaderRail && !slot) {
        showCampaignError("campaign-slot", "Food/Market header promos need Slot 1, 2 or 3.");
      }
      if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
        showCampaignError("campaign-end", "End date must be after the start date.");
      }
      if (!startsAt || (end && !endsAt) || titleEn.length < 2 || bodyEn.length < 2 ||
        (isHeaderRail && !slot) ||
        (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt))) {
        const firstError = root.querySelector(".campaign-field-error:not(:empty)");
        firstError?.previousElementSibling?.focus?.();
        return;
      }
      const localizedTitle = (locale) => value(`#campaign-title-${locale}`) || titleEn;
      const localizedBody = (locale) => value(`#campaign-body-${locale}`) || bodyEn;
      const body = {
        type: ["POPUP", "POPUP_MODAL"].includes(placement) ? "POPUP" : "BANNER",
        placement,
        service: value("#campaign-service"),
        merchantId: value("#campaign-merchant") || null,
        targetZoneId: value("#campaign-zone") || null,
        priority: Number(value("#campaign-priority")),
        slot: isHeaderRail ? slot : null,
        frequencyCap: Number(value("#campaign-cap")),
        badgeText: value("#campaign-badge") || null,
        promoCode: value("#campaign-code") || null,
        accentColor: value("#campaign-accent") || null,
        bannerImageUrl: value("#campaign-image") || null,
        ctaRoute: value("#campaign-route") || null,
        ctaLabel: value("#campaign-cta") || null,
        startsAt,
        endsAt,
        isActive: currentCampaign ? currentCampaign.isActive : true,
        titleEn,
        titleRu: localizedTitle("ru"),
        titleHy: localizedTitle("hy"),
        titleFr: localizedTitle("fr"),
        bodyEn,
        bodyRu: localizedBody("ru"),
        bodyHy: localizedBody("hy"),
        bodyFr: localizedBody("fr"),
      };
      if (editingCampaignId) {
        await api(`/admin/promotions/${editingCampaignId}`, { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await api("/admin/promotions", { method: "POST", body: JSON.stringify(body) });
      }
      clearCampaignForm();
      await loadCampaigns();
    } catch (err) {
      clearCampaignErrors();
      const fieldIds = {
        titleEn: "campaign-title-en",
        titleRu: "campaign-title-ru",
        titleHy: "campaign-title-hy",
        titleFr: "campaign-title-fr",
        bodyEn: "campaign-body-en",
        bodyRu: "campaign-body-ru",
        bodyHy: "campaign-body-hy",
        bodyFr: "campaign-body-fr",
        startsAt: "campaign-start",
        endsAt: "campaign-end",
        ctaRoute: "campaign-route",
        ctaLabel: "campaign-cta",
      };
      for (const issue of err.issues || []) {
        const fieldId = fieldIds[String(issue.path?.[0] || "")];
        if (fieldId) showCampaignError(fieldId, issue.message);
      }
      if (!err.issues?.length) root.querySelector("#campaign-form-error").textContent = err.message;
    }
  };
  root.querySelector("#campaign-reset").onclick = clearCampaignForm;
  root.querySelector("#promo-add").onclick = async () => {
    try {
      const val = (id) => root.querySelector(id).value;
      await api("/admin/promos", {
        method: "POST",
        body: JSON.stringify({
          code: val("#promo-code"),
          discountType: val("#promo-type"),
          discountValue: parseInt(val("#promo-value"), 10),
          maxUses: val("#promo-max") ? parseInt(val("#promo-max"), 10) : null,
          maxUsesPerUser: val("#promo-max-user") ? parseInt(val("#promo-max-user"), 10) : null,
          segment: val("#promo-segment") || undefined,
          startsAt: new Date(val("#promo-start")).toISOString(),
          endsAt: new Date(val("#promo-end")).toISOString(),
        }),
      });
      loadPromoCodes();
    } catch (err) { alert(err.message); }
  };
  clearCampaignForm();
  await Promise.all([loadCampaigns(), loadPromoCodes()]);
}

/* ---------- Promo Codes (rule-based one-time engine) ---------- */

async function renderPromoCodes(root) {
  root.innerHTML = `<div class="card"><h2 style="margin-bottom:6px">Promo Codes</h2>
    <p class="muted" style="margin:0 0 12px">Rule-based one-time promo codes. Each code can be redeemed once per user (per phone/TIN). Changes are enforced server-side.</p>
    <div id="promocodes-results" class="empty">Loading…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Create promo code</h3>
      <div class="drawer-form">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px">
          <label>Code<input id="pc-code" class="drawer-input" placeholder="WELCOME25" style="text-transform:uppercase" /></label>
          <label>Type<select id="pc-type" class="drawer-input">
            <option value="PERCENTAGE">Percentage off</option>
            <option value="FIXED_AMD">Fixed AMD off</option>
            <option value="PARTNER_COMMISSION_OVERRIDE">Partner 0% commission</option>
          </select></label>
          <label>Value<input id="pc-value" class="drawer-input" placeholder="e.g. 25 or 1000" inputmode="numeric" /></label>
          <label>Max discount AMD<input id="pc-max-disc" class="drawer-input" placeholder="optional cap" inputmode="numeric" /></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-top:8px">
          <label>Valid from<input id="pc-start" class="drawer-input" type="datetime-local" /></label>
          <label>Valid until<input id="pc-end" class="drawer-input" type="datetime-local" /></label>
          <label>Min order AMD<input id="pc-min-order" class="drawer-input" placeholder="0" inputmode="numeric" /></label>
          <label>Max redemptions<input id="pc-max-redemptions" class="drawer-input" placeholder="optional cap" inputmode="numeric" /></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-top:8px">
          <label>Days of week<input id="pc-days" class="drawer-input" placeholder="e.g. 1,2,3,4,5" inputmode="numeric" /><span class="muted" style="font-size:11px">1=Mon…7=Sun, blank=all</span></label>
          <label>Time start<input id="pc-time-start" class="drawer-input" type="time" /><span class="muted" style="font-size:11px">Asia/Yerevan</span></label>
          <label>Time end<input id="pc-time-end" class="drawer-input" type="time" /><span class="muted" style="font-size:11px">Asia/Yerevan</span></label>
          <label>Duration days<input id="pc-duration" class="drawer-input" placeholder="e.g. 15" inputmode="numeric" /><span class="muted" style="font-size:11px">partner override window</span></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-top:8px">
          <label>Categories<input id="pc-categories" class="drawer-input" placeholder="e.g. RESTAURANT,MARKET" /><span class="muted" style="font-size:11px">blank=all categories</span></label>
          <label class="checkbox-label"><input type="checkbox" id="pc-new-accounts" /> New accounts only</label>
          <label class="checkbox-label"><input type="checkbox" id="pc-active" checked /> Active</label>
        </div>
        <p id="pc-form-error" class="error" role="alert"></p>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn primary" id="pc-add">Create promo code</button>
          <button class="btn ghost" id="pc-reset" type="button">Clear</button>
        </div>
      </div></div>`;
  const results = root.querySelector("#promocodes-results");
  let promos = [];

  const fmtDateTime = (v) => {
    if (!v) return "—";
    return new Date(v).toLocaleString("en-US", { timeZone: "Asia/Yerevan", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const load = async () => {
    try {
      const data = await api("/admin/promos");
      promos = data.promos || [];
      results.className = "";
      if (promos.length === 0) {
        results.innerHTML = `<div class="empty">No promo codes yet.</div>`;
        return;
      }
      results.innerHTML = `<table>
        <thead><tr><th>Code</th><th>Type</th><th>Value</th><th>Min order</th><th>Max disc.</th><th>Validity</th><th>Uses</th><th>Per user</th><th>Categories</th><th>Status</th><th></th></tr></thead>
        <tbody>${promos.map((p) => {
          const rule = p.rule || {};
          const days = rule.allowedDaysOfWeek && rule.allowedDaysOfWeek.length ? rule.allowedDaysOfWeek.join(",") : "all";
          const cats = rule.applicableCategories && rule.applicableCategories.length ? rule.applicableCategories.join(",") : "all";
          return `<tr>
            <td><strong>${esc(p.code)}</strong><br/><span class="muted">${esc(p.description || "")}</span></td>
            <td>${esc(rule.discountType || p.discountType)}</td>
            <td>${esc(String(rule.discountValue ?? p.discountValue))}</td>
            <td>${fmtAmd(rule.minOrderPriceAmd ?? p.minOrderAmd ?? 0)}</td>
            <td>${rule.maxDiscountAmd != null ? fmtAmd(rule.maxDiscountAmd) : "—"}</td>
            <td>${fmtDateTime(rule.validFrom ?? p.startsAt)} → ${fmtDateTime(rule.validUntil ?? p.endsAt)}</td>
            <td>${p.usedCount}${rule.maxRedemptions != null ? ` / ${rule.maxRedemptions}` : ""}</td>
            <td>${rule.perUserLimit != null ? rule.perUserLimit : "—"}</td>
            <td>${esc(cats)}</td>
            <td><span class="pill ${p.isActive ? "ok" : ""}">${p.isActive ? "active" : "off"}</span></td>
            <td><button class="btn small ghost" data-pc-toggle="${esc(p.id)}|${p.isActive ? 0 : 1}">${p.isActive ? "Disable" : "Enable"}</button></td>
          </tr>`;
        }).join("")}
        </tbody></table>`;
      results.querySelectorAll("[data-pc-toggle]").forEach((b) => {
        b.onclick = async () => {
          const [id, active] = b.dataset.pcToggle.split("|");
          await api(`/admin/promos/${id}`, { method: "PATCH", body: JSON.stringify({ isActive: active === "1" }) });
          load();
        };
      });
    } catch (err) { results.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
  };

  const reset = () => {
    document.querySelector("#pc-code").value = "";
    document.querySelector("#pc-type").value = "PERCENTAGE";
    document.querySelector("#pc-value").value = "";
    document.querySelector("#pc-max-disc").value = "";
    document.querySelector("#pc-start").value = "";
    document.querySelector("#pc-end").value = "";
    document.querySelector("#pc-min-order").value = "";
    document.querySelector("#pc-max-redemptions").value = "";
    document.querySelector("#pc-days").value = "";
    document.querySelector("#pc-time-start").value = "";
    document.querySelector("#pc-time-end").value = "";
    document.querySelector("#pc-duration").value = "";
    document.querySelector("#pc-categories").value = "";
    document.querySelector("#pc-new-accounts").checked = false;
    document.querySelector("#pc-active").checked = true;
    document.querySelector("#pc-form-error").textContent = "";
  };

  const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  document.querySelector("#pc-start").value = nowLocal();

  document.querySelector("#pc-add").onclick = async () => {
    const val = (id) => document.querySelector(id).value.trim();
    document.querySelector("#pc-form-error").textContent = "";
    try {
      const code = val("#pc-code");
      if (!code) throw new Error("Code is required.");
      const type = val("#pc-type");
      const value = parseInt(val("#pc-value"), 10);
      if (!Number.isFinite(value) || value < 0) throw new Error("Enter a valid value.");
      const start = val("#pc-start");
      const end = val("#pc-end");
      if (!start || !end) throw new Error("Start and end dates are required.");
      if (Date.parse(end) <= Date.parse(start)) throw new Error("End must be after start.");
      const minOrder = val("#pc-min-order") ? parseInt(val("#pc-min-order"), 10) : 0;
      const maxRed = val("#pc-max-redemptions") ? parseInt(val("#pc-max-redemptions"), 10) : null;
      const maxDisc = val("#pc-max-disc") ? parseInt(val("#pc-max-disc"), 10) : null;
      const daysRaw = val("#pc-days");
      const days = daysRaw ? daysRaw.split(",").map((d) => parseInt(d.trim(), 10)).filter((d) => d >= 1 && d <= 7) : [];
      const timeStart = val("#pc-time-start") || null;
      const timeEnd = val("#pc-time-end") || null;
      const duration = val("#pc-duration") ? parseInt(val("#pc-duration"), 10) : null;
      const catsRaw = val("#pc-categories");
      const categories = catsRaw ? catsRaw.split(",").map((c) => c.trim()).filter(Boolean) : [];
      const newAccounts = document.querySelector("#pc-new-accounts").checked;
      const isActive = document.querySelector("#pc-active").checked;

      const body = {
        code,
        discountType: type,
        discountValue: value,
        minOrderAmd: minOrder,
        maxUses: maxRed,
        maxUsesPerUser: 1,
        segment: categories.length ? categories.join(",") : "ALL",
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
        isActive,
        rule: {
          discountType: type,
          discountValue: value,
          maxDiscountAmd: maxDisc,
          validFrom: new Date(start).toISOString(),
          validUntil: new Date(end).toISOString(),
          allowedDaysOfWeek: days,
          allowedTimeStart: timeStart,
          allowedTimeEnd: timeEnd,
          minOrderPriceAmd: minOrder,
          maxRedemptions: maxRed,
          perUserLimit: 1,
          newAccountsOnly: newAccounts,
          durationDays: type === "PARTNER_COMMISSION_OVERRIDE" ? duration : null,
          applicableCategories: categories,
          isActive,
        },
      };
      await api("/admin/promos", { method: "POST", body: JSON.stringify(body) });
      reset();
      load();
    } catch (err) {
      document.querySelector("#pc-form-error").textContent = err.message || "Could not create promo code.";
    }
  };
  document.querySelector("#pc-reset").onclick = reset;
  load();
}

/* ---------- e-HDM fiscal receipt config ---------- */

async function renderEhdmConfig(root) {
  root.innerHTML = `<div class="card"><h2 style="margin-bottom:6px">e-HDM Fiscal Receipts</h2>
    <p class="muted" style="margin:0 0 12px">Electronic fiscal receipt configuration for Armenia SRC integration. Receipts are auto-generated on order completion with 4% (card) / 5% (cash) state duty.</p>
    <div id="ehdm-results" class="empty">Loading…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">e-HDM Configuration</h3>
      <div class="drawer-form">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px">
          <label>TIN (ՀՎՀՀ)<input id="ehdm-tin" class="drawer-input" placeholder="e.g. 12345678" /></label>
          <label>CRN<input id="ehdm-crn" class="drawer-input" placeholder="Civic registration number" /></label>
          <label>SRC endpoint<input id="ehdm-endpoint" class="drawer-input" placeholder="https://src.gov.am/api/receipts" /></label>
          <label>SRC username<input id="ehdm-username" class="drawer-input" placeholder="API username" /></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-top:8px">
          <label>SRC password<input id="ehdm-password" class="drawer-input" placeholder="API password" type="password" /></label>
          <label class="checkbox-label"><input type="checkbox" id="ehdm-auto-issue" /> Auto-issue on completion</label>
        </div>
        <p id="ehdm-form-error" class="error" role="alert"></p>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn primary" id="ehdm-save">Save configuration</button>
        </div>
      </div></div>`;
  const results = root.querySelector("#ehdm-results");

  const load = async () => {
    try {
      const data = await api("/admin/ehdm-config");
      const c = data.config || {};
      document.querySelector("#ehdm-tin").value = c.tin || "";
      document.querySelector("#ehdm-crn").value = c.crn || "";
      document.querySelector("#ehdm-endpoint").value = c.srcEndpoint || "";
      document.querySelector("#ehdm-username").value = c.srcUsername || "";
      document.querySelector("#ehdm-password").value = "";
      document.querySelector("#ehdm-auto-issue").checked = c.autoIssue === true;
      results.className = "";
      results.innerHTML = `<table>
        <thead><tr><th>TIN</th><th>CRN</th><th>Endpoint</th><th>Auto-issue</th><th>Updated</th></tr></thead>
        <tbody><tr>
          <td>${esc(c.tin || "—")}</td>
          <td>${esc(c.crn || "—")}</td>
          <td>${esc(c.srcEndpoint || "—")}</td>
          <td><span class="pill ${c.autoIssue ? "ok" : ""}">${c.autoIssue ? "on" : "off"}</span></td>
          <td>${c.updatedAt ? fmtDateTime(c.updatedAt) : "—"}</td>
        </tr></tbody></table>`;
    } catch (err) { results.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
  };

  document.querySelector("#ehdm-save").onclick = async () => {
    const val = (id) => document.querySelector(id).value.trim();
    document.querySelector("#ehdm-form-error").textContent = "";
    try {
      await api("/admin/ehdm-config", {
        method: "POST",
        body: JSON.stringify({
          tin: val("#ehdm-tin") || null,
          crn: val("#ehdm-crn") || null,
          srcEndpoint: val("#ehdm-endpoint") || null,
          srcUsername: val("#ehdm-username") || null,
          srcPassword: val("#ehdm-password") || null,
          autoIssue: document.querySelector("#ehdm-auto-issue").checked,
        }),
      });
      load();
    } catch (err) {
      document.querySelector("#ehdm-form-error").textContent = err.message || "Could not save configuration.";
    }
  };

  const fmtDateTime = (v) => {
    if (!v) return "—";
    return new Date(v).toLocaleString("en-US", { timeZone: "Asia/Yerevan", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  load();
}

/* ---------- Sub-fleets ---------- */

async function renderFleet(root) {
  root.innerHTML = `<div class="card"><div id="fleet-results" class="empty">Loading…</div></div>
    <div class="card"><h3 style="margin-bottom:10px">Register fleet partner</h3>
      <div class="drawer-form">
        <input id="fleet-name" class="drawer-input" placeholder="Park / fleet name" />
        <div style="display:flex;gap:8px">
          <input id="fleet-contact" class="drawer-input" placeholder="Contact name" />
          <input id="fleet-phone" class="drawer-input" placeholder="Phone" />
        </div>
        <div style="display:flex;gap:8px">
          <select id="fleet-sector" class="drawer-input" style="max-width:200px">
            <option value="MULTI_SECTOR">Multi-sector</option>
            <option value="TAXI_PARK">Taxi park</option>
            <option value="CARGO_FLEET">Cargo fleet</option>
            <option value="MOPED_AGENCY">Moped agency</option>
            <option value="RETAIL_CHAIN">Retail chain</option>
          </select>
          <input id="fleet-share" class="drawer-input" placeholder="Driver payout share % (0–50)" inputmode="numeric" style="max-width:200px" />
          <input id="fleet-agency" class="drawer-input" placeholder="Agency share % (0–30)" inputmode="numeric" style="max-width:200px" />
        </div>
        <input id="fleet-manager" class="drawer-input" placeholder="Manager email (agency portal login)" />
        <button class="btn primary" id="fleet-add">Create</button>
      </div></div>
    <div class="card"><h3 style="margin-bottom:10px">Fleet live map</h3>
      <div id="fleet-section-map" style="height:320px;border-radius:8px;overflow:hidden;background:#0d0d0f"></div>
      <div class="muted" style="margin-top:6px;font-size:11px">All online drivers · live stream</div></div>`;
  initFleetSectionMap();
  const results = root.querySelector("#fleet-results");
  const load = async () => {
    const data = await api("/admin/fleet/partners");
    const partners = data.partners || [];
    results.className = "";
    results.innerHTML = partners.length ? partners.map((p) => `
      <div class="card" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div><strong>${esc(p.name)}</strong> <span class="pill">${esc((p.sector || "MULTI_SECTOR").replaceAll("_", " ").toLowerCase())}</span>
            <span class="muted">${esc(p.contactName || "")} ${esc(p.phone || "")}</span></div>
          <div><span class="pill accent">${p.payoutSharePercent}% driver</span>
            <span class="pill accent">${p.agencySharePercent ?? 0}% agency</span>
            <span class="pill">${p._count?.assignments ?? (p.assignments || []).length} drivers</span>
            ${p.isActive === false ? '<span class="pill bad">inactive</span>' : ""}</div>
        </div>
        <table style="margin-top:10px"><thead><tr><th>Driver</th><th>Tier</th><th>Online</th><th>Since</th><th></th></tr></thead>
        <tbody>${(p.assignments || []).map((a) => `
          <tr><td>${esc(`${a.driver.user?.firstName ?? ""} ${a.driver.user?.lastName ?? ""}`.trim() || a.driver.id)}</td>
          <td>${esc(a.driver.serviceTier || "—")} / ${esc(a.driver.vehicleType || "—")}</td>
          <td>${a.driver.isOnline ? '<span class="pill ok">online</span>' : '<span class="pill">off</span>'}</td>
          <td>${fmtDate(a.assignedAt)}</td>
          <td><button class="btn small reject" data-end="${esc(a.id)}">End</button></td></tr>`).join("")
          || `<tr><td colspan="5" class="empty">No drivers assigned</td></tr>`}
        </tbody></table>
        <div class="reject-box" style="margin-top:8px">
          <input type="text" placeholder="Driver profile ID (drv_…)" data-assign />
          <button class="btn small approve" data-assign-btn="${esc(p.id)}">Assign</button>
        </div>
      </div>`).join("") : `<div class="empty">No fleet partners registered.</div>`;
    results.querySelectorAll("[data-end]").forEach((b) => {
      b.onclick = async () => {
        await api(`/admin/fleet/assignments/${b.dataset.end}/end`, { method: "POST" });
        load();
      };
    });
    results.querySelectorAll("[data-assign-btn]").forEach((b) => {
      b.onclick = async () => {
        const card = b.closest(".card");
        const driverProfileId = card.querySelector("[data-assign]").value.trim();
        if (!driverProfileId) return;
        try {
          await api(`/admin/fleet/partners/${b.dataset.assignBtn}/drivers`, {
            method: "POST", body: JSON.stringify({ driverProfileId }),
          });
          load();
        } catch (err) { alert(err.message); }
      };
    });
  };
  root.querySelector("#fleet-add").onclick = async () => {
    try {
      await api("/admin/fleet/partners", {
        method: "POST",
        body: JSON.stringify({
          name: root.querySelector("#fleet-name").value.trim(),
          sector: root.querySelector("#fleet-sector").value,
          contactName: root.querySelector("#fleet-contact").value.trim() || undefined,
          phone: root.querySelector("#fleet-phone").value.trim() || undefined,
          managerEmail: root.querySelector("#fleet-manager").value.trim() || undefined,
          payoutSharePercent: parseInt(root.querySelector("#fleet-share").value, 10) || 10,
          agencySharePercent: parseInt(root.querySelector("#fleet-agency").value, 10) || 5,
        }),
      });
      load();
    } catch (err) { alert(err.message); }
  };
  await load();
}

async function renderStaff(root) {
  let staffData;
  let statsData = { agents: [] };
  try {
    [staffData, statsData] = await Promise.all([
      api("/admin/staff"),
      api("/admin/support/agent-stats").catch(() => ({ agents: [] })),
    ]);
  } catch (e) {
    root.innerHTML = `<div class="card empty">${esc(e.message)}</div>`;
    return;
  }
  const staffList = staffData.staff || [];
  const ratingByAgent = new Map((statsData.agents || []).map((a) => [a.agentId, a]));
  const roleOptions = [
    ["SUPER_ADMIN", "Super admin"], ["OPERATIONS_MANAGER", "Operations manager"],
    ["OPERATIONS_AGENT", "Operations agent"], ["SUPERVISOR", "Supervisor"],
    ["IN_OFFICE_VERIFIER", "In-office verifier"], ["FINANCE_MANAGER", "Finance manager"],
    ["SUPPORT_AGENT", "Support agent"],
    ["OPERATIONS_DISPATCHER", "Operations dispatcher"],
    ["KYC_ONBOARDING_OFFICER", "KYC onboarding officer"],
    ["MARKETING_PROMO_MANAGER", "Marketing / promo manager"],
  ];
  const departmentOptions = [
    ["", "— No department —"],
    ...Object.entries(STAFF_DEPARTMENT_LABELS),
  ];
  root.innerHTML = `
    <h1>Staff management</h1>
    <p class="subtitle">Individual credentials per employee — no shared accounts. Every action is audited.</p>
    <div class="card"><h3>Provision staff account</h3>
      <div class="form-grid">
        <label>First name<input id="st-first" maxlength="60" required /></label>
        <label>Last name<input id="st-last" maxlength="60" required /></label>
        <label>Email<input id="st-email" type="email" maxlength="160" required /></label>
        <label>Temporary password<input id="st-pass" type="password" minlength="10" maxlength="128" required /></label>
        <label>Role<select id="st-role">${roleOptions.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        <label>Department<select id="st-dept">${departmentOptions.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        <label>Max KYC approvals / day<input id="st-lim-kyc" type="number" min="0" placeholder="∞" /></label>
        <label>Max credit / refund AMD<input id="st-lim-credit" type="number" min="0" placeholder="∞" /></label>
        <label>Max promo discount %<input id="st-lim-promo" type="number" min="0" max="100" placeholder="∞" /></label>
        <label>Max account creations / hour<input id="st-lim-acct" type="number" min="0" placeholder="∞" /></label>
        <label style="display:flex;gap:10px;align-items:center;font-size:13px">
          <span>Account-creation grants</span>
          <span style="display:flex;gap:12px">
            <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="st-perm-users" style="width:auto" /> users:create</label>
            <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="st-perm-partners" style="width:auto" /> partners:create</label>
          </span>
        </label>
      </div>
      <button class="btn btn-primary" id="st-create">Provision account</button>
      <span class="form-note" id="st-msg"></span>
    </div>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Employee</th><th>Account</th><th>Role</th><th>Department</th><th>Limits</th><th>Support rating</th><th>Status</th><th>Created</th><th></th></tr></thead>
      <tbody>${staffList.map((s) => {
        const rating = ratingByAgent.get(s.id);
        const dept = s.staffProfile?.department || "";
        const perms = s.staffProfile?.permissions || [];
        return `
        <tr>
          <td><strong>${esc(s.firstName)} ${esc(s.lastName)}</strong><br><span class="muted">${esc(s.email)}</span></td>
          <td>${esc(s.accountId)}</td>
          <td><span class="chip">${esc(s.roles[0] ?? "—")}</span></td>
          <td><select class="drawer-input" data-dept="${esc(s.id)}" style="padding:4px 8px;font-size:12px;min-width:150px">
            ${departmentOptions.map(([v, l]) => `<option value="${v}" ${v === dept ? "selected" : ""}>${l}</option>`).join("")}
          </select>
          ${perms.length ? `<br><span class="muted" style="font-size:11px">${esc(perms.join(", "))}</span>` : ""}</td>
          <td><div style="display:grid;grid-template-columns:repeat(2,minmax(90px,1fr));gap:4px">
            <input class="drawer-input" data-lim="maxDailyKycApprovals" data-uid="${esc(s.id)}" type="number" min="0" placeholder="KYC/day" value="${s.staffProfile?.maxDailyKycApprovals ?? ""}" style="padding:3px 6px;font-size:11px" />
            <input class="drawer-input" data-lim="maxRefundOrCreditAmd" data-uid="${esc(s.id)}" type="number" min="0" placeholder="Credit AMD" value="${s.staffProfile?.maxRefundOrCreditAmd ?? ""}" style="padding:3px 6px;font-size:11px" />
            <input class="drawer-input" data-lim="maxPromoDiscountPercent" data-uid="${esc(s.id)}" type="number" min="0" max="100" placeholder="Promo %" value="${s.staffProfile?.maxPromoDiscountPercent ?? ""}" style="padding:3px 6px;font-size:11px" />
            <input class="drawer-input" data-lim="maxHourlyAccountCreations" data-uid="${esc(s.id)}" type="number" min="0" placeholder="Accts/hr" value="${s.staffProfile?.maxHourlyAccountCreations ?? ""}" style="padding:3px 6px;font-size:11px" />
          </div>
          <button class="btn btn-sm btn-ghost" data-limsave="${esc(s.id)}" style="margin-top:4px">Save limits</button></td>
          <td>${rating ? `${rating.avgRating}★ · ${rating.resolvedChats} chats${rating.flagged ? ' <span class="chip chip-warn">flagged</span>' : ""}` : '<span class="muted">—</span>'}</td>
          <td>${s.suspendedAt ? '<span class="chip chip-warn">Suspended</span>' : '<span class="chip chip-ok">Active</span>'}</td>
          <td class="muted">${fmtDate(s.createdAt)}</td>
          <td><button class="btn btn-sm btn-ghost" data-susp="${esc(s.id)}" data-state="${s.suspendedAt ? "0" : "1"}">${s.suspendedAt ? "Unsuspend" : "Suspend"}</button></td>
        </tr>`;
      }).join("") || `<tr><td colspan="9" class="muted">No staff accounts</td></tr>`}
      </tbody>
    </table></div>`;

  document.getElementById("st-create").addEventListener("click", async () => {
    const msg = document.getElementById("st-msg");
    msg.textContent = "";
    try {
      const user = await api("/admin/staff", {
        method: "POST",
        body: JSON.stringify({
          firstName: document.getElementById("st-first").value.trim(),
          lastName: document.getElementById("st-last").value.trim(),
          email: document.getElementById("st-email").value.trim(),
          password: document.getElementById("st-pass").value,
          role: document.getElementById("st-role").value,
          department: document.getElementById("st-dept").value || undefined,
          maxDailyKycApprovals: document.getElementById("st-lim-kyc").value === "" ? null : Number(document.getElementById("st-lim-kyc").value),
          maxRefundOrCreditAmd: document.getElementById("st-lim-credit").value === "" ? null : Number(document.getElementById("st-lim-credit").value),
          maxPromoDiscountPercent: document.getElementById("st-lim-promo").value === "" ? null : Number(document.getElementById("st-lim-promo").value),
          maxHourlyAccountCreations: document.getElementById("st-lim-acct").value === "" ? null : Number(document.getElementById("st-lim-acct").value),
          permissions: [
            ...(document.getElementById("st-perm-users").checked ? ["users:create"] : []),
            ...(document.getElementById("st-perm-partners").checked ? ["partners:create"] : []),
          ],
        }),
      });
      msg.textContent = `Provisioned ${user.accountId}`;
      msg.className = "form-note";
      renderStaff(root);
    } catch (e) {
      msg.textContent = e.message;
      msg.className = "form-note error";
    }
  });

  root.querySelectorAll("[data-dept]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await api(`/admin/staff/${sel.dataset.dept}`, {
          method: "PATCH",
          body: JSON.stringify({
            department: sel.value || null,
          }),
        });
      } catch (e) {
        alert(e.message);
        renderStaff(root);
      }
    });
  });

  root.querySelectorAll("[data-limsave]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.dataset.limsave;
      const fields = ["maxDailyKycApprovals", "maxRefundOrCreditAmd", "maxPromoDiscountPercent", "maxHourlyAccountCreations"];
      const body = {};
      root.querySelectorAll(`input[data-lim][data-uid="${uid}"]`).forEach((inp) => {
        body[inp.dataset.lim] = inp.value === "" ? null : Number(inp.value);
      });
      if (fields.some((f) => !(f in body))) return;
      try {
        await api(`/admin/staff/${uid}`, { method: "PATCH", body: JSON.stringify(body) });
      } catch (e) {
        alert(e.message);
        renderStaff(root);
      }
    });
  });

  root.querySelectorAll("[data-susp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const suspended = btn.dataset.state === "1";
      const reason = suspended ? prompt("Suspension reason (required):") : null;
      if (suspended && !reason) return;
      try {
        await api(`/admin/staff/${btn.dataset.susp}`, {
          method: "PATCH",
          body: JSON.stringify({ suspended, suspensionReason: reason ?? undefined }),
        });
      } catch (e) {
        alert(e.message);
        return;
      }
      renderStaff(root);
    });
  });
}

async function renderRemoteConfig(root) {
  root.innerHTML = `<div class="empty">Loading remote config…</div>`;
  const canWrite = staffRoles.includes("SUPER_ADMIN") || staffRoles.includes("ADMIN");
  try {
    const { remoteConfig: rc } = await api("/admin/remote-config");
    const services = ["ride", "cargo", "moped", "food", "market", "shop"];
    const themes = ["DEFAULT", "CLASSIC", "NEW_YEAR", "HOLIDAY", "SUMMER"];
    const ambientEffects = ["NONE", "SNOW", "PETALS", "CONFETTI", "STARS", "WATER_SPARKLE"];
    const themeAssets = (rc.themeAssets && typeof rc.themeAssets === "object") ? rc.themeAssets : {};
    const svcList = Array.isArray(rc.maintenanceServices) ? rc.maintenanceServices : [];
    const allowList = Array.isArray(rc.testerAllowlist) ? rc.testerAllowlist : [];
    root.innerHTML = `
      <div class="card"><h3 style="margin-bottom:10px">App lifecycle</h3>
        <div class="form-grid">
          <label class="check"><input type="checkbox" id="rc-maintenance" ${rc.maintenanceMode ? "checked" : ""} ${canWrite ? "" : "disabled"}/> Global maintenance mode</label>
          <label class="check"><input type="checkbox" id="rc-force" ${rc.forceUpdate ? "checked" : ""} ${canWrite ? "" : "disabled"}/> Force update (block older versions)</label>
          <label>Min app version <input id="rc-minver" value="${esc(rc.minAppVersion ?? "")}" placeholder="e.g. 1.4.0" ${canWrite ? "" : "disabled"}/></label>
          <label>Latest app version <input id="rc-latestver" value="${esc(rc.latestAppVersion ?? "")}" placeholder="e.g. 1.5.0" ${canWrite ? "" : "disabled"}/></label>
          <label>iOS store URL <input id="rc-iosurl" value="${esc(rc.iosStoreUrl ?? "")}" placeholder="https://apps.apple.com/…" ${canWrite ? "" : "disabled"}/></label>
          <label>Android store URL <input id="rc-andurl" value="${esc(rc.androidStoreUrl ?? "")}" placeholder="https://play.google.com/…" ${canWrite ? "" : "disabled"}/></label>
          <label>Maintenance message <input id="rc-msg" value="${esc(rc.maintenanceMessage ?? "")}" placeholder="Shown to users during maintenance" ${canWrite ? "" : "disabled"}/></label>
        </div>
        <div style="margin-top:10px"><strong class="muted">Per-service maintenance</strong>
          <div class="chip-row" style="margin-top:6px">${services.map((s) => `
            <label class="chip"><input type="checkbox" class="rc-svc" value="${s}" ${svcList.includes(s) ? "checked" : ""} ${canWrite ? "" : "disabled"}/> ${esc(s)}</label>`).join("")}
          </div>
        </div>
        <div style="margin-top:10px"><strong class="muted">Tester allowlist</strong> <span class="muted">(emails or account IDs allowed during maintenance)</span>
          <textarea id="rc-allowlist" rows="3" style="width:100%;margin-top:6px" ${canWrite ? "" : "disabled"}>${esc(allowList.join("\n"))}</textarea>
        </div>
        ${canWrite ? `<button class="btn primary" id="rc-save" style="margin-top:12px">Save remote config</button><span id="rc-note" class="muted" style="margin-left:10px"></span>` : `<p class="muted" style="margin-top:10px">Read-only — ADMIN/SUPER_ADMIN required to edit.</p>`}
      </div>
      <div class="card"><h3 style="margin-bottom:10px">Seasonal theme engine</h3>
        <p class="muted" style="font-size:12px">Active theme: <strong>${esc(rc.effectiveSeasonalTheme || "DEFAULT")}</strong> (scheduled: ${esc(rc.seasonalTheme || "DEFAULT")}${rc.seasonalThemeStartsAt ? ` from ${esc(String(rc.seasonalThemeStartsAt).slice(0, 16).replace("T", " "))}` : ""}${rc.seasonalThemeEndsAt ? ` until ${esc(String(rc.seasonalThemeEndsAt).slice(0, 16).replace("T", " "))}` : ""}) · Ambient now: <strong>${esc(rc.effectiveAmbientEffect || "NONE")}</strong></p>
        <div class="form-grid">
          <label>Theme
            <select id="rc-theme" ${canWrite ? "" : "disabled"}>${themes.map((t) => `<option value="${t}" ${rc.seasonalTheme === t ? "selected" : ""}>${t}</option>`).join("")}</select>
          </label>
          <label>Ambient effect
            <select id="rc-ambient" ${canWrite ? "" : "disabled"}>${ambientEffects.map((a) => `<option value="${a}" ${(rc.ambientEffect || "NONE") === a ? "selected" : ""}>${a}</option>`).join("")}</select>
          </label>
          <label>Starts at <input id="rc-theme-start" type="datetime-local" value="${esc(rc.seasonalThemeStartsAt ? String(rc.seasonalThemeStartsAt).slice(0, 16) : "")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Ends at <input id="rc-theme-end" type="datetime-local" value="${esc(rc.seasonalThemeEndsAt ? String(rc.seasonalThemeEndsAt).slice(0, 16) : "")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Accent color <input id="rc-accent" type="color" value="${esc(rc.themeAccentColor || "#0066FF")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Badge color <input id="rc-badge" type="color" value="${esc(rc.themeBadgeColor || "#F59E0B")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Celebration name <input id="rc-celname" value="${esc(themeAssets.celebrationName || "")}" placeholder="e.g. New Year" ${canWrite ? "" : "disabled"}/></label>
          <label>Greeting (EN) <input id="rc-greet-en" value="${esc(themeAssets.greetingEn || "")}" placeholder="Happy New Year!" ${canWrite ? "" : "disabled"}/></label>
          <label>Greeting (HY) <input id="rc-greet-hy" value="${esc(themeAssets.greetingHy || "")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Greeting (RU) <input id="rc-greet-ru" value="${esc(themeAssets.greetingRu || "")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Greeting (FR) <input id="rc-greet-fr" value="${esc(themeAssets.greetingFr || "")}" ${canWrite ? "" : "disabled"}/></label>
          <label>Banner image URL <input id="rc-asset-banner" value="${esc(themeAssets.bannerImageUrl || "")}" placeholder="https://media.vonixride.live/…" ${canWrite ? "" : "disabled"}/></label>
          <label>Icon URL <input id="rc-asset-icon" value="${esc(themeAssets.iconUrl || "")}" placeholder="https://media.vonixride.live/…" ${canWrite ? "" : "disabled"}/></label>
        </div>
        ${canWrite ? `<button class="btn primary" id="rc-theme-save" style="margin-top:12px">Save &amp; push theme</button><span id="rc-theme-note" class="muted" style="margin-left:10px"></span>` : `<p class="muted" style="margin-top:10px">Read-only — ADMIN/SUPER_ADMIN required to push.</p>`}
      </div>`;
    const save = document.getElementById("rc-save");
    if (save) {
      save.addEventListener("click", async () => {
        const note = document.getElementById("rc-note");
        const toIso = (v) => v ? new Date(v).toISOString() : null;
        const payload = {
          maintenanceMode: document.getElementById("rc-maintenance").checked,
          forceUpdate: document.getElementById("rc-force").checked,
          minAppVersion: document.getElementById("rc-minver").value.trim() || null,
          latestAppVersion: document.getElementById("rc-latestver").value.trim() || null,
          iosStoreUrl: document.getElementById("rc-iosurl").value.trim() || null,
          androidStoreUrl: document.getElementById("rc-andurl").value.trim() || null,
          maintenanceMessage: document.getElementById("rc-msg").value.trim() || null,
          maintenanceServices: [...root.querySelectorAll(".rc-svc:checked")].map((c) => c.value),
          testerAllowlist: document.getElementById("rc-allowlist").value.split("\n").map((s) => s.trim()).filter(Boolean),
        };
        try {
          await api("/admin/remote-config", { method: "PUT", body: JSON.stringify(payload) });
          note.textContent = "Saved.";
          note.className = "muted";
        } catch (e) {
          note.textContent = e.message;
          note.className = "error";
        }
      });
    }
    // Save & Push Theme: persists theme, window, ambient effect, accent/badge and
    // celebration assets in one PUT, then busts the public theme cache so the
    // client app applies (or stops) the overlay within the ~30s poll window.
    const themeSave = document.getElementById("rc-theme-save");
    if (themeSave) {
      themeSave.addEventListener("click", async () => {
        const note = document.getElementById("rc-theme-note");
        const toIso = (v) => v ? new Date(v).toISOString() : null;
        const val = (id) => (document.getElementById(id)?.value || "").trim();
        const assets = {};
        const celName = val("rc-celname");
        const gEn = val("rc-greet-en");
        const gHy = val("rc-greet-hy");
        const gRu = val("rc-greet-ru");
        const gFr = val("rc-greet-fr");
        const banner = val("rc-asset-banner");
        const icon = val("rc-asset-icon");
        if (celName) assets.celebrationName = celName;
        if (gEn) assets.greetingEn = gEn;
        if (gHy) assets.greetingHy = gHy;
        if (gRu) assets.greetingRu = gRu;
        if (gFr) assets.greetingFr = gFr;
        if (banner) assets.bannerImageUrl = banner;
        if (icon) assets.iconUrl = icon;
        const selectedTheme = document.getElementById("rc-theme").value;
        // Picking DEFAULT/CLASSIC always means no overlay, so coerce NONE.
        const ambient = (selectedTheme === "DEFAULT" || selectedTheme === "CLASSIC")
          ? "NONE"
          : document.getElementById("rc-ambient").value;
        const payload = {
          seasonalTheme: selectedTheme,
          seasonalThemeStartsAt: toIso(document.getElementById("rc-theme-start").value),
          seasonalThemeEndsAt: toIso(document.getElementById("rc-theme-end").value),
          ambientEffect: ambient,
          themeAccentColor: val("rc-accent") || null,
          themeBadgeColor: val("rc-badge") || null,
          themeAssets: Object.keys(assets).length ? assets : null,
        };
        themeSave.disabled = true;
        note.textContent = "Pushing…";
        note.className = "muted";
        try {
          const result = await api("/admin/remote-config", { method: "PUT", body: JSON.stringify(payload) });
          const eff = result?.remoteConfig?.effectiveSeasonalTheme || "DEFAULT";
          const effAmbient = result?.remoteConfig?.effectiveAmbientEffect || "NONE";
          note.textContent = `Pushed. Active theme ${eff} · ambient ${effAmbient}.`;
          note.className = "muted";
        } catch (e) {
          note.textContent = e.message;
          note.className = "error";
        } finally {
          themeSave.disabled = false;
        }
      });
    }
  } catch (err) {
    root.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

async function renderAuditLog(root) {
  root.innerHTML = `
    <div class="card"><div class="form-grid" style="grid-template-columns:1fr 1fr auto">
      <input id="al-action" placeholder="Filter by action (e.g. partner.freeze)"/>
      <input id="al-actor" placeholder="Filter by actor ID"/>
      <button class="btn ghost" id="al-load">Load</button>
    </div></div>
    <div class="card"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>IP</th></tr></thead><tbody id="al-body"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div>`;
  const load = async () => {
    const params = new URLSearchParams({ limit: "100" });
    const action = document.getElementById("al-action").value.trim();
    const actor = document.getElementById("al-actor").value.trim();
    if (action) params.set("action", action);
    if (actor) params.set("actorId", actor);
    try {
      const { entries } = await api(`/admin/audit-log?${params}`);
      document.getElementById("al-body").innerHTML = entries.length ? entries.map((e) => `
        <tr><td class="muted">${esc(String(e.createdAt).slice(0, 19).replace("T", " "))}</td>
        <td>${esc(e.actorEmail || e.actorId || "—")}</td>
        <td><code>${esc(e.action)}</code></td>
        <td class="muted">${esc([e.entityType, e.entityId].filter(Boolean).join(" / ") || "—")}</td>
        <td class="muted">${esc(e.ip || "—")}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty">No audit entries yet.</td></tr>`;
    } catch (err) {
      document.getElementById("al-body").innerHTML = `<tr><td colspan="5" class="empty">${esc(err.message)}</td></tr>`;
    }
  };
  document.getElementById("al-load").addEventListener("click", load);
  await load();
}

/* ================= Celebrations ================= */
async function renderCelebrations(root) {
  root.innerHTML = `<div class="empty">Loading celebrations…</div>`;
  const canWrite = staffRoles.includes("SUPER_ADMIN") || staffRoles.includes("ADMIN") || staffRoles.includes("MARKETING_MANAGER");
  try {
    const { celebrations } = await api("/admin/celebrations");
    const now = Date.now();
    const active = celebrations.filter((c) => c.isActive && new Date(c.startsAt) <= now && new Date(c.endsAt) >= now);
    root.innerHTML = `
      ${active.length ? `<div class="card bento bento-highlight"><h3>● Live now</h3><p>${active.map((c) => `<strong>${esc(c.name)}</strong> <span class="tag">${esc(c.particleStyle || "confetti")}</span>`).join(" · ")}</p></div>` : ""}
      <div class="card"><h3 style="margin-bottom:10px">Holiday calendar</h3>
        <table><thead><tr><th>Campaign</th><th>Window</th><th>Style</th><th>Priority</th><th>Status</th><th></th></tr></thead><tbody>
        ${celebrations.map((c) => {
          const live = c.isActive && new Date(c.startsAt) <= now && new Date(c.endsAt) >= now;
          return `<tr>
            <td><strong>${esc(c.name)}</strong><br/><span class="muted" style="font-size:11px">${esc(c.key)}</span></td>
            <td class="muted">${esc(String(c.startsAt).slice(0, 10))} → ${esc(String(c.endsAt).slice(0, 10))}${c.recursAnnually ? " ↻" : ""}</td>
            <td><span class="tag">${esc(c.particleStyle || "—")}</span></td>
            <td>${c.priority}</td>
            <td><span class="pill ${live ? "ok" : c.isActive ? "" : "bad"}">${live ? "LIVE" : c.isActive ? "scheduled" : "off"}</span></td>
            <td class="row-actions">
              ${canWrite ? `<button class="btn small ghost cel-toggle" data-key="${esc(c.key)}" data-active="${c.isActive ? 0 : 1}">${c.isActive ? "Disable" : "Enable"}</button>
              <button class="btn small ghost cel-edit" data-key="${esc(c.key)}">Edit</button>
              <button class="btn small reject cel-del" data-key="${esc(c.key)}">✕</button>` : ""}
            </td></tr>`;
        }).join("")}
        </tbody></table></div>
      ${canWrite ? `<div class="card"><h3 style="margin-bottom:10px">Custom campaign</h3>
        <div class="form-grid">
          <label>Key <input id="cel-key" placeholder="E.G. SUMMER_2026"/></label>
          <label>Name <input id="cel-name" placeholder="Summer Festival"/></label>
          <label>Starts <input id="cel-start" type="datetime-local"/></label>
          <label>Ends <input id="cel-end" type="datetime-local"/></label>
          <label>Style <select id="cel-style"><option value="">—</option>${["snow","petals","sparkles","confetti","water"].map((s) => `<option>${s}</option>`).join("")}</select></label>
          <label>Priority <input id="cel-priority" type="number" value="0" min="0" max="100"/></label>
        </div>
        <button class="btn primary" id="cel-create" style="margin-top:12px;max-width:220px">Create campaign</button>
        <span id="cel-note" class="muted" style="margin-left:10px"></span></div>` : ""}`;
    root.querySelectorAll(".cel-toggle").forEach((b) => b.addEventListener("click", async () => {
      await api(`/admin/celebrations/${b.dataset.key}`, { method: "PATCH", body: JSON.stringify({ isActive: b.dataset.active === "1" }) });
      renderCelebrations(root);
    }));
    root.querySelectorAll(".cel-del").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`Delete ${b.dataset.key}?`)) return;
      await api(`/admin/celebrations/${b.dataset.key}`, { method: "DELETE" });
      renderCelebrations(root);
    }));
    const create = document.getElementById("cel-create");
    if (create) create.addEventListener("click", async () => {
      const note = document.getElementById("cel-note");
      try {
        await api("/admin/celebrations", { method: "POST", body: JSON.stringify({
          key: document.getElementById("cel-key").value.trim().toUpperCase(),
          name: document.getElementById("cel-name").value.trim(),
          startsAt: new Date(document.getElementById("cel-start").value).toISOString(),
          endsAt: new Date(document.getElementById("cel-end").value).toISOString(),
          particleStyle: document.getElementById("cel-style").value || null,
          priority: Number(document.getElementById("cel-priority").value) || 0,
        }) });
        note.textContent = "Created.";
        renderCelebrations(root);
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
    root.querySelectorAll(".cel-edit").forEach((b) => b.addEventListener("click", () => {
      const c = celebrations.find((x) => x.key === b.dataset.key);
      if (!c) return;
      const start = prompt("Starts (YYYY-MM-DDTHH:mm)", String(c.startsAt).slice(0, 16));
      const end = prompt("Ends (YYYY-MM-DDTHH:mm)", String(c.endsAt).slice(0, 16));
      if (!start || !end) return;
      api(`/admin/celebrations/${c.key}`, { method: "PATCH", body: JSON.stringify({ startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() }) }).then(() => renderCelebrations(root));
    }));
  } catch (err) {
    root.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

/* ================= Offices ================= */
/* ================= Cube Offices & Matrix Org ================= */
const DEPT_OF_ROLE = [
  [/FINANCE|ACCOUNT/i, "Finance & Accounting"],
  [/KYC|VERIF/i, "KYC & Compliance"],
  [/SUPPORT|DISPUTE/i, "Support & Disputes"],
  [/HR|OFFICE_MANAGER|STAFF/i, "HR & People"],
  [/ENGINEER|SYSTEM|SRE|SECURITY/i, "Engineering & Security"],
  [/MARKETING|GROWTH|PROMO/i, "Growth & Marketing"],
];
function workerDepartment(w) {
  if (w.department) return w.department;
  const roles = (w.user?.roles || []).join(" ");
  for (const [re, name] of DEPT_OF_ROLE) if (re.test(roles)) return name;
  return "Operations & Fleet";
}
function workerInitials(w) {
  const n = `${w.user?.firstName || ""} ${w.user?.lastName || ""}`.trim();
  return n ? n.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase() : "·";
}
function renderOrgMatrix(workers, offices, root) {
  const active = workers.filter((w) => w.employmentStatus === "ACTIVE");
  const ceo = active.filter((w) => (w.user?.roles || []).includes("SUPER_ADMIN") || (w.user?.roles || []).includes("ADMIN"));
  const deptCube = (name, members) => `
    <div class="cube-dept">
      <div class="cube-dept-title">${esc(name)}</div>
      <div class="cube-members">
        ${members.map((w) => `
          <button class="cube-member ${w.employmentStatus !== "ACTIVE" ? "suspended" : ""}" data-worker="${esc(w.userId)}" title="${esc([w.user?.firstName, w.user?.lastName].filter(Boolean).join(" ") || w.user?.email || "")}">
            <span class="cube-avatar">${esc(workerInitials(w))}</span>
            <span class="cube-name">${esc([w.user?.firstName, w.user?.lastName].filter(Boolean)[0] || w.user?.email?.split("@")[0] || "Worker")}</span>
            <span class="cube-dot ${w.lastLoginAt && Date.now() - new Date(w.lastLoginAt).getTime() < 30 * 60e3 ? "on" : "off"}"></span>
            <span class="cube-badge">${esc((w.user?.roles || [])[0] || "STAFF")}</span>
          </button>`).join("")}
      </div>
    </div>`;
  const officeBlock = (office) => {
    const members = active.filter((w) => w.officeId === office.id);
    const byDept = new Map();
    for (const w of members) {
      const d = workerDepartment(w);
      byDept.set(d, [...(byDept.get(d) ?? []), w]);
    }
    const suspended = workers.filter((w) => w.employmentStatus !== "ACTIVE" && w.officeId === office.id);
    return `
      <div class="cube-office">
        <div class="cube-office-head"><span class="cube-office-name">${esc(office.name)}</span><span class="muted">${members.length} staff</span></div>
        <div class="cube-depts">${[...byDept.entries()].map(([d, m]) => deptCube(d, m)).join("") || `<div class="muted" style="padding:8px">No staff assigned</div>`}</div>
        ${suspended.length ? `<div class="cube-dept" style="opacity:.6"><div class="cube-dept-title">Suspended</div><div class="cube-members">${suspended.map((w) => `
          <button class="cube-member suspended" data-worker="${esc(w.userId)}"><span class="cube-avatar">${esc(workerInitials(w))}</span><span class="cube-name">${esc(w.user?.firstName || "?")}</span></button>`).join("")}</div></div>` : ""}
      </div>`;
  };
  const unassigned = active.filter((w) => !w.officeId);
  return `
    <div class="card" style="margin-bottom:16px">
      <h3 style="margin-bottom:4px">Organization matrix</h3>
      <p class="muted" style="font-size:12px;margin-bottom:12px">Click any worker to open the executive profile.</p>
      <div class="org-matrix">
        <div class="org-ceo">
          <div class="cube-ceo-label">EXECUTIVE</div>
          <div class="cube-ceo-row">${ceo.map((w) => `
            <button class="cube-member ceo" data-worker="${esc(w.userId)}">
              <span class="cube-avatar ceo">${esc(workerInitials(w))}</span>
              <span class="cube-name">${esc([w.user?.firstName, w.user?.lastName].filter(Boolean).join(" ") || "CEO")}</span>
              <span class="cube-badge">${esc((w.user?.roles || []).join(" · "))}</span>
            </button>`).join("") || `<span class="muted">No executive staff</span>`}</div>
        </div>
        <div class="org-connector"></div>
        <div class="org-offices">${offices.map(officeBlock).join("")}
          ${unassigned.length ? `<div class="cube-office"><div class="cube-office-head"><span class="cube-office-name">Unassigned</span><span class="muted">${unassigned.length}</span></div><div class="cube-depts">${deptCube("General", unassigned)}</div></div>` : ""}
        </div>
      </div>
    </div>`;
}
async function openWorkerDrawer(userId) {
  let overlay = document.getElementById("worker-drawer");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "worker-drawer";
    overlay.className = "drawer-overlay";
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  overlay.innerHTML = `<div class="drawer" style="max-width:520px"><div class="empty">Loading worker…</div></div>`;
  overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add("hidden"); };
  try {
    const d = await api(`/admin/workers/${userId}/detail`);
    const w = d.worker;
    const u = w.user;
    overlay.querySelector(".drawer").innerHTML = `
      <h3 style="margin-bottom:12px">${esc([u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "Worker")}</h3>
      <div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">
        <div style="width:56px;height:56px;border-radius:50%;background:#1f6feb;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:20px">${esc(workerInitials(w))}</div>
        <div>
          <div>${(u.roles || []).map((r) => `<span class="tag">${esc(r)}</span>`).join(" ")}</div>
          <div class="muted" style="font-size:12px;margin-top:4px">${esc(w.jobTitle || "—")} · ${esc(w.department || workerDepartment(w))} · ${esc(w.office?.name || "No office")}</div>
          <div class="muted" style="font-size:12px">${esc(u.email || "")} ${u.accountId ? "· " + esc(u.accountId) : ""}</div>
        </div>
      </div>
      <table style="margin-bottom:12px"><tbody>
        <tr><td class="muted">Status</td><td><span class="pill ${w.employmentStatus === "ACTIVE" && !u.suspendedAt ? "ok" : "bad"}">${u.suspendedAt ? "SUSPENDED (account)" : esc(w.employmentStatus)}</span></td></tr>
        <tr><td class="muted">Reports to</td><td>${esc(d.reportingManager?.name || "—")}${d.reportingManager?.jobTitle ? ` <span class="muted">(${esc(d.reportingManager.jobTitle)})</span>` : ""}</td></tr>
        <tr><td class="muted">Last login</td><td>${w.lastLoginAt ? esc(String(w.lastLoginAt).slice(0, 16).replace("T", " ")) : "—"} <span class="muted">${esc(w.lastLoginIp || "")}</span></td></tr>
        <tr><td class="muted">Open tickets</td><td>${d.openTickets}</td></tr>
        <tr><td class="muted">2FA</td><td><span class="pill ${w.totpEnabled ? "ok" : "warn"}">${w.totpEnabled ? "ON" : "off"}</span></td></tr>
        <tr><td class="muted">Permissions</td><td>${(w.permissions || []).map((p) => `<span class="tag">${esc(p)}</span>`).join(" ") || `<span class="muted">role-derived</span>`}</td></tr>
        ${w.allowedCidrs?.length ? `<tr><td class="muted">IP allowlist</td><td>${w.allowedCidrs.map((c) => `<span class="tag">${esc(c)}</span>`).join(" ")}</td></tr>` : ""}
      </tbody></table>
      <h4 style="margin:10px 0 6px">Recent actions</h4>
      <div style="max-height:220px;overflow-y:auto">
        ${(d.recentActions || []).map((a) => `
          <div style="font-size:12px;padding:4px 0;border-bottom:1px solid #222">
            <span class="muted">${esc(String(a.createdAt).slice(0, 16).replace("T", " "))}</span>
            <b>${esc(a.action)}</b> <span class="muted">${esc(a.entityType || "")} ${esc((a.entityId || "").slice(0, 12))}</span>
          </div>`).join("") || `<div class="muted">No audited actions yet.</div>`}
      </div>`;
  } catch (e) {
    overlay.querySelector(".drawer").innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

async function renderOffices(root) {
  root.innerHTML = `<div class="empty">Loading offices…</div>`;
  const canWrite = staffRoles.some((r) => ["SUPER_ADMIN","ADMIN","OFFICE_MANAGER","OPERATIONS_MANAGER"].includes(r));
  try {
    const [{ offices }, { workers }] = await Promise.all([
      api("/admin/offices"), api("/admin/workers"),
    ]);
    root.innerHTML = renderOrgMatrix(workers || [], offices || [], root) + `
      <div class="bento-grid">${offices.map((o) => `
        <div class="card bento"><h3>${esc(o.name)}</h3>
          <p class="muted" style="font-size:13px;margin:6px 0">${esc([o.city, o.district].filter(Boolean).join(" · ") || "—")} · ${o._count.staff} staff</p>
          <p class="muted" style="font-size:12px">${esc(o.workingHours || "Hours not set")}</p>
          <p class="muted" style="font-size:11px;margin-top:6px">${(o.allowedCidrs||[]).length ? o.allowedCidrs.map((c)=>`<span class="tag">${esc(c)}</span>`).join(" ") : "No IP restriction"}</p>
          ${canWrite ? `<div class="row-actions" style="margin-top:10px">
            <button class="btn small ghost off-edit" data-id="${o.id}">Edit</button>
            <button class="btn small ghost off-toggle" data-id="${o.id}" data-active="${o.isActive?0:1}">${o.isActive?"Disable":"Enable"}</button>
          </div>` : ""}
        </div>`).join("")}
      </div>
      ${canWrite ? `<div class="card"><h3 style="margin-bottom:10px">New office</h3>
        <div class="form-grid">
          <label>Name <input id="off-name" placeholder="Office name"/></label>
          <label>City <input id="off-city" placeholder="City or region"/></label>
          <label>District <input id="off-district" placeholder="Kentron"/></label>
          <label>Address <input id="off-address"/></label>
          <label>Working hours <input id="off-hours" placeholder="09:00–19:00"/></label>
          <label>Allowed CIDRs <input id="off-cidrs" placeholder="10.0.0.0/24, 192.168.1.10"/></label>
        </div>
        <button class="btn primary" id="off-create" style="margin-top:12px;max-width:220px">Create office</button>
        <span id="off-note" class="muted" style="margin-left:10px"></span></div>` : ""}`;
    const create = document.getElementById("off-create");
    if (create) create.addEventListener("click", async () => {
      const note = document.getElementById("off-note");
      try {
        await api("/admin/offices", { method: "POST", body: JSON.stringify({
          name: document.getElementById("off-name").value.trim(),
          city: document.getElementById("off-city").value.trim() || null,
          district: document.getElementById("off-district").value.trim() || null,
          address: document.getElementById("off-address").value.trim() || null,
          workingHours: document.getElementById("off-hours").value.trim() || null,
          allowedCidrs: document.getElementById("off-cidrs").value.split(",").map((s)=>s.trim()).filter(Boolean),
        }) });
        note.textContent = "Created."; renderOffices(root);
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
    root.querySelectorAll(".off-toggle").forEach((b) => b.addEventListener("click", async () => {
      await api(`/admin/offices/${b.dataset.id}`, { method: "PATCH", body: JSON.stringify({ isActive: b.dataset.active === "1" }) });
      renderOffices(root);
    }));
    root.querySelectorAll(".off-edit").forEach((b) => b.addEventListener("click", () => {
      const o = offices.find((x) => x.id === b.dataset.id); if (!o) return;
      const cidrs = prompt("Allowed CIDRs (comma-separated, empty = unrestricted)", (o.allowedCidrs||[]).join(", "));
      if (cidrs === null) return;
      api(`/admin/offices/${o.id}`, { method: "PATCH", body: JSON.stringify({ allowedCidrs: cidrs.split(",").map((s)=>s.trim()).filter(Boolean) }) }).then(() => renderOffices(root));
    }));
    root.querySelectorAll("[data-worker]").forEach((b) => b.addEventListener("click", () => openWorkerDrawer(b.dataset.worker)));
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

/* ================= Workers ================= */
async function renderWorkers(root) {
  root.innerHTML = `<div class="empty">Loading workers…</div>`;
  const canWrite = staffRoles.some((r) => ["SUPER_ADMIN","ADMIN","OFFICE_MANAGER","OPERATIONS_MANAGER"].includes(r));
  try {
    const [{ workers }, { offices }] = await Promise.all([
      api("/admin/workers"), api("/admin/offices"),
    ]);
    root.innerHTML = `
      <div class="card"><table><thead><tr><th>Worker</th><th>Roles</th><th>Office</th><th>2FA</th><th>Status</th><th>Last login</th><th></th></tr></thead><tbody>
      ${workers.map((w) => `
        <tr><td><strong>${esc([w.user.firstName, w.user.lastName].filter(Boolean).join(" ") || w.user.email || w.userId)}</strong><br/><span class="muted" style="font-size:11px">${esc(w.user.email || "")} ${w.employeeCode ? "· "+esc(w.employeeCode) : ""}</span></td>
        <td>${(w.user.roles||[]).map((r)=>`<span class="tag">${esc(r)}</span>`).join(" ")}</td>
        <td>${esc(w.office?.name || "—")}</td>
        <td><span class="pill ${w.totpEnabled ? "ok" : "warn"}">${w.totpEnabled ? "ON" : "off"}</span></td>
        <td><span class="pill ${w.employmentStatus === "ACTIVE" ? "ok" : "bad"}">${esc(w.employmentStatus)}</span></td>
        <td class="muted">${w.lastLoginAt ? esc(String(w.lastLoginAt).slice(0,16).replace("T"," ")) : "—"}<br/><span style="font-size:10px">${esc(w.lastLoginIp || "")}</span></td>
        <td class="row-actions">
          ${canWrite ? `<button class="btn small ghost wk-office" data-id="${w.userId}">Office</button>
          <button class="btn small ghost wk-2fa" data-id="${w.userId}" data-enabled="${w.totpEnabled?1:0}">${w.totpEnabled ? "2FA" : "Enable 2FA"}</button>
          <button class="btn small ghost wk-status" data-id="${w.userId}" data-status="${w.employmentStatus}">${w.employmentStatus === "ACTIVE" ? "Suspend" : "Activate"}</button>` : ""}
        </td></tr>`).join("")}
      </tbody></table></div>`;
    root.querySelectorAll(".wk-office").forEach((b) => b.addEventListener("click", () => {
      const w = workers.find((x) => x.userId === b.dataset.id); if (!w) return;
      const opts = offices.map((o) => `${o.id} — ${o.name}`).join("\n");
      const pick = prompt(`Assign office (enter ID or empty to unassign):\n${opts}`, w.officeId || "");
      if (pick === null) return;
      api(`/admin/workers/${w.userId}`, { method: "PATCH", body: JSON.stringify({ officeId: pick.trim() || null }) }).then(() => renderWorkers(root));
    }));
    root.querySelectorAll(".wk-status").forEach((b) => b.addEventListener("click", () => {
      const w = workers.find((x) => x.userId === b.dataset.id); if (!w) return;
      const next = w.employmentStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
      api(`/admin/workers/${w.userId}`, { method: "PATCH", body: JSON.stringify({ employmentStatus: next }) }).then(() => renderWorkers(root));
    }));
    root.querySelectorAll(".wk-2fa").forEach((b) => b.addEventListener("click", async () => {
      const w = workers.find((x) => x.userId === b.dataset.id); if (!w) return;
      if (w.totpEnabled) {
        const code = prompt("Enter current 6-digit code to disable 2FA:");
        if (!code) return;
        try { await api(`/admin/workers/${w.userId}/2fa/disable`, { method: "POST", body: JSON.stringify({ code: code.trim() }) }); } catch (e) { alert(e.message); }
        renderWorkers(root); return;
      }
      try {
        const setup = await api(`/admin/workers/${w.userId}/2fa/setup`, { method: "POST", body: "{}" });
        alert(`2FA setup for ${w.user.email || w.userId}\n\nSecret: ${setup.secret}\n\nAdd this to the worker's authenticator app, then confirm with a 6-digit code.`);
        const code = prompt("Enter the 6-digit code to confirm:");
        if (!code) return;
        await api(`/admin/workers/${w.userId}/2fa/confirm`, { method: "POST", body: JSON.stringify({ code: code.trim() }) });
        renderWorkers(root);
      } catch (e) { alert(e.message); }
    }));
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

/* ================= Announcements ================= */
const ANN_PLACEMENTS = ["HOME_HEADER","HOME_BOTTOM","FOOD_HEADER","MARKET_HEADER","SHOPS_HEADER","PHARMACY_HEADER","BEAUTY_HEADER","RIDE_HEADER","MOPED_HEADER","CARGO_HEADER","DELIVERY_HEADER","POPUP","SPONSORED_TOP_RESULT","POPUP_MODAL","MAIN_HOME_BANNER","SERVICE_OPENING_HEADER","VERTICAL_PROMO_STRIP"];
const ANN_PLACEMENT_LABELS = { HOME_HEADER: "Main Home Header", HOME_BOTTOM: "Main Home Bottom", FOOD_HEADER: "Food Header", MARKET_HEADER: "Market Header", SHOPS_HEADER: "Shops Header", PHARMACY_HEADER: "Pharmacy Header", BEAUTY_HEADER: "Beauty Header", RIDE_HEADER: "Ride (Car)", MOPED_HEADER: "Moped / Moto", CARGO_HEADER: "Cargo", DELIVERY_HEADER: "Delivery (Courier)", POPUP: "Popup", SPONSORED_TOP_RESULT: "Sponsored #1 Merchant", POPUP_MODAL: "Popup modal (legacy)", MAIN_HOME_BANNER: "Main home banner (legacy)", SERVICE_OPENING_HEADER: "Service opening header (legacy)", VERTICAL_PROMO_STRIP: "Vertical promo strip (legacy)" };
const ANN_SERVICES = ["ALL","RIDE","MOPED","CARGO","DELIVERY","RESTAURANT","GROCERY","PHARMACY","SHOP","BEAUTY"];
const ANN_SERVICE_LABELS = { ALL: "All", RIDE: "Ride", MOPED: "Moped", CARGO: "Cargo", DELIVERY: "Delivery", RESTAURANT: "Restaurant", GROCERY: "Grocery / Market", PHARMACY: "Pharmacy", SHOP: "Shop", BEAUTY: "Beauty" };

async function uploadGeneratedPromoArtwork(dataUrl) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("Generated promo artwork could not be rendered."));
    image.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Promo artwork rendering is unavailable in this browser.");
  const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Generated promo artwork could not be encoded."));
    }, "image/png");
  });
  const formData = new FormData();
  formData.append("image", blob, "vonix-promo.png");
  const uploaded = await api("/ops/promotions/upload-image", {
    method: "POST",
    body: formData,
  });
  if (typeof uploaded.imageUrl !== "string" || !uploaded.imageUrl.startsWith("https://")) {
    throw new Error("Promo artwork upload did not return a valid public image URL.");
  }
  return uploaded.imageUrl;
}

async function loadMerchantOptions() {
  const { merchants } = await api("/admin/promotions/merchants");
  return Array.isArray(merchants) ? merchants.filter((merchant) => merchant.id) : [];
}

async function renderAnnouncements(root) {
  root.innerHTML = `<div class="empty">Loading announcements…</div>`;
  const canWrite = staffRoles.some((r) => ["SUPER_ADMIN","ADMIN","MARKETING_MANAGER","MARKETING_PROMO_MANAGER","OPERATIONS_MANAGER"].includes(r));
  let editingAnnouncementId = null;
  try {
    const [{ announcements }, merchants] = await Promise.all([api("/admin/announcements"), loadMerchantOptions()]);
    const merchantOpts = `<option value="">— none —</option>${merchants.map((m) => `<option value="${esc(m.id)}">${esc(m.businessName || m.name || m.id)}</option>`).join("")}`;
    root.innerHTML = `
      ${canWrite ? `<div class="card"><h3 style="margin-bottom:10px">✨ AI Design &amp; Copy Generator ($0)</h3>
        <div class="form-grid">
          <label style="grid-column:1/-1">Promo idea <input id="ai-prompt" placeholder="e.g. 20% off first food order this weekend"/></label>
          <label>Placement <select id="ai-placement">${ANN_PLACEMENTS.map((p)=>`<option value="${p}">${ANN_PLACEMENT_LABELS[p]}</option>`).join("")}</select></label>
          <label>Target service <select id="ai-service">${ANN_SERVICES.map((s)=>`<option value="${s}">${ANN_SERVICE_LABELS[s]}</option>`).join("")}</select></label>
          <label>Merchant <select id="ai-merchant">${merchantOpts}</select></label>
          <label>Discount hint <input id="ai-discount" placeholder="20% off, free delivery…"/></label>
        </div>
        <button class="btn primary" id="ai-generate" style="margin-top:10px">Generate</button>
        <div id="ai-result" style="margin-top:12px"></div>
      </div>` : ""}
      <div class="card"><table><thead><tr><th>Campaign</th><th>Placement</th><th>Merchant</th><th>Schedule</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Orders</th><th>Status</th><th></th></tr></thead><tbody>
      ${announcements.map((a) => {
        const ctr = a.impressions > 0 ? ((a.clicks / a.impressions) * 100).toFixed(1) + "%" : "—";
        const placement = a.placement || (a.type === "POPUP" ? "POPUP" : a.type === "BANNER" ? "HOME_HEADER" : null);
        return `<tr><td><strong>${esc(a.titleEn)}</strong><br/><span class="muted" style="font-size:11px">${esc((a.bodyEn||"").slice(0,80))}</span></td>
        <td><span class="tag">${esc(ANN_PLACEMENT_LABELS[placement] || placement || a.type)}</span><br/><span class="muted">${esc(ANN_SERVICE_LABELS[a.service || "ALL"] || "All")}</span></td>
        <td class="muted">${esc(a.merchant?.businessName || "—")}</td>
        <td class="muted">${esc(String(a.startsAt).slice(0,10))}${a.endsAt ? " → "+esc(String(a.endsAt).slice(0,10)) : " → open"}</td>
        <td>👁 ${a.impressions ?? 0}</td>
        <td>⤴ ${a.clicks ?? 0}</td>
        <td>${ctr}</td>
        <td>${a.attributedOrdersCount ?? 0}</td>
        <td><span class="pill ${a.isActive ? "ok" : "bad"}">${a.isActive ? "live" : "paused"}</span></td>
        <td class="row-actions">${canWrite ? `<button class="btn small ghost an-edit" data-id="${esc(a.id)}">Edit</button><button class="btn small ghost an-toggle" data-id="${esc(a.id)}" data-active="${a.isActive?0:1}">${a.isActive ? "Pause" : "Enable"}</button><button class="btn small reject an-delete" data-id="${esc(a.id)}">Delete</button>` : ""}</td></tr>`;
      }).join("")}
      </tbody></table></div>
      ${canWrite ? `<div class="card"><h3 style="margin-bottom:10px">New campaign</h3>
        <div class="form-grid">
          <label>Type <select id="an-type"><option>POPUP</option><option>BANNER</option><option>PUSH</option></select></label>
          <label>Placement <select id="an-placement-field">${ANN_PLACEMENTS.map((p)=>`<option value="${p}">${ANN_PLACEMENT_LABELS[p]}</option>`).join("")}</select></label>
          <label>Target service <select id="an-service">${ANN_SERVICES.map((s)=>`<option value="${s}">${ANN_SERVICE_LABELS[s]}</option>`).join("")}</select></label>
          <label>Priority <input id="an-priority" type="number" value="10"/></label>
          <label>Merchant <select id="an-merchant">${merchantOpts}</select></label>
          <label>Segment <select id="an-segment">${["ALL","NEW_USERS","INACTIVE_14D","RIDERS","FOOD_CUSTOMERS"].map((s)=>`<option>${s}</option>`).join("")}</select></label>
          <label>Title (EN) <input id="an-title" class="ai-creative-input"/></label>
          <label>Title (RU) <input id="an-title-ru" class="ai-creative-input"/></label>
          <label>Title (HY) <input id="an-title-hy" class="ai-creative-input"/></label>
          <label>Title (FR) <input id="an-title-fr" class="ai-creative-input"/></label>
          <label>Body (EN) <input id="an-body" class="ai-creative-input"/></label>
          <label>Body (RU) <input id="an-body-ru" class="ai-creative-input"/></label>
          <label>Body (HY) <input id="an-body-hy" class="ai-creative-input"/></label>
          <label>Body (FR) <input id="an-body-fr" class="ai-creative-input"/></label>
          <label>Banner image URL <input id="an-banner" placeholder="https://… or generated artwork"/></label>
          <label>Upload Banner Image from Device <input id="an-upload" type="file" accept="image/png,image/jpeg,image/webp"/></label>
          <div id="an-banner-preview" style="grid-column:1/-1"></div>
          <label>Starts <input id="an-start" type="datetime-local"/></label>
          <label>Ends <input id="an-end" type="datetime-local"/></label>
          <label>Frequency cap <input id="an-cap" type="number" value="3" min="1" max="100"/></label>
          <label>CTA label <input id="an-cta-label" class="ai-creative-input"/></label>
          <label>CTA route <input id="an-route" class="ai-creative-input" placeholder="/(tabs) or /merchant/slug"/></label>
        </div>
        <button class="btn primary" id="an-create" style="margin-top:12px;max-width:280px">Publish</button>
        <span id="an-note" class="muted" style="margin-left:10px"></span></div>` : ""}`;
    const announcementUpload = document.getElementById("an-upload");
    announcementUpload?.addEventListener("change", async () => {
      const file = announcementUpload.files?.[0];
      if (!file) return;
      const preview = document.getElementById("an-banner-preview");
      const note = document.getElementById("an-note");
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        note.textContent = "Choose a PNG, JPEG, or WebP image.";
        note.className = "error";
        announcementUpload.value = "";
        return;
      }
      // Validate pixel dimensions before upload so a tiny or non-banner asset
      // never becomes a blurry promo card. Banners should be at least
      // 600×300 px; the exact size is echoed back as "WIDTH × HEIGHT px".
      const dimensions = await readImageDimensions(file).catch(() => null);
      if (!dimensions) {
        note.textContent = "Could not read the image dimensions. Choose a valid PNG/JPEG/WebP file.";
        note.className = "error";
        announcementUpload.value = "";
        return;
      }
      if (dimensions.width < 600 || dimensions.height < 300) {
        note.textContent = `Image is ${dimensions.width} × ${dimensions.height} px — banners must be at least 600 × 300 px.`;
        note.className = "error";
        announcementUpload.value = "";
        return;
      }
      note.textContent = `Uploading ${dimensions.width} × ${dimensions.height} px…`;
      note.className = "muted";
      announcementUpload.disabled = true;
      try {
        const formData = new FormData();
        formData.append("image", file);
        const uploaded = await api("/ops/promotions/upload-image", {
          method: "POST",
          body: formData,
        });
        document.getElementById("an-banner").value = uploaded.imageUrl;
        preview.innerHTML = `<img src="${esc(uploaded.imageUrl)}" alt="Uploaded banner preview" style="max-width:100%;max-height:220px;border-radius:12px;object-fit:cover"/>`;
        note.textContent = `Image uploaded and verified · ${dimensions.width} × ${dimensions.height} px.`;
      } catch (error) {
        note.textContent = error.message || "Image upload failed.";
        note.className = "error";
      } finally {
        announcementUpload.disabled = false;
      }
    });
    const gen = document.getElementById("ai-generate");
    if (gen) gen.addEventListener("click", async () => {
      const box = document.getElementById("ai-result");
      box.innerHTML = `<span class="muted">Generating…</span>`;
      try {
        const data = await api("/admin/announcements/ai-generate", { method: "POST", body: JSON.stringify({
          prompt: document.getElementById("ai-prompt").value,
          placement: document.getElementById("ai-placement").value,
          service: document.getElementById("ai-service").value,
          merchantId: document.getElementById("ai-merchant").value || undefined,
          discountHint: document.getElementById("ai-discount").value || undefined,
        }) });
        const c = data.creative;
        if (typeof c.bannerImageUrl === "string" && c.bannerImageUrl.startsWith("data:image/svg+xml")) {
          box.innerHTML = `<span class="muted">Copy generated. Uploading the promo card to R2…</span>`;
          c.bannerImageUrl = await uploadGeneratedPromoArtwork(c.bannerImageUrl);
        }
        box.innerHTML = `<div class="card" style="background:#141414">
          ${c.bannerImageUrl ? `<img src="${esc(c.bannerImageUrl)}" alt="banner" style="max-width:100%;border-radius:8px;margin-bottom:10px"/>` : ""}
          <table><tbody>
            <tr><td class="muted">EN</td><td><strong>${esc(c.titleEn)}</strong> — ${esc(c.bodyEn)}</td></tr>
            <tr><td class="muted">RU</td><td><strong>${esc(c.titleRu)}</strong> — ${esc(c.bodyRu)}</td></tr>
            <tr><td class="muted">HY</td><td><strong>${esc(c.titleHy)}</strong> — ${esc(c.bodyHy)}</td></tr>
            <tr><td class="muted">FR</td><td><strong>${esc(c.titleFr)}</strong> — ${esc(c.bodyFr)}</td></tr>
            <tr><td class="muted">CTA</td><td>${esc(c.ctaRoute || "")} · ${esc(c.ctaLabel || "")}</td></tr>
          </tbody></table>
          <button class="btn small primary" id="ai-use" style="margin-top:10px">Use this creative</button></div>`;
        box.querySelector("#ai-use").addEventListener("click", () => {
          document.getElementById("an-title").value = c.titleEn;
          document.getElementById("an-title-ru").value = c.titleRu;
          document.getElementById("an-title-hy").value = c.titleHy;
          document.getElementById("an-title-fr").value = c.titleFr;
          document.getElementById("an-body").value = c.bodyEn;
          document.getElementById("an-body-ru").value = c.bodyRu;
          document.getElementById("an-body-hy").value = c.bodyHy;
          document.getElementById("an-body-fr").value = c.bodyFr;
          document.getElementById("an-banner").value = c.bannerImageUrl || "";
          const preview = document.getElementById("an-banner-preview");
          preview.innerHTML = c.bannerImageUrl
            ? `<img src="${esc(c.bannerImageUrl)}" alt="Generated promo artwork preview" style="max-width:100%;max-height:220px;border-radius:12px;object-fit:cover"/>`
            : "";
          document.getElementById("an-cta-label").value = c.ctaLabel || "";
          document.getElementById("an-route").value = c.ctaRoute || "";
          document.getElementById("an-placement-field").value = document.getElementById("ai-placement").value;
          document.getElementById("an-service").value = c.service || document.getElementById("ai-service").value;
          const mid = document.getElementById("ai-merchant").value;
          if (mid) document.getElementById("an-merchant").value = mid;
          document.getElementById("an-note")?.scrollIntoView({ behavior: "smooth" });
        });
      } catch (e) { box.innerHTML = `<span class="error">${esc(e.message)}</span>`; }
    });
    const create = document.getElementById("an-create");
    if (create) create.addEventListener("click", async () => {
      const note = document.getElementById("an-note");
      const val = (id) => document.getElementById(id).value.trim() || null;
      try {
        note.textContent = "";
        note.className = "muted";
        const titleEn = val("an-title");
        const bodyEn = val("an-body");
        const startValue = document.getElementById("an-start").value;
        const endValue = document.getElementById("an-end").value;
        const startsAt = startValue ? new Date(startValue) : null;
        const endsAt = endValue ? new Date(endValue) : null;
        if (!titleEn || titleEn.length < 2) {
          note.textContent = "Title (EN) is required and must contain at least 2 characters.";
          note.className = "error";
          document.getElementById("an-title").focus();
          return;
        }
        if (!bodyEn || bodyEn.length < 2) {
          note.textContent = "Body (EN) is required and must contain at least 2 characters.";
          note.className = "error";
          document.getElementById("an-body").focus();
          return;
        }
        if (!startsAt || !Number.isFinite(startsAt.getTime())) {
          note.textContent = "Enter a valid campaign start date and time.";
          note.className = "error";
          document.getElementById("an-start").focus();
          return;
        }
        if (endValue && (!endsAt || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt)) {
          note.textContent = "End date must be valid and after the start date.";
          note.className = "error";
          document.getElementById("an-end").focus();
          return;
        }
        const payload = {
          type: document.getElementById("an-type").value,
          placement: document.getElementById("an-placement-field").value,
          service: document.getElementById("an-service").value,
          priority: Number(document.getElementById("an-priority").value) || 10,
          merchantId: val("an-merchant"),
          bannerImageUrl: val("an-banner"),
          segment: document.getElementById("an-segment").value,
          titleEn,
          titleRu: val("an-title-ru") || titleEn,
          titleHy: val("an-title-hy") || titleEn,
          titleFr: val("an-title-fr") || titleEn,
          bodyEn,
          bodyRu: val("an-body-ru") || bodyEn,
          bodyHy: val("an-body-hy") || bodyEn,
          bodyFr: val("an-body-fr") || bodyEn,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt ? endsAt.toISOString() : null,
          frequencyCap: Number(document.getElementById("an-cap").value) || 3,
          ctaLabel: val("an-cta-label"),
          ctaRoute: val("an-route"),
        };
        await api(
          editingAnnouncementId
            ? `/admin/announcements/${encodeURIComponent(editingAnnouncementId)}`
            : "/admin/announcements",
          {
            method: editingAnnouncementId ? "PATCH" : "POST",
            body: JSON.stringify(payload),
          },
        );
        note.textContent = editingAnnouncementId ? "Changes saved." : "Published.";
        editingAnnouncementId = null;
        renderAnnouncements(root);
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
    root.querySelectorAll(".an-toggle").forEach((b) => b.addEventListener("click", async () => {
      await api(`/admin/announcements/${b.dataset.id}`, { method: "PATCH", body: JSON.stringify({ isActive: b.dataset.active === "1" }) });
      renderAnnouncements(root);
    }));
    root.querySelectorAll(".an-edit").forEach((button) => button.addEventListener("click", () => {
      const campaign = announcements.find((item) => item.id === button.dataset.id);
      if (!campaign) return;
      editingAnnouncementId = campaign.id;
      const set = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.value = value ?? "";
      };
      const toLocalInput = (value) => {
        if (!value) return "";
        const date = new Date(value);
        return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      };
      set("an-type", campaign.type);
      set("an-placement-field", campaign.placement);
      set("an-service", campaign.service || "ALL");
      set("an-priority", campaign.priority ?? 10);
      set("an-merchant", campaign.merchantId);
      set("an-segment", campaign.segment || "ALL");
      set("an-title", campaign.titleEn);
      set("an-title-ru", campaign.titleRu);
      set("an-title-hy", campaign.titleHy);
      set("an-title-fr", campaign.titleFr);
      set("an-body", campaign.bodyEn);
      set("an-body-ru", campaign.bodyRu);
      set("an-body-hy", campaign.bodyHy);
      set("an-body-fr", campaign.bodyFr);
      set("an-banner", campaign.bannerImageUrl);
      set("an-start", toLocalInput(campaign.startsAt));
      set("an-end", toLocalInput(campaign.endsAt));
      set("an-cap", campaign.frequencyCap ?? 3);
      set("an-cta-label", campaign.ctaLabel);
      set("an-route", campaign.ctaRoute);
      const preview = document.getElementById("an-banner-preview");
      preview.innerHTML = campaign.bannerImageUrl
        ? `<img src="${esc(campaign.bannerImageUrl)}" alt="Campaign banner preview" style="max-width:100%;max-height:220px;border-radius:12px;object-fit:cover"/>`
        : "";
      const save = document.getElementById("an-create");
      save.textContent = "Save campaign changes";
      save.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    root.querySelectorAll(".an-delete").forEach((button) => button.addEventListener("click", async () => {
      if (!window.confirm("Delete this campaign? This cannot be undone.")) return;
      try {
        await api(`/admin/promotions/${encodeURIComponent(button.dataset.id)}`, {
          method: "DELETE",
        });
        renderAnnouncements(root);
      } catch (error) {
        alert(`Could not delete campaign: ${error.message}`);
      }
    }));
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

/* ================= Legal & KYC ================= */
async function renderLegal(root) {
  root.innerHTML = `<div class="empty">Loading legal documents…</div>`;
  const canWrite = staffRoles.includes("SUPER_ADMIN") || staffRoles.includes("ADMIN");
  try {
    const { documents } = await api("/admin/legal");
    const byKind = {};
    documents.forEach((d) => { (byKind[d.kind] = byKind[d.kind] || []).push(d); });
    root.innerHTML = Object.entries(byKind).map(([kind, docs]) => `
      <div class="card"><h3 style="margin-bottom:10px">${esc(kind)} — versioned documents</h3>
        <table><thead><tr><th>v</th><th>Locale</th><th>Title</th><th>Published</th><th>Re-consent</th></tr></thead><tbody>
        ${docs.slice(0, 30).map((d) => `<tr><td><strong>v${d.version}</strong></td><td>${esc(d.locale)}</td><td>${esc(d.title)}</td><td class="muted">${esc(String(d.publishedAt).slice(0,10))}</td><td>${d.requiresReconsent ? '<span class="pill warn">required</span>' : "—"}</td></tr>`).join("")}
        </tbody></table></div>`).join("") +
      (canWrite ? `<div class="card"><h3 style="margin-bottom:10px">Publish new version</h3>
        <div class="form-grid">
          <label>Kind <select id="lg-kind"><option>TERMS</option><option>PRIVACY</option></select></label>
          <label>Locale <select id="lg-locale"><option>en</option><option>hy</option><option>ru</option><option>fr</option></select></label>
          <label>Title <input id="lg-title"/></label>
          <label class="check" style="align-self:end"><input type="checkbox" id="lg-reconsent"/> Force re-consent on next launch</label>
        </div>
        <textarea id="lg-body" rows="8" style="width:100%;margin-top:10px" placeholder="Document body (Markdown/plain text)"></textarea>
        <button class="btn primary" id="lg-publish" style="margin-top:12px;max-width:220px">Publish version</button>
        <span id="lg-note" class="muted" style="margin-left:10px"></span></div>` : "");
    const pub = document.getElementById("lg-publish");
    if (pub) pub.addEventListener("click", async () => {
      const note = document.getElementById("lg-note");
      try {
        await api("/admin/legal", { method: "POST", body: JSON.stringify({
          kind: document.getElementById("lg-kind").value,
          locale: document.getElementById("lg-locale").value,
          title: document.getElementById("lg-title").value.trim(),
          body: document.getElementById("lg-body").value,
          requiresReconsent: document.getElementById("lg-reconsent").checked,
        }) });
        note.textContent = "Published."; renderLegal(root);
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

async function renderCompliance(root) {
  root.innerHTML = `<div class="empty">Loading document compliance…</div>`;
  try {
    const { documents } = await api("/admin/verification/documents");
    const rows = (documents || []).map((d) => `
      <tr>
        <td>${esc(d.kind)}</td>
        <td class="muted">${esc(String(d.userId).slice(0, 10))}…</td>
        <td>${esc(d.tin || "—")}</td>
        <td>${esc(d.plateNumber || "—")}</td>
        <td>${esc(d.legalEntityType || "—")}</td>
        <td>${esc(d.engineDecision || "—")}</td>
        <td><span class="pill ${d.status === "ENGINE_APPROVED" || d.status === "CLEAR" ? "ok" : d.status === "FLAGGED" ? "warn" : d.status === "EXPIRED" ? "bad" : ""}">${esc(d.status)}</span>${d.expiringSoon ? ` <span class="pill warn">⏳ ${d.daysToExpiry}d</span>` : ""}</td>
        <td class="muted">${esc(String(d.createdAt).slice(0, 16).replace("T", " "))}</td>
        <td><button class="btn" data-doc="${esc(d.id)}">View</button></td>
      </tr>`).join("");
    root.innerHTML = `
      <div class="card"><h3 style="margin-bottom:10px">Set verification status</h3>
        <div class="form-grid" style="align-items:end">
          <label style="flex:1">Account ID <input id="vs-account" placeholder="VNX-…"/></label>
          <label>Status <select id="vs-status">
            <option value="UNVERIFIED">UNVERIFIED</option>
            <option value="PENDING_REVIEW">PENDING_REVIEW</option>
            <option value="PENDING_OFFICE_VISIT">PENDING_OFFICE_VISIT</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="REJECTED">REJECTED</option>
          </select></label>
          <label style="flex:2">Reason <input id="vs-reason" placeholder="optional"/></label>
          <button class="btn primary" id="vs-go">Apply</button>
        </div>
        <div id="vs-note" class="muted" style="margin-top:8px"></div>
      </div>
      <div class="card"><h3 style="margin-bottom:10px">Office visit QR pass redemption</h3>
        <div class="form-grid" style="align-items:end">
          <label style="flex:1">QR token <input id="cmp-qr" placeholder="uuid from booking pass"/></label>
          <button class="btn primary" id="cmp-scan">Scan / redeem</button>
        </div>
        <div id="cmp-scan-note" class="muted" style="margin-top:8px"></div>
      </div>
      <div class="card"><h3 style="margin-bottom:10px">Partner documents (${(documents || []).length})</h3>
        <table><thead><tr><th>Kind</th><th>User</th><th>TIN</th><th>Plate</th><th>Entity</th><th>Engine</th><th>Status</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9" class="empty">No documents yet.</td></tr>`}</tbody></table>
      </div>`;
    document.getElementById("vs-go").addEventListener("click", async () => {
      const note = document.getElementById("vs-note");
      const accountId = document.getElementById("vs-account").value.trim();
      const status = document.getElementById("vs-status").value;
      const reason = document.getElementById("vs-reason").value.trim();
      if (!accountId) { note.textContent = "Account ID required."; note.className = "error"; return; }
      try {
        await api("/admin/verification/status", {
          method: "POST",
          body: JSON.stringify({ accountId, status, ...(reason ? { reason } : {}) }),
        });
        note.textContent = `${accountId} → ${status} (audit logged)`;
        note.className = "muted";
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
    document.getElementById("cmp-scan").addEventListener("click", async () => {
      const note = document.getElementById("cmp-scan-note");
      const qrToken = document.getElementById("cmp-qr").value.trim();
      if (!qrToken) { note.textContent = "Paste the QR token first."; note.className = "error"; return; }
      try {
        const res = await api("/admin/verification/office-visit/scan", {
          method: "POST",
          body: JSON.stringify({ qrToken }),
        });
        note.textContent = res.alreadyScanned ? "Already redeemed." : "Visit completed — account VERIFIED.";
        note.className = "muted";
      } catch (e) { note.textContent = e.message; note.className = "error"; }
    });
    root.querySelectorAll("[data-doc]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          const { url } = await api(`/admin/verification/documents/${btn.dataset.doc}/url`);
          window.open(url, "_blank", "noopener");
        } catch (e) { alert(e.message); }
        btn.disabled = false;
      });
    });
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

async function renderOrders(root) {
  root.innerHTML = `<div class="empty">Loading orders…</div>`;
  const statusOptions = ["", "REQUESTED", "ACCEPTED", "DRIVER_EN_ROUTE", "ARRIVED_AT_PICKUP", "IN_TRANSIT", "DELIVERED", "CANCELLED", "COMPLETED"];
  const typeOptions = ["", "RIDE", "EXPRESS_MOPED", "CARGO", "FOOD_DELIVERY", "GROCERY_PICKUP", "PHARMA_PRESCRIPTION"];
  root.innerHTML = `
    <div class="card"><div class="form-grid" style="align-items:end">
      <label style="flex:2">Search <input id="ord-q" placeholder="account, name, pickup, dropoff, merchant"/></label>
      <label>Status <select id="ord-status">${statusOptions.map((s) => `<option value="${s}">${s || "All"}</option>`).join("")}</select></label>
      <label>Type <select id="ord-type">${typeOptions.map((t) => `<option value="${t}">${t || "All"}</option>`).join("")}</select></label>
      <button class="btn primary" id="ord-go">Filter</button>
    </div></div>
    <div class="card"><table><thead><tr><th>#</th><th>Type</th><th>Status</th><th>Customer</th><th>Driver</th><th>Merchant</th><th>Route</th><th>Fare</th><th>Created</th></tr></thead>
    <tbody id="ord-rows"><tr><td colspan="9" class="empty">Pick filters and press Filter.</td></tr></tbody></table></div>`;
  const load = async () => {
    const params = new URLSearchParams();
    const q = document.getElementById("ord-q").value.trim();
    const status = document.getElementById("ord-status").value;
    const type = document.getElementById("ord-type").value;
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (type) params.set("type", type);
    params.set("limit", "100");
    try {
      const { orders } = await api(`/admin/orders?${params.toString()}`);
      const rows = (orders || []).map((o) => `
        <tr>
          <td class="muted">#${esc(String(o.orderNumber))}</td>
          <td>${esc(o.type)}</td>
          <td><span class="pill ${o.status === "DELIVERED" || o.status === "COMPLETED" ? "ok" : o.status === "CANCELLED" ? "warn" : ""}">${esc(o.status)}</span>${o.isOnHold ? ' <span class="pill warn">HOLD</span>' : ""}</td>
          <td>${esc(o.customer?.name || o.customer?.accountId || "—")}</td>
          <td>${esc(o.driver?.name || "—")}</td>
          <td>${esc(o.merchant || "—")}</td>
          <td class="muted" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc(o.pickupLabel)} → ${esc(o.dropoffLabel)}</td>
          <td>${esc(String(o.fareAmd))} ${esc(o.currency)}</td>
          <td class="muted">${esc(String(o.createdAt).slice(0, 16).replace("T", " "))}</td>
        </tr>`).join("");
      document.getElementById("ord-rows").innerHTML = rows || `<tr><td colspan="9" class="empty">No orders match.</td></tr>`;
    } catch (e) {
      document.getElementById("ord-rows").innerHTML = `<tr><td colspan="9" class="empty">${esc(e.message)}</td></tr>`;
    }
  };
  root._quietRefresh = load;
  document.getElementById("ord-go").addEventListener("click", load);
  load();
}

async function renderFleets(root) {
  root.innerHTML = `<div class="empty">Loading fleets…</div>`;
  try {
    const { fleets } = await api("/admin/fleets");
    const rows = (fleets || []).map((f) => `
      <tr>
        <td><b>${esc(f.name)}</b><div class="muted">${esc(f.id)}</div></td>
        <td>${esc(f.owner?.name || "")}<div class="muted">${esc(f.owner?.accountId || "")}</div></td>
        <td>${f.driverCount}</td>
        <td class="muted">${esc(f.legalEntityType || "—")} ${esc(f.tin || "")}</td>
        <td class="muted">${esc(f.iban || f.idramPhone || "—")}</td>
        <td>${(f.pendingPayouts || []).map((p) => `<div>⏳ ${p.amountAmd} ֏ <button class="btn" data-pay="${esc(p.id)}" data-fleet="${esc(f.id)}">resolve</button></div>`).join("") || '<span class="muted">—</span>'}</td>
        <td><button class="btn" data-wallet="${esc(f.id)}">Wallet</button></td>
      </tr>`).join("");
    root.innerHTML = `
      <div class="card"><h3 style="margin-bottom:10px">Fleet registry (${(fleets || []).length})</h3>
        <table><thead><tr><th>Fleet</th><th>Owner</th><th>Drivers</th><th>Entity / TIN</th><th>Payout dest</th><th>Pending payouts</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" class="empty">No fleets registered.</td></tr>`}</tbody></table>
      </div>
      <div id="fleet-wallet" class="card hidden"></div>`;
    root.querySelectorAll("[data-wallet]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const box = document.getElementById("fleet-wallet");
        box.classList.remove("hidden");
        box.innerHTML = `<div class="empty">Loading wallet…</div>`;
        try {
          const { fleet, wallet } = await api(`/admin/fleets/${btn.dataset.wallet}/wallet`);
          const drivers = (wallet.drivers || []).map((d) => `
            <tr><td>${esc(d.name)}</td><td class="muted">${esc(d.accountId)}</td>
            <td>${d.availableBalanceAmd} ֏</td><td>${d.pendingCashCommissionAmd} ֏</td></tr>`).join("");
          box.innerHTML = `
            <h3 style="margin-bottom:8px">${esc(fleet.name)} — consolidated wallet</h3>
            <div class="muted" style="margin-bottom:10px">
              Available ${wallet.availableBalanceAmd} ֏ · Pending commission ${wallet.pendingCashCommissionAmd} ֏ ·
              Last payout ${esc(wallet.lastPayoutAt ? String(wallet.lastPayoutAt).slice(0, 10) : "—")} · ${wallet.driverCount} drivers
            </div>
            <table><thead><tr><th>Driver</th><th>Account</th><th>Available</th><th>Pending</th></tr></thead>
            <tbody>${drivers || `<tr><td colspan="4" class="empty">No drivers linked.</td></tr>`}</tbody></table>`;
        } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      });
    });
    root.querySelectorAll("[data-pay]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = prompt("Resolve payout — type PAID or FAILED:", "PAID");
        if (!action) return;
        try {
          await api(`/admin/fleets/payouts/${btn.dataset.pay}/resolve`, {
            method: "POST",
            body: JSON.stringify({ action: action.trim().toUpperCase() }),
          });
          renderFleets(root);
        } catch (e) { alert(e.message); }
      });
    });
  } catch (err) { root.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

const VIEWS = {
  verification: renderVerification,
  partners: renderPartners,
  support: renderSupport,
  pricing: renderPricing,
  promos: renderPromos,
  "promo-codes": renderPromoCodes,
  ehdm: renderEhdmConfig,
  fleet: renderFleet,
  operations: renderOperations,
  maps: renderMaps,
  system: renderSystem,
  finance: renderFinance,
  staff: renderStaff,
  remoteconfig: renderRemoteConfig,
  auditlog: renderAuditLog,
  celebrations: renderCelebrations,
  offices: renderOffices,
  workers: renderWorkers,
  announcements: renderAnnouncements,
  legal: renderLegal,
  compliance: renderCompliance,
  orders: renderOrders,
  fleets: renderFleets,
};

function renderNav() {
  const allowed = allowedViews();
  const nav = document.getElementById("nav");
  nav.innerHTML = NAV.filter((n) => allowed.has(n.id)).map((n) => `
    <button class="nav-item ${currentView === n.id ? "active" : ""}" data-view="${n.id}">${n.icon} ${n.label}</button>`).join("");
  nav.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.view));
  });
}

async function showView(viewId) {
  if (!allowedViews().has(viewId) || document.visibilityState === "hidden" || opsIdleSleeping) return;
  if (viewId !== "operations" && viewId !== "maps" && viewId !== "fleet") {
    if (opsEventSource) {
      opsEventSource.close();
      opsEventSource = null;
    }
  }
  for (const el of liveFleetElements) {
    if (el._fleet?.es && el._fleet.viewId !== viewId) {
      el._fleet.es.close();
      el._fleet.es = null;
    }
  }
  if (viewId !== "system") {
    const root = document.getElementById("view-root");
    if (root?._sysTimer) { clearInterval(root._sysTimer); root._sysTimer = null; }
  }
  if (viewId !== "support") {
    const root = document.getElementById("view-root");
    if (root?._supportES) { root._supportES.close(); root._supportES = null; }
    clearInterval(supportThreadTimer);
    openSupportTicketId = null;
  }
  currentView = viewId;
  currentViewReady = false;
  renderNav();
  document.getElementById("view-title").textContent =
    NAV.find((n) => n.id === viewId)?.label || viewId;
  const root = document.getElementById("view-root");
  root._quietRefresh = null;
  root._sysRefresh = null;
  root.innerHTML = `<div class="empty">Loading…</div>`;
  try {
    await VIEWS[viewId](root);
    currentViewReady = true;
    pendingVisibleRefresh = false;
    markLiveUpdated();
  } catch (err) {
    // A dead session already reset the UI; a permission/business 403 must be
    // shown, not silently swallowed.
    if (err.status === 401) return;
    root.innerHTML = `<div class="card empty">Failed to load: ${esc(err.message)}</div>`;
  }
}

/* ---------- Auth ---------- */

async function refreshSession() {
  try {
    const res = await fetch("/v1/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.accessToken) {
      sessionActive = true;
      return true;
    }
  } catch { /* server down — next heartbeat retries */ }
  return false;
}

function startHeartbeat() {
  setInterval(async () => {
    if (!sessionActive || document.getElementById("app-view").classList.contains("hidden")) return;
    try { await fetch("/health"); } catch { /* offline banner handled by api() */ }
    await refreshSession();
  }, 60_000);
}

async function enterApp() {
  sessionActive = true;
  const banner = document.getElementById("session-banner");
  if (banner) banner.classList.add("hidden");
  if (opsIdleSleeping) setOpsIdleSleeping(false);
  resetOpsIdleTimer();
  if (liveStatusTimer === null) {
    liveStatusTimer = setInterval(updateLiveStatus, 1_000);
  }
  if (operationalRefreshTimer === null) {
    operationalRefreshTimer = setInterval(refreshActiveOperationalView, 4_000);
  }
  let me = null;
  try { me = (await api("/auth/me")).user || null; } catch { /* fall through */ }
  staffSub = me?.id || "";
  staffRoles = me?.roles || [];
  staffName = me?.email || staffSub || "staff";
  staffDepartment = me?.staffProfile?.department ?? null;
  staffPermissions = me?.staffProfile?.permissions ?? [];
  document.getElementById("staff-name").textContent = staffName;
  document.getElementById("login-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  const first = NAV.find((n) => allowedViews().has(n.id));
  if (first) showView(first.id);
  else document.getElementById("view-root").innerHTML =
    `<div class="card empty">No portal permissions assigned to this account.</div>`;
}

async function logout() {
  sessionActive = false;
  staffSub = "";
  if (opsIdleTimer !== null) window.clearTimeout(opsIdleTimer);
  opsIdleTimer = null;
  if (operationalRefreshTimer !== null) clearInterval(operationalRefreshTimer);
  operationalRefreshTimer = null;
  stopOperationalStreams();
  try { await fetch("/v1/auth/logout", { method: "POST", credentials: "same-origin" }); } catch { /* ignore */ }
  location.reload();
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

const THEME_KEY = "vonix_admin_theme";

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "";
  const btn = document.getElementById("theme-toggle");
  if (btn) btn.textContent = theme === "dark" ? "☀" : "◐";
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
}

async function boot() {
  applyTheme(localStorage.getItem(THEME_KEY) || "light");
  document.getElementById("theme-toggle")?.addEventListener("click", toggleTheme);
  watchTurnstileWidget();
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("login-error");
    errEl.textContent = "";
    const turnstileToken = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
    const isLocalDev = isLocalDevHost();
    if (!turnstileToken && !isLocalDev) {
      errEl.textContent = "Please complete the security verification challenge.";
      return;
    }
    const twoFactorInput = document.getElementById("login-2fa");
    const pendingToken = sessionStorage.getItem("vonix_2fa_token");
    try {
      if (pendingToken) {
        const code = twoFactorInput.value.trim();
        if (!/^\d{6}$/.test(code)) {
          errEl.textContent = "Enter the 6-digit authenticator code.";
          return;
        }
        const data = await api("/auth/login/2fa", {
          method: "POST",
          body: JSON.stringify({ twoFactorToken: pendingToken, code }),
        });
        sessionStorage.removeItem("vonix_2fa_token");
        twoFactorInput.classList.add("hidden");
        await enterApp();
        return;
      }
      const data = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: document.getElementById("login-id").value.trim(),
          password: document.getElementById("login-pass").value,
          cfTurnstileResponse: turnstileToken,
        }),
      });
      if (data.requiresTwoFactor && data.twoFactorToken) {
        sessionStorage.setItem("vonix_2fa_token", data.twoFactorToken);
        twoFactorInput.classList.remove("hidden");
        twoFactorInput.focus();
        errEl.textContent = "Enter the 6-digit code from your authenticator app.";
        return;
      }
      await enterApp();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  document.getElementById("logout-btn").addEventListener("click", logout);
  startHeartbeat();
  document.getElementById("ops-pause-banner")?.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("#ops-resume-btn")) return;
    resumeOpsLiveUpdates();
  });
  document.getElementById("ops-resume-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    resumeOpsLiveUpdates();
  });
  document.getElementById("refresh-btn").addEventListener("click", () => {
    if (opsIdleSleeping) {
      resumeOpsLiveUpdates();
    } else if (currentView) {
      refreshVisibleView();
    }
  });

  try {
    await api("/auth/me");
    await enterApp();
  } catch { /* no valid cookie session — show login */ }
}

document.addEventListener("DOMContentLoaded", boot);
