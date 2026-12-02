# Mindful

A Tampermonkey userscript that puts a short wait in front of the sites you open on autopilot. It works in any browser that runs Tampermonkey (or Violentmonkey).

## What it does

When you open a site on your list, Mindful shows a plain "blocked" page instead of the site. The heading is picked at random each time, e.g. "This may be an impulse", "Is this on purpose?" or "Habit or choice?". The page also shows:

- **Wait 5s to enter.** The Enter button unlocks when the wait is over. The timer pauses while the tab isn't in front of you.
- **Leave** goes back to where you came from.
- **Enter** asks how long you need (5, 10, 15 or 30 minutes) and then lets you in. When the time is up, the tab comes back to the pause page ("Time's up").
- **Today's count:** how many times you've opened the site today and how long you've spent on it, e.g. "Opened 3 times today, 24 min in total."

While a site is unlocked, a small chip in the corner shows the time left. Click it to open the panel.

### Daily reset

Everything daily resets at **4 am** local time, not midnight, so scrolling at 1 am still counts toward the evening it belongs to:
- the open count;
- the daily limit;
- time spent.

### Limits and friction

- **Daily opens:** how many times a day you can enter each site (default 5, or set per site). Once they're used up, the site is closed until 4 am.
- **Restricted hours:** schedules (e.g. weekdays 9 to 5) when chosen sites are closed, with no Enter button.
- **Focus sessions:** 25, 50 or 90 minutes, with every listed site closed.
- **Friction for loosening:** making things stricter applies right away. Loosening needs two steps: first you type a sentence (pasting is blocked), then the change waits out a cooldown (default 10 min) that you can cancel. Loosening means removing a site, raising a limit, shortening the wait, pausing or turning off Mindful, or ending a focus session early. Removing a site uses a sentence that names it, e.g. "I want youtube.com to open without asking".

### The panel

Open it from the Tampermonkey menu ("Mindful settings") or with **Alt+Shift+M** on any page. It shows the site you're on with today's opens and time, starts focus sessions, and lists changes still waiting out their cooldown, each of which you can cancel. Below that are the site list with per-site daily opens, restricted hours, the wait and cooldown, and pausing or turning Mindful off.

### Time spent

Time counts while a listed site is the visible, focused tab. It stops when you switch tabs or apps, and time while the computer is asleep isn't counted. Open counts and time spent are kept for 7 days.

Everything stays in Tampermonkey's storage in this browser. Nothing is sent anywhere.

### Look

The pause page is styled like a browser's "can't open this site" page, and every surface follows your system's light or dark setting. There are no animations or decorations, because the page itself shouldn't be another distraction.

### Changing the wording

The pause-page headings (`IMPULSE_PHRASES`), the remove-site sentences (`REMOVE_SITE_PHRASES`, where `{site}` is filled in) and the general confirmation sentences (`COMMIT_PHRASES`) are all in `src/shared/defaults.js`.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open <https://raw.githubusercontent.com/seanmcbroom/mindful/main/dist/mindful.user.js>. Tampermonkey offers to install it.

Tampermonkey checks that URL for new versions on its own, so releases are just a push to `main` (see below).

On Chrome, turn on **Allow user scripts** for Tampermonkey in the extension's details page if it asks.

## Develop

```bash
npm install
npm test               # Jest unit tests (tests/*.test.js)
npm run build          # dist/mindful.user.js
npm run build:dev      # dist/mindful.dev.user.js: adds 1-minute options for unlocks, cooldown and focus, for manual testing
```

**Releasing:** bump `version` in `package.json`, run `npm run build`, and commit and push `dist/mindful.user.js`. Tampermonkey only updates when `@version` goes up.

## How it works

- **`src/shared/`** is pure logic with no browser APIs. Every function takes `now`, so it's all unit-tested.
  - `policy.js` (`siteStatus`) decides whether a site is allowed, needs the wait or is closed. Precedence: paused > focus > restricted hours > active unlock > daily limit > wait.
  - `ops.js` defines every settings change as an op.
    - `isLoosening` decides which changes need the sentence and the cooldown.
    - `advance` moves state forward in time: it applies due changes, expires unlocks and prunes old days.
  - `usage.js` does the time-spent bookkeeping.
  - `friction.js` holds the sentence checks.
  - `time.js` holds the day keys (a day runs 04:00 to 04:00, `DAY_START_HOUR`) and the clock maths.
- **`src/userscript/`** is everything that touches the browser.
  - `index.js` runs at `document-start` on every page. On a listed site that isn't allowed, `pause.js` stops the page loading and takes over the tab; otherwise `guard.js` tracks time and watches for the unlock running out.
  - `store.js` / `actions.js` read and write state in `GM_getValue`/`GM_setValue`; every change re-checks the rules there.
  - `panel.js` is the status and settings panel. `ui.js` holds the shadow-DOM helpers and the sentence box; `styles.css` is inlined into the bundle.

## Limitations

- There is no background process. Changes that come due (a cooldown ending, a focus session finishing) take effect the next time any Mindful tab checks, within a few seconds if one is open, otherwise on the next page load.
- A userscript can't stop you disabling it. Mindful's friction only covers changes made inside Mindful.
- The pause page takes over after the browser has started the request, so the site briefly gets contacted before it's stopped.
- Time spent only counts the visible, focused tab. A video playing in a background window isn't counted.
