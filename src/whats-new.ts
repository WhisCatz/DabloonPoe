// "What's new": shown once in the main window, the first time an updated version starts.
// Add an entry for each release (newest first); a release without one shows nothing.

export interface Text {
  en: string;
}

export interface ReleaseNotes {
  /** "0.4.0": betas of that version show it too. */
  version: string;
  /** New features, or only bug fixes. */
  kind: "features" | "fixes";
  title: Text;
  intro?: Text;
  sections: { heading?: Text; items: Text[] }[];
}

export const RELEASE_NOTES: ReleaseNotes[] = [
  {
    version: "0.6.1",
    kind: "features",
    title: {
      en: "Pricing Quick Guide, Smarter Weighted Trade Searches & Ballpark Polish",
    },
    sections: [
      {
        items: [
          {
            en: "Pricing Quick Guide: added a built-in Quick Guide toggle and customizable shortcut in the Trade overlay for fast reference on filters, shortcuts, and estimation cues.",
          },
          {
            en: "Weighted Trade Filters & POESESSID: total Added Elemental Damage to Attacks and Gain % of Damage as Extra Elemental Damage now use weighted sums; weighted auto-tick filters are gated cleanly when POESESSID is unset with clearer setup hints, default min roll threshold is now 90%, and eDPS is no longer auto-ticked by default.",
          },
          {
            en: "Ballpark Estimation Polish: improved confidence hints, smoothed weighted quantile interpolation, and clearer -10% emphasis on Estimated Value.",
          },
        ],
      },
    ],
  },
  {
    version: "0.6.0",
    kind: "features",
    title: {
      en: "Smarter Pricing, Archetype Gear Scoring, Stash Trend Graph & Trade Overlay Upgrades",
    },
    sections: [
      {
        items: [
          {
            en: "Smarter Price Estimation: Estimated Value now weights weapon DPS, armour defences, and sceptre Spirit, collapses duplicate-seller spam, trims isolated high outliers with stronger stale-listing decay, span-scales unique rolls, and supports price-checking unidentified Uniques.",
          },
          {
            en: "Archetype-Fit Gear Scoring & Stat Ranking: blends poe.ninja league meta data with archetype-fit scoring, refreshes Conquerors of Wraeclast meta weights and PoE2 1.0.1.2.3 mod data, and demotes local armour defence mods when they roll globally on Amulets, Belts, Rings, and Jewels.",
          },
          {
            en: "Stash Value Trend Graph: added a hybrid sparkline and trend line graph to track scanned stash value over time, with a polished summary bar, clear confirmation, and stable window height when toggling the chart.",
          },
          {
            en: "Trade Overlay, Tablets & Augments: improved Tablet searches (default Only <Tablet type>, 2P/2S cap, editable rules), added support for all Trade2 Augment (rune) stats, multi-line mods, leveled granted skills with auto-tick settings, exceptional socket auto-ticking, cleaner 1-word group headers, and a Regex Ctrl+F modifier fix.",
          },
        ],
      },
    ],
  },
  {
    version: "0.5.1",
    kind: "features",
    title: {
      en: "Regex Presets, Fast Fill Currency Flips & Trade Overlay Polish",
    },
    sections: [
      {
        items: [
          {
            en: "New Regex presets tab (Options → Regex): save PoE2 vendor and stash highlight regexes with custom shortcuts that focus the search box (Ctrl+F), paste the regex, and restore your clipboard.",
          },
          {
            en: "Currency Flips & Faustus Playbook: added Fast Fill mode, ratio bounds, and clearer Faustus ratio formatting for more reliable flip routes.",
          },
          {
            en: "Price Check & Market polish: cleaner Trade header layout and muted filter hierarchy, refined currency popup and Currency Exchange copy, clearer recovery action buttons, and hidden Q20 badge clutter.",
          },
        ],
      },
    ],
  },
  {
    version: "0.5.0",
    kind: "features",
    title: {
      en: "Ashen & Vellum Themes, Stash Value Scanner, Currency Flips, Find Upgrade & Smarter Price Checks",
    },
    sections: [
      {
        items: [
          {
            en: "Ashen Reliquary (dark) and Vellum & Silver (light) themes with a unified compact overlay tab bar (Price Check, Upgrade, Comparison, Gear, Stash, Flips), centered overlay spawn, and cleaner Settings spacing.",
          },
          {
            en: "Zero-login Stash Value scanner: scan open specialty stash tabs on demand, price stacks with poe.ninja, see on-tab value badges, and search across your scanned stash.",
          },
          {
            en: "Currency Flips & Faustus Trade Playbook: read-only top Divine and Chaos cross-currency routes from GGG's hourly Currency Exchange digest with direct-pair comparison and stock / Fill Risk filtering.",
          },
          {
            en: "Find Upgrade trade searches from Gear and Comparison views with interactive Core/Optional stat checkboxes, plus optional local POESESSID support in Settings for authenticated PoE2 trade searches.",
          },
          {
            en: "Smarter price checking: Ridge log-price regression league meta-weights, flexible rare mod matching (≥ K of N), tier/quality-aware Estimated Value, bait lowball flagging, Twice Corrupted / Waystone / Quality filters, crafting base defaults, and a 10% default Relax step.",
          },
        ],
      },
    ],
  },
  {
    version: "0.4.0",
    kind: "features",
    title: {
      en: "Redesigned Settings, 2-Column Gear Compare, Expedition Cheatsheet & Signed Updates",
    },
    sections: [
      {
        items: [
          {
            en: "Obsidian-inspired 2-column Settings overhaul with focused Core Features tabs, clearer league auto-follow labeling, and a single 50%–100% Modifier values slider.",
          },
          {
            en: "2-column side-by-side gear comparison with verdicts, percent deltas, collapsible modifiers, a visual paper doll (simplified to Main Hand / Off Hand), and S+/S/A/B/C stat rank chips.",
          },
          {
            en: "Expedition Cheatsheet overlay (Ctrl+G) and parchment dark-ink OCR matching for Island Rumours, Unique Maps, Bosses, and Sagas, plus clearer Highlight most expensive line scope for Expedition runes, rewards, and Currency tab stacks.",
          },
          {
            en: "Signed in-app updates via the Windows installer, a live Divine ↔ Chaos ratio badge in the Price check header (with official CDN icons), and removal of the unused in-app Advanced Trading overlay in favor of the direct trade site link.",
          },
        ],
      },
    ],
  },
];

/** "0.3.6-beta.1" → [0, 3, 6]. */
function numbers(version: string): number[] {
  return version.split("-")[0].split(".").map((n) => Number(n) || 0);
}

function compare(a: string, b: string): number {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Every release's notes on GitHub, for the older ones. */
export const RELEASES_URL = "https://github.com/WhisCatz/DabloonPoe/releases";

/** The last `count` releases up to the running one, newest first. */
export function recentNotes(current: string, count = 10, notes = RELEASE_NOTES): ReleaseNotes[] {
  return notes.filter((n) => compare(n.version, current) <= 0).slice(0, count);
}

/** The notes of the releases after `lastSeen`, up to `current`, newest first. */
export function unseenNotes(lastSeen: string, current: string, notes = RELEASE_NOTES): ReleaseNotes[] {
  return notes.filter((n) => compare(n.version, current) <= 0 && (!lastSeen || compare(n.version, lastSeen) > 0));
}
