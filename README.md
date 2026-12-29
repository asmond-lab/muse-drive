![Muse Drive](assets/banner.png)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

Your Muse Drive, your Google Drive, and the files on your PC — in one small Windows app.

If you use Muse, your files live in Muse Drive. But opening a browser, signing in, and finding the right space every time you want a file gets old fast. Muse Drive for Windows puts that drive in its own app window, next to a simple explorer for the files already on your computer. Sign in once, and from then on your drive is one click away, just like any other folder on your PC.

## What you can do

- **Open Muse Drive like a desktop app.** The Muse Drive tab shows your drive inside the app window. Sign in once and you stay signed in, so the next time you open the app your files are just there.
- **Manage Google Drive without leaving the app.** If you have connected Google Drive in Muse, it is available inside the Muse Drive tab too. Browse folders, preview files, rename, move, and delete — all in the same window, no jumping to a web page.
- **Work with local files the familiar way.** The This PC tab is a small file explorer: sidebar with your usual folders and drives, address bar with back/forward/up, icon, list, and details views, sorting, and search within the current folder.
- **Select files by dragging.** Draw a box around files to select several at once, just like in Windows Explorer. `Ctrl`+click and `Shift`+click work too.
- **Use the shortcuts you already know.** `Ctrl+A` select all, `Delete` send to the Recycle Bin, `Shift+D` delete permanently (it asks first), `F2` rename, `Enter` open, `Ctrl+X/C/V` cut, copy, and paste.
- **Drag and drop.** Move files between folders by dragging, or drop files from Windows Explorer into the current folder to copy them there.
- **Read it in your language.** English, Korean, Japanese, and Simplified Chinese. The app follows your Windows language, and you can switch any time from the menu at the top right.
- **Stay up to date on its own.** The app checks for new versions and updates itself, so you always have the latest fixes without downloading installers by hand.

## The two tabs

| Tab | What it is |
| --- | --- |
| **Muse Drive** | Your Muse Drive (and Google Drive, if connected in Muse), shown inside the app. Sign in to [muse.ai](https://muse.ai) once; the sign-in is remembered. Files you download here go to your Downloads folder. |
| **This PC** | A simple explorer for local files. Quick access to Desktop, Documents, Downloads, Pictures, Music, and Videos, plus your drives. |

## Download and install

1. Go to [Releases](https://github.com/asmond-lab/muse-drive/releases).
2. Download `MuseDrive-Setup-<version>.exe` and run it.
3. Open Muse Drive from your Start menu or desktop.

The app is not code-signed yet, so Windows may show a SmartScreen warning the first time. Choose **More info → Run anyway**. This is normal for small open-source apps; the source code is right here if you want to check what you are installing.

## Getting started

1. Open the app. The **Muse Drive** tab is shown first.
2. Sign in to Muse. You only do this once — the app remembers your sign-in.
3. Open Muse Drive from the spaces list on the left. From the next launch, the app takes you back to where you left off.
4. Switch to the **This PC** tab whenever you want to work with files on your computer.

## Keyboard shortcuts (This PC tab)

| Keys | Action |
| --- | --- |
| Drag on empty space | Select several files with a box |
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

English, Korean, Japanese, and Simplified Chinese are supported. The app follows your Windows language by default, and you can change it with the language menu at the top right.

## Frequently asked questions

**Do I need a Muse account?**
Yes. The Muse Drive tab signs in to [muse.ai](https://muse.ai), so you need the same account you use with Muse. The This PC tab works without signing in.

**Where are my files stored?**
Files in the Muse Drive tab stay in your Muse Drive, exactly as they do in Muse — this app is just a window onto them. Files in the This PC tab are the files already on your computer; nothing is uploaded. Files you download from the Muse Drive tab are saved to your Downloads folder.

**Is my sign-in safe?**
Your sign-in session is stored by the app on your own computer, the same way a browser remembers you. The app never sees or stores your password.

**Why does Windows warn me when I install?**
The installer is not code-signed yet, so SmartScreen shows a warning for apps it does not recognize. Choose **More info → Run anyway**. If you prefer, you can build the app yourself from the source below.

**Does it work on Mac or Linux?**
Not yet. This is a Windows app (64-bit). The Muse Drive tab itself works anywhere Muse does, but the packaged app here is for Windows.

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
