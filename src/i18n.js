// UI strings for English, Korean, Japanese and Simplified Chinese.
// Loaded by the renderer (window.I18N) and required by the main process.
(function (root) {
  const STRINGS = {
    en: {
      tabLocal: '🖥 This PC', back: 'Back', forward: 'Forward', reload: 'Reload',
      home: '⌂ Home', guide: 'How to open Muse Drive', close: 'Close',
      notice: 'First time here? <b>Sign in at muse.ai</b>, then open <b>Muse Drive</b> from the spaces list on the left. Your sign-in is saved in this app, so next time it opens right away.',
      up: 'Up', refresh: 'Refresh', searchPh: 'Search this folder',
      newFolder: '＋ New folder', newText: 'New text file', cut: 'Cut', copy: 'Copy',
      paste: 'Paste', rename: 'Rename', del: 'Delete', sort: 'Sort', view: 'View',
      sortName: 'Name', sortDate: 'Date', sortSize: 'Size', sortType: 'Type',
      viewGrid: 'Large icons', viewList: 'List', viewDetails: 'Details',
      colName: 'Name', colDate: 'Date modified', colType: 'Type', colSize: 'Size',
      quickAccess: 'Quick access', desktop: 'Desktop', documents: 'Documents',
      downloads: 'Downloads', pictures: 'Pictures', music: 'Music', videos: 'Videos',
      thisPC: 'This PC', homeFolder: 'Home folder', empty: 'This folder is empty.',
      items: '{n} items', selected: '{n} items selected',
      folderType: 'File folder', fileType: '{ext} file', file: 'File',
      open: 'Open', showInFolder: 'Show in Explorer', trash: 'Delete (Recycle Bin)',
      deleteForever: 'Delete permanently', selectAll: 'Select all',
      openFail: 'Could not open: {msg}', folderFail: 'Could not open folder: {msg}',
      downloadDone: 'Download complete: {p}',
      newFolderName: 'New folder', newTextName: 'New Text Document.txt',
      nameExists: 'That name already exists.',
      deleteTitle: 'Delete permanently', deleteMsg: 'Permanently delete {n} item(s)?',
      deleteDetail: 'This skips the Recycle Bin and cannot be undone.',
      deleteBtn: 'Delete permanently', cancel: 'Cancel',
      localDisk: 'Local Disk ({d}:)', root: 'Root (/)',
      updateDownloading: 'Downloading version {v} in the background.',
      updateLatest: 'You are on the latest version.',
      updateFail: 'Could not check for updates. Will try again next launch.',
      updateReady: 'Version {v} downloaded. Restart to apply it.',
      updateReadyTitle: 'Update ready',
      updateReadyMsg: 'Muse Drive {v} is ready.',
      updateReadyDetail: 'Restart now to update. If you choose Later, the update applies when you quit the app.',
      restartNow: 'Restart now', later: 'Later', language: 'Language'
    },
    ko: {
      tabLocal: '🖥 내 PC', back: '뒤로', forward: '앞으로', reload: '새로고침',
      home: '⌂ 홈', guide: 'Muse Drive 여는 법', close: '닫기',
      notice: '처음 실행하셨네요. <b>muse.ai에 로그인</b>한 뒤, 왼쪽 스페이스 목록에서 <b>Muse Drive</b>를 여세요. 로그인 세션은 이 앱에 저장돼 다음 실행 때는 바로 열립니다.',
      up: '위로', refresh: '새로 고침', searchPh: '현재 폴더 검색',
      newFolder: '＋ 새 폴더', newText: '새 텍스트 파일', cut: '잘라내기', copy: '복사',
      paste: '붙여넣기', rename: '이름 바꾸기', del: '삭제', sort: '정렬', view: '보기',
      sortName: '이름', sortDate: '날짜', sortSize: '크기', sortType: '유형',
      viewGrid: '큰 아이콘', viewList: '목록', viewDetails: '자세히',
      colName: '이름', colDate: '수정한 날짜', colType: '유형', colSize: '크기',
      quickAccess: '빠른 액세스', desktop: '바탕화면', documents: '문서',
      downloads: '다운로드', pictures: '사진', music: '음악', videos: '동영상',
      thisPC: '내 PC', homeFolder: '홈 폴더', empty: '이 폴더는 비어 있습니다.',
      items: '{n}개 항목', selected: '{n}개 항목 선택됨',
      folderType: '파일 폴더', fileType: '{ext} 파일', file: '파일',
      open: '열기', showInFolder: '탐색기에서 위치 열기', trash: '삭제(휴지통)',
      deleteForever: '영구 삭제', selectAll: '전체 선택',
      openFail: '열 수 없습니다: {msg}', folderFail: '폴더를 열 수 없습니다: {msg}',
      downloadDone: '다운로드 완료: {p}',
      newFolderName: '새 폴더', newTextName: '새 텍스트 문서.txt',
      nameExists: '같은 이름이 이미 있습니다.',
      deleteTitle: '영구 삭제', deleteMsg: '{n}개 항목을 영구 삭제할까요?',
      deleteDetail: '휴지통을 거치지 않으며 되돌릴 수 없습니다.',
      deleteBtn: '영구 삭제', cancel: '취소',
      localDisk: '로컬 디스크 ({d}:)', root: '루트 (/)',
      updateDownloading: '새 버전 {v}을(를) 백그라운드에서 다운로드 중이에요.',
      updateLatest: '최신 버전이에요.',
      updateFail: '업데이트 확인에 실패했어요. 다음 실행 때 다시 시도합니다.',
      updateReady: '새 버전 {v} 다운로드 완료. 재시작하면 적용돼요.',
      updateReadyTitle: '업데이트 준비 완료',
      updateReadyMsg: 'Muse Drive {v}이(가) 준비됐어요.',
      updateReadyDetail: '지금 재시작하면 새 버전으로 업데이트됩니다. 나중에를 누르면 앱을 종료할 때 자동 적용돼요.',
      restartNow: '지금 재시작', later: '나중에', language: '언어'
    },
    ja: {
      tabLocal: '🖥 このPC', back: '戻る', forward: '進む', reload: '再読み込み',
      home: '⌂ ホーム', guide: 'Muse Driveの開き方', close: '閉じる',
      notice: 'はじめまして。<b>muse.aiにサインイン</b>して、左のスペース一覧から<b>Muse Drive</b>を開いてください。サインインはこのアプリに保存されるので、次回からはすぐ開きます。',
      up: '上へ', refresh: '更新', searchPh: 'このフォルダーを検索',
      newFolder: '＋ 新しいフォルダー', newText: '新しいテキストファイル', cut: '切り取り', copy: 'コピー',
      paste: '貼り付け', rename: '名前の変更', del: '削除', sort: '並べ替え', view: '表示',
      sortName: '名前', sortDate: '日付', sortSize: 'サイズ', sortType: '種類',
      viewGrid: '大きいアイコン', viewList: '一覧', viewDetails: '詳細',
      colName: '名前', colDate: '更新日時', colType: '種類', colSize: 'サイズ',
      quickAccess: 'クイックアクセス', desktop: 'デスクトップ', documents: 'ドキュメント',
      downloads: 'ダウンロード', pictures: 'ピクチャ', music: 'ミュージック', videos: 'ビデオ',
      thisPC: 'このPC', homeFolder: 'ホームフォルダー', empty: 'このフォルダーは空です。',
      items: '{n} 個の項目', selected: '{n} 個の項目を選択中',
      folderType: 'ファイルフォルダー', fileType: '{ext} ファイル', file: 'ファイル',
      open: '開く', showInFolder: 'エクスプローラーで表示', trash: '削除（ごみ箱）',
      deleteForever: '完全に削除', selectAll: 'すべて選択',
      openFail: '開けませんでした: {msg}', folderFail: 'フォルダーを開けませんでした: {msg}',
      downloadDone: 'ダウンロード完了: {p}',
      newFolderName: '新しいフォルダー', newTextName: '新しいテキスト ドキュメント.txt',
      nameExists: '同じ名前が既にあります。',
      deleteTitle: '完全に削除', deleteMsg: '{n} 個の項目を完全に削除しますか？',
      deleteDetail: 'ごみ箱を経由せず、元に戻せません。',
      deleteBtn: '完全に削除', cancel: 'キャンセル',
      localDisk: 'ローカルディスク ({d}:)', root: 'ルート (/)',
      updateDownloading: '新しいバージョン {v} をバックグラウンドでダウンロードしています。',
      updateLatest: '最新バージョンです。',
      updateFail: '更新を確認できませんでした。次回起動時に再試行します。',
      updateReady: 'バージョン {v} のダウンロードが完了しました。再起動すると適用されます。',
      updateReadyTitle: '更新の準備ができました',
      updateReadyMsg: 'Muse Drive {v} の準備ができました。',
      updateReadyDetail: '今すぐ再起動すると更新されます。「後で」を選ぶと、アプリ終了時に自動で適用されます。',
      restartNow: '今すぐ再起動', later: '後で', language: '言語'
    },
    'zh-CN': {
      tabLocal: '🖥 此电脑', back: '后退', forward: '前进', reload: '重新加载',
      home: '⌂ 主页', guide: '如何打开 Muse Drive', close: '关闭',
      notice: '第一次打开？先<b>登录 muse.ai</b>，然后从左侧空间列表打开 <b>Muse Drive</b>。登录状态会保存在此应用中，下次可直接打开。',
      up: '向上', refresh: '刷新', searchPh: '搜索此文件夹',
      newFolder: '＋ 新建文件夹', newText: '新建文本文件', cut: '剪切', copy: '复制',
      paste: '粘贴', rename: '重命名', del: '删除', sort: '排序', view: '查看',
      sortName: '名称', sortDate: '日期', sortSize: '大小', sortType: '类型',
      viewGrid: '大图标', viewList: '列表', viewDetails: '详细信息',
      colName: '名称', colDate: '修改日期', colType: '类型', colSize: '大小',
      quickAccess: '快速访问', desktop: '桌面', documents: '文档',
      downloads: '下载', pictures: '图片', music: '音乐', videos: '视频',
      thisPC: '此电脑', homeFolder: '主文件夹', empty: '此文件夹为空。',
      items: '{n} 个项目', selected: '已选择 {n} 个项目',
      folderType: '文件夹', fileType: '{ext} 文件', file: '文件',
      open: '打开', showInFolder: '在资源管理器中显示', trash: '删除（回收站）',
      deleteForever: '永久删除', selectAll: '全选',
      openFail: '无法打开：{msg}', folderFail: '无法打开文件夹：{msg}',
      downloadDone: '下载完成：{p}',
      newFolderName: '新建文件夹', newTextName: '新建文本文档.txt',
      nameExists: '该名称已存在。',
      deleteTitle: '永久删除', deleteMsg: '永久删除 {n} 个项目？',
      deleteDetail: '不经过回收站，无法撤销。',
      deleteBtn: '永久删除', cancel: '取消',
      localDisk: '本地磁盘 ({d}:)', root: '根目录 (/)',
      updateDownloading: '正在后台下载新版本 {v}。',
      updateLatest: '已是最新版本。',
      updateFail: '无法检查更新，下次启动时会重试。',
      updateReady: '新版本 {v} 已下载，重启后生效。',
      updateReadyTitle: '更新已准备好',
      updateReadyMsg: 'Muse Drive {v} 已准备好。',
      updateReadyDetail: '立即重启即可更新。选择“稍后”则在退出应用时自动应用。',
      restartNow: '立即重启', later: '稍后', language: '语言'
    }
  };
  const LOCALES = { en: 'en-US', ko: 'ko-KR', ja: 'ja-JP', 'zh-CN': 'zh-CN' };
  function normalize(code) {
    if (!code) return 'en';
    const c = String(code).toLowerCase();
    if (c.startsWith('ko')) return 'ko';
    if (c.startsWith('ja')) return 'ja';
    if (c.startsWith('zh')) return 'zh-CN';
    return 'en';
  }
  function t(lang, key, vars) {
    let s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    if (vars) for (const k in vars) s = s.replace('{' + k + '}', vars[k]);
    return s;
  }
  const api = { STRINGS, LOCALES, normalize, t, LANGS: ['en', 'ko', 'ja', 'zh-CN'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.I18N = api;
})(typeof window !== 'undefined' ? window : globalThis);
