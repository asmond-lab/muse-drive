![Muse Drive](assets/banner.png)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

Your Muse Drive, your Google Drive, and the files on your PC — in one small Windows app.

If you use Muse, your files live in Muse Drive. But opening a browser, signing in, and finding the right space every time you want a file gets old fast. Muse Drive for Windows puts that drive in its own app window — the drive fills the whole window, with no chat screen, tabs, or toolbars in the way. A simple explorer for the files already on your computer is one menu away. Sign in once, and from then on your drive is one click away, just like any other folder on your PC.

## What you can do

- **Open Muse Drive like a desktop app.** The drive fills the whole app window, just like a folder on your PC. Sign in once and you stay signed in, so the next time you open the app your files are just there.
- **Manage Google Drive without leaving the app.** First connect Google Drive in Muse (in Muse's connector settings). After that, pick **Google Drive** in the drive's left sidebar — or use the **⋯ menu → Google Drive** shortcut in this app — and browse folders, preview files, rename, move, and delete in the same window. No jumping to the Google Drive website.
- **Work with local files the familiar way.** **This PC** (⋯ menu, or `Ctrl+2`) is a small file explorer: sidebar with your usual folders and drives, address bar with back/forward/up, icon, list, and details views, sorting, and search within the current folder.
- **Select files by dragging.** Draw a box around files to select several at once, just like in Windows Explorer — hold at the edge and the view scrolls so you can keep selecting. `Ctrl`+click and `Shift`+click work too.
- **Use the shortcuts you already know.** `Ctrl+A` select all, `Delete` send to the Recycle Bin, `Shift+D` delete permanently (it asks first), `F2` rename, `Enter` open, `Ctrl+X/C/V` cut, copy, and paste.
- **Drag and drop.** Move files between folders by dragging, hold `Ctrl` while dragging to copy instead, or drop files from Windows Explorer into the current folder to copy them there.
- **Read it in your language.** English, Korean, Japanese, and Simplified Chinese. The app follows your Windows language, and you can switch any time from the ⋯ menu at the top right.
- **Stay up to date on its own.** The app checks for new versions and updates itself, so you always have the latest fixes without downloading installers by hand.

## What's on screen

The drive fills the whole window. There are no tabs or toolbars — everything else lives in the small **⋯ menu** at the top right.

| Where | What it is |
| --- | --- |
| **Muse Drive** (main screen) | Your Muse Drive, filling the window. Sign in to [muse.ai](https://muse.ai) once; the sign-in is remembered. Files you download here go to your Downloads folder. |
| **Google Drive** (left sidebar, or ⋯ menu) | Your Google Drive, managed inside the same screen. Connect Google Drive in Muse first; after that it just shows up here. |
| **This PC** (⋯ menu, or `Ctrl+2`) | A simple explorer for local files. Quick access to Desktop, Documents, Downloads, Pictures, Music, and Videos, plus your drives. Press `Ctrl+1` to go back to the drive. |

## Download and install

1. Go to [Releases](https://github.com/asmond-lab/muse-drive/releases).
2. Download `MuseDrive-Setup-<version>.exe` and run it.
3. Open Muse Drive from your Start menu or desktop.

The app is not code-signed yet, so Windows may show a SmartScreen warning the first time. Choose **More info → Run anyway**. This is normal for small open-source apps; the source code is right here if you want to check what you are installing.

## Getting started

1. Open the app. Your drive fills the window.
2. Sign in to Muse. You only do this once — the app remembers your sign-in, and the app opens your drive for you from then on.
3. To use Google Drive too, connect it in Muse first (Muse's connector settings), then pick **Google Drive** in the left sidebar or from the ⋯ menu.
4. For files on your computer, open **This PC** from the ⋯ menu or press `Ctrl+2`. `Ctrl+1` brings you back to the drive.

## Keyboard shortcuts (This PC)

| Keys | Action |
| --- | --- |
| Drag on empty space | Select several files with a box (scrolls at the edges) |
| `Ctrl`+drag | Copy instead of move |
| `Ctrl`+click / `Shift`+click | Add to selection / select a range |
| `Ctrl+A` | Select all |
| `Enter` | Open |
| `F2` | Rename |
| `Delete` | Move to Recycle Bin |
| `Shift+D` or `Shift+Delete` | Delete permanently (asks first) |
| `Ctrl+X` / `Ctrl+C` / `Ctrl+V` | Cut / copy / paste |
| `Ctrl+Shift+N` | New folder |
| `Esc` | Clear selection |

## Updates

The app checks for a new version when it starts and every few hours. When one is ready, it asks if you want to restart now. If you choose later, the update is applied when you quit the app. You do not need to download anything yourself.

## Language

English, Korean, Japanese, and Simplified Chinese are supported. The app follows your Windows language by default, and you can change it from the ⋯ menu at the top right.

## Frequently asked questions

**Do I need a Muse account?**
Yes. The app signs in to [muse.ai](https://muse.ai), so you need the same account you use with Muse. This PC works without signing in.

**Where are my files stored?**
Your files stay in your Muse Drive, exactly as they do in Muse — this app is just a window onto them. Google Drive files stay in Google Drive. Files in This PC are the files already on your computer; nothing is uploaded. Files you download from the drive are saved to your Downloads folder.

**How do I connect Google Drive?**
Connect it in Muse first, in Muse's connector settings. The app cannot connect it for you. Once connected, Google Drive appears in the drive's left sidebar, and the ⋯ menu gets a shortcut to it. Everything is managed inside the app — you are not sent to the Google Drive website.

**Is my sign-in safe?**
Your sign-in session is stored by the app on your own computer, the same way a browser remembers you. The app never sees or stores your password.

**Why does Windows warn me when I install?**
The installer is not code-signed yet, so SmartScreen shows a warning for apps it does not recognize. Choose **More info → Run anyway**. If you prefer, you can build the app yourself from the source below.

**Does it work on Mac or Linux?**
Not yet. This is a Windows app (64-bit). Muse Drive itself works anywhere Muse does, but the packaged app here is for Windows.

**Is it free?**
Yes. It is open source under the MIT license. Use it, change it, and share it.

## Development

You need [Node.js](https://nodejs.org). Then:

```bash
npm install
npm start        # run the app
npm run dist     # build the Windows installer into dist/
```

To release a new version, bump `version` in `package.json` and push to `main`. GitHub Actions builds the installer and publishes it to Releases, and installed apps update themselves from there.

## Contributing

Issues and pull requests are welcome. If something does not work, or a translation reads awkwardly, open an issue and say what happened — screenshots help. Small, focused changes are easiest to review.

## License

[MIT](LICENSE)
