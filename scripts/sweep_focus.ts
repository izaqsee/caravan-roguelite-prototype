import path from "node:path";
import { promises as fs } from "node:fs";

import { LEADER_DEFS } from "../src/engine/content/leaders";
import type { EnemyTargetingMode } from "../src/engine/types";
import { aggregateByLeader, ensureDir, formatJstStampForDir } from "../src/sim/logger";
import type { LeaderSummaryRow } from "../src/sim/logger";
import { createHeuristicPolicy } from "../src/sim/policy";
import { runEpisode } from "../src/sim/runner";
import type { EpisodeMetrics } from "../src/sim/types";

interface SweepFocusOptions {
  leaders: string[];
  episodesPerLeader: number;
  seedBase: number;
  outDir: string;
  enemyTargeting: EnemyTargetingMode;
  enemyTargetK: number;
  enemyTargetAlpha: number;
  repeatPenaltyList: number[];
  lockTicksList: number[];
  maxSteps: number;
  targetWave: number;
}

interface GridSummaryRow {
  mode: EnemyTargetingMode;
  k: number;
  alpha: number;
  repeatPenalty: number;
  lockTicks: number;
  leaderId: string;
  episodes: number;
  avgWave: number;
  maxWave: number;
  winRate: number;
  avgDeadGmCount: number;
  avgGoldEnd: number;
  avgFocusDamageShareMax: number;
  avgFocusHitsShareMax: number;
  avgFirstDeathTick: number | null;
  avgOverkillDamagePerWave: number;
  avgOverkillDamagePerEpisode: number;
  abortRate: number;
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

function parseIntList(value: string | undefined, fallback: number[]): number[] {
  if (!value) return fallback;
  return value
    .split(",")
    .map((s) => Math.max(0, Math.floor(Number(s.trim()))))
    .filter((n) => Number.isFinite(n));
}

function parseArgs(argv: string[]): SweepFocusOptions {
  const defaults: SweepFocusOptions = {
    leaders: Object.keys(LEADER_DEFS),
    episodesPerLeader: 100,
    seedBase: 12345,
    outDir: path.join("outputs", "sweep_focus", formatJstStampForDir()),
    enemyTargeting: "mixed",
    enemyTargetK: 2,
    enemyTargetAlpha: 0.6,
    repeatPenaltyList: [0.4, 0.5, 0.7],
    lockTicksList: [0, 3, 5],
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
      case "enemyTargeting":
        if (value === "minHpRatio" || value === "weightedHpRatio" || value === "uniform" || value === "mixed") {
          defaults.enemyTargeting = value;
        } else {
          throw new Error(`Invalid --enemyTargeting: ${value}`);
        }
        break;
      case "enemyTargetK":
        defaults.enemyTargetK = Number(value ?? defaults.enemyTargetK);
        break;
      case "enemyTargetAlpha":
        defaults.enemyTargetAlpha = Math.max(0, Math.min(1, Number(value ?? defaults.enemyTargetAlpha)));
        break;
      case "repeatPenaltyList":
        defaults.repeatPenaltyList = parseNumberList(value, defaults.repeatPenaltyList).map((v) => Math.max(0.05, Math.min(1, v)));
        break;
      case "lockTicksList":
        defaults.lockTicksList = parseIntList(value, defaults.lockTicksList);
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

  const validLeaders = defaults.leaders.filter((id) => !!LEADER_DEFS[id as keyof typeof LEADER_DEFS]);
  if (validLeaders.length === 0) throw new Error("No valid leaders selected");
  defaults.leaders = validLeaders;
  if (defaults.repeatPenaltyList.length === 0) throw new Error("repeatPenaltyList is empty");
  if (defaults.lockTicksList.length === 0) throw new Error("lockTicksList is empty");
  return defaults;
}

function buildAllLeaderRow(rows: EpisodeMetrics[]): LeaderSummaryRow {
  const mapped = rows.map((row) => ({ ...row, leaderId: "ALL" }));
  return aggregateByLeader(mapped)[0];
}

function toGridRows(params: {
  mode: EnemyTargetingMode;
  k: number;
  alpha: number;
  repeatPenalty: number;
  lockTicks: number;
  leaderRows: LeaderSummaryRow[];
  allRow: LeaderSummaryRow;
}): GridSummaryRow[] {
  const { mode, k, alpha, repeatPenalty, lockTicks, leaderRows, allRow } = params;
  return [...leaderRows, allRow].map((row) => ({
    mode,
    k,
    alpha,
    repeatPenalty,
    lockTicks,
    leaderId: row.leaderId,
    episodes: row.episodes,
    avgWave: row.avgWave,
    maxWave: row.maxWave,
    winRate: row.winRate,
    avgDeadGmCount: row.avgDeadGmCount,
    avgGoldEnd: row.avgGoldEnd,
    avgFocusDamageShareMax: row.avgFocusDamageShareMax,
    avgFocusHitsShareMax: row.avgFocusHitsShareMax,
    avgFirstDeathTick: row.avgFirstDeathTick,
    avgOverkillDamagePerWave: row.avgOverkillDamagePerWave,
    avgOverkillDamagePerEpisode: row.avgOverkillDamagePerEpisode,
    abortRate: row.abortRate,
  }));
}

async function writeGridSummaryCsv(filePath: string, rows: GridSummaryRow[]): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const header = [
    "mode",
    "k",
    "alpha",
    "repeatPenalty",
    "lockTicks",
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
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.mode,
        row.k.toFixed(3),
        row.alpha.toFixed(3),
        row.repeatPenalty.toFixed(3),
        row.lockTicks,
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

  await ensureDir(opts.outDir);
  console.log(`Sweep output dir: ${opts.outDir}`);
  console.log(`Leaders: ${opts.leaders.join(", ")}`);
  console.log(`Episodes per leader: ${opts.episodesPerLeader}`);
  console.log(`Targeting: ${opts.enemyTargeting} (k=${opts.enemyTargetK}, alpha=${opts.enemyTargetAlpha})`);
  console.log(`repeatPenaltyList: ${opts.repeatPenaltyList.join(", ")}`);
  console.log(`lockTicksList: ${opts.lockTicksList.join(", ")}`);

  let conditionIndex = 0;
  const allRunsMeta: Array<{
    repeatPenalty: number;
    lockTicks: number;
    leaderSummaries: LeaderSummaryRow[];
  }> = [];

  for (const repeatPenalty of opts.repeatPenaltyList) {
    for (const lockTicks of opts.lockTicksList) {
      conditionIndex += 1;
      console.log(`\n[condition ${conditionIndex}] repeatPenalty=${repeatPenalty} lockTicks=${lockTicks}`);
      const conditionMetrics: EpisodeMetrics[] = [];
      let seedCounter = 0;
      for (const leaderId of opts.leaders) {
        for (let episodeIndex = 0; episodeIndex < opts.episodesPerLeader; episodeIndex += 1) {
          const seed = opts.seedBase + seedCounter;
          const result = runEpisode({
            leaderId,
            episodeIndex,
            seed,
            policy,
            maxSteps: opts.maxSteps,
            targetWave: opts.targetWave,
            enemyTargetingMode: opts.enemyTargeting,
            enemyTargetingHpRatioK: opts.enemyTargetK,
            enemyTargetingAlpha: opts.enemyTargetAlpha,
            enemyTargetRepeatPenalty: repeatPenalty,
            enemyTargetLockTicks: lockTicks,
          });
          conditionMetrics.push(result.metrics);
          seedCounter += 1;
        }
      }

      const leaderRows = aggregateByLeader(conditionMetrics);
      const allRow = buildAllLeaderRow(conditionMetrics);
      gridRows.push(
        ...toGridRows({
          mode: opts.enemyTargeting,
          k: opts.enemyTargetK,
          alpha: opts.enemyTargetAlpha,
          repeatPenalty,
          lockTicks,
          leaderRows,
          allRow,
        }),
      );
      allRunsMeta.push({ repeatPenalty, lockTicks, leaderSummaries: [...leaderRows, allRow] });

      console.log(
        `  ALL avgWave=${allRow.avgWave.toFixed(2)} maxWave=${allRow.maxWave} focusD=${allRow.avgFocusDamageShareMax.toFixed(4)} focusH=${allRow.avgFocusHitsShareMax.toFixed(4)} abortRate=${allRow.abortRate.toFixed(4)}`,
      );
    }
  }

  const csvPath = path.join(opts.outDir, "grid_summary.csv");
  const jsonPath = path.join(opts.outDir, "grid_summary.json");
  await writeGridSummaryCsv(csvPath, gridRows);
  await writeGridSummaryJson(jsonPath, {
    config: opts,
    rows: gridRows,
    runs: allRunsMeta,
  });

  console.log("\nDone.");
  console.log(`grid_summary.csv: ${csvPath}`);
  console.log(`grid_summary.json: ${jsonPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
