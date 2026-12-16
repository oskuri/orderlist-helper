"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { 
  Plus, Download, Upload, Trash2, GripVertical, ListOrdered, Copy, Check, 
  ArrowUpToLine, Eraser, ChevronLeft, ChevronRight, AlertTriangle, Info, Search, 
  ExternalLink, X, Clock, FileSpreadsheet, SlidersHorizontal, CheckCircle2,
  Share2, Cloud, CloudOff, RefreshCw, Lock, Unlock, Calendar, Layers, Pencil, QrCode, Printer
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

// ――― Supabase クライアント初期化 ―――
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const supabase: SupabaseClient | null = (supabaseUrl && supabaseAnonKey) 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : null;

// ――― オートセーブ設定 ―――
const AUTOSAVE_DEBOUNCE_MS = 3000; // 手が止まってから3秒後に保存
const AUTOSAVE_MAX_WAIT_MS = 30000; // 連続操作中でも最大30秒ごとに一度保存

// ――― 定数・型定義 ―――
const COLUMNS = [
  { name: "OP", width: "w-12" },
  { name: "出番", width: "w-16" },
  { name: "選手名", width: "w-48" },
  { name: "会員番号", width: "w-24" },
  { name: "馬名", width: "w-48" },
  { name: "登録番号", width: "w-24" },
  { name: "所属", width: "w-64" },
  { name: "備考", width: "w-48" },
];

const COLUMN_COUNT = COLUMNS.length;

const COLOR_PALETTE = [
  "bg-sky-100 border-sky-300 text-sky-900",
  "bg-rose-100 border-rose-300 text-rose-900",
  "bg-amber-100 border-amber-300 text-amber-900",
  "bg-indigo-100 border-indigo-300 text-indigo-900",
  "bg-emerald-100 border-emerald-300 text-emerald-900",
  "bg-orange-100 border-orange-300 text-orange-900",
  "bg-purple-100 border-purple-300 text-purple-900",
  "bg-lime-100 border-lime-300 text-lime-900",
  "bg-cyan-100 border-cyan-300 text-cyan-900",
  "bg-fuchsia-100 border-fuchsia-300 text-fuchsia-900",
  "bg-yellow-100 border-yellow-300 text-yellow-900",
  "bg-blue-100 border-blue-300 text-blue-900",
  "bg-teal-100 border-teal-300 text-teal-900",
  "bg-pink-100 border-pink-300 text-pink-900",
];

type RowData = { id: string; values: string[] };
type TabData = {
  id: string;
  name: string;              // 短縮名（タブ表示名: 例 "#1_90"）
  date?: string;             // 日付（例 "2026/12/18"）
  startTime?: string;        // 競技開始時刻・日時補足（例 "9:00"）
  fullName?: string;         // 競技名（例 "第1競技 標準障害90"）
  entryDisplayName?: string; // エントリー表示名（例 "【12/18(金)】第1競技 標準障害90"）
  rows: RowData[];
};
type SearchResult = { tabId: string; tabName: string; rowIndex: number; row: RowData };

type ParsedCompetition = {
  shortName: string;
  date: string;
  startTime: string;
  fullName: string;
  entryDisplayName: string;
};

type IntervalWarning = {
  riderWarning?: { minGap: number; targetName: string };
  horseWarning?: { minGap: number; targetName: string };
};

type HoveredMatch = {
  type: "rider" | "horse";
  name: string;
} | null;

const createEmptyRows = (count: number): RowData[] =>
  Array.from({ length: count }, () => ({
    id: crypto.randomUUID(),
    values: Array(COLUMN_COUNT).fill(""),
  }));

// 過去の7列データを読み込んだ際も自動で8列に補完する互換性ヘルパー
const normalizeTabs = (rawTabs: TabData[] | undefined): TabData[] => {
  if (!Array.isArray(rawTabs)) return [];
  return rawTabs.map((tab) => ({
    ...tab,
    rows: Array.isArray(tab.rows)
      ? tab.rows.map((row) => {
          const vals = Array.isArray(row.values) ? [...row.values] : [];
          while (vals.length < COLUMN_COUNT) vals.push("");
          if (vals.length > COLUMN_COUNT) vals.length = COLUMN_COUNT;
          return { ...row, values: vals };
        })
      : createEmptyRows(100),
  }));
};

// 日付文字列の正規化（例: "2026-12-8" -> "2026/12/08"）
const normalizeDateStr = (raw: string): string => {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const ymd = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymd) {
    const [, y, m, d] = ymd;
    return `${y}/${m.padStart(2, "0")}/${d.padStart(2, "0")}`;
  }
  return trimmed;
};

// 日付フィルターボタン用の表示フォーマット（例: "2026/12/18" -> "12/18(金)"）
const formatDateLabel = (dateStr: string): string => {
  const m = dateStr.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const dt = new Date(year, month - 1, day);
    const dow = ["日", "月", "火", "水", "木", "金", "土"][dt.getDay()];
    return `${month}/${day}(${dow})`;
  }
  return dateStr;
};

// PDF出力用の日本語日付フォーマット（例: "2026/12/18" -> "2026年12月18日(金)"）
const formatFullJapaneseDate = (dateStr: string): string => {
  const m = (dateStr || "").trim().match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const dt = new Date(year, month - 1, day);
    const dow = ["日", "月", "火", "水", "木", "金", "土"][dt.getDay()];
    return `${year}年${month}月${day}日(${dow})`;
  }
  return dateStr;
};

// HTMLエスケープ（PDF描画用）
const escapeHtml = (str: string): string =>
  (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// タブ内の有効エントリー件数をカウント（選手名または馬名が入力されている行）
const countTabEntries = (tab: TabData): number =>
  tab.rows.filter(
    (r) => (r.values[2] || "").trim() !== "" || (r.values[4] || "").trim() !== ""
  ).length;

// PDF印刷対象となる行リストを抽出（出番振り直し後の末尾空行を除外しつつ、途中の空行は維持）
const getPrintableRows = (tab: TabData): RowData[] => {
  let lastIdx = -1;
  for (let i = tab.rows.length - 1; i >= 0; i--) {
    const vals = tab.rows[i].values;
    const hasContent =
      (vals[2] || "").trim() !== "" ||
      (vals[3] || "").trim() !== "" ||
      (vals[4] || "").trim() !== "" ||
      (vals[5] || "").trim() !== "" ||
      (vals[6] || "").trim() !== "" ||
      (vals[7] || "").trim() !== "";
    if (hasContent) {
      lastIdx = i;
      break;
    }
  }
  if (lastIdx === -1) return [];
  return tab.rows.slice(0, lastIdx + 1);
};

// タブ内の備考列に入力があるかどうかを判定
const tabHasRemarks = (tab: TabData): boolean =>
  getPrintableRows(tab).some((r) => (r.values[7] || "").trim() !== "");

// PDF用の競技名テキスト整形（日付が別途表示される場合、先頭の「【12/18(金)】」等の重複を除去）
const getCleanCompetitionTitle = (tab: TabData): string => {
  const raw = (tab.fullName || tab.entryDisplayName || tab.name || "").trim();
  if (tab.date && tab.date.trim() !== "") {
    const stripped = raw.replace(/^【\s*\d{1,2}\/\d{1,2}[^】]*】\s*/, "").trim();
    return stripped || raw;
  }
  return raw;
};

// ExcelのTSV貼り付けテキストから競技設定リストを解析する
const parseBulkCompetitionsTSV = (text: string): { items: ParsedCompetition[]; skippedCount: number } => {
  if (!text.trim()) return { items: [], skippedCount: 0 };

  const rawLines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const rows = rawLines
    .map((line) => line.split("\t").map((cell) => cell.trim()))
    .filter((cols) => cols.some((c) => c !== ""));

  if (rows.length === 0) return { items: [], skippedCount: 0 };

  let startIdx = 0;
  let dateIdx = -1;
  let timeIdx = -1;
  let entryIdx = -1;
  let nameIdx = -1;
  let shortIdx = -1;

  const firstRow = rows[0];
  const hasHeader = firstRow.some((cell) =>
    ["短縮名", "競技名", "エントリー表示名", "日付"].includes(cell)
  );

  if (hasHeader) {
    startIdx = 1;
    dateIdx = firstRow.findIndex((c) => c === "日付" || c.includes("日付"));
    timeIdx = firstRow.findIndex((c) => c.includes("開始時刻") || c === "時刻" || c === "開始時間");
    entryIdx = firstRow.findIndex((c) => c.includes("エントリー表示名"));
    nameIdx = firstRow.findIndex((c) => c === "競技名");
    shortIdx = firstRow.findIndex((c) => c.includes("短縮名"));

    if (shortIdx === -1) {
      shortIdx = firstRow.length - 1;
    }
  } else {
    const dateRegex = /^\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}$|^\d{1,2}[\/\-]\d{1,2}(\([月火水木金土日]\))?$/;
    const sampleRow = rows.find((r) => r.some((c) => dateRegex.test(c))) || rows[0];
    const detectedDateCol = sampleRow.findIndex((c) => dateRegex.test(c));

    if (detectedDateCol !== -1) {
      dateIdx = detectedDateCol;
      if (sampleRow.length >= detectedDateCol + 4) {
        entryIdx = detectedDateCol + 1;
        nameIdx = detectedDateCol + 2;
        shortIdx = detectedDateCol + 3;
      } else if (sampleRow.length === detectedDateCol + 3) {
        nameIdx = detectedDateCol + 1;
        shortIdx = detectedDateCol + 2;
      } else if (sampleRow.length === detectedDateCol + 2) {
        shortIdx = detectedDateCol + 1;
      } else {
        shortIdx = sampleRow.length - 1;
      }
    } else if (sampleRow.length === 1) {
      shortIdx = 0;
    } else if (sampleRow.length >= 6) {
      dateIdx = 2;
      entryIdx = 3;
      nameIdx = 4;
      shortIdx = 5;
    } else {
      shortIdx = sampleRow.length - 1;
      if (sampleRow.length >= 2) nameIdx = sampleRow.length - 2;
    }
  }

  const items: ParsedCompetition[] = [];
  let skippedCount = 0;

  for (let i = startIdx; i < rows.length; i++) {
    const cols = rows[i];
    const shortName = shortIdx >= 0 && shortIdx < cols.length ? cols[shortIdx] : "";
    if (!shortName) {
      skippedCount++;
      continue;
    }
    const rawDate = dateIdx >= 0 && dateIdx < cols.length ? cols[dateIdx] : "";
    const startTime = timeIdx >= 0 && timeIdx < cols.length ? cols[timeIdx] : "";
    const entryDisplayName = entryIdx >= 0 && entryIdx < cols.length ? cols[entryIdx] : "";
    const fullName = nameIdx >= 0 && nameIdx < cols.length ? cols[nameIdx] : "";

    items.push({
      shortName,
      date: normalizeDateStr(rawDate),
      startTime,
      fullName,
      entryDisplayName,
    });
  }

  return { items, skippedCount };
};

// タブの文字幅に応じたコンパクトなinput幅計算
const calcTabInputWidthCh = (name: string): number => {
  const charUnits = [...(name || "")].reduce(
    (acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 1.85 : 1.05),
    0
  );
  return Math.min(22, Math.max(5, Math.ceil(charUnits + 1)));
};

const HighlightMatch = ({ text, query }: { text: string; query: string }) => {
  if (!query) return <>{text}</>;
  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escapedQuery})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <span key={i} className="font-bold text-emerald-600 bg-emerald-100 px-0.5 rounded">
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
};

// ――― タブコンポーネント ―――
const SortableTab = ({ tab, isActive, isEditable, onSelect, onUpdateName, onDelete }: any) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: tab.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const tooltipText = tab.entryDisplayName || tab.fullName || tab.name;
  const widthCh = calcTabInputWidthCh(tab.name);

  return (
    <div
      ref={setNodeRef}
      style={style}
      title={tooltipText}
      {...(isEditable ? attributes : {})}
      {...(isEditable ? listeners : {})}
      onClick={() => onSelect(tab.id)}
      className={`shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-t-lg transition-all ${isEditable ? 'cursor-grab' : 'cursor-pointer'} ${
        isActive 
          ? "bg-white shadow-[0_-2px_8px_rgba(0,0,0,0.05)] border-t-2 border-emerald-500 relative z-10" 
          : "bg-slate-200 hover:bg-slate-300 text-slate-500"
      }`}
    >
      <input
        type="text"
        value={tab.name}
        style={{ width: `${widthCh}ch` }}
        onChange={(e) => onUpdateName(tab.id, e.target.value)}
        readOnly={!isEditable}
        onPointerDown={(e) => {
          if (isEditable) e.stopPropagation();
        }}
        onClick={(e) => {
          onSelect(tab.id);
          if (isEditable) e.stopPropagation();
        }}
        className={`bg-transparent outline-none font-semibold text-xs sm:text-sm ${
          isActive ? "text-emerald-900" : "text-slate-600"
        } ${isEditable ? 'cursor-text' : 'cursor-pointer'}`}
      />
      {isEditable && (
        <button 
          onClick={(e) => { e.stopPropagation(); onDelete(tab.id, tab.name); }} 
          onPointerDown={(e) => e.stopPropagation()}
          className="text-slate-400 hover:text-red-500 transition-colors p-0.5"
          title="タブを削除"
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
};

// ――― 行コンポーネント ―――
const SortableRow = ({ 
  row, 
  rowIndex, 
  isEditable,
  updateCell, 
  handlePaste, 
  duplicateColors, 
  intervalWarnings, 
  suggestions, 
  onContextMenu,
  hoveredMatch,
  onHoverCell,
  onLeaveCell
}: any) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: row.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  
  const [focusedCol, setFocusedCol] = useState<number | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState<number>(-1);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const rowWarning = intervalWarnings[rowIndex] as IntervalWarning | undefined;

  const isRiderMatchHovered = hoveredMatch?.type === "rider" && (row.values[2] || "").trim() !== "" && (row.values[2] || "").trim() === hoveredMatch.name;
  const isHorseMatchHovered = hoveredMatch?.type === "horse" && (row.values[4] || "").trim() !== "" && (row.values[4] || "").trim() === hoveredMatch.name;
  const isRowMatchHovered = isRiderMatchHovered || isHorseMatchHovered;

  useEffect(() => {
    if (dropdownRef.current && activeSuggestionIndex >= 0) {
      const container = dropdownRef.current;
      const activeItem = container.children[activeSuggestionIndex] as HTMLElement;
      if (activeItem) {
        const itemTop = activeItem.offsetTop;
        const itemBottom = itemTop + activeItem.clientHeight;
        const containerTop = container.scrollTop;
        const containerBottom = containerTop + container.clientHeight;

        if (itemTop < containerTop) {
          container.scrollTop = itemTop;
        } else if (itemBottom > containerBottom) {
          container.scrollTop = itemBottom - container.clientHeight;
        }
      }
    }
  }, [activeSuggestionIndex]);

  return (
    <tr 
      ref={setNodeRef} 
      data-row-index={rowIndex}
      style={style} 
      onContextMenu={(e) => isEditable && onContextMenu(e, rowIndex)}
      className={`border-b border-slate-100 transition-all duration-150 group ${
        isRowMatchHovered
          ? "bg-emerald-50/90 ring-2 ring-emerald-400 ring-inset z-20"
          : "bg-white hover:bg-slate-50/80"
      } ${focusedCol !== null ? "relative z-40" : "relative z-10"}`}
    >
      <td className="p-0 text-center">
        {isEditable ? (
          <button {...attributes} {...listeners} className="cursor-grab text-slate-300 hover:text-slate-500 opacity-50 group-hover:opacity-100 transition-opacity p-1">
            <GripVertical size={14} />
          </button>
        ) : (
          <div className="text-slate-200 p-1"><GripVertical size={14} /></div>
        )}
      </td>
      {row.values.map((val: string, colIndex: number) => {
        let styleColor = "bg-transparent";
        if (colIndex === 2 && duplicateColors.rider[val]) styleColor = duplicateColors.rider[val];
        if (colIndex === 4 && duplicateColors.horse[val]) styleColor = duplicateColors.horse[val];

        const isRiderWarning = colIndex === 2 && rowWarning?.riderWarning;
        const isHorseWarning = colIndex === 4 && rowWarning?.horseWarning;
        const warningInfo = isRiderWarning ? rowWarning?.riderWarning : isHorseWarning ? rowWarning?.horseWarning : null;

        const colSuggestions = (colIndex === 2 ? suggestions.riders : colIndex === 4 ? suggestions.horses : colIndex === 6 ? suggestions.affiliations : []);
        
        const filteredSuggestions = val.length > 0 
          ? colSuggestions.filter((s: string) => s !== val && s.toLowerCase().includes(val.toLowerCase())) 
          : [];

        const isThisCellHovered = (colIndex === 2 && isRiderMatchHovered) || (colIndex === 4 && isHorseMatchHovered);

        return (
          <td 
            key={colIndex} 
            className={`p-0 relative transition-colors ${styleColor} ${isThisCellHovered ? "ring-2 ring-emerald-600 bg-emerald-100" : ""}`}
            onMouseEnter={() => {
              if ((colIndex === 2 || colIndex === 4) && val.trim()) {
                onHoverCell(colIndex === 2 ? "rider" : "horse", val.trim());
              }
            }}
            onMouseLeave={() => {
              if (colIndex === 2 || colIndex === 4) {
                onLeaveCell();
              }
            }}
          >
            <div className="flex items-center w-full h-full relative">
              <input
                type="text"
                value={val}
                readOnly={!isEditable}
                onFocus={() => {
                  if(isEditable) {
                    setFocusedCol(colIndex);
                    setActiveSuggestionIndex(-1);
                  }
                }}
                onBlur={() => {
                  setFocusedCol(null);
                  setActiveSuggestionIndex(-1);
                }}
                onChange={(e) => {
                  updateCell(rowIndex, colIndex, e.target.value);
                  setActiveSuggestionIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (focusedCol === colIndex && filteredSuggestions.length > 0 && isEditable) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActiveSuggestionIndex((prev) => Math.min(prev + 1, filteredSuggestions.length - 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActiveSuggestionIndex((prev) => Math.max(prev - 1, 0));
                    } else if (e.key === "Enter") {
                      if (activeSuggestionIndex >= 0 && activeSuggestionIndex < filteredSuggestions.length) {
                        e.preventDefault();
                        updateCell(rowIndex, colIndex, filteredSuggestions[activeSuggestionIndex]);
                        setFocusedCol(null);
                      }
                    }
                  }
                }}
                onPaste={(e) => isEditable && handlePaste(e, rowIndex, colIndex)}
                className={`w-full h-full px-2 py-1 bg-transparent outline-none transition-all duration-150 text-slate-700 text-xs sm:text-sm ${
                  isEditable ? 'focus:bg-white focus:ring-2 focus:ring-emerald-400 focus:relative focus:z-10 cursor-text' : 'cursor-default'
                }`}
                autoComplete="off"
              />

              {warningInfo && (
                <div 
                  className="absolute right-1 top-1/2 -translate-y-1/2 z-20 flex items-center gap-0.5 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow shrink-0 pointer-events-none"
                  title={`近接出番警告: 前後の出番との間隔が${warningInfo.minGap}出番しかありません！`}
                >
                  <AlertTriangle size={10} />
                  <span>間隔 {warningInfo.minGap}</span>
                </div>
              )}
            </div>
            
            {focusedCol === colIndex && filteredSuggestions.length > 0 && isEditable && (
              <div ref={dropdownRef} className="absolute top-full left-0 w-full mt-0.5 bg-white border border-emerald-200 shadow-xl z-50 max-h-40 overflow-y-auto rounded-md flex flex-col overflow-hidden">
                {filteredSuggestions.map((suggestion: string, i: number) => {
                  const isActive = i === activeSuggestionIndex;
                  return (
                    <div
                      key={suggestion}
                      onMouseEnter={() => setActiveSuggestionIndex(i)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        updateCell(rowIndex, colIndex, suggestion);
                        setFocusedCol(null);
                      }}
                      className={`px-3 py-1.5 text-xs sm:text-sm cursor-pointer border-b border-slate-50 last:border-none transition-colors ${
                        isActive ? "bg-emerald-50 text-emerald-800 font-medium" : "text-slate-700 hover:bg-emerald-50 hover:text-emerald-800"
                      }`}
                    >
                      <HighlightMatch text={suggestion} query={val} />
                    </div>
                  );
                })}
              </div>
            )}
          </td>
        );
      })}
    </tr>
  );
};

// ――― メインアプリケーション ―――
export default function EditorPage() {
  const [tournamentId, setTournamentId] = useState<string>("");
  const [tournamentName, setTournamentName] = useState<string>("");
  const [tabs, setTabs] = useState<TabData[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("");
  
  // 編集モード・認証ステート
  const [isEditable, setIsEditable] = useState<boolean>(false);
  const [savedPassword, setSavedPassword] = useState<string>("");
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [inputPassword, setInputPassword] = useState<string>("");
  const [authError, setAuthError] = useState<boolean>(false);

  const [isLoaded, setIsLoaded] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saved" | "pending" | "saving" | "error" | "offline">("saved");

  // 共有＆QRコードモーダル用ステート
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const [isShareCopied, setIsShareCopied] = useState<boolean>(false);
  const [shareWithCurrentTab, setShareWithCurrentTab] = useState<boolean>(false);

  // 公開用PDF出力モーダル用ステート
  const [isPdfModalOpen, setIsPdfModalOpen] = useState<boolean>(false);
  const [pdfSelectedTabIds, setPdfSelectedTabIds] = useState<string[]>([]);
  const [pdfEditionLabel, setPdfEditionLabel] = useState<string>("");
  const [pdfRemarkMode, setPdfRemarkMode] = useState<"auto" | "show" | "hide">("auto");
  const [pdfRemarkOverrides, setPdfRemarkOverrides] = useState<Record<string, "show" | "hide">>({});
  const [pdfShowRegNumbers, setPdfShowRegNumbers] = useState<boolean>(true);
  const [pdfMinEntriesFilter, setPdfMinEntriesFilter] = useState<number>(1);

  // 日付フィルター＆競技一括設定・個別メタ編集ステート
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>("ALL");
  const [isBulkSetupOpen, setIsBulkSetupOpen] = useState<boolean>(false);
  const [bulkPasteText, setBulkPasteText] = useState<string>("");
  const [bulkApplyMode, setBulkApplyMode] = useState<"merge" | "replace">("merge");
  const [isEditingTabMeta, setIsEditingTabMeta] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  const tableWrapperRef = useRef<HTMLDivElement>(null);

  // 出番間隔閾値
  const [minIntervalThreshold, setMinIntervalThreshold] = useState<number>(5);
  const [isAnalyzerOpen, setIsAnalyzerOpen] = useState<boolean>(false);

  // ――― エコーバック防止＆上限つきデバウンス保存用の参照 ―――
  const clientIdRef = useRef<string>("");
  useEffect(() => {
    clientIdRef.current = crypto.randomUUID();
  }, []);

  const isRemoteUpdateRef = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUnsavedChangesRef = useRef<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const lastSavedSnapshotRef = useRef<string>("");

  const latestStateRef = useRef({
    tournamentId: "",
    tournamentName: "",
    tabs: [] as TabData[],
    activeTabId: "",
    minIntervalThreshold: 5,
    savedPassword: "",
    isEditable: false,
    isLoaded: false,
  });
  useEffect(() => {
    latestStateRef.current = {
      tournamentId,
      tournamentName,
      tabs,
      activeTabId,
      minIntervalThreshold,
      savedPassword,
      isEditable,
      isLoaded,
    };
  }, [tournamentId, tournamentName, tabs, activeTabId, minIntervalThreshold, savedPassword, isEditable, isLoaded]);

  // ホバー結び線ステート
  const [hoveredMatch, setHoveredMatch] = useState<HoveredMatch>(null);
  const [hoverBrackets, setHoverBrackets] = useState<{ top: number; height: number; gap: number }[]>([]);

  // 検索ステート
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState<boolean>(false);
  const [activeSearchSuggestionIndex, setActiveSearchSuggestionIndex] = useState<number>(-1);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; rowIndex: number | null; customText?: string }>({
    visible: false, x: 0, y: 0, rowIndex: null
  });

  const [modal, setModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string | React.ReactNode;
    type: "alert" | "confirm";
    confirmLabel?: string;
    confirmColor?: string;
    onConfirm?: () => void;
  }>({ isOpen: false, title: "", message: "", type: "alert" });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // 閲覧モード用の共有URL生成（?id=...&mode=view [&tab=...]）
  const shareUrl = useMemo(() => {
    if (!isLoaded || typeof window === "undefined" || !tournamentId) return "";
    const url = new URL("/editor", window.location.origin);
    url.searchParams.set("id", tournamentId);
    url.searchParams.set("mode", "view");
    if (shareWithCurrentTab && activeTabId) {
      url.searchParams.set("tab", activeTabId);
    }
    return url.toString();
  }, [isLoaded, tournamentId, shareWithCurrentTab, activeTabId]);

  // PDFモーダル用：日付ごとに競技をグルーピングした一覧とメタ情報
  const pdfGroupedTabs = useMemo(() => {
    const groupsMap = new Map<string, { dateKey: string; label: string; items: { tab: TabData; entryCount: number; hasRemarkData: boolean }[] }>();
    const dateOrder: string[] = [];

    // 日付順（未設定は末尾）、同じ日付内は現在のタブ順を維持
    const sortedDates = Array.from(
      new Set(tabs.map((t) => (t.date || "").trim()).filter((d) => d !== ""))
    ).sort();

    sortedDates.forEach((d) => {
      dateOrder.push(d);
      groupsMap.set(d, { dateKey: d, label: formatFullJapaneseDate(d), items: [] });
    });

    const hasUnset = tabs.some((t) => !(t.date || "").trim());
    if (hasUnset) {
      dateOrder.push("__UNSET__");
      groupsMap.set("__UNSET__", { dateKey: "__UNSET__", label: "日付未設定の競技", items: [] });
    }

    tabs.forEach((tab) => {
      const key = (tab.date || "").trim() || "__UNSET__";
      const group = groupsMap.get(key);
      if (group) {
        group.items.push({
          tab,
          entryCount: countTabEntries(tab),
          hasRemarkData: tabHasRemarks(tab),
        });
      }
    });

    return dateOrder.map((k) => groupsMap.get(k)!).filter(Boolean);
  }, [tabs]);

  // 各タブで実際にPDFに備考列を表示するかどうかの解決ヘルパー
  const shouldShowRemarkForTab = useCallback(
    (tab: TabData, hasRemarkData?: boolean): boolean => {
      const override = pdfRemarkOverrides[tab.id];
      if (override === "show") return true;
      if (override === "hide") return false;
      if (pdfRemarkMode === "show") return true;
      if (pdfRemarkMode === "hide") return false;
      return hasRemarkData !== undefined ? hasRemarkData : tabHasRemarks(tab);
    },
    [pdfRemarkMode, pdfRemarkOverrides]
  );

  // タイマー解除ヘルパー
  const clearAutosaveTimers = useCallback(() => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (maxWaitTimerRef.current) {
      clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
  }, []);

  // DBへの保存実行本体
  const flushSaveToSupabase = useCallback(async () => {
    clearAutosaveTimers();

    const state = latestStateRef.current;
    if (!supabase || !state.isLoaded || !state.isEditable || !state.tournamentId) return;

    const snapshotToSave = JSON.stringify({
      tabs: state.tabs,
      tournamentName: state.tournamentName,
      minIntervalThreshold: state.minIntervalThreshold,
      savedPassword: state.savedPassword,
    });

    if (snapshotToSave === lastSavedSnapshotRef.current) {
      hasUnsavedChangesRef.current = false;
      setSaveStatus("saved");
      return;
    }

    isSavingRef.current = true;
    setSaveStatus("saving");

    try {
      const { error } = await supabase.from("tournaments").upsert({
        id: state.tournamentId,
        name: state.tournamentName,
        data: {
          tabs: state.tabs,
          activeTabId: state.activeTabId,
          tournamentName: state.tournamentName,
          minIntervalThreshold: state.minIntervalThreshold,
          editPassword: state.savedPassword,
          lastUpdatedBy: clientIdRef.current,
        },
        updated_at: new Date().toISOString(),
      });

      if (error) {
        setSaveStatus("error");
      } else {
        lastSavedSnapshotRef.current = snapshotToSave;

        const latestNow = latestStateRef.current;
        const latestSnapshot = JSON.stringify({
          tabs: latestNow.tabs,
          tournamentName: latestNow.tournamentName,
          minIntervalThreshold: latestNow.minIntervalThreshold,
          savedPassword: latestNow.savedPassword,
        });

        if (latestSnapshot !== snapshotToSave) {
          hasUnsavedChangesRef.current = true;
          setSaveStatus("pending");
          autosaveTimerRef.current = setTimeout(() => {
            flushSaveToSupabase();
          }, AUTOSAVE_DEBOUNCE_MS);
        } else {
          hasUnsavedChangesRef.current = false;
          setSaveStatus("saved");
        }
      }
    } catch (e) {
      setSaveStatus("error");
    } finally {
      isSavingRef.current = false;
    }
  }, [clearAutosaveTimers]);

  // 1. 初期データ読込
  useEffect(() => {
    const initData = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const currentId = urlParams.get("id");
      const requestedMode = urlParams.get("mode");
      const requestedTab = urlParams.get("tab");

      if (!currentId) {
        window.location.href = "/";
        return;
      }
      setTournamentId(currentId);

      if (!supabase) {
        setSaveStatus("offline");
        setIsEditable(requestedMode !== "view");
        const saved = localStorage.getItem("equestrian-data-v3");
        if (saved) {
          try {
            const parsed = JSON.parse(saved);
            const normalized = normalizeTabs(parsed.tabs);
            setTabs(normalized);
            const targetTabId =
              requestedTab && normalized.some((t) => t.id === requestedTab)
                ? requestedTab
                : parsed.activeTabId || (normalized[0]?.id || "");
            setActiveTabId(targetTabId);
            setTournamentName(parsed.tournamentName || "");
            if (parsed.minIntervalThreshold !== undefined) setMinIntervalThreshold(parsed.minIntervalThreshold);
          } catch (e) { console.error(e); }
        } else {
          const initialTab = { id: crypto.randomUUID(), name: "第1競技", rows: createEmptyRows(100) };
          setTabs([initialTab]);
          setActiveTabId(initialTab.id);
        }
        setIsLoaded(true);
        return;
      }

      // Supabaseからデータ取得
      try {
        const { data } = await supabase
          .from("tournaments")
          .select("*")
          .eq("id", currentId)
          .single();

        if (data && data.data) {
          const payload = data.data;
          const loadedName = data.name || payload.tournamentName || "";
          const loadedTabs = normalizeTabs(payload.tabs);
          const loadedThreshold = payload.minIntervalThreshold !== undefined ? payload.minIntervalThreshold : 5;
          const dbPassword = payload.editPassword || "";

          setTournamentName(loadedName);
          setTabs(loadedTabs);
          const targetTabId =
            requestedTab && loadedTabs.some((t) => t.id === requestedTab)
              ? requestedTab
              : payload.activeTabId || (loadedTabs[0]?.id || "");
          setActiveTabId(targetTabId);
          setMinIntervalThreshold(loadedThreshold);
          setSavedPassword(dbPassword);

          lastSavedSnapshotRef.current = JSON.stringify({
            tabs: loadedTabs,
            tournamentName: loadedName,
            minIntervalThreshold: loadedThreshold,
            savedPassword: dbPassword,
          });

          const sessionPw = sessionStorage.getItem(`eq_auth_${currentId}`);
          if (requestedMode === "view") {
            setIsEditable(false);
          } else if (dbPassword === "" || sessionPw === dbPassword) {
            setIsEditable(true);
          } else {
            setIsEditable(false);
          }
        } else {
          window.location.href = "/";
        }
      } catch (err) {
        console.error("Supabase load error:", err);
      } finally {
        setIsLoaded(true);
      }
    };

    initData();
  }, []);

  // 2. リアルタイム同期（自分の保存エコー＆編集中データの巻き戻り防止つき）
  useEffect(() => {
    if (!supabase || !tournamentId) return;

    const channel = supabase
      .channel(`tournament:${tournamentId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tournaments", filter: `id=eq.${tournamentId}` },
        (payload) => {
          if (payload.new && payload.new.data) {
            const remoteData = payload.new.data;

            if (remoteData.lastUpdatedBy && remoteData.lastUpdatedBy === clientIdRef.current) {
              return;
            }

            if (latestStateRef.current.isEditable && (hasUnsavedChangesRef.current || isSavingRef.current)) {
              return;
            }

            isRemoteUpdateRef.current = true;
            const remoteName = payload.new.name || remoteData.tournamentName || "";
            const remoteTabs = remoteData.tabs ? normalizeTabs(remoteData.tabs) : undefined;
            const remoteThreshold = remoteData.minIntervalThreshold;

            setTournamentName(remoteName);
            if (remoteTabs) {
              setTabs(remoteTabs);
              setActiveTabId((prevId) =>
                remoteTabs.some((t: TabData) => t.id === prevId) ? prevId : (remoteTabs[0]?.id || "")
              );
            }
            if (remoteThreshold !== undefined) setMinIntervalThreshold(remoteThreshold);

            const currentState = latestStateRef.current;
            lastSavedSnapshotRef.current = JSON.stringify({
              tabs: remoteTabs || currentState.tabs,
              tournamentName: remoteName,
              minIntervalThreshold: remoteThreshold !== undefined ? remoteThreshold : currentState.minIntervalThreshold,
              savedPassword: remoteData.editPassword ?? currentState.savedPassword,
            });
            
            setTimeout(() => { isRemoteUpdateRef.current = false; }, 100);
          }
        }
      ).subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [tournamentId]);

  // 3-A. ローカルストレージ保存（0秒・即時保存）
  useEffect(() => {
    if (!isLoaded) return;
    localStorage.setItem("equestrian-data-v3", JSON.stringify({ tabs, activeTabId, tournamentName, minIntervalThreshold }));
  }, [tabs, activeTabId, tournamentName, minIntervalThreshold, isLoaded]);

  // 3-B. Supabaseオートセーブ予約（3秒デバウンス ＋ 最大30秒上限つき）
  useEffect(() => {
    if (!isLoaded || !isEditable || isRemoteUpdateRef.current || !supabase || !tournamentId) return;

    const currentSnapshot = JSON.stringify({
      tabs,
      tournamentName,
      minIntervalThreshold,
      savedPassword,
    });

    if (currentSnapshot === lastSavedSnapshotRef.current) {
      clearAutosaveTimers();
      hasUnsavedChangesRef.current = false;
      if (!isSavingRef.current) setSaveStatus("saved");
      return;
    }

    hasUnsavedChangesRef.current = true;
    if (!isSavingRef.current) {
      setSaveStatus("pending");
    }

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = setTimeout(() => {
      flushSaveToSupabase();
    }, AUTOSAVE_DEBOUNCE_MS);

    if (!maxWaitTimerRef.current) {
      maxWaitTimerRef.current = setTimeout(() => {
        maxWaitTimerRef.current = null;
        flushSaveToSupabase();
      }, AUTOSAVE_MAX_WAIT_MS);
    }
  }, [tabs, tournamentName, minIntervalThreshold, isLoaded, isEditable, tournamentId, savedPassword, clearAutosaveTimers, flushSaveToSupabase]);

  // 3-C. 別タブ・別アプリへ画面を切り替えた際の自動フラッシュ保存
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && hasUnsavedChangesRef.current) {
        flushSaveToSupabase();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      clearAutosaveTimers();
    };
  }, [flushSaveToSupabase, clearAutosaveTimers]);

  useEffect(() => {
    const handleClickOutside = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    window.addEventListener("click", handleClickOutside);
    return () => window.removeEventListener("click", handleClickOutside);
  }, []);

  // 日付一覧とフィルター済みタブの算出
  const availableDates = useMemo(() => {
    const set = new Set<string>();
    tabs.forEach((t) => {
      if (t.date && t.date.trim() !== "") set.add(t.date.trim());
    });
    return Array.from(set).sort();
  }, [tabs]);

  const datelessTabCount = useMemo(() => {
    return tabs.filter((t) => !t.date || t.date.trim() === "").length;
  }, [tabs]);

  const visibleTabs = useMemo(() => {
    if (selectedDateFilter === "ALL") return tabs;
    if (selectedDateFilter === "UNSET") return tabs.filter((t) => !t.date || t.date.trim() === "");
    return tabs.filter((t) => (t.date || "").trim() === selectedDateFilter);
  }, [tabs, selectedDateFilter]);

  useEffect(() => {
    if (selectedDateFilter === "ALL") return;
    if (selectedDateFilter === "UNSET" && datelessTabCount === 0) {
      setSelectedDateFilter("ALL");
      return;
    }
    if (selectedDateFilter !== "UNSET" && !availableDates.includes(selectedDateFilter)) {
      setSelectedDateFilter("ALL");
    }
  }, [availableDates, datelessTabCount, selectedDateFilter]);

  useEffect(() => {
    if (isLoaded && tabs.length > 0 && !tabs.some((t) => t.id === activeTabId)) {
      setActiveTabId(tabs[0].id);
    }
  }, [isLoaded, tabs, activeTabId]);

  useEffect(() => {
    setIsEditingTabMeta(false);
  }, [activeTabId]);

  const parsedBulkResult = useMemo(() => parseBulkCompetitionsTSV(bulkPasteText), [bulkPasteText]);

  const activeTab = tabs.find((t) => t.id === activeTabId);

  const activeTabEntryCount = useMemo(() => {
    if (!activeTab) return 0;
    return countTabEntries(activeTab);
  }, [activeTab]);

  // 認証関連ハンドラー
  const handleAuthSubmit = () => {
    if (inputPassword === savedPassword) {
      setIsEditable(true);
      setIsAuthModalOpen(false);
      setAuthError(false);
      sessionStorage.setItem(`eq_auth_${tournamentId}`, inputPassword);
    } else {
      setAuthError(true);
    }
  };

  const handleToggleMode = async () => {
    if (isEditable) {
      if (hasUnsavedChangesRef.current) {
        await flushSaveToSupabase();
      }
      setIsEditable(false);
      setIsEditingTabMeta(false);
      sessionStorage.removeItem(`eq_auth_${tournamentId}`);
    } else {
      if (!savedPassword) setIsEditable(true);
      else setIsAuthModalOpen(true);
    }
  };

  const handleNavigateHome = async () => {
    if (hasUnsavedChangesRef.current) {
      await flushSaveToSupabase();
    }
    window.location.href = "/";
  };

  const closeModal = () => setModal((prev) => ({ ...prev, isOpen: false }));

  const showAlert = (title: string, message: string) => {
    setModal({ isOpen: true, title, message, type: "alert" });
  };

  const showConfirm = (title: string, message: string | React.ReactNode, confirmLabel: string, confirmColor: string, onConfirm: () => void) => {
    setModal({ isOpen: true, title, message, type: "confirm", confirmLabel, confirmColor, onConfirm });
  };

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setIsShareCopied(true);
      setTimeout(() => setIsShareCopied(false), 2000);
    } catch (e) {
      showAlert("エラー", "URLのコピーに失敗しました。");
    }
  };

  const handleSelectDateFilter = (filterValue: string) => {
    setSelectedDateFilter(filterValue);
    let nextVisible = tabs;
    if (filterValue === "UNSET") {
      nextVisible = tabs.filter((t) => !t.date || t.date.trim() === "");
    } else if (filterValue !== "ALL") {
      nextVisible = tabs.filter((t) => (t.date || "").trim() === filterValue);
    }
    if (nextVisible.length > 0 && !nextVisible.some((t) => t.id === activeTabId)) {
      setActiveTabId(nextVisible[0].id);
      if (tabContainerRef.current) tabContainerRef.current.scrollLeft = 0;
    }
  };

  const addTab = () => {
    if (!isEditable) return;
    const assignedDate =
      selectedDateFilter !== "ALL" && selectedDateFilter !== "UNSET"
        ? selectedDateFilter
        : undefined;
    const newTab: TabData = {
      id: crypto.randomUUID(),
      name: `新競技 ${tabs.length + 1}`,
      date: assignedDate,
      rows: createEmptyRows(100),
    };
    setTabs([...tabs, newTab]);
    setActiveTabId(newTab.id);
    setTimeout(() => scrollTabs("right"), 100);
  };

  const updateTabName = (id: string, name: string) => {
    if (!isEditable) return;
    setTabs(tabs.map((t) => (t.id === id ? { ...t, name } : t)));
  };

  const updateTabMetaById = (tabId: string, fields: Partial<Pick<TabData, "date" | "startTime" | "fullName" | "entryDisplayName">>) => {
    if (!isEditable) return;
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, ...fields } : t)));
  };

  const updateActiveTabMeta = (fields: Partial<Pick<TabData, "date" | "startTime" | "fullName" | "entryDisplayName">>) => {
    if (!isEditable || !activeTab) return;
    updateTabMetaById(activeTabId, fields);
  };

  // ――― PDF出力モーダル関連ハンドラー ―――
  const handleOpenPdfModal = () => {
    // すでに選択状態があり有効なタブが含まれていればそれを維持、初回はエントリー1件以上の競技（なければ現在のタブ）を自動選択
    const validExisting = pdfSelectedTabIds.filter((id) => tabs.some((t) => t.id === id));
    if (validExisting.length > 0) {
      setPdfSelectedTabIds(validExisting);
    } else {
      const establishedIds = tabs.filter((t) => countTabEntries(t) >= 1).map((t) => t.id);
      setPdfSelectedTabIds(establishedIds.length > 0 ? establishedIds : activeTabId ? [activeTabId] : []);
    }
    setIsPdfModalOpen(true);
  };

  const handleTogglePdfTab = (tabId: string) => {
    setPdfSelectedTabIds((prev) =>
      prev.includes(tabId) ? prev.filter((id) => id !== tabId) : [...prev, tabId]
    );
  };

  const handleTogglePdfDateGroup = (groupTabIds: string[]) => {
    const allSelected = groupTabIds.every((id) => pdfSelectedTabIds.includes(id));
    if (allSelected) {
      setPdfSelectedTabIds((prev) => prev.filter((id) => !groupTabIds.includes(id)));
    } else {
      setPdfSelectedTabIds((prev) => Array.from(new Set([...prev, ...groupTabIds])));
    }
  };

  const handleSelectPdfByMinEntries = (minCount: number) => {
    setPdfMinEntriesFilter(minCount);
    const matched = tabs.filter((t) => countTabEntries(t) >= minCount).map((t) => t.id);
    setPdfSelectedTabIds(matched);
  };

  const handleToggleRemarkOverride = (tab: TabData, hasRemarkData: boolean) => {
    const currentlyShown = shouldShowRemarkForTab(tab, hasRemarkData);
    setPdfRemarkOverrides((prev) => ({
      ...prev,
      [tab.id]: currentlyShown ? "hide" : "show",
    }));
  };

  const handleFillCurrentTimestampEdition = () => {
    const now = new Date();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    setPdfEditionLabel(`${m}/${d} ${hh}:${mm}版`);
  };

  // A4縦・公開用出番表のHTML生成＆ブラウザ印刷/PDFダイアログ起動
  const handleExecutePdfPrint = () => {
    // 日付順・タブ順（pdfGroupedTabsの並び順）で選択された競技を抽出
    const orderedSelectedTabs: TabData[] = [];
    pdfGroupedTabs.forEach((group) => {
      group.items.forEach(({ tab }) => {
        if (pdfSelectedTabIds.includes(tab.id)) {
          orderedSelectedTabs.push(tab);
        }
      });
    });

    if (orderedSelectedTabs.length === 0) {
      showAlert("出力対象エラー", "PDFに出力する競技を1つ以上チェックしてください。");
      return;
    }

    const safeTournamentName = escapeHtml(tournamentName.trim() || "");
    const safeEdition = escapeHtml(pdfEditionLabel.trim());

    const sectionsHtml = orderedSelectedTabs
      .map((tab) => {
        const printableRows = getPrintableRows(tab);
        const entryCount = countTabEntries(tab);
        const showRemark = shouldShowRemarkForTab(tab);
        const compTitle = escapeHtml(getCleanCompetitionTitle(tab));

        const datePart = tab.date ? formatFullJapaneseDate(tab.date) : "";
        const timePart = (tab.startTime || "").trim();
        const dateTimeDisplay = [datePart, timePart].filter(Boolean).join("  ");

        // 列定義とA4縦(約190mm幅)に最適化した列幅配分
        const cols: { index: number; label: string; width: string; align: "left" | "center" }[] = [];
        if (pdfShowRegNumbers && showRemark) {
          cols.push(
            { index: 0, label: "OP", width: "4.5%", align: "center" },
            { index: 1, label: "出番", width: "5.5%", align: "center" },
            { index: 2, label: "選手名", width: "18%", align: "left" },
            { index: 3, label: "会員番号", width: "9%", align: "center" },
            { index: 4, label: "馬名", width: "20%", align: "left" },
            { index: 5, label: "登録番号", width: "9%", align: "center" },
            { index: 6, label: "所属", width: "20%", align: "left" },
            { index: 7, label: "備考", width: "14%", align: "left" }
          );
        } else if (pdfShowRegNumbers && !showRemark) {
          cols.push(
            { index: 0, label: "OP", width: "5%", align: "center" },
            { index: 1, label: "出番", width: "6%", align: "center" },
            { index: 2, label: "選手名", width: "21%", align: "left" },
            { index: 3, label: "会員番号", width: "9.5%", align: "center" },
            { index: 4, label: "馬名", width: "23%", align: "left" },
            { index: 5, label: "登録番号", width: "9.5%", align: "center" },
            { index: 6, label: "所属", width: "26%", align: "left" }
          );
        } else if (!pdfShowRegNumbers && showRemark) {
          cols.push(
            { index: 0, label: "OP", width: "5%", align: "center" },
            { index: 1, label: "出番", width: "6.5%", align: "center" },
            { index: 2, label: "選手名", width: "22%", align: "left" },
            { index: 4, label: "馬名", width: "24.5%", align: "left" },
            { index: 6, label: "所属", width: "25%", align: "left" },
            { index: 7, label: "備考", width: "17%", align: "left" }
          );
        } else {
          cols.push(
            { index: 0, label: "OP", width: "5.5%", align: "center" },
            { index: 1, label: "出番", width: "7%", align: "center" },
            { index: 2, label: "選手名", width: "26.5%", align: "left" },
            { index: 4, label: "馬名", width: "29%", align: "left" },
            { index: 6, label: "所属", width: "32%", align: "left" }
          );
        }

        const colgroupHtml = `<colgroup>${cols
          .map((c) => `<col style="width:${c.width};" />`)
          .join("")}</colgroup>`;

        const theadHtml = `<thead><tr>${cols
          .map(
            (c) =>
              `<th class="align-${c.align}">${escapeHtml(c.label)}</th>`
          )
          .join("")}</tr></thead>`;

        const tbodyRowsHtml =
          printableRows.length === 0
            ? `<tr><td colspan="${cols.length}" class="empty-row">現在エントリーはありません</td></tr>`
            : printableRows
                .map((row) => {
                  const cells = cols
                    .map((c) => {
                      const rawVal = (row.values[c.index] || "").trim();
                      const extraClass =
                        c.index === 1
                          ? "order-cell"
                          : c.index === 3 || c.index === 5
                          ? "num-cell"
                          : c.index === 2 || c.index === 4
                          ? "name-cell"
                          : "";
                      return `<td class="align-${c.align} ${extraClass}">${escapeHtml(rawVal)}</td>`;
                    })
                    .join("");
                  return `<tr>${cells}</tr>`;
                })
                .join("");

        return `
          <section class="comp-page">
            <div class="header-top">
              <div class="tournament-title">${safeTournamentName}</div>
              ${
                safeEdition
                  ? `<div class="edition-badge">${safeEdition}</div>`
                  : ""
              }
            </div>
            <div class="header-main">
              <h1 class="comp-title">${compTitle}</h1>
              <div class="comp-meta">
                ${
                  dateTimeDisplay
                    ? `<span class="meta-item">日時：<strong>${escapeHtml(dateTimeDisplay)}</strong></span>`
                    : ""
                }
                <span class="meta-item">エントリー：<strong>${entryCount}</strong></span>
              </div>
            </div>
            <table class="order-table">
              ${colgroupHtml}
              ${theadHtml}
              <tbody>${tbodyRowsHtml}</tbody>
            </table>
          </section>
        `;
      })
      .join("");

    const fileTitleParts = [
      tournamentName.trim() || "出番表",
      orderedSelectedTabs.length === 1 ? orderedSelectedTabs[0].name : `出番表_${orderedSelectedTabs.length}競技`,
      pdfEditionLabel.trim() ? pdfEditionLabel.trim().replace(/[\/\\:*?"<>|]/g, "-") : "",
    ].filter(Boolean);
    const pdfDocumentTitle = fileTitleParts.join("_");

    const fullHtml = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(pdfDocumentTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 11mm 10mm 12mm 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #ffffff;
      font-family: "Hiragino Kaku Gothic ProN", "Hiragino Sans", "BIZ UDPGothic", "Yu Gothic", "Meiryo", sans-serif;
      font-size: 9pt;
      line-height: 1.35;
    }
    .comp-page {
      page-break-after: always;
      break-after: page;
      width: 100%;
    }
    .comp-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .header-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      min-height: 22px;
      margin-bottom: 3px;
    }
    .tournament-title {
      font-size: 10pt;
      font-weight: 700;
      color: #334155;
      padding-top: 2px;
    }
    .edition-badge {
      display: inline-block;
      border: 2px solid #0f172a;
      background-color: #fef3c7;
      color: #0f172a;
      font-size: 10.5pt;
      font-weight: 800;
      padding: 3px 11px;
      border-radius: 4px;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .header-main {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 5px;
      margin-bottom: 8px;
    }
    .comp-title {
      margin: 0;
      font-size: 15.5pt;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: 0.01em;
    }
    .comp-meta {
      display: flex;
      align-items: center;
      gap: 14px;
      font-size: 9.5pt;
      color: #1e293b;
    }
    .order-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .order-table thead {
      display: table-header-group;
    }
    .order-table tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .order-table th {
      background-color: #1e293b;
      color: #ffffff;
      font-size: 8.5pt;
      font-weight: 700;
      padding: 4.5px 5px;
      border: 1px solid #1e293b;
    }
    .order-table td {
      font-size: 8.8pt;
      padding: 4px 5px;
      border: 1px solid #cbd5e1;
      vertical-align: middle;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    .order-table tbody tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    .align-center {
      text-align: center;
    }
    .align-left {
      text-align: left;
    }
    .order-cell {
      font-weight: 700;
      font-size: 9.2pt;
    }
    .name-cell {
      font-weight: 600;
    }
    .num-cell {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 8.3pt;
      color: #334155;
    }
    .empty-row {
      text-align: center;
      padding: 18px !important;
      color: #64748b;
    }
  </style>
</head>
<body>
  ${sectionsHtml}
</body>
</html>`;

    let iframe = document.getElementById("order-list-pdf-iframe") as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "order-list-pdf-iframe";
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentWindow?.document;
    const printWin = iframe.contentWindow;
    if (!doc || !printWin) {
      showAlert("エラー", "PDF印刷プレビューの起動に失敗しました。");
      return;
    }

    doc.open();
    doc.write(fullHtml);
    doc.close();

    // PDF保存時のデフォルトファイル名として反映されるよう一時的にdocument.titleを設定
    const originalTitle = document.title;
    document.title = pdfDocumentTitle;

    setTimeout(() => {
      printWin.focus();
      printWin.print();
      setTimeout(() => {
        document.title = originalTitle;
      }, 1000);
    }, 200);
  };

  const handleApplyBulkCompetitions = () => {
    if (!isEditable || parsedBulkResult.items.length === 0) return;

    const executeApply = () => {
      if (bulkApplyMode === "replace") {
        const newTabs: TabData[] = parsedBulkResult.items.map((item) => ({
          id: crypto.randomUUID(),
          name: item.shortName,
          date: item.date || undefined,
          startTime: item.startTime || undefined,
          fullName: item.fullName || undefined,
          entryDisplayName: item.entryDisplayName || undefined,
          rows: createEmptyRows(100),
        }));
        setTabs(newTabs);
        setSelectedDateFilter("ALL");
        setActiveTabId(newTabs[0].id);
      } else {
        const usedIds = new Set<string>();
        const mergedFromPaste: TabData[] = parsedBulkResult.items.map((item) => {
          const existing = tabs.find(
            (t) => !usedIds.has(t.id) && t.name.trim() === item.shortName.trim()
          );
          if (existing) {
            usedIds.add(existing.id);
            return {
              ...existing,
              name: item.shortName,
              date: item.date || existing.date,
              startTime: item.startTime || existing.startTime,
              fullName: item.fullName || existing.fullName,
              entryDisplayName: item.entryDisplayName || existing.entryDisplayName,
            };
          }
          return {
            id: crypto.randomUUID(),
            name: item.shortName,
            date: item.date || undefined,
            startTime: item.startTime || undefined,
            fullName: item.fullName || undefined,
            entryDisplayName: item.entryDisplayName || undefined,
            rows: createEmptyRows(100),
          };
        });

        const remainingWithData = tabs.filter((t) => {
          if (usedIds.has(t.id)) return false;
          const hasAnyCellData = t.rows.some((r) => r.values.some((v) => (v || "").trim() !== ""));
          return hasAnyCellData;
        });

        const nextTabs = [...mergedFromPaste, ...remainingWithData];
        setTabs(nextTabs);
        setSelectedDateFilter("ALL");
        if (!nextTabs.some((t) => t.id === activeTabId)) {
          setActiveTabId(nextTabs[0].id);
        }
      }

      setIsBulkSetupOpen(false);
      setBulkPasteText("");
    };

    const existingHasData = tabs.some((t) =>
      t.rows.some((r) => r.values.some((v) => (v || "").trim() !== ""))
    );

    if (bulkApplyMode === "replace" && existingHasData) {
      showConfirm(
        "すべて新規タブで置き換え確認",
        "現在入力されている出番データがすべて消去され、貼り付けた競技リストで新しく作り直されます。\n本当によろしいですか？",
        "置き換える",
        "bg-red-600 hover:bg-red-700",
        executeApply
      );
    } else {
      executeApply();
    }
  };

  const requestDeleteTab = (id: string, name: string) => {
    if (!isEditable) return;
    if (tabs.length === 1) {
      showAlert("削除エラー", "最後のタブは削除できません。");
      return;
    }
    showConfirm(
      "タブの削除確認",
      `「${name}」を削除しますか？\nこのタブのデータは完全に失われます。`,
      "削除する", "bg-red-600 hover:bg-red-700",
      () => {
        const newTabs = tabs.filter((t) => t.id !== id);
        setTabs(newTabs);
        if (activeTabId === id) {
          const remainingVisible = visibleTabs.filter((t) => t.id !== id);
          setActiveTabId(remainingVisible[0]?.id || newTabs[0].id);
        }
      }
    );
  };

  const exportJSON = () => {
    const dataObj = { tabs, activeTabId, tournamentName, minIntervalThreshold };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(dataObj));
    const a = document.createElement("a");
    a.href = dataStr;
    a.download = `${tournamentName || "Order-list"}-settings.json`;
    a.click();
  };

  const exportCSV = () => {
    let csvContent = "\uFEFF競技名(短縮),正式競技名,日付,OP,出番,選手名,会員番号,馬名,登録番号,所属,備考\n";
    tabs.forEach((tab) => {
      tab.rows.forEach((row) => {
        const hasData = row.values.some((v) => v.trim() !== "");
        if (hasData) {
          const formal = tab.entryDisplayName || tab.fullName || tab.name;
          const rowStr = [tab.name, formal, tab.date || "", ...row.values]
            .map((v) => `"${(v || "").replace(/"/g, '""')}"`)
            .join(",");
          csvContent += rowStr + "\n";
        }
      });
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${tournamentName || "大会出番表"}_一括データ.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const importData = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isEditable) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        const normalized = normalizeTabs(parsed.tabs);
        setTabs(normalized);
        setSelectedDateFilter("ALL");
        setActiveTabId(parsed.activeTabId || (normalized[0]?.id || ""));
        setTournamentName(parsed.tournamentName || "");
      } catch (err) {
        showAlert("エラー", "ファイルの読み込みに失敗しました。");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const requestClearAllData = () => {
    if (!isEditable) return;
    showConfirm(
      "全データのクリア確認",
      "全てのタブのデータを削除し、初期状態に戻します。\n本当によろしいですか？",
      "全データ消去", "bg-red-600 hover:bg-red-700",
      () => {
        const initialTab = { id: crypto.randomUUID(), name: "第1競技", rows: createEmptyRows(100) };
        setTabs([initialTab]);
        setSelectedDateFilter("ALL");
        setActiveTabId(initialTab.id);
        setTournamentName("");
      }
    );
  };

  const requestClearCurrentTab = () => {
    if (!isEditable || !activeTab) return;
    showConfirm(
      "タブデータの消去確認",
      `「${activeTab.name}」のデータをすべて消去し、空行に戻します。\n本当によろしいですか？`,
      "データを消去", "bg-red-600 hover:bg-red-700",
      () => {
        setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: createEmptyRows(100) } : t)));
      }
    );
  };

  const scrollTabs = (direction: "left" | "right") => {
    if (tabContainerRef.current) {
      const scrollAmount = 300;
      tabContainerRef.current.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth"
      });
    }
  };

  const updateCell = (rowIndex: number, colIndex: number, value: string) => {
    if (!isEditable || !activeTab) return;
    const newRows = activeTab.rows.map((r, idx) => {
      if (idx !== rowIndex) return r;
      const newValues = [...r.values];
      newValues[colIndex] = value;
      return { ...r, values: newValues };
    });
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>, startRow: number, startCol: number) => {
    e.preventDefault();
    if (!isEditable || !activeTab) return;

    const pasteData = e.clipboardData.getData("text");
    const pasteRows = pasteData.split("\n").map((row) => row.split("\t"));
    const newRows = activeTab.rows.map((r) => ({ ...r, values: [...r.values] }));

    pasteRows.forEach((row, rIdx) => {
      if (startRow + rIdx >= newRows.length) return;
      row.forEach((cellVal, cIdx) => {
        if (startCol + cIdx < COLUMN_COUNT) {
          newRows[startRow + rIdx].values[startCol + cIdx] = cellVal.replace(/\r/g, "");
        }
      });
    });
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
  };

  const renumberOrder = () => {
    if (!isEditable || !activeTab) return;
    const newRows = activeTab.rows.map((row, idx) => {
      const newValues = [...row.values];
      newValues[1] = (idx + 1).toString();
      return { ...row, values: newValues };
    });
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
  };

  const copyToClipboard = async () => {
    if (!activeTab) return;
    let lastValidRowIndex = -1;
    for (let i = activeTab.rows.length - 1; i >= 0; i--) {
      if ((activeTab.rows[i].values[2] || "").trim() !== "") {
        lastValidRowIndex = i;
        break;
      }
    }
    if (lastValidRowIndex === -1) {
      showAlert("コピーエラー", "コピーできるデータ（選手名）がありません。");
      return;
    }
    const rowsToCopy = activeTab.rows.slice(0, lastValidRowIndex + 1);
    const rowStrings = rowsToCopy.map((row) => row.values.join("\t"));
    const copyString = rowStrings.join("\n");
    try {
      await navigator.clipboard.writeText(copyString);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      showAlert("エラー", "クリップボードへのコピーに失敗しました。");
    }
  };

  const handleContextMenu = (e: React.MouseEvent, rowIndex: number, customText?: string) => {
    if (!isEditable) return;
    e.preventDefault();
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, rowIndex: rowIndex, customText: customText });
  };

  const handleCopySingleRow = async () => {
    if (contextMenu.customText !== undefined) {
      try {
        await navigator.clipboard.writeText(contextMenu.customText);
      } catch (err) {
        showAlert("エラー", "コピーに失敗しました。");
      }
    } else if (contextMenu.rowIndex !== null && activeTab) {
      const targetRow = activeTab.rows[contextMenu.rowIndex];
      const copyString = targetRow.values.join("\t");
      try {
        await navigator.clipboard.writeText(copyString);
      } catch (err) {
        showAlert("エラー", "コピーに失敗しました。");
      }
    }
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleInsertRowAbove = () => {
    if (contextMenu.rowIndex === null || !activeTab || !isEditable) return;
    const newEmptyRow = { id: crypto.randomUUID(), values: Array(COLUMN_COUNT).fill("") };
    const newRows = [...activeTab.rows];
    newRows.splice(contextMenu.rowIndex, 0, newEmptyRow);
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleDeleteSingleRow = () => {
    if (contextMenu.rowIndex === null || !activeTab || !isEditable) return;
    const newRows = activeTab.rows.filter((_, idx) => idx !== contextMenu.rowIndex);
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleRowDragEnd = (event: any) => {
    if (!isEditable) return;
    const { active, over } = event;
    if (over && active.id !== over.id && activeTab) {
      const oldIndex = activeTab.rows.findIndex((r) => r.id === active.id);
      const newIndex = activeTab.rows.findIndex((r) => r.id === over.id);
      const newRows = arrayMove(activeTab.rows, oldIndex, newIndex);
      setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
    }
  };

  const handleTabDragEnd = (event: any) => {
    if (!isEditable) return;
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = tabs.findIndex((t) => t.id === active.id);
      const newIndex = tabs.findIndex((t) => t.id === over.id);
      setTabs(arrayMove(tabs, oldIndex, newIndex));
    }
  };

  const handleHoverCell = useCallback((type: "rider" | "horse", name: string) => {
    setHoveredMatch({ type, name });
  }, []);

  const handleLeaveCell = useCallback(() => {
    setHoveredMatch(null);
    setHoverBrackets([]);
  }, []);

  useEffect(() => {
    if (!hoveredMatch || !activeTab || !tableBodyRef.current || !tableWrapperRef.current) {
      setHoverBrackets([]);
      return;
    }

    const colIdx = hoveredMatch.type === "rider" ? 2 : 4;
    const matchingRowIndices: number[] = [];

    activeTab.rows.forEach((r, idx) => {
      if ((r.values[colIdx] || "").trim() === hoveredMatch.name) {
        matchingRowIndices.push(idx);
      }
    });

    if (matchingRowIndices.length <= 1) {
      setHoverBrackets([]);
      return;
    }

    const rowEls = tableBodyRef.current.querySelectorAll("tr[data-row-index]");
    const wrapperRect = tableWrapperRef.current.getBoundingClientRect();
    const scrollTop = tableWrapperRef.current.scrollTop;
    const brackets: { top: number; height: number; gap: number }[] = [];

    for (let i = 0; i < matchingRowIndices.length - 1; i++) {
      const r1 = matchingRowIndices[i];
      const r2 = matchingRowIndices[i + 1];
      const el1 = rowEls[r1] as HTMLElement;
      const el2 = rowEls[r2] as HTMLElement;

      if (el1 && el2) {
        const rect1 = el1.getBoundingClientRect();
        const rect2 = el2.getBoundingClientRect();

        const top1 = (rect1.top - wrapperRect.top) + scrollTop + rect1.height / 2;
        const top2 = (rect2.top - wrapperRect.top) + scrollTop + rect2.height / 2;
        const height = top2 - top1;
        const gap = r2 - r1 - 1;

        brackets.push({ top: top1, height, gap });
      }
    }
    setHoverBrackets(brackets);
  }, [hoveredMatch, activeTab]);

  const { duplicateColors, intervalWarnings, tournamentAnalytics } = useMemo(() => {
    if (!activeTab) return { duplicateColors: { rider: {}, horse: {} }, intervalWarnings: {}, tournamentAnalytics: [] };

    const riderCounts: Record<string, number> = {};
    const horseCounts: Record<string, number> = {};

    activeTab.rows.forEach((r) => {
      const rider = (r.values[2] || "").trim();
      const horse = (r.values[4] || "").trim();
      if (rider) riderCounts[rider] = (riderCounts[rider] || 0) + 1;
      if (horse) horseCounts[horse] = (horseCounts[horse] || 0) + 1;
    });

    const riderColors: Record<string, string> = {};
    const horseColors: Record<string, string> = {};
    let colorIdx = 0;

    Object.keys(riderCounts).forEach((k) => {
      if (riderCounts[k] > 1) riderColors[k] = COLOR_PALETTE[(colorIdx++) % COLOR_PALETTE.length];
    });
    Object.keys(horseCounts).forEach((k) => {
      if (horseCounts[k] > 1) horseColors[k] = COLOR_PALETTE[(colorIdx++) % COLOR_PALETTE.length];
    });

    const warnings: Record<number, IntervalWarning> = {};
    const riderLastSeenIdx: Record<string, number> = {};
    const horseLastSeenIdx: Record<string, number> = {};

    activeTab.rows.forEach((r, idx) => {
      const rider = (r.values[2] || "").trim();
      const horse = (r.values[4] || "").trim();

      if (rider) {
        if (riderLastSeenIdx[rider] !== undefined) {
          const gap = idx - riderLastSeenIdx[rider];
          if (gap <= minIntervalThreshold) {
            warnings[idx] = { ...(warnings[idx] || {}), riderWarning: { minGap: gap, targetName: rider } };
            const prevIdx = riderLastSeenIdx[rider];
            warnings[prevIdx] = { ...(warnings[prevIdx] || {}), riderWarning: { minGap: gap, targetName: rider } };
          }
        }
        riderLastSeenIdx[rider] = idx;
      }

      if (horse) {
        if (horseLastSeenIdx[horse] !== undefined) {
          const gap = idx - horseLastSeenIdx[horse];
          if (gap <= minIntervalThreshold) {
            warnings[idx] = { ...(warnings[idx] || {}), horseWarning: { minGap: gap, targetName: horse } };
            const prevIdx = horseLastSeenIdx[horse];
            warnings[prevIdx] = { ...(warnings[prevIdx] || {}), horseWarning: { minGap: gap, targetName: horse } };
          }
        }
        horseLastSeenIdx[horse] = idx;
      }
    });

    const analyticsMap: Record<string, { type: "rider" | "horse"; name: string; totalEntries: number; entries: { tabName: string; tabFormalName?: string; order: string; index: number }[] }> = {};

    tabs.forEach((tab) => {
      tab.rows.forEach((row, rowIdx) => {
        const rider = (row.values[2] || "").trim();
        const horse = (row.values[4] || "").trim();
        const orderVal = (row.values[1] || "").trim() || `${rowIdx + 1}`;
        const formal = tab.entryDisplayName || tab.fullName;

        if (rider) {
          const key = `rider_${rider}`;
          if (!analyticsMap[key]) analyticsMap[key] = { type: "rider", name: rider, totalEntries: 0, entries: [] };
          analyticsMap[key].totalEntries++;
          analyticsMap[key].entries.push({ tabName: tab.name, tabFormalName: formal, order: orderVal, index: rowIdx });
        }
        if (horse) {
          const key = `horse_${horse}`;
          if (!analyticsMap[key]) analyticsMap[key] = { type: "horse", name: horse, totalEntries: 0, entries: [] };
          analyticsMap[key].totalEntries++;
          analyticsMap[key].entries.push({ tabName: tab.name, tabFormalName: formal, order: orderVal, index: rowIdx });
        }
      });
    });

    const tournamentAnalytics = Object.values(analyticsMap).filter((item) => item.totalEntries > 1);

    return { duplicateColors: { rider: riderColors, horse: horseColors }, intervalWarnings: warnings, tournamentAnalytics: tournamentAnalytics };
  }, [activeTab, tabs, minIntervalThreshold]);

  const suggestions = useMemo(() => {
    const riders = new Set<string>();
    const horses = new Set<string>();
    const affiliations = new Set<string>();
    const allValues = new Set<string>();

    tabs.forEach((tab) => {
      tab.rows.forEach((row) => {
        row.values.forEach((v) => { if ((v || "").trim()) allValues.add(v.trim()); });
        if ((row.values[2] || "").trim()) riders.add(row.values[2].trim());
        if ((row.values[4] || "").trim()) horses.add(row.values[4].trim());
        if ((row.values[6] || "").trim()) affiliations.add(row.values[6].trim());
      });
    });

    return { riders: Array.from(riders), horses: Array.from(horses), affiliations: Array.from(affiliations), all: Array.from(allValues) };
  }, [tabs]);

  const filteredSearchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return suggestions.all.filter((item) => item.toLowerCase().includes(query)).slice(0, 10);
  }, [searchQuery, suggestions.all]);

  const searchResults = useMemo<SearchResult[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    const results: SearchResult[] = [];
    tabs.forEach((tab) => {
      tab.rows.forEach((row, rowIndex) => {
        const match = row.values.some((val) => (val || "").toLowerCase().includes(query));
        if (match) results.push({ tabId: tab.id, tabName: tab.name, rowIndex: rowIndex, row: row });
      });
    });
    return results;
  }, [searchQuery, tabs]);

  const handleExecuteSearch = (queryToSearch?: string) => {
    const targetQuery = queryToSearch !== undefined ? queryToSearch : searchQuery;
    if (!targetQuery.trim()) {
      showAlert("検索エラー", "検索キーワードを入力してください。");
      return;
    }
    setSearchQuery(targetQuery);
    setIsSearchFocused(false);
    setIsSearchModalOpen(true);
  };

  const handleJumpToTab = (tabId: string) => {
    const targetTab = tabs.find((t) => t.id === tabId);
    if (targetTab && selectedDateFilter !== "ALL") {
      const targetDate = (targetTab.date || "").trim();
      if (selectedDateFilter === "UNSET" && targetDate !== "") {
        setSelectedDateFilter(targetDate);
      } else if (selectedDateFilter !== "UNSET" && targetDate !== selectedDateFilter) {
        setSelectedDateFilter(targetDate || "ALL");
      }
    }
    setActiveTabId(tabId);
    setIsSearchModalOpen(false);
  };

  if (!isLoaded || !activeTab) return null;

  const activeFormalTitle = activeTab.entryDisplayName || activeTab.fullName || "";

  return (
    <div className="h-screen bg-slate-100 p-2 sm:p-3 font-sans text-slate-800 flex flex-col overflow-hidden">
      <div className="w-full max-w-[98%] xl:max-w-[90rem] mx-auto h-full flex flex-col min-h-0">
        
        {/* ヘッダー＆コントロール */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-2 bg-white px-3.5 py-2.5 rounded-xl shadow-sm border border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5 flex-1 min-w-[280px]">
            <div className="flex items-center gap-1.5 shrink-0 cursor-pointer" onClick={handleNavigateHome}>
              <span className="text-xl" role="img" aria-label="horse">🐴</span>
              <h1 className="text-base font-bold tracking-tight text-slate-800 shrink-0">Order List Helper</h1>
            </div>
            <input
              type="text"
              placeholder="大会名を入力 (例: 第3回 〇〇馬術大会)"
              value={tournamentName}
              readOnly={!isEditable}
              onChange={(e) => isEditable && setTournamentName(e.target.value)}
              className={`flex-1 text-xs sm:text-sm font-medium text-slate-700 placeholder-slate-400 border-b border-transparent py-0.5 bg-transparent transition-colors min-w-[120px] ${isEditable ? 'hover:border-slate-300 focus:border-emerald-500 focus:outline-none' : 'cursor-default'}`}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (isEditable && (saveStatus === "pending" || saveStatus === "error")) {
                flushSaveToSupabase();
              }
            }}
            title={
              saveStatus === "pending"
                ? "入力が止まってから3秒後に自動保存されます（クリックで今すぐ保存）"
                : saveStatus === "error"
                ? "クリックして再保存を試行"
                : undefined
            }
            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium bg-slate-50 border border-slate-200 text-slate-600 shrink-0 ${
              isEditable && (saveStatus === "pending" || saveStatus === "error") ? "cursor-pointer hover:bg-slate-100" : "cursor-default"
            }`}
          >
            {saveStatus === "pending" && <><Clock size={12} className="text-amber-500" /><span className="text-amber-700">未保存 (自動保存待機)</span></>}
            {saveStatus === "saving" && <><RefreshCw size={12} className="animate-spin text-amber-500" /><span className="text-amber-600">保存中...</span></>}
            {saveStatus === "saved" && <><Cloud size={13} className="text-emerald-500" /><span className="text-emerald-700">クラウド同期済</span></>}
            {saveStatus === "offline" && <><CloudOff size={13} className="text-slate-400" /><span className="text-slate-500">ローカル保存</span></>}
            {saveStatus === "error" && <><AlertTriangle size={13} className="text-red-500" /><span className="text-red-600">保存エラー (再試行)</span></>}
          </button>

          <div className="relative min-w-[160px] sm:min-w-[200px] flex-1 max-w-xs">
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="全シート検索"
                value={searchQuery}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                onChange={(e) => { setSearchQuery(e.target.value); setIsSearchFocused(true); setActiveSearchSuggestionIndex(-1); }}
                onKeyDown={(e) => {
                  if (isSearchFocused && filteredSearchSuggestions.length > 0) {
                    if (e.key === "ArrowDown") { e.preventDefault(); setActiveSearchSuggestionIndex((prev) => Math.min(prev + 1, filteredSearchSuggestions.length - 1)); return; }
                    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveSearchSuggestionIndex((prev) => Math.max(prev - 1, 0)); return; }
                    else if (e.key === "Enter" && activeSearchSuggestionIndex >= 0) { e.preventDefault(); const selected = filteredSearchSuggestions[activeSearchSuggestionIndex]; setSearchQuery(selected); handleExecuteSearch(selected); return; }
                  }
                  if (e.key === "Enter") { e.preventDefault(); handleExecuteSearch(); }
                }}
                className="w-full pl-7 pr-12 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-slate-50 focus:bg-white transition-all"
              />
              <Search size={13} className="absolute left-2 text-slate-400 pointer-events-none" />
              <button onClick={() => handleExecuteSearch()} className="absolute right-1 px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-medium rounded transition-colors">検索</button>
            </div>
            {isSearchFocused && filteredSearchSuggestions.length > 0 && (
              <div ref={searchDropdownRef} className="absolute top-full left-0 w-full mt-1 bg-white border border-emerald-200 shadow-2xl z-50 max-h-52 overflow-y-auto rounded-lg flex flex-col">
                {filteredSearchSuggestions.map((suggestion, i) => (
                  <div key={suggestion} onMouseDown={(e) => { e.preventDefault(); setSearchQuery(suggestion); handleExecuteSearch(suggestion); }} className={`px-3 py-1.5 text-xs cursor-pointer border-b border-slate-50 last:border-none transition-colors flex items-center justify-between ${i === activeSearchSuggestionIndex ? "bg-emerald-50 text-emerald-800 font-medium" : "text-slate-700 hover:bg-emerald-50 hover:text-emerald-800"}`}>
                    <span><HighlightMatch text={suggestion} query={searchQuery} /></span><Search size={11} className="text-slate-300" />
                  </div>
                ))}
              </div>
            )}
          </div>
          
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleToggleMode}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all shadow-sm ${
                isEditable ? "bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200" : "bg-slate-700 text-white hover:bg-slate-800"
              }`}
            >
              {isEditable ? <Unlock size={13} /> : <Lock size={13} />}
              <span>{isEditable ? "編集モード (終了する)" : "閲覧モード (編集する)"}</span>
            </button>

            {supabase && (
              <button
                onClick={() => {
                  setIsShareCopied(false);
                  setIsShareModalOpen(true);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-xs transition-colors shadow-sm bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                title="閲覧モード用のQRコード表示と共有URLのコピー"
              >
                <QrCode size={13} />
                <span>共有 / QR</span>
              </button>
            )}

            <button onClick={() => setIsAnalyzerOpen(true)} className="flex items-center gap-1 bg-amber-50 border border-amber-300 text-amber-800 px-2.5 py-1 rounded-lg hover:bg-amber-100 transition-colors shadow-sm font-semibold text-xs" title="大会全体の重複出番・出番間隔の分析画面を開く">
              <Clock size={13} className="text-amber-600" /><span>分析</span>
              {tournamentAnalytics.length > 0 && <span className="bg-amber-500 text-white text-[10px] px-1.5 rounded-full font-bold ml-0.5">{tournamentAnalytics.length}</span>}
            </button>

            {isEditable && (
              <>
                <button
                  onClick={handleOpenPdfModal}
                  className="flex items-center gap-1 bg-indigo-600 text-white px-2.5 py-1 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm font-semibold text-xs"
                  title="公開用の出番表PDF（A4縦）を作成・印刷します"
                >
                  <Printer size={13} /> PDF出力
                </button>
                <button onClick={exportCSV} className="flex items-center gap-1 bg-white border border-slate-300 text-slate-700 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors shadow-sm font-medium text-xs"><FileSpreadsheet size={13} className="text-emerald-600" /> CSV</button>
                <button onClick={exportJSON} className="flex items-center gap-1 bg-white border border-slate-300 text-slate-700 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors shadow-sm font-medium text-xs"><Download size={13} /> 保存</button>
                <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1 bg-slate-700 text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 transition-colors shadow-sm font-medium text-xs"><Upload size={13} /> 読込</button>
                <input type="file" accept=".json" ref={fileInputRef} onChange={importData} className="hidden" />
                <button onClick={requestClearAllData} className="p-1 bg-white border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors shadow-sm"><Trash2 size={13} /></button>
              </>
            )}
          </div>
        </div>

        {/* 日付（日程）ごとのタブ絞り込みバー */}
        {availableDates.length > 0 && (
          <div className="flex items-center gap-1.5 px-1.5 mb-1.5 overflow-x-auto shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 shrink-0 mr-0.5">
              <Calendar size={12} className="text-emerald-600" />
              日程絞り込み:
            </span>
            <button
              onClick={() => handleSelectDateFilter("ALL")}
              className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold transition-all ${
                selectedDateFilter === "ALL"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              すべて ({tabs.length})
            </button>
            {availableDates.map((dt) => {
              const count = tabs.filter((t) => (t.date || "").trim() === dt).length;
              const isSelected = selectedDateFilter === dt;
              return (
                <button
                  key={dt}
                  onClick={() => handleSelectDateFilter(dt)}
                  className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold transition-all ${
                    isSelected
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-emerald-50 hover:border-emerald-200"
                  }`}
                >
                  {formatDateLabel(dt)} ({count})
                </button>
              );
            })}
            {datelessTabCount > 0 && (
              <button
                onClick={() => handleSelectDateFilter("UNSET")}
                className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold transition-all ${
                  selectedDateFilter === "UNSET"
                    ? "bg-slate-700 text-white shadow-sm"
                    : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
                }`}
              >
                日付未設定 ({datelessTabCount})
              </button>
            )}
          </div>
        )}

        {/* タブ領域とアクションボタン */}
        <div className="flex justify-between items-end px-1 mb-0 shrink-0">
          <div className="flex items-center mr-3 min-w-0" style={{ flex: "1 1 auto" }}>
            <button onClick={() => scrollTabs("left")} className="p-1 mb-0.5 bg-slate-200 text-slate-500 hover:text-emerald-600 hover:bg-slate-300 rounded-l-md transition-colors shrink-0"><ChevronLeft size={14} /></button>
            <div ref={tabContainerRef} className="flex overflow-x-auto overflow-y-hidden scroll-smooth" style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
              <div className="flex gap-1 px-1">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleTabDragEnd}>
                  <SortableContext items={visibleTabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
                    {visibleTabs.map((tab) => (
                      <SortableTab key={tab.id} tab={tab} isActive={activeTabId === tab.id} isEditable={isEditable} onSelect={setActiveTabId} onUpdateName={updateTabName} onDelete={requestDeleteTab} />
                    ))}
                  </SortableContext>
                </DndContext>
              </div>
            </div>
            <button onClick={() => scrollTabs("right")} className="p-1 mb-0.5 bg-slate-200 text-slate-500 hover:text-emerald-600 hover:bg-slate-300 rounded-r-md transition-colors shrink-0"><ChevronRight size={14} /></button>
          </div>
          
          <div className="flex items-center gap-1 shrink-0 pb-0.5">
            {isEditable && (
              <>
                <button
                  onClick={() => setIsBulkSetupOpen(true)}
                  className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white hover:bg-emerald-700 rounded-t-md transition-colors text-xs font-semibold shadow-sm"
                  title="Excelの競技設定表を貼り付けて競技タブを一括作成・更新します"
                >
                  <Layers size={13} /> 競技一括設定
                </button>
                <button onClick={addTab} className="flex items-center gap-1 px-2.5 py-1 bg-slate-200 text-slate-600 hover:text-emerald-600 hover:bg-slate-300 rounded-t-md transition-colors text-xs font-medium"><Plus size={13} /> タブ追加</button>
                <button onClick={requestClearCurrentTab} className="flex items-center gap-1 px-2.5 py-1 bg-slate-200 text-slate-600 hover:text-red-600 hover:bg-red-100 rounded-t-md transition-colors text-xs font-medium"><Eraser size={13} /> タブ消去</button>
              </>
            )}
            <button onClick={copyToClipboard} className={`flex items-center gap-1 px-2.5 py-1 rounded-t-md transition-colors text-xs font-medium shadow-sm ${isCopied ? "bg-emerald-500 text-white" : "bg-white border border-slate-200 border-b-0 text-slate-700 hover:bg-slate-50"}`}>
              {isCopied ? <Check size={13} /> : <Copy size={13} />}
              {isCopied ? "コピー完了" : "Excelコピー"}
            </button>
            {isEditable && (
              <button onClick={renumberOrder} className="flex items-center gap-1 px-2.5 py-1 bg-slate-800 text-white hover:bg-slate-700 rounded-t-md transition-colors text-xs font-medium shadow-sm"><ListOrdered size={13} /> 出番振り直し</button>
            )}
          </div>
        </div>

        {/* メインカード（上部に正式競技名バー ＋ 下部にスクロール表領域） */}
        <div className="bg-white rounded-b-xl rounded-tl-xl shadow-lg border border-slate-200 flex-1 min-h-0 flex flex-col overflow-hidden">
          
          {/* 表上部の正式競技名・メタ情報バー */}
          <div className="px-3.5 py-2 bg-gradient-to-r from-emerald-50/80 via-white to-slate-50 border-b border-slate-200 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 bg-emerald-700 text-white text-xs font-bold rounded shadow-sm shrink-0">
                  {activeTab.name}
                </span>
                {activeTab.date && !activeFormalTitle.includes(formatDateLabel(activeTab.date).split("(")[0]) && (
                  <span className="px-2 py-0.5 bg-slate-200/80 text-slate-700 text-xs font-semibold rounded shrink-0">
                    {formatDateLabel(activeTab.date)}
                  </span>
                )}
                {activeTab.startTime && (
                  <span className="px-2 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-semibold rounded shrink-0">
                    {activeTab.startTime}
                  </span>
                )}
                <h2 className="text-sm sm:text-base font-extrabold text-slate-800 truncate">
                  {activeFormalTitle || activeTab.name}
                </h2>
                <span className="text-xs font-semibold text-emerald-800 bg-emerald-100/80 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                  エントリー {activeTabEntryCount} 件
                </span>
              </div>

              {isEditable && (
                <button
                  onClick={() => setIsEditingTabMeta((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-700 px-2 py-1 rounded hover:bg-slate-100 transition-colors shrink-0"
                >
                  <Pencil size={12} />
                  <span>{isEditingTabMeta ? "閉じる" : "競技情報を編集"}</span>
                </button>
              )}
            </div>

            {isEditable && isEditingTabMeta && (
              <div className="mt-2 pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <label className="text-slate-500 font-semibold shrink-0 w-14">日付:</label>
                  <input
                    type="text"
                    placeholder="例: 2026/12/18"
                    value={activeTab.date || ""}
                    onChange={(e) => updateActiveTabMeta({ date: normalizeDateStr(e.target.value) })}
                    className="flex-1 border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white min-w-0"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="text-slate-500 font-semibold shrink-0 w-16">開始時刻:</label>
                  <input
                    type="text"
                    placeholder="例: 9:00開始"
                    value={activeTab.startTime || ""}
                    onChange={(e) => updateActiveTabMeta({ startTime: e.target.value })}
                    className="flex-1 border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white min-w-0"
                  />
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2">
                  <label className="text-slate-500 font-semibold shrink-0 w-20">正式表示名:</label>
                  <input
                    type="text"
                    placeholder="例: 【12/18(金)】第1競技 標準障害90"
                    value={activeTab.entryDisplayName ?? activeTab.fullName ?? ""}
                    onChange={(e) => updateActiveTabMeta({ entryDisplayName: e.target.value, fullName: e.target.value })}
                    className="flex-1 border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white min-w-0"
                  />
                </div>
              </div>
            )}
          </div>

          {/* スクロール可能な表領域 */}
          <div ref={tableWrapperRef} className="flex-1 min-h-0 overflow-auto relative z-0">
            <table className="w-full min-w-[960px] border-collapse table-fixed relative">
              <colgroup>
                <col className="w-8" />
                {COLUMNS.map((col, idx) => (
                  <col key={idx} className={col.width} />
                ))}
              </colgroup>
              <thead className="bg-slate-800 text-white sticky top-0 z-30 shadow-sm">
                <tr className="text-xs tracking-wider">
                  <th className="py-2 px-1 font-medium"></th>
                  {COLUMNS.map((col, idx) => (
                    <th key={idx} className="py-2 px-2 text-left font-semibold">{col.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody ref={tableBodyRef} className="relative">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleRowDragEnd}>
                  <SortableContext items={activeTab.rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
                    {activeTab.rows.map((row, rowIndex) => (
                      <SortableRow
                        key={row.id} row={row} rowIndex={rowIndex}
                        isEditable={isEditable} updateCell={updateCell} handlePaste={handlePaste} duplicateColors={duplicateColors}
                        intervalWarnings={intervalWarnings} suggestions={suggestions} onContextMenu={handleContextMenu}
                        hoveredMatch={hoveredMatch} onHoverCell={handleHoverCell} onLeaveCell={handleLeaveCell}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              </tbody>
            </table>

            {/* ホバー時カッコ描画 */}
            {hoverBrackets.map((bracket, i) => (
              <div key={i} className="absolute right-12 pointer-events-none z-30 flex items-center justify-end animate-in fade-in duration-150" style={{ top: `${bracket.top}px`, height: `${bracket.height}px`, width: "36px" }}>
                <div className="w-full h-full border-r-2 border-t-2 border-b-2 border-emerald-500 rounded-r-xl relative shadow-sm">
                  <div className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 bg-emerald-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-full shadow-lg whitespace-nowrap flex items-center gap-1 border border-white">
                    <span>間 {bracket.gap} 頭</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

        </div>

      </div>

      {/* 右クリックメニュー */}
      {contextMenu.visible && (
        <div className="fixed z-[150] bg-white border border-slate-200 shadow-xl rounded-lg py-1 min-w-[170px] overflow-hidden" style={{ top: contextMenu.y, left: contextMenu.x }} onContextMenu={(e) => e.preventDefault()}>
          <button onClick={handleCopySingleRow} className="w-full text-left px-3.5 py-1.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors"><Copy size={13} /> この行をコピー</button>
          {contextMenu.customText === undefined && isEditable && (
            <>
              <button onClick={handleInsertRowAbove} className="w-full text-left px-3.5 py-1.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 transition-colors"><ArrowUpToLine size={13} /> 上に空行を追加</button>
              <button onClick={handleDeleteSingleRow} className="w-full text-left px-3.5 py-1.5 text-xs text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors"><Trash2 size={13} /> この行を削除</button>
            </>
          )}
        </div>
      )}

      {/* 公開用PDF出力（A4縦）設定モーダル */}
      {isPdfModalOpen && isEditable && (
        <div className="fixed inset-0 z-[190] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 bg-slate-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Printer size={18} className="text-indigo-400" />
                <h3 className="text-base font-bold">公開用出番表のPDF出力（A4縦）</h3>
              </div>
              <button onClick={() => setIsPdfModalOpen(false)} className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50">
              {/* 1. 版表示＆列の表示設定 */}
              <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3 shadow-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* 更新版・日時ラベル */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      1. 版・更新日時の強調表示（任意）
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="例: 12/17 17:00版 / 最終確定版"
                        value={pdfEditionLabel}
                        onChange={(e) => setPdfEditionLabel(e.target.value)}
                        className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleFillCurrentTimestampEdition}
                        className="shrink-0 px-2.5 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-xs font-semibold transition-colors"
                      >
                        現在時刻を入力
                      </button>
                      {pdfEditionLabel && (
                        <button
                          type="button"
                          onClick={() => setPdfEditionLabel("")}
                          className="shrink-0 px-2 py-1.5 text-xs text-slate-400 hover:text-slate-600"
                          title="クリア"
                        >
                          クリア
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      入力すると各競技ページの右上に目立つ枠付きバッジで印字されます。
                    </p>
                  </div>

                  {/* 備考列・番号列の制御 */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      2. 「備考」列と番号列の表示設定
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={pdfRemarkMode}
                        onChange={(e) => {
                          setPdfRemarkMode(e.target.value as "auto" | "show" | "hide");
                          setPdfRemarkOverrides({});
                        }}
                        className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="auto">備考列：自動（入力がある競技のみ表示）</option>
                        <option value="show">備考列：すべての競技で表示</option>
                        <option value="hide">備考列：すべての競技で非表示</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-1.5 mt-2 cursor-pointer text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={pdfShowRegNumbers}
                        onChange={(e) => setPdfShowRegNumbers(e.target.checked)}
                        className="accent-indigo-600 rounded"
                      />
                      <span>会員番号・登録番号の列を表示する</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* 2. 競技選択（日程ごとの一括チェック＆エントリー数確認） */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-700">
                    3. 出力する競技の選択（選択中: <span className="text-indigo-700 text-sm">{pdfSelectedTabIds.length}</span> / {tabs.length} 競技）
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPdfSelectedTabIds(activeTabId ? [activeTabId] : [])}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
                    >
                      現在の競技のみ
                    </button>
                    <div className="inline-flex items-center bg-white border border-emerald-300 rounded-lg overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleSelectPdfByMinEntries(pdfMinEntriesFilter)}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold transition-colors"
                      >
                        成立競技のみ選択
                      </button>
                      <select
                        value={pdfMinEntriesFilter}
                        onChange={(e) => handleSelectPdfByMinEntries(Number(e.target.value))}
                        className="px-1.5 py-1 text-xs font-semibold text-emerald-900 bg-white border-l border-emerald-200 focus:outline-none"
                        title="成立とみなす最小エントリー数"
                      >
                        <option value={1}>1件以上</option>
                        <option value={2}>2件以上</option>
                        <option value={3}>3件以上</option>
                        <option value={5}>5件以上</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPdfSelectedTabIds(tabs.map((t) => t.id))}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-medium transition-colors"
                    >
                      全選択
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfSelectedTabIds([])}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-500 rounded-lg text-xs font-medium transition-colors"
                    >
                      全解除
                    </button>
                  </div>
                </div>

                {/* 日付グループ別の競技チェックリスト */}
                <div className="space-y-3 max-h-[44vh] overflow-y-auto pr-0.5">
                  {pdfGroupedTabs.map((group) => {
                    const groupIds = group.items.map((i) => i.tab.id);
                    const selectedInGroup = groupIds.filter((id) => pdfSelectedTabIds.includes(id)).length;
                    const allGroupSelected = groupIds.length > 0 && selectedInGroup === groupIds.length;
                    const establishedInGroup = group.items
                      .filter((i) => i.entryCount >= pdfMinEntriesFilter)
                      .map((i) => i.tab.id);

                    return (
                      <div key={group.dateKey} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                        {/* 日付グループヘッダー */}
                        <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allGroupSelected}
                              onChange={() => handleTogglePdfDateGroup(groupIds)}
                              className="accent-indigo-600 w-4 h-4 rounded"
                            />
                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                              <Calendar size={13} className="text-indigo-600" />
                              {group.label}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              （{selectedInGroup} / {groupIds.length} 競技）
                            </span>
                          </label>

                          <button
                            type="button"
                            onClick={() => {
                              setPdfSelectedTabIds((prev) => {
                                const withoutGroup = prev.filter((id) => !groupIds.includes(id));
                                return Array.from(new Set([...withoutGroup, ...establishedInGroup]));
                              });
                            }}
                            className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 bg-white border border-emerald-200 hover:bg-emerald-50 px-2 py-0.5 rounded transition-colors"
                          >
                            この日の{pdfMinEntriesFilter}件以上のみチェック
                          </button>
                        </div>

                        {/* 各競技の行 */}
                        <div className="divide-y divide-slate-100">
                          {group.items.map(({ tab, entryCount, hasRemarkData }) => {
                            const isChecked = pdfSelectedTabIds.includes(tab.id);
                            const remarkShown = shouldShowRemarkForTab(tab, hasRemarkData);
                            const hasOverride = pdfRemarkOverrides[tab.id] !== undefined;
                            const cleanTitle = getCleanCompetitionTitle(tab);

                            const countBadgeStyle =
                              entryCount === 0
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : entryCount <= 2
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : "bg-emerald-50 text-emerald-800 border-emerald-200";

                            return (
                              <div
                                key={tab.id}
                                className={`px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
                                  isChecked ? "bg-indigo-50/30" : "bg-white opacity-70 hover:opacity-100"
                                }`}
                              >
                                <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleTogglePdfTab(tab.id)}
                                    className="accent-indigo-600 w-4 h-4 rounded shrink-0"
                                  />
                                  <span className="px-1.5 py-0.5 bg-slate-800 text-white text-[11px] font-bold rounded shrink-0">
                                    {tab.name}
                                  </span>
                                  <span className="font-semibold text-slate-800 truncate">
                                    {cleanTitle}
                                  </span>
                                </label>

                                <div className="flex items-center gap-2 shrink-0">
                                  {/* エントリー数バッジ（不成立確認用） */}
                                  <span
                                    className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${countBadgeStyle}`}
                                    title={entryCount === 0 ? "エントリー0件（不成立・未入力）" : `エントリー ${entryCount} 件`}
                                  >
                                    {entryCount === 0 ? "0 件 (未登録)" : `${entryCount} 件`}
                                  </span>

                                  {/* 競技開始時刻のインライン入力 */}
                                  <input
                                    type="text"
                                    placeholder="開始時刻 (任意)"
                                    value={tab.startTime || ""}
                                    onChange={(e) => updateTabMetaById(tab.id, { startTime: e.target.value })}
                                    className="w-28 border border-slate-200 rounded px-2 py-0.5 text-[11px] bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                                    title="PDFの競技日時に印字される開始時刻（例: 9:00 / 13:30開始）"
                                  />

                                  {/* 競技ごとの備考列ON/OFF切り替え */}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleRemarkOverride(tab, hasRemarkData)}
                                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                      remarkShown
                                        ? "bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100"
                                        : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                                    }`}
                                    title="クリックでこの競技の備考列の表示/非表示を個別に切り替えます"
                                  >
                                    備考: {remarkShown ? "表示" : "なし"}
                                    {hasOverride ? " *" : ""}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-slate-500">
                💡 プレビュー画面の送信先で「PDFに保存」を選ぶとPDFファイルとしてダウンロードできます。
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsPdfModalOpen(false)}
                  className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
                >
                  閉じる
                </button>
                <button
                  onClick={handleExecutePdfPrint}
                  disabled={pdfSelectedTabIds.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                >
                  <Printer size={14} />
                  <span>PDF出力プレビューを開く ({pdfSelectedTabIds.length}競技)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 共有URL＆QRコード表示モーダル */}
      {isShareModalOpen && (
        <div className="fixed inset-0 z-[180] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 bg-slate-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 size={18} className="text-emerald-400" />
                <h3 className="text-base font-bold">出番表の共有（閲覧モード）</h3>
              </div>
              <button onClick={() => setIsShareModalOpen(false)} className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 bg-slate-50">
              <div className="text-center">
                <div className="text-sm font-bold text-slate-800 truncate">
                  {tournamentName || "無題の大会"}
                </div>
                {shareWithCurrentTab && (
                  <div className="text-xs font-semibold text-emerald-700 mt-0.5 truncate">
                    初期表示タブ: {activeFormalTitle || activeTab.name}
                  </div>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  スマートフォンのカメラでQRコードを読み取ると、閲覧専用モードで出番表を開けます。
                </p>
              </div>

              <div className="flex justify-center">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  {shareUrl && (
                    <QRCodeSVG
                      value={shareUrl}
                      size={192}
                      level="M"
                      bgColor="#ffffff"
                      fgColor="#0f172a"
                    />
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 cursor-pointer hover:bg-slate-50 transition-colors">
                <input
                  type="checkbox"
                  checked={shareWithCurrentTab}
                  onChange={(e) => {
                    setShareWithCurrentTab(e.target.checked);
                    setIsShareCopied(false);
                  }}
                  className="accent-emerald-600 rounded"
                />
                <span className="text-xs text-slate-700 font-medium">
                  現在開いている競技（<span className="font-bold text-emerald-800">{activeTab.name}</span>）を初期表示にする
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  閲覧専用URL
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 text-xs font-mono text-slate-600 bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    onClick={copyShareUrl}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors shadow-sm ${
                      isShareCopied
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-800 hover:bg-slate-900 text-white"
                    }`}
                  >
                    {isShareCopied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{isShareCopied ? "コピー完了" : "URLをコピー"}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-white border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setIsShareModalOpen(false)}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 競技一括設定モーダル（Excelコピペ対応） */}
      {isBulkSetupOpen && isEditable && (
        <div className="fixed inset-0 z-[160] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 bg-slate-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Layers size={18} className="text-emerald-400" />
                <h3 className="text-base font-bold">競技タブの一括設定（Excelコピー＆ペースト）</h3>
              </div>
              <button onClick={() => setIsBulkSetupOpen(false)} className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50">
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-950 leading-relaxed">
                <p className="font-bold mb-1">使い方：</p>
                <p>
                  Excelの競技設定表（<span className="font-semibold">競技番号・種目・日付・エントリー表示名・競技名・短縮名</span>）をそのまま範囲選択してコピーし、下の欄に貼り付けてください（見出し行を含めても含めなくても自動認識します。短縮名1列だけの貼り付けにも対応しています）。
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">1. Excelからコピーした表を貼り付け</label>
                  {bulkPasteText && (
                    <button
                      onClick={() => setBulkPasteText("")}
                      className="text-xs text-slate-500 hover:text-red-600 transition-colors"
                    >
                      入力をクリア
                    </button>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={bulkPasteText}
                  onChange={(e) => setBulkPasteText(e.target.value)}
                  placeholder={"例:\n第1競技\t標準障害90\t2026/12/18\t【12/18(金)】第1競技 標準障害90\t第1競技 標準障害90\t#1_90\n第2競技\t標準障害100\t2026/12/18\t【12/18(金)】第2競技 標準障害100\t第2競技 標準障害100\t#2_100"}
                  className="w-full border border-slate-300 rounded-lg p-2.5 text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="text-xs font-bold text-slate-700">2. 反映方法の選択</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <label
                    className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      bulkApplyMode === "merge"
                        ? "border-emerald-500 bg-emerald-50/60 text-emerald-950"
                        : "border-slate-200 hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="bulkApplyMode"
                      checked={bulkApplyMode === "merge"}
                      onChange={() => setBulkApplyMode("merge")}
                      className="mt-0.5 accent-emerald-600"
                    />
                    <div>
                      <div className="font-bold">既存データを保持して反映（推奨）</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        同じ短縮名のタブがあれば出番データを残したまま日程・正式名・並び順を更新します。未入力の空タブは自動整理されます。
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      bulkApplyMode === "replace"
                        ? "border-amber-500 bg-amber-50/60 text-amber-950"
                        : "border-slate-200 hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="bulkApplyMode"
                      checked={bulkApplyMode === "replace"}
                      onChange={() => setBulkApplyMode("replace")}
                      className="mt-0.5 accent-amber-600"
                    />
                    <div>
                      <div className="font-bold">すべて新規タブで置き換え</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        現在のタブをすべてリセットし、貼り付けた競技リストの空タブで最初から作り直します。
                      </div>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-slate-700">
                    3. 認識プレビュー ({parsedBulkResult.items.length} 競技)
                  </span>
                  {parsedBulkResult.skippedCount > 0 && (
                    <span className="text-[11px] font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                      ※短縮名が空欄のため {parsedBulkResult.skippedCount} 行をスキップしました
                    </span>
                  )}
                </div>

                {parsedBulkResult.items.length === 0 ? (
                  <div className="bg-white border border-dashed border-slate-300 rounded-lg py-8 text-center text-xs text-slate-400">
                    上の入力欄にExcelの表を貼り付けると、ここに作成されるタブの一覧が表示されます。
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-lg max-h-56 overflow-y-auto">
                    <table className="w-full border-collapse text-xs text-left">
                      <thead className="bg-slate-100 text-slate-600 sticky top-0 border-b border-slate-200">
                        <tr>
                          <th className="py-1.5 px-3 w-12">#</th>
                          <th className="py-1.5 px-3 w-28">タブ名 (短縮名)</th>
                          <th className="py-1.5 px-3 w-28">日付</th>
                          <th className="py-1.5 px-3">表上部の正式表示名</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsedBulkResult.items.map((item, idx) => (
                          <tr key={`${item.shortName}-${idx}`} className="border-b border-slate-100 last:border-none">
                            <td className="py-1.5 px-3 text-slate-400 font-mono">{idx + 1}</td>
                            <td className="py-1.5 px-3 font-bold text-emerald-800">{item.shortName}</td>
                            <td className="py-1.5 px-3 text-slate-600">
                              {item.date ? formatDateLabel(item.date) : <span className="text-slate-300">-</span>}
                            </td>
                            <td className="py-1.5 px-3 text-slate-700">
                              {item.entryDisplayName || item.fullName || <span className="text-slate-400">{item.shortName}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-white border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                onClick={() => setIsBulkSetupOpen(false)}
                className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
              >
                キャンセル
              </button>
              <button
                onClick={handleApplyBulkCompetitions}
                disabled={parsedBulkResult.items.length === 0}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
              >
                {parsedBulkResult.items.length} 競技のタブを反映する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* パスワード入力モーダル */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold flex items-center gap-2 text-slate-800">
                <Lock size={18} className="text-slate-600" /> 編集モードへ切替
              </h3>
              <button onClick={() => setIsAuthModalOpen(false)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
            </div>
            <p className="text-sm text-slate-600 mb-4">この大会の編集パスワードを入力してください。</p>
            <input type="password" placeholder="パスワード" value={inputPassword} onChange={(e) => setInputPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleAuthSubmit()} className={`w-full border rounded-lg px-3 py-2 mb-2 focus:outline-none focus:ring-2 ${authError ? "border-red-500 focus:ring-red-500" : "border-slate-300 focus:ring-emerald-500"}`} />
            {authError && <p className="text-red-500 text-xs mb-4">パスワードが間違っています。</p>}
            <button onClick={handleAuthSubmit} className="w-full mt-4 bg-slate-800 hover:bg-slate-900 text-white font-bold py-2.5 rounded-lg transition-colors">ロックを解除する</button>
          </div>
        </div>
      )}

      {/* 分析モーダル */}
      {isAnalyzerOpen && (
        <div className="fixed inset-0 z-[110] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 bg-slate-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Clock size={18} className="text-amber-400" />
                <h3 className="text-base font-bold">出番間隔・複数エントリー分析</h3>
              </div>
              <button onClick={() => setIsAnalyzerOpen(false)} className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg">
                <X size={18} />
              </button>
            </div>

            {isEditable && (
              <div className="bg-amber-50/80 px-5 py-2.5 border-b border-amber-200/60 flex items-center justify-between text-xs text-amber-900 shrink-0">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal size={14} className="text-amber-700 shrink-0" />
                  <span className="font-semibold">連投・近接判定の間隔閾値:</span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={minIntervalThreshold}
                    onChange={(e) => setMinIntervalThreshold(Number(e.target.value))}
                    className="bg-white border border-amber-300 rounded px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 shadow-sm"
                  >
                    <option value={2}>2 出番以下（直後）</option>
                    <option value={3}>3 出番以下</option>
                    <option value={5}>5 出番以下（標準）</option>
                    <option value={8}>8 出番以下</option>
                    <option value={10}>10 出番以下</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
              {tournamentAnalytics.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm flex flex-col items-center gap-2">
                  <CheckCircle2 size={32} className="text-emerald-500 opacity-60" />
                  <span>複数回エントリーされている選手・馬匹はありません。</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-slate-600 font-medium px-1">
                    全競技（全タブ）を通して2回以上エントリーされている選手および馬匹の一覧です。
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {tournamentAnalytics.map((item, idx) => (
                      <div key={idx} className="bg-white border border-slate-200 rounded-lg p-3 shadow-sm hover:border-amber-300 transition-colors">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                          <div className="flex items-center gap-1.5 font-bold text-sm text-slate-800">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${item.type === "rider" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>
                              {item.type === "rider" ? "選手" : "馬匹"}
                            </span>
                            <span>{item.name}</span>
                          </div>
                          <span className="text-xs bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                            計 {item.totalEntries} 出番
                          </span>
                        </div>
                        <div className="space-y-1 text-xs">
                          {item.entries.map((entry, eIdx) => (
                            <div key={eIdx} className="flex items-center justify-between gap-2 bg-slate-50 px-2.5 py-1 rounded text-slate-600">
                              <span className="font-semibold text-slate-700 truncate" title={entry.tabFormalName || entry.tabName}>
                                {entry.tabFormalName ? `${entry.tabName} (${entry.tabFormalName})` : entry.tabName}
                              </span>
                              <span className="font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                                出番 #{entry.order}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-2.5 bg-white border-t border-slate-200 flex justify-between items-center text-xs text-slate-500 shrink-0">
              <span>💡 同じ競技内での重複出番はメイン画面上で自動的に色分け表示されます。</span>
              <button onClick={() => setIsAnalyzerOpen(false)} className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-medium transition-colors">閉じる</button>
            </div>
          </div>
        </div>
      )}

      {/* 全体検索モーダル */}
      {isSearchModalOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-xl shadow-2xl max-w-6xl w-full max-h-[85vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 bg-slate-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Search size={18} className="text-emerald-400" />
                <h3 className="text-base font-bold">検索結果一覧</h3>
                <span className="text-xs bg-slate-700 text-slate-200 px-2 py-0.5 rounded-full ml-2">
                  キーワード: 「<span className="text-emerald-300 font-semibold">{searchQuery}</span>」 ({searchResults.length}件該当)
                </span>
              </div>
              <button onClick={() => setIsSearchModalOpen(false)} className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
              {searchResults.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm">該当するデータが見つかりませんでした。</div>
              ) : (
                <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-x-auto">
                  <table className="w-full border-collapse text-xs text-left">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 font-semibold">
                      <tr>
                        <th className="py-2 px-3 border-r border-slate-200 bg-slate-200/60 w-32">対象競技 (タブ)</th>
                        {COLUMNS.map((col, idx) => (
                          <th key={idx} className="py-2 px-2.5 border-r border-slate-200 last:border-r-0">{col.name}</th>
                        ))}
                        <th className="py-2 px-3 text-center w-24">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {searchResults.map((result, idx) => {
                        const rowCopyStr = result.row.values.join("\t");
                        return (
                          <tr
                            key={`${result.tabId}-${result.rowIndex}-${idx}`}
                            onContextMenu={(e) => handleContextMenu(e, result.rowIndex, rowCopyStr)}
                            className="border-b border-slate-100 hover:bg-emerald-50/50 transition-colors group"
                          >
                            <td className="py-2 px-3 font-semibold text-emerald-900 bg-slate-50 border-r border-slate-200 group-hover:bg-emerald-100/40">
                              {result.tabName}
                            </td>
                            {result.row.values.map((val, cIdx) => (
                              <td key={cIdx} className="py-2 px-2.5 border-r border-slate-100 last:border-r-0 text-slate-700">
                                <HighlightMatch text={val} query={searchQuery} />
                              </td>
                            ))}
                            <td className="py-1.5 px-2 text-center">
                              <button
                                onClick={() => handleJumpToTab(result.tabId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-medium text-[11px] transition-colors shadow-sm"
                              >
                                <ExternalLink size={12} /> 移動
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
              <div>💡 検索結果の行を右クリックすると、その行のデータをコピーできます。</div>
              <button onClick={() => setIsSearchModalOpen(false)} className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-medium transition-colors">閉じる</button>
            </div>
          </div>
        </div>
      )}

      {/* カスタム モーダル */}
      {modal.isOpen && (
        <div className="fixed inset-0 z-[200] bg-slate-900/40 flex items-center justify-center p-4 backdrop-blur-sm transition-opacity">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4">
              <div className="flex items-center gap-2.5 mb-3">
                {modal.type === "confirm" ? (
                  <AlertTriangle className="text-amber-500 shrink-0" size={22} />
                ) : (
                  <Info className="text-emerald-500 shrink-0" size={22} />
                )}
                <h3 className="text-base font-bold text-slate-800">{modal.title}</h3>
              </div>
              <p className="text-slate-600 text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">
                {modal.message}
              </p>
            </div>
            <div className="bg-slate-50 px-5 py-3 flex justify-end gap-2 border-t border-slate-100">
              {modal.type === "confirm" && (
                <button 
                  onClick={closeModal} 
                  className="px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  キャンセル
                </button>
              )}
              <button 
                onClick={() => {
                  if (modal.onConfirm) modal.onConfirm();
                  closeModal();
                }} 
                className={`px-3 py-1.5 text-xs sm:text-sm font-medium text-white rounded-lg transition-colors shadow-sm ${modal.type === "confirm" ? modal.confirmColor : "bg-emerald-600 hover:bg-emerald-700"}`}
              >
                {modal.type === "confirm" ? modal.confirmLabel : "OK"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}