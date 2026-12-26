<script setup lang="ts">
// Screen read (OCR): Rumour check, Expedition runes & rewards, and Well of Souls (Desecration).
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { chosenBestColor, getSettings, saveSettings, themeColor, type Changes, type Settings } from "../settings";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);

async function toggleScreenRead() {
  if (!settings.value) return;
  settings.value = await saveSettings({ screenRead: !settings.value.screenRead });
}

async function setBest(patch: Changes<Settings>) {
  if (!settings.value) return;
  settings.value = await saveSettings(patch);
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="screen-read-settings">
    <h2>{{ t("Screen read") }}</h2>

    <h3 class="settings-group-title">{{ t("Screen read") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Enable Screen read ({key})", { key: settings.shortcuts.screenRead?.label || t("Not set") }) }}</span>
          <span class="setting-desc">{{ t("Uses Windows OCR on-demand. Nothing is sent to the game.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Enable Screen read')"
            :checked="settings.screenRead"
            @change="toggleScreenRead"
          />
        </div>
      </div>

      <div class="setting-row" :class="{ off: !settings.screenRead }">
        <div class="setting-info">
          <span class="setting-name">{{ t("Highlight most expensive line") }}</span>
          <span class="setting-desc">{{ t("Expedition runes & rewards check and Currency tab stacks only — highlights the highest-value price label when 2 or more lines are priced.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="color"
            :value="chosenBestColor(settings.screenReadBestColor) ?? themeColor('--accent')"
            :disabled="!settings.screenRead || !settings.screenReadBest"
            :title="t('Highlight colour')"
            @change="setBest({ screenReadBestColor: ($event.target as HTMLInputElement).value })"
          />
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Highlight most expensive line')"
            :checked="settings.screenReadBest"
            :disabled="!settings.screenRead"
            @change="setBest({ screenReadBest: !settings.screenReadBest })"
          />
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Supported screens") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Expedition Rumour check") }}</span>
          <span class="setting-desc">{{ t("Shows map names and ratings beside Island Rumours, Unique Maps, Bosses, and Sagas.") }}</span>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Expedition runes & rewards check") }}</span>
          <span class="setting-desc">{{ t("Shows live poe.ninja prices beside Runeshape tome runes, reward lists, and Currency tab stacks.") }}</span>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Well of Souls (Desecration)") }}</span>
          <span class="setting-desc">{{ t("Shows modifier tiers and your build profile's stat rank on desecration choices.") }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.screen-read-settings { display: flex; flex-direction: column; }
</style>
