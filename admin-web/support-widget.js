/* Vonix Support — AI-assisted chat widget with human handoff.
   Self-contained; reads the portal token from localStorage. */
(function () {
  "use strict";

  const TOKEN_KEYS = ["vonix_admin_token", "vonix_partner_token"];
  const getToken = () => {
    for (const k of TOKEN_KEYS) {
      const t = localStorage.getItem(k);
      if (t) return t;
    }
    return null;
  };

  const state = {
    ticketId: null,
    open: false,
    minimized: false,
    messages: [],
    issueCard: null, // {title, orderId, expiresAt}
    pendingFiles: [],
  };

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  async function api(path, body) {
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${getToken()}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || data?.message || `Request failed (${res.status})`);
    return data;
  }

  function buildWidget() {
    const root = el("div", "vx-support");
    root.innerHTML = `
      <div class="vx-card hidden" id="vx-issue-card">
        <div class="vx-card-title">We noticed your ride had an issue. Need help?</div>
        <div class="vx-card-sub" id="vx-issue-sub"></div>
        <div class="vx-card-actions">
          <button class="vx-btn primary" id="vx-issue-yes">Yes, get help</button>
          <button class="vx-btn ghost" id="vx-issue-no">No thanks</button>
        </div>
      </div>
      <button class="vx-fab" id="vx-fab" title="Vonix Support">✉</button>
      <div class="vx-panel hidden" id="vx-panel">
        <div class="vx-head">
          <div><strong>Vonix Support</strong><span class="vx-bot">AI assistant · human handoff</span></div>
          <div class="vx-head-btns">
            <button id="vx-min" title="Minimize">–</button>
            <button id="vx-close" title="Close">✕</button>
          </div>
        </div>
        <div class="vx-msgs" id="vx-msgs"></div>
        <div id="vx-pending" style="display:flex;flex-wrap:wrap;gap:6px;padding:0 12px"></div>
        <form class="vx-input" id="vx-form">
          <label class="vx-btn ghost vx-attach" title="Attach image or Vonix PDF" style="cursor:pointer">📎<input id="vx-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden /></label>
          <input id="vx-text" placeholder="Describe your issue…" autocomplete="off" maxlength="2000" />
          <button type="submit" class="vx-btn primary">Send</button>
        </form>
        <div class="vx-foot">Escalations create a support ticket with your context attached.</div>
      </div>`;
    document.body.appendChild(root);
    return root;
  }

  function scrollMsgs() {
    const m = document.getElementById("vx-msgs");
    if (m) m.scrollTop = m.scrollHeight;
  }

  function addMsg(author, body, meta) {
    state.messages.push({ author, body, meta, at: Date.now() });
    const box = document.getElementById("vx-msgs");
    if (!box) return;
    const div = el("div", `vx-msg ${author === "BOT" ? "bot" : author === "AGENT" ? "agent" : "user"}`);
    const attachHtml = (meta?.attachments || [])
      .map((a) =>
        String(a.mime || "").startsWith("image/")
          ? `<a href="/v1/support/files/${esc(a.fileId)}?token=${encodeURIComponent(getToken() || "")}" target="_blank" rel="noopener"><img src="/v1/support/files/${esc(a.fileId)}?token=${encodeURIComponent(getToken() || "")}" style="max-width:180px;border-radius:8px;display:block;margin-top:6px" /></a>`
          : `<a href="/v1/support/files/${esc(a.fileId)}?token=${encodeURIComponent(getToken() || "")}" target="_blank" rel="noopener" style="display:block;margin-top:6px;color:inherit">📎 ${esc(a.name || "file")}</a>`,
      )
      .join("");
    div.innerHTML = `${esc(body)}${attachHtml}${meta?.escalated ? '<div class="vx-tag">→ live agent notified</div>' : ""}`;
    box.appendChild(div);
    scrollMsgs();
  }

  async function uploadFiles(fileList) {
    const box = document.getElementById("vx-pending");
    for (const f of fileList) {
      const chip = el("span", "pill", `⏳ ${esc(f.name)}`);
      box?.appendChild(chip);
      try {
        const form = new FormData();
        form.append("file", f);
        const res = await fetch("/v1/support/chat/attachments", {
          method: "POST",
          headers: { Authorization: `Bearer ${getToken()}` },
          body: form,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || data?.message || `Upload failed (${res.status})`);
        state.pendingFiles.push(data);
        chip.className = "pill ok";
        chip.textContent = `✓ ${data.name || f.name}`;
      } catch (err) {
        chip.className = "pill warn";
        chip.textContent = `✗ ${f.name}: ${err.message}`;
        setTimeout(() => chip.remove(), 4000);
      }
    }
  }

  function showIssueCard(card) {
    state.issueCard = card;
    const c = document.getElementById("vx-issue-card");
    if (!c) return;
    document.getElementById("vx-issue-sub").textContent =
      `${card.title || "Order"} · expires ${new Date(card.expiresAt).toLocaleTimeString()}`;
    c.classList.remove("hidden");
    // Auto-expire client-side as well.
    const ms = new Date(card.expiresAt).getTime() - Date.now();
    if (ms > 0) setTimeout(() => c.classList.add("hidden"), ms);
  }

  function openPanel() {
    state.open = true;
    state.minimized = false;
    document.getElementById("vx-panel").classList.remove("hidden");
    document.getElementById("vx-fab").classList.add("hidden");
    document.getElementById("vx-issue-card")?.classList.add("hidden");
    if (!state.messages.length) {
      addMsg("BOT", "Hi! I'm the Vonix assistant. Tell me what happened — ride issue, payment question, or feedback — and I'll help or connect you to a human agent.");
    }
    document.getElementById("vx-text")?.focus();
  }

  function closePanel() {
    state.open = false;
    document.getElementById("vx-panel").classList.add("hidden");
    document.getElementById("vx-fab").classList.remove("hidden");
  }

  async function send(text) {
    const body = String(text || "").trim();
    const attachments = state.pendingFiles.splice(0);
    if ((!body && !attachments.length) || !getToken()) return;
    addMsg("USER", body || "📎 Attachment", attachments.length ? { attachments } : undefined);
    try {
      const data = await api("/v1/support/chat", {
        message: body || "📎 Attachment",
        ...(state.issueCard?.orderId ? { orderId: state.issueCard.orderId } : {}),
        ...(state.ticketId ? { ticketId: state.ticketId } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      state.ticketId = data.ticketId || state.ticketId;
      addMsg("BOT", data.reply, { escalated: data.escalated });
    } catch (err) {
      addMsg("BOT", `Sorry, I couldn't reach support right now (${err.message}). Please try again.`);
    }
  }

  function init() {
    if (document.getElementById("vx-fab")) return;
    buildWidget();
    document.getElementById("vx-fab").addEventListener("click", openPanel);
    document.getElementById("vx-close").addEventListener("click", closePanel);
    document.getElementById("vx-min").addEventListener("click", () => {
      state.minimized = !state.minimized;
      document.getElementById("vx-panel").classList.toggle("min", state.minimized);
      document.getElementById("vx-min").textContent = state.minimized ? "+" : "–";
    });
    document.getElementById("vx-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("vx-text");
      const v = input.value;
      input.value = "";
      void send(v);
    });
    document.getElementById("vx-file")?.addEventListener("change", (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (files.length) void uploadFiles(files);
    });
    document.getElementById("vx-issue-yes")?.addEventListener("click", () => {
      openPanel();
      void send("I need help with my recent order — something went wrong.");
    });
    document.getElementById("vx-issue-no")?.addEventListener("click", () => {
      document.getElementById("vx-issue-card")?.classList.add("hidden");
    });
  }

  window.VonixSupport = {
    init,
    open: openPanel,
    /** Post-ride feedback trigger — shows the expiring "need help?" card.
        expiresAt: ISO timestamp (typically ride completion + 2h). */
    showIssueCard,
    /** Programmatic send (e.g. from other UI). */
    send,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
