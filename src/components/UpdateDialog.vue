<script setup lang="ts">
// Confirmation dialog for available updates (both stable releases and dev builds).
// Checks once on launch when `autoCheckUpdates` is enabled; never installs without user consent.
import { computed, onMounted, onUnmounted } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import AppIcon from "./AppIcon.vue";
import { getSettings } from "../settings";
import { t } from "../i18n";
import {
  checkForUpdate,
  formatProgressPercent,
  formatUpdateTitle,
  installPendingUpdate,
  loadBuildInfo,
  parseReleaseSummary,
  updateState,
  type UpdateProgress,
} from "../updater";

const summaryLines = computed(() =>
  updateState.available ? parseReleaseSummary(updateState.available.notes) : [],
);

const progressPercent = computed(() => formatProgressPercent(updateState.progress));

const title = computed(() =>
  updateState.available ? formatUpdateTitle(updateState.available) : "",
);

function close() {
  if (updateState.installing) return;
  updateState.dialogOpen = false;
}

async function onPrimaryAction() {
  const available = updateState.available;
  if (!available) return;
  if (available.installed) {
    await installPendingUpdate();
  } else {
    await openUrl(available.portableUrl);
    updateState.dialogOpen = false;
  }
}

let unlistenProgress: UnlistenFn | undefined;
let startupTimer: number | undefined;

onMounted(async () => {
  try {
    unlistenProgress = await listen<UpdateProgress>("update-progress", ({ payload }) => {
      updateState.progress = payload;
    });
    await loadBuildInfo();
    const settings = await getSettings();
    if (settings.autoCheckUpdates === false) return;
    startupTimer = window.setTimeout(async () => {
      const found = await checkForUpdate({ silent: true, openDialog: true });
      if (!found?.available) return;
      try {
        const window = getCurrentWindow();
        await window.unminimize();
        await window.show();
        await window.setFocus();
      } catch {
        // Keep silent if the window cannot be focused.
      }
    }, 1500);
  } catch {
    // Plain browser preview or unavailable updater: stay out of the way.
  }
});

onUnmounted(() => {
  window.clearTimeout(startupTimer);
  unlistenProgress?.();
});
</script>

<template>
  <div v-if="updateState.dialogOpen && updateState.available" class="backdrop" @click.self="close">
    <div class="dialog update-dialog" role="dialog" aria-modal="true">
      <div class="head">
        <span class="badge" :class="{ dev: updateState.available.isDev }">
          {{ updateState.available.isDev ? t("Dev build") : t("Update") }}
        </span>
        <span class="versions muted">
          {{ updateState.available.currentVersion }} → {{ updateState.available.version }}
        </span>
      </div>
      <h2>{{ title }}</h2>

      <div v-if="summaryLines.length" class="notes">
        <p class="notes-label">{{ t("What's new") }}</p>
        <ul>
          <li v-for="(line, idx) in summaryLines" :key="idx">{{ line }}</li>
        </ul>
      </div>
      <p v-else class="muted empty-notes">
        {{ t("A newer version of DabloonPoe is ready. View the release page for full details.") }}
      </p>

      <p v-if="!updateState.available.installed" class="muted portable-hint">
        {{ t("Running portable mode: click Download update to grab the latest DabloonPoe.exe.") }}
      </p>

      <div v-if="updateState.installing" class="progress-wrap">
        <div class="progress-bar">
          <div class="progress-fill" :style="{ width: `${progressPercent ?? 15}%` }" />
        </div>
        <p class="muted progress-text">
          <template v-if="updateState.progress?.stage === 'installing'">
            {{ t("Installing update and restarting…") }}
          </template>
          <template v-else-if="progressPercent !== null">
            {{ t("Downloading update… {percent}%", { percent: progressPercent }) }}
          </template>
          <template v-else>
            {{ t("Downloading update…") }}
          </template>
        </p>
      </div>

      <p v-if="updateState.error" class="error-text">{{ updateState.error }}</p>

      <div class="buttons">
        <a class="release-link" href="#" @click.prevent="openUrl(updateState.available.releaseUrl)">
          {{ t("Release notes on GitHub") }} <AppIcon name="external-link" />
        </a>
        <div class="actions">
          <button :disabled="updateState.installing" @click="close">{{ t("Later") }}</button>
          <button class="accent" :disabled="updateState.installing" @click="onPrimaryAction">
            {{
              updateState.available.installed
                ? updateState.installing
                  ? t("Updating…")
                  : t("Update & restart")
                : t("Download update")
            }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop { z-index: 880; }
.update-dialog { width: min(34em, calc(100vw - 2em)); }
.head { display: flex; align-items: center; gap: 0.55em; margin-bottom: 0.25em; }
.badge { padding: 0.1em 0.5em; border-radius: 0.4em; font-size: calc(var(--u) * 0.8); font-weight: 600; background: var(--sel); color: var(--sel-ink); }
.badge.dev { background: var(--warn); color: var(--sel-ink); }
.versions { font-size: calc(var(--u) * 0.86); }
h2 { margin: 0.1em 0 0.55em; font-size: calc(var(--u) * 1.25); }
.notes { margin: 0.4em 0 0.7em; padding: 0.55em 0.75em; border-radius: 7px; background: var(--field); border: 1px solid var(--line2); max-height: 13em; overflow-y: auto; }
.notes-label { margin: 0 0 0.35em; font-size: calc(var(--u) * 0.84); font-weight: 600; color: var(--muted); }
.notes ul { margin: 0; padding-left: 1.15em; }
.notes li { margin: 0.2em 0; color: var(--text2); font-size: calc(var(--u) * 0.9); line-height: 1.4; }
.empty-notes, .portable-hint { margin: 0.4em 0 0.65em; font-size: calc(var(--u) * 0.9); }
.progress-wrap { margin: 0.7em 0 0.4em; }
.progress-bar { height: 6px; border-radius: 999px; background: var(--field); border: 1px solid var(--line2); overflow: hidden; }
.progress-fill { height: 100%; background: var(--accent); transition: width 160ms ease; }
.progress-text { margin: 0.35em 0 0; font-size: calc(var(--u) * 0.85); }
.error-text { margin: 0.5em 0 0; color: var(--bad); font-size: calc(var(--u) * 0.88); }
.buttons { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6em; margin-top: 0.95em; padding-top: 0.7em; border-top: 1px solid var(--line2); }
.release-link { font-size: calc(var(--u) * 0.88); }
.actions { display: flex; gap: 0.45em; }
</style>
