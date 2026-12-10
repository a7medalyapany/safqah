/**
 * Checks that the built Windows 7 artifacts really are the architecture they
 * claim to be.
 *
 * The most common 32-bit build mistake is pairing an i686 app with a 64-bit
 * WebView2 fixed runtime (or the reverse). The app then installs fine and fails
 * at launch with a cryptic WebView2 error, or the installer refuses the runtime.
 * This reads the PE header of both binaries and compares the machine type with
 * the Rust target.
 *
 * Usage:
 *   node scripts/verify-win7-arch.mjs
 *   node scripts/verify-win7-arch.mjs --target i686-win7-windows-msvc --require-runtime
 *   node scripts/verify-win7-arch.mjs --binary path/to/app.exe --runtime path/to/msedgewebview2.exe
 *
 * Run after `tauri build` (the binary) and after staging the runtime.
 */

import { closeSync, existsSync, openSync, readSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MACHINES = {
  0x014c: { name: "i386", bits: 32 },
  0x8664: { name: "x86-64", bits: 64 },
  0xaa64: { name: "ARM64", bits: 64 },
  0x01c0: { name: "ARM", bits: 32 },
  0x01c4: { name: "ARMv7", bits: 32 },
};

function expectedMachine(target) {
  if (/^(i[3-6]86)-/.test(target)) return 0x014c;
  if (target.startsWith("x86_64-")) return 0x8664;
  if (target.startsWith("aarch64-")) return 0xaa64;
  return null;
}

/** Returns the PE `Machine` field, or null if the file has no PE header. */
function peMachine(file) {
  const fd = openSync(file, "r");
  try {
    const dos = Buffer.alloc(64);
    if (readSync(fd, dos, 0, 64, 0) !== 64) return null;
    if (dos[0] !== 0x4d || dos[1] !== 0x5a) return null; // "MZ"

    const peOffset = dos.readUInt32LE(0x3c);
    const header = Buffer.alloc(6);
    if (readSync(fd, header, 0, 6, peOffset) !== 6) return null;
    if (header.toString("ascii", 0, 4) !== "PE\u0000\u0000") return null;

    return header.readUInt16LE(4);
  } finally {
    closeSync(fd);
  }
}

function describe(machine) {
  const info = MACHINES[machine];
  return info ? `${info.name} (${info.bits}-bit)` : `unknown (0x${machine.toString(16)})`;
}

function displayPath(file) {
  const relative = path.relative(ROOT, file);
  return relative.startsWith("..") ? file : relative;
}

function parseArgs(argv) {
  const options = {
    target: process.env.WIN7_TARGET || "i686-win7-windows-msvc",
    binary: null,
    runtime: path.join(ROOT, "src-tauri/win7/webview2-runtime/msedgewebview2.exe"),
    requireRuntime: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--target") options.target = argv[++i];
    else if (arg === "--binary") options.binary = argv[++i];
    else if (arg === "--runtime") options.runtime = argv[++i];
    else if (arg === "--require-runtime") options.requireRuntime = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: verify-win7-arch.mjs [--target <triple>] [--binary <exe>] " +
          "[--runtime <exe>] [--require-runtime]",
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }

  if (!options.binary) {
    options.binary = path.join(
      ROOT,
      "src-tauri/target",
      options.target,
      "release/safqah.exe",
    );
  }

  return options;
}

const options = parseArgs(process.argv.slice(2));
const expected = expectedMachine(options.target);
if (expected === null) {
  console.error(`Unsupported Windows 7 target triple: ${options.target}`);
  process.exit(2);
}

const failures = [];
const notes = [];

function check(label, file, { required }) {
  if (!existsSync(file)) {
    if (required) {
      failures.push(`${label} not found: ${displayPath(file)}`);
    } else {
      notes.push(`${label} not staged yet: ${displayPath(file)}`);
    }
    return;
  }

  const machine = peMachine(file);
  if (machine === null) {
    failures.push(`${label} is not a PE executable: ${displayPath(file)}`);
    return;
  }

  const ok = machine === expected;
  const line = `${label} ${displayPath(file)} — ${describe(machine)}`;
  if (ok) {
    notes.push(line);
  } else {
    failures.push(
      `${line} (expected ${describe(expected)} for ${options.target})`,
    );
  }
}

console.log(`Windows 7 architecture check — ${options.target}`);
check("app", options.binary, { required: true });
check("runtime", options.runtime, { required: options.requireRuntime });

for (const note of notes) console.log(`  ✓ ${note}`);

if (failures.length > 0) {
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  if (failures.some((f) => f.startsWith("runtime"))) {
    console.error(
      "\nThe WebView2 fixed runtime must match the target architecture " +
        "(x86 for i686, x64 for x86_64). Re-stage the correct runtime.",
    );
  }
  process.exit(1);
}

console.log(
  `  ✓ architecture matches ${options.target} (${describe(expected)})`,
);
