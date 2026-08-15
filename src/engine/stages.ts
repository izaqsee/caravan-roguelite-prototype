import type {
  StageContribution,
  StageContributionLedger,
  StageStat,
} from "@/engine/types";

const STAGE_MIN = -3;
const STAGE_MAX = 3;
export const STAGE_STATS: readonly StageStat[] = ["atk", "def", "spd"];

type StageState = {
  stages: Record<StageStat, number>;
  stageTimers: Record<StageStat, number>;
  stageContributions?: StageContributionLedger;
};

export type StageContributionBoundary = Record<StageStat, ReadonlySet<StageContribution>>;

export interface StageContributionChange {
  stat: StageStat;
  delta: number;
  stage: number;
  remainingTurns: number;
}

function clampStageValue(value: number): number {
  return Math.max(STAGE_MIN, Math.min(STAGE_MAX, Math.floor(Number.isFinite(value) ? value : 0)));
}

export function createEmptyStageContributions(): StageContributionLedger {
  return { atk: [], def: [], spd: [] };
}

export function cloneStageContributions(
  contributions: StageContributionLedger | undefined,
): StageContributionLedger | undefined {
  if (!contributions) return undefined;
  return {
    atk: contributions.atk.map((entry) => ({ ...entry })),
    def: contributions.def.map((entry) => ({ ...entry })),
    spd: contributions.spd.map((entry) => ({ ...entry })),
  };
}

function contributionSum(entries: readonly StageContribution[]): number {
  return entries.reduce((sum, entry) => sum + Math.floor(entry.delta), 0);
}

function derivedTimer(entries: readonly StageContribution[], effectiveStage: number): number {
  if (effectiveStage === 0) return 0;
  const sign = Math.sign(effectiveStage);
  let maxRemaining = 0;
  for (const entry of entries) {
    if (Math.sign(entry.delta) !== sign || entry.remainingActs == null) continue;
    maxRemaining = Math.max(maxRemaining, Math.max(0, Math.floor(entry.remainingActs)));
  }
  return maxRemaining;
}

function synchronizeStat(unit: StageState, stat: StageStat): void {
  const entries = unit.stageContributions?.[stat] ?? [];
  const effectiveStage = clampStageValue(contributionSum(entries));
  unit.stages[stat] = effectiveStage;
  unit.stageTimers[stat] = derivedTimer(entries, effectiveStage);
}

/**
 * Migrates scalar-only legacy fixtures before the contribution ledger is mutated.
 * Runtime-created units always initialize the ledger explicitly.
 */
export function ensureStageContributions(unit: StageState): StageContributionLedger {
  unit.stageContributions ??= createEmptyStageContributions();
  for (const stat of STAGE_STATS) {
    let entries = unit.stageContributions[stat];
    const derived = clampStageValue(contributionSum(entries));
    const cached = clampStageValue(unit.stages[stat] ?? 0);
    if (derived !== cached) {
      const delta = cached - derived;
      if (delta !== 0) {
        const timer = Math.max(0, Math.floor(unit.stageTimers[stat] ?? 0));
        entries.push({
          sourceKind: "system",
          sourceId: "legacy-stage-state",
          delta,
          remainingActs: timer > 0 ? timer : null,
        });
      }
    } else {
      const cachedTimer = Math.max(0, Math.floor(unit.stageTimers[stat] ?? 0));
      const expectedTimer = derivedTimer(entries, derived);
      if (derived !== 0 && cachedTimer !== expectedTimer) {
        entries = [{
          sourceKind: "system",
          sourceId: "legacy-stage-state",
          delta: derived,
          remainingActs: cachedTimer > 0 ? cachedTimer : null,
        }];
        unit.stageContributions[stat] = entries;
      }
    }
    synchronizeStat(unit, stat);
  }
  return unit.stageContributions;
}

export function clearStageContributions(unit: StageState): void {
  unit.stageContributions = createEmptyStageContributions();
  for (const stat of STAGE_STATS) {
    unit.stages[stat] = 0;
    unit.stageTimers[stat] = 0;
  }
}

export function captureStageContributionBoundary(unit: StageState): StageContributionBoundary {
  const ledger = ensureStageContributions(unit);
  return {
    atk: new Set(ledger.atk),
    def: new Set(ledger.def),
    spd: new Set(ledger.spd),
  };
}

export function applyStageContribution(
  unit: StageState,
  stat: StageStat,
  delta: number,
  durationTurns: number,
  source: Pick<StageContribution, "sourceKind" | "sourceId">,
): StageContributionChange | null {
  if (!Number.isFinite(delta) || Math.floor(delta) === 0) return null;
  const ledger = ensureStageContributions(unit);
  const before = clampStageValue(unit.stages[stat]);
  const after = clampStageValue(before + Math.floor(delta));
  const appliedDelta = after - before;
  if (appliedDelta === 0) return null;
  const remainingActs = Math.max(1, Math.floor(durationTurns));
  ledger[stat].push({ ...source, delta: appliedDelta, remainingActs });
  synchronizeStat(unit, stat);
  return {
    stat,
    delta: appliedDelta,
    stage: unit.stages[stat],
    remainingTurns: remainingActs,
  };
}

export function decrementStageContributions(
  unit: StageState,
  boundary: StageContributionBoundary,
): StageContributionChange[] {
  const ledger = ensureStageContributions(unit);
  const changes: StageContributionChange[] = [];
  for (const stat of STAGE_STATS) {
    const before = clampStageValue(unit.stages[stat]);
    const retained: StageContribution[] = [];
    for (const contribution of ledger[stat]) {
      if (contribution.remainingActs == null || !boundary[stat].has(contribution)) {
        retained.push(contribution);
        continue;
      }
      const remainingActs = Math.max(0, Math.floor(contribution.remainingActs) - 1);
      if (remainingActs > 0) retained.push({ ...contribution, remainingActs });
    }
    ledger[stat] = retained;
    synchronizeStat(unit, stat);
    const after = unit.stages[stat];
    if (after !== before) {
      changes.push({
        stat,
        delta: after - before,
        stage: after,
        remainingTurns: unit.stageTimers[stat],
      });
    }
  }
  return changes;
}

export function getPositiveStageTurnsRemaining(unit: StageState, stat: StageStat): number {
  ensureStageContributions(unit);
  return unit.stages[stat] > 0 ? unit.stageTimers[stat] : 0;
}
