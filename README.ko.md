![Muse Drive](assets/banner.png)

[English](README.md) · **한국어** · [日本語](README.ja.md) · [中文（简体）](README.zh-CN.md)

# Muse Drive for Windows

탭 두 개로 된 작은 윈도우 앱입니다.

- **Muse Drive** — 앱 안에서 [muse.ai](https://muse.ai)에 로그인해 Muse Drive를 씁니다. 로그인은 유지됩니다.
- **내 PC** — 컴퓨터 파일을 다루는 간단한 파일 탐색기입니다.

## 다운로드와 설치

1. [Releases](https://github.com/asmond-lab/muse-drive/releases)로 갑니다.
2. `MuseDrive-Setup-<버전>.exe`를 받아 실행합니다.

코드 서명이 없어 SmartScreen 경고가 뜰 수 있습니다. **추가 정보 → 실행**을 누르면 됩니다.

## 사용법

- **Muse Drive** 탭에서 한 번 로그인한 뒤, 왼쪽 스페이스 목록에서 Muse Drive를 여세요.
- **내 PC** 탭은 파일 탐색기처럼 씁니다. 드래그로 여러 파일 선택, `Ctrl+A` 전체 선택, `Delete` 휴지통, `Shift+D` 영구 삭제(확인창이 뜹니다), `F2` 이름 바꾸기, `Ctrl+X/C/V` 잘라내기·복사·붙여넣기.
- Muse Drive 탭에서 받은 파일은 다운로드 폴더에 저장됩니다.

## 업데이트

앱을 켤 때와 몇 시간마다 새 버전을 확인합니다. 준비되면 재시작할지 물어보고, 나중에를 눌러도 앱을 종료할 때 자동 적용됩니다.

## 언어

영어, 한국어, 일본어, 중국어(간체)를 지원합니다. 윈도우 언어를 따르며, 오른쪽 위 언어 메뉴에서 바꿀 수 있습니다.

## 개발

```bash
npm install
npm start        # 앱 실행
npm run dist     # 윈도우 설치 파일 빌드 (dist/)
```

새 버전을 낼 때는 `package.json`의 `version`을 올리고 `main`에 푸시하세요. GitHub Actions가 설치 파일을 빌드해 Releases에 올리고, 설치된 앱이 거기서 자동 업데이트됩니다.

## 라이선스

[MIT](LICENSE)
