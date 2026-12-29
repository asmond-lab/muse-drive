![Muse Drive](assets/banner.png)

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **中文（简体）**

# Muse Drive for Windows

一个只有两个标签页的小型 Windows 应用。

- **Muse Drive** — 在应用内登录 [muse.ai](https://muse.ai)，使用你的 Muse Drive。登录状态会保留。
- **此电脑** — 一个简单的文件资源管理器，用来管理电脑上的文件。

## 下载和安装

1. 打开 [Releases](https://github.com/asmond-lab/muse-drive/releases)。
2. 下载 `MuseDrive-Setup-<版本>.exe` 并运行。

应用没有代码签名，Windows 可能会显示 SmartScreen 警告。选择**更多信息 → 仍要运行**即可。

## 使用方法

- 在 **Muse Drive** 标签页登录一次，然后从左侧空间列表打开 Muse Drive。
- **此电脑**标签页的用法和文件资源管理器类似：拖动选择多个文件，`Ctrl+A` 全选，`Delete` 移到回收站，`Shift+D` 永久删除（会先确认），`F2` 重命名，`Ctrl+X/C/V` 剪切、复制和粘贴。
- 在 Muse Drive 标签页下载的文件会保存到“下载”文件夹。

## 更新

应用会在启动时和每隔几小时检查新版本。准备好后会询问是否立即重启；选择稍后也会在退出应用时自动应用。

## 语言

支持英语、韩语、日语和简体中文。默认跟随 Windows 语言，也可以在右上角的语言菜单中切换。

## 开发

```bash
npm install
npm start        # 运行应用
npm run dist     # 构建 Windows 安装程序 (dist/)
```

发布新版本时，提高 `package.json` 中的 `version` 并推送到 `main`。GitHub Actions 会构建安装程序并发布到 Releases，已安装的应用会从那里自动更新。

## 许可证

[MIT](LICENSE)
