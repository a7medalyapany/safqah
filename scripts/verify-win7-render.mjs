/**
 * Verifies the win7 stylesheet in a real pre-`color-mix()` Chromium.
 *
 * The CSS text checks in `verify-win7-css.mjs` prove the fallbacks are present.
 * This script proves the engine actually applies them: it loads the built
 * stylesheet into Chromium 109 (the engine inside WebView2 109) and reads the
 * computed colors.
 *
 * Chromium 109 is not part of the npm toolchain, so point the script at one:
 *
 *   CHROMIUM_EXECUTABLE=/path/to/chrome-109 npm run verify:win7-render
 *
 * `npx playwright-core@1.29.1 install chromium` downloads exactly Chromium 109.
 * The script fails if the engine supports `color-mix()` — that would mean it is
 * too new to validate the fallback path, not that the build is wrong.
 *
 * Run after `npm run build:win7`.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(ROOT, "dist", "assets");

const EXECUTABLE = process.env.CHROMIUM_EXECUTABLE;
if (!EXECUTABLE) {
  console.error(
    "✗ CHROMIUM_EXECUTABLE is not set. Point it at a Chromium 109 build:\n" +
      "    npx playwright-core@1.29.1 install chromium\n" +
      "  then pass the downloaded chrome binary.",
  );
  process.exit(2);
}

function fail(message) {
  failures.push(message);
}
const failures = [];

/** Parse `rgb(R G B / A%)` or `rgba(R, G, B, A)` into numeric channels. */
function parseColor(value) {
  const slash = /^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/.exec(value);
  const comma = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)$/.exec(value);
  const match = slash ?? comma;
  if (!match) return null;
  const alpha =
    match[4] === undefined ? 1 : parseFloat(match[4]) / (match[5] === "%" ? 100 : 1);
  return { r: +match[1], g: +match[2], b: +match[3], a: alpha };
}

function close(a, b, tolerance = 0.02) {
  return Math.abs(a - b) <= tolerance;
}

function expectColor(label, actual, expected) {
  const got = parseColor(actual);
  if (!got) {
    fail(`${label}: could not parse computed color ${JSON.stringify(actual)}`);
    return;
  }
  const ok =
    got.r === expected.r &&
    got.g === expected.g &&
    got.b === expected.b &&
    close(got.a, expected.a);
  if (!ok) {
    fail(
      `${label}: computed ${actual}, expected rgb(${expected.r} ${expected.g} ${expected.b} / ${Math.round(expected.a * 100)}%)`,
    );
  }
}

if (!existsSync(path.join(ASSETS, "index.html")) && !existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("✗ dist/index.html not found. Run `npm run build:win7` first.");
  process.exit(2);
}

const cssFile = readdirSync(ASSETS).find((file) => file.endsWith(".css"));
if (!cssFile) {
  console.error("✗ No CSS asset found in dist/assets. Run `npm run build:win7` first.");
  process.exit(2);
}
const css = readFileSync(path.join(ASSETS, cssFile), "utf8");

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
<body>
  <div id="destructive" class="bg-destructive/10">x</div>
  <div id="primary" class="bg-primary/8">x</div>
  <div id="border" class="border-border/70">x</div>
  <div id="gradient" class="from-primary/10">x</div>
  <div id="muted" class="hover:bg-muted/40">x</div>
  <div id="input" class="dark:bg-input/30">x</div>
</body></html>`;

const browser = await chromium.launch({ executablePath: EXECUTABLE, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "load" });

  const engine = await page.evaluate(() => ({
    hasColorMix: CSS.supports("color: color-mix(in oklab, red 10%, transparent)"),
    hasSlashRgb: CSS.supports("color: rgb(228 0 20 / 10%)"),
  }));

  if (engine.hasColorMix) {
    console.error(
      "✗ This Chromium supports color-mix(); it cannot validate the fallback path.\n" +
        "  Use Chromium 109 (WebView2 109), e.g. `npx playwright-core@1.29.1 install chromium`.",
    );
    process.exit(2);
  }
  if (!engine.hasSlashRgb) {
    fail("engine does not support the rgb(R G B / A%) syntax used by the fallbacks");
  }

  const read = (id, property) =>
    page.evaluate(
      ([id, property]) => {
        const el = document.getElementById(id);
        return el ? getComputedStyle(el).getPropertyValue(property).trim() : null;
      },
      [id, property],
    );

  // Light theme.
  expectColor("light bg-destructive/10", await read("destructive", "background-color"), {
    r: 228, g: 0, b: 20, a: 0.1,
  });
  expectColor("light bg-primary/8", await read("primary", "background-color"), {
    r: 23, g: 23, b: 23, a: 0.08,
  });
  expectColor("light border-border/70", await read("border", "border-top-color"), {
    r: 229, g: 229, b: 229, a: 0.7,
  });
  expectColor("light from-primary/10", await read("gradient", "--tw-gradient-from"), {
    r: 23, g: 23, b: 23, a: 0.1,
  });

  // Hover state.
  await page.hover("#muted");
  await page.waitForTimeout(100);
  expectColor("hover:bg-muted/40", await read("muted", "background-color"), {
    r: 245, g: 245, b: 245, a: 0.4,
  });

  // Dark theme. `--input` in dark mode is already translucent (#ffffff26 = 15%),
  // so `dark:bg-input/30` must compose to 4.5%, not jump to 15% or 30%.
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(50);

  expectColor("dark bg-destructive/10", await read("destructive", "background-color"), {
    r: 255, g: 101, b: 104, a: 0.1,
  });
  expectColor("dark bg-primary/8", await read("primary", "background-color"), {
    r: 229, g: 229, b: 229, a: 0.08,
  });
  expectColor("dark from-primary/10", await read("gradient", "--tw-gradient-from"), {
    r: 229, g: 229, b: 229, a: 0.1,
  });
  expectColor("dark:bg-input/30", await read("input", "background-color"), {
    r: 255, g: 255, b: 255, a: 0.045,
  });
} finally {
  await browser.close();
}

console.log(`Chromium 109 render check — ${cssFile}`);
if (failures.length > 0) {
  for (const message of failures) console.error(`  ✗ ${message}`);
  process.exit(1);
}
console.log("  ✓ theme-token opacity fallbacks apply in light, dark and hover states");
