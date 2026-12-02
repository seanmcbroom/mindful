// Userscript entry. Runs at document-start on every page: if the page belongs to a listed site that
// isn't currently allowed, the pause page takes the tab over before the site loads.

/* global GM_registerMenuCommand */
const actions = require("./actions");
const { siteStatus } = require("../shared/policy");
const { showPause } = require("./pause");
const { startGuard } = require("./guard");
const { togglePanel } = require("./panel");

function main() {
  if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand("Mindful settings", togglePanel);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyM") {
        e.preventDefault();
        togglePanel();
      }
    },
    true
  );

  const { state, now } = { state: actions.tick(), now: Date.now() };
  const domain = actions.domainForUrl(state, location.href);
  if (!domain) return;

  if (siteStatus(state, domain, now).mode === "allowed") startGuard(domain);
  else showPause();
}

try {
  main();
} catch (e) {
  console.error("[mindful]", e);
}
