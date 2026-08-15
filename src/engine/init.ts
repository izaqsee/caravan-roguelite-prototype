import { CARD_DEFS } from "@/engine/content/cards";
import { generateEnemiesForWave, getEncounterBudget, getNormalEnemyCourseForRunMode } from "@/engine/content/enemies";
import { ENGINE_CONFIG_DEFAULTS, normalizeInterBattleHealRatio } from "@/engine/config";
import { applyGmQualityToBase, clampGmQualityLevel, GM_DEFS } from "@/engine/content/gms";
import { LEADER_DEFS } from "@/engine/content/leaders";
import { applyLeaderPassivesToBaseStats, getLeaderCarriageCap, sumLeaderPassive } from "@/engine/leaderPassives";
import { cloneResultSummaryState, createInitialResultSummaryState, ensureResultGmSummary } from "@/engine/resultSummary";
import { cloneStageContributions, createEmptyStageContributions } from "@/engine/stages";
import type {
  BattleTier,
  BattleWaveMetricsState,
  CarriageState,
  CardInstance,
  DeckCardSlot,
  EngineState,
  GMUnitState,
  LeaderId,
  LeaderPassive,
  NormalEnemyCourse,
  RunMode,
  RewardState,
} from "@/engine/types";

const DEFAULT_LEADER_ID: LeaderId = "wayfinder";
const DEFAULT_INVENTORY_CAP = 12;
const DEFAULT_CARRIAGE_WEIGHT_CAP = 8;
export const TENWAVE_CLEAR_WAVE = 10;
export const CAMPAIGN_CLEAR_WAVE = 20;
const INITIAL_CAMP_GOLD_BONUS = 50;
const DEFAULT_ENEMY_TARGETING_MODE = "mixed" as const;
const DEFAULT_ENEMY_TARGETING_K = 2.0;
const DEFAULT_ENEMY_TARGETING_ALPHA = 0.7;
const DEFAULT_ENEMY_TARGET_REPEAT_PENALTY = 0.4;
const DEFAULT_ENEMY_TARGET_LOCK_TICKS = 0;
const DEFAULT_ENEMY_WAVE_BUDGET_MULTIPLIER = 1.0;

function createEmptyGrowthBonuses(): GMUnitState["growthBonuses"] {
  return {
    hpFlat: 0,
    mpFlat: 0,
    atkFlat: 0,
    intFlat: 0,
    defFlat: 0,
    spdFlat: 0,
  };
}

function waveCycle(wave: number): number {
  const normalized = ((Math.max(1, Math.floor(wave)) - 1) % 10 + 10) % 10;
  return normalized + 1;
}

export function getBattlesPerWave(wave: number, runMode: RunMode = "campaign"): number {
  const normalizedWave = Math.max(1, Math.floor(wave));
  if (runMode === "expedition") {
    return 1;
  }
  if (runMode === "campaign") {
    return normalizedWave === 10 || normalizedWave === CAMPAIGN_CLEAR_WAVE ? 1 : 3;
  }
  if (runMode === "endless") {
    const cycle = waveCycle(normalizedWave);
    return cycle === 5 || cycle === 10 ? 1 : 3;
  }
  return normalizedWave === TENWAVE_CLEAR_WAVE ? 1 : 3;
}

export function isBossWave(wave: number, runMode: RunMode = "campaign"): boolean {
  const normalizedWave = Math.max(1, Math.floor(wave));
  if (runMode === "expedition") {
    return false;
  }
  if (runMode === "endless") {
    return normalizedWave % 10 === 0;
  }
  if (runMode === "campaign") {
    return normalizedWave === CAMPAIGN_CLEAR_WAVE;
  }
  return normalizedWave === TENWAVE_CLEAR_WAVE;
}

export function isEliteWave(wave: number, runMode: RunMode): boolean {
  const normalizedWave = Math.max(1, Math.floor(wave));
  if (runMode === "campaign") {
    return normalizedWave === 10;
  }
  if (runMode === "endless") {
    return normalizedWave % 10 === 5;
  }
  return false;
}

export function shouldClearRunAtWave(runMode: RunMode, wave: number): boolean {
  const normalizedWave = Math.max(1, Math.floor(wave));
  if (runMode === "campaign") {
    return normalizedWave >= CAMPAIGN_CLEAR_WAVE;
  }
  if (runMode === "tenwave") {
    return normalizedWave >= TENWAVE_CLEAR_WAVE;
  }
  return false;
}

export function getBattleTier(
  wave: number,
  subBattleIndex: number,
  battlesThisWave: number,
  runMode: RunMode,
  bossWave = isBossWave(wave, runMode),
): BattleTier {
  if (bossWave) {
    return "boss";
  }
  const eliteWave = isEliteWave(wave, runMode);
  if (eliteWave && subBattleIndex === Math.max(0, battlesThisWave - 1)) {
    return "elite";
  }
  return "normal";
}

export function createGmUnitFromBase(
  gmId: string,
  index: number,
  passives: LeaderPassive[] = [],
  qualityLevel = 0,
): GMUnitState {
  const def = GM_DEFS[gmId];
  if (!def) {
    throw new Error(`Unknown GM: ${gmId}`);
  }
  const normalizedQuality = clampGmQualityLevel(qualityLevel);
  const adjustedBase = applyGmQualityToBase(def, normalizedQuality);
  const leaderAdjusted = applyLeaderPassivesToBaseStats(
    { hpMax: adjustedBase.maxHp, mpMax: adjustedBase.mp, spd: adjustedBase.spd },
    passives,
  );

  return {
    id: `gm-${gmId}-${index + 1}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    baseId: def.id,
    qualityLevel: normalizedQuality,
    slot: index + 1,
    carriageIndex: index,
    name: def.name,
    type: def.type,
    style: def.style,
    traits: [def.type, def.style],
    hp: leaderAdjusted.hpMax,
    hpMax: leaderAdjusted.hpMax,
    atk: adjustedBase.atk,
    int: adjustedBase.int,
    mp: Math.min(adjustedBase.mp, leaderAdjusted.mpMax),
    mpMax: leaderAdjusted.mpMax,
    def: adjustedBase.def,
    spd: leaderAdjusted.spd,
    spellIds: [...def.spellIds],
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    atkDebuffRateUntilAct: 0,
    defDebuffDeltaUntilAct: 0,
    bossSourceAtkDebuffRate: 0,
    bossSourceAtkDebuffEnemyId: null,
    bossSourceDefDebuffRate: 0,
    bossSourceDefDebuffEnemyId: null,
    ailment: null,
    bind: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    stageContributions: createEmptyStageContributions(),
    skipNextAct: false,
    ct: 0,
    alive: true,
    participating: true,
    growthBonuses: createEmptyGrowthBonuses(),
  };
}

export function createCardInstance(state: EngineState, cardId: string): CardInstance {
  const def = CARD_DEFS[cardId];
  if (!def) {
    throw new Error(`Unknown card: ${cardId}`);
  }

  const seq = state.nextCardInstanceSeq;
  state.nextCardInstanceSeq += 1;

  return {
    id: `card-${seq}`,
    cardId: def.id,
    role: def.role,
    job: def.job,
    rarity: def.rarity,
    level: 1,
    weight: def.weight,
  };
}

export function addCardToInventory(state: EngineState, cardId: string): CardInstance {
  const instance = createCardInstance(state, cardId);
  state.inventory.push(instance);
  return instance;
}

function createDeckCardSlot(cardInstanceId: string | null): DeckCardSlot {
  return {
    kind: "card",
    cardInstanceId,
    consumedUntilCycle: null,
  };
}

function cloneCarriageSlots(slots: CarriageState["slots"]): CarriageState["slots"] {
  return [slots[0] ?? null, slots[1] ?? null, slots[2] ?? null, slots[3] ?? null];
}

export function createDeckSlotsFromSlots(slots: CarriageState["slots"]): CarriageState["deckSlots"] {
  return [
    createDeckCardSlot(slots[0] ?? null),
    createDeckCardSlot(slots[1] ?? null),
    createDeckCardSlot(slots[2] ?? null),
    createDeckCardSlot(slots[3] ?? null),
    { kind: "wait" },
  ];
}

export function clearCarriageDeckConsumption(carriage: CarriageState): void {
  for (let i = 0; i < 4; i += 1) {
    const slot = carriage.deckSlots[i];
    if (slot.kind !== "card") {
      carriage.deckSlots[i] = createDeckCardSlot(carriage.slots[i] ?? null);
      continue;
    }
    slot.consumedUntilCycle = null;
  }
  carriage.deckSlots[4] = { kind: "wait" };
}

export function syncCarriageDeckSlotsFromSlots(carriage: CarriageState): void {
  for (let i = 0; i < 4; i += 1) {
    const cardInstanceId = carriage.slots[i] ?? null;
    const slot = carriage.deckSlots[i];
    if (slot.kind !== "card") {
      carriage.deckSlots[i] = createDeckCardSlot(cardInstanceId);
      continue;
    }
    if (slot.cardInstanceId !== cardInstanceId) {
      slot.cardInstanceId = cardInstanceId;
      slot.consumedUntilCycle = null;
    }
  }
  carriage.deckSlots[4] = { kind: "wait" };
}

export function createEmptyCarriage(ownerGmId: string, index: number, weightCap = DEFAULT_CARRIAGE_WEIGHT_CAP): CarriageState {
  const slots: CarriageState["slots"] = [null, null, null, null];
  return {
    id: `carriage-${index + 1}`,
    ownerGmId,
    slotPointer: 0,
    deckCycle: 0,
    weightCap,
    slots,
    deckSlots: createDeckSlotsFromSlots(slots),
  };
}

export function seedCarriageWithCards(state: EngineState, carriage: CarriageState, cardIds: string[]): void {
  const nextSlots: CarriageState["slots"] = [null, null, null, null];
  for (let i = 0; i < Math.min(4, cardIds.length); i += 1) {
    const instance = addCardToInventory(state, cardIds[i]);
    nextSlots[i] = instance.id;
  }
  carriage.slots = nextSlots;
  carriage.slotPointer = 0;
  carriage.deckCycle = 0;
  carriage.deckSlots = createDeckSlotsFromSlots(nextSlots);
}

export function createInitialState(): EngineState {
  const initialRunMode: RunMode = "campaign";
  const initialNormalEnemyCourse = getNormalEnemyCourseForRunMode(initialRunMode);
  const battlesThisWave = getBattlesPerWave(1, initialRunMode);
  const bossWave = isBossWave(1, initialRunMode);
  return {
    phase: "start",
    runMode: initialRunMode,
    normalEnemyCourse: initialNormalEnemyCourse,
    battleStatus: "idle",
    battleTactic: "balanced",
    encounterId: 0,
    wave: 1,
    subBattleIndex: 0,
    battlesThisWave,
    isBossWave: bossWave,
    battleTier: getBattleTier(1, 0, battlesThisWave, initialRunMode, bossWave),
    encounterWaveBudget: 0,
    encounterSubBudget: 0,
    interBattleHealRatio: ENGINE_CONFIG_DEFAULTS.battle.interBattleHealRatio,
    interBattleHealAppliedTotal: 0,
    interBattleHealAppliedThisWave: 0,
    interBattleHealAppliedLast: 0,
    shopSlotUpgradeLevel: 0,
    shopFreeFirstRerollUpgradeLevel: 0,
    shopRerollCostUpgradeLevel: 0,
    interBattleHealUpgradeLevel: 0,
    gold: 0,
    waveCardGoldMultAdd: 0,
    selectedPresetId: null,
    selectedLeaderId: null,
    leaderPassives: [],
    carriageCapBase: DEFAULT_CARRIAGE_WEIGHT_CAP,
    inventory: [],
    inventoryCap: DEFAULT_INVENTORY_CAP,
    ownedGmIds: [],
    gms: [],
    reserveGms: [],
    carriages: [],
    carriageWeightCap: DEFAULT_CARRIAGE_WEIGHT_CAP,
    enemyTargetingMode: DEFAULT_ENEMY_TARGETING_MODE,
    enemyTargetingHpRatioK: DEFAULT_ENEMY_TARGETING_K,
    enemyTargetingAlpha: DEFAULT_ENEMY_TARGETING_ALPHA,
    enemyTargetRepeatPenalty: DEFAULT_ENEMY_TARGET_REPEAT_PENALTY,
    enemyTargetLockTicks: DEFAULT_ENEMY_TARGET_LOCK_TICKS,
    enemyWaveBudgetMultiplier: DEFAULT_ENEMY_WAVE_BUDGET_MULTIPLIER,
    nextCardInstanceSeq: 1,
    enemyUnits: [],
    battleWaveMetrics: null,
    resultSummary: createInitialResultSummaryState(),
    bossPhase: 1,
    bossPhaseStep: 1,
    lastBossTargetId: null,
    specialFocusTargetGmId: null,
    specialFocusRemainingEnemyActs: 0,
    reward: null,
    expedition: null,
    boons: [],
    lastClearedWave: null,
  };
}

export function createBattleWaveMetricsState(
  next: Pick<
    EngineState,
    "wave" | "subBattleIndex" | "battlesThisWave" | "encounterWaveBudget" | "encounterSubBudget" | "gms" | "enemyUnits"
  >,
): BattleWaveMetricsState {
  return {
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

function cloneRewardState(reward: RewardState | null): RewardState | null {
  if (!reward) {
    return null;
  }
  return {
    ...reward,
    milestone: reward.milestone
      ? {
          ...reward.milestone,
          offers: (reward.milestone.offers ?? []).map((offer) => ({ ...offer })),
          pendingGrowthChoice: reward.milestone.pendingGrowthChoice ? { ...reward.milestone.pendingGrowthChoice } : null,
        }
      : null,
    freeCardPicks: { ...reward.freeCardPicks, offer: reward.freeCardPicks.offer ? { ...reward.freeCardPicks.offer } : null },
    shop: {
      ...reward.shop,
      offers: reward.shop.offers.map((offer) => (offer ? { ...offer } : null)),
    },
    capture: {
      ...reward.capture,
      offers: reward.capture.offers.map((offer) => ({
        ...offer,
        traits: offer.traits ? [...offer.traits] : undefined,
      })),
    },
  };
}

export function cloneEngineState(state: EngineState): EngineState {
  return {
    ...state,
    boons: state.boons.map((boon) => ({ ...boon })),
    inventory: state.inventory.map((card) => ({ ...card })),
    ownedGmIds: [...state.ownedGmIds],
    leaderPassives: state.leaderPassives.map((p) => ({ ...p })),
    gms: state.gms.map((gm) => ({
      ...gm,
      qualityLevel: clampGmQualityLevel(gm.qualityLevel ?? 0),
      ailment: gm.ailment ? { ...gm.ailment } : null,
      bind: gm.bind ? { ...gm.bind } : null,
      ward: gm.ward ? { ...gm.ward } : null,
      stages: { ...gm.stages },
      stageTimers: { ...gm.stageTimers },
      stageContributions: cloneStageContributions(gm.stageContributions),
      growthBonuses: { ...(gm.growthBonuses ?? createEmptyGrowthBonuses()) },
    })),
    reserveGms: state.reserveGms.map((gm) => ({
      ...gm,
      qualityLevel: clampGmQualityLevel(gm.qualityLevel ?? 0),
      ailment: gm.ailment ? { ...gm.ailment } : null,
      bind: gm.bind ? { ...gm.bind } : null,
      ward: gm.ward ? { ...gm.ward } : null,
      stages: { ...gm.stages },
      stageTimers: { ...gm.stageTimers },
      stageContributions: cloneStageContributions(gm.stageContributions),
      growthBonuses: { ...(gm.growthBonuses ?? createEmptyGrowthBonuses()) },
    })),
    carriages: state.carriages.map((carriage) => ({
      ...carriage,
      slots: cloneCarriageSlots(carriage.slots),
      deckSlots: [
        carriage.deckSlots[0].kind === "card"
          ? { ...carriage.deckSlots[0] }
          : createDeckCardSlot(carriage.slots[0] ?? null),
        carriage.deckSlots[1].kind === "card"
          ? { ...carriage.deckSlots[1] }
          : createDeckCardSlot(carriage.slots[1] ?? null),
        carriage.deckSlots[2].kind === "card"
          ? { ...carriage.deckSlots[2] }
          : createDeckCardSlot(carriage.slots[2] ?? null),
        carriage.deckSlots[3].kind === "card"
          ? { ...carriage.deckSlots[3] }
          : createDeckCardSlot(carriage.slots[3] ?? null),
        { kind: "wait" },
      ],
    })),
    enemyUnits: state.enemyUnits.map((enemy) => ({
      ...enemy,
      ailment: enemy.ailment ? { ...enemy.ailment } : null,
      bind: enemy.bind ? { ...enemy.bind } : null,
      ward: enemy.ward ? { ...enemy.ward } : null,
      stages: { ...enemy.stages },
      stageTimers: { ...enemy.stageTimers },
      stageContributions: cloneStageContributions(enemy.stageContributions),
      ailmentSkillKinds: enemy.ailmentSkillKinds ? [...enemy.ailmentSkillKinds] : undefined,
      cleanseAilments: enemy.cleanseAilments ? [...enemy.cleanseAilments] : undefined,
    })),
    battleWaveMetrics: state.battleWaveMetrics
      ? {
          ...state.battleWaveMetrics,
          gmIds: [...state.battleWaveMetrics.gmIds],
          gmParticipatingStart: [...state.battleWaveMetrics.gmParticipatingStart],
          damageDealtByGm: [...state.battleWaveMetrics.damageDealtByGm],
          damageTaken: [...state.battleWaveMetrics.damageTaken],
          hitsTaken: [...state.battleWaveMetrics.hitsTaken],
        }
      : null,
    resultSummary: cloneResultSummaryState(state.resultSummary),
    reward: cloneRewardState(state.reward),
    expedition: state.expedition
      ? {
          ...state.expedition,
          map: state.expedition.map,
          discoveredNodeIds: [...state.expedition.discoveredNodeIds],
          pendingTraversal: state.expedition.pendingTraversal ? { ...state.expedition.pendingTraversal } : null,
          nodeRuntimeById: Object.fromEntries(
            Object.entries(state.expedition.nodeRuntimeById).map(([nodeId, runtime]) => [
              nodeId,
              {
                ...runtime,
                serviceReward: cloneRewardState(runtime.serviceReward),
              },
            ]),
          ),
          debugLog: state.expedition.debugLog.map((entry) => ({ ...entry })),
        }
      : null,
  };
}

export function startRunFromLeader(
  currentState: EngineState,
  leaderId: string,
  options?: {
    runMode?: RunMode;
    normalEnemyCourse?: NormalEnemyCourse;
    enemyTargetingMode?: EngineState["enemyTargetingMode"];
    enemyTargetingHpRatioK?: number;
    enemyTargetingAlpha?: number;
    enemyTargetRepeatPenalty?: number;
    enemyTargetLockTicks?: number;
    enemyWaveBudgetMultiplier?: number;
    interBattleHealRatio?: number;
  },
): EngineState {
  const leader = LEADER_DEFS[leaderId as LeaderId] ?? LEADER_DEFS[DEFAULT_LEADER_ID];
  const next = createInitialState();
  const leaderPassives = leader.passives.map((p) => ({ ...p }));
  if (typeof leader.interBattleHealMpFlat === "number" && Number.isFinite(leader.interBattleHealMpFlat)) {
    leaderPassives.push({ type: "INTER_BATTLE_MP_HEAL_FLAT", value: leader.interBattleHealMpFlat });
  }
  const startShopSlotUpgradeLevel = Math.max(
    0,
    Math.floor(sumLeaderPassive(leaderPassives, "SHOP_SLOT_UPGRADE_START_LEVEL")),
  );
  const startShopRerollCostUpgradeLevel = Math.max(
    0,
    Math.floor(sumLeaderPassive(leaderPassives, "SHOP_REROLL_COST_UPGRADE_START_LEVEL")),
  );
  next.leaderPassives = leaderPassives;
  next.selectedLeaderId = leader.id;
  next.carriageCapBase = DEFAULT_CARRIAGE_WEIGHT_CAP;
  next.shopSlotUpgradeLevel = startShopSlotUpgradeLevel;
  next.shopFreeFirstRerollUpgradeLevel = 0;
  next.shopRerollCostUpgradeLevel = startShopRerollCostUpgradeLevel;
  next.interBattleHealUpgradeLevel = 0;
  next.runMode = options?.runMode ?? currentState.runMode ?? "campaign";
  next.normalEnemyCourse =
    options?.normalEnemyCourse ?? currentState.normalEnemyCourse ?? getNormalEnemyCourseForRunMode(next.runMode);
  next.resultSummary.shop.upgrades.slot.currentLevel = next.shopSlotUpgradeLevel;
  next.resultSummary.shop.upgrades.freeFirstReroll.currentLevel = next.shopFreeFirstRerollUpgradeLevel;
  next.resultSummary.shop.upgrades.rerollCost.currentLevel = next.shopRerollCostUpgradeLevel;
  next.resultSummary.shop.upgrades.heal.currentLevel = next.interBattleHealUpgradeLevel;

  const gms = [createGmUnitFromBase(leader.startPreset.gmBaseId, 0, leaderPassives)];
  const carriages = gms.map((gm, index) => createEmptyCarriage(gm.id, index, getLeaderCarriageCap(next)));
  const battlesThisWave = getBattlesPerWave(1, next.runMode);
  const bossWave = isBossWave(1, next.runMode);
  const battleTier = getBattleTier(1, 0, battlesThisWave, next.runMode, bossWave);
  const enemyWaveBudgetMultiplier = options?.enemyWaveBudgetMultiplier ?? currentState.enemyWaveBudgetMultiplier;
  seedCarriageWithCards(next, carriages[0], leader.startPreset.cardIds);
  // Initial camp starter fund target: 2x R1 purchase + reroll cushion.
  next.gold += INITIAL_CAMP_GOLD_BONUS;
  next.gold += Math.max(0, Math.floor(sumLeaderPassive(leaderPassives, "START_GOLD")));
  ensureResultGmSummary(next.resultSummary, gms[0], 1);

  return {
    ...next,
    phase: "camp",
    battleStatus: "ended",
    battleTactic: "balanced",
    wave: 1,
    subBattleIndex: 0,
    battlesThisWave,
    isBossWave: bossWave,
    battleTier,
    encounterWaveBudget: 0,
    encounterSubBudget: 0,
    interBattleHealRatio: normalizeInterBattleHealRatio(options?.interBattleHealRatio ?? currentState.interBattleHealRatio),
    interBattleHealAppliedTotal: 0,
    interBattleHealAppliedThisWave: 0,
    interBattleHealAppliedLast: 0,
    gold: next.gold,
    selectedLeaderId: leader.id,
    selectedPresetId: null,
    ownedGmIds: [leader.startPreset.gmBaseId],
    gms,
    reserveGms: [],
    carriages,
    enemyTargetingMode: options?.enemyTargetingMode ?? currentState.enemyTargetingMode,
    enemyTargetingHpRatioK: options?.enemyTargetingHpRatioK ?? currentState.enemyTargetingHpRatioK,
    enemyTargetingAlpha: options?.enemyTargetingAlpha ?? currentState.enemyTargetingAlpha,
    enemyTargetRepeatPenalty: options?.enemyTargetRepeatPenalty ?? currentState.enemyTargetRepeatPenalty,
    enemyTargetLockTicks: options?.enemyTargetLockTicks ?? currentState.enemyTargetLockTicks,
    enemyWaveBudgetMultiplier,
    enemyUnits: [],
    battleWaveMetrics: null,
  };
}

export function normalizeGmCarriageBindings(state: EngineState): void {
  state.gms.forEach((gm, index) => {
    gm.slot = index + 1;
    gm.carriageIndex = index;
  });
  state.carriages.forEach((carriage, index) => {
    carriage.id = `carriage-${index + 1}`;
    carriage.ownerGmId = state.gms[index]?.id ?? carriage.ownerGmId;
    carriage.slotPointer = ((carriage.slotPointer % 5) + 5) % 5;
    carriage.deckCycle = Math.max(0, Math.floor(carriage.deckCycle ?? 0));
    carriage.weightCap = getLeaderCarriageCap(state);
    if (!Array.isArray(carriage.deckSlots) || carriage.deckSlots.length !== 5) {
      carriage.deckSlots = createDeckSlotsFromSlots(cloneCarriageSlots(carriage.slots));
      return;
    }
    syncCarriageDeckSlotsFromSlots(carriage);
  });
}

export function startNextWave(state: EngineState): EngineState {
  const cloned = cloneEngineState(state);
  const firstWaveKickoff = cloned.phase === "camp" && cloned.lastClearedWave === null && cloned.wave === 1;
  if (!firstWaveKickoff && shouldClearRunAtWave(cloned.runMode, cloned.wave)) {
    return {
      ...cloned,
      phase: "result",
      battleStatus: "ended",
      reward: null,
      enemyUnits: [],
      lastClearedWave: Math.max(cloned.lastClearedWave ?? 0, cloned.wave),
    };
  }

  const nextWave = firstWaveKickoff ? cloned.wave : cloned.wave + 1;
  const nextBattles = getBattlesPerWave(nextWave, cloned.runMode);
  const nextBoss = isBossWave(nextWave, cloned.runMode);
  const nextBattleTier = getBattleTier(nextWave, 0, nextBattles, cloned.runMode, nextBoss);
  const encounterBudget = getEncounterBudget({
    wave: nextWave,
    subBattleIndex: 0,
    isBossWave: nextBoss,
    battlesThisWave: nextBattles,
    battleTier: nextBattleTier,
    runMode: cloned.runMode,
    waveBudgetMultiplier: cloned.enemyWaveBudgetMultiplier,
  });

  const next: EngineState = {
    ...cloned,
    phase: "run",
    battleStatus: "idle",
    encounterId: cloned.encounterId + 1,
    wave: nextWave,
    subBattleIndex: 0,
    battlesThisWave: nextBattles,
    isBossWave: nextBoss,
    battleTier: nextBattleTier,
    encounterWaveBudget: encounterBudget.waveBudget,
    encounterSubBudget: encounterBudget.subBattleBudget,
    interBattleHealAppliedThisWave: 0,
    interBattleHealAppliedLast: 0,
    waveCardGoldMultAdd: 0,
    reward: null,
    enemyUnits: generateEnemiesForWave(nextWave, {
      subBattleIndex: 0,
      isBossWave: nextBoss,
      battlesThisWave: nextBattles,
      battleTier: nextBattleTier,
      runMode: cloned.runMode,
      normalEnemyCourse: cloned.normalEnemyCourse,
      waveBudgetMultiplier: cloned.enemyWaveBudgetMultiplier,
    }),
    gms: cloned.gms.map((gm) => ({
      ...gm,
      ct: 0,
      alive: gm.hp > 0,
      participating: gm.hp > 0,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      bossSourceAtkDebuffRate: 0,
      bossSourceAtkDebuffEnemyId: null,
      bossSourceDefDebuffRate: 0,
      bossSourceDefDebuffEnemyId: null,
      ailment: null,
      bind: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      stageContributions: createEmptyStageContributions(),
      skipNextAct: false,
    })),
    carriages: cloned.carriages.map((carriage) => ({
      ...carriage,
      slotPointer: 0,
      deckCycle: 0,
      slots: cloneCarriageSlots(carriage.slots),
      deckSlots: createDeckSlotsFromSlots(cloneCarriageSlots(carriage.slots)),
    })),
    bossPhase: 1,
    bossPhaseStep: 1,
    lastBossTargetId: null,
    specialFocusTargetGmId: null,
    specialFocusRemainingEnemyActs: 0,
  };

  normalizeGmCarriageBindings(next);
  next.battleWaveMetrics = createBattleWaveMetricsState(next);
  return next;
}

export function startNextSubBattle(state: EngineState): EngineState {
  const cloned = cloneEngineState(state);
  const nextSubBattleIndex = Math.min(cloned.battlesThisWave - 1, cloned.subBattleIndex + 1);
  const bossWave = isBossWave(cloned.wave, cloned.runMode);
  const nextBattleTier = getBattleTier(cloned.wave, nextSubBattleIndex, cloned.battlesThisWave, cloned.runMode, bossWave);
  const encounterBudget = getEncounterBudget({
    wave: cloned.wave,
    subBattleIndex: nextSubBattleIndex,
    isBossWave: bossWave,
    battlesThisWave: cloned.battlesThisWave,
    battleTier: nextBattleTier,
    runMode: cloned.runMode,
    waveBudgetMultiplier: cloned.enemyWaveBudgetMultiplier,
  });
  const next: EngineState = {
    ...cloned,
    phase: "run",
    battleStatus: "idle",
    encounterId: cloned.encounterId + 1,
    subBattleIndex: nextSubBattleIndex,
    isBossWave: bossWave,
    battleTier: nextBattleTier,
    encounterWaveBudget: encounterBudget.waveBudget,
    encounterSubBudget: encounterBudget.subBattleBudget,
    reward: null,
    enemyUnits: generateEnemiesForWave(cloned.wave, {
      subBattleIndex: nextSubBattleIndex,
      isBossWave: bossWave,
      battlesThisWave: cloned.battlesThisWave,
      battleTier: nextBattleTier,
      runMode: cloned.runMode,
      normalEnemyCourse: cloned.normalEnemyCourse,
      waveBudgetMultiplier: cloned.enemyWaveBudgetMultiplier,
    }),
    gms: cloned.gms.map((gm) => ({
      ...gm,
      ct: 0,
      alive: gm.hp > 0,
      participating: gm.hp > 0,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      bossSourceAtkDebuffRate: 0,
      bossSourceAtkDebuffEnemyId: null,
      bossSourceDefDebuffRate: 0,
      bossSourceDefDebuffEnemyId: null,
      ailment: null,
      bind: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      stageContributions: createEmptyStageContributions(),
      skipNextAct: false,
    })),
    carriages: cloned.carriages.map((carriage) => ({
      ...carriage,
      slotPointer: 0,
      deckCycle: 0,
      slots: cloneCarriageSlots(carriage.slots),
      deckSlots: createDeckSlotsFromSlots(cloneCarriageSlots(carriage.slots)),
    })),
    bossPhase: 1,
    bossPhaseStep: 1,
    lastBossTargetId: null,
    specialFocusTargetGmId: null,
    specialFocusRemainingEnemyActs: 0,
  };
  normalizeGmCarriageBindings(next);
  next.battleWaveMetrics = createBattleWaveMetricsState(next);
  return next;
}
