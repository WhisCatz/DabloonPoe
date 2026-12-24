import { expect, it } from "vitest";
import { rememberItem, workOf } from "./item-work";
import type { ParsedItem } from "./parser";

const copy = () => ({ name: "Dusk Shard" }) as ParsedItem;

it("the same item copied again finds what was done on its first copy", () => {
  const [first, again, other] = [copy(), copy(), copy()];
  rememberItem(first, "text");
  rememberItem(other, "another text");
  rememberItem(again, "text");
  expect(workOf(again)).toBe(first);
  expect(workOf(first)).toBe(first);
  expect(workOf(other)).toBe(other);
  // A saved craft's item was never copied: it stands for itself.
  const saved = copy();
  expect(workOf(saved)).toBe(saved);
});

it("only the last items are kept, the ones used again longer", () => {
  const first = copy();
  rememberItem(first, "kept");
  const old = copy();
  rememberItem(old, "forgotten");
  for (let i = 0; i < 19; i++) {
    rememberItem(copy(), `item ${i}`);
    rememberItem(copy(), "kept");
  }
  const [kept, forgotten] = [copy(), copy()];
  rememberItem(kept, "kept");
  rememberItem(forgotten, "forgotten");
  expect(workOf(kept)).toBe(first);
  expect(workOf(forgotten)).toBe(forgotten);
});
