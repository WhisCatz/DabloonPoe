<script setup lang="ts">
// The listings of a trade site search: price, age, seller, the listed item on request, a link to the
// trade site and, once the user turned it on, the site's Travel to Hideout. The price check and Advanced Trading show the same.
import { computed, nextTick, onUnmounted, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { tierClass } from "../glass";
import { readable } from "../readable-color";
import { t } from "../i18n";
import { hasScores, listingLinePoints, listingScore, verdict, type ItemRules } from "../item/item-rules";
import { listingItemMetrics, parsedItemMetrics, upgradeDiffs } from "../item/compare-effects";
import { age, currencyIcon, currencyName } from "../item/listing";
import type { ListingItem, ListingLine, ListingRarity, ListingSection } from "../item/listing-item";
import type { ParsedItem } from "../item/parser";
import { statKey } from "../item/stat-key";
import { collapseSameSellerListings, shownAmount, type Listing } from "../item/trade-listing";
import { convertPrice, fmtPrice, type BallparkConversion } from "../item/ballpark";
import { modData } from "../mod-data";
import { prices } from "../prices";

const props = defineProps<{
  listings: Listing[];
  league: string;
  /** The search as it is now. */
  query: () => object;
  /** Item check rules with points: each listing gets its gear score. */
  rules?: ItemRules;
  itemClass?: string;
  /** Verdicts the listings are coloured by (undefined: not coloured). */
  scoreLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** User's PoE account name ("WhisCatz" or "WhisCatz#1234"): highlighted in the list. */
  account?: string;
  /** Normalized stat keys of the user's own item, to highlight comparable stats on listed items. */
  compareStats?: string[];
  /** User's own price-checked item, for inline upgrade comparison pills inside expanded listings. */
  compareItem?: ParsedItem;
  /** Preferred currency to highlight in the hover conversion popover. */
  highlightConversion?: "chaos" | "exalted" | "annul" | "none";
  /** Listing IDs flagged as possible bait lowballs (subtly dimmed with a warning badge). */
  lowballIds?: string[];
}>();
const emit = defineEmits<{ layout: []; error: [text: string] }>();

interface HoveredConversion {
  amount: string;
  currency: string;
  conversions: BallparkConversion[];
  x: number;
  y: number;
  above: boolean;
}
const hoveredConv = ref<HoveredConversion | null>(null);
function showPriceConv(l: Listing, e: MouseEvent) {
  if (l.amount === undefined || l.amount <= 0 || !l.currency) {
    hoveredConv.value = null;
    return;
  }
  const conversions = convertPrice(l.amount, l.currency, prices.snapshot);
  if (!conversions.length) {
    hoveredConv.value = null;
    return;
  }
  const target = e.currentTarget as HTMLElement | null;
  const row = target?.closest("tr");
  const amtCell = row?.querySelector("td.amount") ?? target;
  const curCell = row?.querySelector("td.currency") ?? target;
  const aRect = amtCell?.getBoundingClientRect();
  const cRect = curCell?.getBoundingClientRect();
  const left = aRect && cRect ? (aRect.left + cRect.right) / 2 : e.clientX;
  const bottom = aRect ? aRect.bottom : e.clientY;
  const top = aRect ? aRect.top : e.clientY;
  const above = bottom + 150 > window.innerHeight && top > 150;
  hoveredConv.value = {
    amount: fmtPrice(l.amount),
    currency: l.currency,
    conversions,
    x: Math.max(108, Math.min(window.innerWidth - 108, left)),
    y: above ? top - 6 : bottom + 6,
    above,
  };
}
function hidePriceConv() {
  hoveredConv.value = null;
}
onUnmounted(hidePriceConv);

const ownMetrics = computed(() => (props.compareItem ? parsedItemMetrics(props.compareItem, modData) : undefined));
const metricsOf = (l: { item?: ListingItem }) => (l.item ? listingItemMetrics(l.item, modData) : undefined);
const listingDiffs = (l: { item?: ListingItem }) => {
  const m = metricsOf(l);
  if (!m || !ownMetrics.value) return [];
  return upgradeDiffs(m, ownMetrics.value).filter((d) => d.diff !== 0);
};
const signedDiff = (n: number, unit = "") => `${n > 0 ? "+" : ""}${n}${unit}`;

const compareSet = computed(() => new Set(props.compareStats ?? []));
const isSimilarStat = (text: string) => compareSet.value.size > 0 && compareSet.value.has(statKey(text));
const lowballSet = computed(() => new Set(props.lowballIds ?? []));
const isLowball = (l: { id: string }) => lowballSet.value.has(l.id);

const RARITY_SHORT: Record<ListingRarity, string> = { Normal: "N", Magic: "M", Rare: "R", Unique: "U" };
const rarityClass = (r?: ListingRarity) => (r ? `rar-${r.toLowerCase()}` : "");

interface GroupedListingLine {
  text: string;
  tier?: string;
  kind: ListingSection["kind"];
  pts?: number;
  similar: boolean;
}
interface ListingGroup {
  id: string;
  title: string;
  lines: GroupedListingLine[];
}

/** Groups a listed item's modifiers into Enchantments, Runes, Implicit, Prefixes, Suffixes, and Other. */
function groupedMods(l: { item?: ListingItem }): ListingGroup[] {
  if (!l.item) return [];
  const pts = linePoints(l);
  const buckets: Record<string, GroupedListingLine[]> = {
    enchant: [],
    rune: [],
    implicit: [],
    prefix: [],
    suffix: [],
    other: [],
  };
  l.item.sections.forEach((s, si) => {
    let lastSide: "prefix" | "suffix" | "other" = "other";
    s.lines.forEach((m: ListingLine, i: number) => {
      const entry: GroupedListingLine = {
        text: m.text,
        tier: m.tier,
        kind: s.kind,
        pts: pts[si]?.[i] ?? undefined,
        similar: isSimilarStat(m.text),
      };
      if (s.kind === "enchant" || s.kind === "rune" || s.kind === "implicit") {
        buckets[s.kind].push(entry);
      } else {
        if (m.tier && /^P/i.test(m.tier)) lastSide = "prefix";
        else if (m.tier && /^S/i.test(m.tier)) lastSide = "suffix";
        else if (m.tier) lastSide = "other";
        buckets[lastSide].push(entry);
      }
    });
  });
  const order: [string, string][] = [
    ["enchant", "Enchantments"],
    ["rune", "Runes"],
    ["implicit", "Implicit"],
    ["prefix", "Prefixes"],
    ["suffix", "Suffixes"],
    ["other", "Modifiers"],
  ];
  return order.filter(([id]) => buckets[id].length).map(([id, title]) => ({ id, title, lines: buckets[id] }));
}

/** True when a listing belongs to the user's configured account. */
function isMine(l: Listing): boolean {
  const mine = props.account?.trim().toLowerCase();
  if (!mine) return false;
  const mineBase = mine.replace(/#\d+$/, "");
  const acc = l.account.trim().toLowerCase();
  const seller = l.seller.trim().toLowerCase();
  return acc === mine || seller === mine || seller === mineBase;
}

/** A listing's gear score (undefined: no points apply, or the score is off). */
const scoreOf = (l: { item?: ListingItem }) => (props.rules && l.item ? listingScore(l.item.sections, props.itemClass ?? "", props.rules) : undefined);
/** Each line's points of a listing (for the opened item). */
const linePoints = (l: { item?: ListingItem }) => (props.rules && l.item ? listingLinePoints(l.item.sections, props.itemClass ?? "", props.rules) : []);
const showScores = computed(() => !!props.rules && hasScores(props.rules));
/** A listing's verdict (its colour; the worst one dimmed). */
const verdictOf = (l: { item?: ListingItem }) => {
  const s = scoreOf(l);
  return s === undefined || !props.scoreLevels ? undefined : verdict(s, props.scoreLevels);
};
function scoreClass(l: Listing) {
  const v = verdictOf(l);
  return { dim: v?.listing === "dim", mine: isMine(l) };
}
/** The verdict's colour on the score badge. */
function scoreStyle(l: { item?: ListingItem }) {
  const v = verdictOf(l);
  return v ? { "--verdict": readable(v.color) } : {};
}

/** Listings collapsed per seller so duplicate/adjacent same-seller spam shows as one row with ×N. */
const displayListings = computed(() => collapseSameSellerListings(props.listings));

/** The listings whose item is shown under their row. */
const opened = ref<Record<string, boolean>>({});
function toggleItem(l: Listing) {
  opened.value[l.id] = !opened.value[l.id];
  nextTick(() => emit("layout"));
}
</script>

<template>
  <table class="listings">
    <template v-for="l in displayListings" :key="l.id">
    <tr :class="{ open: opened[l.id], lowball: isLowball(l), ...scoreClass(l) }" :style="scoreStyle(l)">
      <td v-if="showScores" class="score" :title="verdictOf(l) ? `${t(verdictOf(l)!.label)} · ${t('Gear score of this listing, by your item check points')}` : t('Gear score of this listing, by your item check points')">{{ scoreOf(l) ?? "–" }}</td>
      <td
        class="amount price-cell"
        :title="l.amount === undefined || shownAmount(l.amount) === l.amount ? undefined : String(l.amount)"
        @mouseenter="showPriceConv(l, $event)"
        @mouseleave="hidePriceConv"
      >{{ l.amount === undefined ? "–" : shownAmount(l.amount) }}</td>
      <td
        class="currency price-cell"
        @mouseenter="showPriceConv(l, $event)"
        @mouseleave="hidePriceConv"
      >
        <template v-if="l.amount === undefined">{{ t("No price") }}</template>
          <template v-else><img v-if="currencyIcon(l.currency)" :src="currencyIcon(l.currency)" alt="" />{{ currencyName(l.currency) }}</template>
      </td>
      <td class="age">{{ age(l.indexed) }}</td>
      <td class="seller" :title="l.listedTimes > 1 ? `${l.seller} (×${l.listedTimes})` : l.seller">
        <span v-if="l.item?.rarity" class="rarity-pill mini" :class="rarityClass(l.item.rarity)" :title="t(l.item.rarity)">{{ RARITY_SHORT[l.item.rarity] }}</span><span v-if="isMine(l)" class="you-badge">{{ t("YOU") }}</span><span v-if="isLowball(l)" class="lowball-badge" :title="t('Possible bait lowball — excluded from estimate')">{{ t("Low?") }}</span><span v-if="l.listedTimes > 1" class="repeat-badge" :title="t('Listed {n} times by this seller', { n: l.listedTimes })">×{{ l.listedTimes }}</span><span v-if="l.instant" class="instant" :title="t('Instant Buyout')">⚡</span>{{ l.seller }}
      </td>
      <td class="go">
        <button
          v-if="l.item"
          class="see"
          :class="{ on: opened[l.id] }"
          :title="t(opened[l.id] ? 'Hide the item' : 'Show the item')"
          @click="toggleItem(l)"
        >
          <AppIcon name="eye" style="width:13px;height:13px" />
        </button>
      </td>
    </tr>
    <tr v-if="opened[l.id] && l.item" class="item">
      <td :colspan="showScores ? 6 : 5">
        <div class="listed">
          <p class="title">
            <span v-if="l.item.rarity" class="rarity-pill" :class="rarityClass(l.item.rarity)">{{ t(l.item.rarity) }}</span>
            <span v-if="l.item.name">{{ l.item.name }} · </span>{{ l.item.base }}
            <span v-if="l.item.ilvl" class="ilvl">{{ t("ilvl {n}", { n: l.item.ilvl }) }}</span>
          </p>
          <div v-if="metricsOf(l)?.dps" class="dps-bar">
            <span class="dps-chip total">{{ t("Total DPS") }} <strong>{{ metricsOf(l)!.dps }}</strong></span>
            <span v-if="metricsOf(l)!.pdps" class="dps-chip">{{ t("Phys") }} <strong>{{ metricsOf(l)!.pdps }}</strong></span>
            <span v-if="metricsOf(l)!.edps" class="dps-chip">{{ t("Ele") }} <strong>{{ metricsOf(l)!.edps }}</strong></span>
            <span v-if="metricsOf(l)!.cdps" class="dps-chip">{{ t("Chaos") }} <strong>{{ metricsOf(l)!.cdps }}</strong></span>
          </div>
          <p v-for="(p, i) in l.item.properties" :key="'p' + i" class="prop">{{ p }}</p>
          <p v-if="scoreOf(l) !== undefined" class="listed-score" :style="scoreStyle(l)">
            {{ t("Gear score") }} {{ scoreOf(l) }}<template v-if="verdictOf(l)"> · {{ t(verdictOf(l)!.label) }}</template>
          </p>
          <div v-if="listingDiffs(l).length" class="upgrade-bar" :title="t('This listing compared to your item')">
            <span
              v-for="d in listingDiffs(l)"
              :key="d.id"
              class="upgrade-pill"
              :class="{ up: d.diff > 0, down: d.diff < 0 }"
            >{{ t(d.label) }}: {{ signedDiff(d.diff, d.unit) }}</span>
          </div>
          <div v-for="g in groupedMods(l)" :key="g.id" class="mods">
            <p class="mod-group-head">{{ t(g.title) }}</p>
            <p v-for="(m, i) in g.lines" :key="i" :class="[m.kind, { 'same-stat': m.similar }]" :title="m.similar ? t('Comparable stat to your item') : undefined">
              <span v-if="m.tier" class="tier" :class="tierClass(m.tier)">{{ m.tier }}</span>
              <span class="mod-text">{{ m.text }}</span>
              <span v-if="m.pts != null" class="pts">+{{ m.pts }}</span>
            </p>
          </div>
          <p v-if="l.item.corrupted" class="corrupted">{{ t("Corrupted") }}</p>
        </div>
      </td>
    </tr>
    </template>
  </table>
  <Teleport to="body">
    <div
      v-if="hoveredConv"
      class="listing-conv-popover"
      :class="{ above: hoveredConv.above }"
      :style="{ left: `${hoveredConv.x}px`, top: `${hoveredConv.y}px` }"
    >
      <div
        v-for="c in hoveredConv.conversions"
        :key="c.currency"
        class="listing-conv-row"
        :class="{ highlight: (props.highlightConversion ?? 'chaos') === c.currency }"
      >
        <span class="listing-conv-side">
          <strong>{{ hoveredConv.amount }}</strong>
          <img v-if="currencyIcon(hoveredConv.currency)" :src="currencyIcon(hoveredConv.currency)" :alt="currencyName(hoveredConv.currency)" />
          <span v-else>{{ currencyName(hoveredConv.currency) }}</span>
        </span>
        <span class="listing-conv-arrow">⇄</span>
        <span class="listing-conv-side">
          <strong>{{ c.amount }}</strong>
          <img v-if="currencyIcon(c.currency)" :src="currencyIcon(c.currency)" :alt="currencyName(c.currency)" />
          <span v-else>{{ currencyName(c.currency) }}</span>
        </span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.listings { width: 100%; border-collapse: separate; border-spacing: 0 0.18em; margin: -0.18em 0; font-size: calc(var(--u) * 0.9); font-variant-numeric: tabular-nums; table-layout: fixed; }
td { padding: 0.14em 0.32em; background: var(--pane); color: var(--text2); font-weight: 400; }
tr > td:first-child { border-radius: 5px 0 0 5px; }
tr > td:last-child { border-radius: 0 5px 5px 0; }
.amount { text-align: right; color: var(--text); font-size: calc(var(--u) * 0.98); font-weight: 700; width: 2.8em; }
.currency { white-space: nowrap; width: 4.5em; overflow: hidden; text-overflow: ellipsis; }
.currency img { width: 1.3em; height: 1.3em; vertical-align: -0.28em; margin-right: 0.2em; }
.age { color: var(--muted); white-space: nowrap; font-size: calc(var(--u) * 0.84); width: 3.4em; }
.seller { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rarity-pill { display: inline-block; margin-right: 0.32em; padding: 0.02em 0.38em; border-radius: 4px; border: 1px solid var(--line2); background: var(--field); color: var(--text2); font-size: calc(var(--u) * 0.7); font-weight: 700; letter-spacing: 0.02em; vertical-align: 0.06em; }
.rarity-pill.mini { padding: 0.01em 0.28em; margin-right: 0.24em; font-size: calc(var(--u) * 0.66); }
.rarity-pill.rar-normal { color: var(--text2); border-color: var(--line2); }
.rarity-pill.rar-magic { color: var(--current-mods); border-color: var(--current-mods); }
.rarity-pill.rar-rare { color: var(--accent); border-color: var(--accent); }
.rarity-pill.rar-unique { color: var(--warn); border-color: var(--warn); }
.you-badge { display: inline-block; margin-right: 0.25em; padding: 0.02em 0.32em; border-radius: 4px; background: var(--accent); color: var(--main-ink); font-size: calc(var(--u) * 0.68); font-weight: 700; vertical-align: 0.06em; }
.lowball-badge { display: inline-block; margin-right: 0.25em; padding: 0.02em 0.32em; border-radius: 4px; border: 1px solid var(--warn); background: color-mix(in srgb, var(--warn) 16%, var(--field)); color: var(--warn); font-size: calc(var(--u) * 0.66); font-weight: 600; vertical-align: 0.06em; }
.repeat-badge { display: inline-block; margin-right: 0.25em; padding: 0.02em 0.32em; border-radius: 4px; border: 1px solid var(--line2); background: var(--field); color: var(--text2); font-size: calc(var(--u) * 0.66); font-weight: 600; vertical-align: 0.06em; }
.instant { margin-right: 0.15em; }
.go { width: 2.3em; text-align: right; white-space: nowrap; }
.go button { padding: 0.24em 0.45em; line-height: 1; vertical-align: middle; }
/* Mellow tinted verdict badge; a dimmed listing keeps a quieter hairline outline and muted text. */
tr > td.score { width: 2.7em; border-radius: 9px 3px 3px 9px; background: color-mix(in srgb, var(--verdict, var(--muted)) 16%, var(--field)); color: var(--verdict, var(--text)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--verdict, var(--muted)) 42%, var(--line)); font-weight: 700; text-align: center; }
tr.lowball > td { opacity: 0.65; }
tr.dim > td { background: color-mix(in srgb, var(--page) var(--glass), transparent); color: var(--muted); }
tr.dim > td.amount { font-weight: 500; }
tr.dim > td.score { background: var(--field); color: color-mix(in srgb, var(--verdict, var(--muted)) 80%, var(--muted)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--verdict, var(--muted)) 35%, var(--line)); }
tr.mine > td { background: var(--info-pane); color: var(--text); }
tr.mine > td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
tr.item > td { padding: 0; background: none; }
.listed { background: var(--info-pane); border-radius: 5px 5px 12px 12px; padding: 0.55em 0.95em; }
.listed p { margin: 0; line-height: 1.3; }
.listed .title { font-size: calc(var(--u) * 1.04); font-weight: 600; color: var(--text); }
.listed .ilvl { margin-left: 0.4em; font-weight: 400; font-size: 0.87em; }
.listed .mods { margin-top: 0.38em; color: var(--current-mods); }
.listed .mod-group-head { font-size: calc(var(--u) * 0.72); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); margin-bottom: 0.14em; }
.listed .mods p:not(.mod-group-head) { display: flex; align-items: center; gap: 0.5em; padding: 0.08em 0.28em; border-radius: 4px; }
.listed .mods p + p { margin-top: 0.14em; }
.listed .mods p.fractured { color: var(--fractured); }
.listed .mods p.desecrated { color: var(--abyssal); }
.listed .mods p.same-stat { background: color-mix(in srgb, var(--accent) 16%, transparent); box-shadow: inset 2px 0 0 var(--accent); color: var(--text); }
.listed .mod-text { flex: 1; min-width: 0; }
.listed .tier { height: 1.65em; min-width: 1.65em; }
.listed .corrupted { margin-top: 0.22em; color: var(--bad); font-weight: 600; }
.listed-score { color: var(--verdict, var(--muted)); font-weight: 600; }
.listed .dps-bar { display: flex; flex-wrap: wrap; gap: 0.28em; margin: 0.28em 0 0.22em; }
.listed .dps-chip { padding: 0.08em 0.42em; border-radius: 5px; background: var(--raised); border: 1px solid var(--line); font-size: calc(var(--u) * 0.8); color: var(--text2); }
.listed .dps-chip.total { border-color: var(--accent); color: var(--text); }
.listed .dps-chip strong { color: var(--text); font-weight: 700; }
.listed .upgrade-bar { display: flex; flex-wrap: wrap; gap: 0.26em; margin: 0.32em 0 0.14em; }
.listed .upgrade-pill { padding: 0.08em 0.44em; border-radius: 5px; font-size: calc(var(--u) * 0.78); font-weight: 600; border: 1px solid var(--line); background: var(--field); color: var(--text2); }
.listed .upgrade-pill.up { border-color: var(--good); background: color-mix(in srgb, var(--good) 16%, var(--field)); color: var(--good); }
.listed .upgrade-pill.down { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 14%, var(--field)); color: var(--bad); }
.listed .pts { margin-left: auto; color: var(--good); font-weight: 600; }
.risk { margin: 0; font-size: calc(var(--u) * 0.9); }
.price-cell { cursor: default; }
.listing-conv-popover {
  position: fixed;
  transform: translateX(-50%);
  z-index: 9999;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 0.28em;
  min-width: 14em;
  padding: 0.54em 0.68em;
  border-radius: 7px;
  background: var(--field);
  border: 1px solid var(--line2);
  box-shadow: 0 10px 28px var(--lead-solid);
  font-family: var(--font);
  font-variant-numeric: tabular-nums;
}
.listing-conv-popover.above { transform: translate(-50%, -100%); }
.listing-conv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75em;
  padding: 0.26em 0.48em;
  border-radius: 5px;
  font-size: calc(var(--u, 1em) * 0.96);
  color: var(--text);
}
.listing-conv-row + .listing-conv-row { border-top: 1px solid var(--line); }
.listing-conv-row.highlight {
  background: color-mix(in srgb, var(--accent) 22%, var(--field));
  box-shadow: inset 2px 0 0 var(--accent);
  color: var(--accent);
  font-weight: 700;
}
.listing-conv-row.highlight strong { color: var(--accent); }
.listing-conv-side { display: inline-flex; align-items: center; gap: 0.3em; white-space: nowrap; }
.listing-conv-side img { width: 1.5em; height: 1.5em; object-fit: contain; }
.listing-conv-arrow { color: var(--muted); font-size: 0.95em; }
</style>
