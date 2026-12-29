![Muse Drive](assets/banner.png)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

Your Muse Drive, your Google Drive, and the files on your PC — in one native Windows app.

This is not a browser window in disguise. The app draws its own Explorer-style screen — sidebar, command bar, address path, search, icon/list/details views, a details pane, and a status bar — and connects to your accounts behind the scenes. Muse Drive files (your 150 GB space), Google Drive files, and local files all live in the same window, managed the same way.

## What you can do

- **Use Muse Drive like a folder on your PC.** Connect your Muse account once, and your 150 GB Muse Drive appears in the sidebar. Browse folders, upload (up to 100 MB per file), download, preview, rename, move, copy, and delete — all inside the app.
- **Use Google Drive the same way.** Sign in with Google directly from the app and manage your Drive in the same screen: folders, upload, download, preview, rename, move, copy, trash, and permanent delete.
- **Manage local files too.** Quick access folders, your drives, and the usual Explorer behavior.
- **Select by dragging.** Draw a box around files, or use `Ctrl`+click and `Shift`+click.
- **Shortcuts you already know.** `Ctrl+A` select all, `Delete` trash, `Shift+D` permanent delete (asks first), `F2` rename, `Enter` open, `Ctrl+X/C/V` cut/copy/paste, `Alt+↑` up one folder, arrow keys to move (hold `Shift` to extend the selection), type a name to jump to it, `Shift+F10` for the menu.
- **Drag and drop.** Move files between folders, hold `Ctrl` while dragging to copy instead, or drop files from Windows Explorer to upload or copy them into the current folder.
- **Clean Mac-style icons.** Folders and every file type get crisp drawn icons — no emoji — in the grid, list, sidebar, and details pane.
- **Preview in the app.** Images, video, audio, PDF, and text open right here.
- **Four languages.** English, Korean, Japanese, and Simplified Chinese, following your Windows language.
- **Automatic updates.** New versions download in the background and apply when you restart.

## Install

Download the latest `MuseDrive-Setup-x.y.z.exe` from [Releases](https://github.com/asmond-lab/muse-drive/releases) and run it. Windows may show a SmartScreen warning because the app is not code-signed yet — choose **More info → Run anyway**.

## Connect Muse Drive

This app uses a **Muse Drive space in your own Muse account**. If you already have one:

1. Open **Settings** (top right) and press **Connect** under Muse Drive.
2. A sign-in window opens. Sign in to Muse, then open **Muse Drive** once from the space list.
3. The app finds your drive automatically, the window closes, and your files appear in the main screen.

### Install the Muse Drive space

The Muse Drive space itself is open source too — its full source is in the [`space/`](space/) folder of this repository, under the MIT license. If your Muse account does not have a Muse Drive space yet:

1. Download this repository (Code → Download ZIP) or clone it.
2. Give the `space/` folder to your Muse and ask it to create a space named **Muse Drive** (slug `muse-drive`) from that source, as-is.
3. When the space is ready, open it once to check your drive loads.
4. Then connect from this app as above. The app talks to that space with your signed-in Muse session.

Only the sign-in step uses a web window; everything after that is the app's own screen. Your session is kept in the app, so you normally sign in just once. If Muse asks you to sign in again later, reconnect the same way. Google Drive and local files work fully even without a Muse Drive space.

Honest note: Muse does not offer a public API or API key for Drive spaces. The app talks to your own Muse Drive space with your signed-in session — the same connection the space itself uses. That means it can break if Muse changes how spaces work, and reconnecting may be needed from time to time.

## Connect Google Drive

Just sign in — no keys to create, nothing to configure:

1. Open **Settings** and press **Connect** under Google Drive.
2. A Google sign-in window opens. Sign in with the account whose Drive you want to use.
3. The window closes and your Google Drive files appear in the main screen.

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

## Contribute

Issues and pull requests are welcome. Keep changes small, and please test on Windows if you can.

## License

[MIT](LICENSE)
