# Windows 7 legacy build

This branch (`win7-legacy`) produces a Windows 7 SP1 installer from the same
source tree as the normal release. It is a **frozen compatibility flavor**, not
a supported platform: Windows 7 is end-of-life and the bundled browser engine
(WebView2 109 / Chromium 109) has not received security fixes since January
2023.

Keep this build separate from the main release pipeline.

## Relationship to `main`

`main` and `win7-legacy` share the same application code; only the compatibility
layer described below is branch-specific. Feature work lands on one branch and is
cherry-picked to the other, so `package.json` conflicts on every cherry-pick:
`main` has no `win7*` scripts and keeps `verify:pos` / `verify:smoke`.

Resolve those conflicts by keeping the **target** branch's own `scripts` block
and taking everything else from the incoming commit. Never add the `win7*`
scripts to `main`, and never drop the `verify:*` scripts here.


---

## Why the normal build cannot run on Windows 7

| Component | Normal build | Windows 7 requirement |
| --- | --- | --- |
| Tauri | 2.12+ dropped Windows 7 | `2.11.x` (last release with Win7 support) |
| Rust | 1.78+ raises the OS baseline to Windows 10 | `i686-win7-windows-msvc` (default) / `x86_64-win7-windows-msvc` (Tier 3, `build-std`) |
| WebView2 | current Evergreen runtime | the 109 line is the last Win7-compatible runtime (Chromium 109); the last **fixed-version** build is `109.0.1518.78` |
| Tailwind CSS | v4 emits `oklch()` / `lab()` / `color-mix()` | Chromium 109 supports none of them |
| Installer | MSI downloads the current WebView2 bootstrapper | NSIS + a bundled 109 fixed runtime |

The JS bundle is already built for `chrome105` in `vite.config.ts`, so no JS
changes are needed.

## What this branch adds

| File | Purpose |
| --- | --- |
| `vite.win7.config.ts` | Wraps the normal Vite config and enables the Win7 CSS compatibility plugin |
| `scripts/win7-css.mjs` | Lowers the stylesheet to Chromium 109 and adds `rgba()` fallbacks for theme-token opacities |
| `scripts/verify-win7-css.mjs` | Fails if modern color syntax leaks outside `@supports` or a fallback is missing |
| `scripts/verify-win7-render.mjs` | Loads the built CSS in a real Chromium 109 and asserts the computed colors |
| `scripts/verify-win7-deps.mjs` | Fails if Tauri/wry/webview2-com drift off the Win7-compatible line |
| `src-tauri/tauri.win7.conf.json` | NSIS-only bundle + fixed WebView2 109 runtime |
| `src-tauri/win7/webview2-runtime/` | Where the extracted 109 fixed runtime goes (gitignored) |
| `.github/workflows/release-win7.yml` | Manual pipeline that builds the installer |

No React or Rust application code is changed.

---

## Build machine prerequisites

- Windows 10/11 x64 with **Visual Studio 2022 C++ build tools** (MSVC + Windows
  SDK, including the **x86 toolset**). GitHub's `windows-latest` runner already
  has this. The build machine does not need to be 32-bit; it cross-compiles the
  32-bit target.
- **Node.js 20.19+ or 22.12+** (Vite 8 requirement).
- **Rust nightly with `rust-src`**. The workflow pins `nightly-2025-09-28`,
  which is known to build the Win7 `std`. If you bump it, verify the target
  still builds.
- The **WebView2 109 fixed runtime for x86** (the 32-bit one).

You do **not** build on Windows 7.

---

## One-time: obtain the WebView2 109 fixed runtime

Microsoft stopped shipping 109 through the Evergreen bootstrapper and the
fixed-version download page only serves current versions. `109.0.1518.140` was
an **Evergreen update**, not a fixed-version build, so the last fixed runtime on
the 109 line — and the one this branch uses — is `109.0.1518.78`.

The known-good archive is
`Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x86.cab`:

- source: <https://github.com/westinyang/WebView2RuntimeArchive/releases/tag/109.0.1518.78>
- SHA-256: `c507e0df03fe941f6669b74faf713545708653d568d1dce1e683cbe707382253`
- `msedgewebview2.exe` must report product version `109.0.1518.78` and be i386

Redistribution is covered by the WebView2 distribution terms; keep the license
files that ship with the runtime.

Extract it with `expand.exe` on Windows:

```powershell
expand.exe Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x86.cab `
  -F:* src-tauri/win7/webview2-runtime
```

Or with `7z` / `cabextract` on Linux:

```bash
7z x -osrc-tauri/win7/webview2-runtime Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x86.cab
```

The cab extracts into a versioned subfolder. `src-tauri/win7/webview2-runtime/msedgewebview2.exe`
must end up directly in that folder, so move the subfolder's contents up one
level (the CI staging step does this automatically). The folder is gitignored.

If you no longer have the cab, the runtime is also present on any machine that
runs 109, under
`C:\Program Files (x86)\Microsoft\EdgeWebView\Application\109.0.1518.78`.
Zip that folder so `msedgewebview2.exe` is at the top level, then check
`(Get-Item msedgewebview2.exe).VersionInfo.ProductVersion` before using it.

To use the runtime in CI, upload the cab/zip where the runner can read it
anonymously (public release asset or internal HTTPS server) and set
`WEBVIEW2_109_RUNTIME_X86_URL` to that URL. Also set
`WEBVIEW2_109_RUNTIME_X86_SHA256` so a replaced or corrupted archive fails the
build instead of shipping.

### Alternative: preinstall the runtime

If you already install the 109 Evergreen runtime on every Win7 machine, change
`src-tauri/tauri.win7.conf.json` to:

```json
"webviewInstallMode": { "type": "skip" }
```

The installer then shrinks to roughly the normal size, but it will not start if
the runtime is missing.

---

## Local build

Run everything from the repository root.

```powershell
npm ci
npm run verify:win7-deps
npm run verify:win7-css     # frontend-only, no Rust needed

rustup toolchain install nightly-2025-09-28 --profile minimal --component rust-src
$env:RUSTUP_TOOLCHAIN = "nightly-2025-09-28"

# Tier-3 targets are not in `rustup target list`, so `tauri build --target`
# rejects them. Set the target through Cargo instead.
$env:CARGO_BUILD_TARGET = "i686-win7-windows-msvc"

# The win7 target reports target_vendor = "win7"; crates such as `ctor`
# only enable their MSVC link sections for target_vendor = "pc". Add the
# cfg the target is really using (it is a normal Windows MSVC target).
$env:RUSTFLAGS = '--cfg target_vendor="pc" -A explicit_builtin_cfgs_in_flags'

npx tauri build `
  --bundles nsis `
  --config src-tauri/tauri.win7.conf.json `
  -- --locked -Z build-std=std,panic_abort

node scripts/verify-win7-arch.mjs --target i686-win7-windows-msvc --require-runtime
```

Artifact (32-bit):

```
src-tauri/target/i686-win7-windows-msvc/release/bundle/nsis/*-setup.exe
```

The architecture check reads the PE header of `safqah.exe` and
`msedgewebview2.exe` and fails if either is 64-bit. This is the single most
common cause of an installer that builds but will not launch.

Why `CARGO_BUILD_TARGET` instead of `--target`: the Win7 targets are **Tier 3**,
so `rustup target list` does not know them and `tauri build --target …` fails
with "Target … does not exist". Cargo/tauri-cli read the target from the
environment instead, and `-Z build-std` builds the standard library for it.
This requires `@tauri-apps/cli` 2.12 or newer (the repo pins 2.13.0); the CLI is
only a build tool, the produced binary's OS baseline still comes from the
pinned Rust crates.

To build 64-bit instead, swap the target for `x86_64-win7-windows-msvc` and
stage the x64 runtime.

`--locked` is not optional: if `Cargo.lock` is regenerated, cargo would resolve
Tauri 2.12+ and the binary would stop working on Win7.

---

## CI/CD

The workflow runs on every push to `win7-legacy`, and can also be started from
**Actions → Release (Windows 7 legacy) → Run workflow**. The push trigger is
what makes it runnable without merging this branch into `main`: GitHub only
registers `workflow_dispatch` workflows that exist on the default branch.

Until a runtime URL is configured the job runs in **compile-only** mode: it
builds the 32-bit app, checks its PE architecture and the stylesheet, and skips
the installer.

Before the first installer run, add repository variables (Settings → Secrets
and variables → Actions → Variables):

- `WEBVIEW2_109_RUNTIME_X86_URL` — a zip or cab of the **x86** 109 fixed runtime (required)
- `WEBVIEW2_109_RUNTIME_X86_SHA256` — SHA-256 of that archive (strongly recommended)
- `WEBVIEW2_109_RUNTIME_X64_URL` / `..._X64_SHA256` — only for the x64 target

The known-good x86 values for this branch:

```text
URL    https://github.com/westinyang/WebView2RuntimeArchive/releases/download/109.0.1518.78/Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x86.cab
SHA256 c507e0df03fe941f6669b74faf713545708653d568d1dce1e683cbe707382253
```

The URL is fetched with a plain `Invoke-WebRequest` on a GitHub-hosted runner,
so it must be reachable **without authentication**. A release asset in a public
repository or an internal HTTPS file server both work; a private repository's
release asset does not.

The workflow:

1. runs `npm ci` and `npm run verify:win7-deps`,
2. installs the pinned nightly with `rust-src`,
3. when a runtime URL is set, downloads and stages the 109 runtime for the
   selected architecture; otherwise it builds with `--no-bundle`,
4. runs `tauri build` with the Win7 target, `--locked` and `build-std`,
5. verifies the binary (and, when bundled, the WebView2 runtime) is 32-bit
   (`verify-win7-arch.mjs`),
6. verifies the generated stylesheet, and
7. uploads artifacts: the NSIS installer when a runtime is configured,
   otherwise the raw `safqah.exe` for smoke testing on Windows 10/11.

It does not create a GitHub release, so the normal `Release` workflow (Windows
10/11, MSI) stays untouched.

---

## Target machine prerequisites

Install these on each Windows 7 machine before the app:

- **Windows 7 SP1 32-bit** (x86). If the machine is 64-bit, use the x64 target.
- **KB4474419** (SHA-2 code-signing support) and **KB4490628** (servicing stack)
- **KB2533623** (needed by newer DLL loading paths)
- **Universal C Runtime** (`KB2999226`) or the **x86 VC++ 2015–2022 redistributable**
- At least 2 GB RAM. A 32-bit process can address ~4 GB total, which is plenty
  for the POS workload but leaves no room for a 64-bit-only add-on.
- TLS 1.2 enabled only if anything is downloaded; the app itself is offline

With the default `fixedRuntime` mode, WebView2 is bundled into the install dir
(`$INSTDIR\win7\webview2-runtime`) and the app points
`WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` at it, so no separate installation is
needed.

## How to test, in order

Run the cheap checks first; each one catches a different class of failure.

### 1. Any machine, no Rust (seconds)

```bash
npm ci
npm run verify:win7-deps    # Tauri/wry/webview2-com are still Win7-compatible
npm run verify:win7-css     # builds the win7 frontend and checks the stylesheet
npm test                    # app logic unchanged
```

Optional but recommended — run the stylesheet in the actual engine:

```bash
CHROMIUM_EXECUTABLE=/path/to/chromium-109/chrome npm run verify:win7-render
```

### 2. Any Windows 10/11 machine (no installer)

A compile-only CI run (no WebView2 109 runtime configured) uploads
`safqah-win7-i686-win7-windows-msvc-app.zip` from the run's **Artifacts**
section. Extract `safqah.exe` and run it: it is the real 32-bit Win7 binary,
but it uses the machine's system WebView2 instead of the bundled 109 runtime.
This is the quickest way to exercise the UI, database and printing before
touching a VM. It does **not** prove Win7 compatibility; the WebView2 runtime
and OS APIs still need the VM test.

### 3. After the Windows build (before shipping)

```powershell
node scripts/verify-win7-arch.mjs --target i686-win7-windows-msvc --require-runtime
```

This checks the PE header of `safqah.exe` and `msedgewebview2.exe`. Both must be
`i386`. It is the fastest way to catch the "64-bit runtime on a 32-bit app"
mistake, which builds fine and fails on launch.

Also confirm the installer name contains `_x86-`:

```text
src-tauri/target/i686-win7-windows-msvc/release/bundle/nsis/Safqah POS_0.2.1_x86-setup.exe
```

### 4. On a real Windows 7 SP1 32-bit VM

Install the prerequisites above, run the installer, then follow the smoke test
below. This is the only step that proves WebView2, the installer and printing
work.

### Smoke test on a real Windows 7 32-bit VM

First confirm the two binaries are 32-bit and the bundled runtime is 109:

```powershell
$app = "$env:LOCALAPPDATA\Safqah POS"

# The installed executable is named after the Cargo package.
Get-PEArch "$app\safqah.exe"                       # expect x86 (32-bit)
Get-PEArch "$app\win7\webview2-runtime\msedgewebview2.exe"   # expect x86 (32-bit)

(Get-Item "$app\win7\webview2-runtime\msedgewebview2.exe").VersionInfo.ProductVersion
# expect 109.0.1518.78
```

`Get-PEArch` is the small helper below. On a 32-bit OS a 64-bit executable
cannot start at all ("not a valid Win32 application"), so a successful first
launch already proves the app is 32-bit; this check catches the runtime.

```powershell
function Get-PEArch([string]$Path) {
  $fs = [IO.File]::OpenRead($Path)
  try {
    $br = New-Object IO.BinaryReader($fs)
    $fs.Position = 0x3c
    $pe = $br.ReadInt32()
    $fs.Position = $pe + 4
    switch ($br.ReadUInt16()) {
      0x014c { 'x86 (32-bit)' }
      0x8664 { 'x64 (64-bit)' }
      default { 'unknown' }
    }
  } finally { $fs.Dispose() }
}
```

Confirm the running webview comes from the bundled folder, not a system
runtime:

```powershell
Get-Process msedgewebview2 -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty Path |
  Select-Object -Unique
# every path should start with "$env:LOCALAPPDATA\Safqah POS\win7\webview2-runtime\"
```

Then exercise the app:

- first launch and database creation
- login as `admin` / `admin123`, then change the password
- create a sale, apply a discount, use a barcode scanner
- print a receipt (uses `wmic` to enumerate printers — present on Win7)
- create an expense / supplier invoice
- backup to a file and restore
- reopen after a reboot (SQLite WAL + `%APPDATA%\pos\pos.db`)

Screenshot the login, dashboard and a receipt. If the window is blank, check:

- `%APPDATA%\pos\` contains `pos.db` (plus `-wal` / `-shm`) — the database,
- `%LOCALAPPDATA%\Safqah POS\win7\webview2-runtime\msedgewebview2.exe` exists
  and is the 32-bit 109 runtime — a missing or mismatched runtime is the usual
  cause of a blank window,
- the app's log output (build a debug build if you need console output).

---

## How the stylesheet compatibility works

`scripts/win7-css.mjs` runs during `vite build` for the Win7 config only:

1. **Lightning CSS** targets `chrome 109`, which rewrites the `oklch()` theme
   palette to hex/rgb and moves `lab()` / `color(display-p3)` / `color-mix()`
   values behind `@supports` guards.
2. Two problems remain for theme-token opacities: Tailwind's fallback is the
   **opaque** token, so `bg-destructive/10 text-destructive` would become
   unreadable solid red. The plugin resolves each token for the light and dark
   themes and appends an **unlayered**
   `@supports not (color: color-mix(...))` block with exact
   `rgb(R G B / alpha%)` values. Unlayered rules beat Tailwind's `@layer
   utilities`, and dark-mode tokens that are already translucent (for example
   `--input`) have their alpha composed correctly.

`npm run verify:win7-css` enforces the contract: no modern color function
outside `@supports`, a legacy `--background`, the fallback block present and
unlayered, and sample rules (`bg-destructive/10`, `bg-primary/8`,
`from-primary/10`, `dark:bg-input/30`) resolving to the right alpha.

**Visual differences:** translucent theme surfaces render with correct alpha
instead of becoming opaque. A few effects may look slightly flatter in dark
mode, but every state remains readable. The normal Windows 10/11 build is
unaffected.

---

## Testing without Windows 7

- `npm run verify:win7-css` builds the Win7 frontend and checks the CSS
  contract in a few seconds. No browser needed.
- `npm run verify:win7-render` goes further: it loads the built stylesheet into
  a real Chromium 109 and asserts the computed colors (light, dark and hover),
  including the translucent-token composition. Download the engine once:

  ```bash
  # anywhere outside the repo
  npm i playwright-core@1.29.1
  npx playwright-core install chromium   # Chromium 109.0.5414.46

  # from the repo root, after `npm run build:win7`
  CHROMIUM_EXECUTABLE=$HOME/.cache/ms-playwright/chromium-1041/chrome-linux/chrome \
    npm run verify:win7-render
  ```

  The script refuses to run on an engine that supports `color-mix()`, because
  that would not exercise the fallback path.

- Cross-checking the whole app (not just CSS) in Chromium 109 is possible with
  the reports smoke test, but its Tauri stub must match the current auth
  commands; it currently stops at the login screen. Treat it as a separate,
  maintained harness rather than a Win7 gate.

A real Win7 VM is still required for WebView2, the installer and printing.

---

## Updating dependencies

- **Never run `cargo update` or `npm update` on this branch.**
- `src-tauri/Cargo.toml` pins `tauri = "=2.11.2"` and `tauri-build = "=2.6.2"`;
  `package.json` pins `@tauri-apps/cli` to `2.13.0`. Do not widen the Rust ranges.
- Tauri 2.12+ cannot be used. `npm run verify:win7-deps` fails if
  `tauri`/`wry`/`webview2-com`/`windows` leave the 2.11 line, if the CLI drops
  below 2.12, or if `dirs-sys` drops below 0.5.
- Keep `dirs = "6"` in `src-tauri/Cargo.toml`. `dirs` 5 pulls `dirs-sys` 0.4 →
  `windows-sys` 0.48, whose `windows_i686_msvc` build script only links its
  import library for the stock `i686-pc-windows-msvc` triple and fails with
  `LNK1181: cannot open input file 'windows.0.48.5.lib'` on the win7 triple.
- If a security fix must be backported, pin the exact patch, rebuild, and re-run
  the full Win7 smoke test.
- The last known-good nightly for the Win7 `std` is `nightly-2025-09-28`; the
  workflow exposes it as an input.

---

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `can't find crate for std` / `E0463` | `rust-src` missing or wrong toolchain. Install `--component rust-src` and set `RUSTUP_TOOLCHAIN` to that nightly. |
| `failed to find tool "clang"` / linker errors | Visual Studio 2022 C++ build tools or Windows SDK missing. |
| Installer rejects Windows 7 | You built an MSI. Use `--bundles nsis`; the MSI bootstrapper path is Win10-only. |
| App launches but has no colors | The Win7 CSS plugin did not run. Run `npm run verify:win7-css`; make sure the build used `vite.win7.config.ts`. |
| `entry point not found` at startup | The binary was built for the Win10 baseline (wrong target/toolchain), or the WebView2 109 runtime is missing/mismatched (x64 vs x86). |
| `not a valid Win32 application` on launch | The app or runtime is 64-bit but the OS is 32-bit. Run `verify:win7-arch`; stage the x86 runtime and build `i686-win7-windows-msvc`. |
| `Target i686-win7-windows-msvc does not exist` | Win7 targets are Tier 3 and absent from `rustup target list`, so `tauri build --target` rejects them. Set `CARGO_BUILD_TARGET` instead (see Local build). |
| `LNK1181: cannot open input file 'windows.0.48.5.lib'` | `dirs` fell back to 5.x → `dirs-sys` 0.4 → `windows-sys` 0.48, whose import-lib build script only knows the stock triple. Keep `dirs = "6"` and run `npm run verify:win7-deps`. |
| `error: unexpected --cfg target_vendor="pc"` | rustc denies explicit built-in cfgs. Keep `-A explicit_builtin_cfgs_in_flags` in `RUSTFLAGS`. |
| Fixed runtime not found during bundling | `src-tauri/win7/webview2-runtime/msedgewebview2.exe` is missing or the path in `tauri.win7.conf.json` is wrong. |
| Bundler refuses the Win7 triple | The CLI must be >= 2.12 and the target must come from `CARGO_BUILD_TARGET`, not `--target`. Build the frontend, run `cargo +nightly build --release -Z build-std=std,panic_abort`, then `npx tauri bundle --config src-tauri/tauri.win7.conf.json`. |

---

## Security

Windows 7 is out of support and Chromium 109 has known, unpatched
vulnerabilities. A POS machine holds prices, customer balances and payment
records. If this build is unavoidable:

- keep the machines off the public internet and on a trusted LAN only,
- restrict USB storage and untrusted installers,
- keep the database backups off-machine,
- plan a migration to Windows 10/11 (or Linux) as soon as the hardware allows.
