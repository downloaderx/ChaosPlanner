import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  X,
  ArrowRight,
  ArrowLeft,
  Check,
  Clock,
  LogOut,
  KeyRound,
  Trash2,
  ArchiveRestore,
  UserCircle,
  ChevronDown,
  Play,
  Pause,
  RotateCcw,
  Lightbulb,
  Trophy,
  Music2,
  Info,
  Hash,
  Pencil,
  FolderOpen,
  Shuffle,
  Target,
  Quote,
  Image as ImageIcon,
  Columns3,
  Upload,
} from "lucide-react";
import { supabase } from "./supabaseClient";
import { loadAccountItems } from "./loadAccountItems";
import { ThemeSwitcher } from "./theme.jsx";
import ProjectView from "./ProjectView.jsx";
import TaskSearch from "./TaskSearch.jsx";
import { dayKey, deviceTimezone } from "./goalProgress";
import { useCustomAudio } from "./useCustomAudio.js";
import "./project-view.css";

const ROTATIONS = [-2, 1.5, -1, 2, -1.5, 1, -2.5, 0.5];
const WeeklyGoalChart = lazy(() => import("./WeeklyGoalChart.jsx"));
const ACTIVE_CAP = 6;
const ARCHIVE_LIMIT = 100;
const PROJECT_TASK_PREVIEW_LIMIT = 5;
const POMODORO_FOCUS_SECONDS = 25 * 60;
const POMODORO_BREAK_SECONDS = 5 * 60;
const POMODORO_AUDIO_SRC = "/audio/pomodoro.mp3";
const POMODORO_VOLUME_DEFAULT = 0.55;
const DAILY_GOAL_DEFAULT = 3;
const DAILY_GOAL_MAX = 20;
const POMODORO_STORAGE_VERSION = 1;
const GUEST_ITEMS_STORAGE_KEY = "the-one-thing-guest-items";
const GUEST_SYNC_PROMPT_SNOOZE_KEY = "the-one-thing-guest-sync-prompt-snoozed-at";
const GUEST_SYNC_PROMPT_DELAY_MS = 2 * 60 * 1000;
const GUEST_SYNC_PROMPT_SNOOZE_MS = 24 * 60 * 60 * 1000;
const GUEST_SYNC_PROMPT_MIN_ITEMS = 3;
const REMOTE_SYNC_INTERVAL_MS = 2 * 60 * 1000;
const TAG_SORT_STORAGE_PREFIX = "the-one-thing-tag-sort";
const ITEM_IMAGE_STORAGE_PREFIX = "the-one-thing-item-images";
const QUOTE_NOTES_STORAGE_PREFIX = "the-one-thing-quote-notes";
const QUOTE_ROTATION_STORAGE_PREFIX = "the-one-thing-quote-rotation";
const QUOTE_ITEM_PREFIX = "[[quote-note]]";
const QUOTE_ROTATION_MINUTE_OPTIONS = [1, 3, 5, 10, 15, 30];
const ITEM_IMAGE_MAX_SIZE = 640;
const ITEM_IMAGE_QUALITY = 0.72;
const PERIOD_FOCUS_STORAGE_PREFIX = "the-one-thing-period-focus";
const PERIOD_FOCUS_MONTH_OPTIONS = [3, 6, 9, 12];
const PERIOD_FOCUS_CHANGE_LIMIT = 2;
const PROJECT_TAG_PALETTE = [
  { bg: "#ffe3e0", border: "#ef8f86", text: "#8c2d28" },
  { bg: "#fff0bf", border: "#d6a934", text: "#684b00" },
  { bg: "#dff6dd", border: "#74b96e", text: "#245b25" },
  { bg: "#d7f2f0", border: "#5fb6b1", text: "#145f5c" },
  { bg: "#dcecff", border: "#76a8e8", text: "#214e8a" },
  { bg: "#eadfff", border: "#a98ce4", text: "#4e3388" },
  { bg: "#ffe0ef", border: "#e68ab4", text: "#8a2e5b" },
  { bg: "#e7ead2", border: "#9eaa58", text: "#515920" },
];

function clampPomodoroVolume(value) {
  const volume = Number(value);
  return Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : POMODORO_VOLUME_DEFAULT;
}

function readStoredPomodoroVolume(userId) {
  if (typeof window === "undefined") return POMODORO_VOLUME_DEFAULT;

  try {
    const raw = localStorage.getItem(`pomodoro-volume-${userId}`);
    if (raw === null || raw.trim() === "") return POMODORO_VOLUME_DEFAULT;
    const stored = Number(raw);
    if (!Number.isFinite(stored)) return POMODORO_VOLUME_DEFAULT;
    return clampPomodoroVolume(stored > 1 ? stored / 100 : stored);
  } catch {
    return POMODORO_VOLUME_DEFAULT;
  }
}

function rotationFromId(id) {
  const str = String(id || "");
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) % 997;
  }
  return ROTATIONS[hash % ROTATIONS.length];
}

function normalizeItem(row) {
  const text = String(row.text || "").trim().slice(0, 220);
  const imageUrl = String(row.image_url || row.imageUrl || "").trim();
  return {
    id: row.id,
    text,
    column: row.column,
    projectTag: row.project_tag || "",
    imageUrl,
    imageAlt: String(row.image_alt || row.imageAlt || text || "task image").trim().slice(0, 120),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    deletedAt: row.deleted_at || null,
    rot: rotationFromId(row.id),
  };
}

function createLocalItem({
  column,
  text,
  projectTag = "",
  imageUrl = "",
  startedAt = new Date().toISOString(),
  finishedAt = null,
  deletedAt = null,
}) {
  const normalizedText = String(text || "").trim().slice(0, 220);
  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    user_id: "guest",
    column,
    text: normalizedText,
    project_tag: projectTag || null,
    image_url: String(imageUrl || "").trim() || null,
    image_alt: normalizedText || "task image",
    started_at: startedAt,
    finished_at: finishedAt,
    deleted_at: deletedAt,
  };
}

function readGuestItems() {
  if (typeof window === "undefined") return [];

  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_ITEMS_STORAGE_KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeGuestItems(items) {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(GUEST_ITEMS_STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    throw new Error("Could not save guest data in this browser.");
  }
}

function getItemImageStorageKey(userId) {
  return `${ITEM_IMAGE_STORAGE_PREFIX}-${userId}`;
}

function readStoredItemImages(userId) {
  if (typeof window === "undefined") return {};

  try {
    const parsed = JSON.parse(localStorage.getItem(getItemImageStorageKey(userId)));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    return {};
  }
}

function writeStoredItemImages(userId, images) {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(getItemImageStorageKey(userId), JSON.stringify(images));
  } catch (err) {
    // The remote row still exists; local image fallback can fail quietly if storage is full.
  }
}

function rememberStoredItemImage(userId, itemId, imageUrl, imageAlt = "task image") {
  if (!itemId || !imageUrl) return;
  const images = readStoredItemImages(userId);
  images[itemId] = { imageUrl, imageAlt };
  writeStoredItemImages(userId, images);
}

function applyStoredItemImages(items, userId) {
  const storedImages = readStoredItemImages(userId);
  return items.map((item) => {
    const storedImage = storedImages[item.id];
    if (!storedImage || item.imageUrl) return item;
    return {
      ...item,
      imageUrl: storedImage.imageUrl || "",
      imageAlt: storedImage.imageAlt || item.imageAlt,
    };
  });
}

function getQuoteNotesStorageKey(userId) {
  return `${QUOTE_NOTES_STORAGE_PREFIX}-${userId}`;
}

function getQuoteMigrationStorageKey(userId, target) {
  return `${QUOTE_NOTES_STORAGE_PREFIX}-${userId}-${target}-migrated`;
}

function normalizeQuoteNote(row) {
  const text = String(row.text || "").trim().slice(0, 220);
  return {
    id: row.id,
    text,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
  };
}

function hasItemContent(item) {
  return Boolean(item.text || item.imageUrl);
}

function hasQuoteNoteContent(note) {
  return Boolean(note.text);
}

function encodeQuoteItemText(text) {
  return `${QUOTE_ITEM_PREFIX}${String(text || "").trim().slice(0, 220)}`;
}

function decodeQuoteItemText(text) {
  const value = String(text || "");
  return value.startsWith(QUOTE_ITEM_PREFIX) ? value.slice(QUOTE_ITEM_PREFIX.length).trim() : "";
}

function isQuoteFallbackItem(row) {
  return String(row?.text || "").startsWith(QUOTE_ITEM_PREFIX);
}

function createLocalQuoteNote(text) {
  return {
    id: `quote-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: String(text || "").trim().slice(0, 220),
    createdAt: new Date().toISOString(),
  };
}

function readStoredQuoteNotes(userId) {
  if (typeof window === "undefined") return [];

  try {
    const parsed = JSON.parse(localStorage.getItem(getQuoteNotesStorageKey(userId)));
    return Array.isArray(parsed) ? parsed.map(normalizeQuoteNote).filter(hasQuoteNoteContent) : [];
  } catch (err) {
    return [];
  }
}

function writeStoredQuoteNotes(userId, notes) {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(getQuoteNotesStorageKey(userId), JSON.stringify(notes.map(normalizeQuoteNote).filter(hasQuoteNoteContent)));
  } catch (err) {
    throw new Error("Could not save quote notes in this browser.");
  }
}

function readStoredQuoteRotationMinutes(userId) {
  if (typeof window === "undefined") return 5;

  const stored = Number(localStorage.getItem(`${QUOTE_ROTATION_STORAGE_PREFIX}-${userId}`));
  return QUOTE_ROTATION_MINUTE_OPTIONS.includes(stored) ? stored : 5;
}

function resizeItemImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith("image/")) {
      reject(new Error("Please choose an image file."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Could not prepare that image."));
      image.onload = () => {
        const scale = Math.min(1, ITEM_IMAGE_MAX_SIZE / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Could not prepare that image."));
          return;
        }

        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", ITEM_IMAGE_QUALITY));
      };
      image.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function guestSyncPromptSnoozed() {
  if (typeof window === "undefined") return true;

  const snoozedAt = Number(localStorage.getItem(GUEST_SYNC_PROMPT_SNOOZE_KEY));
  return Number.isFinite(snoozedAt) && Date.now() - snoozedAt < GUEST_SYNC_PROMPT_SNOOZE_MS;
}

function snoozeGuestSyncPrompt() {
  if (typeof window === "undefined") return;
  localStorage.setItem(GUEST_SYNC_PROMPT_SNOOZE_KEY, String(Date.now()));
}

function prepareGuestItemsForInsert(items, userId, includeProjectTag = true, includeImages = true) {
  return items
    .filter((item) => hasItemContent(normalizeItem(item)) && ["thoughts", "setaside", "focus", "log"].includes(item.column))
    .map((item) => {
      const normalized = normalizeItem(item);
      const row = {
        user_id: userId,
        column: item.column,
        text: normalized.text,
        started_at: item.started_at || new Date().toISOString(),
        finished_at: item.finished_at || null,
      };

      if (includeProjectTag) {
        row.project_tag = item.project_tag || null;
      }

      if (includeImages) {
        row.image_url = normalized.imageUrl || null;
        row.image_alt = normalized.imageAlt || null;
      }

      return row;
    });
}

function normalizeProjectTag(value) {
  return value.trim().replace(/^#+/, "").replace(/\s+/g, " ").slice(0, 40);
}

function getProjectTagColor(projectTag) {
  const normalized = projectTag.trim().toLowerCase();
  let hash = 0;

  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) % 9973;
  }

  return PROJECT_TAG_PALETTE[hash % PROJECT_TAG_PALETTE.length];
}

function getProjectTagStyle(projectTag) {
  const color = getProjectTagColor(projectTag);
  return {
    "--project-chip-bg": color.bg,
    "--project-chip-border": color.border,
    "--project-chip-text": color.text,
  };
}

function buildWheelGradient(slices) {
  const visualSlices = slices.length
    ? slices
    : PROJECT_TAG_PALETTE.slice(0, 6).map((color, index) => ({ ...color, label: `slot ${index + 1}` }));
  const sliceSize = 360 / visualSlices.length;
  const stops = visualSlices
    .map((slice, index) => {
      const start = Math.round(index * sliceSize * 10) / 10;
      const end = Math.round((index + 1) * sliceSize * 10) / 10;
      return `${slice.bg} ${start}deg ${end}deg`;
    })
    .join(", ");

  return `conic-gradient(from 18deg, ${stops})`;
}

function getWheelSlices(items) {
  const sample = items.length ? items.slice(0, 10) : [];
  return sample.map((item) => {
    const color = getProjectTagColor(item.projectTag || item.sourceColumn);
    return {
      ...color,
      label: item.projectTag || item.sourceColumn,
    };
  });
}

function isMissingProjectTagColumn(error) {
  return (
    error?.code === "42703" ||
    error?.message?.toLowerCase().includes("project_tag") ||
    error?.details?.toLowerCase().includes("project_tag")
  );
}

function isMissingDeletedAtColumn(error) {
  return (
    error?.code === "42703" ||
    error?.message?.toLowerCase().includes("deleted_at") ||
    error?.details?.toLowerCase().includes("deleted_at")
  );
}

function isMissingQuoteNotes(error) {
  const message = `${error?.message || ""} ${error?.details || ""}`.toLowerCase();
  return error?.code === "42P01" || message.includes("quote_notes");
}

function isMissingItemImageColumns(error) {
  const message = `${error?.message || ""} ${error?.details || ""}`.toLowerCase();
  return error?.code === "42703" || message.includes("image_url") || message.includes("image_alt");
}

function isMissingUserSettings(error) {
  const message = `${error?.message || ""} ${error?.details || ""}`.toLowerCase();
  return error?.code === "42P01" || message.includes("user_settings");
}

function isMissingPeriodFocusSettings(error) {
  const message = `${error?.message || ""} ${error?.details || ""}`.toLowerCase();
  return error?.code === "42703" || message.includes("period_focus");
}

function sortNewestFirst(a, b, field = "startedAt") {
  return new Date(b[field] || 0).getTime() - new Date(a[field] || 0).getTime();
}

function sortByProjectThenText(items) {
  return [...items].sort((a, b) => {
    const aTag = (a.projectTag || "").trim();
    const bTag = (b.projectTag || "").trim();

    if (aTag && !bTag) return -1;
    if (!aTag && bTag) return 1;

    const tagCompare = aTag.localeCompare(bTag, undefined, { sensitivity: "base", numeric: true });
    if (tagCompare !== 0) return tagCompare;

    const textCompare = (a.text || "").localeCompare(b.text || "", undefined, { sensitivity: "base", numeric: true });
    if (textCompare !== 0) return textCompare;

    return sortNewestFirst(a, b);
  });
}

function readStoredTagSort(userId, column) {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(`${TAG_SORT_STORAGE_PREFIX}-${userId}-${column}`) === "true";
}

function getPeriodFocusStorageKey(userId) {
  return `${PERIOD_FOCUS_STORAGE_PREFIX}-${userId}`;
}

function getDefaultPeriodFocus() {
  return {
    text: "",
    months: 3,
    startedAt: "",
    changeCount: 0,
  };
}

function sanitizePeriodFocus(value) {
  const next = value && typeof value === "object" ? value : {};
  const months = PERIOD_FOCUS_MONTH_OPTIONS.includes(Number(next.months)) ? Number(next.months) : 3;

  return {
    text: normalizeProjectTag(String(next.text || "")),
    months,
    startedAt: next.startedAt || "",
    changeCount: Math.max(0, Math.min(PERIOD_FOCUS_CHANGE_LIMIT, Math.round(Number(next.changeCount) || 0))),
  };
}

function readStoredPeriodFocus(userId) {
  if (typeof window === "undefined") return getDefaultPeriodFocus();

  try {
    const stored = JSON.parse(localStorage.getItem(getPeriodFocusStorageKey(userId)));
    return sanitizePeriodFocus(stored);
  } catch (err) {
    return getDefaultPeriodFocus();
  }
}

function focusFromSettingsRow(data) {
  return sanitizePeriodFocus({
    text: data?.period_focus_text || "",
    months: data?.period_focus_months,
    startedAt: data?.period_focus_started_on || "",
    changeCount: data?.period_focus_change_count,
  });
}

function writeStoredPeriodFocus(userId, value) {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(getPeriodFocusStorageKey(userId), JSON.stringify(sanitizePeriodFocus(value)));
  } catch (err) {
    // localStorage unavailable - the season focus just won't persist for this browser.
  }
}

function removeStoredPeriodFocus(userId) {
  if (typeof window === "undefined") return;

  try {
    localStorage.removeItem(getPeriodFocusStorageKey(userId));
  } catch (err) {
    // localStorage unavailable - nothing to remove.
  }
}

function summarizeSuggestionAnchor(text) {
  const normalized = (text || "").trim().replace(/\s+/g, " ");
  if (normalized.length <= 72) return normalized;

  return `${normalized.slice(0, 69).trim()}...`;
}

function formatTimer(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getNextPomodoroMode(mode) {
  return mode === "focus" ? "break" : "focus";
}

function getPomodoroDuration(mode) {
  return mode === "focus" ? POMODORO_FOCUS_SECONDS : POMODORO_BREAK_SECONDS;
}

function getDailyGoalRank(clearedCount, goal) {
  const safeGoal = Math.max(1, goal);
  const ratio = clearedCount / safeGoal;

  if (ratio >= 3) return { label: "Diamond", className: "diamond", icon: "💎" };
  if (ratio >= 2) return { label: "Platinum", className: "platinum", icon: "🏅" };
  if (ratio >= 1) return { label: "Gold", className: "gold", icon: "🥇" };
  if (ratio >= 0.5) return { label: "Silver", className: "silver", icon: "🥈" };
  if (ratio >= 1 / 3) return { label: "Bronze", className: "bronze", icon: "🥉" };
  return null;
}

function getDailyGoalMilestones(goal) {
  const safeGoal = Math.max(1, goal);

  return {
    bronze: Math.max(1, Math.ceil(safeGoal / 3)),
    silver: Math.max(1, Math.ceil(safeGoal / 2)),
    gold: safeGoal,
    platinum: safeGoal * 2,
    diamond: safeGoal * 3,
  };
}

function normalizeDailyGoalValue(value) {
  const goal = Number(value);
  return Number.isFinite(goal) && goal > 0 ? Math.max(1, Math.min(DAILY_GOAL_MAX, Math.round(goal))) : DAILY_GOAL_DEFAULT;
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDateKey(value) {
  const [year, month, day] = String(value || "")
    .split("-")
    .map(Number);
  if (!year || !month || !day) return null;

  const date = new Date(year, month - 1, day);
  return Number.isFinite(date.getTime()) ? date : null;
}

function addMonthsToDate(date, months) {
  const next = new Date(date);
  const originalDay = next.getDate();
  next.setMonth(next.getMonth() + months);

  if (next.getDate() !== originalDay) {
    next.setDate(0);
  }

  return next;
}

function formatPeriodDate(date) {
  if (!date || !Number.isFinite(date.getTime())) return "";

  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function getPeriodFocusTiming(focus) {
  if (!focus?.text || !focus?.startedAt) {
    return {
      label: "",
      detail: "",
      progress: 0,
      daysLeft: null,
    };
  }

  const start = parseLocalDateKey(focus.startedAt);
  if (!start) {
    return {
      label: "",
      detail: "",
      progress: 0,
      daysLeft: null,
    };
  }

  const end = addMonthsToDate(start, focus.months);
  const today = parseLocalDateKey(getLocalDateKey());
  const totalMs = Math.max(1, end.getTime() - start.getTime());
  const elapsedMs = Math.max(0, today.getTime() - start.getTime());
  const remainingMs = end.getTime() - today.getTime();
  const daysLeft = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  const progress = Math.max(0, Math.min(100, Math.round((elapsedMs / totalMs) * 100)));

  return {
    label: daysLeft === 0 ? "time is up" : `${daysLeft}d left`,
    detail: `${formatPeriodDate(start)} -> ${formatPeriodDate(end)}`,
    progress,
    daysLeft,
  };
}

function readPomodoroAudioState(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(`pomodoro-audio-state-${userId}`));
    if (saved?.version === 1) return {
      enabled: saved.enabled !== false,
      source: typeof saved.source === "string" ? saved.source : "default",
      position: Number.isFinite(saved.position) && saved.position >= 0 ? saved.position : 0,
    };
  } catch { /* Storage can be unavailable. */ }
  return { enabled: true, source: "default", position: 0 };
}

function getInitialPomodoroState(userId) {
  const fallback = {
    mode: "focus",
    seconds: POMODORO_FOCUS_SECONDS,
    running: false,
    resumedAfterReload: false,
  };

  if (typeof window === "undefined") return fallback;

  try {
    const stored = JSON.parse(localStorage.getItem(`pomodoro-state-${userId}`));
    if (!stored || stored.version !== POMODORO_STORAGE_VERSION) return fallback;

    const mode = stored.mode === "break" ? "break" : "focus";
    const savedSeconds = Number(stored.seconds);
    const seconds = Number.isFinite(savedSeconds) ? Math.max(0, Math.min(getPomodoroDuration(mode), savedSeconds)) : fallback.seconds;

    if (!stored.running) {
      return { mode, seconds: seconds || getPomodoroDuration(mode), running: false, resumedAfterReload: false };
    }

    const savedAt = Number(stored.savedAt);
    const elapsed = Number.isFinite(savedAt) ? Math.floor((Date.now() - savedAt) / 1000) : 0;
    const remaining = Math.max(0, seconds - Math.max(0, elapsed));

    if (remaining > 0) {
      return { mode, seconds: remaining, running: true, resumedAfterReload: true };
    }

    const nextMode = getNextPomodoroMode(mode);
    return { mode: nextMode, seconds: getPomodoroDuration(nextMode), running: false, resumedAfterReload: false };
  } catch (err) {
    return fallback;
  }
}

export default function BufferPlanner({ user, theme, onThemeChange, onExitGuest }) {
  const [taskSearchQuery, setTaskSearchQuery] = useState("");
  const [plannerView, setPlannerView] = useState(() => {
    try {
      const requested = new URLSearchParams(window.location.search).get("view");
      if (requested === "columns" || requested === "projects") return requested;
      return localStorage.getItem("planner-view") === "projects" ? "projects" : "columns";
    }
    catch { return "columns"; }
  });
  useEffect(() => {
    try { localStorage.setItem("planner-view", plannerView); } catch { /* Browser storage is optional. */ }
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== plannerView) {
      url.searchParams.set("view", plannerView);
      window.history.replaceState(null, "", url);
    }
  }, [plannerView]);
  useEffect(() => {
    const restoreView = () => setPlannerView(new URLSearchParams(window.location.search).get("view") === "projects" ? "projects" : "columns");
    window.addEventListener("popstate", restoreView);
    return () => window.removeEventListener("popstate", restoreView);
  }, []);
  function switchPlannerView(view) {
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== view) {
      url.searchParams.set("view", view);
      window.history.pushState(null, "", url);
    }
    setPlannerView(view);
  }
  function openColumns(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setTaskSearchQuery("");
    switchPlannerView("columns");
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  const [thoughts, setThoughts] = useState([]);
  const [setAside, setSetAside] = useState([]);
  const [focus, setFocus] = useState(null);
  const [log, setLog] = useState([]);
  const [trash, setTrash] = useState([]);
  const [draft, setDraft] = useState("");
  const [draftProject, setDraftProject] = useState("");
  const [unstuckOpen, setUnstuckOpen] = useState(false);
  const [unstuckProject, setUnstuckProject] = useState("");
  const [unstuckSuggestions, setUnstuckSuggestions] = useState([]);
  const [wheelResult, setWheelResult] = useState(null);
  const [wheelAngle, setWheelAngle] = useState(0);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [editingItemId, setEditingItemId] = useState(null);
  const [editingItemValue, setEditingItemValue] = useState("");
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [editingProjectValue, setEditingProjectValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const [projectTagAvailable, setProjectTagAvailable] = useState(true);
  const [itemImagesAvailable, setItemImagesAvailable] = useState(true);
  const [trashAvailable, setTrashAvailable] = useState(true);
  const [quoteNotesAvailable, setQuoteNotesAvailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState("");
  const [accountError, setAccountError] = useState("");
  const [pendingUndo, setPendingUndo] = useState(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [initialPomodoro] = useState(() => getInitialPomodoroState(user.id));
  const [pomodoroMode, setPomodoroMode] = useState(initialPomodoro.mode);
  const [pomodoroSeconds, setPomodoroSeconds] = useState(initialPomodoro.seconds);
  const [pomodoroRunning, setPomodoroRunning] = useState(initialPomodoro.running);
  const [pomodoroHelpOpen, setPomodoroHelpOpen] = useState(false);
  const [initialAudio] = useState(() => readPomodoroAudioState(user.id));
  const [pomodoroMusicEnabled, setPomodoroMusicEnabled] = useState(initialAudio.enabled);
  const [pomodoroReloadNotice, setPomodoroReloadNotice] = useState(false);
  const [pomodoroAutoplayBlocked, setPomodoroAutoplayBlocked] = useState(false);
  const [pomodoroAudioNotice, setPomodoroAudioNotice] = useState("");
  const customAudio = useCustomAudio(user.id, Boolean(user.isGuest));
  const customAudioInputRef = useRef(null);
  const [pomodoroVolume, setPomodoroVolume] = useState(() => readStoredPomodoroVolume(user.id));
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [openProjectStat, setOpenProjectStat] = useState(null);
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedItemImage, setSelectedItemImage] = useState(null);
  const [quoteNotes, setQuoteNotes] = useState(() => readStoredQuoteNotes(user.id));
  const [quoteDraft, setQuoteDraft] = useState("");
  const [draftImage, setDraftImage] = useState("");
  const [quotePanelOpen, setQuotePanelOpen] = useState(false);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [quoteRotationMinutes, setQuoteRotationMinutes] = useState(() => readStoredQuoteRotationMinutes(user.id));
  const [liveTagSort, setLiveTagSort] = useState(() => readStoredTagSort(user.id, "live"));
  const [laterTagSort, setLaterTagSort] = useState(() => readStoredTagSort(user.id, "later"));
  const [periodFocus, setPeriodFocus] = useState(() => readStoredPeriodFocus(user.id));
  const [periodFocusDraft, setPeriodFocusDraft] = useState(() => readStoredPeriodFocus(user.id).text);
  const [periodFocusMonthsDraft, setPeriodFocusMonthsDraft] = useState(() => readStoredPeriodFocus(user.id).months);
  const [periodFocusOpen, setPeriodFocusOpen] = useState(false);
  const [periodFocusInfoOpen, setPeriodFocusInfoOpen] = useState(false);
  const [periodFocusSyncAvailable, setPeriodFocusSyncAvailable] = useState(true);
  const [appInfoOpen, setAppInfoOpen] = useState(false);
  const [goalInfoOpen, setGoalInfoOpen] = useState(false);
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [guestSyncPromptVisible, setGuestSyncPromptVisible] = useState(false);
  const [guestSyncPromptHandled, setGuestSyncPromptHandled] = useState(false);
  const [dailyGoal, setDailyGoal] = useState(() => {
    if (typeof window === "undefined") return DAILY_GOAL_DEFAULT;
    if (!user.isGuest) return DAILY_GOAL_DEFAULT;
    const stored = Number(localStorage.getItem(`daily-goal-${user.id}`));
    return Number.isFinite(stored) && stored > 0 ? stored : DAILY_GOAL_DEFAULT;
  });
  const [dailyGoalDraft, setDailyGoalDraft] = useState(() => String(dailyGoal));
  const [dailyGoalChangedOn, setDailyGoalChangedOn] = useState(() => {
    if (!user.isGuest || typeof window === "undefined") return "";
    return localStorage.getItem(`daily-goal-changed-on-${user.id}`) || "";
  });
  const [settingsAvailable, setSettingsAvailable] = useState(true);
  const [settingsLoaded, setSettingsLoaded] = useState(Boolean(user.isGuest));
  const [dailyGoalSaving, setDailyGoalSaving] = useState(false);
  const [goalTimezone, setGoalTimezone] = useState(deviceTimezone);
  const [goalToday, setGoalToday] = useState(() => dayKey(new Date(), goalTimezone));
  useEffect(() => {
    const refresh = () => setGoalToday(dayKey(new Date(), goalTimezone));
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [goalTimezone]);
  const [goalCelebrationDismissed, setGoalCelebrationDismissed] = useState(false);
  const inputRef = useRef(null);
  const periodFocusRef = useRef(null);
  const trashDialogRef = useRef(null);
  const undoTimerRef = useRef(null);
  const pomodoroAudioRef = useRef(null);
  const audioRestoreRef = useRef(initialAudio);
  const audioSourceKeyRef = useRef(null);
  const audioSeekRef = useRef(null);
  const persistAudioRef = useRef(() => {});
  const pomodoroAudioContextRef = useRef(null);
  const pomodoroAudioGainRef = useRef(null);
  const pomodoroAudioSourceRef = useRef(null);
  const audioStartTokenRef = useRef(0);
  const pomodoroFinishedFromTickRef = useRef(false);
  const pomodoroRunningRef = useRef(pomodoroRunning);
  const pomodoroMusicEnabledRef = useRef(pomodoroMusicEnabled);
  const pomodoroVolumeRef = useRef(pomodoroVolume);
  const isGuest = Boolean(user.isGuest);
  const accountNotice = accountError || accountMessage;
  const clearedToday = log.filter(item => item.finishedAt && dayKey(item.finishedAt, goalTimezone) === goalToday);
  const archivedLog = log.slice(0, ARCHIVE_LIMIT);
  const dailyGoalProgress = Math.min(clearedToday.length, dailyGoal);
  const dailyGoalComplete = clearedToday.length >= dailyGoal;
  const dailyGoalPercent = Math.round((dailyGoalProgress / dailyGoal) * 100);
  const dailyGoalRank = getDailyGoalRank(clearedToday.length, dailyGoal);
  const dailyGoalMilestones = getDailyGoalMilestones(dailyGoal);
  const dailyGoalLockedToday = dailyGoalChangedOn === goalToday;
  const dailyGoalDraftNumber = dailyGoalDraft.trim() ? Number(dailyGoalDraft) : Number.NaN;
  const dailyGoalDraftValue = Number.isFinite(dailyGoalDraftNumber)
    ? Math.max(1, Math.min(DAILY_GOAL_MAX, Math.round(dailyGoalDraftNumber)))
    : dailyGoal;
  const dailyGoalDraftDirty = dailyGoalDraftValue !== dailyGoal;
  const dailyGoalDraftCanSave = settingsLoaded && !dailyGoalSaving && !dailyGoalLockedToday && dailyGoalDraftDirty;
  const breakUnlocked = pomodoroMode === "break";
  const currentQuoteNote = quoteNotes.length ? quoteNotes[quoteIndex % quoteNotes.length] : null;
  const displayThoughts = liveTagSort ? sortByProjectThenText(thoughts) : thoughts;
  const displaySetAside = laterTagSort ? sortByProjectThenText(setAside) : setAside;
  const wheelItems = [
    ...displayThoughts.map((item) => ({ ...item, sourceColumn: "live" })),
    ...displaySetAside.map((item) => ({ ...item, sourceColumn: "later" })),
  ];
  const wheelSlices = getWheelSlices(wheelItems);
  const wheelGradient = buildWheelGradient(wheelSlices);
  const wheelLegend = Array.from(new Set(wheelItems.map((item) => item.projectTag || item.sourceColumn))).slice(0, 4);
  const allVisibleItems = [...thoughts, ...setAside, ...(focus ? [focus] : []), ...log];
  const projectOptions = Array.from(new Set(allVisibleItems.map((item) => item.projectTag).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b)
  );
  const periodFocusProjectChoices = periodFocusDraft && !projectOptions.includes(periodFocusDraft)
    ? [periodFocusDraft, ...projectOptions]
    : projectOptions;
  const periodFocusTiming = getPeriodFocusTiming(periodFocus);
  const periodFocusChangeCount = periodFocus.changeCount || 0;
  const periodFocusChangesLeft = Math.max(0, PERIOD_FOCUS_CHANGE_LIMIT - periodFocusChangeCount);
  const periodFocusDraftChangesProject = Boolean(periodFocus.text && periodFocusDraft && periodFocusDraft !== periodFocus.text);
  const periodFocusChangeBlocked = periodFocusDraftChangesProject && periodFocusChangesLeft <= 0;
  const projectStats = Object.entries(
    log.reduce((counts, item) => {
      if (!item.projectTag) return counts;
      counts[item.projectTag] = (counts[item.projectTag] || 0) + 1;
      return counts;
    }, {})
  )
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5);
  const totalProjectTaggedItems = projectStats.reduce((sum, [, count]) => sum + count, 0);
  const maxProjectCount = projectStats[0]?.[1] || 0;
  const selectedProjectItems = selectedProject
    ? {
        live: thoughts.filter((item) => item.projectTag === selectedProject),
        focus: focus?.projectTag === selectedProject ? [focus] : [],
        setAside: setAside.filter((item) => item.projectTag === selectedProject),
        cleared: log.filter((item) => item.projectTag === selectedProject),
      }
    : null;
  const selectedProjectTotal =
    (selectedProjectItems?.live.length || 0) +
    (selectedProjectItems?.focus.length || 0) +
    (selectedProjectItems?.setAside.length || 0) +
    (selectedProjectItems?.cleared.length || 0);

  const runMutation = useCallback(
    async (action) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (err) {
        setError(err.message || "Saving failed - try again.");
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const loadQuoteNotes = useCallback(async () => {
    if (isGuest) {
      setQuoteNotesAvailable(true);
      setQuoteNotes(readStoredQuoteNotes(user.id));
      return;
    }

    async function loadFallbackQuoteItems() {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from("items")
        .select("id,text,started_at")
        .eq("user_id", user.id)
        .eq("column", "log")
        .like("text", `${QUOTE_ITEM_PREFIX}%`)
        .order("started_at", { ascending: false });

      if (fallbackError) throw fallbackError;

      let fallbackNotes = (fallbackData || [])
        .map((row) => ({
          id: row.id,
          text: decodeQuoteItemText(row.text),
          createdAt: row.started_at || new Date().toISOString(),
        }))
        .filter(hasQuoteNoteContent);

      const localNotes = readStoredQuoteNotes(user.id);
      const migrationKey = getQuoteMigrationStorageKey(user.id, "items-fallback");
      const migrated = typeof window !== "undefined" && localStorage.getItem(migrationKey) === "true";

      if (!migrated && localNotes.length) {
        const existingTexts = new Set(fallbackNotes.map((note) => note.text.toLowerCase()));
        const rows = localNotes
          .filter((note) => note.text && !existingTexts.has(note.text.toLowerCase()))
          .map((note) => ({
            user_id: user.id,
            column: "log",
            text: encodeQuoteItemText(note.text),
            started_at: note.createdAt || new Date().toISOString(),
            finished_at: note.createdAt || new Date().toISOString(),
          }));

        if (rows.length) {
          const { error: insertError } = await supabase.from("items").insert(rows);
          if (!insertError) {
            const refresh = await supabase
              .from("items")
              .select("id,text,started_at")
              .eq("user_id", user.id)
              .eq("column", "log")
              .like("text", `${QUOTE_ITEM_PREFIX}%`)
              .order("started_at", { ascending: false });

            if (!refresh.error) {
              fallbackNotes = (refresh.data || [])
                .map((row) => ({
                  id: row.id,
                  text: decodeQuoteItemText(row.text),
                  createdAt: row.started_at || new Date().toISOString(),
                }))
                .filter(hasQuoteNoteContent);
            }
          }
        }

        try {
          localStorage.setItem(migrationKey, "true");
        } catch (err) {
          // Local migration marker can wait.
        }
      }

      setQuoteNotesAvailable(false);
      setQuoteNotes(fallbackNotes);
      try {
        writeStoredQuoteNotes(user.id, fallbackNotes);
      } catch (err) {
        // Remote fallback is still loaded for this session.
      }
    }

    const { data, error: quoteError } = await supabase
      .from("quote_notes")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (quoteError) {
      if (isMissingQuoteNotes(quoteError)) {
        await loadFallbackQuoteItems();
        return;
      }

      throw quoteError;
    }

    let nextNotes = (data || []).map(normalizeQuoteNote).filter(hasQuoteNoteContent);
    const localNotes = readStoredQuoteNotes(user.id);
    const migrationKey = getQuoteMigrationStorageKey(user.id, "quote-notes");
    const migrated = typeof window !== "undefined" && localStorage.getItem(migrationKey) === "true";

    if (!migrated && localNotes.length) {
      const existingTexts = new Set(nextNotes.map((note) => note.text.toLowerCase()));
      const rows = localNotes
        .filter((note) => note.text && !existingTexts.has(note.text.toLowerCase()))
        .map((note) => ({
          user_id: user.id,
          text: note.text,
          created_at: note.createdAt || new Date().toISOString(),
        }));

      if (rows.length) {
        const { error: insertError } = await supabase.from("quote_notes").insert(rows);
        if (!insertError) {
          const refresh = await supabase
            .from("quote_notes")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false });

          if (!refresh.error) {
            nextNotes = (refresh.data || []).map(normalizeQuoteNote).filter(hasQuoteNoteContent);
          }
        }
      }

      try {
        localStorage.setItem(migrationKey, "true");
      } catch (err) {
        // Local migration marker can wait.
      }
    }

    setQuoteNotesAvailable(true);
    setQuoteNotes(nextNotes);
    try {
      writeStoredQuoteNotes(user.id, nextNotes);
    } catch (err) {
      // Remote notes loaded; local cache can wait.
    }
  }, [isGuest, user.id]);

  const saveRemotePeriodFocusSettings = useCallback(
    async (nextFocus) => {
      if (isGuest || !settingsAvailable || !periodFocusSyncAvailable) return;

      const syncedFocus = sanitizePeriodFocus(nextFocus);
      const hasFocus = Boolean(syncedFocus.text);
      const { error: settingsError } = await supabase.from("user_settings").upsert(
        {
          user_id: user.id,
          period_focus_text: hasFocus ? syncedFocus.text : null,
          period_focus_months: hasFocus ? syncedFocus.months : 3,
          period_focus_started_on: hasFocus ? syncedFocus.startedAt || getLocalDateKey() : null,
          period_focus_change_count: hasFocus ? syncedFocus.changeCount : 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

      if (settingsError) {
        if (isMissingPeriodFocusSettings(settingsError)) {
          setPeriodFocusSyncAvailable(false);
          return;
        }

        throw settingsError;
      }
    },
    [isGuest, periodFocusSyncAvailable, settingsAvailable, user.id]
  );

  const loadUserSettings = useCallback(async () => {
    if (isGuest) return;
    const { data, error: settingsError } = await supabase.rpc("ensure_daily_goal_history", { p_timezone: deviceTimezone() });
    if (settingsError) throw settingsError;
    if (!data) throw new Error("Could not load your synced goal settings.");
    setSettingsAvailable(true);
    setPeriodFocusSyncAvailable(true);
    setDailyGoal(normalizeDailyGoalValue(data.daily_goal));
    setDailyGoalChangedOn(data.daily_goal_changed_on || "");
    setGoalTimezone(data.goal_timezone || deviceTimezone());
    const remoteFocus = focusFromSettingsRow(data);
    setPeriodFocus(remoteFocus);
    setPeriodFocusDraft(remoteFocus.text);
    setPeriodFocusMonthsDraft(remoteFocus.months);
    writeStoredPeriodFocus(user.id, remoteFocus);
  }, [isGuest, user.id]);
  function showUndoToast(message, onUndo) {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }

    setPendingUndo({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      message,
      onUndo,
    });

    undoTimerRef.current = window.setTimeout(() => {
      setPendingUndo(null);
      undoTimerRef.current = null;
    }, 7000);
  }

  function dismissUndoToast() {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setPendingUndo(null);
  }

  function undoLastAction() {
    if (!pendingUndo) return;

    const undoAction = pendingUndo.onUndo;
    dismissUndoToast();

    runMutation(async () => {
      await undoAction();
      await loadItems();
    });
  }

  const migrateGuestItems = useCallback(async () => {
    if (isGuest || typeof window === "undefined") return;

    const guestItems = readGuestItems();
    if (guestItems.length === 0) return;

    let includeProjectTag = true;
    let includeImages = true;
    let rows = prepareGuestItemsForInsert(guestItems, user.id, includeProjectTag, includeImages);
    if (rows.length === 0) {
      localStorage.removeItem(GUEST_ITEMS_STORAGE_KEY);
      return;
    }

    let { error: migrationError } = await supabase.from("items").insert(rows);

    if (migrationError && isMissingProjectTagColumn(migrationError)) {
      includeProjectTag = false;
      rows = prepareGuestItemsForInsert(guestItems, user.id, includeProjectTag, includeImages);
      const retry = await supabase.from("items").insert(rows);
      migrationError = retry.error;
      setProjectTagAvailable(false);
    }

    if (migrationError && isMissingItemImageColumns(migrationError)) {
      includeImages = false;
      rows = prepareGuestItemsForInsert(guestItems, user.id, includeProjectTag, includeImages);
      const retry = await supabase.from("items").insert(rows);
      migrationError = retry.error;
      setItemImagesAvailable(false);
    }

    if (migrationError) throw migrationError;

    localStorage.removeItem(GUEST_ITEMS_STORAGE_KEY);
    localStorage.removeItem(GUEST_SYNC_PROMPT_SNOOZE_KEY);
    setAccountMessage("Imported notes from guest mode into this account.");
  }, [isGuest, user.id]);

  const loadItems = useCallback(
    async ({ enforceCap = true } = {}) => {
      setError(null);

      if (isGuest) {
        setProjectTagAvailable(true);
        setItemImagesAvailable(true);
        setTrashAvailable(true);

        let localRows = readGuestItems().filter((item) => !isQuoteFallbackItem(item));
        const normalized = applyStoredItemImages(localRows.map(normalizeItem), user.id);
        const activeItems = normalized.filter((item) => !item.deletedAt);
        const nextTrash = normalized.filter((item) => item.deletedAt).sort((a, b) => sortNewestFirst(a, b, "deletedAt"));
        const nextThoughts = activeItems.filter((item) => item.column === "thoughts").sort(sortNewestFirst);

        if (enforceCap && nextThoughts.length > ACTIVE_CAP) {
          const overflowIds = new Set(nextThoughts.slice(ACTIVE_CAP).map((item) => item.id));
          localRows = localRows.map((item) =>
            overflowIds.has(item.id)
              ? { ...item, column: "setaside", started_at: new Date().toISOString(), finished_at: null }
              : item
          );
          writeGuestItems(localRows);
          return loadItems({ enforceCap: false });
        }

        const nextSetAside = activeItems.filter((item) => item.column === "setaside").sort(sortNewestFirst);
        const focusItems = activeItems.filter((item) => item.column === "focus").sort(sortNewestFirst);
        const nextLog = activeItems
          .filter((item) => item.column === "log")
          .sort((a, b) => sortNewestFirst(a, b, "finishedAt"));

        setThoughts(nextThoughts);
        setSetAside(nextSetAside);
        setFocus(focusItems[0] || null);
        setLog(nextLog);
        setTrash(nextTrash);
        setLoaded(true);
        return;
      }

      let { data, error: loadError } = await loadAccountItems(supabase, user.id,
        "id,user_id,column,text,project_tag,image_url,image_alt,started_at,finished_at,deleted_at");

      if (loadError && isMissingItemImageColumns(loadError)) {
        setItemImagesAvailable(false);

        const fallback = await loadAccountItems(supabase, user.id,
          "id,user_id,column,text,project_tag,started_at,finished_at,deleted_at");

        data = fallback.data;
        loadError = fallback.error;
      } else if (!loadError) {
        setItemImagesAvailable(true);
      }

      if (loadError && isMissingDeletedAtColumn(loadError)) {
        setTrashAvailable(false);

        const fallback = await loadAccountItems(supabase, user.id,
          "id,user_id,column,text,project_tag,started_at,finished_at");

        data = fallback.data;
        loadError = fallback.error;
      } else if (!loadError) {
        setTrashAvailable(true);
      }

      if (loadError && isMissingProjectTagColumn(loadError)) {
        setProjectTagAvailable(false);

        const fallback = await loadAccountItems(supabase, user.id,
          "id,user_id,column,text,started_at,finished_at");

        data = fallback.data;
        loadError = fallback.error;
      } else if (!loadError) {
        setProjectTagAvailable(true);
      }

      if (loadError) throw loadError;

      const normalized = applyStoredItemImages((data || []).filter((item) => !isQuoteFallbackItem(item)).map(normalizeItem), user.id);
      const activeItems = normalized.filter((item) => !item.deletedAt);
      const nextTrash = normalized.filter((item) => item.deletedAt).sort((a, b) => sortNewestFirst(a, b, "deletedAt"));
      const nextThoughts = activeItems.filter((item) => item.column === "thoughts").sort(sortNewestFirst);

      if (enforceCap && nextThoughts.length > ACTIVE_CAP) {
        const overflow = nextThoughts.slice(ACTIVE_CAP);
        const overflowIds = overflow.map((item) => item.id);

        const { error: overflowError } = await supabase
          .from("items")
          .update({ column: "setaside" })
          .in("id", overflowIds)
          .eq("user_id", user.id);

        if (overflowError) throw overflowError;
        return loadItems({ enforceCap: false });
      }

      const nextSetAside = activeItems.filter((item) => item.column === "setaside").sort(sortNewestFirst);
      const focusItems = activeItems.filter((item) => item.column === "focus").sort(sortNewestFirst);
      const nextLog = activeItems
        .filter((item) => item.column === "log")
        .sort((a, b) => sortNewestFirst(a, b, "finishedAt"));

      setThoughts(nextThoughts);
      setSetAside(nextSetAside);
      setFocus(focusItems[0] || null);
      setLog(nextLog);
      setTrash(nextTrash);
      setLoaded(true);
    },
    [isGuest, user.id]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadPlanner() {
      try {
        if (!cancelled) await Promise.all([loadItems(), loadQuoteNotes()]);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Couldn't load your saved data.");
          setLoaded(true);
        }
      }
    }

    loadPlanner();

    return () => {
      cancelled = true;
    };
  }, [loadItems, loadQuoteNotes]);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        await loadUserSettings();
      } catch (err) {
        if (!cancelled) {
          setSettingsAvailable(false);
          setError(err.message || "Couldn't load your synced settings.");
        }
      } finally {
        if (!cancelled) setSettingsLoaded(true);
      }
    }

    loadSettings();

    return () => {
      cancelled = true;
    };
  }, [loadUserSettings]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(`${TAG_SORT_STORAGE_PREFIX}-${user.id}-live`, String(liveTagSort));
  }, [liveTagSort, user.id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(`${TAG_SORT_STORAGE_PREFIX}-${user.id}-later`, String(laterTagSort));
  }, [laterTagSort, user.id]);

  useEffect(() => {
    setQuoteNotes(readStoredQuoteNotes(user.id));
    setDraftImage("");
    setQuoteIndex(0);
    setQuotePanelOpen(false);
    setQuoteRotationMinutes(readStoredQuoteRotationMinutes(user.id));
  }, [user.id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(`${QUOTE_ROTATION_STORAGE_PREFIX}-${user.id}`, String(quoteRotationMinutes));
  }, [quoteRotationMinutes, user.id]);

  useEffect(() => {
    setQuoteIndex((index) => (quoteNotes.length ? index % quoteNotes.length : 0));
  }, [quoteNotes.length]);

  useEffect(() => {
    if (quoteNotes.length < 2) return undefined;

    const intervalId = window.setInterval(() => {
      setQuoteIndex((index) => (index + 1) % quoteNotes.length);
    }, quoteRotationMinutes * 60 * 1000);

    return () => window.clearInterval(intervalId);
  }, [quoteNotes.length, quoteRotationMinutes]);

  useEffect(() => {
    const storedFocus = readStoredPeriodFocus(user.id);
    setPeriodFocus(storedFocus);
    setPeriodFocusDraft(storedFocus.text);
    setPeriodFocusMonthsDraft(storedFocus.months);
    setPeriodFocusOpen(false);
    setPeriodFocusInfoOpen(false);
  }, [user.id]);

  useEffect(() => {
    if ((!periodFocusOpen && !periodFocusInfoOpen) || typeof document === "undefined") return undefined;

    function handlePointerDown(event) {
      if (periodFocusRef.current?.contains(event.target)) return;
      setPeriodFocusOpen(false);
      setPeriodFocusInfoOpen(false);
    }

    function handleKeyDown(event) {
      if (event.key !== "Escape") return;
      setPeriodFocusOpen(false);
      setPeriodFocusInfoOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [periodFocusOpen, periodFocusInfoOpen]);

  useEffect(() => {
    if (!trashOpen) return undefined;
    const previousFocus = document.activeElement !== document.body ? document.activeElement : document.querySelector(".account-trigger");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    trashDialogRef.current?.querySelector('button[aria-label="Close trash"]')?.focus();
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        setTrashOpen(false);
      }
      if (event.key !== "Tab") return;
      const buttons = Array.from(trashDialogRef.current?.querySelectorAll('button:not(:disabled)') || []);
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!buttons.includes(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [trashOpen]);

  useEffect(() => {
    if (guestSyncPromptHandled || guestSyncPromptVisible || guestSyncPromptSnoozed()) return undefined;

    if (!isGuest) {
      if (readGuestItems().length > 0) {
        setGuestSyncPromptVisible(true);
      }
      return undefined;
    }

    function maybeShowGuestPrompt() {
      if (readGuestItems().length >= GUEST_SYNC_PROMPT_MIN_ITEMS) {
        setGuestSyncPromptVisible(true);
      }
    }

    maybeShowGuestPrompt();
    const timerId = window.setTimeout(() => {
      if (readGuestItems().length > 0 && !guestSyncPromptSnoozed()) {
        setGuestSyncPromptVisible(true);
      }
    }, GUEST_SYNC_PROMPT_DELAY_MS);

    return () => window.clearTimeout(timerId);
  }, [guestSyncPromptHandled, guestSyncPromptVisible, isGuest, thoughts.length, setAside.length, focus, log.length]);

  useEffect(() => {
    pomodoroRunningRef.current = pomodoroRunning;
  }, [pomodoroRunning]);

  useEffect(() => {
    pomodoroMusicEnabledRef.current = pomodoroMusicEnabled;
  }, [pomodoroMusicEnabled]);

  useEffect(() => {
    applyPomodoroVolume(pomodoroVolume);
  }, [pomodoroVolume, user.id]);

  useEffect(() => {
    if (!pomodoroRunning) return undefined;

    const timerId = window.setInterval(() => {
      setPomodoroSeconds((seconds) => {
        const nextSeconds = Math.max(seconds - 1, 0);
        if (seconds > 0 && nextSeconds === 0) {
          pomodoroFinishedFromTickRef.current = true;
        }
        return nextSeconds;
      });
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [pomodoroRunning]);

  useEffect(() => {
    if (!pomodoroRunning || pomodoroSeconds !== 0) return;

    setPomodoroRunning(false);
    if (pomodoroFinishedFromTickRef.current) {
      playPomodoroChime();
      pomodoroFinishedFromTickRef.current = false;
    }
    setPomodoroMode((mode) => {
      const nextMode = getNextPomodoroMode(mode);
      setPomodoroSeconds(getPomodoroDuration(nextMode));
      return nextMode;
    });
  }, [pomodoroRunning, pomodoroSeconds]);

  useEffect(() => {
    if (!loaded) return;

    if (!focus) {
      pomodoroRunningRef.current = false;
      setPomodoroRunning(false);
      stopPomodoroMusic();
    }
    if (focus) setPomodoroAudioNotice("");
  }, [focus, loaded, pomodoroMode]);

  useEffect(() => {
    if (!loaded || !focus || !pomodoroRunning || customAudio.loading) return;

    if (pomodoroMusicEnabled) {
      startPomodoroMusic().then((started) => {
        if (!started && pomodoroRunningRef.current && pomodoroMusicEnabledRef.current) {
          setPomodoroReloadNotice(true);
        }
      });
      return;
    }

    stopPomodoroMusic();
  }, [loaded, focus?.id, pomodoroMusicEnabled, pomodoroRunning, customAudio.url, customAudio.loading]);

  persistAudioRef.current = () => {
    if (customAudio.loading) return;
    const pending = audioRestoreRef.current;
    const audio = pomodoroAudioRef.current;
    const position = pending?.source === customAudio.sourceKey ? pending.position
      : audioSourceKeyRef.current === customAudio.sourceKey ? audio?.currentTime || 0 : 0;
    try {
      localStorage.setItem(`pomodoro-audio-state-${user.id}`, JSON.stringify({
        version: 1, enabled: pomodoroMusicEnabledRef.current, source: customAudio.sourceKey, position,
      }));
    } catch { /* Playback still works without storage. */ }
  };

  useEffect(() => {
    const save = () => persistAudioRef.current();
    save();
    const timer = setInterval(save, 1000);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      save();
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [customAudio.loading, customAudio.sourceKey, pomodoroMusicEnabled, user.id]);

  useEffect(() => {
    if (!pomodoroRunning) stopPomodoroMusic();
  }, [pomodoroRunning]);

  useEffect(() => {
    if (!pomodoroReloadNotice || !pomodoroRunning || !pomodoroMusicEnabled) return undefined;

    const resume = (event) => {
      // Controls handle their own click; do not start audio just before a
      // pause/mute button immediately stops it again.
      if (event.target instanceof Element && event.target.closest("button,a,input,select,textarea,[role='button']")) return;
      resumePomodoroMusicFromInteraction();
    };

    window.addEventListener("click", resume, { capture: true });
    window.addEventListener("keydown", resume, { capture: true });

    return () => {
      window.removeEventListener("click", resume, { capture: true });
      window.removeEventListener("keydown", resume, { capture: true });
    };
  }, [pomodoroMusicEnabled, pomodoroReloadNotice, pomodoroRunning, focus?.id, customAudio.loading, customAudio.url]);

  useEffect(() => () => {
    persistAudioRef.current();
    stopPomodoroMusic();
    if (pomodoroAudioRef.current) {
      if (audioSeekRef.current) pomodoroAudioRef.current.removeEventListener("loadedmetadata", audioSeekRef.current);
      pomodoroAudioRef.current.removeAttribute("src");
      pomodoroAudioRef.current.load();
      pomodoroAudioRef.current = null;
    }
    pomodoroAudioSourceRef.current?.disconnect();
    pomodoroAudioGainRef.current?.disconnect();
    pomodoroAudioContextRef.current?.close().catch(() => {});
    pomodoroAudioSourceRef.current = null;
    pomodoroAudioGainRef.current = null;
    pomodoroAudioContextRef.current = null;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        `pomodoro-state-${user.id}`,
        JSON.stringify({
          version: POMODORO_STORAGE_VERSION,
          mode: pomodoroMode,
          seconds: pomodoroSeconds,
          running: pomodoroRunning,
          savedAt: Date.now(),
        })
      );
    } catch (err) {
      // localStorage unavailable, timer just won't persist for this session
    }
  }, [pomodoroMode, pomodoroRunning, pomodoroSeconds, user.id]);

  useEffect(() => {
    if (!isGuest) return;

    try {
      localStorage.setItem(`daily-goal-${user.id}`, String(dailyGoal));
    } catch (err) {
      // localStorage unavailable, goal just won't persist for this session
    }
  }, [dailyGoal, isGuest, user.id]);

  useEffect(() => {
    if (isGuest || typeof window === "undefined") return undefined;

    let cancelled = false;

    async function refreshSyncedSettings() {
      let canSyncPeriodFocus = true;
      let { data, error: settingsError } = await supabase
        .from("user_settings")
        .select("daily_goal,daily_goal_changed_on,period_focus_text,period_focus_months,period_focus_started_on,period_focus_change_count")
        .eq("user_id", user.id)
        .maybeSingle();

      if (settingsError && isMissingPeriodFocusSettings(settingsError)) {
        canSyncPeriodFocus = false;
        setPeriodFocusSyncAvailable(false);
        const fallback = await supabase
          .from("user_settings")
          .select("daily_goal,daily_goal_changed_on")
          .eq("user_id", user.id)
          .maybeSingle();
        data = fallback.data;
        settingsError = fallback.error;
      } else if (!settingsError) {
        setPeriodFocusSyncAvailable(true);
      }

      if (cancelled || settingsError || !data) return;
      setSettingsAvailable(true);

      const remoteGoal = normalizeDailyGoalValue(data.daily_goal);
      const remoteChangedOn = data.daily_goal_changed_on || "";
      setDailyGoal(remoteGoal);
      setDailyGoalChangedOn(remoteChangedOn);

      if (canSyncPeriodFocus) {
        const remoteFocus = focusFromSettingsRow(data);
        setPeriodFocus(remoteFocus);
        setPeriodFocusDraft(remoteFocus.text);
        setPeriodFocusMonthsDraft(remoteFocus.months);
        writeStoredPeriodFocus(user.id, remoteFocus);
      }
    }

    async function refreshRemoteData() {
      try {
        await Promise.all([loadItems(), loadQuoteNotes(), refreshSyncedSettings()]);
      } catch (err) {
        // Background sync should not interrupt the current session.
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") refreshRemoteData();
    }

    const intervalId = window.setInterval(refreshRemoteData, REMOTE_SYNC_INTERVAL_MS);

    window.addEventListener("focus", refreshRemoteData);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshRemoteData);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isGuest, loadItems, loadQuoteNotes, user.id]);

  useEffect(() => {
    setDailyGoalDraft(String(dailyGoal));
  }, [dailyGoal]);

  useEffect(() => {
    if (!dailyGoalComplete) setGoalCelebrationDismissed(false);
  }, [dailyGoalComplete]);

  useEffect(() => {
    if (!accountMessage) return undefined;

    const timerId = window.setTimeout(() => {
      setAccountMessage("");
    }, 4500);

    return () => window.clearTimeout(timerId);
  }, [accountMessage]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  function updateDailyGoalDraft(event) {
    setDailyGoalDraft(event.target.value);
  }

  async function saveDailyGoalSettings(nextGoal, changedOn) {
    if (isGuest) {
      try {
        localStorage.setItem(`daily-goal-changed-on-${user.id}`, changedOn);
      } catch (err) {
        // localStorage unavailable, daily edit lock just won't persist for this session
      }
      return;
    }

    if (!settingsAvailable) {
      throw new Error("Goal sync is unavailable. Reconnect and refresh before changing the goal.");
    }

    const { error: settingsError } = await supabase.from("user_settings").upsert({
      user_id: user.id,
      daily_goal: nextGoal,
      daily_goal_changed_on: changedOn,
      updated_at: new Date().toISOString(),
    });

    if (settingsError) throw settingsError;
  }

  async function commitDailyGoal() {
    if (dailyGoalSaving || !settingsLoaded) return;
    if (dailyGoalLockedToday) {
      setDailyGoalDraft(String(dailyGoal));
      return;
    }

    const nextGoal = dailyGoalDraft.trim() ? Number(dailyGoalDraft) : Number.NaN;
    if (!Number.isFinite(nextGoal)) {
      setDailyGoalDraft(String(dailyGoal));
      return;
    }

    const normalizedGoal = Math.max(1, Math.min(DAILY_GOAL_MAX, Math.round(nextGoal)));
    setDailyGoalDraft(String(normalizedGoal));
    if (normalizedGoal === dailyGoal) return;

    const changedOn = dayKey(new Date(), goalTimezone);
    setDailyGoalSaving(true);
    setError(null);
    try {
      await saveDailyGoalSettings(normalizedGoal, changedOn);
      setDailyGoal(normalizedGoal);
      setDailyGoalChangedOn(changedOn);
    } catch (err) {
      setDailyGoalDraft(String(dailyGoal));
      setError(err.message || "Couldn't save your daily goal.");
    } finally { setDailyGoalSaving(false); }
  }

  function handleDailyGoalKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      commitDailyGoal();
    }

    if (event.key === "Escape") {
      setDailyGoalDraft(String(dailyGoal));
    }
  }

  function setPomodoroPreset(mode) {
    if (mode === "break" && !breakUnlocked) return;

    pomodoroFinishedFromTickRef.current = false;
    setPomodoroMode(mode);
    setPomodoroRunning(false);
    setPomodoroSeconds(getPomodoroDuration(mode));
  }

  function resetPomodoro() {
    pomodoroFinishedFromTickRef.current = false;
    setPomodoroRunning(false);
    stopPomodoroMusic();
    setPomodoroSeconds(getPomodoroDuration(pomodoroMode));
  }

  function unlockBreakAfterDone() {
    pomodoroFinishedFromTickRef.current = false;
    setPomodoroRunning(false);
    stopPomodoroMusic();
    setPomodoroMode("break");
    setPomodoroSeconds(POMODORO_BREAK_SECONDS);
  }

  function applyPomodoroVolume(nextVolume) {
    const safeVolume = clampPomodoroVolume(nextVolume);
    pomodoroVolumeRef.current = safeVolume;

    if (pomodoroAudioRef.current) {
      pomodoroAudioRef.current.volume = safeVolume;
    }

    if (pomodoroAudioGainRef.current) {
      pomodoroAudioGainRef.current.gain.value = safeVolume;
    }

    try {
      localStorage.setItem(`pomodoro-volume-${user.id}`, String(safeVolume));
    } catch (err) {
      // localStorage unavailable, volume just won't persist for this session
    }
  }

  function changePomodoroVolume(event) {
    const nextVolume = clampPomodoroVolume(Number(event.target.value) / 100);
    applyPomodoroVolume(nextVolume);
    if (pomodoroAudioRef.current) connectPomodoroAudioOutput(pomodoroAudioRef.current, true);
    setPomodoroVolume(nextVolume);
  }

  function connectPomodoroAudioOutput(audio, fromInteraction = false) {
    if (typeof window === "undefined") return;
    if (pomodoroAudioGainRef.current) {
      const context = pomodoroAudioContextRef.current;
      if (fromInteraction && context?.state === "suspended") context.resume().catch(() => {});
      return;
    }

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    try {
      const context = pomodoroAudioContextRef.current || new AudioContext();
      pomodoroAudioContextRef.current = context;
      const connect = () => {
        // Media-element autoplay and Web Audio can have different permissions.
        // Routing through a suspended context silences an otherwise playable
        // audio element, so keep native output until the context is running.
        if (context.state !== "running" || pomodoroAudioGainRef.current ||
            pomodoroAudioRef.current !== audio || pomodoroAudioContextRef.current !== context) return;
        try {
          const source = context.createMediaElementSource(audio);
          const gain = context.createGain();
          gain.gain.value = pomodoroVolumeRef.current;
          source.connect(gain);
          gain.connect(context.destination);
          pomodoroAudioSourceRef.current = source;
          pomodoroAudioGainRef.current = gain;
        } catch { /* Continue using native audio when Web Audio is unavailable. */ }
      };
      connect();
      if (fromInteraction && context.state === "suspended") {
        context.resume().then(connect).catch(() => {});
      }
    } catch (err) {
      // If Web Audio is unavailable, the audio element still plays with its native volume handling.
    }
  }

  function playPomodoroChime() {
    if (typeof window === "undefined") return;

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    try {
      const context = new AudioContext();
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(Math.max(0.03, pomodoroVolumeRef.current * 0.36), context.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.9);
      gain.connect(context.destination);

      [660, 880].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, context.currentTime + index * 0.14);
        oscillator.connect(gain);
        oscillator.start(context.currentTime + index * 0.14);
        oscillator.stop(context.currentTime + 0.58 + index * 0.14);
      });

      window.setTimeout(() => context.close(), 1100);
    } catch (err) {
      // Browser audio can fail if the page has not received an interaction yet.
    }
  }

  function stopPomodoroMusic() {
    audioStartTokenRef.current += 1;

    const audio = pomodoroAudioRef.current;
    if (!audio) return;

    try {
      audio.pause();
    } catch (err) {
      // Audio may already be paused; nothing useful to recover here.
    }
  }

  async function startPomodoroMusic(fromInteraction = false) {
    if (!focus || customAudio.loading || !pomodoroMusicEnabledRef.current || typeof window === "undefined") return false;

    const startToken = (audioStartTokenRef.current += 1);

    if (!pomodoroAudioRef.current) {
      const audio = new Audio();
      audio.loop = true;
      audio.volume = pomodoroVolumeRef.current;
      audio.preload = "auto";
      pomodoroAudioRef.current = audio;
    }

    const audio = pomodoroAudioRef.current;
    const source = new URL(customAudio.url || POMODORO_AUDIO_SRC, window.location.href).href;
    if (audio.src !== source) {
      audio.pause();
      if (audioSeekRef.current) audio.removeEventListener("loadedmetadata", audioSeekRef.current);
      audioSourceKeyRef.current = customAudio.sourceKey;
      const restore = audioRestoreRef.current;
      if (restore?.source !== customAudio.sourceKey) audioRestoreRef.current = null;
      const seek = () => {
        if (audioRestoreRef.current?.source !== customAudio.sourceKey) return;
        try {
          const position = audioRestoreRef.current.position;
          audio.currentTime = Number.isFinite(audio.duration) && audio.duration > 0 ? position % audio.duration : position;
          audioRestoreRef.current = null;
        } catch { /* Keep the saved position until metadata is ready. */ }
      };
      audioSeekRef.current = seek;
      audio.addEventListener("loadedmetadata", seek, { once: true });
      audio.src = source;
    }
    // Keep play() in the original click/key event rather than awaiting an
    // unrelated AudioContext promise and losing the browser's user activation.
    connectPomodoroAudioOutput(audio, fromInteraction);

    applyPomodoroVolume(pomodoroVolumeRef.current);

    if (
      startToken !== audioStartTokenRef.current ||
      !pomodoroMusicEnabledRef.current ||
      !pomodoroRunningRef.current
    ) {
      return false;
    }

    try {
      await audio.play();
    } catch (err) {
      setPomodoroAutoplayBlocked(err?.name === "NotAllowedError");
      if (err?.name !== "NotAllowedError") {
        setPomodoroAudioNotice("Music could not play. Check your connection or choose another audio file.");
      }
      return false;
    }

    if (startToken !== audioStartTokenRef.current) return false;

    if (pomodoroAudioGainRef.current && pomodoroAudioContextRef.current?.state === "suspended") {
      setPomodoroAutoplayBlocked(true);
      return false;
    }

    if (!pomodoroMusicEnabledRef.current || !pomodoroRunningRef.current) {
      audio.pause();
      return false;
    }

    setPomodoroReloadNotice(false);
    setPomodoroAutoplayBlocked(false);
    setPomodoroAudioNotice("");
    return true;
  }

  async function resumePomodoroMusicFromInteraction() {
    if (!pomodoroReloadNotice || !pomodoroRunningRef.current || !pomodoroMusicEnabledRef.current) return;
    await startPomodoroMusic(true);
  }

  async function togglePomodoroRunning() {
    if (!focus && !pomodoroRunningRef.current) {
      setPomodoroAudioNotice("To start the timer and music, choose a Live task using its play button first.");
      return;
    }
    if (customAudio.loading) {
      setPomodoroAudioNotice("Loading your saved audio. Try again in a moment.");
      return;
    }
    setPomodoroAudioNotice("");
    setPomodoroReloadNotice(false);
    const shouldRun = !pomodoroRunningRef.current;
    pomodoroRunningRef.current = shouldRun;
    setPomodoroRunning(shouldRun);

    if (shouldRun) {
      const started = await startPomodoroMusic(true);
      if (!started && pomodoroMusicEnabledRef.current) setPomodoroReloadNotice(true);
    } else {
      stopPomodoroMusic();
    }
  }

  async function togglePomodoroMusic() {
    if (pomodoroReloadNotice && pomodoroMusicEnabledRef.current) {
      setPomodoroReloadNotice(false);
      if (pomodoroRunningRef.current) {
        const started = await startPomodoroMusic(true);
        if (!started) setPomodoroReloadNotice(true);
      }
      return;
    }

    setPomodoroReloadNotice(false);
    const shouldEnable = !pomodoroMusicEnabledRef.current;
    pomodoroMusicEnabledRef.current = shouldEnable;
    setPomodoroMusicEnabled(shouldEnable);

    if (shouldEnable) {
      if (pomodoroRunningRef.current) {
        const started = await startPomodoroMusic(true);
        if (!started) setPomodoroReloadNotice(true);
      }
      return;
    }

    stopPomodoroMusic();
  }

  function addLiveThought(textValue, projectValue = "", imageValue = "", afterSave) {
    const text = textValue.trim();
    const projectTag = normalizeProjectTag(projectValue);
    const imageUrl = String(imageValue || "").trim();
    if (!text && !imageUrl) return;

    runMutation(async () => {
      if (isGuest) {
        const items = readGuestItems();
        items.unshift(createLocalItem({ column: "thoughts", text, projectTag, imageUrl }));
        writeGuestItems(items);
        setLiveTagSort(false);
        afterSave?.();
        await loadItems();
        return;
      }

      const payload = {
        user_id: user.id,
        column: "thoughts",
        text,
        started_at: new Date().toISOString(),
        finished_at: null,
      };

      if (projectTagAvailable) {
        payload.project_tag = projectTag || null;
      }

      if (itemImagesAvailable && imageUrl) {
        payload.image_url = imageUrl;
        payload.image_alt = text || "task image";
      }

      const { data: insertedItem, error: insertError } = await supabase.from("items").insert(payload).select("id").single();

      if (insertError) {
        if (imageUrl && isMissingItemImageColumns(insertError)) {
          setItemImagesAvailable(false);
          const { image_url, image_alt, ...fallbackPayload } = payload;
          const { data: fallbackItem, error: retryError } = await supabase
            .from("items")
            .insert(fallbackPayload)
            .select("id")
            .single();
          if (retryError) throw retryError;
          rememberStoredItemImage(user.id, fallbackItem?.id, imageUrl, text || "task image");
        } else {
          throw insertError;
        }
      } else if (imageUrl && insertedItem?.id) {
        rememberStoredItemImage(user.id, insertedItem.id, imageUrl, text || "task image");
      }

      // New tasks should appear first, even if a saved tag sort was active.
      // Staying in date order also keeps subsequent tag edits from moving them.
      setLiveTagSort(false);
      afterSave?.();
      await loadItems();
    });
  }

  function addThought(event) {
    event?.preventDefault?.();
    addLiveThought(draft, draftProject, draftImage, () => {
      setDraft("");
      setDraftProject("");
      setDraftImage("");
      inputRef.current?.focus();
    });
  }

  function buildUnstuckSuggestions() {
    const projectTag = normalizeProjectTag(unstuckProject) || normalizeProjectTag(draftProject) || focus?.projectTag || projectOptions[0] || "";
    const activeItems = [...(focus ? [focus] : []), ...thoughts, ...setAside];
    const projectItems = projectTag ? activeItems.filter((item) => item.projectTag === projectTag) : activeItems;
    const anchorItem = focus || displayThoughts[0] || displaySetAside[0] || projectItems[0] || activeItems[0];
    const anchorText = summarizeSuggestionAnchor(anchorItem?.text || draft.trim());
    const suggestionProject = projectTag || anchorItem?.projectTag || "";

    const rawSuggestions = [
      anchorText && {
        text: `do a 10 minute version of: ${anchorText}`,
        projectTag: suggestionProject,
        hint: "small enough to start, not big enough to become a whole plan",
      },
      anchorText && {
        text: `open the place/file/tool for: ${anchorText}`,
        projectTag: suggestionProject,
        hint: "just make the next action visible",
      },
      projectTag && {
        text: `write one tiny next step for #${projectTag}`,
        projectTag,
        hint: "use this if the project feels too foggy",
      },
      projectTag && projectItems.length > 1 && {
        text: `pick one #${projectTag} task and park the rest for later`,
        projectTag,
        hint: "gentle triage, no perfect ordering needed",
      },
      thoughts.length > 2 && {
        text: "move one not-now live thought to later",
        projectTag: "",
        hint: "reduce the competition on the screen",
      },
      {
        text: "choose the task that would make the room in your head quieter",
        projectTag: suggestionProject,
        hint: "a soft priority check, not a command",
      },
    ].filter(Boolean);

    const seen = new Set();
    return rawSuggestions
      .filter((suggestion) => {
        const key = `${suggestion.text.toLowerCase()}|${suggestion.projectTag.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 6)
      .map((suggestion, index) => ({
        id: `unstuck-${Date.now()}-${index}`,
        ...suggestion,
      }));
  }

  function generateUnstuckSuggestions() {
    setUnstuckOpen(true);
    setUnstuckSuggestions(buildUnstuckSuggestions());
  }

  function updateUnstuckSuggestion(id, patch) {
    setUnstuckSuggestions((suggestions) =>
      suggestions.map((suggestion) => (suggestion.id === id ? { ...suggestion, ...patch } : suggestion))
    );
  }

  function deleteUnstuckSuggestion(id) {
    setUnstuckSuggestions((suggestions) => suggestions.filter((suggestion) => suggestion.id !== id));
  }

  function addUnstuckSuggestionToLive(suggestion) {
    addLiveThought(suggestion.text, suggestion.projectTag, "", () => {
      setUnstuckSuggestions((suggestions) => suggestions.filter((item) => item.id !== suggestion.id));
    });
  }

  function spinPriorityWheel() {
    if (wheelItems.length === 0 || wheelSpinning) return;

    const pickedIndex = Math.floor(Math.random() * wheelItems.length);
    const pickedItem = wheelItems[pickedIndex];
    const fullTurns = 4 + Math.floor(Math.random() * 3);
    const sliceAngle = 360 / wheelItems.length;
    const targetAngle = fullTurns * 360 + pickedIndex * sliceAngle + sliceAngle / 2;

    setWheelSpinning(true);
    setWheelResult(null);
    setWheelAngle((currentAngle) => currentAngle + targetAngle);

    window.setTimeout(() => {
      setWheelResult(pickedItem);
      setWheelSpinning(false);
    }, 980);
  }

  function clearWheelResult() {
    setWheelResult(null);
  }

  function bringWheelResultBack(item) {
    bringBack(item);
    clearWheelResult();
  }

  function promoteWheelResult(item) {
    promote(item);
    clearWheelResult();
  }

  function startItemEdit(item) {
    setEditingItemId(item.id);
    setEditingItemValue(item.text || "");
  }

  function cancelItemEdit() {
    setEditingItemId(null);
    setEditingItemValue("");
  }

  function saveItemEdit(item) {
    const nextText = editingItemValue.trim();
    if (!nextText) return;

    runMutation(async () => {
      if (isGuest) {
        const items = readGuestItems().map((localItem) =>
          localItem.id === item.id ? { ...localItem, text: nextText } : localItem
        );
        writeGuestItems(items);
        cancelItemEdit();
        await loadItems();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ text: nextText })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      cancelItemEdit();
      await loadItems();
    });
  }

  function startProjectEdit(item) {
    if (!projectTagAvailable) return;
    setEditingProjectId(item.id);
    setEditingProjectValue(item.projectTag || "");
  }

  function cancelProjectEdit() {
    setEditingProjectId(null);
    setEditingProjectValue("");
  }

  function saveProjectEdit(item) {
    if (!projectTagAvailable) return;

    const nextProjectTag = normalizeProjectTag(editingProjectValue);
    runMutation(async () => {
      if (isGuest) {
        const items = readGuestItems().map((localItem) =>
          localItem.id === item.id ? { ...localItem, project_tag: nextProjectTag || null } : localItem
        );
        writeGuestItems(items);
        cancelProjectEdit();
        await loadItems();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ project_tag: nextProjectTag || null })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      cancelProjectEdit();
      await loadItems();
    });
  }

  function renderProjectTagControl(item, extraClassName = "") {
    if (editingProjectId === item.id) {
      return (
        <span className={`project-chip-editor ${extraClassName}`.trim()}>
          <Hash size={11} aria-hidden="true" />
          <input
            value={editingProjectValue}
            onChange={(event) => setEditingProjectValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveProjectEdit(item);
              if (event.key === "Escape") cancelProjectEdit();
            }}
            list="project-tag-options"
            placeholder="project"
            autoFocus
            disabled={busy}
          />
          <button type="button" onClick={() => saveProjectEdit(item)} disabled={busy} aria-label="Save project tag">
            <Check size={11} />
          </button>
          <button type="button" onClick={cancelProjectEdit} disabled={busy} aria-label="Cancel project tag edit">
            <X size={11} />
          </button>
        </span>
      );
    }

    if (item.projectTag) {
      return (
        <button
          type="button"
          className={`project-chip editable ${extraClassName}`.trim()}
          onClick={() => startProjectEdit(item)}
          disabled={busy || !projectTagAvailable}
          title="Edit project tag"
          style={getProjectTagStyle(item.projectTag)}
        >
          #{item.projectTag}
        </button>
      );
    }

    return (
      <button
        type="button"
        className={`project-chip add-project-chip ${extraClassName}`.trim()}
        onClick={() => startProjectEdit(item)}
        disabled={busy || !projectTagAvailable}
        title="Add project tag"
      >
        <Hash size={11} aria-hidden="true" /> tag
      </button>
    );
  }

  function renderEditableItemCopy(item) {
    if (editingItemId === item.id) {
      return (
        <div className="item-edit-block">
          <textarea
            value={editingItemValue}
            onChange={(event) => setEditingItemValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                saveItemEdit(item);
              }
              if (event.key === "Escape") cancelItemEdit();
            }}
            autoFocus
            disabled={busy}
            aria-label="Edit task text"
          />
          <div className="item-edit-actions">
            <button type="button" onClick={() => saveItemEdit(item)} disabled={busy || !editingItemValue.trim()}>
              <Check size={12} /> Save
            </button>
            <button type="button" onClick={cancelItemEdit} disabled={busy}>
              <X size={12} /> Cancel
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="item-display">
        {item.imageUrl && (
          <button
            type="button"
            className="item-image-open"
            onClick={() => setSelectedItemImage(item)}
            aria-label={`Open image for ${item.text || "image note"}`}
            title="Open image"
          >
            <ImageIcon size={13} aria-hidden="true" />
            image
          </button>
        )}
        {item.text ? <span className="item-text">{item.text}</span> : <span className="item-text muted">image note</span>}
      </div>
    );
  }

  function renderItemEditButton(item) {
    if (editingItemId === item.id) return null;

    return (
      <button
        type="button"
        className="bp-thought-btn edit-entry-btn"
        onClick={() => startItemEdit(item)}
        disabled={busy}
        title="Edit entry"
        aria-label={`Edit ${item.text || "image note"}`}
      >
        <Pencil size={13} />
      </button>
    );
  }

  function renderCompleteItemButton(item) {
    return (
      <button type="button" className="bp-thought-btn complete-item-btn"
        onClick={() => completeItem(item)} disabled={busy}
        title="Mark as done" aria-label={`Complete ${item.text || "image note"}`}>
        <Check size={14} />
      </button>
    );
  }

  function renderReopenItemButton(item) {
    return (
      <button type="button" className="bp-thought-btn reopen-item-btn"
        onClick={() => bringBack(item)} disabled={busy}
        title="Mark as not done (move to Live)" aria-label={`Reopen ${item.text || "image note"}`}>
        <RotateCcw size={14} />
      </button>
    );
  }

  function renderProjectItemList(items, emptyText, dateField = "startedAt") {
    if (!items.length) return <p className="project-modal-empty">{emptyText}</p>;

    return items.map((item) => (
      <div key={`${item.id}-${item[dateField] || item.startedAt || item.finishedAt || item.text}`} className="project-modal-task">
        <span>{item.text || "image note"}</span>
        <small>{timeAgo(item[dateField] || item.startedAt)}</small>
      </div>
    ));
  }

  function closeProjectModal() {
    setSelectedProject(null);
  }

  function removeItem(id) {
    runMutation(async () => {
      if (isGuest) {
        const guestItems = readGuestItems();
        const deletedItem = guestItems.find((item) => item.id === id);
        writeGuestItems(
          guestItems.map((item) => (item.id === id ? { ...item, deleted_at: new Date().toISOString() } : item))
        );
        if (deletedItem) {
          showUndoToast("Task moved to trash.", async () => {
            writeGuestItems(
              readGuestItems().map((item) => (item.id === deletedItem.id ? { ...item, deleted_at: null } : item))
            );
          });
        }
        await loadItems();
        return;
      }

      const deletedItem = allVisibleItems.find((item) => item.id === id);
      if (!trashAvailable) {
        const { error: deleteError } = await supabase.from("items").delete().eq("id", id).eq("user_id", user.id);
        if (deleteError) throw deleteError;
        if (deletedItem) {
          showUndoToast("Task discarded.", async () => {
            const { error: restoreError } = await supabase.from("items").insert({
              id: deletedItem.id,
              user_id: user.id,
              column: deletedItem.column,
              text: deletedItem.text,
              project_tag: deletedItem.projectTag || null,
              started_at: deletedItem.startedAt,
              finished_at: deletedItem.finishedAt || null,
            });
            if (restoreError) throw restoreError;
          });
        }
        await loadItems();
        return;
      }

      const { error: deleteError } = await supabase
        .from("items")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", user.id);
      if (deleteError) throw deleteError;
      if (deletedItem) {
        showUndoToast("Task moved to trash.", async () => {
          const { error: undeleteError } = await supabase
            .from("items")
            .update({ deleted_at: null })
            .eq("id", deletedItem.id)
            .eq("user_id", user.id);
          if (undeleteError) throw undeleteError;
        });
      }
      await loadItems();
    });
  }

  function bringBack(item) {
    if (busy) return;
    runMutation(async () => {
      if (isGuest) {
        const now = new Date().toISOString();
        const items = readGuestItems().map((localItem) =>
          localItem.id === item.id
            ? { ...localItem, column: "thoughts", started_at: now, finished_at: null }
            : localItem
        );
        writeGuestItems(items);
        await loadItems();
        if (item.column !== "log") unlockBreakAfterDone();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ column: "thoughts", started_at: new Date().toISOString(), finished_at: null })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      await loadItems();
      if (item.column !== "log") unlockBreakAfterDone();
    });
  }

  function moveToSetAside(item) {
    runMutation(async () => {
      if (isGuest) {
        const now = new Date().toISOString();
        const items = readGuestItems().map((localItem) =>
          localItem.id === item.id
            ? { ...localItem, column: "setaside", started_at: now, finished_at: null }
            : localItem
        );
        writeGuestItems(items);
        await loadItems();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ column: "setaside", started_at: new Date().toISOString(), finished_at: null })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      await loadItems();
    });
  }

  function promote(item) {
    if (focus && focus.id !== item.id) {
      setError("The One Thing player is already busy. Finish it or move it Later before choosing another task.");
      return;
    }

    runMutation(async () => {
      const now = new Date().toISOString();

      if (isGuest) {
        const items = readGuestItems().map((localItem) => {
          if (localItem.id === item.id) {
            return { ...localItem, column: "focus", started_at: now, finished_at: null };
          }

          return localItem;
        });
        writeGuestItems(items);
        await loadItems();
        return;
      }

      const { error: focusError } = await supabase
        .from("items")
        .update({ column: "focus", started_at: now, finished_at: null })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (focusError) throw focusError;
      await loadItems();
    });
  }

  function completeItem(item) {
    if (!item || item.column === "log" || busy) return;

    runMutation(async () => {
      const completedAt = new Date().toISOString();
      const offerUndo = () => showUndoToast("Task marked as done.", () => restoreCompletedItem(item, completedAt));
      if (isGuest) {
        const items = readGuestItems().map((localItem) =>
          localItem.id === item.id ? { ...localItem, column: "log", finished_at: completedAt } : localItem
        );
        writeGuestItems(items);
        await loadItems();
        offerUndo();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ column: "log", finished_at: completedAt })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      await loadItems();
      offerUndo();
    });
  }

  async function restoreCompletedItem(item, completedAt) {
    let restoredColumn = item.column;
    const changedMessage = "This task has changed since completion. Refresh before restoring it.";
    if (isGuest) {
      const items = readGuestItems();
      const current = items.find(row => row.id === item.id);
      if (!current || current.deleted_at || current.column !== "log" || current.finished_at !== completedAt) {
        throw new Error(changedMessage);
      }
      if (restoredColumn === "focus" && items.some(row => row.column === "focus" && !row.deleted_at && row.id !== item.id)) {
        restoredColumn = "thoughts";
      }
      writeGuestItems(items.map(row => row.id === item.id
        ? { ...row, column: restoredColumn, started_at: item.startedAt, finished_at: item.finishedAt || null }
        : row));
    } else {
      if (restoredColumn === "focus") {
        let query = supabase.from("items").select("id").eq("user_id", user.id).eq("column", "focus").neq("id", item.id).limit(1);
        if (trashAvailable) query = query.is("deleted_at", null);
        const { data, error: focusError } = await query;
        if (focusError) throw focusError;
        if (data?.length) restoredColumn = "thoughts";
      }
      let restore = supabase.from("items")
        .update({ column: restoredColumn, started_at: item.startedAt, finished_at: item.finishedAt || null })
        .eq("id", item.id).eq("user_id", user.id).eq("column", "log").eq("finished_at", completedAt);
      if (trashAvailable) restore = restore.is("deleted_at", null);
      const { data, error: restoreError } = await restore.select("id");
      if (restoreError) throw restoreError;
      if (!data?.length) throw new Error(changedMessage);
    }
    if (restoredColumn !== item.column) {
      setAccountMessage("Task restored to Live because another task is already in Focus.");
    }
  }

  function finishFocus() {
    completeItem(focus);
  }

  function moveFocusToSetAside() {
    if (!focus) return;

    runMutation(async () => {
      if (isGuest) {
        const now = new Date().toISOString();
        const items = readGuestItems().map((localItem) =>
          localItem.id === focus.id
            ? { ...localItem, column: "setaside", started_at: now, finished_at: null }
            : localItem
        );
        writeGuestItems(items);
        await loadItems();
        return;
      }

      const { error: updateError } = await supabase
        .from("items")
        .update({ column: "setaside", started_at: new Date().toISOString(), finished_at: null })
        .eq("id", focus.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      await loadItems();
    });
  }

  function restoreTrashItem(item) {
    runMutation(async () => {
      if (isGuest) {
        writeGuestItems(
          readGuestItems().map((localItem) => (localItem.id === item.id ? { ...localItem, deleted_at: null } : localItem))
        );
        await loadItems();
        return;
      }

      const { error: restoreError } = await supabase
        .from("items")
        .update({ deleted_at: null })
        .eq("id", item.id)
        .eq("user_id", user.id);

      if (restoreError) throw restoreError;
      await loadItems();
    });
  }

  function permanentlyDeleteItem(item) {
    if (busy) return;
    const confirmed = window.confirm(`Permanently delete "${item.text}"? This cannot be undone.`);
    if (!confirmed) return;

    runMutation(async () => {
      if (isGuest) {
        writeGuestItems(readGuestItems().filter((localItem) => localItem.id !== item.id || !localItem.deleted_at));
        await loadItems();
        return;
      }

      const { error: deleteError } = await supabase.from("items").delete()
        .eq("id", item.id).eq("user_id", user.id).not("deleted_at", "is", null);
      if (deleteError) throw deleteError;
      await loadItems();
    });
  }

  function emptyTrash() {
    if (busy || !trash.length || (!isGuest && !trashAvailable)) return;
    if (!window.confirm("Permanently delete all tasks in Trash? This cannot be undone. Active and completed tasks outside Trash will be kept.")) return;
    runMutation(async () => {
      if (isGuest) {
        writeGuestItems(readGuestItems().filter(item => !item.deleted_at));
      } else {
        const { error: deleteError } = await supabase.from("items").delete()
          .eq("user_id", user.id).not("deleted_at", "is", null);
        if (deleteError) throw deleteError;
      }
      await loadItems();
    });
  }

  function deleteProjectTag(project) {
    const confirmed = window.confirm(
      `Remove #${project} from all tasks? The tasks will stay in your planner, but this project will disappear from the mix.`
    );

    if (!confirmed) return;

    runMutation(async () => {
      if (isGuest) {
        const guestItems = readGuestItems();
        const affectedItems = guestItems.filter((localItem) => localItem.project_tag === project && !localItem.deleted_at);
        const items = guestItems.map((localItem) =>
          localItem.project_tag === project && !localItem.deleted_at ? { ...localItem, project_tag: null } : localItem
        );
        writeGuestItems(items);
        setOpenProjectStat((openProject) => (openProject === project ? null : openProject));
        setSelectedProject((currentProject) => (currentProject === project ? null : currentProject));
        if (affectedItems.length) {
          showUndoToast(`#${project} removed from ${affectedItems.length} task${affectedItems.length === 1 ? "" : "s"}.`, async () => {
            const affectedIds = new Set(affectedItems.map((item) => item.id));
            writeGuestItems(
              readGuestItems().map((localItem) =>
                affectedIds.has(localItem.id) ? { ...localItem, project_tag: project } : localItem
              )
            );
          });
        }
        await loadItems();
        return;
      }

      const affectedIds = allVisibleItems.filter((item) => item.projectTag === project).map((item) => item.id);
      let tagUpdate = supabase
        .from("items")
        .update({ project_tag: null })
        .eq("user_id", user.id)
        .eq("project_tag", project);

      if (trashAvailable) {
        tagUpdate = tagUpdate.is("deleted_at", null);
      }

      const { error: updateError } = await tagUpdate;

      if (updateError) throw updateError;
      setOpenProjectStat((openProject) => (openProject === project ? null : openProject));
      setSelectedProject((currentProject) => (currentProject === project ? null : currentProject));
      if (affectedIds.length) {
        showUndoToast(`#${project} removed from ${affectedIds.length} task${affectedIds.length === 1 ? "" : "s"}.`, async () => {
          const { error: restoreError } = await supabase
            .from("items")
            .update({ project_tag: project })
            .eq("user_id", user.id)
            .in("id", affectedIds);
          if (restoreError) throw restoreError;
        });
      }
      await loadItems();
    });
  }

  async function sendPasswordReset() {
    if (isGuest) return;

    setAccountMessage("");
    setAccountError("");

    if (!user.email) {
      setAccountError("No email found for this account.");
      return;
    }

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: `${window.location.origin}/`,
    });

    if (resetError) {
      setAccountError(resetError.message || "Could not send reset link.");
      return;
    }

    setAccountMessage("Password reset link sent to your email.");
    setAccountOpen(false);
  }

  function requestDeleteAccount() {
    if (isGuest) return;

    setAccountError("");
    setAccountMessage(
      "Account deletion is manual in this test version. Contact the app owner if you want your account removed."
    );
    setAccountOpen(false);
  }

  async function signOut() {
    if (isGuest) {
      onExitGuest?.();
      return;
    }

    await supabase.auth.signOut();
  }

  async function savePeriodFocus(event) {
    event.preventDefault();

    const text = normalizeProjectTag(periodFocusDraft);
    if (!text) {
      await clearPeriodFocus();
      return;
    }

    const months = PERIOD_FOCUS_MONTH_OPTIONS.includes(Number(periodFocusMonthsDraft))
      ? Number(periodFocusMonthsDraft)
      : 3;
    const hasExistingPeriod = Boolean(periodFocus.text && periodFocus.startedAt);
    const changesProject = hasExistingPeriod && periodFocus.text !== text;
    if (changesProject && periodFocus.changeCount >= PERIOD_FOCUS_CHANGE_LIMIT) {
      setError("This period focus already used its 2 project changes. Clear it to start a new period.");
      return;
    }

    const nextFocus = sanitizePeriodFocus({
      text,
      months: hasExistingPeriod ? periodFocus.months : months,
      startedAt: hasExistingPeriod ? periodFocus.startedAt : getLocalDateKey(),
      changeCount: changesProject ? periodFocus.changeCount + 1 : periodFocus.changeCount,
    });

    setPeriodFocus(nextFocus);
    setPeriodFocusDraft(nextFocus.text);
    setPeriodFocusMonthsDraft(nextFocus.months);
    writeStoredPeriodFocus(user.id, nextFocus);
    setPeriodFocusOpen(false);

    try {
      await saveRemotePeriodFocusSettings(nextFocus);
    } catch (err) {
      setError(err.message || "Couldn't sync your period focus yet.");
    }
  }

  async function clearPeriodFocus() {
    const nextFocus = getDefaultPeriodFocus();
    setPeriodFocus(nextFocus);
    setPeriodFocusDraft("");
    setPeriodFocusMonthsDraft(3);
    removeStoredPeriodFocus(user.id);
    setPeriodFocusOpen(false);

    try {
      await saveRemotePeriodFocusSettings(nextFocus);
    } catch (err) {
      setError(err.message || "Couldn't sync your period focus yet.");
    }
  }

  const accountLabel = isGuest ? "Guest mode" : user.email || "Account";

  function createAccountFromGuest() {
    setGuestSyncPromptHandled(true);
    setGuestSyncPromptVisible(false);
    onExitGuest?.("sign-up");
  }

  function dismissGuestSyncPrompt() {
    setGuestSyncPromptHandled(true);
    snoozeGuestSyncPrompt();
    setGuestSyncPromptVisible(false);
  }

  function importGuestItemsToAccount() {
    setGuestSyncPromptHandled(true);
    setGuestSyncPromptVisible(false);
    runMutation(async () => {
      await migrateGuestItems();
      await loadItems();
    });
  }

  function showNextQuoteNote() {
    if (quoteNotes.length < 2) return;
    setQuoteIndex((index) => (index + 1) % quoteNotes.length);
  }

  async function handleDraftImageChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const imageUrl = await resizeItemImage(file);
      setDraftImage(imageUrl);
    } catch (err) {
      setError(err.message || "Could not add that image.");
    } finally {
      event.target.value = "";
    }
  }

  async function addQuoteNote(event) {
    event.preventDefault();

    const text = quoteDraft.trim().replace(/\s+/g, " ").slice(0, 220);
    if (!text) return;

    async function addFallbackQuoteNote() {
      const timestamp = new Date().toISOString();
      const { error: fallbackError } = await supabase.from("items").insert({
        user_id: user.id,
        column: "log",
        text: encodeQuoteItemText(text),
        started_at: timestamp,
        finished_at: timestamp,
      });

      if (fallbackError) {
        const nextNotes = [createLocalQuoteNote(text), ...quoteNotes];
        writeStoredQuoteNotes(user.id, nextNotes);
        setQuoteNotes(nextNotes);
      } else {
        await loadQuoteNotes();
      }
    }

    runMutation(async () => {
      if (isGuest) {
        const nextNotes = [createLocalQuoteNote(text), ...quoteNotes];
        writeStoredQuoteNotes(user.id, nextNotes);
        setQuoteNotes(nextNotes);
      } else if (!quoteNotesAvailable) {
        await addFallbackQuoteNote();
      } else {
        const { error: insertError } = await supabase.from("quote_notes").insert({
          user_id: user.id,
          text,
        });

        if (insertError) {
          if (isMissingQuoteNotes(insertError)) {
            setQuoteNotesAvailable(false);
            await addFallbackQuoteNote();
          } else {
            throw insertError;
          }
        } else {
          await loadQuoteNotes();
        }
      }

      setQuoteDraft("");
      setQuoteIndex(0);
    });
  }

  async function deleteCurrentQuoteNote() {
    if (!currentQuoteNote) return;

    runMutation(async () => {
      if (isGuest || currentQuoteNote.id.startsWith("quote-")) {
        const nextNotes = quoteNotes.filter((note) => note.id !== currentQuoteNote.id);
        writeStoredQuoteNotes(user.id, nextNotes);
        setQuoteNotes(nextNotes);
      } else if (!quoteNotesAvailable) {
        const { error: deleteError } = await supabase
          .from("items")
          .delete()
          .eq("id", currentQuoteNote.id)
          .eq("user_id", user.id)
          .eq("column", "log");

        if (deleteError) throw deleteError;
        await loadQuoteNotes();
      } else {
        const { error: deleteError } = await supabase
          .from("quote_notes")
          .delete()
          .eq("id", currentQuoteNote.id)
          .eq("user_id", user.id);

        if (deleteError) throw deleteError;
        await loadQuoteNotes();
      }

      setQuoteIndex(0);
    });
  }

  function timeAgo(timestamp) {
    const time = new Date(timestamp).getTime();
    if (!time) return "some time ago";

    const mins = Math.floor((Date.now() - time) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  return (
    <div className="planner-shell">
      <header className="planner-header">
        <div className="header-row">
          <div className="brand-row">
            <div className="header-copy">
              
  <div className="title-row">
    <a className="desktop-title-logo brand-mark planner-home-logo" href="?view=columns" onClick={openColumns} title="Open Columns" aria-label="Open Columns" />
    <h1><a className="planner-home-title" href="?view=columns" onClick={openColumns} title="Open Columns">The One Thing</a></h1>
    <div className="title-actions">
      <button
        type="button"
        className="app-info-btn"
        onClick={() => setAppInfoOpen((open) => !open)}
        aria-expanded={appInfoOpen}
        aria-label="What The One Thing is for"
      >
        <Info size={14} />
      </button>
      <div className="account-menu header-account-menu">
        <button
          className="app-info-btn account-trigger"
          type="button"
          onClick={() => setAccountOpen((open) => !open)}
          aria-expanded={accountOpen}
          aria-haspopup="menu"
          title={accountLabel}
          aria-label="Account menu"
        >
          <UserCircle size={14} aria-hidden="true" />
        </button>

        {accountOpen && (
          <div className="account-dropdown" role="menu">
            <div className="account-dropdown-email" title={accountLabel}>
              {accountLabel}
            </div>

            {isGuest ? (
              <>
                <p className="account-dropdown-note">Saved only in this browser.</p>
                <button
                  className="account-menu-item"
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    setTrashOpen(true);
                  }}
                  role="menuitem"
                >
                  <Trash2 size={14} /> Trash {trash.length > 0 ? `(${trash.length})` : ""}
                </button>
                <button className="account-menu-item" type="button" onClick={signOut} role="menuitem">
                  <LogOut size={14} /> Sign in to sync
                </button>
              </>
            ) : (
              <>
                <button
                  className="account-menu-item"
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    setTrashOpen(true);
                  }}
                  role="menuitem"
                >
                  <Trash2 size={14} /> Trash {trash.length > 0 ? `(${trash.length})` : ""}
                </button>

                <button className="account-menu-item" type="button" onClick={sendPasswordReset} role="menuitem">
                  <KeyRound size={14} /> Reset password
                </button>

                <button className="account-menu-item danger" type="button" onClick={requestDeleteAccount} role="menuitem">
                  <Trash2 size={14} /> Delete account
                </button>

                <button className="account-menu-item" type="button" onClick={signOut} role="menuitem">
                  <LogOut size={14} /> Sign out
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <div ref={periodFocusRef} className="period-focus">
      <button
        type="button"
        className={`period-focus-trigger${periodFocus.text ? " active" : ""}`}
        onClick={() => {
          setPeriodFocusDraft(periodFocus.text);
          setPeriodFocusMonthsDraft(periodFocus.months);
          setPeriodFocusInfoOpen(false);
          setPeriodFocusOpen((open) => !open);
        }}
        aria-expanded={periodFocusOpen}
        aria-label="Set period focus"
        title="Set the main focus for this season"
      >
        <Target size={14} aria-hidden="true" />
        <span>
          <strong>{periodFocus.text ? `#${periodFocus.text}` : "period focus"}</strong>
          <small>{periodFocus.text ? periodFocusTiming.label || `${periodFocus.months} month project` : "choose project"}</small>
        </span>
      </button>
      <button
        type="button"
        className="app-info-btn period-focus-info-btn"
        onClick={() => {
          setPeriodFocusOpen(false);
          setPeriodFocusInfoOpen((open) => !open);
        }}
        aria-expanded={periodFocusInfoOpen}
        aria-label="What period focus means"
        title="What period focus means"
      >
        <Info size={13} aria-hidden="true" />
      </button>

      {periodFocusOpen && (
        <form className="period-focus-panel" onSubmit={savePeriodFocus}>
          <div className="period-project-picker">
            <span>Project focus</span>
            {periodFocusProjectChoices.length > 0 ? (
              <div className="period-project-options" aria-label="Project focus">
                {periodFocusProjectChoices.map((project) => {
                  const selected = periodFocusDraft === project;

                  return (
                    <button
                      key={project}
                      type="button"
                      className={`period-project-option${selected ? " selected" : ""}`}
                      style={getProjectTagStyle(project)}
                      onClick={() => setPeriodFocusDraft(project)}
                      disabled={Boolean(periodFocus.text && project !== periodFocus.text && periodFocusChangesLeft <= 0)}
                      aria-pressed={selected}
                    >
                      #{project}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="period-project-empty">Add a hashtag to any task first, then it can become the period focus.</p>
            )}
          </div>
          <label>
            <span>For</span>
            <select
              value={periodFocusMonthsDraft}
              onChange={(event) => setPeriodFocusMonthsDraft(Number(event.target.value))}
              disabled={Boolean(periodFocus.text)}
            >
              {PERIOD_FOCUS_MONTH_OPTIONS.map((months) => (
                <option key={months} value={months}>
                  {months} months
                </option>
              ))}
            </select>
          </label>
          {periodFocus.text && (
            <div className="period-focus-timer" aria-label="Period focus timer">
              <div className="period-focus-timer-row">
                <strong>{periodFocusTiming.label || `${periodFocus.months} month project`}</strong>
                <span>{periodFocusTiming.detail}</span>
              </div>
              <div className="period-focus-progress">
                <span style={{ width: `${periodFocusTiming.progress}%` }} />
              </div>
              <p>
                {periodFocusChangesLeft} of {PERIOD_FOCUS_CHANGE_LIMIT} project changes left. The deadline stays the
                same if you switch project.
              </p>
            </div>
          )}
          {periodFocusChangeBlocked && (
            <p className="period-focus-warning">This period already used both project changes.</p>
          )}
          <p>
            Detours are allowed. The countdown starts on first save, then keeps the same end date even if the project
            changes.
          </p>
          <div className="period-focus-actions">
            <button type="button" onClick={clearPeriodFocus}>
              clear
            </button>
            <button type="submit" disabled={Boolean(periodFocus.text) || periodFocusChangeBlocked}>
              <Check size={13} aria-hidden="true" />
              save
            </button>
          </div>
        </form>
      )}

      {periodFocusInfoOpen && (
        <div className="period-focus-info-popover" role="note">
          <p>
            Pick one hashtag project as the soft north star for the next few months. You can still detour when your
            brain needs air. You can switch it twice during the period, but the deadline does not move.
          </p>
          <button type="button" onClick={() => setPeriodFocusInfoOpen(false)} aria-label="Close period focus info">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
    </div>
  </div>
  {appInfoOpen && (
    <div className="app-info-popover" role="note">
      <p>
        For the days when your brain opens 37 tabs at once. Drop every thought here, pick one thing for this moment, and
        let the other shiny ideas wait their turn instead of hijacking your afternoon.
      </p>
      <button type="button" onClick={() => setAppInfoOpen(false)} aria-label="Close app info">
        <X size={13} />
      </button>
    </div>
  )}
  <p>An anti-chaos planner for noisy minds.</p>
  <div className="header-controls">
    <a className="mobile-theme-logo brand-mark planner-home-logo" href="?view=columns" onClick={openColumns} title="Open Columns" aria-label="Open Columns" />
    <ThemeSwitcher theme={theme} onChange={onThemeChange} />
  </div>
</div>
            </div>
          </div>

        {error && <p className="error-text">{error}</p>}
      </header>

      {accountNotice && (
        <div className={`account-toast${accountError ? " error" : ""}`} role="status" aria-live="polite">
          <span>{accountNotice}</span>
          <button
            className="account-toast-close"
            type="button"
            onClick={() => {
              setAccountMessage("");
              setAccountError("");
            }}
            aria-label="Dismiss message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pendingUndo && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{pendingUndo.message}</span>
          <button type="button" className="undo-toast-action" onClick={undoLastAction} disabled={busy}>
            Undo
          </button>
          <button type="button" className="undo-toast-close" onClick={dismissUndoToast} aria-label="Dismiss undo">
            <X size={14} />
          </button>
        </div>
      )}

      {guestSyncPromptVisible && (
        <div className="guest-sync-prompt" role="status" aria-live="polite">
          <div>
            <strong>{isGuest ? "Save this for real?" : "Import guest notes?"}</strong>
            <span>
              {isGuest
                ? "Create an account first. After signing in, you can choose whether to import these guest notes."
                : "This browser has notes from guest mode. Add them to this account only if you want them here."}
            </span>
          </div>
          <button
            type="button"
            className="guest-sync-primary"
            onClick={isGuest ? createAccountFromGuest : importGuestItemsToAccount}
            disabled={busy}
          >
            {isGuest ? "Create account" : "Import"}
          </button>
          <button type="button" className="guest-sync-later" onClick={dismissGuestSyncPrompt} aria-label="Remind me later">
            {isGuest ? "Later" : "Not now"}
          </button>
        </div>
      )}

      <section className="quote-notes-strip" aria-label="Quotes and reminders">
        <div className="quote-note-main">
          <Quote size={16} aria-hidden="true" />
          <div>
            <p className="quote-note-kicker">quotes / rady / moje hlasky</p>
            {currentQuoteNote ? (
              <blockquote>{currentQuoteNote.text}</blockquote>
            ) : (
              <blockquote>Add reminders that are not tasks. Tiny advice, your own lines, things worth hearing again.</blockquote>
            )}
          </div>
        </div>
        <div className="quote-note-controls">
          <label>
            <span>every</span>
            <select
              value={quoteRotationMinutes}
              onChange={(event) => setQuoteRotationMinutes(Number(event.target.value))}
              aria-label="Quote rotation interval"
            >
              {QUOTE_ROTATION_MINUTE_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes}m
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={showNextQuoteNote} disabled={quoteNotes.length < 2} aria-label="Show another quote">
            <Shuffle size={14} />
          </button>
          <button type="button" onClick={() => setQuotePanelOpen((open) => !open)} aria-expanded={quotePanelOpen}>
            <Plus size={14} />
            add
          </button>
        </div>
        {quotePanelOpen && (
          <div className="quote-note-panel">
            <form onSubmit={addQuoteNote}>
              <textarea
                value={quoteDraft}
                onChange={(event) => setQuoteDraft(event.target.value)}
                maxLength={220}
                placeholder="quote, rada, vlastna myslienka..."
                disabled={busy}
              />
              <button type="submit" disabled={busy || !quoteDraft.trim()}>
                <Plus size={14} />
                save
              </button>
            </form>
            {currentQuoteNote && (
              <button type="button" className="quote-note-delete" onClick={deleteCurrentQuoteNote} disabled={busy}>
                <Trash2 size={13} />
                delete shown
              </button>
            )}
          </div>
        )}
      </section>

      {selectedProject && selectedProjectItems && (
        <div className="project-modal-backdrop" role="presentation" onClick={closeProjectModal}>
          <section
            className="project-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="project-modal-header">
              <div>
                <p className="project-modal-kicker">Focus map</p>
                <h2 id="project-modal-title">#{selectedProject}</h2>
              </div>
              <button type="button" onClick={closeProjectModal} aria-label="Close project overview">
                <X size={15} />
              </button>
            </div>

            <div className="project-modal-stats" aria-label="Project task counts">
              <span>
                <strong>{selectedProjectItems.cleared.length}</strong>
                cleared
              </span>
              <span>
                <strong>{selectedProjectItems.live.length + selectedProjectItems.focus.length}</strong>
                active
              </span>
              <span>
                <strong>{selectedProjectItems.setAside.length}</strong>
                later
              </span>
              <span>
                <strong>{selectedProjectTotal}</strong>
                total
              </span>
            </div>

            <div className="project-modal-sections">
              <section>
                <h3>Now</h3>
                {renderProjectItemList(
                  [...selectedProjectItems.focus, ...selectedProjectItems.live],
                  "Nothing active in this project right now."
                )}
              </section>
              <section>
                <h3>Later</h3>
                {renderProjectItemList(selectedProjectItems.setAside, "Nothing waiting here.")}
              </section>
              <section>
                <h3>Cleared</h3>
                {renderProjectItemList(selectedProjectItems.cleared, "No cleared tasks yet.", "finishedAt")}
              </section>
            </div>
          </section>
        </div>
      )}

      {selectedItemImage && (
        <div className="image-modal-backdrop" role="presentation" onClick={() => setSelectedItemImage(null)}>
          <section
            className="image-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="image-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="image-modal-header">
              <div>
                <p>reference image</p>
                <h2 id="image-modal-title">{selectedItemImage.text || "image note"}</h2>
              </div>
              <button type="button" onClick={() => setSelectedItemImage(null)} aria-label="Close image preview">
                <X size={15} />
              </button>
            </div>
            <img src={selectedItemImage.imageUrl} alt={selectedItemImage.imageAlt} />
          </section>
        </div>
      )}

      {trashOpen && (
        <div className="trash-modal-backdrop" role="presentation" onClick={() => setTrashOpen(false)}>
          <section
            className="trash-modal"
            ref={trashDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="trash-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="trash-modal-header">
              <div>
                <p>Recover mistakes</p>
                <h2 id="trash-modal-title">Trash</h2>
              </div>
              <button type="button" onClick={() => setTrashOpen(false)} aria-label="Close trash">
                <X size={15} />
              </button>
            </div>

            <div className="trash-toolbar">
              <span>{trash.length} {trash.length === 1 ? "item" : "items"}</span>
              <button type="button" className="trash-empty-all-btn" onClick={emptyTrash}
                disabled={busy || !trash.length || (!isGuest && !trashAvailable)}>
                <Trash2 size={14} aria-hidden="true" /> Empty trash
              </button>
            </div>

            {!trashAvailable && !isGuest ? (
              <p className="trash-empty">Run the deleted_at SQL once to enable recoverable trash for this account.</p>
            ) : trash.length === 0 ? (
              <p className="trash-empty">Nothing in trash.</p>
            ) : (
              <div className="trash-list">
                {trash.map((item) => (
                  <div key={`${item.id}-${item.deletedAt}`} className="trash-item">
                    <div>
                      <strong>{item.text}</strong>
                      <span>
                        {item.projectTag ? `#${item.projectTag} · ` : ""}
                        deleted {timeAgo(item.deletedAt)}
                      </span>
                    </div>
                    <button type="button" className="trash-restore-btn" onClick={() => restoreTrashItem(item)} disabled={busy}>
                      <ArchiveRestore size={13} /> Restore
                    </button>
                    <button type="button" className="trash-delete-btn" onClick={() => permanentlyDeleteItem(item)} disabled={busy}
                      title="Delete permanently" aria-label={`Permanently delete ${item.text || "image note"}`}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <div className="planner-view-toolbar" role="group" aria-label="Planner view">
        <button type="button" aria-pressed={plannerView === "columns"} onClick={() => switchPlannerView("columns")}>
          <Columns3 size={16} aria-hidden="true" /> Columns
        </button>
        <button type="button" aria-pressed={plannerView === "projects"} onClick={() => switchPlannerView("projects")}>
          <FolderOpen size={16} aria-hidden="true" /> Projects
        </button>
      </div>
      <TaskSearch key={`task-search-${user.id}`} items={[...thoughts, ...setAside]} loaded={loaded} busy={busy} focus={focus}
        query={taskSearchQuery} onQueryChange={setTaskSearchQuery}
        onFocus={promote} onLater={moveToSetAside} onBringBack={bringBack} onComplete={completeItem} />
      {plannerView === "projects" && (
        <ProjectView
          key={user.id} user={user} hidden={Boolean(taskSearchQuery.trim())} items={allVisibleItems} loaded={loaded} busy={busy} focus={focus}
          onPrepareImage={resizeItemImage}
          renderCopy={renderEditableItemCopy} renderTag={renderProjectTagControl} renderEdit={renderItemEditButton}
          onAdd={addLiveThought} onFocus={promote} onLater={moveToSetAside}
          onBringBack={bringBack} onFinish={finishFocus} onComplete={completeItem} onRemove={removeItem}
        />
      )}
      <main className="bp-main" hidden={plannerView !== "columns" || Boolean(taskSearchQuery.trim())}>
        <section aria-label="Thought overflow" className="panel panel-white thoughts-panel">
          <div className="panel-title-row">
            <div className="panel-title-copy">
              <h2 className="hand-title">whatever just crossed my mind</h2>
              <p>Fresh brain-noise goes here. Tap play to focus it in The One Thing, or arrow it to Later.</p>
            </div>
            <span className="live-count">{thoughts.length}/{ACTIVE_CAP} live</span>
          </div>

          <form onSubmit={addThought} className="add-form">
            <input
              ref={inputRef}
              className="bp-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="drop it here before it slips away..."
              disabled={busy}
            />
            <label className="project-tag-field">
              <Hash size={13} aria-hidden="true" />
              <span className="sr-only">Project tag</span>
              <input
                value={draftProject}
                onChange={(event) => setDraftProject(event.target.value)}
                list="project-tag-options"
                placeholder="project tag"
                disabled={busy}
              />
            </label>
            <datalist id="project-tag-options">
              {projectOptions.map((project) => (
                <option key={project} value={project} />
              ))}
            </datalist>
            <label className="item-image-picker">
              <ImageIcon size={15} aria-hidden="true" />
              <span>image</span>
              <input type="file" accept="image/*" onChange={handleDraftImageChange} disabled={busy} />
            </label>
            <button type="submit" className="bp-icon-btn" aria-label="Add thought" disabled={busy || (!draft.trim() && !draftImage)}>
              <Plus size={18} />
            </button>
            {draftImage && (
              <div className="item-image-preview">
                <img src={draftImage} alt="Selected task reference" />
                <button type="button" onClick={() => setDraftImage("")} disabled={busy}>
                  <X size={13} />
                  remove image
                </button>
              </div>
            )}
            {!projectTagAvailable && (
              <p className="project-tag-notice">Run the project_tag SQL once to save project tags.</p>
            )}
          </form>

          <div className={unstuckOpen ? "unstuck-panel open" : "unstuck-panel"}>
            <div className="unstuck-header">
              <div>
                <h3>priority paralysis</h3>
                <p>Soft suggestions only. Keep what helps, delete the rest.</p>
              </div>
              <button
                type="button"
                className="unstuck-toggle"
                onClick={() => setUnstuckOpen((open) => !open)}
                aria-expanded={unstuckOpen}
              >
                <Lightbulb size={13} />
                {unstuckOpen ? "hide" : "unstuck"}
              </button>
            </div>

            {unstuckOpen && (
              <div className="unstuck-body">
                <div className="priority-wheel" aria-label="Random task wheel">
                  <div className="priority-wheel-stage">
                    <div
                      className={wheelSpinning ? "priority-wheel-disc spinning" : "priority-wheel-disc"}
                      style={{ transform: `rotate(${wheelAngle}deg)`, background: wheelGradient }}
                      aria-hidden="true"
                    >
                      {(wheelSlices.length ? wheelSlices : PROJECT_TAG_PALETTE.slice(0, 6)).map((slice, index, slices) => (
                        <span
                          key={`${slice.label || "empty"}-${index}`}
                          className="priority-wheel-marker"
                          style={{
                            transform: `rotate(${Math.round((360 / slices.length) * index)}deg)`,
                            background: slice.text,
                          }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      className="priority-wheel-center"
                      onClick={spinPriorityWheel}
                      disabled={busy || wheelSpinning || wheelItems.length === 0}
                      aria-label="Spin random task wheel"
                    >
                      spin
                    </button>
                    <div className="priority-wheel-pointer" aria-hidden="true" />
                  </div>
                  <div className="priority-wheel-copy">
                    <h4>spin from live + later</h4>
                    <p>{wheelItems.length} possible task{wheelItems.length === 1 ? "" : "s"}. It picks, you still decide.</p>
                    {wheelLegend.length > 0 && (
                      <div className="priority-wheel-tags" aria-label="Wheel sources">
                        {wheelLegend.map((label) => (
                          <span
                            key={label}
                            className="priority-wheel-tag"
                            style={getProjectTagStyle(label)}
                          >
                            {label === "live" || label === "later" ? label : `#${label}`}
                          </span>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      className="priority-wheel-spin"
                      onClick={spinPriorityWheel}
                      disabled={busy || wheelSpinning || wheelItems.length === 0}
                    >
                      <Shuffle size={13} />
                      {wheelSpinning ? "spinning" : "spin"}
                    </button>
                  </div>
                </div>

                {wheelResult && (
                  <div className="priority-wheel-result" role="status">
                    <div className="priority-wheel-result-icon" aria-hidden="true">
                      <FolderOpen size={18} />
                    </div>
                    <div className="priority-wheel-result-copy">
                      <span>picked from {wheelResult.sourceColumn === "later" ? "later" : "live"}</span>
                      <strong>{wheelResult.text}</strong>
                      {wheelResult.projectTag && (
                        <span className="project-chip wheel-result-chip" style={getProjectTagStyle(wheelResult.projectTag)}>
                          #{wheelResult.projectTag}
                        </span>
                      )}
                    </div>
                    <div className="priority-wheel-result-actions">
                      {wheelResult.sourceColumn === "later" ? (
                        <button type="button" className="unstuck-add" onClick={() => bringWheelResultBack(wheelResult)} disabled={busy}>
                          <Plus size={13} />
                          live
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="unstuck-add"
                          onClick={() => promoteWheelResult(wheelResult)}
                          disabled={busy || Boolean(focus)}
                          title={focus ? "The One Thing player is already busy" : "Focus in The One Thing player"}
                        >
                          <Play size={13} />
                          focus
                        </button>
                      )}
                      <button type="button" className="unstuck-delete" onClick={clearWheelResult} disabled={busy} aria-label="Clear wheel pick">
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                )}

                <div className="unstuck-controls">
                  <label className="unstuck-project-field">
                    <Hash size={12} aria-hidden="true" />
                    <span className="sr-only">Project to softly break down</span>
                    <input
                      value={unstuckProject}
                      onChange={(event) => setUnstuckProject(event.target.value)}
                      list="project-tag-options"
                      placeholder="optional project"
                      disabled={busy}
                    />
                  </label>
                  <button type="button" className="unstuck-generate" onClick={generateUnstuckSuggestions} disabled={busy}>
                    <Lightbulb size={13} />
                    suggest
                  </button>
                </div>

                {unstuckSuggestions.length === 0 ? (
                  <p className="unstuck-empty">Tap suggest for a few possible next moves. Nothing gets added until you choose it.</p>
                ) : (
                  <div className="unstuck-list" aria-label="Priority paralysis suggestions">
                    {unstuckSuggestions.map((suggestion) => (
                      <div key={suggestion.id} className="unstuck-suggestion">
                        <textarea
                          value={suggestion.text}
                          onChange={(event) => updateUnstuckSuggestion(suggestion.id, { text: event.target.value })}
                          aria-label="Edit suggestion"
                          disabled={busy}
                        />
                        <div className="unstuck-suggestion-meta">
                          <label className="unstuck-mini-project">
                            <Hash size={11} aria-hidden="true" />
                            <span className="sr-only">Suggestion project tag</span>
                            <input
                              value={suggestion.projectTag}
                              onChange={(event) =>
                                updateUnstuckSuggestion(suggestion.id, { projectTag: event.target.value })
                              }
                              list="project-tag-options"
                              placeholder="tag"
                              disabled={busy}
                            />
                          </label>
                          <span>{suggestion.hint}</span>
                        </div>
                        <div className="unstuck-actions">
                          <button
                            type="button"
                            className="unstuck-delete"
                            onClick={() => deleteUnstuckSuggestion(suggestion.id)}
                            disabled={busy}
                            aria-label="Delete suggestion"
                          >
                            <X size={13} />
                          </button>
                          <button
                            type="button"
                            className="unstuck-add"
                            onClick={() => addUnstuckSuggestionToLive(suggestion)}
                            disabled={busy || !suggestion.text.trim()}
                          >
                            <Plus size={13} />
                            live
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="list-sort-row">
            <button
              type="button"
              className={`tag-sort-toggle${liveTagSort ? " active" : ""}`}
              onClick={() => setLiveTagSort((value) => !value)}
              aria-pressed={liveTagSort}
              disabled={thoughts.length < 2}
              title={liveTagSort ? "Show newest live thoughts first" : "Sort live thoughts by project tag A-Z"}
            >
              <Hash size={12} aria-hidden="true" />
              tags A-Z
            </button>
            <span>{liveTagSort ? "sorted by project tag" : "newest first"}</span>
          </div>

          <div className="bp-scroll thought-list">
            {!loaded ? (
              <p className="muted">loading...</p>
            ) : thoughts.length === 0 ? (
              <p className="muted roomy">
                Nothing parked here. Good. Jot down anything that pops up - you don't have to act on it yet.
              </p>
            ) : (
              displayThoughts.map((item) => (
                <div key={item.id} className="bp-card sticky-note" style={{ transform: `rotate(${item.rot}deg)` }}>
                  <div className="item-copy">
                    {renderEditableItemCopy(item)}
                    {renderProjectTagControl(item)}
                  </div>
                  {renderItemEditButton(item)}
                  <button
                    onClick={() => promote(item)}
                    className="bp-thought-btn promote-btn"
                    title="Focus in The One Thing player"
                    aria-label={`Move ${item.text || "image note"} to The One Thing player`}
                    disabled={busy || Boolean(focus)}
                  >
                    <Play size={13} />
                  </button>
                  {renderCompleteItemButton(item)}
                  <button
                    onClick={() => moveToSetAside(item)}
                    className="bp-thought-btn set-aside-btn"
                    title="Move to Set aside for later"
                    aria-label={`Move ${item.text || "image note"} to Set aside for later`}
                    disabled={busy}
                  >
                    <ArrowRight size={14} />
                  </button>
                  <button
                    onClick={() => removeItem(item.id)}
                    className="bp-thought-btn ghost-icon"
                    title="Discard"
                    aria-label={`Discard ${item.text || "image note"}`}
                    disabled={busy}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section aria-label="Set aside for later" className="panel panel-aside">
          <div className="panel-title-row aside-title-row">
            <div className="panel-copy">
              <h2>set aside for later</h2>
              <p>Saved for later. Bring something back to live thoughts when it feels ready to compete for focus.</p>
            </div>
            <div className="panel-title-actions">
              <button
                type="button"
                className={`tag-sort-toggle${laterTagSort ? " active" : ""}`}
                onClick={() => setLaterTagSort((value) => !value)}
                aria-pressed={laterTagSort}
                disabled={setAside.length < 2}
                title={laterTagSort ? "Use natural later order" : "Sort later tasks by project tag A-Z"}
              >
                <Hash size={12} aria-hidden="true" />
                tags A-Z
              </button>
            </div>
          </div>

          <div className="bp-scroll aside-list">
            {setAside.length === 0 ? (
              <p className="muted roomy">Empty for now. Once you have more than {ACTIVE_CAP} live thoughts, the older ones will rest here.</p>
            ) : (
              displaySetAside.map((item) => (
                <div key={item.id} className="bp-aside-row">
                  <div className="item-copy">
                    {renderEditableItemCopy(item)}
                    {renderProjectTagControl(item)}
                  </div>
                  {renderItemEditButton(item)}
                  <button
                    onClick={() => bringBack(item)}
                    className="small-outline-btn soft bp-thought-btn"
                    title="Bring back to live thoughts"
                    aria-label={`Bring ${item.text || "image note"} back to live thoughts`}
                    disabled={busy}
                  >
                    <ArrowLeft size={12} />
                  </button>
                  {renderCompleteItemButton(item)}
                  <button
                    onClick={() => removeItem(item.id)}
                    className="ghost-icon"
                    title="Discard"
                    aria-label={`Discard ${item.text || "image note"}`}
                    disabled={busy}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bp-focus-col" aria-label="The One Thing">
          <div className="focus-panel">
            <div>
              <div className="focus-kicker">
                <span className={focus ? "pulse-dot active" : "pulse-dot"} />
                <h2>The One Thing</h2>
              </div>

              <div className={focus ? "focus-spotlight" : "focus-spotlight empty"}>
                {focus ? (
                  <div className="focus-title">
                    {focus.imageUrl && <img className="focus-image" src={focus.imageUrl} alt={focus.imageAlt} />}
                    {focus.text && <p>{focus.text}</p>}
                  </div>
              ) : (
                <p className="focus-empty">Nothing chosen yet. Pick one thought from the left - just one - and it lands here.</p>
              )}

              </div>

              {focus && (
                <p className="focus-time">
                  <Clock size={12} /> on this for {timeAgo(focus.startedAt)}
                </p>
              )}

              <div className="pomodoro-widget" aria-label="Pomodoro timer">
                <div className="pomodoro-row">
                  <div className="pomodoro-player-controls">
                    <button
                      type="button"
                      className="pomodoro-control primary"
                      onClick={togglePomodoroRunning}
                      aria-label={pomodoroRunning ? "Pause pomodoro" : "Start pomodoro"}
                    >
                      {pomodoroRunning ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button type="button" className="pomodoro-control" onClick={resetPomodoro} aria-label="Reset pomodoro">
                      <RotateCcw size={14} />
                    </button>
                    <button
                      type="button"
                      className={pomodoroMusicEnabled ? "pomodoro-control active" : "pomodoro-control"}
                      onClick={togglePomodoroMusic}
                      aria-pressed={pomodoroMusicEnabled}
                      aria-label={pomodoroMusicEnabled ? "Turn pomodoro music off" : "Turn pomodoro music on"}
                    >
                      <Music2 size={14} />
                    </button>
                  </div>

                  <div className="pomodoro-presets" role="group" aria-label="Pomodoro mode">
                    <button
                      type="button"
                      className={pomodoroMode === "focus" ? "pomodoro-chip active" : "pomodoro-chip"}
                      onClick={() => setPomodoroPreset("focus")}
                      aria-pressed={pomodoroMode === "focus"}
                    >
                      25
                    </button>
                    <button
                      type="button"
                      className={pomodoroMode === "break" ? "pomodoro-chip active" : "pomodoro-chip"}
                      onClick={() => setPomodoroPreset("break")}
                      aria-pressed={pomodoroMode === "break"}
                      disabled={!breakUnlocked}
                      title={breakUnlocked ? "Take a 5 minute break" : "Finish the 25 minute timer or mark The One Thing done first"}
                    >
                      5
                    </button>
                  </div>

                  <span className="pomodoro-label">{pomodoroMode === "focus" ? "Focus" : "Break"}</span>

                  <button
                    type="button"
                    className="pomodoro-help-btn"
                    onClick={() => setPomodoroHelpOpen((open) => !open)}
                    aria-expanded={pomodoroHelpOpen}
                    aria-label="How pomodoro works"
                  >
                    <Lightbulb size={14} />
                  </button>

                  <span className="pomodoro-time">{formatTimer(pomodoroSeconds)}</span>

                  {pomodoroHelpOpen && (
                    <div className="pomodoro-help" role="note">
                      <span>
                        Work on one thing for 25 minutes. The 5 minute break unlocks when the timer reaches 0 or when
                        you mark The One Thing done.
                      </span>
                      <button
                        type="button"
                        className="pomodoro-help-close"
                        onClick={() => setPomodoroHelpOpen(false)}
                        aria-label="Close pomodoro help"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}
                </div>

                <label className="pomodoro-volume-control">
                  <Music2 size={12} aria-hidden="true" />
                  <span>Volume</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(pomodoroVolume * 100)}
                    onChange={changePomodoroVolume}
                    onInput={changePomodoroVolume}
                    aria-label="Pomodoro audio volume"
                  />
                  <strong>{Math.round(pomodoroVolume * 100)}%</strong>
                </label>

                <div className="pomodoro-custom-audio">
                  <input
                    ref={customAudioInputRef}
                    type="file"
                    accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac,.webm,.opus"
                    aria-label="Upload your own audio"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) customAudio.upload(file);
                    }}
                  />
                  <div className="pomodoro-audio-actions">
                    <button type="button" className="pomodoro-audio-upload"
                      disabled={customAudio.loading || customAudio.saving}
                      onClick={() => customAudioInputRef.current?.click()}>
                      <Upload size={13} aria-hidden="true" />
                      {customAudio.saving ? "Saving audio…" : customAudio.name ? "Replace audio" : "Add your own audio"}
                    </button>
                    {customAudio.name && <button type="button" className="pomodoro-audio-upload"
                      disabled={customAudio.loading || customAudio.saving} onClick={customAudio.remove}>
                      Use default music
                    </button>}
                  </div>
                  {customAudio.name && <span className="pomodoro-audio-filename" title={customAudio.name}>{customAudio.name}</span>}
                  <p className="pomodoro-audio-storage" role="status">{customAudio.storageLabel}</p>
                  {customAudio.error && <p className="pomodoro-audio-notice" role="alert">{customAudio.error}</p>}
                </div>

                {pomodoroAudioNotice && <p className="pomodoro-audio-notice" role="status">{pomodoroAudioNotice}</p>}

                {pomodoroReloadNotice && pomodoroRunning && pomodoroMusicEnabled && (
                  <div className="pomodoro-audio-notice" role="status">
                    <span>{pomodoroAutoplayBlocked ? "Your browser blocked automatic music after refresh. Your timer is still running." : "Your timer is running. Click to retry music."}</span>{" "}
                    <button type="button" className="pomodoro-audio-upload" onClick={resumePomodoroMusicFromInteraction}>Resume music</button>
                    {pomodoroAutoplayBlocked && /Chrome\//.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent) && (
                      <p>To resume automatically in Chrome: open Site settings next to the address bar and set Sound to Allow, then reload.</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {focus && (
              <div className="focus-actions">
                <button onClick={finishFocus} className="done-btn" disabled={busy}>
                  <Check size={14} /> Done
                </button>
                <button onClick={moveFocusToSetAside} className="not-now-btn" disabled={busy}>
                  Later
                </button>
              </div>
            )}
          </div>

          <div className="panel panel-white log-panel">
            <div className="log-title-row">
              <h3>Cleared today</h3>
            </div>
            <div className="daily-goal">
              <div className="daily-goal-row">
                <div className="daily-goal-label">
                  <label htmlFor="daily-goal-input">Daily goal</label>
                  <button
                    type="button"
                    className="daily-goal-info-btn"
                    onClick={() => setGoalInfoOpen((open) => !open)}
                    aria-expanded={goalInfoOpen}
                    aria-label="Show daily goal medal guide"
                  >
                    <Info size={12} />
                  </button>
                </div>
                <div className="daily-goal-control">
                  <input
                    id="daily-goal-input"
                    type="number"
                    min="1"
                    max={DAILY_GOAL_MAX}
                    value={dailyGoalDraft}
                    onChange={updateDailyGoalDraft}
                    onKeyDown={handleDailyGoalKeyDown}
                    disabled={dailyGoalLockedToday || dailyGoalSaving || !settingsLoaded}
                    aria-label="Daily cleared goal"
                  />
                  <button
                    type="button"
                    className="daily-goal-save"
                    onClick={commitDailyGoal}
                    disabled={!dailyGoalDraftCanSave}
                    aria-label="Save daily goal"
                    title={dailyGoalLockedToday ? "Daily goal can be changed again tomorrow" : "Save daily goal"}
                  >
                    <Check size={12} />
                  </button>
                </div>
              </div>

              <div className="daily-goal-progress" aria-label={`${clearedToday.length} of ${dailyGoal} cleared today`}>
                <span style={{ width: `${dailyGoalPercent}%` }} />
              </div>

              <p className="daily-goal-count">
                <span className="daily-goal-count-text">
                  {clearedToday.length}/{dailyGoal} cleared today
                  {dailyGoalRank && (
                    <strong
                      className={`daily-goal-medal ${dailyGoalRank.className}`}
                      aria-label={`${dailyGoalRank.label} rank`}
                      title={dailyGoalRank.label}
                    >
                      {dailyGoalRank.icon}
                    </strong>
                  )}
                </span>
              </p>

              {dailyGoalLockedToday && (
                <p className="daily-goal-lock-note">Goal locked for today. Tomorrow gets one new change.</p>
              )}

              {!settingsAvailable && !isGuest && (
                <p className="daily-goal-lock-note">Goal sync is unavailable. Reconnect and refresh to load your saved settings.</p>
              )}

              {goalInfoOpen && (
                <div className="daily-goal-info" role="note">
                  <p>
                    <strong>🥉</strong> {dailyGoalMilestones.bronze}/{dailyGoal} · <strong>🥈</strong>{" "}
                    {dailyGoalMilestones.silver}/{dailyGoal} · <strong>🥇</strong> {dailyGoalMilestones.gold}/{dailyGoal} ·{" "}
                    <strong>🏅</strong> {dailyGoalMilestones.platinum}/{dailyGoal} · <strong>💎</strong>{" "}
                    {dailyGoalMilestones.diamond}/{dailyGoal}
                  </p>
                  <p>
                    <strong>🥉</strong> 1/3 goal · <strong>🥈</strong> half goal · <strong>🥇</strong> goal done ·{" "}
                    <strong>🏅</strong> 2x goal · <strong>💎</strong> 3x goal
                  </p>
                  <button type="button" onClick={() => setGoalInfoOpen(false)} aria-label="Close daily goal medal guide">
                    <X size={13} />
                  </button>
                </div>
              )}

              {dailyGoalComplete && !goalCelebrationDismissed && (
                <div className={`daily-goal-celebration ${dailyGoalRank?.className || ""}`.trim()} role="status">
                  <Trophy size={16} />
                  <span>{dailyGoalRank?.label || "Daily"} goal reached</span>
                  <button
                    type="button"
                    onClick={() => setGoalCelebrationDismissed(true)}
                    aria-label="Dismiss daily goal celebration"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>

            <div className="bp-scroll log-list">
              {clearedToday.length === 0 ? (
                <p className="muted roomy">Nothing cleared today yet. This resets at the end of the day.</p>
              ) : (
                clearedToday.map((item) => (
                  <div key={item.id + item.finishedAt} className="log-item">
                    <Check size={12} color="#5C8753" />
                    <div className="item-copy">
                      {item.text}
                    </div>
                    <small>{timeAgo(item.finishedAt)}</small>
                    {renderReopenItemButton(item)}
                  </div>
                ))
              )}
            </div>

            <Suspense fallback={<p className="muted">Loading goal history…</p>}>
              <WeeklyGoalChart key={`goal-history-${user.id}`} user={user} items={log} goal={dailyGoal} loaded={loaded && settingsLoaded} />
            </Suspense>

            <div className="project-stats" aria-label="Project tag summary">
              <div className="project-stats-title-row">
                <h4>Completed project mix</h4>
                <button
                  type="button"
                  className="project-info-btn"
                  onClick={() => setProjectInfoOpen((open) => !open)}
                  aria-expanded={projectInfoOpen}
                  aria-label="Show project mix guide"
                >
                  <Info size={12} />
                </button>
              </div>
              {projectInfoOpen && (
                <div className="project-info" role="note">
                  <p>
                    This shows which project tags keep getting your attention. Tap a row for recent cleared tasks, the
                    folder for a full Focus map, or the red bin to remove the tag without deleting tasks.
                  </p>
                  <button type="button" onClick={() => setProjectInfoOpen(false)} aria-label="Close project mix guide">
                    <X size={13} />
                  </button>
                </div>
              )}
              {projectStats.length === 0 ? (
                <p className="muted roomy">Project tags will show up here once completed tasks have them.</p>
              ) : (
                <div className="project-stat-list">
                  {projectStats.map(([project, count]) => {
                    const percent = Math.round((count / totalProjectTaggedItems) * 100);
                    const projectItems = log
                      .filter((item) => item.projectTag === project)
                      .sort((a, b) => sortNewestFirst(a, b, "finishedAt"))
                      .slice(0, PROJECT_TASK_PREVIEW_LIMIT);
                    const hiddenProjectItems = Math.max(0, count - projectItems.length);
                    const projectOpen = openProjectStat === project;

                    return (
                      <div key={project} className="project-stat-group">
                        <div className="project-stat-row">
                          <button
                            type="button"
                            className="project-stat-main"
                            onClick={() => setOpenProjectStat(projectOpen ? null : project)}
                            aria-expanded={projectOpen}
                            aria-label={`Show recent cleared tasks for ${project}`}
                          >
                            <span>#{project}</span>
                            <div className="project-stat-track" aria-hidden="true">
                              <i style={{ width: `${Math.max(12, Math.round((count / maxProjectCount) * 100))}%` }} />
                            </div>
                            <strong>
                              {percent}% <small>{count}</small>
                            </strong>
                            <ChevronDown size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="project-stat-action project-stat-open"
                            onClick={() => setSelectedProject(project)}
                            title={`Open #${project} overview`}
                            aria-label={`Open project overview for ${project}`}
                          >
                            <FolderOpen size={12} />
                          </button>
                          <button
                            type="button"
                            className="project-stat-action project-stat-delete"
                            onClick={() => deleteProjectTag(project)}
                            disabled={busy}
                            title={`Remove #${project}`}
                            aria-label={`Remove project tag ${project}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>

                        {projectOpen && (
                          <div className="project-stat-detail">
                            {projectItems.map((item) => (
                              <div key={item.id + item.finishedAt} className="project-stat-task">
                                <Check size={11} aria-hidden="true" />
                                <span>{item.text}</span>
                                <small>{timeAgo(item.finishedAt)}</small>
                              </div>
                            ))}
                            {hiddenProjectItems > 0 && (
                              <p className="project-stat-more">+{hiddenProjectItems} older</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="archive-toolbar">
              <button
                type="button"
                className="archive-toggle"
                onClick={() => setArchiveOpen((open) => !open)}
                aria-expanded={archiveOpen}
                aria-controls="archive-log"
              >
                Archive
                <span className="archive-switch" aria-hidden="true" />
                <ChevronDown size={14} />
              </button>
            </div>

            {archiveOpen && (
              <div id="archive-log" className="archive-inline">
                <h4>Last 100 cleared</h4>
                <div className="bp-scroll archive-list">
                  {archivedLog.length === 0 ? (
                    <p className="muted roomy">Completed tasks will collect here.</p>
                  ) : (
                    archivedLog.map((item) => (
                      <div key={item.id + item.finishedAt} className="log-item">
                        <Check size={12} color="#5C8753" />
                        <div className="item-copy">
                          {item.text}
                        </div>
                        <small>{timeAgo(item.finishedAt)}</small>
                        {renderReopenItemButton(item)}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
