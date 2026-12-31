<script setup lang="ts">
// Price check settings: account, search defaults, auto-ticking rules, overlay behavior, and poe.ninja prices.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { DEFAULT_TRADE_OPTIONS, SALE_TYPES, type AlwaysTick, type GrantedSkillTicks } from "../item/trade";
import type { SaleType } from "../settings";
import { t } from "../i18n";
import TradeAccountSettings from "./TradeAccountSettings.vue";
import PriceSettings from "./PriceSettings.vue";

const settings = ref<Settings | null>(null);
const minPercent = ref(90);

const trade = () => ({ ...DEFAULT_TRADE_OPTIONS, ...settings.value?.trade });

const ALWAYS: { kind: AlwaysTick; label: string }[] = [
  { kind: "defences", label: "Defences (Armour, Evasion, ES)" },
  { kind: "resistances", label: "Resistance totals" },
  { kind: "life", label: "Maximum Life" },
  { kind: "attributes", label: "Attribute totals" },
  { kind: "dps", label: "Total DPS" },
  { kind: "pdps", label: "Physical DPS" },
  { kind: "edps", label: "Elemental DPS" },
];

function setAlways(kind: AlwaysTick, on: boolean) {
  const current = trade().alwaysTick ?? [];
  update({ alwaysTick: ALWAYS.map((a) => a.kind).filter((k) => (k === kind ? on : current.includes(k))) });
}

async function update(change: Partial<Settings["trade"]>) {
  if (!settings.value) return;
  settings.value = { ...settings.value, trade: { ...trade(), ...change } };
  await saveSettings({ trade: change });
}

function setTierRange(from: number, to: number) {
  update({ tickTierMin: Math.min(from, to), tickTier: Math.max(from, to) });
}

function setMinPercent(event: Event) {
  minPercent.value = Number((event.target as HTMLInputElement).value);
  update({ minPercent: minPercent.value });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  minPercent.value = Math.max(50, Math.min(100, trade().minPercent));
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => {
    settings.value = payload;
    minPercent.value = Math.max(50, Math.min(100, trade().minPercent));
  });
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="trade-settings">
    <h2>{{ t("Price check") }}</h2>

    <h3 class="settings-group-title">{{ t("Account") }}</h3>
    <div class="settings-capsule">
      <TradeAccountSettings />
    </div>

    <h3 class="settings-group-title">{{ t("Search defaults") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Items searched") }}</span>
          <span class="setting-desc">{{ t("Match any item of the same type or only the exact base.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().sameBase ? 'base' : 'kind'" :aria-label="t('Items searched')" @change="update({ sameBase: ($event.target as HTMLSelectElement).value === 'base' })">
            <option value="kind">{{ t("Any same item type") }}</option>
            <option value="base">{{ t("Same base only") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Modifier values") }}</span>
          <span class="setting-desc">
            {{
              minPercent >= 100
                ? t("Exact values (values under 10 always stay exact).")
                : t("100% = exact · Example: +100 Life searches from +{value} (values under 10 stay exact).", { value: minPercent })
            }}
          </span>
        </div>
        <div class="setting-control slider-control">
          <span class="slider-val">{{ minPercent }}%</span>
          <input
            type="range"
            min="50"
            max="100"
            step="1"
            :aria-label="t('Modifier values')"
            :value="minPercent"
            :style="{ '--fill': `${(minPercent - 50) / 0.5}%` }"
            @change="setMinPercent"
            @input="minPercent = Number(($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Listings") }}</span>
          <span class="setting-desc">{{ t("Instant Buyout shows items you can buy without whispering.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().saleType" :aria-label="t('Listings')" @change="update({ saleType: ($event.target as HTMLSelectElement).value as SaleType })">
            <option v-for="s in SALE_TYPES" :key="s.id" :value="s.id">{{ t(s.label) }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Listings per search") }}</span>
          <span class="setting-desc">{{ t("More listings use extra trade API requests.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().listings" :aria-label="t('Listings per search')" @change="update({ listings: Number(($event.target as HTMLSelectElement).value) })">
            <option :value="10">{{ t("10 cheapest (recommended)") }}</option>
            <option :value="20">{{ t("20 cheapest") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Initial rarity filter") }}</span>
          <span class="setting-desc">{{ t("Items are searched in their own rarity by default (Normal, Magic, Rare). Can still be changed in the overlay.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().rarityFilter ?? 'item'" :aria-label="t('Initial rarity filter')" @change="update({ rarityFilter: ($event.target as HTMLSelectElement).value as 'normal-magic' | 'none' | 'item' })">
            <option value="item">{{ t("Item's own rarity") }}</option>
            <option value="normal-magic">{{ t("Normal & Magic (crafting bases)") }}</option>
            <option value="none">{{ t("Any rarity") }}</option>
          </select>
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Auto-tick defaults") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Initial ticked rows") }}</span>
          <span class="setting-desc">{{ t("All or None overrides tier, total, and unique defaults below.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().startTicks ?? 'settings'" :aria-label="t('Initial ticked rows')" @change="update({ startTicks: ($event.target as HTMLSelectElement).value as 'settings' | 'all' | 'none' })">
            <option value="settings">{{ t("Use settings below") }}</option>
            <option value="all">{{ t("All rows") }}</option>
            <option value="none">{{ t("None") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Totals, defences & DPS") }}</span>
          <span class="setting-desc">{{ t("Search summed totals, individual modifiers, or both.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().totals ?? 'total'" :aria-label="t('Totals, defences & DPS')" @change="update({ totals: ($event.target as HTMLSelectElement).value as 'total' | 'mods' | 'both' })">
            <option value="total">{{ t("By total") }}</option>
            <option value="mods">{{ t("By modifier") }}</option>
            <option value="both">{{ t("Both") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row stack">
        <div class="setting-info">
          <span class="setting-name">{{ t("Always-ticked totals") }}</span>
          <span class="setting-desc">{{ t("Automatically ticked regardless of modifier tier.") }}</span>
        </div>
        <div class="always-grid">
          <label v-for="a in ALWAYS" :key="a.kind" class="always-item">
            <input type="checkbox" :checked="(trade().alwaysTick ?? []).includes(a.kind)" @change="setAlways(a.kind, ($event.target as HTMLInputElement).checked)" />
            <span>{{ t(a.label) }}</span>
          </label>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Auto-tick ranked stats") }}</span>
          <span class="setting-desc">{{ t("Ticks high-ranked stats from your active build profile.") }}</span>
        </div>
        <div class="setting-control">
          <select
            :value="trade().autoTickPremium === false ? 'off' : (trade().autoTickRank ?? 'A')"
            :aria-label="t('Auto-tick ranked stats')"
            @change="(() => { const v = ($event.target as HTMLSelectElement).value as 'off' | 'S+' | 'S' | 'A'; update({ autoTickRank: v, autoTickPremium: v !== 'off' }); })()"
          >
            <option value="A">{{ t("S+, S & A (recommended)") }}</option>
            <option value="S">{{ t("S+ & S only") }}</option>
            <option value="S+">{{ t("S+ only") }}</option>
            <option value="off">{{ t("Off") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Unique item modifiers") }}</span>
          <span class="setting-desc">{{ t("Which modifiers on unique items start ticked.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().uniqueTicks ?? 'rolled'" :aria-label="t('Unique item modifiers')" @change="update({ uniqueTicks: ($event.target as HTMLSelectElement).value as 'rolled' | 'all' | 'none' })">
            <option value="rolled">{{ t("Rolled values only") }}</option>
            <option value="all">{{ t("All modifiers") }}</option>
            <option value="none">{{ t("None (name only)") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Granted skills") }}</span>
          <span class="setting-desc">{{ t("Which leveled granted skills start ticked on price checks.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="trade().grantedSkillTicks ?? 'all'" :aria-label="t('Granted skills')" @change="update({ grantedSkillTicks: ($event.target as HTMLSelectElement).value as GrantedSkillTicks })">
            <option value="all">{{ t("All leveled (except shields)") }}</option>
            <option value="high">{{ t("Level 19+ only") }}</option>
            <option value="all-with-shields">{{ t("All leveled (including shields)") }}</option>
            <option value="off">{{ t("Off") }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Tier range ticked") }}</span>
          <span class="setting-desc">{{ t("Automatically tick modifiers within this tier range.") }}</span>
        </div>
        <div class="setting-control inline-pair">
          <select :value="trade().tickTierMin" :aria-label="t('Minimum tier')" @change="setTierRange(Number(($event.target as HTMLSelectElement).value), trade().tickTier)">
            <option v-for="n in 10" :key="n" :value="n">T{{ n }}</option>
          </select>
          <span class="sep">{{ t("to") }}</span>
          <select :value="trade().tickTier" :aria-label="t('Maximum tier')" @change="setTierRange(trade().tickTierMin, Number(($event.target as HTMLSelectElement).value))">
            <option v-for="n in 10" :key="n" :value="n">T{{ n }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Fallback best tiers") }}</span>
          <span class="setting-desc">{{ t("Number of top-tier modifiers to tick when none match the range above (0 = none).") }}</span>
        </div>
        <div class="setting-control">
          <input
            class="count"
            type="number"
            min="0"
            max="20"
            :aria-label="t('Fallback best tiers')"
            :value="trade().bestTiers"
            @change="update({ bestTiers: Math.max(0, Math.min(20, Math.round(Number(($event.target as HTMLInputElement).value) || 0))) })"
          />
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Price check overlay") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Estimated Value card") }}</span>
          <span class="setting-desc">{{ t("Show Estimated Value, Range, and Reliability above listings.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Estimated Value card')"
            :checked="trade().showEstimate !== false"
            @change="update({ showEstimate: ($event.target as HTMLInputElement).checked })"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Auto-search on open") }}</span>
          <span class="setting-desc">{{ t("Run the trade search immediately (off by default to save rate limit).") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Auto-search on open')"
            :checked="trade().autoSearch === true"
            @change="update({ autoSearch: ($event.target as HTMLInputElement).checked })"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Auto-open complex queries") }}</span>
          <span class="setting-desc">{{ t("Open the trade site automatically when a query is too complex.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Auto-open complex queries')"
            :checked="trade().autoOpenComplex === true"
            @change="update({ autoOpenComplex: ($event.target as HTMLInputElement).checked })"
          />
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Relax button step") }}</span>
          <span class="setting-desc">{{ t("Percentage lowered from each ticked minimum value when clicking Relax.") }}</span>
        </div>
        <div class="setting-control inline-pair">
          <input
            class="count"
            type="number"
            min="1"
            max="50"
            :aria-label="t('Relax button step')"
            :value="trade().relaxStep ?? 10"
            @change="update({ relaxStep: Math.max(1, Math.min(50, Math.round(Number(($event.target as HTMLInputElement).value) || 10))) })"
          />
          <span class="sep">%</span>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Hover conversion highlight") }}</span>
          <span class="setting-desc">{{ t("Highlight your preferred currency in the Estimated Value hover card.") }}</span>
        </div>
        <div class="setting-control">
          <select
            :value="trade().highlightConversion ?? 'chaos'"
            :aria-label="t('Hover conversion highlight')"
            @change="update({ highlightConversion: ($event.target as HTMLSelectElement).value as 'chaos' | 'exalted' | 'annul' | 'none' })"
          >
            <option value="chaos">{{ t("Chaos Orb") }}</option>
            <option value="exalted">{{ t("Exalted Orb") }}</option>
            <option value="annul">{{ t("Orb of Annulment") }}</option>
            <option value="none">{{ t("Off") }}</option>
          </select>
        </div>
      </div>
    </div>

    <PriceSettings />
  </section>
</template>

<style scoped>
.trade-settings { display: flex; flex-direction: column; }
.slider-control { gap: 0.6em; }
.slider-control input[type="range"] { width: 9.5em; }
.slider-val { min-width: 2.8em; text-align: right; color: var(--muted); font-size: calc(var(--u) * 0.88); }
.inline-pair { display: flex; align-items: center; gap: 0.4em; }
.sep { color: var(--muted); font-size: calc(var(--u) * 0.88); }
.count { width: 3.8em; text-align: center; }
.always-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(12.5em, 1fr)); gap: 0.4em 0.8em; }
.always-item { display: inline-flex; align-items: center; gap: 0.45em; cursor: pointer; font-size: calc(var(--u) * 0.88); color: var(--text2); }
</style>
