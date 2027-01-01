// Stash Value state, local snapshot persistence, valuation math, on-tab badge generation,
// and unknown-slot learning via price check.
import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { StashScanResult, StashSlotRead } from "./events";
import type { PriceUnit } from "./prices";
import type { StashBadgeMode } from "./settings";

function formatPrice(v: number): string {
  if (v >= 100) return String(Math.round(v));
  if (v >= 10) return v.toFixed(1).replace(/\.0$/, "");
  if (v >= 1) return v.toFixed(2).replace(/\.?0+$/, "");
  return v.toPrecision(2).replace(/\.?0+$/, "");
}

export interface StashTabMeta {
  id: string;
  label: string;
}

export const STASH_TABS: readonly StashTabMeta[] = [
  { id: "currency", label: "Currency" },
  { id: "fragments", label: "Fragments" },
  { id: "abyss", label: "Abyss" },
  { id: "ritual", label: "Ritual" },
  { id: "essence", label: "Essence" },
  { id: "breach", label: "Breach" },
  { id: "expedition", label: "Expedition" },
  { id: "delirium", label: "Delirium" },
  { id: "socketables_runes", label: "Runes" },
  { id: "socketables_kalguuran", label: "Kalguuran" },
  { id: "socketables_augments", label: "Augments" },
  { id: "socketables_soulcores", label: "Soul Cores" },
  { id: "socketables_idols", label: "Idols" },
] as const;

const TAB_LABEL_MAP = new Map(STASH_TABS.map((t) => [t.id, t.label]));
const TAB_ORDER_MAP = new Map(STASH_TABS.map((t, i) => [t.id, i]));

export function stashTabLabel(tabId: string): string {
  return TAB_LABEL_MAP.get(tabId) ?? tabId;
}

export interface SavedStashSlot {
  key: string;
  name: string | null;
  count: number | null;
  unreadable?: boolean;
  covered?: boolean;
  approx?: boolean;
  edited?: boolean;
  x: number;
  y: number;
  size: number;
}

export interface StashTabSnapshot {
  tab: string;
  scannedAt: number;
  scale: number;
  stashRightPx: number;
  slots: SavedStashSlot[];
}

export interface StashHistoryPoint {
  ts: number;
  totalPrimary: number;
  byTab: Record<string, number>;
}

export type StashHistoryRange = "24h" | "7d" | "all";

export interface StashSeriesPoint {
  ts: number;
  value: number;
}

export interface StashHistorySummary {
  points: StashSeriesPoint[];
  delta: number;
  deltaPct: number | null;
  high: number;
  low: number;
  first: number;
  last: number;
}

export interface StashStore {
  /** league -> tabId -> latest snapshot */
  leagues: Record<string, Record<string, StashTabSnapshot>>;
  /** tabId -> slotKey -> learned English item name */
  learned: Record<string, Record<string, string>>;
  /** league -> chronological value history points */
  history?: Record<string, StashHistoryPoint[]>;
}

export interface PriceSnapshotLike {
  values: Record<string, number>;
  units: Partial<Record<PriceUnit, number>>;
}

export interface EvaluatedStashRow {
  tab: string;
  key: string;
  name: string | null;
  count: number | null;
  unitPrimary: number;
  totalPrimary: number;
  approx: boolean;
  unreadable: boolean;
  covered: boolean;
  edited: boolean;
  hiddenByThreshold: boolean;
}

export interface EvaluatedTabSummary {
  tab: string;
  scannedAt: number;
  totalPrimary: number;
  rows: EvaluatedStashRow[];
  visibleRows: EvaluatedStashRow[];
  hiddenCount: number;
  unnamedCount: number;
  unreadableCount: number;
  coveredCount: number;
}

export interface EvaluatedStashOverview {
  grandTotalPrimary: number;
  tabs: EvaluatedTabSummary[];
  allRows: EvaluatedStashRow[];
  allVisibleRows: EvaluatedStashRow[];
  allHiddenCount: number;
}

export interface StashBadgeLabel {
  x: number;
  y: number;
  height: number;
  text: string;
  muted?: boolean;
  best?: boolean;
  cell: number;
}

const FALLBACK_KEY = "dabloonpoe-stash-store";
export const HISTORY_COALESCE_MS = 5 * 60 * 1000;
export const MAX_HISTORY_POINTS = 500;

function emptyStore(): StashStore {
  return { leagues: {}, learned: {}, history: {} };
}

function normalizeHistoryMap(raw: unknown): Record<string, StashHistoryPoint[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, StashHistoryPoint[]> = {};
  for (const [league, entries] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    const valid: StashHistoryPoint[] = [];
    for (const item of entries) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const ts = Number(obj.ts);
      const totalPrimary = Number(obj.totalPrimary);
      if (!Number.isFinite(ts) || ts <= 0 || !Number.isFinite(totalPrimary) || totalPrimary < 0) continue;
      const byTab: Record<string, number> = {};
      if (obj.byTab && typeof obj.byTab === "object" && !Array.isArray(obj.byTab)) {
        for (const [tabId, v] of Object.entries(obj.byTab as Record<string, unknown>)) {
          const num = Number(v);
          if (Number.isFinite(num) && num >= 0) byTab[tabId] = num;
        }
      }
      valid.push({ ts, totalPrimary, byTab });
    }
    valid.sort((a, b) => a.ts - b.ts);
    if (valid.length > MAX_HISTORY_POINTS) {
      out[league] = valid.slice(valid.length - MAX_HISTORY_POINTS);
    } else if (valid.length > 0) {
      out[league] = valid;
    }
  }
  return out;
}

function normalizeStore(raw: unknown): StashStore {
  if (!raw || typeof raw !== "object") return emptyStore();
  const obj = raw as Record<string, unknown>;
  const leagues =
    obj.leagues && typeof obj.leagues === "object" && !Array.isArray(obj.leagues)
      ? (obj.leagues as StashStore["leagues"])
      : {};
  const learned =
    obj.learned && typeof obj.learned === "object" && !Array.isArray(obj.learned)
      ? (obj.learned as StashStore["learned"])
      : {};
  const history = normalizeHistoryMap(obj.history);
  return { leagues, learned, history };
}

export const stashState = reactive<{
  store: StashStore;
  loaded: boolean;
  lastScanTab: string | null;
  lastScanSeq: number;
  lastScanNotice: string | null;
  lastLearnedNote: string | null;
}>({
  store: emptyStore(),
  loaded: false,
  lastScanTab: null,
  lastScanSeq: 0,
  lastScanNotice: null,
  lastLearnedNote: null,
});

let syncUnlisten: UnlistenFn | undefined;
let loadPromise: Promise<void> | null = null;

export function loadStashStore(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const data = await invoke<unknown>("stash_store_get");
      stashState.store = normalizeStore(data);
    } catch {
      try {
        stashState.store = normalizeStore(JSON.parse(localStorage.getItem(FALLBACK_KEY) ?? "null"));
      } catch {
        stashState.store = emptyStore();
      }
    }
    stashState.loaded = true;
    if (!syncUnlisten) {
      try {
        syncUnlisten = await listen<unknown>("stash-store-changed", ({ payload }) => {
          stashState.store = normalizeStore(payload);
        });
      } catch {
        // Non-Tauri test/browser environment.
      }
    }
  })();
  return loadPromise;
}

async function persistStore(): Promise<void> {
  const payload: StashStore = JSON.parse(JSON.stringify(stashState.store));
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors.
  }
  try {
    await invoke("stash_store_save", { data: payload });
  } catch {
    // Browser demo / unit tests.
  }
}

export function resolveSlotName(
  slot: { key: string; name: string | null },
  tab: string,
  learned: StashStore["learned"],
  priceSnapshot?: PriceSnapshotLike | null,
): string | null {
  if (slot.name) return slot.name;
  const learnedName = learned[tab]?.[slot.key];
  if (!learnedName) return null;
  if (priceSnapshot && slotUnitPrimary(learnedName, priceSnapshot) <= 0) return null;
  return learnedName;
}

/** Unit price in the league's primary currency (0 if unknown). */
export function slotUnitPrimary(name: string | null, snapshot: PriceSnapshotLike | null | undefined): number {
  if (!name || !snapshot) return 0;
  const direct = snapshot.values[name];
  if (Number.isFinite(direct) && direct! > 0) return direct!;
  const lower = name.toLowerCase();
  if (lower === "divine orb" && snapshot.units.divine && snapshot.units.divine > 0) return snapshot.units.divine;
  if (lower === "chaos orb" && snapshot.units.chaos && snapshot.units.chaos > 0) return snapshot.units.chaos;
  if (lower === "exalted orb" && snapshot.units.exalted && snapshot.units.exalted > 0) return snapshot.units.exalted;
  return 0;
}

/** Formats a primary-currency amount using clear currency names (never icons). */
export function formatCurrencyName(
  primaryAmount: number,
  snapshot: PriceSnapshotLike | null | undefined,
  compact = false,
): string {
  if (!snapshot || !Number.isFinite(primaryAmount) || primaryAmount <= 0) return "—";
  const div = snapshot.units.divine;
  const chaos = snapshot.units.chaos;
  const ex = snapshot.units.exalted;

  if (div && div > 0 && primaryAmount >= div * 0.995) {
    const v = primaryAmount / div;
    return `${formatPrice(v)} ${compact ? "Div" : "Divine"}`;
  }
  if (chaos && chaos > 0) {
    const c = primaryAmount / chaos;
    if (c >= 0.95 || !ex || ex <= 0) {
      return `${formatPrice(c)} Chaos`;
    }
  }
  if (ex && ex > 0) {
    const e = primaryAmount / ex;
    return `${formatPrice(e)} ${compact ? "Ex" : "Exalted"}`;
  }
  return `${formatPrice(primaryAmount)} Chaos`;
}

/** Secondary currency conversion line, e.g. "249 Divine · 5,204 Chaos" for totals. */
export function formatTotalPair(
  primaryAmount: number,
  snapshot: PriceSnapshotLike | null | undefined,
): { primary: string; secondary: string } {
  if (!snapshot || !Number.isFinite(primaryAmount) || primaryAmount <= 0) {
    return { primary: "0 Chaos", secondary: "" };
  }
  const div = snapshot.units.divine;
  const chaos = snapshot.units.chaos;
  if (div && div > 0 && primaryAmount >= div * 0.995) {
    const d = primaryAmount / div;
    const primary = `${formatPrice(d)} Divine`;
    const secondary = chaos && chaos > 0 ? `${Math.round(primaryAmount / chaos).toLocaleString("en-US")} Chaos` : "";
    return { primary, secondary };
  }
  return { primary: formatCurrencyName(primaryAmount, snapshot), secondary: "" };
}

/** Formats a signed value change using currency names (e.g. "+4.2 Div", "−12 Chaos", "0 Chaos"). */
export function formatSignedCurrencyDelta(
  deltaPrimary: number,
  snapshot: PriceSnapshotLike | null | undefined,
  compact = true,
): string {
  if (!snapshot || !Number.isFinite(deltaPrimary)) return "—";
  const abs = Math.abs(deltaPrimary);
  const eps = (snapshot.units.exalted ?? snapshot.units.chaos ?? 0.01) * 0.05;
  if (abs <= eps) return "0 Chaos";
  const formatted = formatCurrencyName(abs, snapshot, compact);
  if (formatted === "—") return "0 Chaos";
  return `${deltaPrimary > 0 ? "+" : "−"}${formatted}`;
}

export function primaryToChaos(primaryAmount: number, snapshot: PriceSnapshotLike | null | undefined): number {
  const chaos = snapshot?.units.chaos;
  if (!chaos || chaos <= 0 || !Number.isFinite(primaryAmount)) return 0;
  return primaryAmount / chaos;
}

export function evaluateTab(
  snap: StashTabSnapshot,
  learned: StashStore["learned"],
  priceSnapshot: PriceSnapshotLike | null | undefined,
  minChaos: number,
  showUnnamed = false,
): EvaluatedTabSummary {
  const threshold = Math.max(0, Number.isFinite(minChaos) ? minChaos : 0);
  let totalPrimary = 0;
  let unnamedCount = 0;
  let unreadableCount = 0;
  let coveredCount = 0;
  const rows: EvaluatedStashRow[] = [];

  for (const slot of snap.slots) {
    const name = resolveSlotName(slot, snap.tab, learned, priceSnapshot);
    if (slot.covered) coveredCount++;
    if (slot.unreadable) unreadableCount++;
    const hasQty = (slot.count ?? 0) > 0;
    if (!name && (hasQty || slot.unreadable)) unnamedCount++;
    if (!hasQty && !slot.unreadable) continue;

    const unitPrimary = slotUnitPrimary(name, priceSnapshot);
    const qty = slot.count ?? 0;
    const rowTotal = qty > 0 ? unitPrimary * qty : 0;
    totalPrimary += rowTotal;

    const chaosVal = primaryToChaos(rowTotal, priceSnapshot);
    const hiddenByThreshold = threshold > 0 && !slot.unreadable && name !== null && rowTotal > 0 && chaosVal < threshold;
    rows.push({
      tab: snap.tab,
      key: slot.key,
      name,
      count: slot.count,
      unitPrimary,
      totalPrimary: rowTotal,
      approx: !!slot.approx,
      unreadable: !!slot.unreadable,
      covered: !!slot.covered,
      edited: !!slot.edited,
      hiddenByThreshold,
    });
  }

  rows.sort((a, b) => {
    if (b.totalPrimary !== a.totalPrimary) return b.totalPrimary - a.totalPrimary;
    if (a.unreadable !== b.unreadable) return a.unreadable ? -1 : 1;
    return (b.count ?? 0) - (a.count ?? 0);
  });

  const visibleRows = rows.filter((r) => !r.hiddenByThreshold && (showUnnamed || r.name !== null || r.unreadable));
  const hiddenCount = rows.filter((r) => r.hiddenByThreshold).length;
  return {
    tab: snap.tab,
    scannedAt: snap.scannedAt,
    totalPrimary,
    rows,
    visibleRows,
    hiddenCount,
    unnamedCount,
    unreadableCount,
    coveredCount,
  };
}

export function evaluateAllTabs(
  leagueTabs: Record<string, StashTabSnapshot> | undefined,
  learned: StashStore["learned"],
  priceSnapshot: PriceSnapshotLike | null | undefined,
  minChaos: number,
  showUnnamed = false,
): EvaluatedStashOverview {
  if (!leagueTabs) {
    return { grandTotalPrimary: 0, tabs: [], allRows: [], allVisibleRows: [], allHiddenCount: 0 };
  }
  const tabs = Object.values(leagueTabs)
    .map((snap) => evaluateTab(snap, learned, priceSnapshot, minChaos, showUnnamed))
    .sort((a, b) => (TAB_ORDER_MAP.get(a.tab) ?? 999) - (TAB_ORDER_MAP.get(b.tab) ?? 999));

  const grandTotalPrimary = tabs.reduce((sum, t) => sum + t.totalPrimary, 0);
  const allRows = tabs.flatMap((t) => t.rows).sort((a, b) => b.totalPrimary - a.totalPrimary);
  const allVisibleRows = allRows.filter((r) => !r.hiddenByThreshold && (showUnnamed || r.name !== null || r.unreadable));
  const allHiddenCount = allRows.filter((r) => r.hiddenByThreshold).length;
  return {
    grandTotalPrimary,
    tabs,
    allRows,
    allVisibleRows,
    allHiddenCount,
  };
}

/** Builds click-through on-tab price badges for LabelsView. */
export function buildOnTabBadges(
  result: StashScanResult,
  learned: StashStore["learned"],
  priceSnapshot: PriceSnapshotLike | null | undefined,
  mode: StashBadgeMode,
  minChaos: number,
): StashBadgeLabel[] {
  if (mode === "off" || !result.tab || !priceSnapshot) return [];
  const threshold = Math.max(0, Number.isFinite(minChaos) ? minChaos : 0);
  const entries: { slot: StashSlotRead; amount: number; text: string }[] = [];

  for (const slot of result.slots) {
    if (slot.covered) continue;
    const qty = slot.count ?? 0;
    if (qty <= 0 && !slot.unreadable) continue;
    const name = resolveSlotName(slot, result.tab, learned, priceSnapshot);
    const unit = slotUnitPrimary(name, priceSnapshot);
    if (unit <= 0) continue;

    const amount = mode === "total" ? (qty > 0 ? unit * qty : 0) : unit;
    if (amount <= 0) continue;
    if (threshold > 0 && primaryToChaos(amount, priceSnapshot) < threshold) continue;

    const text = formatCurrencyName(amount, priceSnapshot, true);
    if (!text || text === "—") continue;
    entries.push({ slot, amount, text });
  }

  let bestIdx = -1;
  if (entries.length >= 2) {
    let bestAmount = 0;
    entries.forEach((e, i) => {
      if (e.amount > bestAmount) {
        bestAmount = e.amount;
        bestIdx = i;
      }
    });
  }

  return entries.map((e, i) => ({
    x: e.slot.x,
    y: e.slot.y,
    height: e.slot.size,
    cell: e.slot.size,
    text: e.text,
    best: i === bestIdx,
  }));
}

const RANGE_MS: Record<Exclude<StashHistoryRange, "all">, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};

function appendHistoryPoint(
  league: string,
  priceSnapshot: PriceSnapshotLike | null | undefined,
  now: number,
): boolean {
  if (!priceSnapshot) return false;
  const key = league || "Standard";
  const leagueTabs = stashState.store.leagues[key];
  if (!leagueTabs || Object.keys(leagueTabs).length === 0) return false;

  const overview = evaluateAllTabs(leagueTabs, stashState.store.learned, priceSnapshot, 0, true);
  if (overview.tabs.length === 0) return false;

  if (!stashState.store.history) stashState.store.history = {};
  const list = stashState.store.history[key] ?? [];
  if (overview.grandTotalPrimary <= 0 && list.length === 0) return false;

  const byTab: Record<string, number> = {};
  for (const t of overview.tabs) {
    byTab[t.tab] = t.totalPrimary;
  }
  const nextPoint: StashHistoryPoint = {
    ts: now,
    totalPrimary: overview.grandTotalPrimary,
    byTab,
  };

  const prev = list[list.length - 1];
  if (prev && now >= prev.ts && now - prev.ts <= HISTORY_COALESCE_MS) {
    list[list.length - 1] = nextPoint;
  } else {
    list.push(nextPoint);
    if (list.length > MAX_HISTORY_POINTS) {
      list.splice(0, list.length - MAX_HISTORY_POINTS);
    }
  }
  stashState.store.history[key] = list;
  return true;
}

/**
 * Seeds a single baseline history point for leagues that already have scanned tabs
 * from before history tracking was added, so the user's next scan immediately shows a trend.
 */
export async function ensureHistoryBaseline(
  league: string,
  priceSnapshot: PriceSnapshotLike | null | undefined,
): Promise<boolean> {
  if (!priceSnapshot) return false;
  const key = league || "Standard";
  const leagueTabs = stashState.store.leagues[key];
  if (!leagueTabs || Object.keys(leagueTabs).length === 0) return false;
  const existing = stashState.store.history?.[key];
  if (existing && existing.length > 0) return false;
  const latestTs = Object.values(leagueTabs).reduce((m, s) => Math.max(m, s.scannedAt), 0) || Date.now();
  const recorded = appendHistoryPoint(key, priceSnapshot, latestTs);
  if (recorded) await persistStore();
  return recorded;
}

/** Builds a filtered, tab-scoped value series and summary metrics for charts and sparklines. */
export function getStashHistorySeries(
  historyPoints: StashHistoryPoint[] | undefined,
  tab: string,
  range: StashHistoryRange,
  now = Date.now(),
): StashHistorySummary {
  const empty: StashHistorySummary = { points: [], delta: 0, deltaPct: null, high: 0, low: 0, first: 0, last: 0 };
  if (!historyPoints || historyPoints.length === 0) return empty;

  const mapped: StashSeriesPoint[] = [];
  for (const p of historyPoints) {
    if (tab === "all") {
      mapped.push({ ts: p.ts, value: p.totalPrimary });
    } else if (Object.prototype.hasOwnProperty.call(p.byTab, tab)) {
      mapped.push({ ts: p.ts, value: p.byTab[tab]! });
    }
  }
  if (mapped.length === 0) return empty;

  let points = mapped;
  if (range !== "all") {
    const cutoff = now - RANGE_MS[range];
    const inRange = mapped.filter((p) => p.ts >= cutoff);
    if (inRange.length >= 2) {
      points = inRange;
    } else {
      // Include the last point just before the cutoff as an anchor so change across the boundary is visible.
      const before = mapped.filter((p) => p.ts < cutoff);
      const anchor = before[before.length - 1];
      points = anchor && inRange.length > 0 ? [anchor, ...inRange] : inRange;
    }
  }

  if (points.length === 0) return empty;
  const first = points[0]!.value;
  const last = points[points.length - 1]!.value;
  let high = first;
  let low = first;
  for (const p of points) {
    if (p.value > high) high = p.value;
    if (p.value < low) low = p.value;
  }
  const delta = last - first;
  const deltaPct = first > 0 ? (delta / first) * 100 : null;
  return { points, delta, deltaPct, high, low, first, last };
}

export async function recordStashScan(
  league: string,
  result: StashScanResult,
  now = Date.now(),
  priceSnapshot?: PriceSnapshotLike | null,
): Promise<boolean> {
  if (!result.tab) {
    stashState.lastScanNotice = "No supported specialty stash tab detected on screen.";
    return false;
  }
  const key = league || "Standard";
  const prevTab = stashState.store.leagues[key]?.[result.tab];
  const prevByKey = new Map((prevTab?.slots ?? []).map((s) => [s.key, s]));

  // Keep previous count for covered slots (tooltip over cell) instead of wiping them to null.
  const slots: SavedStashSlot[] = result.slots.map((s) => {
    const prev = prevByKey.get(s.key);
    if (s.covered && prev && prev.count !== null) {
      return {
        key: s.key,
        name: s.name ?? prev.name,
        count: prev.count,
        covered: true,
        approx: prev.approx,
        edited: prev.edited,
        x: s.x,
        y: s.y,
        size: s.size,
      };
    }
    return {
      key: s.key,
      name: s.name,
      count: s.count,
      ...(s.unreadable ? { unreadable: true } : {}),
      ...(s.covered ? { covered: true } : {}),
      ...(s.approx ? { approx: true } : {}),
      x: s.x,
      y: s.y,
      size: s.size,
    };
  });

  if (!stashState.store.leagues[key]) stashState.store.leagues[key] = {};
  const existingHistory = stashState.store.history?.[key];
  if (priceSnapshot && (!existingHistory || existingHistory.length === 0)) {
    const prevTabs = Object.values(stashState.store.leagues[key]);
    if (prevTabs.length > 0) {
      const prevTs = prevTabs.reduce((m, s) => Math.max(m, s.scannedAt), 0);
      if (prevTs > 0 && prevTs < now) {
        appendHistoryPoint(key, priceSnapshot, prevTs);
      }
    }
  }
  stashState.store.leagues[key][result.tab] = {
    tab: result.tab,
    scannedAt: now,
    scale: result.scale,
    stashRightPx: result.stashRightPx,
    slots,
  };
  appendHistoryPoint(key, priceSnapshot, now);
  stashState.lastScanTab = result.tab;
  stashState.lastScanSeq += 1;
  stashState.lastScanNotice = null;
  await persistStore();
  return true;
}

export async function editSlotCount(
  league: string,
  tab: string,
  slotKey: string,
  nextCount: number,
  priceSnapshot?: PriceSnapshotLike | null,
  now = Date.now(),
): Promise<void> {
  const key = league || "Standard";
  const snap = stashState.store.leagues[key]?.[tab];
  if (!snap) return;
  const slot = snap.slots.find((s) => s.key === slotKey);
  if (!slot) return;
  const clean = Math.max(0, Math.round(nextCount));
  slot.count = clean;
  slot.unreadable = false;
  slot.approx = false;
  slot.edited = true;
  appendHistoryPoint(key, priceSnapshot, now);
  await persistStore();
}

export async function clearTabSnapshot(
  league: string,
  tab: string,
  priceSnapshot?: PriceSnapshotLike | null,
  now = Date.now(),
): Promise<void> {
  const key = league || "Standard";
  if (!stashState.store.leagues[key]?.[tab]) return;
  delete stashState.store.leagues[key][tab];
  if (stashState.lastScanTab === tab) stashState.lastScanTab = null;
  if (Object.keys(stashState.store.leagues[key]).length > 0) {
    appendHistoryPoint(key, priceSnapshot, now);
  }
  await persistStore();
}

export async function clearLeagueSnapshots(league: string): Promise<void> {
  const key = league || "Standard";
  const hasLeagues = !!stashState.store.leagues[key];
  const hasHistory = !!stashState.store.history?.[key];
  if (!hasLeagues && !hasHistory) return;
  delete stashState.store.leagues[key];
  if (stashState.store.history) delete stashState.store.history[key];
  stashState.lastScanTab = null;
  await persistStore();
}

export async function clearAllSnapshots(): Promise<void> {
  stashState.store.leagues = {};
  stashState.store.history = {};
  stashState.lastScanTab = null;
  await persistStore();
}

export async function clearLearnedSlots(): Promise<void> {
  stashState.store.learned = {};
  stashState.lastLearnedNote = null;
  await persistStore();
}

/**
 * Self-healing unknown-slot learning: when the player price-checks an item whose cursor
 * lies inside an unnamed slot of the most recently scanned stash tab, remember its name.
 */
export async function tryLearnSlotFromCopy(
  league: string,
  itemName: string,
  cursor?: [number, number],
  priceSnapshot?: PriceSnapshotLike | null,
): Promise<boolean> {
  const cleanName = itemName.trim();
  if (!cursor || !cleanName) return false;
  if (priceSnapshot && slotUnitPrimary(cleanName, priceSnapshot) <= 0) return false;
  const key = league || "Standard";
  const leagueTabs = stashState.store.leagues[key];
  if (!leagueTabs) return false;

  // Prefer the most recently scanned tab first.
  const ordered = Object.values(leagueTabs).sort((a, b) => b.scannedAt - a.scannedAt);
  const latest = ordered[0];
  if (!latest) return false;

  const [cx, cy] = cursor;
  const hit = latest.slots.find((s) => {
    const resolved = resolveSlotName(s, latest.tab, stashState.store.learned, priceSnapshot);
    if (resolved) return false;
    return cx >= s.x && cx <= s.x + s.size && cy >= s.y && cy <= s.y + s.size;
  });
  if (!hit) return false;

  if (!stashState.store.learned[latest.tab]) stashState.store.learned[latest.tab] = {};
  stashState.store.learned[latest.tab][hit.key] = cleanName;
  stashState.lastLearnedNote = `Named slot in ${stashTabLabel(latest.tab)}: ${cleanName}`;
  await persistStore();
  return true;
}

export function scannedTabCount(league: string): number {
  const key = league || "Standard";
  return Object.keys(stashState.store.leagues[key] ?? {}).length;
}
