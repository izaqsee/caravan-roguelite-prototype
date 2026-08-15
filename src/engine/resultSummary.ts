import { computeCampCapBreakdown } from "@/engine/weight";
import type {
  DirectDefeatCause,
  EngineState,
  GMUnitState,
  HealingSourceKind,
  HealingSourceSplit,
  ResultGmSummary,
  ResultShopSummary,
  ResultSummaryState,
  ResultUpgradeKind,
  ResultUpgradeSummary,
  ResultWaveSummary,
  SpellId,
} from "@/engine/types";

const RESULT_UPGRADE_MAX_LEVELS: Record<ResultUpgradeKind, number> = {
  cap: 8,
  slot: 2,
  freeFirstReroll: 1,
  rerollCost: 3,
  heal: 3,
};

function createResultUpgradeSummary(kind: ResultUpgradeKind): ResultUpgradeSummary {
  return {
    purchases: 0,
    goldSpent: 0,
    currentLevel: 0,
    maxLevel: RESULT_UPGRADE_MAX_LEVELS[kind],
    completionWave: null,
  };
}

function createInitialResultShopSummary(): ResultShopSummary {
  return {
    cardsBought: 0,
    goldSpentOnCards: 0,
    rerolls: 0,
    goldSpentOnRerolls: 0,
    captureCount: 0,
    premiumCaptureCount: 0,
    captureAttempts: 0,
    captureSuccesses: 0,
    goldSpentOnCapture: 0,
    gmQualityPurchases: 0,
    goldSpentOnGmQuality: 0,
    upgrades: {
      cap: createResultUpgradeSummary("cap"),
      slot: createResultUpgradeSummary("slot"),
      freeFirstReroll: createResultUpgradeSummary("freeFirstReroll"),
      rerollCost: createResultUpgradeSummary("rerollCost"),
      heal: createResultUpgradeSummary("heal"),
    },
  };
}

function createHealingSourceSplit(): HealingSourceSplit {
  return { spell: 0, card: 0 };
}

function normalizeHealingSourceValue(
  value: Partial<Record<HealingSourceKind, number>> | number | null | undefined,
): HealingSourceSplit {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return { spell: Math.max(0, Math.floor(value)), card: 0 };
  }
  const objectValue = typeof value === "object" && value ? value : null;
  const normalized = createHealingSourceSplit();
  normalized.spell = Math.max(0, Math.floor(objectValue?.spell ?? 0));
  normalized.card = Math.max(0, Math.floor(objectValue?.card ?? 0));
  return normalized;
}

function cloneHealingSourceMap(
  map: Record<string, Partial<Record<HealingSourceKind, number>> | number> | null | undefined,
): Record<string, HealingSourceSplit> {
  return Object.fromEntries(
    Object.entries(map ?? {}).map(([targetId, value]) => [targetId, normalizeHealingSourceValue(value)]),
  );
}

export function createInitialResultSummaryState(): ResultSummaryState {
  return {
    outcome: "pending",
    totalSubBattles: 0,
    totalTurns: 0,
    totalDamageDealt: 0,
    totalDamageTaken: 0,
    totalHealing: 0,
    ailmentsInflicted: 0,
    ailmentsSuffered: 0,
    sleepAttemptCount: 0,
    sleepSuccessCount: 0,
    sleepChanceFailedCount: 0,
    stageBuffsApplied: 0,
    stageDebuffsApplied: 0,
    waveRewardGold: 0,
    milestoneBonusGold: 0,
    gmStats: {},
    waveStats: {},
    milestoneHistory: [],
    shop: createInitialResultShopSummary(),
    capFulfilledWave: null,
    directDefeatCause: null,
  };
}

export function cloneResultSummaryState(summary: ResultSummaryState): ResultSummaryState {
  return {
    ...summary,
    sleepAttemptCount: summary.sleepAttemptCount ?? 0,
    sleepSuccessCount: summary.sleepSuccessCount ?? 0,
    sleepChanceFailedCount: summary.sleepChanceFailedCount ?? 0,
    gmStats: Object.fromEntries(
      Object.entries(summary.gmStats).map(([gmId, gm]) => [
        gmId,
        {
          ...gm,
          spellCastCounts: { ...(gm.spellCastCounts ?? {}) },
          healTargetMap: cloneHealingSourceMap(gm.healTargetMap),
          healTargetCounts: cloneHealingSourceMap(gm.healTargetCounts),
          healingBySpell: { ...(gm.healingBySpell ?? {}) },
          mightTargetCounts: { ...(gm.mightTargetCounts ?? {}) },
          aegisTargetCounts: { ...(gm.aegisTargetCounts ?? {}) },
          wardBlockedAilmentBySpell: { ...(gm.wardBlockedAilmentBySpell ?? {}) },
        },
      ]),
    ),
    waveStats: Object.fromEntries(
      Object.entries(summary.waveStats).map(([wave, row]) => [
        wave,
        {
          ...row,
        },
      ]),
    ),
    milestoneHistory: summary.milestoneHistory.map((entry) => ({ ...entry })),
    shop: {
      ...summary.shop,
      upgrades: {
        cap: { ...summary.shop.upgrades.cap },
        slot: { ...summary.shop.upgrades.slot },
        freeFirstReroll: { ...summary.shop.upgrades.freeFirstReroll },
        rerollCost: { ...summary.shop.upgrades.rerollCost },
        heal: { ...summary.shop.upgrades.heal },
      },
    },
    directDefeatCause: summary.directDefeatCause ? { ...summary.directDefeatCause } : null,
  };
}

export function ensureResultGmSummary(summary: ResultSummaryState, gm: GMUnitState, joinedWave: number): ResultGmSummary {
  let row = summary.gmStats[gm.id];
  if (!row) {
    row = {
      gmId: gm.id,
      baseId: gm.baseId,
      name: gm.name,
      type: gm.type,
      style: gm.style,
      joinedWave: Math.max(1, Math.floor(joinedWave)),
      subBattlesParticipated: 0,
      subBattlesSurvived: 0,
      knockoutCount: 0,
      damageDealt: 0,
      damageTaken: 0,
      teamDamageWhileActive: 0,
      healingDone: 0,
      healingReceived: 0,
      spellCastCounts: {},
      selfHealingDone: 0,
      allyHealingDone: 0,
      spellHealingDone: 0,
      cardHealingDone: 0,
      healTargetMap: {},
      healTargetCounts: {},
      healingBySpell: {},
      cleanseSuccessCount: 0,
      selfCleanseSuccessCount: 0,
      allyCleanseSuccessCount: 0,
      mightTargetCounts: {},
      aegisTargetCounts: {},
      wardBlockedAilmentCount: 0,
      wardBlockedAilmentBySpell: {},
      ailmentsInflicted: 0,
      ailmentsSuffered: 0,
      stageBuffsApplied: 0,
      stageDebuffsApplied: 0,
    };
    summary.gmStats[gm.id] = row;
  }
  row.spellCastCounts = row.spellCastCounts ?? {};
  row.selfHealingDone = row.selfHealingDone ?? 0;
  row.allyHealingDone = row.allyHealingDone ?? 0;
  row.spellHealingDone = row.spellHealingDone ?? 0;
  row.cardHealingDone = row.cardHealingDone ?? 0;
  row.healTargetMap = cloneHealingSourceMap(row.healTargetMap);
  row.healTargetCounts = cloneHealingSourceMap(row.healTargetCounts);
  row.healingBySpell = row.healingBySpell ?? {};
  row.cleanseSuccessCount = row.cleanseSuccessCount ?? 0;
  row.selfCleanseSuccessCount = row.selfCleanseSuccessCount ?? 0;
  row.allyCleanseSuccessCount = row.allyCleanseSuccessCount ?? 0;
  row.mightTargetCounts = row.mightTargetCounts ?? {};
  row.aegisTargetCounts = row.aegisTargetCounts ?? {};
  row.wardBlockedAilmentCount = row.wardBlockedAilmentCount ?? 0;
  row.wardBlockedAilmentBySpell = row.wardBlockedAilmentBySpell ?? {};
  row.name = gm.name;
  row.type = gm.type;
  row.style = gm.style;
  return row;
}

export function ensureResultWaveSummary(summary: ResultSummaryState, wave: number): ResultWaveSummary {
  const key = String(Math.max(1, Math.floor(wave)));
  let row = summary.waveStats[key];
  if (!row) {
    row = {
      wave: Math.max(1, Math.floor(wave)),
      subBattles: 0,
      totalTurns: 0,
      damageDealt: 0,
      damageTaken: 0,
    };
    summary.waveStats[key] = row;
  }
  return row;
}

export function incrementSpellCastCount(row: ResultGmSummary, spellId: SpellId): void {
  row.spellCastCounts[spellId] = (row.spellCastCounts[spellId] ?? 0) + 1;
}

export function maybeMarkCapFulfilledWave(
  state: Pick<EngineState, "resultSummary" | "wave" | "gms" | "carriages" | "inventory">,
): void {
  if (state.resultSummary.capFulfilledWave !== null) {
    return;
  }
  if (state.gms.length < 3) {
    return;
  }
  const capBreakdown = computeCampCapBreakdown(state);
  const complete = capBreakdown.cap > 0 && capBreakdown.used >= capBreakdown.cap;
  if (complete) {
    state.resultSummary.capFulfilledWave = Math.max(1, Math.floor(state.wave));
  }
}

export function setDirectDefeatCause(
  summary: ResultSummaryState,
  cause: DirectDefeatCause,
): void {
  if (summary.directDefeatCause) {
    summary.outcome = "defeated";
    return;
  }
  summary.outcome = "defeated";
  summary.directDefeatCause = { ...cause };
}
