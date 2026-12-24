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
  <p class="help">{{ t("Named Skill/Support rewards may have no poe.ninja economy quote. Their level, quality and sockets affect trade prices. Copy the obtained gem and use Price check for a matching trade search; no trade searches are sent automatically for OCR reward rows.") }}</p>
  <section v-if="settings" class="experimental">
    <h2>{{ t("Experimental") }} <span class="badge">{{ t("beta") }}</span></h2>
    <label class="check">
      <input type="checkbox" :checked="settings.screenRead" @change="toggleScreenRead" />
      <span>
        <span class="name">{{ t("Read the screen ({key})", { key: settings.shortcuts.screenRead?.label || t("Not set") }) }}</span>
        <span class="help">{{
          t(
            "For what can't be copied. On the Well of Souls: the tier of each option, for the item shown on screen. On the Runeshape tome: the price of each rune beside its line, until you press a key, click or scroll (10 seconds at most). DabloonPoe reads the screen with Windows' text recognition only when you press the key, and sends nothing to the game. Turned off, the key goes back to the game.",
          )
        }}</span>
      </span>
    </label>
    <p class="help">{{ t("On the game's Currency tab: the price of each stack in its cell, and the total.") }}</p>
    <p class="help">{{ t("Each screen read needs its own key press. The labels hide as soon as you press a key, click or scroll, when you leave the game, and after 10 seconds at most. Press the shortcut again to read the page again.") }}</p>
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
        <span class="help">{{ t("Its price label is drawn in this colour, so the best reward of a list (tome, stash tab…) shows at a glance.") }}</span>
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
