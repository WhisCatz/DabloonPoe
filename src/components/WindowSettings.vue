<script setup lang="ts">
// Startup and how to open the DabloonPoe window: hot corner (the shortcut is in the Shortcuts section).
import { onMounted, onUnmounted, ref } from "vue";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { t } from "../i18n";
import { normalizeTheme } from "../theme";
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

async function update(change: Partial<Settings["hotCorner"]>) {
  if (!settings.value) return;
  settings.value = await saveSettings({ hotCorner: change });
}

function setDelay(e: Event) {
  const seconds = Number((e.target as HTMLInputElement).value);
  if (Number.isFinite(seconds)) update({ delayMs: Math.round(Math.min(10, Math.max(0.3, seconds)) * 1000) });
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
    <h2>{{ t("Theme") }}</h2>
    <p class="name">{{ t("Theme") }}</p>
    <ThemePicker :theme="normalizeTheme(settings.theme)" />
    <p class="help">{{ t("Applies to all windows immediately. Custom item text colours stay yours.") }}</p>

    <OverlaySettings class="next" />

    <h2 class="next">{{ t("Startup and window") }}</h2>
    <label class="check startup">
      <input type="checkbox" :checked="autostart" :disabled="devBuild && !autostart" @change="toggleAutostart" />
      <span>
        <span class="name">{{ t("Start with Windows") }}</span>
        <span class="help">{{ t("DabloonPoe waits in the tray, ready when you start the game.") }}</span>
        <span v-if="devBuild" class="help">{{ t("Development build: set it in the installed DabloonPoe, or this build would start with Windows.") }}</span>
      </span>
    </label>
    <label class="check">
      <input type="checkbox" :checked="settings.quitWithGame" @change="toggleQuitWithGame" />
      <span>
        <span class="name">{{ t("Quit DabloonPoe when Path of Exile 2 closes") }}</span>
        <span class="help">{{ t("After the game has run, DabloonPoe quits once it stays closed for 10 seconds, so a restart doesn't count.") }}</span>
      </span>
    </label>
    <label class="check">
      <input type="checkbox" :checked="settings.hotCorner.enabled" @change="update({ enabled: !settings.hotCorner.enabled })" />
      <span>
        <span class="name">{{ t("Hot corner") }}</span>
        <span class="help">{{ t("Keep the mouse in a corner of any screen to open DabloonPoe.") }}</span>
      </span>
    </label>
    <div class="options" :class="{ off: !settings.hotCorner.enabled }">
      <div class="corner">
        <button :class="{ on: settings.hotCorner.corner === 'topLeft' }" @click="update({ corner: 'topLeft' })">{{ t("↖ Top left") }}</button>
        <button :class="{ on: settings.hotCorner.corner === 'topRight' }" @click="update({ corner: 'topRight' })">{{ t("Top right ↗") }}</button>
      </div>
      <label class="delay">
        {{ t("After") }}
        <input type="number" min="0.3" max="10" step="0.1" :value="settings.hotCorner.delayMs / 1000" @change="setDelay" />
        s
      </label>
      <label class="check">
        <input type="checkbox" :checked="settings.hotCorner.inGame" @change="update({ inGame: !settings.hotCorner.inGame })" />
        <span class="help">{{ t("Also while the game is in front") }}</span>
      </label>
    </div>
    <p class="help">{{ t("You can also set a shortcut to open the window, under Shortcuts, or click the tray icon.") }}</p>
  </section>
</template>

<style scoped>
.options { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6em 0.9em; margin: 0.4em 0 0.4em 1.7em; }
.options .check { margin: 0; align-items: center; }
.corner { display: flex; gap: 0.15em; }
.delay input { width: 4.5em; }
</style>
