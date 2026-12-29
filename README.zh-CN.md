![Muse Drive](assets/banner.png)

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **中文（简体）**

# Muse Drive for Windows

Muse Drive、Google Drive 和电脑上的文件，都在一个原生 Windows 应用里管理。

这不是套了个壳的浏览器窗口。侧边栏、命令栏、地址路径、搜索、大图标/列表/详细信息视图、详细信息面板和状态栏，都是应用自己绘制的资源管理器式界面，账号连接在后台处理。150 GB Muse Drive、Google Drive 和本地文件在同一个窗口里用同样的方式管理。

## 可以做什么

- **像电脑文件夹一样用 Muse Drive。** 连接一次 Muse 账号，150 GB Muse Drive 就会出现在侧边栏。浏览文件夹、上传（单文件最大 100 MB）、下载、预览、重命名、移动、复制、删除，全部在应用内完成。
- **Google Drive 同样如此。** 直接在应用里登录 Google，在同一界面管理：文件夹、上传、下载、预览、重命名、移动、复制、回收站、永久删除。
- **本地文件也一起管。** 快速访问文件夹和驱动器，熟悉的资源管理器操作。
- **拖动选择。** 框选文件，或用 `Ctrl`+点击、`Shift`+点击。
- **熟悉的快捷键。** `Ctrl+A` 全选、`Delete` 回收站、`Shift+D` 永久删除（会先确认）、`F2` 重命名、`Enter` 打开、`Ctrl+X/C/V` 剪切/复制/粘贴、`Alt+↑` 上级文件夹。
- **拖放操作。** 在文件夹间移动文件，按住 `Ctrl` 拖动则复制，或从 Windows 资源管理器拖入文件上传/复制到当前文件夹。
- **应用内预览。** 图片、视频、音频、PDF 和文本直接打开。
- **四种语言。** 英语、韩语、日语、简体中文，跟随 Windows 语言。
- **自动更新。** 新版本在后台下载，重启时生效。

## 安装

从[发布页](https://github.com/asmond-lab/muse-drive/releases)下载最新的 `MuseDrive-Setup-x.y.z.exe` 并运行。由于尚未代码签名，Windows 可能显示 SmartScreen 警告，选择**更多信息 → 仍要运行**即可。

## 连接 Muse Drive

1. 打开右上角**设置**，点击 Muse Drive 下的**连接**。
2. 会打开登录窗口。登录 Muse，然后从空间列表中打开一次 **Muse Drive**。
3. 应用会自动找到你的驱动器，窗口关闭，文件出现在主界面。

只有登录步骤使用网页窗口，之后全是应用自己的界面。会话保存在应用中，通常只需登录一次。如果 Muse 后来要求重新登录，用同样方式重新连接即可。

坦白说，Muse 没有为 Drive 空间提供公开 API 或 API 密钥。本应用用你已登录的会话与你自己的 Muse Drive 空间通信，和空间本身使用的连接方式相同。因此 Muse 若改变空间的工作方式，连接可能失效，有时需要重新连接。

## 连接 Google Drive

Google 要求每个应用使用自己的 OAuth 客户端，开源应用也不能内置共享密钥。所以需要免费创建一次自己的客户端，几分钟就好：

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，创建一个项目（名字随意）。
2. 进入 **API 和服务 → 库**，搜索 **Google Drive API** 并启用。
3. 进入 **API 和服务 → 凭据 → 创建凭据 → OAuth 客户端 ID**，选择**桌面应用**并创建。
4. 如需设置同意屏幕，选择“外部”，并把自己的邮箱添加为测试用户。
5. 复制**客户端 ID**（如有显示，也复制客户端密钥）。
6. 在本应用**设置**的 Google Drive 处粘贴，点击**保存**，再点击**连接**，在浏览器中登录 Google。

文件只在本应用与 Google 之间传输。令牌用 Windows 内置保护（DPAPI）加密后保存在用户配置文件中，绝不写入代码。

## 常见问题

**必须有 Muse 账号吗？** 只有 Muse Drive 部分需要。Google Drive 和本地文件不需要。

**文件存在哪里？** Muse 文件在 Muse 空间，Google 文件在 Google Drive，本地文件在电脑上。下载会保存到下载文件夹。

**密码安全吗？** 应用看不到你的 Muse 或 Google 密码。Muse 登录在 Muse 页面完成，Google 登录在浏览器完成。

**为什么有 SmartScreen 警告？** 安装程序尚未代码签名。源码公开，任何人都可以查看和构建。

**支持 Mac 或 Linux 吗？** 目前仅支持 Windows。

**免费吗？** 是的，MIT 许可证。

## 开发

```bash
npm install
npm start        # 开发模式运行
npm run dist     # 构建 Windows 安装程序
```

发布由 GitHub Actions 的 Windows 运行器构建，并附带自动更新信息。

## 贡献

欢迎提交 Issue 和 Pull Request。改动尽量小，如有可能请在 Windows 上测试。

## 许可证

[MIT](LICENSE)
