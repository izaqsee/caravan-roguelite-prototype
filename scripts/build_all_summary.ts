import fs from "node:fs/promises";
import path from "node:path";

type JsonObject = Record<string, unknown>;

interface LeaderSummary extends JsonObject {
  [key: string]: unknown;
}

interface SummaryFile {
  leaders: LeaderSummary[];
}

interface CliOptions {
  baseDir: string;
  policies: string[];
  outPath: string;
}

const DEFAULT_POLICIES = ["advanced", "expert-chaingrow-stable"];

function parseArgs(argv: string[]): CliOptions {
  let baseDir = "";
  let policies = [...DEFAULT_POLICIES];
  let outPath = "";
  const args = [...argv];
  while (args.length > 0) {
    const token = args.shift();
    if (!token) break;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = args.shift() ?? "";
    switch (key) {
      case "base":
        baseDir = value;
        break;
      case "policies":
        policies = value
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean);
        break;
      case "out":
        outPath = value;
        break;
      default:
        console.warn(`Unknown arg: --${key}`);
        break;
    }
  }
  if (!baseDir) {
    throw new Error("Missing required --base <outputs/sim/...>");
  }
  if (policies.length < 2) {
    throw new Error("Need at least 2 policies (use --policies a,b)");
  }
  const resolvedOutPath = outPath || path.join(baseDir, "all_summary.json");
  return { baseDir, policies, outPath: resolvedOutPath };
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return 0;
}

function pickMetric(row: LeaderSummary, keys: string[]): number {
  for (const key of keys) {
    const value = toNumber(row[key]);
    if (Number.isFinite(value) && value !== 0) {
      return value;
    }
  }
  return toNumber(row[keys[0] ?? ""]);
}

function formatJstDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} JST`;
}

async function readLeaderSummary(baseDir: string, policy: string): Promise<LeaderSummary> {
  const filePath = path.join(baseDir, policy, "summary.json");
  const raw = await fs.readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as SummaryFile;
  const leader = parsed.leaders?.[0];
  if (!leader) {
    throw new Error(`No leaders[0] in ${filePath}`);
  }
  return leader;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const conditions: Record<string, Record<string, number>> = {};

  const metricCandidates: Array<{ name: string; keys: string[] }> = [
    { name: "winRate", keys: ["winRate"] },
    { name: "avgWave", keys: ["avgWave"] },
    { name: "p90Wave", keys: ["p90Wave"] },
    { name: "maxWave", keys: ["maxWave"] },
    { name: "avgChainLen2Count", keys: ["avgChainLen2Count", "avgChainLen2"] },
    { name: "avgChainLen3Count", keys: ["avgChainLen3Count", "avgChainLen3"] },
    { name: "avgChainLen4Count", keys: ["avgChainLen4Count", "avgChainLen4"] },
    { name: "avgBurstDamageFromChains", keys: ["avgBurstDamageFromChains"] },
    { name: "p90BurstDamageFromChains", keys: ["p90BurstDamageFromChains"] },
    { name: "avgChainProcCountTier2", keys: ["avgChainProcCountTier2"] },
    { name: "avgChainProcCountTier3", keys: ["avgChainProcCountTier3"] },
    { name: "avgChainProcCountUltimate", keys: ["avgChainProcCountUltimate"] },
    { name: "avgBurstDamageFromChainsTier2", keys: ["avgBurstDamageFromChainsTier2"] },
    { name: "avgBurstDamageFromChainsTier3", keys: ["avgBurstDamageFromChainsTier3"] },
    { name: "avgBurstDamageFromChainsUltimate", keys: ["avgBurstDamageFromChainsUltimate"] },
    { name: "avgOpportunityTier2", keys: ["avgOpportunityTier2"] },
    { name: "avgOpportunityTier3", keys: ["avgOpportunityTier3"] },
    { name: "avgOpportunityUltimate", keys: ["avgOpportunityUltimate"] },
    { name: "avgOpportunityUltimateAvailable", keys: ["avgOpportunityUltimateAvailable"] },
    { name: "avgRealizedRateTier2", keys: ["avgRealizedRateTier2"] },
    { name: "avgRealizedRateTier3", keys: ["avgRealizedRateTier3"] },
    { name: "avgRealizedRateUltimate", keys: ["avgRealizedRateUltimate"] },
    { name: "avgChainTierScore", keys: ["avgChainTierScore"] },
    { name: "avgChainRankScore", keys: ["avgChainRankScore"] },
    { name: "avgSumRankUsedTotal", keys: ["avgSumRankUsedTotal"] },
    { name: "avgWastedRankAtTier3", keys: ["avgWastedRankAtTier3"] },
    { name: "avgWastedRankShare", keys: ["avgWastedRankShare"] },
    { name: "avgDamagePerConsumedSlot", keys: ["avgDamagePerConsumedSlot"] },
    { name: "avgRankSumPerConsumedSlot", keys: ["avgRankSumPerConsumedSlot"] },
    { name: "avgFillRatio", keys: ["avgFillRatio"] },
    { name: "avgDeckWaitSteps", keys: ["avgDeckWaitSteps"] },
    { name: "avgGoldEnd", keys: ["avgGoldEnd"] },
    { name: "avgShopRerollCount", keys: ["avgShopRerollCount"] },
    { name: "avgGoldSpentOnReroll", keys: ["avgGoldSpentOnReroll"] },
    { name: "avgShopBuyCount", keys: ["avgShopBuyCount"] },
    { name: "avgGoldSpentOnBuy", keys: ["avgGoldSpentOnBuy"] },
    { name: "avgCaptureAttemptCount", keys: ["avgCaptureAttemptCount"] },
    { name: "avgCaptureSuccessCount", keys: ["avgCaptureSuccessCount"] },
    { name: "avgGoldSpentOnCapture", keys: ["avgGoldSpentOnCapture"] },
    { name: "avgShopCapUpgradeCount", keys: ["avgShopCapUpgradeCount"] },
    { name: "avgGoldSpentOnCapUpgrade", keys: ["avgGoldSpentOnCapUpgrade"] },
    { name: "avgActionPlayCount", keys: ["avgActionPlayCount"] },
    { name: "avgActionWaitCount", keys: ["avgActionWaitCount"] },
    { name: "avgActionEquipCount", keys: ["avgActionEquipCount"] },
    { name: "avgActionBuyCount", keys: ["avgActionBuyCount"] },
    { name: "avgActionSellCount", keys: ["avgActionSellCount"] },
    { name: "avgActionSellDismissCount", keys: ["avgActionSellDismissCount"] },
    { name: "avgActionSellShopCount", keys: ["avgActionSellShopCount"] },
    { name: "avgActionSellOtherCount", keys: ["avgActionSellOtherCount"] },
    { name: "avgActionPlayRatio", keys: ["avgActionPlayRatio"] },
    { name: "avgActionWaitRatio", keys: ["avgActionWaitRatio"] },
    { name: "avgActionEquipRatio", keys: ["avgActionEquipRatio"] },
    { name: "avgActionBuyRatio", keys: ["avgActionBuyRatio"] },
    { name: "avgActionSellRatio", keys: ["avgActionSellRatio"] },
    { name: "avgPolicyNumCandidatesAvg", keys: ["avgPolicyNumCandidatesAvg"] },
    { name: "avgPolicyNumCandidatesP50", keys: ["avgPolicyNumCandidatesP50"] },
    { name: "avgPolicyNumCandidatesP90", keys: ["avgPolicyNumCandidatesP90"] },
    { name: "avgPolicyEmptySlotsAvg", keys: ["avgPolicyEmptySlotsAvg"] },
    { name: "avgSameIdAdjOpportunityCount", keys: ["avgSameIdAdjOpportunityCount"] },
    { name: "avgSameIdAdjRealizedCount", keys: ["avgSameIdAdjRealizedCount"] },
    { name: "avgSameIdAdjRealizedRate", keys: ["avgSameIdAdjRealizedRate"] },
  ];

  for (const policy of opts.policies) {
    const leader = await readLeaderSummary(opts.baseDir, policy);
    const row: Record<string, number> = {};
    for (const metric of metricCandidates) {
      row[metric.name] = pickMetric(leader, metric.keys);
    }
    row.avgChain2PlusCount = row.avgChainLen2Count + row.avgChainLen3Count + row.avgChainLen4Count;
    row.avgWeightedChainScore = row.avgChainLen2Count * 2 + row.avgChainLen3Count * 3 + row.avgChainLen4Count * 4;
    conditions[policy] = row;
  }

  const basePolicy = opts.policies[0];
  const base = conditions[basePolicy];
  if (!base) {
    throw new Error(`Missing base policy in conditions: ${basePolicy}`);
  }

  const metricNames = Object.keys(base);
  const targetPolicies = opts.policies.slice(1);
  const deltaByPolicy: Record<string, Record<string, number>> = {};
  const objectiveByPolicy: Record<
    string,
    {
      objectiveMetricMode: string;
      targetChain2PlusGteBase: boolean;
      targetWeightedChainsGteBase: boolean;
      targetBurstGteBase: boolean;
    }
  > = {};

  for (const targetPolicy of targetPolicies) {
    const target = conditions[targetPolicy];
    if (!target) {
      throw new Error(`Missing target policy in conditions: ${targetPolicy}`);
    }
    const delta: Record<string, number> = {};
    for (const metricName of metricNames) {
      delta[metricName] = toNumber(target[metricName]) - toNumber(base[metricName]);
    }
    deltaByPolicy[targetPolicy] = delta;
    objectiveByPolicy[targetPolicy] = {
      objectiveMetricMode: "chain2plus_or_weightedChains",
      targetChain2PlusGteBase: target.avgChain2PlusCount >= base.avgChain2PlusCount,
      targetWeightedChainsGteBase: target.avgWeightedChainScore >= base.avgWeightedChainScore,
      targetBurstGteBase: target.avgBurstDamageFromChains >= base.avgBurstDamageFromChains,
    };
  }

  // Backward-compatible aliases when exactly one target policy is specified.
  const singleTargetPolicy = targetPolicies.length === 1 ? targetPolicies[0] : null;
  const deltaTargetMinusBase = singleTargetPolicy ? deltaByPolicy[singleTargetPolicy] : undefined;
  const objective =
    singleTargetPolicy && objectiveByPolicy[singleTargetPolicy]
      ? {
          basePolicy,
          targetPolicy: singleTargetPolicy,
          ...objectiveByPolicy[singleTargetPolicy],
        }
      : undefined;

  const output = {
    generatedAt: formatJstDateTime(new Date()),
    baseDir: opts.baseDir,
    basePolicy,
    policies: opts.policies,
    metrics: metricNames,
    conditions,
    deltaByPolicy,
    objectiveByPolicy,
    ...(deltaTargetMinusBase ? { deltaTargetMinusBase } : {}),
    ...(objective ? { objective } : {}),
  };

  await fs.writeFile(opts.outPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Wrote ${opts.outPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
