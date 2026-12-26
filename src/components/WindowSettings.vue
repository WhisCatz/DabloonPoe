<script setup lang="ts">
// General settings: About/Updates at top, followed by Appearance (Theme, Overlay) and Startup.
import { onMounted, onUnmounted, ref } from "vue";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { t } from "../i18n";
import { normalizeTheme } from "../theme";
import AboutSettings from "./AboutSettings.vue";
import ThemePicker from "./ThemePicker.vue";
import OverlaySettings from "./OverlaySettings.vue";

const settings = ref<Settings | null>(null);
/** Start with Windows: stored by Windows itself (Run key), not in the settings file. */
const autostart = ref(false);
/**
 * Development build: it would register its own exe (target\debug, with a console window) to start
 * with Windows. Only unticking is allowed then.
 */
const devBuild = import.meta.env.DEV;

async function toggleAutostart() {
  try {
    await (autostart.value ? disable() : enable());
  } finally {
    autostart.value = await isEnabled();
  }
}

async function toggleQuitWithGame() {
  if (!settings.value) return;
  settings.value = await saveSettings({ quitWithGame: !settings.value.quitWithGame });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  autostart.value = await isEnabled().catch(() => false);
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="window-settings">
    <h2>{{ t("General") }}</h2>

    <AboutSettings />

    <h3 class="settings-group-title">{{ t("Theme") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row stack">
        <ThemePicker :theme="normalizeTheme(settings.theme)" />
      </div>
    </div>

    <OverlaySettings />

    <h3 class="settings-group-title">{{ t("Startup") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Start with Windows") }}</span>
          <span class="setting-desc">{{ t("Launch DabloonPoe in the tray when Windows starts.") }}</span>
          <span v-if="devBuild" class="setting-desc">{{ t("Development build: change this in the installed app.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Start with Windows')"
            :checked="autostart"
            :disabled="devBuild && !autostart"
            @change="toggleAutostart"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Quit DabloonPoe when Path of Exile 2 closes") }}</span>
          <span class="setting-desc">{{ t("Exits automatically 10 seconds after the game closes.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Quit DabloonPoe when Path of Exile 2 closes')"
            :checked="settings.quitWithGame"
            @change="toggleQuitWithGame"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.window-settings { display: flex; flex-direction: column; }
</style>
