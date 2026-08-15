import type { EnemyTargetingMode, EngineAction, EngineEvent, EngineState } from "../engine/types";

export type SimSyntheticAction =
  | { type: "SIM_WATCHDOG"; strategy: "rewardConfirm" | "stepSkip" | "forceNextWave"; reason: "stuck" | "cycle" };

export type SimRecordAction = EngineAction | SimSyntheticAction;

export interface WatchdogEvent {
  type: "WATCHDOG";
  reason: "stuck" | "cycle";
  strategy: "rewardConfirm" | "stepSkip" | "forceNextWave";
  detail?: string;
}

export interface PolicyDecisionDiagnostic {
  stepIndex: number;
  scope: "equip" | "shop";
  selectedActionType: string;
  numCandidates: number;
  emptySlots: number;
  sameIdAdjOpportunityCount: number;
  sameIdAdjRealizedCount: number;
  rejectReason?: string | null;
  rewardStep?: string | null;
  wave?: number;
}

export type SimRecordEvent = EngineEvent | WatchdogEvent;

export interface SimStateDigest {
  phase: EngineState["phase"];
  battleStatus: EngineState["battleStatus"];
  wave: number;
  subBattleIndex: number;
  battlesThisWave: number;
  isBossWave: boolean;
  encounterWaveBudget: number;
  encounterSubBudget: number;
  gold: number;
  gmAliveCount: number;
  gmHpSum: number;
  enemyAliveCount: number;
  enemyHpSum: number;
  inventoryCount: number;
  unequippedCount: number;
  carriageCount: number;
  rewardStep: string | null;
  battleHpStartSum: number | null;
  shopGoldSpentOnCards: number | null;
  shopGoldSpentOnCapUpgrade: number | null;
  shopGoldSpentOnSlotUpgrade: number | null;
  shopGoldSpentOnRerollCostUpgrade: number | null;
  shopGoldSpentOnHealUpgrade: number | null;
  shopGmQualityUpgradeCount: number | null;
  shopGoldSpentOnGmQuality: number | null;
  shopRerollCount: number | null;
  shopUpgradeBoughtThisCamp: boolean | null;
  shopCapUpgradeLevel: number | null;
  shopCapUpgradeNextPrice: number | null;
  shopCapUpgradeBought: boolean | null;
  shopSlotUpgradeLevel: number | null;
  shopSlotUpgradeNextPrice: number | null;
  shopSlotUpgradeBought: boolean | null;
  shopRerollCostUpgradeLevel: number | null;
  shopRerollCostUpgradeNextPrice: number | null;
  shopRerollCostUpgradeBought: boolean | null;
  shopHealUpgradeLevel: number | null;
  shopHealUpgradeNextPrice: number | null;
  shopHealUpgradeBought: boolean | null;
  interBattleHealAppliedTotal: number;
  interBattleHealAppliedThisWave: number;
  interBattleHealAppliedLast: number;
  waveRewardGold: number;
  milestoneBonusGold: number;
}

export interface SimEventRecord {
  episodeId: string;
  leaderId: string;
  seed: number;
  stepIndex: number;
  phase: EngineState["phase"];
  wave: number;
  subBattleIndex: number;
  battlesThisWave: number;
  action: SimRecordAction;
  event: SimRecordEvent;
  stateDigest: SimStateDigest;
}

export interface EpisodeMetrics {
  episodeId: string;
  leaderId: string;
  seed: number;
  enemyTargetingMode: EnemyTargetingMode;
  enemyTargetingHpRatioK: number;
  enemyTargetingAlpha: number;
  enemyTargetRepeatPenalty: number;
  interBattleHealRatio: number;
  steps: number;
  actions: number;
  events: number;
  aborted: boolean;
  abortReason: string | null;
  finalPhase: EngineState["phase"];
  reachedWave: number;
  clearedWave: number;
  win: boolean;
  endGold: number;
  finalRosterDuplicateCount: number;
  finalRosterDuplicateEpisode: number;
  gmDeathEvents: number;
  uniqueGmDeaths: number;
  endInventoryCount: number;
  endCarriageCount: number;
  waveMetricsCount: number;
  avgFocusDamageShareMax: number;
  avgFocusHitsShareMax: number;
  avgFirstDeathTick: number | null;
  avgOverkillDamagePerWave: number;
  overkillDamagePerEpisode: number;
  avgEnemyCountStart: number;
  interBattleHealAppliedTotal: number;
  shopRerollCount: number;
  shopBuyCount: number;
  goldSpentOnReroll: number;
  goldSpentOnBuy: number;
  captureAttemptCount: number;
  captureSuccessCount: number;
  goldSpentOnCapture: number;
  fixerBuyCount: number;
  trapperBuyCount: number;
  fixerBuyEpisode: number;
  trapperBuyEpisode: number;
  trickShellBuyEpisode: number;
  shopCapUpgradeCount: number;
  goldSpentOnCapUpgrade: number;
  capUpgradeLevelEnd: number;
  shopSlotUpgradeCount: number;
  goldSpentOnSlotUpgrade: number;
  slotUpgradeLevelEnd: number;
  shopRerollCostUpgradeCount: number;
  goldSpentOnRerollCostUpgrade: number;
  rerollCostUpgradeLevelEnd: number;
  shopHealUpgradeCount: number;
  goldSpentOnHealUpgrade: number;
  healUpgradeLevelEnd: number;
  shopGmQualityUpgradeCount: number;
  goldSpentOnGmQuality: number;
  gmQualityPurchaseEpisode: number;
  waveRewardGold: number;
  milestoneBonusGold: number;
  finalRosterQualitySum: number;
  avgFinalRosterQuality: number;
  maxFinalQualityLevel: number;
  attCardCountEnd: number;
  attSameIdRunMax: number;
  attTailBuffAppliedCount: number;
  attTailBuffMult: number;
  chainLen2Count: number;
  chainLen3Count: number;
  chainLen4Count: number;
  chainProcCountTotal: number;
  chainProcCountTier2: number;
  chainProcCountTier3: number;
  chainProcCountUltimate: number;
  opportunityTier2: number;
  opportunityTier3: number;
  opportunityUltimate: number;
  opportunityUltimateAvailable: number;
  realizedTier2: number;
  realizedTier3: number;
  realizedUltimate: number;
  realizedRateTier2: number;
  realizedRateTier3: number;
  realizedRateUltimate: number;
  ultimateReadyButNotTriggered: number;
  ultimateCDBlockedCount: number;
  ultimateUtilization: number;
  burstDamageFromChains: number;
  burstDamageFromChainsTier2: number;
  burstDamageFromChainsTier3: number;
  burstDamageFromChainsUltimate: number;
  chainTierScore: number;
  chainRankScore: number;
  sumRankUsedTotal: number;
  wastedRankAtTier3: number;
  avgWastedRankAtTier3PerProc: number;
  wastedRankShare: number;
  consumedSlotsByChainsTotal: number;
  consumedSlotsByChainsTier2: number;
  consumedSlotsByChainsTier3: number;
  consumedSlotsByChainsUltimate: number;
  damagePerConsumedSlot: number;
  rankSumPerConsumedSlot: number;
  sumRankOnProcTier2Mean: number;
  sumRankOnProcTier2P90: number;
  sumRankOnProcTier2Max: number;
  sumRankOnProcTier3Mean: number;
  sumRankOnProcTier3P90: number;
  sumRankOnProcTier3Max: number;
  gmDefensiveCasts: number;
  deckWaitSteps: number;
  fillRatioByEffectiveCap: number;
  avgFillRatio: number;
  fillRatioGE077: number;
  fillRatioGE080: number;
  gmMpSpentTotal: number;
  enemyMpSpentTotal: number;
  gmSpellCastCountByTag: {
    offensive: number;
    offensive_aoe: number;
    heal: number;
    buff: number;
  };
  fixerPlayCount: number;
  trapperPlayCount: number;
  fixerPlayEpisode: number;
  trapperPlayEpisode: number;
  trickShellPlayEpisode: number;
  enemyAoeCastCount: number;
  enemyDebuffAtkAppliedCount: number;
  enemyDebuffDefAppliedCount: number;
  actionPlayCount: number;
  actionWaitCount: number;
  actionEquipCount: number;
  actionBuyCount: number;
  actionSellCount: number;
  actionSellDismissCount: number;
  actionSellShopCount: number;
  actionSellOtherCount: number;
  actionPlayRatio: number;
  actionWaitRatio: number;
  actionEquipRatio: number;
  actionBuyRatio: number;
  actionSellRatio: number;
  policyNumCandidatesAvg: number;
  policyNumCandidatesP50: number;
  policyNumCandidatesP90: number;
  policyEmptySlotsAvg: number;
  sameIdAdjOpportunityCount: number;
  sameIdAdjRealizedCount: number;
  sameIdAdjRealizedRate: number;
}

export interface EpisodeRunResult {
  finalState: EngineState;
  records: SimEventRecord[];
  metrics: EpisodeMetrics;
}

export interface PolicyContext {
  stepIndex: number;
  actionCount: number;
}

export interface SimPolicy {
  id: string;
  selectAction: (state: EngineState, ctx: PolicyContext) => EngineAction;
  drainDiagnostics?: () => PolicyDecisionDiagnostic[];
}
