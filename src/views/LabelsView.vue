<script setup lang="ts">
// Price labels over the game, at the right of each line a screen read priced (the Runeshape
// tome's runes…). The mouse goes through. labels.rs hides them at the next key,
// click or scroll, after 10 s, or when the game is left; the screen is not read again meanwhile.
import { onMounted, onUnmounted, ref } from "vue";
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
  /** The note while the list is read again by itself: "OCR ON", green dot. */
  live?: boolean;
  /** The most expensive line: in the chosen colour. */
  best?: boolean;
  /** The width of the stash cell the price is written in; 0: beside a line. */
  cell?: number;
}
const labels = ref<Label[]>([]);
/** Hidden while the game isn't in front (the window stays on top of everything). */
const away = ref(false);
let enabled = false;
/** Beside the line read, or along the bottom of its cell, small enough to stay in it. */
const place = (l: Label) =>
  l.cell
    ? { left: `${l.x / dpr()}px`, width: `${l.cell / dpr()}px`, top: `${(l.y + l.height) / dpr()}px`, fontSize: `${(l.cell * 0.17) / dpr()}px` }
    : { left: `${l.x / dpr() + 10}px`, top: `${(l.y + l.height / 2) / dpr()}px` };
const bestColor = ref("var(--accent)");
let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
const dpr = () => window.devicePixelRatio || 1;
const reading = ref(false);
function close() {
  labels.value = [];
  invoke("hide_labels").catch(() => {});
}

onMounted(async () => {
  document.documentElement.classList.add("labels");
  const applySettings = (s: Settings | null) => {
    enabled = s?.screenRead ?? false;
    if (!enabled) close();
    const own = chosenBestColor(s?.screenReadBestColor);
    bestColor.value = own ? readable(own) : "var(--accent)";
  };
  applySettings(await getSettings().catch(() => null));
  unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => applySettings(payload));
  unlisten = await listen<{ labels: Label[]; names: string[] }>("labels", ({ payload }) => {
    if (!enabled) return;
    labels.value = payload.labels.map(label => ({ ...label, live: false }));
    away.value = false;
  });
});
onUnmounted(() => {
  unlisten?.();
  unlistenSettings?.();
});
</script>

<template>
  <div class="layer" :class="{ away }">
    <span
      v-for="(l, i) in labels"
      :key="i"
      class="tag"
      :class="{ muted: l.muted, best: l.best, cell: l.cell }"
      :style="{ '--best': bestColor, ...place(l) }"
      ><template v-if="l.live"><span class="dot" :class="{ reading }" aria-hidden="true"></span><b class="on">OCR ON</b> · </template>{{ l.text }}</span
    >
  </div>
</template>

<style>
html.labels, html.labels body { background: transparent !important; overflow: hidden; }
</style>

<style scoped>
.layer { position: fixed; inset: 0; pointer-events: none; }
.layer.away { visibility: hidden; }
.tag { position: absolute; transform: translateY(-50%); padding: 0.1em 0.6em; border-radius: 0.5em; background: var(--raised); border: 1px solid var(--line2); box-shadow: 0 0 0 2px var(--lead-solid); color: var(--text); font-weight: 600; font-size: calc(var(--u) * 1); white-space: nowrap; }
.dot { display: inline-block; width: 0.55em; height: 0.55em; margin-right: 0.3em; border-radius: 50%; background: var(--good); vertical-align: 0.05em; }
.on { color: var(--good); }
/* The best one: its colour, a thick rim and a heavier text. */
.tag.best { color: var(--best); border: 2px solid var(--best); font-weight: 800; background: var(--lead-solid); }
.tag.cell { box-sizing: border-box; transform: translateY(-100%); padding: 0.05em 0; border-radius: 0.3em; text-align: center; box-shadow: none; }
.tag.muted { color: var(--muted); background: var(--pane-solid); font-weight: 400; font-size: calc(var(--u) * 0.9); }
</style>
