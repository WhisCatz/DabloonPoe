<script setup lang="ts">
// Expedition cheatsheet overlay: searchable Rumors / Unique Maps / Bosses / Sagas table
// plus a compact Notes tab, styled strictly with active theme variables.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { t } from "../i18n";
import {
  EXPEDITION_NOTES,
  EXPEDITION_SECTIONS,
  filterExpeditionEntries,
  type ExpeditionRating,
} from "../item/expedition";

const emit = defineEmits<{ layout: [] }>();

const tab = ref<"sheet" | "notes">("sheet");
const query = ref("");

const grouped = computed(() => {
  const hits = filterExpeditionEntries(query.value);
  return EXPEDITION_SECTIONS
    .map((sec) => ({ ...sec, rows: hits.filter((e) => e.section === sec.id) }))
    .filter((g) => g.rows.length > 0);
});

const ratingClass = (r: ExpeditionRating) => `rk-${r.replace("+", "p")}`;

watch([tab, query], () => nextTick(() => emit("layout")));
onMounted(() => nextTick(() => emit("layout")));
</script>

<template>
  <section class="expedition">
    <header class="head">
      <h2>{{ t("Expedition Cheatsheet") }}</h2>
      <div class="tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="tab === 'sheet'" :class="{ active: tab === 'sheet' }" @click="tab = 'sheet'">
          {{ t("Cheatsheet") }}
        </button>
        <button type="button" role="tab" :aria-selected="tab === 'notes'" :class="{ active: tab === 'notes' }" @click="tab = 'notes'">
          {{ t("Notes") }}
        </button>
      </div>
    </header>

    <template v-if="tab === 'sheet'">
      <div class="search-row">
        <input
          v-model="query"
          type="search"
          :placeholder="t('Filter rumor, map, mod, or rating…')"
          :aria-label="t('Filter expedition cheatsheet')"
        />
        <button v-if="query" type="button" class="quiet clear" @click="query = ''">{{ t("Clear") }}</button>
      </div>

      <div v-if="grouped.length" class="groups">
        <div v-for="g in grouped" :key="g.id" class="group pane">
          <h3>{{ t(g.title) }}</h3>
          <table>
            <thead>
              <tr>
                <th>{{ t("Rumor") }}</th>
                <th>{{ t("Map Type") }}</th>
                <th>{{ t("Mods") }}</th>
                <th class="col-rating">{{ t("Rating") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in g.rows" :key="`${g.id}-${row.rumor}`">
                <td class="rumor">{{ row.rumor }}</td>
                <td class="map">{{ row.mapType || "—" }}</td>
                <td class="mods">{{ row.mods }}</td>
                <td class="col-rating">
                  <span v-if="row.rating" class="rating" :class="ratingClass(row.rating)">{{ row.rating }}</span>
                  <span v-else class="unranked">—</span>
                  <span v-if="row.ratingNote" class="note-tag">{{ row.ratingNote }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p v-else class="pane empty">{{ t("No matching entries.") }}</p>
    </template>

    <ul v-else class="notes pane">
      <li v-for="n in EXPEDITION_NOTES" :key="n.topic">
        <span class="topic">{{ n.topic }}</span>
        <span class="desc">{{ n.text }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.expedition { display: flex; flex-direction: column; gap: 0.45em; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; padding-right: var(--actions-room, 8.4rem); }
.head h2 { margin: 0; padding-right: 0; font-size: calc(var(--u) * 1.15); font-weight: 600; color: var(--text); white-space: nowrap; }
.tabs { display: inline-flex; gap: 0.2em; padding: 0.14em; border-radius: 6px; background: var(--pane); border: 1px solid var(--line); }
.tabs button { padding: 0.22em 0.7em; border-radius: 4px; background: transparent; color: var(--text2); font-size: calc(var(--u) * 0.86); font-weight: 600; border: 0; }
.tabs button:hover { color: var(--text); background: var(--raised); }
.tabs button.active { background: var(--raised); color: var(--accent); box-shadow: inset 0 0 0 1px var(--line2); }

.search-row { display: flex; align-items: center; gap: 0.35em; }
.search-row input { flex: 1; min-width: 0; padding: 0.32em 0.6em; font-size: calc(var(--u) * 0.88); }
.search-row .clear { padding: 0.28em 0.55em; font-size: calc(var(--u) * 0.82); }

.groups { display: flex; flex-direction: column; gap: 0.38em; max-height: 36em; overflow-y: auto; }
.group { padding: 0.45em 0.65em; }
.group h3 { margin: 0 0 0.28em; font-size: calc(var(--u) * 0.8); font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }

table { width: 100%; border-collapse: collapse; font-size: calc(var(--u) * 0.88); }
th { text-align: left; font-weight: 600; color: var(--muted); font-size: calc(var(--u) * 0.78); padding: 0.15em 0.35em 0.28em; border-bottom: 1px solid var(--line); }
td { padding: 0.24em 0.35em; border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent); vertical-align: middle; }
tbody tr:last-child td { border-bottom: 0; }
.rumor { color: var(--text); font-weight: 500; }
.map { color: var(--text2); }
.mods { color: var(--current-mods); }
.col-rating { text-align: right; white-space: nowrap; }

.rating { display: inline-block; min-width: 2.1em; text-align: center; padding: 0.04em 0.4em; border-radius: 4px; font-size: calc(var(--u) * 0.8); font-weight: 700; border: 1px solid var(--line2); }
.rating.rk-Sp { background: color-mix(in srgb, var(--accent) 22%, var(--field)); color: var(--accent); border-color: var(--accent); }
.rating.rk-Ap { background: color-mix(in srgb, var(--good) 20%, var(--field)); color: var(--good); border-color: var(--good); }
.rating.rk-A { background: color-mix(in srgb, var(--info) 18%, var(--field)); color: var(--info); border-color: var(--info); }
.rating.rk-Bp, .rating.rk-B { background: color-mix(in srgb, var(--abyssal) 18%, var(--field)); color: var(--abyssal); border-color: var(--abyssal); }
.rating.rk-C { background: color-mix(in srgb, var(--muted) 16%, var(--field)); color: var(--text2); border-color: var(--muted); }
.rating.rk-D { background: color-mix(in srgb, var(--bad) 18%, var(--field)); color: var(--bad); border-color: var(--bad); }
.unranked { color: var(--muted); font-size: calc(var(--u) * 0.85); }
.note-tag { margin-left: 0.3em; font-size: calc(var(--u) * 0.76); color: var(--muted); }

.empty { margin: 0; color: var(--muted); font-size: calc(var(--u) * 0.88); }

.notes { list-style: none; margin: 0; padding: 0.55em 0.75em; display: flex; flex-direction: column; gap: 0.48em; }
.notes li { display: flex; flex-direction: column; gap: 0.1em; padding-bottom: 0.42em; border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent); }
.notes li:last-child { padding-bottom: 0; border-bottom: 0; }
.topic { font-size: calc(var(--u) * 0.84); font-weight: 600; color: var(--accent); }
.desc { font-size: calc(var(--u) * 0.88); color: var(--text2); line-height: 1.38; }
</style>
