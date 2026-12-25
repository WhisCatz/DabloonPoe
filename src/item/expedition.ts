// Expedition cheatsheet data (Rumors, Unique Maps, Bosses, Sagas), condensed notes,
// live search filter, and Screen Read (OCR) line matcher.

import { similarity, type ScreenLine } from "./screen-read";

export type ExpeditionSection = "rumors" | "uniqueMaps" | "bosses" | "sagas";
export type ExpeditionRating = "S+" | "A+" | "A" | "B+" | "B" | "C" | "D";

export interface ExpeditionEntry {
  section: ExpeditionSection;
  rumor: string;
  mapType: string;
  mods: string;
  rating: ExpeditionRating;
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
  // Rumors
  { section: "rumors", rumor: "Fallen Stars", mapType: "Moor", mods: "Runestones", rating: "S+" },
  { section: "rumors", rumor: "Cold as Ice", mapType: "Frigid Bluffs", mods: "Old Expedition", rating: "A+" },
  { section: "rumors", rumor: "Nothing to Drink", mapType: "Stagnant Basin", mods: "Oil", rating: "A" },
  { section: "rumors", rumor: "Endless Cliffs", mapType: "Craggy Peninsula", mods: "Rarity / Rogue Exiles", rating: "A" },
  { section: "rumors", rumor: "Sulphite!", mapType: "Scorched Cay", mods: "Increased Rarity", rating: "A" },
  { section: "rumors", rumor: "Unknown Ruins", mapType: "Exhumed Ruins", mods: "Precursor Leylines", rating: "B" },
  { section: "rumors", rumor: "Something Fishy", mapType: "Bleached Shoals", mods: "Gold", rating: "B" },
  { section: "rumors", rumor: "It's Warm", mapType: "Lush Island", mods: "Exp / Beyond / Hoards", rating: "B" },
  { section: "rumors", rumor: "Bleak and Awful", mapType: "Barren Atoll", mods: "Strongbox", rating: "B" },
  { section: "rumors", rumor: "It's Dry At Least", mapType: "Sloughed Gully", mods: "Monster Effectiveness", rating: "D" },
  { section: "rumors", rumor: "Wild, Roaming Free", mapType: "Grazed Prairie", mods: "Azmeri Spirits", rating: "D" },

  // Unique Maps
  { section: "uniqueMaps", rumor: "Reflective Waters", mapType: "Lake of Kalandra", mods: "Ring Bases", rating: "A" },
  { section: "uniqueMaps", rumor: "All that Glitters", mapType: "Castaway", mods: "Gold", rating: "A" },
  { section: "uniqueMaps", rumor: "Almost Paradise", mapType: "Untainted Paradise", mods: "Exp", rating: "C" },
  { section: "uniqueMaps", rumor: "A Good Fellow", mapType: "Moment of Zen", mods: "Seer", rating: "C" },

  // Bosses
  { section: "bosses", rumor: "Origin of the Fall", mapType: "Obscure Island", mods: "Olroth", rating: "A" },
  { section: "bosses", rumor: "Stardrinker", mapType: "Secluded Temple", mods: "Uhtred", rating: "A" },
  { section: "bosses", rumor: "Last To Fall", mapType: "Mournful Cliffside", mods: "Vorana", rating: "B" },
  { section: "bosses", rumor: "End of the Circle", mapType: "Sprawling Jungle", mods: "Medved", rating: "B" },

  // Sagas
  { section: "sagas", rumor: "Aldur's", mapType: "", mods: "Buffs expeditions", rating: "S+", ratingNote: "gamble" },
  { section: "sagas", rumor: "Olroth", mapType: "Obscure Island", mods: "Boss Node", rating: "A" },
  { section: "sagas", rumor: "Uhtred", mapType: "Secluded Temple", mods: "Boss Node", rating: "B+" },
  { section: "sagas", rumor: "Medved", mapType: "Strange Jungle", mods: "Boss Node", rating: "B+" },
  { section: "sagas", rumor: "Vorana", mapType: "Mournful Cliffside", mods: "Boss Node", rating: "B+" },
];

export const EXPEDITION_NOTES: readonly ExpeditionNote[] = [
  { topic: "Tablets", text: "Prioritise Rarity, Rare Monsters, or Effectiveness. Skip overpriced +2 tabs — ~150% gear rarity pulls similar raw divines." },
  { topic: "Jado", text: "Unexpected Missions, Eastern Knowledge, Partial Translations, and Keen Appraisal (or Trove Seekers on Barren Atoll for gamble chests)." },
  { topic: "Cultivate the Sea", text: "Forest (more rares) for remnants; Water (more currency) for chest spam; Jewelry when chasing unique-chest drops." },
  { topic: "Waystones", text: "Always run T16s (easy self-sustain). Roll Monster Rarity + Effectiveness for remnants/Aldur's, or Item Rarity for budget chest runs." },
  { topic: "Scouting", text: "Toggle Sagas on/off to rotate spawned rumors on the island without changing the seed." },
  { topic: "Ruins", text: "Always enter ruins — Anvil recipes can still drop on random expeditions." },
];

const sectionTitle = (id: ExpeditionSection) => EXPEDITION_SECTIONS.find((s) => s.id === id)?.title ?? id;

/** Live search across Rumor, Map Type, Mods, Rating, and Section title. */
export function filterExpeditionEntries(query: string): ExpeditionEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...EXPEDITION_ENTRIES];
  return EXPEDITION_ENTRIES.filter((e) => {
    const hay = `${e.rumor} ${e.mapType} ${e.mods} ${e.rating} ${e.ratingNote ?? ""} ${sectionTitle(e.section)}`.toLowerCase();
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

/**
 * Matches OCR lines against Expedition rumor, unique map, boss, and saga names.
 * Prefers exact/rumor matches over map-type matches and skips short ambiguous words.
 */
export function matchExpeditionLines(lines: ScreenLine[]): ExpeditionScreenMatch[] {
  const targets: { entry: ExpeditionEntry; shape: string; words: number; priority: number }[] = [];
  for (const entry of EXPEDITION_ENTRIES) {
    const rumorShape = norm(entry.rumor);
    if (rumorShape.length >= 5) {
      targets.push({ entry, shape: rumorShape, words: rumorShape.split(" ").length, priority: 2 });
    }
    const mapShape = norm(entry.mapType);
    // Only match multi-word map types (avoids matching short words like "Moor" in unrelated text).
    if (mapShape.length >= 8 && mapShape.includes(" ")) {
      targets.push({ entry, shape: mapShape, words: mapShape.split(" ").length, priority: 1 });
    }
  }

  const found: ExpeditionScreenMatch[] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
    // Skip Runeshape tome / reward-list stack or gem prefixes ("1x Vorana's Saga", "Skill: ...").
    if (/^\s*([\dlI]+\s*[x×]\s+|(skill|support)\s*[:;])/i.test(line.text)) continue;
    const shape = norm(line.text);
    if (shape.length < 5) continue;
    const words = shape.split(" ");
    let best: { entry: ExpeditionEntry; score: number; rank: number } | undefined;

    for (const target of targets) {
      let score = similarity(shape, target.shape);
      // Also check sliding word windows when OCR includes surrounding UI text on the same line.
      if (score < 0.92 && words.length >= target.words && target.shape.length >= 6) {
        const flat = target.shape.replace(/ /g, "");
        for (let w = Math.max(1, target.words - 1); w <= Math.min(words.length, target.words + 1); w++) {
          for (let i = 0; i + w <= words.length; i++) {
            score = Math.max(score, similarity(words.slice(i, i + w).join(""), flat));
          }
        }
      }
      if (score < MIN_OCR_SCORE) continue;
      const rank = score * target.shape.length + target.priority * 2;
      if (!best || rank > best.rank) best = { entry: target.entry, score, rank };
    }

    if (!best) continue;
    found.push({
      entry: best.entry,
      text: line.text,
      score: best.score,
      x: line.x,
      y: line.y,
      width: line.width,
      height: line.height,
    });
  }
  return found;
}
