// Shared client state and helpers for DabloonPoe's in-app updater (see src-tauri/src/updater.rs).

import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";

export interface BuildInfo {
  version: string;
  displayVersion: string;
  channel: "stable" | "dev";
  isDev: boolean;
  commitSha: string | null;
  installed: boolean;
}

export interface UpdateCheckResult {
  available: boolean;
  currentVersion: string;
  version: string | null;
  notes: string;
  date: string | null;
  isDev: boolean;
  installed: boolean;
  releaseUrl: string;
  portableUrl: string;
}

export interface UpdateProgress {
  stage: "downloading" | "installing";
  downloaded: number;
  total: number | null;
}

export const updateState = reactive({
  buildInfo: null as BuildInfo | null,
  checking: false,
  installing: false,
  progress: null as UpdateProgress | null,
  available: null as UpdateCheckResult | null,
  dialogOpen: false,
  statusMessage: "",
  error: null as string | null,
});

export async function loadBuildInfo(): Promise<BuildInfo | null> {
  try {
    const info = await invoke<BuildInfo>("app_build_info");
    updateState.buildInfo = info;
    return info;
  } catch {
    return null;
  }
}

export async function checkForUpdate(options: { silent?: boolean; openDialog?: boolean } = {}): Promise<UpdateCheckResult | null> {
  const { silent = false, openDialog = true } = options;
  if (updateState.checking || updateState.installing) return updateState.available;

  updateState.checking = true;
  if (!silent) {
    updateState.error = null;
    updateState.statusMessage = "";
  }
  try {
    const result = await invoke<UpdateCheckResult>("check_for_update");
    if (result.available) {
      updateState.available = result;
      updateState.statusMessage = formatUpdateTitle(result);
      if (openDialog) updateState.dialogOpen = true;
    } else {
      updateState.available = null;
      if (!silent) updateState.statusMessage = "You're up to date.";
    }
    return result;
  } catch (e) {
    if (!silent) {
      updateState.error = e instanceof Error ? e.message : String(e);
    }
    return null;
  } finally {
    updateState.checking = false;
  }
}

export async function installPendingUpdate(): Promise<void> {
  if (updateState.installing) return;
  updateState.installing = true;
  updateState.error = null;
  updateState.progress = { stage: "downloading", downloaded: 0, total: null };
  try {
    await invoke("install_update");
  } catch (e) {
    updateState.installing = false;
    updateState.progress = null;
    updateState.error = e instanceof Error ? e.message : String(e);
  }
}

export function formatVersionLabel(info: BuildInfo | null, fallbackVersion: string): string {
  const base = info?.displayVersion || fallbackVersion;
  if (!info?.isDev) return base;
  return info.commitSha ? `${base} (dev · ${info.commitSha})` : `${base} (dev)`;
}

export function formatUpdateTitle(update: Pick<UpdateCheckResult, "isDev" | "version">): string {
  const ver = update.version ?? "";
  if (update.isDev) {
    return ver ? `Dev build available (${ver})` : "Dev build available";
  }
  return ver ? `Update available: v${ver}` : "Update available";
}

/** Turns raw GitHub release/dev notes into concise plain-text bullet lines for the update prompt. */
export function parseReleaseSummary(notes: string, maxLines = 12): string[] {
  const lines: string[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    // Skip boilerplate Full Changelog comparison links.
    if (/^\*\*Full Changelog\*\*:/i.test(trimmed)) continue;
    const cleaned = trimmed
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*•]\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .trim();
    if (!cleaned) continue;
    lines.push(cleaned);
    if (lines.length >= maxLines) break;
  }
  return lines;
}

export function formatProgressPercent(progress: UpdateProgress | null): number | null {
  if (!progress) return null;
  if (progress.stage === "installing") return 100;
  if (!progress.total || progress.total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((progress.downloaded / progress.total) * 100)));
}
