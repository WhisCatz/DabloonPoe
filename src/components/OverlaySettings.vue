<script setup lang="ts">
// How the overlay looks: text size, background opacity, pinned behavior, and Weapon DPS.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyChanges, getSettings, saveSettings, type Changes, type ItemSection, type Settings } from "../settings";
import { t } from "../i18n";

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

const percent = (v: number) => `${Math.round(v * 100)}%`;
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
  <div v-if="settings" class="overlay-group">
    <h3 class="settings-group-title">{{ t("Overlay") }}</h3>
    <p v-if="saveError" role="alert" class="note-bad">{{ saveError }}</p>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Text size") }}</span>
          <span class="setting-desc">{{ t("Controls the text scale of the overlay.") }}</span>
        </div>
        <div class="setting-control slider-control">
          <span class="slider-val">{{ percent(settings.overlay.scale) }}</span>
          <input
            type="range"
            min="60"
            max="200"
            step="1"
            :aria-label="t('Text size')"
            :value="Math.round(settings.overlay.scale * 100)"
            :style="{ '--fill': `${(settings.overlay.scale * 100 - 60) / 1.4}%` }"
            @input="update({ scale: sliderValue($event) }, 60)"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Background opacity") }}</span>
          <span class="setting-desc">{{ t("Controls how opaque the overlay background is.") }}</span>
        </div>
        <div class="setting-control slider-control">
          <span class="slider-val">{{ percent(settings.overlay.opacity) }}</span>
          <input
            type="range"
            min="30"
            max="100"
            step="1"
            :aria-label="t('Background opacity')"
            :value="Math.round(settings.overlay.opacity * 100)"
            :style="{ '--fill': `${(settings.overlay.opacity * 100 - 30) / 0.7}%` }"
            @input="update({ opacity: sliderValue($event) }, 60)"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Pinned overlay") }}</span>
          <span class="setting-desc">{{ t("Action when checking a new item while an overlay is pinned.") }}</span>
        </div>
        <div class="setting-control">
          <select
            :value="settings.overlay.pinnedStays !== false ? 'new' : 'replace'"
            :aria-label="t('Pinned overlay')"
            @change="update({ pinnedStays: ($event.target as HTMLSelectElement).value === 'new' })"
          >
            <option value="new">{{ t("Open new overlay") }}</option>
            <option value="replace">{{ t("Replace pinned item") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Weapon DPS") }}</span>
          <span class="setting-desc">{{ t("Show calculated physical and elemental DPS on weapons.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Weapon DPS')"
            :checked="!settings.overlay.hiddenSections.includes('dps')"
            @change="toggleSection('dps')"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.slider-control { gap: 0.6em; }
.slider-control input[type="range"] { width: 10.5em; }
.slider-val { min-width: 3.1em; text-align: right; color: var(--muted); font-size: calc(var(--u) * 0.88); }
</style>
