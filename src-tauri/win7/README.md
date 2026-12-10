# Windows 7 fixed WebView2 runtime

Place the extracted **WebView2 109** fixed runtime here before running a win7
build:

```
src-tauri/win7/webview2-runtime/
├── msedgewebview2.exe
├── ...
```

This folder is gitignored (~150 MB). See `docs/win7-legacy-build.md` for how to
obtain the 109 runtime and how to build the installer.
