import fs from "node:fs/promises";
import path from "node:path";

import { LEADER_DEFS } from "../src/engine/content/leaders";
import { aggregateByLeader, ensureDir, formatJstStampForDir, writeEpisodeJsonl, writeSummaryCsv, writeSummaryJson, type LeaderSummaryRow } from "../src/sim/logger";
import { createHeuristicPolicy, getPolicyProfileSnapshot } from "../src/sim/policy";
import {
  DEFAULT_TUNABLE_WEIGHT_PATHS,
  DEFAULT_POLICY_WEIGHTS,
  clonePolicyWeights,
  getWeightValueByPath,
  mergePolicyWeights,
  setWeightValueByPath,
  type PolicyWeights,
} from "../src/sim/policy_weights";
import { runEpisode } from "../src/sim/runner";
import type { EpisodeMetrics } from "../src/sim/types";

interface LeaderTarget {
  minWinRate?: number;
  minAvgWave?: number;
  minFillRatioByEffectiveCap?: number;
  minShopCapUpgradeCount?: number;
  minChainLen4Count?: number;
  minSameIdAdjRealizedRate?: number;
  minFixerPlayEpisodes?: number;
  minTrapperPlayEpisodes?: number;
  minEitherFixerOrTrapperPlayEpisodes?: number;
  minEitherFixerOrTrapperPlayEpisodesVsBaseline?: number;
}

interface TuneTargets {
  abortEpisodesMax: number;
  duplicateRosterEpisodesMax: number;
  leaderWinrateSpreadMax: number;
  leaders: Partial<Record<string, LeaderTarget>>;
}

interface CliOptions {
  outDir: string;
  leaders: string[];
  policyId: "advanced";
  trainEpisodesPerLeader: number;
  holdoutEpisodesPerLeader: number;
  seedBase: number;
  holdoutSeedBase: number;
  targetWave: number;
  maxSteps: number;
  interBattleHealRatio?: number;
  iterations: number;
  mutationScale: number;
  mutationsPerCandidate: number;
  policyWeightsPath: string | null;
  targetsPath: string | null;
  tunablePaths: string[];
}

interface EvaluationResult {
  leaderRows: LeaderSummaryRow[];
  episodeMetrics: EpisodeMetrics[];
  score: number;
  reward: number;
  penalty: number;
  report: Record<string, unknown>;
}

interface HistoryRow {
  iteration: number;
  kind: "baseline" | "candidate";
  trainScore: number;
  holdoutScore?: number;
  acceptedTrain: boolean;
  promotedBest: boolean;
  changedPaths: Array<{ path: string; before: number; after: number }>;
}

const DEFAULT_TARGETS: TuneTargets = {
  abortEpisodesMax: 0,
  duplicateRosterEpisodesMax: 0,
  leaderWinrateSpreadMax: 0.15,
  leaders: {
    wayfinder: {
      minWinRate: 0.6,
      minFixerPlayEpisodes: 5,
      minTrapperPlayEpisodes: 30,
    },
    quartermaster: {
      minWinRate: 0.5,
      minAvgWave: 13.5,
      minFillRatioByEffectiveCap: 0.4,
      minShopCapUpgradeCount: 0.2,
      minChainLen4Count: 0.1,
      minSameIdAdjRealizedRate: 0.22,
    },
    coin_savant: {
      minWinRate: 0.6,
      minEitherFixerOrTrapperPlayEpisodes: 10,
      minEitherFixerOrTrapperPlayEpisodesVsBaseline: 0,
    },
  },
};

function parseArgs(argv: string[]): CliOptions {
  const defaults: CliOptions = {
    outDir: path.join("sim", formatJstStampForDir(), "policy_tune"),
    leaders: Object.keys(LEADER_DEFS),
    policyId: "advanced",
    trainEpisodesPerLeader: 12,
    holdoutEpisodesPerLeader: 12,
    seedBase: 12345,
    holdoutSeedBase: 22345,
    targetWave: 20,
    maxSteps: 200_000,
    interBattleHealRatio: 0.07,
    iterations: 8,
    mutationScale: 0.25,
    mutationsPerCandidate: 4,
    policyWeightsPath: null,
    targetsPath: null,
    tunablePaths: [...DEFAULT_TUNABLE_WEIGHT_PATHS],
  };

  const args = [...argv];
  while (args.length > 0) {
    const token = args.shift();
    if (!token?.startsWith("--")) continue;
    const key = token.slice(2);
    const value = args.shift() ?? "";
    switch (key) {
      case "out":
        defaults.outDir = value || defaults.outDir;
        break;
      case "leaders":
        defaults.leaders = value === "all" ? Object.keys(LEADER_DEFS) : value.split(",").map((item) => item.trim()).filter(Boolean);
        break;
      case "trainEpisodesPerLeader":
        defaults.trainEpisodesPerLeader = Math.max(1, Number(value || defaults.trainEpisodesPerLeader));
        break;
      case "holdoutEpisodesPerLeader":
        defaults.holdoutEpisodesPerLeader = Math.max(1, Number(value || defaults.holdoutEpisodesPerLeader));
        break;
      case "seedBase":
        defaults.seedBase = Number(value || defaults.seedBase);
        break;
      case "holdoutSeedBase":
        defaults.holdoutSeedBase = Number(value || defaults.holdoutSeedBase);
        break;
      case "targetWave":
        defaults.targetWave = Math.max(1, Number(value || defaults.targetWave));
        break;
      case "maxSteps":
        defaults.maxSteps = Math.max(1, Number(value || defaults.maxSteps));
        break;
      case "interBattleHealRatio":
        defaults.interBattleHealRatio = Number(value || defaults.interBattleHealRatio);
        break;
      case "iterations":
        defaults.iterations = Math.max(1, Number(value || defaults.iterations));
        break;
      case "mutationScale":
        defaults.mutationScale = Math.max(0.01, Number(value || defaults.mutationScale));
        break;
      case "mutationsPerCandidate":
        defaults.mutationsPerCandidate = Math.max(1, Number(value || defaults.mutationsPerCandidate));
        break;
      case "policyWeights":
        defaults.policyWeightsPath = value || null;
        break;
      case "targets":
        defaults.targetsPath = value || null;
        break;
      case "tunablePaths":
        defaults.tunablePaths = value.split(",").map((item) => item.trim()).filter(Boolean);
        break;
      default:
        console.warn(`Unknown arg: --${key}`);
        break;
    }
  }

  defaults.leaders = defaults.leaders.filter((leaderId) => !!LEADER_DEFS[leaderId as keyof typeof LEADER_DEFS]);
  if (defaults.leaders.length <= 0) {
    throw new Error("No valid leaders selected");
  }
  return defaults;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

async function loadWeights(pathOrNull: string | null): Promise<PolicyWeights> {
  if (!pathOrNull) {
    return clonePolicyWeights(DEFAULT_POLICY_WEIGHTS);
  }
  const raw = await fs.readFile(pathOrNull, "utf8");
  return mergePolicyWeights(DEFAULT_POLICY_WEIGHTS, JSON.parse(raw) as unknown);
}

async function loadTargets(pathOrNull: string | null): Promise<TuneTargets> {
  if (!pathOrNull) {
    return DEFAULT_TARGETS;
  }
  const raw = await fs.readFile(pathOrNull, "utf8");
  return {
    ...DEFAULT_TARGETS,
    ...(JSON.parse(raw) as Partial<TuneTargets>),
    leaders: {
      ...DEFAULT_TARGETS.leaders,
      ...((JSON.parse(raw) as Partial<TuneTargets>).leaders ?? {}),
    },
  };
}

function mapLeaderRows(rows: LeaderSummaryRow[]): Record<string, LeaderSummaryRow> {
  return Object.fromEntries(rows.map((row) => [row.leaderId, row] as const));
}

function computeScore(
  rows: LeaderSummaryRow[],
  baselineRows: LeaderSummaryRow[],
  targets: TuneTargets,
): { score: number; reward: number; penalty: number; report: Record<string, unknown> } {
  const byLeader = mapLeaderRows(rows);
  const baselineByLeader = mapLeaderRows(baselineRows);
  const winRates = rows.map((row) => row.winRate);
  const winRateSpread = winRates.length > 0 ? Math.max(...winRates) - Math.min(...winRates) : 0;
  const abortEpisodes = rows.reduce((sum, row) => sum + row.abortEpisodes, 0);
  const duplicateRosterEpisodes = rows.reduce((sum, row) => sum + row.duplicateRosterEpisodes, 0);

  let reward = 0;
  let penalty = 0;
  const leaderReport: Record<string, unknown> = {};

  reward += rows.reduce((sum, row) => sum + row.winRate * 2000 + row.avgWave * 30, 0);
  reward += (byLeader.quartermaster?.winRate ?? 0) * 1200;
  reward += (byLeader.quartermaster?.avgFillRatioByEffectiveCap ?? 0) * 1200;
  reward += (byLeader.quartermaster?.avgShopCapUpgradeCount ?? 0) * 500;
  reward += (byLeader.quartermaster?.avgChainLen4Count ?? 0) * 260;
  reward += (byLeader.quartermaster?.avgAttSameIdRunMax ?? 0) * 180;
  reward += (byLeader.quartermaster?.avgSameIdAdjRealizedRate ?? 0) * 900;
  reward += (byLeader.wayfinder?.fixerPlayEpisodes ?? 0) * 18;
  reward += (byLeader.wayfinder?.trapperPlayEpisodes ?? 0) * 10;
  reward += ((byLeader.coin_savant?.fixerPlayEpisodes ?? 0) + (byLeader.coin_savant?.trapperPlayEpisodes ?? 0)) * 10;
  reward += rows.reduce(
    (sum, row) => sum + row.avgFinalRosterQualitySum * 70 + row.avgShopGmQualityUpgradeCount * 180,
    0,
  );

  penalty += Math.max(0, abortEpisodes - targets.abortEpisodesMax) * 20_000;
  penalty += Math.max(0, duplicateRosterEpisodes - targets.duplicateRosterEpisodesMax) * 15_000;
  penalty += Math.max(0, winRateSpread - targets.leaderWinrateSpreadMax) * 8_000;

  for (const leaderId of Object.keys(LEADER_DEFS)) {
    const row = byLeader[leaderId];
    if (!row) continue;
    const baseline = baselineByLeader[leaderId] ?? row;
    const target = targets.leaders[leaderId] ?? {};
    const shortfalls: Record<string, number> = {};

    if (typeof target.minWinRate === "number") {
      const shortfall = Math.max(0, target.minWinRate - row.winRate);
      penalty += shortfall * 12_000;
      shortfalls.minWinRate = shortfall;
    }
    if (typeof target.minAvgWave === "number") {
      const shortfall = Math.max(0, target.minAvgWave - row.avgWave);
      penalty += shortfall * 1_200;
      shortfalls.minAvgWave = shortfall;
    }
    if (typeof target.minFillRatioByEffectiveCap === "number") {
      const shortfall = Math.max(0, target.minFillRatioByEffectiveCap - row.avgFillRatioByEffectiveCap);
      penalty += shortfall * 9_000;
      shortfalls.minFillRatioByEffectiveCap = shortfall;
    }
    if (typeof target.minShopCapUpgradeCount === "number") {
      const shortfall = Math.max(0, target.minShopCapUpgradeCount - row.avgShopCapUpgradeCount);
      penalty += shortfall * 4_000;
      shortfalls.minShopCapUpgradeCount = shortfall;
    }
    if (typeof target.minChainLen4Count === "number") {
      const shortfall = Math.max(0, target.minChainLen4Count - row.avgChainLen4Count);
      penalty += shortfall * 3_500;
      shortfalls.minChainLen4Count = shortfall;
    }
    if (typeof target.minSameIdAdjRealizedRate === "number") {
      const shortfall = Math.max(0, target.minSameIdAdjRealizedRate - row.avgSameIdAdjRealizedRate);
      penalty += shortfall * 5_000;
      shortfalls.minSameIdAdjRealizedRate = shortfall;
    }
    if (typeof target.minFixerPlayEpisodes === "number") {
      const shortfall = Math.max(0, target.minFixerPlayEpisodes - row.fixerPlayEpisodes);
      penalty += shortfall * 350;
      shortfalls.minFixerPlayEpisodes = shortfall;
    }
    if (typeof target.minTrapperPlayEpisodes === "number") {
      const shortfall = Math.max(0, target.minTrapperPlayEpisodes - row.trapperPlayEpisodes);
      penalty += shortfall * 180;
      shortfalls.minTrapperPlayEpisodes = shortfall;
    }
    if (typeof target.minEitherFixerOrTrapperPlayEpisodesVsBaseline === "number") {
      const currentEither = row.fixerPlayEpisodes + row.trapperPlayEpisodes;
      const baselineEither = baseline.fixerPlayEpisodes + baseline.trapperPlayEpisodes;
      const shortfall = Math.max(0, baselineEither + target.minEitherFixerOrTrapperPlayEpisodesVsBaseline - currentEither);
      penalty += shortfall * 220;
      shortfalls.minEitherFixerOrTrapperPlayEpisodesVsBaseline = shortfall;
    }
    if (typeof target.minEitherFixerOrTrapperPlayEpisodes === "number") {
      const currentEither = row.fixerPlayEpisodes + row.trapperPlayEpisodes;
      const shortfall = Math.max(0, target.minEitherFixerOrTrapperPlayEpisodes - currentEither);
      penalty += shortfall * 220;
      shortfalls.minEitherFixerOrTrapperPlayEpisodes = shortfall;
    }

    const totalWinRegression = Math.max(0, baseline.winRate - row.winRate);
    penalty += totalWinRegression * 4_000;
    leaderReport[leaderId] = {
      winRate: row.winRate,
      baselineWinRate: baseline.winRate,
      fixerPlayEpisodes: row.fixerPlayEpisodes,
      trapperPlayEpisodes: row.trapperPlayEpisodes,
      gmQualityPurchaseEpisodes: row.gmQualityPurchaseEpisodes,
      avgShopGmQualityUpgradeCount: row.avgShopGmQualityUpgradeCount,
      avgFinalRosterQualitySum: row.avgFinalRosterQualitySum,
      avgFinalRosterQuality: row.avgFinalRosterQuality,
      avgFillRatioByEffectiveCap: row.avgFillRatioByEffectiveCap,
      avgShopCapUpgradeCount: row.avgShopCapUpgradeCount,
      avgChainLen4Count: row.avgChainLen4Count,
      avgAttSameIdRunMax: row.avgAttSameIdRunMax,
      avgSameIdAdjRealizedRate: row.avgSameIdAdjRealizedRate,
      avgMilestoneBonusGold: row.avgMilestoneBonusGold,
      shortfalls,
    };
  }

  return {
    score: reward - penalty,
    reward,
    penalty,
    report: {
      abortEpisodes,
      duplicateRosterEpisodes,
      winRateSpread,
      totalGmQualityPurchaseEpisodes: rows.reduce((sum, row) => sum + row.gmQualityPurchaseEpisodes, 0),
      avgMilestoneBonusGold: rows.reduce((sum, row) => sum + row.avgMilestoneBonusGold, 0) / Math.max(1, rows.length),
      leaders: leaderReport,
    },
  };
}

async function runEvaluation(
  opts: CliOptions,
  weights: PolicyWeights,
  seedBase: number,
  episodesPerLeader: number,
  baselineRows: LeaderSummaryRow[],
  targets: TuneTargets,
  outDir?: string,
): Promise<EvaluationResult> {
  const policy = createHeuristicPolicy(opts.policyId, { weights });
  const allMetrics: EpisodeMetrics[] = [];
  let globalEpisodeCounter = 0;

  if (outDir) {
    await ensureDir(outDir);
    await ensureDir(path.join(outDir, "raw"));
  }

  for (const leaderId of opts.leaders) {
    for (let episodeIndex = 0; episodeIndex < episodesPerLeader; episodeIndex += 1) {
      const seed = seedBase + globalEpisodeCounter;
      const result = runEpisode({
        leaderId,
        episodeIndex,
        seed,
        policy,
        maxSteps: opts.maxSteps,
        targetWave: opts.targetWave,
        interBattleHealRatio: opts.interBattleHealRatio,
      });
      allMetrics.push(result.metrics);
      if (outDir) {
        const rawPath = path.join(outDir, "raw", leaderId, `episode_${String(episodeIndex + 1).padStart(4, "0")}.jsonl`);
        await writeEpisodeJsonl(rawPath, result.records);
      }
      globalEpisodeCounter += 1;
    }
  }

  const leaderRows = aggregateByLeader(allMetrics).map((row) => ({
    ...row,
    policyId: policy.id,
    policyProfile: getPolicyProfileSnapshot(opts.policyId, row.leaderId),
  }));
  const { score, reward, penalty, report } = computeScore(leaderRows, baselineRows, targets);

  if (outDir) {
    await writeSummaryCsv(path.join(outDir, "summary.csv"), leaderRows);
    await writeSummaryJson(path.join(outDir, "summary.json"), leaderRows, allMetrics);
    await fs.writeFile(path.join(outDir, "policy_weights.json"), `${JSON.stringify(weights, null, 2)}\n`, "utf8");
  }

  return { leaderRows, episodeMetrics: allMetrics, score, reward, penalty, report };
}

function sampleDistinctPaths(random: () => number, paths: string[], count: number): string[] {
  const pool = [...paths];
  const out: string[] = [];
  while (pool.length > 0 && out.length < count) {
    const index = Math.floor(random() * pool.length);
    out.push(pool[index] ?? "");
    pool.splice(index, 1);
  }
  return out.filter(Boolean);
}

function mutateWeights(
  seed: number,
  base: PolicyWeights,
  tunablePaths: string[],
  mutationScale: number,
  mutationsPerCandidate: number,
): { weights: PolicyWeights; changedPaths: Array<{ path: string; before: number; after: number }> } {
  const random = mulberry32(seed);
  let next = clonePolicyWeights(base);
  const changedPaths: Array<{ path: string; before: number; after: number }> = [];
  const selectedPaths = sampleDistinctPaths(random, tunablePaths, mutationsPerCandidate);
  for (const pathKey of selectedPaths) {
    const before = getWeightValueByPath(next, pathKey);
    const magnitude = Math.max(0.5, Math.abs(before) * mutationScale);
    const delta = (random() * 2 - 1) * magnitude;
    const after = before + delta;
    next = setWeightValueByPath(next, pathKey, after);
    changedPaths.push({ path: pathKey, before, after: getWeightValueByPath(next, pathKey) });
  }
  return { weights: next, changedPaths };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const baseWeights = await loadWeights(opts.policyWeightsPath);
  const targets = await loadTargets(opts.targetsPath);
  await ensureDir(opts.outDir);

  console.log(`Out dir: ${opts.outDir}`);
  console.log(`Leaders: ${opts.leaders.join(", ")}`);
  console.log(`Train episodes/leader: ${opts.trainEpisodesPerLeader}`);
  console.log(`Holdout episodes/leader: ${opts.holdoutEpisodesPerLeader}`);
  console.log(`Iterations: ${opts.iterations}`);

  const baselineTrain = await runEvaluation(
    opts,
    baseWeights,
    opts.seedBase,
    opts.trainEpisodesPerLeader,
    [],
    targets,
  );
  const baselineHoldout = await runEvaluation(
    opts,
    baseWeights,
    opts.holdoutSeedBase,
    opts.holdoutEpisodesPerLeader,
    baselineTrain.leaderRows,
    targets,
  );

  let incumbentWeights = clonePolicyWeights(baseWeights);
  let incumbentTrain = baselineTrain;
  let bestWeights = clonePolicyWeights(baseWeights);
  let bestHoldout = baselineHoldout;
  const history: HistoryRow[] = [
    {
      iteration: 0,
      kind: "baseline",
      trainScore: baselineTrain.score,
      holdoutScore: baselineHoldout.score,
      acceptedTrain: true,
      promotedBest: true,
      changedPaths: [],
    },
  ];

  console.log(`Baseline train score: ${baselineTrain.score.toFixed(2)}`);
  console.log(`Baseline holdout score: ${baselineHoldout.score.toFixed(2)}`);

  for (let iteration = 1; iteration <= opts.iterations; iteration += 1) {
    const mutated = mutateWeights(
      opts.seedBase + iteration * 9973,
      incumbentWeights,
      opts.tunablePaths,
      opts.mutationScale,
      opts.mutationsPerCandidate,
    );
    const candidateTrain = await runEvaluation(
      opts,
      mutated.weights,
      opts.seedBase,
      opts.trainEpisodesPerLeader,
      baselineTrain.leaderRows,
      targets,
    );
    const acceptedTrain = candidateTrain.score > incumbentTrain.score;
    let promotedBest = false;
    let holdoutScore: number | undefined;

    if (acceptedTrain) {
      incumbentWeights = mutated.weights;
      incumbentTrain = candidateTrain;
      const candidateHoldout = await runEvaluation(
        opts,
        mutated.weights,
        opts.holdoutSeedBase,
        opts.holdoutEpisodesPerLeader,
        baselineTrain.leaderRows,
        targets,
      );
      holdoutScore = candidateHoldout.score;
      if (candidateHoldout.score > bestHoldout.score) {
        bestWeights = clonePolicyWeights(mutated.weights);
        bestHoldout = candidateHoldout;
        promotedBest = true;
      }
    }

    history.push({
      iteration,
      kind: "candidate",
      trainScore: candidateTrain.score,
      holdoutScore,
      acceptedTrain,
      promotedBest,
      changedPaths: mutated.changedPaths,
    });

    console.log(
      `iter ${String(iteration).padStart(2, "0")} train=${candidateTrain.score.toFixed(2)}${typeof holdoutScore === "number" ? ` holdout=${holdoutScore.toFixed(2)}` : ""}${acceptedTrain ? " accepted" : ""}${promotedBest ? " best" : ""}`,
    );
  }

  const baselineTrainOut = path.join(opts.outDir, "baseline-train");
  const baselineHoldoutOut = path.join(opts.outDir, "baseline-holdout");
  const bestTrainOut = path.join(opts.outDir, "best-train");
  const bestHoldoutOut = path.join(opts.outDir, "best-holdout");

  const persistedBaselineTrain = await runEvaluation(
    opts,
    baseWeights,
    opts.seedBase,
    opts.trainEpisodesPerLeader,
    baselineTrain.leaderRows,
    targets,
    baselineTrainOut,
  );
  const persistedBaselineHoldout = await runEvaluation(
    opts,
    baseWeights,
    opts.holdoutSeedBase,
    opts.holdoutEpisodesPerLeader,
    baselineTrain.leaderRows,
    targets,
    baselineHoldoutOut,
  );
  const persistedBestTrain = await runEvaluation(
    opts,
    bestWeights,
    opts.seedBase,
    opts.trainEpisodesPerLeader,
    baselineTrain.leaderRows,
    targets,
    bestTrainOut,
  );
  const persistedBestHoldout = await runEvaluation(
    opts,
    bestWeights,
    opts.holdoutSeedBase,
    opts.holdoutEpisodesPerLeader,
    baselineTrain.leaderRows,
    targets,
    bestHoldoutOut,
  );

  const output = {
    generatedAt: new Date().toISOString(),
    options: opts,
    targets,
    baseline: {
      train: { score: persistedBaselineTrain.score, report: persistedBaselineTrain.report, leaders: persistedBaselineTrain.leaderRows },
      holdout: { score: persistedBaselineHoldout.score, report: persistedBaselineHoldout.report, leaders: persistedBaselineHoldout.leaderRows },
    },
    best: {
      train: { score: persistedBestTrain.score, report: persistedBestTrain.report, leaders: persistedBestTrain.leaderRows },
      holdout: { score: persistedBestHoldout.score, report: persistedBestHoldout.report, leaders: persistedBestHoldout.leaderRows },
      weights: bestWeights,
    },
    history,
  };

  await fs.writeFile(path.join(opts.outDir, "best_policy_weights.json"), `${JSON.stringify(bestWeights, null, 2)}\n`, "utf8");
  await fs.writeFile(path.join(opts.outDir, "all_summary.json"), `${JSON.stringify(output, null, 2)}\n`, "utf8");

  console.log(`Best holdout score: ${persistedBestHoldout.score.toFixed(2)}`);
  console.log(`best_policy_weights.json: ${path.join(opts.outDir, "best_policy_weights.json")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
