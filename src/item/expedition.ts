// Expedition cheatsheet data (all 20 PoE2 1.0 Island Rumours + 4 Sagas), condensed notes,
// live search filter, and Screen Read (OCR) line matcher with Uncharted Waters parchment detection.

import { similarity, type ScreenLine } from "./screen-read";

export type ExpeditionSection = "rumors" | "uniqueMaps" | "bosses" | "sagas";
export type ExpeditionRating = "S+" | "S" | "A+" | "A" | "B+" | "B" | "C" | "D";

export interface ExpeditionEntry {
  section: ExpeditionSection;
  rumor: string;
  mapType: string;
  mods: string;
  rating?: ExpeditionRating;
  ratingNote?: string;
}

export interface ExpeditionNote {
  topic: string;
  text: string;
}

export interface ExpeditionScreenMatch {
  entry: ExpeditionEntry;
  text: string;
  score: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const EXPEDITION_SECTIONS: { id: ExpeditionSection; title: string }[] = [
  { id: "rumors", title: "Rumors" },
  { id: "uniqueMaps", title: "Unique Maps" },
  { id: "bosses", title: "Bosses" },
  { id: "sagas", title: "Sagas" },
];

export const EXPEDITION_ENTRIES: readonly ExpeditionEntry[] = [
  // Grand Expedition Rumours (11) — verified against PoE2 1.0 game data
  { section: "rumors", rumor: "Fallen stars", mapType: "Moor of Fallen Skies", mods: "Runestones", rating: "S+" },
  { section: "rumors", rumor: "Cold as ice", mapType: "Frigid Bluffs", mods: "Old Expedition", rating: "A+" },
  { section: "rumors", rumor: "Nothin' to drink", mapType: "Stagnant Basin", mods: "Oil", rating: "A" },
  { section: "rumors", rumor: "Endless cliffs", mapType: "Craggy Peninsula", mods: "Rarity / Rogue Exiles", rating: "A" },
  { section: "rumors", rumor: "Sulphite!", mapType: "Scorched Cay", mods: "Increased Rarity", rating: "A" },
  { section: "rumors", rumor: "Unknown ruins", mapType: "Exhumed Ruins", mods: "Precursor Leylines", rating: "B" },
  { section: "rumors", rumor: "Somethin' fishy", mapType: "Barren Atoll", mods: "Strongbox", rating: "B" },
  { section: "rumors", rumor: "Bleak and awful", mapType: "Bleached Shoals", mods: "Gold", rating: "B" },
  { section: "rumors", rumor: "Wild roaming free", mapType: "Lush Isle", mods: "Exp / Beyond / Hoards", rating: "B" },
  { section: "rumors", rumor: "It's dry at least", mapType: "Sloughed Gully", mods: "Monster Effectiveness", rating: "D" },
  { section: "rumors", rumor: "Warm but risky", mapType: "Grazed Prairie", mods: "Azmeri Spirits", rating: "D" },

  // Unique Maps (4)
  { section: "uniqueMaps", rumor: "Reflective waters", mapType: "The Fractured Lake", mods: "Ring Bases", rating: "A" },
  { section: "uniqueMaps", rumor: "All that glitters", mapType: "Castaway", mods: "Gold", rating: "A" },
  { section: "uniqueMaps", rumor: "Almost paradise", mapType: "Untainted Paradise", mods: "Exp", rating: "C" },
  { section: "uniqueMaps", rumor: "A good fellow", mapType: "Moment of Zen", mods: "Seer", rating: "C" },

  // Bosses (5)
  { section: "bosses", rumor: "Origin of the fall", mapType: "Obscure Island", mods: "Olroth", rating: "A" },
  { section: "bosses", rumor: "Stardrinker", mapType: "Secluded Temple", mods: "Uhtred", rating: "A" },
  { section: "bosses", rumor: "The last to fall", mapType: "Mournful Cliffside", mods: "Vorana", rating: "B" },
  { section: "bosses", rumor: "End of the circle", mapType: "Sprawling Jungle", mods: "Medved", rating: "B" },
  { section: "bosses", rumor: "Crazed Chieftain", mapType: "The Jade Isles", mods: "Manoki" },

  // Sagas (4)
  { section: "sagas", rumor: "Olroth", mapType: "Obscure Island", mods: "Boss Node", rating: "S" },
  { section: "sagas", rumor: "Uhtred", mapType: "Secluded Temple", mods: "Boss Node", rating: "S" },
  { section: "sagas", rumor: "Medved", mapType: "Sprawling Jungle", mods: "Boss Node", rating: "A" },
  { section: "sagas", rumor: "Vorana", mapType: "Mournful Cliffside", mods: "Boss Node", rating: "A" },
];

export const EXPEDITION_NOTES: readonly ExpeditionNote[] = [
  { topic: "Tablets", text: "Prioritise Rarity, Rare Monsters, or Effectiveness. Skip overpriced +2 tabs — ~150% gear rarity pulls similar raw divines." },
  { topic: "Jado", text: "Unexpected Missions, Eastern Knowledge, Partial Translations, and Keen Appraisal (or Trove Seekers on Barren Atoll for gamble chests)." },
  { topic: "Cultivate the Sea", text: "Forest (more rares) for remnants; Water (more currency) for chest spam; Jewelry when chasing unique-chest drops." },
  { topic: "Waystones", text: "Always run T16s (easy self-sustain). Roll Monster Rarity + Effectiveness for remnants, or Item Rarity for budget chest runs." },
  { topic: "Scouting", text: "Toggle Sagas on/off to rotate spawned rumors on the island without changing the seed." },
  { topic: "Ruins", text: "Always enter ruins — Anvil recipes can still drop on random expeditions." },
];

const sectionTitle = (id: ExpeditionSection) => EXPEDITION_SECTIONS.find((s) => s.id === id)?.title ?? id;

/** Live search across Rumor, Map Type, Mods, Rating, and Section title. */
export function filterExpeditionEntries(query: string): ExpeditionEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...EXPEDITION_ENTRIES];
  return EXPEDITION_ENTRIES.filter((e) => {
    const hay = `${e.rumor} ${e.mapType} ${e.mods} ${e.rating ?? ""} ${e.ratingNote ?? ""} ${sectionTitle(e.section)}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Compact label text drawn over the game beside a matched Expedition rumor/node. */
export function expeditionLabelText(entry: ExpeditionEntry): string {
  const parts = [entry.mapType, entry.mods].filter(Boolean);
  const base = parts.join(" · ");
  return entry.ratingNote ? `${base} (${entry.ratingNote})` : base;
}

const norm = (s: string) =>
  s
    .replace(/[|]/g, "l")
    .replace(/(?<=[A-Za-z])0(?=[A-Za-z])|(?<=\b)0(?=[a-z])/g, "o")
    .replace(/(?<=[A-Za-z])1(?=[A-Za-z])|(?<=[A-Za-z])1\b/g, "l")
    .replace(/(?<=[A-Za-z])5(?=[A-Za-z])|(?<=[A-Za-z])5\b/g, "s")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();

const MIN_OCR_SCORE = 0.84;
const PARCHMENT_MIN_SCORE = 0.58;

const TOP_ANCHORS = ["island rumours", "island rumors", "uncharted waters", "use a logbook to chart the area"];
const BOTTOM_ANCHORS = ["consumes", "expedition logbook"];

interface ParchmentBox {
  topY: number;
  bottomY: number;
  leftX: number;
  rightX: number;
}

/** Detects the Uncharted Waters parchment bounds from its crisp non-cursive header/footer lines. */
function findParchmentBox(lines: ScreenLine[]): ParchmentBox | undefined {
  const tops: ScreenLine[] = [];
  const bottoms: ScreenLine[] = [];
  for (const l of lines) {
    const s = norm(l.text);
    const flat = s.replace(/ /g, "");
    if (!flat) continue;
    if (TOP_ANCHORS.some((a) => similarity(flat, a.replace(/ /g, "")) >= 0.72 || flat.includes("islandrumour") || flat.includes("unchartedwater"))) {
      tops.push(l);
    } else if (BOTTOM_ANCHORS.some((a) => similarity(flat, a.replace(/ /g, "")) >= 0.72 || flat.includes("expeditionlogbook"))) {
      bottoms.push(l);
    }
  }
  if (!tops.length) return undefined;
  const lowestTop = tops.reduce((a, b) => (b.y > a.y ? b : a));
  const topY = lowestTop.y + lowestTop.height * 0.5;
  const belowBottoms = bottoms.filter((b) => b.y > topY);
  const highestBottom = belowBottoms.length ? belowBottoms.reduce((a, b) => (b.y < a.y ? b : a)) : undefined;
  const allAnchors = [...tops, ...belowBottoms];
  const leftX = Math.min(...allAnchors.map((a) => a.x));
  const rightX = Math.max(...allAnchors.map((a) => a.x + a.width));
  const bottomY = highestBottom ? highestBottom.y : topY + lowestTop.height * 10;
  return { topY, bottomY, leftX, rightX };
}

/** Unique keywords among the 20 Island Rumours, used inside the parchment box when one word is badly mangled. */
const PARCHMENT_KEYWORDS: [string, string][] = [
  ["fishy", "Somethin' fishy"],
  ["somethin", "Somethin' fishy"],
  ["ruins", "Unknown ruins"],
  ["unknown", "Unknown ruins"],
  ["drink", "Nothin' to drink"],
  ["nothin", "Nothin' to drink"],
  ["cliffs", "Endless cliffs"],
  ["endless", "Endless cliffs"],
  ["sulphite", "Sulphite!"],
  ["glitters", "All that glitters"],
  ["paradise", "Almost paradise"],
  ["fellow", "A good fellow"],
  ["reflective", "Reflective waters"],
  ["stardrinker", "Stardrinker"],
  ["chieftain", "Crazed Chieftain"],
  ["circle", "End of the circle"],
  ["bleak", "Bleak and awful"],
  ["awful", "Bleak and awful"],
  ["roaming", "Wild roaming free"],
  ["risky", "Warm but risky"],
  ["least", "It's dry at least"],
  ["stars", "Fallen stars"],
  ["cold", "Cold as ice"],
  ["origin", "Origin of the fall"],
  ["last", "The last to fall"],
];

/** Cursive OCR normalizer used inside the Uncharted Waters parchment box. */
const cursiveFlat = (s: string) =>
  s
    .replace(/vv/g, "w")
    .replace(/rn/g, "m")
    .replace(/lc/g, "k")
    .replace(/cl/g, "d")
    .replace(/ii/g, "u");

/** Merges horizontally split (non-overlapping) OCR fragments on the same row inside the parchment box,
 *  while preserving overlapping multi-pass candidates as separate entries so the best read wins. */
function mergeParchmentRows(lines: ScreenLine[], inBox: (l: ScreenLine) => boolean): ScreenLine[] {
  const inside = lines.filter(inBox).sort((a, b) => a.y - b.y || a.x - b.x);
  const outside = lines.filter((l) => !inBox(l));
  const merged: ScreenLine[] = [];
  for (const l of inside) {
    const sameRowDisjoint = merged.find(
      (prev) =>
        Math.abs(prev.y - l.y) <= Math.max(prev.height, l.height) * 0.6 &&
        l.x >= prev.x + prev.width - 10,
    );
    if (sameRowDisjoint) {
      const left = Math.min(sameRowDisjoint.x, l.x);
      const right = Math.max(sameRowDisjoint.x + sameRowDisjoint.width, l.x + l.width);
      sameRowDisjoint.text = `${sameRowDisjoint.text} ${l.text}`;
      sameRowDisjoint.x = left;
      sameRowDisjoint.width = right - left;
      sameRowDisjoint.height = Math.max(sameRowDisjoint.height, l.height);
    } else {
      merged.push({ ...l });
    }
  }
  return [...outside, ...merged];
}

/**
 * Matches OCR lines against Expedition rumor, unique map, boss, and saga names.
 * Inside a detected Uncharted Waters parchment box, merges split same-row fragments and uses
 * space-stripped fuzzy matching + cursive normalization + unique-keyword fallback to handle
 * the thin cursive font. Deduplicates multi-pass candidates on the same row by best score.
 * When `parchmentOnly` is true, only matches lines inside a detected parchment box so
 * non-Expedition screens (Runeshape tome, Well of Souls) are never hijacked by a stray Saga word.
 */
export function matchExpeditionLines(lines: ScreenLine[], options?: { parchmentOnly?: boolean }): ExpeditionScreenMatch[] {
  const box = findParchmentBox(lines);
  if (options?.parchmentOnly && !box) return [];
  const inBox = (l: ScreenLine) => {
    if (!box) return false;
    const cx = l.x + l.width / 2;
    return l.y >= box.topY && l.y < box.bottomY && cx >= box.leftX - 60 && cx <= box.rightX + 60;
  };
  const prepared = box ? mergeParchmentRows(lines, inBox) : lines;

  const rumorTargets: { entry: ExpeditionEntry; shape: string; flat: string; words: number; priority: number }[] = [];
  const globalTargets: { entry: ExpeditionEntry; shape: string; flat: string; words: number; priority: number }[] = [];

  for (const entry of EXPEDITION_ENTRIES) {
    const rumorShape = norm(entry.rumor);
    if (rumorShape.length >= 5) {
      const t = { entry, shape: rumorShape, flat: rumorShape.replace(/ /g, ""), words: rumorShape.split(" ").length, priority: 2 };
      globalTargets.push(t);
      if (entry.section !== "sagas") rumorTargets.push(t);
    }
    const mapShape = norm(entry.mapType);
    // Only match multi-word map types outside the parchment (avoids generic single-word false positives).
    if (mapShape.length >= 8 && mapShape.includes(" ")) {
      globalTargets.push({ entry, shape: mapShape, flat: mapShape.replace(/ /g, ""), words: mapShape.split(" ").length, priority: 1 });
    }
  }

  const entryByRumor = new Map(EXPEDITION_ENTRIES.filter((e) => e.section !== "sagas").map((e) => [e.rumor, e]));
  const found: (ExpeditionScreenMatch & { _rank: number })[] = [];
  for (const line of [...prepared].sort((a, b) => a.y - b.y || a.x - b.x)) {
    // Skip Runeshape tome / reward-list stack or gem prefixes ("1x Vorana's Saga", "Skill: ...").
    if (/^\s*([\dlI]+\s*[x×]\s+|(skill|support)\s*[:;])/i.test(line.text)) continue;
    const shape = norm(line.text);
    if (shape.length < 5) continue;
    const flat = shape.replace(/ /g, "");
    const insideParchment = inBox(line);
    if (options?.parchmentOnly && !insideParchment) continue;
    const targets = insideParchment ? rumorTargets : globalTargets;
    const minScore = insideParchment ? PARCHMENT_MIN_SCORE : MIN_OCR_SCORE;
    const words = shape.split(" ");
    const cFlat = insideParchment ? cursiveFlat(flat) : flat;
    let best: { entry: ExpeditionEntry; score: number; rank: number } | undefined;

    for (const target of targets) {
      let score = Math.max(similarity(shape, target.shape), similarity(flat, target.flat));
      if (insideParchment && cFlat !== flat) {
        score = Math.max(score, similarity(cFlat, target.flat));
      }
      // Also check sliding word windows when OCR includes surrounding UI text on the same line.
      if (!insideParchment && score < 0.92 && words.length >= target.words && target.shape.length >= 6) {
        for (let w = Math.max(1, target.words - 1); w <= Math.min(words.length, target.words + 1); w++) {
          for (let i = 0; i + w <= words.length; i++) {
            score = Math.max(score, similarity(words.slice(i, i + w).join(""), target.flat));
          }
        }
      }
      if (score < minScore) continue;
      const rank = score * target.flat.length + target.priority * 2;
      if (!best || rank > best.rank) best = { entry: target.entry, score, rank };
    }

    // Fallback inside the parchment box: if one word was heavily mangled, match any unique keyword.
    // Exact keyword hits beat fuzzy word hits (e.g. "last" must not match "least" at 0.80 similarity).
    if (!best && insideParchment) {
      for (const [kw, rumorName] of PARCHMENT_KEYWORDS) {
        if (flat.includes(kw) || cFlat.includes(kw)) {
          const entry = entryByRumor.get(rumorName);
          if (entry && (!best || kw.length > best.rank)) {
            best = { entry, score: 0.75, rank: kw.length };
          }
        }
      }
      if (!best) {
        const cWords = words.map(cursiveFlat);
        for (const [kw, rumorName] of PARCHMENT_KEYWORDS) {
          let kwScore = 0;
          for (const w of [...words, ...cWords]) {
            if (w.length >= 4) kwScore = Math.max(kwScore, similarity(w, kw));
          }
          const kwMin = kw.length >= 7 ? 0.72 : kw === "fishy" || kw === "ruins" ? 0.75 : 0.78;
          if (kwScore >= kwMin) {
            const entry = entryByRumor.get(rumorName);
            const rank = kwScore * 100 + kw.length;
            if (entry && (!best || rank > best.rank)) {
              best = { entry, score: 0.75, rank };
            }
          }
        }
      }
    }

    if (!best) continue;
    const candidate = {
      entry: best.entry,
      text: line.text,
      score: best.score,
      x: line.x,
      y: line.y,
      width: line.width,
      height: line.height,
      _rank: best.rank,
    };
    const existingIdx = insideParchment
      ? found.findIndex((m) => Math.abs(m.y - candidate.y) <= Math.max(m.height, candidate.height) * 0.6)
      : -1;
    if (existingIdx >= 0) {
      if (candidate.score > found[existingIdx].score || (candidate.score === found[existingIdx].score && candidate._rank > found[existingIdx]._rank)) {
        found[existingIdx] = candidate;
      }
    } else {
      found.push(candidate);
    }
  }
  return found.map(({ _rank: _ignored, ...m }) => m);
}

/** Shared far-right x coordinate for Expedition rumor badges (aligned to parchment box when present). */
export function expeditionRightX(lines: ScreenLine[], matched: ExpeditionScreenMatch[]): number {
  const box = findParchmentBox(lines);
  const maxMatched = matched.length ? Math.max(...matched.map((m) => m.x + m.width)) : 0;
  return box ? Math.max(box.rightX, maxMatched) : maxMatched;
}
