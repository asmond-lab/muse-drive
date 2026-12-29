![Muse Drive](assets/banner.png)

[English](README.md) · [한국어](README.ko.md) · **日本語** · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

タブが2つある小さなWindowsアプリです。

- **Muse Drive** — アプリの中で [muse.ai](https://muse.ai) にサインインして Muse Drive を使います。サインインは保持されます。
- **このPC** — コンピューターのファイルを扱うシンプルなファイルエクスプローラーです。

## ダウンロードとインストール

1. [Releases](https://github.com/asmond-lab/muse-drive/releases) を開きます。
2. `MuseDrive-Setup-<バージョン>.exe` をダウンロードして実行します。

コード署名がないため、SmartScreenの警告が表示されることがあります。**詳細情報 → 実行** を選んでください。

## 使い方

- **Muse Drive** タブで一度サインインし、左のスペース一覧から Muse Drive を開きます。
- **このPC** タブはエクスプローラーのように使えます。ドラッグで複数選択、`Ctrl+A` ですべて選択、`Delete` でごみ箱、`Shift+D` で完全削除（確認が出ます）、`F2` で名前の変更、`Ctrl+X/C/V` で切り取り・コピー・貼り付け。
- Muse Drive タブからダウンロードしたファイルはダウンロードフォルダーに保存されます。

## アップデート

起動時と数時間ごとに新しいバージョンを確認します。準備ができたら再起動するか聞かれ、「後で」を選んでもアプリ終了時に自動で適用されます。

## 言語

英語、韓国語、日本語、中国語（簡体字）に対応しています。Windowsの言語に従い、右上の言語メニューで変更できます。

## 開発

```bash
npm install
npm start        # アプリを実行
npm run dist     # Windowsインストーラーをビルド (dist/)
```

新しいバージョンを出すときは、`package.json` の `version` を上げて `main` にプッシュしてください。GitHub Actions がインストーラーをビルドして Releases に公開し、インストール済みのアプリがそこから自動更新されます。

## ライセンス

[MIT](LICENSE)
