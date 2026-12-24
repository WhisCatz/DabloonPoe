<script setup lang="ts">
// Obsidian-style 2-column Options layout: left sidebar navigation + search, right detail card.
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Component } from "vue";
import AppIcon from "./AppIcon.vue";
import { t } from "../i18n";
import { remembered } from "../options-place";
import ShortcutSettings from "./ShortcutSettings.vue";
import WindowSettings from "./WindowSettings.vue";
import OverlaySettings from "./OverlaySettings.vue";
import PriceSettings from "./PriceSettings.vue";
import TradeSettings from "./TradeSettings.vue";
import ProfileSettings from "./ProfileSettings.vue";
import ItemCheckSettings from "./ItemCheckSettings.vue";
import ExperimentalSettings from "./ExperimentalSettings.vue";
import AboutSettings from "./AboutSettings.vue";
import BackupSettings from "./BackupSettings.vue";
import LeagueSetting from "./LeagueSetting.vue";

const props = defineProps<{ startSearch?: { text: string } | null }>();

interface Section {
  id: string;
  title: string;
  group: "options" | "system";
  icon: "palette" | "settings" | "search" | "panels-top-left" | "coins" | "user" | "eye" | "globe" | "vault" | "circle-question-mark";
  component: Component;
  badge?: string;
}

const SECTIONS: Section[] = [
  { id: "window", title: "Appearance", group: "options", icon: "palette", component: WindowSettings },
  { id: "shortcuts", title: "Shortcuts", group: "options", icon: "settings", component: ShortcutSettings },
  { id: "trade", title: "Price check", group: "options", icon: "search", component: TradeSettings },
  { id: "overlay", title: "Overlay", group: "options", icon: "panels-top-left", component: OverlaySettings },
  { id: "prices", title: "Prices", group: "options", icon: "coins", component: PriceSettings },
  { id: "profiles", title: "Build profiles", group: "options", icon: "user", component: ProfileSettings },
  { id: "items", title: "Item check", group: "options", icon: "eye", component: ItemCheckSettings },
  { id: "experimental", title: "Experimental", group: "system", icon: "globe", component: ExperimentalSettings, badge: "beta" },
  { id: "backup", title: "Backup", group: "system", icon: "vault", component: BackupSettings },
  { id: "about", title: "About", group: "system", icon: "circle-question-mark", component: AboutSettings },
];

const activeId = remembered("activeTab", "window");
const activeSection = computed(() => SECTIONS.find((s) => s.id === activeId.value) ?? SECTIONS[0]);

// Search across all sections (they stay mounted with v-show so textContent is always searchable).
const query = ref("");
const bodies = ref<Record<string, HTMLElement | null>>({});
const found = ref<Set<string> | null>(null);
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const LINES = "label, li, p, h3, tr, summary, .row, option";
const results = ref<Element[]>([]);
const current = ref(0);

const optionNav = computed(() => SECTIONS.filter((s) => s.group === "options" && (!found.value || found.value.has(s.id))));
const systemNav = computed(() => SECTIONS.filter((s) => s.group === "system" && (!found.value || found.value.has(s.id))));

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
  if (!SECTIONS.some((s) => s.id === activeId.value)) activeId.value = "window";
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

        <template v-if="systemNav.length">
          <div class="nav-group">{{ t("System") }}</div>
          <button
            v-for="s in systemNav"
            :key="s.id"
            type="button"
            class="nav-item"
            :class="{ active: activeId === s.id }"
            @click="activeId = s.id"
          >
            <AppIcon :name="s.icon" class="nav-icon" />
            <span>{{ t(s.title) }}</span>
            <span v-if="s.badge" class="nav-badge">{{ t(s.badge) }}</span>
          </button>
        </template>

        <p v-if="found && !optionNav.length && !systemNav.length" class="no-hits">{{ t("No matching settings.") }}</p>
      </nav>
    </aside>

    <div class="content">
      <LeagueSetting />
      <div class="section-card pane">
        <header class="section-head">
          <h2>{{ t(activeSection.title) }}</h2>
        </header>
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
  </div>
</template>

<style scoped>
.settings-shell {
  display: grid;
  grid-template-columns: 13.5em minmax(0, 1fr);
  gap: 1em;
  align-items: start;
}
.sidebar {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65em;
  padding-right: 0.75em;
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
  gap: 0.15em;
}
.nav-group {
  font-size: calc(var(--u) * 0.76);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  padding: 0.6em 0.65em 0.2em;
}
.nav-group:first-child { padding-top: 0.1em; }
.nav-item {
  display: flex;
  align-items: center;
  gap: 0.55em;
  width: 100%;
  padding: 0.42em 0.65em;
  border-radius: 7px;
  background: transparent;
  color: var(--text2);
  font-size: calc(var(--u) * 0.9);
  font-weight: 500;
  text-align: left;
}
.nav-item:hover {
  background: var(--raised);
  color: var(--text);
}
.nav-item.active {
  background: var(--raised);
  color: var(--text);
  font-weight: 600;
  box-shadow: inset 2px 0 0 var(--accent);
}
.nav-icon {
  width: 1em;
  height: 1em;
  opacity: 0.82;
  flex: none;
}
.nav-item.active .nav-icon { opacity: 1; color: var(--accent); }
.nav-badge {
  margin-left: auto;
  font-size: calc(var(--u) * 0.72);
  color: var(--muted);
}
.no-hits {
  padding: 0.5em 0.65em;
  color: var(--muted);
  font-size: calc(var(--u) * 0.86);
}
.content {
  display: flex;
  flex-direction: column;
  gap: 0.65em;
  min-width: 0;
}
.section-card {
  padding: 0.85em 1.1em 1.1em;
}
.section-head {
  padding-bottom: 0.5em;
  margin-bottom: 0.65em;
  border-bottom: 1px solid var(--line);
}
.section-head h2 {
  font-size: calc(var(--u) * 1.2);
  font-weight: 600;
}
.option-body :deep(> section) { margin-top: 0; }
.option-body :deep(> section > h2:first-child) { display: none; }
.option-body :deep(.search-hit) { outline: 1px dashed var(--accent); outline-offset: 2px; border-radius: 3px; }
.option-body :deep(.search-current) { outline: 2px solid var(--accent); }
</style>
