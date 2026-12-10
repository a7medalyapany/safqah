/**
 * Guards the Windows 7 stylesheet contract.
 *
 * Builds with the win7 config must:
 *   - resolve the theme palette to legacy colors (hex/rgb, never lab/oklch),
 *   - keep every modern color function behind `@supports`, so Chromium 109
 *     skips it instead of invalidating a declaration,
 *   - emit the unlayered alpha fallback block for theme-token opacities.
 *
 * Run after `npm run build:win7` (or use `npm run verify:win7-css`).
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import postcss from "postcss";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const ASSETS = path.join(DIST, "assets");

const failures = [];
const notes = [];

function fail(message) {
  failures.push(message);
}

function insideSupports(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && parent.name === "supports") return true;
  }
  return false;
}

if (!existsSync(ASSETS)) {
  console.error("✗ dist/assets not found. Run `npm run build:win7` first.");
  process.exit(1);
}

const cssFiles = readdirSync(ASSETS).filter((file) => file.endsWith(".css"));
if (cssFiles.length === 0) {
  console.error("✗ No CSS asset found in dist/assets.");
  process.exit(1);
}

const cssPath = path.join(ASSETS, cssFiles[0]);
const css = readFileSync(cssPath, "utf8");
const root = postcss.parse(css);

// 1. No modern color syntax outside @supports.
const modern = [];
root.walkDecls((decl) => {
  if (insideSupports(decl)) return;
  if (/(?:oklch|lab|display-p3|color-mix)\(/i.test(decl.value)) {
    modern.push(`${decl.prop}: ${decl.value}`);
  }
});
if (modern.length > 0) {
  fail(
    `${modern.length} declaration(s) use color syntax Chromium 109 does not support: ` +
      modern.slice(0, 3).join("; "),
  );
} else {
  notes.push("modern color functions are confined to @supports guards");
}

// 2. The theme palette must be legacy-resolved.
let background;
root.walkRules((rule) => {
  if (rule.selector !== ":root" || insideSupports(rule)) return;
  for (const node of rule.nodes ?? []) {
    if (node.type === "decl" && node.prop === "--background") background = node.value.trim();
  }
});
if (!background || !/^(?:#[0-9a-f]{3,8}|rgba?\()/i.test(background)) {
  fail(`--background did not lower to a legacy color (got ${background ?? "nothing"}).`);
} else {
  notes.push(`theme palette lowered (--background: ${background})`);
}

// 3. The alpha fallback block must be present and top-level.
const guards = root.nodes.filter(
  (node) =>
    node.type === "atrule" &&
    node.name === "supports" &&
    node.params.includes("not (color: color-mix"),
);
if (guards.length !== 1) {
  fail(`Expected exactly one alpha fallback @supports block, found ${guards.length}.`);
}

if (guards.length === 1) {
  const guard = guards[0];
  if (guard.parent !== root) fail("The alpha fallback block is nested; it must be top-level/unlayered.");

  const rules = new Map();
  guard.walkRules((rule) => {
    for (const node of rule.nodes ?? []) {
      if (node.type === "decl") rules.set(`${rule.selector}|${node.prop}`, node.value);
    }
  });

  notes.push(`${rules.size} alpha fallback declarations`);

  const samples = [
    { selector: ":root .bg-destructive\\/10", prop: "background-color", alpha: 10 },
    { selector: ".dark .bg-destructive\\/10", prop: "background-color", alpha: 10 },
    { selector: ":root .bg-primary\\/8", prop: "background-color", alpha: 8 },
    { selector: ":root .from-primary\\/10", prop: "--tw-gradient-from", alpha: 10 },
  ];

  for (const sample of samples) {
    const value = rules.get(`${sample.selector}|${sample.prop}`);
    if (!value) {
      fail(`Missing alpha fallback for ${sample.selector} { ${sample.prop} }.`);
      continue;
    }
    const match = /^rgb\(\d+ \d+ \d+ \/ ([\d.]+)%\)$/.exec(value);
    if (!match) {
      fail(`Unexpected fallback value for ${sample.selector}: ${value}`);
      continue;
    }
    if (Number(match[1]) !== sample.alpha) {
      fail(
        `Fallback alpha for ${sample.selector} is ${match[1]}%, expected ${sample.alpha}%.`,
      );
    }
  }

  // Dark-mode --input is translucent (15%); at 30% it must compose, not become
  // the fully opaque token.
  const darkInput = rules.get(".dark\\:bg-input\\/30:is(.dark *)|background-color");
  if (!darkInput) {
    fail("Missing alpha fallback for dark:bg-input/30.");
  } else {
    const match = /^rgb\(\d+ \d+ \d+ \/ ([\d.]+)%\)$/.exec(darkInput);
    if (!match || Number(match[1]) >= 10) {
      fail(`dark:bg-input/30 alpha was not composed correctly (got ${darkInput}).`);
    }
  }
}

// 4. The HTML entry must exist.
if (!existsSync(path.join(DIST, "index.html"))) {
  fail("dist/index.html is missing.");
}

console.log(`Chromium 109 stylesheet check — ${path.relative(ROOT, cssPath)}`);
for (const note of notes) console.log(`  ✓ ${note}`);

if (failures.length > 0) {
  for (const message of failures) console.error(`  ✗ ${message}`);
  process.exit(1);
}

console.log("  ✓ Win7 stylesheet contract satisfied");
