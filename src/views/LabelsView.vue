<script setup lang="ts">
// Price labels over the game, at the right of each line a screen read priced (the Runeshape
// tome's runes…). The mouse goes through. labels.rs hides them at the next key,
// click or scroll, after 10 s, or when the game is left; the screen is not read again meanwhile.
import { nextTick, onMounted, onUnmounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { chosenBestColor, getSettings, type Settings } from "../settings";
import { readable } from "../readable-color";

interface Label {
  x: number;
  y: number;
  height: number;
  text: string;
  /** A reward without a price: greyed. */
  muted?: boolean;
  /** The most expensive line: in the chosen colour. */
  best?: boolean;
  /** The width of the stash cell the price is written in; 0: beside a line. */
  cell?: number;
  /** Optional stat rank badge (S+, S, A, B) shown beside a modifier tier. */
  rank?: string;
}
const labels = ref<Label[]>([]);
const layer = ref<HTMLElement | null>(null);
/** Hidden while the game isn't in front (the window stays on top of everything). */
const away = ref(false);
let enabled = false;
/** Beside the line read, or along the bottom of its cell, small enough to stay in it. */
const place = (l: Label) =>
  l.cell
    ? { left: `${l.x / dpr()}px`, width: `${l.cell / dpr()}px`, top: `${(l.y + l.height) / dpr()}px`, fontSize: `${(l.cell * 0.17) / dpr()}px` }
    : { left: `${l.x / dpr() + 10}px`, top: `${(l.y + l.height / 2) / dpr()}px` };
const rankClass = (rank?: string) => (rank ? `rk-${rank.replace("+", "p")}` : "");
const bestColor = ref("var(--accent)");
let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
const dpr = () => window.devicePixelRatio || 1;
/** Keeps long non-cell labels (e.g. Expedition rumours near the right edge) inside the viewport. */
function clampTags() {
  const root = layer.value;
  if (!root) return;
  const maxRight = window.innerWidth - 8;
  for (const el of root.querySelectorAll<HTMLElement>(".tag:not(.cell)")) {
    const rect = el.getBoundingClientRect();
    if (rect.right > maxRight) {
      el.style.left = `${Math.max(8, maxRight - rect.width)}px`;
    }
  }
}
function close() {
  labels.value = [];
  invoke("hide_labels").catch(() => {});
}

onMounted(async () => {
  document.documentElement.classList.add("labels");
  const applySettings = (s: Settings | null) => {
    enabled = (s?.screenRead ?? false) || (s?.stashValue?.enabled ?? false);
    if (!enabled) close();
    const own = chosenBestColor(s?.screenReadBestColor);
    bestColor.value = own ? readable(own) : "var(--accent)";
  };
  applySettings(await getSettings().catch(() => null));
  unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => applySettings(payload));
  unlisten = await listen<{ labels: Label[]; names: string[] }>("labels", ({ payload }) => {
    if (!enabled) return;
    labels.value = payload.labels;
    away.value = false;
    nextTick(clampTags);
  });
});
onUnmounted(() => {
  unlisten?.();
  unlistenSettings?.();
});
</script>

<template>
  <div ref="layer" class="layer" :class="{ away }">
    <span
      v-for="(l, i) in labels"
      :key="i"
      class="tag"
      :class="{ muted: l.muted, best: l.best, cell: l.cell }"
      :style="{ '--best': bestColor, ...place(l) }"
      ><span v-if="l.rank" class="rank" :class="rankClass(l.rank)">{{ l.rank }}</span>{{ l.text }}</span
    >
  </div>
</template>

<style>
html.labels, html.labels body { background: transparent !important; overflow: hidden; }
</style>

<style scoped>
.layer { position: fixed; inset: 0; pointer-events: none; }
.layer.away { visibility: hidden; }
.tag { position: absolute; display: inline-flex; align-items: center; gap: 0.4em; transform: translateY(-50%); padding: 0.12em 0.6em; border-radius: 0.5em; background: var(--raised); border: 1px solid var(--line2); box-shadow: 0 0 0 2px var(--lead-solid); color: var(--text); font-weight: 600; font-size: calc(var(--u) * 1); white-space: nowrap; }
.rank { --rk-bg: var(--lead-solid); --rk-mix: 20%; display: inline-block; padding: 0.02em 0.38em; border-radius: 0.3em; font-weight: 800; font-size: 0.88em; border: 1px solid var(--line2); }
/* The best one: its colour, a thick rim and a heavier text. */
.tag.best { color: var(--best); border: 2px solid var(--best); font-weight: 800; background: var(--lead-solid); }
.tag.cell { box-sizing: border-box; justify-content: center; transform: translateY(-100%); padding: 0.05em 0; border-radius: 0.3em; text-align: center; box-shadow: none; }
.tag.muted { color: var(--muted); background: var(--pane-solid); font-weight: 400; font-size: calc(var(--u) * 0.9); }
</style>
