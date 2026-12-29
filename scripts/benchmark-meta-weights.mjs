#!/usr/bin/env node
/**
 * Offline benchmark harness for comparing DabloonPoe's meta stat-weighting algorithms
 * on a saved Trade2 snapshot (strictly held-out 40% seller-grouped test split).
 *
 * Usage:
 *   node scripts/benchmark-meta-weights.mjs --snapshot path/to/snapshot.json [--markdown-out report.md] [--seed 42]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  bootstrapStability,
  buildModRangeIndex,
  evaluateAlgorithm,
  knownModKeys,
  scoreBaseline,
  scoreEmpiricalBayes,
  scoreRidgeLogPrice,
  splitBySeller,
} from "./meta-weights-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");
const PRESETS_PATH = path.join(ROOT, "src", "data", "stat-presets.json");

function parseArgs(argv) {
  const args = { snapshot: "", markdownOut: "", seed: 42 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--snapshot" && argv[i + 1]) args.snapshot = argv[++i];
    else if (a === "--markdown-out" && argv[i + 1]) args.markdownOut = argv[++i];
    else if (a === "--seed" && argv[i + 1]) args.seed = Number(argv[++i]) || 42;
  }
  return args;
}

const fmt = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(3));
const mean = (arr) => {
  const vals = arr.filter((v) => v != null && Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
};

function runBenchmark(snapshot, modData, presets, seed) {
  const knownKeys = knownModKeys(modData, presets);
  const rangeIndex = buildModRangeIndex(modData);
  const nowMs = snapshot.capturedAt ? Date.parse(snapshot.capturedAt) || Date.now() : Date.now();

  const algorithms = [
    { id: "baseline", label: "Baseline (rankFromSignal)", fn: (e, k) => scoreBaseline(e, k) },
    { id: "eb", label: "Empirical Bayes (log-odds)", fn: (e, k, r) => scoreEmpiricalBayes(e, k, r, { nowMs }) },
    { id: "ridge", label: "Ridge (log-price + controls)", fn: (e, k, r) => scoreRidgeLogPrice(e, k, r, { nowMs }) },
  ];

  const perSlot = [];
  const totals = Object.fromEntries(
    algorithms.map((a) => [a.id, { spearman: [], auc: [], stability: [], promoted: [] }]),
  );

  for (const [itemClass, entries] of Object.entries(snapshot.categories || {})) {
    if (!Array.isArray(entries) || entries.length < 16) continue;
    const { train, test } = splitBySeller(entries, { trainRatio: 0.6, seed });
    if (train.length < 8 || test.length < 6) continue;

    const slotRow = {
      itemClass,
      total: entries.length,
      train: train.length,
      test: test.length,
      metrics: {},
    };

    for (const algo of algorithms) {
      const ev = evaluateAlgorithm(train, test, algo.fn, knownKeys, rangeIndex);
      const stab = bootstrapStability(entries, algo.fn, knownKeys, rangeIndex, { rounds: 10, seed: seed + 59 });
      slotRow.metrics[algo.id] = { ...ev, stability: stab };
      totals[algo.id].spearman.push(ev.spearman);
      totals[algo.id].auc.push(ev.auc);
      totals[algo.id].stability.push(stab);
      totals[algo.id].promoted.push(ev.promotedCount);
    }
    perSlot.push(slotRow);
  }

  return { algorithms, perSlot, totals };
}

function renderMarkdown(snapshot, report) {
  const { algorithms, perSlot, totals } = report;
  const lines = [];
  lines.push(`## League Meta Weights — Offline Benchmark (${snapshot.league || "Unknown"})`);
  lines.push("");
  lines.push(`- Captured at: \`${snapshot.capturedAt || "unknown"}\``);
  lines.push(`- Slots evaluated: **${perSlot.length}** (60% train / 40% strictly held-out seller-grouped test)`);
  lines.push("");
  lines.push("### Aggregate Held-Out Results (Macro-Averaged Across Slots)");
  lines.push("");
  lines.push("| Algorithm | Held-Out Spearman ρ (↑) | High-vs-Mid AUC (↑) | Split-Half Stability (↑) | Avg Promoted/Slot |");
  lines.push("|---|---:|---:|---:|---:|");
  for (const algo of algorithms) {
    const t = totals[algo.id];
    lines.push(
      `| ${algo.label} | **${fmt(mean(t.spearman))}** | **${fmt(mean(t.auc))}** | ${fmt(mean(t.stability))} | ${fmt(mean(t.promoted))} |`,
    );
  }
  lines.push("");
  lines.push("### Per-Slot Held-Out Spearman ρ & Top Explicit Mods (Ridge vs. Empirical Bayes)");
  lines.push("");
  lines.push("| Item Class | N (Train/Test) | Baseline ρ | EB ρ | Ridge ρ | Top Ridge Explicit Mods |");
  lines.push("|---|---:|---:|---:|---:|---|");
  for (const row of perSlot) {
    const topRidge = (row.metrics.ridge.topMods || [])
      .slice(0, 5)
      .map((m) => `\`${m.rank}\` ${m.key}`)
      .join(", ");
    lines.push(
      `| ${row.itemClass} | ${row.total} (${row.train}/${row.test}) | ${fmt(row.metrics.baseline.spearman)} | ${fmt(row.metrics.eb.spearman)} | ${fmt(row.metrics.ridge.spearman)} | ${topRidge || "—"} |`,
    );
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.snapshot) {
    console.error("Usage: node scripts/benchmark-meta-weights.mjs --snapshot <file.json> [--markdown-out <report.md>]");
    process.exit(1);
  }
  const snapshot = JSON.parse(fs.readFileSync(args.snapshot, "utf8"));
  const modData = JSON.parse(fs.readFileSync(MOD_DATA_PATH, "utf8"));
  const presets = JSON.parse(fs.readFileSync(PRESETS_PATH, "utf8"));
  const report = runBenchmark(snapshot, modData, presets, args.seed);
  const md = renderMarkdown(snapshot, report);

  console.log(md);
  if (args.markdownOut) {
    fs.writeFileSync(args.markdownOut, md, "utf8");
    console.log(`Wrote benchmark report to ${args.markdownOut}`);
  }
}

main();
