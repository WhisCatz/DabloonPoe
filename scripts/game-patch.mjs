// What GGG's 1.0.1 notes and poe2db's pages say before RePoE exports that patch (patch-1.0.1.json).
// Laid over RePoE's files while they are older than the patch; ignored by itself afterwards.
import { readFileSync } from "node:fs";

const PATCH = JSON.parse(readFileSync(new URL("patch-1.0.1.json", import.meta.url), "utf8"));

/** Below 0 when game version `a` is older than `b` ("1.0.0.5.3" < "1.0.1"). */
export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** Whether RePoE's files are older than the patch. An unreadable version is taken as recent: nothing is laid over it. */
export const isBeforePatch = (version, patch = PATCH) => /^\d+(\.\d+)+$/.test(version) && compareVersions(version, patch.version) < 0;

const plain = (text) => (text ?? "").replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");

/** RePoE's mods with the patch's. A modifier that isn't as it was before the patch stops the build: the patch file must be reviewed. */
export function patchedMods(mods, version, patch = PATCH) {
  if (!isBeforePatch(version, patch)) return mods;
  const result = { ...mods };
  for (const [id, [before, after]] of Object.entries(patch.texts)) {
    if (!mods[id] || plain(mods[id].text) !== before) throw new Error(`Patch ${patch.version}: ${id} isn't "${before}" in RePoE ${version}`);
    result[id] = { ...result[id], text: after };
  }
  for (const [id, [before, after]] of Object.entries(patch.tags)) {
    if (!mods[id]?.spawn_weights.some((w) => w.tag === before)) throw new Error(`Patch ${patch.version}: ${id} has no tag ${before} in RePoE ${version}`);
    result[id] = { ...result[id], spawn_weights: mods[id].spawn_weights.map((w) => (w.tag === before ? { ...w, tag: after } : w)) };
  }
  return { ...result, ...patch.mods };
}

/** RePoE's base items with the patch's. */
export function patchedBases(baseItems, version, patch = PATCH) {
  if (!isBeforePatch(version, patch)) return baseItems;
  const known = new Set(Object.values(baseItems).map((b) => b.name));
  const result = { ...baseItems };
  for (const [name, changes] of Object.entries(patch.baseChanges)) {
    const [id, base] = Object.entries(baseItems).find(([, b]) => b.name === name) ?? [];
    if (!id) throw new Error(`Patch ${patch.version}: no ${name} in RePoE ${version}`);
    const properties = { ...base.properties };
    for (const [property, [before, after]] of Object.entries(changes)) {
      if (properties[property]?.max !== before) throw new Error(`Patch ${patch.version}: ${name} hasn't ${property} ${before} in RePoE ${version}`);
      if (after === null) delete properties[property];
      else properties[property] = { min: after, max: after };
    }
    result[id] = { ...base, properties };
  }
  return { ...result, ...Object.fromEntries(Object.entries(patch.bases).filter(([, b]) => !known.has(b.name))) };
}

/** English name -> local name of what the patch adds ("French" or "Spanish"). */
export const patchNames = (folder, version, patch = PATCH) => (isBeforePatch(version, patch) ? Object.entries(patch.names[folder] ?? {}) : []);

/**
 * poe2db's weight of a modifier after the change GGG's notes give in percent ("roughly 50% more often"),
 * undefined when the notes don't touch it or poe2db no longer shows the weight from before the patch.
 */
export const patchedWeight = (page, mod, weight, patch = PATCH) =>
  patch.weights.find((w) => w.pages.includes(page) && w.from === weight && mod.groups.some((g) => w.groups.includes(g)))?.to;

/**
 * After a patch poe2db rebuilds its pages, and some come back without part of their modifiers. Adds to `weights`
 * (id -> weight, null when unknown) what `before` knew of the `expected` ones, and says how many.
 */
export function keepMissing(weights, expected, before) {
  let kept = 0;
  for (const mod of expected) {
    const weight = mod.id in weights ? undefined : before(mod);
    if (weight === undefined) continue;
    weights[mod.id] = weight;
    kept++;
  }
  return kept;
}

/**
 * Runeforging recipes read on poe2db. After a patch its pages can name every base a few rows off ("Raider Plate"
 * for a Runeforged Rusted Cuirass): then the recipes of the previous build are kept.
 */
export function trustedRecipes(read, previous) {
  const plain = read.filter((r) => !r.inputUnique && !r.oreInput);
  const shifted = plain.filter((r) => r.output.replace(/^Rune(forged|mastered) /, "") !== r.input).length;
  if (shifted <= plain.length / 20) return read;
  if (!previous?.length) throw new Error(`${shifted} of ${plain.length} runeforging recipes name another base`);
  return previous;
}

/** The recipes with the patch's, without those it replaced. */
export function patchedRecipes(recipes, version, patch = PATCH) {
  if (!isBeforePatch(version, patch)) return recipes;
  const key = (r) => `${r.inputUnique}|${r.output}`;
  const gone = new Set([...patch.recipes.map(key), ...patch.recipesRemoved]);
  return [...recipes.filter((r) => !gone.has(key(r))), ...patch.recipes];
}

export const PATCH_VERSION = PATCH.version;
