<!-- Lucide icons: ISC / Feather MIT; see public/lucide-LICENSE.txt. -->
<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Title bar of the main window, which has no system frame (decorations: false).
// Dragging the bar moves the window; double-clicking it maximises.
import { closeOptionsWindow, onOutsideFocus } from "../options-window";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import icon from "../assets/app-icon.png";
import { t } from "../i18n";

// backOpen: a view without its own title bar button is open; the back arrow closes it.
defineProps<{ optionsOpen?: boolean; helpOpen?: boolean; backOpen?: boolean; missingAccount?: boolean }>();
const emit = defineEmits<{ toggleOptions: []; toggleHelp: []; back: []; closing: []; pinned: [on: boolean] }>();

const edition = __EDITION__;
const version = ref("");
/** "Beta 1.2.3" on the beta branch, "1.2.3" on main; whichever part is missing is left out. */
const release = computed(() => [edition, version.value].filter(Boolean).join(" "));
onMounted(async () => {
  try {
    version.value = await getVersion();
  } catch {
    // The browser demo has no application version.
  }
});
const showWhatsNew = () => window.dispatchEvent(new Event("show-whats-new"));
const win = () => getCurrentWindow();
/** Pinned: the window stays above the game (and every other window) until unpinned. */
const pinned = ref(false);
watch(pinned, (on) => emit("pinned", on));
async function togglePin() {
  pinned.value = !pinned.value;
  await win().setAlwaysOnTop(pinned.value);
}
const minimize = () => win().minimize();
const toggleMaximize = () => win().toggleMaximize();
// Closing hides the window to the tray (handled in tray.rs): it comes back unpinned.
async function unpin() {
  if (!pinned.value) return;
  pinned.value = false;
  await win().setAlwaysOnTop(false);
}
async function close() {
  await closeOptionsWindow(() => emit("closing"), unpin, () => win().close());
}
let unlistenGame: UnlistenFn | undefined;
onMounted(async () => {
  unlistenGame = await listen("outside-focused", () => {
    // Ignore a queued notification once this webview has already regained focus.
    if (document.hasFocus()) return;
    onOutsideFocus(pinned.value, close);
  });
});
onUnmounted(() => unlistenGame?.());
</script>

<template>
  <header class="titlebar" data-tauri-drag-region>
    <img :src="icon" alt="" class="icon" data-tauri-drag-region />
    <div class="title" data-tauri-drag-region>DabloonPoe<template v-if="release"> - <button
      type="button"
      class="release"
      :class="{ edition }"
      :title="t('What\'s new')"
      :aria-label="t('What\'s new')"
      @click="showWhatsNew"
    >{{ release }}</button></template></div>
    <div class="buttons">
      <button
        v-if="backOpen"
        class="back on"
        :title="t('Back')"
        :aria-label="t('Back')"
        @click="$emit('back')"
      >
        <AppIcon name="chevron-left"/>
      </button>
      <button
        class="help"
        :class="{ on: helpOpen }"
        :title="t(helpOpen ? 'Back' : 'Help')"
        :aria-label="t(helpOpen ? 'Back' : 'Help')"
        @click="$emit('toggleHelp')"
      >
        <AppIcon v-if="!helpOpen" name="circle-question-mark" class="big"/>
        <AppIcon v-else name="chevron-left"/>
      </button>
      <button
        class="gear"
        :class="{ on: optionsOpen }"
        :title="missingAccount && !optionsOpen ? t('Options — set your PoE account name to highlight your listings (YOU)') : t(optionsOpen ? 'Back' : 'Options')"
        :aria-label="t(optionsOpen ? 'Back' : 'Options')"
        @click="$emit('toggleOptions')"
      >
        <AppIcon v-if="!optionsOpen" name="settings" class="big"/>
        <AppIcon v-else name="chevron-left"/>
        <span v-if="missingAccount && !optionsOpen" class="notice-dot" aria-hidden="true"></span>
      </button>
      <button
        class="pin"
        :class="{ on: pinned }"
        :title="t(pinned ? 'Unpin (other windows can cover it again)' : 'Pin: keep this window above the game')"
        :aria-label="t('Pin')"
        @click="togglePin"
      >
        <AppIcon :name="pinned ? 'pin-off' : 'pin'" class="big"/>
      </button>
      <button :title="t('Minimize')" :aria-label="t('Minimize')" @click="minimize">
        <AppIcon name="minus"/>
      </button>
      <button :title="t('Maximize')" :aria-label="t('Maximize')" @click="toggleMaximize">
        <AppIcon name="maximize"/>
      </button>
      <button class="close" :title="t('Close to the tray')" :aria-label="t('Close')" @click="close">
        <AppIcon name="x"/>
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar { display: flex; align-items: center; gap: 0.6em; height: 2.9em; flex: none; padding-left: 0.8em; border-radius: 11px 11px 5px 5px; user-select: none; }
.icon { width: 1.4em; height: 1.4em; }
.title { display: flex; align-items: center; gap: 0.35em; flex: 1; min-width: 0; white-space: nowrap; color: var(--text); font-weight: 800; font-size: calc(var(--u) * 1.08); }
.release { padding: 0 0.2em; margin: 0 -0.2em; font: inherit; background: none; border-radius: 3px; white-space: nowrap; }
.release.edition { color: var(--accent); }
.release:hover:not(:disabled) { background: none; text-decoration: underline; text-underline-offset: 3px; }
/* Dark discs: readable on any colour of the glass. The whole height of the bar is clickable. */
.buttons { display: flex; height: 100%; padding-right: 0.35em; }
.buttons button { position: relative; display: grid; place-items: center; width: calc(var(--u) * 2.35); height: 100%; padding: 0; background: none; border-radius: 9px; font-size: calc(var(--u) * 0.93); }
.buttons button:focus-visible { outline-offset: -3px; }
.buttons svg { box-sizing: content-box; width: 0.85em; height: 0.85em; padding: 0.55em; border-radius: 50%; background: var(--disc); box-shadow: inset 0 0 0 1px var(--line2); }
.buttons svg.big { width: 1.05em; height: 1.05em; padding: 0.45em; }
.buttons button:hover svg { background: var(--btn-hover); }
.buttons button.on svg { background: var(--sel); color: var(--sel-ink); }
.buttons button.close:hover svg { background: var(--close); }
.notice-dot { position: absolute; top: 0.38em; right: 0.25em; width: 0.52em; height: 0.52em; border-radius: 50%; background: var(--rec); box-shadow: 0 0 0 2px var(--lead-solid); pointer-events: none; }
</style>
