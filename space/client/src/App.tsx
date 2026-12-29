import {
  Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "@hatch/space-sdk/client";
import { PdfViewer } from "@hatch/space-sdk/pdf";
import {
  Archive, ArrowLeft, ArrowRight, ArrowUp, AudioLines, Check, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardPaste, Clock, Cloud, Copy, Download, Eraser, File, FileText, Film,
  Folder, FolderInput, FolderOpen, FolderPlus, HardDrive, Image as ImageIcon, Info,
  LayoutGrid, Link2, List, Menu, MoreHorizontal, NotebookPen, PanelRight, PenLine,
  Plus, RefreshCw, Rows3, Scissors, Search, Sparkles, Star, Tags, Trash2, Undo2,
  Upload, X
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Drive = ApiResponse<typeof api, "getDrive">;
type DriveFile = Drive["files"][number];
type DriveFolder = Drive["folders"][number];
type GoogleFile = Drive["google"]["files"][number];
type Source = "muse" | "google";
type View = "drive" | "recent" | "starred" | "trash";
type Chip = "all" | "image" | "video" | "document" | "text" | "audio" | "other";
type Layout = "grid" | "list" | "details";
type SortKey = "name" | "modified" | "size" | "type";
type NavEntry = {
  source: Source; view: View; folderId: number | null; googleFolderId: string | null;
};

type Item = {
  key: string;
  type: "file" | "folder" | "google";
  name: string;
  size: number;
  modified: string;
  kindLabel: string;
  kind: string;
  file?: DriveFile;
  folder?: DriveFolder;
  google?: GoogleFile;
};

type MenuEntry = {
  label: string; icon: ReactNode; onClick: () => void;
  danger?: boolean; disabled?: boolean; shortcut?: string; sepBefore?: boolean;
  // 현재 선택·상태를 나타내는 항목이면 메뉴가 열릴 때 이 항목에 먼저 포커스한다.
  active?: boolean;
};
// 메뉴가 닫히는 이유. Esc/Tab/바깥 클릭은 선택을 건드리지 않고 포커스만
// 메뉴를 열기 전 위치로 되돌리고, 항목 실행 뒤에도 포커스가 body로
// 떨어지지 않게 한다.
type MenuCloseReason = "escape" | "tab" | "outside" | "action";

// 실행 취소 스택 항목: Muse Drive 작업 한 단위를 되돌리는 데 필요한
// 작업 전 상태. 휴지통 삭제는 폴더 서브트리 전체의 원래 부모·휴지통 여부를
// 스냅샷으로 들고 있어 원래 위치·내용을 정확히 복원한다.
type UndoEntry =
  | {
    id: number; kind: "trash"; label: string; keys: string[];
    folders: { id: number; parentId: number | null; trashed: boolean }[];
    files: { id: number; folderId: number | null; trashed: boolean }[];
  }
  | {
    id: number; kind: "move"; label: string;
    moves: { type: "file" | "folder"; id: number; from: number | null; key: string }[];
  }
  | {
    id: number; kind: "rename"; label: string;
    type: "file" | "folder"; itemId: number; from: string; key: string;
  }
  | {
    id: number; kind: "copy"; label: string;
    fileIds: number[]; folderIds: number[];
  }
  | {
    id: number; kind: "star"; label: string;
    stars: { id: number; starred: boolean; key: string }[];
  };
type UndoEntryInput = UndoEntry extends infer E
  ? E extends unknown ? Omit<E, "id"> : never
  : never;

const CHIPS: { key: Chip; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "image", label: "이미지" },
  { key: "video", label: "동영상" },
  { key: "document", label: "문서" },
  { key: "text", label: "텍스트" },
  { key: "audio", label: "오디오" },
  { key: "other", label: "기타" },
];
const MAX_FILE = 100 * 1024 * 1024;
// 구글 업로드 제한(서버와 동일): 파일당 100MB, 한 번에 최대 10개·합계 200MB.
const GOOGLE_UPLOAD_MAX_FILES = 10;
const GOOGLE_UPLOAD_MAX_TOTAL = 200 * 1024 * 1024;
const GOOGLE_UPLOAD_LIMIT_TEXT = "파일당 최대 100 MB · 한 번에 최대 10개, 합계 200 MB";
const KIND_LABEL: Record<string, string> = {
  image: "이미지", video: "동영상", audio: "오디오", document: "문서",
  text: "텍스트", memo: "메모", other: "파일", folder: "파일 폴더",
};

function fmtBytes(n: number): string {
  if (n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ko-KR", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
}
function kindOfGoogle(mime: string): Chip {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("text/")) return "text";
  if (mime.includes("document") || mime.includes("spreadsheet") || mime.includes("presentation") || mime.includes("pdf")) return "document";
  return "other";
}
function extLabel(name: string, kind: string): string {
  if (kind === "folder") return KIND_LABEL.folder ?? "폴더";
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) return `${name.slice(dot + 1).toUpperCase()} 파일`;
  return KIND_LABEL[kind] ?? "파일";
}
function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}
function loadPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`muse-drive:${key}`);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}
function savePref(key: string, value: unknown) {
  try { localStorage.setItem(`muse-drive:${key}`, JSON.stringify(value)); } catch { /* 무시 */ }
}

function KindIcon({ kind, size = 40 }: { kind: string; size?: number }) {
  const cls = "shrink-0";
  if (kind === "folder") {
    return <Folder size={size} strokeWidth={1.1} className={`${cls} fill-amber-300 text-amber-500`} />;
  }
  if (kind === "image") return <ImageIcon size={size} strokeWidth={1.4} className={`${cls} text-emerald-600`} />;
  if (kind === "video") return <Film size={size} strokeWidth={1.4} className={`${cls} text-rose-500`} />;
  if (kind === "audio") return <AudioLines size={size} strokeWidth={1.4} className={`${cls} text-amber-600`} />;
  if (kind === "document") return <FileText size={size} strokeWidth={1.4} className={`${cls} text-sky-600`} />;
  if (kind === "text" || kind === "memo") return <NotebookPen size={size} strokeWidth={1.4} className={`${cls} text-teal-600`} />;
  return <File size={size} strokeWidth={1.4} className={`${cls} text-[var(--dim)]`} />;
}

function ItemThumb({ item, size }: { item: Item; size: number }) {
  if (item.google?.thumbnailUrl && !item.google.isFolder) {
    return (
      <img src={item.google.thumbnailUrl} alt="" loading="lazy"
        className="rounded object-cover" style={{ width: size, height: size }} />
    );
  }
  if (item.file?.kind === "image" && item.file.url) {
    return (
      <img src={item.file.url} alt="" loading="lazy"
        className="rounded object-cover" style={{ width: size, height: size }} />
    );
  }
  return <KindIcon kind={item.kind} size={size} />;
}

function Modal({ title, onClose, children, wide }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 sm:items-center sm:p-6"
      role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div
        className={`win-pop max-h-[90dvh] w-full overflow-y-auto rounded-t-xl bg-[var(--surface)] p-5 pb-safe shadow-2xl sm:rounded-xl ${wide ? "max-w-2xl" : "max-w-lg"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-base font-semibold">{title}</h2>
          <button type="button" aria-label="닫기" onClick={onClose}
            className="rounded-md p-1.5 text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls = "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]";
const primaryCls = "rounded-md bg-[var(--accent)] px-5 py-2 font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50";
const ghostCls = "rounded-md border border-[var(--border)] bg-[var(--surface2)] px-5 py-2 font-medium hover:bg-[var(--hover)] disabled:opacity-50";

// 메뉴 글자 입력(type-ahead) 매칭: 공백·구두점을 뺀 라벨의 접두사와
// 비교하고, 초성(ㄱ·ㅅ 등)만 입력해도 해당 초성으로 시작하는 항목과 맞춘다.
const MENU_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
function menuLabelMatches(label: string, prefix: string): boolean {
  const compact = label.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (compact.startsWith(prefix)) return true;
  if (prefix.length > compact.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    const p = prefix[i] ?? "";
    const c = compact[i] ?? "";
    if (p === c) continue;
    const code = c.charCodeAt(0);
    const cho = code >= 0xac00 && code <= 0xd7a3
      ? MENU_CHO[Math.floor((code - 0xac00) / 588)] : undefined;
    if (cho !== p) return false;
  }
  return true;
}

// 탐색기식 메뉴: role=menu/menuitem, 열리면 첫 활성 항목(현재 상태를
// 나타내는 항목이 있으면 그 항목)에 포커스, 방향키 순환·Home/End·
// 글자 입력 이동, Enter/Space 실행, Esc/Tab 닫기. 메뉴 안 키 입력은
// 전파를 끊어 뒤의 파일 목록 단축키(방향키·type-ahead·삭제 등)가
// 동작하지 않게 한다.
function MenuList({ items, ariaLabel, id, initial = "first", style, onClose, onSelect }: {
  items: MenuEntry[]; ariaLabel: string; id?: string;
  initial?: "first" | "last"; style?: CSSProperties;
  onClose: (reason: MenuCloseReason) => void;
  onSelect: (entry: MenuEntry, viaKeyboard: boolean) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeIdx, setActiveIdx] = useState(-1);
  const typeAheadRef = useRef<{ buffer: string; at: number }>({ buffer: "", at: 0 });
  const enabledIdx = items
    .map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);

  const focusIdx = useCallback((idx: number) => {
    const el = itemRefs.current[idx];
    if (!el) return;
    setActiveIdx(idx);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  }, []);

  useLayoutEffect(() => {
    const activeEntry = items.findIndex((it) => it.active && !it.disabled);
    const first = items.findIndex((it) => !it.disabled);
    const last = enabledIdx[enabledIdx.length - 1] ?? -1;
    const target = activeEntry >= 0 ? activeEntry : initial === "last" ? last : first;
    if (target >= 0) focusIdx(target);
    else containerRef.current?.focus({ preventScroll: true });
    // 메뉴가 열리는 순간 한 번만 초기 포커스를 잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (dir: 1 | -1) => {
    if (enabledIdx.length === 0) return;
    const pos = enabledIdx.indexOf(activeIdx);
    const next = pos < 0
      ? (dir > 0 ? enabledIdx[0] : enabledIdx[enabledIdx.length - 1])
      : enabledIdx[(pos + dir + enabledIdx.length) % enabledIdx.length];
    if (next != null) focusIdx(next);
  };
  const jump = (delta: number) => {
    if (enabledIdx.length === 0) return;
    const pos = Math.max(0, enabledIdx.indexOf(activeIdx));
    const next = enabledIdx[Math.max(0, Math.min(enabledIdx.length - 1, pos + delta))];
    if (next != null) focusIdx(next);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    // 메뉴가 열려 있는 동안 전역 단축키가 뒤 목록을 움직이지 않게 끊는다.
    e.stopPropagation();
    if (e.key === "F5") { e.preventDefault(); return; }
    if (e.altKey) { e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); return; }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); step(1); return;
      case "ArrowUp": e.preventDefault(); step(-1); return;
      case "Home": e.preventDefault(); jump(-enabledIdx.length); return;
      case "End": e.preventDefault(); jump(enabledIdx.length); return;
      case "PageDown": e.preventDefault(); jump(5); return;
      case "PageUp": e.preventDefault(); jump(-5); return;
      case "Escape":
        e.preventDefault();
        if (!e.nativeEvent.isComposing) onClose("escape");
        return;
      case "Tab": e.preventDefault(); onClose("tab"); return;
      case "Enter": case " ": return; // 버튼 기본 활성화(클릭)에 맡긴다.
      default: break;
    }
    // 글자 입력: 그 글자로 시작하는 항목으로 이동. 약 1초 안에 이어 치면
    // 누적해 접두사로 찾고, 같은 글자 반복은 일치 항목 사이를 순환한다.
    if (e.key.length === 1 && !e.nativeEvent.isComposing && e.key !== "Process" && e.keyCode !== 229) {
      e.preventDefault();
      if (enabledIdx.length === 0) return;
      const now = Date.now();
      const prev = now - typeAheadRef.current.at <= 1000
        ? typeAheadRef.current.buffer : "";
      const char = e.key.toLowerCase();
      const candidate = prev + char;
      const startPos = Math.max(0, enabledIdx.indexOf(activeIdx));
      const findFrom = (prefix: string, fromPos: number): number => {
        for (let n = 0; n < enabledIdx.length; n++) {
          const idx = enabledIdx[(fromPos + n) % enabledIdx.length];
          const entry = idx != null ? items[idx] : undefined;
          if (idx != null && entry && menuLabelMatches(entry.label, prefix)) return idx;
        }
        return -1;
      };
      const allSame = candidate.length > 1 && [...candidate].every((c) => c === char);
      let buffer = candidate;
      let match = allSame ? findFrom(char, startPos + 1) : findFrom(candidate, startPos);
      if (match < 0 && candidate.length > 1 && !allSame) {
        match = findFrom(char, startPos);
        if (match >= 0) buffer = char;
      }
      typeAheadRef.current = { buffer, at: now };
      if (match >= 0) focusIdx(match);
    }
  };

  return (
    <div ref={containerRef} id={id} role="menu" aria-label={ariaLabel}
      aria-orientation="vertical" tabIndex={-1} style={style}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className="win-pop win-scroll min-w-56 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-2xl outline-none">
      {items.map((it, i) => (
        <Fragment key={it.label}>
          {it.sepBefore && (
            <div role="separator" className="mx-3 my-1.5 border-t border-[var(--border)]" />
          )}
          <button type="button" role="menuitem" tabIndex={-1}
            aria-disabled={it.disabled || undefined}
            ref={(el) => { itemRefs.current[i] = el; }}
            onFocus={() => setActiveIdx(i)}
            onMouseEnter={() => { if (!it.disabled && activeIdx !== i) focusIdx(i); }}
            onMouseDown={(e) => { if (it.disabled) e.preventDefault(); }}
            onClick={(e) => { if (!it.disabled) onSelect(it, e.detail === 0); }}
            className={`flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm outline-none ${it.disabled
              ? "cursor-default opacity-40"
              : "hover:bg-[var(--selected)] focus:bg-[var(--selected)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]"} ${it.danger ? "text-[var(--danger)]" : ""}`}>
            <span className="shrink-0">{it.icon}</span>
            <span className="flex-1">{it.label}</span>
            {it.shortcut && <span className="text-xs text-[var(--dim)]">{it.shortcut}</span>}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

type MenuAnchorRect = { left: number; top: number; right: number; bottom: number };

// 메뉴 위치: 실제 메뉴 크기를 재서 뷰포트 안에 들어오게 뒤집는다(flip).
// 오른쪽이 모자라면 앵커 오른쪽에 맞춰 왼쪽으로, 아래가 모자라고 위가
// 더 넓으면 위로 펼치며, 그래도 모자라면 최대 높이를 제한해 메뉴 안에서
// 스크롤한다. 작은 화면에서도 잘리지 않는다.
function FloatingMenu({ getAnchor, gap = 0, className, children }: {
  getAnchor: () => MenuAnchorRect | null;
  gap?: number; className?: string;
  children: (style: CSSProperties) => ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<
    { left: number; top: number; maxHeight: number } | null>(null);
  const [, setResizeTick] = useState(0);
  useEffect(() => {
    const onResize = () => setResizeTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const anchor = getAnchor();
    const menu = wrap?.firstElementChild as HTMLElement | null;
    if (!wrap || !anchor || !menu) return;
    const w = menu.offsetWidth;
    const h = Math.max(menu.offsetHeight, menu.scrollHeight + 2);
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchor.left;
    if (left + w > vw - margin) left = anchor.right - w;
    left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - w)));
    const below = vh - margin - (anchor.bottom + gap);
    const above = anchor.top - gap - margin;
    let top: number;
    let maxHeight: number;
    if (h <= below || below >= above) {
      top = anchor.bottom + gap;
      maxHeight = Math.max(96, below);
    } else {
      maxHeight = Math.max(96, above);
      top = anchor.top - gap - Math.min(h, maxHeight);
    }
    top = Math.max(margin,
      Math.min(top, Math.max(margin, vh - margin - Math.min(h, maxHeight))));
    setPlacement((prev) => (prev
      && Math.abs(prev.left - left) < 0.5
      && Math.abs(prev.top - top) < 0.5
      && Math.abs(prev.maxHeight - maxHeight) < 0.5
      ? prev : { left, top, maxHeight }));
  });
  return (
    // 측정 전에는 투명하게만 둔다. visibility:hidden이면 메뉴 항목에
    // 포커스를 줄 수 없어 자동 포커스가 실패한다.
    <div ref={wrapRef} className={`fixed ${className ?? ""}`}
      style={placement
        ? { left: placement.left, top: placement.top, opacity: 1 }
        : { left: 0, top: 0, opacity: 0, pointerEvents: "none" }}>
      {children(placement ? { maxHeight: placement.maxHeight } : {})}
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const drive = useQuery({ queryKey: ["drive"], queryFn: () => api.getDrive({}) });
  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["drive"] }), [queryClient]);

  const [source, setSource] = useState<Source>("muse");
  const [view, setView] = useState<View>("drive");
  const [folderId, setFolderId] = useState<number | null>(null);
  const [googleFolderId, setGoogleFolderId] = useState<string | null>(null);
  const [backStack, setBackStack] = useState<NavEntry[]>([]);
  const [fwdStack, setFwdStack] = useState<NavEntry[]>([]);
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [sortKey, setSortKey] = useState<SortKey>(() => loadPref("sortKey", "name"));
  const [sortDir, setSortDir] = useState<1 | -1>(() => loadPref("sortDir", 1));
  const [layout, setLayout] = useState<Layout>(() => loadPref("layout", "grid"));
  const [detailsOpen, setDetailsOpen] = useState<boolean>(() => loadPref("details", true));
  const [navOpen, setNavOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 탐색기식 키보드 포커스 모델: 포커스 항목(로빙 탭인덱스)과 범위 선택 앵커.
  // 앵커는 인덱스가 아닌 키로 보관해 정렬·필터가 바뀌어도 어긋나지 않는다.
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [kbFocus, setKbFocus] = useState(false);
  const anchorRef = useRef<string | null>(null);
  const lastFocusIndexRef = useRef(0);
  // 이름 타이핑 이동(type-ahead): 약 1초 안에 이어 친 글자를 누적한다.
  const typeAheadRef = useRef<{ buffer: string; at: number }>({ buffer: "", at: 0 });
  const contentRef = useRef<HTMLElement>(null);
  // 토스트: 실행 취소 가능한 작업이면 '실행취소' 버튼을 함께 보여준다.
  const [notice, setNoticeState] = useState<{
    text: string; canUndo: boolean; seq: number;
  } | null>(null);
  const setNotice = useCallback((text: string, canUndo = false) => {
    setNoticeState({ text, canUndo, seq: Date.now() + Math.random() });
  }, []);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const undoSeq = useRef(0);
  const undoingRef = useRef(false);
  const pushUndo = useCallback((entry: UndoEntryInput) => {
    undoSeq.current += 1;
    const withId = { ...entry, id: undoSeq.current } as UndoEntry;
    setUndoStack((prev) => [...prev.slice(-49), withId]);
  }, []);
  const [dragOver, setDragOver] = useState(false);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const dragKeysRef = useRef<string[]>([]);
  const [clipboard, setClipboard] = useState<{ mode: "cut" | "copy"; keys: string[] } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; item: Item | null } | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  // 메뉴 키보드 접근성: 닫힐 때 포커스를 되돌릴 요소(열기 전 포커스였던
  // 파일 항목 또는 메뉴 버튼), 초기 포커스 위치, 키보드로 연 상황 메뉴의
  // 뒤늦은 contextmenu 이벤트 무시용 시각, 메뉴 실행 직후 삭제 등으로
  // 포커스 항목이 사라졌을 때 다음 항목으로 이어주기 위한 시각.
  const menuReturnRef = useRef<HTMLElement | null>(null);
  const [menuInitial, setMenuInitial] = useState<"first" | "last">("first");
  const keyboardMenuAtRef = useRef(0);
  const menuActionAtRef = useRef(0);
  const newMenuBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuBtnRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [uploads, setUploads] = useState<{
    id: number; name: string; status: "uploading" | "done" | "error";
    dest?: string; error?: string;
  }[]>([]);
  // 구글 업로드 진행 중인 항목 id들: 스냅샷이 돌아오면 결과 메시지로 확정한다.
  const pendingUploadIds = useRef<number[]>([]);
  // 인코딩 단계부터 동기화 가드를 잡기 위한 동기 플래그(state보다 먼저 켜진다).
  const uploadInFlightRef = useRef(false);
  const [copyJob, setCopyJob] = useState<{
    total: number; done: number; current: string;
    status: "copying" | "done" | "error";
    copiedFolders: number; copiedFiles: number; failures: string[];
  } | null>(null);
  const copyingRef = useRef(false);
  const locationRef = useRef({ source, view, folderId });
  useEffect(() => { locationRef.current = { source, view, folderId }; }, [source, view, folderId]);
  const fileInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const [folderModal, setFolderModal] = useState(false);
  const [memoModal, setMemoModal] = useState<DriveFile | "new" | null>(null);
  const [metaTarget, setMetaTarget] = useState<DriveFile | null>(null);
  const [moveTargets, setMoveTargets] = useState<DriveFile[]>([]);
  const [googleMoveTargets, setGoogleMoveTargets] = useState<Item[]>([]);
  const [preview, setPreview] = useState<DriveFile | null>(null);
  const [googlePreview, setGooglePreview] = useState<GoogleFile | null>(null);
  const [properties, setProperties] = useState<Item | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Item[] | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);

  const modalOpen = folderModal || memoModal != null || metaTarget != null
    || moveTargets.length > 0 || googleMoveTargets.length > 0
    || preview != null || googlePreview != null || properties != null
    || confirmDelete != null || confirmEmptyTrash || aiOpen || shortcutOpen;
  const modalOpenRef = useRef(false);
  useEffect(() => { modalOpenRef.current = modalOpen; }, [modalOpen]);

  useEffect(() => { savePref("layout", layout); }, [layout]);
  useEffect(() => { savePref("sortKey", sortKey); savePref("sortDir", sortDir); }, [sortKey, sortDir]);
  useEffect(() => { savePref("details", detailsOpen); }, [detailsOpen]);
  useEffect(() => {
    if (!notice) return;
    // 실행취소 버튼이 있는 토스트는 누를 시간을 더 준다.
    const t = setTimeout(() => setNoticeState(null), notice.canUndo ? 8000 : 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const fail = useCallback((e: unknown) => {
    setNotice(e instanceof Error ? e.message : "작업에 실패했습니다.");
  }, []);

  const data = drive.data;
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const files = useMemo(() => data?.files ?? [], [data]);
  const google = data?.google;

  const breadcrumb = useMemo(() => {
    const chain: DriveFolder[] = [];
    let cur = folders.find((f) => f.id === folderId);
    while (cur) {
      chain.unshift(cur);
      cur = folders.find((f) => f.id === cur?.parentId);
    }
    return chain;
  }, [folders, folderId]);

  const googleBreadcrumb = useMemo(() => {
    const all = google?.files ?? [];
    const chain: GoogleFile[] = [];
    let cur = all.find((f) => f.driveId === googleFolderId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.driveId)) {
      seen.add(cur.driveId);
      chain.unshift(cur);
      const parentId = cur.parents.find((p) => all.some((f) => f.driveId === p && f.isFolder));
      cur = parentId ? all.find((f) => f.driveId === parentId) : undefined;
    }
    return chain;
  }, [google, googleFolderId]);

  // 주소 표시줄 편집(탐색기식): 브레드크럼 빈 영역 클릭이나 Ctrl+L/Alt+D로
  // 현재 경로를 텍스트 입력으로 바꿔, 경로를 입력·붙여넣어 이동한다.
  const [addressEditing, setAddressEditing] = useState(false);
  const [addressValue, setAddressValue] = useState("");
  const [addressError, setAddressError] = useState("");
  const addressInput = useRef<HTMLInputElement>(null);
  const currentPathText = source === "google"
    ? ["Google Drive", ...googleBreadcrumb.map((f) => f.name)].join("/")
    : view === "trash" ? "휴지통"
      : view === "starred" ? "즐겨찾기"
        : view === "recent" ? "최근 항목"
          : ["내 드라이브", ...breadcrumb.map((f) => f.name)].join("/");
  const startAddressEdit = useCallback(() => {
    setAddressValue(currentPathText);
    setAddressError("");
    setAddressEditing(true);
  }, [currentPathText]);
  useEffect(() => {
    if (!addressEditing) return;
    addressInput.current?.focus();
    addressInput.current?.select();
  }, [addressEditing]);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    anchorRef.current = null;
  }, []);

  const currentEntry = useCallback((): NavEntry => ({
    source, view, folderId, googleFolderId,
  }), [source, view, folderId, googleFolderId]);

  const applyEntry = useCallback((entry: NavEntry) => {
    setSource(entry.source);
    setView(entry.view);
    setFolderId(entry.folderId);
    setGoogleFolderId(entry.googleFolderId);
    setQuery("");
    clearSelection();
    setNavOpen(false);
    typeAheadRef.current = { buffer: "", at: 0 };
  }, [clearSelection]);

  const navigate = useCallback((next: Partial<NavEntry>) => {
    const entry: NavEntry = {
      source: next.source ?? "muse",
      view: next.view ?? "drive",
      folderId: next.folderId ?? null,
      googleFolderId: next.googleFolderId ?? null,
    };
    setBackStack((s) => [...s.slice(-49), currentEntry()]);
    setFwdStack([]);
    applyEntry(entry);
  }, [currentEntry, applyEntry]);

  const goBack = useCallback(() => {
    const prev = backStack[backStack.length - 1];
    if (!prev) return;
    setBackStack(backStack.slice(0, -1));
    setFwdStack((s) => [...s, currentEntry()]);
    applyEntry(prev);
  }, [backStack, currentEntry, applyEntry]);

  const goForward = useCallback(() => {
    const next = fwdStack[fwdStack.length - 1];
    if (!next) return;
    setFwdStack(fwdStack.slice(0, -1));
    setBackStack((s) => [...s, currentEntry()]);
    applyEntry(next);
  }, [fwdStack, currentEntry, applyEntry]);

  const switchSource = useCallback((s: Source) => {
    navigate({ source: s });
  }, [navigate]);

  // 구글 드라이브 스냅샷 자동 갱신
  const [googleSyncing, setGoogleSyncing] = useState(false);
  const [pendingGoogleIds, setPendingGoogleIds] = useState<Set<string>>(new Set());
  const pendingGoogleOp = useRef<string | null>(null);
  const syncBaseline = useRef<string | null>(null);
  const autoRefreshed = useRef(false);
  const refreshGoogle = useMutation({
    mutationFn: () => api.refreshGoogleDrive({}),
    onSuccess: (r) => { if (!r.ok) { setGoogleSyncing(false); setNotice(r.message); } },
    onError: (e) => { setGoogleSyncing(false); fail(e); },
  });
  const startGoogleRefresh = useCallback(() => {
    syncBaseline.current = drive.data?.google.syncedAt ?? null;
    pendingGoogleOp.current = null;
    setGoogleSyncing(true);
    refreshGoogle.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drive.data]);
  // F5·새로고침 버튼 공용: 현재 소스만 새로 고친다. 구글 작업이 진행 중이면
  // 새 작업을 겹쳐 시작하지 않는다(진행 중 작업의 결과 추적이 끊기지 않도록).
  const refreshCurrent = useCallback(() => {
    if (source === "google") {
      if (googleSyncing) {
        setNotice("구글 드라이브 작업을 처리하는 중입니다. 끝나면 다시 새로고침해 주세요.");
        return;
      }
      startGoogleRefresh();
    } else {
      invalidate();
      setNotice("목록을 새로고침했습니다.");
    }
  }, [source, googleSyncing, startGoogleRefresh, invalidate]);
  useEffect(() => {
    if (source !== "google" || !drive.data || autoRefreshed.current) return;
    const syncedAt = drive.data.google.syncedAt;
    const noParents = drive.data.google.files.length > 0
      && drive.data.google.files.every((f) => f.parents.length === 0);
    const stale = !syncedAt || noParents
      || Date.now() - new Date(syncedAt).getTime() > 60 * 60 * 1000;
    if (stale) { autoRefreshed.current = true; startGoogleRefresh(); }
  }, [source, drive.data, startGoogleRefresh]);
  useEffect(() => {
    if (!googleSyncing) return;
    const poll = setInterval(invalidate, 4000);
    const stop = setTimeout(() => {
      setGoogleSyncing(false);
      if (pendingGoogleOp.current) {
        pendingGoogleOp.current = null;
        setPendingGoogleIds(new Set());
        if (pendingUploadIds.current.length > 0) {
          const ids = new Set(pendingUploadIds.current);
          pendingUploadIds.current = [];
          uploadInFlightRef.current = false;
          setUploads((prev) => prev.map((u) => (ids.has(u.id) && u.status === "uploading"
            ? { ...u, status: "error" as const, error: "결과를 확인하지 못했습니다. 새로고침해서 확인해 주세요." }
            : u)));
        }
        setNotice("구글 드라이브 작업 결과를 확인하지 못했습니다. 새로고침해서 확인해 주세요.");
      }
    }, pendingGoogleOp.current ? 240000 : 90000);
    return () => { clearInterval(poll); clearTimeout(stop); };
  }, [googleSyncing, invalidate]);
  useEffect(() => {
    const syncedAt = drive.data?.google.syncedAt;
    if (googleSyncing && syncedAt && syncedAt !== syncBaseline.current) {
      setGoogleSyncing(false);
      if (pendingGoogleOp.current) {
        const op = pendingGoogleOp.current;
        pendingGoogleOp.current = null;
        setPendingGoogleIds(new Set());
        const msg = drive.data?.google.message ?? "";
        if (op === "upload" && pendingUploadIds.current.length > 0) {
          // 결과 메시지에서 실패한 파일 이름을 찾아 항목별로 확정한다.
          const ids = new Set(pendingUploadIds.current);
          pendingUploadIds.current = [];
          uploadInFlightRef.current = false;
          const failedPart = msg.includes("업로드 실패:") ? msg.split("업로드 실패:")[1] ?? "" : "";
          const allFailed = msg.includes("업로드하지 못했습니다") || msg.includes("연결되지 않아");
          setUploads((prev) => prev.map((u) => {
            if (!ids.has(u.id) || u.status !== "uploading") return u;
            if (allFailed) {
              return { ...u, status: "error" as const, error: msg || "업로드에 실패했습니다." };
            }
            if (failedPart && failedPart.includes(u.name)) {
              return { ...u, status: "error" as const, error: "구글 드라이브에 올리지 못했습니다. 아래 안내를 확인해 주세요." };
            }
            return { ...u, status: "done" as const };
          }));
        }
        // 구글 작업은 비동기 승인 흐름이라 실행 취소 대상이 아님을 명시한다.
        setNotice(`${msg || "구글 드라이브 목록을 갱신했습니다."} Google Drive 작업은 실행 취소할 수 없습니다.`);
      }
    }
  }, [drive.data, googleSyncing]);

  // 구글 폴더 하위 목록 불러오기
  const [folderLoadingId, setFolderLoadingId] = useState<string | null>(null);
  const folderSyncBaseline = useRef<string | null>(null);
  const folderRequestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (source !== "google" || !googleFolderId || !drive.data) return;
    if (drive.data.google.status !== "connected") return;
    const sync = drive.data.google.folderSyncs.find((s) => s.parentId === googleFolderId);
    const fresh = sync && Date.now() - new Date(sync.syncedAt).getTime() < 5 * 60 * 1000;
    if (fresh || folderRequestedFor.current === googleFolderId) return;
    folderRequestedFor.current = googleFolderId;
    folderSyncBaseline.current = sync?.syncedAt ?? null;
    setFolderLoadingId(googleFolderId);
    api.googleListFolder({ driveId: googleFolderId })
      .then((r) => { if (!r.ok) { setFolderLoadingId(null); setNotice(r.message); } })
      .catch((e: unknown) => { setFolderLoadingId(null); fail(e); });
  }, [source, googleFolderId, drive.data, fail]);
  useEffect(() => {
    if (!folderLoadingId) return;
    const poll = setInterval(invalidate, 4000);
    const stop = setTimeout(() => setFolderLoadingId(null), 90000);
    return () => { clearInterval(poll); clearTimeout(stop); };
  }, [folderLoadingId, invalidate]);
  useEffect(() => {
    if (!folderLoadingId || !drive.data) return;
    const sync = drive.data.google.folderSyncs.find((s) => s.parentId === folderLoadingId);
    if (sync && sync.syncedAt !== folderSyncBaseline.current) {
      setFolderLoadingId(null);
      if (sync.message) setNotice(sync.message);
    }
  }, [drive.data, folderLoadingId]);

  // 상위 폴더로 이동: '위로' 버튼과 Alt+↑가 함께 쓴다. 루트(또는 휴지통·
  // 즐겨찾기·최근 항목)에서는 아무 일도 일어나지 않는다.
  const canGoUp = source === "google"
    ? googleFolderId !== null
    : view === "drive" && folderId !== null;
  const goUp = useCallback(() => {
    if (source === "google") {
      if (googleFolderId === null) return;
      const parent = googleBreadcrumb[googleBreadcrumb.length - 2];
      folderRequestedFor.current = null;
      navigate({ source: "google", googleFolderId: parent ? parent.driveId : null });
    } else {
      if (view !== "drive" || folderId === null) return;
      const parent = breadcrumb[breadcrumb.length - 2];
      navigate({ view: "drive", folderId: parent ? parent.id : null });
    }
  }, [source, view, folderId, googleFolderId, breadcrumb, googleBreadcrumb, navigate]);

  const sortItems = useCallback((items: Item[]): Item[] => {
    const dir = sortDir;
    return [...items].sort((a, b) => {
      const aFolder = a.kind === "folder" ? 0 : 1;
      const bFolder = b.kind === "folder" ? 0 : 1;
      if (aFolder !== bFolder) return aFolder - bFolder;
      let cmp = 0;
      if (sortKey === "name") cmp = a.name.localeCompare(b.name, "ko", { numeric: true });
      else if (sortKey === "size") cmp = a.size - b.size;
      else if (sortKey === "type") cmp = a.kindLabel.localeCompare(b.kindLabel, "ko") || a.name.localeCompare(b.name, "ko");
      else cmp = a.modified.localeCompare(b.modified);
      return cmp * dir;
    });
  }, [sortKey, sortDir]);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    if (source === "google") {
      const all = google?.files ?? [];
      const folderIds = new Set(all.filter((f) => f.isFolder).map((f) => f.driveId));
      const list = all
        .filter((f) => {
          if (pendingGoogleIds.has(f.driveId)) return false;
          if (chip !== "all" && (f.isFolder || kindOfGoogle(f.mime) !== chip)) return false;
          if (q) return f.name.toLowerCase().includes(q);
          if (googleFolderId) return f.parents.includes(googleFolderId);
          // 루트: 부모가 없거나(공유받은 항목) 부모가 알려진 폴더가 아닌 항목
          return f.parents.length === 0 || f.parents.every((p) => !folderIds.has(p));
        })
        .map<Item>((f) => ({
          key: `google-${f.driveId}`, type: "google", name: f.name, size: f.size,
          modified: f.modifiedAt ?? "",
          kind: f.isFolder ? "folder" : kindOfGoogle(f.mime),
          kindLabel: extLabel(f.name, f.isFolder ? "folder" : kindOfGoogle(f.mime)),
          google: f,
        }));
      return sortItems(list);
    }
    const folderItems = folders
      .filter((f) => {
        if (view === "trash") return f.trashed && (!q || f.name.toLowerCase().includes(q));
        if (view !== "drive" || f.trashed) return false;
        if (chip !== "all") return false;
        if (q) return f.name.toLowerCase().includes(q);
        return f.parentId === folderId;
      })
      .map<Item>((f) => ({
        key: `folder-${f.id}`, type: "folder", name: f.name, size: 0,
        modified: f.updatedAt, kind: "folder", kindLabel: KIND_LABEL.folder ?? "폴더", folder: f,
      }));
    const fileItems = files
      .filter((f) => {
        if (view === "trash") { if (!f.trashed) return false; }
        else if (f.trashed) return false;
        if (view === "starred" && !f.starred) return false;
        if (view === "drive" && !q && f.folderId !== folderId) return false;
        if (chip !== "all" && f.kind !== chip && !(chip === "text" && f.kind === "memo")) return false;
        if (!q) return true;
        return f.name.toLowerCase().includes(q)
          || f.tags.some((t) => t.toLowerCase().includes(q))
          || f.description.toLowerCase().includes(q);
      })
      .map<Item>((f) => ({
        key: `file-${f.id}`, type: "file", name: f.name, size: f.size,
        modified: f.updatedAt, kind: f.kind, kindLabel: extLabel(f.name, f.kind), file: f,
      }));
    if (view === "recent") {
      return [...fileItems].sort((a, b) => b.modified.localeCompare(a.modified));
    }
    return sortItems([...folderItems, ...fileItems]);
  }, [source, google, folders, files, view, chip, query, folderId, googleFolderId, pendingGoogleIds, sortItems]);

  const selectedItems = useMemo(
    () => items.filter((it) => selected.has(it.key)), [items, selected]);
  const single = selectedItems.length === 1 ? selectedItems[0] : undefined;
  const selectedSize = selectedItems.reduce((s, it) => s + it.size, 0);
  const focusedIndex = items.findIndex((it) => it.key === focusedKey);
  const focusedItem = focusedIndex >= 0 ? items[focusedIndex] : undefined;
  // 로빙 탭인덱스: 항목 영역 전체가 Tab 정지 하나만 갖는다.
  const rovingKey = focusedItem?.key ?? items[0]?.key;

  // 주소 표시줄 경로 해석. 구분자는 / 와 \ 모두 허용하고 앞뒤 공백과 중복
  // 구분자는 무시한다. 절대 경로(내 드라이브/…, Google Drive/…)뿐 아니라
  // 현재 폴더 기준 상대 경로, 브레드크럼 중간부터 시작하는 경로도 받아준다.
  // 구글은 현재 탐색 중인 폴더 경로(브레드크럼)를 기준으로 해석한다.
  type AddressWalk<Id> = { id: Id } | { missing: string; unloaded?: boolean };
  const matchChildFolder = <T extends { name: string }>(children: T[], segment: string): T | undefined =>
    children.find((c) => c.name === segment)
    ?? children.find((c) => c.name.toLowerCase() === segment.toLowerCase());

  const walkMusePath = (segments: string[], startId: number | null): AddressWalk<number | null> => {
    let cur = startId;
    for (const segment of segments) {
      const child = matchChildFolder(folders.filter((f) => !f.trashed && f.parentId === cur), segment);
      if (child) { cur = child.id; continue; }
      if (segment === ".") continue;
      if (segment === "..") {
        cur = cur == null ? null : folders.find((f) => f.id === cur)?.parentId ?? null;
        continue;
      }
      return { missing: segment };
    }
    return { id: cur };
  };

  const walkGooglePath = (segments: string[], startId: string | null): AddressWalk<string | null> => {
    const all = google?.files ?? [];
    const folderIds = new Set(all.filter((f) => f.isFolder).map((f) => f.driveId));
    let cur = startId;
    for (const segment of segments) {
      const children = all.filter((f) => f.isFolder && !pendingGoogleIds.has(f.driveId)
        && (cur ? f.parents.includes(cur)
          : f.parents.length === 0 || f.parents.every((p) => !folderIds.has(p))));
      const child = matchChildFolder(children, segment);
      if (child) { cur = child.driveId; continue; }
      if (segment === ".") continue;
      if (segment === "..") {
        const curFolder = cur ? all.find((f) => f.driveId === cur) : undefined;
        cur = curFolder?.parents.find((p) => folderIds.has(p)) ?? null;
        continue;
      }
      // 하위 목록을 아직 불러오지 않은 폴더에서는 없는 폴더로 단정하지 않는다.
      const unloaded = cur != null
        && !(google?.folderSyncs ?? []).some((s) => s.parentId === cur);
      return { missing: segment, unloaded };
    }
    return { id: cur };
  };

  const resolveAddress = (segments: string[]): { target: NavEntry } | { error: string } => {
    const first = segments[0] ?? "";
    const firstLower = first.toLowerCase();
    const isAlias = (aliases: string[]) => aliases.some((a) => a.toLowerCase() === firstLower);
    const museTarget = (id: number | null): NavEntry => ({
      source: "muse", view: "drive", folderId: id, googleFolderId: null,
    });
    const googleTarget = (id: string | null): NavEntry => ({
      source: "google", view: "drive", folderId: null, googleFolderId: id,
    });
    const missingError = (r: { missing: string; unloaded?: boolean }): string => (r.unloaded
      ? `폴더 목록을 아직 불러오지 않아 "${r.missing}" 폴더를 확인할 수 없습니다. 상위 폴더를 열어 불러온 뒤 다시 시도해 주세요.`
      : `"${r.missing}" 폴더를 찾을 수 없습니다. 경로를 확인해 주세요.`);

    // 다른 드라이브의 루트로 시작하면 그 드라이브로 건너간다.
    if (source === "muse" && isAlias(["Google Drive", "구글 드라이브"])) {
      const r = walkGooglePath(segments.slice(1), null);
      return "id" in r ? { target: googleTarget(r.id) } : { error: missingError(r) };
    }
    if (source === "google" && isAlias(["Muse Drive", "Muse 드라이브"])) {
      const r = walkMusePath(segments.slice(1), null);
      return "id" in r ? { target: museTarget(r.id) } : { error: missingError(r) };
    }

    if (source === "google") {
      const attempts: AddressWalk<string | null>[] = [];
      if (isAlias(["Google Drive", "구글 드라이브", "내 드라이브"])) {
        attempts.push(walkGooglePath(segments.slice(1), null));
      }
      googleBreadcrumb.forEach((f) => {
        if (f.name.toLowerCase() === firstLower) {
          attempts.push(walkGooglePath(segments.slice(1), f.driveId));
        }
      });
      attempts.push(walkGooglePath(segments, googleFolderId));
      if (googleFolderId != null) attempts.push(walkGooglePath(segments, null));
      for (const r of attempts) if ("id" in r) return { target: googleTarget(r.id) };
      const failure = attempts[0];
      return { error: failure && "missing" in failure ? missingError(failure) : "경로를 찾을 수 없습니다." };
    }

    const viewAlias = (Object.entries({
      "휴지통": "trash", "즐겨찾기": "starred", "최근 항목": "recent",
    }) as [string, View][]).find(([label]) => label === first)?.[1];
    if (viewAlias && segments.length === 1) {
      return { target: { source: "muse", view: viewAlias, folderId: null, googleFolderId: null } };
    }
    const attempts: AddressWalk<number | null>[] = [];
    if (isAlias(["내 드라이브", "Muse Drive", "Muse 드라이브"])) {
      attempts.push(walkMusePath(segments.slice(1), null));
    }
    if (view === "drive") {
      breadcrumb.forEach((f) => {
        if (f.name.toLowerCase() === firstLower) {
          attempts.push(walkMusePath(segments.slice(1), f.id));
        }
      });
      attempts.push(walkMusePath(segments, folderId));
    }
    if (view !== "drive" || folderId != null) attempts.push(walkMusePath(segments, null));
    for (const r of attempts) if ("id" in r) return { target: museTarget(r.id) };
    if (viewAlias) return { error: `"${first}" 안으로는 경로로 이동할 수 없습니다.` };
    const failure = attempts[0];
    return { error: failure && "missing" in failure ? missingError(failure) : "경로를 찾을 수 없습니다." };
  };

  const cancelAddressEdit = (refocusItem: boolean) => {
    setAddressEditing(false);
    setAddressError("");
    if (refocusItem && rovingKey) {
      setKbFocus(true);
      focusItemElement(rovingKey);
    }
  };

  const commitAddressEdit = () => {
    const segments = addressValue.split(/[/\\]+/).map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) {
      setAddressError("경로를 입력해 주세요.");
      addressInput.current?.focus();
      return;
    }
    const result = resolveAddress(segments);
    if ("error" in result) {
      // 이동하지 않고 편집 상태로 남아 오류를 보여준다.
      setAddressError(result.error);
      addressInput.current?.focus();
      addressInput.current?.select();
      return;
    }
    setAddressEditing(false);
    setAddressError("");
    const t = result.target;
    if (t.source === source && t.view === view && t.folderId === folderId
      && t.googleFolderId === googleFolderId) return;
    if (t.source === "google") folderRequestedFor.current = null;
    navigate(t);
  };

  const focusItemElement = useCallback((key: string) => {
    requestAnimationFrame(() => {
      contentRef.current?.querySelectorAll<HTMLElement>("[data-item-key]").forEach((el) => {
        if (el.dataset.itemKey === key) {
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
    });
  }, []);

  const itemElement = useCallback((key: string): HTMLElement | null => {
    let found: HTMLElement | null = null;
    contentRef.current?.querySelectorAll<HTMLElement>("[data-item-key]").forEach((el) => {
      if (el.dataset.itemKey === key) found = el;
    });
    return found;
  }, []);

  // 메뉴 닫기 공통 처리: 어떤 이유로 닫혀도 파일 선택은 건드리지 않고,
  // 포커스를 메뉴를 열기 전 위치(파일 항목/메뉴 버튼)로 되돌린다.
  // 실행 뒤 복귀 대상이 사라졌거나 모달이 열리지 않았으면 포커스가
  // body로 떨어지지 않게 현재 항목으로 이어준다.
  const closeAllMenus = useCallback((reason: MenuCloseReason, viaKeyboard = false) => {
    setContextMenu(null);
    setNewMenuOpen(false);
    setMoreMenuOpen(false);
    if (reason === "action") menuActionAtRef.current = Date.now();
    if (viaKeyboard || reason === "escape" || reason === "tab") setKbFocus(true);
    const target = menuReturnRef.current;
    if (target && document.contains(target)) {
      target.focus({ preventScroll: true });
    } else {
      const key = focusedKey ?? rovingKey;
      const el = (key ? itemElement(key) : null) ?? contentRef.current;
      el?.focus({ preventScroll: true });
    }
    if (reason === "action") {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body || modalOpenRef.current) return;
        const key = focusedKey ?? rovingKey;
        const el = (key ? itemElement(key) : null) ?? contentRef.current;
        el?.focus({ preventScroll: true });
      });
    }
  }, [focusedKey, rovingKey, itemElement]);

  const activateMenuEntry = useCallback((entry: MenuEntry, viaKeyboard: boolean) => {
    closeAllMenus("action", viaKeyboard);
    entry.onClick();
  }, [closeAllMenus]);

  const openContextMenuAt = useCallback((
    x: number, y: number, item: Item | null,
    returnEl: HTMLElement | null, viaKeyboard: boolean,
  ) => {
    menuReturnRef.current = returnEl;
    if (viaKeyboard) {
      // Shift+F10/Menu 키 뒤에 따라오는 contextmenu 이벤트가 메뉴를
      // 바로 닫거나 다시 열지 않게 시각을 남긴다.
      keyboardMenuAtRef.current = Date.now();
      setKbFocus(true);
    }
    setNewMenuOpen(false);
    setMoreMenuOpen(false);
    setMenuInitial("first");
    setContextMenu({ x, y, item });
  }, []);

  // Shift+F10 / Menu 키: 현재 포커스된 파일 항목의 상황 메뉴를 그 항목
  // 위치에 연다. 포커스 항목이 없으면 선택 항목, 그것도 없으면 첫 항목을
  // 선택해 열고, 빈 폴더면 빈 공간 메뉴를 항목 영역 왼쪽 위에 연다.
  const openKeyboardContextMenu = () => {
    const target = focusedItem ?? single ?? items[0];
    if (!target) {
      const rect = contentRef.current?.getBoundingClientRect();
      openContextMenuAt(
        rect ? rect.left + 16 : 16, rect ? rect.top + 16 : 16,
        null, contentRef.current, true);
      return;
    }
    const idx = items.findIndex((it) => it.key === target.key);
    setFocusedKey(target.key);
    if (idx >= 0) lastFocusIndexRef.current = idx;
    if (!selected.has(target.key)) {
      setSelected(new Set([target.key]));
      anchorRef.current = target.key;
    }
    const el = itemElement(target.key);
    const rect = el?.getBoundingClientRect();
    openContextMenuAt(
      rect ? rect.left + 16 : 16, rect ? rect.bottom - 4 : 16,
      target, el, true);
  };

  const toggleToolbarMenu = (
    which: "new" | "more", btn: HTMLElement, initial: "first" | "last" = "first",
  ) => {
    const isOpen = which === "new" ? newMenuOpen : moreMenuOpen;
    if (isOpen) { closeAllMenus("outside"); return; }
    menuReturnRef.current = btn;
    setMenuInitial(initial);
    setContextMenu(null);
    setNewMenuOpen(which === "new");
    setMoreMenuOpen(which === "more");
  };

  // 그리드 열 수: 첫 행에 놓인 항목 수로 계산한다.
  const gridColumns = useCallback((): number => {
    const els = contentRef.current?.querySelectorAll<HTMLElement>("[data-item-key]");
    const first = els?.[0];
    if (!els || !first) return 1;
    let n = 0;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el && Math.abs(el.offsetTop - first.offsetTop) <= 2) n++;
      else break;
    }
    return Math.max(1, n);
  }, []);

  const pageStep = useCallback((): number => {
    const container = contentRef.current;
    const el = container?.querySelector<HTMLElement>("[data-item-key]");
    if (!container || !el) return 10;
    const rows = Math.max(1, Math.floor(container.clientHeight / Math.max(1, el.offsetHeight)));
    return rows * (layout === "grid" ? gridColumns() : 1);
  }, [layout, gridColumns]);

  // 키보드 포커스 이동. select: 선택이 포커스를 따라감, extend: 앵커 기준
  // 범위 확장, focusOnly: 선택을 바꾸지 않고 포커스만 이동(Ctrl+방향키).
  const moveFocusTo = useCallback((index: number, mode: "select" | "extend" | "focusOnly") => {
    if (items.length === 0) return;
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const item = items[clamped];
    if (!item) return;
    setKbFocus(true);
    setFocusedKey(item.key);
    lastFocusIndexRef.current = clamped;
    if (mode === "select") {
      setSelected(new Set([item.key]));
      anchorRef.current = item.key;
    } else if (mode === "extend") {
      let anchorIdx = items.findIndex((it) => it.key === anchorRef.current);
      if (anchorIdx < 0) {
        anchorIdx = focusedIndex >= 0 ? focusedIndex : clamped;
        anchorRef.current = items[anchorIdx]?.key ?? item.key;
      }
      const [lo, hi] = [Math.min(anchorIdx, clamped), Math.max(anchorIdx, clamped)];
      setSelected(new Set(items.slice(lo, hi + 1).map((it) => it.key)));
    }
    focusItemElement(item.key);
  }, [items, focusedIndex, focusItemElement]);

  // 포커스 항목이 목록에서 사라지면(삭제·이동·필터) 같은 위치의 항목으로
  // 포커스를 넘긴다. 키보드로 조작 중이고 포커스가 풀린 상태(body)일 때만
  // 실제 DOM 포커스와 선택까지 이어받아 탐색기처럼 다음 항목이 선택된다.
  useEffect(() => {
    if (items.length === 0) {
      if (focusedKey !== null) setFocusedKey(null);
      return;
    }
    if (focusedIndex >= 0) {
      lastFocusIndexRef.current = focusedIndex;
      return;
    }
    const idx = Math.min(lastFocusIndexRef.current, items.length - 1);
    const item = items[idx];
    if (!item) return;
    setFocusedKey(item.key);
    // 메뉴에서 삭제·이동을 실행한 직후에도(마우스 실행 포함) 포커스가
    // body로 떨어지지 않게 같은 위치의 다음 항목으로 이어준다.
    const menuActionRecent = Date.now() - menuActionAtRef.current < 4000;
    if ((kbFocus || menuActionRecent) && document.activeElement === document.body) {
      setSelected(new Set([item.key]));
      anchorRef.current = item.key;
      focusItemElement(item.key);
    }
  }, [items, focusedKey, focusedIndex, kbFocus, focusItemElement]);

  const itemByKey = useCallback((key: string): Item | undefined => {
    const fileMatch = /^file-(\d+)$/.exec(key);
    if (fileMatch) {
      const f = files.find((x) => x.id === Number(fileMatch[1]));
      if (f) return {
        key, type: "file", name: f.name, size: f.size, modified: f.updatedAt,
        kind: f.kind, kindLabel: extLabel(f.name, f.kind), file: f,
      };
    }
    const folderMatch = /^folder-(\d+)$/.exec(key);
    if (folderMatch) {
      const f = folders.find((x) => x.id === Number(folderMatch[1]));
      if (f) return {
        key, type: "folder", name: f.name, size: 0, modified: f.updatedAt,
        kind: "folder", kindLabel: KIND_LABEL.folder ?? "폴더", folder: f,
      };
    }
    return undefined;
  }, [files, folders]);

  const openItem = useCallback((item: Item) => {
    if (item.type === "folder" && item.folder) {
      if (view === "trash") return;
      navigate({ view: "drive", folderId: item.folder.id });
    } else if (item.type === "file" && item.file) {
      if (view === "trash") return;
      setPreview(item.file);
    } else if (item.type === "google" && item.google) {
      if (item.google.isFolder) {
        folderRequestedFor.current = null;
        navigate({ source: "google", googleFolderId: item.google.driveId });
      } else {
        setGooglePreview(item.google);
      }
    }
  }, [navigate, view]);

  // 미리보기 이전/다음: 현재 목록 순서에서 미리볼 수 있는 파일만 오간다.
  // 이동하면 선택·포커스도 그 항목을 따라가 닫은 뒤 그 자리에서 이어진다.
  const musePreviewItems = items.filter((it) => it.type === "file" && it.file);
  const previewIndex = preview
    ? musePreviewItems.findIndex((it) => it.file?.id === preview.id) : -1;
  const googlePreviewItems = items.filter(
    (it) => it.type === "google" && it.google && !it.google.isFolder);
  const googlePreviewIndex = googlePreview
    ? googlePreviewItems.findIndex((it) => it.google?.driveId === googlePreview.driveId) : -1;
  const selectPreviewItem = useCallback((item: Item) => {
    setSelected(new Set([item.key]));
    setFocusedKey(item.key);
    anchorRef.current = item.key;
    const idx = items.findIndex((it) => it.key === item.key);
    if (idx >= 0) lastFocusIndexRef.current = idx;
  }, [items]);
  const stepPreview = useCallback((delta: number) => {
    const target = musePreviewItems[previewIndex + delta];
    if (!target?.file) return;
    setPreview(target.file);
    selectPreviewItem(target);
  }, [musePreviewItems, previewIndex, selectPreviewItem]);
  const stepGooglePreview = useCallback((delta: number) => {
    const target = googlePreviewItems[googlePreviewIndex + delta];
    if (!target?.google) return;
    setGooglePreview(target.google);
    selectPreviewItem(target);
  }, [googlePreviewItems, googlePreviewIndex, selectPreviewItem]);
  // 미리보기를 닫으면 포커스를 그 항목으로 되돌린다(Esc면 포커스 링도 표시).
  const closePreview = useCallback((fromKeyboard = false) => {
    const key = preview ? `file-${preview.id}` : null;
    setPreview(null);
    if (key) {
      if (fromKeyboard) setKbFocus(true);
      focusItemElement(key);
    }
  }, [preview, focusItemElement]);
  const closeGooglePreview = useCallback((fromKeyboard = false) => {
    const key = googlePreview ? `google-${googlePreview.driveId}` : null;
    setGooglePreview(null);
    if (key) {
      if (fromKeyboard) setKbFocus(true);
      focusItemElement(key);
    }
  }, [googlePreview, focusItemElement]);

  const handleItemClick = (e: ReactMouseEvent, item: Item, index: number) => {
    if (renaming === item.key) return;
    setFocusedKey(item.key);
    lastFocusIndexRef.current = index;
    if (e.ctrlKey || e.metaKey) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
        return next;
      });
      anchorRef.current = item.key;
    } else if (e.shiftKey && anchorRef.current != null) {
      const anchorIdx = items.findIndex((it) => it.key === anchorRef.current);
      if (anchorIdx >= 0) {
        const [lo, hi] = [Math.min(anchorIdx, index), Math.max(anchorIdx, index)];
        setSelected(new Set(items.slice(lo, hi + 1).map((it) => it.key)));
      } else {
        setSelected(new Set([item.key]));
        anchorRef.current = item.key;
      }
    } else {
      setSelected(new Set([item.key]));
      anchorRef.current = item.key;
      if (isCoarsePointer()) openItem(item);
    }
  };

  const toggleSelect = (item: Item, index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
      return next;
    });
    anchorRef.current = item.key;
    setFocusedKey(item.key);
    lastFocusIndexRef.current = index;
    focusItemElement(item.key);
  };

  // 성공한 항목 목록을 돌려준다. 실행 취소 기록이 필요한 호출자는
  // showNotice=false로 두고, 스택에 기록한 뒤 실행취소 버튼 토스트를 띄운다.
  async function runBulk(
    label: string, targets: Item[], fn: (it: Item) => Promise<unknown>,
    showNotice = true,
  ): Promise<Item[]> {
    const succeeded: Item[] = [];
    for (const it of targets) {
      try { await fn(it); succeeded.push(it); } catch (e) { fail(e); }
    }
    invalidate();
    clearSelection();
    if (showNotice && succeeded.length > 0) {
      setNotice(`${label} ${succeeded.length}개 항목`);
    }
    return succeeded;
  }

  async function googleDelete(targets: Item[], permanent: boolean) {
    const googleTargets = targets.filter((it) => it.google);
    if (googleTargets.length === 0 || googleSyncing) return;
    const ids = googleTargets.map((it) => it.google?.driveId).filter((x): x is string => x != null);
    syncBaseline.current = drive.data?.google.syncedAt ?? null;
    pendingGoogleOp.current = permanent ? "permanent" : "trash";
    setPendingGoogleIds(new Set(ids));
    setGoogleSyncing(true);
    clearSelection();
    setNotice(permanent
      ? "구글 드라이브에서 영구 삭제하는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요."
      : "구글 드라이브 휴지통으로 보내는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요.");
    try {
      const r = await api.googleDeleteFiles({ driveIds: ids, permanent });
      if (!r.ok) {
        pendingGoogleOp.current = null;
        setPendingGoogleIds(new Set());
        setGoogleSyncing(false);
        setNotice(r.message);
      }
    } catch (e) {
      pendingGoogleOp.current = null;
      setPendingGoogleIds(new Set());
      setGoogleSyncing(false);
      fail(e);
    }
  }

  // 구글 이름 바꾸기·이동도 삭제와 같은 패턴: 승인 카드 + 폴링으로 결과를
  // 기다리고, 서버가 스냅샷에 낙관적으로 반영한 변경을 바로 보여준다.
  async function googleOp(
    op: string, noticeText: string,
    run: () => Promise<{ ok: boolean; message: string }>,
  ): Promise<boolean> {
    if (googleSyncing) {
      setNotice("구글 드라이브 작업을 처리하는 중입니다. 끝나면 다시 시도해 주세요.");
      return false;
    }
    syncBaseline.current = drive.data?.google.syncedAt ?? null;
    pendingGoogleOp.current = op;
    setGoogleSyncing(true);
    setNotice(noticeText);
    try {
      const r = await run();
      invalidate();
      if (!r.ok) {
        pendingGoogleOp.current = null;
        setGoogleSyncing(false);
        setNotice(r.message);
        return false;
      }
      return true;
    } catch (e) {
      pendingGoogleOp.current = null;
      setGoogleSyncing(false);
      invalidate();
      fail(e);
      return false;
    }
  }

  const googleRename = (item: Item, name: string) => {
    if (!item.google) return Promise.resolve(false);
    const driveId = item.google.driveId;
    return googleOp("rename",
      "구글 드라이브에서 이름을 바꾸는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요.",
      () => api.googleRenameFile({ driveId, name }));
  };

  const googleMove = async (targets: Item[], targetParentDriveId: string | null): Promise<boolean> => {
    const ids = targets.map((it) => it.google?.driveId).filter((x): x is string => x != null);
    if (ids.length === 0) return false;
    if (targetParentDriveId && ids.includes(targetParentDriveId)) {
      setNotice("폴더를 자기 자신 안으로 옮길 수 없습니다.");
      return false;
    }
    const ok = await googleOp("move",
      "구글 드라이브에서 이동하는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요.",
      () => api.googleMoveFiles({ driveIds: ids, targetParentDriveId }));
    if (ok) clearSelection();
    return ok;
  };

  // 삭제 직전 스냅샷: 대상 폴더의 서브트리 전체(하위 폴더·그 안의 파일)와
  // 대상 파일의 원래 부모·휴지통 여부를 기록해, 실행 취소 때 원래 위치와
  // 내용(삭제 전부터 휴지통이던 하위 항목 포함)을 정확히 되돌린다.
  const trashSnapshotFor = (targets: Item[]) => {
    const folderEntries = new Map<number, { id: number; parentId: number | null; trashed: boolean }>();
    const fileEntries = new Map<number, { id: number; folderId: number | null; trashed: boolean }>();
    for (const it of targets) {
      if (it.folder) {
        const subtree = [it.folder.id];
        for (let i = 0; i < subtree.length; i++) {
          for (const f of folders) {
            if (f.parentId === subtree[i] && !subtree.includes(f.id)) subtree.push(f.id);
          }
        }
        for (const id of subtree) {
          const f = folders.find((x) => x.id === id);
          if (f && !folderEntries.has(id)) {
            folderEntries.set(id, { id, parentId: f.parentId, trashed: f.trashed });
          }
        }
        for (const f of files) {
          if (f.folderId != null && subtree.includes(f.folderId) && !fileEntries.has(f.id)) {
            fileEntries.set(f.id, { id: f.id, folderId: f.folderId, trashed: f.trashed });
          }
        }
      } else if (it.file && !fileEntries.has(it.file.id)) {
        fileEntries.set(it.file.id, {
          id: it.file.id, folderId: it.file.folderId, trashed: it.file.trashed,
        });
      }
    }
    return { folders: [...folderEntries.values()], files: [...fileEntries.values()] };
  };

  const trashItems = async (targets: Item[]) => {
    const museTargets = targets.filter((it) => it.type !== "google");
    if (museTargets.length > 0) {
      const snapshot = trashSnapshotFor(museTargets);
      const succeeded = await runBulk("휴지통으로 보냈습니다:", museTargets, async (it) => {
        if (it.file) await api.trashFile({ id: it.file.id });
        else if (it.folder) await api.trashFolder({ id: it.folder.id });
      }, false);
      if (succeeded.length > 0) {
        // 성공한 대상의 스냅샷만 기록한다(실패한 대상은 건드리지 않음).
        const okSnapshot = succeeded.length === museTargets.length
          ? snapshot : trashSnapshotFor(succeeded);
        pushUndo({
          kind: "trash",
          label: succeeded.length === 1
            ? `"${succeeded[0]?.name ?? ""}" 삭제`
            : `${succeeded.length}개 항목 삭제`,
          keys: succeeded.map((it) => it.key),
          folders: okSnapshot.folders,
          files: okSnapshot.files,
        });
        setNotice(`휴지통으로 보냈습니다: ${succeeded.length}개 항목`, true);
      }
    }
    await googleDelete(targets, false);
  };
  const restoreItems = (targets: Item[]) => runBulk("복원했습니다:", targets, async (it) => {
    if (it.file) await api.restoreFile({ id: it.file.id });
    else if (it.folder) await api.restoreFolder({ id: it.folder.id });
  });
  const deleteItems = async (targets: Item[]) => {
    const museTargets = targets.filter((it) => it.type !== "google");
    if (museTargets.length > 0) {
      await runBulk("영구 삭제했습니다:", museTargets, async (it) => {
        if (it.file) await api.deleteFileForever({ id: it.file.id });
        else if (it.folder) await api.deleteFolderForever({ id: it.folder.id });
      });
    }
    await googleDelete(targets, true);
  };
  const starItems = async (targets: Item[]) => {
    const filesOnly = targets.filter((it) => it.file);
    const target = filesOnly.some((it) => !it.file?.starred);
    const changing = filesOnly.filter((it) => it.file?.starred !== target);
    const label = target ? "즐겨찾기에 추가했습니다:" : "즐겨찾기를 해제했습니다:";
    const succeeded = await runBulk(label, changing,
      async (it) => { if (it.file) await api.setStarred({ id: it.file.id, starred: target }); },
      false);
    if (succeeded.length > 0) {
      pushUndo({
        kind: "star",
        label: target ? "즐겨찾기 추가" : "즐겨찾기 해제",
        stars: succeeded
          .filter((it) => it.file)
          .map((it) => ({ id: it.file?.id ?? 0, starred: !target, key: it.key })),
      });
      setNotice(`${label} ${succeeded.length}개 항목`, true);
    }
  };

  function downloadFile(f: DriveFile) {
    if (!f.url) { setNotice("다운로드 링크를 만들지 못했습니다."); return; }
    const a = document.createElement("a");
    a.href = f.url;
    a.download = f.name;
    a.target = "_blank";
    a.rel = "noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  async function downloadItems(targets: Item[]) {
    const list = targets.filter((it) => it.file);
    for (const it of list) {
      if (it.file) downloadFile(it.file);
      await new Promise((r) => setTimeout(r, 350));
    }
    if (list.length > 0) setNotice(`다운로드를 시작했습니다: ${list.length}개 파일`);
  }

  const copyToClipboard = (mode: "cut" | "copy", targets: Item[]) => {
    const usable = targets.filter((it) => it.type !== "google"
      && !it.file?.trashed && !it.folder?.trashed);
    if (usable.length === 0) {
      if (targets.some((it) => it.file?.trashed || it.folder?.trashed)) {
        setNotice("휴지통 항목은 복사할 수 없습니다. 먼저 복원해 주세요.");
      }
      return;
    }
    const keys = usable.map((it) => it.key);
    setClipboard({ mode, keys });
    setNotice(mode === "cut"
      ? `${keys.length}개 항목을 잘라냈습니다. 붙여넣을 폴더에서 Ctrl+V를 누르세요.`
      : `${keys.length}개 항목을 복사했습니다. 붙여넣을 폴더에서 Ctrl+V를 누르세요.`);
  };

  // 폴더 서브트리의 파일 총량(휴지통 제외)과 목적지가 자기 자신/하위인지 계산.
  const subtreeBytes = (rootFolderId: number): number => {
    let total = 0;
    const stack = [rootFolderId];
    const seen = new Set<number>();
    while (stack.length > 0) {
      const id = stack.pop();
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      for (const f of files) if (f.folderId === id && !f.trashed) total += f.size;
      for (const sub of folders) if (sub.parentId === id && !sub.trashed) stack.push(sub.id);
    }
    return total;
  };
  const isSelfOrDescendant = (candidateId: number | null, rootId: number): boolean => {
    let cur = folders.find((f) => f.id === candidateId);
    const seen = new Set<number>();
    while (cur && !seen.has(cur.id)) {
      if (cur.id === rootId) return true;
      seen.add(cur.id);
      cur = folders.find((f) => f.id === cur?.parentId);
    }
    return false;
  };

  // 이동 한 단위(드래그·잘라내기 붙여넣기)를 실행 취소 스택에 기록한다.
  // 이미 목적지에 있는 항목은 옮기지 않으므로 기록에서도 제외한다.
  async function moveItemsRecorded(targets: Item[], targetFolderId: number | null) {
    const movable = targets.filter((it) => it.type !== "google"
      && (it.file ? it.file.folderId : it.folder?.parentId ?? null) !== targetFolderId);
    if (movable.length === 0) {
      if (targets.length > 0) setNotice("이미 그 폴더에 있습니다.");
      return;
    }
    const succeeded = await runBulk("이동했습니다:", movable, async (it) => {
      if (it.file) await api.moveFile({ id: it.file.id, folderId: targetFolderId });
      else if (it.folder) await api.moveFolder({ id: it.folder.id, parentId: targetFolderId });
    }, false);
    if (succeeded.length > 0) {
      pushUndo({
        kind: "move",
        label: succeeded.length === 1
          ? `"${succeeded[0]?.name ?? ""}" 이동`
          : `${succeeded.length}개 항목 이동`,
        moves: succeeded.map((it) => ({
          type: it.file ? "file" as const : "folder" as const,
          id: it.file?.id ?? it.folder?.id ?? 0,
          from: it.file ? it.file.folderId : it.folder?.parentId ?? null,
          key: it.key,
        })),
      });
      setNotice(`이동했습니다: ${succeeded.length}개 항목`, true);
    }
  }

  async function paste() {
    if (!clipboard || source !== "muse" || view !== "drive") return;
    if (copyingRef.current) {
      setNotice("복사 중입니다. 끝나면 다시 붙여넣어 주세요.");
      return;
    }
    const targets = clipboard.keys
      .map(itemByKey)
      .filter((it): it is Item => it != null);
    if (targets.length === 0) {
      setClipboard(null);
      setNotice("붙여넣을 항목을 찾을 수 없습니다. 다시 복사해 주세요.");
      return;
    }
    if (clipboard.mode === "cut") {
      await moveItemsRecorded(targets, folderId);
      setClipboard(null);
      return;
    }

    // 복사: 자기 자신·하위 폴더 안으로의 폴더 복사는 건너뛰고 이유를 알린다.
    const destFolderId = folderId;
    const blocked = targets.filter((it) =>
      it.folder != null && isSelfOrDescendant(destFolderId, it.folder.id));
    const runnable = targets.filter((it) => !blocked.includes(it));
    const failures: string[] = blocked.map((it) =>
      `"${it.name}" 폴더를 자기 자신이나 하위 폴더 안으로 복사할 수 없습니다.`);
    if (runnable.length === 0) {
      setNotice(failures[0] ?? "복사할 항목이 없습니다.");
      return;
    }

    // 쿼터를 넘으면 시작하지 않고 중단 이유를 알린다(서버도 항목별로 다시 검사).
    const neededBytes = runnable.reduce((s, it) => s
      + (it.folder ? subtreeBytes(it.folder.id) : it.file?.size ?? 0), 0);
    const usageBytes = data?.usageBytes ?? 0;
    const quotaBytes = data?.quotaBytes ?? 150 * 1024 * 1024 * 1024;
    if (usageBytes + neededBytes > quotaBytes) {
      setNotice(
        `저장 공간이 부족해 복사를 중단했습니다. 필요한 공간 ${fmtBytes(neededBytes)}, `
        + `남은 공간 ${fmtBytes(Math.max(0, quotaBytes - usageBytes))} `
        + `(150 GB 중 ${fmtBytes(usageBytes)} 사용 중).`);
      return;
    }

    copyingRef.current = true;
    let done = 0;
    let copiedFolders = 0;
    let copiedFiles = 0;
    let stopped = false;
    const createdKeys: string[] = [];
    const createdFileIds: number[] = [];
    const createdFolderIds: number[] = [];
    setCopyJob({
      total: runnable.length, done: 0, current: runnable[0]?.name ?? "",
      status: "copying", copiedFolders: 0, copiedFiles: 0, failures: [...failures],
    });
    try {
      for (const it of runnable) {
        setCopyJob((prev) => (prev ? { ...prev, current: it.name } : prev));
        try {
          const r = await api.copyItems({
            fileIds: it.file ? [it.file.id] : [],
            folderIds: it.folder ? [it.folder.id] : [],
            targetFolderId: destFolderId,
          });
          if (r.ok) {
            done++;
            copiedFolders += r.copiedFolders;
            copiedFiles += r.copiedFiles;
            for (const c of r.created) createdKeys.push(`${c.type}-${c.id}`);
            createdFileIds.push(...r.createdFileIds);
            createdFolderIds.push(...r.createdFolderIds);
          } else {
            failures.push(r.message);
            if (r.code === "quota") { stopped = true; break; }
          }
        } catch (e) {
          failures.push(e instanceof Error ? e.message : `"${it.name}" 복사에 실패했습니다.`);
        }
        setCopyJob((prev) => (prev ? {
          ...prev, done, copiedFolders, copiedFiles, failures: [...failures],
        } : prev));
      }
    } finally {
      copyingRef.current = false;
    }
    invalidate();
    if (createdKeys.length > 0
      && locationRef.current.source === "muse"
      && locationRef.current.view === "drive"
      && locationRef.current.folderId === destFolderId) {
      setSelected(new Set(createdKeys));
      anchorRef.current = createdKeys[0] ?? null;
      setFocusedKey(createdKeys[0] ?? null);
    }
    const hasFailure = failures.length > 0 || stopped;
    setCopyJob((prev) => (prev ? {
      ...prev, done, current: "", copiedFolders, copiedFiles,
      failures: [...failures], status: hasFailure && done === 0 ? "error" : "done",
    } : prev));
    if (done > 0) {
      pushUndo({
        kind: "copy",
        label: done === 1 ? "1개 항목 복사" : `${done}개 항목 복사`,
        fileIds: createdFileIds,
        folderIds: createdFolderIds,
      });
      const detail = copiedFolders > 0
        ? ` (폴더 ${copiedFolders}개, 파일 ${copiedFiles}개 포함)` : "";
      setNotice(hasFailure
        ? `복사했습니다: ${done}개 항목${detail}. 일부는 복사하지 못했습니다.`
        : `복사했습니다: ${done}개 항목${detail}`, true);
    } else if (failures.length > 0) {
      setNotice(failures[0] ?? "복사에 실패했습니다.");
    }
  }

  async function moveKeysTo(keys: string[], targetFolderId: number | null) {
    const targets = keys.map(itemByKey).filter((it): it is Item => it != null)
      .filter((it) => !(it.folder && it.folder.id === targetFolderId));
    if (targets.length === 0) return;
    await moveItemsRecorded(targets, targetFolderId);
  }

  // 구글 탭 업로드: 현재 보고 있는 구글 폴더(루트 포함)가 목적지다.
  // 제한 초과·처리 중·미연결 등 어떤 경우에도 조용히 무시하지 않고
  // 업로드 창에 실패 이유를 남긴다.
  async function handleGoogleUpload(arr: File[]) {
    const destFolder = googleFolderId
      ? google?.files.find((f) => f.driveId === googleFolderId)
      : undefined;
    const destLabel = destFolder ? `Google Drive · ${destFolder.name}` : "Google Drive 루트";
    const baseId = Date.now();
    type Entry = {
      id: number; name: string; status: "uploading" | "done" | "error";
      dest?: string; error?: string;
    };
    const entries: Entry[] = arr.map((f, i) => ({
      id: baseId + i, name: f.name, status: "uploading", dest: destLabel,
    }));
    const reject = (i: number, error: string) => {
      const entry = entries[i];
      if (entry) { entry.status = "error"; entry.error = error; }
    };
    if (googleSyncing || uploadInFlightRef.current) {
      entries.forEach((_, i) => reject(i, "구글 드라이브 작업을 처리하는 중이라 지금은 올릴 수 없습니다. 끝나면 다시 시도해 주세요."));
    } else if (!google || google.status !== "connected") {
      entries.forEach((_, i) => reject(i, "Google Drive가 연결되지 않아 올릴 수 없습니다. 먼저 연결해 주세요."));
    } else {
      let accepted = 0;
      let total = 0;
      arr.forEach((f, i) => {
        if (f.size === 0) reject(i, "빈 파일은 올릴 수 없습니다.");
        else if (f.size > MAX_FILE) {
          reject(i, `${fmtBytes(f.size)}로 파일당 최대 100 MB를 넘어 올릴 수 없습니다.`);
        } else if (accepted >= GOOGLE_UPLOAD_MAX_FILES) {
          reject(i, `한 번에 최대 ${GOOGLE_UPLOAD_MAX_FILES}개까지 올릴 수 있습니다. 나눠서 올려 주세요.`);
        } else if (total + f.size > GOOGLE_UPLOAD_MAX_TOTAL) {
          reject(i, "한 번에 합계 최대 200 MB까지 올릴 수 있습니다. 나눠서 올려 주세요.");
        } else if (google.quotaTotal != null && google.quotaUsed != null
          && google.quotaUsed + total + f.size > google.quotaTotal) {
          reject(i, `구글 드라이브 저장 공간이 부족합니다. 남은 공간은 ${fmtBytes(Math.max(0, google.quotaTotal - google.quotaUsed))}입니다.`);
        } else {
          accepted++;
          total += f.size;
        }
      });
    }
    setUploads((prev) => [...prev.filter((u) => u.status === "uploading"), ...entries]);
    const valid = arr.filter((_, i) => entries[i]?.status === "uploading");
    const validIds = entries.filter((e) => e.status === "uploading").map((e) => e.id);
    const firstError = entries.find((e) => e.status === "error")?.error;
    if (valid.length === 0) {
      if (firstError) setNotice(firstError);
      return;
    }
    pendingUploadIds.current = validIds;
    const markError = (error: string) => {
      pendingUploadIds.current = [];
      uploadInFlightRef.current = false;
      const ids = new Set(validIds);
      setUploads((prev) => prev.map((u) => (ids.has(u.id) && u.status === "uploading"
        ? { ...u, status: "error" as const, error }
        : u)));
    };
    // 인코딩이 오래 걸릴 수 있어, 시작 전에 동기화 가드부터 원자적으로 잡는다.
    uploadInFlightRef.current = true;
    syncBaseline.current = drive.data?.google.syncedAt ?? null;
    pendingGoogleOp.current = "upload";
    setGoogleSyncing(true);
    setNotice(`구글 드라이브 ${destFolder ? `"${destFolder.name}" 폴더` : "루트"}에 ${valid.length}개 파일을 올리는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요.`);
    const abort = (error: string) => {
      pendingGoogleOp.current = null;
      setGoogleSyncing(false);
      markError(error);
    };
    let payload: { name: string; mime: string; dataBase64: string }[];
    try {
      payload = await Promise.all(valid.map(async (f) => ({
        name: f.name,
        mime: f.type || "application/octet-stream",
        dataBase64: (await fileToBase64(f)).dataBase64,
      })));
    } catch {
      abort("파일을 읽지 못했습니다. 다시 시도해 주세요.");
      setNotice("파일을 읽지 못했습니다. 다시 시도해 주세요.");
      return;
    }
    try {
      const r = await api.googleUploadFiles({ parentDriveId: googleFolderId, files: payload });
      invalidate();
      if (!r.ok) {
        abort("업로드를 시작하지 못했습니다. 위 안내를 확인해 주세요.");
        setNotice(r.message);
      }
    } catch (e) {
      abort("업로드를 시작하지 못했습니다. 위 안내를 확인해 주세요.");
      invalidate();
      fail(e);
    }
  }

  async function handleUpload(list: FileList | File[]) {
    const arr = Array.from(list);
    if (arr.length === 0) return;
    if (source === "google") { await handleGoogleUpload(arr); return; }
    const queue = arr.map((f, i) => ({
      id: Date.now() + i, name: f.name, status: "uploading" as const,
    }));
    setUploads((prev) => [...prev.filter((u) => u.status === "uploading"), ...queue]);
    let done = 0;
    for (let i = 0; i < arr.length; i++) {
      const file = arr[i];
      const entry = queue[i];
      if (!file || !entry) continue;
      const setStatus = (status: "done" | "error") =>
        setUploads((prev) => prev.map((u) => (u.id === entry.id ? { ...u, status } : u)));
      if (file.size > MAX_FILE) {
        setStatus("error");
        setNotice(`"${file.name}"은(는) 100 MB를 넘어 올릴 수 없습니다.`);
        continue;
      }
      try {
        const { dataBase64 } = await fileToBase64(file);
        await api.uploadFile({
          name: file.name,
          mime: file.type || "application/octet-stream",
          folderId: view === "drive" ? folderId : null,
          dataBase64,
        });
        done++;
        setStatus("done");
      } catch (e) {
        setStatus("error");
        fail(e);
      }
    }
    invalidate();
    if (done > 0) setNotice(`파일 ${done}개를 올렸습니다.`);
  }

  async function commitRename(item: Item, name: string) {
    setRenaming(null);
    const trimmed = name.trim();
    if (!trimmed || trimmed === item.name) return;
    try {
      if (item.google) { await googleRename(item, trimmed); return; }
      if (item.file) await api.renameFile({ id: item.file.id, name: trimmed });
      else if (item.folder) await api.renameFolder({ id: item.folder.id, name: trimmed });
      else return;
      pushUndo({
        kind: "rename",
        label: `"${item.name}" 이름 바꾸기`,
        type: item.file ? "file" : "folder",
        itemId: item.file?.id ?? item.folder?.id ?? 0,
        from: item.name,
        key: item.key,
      });
      invalidate();
      setNotice(`이름을 바꿨습니다: ${trimmed}`, true);
    } catch (e) { fail(e); }
  }

  const emptyTrash = useMutation({
    mutationFn: () => api.emptyTrash({}),
    onSuccess: () => { invalidate(); clearSelection(); setNotice("휴지통을 비웠습니다."); },
    onError: fail,
  });

  // 실행 취소 후 되돌아온 항목이 목록에 다시 나타나면 선택해 보여준다.
  const pendingSelectRef = useRef<{ keys: string[]; expires: number } | null>(null);
  useEffect(() => {
    const pending = pendingSelectRef.current;
    if (!pending) return;
    if (Date.now() > pending.expires) { pendingSelectRef.current = null; return; }
    const present = pending.keys.filter((k) => items.some((it) => it.key === k));
    if (present.length === 0) return;
    pendingSelectRef.current = null;
    setSelected(new Set(present));
    anchorRef.current = present[0] ?? null;
    setFocusedKey(present[0] ?? null);
  }, [items]);

  // 실행 취소 한 단계. 항목이 이미 사라진 경우(영구 삭제 등)는 그 항목을
  // 건너뛰고 스택에서는 빼서, 다음 Ctrl+Z가 이전 작업으로 이어지게 한다.
  // 통신 오류로 전체가 실패하면 스택에 남겨 다시 시도할 수 있게 한다.
  const performUndo = async () => {
    if (undoingRef.current) return;
    const entry = undoStack[undoStack.length - 1];
    if (!entry) {
      setNotice("실행 취소할 작업이 없습니다.");
      return;
    }
    if (copyingRef.current) {
      setNotice("복사 중에는 실행 취소할 수 없습니다. 끝나면 다시 시도해 주세요.");
      return;
    }
    undoingRef.current = true;
    try {
      let done = 0;
      let failed = 0;
      let detail = "";
      let selectKeys: string[] = [];
      if (entry.kind === "trash") {
        const r = await api.undoTrashItems({ folders: entry.folders, files: entry.files });
        done = r.restored;
        failed = r.skipped;
        selectKeys = entry.keys;
      } else if (entry.kind === "move") {
        for (const m of entry.moves) {
          try {
            if (m.type === "file") await api.moveFile({ id: m.id, folderId: m.from });
            else await api.moveFolder({ id: m.id, parentId: m.from });
            done++;
          } catch { failed++; }
        }
        selectKeys = entry.moves.map((m) => m.key);
      } else if (entry.kind === "rename") {
        try {
          if (entry.type === "file") await api.renameFile({ id: entry.itemId, name: entry.from });
          else await api.renameFolder({ id: entry.itemId, name: entry.from });
          done = 1;
        } catch { failed = 1; }
        selectKeys = [entry.key];
      } else if (entry.kind === "copy") {
        const r = await api.removeCopiedItems({
          fileIds: entry.fileIds, folderIds: entry.folderIds,
        });
        done = r.removedFiles + r.removedFolders;
        if (r.keptFolders > 0) {
          detail = ` 복사본 폴더 ${r.keptFolders}개는 그 안에 새로 넣은 항목이 있어 남겼습니다.`;
        }
        clearSelection();
      } else {
        for (const s of entry.stars) {
          try {
            await api.setStarred({ id: s.id, starred: s.starred });
            done++;
          } catch { failed++; }
        }
        selectKeys = entry.stars.map((s) => s.key);
      }
      setUndoStack((prev) => prev.filter((e) => e.id !== entry.id));
      invalidate();
      if (done > 0 && selectKeys.length > 0) {
        pendingSelectRef.current = { keys: selectKeys, expires: Date.now() + 4000 };
      }
      if (done > 0) {
        setNotice(failed > 0 && entry.kind !== "trash"
          ? `실행 취소했습니다: ${entry.label}. 일부 항목은 되돌리지 못했습니다.${detail}`
          : `실행 취소했습니다: ${entry.label}.${detail}`);
      } else {
        setNotice(`되돌릴 수 있는 항목이 없어 건너뛰었습니다: ${entry.label}.${detail}`);
      }
    } catch (e) {
      fail(e);
    } finally {
      undoingRef.current = false;
    }
  };

  // 키보드 단축키 + 탐색기식 포커스 모델
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target != null && (
        target.tagName === "INPUT" || target.tagName === "TEXTAREA"
        || target.tagName === "SELECT" || target.isContentEditable);
      if (e.key === "Tab") setKbFocus(true);
      // 메뉴가 열려 있으면 메뉴가 키 입력을 우선 처리한다(MenuList가
      // 전파를 끊는다). 포커스가 메뉴 밖에 있어도 방향키·type-ahead·
      // 삭제 등이 뒤의 파일 목록 선택을 움직이지 않게 여기서 막고,
      // Esc/Tab은 선택을 해제하지 않고 메뉴만 닫아 포커스를 복귀시킨다.
      if (contextMenu || newMenuOpen || moreMenuOpen) {
        if (e.key === "Escape" && !e.isComposing) {
          e.preventDefault();
          closeAllMenus("escape", true);
        } else if (e.key === "Tab") {
          e.preventDefault();
          closeAllMenus("tab", true);
        } else if (e.key === "F5"
          || ((e.ctrlKey || e.metaKey) && ["f", "l"].includes(e.key.toLowerCase()))) {
          e.preventDefault();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
        return;
      }
      // F5: 브라우저 전체 새로고침 대신 현재 소스만 새로 고친다.
      // 모달 입력 중에는 새로고침으로 입력이 날아가지 않게 막기만 한다.
      if (e.key === "F5") {
        e.preventDefault();
        if (!modalOpen) refreshCurrent();
        return;
      }
      // Ctrl+L / Alt+D: 주소 표시줄 편집. 검색 입력 중이어도 주소 편집으로
      // 넘어가지만, 모달 입력 중이거나 이미 주소 편집 중이면 가로채지 않는다
      // (주소 입력 안에서는 전체 선택으로 동작한다).
      if (!modalOpen && !addressEditing
        && (((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "l")
          || (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "d"))) {
        e.preventDefault();
        startAddressEdit();
        return;
      }
      // 미리보기: ←/→로 현재 목록 순서의 이전/다음 파일, Esc로 닫기.
      // 입력 칸(PDF 페이지 입력 등)이나 동영상·오디오 컨트롤에 포커스가
      // 있을 때는 그쪽 기본 동작(페이지 입력·탐색)을 가로채지 않는다.
      if (preview || googlePreview) {
        if (e.key === "Escape" && !e.isComposing) {
          e.preventDefault();
          if (preview) closePreview(true); else closeGooglePreview(true);
          return;
        }
        const mediaControl = target != null
          && (target.tagName === "VIDEO" || target.tagName === "AUDIO");
        if (!typing && !mediaControl && !e.ctrlKey && !e.metaKey && !e.altKey
          && !e.shiftKey && !e.isComposing
          && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          const delta = e.key === "ArrowLeft" ? -1 : 1;
          if (preview) stepPreview(delta); else stepGooglePreview(delta);
          return;
        }
      }
      if (typing || modalOpen) {
        if (e.key === "Escape") setContextMenu(null);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      // Ctrl+Z: 실행 취소. 입력 중(typing)에는 텍스트 실행 취소를 가로채지
      // 않으므로 위 가드를 통과한 뒤에만 처리한다.
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void performUndo();
        return;
      }
      // 포커스가 항목 영역 안에 있는지, 아니면 다른 컨트롤(버튼 등)에 있는지.
      // 버튼에 포커스가 있을 때 Enter/Space는 그 버튼을 눌러야 하므로
      // 항목 동작으로 가로채지 않는다.
      const inList = !!(target && contentRef.current?.contains(target)
        && target.closest("[data-item-key]"));
      const onControl = !!(target && target !== document.body && !inList
        && target.closest("button, a, input, select, textarea, [role='button']"));
      // 삭제 대상: 선택이 있으면 선택, 없고 항목 영역에 포커스가 있으면 포커스 항목.
      const actionTargets = selectedItems.length > 0
        ? selectedItems
        : inList && focusedItem ? [focusedItem] : [];

      // Shift+F10 / Menu(ContextMenu) 키: 포커스 항목의 상황 메뉴를 연다.
      if (e.key === "ContextMenu"
        || (e.shiftKey && !mod && !e.altKey && e.key === "F10")) {
        e.preventDefault();
        openKeyboardContextMenu();
        return;
      }
      // Alt+↑: 상위 폴더로 이동(방향키 포커스 이동보다 먼저 처리).
      // 루트에서는 goUp이 아무 일도 하지 않는다.
      if (e.altKey && !mod && e.key === "ArrowUp") {
        e.preventDefault(); goUp();
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault(); goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault(); goForward();
        return;
      }
      // Alt+Enter: 항목을 열지 않고 선택 항목 속성 창을 연다.
      if (e.altKey && e.key === "Enter") {
        e.preventDefault();
        const targetItem = single
          ?? (selectedItems.length === 0 && inList ? focusedItem : undefined);
        if (targetItem) setProperties(targetItem);
        return;
      }

      // 방향키·Home/End·PageUp/PageDown: 포커스 이동.
      // Shift는 앵커 기준 범위 확장, Ctrl은 선택을 바꾸지 않는 포커스 이동.
      const navKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "Home", "End", "PageUp", "PageDown"];
      if (navKeys.includes(e.key) && !onControl && items.length > 0) {
        const cols = layout === "grid" ? gridColumns() : 1;
        let delta = 0;
        let absolute: number | null = null;
        if (e.key === "ArrowRight" && layout === "grid") delta = 1;
        else if (e.key === "ArrowLeft" && layout === "grid") delta = -1;
        else if (e.key === "ArrowDown") delta = cols;
        else if (e.key === "ArrowUp") delta = -cols;
        else if (e.key === "PageDown") delta = pageStep();
        else if (e.key === "PageUp") delta = -pageStep();
        else if (e.key === "Home") absolute = 0;
        else if (e.key === "End") absolute = items.length - 1;
        else return; // 목록/자세히에서 좌우 방향키는 기본 동작에 맡긴다.
        e.preventDefault();
        const mode = e.shiftKey ? "extend" : mod ? "focusOnly" : "select";
        if (focusedIndex < 0) moveFocusTo(absolute ?? 0, mode === "extend" ? "select" : mode);
        else moveFocusTo(absolute ?? focusedIndex + delta, mode);
        return;
      }

      // Space: 포커스 항목 선택 토글(Ctrl+방향키 후 선택), Shift+Space는
      // 앵커부터 포커스까지 범위 선택.
      if (e.key === " " && inList && focusedItem) {
        e.preventDefault();
        if (e.repeat) return;
        setKbFocus(true);
        if (e.shiftKey) {
          moveFocusTo(focusedIndex, "extend");
        } else {
          setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(focusedItem.key)) next.delete(focusedItem.key);
            else next.add(focusedItem.key);
            return next;
          });
          anchorRef.current = focusedItem.key;
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(items.map((it) => it.key)));
        anchorRef.current = focusedItem?.key ?? items[0]?.key ?? null;
      } else if (mod && e.key.toLowerCase() === "x" && source === "muse" && view !== "trash") {
        copyToClipboard("cut", selectedItems);
      } else if (mod && e.key.toLowerCase() === "c" && source === "muse") {
        copyToClipboard("copy", selectedItems);
      } else if (mod && e.key.toLowerCase() === "v") {
        void paste();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "n"
        && (source === "google" || view === "drive")) {
        e.preventDefault();
        setFolderModal(true);
      } else if (e.shiftKey && e.key.toLowerCase() === "d" && actionTargets.length > 0) {
        e.preventDefault();
        if (source === "muse" && view === "trash") setConfirmDelete(actionTargets);
        else void trashItems(actionTargets);
      } else if (e.shiftKey && e.key === "Delete" && actionTargets.length > 0) {
        e.preventDefault();
        setConfirmDelete(actionTargets);
      } else if (e.key === "?" && !mod) {
        setShortcutOpen(true);
      } else if (e.key === "Delete" && actionTargets.length > 0) {
        if (source === "muse" && view === "trash") setConfirmDelete(actionTargets);
        else void trashItems(actionTargets);
      } else if (e.key === "F2" && (inList && focusedItem ? focusedItem : single)
        && (source === "google" ? !googleSyncing : view !== "trash")) {
        e.preventDefault();
        const targetItem = inList && focusedItem ? focusedItem : single;
        if (targetItem) {
          setKbFocus(true);
          setFocusedKey(targetItem.key);
          setSelected(new Set([targetItem.key]));
          anchorRef.current = targetItem.key;
          setRenaming(targetItem.key);
        }
      } else if (e.key === "Enter" && !e.altKey && !onControl && !renaming
        && (inList && focusedItem ? focusedItem : single)) {
        const targetItem = inList && focusedItem ? focusedItem : single;
        if (targetItem) openItem(targetItem);
      } else if (e.key === "Backspace" && !onControl) {
        e.preventDefault(); goBack();
      } else if (e.key === "Escape") {
        // 메뉴가 열려 있을 때는 위 메뉴 가드가 먼저 처리하므로 여기서는
        // 선택 해제만 한다.
        clearSelection();
      } else if (
        // 이름 타이핑 이동(type-ahead): 항목 목록에 포커스가 있을 때
        // 파일명 앞글자를 치면 그 접두사로 시작하는 항목으로 이동한다.
        // 위 단축키들이 먼저 처리되므로 Shift+D 삭제·? 도움말이 우선하고,
        // Space 선택 토글도 그대로다. 입력 중·모달은 위 가드에서 걸러진다.
        inList && !mod && !e.altKey && !renaming && !addressEditing
        && !contextMenu && items.length > 0
        && e.key.length === 1 && e.key !== " "
        && !e.isComposing && e.key !== "Process" && e.keyCode !== 229
        && !(e.shiftKey && e.key.toLowerCase() === "d")
      ) {
        e.preventDefault();
        const now = Date.now();
        const prev = now - typeAheadRef.current.at <= 1000
          ? typeAheadRef.current.buffer : "";
        const char = e.key.toLowerCase();
        const candidate = prev + char;
        const start = focusedIndex >= 0 ? focusedIndex : 0;
        const findFrom = (prefix: string, from: number): number => {
          for (let n = 0; n < items.length; n++) {
            const idx = (from + n) % items.length;
            const item = items[idx];
            if (item && item.name.toLowerCase().startsWith(prefix)) return idx;
          }
          return -1;
        };
        // 같은 글자만 반복하면 일치하는 다음 항목으로 순환한다.
        const allSame = candidate.length > 1
          && [...candidate].every((c) => c === char);
        let buffer = candidate;
        let match = allSame
          ? findFrom(char, start + 1)
          : findFrom(candidate, start);
        if (match < 0 && candidate.length > 1 && !allSame) {
          // 누적된 접두사와 맞는 항목이 없으면 마지막 글자만으로 다시 찾는다.
          match = findFrom(char, start);
          if (match >= 0) buffer = char;
        }
        typeAheadRef.current = { buffer, at: now };
        if (match >= 0) moveFocusTo(match, "select");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const usagePct = data ? Math.min(100, (data.usageBytes / data.quotaBytes) * 100) : 0;
  const googlePct = google?.quotaTotal && google.quotaUsed != null
    ? (google.quotaUsed / google.quotaTotal) * 100 : undefined;
  const locationLabel = source === "google"
    ? (googleBreadcrumb[googleBreadcrumb.length - 1]?.name ?? "Google Drive")
    : view === "trash" ? "휴지통"
      : view === "starred" ? "즐겨찾기"
        : view === "recent" ? "최근 항목"
          : breadcrumb.length ? breadcrumb[breadcrumb.length - 1]?.name ?? "내 드라이브"
            : "내 드라이브";
  const trashCount = files.filter((f) => f.trashed).length + folders.filter((f) => f.trashed).length;
  const starredCount = files.filter((f) => f.starred && !f.trashed).length;

  const museFolderDepth = (f: DriveFolder): number => {
    let d = 0; let cur: DriveFolder | undefined = f;
    while (cur?.parentId != null) { d++; cur = folders.find((x) => x.id === cur?.parentId); }
    return d;
  };

  // 구글 이동 목적지: 스냅샷에 있는 폴더 전체. 이동 대상 자신·하위 폴더는
  // 비활성화하고, 모두 같은 위치에 있으면 현재 위치를 표시한다.
  const googleMoveDestinations = (): MoveDestination[] => {
    const all = google?.files ?? [];
    const folderById = new Map(all.filter((f) => f.isFolder).map((f) => [f.driveId, f]));
    const depthOf = (f: GoogleFile): number => {
      let d = 0; let cur: GoogleFile | undefined = f;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.driveId)) {
        seen.add(cur.driveId);
        const parentId: string | undefined = cur.parents.find((p) => folderById.has(p));
        if (!parentId) break;
        d++;
        cur = folderById.get(parentId);
      }
      return d;
    };
    const movedIds = new Set(
      googleMoveTargets.map((it) => it.google?.driveId).filter((x): x is string => x != null));
    const blocked = (f: GoogleFile): boolean => {
      let cur: GoogleFile | undefined = f;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.driveId)) {
        if (movedIds.has(cur.driveId)) return true;
        seen.add(cur.driveId);
        const parentId: string | undefined = cur.parents.find((p) => folderById.has(p));
        cur = parentId ? folderById.get(parentId) : undefined;
      }
      return false;
    };
    const currentParents = googleMoveTargets.map((it) =>
      (it.google?.parents ?? []).find((p) => folderById.has(p)) ?? null);
    const sharedCurrent = currentParents.length > 0
      && currentParents.every((p) => p === currentParents[0])
      ? currentParents[0] ?? null : undefined;
    const folderDests = [...folderById.values()]
      .sort((a, b) => depthOf(a) - depthOf(b) || a.name.localeCompare(b.name, "ko"))
      .map<MoveDestination>((f) => ({
        id: f.driveId, label: f.name, depth: depthOf(f),
        current: sharedCurrent === f.driveId,
        disabled: blocked(f),
        note: blocked(f) ? "이동할 수 없음" : undefined,
      }));
    return [
      { id: null, label: "Google Drive", depth: 0, root: true, current: sharedCurrent === null },
      ...folderDests,
    ];
  };

  const contextItemsFor = (item: Item | null): MenuEntry[] => {
    if (!item) {
      if (source === "google") {
        return [
          { label: "새 폴더", icon: <FolderPlus size={16} />, onClick: () => setFolderModal(true) },
          {
            label: "파일 업로드", icon: <Upload size={16} />, disabled: googleSyncing,
            onClick: () => fileInput.current?.click(),
          },
          {
            label: "실행 취소", icon: <Undo2 size={16} />, shortcut: "Ctrl+Z",
            disabled: undoStack.length === 0, sepBefore: true,
            onClick: () => void performUndo(),
          },
          { label: "새로고침", icon: <RefreshCw size={16} />, shortcut: "F5", onClick: refreshCurrent },
        ];
      }
      return [
        ...(view === "drive" ? [
          { label: "새 폴더", icon: <FolderPlus size={16} />, shortcut: "Ctrl+Shift+N", onClick: () => setFolderModal(true) },
          { label: "새 메모", icon: <NotebookPen size={16} />, onClick: () => setMemoModal("new") },
          { label: "파일 업로드", icon: <Upload size={16} />, onClick: () => fileInput.current?.click() },
        ] : []),
        {
          label: "붙여넣기", icon: <ClipboardPaste size={16} />, shortcut: "Ctrl+V",
          disabled: !clipboard || view !== "drive" || copyJob?.status === "copying",
          onClick: () => void paste(),
        },
        {
          label: "실행 취소", icon: <Undo2 size={16} />, shortcut: "Ctrl+Z",
          disabled: undoStack.length === 0,
          onClick: () => void performUndo(),
        },
        { label: "새로고침", icon: <RefreshCw size={16} />, shortcut: "F5", onClick: refreshCurrent },
        ...(view === "trash" && trashCount > 0 ? [{
          label: "휴지통 비우기", icon: <Eraser size={16} />, danger: true, sepBefore: true,
          onClick: () => setConfirmEmptyTrash(true),
        }] : []),
      ];
    }
    const targets = selected.has(item.key) && selectedItems.length > 0 ? selectedItems : [item];
    if (item.type === "google") {
      return [
        { label: "열기", icon: <FolderOpen size={16} />, shortcut: "Enter", onClick: () => openItem(item) },
        ...(targets.length === 1 ? [{
          label: "이름 바꾸기", icon: <PenLine size={16} />, shortcut: "F2",
          disabled: googleSyncing, onClick: () => setRenaming(item.key),
        }] : []),
        {
          label: `폴더로 이동${targets.length > 1 ? ` (${targets.length}개)` : ""}`,
          icon: <FolderInput size={16} />, disabled: googleSyncing,
          onClick: () => setGoogleMoveTargets(targets),
        },
        {
          label: `삭제${targets.length > 1 ? ` (${targets.length}개)` : ""}`,
          icon: <Trash2 size={16} />, danger: true, shortcut: "Shift+D", sepBefore: true,
          disabled: googleSyncing, onClick: () => void trashItems(targets),
        },
        {
          label: `영구 삭제${targets.length > 1 ? ` (${targets.length}개)` : ""}`,
          icon: <Eraser size={16} />, danger: true, shortcut: "Shift+Delete",
          disabled: googleSyncing, onClick: () => setConfirmDelete(targets),
        },
        ...(item.google?.webViewLink ? [
          {
            label: "구글 드라이브에서 열기", icon: <Cloud size={16} />, sepBefore: true,
            onClick: () => window.open(item.google?.webViewLink ?? "", "_blank", "noreferrer"),
          },
          {
            label: "링크 복사", icon: <Link2 size={16} />,
            onClick: () => {
              void navigator.clipboard?.writeText(item.google?.webViewLink ?? "")
                .then(() => setNotice("링크를 복사했습니다."))
                .catch(() => setNotice("링크를 복사하지 못했습니다."));
            },
          },
        ] : []),
        { label: "속성", icon: <Info size={16} />, shortcut: "Alt+Enter", sepBefore: true, onClick: () => setProperties(item) },
      ];
    }
    if (view === "trash") {
      return [
        { label: `복원${targets.length > 1 ? ` (${targets.length}개)` : ""}`, icon: <Undo2 size={16} />, onClick: () => void restoreItems(targets) },
        {
          label: `영구 삭제${targets.length > 1 ? ` (${targets.length}개)` : ""}`,
          icon: <Trash2 size={16} />, danger: true, shortcut: "Delete",
          onClick: () => setConfirmDelete(targets),
        },
        { label: "속성", icon: <Info size={16} />, shortcut: "Alt+Enter", sepBefore: true, onClick: () => setProperties(item) },
      ];
    }
    const fileTargets = targets.filter((it) => it.file);
    return [
      { label: "열기", icon: <FolderOpen size={16} />, shortcut: "Enter", onClick: () => openItem(item) },
      ...(fileTargets.length > 0 ? [{
        label: `다운로드${fileTargets.length > 1 ? ` (${fileTargets.length}개)` : ""}`,
        icon: <Download size={16} />, onClick: () => void downloadItems(targets),
      }] : []),
      { label: "잘라내기", icon: <Scissors size={16} />, shortcut: "Ctrl+X", sepBefore: true, onClick: () => copyToClipboard("cut", targets) },
      { label: "복사", icon: <Copy size={16} />, shortcut: "Ctrl+C", onClick: () => copyToClipboard("copy", targets) },
      ...(targets.length === 1 ? [{
        label: "이름 바꾸기", icon: <PenLine size={16} />, shortcut: "F2",
        onClick: () => setRenaming(item.key),
      }] : []),
      ...(fileTargets.length > 0 ? [
        {
          label: fileTargets.some((it) => !it.file?.starred) ? "즐겨찾기에 추가" : "즐겨찾기 해제",
          icon: <Star size={16} />, onClick: () => void starItems(targets),
        },
        {
          label: "폴더로 이동", icon: <FolderInput size={16} />,
          onClick: () => setMoveTargets(fileTargets.map((it) => it.file).filter((f): f is DriveFile => f != null)),
        },
      ] : []),
      ...(item.file && targets.length === 1 ? [{
        label: "태그·설명", icon: <Tags size={16} />,
        onClick: () => { if (item.file) setMetaTarget(item.file); },
      }] : []),
      {
        label: `삭제${targets.length > 1 ? ` (${targets.length}개)` : ""}`,
        icon: <Trash2 size={16} />, danger: true, shortcut: "Shift+D", sepBefore: true,
        onClick: () => void trashItems(targets),
      },
      { label: "속성", icon: <Info size={16} />, shortcut: "Alt+Enter", sepBefore: true, onClick: () => setProperties(item) },
    ];
  };

  const onItemContextMenu = (e: ReactMouseEvent, item: Item, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    // Shift+F10/Menu 키로 연 직후 따라오는 contextmenu 이벤트는 무시한다.
    if (Date.now() - keyboardMenuAtRef.current < 500) return;
    setFocusedKey(item.key);
    lastFocusIndexRef.current = index;
    if (!selected.has(item.key)) {
      setSelected(new Set([item.key]));
      anchorRef.current = item.key;
    }
    openContextMenuAt(e.clientX, e.clientY, item, itemElement(item.key), false);
  };

  const dropProps = (targetFolderId: number | null, key: string) => ({
    onDragOver: (e: ReactDragEvent) => {
      if (!dragKeysRef.current.some((k) => !k.startsWith("google-"))) return;
      e.preventDefault();
      e.stopPropagation();
      setDropKey(key);
    },
    onDragLeave: () => setDropKey((k) => (k === key ? null : k)),
    onDrop: (e: ReactDragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropKey(null);
      const keys = dragKeysRef.current.filter((k) => !k.startsWith("google-"));
      dragKeysRef.current = [];
      if (keys.length > 0) void moveKeysTo(keys, targetFolderId);
    },
  });

  // 구글 항목 드래그 이동: 구글 폴더 항목·브레드크럼 구간에 놓으면 이동한다.
  const googleItemByKey = useCallback((key: string): Item | undefined => {
    if (!key.startsWith("google-")) return undefined;
    const f = (google?.files ?? []).find((x) => x.driveId === key.slice("google-".length));
    if (!f) return undefined;
    return {
      key, type: "google", name: f.name, size: f.size, modified: f.modifiedAt ?? "",
      kind: f.isFolder ? "folder" : kindOfGoogle(f.mime),
      kindLabel: extLabel(f.name, f.isFolder ? "folder" : kindOfGoogle(f.mime)),
      google: f,
    };
  }, [google]);

  const googleDropProps = (targetDriveId: string | null, key: string) => {
    const draggedIds = () => dragKeysRef.current
      .filter((k) => k.startsWith("google-"))
      .map((k) => k.slice("google-".length));
    const canDrop = () => {
      if (googleSyncing) return false;
      const ids = draggedIds();
      if (ids.length === 0) return false;
      if (!targetDriveId) return true;
      if (ids.includes(targetDriveId)) return false;
      // 목적지가 드래그 중인 폴더의 하위면 놓을 수 없다.
      const all = google?.files ?? [];
      let cur = all.find((f) => f.driveId === targetDriveId);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.driveId)) {
        seen.add(cur.driveId);
        const parentId: string | undefined = cur.parents.find((p) => all.some((f) => f.driveId === p));
        if (parentId && ids.includes(parentId)) return false;
        cur = parentId ? all.find((f) => f.driveId === parentId) : undefined;
      }
      return true;
    };
    return {
      onDragOver: (e: ReactDragEvent) => {
        if (!canDrop()) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setDropKey(key);
      },
      onDragLeave: () => setDropKey((k) => (k === key ? null : k)),
      onDrop: (e: ReactDragEvent) => {
        if (!canDrop()) return;
        e.preventDefault();
        e.stopPropagation();
        setDropKey(null);
        const keys = dragKeysRef.current;
        dragKeysRef.current = [];
        const targets = keys.map(googleItemByKey).filter((it): it is Item => it != null);
        if (targets.length > 0) void googleMove(targets, targetDriveId);
      },
    };
  };

  const itemDropProps = (item: Item) => {
    if (item.folder && view !== "trash") return dropProps(item.folder.id, item.key);
    if (item.google?.isFolder) return googleDropProps(item.google.driveId, item.key);
    return {};
  };

  const renderFolderTree = (parentId: number | null, depth: number): ReactNode => (
    folders
      .filter((f) => !f.trashed && f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, "ko"))
      .map((f) => {
        const hasChildren = folders.some((c) => !c.trashed && c.parentId === f.id);
        const isOpen = expanded.has(f.id);
        const active = source === "muse" && view === "drive" && folderId === f.id;
        return (
          <div key={f.id}>
            <div
              className={`group flex items-center rounded-md pr-1 ${active ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]"} ${dropKey === `nav-${f.id}` ? "outline outline-1 outline-[var(--accent)]" : ""}`}
              style={{ paddingLeft: `${0.25 + depth * 0.9}rem` }}
              {...dropProps(f.id, `nav-${f.id}`)}
            >
              {hasChildren ? (
              <button type="button" aria-label={isOpen ? `${f.name} 접기` : `${f.name} 펼치기`}
                className="shrink-0 rounded p-0.5 text-[var(--dim)]"
                onClick={() => setExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(f.id)) next.delete(f.id); else next.add(f.id);
                  return next;
                })}>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              ) : (
                <span aria-hidden="true" className="w-[18px] shrink-0" />
              )}
              <button type="button" onClick={() => { setSource("muse"); navigate({ view: "drive", folderId: f.id }); }}
                aria-current={active ? "page" : undefined}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-sm">
                <Folder size={17} className="shrink-0 fill-amber-300 text-amber-500" />
                <span className="truncate">{f.name}</span>
              </button>
            </div>
            {isOpen && renderFolderTree(f.id, depth + 1)}
          </div>
        );
      })
  );

  const navItemCls = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm ${active ? "bg-[var(--selected)] font-semibold" : "hover:bg-[var(--hover)]"}`;

  const renderNav = () => (
    <div className="flex h-full flex-col">
      <nav className="win-scroll flex-1 overflow-y-auto px-2 py-3" aria-label="탐색 창">
        <p className="px-3 pb-1 text-xs font-semibold text-[var(--dim)]">빠른 액세스</p>
        <button type="button" className={navItemCls(source === "muse" && view === "recent")}
          onClick={() => { setSource("muse"); navigate({ view: "recent", folderId: null }); }}>
          <Clock size={17} className="shrink-0 text-sky-600" /> 최근 항목
        </button>
        <button type="button" className={navItemCls(source === "muse" && view === "starred")}
          onClick={() => { setSource("muse"); navigate({ view: "starred", folderId: null }); }}>
          <Star size={17} className="shrink-0 fill-amber-300 text-amber-500" /> 즐겨찾기
          {starredCount > 0 && <span className="ml-auto text-xs text-[var(--dim)]">{starredCount}</span>}
        </button>

        <p className="px-3 pb-1 pt-4 text-xs font-semibold text-[var(--dim)]">드라이브</p>
        <div
          className={`rounded-md ${dropKey === "nav-root" ? "outline outline-1 outline-[var(--accent)]" : ""}`}
          {...dropProps(null, "nav-root")}
        >
          <button type="button"
            className={navItemCls(source === "muse" && view === "drive" && folderId === null)}
            onClick={() => { setSource("muse"); navigate({ view: "drive", folderId: null }); }}>
            <HardDrive size={17} className="shrink-0 text-[var(--accent)]" />
            <span className="truncate">Muse Drive (150GB)</span>
          </button>
        </div>
        <div className="ml-2">{renderFolderTree(null, 0)}</div>
        <div
          className={`rounded-md ${dropKey === "nav-google-root" ? "outline outline-1 outline-[var(--accent)]" : ""}`}
          {...googleDropProps(null, "nav-google-root")}
        >
          <button type="button" className={navItemCls(source === "google")}
            onClick={() => switchSource("google")}>
            <Cloud size={17} className="shrink-0 text-emerald-600" />
            <span className="truncate">
              Google Drive{google?.quotaTotal ? ` (${fmtBytes(google.quotaTotal)})` : ""}
            </span>
            {googleSyncing && <RefreshCw size={14} className="ml-auto shrink-0 animate-spin text-[var(--dim)]" />}
          </button>
        </div>

        <div className="pt-4">
          <button type="button"
            className={`${navItemCls(source === "muse" && view === "trash")} ${dropKey === "nav-trash" ? "outline outline-1 outline-[var(--danger)]" : ""}`}
            onClick={() => { setSource("muse"); navigate({ view: "trash", folderId: null }); }}
            onDragOver={(e) => {
              if (!dragKeysRef.current.some((k) => !k.startsWith("google-"))) return;
              e.preventDefault(); setDropKey("nav-trash");
            }}
            onDragLeave={() => setDropKey((k) => (k === "nav-trash" ? null : k))}
            onDrop={(e) => {
              e.preventDefault(); setDropKey(null);
              const keys = dragKeysRef.current;
              dragKeysRef.current = [];
              const targets = keys.map(itemByKey).filter((it): it is Item => it != null);
              if (targets.length > 0) void trashItems(targets);
            }}>
            <Trash2 size={17} className="shrink-0 text-[var(--dim)]" /> 휴지통
            {trashCount > 0 && <span className="ml-auto text-xs text-[var(--dim)]">{trashCount}</span>}
          </button>
        </div>
      </nav>
      <div className="border-t border-[var(--border)] px-4 py-3">
        {source === "muse" ? (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--active)]">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(1, usagePct)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              {fmtBytes(data?.usageBytes ?? 0)} / 150 GB 사용 중
            </p>
          </>
        ) : google?.quotaTotal ? (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--active)]">
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(1, googlePct ?? 0)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-[var(--dim)]">
              {fmtBytes(google.quotaUsed ?? 0)} / {fmtBytes(google.quotaTotal)} 사용 중
            </p>
          </>
        ) : (
          <p className="text-xs text-[var(--dim)]">Google Drive를 연결하면 사용량이 표시됩니다.</p>
        )}
      </div>
    </div>
  );

  const cmdBtn = "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-[var(--hover)] disabled:opacity-40 disabled:hover:bg-transparent";
  const hasSelection = selectedItems.length > 0;
  const fileSelection = selectedItems.filter((it) => it.file);

  const renderCommandBar = () => (
    <div className="relative flex flex-wrap items-center gap-0.5 border-b border-[var(--border)] bg-[var(--mica)] px-2 py-1.5 sm:px-3">
      <button type="button" aria-label="탐색 창 열기" onClick={() => setNavOpen(true)}
        className={`${cmdBtn} lg:hidden`}>
        <Menu size={18} />
      </button>
      {(source === "google" || view === "drive") && (
        <div className="relative">
          <button type="button" ref={newMenuBtnRef} aria-haspopup="menu"
            aria-expanded={newMenuOpen} aria-controls="new-menu"
            onClick={(e) => toggleToolbarMenu("new", e.currentTarget)}
            onKeyDown={(e) => {
              if (!newMenuOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setKbFocus(true);
                toggleToolbarMenu("new", e.currentTarget,
                  e.key === "ArrowUp" ? "last" : "first");
              }
            }}
            className="flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]">
            <Plus size={16} /> 새로 만들기 <ChevronDown size={14} />
          </button>
          {newMenuOpen && (
            <FloatingMenu className="z-40" gap={4}
              getAnchor={() => newMenuBtnRef.current?.getBoundingClientRect() ?? null}>
              {(style) => (
              <MenuList id="new-menu" ariaLabel="새로 만들기" initial={menuInitial}
                style={style} onClose={(r) => closeAllMenus(r, true)}
                onSelect={activateMenuEntry} items={[
                { label: "새 폴더", icon: <FolderPlus size={16} />, shortcut: "Ctrl+Shift+N", onClick: () => setFolderModal(true) },
                ...(source === "muse" ? [
                  { label: "새 메모", icon: <NotebookPen size={16} />, onClick: () => setMemoModal("new") },
                  { label: "파일 업로드", icon: <Upload size={16} />, onClick: () => fileInput.current?.click() },
                ] : [
                  {
                    label: "파일 업로드", icon: <Upload size={16} />, disabled: googleSyncing,
                    onClick: () => fileInput.current?.click(),
                  },
                ]),
              ]} />
              )}
            </FloatingMenu>
          )}
        </div>
      )}
      <button type="button" className={cmdBtn} disabled={undoStack.length === 0}
        aria-label="실행 취소" title="실행 취소 (Ctrl+Z)"
        onClick={() => void performUndo()}>
        <Undo2 size={16} /> <span className="hidden xl:inline">실행 취소</span>
      </button>
      {source === "muse" && view !== "trash" && (
        <>
          <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
          <button type="button" className={cmdBtn} disabled={!hasSelection} aria-label="잘라내기"
            onClick={() => copyToClipboard("cut", selectedItems)}>
            <Scissors size={16} /> <span className="hidden xl:inline">잘라내기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection} aria-label="복사"
            onClick={() => copyToClipboard("copy", selectedItems)}>
            <Copy size={16} /> <span className="hidden xl:inline">복사</span>
          </button>
          <button type="button" className={cmdBtn}
            disabled={!clipboard || view !== "drive" || copyJob?.status === "copying"} aria-label="붙여넣기"
            onClick={() => void paste()}>
            <ClipboardPaste size={16} /> <span className="hidden xl:inline">붙여넣기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!single} aria-label="이름 바꾸기"
            onClick={() => { if (single) setRenaming(single.key); }}>
            <PenLine size={16} /> <span className="hidden xl:inline">이름 바꾸기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection} aria-label="삭제"
            onClick={() => void trashItems(selectedItems)}>
            <Trash2 size={16} /> <span className="hidden xl:inline">삭제</span>
          </button>
          <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
          <button type="button" className={cmdBtn} disabled={fileSelection.length === 0}
            aria-label="즐겨찾기" onClick={() => void starItems(selectedItems)}>
            <Star size={16} className={fileSelection.some((it) => it.file?.starred) ? "fill-amber-300 text-amber-500" : ""} />
            <span className="hidden xl:inline">즐겨찾기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={fileSelection.length === 0}
            aria-label="다운로드" onClick={() => void downloadItems(selectedItems)}>
            <Download size={16} /> <span className="hidden xl:inline">다운로드</span>
          </button>
        </>
      )}
      {source === "muse" && view === "trash" && (
        <>
          <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
          <button type="button" className={cmdBtn} disabled={!hasSelection}
            onClick={() => void restoreItems(selectedItems)}>
            <Undo2 size={16} /> 복원
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection}
            onClick={() => setConfirmDelete(selectedItems)}>
            <Trash2 size={16} /> 영구 삭제
          </button>
          <button type="button" className={cmdBtn} disabled={trashCount === 0}
            onClick={() => setConfirmEmptyTrash(true)}>
            <Eraser size={16} /> 휴지통 비우기
          </button>
        </>
      )}
      {source === "google" && (
        <>
          <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
          <button type="button" className={cmdBtn} disabled={!single} aria-label="열기"
            onClick={() => { if (single) openItem(single); }}>
            <FolderOpen size={16} /> <span className="hidden xl:inline">열기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!single || googleSyncing}
            aria-label="이름 바꾸기"
            onClick={() => { if (single) setRenaming(single.key); }}>
            <PenLine size={16} /> <span className="hidden xl:inline">이름 바꾸기</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection || googleSyncing}
            aria-label="폴더로 이동" onClick={() => setGoogleMoveTargets(selectedItems)}>
            <FolderInput size={16} /> <span className="hidden xl:inline">폴더로 이동</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection || googleSyncing}
            aria-label="삭제" onClick={() => void trashItems(selectedItems)}>
            <Trash2 size={16} /> <span className="hidden xl:inline">삭제</span>
          </button>
          <button type="button" className={cmdBtn} disabled={!hasSelection || googleSyncing}
            aria-label="영구 삭제" onClick={() => setConfirmDelete(selectedItems)}>
            <Eraser size={16} /> <span className="hidden xl:inline">영구 삭제</span>
          </button>
          <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
          <button type="button" className={cmdBtn} disabled={googleSyncing}
            onClick={startGoogleRefresh}>
            <RefreshCw size={16} className={googleSyncing ? "animate-spin" : ""} />
            {googleSyncing ? "처리 중…" : "새로고침"}
          </button>
        </>
      )}
      <div className="relative">
        <button type="button" ref={moreMenuBtnRef} aria-label="추가 작업"
          aria-haspopup="menu" aria-expanded={moreMenuOpen} aria-controls="more-menu"
          className={cmdBtn}
          onClick={(e) => toggleToolbarMenu("more", e.currentTarget)}
          onKeyDown={(e) => {
            if (!moreMenuOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setKbFocus(true);
              toggleToolbarMenu("more", e.currentTarget,
                e.key === "ArrowUp" ? "last" : "first");
            }
          }}>
          <MoreHorizontal size={18} />
        </button>
        {moreMenuOpen && (
          <FloatingMenu className="z-40" gap={4}
            getAnchor={() => moreMenuBtnRef.current?.getBoundingClientRect() ?? null}>
            {(style) => (
            <MenuList id="more-menu" ariaLabel="추가 작업" initial={menuInitial}
              style={style} onClose={(r) => closeAllMenus(r, true)}
              onSelect={activateMenuEntry} items={[
              ...(single ? [{
                label: "속성", icon: <Info size={16} />,
                onClick: () => setProperties(single),
              }] : []),
              ...(single?.file && source === "muse" && view !== "trash" ? [{
                label: "태그·설명", icon: <Tags size={16} />,
                onClick: () => { if (single.file) setMetaTarget(single.file); },
              }] : []),
              ...(fileSelection.length > 0 && source === "muse" && view !== "trash" ? [{
                label: "폴더로 이동", icon: <FolderInput size={16} />,
                onClick: () => setMoveTargets(
                  fileSelection.map((it) => it.file).filter((f): f is DriveFile => f != null)),
              }] : []),
              ...(source === "google" && single ? [{
                label: "이름 바꾸기", icon: <PenLine size={16} />, shortcut: "F2",
                disabled: googleSyncing,
                onClick: () => setRenaming(single.key),
              }] : []),
              ...(source === "google" && hasSelection ? [{
                label: "폴더로 이동", icon: <FolderInput size={16} />,
                disabled: googleSyncing,
                onClick: () => setGoogleMoveTargets(selectedItems),
              }] : []),
              {
                label: "실행 취소", icon: <Undo2 size={16} />, shortcut: "Ctrl+Z",
                disabled: undoStack.length === 0,
                onClick: () => void performUndo(),
              },
              {
                label: "모두 선택", icon: <Check size={16} />, shortcut: "Ctrl+A",
                onClick: () => setSelected(new Set(items.map((it) => it.key))),
              },
              ...(source === "google" && hasSelection ? [
                {
                  label: `삭제 (${selectedItems.length}개)`, icon: <Trash2 size={16} />,
                  danger: true, shortcut: "Shift+D", disabled: googleSyncing,
                  onClick: () => void trashItems(selectedItems),
                },
                {
                  label: `영구 삭제 (${selectedItems.length}개)`, icon: <Eraser size={16} />,
                  danger: true, shortcut: "Shift+Delete", disabled: googleSyncing,
                  onClick: () => setConfirmDelete(selectedItems),
                },
              ] : []),
              {
                label: detailsOpen ? "세부 정보 창 숨기기" : "세부 정보 창 표시",
                icon: <PanelRight size={16} />,
                onClick: () => setDetailsOpen((v) => !v),
              },
              {
                label: "키보드 단축키", icon: <Info size={16} />, shortcut: "?",
                onClick: () => setShortcutOpen(true),
              },
              {
                label: "새로고침", icon: <RefreshCw size={16} />, shortcut: "F5", sepBefore: true,
                onClick: refreshCurrent,
              },
            ]} />
            )}
          </FloatingMenu>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1">
        {source === "muse" && (
          <button type="button" onClick={() => setAiOpen(true)}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold text-violet-700 hover:bg-[var(--hover)] dark:text-violet-300">
            <Sparkles size={16} /> AI 관리자
          </button>
        )}
        <div className="flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5" role="group" aria-label="보기 방식">
          {([
            ["grid", "큰 아이콘", <LayoutGrid key="g" size={16} />],
            ["list", "목록", <List key="l" size={16} />],
            ["details", "자세히", <Rows3 key="d" size={16} />],
          ] as [Layout, string, ReactNode][]).map(([l, label, icon]) => (
            <button key={l} type="button" aria-label={`${label} 보기`} aria-pressed={layout === l}
              title={label} onClick={() => setLayout(l)}
              className={`rounded px-2 py-1 ${layout === l ? "bg-[var(--selected)]" : "text-[var(--dim)] hover:bg-[var(--hover)]"}`}>
              {icon}
            </button>
          ))}
        </div>
        <button type="button" aria-label="세부 정보 창" aria-pressed={detailsOpen}
          title="세부 정보 창" onClick={() => setDetailsOpen((v) => !v)}
          className={`hidden rounded-md px-2 py-1.5 hover:bg-[var(--hover)] lg:block ${detailsOpen ? "bg-[var(--selected)]" : "text-[var(--dim)]"}`}>
          <PanelRight size={17} />
        </button>
      </div>
    </div>
  );

  const renderAddressBar = () => (
    <div className="flex flex-wrap items-center gap-1.5 bg-[var(--mica)] px-2 py-2 sm:px-3">
      <div className="flex items-center gap-0.5">
        <button type="button" aria-label="뒤로" disabled={backStack.length === 0}
          onClick={goBack}
          className="rounded-md p-2 hover:bg-[var(--hover)] disabled:opacity-35">
          <ArrowLeft size={17} />
        </button>
        <button type="button" aria-label="앞으로" disabled={fwdStack.length === 0}
          onClick={goForward}
          className="rounded-md p-2 hover:bg-[var(--hover)] disabled:opacity-35">
          <ArrowRight size={17} />
        </button>
        <button type="button" aria-label="위로" title="상위 폴더로 (Alt+↑)"
          disabled={!canGoUp}
          onClick={goUp}
          className="rounded-md p-2 hover:bg-[var(--hover)] disabled:opacity-35">
          <ArrowUp size={17} />
        </button>
        <button type="button" aria-label="새로고침" title="새로고침 (F5)"
          onClick={refreshCurrent}
          className="rounded-md p-2 hover:bg-[var(--hover)]">
          <RefreshCw size={15} className={googleSyncing && source === "google" ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="relative flex min-w-0 flex-1">
      <nav aria-label="주소 표시줄"
        title={addressEditing ? undefined : "빈 영역을 클릭하거나 Ctrl+L을 눌러 경로 편집"}
        onMouseDown={(e) => {
          // 편집 중 입력 밖(여백)을 눌러도 포커스를 잃지 않는다.
          if (addressEditing && !(e.target as HTMLElement).closest("input")) e.preventDefault();
        }}
        onClick={(e) => {
          // 브레드크럼 버튼 클릭은 기존 이동 그대로, 빈 영역 클릭만 편집 시작.
          if (addressEditing) return;
          if ((e.target as HTMLElement).closest("button")) return;
          startAddressEdit();
        }}
        className={`flex min-w-0 flex-1 items-center gap-0.5 whitespace-nowrap rounded-md border bg-[var(--surface)] px-2 py-1.5 text-sm ${addressEditing
          ? "border-[var(--accent)] ring-1 ring-[var(--accent)]"
          : "win-scroll cursor-text overflow-x-auto border-[var(--border)] hover:border-[var(--dim)]"}`}>
        {addressEditing ? (
          <input ref={addressInput} aria-label="경로 입력" value={addressValue}
            aria-invalid={addressError ? true : undefined}
            aria-describedby={addressError ? "address-error" : undefined}
            onChange={(e) => {
              setAddressValue(e.target.value);
              if (addressError) setAddressError("");
            }}
            onBlur={() => cancelAddressEdit(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitAddressEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelAddressEdit(true);
              } else if (e.key === "F5") {
                e.preventDefault();
                e.stopPropagation();
                cancelAddressEdit(false);
                refreshCurrent();
              } else if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l")
                || (e.altKey && !e.shiftKey && e.key.toLowerCase() === "d")) {
                e.preventDefault();
                e.currentTarget.select();
              } else if (e.altKey && e.key === "ArrowLeft") {
                e.preventDefault();
                e.stopPropagation();
                cancelAddressEdit(false);
                goBack();
              } else if (e.altKey && e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                cancelAddressEdit(false);
                goForward();
              } else if (e.altKey && e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                cancelAddressEdit(false);
                goUp();
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm" />
        ) : source === "google" ? (
          <>
            <button type="button" title="Google Drive"
              className={`flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 font-medium hover:bg-[var(--hover)] ${dropKey === "gaddr-root" ? "outline outline-1 outline-[var(--accent)]" : ""}`}
              onClick={() => navigate({ source: "google", googleFolderId: null })}
              {...googleDropProps(null, "gaddr-root")}>
              <Cloud size={15} className="text-emerald-600" /> Google Drive
            </button>
            {googleBreadcrumb.map((f) => (
              <span key={f.driveId} className="flex shrink-0 items-center gap-0.5">
                <ChevronRight size={14} className="text-[var(--dim)]" />
                <button type="button" title={f.name}
                  className={`rounded px-1.5 py-0.5 hover:bg-[var(--hover)] ${dropKey === `gaddr-${f.driveId}` ? "outline outline-1 outline-[var(--accent)]" : ""}`}
                  onClick={() => {
                    folderRequestedFor.current = null;
                    navigate({ source: "google", googleFolderId: f.driveId });
                  }}
                  {...googleDropProps(f.driveId, `gaddr-${f.driveId}`)}>
                  {f.name}
                </button>
              </span>
            ))}
            {google?.syncedAt && googleBreadcrumb.length === 0 && (
              <span className="shrink-0 px-1 text-xs font-normal text-[var(--dim)]">
                {fmtDate(google.syncedAt)}에 불러옴
              </span>
            )}
            {(googleSyncing || folderLoadingId) && (
              <RefreshCw size={13} className="ml-1 shrink-0 animate-spin text-[var(--dim)]" />
            )}
          </>
        ) : view !== "drive" ? (
          <span className="flex items-center gap-2 px-1 font-medium">
            {view === "trash" ? <Trash2 size={16} className="text-[var(--dim)]" />
              : view === "starred" ? <Star size={16} className="fill-amber-300 text-amber-500" />
                : <Clock size={16} className="text-sky-600" />}
            {locationLabel}
          </span>
        ) : (
          <>
            <button type="button" title="내 드라이브"
              className="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-[var(--hover)]"
              onClick={() => navigate({ view: "drive", folderId: null })}
              {...dropProps(null, "addr-root")}>
              <HardDrive size={15} className="text-[var(--accent)]" /> 내 드라이브
            </button>
            {breadcrumb.map((f) => (
              <span key={f.id} className="flex shrink-0 items-center gap-0.5">
                <ChevronRight size={14} className="text-[var(--dim)]" />
                <button type="button" title={f.name}
                  className="rounded px-1.5 py-0.5 hover:bg-[var(--hover)]"
                  onClick={() => navigate({ view: "drive", folderId: f.id })}
                  {...dropProps(f.id, `addr-${f.id}`)}>
                  {f.name}
                </button>
              </span>
            ))}
          </>
        )}
      </nav>
      {addressEditing && addressError && (
        <p id="address-error" role="alert"
          className="absolute left-0 top-full z-30 mt-1 max-w-full whitespace-normal rounded-md border border-[var(--danger)]/40 bg-[var(--surface)] px-2.5 py-1.5 text-[13px] leading-snug text-[var(--danger)] shadow-lg">
          {addressError}
        </p>
      )}
      </div>

      <label className="flex w-full items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 focus-within:border-[var(--accent)] sm:w-60">
        <Search size={15} className="shrink-0 text-[var(--dim)]" />
        <input ref={searchInput} aria-label="파일 검색" value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`${locationLabel} 검색`}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[var(--dim)]" />
        {query && (
          <button type="button" aria-label="검색 지우기" onClick={() => setQuery("")}
            className="shrink-0 rounded p-0.5 text-[var(--dim)] hover:bg-[var(--hover)]">
            <X size={14} />
          </button>
        )}
      </label>
    </div>
  );

  const itemDragProps = (item: Item) => ({
    draggable: renaming !== item.key
      && (source === "google" ? !googleSyncing : view !== "trash"),
    onDragStart: (e: ReactDragEvent) => {
      const keys = selected.has(item.key) && selectedItems.length > 0
        ? selectedItems.map((it) => it.key) : [item.key];
      dragKeysRef.current = keys;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", item.name);
      setFocusedKey(item.key);
      if (!selected.has(item.key)) {
        setSelected(new Set([item.key]));
        anchorRef.current = item.key;
      }
    },
    onDragEnd: () => { dragKeysRef.current = []; setDropKey(null); },
  });

  // 체크박스는 마우스·터치용 표시일 뿐이다. 선택 상태는 option의
  // aria-selected로 알리고, 키보드 선택은 방향키/Space가 담당하므로
  // 중첩 버튼으로 만들지 않는다.
  const selectCheckbox = (item: Item, index: number, className: string) => (
    <span aria-hidden="true" title={`${item.name} 선택`}
      onClick={(e) => { e.stopPropagation(); toggleSelect(item, index); }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border transition-opacity ${selected.has(item.key)
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)] opacity-100"
        : "border-[var(--dim)] bg-[var(--surface)] opacity-70 lg:opacity-0 lg:group-hover:opacity-100"} ${className}`}>
      {selected.has(item.key) && <Check size={13} strokeWidth={3} />}
    </span>
  );

  const nameOrRename = (item: Item, className: string) => (
    renaming === item.key ? (
      <RenameInput initial={item.name}
        onCommit={(name, viaKeyboard) => {
          void commitRename(item, name);
          if (viaKeyboard) { setKbFocus(true); focusItemElement(item.key); }
        }}
        onCancel={() => {
          setRenaming(null);
          setKbFocus(true);
          focusItemElement(item.key);
        }} />
    ) : (
      <span className={className} title={item.name}>{item.name}</span>
    )
  );

  // 항목 공통 속성: listbox 안의 option, 로빙 탭인덱스, 키보드 포커스 링.
  const itemProps = (item: Item, index: number) => ({
    role: "option" as const,
    "aria-selected": selected.has(item.key),
    "aria-label": item.name,
    "aria-posinset": index + 1,
    "aria-setsize": items.length,
    tabIndex: item.key === rovingKey ? 0 : -1,
    onFocus: () => {
      setFocusedKey(item.key);
      lastFocusIndexRef.current = index;
    },
  });
  const focusRingCls = (item: Item) => kbFocus && focusedKey === item.key
    ? "outline outline-2 -outline-offset-2 outline-[var(--accent)]" : "";

  const renderGridItem = (item: Item, index: number) => {
    const isSel = selected.has(item.key);
    const cut = clipboard?.mode === "cut" && clipboard.keys.includes(item.key);
    return (
      <div key={item.key} data-item-key={item.key} {...itemProps(item, index)}
        {...itemDragProps(item)}
        {...itemDropProps(item)}
        onClick={(e) => handleItemClick(e, item, index)}
        onDoubleClick={() => { if (!isCoarsePointer()) openItem(item); }}
        onContextMenu={(e) => onItemContextMenu(e, item, index)}
        className={`group relative flex scroll-mt-2 cursor-default flex-col items-center rounded-lg border px-2 pb-2.5 pt-3 text-center ${isSel
          ? "border-[var(--selected-border)] bg-[var(--selected)]"
          : "border-transparent hover:bg-[var(--hover)]"} ${dropKey === item.key ? "outline outline-2 outline-[var(--accent)]" : focusRingCls(item)} ${cut ? "opacity-45" : ""}`}>
        {selectCheckbox(item, index, "absolute left-1.5 top-1.5")}
        {item.file?.starred && (
          <Star size={14} className="absolute right-1.5 top-1.5 fill-amber-300 text-amber-500" />
        )}
        <span className="flex h-16 items-center justify-center">
          <ItemThumb item={item} size={item.file?.kind === "image" ? 60 : 52} />
        </span>
        {nameOrRename(item, "mt-1.5 line-clamp-2 w-full break-all text-[13px] leading-snug")}
        <span className="mt-0.5 text-[11px] text-[var(--dim)]">
          {item.type === "folder" || item.google?.isFolder ? item.kindLabel : fmtBytes(item.size)}
        </span>
      </div>
    );
  };

  const renderListItem = (item: Item, index: number) => {
    const isSel = selected.has(item.key);
    const cut = clipboard?.mode === "cut" && clipboard.keys.includes(item.key);
    return (
      <div key={item.key} data-item-key={item.key} {...itemProps(item, index)}
        {...itemDragProps(item)}
        {...itemDropProps(item)}
        onClick={(e) => handleItemClick(e, item, index)}
        onDoubleClick={() => { if (!isCoarsePointer()) openItem(item); }}
        onContextMenu={(e) => onItemContextMenu(e, item, index)}
        className={`group flex scroll-mt-2 cursor-default items-center gap-2.5 rounded-md border px-2 py-1.5 ${isSel
          ? "border-[var(--selected-border)] bg-[var(--selected)]"
          : "border-transparent hover:bg-[var(--hover)]"} ${dropKey === item.key ? "outline outline-2 outline-[var(--accent)]" : focusRingCls(item)} ${cut ? "opacity-45" : ""}`}>
        {selectCheckbox(item, index, "")}
        <ItemThumb item={item} size={26} />
        <span className="min-w-0 flex-1">
          {nameOrRename(item, "block truncate text-sm")}
        </span>
        {item.file?.starred && <Star size={14} className="shrink-0 fill-amber-300 text-amber-500" />}
        <span className="hidden shrink-0 text-xs text-[var(--dim)] sm:block">{fmtDate(item.modified)}</span>
        <span className="w-16 shrink-0 text-right text-xs text-[var(--dim)]">
          {item.kind === "folder" ? "" : fmtBytes(item.size)}
        </span>
      </div>
    );
  };

  const sortHeader = (key: SortKey, label: string, className: string) => (
    <button type="button" aria-label={`${label} 기준 정렬`}
      onClick={() => {
        if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
        else { setSortKey(key); setSortDir(1); }
      }}
      className={`flex items-center gap-1 px-2 py-2 text-left text-xs font-medium text-[var(--dim)] hover:bg-[var(--hover)] ${className}`}>
      {label}
      {sortKey === key && (sortDir === 1
        ? <ChevronDown size={12} className="rotate-180" />
        : <ChevronDown size={12} />)}
    </button>
  );

  const renderDetails = () => (
    <div className="min-w-[560px]">
      <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_150px_110px_90px] border-b border-[var(--border)] bg-[var(--surface)]">
        {sortHeader("name", "이름", "")}
        {sortHeader("modified", "수정한 날짜", "")}
        {sortHeader("type", "유형", "")}
        {sortHeader("size", "크기", "justify-end text-right")}
      </div>
      <div role="listbox" aria-multiselectable="true" aria-orientation="vertical"
        aria-label={`${locationLabel} 항목`}>
      {items.map((item, index) => {
        const isSel = selected.has(item.key);
        const cut = clipboard?.mode === "cut" && clipboard.keys.includes(item.key);
        return (
          <div key={item.key} data-item-key={item.key} {...itemProps(item, index)}
            {...itemDragProps(item)}
            {...itemDropProps(item)}
            onClick={(e) => handleItemClick(e, item, index)}
            onDoubleClick={() => { if (!isCoarsePointer()) openItem(item); }}
            onContextMenu={(e) => onItemContextMenu(e, item, index)}
            className={`group grid scroll-mt-10 cursor-default grid-cols-[minmax(0,1fr)_150px_110px_90px] items-center border-b border-[var(--border)]/50 ${isSel
              ? "bg-[var(--selected)]"
              : "hover:bg-[var(--hover)]"} ${dropKey === item.key ? "outline outline-2 outline-[var(--accent)]" : focusRingCls(item)} ${cut ? "opacity-45" : ""}`}>
            <span className="flex min-w-0 items-center gap-2 px-2 py-1.5">
              {selectCheckbox(item, index, "")}
              <ItemThumb item={item} size={22} />
              {nameOrRename(item, "truncate text-sm")}
              {item.file?.starred && <Star size={13} className="shrink-0 fill-amber-300 text-amber-500" />}
            </span>
            <span className="px-2 text-xs text-[var(--dim)]">{fmtDate(item.modified)}</span>
            <span className="truncate px-2 text-xs text-[var(--dim)]">{item.kindLabel}</span>
            <span className="px-2 text-right text-xs text-[var(--dim)]">
              {item.kind === "folder" ? "" : fmtBytes(item.size)}
            </span>
          </div>
        );
      })}
      </div>
    </div>
  );

  const renderEmpty = () => {
    if (source === "google" && (!google || google.status !== "connected")) {
      if (googleSyncing) {
        return (
          <div className="flex flex-col items-center px-6 py-20 text-center" role="status">
            <RefreshCw size={40} className="animate-spin text-[var(--accent)]" />
            <p className="mt-4 font-semibold">Google Drive를 불러오는 중…</p>
            <p className="mt-1 text-sm text-[var(--dim)]">파일 목록과 저장 용량을 가져오고 있습니다.</p>
          </div>
        );
      }
      return (
        <div className="flex flex-col items-center px-6 py-20 text-center">
          <Cloud size={52} strokeWidth={1.2} className="text-[var(--dim)]" />
          <p className="mt-4 text-lg font-semibold">Google Drive를 연결해 주세요</p>
          <p className="mt-1 max-w-sm text-sm text-[var(--dim)]">
            연결하면 같은 탐색기 화면에서 구글 드라이브 파일을 검색하고 열 수 있습니다.
            {google?.syncedAt ? ` 마지막 확인: ${fmtDate(google.syncedAt)}` : ""}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <a href="https://agent.meta.ai/connectors/connect/google_drive" target="_blank" rel="noreferrer"
              className={`${primaryCls} inline-flex items-center gap-2`}>
              Google Drive 연결하기
            </a>
            <button type="button" onClick={startGoogleRefresh} className={`${ghostCls} inline-flex items-center gap-2`}>
              <RefreshCw size={15} /> 연결 확인
            </button>
          </div>
        </div>
      );
    }
    if (source === "google" && folderLoadingId && !query) {
      return (
        <div className="flex flex-col items-center px-6 py-20 text-center" role="status">
          <RefreshCw size={40} className="animate-spin text-[var(--accent)]" />
          <p className="mt-4 font-semibold">폴더 목록을 불러오는 중…</p>
          <p className="mt-1 text-sm text-[var(--dim)]">"{locationLabel}" 안의 파일을 가져오고 있습니다.</p>
        </div>
      );
    }
    const [icon, title, desc] = query
      ? [<Search key="i" size={48} strokeWidth={1.2} className="text-[var(--dim)]" />,
        "검색 결과가 없습니다", `"${query}"와(과) 맞는 항목이 없습니다.`]
      : view === "trash" && source === "muse"
        ? [<Trash2 key="i" size={48} strokeWidth={1.2} className="text-[var(--dim)]" />,
          "휴지통이 비어 있습니다", "삭제한 항목이 여기에 표시됩니다."]
        : view === "starred" && source === "muse"
          ? [<Star key="i" size={48} strokeWidth={1.2} className="text-[var(--dim)]" />,
            "즐겨찾기한 파일이 없습니다", "파일을 선택하고 즐겨찾기를 눌러 여기에 모아 보세요."]
          : [<FolderOpen key="i" size={52} strokeWidth={1.1} className="fill-amber-200 text-amber-500" />,
            "이 폴더는 비어 있습니다",
            source === "muse"
              ? "파일을 끌어다 놓거나 새로 만들기에서 업로드해 보세요. 파일당 최대 100 MB까지 올릴 수 있습니다."
              : `파일을 끌어다 놓거나 새로 만들기에서 업로드해 보세요. ${GOOGLE_UPLOAD_LIMIT_TEXT}까지 올릴 수 있습니다.`];
    return (
      <div className="flex flex-col items-center px-6 py-20 text-center">
        {icon}
        <p className="mt-4 text-lg font-semibold">{title}</p>
        <p className="mt-1 max-w-sm text-sm text-[var(--dim)]">{desc}</p>
        {((source === "muse" && view === "drive") || source === "google") && !query && (
          <button type="button" onClick={() => fileInput.current?.click()}
            disabled={source === "google" && googleSyncing}
            className={`${primaryCls} mt-6 inline-flex items-center gap-2 disabled:opacity-40`}>
            <Upload size={16} /> 파일 업로드
          </button>
        )}
      </div>
    );
  };

  const renderDetailsPane = () => (
    <aside aria-label="세부 정보 창"
      className="win-scroll hidden w-72 shrink-0 overflow-y-auto border-l border-[var(--border)] bg-[var(--mica)] p-4 lg:block">
      {selectedItems.length > 1 ? (
        <div>
          <p className="text-base font-semibold">{selectedItems.length}개 항목 선택됨</p>
          <p className="mt-1 text-sm text-[var(--dim)]">총 크기 {fmtBytes(selectedSize)}</p>
          <ul className="mt-4 space-y-2">
            {selectedItems.slice(0, 12).map((it) => (
              <li key={it.key} className="flex items-center gap-2 text-sm">
                <ItemThumb item={it} size={20} />
                <span className="truncate">{it.name}</span>
              </li>
            ))}
            {selectedItems.length > 12 && (
              <li className="text-sm text-[var(--dim)]">외 {selectedItems.length - 12}개</li>
            )}
          </ul>
          {source === "google" && (
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" className={ghostCls} disabled={googleSyncing}
                onClick={() => setGoogleMoveTargets(selectedItems)}>폴더로 이동</button>
              <button type="button" className={ghostCls} disabled={googleSyncing}
                onClick={() => void trashItems(selectedItems)}>삭제</button>
              <button type="button" className={ghostCls} disabled={googleSyncing}
                onClick={() => setConfirmDelete(selectedItems)}>영구 삭제</button>
            </div>
          )}
        </div>
      ) : single ? (
        <div>
          <div className="flex justify-center rounded-lg bg-[var(--surface)] py-6">
            {single.file?.kind === "image" && single.file.url ? (
              <img src={single.file.url} alt={single.name}
                className="max-h-44 max-w-full rounded object-contain px-3" />
            ) : (
              <ItemThumb item={single} size={84} />
            )}
          </div>
          <p className="mt-3 break-all text-base font-semibold leading-snug">{single.name}</p>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-[var(--dim)]">유형</dt>
              <dd className="text-right">{single.kindLabel}</dd>
            </div>
            {single.kind !== "folder" && (
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-[var(--dim)]">크기</dt>
                <dd>{fmtBytes(single.size)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-[var(--dim)]">수정한 날짜</dt>
              <dd className="text-right">{fmtDate(single.modified)}</dd>
            </div>
            {single.file && single.file.tags.length > 0 && (
              <div>
                <dt className="text-[var(--dim)]">태그</dt>
                <dd className="mt-1 flex flex-wrap gap-1">
                  {single.file.tags.map((t) => (
                    <span key={t} className="rounded-full bg-[var(--active)] px-2 py-0.5 text-xs">#{t}</span>
                  ))}
                </dd>
              </div>
            )}
            {single.file?.description && single.file.kind !== "memo" && (
              <div>
                <dt className="text-[var(--dim)]">설명</dt>
                <dd className="mt-1 leading-relaxed">{single.file.description}</dd>
              </div>
            )}
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className={primaryCls} onClick={() => openItem(single)}>열기</button>
            {single.file && (
              <button type="button" className={ghostCls}
                onClick={() => { if (single.file) downloadFile(single.file); }}>
                다운로드
              </button>
            )}
            <button type="button" className={ghostCls} onClick={() => setProperties(single)}>속성</button>
            {single.google && (
              <>
                <button type="button" className={ghostCls} disabled={googleSyncing}
                  onClick={() => setRenaming(single.key)}>이름 바꾸기</button>
                <button type="button" className={ghostCls} disabled={googleSyncing}
                  onClick={() => setGoogleMoveTargets([single])}>폴더로 이동</button>
                <button type="button" className={ghostCls} disabled={googleSyncing}
                  onClick={() => void trashItems([single])}>삭제</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div>
          <div className="flex justify-center rounded-lg bg-[var(--surface)] py-6">
            {source === "google"
              ? <Cloud size={72} strokeWidth={1.1} className="text-emerald-600" />
              : <KindIcon kind="folder" size={84} />}
          </div>
          <p className="mt-3 text-base font-semibold">{locationLabel}</p>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--dim)]">항목</dt>
              <dd>{items.length}개</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[var(--dim)]">저장 공간</dt>
              <dd className="text-right">
                {source === "muse"
                  ? `${fmtBytes(data?.usageBytes ?? 0)} / 150 GB`
                  : google?.quotaTotal
                    ? `${fmtBytes(google.quotaUsed ?? 0)} / ${fmtBytes(google.quotaTotal)}`
                    : "연결 안 됨"}
              </dd>
            </div>
          </dl>
          <p className="mt-5 text-sm leading-relaxed text-[var(--dim)]">
            항목을 선택하면 여기에 세부 정보가 표시됩니다. Ctrl·Shift 클릭으로 여러 항목을 선택할 수 있습니다.
          </p>
        </div>
      )}
    </aside>
  );

  const uploadingCount = uploads.filter((u) => u.status === "uploading").length;
  const doneCount = uploads.filter((u) => u.status === "done").length;

  // 러버밴드(범위 드래그) 선택
  const [band, setBand] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const bandStart = useRef<{
    x: number; y: number; base: Set<string>; moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);

  const onContentPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType === "touch" || renaming) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-item-key], button, input, select, textarea, a")) return;
    bandStart.current = {
      x: e.clientX, y: e.clientY, moved: false,
      base: e.ctrlKey || e.metaKey ? new Set(selected) : new Set<string>(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onContentPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = bandStart.current;
    if (!start) return;
    if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
    start.moved = true;
    const rect = {
      left: Math.min(start.x, e.clientX), right: Math.max(start.x, e.clientX),
      top: Math.min(start.y, e.clientY), bottom: Math.max(start.y, e.clientY),
    };
    setBand({ x1: start.x, y1: start.y, x2: e.clientX, y2: e.clientY });
    const next = new Set(start.base);
    contentRef.current?.querySelectorAll<HTMLElement>("[data-item-key]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top) {
        const key = el.dataset.itemKey;
        if (key) next.add(key);
      }
    });
    setSelected(next);
    // 범위 선택 뒤 방향키/Shift 확장이 이어지도록 첫 선택 항목에 포커스·앵커를 둔다.
    const firstIdx = items.findIndex((it) => next.has(it.key));
    const first = firstIdx >= 0 ? items[firstIdx] : undefined;
    if (first) {
      setFocusedKey(first.key);
      lastFocusIndexRef.current = firstIdx;
      anchorRef.current = first.key;
    }
  };
  const onContentPointerUp = () => {
    if (bandStart.current?.moved) suppressClick.current = true;
    bandStart.current = null;
    setBand(null);
  };

  return (
    <div
      className="flex h-dvh flex-col bg-[var(--bg)] text-[var(--text)]"
      onPointerDown={() => setKbFocus(false)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault(); setDragOver(true);
        }
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault(); setDragOver(false);
          void handleUpload(e.dataTransfer.files);
        }
      }}
    >
      <SafeAreaTopScrim backgroundColor="var(--mica)" />
      {dragOver && (
        <div className="pointer-events-none fixed inset-3 z-40 flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)]/85 px-6 text-center">
          <p className="text-lg font-semibold">
            {source === "google"
              ? googleFolderId
                ? `여기에 놓으면 Google Drive의 "${locationLabel}" 폴더에 업로드됩니다`
                : "여기에 놓으면 Google Drive 루트에 업로드됩니다"
              : `여기에 놓으면 ${view === "drive" ? locationLabel : "내 드라이브"}에 업로드됩니다`}
          </p>
          <p className="text-sm text-[var(--dim)]">
            {source === "google" && googleSyncing
              ? "구글 드라이브 작업을 처리하는 중이라 지금은 올릴 수 없습니다"
              : source === "google"
                ? GOOGLE_UPLOAD_LIMIT_TEXT
                : "파일당 최대 100 MB"}
          </p>
        </div>
      )}
      <input ref={fileInput} type="file" multiple className="hidden" aria-label="파일 선택"
        onChange={(e) => { if (e.target.files) void handleUpload(e.target.files); e.target.value = ""; }} />

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 border-r border-[var(--border)] bg-[var(--mica)] lg:block">
          {renderNav()}
        </aside>
        {navOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" aria-label="탐색 창 닫기" className="absolute inset-0 bg-black/35"
              onClick={() => setNavOpen(false)} />
            <aside className="win-pop absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[var(--mica)] shadow-2xl">
              {renderNav()}
            </aside>
          </div>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          {renderCommandBar()}
          {renderAddressBar()}

          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 sm:px-3">
            {CHIPS.map((c) => (
              <button key={c.key} type="button" aria-pressed={chip === c.key}
                onClick={() => { setChip(c.key); clearSelection(); }}
                className={`rounded-full px-3 py-1 text-[13px] ${chip === c.key
                  ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                  : "text-[var(--dim)] hover:bg-[var(--hover)] hover:text-[var(--text)]"}`}>
                {c.label}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <label className="sr-only" htmlFor="sort-select">정렬</label>
              <select id="sort-select" aria-label="정렬" value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[13px] text-[var(--text)] outline-none">
                <option value="name">이름순</option>
                <option value="modified">수정한 날짜순</option>
                <option value="size">크기순</option>
                <option value="type">유형순</option>
              </select>
              <button type="button" aria-label={sortDir === 1 ? "오름차순, 내림차순으로 바꾸기" : "내림차순, 오름차순으로 바꾸기"}
                title={sortDir === 1 ? "오름차순" : "내림차순"}
                onClick={() => setSortDir((d) => (d === 1 ? -1 : 1))}
                className="rounded-md border border-[var(--border)] px-2 py-1 text-[13px] text-[var(--text)] hover:bg-[var(--hover)]">
                {sortDir === 1 ? "↑ 오름" : "↓ 내림"}
              </button>
            </span>
          </div>

          <div className="flex min-h-0 flex-1">
            <section
              ref={contentRef}
              tabIndex={-1}
              aria-label={`${locationLabel} 항목`}
              className="win-scroll relative min-w-0 flex-1 select-none overflow-auto bg-[var(--surface)] outline-none"
              onPointerDown={onContentPointerDown}
              onPointerMove={onContentPointerMove}
              onPointerUp={onContentPointerUp}
              onClick={(e) => {
                if (suppressClick.current) { suppressClick.current = false; return; }
                const target = e.target as HTMLElement;
                if (!target.closest("[data-item-key], button, input, select, textarea, a")) {
                  clearSelection();
                }
                if (newMenuOpen || moreMenuOpen) closeAllMenus("outside");
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (Date.now() - keyboardMenuAtRef.current < 500) return;
                const ae = document.activeElement;
                const returnEl = ae instanceof HTMLElement && ae !== document.body
                  ? ae : contentRef.current;
                openContextMenuAt(e.clientX, e.clientY, null, returnEl, false);
              }}
            >
              {drive.isPending ? (
                <p className="py-24 text-center text-[var(--dim)]" role="status">드라이브를 불러오는 중…</p>
              ) : drive.error ? (
                <div className="py-24 text-center">
                  <p className="text-[var(--dim)]">드라이브를 불러오지 못했습니다.</p>
                  <button type="button" className={`${primaryCls} mt-4`} onClick={() => drive.refetch()}>
                    다시 시도
                  </button>
                </div>
              ) : items.length === 0 ? (
                renderEmpty()
              ) : layout === "grid" ? (
                <div role="listbox" aria-multiselectable="true" aria-orientation="horizontal"
                  aria-label={`${locationLabel} 항목`}
                  className="grid grid-cols-3 gap-1 p-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
                  {items.map(renderGridItem)}
                </div>
              ) : layout === "list" ? (
                <div role="listbox" aria-multiselectable="true" aria-orientation="vertical"
                  aria-label={`${locationLabel} 항목`}
                  className="space-y-0.5 p-2">{items.map(renderListItem)}</div>
              ) : (
                <div className="overflow-x-auto">{renderDetails()}</div>
              )}
              {band && (
                <div aria-hidden="true" className="pointer-events-none fixed z-30 border border-[var(--accent)] bg-[var(--accent)]/15"
                  style={{
                    left: Math.min(band.x1, band.x2), top: Math.min(band.y1, band.y2),
                    width: Math.abs(band.x2 - band.x1), height: Math.abs(band.y2 - band.y1),
                  }} />
              )}
            </section>
            {detailsOpen && renderDetailsPane()}
          </div>

          <footer className="flex items-center gap-3 border-t border-[var(--border)] bg-[var(--mica)] px-3 py-1.5 pb-safe text-xs text-[var(--dim)]">
            <span>{items.length}개 항목</span>
            {selectedItems.length > 0 && (
              <span className="font-medium text-[var(--text)]">
                {selectedItems.length}개 항목 선택됨
                {selectedSize > 0 ? ` · ${fmtBytes(selectedSize)}` : ""}
              </span>
            )}
            {clipboard && (
              <span className="hidden sm:inline">
                {clipboard.keys.length}개 {clipboard.mode === "cut" ? "잘라냄" : "복사됨"} · Ctrl+V로 붙여넣기
              </span>
            )}
            <span className="ml-auto hidden md:inline">
              {source === "muse"
                ? `Muse Drive · ${fmtBytes(data?.usageBytes ?? 0)} / 150 GB`
                : google?.quotaTotal
                  ? `Google Drive · ${fmtBytes(google.quotaUsed ?? 0)} / ${fmtBytes(google.quotaTotal)}`
                  : "Google Drive"}
            </span>
          </footer>
        </main>
      </div>

      {(newMenuOpen || moreMenuOpen) && (
        <button type="button" tabIndex={-1} aria-label="메뉴 닫기"
          className="fixed inset-0 z-30 cursor-default"
          onClick={() => closeAllMenus("outside")}
          onContextMenu={(e) => {
            e.preventDefault();
            if (Date.now() - keyboardMenuAtRef.current >= 500) closeAllMenus("outside");
          }} />
      )}
      {contextMenu && (
        <>
          <button type="button" tabIndex={-1} aria-label="상황 메뉴 닫기"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => closeAllMenus("outside")}
            onContextMenu={(e) => {
              e.preventDefault();
              // Shift+F10/Menu 키 직후의 contextmenu 이벤트로는 닫지 않는다.
              if (Date.now() - keyboardMenuAtRef.current >= 500) closeAllMenus("outside");
            }} />
          <FloatingMenu className="z-50"
            getAnchor={() => ({
              left: contextMenu.x, top: contextMenu.y,
              right: contextMenu.x, bottom: contextMenu.y,
            })}>
            {(style) => (
              <MenuList id="context-menu" initial={menuInitial} style={style}
                ariaLabel={contextMenu.item
                  ? `${contextMenu.item.name} 상황 메뉴` : "상황 메뉴"}
                items={contextItemsFor(contextMenu.item)}
                onClose={(r) => closeAllMenus(r, true)}
                onSelect={activateMenuEntry} />
            )}
          </FloatingMenu>
        </>
      )}

      {folderModal && (
        <FolderModal source={source} parentId={folderId} googleParentId={googleFolderId}
          googleParentName={locationLabel}
          onClose={() => setFolderModal(false)}
          onDone={(msg) => {
            setFolderModal(false); setNotice(msg); invalidate();
            if (source === "google") {
              syncBaseline.current = drive.data?.google.syncedAt ?? null;
              pendingGoogleOp.current = "create-folder";
              setGoogleSyncing(true);
            }
          }} onError={fail} />
      )}
      {memoModal && (
        <MemoModal memo={memoModal === "new" ? null : memoModal} folderId={folderId}
          onClose={() => setMemoModal(null)}
          onDone={() => { setMemoModal(null); setNotice("메모를 저장했습니다."); invalidate(); }}
          onError={fail} />
      )}
      {metaTarget && (
        <MetaModal file={metaTarget} onClose={() => setMetaTarget(null)}
          onDone={() => { setMetaTarget(null); setNotice("태그와 설명을 저장했습니다."); invalidate(); }}
          onError={fail} />
      )}
      {moveTargets.length > 0 && (
        <MoveModal
          label={moveTargets.length === 1 ? moveTargets[0]?.name ?? "" : `${moveTargets.length}개 파일`}
          rootIcon={<HardDrive size={17} className="text-[var(--accent)]" />}
          destinations={[
            {
              id: null, label: "내 드라이브", depth: 0, root: true,
              current: moveTargets.length === 1 && (moveTargets[0]?.folderId ?? null) === null,
            },
            ...folders.filter((f) => !f.trashed).map<MoveDestination>((f) => ({
              id: String(f.id), label: f.name, depth: museFolderDepth(f),
              current: moveTargets.length === 1 && moveTargets[0]?.folderId === f.id,
            })),
          ]}
          emptyText="아직 폴더가 없습니다. 먼저 새 폴더를 만들어 보세요."
          onMove={async (id) => {
            const destId = id === null ? null : Number(id);
            const moved: DriveFile[] = [];
            try {
              for (const f of moveTargets) {
                if (f.folderId === destId) continue;
                await api.moveFile({ id: f.id, folderId: destId });
                moved.push(f);
              }
            } finally {
              if (moved.length > 0) {
                pushUndo({
                  kind: "move",
                  label: moved.length === 1
                    ? `"${moved[0]?.name ?? ""}" 이동`
                    : `${moved.length}개 항목 이동`,
                  moves: moved.map((f) => ({
                    type: "file" as const, id: f.id, from: f.folderId, key: `file-${f.id}`,
                  })),
                });
              }
            }
            setNotice(moved.length > 0 ? "파일을 이동했습니다." : "이미 그 폴더에 있습니다.",
              moved.length > 0);
            return true;
          }}
          onClose={() => setMoveTargets([])}
          onDone={() => { setMoveTargets([]); invalidate(); clearSelection(); }}
          onError={fail} />
      )}
      {googleMoveTargets.length > 0 && (
        <MoveModal
          label={googleMoveTargets.length === 1
            ? googleMoveTargets[0]?.name ?? "" : `${googleMoveTargets.length}개 항목`}
          rootIcon={<Cloud size={17} className="text-emerald-600" />}
          destinations={googleMoveDestinations()}
          note="승인 카드가 뜨면 승인해 주세요. 목록에 없는 폴더는 먼저 한 번 열어 본 뒤 다시 시도해 주세요."
          emptyText="아직 폴더가 없습니다. 먼저 새 폴더를 만들어 보세요."
          onMove={(id) => googleMove(googleMoveTargets, id)}
          onClose={() => setGoogleMoveTargets([])}
          onDone={() => setGoogleMoveTargets([])}
          onError={fail} />
      )}
      {preview && (
        <PreviewModal file={preview} onClose={() => closePreview()}
          navIndex={previewIndex} navTotal={musePreviewItems.length}
          onPrev={() => stepPreview(-1)} onNext={() => stepPreview(1)}
          onDownload={() => downloadFile(preview)}
          onEditMemo={() => { setMemoModal(preview); setPreview(null); }} />
      )}
      {googlePreview && (
        <GooglePreviewModal file={googlePreview} onClose={() => closeGooglePreview()}
          navIndex={googlePreviewIndex} navTotal={googlePreviewItems.length}
          onPrev={() => stepGooglePreview(-1)} onNext={() => stepGooglePreview(1)}
          onDelete={() => {
            const target = items.find((it) => it.google?.driveId === googlePreview.driveId);
            setGooglePreview(null);
            if (target) void trashItems([target]);
          }} />
      )}
      {properties && (
        <PropertiesModal item={properties} folders={folders} onClose={() => setProperties(null)} />
      )}
      {confirmDelete && (
        <Modal title="영구 삭제" onClose={() => setConfirmDelete(null)}>
          <p className="leading-relaxed text-[var(--dim)]">
            {confirmDelete.length === 1
              ? `"${confirmDelete[0]?.name ?? ""}"을(를) 영구 삭제합니다.`
              : `${confirmDelete.length}개 항목을 영구 삭제합니다.`}
            {confirmDelete.some((it) => it.type === "folder" || it.google?.isFolder)
              ? " 폴더 안의 파일도 함께 지워집니다." : ""}
            {confirmDelete.some((it) => it.google)
              ? " 구글 드라이브 휴지통을 거치지 않고 바로 지워집니다." : ""}
            {" "}되돌릴 수 없습니다.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={ghostCls} onClick={() => setConfirmDelete(null)}>취소</button>
            <button type="button"
              className="rounded-md bg-[var(--danger)] px-5 py-2 font-semibold text-white"
              onClick={() => { void deleteItems(confirmDelete); setConfirmDelete(null); }}>
              영구 삭제
            </button>
          </div>
        </Modal>
      )}
      {confirmEmptyTrash && (
        <Modal title="휴지통 비우기" onClose={() => setConfirmEmptyTrash(false)}>
          <p className="leading-relaxed text-[var(--dim)]">
            휴지통의 {trashCount}개 항목을 모두 영구 삭제합니다. 되돌릴 수 없습니다.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={ghostCls} onClick={() => setConfirmEmptyTrash(false)}>취소</button>
            <button type="button" disabled={emptyTrash.isPending}
              className="rounded-md bg-[var(--danger)] px-5 py-2 font-semibold text-white disabled:opacity-50"
              onClick={() => { emptyTrash.mutate(); setConfirmEmptyTrash(false); }}>
              휴지통 비우기
            </button>
          </div>
        </Modal>
      )}
      {aiOpen && (
        <AiPanel onClose={() => setAiOpen(false)}
          onApplied={() => { invalidate(); setNotice("AI 제안을 적용했습니다."); }} onError={fail} />
      )}
      {shortcutOpen && <ShortcutModal onClose={() => setShortcutOpen(false)} />}

      {(copyJob || uploads.length > 0) && (
      <div className="fixed bottom-12 right-3 z-40 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2">
      {copyJob && (
        <div className="win-pop rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
          role="status" aria-label="복사 진행 상황">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <Copy size={15} className="text-[var(--accent)]" />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">
              {copyJob.status === "copying"
                ? `복사 중… ${copyJob.done}/${copyJob.total}개 항목`
                : copyJob.status === "error"
                  ? "복사 실패"
                  : `복사 완료 ${copyJob.done}/${copyJob.total}개 항목`}
            </p>
            {copyJob.status !== "copying" && (
              <button type="button" aria-label="복사 창 닫기"
                onClick={() => setCopyJob(null)}
                className="rounded p-1 text-[var(--dim)] hover:bg-[var(--hover)]">
                <X size={15} />
              </button>
            )}
          </div>
          <div className="h-1 overflow-hidden bg-[var(--active)]">
            {copyJob.status === "copying" ? (
              <div className="win-progress-bar h-full w-1/3 bg-[var(--accent)]" />
            ) : (
              <div className={`h-full ${copyJob.status === "error" ? "bg-[var(--danger)]" : "bg-emerald-600"}`}
                style={{ width: `${copyJob.total ? (copyJob.done / copyJob.total) * 100 : 0}%` }} />
            )}
          </div>
          <div className="px-3.5 py-2 text-sm">
            {copyJob.status === "copying" && copyJob.current && (
              <p className="flex items-center gap-2">
                <RefreshCw size={14} className="shrink-0 animate-spin text-[var(--accent)]" />
                <span className="truncate">"{copyJob.current}" 복사 중</span>
              </p>
            )}
            {(copyJob.copiedFolders > 0 || copyJob.copiedFiles > 0) && (
              <p className="text-[var(--dim)]">
                폴더 {copyJob.copiedFolders}개 · 파일 {copyJob.copiedFiles}개 복사됨
              </p>
            )}
            {copyJob.failures.map((msg) => (
              <p key={msg} className="mt-1 flex items-start gap-2 text-[var(--danger)]">
                <X size={15} className="mt-0.5 shrink-0" />
                <span>{msg}</span>
              </p>
            ))}
          </div>
        </div>
      )}
      {uploads.length > 0 && (
        <div className="win-pop rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
          role="status" aria-label="업로드 진행 상황">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <Upload size={15} className="text-[var(--accent)]" />
            <p className="flex-1 text-sm font-semibold">
              {uploadingCount > 0
                ? `업로드 중… ${doneCount}/${uploads.length}`
                : doneCount > 0
                  ? `업로드 완료 ${doneCount}/${uploads.length}`
                  : "업로드 실패"}
            </p>
            <button type="button" aria-label="업로드 창 닫기"
              onClick={() => setUploads((prev) => prev.filter((u) => u.status === "uploading"))}
              className="rounded p-1 text-[var(--dim)] hover:bg-[var(--hover)]">
              <X size={15} />
            </button>
          </div>
          <div className="h-1 overflow-hidden bg-[var(--active)]">
            {uploadingCount > 0 ? (
              <div className="win-progress-bar h-full w-1/3 bg-[var(--accent)]" />
            ) : (
              <div className="h-full bg-emerald-600" style={{ width: `${uploads.length ? (doneCount / uploads.length) * 100 : 0}%` }} />
            )}
          </div>
          <ul className="win-scroll max-h-44 overflow-y-auto px-3.5 py-2">
            {uploads.map((u) => (
              <li key={u.id} className="py-1 text-sm">
                <div className="flex items-center gap-2">
                  {u.status === "done" ? <Check size={15} className="shrink-0 text-emerald-600" />
                    : u.status === "error" ? <X size={15} className="shrink-0 text-[var(--danger)]" />
                      : <RefreshCw size={14} className="shrink-0 animate-spin text-[var(--accent)]" />}
                  <span className="truncate">{u.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-[var(--dim)]">
                    {u.status === "done" ? "완료" : u.status === "error" ? "실패" : "업로드 중"}
                  </span>
                </div>
                {u.dest && u.status !== "error" && (
                  <p className="mt-0.5 truncate pl-[23px] text-xs text-[var(--dim)]">→ {u.dest}</p>
                )}
                {u.error && (
                  <p className="mt-0.5 pl-[23px] text-xs leading-relaxed text-[var(--danger)]">{u.error}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
      )}

      {notice && (
        <div role="status"
          className="win-pop fixed bottom-12 left-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2 pl-4 pr-2 text-sm font-medium shadow-2xl sm:max-w-md">
          <Check size={16} className="shrink-0 text-emerald-600" />
          <span className="min-w-0">{notice.text}</span>
          {notice.canUndo && undoStack.length > 0 && (
            <button type="button" onClick={() => void performUndo()}
              className="shrink-0 rounded-md px-2.5 py-1.5 font-semibold text-[var(--accent)] hover:bg-[var(--hover)]">
              실행취소
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function RenameInput({ initial, onCommit, onCancel }: {
  initial: string;
  onCommit: (name: string, viaKeyboard: boolean) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  return (
    <input
      autoFocus aria-label="새 이름" value={value}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={(e) => {
        const dot = initial.lastIndexOf(".");
        e.currentTarget.setSelectionRange(0, dot > 0 ? dot : initial.length);
      }}
      onKeyDown={(e) => {
        if (e.key === "F5") return; // 전역 F5 새로고침에 맡긴다
        e.stopPropagation();
        if (e.key === "Enter") { done.current = true; onCommit(value, true); }
        else if (e.key === "Escape") { done.current = true; onCancel(); }
      }}
      onBlur={() => { if (!done.current) onCommit(value, false); }}
      className="w-full min-w-0 rounded border border-[var(--accent)] bg-[var(--surface)] px-1.5 py-0.5 text-sm outline-none"
    />
  );
}

function ShortcutModal({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["드래그 (빈 공간)", "범위 선택 (러버밴드)"],
    ["Ctrl + 클릭", "항목 추가·제외 선택"],
    ["Shift + 클릭", "범위 선택"],
    ["Tab", "항목 영역으로 이동"],
    ["방향키 ↑ ↓ ← →", "포커스 이동 (선택이 따라감)"],
    ["Shift + 방향키", "범위 선택 확장"],
    ["Ctrl + 방향키", "선택을 바꾸지 않고 포커스 이동"],
    ["Space", "포커스 항목 선택 토글"],
    ["Shift + Space", "앵커부터 포커스까지 범위 선택"],
    ["Home / End", "처음 / 마지막 항목으로 이동"],
    ["PageUp / PageDown", "한 화면씩 이동"],
    ["파일명 앞글자 입력", "이름이 그 글자로 시작하는 항목으로 이동 (이어 치면 누적, 같은 글자 반복은 순환)"],
    ["Ctrl + A", "모두 선택"],
    ["더블클릭 / Enter", "포커스 항목 열기"],
    ["Alt + Enter", "선택 항목 속성"],
    ["Shift + D 또는 Delete", "선택 항목 휴지통으로 삭제"],
    ["Shift + Delete", "영구 삭제"],
    ["F2", "이름 바꾸기"],
    ["Ctrl + X / C / V", "잘라내기 / 복사 / 붙여넣기"],
    ["Ctrl + Z", "실행 취소 (삭제·이동·이름 바꾸기·복사·즐겨찾기, 여러 단계)"],
    ["Ctrl + Shift + N", "새 폴더"],
    ["Ctrl + F", "검색"],
    ["Ctrl + L 또는 Alt + D", "주소 표시줄 편집 (경로 입력해 이동)"],
    ["F5", "현재 드라이브 새로고침"],
    ["Alt + ← / →, Backspace", "뒤로 / 앞으로"],
    ["Alt + ↑", "상위 폴더로 이동"],
    ["미리보기 ← / →", "이전 / 다음 파일로 이동"],
    ["우클릭 / Shift + F10 / Menu 키", "포커스 항목 상황 메뉴"],
    ["메뉴에서 ↑ / ↓, Home / End", "메뉴 항목 이동 (끝에서 순환)"],
    ["메뉴에서 글자 입력", "그 글자(초성 포함)로 시작하는 메뉴 항목으로 이동"],
    ["메뉴에서 Enter / Space, Esc", "메뉴 항목 실행 · 메뉴 닫고 항목으로 포커스 복귀 (선택 유지)"],
    ["항목 드래그", "폴더·휴지통으로 이동"],
    ["파일 끌어다 놓기", "현재 폴더에 업로드 (구글 탭 포함)"],
    ["Esc", "선택 해제 · 미리보기 닫기"],
    ["?", "이 단축키 도움말"],
  ];
  return (
    <Modal title="키보드 단축키" onClose={onClose}>
      <dl className="divide-y divide-[var(--border)]">
        {rows.map(([key, desc]) => (
          <div key={key} className="flex items-center justify-between gap-4 py-2 text-sm">
            <dt>
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-sans text-[13px] font-medium">
                {key}
              </kbd>
            </dt>
            <dd className="text-right text-[var(--dim)]">{desc}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

function PropertiesModal({ item, folders, onClose }: {
  item: Item; folders: DriveFolder[]; onClose: () => void;
}) {
  const location = (() => {
    if (item.type === "google") return "Google Drive";
    const folderId = item.file ? item.file.folderId : item.folder?.parentId ?? null;
    const chain: string[] = [];
    let cur = folders.find((f) => f.id === folderId);
    while (cur) {
      chain.unshift(cur.name);
      cur = folders.find((f) => f.id === cur?.parentId);
    }
    return ["내 드라이브", ...chain].join(" > ");
  })();
  const rows: [string, string][] = [
    ["유형", item.kindLabel],
    ["위치", location],
    ...(item.kind !== "folder" ? [["크기", `${fmtBytes(item.size)} (${item.size.toLocaleString("ko-KR")}바이트)`] as [string, string]] : []),
    ["수정한 날짜", fmtDate(item.modified)],
    ...(item.file ? [["만든 날짜", fmtDate(item.file.createdAt)] as [string, string]] : []),
    ...(item.file?.tags.length ? [["태그", item.file.tags.map((t) => `#${t}`).join(" ")] as [string, string]] : []),
    ...(item.file?.description && item.file.kind !== "memo"
      ? [["설명", item.file.description] as [string, string]] : []),
  ];
  return (
    <Modal title={`${item.name} 속성`} onClose={onClose}>
      <div className="flex items-center gap-3 border-b border-[var(--border)] pb-4">
        <ItemThumb item={item} size={44} />
        <p className="min-w-0 break-all font-semibold leading-snug">{item.name}</p>
      </div>
      <dl className="mt-2 divide-y divide-[var(--border)]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-4 py-2.5 text-sm">
            <dt className="w-24 shrink-0 text-[var(--dim)]">{k}</dt>
            <dd className="min-w-0 break-all">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex justify-end">
        <button type="button" className={primaryCls} onClick={onClose}>확인</button>
      </div>
    </Modal>
  );
}

function FolderModal({ source, parentId, googleParentId, googleParentName, onClose, onDone, onError }: {
  source: Source; parentId: number | null;
  googleParentId: string | null; googleParentName: string;
  onClose: () => void; onDone: (msg: string) => void; onError: (e: unknown) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const create = useMutation({
    mutationFn: async () => source === "google"
      ? await api.googleCreateFolder({ name: name.trim(), parentDriveId: googleParentId })
      : await api.createFolder({ name: name.trim(), parentId }),
    onSuccess: (r) => onDone("message" in r ? r.message : "폴더를 만들었습니다."),
    onError,
  });
  return (
    <Modal title="새 폴더" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) { setError("폴더 이름을 입력해 주세요."); return; }
        create.mutate();
      }}>
        <label className="block text-sm font-semibold" htmlFor="folder-name">폴더 이름</label>
        <input id="folder-name" autoFocus value={name} onChange={(e) => setName(e.target.value)}
          placeholder="예: 사진, 업무 문서" className={`${inputCls} mt-2`} {...FIELDS.createFolder.name} />
        {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
        {source === "google" && (
          <p className="mt-2 text-sm text-[var(--dim)]">
            {googleParentId ? `"${googleParentName}" 폴더 안에 만들어집니다.` : "구글 드라이브 루트에 만들어집니다."}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={ghostCls} onClick={onClose}>취소</button>
          <button type="submit" className={primaryCls} disabled={create.isPending}>만들기</button>
        </div>
      </form>
    </Modal>
  );
}

function MemoModal({ memo, folderId, onClose, onDone, onError }: {
  memo: DriveFile | null; folderId: number | null;
  onClose: () => void; onDone: () => void; onError: (e: unknown) => void;
}) {
  const [title, setTitle] = useState(memo?.name ?? "");
  const [content, setContent] = useState("");
  const [loaded, setLoaded] = useState(!memo);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!memo?.url) return;
    let live = true;
    fetch(memo.url).then((r) => r.text()).then((t) => { if (live) { setContent(t); setLoaded(true); } })
      .catch(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [memo]);
  const save = useMutation({
    mutationFn: async () => memo
      ? await api.updateMemo({ id: memo.id, title: title.trim(), content })
      : await api.createMemo({ title: title.trim(), content, folderId }),
    onSuccess: onDone,
    onError,
  });
  return (
    <Modal title={memo ? "메모 수정" : "새 메모"} onClose={onClose} wide>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) { setError("메모 제목을 입력해 주세요."); return; }
        save.mutate();
      }}>
        <label className="block text-sm font-semibold" htmlFor="memo-title">제목</label>
        <input id="memo-title" autoFocus={!memo} value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder="메모 제목" className={`${inputCls} mt-2`} {...FIELDS.createMemo.title} />
        <label className="mt-4 block text-sm font-semibold" htmlFor="memo-content">내용</label>
        <textarea id="memo-content" value={content} onChange={(e) => setContent(e.target.value)}
          placeholder={loaded ? "내용을 적어 보세요." : "불러오는 중…"} rows={12}
          className={`${inputCls} mt-2 resize-y leading-relaxed`} {...FIELDS.createMemo.content} />
        {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={ghostCls} onClick={onClose}>취소</button>
          <button type="submit" className={primaryCls} disabled={save.isPending || !loaded}>저장</button>
        </div>
      </form>
    </Modal>
  );
}

function MetaModal({ file, onClose, onDone, onError }: {
  file: DriveFile; onClose: () => void; onDone: () => void; onError: (e: unknown) => void;
}) {
  const [tags, setTags] = useState(file.tags.join(", "));
  const [description, setDescription] = useState(file.description);
  const save = useMutation({
    mutationFn: () => api.updateFileMeta({
      id: file.id,
      tags: tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean),
      description: description.trim(),
    }),
    onSuccess: onDone,
    onError,
  });
  return (
    <Modal title="태그·설명" onClose={onClose}>
      <p className="mb-4 truncate text-sm text-[var(--dim)]">{file.name}</p>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="block text-sm font-semibold" htmlFor="meta-tags">태그 (쉼표로 구분)</label>
        <input id="meta-tags" autoFocus value={tags} onChange={(e) => setTags(e.target.value)}
          placeholder="예: 여행, 영수증, 2026" className={`${inputCls} mt-2`} />
        <label className="mt-4 block text-sm font-semibold" htmlFor="meta-desc">내용 설명</label>
        <textarea id="meta-desc" value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="이 파일이 무엇인지 적어 두면 검색으로 찾을 수 있어요." rows={3}
          className={`${inputCls} mt-2 resize-y`} {...FIELDS.updateFileMeta.description} />
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={ghostCls} onClick={onClose}>취소</button>
          <button type="submit" className={primaryCls} disabled={save.isPending}>저장</button>
        </div>
      </form>
    </Modal>
  );
}

type MoveDestination = {
  id: string | null; label: string; depth: number;
  root?: boolean; current?: boolean; disabled?: boolean; note?: string;
};

function MoveModal({ label, destinations, rootIcon, note, emptyText, onMove, onClose, onDone, onError }: {
  label: string; destinations: MoveDestination[]; rootIcon: ReactNode;
  note?: string; emptyText: string;
  onMove: (id: string | null) => Promise<boolean>;
  onClose: () => void; onDone: () => void; onError: (e: unknown) => void;
}) {
  const move = useMutation({
    mutationFn: (id: string | null) => onMove(id),
    onSuccess: (ok) => { if (ok) onDone(); },
    onError,
  });
  return (
    <Modal title="폴더로 이동" onClose={onClose}>
      <p className="mb-1 truncate text-sm text-[var(--dim)]">{label}</p>
      {note && <p className="mb-3 text-xs leading-relaxed text-[var(--dim)]">{note}</p>}
      <div className="win-scroll max-h-[50dvh] space-y-0.5 overflow-y-auto">
        {destinations.map((d) => (
          <button key={d.id ?? "root"} type="button"
            disabled={move.isPending || d.current || d.disabled}
            onClick={() => move.mutate(d.id)}
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-sm font-medium hover:bg-[var(--hover)] disabled:opacity-40"
            style={{ paddingLeft: `${0.75 + d.depth * 1.1}rem` }}>
            {d.root ? rootIcon : <Folder size={17} className="shrink-0 fill-amber-300 text-amber-500" />}
            <span className="truncate">{d.label}</span>
            {d.current
              ? <span className="ml-auto shrink-0 text-xs text-[var(--dim)]">현재 위치</span>
              : d.note && <span className="ml-auto shrink-0 text-xs text-[var(--dim)]">{d.note}</span>}
          </button>
        ))}
        {destinations.length <= 1 && (
          <p className="py-4 text-center text-sm text-[var(--dim)]">{emptyText}</p>
        )}
      </div>
      <div className="mt-5 flex justify-end">
        <button type="button" className={ghostCls} onClick={onClose}>취소</button>
      </div>
    </Modal>
  );
}

// 미리보기 이전/다음 이동과 현재 위치(예: 3 / 12). 처음/끝에서는
// 해당 방향 버튼이 비활성화된다. 키보드 ←/→·Esc는 전역 핸들러가 처리한다.
function PreviewNav({ index, total, onPrev, onNext }: {
  index: number; total: number; onPrev: () => void; onNext: () => void;
}) {
  if (index < 0 || total <= 0) return null;
  const btnCls = "rounded-md border border-[var(--border)] bg-[var(--surface2)] p-2 font-medium hover:bg-[var(--hover)] disabled:opacity-40";
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label="이전 파일" title="이전 파일 (←)"
        disabled={index <= 0} onClick={onPrev} className={btnCls}>
        <ChevronLeft size={16} />
      </button>
      <span className="min-w-14 text-center text-sm tabular-nums text-[var(--dim)]"
        aria-label={`전체 ${total}개 중 ${index + 1}번째 파일`}>
        {index + 1} / {total}
      </span>
      <button type="button" aria-label="다음 파일" title="다음 파일 (→)"
        disabled={index >= total - 1} onClick={onNext} className={btnCls}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function PreviewModal({ file, onClose, onDownload, onEditMemo, navIndex, navTotal, onPrev, onNext }: {
  file: DriveFile; onClose: () => void; onDownload: () => void; onEditMemo: () => void;
  navIndex: number; navTotal: number; onPrev: () => void; onNext: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const isText = file.kind === "text" || file.kind === "memo";
  useEffect(() => {
    // 이전/다음으로 파일이 바뀌면 이전 파일 내용이 남지 않게 비운다.
    setText(null);
    if (!isText || !file.url) return;
    let live = true;
    fetch(file.url).then((r) => r.text()).then((t) => { if (live) setText(t.slice(0, 50000)); })
      .catch(() => { if (live) setText("내용을 불러오지 못했습니다."); });
    return () => { live = false; };
  }, [file, isText]);
  return (
    <Modal title={file.name} onClose={onClose} wide>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface2)]">
        {file.kind === "image" && file.url ? (
          <img src={file.url} alt={file.name} className="max-h-[55dvh] w-full object-contain" />
        ) : file.kind === "video" && file.url ? (
          <video src={file.url} controls className="max-h-[55dvh] w-full" aria-label={file.name} />
        ) : file.kind === "audio" && file.url ? (
          <div className="p-6">
            <AudioLines size={48} className="mx-auto text-amber-600" />
            <audio src={file.url} controls className="mt-4 w-full" aria-label={file.name} />
          </div>
        ) : file.mime === "application/pdf" && file.url ? (
          <PdfViewer src={file.url} ariaLabel={`${file.name} 미리보기`} className="h-[55dvh] w-full"
            labels={{
              loading: "PDF를 불러오는 중…", loadError: "PDF를 열지 못했습니다.",
              pageError: "이 페이지를 표시하지 못했습니다.", previousPage: "이전 페이지",
              nextPage: "다음 페이지", navigationAriaLabel: "PDF 페이지 이동",
              pageIndicator: (p, t) => `${p} / ${t} 페이지`,
              pageAriaLabel: (p, t) => `${t}페이지 중 ${p}페이지`,
            }} />
        ) : isText ? (
          <pre className="win-scroll max-h-[55dvh] overflow-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
            {text ?? "불러오는 중…"}
          </pre>
        ) : (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <KindIcon kind={file.kind} size={56} />
            <p className="mt-4 text-sm text-[var(--dim)]">이 형식은 미리보기를 지원하지 않습니다. 다운로드해서 열어 보세요.</p>
          </div>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-[var(--dim)]">크기</dt><dd className="mt-0.5 font-medium">{fmtBytes(file.size)}</dd></div>
        <div><dt className="text-[var(--dim)]">수정한 날짜</dt><dd className="mt-0.5 font-medium">{fmtDate(file.updatedAt)}</dd></div>
        {file.tags.length > 0 && (
          <div className="col-span-2"><dt className="text-[var(--dim)]">태그</dt>
            <dd className="mt-0.5 font-medium">{file.tags.map((t) => `#${t}`).join(" ")}</dd></div>
        )}
        {file.description && file.kind !== "memo" && (
          <div className="col-span-2"><dt className="text-[var(--dim)]">설명</dt>
            <dd className="mt-0.5">{file.description}</dd></div>
        )}
      </dl>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <PreviewNav index={navIndex} total={navTotal} onPrev={onPrev} onNext={onNext} />
        <div className="flex flex-wrap gap-2">
          {file.kind === "memo" && (
            <button type="button" className={`${ghostCls} inline-flex items-center gap-2`} onClick={onEditMemo}>
              <PenLine size={15} /> 메모 수정
            </button>
          )}
          <button type="button" className={`${primaryCls} inline-flex items-center gap-2`} onClick={onDownload}>
            <Download size={15} /> 다운로드
          </button>
        </div>
      </div>
    </Modal>
  );
}

function GooglePreviewModal({ file, onClose, onDelete, navIndex, navTotal, onPrev, onNext }: {
  file: GoogleFile; onClose: () => void; onDelete: () => void;
  navIndex: number; navTotal: number; onPrev: () => void; onNext: () => void;
}) {
  const preview = useQuery({
    queryKey: ["google-preview", file.driveId],
    queryFn: () => api.getGooglePreview({ driveId: file.driveId }),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "pending" || s === "none" || s == null ? 4000 : false;
    },
  });
  const request = useMutation({
    mutationFn: () => api.requestGooglePreview({ driveId: file.driveId }),
    onSuccess: () => { void preview.refetch(); },
  });
  // 이전/다음으로 파일이 바뀌어도 새 파일의 미리보기를 요청할 수 있게
  // 요청한 파일 id를 기록한다.
  const requestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (requestedFor.current === file.driveId) return;
    if (preview.data && preview.data.status === "none") {
      requestedFor.current = file.driveId;
      request.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview.data, file.driveId]);

  const data = preview.data;
  const mime = data?.mime || file.mime;
  const kind = kindOfGoogle(file.mime);
  const loading = !data || data.status === "none" || data.status === "pending" || request.isPending;
  return (
    <Modal title={file.name} onClose={onClose} wide>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface2)]">
        {data?.status === "ready" && data.text != null ? (
          <pre className="win-scroll max-h-[55dvh] overflow-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
            {data.text || "(내용이 비어 있습니다)"}
          </pre>
        ) : data?.status === "ready" && data.url && mime.startsWith("image/") ? (
          <img src={data.url} alt={file.name} className="max-h-[55dvh] w-full object-contain" />
        ) : data?.status === "ready" && data.url && mime.startsWith("video/") ? (
          <video src={data.url} controls className="max-h-[55dvh] w-full" aria-label={file.name} />
        ) : data?.status === "ready" && data.url && mime.startsWith("audio/") ? (
          <div className="p-6">
            <AudioLines size={48} className="mx-auto text-amber-600" />
            <audio src={data.url} controls className="mt-4 w-full" aria-label={file.name} />
          </div>
        ) : data?.status === "ready" && data.url && mime === "application/pdf" ? (
          <PdfViewer src={data.url} ariaLabel={`${file.name} 미리보기`} className="h-[55dvh] w-full"
            labels={{
              loading: "PDF를 불러오는 중…", loadError: "PDF를 열지 못했습니다.",
              pageError: "이 페이지를 표시하지 못했습니다.", previousPage: "이전 페이지",
              nextPage: "다음 페이지", navigationAriaLabel: "PDF 페이지 이동",
              pageIndicator: (p, t) => `${p} / ${t} 페이지`,
              pageAriaLabel: (p, t) => `${t}페이지 중 ${p}페이지`,
            }} />
        ) : data?.status === "ready" && data.url && (mime.startsWith("text/") || mime === "application/json") ? (
          <GoogleTextPreview url={data.url} />
        ) : (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            {file.thumbnailUrl ? (
              <img src={file.thumbnailUrl} alt={file.name}
                className="max-h-56 rounded object-contain" />
            ) : (
              <KindIcon kind={kind} size={56} />
            )}
            {loading ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-[var(--dim)]" role="status">
                <RefreshCw size={15} className="animate-spin" />
                내용을 불러오는 중입니다. 권한 승인 카드가 뜨면 승인해 주세요.
              </p>
            ) : data?.status === "error" ? (
              <>
                <p className="mt-4 text-sm text-[var(--dim)]">
                  {data.message || "이 파일은 앱 안에서 미리볼 수 없습니다."}
                </p>
                <button type="button" className={`${ghostCls} mt-4`}
                  onClick={() => { requestedFor.current = file.driveId; request.mutate(); }}>
                  다시 시도
                </button>
              </>
            ) : (
              <p className="mt-4 text-sm text-[var(--dim)]">미리보기를 준비하고 있습니다.</p>
            )}
          </div>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-[var(--dim)]">크기</dt>
          <dd className="mt-0.5 font-medium">{file.size > 0 ? fmtBytes(file.size) : "-"}</dd>
        </div>
        <div>
          <dt className="text-[var(--dim)]">수정한 날짜</dt>
          <dd className="mt-0.5 font-medium">{fmtDate(file.modifiedAt)}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <PreviewNav index={navIndex} total={navTotal} onPrev={onPrev} onNext={onNext} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${ghostCls} inline-flex items-center gap-2`} onClick={onDelete}>
            <Trash2 size={15} /> 삭제
          </button>
          {data?.status === "ready" && data.url && (
            <a href={data.url} download={file.name} target="_blank" rel="noreferrer"
              className={`${primaryCls} inline-flex items-center gap-2`}>
              <Download size={15} /> 다운로드
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}

function GoogleTextPreview({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(url).then((r) => r.text()).then((t) => { if (live) setText(t.slice(0, 100000)); })
      .catch(() => { if (live) setText("내용을 불러오지 못했습니다."); });
    return () => { live = false; };
  }, [url]);
  return (
    <pre className="win-scroll max-h-[55dvh] overflow-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
      {text ?? "불러오는 중…"}
    </pre>
  );
}

function AiPanel({ onClose, onApplied, onError }: {
  onClose: () => void; onApplied: () => void; onError: (e: unknown) => void;
}) {
  const [question, setQuestion] = useState("");
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const organize = useMutation({ mutationFn: () => api.aiOrganize({}), onError });
  const ask = useMutation({ mutationFn: () => api.aiAsk({ question: question.trim() }), onError });
  const apply = useMutation({
    mutationFn: (s: { fileId: number; tags: string[]; description: string }) =>
      api.updateFileMeta({ id: s.fileId, tags: s.tags, description: s.description }),
    onSuccess: (_r, s) => { setApplied((prev) => new Set(prev).add(s.fileId)); onApplied(); },
    onError,
  });
  const drive = useQuery({ queryKey: ["drive"], queryFn: () => api.getDrive({}) });
  const nameOf = (id: number) => drive.data?.files.find((f) => f.id === id)?.name ?? `파일 ${id}`;
  return (
    <Modal title="AI 관리자" onClose={onClose} wide>
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        파일 목록을 보고 태그와 설명을 제안하거나, 드라이브에 대해 질문에 답해 드립니다.
      </p>
      <button type="button" onClick={() => organize.mutate()} disabled={organize.isPending}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-md bg-violet-600 px-5 py-2.5 font-semibold text-white hover:bg-violet-700 disabled:opacity-50">
        <Sparkles size={17} /> {organize.isPending ? "파일을 살펴보는 중…" : "정리 제안 받기"}
      </button>
      {organize.data && (
        <div className="mt-5">
          <p className="leading-relaxed">{organize.data.summary}</p>
          {organize.data.suggestions.length > 0 && (
            <ul className="mt-4 space-y-3">
              {organize.data.suggestions.map((s) => (
                <li key={s.fileId} className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-4">
                  <p className="truncate font-semibold">{nameOf(s.fileId)}</p>
                  <p className="mt-1.5 flex flex-wrap gap-1">
                    {s.tags.map((t) => (
                      <span key={t} className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800 dark:bg-violet-900 dark:text-violet-200">#{t}</span>
                    ))}
                  </p>
                  <p className="mt-2 text-sm">{s.description}</p>
                  <p className="mt-1 text-xs text-[var(--dim)]">{s.reason}</p>
                  <button type="button" disabled={applied.has(s.fileId) || apply.isPending}
                    onClick={() => apply.mutate(s)}
                    className="mt-3 rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-40">
                    {applied.has(s.fileId) ? "적용됨" : "이 제안 적용"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {organize.data.cleanup.length > 0 && (
            <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-4">
              <p className="flex items-center gap-2 font-semibold">
                <Archive size={16} className="text-[var(--accent)]" /> 정리 팁
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--dim)]">
                {organize.data.cleanup.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
      <form className="mt-6" onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask.mutate(); }}>
        <label className="block text-sm font-semibold" htmlFor="ai-question">드라이브에 대해 물어보기</label>
        <div className="mt-2 flex gap-2">
          <input id="ai-question" value={question} onChange={(e) => setQuestion(e.target.value)}
            placeholder="예: 가장 큰 파일이 뭐야?" className={`${inputCls} min-w-0 flex-1`} {...FIELDS.aiAsk.question} />
          <button type="submit" disabled={ask.isPending || !question.trim()} className={`${primaryCls} shrink-0`}>
            {ask.isPending ? "생각 중…" : "질문"}
          </button>
        </div>
      </form>
      {ask.data && (
        <p className="mt-4 whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-4 leading-relaxed">
          {ask.data.answer}
        </p>
      )}
    </Modal>
  );
}
