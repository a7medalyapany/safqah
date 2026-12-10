/**
 * Fails fast if the dependency tree drifted off the last Windows 7 compatible
 * Tauri line.
 *
 * Tauri 2.12 moved to `windows` 0.62 / `webview2-com` 0.39 and dropped Windows
 * 7. The win7 build must stay on the 2.11.x line (wry 0.55 / webview2-com
 * 0.38 / windows 0.61). Run this in CI before a win7 build.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readCargoLock(file) {
  const text = readFileSync(file, "utf8");
  const packages = new Map();
  const re = /\[\[package\]\]\s*name = "([^"]+)"\s*version = "([^"]+)"/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const [, name, version] = match;
    if (!packages.has(name)) packages.set(name, []);
    packages.get(name).push(version);
  }
  return packages;
}

function readNpmLock(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function hasVersion(packages, name, prefix) {
  return (packages.get(name) ?? []).some((version) => version.startsWith(prefix));
}

function rules() {
  return [
    {
      label: "tauri",
      name: "tauri",
      prefix: "2.11.",
      got: (p) => (p.get("tauri") ?? []).join(", ") || "missing",
    },
    {
      label: "wry",
      name: "wry",
      prefix: "0.55.",
      got: (p) => (p.get("wry") ?? []).join(", ") || "missing",
    },
    {
      label: "webview2-com",
      name: "webview2-com",
      prefix: "0.38.",
      got: (p) => (p.get("webview2-com") ?? []).join(", ") || "missing",
    },
    {
      label: "windows",
      name: "windows",
      prefix: "0.61.",
      got: (p) => (p.get("windows") ?? []).join(", ") || "missing",
    },
  ];
}

const cargo = readCargoLock(path.join(ROOT, "src-tauri", "Cargo.lock"));
const npm = readNpmLock(path.join(ROOT, "package-lock.json"));
const cliVersion =
  npm.packages?.["node_modules/@tauri-apps/cli"]?.version ?? "missing";

const failures = [];

console.log("Windows 7 dependency lock check");
for (const rule of rules()) {
  const ok = hasVersion(cargo, rule.name, rule.prefix);
  console.log(`  ${ok ? "✓" : "✗"} ${rule.label.padEnd(14)} ${rule.got(cargo)} (need ${rule.prefix}x)`);
  if (!ok) failures.push(`${rule.name} must be ${rule.prefix}x`);
}

const cliOk = cliVersion.startsWith("2.11.");
console.log(`  ${cliOk ? "✓" : "✗"} @tauri-apps/cli ${cliVersion} (need 2.11.x)`);
if (!cliOk) failures.push("@tauri-apps/cli must be 2.11.x");

if (failures.length > 0) {
  console.error(
    "\nThe tree is no longer Windows 7 compatible:\n" +
      failures.map((failure) => `  - ${failure}`).join("\n") +
      "\n\nTauri 2.12+ dropped Windows 7. Restore the 2.11.x lock (or run " +
      "`cargo update -p tauri --precise 2.11.2` and `npm i @tauri-apps/cli@2.11.2`) " +
      "before building the win7 flavor.",
  );
  process.exit(1);
}

console.log("  ✓ Windows 7 compatible dependency line");
