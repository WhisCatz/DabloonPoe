import { describe, expect, it } from "vitest";
import {
  EXPEDITION_ENTRIES,
  EXPEDITION_NOTES,
  expeditionLabelText,
  filterExpeditionEntries,
  matchExpeditionLines,
} from "./expedition";
import type { ScreenLine } from "./screen-read";

const line = (text: string, y: number, x = 400, width = 220, height = 24): ScreenLine => ({
  text,
  x,
  y,
  width,
  height,
});

describe("Expedition cheatsheet data & filtering", () => {
  it("contains all 4 sections and condensed notes", () => {
    expect(EXPEDITION_ENTRIES.length).toBe(24);
    expect(EXPEDITION_NOTES.length).toBe(6);
  });

  it("filters live by rumor, map type, mod, or rating", () => {
    expect(filterExpeditionEntries("oil").map((e) => e.rumor)).toEqual(["Nothing to Drink"]);
    expect(filterExpeditionEntries("s+").map((e) => e.rumor)).toEqual(["Fallen Stars", "Aldur's"]);
    expect(filterExpeditionEntries("olroth").map((e) => e.rumor)).toEqual(["Origin of the Fall", "Olroth"]);
    expect(filterExpeditionEntries("moor runestones").map((e) => e.rumor)).toEqual(["Fallen Stars"]);
  });

  it("formats compact label text with optional rating notes", () => {
    const fallen = EXPEDITION_ENTRIES.find((e) => e.rumor === "Fallen Stars")!;
    const aldurs = EXPEDITION_ENTRIES.find((e) => e.rumor === "Aldur's")!;
    expect(expeditionLabelText(fallen)).toBe("Moor · Runestones");
    expect(expeditionLabelText(aldurs)).toBe("Buffs expeditions (gamble)");
  });
});

describe("matchExpeditionLines (Screen Read OCR)", () => {
  it("matches expedition rumors with OCR slips and ignores unrelated UI lines", () => {
    const lines = [
      line("FALLEN STAR5", 300),
      line("C0LD AS ICE", 360),
      line("BLEAK AND AWFUL", 420),
      line("CONFIRM", 500),
      line("MOOR", 540), // too short / ambiguous single-word map type
    ];
    const matches = matchExpeditionLines(lines);
    expect(matches.map((m) => [m.entry.rumor, m.entry.rating])).toEqual([
      ["Fallen Stars", "S+"],
      ["Cold as Ice", "A+"],
      ["Bleak and Awful", "B"],
    ]);
  });

  it("matches rumors embedded inside a longer OCR line", () => {
    const matches = matchExpeditionLines([line("Rumor: Origin of the Fall", 200)]);
    expect(matches).toHaveLength(1);
    expect(matches[0].entry.rumor).toBe("Origin of the Fall");
    expect(matches[0].entry.mods).toBe("Olroth");
  });

  it("matches Uncharted Waters parchment rumors and ignores Runeshape 1x stack lines", () => {
    const matches = matchExpeditionLines([
      line("ISLAND RUMOURS", 240),
      line("Sulphite!", 300),
      line("A good fellow...", 360),
      line("End of the circle...", 420),
      line("Expedition Logbook", 500),
      line("1x Vorana's Saga", 600),
    ]);
    expect(matches.map((m) => [m.entry.rumor, m.entry.rating])).toEqual([
      ["Sulphite!", "A"],
      ["A Good Fellow", "C"],
      ["End of the Circle", "B"],
    ]);
  });
});
