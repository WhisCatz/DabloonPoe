<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import { roleOf, tierClass } from "../glass";
import { readable } from "../readable-color";
// Price check in the overlay: the item as rows to tick (defences or DPS, totals, implicits,
// prefixes, suffixes), each with its lowest value, pre-ticked by tier. The cheapest listings are
// searched on the trade site (addresses GGG doesn't document), without a login unless Travel to hideout is on; one click opens the same search in
// the browser.
import { latestSearch } from "../item/latest-search";
import { instantBuyoutFromSearch } from "../item/listing-sale-type";
import { withPriceCurrency, filterListingCurrencies, SEARCH_PRICE_CURRENCIES, fetchBoundedBatches, hasListingPrice } from "../item/listing-currency-filter";
import { collapseSameSellerListings, isOwnAccount, toListing, trimToCollapsedLimit, type Listing } from "../item/trade-listing";
import TradeListings from "./TradeListings.vue";
import PricingGuide from "./PricingGuide.vue";
import { gradeColourOf, isPremiumMod, itemGrades, itemVerdict, listingScore, modTypes, ruleFor, ruleKey, type ItemRules } from "../item/item-rules";
import { rankInfo, rankMeetsCutoff, rankOfRule, synergyAdjust, type AutoTickRank, type StatRank } from "../item/stat-ranking";
import { statKey } from "../item/stat-key";
import { tiersTooltip } from "../item/tiers-tooltip";
import { currentModTiers } from "../item/possible-mods";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { modData } from "../mod-data";
import { t } from "../i18n";
import { LEAGUE_UNKNOWN } from "../league";
import { affixSlots, isSimpleCopy, type ParsedItem } from "../item/parser";
import {
  DEFAULT_TRADE_OPTIONS,
  DEFAULT_UPGRADE_MIN_PERCENT,
  GEM_STATES,
  ITEM_STATES,
  presetPicks,
  SALE_TYPES,
  UNKNOWN_BASE,
  canAutoTickTotal,
  flexibleModRows,
  scaleUpgradePicks,
  tradeQuery,
  tradeRows,
  tradeUrl,
  upgradeSearch,
  upgradeTradeOptions,
  type Picks,
  type Preset,
  type RowGroup,
  type TradeOptions,
  type TradeRow,
  startItemLevel,
  startQuality,
  startRarity,
  startSameBase,
  startStates,
  type ItemStates,
  type SearchRarity,
} from "../item/trade";
import { debugLog } from "../debug";
import { currencyIcon, currencyName, errorText } from "../item/listing";
import { estimateBallpark, formatUniqueNinjaEstimate, primaryItemMetric, primaryListingMetric, relaxPicks, tradeSearchCache } from "../item/ballpark";
import { compareExchangePairs, formatExchangeRate } from "../item/exchange-pairs";
import { prices, uniqueNinjaUrl, uniqueQuote, uniquesByBase } from "../prices";
import { poe2WikiUrl } from "../item/wiki";
import CoreModeSwitch, { type CoreMode } from "./CoreModeSwitch.vue";

const props = defineProps<{
  item: ParsedItem;
  options?: Partial<TradeOptions>;
  league: string;
  /** Item check rules with points: each listing gets its gear score. */
  rules?: ItemRules;
  /** The item check's rules (its tier marks), for the title bar or border colour. */
  gradeRules?: ItemRules;
  /** The gear score verdicts, for this item's own score (undefined: the score is off). */
  ownLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** Verdicts the listings are coloured by (undefined: not coloured). */
  scoreLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** Whether the Comparison tab is available for this item. */
  canCompare?: boolean;
  /** Number of saved gear items, shown as a badge on the Gear tab. */
  gearCount?: number;
  /** Number of scanned stash tabs, shown as a badge on the Stash tab. */
  stashCount?: number;
}>();
const emit = defineEmits<{
  layout: [];
  switchMode: [mode: CoreMode];
  frame: [colours: { grade?: string; score?: string } | null];
  openOption: [search: string];
}>();

// This item's own gear score and verdict, and its colours for the title bar or border, as in the
// item view.
const ownScore = computed(() => (props.ownLevels && props.gradeRules ? itemVerdict(props.item, modData, props.gradeRules, props.ownLevels) : undefined));
const ownGrade = computed(() => (props.gradeRules ? gradeColourOf(itemGrades(props.item, modData, props.gradeRules)) : undefined));
watch(
  () => ({ grade: ownGrade.value, score: ownScore.value?.verdict?.color }),
  (colours) => emit("frame", colours),
  { immediate: true, deep: true },
);
onUnmounted(() => emit("frame", null));

const opts = computed<TradeOptions>(() => ({ ...DEFAULT_TRADE_OPTIONS, ...props.options }));
const hasSession = computed(() => Boolean(opts.value.poesessid?.trim()));
const found = computed(() => tradeRows(props.item, modData));
const sameBase = ref(opts.value.sameBase);
/** Only items needing at most this item's character level (levelling gear). */
const maxRequiredLevel = ref(false);
const useItemLevel = ref(false);
const itemLevelInput = ref(String(props.item.itemLevel ?? ""));
const minimumItemLevel = computed(() => {
  const n = Number(itemLevelInput.value);
  return useItemLevel.value && Number.isInteger(n) && n >= 1 && n <= 100 ? n : undefined;
});
const useQuality = ref(false);
const qualityInput = ref(String(props.item.quality ?? ""));
const minimumQuality = computed(() => {
  const n = Number(qualityInput.value);
  return useQuality.value && !props.item.qualityType && Number.isInteger(n) && n >= 1 && n <= 100 ? n : undefined;
});
/** The level searched: the item's at first, changed by the user. */
const levelLimit = ref(props.item.requiredLevel ?? 1);
function setLevelLimit(text: string) {
  const n = Math.round(Number(text));
  if (Number.isFinite(n) && n >= 1) levelLimit.value = Math.min(n, 100);
  maxRequiredLevel.value = true;
}
/** The rarity searched: as the options say at first ("any": every rarity but unique). */
const rarity = ref<SearchRarity>(startRarity(props.item, opts.value.rarityFilter));
/** Corrupted, Mirrored, Sanctified, Fractured: with or without at first, changed by the user. */
const states = ref<ItemStates>(startStates());
const preset = ref<Preset>("similar");
const picks = ref<Picks>({});

/** Mod index (`m0`, `m1`…) of a prefix/suffix row when it comes from a single item modifier. */
const modIndexOf = (r: TradeRow): number | undefined => {
  const keys = r.sourceKeys ?? [r.key];
  for (const k of keys) {
    const m = /^m(\d+)l/.exec(k);
    if (m) return Number(m[1]);
  }
  return undefined;
};

/** Mod indices that were split across 2+ rows in the same group (hybrid modifiers). */
const hybridModIds = computed(() => {
  const counts = new Map<number, number>();
  for (const r of found.value.rows) {
    if (r.group !== "prefix" && r.group !== "suffix") continue;
    const idx = modIndexOf(r);
    if (idx !== undefined) counts.set(idx, (counts.get(idx) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, n]) => n >= 2).map(([idx]) => idx));
});

const isHybridRow = (r: TradeRow) => {
  const idx = modIndexOf(r);
  return idx !== undefined && hybridModIds.value.has(idx);
};

/** Visual connector position for consecutive rows belonging to the same hybrid modifier. */
const hybridPos = (rows: TradeRow[], i: number): "top" | "mid" | "bot" | undefined => {
  const r = rows[i];
  const idx = modIndexOf(r);
  if (idx === undefined || !hybridModIds.value.has(idx)) return undefined;
  const prevSame = i > 0 && modIndexOf(rows[i - 1]) === idx;
  const nextSame = i + 1 < rows.length && modIndexOf(rows[i + 1]) === idx;
  if (!prevSame && nextSame) return "top";
  if (prevSame && nextSame) return "mid";
  if (prevSame && !nextSame) return "bot";
  return undefined;
};

/** Active build profile rules used for stat rank badges (S+/S/A/B/C) and auto-ticking. */
const activeRules = computed(() => props.rules ?? props.gradeRules);
const rowRankMeta = computed(() => {
  const ranks = new Map<string, StatRank>();
  const reasons = new Map<string, string>();
  const rules = activeRules.value;
  if (!rules || !rules.rules.length) return { ranks, reasons };
  const types = modTypes(props.item, modData);
  const modRankByIdx = new Map<number, StatRank>();
  props.item.mods.forEach((_mod, i) => {
    const type = types[i];
    const rk = type ? rankOfRule(ruleFor(rules, type, props.item.itemClass)) : undefined;
    if (rk) modRankByIdx.set(i, rk);
  });
  const allStatKeys = found.value.rows
    .filter((r) => r.group !== "waystone" && r.group !== "weapon" && r.group !== "defence" && r.group !== "total" && r.group !== "socket")
    .map((r) => ruleKey(r.label));
  for (const r of found.value.rows) {
    if (r.group === "waystone" || r.group === "weapon" || r.group === "defence" || r.group === "total" || r.group === "socket") continue;
    const key = ruleKey(r.label);
    const ownRuleRank = rankOfRule(ruleFor(rules, key, props.item.itemClass));
    const idx = modIndexOf(r);
    // On a split hybrid mod (e.g. % Phys / Accuracy), don't copy the hybrid's high rank onto an unranked secondary line that isn't part of any total.
    let rk: StatRank | undefined;
    if (idx !== undefined && hybridModIds.value.has(idx)) {
      if (ownRuleRank) rk = ownRuleRank;
      else if (r.partOf?.length) rk = modRankByIdx.get(idx);
    } else {
      if (idx !== undefined && modRankByIdx.has(idx)) rk = modRankByIdx.get(idx);
      rk ??= ownRuleRank;
    }
    if (rk) {
      const adj = synergyAdjust(key, props.item.itemClass, rk, allStatKeys);
      ranks.set(r.key, adj.rank);
      if (adj.reason) reasons.set(r.key, adj.reason);
    }
  }
  return { ranks, reasons };
});
const rowRanks = computed(() => rowRankMeta.value.ranks);

const premiumKeys = computed(() => {
  const out = new Set<string>();
  const rules = activeRules.value;
  if (!rules || !rules.rules.length) return out;
  const types = modTypes(props.item, modData);
  const premiumModIdx = new Set<number>();
  props.item.mods.forEach((mod, i) => {
    const type = types[i];
    if (type && isPremiumMod(ruleFor(rules, type, props.item.itemClass), mod.tier)) premiumModIdx.add(i);
  });
  for (const r of found.value.rows) {
    if (r.group === "waystone" || r.group === "weapon" || r.group === "defence" || r.group === "total" || r.group === "socket") continue;
    const rk = rowRanks.value.get(r.key);
    if (rk === "S+" || rk === "S") {
      out.add(r.key);
      continue;
    }
    // If synergy demoted this row out of S+/S, don't keep highlighting it as premium.
    if (rowRankMeta.value.reasons.has(r.key)) continue;
    const idx = modIndexOf(r);
    if (idx !== undefined && hybridModIds.value.has(idx)) continue;
    const keys = r.sourceKeys ?? [r.key];
    const byIndex = keys.some((k) => {
      const m = /^m(\d+)l/.exec(k);
      return m ? premiumModIdx.has(Number(m[1])) : false;
    });
    if (byIndex || isPremiumMod(ruleFor(rules, ruleKey(r.label), props.item.itemClass), r.tier)) out.add(r.key);
  }
  return out;
});

const rowRank = (key: string): StatRank | undefined => {
  const rk = rowRanks.value.get(key);
  return rk && rk !== "ignore" ? rk : undefined;
};

/** Parent total/DPS/defence keys covering this row (or any sibling line of the same hybrid mod). */
const coveringTotals = (r: TradeRow, currentPicks: Picks): string[] => {
  const direct = (r.partOf ?? []).filter((k) => currentPicks[k]?.checked);
  if (direct.length) return direct;
  const idx = modIndexOf(r);
  if (idx === undefined || !hybridModIds.value.has(idx)) return [];
  const viaSibling = new Set<string>();
  for (const other of found.value.rows) {
    if (other.key !== r.key && modIndexOf(other) === idx) {
      for (const k of other.partOf ?? []) if (currentPicks[k]?.checked) viaSibling.add(k);
    }
  }
  return [...viaSibling];
};

const coveredByLabels = (r: TradeRow): string[] => {
  if (picks.value[r.key]?.checked) return [];
  return coveringTotals(r, picks.value)
    .map((k) => found.value.rows.find((row) => row.key === k)?.label)
    .filter((l): l is string => !!l);
};
const rowRankTitle = (r: TradeRow, rk: StatRank) => {
  const info = rankInfo(rk);
  const covered = coveredByLabels(r);
  const synergy = rowRankMeta.value.reasons.get(r.key);
  if (covered.length && synergy) {
    return `${info.label} — ${synergy}\nAlready covered by ticked ${covered.join(", ")}`;
  }
  if (covered.length) {
    return `${info.label} — Already covered by ticked ${covered.join(", ")} (no need to tick individually)`;
  }
  if (synergy) {
    return `${info.label} — ${synergy}`;
  }
  return `${info.label} — ${info.description}`;
};

/** Normalized stat keys of the user's item, passed to TradeListings to highlight comparable stats. */
const itemStatKeys = computed(() => {
  const bare = (l: string) =>
    l
      .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
      .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|corrupted|augmented)\)$/i, "");
  const all = [
    ...props.item.mods.flatMap((m) => m.lines),
    ...props.item.enchants,
    ...(props.item.corruptedEnchants ?? []),
    ...props.item.runes,
  ];
  return [...new Set(all.map((l) => statKey(bare(l))))];
});

/** Collapsible groups: Waystone stats, Modifiers, Prefixes, Suffixes & Granted skills start open; others start open whenever any stat inside is checked. */
const COLLAPSIBLE_GROUPS: readonly RowGroup[] = ["waystone", "weapon", "defence", "total", "socket", "rune", "enchant", "implicit", "prefix", "suffix", "unique", "skill"];
const groupOpen = ref<Record<string, boolean>>({});
const isCollapsible = (id: RowGroup) => COLLAPSIBLE_GROUPS.includes(id);
const isGroupOpen = (id: RowGroup) => !isCollapsible(id) || !!groupOpen.value[id];
function syncGroupOpen() {
  const next: Record<string, boolean> = {};
  for (const id of COLLAPSIBLE_GROUPS) {
    next[id] = id === "waystone" || id === "prefix" || id === "suffix" || id === "unique" || id === "skill" || found.value.rows.some((r) => r.group === id && picks.value[r.key]?.checked);
  }
  groupOpen.value = next;
}
function toggleGroup(id: RowGroup) {
  groupOpen.value[id] = !groupOpen.value[id];
  nextTick(() => emit("layout"));
}
const groupCheckedCount = (rows: TradeRow[]) => rows.filter((r) => picks.value[r.key]?.checked).length;
const flexibleMin = ref<number | null>(null);
const showSecondary = ref(false);

function apply(p: Preset) {
  preset.value = p;
  const next = presetPicks(found.value, p, { ...opts.value, sameBase: sameBase.value });
  const cutoff: AutoTickRank = opts.value.autoTickPremium === false ? "off" : (opts.value.autoTickRank ?? "A");
  if (p === "similar" && cutoff !== "off" && opts.value.startTicks !== "none" && found.value.category !== "map.waystone") {
    // Prefer ticking combined total rows when their mods meet the rank cutoff (custom weighted totals require POESESSID).
    for (const r of found.value.rows) {
      if (!canAutoTickTotal(r, hasSession.value)) continue;
      if (r.parts!.some((pk) => rankMeetsCutoff(rowRanks.value.get(pk), cutoff)) && next[r.key]) {
        next[r.key] = { ...next[r.key], checked: true };
      }
    }
    for (const r of found.value.rows) {
      const rk = rowRanks.value.get(r.key);
      if (!rankMeetsCutoff(rk, cutoff)) continue;
      // Avoid double-filtering individual lines (or hybrid siblings) already covered by a ticked Total / DPS / Defence row.
      if (coveringTotals(r, next).length > 0) continue;
      if (next[r.key]) next[r.key] = { ...next[r.key], checked: true };
    }
  }
  picks.value = next;
  flexibleMin.value = null;
  syncGroupOpen();
}
// A new item: back to the options' defaults.
watch(
  found,
  () => {
    sameBase.value = startSameBase(found.value, opts.value.sameBase);
    maxRequiredLevel.value = false;
    useItemLevel.value = startItemLevel(props.item, opts.value.startTicks) !== undefined;
    itemLevelInput.value = String(props.item.itemLevel ?? "");
    useQuality.value = startQuality(props.item, found.value, opts.value.startTicks) !== undefined;
    qualityInput.value = String(props.item.quality ?? "");
    rarity.value = startRarity(props.item, opts.value.rarityFilter);
    states.value = startStates();
    levelLimit.value = props.item.requiredLevel ?? 1;
    showSecondary.value = false;
    apply("similar");
  },
  { immediate: true },
);
// Height changes only when a row is ticked or unticked (its slider shows): not on each value typed or slid.
watch(
  () => Object.entries(picks.value).filter(([, p]) => p.checked).map(([k]) => k).join(),
  () => nextTick(() => emit("layout")),
);

const GROUPS: { id: RowGroup; title: string }[] = [
  { id: "waystone", title: "Waystone" },
  { id: "weapon", title: "Weapon" },
  { id: "defence", title: "Defences" },
  { id: "total", title: "Pseudo" },
  { id: "socket", title: "Sockets" },
  { id: "rune", title: "Augments" },
  { id: "enchant", title: "Enchants" },
  { id: "implicit", title: "Implicits" },
  { id: "prefix", title: "Prefixes" },
  { id: "suffix", title: "Suffixes" },
  { id: "unique", title: "Unique" },
  { id: "skill", title: "Skills" },
];
const groups = computed(() =>
  GROUPS.map((g) => ({
    ...g,
    rows: found.value.rows.filter((r) => r.group === g.id && !(r.target.kind === "map" && r.target.id === "map_tier" && sameBase.value)),
  })).filter((g) => g.rows.length),
);
/** Sockets promoted inline under Item Level; Total Augment Sockets lives in Filters & Currency. */
const socketRow = computed(() => found.value.rows.find((r) => r.key === "s-rune_sockets"));
const totalSocketRow = computed(() => found.value.rows.find((r) => r.key === "s-total_augment_sockets"));
/** Secondary umbrella groups hidden by default when unticked (Pseudo, Prefixes, Suffixes, Augments & Granted skills stay always visible). */
const SECONDARY_GROUPS = new Set<RowGroup>(["implicit", "enchant"]);
const secondaryGroups = computed(() => groups.value.filter((g) => SECONDARY_GROUPS.has(g.id)));
const hiddenSecondaryGroups = computed(() =>
  showSecondary.value ? [] : secondaryGroups.value.filter((g) => groupCheckedCount(g.rows) === 0),
);
const visibleGroups = computed(() =>
  groups.value.filter((g) => {
    if (g.id === "socket" && socketRow.value) return false;
    if (!showSecondary.value && SECONDARY_GROUPS.has(g.id) && groupCheckedCount(g.rows) === 0) return false;
    return true;
  }),
);
/** Compact prefix/suffix occupancy pill for Magic & Rare items with advanced copy headers. */
const affixSummary = computed(() => {
  const item = props.item;
  if (isSimpleCopy(item) || item.unidentified || item.gem || found.value.category === "map.waystone" || (item.rarity !== "Magic" && item.rarity !== "Rare")) {
    return null;
  }
  const slots = affixSlots(item);
  if (slots.prefixes.max === 0 && slots.suffixes.max === 0) return null;
  const openP = Math.max(0, slots.prefixes.max - slots.prefixes.used);
  const openS = Math.max(0, slots.suffixes.max - slots.suffixes.used);
  const open = openP + openS;
  const detail = [
    `${slots.prefixes.used}/${slots.prefixes.max} prefixes`,
    `${slots.suffixes.used}/${slots.suffixes.max} suffixes`,
    open > 0 ? `${open} open` : "full",
  ].join(" · ");
  return {
    open,
    text: open > 0 ? `${slots.prefixes.used}P/${slots.suffixes.used}S · ${open} open` : `${slots.prefixes.used}P/${slots.suffixes.used}S`,
    title: detail,
  };
});
/** Secondary filters (Corrupted/Mirrored/etc., Req Level, Payment currency): collapsed by default. */
const filtersOpen = ref(false);
const activeSecondaryCount = computed(() => {
  let n = 0;
  for (const s of props.item.gem ? GEM_STATES : ITEM_STATES) if (states.value[s.id] !== "any") n++;
  if (totalSocketRow.value && picks.value[totalSocketRow.value.key]?.checked) n++;
  if (maxRequiredLevel.value) n++;
  if (priceCurrency.value) n++;
  if (excludedCurrencies.value.length) n++;
  return n;
});

/** A modifier's tier; for a total, a defence or a DPS, the tiers of the modifiers in it (best first). */
function tiersOf(r: TradeRow): number[] {
  if (r.tier) return [r.tier];
  const tiers = (r.parts ?? []).map((k) => found.value.rows.find((x) => x.key === k)?.tier).filter((t): t is number => !!t);
  return [...new Set(tiers)].sort((a, b) => a - b);
}

const labelOf = (r: TradeRow) => found.value.rows.find((x) => x.key === r.key)?.label ?? r.key;
/** "counted in Evasion Rating", for a modifier searched through a total or a defence. */
const countedIn = (r: TradeRow) =>
  r.partOf?.length ? t("Counted in {totals}", { totals: r.partOf.map((k) => t(labelOf({ key: k } as TradeRow))).join(", ") }) : "";
/** Every tier of each of the item's modifiers (as in the item view), for the rows' hover text. */
const modTiers = computed(() => currentModTiers(props.item, modData));
/** A modifier row's hover text: what it's counted in, then every tier of its family. */
const needsSession = (r: TradeRow) =>
  !hasSession.value && r.target.kind === "stat" && Boolean(r.target.alwaysWeight);

function untickedReason(r: TradeRow): string {
  if (picks.value[r.key]?.checked) return "";
  if (needsSession(r)) {
    return t("Not auto-ticked: weighted sum requires POESESSID for accurate combined elemental searches (add POESESSID in Settings → Price check).");
  }
  if (isComputed(r)) return "";
  if (r.group === "skill") return t("Not auto-ticked: granted skill (tick to filter by this skill and minimum level).");
  if (coveredByLabels(r).length > 0) return "";
  const synergy = rowRankMeta.value.reasons.get(r.key);
  if (synergy) return `Not auto-ticked: ${synergy}`;
  const rk = rowRank(r.key);
  if (!rk) return t("Not auto-ticked: unranked / low-impact stat (default C-tier in your active profile). Tick manually to include it.");
  if (rk === "ignore") return t("Not auto-ticked: marked Ignore in your active build profile.");
  const cutoff: AutoTickRank = opts.value.autoTickPremium === false ? "off" : (opts.value.autoTickRank ?? "A");
  if (cutoff !== "off" && !rankMeetsCutoff(rk, cutoff)) {
    return t("Not auto-ticked: ranked {rank} (below your {cutoff} auto-tick cutoff).", { rank: rk, cutoff });
  }
  return "";
}

function rowTitle(r: TradeRow): string {
  const m = /^m(\d+)l/.exec(r.key);
  const index = m ? Number(m[1]) : -1;
  const tiers = index >= 0 ? tiersTooltip(props.item, modTiers.value[index], props.item.mods[index]?.tier) : "";
  const q20 =
    r.note === "Q20"
      ? t("Searched at 20% quality, as the trade site counts it ({now} at current quality).", {
          now: Math.round((r.now ?? 0) * 10) / 10,
        })
      : "";
  return [q20, untickedReason(r), countedIn(r), tiers].filter(Boolean).join("\n\n");
}

/** A total or a defence shows its value; a modifier line already has it. */
const isComputed = (r: TradeRow) => r.group === "waystone" || r.group === "weapon" || r.group === "defence" || r.group === "total" || r.group === "socket";
const shownValue = (r: TradeRow) => (Number.isInteger(r.value) ? r.value : r.value.toFixed(1));
const step = (r: TradeRow) =>
  r.group === "socket" ||
  r.group === "waystone" ||
  r.group === "skill" ||
  r.key === "t-pseudo_number_of_empty_prefix_mods" ||
  r.key === "t-pseudo_number_of_empty_suffix_mods"
    ? 1
    : Math.abs(r.value) < 10
      ? 0.1
      : 1;

function toggle(r: TradeRow) {
  const p = picks.value[r.key];
  picks.value[r.key] = { ...p, checked: !p.checked };
}
/** Toggles searching a fractured/desecrated/crafted mod as its specific origin vs any explicit. */
function toggleOrigin(r: TradeRow) {
  const p = picks.value[r.key];
  picks.value[r.key] = { ...p, checked: true, useOrigin: !p?.useOrigin };
}
/** The lowest or highest value searched (empty: no bound). Typing one ticks the row. */
function setBound(r: TradeRow, bound: "min" | "max", raw: string) {
  const n = raw.trim() === "" ? undefined : Number(raw.replace(",", "."));
  picks.value[r.key] = { ...picks.value[r.key], [bound]: Number.isFinite(n) ? n : undefined, checked: true };
}

/** Ticks or unticks every row at once, values kept. */
function tickAll(on: boolean) {
  const next: Picks = {};
  for (const r of found.value.rows) next[r.key] = { ...picks.value[r.key], checked: on };
  picks.value = next;
  if (on) syncGroupOpen();
}

const checkedCount = computed(() => found.value.rows.filter((r) => picks.value[r.key]?.checked).length);
const saleLabel = computed(() => t(SALE_TYPES.find((s) => s.id === opts.value.saleType)?.label ?? ""));
const priceCurrency=ref("");
const excludedCurrencies=ref<string[]>([]);
/** The list of currencies to hide, unfolded. */
const excluding = ref(false);
function toggleExclusions() {
  excluding.value = !excluding.value;
  nextTick(() => emit("layout"));
}
const exclusionChoices=["chance","regal","alch","aug","transmute","vaal","chaos","exalted","divine"];

const pinnedFlexKeys = computed(() => {
  const sPlus = new Set([...rowRanks.value.entries()].filter(([, rk]) => rk === "S+").map(([k]) => k));
  for (const r of found.value.rows) {
    if (r.group === "total" && r.parts?.some((pk) => sPlus.has(pk))) sPlus.add(r.key);
  }
  return sPlus;
});
const flexRows = computed(() => (found.value.unique ? [] : flexibleModRows(found.value, picks.value, pinnedFlexKeys.value)));
const suggestedFlexMin = computed(() => (flexRows.value.length >= 5 ? Math.max(3, flexRows.value.length - 2) : Math.max(2, flexRows.value.length - 1)));
const nextFlexMin = computed(() => (flexibleMin.value === null ? suggestedFlexMin.value : Math.max(2, flexibleMin.value - 1)));
const canSuggestFlexible = computed(() => flexRows.value.length >= 3 && (flexibleMin.value === null || flexibleMin.value > 2));
const activeFlexibleMods = computed(() =>
  flexibleMin.value !== null && flexRows.value.length >= 2 && flexibleMin.value < flexRows.value.length
    ? { min: flexibleMin.value, pinnedKeys: [...pinnedFlexKeys.value] }
    : undefined,
);
watch(
  () => flexRows.value.length,
  (len) => {
    if (flexibleMin.value !== null && (len < 2 || flexibleMin.value >= len)) flexibleMin.value = null;
  },
);
function applyFlexible() {
  if (!canSuggestFlexible.value) return;
  flexibleMin.value = nextFlexMin.value;
  searchPrices();
}
function clearFlexible() {
  flexibleMin.value = null;
  searchPrices();
}

const currentQuery = (forSite = false) =>
  withPriceCurrency(tradeQuery(found.value, picks.value, { ...opts.value, sameBase: sameBase.value, rarity: rarity.value, states: states.value, minItemLevel: minimumItemLevel.value, minQuality: minimumQuality.value, maxRequiredLevel: maxRequiredLevel.value ? levelLimit.value : undefined, flexibleMods: activeFlexibleMods.value }, props.item, forSite), priceCurrency.value);

defineExpose({ search });
/** An item whose base and kind are unknown, or no league yet: says so, and no search is sent. */
function refused(): boolean {
  if (found.value.searchable && props.league) return false;
  priceError.value = t(found.value.searchable ? LEAGUE_UNKNOWN : UNKNOWN_BASE);
  nextTick(() => emit("layout"));
  return true;
}
/** Opens the search on the trade site, in the browser (uses Weighted Sum for combined elemental rows). */
async function search() {
  if (refused()) return;
  const query = currentQuery(true);
  debugLog(`price check search in ${props.league}: ${JSON.stringify(query)}`);
  await openUrl(tradeUrl(query, props.league));
}

// Prices: the same search, sent from the app to the trade site, cheapest first.
type SearchResults = { id: string; total: number; ids: string[]; fetched: number; listings: Listing[]; query: string; currency: string; exclusions:string[]; currencyHidden:number; unpriced:number };
const results = ref<SearchResults | null>(null);
const loading = ref(false);
const priceError = ref("");
/** Live trade API rate-limit status from trade.rs (covers both Search and Fetch buckets). */
type RateLimitStatus = { used: number; max: number; periodSecs: number; blockedSecs: number; bucket: string; source: string; windowWarning?: string | null };
const rateLimit = ref<RateLimitStatus | null>(null);
const refreshRateLimit = () => {
  invoke<RateLimitStatus>("trade_rate_limit").then((s) => (rateLimit.value = s)).catch(() => {});
};
function formatRateWindow(secs: number): string {
  if (secs >= 3600) return secs % 3600 === 0 ? `${secs / 3600}h` : `${(secs / 3600).toFixed(1)}h`;
  if (secs >= 60 && secs % 60 === 0) return `${secs / 60}m`;
  return `${secs}s`;
}
let rateTimer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  refreshRateLimit();
  rateTimer = setInterval(() => {
    if (rateLimit.value && rateLimit.value.blockedSecs > 0) {
      const next = rateLimit.value.blockedSecs - 1;
      rateLimit.value = { ...rateLimit.value, blockedSecs: next };
      if (next === 0) refreshRateLimit();
    }
  }, 1000);
});
onUnmounted(() => {
  if (rateTimer !== undefined) clearInterval(rateTimer);
});

/** Cached poe.ninja estimate for Unique items (0 GGG trade API calls). */
const uniqueNinja = computed(() => {
  if (!found.value.unique || !props.item.name) return null;
  const q = uniqueQuote(props.item.name, props.league);
  return formatUniqueNinjaEstimate(q, prices.snapshot, !!props.item.corrupted);
});
const uniqueNinjaLink = computed(() => (found.value.unique && props.item.name ? uniqueNinjaUrl(props.item.name) : undefined));
/** Candidate unique outcomes for an unidentified Unique, priced via cached poe.ninja overviews. */
const unidentifiedCandidates = computed(() => {
  if (!found.value.unique || !props.item.unidentified || !found.value.base) return [];
  return uniquesByBase(found.value.base, props.league)
    .map(({ name, quote }) => {
      const est = formatUniqueNinjaEstimate(quote, prices.snapshot, !!props.item.corrupted);
      return est ? { name, value: est.value, trendChange: est.trendChange, link: uniqueNinjaUrl(name) } : null;
    })
    .filter((x): x is { name: string; value: string; trendChange: number | undefined; link: string | undefined } => !!x);
});

/** Configurable relax step in percent (default 5 = -5%). */
const relaxStep = computed(() => Math.min(50, Math.max(1, opts.value.relaxStep ?? 10)));
/** Local statistical estimate (Estimated Value, Range, Reliability) from live listings + poe.ninja rates, weighted by Gear Score when available. */
const ballpark = computed(() => {
  const res = results.value;
  if (!res?.listings.length) return null;
  const rules = props.rules;
  const ownModTiers: Record<string, number> = {};
  for (const mod of props.item.mods) {
    if ((mod.kind !== "prefix" && mod.kind !== "suffix") || !mod.tier) continue;
    const key = ruleKey(mod.lines.join("\n"));
    if (ownModTiers[key] === undefined || mod.tier < ownModTiers[key]!) ownModTiers[key] = mod.tier;
  }
  const ownMetric = primaryItemMetric(props.item);
  const listingMetrics = ownMetric !== undefined ? res.listings.map((l) => primaryListingMetric(l.item)) : undefined;
  const scoreCtx =
    ownScore.value && rules
      ? {
          ownScore: ownScore.value.total,
          listingScores: res.listings.map((l) => (l.item ? listingScore(l.item.sections, props.item.itemClass, rules) : undefined)),
          ...(ownMetric !== undefined ? { ownMetric, listingMetrics } : {}),
          ownModTiers,
          ownAccount: opts.value.account,
        }
      : ownMetric !== undefined || opts.value.account
        ? {
            ...(ownMetric !== undefined ? { ownMetric, listingMetrics } : {}),
            ...(opts.value.account ? { ownAccount: opts.value.account } : {}),
          }
        : undefined;
  return estimateBallpark(res.listings, prices.snapshot, res.total, scoreCtx);
});
/** Count of fetched listings from other accounts (excluding the user's configured account). */
const otherSellerCount = computed(() => {
  const res = results.value;
  if (!res?.listings.length) return 0;
  const own = opts.value.account?.trim();
  return own ? res.listings.filter((l) => !isOwnAccount(l.account, own)).length : res.listings.length;
});
/** True when listings exist, but every one of them belongs to the user's own account. */
const onlyOwnListings = computed(() => !!results.value?.listings.length && otherSellerCount.value === 0);
/** Lowers every ticked numeric minimum by relaxStep% and re-searches to find comparable listings. */
function relax() {
  picks.value = relaxPicks(found.value, picks.value, relaxStep.value);
  searchPrices();
}
/** The ticks changed since the prices were searched. */
const stale = computed(() => !!results.value && (results.value.query !== JSON.stringify(currentQuery()) || JSON.stringify(results.value.exclusions)!==JSON.stringify(excludedCurrencies.value)));

/** The currency choices changed since then: the line under them says what to press. */
const currencyStale = computed(() => !!results.value && (results.value.currency !== priceCurrency.value || results.value.exclusions.join() !== excludedCurrencies.value.join()));

let fetchingFor: SearchResults | null = null;
async function fetchMore() {
  const r = results.value;
  if (!r || fetchingFor === r) return;
  const next = r.ids.slice(r.fetched, r.fetched + 10);
  if (!next.length) return;
  fetchingFor = r;
  loading.value = true;
  try {
    const raw = await invoke<any[]>("trade_fetch", { searchId: r.id, ids: next });
    // Another item's search started meanwhile: this reply is no longer wanted.
    if (results.value !== r) return;
    r.fetched += next.length;
    const candidates = raw.filter(Boolean);
    r.unpriced+=candidates.filter(x=>!hasListingPrice(x)).length;
    const filtered=filterListingCurrencies(candidates.filter(hasListingPrice),r.exclusions,x=>x.listing.price.currency);
    r.currencyHidden+=filtered.hidden;
    r.listings.push(
      // The immutable context of this result set, not message presence or live settings.
      ...filtered.kept.map((x) => toListing(x, instantBuyoutFromSearch(r.query))),
    );
  } catch (e) {
    if (results.value === r) priceError.value = errorText(e);
  } finally {
    if (fetchingFor === r) fetchingFor = null;
    if (results.value === r) loading.value = false;
    refreshRateLimit();
    nextTick(() => emit("layout"));
  }
}

/** Counts the searches: a newer one (another item) makes the replies of older ones obsolete. */
const runSearch = latestSearch();
async function searchPrices(force = false) {
  if (refused()) return;
  const query = currentQuery();
  const queryJson = JSON.stringify(query);
  const currency = priceCurrency.value;
  const exclusions = [...excludedCurrencies.value];
  const cacheKey = `${props.league}|${queryJson}|${exclusions.join(",")}`;
  if (!force) {
    const cached = tradeSearchCache.get(cacheKey) as SearchResults | undefined;
    if (cached) {
      priceError.value = "";
      loading.value = false;
      results.value = { ...cached, listings: [...cached.listings] };
      refreshRateLimit();
      return;
    }
  }
  await runSearch(
    () => invoke<{ id: string; total: number; result: string[] }>("trade_search", { league: props.league, query }),
    async (r) => {
      results.value = { id: r.id, total: r.total, ids: r.result ?? [], fetched: 0, listings: [], query: queryJson, currency, exclusions, currencyHidden: 0, unpriced: 0 };
      const res = results.value;
      const wanted = opts.value.listings === 20 ? 20 : 10;
      const minDistinct = Math.min(wanted, 7);
      await fetchBoundedBatches(
        () =>
          results.value === res &&
          (res.listings.length < wanted || collapseSameSellerListings(res.listings).length < minDistinct) &&
          res.fetched < res.ids.length &&
          !priceError.value,
        fetchMore,
      );
      if (results.value === res) {
        const trimmed = trimToCollapsedLimit(res.listings, wanted);
        res.listings.splice(0, res.listings.length, ...trimmed);
        if (!priceError.value) tradeSearchCache.set(cacheKey, { ...res, listings: [...res.listings] });
      }
    },
    {
      loading: (value) => { loading.value = value; },
      error: (error) => {
        const msg = error ? errorText(error) : "";
        priceError.value = msg;
        if (msg && /query is too complex/i.test(msg) && opts.value.autoOpenComplex === true) {
          void search();
        }
      },
    },
  );
  refreshRateLimit();
  nextTick(() => emit("layout"));
}
const isComplexError = computed(() => /query is too complex/i.test(priceError.value));
const isSessionError = computed(() => isComplexError.value || /\b(401|403)\b|unauthorized|forbidden/i.test(priceError.value));
// Each new item: restore from cache if present; auto-search only if explicitly enabled AND not already priced via poe.ninja.
onUnmounted(() => { runSearch.invalidate(); results.value = null; });
watch([found, () => props.league], () => {
  runSearch.invalidate();
  loading.value = false;
  results.value = null;
  priceError.value = "";
  const cacheKey = `${props.league}|${JSON.stringify(currentQuery())}|${excludedCurrencies.value.join(",")}`;
  const cached = tradeSearchCache.get(cacheKey) as SearchResults | undefined;
  if (cached) {
    results.value = { ...cached, listings: [...cached.listings] };
    refreshRateLimit();
  } else if (opts.value.autoSearch === true && !(found.value.unique && uniqueNinja.value)) {
    searchPrices();
  } else {
    refreshRateLimit();
  }
}, { immediate: true });

const rightTab = ref<"info" | "trade" | "upgrade" | "wiki" | "guide">("trade");
const UPGRADE_BUMPS = [105, 110, 115, 120] as const;
const upgradeMinPercent = ref<number>(DEFAULT_UPGRADE_MIN_PERCENT);
const canUpgrade = computed(() => found.value.searchable && !props.item.gem && found.value.category !== "map.waystone");
const upgradeBase = computed(() =>
  canUpgrade.value ? upgradeSearch(props.item, modData, opts.value, props.rules, DEFAULT_UPGRADE_MIN_PERCENT) : null,
);
const upgradeChecked = ref<Record<string, boolean>>({});
watch(
  [() => props.item, () => props.rules],
  () => {
    rightTab.value = "trade";
    const base = upgradeBase.value;
    const next: Record<string, boolean> = {};
    if (base) {
      for (const r of base.found.rows) next[r.key] = !!base.picks[r.key]?.checked;
    }
    upgradeChecked.value = next;
  },
  { immediate: true },
);
const upgradeCoreKeys = computed(() => {
  const base = upgradeBase.value;
  const set = new Set<string>();
  if (base) {
    for (const r of base.found.rows) if (base.picks[r.key]?.checked) set.add(r.key);
  }
  return set;
});
const upgradePicks = computed<Picks>(() => {
  const base = upgradeBase.value;
  if (!base) return {};
  const merged: Picks = {};
  for (const r of base.found.rows) {
    const p = base.picks[r.key] ?? { checked: false };
    merged[r.key] = { ...p, checked: !!upgradeChecked.value[r.key] };
  }
  return scaleUpgradePicks(base.found, merged, upgradeMinPercent.value);
});
type UpgradeRowEntry = { row: TradeRow; checked: boolean; min?: number; max?: number; covered: boolean; coverTip: string };
const upgradeCoreRows = computed<UpgradeRowEntry[]>(() => {
  const base = upgradeBase.value;
  if (!base) return [];
  return base.found.rows
    .filter((r) => upgradeCoreKeys.value.has(r.key))
    .map((r) => {
      const p = upgradePicks.value[r.key];
      return { row: r, checked: !!p?.checked, min: p?.min, max: p?.max, covered: false, coverTip: "" };
    });
});
const upgradeOptionalRows = computed<UpgradeRowEntry[]>(() => {
  const base = upgradeBase.value;
  if (!base) return [];
  const entries = base.found.rows
    .filter((r) => !upgradeCoreKeys.value.has(r.key) && r.group !== "socket")
    .map((r) => {
      const p = upgradePicks.value[r.key];
      const coverLabels = (r.partOf ?? [])
        .filter((tk) => upgradeChecked.value[tk])
        .map((tk) => t(labelOf({ key: tk } as TradeRow)));
      return {
        row: r,
        checked: !!p?.checked,
        min: p?.min,
        max: p?.max,
        covered: coverLabels.length > 0,
        coverTip: coverLabels.length ? t("Counted in {totals}", { totals: coverLabels.join(", ") }) : "",
      };
    });
  // Uncovered optional stats first, already-covered stats dimmed at the bottom.
  return entries.sort((a, b) => Number(a.covered) - Number(b.covered));
});
const upgradeCheckedCount = computed(() =>
  Object.values(upgradeChecked.value).filter(Boolean).length,
);
function toggleUpgradeRow(key: string) {
  upgradeChecked.value = { ...upgradeChecked.value, [key]: !upgradeChecked.value[key] };
}
function openUpgradeSearch() {
  const base = upgradeBase.value;
  if (!base || !upgradeCheckedCount.value || !props.league || props.league === LEAGUE_UNKNOWN) return;
  const query = tradeQuery(base.found, upgradePicks.value, upgradeTradeOptions(opts.value), props.item, true);
  openUrl(tradeUrl(query, props.league));
}
function applyUpgradeSearch() {
  const base = upgradeBase.value;
  if (!base || !upgradeCheckedCount.value) return;
  sameBase.value = false;
  rarity.value = "any";
  useItemLevel.value = false;
  useQuality.value = false;
  maxRequiredLevel.value = false;
  states.value = startStates();
  const next: Picks = {};
  for (const r of found.value.rows) {
    const p = upgradePicks.value[r.key];
    next[r.key] = p ? { ...p } : { checked: false };
  }
  picks.value = next;
  rightTab.value = "trade";
  searchPrices();
}
const wikiUrl = computed(() => poe2WikiUrl(props.item));
const reliabilityHint = computed(() => {
  const bp = ballpark.value;
  if (!bp) return "";
  if (bp.reliability === "high") {
    return t("High confidence — tight listing cluster. List near Estimated Value (or low end of Range to sell fast).");
  }
  if (bp.reliability === "medium") {
    if (bp.reliabilityReason === "anchored") {
      return t("Medium confidence — capped by cheaper equal or better listings. Treat Range as an upper bound.");
    }
    return t("Medium confidence — moderate spread. Start near the low end of Range to sell fast.");
  }
  if (bp.reliabilityReason === "wide-spread") {
    return t("Low confidence — wide price spread. Tick 1 more mod or compare listings with a similar Gear Score.");
  }
  return t("Low confidence — very few comparable listings. Try -{n}% or untick a weaker mod.", { n: relaxStep.value });
});
/** True when the current search returned too few matches and relaxing minimums is recommended. */
const relaxSuggested = computed(() => {
  if (loading.value || !checkedCount.value || !results.value) return false;
  return results.value.total < 5 || ballpark.value?.reliabilityReason === "low-sample";
});
/** True when the current search already has plenty of matches and relaxing would likely add noise. */
const relaxMuted = computed(() => {
  if (loading.value || !checkedCount.value || !results.value) return false;
  return !relaxSuggested.value && results.value.total >= 10;
});
const relaxTitle = computed(() => {
  if (relaxSuggested.value) {
    return t("Few matches — lower ticked min values by {n}% to find more comparable items", { n: relaxStep.value });
  }
  if (relaxMuted.value) {
    return t("Already {total} matches — lowering minimums by {n}% may broaden into weaker comps", {
      total: results.value!.total,
      n: relaxStep.value,
    });
  }
  return t("Lower ticked min values by {n}% and search again for comparable items", { n: relaxStep.value });
});
const exchangeOpen = ref(false);
const divineExchange = computed(() =>
  compareExchangePairs(prices.exchange, "Divine Orb", props.league || prices.snapshot?.league),
);
const chaosToExText = computed(() => {
  const chaos = compareExchangePairs(prices.exchange, "Chaos Orb", props.league || prices.snapshot?.league);
  const exRow = chaos?.rows.find((r) => r.unit === "exalted");
  return exRow ? `${exRow.rateText} ex` : "";
});
</script>

<template>
  <section class="trade">
    <header class="head item-head">
      <div class="head-bar">
        <div class="head-title">
          <div class="head-name-row">
            <h2>{{ item.name ?? item.baseLabel ?? item.baseType }}</h2>
            <span v-if="item.name && (item.baseLabel ?? item.baseType)" class="base-sub" :title="item.baseLabel ?? item.baseType">{{ item.baseLabel ?? item.baseType }}</span>
          </div>
          <div v-if="ownScore || affixSummary || item.corrupted" class="head-badges">
            <span
              v-if="ownScore"
              class="score-pill"
              :style="{ '--verdict': readable(ownScore.verdict?.color ?? 'var(--muted)') }"
              :title="t('Gear score of your item, based on your build profile rules')"
            >
              <strong>{{ ownScore.total }}</strong><template v-if="ownScore.verdict"> · {{ t(ownScore.verdict.label) }}</template>
            </span>
            <span v-if="affixSummary" class="affix-pill" :class="{ open: affixSummary.open > 0 }" :title="affixSummary.title">
              {{ affixSummary.text }}
            </span>
            <span v-if="item.corrupted" class="corrupted-tag">{{ t(item.twiceCorrupted ? "Twice Corrupted" : "Corrupted") }}</span>
          </div>
        </div>
        <CoreModeSwitch mode="trade" :disable-comparison="canCompare === false" :gear-count="gearCount" :stash-count="stashCount" @select="emit('switchMode', $event)" />
      </div>
    </header>

    <div class="trade-body">
      <div class="trade-left">
        <div class="pane top-bar">
          <button :class="{ active: preset === 'similar' }" :title="t('The good tiers, values a bit lowered (Options → Price check)')" @click="apply('similar')">
            {{ t("Similar") }}
          </button>
          <button :class="{ active: preset === 'exact' }" :title="t('Every modifier, at its exact value')" @click="apply('exact')">{{ t("Exact") }}</button>
          <button :class="{ active: preset === 'base' }" :title="t('Nothing ticked: the base alone')" @click="apply('base')">{{ t("Base") }}</button>
          <button
            v-if="hiddenSecondaryGroups.length || showSecondary"
            type="button"
            class="more-toggle"
            :class="{ active: showSecondary }"
            :title="showSecondary ? t('Hide unticked secondary groups (Implicit, Runes, Enchantments, Granted skills)') : t('Show hidden groups: {names}', { names: hiddenSecondaryGroups.map((g) => t(g.title)).join(', ') })"
            @click="showSecondary = !showSecondary"
          >
            {{ showSecondary ? t("Less") : `+${hiddenSecondaryGroups.length}` }}
          </button>
          <button class="sep" :title="t('Tick all')" @click="tickAll(true)">{{ t("All") }}</button>
          <button :title="t('Untick all')" @click="tickAll(false)">{{ t("None") }}</button>
        </div>

        <div class="left-scroll">
          <div class="pane core-filters">
            <div v-if="!found.unique" class="core-row core-row-top">
              <label v-if="found.category && found.resolved" class="check base base-only">
                <input v-model="sameBase" type="checkbox" />
                <span class="base-label">{{ t("Only") }} <span class="base-name">{{ found.base }}</span></span>
              </label>
              <label class="check base rarity-pick" :title="t('Only items of this rarity, as on the trade site')">
                {{ t("Rarity") }}
                <select v-model="rarity" class="rarity" :class="{ unset: rarity === 'any', 'filter-active': rarity !== 'any' }">
                  <option value="any">{{ t("Any") }}</option>
                  <option value="normal">{{ t("Normal") }}</option>
                  <option value="magic">{{ t("Magic") }}</option>
                  <option value="rare">{{ t("Rare") }}</option>
                </select>
              </label>
            </div>
            <div v-if="!item.gem || socketRow" class="core-row core-row-nums">
              <label v-if="!item.gem" class="check base" :class="{ inactive: !useItemLevel }">
                <input v-model="useItemLevel" type="checkbox" />
                {{ t("Item Level") }}
                <input v-model="itemLevelInput" class="level" type="number" min="1" max="100" step="1" :aria-label="t('Item level minimum')" @click.stop />
              </label>
              <label v-if="!item.gem && !item.qualityType" class="check base" :class="{ inactive: !useQuality, 'is-exceptional': found.exceptionalQuality !== undefined }">
                <input v-model="useQuality" type="checkbox" />
                {{ t("Quality") }}
                <input v-model="qualityInput" class="level" type="number" min="1" max="100" step="1" :aria-label="t('Quality minimum')" @click.stop />
                <span
                  v-if="found.exceptionalQuality !== undefined"
                  class="exceptional-mark"
                  :title="t('Exceptional: above the usual {usual}% quality cap', { usual: found.exceptionalQuality })"
                  :aria-label="t('Exceptional')"
                ><AppIcon name="sparkles" /></span>
              </label>
              <label v-if="socketRow" class="check base" :class="{ inactive: !picks[socketRow.key]?.checked, 'is-exceptional': socketRow.usual !== undefined }" :title="t('Augmentable Sockets (minimum)')">
                <input type="checkbox" :checked="picks[socketRow.key]?.checked" @change="toggle(socketRow)" />
                {{ t("Sockets") }}
                <input
                  class="level"
                  type="number"
                  min="1"
                  max="6"
                  step="1"
                  :value="picks[socketRow.key]?.min ?? socketRow.value"
                  :aria-label="t('Sockets minimum')"
                  @change="setBound(socketRow, 'min', ($event.target as HTMLInputElement).value)"
                  @click.stop
                />
                <span
                  v-if="socketRow.usual !== undefined"
                  class="exceptional-mark"
                  :title="t('Exceptional: above the usual {usual} sockets for this item', { usual: socketRow.usual })"
                  :aria-label="t('Exceptional')"
                ><AppIcon name="sparkles" /></span>
              </label>
            </div>
            <p v-if="(useItemLevel && minimumItemLevel === undefined) || (useQuality && minimumQuality === undefined)" class="warn">{{ t("Enter 1–100.") }}</p>
          </div>

          <section class="pane drawer">
            <button type="button" class="drawer-toggle" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
              <AppIcon :name="filtersOpen ? 'chevron-down' : 'chevron-right'" />
              <span>{{ t("Filters & Currency") }}</span>
              <span v-if="activeSecondaryCount" class="badge">{{ activeSecondaryCount }}</span>
              <span v-if="currencyStale" class="stale-dot" :title="t('Press Search prices to apply a change.')">•</span>
            </button>
            <div v-if="filtersOpen" class="drawer-body">
              <label v-for="s in item.gem ? GEM_STATES : ITEM_STATES" :key="s.id" class="check">
                {{ t(s.label) }}
                <select v-model="states[s.id]" class="rarity" :class="{ unset: states[s.id] === 'any', 'filter-active': states[s.id] !== 'any' }">
                  <option value="any">{{ t("Any") }}</option>
                  <option value="true">{{ t("Yes") }}</option>
                  <option value="false">{{ t("No") }}</option>
                </select>
              </label>
              <label v-if="totalSocketRow" class="check span-all" :class="{ inactive: !picks[totalSocketRow.key]?.checked }" :title="t('Includes both open and socket-bound augment sockets')">
                <input type="checkbox" :checked="picks[totalSocketRow.key]?.checked" @change="toggle(totalSocketRow)" />
                {{ t("Total Augment Sockets ≥") }}
                <input
                  class="level"
                  type="number"
                  min="1"
                  max="6"
                  step="1"
                  :value="picks[totalSocketRow.key]?.min ?? totalSocketRow.value"
                  @change="setBound(totalSocketRow, 'min', ($event.target as HTMLInputElement).value)"
                  @click.stop
                />
              </label>
              <label v-if="item.requiredLevel" class="check span-all" :class="{ inactive: !maxRequiredLevel }" :title="t('Only items your character can use at the same level: for levelling gear.')">
                <input v-model="maxRequiredLevel" type="checkbox" />
                {{ t("Req. level ≤") }}
                <input
                  class="level"
                  type="number"
                  min="1"
                  max="100"
                  :value="levelLimit"
                  @change="setLevelLimit(($event.target as HTMLInputElement).value)"
                  @click.stop
                />
              </label>
              <label class="check span-all">
                {{ t("Currency") }}
                <select v-model="priceCurrency" class="rarity" :class="{ unset: !priceCurrency, 'filter-active': !!priceCurrency }">
                  <option value="">{{ t("Any") }}</option>
                  <option v-for="id in SEARCH_PRICE_CURRENCIES" :key="id" :value="id">{{ id === "exalted_divine" ? t("Exalted or Divine") : currencyName(id) }}</option>
                </select>
              </label>
              <div class="span-all">
                <button type="button" class="small-btn" :class="{ active: excludedCurrencies.length }" :aria-expanded="excluding" aria-controls="payment-exclusions" @click="toggleExclusions">
                  <AppIcon :name="excluding ? 'chevron-down' : 'chevron-right'" /> {{ t("Hide currencies") }}<template v-if="excludedCurrencies.length"> ({{ excludedCurrencies.length }})</template>
                </button>
                <div v-if="excluding" id="payment-exclusions" class="choices">
                  <label v-for="id in exclusionChoices" :key="id" class="check"><input v-model="excludedCurrencies" type="checkbox" :value="id" />{{ currencyName(id) }}</label>
                </div>
              </div>
            </div>
          </section>

          <div v-for="g in visibleGroups" :key="g.id" class="group" :data-role="roleOf(g.id)">
            <button
              v-if="isCollapsible(g.id)"
              type="button"
              class="tab-label group-toggle"
              :aria-expanded="isGroupOpen(g.id)"
              @click="toggleGroup(g.id)"
            >
              <AppIcon :name="isGroupOpen(g.id) ? 'chevron-down' : 'chevron-right'" />
              <span>{{ t(g.title) }}</span>
              <span class="group-count">({{ g.rows.length }})</span>
              <span v-if="groupCheckedCount(g.rows)" class="badge">{{ groupCheckedCount(g.rows) }}</span>
            </button>
            <h3 v-else class="tab-label">{{ t(g.title) }}</h3>
            <template v-if="isGroupOpen(g.id)">
              <div
                v-for="(r, idx) in g.rows"
                :key="r.key"
                class="row glass-row"
                :class="[
                  { on: picks[r.key]?.checked, lit: picks[r.key]?.checked, covered: r.partOf?.length && !picks[r.key]?.checked, premium: premiumKeys.has(r.key) },
                  hybridPos(g.rows, idx) ? `hybrid-${hybridPos(g.rows, idx)}` : '',
                ]"
                :title="rowTitle(r)"
              >
                <label class="line">
                  <input type="checkbox" :checked="picks[r.key]?.checked" @change="toggle(r)" />
                  <span
                    v-if="rowRank(r.key)"
                    class="rank-pill"
                    :class="[`rk-${rowRank(r.key)!.replace('+', 'p')}`, coveredByLabels(r).length > 0 ? 'covered' : 'standalone']"
                    :title="rowRankTitle(r, rowRank(r.key)!)"
                  >{{ rowRank(r.key) }}</span>
                  <span v-else-if="premiumKeys.has(r.key)" class="premium-star" :title="t('Premium stat from your build profile')">★</span>
                  <span class="text" :title="rowTitle(r)">
                    <template v-if="isComputed(r)">{{ t(r.label) }}: <strong>{{ shownValue(r) }}</strong></template>
                    <template v-else>{{ r.label }}</template>
                    <span
                      v-if="r.usual !== undefined"
                      class="note exceptional"
                      :title="t('Above the usual {usual} sockets for this item', { usual: r.usual })"
                    >{{ t("exceptional") }}</span>
                  </span>
                  <span v-if="r.origin || isHybridRow(r) || needsSession(r)" class="tag-stack">
                    <button
                      v-if="r.origin"
                      type="button"
                      class="origin-tag"
                      :class="[r.origin, { on: picks[r.key]?.useOrigin }]"
                      :title="picks[r.key]?.useOrigin ? t('Searching as {kind} mod (click to search as any explicit)', { kind: r.origin }) : t('Searching as any explicit mod (click to search as {kind})', { kind: r.origin })"
                      @click.stop.prevent="toggleOrigin(r)"
                    >
                      <template v-if="picks[r.key]?.useOrigin">✓ </template>{{ r.origin.toUpperCase() }}
                    </button>
                    <span
                      v-if="isHybridRow(r)"
                      class="hybrid-tag"
                      :title="t('Part of a single hybrid modifier (counted once in Gear Score; split here so each line can be filtered separately on Trade2)')"
                    >HYBRID</span>
                    <button
                      v-if="needsSession(r)"
                      type="button"
                      class="session-tag"
                      :title="t('Recommended: add POESESSID in Settings → Price check so combined elemental/weighted totals auto-tick (click to open Settings)')"
                      @click.stop.prevent="emit('openOption', 'POESESSID')"
                    >{{ t("POESESSID") }}</button>
                  </span>
                  <span v-if="!r.flag" class="bounds">
                    <input
                      class="min"
                      type="number"
                      :step="step(r)"
                      :value="picks[r.key]?.min"
                      :placeholder="t('min')"
                      :title="t('Lowest value searched')"
                      @change="setBound(r, 'min', ($event.target as HTMLInputElement).value)"
                      @click.stop
                    />
                    <input
                      class="min"
                      type="number"
                      :step="step(r)"
                      :value="picks[r.key]?.max"
                      :placeholder="t('max')"
                      :title="t('Highest value searched')"
                      @change="setBound(r, 'max', ($event.target as HTMLInputElement).value)"
                      @click.stop
                    />
                  </span>
                </label>
              </div>
            </template>
          </div>

          <p v-if="found.unknown.length" class="note-warn unknown">{{ t("Not on the trade site:") }} {{ found.unknown.join(" · ") }}</p>
        </div>

        <footer class="actions">
          <button class="primary" :disabled="loading" @click="searchPrices(false)">
            {{ loading ? t("Searching…") : t("Search") }} ({{ checkedCount }})
          </button>
          <button
            type="button"
            :class="{ 'relax-suggested': relaxSuggested, 'relax-muted': relaxMuted }"
            :disabled="loading || !checkedCount"
            :title="relaxTitle"
            @click="relax"
          >
            -{{ relaxStep }}%
          </button>
          <button :title="t('Search on the trade site (opens your browser)')" @click="search">
            <AppIcon name="external-link" />
          </button>
        </footer>
      </div>

      <section class="pane trade-right">
        <div class="right-head">
          <div class="sub-tabs" role="tablist" :aria-label="t('Item details')">
            <button type="button" role="tab" :aria-selected="rightTab === 'info'" :class="{ active: rightTab === 'info' }" @click="rightTab = 'info'">
              {{ t("Item Info") }}
            </button>
            <button type="button" role="tab" :aria-selected="rightTab === 'trade'" :class="{ active: rightTab === 'trade' }" @click="rightTab = 'trade'">
              {{ t("Trade") }}
            </button>
            <button v-if="canUpgrade" type="button" role="tab" :aria-selected="rightTab === 'upgrade'" :class="{ active: rightTab === 'upgrade' }" @click="rightTab = 'upgrade'">
              {{ t("Upgrade") }}
            </button>
            <button type="button" role="tab" :aria-selected="rightTab === 'wiki'" :class="{ active: rightTab === 'wiki' }" @click="rightTab = 'wiki'">
              {{ t("Wiki") }}
            </button>
          </div>
          <button
            type="button"
            class="guide-icon-btn"
            :class="{ active: rightTab === 'guide' }"
            :aria-pressed="rightTab === 'guide'"
            :title="t('Pricing Quick Guide')"
            :aria-label="t('Pricing Quick Guide')"
            @click="rightTab = rightTab === 'guide' ? 'trade' : 'guide'"
          >
            <AppIcon name="circle-question-mark" />
          </button>
        </div>

        <PricingGuide
          v-if="rightTab === 'guide'"
          :has-session="hasSession"
          @open-option="emit('openOption', $event)"
          @close="rightTab = 'trade'"
        />

        <!-- TAB 1: ITEM INFO -->
        <div v-else-if="rightTab === 'info'" class="info-tab">
          <div class="info-meta">
            <span>{{ item.itemClass }}</span>
            <span>{{ t(item.rarity) }}</span>
            <span v-if="item.itemLevel">ilvl {{ item.itemLevel }}</span>
            <span v-if="item.quality">{{ t("Quality") }} +{{ item.quality }}%</span>
          </div>
          <div v-for="g in groups" :key="`info-${g.id}`" class="info-group">
            <div class="info-group-title">{{ t(g.title) }}</div>
            <div v-for="r in g.rows" :key="`info-row-${r.key}`" class="info-row" :title="rowTitle(r)">
              <span class="info-text">
                <template v-if="isComputed(r)">{{ t(r.label) }}: <strong>{{ shownValue(r) }}</strong></template>
                <template v-else>{{ r.label }}</template>
              </span>
              <span class="info-badges">
                <span v-for="tier in tiersOf(r)" :key="tier" class="tier" :class="tierClass(tier)">T{{ tier }}</span>
                <span
                  v-if="rowRank(r.key)"
                  class="rank-pill"
                  :class="[`rk-${rowRank(r.key)!.replace('+', 'p')}`, coveredByLabels(r).length > 0 ? 'covered' : 'standalone']"
                  :title="rowRankTitle(r, rowRank(r.key)!)"
                >{{ rowRank(r.key) }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- TAB 2: WIKI -->
        <div v-else-if="rightTab === 'wiki'" class="wiki-tab">
          <div class="wiki-body">
            <h3>{{ item.rarity === "Unique" && item.name ? item.name : (item.baseLabel ?? item.baseType) }}</h3>
            <p class="wiki-meta">
              {{ item.itemClass }} · {{ t(item.rarity) }}<template v-if="item.requiredLevel"> · {{ t("Req. level {n}", { n: item.requiredLevel }) }}</template>
            </p>
            <div v-if="item.mods.some((m) => m.kind === 'implicit')" class="wiki-section">
              <div class="info-group-title">{{ t("Implicit") }}</div>
              <p v-for="(line, i) in item.mods.filter((m) => m.kind === 'implicit').flatMap((m) => m.lines)" :key="i" class="wiki-line">{{ line }}</p>
            </div>
          </div>
          <button type="button" class="primary wiki-open" @click="openUrl(wikiUrl)">
            <span>{{ t("Open on PoE2Wiki") }}</span>
            <AppIcon name="external-link" />
          </button>
        </div>

        <!-- TAB 3: UPGRADE -->
        <div v-else-if="rightTab === 'upgrade'" class="upgrade-tab">
          <div class="wiki-body">
            <h3>{{ t("Find an Upgrade") }}</h3>
            <p class="wiki-meta">
              {{ t("Find a stronger item with scaled stat minimums.") }}
            </p>
            <div class="upgrade-bumps" role="group" :aria-label="t('Upgrade threshold')">
              <span class="upgrade-bump-label">{{ t("Target") }}</span>
              <button
                v-for="pct in UPGRADE_BUMPS"
                :key="pct"
                type="button"
                class="upgrade-bump-btn"
                :class="{ active: upgradeMinPercent === pct }"
                @click="upgradeMinPercent = pct"
              >
                +{{ pct - 100 }}%
              </button>
            </div>
            <div v-if="upgradeCoreRows.length" class="wiki-section">
              <div class="info-group-title">{{ t("Core stats ({n})", { n: upgradeCoreRows.length }) }}</div>
              <label
                v-for="entry in upgradeCoreRows"
                :key="`upg-core-${entry.row.key}`"
                class="info-row upgrade-row"
                :class="{ off: !entry.checked }"
              >
                <span class="upgrade-check">
                  <input type="checkbox" :checked="entry.checked" @change="toggleUpgradeRow(entry.row.key)" />
                  <span class="info-text">{{ isComputed(entry.row) ? t(entry.row.label) : entry.row.label }}</span>
                </span>
                <span v-if="entry.min !== undefined || entry.max !== undefined" class="upgrade-target">
                  <template v-if="entry.min !== undefined">≥ {{ entry.min }}</template>
                  <template v-else-if="entry.max !== undefined">≤ {{ entry.max }}</template>
                </span>
              </label>
            </div>
            <div v-if="upgradeOptionalRows.length" class="wiki-section">
              <div class="info-group-title">{{ t("Optional stats ({n})", { n: upgradeOptionalRows.length }) }}</div>
              <label
                v-for="entry in upgradeOptionalRows"
                :key="`upg-opt-${entry.row.key}`"
                class="info-row upgrade-row"
                :class="{ off: !entry.checked, dim: entry.covered && !entry.checked }"
                :title="entry.coverTip || undefined"
              >
                <span class="upgrade-check">
                  <input type="checkbox" :checked="entry.checked" @change="toggleUpgradeRow(entry.row.key)" />
                  <span class="info-text">{{ isComputed(entry.row) ? t(entry.row.label) : entry.row.label }}</span>
                </span>
                <span v-if="entry.min !== undefined || entry.max !== undefined" class="upgrade-target">
                  <template v-if="entry.min !== undefined">≥ {{ entry.min }}</template>
                  <template v-else-if="entry.max !== undefined">≤ {{ entry.max }}</template>
                </span>
              </label>
            </div>
            <p v-else-if="!upgradeCoreRows.length" class="wiki-meta">{{ t("No scalable stats detected on this item.") }}</p>
          </div>
          <div class="upgrade-actions">
            <button type="button" class="primary wiki-open" :disabled="!upgradeBase || !upgradeCheckedCount || !league || league === LEAGUE_UNKNOWN" @click="openUpgradeSearch">
              <span>{{ t("Open on Trade Site") }}<template v-if="upgradeCheckedCount"> ({{ upgradeCheckedCount }})</template></span>
              <AppIcon name="external-link" />
            </button>
            <button type="button" class="wiki-open" :disabled="!upgradeBase || !upgradeCheckedCount" @click="applyUpgradeSearch">
              <span>{{ t("Search in Overlay") }}</span>
            </button>
          </div>
        </div>

        <!-- TAB 4: TRADE LISTINGS -->
        <template v-else>
          <!-- TOP 3-ZONE ESTIMATED VALUE CAPSULE -->
          <div v-if="results && ballpark && opts.showEstimate !== false" class="estimate-card est-strip" :class="{ 'has-conv': ballpark.conversions.length > 0 }">
            <div class="est-zone-val">
              <span class="est-label">{{ t("Estimated Value") }}</span>
              <span class="est-value">{{ ballpark.median }}</span>
            </div>
            <div class="est-zone-range">
              <span class="est-range-val">{{ t("Range:") }} <strong>{{ ballpark.range }}</strong></span>
              <span v-if="ballpark.note" class="est-range-meta">
                {{ t(ballpark.note === "upper-bound" ? "Anchored lower" : "Higher-tier sample") }}
              </span>
            </div>
            <div class="est-zone-rel" :title="reliabilityHint">
              <span class="rel-dot" :class="ballpark.reliability" aria-hidden="true"></span>
              <strong :class="ballpark.reliability">{{ t(ballpark.reliability === "high" ? "High" : ballpark.reliability === "medium" ? "Medium" : "Low") }}</strong>
            </div>
            <div class="est-popover">
              <div class="est-pop-hint">{{ reliabilityHint }}</div>
              <div
                v-for="c in ballpark.conversions"
                :key="c.currency"
                class="est-conv-row"
                :class="{ highlight: (opts.highlightConversion ?? 'chaos') === c.currency }"
              >
                <span class="est-conv-side">
                  <strong>{{ ballpark.medianAmount }}</strong>
                  <img v-if="currencyIcon(ballpark.medianCurrency)" :src="currencyIcon(ballpark.medianCurrency)" :alt="currencyName(ballpark.medianCurrency)" />
                  <span v-else>{{ currencyName(ballpark.medianCurrency) }}</span>
                </span>
                <span class="est-conv-arrow">⇄</span>
                <span class="est-conv-side">
                  <strong>{{ c.amount }}</strong>
                  <img v-if="currencyIcon(c.currency)" :src="currencyIcon(c.currency)" :alt="currencyName(c.currency)" />
                  <span v-else>{{ currencyName(c.currency) }}</span>
                </span>
              </div>
            </div>
          </div>

          <div v-else-if="results && onlyOwnListings && opts.showEstimate !== false" class="estimate-card est-own">
            <div class="est-note">{{ t("Only your own listing matched") }}</div>
            <div v-if="checkedCount || canSuggestFlexible" class="empty-actions">
              <button v-if="checkedCount" type="button" class="action-btn action-primary" @click="relax">{{ t("Relax filters (-{n}%)", { n: relaxStep }) }}</button>
              <button v-if="canSuggestFlexible" type="button" class="action-btn action-secondary" :title="pinnedFlexKeys.size ? t('Keeps S+ mods required while matching at least {k} of {n} other mods', { k: nextFlexMin, n: flexRows.length }) : t('Match at least {k} of {n} ticked mods', { k: nextFlexMin, n: flexRows.length })" @click="applyFlexible">{{ t("Match ≥ {k} of {n}", { k: nextFlexMin, n: flexRows.length }) }}</button>
            </div>
          </div>

          <div v-else-if="!results && !loading && !priceError && uniqueNinja" class="estimate-card est-strip" :class="{ 'has-conv': uniqueNinja.conversions.length > 0 }">
            <div class="est-zone-val">
              <span class="est-label">{{ t("poe.ninja Estimate") }}</span>
              <span class="est-value">{{ uniqueNinja.value }}</span>
            </div>
            <div class="est-zone-range">
              <span v-if="uniqueNinja.listings" class="est-range-val">{{ t("{n} listings", { n: uniqueNinja.listings.toLocaleString() }) }}</span>
              <span class="est-range-meta">
                <span v-if="uniqueNinja.trendChange !== undefined" class="est-trend" :class="{ up: uniqueNinja.trendChange > 0, down: uniqueNinja.trendChange < 0 }">
                  {{ t("7d:") }} <strong>{{ uniqueNinja.trendChange > 0 ? `+${uniqueNinja.trendChange}%` : `${uniqueNinja.trendChange}%` }}</strong>
                </span>
                <span v-if="uniqueNinja.hasVariants">{{ t("Multiple variants") }}</span>
              </span>
            </div>
            <button v-if="uniqueNinjaLink" type="button" class="ninja-link" :title="t('Open on poe.ninja')" @click="openUrl(uniqueNinjaLink)">
              <AppIcon name="external-link" />
            </button>
            <div v-if="uniqueNinja.conversions.length" class="est-popover">
              <div
                v-for="c in uniqueNinja.conversions"
                :key="c.currency"
                class="est-conv-row"
                :class="{ highlight: (opts.highlightConversion ?? 'chaos') === c.currency }"
              >
                <span class="est-conv-side">
                  <strong>{{ uniqueNinja.amount }}</strong>
                  <img v-if="currencyIcon(uniqueNinja.currency)" :src="currencyIcon(uniqueNinja.currency)" :alt="currencyName(uniqueNinja.currency)" />
                  <span v-else>{{ currencyName(uniqueNinja.currency) }}</span>
                </span>
                <span class="est-conv-arrow">⇄</span>
                <span class="est-conv-side">
                  <strong>{{ c.amount }}</strong>
                  <img v-if="currencyIcon(c.currency)" :src="currencyIcon(c.currency)" :alt="currencyName(c.currency)" />
                  <span v-else>{{ currencyName(c.currency) }}</span>
                </span>
              </div>
            </div>
          </div>

          <div v-if="unidentifiedCandidates.length" class="unid-box">
            <div class="unid-head">
              <span class="unid-title">{{ unidentifiedCandidates.length === 1 ? t("Identified outcome") : t("Possible uniques ({n})", { n: unidentifiedCandidates.length }) }}</span>
              <span class="unid-sub">{{ t("poe.ninja · Search checks unidentified copies") }}</span>
            </div>
            <div class="unid-list">
              <div v-for="c in unidentifiedCandidates" :key="c.name" class="unid-row">
                <span class="unid-name">{{ c.name }}</span>
                <span class="unid-price">
                  <strong>{{ c.value }}</strong>
                  <span v-if="c.trendChange !== undefined" class="est-trend" :class="{ up: c.trendChange > 0, down: c.trendChange < 0 }">
                    <strong>{{ c.trendChange > 0 ? `+${c.trendChange}%` : `${c.trendChange}%` }}</strong>
                  </span>
                  <button v-if="c.link" type="button" class="ninja-link" :title="t('Open on poe.ninja')" @click="openUrl(c.link)">
                    <AppIcon name="external-link" />
                  </button>
                </span>
              </div>
            </div>
          </div>

          <div v-if="priceError" class="error-box">
            <p class="error note-bad">{{ priceError }}</p>
            <p v-if="isSessionError" class="error-hint">
              {{
                hasSession
                  ? t("Your POESESSID may have expired — log in on pathofexile.com and update it in Options → Price check → Account.")
                  : t("GGG now requires a POESESSID for detailed PoE2 trade searches. Add yours in Options → Price check → Account.")
              }}
            </p>
            <div v-if="isSessionError" class="error-actions">
              <button type="button" class="action-btn action-primary" @click="emit('openOption', 'POESESSID')">
                <AppIcon name="settings" /> {{ hasSession ? t("Update POESESSID") : t("Add POESESSID") }}
              </button>
              <button v-if="isComplexError" type="button" class="action-btn action-secondary complex-open" @click="search">
                <AppIcon name="external-link" /> {{ t("Open on Trade Site") }}
              </button>
            </div>
          </div>
          <p v-else-if="loading && !results" class="empty">{{ t("Searching…") }}</p>
          <template v-if="results">
            <p class="total">
              <span>{{ t("{n} results", { n: results.total.toLocaleString() }) }}</span>
              <span v-if="results.unpriced" class="sub"> · {{ t("{n} unpriced omitted", { n: results.unpriced }) }}</span>
              <span v-if="results.exclusions.length" class="sub"> · {{ t("{shown} shown ({hidden} hidden)", { shown: results.listings.length, hidden: results.currencyHidden }) }}</span>
              <span class="sub sale-tag">{{ saleLabel }}</span>
              <button v-if="activeFlexibleMods" type="button" class="flex-chip" :title="t('Flexible mod matching active — click to require all ticked mods')" @click="clearFlexible">{{ t("Flex ≥ {k}/{n}", { k: activeFlexibleMods.min, n: flexRows.length }) }} ×</button>
              <span v-if="stale" class="stale"> · {{ t("changed: search again") }}</span>
            </p>
            <div class="results-scroll">
              <template v-if="results.listings.length">
                <TradeListings
                  :listings="results.listings"
                  :league="league"
                  :query="currentQuery"
                  :rules="rules"
                  :item-class="item.itemClass"
                  :score-levels="scoreLevels"
                  :account="opts.account"
                  :compare-stats="itemStatKeys"
                  :compare-item="item"
                  :highlight-conversion="opts.highlightConversion"
                  :lowball-ids="ballpark?.lowballIds"
                  @layout="emit('layout')"
                  @error="(text) => (priceError = text)"
                />
                <div v-if="otherSellerCount <= 1 && !onlyOwnListings && !loading && (checkedCount || canSuggestFlexible)" class="empty-box">
                  <p class="empty">{{ t("Few matching listings.") }}</p>
                  <div class="empty-actions">
                    <button v-if="checkedCount" type="button" class="action-btn action-primary" @click="relax">{{ t("Relax filters (-{n}%)", { n: relaxStep }) }}</button>
                    <button v-if="canSuggestFlexible" type="button" class="action-btn action-secondary" :title="pinnedFlexKeys.size ? t('Keeps S+ mods required while matching at least {k} of {n} other mods', { k: nextFlexMin, n: flexRows.length }) : t('Match at least {k} of {n} ticked mods', { k: nextFlexMin, n: flexRows.length })" @click="applyFlexible">{{ t("Match ≥ {k} of {n}", { k: nextFlexMin, n: flexRows.length }) }}</button>
                  </div>
                </div>
              </template>
              <div v-else-if="!loading" class="empty-box">
                <p class="empty">{{ t("No matching listings.") }}</p>
                <div v-if="checkedCount || canSuggestFlexible" class="empty-actions">
                  <button v-if="checkedCount" type="button" class="action-btn action-primary" @click="relax">{{ t("Relax filters (-{n}%)", { n: relaxStep }) }}</button>
                  <button v-if="canSuggestFlexible" type="button" class="action-btn action-secondary" :title="pinnedFlexKeys.size ? t('Keeps S+ mods required while matching at least {k} of {n} other mods', { k: nextFlexMin, n: flexRows.length }) : t('Match at least {k} of {n} ticked mods', { k: nextFlexMin, n: flexRows.length })" @click="applyFlexible">{{ t("Match ≥ {k} of {n}", { k: nextFlexMin, n: flexRows.length }) }}</button>
                </div>
              </div>
            </div>
          </template>
          <p v-else-if="!loading && !priceError" class="empty">
            <template v-if="uniqueNinja">{{ t("Press Search for live player listings (0 trade API calls used).") }}</template>
            <template v-else>{{ t("Tick modifiers on the left and press Search.") }}</template>
          </p>

          <div v-if="rateLimit || divineExchange" class="right-foot">
            <div v-if="rateLimit" class="rate-bar">
              <span
                class="rate-pill"
                :class="{ bad: rateLimit.blockedSecs > 0, warn: !rateLimit.blockedSecs && (rateLimit.used / Math.max(1, rateLimit.max) >= 0.7 || !!rateLimit.windowWarning) }"
                :title="rateLimit.windowWarning ? t('Path of Exile trade API ({bucket}, {window} window) · {warn}', { bucket: rateLimit.bucket, window: formatRateWindow(rateLimit.periodSecs), warn: rateLimit.windowWarning }) : t('Path of Exile trade API ({bucket}, {window} window)', { bucket: rateLimit.bucket, window: formatRateWindow(rateLimit.periodSecs) })"
              >
                <span class="dot"></span>
                <template v-if="rateLimit.blockedSecs > 0">
                  <template v-if="rateLimit.source === 'cloudflare'">{{ t("Cloudflare: wait {s}s", { s: rateLimit.blockedSecs }) }}</template>
                  <template v-else-if="rateLimit.source === 'ggg'">{{ t("GGG {bucket} limit: wait {s}s", { bucket: rateLimit.bucket, s: rateLimit.blockedSecs }) }}</template>
                  <template v-else>{{ t("Cooldown ({bucket}): wait {s}s", { bucket: rateLimit.bucket, s: rateLimit.blockedSecs }) }}</template>
                </template>
                <template v-else>
                  {{ t("{bucket} {used}/{max}", { bucket: rateLimit.bucket === 'fetch' ? 'Fetch' : 'Search', used: rateLimit.used, max: rateLimit.max }) }}
                  <template v-if="rateLimit.windowWarning"> · {{ rateLimit.windowWarning }}</template>
                </template>
              </span>
            </div>

            <div v-if="divineExchange" class="exchange-drawer">
              <button
                type="button"
                class="exchange-toggle"
                :aria-expanded="exchangeOpen"
                :title="t('Currency exchange rates — click to expand')"
                @click="exchangeOpen = !exchangeOpen"
              >
                <AppIcon :name="exchangeOpen ? 'chevron-down' : 'chevron-right'" />
                <span class="ex-title">{{ t("Exchange") }}</span>
                <span class="ex-summary">
                  <template v-for="(r, i) in divineExchange.rows" :key="r.unit">
                    <span v-if="i > 0" class="ex-dot">·</span>
                    <span :class="{ 'ex-best': r.bestBuy }">{{ r.rateText }} {{ r.short }}</span>
                  </template>
                </span>
                <span
                  v-if="divineExchange.spreadText && divineExchange.bestBuy"
                  class="ex-save"
                  :title="t('Save {save} per Divine', { save: divineExchange.spreadText })"
                >
                  {{ t("Cheaper in {unit}", { unit: divineExchange.bestBuy.short }) }}
                </span>
              </button>
              <div v-if="exchangeOpen" class="exchange-body">
                <div
                  v-for="r in divineExchange.rows"
                  :key="r.unit"
                  class="exchange-row"
                  :class="{ best: r.bestBuy || r.bestSell }"
                  :title="r.equivalentEx ? t('1 × Divine Orb = {rate} {unit} (≈ {eq} ex)', { rate: r.rateText, unit: r.name, eq: formatExchangeRate(r.equivalentEx) }) : undefined"
                >
                  <span class="ex-cur">
                    <img v-if="currencyIcon(r.unit)" :src="currencyIcon(r.unit)" :alt="r.name" />
                    <span>1 {{ t("Div") }} ↔ {{ r.name.replace(/ Orb$/, "") }}</span>
                  </span>
                  <span class="ex-val">
                    <strong>{{ r.rateText }}</strong>
                    <span v-if="r.unit !== 'exalted' && r.equivalentEx" class="ex-eq">(≈ {{ formatExchangeRate(r.equivalentEx) }} ex)</span>
                    <span v-if="r.bestBuy" class="ex-tag buy">{{ t("Buy Div") }}</span>
                    <span v-else-if="r.bestSell" class="ex-tag sell">{{ t("Sell Div") }}</span>
                  </span>
                </div>
                <div v-if="chaosToExText" class="exchange-row">
                  <span class="ex-cur">
                    <img v-if="currencyIcon('chaos')" :src="currencyIcon('chaos')" :alt="t('Chaos Orb')" />
                    <span>1 {{ t("Chaos") }} ↔ {{ t("Exalted") }}</span>
                  </span>
                  <span class="ex-val"><strong>{{ chaosToExText }}</strong></span>
                </div>
                <div v-if="divineExchange.spreadFullText && divineExchange.bestBuy && divineExchange.bestSell" class="exchange-foot">
                  <span>{{ t("Buy with {buy} · Sell with {sell} (+{save})", { buy: divineExchange.bestBuy.name.replace(/ Orb$/, ""), sell: divineExchange.bestSell.name.replace(/ Orb$/, ""), save: divineExchange.spreadFullText }) }}</span>
                </div>
              </div>
            </div>
          </div>
        </template>
      </section>
    </div>
  </section>
</template>

<style scoped>
.trade { display: flex; flex-direction: column; gap: 0.3em; flex: 1; min-height: 0; }
.item-head { margin: 0; flex: none; }
.head-bar { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.6em; }
.head-title { display: flex; flex-direction: column; gap: 0.22em; min-width: 0; flex: 1; }
.head-name-row { display: flex; align-items: baseline; gap: 0.45em; min-width: 0; }
h2 { font-size: calc(var(--u) * 1.18); font-weight: 600; line-height: 1.15; letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.base-sub { font-size: calc(var(--u) * 0.84); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.head-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; }
.affix-pill { padding: 0.08em 0.48em; border-radius: 3px; border: 1px solid var(--line); background: var(--field); color: var(--muted); font-size: calc(var(--u) * 0.74); font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
.affix-pill.open { border-color: color-mix(in srgb, var(--good) 55%, var(--line)); background: color-mix(in srgb, var(--good) 12%, var(--field)); color: var(--good); }
.corrupted-tag { padding: 0.08em 0.45em; border-radius: 3px; border: 1px solid var(--bad-line); background: var(--bad-pane); color: var(--bad-text); font-size: calc(var(--u) * 0.74); font-weight: 600; white-space: nowrap; }
p { margin: 0; }
.score-pill { display: inline-flex; align-items: center; gap: 0.25em; padding: 0.12em 0.6em; border-radius: 99px; border: 1px solid color-mix(in srgb, var(--verdict, var(--muted)) 46%, var(--line)); background: color-mix(in srgb, var(--verdict, var(--muted)) 16%, var(--field)); color: var(--verdict, var(--text)); font-size: calc(var(--u) * 0.82); font-weight: 600; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums; }
.score-pill strong { font-weight: 700; }
.top-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; padding: 0.12em 0.4em; }
.top-bar button { padding: 0.24em 0.45em; font-size: calc(var(--u) * 0.84); font-weight: 500; }
.top-bar button.more-toggle { color: var(--muted); font-size: calc(var(--u) * 0.78); }
.top-bar button.more-toggle.active { color: var(--text); }
.top-bar button.sep { margin-left: auto; }
.trade-body { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr); gap: 0.55em; flex: 1; min-height: 0; }
.trade-left { display: flex; flex-direction: column; gap: 0.3em; min-height: 0; }
.left-scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 0.28em; padding-right: 0.18em; }
.core-filters { display: flex; flex-direction: column; gap: 0.3em; padding: 0.32em 0.55em; }
.core-row { display: flex; align-items: center; gap: 0.28em 0.65em; min-width: 0; }
.core-row-top { justify-content: space-between; }
.core-row-nums { flex-wrap: wrap; justify-content: space-between; }
.core-filters .base-only { flex: 1 1 auto; min-width: 0; }
.core-filters .base-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.core-filters .rarity-pick { flex: none; margin-left: auto; }
.core-filters .rarity-pick select { padding-block: 0.08em; font-size: calc(var(--u) * 0.82); }
.core-filters .base-name { text-decoration: underline dotted var(--accent); text-underline-offset: 3px; color: var(--text); }
.core-filters .is-exceptional .level { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
.exceptional-mark { display: inline-flex; align-items: center; color: var(--accent); font-size: calc(var(--u) * 0.82); line-height: 1; cursor: help; flex: none; }
.core-filters .warn { color: var(--warn); font-size: calc(var(--u) * 0.82); }
.check { min-width: 0; font-size: calc(var(--u) * 0.86); font-weight: 400; line-height: 1.2; }
.check .level { width: 2.8em; padding: 0.08em 0.25em; text-align: center; font-variant-numeric: tabular-nums; }
.check.inactive .level { color: var(--muted); border-color: color-mix(in srgb, var(--line) 55%, transparent); background: color-mix(in srgb, var(--field) 62%, transparent); }
.check.inactive .level:hover, .check.inactive .level:focus-visible { color: var(--text); border-color: var(--line2); }
.core-filters select.unset, .drawer-body select.unset { color: var(--muted); border-color: color-mix(in srgb, var(--line) 55%, transparent); background: color-mix(in srgb, var(--field) 62%, transparent); }
.core-filters select.unset:hover, .core-filters select.unset:focus-visible, .drawer-body select.unset:hover, .drawer-body select.unset:focus-visible { color: var(--text2); border-color: var(--line2); }
.core-filters select.filter-active, .drawer-body select.filter-active { color: var(--text); border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
.group { display: flex; flex-direction: column; gap: 0.16em; }
.group .tab-label { font-size: calc(var(--u) * 0.98); font-weight: 600; letter-spacing: 0.03em; padding: 0.14em 0.55em; }
.group .group-toggle { display: inline-flex; align-items: center; gap: 0.34em; width: 100%; text-align: left; border-radius: 4px; padding: 0.24em 0.45em; }
.group .group-toggle:hover { background: var(--raised); }
.group .group-count { font-weight: 400; opacity: 0.75; }
.group .group-toggle .badge { margin-left: auto; padding: 0.02em 0.44em; border-radius: 99px; background: var(--sel); color: var(--sel-ink); font-size: calc(var(--u) * 0.74); font-weight: 600; }
.group .tab-label + .row { margin-top: -0.1em; }
.row { padding: 0.18em 0.4em 0.18em 0.5em; }
.line { display: flex; align-items: center; gap: 0.35em; cursor: pointer; }
.text { flex: 1; min-width: 0; color: var(--text2); font-size: calc(var(--u) * 0.88); font-weight: 400; line-height: 1.24; cursor: help; }
.row.on .text { color: var(--current-mods-lit); font-weight: 500; }
.text strong { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
.row.covered { background: repeating-linear-gradient(135deg, transparent 0 8px, color-mix(in srgb, var(--lead-solid) 36%, transparent) 8px 10px), color-mix(in srgb, var(--role) var(--glass), transparent); }
.row.premium { box-shadow: inset 2px 0 0 var(--accent), 0 0 0 1px color-mix(in srgb, var(--accent) 42%, transparent); background: color-mix(in srgb, var(--accent) 10%, var(--pane)); }
.premium-star { flex: none; color: var(--accent); font-size: calc(var(--u) * 0.86); line-height: 1; }
.rank-pill { flex: none; min-width: 1.35em; text-align: center; padding: 0.02em 0.18em 0.06em; border: none; border-bottom: 1.5px solid currentColor; background: transparent; color: var(--text2); font-size: calc(var(--u) * 0.72); font-weight: 700; letter-spacing: 0.02em; line-height: 1.15; cursor: help; }
.rank-pill.standalone { border-bottom-style: solid; }
.rank-pill.covered { opacity: 0.72; border-bottom-style: dotted; }
.row.hybrid-top { border-bottom-left-radius: 2px; border-bottom-right-radius: 2px; border-left: 1px dotted var(--accent); }
.row.hybrid-mid { margin-top: -0.14em; border-radius: 2px; border-left: 1px dotted var(--accent); }
.row.hybrid-bot { margin-top: -0.14em; border-top-left-radius: 2px; border-top-right-radius: 2px; border-left: 1px dotted var(--accent); }
.tag-stack { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 0.14em; }
.hybrid-tag { flex: none; padding: 0.04em 0.34em; border-radius: 4px; border: 1px solid color-mix(in srgb, var(--info) 45%, var(--line)); background: color-mix(in srgb, var(--info) 12%, var(--field)); color: var(--info); font-size: calc(var(--u) * 0.62); font-weight: 600; letter-spacing: 0.03em; line-height: 1.15; white-space: nowrap; }
.session-tag { flex: none; padding: 0.04em 0.36em; border-radius: 4px; border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); background: color-mix(in srgb, var(--accent) 10%, var(--field)); color: var(--accent); font-size: calc(var(--u) * 0.62); font-weight: 600; letter-spacing: 0.03em; line-height: 1.15; white-space: nowrap; cursor: pointer; }
.session-tag:hover, .session-tag:focus-visible { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--field)); color: var(--text); }
.note.exceptional { margin-left: 0.25em; padding: 0.02em 0.35em; border-radius: 0.35em; background: var(--field); color: var(--accent); font-size: calc(var(--u) * 0.74); font-weight: 600; cursor: help; white-space: nowrap; }
.origin-tag { flex: none; padding: 0.06em 0.42em; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--text2); font-size: calc(var(--u) * 0.66); font-weight: 600; letter-spacing: 0.03em; line-height: 1.2; white-space: nowrap; opacity: 0.75; }
.origin-tag.on { opacity: 1; }
.origin-tag.fractured.on { border-color: var(--fractured); color: var(--fractured); }
.origin-tag.desecrated.on { border-color: var(--abyssal); color: var(--abyssal); }
.origin-tag.crafted.on { border-color: var(--accent); color: var(--accent); }
.origin-tag.corrupted.on { border-color: var(--bad); color: var(--bad); }
.error-box { display: flex; flex-direction: column; align-items: flex-start; gap: 0.4em; }
.error-hint { margin: 0; font-size: calc(var(--u) * 0.82); color: var(--muted); line-height: 1.35; }
.error-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45em; }
.complex-open { align-self: flex-start; }
.tier { height: 1.45em; min-width: 1.45em; font-size: calc(var(--u) * 0.72); font-weight: 700; }
.tier + .tier { margin-left: -0.1em; }
.bounds { display: inline-flex; align-items: center; gap: 0.14em; flex: none; }
.min { flex: none; width: 3.3em; padding: 0.08em 0.28em; text-align: right; font-size: calc(var(--u) * 0.85); font-variant-numeric: tabular-nums; }
.drawer { padding: 0.24em 0.5em; }
.drawer-toggle { display: flex; align-items: center; gap: 0.3em; width: 100%; background: none; padding: 0.16em 0.1em; font-size: calc(var(--u) * 0.85); font-weight: 500; color: var(--text2); text-align: left; }
.drawer-toggle .badge { padding: 0.02em 0.42em; border-radius: 99px; background: var(--sel); color: var(--sel-ink); font-size: calc(var(--u) * 0.74); font-weight: 600; }
.drawer-toggle .stale-dot { color: var(--warn); font-weight: 700; }
.drawer-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.25em 0.65em; align-items: center; padding: 0.35em 0.1em 0.12em; }
.drawer-body select { flex: 0 1 auto; min-width: 0; margin-left: auto; padding-block: 0.08em; font-size: calc(var(--u) * 0.82); }
.drawer-body .span-all { grid-column: 1 / -1; }
.small-btn { display: inline-flex; align-items: center; gap: 0.2em; padding: 0.14em 0.5em; font-size: calc(var(--u) * 0.82); font-weight: 500; }
.action-btn { display: inline-flex; align-items: center; gap: 0.35em; padding: 0.32em 0.72em; border-radius: 4px; font-size: calc(var(--u) * 0.85); font-weight: 600; line-height: 1.2; cursor: pointer; }
.action-primary { background: color-mix(in srgb, var(--accent) 18%, var(--raised)); border: 1px solid color-mix(in srgb, var(--accent) 62%, var(--line)); color: var(--accent); }
.action-primary:hover { background: color-mix(in srgb, var(--accent) 28%, var(--raised)); border-color: var(--accent); color: var(--text); }
.action-secondary { background: var(--raised); border: 1px solid var(--line2); color: var(--text); }
.action-secondary:hover { background: var(--btn-hover); border-color: var(--silver); }
.choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(7em, 1fr)); gap: 0.18em 0.45em; margin-top: 0.28em; }
.unknown { font-size: calc(var(--u) * 0.8); }
.actions { flex: none; display: flex; gap: 0.3em; }
.actions button { padding: 0.38em 0.65em; font-weight: 500; }
.actions .primary { flex: 1; font-size: calc(var(--u) * 0.94); font-weight: 600; }
.actions .relax-suggested { border-color: color-mix(in srgb, var(--accent) 68%, var(--line)); background: color-mix(in srgb, var(--accent) 16%, var(--raised)); color: var(--accent); font-weight: 600; }
.actions .relax-suggested:hover:not(:disabled) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 24%, var(--raised)); color: var(--text); }
.actions .relax-muted { opacity: 0.68; }
.actions .relax-muted:hover:not(:disabled) { opacity: 1; }

/* Right pane: underline tabs + top 3-zone estimate strip + scrollable listings */
.trade-right { display: flex; flex-direction: column; gap: 0.35em; min-height: 0; padding: 0.35em 0.55em; }
.right-head { display: flex; align-items: center; justify-content: space-between; gap: 0.45em; padding-bottom: 0.25em; border-bottom: 1px solid var(--line); flex: none; }
.sub-tabs { display: flex; align-items: center; gap: 0.75em; }
.sub-tabs button { padding: 0.22em 0.1em; background: transparent; border: none; border-bottom: 2px solid transparent; border-radius: 0; color: var(--muted); font-size: calc(var(--u) * 0.84); font-weight: 500; }
.sub-tabs button:hover:not(.active) { color: var(--text); background: transparent; }
.sub-tabs button.active { color: var(--text); border-bottom-color: var(--silver); background: transparent; }
.guide-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 0.16em; border: 1px solid transparent; border-radius: 4px; background: transparent; color: var(--muted); font-size: calc(var(--u) * 0.86); line-height: 1; cursor: pointer; flex: none; }
.guide-icon-btn:hover, .guide-icon-btn:focus-visible { color: var(--text); background: var(--raised); border-color: var(--line); }
.guide-icon-btn.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--raised)); border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); }

.info-tab, .wiki-tab, .upgrade-tab { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 0.5em; padding: 0.2em 0.1em; }
.info-meta { display: flex; flex-wrap: wrap; gap: 0.45em; font-size: calc(var(--u) * 0.82); color: var(--muted); padding-bottom: 0.3em; border-bottom: 1px solid var(--line); }
.info-group { display: flex; flex-direction: column; gap: 0.18em; }
.info-group-title { font-family: var(--font-display); font-size: calc(var(--u) * 0.98); font-weight: 600; color: var(--muted); letter-spacing: 0.03em; }
.info-row { display: flex; align-items: center; justify-content: space-between; gap: 0.45em; padding: 0.18em 0; border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent); font-size: calc(var(--u) * 0.84); }
.info-text { color: var(--text2); min-width: 0; }
.info-badges { display: inline-flex; align-items: center; gap: 0.25em; flex: none; }
.wiki-body { flex: 1; display: flex; flex-direction: column; gap: 0.45em; }
.wiki-body h3 { margin: 0; font-family: var(--font-display); font-size: calc(var(--u) * 1.15); color: var(--accent); }
.wiki-meta { font-size: calc(var(--u) * 0.84); color: var(--muted); }
.wiki-section { display: flex; flex-direction: column; gap: 0.2em; padding-top: 0.25em; border-top: 1px solid var(--line); }
.wiki-line { font-size: calc(var(--u) * 0.86); color: var(--text2); }
.wiki-open { align-self: flex-start; display: inline-flex; align-items: center; gap: 0.4em; padding: 0.4em 0.85em; font-size: calc(var(--u) * 0.88); font-weight: 600; }
.upgrade-bumps { display: flex; align-items: center; gap: 0.3em; flex-wrap: wrap; }
.upgrade-bump-label { font-size: calc(var(--u) * 0.82); color: var(--muted); margin-right: 0.15em; }
.upgrade-bump-btn { padding: 0.18em 0.52em; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--text2); font-size: calc(var(--u) * 0.8); font-weight: 600; font-variant-numeric: tabular-nums; }
.upgrade-bump-btn.active { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--field)); color: var(--accent); }
.upgrade-row { cursor: pointer; }
.upgrade-check { display: inline-flex; align-items: center; gap: 0.42em; min-width: 0; }
.upgrade-row.off .info-text { color: var(--muted); }
.upgrade-row.off .upgrade-target { color: var(--muted); font-weight: 500; }
.upgrade-row.dim { opacity: 0.55; }
.upgrade-row.dim:hover { opacity: 0.88; }
.upgrade-target { flex: none; font-size: calc(var(--u) * 0.82); font-weight: 600; color: var(--accent); font-variant-numeric: tabular-nums; white-space: nowrap; }
.upgrade-actions { display: flex; flex-wrap: wrap; gap: 0.4em; }

/* Top 3-zone Estimated Value capsule (above search listings) */
.estimate-card { position: relative; z-index: 6; flex: none; padding: 0.45em 0.7em; border-radius: 4px; background: var(--raised); border: 1px solid var(--line); }
.est-strip { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 0.75em; text-align: left; }
.est-own { display: flex; flex-direction: column; gap: 0.35em; align-items: flex-start; }
.est-zone-val { display: flex; flex-direction: column; line-height: 1.1; }
.est-label { font-size: calc(var(--u) * 0.72); color: var(--muted); }
.est-value { font-family: var(--font-display); font-size: calc(var(--u) * 1.24); font-weight: 700; color: var(--accent); font-variant-numeric: tabular-nums; white-space: nowrap; }
.est-zone-range { display: flex; flex-direction: column; gap: 0.12em; padding-left: 0.7em; border-left: 1px solid var(--line); min-width: 0; line-height: 1.2; }
.est-range-val { font-size: calc(var(--u) * 0.8); color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.est-range-val strong { color: var(--text); font-weight: 600; }
.est-range-meta { display: flex; align-items: center; gap: 0.55em; font-size: calc(var(--u) * 0.74); color: var(--muted); font-variant-numeric: tabular-nums; }
.est-zone-rel { display: inline-flex; align-items: center; gap: 0.32em; font-size: calc(var(--u) * 0.8); cursor: help; white-space: nowrap; }
.rel-dot { width: 0.62em; height: 0.62em; border-radius: 50%; border: 1px solid var(--silver); flex: none; }
.rel-dot.high { background: var(--good); }
.rel-dot.medium { background: var(--warn); }
.rel-dot.low { background: var(--bad); }
.est-zone-rel strong.high { color: var(--good); }
.est-zone-rel strong.medium { color: var(--warn); }
.est-zone-rel strong.low { color: var(--bad); }
.est-popover { display: none; position: absolute; top: calc(100% + 6px); right: 0; z-index: 30; min-width: 15.5em; max-width: 21em; padding: 0.56em 0.74em; border-radius: 5px; background: var(--field); border: 1px solid var(--line2); box-shadow: 0 8px 24px var(--lead-solid); pointer-events: none; }
.estimate-card:hover .est-popover { display: flex; flex-direction: column; gap: 0.32em; }
.est-pop-hint { font-size: calc(var(--u) * 0.84); color: var(--text2); line-height: 1.32; }
.est-conv-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75em; padding: 0.26em 0.48em; border-radius: 4px; font-size: calc(var(--u) * 0.95); font-variant-numeric: tabular-nums; color: var(--text); }
.est-conv-row + .est-conv-row { border-top: 1px solid var(--line); }
.est-conv-row.highlight { background: color-mix(in srgb, var(--accent) 22%, var(--field)); color: var(--accent); font-weight: 700; }
.est-conv-row.highlight strong { color: var(--accent); }
.est-conv-side { display: inline-flex; align-items: center; gap: 0.3em; white-space: nowrap; }
.est-conv-side img { width: 1.48em; height: 1.48em; object-fit: contain; }
.est-conv-arrow { color: var(--muted); font-size: 0.95em; }
.ninja-link { display: inline-flex; align-items: center; background: none; padding: 0.16em; color: var(--text2); border-radius: 4px; }
.ninja-link:hover { color: var(--accent); }
.est-trend.up strong { color: var(--good); }
.est-trend.down strong { color: var(--bad); }
.est-note { font-size: calc(var(--u) * 0.78); color: var(--muted); }
.trade-right .total { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 0.2em; font-size: calc(var(--u) * 0.82); font-weight: 600; padding: 0 0.1em; font-variant-numeric: tabular-nums; }
.trade-right .sub { font-weight: 400; color: var(--muted); font-size: calc(var(--u) * 0.78); }
.trade-right .sale-tag { margin-left: auto; }
.trade-right .stale { color: var(--warn); font-weight: 500; }
.results-scroll { flex: 1; min-height: 0; overflow-y: auto; }
.empty-box { display: flex; flex-direction: column; align-items: flex-start; gap: 0.45em; padding: 0.65em 0.45em; }
.empty-actions { display: flex; flex-wrap: wrap; gap: 0.35em; }
.flex-chip { margin-left: 0.4em; padding: 0.06em 0.42em; border-radius: 4px; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 16%, var(--field)); color: var(--accent); font-size: calc(var(--u) * 0.74); font-weight: 600; vertical-align: 0.04em; }
.empty { padding: 0.65em 0.45em; color: var(--text2); font-size: calc(var(--u) * 0.88); font-weight: 400; }
.empty-box .empty { padding: 0; }
.right-foot { flex: none; margin-top: auto; display: flex; flex-direction: column; gap: 0.22em; }
.rate-bar { flex: none; display: flex; justify-content: flex-end; padding-top: 0.25em; border-top: 1px solid var(--line); }
.rate-pill { display: inline-flex; align-items: center; gap: 0.38em; font-size: calc(var(--u) * 0.76); font-weight: 400; color: var(--text2); font-variant-numeric: tabular-nums; }
.rate-pill .dot { width: 0.52em; height: 0.52em; border-radius: 50%; background: var(--good); }
.rate-pill.warn .dot { background: var(--warn); }
.rate-pill.warn { color: var(--warn); }
.rate-pill.bad .dot { background: var(--bad); }
.rate-pill.bad { color: var(--bad); font-weight: 600; }

.exchange-drawer { flex: none; border-top: 1px solid var(--line); padding-top: 0.22em; }
.exchange-toggle {
  display: flex;
  align-items: center;
  gap: 0.32em;
  width: 100%;
  padding: 0.16em 0.3em;
  background: transparent;
  border-radius: 4px;
  color: var(--text2);
  font-size: calc(var(--u) * 0.76);
  font-weight: 500;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.exchange-toggle:hover { background: var(--raised); color: var(--text); }
.exchange-toggle .ex-title { color: var(--muted); font-weight: 600; flex: none; }
.exchange-toggle .ex-summary { display: inline-flex; align-items: center; gap: 0.28em; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.exchange-toggle .ex-dot { color: var(--muted); }
.exchange-toggle .ex-best { color: var(--good); font-weight: 600; }
.exchange-toggle .ex-save { margin-left: auto; flex: none; color: var(--good); font-weight: 600; white-space: nowrap; }
.exchange-body { display: flex; flex-direction: column; gap: 0.18em; margin-top: 0.22em; padding: 0.32em 0.42em; border-radius: 4px; background: var(--field); border: 1px solid var(--line); }
.exchange-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; padding: 0.14em 0.28em; border-radius: 3px; font-size: calc(var(--u) * 0.8); font-variant-numeric: tabular-nums; }
.exchange-row.best { background: color-mix(in srgb, var(--good) 10%, var(--field)); }
.exchange-row .ex-cur { display: inline-flex; align-items: center; gap: 0.32em; color: var(--text2); }
.exchange-row .ex-cur img { width: 1.2em; height: 1.2em; object-fit: contain; flex: none; }
.exchange-row .ex-val { display: inline-flex; align-items: center; gap: 0.35em; color: var(--text); white-space: nowrap; }
.exchange-row .ex-val strong { font-weight: 700; }
.exchange-row .ex-eq { font-size: calc(var(--u) * 0.74); color: var(--muted); }
.exchange-row .ex-tag { padding: 0.02em 0.36em; border-radius: 3px; font-size: calc(var(--u) * 0.68); font-weight: 700; line-height: 1.2; }
.exchange-row .ex-tag.buy { background: color-mix(in srgb, var(--info) 20%, var(--field)); color: var(--info); }
.exchange-row .ex-tag.sell { background: color-mix(in srgb, var(--good) 22%, var(--field)); color: var(--good); }
.exchange-foot { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; padding-top: 0.16em; border-top: 1px solid var(--line); font-size: calc(var(--u) * 0.72); color: var(--muted); }

.unid-box { flex: none; display: flex; flex-direction: column; gap: 0.24em; padding: 0.36em 0.52em; border-radius: 6px; background: var(--pane); border: 1px solid var(--line); font-variant-numeric: tabular-nums; }
.unid-head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5em; }
.unid-title { font-size: calc(var(--u) * 0.76); font-weight: 600; color: var(--warn); }
.unid-sub { font-size: calc(var(--u) * 0.72); color: var(--muted); }
.unid-list { display: flex; flex-direction: column; gap: 0.14em; }
.unid-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; padding: 0.12em 0.24em; border-radius: 4px; background: var(--field); font-size: calc(var(--u) * 0.82); }
.unid-name { color: var(--text); font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.unid-price { display: inline-flex; align-items: center; gap: 0.36em; color: var(--text); white-space: nowrap; flex: none; }
.unid-price strong { font-weight: 700; }
</style>
