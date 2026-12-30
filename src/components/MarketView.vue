<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Currency, essences, fragments, soul cores, runes…: items priced by name via poe.ninja,
// paired with GGG's hourly direct Currency Exchange rates when available.
import { computed, nextTick, onMounted, watch } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ParsedItem } from "../item/parser";
import { currencyIcon } from "../item/listing";
import { compareExchangePairs, formatExchangeRate } from "../item/exchange-pairs";
import { CATEGORY_NAMES, ninjaUrl, priceLabel, prices, valueLabel } from "../prices";
import { t } from "../i18n";

const props = defineProps<{
  item: ParsedItem;
  name: string;
  units?: string[];
  league: string;
}>();
const emit = defineEmits<{ layout: [] }>();
const layout = () => nextTick(() => emit("layout"));

/** This item's page on poe.ninja, in the prices' league. */
const ninjaPage = computed(() => ninjaUrl(props.name));
const units = computed(() => (props.units?.length ? props.units : ["exalted", "divine"]));
const one = computed(() => priceLabel(props.name, units.value));
/** The categories that didn't arrive: the item may be in one of them. */
const missing = computed(() => (prices.snapshot ? (prices.snapshot.missing ?? []) : prices.failed).map((c) => t(CATEGORY_NAMES[c] ?? c)).join(", "));
const stack = computed(() => (props.item.stackSize && props.item.stackSize > 1 ? priceLabel(props.name, units.value, props.item.stackSize) : ""));

/** GGG hourly direct pair rates (Exalted / Chaos / Divine) for this exchangeable item. */
const exchange = computed(() =>
  compareExchangePairs(prices.exchange, props.name, prices.snapshot?.league ?? props.league),
);

// --- Last 7 days (poe.ninja) -------------------------------------------------------------------
const trend = computed(() => prices.snapshot?.trends?.[props.name]);
/** The line: one point a day, from the first day with data. */
const sparkline = computed(() => {
  const days = trend.value?.days ?? [];
  const points = days.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v !== null);
  if (points.length < 2) return "";
  const lo = Math.min(...points.map((p) => p.v));
  const hi = Math.max(...points.map((p) => p.v));
  const span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(days.length - 1, 1)) * 60;
  const y = (v: number) => 18 - ((v - lo) / span) * 16;
  return points.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
});
const change = computed(() => {
  const c = trend.value?.change;
  return c === undefined ? "" : `${c > 0 ? "+" : ""}${Math.round(c)}%`;
});
const volume = computed(() => {
  const raw = trend.value?.volume;
  const s = prices.snapshot;
  if (!raw || !Number.isFinite(raw) || raw <= 0 || !s) return "";
  const divUnit = s.units.divine;
  if (Number.isFinite(divUnit) && divUnit! > 0) {
    const inDiv = raw / divUnit!;
    if (inDiv >= 1) {
      const formatted =
        inDiv >= 100
          ? Math.round(inDiv).toLocaleString("en-US")
          : inDiv >= 10
            ? inDiv.toFixed(1).replace(/\.0$/, "")
            : inDiv.toFixed(2).replace(/\.?0+$/, "");
      return `${formatted} ${t("Divine")}`;
    }
  }
  const exUnit = s.units.exalted;
  if (Number.isFinite(exUnit) && exUnit! > 0) {
    const inEx = raw / exUnit!;
    const formatted =
      inEx >= 100
        ? Math.round(inEx).toLocaleString("en-US")
        : inEx >= 10
          ? inEx.toFixed(1).replace(/\.0$/, "")
          : inEx.toFixed(2).replace(/\.?0+$/, "");
    return `${formatted} ${t("Exalted")}`;
  }
  return valueLabel(raw, units.value);
});

const unitShortName = (name: string) => name.replace(/ Orb$/, "");

onMounted(layout);
watch([one, stack, sparkline, exchange], layout);
</script>

<template>
  <section class="market">
    <header class="item-head">
      <div class="head-top">
        <h2>{{ item.name ?? item.baseType }}</h2>
        <button
          v-if="ninjaPage"
          type="button"
          class="ninja-icon-btn"
          :title="t('Open on poe.ninja ({league})', { league: prices.snapshot?.league ?? league })"
          :aria-label="t('Open on poe.ninja')"
          @click="openUrl(ninjaPage)"
        >
          <AppIcon name="external-link" />
        </button>
      </div>
      <p class="meta">
        {{ item.itemClassLabel ?? item.itemClass }}<span v-if="item.stackSize"> · {{ t("Stack of {n}", { n: item.stackSize }) }}</span>
      </p>
    </header>

    <div v-if="one || exchange" class="market-grid" :class="{ split: !!one && !!exchange }">
      <div v-if="one" class="pane quote">
        <p class="price">
          <span class="label">{{ t("Price") }}</span> <b>{{ one }}</b>
        </p>
        <p v-if="stack" class="price">
          <span class="label">{{ t("The stack ({n})", { n: item.stackSize ?? 0 }) }}</span> <b>{{ stack }}</b>
        </p>
        <p v-if="trend" class="price trend">
          <span class="label">{{ t("Last 7 days") }}</span>
          <svg v-if="sparkline" viewBox="0 0 60 20" width="60" height="20" aria-hidden="true">
            <path :d="sparkline" fill="none" :stroke="trend.change < 0 ? 'var(--bad)' : 'var(--good)'" stroke-width="1.6" stroke-linejoin="round" />
          </svg>
          <b :class="{ down: trend.change < 0 }">{{ change }}</b>
        </p>
        <p v-if="volume" class="price">
          <span class="label">{{ t("Volume an hour") }}</span> <span class="volume">{{ volume }}</span>
        </p>
      </div>

      <div v-if="exchange" class="pane exchange">
        <div class="ex-head">
          <span class="ex-title">{{ t("Currency Exchange") }}</span>
        </div>
        <div
          v-for="r in exchange.rows"
          :key="r.unit"
          class="ex-row"
          :class="{ 'best-sell': r.bestSell, 'best-buy': r.bestBuy }"
          :title="r.equivalentEx ? t('1 × {item} = {rate} {unit} (≈ {eq} ex)', { item: exchange.itemName, rate: r.rateText, unit: r.name, eq: formatExchangeRate(r.equivalentEx) }) : undefined"
        >
          <span class="ex-unit">
            <img v-if="currencyIcon(r.unit)" :src="currencyIcon(r.unit)" :alt="r.name" />
            <span>{{ unitShortName(r.name) }}</span>
          </span>
          <span class="ex-val">
            <strong>{{ r.rateText }}</strong>
            <span v-if="r.bestSell" class="ex-tag sell">{{ t("Sell") }}</span>
            <span v-else-if="r.bestBuy" class="ex-tag buy">{{ t("Buy") }}</span>
          </span>
        </div>
        <p v-if="exchange.spreadFullText && exchange.bestBuy && exchange.bestSell" class="ex-spread">
          {{ t("Buy {buy} · Sell {sell} (+{spread})", { buy: unitShortName(exchange.bestBuy.name), sell: unitShortName(exchange.bestSell.name), spread: exchange.spreadFullText }) }}
        </p>
      </div>
    </div>

    <p v-else class="pane source">
      {{ prices.error && !prices.failed.length ? prices.error : t("No poe.ninja price for this item yet.") }}
      <template v-if="missing">{{ t("Missing for now: {list}. Items of these categories show no price. DabloonPoe asks for them again later.", { list: missing }) }}</template>
    </p>
  </section>
</template>

<style scoped>
.market { display: flex; flex-direction: column; gap: 0.25em; }
.item-head { margin: 0; }
.head-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; }
h2 { font-size: calc(var(--u) * 1.3); min-width: 0; }
.ninja-icon-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 1.85em; height: 1.85em; padding: 0; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--muted); cursor: pointer; }
.ninja-icon-btn:hover { background: var(--btn-hover); border-color: var(--line2); color: var(--text); }
p { margin: 0; }
.meta { color: var(--text); font-size: calc(var(--u) * 0.87); }
.market-grid { display: flex; flex-direction: column; gap: 0.4em; }
.market-grid.split { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 0.45em; align-items: stretch; }
.quote { padding-block: 0.5em; display: flex; flex-direction: column; }
.price { display: flex; align-items: center; gap: 0.5em; padding: 0.12em 0; }
.price .label { color: var(--text2); min-width: 7.4em; font-size: calc(var(--u) * 0.9); }
.price b { color: var(--accent); font-size: calc(var(--u) * 1.08); font-weight: 800; font-variant-numeric: tabular-nums; }
.price.trend b { color: var(--good); }
.price.trend b.down { color: var(--bad); }
.volume { color: var(--text); font-variant-numeric: tabular-nums; }
.source { color: var(--muted); font-size: calc(var(--u) * 0.84); }

.exchange { padding-block: 0.45em; display: flex; flex-direction: column; gap: 0.22em; }
.ex-head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.4em; padding-bottom: 0.18em; border-bottom: 1px solid var(--line); }
.ex-title { font-family: var(--font-display); font-size: calc(var(--u) * 0.96); font-weight: 600; color: var(--text); letter-spacing: 0.02em; }
.ex-window { font-size: calc(var(--u) * 0.74); color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ex-row { display: flex; align-items: center; justify-content: space-between; gap: 0.4em; padding: 0.16em 0.35em; border-radius: 4px; font-size: calc(var(--u) * 0.86); font-variant-numeric: tabular-nums; }
.ex-row.best-sell, .ex-row.best-buy { background: color-mix(in srgb, var(--good) 12%, var(--field)); }
.ex-unit { display: inline-flex; align-items: center; gap: 0.32em; color: var(--text2); min-width: 0; }
.ex-unit img { width: 1.25em; height: 1.25em; object-fit: contain; flex: none; }
.ex-val { display: inline-flex; align-items: center; gap: 0.35em; white-space: nowrap; }
.ex-val strong { color: var(--text); font-weight: 700; }
.ex-row.best-sell .ex-val strong, .ex-row.best-buy .ex-val strong { color: var(--good); }
.ex-tag { padding: 0.02em 0.36em; border-radius: 3px; font-size: calc(var(--u) * 0.68); font-weight: 700; line-height: 1.25; }
.ex-tag.sell { background: color-mix(in srgb, var(--good) 22%, var(--field)); color: var(--good); }
.ex-tag.buy { background: color-mix(in srgb, var(--info) 20%, var(--field)); color: var(--info); }
.ex-spread { margin-top: auto; padding-top: 0.32em; border-top: 1px solid var(--line); font-size: calc(var(--u) * 0.78); color: var(--good); font-weight: 600; font-variant-numeric: tabular-nums; }
.ex-foot { margin-top: auto; padding-top: 0.15em; font-size: calc(var(--u) * 0.72); color: var(--muted); }
</style>
