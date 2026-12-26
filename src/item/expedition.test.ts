import { describe, expect, it } from "vitest";
import {
  EXPEDITION_ENTRIES,
  EXPEDITION_NOTES,
  expeditionLabelText,
  expeditionRightX,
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
  it("contains all 20 Island Rumours + 4 Sagas and 6 condensed notes", () => {
    expect(EXPEDITION_ENTRIES.filter((e) => e.section !== "sagas").length).toBe(20);
    expect(EXPEDITION_ENTRIES.filter((e) => e.section === "sagas").length).toBe(4);
    expect(EXPEDITION_ENTRIES.length).toBe(24);
    expect(EXPEDITION_NOTES.length).toBe(6);
    expect(EXPEDITION_ENTRIES.find((e) => e.rumor === "Aldur's")).toBeUndefined();
    expect(EXPEDITION_ENTRIES.filter((e) => e.section === "sagas").map((e) => [e.rumor, e.rating])).toEqual([
      ["Olroth", "S"],
      ["Uhtred", "S"],
      ["Medved", "A"],
      ["Vorana", "A"],
    ]);
  });

  it("filters live by rumor, map type, mod, or rating", () => {
    expect(filterExpeditionEntries("oil").map((e) => e.rumor)).toEqual(["Nothin' to drink"]);
    expect(filterExpeditionEntries("s+").map((e) => e.rumor)).toEqual(["Fallen stars"]);
    expect(filterExpeditionEntries("olroth").map((e) => e.rumor)).toEqual(["Origin of the fall", "Olroth"]);
    expect(filterExpeditionEntries("manoki").map((e) => e.rumor)).toEqual(["Crazed Chieftain"]);
    expect(filterExpeditionEntries("endless").map((e) => e.rumor)).toEqual(["Endless cliffs"]);
  });

  it("formats compact label text with optional rating notes", () => {
    const fallen = EXPEDITION_ENTRIES.find((e) => e.rumor === "Fallen stars")!;
    const uhtred = EXPEDITION_ENTRIES.find((e) => e.section === "sagas" && e.rumor === "Uhtred")!;
    const manoki = EXPEDITION_ENTRIES.find((e) => e.rumor === "Crazed Chieftain")!;
    expect(expeditionLabelText(fallen)).toBe("Moor of Fallen Skies · Runestones");
    expect(expeditionLabelText(uhtred)).toBe("Secluded Temple · Boss Node");
    expect(expeditionLabelText(manoki)).toBe("The Jade Isles · Manoki");
    expect(manoki.rating).toBeUndefined();
  });
});

describe("matchExpeditionLines (Screen Read OCR)", () => {
  it("matches expedition rumors with OCR slips and ignores unrelated UI lines", () => {
    const lines = [
      line("FALLEN STAR5", 300),
      line("C0LD AS ICE", 360),
      line("BLEAK AND AWFUL", 420),
      line("CONFIRM", 500),
      line("MOOR", 540),
    ];
    const matches = matchExpeditionLines(lines);
    expect(matches.map((m) => [m.entry.rumor, m.entry.rating])).toEqual([
      ["Fallen stars", "S+"],
      ["Cold as ice", "A+"],
      ["Bleak and awful", "B"],
    ]);
  });

  it("matches rumors embedded inside a longer OCR line", () => {
    const matches = matchExpeditionLines([line("Rumor: Origin of the Fall", 200)]);
    expect(matches).toHaveLength(1);
    expect(matches[0].entry.rumor).toBe("Origin of the fall");
    expect(matches[0].entry.mods).toBe("Olroth");
  });

  it("matches cursive Uncharted Waters parchment rumours even with OCR slips and ignores Runeshape 1x lines", () => {
    const parchment = [
      line("UNCHARTED WATERS", 160, 320, 360, 28),
      line("ISLAND RUMOURS", 240, 380, 240, 24),
      line("Endless clif fs...", 300, 410, 180, 24),
      line("Somelhin' flshy...", 360, 410, 180, 24),
      line("Nolhin' lo drnk...", 420, 410, 180, 24),
      line("CONSUMES:", 480, 420, 160, 24),
      line("Expedition Logbook", 520, 360, 260, 24),
      line("1x Vorana's Saga", 620, 400, 220, 24),
    ];
    const matches = matchExpeditionLines(parchment);
    expect(matches.map((m) => [m.entry.rumor, m.entry.mapType, m.entry.rating])).toEqual([
      ["Endless cliffs", "Craggy Peninsula", "A"],
      ["Somethin' fishy", "Barren Atoll", "B"],
      ["Nothin' to drink", "Stagnant Basin", "A"],
    ]);
    // Badges align to the right edge of the Uncharted Waters parchment box (320 + 360 = 680).
    expect(expeditionRightX(parchment, matches)).toBe(680);
  });

  it("matches Warm but risky, It's dry at least, Unknown ruins, and Crazed Chieftain inside parchment", () => {
    const parchment = [
      line("ISLAND RUMOURS", 240, 380, 240, 24),
      line("Warm but nsky...", 300, 410, 180, 24),
      line("It's dny at ieast...", 360, 410, 180, 24),
      line("Unknovvn ru1ns...", 420, 410, 180, 24),
      line("Crazed Chieftain...", 480, 410, 180, 24),
      line("Expedition Logbook", 540, 360, 260, 24),
    ];
    const matches = matchExpeditionLines(parchment);
    expect(matches.map((m) => [m.entry.rumor, m.entry.mapType])).toEqual([
      ["Warm but risky", "Grazed Prairie"],
      ["It's dry at least", "Sloughed Gully"],
      ["Unknown ruins", "Exhumed Ruins"],
      ["Crazed Chieftain", "The Jade Isles"],
    ]);
  });

  it("merges split same-row parchment fragments and recovers heavily mangled rumours via unique keywords", () => {
    const parchment = [
      line("ISLAND RUMOURS", 240, 380, 240, 24),
      line("Somethin'", 300, 400, 90, 24),
      line("fishy...", 302, 500, 80, 24),
      line("Uukmwn ruins...", 360, 410, 180, 24),
      line("Expedition Logbook", 440, 360, 260, 24),
    ];
    const matches = matchExpeditionLines(parchment);
    expect(matches.map((m) => [m.entry.rumor, m.entry.mapType])).toEqual([
      ["Somethin' fishy", "Barren Atoll"],
      ["Unknown ruins", "Exhumed Ruins"],
    ]);
  });

  it("recovers Cold as ice, Origin of the fall, and The last to fall via parchment keywords", () => {
    const parchment = [
      line("ISLAND RUMOURS", 240, 380, 240, 24),
      line("Cold xx xxx...", 300, 410, 180, 24),
      line("Origin xx xxxx...", 360, 410, 180, 24),
      line("Xxx last xx xxxx...", 420, 410, 180, 24),
      line("Expedition Logbook", 500, 360, 260, 24),
    ];
    const matches = matchExpeditionLines(parchment, { parchmentOnly: true });
    expect(matches.map((m) => m.entry.rumor)).toEqual([
      "Cold as ice",
      "Origin of the fall",
      "The last to fall",
    ]);
  });

  it("skips stray Saga words on non-parchment screens when parchmentOnly is true", () => {
    const nonParchment = [
      line("Olroth's Resolve", 240, 400, 220, 24),
      line("Vorana's Preparation", 300, 400, 220, 24),
    ];
    expect(matchExpeditionLines(nonParchment, { parchmentOnly: true })).toEqual([]);
    expect(matchExpeditionLines(nonParchment, { parchmentOnly: false }).length).toBeGreaterThan(0);
  });

  it("deduplicates overlapping multi-pass parchment candidates and recovers cursive Unknown ruins & Somethin' fishy", () => {
    const parchment = [
      line("UNCHARTED WATERS", 160, 320, 360, 28),
      line("ISLAND RUMOURS", 240, 380, 240, 24),
      // Pass 1 garbled read + Pass 3 clean read on the same row:
      line("Uukmwn vms...", 300, 410, 180, 24),
      line("Unlcnown rurns...", 301, 412, 178, 24),
      // Overlapping clean + noisy read for Somethin' fishy:
      line("Somethiu' tishy...", 360, 410, 180, 24),
      line("Somethin' fishy...", 361, 410, 180, 24),
      line("Expedition Logbook", 460, 360, 260, 24),
    ];
    const matches = matchExpeditionLines(parchment, { parchmentOnly: true });
    expect(matches.map((m) => [m.entry.rumor, m.entry.mapType])).toEqual([
      ["Unknown ruins", "Exhumed Ruins"],
      ["Somethin' fishy", "Barren Atoll"],
    ]);
  });
});
