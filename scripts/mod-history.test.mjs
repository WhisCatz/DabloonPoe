import { expect, it } from "vitest";
import { rememberRanges, sameValues } from "./mod-history.mjs";

const mod = (id, text, more = {}) => ({ id, text, ...more });

it("remembers the range a patch replaced, until the next change", () => {
  const first = rememberRanges([mod("a", "(12-14)% increased Fire Damage"), mod("b", "(1-2) to Mana")], [mod("a", "(8-12)% increased Fire Damage"), mod("b", "(1-2) to Mana")]);
  expect(first).toEqual([mod("a", "(12-14)% increased Fire Damage", { was: "(8-12)% increased Fire Damage" }), mod("b", "(1-2) to Mana")]);
  // The next build finds nothing new, and keeps it.
  expect(rememberRanges([mod("a", "(12-14)% increased Fire Damage")], first)).toEqual([first[0]]);
  expect(rememberRanges([mod("a", "(15-16)% increased Fire Damage")], first)[0].was).toBe("(12-14)% increased Fire Damage");
});
it("notes nothing for a new modifier or another wording", () => {
  expect(rememberRanges([mod("a", "(1-2)% increased Life")], [mod("a", "(1-2)% increased Mana")])).toEqual([mod("a", "(1-2)% increased Life")]);
  expect(rememberRanges([mod("n", "(1-2)")], undefined)).toEqual([mod("n", "(1-2)")]);
});
it("compares values whatever the dash", () => {
  expect(sameValues("(8—12)% increased", "(8-12)% increased")).toBe(true);
  expect(sameValues("(8—12)% increased", "(12-14)% increased")).toBe(false);
});
