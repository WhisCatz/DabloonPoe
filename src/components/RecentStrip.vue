<script setup lang="ts">
import { t } from "../i18n";
import type { RecentItemEntry } from "../recent-items";

defineProps<{
  entries: readonly RecentItemEntry[];
  activeKey?: string;
}>();

const emit = defineEmits<{
  select: [entry: RecentItemEntry];
}>();
</script>

<template>
  <nav v-if="entries.length >= 2" class="recent-strip" :aria-label="t('Recent items')">
    <span class="recent-label">{{ t("Recent") }}</span>
    <div class="recent-pills">
      <button
        v-for="entry in entries"
        :key="entry.key"
        type="button"
        class="recent-pill"
        :class="{ active: entry.key === activeKey }"
        :aria-current="entry.key === activeKey ? 'true' : undefined"
        :title="entry.label"
        @click="emit('select', entry)"
      >
        {{ entry.label }}
      </button>
    </div>
  </nav>
</template>

<style scoped>
.recent-strip {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.6em;
  margin-top: 0.35em;
  padding: 0.45em 0.5em 0.22em;
  border-top: 1px solid var(--line);
  min-width: 0;
}
.recent-label {
  flex: none;
  color: var(--muted);
  font-size: calc(var(--u) * 0.76);
  font-weight: 500;
}
.recent-pills {
  display: flex;
  align-items: center;
  gap: 0.42em;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.recent-pills::-webkit-scrollbar { display: none; }
.recent-pill {
  flex: none;
  max-width: 11.5em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0.22em 0.62em;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: var(--field);
  color: var(--text2);
  font-size: calc(var(--u) * 0.76);
  font-weight: 500;
  line-height: 1.25;
}
.recent-pill:hover {
  border-color: var(--line2);
  color: var(--text);
  background: var(--btn-hover);
}
.recent-pill.active,
.recent-pill.active:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 16%, var(--field));
  color: var(--text);
  font-weight: 600;
}
</style>
