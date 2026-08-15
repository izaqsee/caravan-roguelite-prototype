import { advanceCombat } from "@/engine/combat";
import {
  applyDismissCard,
  applyDismissCarriageCard,
  canProceedNextWave,
  getUnequippedCardIds,
  getWaveStartGuardReason,
  getWaveStartWarnings,
} from "@/engine/camp";
import { cloneEngineState, startNextWave, startRunFromLeader } from "@/engine/init";
import { applyMove } from "@/engine/manage";
import {
  enterReward,
  rewardCaptureAttempt,
  rewardCaptureChoose,
  rewardCaptureSkip,
  rewardFreeSkip,
  rewardFreeTake,
  rewardMilestoneChooseGrowthTarget,
  rewardMilestoneChooseOffer,
  rewardMilestoneContinue,
  rewardShopBuy,
  rewardShopUpgradeHeal,
  rewardShopUpgradeCap,
  rewardShopUpgradeFreeFirstReroll,
  rewardShopUpgradeGmQuality,
  rewardShopUpgradeRerollCost,
  rewardShopUpgradeSlot,
  rewardShopReroll,
  rewardShopSkip,
} from "@/engine/reward";
import { maybeMarkCapFulfilledWave } from "@/engine/resultSummary";
import {
  buyExpeditionFood,
  challengeExpeditionBoss,
  completeExpeditionBattleVictory,
  continueExpeditionVictoryResult,
  getCurrentExpeditionService,
  restAtExpeditionNode,
  selectExpeditionMapClearUpgrade,
  startExpeditionRun,
  swapExpeditionCompanion,
  syncCurrentExpeditionNodeReward,
  travelExpedition,
} from "@/expedition/runtime";
import type { ExpeditionServiceKind } from "@/expedition/mapContent";
import type { EngineAction, EngineEvent, EngineState, StepResult } from "@/engine/types";

function log(message: string): EngineEvent {
  return { type: "LOG", message };
}

function merge(base: StepResult, extra: StepResult): StepResult {
  return {
    state: extra.state,
    events: [...base.events, ...extra.events],
  };
}

function applyNodeServiceAction(
  state: EngineState,
  allowedServices: ExpeditionServiceKind[],
  action: () => StepResult,
): StepResult {
  if (state.runMode === "expedition") {
    if (state.expedition?.pendingMapClearUpgradeReward) {
      return { state, events: [log("Node service unavailable until the Map clear bonus is chosen")] };
    }
    const service = getCurrentExpeditionService(state);
    if (!service || !allowedServices.includes(service)) {
      return { state, events: [log(`Node service unavailable (${service ?? "none"})`)] };
    }
  }
  const result = action();
  return { ...result, state: syncCurrentExpeditionNodeReward(result.state) };
}

export function step(state: EngineState, action: EngineAction): StepResult {
  if (
    state.runMode === "expedition"
    && state.expedition?.pendingVictoryResult
    && action.type !== "EXPEDITION_CONTINUE_VICTORY_RESULT"
    && action.type !== "START_RUN"
  ) {
    return { state, events: [log("Expedition action rejected: acknowledge the Victory Result first")] };
  }
  if (
    state.runMode === "expedition"
    && state.expedition?.pendingMapClearUpgradeReward
    && action.type !== "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE"
    && action.type !== "EXPEDITION_CONTINUE_VICTORY_RESULT"
    && action.type !== "START_RUN"
  ) {
    return { state, events: [log("Expedition action rejected: choose the Map clear bonus first")] };
  }
  switch (action.type) {
    case "START_RUN": {
      let next = startRunFromLeader(state, action.leaderId, {
        runMode: action.runMode,
        normalEnemyCourse: action.normalEnemyCourse,
        enemyTargetingMode: action.enemyTargetingMode,
        enemyTargetingHpRatioK: action.enemyTargetingHpRatioK,
        enemyTargetingAlpha: action.enemyTargetingAlpha,
        enemyTargetRepeatPenalty: action.enemyTargetRepeatPenalty,
        enemyTargetLockTicks: action.enemyTargetLockTicks,
        enemyWaveBudgetMultiplier: action.enemyWaveBudgetMultiplier,
        interBattleHealRatio: action.interBattleHealRatio,
      });
      if (action.runMode === "expedition") {
        next = startExpeditionRun(next, action.expeditionSeed ?? (Date.now() >>> 0));
        return {
          state: next,
          events: [log(`Expedition started with leader ${next.selectedLeaderId} (seed=${next.expedition?.runSeed ?? 0})`)],
        };
      }
      const started: StepResult = {
        state: next,
        events: [
          log(`Run started with leader ${next.selectedLeaderId} (mode=${next.runMode}, course=${next.normalEnemyCourse})`),
          log(`Initial camp entered before wave ${next.wave}`),
        ],
      };
      if (next.phase === "camp" && !next.reward) {
        return merge(started, enterReward(next));
      }
      return started;
    }

    case "BATTLE_SET_TACTIC": {
      if (state.phase !== "run" || state.battleStatus !== "idle") {
        return { state, events: [log("Battle tactic change rejected: battle already started")] };
      }
      const next = cloneEngineState(state);
      next.battleTactic = action.tactic;
      return { state: next, events: [log(`Battle tactic set: ${action.tactic}`)] };
    }

    case "BATTLE_START": {
      if (state.phase !== "run") {
        return { state, events: [] };
      }
      if (state.battleStatus === "running") {
        return { state, events: [] };
      }
      const next = cloneEngineState(state);
      next.battleStatus = "running";
      return { state: next, events: [log("Battle started")] };
    }

    case "BATTLE_PAUSE": {
      if (state.phase !== "run" || state.battleStatus !== "running") {
        return { state, events: [] };
      }
      const next = cloneEngineState(state);
      next.battleStatus = "paused";
      return { state: next, events: [log("Battle paused")] };
    }

    case "BATTLE_RESUME": {
      if (state.phase !== "run" || state.battleStatus !== "paused") {
        return { state, events: [] };
      }
      const next = cloneEngineState(state);
      next.battleStatus = "running";
      return { state: next, events: [log("Battle resumed")] };
    }

    case "MANAGE_MOVE_CARD":
      return applyMove(state, action.from, action.to);
    case "CAMP_DISMISS_CARD":
      return applyDismissCard(state, action.cardInstanceId);
    case "CAMP_DISMISS_CARRIAGE_CARD":
      return applyDismissCarriageCard(state, action.gmIndex, action.slotIndex);

    case "RUN_TICK": {
      if (state.phase !== "run" || state.battleStatus !== "running") {
        return { state, events: [] };
      }
      const result = advanceCombat(state, action.dt);
      const observedResult = result.state.runMode === "expedition"
        && result.events.some((event) => event.type === "WAVE_METRICS")
        && !result.events.some((event) => event.type === "BATTLE_ENCOUNTER_ENDED")
          ? {
              ...result,
              events: [...result.events, { type: "BATTLE_ENCOUNTER_ENDED", encounterId: result.state.encounterId } as const],
            }
          : result;
      if (result.state.runMode === "expedition" && result.state.phase === "expedition" && result.state.expedition?.pendingTraversal) {
        return merge(observedResult, completeExpeditionBattleVictory(result.state));
      }
      if (result.state.phase === "camp" && !result.state.reward) {
        return merge(result, enterReward(result.state));
      }
      return observedResult;
    }

    case "REWARD_TAKE_FREE_C":
      return rewardFreeTake(state);
    case "REWARD_SKIP_FREE_C":
      return rewardFreeSkip(state);
    case "REWARD_MILESTONE_CONTINUE":
      return rewardMilestoneContinue(state);
    case "REWARD_MILESTONE_CHOOSE_OPTION":
      return rewardMilestoneChooseOffer(state, action.index);
    case "REWARD_MILESTONE_CHOOSE_GROWTH_TARGET":
      return rewardMilestoneChooseGrowthTarget(state, action.gmId);
    case "REWARD_SHOP_BUY":
      return applyNodeServiceAction(state, ["cardShop"], () => rewardShopBuy(state, action.index));
    case "REWARD_SHOP_UPGRADE_CAP":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeCap(state));
    case "REWARD_SHOP_UPGRADE_SLOT":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeSlot(state));
    case "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeFreeFirstReroll(state));
    case "REWARD_SHOP_UPGRADE_REROLL_COST":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeRerollCost(state));
    case "REWARD_SHOP_UPGRADE_HEAL":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeHeal(state));
    case "REWARD_SHOP_UPGRADE_GM_QUALITY":
      return applyNodeServiceAction(state, ["upgrade"], () => rewardShopUpgradeGmQuality(state, action.gmId));
    case "REWARD_SHOP_REROLL":
      return applyNodeServiceAction(state, ["cardShop"], () => rewardShopReroll(state));
    case "REWARD_SHOP_SKIP":
      return rewardShopSkip(state);
    case "CAMP_CAPTURE_ATTEMPT":
      return applyNodeServiceAction(state, ["companion"], () => rewardCaptureAttempt(state, action.offerIndex, action.tier, action.replaceIndex));
    case "CAMP_CAPTURE_SKIP":
      return rewardCaptureSkip(state);
    case "REWARD_CAPTURE_CHOOSE":
      return applyNodeServiceAction(state, ["companion"], () => rewardCaptureChoose(state, action.index, action.replaceIndex));
    case "REWARD_CAPTURE_SKIP":
      return rewardCaptureSkip(state);

    case "REWARD_CONFIRM": {
      if (state.phase !== "camp" || !state.reward) {
        return { state, events: [] };
      }
      if (state.reward.step === "milestone" && state.reward.milestone && !state.reward.milestone.resolved) {
        return { state, events: [log(`Camp milestone reward unresolved (step=${state.reward.step})`)] };
      }
      if (!canProceedNextWave(state)) {
        const guardReason = getWaveStartGuardReason(state);
        const unequippedCount = getUnequippedCardIds(state).length;
        const reason = guardReason ?? (unequippedCount > 0 ? `Unequipped cards remaining: ${unequippedCount}` : "not ready");
        return { state, events: [log(`Camp not ready for next wave (${reason})`)] };
      }

      const preflightWarnings = getWaveStartWarnings(state);
      const preparedState = { ...cloneEngineState(state), reward: null };
      maybeMarkCapFulfilledWave(preparedState);
      const nextWaveState = startNextWave(preparedState);
      if (nextWaveState.phase === "result") {
        return {
          state: nextWaveState,
          events: [
            ...preflightWarnings.map((warning) => log(`Wave start warning: ${warning}`)),
            log(`Run cleared at wave ${nextWaveState.lastClearedWave ?? nextWaveState.wave}`),
          ],
        };
      }
      return {
        state: nextWaveState,
        events: [
          ...preflightWarnings.map((warning) => log(`Wave start warning: ${warning}`)),
          log(`Wave ${nextWaveState.wave} begins`),
        ],
      };
    }

    case "EXPEDITION_TRAVEL":
      return travelExpedition(state, action.edgeId);
    case "EXPEDITION_BUY_FOOD":
      return buyExpeditionFood(state, action.amount);
    case "EXPEDITION_REST":
      return restAtExpeditionNode(state);
    case "EXPEDITION_CHALLENGE_BOSS":
      return challengeExpeditionBoss(state);
    case "EXPEDITION_CONTINUE_VICTORY_RESULT":
      return continueExpeditionVictoryResult(state);
    case "EXPEDITION_SWAP_COMPANION":
      return swapExpeditionCompanion(state, action.activeIndex, action.reserveGmId);
    case "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE":
      return selectExpeditionMapClearUpgrade(state, action.offerId);

    default:
      return { state, events: [] };
  }
}
