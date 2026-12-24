// French and Spanish names straight from the game files (RePoE's export in each language), for what
// Exiled Exchange 2's data doesn't name yet: the bases and currency a patch has just added.

/** "[DNT] …" and "[UNUSED] …": developers' leftovers, never seen in the game. */
const LEFTOVER = /^\[/;

/** English name -> local name, from the same export in two languages. */
export function localNames(english, local) {
  const names = new Map();
  for (const [id, item] of Object.entries(english)) {
    const translated = local[id]?.name;
    if (item.release_state !== "released" || !item.name || !translated || LEFTOVER.test(item.name)) continue;
    if (!names.has(item.name)) names.set(item.name, translated);
  }
  return names;
}

/**
 * Adds the missing names, in place: `bases` (local -> English) and `names` (English -> local), those
 * already there untouched. `names` null: the export couldn't be read, the previous build fills in.
 */
export function fillNames(target, { names, previous, bases, wanted }) {
  const known = new Set(Object.values(target.bases));
  const localBases = names ? [...names].map(([en, local]) => [local, en]) : Object.entries(previous?.bases ?? {});
  for (const [local, en] of localBases) if (en in bases && !known.has(en) && !(local in target.bases)) target.bases[local] = en;
  for (const [en, local] of names ?? Object.entries(previous?.names ?? {})) if (wanted(en) && local !== en) target.names[en] ??= local;
  return target;
}
