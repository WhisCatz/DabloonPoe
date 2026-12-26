// Where the user was in the options: the section at the top of the window, how far into it, the
// lists scrolled inside it and their filters. Kept on this PC (not in the settings file, its backup
// or its export), so the options open again at the same spot, even after DabloonPoe was restarted.
import { ref, watch, type Ref } from "vue";

const STORAGE_KEY = "dabloonpoe-options-place";

export interface Spot {
  /** The section at the top of the window; "" when the options are at their very top. */
  section: string;
  /** Pixels of it already scrolled past; negative when its top is still below the window's. */
  offset: number;
  /** The scroll of each list that scrolls on its own, by its data-keep-scroll name. */
  lists: Record<string, number>;
}
interface Place {
  spot: Spot | null;
  /** Filters and folds that change what is on screen ("items.search", "customizing"…). */
  view: Record<string, string | boolean>;
}

/** Anything unreadable or of another shape is dropped: the options then open at their top. */
export function parsePlace(raw: string | null): Place {
  const place: Place = { spot: null, view: {} };
  try {
    const saved = JSON.parse(raw ?? "null");
    const s = saved?.spot;
    if (s && typeof s.section === "string" && Number.isFinite(s.offset)) {
      const lists = Object.entries(s.lists ?? {}).filter((e): e is [string, number] => Number.isFinite(e[1]));
      place.spot = { section: s.section, offset: s.offset, lists: Object.fromEntries(lists) };
    }
    for (const [key, value] of Object.entries(saved?.view ?? {})) {
      if (typeof value === "string" || typeof value === "boolean") place.view[key] = value;
    }
  } catch {
    // Not JSON: nothing remembered.
  }
  return place;
}

function read(): Place {
  try {
    return parsePlace(localStorage.getItem(STORAGE_KEY));
  } catch {
    return parsePlace(null); // No storage (tests, or blocked): remembered until DabloonPoe quits.
  }
}
const place = read();
function write() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(place));
  } catch {
    // Storage full or blocked: still remembered until DabloonPoe quits.
  }
}

/** Within a pixel: a scroll is rounded each time it is put back, and must not creep at each opening. */
export function sameSpot(a: Spot, b: Spot): boolean {
  const names = new Set([...Object.keys(a.lists), ...Object.keys(b.lists)]);
  return a.section === b.section && Math.abs(a.offset - b.offset) <= 1 && [...names].every((n) => Math.abs((a.lists[n] ?? 0) - (b.lists[n] ?? 0)) <= 1);
}
export const savedSpot = () => place.spot;
export function saveSpot(spot: Spot) {
  if (place.spot && sameSpot(spot, place.spot)) return;
  place.spot = spot;
  write();
}

/** A ref that starts with the value it had when the options were last open. */
export function remembered(key: string, fallback: string): Ref<string>;
export function remembered(key: string, fallback: boolean): Ref<boolean>;
export function remembered(key: string, fallback: string | boolean): Ref<string | boolean> {
  const saved = place.view[key];
  const value = ref(typeof saved === typeof fallback ? saved : fallback);
  watch(
    value,
    (v) => {
      place.view[key] = v;
      write();
    },
    { flush: "sync" },
  );
  return value;
}

/** A section as laid out now: its top from the top of the visible area, and its height. */
export interface Box {
  id: string;
  top: number;
  height: number;
}

/** The section at the top of the visible area, and how far into it. */
export function spotOf(boxes: Box[], scrollTop: number): Pick<Spot, "section" | "offset"> {
  const box = scrollTop > 0 ? boxes.find((b) => b.top + b.height > 0) : undefined;
  return box ? { section: box.id, offset: Math.round(-box.top) } : { section: "", offset: 0 };
}

/** The scroll that shows the spot again. A section now hidden: the top; now collapsed: its title. */
export function scrollFor(spot: Pick<Spot, "section" | "offset">, boxes: Box[], scrollTop: number): number {
  const box = boxes.find((b) => b.id === spot.section);
  if (!box) return 0;
  const offset = spot.offset < box.height ? spot.offset : 0;
  return Math.max(0, scrollTop + box.top + offset);
}

/** What the user does to scroll or type: from then on, the spot is theirs. */
const USER_INPUT = ["wheel", "pointerdown", "keydown", "touchstart"];
const SETTLED_MS = 400;
const GIVE_UP_MS = 4000;

/**
 * Keeps the spot of the options inside `scroller`, and brings the last one back. The sections load
 * their settings after being shown and grow: the spot is put back until the page stops moving, or
 * until the user takes over.
 */
export function keepSpot(scroller: HTMLElement, root: () => HTMLElement[]) {
  let saveTimer: number | undefined;
  let restoreTimer: number | undefined;
  let restoring = false;

  const boxes = (): Box[] => {
    const top = scroller.getBoundingClientRect().top;
    return root()
      .filter((el) => el.offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.section!, top: r.top - top, height: r.height };
      });
  };
  const lists = () => [...scroller.querySelectorAll<HTMLElement>("[data-keep-scroll]")];

  function save() {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    if (restoring) return; // Not there yet: the last spot stays the one to bring back.
    // A list not shown (its section collapsed or turned off) keeps the scroll it had.
    const scrolls = { ...savedSpot()?.lists };
    for (const el of lists()) if (el.offsetParent !== null) scrolls[el.dataset.keepScroll!] = Math.round(el.scrollTop);
    saveSpot({ ...spotOf(boxes(), scroller.scrollTop), lists: scrolls });
  }
  function onScroll() {
    if (!restoring) saveTimer ??= window.setTimeout(save, 200);
  }

  function stopRestoring() {
    if (!restoring) return;
    restoring = false;
    window.clearTimeout(restoreTimer);
    for (const name of USER_INPUT) window.removeEventListener(name, stopRestoring, true);
  }
  function restore() {
    const spot = savedSpot();
    if (!spot) return;
    restoring = true;
    for (const name of USER_INPUT) window.addEventListener(name, stopRestoring, { capture: true, passive: true });
    const started = performance.now();
    let moved = started;
    const step = () => {
      const now = performance.now();
      let reached = true;
      for (const el of lists()) {
        const wanted = spot.lists[el.dataset.keepScroll!] ?? 0;
        if (Math.abs(el.scrollTop - wanted) <= 1) continue;
        const before = el.scrollTop;
        el.scrollTop = wanted;
        if (el.scrollTop !== before) moved = now;
        if (Math.abs(el.scrollTop - wanted) > 1) reached = false; // Its rows are still loading.
      }
      const before = scroller.scrollTop;
      const shown = boxes();
      const wanted = scrollFor(spot, shown, before);
      if (spot.section && !shown.some((b) => b.id === spot.section && spot.offset < b.height)) reached = false;
      if (Math.abs(wanted - before) > 1) {
        scroller.scrollTop = wanted;
        if (scroller.scrollTop !== before) moved = now;
        if (Math.abs(scroller.scrollTop - wanted) > 1) reached = false;
      }
      if ((reached && now - moved > SETTLED_MS) || now - started > GIVE_UP_MS) stopRestoring();
      else restoreTimer = window.setTimeout(step, 30);
    };
    step();
  }

  // Captured: the lists scrolling inside the options count too (scroll events don't bubble).
  scroller.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return {
    restore,
    stopRestoring,
    /** Before the options leave the page: the last scroll may not be saved yet. */
    stop() {
      save();
      stopRestoring();
      scroller.removeEventListener("scroll", onScroll, true);
    },
  };
}
