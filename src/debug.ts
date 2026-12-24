// "Record a problem": while the user records, the windows add what they understood and showed
// (the item, the ticked currencies, the lists and chances) to the report. See debug.rs.

import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export interface DebugStatus {
  recording: boolean;
  /** Seconds left before it stops by itself. */
  secondsLeft: number;
  /** Lines in the report file. */
  lines: number;
}

export const debugState = reactive<DebugStatus>({ recording: false, secondsLeft: 0, lines: 0 });

let started = false;
/** Follows the recording state (each window calls it once). */
export function watchDebugState(): void {
  if (started) return;
  started = true;
  invoke<DebugStatus>("debug_status").then((s) => Object.assign(debugState, s)).catch(() => {});
  listen<DebugStatus>("debug-changed", ({ payload }) => Object.assign(debugState, payload)).catch(() => {});
}

/** Adds a line to the recording, when one is on (the message is built only then). */
export function debugLog(message: string | (() => string)): void {
  if (!debugState.recording) return;
  let text: string;
  try {
    text = typeof message === "function" ? message() : message;
  } catch (e) {
    text = `(couldn't describe: ${e})`;
  }
  invoke("debug_line", { message: `${getCurrentWindow().label}: ${text}` }).catch(() => {});
}

export const setRecording = (recording: boolean) =>
  invoke<DebugStatus>("debug_record", { recording }).then((s) => Object.assign(debugState, s));
export const debugReport = () => invoke<string>("debug_report");
export const openDebugReport = () => invoke("open_debug_report");
