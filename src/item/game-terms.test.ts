import { expect, it } from "vitest";
import { gameTermParts } from "./game-terms";
it("recognizes wrapped terms as one phrase without changing the modifier", () => {
  const text = "16% increased Fire Damage while on Full Energy Shield";
  const parts = gameTermParts(text);
  expect(parts.map(p => p.text).join("")).toBe(text);
  expect(parts.filter(p => p.definition).map(p => p.text)).toEqual(["Fire Damage"]);
  expect(gameTermParts("Wildfire Damage").every(p => !p.definition)).toBe(true);
});
