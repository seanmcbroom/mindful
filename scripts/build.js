#!/usr/bin/env node
// scripts/build.js — bundles the userscript into dist/mindful.user.js
// Usage: node scripts/build.js [--dev]
//   --dev  defines __DEV__=true, which adds 1-minute unlock/cooldown/focus options for testing,
//          and writes dist/mindful.dev.user.js (a separate script, so it can't replace the real one).

const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const dev = process.argv.includes("--dev");
const ROOT = path.resolve(__dirname, "..");
const pkg = require(path.join(ROOT, "package.json"));

const RAW = "https://raw.githubusercontent.com/seanmcbroom/mindful/main/dist";
const outName = dev ? "mindful.dev.user.js" : "mindful.user.js";

const header = [
  "// ==UserScript==",
  `// @name         Mindful${dev ? " (dev)" : ""}`,
  `// @namespace    ${dev ? "mindful-dev" : "mindful"}`,
  `// @version      ${pkg.version}`,
  `// @description  ${pkg.description}`,
  "// @match        *://*/*",
  "// @run-at       document-start",
  "// @noframes",
  "// @grant        GM_getValue",
  "// @grant        GM_setValue",
  "// @grant        GM_addValueChangeListener",
  "// @grant        GM_registerMenuCommand",
  ...(dev ? [] : [`// @updateURL    ${RAW}/mindful.user.js`, `// @downloadURL  ${RAW}/mindful.user.js`]),
  "// ==/UserScript==",
  "",
].join("\n");

esbuild
  .build({
    entryPoints: [path.join(ROOT, "src", "userscript", "index.js")],
    bundle: true,
    outfile: path.join(ROOT, "dist", outName),
    format: "iife",
    target: "es2020",
    loader: { ".css": "text" },
    define: { __DEV__: dev ? "true" : "false" },
    banner: { js: header },
    legalComments: "none",
    logLevel: "warning",
  })
  .then(() => console.log(`✓ Built dist/${outName}${dev ? " (dev)" : ""}`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
