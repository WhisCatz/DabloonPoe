<script setup lang="ts">
// How the overlay looks: text size, background opacity and which parts of the item view it shows.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyChanges, DEFAULT_TEXT_COLORS, getSettings, ITEM_SECTIONS, saveSettings, shownColor, type Changes, type ItemSection, type Settings } from "../settings";
import { t } from "../i18n";
import { readable } from "../readable-color";

const settings = ref<Settings | null>(null);
const saveError = ref("");
let revision = 0;

let saveTimer: number | undefined;
/** What changed since the last save: only that is sent. */
let pending: Changes<Settings> = {};
/** Shown at once; saved (and sent to the overlay) a moment after the last change, while dragging too. */
function save(changes: Changes<Settings>, delay = 0) {
  if (!settings.value) return;
  revision++;
  settings.value = applyChanges(settings.value, changes);
  pending = applyChanges(pending, changes as Changes<Changes<Settings>>);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    const sent = pending;
    pending = {};
    const mine = revision;
    saveSettings(sent).then((confirmed) => {
      if (mine === revision) { settings.value = confirmed; saveError.value = ""; }
    }).catch(async () => {
      saveError.value = "Settings could not be saved. Please try again.";
      try {
        const confirmed = await getSettings();
        if (mine === revision) settings.value = confirmed;
      } catch { saveError.value = "Settings could not be saved or reloaded. Reopen Options to check the saved values."; }
    });
  }, delay);
}
const update = (change: Partial<Settings["overlay"]>, delay = 0) => save({ overlay: change }, delay);

/** Text colours: shown at once while picking, saved a moment after. */
function setColor(key: keyof Settings["textColors"], e: Event) {
  save({ textColors: { [key]: (e.target as HTMLInputElement).value } }, 60);
}
function resetColors() {
  save({ textColors: { ...DEFAULT_TEXT_COLORS } });
}
const COLOR_ROWS: { key: keyof Settings["textColors"]; name: string }[] = [
  { key: "currentMods", name: "Item's modifiers" },
  { key: "possibleMods", name: "Possible modifiers" },
  { key: "canRoll", name: '"Can roll" titles' },
  { key: "destructive", name: "Titles when a mod is lost" },
  { key: "priceBars", name: "Price check bars" },
];

const percent = (v: number) => `${Math.round(v * 100)} %`;
const sliderValue = (e: Event) => Number((e.target as HTMLInputElement).value) / 100;

function toggleSection(id: ItemSection) {
  const hidden = settings.value!.overlay.hiddenSections;
  update({ hiddenSections: hidden.includes(id) ? hidden.filter((s) => s !== id) : [...hidden, id] });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  // While a slider is moving, an older saved value coming back mustn't make it jump.
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => {
    if (saveTimer === undefined) settings.value = payload;
  });
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="overlay-settings">
    <h2>{{ t("Overlay") }}</h2>
    <p v-if="saveError" role="alert">{{ saveError }}</p>
    <label class="slider">
      <span class="name">{{ t("Text size") }}</span>
      <input
        type="range" min="60" max="200" step="1"
        :value="Math.round(settings.overlay.scale * 100)" :style="{ '--fill': `${(settings.overlay.scale * 100 - 60) / 1.4}%` }"
        @input="update({ scale: sliderValue($event) }, 60)"
      />
      <span class="value">{{ percent(settings.overlay.scale) }}</span>
    </label>
    <label class="slider">
      <span class="name">{{ t("Background opacity") }}</span>
      <input
        type="range" min="30" max="100" step="1"
        :value="Math.round(settings.overlay.opacity * 100)" :style="{ '--fill': `${(settings.overlay.opacity * 100 - 30) / 0.7}%` }"
        @input="update({ opacity: sliderValue($event) }, 60)"
      />
      <span class="value">{{ percent(settings.overlay.opacity) }}</span>
    </label>
    <p class="help">{{ t("You can also resize a pinned overlay with the mouse: the text size follows.") }}</p>

    <p class="name sections-title">{{ t("When the overlay is too tall for the game window") }}</p>
    <label class="check">
      <input type="radio" name="columns" :checked="settings.overlay.twoColumns !== false" @change="update({ twoColumns: true })" />
      {{ t("Two columns: prefixes and suffixes side by side, to see everything") }}
    </label>
    <label class="check">
      <input type="radio" name="columns" :checked="settings.overlay.twoColumns === false" @change="update({ twoColumns: false })" />
      {{ t("One column: keep the width and scroll") }}
    </label>

    <p class="name sections-title">{{ t("A new check while an overlay is pinned") }}</p>
    <label class="check">
      <input type="radio" name="pinned" :checked="settings.overlay.pinnedStays !== false" @change="update({ pinnedStays: true })" />
      {{ t("Opens another overlay: the pinned one stays, to compare items (pin the new one too to keep both)") }}
    </label>
    <label class="check">
      <input type="radio" name="pinned" :checked="settings.overlay.pinnedStays === false" @change="update({ pinnedStays: false })" />
      {{ t("Shows the new item in the pinned overlay") }}
    </label>

    <p class="name sections-title">{{ t("Text colours") }}</p>
    <div class="colors">
      <label v-for="row in COLOR_ROWS" :key="row.key" class="color">
        <input type="color" :value="shownColor(row.key, settings.textColors[row.key])" @input="setColor(row.key, $event)" />
        <span :style="{ color: readable(shownColor(row.key, settings.textColors[row.key])) }">{{ t(row.name) }}</span>
      </label>
      <button class="reset" @click="resetColors">{{ t("Default colours") }}</button>
    </div>
    <p class="help">{{ t("In the overlay and the main window.") }}</p>

    <p class="name sections-title">{{ t("Shown in the overlay") }}</p>
    <label v-for="s in ITEM_SECTIONS" :key="s.id" class="check">
      <input type="checkbox" :checked="!settings.overlay.hiddenSections.includes(s.id)" @change="toggleSection(s.id)" />
      {{ t(s.name) }}
    </label>
    <p class="help">{{ t("The main window always shows everything.") }}</p>
  </section>
</template>

<style scoped>
.slider { grid-template-columns: 11em 1fr 4em; }
.colors { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6em 1.2em; }
.color { display: flex; align-items: center; gap: 0.5em; cursor: pointer; }
.color span { font-weight: 600; }
</style>
