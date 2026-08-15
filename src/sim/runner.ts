import { cloneEngineState, createInitialState, startNextWave } from "../engine/init";
import { canProceedNextWave } from "../engine/camp";
import { step } from "../engine/step";
import type { EnemyTargetingMode, EngineAction, EngineState, RunMode } from "../engine/types";
import { buildSimRecord, buildSimRecordsForStep, buildStateDigest, summarizeEpisode } from "./metrics";
import { withSeededGlobals } from "./seed";
import type {
  EpisodeRunResult,
  PolicyContext,
  PolicyDecisionDiagnostic,
  SimEventRecord,
  SimPolicy,
  SimRecordAction,
  SimSyntheticAction,
  WatchdogEvent,
} from "./types";

export interface RunEpisodeOptions {
  leaderId: string;
  runMode?: RunMode;
  episodeIndex: number;
  seed: number;
  policy: SimPolicy;
  maxSteps?: number;
  targetWave?: number;
  enemyTargetingMode?: EnemyTargetingMode;
  enemyTargetingHpRatioK?: number;
  enemyTargetingAlpha?: number;
  enemyTargetRepeatPenalty?: number;
  enemyTargetLockTicks?: number;
  enemyWaveBudgetMultiplier?: number;
  interBattleHealRatio?: number;
}

function isTerminal(state: EngineState): boolean {
  return state.phase === "result";
}

function digestKey(state: EngineState): string {
  return JSON.stringify(buildStateDigest(state));
}

function detectCycleOrStuck(digestHistory: string[], stableCount: number): "stuck" | "cycle" | null {
  if (stableCount >= 200) {
    return "stuck";
  }
  if (digestHistory.length >= 8) {
    const h = digestHistory;
    const n = h.length;
    const a = h[n - 1];
    const b = h[n - 2];
    if (
      a !== b &&
      h[n - 3] === a &&
      h[n - 4] === b &&
      h[n - 5] === a &&
      h[n - 6] === b &&
      h[n - 7] === a &&
      h[n - 8] === b
    ) {
      return "cycle";
    }
  }
  return null;
}

export function runEpisode(options: RunEpisodeOptions): EpisodeRunResult {
  const {
    leaderId,
    runMode = "campaign",
    episodeIndex,
    seed,
    policy,
    maxSteps = 200_000,
    targetWave = 10,
    enemyTargetingMode,
    enemyTargetingHpRatioK,
    enemyTargetingAlpha,
    enemyTargetRepeatPenalty,
    enemyTargetLockTicks,
    enemyWaveBudgetMultiplier,
    interBattleHealRatio,
  } = options;
  const episodeId = `${leaderId}_${String(episodeIndex + 1).padStart(4, "0")}`;

  return withSeededGlobals({ seed, dateNowBase: 1_700_000_000_000 + seed * 1000 }, () => {
    let state = createInitialState();
    const records: SimEventRecord[] = [];
    let stepCount = 0;
    let actionCount = 0;
    let aborted = false;
    let abortReason: string | null = null;
    let idleNoEventTicks = 0;
    let sameDigestCount = 0;
    const digestHistory: string[] = [];
    const actionTrace: SimRecordAction[] = [];
    const boughtCardIds: string[] = [];
    const policyDiagnostics: PolicyDecisionDiagnostic[] = [];

    const applyAction = (action: EngineAction) => {
      if (action.type === "REWARD_SHOP_BUY" && state.reward?.step === "shop") {
        const offer = state.reward.shop.offers[action.index];
        if (offer?.cardId) {
          boughtCardIds.push(offer.cardId);
        }
      }
      actionTrace.push(action);
      const beforeDigest = digestKey(state);
      const result = step(state, action);
      state = result.state;
      actionCount += 1;
      stepCount += 1;
      const recs = buildSimRecordsForStep({
        episodeId,
        leaderId,
        seed,
        stepIndex: stepCount,
        action,
        state,
        events: result.events,
      });
      records.push(...recs);

      const afterDigest = digestKey(state);
      if (afterDigest === beforeDigest) {
        sameDigestCount += 1;
      } else {
        sameDigestCount = 0;
      }
      digestHistory.push(afterDigest);
      if (digestHistory.length > 32) {
        digestHistory.shift();
      }

      if (result.events.length === 0) {
        idleNoEventTicks += 1;
      } else {
        idleNoEventTicks = 0;
      }
    };

    const appendWatchdogRecord = (reason: "stuck" | "cycle", strategy: SimSyntheticAction["strategy"], detail?: string) => {
      stepCount += 1;
      actionCount += 1;
      const action: SimSyntheticAction = { type: "SIM_WATCHDOG", reason, strategy };
      const event: WatchdogEvent = { type: "WATCHDOG", reason, strategy, detail };
      records.push(
        buildSimRecord({
          episodeId,
          leaderId,
          seed,
          stepIndex: stepCount,
          action,
          state,
          event,
        }),
      );
      const key = digestKey(state);
      digestHistory.push(key);
      if (digestHistory.length > 32) {
        digestHistory.shift();
      }
    };

    const runWatchdogRecovery = (reason: "stuck" | "cycle") => {
      if (!(state.phase === "camp" || state.phase === "reward")) {
        appendWatchdogRecord(reason, "stepSkip", "non-camp watchdog (no recovery)");
        return;
      }

      const rewardStep = state.reward?.step;
      if (rewardStep === "confirm") {
        appendWatchdogRecord(reason, "rewardConfirm", "attempt REWARD_CONFIRM");
        const before = digestKey(state);
        applyAction({ type: "REWARD_CONFIRM" });
        if (digestKey(state) === before && state.phase === "camp" && state.reward?.step === "confirm") {
          appendWatchdogRecord(reason, "forceNextWave", `force next wave (canProceed=${canProceedNextWave(state)})`);
          const next = cloneEngineState(state);
          next.reward = null;
          state = startNextWave(next);
          sameDigestCount = 0;
          const key = digestKey(state);
          digestHistory.push(key);
          if (digestHistory.length > 32) digestHistory.shift();
        }
        return;
      }

      let skipAction: EngineAction | null = null;
      if (rewardStep === "captureGM") skipAction = { type: "CAMP_CAPTURE_SKIP" };
      else if (rewardStep === "freeC") skipAction = { type: "REWARD_SKIP_FREE_C" };
      else if (rewardStep === "shop") skipAction = { type: "REWARD_SHOP_SKIP" };

      if (skipAction) {
        appendWatchdogRecord(reason, "stepSkip", `reward.step=${rewardStep}`);
        applyAction(skipAction);
      } else {
        appendWatchdogRecord(reason, "rewardConfirm", "fallback REWARD_CONFIRM");
        applyAction({ type: "REWARD_CONFIRM" });
      }
    };

    applyAction({
      type: "START_RUN",
      leaderId,
      runMode,
      enemyTargetingMode,
      enemyTargetingHpRatioK,
      enemyTargetingAlpha,
      enemyTargetRepeatPenalty,
      enemyTargetLockTicks,
      enemyWaveBudgetMultiplier,
      interBattleHealRatio,
    });

    while (!isTerminal(state)) {
      if (stepCount >= maxSteps) {
        aborted = true;
        abortReason = `maxSteps(${maxSteps})`;
        break;
      }
      if (idleNoEventTicks >= 10_000) {
        aborted = true;
        abortReason = "no-event loop";
        break;
      }

      const watchdogReason = detectCycleOrStuck(digestHistory, sameDigestCount);
      if (watchdogReason) {
        runWatchdogRecovery(watchdogReason);
        if (isTerminal(state)) {
          break;
        }
        continue;
      }

      const ctx: PolicyContext = { stepIndex: stepCount, actionCount };
      const action = policy.selectAction(state, ctx);
      const diagnostics = policy.drainDiagnostics?.() ?? [];
      if (diagnostics.length > 0) {
        policyDiagnostics.push(...diagnostics);
      }
      applyAction(action);
    }

    const metrics = summarizeEpisode({
      episodeId,
      leaderId,
      seed,
      finalState: state,
      stepCount,
      actionCount,
      actionTrace,
      boughtCardIds,
      policyDiagnostics,
      records,
      aborted,
      abortReason,
      targetWave,
    });

    return { finalState: state, records, metrics };
  });
}
