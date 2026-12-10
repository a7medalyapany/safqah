/**
 * Windows 7 / WebView2 109 compatibility for the production stylesheet.
 *
 * WebView2 stopped at Chromium 109 on Windows 7, but Tailwind CSS v4 targets
 * Chrome 111+. The two gaps that matter here are:
 *
 *   1. Modern color syntax. Tailwind emits `oklch()` theme colors which the
 *      bundler lowers to `lab()` / `color(display-p3 ...)`. Chromium 109 does
 *      not support any of them, so every `var(--background)`-style token would
 *      be invalid and the UI would lose its palette.
 *   2. `color-mix()`. Chromium 109 does not support it. Tailwind does emit a
 *      solid fallback, which is correct for static colors (`bg-black/10`), but
 *      for theme tokens the fallback is the *opaque* token. That turns
 *      `bg-destructive/10 text-destructive` badges into unreadable solid red.
 *
 * This plugin runs on the generated CSS assets only for the win7 build:
 *
 *   - Lightning CSS lowers the sheet to Chromium 109, producing a hex/rgb
 *     palette and moving modern syntax behind `@supports` guards.
 *   - We then append an unlayered `@supports not (color: color-mix(...))` block
 *     with exact `rgb(R G B / alpha%)` replacements, resolved separately for
 *     the light and dark themes.
 *
 * Unlayered rules beat Tailwind's `@layer utilities`, so the overrides win
 * regardless of source order. Only the win7 build uses this plugin; the normal
 * build pipeline is untouched.
 */

import * as lightningcss from "lightningcss";
import postcss from "postcss";

// Lightning CSS encodes versions as `major << 16 | minor << 8 | patch`.
const CHROME_109 = 109 << 16;

// Tailwind's variable-based opacity utilities compile to this exact shape.
const MIX_RE = /color-mix\(in oklab, var\((--[\w-]+)\) ([\d.]+)%, transparent\)/;

const SUPPORTS_GUARD =
  "@supports not (color: color-mix(in lab, red, red))";

function insideSupports(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && parent.name === "supports") return true;
  }
  return false;
}

/** Split a selector list on top-level commas only. */
function splitSelectorList(selector) {
  const parts = [];
  let current = "";
  let depth = 0;
  for (const char of selector) {
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;

    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function prefixSelector(prefix, selector) {
  return splitSelectorList(selector)
    .map((part) => `${prefix} ${part}`)
    .join(",");
}

/**
 * Collect the resolved light/dark color tokens. Rules inside `@supports` are
 * skipped: Lightning CSS keeps a `lab()` enhancement copy there, and the base
 * `:root`/`.dark` blocks already hold the Chromium-109-safe hex values.
 */
function collectThemeVars(root) {
  const light = new Map();
  const dark = new Map();

  root.walkRules((rule) => {
    if (insideSupports(rule)) return;

    const parts = splitSelectorList(rule.selector);
    const isDark = parts.some((part) => part === ".dark" || part.startsWith(".dark "));
    const isRoot = parts.some((part) => part === ":root" || part === ":host");
    if (!isDark && !isRoot) return;

    const target = isDark ? dark : light;
    for (const node of rule.nodes ?? []) {
      if (node.type !== "decl" || !node.prop.startsWith("--")) continue;
      target.set(node.prop, node.value.trim());
    }
  });

  const resolvedDark = new Map(light);
  for (const [key, value] of dark) resolvedDark.set(key, value);
  return { light, dark: resolvedDark };
}

function resolveToken(map, token, seen = new Set()) {
  if (seen.has(token)) return undefined;
  seen.add(token);

  const value = map.get(token);
  if (!value) return undefined;

  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  if (alias) return resolveToken(map, alias[1], seen);
  return value;
}

function parseColor(value) {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      digits = [...digits].map((digit) => digit + digit).join("");
    }
    if (digits.length !== 6 && digits.length !== 8) return null;
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1,
    };
  }

  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i.exec(
    value,
  );
  if (!rgb) return null;
  const alpha = rgb[4] === undefined ? 1 : parseFloat(rgb[4]) / (rgb[5] === "%" ? 100 : 1);
  return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: alpha };
}

function alphaColor(color, percent) {
  // Multiply the token's own alpha (dark borders/inputs are translucent) by the
  // requested opacity, so dark-mode `--input` at 30% stays subtle.
  const alpha = color.a * (percent / 100);
  return `rgb(${color.r} ${color.g} ${color.b} / ${Number((alpha * 100).toFixed(2))}%)`;
}

function lowerForChrome109(css) {
  return Buffer.from(
    lightningcss.transform({
      filename: "win7.css",
      code: Buffer.from(css),
      minify: true,
      targets: { chrome: CHROME_109 },
    }).code,
  ).toString("utf8");
}

function buildAlphaFallbacks(root) {
  const { light, dark } = collectThemeVars(root);
  const rules = [];
  const seen = new Set();
  const unresolved = new Set();

  const add = (selector, property, value) => {
    const key = `${selector}|${property}`;
    if (seen.has(key)) return;
    seen.add(key);
    rules.push(`${selector}{${property}:${value}}`);
  };

  root.walkAtRules("supports", (atRule) => {
    if (!atRule.params.includes("color-mix")) return;

    atRule.walkRules((rule) => {
      for (const node of rule.nodes ?? []) {
        if (node.type !== "decl") continue;

        const match = MIX_RE.exec(node.value);
        if (!match) continue;

        const token = match[1];
        const percent = Number(match[2]);
        const lightValue = resolveToken(light, token);
        const darkValue = resolveToken(dark, token) ?? lightValue;
        const lightColor = lightValue ? parseColor(lightValue) : null;
        const darkColor = darkValue ? parseColor(darkValue) : null;

        if (!lightColor || !darkColor) {
          unresolved.add(`${token}=${lightValue ?? "?"}`);
          continue;
        }

        const darkOnly =
          rule.selector.includes(".dark") || rule.selector.includes(":is(.dark");

        if (darkOnly) {
          add(rule.selector, node.prop, alphaColor(darkColor, percent));
        } else {
          add(prefixSelector(":root", rule.selector), node.prop, alphaColor(lightColor, percent));
          add(prefixSelector(".dark", rule.selector), node.prop, alphaColor(darkColor, percent));
        }
      }
    });
  });

  if (unresolved.size > 0) {
    console.warn(
      `[win7-css] ${unresolved.size} color token(s) could not be resolved; their solid fallbacks remain:`,
      [...unresolved].join(", "),
    );
  }

  return rules;
}

export function applyWin7Css(css) {
  const lowered = lowerForChrome109(css);
  const root = postcss.parse(lowered);
  const rules = buildAlphaFallbacks(root);

  if (rules.length === 0) return lowered;

  return (
    lowered +
    `${SUPPORTS_GUARD}{${rules.join("")}}`
  );
}

export function win7CssPlugin() {
  return {
    name: "safqah:win7-css",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "asset" || !output.fileName.endsWith(".css")) continue;

        const source = output.source;
        const css =
          typeof source === "string" ? source : Buffer.from(source).toString("utf8");

        output.source = applyWin7Css(css);
      }
    },
  };
}
