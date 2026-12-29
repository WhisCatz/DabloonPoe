<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import { followSettingsTheme } from "./theme-sync";
import "./fonts.css";
import "./theme.css";
import "./glass.css";
import "./slate.css";
import "./midnight.css";
import "./ashen.css";
import "./vellum.css";
import AppTooltip from "./components/AppTooltip.vue";
import MainView from "./views/MainView.vue";
import OverlayView from "./views/OverlayView.vue";
import LabelsView from "./views/LabelsView.vue";

// The overlay window loads index.html?view=overlay, the price labels index.html?view=labels.
const view = new URLSearchParams(window.location.search).get("view");
const isOverlay = view === "overlay";

let releaseTheme: (() => void) | undefined;
let disposed = false;
onMounted(async () => {
  releaseTheme = await followSettingsTheme(() => disposed);
});
onUnmounted(() => { disposed = true; releaseTheme?.(); });
</script>

<template>
  <LabelsView v-if="view === 'labels'" />
  <OverlayView v-else-if="isOverlay" />
  <MainView v-else />
  <AppTooltip />
</template>
