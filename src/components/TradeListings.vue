<script setup lang="ts">
// The listings of a trade site search: price, age, seller, the listed item on request, a link to the
// trade site and, once the user turned it on, the site's Travel to Hideout. The price check and Advanced Trading show the same.
import { computed, nextTick, ref } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import AppIcon from "./AppIcon.vue";
import { tierClass } from "../glass";
import { readable } from "../readable-color";
import { t } from "../i18n";
import { hasScores, listingLinePoints, listingScore, verdict, type ItemRules } from "../item/item-rules";
import { age, currencyIcon, currencyName } from "../item/listing";
import type { ListingItem } from "../item/listing-item";
import { sellerQuery, shownAmount, type Listing } from "../item/trade-listing";
import { tradeUrl } from "../item/trade";

const props = defineProps<{
  listings: Listing[];
  league: string;
  /** The search as it is now, to open one seller's listings on the trade site. */
  query: () => object;
  /** Item check rules with points: each listing gets its gear score. */
  rules?: ItemRules;
  itemClass?: string;
  /** Verdicts the listings are coloured by (undefined: not coloured). */
  scoreLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** User's PoE account name ("WhisCatz" or "WhisCatz#1234"): highlighted in the list. */
  account?: string;
}>();
const emit = defineEmits<{ layout: []; error: [text: string] }>();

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

/** The listings whose item is shown under their row. */
const opened = ref<Record<string, boolean>>({});
function toggleItem(l: Listing) {
  opened.value[l.id] = !opened.value[l.id];
  nextTick(() => emit("layout"));
}

/**
 * One listing on the trade site: the trade site can't open a single listing, so the search is
 * opened limited to its seller (their item first, with its Travel to Hideout or whisper button).
 */
const openListing = (l: Listing) => openUrl(tradeUrl(sellerQuery(props.query(), l.account), props.league));
</script>

<template>
  <table class="listings">
    <template v-for="l in listings" :key="l.id">
    <tr :class="{ open: opened[l.id], ...scoreClass(l) }" :style="scoreStyle(l)">
      <td v-if="showScores" class="score" :title="verdictOf(l) ? `${t(verdictOf(l)!.label)} · ${t('Gear score of this listing, by your item check points')}` : t('Gear score of this listing, by your item check points')">{{ scoreOf(l) ?? "–" }}</td>
      <td class="amount" :title="l.amount === undefined || shownAmount(l.amount) === l.amount ? undefined : String(l.amount)">{{ l.amount === undefined ? "–" : shownAmount(l.amount) }}</td>
      <td class="currency">
        <template v-if="l.amount === undefined">{{ t("No price") }}</template>
          <template v-else><img v-if="currencyIcon(l.currency)" :src="currencyIcon(l.currency)" alt="" />{{ currencyName(l.currency) }}</template>
      </td>
      <td class="age">{{ age(l.indexed) }}</td>
      <td class="seller" :title="l.seller">
        <span v-if="isMine(l)" class="you-badge">{{ t("YOU") }}</span><span v-if="l.instant" class="instant" :title="t('Instant Buyout')">⚡</span>{{ l.seller }}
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
        <button
          :title="t('Open on the trade site, to see the item or travel to the seller\'s hideout')"
          @click="openListing(l)"
        >
          <AppIcon name="external-link" />
        </button>
      </td>
    </tr>
    <tr v-if="opened[l.id] && l.item" class="item">
      <td :colspan="showScores ? 6 : 5">
        <div class="listed">
          <p class="title">
            <span v-if="l.item.name">{{ l.item.name }} · </span>{{ l.item.base }}
            <span v-if="l.item.ilvl" class="ilvl">{{ t("ilvl {n}", { n: l.item.ilvl }) }}</span>
          </p>
          <p v-if="l.note" class="prop">{{ t("Seller's note: {note}", { note: l.note }) }}</p>
          <p v-for="(p, i) in l.item.properties" :key="'p' + i" class="prop">{{ p }}</p>
          <p v-if="scoreOf(l) !== undefined" class="listed-score" :style="scoreStyle(l)">
            {{ t("Gear score") }} {{ scoreOf(l) }}<template v-if="verdictOf(l)"> · {{ t(verdictOf(l)!.label) }}</template>
          </p>
          <div v-for="(s, si) in l.item.sections" :key="s.kind" class="mods" :class="s.kind">
            <p v-for="(m, i) in s.lines" :key="i">
              <span v-if="m.tier" class="tier" :class="tierClass(m.tier)">{{ m.tier }}</span>{{ m.text }}
              <span v-if="linePoints(l)[si]?.[i] != null" class="pts">+{{ linePoints(l)[si][i] }}</span>
            </p>
          </div>
          <p v-if="l.item.corrupted" class="corrupted">{{ t("Corrupted") }}</p>
        </div>
      </td>
    </tr>
    </template>
  </table>
</template>

<style scoped>
.listings { width: 100%; border-collapse: separate; border-spacing: 0 0.18em; margin: -0.18em 0; font-size: calc(var(--u) * 0.91); font-variant-numeric: tabular-nums; }
td { padding: 0.14em 0.4em; background: var(--pane); color: var(--text2); font-weight: 400; }
tr > td:first-child { border-radius: 5px 0 0 5px; }
tr > td:last-child { border-radius: 0 5px 5px 0; }
.amount { text-align: right; color: var(--text); font-size: calc(var(--u) * 1.0); font-weight: 700; width: 3em; }
.currency { white-space: nowrap; }
.currency img { width: 1.35em; height: 1.35em; vertical-align: -0.3em; margin-right: 0.25em; }
.age { color: var(--muted); white-space: nowrap; font-size: calc(var(--u) * 0.86); }
.seller { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.you-badge { display: inline-block; margin-right: 0.3em; padding: 0.02em 0.35em; border-radius: 4px; background: var(--accent); color: var(--main-ink); font-size: calc(var(--u) * 0.7); font-weight: 700; vertical-align: 0.06em; }
.instant { margin-right: 0.2em; }
.go { width: 7.2em; text-align: right; white-space: nowrap; }
.go button { padding: 0.26em 0.52em; line-height: 1; vertical-align: middle; }
.go button + button { margin-left: 0.2em; }
/* The verdict's colour fills the score; a dimmed listing keeps a hollow one and readable greys. */
tr > td.score { width: 3.1em; border-radius: 9px 3px 3px 9px; background: var(--verdict, var(--muted)); color: var(--sel-ink); font-weight: 700; text-align: center; }
tr.dim > td { background: color-mix(in srgb, var(--page) var(--glass), transparent); color: var(--muted); }
tr.dim > td.amount { font-weight: 500; }
tr.dim > td.score { background: var(--field); color: var(--verdict); box-shadow: inset 0 0 0 2px var(--verdict); }
tr.mine > td { background: var(--info-pane); color: var(--text); }
tr.mine > td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
tr.item > td { padding: 0; background: none; }
.listed { background: var(--info-pane); border-radius: 5px 5px 12px 12px; padding: 0.55em 0.95em; }
.listed p { margin: 0; line-height: 1.3; }
.listed .title { font-size: calc(var(--u) * 1.04); font-weight: 600; color: var(--text); }
.listed .ilvl { margin-left: 0.4em; font-weight: 400; font-size: 0.87em; }
.listed .mods { margin-top: 0.38em; color: var(--current-mods); }
.listed .mods p { display: flex; align-items: center; gap: 0.55em; }
.listed .mods p + p { margin-top: 0.18em; }
.listed .mods.fractured { color: var(--fractured); }
.listed .mods.desecrated { color: var(--abyssal); }
.listed .tier { height: 1.75em; min-width: 1.75em; }
.listed .tier.t1 { height: 1.48em; min-width: 1.48em; }
.listed .corrupted { margin-top: 0.22em; color: var(--bad); font-weight: 600; }
.listed-score { color: var(--verdict, var(--muted)); font-weight: 600; }
.listed .pts { margin-left: auto; color: var(--good); font-weight: 600; }
.risk { margin: 0; font-size: calc(var(--u) * 0.9); }
</style>
