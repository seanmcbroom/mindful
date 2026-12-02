// The intercept page, laid out like a browser's "can't open this site" page: icon, heading, the wait,
// one line about today, an error code, Leave/Enter. It takes over the tab at document-start,
// before the site has loaded; Enter reloads the tab once the site is unlocked.

const { esc, $, mountHost, startTicker, tickCountdowns, toast } = require("./ui");
const actions = require("./actions");
const { onRemoteChange } = require("./store");
const { fmtClock, fmtMinutes } = require("../shared/time");
const { DAY_NAMES } = require("../shared/schedule");
const { fmtUsage } = require("../shared/usage");
const { IMPULSE_PHRASES } = require("../shared/defaults");

const EXPIRED_KEY = "mindful-expired";

/** Called by the guard just before it reloads a tab whose unlock ran out. */
function markExpired() {
  try {
    sessionStorage.setItem(EXPIRED_KEY, "1");
  } catch {}
}

function takeExpiredFlag() {
  try {
    const v = sessionStorage.getItem(EXPIRED_KEY) === "1";
    sessionStorage.removeItem(EXPIRED_KEY);
    return v;
  } catch {
    return false;
  }
}

/** A random heading for this visit, never the same as the last one shown. */
function pickHeading() {
  let i = Math.floor(Math.random() * IMPULSE_PHRASES.length);
  if (i === actions.lastHeading()) i = (i + 1) % IMPULSE_PHRASES.length;
  actions.setLastHeading(i);
  return IMPULSE_PHRASES[i];
}

function whenText(ts) {
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? fmtClock(ts) : `${DAY_NAMES[d.getDay()]} ${fmtClock(ts)}`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Opened 3 times today, 24 min in total." */
function todayLine(st) {
  const n = st.unlocksToday || 0;
  const ms = st.msToday || 0;
  if (!n && ms < 60000) return "You haven't opened it yet today.";
  return `Opened ${plural(n, "time")} today, ${fmtUsage(ms)} in total.`;
}

// The big grey icon: the pause bars while you can still enter, one bar when closed.
const GLYPHS = {
  pause:
    '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="4"/><rect x="22" y="19" width="7" height="26" fill="currentColor"/><rect x="35" y="19" width="7" height="26" fill="currentColor"/></svg>',
  closed:
    '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="4"/><rect x="18" y="29" width="28" height="7" fill="currentColor"/></svg>',
};

/** Error-page layout: icon, heading, grey lines, a small error code, buttons along the bottom. */
function page({ glyph = "pause", title, lines, code, actions: buttons }) {
  return `
    ${GLYPHS[glyph]}
    <h1 class="title">${esc(title)}</h1>
    ${lines}
    ${code ? `<p class="code">${code}</p>` : ""}
    ${buttons}`;
}

/** Throw away whatever the site had started loading and leave an empty page to draw on. */
function takeOver() {
  try {
    window.stop();
  } catch {}
  const html = document.documentElement;
  html.replaceChildren();
  const head = document.createElement("head");
  head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">';
  const body = document.createElement("body");
  body.style.margin = "0";
  html.append(head, body);
  return body;
}

function showPause() {
  const reason = takeExpiredFlag() ? "expired" : null;
  const heading = pickHeading();
  const body = takeOver();
  const { root } = mountHost("mindful-pause", body);
  root.innerHTML = `<main class="pause-wrap"><div class="pause" id="view" aria-live="polite"></div></main>`;
  const view = $("#view", root);

  let status = null;
  let rafId = null;
  let refreshTimer = null;
  let leaving = false;

  const stopCountdown = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
  };

  // ---------------------------------------------------------------- views

  function renderAllowed(st) {
    view.innerHTML = page({
      title: "You're clear to go",
      lines: `<p class="wait">${esc(st.domain)} isn't paused right now.</p>`,
      actions: `<p class="actions"><button class="btn btn-lg" id="leave">Leave</button><button class="btn btn-lg btn-primary" id="continue">Continue</button></p>`,
    });
    $("#leave", root).addEventListener("click", leave);
    $("#continue", root).addEventListener("click", () => location.reload());
  }

  function renderHardblock(st) {
    const d = esc(st.domain);
    let title, line, code;
    if (st.reason === "focus") {
      title = "You're in a focus session";
      line = `${d} is closed during your focus session. It opens again in <span data-until="${st.until}"></span>.`;
      code = "ERR_FOCUS_SESSION";
    } else if (st.reason === "schedule") {
      title = "Restricted hours";
      line = `${d} is closed during restricted hours. It opens again at ${esc(whenText(st.until))}.`;
      code = "ERR_RESTRICTED_HOURS";
    } else if (st.limit === 0) {
      title = "This one stays closed";
      line = `You set ${d} to zero opens a day.`;
      code = "ERR_SITE_CLOSED";
    } else {
      title = "That's all for today";
      line = `${d} has had all its opens for today. It opens again at ${esc(whenText(st.until))}.`;
      code = "ERR_DAILY_LIMIT_REACHED";
    }
    view.innerHTML = page({
      glyph: "closed",
      title,
      lines: `<p class="wait">${line}</p>
      <p class="today">${esc(todayLine(st))}</p>`,
      code,
      actions: `<p class="actions solo"><button class="btn btn-lg btn-primary" id="leave">Leave</button></p>`,
    });
    tickCountdowns(root);
    $("#leave", root).addEventListener("click", leave);
    // Nothing is written when a block lifts (e.g. at 04:00), so re-check then.
    clearTimeout(refreshTimer);
    if (st.until) refreshTimer = setTimeout(() => refresh(true), Math.max(1000, st.until - Date.now() + 1500));
  }

  function renderPause(st) {
    const begun = actions.beginPause(st.domain);
    if (!begun.ok) {
      if (begun.status) return render({ ...st, ...begun.status });
      return;
    }
    const expired = reason === "expired";
    view.innerHTML = page({
      title: expired ? "Time's up" : heading,
      lines: `<p class="wait" id="countline">${esc(st.domain)} is paused. Wait <span id="count"></span>s to enter.</p>
      <p class="hint" id="hint"></p>
      <p class="today">${esc(todayLine(st))}</p>`,
      code: expired ? "ERR_TIME_UP" : null,
      actions: `<p class="actions" id="actions"><button class="btn btn-lg" id="stay" disabled>Enter</button><button class="btn btn-lg btn-primary" id="leave">Leave</button></p>`,
    });
    $("#leave", root).addEventListener("click", leave);
    $("#stay", root).addEventListener("click", () => renderDurations(st));
    startCountdown(begun.waitSeconds);
  }

  function startCountdown(seconds) {
    stopCountdown();
    let remaining = seconds * 1000;
    let last = performance.now();
    const count = $("#count", root);
    const countline = $("#countline", root);
    const hint = $("#hint", root);
    const stay = $("#stay", root);

    const frame = (now) => {
      const dt = Math.min(now - last, 250);
      last = now;
      // The timer only runs while the page is actually in front of you.
      const present = document.visibilityState === "visible" && document.hasFocus();
      if (present) remaining = Math.max(0, remaining - dt);

      if (remaining > 0) {
        const secs = Math.ceil(remaining / 1000);
        count.textContent = String(secs);
        stay.textContent = `Enter (${secs})`;
        hint.textContent = present ? "" : "The timer pauses while this tab isn't in front.";
      } else if (stay.disabled) {
        stay.disabled = false;
        stay.textContent = "Enter";
        count.textContent = "";
        countline.textContent = status && status.domain ? `You can enter ${status.domain} now.` : "You can enter now.";
        hint.textContent = "";
      }
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
  }

  function renderDurations(st) {
    $("#countline", root).textContent = `How long do you need on ${st.domain}?`;
    $("#hint", root).textContent = "";
    $("#actions", root).outerHTML = `
    <p class="actions dur-list" id="actions">${st.durations
      .map((m) => `<button class="btn btn-lg" data-min="${m}">${esc(fmtMinutes(m))}</button>`)
      .join("")}<button class="link-btn" id="leave2">Leave instead</button></p>`;
    $("#leave2", root).addEventListener("click", leave);
    $("#actions", root).addEventListener("click", (e) => {
      const chip = e.target.closest("[data-min]");
      if (!chip) return;
      for (const c of root.querySelectorAll("[data-min]")) c.disabled = true;
      const res = actions.requestUnlock(st.domain, Number(chip.dataset.min));
      if (res.ok) {
        stopCountdown();
        location.reload();
      } else {
        toast(root, res.error || "Couldn't unlock this site. Try again.", "error");
        refresh(true);
      }
    });
  }

  function render(st) {
    status = st;
    stopCountdown();
    clearTimeout(refreshTimer);
    document.title = `${st.domain} - Mindful`;
    if (st.mode === "allowed") return renderAllowed(st);
    if (st.mode === "hardblock") return renderHardblock(st);
    return renderPause(st);
  }

  // ---------------------------------------------------------------- actions

  function leave() {
    if (leaving) return;
    leaving = true;
    stopCountdown();
    // After a time-out, "back" would just be the same site again.
    if (reason !== "expired" && history.length > 1) history.back();
    else location.replace("about:blank");
  }

  function refresh(force = false) {
    if (leaving) return;
    const next = actions.getSiteStatus(location.href);
    if (!next) return;
    const same =
      status && next.mode === status.mode && next.reason === status.reason && next.until === status.until;
    // Don't restart a running wait just because something unrelated changed.
    if (same && !force) return;
    render(next);
  }

  startTicker(root);
  refresh(true);
  onRemoteChange(() => refresh());
  // Pending changes and focus sessions end without any tab writing, so look again now and then.
  setInterval(() => {
    actions.tick();
    refresh();
  }, 5000);
  root.addEventListener("mindful:elapsed", () => setTimeout(() => refresh(), 1200));
}

module.exports = { showPause, markExpired };
