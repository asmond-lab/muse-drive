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
- **Shortcuts you already know.** `Ctrl+A` select all, `Delete` trash, `Shift+D` permanent delete (asks first), `F2` rename, `Enter` open, `Ctrl+X/C/V` cut/copy/paste, `Alt+↑` up one folder.
- **Drag and drop.** Move files between folders, hold `Ctrl` while dragging to copy instead, or drop files from Windows Explorer to upload or copy them into the current folder.
- **Preview in the app.** Images, video, audio, PDF, and text open right here.
- **Four languages.** English, Korean, Japanese, and Simplified Chinese, following your Windows language.
- **Automatic updates.** New versions download in the background and apply when you restart.

## Install

Download the latest `MuseDrive-Setup-x.y.z.exe` from [Releases](https://github.com/asmond-lab/muse-drive/releases) and run it. Windows may show a SmartScreen warning because the app is not code-signed yet — choose **More info → Run anyway**.

## Connect Muse Drive

1. Open **Settings** (top right) and press **Connect** under Muse Drive.
2. A sign-in window opens. Sign in to Muse, then open **Muse Drive** once from the space list.
3. The app finds your drive automatically, the window closes, and your files appear in the main screen.

Only the sign-in step uses a web window; everything after that is the app's own screen. Your session is kept in the app, so you normally sign in just once. If Muse asks you to sign in again later, reconnect the same way.

Honest note: Muse does not offer a public API or API key for Drive spaces. The app talks to your own Muse Drive space with your signed-in session — the same connection the space itself uses. That means it can break if Muse changes how spaces work, and reconnecting may be needed from time to time.

## Connect Google Drive

Google requires every app to use its own OAuth client, and this open-source app cannot ship a shared secret. So you create a free one of your own — it takes a few minutes, once:

1. Go to [Google Cloud Console](https://console.cloud.google.com/), create a project (any name).
2. Open **APIs & Services → Library**, search for **Google Drive API**, and enable it.
3. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**, choose **Desktop app**, and create it.
4. If asked, set up the consent screen first: External, add your own email as a test user.
5. Copy the **client ID** (and the client secret, if one is shown).
6. In this app, open **Settings**, paste them under Google Drive, press **Save**, then **Connect** and sign in with Google in your browser.

Your files travel directly between this app and Google. Tokens are stored encrypted with Windows' built-in protection (DPAPI) in your user profile, never in the code.

## Frequently asked questions

**Do I need a Muse account?** Only for the Muse Drive part. Google Drive and local files work without it.

**Where are my files stored?** Muse Drive files stay in your Muse space, Google files stay in Google Drive, local files stay on your PC. Downloads go to your Downloads folder.

**Is my password safe?** The app never sees your Muse or Google password. Muse sign-in happens in Muse's own page; Google sign-in happens in your browser.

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
