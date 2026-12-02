// State persistence in Tampermonkey storage (shared by every site the script runs on).
// All reads and writes are synchronous, so a read-modify-write inside one tab is atomic.

/* global GM_getValue, GM_setValue, GM_addValueChangeListener */
const { DEFAULT_SETTINGS, DEFAULT_RUNTIME } = require("../shared/defaults");

const KEY = "state";

function loadState() {
  const raw = GM_getValue(KEY, null) || {};
  return {
    settings: { ...structuredClone(DEFAULT_SETTINGS), ...(raw.settings || {}) },
    runtime: { ...structuredClone(DEFAULT_RUNTIME), ...(raw.runtime || {}) },
    stats: raw.stats || {},
    usage: raw.usage || {},
  };
}

/**
 * Run fn(draft) against freshly loaded state. fn may mutate the draft in place or
 * return { state, result }. Saves only if something changed. Returns { state, result }.
 */
function mutate(fn) {
  const draft = loadState();
  const before = JSON.stringify(draft);
  const out = fn(draft);
  const isEnvelope = out && typeof out === "object" && "state" in out;
  const state = isEnvelope ? out.state : draft;
  const result = isEnvelope ? out.result : out;
  if (JSON.stringify(state) !== before) GM_setValue(KEY, state);
  return { state, result };
}

/** Call cb when another tab changes the state. */
function onRemoteChange(cb) {
  GM_addValueChangeListener(KEY, (_name, _old, _new, remote) => {
    if (remote) cb();
  });
}

module.exports = { loadState, mutate, onRemoteChange };
