// ==UserScript==
// @name         Mindful
// @namespace    mindful
// @version      0.1.0
// @description  A short wait in front of the sites you open on autopilot.
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @updateURL    https://raw.githubusercontent.com/seanmcbroom/mindful/main/dist/mindful.user.js
// @downloadURL  https://raw.githubusercontent.com/seanmcbroom/mindful/main/dist/mindful.user.js
// ==/UserScript==

(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };

  // src/shared/defaults.js
  var require_defaults = __commonJS({
    "src/shared/defaults.js"(exports, module) {
      var DEV = false;
      var DEFAULT_SETTINGS = {
        sites: [],
        // [{ domain, dailyLimit: null | integer >= 0 }] (null = use default)
        defaultDailyLimit: 5,
        // null = no limit
        schedules: [],
        // [{ id, days: [0-6], start: "HH:MM", end: "HH:MM", sites: "all" | [domain] }]
        wait: 5,
        // seconds to wait before Enter unlocks (the same every time)
        cooldownMinutes: 10,
        // delay before a loosening change takes effect
        unlockDurations: [5, 10, 15, 30]
        // minutes offered after "Enter"
      };
      var DEFAULT_RUNTIME = {
        unlocks: {},
        // { [domain]: expiresAt }
        focus: null,
        // { endsAt }
        paused: null,
        // { until: number | null }  (null until = turned off)
        pending: [],
        // [{ id, op, applyAt, createdAt }]
        pauseStarts: {}
        // { ["<page token>:<domain>"]: startedAt }
      };
      var DEV_MINUTE = DEV ? [1] : [];
      var CHOICES = {
        unlockDurations: [...DEV_MINUTE, 5, 10, 15, 20, 30, 45, 60],
        focusMinutes: [...DEV_MINUTE, 25, 50, 90],
        cooldownMinutes: [...DEV_MINUTE, 5, 10, 15, 30, 60, 120],
        wait: [3, 5, 10, 15, 20, 30],
        dailyLimit: [0, 1, 2, 3, 5, 10, 20, 50],
        pauseMinutes: [15, 60, 240]
      };
      var COMMIT_PHRASES = [
        "I am choosing to spend my attention here on purpose",
        "This is my time and I am deciding how to use it",
        "I have thought about this and I still want it",
        "My attention is worth protecting and I choose this anyway",
        "I am not on autopilot right now"
      ];
      var REMOVE_SITE_PHRASES = [
        "I want {site} to open without asking",
        "I trust myself with {site} now",
        "{site} does not need a pause anymore",
        "I am removing {site} on purpose",
        "I have thought about this and {site} can go",
        "I will not miss the pause on {site}",
        "Removing {site} is a decision not a reflex",
        "I know how much time {site} takes",
        "I am fine with {site} opening straight away",
        "This is not an impulse and {site} can come off the list",
        "Future me is okay with {site} coming off the list",
        "I am sure about letting {site} back in"
      ];
      var IMPULSE_PHRASES = [
        "This may be an impulse",
        "Did you mean to come here?",
        "Is this on purpose?",
        "Was that a reflex?",
        "What were you about to do?",
        "Still want to go in?",
        "Is now the time?",
        "Do you need this right now?",
        "Just checking in",
        "Take a second",
        "Could this wait?",
        "What are you looking for?",
        "Hands faster than your head?",
        "You might not need this",
        "Habit or choice?",
        "Is there something else you meant to do?"
      ];
      var SUGGESTED_SITES = [
        "youtube.com",
        "tiktok.com",
        "instagram.com",
        "x.com",
        "reddit.com",
        "facebook.com",
        "twitch.tv",
        "netflix.com"
      ];
      module.exports = {
        DEV,
        DEFAULT_SETTINGS,
        DEFAULT_RUNTIME,
        CHOICES,
        COMMIT_PHRASES,
        REMOVE_SITE_PHRASES,
        IMPULSE_PHRASES,
        SUGGESTED_SITES
      };
    }
  });

  // src/userscript/store.js
  var require_store = __commonJS({
    "src/userscript/store.js"(exports, module) {
      var { DEFAULT_SETTINGS, DEFAULT_RUNTIME } = require_defaults();
      var KEY = "state";
      function loadState() {
        const raw = GM_getValue(KEY, null) || {};
        return {
          settings: { ...structuredClone(DEFAULT_SETTINGS), ...raw.settings || {} },
          runtime: { ...structuredClone(DEFAULT_RUNTIME), ...raw.runtime || {} },
          stats: raw.stats || {},
          usage: raw.usage || {}
        };
      }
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
      function onRemoteChange(cb) {
        GM_addValueChangeListener(KEY, (_name, _old, _new, remote) => {
          if (remote) cb();
        });
      }
      module.exports = { loadState, mutate, onRemoteChange };
    }
  });

  // src/shared/time.js
  var require_time = __commonJS({
    "src/shared/time.js"(exports, module) {
      var pad = (n) => String(n).padStart(2, "0");
      var DAY_START_HOUR = 4;
      function dayKey(now) {
        const d = new Date(now);
        if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      }
      function nextDayStart(now) {
        const d = new Date(now);
        d.setHours(DAY_START_HOUR, 0, 0, 0);
        if (d.getTime() <= now) d.setDate(d.getDate() + 1);
        return d.getTime();
      }
      function parseHM(s) {
        const m = /^(\d{1,2}):(\d{2})$/.exec(String(s));
        if (!m) return null;
        const h = Number(m[1]);
        const min = Number(m[2]);
        if (h > 23 || min > 59) return null;
        return h * 60 + min;
      }
      function fmtClock(ts) {
        const d = new Date(ts);
        return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
      function fmtCountdown(ms) {
        const total = Math.max(0, Math.ceil(ms / 1e3));
        const h = Math.floor(total / 3600);
        const m = Math.floor(total % 3600 / 60);
        const s = total % 60;
        return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
      }
      function fmtMinutes(min) {
        if (min < 60) return `${min} min`;
        const h = Math.floor(min / 60);
        const m = min % 60;
        return m ? `${h} h ${m} min` : `${h} h`;
      }
      module.exports = { pad, DAY_START_HOUR, dayKey, nextDayStart, parseHM, fmtClock, fmtCountdown, fmtMinutes };
    }
  });

  // src/shared/schedule.js
  var require_schedule = __commonJS({
    "src/shared/schedule.js"(exports, module) {
      var { parseHM } = require_time();
      var DAY_MIN = 1440;
      var WEEK_MIN = 7 * DAY_MIN;
      var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      function windowLength(s) {
        const st = parseHM(s.start);
        const en = parseHM(s.end);
        if (st === null || en === null) return 0;
        return en > st ? en - st : en + DAY_MIN - st;
      }
      function activeWindowDay(s, now) {
        const st = parseHM(s.start);
        const len = windowLength(s);
        if (st === null || len === 0 || !Array.isArray(s.days)) return null;
        const d = new Date(now);
        const minutes = d.getHours() * 60 + d.getMinutes();
        for (const back of [0, 1]) {
          const day = (d.getDay() - back + 7) % 7;
          if (!s.days.includes(day)) continue;
          const offset = minutes + back * DAY_MIN - st;
          if (offset >= 0 && offset < len) {
            return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
          }
        }
        return null;
      }
      function isScheduleActive(s, now) {
        return activeWindowDay(s, now) !== null;
      }
      function activeUntil(s, now) {
        const dayStart = activeWindowDay(s, now);
        if (dayStart === null) return null;
        const d = new Date(dayStart);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, parseHM(s.start) + windowLength(s)).getTime();
      }
      function scheduleCovers(s, domain) {
        return s.sites === "all" || Array.isArray(s.sites) && s.sites.includes(domain);
      }
      function activeRestriction(schedules, domain, now) {
        const relevant = (schedules || []).filter((s) => scheduleCovers(s, domain));
        let until = null;
        let t = now;
        for (let i = 0; i < 16; i++) {
          let next = null;
          for (const s of relevant) {
            const end = activeUntil(s, t);
            if (end !== null && (next === null || end > next)) next = end;
          }
          if (next === null || next <= t) break;
          until = next;
          t = next;
        }
        return until;
      }
      function weekCoverage(s) {
        const out = new Uint8Array(WEEK_MIN);
        const st = parseHM(s.start);
        const len = windowLength(s);
        if (st === null || !Array.isArray(s.days)) return out;
        for (const day of s.days) {
          for (let i = 0; i < len; i++) out[(day * DAY_MIN + st + i) % WEEK_MIN] = 1;
        }
        return out;
      }
      function scheduleContains(b, a) {
        const ca = weekCoverage(a);
        const cb = weekCoverage(b);
        for (let i = 0; i < WEEK_MIN; i++) if (ca[i] && !cb[i]) return false;
        if (b.sites === "all") return true;
        if (a.sites === "all") return false;
        return a.sites.every((d) => b.sites.includes(d));
      }
      function validateSchedule(s) {
        if (!s || typeof s !== "object") return "Invalid schedule";
        if (typeof s.id !== "string" || !s.id) return "Schedule needs an id";
        if (!Array.isArray(s.days) || s.days.length === 0) return "Pick at least one day";
        if (!s.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return "Invalid day";
        if (parseHM(s.start) === null || parseHM(s.end) === null) return "Invalid time";
        if (s.sites !== "all" && !(Array.isArray(s.sites) && s.sites.length > 0 && s.sites.every((d) => typeof d === "string"))) {
          return "Pick at least one site";
        }
        return null;
      }
      function describeSchedule(s) {
        const days = [...s.days].sort((a, b) => a - b);
        let dayText;
        if (days.length === 7) dayText = "Every day";
        else if (days.join() === "1,2,3,4,5") dayText = "Weekdays";
        else if (days.join() === "0,6") dayText = "Weekends";
        else dayText = days.map((d) => DAY_NAMES[d]).join(", ");
        const sites = s.sites === "all" ? "all sites" : s.sites.join(", ");
        return `${dayText} ${s.start}\u2013${s.end}, ${sites}`;
      }
      module.exports = {
        DAY_NAMES,
        isScheduleActive,
        activeUntil,
        scheduleCovers,
        activeRestriction,
        scheduleContains,
        validateSchedule,
        describeSchedule
      };
    }
  });

  // src/shared/policy.js
  var require_policy = __commonJS({
    "src/shared/policy.js"(exports, module) {
      var { dayKey, nextDayStart } = require_time();
      var { activeRestriction } = require_schedule();
      function effectiveLimit(settings, domain) {
        const site = settings.sites.find((s) => s.domain === domain);
        if (site && site.dailyLimit !== null && site.dailyLimit !== void 0) return site.dailyLimit;
        return settings.defaultDailyLimit;
      }
      function limitValue(limit) {
        return limit === null || limit === void 0 ? Infinity : limit;
      }
      function isPaused(runtime, now) {
        return !!runtime.paused && (runtime.paused.until === null || runtime.paused.until > now);
      }
      function isFocusing(runtime, now) {
        return !!runtime.focus && runtime.focus.endsAt > now;
      }
      function unlocksToday(stats, domain, now) {
        const day = stats && stats[dayKey(now)];
        return day && day[domain] || 0;
      }
      function siteStatus2(state, domain, now) {
        const { settings, runtime, stats } = state;
        const count = unlocksToday(stats, domain, now);
        const limit = effectiveLimit(settings, domain);
        const base = {
          domain,
          unlocksToday: count,
          limit,
          waitSeconds: settings.wait,
          until: null,
          reason: null
        };
        if (!settings.sites.some((s) => s.domain === domain)) return { ...base, mode: "allowed", reason: "unlisted" };
        if (isPaused(runtime, now)) return { ...base, mode: "allowed", reason: "paused", until: runtime.paused.until };
        if (isFocusing(runtime, now)) return { ...base, mode: "hardblock", reason: "focus", until: runtime.focus.endsAt };
        const restrictedUntil = activeRestriction(settings.schedules, domain, now);
        if (restrictedUntil !== null) return { ...base, mode: "hardblock", reason: "schedule", until: restrictedUntil };
        const unlockedUntil = runtime.unlocks[domain];
        if (unlockedUntil && unlockedUntil > now) return { ...base, mode: "allowed", reason: "unlocked", until: unlockedUntil };
        if (count >= limitValue(limit)) return { ...base, mode: "hardblock", reason: "limit", until: nextDayStart(now) };
        return { ...base, mode: "pause" };
      }
      module.exports = { effectiveLimit, limitValue, isPaused, isFocusing, unlocksToday, siteStatus: siteStatus2 };
    }
  });

  // src/shared/domains.js
  var require_domains = __commonJS({
    "src/shared/domains.js"(exports, module) {
      var HOST_RE = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
      function normalizeDomain(input) {
        if (typeof input !== "string") return null;
        let s = input.trim().toLowerCase();
        if (!s) return null;
        if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = "http://" + s;
        let host;
        try {
          host = new URL(s).hostname;
        } catch {
          return null;
        }
        host = host.replace(/\.$/, "").replace(/^www\./, "");
        return HOST_RE.test(host) ? host : null;
      }
      function hostOf(url) {
        if (typeof url !== "string") return null;
        try {
          const u = new URL(url);
          if (u.protocol !== "http:" && u.protocol !== "https:") return null;
          return u.hostname.toLowerCase().replace(/\.$/, "");
        } catch {
          return null;
        }
      }
      function coversHost(domain, host) {
        return host === domain || host.endsWith("." + domain);
      }
      function matchSite(host, sites) {
        if (!host) return null;
        let best = null;
        for (const s of sites) {
          if (coversHost(s.domain, host) && (!best || s.domain.length > best.length)) best = s.domain;
        }
        return best;
      }
      function escapeRegex(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      function toRegexFilter(domain) {
        return "^https?://([^/?#]*\\.)?" + escapeRegex(domain) + "([:/?#].*)?$";
      }
      module.exports = { normalizeDomain, hostOf, coversHost, matchSite, toRegexFilter };
    }
  });

  // src/shared/ops.js
  var require_ops = __commonJS({
    "src/shared/ops.js"(exports, module) {
      var { normalizeDomain, coversHost } = require_domains();
      var { scheduleContains, validateSchedule, describeSchedule } = require_schedule();
      var { effectiveLimit, limitValue, isPaused, isFocusing } = require_policy();
      var { dayKey, fmtMinutes } = require_time();
      var isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
      var SETTING_RULES = {
        defaultDailyLimit: {
          valid: (v) => v === null || isInt(v, 0, 1e3),
          loosens: (o, n) => limitValue(n) > limitValue(o),
          label: (v) => `Default daily opens: ${v === null ? "no limit" : v}`
        },
        wait: {
          valid: (v) => isInt(v, 0, 3600),
          loosens: (o, n) => n < o,
          label: (v) => `Wait before Enter: ${v}s`
        },
        cooldownMinutes: {
          valid: (v) => isInt(v, 0, 1440),
          loosens: (o, n) => n < o,
          label: (v) => `Cooldown for loosening changes: ${fmtMinutes(v)}`
        },
        unlockDurations: {
          valid: (v) => Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every((x) => isInt(x, 1, 240)),
          loosens: (o, n) => Math.max(...n) > Math.max(...o),
          label: (v) => `Time options when entering: ${v.join(", ")} min`
        }
      };
      function validateOp(op, state) {
        if (!op || typeof op.type !== "string") return "Invalid change";
        const { settings } = state;
        switch (op.type) {
          case "addSite": {
            const d = normalizeDomain(op.domain);
            if (!d) return "That doesn't look like a website address";
            const parent = settings.sites.find((s) => coversHost(s.domain, d));
            if (parent) return parent.domain === d ? `${d} is already on your list` : `Already covered by ${parent.domain}`;
            return null;
          }
          case "removeSite":
            return settings.sites.some((s) => s.domain === op.domain) ? null : "That site isn't on your list";
          case "setDailyLimit":
            if (!settings.sites.some((s) => s.domain === op.domain)) return "That site isn't on your list";
            return op.value === null || isInt(op.value, 0, 1e3) ? null : "Invalid limit";
          case "addSchedule":
          case "updateSchedule": {
            const err = validateSchedule(op.schedule);
            if (err) return err;
            const exists = settings.schedules.some((s) => s.id === op.schedule.id);
            if (op.type === "addSchedule" && exists) return "Schedule already exists";
            if (op.type === "updateSchedule" && !exists) return "Schedule not found";
            return null;
          }
          case "removeSchedule":
            return settings.schedules.some((s) => s.id === op.id) ? null : "Schedule not found";
          case "setSetting": {
            const rule = SETTING_RULES[op.key];
            if (!rule) return "Unknown setting";
            return rule.valid(op.value) ? null : "Invalid value";
          }
          case "pauseProtection":
            return op.minutes === null || isInt(op.minutes, 1, 7 * 1440) ? null : "Invalid duration";
          case "startFocus":
            return isInt(op.minutes, 1, 600) ? null : "Invalid duration";
          case "resumeProtection":
          case "endFocus":
            return null;
          default:
            return "Unknown change";
        }
      }
      function isLoosening(op, state, now) {
        const { settings, runtime } = state;
        switch (op.type) {
          case "addSite":
          case "addSchedule":
          case "startFocus":
          case "resumeProtection":
            return false;
          case "removeSite":
          case "removeSchedule":
            return true;
          case "setDailyLimit": {
            const before = effectiveLimit(settings, op.domain);
            const after = op.value === null ? settings.defaultDailyLimit : op.value;
            return limitValue(after) > limitValue(before);
          }
          case "updateSchedule": {
            const existing = settings.schedules.find((s) => s.id === op.schedule.id);
            return !existing || !scheduleContains(op.schedule, existing);
          }
          case "setSetting": {
            const rule = SETTING_RULES[op.key];
            return !!rule && rule.loosens(settings[op.key], op.value);
          }
          case "pauseProtection": {
            if (!isPaused(runtime, now)) return true;
            const current = runtime.paused.until === null ? Infinity : runtime.paused.until;
            const next = op.minutes === null ? Infinity : now + op.minutes * 6e4;
            return next > current;
          }
          case "endFocus":
            return isFocusing(runtime, now);
          default:
            return true;
        }
      }
      function applyOp(state, op, now) {
        const s = structuredClone(state);
        const { settings, runtime } = s;
        switch (op.type) {
          case "addSite": {
            const d = normalizeDomain(op.domain);
            if (!d || settings.sites.some((x) => coversHost(x.domain, d))) break;
            settings.sites.push({ domain: d, dailyLimit: null });
            settings.sites.sort((a, b) => a.domain.localeCompare(b.domain));
            break;
          }
          case "removeSite": {
            settings.sites = settings.sites.filter((x) => x.domain !== op.domain);
            delete runtime.unlocks[op.domain];
            settings.schedules = settings.schedules.map((sch) => Array.isArray(sch.sites) ? { ...sch, sites: sch.sites.filter((d) => d !== op.domain) } : sch).filter((sch) => sch.sites === "all" || sch.sites.length > 0);
            break;
          }
          case "setDailyLimit": {
            const site = settings.sites.find((x) => x.domain === op.domain);
            if (site) site.dailyLimit = op.value;
            break;
          }
          case "addSchedule":
            if (!settings.schedules.some((x) => x.id === op.schedule.id)) settings.schedules.push(structuredClone(op.schedule));
            break;
          case "updateSchedule":
            settings.schedules = settings.schedules.map((x) => x.id === op.schedule.id ? structuredClone(op.schedule) : x);
            break;
          case "removeSchedule":
            settings.schedules = settings.schedules.filter((x) => x.id !== op.id);
            break;
          case "setSetting":
            settings[op.key] = op.key === "unlockDurations" ? [...new Set(op.value)].sort((a, b) => a - b) : op.value;
            break;
          case "pauseProtection":
            runtime.paused = { until: op.minutes === null ? null : now + op.minutes * 6e4 };
            break;
          case "resumeProtection":
            runtime.paused = null;
            break;
          case "startFocus": {
            const endsAt = now + op.minutes * 6e4;
            runtime.focus = { endsAt: Math.max(endsAt, runtime.focus && runtime.focus.endsAt || 0) };
            break;
          }
          case "endFocus":
            runtime.focus = null;
            break;
        }
        return s;
      }
      function describeOp(op, state) {
        switch (op.type) {
          case "addSite":
            return `Block ${op.domain}`;
          case "removeSite":
            return `Remove ${op.domain} from your list`;
          case "setDailyLimit":
            return `Daily opens for ${op.domain}: ${op.value === null ? "use default" : op.value}`;
          case "addSchedule":
            return `Add restricted hours: ${describeSchedule(op.schedule)}`;
          case "updateSchedule":
            return `Change restricted hours to ${describeSchedule(op.schedule)}`;
          case "removeSchedule": {
            const existing = state && state.settings.schedules.find((s) => s.id === op.id);
            return existing ? `Remove restricted hours: ${describeSchedule(existing)}` : "Remove restricted hours";
          }
          case "setSetting":
            return SETTING_RULES[op.key] ? SETTING_RULES[op.key].label(op.value) : "Change a setting";
          case "pauseProtection":
            return op.minutes === null ? "Turn protection off" : `Pause protection for ${fmtMinutes(op.minutes)}`;
          case "resumeProtection":
            return "Resume protection";
          case "startFocus":
            return `Focus for ${fmtMinutes(op.minutes)}`;
          case "endFocus":
            return "End the focus session early";
          default:
            return "Change";
        }
      }
      var PAUSE_START_TTL = 6 * 3600 * 1e3;
      var STATS_DAYS = 7;
      function advance(state, now) {
        let s = structuredClone(state);
        const due = s.runtime.pending.filter((p) => p.applyAt <= now).sort((a, b) => a.applyAt - b.applyAt);
        if (due.length) {
          s.runtime.pending = s.runtime.pending.filter((p) => p.applyAt > now);
          for (const p of due) {
            if (!validateOp(p.op, s)) s = applyOp(s, p.op, p.applyAt);
          }
        }
        const { runtime } = s;
        for (const [d, t] of Object.entries(runtime.unlocks)) if (t <= now) delete runtime.unlocks[d];
        if (runtime.focus && runtime.focus.endsAt <= now) runtime.focus = null;
        if (runtime.paused && runtime.paused.until !== null && runtime.paused.until <= now) runtime.paused = null;
        for (const [k, t] of Object.entries(runtime.pauseStarts)) if (now - t > PAUSE_START_TTL) delete runtime.pauseStarts[k];
        const oldest = dayKey(now - (STATS_DAYS - 1) * 864e5);
        for (const k of Object.keys(s.stats)) if (k < oldest) delete s.stats[k];
        for (const k of Object.keys(s.usage || {})) if (k < oldest) delete s.usage[k];
        return s;
      }
      module.exports = { SETTING_RULES, validateOp, isLoosening, applyOp, describeOp, advance };
    }
  });

  // src/shared/friction.js
  var require_friction = __commonJS({
    "src/shared/friction.js"(exports, module) {
      var { COMMIT_PHRASES, REMOVE_SITE_PHRASES } = require_defaults();
      function normalizePhrase(s) {
        return String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
      }
      function phrasesFor(op) {
        if (op && op.type === "removeSite" && op.domain) {
          return REMOVE_SITE_PHRASES.map((p) => p.replace("{site}", op.domain));
        }
        return COMMIT_PHRASES;
      }
      function isCommitPhrase(typed, op) {
        const t = normalizePhrase(typed);
        return t.length > 0 && phrasesFor(op).some((p) => normalizePhrase(p) === t);
      }
      function randomPhrase(op) {
        const list = phrasesFor(op);
        return list[Math.floor(Math.random() * list.length)];
      }
      module.exports = { normalizePhrase, phrasesFor, isCommitPhrase, randomPhrase };
    }
  });

  // src/shared/usage.js
  var require_usage = __commonJS({
    "src/shared/usage.js"(exports, module) {
      var { dayKey, fmtMinutes } = require_time();
      var MAX_SEGMENT_MS = 2 * 60 * 1e3;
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
      function usageToday(state, domain, now) {
        const day = (state.usage || {})[dayKey(now)] || {};
        return day[domain] || 0;
      }
      function fmtUsage(ms) {
        if (ms < 6e4) return ms > 0 ? "under a minute" : "0 min";
        return fmtMinutes(Math.round(ms / 6e4));
      }
      function todaySummary(opens, ms) {
        if (!opens && ms < 6e4) return "not opened today";
        return `${opens} open${opens === 1 ? "" : "s"}, ${fmtUsage(ms)} today`;
      }
      module.exports = { MAX_SEGMENT_MS, creditUsage, usageToday, fmtUsage, todaySummary };
    }
  });

  // src/userscript/actions.js
  var require_actions = __commonJS({
    "src/userscript/actions.js"(exports, module) {
      var { loadState, mutate } = require_store();
      var { siteStatus: siteStatus2 } = require_policy();
      var { validateOp, isLoosening, applyOp, describeOp, advance } = require_ops();
      var { isCommitPhrase } = require_friction();
      var { hostOf, matchSite } = require_domains();
      var { dayKey } = require_time();
      var { DEV } = require_defaults();
      var { usageToday, creditUsage } = require_usage();
      var TOKEN = Math.random().toString(36).slice(2);
      var pauseKey = (domain) => `${TOKEN}:${domain}`;
      function allowedDurations(settings) {
        return DEV ? [1, ...settings.unlockDurations.filter((m) => m !== 1)] : settings.unlockDurations;
      }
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
      function getSiteStatus(url) {
        const { state, now } = getState();
        const domain = domainForUrl(state, url);
        if (!domain) return null;
        const status = siteStatus2(state, domain, now);
        return {
          ...status,
          msToday: usageToday(state, domain, now),
          durations: allowedDurations(state.settings),
          now
        };
      }
      function beginPause(domain) {
        const now = Date.now();
        return mutate((draft) => {
          const state = advance(draft, now);
          const status = siteStatus2(state, domain, now);
          if (status.mode !== "pause") return { state, result: { ok: false, status } };
          state.runtime.pauseStarts[pauseKey(domain)] = now;
          return { state, result: { ok: true, waitSeconds: status.waitSeconds } };
        }).result;
      }
      function requestUnlock(domain, minutes) {
        const now = Date.now();
        return mutate((draft) => {
          const state = advance(draft, now);
          const status = siteStatus2(state, domain, now);
          if (status.mode !== "pause") return { state, result: { ok: false, error: "This site can't be unlocked right now." } };
          if (!allowedDurations(state.settings).includes(minutes)) {
            return { state, result: { ok: false, error: "That duration isn't available." } };
          }
          const key = pauseKey(domain);
          const started = state.runtime.pauseStarts[key];
          if (!started || now - started < status.waitSeconds * 1e3 - 750) {
            return { state, result: { ok: false, error: "Finish the wait first." } };
          }
          delete state.runtime.pauseStarts[key];
          state.runtime.unlocks[domain] = now + minutes * 6e4;
          const day = dayKey(now);
          state.stats[day] = { ...state.stats[day] || {}, [domain]: status.unlocksToday + 1 };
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
          const cooldown = state.settings.cooldownMinutes * 6e4;
          if (cooldown === 0) return { state: applyOp(state, op, now), result: { ok: true, applied: true } };
          const entry = {
            id: `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
            op,
            label: describeOp(op, state),
            createdAt: now,
            applyAt: now + cooldown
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
      function creditTime(domain, since, now = Date.now()) {
        mutate((draft) => ({ state: creditUsage(draft, domain, since, now) }));
      }
      var lastHeading = () => GM_getValue("lastHeading", -1);
      var setLastHeading = (i) => GM_setValue("lastHeading", i);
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
        setLastHeading
      };
    }
  });

  // src/userscript/styles.css
  var require_styles = __commonJS({
    "src/userscript/styles.css"(exports, module) {
      module.exports = `/* Mindful's look: a plain browser error page. White (or dark) page, system font, a big grey
   icon on the pause page, grey supporting text, one blue for buttons and links. No decoration. */

:host {
  all: initial;
  color-scheme: light;
  --bg: #ffffff;
  --fg: #1d1f23;
  --muted: #5c6370;
  --glyph: #a6abb3;
  --line: #d3d7dd;
  --paper: #f4f5f7;
  --primary: #1b66d6;
  --primary-hover: #1756b5;
  --on-primary: #ffffff;
  --tint: #eaf1fc;
  --danger: #c5221f;
  --ok: #1e7e34;
  --font: system-ui, "Segoe UI", -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :host {
    color-scheme: dark;
    --bg: #202226;
    --fg: #e6e8eb;
    --muted: #a2a8b2;
    --glyph: #676d77;
    --line: #3e434a;
    --paper: #2a2d32;
    --primary: #8db6ff;
    --primary-hover: #a9c7ff;
    --on-primary: #0d1a30;
    --tint: #2b3442;
    --danger: #f28b82;
    --ok: #81c995;
  }
}

*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }

/* .mf is the root element inside each shadow root. */
.mf {
  background: var(--bg);
  color: var(--fg);
  font-family: var(--font);
  font-size: 15px;
  line-height: 1.45;
  text-align: left;
}

h1, h2, h3, p { margin: 0; }
h1, h2, h3 { font-weight: 500; text-wrap: balance; }
a { color: var(--primary); }
hr { border: none; border-top: 1px solid var(--line); margin: 12px 0; }

.muted { color: var(--muted); }
.small { font-size: 13px; }
.tabular { font-variant-numeric: tabular-nums; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.row.end { justify-content: flex-end; }
.stack { display: flex; flex-direction: column; gap: 8px; }
.grow { flex: 1 1 auto; min-width: 0; }

/* Buttons: outlined in the link colour; .btn-primary is the one filled button on a screen. */
.btn, .chip {
  font: 500 14px/1.2 var(--font);
  padding: 7px 14px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: transparent;
  color: var(--primary);
  cursor: pointer;
}
.btn:hover:not(:disabled), .chip:hover:not(:disabled) { background: var(--tint); }
.btn:disabled { color: var(--muted); cursor: default; }
.btn-primary { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
.btn-primary:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover); }
.btn-danger { color: var(--danger); }
.btn-sm { padding: 4px 10px; font-size: 13px; }
.btn-lg { padding: 9px 18px; }

.input, .select {
  min-width: 0;
  font: 14px var(--font);
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--bg);
  color: var(--fg);
}

.link-btn {
  appearance: none; background: none; border: none; padding: 0; margin: 0; cursor: pointer;
  font: inherit; color: var(--primary); text-decoration: underline;
}
.btn:focus-visible, .chip:focus-visible, .link-btn:focus-visible,
.input:focus-visible, .select:focus-visible, a:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

/* Toggle buttons (days, time options): pressed ones are tinted and ticked. */
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { padding: 4px 10px; font-size: 13px; }
.chip[aria-pressed="true"] { background: var(--tint); border-color: var(--primary); }
.chip[aria-pressed="true"]::before { content: "\u2713 "; }

/* Small state tag: on / off */
.pill {
  white-space: nowrap;
  font-size: 12px;
  padding: 1px 6px;
  border: 1px solid var(--line);
  border-radius: 3px;
  color: var(--muted);
}
.pill.on { color: var(--ok); }
.pill.off { color: var(--danger); }

/* Confirm box */
.modal-backdrop {
  position: fixed; inset: 0; z-index: 2147483647;
  display: grid; place-items: center; padding: 16px;
  background: rgba(0, 0, 0, 0.45);
}
.modal {
  width: min(460px, 100%);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 20px;
  display: flex; flex-direction: column; gap: 12px;
}
.modal h2 { font-size: 18px; }
.modal p { color: var(--muted); }
.modal .input { width: 100%; }
.phrase {
  padding: 8px 10px;
  background: var(--paper);
  border: 1px dashed var(--line);
  border-radius: 4px;
  color: var(--fg);
  font-weight: 600;
  user-select: none;
  -webkit-user-select: none;
}

/* Status message */
.toast {
  position: fixed; right: 12px; bottom: 12px; z-index: 2147483647;
  max-width: min(340px, calc(100% - 24px));
  padding: 8px 12px;
  border-radius: 4px;
  background: var(--fg);
  color: var(--bg);
  font-size: 13px;
  display: none;
}
.toast.show { display: block; }
.toast[data-kind="error"] { background: var(--danger); color: var(--bg); }

/* ---- pause page: reads like a browser's "can't open this site" page ---- */
.pause-wrap { min-height: 100vh; display: grid; place-items: center; }
.pause {
  width: min(480px, 100%);
  padding: 32px 24px 12vh;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.glyph { width: 64px; height: 64px; color: var(--glyph); margin-bottom: 14px; }
.title { font-size: 26px; line-height: 1.25; }
.wait, .today { color: var(--muted); }
.hint { color: var(--muted); font-size: 14px; font-style: italic; }
.hint:empty { display: none; }
.code { font-size: 12px; letter-spacing: 0.03em; color: var(--muted); overflow-wrap: anywhere; }
.actions { margin-top: 22px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: space-between; }
.actions.solo { justify-content: flex-end; }
.actions.dur-list { justify-content: flex-start; }
.actions.dur-list .link-btn { margin-left: auto; }

/* ---- panel (status + settings), opened from the Tampermonkey menu or Alt+Shift+M ---- */
.panel-backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0, 0, 0, 0.45); display: flex; justify-content: flex-end; }
.panel {
  width: min(680px, 100%);
  height: 100%;
  overflow-y: auto;
  background: var(--bg);
  border-left: 1px solid var(--line);
  padding: 20px 24px 48px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.panel-title { display: flex; align-items: center; gap: 10px; font-size: 22px; }
.panel-title svg { width: 28px; height: 28px; color: var(--glyph); flex: none; }

.g-status { color: var(--muted); }
.g-status.focus { color: var(--primary); font-weight: 600; }
.g-status.off { color: var(--danger); font-weight: 600; }
.g-main { display: flex; flex-direction: column; gap: 14px; }
.g-section { display: flex; flex-direction: column; gap: 6px; }
.g-h { font-size: 13px; font-weight: 600; color: var(--muted); }
.g-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.g-row em { font-style: normal; color: var(--muted); }
.g-big { font-size: 22px; font-weight: 500; font-variant-numeric: tabular-nums; }
.g-note { color: var(--muted); font-size: 13px; }

.toc { font-size: 14px; color: var(--muted); }
.sec { display: flex; flex-direction: column; gap: 10px; }
.sec h2, .notice h2 { font-size: 19px; }
.sec h3 { font-size: 15px; }
.sec > .muted { max-width: 62ch; }
.notice { padding: 12px 14px; background: var(--paper); border: 1px solid var(--line); border-left: 3px solid var(--danger); border-radius: 4px; display: flex; flex-direction: column; gap: 6px; }

.rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.rows:empty { display: none; }
.rows li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--line); }
.rows li:first-child { border-top: 1px solid var(--line); }
.rows .domain { font-weight: 600; overflow-wrap: anywhere; }
.rows .empty { color: var(--muted); }
.mini { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; color: var(--muted); }
.schedule-form { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--line); border-radius: 4px; background: var(--paper); }
.form-table { border-collapse: collapse; }
.form-table th { text-align: left; font-weight: normal; color: var(--muted); padding: 6px 16px 6px 0; vertical-align: middle; }
.form-table td { padding: 6px 0; }
#about ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; color: var(--muted); }

/* ---- corner chip showing time left on an unlocked site ---- */
.chip-corner { position: fixed; right: 12px; bottom: 12px; z-index: 2147483646; }
.chip-corner .btn { background: var(--bg); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); }
`;
    }
  });

  // src/userscript/ui.js
  var require_ui = __commonJS({
    "src/userscript/ui.js"(exports, module) {
      var { fmtCountdown, fmtMinutes, nextDayStart } = require_time();
      var { isLoosening } = require_ops();
      var { normalizePhrase, randomPhrase } = require_friction();
      var actions2 = require_actions();
      var CSS = require_styles();
      var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
      function esc(s) {
        return String(s === null || s === void 0 ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
      }
      var $ = (sel, root) => root.querySelector(sel);
      function mountHost(id, parent = document.documentElement) {
        const host = document.createElement("div");
        host.id = id;
        const shadow = host.attachShadow({ mode: "open" });
        shadow.innerHTML = `<style>${CSS}</style><div class="mf"></div>`;
        parent.appendChild(host);
        return { host, root: shadow.querySelector(".mf") };
      }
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
      function startTicker(root) {
        tickCountdowns(root);
        return setInterval(() => tickCountdowns(root), 500);
      }
      function onDayStart(cb) {
        setTimeout(() => {
          cb();
          onDayStart(cb);
        }, nextDayStart(Date.now()) - Date.now() + 1e3);
      }
      var toastTimer;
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
      function commitModal(root, { label, cooldownMinutes, op }) {
        return new Promise((resolve) => {
          const phrase = randomPhrase(op);
          const delay = cooldownMinutes > 0 ? `If you go ahead, it takes effect in ${esc(fmtMinutes(cooldownMinutes))}. You can cancel it until then.` : "If you go ahead, it takes effect immediately.";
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
          input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Escape") close(null);
            if (e.key === "Enter" && matches()) close(input.value);
          });
          wrap.addEventListener("click", (e) => {
            const act = e.target.closest("[data-act]");
            if (e.target === wrap || act && act.dataset.act === "cancel") close(null);
            else if (act && act.dataset.act === "ok" && matches()) close(input.value);
          });
          input.focus();
        });
      }
      async function submitOp(root, op, ctx, label) {
        let phrase;
        if (isLoosening(op, ctx.state, Date.now())) {
          phrase = await commitModal(root, { label, cooldownMinutes: ctx.state.settings.cooldownMinutes, op });
          if (phrase === null) return { ok: false, cancelled: true };
        }
        const res = actions2.applyOpMsg(op, phrase);
        if (!res || !res.ok) toast(root, res && res.error || "Something went wrong.", "error");
        else if (res.pending) toast(root, `Change requested. It applies in ${fmtCountdown(res.pending.applyAt - Date.now())} unless you cancel it.`);
        return res || { ok: false };
      }
      module.exports = { esc, $, mountHost, startTicker, tickCountdowns, onDayStart, toast, commitModal, submitOp };
    }
  });

  // src/userscript/pause.js
  var require_pause = __commonJS({
    "src/userscript/pause.js"(exports, module) {
      var { esc, $, mountHost, startTicker, tickCountdowns, toast } = require_ui();
      var actions2 = require_actions();
      var { onRemoteChange } = require_store();
      var { fmtClock, fmtMinutes } = require_time();
      var { DAY_NAMES } = require_schedule();
      var { fmtUsage } = require_usage();
      var { IMPULSE_PHRASES } = require_defaults();
      var EXPIRED_KEY = "mindful-expired";
      function markExpired() {
        try {
          sessionStorage.setItem(EXPIRED_KEY, "1");
        } catch {
        }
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
      function pickHeading() {
        let i = Math.floor(Math.random() * IMPULSE_PHRASES.length);
        if (i === actions2.lastHeading()) i = (i + 1) % IMPULSE_PHRASES.length;
        actions2.setLastHeading(i);
        return IMPULSE_PHRASES[i];
      }
      function whenText(ts) {
        const d = new Date(ts);
        const sameDay = d.toDateString() === (/* @__PURE__ */ new Date()).toDateString();
        return sameDay ? fmtClock(ts) : `${DAY_NAMES[d.getDay()]} ${fmtClock(ts)}`;
      }
      var plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
      function todayLine(st) {
        const n = st.unlocksToday || 0;
        const ms = st.msToday || 0;
        if (!n && ms < 6e4) return "You haven't opened it yet today.";
        return `Opened ${plural(n, "time")} today, ${fmtUsage(ms)} in total.`;
      }
      var GLYPHS = {
        pause: '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="4"/><rect x="22" y="19" width="7" height="26" fill="currentColor"/><rect x="35" y="19" width="7" height="26" fill="currentColor"/></svg>',
        closed: '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="4"/><rect x="18" y="29" width="28" height="7" fill="currentColor"/></svg>'
      };
      function page({ glyph = "pause", title, lines, code, actions: buttons }) {
        return `
    ${GLYPHS[glyph]}
    <h1 class="title">${esc(title)}</h1>
    ${lines}
    ${code ? `<p class="code">${code}</p>` : ""}
    ${buttons}`;
      }
      function takeOver() {
        try {
          window.stop();
        } catch {
        }
        const html = document.documentElement;
        html.replaceChildren();
        const head = document.createElement("head");
        head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">';
        const body = document.createElement("body");
        body.style.margin = "0";
        html.append(head, body);
        return body;
      }
      function showPause2() {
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
        function renderAllowed(st) {
          view.innerHTML = page({
            title: "You're clear to go",
            lines: `<p class="wait">${esc(st.domain)} isn't paused right now.</p>`,
            actions: `<p class="actions"><button class="btn btn-lg" id="leave">Leave</button><button class="btn btn-lg btn-primary" id="continue">Continue</button></p>`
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
            actions: `<p class="actions solo"><button class="btn btn-lg btn-primary" id="leave">Leave</button></p>`
          });
          tickCountdowns(root);
          $("#leave", root).addEventListener("click", leave);
          clearTimeout(refreshTimer);
          if (st.until) refreshTimer = setTimeout(() => refresh(true), Math.max(1e3, st.until - Date.now() + 1500));
        }
        function renderPause(st) {
          const begun = actions2.beginPause(st.domain);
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
            actions: `<p class="actions" id="actions"><button class="btn btn-lg" id="stay" disabled>Enter</button><button class="btn btn-lg btn-primary" id="leave">Leave</button></p>`
          });
          $("#leave", root).addEventListener("click", leave);
          $("#stay", root).addEventListener("click", () => renderDurations(st));
          startCountdown(begun.waitSeconds);
        }
        function startCountdown(seconds) {
          stopCountdown();
          let remaining = seconds * 1e3;
          let last = performance.now();
          const count = $("#count", root);
          const countline = $("#countline", root);
          const hint = $("#hint", root);
          const stay = $("#stay", root);
          const frame = (now) => {
            const dt = Math.min(now - last, 250);
            last = now;
            const present = document.visibilityState === "visible" && document.hasFocus();
            if (present) remaining = Math.max(0, remaining - dt);
            if (remaining > 0) {
              const secs = Math.ceil(remaining / 1e3);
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
    <p class="actions dur-list" id="actions">${st.durations.map((m) => `<button class="btn btn-lg" data-min="${m}">${esc(fmtMinutes(m))}</button>`).join("")}<button class="link-btn" id="leave2">Leave instead</button></p>`;
          $("#leave2", root).addEventListener("click", leave);
          $("#actions", root).addEventListener("click", (e) => {
            const chip = e.target.closest("[data-min]");
            if (!chip) return;
            for (const c of root.querySelectorAll("[data-min]")) c.disabled = true;
            const res = actions2.requestUnlock(st.domain, Number(chip.dataset.min));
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
        function leave() {
          if (leaving) return;
          leaving = true;
          stopCountdown();
          if (reason !== "expired" && history.length > 1) history.back();
          else location.replace("about:blank");
        }
        function refresh(force = false) {
          if (leaving) return;
          const next = actions2.getSiteStatus(location.href);
          if (!next) return;
          const same = status && next.mode === status.mode && next.reason === status.reason && next.until === status.until;
          if (same && !force) return;
          render(next);
        }
        startTicker(root);
        refresh(true);
        onRemoteChange(() => refresh());
        setInterval(() => {
          actions2.tick();
          refresh();
        }, 5e3);
        root.addEventListener("mindful:elapsed", () => setTimeout(() => refresh(), 1200));
      }
      module.exports = { showPause: showPause2, markExpired };
    }
  });

  // src/userscript/panel.js
  var require_panel = __commonJS({
    "src/userscript/panel.js"(exports, module) {
      var { esc, $, mountHost, startTicker, tickCountdowns, onDayStart, toast, submitOp } = require_ui();
      var actions2 = require_actions();
      var { onRemoteChange } = require_store();
      var { hostOf, matchSite, normalizeDomain, coversHost } = require_domains();
      var { siteStatus: siteStatus2, isPaused, isFocusing } = require_policy();
      var { describeOp } = require_ops();
      var { describeSchedule, isScheduleActive, DAY_NAMES } = require_schedule();
      var { fmtClock, fmtMinutes } = require_time();
      var { CHOICES, SUGGESTED_SITES } = require_defaults();
      var { usageToday, todaySummary } = require_usage();
      var LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="5"/><rect x="21" y="19" width="8" height="26" fill="currentColor"/><rect x="35" y="19" width="8" height="26" fill="currentColor"/></svg>';
      var TEMPLATE = `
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
      var fmtSeconds = (s) => s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
      var limitLabel = (v) => v === null ? "No limit" : v === 0 ? "Always blocked" : String(v);
      function options(values, current, label) {
        const list = values.includes(current) ? values : [...values, current].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
        return list.map((v) => `<option value="${v === null ? "none" : v}"${v === current ? " selected" : ""}>${esc(label(v))}</option>`).join("");
      }
      var section = (heading, body) => `<section class="g-section"><h2 class="g-h">${heading}</h2>${body}</section>`;
      var open = null;
      function togglePanel2() {
        if (open) open.close();
        else openPanel();
      }
      function openPanel() {
        if (open) return;
        const { host, root } = mountHost("mindful-panel");
        root.innerHTML = TEMPLATE;
        const q = (sel) => $(sel, root);
        let ctx = null;
        let lastJson = "";
        let alive = true;
        const form = { editingId: null, days: /* @__PURE__ */ new Set([1, 2, 3, 4, 5]), sites: /* @__PURE__ */ new Set() };
        const apply = async (op) => {
          const res = await submitOp(root, op, ctx, describeOp(op, ctx.state));
          refresh(true);
          return res;
        };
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
          const st = siteStatus2(state, domain, now);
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
            `<div class="chips">${CHOICES.focusMinutes.map((m) => `<button class="chip" data-act="focus" data-min="${m}">${esc(fmtMinutes(m))}</button>`).join("")}</div>`
          );
        }
        function unlocksSection(state, now) {
          const items = Object.entries(state.runtime.unlocks).filter(([, t]) => t > now);
          if (!items.length) return "";
          return section(
            "Open right now",
            items.map(([d, t]) => `<div class="g-row"><span class="grow">${esc(d)}</span><em class="tabular" data-until="${t}"></em></div>`).join("")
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
          q("#app").innerHTML = pausedSection(state, now) + emptyHint(state) + currentSiteSection(state, now) + focusSection(state, now) + unlocksSection(state, now);
        }
        function renderPending(state) {
          const items = state.runtime.pending;
          q("#pending-section").hidden = items.length === 0;
          q("#pending-list").innerHTML = items.map(
            (p) => `<li>
        <span class="grow">${esc(p.label || describeOp(p.op, state))}</span>
        <span class="muted tabular">in <span data-until="${p.applyAt}"></span></span>
        <button class="btn btn-sm" data-act="cancel" data-id="${esc(p.id)}">Cancel</button>
      </li>`
          ).join("");
        }
        function renderSites(state, now) {
          const list = q("#site-list");
          if (!state.settings.sites.length) {
            list.innerHTML = `<li class="empty">No sites yet. Add one above or pick a suggestion.</li>`;
          } else {
            list.innerHTML = state.settings.sites.map((s) => {
              const st = siteStatus2(state, s.domain, now);
              let badge = "";
              if (st.reason === "unlocked") badge = `<span class="pill on">open for <span data-until="${st.until}"></span></span>`;
              else if (st.mode === "hardblock") badge = `<span class="pill off">closed</span>`;
              const limitSelect = `<select class="select" data-act="limit" data-domain="${esc(s.domain)}" aria-label="Daily opens for ${esc(s.domain)}">
            <option value="default"${s.dailyLimit === null ? " selected" : ""}>Default (${esc(limitLabel(state.settings.defaultDailyLimit))})</option>
            ${CHOICES.dailyLimit.concat(s.dailyLimit !== null && !CHOICES.dailyLimit.includes(s.dailyLimit) ? [s.dailyLimit] : []).map((v) => `<option value="${v}"${v === s.dailyLimit ? " selected" : ""}>${esc(limitLabel(v))}</option>`).join("")}
          </select>`;
              return `<li>
          <span class="grow domain">${esc(s.domain)}</span>
          ${badge}
          <span class="muted small">${todaySummary(st.unlocksToday, usageToday(state, s.domain, now))}</span>
          <label class="mini">Opens a day ${limitSelect}</label>
          <button class="btn btn-danger btn-sm" data-act="remove" data-domain="${esc(s.domain)}">Remove</button>
        </li>`;
            }).join("");
          }
          const suggestions = SUGGESTED_SITES.filter((d) => !state.settings.sites.some((s) => coversHost(s.domain, d)));
          q("#suggestions").innerHTML = suggestions.map((d) => `<button class="chip" type="button" data-domain="${esc(d)}">+ ${esc(d)}</button>`).join("");
        }
        function renderLimits(state) {
          q("#default-limit").innerHTML = options([1, 2, 3, 5, 10, 20, 50, null], state.settings.defaultDailyLimit, limitLabel);
        }
        function renderSchedules(state, now) {
          q("#schedule-list").innerHTML = state.settings.schedules.map(
            (s) => `<li>
        <span class="grow">${esc(describeSchedule(s))}</span>
        ${isScheduleActive(s, now) ? `<span class="pill off">active now</span>` : ""}
        <button class="btn btn-sm" data-act="edit" data-id="${esc(s.id)}">Edit</button>
        <button class="btn btn-danger btn-sm" data-act="remove" data-id="${esc(s.id)}">Remove</button>
      </li>`
          ).join("");
          renderScheduleForm(state);
        }
        const someSites = () => q('input[name="sch-sites"][value="some"]').checked;
        function renderScheduleForm(state) {
          q("#day-chips").innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="chip" data-day="${d}" aria-pressed="${form.days.has(d)}">${DAY_NAMES[d]}</button>`).join("");
          const chips = q("#sch-site-chips");
          chips.hidden = !someSites();
          chips.innerHTML = state.settings.sites.length ? state.settings.sites.map(
            (s) => `<button type="button" class="chip" data-site="${esc(s.domain)}" aria-pressed="${form.sites.has(s.domain)}">${esc(s.domain)}</button>`
          ).join("") : `<span class="muted small">Add some sites first.</span>`;
        }
        function renderFriction(state) {
          const { settings } = state;
          q("#wait").innerHTML = options(CHOICES.wait, settings.wait, fmtSeconds);
          q("#cooldown").innerHTML = options(CHOICES.cooldownMinutes, settings.cooldownMinutes, (v) => v === 0 ? "None" : fmtMinutes(v));
          const all = [.../* @__PURE__ */ new Set([...CHOICES.unlockDurations, ...settings.unlockDurations])].sort((a, b) => a - b);
          q("#duration-chips").innerHTML = all.map(
            (m) => `<button type="button" class="chip" data-min="${m}" aria-pressed="${settings.unlockDurations.includes(m)}">${esc(fmtMinutes(m))}</button>`
          ).join("");
        }
        function renderProtection(state, now) {
          const { runtime } = state;
          const status = q("#protection-status");
          const buttons = q("#protection-actions");
          if (isPaused(runtime, now)) {
            status.textContent = runtime.paused.until === null ? "Mindful is turned off. Your sites open without asking." : `Mindful is paused until ${fmtClock(runtime.paused.until)}. Your sites open without asking.`;
            buttons.innerHTML = `<button class="btn btn-primary" data-act="resume">Resume Mindful</button>`;
            return;
          }
          status.textContent = isFocusing(runtime, now) ? `Focus session running until ${fmtClock(runtime.focus.endsAt)}.` : "Mindful is on. Pausing or turning it off counts as loosening, so it waits out the cooldown.";
          buttons.innerHTML = CHOICES.pauseMinutes.map((m) => `<button class="btn" data-act="pause" data-min="${m}">Pause for ${esc(fmtMinutes(m))}</button>`).join("") + `<button class="btn btn-danger" data-act="off">Turn off Mindful</button>`;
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
        function refresh(force = false) {
          if (!alive) return;
          const next = actions2.getState();
          const json = JSON.stringify(next.state);
          const editing = host.shadowRoot.activeElement && /^(INPUT|SELECT)$/.test(host.shadowRoot.activeElement.tagName);
          if (!force && (json === lastJson || editing)) return;
          ctx = next;
          lastJson = json;
          render();
        }
        root.addEventListener("click", async (e) => {
          const el = e.target.closest("[data-act]");
          if (!el || !ctx) return;
          const act = el.dataset.act;
          if (act === "limit") return;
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
            actions2.cancelPending(el.dataset.id);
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
        q("#cooldown").addEventListener(
          "change",
          (e) => apply({ type: "setSetting", key: "cooldownMinutes", value: Number(e.target.value) })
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
            sites: someSites() ? [...form.sites].filter((d) => ctx.state.settings.sites.some((s) => s.domain === d)) : "all"
          };
          const res = await apply({ type: form.editingId ? "updateSchedule" : "addSchedule", schedule });
          if (res.ok) closeScheduleForm();
        });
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
          actions2.tick();
          refresh();
        }, 3e3);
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
      module.exports = { togglePanel: togglePanel2 };
    }
  });

  // src/userscript/guard.js
  var require_guard = __commonJS({
    "src/userscript/guard.js"(exports, module) {
      var actions2 = require_actions();
      var { onRemoteChange } = require_store();
      var { siteStatus: siteStatus2 } = require_policy();
      var { fmtCountdown } = require_time();
      var { markExpired } = require_pause();
      var { mountHost, $ } = require_ui();
      var { togglePanel: togglePanel2 } = require_panel();
      var FLUSH_MS = 15e3;
      var CHECK_MS = 5e3;
      var present = () => document.visibilityState === "visible" && document.hasFocus();
      function startGuard2(domain) {
        let since = present() ? Date.now() : null;
        function flush() {
          const now = Date.now();
          if (since !== null) actions2.creditTime(domain, since, now);
          since = present() ? now : null;
        }
        setInterval(flush, FLUSH_MS);
        for (const [target, event] of [[document, "visibilitychange"], [window, "focus"], [window, "blur"], [window, "pagehide"]]) {
          target.addEventListener(event, flush);
        }
        const hadUnlock = () => {
          const { state, now } = actions2.getState();
          return !!state.runtime.unlocks[domain] && state.runtime.unlocks[domain] > now;
        };
        let unlocked = hadUnlock();
        let reloading = false;
        function check() {
          if (reloading) return;
          actions2.tick();
          const { state, now } = actions2.getState();
          const status = siteStatus2(state, domain, now);
          if (status.mode === "allowed") {
            unlocked = status.reason === "unlocked";
            updateChip(status);
            return;
          }
          reloading = true;
          flush();
          if (status.mode === "pause" && unlocked) markExpired();
          location.reload();
        }
        setInterval(check, CHECK_MS);
        onRemoteChange(check);
        let chip = null;
        function updateChip(status) {
          if (status.reason !== "unlocked") {
            if (chip) chip.host.hidden = true;
            return;
          }
          if (!document.body) return;
          if (!chip) {
            chip = mountHost("mindful-chip", document.body);
            chip.root.innerHTML = `<div class="chip-corner"><button class="btn btn-sm" type="button" title="Mindful"></button></div>`;
            $("button", chip.root).addEventListener("click", togglePanel2);
          }
          chip.host.hidden = false;
          $("button", chip.root).textContent = fmtCountdown(status.until - Date.now());
        }
        setInterval(() => {
          if (chip && !chip.host.hidden) {
            const { state, now } = actions2.getState();
            const status = siteStatus2(state, domain, now);
            if (status.reason === "unlocked") $("button", chip.root).textContent = fmtCountdown(status.until - now);
          }
        }, 1e3);
        check();
      }
      module.exports = { startGuard: startGuard2 };
    }
  });

  // src/userscript/index.js
  var actions = require_actions();
  var { siteStatus } = require_policy();
  var { showPause } = require_pause();
  var { startGuard } = require_guard();
  var { togglePanel } = require_panel();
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
})();
