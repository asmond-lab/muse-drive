![Muse Drive](assets/banner.png)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

Your Muse Drive, your Google Drive, and the files on your PC — in one native Windows app.

This is not a browser window in disguise. The app draws its own Explorer-style screen — sidebar, command bar, address path, search, icon/list/details views, a details pane, and a status bar — and connects to your accounts behind the scenes. Muse Drive files (your 150 GB space), Google Drive files, and local files all live in the same window, managed the same way.

## What you can do

- **Use Muse Drive like a folder on your PC.** Connect your Muse account once, and your 150 GB Muse Drive appears in the sidebar. Browse folders, upload (up to 100 MB per file), download, preview, rename, move, copy (whole folders included), and delete — all inside the app.
- **Use Google Drive the same way.** Sign in with Google directly from the app and manage your Drive in the same screen: folders, upload, download, preview, rename, move, copy (whole folders included), trash, and permanent delete.
- **Manage local files too.** Quick access folders, your drives, and the usual Explorer behavior — double-click a file to open it in its default app, or preview it in the app from the right-click menu. Right-click any folder — local, Muse, or Google — to pin it to Quick access in the sidebar.
- **Select by dragging.** Draw a box around files — hold near an edge and the view keeps scrolling, so one drag can select more than a screenful — or use `Ctrl`+click and `Shift`+click.
- **Shortcuts you already know.** `Ctrl+A` select all, `Delete` trash, `Shift+D` permanent delete (asks first), `F2` rename, `Enter` open, `Ctrl+X/C/V` cut/copy/paste, `Alt+↑` up one folder, arrow keys to move (hold `Shift` to extend the selection), type a name to jump to it, `Shift+F10` for the menu, `Alt+Shift+P` to show or hide the details pane (the app remembers your choice).
- **Drag and drop.** Move files between folders, hold `Ctrl` while dragging to copy instead, drop files from Windows Explorer to upload or copy them into the current folder, or drag items onto a folder in the address bar or sidebar to move them there.
- **Clean Mac-style icons.** Folders and every file type get crisp drawn icons — no emoji — in the grid, list, sidebar, and details pane. Google Drive files show their real thumbnails — photos, documents, and videos at a glance.
- **Preview in the app.** Images, video, audio, PDF, and text open right here. Step through the folder's files with the arrow keys or the Previous/Next buttons.
- **Four languages.** English, Korean, Japanese, and Simplified Chinese, following your Windows language.
- **Automatic updates.** New versions download in the background and apply when you restart.

## Install

Download the latest `MuseDrive-Setup-x.y.z.exe` from [Releases](https://github.com/asmond-lab/muse-drive/releases) and run it. Windows may show a SmartScreen warning because the app is not code-signed yet — choose **More info → Run anyway**.

## Connect Muse Drive

Just connect and you can use it right away:

1. Open **Settings** (top right) and press **Connect** under Muse Drive.
2. Sign in to Muse inside the app. The steps at the top (Sign in → Verify → Connected) show progress; you can cancel at any time.
3. That's it. If your account does not have a Muse Drive space yet, the app installs it automatically (the space source ships with this app and is open source in the [`space/`](space/) folder, MIT license). Setup can take a few minutes the first time; keep the sign-in window open until your files appear.

Only the sign-in form itself is a web page, shown inside the app's own connect window; once verified, that window closes by itself and your files appear. Everything after that is the app's own screen. Your session is kept in the app, so you normally sign in just once.

Honest note: Muse does not offer a public API or API key for Drive spaces. The app talks to your own Muse Drive space with your signed-in session — the same connection the space itself uses. That means it can break if Muse changes how spaces work, and reconnecting may be needed from time to time.

## Connect Google Drive

Just sign in — no keys to create, nothing to configure:

1. Open **Settings** and press **Connect** under Google Drive.
2. Sign in to Google inside the app, with the account whose Drive you want to use. The steps at the top show progress; you can cancel at any time.
3. Once verified, the connect window closes by itself and your Google Drive files appear in the main screen.

The app keeps your sign-in session, the same way it does for Muse, and manages your files through the same connection the Google Drive web page itself uses. Your password is only ever entered on Google's own sign-in page; the app never sees it.

Honest note: this uses your signed-in web session rather than an official API key, so if Google expires the session or changes how its Drive page works, you may need to reconnect, and a feature could break until the app is updated.

## Frequently asked questions

**Do I need a Muse account?** Only for the Muse Drive part. Google Drive and local files work without it.

**Where are my files stored?** Muse Drive files stay in your Muse space, Google files stay in Google Drive, local files stay on your PC. Downloads go to your Downloads folder.

**Is my password safe?** The app never sees your Muse or Google password. Muse sign-in happens in Muse's own page; Google sign-in happens on Google's own page.

**Why the SmartScreen warning?** The installer is not code-signed yet. The source is here for anyone to read and build.

**Mac or Linux?** Windows only for now.

**Is it free?** Yes, MIT licensed.

## Develop

```bash
npm install
npm start        # run in development
npm run dist     # build the Windows installer
```

Releases are built by GitHub Actions on Windows runners and published with auto-update metadata.


The Rust port lives in [`rust/`](rust/README.md): all app logic in Rust (Tauri shell, system WebView for sign-in pages and display). The Electron app above is what current releases ship until the Rust build takes over.

```bash
cd rust
cargo test -p muse-drive-core
cargo tauri build   # Windows installer
```

## Contribute

Issues and pull requests are welcome. Keep changes small, and please test on Windows if you can.

## License

[MIT](LICENSE)
