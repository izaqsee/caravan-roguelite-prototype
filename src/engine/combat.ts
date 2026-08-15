import {
  applyChainConsumption,
  computeJobChain,
  extractCardChainGroupId,
  extractCardRank,
} from "@/engine/combo";
import { CARD_DEFS } from "@/engine/content/cards";
import {
  CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID,
  CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID,
  CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
  CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  W10_ADD_ATK_ENEMY_ID,
  W10_ADD_DEF_ENEMY_ID,
  W10_BOSS_ENEMY_ID,
} from "@/engine/content/enemies";
import { getSpellDef } from "@/engine/content/spells";
import { cloneEngineState, shouldClearRunAtWave, startNextSubBattle } from "@/engine/init";
import {
  getLeaderCardPowerMultiplier,
  getLeaderDamageTakenMultiplier,
  getLeaderInterBattleHealRatioAdd,
  getLeaderInterBattleMpHealFlat,
  getLeaderPassiveTotal,
} from "@/engine/leaderPassives";
import { CAMP_AUTO_REVIVE_HP_RATIO, CAMP_AUTO_REVIVE_MP_RATIO, INTER_BATTLE_MP_HEAL_FLAT_BASE } from "@/engine/config";
import {
  ensureResultGmSummary,
  ensureResultWaveSummary,
  incrementSpellCastCount,
  setDirectDefeatCause,
} from "@/engine/resultSummary";
import { calcWaveClearGold, getShopHealUpgradeRatioAdd } from "@/engine/reward";
import { getNextCarriageStepPreview, isCarriageDeckSlotConsumed } from "@/engine/carriageDeck";
import { getCarriageUsedWeight } from "@/engine/weight";
import { captureBattleUnitVisualSnapshot } from "@/engine/battlePresentationSnapshot";
import {
  applyStageContribution,
  captureStageContributionBoundary,
  clearStageContributions,
  decrementStageContributions,
  getPositiveStageTurnsRemaining,
  type StageContributionBoundary,
} from "@/engine/stages";
import {
  canSpendNativeSpellMp,
  getBattleTacticPolicy,
  getGmEnemyTargetWeight,
  isEnemySupportLike,
} from "@/engine/battleTactics";
import type {
  AilmentType,
  BattleWaveMetricsState,
  BattleUnitVisualSnapshot,
  CarriageState,
  CardDef,
  CardRuntimeSpecial,
  EnemyActionFamily,
  EnemyTargetingMode,
  EnemyUnitState,
  EngineEvent,
  EngineState,
  GMStyle,
  GMUnitState,
  HealingSourceKind,
  NativeActionKind,
  NormalEnemyCourse,
  SpellDef,
  SpellId,
  StageMod,
  StageStat,
  StepResult,
  WardState,
} from "@/engine/types";

const EPS = 1e-9;
const DEF_K = 20;
const GUARD_DR = 0.4;
const SHIELD_DR = 0.3;
const ENEMY_AOE_MP_COST = 10;
const ENEMY_DEBUFF_MP_COST = 6;
const AILMENT_MP_COST = 3;
const ENEMY_DEBUFF_ATK_STAGE = -1;
const ENEMY_DEBUFF_DEF_STAGE = -1;
const GM_HEAL_TRIGGER_HP_RATIO = 0.35;
const GM_SUPPORT_TARGET_HP_RATIO = 0.7;
const GM_AOE_ENEMY_COUNT_MIN = 3;
const GM_FOCUS_THREAT_COUNT = 2;
const GM_SCOUT_POISON_MIN_HP_RATIO = 0.75;
const GM_SCOUT_POISON_MIN_TARGET_HP = 14;
export const TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER = 2.5;
const TANK_FOCUS_LOCK_TICKS = 1;
const ENEMY_AILMENT_UNLOCK_WAVE = 7;
const POISON_TICK_RATE = 0.05;
const SLEEP_TURNS = 3;
const SILENCE_TURNS = 1;
const SLEEP_LAND_CHANCE_REGULAR = 0.6;
const SLEEP_LAND_CHANCE_ELITE_OR_BOSS = 0.4;
const STAGE_MIN = -3;
const STAGE_MAX = 3;
const STAGE_DURATION_TURNS = 3;
const W10_BOSS_AOE_HP_RATE = 0.18;
const W10_BOSS_STEP5_RAW = 12;
const W10_ADD_ATTACK_RAW = 9;
const OFFENSIVE_MULTI_HIT_TAIL_MULT = 0.35;

function cardLevelMultiplier(level: number): number {
  if (level <= 1) {
    return 1;
  }
  if (level === 2) {
    return 1.6;
  }
  return 1.6 + (level - 2) * 0.5;
}

function log(message: string): EngineEvent {
  return { type: "LOG", message };
}

function livingGms(state: EngineState): GMUnitState[] {
  return state.gms.filter((gm) => gm.alive && gm.hp > 0);
}

function livingEnemies(state: EngineState): EnemyUnitState[] {
  return state.enemyUnits.filter((enemy) => enemy.alive && enemy.hp > 0);
}

function isBattleStillRunning(state: Pick<EngineState, "phase" | "battleStatus">): boolean {
  return state.phase === "run" && state.battleStatus === "running";
}

type NativeActivationScope = Pick<EngineState, "encounterId" | "wave" | "subBattleIndex">;

const terminalVisualAfterByEventBuffer = new WeakMap<EngineEvent[], BattleUnitVisualSnapshot>();

function stageTerminalVisualAfter(events: EngineEvent[], state: EngineState): void {
  terminalVisualAfterByEventBuffer.set(events, captureBattleUnitVisualSnapshot(state));
}

function takeVisualAfter(events: EngineEvent[], state: EngineState): BattleUnitVisualSnapshot {
  const terminal = terminalVisualAfterByEventBuffer.get(events);
  if (terminal) {
    terminalVisualAfterByEventBuffer.delete(events);
    return terminal;
  }
  return captureBattleUnitVisualSnapshot(state);
}

function emitNativeActionResolved(
  events: EngineEvent[],
  state: EngineState,
  actorKind: "gm" | "enemy",
  actorId: string,
  activationBatchId: number,
  activationId: number,
  startIndex: number,
  scope: NativeActivationScope,
  visualBefore: BattleUnitVisualSnapshot,
  fallbackActionKind: NativeActionKind = "other",
): void {
  const nativeEvents = events.slice(startIndex);
  const spellCast = nativeEvents.find(
    (event): event is Extract<EngineEvent, { type: "SPELL_CAST" }> =>
      event.type === "SPELL_CAST" && event.casterKind === actorKind && event.casterId === actorId,
  );
  const targetIds: string[] = [];
  const addTarget = (targetId: string) => {
    if (!targetIds.includes(targetId)) {
      targetIds.push(targetId);
    }
  };

  if (spellCast) {
    spellCast.targetIds.forEach(addTarget);
  }

  for (const event of nativeEvents) {
    switch (event.type) {
      case "DAMAGE":
      case "HEAL":
        if (event.sourceKind === actorKind && event.sourceId === actorId) addTarget(event.targetId);
        break;
      case "AILMENT_APPLIED":
      case "AILMENT_REMOVED":
      case "BIND_APPLIED":
      case "GUARD_APPLIED":
      case "MP_RESTORED":
      case "GOLD_MULTIPLIER_CHANGED":
      case "REVIVED":
      case "STAGE_CHANGED":
        if (event.sourceKind === actorKind && event.sourceId === actorId) addTarget(event.targetId);
        break;
      case "DEBUFF_APPLIED":
        if (event.sourceKind === actorKind && event.sourceId === actorId) addTarget(event.targetId);
        break;
      default:
        break;
    }
  }

  let actionKind = fallbackActionKind;
  if (spellCast) {
    actionKind = "spell";
  } else if (nativeEvents.some((event) => event.type === "DAMAGE" && event.sourceKind === actorKind && event.sourceId === actorId)) {
    actionKind = "attack";
  } else if (nativeEvents.some((event) => event.type === "HEAL" && event.sourceKind === actorKind && event.sourceId === actorId)) {
    actionKind = "heal";
  } else if (
    nativeEvents.some(
      (event) =>
        (event.type === "AILMENT_APPLIED" || event.type === "BIND_APPLIED" || event.type === "DEBUFF_APPLIED") &&
        event.sourceKind === actorKind &&
        event.sourceId === actorId,
    )
  ) {
    actionKind = "debuff";
  } else if (
    nativeEvents.some(
      (event) => event.type === "GUARD_APPLIED" && event.sourceKind === actorKind && event.sourceId === actorId,
    )
  ) {
    actionKind = "guard";
  } else if (
    nativeEvents.some(
      (event) => event.type === "STAGE_CHANGED" && event.sourceKind === actorKind && event.sourceId === actorId,
    )
  ) {
    actionKind = "buff";
  }

  events.push({
    type: "NATIVE_ACTION_RESOLVED",
    encounterId: scope.encounterId,
    wave: scope.wave,
    subBattleIndex: scope.subBattleIndex,
    actorKind,
    actorId,
    activationBatchId,
    activationId,
    actionKind,
    ...(spellCast ? { spellId: spellCast.spellId } : {}),
    targetIds: actionKind === "skip" ? [] : targetIds,
    visualBefore,
    visualAfter: takeVisualAfter(events, state),
  });
}

function collectActionTargetIds(events: EngineEvent[], startIndex: number, sourceKind: "gm" | "enemy", sourceId: string): string[] {
  const targetIds: string[] = [];
  const addTarget = (targetId: string) => {
    if (!targetIds.includes(targetId)) {
      targetIds.push(targetId);
    }
  };

  for (const event of events.slice(startIndex)) {
    if (event.type === "SPELL_CAST" && event.casterKind === sourceKind && event.casterId === sourceId) {
      event.targetIds.forEach(addTarget);
      continue;
    }
    switch (event.type) {
      case "DAMAGE":
      case "HEAL":
      case "AILMENT_APPLIED":
      case "AILMENT_REMOVED":
      case "BIND_APPLIED":
      case "GUARD_APPLIED":
      case "MP_RESTORED":
      case "GOLD_MULTIPLIER_CHANGED":
      case "REVIVED":
      case "STAGE_CHANGED":
      case "DEBUFF_APPLIED":
        if (event.sourceKind === sourceKind && event.sourceId === sourceId) {
          addTarget(event.targetId);
        }
        break;
      default:
        break;
    }
  }

  return targetIds;
}

function emitCarriageActionResolved(
  events: EngineEvent[],
  state: EngineState,
  scope: NativeActivationScope,
  gm: GMUnitState,
  carriage: CarriageState,
  slotIndex: number,
  sourceCardId: string,
  resolvedCardId: string,
  level: number,
  chainLen: number,
  chainTier: 1 | 2 | 3 | 4,
  usedSlotIndices: number[] | undefined,
  activationBatchId: number,
  activationId: number,
  actionStartIndex: number,
  visualBefore: BattleUnitVisualSnapshot,
): void {
  events.push({
    type: "CARRIAGE_ACTION_RESOLVED",
    encounterId: scope.encounterId,
    wave: scope.wave,
    subBattleIndex: scope.subBattleIndex,
    activationBatchId,
    activationId,
    gmId: gm.id,
    carriageId: carriage.id,
    slotIndex,
    sourceCardId,
    resolvedCardId,
    level,
    chainLen,
    chainTier,
    ...(usedSlotIndices ? { usedSlotIndices } : {}),
    targetIds: collectActionTargetIds(events, actionStartIndex, "gm", gm.id),
    visualBefore,
    visualAfter: takeVisualAfter(events, state),
  });
}

function recordHealingReceived(next: EngineState, target: GMUnitState, amount: number): void {
  const healed = Math.max(0, Math.floor(amount));
  if (healed <= 0) {
    return;
  }
  const row = ensureResultGmSummary(next.resultSummary, target, next.wave);
  row.healingReceived += healed;
  next.resultSummary.totalHealing += healed;
}

function recordHealingDone(
  next: EngineState,
  source: GMUnitState,
  target: GMUnitState,
  amount: number,
  options?: { sourceKind?: HealingSourceKind | null; spellId?: SpellId | null },
): void {
  const healed = Math.max(0, Math.floor(amount));
  if (healed <= 0) {
    return;
  }
  const sourceRow = ensureResultGmSummary(next.resultSummary, source, next.wave);
  sourceRow.healingDone += healed;
  if (source.id === target.id) {
    sourceRow.selfHealingDone += healed;
  } else {
    sourceRow.allyHealingDone += healed;
  }
  const sourceKind = options?.sourceKind;
  if (sourceKind === "spell" || sourceKind === "card") {
    if (sourceKind === "spell") {
      sourceRow.spellHealingDone += healed;
    } else {
      sourceRow.cardHealingDone += healed;
    }
    const targetHealing = sourceRow.healTargetMap[target.id] ?? { spell: 0, card: 0 };
    targetHealing[sourceKind] += healed;
    sourceRow.healTargetMap[target.id] = targetHealing;
    const targetHealCounts = sourceRow.healTargetCounts[target.id] ?? { spell: 0, card: 0 };
    targetHealCounts[sourceKind] += 1;
    sourceRow.healTargetCounts[target.id] = targetHealCounts;
  }
  const spellId = options?.spellId;
  if (sourceKind === "spell" && spellId && getSpellDef(spellId)?.effectKind === "heal") {
    sourceRow.healingBySpell[spellId] = (sourceRow.healingBySpell[spellId] ?? 0) + healed;
  }
  recordHealingReceived(next, target, healed);
}

function recordDirectDefeatCauseIfAllDown(
  next: EngineState,
  cause: {
    kind: "enemy_attack" | "enemy_aoe" | "enemy_spell" | "poison" | "all_gms_down_before_wave" | "unknown";
    sourceId?: string | null;
    sourceName?: string | null;
    targetGm?: GMUnitState | null;
    detail?: string | null;
  },
): void {
  if (livingGms(next).length > 0) {
    return;
  }
  setDirectDefeatCause(next.resultSummary, {
    kind: cause.kind,
    wave: next.wave,
    subBattleIndex: next.subBattleIndex,
    sourceId: cause.sourceId ?? null,
    sourceName: cause.sourceName ?? null,
    targetGmId: cause.targetGm?.id ?? null,
    targetGmName: cause.targetGm?.name ?? null,
    detail: cause.detail ?? null,
  });
}

function hasReadyActors(state: EngineState): boolean {
  if (state.enemyUnits.some((enemy) => enemy.alive && enemy.ct >= 1 - EPS)) {
    return true;
  }
  return state.gms.some((gm) => gm.alive && gm.hp > 0 && gm.ct >= 1 - EPS);
}

function advanceCt(state: EngineState, dt: number): void {
  if (dt <= 0) {
    return;
  }
  for (const gm of state.gms) {
    if (!gm.alive || gm.hp <= 0) {
      continue;
    }
    gm.ct += getEffectiveGmSpd(gm) * dt;
  }
  for (const enemy of state.enemyUnits) {
    if (!enemy.alive || enemy.hp <= 0) {
      continue;
    }
    enemy.ct += getEffectiveEnemySpd(enemy) * dt;
  }
}

function minTimeToNextAction(state: EngineState): number {
  let min = Number.POSITIVE_INFINITY;

  for (const gm of state.gms) {
    const effectiveSpd = getEffectiveGmSpd(gm);
    if (!gm.alive || gm.hp <= 0 || effectiveSpd <= 0) {
      continue;
    }
    const t = gm.ct >= 1 - EPS ? 0 : (1 - gm.ct) / effectiveSpd;
    if (t < min) {
      min = t;
    }
  }

  for (const enemy of state.enemyUnits) {
    const effectiveSpd = getEffectiveEnemySpd(enemy);
    if (!enemy.alive || enemy.hp <= 0 || effectiveSpd <= 0) {
      continue;
    }
    const t = enemy.ct >= 1 - EPS ? 0 : (1 - enemy.ct) / effectiveSpd;
    if (t < min) {
      min = t;
    }
  }

  return min;
}

function chooseEnemyAttackTargetGmMinHpRatio(state: EngineState): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const aRatio = a.hp / a.hpMax;
    const bRatio = b.hp / b.hpMax;
    if (aRatio !== bRatio) {
      return aRatio - bRatio;
    }
    return a.slot - b.slot;
  });
  return candidates[0] ?? null;
}

function chooseEnemyAttackTargetGmUniform(state: EngineState): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  const index = Math.floor(Math.random() * candidates.length);
  return candidates[index] ?? candidates[0] ?? null;
}

function isTankStyleGm(gm: Pick<GMUnitState, "style">): boolean {
  return gm.style === "tank";
}

export function getTankPassiveHateWeightMultiplier(
  gm: Pick<GMUnitState, "style" | "alive" | "hp">,
): number {
  return isTankStyleGm(gm) && gm.alive && gm.hp > 0
    ? TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER
    : 1;
}

export function getEnemyHateAwareTargetWeight(
  gm: Pick<GMUnitState, "style" | "alive" | "hp" | "hpMax" | "id">,
  enemy: Pick<EnemyUnitState, "lastTargetGmId">,
  hpRatioK: number,
  repeatPenalty: number,
): number {
  const hpRatio = gm.hpMax > 0 ? gm.hp / gm.hpMax : 0;
  let weight = Math.exp(-Math.max(0, hpRatioK) * hpRatio);
  weight *= getTankPassiveHateWeightMultiplier(gm);
  if (enemy.lastTargetGmId && enemy.lastTargetGmId === gm.id) {
    weight *= Math.max(0.05, Math.min(1, repeatPenalty));
  }
  return Math.max(1e-6, weight);
}

function consumeLockedEnemyTargetGm(state: EngineState, enemy: EnemyUnitState): GMUnitState | null {
  const remaining = Math.max(0, enemy.lockRemainingTicks ?? 0);
  if (remaining <= 0) {
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
    return null;
  }
  const locked = findLivingGmById(state, enemy.lockedTargetGmId ?? null);
  if (!locked) {
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
    return null;
  }
  enemy.lockRemainingTicks = remaining - 1;
  if (enemy.lockRemainingTicks <= 0) {
    enemy.lockedTargetGmId = null;
  }
  return locked;
}

function applyTankFocusLock(next: EngineState, gm: GMUnitState, events: EngineEvent[]): void {
  if (!isTankStyleGm(gm)) {
    return;
  }
  let changed = false;
  for (const enemy of livingEnemies(next)) {
    if (enemy.lockedTargetGmId !== gm.id || Math.max(0, enemy.lockRemainingTicks ?? 0) < TANK_FOCUS_LOCK_TICKS) {
      enemy.lockedTargetGmId = gm.id;
      enemy.lockRemainingTicks = TANK_FOCUS_LOCK_TICKS;
      changed = true;
    }
  }
  if (changed) {
    events.push(log(`GM#${gm.slot} draws enemy focus`));
  }
}

function chooseEnemyAttackTargetGmWeighted(state: EngineState, enemy: EnemyUnitState): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  const repeatPenalty = Math.max(0.05, Math.min(1, state.enemyTargetRepeatPenalty));
  const weighted = candidates.map((gm) => {
    const w = getEnemyHateAwareTargetWeight(gm, enemy, state.enemyTargetingHpRatioK, repeatPenalty);
    return { gm, w };
  });
  const total = weighted.reduce((sum, row) => sum + row.w, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return chooseEnemyAttackTargetGmMinHpRatio(state);
  }
  let r = Math.random() * total;
  for (const row of weighted) {
    r -= row.w;
    if (r <= 0) {
      return row.gm;
    }
  }
  return weighted[weighted.length - 1]?.gm ?? null;
}

function chooseEnemyAttackTargetGmMixed(state: EngineState, enemy: EnemyUnitState): GMUnitState | null {
  const alpha = Math.max(0, Math.min(1, state.enemyTargetingAlpha));
  const roll = Math.random();
  if (roll < 1 - alpha) {
    return chooseEnemyAttackTargetGmUniform(state);
  }
  return chooseEnemyAttackTargetGmWeighted(state, enemy);
}

function findLivingGmById(state: EngineState, gmId: string | null | undefined): GMUnitState | null {
  if (!gmId) return null;
  return state.gms.find((gm) => gm.id === gmId && gm.alive && gm.hp > 0) ?? null;
}

function chooseEnemyAttackTargetGm(state: EngineState, enemy: EnemyUnitState): GMUnitState | null {
  const forcedTarget = consumeLockedEnemyTargetGm(state, enemy);
  if (forcedTarget) {
    return forcedTarget;
  }
  const lockTicks = Math.max(0, Math.floor(state.enemyTargetLockTicks));

  let target: GMUnitState | null;
  switch (state.enemyTargetingMode) {
    case "uniform":
      target = chooseEnemyAttackTargetGmUniform(state);
      break;
    case "weightedHpRatio":
      target = chooseEnemyAttackTargetGmWeighted(state, enemy);
      break;
    case "mixed":
      target = chooseEnemyAttackTargetGmMixed(state, enemy);
      break;
    case "minHpRatio":
    default:
      target = chooseEnemyAttackTargetGmMinHpRatio(state);
      break;
  }

  if (lockTicks > 0 && target) {
    enemy.lockedTargetGmId = target.id;
    enemy.lockRemainingTicks = Math.max(0, lockTicks - 1);
  } else if (lockTicks <= 0) {
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
  }
  return target;
}

function chooseGmAttackTargetEnemyMinHpRatio(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (aRatio !== bRatio) {
      return aRatio - bRatio;
    }
    if (a.hp !== b.hp) {
      return a.hp - b.hp;
    }
    return a.unitId.localeCompare(b.unitId);
  });
  return candidates[0] ?? null;
}

function getCarriageForGm(state: EngineState, gm: GMUnitState): CarriageState | null {
  return state.carriages[gm.carriageIndex] ?? null;
}

function getInventoryCardById(state: EngineState, cardInstanceId: string) {
  return state.inventory.find((card) => card.id === cardInstanceId) ?? null;
}

function getTotalFillRatio(state: Pick<EngineState, "carriages" | "inventory">): number {
  let totalCap = 0;
  let totalUsed = 0;
  for (const carriage of state.carriages) {
    const cap = Math.max(0, carriage.weightCap);
    totalCap += cap;
    if (cap <= 0) {
      continue;
    }
    totalUsed += getCarriageUsedWeight(state, carriage);
  }
  if (totalCap <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, totalUsed / totalCap));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampDef(value: number): number {
  return Math.max(0, Math.floor(value));
}

export function clampStage(value: number): number {
  return Math.max(STAGE_MIN, Math.min(STAGE_MAX, Math.floor(value)));
}

export function getStageMultiplier(stage: number): number {
  switch (clampStage(stage)) {
    case -3:
      return 0.57;
    case -2:
      return 0.67;
    case -1:
      return 0.8;
    case 1:
      return 1.25;
    case 2:
      return 1.5;
    case 3:
      return 1.75;
    default:
      return 1;
  }
}

export function getEffectiveGmAtk(gm: Pick<GMUnitState, "atk" | "stages">): number {
  return Math.max(0, Math.floor(gm.atk * getStageMultiplier(gm.stages.atk)));
}

function getEffectiveEnemyAtk(enemy: Pick<EnemyUnitState, "atk" | "stages">): number {
  return Math.max(0, Math.floor(enemy.atk * getStageMultiplier(enemy.stages.atk)));
}

export function getEffectiveGmDef(gm: Pick<GMUnitState, "def" | "stages">): number {
  return clampDef(Math.floor(gm.def * getStageMultiplier(gm.stages.def)));
}

export function getEffectiveEnemyDef(enemy: Pick<EnemyUnitState, "def" | "stages">): number {
  return clampDef(Math.floor(enemy.def * getStageMultiplier(enemy.stages.def)));
}

export function getEffectiveGmSpd(gm: Pick<GMUnitState, "spd" | "stages">): number {
  return Math.max(0.01, gm.spd * getStageMultiplier(gm.stages.spd));
}

function getEffectiveEnemySpd(enemy: Pick<EnemyUnitState, "spd" | "stages">): number {
  return Math.max(0.01, enemy.spd * getStageMultiplier(enemy.stages.spd));
}

export function drBaseFromDef(defValue: number): number {
  const d = clampDef(defValue);
  return d / (d + DEF_K);
}

function getGmDr(gm: GMUnitState): number {
  if (gm.damageNullifyUntilAct) {
    return 1;
  }
  const base = drBaseFromDef(getEffectiveGmDef(gm));
  return Math.max(base, gm.guardUntilAct ? GUARD_DR : 0, gm.shieldUntilAct ? SHIELD_DR : 0);
}

function getBossSourceDefDamageTakenMultiplier(gm: GMUnitState): number {
  void gm;
  return 1;
}

function getEnemyDr(enemy: EnemyUnitState): number {
  if (enemy.damageNullifyUntilAct) {
    return 1;
  }
  const base = drBaseFromDef(getEffectiveEnemyDef(enemy));
  return Math.max(base, enemy.guardUntilAct ? GUARD_DR : 0, enemy.shieldUntilAct ? SHIELD_DR : 0);
}

function getEnemyDrForStrike(enemy: EnemyUnitState, defStageDeltaForThisStrike = 0): number {
  if (!Number.isFinite(defStageDeltaForThisStrike) || Math.floor(defStageDeltaForThisStrike) === 0) {
    return getEnemyDr(enemy);
  }
  const adjustedDef = clampDef(
    Math.floor(enemy.def * getStageMultiplier(clampStage(enemy.stages.def + Math.floor(defStageDeltaForThisStrike)))),
  );
  const base = drBaseFromDef(adjustedDef);
  return Math.max(base, enemy.guardUntilAct ? GUARD_DR : 0, enemy.shieldUntilAct ? SHIELD_DR : 0);
}

function rollDamage(raw: number, drEff: number): number {
  const r = 0.9 + Math.random() * 0.2;
  return Math.max(0, Math.floor(Math.max(0, raw) * r * (1 - clamp01(drEff))));
}

function getMinimumRolledDamage(raw: number, drEff: number): number {
  return Math.max(0, Math.floor(Math.max(0, raw) * 0.9 * (1 - clamp01(drEff))));
}

function canGmGuaranteeBasicKill(state: EngineState, gm: GMUnitState): boolean {
  const enemies = livingEnemies(state);
  if (enemies.length !== 1) {
    return false;
  }
  const target = enemies[0];
  return getMinimumRolledDamage(getEffectiveGmAtk(gm), getEnemyDr(target)) >= target.hp;
}

export function getOffensiveAoeDivisor(hostileTargetCount: number): number {
  return Math.max(2, Math.max(0, Math.floor(hostileTargetCount)));
}

export function getOffensiveAoePerTargetRaw(aoePoolRaw: number, hostileTargetCount: number): number {
  return Math.max(0, aoePoolRaw) / getOffensiveAoeDivisor(hostileTargetCount);
}

function applyOffensiveTailMultipliers(
  raw: number,
  options?: { isMultiHit?: boolean },
): number {
  let adjusted = Math.max(0, raw);
  if (options?.isMultiHit) {
    adjusted *= OFFENSIVE_MULTI_HIT_TAIL_MULT;
  }
  return adjusted;
}

function applyIncomingDamageTakenMultiplier(state: Pick<EngineState, "leaderPassives">, amount: number): number {
  const multiplier = getLeaderDamageTakenMultiplier(state);
  return Math.max(0, Math.floor(Math.max(0, amount) * multiplier));
}

function clearTimedEffectsOnAct(
  unit: {
    guardUntilAct: boolean;
    shieldUntilAct: boolean;
    damageNullifyUntilAct: boolean;
    atkDebuffRateUntilAct: number;
    defDebuffDeltaUntilAct: number;
  },
): void {
  unit.guardUntilAct = false;
  unit.shieldUntilAct = false;
  unit.damageNullifyUntilAct = false;
  unit.atkDebuffRateUntilAct = 0;
  unit.defDebuffDeltaUntilAct = 0;
}

function clearBossSourceDebuffsOnEnemyAct(state: EngineState, sourceEnemyId: string): void {
  for (const gm of state.gms) {
    if (gm.bossSourceAtkDebuffEnemyId === sourceEnemyId) {
      gm.bossSourceAtkDebuffEnemyId = null;
      gm.bossSourceAtkDebuffRate = 0;
    }
    if (gm.bossSourceDefDebuffEnemyId === sourceEnemyId) {
      gm.bossSourceDefDebuffEnemyId = null;
      gm.bossSourceDefDebuffRate = 0;
    }
  }
}

function getAilmentDefaultTurns(type: AilmentType): number | null {
  if (type === "poison") {
    return null;
  }
  return type === "sleep" ? SLEEP_TURNS : SILENCE_TURNS;
}

function ailmentName(type: AilmentType): string {
  if (type === "poison") return "Poison";
  if (type === "sleep") return "Sleep";
  return "Silence";
}

function hasActiveBind(unit: Pick<GMUnitState | EnemyUnitState, "bind">): boolean {
  return !!unit.bind && Math.max(0, Math.floor(unit.bind.remainingTurns ?? 0)) > 0;
}

function getSleepLandingChance(state: EngineState, targetKind: "gm" | "enemy"): number {
  if (targetKind === "enemy" && (state.battleTier === "elite" || state.battleTier === "boss")) {
    return SLEEP_LAND_CHANCE_ELITE_OR_BOSS;
  }
  return SLEEP_LAND_CHANCE_REGULAR;
}

function unitLabelForLog(target: GMUnitState | EnemyUnitState, targetKind: "gm" | "enemy"): string {
  return targetKind === "gm" ? `GM#${(target as GMUnitState).slot}` : (target as EnemyUnitState).name;
}

function applyWard(
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  durationTurns: number,
  events: EngineEvent[],
  source?: { sourceGmId?: string | null; sourceSpellId?: SpellId | null },
): boolean {
  const turns = Math.max(1, Math.floor(durationTurns));
  const before = target.ward?.remainingTurns ?? 0;
  target.ward = {
    ailmentKinds: "all",
    remainingTurns: turns,
    sourceGmId: source?.sourceGmId ?? null,
    sourceSpellId: source?.sourceSpellId ?? null,
  };
  const label = unitLabelForLog(target, targetKind);
  if (before > 0) {
    events.push(log(`${label} ward refreshed (${turns}t)`));
  } else {
    events.push(log(`${label} gains ward (${turns}t)`));
  }
  return true;
}

function recordWardBlockedAilment(state: EngineState, ward: WardState | null): void {
  const sourceGmId = ward?.sourceGmId ?? null;
  if (!sourceGmId) {
    return;
  }
  const existingRow = state.resultSummary.gmStats[sourceGmId];
  const sourceRow =
    existingRow ??
    (() => {
      const sourceGm = state.gms.find((gm) => gm.id === sourceGmId);
      return sourceGm ? ensureResultGmSummary(state.resultSummary, sourceGm, state.wave) : null;
    })();
  if (!sourceRow) {
    return;
  }
  sourceRow.wardBlockedAilmentCount += 1;
  const sourceSpellId = ward?.sourceSpellId ?? null;
  if (sourceSpellId) {
    sourceRow.wardBlockedAilmentBySpell[sourceSpellId] =
      (sourceRow.wardBlockedAilmentBySpell[sourceSpellId] ?? 0) + 1;
  }
}

function getOrCreateResultSummaryRowForSource(state: EngineState, sourceGmId: string) {
  const existingRow = state.resultSummary.gmStats[sourceGmId];
  if (existingRow) {
    return existingRow;
  }
  const sourceGm = state.gms.find((gm) => gm.id === sourceGmId);
  return sourceGm ? ensureResultGmSummary(state.resultSummary, sourceGm, state.wave) : null;
}

function recordCleanseSuccess(state: EngineState, sourceGmId: string, targetGmId: string): void {
  const sourceRow = getOrCreateResultSummaryRowForSource(state, sourceGmId);
  if (!sourceRow) {
    return;
  }
  sourceRow.cleanseSuccessCount += 1;
  if (sourceGmId === targetGmId) {
    sourceRow.selfCleanseSuccessCount += 1;
  } else {
    sourceRow.allyCleanseSuccessCount += 1;
  }
}

function recordSpellTargetCounts(state: EngineState, sourceGmId: string, spellId: SpellId, targetIds: string[]): void {
  if (spellId !== "Might" && spellId !== "Aegis") {
    return;
  }
  const sourceRow = getOrCreateResultSummaryRowForSource(state, sourceGmId);
  if (!sourceRow) {
    return;
  }
  const counts = spellId === "Might" ? sourceRow.mightTargetCounts : sourceRow.aegisTargetCounts;
  for (const targetId of targetIds) {
    counts[targetId] = (counts[targetId] ?? 0) + 1;
  }
}

function decrementWardAtTurnEnd(
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
): void {
  if (!unit.ward) {
    return;
  }
  const nextTurns = Math.max(0, Math.floor(unit.ward.remainingTurns) - 1);
  unit.ward.remainingTurns = nextTurns;
  if (nextTurns <= 0) {
    unit.ward = null;
    events.push(log(`${unitLabelForLog(unit, unitKind)} ward expired`));
  }
}

function applyStageDelta(
  state: EngineState,
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  sourceKind: "gm" | "enemy" | "system",
  sourceId: string,
  stat: StageStat,
  delta: number,
  events: EngineEvent[],
  durationTurns?: number,
): boolean {
  const nextDuration = Math.max(1, Math.floor(durationTurns ?? STAGE_DURATION_TURNS));
  const change = applyStageContribution(target, stat, delta, nextDuration, { sourceKind, sourceId });
  if (!change) return false;
  events.push({
    type: "STAGE_CHANGED",
    sourceKind,
    sourceId,
    targetKind,
    targetId: targetKind === "gm" ? (target as GMUnitState).id : (target as EnemyUnitState).unitId,
    stat,
    delta: change.delta,
    stage: change.stage,
    remainingTurns: change.remainingTurns,
  });
  if (sourceKind === "gm") {
    const sourceGm = state.gms.find((gm) => gm.id === sourceId);
    if (sourceGm) {
      const summaryRow = ensureResultGmSummary(state.resultSummary, sourceGm, state.wave);
      if (delta > 0) {
        summaryRow.stageBuffsApplied += 1;
        state.resultSummary.stageBuffsApplied += 1;
      } else {
        summaryRow.stageDebuffsApplied += 1;
        state.resultSummary.stageDebuffsApplied += 1;
      }
    }
  }
  return true;
}

function decrementStageTimersAtTurnEnd(
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
  boundary: StageContributionBoundary,
): void {
  for (const change of decrementStageContributions(unit, boundary)) {
    events.push({
      type: "STAGE_CHANGED",
      sourceKind: "system",
      sourceId: "system",
      targetKind: unitKind,
      targetId: unitKind === "gm" ? (unit as GMUnitState).id : (unit as EnemyUnitState).unitId,
      stat: change.stat,
      delta: change.delta,
      stage: change.stage,
      remainingTurns: change.remainingTurns,
    });
  }
}

function decrementAilmentAtTurnEnd(
  state: EngineState,
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
): void {
  if (!unit.ailment || unit.ailment.remainingTurns == null) {
    return;
  }
  const nextTurns = Math.max(0, Math.floor(unit.ailment.remainingTurns) - 1);
  unit.ailment.remainingTurns = nextTurns;
  if (nextTurns <= 0) {
    removeAilment(state, unit, unitKind, "system", "system", "expired", events);
  }
}

function removeBind(
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
): boolean {
  if (!unit.bind) {
    return false;
  }
  unit.bind = null;
  events.push({
    type: "BIND_REMOVED",
    sourceKind: "system",
    sourceId: "system",
    targetKind: unitKind,
    targetId: unitKind === "gm" ? (unit as GMUnitState).id : (unit as EnemyUnitState).unitId,
    reason: "expired",
  });
  return true;
}

function decrementBindAtTurnEnd(
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
): void {
  if (!unit.bind) {
    return;
  }
  const nextTurns = Math.max(0, Math.floor(unit.bind.remainingTurns) - 1);
  unit.bind.remainingTurns = nextTurns;
  if (nextTurns <= 0) {
    removeBind(unit, unitKind, events);
  }
}

function processTurnEndDurations(
  state: EngineState,
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
  boundary: ActivationDurationBoundary,
): void {
  decrementStageTimersAtTurnEnd(
    unit,
    unitKind,
    events,
    boundary.stages,
  );
  if (unit.ward === boundary.ward) {
    decrementWardAtTurnEnd(unit, unitKind, events);
  }
  if (unit.ailment === boundary.ailment) {
    decrementAilmentAtTurnEnd(state, unit, unitKind, events);
  }
  if (unit.bind === boundary.bind) {
    decrementBindAtTurnEnd(unit, unitKind, events);
  }
}

function removeAilment(
  state: EngineState,
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  sourceKind: "gm" | "enemy" | "system",
  sourceId: string,
  reason: "cleanse" | "expired",
  events: EngineEvent[],
): boolean {
  if (!target.ailment) {
    return false;
  }
  const removed = target.ailment;
  target.ailment = null;
  const targetId = targetKind === "gm" ? (target as GMUnitState).id : (target as EnemyUnitState).unitId;
  events.push({
    type: "AILMENT_REMOVED",
    sourceKind,
    sourceId,
    targetKind,
    targetId,
    ailment: removed.type,
    reason,
  });
  if (reason === "cleanse" && sourceKind === "gm" && targetKind === "gm") {
    recordCleanseSuccess(state, sourceId, targetId);
  }
  events.push(log(`${targetKind === "gm" ? `GM#${(target as GMUnitState).slot}` : (target as EnemyUnitState).name} ${ailmentName(removed.type)} removed`));
  return true;
}

function applyAilment(
  state: EngineState,
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  sourceKind: "gm" | "enemy",
  sourceId: string,
  ailment: AilmentType,
  events: EngineEvent[],
  remainingTurns?: number | null,
): boolean {
  const targetId = targetKind === "gm" ? (target as GMUnitState).id : (target as EnemyUnitState).unitId;
  const targetLabel = unitLabelForLog(target, targetKind);
  if (target.ward?.ailmentKinds === "all" && (target.ward.remainingTurns ?? 0) > 0) {
    recordWardBlockedAilment(state, target.ward);
    events.push({
      type: "AILMENT_APPLIED",
      sourceKind,
      sourceId,
      targetKind,
      targetId,
      ailment,
      remainingTurns: remainingTurns ?? getAilmentDefaultTurns(ailment),
      success: false,
      reason: "blocked_by_ward",
    });
    events.push(log(`BLOCK ${ailmentName(ailment)} on ${targetLabel}`));
    return false;
  }
  if (target.ailment) {
    events.push({
      type: "AILMENT_APPLIED",
      sourceKind,
      sourceId,
      targetKind,
      targetId,
      ailment,
      remainingTurns: remainingTurns ?? getAilmentDefaultTurns(ailment),
      success: false,
      reason: "already_has_ailment",
    });
    events.push(log(`MISS ${ailmentName(ailment)} on ${targetLabel}`));
    return false;
  }
  if (ailment === "sleep") {
    state.resultSummary.sleepAttemptCount += 1;
    if (Math.random() >= getSleepLandingChance(state, targetKind)) {
      state.resultSummary.sleepChanceFailedCount += 1;
      events.push({
        type: "AILMENT_APPLIED",
        sourceKind,
        sourceId,
        targetKind,
        targetId,
        ailment,
        remainingTurns: remainingTurns ?? getAilmentDefaultTurns(ailment),
        success: false,
        reason: "chance_failed",
      });
      events.push(log(`MISS ${ailmentName(ailment)} on ${targetLabel}`));
      return false;
    }
    state.resultSummary.sleepSuccessCount += 1;
  }
  const turns = remainingTurns ?? getAilmentDefaultTurns(ailment);
  target.ailment = { type: ailment, remainingTurns: turns };
  events.push({
    type: "AILMENT_APPLIED",
    sourceKind,
    sourceId,
    targetKind,
    targetId,
    ailment,
    remainingTurns: turns,
    success: true,
  });
  if (sourceKind === "gm") {
    const sourceGm = state.gms.find((gm) => gm.id === sourceId);
    if (sourceGm) {
      const sourceRow = ensureResultGmSummary(state.resultSummary, sourceGm, state.wave);
      sourceRow.ailmentsInflicted += 1;
      state.resultSummary.ailmentsInflicted += 1;
    }
  }
  if (targetKind === "gm") {
    const targetGm = state.gms.find((gm) => gm.id === targetId);
    if (targetGm) {
      const targetRow = ensureResultGmSummary(state.resultSummary, targetGm, state.wave);
      targetRow.ailmentsSuffered += 1;
      state.resultSummary.ailmentsSuffered += 1;
    }
  }
  events.push(log(`${targetLabel} afflicted with ${ailmentName(ailment)}`));
  return true;
}

function applyBind(
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  sourceKind: "gm" | "enemy",
  sourceId: string,
  events: EngineEvent[],
  remainingTurns: number,
): boolean {
  const turns = Math.max(1, Math.floor(remainingTurns));
  target.bind = { remainingTurns: turns };
  events.push({
    type: "BIND_APPLIED",
    sourceKind,
    sourceId,
    targetKind,
    targetId: targetKind === "gm" ? (target as GMUnitState).id : (target as EnemyUnitState).unitId,
    remainingTurns: turns,
  });
  return true;
}

function processTurnStartAilment(
  state: EngineState,
  unit: GMUnitState | EnemyUnitState,
  unitKind: "gm" | "enemy",
  events: EngineEvent[],
) : { skippedReason: "revive_lock" | "sleep" | null; died: boolean } {
  const unitLabel = unitKind === "gm" ? `GM#${(unit as GMUnitState).slot}` : (unit as EnemyUnitState).name;
  const unitId = unitKind === "gm" ? (unit as GMUnitState).id : (unit as EnemyUnitState).unitId;

  if (unit.skipNextAct) {
    unit.skipNextAct = false;
    return { skippedReason: "revive_lock", died: false };
  }

  const skippedReason = unit.ailment?.type === "sleep" ? "sleep" : null;

  if (unit.ailment?.type === "poison") {
    const maxHp = unitKind === "gm" ? (unit as GMUnitState).hpMax : (unit as EnemyUnitState).maxHp;
    const baseTick = Math.max(1, Math.ceil(maxHp * POISON_TICK_RATE));
    const tick = unitKind === "gm" ? applyIncomingDamageTakenMultiplier(state, baseTick) : baseTick;
    const preHp = unit.hp;
    recordOverkill(ensureBattleWaveMetrics(state), preHp, tick);
    unit.hp = Math.max(0, unit.hp - tick);
    events.push({ type: "AILMENT_TICK", targetKind: unitKind, targetId: unitId, ailment: "poison", amount: tick });
    events.push(log(`${unitLabel} takes ${tick} poison damage`));
    if (unitKind === "gm") {
      recordEnemyHitOnGm(state, unitId, tick);
    }
    if (unit.hp <= 0) {
      unit.hp = 0;
      unit.alive = false;
      if (unitKind === "gm") {
        recordFirstGmDeath(state, unit as GMUnitState);
        events.push({ type: "UNIT_DIED", unitKind, unitId });
        events.push(log(`${unitLabel} was defeated`));
        recordDirectDefeatCauseIfAllDown(state, {
          kind: "poison",
          sourceName: "Poison",
          targetGm: unit as GMUnitState,
          detail: "Poison tick at turn start",
        });
      } else {
        onEnemyKilled(state, unit as EnemyUnitState, events);
      }
      return { skippedReason, died: true };
    }
  }

  return { skippedReason, died: false };
}

function chooseAllyTargetForSupport(state: EngineState, caster: GMUnitState, supportMode: boolean): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  const pool = supportMode ? candidates : candidates.filter((gm) => gm.id === caster.id);
  if (pool.length === 0) {
    return null;
  }
  pool.sort((a, b) => {
    const aRatio = a.hpMax > 0 ? a.hp / a.hpMax : 0;
    const bRatio = b.hpMax > 0 ? b.hp / b.hpMax : 0;
    if (aRatio !== bRatio) return aRatio - bRatio;
    if (a.hp !== b.hp) return a.hp - b.hp;
    return a.slot - b.slot;
  });
  return pool[0] ?? null;
}

function chooseSelfGmTarget(state: EngineState, caster: GMUnitState): GMUnitState | null {
  return state.gms.find((gm) => gm.id === caster.id) ?? null;
}

function compareNextActionValueForGm(a: GMUnitState, b: GMUnitState): number {
  if (a.ct !== b.ct) {
    return b.ct - a.ct;
  }
  const spdA = getEffectiveGmSpd(a);
  const spdB = getEffectiveGmSpd(b);
  if (spdA !== spdB) {
    return spdB - spdA;
  }
  return a.slot - b.slot;
}

function compareNextActionValueForEnemy(a: EnemyUnitState, b: EnemyUnitState): number {
  if (a.ct !== b.ct) {
    return b.ct - a.ct;
  }
  const spdA = getEffectiveEnemySpd(a);
  const spdB = getEffectiveEnemySpd(b);
  if (spdA !== spdB) {
    return spdB - spdA;
  }
  return a.unitId.localeCompare(b.unitId);
}

function usesAllySupportTargeting(style: GMStyle): boolean {
  return style === "tank" || style === "healer" || style === "buffer";
}

function routineHealThresholdForStyle(style: GMStyle): number {
  switch (style) {
    case "healer":
      return 0.7;
    case "buffer":
      return 0.55;
    case "tank":
      return 0.5;
    default:
      return GM_HEAL_TRIGGER_HP_RATIO;
  }
}

function preferGuardFallback(style: GMStyle): boolean {
  return style === "tank";
}

function chooseHighestAtkAlly(state: EngineState, caster: GMUnitState, supportMode: boolean): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  const pool = supportMode ? candidates : candidates.filter((gm) => gm.id === caster.id);
  const usePool = pool.length > 0 ? pool : candidates;
  usePool.sort((a, b) => {
    const atkA = getEffectiveGmAtk(a);
    const atkB = getEffectiveGmAtk(b);
    if (atkA !== atkB) {
      return atkB - atkA;
    }
    return compareNextActionValueForGm(a, b);
  });
  return usePool[0] ?? null;
}

function chooseHighestNextActionValueAlly(
  state: EngineState,
  caster: GMUnitState,
  supportMode: boolean,
  preferUnwarded = false,
): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  const pool = supportMode ? candidates : candidates.filter((gm) => gm.id === caster.id);
  const usePool = pool.length > 0 ? pool : candidates;
  const preferred =
    preferUnwarded
      ? usePool.filter((gm) => !gm.ward || (gm.ward.remainingTurns ?? 0) <= 0)
      : usePool;
  const finalPool = preferred.length > 0 ? preferred : usePool;
  finalPool.sort(compareNextActionValueForGm);
  return finalPool[0] ?? null;
}

function chooseLowestMpRatioAlly(state: EngineState, caster: GMUnitState, supportMode = true): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  const pool = supportMode ? candidates : candidates.filter((gm) => gm.id === caster.id);
  const usePool = pool.length > 0 ? pool : candidates;
  usePool.sort((a, b) => {
    const aRatio = a.mpMax > 0 ? a.mp / a.mpMax : 1;
    const bRatio = b.mpMax > 0 ? b.mp / b.mpMax : 1;
    if (aRatio !== bRatio) {
      return aRatio - bRatio;
    }
    const aMissing = Math.max(0, a.mpMax - a.mp);
    const bMissing = Math.max(0, b.mpMax - b.mp);
    if (aMissing !== bMissing) {
      return bMissing - aMissing;
    }
    return compareNextActionValueForGm(a, b);
  });
  return usePool[0] ?? null;
}

function chooseHighestAtkEnemy(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const atkA = getEffectiveEnemyAtk(a);
    const atkB = getEffectiveEnemyAtk(b);
    if (atkA !== atkB) {
      return atkB - atkA;
    }
    return compareNextActionValueForEnemy(a, b);
  });
  return candidates[0] ?? null;
}

function chooseHighestNextActionValueEnemy(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort(compareNextActionValueForEnemy);
  return candidates[0] ?? null;
}

function positiveStageTurnsRemaining(
  unit: Pick<GMUnitState | EnemyUnitState, "stages" | "stageTimers" | "stageContributions">,
  stat: StageStat,
): number {
  return getPositiveStageTurnsRemaining(unit, stat);
}

function unitHpRatio(unit: Pick<GMUnitState, "hp" | "hpMax"> | Pick<EnemyUnitState, "hp" | "maxHp">): number {
  const max = "hpMax" in unit ? unit.hpMax : unit.maxHp;
  return max > 0 ? unit.hp / max : 0;
}

function hasActiveWard(unit: Pick<GMUnitState | EnemyUnitState, "ward">): boolean {
  return !!unit.ward && (unit.ward.remainingTurns ?? 0) > 0;
}

function scoreAegisTargetNeed(
  target: Pick<GMUnitState, "id" | "style" | "hp" | "hpMax" | "shieldUntilAct" | "guardUntilAct" | "stages">,
  context: { focusCounts: Map<string, number>; focusThreat: boolean },
): number {
  if (target.shieldUntilAct || target.guardUntilAct || target.stages.def > 0) {
    return 0;
  }
  const hpRatio = unitHpRatio(target);
  const focusOnTarget = context.focusCounts.get(target.id) ?? 0;
  if (focusOnTarget >= GM_FOCUS_THREAT_COUNT) {
    return 95;
  }
  if (focusOnTarget >= 1 && hpRatio < 0.75) {
    return 75;
  }
  if (hpRatio < 0.45) {
    return 70;
  }
  if (context.focusThreat && target.style === "tank") {
    return 60;
  }
  if (target.style === "tank" && hpRatio < 0.65) {
    return 45;
  }
  return 0;
}

function isAllyBuffSpell(spell: Pick<SpellDef, "target" | "effectKind">): boolean {
  return (
    (spell.target === "ally_single" || spell.target === "ally_all") &&
    (spell.effectKind === "shield" || spell.effectKind === "modify_stage" || spell.effectKind === "ward")
  );
}

function scoreGmBuffSpellNeed(
  state: EngineState,
  caster: GMUnitState,
  spell: Pick<SpellDef, "id" | "target" | "effectKind">,
  supportMode: boolean,
  context: { focusCounts: Map<string, number>; focusThreat: boolean; enemyAilmentPressure: boolean },
): number {
  if (!isAllyBuffSpell(spell)) {
    return 0;
  }
  const target = chooseGmBuffSpellTarget(state, caster, spell as SpellDef, supportMode);
  if (!target) {
    return 0;
  }
  switch (spell.id) {
    case "Might": {
      const remaining = positiveStageTurnsRemaining(target, "atk");
      if (target.stages.atk >= 1 && remaining > 1) {
        return 0;
      }
      return remaining <= 1 ? 80 : 20;
    }
    case "Haste": {
      const remaining = positiveStageTurnsRemaining(target, "spd");
      if (target.stages.spd >= 1 && remaining > 1) {
        return 0;
      }
      return remaining <= 1 ? 75 : 15;
    }
    case "Ward": {
      if (!context.enemyAilmentPressure) {
        return 0;
      }
      return hasActiveWard(target) ? 0 : 90;
    }
    case "Aegis": {
      return scoreAegisTargetNeed(target, context);
    }
    default:
      return 0;
  }
}

function chooseBestGmBuffSpell(
  state: EngineState,
  caster: GMUnitState,
  spells: Array<Pick<SpellDef, "id" | "target" | "effectKind" | "mpCost">>,
  supportMode: boolean,
  context: { focusCounts: Map<string, number>; focusThreat: boolean; enemyAilmentPressure: boolean },
): SpellId | null {
  let bestId: SpellId | null = null;
  let bestScore = 0;
  let bestMp = Number.POSITIVE_INFINITY;
  for (const spell of spells) {
    const score = scoreGmBuffSpellNeed(state, caster, spell, supportMode, context);
    if (score <= 0) {
      continue;
    }
    if (score > bestScore || (score === bestScore && spell.mpCost < bestMp)) {
      bestId = spell.id;
      bestScore = score;
      bestMp = spell.mpCost;
    }
  }
  return bestId;
}

function scoreGmAilmentSpellNeed(
  state: EngineState,
  caster: GMUnitState,
  spell: Pick<SpellDef, "id" | "ailment">,
): number {
  if (!spell.ailment) {
    return 0;
  }
  const target = chooseGmAilmentTargetEnemy(state, spell.ailment);
  if (!target) {
    return 0;
  }
  const hpRatio = unitHpRatio(target);
  switch (spell.ailment) {
    case "silence": {
      const magicThreat = (target.cleanseAilments?.length ?? 0) > 0 || target.mp >= AILMENT_MP_COST;
      if (!magicThreat) {
        return 0;
      }
      return target.ct >= 0.6 ? 90 : 75;
    }
    case "sleep": {
      if (hpRatio <= 0.4) {
        return 0;
      }
      return target.ct >= 0.6 ? 70 : 50;
    }
    case "poison": {
      if (caster.style === "scout") {
        if (hpRatio < GM_SCOUT_POISON_MIN_HP_RATIO || target.hp < GM_SCOUT_POISON_MIN_TARGET_HP) {
          return 0;
        }
        return target.ct >= 0.6 ? 60 : 50;
      }
      if (hpRatio < 0.5) {
        return 0;
      }
      if (hpRatio >= 0.8) {
        return 65;
      }
      if (livingEnemies(state).length >= 2) {
        return 35;
      }
      return 0;
    }
    default:
      return 0;
  }
}

function chooseBestGmAilmentSpell(
  state: EngineState,
  caster: GMUnitState,
  spells: Array<Pick<SpellDef, "id" | "ailment" | "mpCost">>,
): SpellId | null {
  let bestId: SpellId | null = null;
  let bestScore = 0;
  let bestMp = Number.POSITIVE_INFINITY;
  for (const spell of spells) {
    const score = scoreGmAilmentSpellNeed(state, caster, spell);
    if (score <= 0) {
      continue;
    }
    if (score > bestScore || (score === bestScore && spell.mpCost < bestMp)) {
      bestId = spell.id;
      bestScore = score;
      bestMp = spell.mpCost;
    }
  }
  return bestId;
}

function chooseSpellTagByStyle(style: GMStyle): "offensive" | "offensive_aoe" | "heal" | "buff" {
  const table =
    style === "striker"
      ? [
          { tag: "offensive" as const, weight: 55 },
          { tag: "offensive_aoe" as const, weight: 15 },
          { tag: "heal" as const, weight: 5 },
          { tag: "buff" as const, weight: 25 },
        ]
      : style === "caster"
        ? [
            { tag: "offensive" as const, weight: 25 },
            { tag: "offensive_aoe" as const, weight: 55 },
            { tag: "heal" as const, weight: 5 },
            { tag: "buff" as const, weight: 15 },
          ]
        : style === "tank"
          ? [
              { tag: "offensive" as const, weight: 10 },
              { tag: "offensive_aoe" as const, weight: 5 },
              { tag: "heal" as const, weight: 25 },
              { tag: "buff" as const, weight: 60 },
            ]
          : style === "healer"
            ? [
                { tag: "offensive" as const, weight: 5 },
                { tag: "offensive_aoe" as const, weight: 0 },
                { tag: "heal" as const, weight: 60 },
                { tag: "buff" as const, weight: 35 },
              ]
            : style === "buffer"
              ? [
                  { tag: "offensive" as const, weight: 5 },
                  { tag: "offensive_aoe" as const, weight: 0 },
                  { tag: "heal" as const, weight: 20 },
                  { tag: "buff" as const, weight: 75 },
                ]
              : style === "debuffer"
                ? [
                    { tag: "offensive" as const, weight: 55 },
                    { tag: "offensive_aoe" as const, weight: 0 },
                    { tag: "heal" as const, weight: 0 },
                    { tag: "buff" as const, weight: 45 },
                  ]
                : [
                    { tag: "offensive" as const, weight: 40 },
                    { tag: "offensive_aoe" as const, weight: 0 },
                    { tag: "heal" as const, weight: 0 },
                    { tag: "buff" as const, weight: 60 },
                  ];
  const total = table.reduce((sum, row) => sum + row.weight, 0);
  let r = Math.random() * total;
  for (const row of table) {
    r -= row.weight;
    if (r <= 0) {
      return row.tag;
    }
  }
  return table[table.length - 1]?.tag ?? "offensive";
}

function chooseHighestPriorityWardSpell(
  spells: Array<Pick<SpellDef, "id" | "effectKind" | "target">>,
): SpellId | null {
  const aoeWard = spells.find((spell) => spell.effectKind === "ward" && spell.target === "ally_all");
  if (aoeWard) {
    return aoeWard.id;
  }
  const singleWard = spells.find((spell) => spell.effectKind === "ward");
  return singleWard?.id ?? null;
}

function selectHighestPowerSpell(
  spells: Array<Pick<SpellDef, "id" | "mpCost" | "mult">>,
): SpellId | null {
  if (spells.length <= 0) {
    return null;
  }
  let best = spells[0];
  for (let i = 1; i < spells.length; i += 1) {
    const candidate = spells[i];
    const bestMult = best.mult ?? 0;
    const candidateMult = candidate.mult ?? 0;
    if (candidateMult > bestMult || (candidateMult === bestMult && candidate.mpCost < best.mpCost)) {
      best = candidate;
    }
  }
  return best.id;
}

function countEnemyFocusByGmId(state: Pick<EngineState, "enemyUnits">): Map<string, number> {
  const counts = new Map<string, number>();
  for (const enemy of state.enemyUnits) {
    if (!enemy.alive || enemy.hp <= 0 || !enemy.lastTargetGmId) {
      continue;
    }
    counts.set(enemy.lastTargetGmId, (counts.get(enemy.lastTargetGmId) ?? 0) + 1);
  }
  return counts;
}

function chooseGmSpellToCast(state: EngineState, gm: GMUnitState): SpellId | null {
  const policy = getBattleTacticPolicy(state.battleTactic);
  const affordable = gm.spellIds
    .map((id) => getSpellDef(id))
    .filter((spell): spell is SpellDef => {
      if (!spell || gm.mp < spell.mpCost) {
        return false;
      }
      return true;
    });
  const aliveEnemies = livingEnemies(state);
  const aliveAllies = livingGms(state);
  const supportMode = usesAllySupportTargeting(gm.style);
  const minAllyHpRatio =
    aliveAllies.length > 0
      ? aliveAllies.reduce((min, ally) => Math.min(min, ally.hpMax > 0 ? ally.hp / ally.hpMax : 0), 1)
      : 0;
  const alliesNeedCleanse = aliveAllies.some((ally) => !!ally.ailment);
  const available = affordable.filter((spell) => {
    const emergency =
      (spell.effectKind === "cleanse_ailment" && alliesNeedCleanse) ||
      (spell.effectKind === "heal" && minAllyHpRatio < GM_HEAL_TRIGGER_HP_RATIO);
    return canSpendNativeSpellMp(gm.mp, gm.mpMax, spell.mpCost, state.battleTactic, emergency);
  });
  if (available.length === 0) {
    return null;
  }
  const healThreshold = Math.min(
    0.95,
    Math.max(0.05, routineHealThresholdForStyle(gm.style) + policy.healThresholdDelta),
  );
  const hasOtherAllyNeedSupport = aliveAllies.some(
    (ally) =>
      ally.id !== gm.id &&
      ally.hpMax > 0 &&
      ally.hp / ally.hpMax < Math.max(GM_SUPPORT_TARGET_HP_RATIO, healThreshold),
  );
  const hasFinisherTarget = aliveEnemies.some(
    (enemy) => enemy.maxHp > 0 && enemy.hp / enemy.maxHp <= policy.finisherHpRatio,
  );
  const focusCounts = countEnemyFocusByGmId(state);
  const focusOnCaster = focusCounts.get(gm.id) ?? 0;
  const focusMax = Math.max(0, ...focusCounts.values());
  const focusThreat = focusOnCaster >= GM_FOCUS_THREAT_COUNT || focusMax >= GM_FOCUS_THREAT_COUNT;
  const enemyAilmentPressure =
    state.wave >= ENEMY_AILMENT_UNLOCK_WAVE &&
    aliveEnemies.some((enemy) => (enemy.ailmentSkillKinds?.length ?? 0) > 0);

  const offensivePool = available.filter((spell) => spell.effectKind === "damage" && spell.target === "enemy_single");
  const aoePool = available.filter((spell) => spell.effectKind === "damage" && spell.target === "enemy_all");
  const healPool = available.filter((spell) => spell.effectKind === "heal");
  const allyBuffPool = available.filter((spell) => isAllyBuffSpell(spell));
  const cleansePool = available.filter((spell) => spell.effectKind === "cleanse_ailment");
  const ailmentPool = available.filter((spell) => spell.effectKind === "inflict_ailment");
  const alliesNeedWard = aliveAllies.some((ally) => !ally.ward || (ally.ward.remainingTurns ?? 0) <= 0);
  const enemiesCanBeAfflicted = aliveEnemies.some((enemy) => !enemy.ailment);
  const stylePrefersAilment = gm.style === "debuffer" || gm.style === "scout";
  const stylePrefersAoe = gm.style === "caster";
  const stylePrefersBuff = gm.style === "tank" || gm.style === "healer" || gm.style === "buffer";
  const buffChoiceContext = { focusCounts, focusThreat, enemyAilmentPressure };

  if (alliesNeedCleanse) {
    const cleanse = selectHighestPowerSpell(cleansePool);
    if (cleanse) {
      return cleanse;
    }
  }

  if (supportMode && hasOtherAllyNeedSupport) {
    if (minAllyHpRatio < healThreshold) {
      const heal = selectHighestPowerSpell(healPool);
      if (heal) {
        return heal;
      }
    }
    if ((gm.style === "healer" || gm.style === "buffer") && enemyAilmentPressure && alliesNeedWard) {
      const ward = chooseHighestPriorityWardSpell(allyBuffPool);
      if (ward) {
        return ward;
      }
    }
    if (focusThreat) {
      const buff = chooseBestGmBuffSpell(state, gm, allyBuffPool, supportMode, buffChoiceContext);
      if (buff) {
        return buff;
      }
    }
    if (gm.style === "buffer" || gm.style === "tank") {
      const buff = chooseBestGmBuffSpell(state, gm, allyBuffPool, supportMode, buffChoiceContext);
      if (buff) {
        return buff;
      }
    }
  }

  if (minAllyHpRatio < GM_HEAL_TRIGGER_HP_RATIO) {
    const heal = selectHighestPowerSpell(healPool);
    if (heal) {
      return heal;
    }
  }

  if (canGmGuaranteeBasicKill(state, gm)) {
    return null;
  }

  if (hasFinisherTarget && policy.preferOffenseAtFinisher) {
    return selectHighestPowerSpell(offensivePool);
  }

  if (enemiesCanBeAfflicted && policy.preferControl) {
    const control = chooseBestGmAilmentSpell(state, gm, ailmentPool);
    if (control) {
      return control;
    }
  }

  if (policy.preferDefensiveSupport && alliesNeedWard) {
    const ward = chooseHighestPriorityWardSpell(allyBuffPool);
    if (ward) {
      return ward;
    }
  }

  if (stylePrefersBuff && focusThreat) {
    const buff = chooseBestGmBuffSpell(state, gm, allyBuffPool, supportMode, buffChoiceContext);
    if (buff) {
      return buff;
    }
  }

  if ((gm.style === "healer" || gm.style === "buffer") && enemyAilmentPressure && alliesNeedWard) {
    const ward = chooseHighestPriorityWardSpell(allyBuffPool);
    if (ward) {
      return ward;
    }
  }

  if (enemiesCanBeAfflicted && stylePrefersAilment) {
    const ailment = chooseBestGmAilmentSpell(state, gm, ailmentPool);
    if (ailment) {
      return ailment;
    }
  }

  if (stylePrefersAoe && aliveEnemies.length >= GM_AOE_ENEMY_COUNT_MIN) {
    const aoe = selectHighestPowerSpell(aoePool);
    if (aoe) {
      return aoe;
    }
  }

  if (hasFinisherTarget) {
    const finisher = selectHighestPowerSpell(offensivePool);
    if (finisher) {
      return finisher;
    }
  }

  if (!stylePrefersAoe && aliveEnemies.length >= GM_AOE_ENEMY_COUNT_MIN) {
    const aoe = selectHighestPowerSpell(aoePool);
    if (aoe) {
      return aoe;
    }
  }

  const offensive = selectHighestPowerSpell(offensivePool);
  if (offensive) {
    return offensive;
  }

  const preferredTag = chooseSpellTagByStyle(gm.style);
  const usefulAvailable = available.filter((spell) => {
    if (spell.effectKind === "cleanse_ailment") {
      return alliesNeedCleanse;
    }
    if (isAllyBuffSpell(spell)) {
      return scoreGmBuffSpellNeed(state, gm, spell, supportMode, buffChoiceContext) > 0;
    }
    if (spell.effectKind === "inflict_ailment") {
      return scoreGmAilmentSpellNeed(state, gm, spell) > 0;
    }
    if (spell.tag === "offensive_aoe") {
      return aliveEnemies.length >= GM_AOE_ENEMY_COUNT_MIN;
    }
    if (spell.tag === "heal") {
      return minAllyHpRatio < healThreshold;
    }
    if (spell.effectKind === "ward") {
      return alliesNeedWard;
    }
    return true;
  });
  if (usefulAvailable.length <= 0) {
    return null;
  }
  const fallbackPool = usefulAvailable;
  const sameTag = fallbackPool.filter((spell) => spell.tag === preferredTag);
  const pool = sameTag.length > 0 ? sameTag : fallbackPool;
  const index = Math.floor(Math.random() * pool.length);
  return pool[index]?.id ?? null;
}

function chooseEnemyDebuffTarget(state: EngineState, enemy?: EnemyUnitState): GMUnitState | null {
  if (enemy) {
    const locked = consumeLockedEnemyTargetGm(state, enemy);
    if (locked) {
      return locked;
    }
  }
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const atkA = getEffectiveGmAtk(a);
    const atkB = getEffectiveGmAtk(b);
    if (atkA !== atkB) {
      return atkB - atkA;
    }
    const aRatio = a.hpMax > 0 ? a.hp / a.hpMax : 0;
    const bRatio = b.hpMax > 0 ? b.hp / b.hpMax : 0;
    if (aRatio !== bRatio) {
      return aRatio - bRatio;
    }
    return a.slot - b.slot;
  });
  return candidates[0] ?? null;
}

function chooseGmBuffSpellTarget(
  state: EngineState,
  caster: GMUnitState,
  spell: SpellDef,
  supportMode: boolean,
): GMUnitState | null {
  if (!supportMode) {
    return livingGms(state).find((gm) => gm.id === caster.id) ?? null;
  }
  switch (spell.id) {
    case "Aegis": {
      const candidates = livingGms(state);
      if (candidates.length <= 0) {
        return null;
      }
      const focusCounts = countEnemyFocusByGmId(state);
      const focusMax = Math.max(0, ...focusCounts.values());
      const context = {
        focusCounts,
        focusThreat: focusMax >= GM_FOCUS_THREAT_COUNT,
      };
      let bestTarget: GMUnitState | null = null;
      let bestScore = 0;
      for (const candidate of candidates) {
        const score = scoreAegisTargetNeed(candidate, context);
        if (score <= 0) {
          continue;
        }
        if (!bestTarget) {
          bestTarget = candidate;
          bestScore = score;
          continue;
        }
        const focusCmp = (focusCounts.get(candidate.id) ?? 0) - (focusCounts.get(bestTarget.id) ?? 0);
        const hpCmp = unitHpRatio(bestTarget) - unitHpRatio(candidate);
        const turnCmp = compareNextActionValueForGm(candidate, bestTarget);
        if (
          score > bestScore ||
          (score === bestScore && focusCmp > 0) ||
          (score === bestScore && focusCmp === 0 && hpCmp > 0) ||
          (score === bestScore && focusCmp === 0 && hpCmp === 0 && turnCmp < 0)
        ) {
          bestTarget = candidate;
          bestScore = score;
        }
      }
      return bestTarget;
    }
    case "Might":
      return chooseHighestAtkAlly(state, caster, true);
    case "Haste":
      return chooseHighestNextActionValueAlly(state, caster, true);
    case "Ward":
      return chooseHighestNextActionValueAlly(state, caster, true, true);
    default:
      return chooseAllyTargetForSupport(state, caster, true);
  }
}

function chooseEnemyDebuffSpellTarget(state: EngineState, spell: SpellDef): EnemyUnitState | null {
  switch (spell.id) {
    case "Enfeeble":
      return chooseHighestAtkEnemy(state);
    case "Slow":
      return chooseHighestNextActionValueEnemy(state);
    default:
      return chooseGmAttackTargetEnemy(state);
  }
}

function getAilmentPriority(type: AilmentType): number {
  if (type === "sleep") return 3;
  if (type === "silence") return 2;
  return 1;
}

function hasSpellCardInCarriage(state: EngineState, gm: GMUnitState): boolean {
  const carriage = getCarriageForGm(state, gm);
  if (!carriage) {
    return false;
  }
  for (const cardInstanceId of carriage.slots) {
    if (!cardInstanceId) {
      continue;
    }
    const instance = getInventoryCardById(state, cardInstanceId);
    if (!instance) {
      continue;
    }
    const cardDef = CARD_DEFS[instance.cardId];
    if (cardDef?.effectKind === "spell") {
      return true;
    }
  }
  return false;
}

function isMagicDependentGm(state: EngineState, gm: GMUnitState): boolean {
  return gm.spellIds.length > 0 || hasSpellCardInCarriage(state, gm);
}

function chooseEnemyAilmentTarget(state: EngineState, ailment: AilmentType, enemy?: EnemyUnitState): GMUnitState | null {
  if (enemy) {
    const locked = consumeLockedEnemyTargetGm(state, enemy);
    if (locked) {
      return locked;
    }
  }
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  if (ailment === "silence") {
    const preferred = candidates.filter((gm) => isMagicDependentGm(state, gm));
    const pool = preferred.length > 0 ? preferred : candidates;
    pool.sort((a, b) => {
      const aRatio = a.hpMax > 0 ? a.hp / a.hpMax : 0;
      const bRatio = b.hpMax > 0 ? b.hp / b.hpMax : 0;
      if (aRatio !== bRatio) return aRatio - bRatio;
      return a.slot - b.slot;
    });
    return pool[0] ?? null;
  }
  if (ailment === "sleep") {
    const target = chooseEnemyDebuffTarget({ ...state, gms: candidates });
    return target ?? candidates[0] ?? null;
  }
  return chooseEnemyAttackTargetGmMinHpRatio({ ...state, gms: candidates });
}

function chooseGmAilmentTargetEnemy(state: EngineState, ailment: AilmentType): EnemyUnitState | null {
  const candidates = livingEnemies(state).filter((enemy) => !enemy.ailment);
  if (candidates.length <= 0) {
    return null;
  }
  const compareTacticSupport = (a: EnemyUnitState, b: EnemyUnitState): number =>
    state.battleTactic === "disrupt"
      ? Number(isEnemySupportLike(b)) - Number(isEnemySupportLike(a))
      : 0;
  if (ailment === "silence") {
    const preferred = candidates.filter((enemy) => (enemy.cleanseAilments?.length ?? 0) > 0 || enemy.mp >= AILMENT_MP_COST);
    const pool = preferred.length > 0 ? preferred : candidates;
    pool.sort((a, b) => {
      const supportCmp = compareTacticSupport(a, b);
      if (supportCmp !== 0) return supportCmp;
      const turnCmp = compareNextActionValueForEnemy(a, b);
      if (turnCmp !== 0) return turnCmp;
      const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
      const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
      if (aRatio !== bRatio) return bRatio - aRatio;
      return a.unitId.localeCompare(b.unitId);
    });
    return pool[0] ?? null;
  }
  if (ailment === "sleep") {
    candidates.sort((a, b) => {
      const supportCmp = compareTacticSupport(a, b);
      if (supportCmp !== 0) return supportCmp;
      const turnCmp = compareNextActionValueForEnemy(a, b);
      if (turnCmp !== 0) return turnCmp;
      const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
      const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
      if (aRatio !== bRatio) return bRatio - aRatio;
      return a.unitId.localeCompare(b.unitId);
    });
    return candidates[0] ?? null;
  }
  if (ailment === "poison") {
    candidates.sort((a, b) => {
      const supportCmp = compareTacticSupport(a, b);
      if (supportCmp !== 0) return supportCmp;
      const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
      const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
      if (aRatio !== bRatio) return bRatio - aRatio;
      const turnCmp = compareNextActionValueForEnemy(a, b);
      if (turnCmp !== 0) return turnCmp;
      return a.unitId.localeCompare(b.unitId);
    });
    return candidates[0] ?? null;
  }
  candidates.sort((a, b) => {
    const supportCmp = compareTacticSupport(a, b);
    if (supportCmp !== 0) return supportCmp;
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (aRatio !== bRatio) return aRatio - bRatio;
    return a.unitId.localeCompare(b.unitId);
  });
  return candidates[0] ?? null;
}

function chooseGmBindTargetEnemy(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length <= 0) {
    return null;
  }
  const unbound = candidates.filter((enemy) => !hasActiveBind(enemy));
  const pool = unbound.length > 0 ? unbound : candidates;
  pool.sort((a, b) => {
    if (state.battleTactic === "disrupt") {
      const supportCmp = Number(isEnemySupportLike(b)) - Number(isEnemySupportLike(a));
      if (supportCmp !== 0) return supportCmp;
    }
    const turnCmp = compareNextActionValueForEnemy(a, b);
    if (turnCmp !== 0) return turnCmp;
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (aRatio !== bRatio) return bRatio - aRatio;
    return a.unitId.localeCompare(b.unitId);
  });
  return pool[0] ?? null;
}

function chooseEnemyAllyCleanseTarget(state: EngineState, cleanser: EnemyUnitState): EnemyUnitState | null {
  const allowed = cleanser.cleanseAilments ?? [];
  const candidates = livingEnemies(state).filter((enemy) => {
    if (!enemy.ailment) return false;
    return allowed.length <= 0 || allowed.includes(enemy.ailment.type);
  });
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const ap = a.ailment ? getAilmentPriority(a.ailment.type) : 0;
    const bp = b.ailment ? getAilmentPriority(b.ailment.type) : 0;
    if (ap !== bp) return bp - ap;
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (aRatio !== bRatio) return aRatio - bRatio;
    return a.unitId.localeCompare(b.unitId);
  });
  return candidates[0] ?? null;
}

function getAvailableEnemySpells(enemy: EnemyUnitState): SpellDef[] {
  const spellIds = enemy.spellIds ?? [];
  return spellIds
    .map((id) => getSpellDef(id))
    .filter((spell): spell is SpellDef => !!spell && enemy.mp >= spell.mpCost);
}

function isEnemyBuffSpell(spell: SpellDef): boolean {
  return (
    (spell.effectKind === "modify_stage" && spell.target === "ally_single" && (spell.stageDelta ?? 0) > 0) ||
    spell.effectKind === "ward"
  );
}

function isEnemyDefensiveSpell(spell: SpellDef): boolean {
  return spell.id === "Aegis" || spell.effectKind === "ward";
}

function chooseEnemyRoleSpell(
  state: EngineState,
  enemy: EnemyUnitState,
  family: EnemyActionChoice,
  canUseAoe: boolean,
): SpellId | null {
  const available = getAvailableEnemySpells(enemy);
  if (available.length <= 0) {
    return null;
  }
  switch (family) {
    case "heal": {
      if (!chooseEnemyAllyHealTarget(state)) {
        return null;
      }
      const pool = available.filter((spell) => spell.effectKind === "heal");
      return selectHighestPowerSpell(pool);
    }
    case "buff": {
      const pool = available.filter((spell) => isEnemyBuffSpell(spell) && !isEnemyDefensiveSpell(spell));
      const might = pool.find((spell) => spell.id === "Might");
      if (might && chooseEnemyBuffSpellTarget(state, enemy, might)) {
        return might.id;
      }
      const haste = pool.find((spell) => spell.id === "Haste");
      if (haste && chooseEnemyBuffSpellTarget(state, enemy, haste)) {
        return haste.id;
      }
      const ward = chooseHighestPriorityWardSpell(pool);
      if (ward) {
        const wardSpell = getSpellDef(ward);
        if (wardSpell && chooseEnemyBuffSpellTarget(state, enemy, wardSpell)) {
          return ward;
        }
      }
      return pool[0]?.id ?? null;
    }
    case "defensive": {
      const pool = available.filter((spell) => isEnemyDefensiveSpell(spell));
      const aegis = pool.find((spell) => spell.id === "Aegis");
      if (aegis && chooseEnemyDefensiveSpellTarget(state, enemy, aegis)) {
        return aegis.id;
      }
      const ward = chooseHighestPriorityWardSpell(pool);
      if (ward) {
        const wardSpell = getSpellDef(ward);
        if (wardSpell && chooseEnemyDefensiveSpellTarget(state, enemy, wardSpell)) {
          return ward;
        }
      }
      return pool[0]?.id ?? null;
    }
    case "debuff": {
      const pool = available.filter(
        (spell) => spell.effectKind === "modify_stage" && spell.target === "enemy_single" && (spell.stageDelta ?? 0) < 0,
      );
      const slow = pool.find((spell) => spell.id === "Slow");
      if (slow && chooseEnemyDebuffSpellTargetGm(state, enemy, slow)) {
        return slow.id;
      }
      const enfeeble = pool.find((spell) => spell.id === "Enfeeble");
      if (enfeeble && chooseEnemyDebuffSpellTargetGm(state, enemy, enfeeble)) {
        return enfeeble.id;
      }
      return pool[0]?.id ?? null;
    }
    case "aoe": {
      if (!canUseAoe) {
        return null;
      }
      const pool = available.filter((spell) => spell.effectKind === "damage" && spell.target === "enemy_all");
      return selectHighestPowerSpell(pool);
    }
    case "single": {
      const pool = available.filter((spell) => spell.effectKind === "damage" && spell.target === "enemy_single");
      return selectHighestPowerSpell(pool);
    }
    default:
      return null;
  }
}

function chooseEnemyAllyHealTarget(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state).filter((enemy) => enemy.hp < enemy.maxHp);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0;
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (aRatio !== bRatio) return aRatio - bRatio;
    if (a.hp !== b.hp) return a.hp - b.hp;
    return compareNextActionValueForEnemy(a, b);
  });
  return candidates[0] ?? null;
}

function chooseHighestNextActionValueEnemyAlly(state: EngineState, preferUnwarded = false): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length <= 0) {
    return null;
  }
  const preferred =
    preferUnwarded
      ? candidates.filter((enemy) => !enemy.ward || (enemy.ward.remainingTurns ?? 0) <= 0)
      : candidates;
  const pool = preferred.length > 0 ? preferred : candidates;
  pool.sort(compareNextActionValueForEnemy);
  return pool[0] ?? null;
}

function chooseEnemyDefensiveSpellTarget(
  state: EngineState,
  enemy: EnemyUnitState,
  spell: SpellDef,
): EnemyUnitState | null {
  if (enemy.normalEnemyArchetypeId === "tank") {
    const self = livingEnemies(state).find((ally) => ally.unitId === enemy.unitId);
    if (self) {
      return self;
    }
  }
  if (spell.id === "Aegis") {
    return chooseEnemyAllyHealTarget(state) ?? chooseHighestNextActionValueEnemyAlly(state);
  }
  if (spell.effectKind === "ward") {
    return chooseHighestNextActionValueEnemyAlly(state, true) ?? chooseEnemyAllyHealTarget(state);
  }
  return chooseEnemyAllyHealTarget(state) ?? chooseHighestNextActionValueEnemyAlly(state);
}

function chooseEnemyBuffSpellTarget(
  state: EngineState,
  enemy: EnemyUnitState,
  spell: SpellDef,
): EnemyUnitState | null {
  switch (spell.id) {
    case "Might":
      return chooseHighestAtkEnemy(state);
    case "Haste":
      return chooseHighestNextActionValueEnemyAlly(state);
    case "Ward":
      return chooseHighestNextActionValueEnemyAlly(state, true);
    case "Aegis":
      return chooseEnemyDefensiveSpellTarget(state, enemy, spell);
    default:
      return chooseEnemyAllyHealTarget(state) ?? chooseHighestNextActionValueEnemyAlly(state);
  }
}

function chooseEnemyDebuffSpellTargetGm(state: EngineState, enemy: EnemyUnitState, spell: SpellDef): GMUnitState | null {
  switch (spell.id) {
    case "Enfeeble":
      return chooseHighestAtkGm(state, enemy);
    case "Slow":
      return chooseHighestSpdGm(state, enemy);
    default:
      return chooseEnemyDebuffTarget(state, enemy);
  }
}

function chooseAllyCleanseTargetForGm(
  state: EngineState,
  caster: GMUnitState,
  supportMode: boolean,
  allowedAilments?: AilmentType[],
): GMUnitState | null {
  const candidates = livingGms(state).filter((ally) => {
    if (!ally.ailment) {
      return false;
    }
    if (!allowedAilments || allowedAilments.length <= 0) {
      return true;
    }
    return allowedAilments.includes(ally.ailment.type);
  });
  if (candidates.length <= 0) {
    return null;
  }
  const pool = supportMode ? candidates : candidates.filter((ally) => ally.id === caster.id);
  const usePool = pool.length > 0 ? pool : candidates;
  usePool.sort((a, b) => {
    const ap = a.ailment ? getAilmentPriority(a.ailment.type) : 0;
    const bp = b.ailment ? getAilmentPriority(b.ailment.type) : 0;
    if (ap !== bp) return bp - ap;
    const aRatio = a.hpMax > 0 ? a.hp / a.hpMax : 0;
    const bRatio = b.hpMax > 0 ? b.hp / b.hpMax : 0;
    if (aRatio !== bRatio) return aRatio - bRatio;
    return a.slot - b.slot;
  });
  return usePool[0] ?? null;
}

function reviveFallenAllies(
  next: EngineState,
  sourceGm: GMUnitState,
  events: EngineEvent[],
  hpRate: number,
): boolean {
  const rate = Math.max(0.05, Math.min(1, hpRate));
  let revivedAny = false;
  for (const ally of next.gms) {
    if (ally.id === sourceGm.id || ally.alive || ally.hp > 0) {
      continue;
    }
    ally.alive = true;
    ally.participating = true;
    ally.hp = Math.max(1, Math.ceil(ally.hpMax * rate));
    ally.ct = 0;
    ally.skipNextAct = true;
    ally.ailment = null;
    ally.bind = null;
    ally.ward = null;
    ally.guardUntilAct = false;
    ally.shieldUntilAct = false;
    ally.damageNullifyUntilAct = false;
    clearStageContributions(ally);
    events.push({
      type: "REVIVED",
      sourceKind: "gm",
      sourceId: sourceGm.id,
      targetKind: "gm",
      targetId: ally.id,
      hp: ally.hp,
      hpMax: ally.hpMax,
    });
    recordHealingDone(next, sourceGm, ally, ally.hp);
    events.push(log(`GM#${ally.slot} revived by GM#${sourceGm.slot}`));
    revivedAny = true;
  }
  return revivedAny;
}

function runPriestSupport(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const healAmount =
    typeof effect.healFlat === "number" && Number.isFinite(effect.healFlat)
      ? Math.max(0, Math.floor(effect.healFlat))
      : 0;
  const target = healAmount > 0 ? chooseSelfGmTarget(next, gm) : null;
  if (target) {
    const before = target.hp;
    target.hp = Math.min(target.hpMax, target.hp + healAmount);
    const healed = Math.max(0, target.hp - before);
    pushHealEvent(events, "gm", gm.id, "gm", target.id, healed);
    recordHealingDone(next, gm, target, healed, { sourceKind: "card" });
    events.push(log(`GM#${gm.slot} priest heals GM#${target.slot} for ${healed}`));
  }
  return !!target;
}

function fullHealLivingAllies(next: EngineState, sourceGm: GMUnitState, events: EngineEvent[]): boolean {
  let healedAny = false;
  for (const ally of livingGms(next)) {
    const before = ally.hp;
    ally.hp = ally.hpMax;
    const healed = Math.max(0, ally.hp - before);
    if (healed <= 0) {
      continue;
    }
    pushHealEvent(events, "gm", sourceGm.id, "gm", ally.id, healed);
    recordHealingDone(next, sourceGm, ally, healed, { sourceKind: "card" });
    events.push(log(`GM#${sourceGm.slot} fully heals GM#${ally.slot} for ${healed}`));
    healedAny = true;
  }
  return healedAny;
}

type DynamicCardEffect = Partial<CardDef>;

function cloneStageMods(mods: DynamicCardEffect["stageMods"] | DynamicCardEffect["primaryTargetStageMods"]): StageMod[] {
  if (!Array.isArray(mods)) {
    return [];
  }
  return mods
    .filter(
      (mod): mod is StageMod =>
        !!mod &&
        (mod.stat === "atk" || mod.stat === "def" || mod.stat === "spd") &&
        typeof mod.delta === "number" &&
        Number.isFinite(mod.delta),
    )
    .map((mod) => ({ stat: mod.stat, delta: Math.floor(mod.delta) }));
}

function resolveCardEffectScope(effect: DynamicCardEffect): "ally1" | "allies" | "enemy1" | "enemies" | "self" {
  const scope = effect.scope;
  if (scope === "allies" || scope === "enemy1" || scope === "enemies" || scope === "self") {
    return scope;
  }
  if (scope === "ally1") {
    return "ally1";
  }
  const uiTarget = effect.uiTarget;
  if (uiTarget === "allies" || uiTarget === "enemy1" || uiTarget === "enemies" || uiTarget === "self") {
    return uiTarget;
  }
  return "ally1";
}

function mergeTier4AugmentBase(base: DynamicCardEffect, tier4: DynamicCardEffect): DynamicCardEffect {
  const merged: DynamicCardEffect = { ...base, ...tier4 };
  if (Array.isArray(tier4.stageMods)) {
    merged.stageMods = cloneStageMods(tier4.stageMods);
    merged.primaryTargetStageMods = cloneStageMods(tier4.primaryTargetStageMods);
  } else {
    merged.stageMods = cloneStageMods(base.stageMods);
    merged.primaryTargetStageMods = cloneStageMods(tier4.primaryTargetStageMods);
  }
  merged.tier4Mode = "augmentBase";
  return merged;
}

function normalizeChance(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 1;
  }
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function getInflictAilmentChoices(effect: DynamicCardEffect): AilmentType[] {
  const out: AilmentType[] = [];
  if (effect.ailment && (effect.ailment === "poison" || effect.ailment === "sleep" || effect.ailment === "silence")) {
    out.push(effect.ailment);
  }
  if (Array.isArray(effect.ailments)) {
    for (const candidate of effect.ailments) {
      if (candidate === "poison" || candidate === "sleep" || candidate === "silence") {
        out.push(candidate);
      }
    }
  }
  return out;
}

function getRemovableAilmentChoices(effect: DynamicCardEffect): AilmentType[] {
  const out: AilmentType[] = [];
  if (!Array.isArray(effect.remove)) {
    return out;
  }
  for (const candidate of effect.remove) {
    if (candidate === "poison" || candidate === "sleep" || candidate === "silence") {
      out.push(candidate);
    }
  }
  return out;
}

function chooseInflictAilment(effect: DynamicCardEffect): AilmentType | null {
  const choices = getInflictAilmentChoices(effect);
  if (choices.length <= 0) {
    return null;
  }
  if (effect.mode === "randomOne" && choices.length > 1) {
    const index = Math.floor(Math.random() * choices.length);
    return choices[index] ?? choices[0] ?? null;
  }
  return choices[0] ?? null;
}

function applyCardCleanseEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  supportMode: boolean,
  events: EngineEvent[],
): boolean {
  const allowed = getRemovableAilmentChoices(effect);
  if (allowed.length <= 0) {
    return true;
  }
  const scope = resolveCardEffectScope(effect);
  if (scope === "allies") {
    let removed = 0;
    for (const ally of livingGms(next)) {
      if (!ally.ailment) {
        continue;
      }
      if (!allowed.includes(ally.ailment.type)) {
        continue;
      }
      if (removeAilment(next, ally, "gm", "gm", gm.id, "cleanse", events)) {
        removed += 1;
      }
    }
    events.push(log(`GM#${gm.slot} cleanse(allies) removed=${removed}`));
    return true;
  }
  const target =
    scope === "self"
      ? next.gms.find((ally) => ally.id === gm.id) ?? null
      : chooseAllyCleanseTargetForGm(next, gm, supportMode, allowed);
  if (!target?.ailment) {
    return true;
  }
  if (!allowed.includes(target.ailment.type)) {
    return true;
  }
  removeAilment(next, target, "gm", "gm", gm.id, "cleanse", events);
  events.push(log(`GM#${gm.slot} cleansed GM#${target.slot}`));
  return true;
}

function applyCardInflictEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const chance = normalizeChance(effect.chance);
  const remainingTurns =
    typeof effect.durationTurns === "number" && Number.isFinite(effect.durationTurns)
      ? Math.max(1, Math.floor(effect.durationTurns))
      : undefined;
  const scope = resolveCardEffectScope(effect);
  const applyToEnemy = (enemy: EnemyUnitState, forcedAilment?: AilmentType | null): void => {
    const ailment = forcedAilment ?? chooseInflictAilment(effect);
    if (!ailment) {
      return;
    }
    if (chance < 1 && Math.random() > chance) {
      events.push(log(`GM#${gm.slot} ailment chance failed on ${enemy.name}`));
      return;
    }
    applyAilment(next, enemy, "enemy", "gm", gm.id, ailment, events, remainingTurns);
  };
  if (scope === "enemies") {
    for (const enemy of livingEnemies(next)) {
      applyToEnemy(enemy);
    }
    return true;
  }
  const preferred = chooseInflictAilment(effect);
  if (!preferred) {
    return true;
  }
  const target = chooseGmAilmentTargetEnemy(next, preferred);
  if (!target) {
    return true;
  }
  applyToEnemy(target, preferred);
  return true;
}

function applyCardBindEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const remainingTurns =
    typeof effect.durationTurns === "number" && Number.isFinite(effect.durationTurns)
      ? Math.max(1, Math.floor(effect.durationTurns))
      : 1;
  const scope = resolveCardEffectScope(effect);
  if (scope === "enemies") {
    for (const enemy of livingEnemies(next)) {
      applyBind(enemy, "enemy", "gm", gm.id, events, remainingTurns);
    }
    return true;
  }
  const target = chooseGmBindTargetEnemy(next);
  if (!target) {
    return true;
  }
  applyBind(target, "enemy", "gm", gm.id, events, remainingTurns);
  return true;
}

function chooseCardStageAllyTarget(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  supportMode: boolean,
): GMUnitState | null {
  const scope = resolveCardEffectScope(effect);
  if (scope === "self") {
    return chooseSelfGmTarget(next, gm);
  }
  const allMods = [...cloneStageMods(effect.stageMods), ...cloneStageMods(effect.primaryTargetStageMods)];
  if (allMods.some((mod) => mod.stat === "def" && mod.delta > 0)) {
    const aegis = getSpellDef("Aegis");
    return aegis ? chooseGmBuffSpellTarget(next, gm, aegis, supportMode) : null;
  }
  if (allMods.some((mod) => mod.stat === "atk" && mod.delta > 0)) {
    return chooseHighestAtkAlly(next, gm, supportMode);
  }
  if (allMods.some((mod) => mod.stat === "spd" && mod.delta > 0)) {
    return chooseHighestNextActionValueAlly(next, gm, supportMode);
  }
  return chooseAllyTargetForSupport(next, gm, supportMode);
}

function chooseCardStageEnemyTarget(next: EngineState, effect: DynamicCardEffect): EnemyUnitState | null {
  const allMods = [...cloneStageMods(effect.stageMods), ...cloneStageMods(effect.primaryTargetStageMods)];
  if (allMods.some((mod) => mod.stat === "spd" && mod.delta < 0)) {
    return chooseHighestNextActionValueEnemy(next);
  }
  if (allMods.some((mod) => mod.stat === "atk" && mod.delta < 0)) {
    return chooseHighestAtkEnemy(next);
  }
  return chooseGmAttackTargetEnemy(next);
}

function applyStageModsToTarget(
  next: EngineState,
  gm: GMUnitState,
  target: GMUnitState | EnemyUnitState,
  targetKind: "gm" | "enemy",
  mods: StageMod[],
  durationTurns: number | undefined,
  events: EngineEvent[],
): boolean {
  let applied = false;
  for (const mod of mods) {
    if (mod.delta === 0) {
      continue;
    }
    if (applyStageDelta(next, target, targetKind, "gm", gm.id, mod.stat, mod.delta, events, durationTurns)) {
      applied = true;
    }
  }
  return applied;
}

function applyCardStageEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  supportMode: boolean,
  events: EngineEvent[],
): boolean {
  const stageMods = cloneStageMods(effect.stageMods);
  const primaryTargetStageMods = cloneStageMods(effect.primaryTargetStageMods);
  const hasPositiveStagePackage = [...stageMods, ...primaryTargetStageMods].some((mod) => mod.delta > 0);
  if (stageMods.length <= 0 && primaryTargetStageMods.length <= 0) {
    return true;
  }
  const scope = resolveCardEffectScope(effect);
  const durationTurns =
    typeof effect.durationTurns === "number" && Number.isFinite(effect.durationTurns)
      ? Math.max(1, Math.floor(effect.durationTurns))
      : undefined;
  if (scope === "allies") {
    const allies = livingGms(next);
    if (allies.length <= 0) {
      return true;
    }
    const primaryTarget = primaryTargetStageMods.length > 0 ? chooseCardStageAllyTarget(next, gm, effect, supportMode) : null;
    for (const ally of allies) {
      applyStageModsToTarget(next, gm, ally, "gm", stageMods, durationTurns, events);
    }
    if (primaryTarget) {
      applyStageModsToTarget(next, gm, primaryTarget, "gm", primaryTargetStageMods, durationTurns, events);
    }
    events.push(log(`GM#${gm.slot} applied stage package to all allies`));
    return true;
  }
  if (scope === "enemies") {
    const enemies = livingEnemies(next);
    if (enemies.length <= 0) {
      return true;
    }
    const primaryTarget = primaryTargetStageMods.length > 0 ? chooseCardStageEnemyTarget(next, effect) : null;
    for (const enemy of enemies) {
      applyStageModsToTarget(next, gm, enemy, "enemy", stageMods, durationTurns, events);
    }
    if (primaryTarget) {
      applyStageModsToTarget(next, gm, primaryTarget, "enemy", primaryTargetStageMods, durationTurns, events);
    }
    events.push(log(`GM#${gm.slot} applied stage package to all enemies`));
    return true;
  }

  if (scope === "self") {
    const target = chooseSelfGmTarget(next, gm);
    if (!target) {
      return true;
    }
    applyStageModsToTarget(next, gm, target, "gm", [...stageMods, ...primaryTargetStageMods], durationTurns, events);
    events.push(log(`GM#${gm.slot} applied stage package to GM#${target.slot}`));
    return true;
  }

  if (scope === "ally1") {
    let target = chooseCardStageAllyTarget(next, gm, effect, supportMode);
    if (!target && hasPositiveStagePackage) {
      target = chooseSelfGmTarget(next, gm);
    }
    if (!target) {
      return true;
    }
    applyStageModsToTarget(next, gm, target, "gm", [...stageMods, ...primaryTargetStageMods], durationTurns, events);
    events.push(log(`GM#${gm.slot} applied stage package to GM#${target.slot}`));
    return true;
  }

  const target = chooseCardStageEnemyTarget(next, effect);
  if (!target) {
    return true;
  }
  applyStageModsToTarget(next, gm, target, "enemy", [...stageMods, ...primaryTargetStageMods], durationTurns, events);
  events.push(log(`GM#${gm.slot} applied stage package to ${target.name}`));
  return true;
}

function applyCardMpRestoreEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const amount =
    typeof effect.mpFlat === "number" && Number.isFinite(effect.mpFlat) ? Math.max(0, Math.floor(effect.mpFlat)) : 0;
  const scope = resolveCardEffectScope(effect);
  if (amount <= 0) {
    return true;
  }
  if (scope === "allies") {
    for (const ally of livingGms(next)) {
      const before = ally.mp;
      ally.mp = Math.min(ally.mpMax, ally.mp + amount);
      const restored = Math.max(0, ally.mp - before);
      events.push({
        type: "MP_RESTORED",
        sourceKind: "gm",
        sourceId: gm.id,
        targetKind: "gm",
        targetId: ally.id,
        amount: restored,
      });
      events.push(log(`GM#${gm.slot} restored MP ${restored} to GM#${ally.slot}`));
    }
    return true;
  }
  const target =
    scope === "self" ? chooseSelfGmTarget(next, gm) : chooseLowestMpRatioAlly(next, gm, true);
  if (!target) {
    return true;
  }
  const before = target.mp;
  target.mp = Math.min(target.mpMax, target.mp + amount);
  const restored = Math.max(0, target.mp - before);
  events.push({
    type: "MP_RESTORED",
    sourceKind: "gm",
    sourceId: gm.id,
    targetKind: "gm",
    targetId: target.id,
    amount: restored,
  });
  events.push(log(`GM#${gm.slot} restored MP ${restored} to GM#${target.slot}`));
  return true;
}

function applyCardDamageNullifyEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const scope = resolveCardEffectScope(effect);
  if (scope === "allies") {
    for (const ally of livingGms(next)) {
      ally.damageNullifyUntilAct = true;
    }
    events.push(log(`GM#${gm.slot} granted damage nullify to all allies`));
    return true;
  }
  const target = scope === "self" ? chooseSelfGmTarget(next, gm) : chooseAllyTargetForSupport(next, gm, true);
  if (!target) {
    return true;
  }
  target.damageNullifyUntilAct = true;
  events.push(log(`GM#${gm.slot} granted damage nullify to GM#${target.slot}`));
  return true;
}

function applyCardFullHealEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  events: EngineEvent[],
): boolean {
  const scope = resolveCardEffectScope(effect);
  if (scope === "allies") {
    fullHealLivingAllies(next, gm, events);
    return true;
  }
  const target = scope === "self" ? chooseSelfGmTarget(next, gm) : chooseAllyTargetForSupport(next, gm, true);
  if (!target) {
    return true;
  }
  const before = target.hp;
  target.hp = target.hpMax;
  const healed = Math.max(0, target.hp - before);
  pushHealEvent(events, "gm", gm.id, "gm", target.id, healed);
  recordHealingDone(next, gm, target, healed, { sourceKind: "card" });
  events.push(log(`GM#${gm.slot} fully heals GM#${target.slot} for ${healed}`));
  return true;
}

function applyCardGoldMulEffect(next: EngineState, gm: GMUnitState, effect: DynamicCardEffect, events: EngineEvent[]): boolean {
  const add = typeof effect.goldMulAdd === "number" && Number.isFinite(effect.goldMulAdd) ? Math.max(0, effect.goldMulAdd) : 0;
  if (add <= 0) {
    return true;
  }
  next.waveCardGoldMultAdd = Math.max(0, next.waveCardGoldMultAdd + add);
  events.push({
    type: "GOLD_MULTIPLIER_CHANGED",
    sourceKind: "gm",
    sourceId: gm.id,
    targetKind: "gm",
    targetId: gm.id,
    delta: add,
  });
  events.push(log(`GM#${gm.slot} increased wave gold multiplier by +${Math.round(add * 100)}%`));
  return true;
}

function applyCardReviveEffect(next: EngineState, gm: GMUnitState, effect: DynamicCardEffect, events: EngineEvent[]): boolean {
  const hpRate = typeof effect.hpRate === "number" && Number.isFinite(effect.hpRate) ? effect.hpRate : 0.8;
  const revived = reviveFallenAllies(next, gm, events, hpRate);
  if (revived) {
    events.push(log(`GM#${gm.slot} triggered group revive (${Math.round(Math.max(0.05, Math.min(1, hpRate)) * 100)}%)`));
  }
  return true;
}

function applyCardExtendedEffect(
  next: EngineState,
  gm: GMUnitState,
  effect: DynamicCardEffect,
  supportMode: boolean,
  events: EngineEvent[],
): boolean {
  if (effect.runtimeSpecial === "trapperBind") {
    return applyCardBindEffect(next, gm, effect, events);
  }
  if (effect.runtimeSpecial === "knightDamageNullifyAllies") {
    return applyCardDamageNullifyEffect(next, gm, effect, events);
  }
  if (effect.runtimeSpecial === "priestFullHealAllies") {
    return applyCardFullHealEffect(next, gm, effect, events);
  }
  if (effect.onPlay === "cleanse" || effect.effectKind === "ailment" && Array.isArray(effect.remove)) {
    return applyCardCleanseEffect(next, gm, effect, supportMode, events);
  }
  if (effect.onPlay === "inflict") {
    return applyCardInflictEffect(next, gm, effect, events);
  }
  if (effect.onPlay === "mp" || effect.effectKind === "restore") {
    return applyCardMpRestoreEffect(next, gm, effect, events);
  }
  if (effect.onPlay === "stage" || effect.effectKind === "modify_stage" || effect.effectKind === "spd") {
    return applyCardStageEffect(next, gm, effect, supportMode, events);
  }
  if (effect.effectKind === "goldMul") {
    return applyCardGoldMulEffect(next, gm, effect, events);
  }
  if (effect.onPlay === "revive" || effect.effectKind === "mass") {
    return applyCardReviveEffect(next, gm, effect, events);
  }
  return false;
}

const SAGE_HEAL_BRANCH_HP_RATIO = 0.6;

function shouldUseSageHealBranch(state: EngineState): boolean {
  const allies = livingGms(state);
  if (allies.length <= 0) {
    return false;
  }
  const minHpRatio = allies.reduce((minRatio, ally) => Math.min(minRatio, unitHpRatio(ally)), 1);
  return minHpRatio <= SAGE_HEAL_BRANCH_HP_RATIO;
}

function resolveSageAdaptiveSpellId(state: EngineState, special: CardRuntimeSpecial): SpellId | null {
  const healBranch = shouldUseSageHealBranch(state);
  switch (special) {
    case "sageAdaptiveRank1":
      return healBranch ? "Cure" : "Ripple";
    case "sageAdaptiveRank2":
      return healBranch ? "Restore" : "Wave";
    case "sageAdaptiveRank3":
      return healBranch ? "MendingLight" : "Gale";
    case "sageAdaptiveTier4":
      return healBranch ? "Renewal" : "Tempest";
    default:
      return null;
  }
}

function isWave10BossEncounter(state: EngineState): boolean {
  return state.enemyUnits.some((enemy) => enemy.enemyId === W10_BOSS_ENEMY_ID);
}

function getWave10BossUnit(state: EngineState): EnemyUnitState | null {
  return state.enemyUnits.find((enemy) => enemy.alive && enemy.hp > 0 && enemy.enemyId === W10_BOSS_ENEMY_ID) ?? null;
}

function normalizeBossPhaseStep(step: number): 1 | 2 | 3 | 4 | 5 {
  const n = Math.floor(step);
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return 5;
}

function nextBossPhaseStep(step: 1 | 2 | 3 | 4 | 5): 1 | 2 | 3 | 4 | 5 {
  return step >= 5 ? 1 : ((step + 1) as 1 | 2 | 3 | 4 | 5);
}

function chooseMinHpRatioGmFromCandidates(candidates: GMUnitState[]): GMUnitState | null {
  if (candidates.length <= 0) {
    return null;
  }
  const sorted = [...candidates].sort((a, b) => {
    const aRatio = a.hpMax > 0 ? a.hp / a.hpMax : 0;
    const bRatio = b.hpMax > 0 ? b.hp / b.hpMax : 0;
    if (aRatio !== bRatio) {
      return aRatio - bRatio;
    }
    if (a.hp !== b.hp) {
      return a.hp - b.hp;
    }
    return a.slot - b.slot;
  });
  return sorted[0] ?? null;
}

function chooseHighestSpdGm(state: EngineState, enemy?: EnemyUnitState): GMUnitState | null {
  if (enemy) {
    const locked = consumeLockedEnemyTargetGm(state, enemy);
    if (locked) {
      return locked;
    }
  }
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const spdCmp = getEffectiveGmSpd(b) - getEffectiveGmSpd(a);
    if (spdCmp !== 0) {
      return spdCmp;
    }
    return a.slot - b.slot;
  });
  return candidates[0] ?? null;
}

function chooseHighestAtkGm(state: EngineState, enemy?: EnemyUnitState): GMUnitState | null {
  if (enemy) {
    const locked = consumeLockedEnemyTargetGm(state, enemy);
    if (locked) {
      return locked;
    }
  }
  const candidates = livingGms(state);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const atkCmp = getEffectiveGmAtk(b) - getEffectiveGmAtk(a);
    if (atkCmp !== 0) {
      return atkCmp;
    }
    return a.slot - b.slot;
  });
  return candidates[0] ?? null;
}

function shouldApplyEnemyStageDebuff(
  target: Pick<GMUnitState, "stages" | "stageTimers">,
  stat: StageStat,
  desiredStage = -1,
): boolean {
  const currentStage = clampStage(target.stages[stat]);
  const remainingTurns = Math.max(0, Math.floor(target.stageTimers[stat] ?? 0));
  return currentStage > desiredStage || remainingTurns <= 1;
}

function chooseWave10AddAttackTarget(state: EngineState, enemy?: EnemyUnitState): GMUnitState | null {
  if (enemy) {
    const locked = consumeLockedEnemyTargetGm(state, enemy);
    if (locked) {
      return locked;
    }
  }
  const alive = livingGms(state);
  if (alive.length <= 0) {
    return null;
  }
  const preferred = alive.filter((gm) => !state.lastBossTargetId || gm.id !== state.lastBossTargetId);
  const pool = preferred.length > 0 ? preferred : alive;
  return chooseMinHpRatioGmFromCandidates(pool);
}

function chooseGmAttackTargetEnemyWeighted(state: EngineState): EnemyUnitState | null {
  const candidates = livingEnemies(state);
  if (candidates.length === 0) {
    return null;
  }
  const weighted = candidates.map((enemy) => {
    const w = getGmEnemyTargetWeight(enemy, state.enemyTargetingHpRatioK, state.battleTactic);
    return { enemy, w: Math.max(1e-6, w) };
  });
  const total = weighted.reduce((sum, row) => sum + row.w, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return chooseGmAttackTargetEnemyMinHpRatio(state);
  }
  let r = Math.random() * total;
  for (const row of weighted) {
    r -= row.w;
    if (r <= 0) {
      return row.enemy;
    }
  }
  return weighted[weighted.length - 1]?.enemy ?? null;
}

function chooseGmAttackTargetEnemy(state: EngineState): EnemyUnitState | null {
  return chooseGmAttackTargetEnemyWeighted(state);
}

type EnemyActionChoice = EnemyActionFamily;

export const LONE_ENEMY_TANK_ACTION_WEIGHTS = {
  single: 85,
  defensive: 15,
} as const;

export function resolveEnemyActionFamilyWeights(
  enemy: Pick<EnemyUnitState, "normalEnemyArchetypeId" | "actionLoadout">,
  livingEnemyCount: number,
): Partial<Record<EnemyActionFamily, number>> {
  const weights = { ...(enemy.actionLoadout?.preferredFamilyWeights ?? {}) };
  if (enemy.normalEnemyArchetypeId === "tank" && livingEnemyCount === 1) {
    weights.single = LONE_ENEMY_TANK_ACTION_WEIGHTS.single;
    weights.defensive = LONE_ENEMY_TANK_ACTION_WEIGHTS.defensive;
  }
  return weights;
}

function chooseEnemyAction(enemy: EnemyUnitState, canUseAoe: boolean): "single" | "aoe" | "debuff" {
  const options: Array<{ type: "single" | "aoe" | "debuff"; weight: number }> = [{ type: "single", weight: 70 }];
  if (canUseAoe && enemy.mp >= ENEMY_AOE_MP_COST) {
    options.push({ type: "aoe", weight: 15 });
  }
  if (enemy.mp >= ENEMY_DEBUFF_MP_COST) {
    options.push({ type: "debuff", weight: 15 });
  }
  const total = options.reduce((sum, row) => sum + row.weight, 0);
  let r = Math.random() * total;
  for (const row of options) {
    r -= row.weight;
    if (r <= 0) {
      return row.type;
    }
  }
  return options[options.length - 1]?.type ?? "single";
}

function hasRoleAwareEnemyLoadout(enemy: EnemyUnitState): boolean {
  return !!enemy.actionLoadout;
}

function chooseRoleAwareEnemyAction(
  state: EngineState,
  enemy: EnemyUnitState,
  availability: Partial<Record<EnemyActionChoice, boolean>>,
): EnemyActionChoice {
  const loadout = enemy.actionLoadout;
  if (!loadout) {
    return "single";
  }
  const weights = resolveEnemyActionFamilyWeights(enemy, livingEnemies(state).length);
  const options: Array<{ type: EnemyActionChoice; weight: number }> = [];
  const pushIfAvailable = (type: EnemyActionChoice, allowed: boolean, fallbackWeight: number) => {
    if (!allowed || !availability[type]) {
      return;
    }
    options.push({ type, weight: Math.max(0, weights[type] ?? fallbackWeight) });
  };
  pushIfAvailable("single", loadout.allowSingle, 50);
  pushIfAvailable("aoe", loadout.allowAoe, 35);
  pushIfAvailable("debuff", loadout.allowDebuff, 35);
  pushIfAvailable("buff", loadout.allowBuff, 35);
  pushIfAvailable("defensive", loadout.allowDefensive, 45);
  pushIfAvailable("heal", loadout.allowHeal, 45);
  const total = options.reduce((sum, row) => sum + row.weight, 0);
  if (total <= 0) {
    return "single";
  }
  let roll = Math.random() * total;
  for (const row of options) {
    roll -= row.weight;
    if (roll <= 0) {
      return row.type;
    }
  }
  return options[options.length - 1]?.type ?? "single";
}

function tickEnemyAoeCooldown(enemy: EnemyUnitState): void {
  if (enemy.aoeCooldownActs > 0) {
    enemy.aoeCooldownActs -= 1;
  }
}

function runEnemyGenericAoeAction(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): boolean {
  if (enemy.mp < ENEMY_AOE_MP_COST) {
    return false;
  }
  const targets = livingGms(next);
  if (targets.length <= 0) {
    return false;
  }
  enemy.mp -= ENEMY_AOE_MP_COST;
  const aoePoolRaw = enemy.int * 1.6;
  const perTargetRaw = getOffensiveAoePerTargetRaw(aoePoolRaw, targets.length);
  events.push({
    type: "SPELL_CAST",
    casterKind: "enemy",
    casterId: enemy.unitId,
    spellId: "EnemyAoE",
    tag: "offensive_aoe",
    mpCost: ENEMY_AOE_MP_COST,
    targetIds: targets.map((row) => row.id),
  });
  for (const target of targets) {
    const baseDr = getGmDr(target);
    const fillRatio = getTotalFillRatio(next);
    const lowReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"));
    const lowThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD");
    const lowThreshold = lowThresholdPassive > 0 ? Math.max(0, Math.min(1, lowThresholdPassive)) : 1;
    const highReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"));
    const highThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH");
    const highThreshold = highThresholdPassive > 0 ? Math.max(0, Math.min(1, highThresholdPassive)) : 1;
    let drExtra = 0;
    if (highReduction > 0 && fillRatio >= highThreshold) {
      drExtra = highReduction;
    } else if (lowReduction > 0 && fillRatio >= lowThreshold) {
      drExtra = lowReduction;
    }
    const amount = applyIncomingDamageTakenMultiplier(next, rollDamage(perTargetRaw, Math.max(baseDr, drExtra)));
    const preHp = target.hp;
    recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
    target.hp = Math.max(0, target.hp - amount);
    recordEnemyHitOnGm(next, target.id, amount);
    pushDamageEvent(next, events, "enemy", enemy.unitId, "gm", target.id, amount);
    events.push(log(`${enemy.name} AoE hits GM#${target.slot} for ${amount}`));
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      recordFirstGmDeath(next, target);
      events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
      events.push(log(`GM#${target.slot} was defeated`));
      recordDirectDefeatCauseIfAllDown(next, {
        kind: "enemy_aoe",
        sourceId: enemy.unitId,
        sourceName: enemy.name,
        targetGm: target,
        detail: "Enemy AoE",
      });
    }
  }
  enemy.aoeCooldownActs = 1;
  return true;
}

function runEnemyGenericDebuffAction(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): boolean {
  if (enemy.mp < ENEMY_DEBUFF_MP_COST) {
    return false;
  }
  const target = chooseEnemyDebuffTarget(next, enemy);
  if (!target) {
    return false;
  }
  enemy.mp -= ENEMY_DEBUFF_MP_COST;
  applyStageDelta(next, target, "gm", "enemy", enemy.unitId, "atk", ENEMY_DEBUFF_ATK_STAGE, events);
  applyStageDelta(next, target, "gm", "enemy", enemy.unitId, "def", ENEMY_DEBUFF_DEF_STAGE, events);
  events.push({
    type: "SPELL_CAST",
    casterKind: "enemy",
    casterId: enemy.unitId,
    spellId: "EnemyDebuff",
    tag: "buff",
    mpCost: ENEMY_DEBUFF_MP_COST,
    targetIds: [target.id],
  });
  events.push(log(`${enemy.name} debuffs GM#${target.slot}`));
  return true;
}

function runEnemyGenericDefensiveAction(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): boolean {
  const target =
    livingEnemies(next).find((ally) => ally.unitId === enemy.unitId) ?? chooseHighestNextActionValueEnemyAlly(next);
  if (!target) {
    return false;
  }
  target.guardUntilAct = true;
  events.push({
    type: "GUARD_APPLIED",
    sourceKind: "enemy",
    sourceId: enemy.unitId,
    targetKind: "enemy",
    targetId: target.unitId,
  });
  events.push(log(`${enemy.name} braces for impact`));
  return true;
}

function runEnemyGenericSingleAttack(
  next: EngineState,
  enemy: EnemyUnitState,
  effectiveAtk: number,
  events: EngineEvent[],
): boolean {
  const target = chooseEnemyAttackTargetGm(next, enemy);
  if (!target) {
    next.phase = "result";
    next.battleStatus = "ended";
    recordDirectDefeatCauseIfAllDown(next, {
      kind: "unknown",
      sourceId: enemy.unitId,
      sourceName: enemy.name,
      detail: "No valid GM target remained",
    });
    finalizeBattleWaveMetrics(next, events);
    events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
    events.push(log(`All GMs fell on wave ${next.wave}`));
    return false;
  }
  const baseDr = getGmDr(target);
  const fillRatio = getTotalFillRatio(next);
  const lowReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"));
  const lowThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD");
  const lowThreshold = lowThresholdPassive > 0 ? Math.max(0, Math.min(1, lowThresholdPassive)) : 1;
  const highReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"));
  const highThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH");
  const highThreshold = highThresholdPassive > 0 ? Math.max(0, Math.min(1, highThresholdPassive)) : 1;
  let drExtra = 0;
  if (highReduction > 0 && fillRatio >= highThreshold) {
    drExtra = highReduction;
  } else if (lowReduction > 0 && fillRatio >= lowThreshold) {
    drExtra = lowReduction;
  }
  const amount = applyIncomingDamageTakenMultiplier(next, rollDamage(effectiveAtk, Math.max(baseDr, drExtra)));
  enemy.lastTargetGmId = target.id;
  const preHp = target.hp;
  recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
  target.hp = Math.max(0, target.hp - amount);
  recordEnemyHitOnGm(next, target.id, amount);
  pushDamageEvent(next, events, "enemy", enemy.unitId, "gm", target.id, amount);
  events.push(log(`${enemy.name} hits GM#${target.slot} for ${amount}`));

  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    recordFirstGmDeath(next, target);
    events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
    events.push(log(`GM#${target.slot} was defeated`));
    recordDirectDefeatCauseIfAllDown(next, {
      kind: "enemy_attack",
      sourceId: enemy.unitId,
      sourceName: enemy.name,
      targetGm: target,
      detail: "Enemy single attack",
    });
  }
  return true;
}

type ChainDamageMeta = {
  tier: 2 | 3 | 4;
  kind: "tier2" | "tier3" | "ultimate";
  sumRankUsed: number;
  consumedSlots: number;
  blockLen: number;
};

function pushDamageEvent(
  next: EngineState,
  events: EngineEvent[],
  sourceKind: "gm" | "enemy",
  sourceId: string,
  targetKind: "gm" | "enemy",
  targetId: string,
  amount: number,
  chainMeta?: ChainDamageMeta,
): void {
  if (sourceKind === "gm") {
    recordGmDamageDealt(next, sourceId, amount);
  }
  events.push({
    type: "DAMAGE",
    sourceKind,
    sourceId,
    targetKind,
    targetId,
    amount,
    chainTier: chainMeta?.tier,
    chainKind: chainMeta?.kind,
    sumRankUsed: chainMeta?.sumRankUsed,
    consumedSlots: chainMeta?.consumedSlots,
    blockLen: chainMeta?.blockLen,
  });
}

function pushHealEvent(
  events: EngineEvent[],
  sourceKind: "gm" | "enemy",
  sourceId: string,
  targetKind: "gm" | "enemy",
  targetId: string,
  amount: number,
): void {
  events.push({
    type: "HEAL",
    sourceKind,
    sourceId,
    targetKind,
    targetId,
    amount,
  });
}

function applyWave10EnemyRawDamageToGm(
  next: EngineState,
  enemy: EnemyUnitState,
  target: GMUnitState,
  raw: number,
  events: EngineEvent[],
  logMessage: string,
): void {
  const baseDr = getGmDr(target);
  const fillRatio = getTotalFillRatio(next);
  const lowReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"));
  const lowThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD");
  const lowThreshold = lowThresholdPassive > 0 ? Math.max(0, Math.min(1, lowThresholdPassive)) : 1;
  const highReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"));
  const highThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH");
  const highThreshold = highThresholdPassive > 0 ? Math.max(0, Math.min(1, highThresholdPassive)) : 1;
  let drExtra = 0;
  if (highReduction > 0 && fillRatio >= highThreshold) {
    drExtra = highReduction;
  } else if (lowReduction > 0 && fillRatio >= lowThreshold) {
    drExtra = lowReduction;
  }
  const rawAdjusted = raw * getBossSourceDefDamageTakenMultiplier(target);
  const amount = applyIncomingDamageTakenMultiplier(next, rollDamage(rawAdjusted, Math.max(baseDr, drExtra)));
  const preHp = target.hp;
  recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
  target.hp = Math.max(0, target.hp - amount);
  enemy.lastTargetGmId = target.id;
  recordEnemyHitOnGm(next, target.id, amount);
  pushDamageEvent(next, events, "enemy", enemy.unitId, "gm", target.id, amount);
  events.push(log(logMessage.replace("{amount}", String(amount)).replace("{slot}", String(target.slot))));
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    recordFirstGmDeath(next, target);
    events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
    events.push(log(`GM#${target.slot} was defeated`));
    recordDirectDefeatCauseIfAllDown(next, {
      kind: "enemy_attack",
      sourceId: enemy.unitId,
      sourceName: enemy.name,
      targetGm: target,
      detail: logMessage,
    });
  }
}

type CampaignSpecialTankDefensiveMode = "missing_only" | "refresh_or_expiring" | "scored";
type CampaignSpecialSetupUsageMode = "low_frequency" | "current_live" | "score_based";
type CampaignSpecialCoordinationMode = "none" | "focus_setup";
type CampaignSpecialNoiseMode = "high" | "medium" | "low";

interface CampaignSpecialAiCoursePolicy {
  tankDefensiveMode: CampaignSpecialTankDefensiveMode;
  healSelfThreshold: number;
  healAllyThreshold: number;
  setupUsageMode: CampaignSpecialSetupUsageMode;
  targetingMode: EnemyTargetingMode;
  targetingHpRatioK: number;
  targetingAlpha: number;
  repeatPenalty: number;
  coordinationMode: CampaignSpecialCoordinationMode;
  sameTargetFocusTurns: number;
  noiseMode: CampaignSpecialNoiseMode;
  useSharedTargetDefaults: boolean;
}

type CampaignSpecialAdvancedChoice = "heal" | "buff" | "attack";

const CAMPAIGN_SPECIAL_AI_POLICIES: Record<NormalEnemyCourse, CampaignSpecialAiCoursePolicy> = {
  beginner: {
    tankDefensiveMode: "missing_only",
    healSelfThreshold: 0.75,
    healAllyThreshold: 0.45,
    setupUsageMode: "low_frequency",
    targetingMode: "mixed",
    targetingHpRatioK: 1.25,
    targetingAlpha: 0.35,
    repeatPenalty: 0.65,
    coordinationMode: "none",
    sameTargetFocusTurns: 0,
    noiseMode: "high",
    useSharedTargetDefaults: false,
  },
  intermediate: {
    tankDefensiveMode: "refresh_or_expiring",
    healSelfThreshold: 0.78,
    healAllyThreshold: 0.72,
    setupUsageMode: "current_live",
    targetingMode: "mixed",
    targetingHpRatioK: 2.0,
    targetingAlpha: 0.7,
    repeatPenalty: 0.4,
    coordinationMode: "none",
    sameTargetFocusTurns: 0,
    noiseMode: "medium",
    useSharedTargetDefaults: true,
  },
  advanced: {
    tankDefensiveMode: "scored",
    healSelfThreshold: 0.6,
    healAllyThreshold: 0.85,
    setupUsageMode: "score_based",
    targetingMode: "weightedHpRatio",
    targetingHpRatioK: 2.4,
    targetingAlpha: 1,
    repeatPenalty: 1,
    coordinationMode: "focus_setup",
    sameTargetFocusTurns: 2,
    noiseMode: "low",
    useSharedTargetDefaults: false,
  },
};

function isCampaignWave10EliteEncounter(state: EngineState): boolean {
  return state.enemyUnits.some((enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID);
}

function isCampaignWave20BossEncounter(state: EngineState): boolean {
  return state.enemyUnits.some((enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID);
}

function isCampaignSpecialEncounter(state: EngineState): boolean {
  return isCampaignWave10EliteEncounter(state) || isCampaignWave20BossEncounter(state);
}

function getCampaignSpecialAiPolicy(state: EngineState): CampaignSpecialAiCoursePolicy {
  return CAMPAIGN_SPECIAL_AI_POLICIES[state.normalEnemyCourse] ?? CAMPAIGN_SPECIAL_AI_POLICIES.beginner;
}

function getCampaignHeavySingleRaw(enemy: EnemyUnitState): number {
  return Math.max(1, Math.floor(enemy.atk * 1.35));
}

function getCampaignLightSingleRaw(enemy: EnemyUnitState): number {
  return Math.max(1, Math.floor(enemy.atk * 0.8));
}

function shouldRefreshPositiveEnemyStage(enemy: EnemyUnitState, stat: StageStat): boolean {
  return (enemy.stages[stat] ?? 0) < 1 || positiveStageTurnsRemaining(enemy, stat) <= 1;
}

function clearCampaignSpecialFocus(next: EngineState): void {
  next.specialFocusTargetGmId = null;
  next.specialFocusRemainingEnemyActs = 0;
}

function getCampaignSpecialEnemySelf(next: EngineState, enemy: EnemyUnitState): EnemyUnitState | null {
  return next.enemyUnits.find((row) => row.unitId === enemy.unitId && row.alive && row.hp > 0) ?? null;
}

function chooseCampaignSpecialLowestHpEnemy(
  next: EngineState,
  options?: { excludeUnitId?: string; maxHpRatio?: number },
): EnemyUnitState | null {
  const candidates = livingEnemies(next).filter((candidate) => {
    if (options?.excludeUnitId && candidate.unitId === options.excludeUnitId) {
      return false;
    }
    if (candidate.hp >= candidate.maxHp) {
      return false;
    }
    if (typeof options?.maxHpRatio === "number" && unitHpRatio(candidate) > options.maxHpRatio) {
      return false;
    }
    return true;
  });
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const ratioCmp = unitHpRatio(a) - unitHpRatio(b);
    if (ratioCmp !== 0) {
      return ratioCmp;
    }
    if (a.hp !== b.hp) {
      return a.hp - b.hp;
    }
    return compareNextActionValueForEnemy(a, b);
  });
  return candidates[0] ?? null;
}

function getCampaignSpecialLockedTarget(next: EngineState, enemy: EnemyUnitState): GMUnitState | null {
  if (Math.max(0, enemy.lockRemainingTicks ?? 0) <= 0) {
    return null;
  }
  return findLivingGmById(next, enemy.lockedTargetGmId ?? null);
}

function getCampaignSpecialThreatScore(gm: Pick<GMUnitState, "atk" | "int" | "stages">): number {
  return Math.max(getEffectiveGmAtk(gm), gm.int);
}

function chooseCampaignSpecialHighestThreatGm(next: EngineState): GMUnitState | null {
  const candidates = livingGms(next);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => {
    const threatCmp = getCampaignSpecialThreatScore(b) - getCampaignSpecialThreatScore(a);
    if (threatCmp !== 0) {
      return threatCmp;
    }
    const hpCmp = unitHpRatio(a) - unitHpRatio(b);
    if (hpCmp !== 0) {
      return hpCmp;
    }
    return compareNextActionValueForGm(a, b);
  });
  return candidates[0] ?? null;
}

function getCampaignSpecialFocusTarget(next: EngineState): GMUnitState | null {
  if (next.specialFocusRemainingEnemyActs <= 0 || !next.specialFocusTargetGmId) {
    clearCampaignSpecialFocus(next);
    return null;
  }
  const target = findLivingGmById(next, next.specialFocusTargetGmId);
  if (!target) {
    clearCampaignSpecialFocus(next);
    return null;
  }
  const targetRatio = unitHpRatio(target);
  const shouldBreak =
    livingGms(next).some((gm) => gm.id !== target.id && unitHpRatio(gm) <= targetRatio - 0.2);
  if (shouldBreak) {
    clearCampaignSpecialFocus(next);
    return null;
  }
  return target;
}

function ensureCampaignSpecialFocusTarget(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
): GMUnitState | null {
  if (policy.coordinationMode !== "focus_setup" || policy.sameTargetFocusTurns <= 0) {
    clearCampaignSpecialFocus(next);
    return null;
  }
  const existing = getCampaignSpecialFocusTarget(next);
  if (existing) {
    return existing;
  }
  const locked = getCampaignSpecialLockedTarget(next, enemy);
  const target = locked ?? chooseCampaignSpecialHighestThreatGm(next);
  if (!target) {
    return null;
  }
  next.specialFocusTargetGmId = target.id;
  next.specialFocusRemainingEnemyActs = policy.sameTargetFocusTurns;
  return target;
}

function consumeCampaignSpecialFocusAct(next: EngineState): void {
  if (next.specialFocusRemainingEnemyActs <= 0 || !next.specialFocusTargetGmId) {
    clearCampaignSpecialFocus(next);
    return;
  }
  next.specialFocusRemainingEnemyActs = Math.max(0, next.specialFocusRemainingEnemyActs - 1);
  if (next.specialFocusRemainingEnemyActs <= 0) {
    clearCampaignSpecialFocus(next);
  }
}

function chooseEnemyAttackTargetGmWeightedWithSettings(
  state: EngineState,
  enemy: EnemyUnitState,
  hpRatioK: number,
  repeatPenalty: number,
): GMUnitState | null {
  const candidates = livingGms(state);
  if (candidates.length === 0) {
    return null;
  }
  const penalty = Math.max(0.05, Math.min(1, repeatPenalty));
  const weighted = candidates.map((gm) => {
    const w = getEnemyHateAwareTargetWeight(gm, enemy, hpRatioK, penalty);
    return { gm, w };
  });
  const total = weighted.reduce((sum, row) => sum + row.w, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return chooseEnemyAttackTargetGmMinHpRatio(state);
  }
  let r = Math.random() * total;
  for (const row of weighted) {
    r -= row.w;
    if (r <= 0) {
      return row.gm;
    }
  }
  return weighted[weighted.length - 1]?.gm ?? null;
}

function chooseEnemyAttackTargetGmWithSettings(
  state: EngineState,
  enemy: EnemyUnitState,
  mode: EnemyTargetingMode,
  hpRatioK: number,
  alpha: number,
  repeatPenalty: number,
): GMUnitState | null {
  switch (mode) {
    case "uniform":
      return chooseEnemyAttackTargetGmUniform(state);
    case "weightedHpRatio":
      return chooseEnemyAttackTargetGmWeightedWithSettings(state, enemy, hpRatioK, repeatPenalty);
    case "mixed":
      if (Math.random() < 1 - Math.max(0, Math.min(1, alpha))) {
        return chooseEnemyAttackTargetGmUniform(state);
      }
      return chooseEnemyAttackTargetGmWeightedWithSettings(state, enemy, hpRatioK, repeatPenalty);
    case "minHpRatio":
    default:
      return chooseEnemyAttackTargetGmMinHpRatio(state);
  }
}

function chooseCampaignSpecialAttackTarget(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  options?: { allowFocus?: boolean },
): GMUnitState | null {
  const forcedTarget = consumeLockedEnemyTargetGm(next, enemy);
  if (forcedTarget) {
    return forcedTarget;
  }
  if (options?.allowFocus && policy.coordinationMode === "focus_setup") {
    const focusTarget = getCampaignSpecialFocusTarget(next);
    if (focusTarget) {
      return focusTarget;
    }
  }
  if (policy.useSharedTargetDefaults) {
    return chooseEnemyAttackTargetGm(next, enemy);
  }
  return chooseEnemyAttackTargetGmWithSettings(
    next,
    enemy,
    policy.targetingMode,
    policy.targetingHpRatioK,
    policy.targetingAlpha,
    policy.repeatPenalty,
  );
}

function castCampaignEnemySelfStageBuff(
  next: EngineState,
  enemy: EnemyUnitState,
  spellId: SpellId,
  stat: StageStat,
  delta: number,
  durationTurns: number,
  events: EngineEvent[],
): boolean {
  const spell = getSpellDef(spellId);
  if (!spell || enemy.mp < spell.mpCost) {
    return false;
  }
  enemy.mp = Math.max(0, enemy.mp - spell.mpCost);
  applyStageDelta(next, enemy, "enemy", "enemy", enemy.unitId, stat, delta, events, durationTurns);
  events.push(log(`${spell.name} applies ${stat.toUpperCase()} ${delta > 0 ? "+" : ""}${delta} to ${enemy.name}`));
  events.push({
    type: "SPELL_CAST",
    casterKind: "enemy",
    casterId: enemy.unitId,
    spellId: spell.id,
    tag: spell.tag,
    mpCost: spell.mpCost,
    targetIds: [enemy.unitId],
  });
  return true;
}

function pushCampaignEnemySpellCast(
  events: EngineEvent[],
  enemy: EnemyUnitState,
  spell: SpellDef,
  targetIds: string[],
): void {
  events.push({
    type: "SPELL_CAST",
    casterKind: "enemy",
    casterId: enemy.unitId,
    spellId: spell.id,
    tag: spell.tag,
    mpCost: spell.mpCost,
    targetIds,
  });
}

function castCampaignEnemyStageBuffOnEnemy(
  next: EngineState,
  enemy: EnemyUnitState,
  spellId: SpellId,
  target: EnemyUnitState,
  events: EngineEvent[],
): boolean {
  const spell = getSpellDef(spellId);
  if (
    !spell ||
    spell.effectKind !== "modify_stage" ||
    spell.target !== "ally_single" ||
    !spell.stageStat ||
    !spell.stageDelta ||
    spell.stageDelta <= 0 ||
    enemy.mp < spell.mpCost
  ) {
    return false;
  }
  enemy.mp = Math.max(0, enemy.mp - spell.mpCost);
  applyStageDelta(next, target, "enemy", "enemy", enemy.unitId, spell.stageStat, spell.stageDelta, events, spell.durationTurns);
  events.push(log(`${spell.name} applies ${spell.stageStat.toUpperCase()} +${spell.stageDelta} to ${target.name}`));
  pushCampaignEnemySpellCast(events, enemy, spell, [target.unitId]);
  return true;
}

function castCampaignEnemyStageDebuffOnGm(
  next: EngineState,
  enemy: EnemyUnitState,
  spellId: SpellId,
  target: GMUnitState,
  events: EngineEvent[],
): boolean {
  const spell = getSpellDef(spellId);
  if (
    !spell ||
    spell.effectKind !== "modify_stage" ||
    spell.target !== "enemy_single" ||
    !spell.stageStat ||
    !spell.stageDelta ||
    spell.stageDelta >= 0 ||
    enemy.mp < spell.mpCost
  ) {
    return false;
  }
  enemy.mp = Math.max(0, enemy.mp - spell.mpCost);
  applyStageDelta(next, target, "gm", "enemy", enemy.unitId, spell.stageStat, spell.stageDelta, events, spell.durationTurns);
  events.push(log(`${spell.name} applies ${spell.stageStat.toUpperCase()} ${spell.stageDelta} to GM#${target.slot}`));
  pushCampaignEnemySpellCast(events, enemy, spell, [target.id]);
  return true;
}

function castCampaignEnemyHealOnTarget(
  next: EngineState,
  enemy: EnemyUnitState,
  spellId: SpellId,
  target: EnemyUnitState,
  events: EngineEvent[],
): boolean {
  const spell = getSpellDef(spellId);
  if (!spell || spell.effectKind !== "heal" || spell.target !== "ally_single" || enemy.mp < spell.mpCost) {
    return false;
  }
  enemy.mp = Math.max(0, enemy.mp - spell.mpCost);
  const healAmount = Math.max(0, Math.floor(enemy.int * (spell.mult ?? 0)));
  const healed = Math.max(0, Math.min(target.maxHp, target.hp + healAmount) - target.hp);
  target.hp = Math.min(target.maxHp, target.hp + healAmount);
  pushHealEvent(events, "enemy", enemy.unitId, "enemy", target.unitId, healed);
  events.push(log(`${spell.name} heals ${target.name} for ${healed}`));
  pushCampaignEnemySpellCast(events, enemy, spell, [target.unitId]);
  return true;
}

function shouldUseCampaignSpecialTankAegis(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
): boolean {
  switch (policy.tankDefensiveMode) {
    case "missing_only":
      return (enemy.stages.def ?? 0) < 1;
    case "refresh_or_expiring":
      return shouldRefreshPositiveEnemyStage(enemy, "def");
    case "scored":
      if (!shouldRefreshPositiveEnemyStage(enemy, "def")) {
        return false;
      }
      if (unitHpRatio(enemy) <= 0.9) {
        return true;
      }
      return livingEnemies(next).some((ally) => ally.unitId !== enemy.unitId && unitHpRatio(ally) <= 0.7);
    default:
      return false;
  }
}

function chooseCampaignSpecialAdvancedAction(
  options: Array<{ choice: CampaignSpecialAdvancedChoice; score: number }>,
): CampaignSpecialAdvancedChoice | null {
  const candidates = options.filter((option) => option.score > 0);
  if (candidates.length <= 0) {
    return null;
  }
  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  if (!top) {
    return null;
  }
  const close = candidates.filter((candidate) => candidate.score >= top.score * 0.9);
  if (close.length <= 1) {
    return top.choice;
  }
  const total = close.reduce((sum, candidate) => sum + candidate.score, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return top.choice;
  }
  let r = Math.random() * total;
  for (const candidate of close) {
    r -= candidate.score;
    if (r <= 0) {
      return candidate.choice;
    }
  }
  return close[close.length - 1]?.choice ?? top.choice;
}

function runCampaignWave10TankAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  if (shouldUseCampaignSpecialTankAegis(next, enemy, policy) && castCampaignEnemySelfStageBuff(next, enemy, "Aegis", "def", 1, 3, events)) {
    return true;
  }
  const target = chooseCampaignSpecialAttackTarget(next, enemy, policy, { allowFocus: true });
  if (target) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      target,
      getCampaignHeavySingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = target.id;
    if (policy.coordinationMode === "focus_setup") {
      consumeCampaignSpecialFocusAct(next);
    }
  }
  return true;
}

function runCampaignWave10StrikerAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  if (policy.coordinationMode === "focus_setup") {
    ensureCampaignSpecialFocusTarget(next, enemy, policy);
  }
  const target = chooseCampaignSpecialAttackTarget(next, enemy, policy, { allowFocus: true });
  if (target) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      target,
      getCampaignHeavySingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = target.id;
    if (policy.coordinationMode === "focus_setup") {
      consumeCampaignSpecialFocusAct(next);
    }
  }
  return true;
}

function runCampaignWave10HealerAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  if (next.normalEnemyCourse === "beginner") {
    const selfTarget = getCampaignSpecialEnemySelf(next, enemy);
    if (selfTarget && selfTarget.hp < selfTarget.maxHp && unitHpRatio(selfTarget) <= policy.healSelfThreshold) {
      if (castCampaignEnemyHealOnTarget(next, enemy, "Cure", selfTarget, events)) {
        return true;
      }
    }
    const allyTarget = chooseCampaignSpecialLowestHpEnemy(next, {
      excludeUnitId: enemy.unitId,
      maxHpRatio: policy.healAllyThreshold,
    });
    if (allyTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", allyTarget, events)) {
      return true;
    }
  } else if (next.normalEnemyCourse === "intermediate") {
    const injuredAlly = chooseEnemyAllyHealTarget(next);
    if (injuredAlly && unitHpRatio(injuredAlly) < 0.78 && castSpell(next, enemy, "enemy", "Cure", events)) {
      return true;
    }
  } else {
    const urgentHealTarget = chooseCampaignSpecialLowestHpEnemy(next, { maxHpRatio: policy.healSelfThreshold });
    if (urgentHealTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", urgentHealTarget, events)) {
      return true;
    }
    const softHealTarget = chooseCampaignSpecialLowestHpEnemy(next, { maxHpRatio: policy.healAllyThreshold });
    const attackTarget = chooseCampaignSpecialAttackTarget(next, enemy, policy);
    const choice = chooseCampaignSpecialAdvancedAction([
      {
        choice: "heal",
        score: softHealTarget ? 0.7 + Math.max(0, policy.healAllyThreshold - unitHpRatio(softHealTarget)) * 2.5 : 0,
      },
      {
        choice: "attack",
        score: attackTarget ? 0.8 + (1 - unitHpRatio(attackTarget)) * 0.25 : 0,
      },
    ]);
    if (choice === "heal" && softHealTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", softHealTarget, events)) {
      return true;
    }
    if (choice === "attack" && attackTarget) {
      applyWave10EnemyRawDamageToGm(
        next,
        enemy,
        attackTarget,
        getCampaignLightSingleRaw(enemy),
        events,
        `${enemy.name} hits GM#{slot} for {amount}`,
      );
      next.lastBossTargetId = attackTarget.id;
      return true;
    }
  }
  const fallbackTarget = chooseCampaignSpecialAttackTarget(next, enemy, policy);
  if (fallbackTarget) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      fallbackTarget,
      getCampaignLightSingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = fallbackTarget.id;
  }
  return true;
}

function runCampaignWave20TankAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  if (shouldUseCampaignSpecialTankAegis(next, enemy, policy) && castCampaignEnemySelfStageBuff(next, enemy, "Aegis", "def", 1, 3, events)) {
    return true;
  }
  const target = chooseCampaignSpecialAttackTarget(next, enemy, policy, { allowFocus: true });
  if (target) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      target,
      getCampaignHeavySingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = target.id;
    if (policy.coordinationMode === "focus_setup") {
      consumeCampaignSpecialFocusAct(next);
    }
  }
  return true;
}

function runCampaignWave20StrikerAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  if (policy.coordinationMode === "focus_setup") {
    ensureCampaignSpecialFocusTarget(next, enemy, policy);
  }
  if (next.normalEnemyCourse === "beginner") {
    const debuffTarget = chooseHighestAtkGm(next, enemy);
    if (
      debuffTarget &&
      shouldApplyEnemyStageDebuff(debuffTarget, "atk") &&
      Math.random() < 0.35 &&
      castCampaignEnemyStageDebuffOnGm(next, enemy, "Enfeeble", debuffTarget, events)
    ) {
      return true;
    }
    const target = chooseCampaignSpecialAttackTarget(next, enemy, policy);
    if (target) {
      applyWave10EnemyRawDamageToGm(
        next,
        enemy,
        target,
        getCampaignHeavySingleRaw(enemy),
        events,
        `${enemy.name} hits GM#{slot} for {amount}`,
      );
      next.lastBossTargetId = target.id;
    }
    return true;
  }
  if (next.normalEnemyCourse === "intermediate") {
    const enfeeble = getSpellDef("Enfeeble");
    const target = chooseHighestAtkGm(next, enemy);
    if (
      target &&
      shouldApplyEnemyStageDebuff(target, "atk") &&
      enfeeble &&
      enemy.mp >= enfeeble.mpCost &&
      castSpell(next, enemy, "enemy", "Enfeeble", events)
    ) {
      return true;
    }
    if (target) {
      applyWave10EnemyRawDamageToGm(
        next,
        enemy,
        target,
        getCampaignHeavySingleRaw(enemy),
        events,
        `${enemy.name} hits GM#{slot} for {amount}`,
      );
      next.lastBossTargetId = target.id;
    }
    return true;
  }
  const focusTarget = ensureCampaignSpecialFocusTarget(next, enemy, policy);
  if (
    focusTarget &&
    unitHpRatio(focusTarget) > 0.35 &&
    shouldApplyEnemyStageDebuff(focusTarget, "atk") &&
    castCampaignEnemyStageDebuffOnGm(next, enemy, "Enfeeble", focusTarget, events)
  ) {
    consumeCampaignSpecialFocusAct(next);
    return true;
  }
  const attackTarget = chooseCampaignSpecialAttackTarget(next, enemy, policy, { allowFocus: true });
  if (attackTarget) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      attackTarget,
      getCampaignHeavySingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = attackTarget.id;
    consumeCampaignSpecialFocusAct(next);
  }
  return true;
}

function runCampaignWave20HealerAction(
  next: EngineState,
  enemy: EnemyUnitState,
  policy: CampaignSpecialAiCoursePolicy,
  events: EngineEvent[],
): boolean {
  const striker = next.enemyUnits.find(
    (ally) => ally.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID && ally.alive && ally.hp > 0,
  );
  if (next.normalEnemyCourse === "beginner") {
    const selfTarget = getCampaignSpecialEnemySelf(next, enemy);
    if (selfTarget && selfTarget.hp < selfTarget.maxHp && unitHpRatio(selfTarget) <= policy.healSelfThreshold) {
      if (castCampaignEnemyHealOnTarget(next, enemy, "Cure", selfTarget, events)) {
        return true;
      }
    }
    const allyTarget = chooseCampaignSpecialLowestHpEnemy(next, {
      excludeUnitId: enemy.unitId,
      maxHpRatio: policy.healAllyThreshold,
    });
    if (allyTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", allyTarget, events)) {
      return true;
    }
    if (
      striker &&
      shouldRefreshPositiveEnemyStage(striker, "atk") &&
      Math.random() < 0.4 &&
      castCampaignEnemyStageBuffOnEnemy(next, enemy, "Might", striker, events)
    ) {
      return true;
    }
    const target = chooseCampaignSpecialAttackTarget(next, enemy, policy);
    if (target) {
      applyWave10EnemyRawDamageToGm(
        next,
        enemy,
        target,
        getCampaignLightSingleRaw(enemy),
        events,
        `${enemy.name} hits GM#{slot} for {amount}`,
      );
      next.lastBossTargetId = target.id;
    }
    return true;
  }
  if (next.normalEnemyCourse === "intermediate") {
    const injuredAlly = chooseEnemyAllyHealTarget(next);
    if (injuredAlly && unitHpRatio(injuredAlly) < 0.72 && castSpell(next, enemy, "enemy", "Cure", events)) {
      return true;
    }
    const might = getSpellDef("Might");
    const buffTarget = chooseHighestAtkEnemy(next);
    if (
      buffTarget &&
      shouldRefreshPositiveEnemyStage(buffTarget, "atk") &&
      might &&
      enemy.mp >= might.mpCost &&
      castSpell(next, enemy, "enemy", "Might", events)
    ) {
      return true;
    }
    const target = chooseEnemyAttackTargetGm(next, enemy);
    if (target) {
      applyWave10EnemyRawDamageToGm(
        next,
        enemy,
        target,
        getCampaignLightSingleRaw(enemy),
        events,
        `${enemy.name} hits GM#{slot} for {amount}`,
      );
      next.lastBossTargetId = target.id;
    }
    return true;
  }
  const urgentHealTarget = chooseCampaignSpecialLowestHpEnemy(next, { maxHpRatio: policy.healSelfThreshold });
  if (urgentHealTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", urgentHealTarget, events)) {
    return true;
  }
  const softHealTarget = chooseCampaignSpecialLowestHpEnemy(next, { maxHpRatio: policy.healAllyThreshold });
  const attackTarget = chooseCampaignSpecialAttackTarget(next, enemy, policy);
  const choice = chooseCampaignSpecialAdvancedAction([
    {
      choice: "heal",
      score: softHealTarget ? 0.72 + Math.max(0, policy.healAllyThreshold - unitHpRatio(softHealTarget)) * 2.8 : 0,
    },
    {
      choice: "buff",
      score: striker && shouldRefreshPositiveEnemyStage(striker, "atk") ? 0.95 : 0,
    },
    {
      choice: "attack",
      score: attackTarget ? 0.8 + (1 - unitHpRatio(attackTarget)) * 0.25 : 0,
    },
  ]);
  if (choice === "buff" && striker && castCampaignEnemyStageBuffOnEnemy(next, enemy, "Might", striker, events)) {
    return true;
  }
  if (choice === "heal" && softHealTarget && castCampaignEnemyHealOnTarget(next, enemy, "Cure", softHealTarget, events)) {
    return true;
  }
  if (choice === "attack" && attackTarget) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      attackTarget,
      getCampaignLightSingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = attackTarget.id;
    return true;
  }
  const fallbackTarget = chooseCampaignSpecialAttackTarget(next, enemy, policy);
  if (fallbackTarget) {
    applyWave10EnemyRawDamageToGm(
      next,
      enemy,
      fallbackTarget,
      getCampaignLightSingleRaw(enemy),
      events,
      `${enemy.name} hits GM#{slot} for {amount}`,
    );
    next.lastBossTargetId = fallbackTarget.id;
  }
  return true;
}

function runCampaignSpecialEnemyAction(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): boolean {
  if (!isCampaignSpecialEncounter(next)) {
    clearCampaignSpecialFocus(next);
    return false;
  }
  const policy = getCampaignSpecialAiPolicy(next);
  if (policy.coordinationMode !== "focus_setup") {
    clearCampaignSpecialFocus(next);
  }
  if (isCampaignWave10EliteEncounter(next)) {
    if (enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID) {
      return runCampaignWave10TankAction(next, enemy, policy, events);
    }
    if (enemy.enemyId === CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID) {
      return runCampaignWave10StrikerAction(next, enemy, policy, events);
    }
    if (enemy.enemyId === CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID) {
      return runCampaignWave10HealerAction(next, enemy, policy, events);
    }
    return false;
  }
  if (!isCampaignWave20BossEncounter(next)) {
    return false;
  }
  if (enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID) {
    return runCampaignWave20TankAction(next, enemy, policy, events);
  }
  if (enemy.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID) {
    return runCampaignWave20StrikerAction(next, enemy, policy, events);
  }
  if (enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID) {
    return runCampaignWave20HealerAction(next, enemy, policy, events);
  }
  return false;
}

function runWave10BossEnemyAction(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): boolean {
  if (!isWave10BossEncounter(next)) {
    return false;
  }

  if (enemy.enemyId === W10_BOSS_ENEMY_ID) {
    const step = normalizeBossPhaseStep(next.bossPhaseStep);
    if (step <= 3) {
      events.push({
        type: "CHARGE_PROGRESS",
        sourceKind: "enemy",
        sourceId: enemy.unitId,
        current: step,
        max: 3,
      });
      events.push(log(`${enemy.name} charge (${step}/3)`));
    } else if (step === 4) {
      const targets = livingGms(next);
      events.push({
        type: "SPELL_CAST",
        casterKind: "enemy",
        casterId: enemy.unitId,
        spellId: "BossStep4",
        tag: "offensive_aoe",
        mpCost: 0,
        targetIds: targets.map((gm) => gm.id),
      });
      for (const target of targets) {
        const baseAmount = Math.max(0, Math.floor(target.hpMax * W10_BOSS_AOE_HP_RATE));
        const amount = applyIncomingDamageTakenMultiplier(next, baseAmount);
        const preHp = target.hp;
        recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
        target.hp = Math.max(0, target.hp - amount);
        recordEnemyHitOnGm(next, target.id, amount);
        pushDamageEvent(next, events, "enemy", enemy.unitId, "gm", target.id, amount);
        events.push(log(`${enemy.name} Step4 AoE hits GM#${target.slot} for ${amount}`));
        if (target.hp <= 0) {
          target.hp = 0;
          target.alive = false;
          recordFirstGmDeath(next, target);
          events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
          events.push(log(`GM#${target.slot} was defeated`));
          recordDirectDefeatCauseIfAllDown(next, {
            kind: "enemy_aoe",
            sourceId: enemy.unitId,
            sourceName: enemy.name,
            targetGm: target,
            detail: "Wave10 Boss Step4 AoE",
          });
        }
      }
      enemy.ct = 0;
    } else {
      const target = chooseEnemyAttackTargetGm(next, enemy);
      if (!target) {
        next.phase = "result";
        next.battleStatus = "ended";
        recordDirectDefeatCauseIfAllDown(next, {
          kind: "unknown",
          sourceId: enemy.unitId,
          sourceName: enemy.name,
          detail: "No valid GM target remained",
        });
        finalizeBattleWaveMetrics(next, events);
        events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
        events.push(log(`All GMs fell on wave ${next.wave}`));
      } else {
        const raw = W10_BOSS_STEP5_RAW;
        applyWave10EnemyRawDamageToGm(
          next,
          enemy,
          target,
          raw,
          events,
          `${enemy.name} Step5 hits GM#{slot} for {amount}`,
        );
        next.lastBossTargetId = target.id;
      }
    }
    next.bossPhaseStep = nextBossPhaseStep(step);
    return true;
  }

  if (enemy.enemyId === W10_ADD_DEF_ENEMY_ID || enemy.enemyId === W10_ADD_ATK_ENEMY_ID) {
    const boss = getWave10BossUnit(next);
    const step = normalizeBossPhaseStep(boss ? next.bossPhaseStep : 1);
    if (step <= 3) {
      const target = chooseWave10AddAttackTarget(next, enemy);
      if (target) {
        const raw = W10_ADD_ATTACK_RAW;
        applyWave10EnemyRawDamageToGm(next, enemy, target, raw, events, `${enemy.name} hits GM#{slot} for {amount}`);
      }
      return true;
    }

    const target = chooseEnemyDebuffTarget(next, enemy);
    if (!target) {
      return true;
    }
    if (enemy.enemyId === W10_ADD_DEF_ENEMY_ID) {
      applyStageDelta(next, target, "gm", "enemy", enemy.unitId, "def", -1, events);
      events.push({
        type: "SPELL_CAST",
        casterKind: "enemy",
        casterId: enemy.unitId,
        spellId: "AddDefDebuff",
        tag: "buff",
        mpCost: 0,
        targetIds: [target.id],
      });
      events.push(log(`${enemy.name} applies DEF stage -1 to GM#${target.slot}`));
    } else {
      applyStageDelta(next, target, "gm", "enemy", enemy.unitId, "atk", -1, events);
      events.push({
        type: "SPELL_CAST",
        casterKind: "enemy",
        casterId: enemy.unitId,
        spellId: "AddAtkDebuff",
        tag: "buff",
        mpCost: 0,
        targetIds: [target.id],
      });
      events.push(log(`${enemy.name} applies ATK stage -1 to GM#${target.slot}`));
    }
    return true;
  }

  return false;
}

export function castSpell(
  next: EngineState,
  caster: GMUnitState | EnemyUnitState,
  casterKind: "gm" | "enemy",
  spellId: SpellId,
  events: EngineEvent[],
  options?: {
    supportMode?: boolean;
    powerMultiplier?: number;
    chainDamageMeta?: ChainDamageMeta;
    trackHealingBySpell?: boolean;
    healingSourceKind?: HealingSourceKind | null;
    originKind?: "spell" | "card";
  },
): boolean {
  const gmCaster = casterKind === "gm" ? (caster as GMUnitState) : null;
  const enemyCaster = casterKind === "enemy" ? (caster as EnemyUnitState) : null;
  const casterSourceId = gmCaster ? gmCaster.id : enemyCaster?.unitId ?? "unknown";
  const spell = getSpellDef(spellId);
  const casterAilment = gmCaster?.ailment ?? enemyCaster?.ailment ?? null;
  const isCardOriginSpell = options?.originKind === "card";
  if (casterAilment?.type === "silence" && !isCardOriginSpell) {
    return false;
  }
  if (!spell) {
    return false;
  }
  const resolvedSpellId = spell.id;
  const resolvedMpCost = isCardOriginSpell ? 0 : spell.mpCost;
  if (caster.mp < resolvedMpCost) {
    return false;
  }
  caster.mp = Math.max(0, caster.mp - resolvedMpCost);
  const powerMultiplier = Math.max(0, options?.powerMultiplier ?? 1);
  const targetIds: string[] = [];
  const supportMode = !!options?.supportMode;

  switch (spell.effectKind) {
    case "cleanse_ailment": {
      if (gmCaster) {
        const target = chooseAllyCleanseTargetForGm(next, gmCaster, supportMode, spell.remove);
        if (!target) return false;
        targetIds.push(target.id);
        if (target.ailment) {
          removeAilment(next, target, "gm", "gm", gmCaster.id, "cleanse", events);
        }
        events.push(log(`Cleanse used on GM#${target.slot}`));
      } else if (enemyCaster) {
        const target = chooseEnemyAllyCleanseTarget(next, enemyCaster);
        if (!target) return false;
        targetIds.push(target.unitId);
        if (target.ailment) {
          const allowed = spell.remove ?? enemyCaster.cleanseAilments ?? [];
          if (allowed.length <= 0 || allowed.includes(target.ailment.type)) {
            removeAilment(next, target, "enemy", "enemy", enemyCaster.unitId, "cleanse", events);
          }
        }
        events.push(log(`${enemyCaster.name} uses Cleanse`));
      } else {
        return false;
      }
      break;
    }
    case "inflict_ailment": {
      const ailmentType = spell.ailment;
      if (!ailmentType) {
        return false;
      }
      if (gmCaster) {
        const target = chooseGmAilmentTargetEnemy(next, ailmentType);
        if (!target) return false;
        targetIds.push(target.unitId);
        applyAilment(next, target, "enemy", "gm", gmCaster.id, ailmentType, events);
        events.push(log(`${spell.name} targets ${target.name}`));
      } else if (enemyCaster) {
        const target = chooseEnemyAilmentTarget(next, ailmentType, enemyCaster);
        if (!target) return false;
        targetIds.push(target.id);
        applyAilment(next, target, "gm", "enemy", enemyCaster.unitId, ailmentType, events);
        events.push(log(`${enemyCaster.name} uses ${spell.name} on GM#${target.slot}`));
      } else {
        return false;
      }
      break;
    }
    case "damage": {
      const mult = spell.mult ?? 0;
      if (gmCaster) {
        if (spell.target === "enemy_single") {
          const target = chooseGmAttackTargetEnemy(next);
          if (!target) return false;
          targetIds.push(target.unitId);
          const amount = rollDamage(gmCaster.int * mult * powerMultiplier, getEnemyDr(target));
          const preHp = target.hp;
          recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
          target.hp = Math.max(0, target.hp - amount);
          pushDamageEvent(next, events, "gm", casterSourceId, "enemy", target.unitId, amount, options?.chainDamageMeta);
          events.push(log(`${spell.name} hits ${target.name} for ${amount}`));
          if (target.hp <= 0) {
            onEnemyKilled(next, target, events);
          }
        } else if (spell.target === "enemy_all") {
          const targets = livingEnemies(next);
          if (targets.length === 0) return false;
          const aoePoolRaw = gmCaster.int * mult * powerMultiplier;
          const perTargetRaw = getOffensiveAoePerTargetRaw(aoePoolRaw, targets.length);
          for (const target of targets) {
            targetIds.push(target.unitId);
            const amount = rollDamage(perTargetRaw, getEnemyDr(target));
            const preHp = target.hp;
            recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
            target.hp = Math.max(0, target.hp - amount);
            pushDamageEvent(next, events, "gm", casterSourceId, "enemy", target.unitId, amount, options?.chainDamageMeta);
            events.push(log(`${spell.name} hits ${target.name} for ${amount}`));
            if (target.hp <= 0) {
              onEnemyKilled(next, target, events);
              if (!isBattleStillRunning(next)) {
                break;
              }
            }
          }
        } else {
          return false;
        }
      } else if (enemyCaster) {
        if (spell.target === "enemy_single") {
          const target = chooseEnemyAttackTargetGm(next, enemyCaster);
          if (!target) return false;
          targetIds.push(target.id);
          const raw = enemyCaster.int * mult * powerMultiplier;
          const baseDr = getGmDr(target);
          const fillRatio = getTotalFillRatio(next);
          const lowReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"));
          const lowThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD");
          const lowThreshold = lowThresholdPassive > 0 ? Math.max(0, Math.min(1, lowThresholdPassive)) : 1;
          const highReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"));
          const highThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH");
          const highThreshold = highThresholdPassive > 0 ? Math.max(0, Math.min(1, highThresholdPassive)) : 1;
          let drExtra = 0;
          if (highReduction > 0 && fillRatio >= highThreshold) {
            drExtra = highReduction;
          } else if (lowReduction > 0 && fillRatio >= lowThreshold) {
            drExtra = lowReduction;
          }
          const amount = applyIncomingDamageTakenMultiplier(next, rollDamage(raw, Math.max(baseDr, drExtra)));
          const preHp = target.hp;
          recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
          target.hp = Math.max(0, target.hp - amount);
          enemyCaster.lastTargetGmId = target.id;
          recordEnemyHitOnGm(next, target.id, amount);
          pushDamageEvent(next, events, "enemy", casterSourceId, "gm", target.id, amount);
          events.push(log(`${spell.name} hits GM#${target.slot} for ${amount}`));
          if (target.hp <= 0) {
            target.hp = 0;
            target.alive = false;
            recordFirstGmDeath(next, target);
            events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
            events.push(log(`GM#${target.slot} was defeated`));
            recordDirectDefeatCauseIfAllDown(next, {
              kind: "enemy_attack",
              sourceId: enemyCaster.unitId,
              sourceName: enemyCaster.name,
              targetGm: target,
              detail: `${spell.name}`,
            });
          }
        } else if (spell.target === "enemy_all") {
          const targets = livingGms(next);
          if (targets.length === 0) return false;
          const aoePoolRaw = enemyCaster.int * mult * powerMultiplier;
          const perTargetRaw = getOffensiveAoePerTargetRaw(aoePoolRaw, targets.length);
          for (const target of targets) {
            targetIds.push(target.id);
            const baseDr = getGmDr(target);
            const fillRatio = getTotalFillRatio(next);
            const lowReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"));
            const lowThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD");
            const lowThreshold = lowThresholdPassive > 0 ? Math.max(0, Math.min(1, lowThresholdPassive)) : 1;
            const highReduction = Math.max(0, getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"));
            const highThresholdPassive = getLeaderPassiveTotal(next, "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH");
            const highThreshold = highThresholdPassive > 0 ? Math.max(0, Math.min(1, highThresholdPassive)) : 1;
            let drExtra = 0;
            if (highReduction > 0 && fillRatio >= highThreshold) {
              drExtra = highReduction;
            } else if (lowReduction > 0 && fillRatio >= lowThreshold) {
              drExtra = lowReduction;
            }
            const amount = applyIncomingDamageTakenMultiplier(next, rollDamage(perTargetRaw, Math.max(baseDr, drExtra)));
            const preHp = target.hp;
            recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
            target.hp = Math.max(0, target.hp - amount);
            enemyCaster.lastTargetGmId = target.id;
            recordEnemyHitOnGm(next, target.id, amount);
            pushDamageEvent(next, events, "enemy", casterSourceId, "gm", target.id, amount);
            events.push(log(`${spell.name} hits GM#${target.slot} for ${amount}`));
            if (target.hp <= 0) {
              target.hp = 0;
              target.alive = false;
              recordFirstGmDeath(next, target);
              events.push({ type: "UNIT_DIED", unitKind: "gm", unitId: target.id });
              events.push(log(`GM#${target.slot} was defeated`));
              recordDirectDefeatCauseIfAllDown(next, {
                kind: "enemy_aoe",
                sourceId: enemyCaster.unitId,
                sourceName: enemyCaster.name,
                targetGm: target,
                detail: `${spell.name}`,
              });
            }
          }
        } else {
          return false;
        }
      } else {
        return false;
      }
      break;
    }
    case "heal": {
      if (gmCaster) {
        const healAmount = Math.max(0, Math.floor(gmCaster.int * (spell.mult ?? 0) * powerMultiplier));
        const healingSourceKind = options?.healingSourceKind ?? "spell";
        const healingBySpellId = options?.trackHealingBySpell === false ? null : resolvedSpellId;
        if (spell.target === "ally_all") {
          const targets = livingGms(next);
          if (targets.length === 0) return false;
          for (const target of targets) {
            targetIds.push(target.id);
            const healed = Math.max(0, Math.min(target.hpMax, target.hp + healAmount) - target.hp);
            target.hp = Math.min(target.hpMax, target.hp + healAmount);
            pushHealEvent(events, "gm", gmCaster.id, "gm", target.id, healed);
            recordHealingDone(next, gmCaster, target, healed, { sourceKind: healingSourceKind, spellId: healingBySpellId });
            events.push(log(`${spell.name} heals GM#${target.slot} for ${healed}`));
          }
        } else {
          const target = chooseAllyTargetForSupport(next, gmCaster, supportMode);
          if (!target) return false;
          targetIds.push(target.id);
          const healed = Math.max(0, Math.min(target.hpMax, target.hp + healAmount) - target.hp);
          target.hp = Math.min(target.hpMax, target.hp + healAmount);
          pushHealEvent(events, "gm", gmCaster.id, "gm", target.id, healed);
          recordHealingDone(next, gmCaster, target, healed, { sourceKind: healingSourceKind, spellId: healingBySpellId });
          events.push(log(`${spell.name} heals GM#${target.slot} for ${healed}`));
        }
      } else if (enemyCaster) {
        const healAmount = Math.max(0, Math.floor(enemyCaster.int * (spell.mult ?? 0) * powerMultiplier));
        if (spell.target === "ally_all") {
          const targets = livingEnemies(next).filter((target) => target.hp < target.maxHp);
          if (targets.length === 0) return false;
          for (const target of targets) {
            targetIds.push(target.unitId);
            const healed = Math.max(0, Math.min(target.maxHp, target.hp + healAmount) - target.hp);
            target.hp = Math.min(target.maxHp, target.hp + healAmount);
            pushHealEvent(events, "enemy", enemyCaster.unitId, "enemy", target.unitId, healed);
            events.push(log(`${spell.name} heals ${target.name} for ${healed}`));
          }
        } else {
          const target = chooseEnemyAllyHealTarget(next);
          if (!target) return false;
          targetIds.push(target.unitId);
          const healed = Math.max(0, Math.min(target.maxHp, target.hp + healAmount) - target.hp);
          target.hp = Math.min(target.maxHp, target.hp + healAmount);
          pushHealEvent(events, "enemy", enemyCaster.unitId, "enemy", target.unitId, healed);
          events.push(log(`${spell.name} heals ${target.name} for ${healed}`));
        }
      } else {
        return false;
      }
      break;
    }
    case "shield": {
      if (!gmCaster) return false;
      const target = chooseGmBuffSpellTarget(next, gmCaster, spell, supportMode);
      if (!target) return false;
      targetIds.push(target.id);
      target.shieldUntilAct = true;
      events.push(log(`${spell.name} grants Brace to GM#${target.slot}`));
      applyTankFocusLock(next, gmCaster, events);
      break;
    }
    case "modify_stage": {
      const stat = spell.stageStat;
      const delta = spell.stageDelta;
      if (!stat || !delta) {
        return false;
      }
      if (gmCaster) {
        if (spell.target === "ally_single") {
          let target = chooseGmBuffSpellTarget(next, gmCaster, spell, supportMode);
          if (!target && delta > 0) {
            target = chooseSelfGmTarget(next, gmCaster);
          }
          if (!target) return false;
          targetIds.push(target.id);
          applyStageDelta(next, target, "gm", "gm", gmCaster.id, stat, delta, events, spell.durationTurns);
          events.push(log(`${spell.name} applies ${stat.toUpperCase()} ${delta > 0 ? "+" : ""}${delta} to GM#${target.slot}`));
        } else if (spell.target === "enemy_single") {
          const target = chooseEnemyDebuffSpellTarget(next, spell);
          if (!target) return false;
          targetIds.push(target.unitId);
          applyStageDelta(next, target, "enemy", "gm", gmCaster.id, stat, delta, events, spell.durationTurns);
          events.push(log(`${spell.name} applies ${stat.toUpperCase()} ${delta > 0 ? "+" : ""}${delta} to ${target.name}`));
        } else {
          return false;
        }
      } else if (enemyCaster) {
        if (spell.target === "ally_single" && delta > 0) {
          const target =
            spell.id === "Aegis"
              ? chooseEnemyDefensiveSpellTarget(next, enemyCaster, spell)
              : chooseEnemyBuffSpellTarget(next, enemyCaster, spell);
          if (!target) return false;
          targetIds.push(target.unitId);
          applyStageDelta(next, target, "enemy", "enemy", enemyCaster.unitId, stat, delta, events, spell.durationTurns);
          events.push(log(`${spell.name} applies ${stat.toUpperCase()} ${delta > 0 ? "+" : ""}${delta} to ${target.name}`));
        } else if (spell.target === "enemy_single" && delta < 0) {
          const target = chooseEnemyDebuffSpellTargetGm(next, enemyCaster, spell);
          if (!target) return false;
          targetIds.push(target.id);
          applyStageDelta(next, target, "gm", "enemy", enemyCaster.unitId, stat, delta, events, spell.durationTurns);
          events.push(log(`${spell.name} applies ${stat.toUpperCase()} ${delta > 0 ? "+" : ""}${delta} to GM#${target.slot}`));
        } else {
          return false;
        }
      } else {
        return false;
      }
      break;
    }
    case "ward": {
      const durationTurns = spell.durationTurns ?? 1;
      if (gmCaster) {
        if (spell.target === "ally_all") {
          const targets = livingGms(next);
          if (targets.length === 0) return false;
          for (const target of targets) {
            targetIds.push(target.id);
            applyWard(target, "gm", durationTurns, events, { sourceGmId: gmCaster.id, sourceSpellId: resolvedSpellId });
          }
        } else {
          let target = chooseGmBuffSpellTarget(next, gmCaster, spell, supportMode);
          if (!target) {
            target = chooseSelfGmTarget(next, gmCaster);
          }
          if (!target) return false;
          targetIds.push(target.id);
          applyWard(target, "gm", durationTurns, events, { sourceGmId: gmCaster.id, sourceSpellId: resolvedSpellId });
        }
      } else if (enemyCaster) {
        if (spell.target === "ally_all") {
          const targets = livingEnemies(next);
          if (targets.length === 0) return false;
          for (const target of targets) {
            targetIds.push(target.unitId);
            applyWard(target, "enemy", durationTurns, events);
          }
        } else {
          const target = chooseEnemyDefensiveSpellTarget(next, enemyCaster, spell);
          if (!target) return false;
          targetIds.push(target.unitId);
          applyWard(target, "enemy", durationTurns, events);
        }
      } else {
        return false;
      }
      break;
    }
    default:
      return false;
  }

  events.push({
    type: "SPELL_CAST",
    casterKind,
    casterId: casterSourceId,
    spellId: resolvedSpellId,
    tag: spell.tag,
    mpCost: resolvedMpCost,
    targetIds,
  });
  if (gmCaster) {
    const summaryRow = ensureResultGmSummary(next.resultSummary, gmCaster, next.wave);
    incrementSpellCastCount(summaryRow, resolvedSpellId);
    recordSpellTargetCounts(next, gmCaster.id, resolvedSpellId, targetIds);
  }
  return true;
}

function ensureBattleWaveMetrics(next: EngineState): BattleWaveMetricsState {
  if (!next.battleWaveMetrics || next.battleWaveMetrics.wave !== next.wave) {
    next.battleWaveMetrics = {
      wave: next.wave,
      subBattleIndex: next.subBattleIndex,
      battlesThisWave: next.battlesThisWave,
      waveBudget: next.encounterWaveBudget,
      subBattleBudget: next.encounterSubBudget,
      tickCount: 0,
      turnCount: 0,
      enemyCountStart: next.enemyUnits.filter((e) => e.alive && e.hp > 0).length,
      gmHpStartSum: next.gms.reduce((sum, gm) => sum + Math.max(0, gm.hp), 0),
      gmHpMaxSum: next.gms.reduce((sum, gm) => sum + Math.max(0, gm.hpMax), 0),
      gmIds: next.gms.map((gm) => gm.id),
      gmParticipatingStart: next.gms.map((gm) => gm.alive && gm.hp > 0),
      damageDealtByGm: next.gms.map(() => 0),
      damageTaken: next.gms.map(() => 0),
      hitsTaken: next.gms.map(() => 0),
      chainTriggeredCount: 0,
      overkillDamage: 0,
      firstDeathTick: null,
      firstDeathGmIndex: null,
    };
  }
  return next.battleWaveMetrics;
}

function recordOverkill(metrics: BattleWaveMetricsState, preHp: number, damage: number): void {
  if (preHp > 0 && damage > preHp) {
    metrics.overkillDamage += damage - preHp;
  }
}

function recordEnemyHitOnGm(next: EngineState, gmId: string, amount: number): void {
  const metrics = ensureBattleWaveMetrics(next);
  const index = metrics.gmIds.indexOf(gmId);
  const applied = Math.max(0, amount);
  if (index < 0) {
    const gm = next.gms.find((row) => row.id === gmId);
    if (gm) {
      const summaryRow = ensureResultGmSummary(next.resultSummary, gm, next.wave);
      summaryRow.damageTaken += applied;
      next.resultSummary.totalDamageTaken += applied;
    }
    return;
  }
  metrics.damageTaken[index] = (metrics.damageTaken[index] ?? 0) + applied;
  metrics.hitsTaken[index] = (metrics.hitsTaken[index] ?? 0) + 1;
  const gm = next.gms[index];
  if (gm) {
    const summaryRow = ensureResultGmSummary(next.resultSummary, gm, next.wave);
    summaryRow.damageTaken += applied;
    next.resultSummary.totalDamageTaken += applied;
  }
}

function recordGmDamageDealt(next: EngineState, sourceId: string, amount: number): void {
  const metrics = ensureBattleWaveMetrics(next);
  const index = metrics.gmIds.indexOf(sourceId);
  const dealt = Math.max(0, amount);
  if (index < 0) {
    const gm = next.gms.find((row) => row.id === sourceId);
    if (gm) {
      const summaryRow = ensureResultGmSummary(next.resultSummary, gm, next.wave);
      summaryRow.damageDealt += dealt;
      next.resultSummary.totalDamageDealt += dealt;
    }
    return;
  }
  metrics.damageDealtByGm[index] = (metrics.damageDealtByGm[index] ?? 0) + dealt;
  const gm = next.gms[index];
  if (gm) {
    const summaryRow = ensureResultGmSummary(next.resultSummary, gm, next.wave);
    summaryRow.damageDealt += dealt;
    next.resultSummary.totalDamageDealt += dealt;
  }
}

function recordChainTriggered(next: EngineState): void {
  const metrics = ensureBattleWaveMetrics(next);
  metrics.chainTriggeredCount += 1;
}

function recordFirstGmDeath(next: EngineState, gm: GMUnitState): void {
  const metrics = ensureBattleWaveMetrics(next);
  if (metrics.firstDeathTick === null) {
    metrics.firstDeathTick = metrics.tickCount;
    metrics.firstDeathGmIndex = Math.max(0, gm.slot - 1);
  }
  const row = ensureResultGmSummary(next.resultSummary, gm, next.wave);
  row.knockoutCount += 1;
}

function finalizeBattleWaveMetrics(next: EngineState, events: EngineEvent[]): void {
  const metrics = next.battleWaveMetrics;
  if (!metrics) {
    return;
  }
  const totalDamage = metrics.damageTaken.reduce((sum, v) => sum + v, 0);
  const totalHits = metrics.hitsTaken.reduce((sum, v) => sum + v, 0);
  const damageDealtTotal = metrics.damageDealtByGm.reduce((sum, v) => sum + Math.max(0, v), 0);
  const maxDamage = metrics.damageTaken.reduce((max, v) => Math.max(max, v), 0);
  const maxHits = metrics.hitsTaken.reduce((max, v) => Math.max(max, v), 0);
  next.resultSummary.totalSubBattles += 1;
  next.resultSummary.totalTurns += Math.max(0, metrics.turnCount);
  const waveSummary = ensureResultWaveSummary(next.resultSummary, metrics.wave);
  waveSummary.subBattles += 1;
  waveSummary.totalTurns += Math.max(0, metrics.turnCount);
  waveSummary.damageDealt += damageDealtTotal;
  waveSummary.damageTaken += totalDamage;
  metrics.gmIds.forEach((gmId, index) => {
    const gm = next.gms.find((row) => row.id === gmId);
    if (!gm) {
      return;
    }
    const row = ensureResultGmSummary(next.resultSummary, gm, metrics.wave);
    if (metrics.gmParticipatingStart[index]) {
      row.subBattlesParticipated += 1;
      row.teamDamageWhileActive += damageDealtTotal;
      if (gm.alive && gm.hp > 0) {
        row.subBattlesSurvived += 1;
      }
    }
  });
  events.push({
    type: "WAVE_METRICS",
    encounterId: next.encounterId,
    wave: metrics.wave,
    subBattleIndex: metrics.subBattleIndex,
    battlesThisWave: metrics.battlesThisWave,
    tickCount: metrics.tickCount,
    turnCount: metrics.turnCount,
    waveBudget: metrics.waveBudget,
    subBattleBudget: metrics.subBattleBudget,
    enemyCountStart: metrics.enemyCountStart,
    gmHpStartSum: metrics.gmHpStartSum,
    gmHpMaxSum: metrics.gmHpMaxSum,
    gmHpEndSum: next.gms.reduce((sum, gm) => sum + Math.max(0, gm.hp), 0),
    gmIds: [...metrics.gmIds],
    damageDealtByGm: [...metrics.damageDealtByGm],
    damageDealtTotal,
    damageTaken: [...metrics.damageTaken],
    hitsTaken: [...metrics.hitsTaken],
    chainTriggeredCount: metrics.chainTriggeredCount,
    focusDamageShareMax: totalDamage > 0 ? maxDamage / totalDamage : 0,
    focusHitsShareMax: totalHits > 0 ? maxHits / totalHits : 0,
    firstDeathTick: metrics.firstDeathTick,
    firstDeathGmIndex: metrics.firstDeathGmIndex,
    overkillDamage: metrics.overkillDamage,
    visualEnd: captureBattleUnitVisualSnapshot(next),
  });
  next.battleWaveMetrics = null;
}

function applyInterBattleHeal(next: EngineState, ratio = 0.05): number {
  const leaderHealRatioAdd = getLeaderInterBattleHealRatioAdd(next);
  const upgradeHealRatioAdd = getShopHealUpgradeRatioAdd(next);
  const totalHealRatio = Math.max(0, ratio + leaderHealRatioAdd + upgradeHealRatioAdd);
  let totalHealed = 0;
  for (const gm of next.gms) {
    if (!gm.alive || gm.hp <= 0) {
      continue;
    }
    const heal = Math.floor(gm.hpMax * totalHealRatio);
    if (heal <= 0) {
      continue;
    }
    const healed = Math.max(0, Math.min(gm.hpMax, gm.hp + heal) - gm.hp);
    gm.hp = Math.min(gm.hpMax, gm.hp + heal);
    totalHealed += healed;
    recordHealingReceived(next, gm, healed);
  }
  next.interBattleHealAppliedLast = totalHealed;
  next.interBattleHealAppliedThisWave += totalHealed;
  next.interBattleHealAppliedTotal += totalHealed;
  return totalHealed;
}

function applyInterBattleMpHeal(next: EngineState): number {
  const flatHeal = Math.max(0, INTER_BATTLE_MP_HEAL_FLAT_BASE + getLeaderInterBattleMpHealFlat(next));
  if (flatHeal <= 0) {
    return 0;
  }
  let totalHealed = 0;
  for (const gm of next.gms) {
    if (!gm.alive || gm.hp <= 0) {
      continue;
    }
    const healed = Math.max(0, Math.min(gm.mpMax, gm.mp + flatHeal) - gm.mp);
    gm.mp = Math.min(gm.mpMax, gm.mp + flatHeal);
    totalHealed += healed;
  }
  return totalHealed;
}

function applyWaveCampRecovery(next: EngineState): { hpRecovered: number; mpRecovered: number } {
  const hpRecovered = applyInterBattleHeal(next, 1);
  let mpRecovered = 0;
  for (const gm of next.gms) {
    if (!gm.alive || gm.hp <= 0) {
      continue;
    }
    const mpMax = Math.max(0, gm.mpMax);
    const currentMp = Math.max(0, gm.mp);
    const restored = Math.max(0, mpMax - currentMp);
    gm.mp = mpMax;
    mpRecovered += restored;
  }
  return { hpRecovered, mpRecovered };
}

function applyCampAutoRevive(next: EngineState): { hpRecovered: number; mpRecovered: number; revivedCount: number } {
  let hpRecovered = 0;
  let mpRecovered = 0;
  let revivedCount = 0;

  for (const gm of next.gms) {
    if (gm.hp > 0) {
      continue;
    }

    const hpBase = Math.max(1, gm.hpMax);
    const revivedHp = Math.max(1, Math.min(hpBase, Math.ceil(hpBase * CAMP_AUTO_REVIVE_HP_RATIO)));
    const mpBase = Math.max(0, gm.mpMax);
    const revivedMp = Math.max(0, Math.min(mpBase, Math.ceil(mpBase * CAMP_AUTO_REVIVE_MP_RATIO)));
    const previousHp = Math.max(0, gm.hp);
    const previousMp = Math.max(0, gm.mp);

    gm.hp = revivedHp;
    gm.mp = revivedMp;
    gm.alive = true;
    gm.participating = true;
    gm.ct = 0;
    gm.guardUntilAct = false;
    gm.shieldUntilAct = false;
    gm.atkDebuffRateUntilAct = 0;
    gm.defDebuffDeltaUntilAct = 0;
    gm.bossSourceAtkDebuffRate = 0;
    gm.bossSourceAtkDebuffEnemyId = null;
    gm.bossSourceDefDebuffRate = 0;
    gm.bossSourceDefDebuffEnemyId = null;
    gm.ailment = null;
    gm.bind = null;
    gm.ward = null;
    clearStageContributions(gm);
    gm.skipNextAct = false;

    const healedHp = Math.max(0, revivedHp - previousHp);
    const healedMp = Math.max(0, revivedMp - previousMp);
    if (healedHp > 0) {
      recordHealingReceived(next, gm, healedHp);
      hpRecovered += healedHp;
    }
    mpRecovered += healedMp;
    revivedCount += 1;
  }

  return { hpRecovered, mpRecovered, revivedCount };
}

function markWaveCleared(next: EngineState, events: EngineEvent[]): void {
  const currentSub = next.subBattleIndex;
  const battlesThisWave = next.battlesThisWave;
  for (const enemy of next.enemyUnits) {
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.alive = false;
    }
  }
  const hasNextSubBattle = currentSub + 1 < battlesThisWave;
  finalizeBattleWaveMetrics(next, events);
  events.push({
    type: "WAVE_CLEARED",
    wave: next.wave,
    subBattleIndex: currentSub,
    battlesThisWave,
    waveCompleted: !hasNextSubBattle,
  });

  if (next.runMode === "expedition") {
    next.phase = "expedition";
    next.battleStatus = "ended";
    return;
  }

  if (hasNextSubBattle) {
    const interBattleHealed = applyInterBattleHeal(next, next.interBattleHealRatio);
    const interBattleMpHealed = applyInterBattleMpHeal(next);
    if (interBattleHealed > 0 || interBattleMpHealed > 0) {
      events.push(log(`Inter-battle heal +${interBattleHealed} HP / +${interBattleMpHealed} MP total`));
    }
    const prepared = startNextSubBattle(next);
    next.phase = prepared.phase;
    next.battleStatus = prepared.battleStatus;
    next.encounterId = prepared.encounterId;
    next.wave = prepared.wave;
    next.subBattleIndex = prepared.subBattleIndex;
    next.battlesThisWave = prepared.battlesThisWave;
    next.isBossWave = prepared.isBossWave;
    next.battleTier = prepared.battleTier;
    next.encounterWaveBudget = prepared.encounterWaveBudget;
    next.encounterSubBudget = prepared.encounterSubBudget;
    next.enemyUnits = prepared.enemyUnits;
    next.gms = prepared.gms;
    next.carriages = prepared.carriages;
    next.battleWaveMetrics = prepared.battleWaveMetrics;
    events.push(
      log(`Battle ${currentSub + 1}/${battlesThisWave} cleared; next battle ${next.subBattleIndex + 1}/${next.battlesThisWave} ready`),
    );
    return;
  }

  if (shouldClearRunAtWave(next.runMode, next.wave)) {
    next.phase = "result";
    next.battleStatus = "ended";
    next.lastClearedWave = next.wave;
    next.resultSummary.outcome = "cleared";
    events.push(log(`Run cleared at wave ${next.wave}`));
    return;
  }

  const { hpRecovered: campHealed, mpRecovered: campMpRecovered } = applyWaveCampRecovery(next);
  if (campHealed > 0 || campMpRecovered > 0) {
    events.push(log(`Camp recovery +${campHealed} HP / +${campMpRecovered} MP total`));
  }
  const { hpRecovered: autoReviveHp, mpRecovered: autoReviveMp, revivedCount } = applyCampAutoRevive(next);
  if (revivedCount > 0) {
    events.push(log(`Camp auto-revive +${autoReviveHp} HP / +${autoReviveMp} MP total (${revivedCount})`));
  }
  const { baseGold, goldPerkBonus, goldCardBonus, gold: rewardGold } = calcWaveClearGold(next);
  next.gold += rewardGold;
  next.resultSummary.waveRewardGold += rewardGold;
  events.push(log(`Wave clear reward +${rewardGold}g applied (${baseGold} + ${goldPerkBonus} + ${goldCardBonus})`));
  next.phase = "camp";
  next.battleStatus = "ended";
  next.lastClearedWave = next.wave;
}

function onEnemyKilled(next: EngineState, enemy: EnemyUnitState, events: EngineEvent[]): void {
  enemy.hp = 0;
  enemy.alive = false;
  events.push({ type: "UNIT_DIED", unitKind: "enemy", unitId: enemy.unitId });
  events.push(log(`${enemy.name} was defeated`));
  if (livingEnemies(next).length === 0) {
    stageTerminalVisualAfter(events, next);
    markWaveCleared(next, events);
  }
}

interface ActivationDurationBoundary {
  stages: StageContributionBoundary;
  ward: WardState | null;
  ailment: GMUnitState["ailment"];
  bind: GMUnitState["bind"];
}

function captureActivationDurationBoundary(
  unit: GMUnitState | EnemyUnitState,
): ActivationDurationBoundary {
  return {
    stages: captureStageContributionBoundary(unit),
    ward: unit.ward,
    ailment: unit.ailment,
    bind: unit.bind,
  };
}

function chainPowerMultiplier(chainLen: number): number {
  // Chain scaling is handled by rank-tier effect selection (rank1/2/3/4 definitions).
  void chainLen;
  return 1;
}

function resolveCardDefForChainTier(cardId: string, tier: 1 | 2 | 3 | 4) {
  if (tier === 4) {
    return CARD_DEFS[cardId] ?? null;
  }
  const chainGroupId = extractCardChainGroupId(cardId);
  if (!chainGroupId) {
    return CARD_DEFS[cardId] ?? null;
  }
  const tierCardId = `${chainGroupId}_rank${tier}`;
  return CARD_DEFS[tierCardId] ?? CARD_DEFS[cardId] ?? null;
}

function resolveCardDefForChainFamilyTier4(cardId: string) {
  const chainGroupId = extractCardChainGroupId(cardId);
  if (!chainGroupId) {
    const fallback = CARD_DEFS[cardId] ?? null;
    return fallback?.tier4 ? fallback : null;
  }
  for (let rank = 4; rank >= 1; rank -= 1) {
    const familyDef = CARD_DEFS[`${chainGroupId}_rank${rank}`];
    if (familyDef?.tier4) {
      return familyDef;
    }
  }
  const fallback = CARD_DEFS[cardId] ?? null;
  return fallback?.tier4 ? fallback : null;
}

function resolveCardDefForChainFamilyRank(cardId: string, rank: 1 | 2 | 3) {
  const chainGroupId = extractCardChainGroupId(cardId);
  if (!chainGroupId) {
    return CARD_DEFS[cardId] ?? null;
  }
  return CARD_DEFS[`${chainGroupId}_rank${rank}`] ?? CARD_DEFS[cardId] ?? null;
}

function advanceCarriageDeckPointer(carriage: CarriageState): number {
  const pointerAfter = (carriage.slotPointer + 1) % 5;
  carriage.slotPointer = pointerAfter;
  if (pointerAfter === 0) {
    carriage.deckCycle += 1;
    for (let i = 0; i < 4; i += 1) {
      const slot = carriage.deckSlots[i];
      if (slot.kind !== "card") {
        continue;
      }
      if (slot.consumedUntilCycle !== null && slot.consumedUntilCycle <= carriage.deckCycle) {
        slot.consumedUntilCycle = null;
      }
    }
  }
  return pointerAfter;
}

function stepCarriageDeck(
  next: EngineState,
  gm: GMUnitState,
  atkForThisAct: number,
  events: EngineEvent[],
  activationBatchId: number,
  activationId: number,
  activationScope: NativeActivationScope,
): void {
  if (!isBattleStillRunning(next)) {
    return;
  }

  const carriage = getCarriageForGm(next, gm);
  if (!carriage) {
    return;
  }

  const pointerBefore = getNextCarriageStepPreview(carriage).slotIndex;
  const cycle = carriage.deckCycle;
  const slotIndex = pointerBefore;
  const emitDeckStep = (
    payload: Omit<
      Extract<EngineEvent, { type: "DECK_STEP" }>,
      | "type"
      | "encounterId"
      | "activationBatchId"
      | "activationId"
      | "gmId"
      | "carriageId"
      | "pointerBefore"
      | "pointerAfter"
      | "cycle"
      | "slotIndex"
    >,
  ) => {
    const pointerAfter = advanceCarriageDeckPointer(carriage);
    events.push({
      type: "DECK_STEP",
      encounterId: activationScope.encounterId,
      activationBatchId,
      activationId,
      gmId: gm.id,
      carriageId: carriage.id,
      pointerBefore,
      pointerAfter,
      cycle,
      slotIndex,
      ...payload,
    });
  };

  if (slotIndex === 4 || carriage.deckSlots[slotIndex]?.kind === "wait") {
    events.push({ type: "CARAVAN_ORGANIZE", gmId: gm.id });
    events.push(log(`GM#${gm.slot} wait slot`));
    emitDeckStep({
      slotKind: "wait",
      result: "wait",
    });
    return;
  }

  const slot = carriage.deckSlots[slotIndex];
  if (!slot || slot.kind !== "card") {
    emitDeckStep({
      slotKind: "card",
      result: "empty",
    });
    return;
  }

  const slotCardId = slot.cardInstanceId ?? carriage.slots[slotIndex] ?? null;
  if (slot.cardInstanceId !== slotCardId) {
    slot.cardInstanceId = slotCardId;
  }

  if (isCarriageDeckSlotConsumed(slot, carriage.deckCycle)) {
    events.push(log(`GM#${gm.slot} deck slot ${slotIndex + 1} consumed`));
    emitDeckStep({
      slotKind: "card",
      result: "consumed",
      consumedUntilCycle: slot.consumedUntilCycle,
    });
    return;
  }

  if (!slotCardId) {
    emitDeckStep({
      slotKind: "card",
      result: "empty",
    });
    return;
  }

  const card = getInventoryCardById(next, slotCardId);
  if (!card) {
    events.push(log(`Missing card instance: ${slotCardId}`));
    carriage.slots[slotIndex] = null;
    slot.cardInstanceId = null;
    slot.consumedUntilCycle = null;
    emitDeckStep({
      slotKind: "card",
      result: "missingCard",
    });
    return;
  }

  const instanceDef = CARD_DEFS[card.cardId];
  if (!instanceDef) {
    events.push(log(`Missing card def: ${card.cardId}`));
    emitDeckStep({
      slotKind: "card",
      result: "missingDef",
      cardId: card.cardId,
      level: card.level,
      job: card.job ?? card.role,
    });
    return;
  }

  const chainViews = carriage.deckSlots.map((deckSlot, deckSlotIndex) => {
    if (!deckSlot || deckSlot.kind !== "card") {
      return { kind: "wait" as const, job: null, available: false, cardId: null, cardRank: 1, chainGroupId: null };
    }
    const instanceId = deckSlot.cardInstanceId ?? carriage.slots[deckSlotIndex] ?? null;
    if (!instanceId) {
      return { kind: "card" as const, job: null, available: false, cardId: null, cardRank: 1, chainGroupId: null };
    }
    const instance = getInventoryCardById(next, instanceId);
    const slotCardId = instance?.cardId ?? null;
    const cardDef = slotCardId ? CARD_DEFS[slotCardId] : null;
    const consumed = isCarriageDeckSlotConsumed(deckSlot, carriage.deckCycle);
    return {
      kind: "card" as const,
      job: instance?.job ?? instance?.role ?? cardDef?.job ?? null,
      cardId: slotCardId,
      cardRank: extractCardRank(slotCardId),
      chainGroupId: extractCardChainGroupId(slotCardId),
      available: !consumed && !!instance && !!cardDef,
    };
  });
  const chain = computeJobChain(chainViews, slotIndex);
  const chainLen = Math.max(1, Math.min(4, chain.chainLen || 1));
  const usedSlotIndices = chainLen >= 2 ? chain.usedSlotIndices : [slotIndex];
  let consumedUntilCycle: number | null = null;
  if (chainLen >= 2) {
    consumedUntilCycle = applyChainConsumption(carriage, usedSlotIndices);
  }

  const chainTier = Math.max(1, Math.min(4, chain.tier || chainLen)) as 1 | 2 | 3 | 4;
  const sumRankUsed = Math.max(0, Math.floor(chain.sumRank || 0));
  const blockLen = Math.max(1, Math.floor(chain.blockLen || 1));
  const isBlockHead = !!chain.isBlockHead;
  const isUltimateChain = !!chain.isUltimateChain;
  // Ultimate chain currently has no cooldown in combat rules.
  const ultimateCdReady = true;
  const chainDamageMeta: ChainDamageMeta | undefined =
    chainTier >= 2
      ? {
          tier: chainTier as 2 | 3 | 4,
          kind: chainTier === 4 ? "ultimate" : chainTier === 3 ? "tier3" : "tier2",
          sumRankUsed,
          consumedSlots: Math.max(1, usedSlotIndices.length),
          blockLen,
        }
      : undefined;
  const activeDef = resolveCardDefForChainTier(card.cardId, chainTier);
  if (!activeDef) {
    events.push(log(`Missing chain card def: ${card.cardId} tier=${chainTier}`));
    emitDeckStep({
      slotKind: "card",
      result: "missingDef",
      cardId: card.cardId,
      level: card.level,
      job: card.job ?? card.role,
      chainLen,
      chainTier,
      sumRankUsed,
      blockLen,
      isBlockHead,
      isUltimateChain,
      ultimateCdReady,
      usedSlotIndices: chainLen >= 2 ? usedSlotIndices : undefined,
      consumedUntilCycle,
    });
    return;
  }
  const tier4SourceDef = chainTier === 4 ? resolveCardDefForChainFamilyTier4(card.cardId) : null;
  const tier4Effect = tier4SourceDef?.tier4 ?? null;
  const tier4Mode = tier4SourceDef?.tier4Mode === "augmentBase" ? "augmentBase" : "bonusAction";
  const baseDef =
    chainTier === 4 && tier4Mode === "bonusAction" ? resolveCardDefForChainFamilyRank(card.cardId, 3) ?? activeDef : activeDef;
  const resolvedEffect: DynamicCardEffect =
    chainTier === 4 && tier4Effect && tier4Mode === "augmentBase"
      ? mergeTier4AugmentBase(baseDef, tier4Effect)
      : baseDef;

  const chainMultiplier = chainPowerMultiplier(chainLen);
  const levelMultiplier = cardLevelMultiplier(card.level);
  const supportMode = usesAllySupportTargeting(gm.style);
  const applyTier4Bonus = (): void => {
    if (!isBattleStillRunning(next)) {
      return;
    }
    if (chainTier !== 4 || !tier4Effect || tier4Mode !== "bonusAction") {
      return;
    }
    const handled = applyCardExtendedEffect(next, gm, tier4Effect, supportMode, events);
    if (handled) {
      events.push(log(`GM#${gm.slot} tier4 bonus resolved`));
    }
  };
  const leaderCardMult = getLeaderCardPowerMultiplier(next, resolvedEffect.role ?? baseDef.role);
  let fillBonus = 0;
  if (resolvedEffect.role === "atk" && carriage.weightCap > 0) {
    const fillBonusMax = Math.max(0, getLeaderPassiveTotal(next, "ATT_WEIGHT_FILL_BONUS_MAX"));
    if (fillBonusMax > 0) {
      const fillRatio = Math.max(0, Math.min(1, getCarriageUsedWeight(next, carriage) / carriage.weightCap));
      const fillBonusStartRatio = Math.max(
        0,
        Math.min(1, getLeaderPassiveTotal(next, "ATT_WEIGHT_FILL_BONUS_START_RATIO")),
      );
      const effectiveFillRatio =
        fillRatio <= fillBonusStartRatio || fillBonusStartRatio >= 1
          ? 0
          : (fillRatio - fillBonusStartRatio) / (1 - fillBonusStartRatio);
      fillBonus = Math.max(0, Math.min(1, effectiveFillRatio)) * fillBonusMax;
    }
  }

  const carriageVisualBefore = captureBattleUnitVisualSnapshot(next);
  const carriageActionStartIndex = events.length;
  try {
    events.push({
    type: "CARD_PLAYED",
    gmId: gm.id,
    slotIndex,
    cardId: card.cardId,
    level: card.level,
  });
  emitDeckStep({
    slotKind: "card",
    result: "played",
    cardId: baseDef.id,
    level: card.level,
    job: resolvedEffect.job ?? baseDef.job,
    chainLen,
    chainTier,
    sumRankUsed,
    blockLen,
    isBlockHead,
    isUltimateChain,
    ultimateCdReady,
    usedSlotIndices: chainLen >= 2 ? usedSlotIndices : undefined,
    consumedUntilCycle,
  });

  if (chainLen >= 2) {
    recordChainTriggered(next);
    events.push(log(`GM#${gm.slot} chain x${chainLen} (${resolvedEffect.job ?? baseDef.job})`));
  }
  events.push(log(`GM#${gm.slot} played ${card.cardId} -> ${baseDef.id} lv${card.level} tier${chainTier}`));

  if (resolvedEffect.runtimeSpecial === "priestHeal") {
    runPriestSupport(next, gm, resolvedEffect, events);
    applyTier4Bonus();
    return;
  }

  if (
    resolvedEffect.runtimeSpecial === "sageAdaptiveRank1" ||
    resolvedEffect.runtimeSpecial === "sageAdaptiveRank2" ||
    resolvedEffect.runtimeSpecial === "sageAdaptiveRank3" ||
    resolvedEffect.runtimeSpecial === "sageAdaptiveTier4"
  ) {
    const spellId = resolveSageAdaptiveSpellId(next, resolvedEffect.runtimeSpecial);
    if (spellId) {
      const casted = castSpell(next, gm, "gm", spellId, events, {
        supportMode: true,
        powerMultiplier: levelMultiplier * chainMultiplier,
        chainDamageMeta,
        trackHealingBySpell: false,
        healingSourceKind: "card",
        originKind: "card",
      });
      if (!casted) {
        events.push(log(`GM#${gm.slot} failed to cast adaptive sage spell ${spellId}`));
      }
    }
    applyTier4Bonus();
    return;
  }

  if (resolvedEffect.runtimeSpecial === "knightDamageNullifyAllies" || resolvedEffect.runtimeSpecial === "priestFullHealAllies") {
    applyCardExtendedEffect(next, gm, resolvedEffect, supportMode, events);
    applyTier4Bonus();
    return;
  }

  if (resolvedEffect.effectKind === "spell" && resolvedEffect.spellId) {
    const casted = castSpell(next, gm, "gm", resolvedEffect.spellId, events, {
      supportMode,
      powerMultiplier: levelMultiplier * chainMultiplier,
      chainDamageMeta,
      trackHealingBySpell: false,
      healingSourceKind: "card",
      originKind: "card",
    });
    if (!casted) {
      events.push(log(`GM#${gm.slot} failed to cast ${resolvedEffect.spellId}`));
    }
    applyTier4Bonus();
    return;
  }

  if (resolvedEffect.effectKind === "guard" || resolvedEffect.effectKind === "shield") {
    const target = chooseAllyTargetForSupport(next, gm, supportMode);
    if (!target) {
      return;
    }
    if (resolvedEffect.effectKind === "guard") {
      target.guardUntilAct = true;
      events.push({
        type: "GUARD_APPLIED",
        sourceKind: "gm",
        sourceId: gm.id,
        targetKind: "gm",
        targetId: target.id,
      });
      events.push(log(`GM#${gm.slot} granted guard to GM#${target.slot}`));
    } else {
      target.shieldUntilAct = true;
      events.push(log(`GM#${gm.slot} granted Brace to GM#${target.slot}`));
    }
    applyTankFocusLock(next, gm, events);
    applyTier4Bonus();
    return;
  }

  if (resolvedEffect.effectKind === "physical") {
    const atkPrime = Math.floor(atkForThisAct * (1 + (resolvedEffect.atkBuffRate ?? 0)));
    const hitCount = Math.max(1, Math.floor(resolvedEffect.multiHitCount ?? 1));
    const hitScale = Math.max(0, resolvedEffect.multiHitScale ?? 1);
    const raw =
      atkPrime *
      hitScale *
      levelMultiplier *
      (1 + leaderCardMult) *
      (1 + fillBonus) *
      chainMultiplier;
    const adjustedRaw = applyOffensiveTailMultipliers(raw, { isMultiHit: hitCount > 1 });
    const strikeDefDelta = resolvedEffect.runtimeSpecial === "warriorArmorBreakStrike" ? -1 : 0;
    const leadTargetMinHits = resolvedEffect.runtimeSpecial === "swordsmanLeadTargetMinHits2" ? Math.min(2, hitCount) : 0;
    const leadTarget = leadTargetMinHits > 0 ? chooseGmAttackTargetEnemy(next) : null;

    for (let i = 0; i < hitCount; i += 1) {
      const target =
        i < leadTargetMinHits && leadTarget && leadTarget.alive && leadTarget.hp > 0 ? leadTarget : chooseGmAttackTargetEnemy(next);
      if (!target) {
        return;
      }
      const amount = rollDamage(
        adjustedRaw,
        strikeDefDelta !== 0 ? getEnemyDrForStrike(target, strikeDefDelta) : getEnemyDr(target),
      );
      const preHp = target.hp;
      recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
      target.hp = Math.max(0, target.hp - amount);
      pushDamageEvent(next, events, "gm", gm.id, "enemy", target.unitId, amount, chainDamageMeta);
      events.push(log(`GM#${gm.slot} card hits ${target.name} for ${amount}`));
      if (target.hp <= 0) {
        onEnemyKilled(next, target, events);
        if (!isBattleStillRunning(next)) {
          return;
        }
      }
    }
    applyTier4Bonus();
    return;
  }

  if (applyCardExtendedEffect(next, gm, resolvedEffect, supportMode, events)) {
    applyTier4Bonus();
    return;
  }

    events.push(log(`GM#${gm.slot} card ${baseDef.id} has no canonical effect handler`));
    applyTier4Bonus();
  } finally {
    emitCarriageActionResolved(
      events,
      next,
      activationScope,
      gm,
      carriage,
      slotIndex,
      card.cardId,
      baseDef.id,
      card.level,
      chainLen,
      chainTier,
      chainLen >= 2 ? usedSlotIndices : undefined,
      activationBatchId,
      activationId,
      carriageActionStartIndex,
      carriageVisualBefore,
    );
  }
}

export function advanceCombat(state: EngineState, dt: number): StepResult {
  if (state.phase !== "run" || state.enemyUnits.length === 0) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const events: EngineEvent[] = [];
  const battleMetrics = ensureBattleWaveMetrics(next);
  battleMetrics.tickCount += 1;
  const activationBatchId = battleMetrics.tickCount;
  if (livingEnemies(next).length === 0) {
    markWaveCleared(next, events);
    return { state: next, events };
  }

  let remainingDt = Math.max(0, dt);
  let safety = 0;
  while (next.phase === "run" && next.battleStatus === "running" && safety < 512) {
    safety += 1;

    if (livingEnemies(next).length === 0) {
      break;
    }
    if (livingGms(next).length === 0) {
      next.phase = "result";
      next.battleStatus = "ended";
      recordDirectDefeatCauseIfAllDown(next, {
        kind: "unknown",
        detail: "No living GMs before action resolution",
      });
      finalizeBattleWaveMetrics(next, events);
      events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
      events.push(log(`All GMs fell on wave ${next.wave}`));
      break;
    }

    if (!hasReadyActors(next)) {
      if (remainingDt <= EPS) {
        break;
      }
      const tMin = minTimeToNextAction(next);
      if (!Number.isFinite(tMin)) {
        break;
      }
      const dtStep = Math.min(remainingDt, Math.max(0, tMin));
      if (dtStep > EPS) {
        advanceCt(next, dtStep);
        remainingDt -= dtStep;
      } else {
        advanceCt(next, remainingDt);
        remainingDt = 0;
      }
      if (!hasReadyActors(next) && remainingDt <= EPS) {
        break;
      }
    }

    for (const gm of next.gms) {
      if (next.phase !== "run") {
        break;
      }
      if (!gm.alive || gm.hp <= 0) {
        continue;
      }
      while (gm.ct >= 1 - EPS && next.phase === "run" && next.battleStatus === "running") {
        if (livingEnemies(next).length === 0) {
          break;
        }
        gm.ct = Math.max(0, gm.ct - 1);
        ensureBattleWaveMetrics(next).turnCount += 1;
        const activationId = ensureBattleWaveMetrics(next).turnCount;
        const activationScope: NativeActivationScope = {
          encounterId: next.encounterId,
          wave: next.wave,
          subBattleIndex: next.subBattleIndex,
        };
        const supportMode = usesAllySupportTargeting(gm.style);
        clearTimedEffectsOnAct(gm);
        const durationBoundary = captureActivationDurationBoundary(gm);
        const bindActive = hasActiveBind(gm);
        const nativeVisualBefore = captureBattleUnitVisualSnapshot(next);
        const nativeActionStartIndex = events.length;
        const turnStart = processTurnStartAilment(next, gm, "gm", events);
        if (turnStart.died) {
          emitNativeActionResolved(events, next, "gm", gm.id, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, "skip");
          if (livingGms(next).length === 0) {
            next.phase = "result";
            next.battleStatus = "ended";
            finalizeBattleWaveMetrics(next, events);
            events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
            events.push(log(`Game over at wave ${next.wave}`));
            break;
          }
          continue;
        }
        const skipReason = bindActive ? "bind" : turnStart.skippedReason;
        if (skipReason) {
          events.push({ type: "TURN_SKIPPED", unitKind: "gm", unitId: gm.id, reason: skipReason });
          if (skipReason === "revive_lock") {
            events.push(log(`GM#${gm.slot} skips action (revive lock)`));
          } else if (skipReason === "sleep") {
            events.push(log(`GM#${gm.slot} is asleep and skips action`));
          }
          if (skipReason === "sleep" || skipReason === "bind") {
            emitNativeActionResolved(events, next, "gm", gm.id, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, "skip");
            stepCarriageDeck(next, gm, getEffectiveGmAtk(gm), events, activationBatchId, activationId, activationScope);
          } else {
            emitNativeActionResolved(events, next, "gm", gm.id, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, "skip");
          }
          processTurnEndDurations(next, gm, "gm", events, durationBoundary);
          continue;
        }

        const effectiveAtk = getEffectiveGmAtk(gm);
        const forceBasicFinisher = canGmGuaranteeBasicKill(next, gm);
        let acted = false;
        let fallbackActionKind: NativeActionKind = "other";
        let terminalAfterNativeAction = false;

        if (gm.ailment?.type !== "silence") {
          const spellId = chooseGmSpellToCast(next, gm);
          if (spellId) {
            acted = castSpell(next, gm, "gm", spellId, events, { supportMode });
          }
        } else {
          events.push(log(`GM#${gm.slot} is silenced`));
        }

        if (!acted && !forceBasicFinisher && preferGuardFallback(gm.style)) {
          gm.guardUntilAct = true;
          events.push({
            type: "GUARD_APPLIED",
            sourceKind: "gm",
            sourceId: gm.id,
            targetKind: "gm",
            targetId: gm.id,
          });
          events.push(log(`GM#${gm.slot} guard (DR ${GUARD_DR.toFixed(2)})`));
          applyTankFocusLock(next, gm, events);
          acted = true;
          fallbackActionKind = "guard";
        }

        if (!acted) {
          const target = chooseGmAttackTargetEnemy(next);
          if (!target) {
            emitNativeActionResolved(events, next, "gm", gm.id, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, fallbackActionKind);
            break;
          }
          const raw = effectiveAtk;
          const amount = rollDamage(raw, getEnemyDr(target));
          const preHp = target.hp;
          recordOverkill(ensureBattleWaveMetrics(next), preHp, amount);
          target.hp = Math.max(0, target.hp - amount);
          pushDamageEvent(next, events, "gm", gm.id, "enemy", target.unitId, amount);
          events.push(log(`GM#${gm.slot} basic hits ${target.name} for ${amount}`));
          fallbackActionKind = "attack";

          if (target.hp <= 0) {
            onEnemyKilled(next, target, events);
            if (next.phase !== "run" || next.battleStatus !== "running") {
              terminalAfterNativeAction = true;
            }
          }
        }

        emitNativeActionResolved(events, next, "gm", gm.id, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, fallbackActionKind);
        if (terminalAfterNativeAction) {
          break;
        }
        if (!isBattleStillRunning(next)) {
          processTurnEndDurations(next, gm, "gm", events, durationBoundary);
          break;
        }
        stepCarriageDeck(next, gm, effectiveAtk, events, activationBatchId, activationId, activationScope);
        processTurnEndDurations(next, gm, "gm", events, durationBoundary);
        if (next.phase !== "run" || next.battleStatus !== "running") {
          break;
        }
      }
    }

    if (next.phase !== "run") {
      continue;
    }

    for (const enemy of next.enemyUnits) {
      if (next.phase !== "run") {
        break;
      }
      if (!enemy.alive || enemy.hp <= 0) {
        continue;
      }
      while (enemy.ct >= 1 - EPS && next.phase === "run" && next.battleStatus === "running") {
        enemy.ct = Math.max(0, enemy.ct - 1);
        ensureBattleWaveMetrics(next).turnCount += 1;
        const activationId = ensureBattleWaveMetrics(next).turnCount;
        const activationScope: NativeActivationScope = {
          encounterId: next.encounterId,
          wave: next.wave,
          subBattleIndex: next.subBattleIndex,
        };
        clearTimedEffectsOnAct(enemy);
        clearBossSourceDebuffsOnEnemyAct(next, enemy.unitId);
        const durationBoundary = captureActivationDurationBoundary(enemy);
        const bindActive = hasActiveBind(enemy);
        const nativeVisualBefore = captureBattleUnitVisualSnapshot(next);
        const nativeActionStartIndex = events.length;
        const turnStart = processTurnStartAilment(next, enemy, "enemy", events);
        if (turnStart.died) {
          emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, "skip");
          if (next.phase !== "run") {
            break;
          }
          continue;
        }
        const skipReason = bindActive ? "bind" : turnStart.skippedReason;
        if (skipReason) {
          events.push({ type: "TURN_SKIPPED", unitKind: "enemy", unitId: enemy.unitId, reason: skipReason });
          if (skipReason === "revive_lock") {
            events.push(log(`${enemy.name} skips action (revive lock)`));
          } else if (skipReason === "sleep") {
            events.push(log(`${enemy.name} is asleep and skips action`));
          }
          emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore, "skip");
          processTurnEndDurations(next, enemy, "enemy", events, durationBoundary);
          continue;
        }
        const effectiveAtk = getEffectiveEnemyAtk(enemy);

        if (runCampaignSpecialEnemyAction(next, enemy, events) || runWave10BossEnemyAction(next, enemy, events)) {
          emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
          processTurnEndDurations(next, enemy, "enemy", events, durationBoundary);
          if (livingGms(next).length === 0) {
            next.phase = "result";
            next.battleStatus = "ended";
            finalizeBattleWaveMetrics(next, events);
            events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
            events.push(log(`Game over at wave ${next.wave}`));
            break;
          }
          continue;
        }

        const isSilenced = enemy.ailment?.type === "silence";
        if (!isSilenced && next.wave >= ENEMY_AILMENT_UNLOCK_WAVE && enemy.mp >= AILMENT_MP_COST) {
          const cleanseTarget = chooseEnemyAllyCleanseTarget(next, enemy);
          if (cleanseTarget && (enemy.cleanseAilments?.length ?? 0) > 0) {
            castSpell(next, enemy, "enemy", "Cleanse", events);
            if (enemy.aoeCooldownActs > 0) {
              enemy.aoeCooldownActs -= 1;
            }
            emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
            processTurnEndDurations(next, enemy, "enemy", events, durationBoundary);
            continue;
          }
          const ailmentKinds = enemy.ailmentSkillKinds ?? [];
          if (ailmentKinds.length > 0) {
            let selectedAilment = ailmentKinds[0];
            if (ailmentKinds.includes("silence")) {
              const hasMagicDependent = livingGms(next).some((gm) => !gm.ailment && isMagicDependentGm(next, gm));
              if (hasMagicDependent) {
                selectedAilment = "silence";
              }
            }
            const ailmentSpellId: Record<AilmentType, SpellId> = {
              poison: "Venom",
              sleep: "Slumber",
              silence: "Mute",
            };
            if (castSpell(next, enemy, "enemy", ailmentSpellId[selectedAilment], events)) {
              if (enemy.aoeCooldownActs > 0) {
                enemy.aoeCooldownActs -= 1;
              }
              emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
              processTurnEndDurations(next, enemy, "enemy", events, durationBoundary);
              continue;
            }
          }
        }

        const aoeCooldownActs = Math.max(0, enemy.aoeCooldownActs ?? 0);
        const canUseAoe = aoeCooldownActs <= 0;
        let actionResolved = false;
        const useRoleAwareLoadout = hasRoleAwareEnemyLoadout(enemy);

        if (!isSilenced && useRoleAwareLoadout) {
          const spellChoices: Partial<Record<EnemyActionChoice, SpellId | null>> = {
            single: chooseEnemyRoleSpell(next, enemy, "single", canUseAoe),
            aoe: chooseEnemyRoleSpell(next, enemy, "aoe", canUseAoe),
            debuff: chooseEnemyRoleSpell(next, enemy, "debuff", canUseAoe),
            buff: chooseEnemyRoleSpell(next, enemy, "buff", canUseAoe),
            defensive: chooseEnemyRoleSpell(next, enemy, "defensive", canUseAoe),
            heal: chooseEnemyRoleSpell(next, enemy, "heal", canUseAoe),
          };
          const loadout = enemy.actionLoadout;
          const enemyAction = chooseRoleAwareEnemyAction(next, enemy, {
            single: loadout?.allowSingle,
            aoe: !!spellChoices.aoe || (!!loadout?.allowAoe && canUseAoe && enemy.mp >= ENEMY_AOE_MP_COST),
            debuff: !!spellChoices.debuff || (!!loadout?.allowDebuff && enemy.mp >= ENEMY_DEBUFF_MP_COST),
            buff: !!spellChoices.buff,
            defensive: !!spellChoices.defensive || !!loadout?.allowDefensive,
            heal: !!spellChoices.heal,
          });

          switch (enemyAction) {
            case "aoe":
              if (spellChoices.aoe && castSpell(next, enemy, "enemy", spellChoices.aoe, events)) {
                enemy.aoeCooldownActs = 1;
                actionResolved = true;
              } else if (loadout?.allowAoe && runEnemyGenericAoeAction(next, enemy, events)) {
                actionResolved = true;
              }
              break;
            case "debuff":
              if (spellChoices.debuff && castSpell(next, enemy, "enemy", spellChoices.debuff, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              } else if (loadout?.allowDebuff && runEnemyGenericDebuffAction(next, enemy, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              }
              break;
            case "buff":
              if (spellChoices.buff && castSpell(next, enemy, "enemy", spellChoices.buff, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              }
              break;
            case "defensive":
              if (spellChoices.defensive && castSpell(next, enemy, "enemy", spellChoices.defensive, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              } else if (loadout?.allowDefensive && runEnemyGenericDefensiveAction(next, enemy, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              }
              break;
            case "heal":
              if (spellChoices.heal && castSpell(next, enemy, "enemy", spellChoices.heal, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              }
              break;
            case "single":
            default:
              if (spellChoices.single && castSpell(next, enemy, "enemy", spellChoices.single, events)) {
                tickEnemyAoeCooldown(enemy);
                actionResolved = true;
              }
              break;
          }
        }

        if (!actionResolved) {
          if (useRoleAwareLoadout) {
            if (runEnemyGenericSingleAttack(next, enemy, effectiveAtk, events)) {
              tickEnemyAoeCooldown(enemy);
              actionResolved = true;
            } else {
              emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
              break;
            }
          } else {
          const enemyAction = isSilenced ? "single" : chooseEnemyAction(enemy, canUseAoe);
          if (enemyAction === "aoe" && runEnemyGenericAoeAction(next, enemy, events)) {
            actionResolved = true;
          } else if (enemyAction === "debuff" && runEnemyGenericDebuffAction(next, enemy, events)) {
            tickEnemyAoeCooldown(enemy);
            actionResolved = true;
          } else if (runEnemyGenericSingleAttack(next, enemy, effectiveAtk, events)) {
            tickEnemyAoeCooldown(enemy);
            actionResolved = true;
          } else {
            emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
            break;
          }
          }
        }

        emitNativeActionResolved(events, next, "enemy", enemy.unitId, activationBatchId, activationId, nativeActionStartIndex, activationScope, nativeVisualBefore);
        processTurnEndDurations(next, enemy, "enemy", events, durationBoundary);

        if (livingGms(next).length === 0) {
          next.phase = "result";
          next.battleStatus = "ended";
          recordDirectDefeatCauseIfAllDown(next, {
            kind: "unknown",
            detail: "All GMs reached 0 HP after enemy action",
          });
          finalizeBattleWaveMetrics(next, events);
          events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex });
          events.push(log(`Game over at wave ${next.wave}`));
          break;
        }
      }
    }

    if (remainingDt <= EPS && !hasReadyActors(next)) {
      break;
    }
  }

  return { state: next, events };
}

