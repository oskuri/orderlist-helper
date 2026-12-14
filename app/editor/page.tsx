"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { 
  Plus, Download, Upload, Trash2, GripVertical, ListOrdered, Copy, Check, 
  ArrowUpToLine, Eraser, ChevronLeft, ChevronRight, AlertTriangle, Info, Search, 
  ExternalLink, X, Clock, FileSpreadsheet, SlidersHorizontal, CheckCircle2,
  Share2, Cloud, CloudOff, RefreshCw, Lock, Unlock
} from "lucide-react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

// ――― Supabase クライアント初期化 ―――
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const supabase: SupabaseClient | null = (supabaseUrl && supabaseAnonKey) 
  ? createClient(supabaseUrl, supabaseAnonKey) 
  : null;

// ――― 定数・型定義 ―――
const COLUMNS = [
  { name: "OP", width: "w-12" },
  { name: "出番", width: "w-16" },
  { name: "選手名", width: "w-48" },
  { name: "会員番号", width: "w-24" },
  { name: "馬名", width: "w-48" },
  { name: "登録番号", width: "w-24" },
  { name: "所属", width: "w-72" },
  { name: "備考", width: "w-48" },
];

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
type TabData = { id: string; name: string; rows: RowData[] };
type SearchResult = { tabId: string; tabName: string; rowIndex: number; row: RowData };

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
    values: Array(COLUMNS.length).fill(""),
  }));

// 過去の7列データを読み込んだ際にも現在の列数（8列）に自動補完する
const normalizeTabs = (rawTabs: TabData[]): TabData[] =>
  (rawTabs || []).map((tab) => ({
    ...tab,
    rows: (tab.rows || []).map((row) => {
      const vals = Array.isArray(row.values) ? [...row.values] : [];
      while (vals.length < COLUMNS.length) vals.push("");
      return { ...row, values: vals.slice(0, COLUMNS.length) };
    }),
  }));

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

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isEditable ? attributes : {})}
      {...(isEditable ? listeners : {})}
      onClick={() => onSelect(tab.id)}
      className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg transition-all ${isEditable ? 'cursor-grab' : 'cursor-pointer'} ${
        isActive 
          ? "bg-white shadow-[0_-2px_8px_rgba(0,0,0,0.05)] border-t-2 border-emerald-500 relative z-10" 
          : "bg-slate-200 hover:bg-slate-300 text-slate-500"
      }`}
    >
      <input
        type="text"
        value={tab.name}
        onChange={(e) => onUpdateName(tab.id, e.target.value)}
        readOnly={!isEditable}
        onPointerDown={(e) => {
          if (isEditable) e.stopPropagation();
        }}
        onClick={(e) => {
          onSelect(tab.id);
          if (isEditable) e.stopPropagation();
        }}
        className={`bg-transparent outline-none font-semibold w-20 text-xs sm:text-sm ${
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
          <Trash2 size={13} />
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
  const [isShareCopied, setIsShareCopied] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error" | "offline">("saved");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);
  const tableWrapperRef = useRef<HTMLDivElement>(null);

  const isRemoteUpdateRef = useRef(false);
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // 出番間隔閾値
  const [minIntervalThreshold, setMinIntervalThreshold] = useState<number>(5);
  const [isAnalyzerOpen, setIsAnalyzerOpen] = useState<boolean>(false);

  // DB初期読込直後やタブ切替だけでは不要なDB保存を走らせないための参照
  const activeTabIdRef = useRef<string>("");
  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);
  const lastSavedSnapshotRef = useRef<string>("");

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

  // Hooksは必ず return null より上で1回だけ呼び出す
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // 1. 初期データ読込
  useEffect(() => {
    const initData = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const currentId = urlParams.get("id");

      if (!currentId) {
        window.location.href = "/";
        return;
      }
      setTournamentId(currentId);

      if (!supabase) {
        setSaveStatus("offline");
        setIsEditable(true);
        const saved = localStorage.getItem("equestrian-data-v3");
        if (saved) {
          try {
            const parsed = JSON.parse(saved);
            setTabs(normalizeTabs(parsed.tabs || []));
            setActiveTabId(parsed.activeTabId || "");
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
          const loadedTabs = normalizeTabs(payload.tabs || []);
          const loadedThreshold = payload.minIntervalThreshold !== undefined ? payload.minIntervalThreshold : 5;
          const dbPassword = payload.editPassword || "";

          setTournamentName(loadedName);
          setTabs(loadedTabs);
          setActiveTabId(payload.activeTabId || (loadedTabs[0]?.id || ""));
          setMinIntervalThreshold(loadedThreshold);
          setSavedPassword(dbPassword);

          // 初期ロード時のスナップショットを記録（画面を開いた瞬間の無駄な保存を防止）
          lastSavedSnapshotRef.current = JSON.stringify({
            tabs: loadedTabs,
            tournamentName: loadedName,
            minIntervalThreshold: loadedThreshold,
            savedPassword: dbPassword,
          });

          const sessionPw = sessionStorage.getItem(`eq_auth_${currentId}`);
          if (dbPassword === "" || sessionPw === dbPassword) {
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

  // 2. リアルタイム同期
  useEffect(() => {
    if (!supabase || !tournamentId) return;

    const channel = supabase
      .channel(`tournament:${tournamentId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tournaments", filter: `id=eq.${tournamentId}` },
        (payload) => {
          if (payload.new && payload.new.data) {
            isRemoteUpdateRef.current = true;
            const remoteData = payload.new.data;
            const remoteName = payload.new.name || remoteData.tournamentName || "";
            const remoteTabs = remoteData.tabs ? normalizeTabs(remoteData.tabs) : undefined;
            const remoteThreshold = remoteData.minIntervalThreshold;

            setTournamentName(remoteName);
            if (remoteTabs) {
              setTabs(remoteTabs);
              // 自分が開いていたタブが削除された場合のみ、先頭タブにフォールバックする
              setActiveTabId((prevId) =>
                remoteTabs.some((t: TabData) => t.id === prevId) ? prevId : (remoteTabs[0]?.id || "")
              );
            }
            // activeTabIdの強制同期を行わない（各端末で自由に別のタブを閲覧可能にする）
            if (remoteThreshold !== undefined) setMinIntervalThreshold(remoteThreshold);

            lastSavedSnapshotRef.current = JSON.stringify({
              tabs: remoteTabs || tabs,
              tournamentName: remoteName,
              minIntervalThreshold: remoteThreshold !== undefined ? remoteThreshold : minIntervalThreshold,
              savedPassword: remoteData.editPassword ?? savedPassword,
            });
            
            setTimeout(() => { isRemoteUpdateRef.current = false; }, 300);
          }
        }
      ).subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [tournamentId]);

  // 3-A. ローカルストレージ保存（タブ切り替えを含む）
  useEffect(() => {
    if (!isLoaded) return;
    localStorage.setItem("equestrian-data-v3", JSON.stringify({ tabs, activeTabId, tournamentName, minIntervalThreshold }));
  }, [tabs, activeTabId, tournamentName, minIntervalThreshold, isLoaded]);

  // 3-B. Supabaseオートセーブ処理（タブ切り替えだけではDB保存を走らせない）
  useEffect(() => {
    if (!isLoaded || !isEditable || isRemoteUpdateRef.current || !supabase || !tournamentId) return;

    const currentSnapshot = JSON.stringify({
      tabs,
      tournamentName,
      minIntervalThreshold,
      savedPassword,
    });

    // 実データ（表の中身・大会名・閾値・パスワード）に変化がなければDB通信をスキップ
    if (currentSnapshot === lastSavedSnapshotRef.current) return;
    lastSavedSnapshotRef.current = currentSnapshot;

    setSaveStatus("saving");
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    autosaveTimerRef.current = setTimeout(async () => {
      try {
        const { error } = await supabase.from("tournaments").upsert({
            id: tournamentId,
            name: tournamentName,
            data: {
              tabs,
              activeTabId: activeTabIdRef.current,
              tournamentName,
              minIntervalThreshold,
              editPassword: savedPassword
            },
            updated_at: new Date().toISOString()
          });
        if (error) setSaveStatus("error");
        else setSaveStatus("saved");
      } catch (e) {
        setSaveStatus("error");
      }
    }, 500);
  }, [tabs, tournamentName, minIntervalThreshold, isLoaded, isEditable, tournamentId, savedPassword]);

  useEffect(() => {
    const handleClickOutside = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    window.addEventListener("click", handleClickOutside);
    return () => window.removeEventListener("click", handleClickOutside);
  }, []);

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

  const handleToggleMode = () => {
    if (isEditable) {
      setIsEditable(false);
      sessionStorage.removeItem(`eq_auth_${tournamentId}`);
    } else {
      if (!savedPassword) setIsEditable(true);
      else setIsAuthModalOpen(true);
    }
  };

  const closeModal = () => setModal((prev) => ({ ...prev, isOpen: false }));

  const showAlert = (title: string, message: string) => {
    setModal({ isOpen: true, title, message, type: "alert" });
  };

  const showConfirm = (title: string, message: string | React.ReactNode, confirmLabel: string, confirmColor: string, onConfirm: () => void) => {
    setModal({ isOpen: true, title, message, type: "confirm", confirmLabel, confirmColor, onConfirm });
  };

  const activeTab = tabs.find((t) => t.id === activeTabId);

  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setIsShareCopied(true);
      setTimeout(() => setIsShareCopied(false), 2000);
    } catch (e) {
      showAlert("エラー", "URLのコピーに失敗しました。");
    }
  };

  const addTab = () => {
    if (!isEditable) return;
    const newTab = { id: crypto.randomUUID(), name: `新競技 ${tabs.length + 1}`, rows: createEmptyRows(100) };
    setTabs([...tabs, newTab]);
    setActiveTabId(newTab.id);
    setTimeout(() => scrollTabs("right"), 100);
  };

  const updateTabName = (id: string, name: string) => {
    if (!isEditable) return;
    setTabs(tabs.map((t) => (t.id === id ? { ...t, name } : t)));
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
        if (activeTabId === id) setActiveTabId(newTabs[0].id);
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
    let csvContent = `\uFEFF競技名,${COLUMNS.map((c) => c.name).join(",")}\n`;
    tabs.forEach((tab) => {
      tab.rows.forEach((row) => {
        const hasData = row.values.some((v) => v.trim() !== "");
        if (hasData) {
          const rowStr = [tab.name, ...row.values].map((v) => `"${v.replace(/"/g, '""')}"`).join(",");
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
        setTabs(normalizeTabs(parsed.tabs || []));
        setActiveTabId(parsed.activeTabId);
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
    const newRows = [...activeTab.rows];
    newRows[rowIndex].values[colIndex] = value;
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>, startRow: number, startCol: number) => {
    e.preventDefault();
    if (!isEditable || !activeTab) return;

    const pasteData = e.clipboardData.getData("text");
    const pasteRows = pasteData.split("\n").map((row) => row.split("\t"));
    const newRows = [...activeTab.rows];

    pasteRows.forEach((row, rIdx) => {
      if (startRow + rIdx >= newRows.length) return;
      row.forEach((cellVal, cIdx) => {
        if (startCol + cIdx < COLUMNS.length) {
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
      if (activeTab.rows[i].values[2].trim() !== "") {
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
    const newEmptyRow = { id: crypto.randomUUID(), values: Array(COLUMNS.length).fill("") };
    const newRows = [...activeTab.rows];
    newRows.splice(contextMenu.rowIndex, 0, newEmptyRow);
    setTabs(tabs.map((t) => (t.id === activeTabId ? { ...t, rows: newRows } : t)));
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleDeleteSingleRow = () => {
    if (contextMenu.rowIndex === null || !activeTab || !isEditable) return;
    const newRows = activeTab.rows.filter((_, idx) => idx !== context