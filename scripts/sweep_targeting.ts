import path from "node:path";
import { promises as fs } from "node:fs";

import { LEADER_DEFS } from "../src/engine/content/leaders";
import type { EnemyTargetingMode } from "../src/engine/types";
import { aggregateByLeader, ensureDir, formatJstStampForDir } from "../src/sim/logger";
import type { LeaderSummaryRow } from "../src/sim/logger";
import { createHeuristicPolicy } from "../src/sim/policy";
import { runEpisode } from "../src/sim/runner";
import type { EpisodeMetrics } from "../src/sim/types";

interface SweepOptions {
  leaders: string[];
  episodesPerLeader: number;
  seedBase: number;
  outDir: string;
  mode: EnemyTargetingMode;
  kList: number[];
  alphaList: number[];
  repeatPenalty: number;
  maxSteps: number;
  targetWave: number;
}

interface GridSummaryRow {
  mode: EnemyTargetingMode;
  k: number;
  alpha: number;
  repeatPenalty: number;
  leaderId: string;
  episodes: number;
  winRate: number;
  avgWave: number;
  maxWave: number;
  avgGoldEnd: number;
  avgDeadGmCount: number;
  avgFocusDamageShareMax: number;
  avgFocusHitsShareMax: number;
  avgFirstDeathTick: number | null;
  avgOverkillDamagePerWave: number;
  avgOverkillDamagePerEpisode: number;
  abortRate: number;
  avgEnemyCountStart: number;
}

function csvEscape(value: string | number | boolean | null): string {
  if (value === null) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function parseNumberList(value: string | undefined, fallback: number[]): number[] {
  if (!value) return fallback;
  return value
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

function parseArgs(argv: string[]): SweepOptions {
  const defaults: SweepOptions = {
    leaders: Object.keys(LEADER_DEFS),
    episodesPerLeader: 100,
    seedBase: 12345,
    outDir: path.join("outputs", "sweep_targeting", formatJstStampForDir()),
    mode: "mixed",
    kList: [0, 0.5, 1, 2],
    alphaList: [0, 0.3, 0.6, 1],
    repeatPenalty: 0.7,
    maxSteps: 200_000,
    targetWave: 10,
  };

  const args = [...argv];
  while (args.length > 0) {
    const token = args.shift();
    if (!token || !token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = args.shift();
    switch (key) {
      case "leaders":
        if ((value ?? "") === "all") {
          defaults.leaders = Object.keys(LEADER_DEFS);
        } else if (value) {
          defaults.leaders = value.split(",").map((s) => s.trim()).filter(Boolean);
        }
        break;
      case "episodesPerLeader":
        defaults.episodesPerLeader = Math.max(1, Number(value ?? defaults.episodesPerLeader));
        break;
      case "seedBase":
        defaults.seedBase = Number(value ?? defaults.seedBase);
        break;
      case "out":
        if (value) defaults.outDir = value;
        break;
      case "mode":
        if (value === "minHpRatio" || value === "weightedHpRatio" || value === "uniform" || value === "mixed") {
          defaults.mode = value;
        } else {
          throw new Error(`Invalid --mode: ${value}`);
        }
        break;
      case "kList":
        defaults.kList = parseNumberList(value, defaults.kList);
        break;
      case "alphaList":
        defaults.alphaList = parseNumberList(value, defaults.alphaList);
        break;
      case "repeatPenalty":
        defaults.repeatPenalty = Number(value ?? defaults.repeatPenalty);
        break;
      case "maxSteps":
        defaults.maxSteps = Math.max(1, Number(value ?? defaults.maxSteps));
        break;
      case "targetWave":
        defaults.targetWave = Math.max(1, Number(value ?? defaults.targetWave));
        break;
      default:
        console.warn(`Unknown arg: --${key}`);
        if (value?.startsWith("--")) args.unshift(value);
        break;
    }
  }

  defaults.kList = defaults.kList.filter(Number.isFinite);
  defaults.alphaList = defaults.alphaList.filter(Number.isFinite).map((a) => Math.max(0, Math.min(1, a)));
  if (defaults.kList.length === 0) throw new Error("kList is empty");
  if (defaults.alphaList.length === 0) throw new Error("alphaList is empty");
  const validLeaders = defaults.leaders.filter((id) => !!LEADER_DEFS[id as keyof typeof LEADER_DEFS]);
  if (validLeaders.length === 0) throw new Error("No valid leaders selected");
  defaults.leaders = validLeaders;
  return defaults;
}

function buildAllLeaderRow(mode: EnemyTargetingMode, rows: EpisodeMetrics[]): LeaderSummaryRow {
  const mapped = rows.map((row) => ({ ...row, leaderId: "ALL" }));
  return aggregateByLeader(mapped)[0];
}

function toGridRows(params: {
  mode: EnemyTargetingMode;
  k: number;
  alpha: number;
  repeatPenalty: number;
  leaderRows: LeaderSummaryRow[];
  allRow: LeaderSummaryRow;
}): GridSummaryRow[] {
  const { mode, k, alpha, repeatPenalty, leaderRows, allRow } = params;
  const rows = [...leaderRows, allRow];
  return rows.map((row) => ({
    mode,
    k,
    alpha,
    repeatPenalty,
    leaderId: row.leaderId,
    episodes: row.episodes,
    winRate: row.winRate,
    avgWave: row.avgWave,
    maxWave: row.maxWave,
    avgGoldEnd: row.avgGoldEnd,
    avgDeadGmCount: row.avgDeadGmCount,
    avgFocusDamageShareMax: row.avgFocusDamageShareMax,
    avgFocusHitsShareMax: row.avgFocusHitsShareMax,
    avgFirstDeathTick: row.avgFirstDeathTick,
    avgOverkillDamagePerWave: row.avgOverkillDamagePerWave,
    avgOverkillDamagePerEpisode: row.avgOverkillDamagePerEpisode,
    abortRate: row.abortRate,
    avgEnemyCountStart: row.avgEnemyCountStart,
  }));
}

async function writeGridSummaryCsv(filePath: string, rows: GridSummaryRow[]): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const header = [
    "mode",
    "k",
    "alpha",
    "repeatPenalty",
    "leaderId",
    "episodes",
    "avgWave",
    "maxWave",
    "winRate",
    "avgDeadGmCount",
    "avgGoldEnd",
    "avgFocusDamageShareMax",
    "avgFocusHitsShareMax",
    "avgFirstDeathTick",
    "avgOverkillDamagePerWave",
    "avgOverkillDamagePerEpisode",
    "abortRate",
    "avgEnemyCountStart",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.mode,
        row.k.toFixed(3),
        row.alpha.toFixed(3),
        row.repeatPenalty.toFixed(3),
        row.leaderId,
        row.episodes,
        row.avgWave.toFixed(2),
        row.maxWave,
        row.winRate.toFixed(4),
        row.avgDeadGmCount.toFixed(2),
        row.avgGoldEnd.toFixed(2),
        row.avgFocusDamageShareMax.toFixed(4),
        row.avgFocusHitsShareMax.toFixed(4),
        row.avgFirstDeathTick === null ? null : row.avgFirstDeathTick.toFixed(2),
        row.avgOverkillDamagePerWave.toFixed(2),
        row.avgOverkillDamagePerEpisode.toFixed(2),
        row.abortRate.toFixed(4),
        row.avgEnemyCountStart.toFixed(2),
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  await fs.writeFile(filePath, `${lines.join("\n")}\n`, "utf8");
}

async function writeGridSummaryJson(filePath: string, payload: unknown): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), "utf8");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const policy = createHeuristicPolicy();
  const gridRows: GridSummaryRow[] = [];
  const runsMeta: Array<{
    mode: EnemyTargetingMode;
    k: number;
    alpha: number;
    repeatPenalty: number;
    leaderSummaries: LeaderSummaryRow[];
  }> = [];

  await ensureDir(opts.outDir);

  console.log(`Sweep output dir: ${opts.outDir}`);
  console.log(`Leaders: ${opts.leaders.join(", ")}`);
  console.log(`Episodes per leader: ${opts.episodesPerLeader}`);
  console.log(`Mode: ${opts.mode}`);
  console.log(`kList: ${opts.kList.join(", ")}`);
  console.log(`alphaList: ${opts.alphaList.join(", ")}`);

  let conditionIndex = 0;
  for (const k of opts.kList) {
    for (const alpha of opts.alphaList) {
      conditionIndex += 1;
      console.log(`\n[condition ${conditionIndex}] mode=${opts.mode} k=${k} alpha=${alpha} repeatPenalty=${opts.repeatPenalty}`);

      const conditionMetrics: EpisodeMetrics[] = [];
      for (let leaderIndex = 0; leaderIndex < opts.leaders.length; leaderIndex += 1) {
        const leaderId = opts.leaders[leaderIndex];
        for (let episodeIndex = 0; episodeIndex < opts.episodesPerLeader; episodeIndex += 1) {
          const seed = opts.seedBase + leaderIndex * opts.episodesPerLeader + episodeIndex;
          const result = runEpisode({
            leaderId,
            episodeIndex,
            seed,
            policy,
            maxSteps: opts.maxSteps,
            targetWave: opts.targetWave,
            enemyTargetingMode: opts.mode,
            enemyTargetingHpRatioK: k,
            enemyTargetingAlpha: alpha,
            enemyTargetRepeatPenalty: opts.repeatPenalty,
          });
          conditionMetrics.push(result.metrics);
        }
      }

      const leaderSummaries = aggregateByLeader(conditionMetrics);
      const allRow = buildAllLeaderRow(opts.mode, conditionMetrics);
      gridRows.push(...toGridRows({ mode: opts.mode, k, alpha, repeatPenalty: opts.repeatPenalty, leaderRows: leaderSummaries, allRow }));
      runsMeta.push({ mode: opts.mode, k, alpha, repeatPenalty: opts.repeatPenalty, leaderSummaries: [...leaderSummaries, allRow] });

      const allSummary = gridRows[gridRows.length - 1 - (opts.leaders.length - 0)];
      const allRowLatest = gridRows.slice(-(leaderSummaries.length + 1)).find((r) => r.leaderId === "ALL");
      if (allSummary || allRowLatest) {
        const view = allRowLatest ?? allSummary;
        if (view) {
          console.log(
            `  ALL avgWave=${view.avgWave.toFixed(2)} focusD=${view.avgFocusDamageShareMax.toFixed(4)} focusH=${view.avgFocusHitsShareMax.toFixed(4)} firstDeath=${view.avgFirstDeathTick === null ? "null" : view.avgFirstDeathTick.toFixed(2)} abortRate=${view.abortRate.toFixed(4)}`,
          );
        }
      }
    }
  }

  const csvPath = path.join(opts.outDir, "grid_summary.csv");
  const jsonPath = path.join(opts.outDir, "grid_summary.json");
  await writeGridSummaryCsv(csvPath, gridRows);
  await writeGridSummaryJson(jsonPath, {
    config: {
      leaders: opts.leaders,
      episodesPerLeader: opts.episodesPerLeader,
      seedBase: opts.seedBase,
      mode: opts.mode,
      kList: opts.kList,
      alphaList: opts.alphaList,
      repeatPenalty: opts.repeatPenalty,
      maxSteps: opts.maxSteps,
      targetWave: opts.targetWave,
      policy: policy.id,
    },
    rows: gridRows,
    runs: runsMeta,
  });

  console.log("\nDone.");
  console.log(`grid_summary.csv: ${csvPath}`);
  console.log(`grid_summary.json: ${jsonPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
