import { DEFENCE_LINES, type ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";
import { ELEMENTS, elementalDps, parseWeaponStats, weaponDps, type Element } from "./weapon";
import { RESISTANCES, addedElemental, lineResistances, tradeRows, type Resistance } from "./trade";
import type { ListingItem } from "./listing-item";
import { statKey } from "./stat-key";

const number = String.raw`[+-]?\d+(?:\.\d+)?(?:\([+-]?\d+(?:\.\d+)?-[+-]?\d+(?:\.\d+)?\))?`;
const scalar = new RegExp(`^(${number})(%?)( .+)$`);
const added = new RegExp(`^(Adds )(${number})( to )(${number})( .+)$`);
const leech = new RegExp(`^(Leech )(${number})(% of .+)$`);
const roll = (s: string) => Number(s.replace(/\(.*\)/, ""));
const signed = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n * 1000) / 1000}`;

/** Only stat-value positions are variable. Numbers in conditions, skill names,
 * durations and descriptions stay in the identity, never become operands. */
function numeric(line: string) {
  let m = added.exec(line);
  if (m) return { key: `Adds # to #${m[5]}`, values: [roll(m[2]), roll(m[4])], display: `${m[2]} to ${m[4]}`, unit: "", range: true };
  m = leech.exec(line);
  if (m) return { key: `Leech #${m[3]}`, values: [roll(m[2])], display: `${m[2]}%`, unit: "%", range: false };
  m = scalar.exec(line);
  // A leading stat amount, not an arbitrary count in prose (e.g. "2 Projectiles...").
  if (m && /^(?: to | increased | reduced | more | less )/.test(m[3]))
    return { key: `#${m[2]}${m[3]}`, values: [roll(m[1])], display: `${m[1]}${m[2]}`, unit: m[2], range: false };
}

export interface CompareRow {
  id: string;
  label: string;
  here: number;
  mine: number;
  diff: number;
  /** Counted in the total above it. */
  part?: boolean;
}

const RESISTANCE_NAMES: Record<Resistance, string> = {
  fire: "Fire Resistance",
  cold: "Cold Resistance",
  lightning: "Lightning Resistance",
  chaos: "Chaos Resistance",
};

const DPS_NAMES: Record<Element, string> = { fire: "Fire DPS", cold: "Cold DPS", lightning: "Lightning DPS" };

/** Each resistance of the item, all its lines added up (modifiers, runes, enchantments). */
function resistancesOf(item: ParsedItem, data: ModData): Map<Resistance, number> {
  const sums = new Map<Resistance, number>();
  for (const line of [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants])
    for (const { resistance, value } of lineResistances(line, data)) sums.set(resistance, (sums.get(resistance) ?? 0) + value);
  return sums;
}

/** Weapon (elemental DPS by element too), defence and total values of both items (the price check's rows), then their resistances:
 * the elemental total with each element under it, and chaos on its own (it isn't in that total). */
export function compareTotals(here: ParsedItem, mine: ParsedItem, data: ModData): CompareRow[] {
  const round = (n: number) => Math.round(n * 10) / 10;
  const row = (id: string, label: string, a: number, b: number): CompareRow => ({ id, label, here: round(a), mine: round(b), diff: round(a - b) });
  const pick = (item: ParsedItem) =>
    tradeRows(item, data).rows.filter((r) => /^(?:weapon|defence|total)$/.test(r.group) && !/_resistance$/.test(r.target.id));
  const [a, b] = [pick(here), pick(mine)];
  const rows = [...new Set([...a, ...b].map((r) => r.target.id))].map((id) => {
    const [x, y] = [a, b].map((list) => list.find((r) => r.target.id === id));
    return row(id, (x ?? y)!.label, x?.value ?? 0, y?.value ?? 0);
  });

  // The elemental DPS by element, when the copied text tells them apart on both weapons.
  const [left, right] = [here, mine].map((item) => elementalDps(item, addedElemental(item, data)));
  const edps = rows.findIndex((r) => r.id === "edps");
  if (edps >= 0 && left && right) {
    const parts = ELEMENTS.filter((e) => left[e] || right[e]).map((e) => ({ ...row(`edps-${e}`, DPS_NAMES[e], left[e] ?? 0, right[e] ?? 0), part: true }));
    rows.splice(edps + 1, 0, ...parts);
  }

  const [ours, theirs] = [resistancesOf(here, data), resistancesOf(mine, data)];
  const shown = RESISTANCES.filter((r) => ours.has(r) || theirs.has(r));
  const elements = shown.filter((r) => r !== "chaos");
  const sum = (of: Map<Resistance, number>) => elements.reduce((n, r) => n + (of.get(r) ?? 0), 0);
  if (elements.length) rows.push(row("elemental", "total Elemental Resistance", sum(ours), sum(theirs)));
  for (const r of shown) {
    const line = row(r, RESISTANCE_NAMES[r], ours.get(r) ?? 0, theirs.get(r) ?? 0);
    rows.push(r === "chaos" ? line : { ...line, part: true });
  }
  return rows;
}

export function compareEffects(here: ParsedItem, mine: ParsedItem, data: ModData) {
  const effects = (item: ParsedItem) => {
    // Source identities survive trade-row merging; labels cannot identify hybrid/duplicate contributions.
    const covered = new Set(tradeRows(item, data).rows.filter(r => r.partOf?.length).flatMap(r => r.sourceKeys ?? [r.key]));
    // Every resistance is in the table (compareTotals), wherever it comes from.
    const isResistance = (line: string) => lineResistances(line, data).length > 0;
    return [
      ...item.mods.flatMap((m, i) => {
        const lines = m.lines.filter((line, j) => !covered.has(`m${i}l${j}`) && !isResistance(line));
        return lines.reduce<string[]>((joined, line) => {
          const previous = joined[joined.length - 1];
          if (previous && /\b(?:on|to|of|with|as|and|or|the|a|an)\s*$/i.test(previous) && !numeric(line)) joined[joined.length - 1] += `\n${line}`;
          else joined.push(line);
          return joined;
        }, []);
      }),
      ...item.runes.filter((line, i) => !covered.has(`rune${i}`) && !isResistance(line)),
      ...item.enchants.filter((line, i) => !covered.has(`ench${i}`) && !isResistance(line)),
      ...(item.allocations ?? []).filter((_, i) => !covered.has(`alloc${i}`)),
      ...(item.grantedSkills ?? []).filter((_, i) => !covered.has(`skill${i}`)),
    ].map(line => ({ line, num: numeric(line), // Item classes are kept separate conservatively, including local weapon/armour stats.
      scope: item.itemClass }));
  };
  const a = effects(here), b = effects(mine);
  const out: EffectChange[] = [];
  // Cancel exact copies first, then pair changed values; keep duplicate counts.
  const pending = a.filter(x => {
    const i = b.findIndex(y => y.line === x.line && y.scope === x.scope);
    if (i < 0) return true;
    b.splice(i, 1); return false;
  });
  for (const x of pending) {
    const i = x.num ? b.findIndex(y => y.scope === x.scope && y.num?.key === x.num!.key) : -1;
    if (i >= 0) {
      const y = b.splice(i, 1)[0];
      const n = x.num!, old = y.num!;
      out.push({ kind: "changed", line: x.line, here: n.display, mine: old.display,
        diff: n.values.map((v, j) => signed(v - old.values[j])).join(n.range ? " to " : " / ") + n.unit });
    } else out.push({ kind: "added", line: x.line, here: x.num?.display ?? "Present", mine: "—", diff: "+ Added" });
  }
  for (const y of b) out.push({ kind: "removed", line: y.line, here: "—", mine: y.num?.display ?? "Present", diff: "− Removed" });
  return out;
}


export interface EffectChange {
  kind: "added" | "removed" | "changed";
  line: string;
  here: string;
  mine: string;
  diff: string;
}

/** Presence colours describe additions/removals, never a judgment of benefit. */
export function groupEffects(rows: EffectChange[]) {
  return [
    { title: "Gains", kind: "added", rows: rows.filter(r => r.kind === "added") },
    { title: "Losses", kind: "removed", rows: rows.filter(r => r.kind === "removed") },
    { title: "Changes", kind: "changed", rows: rows.filter(r => r.kind === "changed") },
  ].filter(group => group.rows.length);
}

export interface ItemMetrics {
  armour: number;
  evasion: number;
  energyShield: number;
  eleRes: number;
  life: number;
  ehp: number;
  pdps: number;
  edps: number;
  cdps: number;
  dps: number;
}

export interface UpgradeDiff {
  id: string;
  label: string;
  candidate: number;
  baseline: number;
  diff: number;
  unit?: string;
  /** Relative percentage change vs baseline, omitted for percentage-point stats (e.g. Ele Res) or zero baselines. */
  pct?: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const avg = (r?: [number, number]) => (r ? (r[0] + r[1]) / 2 : 0);

/** Percentage change from baseline to candidate (null when baseline is 0 or negative). */
export function percentDelta(candidate: number, baseline: number): number | null {
  if (baseline <= 0) return null;
  return r1(((candidate - baseline) / baseline) * 100);
}

/** Compact signed percent label (whole % for >=10%, 1 decimal below 10%, empty when null or 0). */
export function formatPercentDelta(pct: number | null | undefined): string {
  if (pct == null || pct === 0) return "";
  const abs = Math.abs(pct);
  const shown = abs >= 10 ? Math.round(abs).toString() : r1(abs).toString();
  return `${pct > 0 ? "+" : "-"}${shown}%`;
}

function lifeFromLines(lines: string[]): number {
  let life = 0;
  for (const line of lines) {
    const bare = line
      .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
      .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|corrupted|augmented)\)$/i, "");
    const k = statKey(bare);
    const num = Number(bare.replace(/\([^)]*\)/g, "").match(/[+-]?\d+(?:\.\d+)?/)?.[0] ?? 0);
    if (!Number.isFinite(num)) continue;
    if (/^# to maximum life$/.test(k)) life += num;
    else if (/^# to (?:all attributes|strength)$/.test(k)) life += num * 2;
  }
  return life;
}

/** Extracts offense (DPS) and defense (Armour, Evasion, ES, Total Ele Res, eHP) metrics from a copied item. */
export function parsedItemMetrics(item: ParsedItem, data: ModData): ItemMetrics {
  const armour = item.defences?.armour ?? 0;
  const evasion = item.defences?.evasion ?? 0;
  const energyShield = item.defences?.energyShield ?? 0;
  const allLines = [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants, ...(item.corruptedEnchants ?? [])];
  let eleRes = 0;
  for (const line of allLines) {
    for (const { resistance, value } of lineResistances(line, data)) {
      if (resistance !== "chaos") eleRes += value;
    }
  }
  const life = lifeFromLines(allLines);
  const ehp = armour || evasion || energyShield || life ? Math.round(life + energyShield + (armour + evasion) * 0.25) : 0;
  const w = weaponDps(item);
  return {
    armour: Math.round(armour),
    evasion: Math.round(evasion),
    energyShield: Math.round(energyShield),
    eleRes: Math.round(eleRes),
    life: Math.round(life),
    ehp,
    pdps: w ? r1(w.physical) : 0,
    edps: w ? r1(w.elemental) : 0,
    cdps: w ? r1(w.chaos) : 0,
    dps: w ? r1(w.total) : 0,
  };
}

/** Extracts offense (DPS) and defense metrics from a trade-site ListingItem. */
export function listingItemMetrics(item: ListingItem, data: ModData): ItemMetrics {
  let armour = 0, evasion = 0, energyShield = 0;
  for (const line of item.properties) {
    for (const [key, re] of DEFENCE_LINES) {
      const m = re.exec(line.trim());
      if (m) {
        if (key === "armour") armour = Number(m[1]);
        else if (key === "evasion") evasion = Number(m[1]);
        else if (key === "energyShield") energyShield = Number(m[1]);
      }
    }
  }
  const allLines = item.sections.flatMap((s) => s.lines.map((l) => l.text));
  let eleRes = 0;
  for (const line of allLines) {
    for (const { resistance, value } of lineResistances(line, data)) {
      if (resistance !== "chaos") eleRes += value;
    }
  }
  const life = lifeFromLines(allLines);
  const ehp = armour || evasion || energyShield || life ? Math.round(life + energyShield + (armour + evasion) * 0.25) : 0;
  const w = parseWeaponStats(item.properties);
  const pdps = w ? r1(avg(w.physical) * w.attacksPerSecond) : 0;
  const edps = w ? r1(w.elemental.reduce((s, rng) => s + avg(rng), 0) * w.attacksPerSecond) : 0;
  const cdps = w ? r1(avg(w.chaos) * w.attacksPerSecond) : 0;
  const dps = w ? r1(pdps + edps + cdps) : 0;
  return {
    armour: Math.round(armour),
    evasion: Math.round(evasion),
    energyShield: Math.round(energyShield),
    eleRes: Math.round(eleRes),
    life: Math.round(life),
    ehp,
    pdps,
    edps,
    cdps,
    dps,
  };
}

/** Stat-by-stat upgrade diffs (candidate − baseline), omitting stats absent from both items. */
export function upgradeDiffs(candidate: ItemMetrics, baseline: ItemMetrics): UpgradeDiff[] {
  const specs: { id: keyof ItemMetrics; label: string; unit?: string }[] = [
    { id: "dps", label: "Total DPS" },
    { id: "pdps", label: "Physical DPS" },
    { id: "edps", label: "Elemental DPS" },
    { id: "cdps", label: "Chaos DPS" },
    { id: "armour", label: "Armour" },
    { id: "evasion", label: "Evasion" },
    { id: "energyShield", label: "Energy Shield" },
    { id: "eleRes", label: "Total Ele Res", unit: "%" },
    { id: "ehp", label: "eHP" },
  ];
  const out: UpgradeDiff[] = [];
  for (const s of specs) {
    const a = candidate[s.id];
    const b = baseline[s.id];
    if (a <= 0 && b <= 0) continue;
    out.push({
      id: s.id,
      label: s.label,
      candidate: a,
      baseline: b,
      diff: r1(a - b),
      unit: s.unit,
      pct: s.unit === "%" ? null : percentDelta(a, b),
    });
  }
  return out;
}

export interface CompareVerdict {
  winner: "candidate" | "baseline" | "tradeoff" | "neutral" | "mismatch";
  label: string;
  tooltip: string;
}

/**
 * Heuristic comparison verdict between candidate and baseline equipped item.
 * Combines the active build profile's Gear Score (when available) with item-local DPS / eHP / Ele Res,
 * surfacing "Trade-off" whenever metrics disagree and warning when comparing different item classes.
 */
export function compareVerdict(
  candidate: ItemMetrics,
  baseline: ItemMetrics,
  opts?: {
    candidateScore?: number;
    baselineScore?: number;
    isUnique?: boolean;
    profileName?: string;
    candidateClass?: string;
    baselineClass?: string;
  },
): CompareVerdict {
  const profileLabel = opts?.profileName ? `Profile: ${opts.profileName}` : "Active build profile";
  const disclaimer = opts?.isUnique
    ? "Unique modifiers aren't scored — check Mod differences for build-defining effects. Item-local estimate only (not a PoB simulation)."
    : `${profileLabel}. Based on Gear Score and item-local DPS/eHP/Ele Res (not a full PoB simulation). Switch profiles in Options → Item check for build-specific weighting.`;

  if (opts?.candidateClass && opts?.baselineClass && opts.candidateClass !== opts.baselineClass) {
    return {
      winner: "mismatch",
      label: `Different type: ${opts.candidateClass} vs ${opts.baselineClass}`,
      tooltip: `Comparing ${opts.candidateClass} against ${opts.baselineClass}. Check Weapon Set I / II if this wasn't intentional — stats across different weapon/offhand classes aren't directly comparable.`,
    };
  }

  const hasScore = opts?.candidateScore != null && opts?.baselineScore != null;
  const scoreDiff = hasScore ? r1(opts!.candidateScore! - opts!.baselineScore!) : null;

  // Primary item-local metric direction: DPS for weapons, eHP + Ele Res for armour/jewellery.
  let metricDir: "up" | "down" | "mixed" | "none" = "none";
  if (candidate.dps > 0 || baseline.dps > 0) {
    const d = r1(candidate.dps - baseline.dps);
    metricDir = d > 0 ? "up" : d < 0 ? "down" : "none";
  } else if (candidate.ehp > 0 || baseline.ehp > 0 || candidate.eleRes > 0 || baseline.eleRes > 0) {
    const ehpD = r1(candidate.ehp - baseline.ehp);
    const resD = r1(candidate.eleRes - baseline.eleRes);
    const anyUp = ehpD > 0 || resD > 0;
    const anyDown = ehpD < 0 || resD < 0;
    if (anyUp && anyDown) metricDir = "mixed";
    else if (anyUp) metricDir = "up";
    else if (anyDown) metricDir = "down";
  }

  if (scoreDiff != null) {
    if (scoreDiff > 0) {
      if (metricDir === "down") return { winner: "tradeoff", label: "Trade-off", tooltip: `Higher Gear Score (+${scoreDiff}), lower base stats. ${disclaimer}` };
      return { winner: "candidate", label: "Likely Upgrade", tooltip: disclaimer };
    }
    if (scoreDiff < 0) {
      if (metricDir === "up") return { winner: "tradeoff", label: "Trade-off", tooltip: `Higher base stats, lower Gear Score (${scoreDiff}). ${disclaimer}` };
      return { winner: "baseline", label: "Current Better", tooltip: disclaimer };
    }
  }

  if (metricDir === "up") {
    return { winner: "candidate", label: opts?.isUnique ? "Higher Base Stats" : "Likely Upgrade", tooltip: disclaimer };
  }
  if (metricDir === "down") {
    return { winner: "baseline", label: opts?.isUnique ? "Current Higher Stats" : "Current Better", tooltip: disclaimer };
  }
  if (metricDir === "mixed") {
    return { winner: "tradeoff", label: "Trade-off", tooltip: `Mixed stat gains and losses. ${disclaimer}` };
  }
  return { winner: "neutral", label: "Compare Mods", tooltip: `Similar base numbers — review Mod differences. ${disclaimer}` };
}
