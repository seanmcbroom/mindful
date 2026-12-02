// Time spent on listed sites. Each tab times itself while it is the visible, focused page of a
// listed site and credits the elapsed time to usage[day][domain] on a regular flush.

const { dayKey, fmtMinutes } = require("./time");

// Tabs flush every few seconds, so a longer gap means the computer was asleep. Cap what a
// single credit can add so that time isn't counted.
const MAX_SEGMENT_MS = 2 * 60 * 1000;

/** Add the time since `since` (capped) to today's usage of `domain`. Pure. */
function creditUsage(state, domain, since, now) {
  const ms = since === null || now <= since ? 0 : Math.min(now - since, MAX_SEGMENT_MS);
  if (!domain || ms <= 0) return state;
  const s = structuredClone(state);
  s.usage = s.usage || {};
  const day = dayKey(now);
  const today = s.usage[day] || {};
  s.usage[day] = { ...today, [domain]: (today[domain] || 0) + ms };
  return s;
}

/** Milliseconds spent on `domain` today. */
function usageToday(state, domain, now) {
  const day = (state.usage || {})[dayKey(now)] || {};
  return day[domain] || 0;
}

/** "under a minute", "12 min", "1 h 5 min" */
function fmtUsage(ms) {
  if (ms < 60000) return ms > 0 ? "under a minute" : "0 min";
  return fmtMinutes(Math.round(ms / 60000));
}

/** Short form for lists: "3 opens, 24 min today" / "not opened today". */
function todaySummary(opens, ms) {
  if (!opens && ms < 60000) return "not opened today";
  return `${opens} open${opens === 1 ? "" : "s"}, ${fmtUsage(ms)} today`;
}

module.exports = { MAX_SEGMENT_MS, creditUsage, usageToday, fmtUsage, todaySummary };
