const { isCommitPhrase, normalizePhrase } = require("../src/shared/friction");
const { COMMIT_PHRASES } = require("../src/shared/defaults");

describe("commit phrase", () => {
  test("accepts any listed phrase ignoring case, punctuation and spacing", () => {
    const p = COMMIT_PHRASES[0];
    expect(isCommitPhrase(p)).toBe(true);
    expect(isCommitPhrase("  " + p.toUpperCase().replace(/ /g, "   ") + ".  ")).toBe(true);
  });

  test("rejects partial or wrong text", () => {
    expect(isCommitPhrase("")).toBe(false);
    expect(isCommitPhrase(COMMIT_PHRASES[0].slice(0, -3))).toBe(false);
    expect(isCommitPhrase("let me in")).toBe(false);
  });

  test("normalizePhrase", () => {
    expect(normalizePhrase("  Hello,   World! ")).toBe("hello world");
  });
});
