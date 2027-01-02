<script setup lang="ts">
// Compact pricing quick-reference cheat sheet (shown from TradePanel's ? icon or optional global shortcut).
import { onMounted } from "vue";
import AppIcon from "./AppIcon.vue";
import { t } from "../i18n";

const props = defineProps<{
  hasSession?: boolean;
  standalone?: boolean;
}>();

const emit = defineEmits<{
  openOption: [search: string];
  close: [];
  layout: [];
}>();

onMounted(() => {
  if (props.standalone) emit("layout");
});
</script>

<template>
  <section class="pricing-guide" :class="{ standalone }">
    <header class="guide-head">
      <h3>{{ t("Pricing Quick Guide") }}</h3>
      <button v-if="!standalone" type="button" class="guide-close" :title="t('Back to Trade')" :aria-label="t('Back to Trade')" @click="emit('close')">
        <AppIcon name="x" />
      </button>
    </header>

    <table class="guide-table">
      <thead>
        <tr>
          <th>{{ t("Signal") }}</th>
          <th>{{ t("Best action") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="dot good">●</span> <strong>{{ t("High") }}</strong></td>
          <td>{{ t("List at Estimated Value, or the low end of Range to sell fast.") }}</td>
        </tr>
        <tr>
          <td><span class="dot warn">●</span> <strong>{{ t("Medium") }}</strong> <span class="sub">(6+)</span></td>
          <td>{{ t("Start near the low end of Range. Bump toward median only if cheaper comps have lower Gear Score; undercut if days old.") }}</td>
        </tr>
        <tr>
          <td><span class="dot warn">●</span> <strong>{{ t("Medium") }}</strong> <span class="sub">(≤ 5 / Higher-tier)</span></td>
          <td>{{ t("Don't trust the midpoint. Treat the cheapest non-Low? listing as a ceiling, then click -10% or untick 1 secondary mod for your floor.") }}</td>
        </tr>
        <tr>
          <td><span class="dot bad">●</span> <strong>{{ t("Low") }}</strong> <span class="sub">(&lt; 5)</span></td>
          <td>{{ t("Search is too strict. Click -10% or untick the weakest mod until you have ~8+ comps.") }}</td>
        </tr>
        <tr>
          <td><span class="dot bad">●</span> <strong>{{ t("Low") }}</strong> <span class="sub">(5+)</span></td>
          <td>{{ t("Mixed tiers or wide spread. Match the cheapest fresh (< 24 h) listing near your Gear Score, or tick 1 more key mod.") }}</td>
        </tr>
      </tbody>
    </table>

    <ul class="guide-rules">
      <li><strong>{{ t("Listing age beats asking price:") }}</strong> {{ t("A similar or stronger item sitting unsold for 2–5+ days is a ceiling, not a target.") }}</li>
      <li><strong>{{ t("Low? badge:") }}</strong> {{ t("Possible bait or underpriced — hover the eye icon to check for corruptions or drawbacks before pricing against it.") }}</li>
      <li><strong>{{ t("POESESSID tag on a Pseudo row:") }}</strong> {{ t("GGG requires a session for weighted sums (e.g. combined flat elemental damage). Without it, untick the weaker element to avoid false-scarcity spikes.") }}</li>
    </ul>

    <div class="guide-session">
      <template v-if="hasSession">
        <span class="session-ok">{{ t("POESESSID active — combined elemental & weighted searches enabled.") }}</span>
      </template>
      <template v-else>
        <div class="session-copy">
          <span class="session-tip">{{ t("Tip: Add POESESSID for accurate multi-element searches (pathofexile.com → F12 → Application / Edge: + → Application / Firefox: Storage → Cookies).") }}</span>
          <button type="button" class="session-btn" @click="emit('openOption', 'POESESSID')">
            <AppIcon name="settings" /> {{ t("Add POESESSID") }}
          </button>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.pricing-guide {
  display: flex;
  flex-direction: column;
  gap: 0.55em;
  overflow: auto;
  min-height: 0;
  padding: 0.25em 0.15em 0.2em;
  color: var(--text2);
  font-size: calc(var(--u) * 0.84);
  line-height: 1.35;
}
.pricing-guide.standalone {
  width: min(36em, 92vw);
  max-height: 82vh;
  padding: 0.55em 0.7em;
}
.guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
}
.guide-head h3 {
  margin: 0;
  color: var(--text);
  font-size: calc(var(--u) * 0.96);
  font-weight: 600;
}
.guide-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.18em;
  border-radius: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.guide-close:hover, .guide-close:focus-visible {
  color: var(--text);
  background: var(--raised);
  border-color: var(--line);
}
.guide-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--pane);
  border: 1px solid var(--line);
  border-radius: 4px;
}
.guide-table th, .guide-table td {
  padding: 0.36em 0.48em;
  text-align: left;
  vertical-align: top;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}
.guide-table tr:last-child td {
  border-bottom: none;
}
.guide-table th {
  color: var(--muted);
  font-size: calc(var(--u) * 0.76);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: color-mix(in srgb, var(--raised) 65%, transparent);
}
.guide-table td:first-child {
  white-space: nowrap;
  color: var(--text);
}
.dot { margin-right: 0.2em; font-size: 0.85em; }
.dot.good { color: var(--good); }
.dot.warn { color: var(--warn); }
.dot.bad { color: var(--bad); }
.sub { color: var(--muted); font-size: calc(var(--u) * 0.76); }
.guide-rules {
  margin: 0;
  padding-left: 1.15em;
  display: flex;
  flex-direction: column;
  gap: 0.28em;
}
.guide-rules strong { color: var(--text); font-weight: 600; }
.guide-session {
  padding: 0.42em 0.55em;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--raised) 55%, var(--field));
}
.session-ok {
  color: var(--good);
  font-size: calc(var(--u) * 0.8);
}
.session-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.4em;
}
.session-tip {
  color: var(--muted);
  font-size: calc(var(--u) * 0.8);
}
.session-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.24em 0.6em;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--line));
  background: color-mix(in srgb, var(--accent) 14%, var(--raised));
  color: var(--accent);
  font-size: calc(var(--u) * 0.8);
  font-weight: 600;
  cursor: pointer;
}
.session-btn:hover, .session-btn:focus-visible {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 24%, var(--raised));
  color: var(--text);
}
</style>
