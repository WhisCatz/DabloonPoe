// What a patch leaves behind: the roll ranges a modifier had before, and weights older than the modifiers.

const NUMBER = /[+-]?\d+(?:\.\d+)?/g;
const shape = (text) => text.replace(/\(?[+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\)?/g, "#");
const values = (text) => text.replace(/[—–]/g, "-").match(NUMBER)?.join(" ") ?? "";

/**
 * Notes on each modifier the text it had before its values last changed (`was`): items rolled then keep
 * them until a Divine Orb. A modifier whose wording changed isn't the same roll: nothing is noted.
 */
export function rememberRanges(mods, previous) {
  const before = new Map((previous ?? []).map((m) => [m.id, m]));
  return mods.map((mod) => {
    const old = before.get(mod.id);
    if (!old || shape(old.text) !== shape(mod.text)) return mod;
    const was = old.text !== mod.text ? old.text : old.was;
    return was ? { ...mod, was } : mod;
  });
}

/** Whether two texts of a modifier have the same values. */
export const sameValues = (a, b) => values(a) === values(b);
