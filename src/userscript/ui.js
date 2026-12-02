// DOM helpers. Every Mindful surface lives in its own shadow root so the page's CSS and
// scripts can't touch it; helpers take that root explicitly.

const { fmtCountdown, fmtMinutes, nextDayStart } = require("../shared/time");
const { isLoosening } = require("../shared/ops");
const { normalizePhrase, randomPhrase } = require("../shared/friction");
const actions = require("./actions");
const CSS = require("./styles.css");

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(s) {
  return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
}

const $ = (sel, root) => root.querySelector(sel);

/** Add a shadow-DOM host to the page and return { host, root } where root is a `.mf` element. */
function mountHost(id, parent = document.documentElement) {
  const host = document.createElement("div");
  host.id = id;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${CSS}</style><div class="mf"></div>`;
  parent.appendChild(host);
  return { host, root: shadow.querySelector(".mf") };
}

/** Fill every [data-until] element with its countdown. Fires "mindful:elapsed" on root when one hits zero. */
function tickCountdowns(root) {
  const now = Date.now();
  for (const el of root.querySelectorAll("[data-until]")) {
    const left = Number(el.dataset.until) - now;
    el.textContent = fmtCountdown(left);
    if (left <= 0 && !el.dataset.elapsed) {
      el.dataset.elapsed = "1";
      root.dispatchEvent(new CustomEvent("mindful:elapsed"));
    }
  }
}

/** Keeps countdowns live. */
function startTicker(root) {
  tickCountdowns(root);
  return setInterval(() => tickCountdowns(root), 500);
}

/** Run cb just after every day start (04:00), when daily counts change without anything being written. */
function onDayStart(cb) {
  setTimeout(() => {
    cb();
    onDayStart(cb);
  }, nextDayStart(Date.now()) - Date.now() + 1000);
}

let toastTimer;
function toast(root, message, kind = "info") {
  let el = $("#mf-toast", root);
  if (!el) {
    el = document.createElement("div");
    el.id = "mf-toast";
    el.className = "toast";
    el.setAttribute("role", "status");
    root.appendChild(el);
  }
  el.textContent = message;
  el.dataset.kind = kind;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3600);
}

/** Asks the user to type a commitment phrase (no pasting). Resolves to the typed phrase, or null. */
function commitModal(root, { label, cooldownMinutes, op }) {
  return new Promise((resolve) => {
    const phrase = randomPhrase(op);
    const delay =
      cooldownMinutes > 0
        ? `If you go ahead, it takes effect in ${esc(fmtMinutes(cooldownMinutes))}. You can cancel it until then.`
        : "If you go ahead, it takes effect immediately.";
    const wrap = document.createElement("div");
    wrap.className = "modal-backdrop";
    wrap.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mf-modal-title">
        <h2 id="mf-modal-title">${esc(label)}</h2>
        <p>This loosens one of your limits. ${delay}</p>
        <p>To continue, type this sentence:</p>
        <p class="phrase" aria-label="Sentence to type">${esc(phrase)}</p>
        <input class="input" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Type the sentence">
        <div class="row">
          <button type="button" class="btn" data-act="ok" disabled>Request change</button>
          <button type="button" class="btn" data-act="cancel">Cancel</button>
        </div>
      </div>`;
    root.appendChild(wrap);
    const input = $("input", wrap);
    const ok = $('[data-act="ok"]', wrap);
    const block = (e) => {
      e.preventDefault();
      toast(root, "Pasting is turned off here. Type the sentence instead.");
    };
    input.addEventListener("paste", block);
    input.addEventListener("drop", block);
    input.addEventListener("beforeinput", (e) => {
      if (e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop") block(e);
    });
    const matches = () => normalizePhrase(input.value) === normalizePhrase(phrase);
    input.addEventListener("input", () => {
      ok.disabled = !matches();
    });
    const close = (value) => {
      wrap.remove();
      resolve(value);
    };
    // Keys typed in the box must not reach the page's own shortcuts.
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") close(null);
      if (e.key === "Enter" && matches()) close(input.value);
    });
    wrap.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]");
      if (e.target === wrap || (act && act.dataset.act === "cancel")) close(null);
      else if (act && act.dataset.act === "ok" && matches()) close(input.value);
    });
    input.focus();
  });
}

/**
 * Submit an op: tightening ops go straight through, loosening ones go through the
 * commit modal first. `ctx` is the latest { state, now } from getState().
 */
async function submitOp(root, op, ctx, label) {
  let phrase;
  if (isLoosening(op, ctx.state, Date.now())) {
    phrase = await commitModal(root, { label, cooldownMinutes: ctx.state.settings.cooldownMinutes, op });
    if (phrase === null) return { ok: false, cancelled: true };
  }
  const res = actions.applyOpMsg(op, phrase);
  if (!res || !res.ok) toast(root, (res && res.error) || "Something went wrong.", "error");
  else if (res.pending) toast(root, `Change requested. It applies in ${fmtCountdown(res.pending.applyAt - Date.now())} unless you cancel it.`);
  return res || { ok: false };
}

module.exports = { esc, $, mountHost, startTicker, tickCountdowns, onDayStart, toast, commitModal, submitOp };
