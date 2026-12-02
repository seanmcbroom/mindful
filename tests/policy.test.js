const { siteStatus, effectiveLimit } = require("../src/shared/policy");
const { dayKey } = require("../src/shared/time");
const { at, MON, makeState } = require("./helpers");

const MIN = 60000;
const today = dayKey(MON);

describe("siteStatus", () => {
  test("unlisted sites are allowed", () => {
    expect(siteStatus(makeState(), "example.com", MON)).toMatchObject({ mode: "allowed", reason: "unlisted" });
  });

  test("listed site with nothing special -> pause with the wait", () => {
    expect(siteStatus(makeState(), "youtube.com", MON)).toMatchObject({
      mode: "pause",
      waitSeconds: 5,
      unlocksToday: 0,
      limit: 5,
    });
  });

  test("the wait stays the same however many times you've opened the site today", () => {
    const s = makeState({ stats: { [today]: { "youtube.com": 2 } } });
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({ mode: "pause", waitSeconds: 5, unlocksToday: 2 });
  });

  test("active unlock -> allowed until expiry", () => {
    const s = makeState({ runtime: { unlocks: { "youtube.com": MON + 5 * MIN } } });
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({ mode: "allowed", reason: "unlocked", until: MON + 5 * MIN });
    expect(siteStatus(s, "youtube.com", MON + 5 * MIN).mode).toBe("pause");
  });

  test("daily limit reached -> hardblock until 4 am, but the unlock that hit it still works", () => {
    const stats = { [today]: { "youtube.com": 5 } };
    expect(siteStatus(makeState({ stats }), "youtube.com", MON)).toMatchObject({
      mode: "hardblock",
      reason: "limit",
      until: at(2026, 11, 17, 4, 0),
    });
    const unlocked = makeState({ stats, runtime: { unlocks: { "youtube.com": MON + MIN } } });
    expect(siteStatus(unlocked, "youtube.com", MON).mode).toBe("allowed");
  });

  test("opens, the daily limit and the wait all reset exactly at 4 am, not midnight", () => {
    const { usageToday } = require("../src/shared/usage");
    const lastSecond = at(2026, 11, 17, 3, 59, 59);
    const dayStart = at(2026, 11, 17, 4, 0, 0);
    const s = makeState({
      stats: { [dayKey(lastSecond)]: { "youtube.com": 5 } },
      usage: { [dayKey(lastSecond)]: { "youtube.com": 3600000 } },
    });
    expect(siteStatus(s, "youtube.com", lastSecond)).toMatchObject({
      mode: "hardblock",
      reason: "limit",
      until: dayStart,
      unlocksToday: 5,
    });
    expect(siteStatus(s, "youtube.com", dayStart)).toMatchObject({ mode: "pause", unlocksToday: 0, waitSeconds: 5 });
    expect(usageToday(s, "youtube.com", lastSecond)).toBe(3600000);
    expect(usageToday(s, "youtube.com", dayStart)).toBe(0);
  });

  test("limit resets the next day", () => {
    const s = makeState({ stats: { [today]: { "youtube.com": 5 } } });
    expect(siteStatus(s, "youtube.com", at(2026, 11, 17, 9, 0)).mode).toBe("pause");
  });

  test("per-site limit override, including 0 = always blocked, and null default = unlimited", () => {
    const s = makeState({
      settings: {
        sites: [{ domain: "youtube.com", dailyLimit: 0 }, { domain: "reddit.com", dailyLimit: null }],
        defaultDailyLimit: null,
      },
      stats: { [today]: { "reddit.com": 99 } },
    });
    expect(effectiveLimit(s.settings, "youtube.com")).toBe(0);
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({ mode: "hardblock", reason: "limit" });
    expect(siteStatus(s, "reddit.com", MON).mode).toBe("pause");
  });

  test("restricted hours hardblock and override an active unlock", () => {
    const s = makeState({
      settings: { schedules: [{ id: "w", days: [1], start: "09:00", end: "17:00", sites: ["youtube.com"] }] },
      runtime: { unlocks: { "youtube.com": MON + 5 * MIN } },
    });
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({
      mode: "hardblock",
      reason: "schedule",
      until: at(2026, 11, 16, 17, 0),
    });
    expect(siteStatus(s, "reddit.com", MON).mode).toBe("pause");
  });

  test("focus hardblocks every listed site", () => {
    const s = makeState({ runtime: { focus: { endsAt: MON + 25 * MIN }, unlocks: { "reddit.com": MON + MIN } } });
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({ mode: "hardblock", reason: "focus", until: MON + 25 * MIN });
    expect(siteStatus(s, "reddit.com", MON).mode).toBe("hardblock");
    expect(siteStatus(s, "youtube.com", MON + 25 * MIN).mode).toBe("pause");
  });

  test("paused protection beats everything", () => {
    const s = makeState({ runtime: { paused: { until: null }, focus: { endsAt: MON + MIN } } });
    expect(siteStatus(s, "youtube.com", MON)).toMatchObject({ mode: "allowed", reason: "paused" });
    const timed = makeState({ runtime: { paused: { until: MON + MIN } } });
    expect(siteStatus(timed, "youtube.com", MON).mode).toBe("allowed");
    expect(siteStatus(timed, "youtube.com", MON + MIN).mode).toBe("pause");
  });
});
