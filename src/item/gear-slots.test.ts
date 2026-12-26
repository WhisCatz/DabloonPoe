import { describe, expect, it } from "vitest";
import { gearSlotsFor, slotTitle } from "./gear-slots";

describe("gear slots", () => {
  it("gives weapons a single main hand / off hand pair", () => {
    expect(gearSlotsFor("Daggers")).toEqual(["Weapon 1", "Offhand 1"]);
    expect(gearSlotsFor("Bows")).toEqual(["Weapon 1"]);
    expect(gearSlotsFor("Shields")).toEqual(["Offhand 1"]);
    expect(gearSlotsFor("Rings")).toEqual(["Ring 1", "Ring 2", "Ring 3"]);
    expect(gearSlotsFor("Gloves")).toEqual(["Gloves"]);
  });
  it("labels weapon slots as Main Hand and Off Hand", () => {
    expect(slotTitle("Weapon 1")).toEqual({ key: "Main Hand" });
    expect(slotTitle("Offhand 1")).toEqual({ key: "Off Hand" });
    expect(slotTitle("Gloves")).toEqual({ key: "Gloves" });
  });
});
