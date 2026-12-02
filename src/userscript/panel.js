// The panel: what's happening now (current site, focus sessions, pending changes) plus all
// settings. Opened from the Tampermonkey menu or Alt+Shift+M. All changes are ops submitted
// through submitOp(), which shows the commit-phrase modal for loosening changes.

const { esc, $, mountHost, startTicker, tickCountdowns, onDayStart, toast, submitOp } = require("./ui");
const actions = require("./actions");
const { onRemoteChange } = require("./store");
const { hostOf, matchSite, normalizeDomain, coversHost } = require("../shared/domains");
const { siteStatus, isPaused, isFocusing } = require("../shared/policy");
const { describeOp } = require("../shared/ops");
const { describeSchedule, isScheduleActive, DAY_NAMES } = require("../shared/schedule");
const { fmtClock, fmtMinutes } = require("../shared/time");
const { CHOICES, SUGGESTED_SITES } = require("../shared/defaults");
const { usageToday, todaySummary } = require("../shared/usage");

const LOGO =
  '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="5"/><rect x="21" y="19" width="8" height="26" fill="currentColor"/><rect x="35" y="19" width="8" height="26" fill="currentColor"/></svg>';

const TEMPLATE = `
<div class="panel-backdrop" id="backdrop">
  <div class="panel" role="dialog" aria-modal="true" aria-label="Mindful">
    <div class="panel-head">
      <h1 class="panel-title">${LOGO}Mindful</h1>
      <button class="link-btn" id="close" type="button">Close</button>
    </div>
    <p id="status-pill" class="g-status"></p>
    <hr>
    <div id="app" class="g-main"></div>
    <hr>
    <p class="muted">Stricter changes apply right away. Loosening one means typing a sentence, then waiting out the cooldown.</p>

    <section id="pending-section" class="notice" hidden>
      <h2>Waiting to apply</h2>
      <p>These changes loosen your limits. Cancel any you no longer want.</p>
      <ul id="pending-list" class="rows"></ul>
    </section>

    <section class="sec" id="sites">
      <h2>Sites</h2>
      <p class="muted">Mindful asks "Do you need this right now?" before any of these open. Subdomains are included.</p>
      <form id="add-site" class="row">
        <input id="site-input" class="input" type="text" size="30" placeholder="e.g. youtube.com" autocomplete="off" spellcheck="false" aria-label="Website to add">
        <button class="btn" type="submit">Add site</button>
      </form>
      <div id="suggestions" class="chips" aria-label="Suggested sites"></div>
      <ul id="site-list" class="rows"></ul>
    </section>

    <hr>

    <section class="sec" id="limits">
      <h2>Daily opens</h2>
      <p class="muted">How many times a day you can enter each site. Once they're used up, the site stays closed until 4 am, when the count resets.</p>
      <label class="row">Default for each site: <select id="default-limit" class="select"></select></label>
    </section>

    <hr>

    <section class="sec" id="hours">
      <h2>Restricted hours</h2>
      <p class="muted">During these hours, sites stay closed and there's no Enter button.</p>
      <ul id="schedule-list" class="rows"></ul>
      <p><button id="new-schedule" class="btn" type="button">Add restricted hours</button></p>
      <form id="schedule-form" class="schedule-form" hidden>
        <h3 id="schedule-form-title">New restricted hours</h3>
        <div class="row">Days: <span class="chips" id="day-chips"></span></div>
        <div class="row">
          <label>From <input type="time" id="sch-start" class="input" value="09:00" required></label>
          <label>until <input type="time" id="sch-end" class="input" value="17:00" required></label>
        </div>
        <p class="muted small">If "until" is earlier than "from", it runs overnight.</p>
        <div class="row">
          Sites:
          <label><input type="radio" name="sch-sites" value="all" checked> All my sites</label>
          <label><input type="radio" name="sch-sites" value="some"> Only some</label>
        </div>
        <div id="sch-site-chips" class="chips" hidden></div>
        <div class="row">
          <button type="submit" class="btn">Save</button>
          <button type="button" id="sch-cancel" class="btn">Cancel</button>
        </div>
      </form>
    </section>

    <hr>

    <section class="sec" id="friction">
      <h2>Wait and cooldown</h2>
      <p class="muted">How long the Enter button stays locked on the pause page. It is the same every time.</p>
      <table class="form-table">
        <tr><th><label for="wait">Wait before Enter</label></th><td><select id="wait" class="select"></select></td></tr>
        <tr><th><label for="cooldown">Cooldown for loosening changes</label></th><td><select id="cooldown" class="select"></select></td></tr>
        <tr><th>Time options when entering</th><td><div id="duration-chips" class="chips"></div></td></tr>
      </table>
    </section>

    <hr>

    <section class="sec" id="protection">
      <h2>Pause or turn off</h2>
      <p id="protection-status"></p>
      <div id="protection-actions" class="row"></div>
    </section>

    <hr>

    <section class="sec" id="about">
      <h2>Good to know</h2>
      <ul>
        <li>Mindful can only add friction to its own settings. It can still be switched off from Tampermonkey.</li>
        <li>Everything stays in Tampermonkey's storage on this browser. Nothing is sent anywhere.</li>
        <li>Open counts and time spent are kept for 7 days.</li>
      </ul>
    </section>
  </div>
</div>`;

const fmtSeconds = (s) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`);
const limitLabel = (v) => (v === null ? "No limit" : v === 0 ? "Always blocked" : String(v));

/** <option>s for a select, making sure the current value is present even if it's not a standard choice. */
function options(values, current, label) {
  const list = values.includes(current) ? values : [...values, current].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  return list
    .map((v) => `<option value="${v === null ? "none" : v}"${v === current ? " selected" : ""}>${esc(label(v))}</option>`)
    .join("");
}

const section = (heading, body) => `<section class="g-section"><h2 class="g-h">${heading}</h2>${body}</section>`;

let open = null; // { host, close } while the panel is showing

function togglePanel() {
  if (open) open.close();
  else openPanel();
}

function openPanel() {
  if (open) return;
  const { host, root } = mountHost("mindful-panel");
  root.innerHTML = TEMPLATE;
  const q = (sel) => $(sel, root);

  let ctx = null; // { state, now }
  let lastJson = "";
  let alive = true;
  const form = { editingId: null, days: new Set([1, 2, 3, 4, 5]), sites: new Set() };

  const apply = async (op) => {
    const res = await submitOp(root, op, ctx, describeOp(op, ctx.state));
    refresh(true); // also reverts controls if the change was cancelled or is pending
    return res;
  };

  // ---------------------------------------------------------------- now

  function renderStatus(state, now) {
    const el = q("#status-pill");
    if (isPaused(state.runtime, now)) {
      const until = state.runtime.paused.until;
      el.className = "g-status off";
      el.textContent = until === null ? "Off" : `Paused until ${fmtClock(until)}`;
    } else if (isFocusing(state.runtime, now)) {
      el.className = "g-status focus";
      el.textContent = "Focusing";
    } else {
      const n = state.settings.sites.length;
      el.className = "g-status";
      el.textContent = `Guarding ${n} site${n === 1 ? "" : "s"}`;
    }
  }

  function currentSiteSection(state, now) {
    const host_ = hostOf(location.href);
    if (!host_) return "";
    const domain = matchSite(host_, state.settings.sites);
    if (!domain) {
      const candidate = normalizeDomain(host_);
      if (!candidate) return "";
      return section(
        "This site",
        `<div class="g-row"><b class="grow">${esc(candidate)}</b>
        <button class="btn btn-sm" data-act="block" data-domain="${esc(candidate)}">Ask me first</button></div>`
      );
    }
    const st = siteStatus(state, domain, now);
    let text;
    if (st.reason === "unlocked") text = `open for <span class="tabular" data-until="${st.until}"></span>`;
    else if (st.reason === "paused") text = "protection paused";
    else if (st.mode === "hardblock") text = "closed";
    else text = todaySummary(st.unlocksToday, usageToday(state, domain, now));
    return section("This site", `<div class="g-row"><b class="grow">${esc(domain)}</b><em>${text}</em></div>`);
  }

  function focusSection(state, now) {
    if (isFocusing(state.runtime, now)) {
      return section(
        "Focus session",
        `<div class="g-row"><span class="grow g-big" data-until="${state.runtime.focus.endsAt}"></span>
        <button class="btn btn-sm" data-act="end-focus">End early</button></div>
       <p class="g-note">All your sites stay closed until it ends.</p>`
      );
    }
    return section(
      "Focus for",
      `<div class="chips">${CHOICES.focusMinutes
        .map((m) => `<button class="chip" data-act="focus" data-min="${m}">${esc(fmtMinutes(m))}</button>`)
        .join("")}</div>`
    );
  }

  function unlocksSection(state, now) {
    const items = Object.entries(state.runtime.unlocks).filter(([, t]) => t > now);
    if (!items.length) return "";
    return section(
      "Open right now",
      items
        .map(([d, t]) => `<div class="g-row"><span class="grow">${esc(d)}</span><em class="tabular" data-until="${t}"></em></div>`)
        .join("")
    );
  }

  function pausedSection(state, now) {
    if (!isPaused(state.runtime, now)) return "";
    return `<div class="g-row"><span class="grow">Sites open without asking.</span>
    <button class="btn btn-sm btn-primary" data-act="resume">Resume</button></div>`;
  }

  function emptyHint(state) {
    if (state.settings.sites.length) return "";
    return `<p class="g-note">No sites yet. Open a site you visit without thinking and choose "Ask me first", or add sites below.</p>`;
  }

  function renderNow(state, now) {
    renderStatus(state, now);
    q("#app").innerHTML =
      pausedSection(state, now) + emptyHint(state) + currentSiteSection(state, now) + focusSection(state, now) + unlocksSection(state, now);
  }

  // ---------------------------------------------------------------- settings

  function renderPending(state) {
    const items = state.runtime.pending;
    q("#pending-section").hidden = items.length === 0;
    q("#pending-list").innerHTML = items
      .map(
        (p) => `<li>
        <span class="grow">${esc(p.label || describeOp(p.op, state))}</span>
        <span class="muted tabular">in <span data-until="${p.applyAt}"></span></span>
        <button class="btn btn-sm" data-act="cancel" data-id="${esc(p.id)}">Cancel</button>
      </li>`
      )
      .join("");
  }

  function renderSites(state, now) {
    const list = q("#site-list");
    if (!state.settings.sites.length) {
      list.innerHTML = `<li class="empty">No sites yet. Add one above or pick a suggestion.</li>`;
    } else {
      list.innerHTML = state.settings.sites
        .map((s) => {
          const st = siteStatus(state, s.domain, now);
          let badge = "";
          if (st.reason === "unlocked") badge = `<span class="pill on">open for <span data-until="${st.until}"></span></span>`;
          else if (st.mode === "hardblock") badge = `<span class="pill off">closed</span>`;
          const limitSelect = `<select class="select" data-act="limit" data-domain="${esc(s.domain)}" aria-label="Daily opens for ${esc(s.domain)}">
            <option value="default"${s.dailyLimit === null ? " selected" : ""}>Default (${esc(limitLabel(state.settings.defaultDailyLimit))})</option>
            ${CHOICES.dailyLimit
              .concat(s.dailyLimit !== null && !CHOICES.dailyLimit.includes(s.dailyLimit) ? [s.dailyLimit] : [])
              .map((v) => `<option value="${v}"${v === s.dailyLimit ? " selected" : ""}>${esc(limitLabel(v))}</option>`)
              .join("")}
          </select>`;
          return `<li>
          <span class="grow domain">${esc(s.domain)}</span>
          ${badge}
          <span class="muted small">${todaySummary(st.unlocksToday, usageToday(state, s.domain, now))}</span>
          <label class="mini">Opens a day ${limitSelect}</label>
          <button class="btn btn-danger btn-sm" data-act="remove" data-domain="${esc(s.domain)}">Remove</button>
        </li>`;
        })
        .join("");
    }
    const suggestions = SUGGESTED_SITES.filter((d) => !state.settings.sites.some((s) => coversHost(s.domain, d)));
    q("#suggestions").innerHTML = suggestions
      .map((d) => `<button class="chip" type="button" data-domain="${esc(d)}">+ ${esc(d)}</button>`)
      .join("");
  }

  function renderLimits(state) {
    q("#default-limit").innerHTML = options([1, 2, 3, 5, 10, 20, 50, null], state.settings.defaultDailyLimit, limitLabel);
  }

  function renderSchedules(state, now) {
    q("#schedule-list").innerHTML = state.settings.schedules
      .map(
        (s) => `<li>
        <span class="grow">${esc(describeSchedule(s))}</span>
        ${isScheduleActive(s, now) ? `<span class="pill off">active now</span>` : ""}
        <button class="btn btn-sm" data-act="edit" data-id="${esc(s.id)}">Edit</button>
        <button class="btn btn-danger btn-sm" data-act="remove" data-id="${esc(s.id)}">Remove</button>
      </li>`
      )
      .join("");
    renderScheduleForm(state);
  }

  const someSites = () => q('input[name="sch-sites"][value="some"]').checked;

  function renderScheduleForm(state) {
    q("#day-chips").innerHTML = [1, 2, 3, 4, 5, 6, 0]
      .map((d) => `<button type="button" class="chip" data-day="${d}" aria-pressed="${form.days.has(d)}">${DAY_NAMES[d]}</button>`)
      .join("");
    const chips = q("#sch-site-chips");
    chips.hidden = !someSites();
    chips.innerHTML = state.settings.sites.length
      ? state.settings.sites
          .map(
            (s) =>
              `<button type="button" class="chip" data-site="${esc(s.domain)}" aria-pressed="${form.sites.has(s.domain)}">${esc(s.domain)}</button>`
          )
          .join("")
      : `<span class="muted small">Add some sites first.</span>`;
  }

  function renderFriction(state) {
    const { settings } = state;
    q("#wait").innerHTML = options(CHOICES.wait, settings.wait, fmtSeconds);
    q("#cooldown").innerHTML = options(CHOICES.cooldownMinutes, settings.cooldownMinutes, (v) => (v === 0 ? "None" : fmtMinutes(v)));
    const all = [...new Set([...CHOICES.unlockDurations, ...settings.unlockDurations])].sort((a, b) => a - b);
    q("#duration-chips").innerHTML = all
      .map(
        (m) =>
          `<button type="button" class="chip" data-min="${m}" aria-pressed="${settings.unlockDurations.includes(m)}">${esc(fmtMinutes(m))}</button>`
      )
      .join("");
  }

  function renderProtection(state, now) {
    const { runtime } = state;
    const status = q("#protection-status");
    const buttons = q("#protection-actions");
    if (isPaused(runtime, now)) {
      status.textContent =
        runtime.paused.until === null
          ? "Mindful is turned off. Your sites open without asking."
          : `Mindful is paused until ${fmtClock(runtime.paused.until)}. Your sites open without asking.`;
      buttons.innerHTML = `<button class="btn btn-primary" data-act="resume">Resume Mindful</button>`;
      return;
    }
    status.textContent = isFocusing(runtime, now)
      ? `Focus session running until ${fmtClock(runtime.focus.endsAt)}.`
      : "Mindful is on. Pausing or turning it off counts as loosening, so it waits out the cooldown.";
    buttons.innerHTML =
      CHOICES.pauseMinutes
        .map((m) => `<button class="btn" data-act="pause" data-min="${m}">Pause for ${esc(fmtMinutes(m))}</button>`)
        .join("") + `<button class="btn btn-danger" data-act="off">Turn off Mindful</button>`;
  }

  function render() {
    const { state } = ctx;
    const now = Date.now();
    renderNow(state, now);
    renderPending(state);
    renderSites(state, now);
    renderLimits(state);
    renderSchedules(state, now);
    renderFriction(state);
    renderProtection(state, now);
    tickCountdowns(root);
  }

  /** Re-render from stored state. Unless forced, skips when nothing changed or you're typing in a field. */
  function refresh(force = false) {
    if (!alive) return;
    const next = actions.getState();
    const json = JSON.stringify(next.state);
    const editing = host.shadowRoot.activeElement && /^(INPUT|SELECT)$/.test(host.shadowRoot.activeElement.tagName);
    if (!force && (json === lastJson || editing)) return;
    ctx = next;
    lastJson = json;
    render();
  }

  // ---------------------------------------------------------------- events

  root.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || !ctx) return;
    const act = el.dataset.act;
    if (act === "limit") return; // a <select>: re-rendering now would snap its menu shut
    if (act === "block") {
      const res = await submitOp(root, { type: "addSite", domain: el.dataset.domain }, ctx);
      if (res.ok) toast(root, `Mindful will ask before ${el.dataset.domain} opens.`);
    } else if (act === "focus") {
      const minutes = Number(el.dataset.min);
      const res = await submitOp(root, { type: "startFocus", minutes }, ctx);
      if (res.ok) toast(root, `Focus session started for ${fmtMinutes(minutes)}.`);
    } else if (act === "end-focus") {
      await submitOp(root, { type: "endFocus" }, ctx, "End the focus session early");
    } else if (act === "resume") {
      const res = await submitOp(root, { type: "resumeProtection" }, ctx);
      if (res.ok) toast(root, "Protection resumed.");
    } else if (act === "cancel") {
      actions.cancelPending(el.dataset.id);
      toast(root, "Change cancelled.");
    } else if (act === "pause") {
      await apply({ type: "pauseProtection", minutes: Number(el.dataset.min) });
    } else if (act === "off") {
      await apply({ type: "pauseProtection", minutes: null });
    } else if (act === "remove" && el.dataset.domain) {
      await apply({ type: "removeSite", domain: el.dataset.domain });
    } else if (act === "remove" && el.dataset.id) {
      await apply({ type: "removeSchedule", id: el.dataset.id });
    } else if (act === "edit") {
      const schedule = ctx.state.settings.schedules.find((s) => s.id === el.dataset.id);
      if (schedule) openScheduleForm(schedule);
    }
    refresh(true);
  });

  q("#add-site").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = q("#site-input");
    if (!input.value.trim()) return;
    const res = await apply({ type: "addSite", domain: input.value });
    if (res.ok) {
      input.value = "";
      toast(root, "Site added.");
    }
  });

  q("#suggestions").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-domain]");
    if (chip) apply({ type: "addSite", domain: chip.dataset.domain });
  });

  q("#site-list").addEventListener("change", (e) => {
    const sel = e.target.closest('[data-act="limit"]');
    if (!sel) return;
    apply({ type: "setDailyLimit", domain: sel.dataset.domain, value: sel.value === "default" ? null : Number(sel.value) });
  });

  q("#default-limit").addEventListener("change", (e) => {
    const v = e.target.value;
    apply({ type: "setSetting", key: "defaultDailyLimit", value: v === "none" ? null : Number(v) });
  });
  q("#wait").addEventListener("change", (e) => apply({ type: "setSetting", key: "wait", value: Number(e.target.value) }));
  q("#cooldown").addEventListener("change", (e) =>
    apply({ type: "setSetting", key: "cooldownMinutes", value: Number(e.target.value) })
  );

  q("#duration-chips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-min]");
    if (!chip) return;
    const m = Number(chip.dataset.min);
    const current = new Set(ctx.state.settings.unlockDurations);
    if (current.has(m)) current.delete(m);
    else current.add(m);
    if (!current.size) return toast(root, "Keep at least one time option.");
    apply({ type: "setSetting", key: "unlockDurations", value: [...current].sort((a, b) => a - b) });
  });

  // Schedules ---------------------------------------------------------

  function openScheduleForm(schedule) {
    form.editingId = schedule ? schedule.id : null;
    form.days = new Set(schedule ? schedule.days : [1, 2, 3, 4, 5]);
    form.sites = new Set(schedule && Array.isArray(schedule.sites) ? schedule.sites : []);
    q("#sch-start").value = schedule ? schedule.start : "09:00";
    q("#sch-end").value = schedule ? schedule.end : "17:00";
    q(`input[name="sch-sites"][value="${schedule && Array.isArray(schedule.sites) ? "some" : "all"}"]`).checked = true;
    q("#schedule-form-title").textContent = schedule ? "Edit restricted hours" : "New restricted hours";
    q("#schedule-form").hidden = false;
    q("#new-schedule").hidden = true;
    renderScheduleForm(ctx.state);
  }

  function closeScheduleForm() {
    q("#schedule-form").hidden = true;
    q("#new-schedule").hidden = false;
    form.editingId = null;
  }

  q("#new-schedule").addEventListener("click", () => openScheduleForm(null));
  q("#sch-cancel").addEventListener("click", closeScheduleForm);

  q("#schedule-form").addEventListener("click", (e) => {
    const day = e.target.closest("[data-day]");
    const site = e.target.closest("[data-site]");
    if (day) {
      const d = Number(day.dataset.day);
      form.days.has(d) ? form.days.delete(d) : form.days.add(d);
    } else if (site) {
      const s = site.dataset.site;
      form.sites.has(s) ? form.sites.delete(s) : form.sites.add(s);
    } else return;
    renderScheduleForm(ctx.state);
  });

  q("#schedule-form").addEventListener("change", (e) => {
    if (e.target.name === "sch-sites") renderScheduleForm(ctx.state);
  });

  q("#schedule-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const schedule = {
      id: form.editingId || `s${Date.now().toString(36)}`,
      days: [...form.days].sort((a, b) => a - b),
      start: q("#sch-start").value.slice(0, 5),
      end: q("#sch-end").value.slice(0, 5),
      sites: someSites() ? [...form.sites].filter((d) => ctx.state.settings.sites.some((s) => s.domain === d)) : "all",
    };
    const res = await apply({ type: form.editingId ? "updateSchedule" : "addSchedule", schedule });
    if (res.ok) closeScheduleForm();
  });

  // ---------------------------------------------------------------- lifecycle

  // Keys typed here must not trigger the page's own shortcuts.
  for (const type of ["keydown", "keypress", "keyup"]) {
    q("#backdrop").addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "keydown" && e.key === "Escape" && !root.querySelector(".modal-backdrop")) close();
    });
  }
  q("#close").addEventListener("click", () => close());
  q("#backdrop").addEventListener("mousedown", (e) => {
    if (e.target === q("#backdrop")) close();
  });

  const ticker = startTicker(root);
  const poll = setInterval(() => {
    actions.tick();
    refresh();
  }, 3000);
  onRemoteChange(() => refresh());
  onDayStart(() => refresh(true));
  root.addEventListener("mindful:elapsed", () => setTimeout(() => refresh(true), 1200));

  function close() {
    alive = false;
    clearInterval(ticker);
    clearInterval(poll);
    host.remove();
    open = null;
  }

  open = { host, close };
  refresh(true);
}

module.exports = { togglePanel };
