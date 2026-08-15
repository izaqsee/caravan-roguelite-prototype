import path from "node:path";
import fs from "node:fs/promises";

import { LEADER_DEFS } from "../src/engine/content/leaders";
import type { EnemyTargetingMode, LeaderPassive } from "../src/engine/types";
import { aggregateByLeader, ensureDir, formatJstStampForDir, writeEpisodeJsonl, writeSummaryCsv, writeSummaryJson } from "../src/sim/logger";
import { runEpisode } from "../src/sim/runner";
import { DEFAULT_POLICY_WEIGHTS, mergePolicyWeights, type PolicyWeights } from "../src/sim/policy_weights";
import type { SimPolicy } from "../src/sim/types";
import type { EpisodeMetrics } from "../src/sim/types";

type TamerVariant = "base" | "A" | "B" | "B1" | "B2" | "B2plus";

interface CliOptions {
  episodesPerLeader: number;
  leaders: string[];
  seedBase: number;
  outDir: string;
  policyId: string;
  policyWeightsPath: string | null;
  maxSteps: number;
  targetWave: number;
  enemyTargetingMode: EnemyTargetingMode;
  enemyTargetingHpRatioK: number;
  enemyTargetingAlpha: number;
  enemyTargetRepeatPenalty: number;
  enemyTargetLockTicks: number;
  enemyWaveBudgetMultiplier: number;
  interBattleHealRatio?: number;
  tamerVariant: TamerVariant;
  legacy: boolean;
}

interface PolicyModule {
  SUPPORTED_POLICY_IDS: readonly string[];
  createHeuristicPolicy: (policyId: string, options?: { weights?: PolicyWeights }) => SimPolicy;
  getPolicyProfileSnapshot: (policyId: string, leaderId?: string) => {
    id: string;
    strategyMode: "none" | "longTerm";
    tacticMode: "none" | "simple" | "full";
    localSearchMode: "simple" | "coarse" | "full";
    strategyCommit: number;
    replanIntervalWaves: number;
    shopOfferBeam: number;
    equipCardBeam: number;
    equipSlotBeam: number;
    stratBonusFactor: number;
    tacticGranularity: "coarse" | "standard" | "fine";
    executionNoise: number;
  };
}

function upsertPassive(passives: LeaderPassive[], type: LeaderPassive["type"], value: number): void {
  const existing = passives.find((passive) => passive.type === type);
  if (existing) {
    existing.value = value;
    return;
  }
  passives.push({ type, value });
}

function applyTamerVariant(variant: TamerVariant): void {
  const quartermaster = LEADER_DEFS.quartermaster;
  if (!quartermaster) {
    return;
  }

  if (variant === "base") {
    // Keep the repository default passives as-is.
    return;
  }

  const passives = quartermaster.passives.filter(
    (passive) =>
      passive.type !== "ATT_WEIGHT_FILL_BONUS_MAX" &&
      passive.type !== "ATT_WEIGHT_FILL_BONUS_START_RATIO" &&
      passive.type !== "SHOP_ATT_PRICE_DISCOUNT_RATE" &&
      passive.type !== "SHOP_ATT_PRICE_DISCOUNT_MAX" &&
      passive.type !== "SHOP_ATT_PRICE_DISCOUNT_MIN_PRICE" &&
      passive.type !== "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER" &&
      passive.type !== "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD" &&
      passive.type !== "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH" &&
      passive.type !== "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH",
  );

  switch (variant) {
    case "A":
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_MAX", 0.12);
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_START_RATIO", 0.6);
      break;
    case "B":
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_MAX", 0.08);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_RATE", 0.35);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MAX", 6);
      break;
    case "B1":
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_MAX", 0.08);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_RATE", 0.35);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MAX", 8);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MIN_PRICE", 12);
      break;
    case "B2":
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_MAX", 0.08);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_RATE", 0.35);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MAX", 6);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER", 0.06);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD", 0.6);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH", 0.12);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH", 0.77);
      break;
    case "B2plus":
      upsertPassive(passives, "ATT_WEIGHT_FILL_BONUS_MAX", 0.08);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_RATE", 0.35);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MAX", 8);
      upsertPassive(passives, "SHOP_ATT_PRICE_DISCOUNT_MIN_PRICE", 12);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER", 0.06);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD", 0.6);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH", 0.12);
      upsertPassive(passives, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH", 0.77);
      break;
    default:
      break;
  }

  quartermaster.passives = passives;
}

function parseArgs(argv: string[]): CliOptions {
  const defaults: CliOptions = {
    episodesPerLeader: 100,
    leaders: ["wayfinder"],
    seedBase: 12345,
    outDir: path.join("outputs", "sim", formatJstStampForDir()),
    policyId: "advanced",
    policyWeightsPath: null,
    maxSteps: 200_000,
    targetWave: 10,
    enemyTargetingMode: "mixed",
    enemyTargetingHpRatioK: 2.0,
    enemyTargetingAlpha: 0.7,
    enemyTargetRepeatPenalty: 0.4,
    enemyTargetLockTicks: 0,
    enemyWaveBudgetMultiplier: 0.7,
    interBattleHealRatio: undefined,
    tamerVariant: "base",
    legacy: false,
  };

  const args = [...argv];
  while (args.length > 0) {
    const token = args.shift();
    if (!token) break;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    if (key === "legacy") {
      defaults.legacy = true;
      continue;
    }
    const value = args.shift();
    switch (key) {
      case "episodesPerLeader":
        defaults.episodesPerLeader = Math.max(1, Number(value ?? defaults.episodesPerLeader));
        break;
      case "leaders":
        if ((value ?? "") === "all") {
          defaults.leaders = Object.keys(LEADER_DEFS);
        } else if (value) {
          defaults.leaders = value.split(",").map((s) => s.trim()).filter(Boolean);
        }
        break;
      case "seedBase":
        defaults.seedBase = Number(value ?? defaults.seedBase);
        break;
      case "out":
        if (value) defaults.outDir = value;
        break;
      case "policy":
        if (value) defaults.policyId = value;
        break;
      case "policyWeights":
        defaults.policyWeightsPath = value || null;
        break;
      case "maxSteps":
        defaults.maxSteps = Math.max(1, Number(value ?? defaults.maxSteps));
        break;
      case "targetWave":
        defaults.targetWave = Math.max(1, Number(value ?? defaults.targetWave));
        break;
      case "enemyTargeting":
        if (value === "minHpRatio" || value === "weightedHpRatio" || value === "uniform" || value === "mixed") {
          defaults.enemyTargetingMode = value;
        } else {
          throw new Error(`Invalid --enemyTargeting: ${value}`);
        }
        break;
      case "enemyTargetK":
        defaults.enemyTargetingHpRatioK = Number(value ?? defaults.enemyTargetingHpRatioK);
        break;
      case "enemyTargetAlpha":
        defaults.enemyTargetingAlpha = Number(value ?? defaults.enemyTargetingAlpha);
        break;
      case "enemyTargetRepeatPenalty":
        defaults.enemyTargetRepeatPenalty = Number(value ?? defaults.enemyTargetRepeatPenalty);
        break;
      case "enemyTargetLockTicks":
        defaults.enemyTargetLockTicks = Math.max(0, Math.floor(Number(value ?? defaults.enemyTargetLockTicks)));
        break;
      case "enemyBudgetMul":
        defaults.enemyWaveBudgetMultiplier = Number(value ?? defaults.enemyWaveBudgetMultiplier);
        break;
      case "interBattleHealRatio":
        defaults.interBattleHealRatio = Number(value ?? defaults.interBattleHealRatio);
        break;
      case "tamerVariant":
        if (value === "base" || value === "A" || value === "B" || value === "B1" || value === "B2" || value === "B2plus") {
          defaults.tamerVariant = value;
        } else {
          throw new Error(`Invalid --tamerVariant: ${value} (use base|A|B|B1|B2|B2plus)`);
        }
        break;
      default:
        console.warn(`Unknown arg: --${key}`);
        if (value && !value.startsWith("--")) {
          // already consumed as unknown value
        } else if (value?.startsWith("--")) {
          args.unshift(value);
        }
        break;
    }
  }

  const validLeaders = defaults.leaders.filter((id) => !!LEADER_DEFS[id as keyof typeof LEADER_DEFS]);
  if (validLeaders.length === 0) {
    throw new Error("No valid leaders selected");
  }
  defaults.leaders = validLeaders;
  return defaults;
}

async function loadPolicyModule(legacy: boolean): Promise<PolicyModule> {
  const loadedModule = legacy ? await import("../src/sim/policy_legacy") : await import("../src/sim/policy");
  return loadedModule as unknown as PolicyModule;
}

async function loadPolicyWeights(pathOrNull: string | null): Promise<PolicyWeights | undefined> {
  if (!pathOrNull) {
    return undefined;
  }
  const raw = await fs.readFile(pathOrNull, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  return mergePolicyWeights(DEFAULT_POLICY_WEIGHTS, parsed);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const policyModule = await loadPolicyModule(opts.legacy);
  const policyWeights = await loadPolicyWeights(opts.policyWeightsPath);
  if (!policyModule.SUPPORTED_POLICY_IDS.includes(opts.policyId)) {
    throw new Error(`Unsupported policy: ${opts.policyId} (use: ${policyModule.SUPPORTED_POLICY_IDS.join("|")})`);
  }
  applyTamerVariant(opts.tamerVariant);

  const policy = policyModule.createHeuristicPolicy(opts.policyId, policyWeights ? { weights: policyWeights } : undefined);
  const allMetrics: EpisodeMetrics[] = [];

  await ensureDir(opts.outDir);
  await ensureDir(path.join(opts.outDir, "raw"));

  console.log(`Sim output dir: ${opts.outDir}`);
  console.log(`Leaders: ${opts.leaders.join(", ")}`);
  console.log(`Episodes per leader: ${opts.episodesPerLeader}`);
  console.log(`Policy: ${policy.id}`);
  if (opts.policyWeightsPath) {
    console.log(`Policy weights: ${opts.policyWeightsPath}`);
  }
  console.log(`Policy module: ${opts.legacy ? "legacy" : "v2"}`);
  console.log(`Tamer variant: ${opts.tamerVariant}`);
  console.log(
    `Enemy targeting: ${opts.enemyTargetingMode} (k=${opts.enemyTargetingHpRatioK}, alpha=${opts.enemyTargetingAlpha}, repeatPenalty=${opts.enemyTargetRepeatPenalty}, lockTicks=${opts.enemyTargetLockTicks})`,
  );
  console.log(`Enemy budget multiplier: ${opts.enemyWaveBudgetMultiplier}`);
  if (typeof opts.interBattleHealRatio === "number") {
    console.log(`Inter-battle heal ratio override: ${opts.interBattleHealRatio}`);
  }

  let globalEpisodeCounter = 0;
  for (const leaderId of opts.leaders) {
    console.log(`\n[leader] ${leaderId}`);
    for (let i = 0; i < opts.episodesPerLeader; i += 1) {
      const seed = opts.seedBase + globalEpisodeCounter;
      const result = runEpisode({
        leaderId,
        episodeIndex: i,
        seed,
        policy,
        maxSteps: opts.maxSteps,
        targetWave: opts.targetWave,
        enemyTargetingMode: opts.enemyTargetingMode,
        enemyTargetingHpRatioK: opts.enemyTargetingHpRatioK,
        enemyTargetingAlpha: opts.enemyTargetingAlpha,
        enemyTargetRepeatPenalty: opts.enemyTargetRepeatPenalty,
        enemyTargetLockTicks: opts.enemyTargetLockTicks,
        enemyWaveBudgetMultiplier: opts.enemyWaveBudgetMultiplier,
        interBattleHealRatio: opts.interBattleHealRatio,
      });
      allMetrics.push(result.metrics);

      const rawPath = path.join(opts.outDir, "raw", leaderId, `episode_${String(i + 1).padStart(4, "0")}.jsonl`);
      await writeEpisodeJsonl(rawPath, result.records);
      console.log(
        `  ep ${String(i + 1).padStart(3, "0")} seed=${seed} wave=${result.metrics.reachedWave} cleared=${result.metrics.clearedWave} gold=${result.metrics.endGold} ${result.metrics.aborted ? `ABORT(${result.metrics.abortReason})` : result.metrics.win ? "WIN" : "END"}`,
      );
      globalEpisodeCounter += 1;
    }
  }

  const leaderRows = aggregateByLeader(allMetrics).map((row) => ({
    ...row,
    policyId: policy.id,
    policyProfile: policyModule.getPolicyProfileSnapshot(opts.policyId, row.leaderId),
  }));
  await writeSummaryCsv(path.join(opts.outDir, "summary.csv"), leaderRows);
  await writeSummaryJson(path.join(opts.outDir, "summary.json"), leaderRows, allMetrics);

  console.log("\nSummary preview:");
  for (const row of leaderRows) {
    console.log(
      `  ${row.leaderId}: win=${(row.winRate * 100).toFixed(1)}% wave=${row.avgWave.toFixed(2)} gmQuality=${row.avgShopGmQualityUpgradeCount.toFixed(2)} finalQ=${row.avgFinalRosterQualitySum.toFixed(2)} milestoneG=${row.avgMilestoneBonusGold.toFixed(2)}`,
    );
  }
  console.log("\nDone.");
  console.log(`summary.csv: ${path.join(opts.outDir, "summary.csv")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
