/**
 * Fails fast if the dependency tree drifted off the last Windows 7 compatible
 * Tauri line.
 *
 * Tauri 2.12 moved to `windows` 0.62 / `webview2-com` 0.39 and dropped Windows
 * 7. The win7 build must stay on the 2.11.x line (wry 0.55 / webview2-com
 * 0.38 / windows 0.61). Run this in CI before a win7 build.
 *
 * The CLI is a build tool and is allowed to be newer: the Rust crates decide
 * the produced binary's Windows baseline, while tauri-cli >= 2.12 is required
 * to honor `CARGO_BUILD_TARGET` (needed for tier-3 win7 targets).
 *
 * `dirs-sys` must stay >= 0.5. 0.4 (pulled by dirs 5) depends on windows-sys
 * 0.48, whose `windows_i686_msvc` build script only emits its native link path
 * when TARGET is the stock `i686-pc-windows-msvc` triple. With the win7 triple
 * the linker then cannot find `windows.0.48.5.lib` (LNK1181).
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

const [cliMajor, cliMinor] = cliVersion.split(".").map(Number);
const cliOk = cliMajor === 2 && cliMinor >= 12;
console.log(
  `  ${cliOk ? "✓" : "✗"} @tauri-apps/cli ${cliVersion} (need >= 2.12 for CARGO_BUILD_TARGET support)`,
);
if (!cliOk) failures.push("@tauri-apps/cli must be >= 2.12");

const dirsSys = cargo.get("dirs-sys") ?? [];
const oldDirsSys = dirsSys.filter((version) => {
  const [major, minor] = version.split(".").map(Number);
  return major === 0 && minor < 5;
});
const dirsSysOk = oldDirsSys.length === 0;
console.log(
  `  ${dirsSysOk ? "✓" : "✗"} dirs-sys       ${dirsSys.join(", ") || "missing"} (need >= 0.5)`,
);
if (!dirsSysOk) {
  failures.push(
    "dirs-sys must be >= 0.5 (dirs 5 pulls windows-sys 0.48, which cannot link on the win7 triple)",
  );
}

if (failures.length > 0) {
  console.error(
    "\nThe tree is no longer Windows 7 compatible:\n" +
      failures.map((failure) => `  - ${failure}`).join("\n") +
      "\n\nTauri 2.12+ dropped Windows 7. Restore the 2.11.x Rust lock (or run " +
      "`cargo update -p tauri --precise 2.11.2`) before building the win7 " +
      "flavor. The npm CLI must be >= 2.12 and `dirs` must stay on 6.x.",
  );
  process.exit(1);
}

console.log("  ✓ Windows 7 compatible dependency line");
