# Muse Drive — Rust port

The whole app logic ported from Electron (`../src/main.js`) to Rust.

## Stack choice

**Tauri 2 (Rust core + system WebView)**, not a pure-Rust GUI.

- Everything with behavior lives in Rust: local file management, the
  Google Drive login-session client (SAPISIDHASH, v2internal), the Muse
  space action client (envelope unwrapping, assertion retry, reconnect),
  settings, session-cookie storage (OS credential store), the connect
  window flow (sign-in → verify → connected, auto-close), and auto-update
  via GitHub Releases.
- The existing renderer (`ui/index.html`, `ui/connect.html`, `ui/i18n.js`)
  is reused as display only. It talks to Rust through `ui/bridge.js`,
  which exposes the same `window.api` surface the Electron preload did.
  Rewriting the Explorer UX (rubber-band selection, drag and drop,
  keyboard model, four languages) in a pure-Rust GUI (egui/iced/Slint)
  would mean reimplementing a mature UI from scratch with worse text
  rendering, IME, and accessibility — high risk, no user benefit. The
  sign-in pages also need a real webview either way.
- The Muse Drive space itself (`../space`) is unchanged: it runs on the
  Muse platform, is bundled into the installer as a resource, and is
  auto-installed on first Muse connect exactly as before.

## Layout

- `crates/core` — `muse-drive-core`: all logic, unit-tested, no GUI deps.
  - `local.rs` — This PC files, preview, downloads
  - `google.rs` — Google Drive session client
  - `muse.rs` — Muse space action client
  - `settings.rs`, `i18n.rs` — persisted state, Rust-side strings
- `src-tauri` — Tauri shell: windows, connect webviews (per-service data
  dirs keep the sign-in sessions), commands, updater.
- `ui/` — renderer + `bridge.js`. `sync-ui.sh` re-copies the renderer
  from `../src` until the Electron app is retired.

## Known differences from Electron

- Connect-window probing runs in the page's main frame only (Tauri eval
  cannot reach into the cross-origin space iframe). Space candidates are
  taken from iframe `src` attributes and observed `./actions` resources,
  and — as in the Electron build — a candidate is only trusted once
  `getDrive` actually answers. If Muse stops exposing the space URL in
  the iframe `src`, endpoint discovery needs another route.
- Session cookies are extracted from the connect webview after a
  verified sign-in and kept in the OS credential store (Windows
  Credential Manager); the webview data dirs keep the live sessions, so
  an expired jar is refreshed by reopening the connect window. Electron
  instead read cookies from its session partition on every call.
- Explorer file drops: Tauri reports real paths via its drag-drop event;
  `bridge.js` maps them by file name for `api.filePath`. Two dropped
  files with the same name from different folders would collide.
- Auto-update uses the Tauri updater (signed `latest.json` on GitHub
  Releases) instead of electron-updater's `latest.yml`. Existing
  Electron installs will not auto-update across to the Rust build; the
  first Rust release is a manual install, then updates flow normally.

## Build

```sh
cargo test -p muse-drive-core
cargo tauri build   # NSIS installer on Windows
```

## Switching the release pipeline

Muse cannot edit `.github/workflows/` (no workflow permission). To ship
the Rust app, the repo owner:

1. Adds the `TAURI_SIGNING_PRIVATE_KEY` repo secret (Settings → Secrets
   and variables → Actions) with the updater private key. Without it the
   build cannot sign update artifacts and auto-update will not work.
2. Copies `release-workflow.yml` over `.github/workflows/release.yml`.
   The old workflow builds the Electron app from `package.json`; the new
   one builds the Tauri app from `rust/` and publishes the installer
   plus signed `latest.json`.
