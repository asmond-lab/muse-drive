![Muse Drive](assets/banner.png)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

A small Windows app with two tabs:

- **Muse Drive** — sign in to [muse.ai](https://muse.ai) inside the app and use your Muse Drive. You stay signed in.
- **This PC** — a simple file explorer for the files on your computer.

## Download and install

1. Go to [Releases](https://github.com/asmond-lab/muse-drive/releases).
2. Download `MuseDrive-Setup-<version>.exe` and run it.

The app is not code-signed, so Windows may show a SmartScreen warning. Choose **More info → Run anyway**.

## Using it

- In the **Muse Drive** tab, sign in once, then open Muse Drive from the spaces list on the left.
- In the **This PC** tab, browse folders like in File Explorer: drag to select several files, `Ctrl+A` to select all, `Delete` to send to the Recycle Bin, `Shift+D` to delete permanently (it asks first), `F2` to rename, `Ctrl+X/C/V` to cut, copy and paste.
- Downloads from the Muse Drive tab are saved to your Downloads folder.

## Updates

The app checks for a new version when it starts and every few hours. When one is ready, it asks if you want to restart now. If you say later, the update is applied when you quit the app.

## Language

English, Korean, Japanese and Simplified Chinese are supported. The app follows your Windows language, and you can change it with the language menu at the top right.

## Development

```bash
npm install
npm start        # run the app
npm run dist     # build the Windows installer into dist/
```

To release a new version, bump `version` in `package.json` and push to `main`. GitHub Actions builds the installer and publishes it to Releases, and installed apps update themselves from there.

## License

[MIT](LICENSE)
