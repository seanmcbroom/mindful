// Every state change goes through here. Each function re-checks the rules itself
// (the wait really elapsed, the typed phrase really matches) before touching state.

/* global GM_getValue, GM_setValue */
const { loadState, mutate } = require("./store");
const { siteStatus } = require("../shared/policy");
const { validateOp, isLoosening, applyOp, describeOp, advance } = require("../shared/ops");
const { isCommitPhrase } = require("../shared/friction");
const { hostOf, matchSite } = require("../shared/domains");
const { dayKey } = require("../shared/time");
const { DEV } = require("../shared/defaults");
const { usageToday, creditUsage } = require("../shared/usage");

// One token per page load: a wait belongs to the page that started it.
const TOKEN = Math.random().toString(36).slice(2);
const pauseKey = (domain) => `${TOKEN}:${domain}`;

function allowedDurations(settings) {
  return DEV ? [1, ...settings.unlockDurations.filter((m) => m !== 1)] : settings.unlockDurations;
}

/** Bring stored state forward (apply due changes, drop expired unlocks) and save it. */
function tick(now = Date.now()) {
  return mutate((draft) => ({ state: advance(draft, now) })).state;
}

function getState() {
  const now = Date.now();
  return { state: advance(loadState(), now), now };
}

function domainForUrl(state, url) {
  return matchSite(hostOf(url), state.settings.sites);
}

/** Status of the listed site `url` belongs to, with what the pause page needs; null if unlisted. */
function getSiteStatus(url) {
  const { state, now } = getState();
  const domain = domainForUrl(state, url);
  if (!domain) return null;
  const status = siteStatus(state, domain, now);
  return {
    ...status,
    msToday: usageToday(state, domain, now),
    durations: allowedDurations(state.settings),
    now,
  };
}

function beginPause(domain) {
  const now = Date.now();
  return mutate((draft) => {
    const state = advance(draft, now);
    const status = siteStatus(state, domain, now);
    if (status.mode !== "pause") return { state, result: { ok: false, status } };
    state.runtime.pauseStarts[pauseKey(domain)] = now;
    return { state, result: { ok: true, waitSeconds: status.waitSeconds } };
  }).result;
}

function requestUnlock(domain, minutes) {
  const now = Date.now();
  return mutate((draft) => {
    const state = advance(draft, now);
    const status = siteStatus(state, domain, now);
    if (status.mode !== "pause") return { state, result: { ok: false, error: "This site can't be unlocked right now." } };
    if (!allowedDurations(state.settings).includes(minutes)) {
      return { state, result: { ok: false, error: "That duration isn't available." } };
    }
    const key = pauseKey(domain);
    const started = state.runtime.pauseStarts[key];
    // Small tolerance for timer jitter.
    if (!started || now - started < status.waitSeconds * 1000 - 750) {
      return { state, result: { ok: false, error: "Finish the wait first." } };
    }
    delete state.runtime.pauseStarts[key];
    state.runtime.unlocks[domain] = now + minutes * 60000;
    const day = dayKey(now);
    state.stats[day] = { ...(state.stats[day] || {}), [domain]: status.unlocksToday + 1 };
    return { state, result: { ok: true, until: state.runtime.unlocks[domain] } };
  }).result;
}

function applyOpMsg(op, phrase) {
  const now = Date.now();
  return mutate((draft) => {
    const state = advance(draft, now);
    const error = validateOp(op, state);
    if (error) return { state, result: { ok: false, error } };

    if (!isLoosening(op, state, now)) {
      return { state: applyOp(state, op, now), result: { ok: true, applied: true } };
    }
    if (!isCommitPhrase(phrase, op)) {
      return { state, result: { ok: false, error: "The phrase didn't match.", needsPhrase: true } };
    }
    const dupe = state.runtime.pending.find((p) => JSON.stringify(p.op) === JSON.stringify(op));
    if (dupe) return { state, result: { ok: true, pending: dupe } };

    const cooldown = state.settings.cooldownMinutes * 60000;
    if (cooldown === 0) return { state: applyOp(state, op, now), result: { ok: true, applied: true } };

    const entry = {
      id: `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      op,
      label: describeOp(op, state),
      createdAt: now,
      applyAt: now + cooldown,
    };
    state.runtime.pending.push(entry);
    return { state, result: { ok: true, pending: entry } };
  }).result;
}

function cancelPending(id) {
  mutate((draft) => {
    draft.runtime.pending = draft.runtime.pending.filter((p) => p.id !== id);
  });
  return { ok: true };
}

/** Add the time since `since` on `domain` to today's usage. */
function creditTime(domain, since, now = Date.now()) {
  mutate((draft) => ({ state: creditUsage(draft, domain, since, now) }));
}

// The last pause-page heading is remembered so the same one never shows twice in a row.
const lastHeading = () => GM_getValue("lastHeading", -1);
const setLastHeading = (i) => GM_setValue("lastHeading", i);

module.exports = {
  tick,
  getState,
  getSiteStatus,
  domainForUrl,
  beginPause,
  requestUnlock,
  applyOpMsg,
  cancelPending,
  creditTime,
  lastHeading,
  setLastHeading,
};
