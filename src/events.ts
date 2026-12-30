/** Payload of the "item-copy" event emitted by the Rust backend after a check shortcut. */
export type ItemCopyEvent =
  | { status: "copied"; text: string; trade?: "panel" | "site" | "compare"; window?: string; cursor?: [number, number] }
  | { status: "failed"; error: string; window?: string };

export interface StashSlotRead {
  key: string;
  name: string | null;
  count: number | null;
  unreadable: boolean;
  covered: boolean;
  approx: boolean;
  x: number;
  y: number;
  size: number;
}

export interface StashScanResult {
  tab: string | null;
  score: number;
  precision: number;
  cellsDetected: number;
  method: "fixed" | "search";
  scale: number;
  stashRightPx: number;
  slots: StashSlotRead[];
  elapsedMs: number;
}

export interface StashScanEvent {
  session: number;
  result: StashScanResult | null;
  error: string | null;
  window: string;
}

