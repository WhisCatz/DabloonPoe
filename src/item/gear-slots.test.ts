import { describe, expect, it } from "vitest";
import { gearSlotsFor, inactiveSlot } from "./gear-slots";

describe("gear slots", () => {
  it("gives weapons two sets, a main hand and an off hand each", () => {
    expect(gearSlotsFor("Daggers")).toEqual(["Weapon 1", "Offhand 1", "Weapon 2", "Offhand 2"]);
    expect(gearSlotsFor("Bows")).toEqual(["Weapon 1", "Weapon 2"]);
    expect(gearSlotsFor("Shields")).toEqual(["Offhand 1", "Offhand 2"]);
    expect(gearSlotsFor("Rings")).toEqual(["Ring 1", "Ring 2", "Ring 3"]);
    expect(gearSlotsFor("Gloves")).toEqual(["Gloves"]);
  });
  it("leaves the weapon set not in use out, unless both sets count", () => {
    expect(inactiveSlot("Weapon 2", undefined, undefined)).toBe(true);
    expect(inactiveSlot("Offhand 1", "swap", 2)).toBe(true);
    expect(inactiveSlot("Weapon 1", "swap", 1)).toBe(false);
    expect(inactiveSlot("Weapon 2", "both", 1)).toBe(false);
    expect(inactiveSlot("Gloves", "swap", 1)).toBe(false);
  });
});
