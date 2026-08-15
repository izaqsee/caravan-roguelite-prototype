import { promises as fs } from "node:fs";
import path from "node:path";

import type { EpisodeMetrics, SimEventRecord } from "./types";

function csvEscape(value: string | number | boolean | null): string {
  if (value === null) return "";
  const s = String(value);
  if (/[",\n]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

export function formatJstStampForDir(date = new Date()): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mi = String(jst.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}${mm}${dd}_${hh}${mi}`;
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

export async function writeEpisodeJsonl(filePath: string, records: SimEventRecord[]): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const lines = records.map((r) => JSON.stringify(r));
  await fs.writeFile(filePath, lines.join("\n") + (lines.length > 0 ? "\n" : ""), "utf8");
}

export interface LeaderSummaryRow {
  leaderId: string;
  enemyTargetingMode: string;
  interBattleHealRatio: number;
  episodes: number;
  winRate: number;
  avgWave: number;
  p90Wave: number;
  maxWave: number;
  avgGoldEnd: number;
  avgDeadGmCount: number;
  avgInventoryCount: number;
  avgCarriageCount: number;
  abortRate: number;
  abortEpisodes: number;
  duplicateRosterEpisodes: number;
  avgFocusDamageShareMax: number;
  avgFocusHitsShareMax: number;
  avgFirstDeathTick: number | null;
  avgOverkillDamagePerWave: number;
  avgOverkillDamagePerEpisode: number;
  avgEnemyCountStart: number;
  avgInterBattleHealAppliedTotal: number;
  avgShopRerollCount: number;
  avgShopBuyCount: number;
  avgGoldSpentOnReroll: number;
  avgGoldSpentOnBuy: number;
  avgCaptureAttemptCount: number;
  avgCaptureSuccessCount: number;
  avgGoldSpentOnCapture: number;
  avgFixerBuyCount: number;
  avgTrapperBuyCount: number;
  fixerBuyEpisodes: number;
  trapperBuyEpisodes: number;
  trickShellBuyEpisodes: number;
  avgShopCapUpgradeCount: number;
  avgGoldSpentOnCapUpgrade: number;
  avgCapUpgradeLevelEnd: number;
  avgShopSlotUpgradeCount: number;
  avgGoldSpentOnSlotUpgrade: number;
  avgSlotUpgradeLevelEnd: number;
  avgShopRerollCostUpgradeCount: number;
  avgGoldSpentOnRerollCostUpgrade: number;
  avgRerollCostUpgradeLevelEnd: number;
  avgShopHealUpgradeCount: number;
  avgGoldSpentOnHealUpgrade: number;
  avgHealUpgradeLevelEnd: number;
  avgShopGmQualityUpgradeCount: number;
  avgGoldSpentOnGmQuality: number;
  gmQualityPurchaseEpisodes: number;
  avgWaveRewardGold: number;
  avgMilestoneBonusGold: number;
  avgFinalRosterQualitySum: number;
  avgFinalRosterQuality: number;
  avgMaxFinalQualityLevel: number;
  avgAttCardCountEnd: number;
  avgAttSameIdRunMax: number;
  avgAttTailBuffAppliedCount: number;
  avgAttTailBuffMult: number;
  avgChainLen2Count: number;
  avgChainLen3Count: number;
  avgChainLen4Count: number;
  avgBurstDamageFromChains: number;
  p90BurstDamageFromChains: number;
  avgChainProcCountTotal: number;
  avgChainProcCountTier2: number;
  avgChainProcCountTier3: number;
  avgChainProcCountUltimate: number;
  avgOpportunityTier2: number;
  avgOpportunityTier3: number;
  avgOpportunityUltimate: number;
  avgOpportunityUltimateAvailable: number;
  avgRealizedTier2: number;
  avgRealizedTier3: number;
  avgRealizedUltimate: number;
  avgRealizedRateTier2: number;
  avgRealizedRateTier3: number;
  avgRealizedRateUltimate: number;
  avgUltimateReadyButNotTriggered: number;
  avgUltimateCDBlockedCount: number;
  avgUltimateUtilization: number;
  avgBurstDamageFromChainsTier2: number;
  avgBurstDamageFromChainsTier3: number;
  avgBurstDamageFromChainsUltimate: number;
  avgChainTierScore: number;
  avgChainRankScore: number;
  avgSumRankUsedTotal: number;
  avgWastedRankAtTier3: number;
  avgWastedRankAtTier3PerProc: number;
  avgWastedRankShare: number;
  avgConsumedSlotsByChainsTotal: number;
  avgConsumedSlotsByChainsTier2: number;
  avgConsumedSlotsByChainsTier3: number;
  avgConsumedSlotsByChainsUltimate: number;
  avgDamagePerConsumedSlot: number;
  avgRankSumPerConsumedSlot: number;
  avgSumRankOnProcTier2Mean: number;
  avgSumRankOnProcTier2P90: number;
  avgSumRankOnProcTier2Max: number;
  avgSumRankOnProcTier3Mean: number;
  avgSumRankOnProcTier3P90: number;
  avgSumRankOnProcTier3Max: number;
  avgGmDefensiveCasts: number;
  avgDeckWaitSteps: number;
  avgFillRatioByEffectiveCap: number;
  avgFillRatio: number;
  fillRatioGE077Rate: number;
  fillRatioGE080Rate: number;
  avgGmMpSpentTotal: number;
  avgEnemyMpSpentTotal: number;
  avgGmSpellCastOffensive: number;
  avgGmSpellCastOffensiveAoe: number;
  avgGmSpellCastHeal: number;
  avgGmSpellCastBuff: number;
  avgFixerPlayCount: number;
  avgTrapperPlayCount: number;
  fixerPlayEpisodes: number;
  trapperPlayEpisodes: number;
  trickShellPlayEpisodes: number;
  avgEnemyAoeCastCount: number;
  avgEnemyDebuffAtkAppliedCount: number;
  avgEnemyDebuffDefAppliedCount: number;
  avgActionPlayCount: number;
  avgActionWaitCount: number;
  avgActionEquipCount: number;
  avgActionBuyCount: number;
  avgActionSellCount: number;
  avgActionSellDismissCount: number;
  avgActionSellShopCount: number;
  avgActionSellOtherCount: number;
  avgActionPlayRatio: number;
  avgActionWaitRatio: number;
  avgActionEquipRatio: number;
  avgActionBuyRatio: number;
  avgActionSellRatio: number;
  avgPolicyNumCandidatesAvg: number;
  avgPolicyNumCandidatesP50: number;
  avgPolicyNumCandidatesP90: number;
  avgPolicyEmptySlotsAvg: number;
  avgSameIdAdjOpportunityCount: number;
  avgSameIdAdjRealizedCount: number;
  avgSameIdAdjRealizedRate: number;
  policyId?: string;
  policyProfile?: {
    id: string;
    strategyMode: "none" | "longTerm";
    tacticMode: "none" | "simple" | "full";
    localSearchMode: "simple" | "coarse" | "full";
    strategyCommit: number;
    replanIntervalWaves: number;
    shopOfferBeam: number;
    equipCardBeam: number;
    equipSlotBeam: number;
    tacticGranularity: "coarse" | "standard" | "fine";
    executionNoise: number;
  };
}

export function aggregateByLeader(metrics: EpisodeMetrics[]): LeaderSummaryRow[] {
  const groups = new Map<string, EpisodeMetrics[]>();
  for (const m of metrics) {
    const key = `${m.leaderId}::${m.enemyTargetingMode}`;
    const arr = groups.get(key) ?? [];
    arr.push(m);
    groups.set(key, arr);
  }

  return [...groups.entries()].map(([groupKey, rows]) => {
    const [leaderId, enemyTargetingMode] = groupKey.split("::");
    const episodes = rows.length || 1;
    const sum = <K extends keyof EpisodeMetrics>(key: K) =>
      rows.reduce((acc, row) => acc + (typeof row[key] === "number" ? (row[key] as number) : 0), 0);
    const avgNullableNumber = (picker: (row: EpisodeMetrics) => number | null): number | null => {
      let sumNullable = 0;
      let countNullable = 0;
      for (const row of rows) {
        const v = picker(row);
        if (typeof v === "number") {
          sumNullable += v;
          countNullable += 1;
        }
      }
      return countNullable > 0 ? sumNullable / countNullable : null;
    };
    const wins = rows.filter((r) => r.win).length;
    const aborts = rows.filter((r) => r.aborted).length;
    const reachedWaves = rows.map((r) => r.reachedWave).sort((a, b) => a - b);
    const p90Index = Math.min(
      Math.max(0, reachedWaves.length - 1),
      Math.max(0, Math.ceil(reachedWaves.length * 0.9) - 1),
    );
    const p90Wave = reachedWaves.length > 0 ? reachedWaves[p90Index] : 0;
    const burstByEpisode = rows.map((r) => r.burstDamageFromChains).sort((a, b) => a - b);
    const p90BurstIndex = Math.min(
      Math.max(0, burstByEpisode.length - 1),
      Math.max(0, Math.ceil(burstByEpisode.length * 0.9) - 1),
    );
    const p90BurstDamageFromChains = burstByEpisode.length > 0 ? burstByEpisode[p90BurstIndex] : 0;
    return {
      leaderId,
      enemyTargetingMode,
      interBattleHealRatio: sum("interBattleHealRatio") / episodes,
      episodes: rows.length,
      winRate: wins / episodes,
      avgWave: sum("reachedWave") / episodes,
      p90Wave,
      maxWave: rows.reduce((max, r) => Math.max(max, r.reachedWave), 0),
      avgGoldEnd: sum("endGold") / episodes,
      avgDeadGmCount: sum("gmDeathEvents") / episodes,
      avgInventoryCount: sum("endInventoryCount") / episodes,
      avgCarriageCount: sum("endCarriageCount") / episodes,
      abortRate: aborts / episodes,
      abortEpisodes: aborts,
      duplicateRosterEpisodes: sum("finalRosterDuplicateEpisode"),
      avgFocusDamageShareMax: sum("avgFocusDamageShareMax") / episodes,
      avgFocusHitsShareMax: sum("avgFocusHitsShareMax") / episodes,
      avgFirstDeathTick: avgNullableNumber((row) => row.avgFirstDeathTick),
      avgOverkillDamagePerWave: sum("avgOverkillDamagePerWave") / episodes,
      avgOverkillDamagePerEpisode: sum("overkillDamagePerEpisode") / episodes,
      avgEnemyCountStart: sum("avgEnemyCountStart") / episodes,
      avgInterBattleHealAppliedTotal: sum("interBattleHealAppliedTotal") / episodes,
      avgShopRerollCount: sum("shopRerollCount") / episodes,
      avgShopBuyCount: sum("shopBuyCount") / episodes,
      avgGoldSpentOnReroll: sum("goldSpentOnReroll") / episodes,
      avgGoldSpentOnBuy: sum("goldSpentOnBuy") / episodes,
      avgCaptureAttemptCount: sum("captureAttemptCount") / episodes,
      avgCaptureSuccessCount: sum("captureSuccessCount") / episodes,
      avgGoldSpentOnCapture: sum("goldSpentOnCapture") / episodes,
      avgFixerBuyCount: sum("fixerBuyCount") / episodes,
      avgTrapperBuyCount: sum("trapperBuyCount") / episodes,
      fixerBuyEpisodes: sum("fixerBuyEpisode"),
      trapperBuyEpisodes: sum("trapperBuyEpisode"),
      trickShellBuyEpisodes: sum("trickShellBuyEpisode"),
      avgShopCapUpgradeCount: sum("shopCapUpgradeCount") / episodes,
      avgGoldSpentOnCapUpgrade: sum("goldSpentOnCapUpgrade") / episodes,
      avgCapUpgradeLevelEnd: sum("capUpgradeLevelEnd") / episodes,
      avgShopSlotUpgradeCount: sum("shopSlotUpgradeCount") / episodes,
      avgGoldSpentOnSlotUpgrade: sum("goldSpentOnSlotUpgrade") / episodes,
      avgSlotUpgradeLevelEnd: sum("slotUpgradeLevelEnd") / episodes,
      avgShopRerollCostUpgradeCount: sum("shopRerollCostUpgradeCount") / episodes,
      avgGoldSpentOnRerollCostUpgrade: sum("goldSpentOnRerollCostUpgrade") / episodes,
      avgRerollCostUpgradeLevelEnd: sum("rerollCostUpgradeLevelEnd") / episodes,
      avgShopHealUpgradeCount: sum("shopHealUpgradeCount") / episodes,
      avgGoldSpentOnHealUpgrade: sum("goldSpentOnHealUpgrade") / episodes,
      avgHealUpgradeLevelEnd: sum("healUpgradeLevelEnd") / episodes,
      avgShopGmQualityUpgradeCount: sum("shopGmQualityUpgradeCount") / episodes,
      avgGoldSpentOnGmQuality: sum("goldSpentOnGmQuality") / episodes,
      gmQualityPurchaseEpisodes: sum("gmQualityPurchaseEpisode"),
      avgWaveRewardGold: sum("waveRewardGold") / episodes,
      avgMilestoneBonusGold: sum("milestoneBonusGold") / episodes,
      avgFinalRosterQualitySum: sum("finalRosterQualitySum") / episodes,
      avgFinalRosterQuality: sum("avgFinalRosterQuality") / episodes,
      avgMaxFinalQualityLevel: sum("maxFinalQualityLevel") / episodes,
      avgAttCardCountEnd: sum("attCardCountEnd") / episodes,
      avgAttSameIdRunMax: sum("attSameIdRunMax") / episodes,
      avgAttTailBuffAppliedCount: sum("attTailBuffAppliedCount") / episodes,
      avgAttTailBuffMult: sum("attTailBuffMult") / episodes,
      avgChainLen2Count: sum("chainLen2Count") / episodes,
      avgChainLen3Count: sum("chainLen3Count") / episodes,
      avgChainLen4Count: sum("chainLen4Count") / episodes,
      avgBurstDamageFromChains: sum("burstDamageFromChains") / episodes,
      p90BurstDamageFromChains,
      avgChainProcCountTotal: sum("chainProcCountTotal") / episodes,
      avgChainProcCountTier2: sum("chainProcCountTier2") / episodes,
      avgChainProcCountTier3: sum("chainProcCountTier3") / episodes,
      avgChainProcCountUltimate: sum("chainProcCountUltimate") / episodes,
      avgOpportunityTier2: sum("opportunityTier2") / episodes,
      avgOpportunityTier3: sum("opportunityTier3") / episodes,
      avgOpportunityUltimate: sum("opportunityUltimate") / episodes,
      avgOpportunityUltimateAvailable: sum("opportunityUltimateAvailable") / episodes,
      avgRealizedTier2: sum("realizedTier2") / episodes,
      avgRealizedTier3: sum("realizedTier3") / episodes,
      avgRealizedUltimate: sum("realizedUltimate") / episodes,
      avgRealizedRateTier2: sum("realizedRateTier2") / episodes,
      avgRealizedRateTier3: sum("realizedRateTier3") / episodes,
      avgRealizedRateUltimate: sum("realizedRateUltimate") / episodes,
      avgUltimateReadyButNotTriggered: sum("ultimateReadyButNotTriggered") / episodes,
      avgUltimateCDBlockedCount: sum("ultimateCDBlockedCount") / episodes,
      avgUltimateUtilization: sum("ultimateUtilization") / episodes,
      avgBurstDamageFromChainsTier2: sum("burstDamageFromChainsTier2") / episodes,
      avgBurstDamageFromChainsTier3: sum("burstDamageFromChainsTier3") / episodes,
      avgBurstDamageFromChainsUltimate: sum("burstDamageFromChainsUltimate") / episodes,
      avgChainTierScore: sum("chainTierScore") / episodes,
      avgChainRankScore: sum("chainRankScore") / episodes,
      avgSumRankUsedTotal: sum("sumRankUsedTotal") / episodes,
      avgWastedRankAtTier3: sum("wastedRankAtTier3") / episodes,
      avgWastedRankAtTier3PerProc: sum("avgWastedRankAtTier3PerProc") / episodes,
      avgWastedRankShare: sum("wastedRankShare") / episodes,
      avgConsumedSlotsByChainsTotal: sum("consumedSlotsByChainsTotal") / episodes,
      avgConsumedSlotsByChainsTier2: sum("consumedSlotsByChainsTier2") / episodes,
      avgConsumedSlotsByChainsTier3: sum("consumedSlotsByChainsTier3") / episodes,
      avgConsumedSlotsByChainsUltimate: sum("consumedSlotsByChainsUltimate") / episodes,
      avgDamagePerConsumedSlot: sum("damagePerConsumedSlot") / episodes,
      avgRankSumPerConsumedSlot: sum("rankSumPerConsumedSlot") / episodes,
      avgSumRankOnProcTier2Mean: sum("sumRankOnProcTier2Mean") / episodes,
      avgSumRankOnProcTier2P90: sum("sumRankOnProcTier2P90") / episodes,
      avgSumRankOnProcTier2Max: sum("sumRankOnProcTier2Max") / episodes,
      avgSumRankOnProcTier3Mean: sum("sumRankOnProcTier3Mean") / episodes,
      avgSumRankOnProcTier3P90: sum("sumRankOnProcTier3P90") / episodes,
      avgSumRankOnProcTier3Max: sum("sumRankOnProcTier3Max") / episodes,
      avgGmDefensiveCasts: sum("gmDefensiveCasts") / episodes,
      avgDeckWaitSteps: sum("deckWaitSteps") / episodes,
      avgFillRatioByEffectiveCap: sum("fillRatioByEffectiveCap") / episodes,
      avgFillRatio: sum("avgFillRatio") / episodes,
      fillRatioGE077Rate: sum("fillRatioGE077") / episodes,
      fillRatioGE080Rate: sum("fillRatioGE080") / episodes,
      avgGmMpSpentTotal: sum("gmMpSpentTotal") / episodes,
      avgEnemyMpSpentTotal: sum("enemyMpSpentTotal") / episodes,
      avgGmSpellCastOffensive:
        rows.reduce((acc, row) => acc + row.gmSpellCastCountByTag.offensive, 0) / episodes,
      avgGmSpellCastOffensiveAoe:
        rows.reduce((acc, row) => acc + row.gmSpellCastCountByTag.offensive_aoe, 0) / episodes,
      avgGmSpellCastHeal:
        rows.reduce((acc, row) => acc + row.gmSpellCastCountByTag.heal, 0) / episodes,
      avgGmSpellCastBuff:
        rows.reduce((acc, row) => acc + row.gmSpellCastCountByTag.buff, 0) / episodes,
      avgFixerPlayCount: sum("fixerPlayCount") / episodes,
      avgTrapperPlayCount: sum("trapperPlayCount") / episodes,
      fixerPlayEpisodes: sum("fixerPlayEpisode"),
      trapperPlayEpisodes: sum("trapperPlayEpisode"),
      trickShellPlayEpisodes: sum("trickShellPlayEpisode"),
      avgEnemyAoeCastCount: sum("enemyAoeCastCount") / episodes,
      avgEnemyDebuffAtkAppliedCount: sum("enemyDebuffAtkAppliedCount") / episodes,
      avgEnemyDebuffDefAppliedCount: sum("enemyDebuffDefAppliedCount") / episodes,
      avgActionPlayCount: sum("actionPlayCount") / episodes,
      avgActionWaitCount: sum("actionWaitCount") / episodes,
      avgActionEquipCount: sum("actionEquipCount") / episodes,
      avgActionBuyCount: sum("actionBuyCount") / episodes,
      avgActionSellCount: sum("actionSellCount") / episodes,
      avgActionSellDismissCount: sum("actionSellDismissCount") / episodes,
      avgActionSellShopCount: sum("actionSellShopCount") / episodes,
      avgActionSellOtherCount: sum("actionSellOtherCount") / episodes,
      avgActionPlayRatio: sum("actionPlayRatio") / episodes,
      avgActionWaitRatio: sum("actionWaitRatio") / episodes,
      avgActionEquipRatio: sum("actionEquipRatio") / episodes,
      avgActionBuyRatio: sum("actionBuyRatio") / episodes,
      avgActionSellRatio: sum("actionSellRatio") / episodes,
      avgPolicyNumCandidatesAvg: sum("policyNumCandidatesAvg") / episodes,
      avgPolicyNumCandidatesP50: sum("policyNumCandidatesP50") / episodes,
      avgPolicyNumCandidatesP90: sum("policyNumCandidatesP90") / episodes,
      avgPolicyEmptySlotsAvg: sum("policyEmptySlotsAvg") / episodes,
      avgSameIdAdjOpportunityCount: sum("sameIdAdjOpportunityCount") / episodes,
      avgSameIdAdjRealizedCount: sum("sameIdAdjRealizedCount") / episodes,
      avgSameIdAdjRealizedRate: sum("sameIdAdjRealizedRate") / episodes,
    };
  });
}

export async function writeSummaryCsv(filePath: string, rows: LeaderSummaryRow[]): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const header = [
    "leaderId",
    "enemyTargetingMode",
    "interBattleHealRatio",
    "episodes",
    "winRate",
    "avgWave",
    "p90Wave",
    "maxWave",
    "avgGoldEnd",
    "avgDeadGmCount",
    "avgInventoryCount",
    "avgCarriageCount",
    "abortRate",
    "abortEpisodes",
    "duplicateRosterEpisodes",
    "avgFocusDamageShareMax",
    "avgFocusHitsShareMax",
    "avgFirstDeathTick",
    "avgOverkillDamagePerWave",
    "avgOverkillDamagePerEpisode",
    "avgEnemyCountStart",
    "avgInterBattleHealAppliedTotal",
    "avgShopRerollCount",
    "avgShopBuyCount",
    "avgGoldSpentOnReroll",
    "avgGoldSpentOnBuy",
    "avgCaptureAttemptCount",
    "avgCaptureSuccessCount",
    "avgGoldSpentOnCapture",
    "avgFixerBuyCount",
    "avgTrapperBuyCount",
    "fixerBuyEpisodes",
    "trapperBuyEpisodes",
    "trickShellBuyEpisodes",
    "avgShopCapUpgradeCount",
    "avgGoldSpentOnCapUpgrade",
    "avgCapUpgradeLevelEnd",
    "avgShopSlotUpgradeCount",
    "avgGoldSpentOnSlotUpgrade",
    "avgSlotUpgradeLevelEnd",
    "avgShopRerollCostUpgradeCount",
    "avgGoldSpentOnRerollCostUpgrade",
    "avgRerollCostUpgradeLevelEnd",
    "avgShopHealUpgradeCount",
    "avgGoldSpentOnHealUpgrade",
    "avgHealUpgradeLevelEnd",
    "avgShopGmQualityUpgradeCount",
    "avgGoldSpentOnGmQuality",
    "gmQualityPurchaseEpisodes",
    "avgWaveRewardGold",
    "avgMilestoneBonusGold",
    "avgFinalRosterQualitySum",
    "avgFinalRosterQuality",
    "avgMaxFinalQualityLevel",
    "avgAttCardCountEnd",
    "avgAttSameIdRunMax",
    "avgAttTailBuffAppliedCount",
    "avgAttTailBuffMult",
    "avgChainLen2Count",
    "avgChainLen3Count",
    "avgChainLen4Count",
    "avgBurstDamageFromChains",
    "p90BurstDamageFromChains",
    "avgChainProcCountTotal",
    "avgChainProcCountTier2",
    "avgChainProcCountTier3",
    "avgChainProcCountUltimate",
    "avgOpportunityTier2",
    "avgOpportunityTier3",
    "avgOpportunityUltimate",
    "avgOpportunityUltimateAvailable",
    "avgRealizedTier2",
    "avgRealizedTier3",
    "avgRealizedUltimate",
    "avgRealizedRateTier2",
    "avgRealizedRateTier3",
    "avgRealizedRateUltimate",
    "avgUltimateReadyButNotTriggered",
    "avgUltimateCDBlockedCount",
    "avgUltimateUtilization",
    "avgBurstDamageFromChainsTier2",
    "avgBurstDamageFromChainsTier3",
    "avgBurstDamageFromChainsUltimate",
    "avgChainTierScore",
    "avgChainRankScore",
    "avgSumRankUsedTotal",
    "avgWastedRankAtTier3",
    "avgWastedRankAtTier3PerProc",
    "avgWastedRankShare",
    "avgConsumedSlotsByChainsTotal",
    "avgConsumedSlotsByChainsTier2",
    "avgConsumedSlotsByChainsTier3",
    "avgConsumedSlotsByChainsUltimate",
    "avgDamagePerConsumedSlot",
    "avgRankSumPerConsumedSlot",
    "avgSumRankOnProcTier2Mean",
    "avgSumRankOnProcTier2P90",
    "avgSumRankOnProcTier2Max",
    "avgSumRankOnProcTier3Mean",
    "avgSumRankOnProcTier3P90",
    "avgSumRankOnProcTier3Max",
    "avgGmDefensiveCasts",
    "avgDeckWaitSteps",
    "avgFillRatioByEffectiveCap",
    "avgFillRatio",
    "fillRatioGE077Rate",
    "fillRatioGE080Rate",
    "avgGmMpSpentTotal",
    "avgEnemyMpSpentTotal",
    "avgGmSpellCastOffensive",
    "avgGmSpellCastOffensiveAoe",
    "avgGmSpellCastHeal",
    "avgGmSpellCastBuff",
    "avgFixerPlayCount",
    "avgTrapperPlayCount",
    "fixerPlayEpisodes",
    "trapperPlayEpisodes",
    "trickShellPlayEpisodes",
    "avgEnemyAoeCastCount",
    "avgEnemyDebuffAtkAppliedCount",
    "avgEnemyDebuffDefAppliedCount",
    "avgActionPlayCount",
    "avgActionWaitCount",
    "avgActionEquipCount",
    "avgActionBuyCount",
    "avgActionSellCount",
    "avgActionSellDismissCount",
    "avgActionSellShopCount",
    "avgActionSellOtherCount",
    "avgActionPlayRatio",
    "avgActionWaitRatio",
    "avgActionEquipRatio",
    "avgActionBuyRatio",
    "avgActionSellRatio",
    "avgPolicyNumCandidatesAvg",
    "avgPolicyNumCandidatesP50",
    "avgPolicyNumCandidatesP90",
    "avgPolicyEmptySlotsAvg",
    "avgSameIdAdjOpportunityCount",
    "avgSameIdAdjRealizedCount",
    "avgSameIdAdjRealizedRate",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.leaderId,
        row.enemyTargetingMode,
        row.interBattleHealRatio.toFixed(3),
        row.episodes,
        row.winRate.toFixed(4),
        row.avgWave.toFixed(2),
        row.p90Wave.toFixed(2),
        row.maxWave,
        row.avgGoldEnd.toFixed(2),
        row.avgDeadGmCount.toFixed(2),
        row.avgInventoryCount.toFixed(2),
        row.avgCarriageCount.toFixed(2),
        row.abortRate.toFixed(4),
        row.abortEpisodes,
        row.duplicateRosterEpisodes,
        row.avgFocusDamageShareMax.toFixed(4),
        row.avgFocusHitsShareMax.toFixed(4),
        row.avgFirstDeathTick === null ? null : row.avgFirstDeathTick.toFixed(2),
        row.avgOverkillDamagePerWave.toFixed(2),
        row.avgOverkillDamagePerEpisode.toFixed(2),
        row.avgEnemyCountStart.toFixed(2),
        row.avgInterBattleHealAppliedTotal.toFixed(2),
        row.avgShopRerollCount.toFixed(2),
        row.avgShopBuyCount.toFixed(2),
        row.avgGoldSpentOnReroll.toFixed(2),
        row.avgGoldSpentOnBuy.toFixed(2),
        row.avgCaptureAttemptCount.toFixed(2),
        row.avgCaptureSuccessCount.toFixed(2),
        row.avgGoldSpentOnCapture.toFixed(2),
        row.avgFixerBuyCount.toFixed(2),
        row.avgTrapperBuyCount.toFixed(2),
        row.fixerBuyEpisodes,
        row.trapperBuyEpisodes,
        row.trickShellBuyEpisodes,
        row.avgShopCapUpgradeCount.toFixed(2),
        row.avgGoldSpentOnCapUpgrade.toFixed(2),
        row.avgCapUpgradeLevelEnd.toFixed(2),
        row.avgShopSlotUpgradeCount.toFixed(2),
        row.avgGoldSpentOnSlotUpgrade.toFixed(2),
        row.avgSlotUpgradeLevelEnd.toFixed(2),
        row.avgShopRerollCostUpgradeCount.toFixed(2),
        row.avgGoldSpentOnRerollCostUpgrade.toFixed(2),
        row.avgRerollCostUpgradeLevelEnd.toFixed(2),
        row.avgShopHealUpgradeCount.toFixed(2),
        row.avgGoldSpentOnHealUpgrade.toFixed(2),
        row.avgHealUpgradeLevelEnd.toFixed(2),
        row.avgShopGmQualityUpgradeCount.toFixed(2),
        row.avgGoldSpentOnGmQuality.toFixed(2),
        row.gmQualityPurchaseEpisodes,
        row.avgWaveRewardGold.toFixed(2),
        row.avgMilestoneBonusGold.toFixed(2),
        row.avgFinalRosterQualitySum.toFixed(2),
        row.avgFinalRosterQuality.toFixed(4),
        row.avgMaxFinalQualityLevel.toFixed(2),
        row.avgAttCardCountEnd.toFixed(2),
        row.avgAttSameIdRunMax.toFixed(2),
        row.avgAttTailBuffAppliedCount.toFixed(2),
        row.avgAttTailBuffMult.toFixed(4),
        row.avgChainLen2Count.toFixed(2),
        row.avgChainLen3Count.toFixed(2),
        row.avgChainLen4Count.toFixed(2),
        row.avgBurstDamageFromChains.toFixed(2),
        row.p90BurstDamageFromChains.toFixed(2),
        row.avgChainProcCountTotal.toFixed(2),
        row.avgChainProcCountTier2.toFixed(2),
        row.avgChainProcCountTier3.toFixed(2),
        row.avgChainProcCountUltimate.toFixed(2),
        row.avgOpportunityTier2.toFixed(2),
        row.avgOpportunityTier3.toFixed(2),
        row.avgOpportunityUltimate.toFixed(2),
        row.avgOpportunityUltimateAvailable.toFixed(2),
        row.avgRealizedTier2.toFixed(2),
        row.avgRealizedTier3.toFixed(2),
        row.avgRealizedUltimate.toFixed(2),
        row.avgRealizedRateTier2.toFixed(4),
        row.avgRealizedRateTier3.toFixed(4),
        row.avgRealizedRateUltimate.toFixed(4),
        row.avgUltimateReadyButNotTriggered.toFixed(2),
        row.avgUltimateCDBlockedCount.toFixed(2),
        row.avgUltimateUtilization.toFixed(4),
        row.avgBurstDamageFromChainsTier2.toFixed(2),
        row.avgBurstDamageFromChainsTier3.toFixed(2),
        row.avgBurstDamageFromChainsUltimate.toFixed(2),
        row.avgChainTierScore.toFixed(2),
        row.avgChainRankScore.toFixed(2),
        row.avgSumRankUsedTotal.toFixed(2),
        row.avgWastedRankAtTier3.toFixed(2),
        row.avgWastedRankAtTier3PerProc.toFixed(4),
        row.avgWastedRankShare.toFixed(4),
        row.avgConsumedSlotsByChainsTotal.toFixed(2),
        row.avgConsumedSlotsByChainsTier2.toFixed(2),
        row.avgConsumedSlotsByChainsTier3.toFixed(2),
        row.avgConsumedSlotsByChainsUltimate.toFixed(2),
        row.avgDamagePerConsumedSlot.toFixed(4),
        row.avgRankSumPerConsumedSlot.toFixed(4),
        row.avgSumRankOnProcTier2Mean.toFixed(4),
        row.avgSumRankOnProcTier2P90.toFixed(4),
        row.avgSumRankOnProcTier2Max.toFixed(2),
        row.avgSumRankOnProcTier3Mean.toFixed(4),
        row.avgSumRankOnProcTier3P90.toFixed(4),
        row.avgSumRankOnProcTier3Max.toFixed(2),
        row.avgGmDefensiveCasts.toFixed(2),
        row.avgDeckWaitSteps.toFixed(2),
        row.avgFillRatioByEffectiveCap.toFixed(4),
        row.avgFillRatio.toFixed(4),
        row.fillRatioGE077Rate.toFixed(4),
        row.fillRatioGE080Rate.toFixed(4),
        row.avgGmMpSpentTotal.toFixed(2),
        row.avgEnemyMpSpentTotal.toFixed(2),
        row.avgGmSpellCastOffensive.toFixed(2),
        row.avgGmSpellCastOffensiveAoe.toFixed(2),
        row.avgGmSpellCastHeal.toFixed(2),
        row.avgGmSpellCastBuff.toFixed(2),
        row.avgFixerPlayCount.toFixed(2),
        row.avgTrapperPlayCount.toFixed(2),
        row.fixerPlayEpisodes,
        row.trapperPlayEpisodes,
        row.trickShellPlayEpisodes,
        row.avgEnemyAoeCastCount.toFixed(2),
        row.avgEnemyDebuffAtkAppliedCount.toFixed(2),
        row.avgEnemyDebuffDefAppliedCount.toFixed(2),
        row.avgActionPlayCount.toFixed(2),
        row.avgActionWaitCount.toFixed(2),
        row.avgActionEquipCount.toFixed(2),
        row.avgActionBuyCount.toFixed(2),
        row.avgActionSellCount.toFixed(2),
        row.avgActionSellDismissCount.toFixed(2),
        row.avgActionSellShopCount.toFixed(2),
        row.avgActionSellOtherCount.toFixed(2),
        row.avgActionPlayRatio.toFixed(4),
        row.avgActionWaitRatio.toFixed(4),
        row.avgActionEquipRatio.toFixed(4),
        row.avgActionBuyRatio.toFixed(4),
        row.avgActionSellRatio.toFixed(4),
        row.avgPolicyNumCandidatesAvg.toFixed(2),
        row.avgPolicyNumCandidatesP50.toFixed(2),
        row.avgPolicyNumCandidatesP90.toFixed(2),
        row.avgPolicyEmptySlotsAvg.toFixed(2),
        row.avgSameIdAdjOpportunityCount.toFixed(2),
        row.avgSameIdAdjRealizedCount.toFixed(2),
        row.avgSameIdAdjRealizedRate.toFixed(4),
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  await fs.writeFile(filePath, `${lines.join("\n")}\n`, "utf8");
}

export async function writeSummaryJson(filePath: string, rows: LeaderSummaryRow[], metrics: EpisodeMetrics[]): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, JSON.stringify({ leaders: rows, episodes: metrics }, null, 2), "utf8");
}
