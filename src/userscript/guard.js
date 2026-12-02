// What runs on a listed site that is currently allowed: credit time spent, send the tab back to
// the pause page when the unlock ends (or the site becomes blocked), and show the time left.

const actions = require("./actions");
const { onRemoteChange } = require("./store");
const { siteStatus } = require("../shared/policy");
const { fmtCountdown } = require("../shared/time");
const { markExpired } = require("./pause");
const { mountHost, $ } = require("./ui");
const { togglePanel } = require("./panel");

const FLUSH_MS = 15000;
const CHECK_MS = 5000;

const present = () => document.visibilityState === "visible" && document.hasFocus();

function startGuard(domain) {
  // ---- time spent: this tab times itself while it is the page in front.
  let since = present() ? Date.now() : null;

  function flush() {
    const now = Date.now();
    if (since !== null) actions.creditTime(domain, since, now);
    since = present() ? now : null;
  }
  setInterval(flush, FLUSH_MS);
  for (const [target, event] of [[document, "visibilitychange"], [window, "focus"], [window, "blur"], [window, "pagehide"]]) {
    target.addEventListener(event, flush);
  }

  // ---- enforcement: back to the pause page when the site stops being allowed.
  const hadUnlock = () => {
    const { state, now } = actions.getState();
    return !!state.runtime.unlocks[domain] && state.runtime.unlocks[domain] > now;
  };
  let unlocked = hadUnlock();
  let reloading = false;

  function check() {
    if (reloading) return;
    actions.tick();
    const { state, now } = actions.getState();
    const status = siteStatus(state, domain, now);
    if (status.mode === "allowed") {
      unlocked = status.reason === "unlocked";
      updateChip(status);
      return;
    }
    reloading = true;
    flush();
    // Distinguish "your time ran out" from "this site just became blocked".
    if (status.mode === "pause" && unlocked) markExpired();
    location.reload();
  }
  setInterval(check, CHECK_MS);
  onRemoteChange(check);

  // ---- a small chip with the time left on this unlock; click it to open the panel.
  let chip = null;
  function updateChip(status) {
    if (status.reason !== "unlocked") {
      if (chip) chip.host.hidden = true;
      return;
    }
    if (!document.body) return; // too early; the next check will draw it
    if (!chip) {
      chip = mountHost("mindful-chip", document.body);
      chip.root.innerHTML = `<div class="chip-corner"><button class="btn btn-sm" type="button" title="Mindful"></button></div>`;
      $("button", chip.root).addEventListener("click", togglePanel);
    }
    chip.host.hidden = false;
    $("button", chip.root).textContent = fmtCountdown(status.until - Date.now());
  }
  setInterval(() => {
    if (chip && !chip.host.hidden) {
      const { state, now } = actions.getState();
      const status = siteStatus(state, domain, now);
      if (status.reason === "unlocked") $("button", chip.root).textContent = fmtCountdown(status.until - now);
    }
  }, 1000);

  check();
}

module.exports = { startGuard };
