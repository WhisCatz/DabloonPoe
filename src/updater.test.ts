import { describe, expect, it } from "vitest";
import {
  formatProgressPercent,
  formatUpdateTitle,
  formatVersionLabel,
  parseReleaseSummary,
  type BuildInfo,
} from "./updater";

describe("updater formatting helpers", () => {
  it("shows a clean version on stable builds with no dev text", () => {
    const stable: BuildInfo = {
      version: "0.3.53",
      displayVersion: "0.3.53",
      channel: "stable",
      isDev: false,
      commitSha: null,
      installed: true,
    };
    expect(formatVersionLabel(stable, "0.3.53")).toBe("0.3.53");
    expect(formatVersionLabel(null, "0.3.53")).toBe("0.3.53");
    expect(formatUpdateTitle({ isDev: false, version: "0.3.54" })).toBe("Update available: v0.3.54");
  });

  it("labels dev builds clearly with commit SHA", () => {
    const dev: BuildInfo = {
      version: "0.3.53-dev.42",
      displayVersion: "0.3.53",
      channel: "dev",
      isDev: true,
      commitSha: "a1b2c3d",
      installed: true,
    };
    expect(formatVersionLabel(dev, "0.3.53")).toBe("0.3.53 (dev · a1b2c3d)");
    expect(formatUpdateTitle({ isDev: true, version: "0.3.53-dev.43" })).toBe(
      "Dev build available (0.3.53-dev.43)",
    );
  });

  it("parses markdown release notes into concise plain lines", () => {
    const notes = [
      "## What's Changed",
      "- Fix `Corrupted Implicit` parsing by @WhisCatz in [PR #12](https://github.com/WhisCatz/DabloonPoe/pull/12)",
      "* Add Obsidian-style update check in About settings",
      "",
      "**Full Changelog**: https://github.com/WhisCatz/DabloonPoe/compare/v0.3.53...v0.3.54",
    ].join("\n");

    expect(parseReleaseSummary(notes)).toEqual([
      "What's Changed",
      "Fix Corrupted Implicit parsing by @WhisCatz in PR #12",
      "Add Obsidian-style update check in About settings",
    ]);
  });

  it("calculates download and install progress percentages safely", () => {
    expect(formatProgressPercent(null)).toBeNull();
    expect(formatProgressPercent({ stage: "downloading", downloaded: 50, total: 200 })).toBe(25);
    expect(formatProgressPercent({ stage: "downloading", downloaded: 50, total: null })).toBeNull();
    expect(formatProgressPercent({ stage: "installing", downloaded: 200, total: 200 })).toBe(100);
  });
});
