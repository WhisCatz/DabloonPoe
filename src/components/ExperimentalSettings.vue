<script setup lang="ts">
// Features still being tested (marked beta).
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
  <section v-if="settings" class="experimental">
    <h2>{{ t("Experimental") }} <span class="badge">{{ t("beta") }}</span></h2>
    <label class="check">
      <input type="checkbox" :checked="settings.screenRead" @change="toggleScreenRead" />
      <span>
        <span class="name">{{ t("Read the screen ({key})", { key: settings.shortcuts.screenRead?.label || t("Not set") }) }}</span>
        <span class="help">{{
          t(
            "Reads on-screen text with Windows OCR for things you can't copy: modifier tiers at the Well of Souls, and prices on text reward lists (e.g. Runeshape tomes). Sends nothing to the game; labels hide after 10 seconds or on your next key/click.",
          )
        }}</span>
      </span>
    </label>
    <label class="check sub" :class="{ off: !settings.screenRead }">
      <input type="checkbox" :checked="settings.screenReadBest" :disabled="!settings.screenRead" @change="setBest({ screenReadBest: !settings.screenReadBest })" />
      <span>
        <span class="name"
          >{{ t("Highlight the most expensive line") }}
          <input
            type="color"
            class="color"
            :value="chosenBestColor(settings.screenReadBestColor) ?? themeColor('--accent')"
            :disabled="!settings.screenRead || !settings.screenReadBest"
            :title="t('Colour of the highlight')"
            @click.stop
            @change="setBest({ screenReadBestColor: ($event.target as HTMLInputElement).value })"
        /></span>
        <span class="help">{{ t("Draws the best reward's price label in this colour so it stands out at a glance.") }}</span>
      </span>
    </label>
  </section>
</template>

<style scoped>
.check + .check { margin-top: 0.7em; }
.interval { margin: 0.4em 0 0 3.2em; }
.interval input { width: 4.5em; margin: 0 0.3em; }
.color { margin-left: 0.4em; vertical-align: middle; }
</style>
