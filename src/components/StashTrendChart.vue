<script setup lang="ts">
// Full-pane line graph for Stash Value growth/degrowth over time.
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { t } from "../i18n";
import AppIcon from "./AppIcon.vue";
import {
  formatCurrencyName,
  formatSignedCurrencyDelta,
  formatTotalPair,
  type PriceSnapshotLike,
  type StashHistoryRange,
  type StashHistorySummary,
} from "../stash-value";

const props = defineProps<{
  title: string;
  range: StashHistoryRange;
  summary: StashHistorySummary;
  priceSnapshot: PriceSnapshotLike | null | undefined;
}>();

const emit = defineEmits<{
  "update:range": [range: StashHistoryRange];
  close: [];
}>();

const RANGES: { id: StashHistoryRange; label: string }[] = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "all", label: "All" },
];

const chartBox = ref<HTMLElement | null>(null);
const chartWidth = ref(600);
const chartHeight = 204;
const hoveredIndex = ref<number | null>(null);
const gradId = `stash-trend-grad-${Math.random().toString(36).slice(2, 8)}`;

let ro: ResizeObserver | null = null;
onMounted(() => {
  if (!chartBox.value) return;
  chartWidth.value = Math.max(280, Math.floor(chartBox.value.clientWidth || 600));
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) chartWidth.value = Math.max(280, Math.floor(w));
    });
    ro.observe(chartBox.value);
  }
});
onBeforeUnmount(() => {
  ro?.disconnect();
  ro = null;
});

const direction = computed<"up" | "down" | "flat">(() => {
  const eps = (props.priceSnapshot?.units.exalted ?? props.priceSnapshot?.units.chaos ?? 0.01) * 0.05;
  if (props.summary.delta > eps) return "up";
  if (props.summary.delta < -eps) return "down";
  return "flat";
});

const deltaText = computed(() => formatSignedCurrencyDelta(props.summary.delta, props.priceSnapshot, true));
const deltaPctText = computed(() => {
  const p = props.summary.deltaPct;
  if (p === null || !Number.isFinite(p)) return "";
  const rounded = Math.abs(p) >= 10 ? Math.round(p) : Number(p.toFixed(1));
  if (rounded === 0) return "";
  return ` (${rounded > 0 ? "+" : ""}${rounded}%)`;
});

const subtitleText = computed(() => {
  if (props.summary.points.length < 2) return "";
  const from = formatCurrencyName(props.summary.first, props.priceSnapshot, false);
  const to = formatCurrencyName(props.summary.last, props.priceSnapshot, false);
  const rangeLabel = props.range === "all" ? t("all recorded scans") : props.range;
  return t("{from} to {to} across {range}", { from, to, range: rangeLabel });
});

const padL = 62;
const padR = 14;
const padT = 12;
const padB = 24;

interface PlotPoint {
  x: number;
  y: number;
  ts: number;
  value: number;
}

const geometry = computed(() => {
  const pts = props.summary.points;
  const w = chartWidth.value;
  const h = chartHeight;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  if (pts.length < 2) {
    return { coords: [] as PlotPoint[], lineD: "", areaD: "", yTicks: [] as { y: number; label: string }[], xTicks: [] as { x: number; label: string; anchor: string }[] };
  }

  const rawMin = props.summary.low;
  const rawMax = props.summary.high;
  const spread = rawMax - rawMin;
  const padV = Math.max(spread * 0.14, rawMax * 0.04, 0.01);
  const min = Math.max(0, rawMin - padV);
  const max = rawMax + padV;
  const span = max - min || 1;

  const minTs = pts[0]!.ts;
  const maxTs = pts[pts.length - 1]!.ts;
  const tsSpan = maxTs - minTs;

  const coords: PlotPoint[] = pts.map((p, i) => {
    const fracX = tsSpan > 0 ? (p.ts - minTs) / tsSpan : i / (pts.length - 1);
    const x = padL + fracX * plotW;
    const y = padT + plotH - ((p.value - min) / span) * plotH;
    return { x, y, ts: p.ts, value: p.value };
  });

  const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const baselineY = (padT + plotH).toFixed(1);
  const areaD = `${lineD} L${coords[coords.length - 1]!.x.toFixed(1)},${baselineY} L${coords[0]!.x.toFixed(1)},${baselineY} Z`;

  const yTicks = [0, 0.5, 1].map((frac) => {
    const val = min + frac * span;
    const y = padT + plotH - frac * plotH;
    return { y, label: formatCurrencyName(val, props.priceSnapshot, true) };
  });

  const xIndices = pts.length <= 3 ? pts.map((_, i) => i) : [0, Math.floor((pts.length - 1) / 2), pts.length - 1];
  const sameDay = new Date(minTs).toDateString() === new Date(maxTs).toDateString();
  const xTicks = xIndices.map((idx, pos) => {
    const c = coords[idx]!;
    const anchor = pos === 0 ? "start" : pos === xIndices.length - 1 ? "end" : "middle";
    return { x: c.x, label: formatAxisTime(c.ts, sameDay), anchor };
  });

  return { coords, lineD, areaD, yTicks, xTicks };
});

function formatAxisTime(ts: number, sameDay: boolean): string {
  const d = new Date(ts);
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatTooltipTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const hoveredPoint = computed(() => {
  const i = hoveredIndex.value;
  if (i === null) return null;
  const c = geometry.value.coords[i];
  if (!c) return null;
  const prev = i > 0 ? geometry.value.coords[i - 1]! : null;
  const stepDelta = prev ? c.value - prev.value : null;
  const eps = (props.priceSnapshot?.units.exalted ?? props.priceSnapshot?.units.chaos ?? 0.01) * 0.05;
  const stepDir: "up" | "down" | "flat" =
    stepDelta === null ? "flat" : stepDelta > eps ? "up" : stepDelta < -eps ? "down" : "flat";
  const pair = formatTotalPair(c.value, props.priceSnapshot);
  const left = Math.min(Math.max(c.x - 90, 8), Math.max(8, chartWidth.value - 205));
  return {
    coord: c,
    primary: pair.primary,
    secondary: pair.secondary,
    time: formatTooltipTime(c.ts),
    stepDeltaText: stepDelta !== null ? formatSignedCurrencyDelta(stepDelta, props.priceSnapshot, true) : "",
    stepDir,
    left,
  };
});
</script>

<template>
  <div class="pane trend-wrap">
    <div class="trend-head">
      <div class="trend-title-col">
        <div class="trend-title-row">
          <span class="trend-title">{{ title }}</span>
          <span v-if="summary.points.length >= 2" class="trend-delta-badge" :class="direction">
            {{ deltaText }}{{ deltaPctText }}
          </span>
        </div>
        <span v-if="subtitleText" class="trend-sub">{{ subtitleText }}</span>
      </div>

      <div class="trend-actions">
        <div class="range-group" role="group" :aria-label="t('Time range')">
          <button
            v-for="r in RANGES"
            :key="r.id"
            type="button"
            class="range-btn"
            :class="{ active: range === r.id }"
            @click="emit('update:range', r.id)"
          >
            {{ t(r.label) }}
          </button>
        </div>
        <button type="button" class="back-btn" @click="emit('close')">
          <AppIcon name="chevron-left" class="back-icon" />
          <span>{{ t("Items") }}</span>
        </button>
      </div>
    </div>

    <div v-if="summary.points.length < 2" class="trend-empty">
      <p v-if="summary.points.length === 1">
        {{ t("1 snapshot recorded ({val}) — scan again after 5 minutes to plot growth over time.", { val: formatCurrencyName(summary.last, priceSnapshot, false) }) }}
      </p>
      <p v-else>{{ t("Scan this tab at least twice in this range to plot growth over time.") }}</p>
    </div>

    <template v-else>
      <div ref="chartBox" class="chart-stage" @mouseleave="hoveredIndex = null">
        <svg class="trend-svg" :viewBox="`0 0 ${chartWidth} ${chartHeight}`" :height="chartHeight" role="img" :aria-label="title">
          <defs>
            <linearGradient :id="gradId" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" class="grad-stop" :class="direction" stop-opacity="0.22" />
              <stop offset="100%" class="grad-stop" :class="direction" stop-opacity="0.01" />
            </linearGradient>
          </defs>

          <g v-for="(tk, idx) in geometry.yTicks" :key="`y-${idx}`">
            <line
              :x1="padL"
              :y1="tk.y"
              :x2="chartWidth - padR"
              :y2="tk.y"
              class="grid-line"
            />
            <text :x="padL - 8" :y="tk.y + 4" text-anchor="end" class="axis-text">{{ tk.label }}</text>
          </g>

          <text
            v-for="(tk, idx) in geometry.xTicks"
            :key="`x-${idx}`"
            :x="tk.x"
            :y="chartHeight - 5"
            :text-anchor="tk.anchor"
            class="axis-text"
          >
            {{ tk.label }}
          </text>

          <path :d="geometry.areaD" :fill="`url(#${gradId})`" />
          <path :d="geometry.lineD" fill="none" class="line-path" :class="direction" />

          <line
            v-if="hoveredPoint"
            :x1="hoveredPoint.coord.x"
            :y1="padT"
            :x2="hoveredPoint.coord.x"
            :y2="chartHeight - padB"
            class="guide-line"
          />

          <g v-for="(c, i) in geometry.coords" :key="`pt-${i}`">
            <circle
              :cx="c.x"
              :cy="c.y"
              :r="hoveredIndex === i ? 4.5 : 3"
              class="point-dot"
              :class="[direction, { active: hoveredIndex === i }]"
            />
            <circle
              :cx="c.x"
              :cy="c.y"
              r="14"
              class="point-hit"
              @mouseenter="hoveredIndex = i"
              @focus="hoveredIndex = i"
            />
          </g>
        </svg>

        <div v-if="hoveredPoint" class="chart-tooltip" :style="{ left: `${hoveredPoint.left}px` }">
          <div class="tt-val">
            <span>{{ hoveredPoint.primary }}</span>
            <span v-if="hoveredPoint.secondary" class="tt-sec">({{ hoveredPoint.secondary }})</span>
          </div>
          <div class="tt-meta">
            <span>{{ hoveredPoint.time }}</span>
            <span v-if="hoveredPoint.stepDeltaText" class="tt-step" :class="hoveredPoint.stepDir">
              · {{ hoveredPoint.stepDeltaText }}
            </span>
          </div>
        </div>
      </div>

      <div class="trend-stats">
        <div class="stat-box">
          <span class="stat-label">{{ t("Period High") }}</span>
          <span class="stat-val">{{ formatCurrencyName(summary.high, priceSnapshot, false) }}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">{{ t("Period Low") }}</span>
          <span class="stat-val">{{ formatCurrencyName(summary.low, priceSnapshot, false) }}</span>
        </div>
        <div class="stat-box">
          <span class="stat-label">{{ t("Snapshots") }}</span>
          <span class="stat-val">{{ t("{count} recorded", { count: summary.points.length }) }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.trend-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65em;
  padding: 0.65em 0.8em;
}
.trend-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5em 0.75em;
}
.trend-title-col {
  display: flex;
  flex-direction: column;
  gap: 0.18em;
  min-width: 0;
}
.trend-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45em;
}
.trend-title {
  font-size: calc(var(--u) * 0.94);
  font-weight: 600;
  color: var(--text);
}
.trend-delta-badge {
  font-size: calc(var(--u) * 0.78);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0.12em 0.45em;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: var(--pane-solid);
  color: var(--muted);
}
.trend-delta-badge.up {
  color: var(--good);
  border-color: color-mix(in srgb, var(--good) 45%, var(--line));
}
.trend-delta-badge.down {
  color: var(--bad);
  border-color: color-mix(in srgb, var(--bad) 45%, var(--line));
}
.trend-sub {
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.trend-actions {
  display: flex;
  align-items: center;
  gap: 0.45em;
  flex: none;
}
.range-group {
  display: inline-flex;
  align-items: center;
  gap: 0.15em;
  padding: 0.14em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--field);
}
.range-btn {
  padding: 0.16em 0.5em;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font-size: calc(var(--u) * 0.76);
  cursor: pointer;
}
.range-btn:hover {
  color: var(--text);
}
.range-btn.active {
  background: var(--raised);
  border-color: var(--accent);
  color: var(--text);
}
.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.2em;
  padding: 0.2em 0.55em 0.2em 0.4em;
  font-size: calc(var(--u) * 0.78);
  color: var(--text2);
}
.back-btn:hover {
  color: var(--text);
}
.back-icon {
  width: 0.9em;
  height: 0.9em;
}
.trend-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2em 1em;
  text-align: center;
  color: var(--muted);
  font-size: calc(var(--u) * 0.84);
}
.trend-empty p {
  margin: 0;
}
.chart-stage {
  position: relative;
  width: 100%;
  flex: 1;
  min-height: 204px;
  display: flex;
  align-items: center;
}
.trend-svg {
  width: 100%;
  display: block;
  overflow: visible;
}
.grid-line {
  stroke: var(--line);
  stroke-width: 1;
  stroke-dasharray: 2 3;
}
.guide-line {
  stroke: var(--line2);
  stroke-width: 1;
}
.axis-text {
  fill: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.grad-stop.up {
  stop-color: var(--good);
}
.grad-stop.down {
  stop-color: var(--bad);
}
.grad-stop.flat {
  stop-color: var(--accent);
}
.line-path {
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.line-path.up {
  stroke: var(--good);
}
.line-path.down {
  stroke: var(--bad);
}
.line-path.flat {
  stroke: var(--accent);
}
.point-dot {
  stroke: var(--pane-solid);
  stroke-width: 1.5;
}
.point-dot.up {
  fill: var(--good);
}
.point-dot.down {
  fill: var(--bad);
}
.point-dot.flat {
  fill: var(--accent);
}
.point-hit {
  fill: transparent;
  cursor: pointer;
}
.chart-tooltip {
  position: absolute;
  top: 0.35em;
  z-index: 4;
  pointer-events: none;
  padding: 0.35em 0.55em;
  border-radius: 5px;
  border: 1px solid var(--line2);
  background: var(--field);
  color: var(--text);
  font-size: calc(var(--u) * 0.76);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tt-val {
  display: flex;
  align-items: baseline;
  gap: 0.35em;
  font-weight: 600;
}
.tt-sec {
  font-weight: 400;
  color: var(--muted);
}
.tt-meta {
  display: flex;
  align-items: baseline;
  gap: 0.25em;
  color: var(--muted);
  margin-top: 0.1em;
}
.tt-step.up {
  color: var(--good);
}
.tt-step.down {
  color: var(--bad);
}
.trend-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.45em;
  padding-top: 0.5em;
  border-top: 1px solid var(--line);
}
.stat-box {
  display: flex;
  flex-direction: column;
  gap: 0.15em;
  padding: 0.4em 0.6em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--pane-solid);
}
.stat-label {
  font-size: calc(var(--u) * 0.74);
  color: var(--muted);
}
.stat-val {
  font-size: calc(var(--u) * 0.86);
  font-weight: 600;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
</style>
