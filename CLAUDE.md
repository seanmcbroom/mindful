# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Mindful is a Tampermonkey userscript (Chrome, Firefox, anything running Tampermonkey/Violentmonkey). It puts a short wait in front of listed sites, with daily open limits, restricted hours, focus sessions, and friction for loosening any of it. It used to be a browser extension; the extension code is gone and only the pure logic carried over. This file supersedes the Desktop-level CLAUDE.md, which describes a different project.

## Commands

```bash
npm install
npm test                                   # Jest, tests/*.test.js (plain CommonJS, no transform)
npx jest tests/policy.test.js              # one file
npx jest -t "reset exactly at 4 am"        # one test by name (substring of the test title)
npm run build                              # → dist/mindful.user.js (committed; it is the release)
npm run build:dev                          # __DEV__=true → dist/mindful.dev.user.js (gitignored), adds 1-minute unlock/cooldown/focus options
```

There is no lint step. To try a build, open `dist/mindful.user.js` (or the dev file) in Tampermonkey. User-facing behaviour is described in `README.md`.

**Releasing:** bump `version` in package.json, `npm run build`, commit `dist/mindful.user.js`, push to `main`. Tampermonkey updates from `@updateURL`/`@downloadURL` (raw.githubusercontent.com/seanmcbroom/mindful/main/dist/…) only when `@version` increases.

## Architecture

- **Build (`scripts/build.js`):** esbuild bundles `src/userscript/index.js` into one IIFE and prepends the `==UserScript==` header (name, version from package.json, `@match *://*/*`, `@run-at document-start`, `@noframes`, the `@grant`s, update URLs). `styles.css` is imported as text. `__DEV__` is an esbuild `define`; `defaults.js` guards it with `typeof` so Jest can load it. New `GM_*` APIs must be added to the header's `@grant` list in build.js.
- **`src/shared/`** is pure logic with no browser or `GM_*` calls, and every function takes `now`. Keep it that way; it's what the tests cover.
  - `policy.js` `siteStatus(state, domain, now)` is the single decision function. Precedence: paused > focus > schedule > active unlock > daily limit > pause.
  - `ops.js`: every settings change is an op.
    - `isLoosening(op, state, now)` is the **single source of truth** for what needs the typed sentence plus cooldown. The UI and `actions.js` both call it.
    - `applyOp` is a pure reducer.
    - `advance(state, now)` applies due pending ops at their `applyAt`, expires unlocks/focus/pause and prunes stats/usage older than 7 days.
  - `usage.js` does time-spent bookkeeping (`creditUsage`, `usageToday`).
  - `friction.js` holds `phrasesFor(op)` / `isCommitPhrase(typed, op)`.
  - `defaults.js` holds settings defaults, UI option lists and all user-facing phrase lists.
- **`src/userscript/`** is the only code that touches the browser.
  - `store.js`: state lives under one `GM_getValue("state")` key as `settings`, `runtime` (unlocks, focus, pause, pending ops, wait start times), `stats[day][domain]` = opens and `usage[day][domain]` = ms. `mutate()` is a synchronous read-modify-write, atomic within a tab. `onRemoteChange` fires when *another* tab writes.
  - `actions.js`: the only place state changes (`beginPause`, `requestUnlock`, `applyOpMsg`, `cancelPending`, `creditTime`, `tick`). It re-checks `siteStatus`, that the wait actually elapsed, and `isCommitPhrase`. `tick()` is `advance` + save.
  - `index.js` runs at document-start on every page and decides: unlisted → nothing; listed and allowed → `guard.js`; otherwise `pause.js`.
  - `pause.js` calls `window.stop()`, empties the document and draws the pause page in a shadow root. Enter calls `requestUnlock` then `location.reload()`.
  - `guard.js` runs on listed, allowed pages: credits visible+focused time every 15 s and on blur/hide, checks every 5 s (and on remote change) whether the site is still allowed, and if not reloads into the pause page (`markExpired()` sets a sessionStorage flag so it says "Time's up"). Also draws the corner chip.
  - `panel.js` is the status + settings panel (Tampermonkey menu command or Alt+Shift+M). `ui.js` has the shadow-DOM helpers, countdown ticker, `commitModal` and `submitOp`.
- **No background process.** Anything that comes due (cooldown ends, focus ends, unlock expires) is applied lazily by `advance`, from `tick()` in any open Mindful tab or at the next page load.
- Day keys come from `time.js` `dayKey`: a day runs 04:00 to 04:00 local (`DAY_START_HOUR`), so all daily counts reset at 4 am, not midnight. Use `dayKey`/`nextDayStart` for anything daily; restricted hours (`schedule.js`) stay on calendar days.

### Key flows

- **Entering a site:** `index.js` sees a listed, non-allowed site → `pause.js` takes over → `beginPause` records `runtime.pauseStarts["<page token>:<domain>"]` → the countdown only runs while the tab is visible and focused → `requestUnlock` re-checks status and that the wait elapsed, records the unlock and the open → page reloads and the site loads normally.
- **Loosening a setting:** `submitOp` calls `isLoosening`; if true, `commitModal` shows `randomPhrase(op)` with paste blocked. `applyOpMsg` re-verifies `isCommitPhrase(phrase, op)` and queues `{op, applyAt}` in `runtime.pending`; `advance` applies it when due. Tightening ops apply immediately.
- **Time spent:** each tab credits itself via `creditTime` (capped at 2 min per credit for sleep).

### Gotchas

- Every Mindful surface (pause page, panel, chip, toast) lives in a shadow root created by `ui.js` `mountHost`, so page CSS can't reach it. Styles go in `src/userscript/styles.css`; `:host` holds the colour tokens and `.mf` is the root element.
- `styles.css` needs `[hidden] { display: none !important; }`, because component `display` rules otherwise override the `hidden` attribute.
- At document-start there is no `document.body`; wait for it (guard's chip does) before appending to it.
- `GM_addValueChangeListener` callbacks must ignore local writes (`remote === false`), or every tick re-renders.

## Conventions

- **Design:** the pause page looks like a plain browser "can't open this site" error page:
  - a big grey icon (pause bars while you can still enter, one bar when closed);
  - a system-font heading and short grey lines;
  - a small `ERR_…` code on time-up and closed states (`ERR_TIME_UP`, `ERR_DAILY_LIMIT_REACHED`…), but none on the normal wait;
  - Enter as an outlined button and Leave as the one filled blue button.

  Light and dark follow the system through the tokens in `styles.css`, and the panel shares them. The owner rejected both polished/glossy versions and a bare textboard look ("too boring"). Keep it plain, with no animation or decoration, and keep the pause page minimal: heading, wait, one line of today's opens and time, Leave/Enter.
- **Copy:** plain sentence case. The pause-page action is "Enter", not "Stay".
- **Name:** spelled **Mindful**. (The extension was spelled "Mindfull" as a pun; the owner dropped that. Don't reintroduce it.)
- **Adding a setting:** add it to `DEFAULT_SETTINGS`, to `SETTING_RULES` in `ops.js` (validity, whether a change loosens it, and its label), and to the panel in `panel.js`.
- **Phrase lists:** removal sentences use a `{site}` placeholder and are checked per op in `actions.js`.

## Contributing

Follows `.github/CONTRIBUTING.md`.

- Fork and PR workflow. Keep each PR focused on one change; split large changes into several PRs, and for major changes open a discussion in the **Issues** tab first. A project manager reviews every PR before it merges.
- Commit messages use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (`feat:`, `fix:`, `docs:`, `refactor:`…).
- Update this file when behaviour, layout or a convention it describes changes.

**AI-assisted contributions**
- Add a `Co-Authored-By: <agent name> <agent email>` trailer to every commit containing AI-generated material (Claude Code: `Co-Authored-By: Claude <model> <noreply@anthropic.com>`).
- Keep PR descriptions brief and state the human contributor's concrete real-world motivation.
- Never invent motivations, test results, measurements or citations.
