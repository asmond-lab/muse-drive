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
- **熟悉的快捷键。** `Ctrl+A` 全选、`Delete` 回收站、`Shift+D` 永久删除（会先确认）、`F2` 重命名、`Enter` 打开、`Ctrl+X/C/V` 剪切/复制/粘贴、`Alt+↑` 上级文件夹，方向键移动（按住 `Shift` 扩展选择），输入名称跳转，`Shift+F10` 打开菜单。
- **拖放操作。** 在文件夹间移动文件，按住 `Ctrl` 拖动则复制，或从 Windows 资源管理器拖入文件上传/复制到当前文件夹。
- **清爽的 Mac 风格图标。** 文件夹和每种文件类型都使用绘制的图标，不再使用表情符号，网格、列表、侧边栏和详情面板中一致。
- **应用内预览。** 图片、视频、音频、PDF 和文本直接打开。
- **四种语言。** 英语、韩语、日语、简体中文，跟随 Windows 语言。
- **自动更新。** 新版本在后台下载，重启时生效。

## 安装

从[发布页](https://github.com/asmond-lab/muse-drive/releases)下载最新的 `MuseDrive-Setup-x.y.z.exe` 并运行。由于尚未代码签名，Windows 可能显示 SmartScreen 警告，选择**更多信息 → 仍要运行**即可。

## 连接 Muse Drive

本应用使用**你自己 Muse 账号中的 Muse Drive 空间**。如果已经有：

1. 打开右上角**设置**，点击 Muse Drive 下的**连接**。
2. 会打开登录窗口。登录 Muse，然后从空间列表中打开一次 **Muse Drive**。
3. 应用会自动找到你的驱动器，窗口关闭，文件出现在主界面。

### 安装 Muse Drive 空间

Muse Drive 空间本身也是开源的，完整源码就在本仓库的 [`space/`](space/) 文件夹中，采用 MIT 许可证。如果你的 Muse 账号还没有 Muse Drive 空间：

1. 下载本仓库（Code → Download ZIP，或 clone）。
2. 把 `space/` 文件夹交给你的 Muse，让它用这份源码原样创建一个名为 **Muse Drive**（slug 为 `muse-drive`）的空间。
3. 空间准备好后，打开一次确认驱动器能正常加载。
4. 然后按上面的步骤在本应用中连接。应用会用你已登录的 Muse 会话与该空间通信。

只有登录步骤使用网页窗口，之后全是应用自己的界面。会话保存在应用中，通常只需登录一次。如果 Muse 后来要求重新登录，用同样方式重新连接即可。没有 Muse Drive 空间时，Google Drive 和本地文件也能完全正常使用。

坦白说，Muse 没有为 Drive 空间提供公开 API 或 API 密钥。本应用用你已登录的会话与你自己的 Muse Drive 空间通信，和空间本身使用的连接方式相同。因此 Muse 若改变空间的工作方式，连接可能失效，有时需要重新连接。

## 连接 Google Drive

只需登录，无需创建密钥，也无需任何配置：

1. 打开**设置**，点击 Google Drive 下的**连接**。
2. 会打开 Google 登录窗口。用你要使用的 Drive 账号登录。
3. 窗口关闭，Google Drive 文件出现在主界面。

应用以与 Muse 相同的方式保持登录会话，并通过 Google Drive 网页本身使用的连接管理文件。密码只在 Google 自己的登录页面输入，应用不会看到。

坦白说，这使用的是已登录的网页会话，而不是官方 API 密钥。因此如果 Google 让会话过期或改变 Drive 页面的工作方式，可能需要重新连接，某些功能也可能在应用更新前失效。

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
