# Debugging Notes

Running log of non-obvious bugs, their root cause, and the fix.
Add entries as you encounter them. This prevents solving the same problem twice.

Format:
```
## [Date] — [Short description]
**Symptom:** What the user/engineer saw
**Root cause:** Why it actually happened
**Fix:** What resolved it
**Prevention:** How to avoid it next time
```

---

<!-- Entries go below this line as the project progresses -->

## 2026-06-23 — Reports page crashes only on shipped Windows builds

**Symptom:** On Windows installs built by the CI/CD pipeline, navigating to the
Reports page showed the global error screen ("حدث خطأ غير متوقع / يرجى إعادة
تشغيل البرنامج"). Restarting the app did not help. Everything worked in `tauri
dev` on Fedora.

**Root cause:** Two compounding issues, both invisible during `tauri dev` on
Linux:
1. The Reports route is `lazy(() => import("@/modules/reports"))`. When the
   reports chunk fails to load/parse in the client's WebView2, the dynamic
   `import()` rejects. The Reports page's own `ReportsErrorBoundary` lives
   *inside* that chunk, so it never mounts to catch the failure — the rejection
   bubbled up to the global app boundary, which has no working retry
   (`React.lazy` caches the rejected promise), hence "restart doesn't help".
2. The production bundle was built with Linux/dev-only assumptions:
   `vite.config.ts` used `new URL("./src", import.meta.url).pathname` (yields a
   broken `/C:/…` path on Windows) and set no Tauri `build.target` / `minify` /
   `sourcemap`. CI also used `npm install` instead of `npm ci`.

**Fix:**
- Added `src/app/routing/LazyRoute.tsx` — a Suspense + error boundary that lives
  in the always-loaded app shell (outside every lazy chunk). It surfaces the
  real error and offers a retry that rebuilds `lazy()` so the chunk is
  re-fetched (a failed dynamic import is not cached by the module system).
- `vite.config.ts`: `fileURLToPath` for the `@` alias, plus a Tauri `build`
  block (`target` per `TAURI_ENV_PLATFORM`, `minify`, `sourcemap`) and
  `envPrefix`.
- `release.yml`: `npm ci` for reproducible installs.

**Prevention:** Keep route-level error boundaries *outside* the lazy chunk they
guard. Never use `URL.pathname` for filesystem paths — use `fileURLToPath`.
Build/test the production bundle (not just `tauri dev`) on each target OS.

## 2026-12-11 — rustc 1.100.x cannot compile the Tauri shell

**Symptom:** `npm run tauri build` failed on Linux with a compiler crash, not a
normal error. Three different failures surfaced, in this order:

1. `error[E0308]: expected u32, found integer` pointing at
   `icu_properties_data-2.2.0/data/…east_asian_width….rs.data`.
2. `error: internal compiler error: entered unreachable code` in
   `webkit2gtk 2.0.2` (`predicate.rs:176`, query `Borrowed<Settings>: Freeze`).
3. `error: rustc interrupted by SIGSEGV`, and separately
   `thread 'main' has overflowed its stack` while compiling `safqah_lib`.

**Root cause:** three independent problems that look like one.

1. The local Cargo registry copy of `icu_properties_data` was corrupt on disk:
   the literal `1114112u30` (invalid suffix) instead of `1114112u32`. Only that
   one file was damaged — all 30,360 extracted files matched their tarballs.
2. rustc 1.100.x genuinely ICEs on `webkit2gtk` 2.0.2, and also when Cargo
   appends `-C strip=debuginfo` to a build with no debug info.
3. `safqah_lib` needs more than the 8 MiB main-thread stack rustc gives itself.

**Fix:**
- Restored the corrupted registry file from the verified `.crate` tarball
  (`cargo cache` can also re-extract it).
- Pinned the toolchain to 1.99.0 in `src-tauri/rust-toolchain.toml` and added
  `scripts/build-app.sh`, which exports `RUST_MIN_STACK=67108864`,
  `CARGO_PROFILE_DEV_DEBUG=1`, and `CARGO_PROFILE_RELEASE_STRIP=none`.

**Prevention:** Always build via `./scripts/build-app.sh` (or keep the same env
vars) instead of bare `cargo`/`npm run tauri build`. If `tauri build` appears to
hang or crash mysteriously, check `rustc --version` (must be 1.99.0 per the
toolchain file) and retry with the wrapper. Never use 1.100.x against this
`webkit2gtk 2.0.2` graph.

## 2026-12-11 — release build ICEs on 1.99.0 with auto `-C strip=debuginfo`

**Symptom:** `./scripts/build-app.sh --no-bundle` (release profile, the tauri
default) panicked inside rustc 1.99.0 while compiling `gtk 0.18.2`:

`index out of bounds: the len is 58 but the index is 8388639` in
`rustc_metadata::creader`, with `note: compiler flags: ... -C strip=debuginfo`
and no `-C debuginfo` flag. The same compile graph worked in debug.

**Root cause:** Cargo adds `-C strip=debuginfo` automatically for release builds
whose profile has `debug = 0` (its default). rustc 1.99.0 ICEs on that flag for
this `gtk 0.18.2` / `webkit2gtk 2.0.2` graph, the same class of failure as the
1.100.x strip-ICE noted above. The wrapper only suppressed the flag for dev
(`CARGO_PROFILE_DEV_DEBUG=1`), so the release path was unprotected.

**Fix:** export `CARGO_PROFILE_RELEASE_STRIP=none` in `scripts/build-app.sh`.
`strip = "none"` prevents Cargo from injecting `-C strip=debuginfo`; it costs
nothing here because `debug = 0` means there is no DWARF to strip anyway.
(Cargo-native alternative: `[profile.release] strip = "none"` in
`src-tauri/Cargo.toml`; the env var keeps the workaround in one audited place.)

**Prevention:** Use `./scripts/build-app.sh` for both debug and release builds.
If a release compile ICEs and the rustc flags include `-C strip=debuginfo`,
confirm `CARGO_PROFILE_RELEASE_STRIP=none` is set (or rerun through the
wrapper). Do not "fix" this by enabling debuginfo in release unless you also
accept the larger binary; prefer disabling strip.

## 2026-12-11 — Scanned barcode saved correctly but never displayed

**Symptom:** Creating an item from an unknown-barcode scan stored the right
barcode (`create_item` received it, the row appeared with the code), but the
barcode input in the dialog always looked empty — only the clear "×" showed,
so the cashier could not confirm what had been scanned.

**Root cause:** `BarcodeField` shared a two-column grid cell with two buttons
("مسح" and "توليد"). At desktop widths the cell was ~240 px, the buttons took
most of it, and the input inherited the rest: ~40 px. Its own padding
(`px-2.5` + `pe-9` = 46 px) was wider than the element, so every glyph was
clipped. The value was always correct — only the rendering was empty.

**Fix:** `src/modules/items/ItemFormDialog.tsx` puts the barcode field on its
own full-width row (`md:col-span-2`). `scripts/verify-pos-barcode.mjs` now
asserts the rendered width, so a regression fails the check instead of silently
shipping.

**Prevention:** A "field looks empty" bug is usually layout, not state — measure
the element before touching the data flow. Components that mix an input with
action buttons need a minimum width assertion in the UI checks.
