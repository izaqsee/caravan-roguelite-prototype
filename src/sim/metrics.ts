import { getUnequippedCardIds } from "../engine/camp";
import { computeAttSameIdRunMax } from "../engine/combo";
import { CARD_DEFS } from "../engine/content/cards";
import { getCarriageUsedWeight } from "../engine/weight";
import type { EngineState } from "../engine/types";
import type {
  EpisodeMetrics,
  PolicyDecisionDiagnostic,
  SimEventRecord,
  SimRecordAction,
  SimRecordEvent,
  SimStateDigest,
} from "./types";

const TRICK_SHELL_JOBS = new Set(["fixer", "trapper", "dancer", "cartographer", "bard"]);

function parseGoldSpentFromLog(message: string): number {
  const match = message.match(/-(\d+)g/i);
  if (!match) {
    return 0;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseAttTailBuffMultiplierFromLog(message: string): number | null {
  const match = message.match(/Att .*tail buff x([0-9]+(?:\.[0-9]+)?)/i);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function computeEpisodeAttSameIdRunMax(finalState: EngineState): number {
  const inventoryCardIdByInstanceId = new Map(finalState.inventory.map((card) => [card.id, card.cardId] as const));
  let runMax = 0;
  for (const carriage of finalState.carriages) {
    const deckCardIds = carriage.slots.map((cardInstanceId) =>
      cardInstanceId ? (inventoryCardIdByInstanceId.get(cardInstanceId) ?? null) : null,
    );
    const localMax = computeAttSameIdRunMax(deckCardIds, (cardId) => CARD_DEFS[cardId]?.role ?? null);
    if (localMax > runMax) {
      runMax = localMax;
    }
  }
  return runMax;
}

export function buildStateDigest(state: EngineState): SimStateDigest {
  const gmAlive = state.gms.filter((gm) => gm.alive && gm.hp > 0);
  const enemyAlive = state.enemyUnits.filter((e) => e.alive && e.hp > 0);
  return {
    phase: state.phase,
    battleStatus: state.battleStatus,
    wave: state.wave,
    subBattleIndex: state.subBattleIndex,
    battlesThisWave: state.battlesThisWave,
    isBossWave: state.isBossWave,
    encounterWaveBudget: state.encounterWaveBudget,
    encounterSubBudget: state.encounterSubBudget,
    gold: state.gold,
    gmAliveCount: gmAlive.length,
    gmHpSum: state.gms.reduce((sum, gm) => sum + Math.max(0, gm.hp), 0),
    enemyAliveCount: enemyAlive.length,
    enemyHpSum: state.enemyUnits.reduce((sum, enemy) => sum + Math.max(0, enemy.hp), 0),
    inventoryCount: state.inventory.length,
    unequippedCount: getUnequippedCardIds(state).length,
    carriageCount: state.carriages.length,
    rewardStep: state.reward?.step ?? null,
    battleHpStartSum: state.battleWaveMetrics?.gmHpStartSum ?? null,
    shopGoldSpentOnCards: state.reward?.shop.goldSpentOnCards ?? null,
    shopGoldSpentOnCapUpgrade: state.reward?.shop.goldSpentOnCapUpgrade ?? null,
    shopGoldSpentOnSlotUpgrade: state.reward?.shop.goldSpentOnSlotUpgrade ?? null,
    shopGoldSpentOnRerollCostUpgrade: state.reward?.shop.goldSpentOnRerollCostUpgrade ?? null,
    shopGoldSpentOnHealUpgrade: state.reward?.shop.goldSpentOnHealUpgrade ?? null,
    shopGmQualityUpgradeCount: state.reward ? state.resultSummary.shop.gmQualityPurchases : null,
    shopGoldSpentOnGmQuality: state.reward ? state.resultSummary.shop.goldSpentOnGmQuality : null,
    shopRerollCount: state.reward?.shop.rerollCount ?? null,
    shopUpgradeBoughtThisCamp: state.reward?.shop.upgradeBoughtThisCamp ?? null,
    shopCapUpgradeLevel: state.reward?.shop.capUpgradeLevel ?? null,
    shopCapUpgradeNextPrice: state.reward?.shop.capUpgradeNextPrice ?? null,
    shopCapUpgradeBought: state.reward?.shop.capUpgradeBought ?? null,
    shopSlotUpgradeLevel: state.reward?.shop.slotUpgradeLevel ?? null,
    shopSlotUpgradeNextPrice: state.reward?.shop.slotUpgradeNextPrice ?? null,
    shopSlotUpgradeBought: state.reward?.shop.slotUpgradeBought ?? null,
    shopRerollCostUpgradeLevel: state.reward?.shop.rerollCostUpgradeLevel ?? null,
    shopRerollCostUpgradeNextPrice: state.reward?.shop.rerollCostUpgradeNextPrice ?? null,
    shopRerollCostUpgradeBought: state.reward?.shop.rerollCostUpgradeBought ?? null,
    shopHealUpgradeLevel: state.reward?.shop.healUpgradeLevel ?? null,
    shopHealUpgradeNextPrice: state.reward?.shop.healUpgradeNextPrice ?? null,
    shopHealUpgradeBought: state.reward?.shop.healUpgradeBought ?? null,
    interBattleHealAppliedTotal: state.interBattleHealAppliedTotal,
    interBattleHealAppliedThisWave: state.interBattleHealAppliedThisWave,
    interBattleHealAppliedLast: state.interBattleHealAppliedLast,
    waveRewardGold: state.resultSummary.waveRewardGold,
    milestoneBonusGold: state.resultSummary.milestoneBonusGold,
  };
}

export function buildSimRecordsForStep(params: {
  episodeId: string;
  leaderId: string;
  seed: number;
  stepIndex: number;
  action: SimRecordAction;
  state: EngineState;
  events: SimRecordEvent[];
}): SimEventRecord[] {
  const { episodeId, leaderId, seed, stepIndex, action, state, events } = params;
  if (events.length === 0) {
    return [];
  }
  const digest = buildStateDigest(state);
  return events.map((event) => ({
    episodeId,
    leaderId,
    seed,
    stepIndex,
    phase: state.phase,
    wave: state.wave,
    subBattleIndex: state.subBattleIndex,
    battlesThisWave: state.battlesThisWave,
    action,
    event,
    stateDigest: digest,
  }));
}

export function buildSimRecord(params: {
  episodeId: string;
  leaderId: string;
  seed: number;
  stepIndex: number;
  action: SimRecordAction;
  state: EngineState;
  event: SimRecordEvent;
}): SimEventRecord {
  const { episodeId, leaderId, seed, stepIndex, action, state, event } = params;
  return {
    episodeId,
    leaderId,
    seed,
    stepIndex,
    phase: state.phase,
    wave: state.wave,
    subBattleIndex: state.subBattleIndex,
    battlesThisWave: state.battlesThisWave,
    action,
    event,
    stateDigest: buildStateDigest(state),
  };
}

export function summarizeEpisode(params: {
  episodeId: string;
  leaderId: string;
  seed: number;
  finalState: EngineState;
  stepCount: number;
  actionCount: number;
  actionTrace: SimRecordAction[];
  boughtCardIds: string[];
  policyDiagnostics: PolicyDecisionDiagnostic[];
  records: SimEventRecord[];
  aborted: boolean;
  abortReason: string | null;
  targetWave: number;
}): EpisodeMetrics {
  const {
    episodeId,
    leaderId,
    seed,
    finalState,
    stepCount,
    actionCount,
    actionTrace,
    boughtCardIds,
    policyDiagnostics,
    records,
    aborted,
    abortReason,
    targetWave,
  } = params;
  let gmDeathEvents = 0;
  const deadGmIds = new Set<string>();
  let waveMetricsCount = 0;
  let focusDamageShareMaxSum = 0;
  let focusHitsShareMaxSum = 0;
  let firstDeathTickSum = 0;
  let firstDeathTickCount = 0;
  let overkillDamageSum = 0;
  let enemyCountStartSum = 0;
  let shopRerollCount = 0;
  let shopBuyCount = 0;
  let goldSpentOnReroll = 0;
  let goldSpentOnBuy = 0;
  let captureAttemptCount = 0;
  let captureSuccessCount = 0;
  let goldSpentOnCapture = 0;
  let fixerPlayCount = 0;
  let trapperPlayCount = 0;
  let fixerPlayEpisode = 0;
  let trapperPlayEpisode = 0;
  let trickShellPlayEpisode = 0;
  let shopCapUpgradeCount = 0;
  let goldSpentOnCapUpgrade = 0;
  let shopSlotUpgradeCount = 0;
  let goldSpentOnSlotUpgrade = 0;
  let shopRerollCostUpgradeCount = 0;
  let goldSpentOnRerollCostUpgrade = 0;
  let shopHealUpgradeCount = 0;
  let goldSpentOnHealUpgrade = 0;
  const shopGmQualityUpgradeCount = finalState.resultSummary.shop.gmQualityPurchases;
  const goldSpentOnGmQuality = finalState.resultSummary.shop.goldSpentOnGmQuality;
  const gmQualityPurchaseEpisode = shopGmQualityUpgradeCount > 0 ? 1 : 0;
  let attTailBuffAppliedCount = 0;
  let attTailBuffMultiplierSum = 0;
  let chainLen2Count = 0;
  let chainLen3Count = 0;
  let chainLen4Count = 0;
  let burstDamageFromChains = 0;
  let burstDamageFromChainsTier2 = 0;
  let burstDamageFromChainsTier3 = 0;
  let burstDamageFromChainsUltimate = 0;
  let chainProcCountTier2 = 0;
  let chainProcCountTier3 = 0;
  let chainProcCountUltimate = 0;
  let opportunityTier2 = 0;
  let opportunityTier3 = 0;
  let opportunityUltimate = 0;
  let opportunityUltimateAvailable = 0;
  let realizedTier2 = 0;
  let realizedTier3 = 0;
  let realizedUltimate = 0;
  let ultimateReadyButNotTriggered = 0;
  let ultimateCDBlockedCount = 0;
  let sumRankUsedTotal = 0;
  let wastedRankAtTier3 = 0;
  let sumRankUsedTier3Total = 0;
  let consumedSlotsByChainsTotal = 0;
  let consumedSlotsByChainsTier2 = 0;
  let consumedSlotsByChainsTier3 = 0;
  let consumedSlotsByChainsUltimate = 0;
  const sumRankOnProcTier2: number[] = [];
  const sumRankOnProcTier3: number[] = [];
  let gmDefensiveCasts = 0;
  let deckWaitSteps = 0;
  let gmMpSpentTotal = 0;
  let enemyMpSpentTotal = 0;
  const gmSpellCastCountByTag = {
    offensive: 0,
    offensive_aoe: 0,
    heal: 0,
    buff: 0,
  };
  let enemyAoeCastCount = 0;
  let enemyDebuffAtkAppliedCount = 0;
  let enemyDebuffDefAppliedCount = 0;
  let actionPlayCount = 0;
  let actionWaitCount = 0;
  let actionEquipCount = 0;
  let actionBuyCount = 0;
  let actionSellCount = 0;
  let actionSellDismissCount = 0;
  let actionSellShopCount = 0;
  let actionSellOtherCount = 0;
  for (const r of records) {
    if (r.event.type === "UNIT_DIED" && r.event.unitKind === "gm") {
      gmDeathEvents += 1;
      deadGmIds.add(r.event.unitId);
    }
    if (r.event.type === "CARD_PLAYED") {
      const def = CARD_DEFS[r.event.cardId];
      if (def?.job === "fixer") {
        fixerPlayCount += 1;
        fixerPlayEpisode = 1;
        trickShellPlayEpisode = 1;
      } else if (def?.job === "trapper") {
        trapperPlayCount += 1;
        trapperPlayEpisode = 1;
        trickShellPlayEpisode = 1;
      } else if (def?.job && TRICK_SHELL_JOBS.has(def.job)) {
        trickShellPlayEpisode = 1;
      }
      continue;
    }
    if (r.event.type === "WAVE_METRICS") {
      waveMetricsCount += 1;
      focusDamageShareMaxSum += r.event.focusDamageShareMax;
      focusHitsShareMaxSum += r.event.focusHitsShareMax;
      overkillDamageSum += r.event.overkillDamage;
      enemyCountStartSum += r.event.enemyCountStart;
      if (r.event.firstDeathTick !== null) {
        firstDeathTickSum += r.event.firstDeathTick;
        firstDeathTickCount += 1;
      }
    }
    if (r.event.type === "SPELL_CAST") {
      if (r.event.casterKind === "gm") {
        gmMpSpentTotal += Math.max(0, r.event.mpCost);
        if (r.event.tag in gmSpellCastCountByTag) {
          gmSpellCastCountByTag[r.event.tag as keyof typeof gmSpellCastCountByTag] += 1;
        }
      } else {
        enemyMpSpentTotal += Math.max(0, r.event.mpCost);
        if (r.event.tag === "offensive_aoe") {
          enemyAoeCastCount += 1;
        }
      }
      continue;
    }
    if (r.event.type === "STAGE_CHANGED") {
      if (r.event.sourceKind === "enemy" && r.event.targetKind === "gm" && r.event.delta < 0) {
        if (r.event.stat === "atk") {
          enemyDebuffAtkAppliedCount += 1;
        }
        if (r.event.stat === "def") {
          enemyDebuffDefAppliedCount += 1;
        }
      }
      continue;
    }
    if (r.event.type === "LOG") {
      if (r.event.message.startsWith("Shop rerolled")) {
        shopRerollCount += 1;
        goldSpentOnReroll += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Shop buy (")) {
        shopBuyCount += 1;
        goldSpentOnBuy += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Capture ") && r.event.message.includes(" succeeded")) {
        captureAttemptCount += 1;
        captureSuccessCount += 1;
        goldSpentOnCapture += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Capture ") && r.event.message.includes(" failed")) {
        captureAttemptCount += 1;
        goldSpentOnCapture += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Shop CAP upgraded")) {
        shopCapUpgradeCount += 1;
        goldSpentOnCapUpgrade += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Shop SLOT upgraded")) {
        shopSlotUpgradeCount += 1;
        goldSpentOnSlotUpgrade += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Shop reroll discount upgraded")) {
        shopRerollCostUpgradeCount += 1;
        goldSpentOnRerollCostUpgrade += parseGoldSpentFromLog(r.event.message);
      } else if (r.event.message.startsWith("Shop heal upgraded")) {
        shopHealUpgradeCount += 1;
        goldSpentOnHealUpgrade += parseGoldSpentFromLog(r.event.message);
      } else {
        const attTailBuffMultiplier = parseAttTailBuffMultiplierFromLog(r.event.message);
        if (attTailBuffMultiplier !== null) {
          attTailBuffAppliedCount += 1;
          attTailBuffMultiplierSum += attTailBuffMultiplier;
        }
      }
    }
    if (r.event.type === "DECK_STEP") {
      if (r.event.result === "wait") {
        deckWaitSteps += 1;
        actionWaitCount += 1;
      }
      if (r.event.result === "played") {
        actionPlayCount += 1;
        const chainLen = Math.max(1, Math.floor(r.event.chainLen ?? 1));
        const chainTier = Math.max(1, Math.min(4, Math.floor(r.event.chainTier ?? chainLen))) as 1 | 2 | 3 | 4;
        const sumRankUsed = Math.max(0, Math.floor(r.event.sumRankUsed ?? 0));
        const blockLen = Math.max(1, Math.floor(r.event.blockLen ?? 1));
        const isBlockHead = r.event.isBlockHead ?? false;
        const ultimateCdReady = r.event.ultimateCdReady ?? true;
        if (chainLen === 2) chainLen2Count += 1;
        else if (chainLen === 3) chainLen3Count += 1;
        else if (chainLen >= 4) chainLen4Count += 1;
        if (isBlockHead) {
          if (blockLen === 4) {
            opportunityUltimate += 1;
            if (ultimateCdReady) {
              opportunityUltimateAvailable += 1;
              if (chainTier !== 4) {
                ultimateReadyButNotTriggered += 1;
              }
            } else {
              ultimateCDBlockedCount += 1;
            }
          } else {
            if (sumRankUsed >= 2) {
              opportunityTier2 += 1;
            }
            if (sumRankUsed >= 3) {
              opportunityTier3 += 1;
            }
          }
        }
        if (chainTier >= 2) {
          sumRankUsedTotal += sumRankUsed;
          const consumedSlots = Math.max(1, r.event.usedSlotIndices?.length ?? blockLen);
          consumedSlotsByChainsTotal += consumedSlots;
          if (chainTier === 2) {
            chainProcCountTier2 += 1;
            realizedTier2 += 1;
            consumedSlotsByChainsTier2 += consumedSlots;
            sumRankOnProcTier2.push(sumRankUsed);
          } else if (chainTier === 3) {
            chainProcCountTier3 += 1;
            realizedTier3 += 1;
            consumedSlotsByChainsTier3 += consumedSlots;
            sumRankOnProcTier3.push(sumRankUsed);
            sumRankUsedTier3Total += sumRankUsed;
            wastedRankAtTier3 += Math.max(0, sumRankUsed - 3);
          } else {
            chainProcCountUltimate += 1;
            realizedUltimate += 1;
            consumedSlotsByChainsUltimate += consumedSlots;
          }
        }
        if (r.event.cardId) {
          const def = CARD_DEFS[r.event.cardId];
          if (def?.role === "def") {
            gmDefensiveCasts += 1;
          }
        }
      }
      continue;
    }
    if (r.event.type === "DAMAGE") {
      const chainTier = r.event.chainTier;
      if (chainTier === 2 || chainTier === 3 || chainTier === 4) {
        const damage = Math.max(0, r.event.amount);
        burstDamageFromChains += damage;
        if (chainTier === 2) {
          burstDamageFromChainsTier2 += damage;
        } else if (chainTier === 3) {
          burstDamageFromChainsTier3 += damage;
        } else {
          burstDamageFromChainsUltimate += damage;
        }
      }
    }
  }

  for (const action of actionTrace) {
    if (action.type === "MANAGE_MOVE_CARD" && action.from.type === "inventory" && action.to.type === "carriage") {
      actionEquipCount += 1;
      continue;
    }
    if (action.type === "REWARD_SHOP_BUY") {
      actionBuyCount += 1;
      continue;
    }
    if (action.type === "CAMP_DISMISS_CARD") {
      actionSellCount += 1;
      actionSellDismissCount += 1;
      continue;
    }
    if (action.type === "CAMP_DISMISS_CARRIAGE_CARD") {
      actionSellCount += 1;
      actionSellOtherCount += 1;
      continue;
    }
    if ((action as { type?: string }).type === "REWARD_SHOP_SELL") {
      actionSellCount += 1;
      actionSellShopCount += 1;
      continue;
    }
  }

  let fixerBuyCount = 0;
  let trapperBuyCount = 0;
  let fixerBuyEpisode = 0;
  let trapperBuyEpisode = 0;
  let trickShellBuyEpisode = 0;
  for (const cardId of boughtCardIds) {
    const def = CARD_DEFS[cardId];
    if (def?.job === "fixer") {
      fixerBuyCount += 1;
      fixerBuyEpisode = 1;
      trickShellBuyEpisode = 1;
    } else if (def?.job === "trapper") {
      trapperBuyCount += 1;
      trapperBuyEpisode = 1;
      trickShellBuyEpisode = 1;
    } else if (def?.job && TRICK_SHELL_JOBS.has(def.job)) {
      trickShellBuyEpisode = 1;
    }
  }

  const trackedActionTotal = actionPlayCount + actionWaitCount + actionEquipCount + actionBuyCount + actionSellCount;
  const actionPlayRatio = trackedActionTotal > 0 ? actionPlayCount / trackedActionTotal : 0;
  const actionWaitRatio = trackedActionTotal > 0 ? actionWaitCount / trackedActionTotal : 0;
  const actionEquipRatio = trackedActionTotal > 0 ? actionEquipCount / trackedActionTotal : 0;
  const actionBuyRatio = trackedActionTotal > 0 ? actionBuyCount / trackedActionTotal : 0;
  const actionSellRatio = trackedActionTotal > 0 ? actionSellCount / trackedActionTotal : 0;

  const candidateValues = policyDiagnostics
    .map((diag) => diag.numCandidates)
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  const policyNumCandidatesAvg =
    candidateValues.length > 0
      ? candidateValues.reduce((sum, value) => sum + value, 0) / candidateValues.length
      : 0;
  const pickQuantile = (sorted: number[], q: number): number => {
    if (sorted.length <= 0) return 0;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
    return sorted[index] ?? 0;
  };
  const policyNumCandidatesP50 = pickQuantile(candidateValues, 0.5);
  const policyNumCandidatesP90 = pickQuantile(candidateValues, 0.9);
  const buildRankStats = (
    values: number[],
  ): { mean: number; p90: number; max: number } => {
    if (values.length <= 0) {
      return { mean: 0, p90: 0, max: 0 };
    }
    const sorted = [...values].sort((a, b) => a - b);
    const total = sorted.reduce((sum, value) => sum + value, 0);
    return {
      mean: total / sorted.length,
      p90: pickQuantile(sorted, 0.9),
      max: sorted[sorted.length - 1] ?? 0,
    };
  };
  const sumRankTier2Stats = buildRankStats(sumRankOnProcTier2);
  const sumRankTier3Stats = buildRankStats(sumRankOnProcTier3);
  const policyEmptySlotsAvg =
    policyDiagnostics.length > 0
      ? policyDiagnostics.reduce((sum, diag) => sum + diag.emptySlots, 0) / policyDiagnostics.length
      : 0;
  const sameIdAdjOpportunityCount = policyDiagnostics.reduce(
    (sum, diag) => sum + diag.sameIdAdjOpportunityCount,
    0,
  );
  const sameIdAdjRealizedCount = policyDiagnostics.reduce(
    (sum, diag) => sum + diag.sameIdAdjRealizedCount,
    0,
  );
  const sameIdAdjRealizedRate =
    sameIdAdjOpportunityCount > 0 ? sameIdAdjRealizedCount / sameIdAdjOpportunityCount : 0;
  const chainProcCountTotal = chainProcCountTier2 + chainProcCountTier3 + chainProcCountUltimate;
  const chainTierScore = chainProcCountTier2 * 2 + chainProcCountTier3 * 3 + chainProcCountUltimate * 10;
  const chainRankScore = sumRankUsedTotal;
  const realizedRateTier2 = opportunityTier2 > 0 ? realizedTier2 / opportunityTier2 : 0;
  const realizedRateTier3 = opportunityTier3 > 0 ? realizedTier3 / opportunityTier3 : 0;
  const realizedRateUltimate = opportunityUltimateAvailable > 0 ? realizedUltimate / opportunityUltimateAvailable : 0;
  const ultimateUtilization =
    realizedUltimate + ultimateCDBlockedCount > 0
      ? realizedUltimate / (realizedUltimate + ultimateCDBlockedCount)
      : 0;
  const avgWastedRankAtTier3PerProc = chainProcCountTier3 > 0 ? wastedRankAtTier3 / chainProcCountTier3 : 0;
  const wastedRankShare = sumRankUsedTier3Total > 0 ? wastedRankAtTier3 / sumRankUsedTier3Total : 0;
  const damagePerConsumedSlot =
    consumedSlotsByChainsTotal > 0 ? burstDamageFromChains / consumedSlotsByChainsTotal : 0;
  const rankSumPerConsumedSlot = consumedSlotsByChainsTotal > 0 ? sumRankUsedTotal / consumedSlotsByChainsTotal : 0;
  const clearedWave = finalState.lastClearedWave ?? Math.max(0, finalState.wave - (finalState.phase === "camp" ? 0 : 1));
  const reachedWave = Math.max(finalState.wave, clearedWave);
  const win = clearedWave >= targetWave;
  const finalRosterBaseIds = finalState.gms.map((gm) => gm.baseId);
  const finalRosterDuplicateCount = finalRosterBaseIds.length - new Set(finalRosterBaseIds).size;
  const finalRosterDuplicateEpisode = finalRosterDuplicateCount > 0 ? 1 : 0;
  const finalRosterQualitySum = finalState.gms.reduce((sum, gm) => sum + Math.max(0, gm.qualityLevel ?? 0), 0);
  const avgFinalRosterQuality = finalState.gms.length > 0 ? finalRosterQualitySum / finalState.gms.length : 0;
  const maxFinalQualityLevel = finalState.gms.reduce((max, gm) => Math.max(max, gm.qualityLevel ?? 0), 0);
  const attackCards = finalState.inventory.filter((card) => CARD_DEFS[card.cardId]?.role === "atk");
  const attCardCountEnd = attackCards.length;
  const totalWeightCap = finalState.carriages.reduce((sum, carriage) => sum + Math.max(0, carriage.weightCap), 0);
  const totalWeightUsed = finalState.carriages.reduce(
    (sum, carriage) => sum + getCarriageUsedWeight(finalState, carriage),
    0,
  );
  const fillRatioByEffectiveCap = totalWeightCap > 0 ? Math.max(0, Math.min(1, totalWeightUsed / totalWeightCap)) : 0;
  const avgFillRatio = fillRatioByEffectiveCap;
  const fillRatioGE077 = avgFillRatio >= 0.77 ? 1 : 0;
  const fillRatioGE080 = avgFillRatio >= 0.8 ? 1 : 0;
  const attSameIdRunMax = computeEpisodeAttSameIdRunMax(finalState);
  const attTailBuffMult = attTailBuffAppliedCount > 0 ? attTailBuffMultiplierSum / attTailBuffAppliedCount : 0;
  const capUpgradeLevelEnd = Math.max(0, finalState.carriageCapBase - finalState.carriageWeightCap);
  const slotUpgradeLevelEnd = Math.max(0, finalState.shopSlotUpgradeLevel);
  const rerollCostUpgradeLevelEnd = Math.max(0, finalState.shopRerollCostUpgradeLevel);
  const healUpgradeLevelEnd = Math.max(0, finalState.interBattleHealUpgradeLevel);

  return {
    episodeId,
    leaderId,
    seed,
    enemyTargetingMode: finalState.enemyTargetingMode,
    enemyTargetingHpRatioK: finalState.enemyTargetingHpRatioK,
    enemyTargetingAlpha: finalState.enemyTargetingAlpha,
    enemyTargetRepeatPenalty: finalState.enemyTargetRepeatPenalty,
    interBattleHealRatio: finalState.interBattleHealRatio,
    steps: stepCount,
    actions: actionCount,
    events: records.length,
    aborted,
    abortReason,
    finalPhase: finalState.phase,
    reachedWave,
    clearedWave,
    win,
    endGold: finalState.gold,
    finalRosterDuplicateCount,
    finalRosterDuplicateEpisode,
    gmDeathEvents,
    uniqueGmDeaths: deadGmIds.size,
    endInventoryCount: finalState.inventory.length,
    endCarriageCount: finalState.carriages.length,
    waveMetricsCount,
    avgFocusDamageShareMax: waveMetricsCount > 0 ? focusDamageShareMaxSum / waveMetricsCount : 0,
    avgFocusHitsShareMax: waveMetricsCount > 0 ? focusHitsShareMaxSum / waveMetricsCount : 0,
    avgFirstDeathTick: firstDeathTickCount > 0 ? firstDeathTickSum / firstDeathTickCount : null,
    avgOverkillDamagePerWave: waveMetricsCount > 0 ? overkillDamageSum / waveMetricsCount : 0,
    overkillDamagePerEpisode: overkillDamageSum,
    avgEnemyCountStart: waveMetricsCount > 0 ? enemyCountStartSum / waveMetricsCount : 0,
    interBattleHealAppliedTotal: finalState.interBattleHealAppliedTotal,
    shopRerollCount,
    shopBuyCount,
    goldSpentOnReroll,
    goldSpentOnBuy,
    captureAttemptCount,
    captureSuccessCount,
    goldSpentOnCapture,
    fixerBuyCount,
    trapperBuyCount,
    fixerBuyEpisode,
    trapperBuyEpisode,
    trickShellBuyEpisode,
    shopCapUpgradeCount,
    goldSpentOnCapUpgrade,
    capUpgradeLevelEnd,
    shopSlotUpgradeCount,
    goldSpentOnSlotUpgrade,
    slotUpgradeLevelEnd,
    shopRerollCostUpgradeCount,
    goldSpentOnRerollCostUpgrade,
    rerollCostUpgradeLevelEnd,
    shopHealUpgradeCount,
    goldSpentOnHealUpgrade,
    healUpgradeLevelEnd,
    shopGmQualityUpgradeCount,
    goldSpentOnGmQuality,
    gmQualityPurchaseEpisode,
    waveRewardGold: finalState.resultSummary.waveRewardGold,
    milestoneBonusGold: finalState.resultSummary.milestoneBonusGold,
    finalRosterQualitySum,
    avgFinalRosterQuality,
    maxFinalQualityLevel,
    attCardCountEnd,
    attSameIdRunMax,
    attTailBuffAppliedCount,
    attTailBuffMult,
    chainLen2Count,
    chainLen3Count,
    chainLen4Count,
    chainProcCountTotal,
    chainProcCountTier2,
    chainProcCountTier3,
    chainProcCountUltimate,
    opportunityTier2,
    opportunityTier3,
    opportunityUltimate,
    opportunityUltimateAvailable,
    realizedTier2,
    realizedTier3,
    realizedUltimate,
    realizedRateTier2,
    realizedRateTier3,
    realizedRateUltimate,
    ultimateReadyButNotTriggered,
    ultimateCDBlockedCount,
    ultimateUtilization,
    burstDamageFromChains,
    burstDamageFromChainsTier2,
    burstDamageFromChainsTier3,
    burstDamageFromChainsUltimate,
    chainTierScore,
    chainRankScore,
    sumRankUsedTotal,
    wastedRankAtTier3,
    avgWastedRankAtTier3PerProc,
    wastedRankShare,
    consumedSlotsByChainsTotal,
    consumedSlotsByChainsTier2,
    consumedSlotsByChainsTier3,
    consumedSlotsByChainsUltimate,
    damagePerConsumedSlot,
    rankSumPerConsumedSlot,
    sumRankOnProcTier2Mean: sumRankTier2Stats.mean,
    sumRankOnProcTier2P90: sumRankTier2Stats.p90,
    sumRankOnProcTier2Max: sumRankTier2Stats.max,
    sumRankOnProcTier3Mean: sumRankTier3Stats.mean,
    sumRankOnProcTier3P90: sumRankTier3Stats.p90,
    sumRankOnProcTier3Max: sumRankTier3Stats.max,
    gmDefensiveCasts,
    deckWaitSteps,
    fillRatioByEffectiveCap,
    avgFillRatio,
    fillRatioGE077,
    fillRatioGE080,
    gmMpSpentTotal,
    enemyMpSpentTotal,
    gmSpellCastCountByTag,
    fixerPlayCount,
    trapperPlayCount,
    fixerPlayEpisode,
    trapperPlayEpisode,
    trickShellPlayEpisode,
    enemyAoeCastCount,
    enemyDebuffAtkAppliedCount,
    enemyDebuffDefAppliedCount,
    actionPlayCount,
    actionWaitCount,
    actionEquipCount,
    actionBuyCount,
    actionSellCount,
    actionSellDismissCount,
    actionSellShopCount,
    actionSellOtherCount,
    actionPlayRatio,
    actionWaitRatio,
    actionEquipRatio,
    actionBuyRatio,
    actionSellRatio,
    policyNumCandidatesAvg,
    policyNumCandidatesP50,
    policyNumCandidatesP90,
    policyEmptySlotsAvg,
    sameIdAdjOpportunityCount,
    sameIdAdjRealizedCount,
    sameIdAdjRealizedRate,
  };
}
