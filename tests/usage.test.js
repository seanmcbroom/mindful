const { creditUsage, usageToday, fmtUsage, todaySummary, MAX_SEGMENT_MS } = require("../src/shared/usage");
const { advance } = require("../src/shared/ops");
const { dayKey } = require("../src/shared/time");
const { at, MON, makeState } = require("./helpers");

const MIN = 60000;
const today = dayKey(MON);

describe("creditUsage", () => {
  test("adds elapsed time to today's total for the site", () => {
    let s = creditUsage(makeState(), "youtube.com", MON, MON + MIN);
    expect(s.usage[today]["youtube.com"]).toBe(MIN);
    s = creditUsage(s, "youtube.com", MON + MIN, MON + MIN + 30000);
    expect(s.usage[today]["youtube.com"]).toBe(MIN + 30000);
    s = creditUsage(s, "reddit.com", MON, MON + 20000);
    expect(s.usage[today]).toEqual({ "youtube.com": MIN + 30000, "reddit.com": 20000 });
  });

  test("caps a single credit so sleep isn't counted", () => {
    const s = creditUsage(makeState(), "youtube.com", MON, MON + 3 * 3600000);
    expect(s.usage[today]["youtube.com"]).toBe(MAX_SEGMENT_MS);
  });

  test("ignores no segment, no site and a clock going backwards; does not mutate input", () => {
    const start = makeState();
    const before = JSON.stringify(start);
    expect(creditUsage(start, "youtube.com", null, MON).usage).toEqual({});
    expect(creditUsage(start, null, MON, MON + MIN).usage).toEqual({});
    expect(creditUsage(start, "youtube.com", MON, MON - 5000).usage).toEqual({});
    creditUsage(start, "youtube.com", MON, MON + MIN);
    expect(JSON.stringify(start)).toBe(before);
  });
});

describe("usageToday", () => {
  test("reads today's total for that site only", () => {
    const s = makeState({ usage: { [today]: { "youtube.com": 5 * MIN } } });
    expect(usageToday(s, "youtube.com", MON)).toBe(5 * MIN);
    expect(usageToday(s, "reddit.com", MON)).toBe(0);
    expect(usageToday(s, "youtube.com", at(2026, 11, 17, 10))).toBe(0); // new day
  });
});

test("advance prunes old usage", () => {
  const s = makeState({ usage: { [today]: { "youtube.com": MIN }, "2020-01-01": { "youtube.com": MIN } } });
  expect(Object.keys(advance(s, MON).usage)).toEqual([today]);
});

test("formatting", () => {
  expect(fmtUsage(0)).toBe("0 min");
  expect(fmtUsage(20000)).toBe("under a minute");
  expect(fmtUsage(24 * MIN + 10000)).toBe("24 min");
  expect(fmtUsage(65 * MIN)).toBe("1 h 5 min");
  expect(todaySummary(0, 0)).toBe("not opened today");
  expect(todaySummary(1, 90000)).toBe("1 open, 2 min today");
  expect(todaySummary(3, 24 * MIN)).toBe("3 opens, 24 min today");
});
