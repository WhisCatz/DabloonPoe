<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getSettings, type Settings } from "../settings";
import { REPO_URL as REPO } from "../links";
import { t } from "../i18n";
import { debugReport, debugState, openDebugReport, setRecording, watchDebugState } from "../debug";

function showWhatsNew() {
  window.dispatchEvent(new Event("show-whats-new"));
}

const version = ref("");
const settings = ref<Settings | null>(null);
const message = ref("");

async function copyDiagnostic() {
  try {
    const text = await invoke<string>("diagnostic_info");
    await navigator.clipboard.writeText(text);
    message.value = t(
      "Diagnostic info copied. Paste it (Ctrl + V) in your bug report on GitHub. It has your settings and the end of the log, nothing personal: read it before posting.",
    );
  } catch (e) {
    message.value = `Couldn't copy the diagnostic info: ${e}`;
  }
}

/** Minutes left of the recording, refreshed while it runs. */
const minutesLeft = ref(0);
let countdown: number | undefined;
watch(
  () => [debugState.recording, debugState.secondsLeft] as const,
  ([recording, seconds]) => {
    window.clearInterval(countdown);
    if (!recording) return;
    const end = Date.now() + seconds * 1000;
    const tick = () => (minutesLeft.value = Math.max(1, Math.ceil((end - Date.now()) / 60000)));
    tick();
    countdown = window.setInterval(tick, 10000);
  },
  { immediate: true },
);

async function toggleRecording() {
  try {
    await setRecording(!debugState.recording);
    message.value = debugState.recording
      ? t("Recording. Now do what causes the problem, then come back here and click Stop.")
      : t("Recording stopped. Click \"Copy the report\" and paste it (Ctrl + V) on GitHub.");
  } catch (e) {
    message.value = `Couldn't change the recording: ${e}`;
  }
}

async function copyReport() {
  try {
    await navigator.clipboard.writeText(await debugReport());
    message.value = t(
      "Report copied. Paste it (Ctrl + V) on GitHub. It holds what DabloonPoe did and the items you checked, nothing else: read it before posting.",
    );
  } catch (e) {
    message.value = `Couldn't copy the report: ${e}`;
  }
}

async function openReport() {
  try {
    await openDebugReport();
  } catch (e) {
    message.value = `Couldn't open the report: ${e}`;
  }
}

async function openLog() {
  try {
    await invoke("open_log");
  } catch (e) {
    message.value = `Couldn't open the log: ${e}`;
  }
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  version.value = await getVersion();
  settings.value = await getSettings();
  watchDebugState();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
  window.clearInterval(countdown);
});
</script>

<template>
  <section v-if="settings" class="about">
    <h2>{{ t("About") }}</h2>
    <p class="line">
      <strong>DabloonPoe {{ version }}</strong>
      <span class="muted">{{ t(" · free and open source (GPL-3.0) · it reads the clipboard, the screen when you ask for it, and the data of the trade site and poe.ninja") }}</span>
    </p>

    <div class="row">
      <button @click="showWhatsNew">{{ t("What's new") }}</button>
      <button @click="openUrl(REPO)">{{ t("GitHub page") }}</button>
      <button @click="openUrl(`${REPO}/issues`)">{{ t("Send feedback") }}</button>
      <button @click="copyDiagnostic">{{ t("Copy diagnostic info") }}</button>
      <button @click="openLog">{{ t("Open the log") }}</button>
    </div>

    <div class="block record" :class="{ on: debugState.recording }">
      <p>
        <strong>{{ t("Record a problem") }}</strong>
        <span class="muted">
          {{
            t(
              " · something goes wrong? Start a recording, do it again, stop, and send the report. It notes what DabloonPoe does (shortcuts, the game window, the items you check, what the overlay shows), never what you type.",
            )
          }}
        </span>
      </p>
      <div class="row">
        <button :class="debugState.recording ? 'stop' : 'primary'" @click="toggleRecording">
          <span v-if="debugState.recording" class="dot" />
          {{ debugState.recording ? t("Stop the recording") : t("Start recording") }}
        </button>
        <button :disabled="debugState.recording || !debugState.lines" @click="copyReport">{{ t("Copy the report") }}</button>
        <button :disabled="!debugState.lines" @click="openReport">{{ t("Open the report") }}</button>
        <span v-if="debugState.recording" class="muted">{{ t("Stops by itself in {minutes} min.", { minutes: minutesLeft }) }}</span>
      </div>
    </div>

    <p v-if="message" class="message">{{ message }}</p>
  </section>
</template>

<style scoped>
.line { margin: 0 0 0.5em; }
.handle { color: var(--accent); user-select: all; margin: 0 0.3em; }
.row .check { margin: 0; align-items: center; }
.block { margin-top: 0.7em; padding: 0.6em 0.8em; border-radius: 9px; background: var(--raised); }
.block p { margin: 0 0 0.3em; }
.record.on { box-shadow: inset 0 0 0 2px var(--bad-line); }
.dot { display: inline-block; width: 0.6em; height: 0.6em; border-radius: 50%; background: var(--rec); margin-right: 0.3em; }
</style>
