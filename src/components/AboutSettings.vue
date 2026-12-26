<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { getVersion } from "@tauri-apps/api/app";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getSettings, saveSettings, type Settings } from "../settings";
import { REPO_URL as REPO } from "../links";
import { t } from "../i18n";
import { checkForUpdate, formatVersionLabel, loadBuildInfo, updateState } from "../updater";
import GggNotice from "./GggNotice.vue";

function showWhatsNew() {
  window.dispatchEvent(new Event("show-whats-new"));
}

const version = ref("");
const settings = ref<Settings | null>(null);

const versionLabel = computed(() => formatVersionLabel(updateState.buildInfo, version.value));

async function manualCheckForUpdates() {
  await checkForUpdate({ silent: false, openDialog: true });
}

async function toggleAutoUpdates() {
  if (!settings.value) return;
  settings.value = await saveSettings({ autoCheckUpdates: !(settings.value.autoCheckUpdates !== false) });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  version.value = await getVersion();
  await loadBuildInfo();
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
});
</script>

<template>
  <div v-if="settings" class="settings-capsule about-capsule">
    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">DabloonPoe {{ versionLabel }}</span>
        <span class="setting-desc">{{ t("Free and open source (GPL-3.0).") }}</span>
        <span v-if="updateState.error" class="update-status bad">{{ updateState.error }}</span>
        <span v-else-if="updateState.available" class="update-status good">
          {{ updateState.statusMessage }}
          <button type="button" class="small accent" @click="updateState.dialogOpen = true">{{ t("View update") }}</button>
        </span>
        <span v-else-if="updateState.statusMessage" class="update-status muted">{{ updateState.statusMessage }}</span>
      </div>
      <div class="setting-control">
        <button type="button" :disabled="updateState.checking || updateState.installing" @click="manualCheckForUpdates">
          {{ updateState.checking ? t("Checking…") : t("Check for updates") }}
        </button>
      </div>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">{{ t("Automatic updates") }}</span>
        <span class="setting-desc">{{ t("Turn this off to prevent the app from checking for updates on launch.") }}</span>
      </div>
      <div class="setting-control">
        <input
          type="checkbox"
          class="pill-toggle"
          :aria-label="t('Automatic updates')"
          :checked="settings.autoCheckUpdates !== false"
          @change="toggleAutoUpdates"
        />
      </div>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">{{ t("Release notes & source") }}</span>
        <span class="setting-desc">{{ t("View recent changes or open the GitHub repository.") }}</span>
      </div>
      <div class="setting-control">
        <button type="button" @click="showWhatsNew">{{ t("What's new") }}</button>
        <button type="button" @click="openUrl(REPO)">{{ t("GitHub page") }}</button>
      </div>
    </div>

    <div class="setting-row">
      <div class="setting-info">
        <GggNotice />
      </div>
    </div>
  </div>
</template>

<style scoped>
.update-status { display: flex; align-items: center; gap: 0.45em; margin-top: 0.2em; font-size: calc(var(--u) * 0.84); }
.update-status.good { color: var(--good); }
.update-status.bad { color: var(--bad); }
.update-status.muted { color: var(--muted); }
</style>
