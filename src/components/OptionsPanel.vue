<script setup lang="ts">
// Obsidian-style 2-column Options layout: left sidebar navigation + search, right open canvas with capsules.
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Component } from "vue";
import AppIcon from "./AppIcon.vue";
import type { IconName } from "../icons";
import { t } from "../i18n";
import { remembered } from "../options-place";
import ShortcutSettings from "./ShortcutSettings.vue";
import WindowSettings from "./WindowSettings.vue";
import TradeSettings from "./TradeSettings.vue";
import CompareSettings from "./CompareSettings.vue";
import BuildProfileSettings from "./BuildProfileSettings.vue";
import StatRankingSettings from "./StatRankingSettings.vue";
import ExperimentalSettings from "./ExperimentalSettings.vue";
import StashSettings from "./StashSettings.vue";
import RegexSettings from "./RegexSettings.vue";
import LeagueSetting from "./LeagueSetting.vue";

const props = defineProps<{ startSearch?: { text: string } | null }>();

interface Section {
  id: string;
  title: string;
  group: "options" | "core";
  icon: IconName;
  component: Component;
}

const SECTIONS: Section[] = [
  { id: "general", title: "General", group: "options", icon: "settings", component: WindowSettings },
  { id: "shortcuts", title: "Shortcuts", group: "options", icon: "keyboard", component: ShortcutSettings },
  { id: "trade", title: "Price check", group: "core", icon: "search", component: TradeSettings },
  { id: "compare", title: "Compare item", group: "core", icon: "scale", component: CompareSettings },
  { id: "profiles", title: "Build profile", group: "core", icon: "user", component: BuildProfileSettings },
  { id: "ranking", title: "Stat ranking", group: "core", icon: "bar-chart", component: StatRankingSettings },
  { id: "screen-read", title: "Screen read", group: "core", icon: "eye", component: ExperimentalSettings },
  { id: "stash-value", title: "Stash value", group: "core", icon: "vault", component: StashSettings },
  { id: "regex", title: "Regex", group: "core", icon: "regex", component: RegexSettings },
];

const activeId = remembered("activeTab", "general");

// Search across all sections (they stay mounted with v-show so textContent is always searchable).
const query = ref("");
const bodies = ref<Record<string, HTMLElement | null>>({});
const found = ref<Set<string> | null>(null);
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const LINES = "label, li, p, h2, h3, tr, summary, .row, .setting-row, option";
const results = ref<Element[]>([]);
const current = ref(0);

const optionNav = computed(() => SECTIONS.filter((s) => s.group === "options" && (!found.value || found.value.has(s.id))));
const coreNav = computed(() => SECTIONS.filter((s) => s.group === "core" && (!found.value || found.value.has(s.id))));

watch(query, async (text) => {
  for (const el of document.querySelectorAll(".search-hit")) el.classList.remove("search-hit");
  document.querySelector(".search-current")?.classList.remove("search-current");
  const q = fold(text.trim());
  if (!q) {
    found.value = null;
    results.value = [];
    return;
  }
  const hits = new Set<string>();
  for (const sec of SECTIONS) {
    const body = bodies.value[sec.id];
    if (fold(t(sec.title)).includes(q) || (body && fold(body.textContent ?? "").includes(q))) hits.add(sec.id);
  }
  found.value = hits;
  if (hits.size && !hits.has(activeId.value)) {
    activeId.value = SECTIONS.find((s) => hits.has(s.id))!.id;
  }
  await nextTick();
  const all: Element[] = [];
  for (const sec of SECTIONS.filter((s) => hits.has(s.id))) {
    const body = bodies.value[sec.id];
    if (!body) continue;
    const has = (el: Element) => fold(el.textContent ?? "").includes(q);
    const lines = [...body.querySelectorAll(LINES)].filter((el) => has(el) && ![...el.querySelectorAll(LINES)].some(has));
    all.push(...lines.slice(0, 120));
  }
  for (const el of all) el.classList.add("search-hit");
  results.value = all;
  if (all.length) goTo(0);
});

function goTo(index: number) {
  const list = results.value;
  document.querySelector(".search-current")?.classList.remove("search-current");
  if (!list.length) return;
  current.value = (index + list.length) % list.length;
  const el = list[current.value];
  const owner = SECTIONS.find((s) => bodies.value[s.id]?.contains(el));
  if (owner) activeId.value = owner.id;
  nextTick(() => {
    el.classList.add("search-current");
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

async function startSearch(text: string) {
  for (let i = 0; i < 15; i++) {
    query.value = "";
    await nextTick();
    query.value = text;
    await new Promise((r) => setTimeout(r, 80));
    if (results.value.length || props.startSearch?.text !== text) return;
  }
}
watch(() => props.startSearch, (search) => search && startSearch(search.text), { immediate: true });

onMounted(() => {
  if (activeId.value === "window" || activeId.value === "overlay" || activeId.value === "about" || activeId.value === "backup") activeId.value = "general";
  else if (activeId.value === "prices") activeId.value = "trade";
  else if (activeId.value === "items") activeId.value = "ranking";
  else if (activeId.value === "experimental") activeId.value = "screen-read";
  else if (!SECTIONS.some((s) => s.id === activeId.value)) activeId.value = "general";
});
onUnmounted(() => {
  for (const el of document.querySelectorAll(".search-hit, .search-current")) el.classList.remove("search-hit", "search-current");
});
</script>

<template>
  <div class="settings-shell">
    <aside class="sidebar">
      <div class="search-box">
        <input
          v-model="query"
          type="search"
          :placeholder="t('Search settings…')"
          :aria-label="t('Search settings')"
          @keydown.enter.prevent="goTo(current + ($event.shiftKey ? -1 : 1))"
        />
        <span v-if="found" class="match-count">
          {{ results.length ? `${current + 1}/${results.length}` : t("0") }}
        </span>
      </div>

      <nav class="nav-list" :aria-label="t('Settings categories')">
        <template v-if="optionNav.length">
          <div class="nav-group">{{ t("Options") }}</div>
          <button
            v-for="s in optionNav"
            :key="s.id"
            type="button"
            class="nav-item"
            :class="{ active: activeId === s.id }"
            @click="activeId = s.id"
          >
            <AppIcon :name="s.icon" class="nav-icon" />
            <span>{{ t(s.title) }}</span>
          </button>
        </template>

        <template v-if="coreNav.length">
          <div class="nav-group">{{ t("Core Features") }}</div>
          <button
            v-for="s in coreNav"
            :key="s.id"
            type="button"
            class="nav-item"
            :class="{ active: activeId === s.id }"
            @click="activeId = s.id"
          >
            <AppIcon :name="s.icon" class="nav-icon" />
            <span>{{ t(s.title) }}</span>
          </button>
        </template>

        <p v-if="found && !optionNav.length && !coreNav.length" class="no-hits">{{ t("No matching settings.") }}</p>
      </nav>
    </aside>

    <div class="settings-content">
      <LeagueSetting />
      <div
        v-for="s in SECTIONS"
        v-show="activeId === s.id"
        :key="s.id"
        :ref="(el) => (bodies[s.id] = el as HTMLElement | null)"
        class="option-body"
      >
        <component :is="s.component" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-shell {
  display: grid;
  grid-template-columns: 13.5em minmax(0, 1fr);
  gap: 1.25em;
  align-items: start;
}
.sidebar {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6em;
  padding: 0.25em 0.9em 0.5em 0.15em;
  border-right: 1px solid var(--line);
}
.search-box {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.35em;
}
.search-box input {
  width: 100%;
  font-size: calc(var(--u) * 0.88);
  padding: 0.32em 0.6em;
}
.match-count {
  flex: none;
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}
.nav-list {
  display: flex;
  flex-direction: column;
  gap: 0.2em;
}
.nav-group {
  font-family: var(--font-display);
  font-size: calc(var(--u) * 0.88);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--muted);
  padding: 0.7em 0.55em 0.2em;
}
.nav-group:first-child { padding-top: 0.1em; }
.nav-item {
  display: flex;
  align-items: center;
  gap: 0.55em;
  width: 100%;
  padding: 0.42em 0.6em;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text2);
  font-size: calc(var(--u) * 0.9);
  font-weight: 500;
  text-align: left;
}
.nav-item:hover {
  background: color-mix(in srgb, var(--raised) 70%, transparent);
  color: var(--text);
}
.nav-item.active {
  background: var(--raised);
  border-color: var(--line2);
  color: var(--text);
  font-weight: 600;
}
.nav-icon {
  width: 1em;
  height: 1em;
  opacity: 0.82;
  flex: none;
}
.nav-item.active .nav-icon { opacity: 1; color: var(--accent); }
.no-hits {
  padding: 0.5em 0.65em;
  color: var(--muted);
  font-size: calc(var(--u) * 0.86);
}
.settings-content {
  display: flex;
  flex-direction: column;
  gap: 0.75em;
  min-width: 0;
  padding: 0.25em 0.45em 1.5em 0.2em;
}
.option-body :deep(> section) { margin-top: 0; display: block; }
.option-body :deep(> section > h2:first-child) { display: none; }
.option-body :deep(.search-hit) { outline: 1px dashed var(--accent); outline-offset: 2px; border-radius: 3px; }
.option-body :deep(.search-current) { outline: 2px solid var(--accent); }
</style>
