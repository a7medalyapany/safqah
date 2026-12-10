import { defineConfig, mergeConfig } from "vite";
import type { ConfigEnv, UserConfig } from "vite";
import baseConfig from "./vite.config";
import { win7CssPlugin } from "./scripts/win7-css.mjs";

/**
 * Legacy build flavor for Windows 7 (WebView2 109 / Chromium 109).
 *
 * This wraps the normal production config so the JS build target, chunking and
 * aliases stay identical. The only difference is `win7CssPlugin`, which lowers
 * the stylesheet to Chromium 109 and adds alpha fallbacks for `color-mix()`.
 *
 * Usage: `npm run build:win7` (or `tauri build --config src-tauri/tauri.win7.conf.json`).
 */
export default defineConfig(async (env: ConfigEnv) => {
  const base =
    typeof baseConfig === "function"
      ? await (baseConfig as (env: ConfigEnv) => UserConfig | Promise<UserConfig>)(env)
      : await baseConfig;

  return mergeConfig(base, {
    // The base config only sets the Windows JS target when `TAURI_ENV_PLATFORM`
    // is present. Pin it here so a standalone `npm run build:win7` (used by the
    // verification scripts) is byte-for-byte the same target as the bundled app.
    build: { target: "chrome105" },
    plugins: [win7CssPlugin()],
  });
});
