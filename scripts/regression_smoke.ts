import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildFinalLoadoutViewModel } from "../src/app/result/finalLoadout";
import { getLiveWaveLogScope, hasCurrentBattleContext, sliceCurrentSubBattleEvents, sliceCurrentWaveEvents } from "../src/components/battle/currentBattleContext";
import { collectAuthoritativeEnemyTargetPreview } from "../src/components/battle/enemyTargetPreview";
import { formatBattleEvent } from "../src/components/battle/eventFormat";
import { getCampGuidePresentation, shouldAutoOpenCampFirstRunGuide } from "../src/components/camp/firstRunGuide";
import { getHelpBackHref, getHelpFrom, parseHelpMarkdown } from "../src/components/help/helpModel";
import { collectBattleTurnLogs, collectUnscannedPresentationTurnLogs } from "../src/components/battle/turnLog";
import { createBatchVisualLatches, groupPresentationBatches, setLatchDisplayCt } from "../src/components/battle/battlePresentationBatch";
import { canProceedNextWave, getNextWaveBlockReasonId } from "../src/engine/camp";
import { extractCardChainGroupId, extractCardRank } from "../src/engine/combo";
import {
  castSpell,
  clampStage,
  drBaseFromDef,
  getEffectiveEnemyDef,
  getEnemyHateAwareTargetWeight,
  getEffectiveGmDef,
  getOffensiveAoeDivisor,
  getOffensiveAoePerTargetRaw,
  LONE_ENEMY_TANK_ACTION_WEIGHTS,
  resolveEnemyActionFamilyWeights,
  getStageMultiplier,
  getTankPassiveHateWeightMultiplier,
  TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER,
} from "../src/engine/combat";
import { CARD_DEFS } from "../src/engine/content/cards";
import {
  CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID,
  CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID,
  CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
  CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  generateEnemiesForWave,
  getEncounterBudget,
  getNormalEnemyCourseForRunMode,
  getNormalEnemyProfile,
  getUnlockedNormalEnemyArchetypes,
  pickNormalEnemyArchetypesForBattle,
  W10_ADD_DEF_ENEMY_ID,
  W10_BOSS_ENEMY_ID,
} from "../src/engine/content/enemies";
import { getGmQualityPrice, GM_DEFS } from "../src/engine/content/gms";
import { getCardDismissRefundGold } from "../src/engine/economy";
import { LEADER_DEFS } from "../src/engine/content/leaders";
import { buildTurnQueueActors } from "../src/engine/queue";
import { captureBattleUnitVisualSnapshot } from "../src/engine/battlePresentationSnapshot";
import {
  addCardToInventory,
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  getBattlesPerWave,
  isBossWave,
  isEliteWave,
  shouldClearRunAtWave,
  syncCarriageDeckSlotsFromSlots,
} from "../src/engine/init";
import { sumLeaderPassive } from "../src/engine/leaderPassives";
import { createInitialResultSummaryState, ensureResultGmSummary } from "../src/engine/resultSummary";
import {
  calcWaveClearGold,
  enterReward,
  getCaravanCapUpgradePrice,
  getShopBaseCardPrice,
  getShopFreeFirstRerollUpgradePrice,
  getShopHealUpgradePrice,
  getShopOfferRarityTable,
  getShopRerollCost,
  getShopRerollCostUpgradePrice,
  getShopRerollCostWithLeaderPassives,
  getShopSlotUpgradePrice,
} from "../src/engine/reward";
import { step } from "../src/engine/step";
import { buildSimRecordsForStep, summarizeEpisode } from "../src/sim/metrics";
import { calcDeckWeight, computeCampCapBreakdown, getCardInstanceWeight, getGmUnitWeight } from "../src/engine/weight";
import type { AilmentType, EngineAction, EngineEvent, EngineState } from "../src/engine/types";
import { t } from "../src/i18n";
import { formatCardEffectDescription, formatCardEffectSummary, formatChainTierTooltip, translateCardName, translateSpellName } from "../src/i18n/playerFacing";

function withSeed<T>(seed: number, fn: () => T): T {
  const originalRandom = Math.random;
  let s = seed >>> 0;
  Math.random = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

function advanceCampToRun(state: EngineState): EngineState {
  let next = state;
  let guard = 0;
  while (next.phase !== "run" && guard < 20) {
    const rewardStep = next.reward?.step;
    let action: EngineAction | null = null;
    if (next.phase === "camp" || next.phase === "reward") {
      if (rewardStep === "captureGM") action = { type: "CAMP_CAPTURE_SKIP" };
      else if (rewardStep === "milestone") {
        const milestone = next.reward?.milestone;
        if (milestone?.pendingGrowthChoice) {
          const targetId = next.gms[0]?.id;
          action = targetId ? { type: "REWARD_MILESTONE_CHOOSE_GROWTH_TARGET", gmId: targetId } : null;
        } else if ((milestone?.offers.length ?? 0) > 0) {
          action = { type: "REWARD_MILESTONE_CHOOSE_OPTION", index: 0 };
        } else {
          action = { type: "REWARD_MILESTONE_CONTINUE" };
        }
      }
      else if (rewardStep === "freeC") action = { type: "REWARD_SKIP_FREE_C" };
      else if (rewardStep === "shop") action = { type: "REWARD_SHOP_SKIP" };
      else action = { type: "REWARD_CONFIRM" };
    }
    if (!action) {
      break;
    }
    next = step(next, action).state;
    guard += 1;
  }
  return next;
}

function createRunningState(leaderId: "wayfinder" | "quartermaster" | "coin_savant" = "wayfinder"): EngineState {
  let state = step(createInitialState(), {
    type: "START_RUN",
    leaderId,
    enemyWaveBudgetMultiplier: 0.8,
  }).state;
  state = advanceCampToRun(state);
  if (state.phase !== "run") {
    throw new Error(`Failed to bootstrap running state (phase=${state.phase})`);
  }
  state.battleStatus = "running";
  return state;
}

function createCampRewardState(leaderId: "wayfinder" | "quartermaster" | "coin_savant" = "wayfinder"): EngineState {
  let state = step(createInitialState(), {
    type: "START_RUN",
    leaderId,
    enemyWaveBudgetMultiplier: 0.8,
  }).state;
  if (state.phase !== "camp" || !state.reward) {
    throw new Error(`Failed to bootstrap camp reward state (phase=${state.phase})`);
  }
  if (state.reward.step === "captureGM") {
    state = step(state, { type: "CAMP_CAPTURE_SKIP" }).state;
  }
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "shop") {
    throw new Error(`Failed to reach shop reward step (phase=${state.phase}, rewardStep=${state.reward?.step ?? "none"})`);
  }
  return state;
}

function createMilestoneCampState(
  runMode: "campaign" | "endless",
  wave: number,
  battleTier: "elite" | "boss",
  gold = 100,
): EngineState {
  const state = createRunningState("wayfinder");
  state.phase = "camp";
  state.battleStatus = "ended";
  state.runMode = runMode;
  state.wave = wave;
  state.lastClearedWave = wave;
  state.battleTier = battleTier;
  state.reward = null;
  state.gold = gold;
  return state;
}

function setParty(state: EngineState, gmBaseIds: string[]) {
  const gms = gmBaseIds.map((gmBaseId, index) => createGmUnitFromBase(gmBaseId, index, state.leaderPassives));
  state.gms = gms;
  state.carriages = gms.map((gm, index) => createEmptyCarriage(gm.id, index));
  return gms;
}

function setCarriageCards(state: EngineState, gmId: string, cardIds: Array<string | null>): void {
  const carriage = state.carriages.find((entry) => entry.ownerGmId === gmId);
  if (!carriage) {
    throw new Error(`Missing carriage for ${gmId}`);
  }
  const slots: Array<string | null> = [null, null, null, null];
  for (let i = 0; i < Math.min(4, cardIds.length); i += 1) {
    const cardId = cardIds[i];
    slots[i] = cardId ? addCardToInventory(state, cardId).id : null;
  }
  carriage.slots = [slots[0], slots[1], slots[2], slots[3]];
  carriage.slotPointer = 0;
  carriage.deckCycle = 0;
  syncCarriageDeckSlotsFromSlots(carriage);
}

function createAilmentEnemy(state: EngineState, unitId: string, ailmentKinds: AilmentType[], ct = 0) {
  const base = state.enemyUnits[0];
  if (!base) {
    throw new Error("No enemy unit found for ailment-enemy setup");
  }
  return {
    ...base,
    unitId,
    enemyId: unitId,
    name: unitId,
    hp: 999,
    maxHp: 999,
    atk: 10,
    int: 10,
    mp: 6,
    mpMax: 6,
    def: 0,
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    atkDebuffRateUntilAct: 0,
    defDebuffDeltaUntilAct: 0,
    ct,
    spd: 0.9,
    alive: true,
    aoeCooldownActs: 1,
    lastTargetGmId: null,
    lockedTargetGmId: null,
    lockRemainingTicks: 0,
    bind: null,
    ailment: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    skipNextAct: false,
    ailmentSkillKinds: [...ailmentKinds],
    cleanseAilments: [],
    spellIds: [],
    normalEnemyArchetypeId: null,
    actionLoadout: null,
  };
}

function setSingleTankEnemy(state: EngineState): void {
  const base = state.enemyUnits[0];
  if (!base) {
    throw new Error("No enemy unit found for smoke setup");
  }
  state.enemyUnits = [
    {
      ...base,
      hp: 99999,
      maxHp: 99999,
      def: 10,
      ct: 0,
      spd: 0.2,
      alive: true,
      bind: null,
      ailment: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      ailmentSkillKinds: [],
      cleanseAilments: [],
    },
  ];
}

function setSingleWeakEnemy(state: EngineState, hp: number): void {
  const base = state.enemyUnits[0];
  if (!base) {
    throw new Error("No enemy unit found for weak-enemy setup");
  }
  state.enemyUnits = [
    {
      ...base,
      hp,
      maxHp: hp,
      def: 0,
      ct: 0,
      spd: 0.2,
      alive: true,
      bind: null,
      ailment: null,
      ward: null,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      ailmentSkillKinds: [],
      cleanseAilments: [],
    },
  ];
}

function createConfiguredEnemy(
  state: EngineState,
  index: number,
  overrides: Partial<EngineState["enemyUnits"][number]> & { hp: number; maxHp?: number },
) {
  const base = state.enemyUnits[0];
  if (!base) {
    throw new Error("No enemy unit found for configured-enemy setup");
  }
  const maxHp = overrides.maxHp ?? overrides.hp;
  return {
    ...base,
    unitId: overrides.unitId ?? `enemy-smoke-${index + 1}`,
    enemyId: overrides.enemyId ?? "raider_slug",
    name: overrides.name ?? `Smoke Enemy ${index + 1}`,
    hp: overrides.hp,
    maxHp,
    atk: overrides.atk ?? 10,
    int: overrides.int ?? 10,
    mp: overrides.mp ?? 6,
    mpMax: overrides.mpMax ?? 6,
    def: overrides.def ?? 0,
    ct: overrides.ct ?? 0,
    spd: overrides.spd ?? 0.2,
    alive: overrides.alive ?? true,
    bind: overrides.bind ?? null,
    ailment: overrides.ailment ?? null,
    ward: overrides.ward ?? null,
    guardUntilAct: overrides.guardUntilAct ?? false,
    shieldUntilAct: overrides.shieldUntilAct ?? false,
    damageNullifyUntilAct: overrides.damageNullifyUntilAct ?? false,
    atkDebuffRateUntilAct: overrides.atkDebuffRateUntilAct ?? 0,
    defDebuffDeltaUntilAct: overrides.defDebuffDeltaUntilAct ?? 0,
    stages: overrides.stages ?? { atk: 0, def: 0, spd: 0 },
    stageTimers: overrides.stageTimers ?? { atk: 0, def: 0, spd: 0 },
    skipNextAct: overrides.skipNextAct ?? false,
    aoeCooldownActs: overrides.aoeCooldownActs ?? 0,
    lastTargetGmId: overrides.lastTargetGmId ?? null,
    lockedTargetGmId: overrides.lockedTargetGmId ?? null,
    lockRemainingTicks: overrides.lockRemainingTicks ?? 0,
    ailmentSkillKinds: overrides.ailmentSkillKinds ?? [],
    cleanseAilments: overrides.cleanseAilments ?? [],
    spellIds: overrides.spellIds ?? [],
    normalEnemyArchetypeId: overrides.normalEnemyArchetypeId ?? null,
    actionLoadout: overrides.actionLoadout ?? null,
  };
}

function runOffensiveSpellScenario(
  seed: number,
  spellId: "Lance" | "Wave" | "Ray" | "Tempest",
  enemyCount: number,
): { totalDamage: number; damageEvents: number[] } {
  const enemies = Array.from({ length: enemyCount }, (_, index) => ({
    name: `Spell Dummy ${index + 1}`,
    hp: 999,
  }));
  return runOffensiveSpellScenarioWithEnemies(seed, spellId, enemies);
}

function runOffensiveSpellScenarioWithEnemies(
  seed: number,
  spellId: "Lance" | "Wave" | "Ray" | "Tempest",
  enemies: Array<{ hp: number; maxHp?: number; name: string }>,
): { totalDamage: number; damageEvents: number[] } {
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [runo] = setParty(state, ["mystic_caster_runo"]);
    if (!runo) {
      throw new Error(`[AN] spell scenario setup failed for ${spellId}`);
    }
    state.inventory = [];
    setCarriageCards(state, runo.id, [null, null, null, null]);
    runo.spellIds = [spellId];
    runo.style = "caster";
    runo.ct = 1.1;
    runo.mp = runo.mpMax;
    state.battleStatus = "running";
    state.enemyUnits = enemies.map((enemy, index) =>
      createConfiguredEnemy(state, index, {
        unitId: `enemy-${spellId.toLowerCase()}-${index + 1}`,
        name: enemy.name,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
      }),
    );

    const result = step(state, { type: "RUN_TICK", dt: 0 });
    assert.ok(
      result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === spellId),
      `[AN] expected ${spellId} to cast in the smoke scenario`,
    );
    const damageEvents = result.events
      .filter(
        (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
          event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
      )
      .map((event) => event.amount);
    return {
      totalDamage: damageEvents.reduce((sum, amount) => sum + amount, 0),
      damageEvents,
    };
  });
}

function runSpellCardScenario(
  seed: number,
  cardId: "sage_rank3",
  enemyCount: number,
): { totalDamage: number; damageEvents: number[] } {
  const enemies = Array.from({ length: enemyCount }, (_, index) => ({
    name: `Card Dummy ${index + 1}`,
    hp: 999,
  }));
  return runSpellCardScenarioWithEnemies(seed, cardId, enemies);
}

function runSpellCardScenarioWithEnemies(
  seed: number,
  cardId: "sage_rank3",
  enemies: Array<{ hp: number; maxHp?: number; name: string }>,
): { totalDamage: number; damageEvents: number[] } {
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [runo] = setParty(state, ["mystic_caster_runo"]);
    if (!runo) {
      throw new Error(`[BD] spell-card scenario setup failed for ${cardId}`);
    }
    state.inventory = [];
    setCarriageCards(state, runo.id, [cardId, null, null, null]);
    runo.spellIds = [];
    runo.style = "caster";
    runo.ct = 1.1;
    runo.mp = runo.mpMax;
    state.battleStatus = "running";
    state.enemyUnits = enemies.map((enemy, index) =>
      createConfiguredEnemy(state, index, {
        unitId: `enemy-${cardId}-${index + 1}`,
        name: enemy.name,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
      }),
    );

    const result = step(state, { type: "RUN_TICK", dt: 0 });
    assert.ok(
      result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Gale"),
      `[BD] expected ${cardId} to cast Gale in the smoke scenario`,
    );
    const allDamageEvents = result.events
      .filter(
        (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
          event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
      )
      .map((event) => event.amount);
    const damageEvents = allDamageEvents.slice(-enemies.length);
    return {
      totalDamage: damageEvents.reduce((sum, amount) => sum + amount, 0),
      damageEvents,
    };
  });
}

function runSingleSpellCardTurn(params: {
  seed: number;
  cardId: "mage_rank1" | "mage_rank2" | "mage_rank3" | "sage_rank1" | "sage_rank2" | "sage_rank3";
  spellId: "Arc" | "Lance" | "Ray" | "Restore" | "Wave" | "Ripple" | "Gale" | "MendingLight" | "Renewal" | "Tempest";
  gmMp?: number;
  gmInt?: number;
  gmAilment?: { type: AilmentType; remainingTurns: number } | null;
  gmHpDelta?: number;
  enemyCount?: number;
}): {
  state: EngineState;
  result: ReturnType<typeof step>;
  actorId: string;
  actorMpBefore: number;
  castEvent: Extract<ReturnType<typeof step>["events"][number], { type: "SPELL_CAST" }> | undefined;
} {
  const { seed, cardId, spellId, gmMp = 0, gmInt, gmAilment = null, gmHpDelta = 0, enemyCount = 2 } = params;
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [runo] = setParty(state, ["mystic_caster_runo"]);
    if (!runo) {
      throw new Error(`[CK] spell-card setup failed for ${cardId}`);
    }
    state.inventory = [];
    setCarriageCards(state, runo.id, [cardId, null, null, null]);
    runo.spellIds = [];
    runo.style = "caster";
    runo.ct = 1.1;
    runo.mp = gmMp;
    if (typeof gmInt === "number") {
      runo.int = gmInt;
    }
    if (gmHpDelta > 0) {
      runo.hp = Math.max(1, runo.hpMax - gmHpDelta);
    }
    runo.ailment = gmAilment ? { ...gmAilment } : null;
    state.battleStatus = "running";
    state.enemyUnits = Array.from({ length: enemyCount }, (_, index) =>
      createConfiguredEnemy(state, index, {
        unitId: `enemy-${cardId}-${index + 1}`,
        name: `Spell Card Dummy ${index + 1}`,
        hp: 999,
        maxHp: 999,
        def: 0,
        ct: 0,
        spd: 0.2,
      }),
    );

    const actorMpBefore = runo.mp;
    const result = step(state, { type: "RUN_TICK", dt: 0 });
    const castEvent = result.events.find(
      (event): event is Extract<(typeof result.events)[number], { type: "SPELL_CAST" }> =>
        event.type === "SPELL_CAST" && event.casterId === runo.id && event.spellId === spellId,
    );
    return { state, result, actorId: runo.id, actorMpBefore, castEvent };
  });
}

function runSingleCardTurn(params: {
  seed: number;
  gmBaseId: string;
  cardId: string;
  gmMp?: number;
  gmHpDelta?: number;
  gmInt?: number;
  gmAilment?: { type: AilmentType; remainingTurns: number } | null;
  enemyCount?: number;
  extraGmBaseIds?: string[];
  focusLockedOnActor?: boolean;
}): {
  state: EngineState;
  result: ReturnType<typeof step>;
  actorId: string;
  actorMpBefore: number;
} {
  const {
    seed,
    gmBaseId,
    cardId,
    gmMp = 0,
    gmHpDelta = 0,
    gmInt,
    gmAilment = null,
    enemyCount = 1,
    extraGmBaseIds = [],
    focusLockedOnActor = false,
  } = params;
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [actor] = setParty(state, [gmBaseId, ...extraGmBaseIds]);
    if (!actor) {
      throw new Error(`[CN] card setup failed for ${cardId}`);
    }
    state.inventory = [];
    setCarriageCards(state, actor.id, [cardId, null, null, null]);
    actor.spellIds = [];
    actor.ct = 1.1;
    actor.mp = gmMp;
    if (gmHpDelta > 0) {
      actor.hp = Math.max(1, actor.hpMax - gmHpDelta);
    }
    if (typeof gmInt === "number") {
      actor.int = gmInt;
    }
    actor.ailment = gmAilment ? { ...gmAilment } : null;
    state.battleStatus = "running";
    state.enemyUnits = Array.from({ length: enemyCount }, (_, index) =>
      createConfiguredEnemy(state, index, {
        unitId: `enemy-${cardId}-${index + 1}`,
        name: `Card Dummy ${index + 1}`,
        hp: 999,
        maxHp: 999,
        def: 0,
        ct: 0,
        spd: 0.2,
        lastTargetGmId: focusLockedOnActor ? actor.id : null,
        lockedTargetGmId: focusLockedOnActor ? actor.id : null,
        lockRemainingTicks: focusLockedOnActor ? 1 : 0,
      }),
    );
    const actorMpBefore = actor.mp;
    const result = step(state, { type: "RUN_TICK", dt: 0 });
    return { state, result, actorId: actor.id, actorMpBefore };
  });
}

function runPhysicalCardScenario(
  seed: number,
  cardId: "warrior_rank2" | "swordsman_rank2",
  enemies: Array<{ hp: number; maxHp?: number; name: string }>,
): { totalDamage: number; weakKills: number; durableDamage: number } {
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [garo] = setParty(state, ["physical_striker_garo"]);
    if (!garo) {
      throw new Error(`[AO] physical-card setup failed for ${cardId}`);
    }
    state.inventory = [];
    setCarriageCards(state, garo.id, [cardId, null, null, null]);
    garo.spellIds = [];
    garo.style = "striker";
    garo.ct = 1.1;
    garo.hp = garo.hpMax;
    garo.alive = true;
    state.battleStatus = "running";
    state.enemyTargetingHpRatioK = 25;
    state.enemyUnits = enemies.map((enemy, index) =>
      createConfiguredEnemy(state, index, {
        unitId: `enemy-${cardId}-${index + 1}`,
        name: enemy.name,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
      }),
    );

    const result = step(state, { type: "RUN_TICK", dt: 0 });
    const damageEvents = result.events.filter(
      (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
    );
    const weakKills = result.state.enemyUnits.filter((enemy) => enemy.name.startsWith("Weak") && (!enemy.alive || enemy.hp <= 0)).length;
    const durable = result.state.enemyUnits.find((enemy) => enemy.name === "Durable");
    return {
      totalDamage: damageEvents.reduce((sum, event) => sum + event.amount, 0),
      weakKills,
      durableDamage: durable ? durable.maxHp - durable.hp : 0,
    };
  });
}

function testQueueStageAndTie(): void {
  const state = withSeed(123456, () => createRunningState());
  const gmBase = state.gms[0];
  const enemyBase = state.enemyUnits[0];
  if (!gmBase || !enemyBase) {
    throw new Error("Queue smoke setup failed: missing gm/enemy");
  }

  const gmStage = { ...gmBase, ct: 0.2, spd: 1, stages: { ...gmBase.stages, spd: 2 }, alive: true, hp: gmBase.hpMax };
  const enemyNormal = {
    ...enemyBase,
    ct: 0.2,
    spd: 1,
    stages: { ...enemyBase.stages, spd: 0 },
    alive: true,
    hp: enemyBase.maxHp,
  };
  const stageQueue = buildTurnQueueActors([gmStage], [enemyNormal]);
  assert.ok(stageQueue.length >= 2, "[A] stage queue actors not generated");
  assert.equal(stageQueue[0]?.side, "ally", "[A] SPD stage reflection broken: ally should act before enemy");

  const expectedTta = (1 - 0.2) / 1.5;
  assert.ok(
    Math.abs((stageQueue[0]?.tta ?? 0) - expectedTta) < 1e-9,
    `[A] SPD stage reflection broken: expected ally tta=${expectedTta}, got ${stageQueue[0]?.tta}`,
  );

  const gmTie = { ...gmBase, ct: 0.5, spd: 1, stages: { ...gmBase.stages, spd: 0 }, alive: true, hp: gmBase.hpMax };
  const enemyTie = { ...enemyBase, ct: 0.5, spd: 1, stages: { ...enemyBase.stages, spd: 0 }, alive: true, hp: enemyBase.maxHp };
  const tieQueue = buildTurnQueueActors([gmTie], [enemyTie]);
  assert.ok(tieQueue.length >= 2, "[A] tie queue actors not generated");
  assert.equal(tieQueue[0]?.tta, tieQueue[1]?.tta, "[A] tie setup failed: tta mismatch");
  assert.equal(tieQueue[0]?.side, "ally", "[A] tie-break broken: ally should be prioritized over enemy");
}

function testConsumedUntilCycleRelease(): void {
  const state = withSeed(246810, () => createRunningState());
  const gm = state.gms[0];
  const carriage = state.carriages[0];
  if (!gm || !carriage) {
    throw new Error("Consumed smoke setup failed: missing gm/carriage");
  }

  setSingleTankEnemy(state);
  gm.ct = 5;
  gm.mp = 0;
  gm.spellIds = [];
  gm.alive = true;
  gm.hp = gm.hpMax;

  const c1 = addCardToInventory(state, "warrior_rank1");
  const c2 = addCardToInventory(state, "warrior_rank1");
  carriage.slots = [c1.id, c2.id, null, null];
  carriage.slotPointer = 0;
  carriage.deckCycle = 0;
  syncCarriageDeckSlotsFromSlots(carriage);

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const outCarriage = result.state.carriages[0];
  if (!outCarriage) {
    throw new Error("[B] Missing carriage after RUN_TICK");
  }

  const chainTriggered = result.events.some(
    (event) => event.type === "DECK_STEP" && event.result === "played" && (event.chainTier ?? 1) >= 2,
  );
  assert.ok(chainTriggered, "[B] chain setup failed: no tier2+ deck step detected");
  assert.equal(outCarriage.deckCycle, 1, `[B] expected deckCycle=1 after 5 actions, got ${outCarriage.deckCycle}`);

  const slot0 = outCarriage.deckSlots[0];
  const slot1 = outCarriage.deckSlots[1];
  assert.ok(slot0.kind === "card" && slot1.kind === "card", "[B] invalid card slots for consumed check");
  assert.equal(slot0.consumedUntilCycle, null, "[B] consumed release broken on slot0 (expected null at cycle=1)");
  assert.equal(slot1.consumedUntilCycle, null, "[B] consumed release broken on slot1 (expected null at cycle=1)");
}

function testCombatTickProgress(): void {
  const state = withSeed(112233, () => createRunningState());
  const gm = state.gms[0];
  if (!gm) {
    throw new Error("Combat smoke setup failed: missing gm");
  }
  setSingleTankEnemy(state);
  gm.ct = 1.1;
  gm.mp = 0;
  gm.spellIds = [];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(result.events.length > 0, "[C] combat tick smoke failed: no events emitted");
}

function testNativeActionResolvedBoundaries(): void {
  const gmState = withSeed(112234, () => createRunningState());
  const gm = gmState.gms[0];
  if (!gm) {
    throw new Error("[C2] GM boundary setup failed: missing GM");
  }
  setSingleTankEnemy(gmState);
  gmState.inventory = [];
  setCarriageCards(gmState, gm.id, ["warrior_rank1", null, null, null]);
  gm.ct = 1.1;
  gm.mp = 0;
  gm.spellIds = [];

  const gmResult = step(gmState, { type: "RUN_TICK", dt: 0 });
  const gmMarkers = gmResult.events.filter(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "gm" && event.actorId === gm.id,
  );
  assert.equal(gmMarkers.length, 1, "[C2] one GM CT activation must emit exactly one native boundary");
  assert.equal(gmMarkers[0]?.actionKind, "attack", "[C2] GM basic action should retain its resolved attack kind");
  assert.ok(gmMarkers[0]?.targetIds.length === 1, "[C2] GM marker should retain the resolved native target");
  assert.equal(gmMarkers[0]?.encounterId, gmState.encounterId, "[C2] GM marker should retain its encounter identity");
  assert.equal(gmMarkers[0]?.wave, gmState.wave, "[C2] GM marker should retain its wave identity");
  assert.equal(gmMarkers[0]?.subBattleIndex, gmState.subBattleIndex, "[C2] GM marker should retain its sub-battle identity");
  assert.ok((gmMarkers[0]?.activationId ?? 0) > 0, "[C2] GM marker should retain a native activation identity");
  const gmMarkerIndex = gmResult.events.findIndex((event) => event === gmMarkers[0]);
  const cardIndex = gmResult.events.findIndex((event) => event.type === "CARD_PLAYED" && event.gmId === gm.id);
  assert.ok(cardIndex > gmMarkerIndex, "[C2] GM native marker must precede the carriage/card follow-up");
  const carriageMarkers = gmResult.events.filter(
    (event): event is Extract<EngineEvent, { type: "CARRIAGE_ACTION_RESOLVED" }> =>
      event.type === "CARRIAGE_ACTION_RESOLVED" && event.gmId === gm.id,
  );
  assert.equal(carriageMarkers.length, 1, "[C2] one played carriage card must emit exactly one carriage boundary");
  assert.equal(carriageMarkers[0]?.encounterId, gmState.encounterId, "[C2] carriage marker should retain its encounter identity");
  assert.equal(carriageMarkers[0]?.activationId, gmMarkers[0]?.activationId, "[C2] carriage marker must belong to its native GM activation");
  assert.ok(
    gmResult.events.findIndex((event) => event === carriageMarkers[0]) > cardIndex,
    "[C2] carriage boundary must be emitted after its card effects",
  );

  const enemyState = withSeed(112235, () => createRunningState());
  const enemyGm = enemyState.gms[0];
  if (!enemyGm) {
    throw new Error("[C2] enemy boundary setup failed: missing GM target");
  }
  enemyGm.ct = 0;
  enemyState.enemyUnits = [0, 1, 2].map((index) =>
    createConfiguredEnemy(enemyState, index, {
      unitId: `enemy-boundary-${index + 1}`,
      name: `Boundary Enemy ${index + 1}`,
      hp: 999,
      atk: 1,
      ct: 1.1,
      spd: 0.2,
      mp: 0,
      spellIds: [],
      actionLoadout: null,
    }),
  );
  const enemyResult = step(enemyState, { type: "RUN_TICK", dt: 0 });
  const enemyMarkerIds = enemyResult.events
    .filter((event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED")
    .filter((event) => event.actorKind === "enemy")
    .map((event) => event.actorId);
  assert.deepEqual(
    enemyMarkerIds,
    enemyState.enemyUnits.map((enemy) => enemy.unitId),
    "[C2] every ready enemy, including the third actor, must emit one native boundary in order",
  );
  const enemyBatchIds = enemyResult.events
    .filter((event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED")
    .filter((event) => event.actorKind === "enemy")
    .map((event) => event.activationBatchId);
  assert.equal(new Set(enemyBatchIds).size, 1, "[C2] same RUN_TICK native activations must share one batch id");
  const enemyMarkers = enemyResult.events
    .filter((event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED")
    .filter((event) => event.actorKind === "enemy");
  for (let index = 1; index < enemyMarkers.length; index += 1) {
    const previousAfter = structuredClone(enemyMarkers[index - 1]!.visualAfter);
    const nextBefore = structuredClone(enemyMarkers[index]!.visualBefore);
    const nextActorId = enemyMarkers[index]!.actorId;
    const previousActor = previousAfter.enemies.find((enemy) => enemy.unitId === nextActorId);
    const nextActor = nextBefore.enemies.find((enemy) => enemy.unitId === nextActorId);
    if (previousActor && nextActor) {
      nextActor.ct = previousActor.ct;
    }
    assert.deepEqual(
      previousAfter,
      nextBefore,
      "[C2] same-batch actions must preserve prior results apart from the next actor's CT consumption",
    );
  }
  const nextTickState = enemyResult.state;
  nextTickState.enemyUnits.forEach((enemy, index) => {
    enemy.ct = index === 0 ? 1.1 : 0;
  });
  nextTickState.gms.forEach((unit) => {
    unit.ct = 0;
  });
  const nextTick = step(nextTickState, { type: "RUN_TICK", dt: 0 });
  const nextMarker = nextTick.events.find(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "enemy",
  );
  assert.notEqual(nextMarker?.activationBatchId, enemyBatchIds[0], "[C2] next RUN_TICK must use a different native batch id");

  const skipState = withSeed(112236, () => createRunningState());
  const skipGm = skipState.gms[0];
  if (!skipGm) {
    throw new Error("[C2] skip boundary setup failed: missing GM");
  }
  setSingleTankEnemy(skipState);
  skipGm.ct = 1.1;
  skipGm.bind = { remainingTurns: 1 };
  const skipResult = step(skipState, { type: "RUN_TICK", dt: 0 });
  const skipMarkers = skipResult.events.filter(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === skipGm.id,
  );
  assert.equal(skipMarkers.length, 1, "[C2] skipped GM activation must still emit exactly one native boundary");
  assert.equal(skipMarkers[0]?.actionKind, "skip", "[C2] skipped GM activation should be marked as skip");
  assert.deepEqual(skipMarkers[0]?.targetIds, [], "[C2] skipped GM activation should have no action targets");
}

function testNativeActionBoundaryTurnLogGrouping(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[C3] native boundary log setup failed: missing GM");
  }
  const gms = [{ ...baseGm, id: "gm-boundary", slot: 1, name: "Boundary GM" }];
  const enemies = [createConfiguredEnemy(createRunningState(), 0, { unitId: "enemy-boundary", name: "Boundary Enemy", hp: 99 })];
  const visual = captureBattleUnitVisualSnapshot({ gms, enemyUnits: enemies });
  const events: EngineEvent[] = [
    { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-boundary", targetKind: "enemy", targetId: "enemy-boundary", amount: 8 },
    { type: "NATIVE_ACTION_RESOLVED", encounterId: 1, wave: 1, subBattleIndex: 0, activationId: 10, actorKind: "gm", actorId: "gm-boundary", actionKind: "attack", targetIds: ["enemy-boundary"], activationBatchId: 10, visualBefore: visual, visualAfter: visual },
    { type: "CARD_PLAYED", gmId: "gm-boundary", slotIndex: 0, cardId: "warrior_rank1", level: 1 },
    { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-boundary", targetKind: "enemy", targetId: "enemy-boundary", amount: 6 },
    {
      type: "CARRIAGE_ACTION_RESOLVED",
      encounterId: 1,
      wave: 1,
      subBattleIndex: 0,
      activationBatchId: 10,
      activationId: 10,
      gmId: "gm-boundary",
      carriageId: "carriage-boundary",
      slotIndex: 0,
      sourceCardId: "warrior_rank1",
      resolvedCardId: "warrior_rank1",
      level: 1,
      chainLen: 1,
      chainTier: 1,
      targetIds: ["enemy-boundary"],
      visualBefore: visual,
      visualAfter: visual,
    },
    { type: "NATIVE_ACTION_RESOLVED", encounterId: 2, wave: 1, subBattleIndex: 0, activationId: 11, actorKind: "gm", actorId: "gm-boundary", actionKind: "attack", targetIds: ["enemy-boundary"], activationBatchId: 11, visualBefore: visual, visualAfter: visual },
  ];
  const grouped = collectBattleTurnLogs(events, gms, enemies, "en");
  const nativeEntries = grouped.filter((entry) => entry.nativeBoundaryIndex !== null);
  assert.deepEqual(
    nativeEntries.map((entry) => entry.nativeBoundaryIndex),
    [1, 5],
    "[C3] boundary index should keep same-actor consecutive activations distinct",
  );
  assert.deepEqual(
    nativeEntries.map((entry) => entry.activationBatchId),
    [10, 11],
    "[C3] turn logs should preserve native marker batch identity for presentation",
  );
  assert.equal(nativeEntries[0]?.targetIds[0], "enemy-boundary", "[C3] marker target should be canonical for presentation");
  assert.equal(grouped[1]?.kind, "card", "[C3] marker flush should keep carriage/card events out of the native group");
  const carriageEntry = grouped.find((entry) => entry.carriageBoundaryIndex !== null);
  assert.equal(carriageEntry?.targetIds[0], "enemy-boundary", "[C3] carriage marker target should be canonical for follow-up presentation");
  assert.ok(
    !grouped.flatMap((entry) => [entry.title, ...entry.details]).join(" | ").includes("NATIVE_ACTION_RESOLVED"),
    "[C3] internal native marker must not leak into player-facing turn logs",
  );
  const remountedScan = collectUnscannedPresentationTurnLogs(events, 5, gms, enemies, "en");
  assert.equal(remountedScan.entries.length, 1, "[C3] remount ingestion must exclude every event before the persisted cursor");
  assert.equal(remountedScan.entries[0]?.nativeActionResolved?.encounterId, 2, "[C3] remount ingestion should retain only the newly appended encounter marker");
  assert.equal(remountedScan.entries[0]?.carriageActionResolved, null, "[C3] prior-encounter carriage follow-up must not replay after remount");
  const fullyScannedRemount = collectUnscannedPresentationTurnLogs(events, events.length, gms, enemies, "en");
  assert.equal(fullyScannedRemount.entries.length, 0, "[C3] remount with a fully advanced cursor must not replay historical presentations");
}

function testTerminalNativeActionBoundary(): void {
  const state = withSeed(112237, () => createRunningState());
  const gm = state.gms[0];
  if (!gm) {
    throw new Error("[C3a] terminal boundary setup failed: missing GM");
  }
  setSingleWeakEnemy(state, 1);
  gm.ct = 1.1;
  gm.mp = 0;
  gm.spellIds = [];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const markers = result.events.filter(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === gm.id,
  );
  assert.equal(markers.length, 1, "[C3a] a lethal GM native action must retain exactly one boundary marker");
  assert.equal(markers[0]?.actionKind, "attack", "[C3a] lethal native boundary should retain its action kind");
  const beforeEnemy = markers[0]?.visualBefore.enemies[0];
  const afterEnemy = markers[0]?.visualAfter.enemies[0];
  assert.equal(beforeEnemy?.hp, 1, "[C3a] terminal native snapshot must retain pre-hit enemy HP");
  assert.equal(beforeEnemy?.alive, true, "[C3a] terminal native target must remain alive before RESULT");
  assert.equal(afterEnemy?.hp, 0, "[C3a] terminal native snapshot must expose lethal HP only after RESULT");
  assert.equal(afterEnemy?.alive, false, "[C3a] terminal native snapshot must expose death only after RESULT");
  assert.ok(result.events.some((event) => event.type === "WAVE_CLEARED"), "[C3a] terminal setup must clear the wave");
}

function testTerminalCarriageActionBoundary(): void {
  const state = withSeed(112238, () => createRunningState());
  const gm = state.gms[0];
  if (!gm) {
    throw new Error("[C3b] terminal carriage setup failed: missing GM");
  }
  setSingleWeakEnemy(state, 11);
  state.inventory = [];
  setCarriageCards(state, gm.id, ["warrior_rank1", null, null, null]);
  gm.atk = 10;
  gm.ct = 1.1;
  gm.mp = 0;
  gm.spellIds = [];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const native = result.events.find(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === gm.id,
  );
  const carriage = result.events.filter(
    (event): event is Extract<EngineEvent, { type: "CARRIAGE_ACTION_RESOLVED" }> =>
      event.type === "CARRIAGE_ACTION_RESOLVED" && event.gmId === gm.id,
  );
  assert.equal(carriage.length, 1, "[C3b] a lethal carriage action must retain exactly one carriage boundary marker");
  assert.equal(carriage[0]?.activationId, native?.activationId, "[C3b] terminal carriage marker must retain its native parent activation");
  assert.deepEqual(native?.visualAfter, carriage[0]?.visualBefore, "[C3b] native after-state must be the carriage before-state");
  assert.equal(carriage[0]?.visualBefore.enemies[0]?.alive, true, "[C3b] carriage target remains alive during carriage INTENT");
  assert.equal(carriage[0]?.visualAfter.enemies[0]?.alive, false, "[C3b] carriage lethal state appears during carriage RESULT");
  assert.ok(result.events.some((event) => event.type === "WAVE_CLEARED"), "[C3b] terminal carriage setup must clear the wave");
}

function testTerminalEnemyActionVisualBoundary(): void {
  const state = withSeed(112239, () => createRunningState());
  const gm = state.gms[0];
  const baseEnemy = state.enemyUnits[0];
  if (!gm || !baseEnemy) {
    throw new Error("[C3c] game-over boundary setup failed");
  }
  gm.hp = 1;
  gm.alive = true;
  gm.ct = 0;
  state.enemyUnits = [createConfiguredEnemy(state, 0, {
    unitId: "enemy-terminal-attacker",
    hp: 100,
    maxHp: 100,
    atk: 999,
    int: 0,
    mp: 0,
    mpMax: 0,
    ct: 1.1,
    spellIds: [],
  })];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const marker = result.events.find(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "enemy",
  );
  assert.ok(marker, "[C3c] lethal enemy activation must retain its native boundary");
  assert.equal(marker.visualBefore.gms[0]?.hp, 1);
  assert.equal(marker.visualBefore.gms[0]?.alive, true, "[C3c] GM remains alive before enemy RESULT");
  assert.equal(marker.visualAfter.gms[0]?.hp, 0);
  assert.equal(marker.visualAfter.gms[0]?.alive, false, "[C3c] GM death appears at enemy RESULT");
  assert.equal(result.state.phase, "result", "[C3c] engine may advance to game over immediately");
}

function testNativeActionPresentationBatchLifecycle(): void {
  const presentations = [
    { key: "scope:native:108", encounterId: 1, actorId: "enemy-c", actorSide: "enemy" as const, activationBatchId: 10, nativeBoundaryIndex: 108 },
    { key: "scope:native:100", encounterId: 1, actorId: "gm-a", actorSide: "ally" as const, activationBatchId: 10, nativeBoundaryIndex: 100 },
    { key: "scope:native:105", encounterId: 1, actorId: "enemy-b", actorSide: "enemy" as const, activationBatchId: 10, nativeBoundaryIndex: 105 },
    { key: "scope:native:109", encounterId: 1, actorId: "gm-next", actorSide: "ally" as const, activationBatchId: 11, nativeBoundaryIndex: 109 },
    { key: "scope:native:200", encounterId: 2, actorId: "gm-other-encounter", actorSide: "ally" as const, activationBatchId: 10, nativeBoundaryIndex: 200 },
  ];
  const batches = groupPresentationBatches("scope", presentations);
  assert.equal(batches.length, 3, "[C4] presentation candidates should group by encounter and activation batch id");
  assert.deepEqual(
    batches[0]?.presentations.map((presentation) => presentation.actorId),
    ["gm-a", "enemy-b", "enemy-c"],
    "[C4] actions inside one batch should retain native boundary event order",
  );

  const latches = createBatchVisualLatches(batches[0]?.presentations ?? []);
  assert.deepEqual(
    latches.map((latch) => [latch.actorId, latch.displayCt]),
    [["gm-a", 1], ["enemy-b", 1], ["enemy-c", 1]],
    "[C4] a batch should atomically latch every arrived actor at the Action Line",
  );
  const afterA = setLatchDisplayCt(latches, "gm-a", 0);
  assert.deepEqual(afterA.map((latch) => latch.displayCt), [0, 1, 1], "[C4] only the completed actor should reset");
  const afterB = setLatchDisplayCt(afterA, "enemy-b", 0);
  assert.deepEqual(afterB.map((latch) => latch.displayCt), [0, 0, 1], "[C4] waiting actors should remain held at the line");
  const afterC = setLatchDisplayCt(afterB, "enemy-c", 0);
  assert.deepEqual(afterC.map((latch) => latch.displayCt), [0, 0, 0], "[C4] the last reset should leave every batch member at rear");
}

function testSubBattleEnemyUnitIdentity(): void {
  const battle1 = generateEnemiesForWave(1, {
    subBattleIndex: 0,
    battlesThisWave: 3,
    isBossWave: false,
    waveBudgetMultiplier: 1,
  });
  const battle2 = generateEnemiesForWave(1, {
    subBattleIndex: 1,
    battlesThisWave: 3,
    isBossWave: false,
    waveBudgetMultiplier: 1,
  });

  assert.ok(battle1.length > 0 && battle2.length > 0, "[D] sub-battle enemy identity setup failed: no enemies generated");
  const ids1 = new Set(battle1.map((enemy) => enemy.unitId));
  const ids2 = new Set(battle2.map((enemy) => enemy.unitId));
  assert.equal(ids1.size, battle1.length, "[D] duplicate unitId found inside sub-battle 1");
  assert.equal(ids2.size, battle2.length, "[D] duplicate unitId found inside sub-battle 2");
  for (const id of ids1) {
    assert.ok(!ids2.has(id), `[D] unitId reused across sub-battles: ${id}`);
  }
}

function testCampaignModeWaveStructure(): void {
  assert.equal(getBattlesPerWave(1, "campaign"), 3, "[BY] campaign wave 1 should have 3 sub-battles");
  assert.equal(getBattlesPerWave(10, "campaign"), 1, "[BY] campaign wave 10 should be a single elite battle");
  assert.equal(getBattlesPerWave(20, "campaign"), 1, "[BY] campaign wave 20 should be a single boss battle");
  assert.equal(isEliteWave(10, "campaign"), true, "[BY] campaign wave 10 should be elite");
  assert.equal(isBossWave(20, "campaign"), true, "[BY] campaign wave 20 should be boss");
  assert.equal(shouldClearRunAtWave("campaign", 19), false, "[BY] campaign should not clear at wave 19");
  assert.equal(shouldClearRunAtWave("campaign", 20), true, "[BY] campaign should clear at wave 20");
  assert.equal(getBattlesPerWave(5, "endless"), 1, "[BY] endless wave 5 should be a single special battle");
  assert.equal(isEliteWave(5, "endless"), true, "[BY] endless wave 5 should be elite");
  assert.equal(isBossWave(10, "endless"), true, "[BY] endless wave 10 should be boss");
}

function testCampaignEncounterBudgetsAndPackages(): void {
  const wave1Battle1 = getEncounterBudget({
    wave: 1,
    subBattleIndex: 0,
    isBossWave: false,
    runMode: "campaign",
    battleTier: "normal",
    battlesThisWave: 3,
  });
  const wave1Battle2 = getEncounterBudget({
    wave: 1,
    subBattleIndex: 1,
    isBossWave: false,
    runMode: "campaign",
    battleTier: "normal",
    battlesThisWave: 3,
  });
  const wave1Battle3 = getEncounterBudget({
    wave: 1,
    subBattleIndex: 2,
    isBossWave: false,
    runMode: "campaign",
    battleTier: "normal",
    battlesThisWave: 3,
  });
  assert.equal(wave1Battle1.waveBudget, 180, "[BZ] campaign wave 1 total budget should be 180");
  assert.equal(wave1Battle1.subBattleBudget, 51, "[BZ] campaign wave 1 battle 1 should receive 28% of the budget");
  assert.equal(wave1Battle2.subBattleBudget, 59, "[BZ] campaign wave 1 battle 2 should receive 33% of the budget");
  assert.equal(wave1Battle3.subBattleBudget, 70, "[BZ] campaign wave 1 battle 3 should receive 39% of the budget");
  assert.equal(
    getEncounterBudget({ wave: 10, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "elite" }).waveBudget,
    270,
    "[BZ] campaign wave 10 elite budget should be fixed at 270",
  );
  assert.equal(
    getEncounterBudget({ wave: 20, subBattleIndex: 0, isBossWave: true, runMode: "campaign", battleTier: "boss" }).waveBudget,
    400,
    "[BZ] campaign wave 20 boss budget should be fixed at 400",
  );
  assert.equal(
    getEncounterBudget({ wave: 11, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    264,
    "[BZ] campaign wave 11 budget should be 264",
  );
  assert.equal(
    getEncounterBudget({ wave: 12, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    277,
    "[BZ] campaign wave 12 budget should be 277",
  );
  assert.equal(
    getEncounterBudget({ wave: 13, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    290,
    "[BZ] campaign wave 13 budget should be 290",
  );
  assert.equal(
    getEncounterBudget({ wave: 14, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    303,
    "[BZ] campaign wave 14 budget should be 303",
  );
  assert.equal(
    getEncounterBudget({ wave: 15, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    316,
    "[BZ] campaign wave 15 budget should be 316",
  );
  assert.equal(
    getEncounterBudget({ wave: 16, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    327,
    "[BZ] campaign wave 16 budget should be 327",
  );
  assert.equal(
    getEncounterBudget({ wave: 17, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    338,
    "[BZ] campaign wave 17 budget should be 338",
  );
  assert.equal(
    getEncounterBudget({ wave: 18, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    349,
    "[BZ] campaign wave 18 budget should be 349",
  );
  assert.equal(
    getEncounterBudget({ wave: 19, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).waveBudget,
    360,
    "[BZ] campaign wave 19 budget should be 360",
  );
  assert.equal(
    getEncounterBudget({ wave: 13, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).enemyCount,
    5,
    "[BZ] campaign wave 13 should keep 5 enemies",
  );
  assert.equal(
    getEncounterBudget({ wave: 19, subBattleIndex: 0, isBossWave: false, runMode: "campaign", battleTier: "normal" }).enemyCount,
    5,
    "[BZ] campaign wave 19 should keep 5 enemies",
  );

  const eliteEnemies = generateEnemiesForWave(10, {
    runMode: "campaign",
    battleTier: "elite",
    subBattleIndex: 0,
    battlesThisWave: 1,
  });
  assert.deepEqual(
    eliteEnemies.map((enemy) => enemy.enemyId),
    [
      CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
      CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID,
      CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID,
    ],
    "[BZ] campaign wave 10 should generate the fixed elite package",
  );
  assert.deepEqual(
    eliteEnemies.map((enemy) => enemy.maxHp),
    [121, 81, 68],
    "[BZ] campaign wave 10 elite package should use the 45/30/25 HP split",
  );

  const bossEnemies = generateEnemiesForWave(20, {
    runMode: "campaign",
    battleTier: "boss",
    isBossWave: true,
    subBattleIndex: 0,
    battlesThisWave: 1,
  });
  assert.deepEqual(
    bossEnemies.map((enemy) => enemy.enemyId),
    [
      CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
      CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
      CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
    ],
    "[BZ] campaign wave 20 should generate the fixed boss package",
  );
  assert.deepEqual(
    bossEnemies.map((enemy) => enemy.maxHp),
    [192, 108, 100],
    "[BZ] campaign wave 20 boss package should use the 48/27/25 HP split",
  );
}

function testCampaignNormalEnemyUnlocksAndGrowthProfiles(): void {
  assert.equal(
    getNormalEnemyCourseForRunMode("campaign"),
    "beginner",
    "[BZ3] campaign should currently default to the beginner normal-enemy course",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(1, "beginner", "campaign"),
    ["tank", "striker", "scout"],
    "[BZ3] beginner wave 1-4 should unlock tank/striker/scout",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(7, "beginner", "campaign"),
    ["tank", "striker", "scout", "caster"],
    "[BZ3] beginner wave 5-9 should add caster only",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(12, "beginner", "campaign"),
    ["tank", "striker", "scout", "caster", "healer"],
    "[BZ3] beginner wave 11-14 should add healer but keep buffer/debuffer out of regular waves",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(12, "intermediate", "campaign"),
    ["tank", "striker", "scout", "healer", "buffer", "caster"],
    "[BZ3] intermediate wave 11-14 should unlock six regular archetypes",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(18, "beginner", "campaign"),
    ["tank", "striker", "scout", "caster", "healer"],
    "[BZ3] beginner late regular waves should still exclude buffer and debuffer",
  );
  assert.deepEqual(
    getUnlockedNormalEnemyArchetypes(1, "advanced", "campaign"),
    ["tank", "striker", "scout", "caster", "healer", "buffer", "debuffer"],
    "[BZ3] advanced regular waves should allow all seven archetypes from wave 1",
  );

  const beginnerTank = getNormalEnemyProfile("tank", 12, "beginner", "campaign");
  const intermediateTank = getNormalEnemyProfile("tank", 12, "intermediate", "campaign");
  const advancedTank = getNormalEnemyProfile("tank", 12, "advanced", "campaign");
  const mogu = GM_DEFS.physical_tank_mogu;
  assert.equal(beginnerTank.def, Math.floor(mogu.def * 1.0), "[BZ3] beginner tank should use x1.0 non-HP baseline");
  assert.equal(intermediateTank.def, Math.floor(mogu.def * 1.1), "[BZ3] intermediate tank should use the wave-11-14 x1.10 non-HP baseline");
  assert.equal(advancedTank.def, Math.floor(mogu.def * 1.18), "[BZ3] advanced tank should use the wave-11-14 x1.18 non-HP baseline");
  assert.equal(beginnerTank.mp, Math.floor(mogu.mp * 1.0), "[BZ3] beginner tank should keep MP at the flat beginner baseline");
  assert.equal(intermediateTank.mp, Math.floor(mogu.mp * 1.1), "[BZ3] intermediate tank should keep MP at the wave-11-14 baseline only");
  assert.equal(advancedTank.mp, Math.floor(mogu.mp * 1.18), "[BZ3] advanced tank should keep MP at the wave-11-14 advanced baseline only");

  const beginnerScout = getNormalEnemyProfile("scout", 12, "beginner", "campaign");
  const intermediateScout = getNormalEnemyProfile("scout", 12, "intermediate", "campaign");
  const advancedScout = getNormalEnemyProfile("scout", 12, "advanced", "campaign");
  const tobo = GM_DEFS.physical_scout_tobo;
  assert.equal(beginnerScout.spd, Number((tobo.spd * 1.0).toFixed(2)), "[BZ3] beginner scout should keep x1.00 SPD baseline");
  assert.equal(intermediateScout.spd, Number((tobo.spd * 1.0).toFixed(2)), "[BZ3] intermediate scout should use the current flat SPD baseline");
  assert.equal(advancedScout.spd, Number((tobo.spd * 1.06).toFixed(2)), "[BZ3] advanced scout should use the wave-11-14 x1.06 SPD baseline");
  assert.equal(advancedScout.int, Math.floor(tobo.int * 1.18), "[BZ3] advanced scout should keep INT at the wave-11-14 advanced baseline only");

  const beginnerWave12 = withSeed(261201, () =>
    generateEnemiesForWave(12, {
      runMode: "campaign",
      battleTier: "normal",
      subBattleIndex: 0,
      battlesThisWave: 3,
      normalEnemyCourse: "beginner",
    }),
  );
  const advancedWave12 = withSeed(261201, () =>
    generateEnemiesForWave(12, {
      runMode: "campaign",
      battleTier: "normal",
      subBattleIndex: 0,
      battlesThisWave: 3,
      normalEnemyCourse: "advanced",
    }),
  );
  const expectedBudget = getEncounterBudget({
    wave: 12,
    subBattleIndex: 0,
    isBossWave: false,
    runMode: "campaign",
    battleTier: "normal",
    battlesThisWave: 3,
  }).subBattleBudget;
  assert.equal(
    beginnerWave12.reduce((sum, enemy) => sum + enemy.maxHp, 0),
    expectedBudget,
    "[BZ3] normal enemy HP should still be fully allocated from the campaign battle budget",
  );
  assert.equal(
    advancedWave12.reduce((sum, enemy) => sum + enemy.maxHp, 0),
    expectedBudget,
    "[BZ3] combat-profile growth should not change the normal-wave HP budget",
  );
}

function testCampaignNormalEnemyVarietyAndDuplication(): void {
  const beginnerSeen = new Set<string>();
  for (let seed = 0; seed < 180; seed += 1) {
    const archetypes = withSeed(261500 + seed, () => pickNormalEnemyArchetypesForBattle(18, 5, "beginner", "campaign"));
    archetypes.forEach((archetypeId) => beginnerSeen.add(archetypeId));
    assert.equal(archetypes.includes("buffer"), false, "[BZ4] beginner regular waves should not surface buffer enemies");
    assert.equal(archetypes.includes("debuffer"), false, "[BZ4] beginner regular waves should not surface debuffer enemies");
  }
  assert.deepEqual(
    [...beginnerSeen].sort(),
    ["caster", "healer", "scout", "striker", "tank"],
    "[BZ4] beginner regular waves should stay within the 5-archetype roster",
  );

  const seen = new Set<string>();
  for (let seed = 0; seed < 240; seed += 1) {
    const archetypes = withSeed(262000 + seed, () => pickNormalEnemyArchetypesForBattle(1, 5, "advanced", "campaign"));
    const counts = archetypes.reduce(
      (acc, archetypeId) => {
        acc[archetypeId] = (acc[archetypeId] ?? 0) + 1;
        seen.add(archetypeId);
        return acc;
      },
      {} as Record<string, number>,
    );
    assert.ok((counts.healer ?? 0) <= 2, "[BZ4] healer should never appear three times in one regular battle");
    assert.ok((counts.striker ?? 0) <= 2, "[BZ4] striker should never appear three times in one regular battle");
    assert.ok((counts.caster ?? 0) <= 2, "[BZ4] caster should never appear three times in one regular battle");
  }
  assert.deepEqual(
    [...seen].sort(),
    ["buffer", "caster", "debuffer", "healer", "scout", "striker", "tank"],
    "[BZ4] advanced regular waves should be able to surface all seven archetypes from wave 1 over repeated samples",
  );

  const regularEnemies = withSeed(262401, () =>
    generateEnemiesForWave(18, {
      runMode: "campaign",
      battleTier: "normal",
      subBattleIndex: 1,
      battlesThisWave: 3,
      normalEnemyCourse: "intermediate",
    }),
  );
  assert.ok(
    regularEnemies.every((enemy) => enemy.enemyId.startsWith("enemy_")),
    "[BZ4] campaign regular waves should now use GM-based enemy archetype ids",
  );
}

function testStartRunStoresSelectedNormalEnemyCourse(): void {
  const started = step(createInitialState(), {
    type: "START_RUN",
    leaderId: "wayfinder",
    runMode: "campaign",
    normalEnemyCourse: "advanced",
  }).state;
  assert.equal(started.normalEnemyCourse, "advanced", "[BZ7] START_RUN should store the selected normal-enemy course");

  const running = advanceCampToRun(started);
  assert.equal(running.phase, "run", "[BZ7] selected course should persist through the initial camp into the first run battle");
  assert.equal(running.normalEnemyCourse, "advanced", "[BZ7] initial battle state should keep the selected normal-enemy course");
}

function testCampaignNormalEnemyRoleAwareLoadouts(): void {
  const strikerState = withSeed(262501, () => createRunningState("wayfinder"));
  setParty(strikerState, ["physical_tank_mogu", "mystic_healer_luma"]);
  strikerState.battleStatus = "running";
  strikerState.wave = 12;
  strikerState.gms.forEach((gm) => {
    gm.ct = 0;
  });
  strikerState.enemyUnits = [
    createConfiguredEnemy(strikerState, 0, {
      unitId: "enemy-role-striker",
      enemyId: "enemy_striker",
      name: "Enemy Striker",
      hp: 140,
      atk: 18,
      int: 40,
      mp: 20,
      mpMax: 20,
      ct: 1.1,
      spd: 1.2,
      spellIds: [],
      normalEnemyArchetypeId: "striker",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { single: 100 },
      },
    }),
  ];
  const strikerResult = withFixedRandom(0.9, () => step(strikerState, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    strikerResult.events.some((event) => event.type === "DAMAGE" && event.sourceKind === "enemy" && event.sourceId === "enemy-role-striker"),
    "[BZ5] striker loadout should still resolve a single-target attack",
  );
  assert.ok(
    !strikerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-striker" &&
        (event.spellId === "EnemyAoE" || event.spellId === "EnemyDebuff"),
    ),
    "[BZ5] striker loadout should not drift into generic AoE or generic debuff",
  );

  const tankState = withSeed(262502, () => createRunningState("wayfinder"));
  setParty(tankState, ["physical_striker_garo", "mystic_healer_luma"]);
  tankState.battleStatus = "running";
  tankState.wave = 12;
  tankState.gms.forEach((gm) => {
    gm.ct = 0;
  });
  tankState.enemyUnits = [
    createConfiguredEnemy(tankState, 0, {
      unitId: "enemy-role-tank",
      enemyId: "enemy_tank",
      name: "Enemy Tank",
      hp: 180,
      atk: 14,
      int: 12,
      mp: 10,
      mpMax: 10,
      ct: 1.1,
      spd: 0.9,
      spellIds: [],
      normalEnemyArchetypeId: "tank",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: true,
        allowHeal: false,
        preferredFamilyWeights: { single: 35, defensive: 65 },
      },
    }),
  ];
  const tank = tankState.enemyUnits[0]!;
  assert.deepEqual(
    resolveEnemyActionFamilyWeights(tank, 2),
    { single: 35, defensive: 65 },
    "[BZ5] a Tank with a living ally must retain its defensive-first family weights",
  );
  assert.deepEqual(
    resolveEnemyActionFamilyWeights(tank, 1),
    LONE_ENEMY_TANK_ACTION_WEIGHTS,
    "[BZ5] a lone Tank must become offense-first without removing defense",
  );
  assert.ok(LONE_ENEMY_TANK_ACTION_WEIGHTS.defensive > 0, "[BZ5] a lone Tank must retain a defensive action chance");
  const bossTankFixture = { ...tank, enemyId: "boss-tank-fixture", normalEnemyArchetypeId: "tank" as const };
  assert.deepEqual(
    resolveEnemyActionFamilyWeights(bossTankFixture, 1),
    LONE_ENEMY_TANK_ACTION_WEIGHTS,
    "[BZ5] Boss and Normal Tanks must share typed archetype detection rather than enemy-id matching",
  );
  assert.deepEqual(
    resolveEnemyActionFamilyWeights({ ...tank, normalEnemyArchetypeId: "striker" }, 1),
    { single: 35, defensive: 65 },
    "[BZ5] non-Tank family weights must remain unchanged even when that Enemy is last",
  );
  const tankResult = withFixedRandom(0.95, () => step(tankState, { type: "RUN_TICK", dt: 0 }));
  const nextTank = tankResult.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-role-tank");
  assert.ok(nextTank?.guardUntilAct, "[BZ5] tank loadout should resolve a defensive act instead of behaving like a pure attacker");
  assert.ok(
    tankResult.events.some(
      (event) => event.type === "GUARD_APPLIED" && event.sourceId === "enemy-role-tank" && event.targetId === "enemy-role-tank",
    ),
    "[BZ5] generic enemy defense should emit typed Guard observability",
  );
  assert.ok(
    tankResult.events.some(
      (event) => event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === "enemy-role-tank" && event.actionKind === "guard" && event.targetIds.includes("enemy-role-tank"),
    ),
    "[BZ5] generic enemy defense marker should carry defense/self presentation metadata",
  );
  assert.ok(
    !tankResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-tank" &&
        event.spellId === "EnemyDebuff",
    ),
    "[BZ5] tank loadout should not use the generic debuff action",
  );
  const loneTankAttackResult = withFixedRandom(0.5, () => step(tankState, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    loneTankAttackResult.events.some(
      (event) => event.type === "DAMAGE" && event.sourceKind === "enemy" && event.sourceId === "enemy-role-tank",
    ),
    "[BZ5] a lone Tank must be able to select its offense-first single attack",
  );
}

function testCampaignNormalEnemySupportLoadouts(): void {
  const healerState = withSeed(262503, () => createRunningState("wayfinder"));
  setParty(healerState, ["physical_striker_garo", "mystic_healer_luma"]);
  healerState.battleStatus = "running";
  healerState.wave = 12;
  healerState.gms.forEach((gm) => {
    gm.ct = 0;
  });
  healerState.enemyUnits = [
    createConfiguredEnemy(healerState, 0, {
      unitId: "enemy-role-healer",
      enemyId: "enemy_healer",
      name: "Enemy Healer",
      hp: 120,
      atk: 10,
      int: 15,
      mp: 20,
      mpMax: 20,
      ct: 1.1,
      spd: 1.0,
      spellIds: ["Cure", "Restore", "Cleanse", "Sanctuary"],
      normalEnemyArchetypeId: "healer",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: true,
        preferredFamilyWeights: { heal: 70, single: 30 },
      },
    }),
    createConfiguredEnemy(healerState, 1, {
      unitId: "enemy-role-heal-target",
      enemyId: "enemy_striker",
      name: "Enemy Bruiser",
      hp: 24,
      maxHp: 120,
      atk: 16,
      int: 8,
      mp: 0,
      mpMax: 0,
      ct: 0.2,
      spd: 0.8,
      spellIds: [],
      normalEnemyArchetypeId: "striker",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { single: 100 },
      },
    }),
  ];
  const healerResult = withFixedRandom(0.95, () => step(healerState, { type: "RUN_TICK", dt: 0 }));
  const healedEnemy = healerResult.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-role-heal-target");
  assert.ok(
    healerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-healer" &&
        (event.spellId === "Cure" || event.spellId === "Restore"),
    ),
    "[BZ6] healer loadout should spend injured turns on healing instead of generic damage",
  );
  assert.ok((healedEnemy?.hp ?? 0) > 24, "[BZ6] healer loadout should restore ally HP");
  assert.ok(
    !healerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-healer" &&
        (event.spellId === "EnemyAoE" || event.spellId === "EnemyDebuff"),
    ),
    "[BZ6] healer loadout should not drift into generic AoE or generic debuff",
  );

  const bufferState = withSeed(262504, () => createRunningState("wayfinder"));
  setParty(bufferState, ["physical_striker_garo", "mystic_healer_luma"]);
  bufferState.battleStatus = "running";
  bufferState.wave = 12;
  bufferState.gms.forEach((gm) => {
    gm.ct = 0;
  });
  bufferState.enemyUnits = [
    createConfiguredEnemy(bufferState, 0, {
      unitId: "enemy-role-buffer",
      enemyId: "enemy_buffer",
      name: "Enemy Buffer",
      hp: 110,
      atk: 11,
      int: 12,
      mp: 20,
      mpMax: 20,
      ct: 1.1,
      spd: 1.0,
      spellIds: ["Haste", "Might", "Ward"],
      normalEnemyArchetypeId: "buffer",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: true,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { buff: 70, single: 30 },
      },
    }),
    createConfiguredEnemy(bufferState, 1, {
      unitId: "enemy-role-buffer-target",
      enemyId: "enemy_striker",
      name: "Enemy Ally",
      hp: 130,
      atk: 18,
      int: 9,
      mp: 0,
      mpMax: 0,
      ct: 0.3,
      spd: 1.1,
      spellIds: [],
      normalEnemyArchetypeId: "striker",
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { single: 100 },
      },
    }),
  ];
  const bufferResult = withFixedRandom(0.95, () => step(bufferState, { type: "RUN_TICK", dt: 0 }));
  const buffedEnemy = bufferResult.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-role-buffer-target");
  assert.ok(
    bufferResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-buffer" &&
        event.spellId === "Might",
    ),
    "[BZ6] buffer loadout should spend turns on buff support when a buff target exists",
  );
  assert.equal(buffedEnemy?.stages.atk ?? 0, 1, "[BZ6] buffer loadout should buff an ally rather than drifting into generic damage");
  assert.ok(
    !bufferResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === "enemy-role-buffer" &&
        (event.spellId === "EnemyAoE" || event.spellId === "EnemyDebuff"),
    ),
    "[BZ6] buffer loadout should not drift into generic AoE or generic debuff",
  );
}

function testCampaignEconomyTables(): void {
  const campaignState = createInitialState();
  campaignState.runMode = "campaign";

  campaignState.wave = 1;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 28, "[CA] campaign wave 1 base gold should be 28");
  campaignState.wave = 4;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 37, "[CA] campaign wave 4 base gold should be 37");
  campaignState.wave = 5;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 45, "[CA] campaign wave 5 base gold should be 45");
  campaignState.wave = 9;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 57, "[CA] campaign wave 9 base gold should be 57");
  campaignState.wave = 10;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 68, "[CA] campaign wave 10 base gold should be 68");
  campaignState.wave = 20;
  assert.equal(calcWaveClearGold(campaignState).baseGold, 140, "[CA] campaign wave 20 clear gold should be 140");
  campaignState.wave = 4;
  campaignState.leaderPassives = [{ type: "GOLD_MULTIPLIER", value: 0.25 }];
  campaignState.waveCardGoldMultAdd = 0.2;
  const boostedCampaignGold = calcWaveClearGold(campaignState);
  assert.equal(boostedCampaignGold.baseGold, 37, "[CA] campaign reward overlay should keep the boosted base gold");
  assert.equal(boostedCampaignGold.goldPerkBonus, 9, "[CA] campaign reward overlay should still expose perk-applied gold separately");
  assert.equal(boostedCampaignGold.goldCardBonus, 9, "[CA] campaign reward overlay should still expose card-applied gold separately");
  assert.equal(
    boostedCampaignGold.baseGold + boostedCampaignGold.goldPerkBonus + boostedCampaignGold.goldCardBonus,
    boostedCampaignGold.gold,
    "[CA] campaign reward overlay should keep base + perk + cards = total",
  );

  assert.deepEqual(
    getShopOfferRarityTable(1, 0),
    [
      { key: "C", pct: 80 },
      { key: "R", pct: 18 },
      { key: "SR", pct: 2 },
    ],
    "[CA] early normal shop slots should use the 80/18/2 table",
  );
  assert.deepEqual(
    getShopOfferRarityTable(10, 5),
    [
      { key: "R", pct: 65 },
      { key: "SR", pct: 35 },
    ],
    "[CA] premium slot should use the mid-band 65/35 table at wave 10",
  );
  assert.equal(
    getShopOfferRarityTable(15, 5).some((row) => row.key === "C"),
    false,
    "[CA] premium slot should never include common rarity",
  );
  assert.equal(getShopBaseCardPrice("C", "campaign"), 12, "[CA] campaign common cards should cost 12G");
  assert.equal(getShopBaseCardPrice("R", "campaign"), 24, "[CA] campaign rare cards should cost 24G");
  assert.equal(getShopBaseCardPrice("SR", "campaign"), 42, "[CA] campaign SR cards should cost 42G");
  assert.equal(getCaravanCapUpgradePrice(0, "campaign"), 30, "[CA] campaign CAP upgrade lv1 should cost 30G");
  assert.equal(getCaravanCapUpgradePrice(1, "campaign"), 55, "[CA] campaign CAP upgrade lv2 should cost 55G");
  assert.equal(getCaravanCapUpgradePrice(2, "campaign"), 85, "[CA] campaign CAP upgrade lv3 should cost 85G");
  assert.equal(getCaravanCapUpgradePrice(3, "campaign"), 120, "[CA] campaign CAP upgrade lv4 should cost 120G");
  assert.equal(getCaravanCapUpgradePrice(4, "campaign"), 160, "[CA] campaign CAP upgrade lv5 should cost 160G");
  assert.equal(getCaravanCapUpgradePrice(5, "campaign"), 205, "[CA] campaign CAP upgrade lv6 should cost 205G");
  assert.equal(getCaravanCapUpgradePrice(6, "campaign"), 255, "[CA] campaign CAP upgrade lv7 should cost 255G");
  assert.equal(getCaravanCapUpgradePrice(7, "campaign"), 310, "[CA] campaign CAP upgrade lv8 should cost 310G");
  assert.equal(getShopSlotUpgradePrice(0, "campaign"), 45, "[CA] campaign slot upgrade lv1 should cost 45G");
  assert.equal(getShopSlotUpgradePrice(1, "campaign"), 80, "[CA] campaign slot upgrade lv2 should cost 80G");
  assert.equal(
    getShopFreeFirstRerollUpgradePrice(0, "campaign"),
    25,
    "[CA] campaign free-first reroll upgrade should cost 25G",
  );
  assert.equal(
    getShopRerollCostUpgradePrice(0, "campaign"),
    30,
    "[CA] campaign reroll discount lv1 should cost 30G",
  );
  assert.equal(
    getShopRerollCostUpgradePrice(1, "campaign"),
    55,
    "[CA] campaign reroll discount lv2 should cost 55G",
  );
  assert.equal(
    getShopRerollCostUpgradePrice(2, "campaign"),
    85,
    "[CA] campaign reroll discount lv3 should cost 85G",
  );
  assert.equal(getShopHealUpgradePrice(0, "campaign"), 18, "[CA] campaign heal upgrade lv1 should cost 18G");
  assert.equal(getShopHealUpgradePrice(1, "campaign"), 32, "[CA] campaign heal upgrade lv2 should cost 32G");
  assert.equal(getShopHealUpgradePrice(2, "campaign"), 48, "[CA] campaign heal upgrade lv3 should cost 48G");
  assert.equal(getShopRerollCost(0, "campaign"), 4, "[CA] campaign first paid reroll should cost 4G");
  assert.equal(getShopRerollCost(1, "campaign"), 7, "[CA] campaign second paid reroll should cost 7G");
  assert.equal(getShopRerollCost(2, "campaign"), 11, "[CA] campaign third paid reroll should cost 11G");
  assert.equal(getShopRerollCost(3, "campaign"), 16, "[CA] campaign fourth paid reroll should cost 16G");
  assert.equal(getShopRerollCost(4, "campaign"), 22, "[CA] campaign fifth paid reroll should cost 22G");
}

function testCampaignDismissRefunds(): void {
  const started = step(createInitialState(), {
    type: "START_RUN",
    leaderId: "wayfinder",
    runMode: "campaign",
  }).state;
  assert.equal(started.phase, "camp", "[CA8] starter setup should reach camp");
  const starterCardId = started.carriages[0]?.slots[0];
  assert.ok(starterCardId, "[CA8] campaign starter deck should begin with an equipped starter card");
  const invalidDismiss = step(started, { type: "CAMP_DISMISS_CARRIAGE_CARD", gmIndex: 0, slotIndex: 0 });
  assert.equal(invalidDismiss.state.gold, started.gold, "[CA8] equipped carriage dismiss should not change gold");
  assert.equal(
    invalidDismiss.state.carriages[0]?.slots[0] ?? null,
    starterCardId ?? null,
    "[CA8] equipped carriage dismiss should leave the starter card equipped",
  );

  const movedStarter = step(started, {
    type: "MANAGE_MOVE_CARD",
    from: { type: "carriage", gmIndex: 0, slotIndex: 0 },
    to: { type: "inventory" },
  }).state;
  const movedStarterCard = starterCardId ? movedStarter.inventory.find((card) => card.id === starterCardId) ?? null : null;
  assert.ok(movedStarterCard, "[CA8] moved starter card should stay in inventory");
  const expectedRefund = movedStarterCard ? getCardDismissRefundGold(movedStarterCard.rarity, "campaign") : 0;
  const beforeDismissGold = movedStarter.gold;
  const dismissedStarter = step(movedStarter, { type: "CAMP_DISMISS_CARD", cardInstanceId: starterCardId! });
  assert.equal(
    dismissedStarter.state.gold,
    beforeDismissGold + expectedRefund,
    "[CA8] unequipped starter card dismiss should refund 50% of standard purchase price",
  );
  assert.equal(
    dismissedStarter.state.inventory.some((card) => card.id === starterCardId),
    false,
    "[CA8] dismissed starter card should be removed from inventory",
  );
  assert.ok(
    dismissedStarter.events.some(
      (event) => event.type === "LOG" && event.message.includes(`+${expectedRefund}G`),
    ),
    "[CA8] dismiss log should surface the refund amount",
  );

  const endlessState = createInitialState();
  endlessState.phase = "camp";
  endlessState.runMode = "endless";
  endlessState.gold = 40;
  const endlessCard = addCardToInventory(endlessState, "warrior_rank1");
  const endlessDismiss = step(endlessState, { type: "CAMP_DISMISS_CARD", cardInstanceId: endlessCard.id });
  assert.equal(endlessDismiss.state.gold, 40, "[CA8] non-campaign dismiss should not add refund gold");
}

function createCampaignSpecialState(options: {
  seed: number;
  leaderId?: "wayfinder" | "quartermaster" | "coin_savant";
  course: "beginner" | "intermediate" | "advanced";
  wave: 10 | 20;
  partyBaseIds: string[];
}): EngineState {
  const state = withSeed(options.seed, () => createRunningState(options.leaderId ?? "wayfinder"));
  setParty(state, options.partyBaseIds);
  state.normalEnemyCourse = options.course;
  state.wave = options.wave;
  state.battleTier = options.wave === 10 ? "elite" : "boss";
  state.isBossWave = options.wave === 20;
  state.battlesThisWave = 1;
  state.enemyUnits = generateEnemiesForWave(options.wave, {
    runMode: "campaign",
    battleTier: state.battleTier,
    isBossWave: state.isBossWave,
    subBattleIndex: 0,
    battlesThisWave: 1,
  });
  state.battleStatus = "running";
  return state;
}

function testCampaignSpecialEnemyActions(): void {
  const eliteTankState = createCampaignSpecialState({
    seed: 801001,
    leaderId: "quartermaster",
    course: "intermediate",
    wave: 10,
    partyBaseIds: ["support_tank_toma", "trick_debuffer_noro"],
  });
  const eliteCaptain = eliteTankState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID);
  if (!eliteCaptain) {
    throw new Error("[CB] elite tank setup failed: missing bulwark captain");
  }
  eliteCaptain.stages.def = 1;
  eliteCaptain.stageTimers.def = 1;
  eliteCaptain.ct = 1.1;
  const eliteTankResult = step(eliteTankState, { type: "RUN_TICK", dt: 0 });
  const refreshedCaptain = eliteTankResult.state.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  );
  assert.ok((refreshedCaptain?.stages.def ?? 0) >= 1, "[CB] intermediate wave 10 tank should refresh Aegis when 1T remains");
  assert.ok(
    eliteTankResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === eliteCaptain.unitId &&
        event.spellId === "Aegis",
    ),
    "[CB] intermediate wave 10 tank should preserve the current Aegis lane",
  );

  const eliteStrikerState = createCampaignSpecialState({
    seed: 801002,
    leaderId: "quartermaster",
    course: "intermediate",
    wave: 10,
    partyBaseIds: ["support_tank_toma", "trick_debuffer_noro"],
  });
  const eliteStriker = eliteStrikerState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID);
  if (!eliteStriker) {
    throw new Error("[CB] elite striker setup failed: missing breaker striker");
  }
  eliteStriker.ct = 1.1;
  const eliteStrikerResult = step(eliteStrikerState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    eliteStrikerResult.events.some(
      (event) =>
        event.type === "DAMAGE" &&
        event.sourceKind === "enemy" &&
        event.sourceId === eliteStriker.unitId &&
        event.targetKind === "gm",
    ),
    "[CB] wave 10 striker should spend turns on direct single-target damage",
  );
  assert.ok(
    !eliteStrikerResult.events.some(
      (event) =>
        event.type === "STAGE_CHANGED" &&
        event.sourceKind === "enemy" &&
        event.sourceId === eliteStriker.unitId &&
        event.targetKind === "gm" &&
        event.delta < 0,
    ),
    "[CB] wave 10 striker should not drift into debuff behavior",
  );

  const eliteHealerState = createCampaignSpecialState({
    seed: 801003,
    leaderId: "quartermaster",
    course: "intermediate",
    wave: 10,
    partyBaseIds: ["support_tank_toma", "trick_debuffer_noro"],
  });
  const eliteCaptainForHeal = eliteHealerState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  );
  const eliteHealer = eliteHealerState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID);
  if (!eliteCaptainForHeal || !eliteHealer) {
    throw new Error("[CB] elite healer setup failed: missing tank or healer");
  }
  eliteCaptainForHeal.hp = Math.max(1, Math.floor(eliteCaptainForHeal.maxHp * 0.6));
  eliteHealer.ct = 1.1;
  const eliteHealerResult = step(eliteHealerState, { type: "RUN_TICK", dt: 0 });
  const healedCaptain = eliteHealerResult.state.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  );
  assert.ok(
    (healedCaptain?.hp ?? 0) > eliteCaptainForHeal.hp,
    "[CB] wave 10 healer should restore an injured frontline ally",
  );
  assert.ok(
    eliteHealerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === eliteHealer.unitId &&
        event.spellId === "Cure",
    ),
    "[CB] intermediate wave 10 healer should keep the current Cure threshold",
  );

  const bossTankState = createCampaignSpecialState({
    seed: 801004,
    leaderId: "wayfinder",
    course: "intermediate",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const bossCore = bossTankState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID);
  if (!bossCore) {
    throw new Error("[CB] boss tank setup failed: missing bulwark core");
  }
  bossCore.hp = Math.floor(bossCore.maxHp * 0.3);
  bossCore.ct = 1.1;
  const bossTankResult = step(bossTankState, { type: "RUN_TICK", dt: 0 });
  const refreshedBossCore = bossTankResult.state.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  );
  assert.equal(bossTankResult.state.bossPhase, 1, "[CB] campaign wave 20 should not use old multi-phase boss transitions");
  assert.equal(
    bossTankResult.state.enemyUnits.filter((enemy) => enemy.alive && enemy.enemyId !== CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID)
      .length,
    2,
    "[CB] campaign wave 20 should keep both support roles alive instead of absorbing adds",
  );
  assert.equal(refreshedBossCore?.stages.def ?? 0, 1, "[CB] wave 20 tank should open with self defense");

  const bossStrikerState = createCampaignSpecialState({
    seed: 801005,
    leaderId: "wayfinder",
    course: "intermediate",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const garo = bossStrikerState.gms.find((gm) => gm.baseId === "physical_striker_garo");
  if (!garo) {
    throw new Error("[CB] boss striker setup failed: missing Garo");
  }
  const ruinStriker = bossStrikerState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID);
  if (!ruinStriker) {
    throw new Error("[CB] boss striker setup failed: missing ruin striker");
  }
  ruinStriker.ct = 1.1;
  const bossStrikerResult = step(bossStrikerState, { type: "RUN_TICK", dt: 0 });
  assert.equal(
    bossStrikerResult.state.gms.find((gm) => gm.id === garo.id)?.stages.atk,
    -1,
    "[CB] wave 20 striker should debuff the highest-ATK companion",
  );
  assert.ok(
    bossStrikerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === ruinStriker.unitId &&
        event.spellId === "Enfeeble",
    ),
    "[CB] intermediate wave 20 striker should preserve the current Enfeeble priority",
  );

  const bossHealerState = createCampaignSpecialState({
    seed: 801006,
    leaderId: "wayfinder",
    course: "intermediate",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const warHealer = bossHealerState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID);
  if (!warHealer) {
    throw new Error("[CB] boss healer setup failed: missing war healer");
  }
  warHealer.ct = 1.1;
  const bossHealerResult = step(bossHealerState, { type: "RUN_TICK", dt: 0 });
  const buffedRuinStriker = bossHealerResult.state.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
  );
  assert.equal(
    buffedRuinStriker?.stages.atk ?? 0,
    1,
    "[CB] wave 20 healer should buff the allied striker when the party is healthy",
  );
  assert.ok(
    bossHealerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === warHealer.unitId &&
        event.spellId === "Might",
    ),
    "[CB] intermediate wave 20 healer should preserve the current Might setup lane",
  );

  const beginnerHealerAttackState = createCampaignSpecialState({
    seed: 801007,
    leaderId: "wayfinder",
    course: "beginner",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const beginnerWarHealer = beginnerHealerAttackState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  );
  const beginnerRuinStriker = beginnerHealerAttackState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
  );
  const beginnerCore = beginnerHealerAttackState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  );
  if (!beginnerWarHealer || !beginnerRuinStriker || !beginnerCore) {
    throw new Error("[CB] beginner healer setup failed: missing special-wave trio");
  }
  beginnerCore.hp = Math.max(1, Math.floor(beginnerCore.maxHp * 0.55));
  beginnerRuinStriker.stages.atk = 1;
  beginnerRuinStriker.stageTimers.atk = 3;
  beginnerWarHealer.ct = 1.1;
  const beginnerHealerAttackResult = step(beginnerHealerAttackState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    !beginnerHealerAttackResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === beginnerWarHealer.unitId &&
        event.spellId === "Cure",
    ),
    "[CB] beginner wave 20 healer should not heal a merely 55% ally when self is safe",
  );

  const beginnerHealerSelfState = createCampaignSpecialState({
    seed: 801008,
    leaderId: "wayfinder",
    course: "beginner",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const beginnerSelfWarHealer = beginnerHealerSelfState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  );
  const beginnerSelfCore = beginnerHealerSelfState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  );
  if (!beginnerSelfWarHealer || !beginnerSelfCore) {
    throw new Error("[CB] beginner self-heal setup failed: missing healer/core");
  }
  beginnerSelfWarHealer.hp = Math.max(1, Math.floor(beginnerSelfWarHealer.maxHp * 0.5));
  beginnerSelfCore.hp = Math.max(1, Math.floor(beginnerSelfCore.maxHp * 0.2));
  beginnerSelfWarHealer.ct = 1.1;
  const beginnerHealerSelfResult = step(beginnerHealerSelfState, { type: "RUN_TICK", dt: 0 });
  const beginnerHealedSelf = beginnerHealerSelfResult.state.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  );
  assert.ok(
    (beginnerHealedSelf?.hp ?? 0) > beginnerSelfWarHealer.hp,
    "[CB] beginner wave 20 healer should prioritize self-heal when it is under 75%",
  );
  assert.ok(
    beginnerHealerSelfResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === beginnerSelfWarHealer.unitId &&
        event.spellId === "Cure" &&
        event.targetIds.includes(beginnerSelfWarHealer.unitId),
    ),
    "[CB] beginner wave 20 healer should resolve Cure onto self first",
  );

  const advancedFocusState = createCampaignSpecialState({
    seed: 801009,
    leaderId: "wayfinder",
    course: "advanced",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const advancedGaro = advancedFocusState.gms.find((gm) => gm.baseId === "physical_striker_garo");
  const advancedRuinStriker = advancedFocusState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID);
  const advancedCore = advancedFocusState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID);
  if (!advancedGaro || !advancedRuinStriker || !advancedCore) {
    throw new Error("[CB] advanced focus setup failed: missing striker/core/Garo");
  }
  advancedRuinStriker.ct = 1.1;
  const advancedStrikerResult = step(advancedFocusState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    advancedStrikerResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === advancedRuinStriker.unitId &&
        event.spellId === "Enfeeble",
    ),
    "[CB] advanced wave 20 striker should apply Enfeeble before raw damage",
  );
  assert.ok(
    !advancedStrikerResult.events.some(
      (event) => event.type === "DAMAGE" && event.sourceKind === "enemy" && event.sourceId === advancedRuinStriker.unitId,
    ),
    "[CB] advanced wave 20 striker should spend the first focused action on setup, not damage",
  );
  assert.equal(
    advancedStrikerResult.state.specialFocusTargetGmId,
    advancedGaro.id,
    "[CB] advanced wave 20 striker should seed focus on the highest-threat GM",
  );
  assert.equal(
    advancedStrikerResult.state.specialFocusRemainingEnemyActs,
    1,
    "[CB] advanced focus should persist for one more enemy act after the striker setup turn",
  );
  const advancedTankState = advancedStrikerResult.state;
  const advancedCoreNext = advancedTankState.enemyUnits.find((enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID);
  if (!advancedCoreNext) {
    throw new Error("[CB] advanced focus follow-up failed: missing core after striker step");
  }
  advancedCoreNext.ct = 1.1;
  const advancedTankResult = step(advancedTankState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    advancedTankResult.events.some(
      (event) =>
        event.type === "DAMAGE" &&
        event.sourceKind === "enemy" &&
        event.sourceId === advancedCoreNext.unitId &&
        event.targetKind === "gm" &&
        event.targetId === advancedGaro.id,
    ),
    "[CB] advanced tank should follow the striker onto the same focus target",
  );
  assert.equal(
    advancedTankResult.state.specialFocusTargetGmId,
    null,
    "[CB] advanced focus should expire after the second offensive enemy act",
  );

  const advancedHealerBuffState = createCampaignSpecialState({
    seed: 801010,
    leaderId: "wayfinder",
    course: "advanced",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const advancedWarHealer = advancedHealerBuffState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  );
  if (!advancedWarHealer) {
    throw new Error("[CB] advanced healer-buff setup failed: missing war healer");
  }
  advancedWarHealer.ct = 1.1;
  const advancedHealerBuffResult = step(advancedHealerBuffState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    advancedHealerBuffResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === advancedWarHealer.unitId &&
        event.spellId === "Might",
    ),
    "[CB] advanced wave 20 healer should set up the striker before attacking when no urgent heal exists",
  );

  const advancedHealerUrgentState = createCampaignSpecialState({
    seed: 801011,
    leaderId: "wayfinder",
    course: "advanced",
    wave: 20,
    partyBaseIds: ["physical_tank_mogu", "physical_striker_garo", "trick_scout_koro"],
  });
  const advancedUrgentWarHealer = advancedHealerUrgentState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
  );
  const advancedUrgentCore = advancedHealerUrgentState.enemyUnits.find(
    (enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  );
  if (!advancedUrgentWarHealer || !advancedUrgentCore) {
    throw new Error("[CB] advanced healer-urgent setup failed: missing healer/core");
  }
  advancedUrgentCore.hp = Math.max(1, Math.floor(advancedUrgentCore.maxHp * 0.55));
  advancedUrgentWarHealer.ct = 1.1;
  const advancedHealerUrgentResult = step(advancedHealerUrgentState, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    advancedHealerUrgentResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === advancedUrgentWarHealer.unitId &&
        event.spellId === "Cure",
    ),
    "[CB] advanced wave 20 healer should prioritize urgent Cure over Might",
  );
  assert.ok(
    !advancedHealerUrgentResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        event.casterId === advancedUrgentWarHealer.unitId &&
        event.spellId === "Might",
    ),
    "[CB] advanced wave 20 healer should not spend urgent-heal turns on Might",
  );
}

function testHistoricalBattleLogGrouping(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[E] historical grouping setup failed: missing base GM");
  }
  const gms = [
    { ...baseGm, id: "gm_pico", slot: 1, name: "Pico Healer" },
    { ...baseGm, id: "gm_toma", slot: 2, name: "Toma Tank" },
  ];
  const currentEnemies = generateEnemiesForWave(2, {
    subBattleIndex: 1,
    battlesThisWave: 3,
    isBossWave: false,
    waveBudgetMultiplier: 1,
  });
  const historicalEnemyId = "enemy-thorn_wolf-w2-b1-1";
  const grouped = collectBattleTurnLogs(
    [
      {
        type: "DECK_STEP",
        encounterId: 1,
        activationBatchId: 1,
        activationId: 1,
        gmId: "gm_pico",
        carriageId: "carriage_1",
        pointerBefore: 3,
        pointerAfter: 4,
        cycle: 0,
        slotIndex: 3,
        slotKind: "card",
        result: "empty",
      },
      { type: "DAMAGE", sourceKind: "enemy", sourceId: historicalEnemyId, targetKind: "gm", targetId: "gm_toma", amount: 9 },
      { type: "DAMAGE", sourceKind: "enemy", sourceId: historicalEnemyId, targetKind: "gm", targetId: "gm_pico", amount: 11 },
      { type: "DAMAGE", sourceKind: "gm", sourceId: "gm_pico", targetKind: "enemy", targetId: historicalEnemyId, amount: 8 },
    ],
    gms,
    currentEnemies,
    "en",
  );

  assert.equal(grouped.length, 3, `[E] expected 3 grouped entries, got ${grouped.length}`);
  assert.equal(grouped[0]?.kind, "card", "[E] expected first grouped entry to stay card turn");
  assert.equal(grouped[0]?.details.length, 0, "[E] empty deck step should not absorb historical damage details");
  assert.equal(grouped[1]?.kind, "enemy", "[E] historical enemy damage should form enemy turn");
  assert.equal(
    grouped[1]?.title,
    "Enemy Turn | Thorn Wolf 1 -> Attack",
    "[E] historical enemy title should use compact source + action wording",
  );
  assert.deepEqual(
    grouped[1]?.details,
    ["Companion 2 Toma Tank takes 9 Damage", "Companion 1 Pico Healer takes 11 Damage"],
    "[E] historical enemy details should use compact target/result wording",
  );
  assert.equal(grouped[2]?.kind, "gm", "[E] gm damage should remain a gm turn, not card turn");
}

function withFixedRandom<T>(value: number, fn: () => T): T {
  const originalRandom = Math.random;
  Math.random = () => value;
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

function testBattleLogHidesInternalProcessCopy(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[BP] setup failed: missing base GM");
  }
  const gms = [{ ...baseGm, id: "gm_pico", slot: 1, name: "Pico Healer" }];
  const grouped = collectBattleTurnLogs(
    [
      { type: "LOG", message: "Missing card def: warrior_rank1" },
      { type: "LOG", message: "GM#1 gains ward (3t)" },
      { type: "AILMENT_REMOVED", sourceKind: "system", sourceId: "system", targetKind: "gm", targetId: "gm_pico", ailment: "poison", reason: "expired" },
      { type: "TURN_SKIPPED", unitKind: "gm", unitId: "gm_pico", reason: "revive_lock" },
      { type: "STAGE_CHANGED", sourceKind: "system", sourceId: "system", targetKind: "gm", targetId: "gm_pico", stat: "def", delta: -1, stage: 0, remainingTurns: 0 },
    ],
    gms,
    [],
    "en",
  );

  const text = grouped.flatMap((entry) => [entry.title, ...entry.details]).join(" | ");
  assert.ok(!/GM#/.test(text), "[BP] battle log should not expose companion ids");
  assert.ok(!/expired/i.test(text), "[BP] battle log should not expose expiry reasons");
  assert.ok(!/0t\b/i.test(text), "[BP] battle log should not expose zero-turn metadata");
  assert.ok(!/Stage 0\b/i.test(text), "[BP] battle log should not expose zero-stage metadata");
  assert.ok(!/Missing card def/i.test(text), "[BP] battle log should suppress raw engine logs");
  assert.match(text, /Ward/, "[BP] translated ward status logs should remain visible");
}

function testBattleLogCompactsAoeChildrenUnderOneHeader(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[BS] setup failed: missing base GM");
  }

  const gms = [{ ...baseGm, id: "gm_runo", slot: 1, name: "Runo Caster" }];
  const enemies = [
    {
      unitId: "enemy-a",
      name: "Raider Slug 1",
      hp: 10,
      maxHp: 10,
      atk: 1,
      int: 1,
      mp: 0,
      mpMax: 0,
      def: 0,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      spd: 1,
      ct: 0,
      alive: true,
      bind: null,
      ailment: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      aoeCooldownActs: 0,
      lastTargetGmId: null,
      lockedTargetGmId: null,
      lockRemainingTicks: 0,
      ailmentSkillKinds: [],
      cleanseAilments: [],
      enemyId: "raider_slug",
    },
    {
      unitId: "enemy-b",
      name: "Raider Slug 2",
      hp: 10,
      maxHp: 10,
      atk: 1,
      int: 1,
      mp: 0,
      mpMax: 0,
      def: 0,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      spd: 1,
      ct: 0,
      alive: true,
      bind: null,
      ailment: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      aoeCooldownActs: 0,
      lastTargetGmId: null,
      lockedTargetGmId: null,
      lockRemainingTicks: 0,
      ailmentSkillKinds: [],
      cleanseAilments: [],
      enemyId: "raider_slug",
    },
  ];

  const grouped = collectBattleTurnLogs(
    [
      { type: "SPELL_CAST", casterKind: "gm", casterId: "gm_runo", spellId: "Wave", tag: "offensive_aoe", mpCost: 12, targetIds: ["enemy-a", "enemy-b"] },
      { type: "DAMAGE", sourceKind: "gm", sourceId: "gm_runo", targetKind: "enemy", targetId: "enemy-a", amount: 9 },
      { type: "DAMAGE", sourceKind: "gm", sourceId: "gm_runo", targetKind: "enemy", targetId: "enemy-b", amount: 7 },
    ],
    gms,
    enemies,
    "en",
  );

  assert.equal(grouped.length, 1, "[BS] AoE spell should stay inside one grouped turn");
  assert.match(grouped[0]?.title ?? "", /Runo Caster -> Wave/, "[BS] AoE header should carry source and action");
  assert.equal((grouped[0]?.details ?? []).every((detail) => !detail.includes("Runo Caster")), true, "[BS] AoE child lines should not repeat the source");
  assert.deepEqual(
    grouped[0]?.details,
    ["Raider Slug 1 takes 9 Damage", "Raider Slug 2 takes 7 Damage"],
    "[BS] AoE child lines should focus on target and result",
  );
}

function testBattleLogSelfTargetLinesDoNotRepeatSourceAndTarget(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[BT] setup failed: missing base GM");
  }

  const gms = [{ ...baseGm, id: "gm_pico", slot: 1, name: "Pico Healer" }];
  const grouped = collectBattleTurnLogs(
    [
      { type: "SPELL_CAST", casterKind: "gm", casterId: "gm_pico", spellId: "Haste", tag: "buff", mpCost: 6, targetIds: ["gm_pico"] },
      { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm_pico", targetKind: "gm", targetId: "gm_pico", stat: "spd", delta: 1, stage: 1, remainingTurns: 3 },
      { type: "HEAL", sourceKind: "gm", sourceId: "gm_pico", targetKind: "gm", targetId: "gm_pico", amount: 15 },
    ],
    gms,
    [],
    "en",
  );

  assert.equal(grouped.length, 1, "[BT] self-target effects should stay in one grouped turn");
  assert.match(grouped[0]?.title ?? "", /Pico Healer -> Haste/, "[BT] self-target header should carry source and action");
  assert.ok(!(grouped[0]?.details ?? []).some((detail) => /Pico Healer.+Pico Healer/.test(detail)), "[BT] self-target lines should not restate source and target");
  assert.ok((grouped[0]?.details ?? []).includes("HP +15"), "[BT] self-heal should collapse to an effect-only line");
  assert.ok((grouped[0]?.details ?? []).includes("SPD +1 (3 turns)"), "[BT] self-stage change should collapse to an effect-only line");
}

function testBattleLogAggregatesMultiStageChangesPerTarget(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[BU] setup failed: missing base GM");
  }

  const gms = [
    { ...baseGm, id: "gm_bibi", slot: 1, name: "Bibi Buffer" },
    { ...baseGm, id: "gm_garo", slot: 2, name: "Garo Striker" },
  ];
  const grouped = collectBattleTurnLogs(
    [
      { type: "SPELL_CAST", casterKind: "gm", casterId: "gm_bibi", spellId: "Might", tag: "buff", mpCost: 6, targetIds: ["gm_garo"] },
      { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm_bibi", targetKind: "gm", targetId: "gm_garo", stat: "atk", delta: 1, stage: 1, remainingTurns: 3 },
      { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm_bibi", targetKind: "gm", targetId: "gm_garo", stat: "spd", delta: 1, stage: 1, remainingTurns: 3 },
    ],
    gms,
    [],
    "en",
  );

  assert.equal(grouped.length, 1, "[BU] multi-stage buff should stay in one grouped turn");
  assert.deepEqual(
    grouped[0]?.details,
    ["Companion 2 Garo Striker ATK +1 / SPD +1 (3 turns)"],
    "[BU] multiple stage changes on one target should be compacted into one line",
  );
}

function testEnemyDebuffRuntimeUsesStageOnlyEvents(): void {
  const state = createRunningState("wayfinder");
  const [gm] = state.gms;
  const [enemyBase] = state.enemyUnits;
  if (!gm || !enemyBase) {
    throw new Error("[BV] setup failed: missing gm or enemy");
  }

  state.battleStatus = "running";
  gm.ct = 0;
  state.enemyUnits = [
    {
      ...enemyBase,
      unitId: "enemy-stage-debuff",
      name: "Debuff Wolf",
      ct: 1.1,
      mp: 99,
      mpMax: 99,
      aoeCooldownActs: 1,
      alive: true,
      spellIds: [],
      normalEnemyArchetypeId: null,
      actionLoadout: null,
    },
  ];

  const result = withFixedRandom(0.99, () => step(state, { type: "RUN_TICK", dt: 0 }));

  assert.ok(
    result.events.some(
      (event) =>
        event.type === "STAGE_CHANGED" &&
        event.sourceKind === "enemy" &&
        event.targetKind === "gm" &&
        event.targetId === result.state.gms[0]?.id &&
        event.delta === -1,
    ),
    "[BV] enemy debuff should apply stage changes to a companion",
  );
  assert.ok(
    !result.events.some((event) => event.type === "DEBUFF_APPLIED"),
    "[BV] enemy debuff runtime should no longer emit legacy DEBUFF_APPLIED events",
  );
}

function testBossAddDebuffRuntimeUsesStageOnlyEvents(): void {
  const state = createRunningState("wayfinder");
  const [gm] = state.gms;
  if (!gm) {
    throw new Error("[BW] setup failed: missing gm");
  }

  state.wave = 10;
  state.isBossWave = true;
  state.bossPhaseStep = 4;
  state.battleStatus = "running";
  gm.ct = 0;
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: "enemy-boss",
      enemyId: W10_BOSS_ENEMY_ID,
      name: "Boss",
      hp: 999,
      ct: 0,
      spd: 0.2,
    }),
    createConfiguredEnemy(state, 1, {
      unitId: "enemy-add-def",
      enemyId: W10_ADD_DEF_ENEMY_ID,
      name: "Guard Add",
      hp: 999,
      ct: 1.1,
      spd: 0.9,
      mp: 99,
      mpMax: 99,
    }),
  ];

  const result = withFixedRandom(0.99, () => step(state, { type: "RUN_TICK", dt: 0 }));

  assert.ok(
    result.events.some(
      (event) =>
        event.type === "STAGE_CHANGED" &&
        event.sourceKind === "enemy" &&
        event.sourceId === "enemy-add-def" &&
        event.targetKind === "gm" &&
        event.stat === "def" &&
        event.delta === -1,
    ),
    "[BW] boss add debuff should apply stage-only DEF down events",
  );
  assert.ok(
    !result.events.some((event) => event.type === "DEBUFF_APPLIED"),
    "[BW] boss add debuff should not emit legacy DEBUFF_APPLIED events",
  );
}

function testBattleLogEnemyDebuffUsesStageOnlyWording(): void {
  const baseGm = createRunningState().gms[0];
  if (!baseGm) {
    throw new Error("[BX] setup failed: missing base GM");
  }

  const gms = [{ ...baseGm, id: "gm_pico", slot: 1, name: "Pico Healer" }];
  const enemies = [
    {
      unitId: "enemy-wolf",
      name: "Thorn Wolf 1",
      hp: 10,
      maxHp: 10,
      atk: 1,
      int: 1,
      mp: 0,
      mpMax: 0,
      def: 0,
      guardUntilAct: false,
      shieldUntilAct: false,
      damageNullifyUntilAct: false,
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      spd: 1,
      ct: 0,
      alive: true,
      bind: null,
      ailment: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      aoeCooldownActs: 0,
      lastTargetGmId: null,
      lockedTargetGmId: null,
      lockRemainingTicks: 0,
      ailmentSkillKinds: [],
      cleanseAilments: [],
      enemyId: "thorn_wolf",
    },
  ];

  const grouped = collectBattleTurnLogs(
    [
      { type: "SPELL_CAST", casterKind: "enemy", casterId: "enemy-wolf", spellId: "EnemyDebuff", tag: "buff", mpCost: 6, targetIds: ["gm_pico"] },
      { type: "STAGE_CHANGED", sourceKind: "enemy", sourceId: "enemy-wolf", targetKind: "gm", targetId: "gm_pico", stat: "atk", delta: -1, stage: -1, remainingTurns: 3 },
      { type: "STAGE_CHANGED", sourceKind: "enemy", sourceId: "enemy-wolf", targetKind: "gm", targetId: "gm_pico", stat: "def", delta: -1, stage: -1, remainingTurns: 3 },
    ],
    gms,
    enemies,
    "en",
  );

  assert.equal(grouped.length, 1, "[BX] enemy debuff should stay in one grouped turn");
  assert.equal(grouped[0]?.title, "Enemy Turn | Thorn Wolf 1 -> Debuff", "[BX] enemy debuff header should use stage-facing wording");
  assert.deepEqual(
    grouped[0]?.details,
    ["Companion 1 Pico Healer ATK -1 / DEF -1 (3 turns)"],
    "[BX] enemy debuff details should compact into stage deltas and turns",
  );
  const text = grouped.flatMap((entry) => [entry.title, ...entry.details, entry.currentAction.summary]).join(" | ");
  assert.ok(!/EnemyDebuff/.test(text), "[BX] battle log should not expose raw enemy debuff spell ids");
  assert.ok(!/ATK -20%/.test(text), "[BX] battle log should not expose legacy percent debuff wording");
  assert.ok(!/until target acts/i.test(text), "[BX] battle log should not expose legacy until-acts debuff wording");
}

function testEncounterBoundaryStopsRemainingCardHits(): void {
  const state = withSeed(998877, () => createRunningState());
  const gm = state.gms[0];
  const carriage = state.carriages[0];
  const baseEnemy = state.enemyUnits[0];
  if (!gm || !carriage || !baseEnemy) {
    throw new Error("[F] encounter-boundary setup failed: missing gm/carriage/enemy");
  }

  state.wave = 1;
  state.subBattleIndex = 0;
  state.battlesThisWave = 2;
  state.battleStatus = "running";
  gm.ct = 1.1;
  // Keep the native basic below lethal while allowing an INT-based carriage card
  // to exercise the terminal carriage boundary after the shared finisher fix.
  gm.atk = 10;
  gm.int = 50;
  gm.style = "tank";
  gm.spellIds = [];
  gm.hp = gm.hpMax;
  gm.alive = true;

  const card = addCardToInventory(state, "mage_rank1");
  carriage.slots = [card.id, null, null, null];
  carriage.slotPointer = 0;
  carriage.deckCycle = 0;
  syncCarriageDeckSlotsFromSlots(carriage);

  state.enemyUnits = [
    {
      ...baseEnemy,
      unitId: "enemy-raider_slug-w1-b1-1",
      enemyId: "raider_slug",
      name: "Raider Slug",
      hp: 12,
      maxHp: 12,
      def: 0,
      ct: 0,
      alive: true,
      ailment: null,
      ward: null,
      stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 },
      skipNextAct: false,
      aoeCooldownActs: 0,
      lastTargetGmId: null,
      lockedTargetGmId: null,
      lockRemainingTicks: 0,
      ailmentSkillKinds: [],
      cleanseAilments: [],
    },
  ];

  const completedEncounterId = state.encounterId;
  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.equal(result.state.subBattleIndex, 1, "[F] expected sub-battle to advance after last enemy died");
  assert.equal(result.state.encounterId, completedEncounterId + 1, "[F] next sub-battle should receive a new encounter identity");
  const terminalNativeMarker = result.events.find(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED",
  );
  const terminalCarriageMarker = result.events.find(
    (event): event is Extract<EngineEvent, { type: "CARRIAGE_ACTION_RESOLVED" }> => event.type === "CARRIAGE_ACTION_RESOLVED",
  );
  assert.equal(terminalNativeMarker?.encounterId, completedEncounterId, "[F] native terminal marker must retain the completed encounter identity");
  assert.equal(terminalCarriageMarker?.encounterId, completedEncounterId, "[F] carriage terminal marker must retain the completed encounter identity");
  const terminalPresentationScan = collectUnscannedPresentationTurnLogs(
    result.events,
    0,
    result.state.gms,
    result.state.enemyUnits,
    "en",
  );
  assert.ok(
    terminalPresentationScan.entries.some((entry) => entry.nativeActionResolved?.encounterId === completedEncounterId),
    "[F] cursor ingestion must retain a terminal marker even after engine state advances to the next encounter",
  );
  assert.equal(result.state.battleStatus, "idle", "[F] expected next sub-battle to be prepared in idle state");
  assert.ok(result.state.enemyUnits.length > 0, "[F] expected next sub-battle enemies to exist");
  for (const enemy of result.state.enemyUnits) {
    assert.ok(enemy.alive, `[F] next sub-battle enemy should start alive: ${enemy.unitId}`);
    assert.equal(enemy.hp, enemy.maxHp, `[F] next sub-battle enemy was damaged by previous action spill: ${enemy.unitId}`);
  }
}

function testInterBattleMpRecoveryBaselineAndLeaderBonus(): void {
  const wayfinder = withSeed(13579, () => createRunningState("wayfinder"));
  const wayfinderGm = wayfinder.gms[0];
  if (!wayfinderGm || wayfinder.enemyUnits.length <= 0) {
    throw new Error("[G] wayfinder setup failed");
  }
  wayfinder.wave = 1;
  wayfinder.subBattleIndex = 0;
  wayfinder.battlesThisWave = 2;
  wayfinder.battleStatus = "running";
  wayfinderGm.hp = wayfinderGm.hpMax;
  wayfinderGm.alive = true;
  wayfinderGm.mp = 0;
  for (const enemy of wayfinder.enemyUnits) {
    enemy.hp = 0;
    enemy.alive = false;
  }
  const wayfinderResult = step(wayfinder, { type: "RUN_TICK", dt: 0 });
  assert.equal(wayfinderResult.state.subBattleIndex, 1, "[G] wayfinder state did not advance to next sub-battle");
  assert.equal(wayfinderResult.state.gms[0]?.mp, 10, "[G] expected base inter-battle MP heal of 10 for non-Coin-Savant leader");

  const coinSavant = withSeed(24680, () => createRunningState("coin_savant"));
  const coinGm = coinSavant.gms[0];
  if (!coinGm || coinSavant.enemyUnits.length <= 0) {
    throw new Error("[G] coin-savant setup failed");
  }
  coinSavant.wave = 1;
  coinSavant.subBattleIndex = 0;
  coinSavant.battlesThisWave = 2;
  coinSavant.battleStatus = "running";
  coinGm.hp = coinGm.hpMax;
  coinGm.alive = true;
  coinGm.mp = 0;
  for (const enemy of coinSavant.enemyUnits) {
    enemy.hp = 0;
    enemy.alive = false;
  }
  const coinResult = step(coinSavant, { type: "RUN_TICK", dt: 0 });
  assert.equal(coinResult.state.subBattleIndex, 1, "[G] coin-savant state did not advance to next sub-battle");
  assert.equal(coinResult.state.gms[0]?.mp, 13, "[G] expected base 10 + Coin-Savant bonus 3 inter-battle MP heal");
}

function testNextWaveResetsCarriagePointerAndConsumption(): void {
  const state = withSeed(97531, () => step(createCampRewardState("wayfinder"), { type: "REWARD_SHOP_SKIP" }).state);
  const carriage = state.carriages[0];
  if (!carriage) {
    throw new Error("[BO] next-wave reset setup failed: missing carriage");
  }

  carriage.slotPointer = 2;
  carriage.deckCycle = 1;
  syncCarriageDeckSlotsFromSlots(carriage);
  for (let i = 0; i < 4; i += 1) {
    const slot = carriage.deckSlots[i];
    if (slot.kind === "card") {
      slot.consumedUntilCycle = 2;
    }
  }

  const result = step(state, { type: "REWARD_CONFIRM" });
  const nextCarriage = result.state.carriages[0];
  if (!nextCarriage) {
    throw new Error("[BO] next-wave reset result missing carriage");
  }

  assert.equal(result.state.phase, "run", "[BO] expected next wave to enter run phase");
  assert.equal(result.state.subBattleIndex, 0, "[BO] expected next wave to start at sub-battle 0");
  assert.equal(result.state.battleStatus, "idle", "[BO] expected next wave battle to start idle");
  assert.equal(nextCarriage.slotPointer, 0, "[BO] expected next wave to reset carriage slotPointer to 0");
  assert.equal(nextCarriage.deckCycle, 0, "[BO] expected next wave to reset carriage deckCycle to 0");
  for (let i = 0; i < 4; i += 1) {
    const slot = nextCarriage.deckSlots[i];
    if (slot.kind === "card") {
      assert.equal(slot.consumedUntilCycle, null, `[BO] expected next wave to clear consumedUntilCycle on slot ${i + 1}`);
    }
  }
}

function testTankPrefersUsefulMightOverSafeAegis(): void {
  const state = withSeed(314159, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const tobo = createGmUnitFromBase("physical_scout_tobo", 1, state.leaderPassives);
  state.gms = [toma, tobo];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(tobo.id, 1)];
  state.battleStatus = "running";
  state.wave = 1;
  toma.ct = 1.1;
  toma.mp = toma.mpMax;
  toma.spellIds = ["Aegis", "Might"];
  tobo.hp = Math.floor(tobo.hpMax * 0.65);
  tobo.ct = 0.2;
  for (const enemy of state.enemyUnits) {
    enemy.lastTargetGmId = null;
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
  }

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const castSpellIds = result.events.filter((event) => event.type === "SPELL_CAST").map((event) => event.spellId);
  assert.ok(castSpellIds.includes("Might"), "[H] expected Toma Tank to cast Might in low-pressure support window");
  assert.ok(!castSpellIds.includes("Aegis"), "[H] expected Toma Tank not to cast safe Aegis over Might");
}

function testTankGuardFallbackAppliesExtendedFocusLock(): void {
  const state = withSeed(515151, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const pico = createGmUnitFromBase("support_healer_pico", 1, state.leaderPassives);
  state.gms = [toma, pico];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(pico.id, 1)];
  state.battleStatus = "running";
  state.wave = 3;
  toma.ct = 1.1;
  toma.mp = 0;
  toma.spellIds = [];
  pico.ct = 0;
  for (const enemy of state.enemyUnits) {
    enemy.ct = 0;
    enemy.lastTargetGmId = null;
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
  }

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "LOG" && event.message.includes("draws enemy focus")),
    "[H2] expected tank guard fallback to apply focus lock",
  );
  for (const enemy of result.state.enemyUnits) {
    assert.equal(enemy.lockedTargetGmId, toma.id, "[H2] expected guard fallback focus lock to point at the tank");
    assert.equal(enemy.lockRemainingTicks, 1, "[H2] expected guard fallback focus lock to reserve the next single-target action");
  }
}

function testTankFocusLockRedirectsSingleTargetDebuff(): void {
  const state = withSeed(515152, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const pico = createGmUnitFromBase("support_healer_pico", 1, state.leaderPassives);
  state.gms = [toma, pico];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(pico.id, 1)];
  state.battleStatus = "running";
  state.wave = 12;
  state.battleTier = "normal";
  state.battlesThisWave = 3;
  toma.ct = 1.1;
  toma.mp = 0;
  toma.spellIds = [];
  pico.ct = 0;
  pico.def = toma.def + 5;
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: "enemy-debuff-lock",
      enemyId: "enemy-debuff-lock",
      name: "Enemy Debuff Dummy",
      hp: 999,
      maxHp: 999,
      mp: 10,
      mpMax: 10,
      ct: 0,
      spd: 1,
      aoeCooldownActs: 1,
      ailmentSkillKinds: [],
      cleanseAilments: [],
      actionLoadout: {
        allowSingle: false,
        allowAoe: false,
        allowDebuff: true,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { debuff: 100 },
      },
    }),
  ];

  const afterGuard = step(state, { type: "RUN_TICK", dt: 0 }).state;
  const refreshedDebuffer = afterGuard.enemyUnits[0];
  if (!refreshedDebuffer) {
    throw new Error("[H3] missing debuff enemy after guard fallback");
  }
  afterGuard.battleStatus = "running";
  refreshedDebuffer.ct = 1.1;
  const afterDebuff = step(afterGuard, { type: "RUN_TICK", dt: 0 }).state;
  assert.equal(
    afterDebuff.gms.find((gm) => gm.id === toma.id)?.stages.def,
    -1,
    "[H3] guard focus lock should redirect single-target debuffs to the tank",
  );
  assert.equal(
    afterDebuff.gms.find((gm) => gm.id === pico.id)?.stages.def ?? 0,
    0,
    "[H3] single-target debuff lock should stop the higher-DEF ally from being targeted",
  );
  assert.equal(afterDebuff.enemyUnits[0]?.lockedTargetGmId ?? null, null, "[H3] consumed hard Focus should clear");
  assert.equal(afterDebuff.enemyUnits[0]?.lockRemainingTicks ?? 0, 0, "[H3] consumed hard Focus duration should clear");
  const refreshedToma = afterDebuff.gms.find((gm) => gm.id === toma.id);
  if (!refreshedToma) {
    throw new Error("[H3] missing Toma after hard Focus consumption");
  }
  assert.equal(
    getTankPassiveHateWeightMultiplier(refreshedToma),
    TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER,
    "[H3] Tank passive Hate should remain after hard Focus expires",
  );
}

function runCommonEnemyAoeScenario(targetCount: number): { damages: number[]; targetIds: string[] } {
  const state = withSeed(660001 + targetCount, () => createRunningState("wayfinder"));
  const partyBaseIds = ["physical_scout_tobo", "physical_striker_garo", "support_healer_pico"];
  const party = setParty(state, partyBaseIds.slice(0, targetCount));
  if (party.length !== targetCount) {
    throw new Error(`[CI] enemy AoE scenario setup failed for ${targetCount} targets`);
  }
  state.carriages = party.map((gm, index) => createEmptyCarriage(gm.id, index));
  state.battleStatus = "running";
  state.wave = 12;
  state.battleTier = "normal";
  for (const gm of party) {
    gm.ct = 0;
    gm.def = 0;
    gm.guardUntilAct = false;
    gm.shieldUntilAct = false;
    gm.stages = { atk: 0, def: 0, spd: 0 };
    gm.stageTimers = { atk: 0, def: 0, spd: 0 };
  }
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: `enemy-common-aoe-${targetCount}`,
      enemyId: "thorn_wolf",
      name: "Enemy AoE Dummy",
      hp: 999,
      int: 20,
      mp: 10,
      mpMax: 10,
      ct: 1.1,
      def: 0,
      spd: 1,
      aoeCooldownActs: 0,
      ailmentSkillKinds: [],
      cleanseAilments: [],
    }),
  ];

  const result = withFixedRandom(0.75, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const cast = result.events.find(
    (event) => event.type === "SPELL_CAST" && event.casterKind === "enemy" && event.spellId === "EnemyAoE",
  );
  assert.ok(cast, `[CI] expected enemy AoE cast for ${targetCount} targets`);
  const damages = result.events
    .filter(
      (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "enemy",
    )
    .map((event) => event.amount);
  return {
    damages,
    targetIds: cast?.type === "SPELL_CAST" ? cast.targetIds : [],
  };
}

function testCommonEnemyAoeUsesPoolDivisor(): void {
  const one = runCommonEnemyAoeScenario(1);
  const two = runCommonEnemyAoeScenario(2);
  const three = runCommonEnemyAoeScenario(3);

  assert.deepEqual(one.targetIds.length, 1, "[CI] one-target enemy AoE should still target the current roster only");
  assert.deepEqual(two.targetIds.length, 2, "[CI] two-target enemy AoE should target both companions");
  assert.deepEqual(three.targetIds.length, 3, "[CI] three-target enemy AoE should target all three companions");
  assert.deepEqual(one.damages, [16], "[CI] one-target enemy AoE should divide pool by 2");
  assert.deepEqual(two.damages, [16, 16], "[CI] two-target enemy AoE should keep the divisor at 2");
  assert.deepEqual(three.damages, [11, 11, 11], "[CI] three-target enemy AoE should divide the pool by 3");
}

function testWaveTenBossStepFourAoeRemainsUnchanged(): void {
  const state = withSeed(660010, () => createRunningState("wayfinder"));
  const party = setParty(state, ["physical_scout_tobo", "physical_striker_garo"]);
  if (party.length !== 2) {
    throw new Error("[CJ] boss AoE setup failed: missing party");
  }
  state.carriages = party.map((gm, index) => createEmptyCarriage(gm.id, index));
  state.wave = 10;
  state.isBossWave = true;
  state.battleTier = "boss";
  state.battleStatus = "running";
  state.bossPhaseStep = 4;
  for (const gm of party) {
    gm.ct = 0;
    gm.hpMax = 100;
    gm.hp = 100;
    gm.def = 0;
    gm.guardUntilAct = false;
    gm.shieldUntilAct = false;
    gm.stages = { atk: 0, def: 0, spd: 0 };
    gm.stageTimers = { atk: 0, def: 0, spd: 0 };
  }
  const bossPack = generateEnemiesForWave(10, {
    runMode: "endless",
    isBossWave: true,
    battleTier: "boss",
    subBattleIndex: 0,
    battlesThisWave: 1,
  });
  const boss = bossPack.find((enemy) => enemy.enemyId === W10_BOSS_ENEMY_ID);
  if (!boss) {
    throw new Error("[CJ] boss AoE setup failed: missing wave10 boss");
  }
  boss.ct = 1.1;
  state.enemyUnits = [boss];

  const result = withFixedRandom(0.75, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const damages = result.events
    .filter(
      (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "enemy",
    )
    .map((event) => event.amount);
  assert.deepEqual(damages, [18, 18], "[CJ] wave10 boss step4 AoE should remain hp-rate based");
}

function testTankPassiveHateIsRoleDerivedAndActionIndependent(): void {
  const state = withSeed(515150, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const mogu = createGmUnitFromBase("physical_tank_mogu", 1, state.leaderPassives);
  const pico = createGmUnitFromBase("support_healer_pico", 2, state.leaderPassives);
  for (const gm of [toma, mogu, pico]) {
    gm.hp = gm.hpMax;
  }
  const enemy = state.enemyUnits[0];
  if (!enemy) {
    throw new Error("[H1] missing enemy for Tank passive fixture");
  }
  enemy.lastTargetGmId = null;
  enemy.lockedTargetGmId = null;
  enemy.lockRemainingTicks = 0;

  const nonTankWeight = getEnemyHateAwareTargetWeight(pico, enemy, 2, 0.4);
  assert.equal(
    getEnemyHateAwareTargetWeight(toma, enemy, 2, 0.4) / nonTankWeight,
    TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER,
    "[H1] support Tank should receive exactly one passive Hate multiplier",
  );
  assert.equal(
    getEnemyHateAwareTargetWeight(mogu, enemy, 2, 0.4) / nonTankWeight,
    TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER,
    "[H1] Mogu should receive passive Hate before any defensive action",
  );
  assert.equal(getTankPassiveHateWeightMultiplier(toma), TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER);
  assert.equal(getTankPassiveHateWeightMultiplier(mogu), TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER);
  assert.equal(getTankPassiveHateWeightMultiplier(pico), 1);
  assert.equal(enemy.lockedTargetGmId, null, "[H1] multiple Tank passives must not create a hard lock");

  state.gms = [toma, pico];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(pico.id, 1)];
  state.battleStatus = "running";
  toma.ct = 1.1;
  toma.mp = toma.mpMax;
  toma.spellIds = ["Cure"];
  pico.ct = 0;
  pico.hp = Math.max(1, Math.floor(pico.hpMax * 0.2));
  for (const candidate of state.enemyUnits) {
    candidate.ct = 0;
    candidate.lockedTargetGmId = null;
    candidate.lockRemainingTicks = 0;
  }
  const afterCure = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterCure.events.some((event) => event.type === "SPELL_CAST" && event.casterId === toma.id && event.spellId === "Cure"),
    "[H1] Toma should cast Cure in the action-independent fixture",
  );
  const refreshedToma = afterCure.state.gms.find((gm) => gm.id === toma.id);
  if (!refreshedToma) {
    throw new Error("[H1] missing Toma after Cure");
  }
  assert.equal(
    getTankPassiveHateWeightMultiplier(refreshedToma),
    TANK_PASSIVE_HATE_WEIGHT_MULTIPLIER,
    "[H1] Cure must not remove Tank passive Hate",
  );
  for (const candidate of afterCure.state.enemyUnits) {
    assert.equal(candidate.lockedTargetGmId ?? null, null, "[H1] Cure must not create an active hard Focus lock");
    assert.equal(candidate.lockRemainingTicks ?? 0, 0, "[H1] Cure must not reserve a forced target");
  }
}

function testDeadTankClearsStaleFocusLock(): void {
  const state = withSeed(515154, () => createRunningState("wayfinder"));
  const mogu = createGmUnitFromBase("physical_tank_mogu", 0, state.leaderPassives);
  const pico = createGmUnitFromBase("support_healer_pico", 1, state.leaderPassives);
  mogu.hp = 0;
  mogu.alive = false;
  mogu.participating = false;
  pico.hp = pico.hpMax;
  state.gms = [mogu, pico];
  state.carriages = [createEmptyCarriage(mogu.id, 0), createEmptyCarriage(pico.id, 1)];
  state.battleStatus = "running";
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: "enemy-stale-tank-lock",
      enemyId: "enemy-stale-tank-lock",
      name: "Stale Lock Dummy",
      hp: 999,
      maxHp: 999,
      ct: 1.1,
      spd: 1,
      lockedTargetGmId: mogu.id,
      lockRemainingTicks: 1,
      actionLoadout: {
        allowSingle: true,
        allowAoe: false,
        allowDebuff: false,
        allowBuff: false,
        allowDefensive: false,
        allowHeal: false,
        preferredFamilyWeights: { single: 100 },
      },
    }),
  ];
  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    result.events.some(
      (event) => event.type === "DAMAGE" && event.targetKind === "gm" && event.targetId === pico.id,
    ),
    "[H5] a stale lock on a dead Tank should fall back to a living GM",
  );
  assert.equal(result.state.enemyUnits[0]?.lockedTargetGmId ?? null, null, "[H5] stale Tank lock should be cleared");
  assert.equal(result.state.enemyUnits[0]?.lockRemainingTicks ?? 0, 0, "[H5] stale Tank lock duration should be cleared");
  assert.equal(getTankPassiveHateWeightMultiplier(mogu), 1, "[H5] a dead Tank must not receive passive Hate");
}

function testWaveTenBossChargeEmitsTypedProgress(): void {
  const state = withSeed(660011, () => createRunningState("wayfinder"));
  const [gm] = setParty(state, ["physical_scout_tobo"]);
  if (!gm) {
    throw new Error("[CJ2] boss charge setup failed: missing companion");
  }
  state.carriages = [createEmptyCarriage(gm.id, 0)];
  state.wave = 10;
  state.isBossWave = true;
  state.battleTier = "boss";
  state.battleStatus = "running";
  state.bossPhaseStep = 1;
  gm.ct = 0;
  const bossPack = generateEnemiesForWave(10, {
    runMode: "endless",
    isBossWave: true,
    battleTier: "boss",
    subBattleIndex: 0,
    battlesThisWave: 1,
  });
  const boss = bossPack.find((enemy) => enemy.enemyId === W10_BOSS_ENEMY_ID);
  if (!boss) {
    throw new Error("[CJ2] boss charge setup failed: missing boss");
  }
  boss.ct = 1.1;
  state.enemyUnits = [boss];
  const result = withFixedRandom(0.75, () => step(state, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    result.events.some(
      (event) => event.type === "CHARGE_PROGRESS" && event.sourceId === boss.unitId && event.current === 1 && event.max === 3,
    ),
    "[CJ2] boss charge should emit typed progress without changing its phase step",
  );
}

function testTankFocusLockRedirectsSingleTargetAilment(): void {
  const state = withSeed(515153, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const runo = createGmUnitFromBase("mystic_caster_runo", 1, state.leaderPassives);
  state.gms = [toma, runo];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(runo.id, 1)];
  state.enemyUnits = [createAilmentEnemy(state, "enemy-silence-lock", ["silence"], 0)];
  state.battleStatus = "running";
  state.wave = 7;
  toma.ct = 1.1;
  toma.mp = 0;
  toma.spellIds = [];
  runo.ct = 0;

  const afterGuard = step(state, { type: "RUN_TICK", dt: 0 }).state;
  const ailmentEnemy = afterGuard.enemyUnits[0];
  if (!ailmentEnemy) {
    throw new Error("[H4] missing ailment enemy after guard fallback");
  }
  afterGuard.battleStatus = "running";
  ailmentEnemy.ct = 1.1;
  const afterAilment = step(afterGuard, { type: "RUN_TICK", dt: 0 }).state;
  assert.equal(
    afterAilment.gms.find((gm) => gm.id === toma.id)?.ailment?.type ?? null,
    "silence",
    "[H4] guard focus lock should redirect single-target ailment casts to the tank",
  );
  assert.equal(
    afterAilment.gms.find((gm) => gm.id === runo.id)?.ailment,
    null,
    "[H4] focus lock should stop the default magic-dependent backliner from being targeted",
  );
}

function testTankUsesAegisOnFocusedUnshieldedTarget(): void {
  const state = withSeed(424242, () => createRunningState("wayfinder"));
  const toma = createGmUnitFromBase("support_tank_toma", 0, state.leaderPassives);
  const tobo = createGmUnitFromBase("physical_scout_tobo", 1, state.leaderPassives);
  state.gms = [toma, tobo];
  state.carriages = [createEmptyCarriage(toma.id, 0), createEmptyCarriage(tobo.id, 1)];
  state.battleStatus = "running";
  state.wave = 7;
  toma.ct = 1.1;
  toma.mp = toma.mpMax;
  toma.spellIds = ["Aegis", "Might"];
  tobo.hp = Math.floor(tobo.hpMax * 0.4);
  tobo.shieldUntilAct = true;
  tobo.stages.atk = 1;
  tobo.stageTimers.atk = 3;
  for (const enemy of state.enemyUnits) {
    enemy.lastTargetGmId = toma.id;
    enemy.lockedTargetGmId = null;
    enemy.lockRemainingTicks = 0;
  }

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const aegisCast = result.events.find(
    (event) => event.type === "SPELL_CAST" && event.spellId === "Aegis" && event.casterKind === "gm",
  );
  assert.ok(aegisCast, "[L] expected Toma Tank to cast Aegis when the tank is drawing focus unshielded");
  if (!aegisCast || aegisCast.type !== "SPELL_CAST") {
    throw new Error("[L] missing SPELL_CAST event for Aegis");
  }
  assert.deepEqual(
    aegisCast.targetIds,
    [toma.id],
    "[L] expected Aegis to target the focused unshielded tank instead of a lower-HP shielded ally",
  );
  const nextToma = result.state.gms.find((gm) => gm.id === toma.id);
  assert.ok(nextToma, "[L] expected Toma to remain in party after casting Aegis");
  if (!nextToma) {
    throw new Error("[L] missing Toma after Aegis cast");
  }
  assert.equal(nextToma.shieldUntilAct, false, "[L] Aegis should not grant Brace/shieldUntilAct");
  assert.equal(nextToma.stages.def, 1, "[L] Aegis should grant DEF stage +1");
  assert.equal(nextToma.stageTimers.def, 3, "[L] Aegis self-buff should not tick down in the activation that applied it");
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "STAGE_CHANGED" &&
        event.targetKind === "gm" &&
        event.targetId === toma.id &&
        event.stat === "def" &&
        event.delta === 1,
    ),
    "[L] expected Aegis to emit a DEF stage change instead of a Brace event",
  );
  for (const enemy of result.state.enemyUnits) {
    assert.equal(enemy.lockedTargetGmId ?? null, null, "[L] Aegis should not create a tank focus lock");
    assert.equal(enemy.lockRemainingTicks ?? 0, 0, "[L] Aegis should not reserve enemy single-target actions");
  }
}

function testResultCaptureJoinedWaveUsesNextPlayableWave(): void {
  const state = withSeed(987654, () => createRunningState("wayfinder"));
  state.wave = 2;
  state.subBattleIndex = 0;
  state.battlesThisWave = 1;
  state.gold = 999;
  for (const enemy of state.enemyUnits) {
    enemy.hp = 0;
    enemy.alive = false;
  }

  const cleared = step(state, { type: "RUN_TICK", dt: 0 }).state;
  assert.equal(cleared.phase, "camp", "[M] expected wave-clear setup to enter camp");
  const offer = cleared.reward?.capture.offers[0];
  if (!offer) {
    throw new Error("[M] missing capture offer after wave clear");
  }

  const afterCapture = step(cleared, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "EXTRA" }).state;
  const joined = afterCapture.gms.find((gm) => !cleared.gms.some((prev) => prev.id === gm.id));
  assert.ok(joined, "[M] expected capture success to add a new GM");
  if (!joined) {
    throw new Error("[M] missing joined GM after capture success");
  }
  assert.equal(
    afterCapture.resultSummary.gmStats[joined.id]?.joinedWave,
    3,
    "[M] expected wave-2 camp capture to record joinedWave=3",
  );
}

function testResultInitialCampCaptureUsesWaveOne(): void {
  const state = withSeed(314159, () =>
    step(createInitialState(), {
      type: "START_RUN",
      leaderId: "wayfinder",
      enemyWaveBudgetMultiplier: 0.8,
    }).state,
  );
  assert.equal(state.phase, "camp", "[O] expected a fresh run to begin in camp");
  assert.equal(state.wave, 1, "[O] expected initial camp to remain on wave 1");
  assert.equal(state.lastClearedWave, null, "[O] expected initial camp to precede any cleared wave");
  state.gold = 999;
  const offer = state.reward?.capture.offers[0];
  if (!offer) {
    throw new Error("[O] missing capture offer in initial camp");
  }

  const afterCapture = step(state, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "EXTRA" }).state;
  const joined = afterCapture.gms.find((gm) => !state.gms.some((prev) => prev.id === gm.id));
  assert.ok(joined, "[O] expected initial-camp capture success to add a new GM");
  if (!joined) {
    throw new Error("[O] missing joined GM after initial-camp capture success");
  }
  assert.equal(
    afterCapture.resultSummary.gmStats[joined.id]?.joinedWave,
    1,
    "[O] expected initial-camp capture to record joinedWave=1",
  );

  const afterRunStart = advanceCampToRun(afterCapture);
  assert.equal(afterRunStart.phase, "run", "[O] expected initial-camp capture flow to return to run");
  assert.equal(afterRunStart.wave, 1, "[O] expected initial-camp recruit to become playable on wave 1");
}

function testResultTeamDamageWhileActiveUsesParticipatingWindow(): void {
  const state = withSeed(515151, () => createRunningState("wayfinder"));
  const lead = state.gms[0];
  if (!lead) {
    throw new Error("[N] result-summary setup failed: missing lead GM");
  }
  state.battleStatus = "running";
  state.wave = 4;
  state.subBattleIndex = 0;
  state.battlesThisWave = 1;
  state.gold = 999;
  lead.ct = 1.1;
  lead.mp = 0;
  lead.spellIds = [];
  lead.alive = true;
  lead.participating = true;
  lead.hp = lead.hpMax;
  setSingleWeakEnemy(state, 1);

  const afterWaveClear = step(state, { type: "RUN_TICK", dt: 0 }).state;
  assert.equal(afterWaveClear.phase, "camp", "[N] expected setup to enter camp after clearing wave 4");
  const totalDamageBeforeJoin = afterWaveClear.resultSummary.totalDamageDealt;
  const offer = afterWaveClear.reward?.capture.offers[0];
  if (!offer) {
    throw new Error("[N] missing capture offer before active-window test");
  }
  const afterCapture = step(afterWaveClear, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "EXTRA" }).state;
  const joined = afterCapture.gms.find((gm) => !afterWaveClear.gms.some((prev) => prev.id === gm.id));
  assert.ok(joined, "[N] expected capture success to add a GM before next wave");
  if (!joined) {
    throw new Error("[N] missing joined GM after capture success");
  }
  const afterRunStart = advanceCampToRun(afterCapture);
  assert.equal(afterRunStart.phase, "run", "[N] expected capture flow to return to run phase");
  assert.equal(afterRunStart.wave, 5, "[N] expected joined GM to become playable on wave 5");

  const secondLead = afterRunStart.gms.find((gm) => gm.id === lead.id);
  const secondJoined = afterRunStart.gms.find((gm) => gm.id === joined.id);
  if (!secondLead || !secondJoined) {
    throw new Error("[N] missing GMs after returning to run");
  }
  secondLead.ct = 1.1;
  secondLead.mp = 0;
  secondLead.spellIds = [];
  secondJoined.ct = 0.3;
  secondJoined.mp = 0;
  secondJoined.spellIds = [];
  secondJoined.alive = true;
  secondJoined.participating = true;
  secondJoined.hp = secondJoined.hpMax;
  afterRunStart.battleStatus = "running";
  setSingleWeakEnemy(afterRunStart, 1);

  const afterSecond = step(afterRunStart, { type: "RUN_TICK", dt: 0 }).state;
  const totalDamageAfterSecond = afterSecond.resultSummary.totalDamageDealt;
  const secondLeadSummary = afterSecond.resultSummary.gmStats[secondLead.id];
  const secondJoinedSummary = afterSecond.resultSummary.gmStats[secondJoined.id];
  assert.ok(secondLeadSummary && secondJoinedSummary, "[N] missing result summary rows after second sub-battle");
  if (!secondLeadSummary || !secondJoinedSummary) {
    throw new Error("[N] missing GM summary rows after second sub-battle");
  }
  assert.equal(secondJoinedSummary.subBattlesParticipated, 1, "[N] late-join GM should count only post-join sub-battles");
  assert.equal(
    secondJoinedSummary.teamDamageWhileActive,
    totalDamageAfterSecond - totalDamageBeforeJoin,
    "[N] active-window team damage should exclude the GM's pre-join sub-battles",
  );
  assert.equal(
    secondLeadSummary.teamDamageWhileActive,
    totalDamageAfterSecond,
    "[N] always-active GM should accumulate the full run team damage denominator",
  );
}

function testResultEnsureGmSummaryPreservesJoinedWave(): void {
  const state = withSeed(161803, () => createRunningState("wayfinder"));
  const gm = state.gms[0];
  if (!gm) {
    throw new Error("[P] missing GM for joinedWave preservation test");
  }
  const summary = createInitialResultSummaryState();
  ensureResultGmSummary(summary, gm, 1);

  const refreshed = ensureResultGmSummary(summary, { ...gm, name: `${gm.name} Prime` }, 4);
  assert.equal(refreshed.joinedWave, 1, "[P] expected existing GM summary joinedWave to remain unchanged");
}

function testWardBlockAttributionCountsRepeatedBlocks(): void {
  const state = withSeed(424242, () => createRunningState("wayfinder"));
  const [luma] = setParty(state, ["mystic_healer_luma"]);
  if (!luma) {
    throw new Error("[Q] ward-attribution setup failed: missing Luma");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = ["Ward"];
  luma.hp = luma.hpMax;
  luma.alive = true;
  luma.participating = true;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-poison-ward", ["poison"], 0)];

  const afterWard = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterWard.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Ward" && event.casterId === luma.id),
    "[Q] expected Luma to cast Ward before the ailment test",
  );

  afterWard.state.enemyUnits[0].ct = 1.1;
  afterWard.state.battleStatus = "running";
  const afterFirstBlock = step(afterWard.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterFirstBlock.events.some(
      (event) => event.type === "AILMENT_APPLIED" && !event.success && event.reason === "blocked_by_ward",
    ),
    "[Q] expected the first poison attempt to be blocked by ward",
  );

  afterFirstBlock.state.enemyUnits[0].ct = 1.1;
  afterFirstBlock.state.battleStatus = "running";
  const afterSecondBlock = step(afterFirstBlock.state, { type: "RUN_TICK", dt: 0 });
  const lumaSummary = afterSecondBlock.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[Q] expected a result row for Luma after ward blocks");
  if (!lumaSummary) {
    throw new Error("[Q] missing result row for Luma after ward blocks");
  }
  assert.equal(lumaSummary.wardBlockedAilmentCount, 2, "[Q] expected repeated blocked ailments to count per attempt");
  assert.equal(lumaSummary.wardBlockedAilmentBySpell.Ward, 2, "[Q] expected Ward spell attribution to count repeated blocks");
  assert.equal(lumaSummary.ailmentsSuffered, 0, "[Q] blocked_by_ward should not increment ailments suffered");
  assert.equal(afterSecondBlock.state.resultSummary.ailmentsSuffered, 0, "[Q] run summary should not count blocked ailments suffered");
  assert.equal(afterSecondBlock.state.resultSummary.ailmentsInflicted, 0, "[Q] run summary should not count blocked ailments inflicted");
}

function testSanctuaryBlockAttributionCountsAcrossTargets(): void {
  const state = withSeed(434343, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[R] sanctuary-attribution setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Sanctuary"];
  pico.hp = pico.hpMax;
  pico.alive = true;
  pico.participating = true;
  garo.ct = 0.1;
  garo.spellIds = [];
  garo.hp = Math.max(1, Math.floor(garo.hpMax * 0.35));
  garo.alive = true;
  garo.participating = true;
  state.enemyUnits = [
    createAilmentEnemy(state, "enemy-silence-sanctuary", ["silence"], 0),
    createAilmentEnemy(state, "enemy-poison-sanctuary", ["poison"], 0),
  ];

  const afterSanctuary = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterSanctuary.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Sanctuary" && event.casterId === pico.id,
    ),
    "[R] expected Pico to cast Sanctuary before the ailment tests",
  );

  afterSanctuary.state.enemyUnits[0].ct = 1.1;
  afterSanctuary.state.battleStatus = "running";
  const afterFirstBlock = step(afterSanctuary.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterFirstBlock.events.some(
      (event) => event.type === "AILMENT_APPLIED" && event.targetId === pico.id && !event.success && event.reason === "blocked_by_ward",
    ),
    "[R] expected Sanctuary to block the silence attempt on Pico",
  );

  afterFirstBlock.state.enemyUnits[1].ct = 1.1;
  afterFirstBlock.state.battleStatus = "running";
  const afterSecondBlock = step(afterFirstBlock.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterSecondBlock.events.some(
      (event) => event.type === "AILMENT_APPLIED" && event.targetId === garo.id && !event.success && event.reason === "blocked_by_ward",
    ),
    "[R] expected Sanctuary to block the poison attempt on Garo",
  );

  const picoSummary = afterSecondBlock.state.resultSummary.gmStats[pico.id];
  assert.ok(picoSummary, "[R] expected a result row for Pico after Sanctuary blocks");
  if (!picoSummary) {
    throw new Error("[R] missing result row for Pico after Sanctuary blocks");
  }
  assert.equal(picoSummary.wardBlockedAilmentCount, 2, "[R] expected Sanctuary caster to receive block credit across targets");
  assert.equal(
    picoSummary.wardBlockedAilmentBySpell.Sanctuary,
    2,
    "[R] expected Sanctuary spell attribution to count blocks across multiple targets",
  );
}

function testWardBlockAttributionUsesLastWriterWins(): void {
  const state = withSeed(444444, () => createRunningState("wayfinder"));
  const [luma, pico] = setParty(state, ["mystic_healer_luma", "support_healer_pico"]);
  if (!luma || !pico) {
    throw new Error("[S] last-writer setup failed: missing Luma or Pico");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = ["Ward"];
  luma.hp = Math.max(1, Math.floor(luma.hpMax * 0.45));
  luma.alive = true;
  luma.participating = true;
  pico.ct = 0.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Sanctuary"];
  pico.hp = pico.hpMax;
  pico.alive = true;
  pico.participating = true;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-silence-overwrite", ["silence"], 0)];

  const afterWard = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterWard.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Ward" && event.casterId === luma.id),
    "[S] expected Luma to apply the first Ward",
  );

  const afterWardLuma = afterWard.state.gms.find((gm) => gm.id === luma.id);
  const afterWardPico = afterWard.state.gms.find((gm) => gm.id === pico.id);
  if (!afterWardLuma || !afterWardPico) {
    throw new Error("[S] missing party members after the first Ward");
  }
  afterWardLuma.ct = 0.1;
  afterWardPico.ct = 1.1;
  afterWardPico.mp = afterWardPico.mpMax;
  afterWard.state.battleStatus = "running";
  const afterSanctuary = step(afterWard.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterSanctuary.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Sanctuary" && event.casterId === pico.id,
    ),
    "[S] expected Pico to overwrite the existing ward with Sanctuary",
  );
  const sanctuaryLuma = afterSanctuary.state.gms.find((gm) => gm.id === luma.id);
  assert.equal(
    sanctuaryLuma?.ward?.sourceSpellId,
    "Sanctuary",
    "[S] expected the overwritten ward to keep the latest provider attribution",
  );

  afterSanctuary.state.enemyUnits[0].ct = 1.1;
  afterSanctuary.state.battleStatus = "running";
  const afterBlock = step(afterSanctuary.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    afterBlock.events.some(
      (event) => event.type === "AILMENT_APPLIED" && event.targetId === luma.id && !event.success && event.reason === "blocked_by_ward",
    ),
    "[S] expected the overwritten ward to block a later silence attempt on Luma",
  );

  const lumaSummary = afterBlock.state.resultSummary.gmStats[luma.id];
  const picoSummary = afterBlock.state.resultSummary.gmStats[pico.id];
  assert.ok(lumaSummary && picoSummary, "[S] expected both provider summaries after overwrite test");
  if (!lumaSummary || !picoSummary) {
    throw new Error("[S] missing provider summaries after overwrite test");
  }
  assert.equal(lumaSummary.wardBlockedAilmentCount, 0, "[S] earlier Ward provider should not keep ownership after overwrite");
  assert.equal(picoSummary.wardBlockedAilmentCount, 1, "[S] latest ward provider should receive the block credit");
  assert.equal(
    picoSummary.wardBlockedAilmentBySpell.Sanctuary,
    1,
    "[S] latest provider spell attribution should receive the block credit",
  );
}

function testSleepSpellUsesRegularAndEliteTargetRates(): void {
  const regularState = withSeed(575800, () => createRunningState("wayfinder"));
  const [regularKoro] = setParty(regularState, ["trick_scout_koro"]);
  if (!regularKoro) {
    throw new Error("[CD] sleep regular setup failed: missing Koro");
  }
  regularState.battleStatus = "running";
  regularState.wave = 7;
  regularState.battleTier = "normal";
  regularKoro.ct = 1.1;
  regularKoro.mp = regularKoro.mpMax;
  regularKoro.spellIds = ["Slumber"];
  regularState.enemyUnits = [createConfiguredEnemy(regularState, 0, { unitId: "enemy-sleep-regular", name: "Sleep Dummy", hp: 999 })];

  const regularResult = withFixedRandom(0.5, () => step(regularState, { type: "RUN_TICK", dt: 0 }));
  const regularEnemy = regularResult.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-sleep-regular");
  assert.ok(
    regularResult.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Slumber" && event.casterId === regularKoro.id,
    ),
    "[CD] expected Koro to cast Slumber in the regular-target test",
  );
  assert.equal(regularEnemy?.ailment?.type, "sleep", "[CD] regular enemy target should allow sleep at the 60% rate");
  assert.equal(regularResult.state.resultSummary.sleepAttemptCount, 1, "[CD] regular sleep success should record one attempt");
  assert.equal(regularResult.state.resultSummary.sleepSuccessCount, 1, "[CD] regular sleep success should record one success");
  assert.equal(regularResult.state.resultSummary.sleepChanceFailedCount, 0, "[CD] regular sleep success should not record a chance failure");

  const eliteState = withSeed(575801, () => createRunningState("wayfinder"));
  const [eliteKoro] = setParty(eliteState, ["trick_scout_koro"]);
  if (!eliteKoro) {
    throw new Error("[CD] sleep elite setup failed: missing Koro");
  }
  eliteState.battleStatus = "running";
  eliteState.wave = 10;
  eliteState.battleTier = "elite";
  eliteState.battlesThisWave = 1;
  eliteKoro.ct = 1.1;
  eliteKoro.mp = eliteKoro.mpMax;
  eliteKoro.spellIds = ["Slumber"];
  eliteState.enemyUnits = [createConfiguredEnemy(eliteState, 0, { unitId: "enemy-sleep-elite", name: "Elite Dummy", hp: 999 })];

  const eliteResult = withFixedRandom(0.5, () => step(eliteState, { type: "RUN_TICK", dt: 0 }));
  const eliteEnemy = eliteResult.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-sleep-elite");
  assert.equal(eliteEnemy?.ailment, null, "[CD] elite enemy target should only allow the 40% sleep rate");
  assert.ok(
    eliteResult.events.some(
      (event) =>
        event.type === "AILMENT_APPLIED" &&
        event.sourceId === eliteKoro.id &&
        event.targetId === "enemy-sleep-elite" &&
        event.ailment === "sleep" &&
        event.success === false &&
        event.reason === "chance_failed",
    ),
    "[CD] elite enemy target should emit chance_failed when sleep misses its 40% roll",
  );
}

function testEnemySleepChanceFailureTracksRawCounters(): void {
  const state = withSeed(575802, () => createRunningState("wayfinder"));
  const [tobo] = setParty(state, ["physical_scout_tobo"]);
  if (!tobo) {
    throw new Error("[CE] enemy sleep failure setup failed: missing Tobo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  tobo.ct = 0.1;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-sleep-fail", ["sleep"], 1.1)];

  const result = withFixedRandom(0.99, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const nextTobo = result.state.gms.find((gm) => gm.id === tobo.id);
  assert.equal(nextTobo?.ailment, null, "[CE] failed sleep chance should not inflict sleep");
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "AILMENT_APPLIED" &&
        event.targetId === tobo.id &&
        event.ailment === "sleep" &&
        event.success === false &&
        event.reason === "chance_failed",
    ),
    "[CE] expected chance_failed event for a missed sleep application",
  );
  assert.equal(result.state.resultSummary.sleepAttemptCount, 1, "[CE] failed sleep should record an attempt");
  assert.equal(result.state.resultSummary.sleepSuccessCount, 0, "[CE] failed sleep should not record a success");
  assert.equal(result.state.resultSummary.sleepChanceFailedCount, 1, "[CE] failed sleep should record a chance failure");
  assert.equal(result.state.resultSummary.ailmentsSuffered, 0, "[CE] failed sleep should not increment ailments suffered");
  assert.equal(result.state.resultSummary.ailmentsInflicted, 0, "[CE] enemy sleep failure should not increment ailments inflicted");
}

function testSleepChanceRunsAfterWardAndExistingAilmentChecks(): void {
  const wardState = withSeed(575803, () => createRunningState("wayfinder"));
  const [wardLuma] = setParty(wardState, ["mystic_healer_luma"]);
  if (!wardLuma) {
    throw new Error("[CF] ward ordering setup failed: missing Luma");
  }
  wardState.battleStatus = "running";
  wardState.wave = 7;
  wardLuma.ct = 0.1;
  wardLuma.ward = { ailmentKinds: "all", remainingTurns: 2, sourceGmId: null, sourceSpellId: "Ward" };
  wardState.enemyUnits = [createAilmentEnemy(wardState, "enemy-sleep-ward", ["sleep"], 1.1)];

  const blockedResult = withFixedRandom(0.0, () => step(wardState, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    blockedResult.events.some(
      (event) => event.type === "AILMENT_APPLIED" && event.targetId === wardLuma.id && !event.success && event.reason === "blocked_by_ward",
    ),
    "[CF] ward should block sleep before any chance roll",
  );
  assert.equal(blockedResult.state.resultSummary.sleepAttemptCount, 0, "[CF] ward-blocked sleep should not record a chance attempt");

  const occupiedState = withSeed(575804, () => createRunningState("wayfinder"));
  const [occupiedTobo] = setParty(occupiedState, ["physical_scout_tobo"]);
  if (!occupiedTobo) {
    throw new Error("[CF] existing-ailment ordering setup failed: missing Tobo");
  }
  occupiedState.battleStatus = "running";
  occupiedState.wave = 7;
  occupiedTobo.ct = 0.1;
  occupiedTobo.ailment = { type: "poison", remainingTurns: 2 };
  occupiedState.enemyUnits = [createAilmentEnemy(occupiedState, "enemy-sleep-occupied", ["sleep"], 1.1)];

  const occupiedResult = withFixedRandom(0.0, () => step(occupiedState, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    occupiedResult.events.some(
      (event) =>
        event.type === "AILMENT_APPLIED" &&
        event.targetId === occupiedTobo.id &&
        !event.success &&
        event.reason === "already_has_ailment",
    ),
    "[CF] existing ailment should reject sleep before any chance roll",
  );
  assert.equal(occupiedResult.state.resultSummary.sleepAttemptCount, 0, "[CF] already-occupied sleep should not record a chance attempt");
}

function testEnemySleepStillUsesRegularRateOnEliteBattleForCompanionTargets(): void {
  const state = withSeed(575805, () => createRunningState("wayfinder"));
  const [tobo] = setParty(state, ["physical_scout_tobo"]);
  if (!tobo) {
    throw new Error("[CG] elite battle sleep target setup failed: missing Tobo");
  }
  state.battleStatus = "running";
  state.wave = 10;
  state.battleTier = "elite";
  state.battlesThisWave = 1;
  tobo.ct = 0.1;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-sleep-elite-gm", ["sleep"], 1.1)];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const nextTobo = result.state.gms.find((gm) => gm.id === tobo.id);
  assert.equal(nextTobo?.ailment?.type, "sleep", "[CG] companion targets should keep the regular 60% sleep rate even in elite battles");
  assert.equal(result.state.resultSummary.sleepAttemptCount, 1, "[CG] elite-battle companion sleep should record one attempt");
  assert.equal(result.state.resultSummary.sleepSuccessCount, 1, "[CG] elite-battle companion sleep should still succeed at 0.5");
  assert.equal(result.state.resultSummary.sleepChanceFailedCount, 0, "[CG] elite-battle companion sleep success should not record a failure");
}

function testPoisonAndSilenceBypassSleepChanceRule(): void {
  const poisonState = withSeed(575806, () => createRunningState("wayfinder"));
  const [poisonTobo] = setParty(poisonState, ["physical_scout_tobo"]);
  if (!poisonTobo) {
    throw new Error("[CH] poison setup failed: missing Tobo");
  }
  poisonState.battleStatus = "running";
  poisonState.wave = 7;
  poisonTobo.ct = 0.1;
  poisonState.enemyUnits = [createAilmentEnemy(poisonState, "enemy-poison-direct", ["poison"], 1.1)];

  const poisonResult = withFixedRandom(0.99, () => step(poisonState, { type: "RUN_TICK", dt: 0 }));
  assert.equal(
    poisonResult.state.gms.find((gm) => gm.id === poisonTobo.id)?.ailment?.type,
    "poison",
    "[CH] poison should remain unaffected by the sleep-only chance rule",
  );
  assert.equal(poisonResult.state.resultSummary.sleepAttemptCount, 0, "[CH] poison should not affect sleep attempt counters");

  const silenceState = withSeed(575807, () => createRunningState("wayfinder"));
  const [silenceTobo] = setParty(silenceState, ["physical_scout_tobo"]);
  if (!silenceTobo) {
    throw new Error("[CH] silence setup failed: missing Tobo");
  }
  silenceState.battleStatus = "running";
  silenceState.wave = 7;
  silenceTobo.ct = 0.1;
  silenceState.enemyUnits = [createAilmentEnemy(silenceState, "enemy-silence-direct", ["silence"], 1.1)];

  const silenceResult = withFixedRandom(0.99, () => step(silenceState, { type: "RUN_TICK", dt: 0 }));
  assert.equal(
    silenceResult.state.gms.find((gm) => gm.id === silenceTobo.id)?.ailment?.type,
    "silence",
    "[CH] silence should remain unaffected by the sleep-only chance rule",
  );
  assert.equal(silenceResult.state.resultSummary.sleepAttemptCount, 0, "[CH] silence should not affect sleep attempt counters");
}

function testSilenceOneTurnBlocksNextNativeSpellThenExpiresAtTurnEnd(): void {
  const state = withSeed(575808, () => createRunningState("wayfinder"));
  const [runo] = setParty(state, ["mystic_caster_runo"]);
  if (!runo) {
    throw new Error("[DA] silence 1T setup failed: missing Runo");
  }
  state.inventory = [];
  setCarriageCards(state, runo.id, [null, null, null, null]);
  state.battleStatus = "running";
  state.wave = 1;
  runo.ct = 1.1;
  runo.mp = runo.mpMax;
  runo.spellIds = ["Arc"];
  runo.ailment = { type: "silence", remainingTurns: 1 };
  state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-da", name: "Silence Test Dummy", hp: 999, def: 0, ct: 0, spd: 0.2 })];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const nextRuno = result.state.gms.find((gm) => gm.id === runo.id);
  assert.ok(nextRuno, "[DA] expected Runo after silence 1T turn");
  if (!nextRuno) {
    throw new Error("[DA] missing Runo after silence 1T turn");
  }
  assert.ok(
    !result.events.some((event) => event.type === "SPELL_CAST" && event.casterId === runo.id && event.spellId === "Arc"),
    "[DA] silence 1T should block the next native spell cast",
  );
  assert.equal(nextRuno.ailment, null, "[DA] silence 1T should expire at the end of the target turn");
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "AILMENT_REMOVED" &&
        event.targetKind === "gm" &&
        event.targetId === runo.id &&
        event.ailment === "silence" &&
        event.reason === "expired",
    ),
    "[DA] silence 1T should emit an expired removal event at turn end",
  );
}

function testStageAndWardDecayAtTurnEnd(): void {
  const state = withSeed(575809, () => createRunningState("wayfinder"));
  const [garo] = setParty(state, ["physical_striker_garo"]);
  if (!garo) {
    throw new Error("[DB] stage/ward setup failed: missing Garo");
  }
  state.inventory = [];
  setCarriageCards(state, garo.id, [null, null, null, null]);
  state.battleStatus = "running";
  state.wave = 1;
  garo.ct = 1.1;
  garo.spellIds = [];
  garo.stages.atk = 1;
  garo.stageTimers.atk = 1;
  garo.ward = { ailmentKinds: "all", remainingTurns: 1 };
  state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-db", name: "Duration Dummy", hp: 999, def: 0, ct: 0, spd: 0.2 })];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  const damageEvent = result.events.find(
    (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
      event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
  );
  assert.ok(nextGaro, "[DB] expected Garo after turn-end decay test");
  if (!nextGaro) {
    throw new Error("[DB] missing Garo after turn-end decay test");
  }
  assert.equal(damageEvent?.amount, 26, "[DB] stage buff should stay active through the acting turn");
  assert.equal(nextGaro.stages.atk, 0, "[DB] stage buff should clear at the end of the target turn");
  assert.equal(nextGaro.stageTimers.atk, 0, "[DB] stage timer should reach 0 at the end of the target turn");
  assert.equal(nextGaro.ward, null, "[DB] ward should clear at the end of the target turn");
}

function testSleepThreeTurnsDecayAtTurnEnd(): void {
  let state = withSeed(575810, () => createRunningState("wayfinder"));
  const [garo] = setParty(state, ["physical_striker_garo"]);
  if (!garo) {
    throw new Error("[DC] sleep 3T setup failed: missing Garo");
  }
  state.inventory = [];
  setCarriageCards(state, garo.id, ["warrior_rank1", null, null, null]);
  state.battleStatus = "running";
  state.wave = 1;
  garo.spellIds = [];
  garo.ailment = { type: "sleep", remainingTurns: 3 };
  state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-dc", name: "Sleep Duration Dummy", hp: 999, def: 0, ct: 0, spd: 0.2 })];

  for (const [index, expectedRemaining] of [2, 1, null].entries()) {
    const actor = state.gms.find((gm) => gm.id === garo.id);
    if (!actor) {
      throw new Error(`[DC] missing Garo before sleep turn ${index + 1}`);
    }
    actor.ct = 1.1;
    const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
    const nextActor = result.state.gms.find((gm) => gm.id === garo.id);
    assert.ok(
      result.events.some((event) => event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.reason === "sleep"),
      `[DC] sleep turn ${index + 1} should still skip the native action`,
    );
    if (expectedRemaining == null) {
      assert.equal(nextActor?.ailment, null, "[DC] sleep should expire after the third target turn end");
    } else {
      assert.equal(nextActor?.ailment?.type, "sleep", `[DC] sleep should remain active after turn ${index + 1}`);
      assert.equal(
        nextActor?.ailment?.remainingTurns,
        expectedRemaining,
        `[DC] sleep should decrement to ${expectedRemaining} at the end of turn ${index + 1}`,
      );
    }
    state = result.state;
  }

  const actor = state.gms.find((gm) => gm.id === garo.id);
  if (!actor) {
    throw new Error("[DC] missing Garo before post-sleep turn");
  }
  actor.ct = 1.1;
  const postSleep = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    !postSleep.events.some((event) => event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.reason === "sleep"),
    "[DC] sleep should stop skipping actions once the third target turn has ended",
  );
}

function testHunterTier4RandomAilmentAppliesPerTarget(): void {
  const state = withSeed(575811, () => createRunningState("wayfinder"));
  const [noro] = setParty(state, ["trick_debuffer_noro"]);
  if (!noro) {
    throw new Error("[DD] hunter ailment setup failed: missing Noro");
  }
  state.battleStatus = "running";
  state.wave = 7;
  state.battleTier = "normal";
  noro.ct = 1.1;
  noro.mp = 0;
  noro.spellIds = [];
  setCarriageCards(state, noro.id, ["fixer_rank1", "fixer_rank1", "fixer_rank1", "fixer_rank1"]);
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, { unitId: "enemy-dd-a", name: "Target A", hp: 999, ct: 0.4, spd: 0.8 }),
    createConfiguredEnemy(state, 1, { unitId: "enemy-dd-b", name: "Target B", hp: 999, ct: 0.1, spd: 0.7 }),
  ];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const ailmentEvents = result.events.filter(
    (event): event is Extract<(typeof result.events)[number], { type: "AILMENT_APPLIED" }> =>
      event.type === "AILMENT_APPLIED" &&
      event.sourceId === noro.id &&
      event.targetKind === "enemy" &&
      (event.ailment === "sleep" || event.ailment === "poison" || event.ailment === "silence"),
  );
  assert.equal(ailmentEvents.length, 2, "[DD] Hunter 4-chain should apply one ailment roll to each enemy");
  assert.ok(
    ailmentEvents.every((event) => event.success),
    "[DD] Hunter 4-chain should succeed on deterministic sleep rolls",
  );
  assert.ok(
    ailmentEvents.every((event) => event.ailment === "sleep"),
    "[DD] fixed random should resolve Hunter 4-chain to sleep for each target",
  );
}

function testBindDecaysAtTargetTurnEndAndPoisonStillTicks(): void {
  const state = withSeed(575812, () => createRunningState("wayfinder"));
  const [garo] = setParty(state, ["physical_striker_garo"]);
  if (!garo) {
    throw new Error("[DE] bind decay setup failed: missing Garo");
  }
  state.inventory = [];
  setCarriageCards(state, garo.id, [null, null, null, null]);
  state.battleStatus = "running";
  state.wave = 7;
  garo.ct = 0.1;
  garo.spellIds = [];
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: "enemy-de",
      name: "Bind Dummy",
      hp: 50,
      def: 0,
      ct: 1.1,
      spd: 0.9,
      bind: { remainingTurns: 2 },
      ailment: { type: "poison", remainingTurns: 2 },
    }),
  ];

  const firstTurn = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const afterFirst = firstTurn.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-de");
  assert.ok(afterFirst, "[DE] expected bind dummy after first bound turn");
  if (!afterFirst) {
    throw new Error("[DE] missing bind dummy after first bound turn");
  }
  assert.ok(
    firstTurn.events.some(
      (event) =>
        event.type === "AILMENT_TICK" &&
        event.targetKind === "enemy" &&
        event.targetId === "enemy-de" &&
        event.ailment === "poison",
    ),
    "[DE] poison tick should still happen while target is bound",
  );
  assert.ok(
    firstTurn.events.some(
      (event) =>
        event.type === "TURN_SKIPPED" &&
        event.unitKind === "enemy" &&
        event.unitId === "enemy-de" &&
        event.reason === "bind",
    ),
    "[DE] bind should skip the bound enemy turn",
  );
  assert.equal(afterFirst.bind?.remainingTurns, 1, "[DE] bind should decrement at target turn end");
  assert.equal(afterFirst.ailment?.remainingTurns, 1, "[DE] poison duration should also decrement at target turn end");

  afterFirst.ct = 1.1;
  const secondTurn = withFixedRandom(0.5, () => step(firstTurn.state, { type: "RUN_TICK", dt: 0 }));
  const afterSecond = secondTurn.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-de");
  assert.ok(afterSecond, "[DE] expected bind dummy after second bound turn");
  if (!afterSecond) {
    throw new Error("[DE] missing bind dummy after second bound turn");
  }
  assert.equal(afterSecond.bind, null, "[DE] bind should expire after the second target turn end");
  assert.ok(
    secondTurn.events.some(
      (event) =>
        event.type === "BIND_REMOVED" && event.targetKind === "enemy" && event.targetId === "enemy-de",
    ),
    "[DE] bind expiry should emit BIND_REMOVED",
  );
}

function testTrapperBindCoexistsWithAilmentsAndIgnoresWard(): void {
  const state = withSeed(575813, () => createRunningState("wayfinder"));
  const [noro] = setParty(state, ["trick_debuffer_noro"]);
  if (!noro) {
    throw new Error("[DF] bind coexistence setup failed: missing Noro");
  }
  state.battleStatus = "running";
  state.wave = 7;
  noro.ct = 1.1;
  noro.mp = 0;
  noro.spellIds = [];
  setCarriageCards(state, noro.id, ["trapper_rank3", "trapper_rank3", "trapper_rank3", "trapper_rank3"]);
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, {
      unitId: "enemy-bind-poison",
      name: "Poison Target",
      hp: 999,
      ct: 0.5,
      spd: 0.9,
      ailment: { type: "poison", remainingTurns: 2 },
      ward: { ailmentKinds: "all", remainingTurns: 2 },
    }),
    createConfiguredEnemy(state, 1, {
      unitId: "enemy-bind-silence",
      name: "Silence Target",
      hp: 999,
      ct: 0.3,
      spd: 0.8,
      ailment: { type: "silence", remainingTurns: 2 },
    }),
    createConfiguredEnemy(state, 2, {
      unitId: "enemy-bind-sleep",
      name: "Sleep Target",
      hp: 999,
      ct: 0.1,
      spd: 0.7,
      ailment: { type: "sleep", remainingTurns: 2 },
      ward: { ailmentKinds: "all", remainingTurns: 2 },
    }),
  ];

  const result = withFixedRandom(0.1, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const poisonTarget = result.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-bind-poison");
  const silenceTarget = result.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-bind-silence");
  const sleepTarget = result.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-bind-sleep");
  assert.ok(poisonTarget && silenceTarget && sleepTarget, "[DF] expected all bind targets after trapper 4-chain");
  if (!poisonTarget || !silenceTarget || !sleepTarget) {
    throw new Error("[DF] missing trapper bind targets after 4-chain");
  }

  assert.equal(poisonTarget.bind?.remainingTurns, 3, "[DF] bind should coexist with poison");
  assert.equal(poisonTarget.ailment?.type, "poison", "[DF] poison should remain while bind is applied");
  assert.equal(poisonTarget.ward?.remainingTurns, 2, "[DF] bind should not consume Ward");

  assert.equal(silenceTarget.bind?.remainingTurns, 3, "[DF] bind should coexist with silence");
  assert.equal(silenceTarget.ailment?.type, "silence", "[DF] silence should remain while bind is applied");

  assert.equal(sleepTarget.bind?.remainingTurns, 3, "[DF] bind should coexist with sleep");
  assert.equal(sleepTarget.ailment?.type, "sleep", "[DF] sleep should remain while bind is applied");
  assert.equal(sleepTarget.ward?.remainingTurns, 2, "[DF] bind should bypass Ward even on a sleeping target");
}

function testCleanseAndMedicDoNotRemoveBind(): void {
  const cleanseState = withSeed(575814, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(cleanseState, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[DG] bind-cleanse setup failed: missing Pico or Garo");
  }
  cleanseState.battleStatus = "running";
  cleanseState.wave = 7;
  pico.ct = 1.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Cleanse"];
  garo.ct = 0.1;
  garo.ailment = { type: "poison", remainingTurns: 2 };
  garo.bind = { remainingTurns: 2 };
  cleanseState.enemyUnits = [createAilmentEnemy(cleanseState, "enemy-dg-cleanse", [], 0)];

  const cleanseResult = step(cleanseState, { type: "RUN_TICK", dt: 0 });
  const cleansedGaro = cleanseResult.state.gms.find((gm) => gm.id === garo.id);
  assert.equal(cleansedGaro?.ailment, null, "[DG] Cleanse should still remove ailments");
  assert.equal(cleansedGaro?.bind?.remainingTurns, 2, "[DG] Cleanse should not remove bind");

  const medicState = withSeed(575815, () => createRunningState("wayfinder"));
  const [medic, ally] = setParty(medicState, ["support_healer_pico", "physical_striker_garo"]);
  if (!medic || !ally) {
    throw new Error("[DG] bind-medic setup failed: missing medic caster or ally");
  }
  medicState.inventory = [];
  setCarriageCards(medicState, medic.id, ["medic_rank3", null, null, null]);
  medicState.battleStatus = "running";
  medicState.wave = 7;
  medic.ct = 1.1;
  medic.mp = 0;
  medic.spellIds = [];
  ally.ct = 0.1;
  ally.ailment = { type: "silence", remainingTurns: 2 };
  ally.bind = { remainingTurns: 2 };
  medicState.enemyUnits = [createAilmentEnemy(medicState, "enemy-dg-medic", [], 0)];

  const medicResult = withFixedRandom(0.5, () => step(medicState, { type: "RUN_TICK", dt: 0 }));
  const treatedAlly = medicResult.state.gms.find((gm) => gm.id === ally.id);
  assert.ok(
    medicResult.events.some(
      (event) => event.type === "CARD_PLAYED" && event.gmId === medic.id && event.cardId === "medic_rank3",
    ),
    "[DG] Medic card should resolve during the test turn",
  );
  assert.equal(treatedAlly?.ailment, null, "[DG] Medic card should still remove ailments");
  assert.equal(treatedAlly?.bind?.remainingTurns, 2, "[DG] Medic card should not remove bind");
}

function testBindSkipStillResolvesGmCardsAndUsesTrapCopy(): void {
  const state = withSeed(575816, () => createRunningState("wayfinder"));
  const [garo] = setParty(state, ["physical_striker_garo"]);
  if (!garo) {
    throw new Error("[DH] bind skip setup failed: missing Garo");
  }
  state.inventory = [];
  setCarriageCards(state, garo.id, ["warrior_rank1", null, null, null]);
  state.battleStatus = "running";
  state.wave = 7;
  garo.ct = 1.1;
  garo.spellIds = [];
  garo.bind = { remainingTurns: 1 };
  state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-dh", name: "Bind Dummy", hp: 999, def: 0, ct: 0, spd: 0.2 })];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.unitId === garo.id && event.reason === "bind",
    ),
    "[DH] bind should skip the GM native action",
  );
  assert.ok(
    result.events.some((event) => event.type === "CARD_PLAYED" && event.gmId === garo.id && event.cardId === "warrior_rank1"),
    "[DH] bind should not stop the GM deck step",
  );
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.sourceId === garo.id && event.targetKind === "enemy",
    ),
    "[DH] bound GM should still resolve card damage",
  );

  const skipText = formatBattleEvent(
    { type: "TURN_SKIPPED", unitKind: "gm", unitId: garo.id, reason: "bind" },
    "ja",
    { gms: result.state.gms },
  );
  assert.match(skipText, /^コンパニオン1 .* は罠によって行動できない！$/, "[DH] bind skip log should use trap wording");
}

function testCleanseSuccessCountsAllyTargets(): void {
  const state = withSeed(454545, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[T] cleanse-ally setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Cleanse"];
  garo.ct = 0.1;
  garo.ailment = { type: "poison", remainingTurns: 2 };
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cleanse-ally", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Cleanse" && event.casterId === pico.id),
    "[T] expected Pico to cast Cleanse on the afflicted ally",
  );
  assert.equal(result.state.gms.find((gm) => gm.id === garo.id)?.ailment, null, "[T] expected ally ailment to be removed");
  const picoSummary = result.state.resultSummary.gmStats[pico.id];
  assert.ok(picoSummary, "[T] expected a result row for Pico after ally cleanse");
  if (!picoSummary) {
    throw new Error("[T] missing result row for Pico after ally cleanse");
  }
  assert.equal(picoSummary.cleanseSuccessCount, 1, "[T] expected ally cleanse success to increment cleanseSuccessCount");
  assert.equal(picoSummary.selfCleanseSuccessCount, 0, "[T] ally cleanse should not increment selfCleanseSuccessCount");
  assert.equal(picoSummary.allyCleanseSuccessCount, 1, "[T] ally cleanse should increment allyCleanseSuccessCount");
}

function testCleanseSuccessCountsSelfTargets(): void {
  const state = withSeed(464646, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[U] cleanse-self setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Cleanse"];
  pico.ailment = { type: "poison", remainingTurns: 2 };
  garo.ct = 0.1;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cleanse-self", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Cleanse" && event.casterId === pico.id),
    "[U] expected Pico to cast Cleanse on self",
  );
  assert.equal(result.state.gms.find((gm) => gm.id === pico.id)?.ailment, null, "[U] expected self ailment to be removed");
  const picoSummary = result.state.resultSummary.gmStats[pico.id];
  assert.ok(picoSummary, "[U] expected a result row for Pico after self cleanse");
  if (!picoSummary) {
    throw new Error("[U] missing result row for Pico after self cleanse");
  }
  assert.equal(picoSummary.cleanseSuccessCount, 1, "[U] expected self cleanse success to increment cleanseSuccessCount");
  assert.equal(picoSummary.selfCleanseSuccessCount, 1, "[U] self cleanse should increment selfCleanseSuccessCount");
  assert.equal(picoSummary.allyCleanseSuccessCount, 0, "[U] self cleanse should not increment allyCleanseSuccessCount");
}

function testNoOpCleanseDoesNotIncrementCounts(): void {
  const state = withSeed(474747, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[V] no-op cleanse setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.mp = pico.mpMax;
  pico.spellIds = ["Cleanse"];
  garo.ct = 0.1;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cleanse-noop", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    !result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Cleanse" && event.casterId === pico.id),
    "[V] expected Cleanse to stay unused when no ally has an ailment",
  );
  const picoSummary = result.state.resultSummary.gmStats[pico.id];
  assert.equal(picoSummary?.cleanseSuccessCount ?? 0, 0, "[V] no-op cleanse path should keep cleanseSuccessCount at 0");
  assert.equal(
    picoSummary?.selfCleanseSuccessCount ?? 0,
    0,
    "[V] no-op cleanse path should keep selfCleanseSuccessCount at 0",
  );
  assert.equal(
    picoSummary?.allyCleanseSuccessCount ?? 0,
    0,
    "[V] no-op cleanse path should keep allyCleanseSuccessCount at 0",
  );
}

function testMightTargetCountsTrackSuccessfulRefreshes(): void {
  const state = withSeed(484848, () => createRunningState("wayfinder"));
  const [bibi, garo] = setParty(state, ["support_buffer_bibi", "physical_striker_garo"]);
  if (!bibi || !garo) {
    throw new Error("[W] might-target setup failed: missing Bibi or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  bibi.ct = 1.1;
  bibi.mp = bibi.mpMax;
  bibi.spellIds = ["Might"];
  garo.ct = 0.1;
  state.enemyUnits = [createAilmentEnemy(state, "enemy-might-targets", [], 0)];

  const firstCast = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    firstCast.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Might" && event.targetIds.includes(garo.id),
    ),
    "[W] expected the first Might cast to target Garo",
  );

  const firstBibi = firstCast.state.gms.find((gm) => gm.id === bibi.id);
  const firstGaro = firstCast.state.gms.find((gm) => gm.id === garo.id);
  if (!firstBibi || !firstGaro) {
    throw new Error("[W] missing party members after the first Might cast");
  }
  firstBibi.ct = 1.1;
  firstBibi.mp = firstBibi.mpMax;
  firstGaro.ct = 0.1;
  firstGaro.stages.atk = 1;
  firstGaro.stageTimers.atk = 1;
  firstCast.state.battleStatus = "running";
  const secondCast = step(firstCast.state, { type: "RUN_TICK", dt: 0 });
  const bibiSummary = secondCast.state.resultSummary.gmStats[bibi.id];
  assert.ok(bibiSummary, "[W] expected a result row for Bibi after Might casts");
  if (!bibiSummary) {
    throw new Error("[W] missing result row for Bibi after Might casts");
  }
  assert.equal(
    bibiSummary.mightTargetCounts[garo.id],
    2,
    "[W] expected successful Might refresh casts to increment target counts",
  );
}

function testAegisTargetCountsTrackSuccessfulRefreshes(): void {
  const state = withSeed(494949, () => createRunningState("wayfinder"));
  const [toma] = setParty(state, ["support_tank_toma"]);
  if (!toma) {
    throw new Error("[X] aegis-target setup failed: missing Toma");
  }
  state.battleStatus = "running";
  state.wave = 7;
  toma.ct = 1.1;
  toma.mp = toma.mpMax;
  toma.spellIds = ["Aegis"];
  state.enemyUnits = [
    { ...createAilmentEnemy(state, "enemy-aegis-focus-1", [], 0), lastTargetGmId: toma.id },
    { ...createAilmentEnemy(state, "enemy-aegis-focus-2", [], 0), lastTargetGmId: toma.id },
  ];

  const firstCast = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    firstCast.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Aegis" && event.targetIds.includes(toma.id),
    ),
    "[X] expected the first Aegis cast to target Toma",
  );

  const firstToma = firstCast.state.gms.find((gm) => gm.id === toma.id);
  if (!firstToma) {
    throw new Error("[X] missing Toma after the first Aegis cast");
  }
  assert.equal(firstToma.shieldUntilAct, false, "[X] Aegis should not grant Brace/shieldUntilAct");
  assert.equal(firstToma.stages.def, 1, "[X] expected the first Aegis cast to grant DEF stage +1");
  firstToma.stages.def = 0;
  firstToma.stageTimers.def = 0;
  firstToma.ct = 1.1;
  firstToma.mp = firstToma.mpMax;
  firstCast.state.battleStatus = "running";
  const secondCast = step(firstCast.state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    secondCast.events.some(
      (event) => event.type === "SPELL_CAST" && event.spellId === "Aegis" && event.targetIds.includes(toma.id),
    ),
    "[X] expected the second successful Aegis cast to target Toma again after the prior stage expired",
  );
  const tomaSummary = secondCast.state.resultSummary.gmStats[toma.id];
  assert.ok(tomaSummary, "[X] expected a result row for Toma after Aegis casts");
  if (!tomaSummary) {
    throw new Error("[X] missing result row for Toma after Aegis casts");
  }
  assert.equal(
    tomaSummary.aegisTargetCounts[toma.id],
    2,
    "[X] expected successful Aegis refresh casts to increment target counts",
  );
}

function testAllCardFamiliesResolveWhileAsleep(): void {
  const cardCases = [
    {
      label: "physical",
      run: () =>
        runSingleCardTurn({
          seed: 760401,
          gmBaseId: "physical_striker_garo",
          cardId: "warrior_rank1",
          gmAilment: { type: "sleep", remainingTurns: 2 },
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) => event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
          ),
          "[CN] sleeping physical card should still deal damage",
        ),
    },
    {
      label: "heal",
      run: () =>
        runSingleCardTurn({
          seed: 760402,
          gmBaseId: "mystic_healer_luma",
          cardId: "priest_rank1",
          gmAilment: { type: "sleep", remainingTurns: 2 },
          gmHpDelta: 20,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "HEAL" && event.sourceKind === "gm" && event.targetKind === "gm"),
          "[CN] sleeping heal card should still restore HP",
        ),
    },
    {
      label: "def",
      run: () =>
        runSingleCardTurn({
          seed: 760403,
          gmBaseId: "support_buffer_bibi",
          cardId: "knight_rank1",
          gmAilment: { type: "sleep", remainingTurns: 2 },
          gmHpDelta: 30,
          enemyCount: 2,
          focusLockedOnActor: true,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) =>
              event.type === "STAGE_CHANGED" &&
              event.targetKind === "gm" &&
              event.stat === "def" &&
              event.delta === 1,
          ),
          "[CN] sleeping defense card should still apply its stage bonus",
        ),
    },
    {
      label: "utility",
      run: () =>
        runSingleCardTurn({
          seed: 760404,
          gmBaseId: "mystic_healer_luma",
          cardId: "cook_rank1",
          gmAilment: { type: "sleep", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) => {
        const nextActor = result.state.gms[0];
        assert.ok((nextActor?.mp ?? 0) > 0, "[CN] sleeping utility card should still restore MP");
      },
    },
    {
      label: "spell",
      run: () =>
        runSingleCardTurn({
          seed: 760405,
          gmBaseId: "mystic_caster_runo",
          cardId: "mage_rank1",
          gmAilment: { type: "sleep", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Arc" && event.mpCost === 0),
          "[CN] sleeping spell card should still cast its borrowed spell payload",
        ),
    },
  ] as const;

  for (const cardCase of cardCases) {
    const run = cardCase.run();
    assert.ok(
      run.result.events.some((event) => event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.reason === "sleep"),
      `[CN] ${cardCase.label} card should still record a sleep skip event`,
    );
    assert.ok(
      run.result.events.some((event) => event.type === "CARD_PLAYED" && event.gmId === run.actorId),
      `[CN] ${cardCase.label} card should still step the deck while asleep`,
    );
    cardCase.assertResult(run.result);
  }
}

function testAllCardFamiliesResolveWhileSilenced(): void {
  const cardCases = [
    {
      label: "physical",
      run: () =>
        runSingleCardTurn({
          seed: 760411,
          gmBaseId: "physical_striker_garo",
          cardId: "warrior_rank1",
          gmAilment: { type: "silence", remainingTurns: 2 },
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) => event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
          ),
          "[CO] silenced physical card should still deal damage",
        ),
    },
    {
      label: "heal",
      run: () =>
        runSingleCardTurn({
          seed: 760412,
          gmBaseId: "mystic_healer_luma",
          cardId: "priest_rank1",
          gmAilment: { type: "silence", remainingTurns: 2 },
          gmHpDelta: 20,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "HEAL" && event.sourceKind === "gm" && event.targetKind === "gm"),
          "[CO] silenced heal card should still restore HP",
        ),
    },
    {
      label: "def",
      run: () =>
        runSingleCardTurn({
          seed: 760413,
          gmBaseId: "support_buffer_bibi",
          cardId: "knight_rank1",
          gmAilment: { type: "silence", remainingTurns: 2 },
          gmHpDelta: 30,
          enemyCount: 2,
          focusLockedOnActor: true,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) =>
              event.type === "STAGE_CHANGED" &&
              event.targetKind === "gm" &&
              event.stat === "def" &&
              event.delta === 1,
          ),
          "[CO] silenced defense card should still apply its stage bonus",
        ),
    },
    {
      label: "utility",
      run: () =>
        runSingleCardTurn({
          seed: 760414,
          gmBaseId: "mystic_healer_luma",
          cardId: "cook_rank1",
          gmAilment: { type: "silence", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) => {
        const nextActor = result.state.gms[0];
        assert.ok((nextActor?.mp ?? 0) > 0, "[CO] silenced utility card should still restore MP");
      },
    },
    {
      label: "spell",
      run: () =>
        runSingleCardTurn({
          seed: 760415,
          gmBaseId: "mystic_caster_runo",
          cardId: "mage_rank1",
          gmAilment: { type: "silence", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Arc" && event.mpCost === 0),
          "[CO] silenced spell card should still cast its borrowed spell payload",
        ),
    },
  ] as const;

  for (const cardCase of cardCases) {
    const run = cardCase.run();
    assert.ok(
      run.result.events.some((event) => event.type === "CARD_PLAYED" && event.gmId === run.actorId),
      `[CO] ${cardCase.label} card should still step the deck while silenced`,
    );
    cardCase.assertResult(run.result);
  }
}

function testAllCardFamiliesResolveWhilePoisoned(): void {
  const cardCases = [
    {
      label: "physical",
      run: () =>
        runSingleCardTurn({
          seed: 760421,
          gmBaseId: "physical_striker_garo",
          cardId: "warrior_rank1",
          gmAilment: { type: "poison", remainingTurns: 2 },
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) => event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
          ),
          "[CP] poisoned physical card should still deal damage",
        ),
    },
    {
      label: "heal",
      run: () =>
        runSingleCardTurn({
          seed: 760422,
          gmBaseId: "mystic_healer_luma",
          cardId: "priest_rank1",
          gmAilment: { type: "poison", remainingTurns: 2 },
          gmHpDelta: 20,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "HEAL" && event.sourceKind === "gm" && event.targetKind === "gm"),
          "[CP] poisoned heal card should still restore HP",
        ),
    },
    {
      label: "def",
      run: () =>
        runSingleCardTurn({
          seed: 760423,
          gmBaseId: "support_buffer_bibi",
          cardId: "knight_rank1",
          gmAilment: { type: "poison", remainingTurns: 2 },
          gmHpDelta: 30,
          enemyCount: 2,
          focusLockedOnActor: true,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some(
            (event) =>
              event.type === "STAGE_CHANGED" &&
              event.targetKind === "gm" &&
              event.stat === "def" &&
              event.delta === 1,
          ),
          "[CP] poisoned defense card should still apply its stage bonus",
        ),
    },
    {
      label: "utility",
      run: () =>
        runSingleCardTurn({
          seed: 760424,
          gmBaseId: "mystic_healer_luma",
          cardId: "cook_rank1",
          gmAilment: { type: "poison", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) => {
        const nextActor = result.state.gms[0];
        assert.ok((nextActor?.mp ?? 0) > 0, "[CP] poisoned utility card should still restore MP");
      },
    },
    {
      label: "spell",
      run: () =>
        runSingleCardTurn({
          seed: 760425,
          gmBaseId: "mystic_caster_runo",
          cardId: "mage_rank1",
          gmAilment: { type: "poison", remainingTurns: 2 },
          gmMp: 0,
        }),
      assertResult: (result: ReturnType<typeof step>) =>
        assert.ok(
          result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Arc" && event.mpCost === 0),
          "[CP] poisoned spell card should still cast its borrowed spell payload",
        ),
    },
  ] as const;

  for (const cardCase of cardCases) {
    const run = cardCase.run();
    assert.ok(
      run.result.events.some((event) => event.type === "AILMENT_TICK" && event.ailment === "poison"),
      `[CP] ${cardCase.label} case should still apply poison tick first`,
    );
    assert.ok(
      run.result.events.some((event) => event.type === "CARD_PLAYED" && event.gmId === run.actorId),
      `[CP] ${cardCase.label} card should still step the deck while poisoned`,
    );
    cardCase.assertResult(run.result);
  }
}

function testSleepStillSkipsNormalActionsButRunsDeckStep(): void {
  const run = runSingleCardTurn({
    seed: 760431,
    gmBaseId: "physical_striker_garo",
    cardId: "warrior_rank1",
    gmAilment: { type: "sleep", remainingTurns: 2 },
  });
  const gmDamageEvents = run.result.events.filter(
    (event): event is Extract<(typeof run.result.events)[number], { type: "DAMAGE" }> =>
      event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
  );
  assert.ok(
    run.result.events.some((event) => event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.reason === "sleep"),
    "[CQ] sleep should still register a skipped normal action",
  );
  assert.equal(gmDamageEvents.length, 1, "[CQ] sleep should prevent the normal basic attack while still allowing one card hit");
  assert.ok(
    !run.result.events.some((event) => event.type === "LOG" && /basic hits/i.test(event.message)),
    "[CQ] sleep should suppress basic-hit logs from the normal action path",
  );
}

function testSilenceStillBlocksNativeSpellsButNotSpellCards(): void {
  const run = withSeed(760432, () => {
    const state = createRunningState("wayfinder");
    const [runo] = setParty(state, ["mystic_caster_runo"]);
    if (!runo) {
      throw new Error("[CR] setup failed: missing Runo");
    }
    state.inventory = [];
    setCarriageCards(state, runo.id, ["sage_rank1", null, null, null]);
    runo.spellIds = ["Arc"];
    runo.ct = 1.1;
    runo.mp = runo.mpMax;
    runo.ailment = { type: "silence", remainingTurns: 2 };
    state.battleStatus = "running";
    state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-cr", name: "Silence Dummy", hp: 999, def: 0, ct: 0, spd: 0.2 })];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  assert.ok(
    run.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Ripple" && event.mpCost === 0),
    "[CR] silenced companions should still resolve spell-card payloads",
  );
  assert.ok(
    !run.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Arc"),
    "[CR] silence should still block native companion spell casts",
  );
}

function testSpellCardsIgnoreMpCostsAndSilence(): void {
  const cardCases: Array<{
    cardId: "mage_rank1" | "mage_rank2" | "mage_rank3" | "sage_rank1" | "sage_rank2" | "sage_rank3";
    spellId: "Arc" | "Lance" | "Ray" | "Restore" | "Ripple" | "Gale";
    gmHpDelta?: number;
  }> = [
    { cardId: "mage_rank1", spellId: "Arc" },
    { cardId: "mage_rank2", spellId: "Lance" },
    { cardId: "mage_rank3", spellId: "Ray" },
    { cardId: "sage_rank1", spellId: "Ripple" },
    { cardId: "sage_rank2", spellId: "Restore", gmHpDelta: 40 },
    { cardId: "sage_rank3", spellId: "Gale" },
  ];

  for (const [index, cardCase] of cardCases.entries()) {
    const run = runSingleSpellCardTurn({
      seed: 760100 + index,
      cardId: cardCase.cardId,
      spellId: cardCase.spellId,
      gmMp: 0,
      gmAilment: { type: "silence", remainingTurns: 2 },
      gmHpDelta: cardCase.gmHpDelta ?? 0,
    });
    const actor = run.result.state.gms.find((gm) => gm.id === run.actorId);
    assert.ok(run.castEvent, `[CK] ${cardCase.cardId} should still cast while silenced and at 0 MP`);
    assert.equal(run.castEvent?.mpCost, 0, `[CK] ${cardCase.cardId} should log SPELL_CAST.mpCost=0`);
    assert.equal(actor?.mp, run.actorMpBefore, `[CK] ${cardCase.cardId} should not spend MP when cast from a card`);
  }

  const representative = runSingleSpellCardTurn({
    seed: 760199,
    cardId: "mage_rank3",
    spellId: "Ray",
    gmMp: 0,
    gmAilment: { type: "silence", remainingTurns: 2 },
  });
  const records = buildSimRecordsForStep({
    episodeId: "ck-spell-card-no-mp",
    leaderId: "wayfinder",
    seed: 760199,
    stepIndex: 0,
    action: { type: "RUN_TICK", dt: 0 },
    state: representative.result.state,
    events: representative.result.events,
  });
  const metrics = summarizeEpisode({
    episodeId: "ck-spell-card-no-mp",
    leaderId: "wayfinder",
    seed: 760199,
    finalState: representative.result.state,
    stepCount: 1,
    actionCount: 1,
    actionTrace: [{ type: "RUN_TICK", dt: 0 }],
    boughtCardIds: [],
    policyDiagnostics: [],
    records,
    aborted: false,
    abortReason: null,
    targetWave: representative.result.state.wave,
  });
  assert.equal(metrics.gmMpSpentTotal, 0, "[CK] spell-card casts should not increment gmMpSpentTotal");
}

function testSpellCardsResolveEvenWhenAsleep(): void {
  const cardCases: Array<{
    cardId: "mage_rank1" | "mage_rank2" | "mage_rank3" | "sage_rank1" | "sage_rank2" | "sage_rank3";
    spellId: "Arc" | "Lance" | "Ray" | "Restore" | "Ripple" | "Gale";
    gmHpDelta?: number;
  }> = [
    { cardId: "mage_rank1", spellId: "Arc" },
    { cardId: "mage_rank2", spellId: "Lance" },
    { cardId: "mage_rank3", spellId: "Ray" },
    { cardId: "sage_rank1", spellId: "Ripple" },
    { cardId: "sage_rank2", spellId: "Restore", gmHpDelta: 40 },
    { cardId: "sage_rank3", spellId: "Gale" },
  ];

  for (const [index, cardCase] of cardCases.entries()) {
    const run = runSingleSpellCardTurn({
      seed: 760220 + index,
      cardId: cardCase.cardId,
      spellId: cardCase.spellId,
      gmMp: 0,
      gmAilment: { type: "sleep", remainingTurns: 2 },
      gmHpDelta: cardCase.gmHpDelta ?? 0,
    });
    const actor = run.result.state.gms.find((gm) => gm.id === run.actorId);
    assert.ok(
      run.result.events.some((event) => event.type === "TURN_SKIPPED" && event.unitKind === "gm" && event.reason === "sleep"),
      `[CL] ${cardCase.cardId} should still record the sleep skip event`,
    );
    assert.ok(run.castEvent, `[CL] ${cardCase.cardId} should still resolve its spell payload while asleep`);
    assert.equal(run.castEvent?.mpCost, 0, `[CL] ${cardCase.cardId} should log zero mpCost while asleep`);
    assert.equal(actor?.mp, run.actorMpBefore, `[CL] ${cardCase.cardId} should not spend MP while asleep`);
  }
}

function testSpellCardPayloadUsesActingCompanionInt(): void {
  const lowDamage = runSingleSpellCardTurn({
    seed: 760301,
    cardId: "mage_rank1",
    spellId: "Arc",
    gmInt: 5,
    gmMp: 0,
    gmAilment: { type: "sleep", remainingTurns: 2 },
    enemyCount: 1,
  });
  const highDamage = runSingleSpellCardTurn({
    seed: 760301,
    cardId: "mage_rank1",
    spellId: "Arc",
    gmInt: 25,
    gmMp: 0,
    gmAilment: { type: "sleep", remainingTurns: 2 },
    enemyCount: 1,
  });
  const lowDamageAmount =
    lowDamage.result.events.find(
      (event): event is Extract<(typeof lowDamage.result.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
    )?.amount ?? 0;
  const highDamageAmount =
    highDamage.result.events.find(
      (event): event is Extract<(typeof highDamage.result.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
    )?.amount ?? 0;
  assert.ok(highDamageAmount > lowDamageAmount, "[CM] spell-card damage should scale with the acting companion's INT");

  const lowHeal = runSingleSpellCardTurn({
    seed: 760302,
    cardId: "sage_rank2",
    spellId: "Restore",
    gmInt: 5,
    gmMp: 0,
    gmHpDelta: 60,
    enemyCount: 1,
  });
  const highHeal = runSingleSpellCardTurn({
    seed: 760302,
    cardId: "sage_rank2",
    spellId: "Restore",
    gmInt: 25,
    gmMp: 0,
    gmHpDelta: 60,
    enemyCount: 1,
  });
  const lowHealAmount =
    lowHeal.result.events.find(
      (event): event is Extract<(typeof lowHeal.result.events)[number], { type: "HEAL" }> =>
        event.type === "HEAL" && event.sourceKind === "gm" && event.targetKind === "gm",
    )?.amount ?? 0;
  const highHealAmount =
    highHeal.result.events.find(
      (event): event is Extract<(typeof highHeal.result.events)[number], { type: "HEAL" }> =>
        event.type === "HEAL" && event.sourceKind === "gm" && event.targetKind === "gm",
    )?.amount ?? 0;
  assert.ok(highHealAmount > lowHealAmount, "[CM] spell-card healing should scale with the acting companion's INT");
}

function testSpellSelfHealTracksEffectiveHealingOnly(): void {
  const state = withSeed(505050, () => createRunningState("wayfinder"));
  const [luma] = setParty(state, ["mystic_healer_luma"]);
  if (!luma) {
    throw new Error("[Y] self-heal setup failed: missing Luma");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = ["Cure"];
  luma.hp = Math.max(1, luma.hpMax - 30);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-self-heal", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Cure" && event.targetIds.includes(luma.id)),
    "[Y] expected Luma to cast Cure on self",
  );
  const lumaSummary = result.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[Y] expected a result row for Luma after self-heal");
  if (!lumaSummary) {
    throw new Error("[Y] missing result row for Luma after self-heal");
  }
  assert.equal(lumaSummary.healingDone, 30, "[Y] expected healingDone to use effective healing only");
  assert.equal(lumaSummary.selfHealingDone, 30, "[Y] expected selfHealingDone to use effective healing only");
  assert.equal(lumaSummary.allyHealingDone, 0, "[Y] self-heal should not increment allyHealingDone");
  assert.equal(lumaSummary.spellHealingDone, 30, "[Y] direct heal spell output should increment spellHealingDone");
  assert.equal(lumaSummary.cardHealingDone, 0, "[Y] direct heal spell output should not increment cardHealingDone");
  assert.deepEqual(
    lumaSummary.healTargetMap[luma.id],
    { spell: 30, card: 0 },
    "[Y] healTargetMap should store effective self-healing under sourceKind=spell",
  );
  assert.deepEqual(
    lumaSummary.healTargetCounts[luma.id],
    { spell: 1, card: 0 },
    "[Y] healTargetCounts should increment once for a successful spell self-heal",
  );
  assert.equal(lumaSummary.healingBySpell.Cure, 30, "[Y] healingBySpell should track direct heal spell output");
}

function testSpellAllyHealSplitsSelfVsAllyHealing(): void {
  const state = withSeed(515252, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[Z] ally-heal setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = ["Cure"];
  garo.ct = 0.1;
  garo.hp = Math.max(1, garo.hpMax - 50);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-ally-heal", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Cure" && event.targetIds.includes(garo.id)),
    "[Z] expected Luma to cast Cure on the injured ally",
  );
  const lumaSummary = result.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[Z] expected a result row for Luma after ally-heal");
  if (!lumaSummary) {
    throw new Error("[Z] missing result row for Luma after ally-heal");
  }
  assert.equal(lumaSummary.selfHealingDone, 0, "[Z] ally-heal should not increment selfHealingDone");
  assert.equal(lumaSummary.allyHealingDone, 35, "[Z] expected allyHealingDone to use effective ally healing");
  assert.equal(lumaSummary.spellHealingDone, 35, "[Z] direct ally heal spell output should increment spellHealingDone");
  assert.equal(lumaSummary.cardHealingDone, 0, "[Z] direct ally heal spell output should not increment cardHealingDone");
  assert.deepEqual(
    lumaSummary.healTargetMap[garo.id],
    { spell: 35, card: 0 },
    "[Z] healTargetMap should store effective ally healing under sourceKind=spell",
  );
  assert.deepEqual(
    lumaSummary.healTargetCounts[garo.id],
    { spell: 1, card: 0 },
    "[Z] healTargetCounts should increment for a successful ally spell heal",
  );
  assert.equal(lumaSummary.healingBySpell.Cure, 35, "[Z] healingBySpell should track direct ally heal spells");
}

function testAllHealCountsEachSuccessfulTarget(): void {
  const state = withSeed(525454, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[AA] all-heal setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = ["Renewal"];
  luma.hp = Math.max(1, luma.hpMax - 10);
  garo.ct = 0.1;
  garo.hp = Math.max(1, garo.hpMax - 50);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-all-heal", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.spellId === "Renewal" &&
        event.targetIds.includes(luma.id) &&
        event.targetIds.includes(garo.id),
    ),
    "[AA] expected Renewal to target each living ally",
  );
  const lumaSummary = result.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[AA] expected a result row for Luma after Renewal");
  if (!lumaSummary) {
    throw new Error("[AA] missing result row for Luma after Renewal");
  }
  assert.equal(lumaSummary.selfHealingDone, 10, "[AA] expected Renewal to credit self effective healing");
  assert.equal(lumaSummary.allyHealingDone, 22, "[AA] expected Renewal to credit ally effective healing");
  assert.equal(lumaSummary.spellHealingDone, 32, "[AA] Renewal should sum spell effective healing across targets");
  assert.equal(lumaSummary.cardHealingDone, 0, "[AA] Renewal should not increment cardHealingDone");
  assert.deepEqual(
    lumaSummary.healTargetMap[luma.id],
    { spell: 10, card: 0 },
    "[AA] healTargetMap should record self Renewal output under sourceKind=spell",
  );
  assert.deepEqual(
    lumaSummary.healTargetMap[garo.id],
    { spell: 22, card: 0 },
    "[AA] healTargetMap should record ally Renewal output under sourceKind=spell",
  );
  assert.deepEqual(
    lumaSummary.healTargetCounts[luma.id],
    { spell: 1, card: 0 },
    "[AA] Renewal should increment healTargetCounts for self once under sourceKind=spell",
  );
  assert.deepEqual(
    lumaSummary.healTargetCounts[garo.id],
    { spell: 1, card: 0 },
    "[AA] Renewal should increment healTargetCounts for each healed ally under sourceKind=spell",
  );
  assert.equal(lumaSummary.healingBySpell.Renewal, 32, "[AA] healingBySpell should sum effective Renewal output across targets");
}

function testCardHealDoesNotIncrementHealingBySpell(): void {
  const state = withSeed(535656, () => createRunningState("wayfinder"));
  const [luma] = setParty(state, ["mystic_healer_luma"]);
  if (!luma) {
    throw new Error("[AB] card-heal setup failed: missing Luma");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = 0;
  luma.spellIds = [];
  luma.hp = Math.max(1, luma.hpMax - 40);
  setCarriageCards(state, luma.id, ["sage_rank2"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-card-heal", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Restore" && event.casterId === luma.id),
    "[AB] expected the card path to cast Restore",
  );
  const lumaSummary = result.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[AB] expected a result row for Luma after card-heal");
  if (!lumaSummary) {
    throw new Error("[AB] missing result row for Luma after card-heal");
  }
  assert.equal(lumaSummary.selfHealingDone, 40, "[AB] card heal should still count effective self-healing");
  assert.equal(lumaSummary.spellHealingDone, 0, "[AB] card heal should not increment spellHealingDone");
  assert.equal(lumaSummary.cardHealingDone, 40, "[AB] card heal should increment cardHealingDone");
  assert.deepEqual(
    lumaSummary.healTargetMap[luma.id],
    { spell: 0, card: 40 },
    "[AB] card heal should update healTargetMap under sourceKind=card",
  );
  assert.deepEqual(
    lumaSummary.healTargetCounts[luma.id],
    { spell: 0, card: 1 },
    "[AB] card heal should increment healTargetCounts under sourceKind=card",
  );
  assert.equal(lumaSummary.healingBySpell.Restore ?? 0, 0, "[AB] healingBySpell should exclude card-origin heal casts");
}

function testPriestCardUsesRuntimeSpecialHealing(): void {
  const state = withSeed(535657, () => createRunningState("wayfinder"));
  const [luma] = setParty(state, ["mystic_healer_luma"]);
  if (!luma) {
    throw new Error("[AJ] priest-card setup failed: missing Luma");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.hp = luma.hpMax - 18;
  setCarriageCards(state, luma.id, ["priest_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-priest-card", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "HEAL" && event.sourceId === luma.id && event.targetId === luma.id && event.amount === 15),
    "[AJ] expected priest card to heal self via runtimeSpecial",
  );
  assert.ok(
    !result.events.some((event) => event.type === "SPELL_CAST" && event.casterId === luma.id),
    "[AJ] priest runtimeSpecial path should not emit SPELL_CAST",
  );
  const lumaSummary = result.state.resultSummary.gmStats[luma.id];
  assert.ok(lumaSummary, "[AJ] expected a result row for Luma after priest card heal");
  if (!lumaSummary) {
    throw new Error("[AJ] missing result row for Luma after priest card heal");
  }
  assert.equal(lumaSummary.selfHealingDone, 15, "[AJ] priest runtimeSpecial heal should increment broad selfHealingDone");
  assert.equal(lumaSummary.cardHealingDone, 15, "[AJ] priest runtimeSpecial heal should increment cardHealingDone");
  assert.equal(lumaSummary.spellHealingDone, 0, "[AJ] priest runtimeSpecial heal should not increment spellHealingDone");
  assert.deepEqual(
    lumaSummary.healTargetMap[luma.id],
    { spell: 0, card: 15 },
    "[AJ] priest runtimeSpecial heal should populate source-split healTargetMap as card",
  );
}

function testCookCardUsesMpFlatRestore(): void {
  const state = withSeed(535658, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[AK] cook-card setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = 20;
  luma.mpMax = 100;
  garo.mp = 5;
  garo.mpMax = 100;
  setCarriageCards(state, luma.id, ["cook_rank2"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cook-card", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextLuma = result.state.gms.find((gm) => gm.id === luma.id);
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(nextLuma, "[AK] expected Luma to remain in party after cook card");
  assert.ok(nextGaro, "[AK] expected Garo to remain in party after cook card");
  if (!nextLuma || !nextGaro) {
    throw new Error("[AK] missing ally after cook card");
  }
  assert.equal(nextLuma.mp, 20, "[AK] cook card should not consume the restore when another ally needs it more");
  assert.equal(nextGaro.mp, 25, "[AK] cook card should restore MP to the lowest-MP ally via mpFlat");
  assert.ok(
    !result.events.some((event) => event.type === "SPELL_CAST" && event.casterId === luma.id),
    "[AK] cook card should not emit SPELL_CAST",
  );
}

function testSystemRecoveryDoesNotIncrementSourceHealingMetrics(): void {
  const interBattle = withSeed(545858, () => createRunningState("wayfinder"));
  const [interLuma, interGaro] = setParty(interBattle, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!interLuma || !interGaro) {
    throw new Error("[AC] inter-battle setup failed: missing Luma or Garo");
  }
  interBattle.battleStatus = "running";
  interBattle.wave = 5;
  interBattle.subBattleIndex = 0;
  interBattle.battlesThisWave = 2;
  interLuma.ct = 1.1;
  interLuma.mp = 0;
  interLuma.spellIds = [];
  interLuma.hp = Math.max(1, interLuma.hpMax - 12);
  interGaro.ct = 0.1;
  interGaro.hp = Math.max(1, interGaro.hpMax - 10);
  setSingleWeakEnemy(interBattle, 1);

  const afterInterBattle = step(interBattle, { type: "RUN_TICK", dt: 0 }).state;
  const interLumaSummary = afterInterBattle.resultSummary.gmStats[interLuma.id];
  const interGaroSummary = afterInterBattle.resultSummary.gmStats[interGaro.id];
  assert.ok(interLumaSummary && interGaroSummary, "[AC] expected result rows after inter-battle recovery");
  if (!interLumaSummary || !interGaroSummary) {
    throw new Error("[AC] missing result rows after inter-battle recovery");
  }
  assert.ok(interLumaSummary.healingReceived > 0, "[AC] expected inter-battle recovery to restore Luma HP");
  assert.ok(interGaroSummary.healingReceived > 0, "[AC] expected inter-battle recovery to restore Garo HP");
  assert.equal(interLumaSummary.selfHealingDone, 0, "[AC] inter-battle recovery should not create source selfHealingDone");
  assert.equal(interLumaSummary.allyHealingDone, 0, "[AC] inter-battle recovery should not create source allyHealingDone");
  assert.equal(interLumaSummary.spellHealingDone, 0, "[AC] inter-battle recovery should not create spellHealingDone");
  assert.equal(interLumaSummary.cardHealingDone, 0, "[AC] inter-battle recovery should not create cardHealingDone");
  assert.deepEqual(interLumaSummary.healTargetMap, {}, "[AC] inter-battle recovery should not populate healTargetMap");
  assert.deepEqual(interLumaSummary.healTargetCounts, {}, "[AC] inter-battle recovery should not populate healTargetCounts");
  assert.deepEqual(interLumaSummary.healingBySpell, {}, "[AC] inter-battle recovery should not populate healingBySpell");

  const campRecovery = withSeed(555959, () => createRunningState("wayfinder"));
  const [campLuma, campGaro] = setParty(campRecovery, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!campLuma || !campGaro) {
    throw new Error("[AC] camp-recovery setup failed: missing Luma or Garo");
  }
  campRecovery.battleStatus = "running";
  campRecovery.wave = 5;
  campRecovery.subBattleIndex = 0;
  campRecovery.battlesThisWave = 1;
  campLuma.ct = 1.1;
  campLuma.mp = 0;
  campLuma.spellIds = [];
  campLuma.hp = Math.max(1, campLuma.hpMax - 12);
  campGaro.ct = 0.1;
  campGaro.hp = Math.max(1, campGaro.hpMax - 10);
  setSingleWeakEnemy(campRecovery, 1);

  const afterCampRecovery = step(campRecovery, { type: "RUN_TICK", dt: 0 }).state;
  assert.equal(afterCampRecovery.phase, "camp", "[AC] expected final-sub-battle clear to enter camp");
  const campLumaSummary = afterCampRecovery.resultSummary.gmStats[campLuma.id];
  const campGaroSummary = afterCampRecovery.resultSummary.gmStats[campGaro.id];
  assert.ok(campLumaSummary && campGaroSummary, "[AC] expected result rows after camp recovery");
  if (!campLumaSummary || !campGaroSummary) {
    throw new Error("[AC] missing result rows after camp recovery");
  }
  assert.ok(campLumaSummary.healingReceived > 0, "[AC] expected camp recovery to restore Luma HP");
  assert.ok(campGaroSummary.healingReceived > 0, "[AC] expected camp recovery to restore Garo HP");
  assert.equal(campLumaSummary.selfHealingDone, 0, "[AC] camp recovery should not create source selfHealingDone");
  assert.equal(campLumaSummary.allyHealingDone, 0, "[AC] camp recovery should not create source allyHealingDone");
  assert.equal(campLumaSummary.spellHealingDone, 0, "[AC] camp recovery should not create spellHealingDone");
  assert.equal(campLumaSummary.cardHealingDone, 0, "[AC] camp recovery should not create cardHealingDone");
  assert.deepEqual(campLumaSummary.healTargetMap, {}, "[AC] camp recovery should not populate healTargetMap");
  assert.deepEqual(campLumaSummary.healTargetCounts, {}, "[AC] camp recovery should not populate healTargetCounts");
  assert.deepEqual(campLumaSummary.healingBySpell, {}, "[AC] camp recovery should not populate healingBySpell");
}

function testReviveHealingCountsButDoesNotIncrementHealingBySpell(): void {
  const state = withSeed(566060, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[AD] revive setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.hp = pico.hpMax;
  garo.alive = false;
  garo.participating = false;
  garo.hp = 0;
  setCarriageCards(state, pico.id, ["medic_rank3", "medic_rank3", "medic_rank3", "medic_rank3"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-revive", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "REVIVED" && event.sourceId === pico.id && event.targetId === garo.id),
    "[AD] expected the tier4 medic chain to revive Garo",
  );
  const revivedGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(revivedGaro?.alive && (revivedGaro.hp ?? 0) > 0, "[AD] expected Garo to return with HP after revive");
  const picoSummary = result.state.resultSummary.gmStats[pico.id];
  assert.ok(picoSummary && revivedGaro, "[AD] expected a result row for Pico after revive");
  if (!picoSummary || !revivedGaro) {
    throw new Error("[AD] missing revive result row");
  }
  assert.equal(picoSummary.selfHealingDone, 0, "[AD] revive should not increment selfHealingDone when reviving an ally");
  assert.equal(picoSummary.allyHealingDone, revivedGaro.hp, "[AD] revive should count restored ally HP as allyHealingDone");
  assert.equal(picoSummary.spellHealingDone, 0, "[AD] revive should not increment spellHealingDone");
  assert.equal(picoSummary.cardHealingDone, 0, "[AD] revive should not increment cardHealingDone");
  assert.deepEqual(picoSummary.healTargetMap, {}, "[AD] revive should not populate source-split healTargetMap");
  assert.deepEqual(picoSummary.healTargetCounts, {}, "[AD] revive should not populate source-split healTargetCounts");
  assert.deepEqual(picoSummary.healingBySpell, {}, "[AD] healingBySpell should exclude revive healing");
}

function testCampAutoReviveRestoresDeadCompanionsWithoutSourceSplit(): void {
  const state = withSeed(566061, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[CC] auto-revive setup failed: missing Luma or Garo");
  }

  state.battleStatus = "running";
  state.wave = 6;
  state.subBattleIndex = 0;
  state.battlesThisWave = 1;
  luma.ct = 1.1;
  luma.mp = 0;
  luma.spellIds = [];
  luma.hp = Math.max(1, luma.hpMax - 18);
  garo.alive = false;
  garo.participating = false;
  garo.hp = 0;
  garo.mp = 0;
  garo.ailment = { type: "poison", remainingTurns: 2 };
  garo.ward = { ailmentKinds: "all", remainingTurns: 2, sourceGmId: luma.id };
  garo.guardUntilAct = true;
  garo.shieldUntilAct = true;
  garo.atkDebuffRateUntilAct = 0.2;
  garo.defDebuffDeltaUntilAct = 1;
  garo.bossSourceAtkDebuffRate = 0.2;
  garo.bossSourceAtkDebuffEnemyId = "enemy-source-atk";
  garo.bossSourceDefDebuffRate = 0.2;
  garo.bossSourceDefDebuffEnemyId = "enemy-source-def";
  garo.stages = { atk: -1, def: -2, spd: 1 };
  garo.stageTimers = { atk: 2, def: 3, spd: 1 };
  garo.skipNextAct = true;
  setSingleWeakEnemy(state, 1);

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.equal(result.state.phase, "camp", "[CC] final-sub-battle clear should enter camp");
  const revivedGaro = result.state.gms.find((gm) => gm.id === garo.id);
  const recoveredLuma = result.state.gms.find((gm) => gm.id === luma.id);
  assert.ok(revivedGaro && recoveredLuma, "[CC] expected both companions after camp transition");
  if (!revivedGaro || !recoveredLuma) {
    throw new Error("[CC] missing companions after camp transition");
  }

  assert.ok(result.events.some((event) => event.type === "LOG" && /Camp auto-revive/.test(event.message)), "[CC] expected camp auto-revive log");
  assert.equal(revivedGaro.alive, true, "[CC] dead companion should auto-revive at camp");
  assert.equal(revivedGaro.participating, true, "[CC] auto-revived companion should return to participating");
  assert.equal(revivedGaro.hp, Math.ceil(revivedGaro.hpMax * 0.8), "[CC] auto-revive should restore HP to 80%");
  assert.equal(revivedGaro.mp, revivedGaro.mpMax, "[CC] auto-revive should fully restore MP");
  assert.equal(revivedGaro.ailment, null, "[CC] auto-revive should clear ailment");
  assert.equal(revivedGaro.ward, null, "[CC] auto-revive should clear ward");
  assert.equal(revivedGaro.guardUntilAct, false, "[CC] auto-revive should clear guard");
  assert.equal(revivedGaro.shieldUntilAct, false, "[CC] auto-revive should clear Brace");
  assert.deepEqual(revivedGaro.stages, { atk: 0, def: 0, spd: 0 }, "[CC] auto-revive should reset stages");
  assert.deepEqual(revivedGaro.stageTimers, { atk: 0, def: 0, spd: 0 }, "[CC] auto-revive should reset stage timers");
  assert.deepEqual(revivedGaro.stageContributions, { atk: [], def: [], spd: [] }, "[CC] auto-revive should clear Stage contributions");
  assert.equal(revivedGaro.skipNextAct, false, "[CC] auto-revive should not keep revive lock");
  assert.equal(revivedGaro.atkDebuffRateUntilAct, 0, "[CC] auto-revive should clear legacy atk debuff");
  assert.equal(revivedGaro.defDebuffDeltaUntilAct, 0, "[CC] auto-revive should clear legacy def debuff");
  assert.equal(revivedGaro.bossSourceAtkDebuffRate, 0, "[CC] auto-revive should clear boss atk debuff");
  assert.equal(revivedGaro.bossSourceAtkDebuffEnemyId, null, "[CC] auto-revive should clear boss atk source");
  assert.equal(revivedGaro.bossSourceDefDebuffRate, 0, "[CC] auto-revive should clear boss def debuff");
  assert.equal(revivedGaro.bossSourceDefDebuffEnemyId, null, "[CC] auto-revive should clear boss def source");
  assert.equal(recoveredLuma.hp, recoveredLuma.hpMax, "[CC] living companion should still receive full camp HP recovery");
  assert.equal(recoveredLuma.mp, recoveredLuma.mpMax, "[CC] living companion should still receive full camp MP recovery");

  const garoSummary = result.state.resultSummary.gmStats[garo.id];
  assert.ok(garoSummary, "[CC] expected result row for auto-revived companion");
  if (!garoSummary) {
    throw new Error("[CC] missing auto-revive result row");
  }
  assert.equal(garoSummary.healingReceived, revivedGaro.hp, "[CC] auto-revive HP should count as received healing");
  assert.equal(garoSummary.healingDone, 0, "[CC] auto-revive should not add healingDone");
  assert.equal(garoSummary.selfHealingDone, 0, "[CC] auto-revive should not add selfHealingDone");
  assert.equal(garoSummary.allyHealingDone, 0, "[CC] auto-revive should not add allyHealingDone");
  assert.equal(garoSummary.spellHealingDone, 0, "[CC] auto-revive should not add spellHealingDone");
  assert.equal(garoSummary.cardHealingDone, 0, "[CC] auto-revive should not add cardHealingDone");
  assert.deepEqual(garoSummary.healTargetMap, {}, "[CC] auto-revive should not populate healTargetMap");
  assert.deepEqual(garoSummary.healTargetCounts, {}, "[CC] auto-revive should not populate healTargetCounts");
  assert.deepEqual(garoSummary.healingBySpell, {}, "[CC] auto-revive should not populate healingBySpell");
}

function testFinalLoadoutViewModelTracksSlotsCapAndInventory(): void {
  const state = withSeed(575757, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[AE] final-loadout setup failed: missing Luma or Garo");
  }
  state.inventory = [];
  setCarriageCards(state, luma.id, ["warrior_rank1", "mage_rank2", null, "sage_rank2"]);
  setCarriageCards(state, garo.id, ["merchant_rank3", null, null, null]);
  const spareOne = addCardToInventory(state, "priest_rank1");
  const spareTwo = addCardToInventory(state, "fixer_rank2");

  const loadout = buildFinalLoadoutViewModel(state);
  const capBreakdown = computeCampCapBreakdown(state);
  const lumaCarriage = state.carriages[luma.carriageIndex];
  const garoCarriage = state.carriages[garo.carriageIndex];
  if (!lumaCarriage || !garoCarriage) {
    throw new Error("[AE] missing carriage after final-loadout setup");
  }

  assert.equal(loadout.gmRows.length, 2, "[AE] expected one loadout row per final GM");
  assert.equal(loadout.gmRows[0]?.gmId, luma.id, "[AE] expected loadout rows to preserve GM order");
  assert.equal(loadout.gmRows[1]?.gmId, garo.id, "[AE] expected loadout rows to preserve GM order");

  const lumaRow = loadout.gmRows[0];
  const garoRow = loadout.gmRows[1];
  if (!lumaRow || !garoRow) {
    throw new Error("[AE] missing GM row in final loadout");
  }

  assert.deepEqual(
    lumaRow.slots.map((slot) => (slot.empty ? "empty" : slot.card.cardId)),
    ["warrior_rank1", "mage_rank2", "empty", "sage_rank2"],
    "[AE] expected slot order and empty slot visibility to match carriage slots 1-4",
  );
  assert.deepEqual(
    garoRow.slots.map((slot) => (slot.empty ? "empty" : slot.card.cardId)),
    ["merchant_rank3", "empty", "empty", "empty"],
    "[AE] expected empty slots to stay visible for later carriages",
  );

  const mageSlot = lumaRow.slots[1];
  assert.ok(mageSlot && !mageSlot.empty, "[AE] expected the second slot to contain a card");
  if (!mageSlot || mageSlot.empty) {
    throw new Error("[AE] missing card data for rank/chainGroup/weight checks");
  }
  const mageInstance = state.inventory.find((card) => card.id === mageSlot.card.cardInstanceId);
  assert.ok(mageInstance, "[AE] expected the equipped card instance to remain in inventory");
  if (!mageInstance) {
    throw new Error("[AE] missing equipped card instance for metadata checks");
  }
  assert.equal(mageSlot.card.rank, extractCardRank(mageInstance.cardId), "[AE] expected rank to match combo helper semantics");
  assert.equal(
    mageSlot.card.chainGroup,
    extractCardChainGroupId(mageInstance.cardId),
    "[AE] expected chainGroup to match combo helper semantics",
  );
  assert.equal(mageSlot.card.weight, getCardInstanceWeight(mageInstance), "[AE] expected weight to match CAP helper semantics");

  assert.equal(
    lumaRow.usedCap,
    getGmUnitWeight(luma) + calcDeckWeight(state, lumaCarriage.slots),
    "[AE] expected per-GM used CAP to match GM weight + equipped deck weight",
  );
  assert.equal(lumaRow.maxCap, lumaCarriage.weightCap, "[AE] expected per-GM max CAP to come from carriage.weightCap");
  assert.equal(
    garoRow.usedCap,
    getGmUnitWeight(garo) + calcDeckWeight(state, garoCarriage.slots),
    "[AE] expected per-GM used CAP to match GM weight + equipped deck weight",
  );
  assert.equal(garoRow.maxCap, garoCarriage.weightCap, "[AE] expected per-GM max CAP to come from carriage.weightCap");

  assert.equal(loadout.totalUsedCap, capBreakdown.used, "[AE] expected total used CAP to match computeCampCapBreakdown");
  assert.equal(loadout.totalCap, capBreakdown.cap, "[AE] expected total CAP to match computeCampCapBreakdown");
  assert.deepEqual(
    loadout.unequippedInventory.map((card) => card.cardInstanceId),
    [spareOne.id, spareTwo.id],
    "[AE] expected unequipped inventory to preserve inventory order and exclude equipped cards",
  );
}

function testCanonicalGmWeightsMatchBudgetDocs(): void {
  const expectedWeights = [
    { baseId: "physical_tank_mogu", name: "Mogu Tank", weight: 4 },
    { baseId: "physical_striker_garo", name: "Garo Striker", weight: 4 },
    { baseId: "physical_scout_tobo", name: "Tobo Scout", weight: 3 },
    { baseId: "mystic_caster_runo", name: "Runo Caster", weight: 6 },
    { baseId: "mystic_striker_vexa", name: "Vexa Striker", weight: 4 },
    { baseId: "mystic_healer_luma", name: "Luma Healer", weight: 4 },
    { baseId: "support_healer_pico", name: "Pico Healer", weight: 3 },
    { baseId: "support_buffer_bibi", name: "Bibi Buffer", weight: 3 },
    { baseId: "support_tank_toma", name: "Toma Tank", weight: 4 },
    { baseId: "trick_debuffer_noro", name: "Noro Debuffer", weight: 4 },
    { baseId: "trick_scout_koro", name: "Koro Scout", weight: 3 },
    { baseId: "trick_caster_miri", name: "Miri Caster", weight: 3 },
  ] as const;

  for (const entry of expectedWeights) {
    assert.equal(
      getGmUnitWeight({ baseId: entry.baseId }),
      entry.weight,
      `[AL] expected ${entry.name} weight to match canonical power budget`,
    );
  }
}

function testLeaderStartCapBudgetsUseCanonicalGmWeights(): void {
  const cases = [
    {
      leaderId: "wayfinder" as const,
      label: "Wayfinder",
      expectedBaseId: "physical_scout_tobo",
      expectedCardIds: ["cartographer_rank1", "warrior_rank1"],
      expectedGmWeight: 3,
      expectedCardWeight: 3,
      expectedUsed: 6,
      expectedCap: 8,
      expectedGold: 50,
      expectedStartGoldBonus: 0,
      expectedGoldMultiplier: 0,
      expectedInterBattleMpFlat: undefined,
    },
    {
      leaderId: "quartermaster" as const,
      label: "Quartermaster",
      expectedBaseId: "physical_tank_mogu",
      expectedCardIds: ["knight_rank1", "priest_rank1"],
      expectedGmWeight: 4,
      expectedCardWeight: 2,
      expectedUsed: 6,
      expectedCap: 10,
      expectedGold: 50,
      expectedStartGoldBonus: 0,
      expectedGoldMultiplier: 0,
      expectedInterBattleMpFlat: undefined,
    },
    {
      leaderId: "coin_savant" as const,
      label: "Coin-Savant",
      expectedBaseId: "mystic_caster_runo",
      expectedCardIds: ["mage_rank1", "priest_rank1"],
      expectedGmWeight: 6,
      expectedCardWeight: 2,
      expectedUsed: 8,
      expectedCap: 8,
      expectedGold: 50,
      expectedStartGoldBonus: 0,
      expectedGoldMultiplier: 0.05,
      expectedInterBattleMpFlat: 3,
    },
  ];

  cases.forEach((entry, index) => {
    const state = withSeed(710001 + index, () => createCampRewardState(entry.leaderId));
    const capBreakdown = computeCampCapBreakdown(state);
    const loadout = buildFinalLoadoutViewModel(state);
    const row = loadout.gmRows[0];
    const starterGm = state.gms[0];
    const starterCarriage = state.carriages[0];
    const starterCardIds =
      starterCarriage?.slots
        .filter((cardInstanceId): cardInstanceId is string => typeof cardInstanceId === "string")
        .map((cardInstanceId) => state.inventory.find((card) => card.id === cardInstanceId)?.cardId ?? null)
        .filter((cardId): cardId is string => typeof cardId === "string") ?? [];
    const leaderDef = LEADER_DEFS[entry.leaderId];

    assert.equal(starterGm?.baseId, entry.expectedBaseId, `[AM] expected ${entry.label} to start with the canonical GM preset`);
    assert.deepEqual(
      starterCardIds,
      entry.expectedCardIds,
      `[AM] expected ${entry.label} starter cards to match the canonical preset`,
    );
    assert.equal(capBreakdown.gmWeightSum, entry.expectedGmWeight, `[AM] expected ${entry.label} GM weight sum to match docs`);
    assert.equal(
      capBreakdown.cardWeightSum,
      entry.expectedCardWeight,
      `[AM] expected ${entry.label} starter deck weight to remain two R1 cards`,
    );
    assert.equal(capBreakdown.used, entry.expectedUsed, `[AM] expected ${entry.label} to start at ${entry.expectedUsed}/${entry.expectedCap}`);
    assert.equal(capBreakdown.cap, entry.expectedCap, `[AM] expected ${entry.label} CAP to stay at ${entry.expectedCap}`);
    assert.equal(state.gold, entry.expectedGold, `[AM] expected ${entry.label} initial camp gold to match the tuned starter fund`);
    assert.equal(
      sumLeaderPassive(state.leaderPassives, "START_GOLD"),
      entry.expectedStartGoldBonus,
      `[AM] expected ${entry.label} start gold bonus to match docs`,
    );
    assert.equal(
      sumLeaderPassive(state.leaderPassives, "GOLD_MULTIPLIER"),
      entry.expectedGoldMultiplier,
      `[AM] expected ${entry.label} gold gain passive to stay canonical`,
    );
    assert.equal(leaderDef.interBattleHealMpFlat, entry.expectedInterBattleMpFlat, `[AM] expected ${entry.label} leader MP sustain field to match docs`);
    assert.equal(
      sumLeaderPassive(state.leaderPassives, "INTER_BATTLE_MP_HEAL_FLAT"),
      entry.expectedInterBattleMpFlat ?? 0,
      `[AM] expected ${entry.label} inter-battle MP sustain passive to match docs`,
    );
    assert.deepEqual(
      leaderDef.startPreset.cardIds,
      entry.expectedCardIds,
      `[AM] expected ${entry.label} leader preset card ids to stay synced with docs`,
    );
    assert.ok(row, `[AM] expected ${entry.label} starter loadout row to exist`);
    if (!row) {
      throw new Error(`[AM] missing ${entry.label} starter loadout row`);
    }
    assert.equal(row.usedCap, entry.expectedUsed, `[AM] expected ${entry.label} loadout row to use the canonical starter CAP`);
    assert.equal(row.maxCap, entry.expectedCap, `[AM] expected ${entry.label} loadout row max CAP to match carriage cap`);
    assert.equal(loadout.totalUsedCap, entry.expectedUsed, `[AM] expected ${entry.label} total used CAP to match starter CAP budget`);
    assert.equal(loadout.totalCap, entry.expectedCap, `[AM] expected ${entry.label} total CAP to match starter carriage cap`);
  });
}

function testOffensiveAoeTailPreservesSingleTargetWeaknessAndThreeTargetUpside(): void {
  const blast = runOffensiveSpellScenario(720001, "Lance", 3);
  const wave = runOffensiveSpellScenario(720001, "Wave", 3);
  assert.equal(blast.damageEvents.length, 1, "[AN] expected Lance to remain a single-target spell");
  assert.equal(wave.damageEvents.length, 3, "[AN] expected Wave to hit each of three enemies");
  assert.ok(
    (wave.damageEvents[0] ?? 0) < blast.totalDamage,
    "[AN] expected Wave per-target damage to stay below Lance on a single durable target",
  );

  const burst = runOffensiveSpellScenario(720002, "Ray", 3);
  const storm = runOffensiveSpellScenario(720002, "Tempest", 3);
  assert.equal(burst.damageEvents.length, 1, "[AN] expected Ray to remain a single-target spell");
  assert.equal(storm.damageEvents.length, 3, "[AN] expected Tempest to hit each of three enemies");
  assert.ok(
    (storm.damageEvents[0] ?? 0) < burst.totalDamage,
    "[AN] expected Tempest per-target damage to stay below Ray on a single durable target",
  );
}

function testMultiHitTailKeepsSwordsmanBelowWarriorOnDurableSingleTarget(): void {
  const warrior = runPhysicalCardScenario(730001, "warrior_rank2", [{ name: "Durable", hp: 999 }]);
  const swordsman = runPhysicalCardScenario(730001, "swordsman_rank2", [{ name: "Durable", hp: 999 }]);

  assert.ok(
    swordsman.totalDamage < warrior.totalDamage,
    "[AO] expected swordsman same-target burst to stay below warrior on a durable single target",
  );
}

function testMultiHitTailStillKeepsCleanupValueAcrossAdds(): void {
  const warrior = runPhysicalCardScenario(730002, "warrior_rank2", [
    { name: "Weak 1", hp: 5, maxHp: 50 },
    { name: "Weak 2", hp: 5, maxHp: 50 },
    { name: "Weak 3", hp: 5, maxHp: 50 },
    { name: "Durable", hp: 999 },
  ]);
  const swordsman = runPhysicalCardScenario(730002, "swordsman_rank2", [
    { name: "Weak 1", hp: 5, maxHp: 50 },
    { name: "Weak 2", hp: 5, maxHp: 50 },
    { name: "Weak 3", hp: 5, maxHp: 50 },
    { name: "Durable", hp: 999 },
  ]);

  assert.ok(
    swordsman.weakKills > warrior.weakKills,
    "[AP] expected swordsman to retain better add-cleanup value than warrior across multiple weak enemies",
  );
  assert.ok(swordsman.durableDamage > 0, "[AP] expected swordsman extra hits to keep value after weak adds are cleared");
}

function testKnightCardsApplyDefStagesWithoutBrace(): void {
  const singleTargetState = withSeed(740001, () => createRunningState("wayfinder"));
  const [singleBibi, singleGaro] = setParty(singleTargetState, ["support_buffer_bibi", "physical_striker_garo"]);
  if (!singleBibi || !singleGaro) {
    throw new Error("[AU] knight-card setup failed: missing Bibi or Garo");
  }
  singleTargetState.battleStatus = "running";
  singleTargetState.wave = 7;
  singleBibi.ct = 1.1;
  singleBibi.mp = 0;
  singleBibi.spellIds = [];
  singleGaro.ct = 0.1;
  setCarriageCards(singleTargetState, singleBibi.id, ["knight_rank1"]);
  singleTargetState.enemyUnits = [{ ...createAilmentEnemy(singleTargetState, "enemy-knight-card", [], 0), lastTargetGmId: singleBibi.id }];

  const singleTargetResult = step(singleTargetState, { type: "RUN_TICK", dt: 0 });
  const buffedBibi = singleTargetResult.state.gms.find((gm) => gm.id === singleBibi.id);
  const buffedGaro = singleTargetResult.state.gms.find((gm) => gm.id === singleGaro.id);
  assert.ok(buffedBibi, "[AU] expected Bibi to remain in party after Knight card");
  assert.ok(buffedGaro, "[AU] expected Garo to remain in party after Knight card");
  if (!buffedBibi || !buffedGaro) {
    throw new Error("[AU] missing ally after Knight card");
  }
  assert.equal(buffedBibi.shieldUntilAct, false, "[AU] Knight cards should not grant Brace/shieldUntilAct");
  assert.equal(buffedGaro.shieldUntilAct, false, "[AU] Knight cards should not grant Brace/shieldUntilAct to allies");
  assert.equal(buffedBibi.stages.def, 1, "[AU] Knight R1 self-buff should survive the activation that applied it");
  assert.equal(buffedBibi.stageTimers.def, 1, "[AU] Knight R1 self-buff should retain its full 1T duration after application");
  assert.equal(buffedGaro.stages.def, 1, "[AU] Knight R1 should grant DEF stage +1 to the rest of the party");
  assert.equal(buffedGaro.stageTimers.def, 1, "[AU] Knight R1 ally buff should retain 1 turn after the caster acts");
  assert.ok(
    singleTargetResult.events.filter(
      (event) =>
        event.type === "STAGE_CHANGED" &&
        event.targetKind === "gm" &&
        event.stat === "def" &&
        event.delta === 1,
      ).length >= 2,
    "[AU] expected Knight R1 to emit DEF+1 stage events for each ally",
  );
  assert.equal(
    singleTargetResult.events.filter(
      (event) => event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "gm" && event.actorId === singleBibi.id,
    ).length,
    1,
    "[AU] duration protection must not duplicate the native activation marker",
  );

  const beforeBibiNextActivation = singleTargetResult.state;
  const beforeBibi = beforeBibiNextActivation.gms.find((gm) => gm.id === singleBibi.id);
  const beforeGaro = beforeBibiNextActivation.gms.find((gm) => gm.id === singleGaro.id);
  if (!beforeBibi || !beforeGaro) {
    throw new Error("[AU] missing allies before Bibi's subsequent activation");
  }
  beforeBibi.ct = 1.1;
  beforeGaro.ct = 0;
  const afterBibiNextActivation = step(beforeBibiNextActivation, { type: "RUN_TICK", dt: 0 }).state;
  const afterBibi = afterBibiNextActivation.gms.find((gm) => gm.id === singleBibi.id);
  const garoBeforeOwnActivation = afterBibiNextActivation.gms.find((gm) => gm.id === singleGaro.id);
  assert.ok(afterBibi && garoBeforeOwnActivation, "[AU] expected allies after Bibi's subsequent activation");
  if (!afterBibi || !garoBeforeOwnActivation) {
    throw new Error("[AU] missing allies after Bibi's subsequent activation");
  }
  assert.equal(afterBibi.stages.def, 0, "[AU] Knight R1 self-buff should expire after Bibi's subsequent activation");
  assert.equal(afterBibi.stageTimers.def, 0, "[AU] Knight R1 self timer should reach zero after Bibi's subsequent activation");
  assert.equal(garoBeforeOwnActivation.stages.def, 1, "[AU] Bibi's activation should not consume Garo's target-local duration");
  assert.equal(garoBeforeOwnActivation.stageTimers.def, 1, "[AU] Garo should retain 1T until Garo completes an activation");

  afterBibi.ct = 0;
  garoBeforeOwnActivation.ct = 1.1;
  garoBeforeOwnActivation.spellIds = [];
  const afterGaroActivation = step(afterBibiNextActivation, { type: "RUN_TICK", dt: 0 }).state.gms.find(
    (gm) => gm.id === singleGaro.id,
  );
  assert.ok(afterGaroActivation, "[AU] expected Garo after his subsequent activation");
  assert.equal(afterGaroActivation?.stages.def, 0, "[AU] Knight R1 ally buff should expire after Garo's subsequent activation");
  assert.equal(afterGaroActivation?.stageTimers.def, 0, "[AU] Knight R1 ally timer should reach zero after Garo's activation");

  const refreshState = withSeed(740009, () => createRunningState("wayfinder"));
  const [refreshBibi, refreshGaro] = setParty(refreshState, ["support_buffer_bibi", "physical_striker_garo"]);
  if (!refreshBibi || !refreshGaro) {
    throw new Error("[AU] knight refresh setup failed: missing Bibi or Garo");
  }
  refreshState.battleStatus = "running";
  refreshState.wave = 7;
  refreshBibi.ct = 1.1;
  refreshBibi.mp = 0;
  refreshBibi.spellIds = [];
  refreshBibi.stages.def = 1;
  refreshBibi.stageTimers.def = 1;
  refreshGaro.ct = 0;
  setCarriageCards(refreshState, refreshBibi.id, ["knight_rank1"]);
  refreshState.enemyUnits = [createAilmentEnemy(refreshState, "enemy-knight-refresh", [], 0)];
  const refreshResult = step(refreshState, { type: "RUN_TICK", dt: 0 });
  const refreshedBibi = refreshResult.state.gms.find((gm) => gm.id === refreshBibi.id);
  assert.equal(refreshedBibi?.stages.def, 1, "[AU] the existing 1T DEF contribution expires while the newly applied Knight contribution remains");
  assert.equal(refreshedBibi?.stageTimers.def, 1, "[AU] the newly applied DEF contribution should not decrement in its application activation");

  const tier4State = withSeed(740008, () => createRunningState("wayfinder"));
  const [tier4Bibi, tier4Garo] = setParty(tier4State, ["support_buffer_bibi", "physical_striker_garo"]);
  if (!tier4Bibi || !tier4Garo) {
    throw new Error("[AU] knight-tier4 setup failed: missing Bibi or Garo");
  }
  tier4State.battleStatus = "running";
  tier4State.wave = 7;
  tier4Bibi.ct = 1.1;
  tier4Bibi.mp = 0;
  tier4Bibi.spellIds = [];
  tier4Garo.ct = 0.1;
  setCarriageCards(tier4State, tier4Bibi.id, ["knight_rank1", "knight_rank1", "knight_rank1", "knight_rank1"]);
  tier4State.enemyUnits = [createAilmentEnemy(tier4State, "enemy-knight-tier4", [], 0)];

  const tier4Result = step(tier4State, { type: "RUN_TICK", dt: 0 });
  const nextTier4Bibi = tier4Result.state.gms.find((gm) => gm.id === tier4Bibi.id);
  const nextTier4Garo = tier4Result.state.gms.find((gm) => gm.id === tier4Garo.id);
  assert.ok(nextTier4Bibi && nextTier4Garo, "[AU] expected both allies to remain after Knight 4-chain from rank1 head");
  if (!nextTier4Bibi || !nextTier4Garo) {
    throw new Error("[AU] missing allies after Knight 4-chain from rank1 head");
  }
  assert.equal(nextTier4Bibi.damageNullifyUntilAct, true, "[AU] Knight 4-chain should nullify damage for the caster until the next act");
  assert.equal(nextTier4Garo.damageNullifyUntilAct, true, "[AU] Knight 4-chain should nullify damage for allies until their next act");
  assert.equal(nextTier4Bibi.shieldUntilAct, false, "[AU] Knight 4-chain should not grant Brace to the caster");
  assert.equal(nextTier4Garo.shieldUntilAct, false, "[AU] Knight 4-chain should not grant Brace to allies");
  assert.equal(
    tier4Result.events.some((event) => event.type === "STAGE_CHANGED" && event.targetKind === "gm" && event.stat === "def"),
    false,
    "[AU] Knight 4-chain should be a pure damage-nullify effect rather than another DEF stage package",
  );
}

function testMageTier4BonusActionAddsSelfSpdStage(): void {
  const state = withSeed(740002, () => createRunningState("wayfinder"));
  const [runo] = setParty(state, ["mystic_caster_runo"]);
  if (!runo) {
    throw new Error("[AV] mage-tier4 setup failed: missing Runo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  runo.ct = 1.1;
  runo.mp = runo.mpMax;
  runo.spellIds = [];
  setCarriageCards(state, runo.id, ["mage_rank1", "mage_rank1", "mage_rank1", "mage_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-mage-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Ray" && event.casterId === runo.id),
    "[AV] expected Mage rank1 4-chain to cast the family rank3 base spell Ray",
  );
  const nextRuno = result.state.gms.find((gm) => gm.id === runo.id);
  assert.ok(nextRuno, "[AV] expected Runo to remain in party after Mage 4-chain");
  if (!nextRuno) {
    throw new Error("[AV] missing Runo after Mage 4-chain");
  }
  assert.equal(nextRuno.stages.spd, 1, "[AV] Mage 4-chain bonusAction should add self SPD+1");
  assert.equal(nextRuno.stageTimers.spd, 3, "[AV] Mage 4-chain self SPD bonus should retain its full duration after application");
}

function testPriestTier4BonusActionUsesRank3BaseHeal(): void {
  const state = withSeed(740012, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[BH] priest-tier4 setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = 0;
  luma.spellIds = [];
  luma.hp = Math.max(1, luma.hpMax - 100);
  garo.hp = Math.max(1, garo.hpMax - 70);
  setCarriageCards(state, luma.id, ["priest_rank1", "priest_rank1", "priest_rank1", "priest_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-priest-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextLuma = result.state.gms.find((gm) => gm.id === luma.id);
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(nextLuma && nextGaro, "[BH] expected both allies after Priest 4-chain");
  if (!nextLuma || !nextGaro) {
    throw new Error("[BH] missing allies after Priest 4-chain");
  }
  assert.equal(nextLuma.hp, nextLuma.hpMax, "[BH] Priest rank1 4-chain should leave the caster fully healed");
  assert.equal(nextGaro.hp, nextGaro.hpMax, "[BH] Priest 4-chain should fully heal living allies");
  assert.equal(
    result.events.some((event) => event.type === "REVIVED"),
    false,
    "[BH] Priest 4-chain should no longer revive fallen allies",
  );
}

function testSageTier4BonusActionUsesRank3BaseSpell(): void {
  const state = withSeed(740013, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[BI] sage-tier4 setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.mp = luma.mpMax;
  luma.spellIds = [];
  const garoHpBefore = Math.max(1, Math.floor(garo.hpMax * 0.3));
  garo.hp = garoHpBefore;
  setCarriageCards(state, luma.id, ["sage_rank1", "sage_rank1", "sage_rank1", "sage_rank1"]);
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, { unitId: "enemy-sage-a", name: "Enemy A", hp: 999, ct: 0.4, spd: 0.8 }),
    createConfiguredEnemy(state, 1, { unitId: "enemy-sage-b", name: "Enemy B", hp: 999, ct: 0.1, spd: 0.7 }),
  ];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(
    result.events.some((event) => event.type === "SPELL_CAST" && event.spellId === "Renewal" && event.casterId === luma.id),
    "[BI] Sage rank1 4-chain should cast the strong party-heal branch when an ally is low",
  );
  assert.ok(nextGaro, "[BI] expected Garo after Sage 4-chain");
  if (!nextGaro) {
    throw new Error("[BI] missing Garo after Sage 4-chain");
  }
  assert.ok(nextGaro.hp > garoHpBefore, "[BI] Sage 4-chain heal branch should restore ally HP");
}

function testMedicTier4BonusActionUsesRank3BaseCleanse(): void {
  const state = withSeed(740014, () => createRunningState("wayfinder"));
  const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
  if (!pico || !garo) {
    throw new Error("[BJ] medic-tier4 setup failed: missing Pico or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  pico.ct = 1.1;
  pico.mp = 0;
  pico.spellIds = [];
  pico.ailment = { type: "silence", remainingTurns: 2 };
  garo.alive = false;
  garo.participating = false;
  garo.hp = 0;
  setCarriageCards(state, pico.id, ["medic_rank1", "medic_rank1", "medic_rank1", "medic_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-medic-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextPico = result.state.gms.find((gm) => gm.id === pico.id);
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(nextPico && nextGaro, "[BJ] expected both allies after Medic 4-chain");
  if (!nextPico || !nextGaro) {
    throw new Error("[BJ] missing allies after Medic 4-chain");
  }
  assert.equal(nextPico.ailment, null, "[BJ] Medic rank1 4-chain should use rank3 base cleanse including Silence");
  assert.ok(
    result.events.some((event) => event.type === "REVIVED" && event.sourceId === pico.id && event.targetId === garo.id),
    "[BJ] Medic rank1 4-chain should still resolve the family revive bonus",
  );
  assert.equal(nextGaro.alive, true, "[BJ] Medic 4-chain should revive fallen allies");
  assert.equal(nextGaro.hp, nextGaro.hpMax, "[BJ] Medic 4-chain revive bonus should restore full HP");
}

function testHunterTier4BonusActionUsesRank3BaseInflict(): void {
  const state = withSeed(740015, () => createRunningState("wayfinder"));
  const [noro] = setParty(state, ["trick_debuffer_noro"]);
  if (!noro) {
    throw new Error("[BK] hunter-tier4 setup failed: missing Noro");
  }
  state.battleStatus = "running";
  state.wave = 7;
  noro.ct = 1.1;
  noro.mp = 0;
  noro.spellIds = [];
  setCarriageCards(state, noro.id, ["fixer_rank1", "fixer_rank1", "fixer_rank1", "fixer_rank1"]);
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, { unitId: "enemy-fixer-a", name: "Enemy A", hp: 999, ct: 0.4, spd: 0.8 }),
    createConfiguredEnemy(state, 1, { unitId: "enemy-fixer-b", name: "Enemy B", hp: 999, ct: 0.1, spd: 0.7 }),
  ];

  const result = withFixedRandom(0.5, () => step(state, { type: "RUN_TICK", dt: 0 }));
  const ailmentEvents = result.events.filter(
    (event): event is Extract<(typeof result.events)[number], { type: "AILMENT_APPLIED" }> =>
      event.type === "AILMENT_APPLIED" &&
      event.sourceId === noro.id &&
      event.targetKind === "enemy" &&
      event.ailment === "sleep",
  );
  assert.equal(ailmentEvents.length, 2, "[BK] Hunter rank1 4-chain should roll a random ailment for each enemy");
  assert.ok(ailmentEvents.every((event) => event.success), "[BK] deterministic sleep rolls should apply successfully to all enemies");
}

function testCartographerTier4BonusActionUsesRank3BaseDuration(): void {
  const state = withSeed(740016, () => createRunningState("wayfinder"));
  const [bibi, garo] = setParty(state, ["support_buffer_bibi", "physical_striker_garo"]);
  if (!bibi || !garo) {
    throw new Error("[BL] cartographer-tier4 setup failed: missing Bibi or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  bibi.ct = 1.1;
  bibi.mp = 0;
  bibi.spellIds = [];
  garo.ct = 1.2;
  setCarriageCards(state, bibi.id, ["cartographer_rank1", "cartographer_rank1", "cartographer_rank1", "cartographer_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cartographer-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextBibi = result.state.gms.find((gm) => gm.id === bibi.id);
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(nextBibi && nextGaro, "[BL] expected both allies after Cartographer 4-chain");
  if (!nextBibi || !nextGaro) {
    throw new Error("[BL] missing allies after Cartographer 4-chain");
  }
  const boostedTarget = [nextBibi, nextGaro].find((gm) => gm.stages.spd === 3) ?? null;
  assert.ok(boostedTarget, "[BL] Cartographer rank1 4-chain should resolve rank3 base SPD+1 plus bonus SPD+2 on one ally");
  assert.equal(boostedTarget?.stageTimers.spd, 3, "[BL] Cartographer 4-chain should retain the 4-turn package after the acting turn");
}

function testCookerTier4BonusActionUsesRank3BaseRestore(): void {
  const state = withSeed(740017, () => createRunningState("wayfinder"));
  const [luma, garo] = setParty(state, ["mystic_healer_luma", "physical_striker_garo"]);
  if (!luma || !garo) {
    throw new Error("[BM] cooker-tier4 setup failed: missing Luma or Garo");
  }
  state.battleStatus = "running";
  state.wave = 7;
  luma.ct = 1.1;
  luma.spellIds = [];
  luma.mp = 0;
  luma.mpMax = 200;
  garo.mp = 0;
  garo.mpMax = 200;
  setCarriageCards(state, luma.id, ["cook_rank1", "cook_rank1", "cook_rank1", "cook_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-cook-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const nextLuma = result.state.gms.find((gm) => gm.id === luma.id);
  const nextGaro = result.state.gms.find((gm) => gm.id === garo.id);
  assert.ok(nextLuma && nextGaro, "[BM] expected both allies after Cooker 4-chain");
  if (!nextLuma || !nextGaro) {
    throw new Error("[BM] missing allies after Cooker 4-chain");
  }
  assert.equal(nextLuma.mp, 100, "[BM] Cooker rank1 4-chain should restore MP+100 to the caster");
  assert.equal(nextGaro.mp, 100, "[BM] Cooker 4-chain should restore MP+100 to allies");
  assert.deepEqual(
    result.events
      .filter((event): event is Extract<(typeof result.events)[number], { type: "MP_RESTORED" }> => event.type === "MP_RESTORED")
      .map((event) => [event.targetId, event.amount]),
    [[luma.id, 100], [garo.id, 100]],
    "[BM] Cooker should emit one typed MP restore per affected ally",
  );
  assert.deepEqual(
    result.events.find((event): event is Extract<(typeof result.events)[number], { type: "CARRIAGE_ACTION_RESOLVED" }> => event.type === "CARRIAGE_ACTION_RESOLVED")?.targetIds,
    [luma.id, garo.id],
    "[BM] Cooker marker should retain every restored ally as presentation targets",
  );
}

function testMerchantTier4BonusActionUsesRank3BaseGoldBonus(): void {
  const state = withSeed(740018, () => createRunningState("wayfinder"));
  const [koro] = setParty(state, ["trick_scout_koro"]);
  if (!koro) {
    throw new Error("[BN] merchant-tier4 setup failed: missing Koro");
  }
  state.battleStatus = "running";
  state.wave = 7;
  koro.ct = 1.1;
  koro.mp = 0;
  koro.spellIds = [];
  setCarriageCards(state, koro.id, ["merchant_rank1", "merchant_rank1", "merchant_rank1", "merchant_rank1"]);
  state.enemyUnits = [createAilmentEnemy(state, "enemy-merchant-tier4", [], 0)];

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  assert.equal(result.state.waveCardGoldMultAdd, 1.3, "[BN] Merchant rank1 4-chain should use rank3 Gold+30% and add +100%");
  assert.deepEqual(
    result.events
      .filter((event): event is Extract<(typeof result.events)[number], { type: "GOLD_MULTIPLIER_CHANGED" }> => event.type === "GOLD_MULTIPLIER_CHANGED")
      .map((event) => event.delta),
    [0.3, 1],
    "[BN] Merchant base and tier4 bonus should each emit typed Gold multiplier observability",
  );
  assert.deepEqual(
    result.events.find((event): event is Extract<(typeof result.events)[number], { type: "CARRIAGE_ACTION_RESOLVED" }> => event.type === "CARRIAGE_ACTION_RESOLVED")?.targetIds,
    [koro.id],
    "[BN] Merchant marker should resolve its actor as the support target",
  );
}

function runWarriorTier4StrikeScenario(seed: number, cardIds: string[]) {
  return withSeed(seed, () => {
    const state = createRunningState("wayfinder");
    const [garo] = setParty(state, ["physical_striker_garo"]);
    if (!garo) {
      throw new Error("[AW] warrior-tier4 setup failed: missing Garo");
    }
    state.battleStatus = "running";
    state.wave = 7;
    garo.ct = 1.1;
    garo.mp = 0;
    garo.spellIds = [];
    setCarriageCards(state, garo.id, cardIds);
    state.enemyUnits = [
      createConfiguredEnemy(state, 0, {
        unitId: "enemy-warrior-tier4",
        name: "Armored Dummy",
        hp: 999,
        def: 10,
        ct: 0,
        spd: 0.2,
      }),
    ];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });
}

function testWarriorTier4ArmorBreakStrikeDoesNotPersist(): void {
  const base = runWarriorTier4StrikeScenario(740003, ["warrior_rank1"]);
  const tier4 = runWarriorTier4StrikeScenario(740003, ["warrior_rank1", "warrior_rank1", "warrior_rank1", "warrior_rank1"]);
  const baseDamage = base.events
    .filter(
      (event): event is Extract<(typeof base.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
    )
    .reduce((sum, event) => sum + event.amount, 0);
  const tier4Damage = tier4.events
    .filter(
      (event): event is Extract<(typeof tier4.events)[number], { type: "DAMAGE" }> =>
        event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy",
    )
    .reduce((sum, event) => sum + event.amount, 0);
  assert.ok(
    tier4Damage > baseDamage,
    "[AW] warrior rank1 4-chain should upgrade the strike from 1.2x ATK to 2.0x ATK",
  );

  const target = tier4.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-warrior-tier4");
  assert.ok(target, "[AW] expected armored dummy to remain after warrior rank1 4-chain");
  if (!target) {
    throw new Error("[AW] missing armored dummy after warrior rank1 4-chain");
  }
  assert.equal(target.stages.def, 0, "[AW] warrior 4-chain should not leave a persistent DEF stage debuff");
  assert.equal(target.defDebuffDeltaUntilAct, 0, "[AW] warrior 4-chain should not leave a persistent DEF debuff delta");
  assert.ok(
    !tier4.events.some(
      (event): event is Extract<(typeof tier4.events)[number], { type: "STAGE_CHANGED" }> =>
        event.type === "STAGE_CHANGED" && event.targetKind === "enemy" && event.stat === "def" && event.delta < 0,
    ),
    "[AW] warrior 4-chain should not emit a persistent DEF stage event",
  );
}

function testSwordsmanTier4ResolvesFourHits(): void {
  const result = withSeed(740004, () => {
    const state = createRunningState("wayfinder");
    const [garo] = setParty(state, ["physical_striker_garo"]);
    if (!garo) {
      throw new Error("[AX] swordsman-tier4 setup failed: missing Garo");
    }
    state.battleStatus = "running";
    state.wave = 7;
    garo.ct = 1.1;
    garo.mp = 0;
    garo.spellIds = [];
    setCarriageCards(state, garo.id, ["swordsman_rank2", "swordsman_rank2", "swordsman_rank2", "swordsman_rank2"]);
    state.enemyUnits = [
      createConfiguredEnemy(state, 0, { unitId: "enemy-swordsman-a", name: "Durable A", hp: 999, ct: 0.8, spd: 1.1 }),
      createConfiguredEnemy(state, 1, { unitId: "enemy-swordsman-b", name: "Durable B", hp: 999, ct: 0.4, spd: 0.9 }),
      createConfiguredEnemy(state, 2, { unitId: "enemy-swordsman-c", name: "Durable C", hp: 999, ct: 0.2, spd: 0.8 }),
    ];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  const damageEvents = result.events.filter(
    (event): event is Extract<(typeof result.events)[number], { type: "DAMAGE" }> =>
      event.type === "DAMAGE" &&
      event.sourceKind === "gm" &&
      event.targetKind === "enemy" &&
      event.chainTier === 4,
  );
  assert.equal(damageEvents.length, 4, "[AX] swordsman 4-chain should resolve as a 4-hit physical action");
  assert.ok(damageEvents.every((event) => event.amount > 0), "[AX] swordsman 4-chain hits should deal positive damage");
}

function testTrapperTier4AugmentBaseUsesMassBindPackageOnly(): void {
  const state = withSeed(740005, () => createRunningState("wayfinder"));
  const [noro] = setParty(state, ["trick_debuffer_noro"]);
  if (!noro) {
    throw new Error("[AY] trapper-tier4 setup failed: missing Noro");
  }
  state.battleStatus = "running";
  state.wave = 7;
  noro.ct = 1.1;
  noro.mp = 0;
  noro.spellIds = [];
  setCarriageCards(state, noro.id, ["trapper_rank3", "trapper_rank3", "trapper_rank3", "trapper_rank3"]);
  state.enemyUnits = [
    createConfiguredEnemy(state, 0, { unitId: "enemy-trapper-fast", name: "Fast Enemy", hp: 999, ct: 0.95, spd: 1.4 }),
    createConfiguredEnemy(state, 1, { unitId: "enemy-trapper-slow", name: "Slow Enemy", hp: 999, ct: 0.2, spd: 0.8 }),
  ];

  const result = withFixedRandom(0.1, () => step(state, { type: "RUN_TICK", dt: 0 }));

  const fastEnemy = result.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-trapper-fast");
  const slowEnemy = result.state.enemyUnits.find((enemy) => enemy.unitId === "enemy-trapper-slow");
  assert.ok(fastEnemy && slowEnemy, "[AY] expected both trapper targets to remain for bind assertions");
  if (!fastEnemy || !slowEnemy) {
    throw new Error("[AY] missing trapper targets after 4-chain");
  }
  assert.equal(fastEnemy.bind?.remainingTurns, 3, "[AY] trapper 4-chain should bind all enemies for 3 turns");
  assert.equal(slowEnemy.bind?.remainingTurns, 3, "[AY] trapper 4-chain should bind all enemies for 3 turns");
  assert.equal(fastEnemy.ailment, null, "[AY] trapper 4-chain should not route through sleep ailment");
  assert.equal(slowEnemy.ailment, null, "[AY] trapper 4-chain should not route through sleep ailment");
  assert.equal(fastEnemy.stages.spd, 0, "[AY] trapper 4-chain should no longer apply stage debuffs");
  assert.equal(slowEnemy.stages.atk, 0, "[AY] trapper 4-chain should no longer apply stage debuffs");
  assert.equal(
    result.events.filter(
      (event) => event.type === "BIND_APPLIED" && event.targetKind === "enemy" && event.remainingTurns === 3,
    ).length,
    2,
    "[AY] trapper 4-chain should emit bind events for each enemy",
  );

  const logText = collectBattleTurnLogs(result.events, result.state.gms, result.state.enemyUnits, "ja")
    .flatMap((entry) => [entry.title, ...entry.details, entry.currentAction.summary])
    .join(" | ");
  assert.ok(/行動封じ/.test(logText), "[AY] battle log should identify trapper bind as bind");
  assert.ok(!/睡眠/.test(logText), "[AY] trapper bind log should not be mislabeled as sleep");
}

function testDancerTier4AugmentBaseUsesMassBuffPackageOnly(): void {
  const result = withSeed(740006, () => {
    const state = createRunningState("wayfinder");
    const [bibi, garo] = setParty(state, ["support_buffer_bibi", "physical_striker_garo"]);
    if (!bibi || !garo) {
      throw new Error("[AZ] dancer-tier4 setup failed: missing Bibi or Garo");
    }
    state.battleStatus = "running";
    state.wave = 7;
    bibi.ct = 1.1;
    bibi.mp = 0;
    bibi.spellIds = [];
    garo.ct = 0.1;
    setCarriageCards(state, bibi.id, ["dancer_rank3", "dancer_rank3", "dancer_rank3", "dancer_rank3"]);
    state.enemyUnits = [createAilmentEnemy(state, "enemy-dancer-tier4", [], 0)];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  const nextBibi = result.state.gms.find((gm) => gm.baseId === "support_buffer_bibi");
  const nextGaro = result.state.gms.find((gm) => gm.baseId === "physical_striker_garo");
  assert.ok(nextBibi && nextGaro, "[AZ] expected both allies to remain after dancer 4-chain");
  if (!nextBibi || !nextGaro) {
    throw new Error("[AZ] missing allies after dancer 4-chain");
  }
  assert.equal(nextBibi.stages.spd, 1, "[AZ] dancer 4-chain should apply SPD+1 to all allies");
  assert.equal(nextBibi.stages.atk, 1, "[AZ] dancer 4-chain should apply ATK+1 to all allies");
  assert.equal(nextGaro.stages.spd, 1, "[AZ] dancer 4-chain should apply SPD+1 to all allies");
  assert.equal(nextGaro.stages.atk, 1, "[AZ] dancer 4-chain should apply ATK+1 to all allies");
  assert.equal(nextBibi.stageTimers.spd, 3, "[AZ] dancer 4-chain self buffs should retain their full duration after application");
  assert.equal(nextGaro.stageTimers.atk, 3, "[AZ] dancer 4-chain buffs should last 3 turns");
}

function testBardTier4AugmentBaseUsesMassBuffPackageOnly(): void {
  const result = withSeed(740007, () => {
    const state = createRunningState("wayfinder");
    const [pico, garo] = setParty(state, ["support_healer_pico", "physical_striker_garo"]);
    if (!pico || !garo) {
      throw new Error("[BA] bard-tier4 setup failed: missing Pico or Garo");
    }
    state.battleStatus = "running";
    state.wave = 7;
    pico.ct = 1.1;
    pico.mp = 0;
    pico.spellIds = [];
    garo.ct = 0.1;
    garo.hp = Math.max(1, Math.floor(garo.hpMax * 0.3));
    setCarriageCards(state, pico.id, ["bard_rank1", "bard_rank1", "bard_rank1", "bard_rank1"]);
    state.enemyUnits = [createAilmentEnemy(state, "enemy-bard-tier4", [], 0)];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  const nextPico = result.state.gms.find((gm) => gm.baseId === "support_healer_pico");
  const nextGaro = result.state.gms.find((gm) => gm.baseId === "physical_striker_garo");
  assert.ok(nextPico && nextGaro, "[BA] expected both allies to remain after bard 4-chain");
  if (!nextPico || !nextGaro) {
    throw new Error("[BA] missing allies after bard 4-chain");
  }
  assert.equal(nextPico.stages.def, 1, "[BA] bard 4-chain should apply DEF+1 to all allies");
  assert.equal(nextPico.stages.spd, 1, "[BA] bard 4-chain should apply SPD+1 to all allies");
  assert.equal(nextGaro.stages.def, 1, "[BA] bard 4-chain should apply DEF+1 to all allies");
  assert.equal(nextGaro.stages.spd, 1, "[BA] bard 4-chain should apply SPD+1 to all allies");
  assert.equal(nextGaro.stages.atk, 0, "[BA] bard 4-chain should not add ATK stages");
  assert.equal(nextPico.stageTimers.def, 3, "[BA] bard 4-chain self buffs should retain their full duration after application");
  assert.equal(nextGaro.stageTimers.spd, 3, "[BA] bard 4-chain buffs should last 3 turns");
}

function testBardSingleTargetBuffFallsBackToSelfWhenNoAllyTarget(): void {
  let bibiId = "";
  const result = withSeed(740008, () => {
    const state = createRunningState("wayfinder");
    const [bibi] = setParty(state, ["support_buffer_bibi"]);
    if (!bibi) {
      throw new Error("[DL] bard single-target fallback setup failed: missing Bibi");
    }
    bibiId = bibi.id;
    state.battleStatus = "running";
    state.wave = 7;
    bibi.ct = 1.1;
    bibi.ailment = { type: "silence", remainingTurns: 1 };
    setCarriageCards(state, bibi.id, ["bard_rank1"]);
    state.enemyUnits = [createAilmentEnemy(state, "enemy-bard-self-fallback", [], 0)];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  const cardPlayed = result.events.find((event) => event.type === "CARD_PLAYED" && event.cardId === "bard_rank1");
  assert.ok(cardPlayed, "[DL] expected Bard R1 to be played");
  const positiveStageEvents = result.events.filter(
    (event): event is Extract<EngineEvent, { type: "STAGE_CHANGED" }> =>
      event.type === "STAGE_CHANGED" && event.targetKind === "gm" && event.targetId === bibiId && event.delta > 0,
  );
  assert.deepEqual(
    positiveStageEvents.map((event) => [event.stat, event.delta]),
    [
      ["def", 1],
      ["spd", 1],
    ],
    "[DL] expected Bard R1 to fall back to self and apply DEF+1 / SPD+1",
  );
  const logs = result.events.filter((event) => event.type === "LOG").map((event) => event.message);
  assert.ok(logs.includes("GM#1 applied stage package to GM#1"), "[DL] expected Bard fallback to log a self-targeted stage package");
}

function testSingleTargetBuffSpellFallsBackToSelfWhenNoAllyTarget(): void {
  const state = createRunningState("wayfinder");
  const [toma] = setParty(state, ["support_tank_toma"]);
  if (!toma) {
    throw new Error("[DM] spell fallback setup failed: missing Toma");
  }

  const events: EngineEvent[] = [];
  const casted = castSpell(state, toma, "gm", "Aegis", events, { supportMode: true });
  assert.equal(casted, true, "[DM] expected Aegis to cast even when ally-single target selection returns null");
  const spellCast = events.find(
    (event) => event.type === "SPELL_CAST" && event.spellId === "Aegis" && event.targetIds.includes(toma.id),
  );
  assert.ok(spellCast, "[DM] expected Aegis fallback cast to target self");
  const stageEvent = events.find(
    (event) => event.type === "STAGE_CHANGED" && event.targetKind === "gm" && event.targetId === toma.id && event.stat === "def" && event.delta === 1,
  );
  assert.ok(stageEvent, "[DM] expected self-fallback Aegis to apply DEF+1 to the caster");
  assert.equal(toma.stages.def, 1, "[DM] expected Toma to keep the self-fallback DEF stage after Aegis");
}

function testStageClampAndMultiplierTableUsePlusMinusThree(): void {
  assert.equal(clampStage(4), 3, "[BB] stage clamp should cap positive values at +3");
  assert.equal(clampStage(3), 3, "[BB] stage clamp should keep +3 unchanged");
  assert.equal(clampStage(-4), -3, "[BB] stage clamp should cap negative values at -3");
  assert.equal(clampStage(-3), -3, "[BB] stage clamp should keep -3 unchanged");
  assert.equal(getStageMultiplier(-3), 0.57, "[BB] stage -3 should use the 0.57 multiplier");
  assert.equal(getStageMultiplier(-2), 0.67, "[BB] stage -2 should use the 0.67 multiplier");
  assert.equal(getStageMultiplier(-1), 0.8, "[BB] stage -1 should use the 0.80 multiplier");
  assert.equal(getStageMultiplier(0), 1, "[BB] stage 0 should use the 1.00 multiplier");
  assert.equal(getStageMultiplier(1), 1.25, "[BB] stage +1 should use the 1.25 multiplier");
  assert.equal(getStageMultiplier(2), 1.5, "[BB] stage +2 should use the 1.50 multiplier");
  assert.equal(getStageMultiplier(3), 1.75, "[BB] stage +3 should use the 1.75 multiplier");
}

function testDefenseScalingUsesUncappedEffectiveDef(): void {
  const gmBase = { def: 12, stages: { atk: 0, def: 0, spd: 0 } };
  const gmBuffed = { def: 12, stages: { atk: 0, def: 1, spd: 0 } };
  const enemyBase = { def: 14, stages: { atk: 0, def: 0, spd: 0 } };

  assert.equal(getEffectiveGmDef(gmBase), 12, "[CS] expected GM effective DEF to keep values above 10");
  assert.equal(getEffectiveGmDef(gmBuffed), 15, "[CS] expected DEF stages to keep scaling past the old DEF 10 cap");
  assert.equal(getEffectiveEnemyDef(enemyBase), 14, "[CS] expected enemy effective DEF to keep values above 10");
  assert.equal(drBaseFromDef(12), 12 / 32, "[CS] expected DR to use DEF / (DEF + 20) without a hard cap");
  assert.ok(drBaseFromDef(12) > drBaseFromDef(10), "[CS] expected DEF 12 to provide more DR than DEF 10");
  assert.ok(
    drBaseFromDef(getEffectiveGmDef(gmBuffed)) > drBaseFromDef(getEffectiveGmDef(gmBase)),
    "[CS] expected DEF stages on high-DEF units to still increase DR",
  );
}

function testPhysicalRolePackageSyncsCompanionContent(): void {
  const mogu = GM_DEFS.physical_tank_mogu;
  const garo = GM_DEFS.physical_striker_garo;
  const tobo = GM_DEFS.physical_scout_tobo;
  const toma = GM_DEFS.support_tank_toma;
  const noro = GM_DEFS.trick_debuffer_noro;
  const koro = GM_DEFS.trick_scout_koro;
  const miri = GM_DEFS.trick_caster_miri;

  assert.equal(mogu.maxHp, 148, "[CT] expected Mogu Tank HP to match the reframe package");
  assert.deepEqual(mogu.spellIds, [], "[CT] expected Mogu Tank to become a pure tank with no spells");
  assert.equal(garo.atk, 21, "[CT] expected Garo Striker ATK to match the reframe package");
  assert.deepEqual(garo.spellIds, [], "[CT] expected Garo Striker to become a pure physical striker");
  assert.equal(tobo.atk, 18, "[CT] expected Tobo Scout ATK to match the fast-buff scout package");
  assert.equal(tobo.spd, 1.2, "[CT] expected Tobo Scout SPD to match the fast-buff scout package");
  assert.deepEqual(tobo.spellIds, ["Might"], "[CT] expected Tobo Scout to swap Venom for Might");
  assert.equal(toma.maxHp, 136, "[CT] expected Toma Tank HP to match the defensive-support package");
  assert.equal(toma.int, 12, "[CT] expected Toma Tank INT to match the defensive-support package");
  assert.equal(toma.mp, 38, "[CT] expected Toma Tank MP to match the defensive-support package");
  assert.equal(toma.spd, 1.15, "[CT] expected Toma Tank SPD to match the defensive-support package");
  assert.deepEqual(toma.spellIds, ["Aegis", "Cure", "Ward"], "[CT] expected Toma Tank to become an Aegis/Cure/Ward support tank");
  assert.deepEqual(noro.spellIds, ["Mute", "Slow", "Enfeeble"], "[CT] expected Noro to become a pure trick debuffer shell");
  assert.equal(koro.mp, 30, "[CT] expected Koro MP to match the trick scout package");
  assert.equal(koro.spd, 1.5, "[CT] expected Koro SPD to match the trick scout package");
  assert.deepEqual(koro.spellIds, ["Slumber", "Slow"], "[CT] expected Koro to combine Slumber and Slow");
  assert.deepEqual(miri.spellIds, ["Arc", "Enfeeble"], "[CT] expected Miri to swap Venom for Enfeeble");
}

function testOffensiveAoePoolUsesMaxTwoThenTargetCountDivisor(): void {
  assert.equal(getOffensiveAoeDivisor(1), 2, "[BC] expected offensive AoE divisor to floor at 2 for one target");
  assert.equal(getOffensiveAoeDivisor(2), 2, "[BC] expected offensive AoE divisor to stay at 2 for two targets");
  assert.equal(getOffensiveAoeDivisor(3), 3, "[BC] expected offensive AoE divisor to match hostile target count at three targets");
  assert.equal(getOffensiveAoePerTargetRaw(160, 1), 80, "[BC] expected one-target AoE raw to divide by 2");
  assert.equal(getOffensiveAoePerTargetRaw(160, 2), 80, "[BC] expected two-target AoE raw to divide by 2");
  assert.equal(getOffensiveAoePerTargetRaw(160, 3), 160 / 3, "[BC] expected three-target AoE raw to divide by 3");
}

function testSageRank3WaveCardUsesTheSamePoolDistributionRule(): void {
  const sageOne = runSpellCardScenario(780003, "sage_rank3", 1);
  const sageTwo = runSpellCardScenario(780003, "sage_rank3", 2);
  const sageThree = runSpellCardScenario(780003, "sage_rank3", 3);
  assert.equal(sageOne.damageEvents.length, 1, "[BD] expected sage_rank3 to hit one enemy when one resolves");
  assert.equal(sageTwo.damageEvents.length, 2, "[BD] expected sage_rank3 to hit two enemies when only two resolve");
  assert.equal(sageThree.damageEvents.length, 3, "[BD] expected sage_rank3 to hit three enemies when three resolve");
  assert.equal(
    sageOne.damageEvents[0] ?? 0,
    sageTwo.damageEvents[0] ?? 0,
    "[BD] expected sage_rank3 one-target and two-target casts to share the divisor=2 per-target damage",
  );
  assert.ok(
    (sageThree.damageEvents[0] ?? 0) < (sageTwo.damageEvents[0] ?? 0),
    "[BD] expected sage_rank3 Gale casts to drop per-target damage once the divisor becomes 3",
  );
  assert.ok(sageThree.totalDamage < sageTwo.totalDamage * 1.5, "[BD] expected three-target Wave total damage to grow sublinearly");
}

function testOffensiveAoeDoesNotRedistributeAfterMidResolutionKill(): void {
  const allDurable = runOffensiveSpellScenarioWithEnemies(780004, "Wave", [
    { name: "Durable 1", hp: 999 },
    { name: "Durable 2", hp: 999 },
    { name: "Durable 3", hp: 999 },
  ]);
  const weakLead = runOffensiveSpellScenarioWithEnemies(780004, "Wave", [
    { name: "Weak lead", hp: 1, maxHp: 10 },
    { name: "Durable 2", hp: 999 },
    { name: "Durable 3", hp: 999 },
  ]);
  assert.equal(weakLead.damageEvents.length, 3, "[BE] expected AoE spell cast to still resolve against all initially selected targets");
  assert.equal(
    weakLead.damageEvents[1] ?? 0,
    allDurable.damageEvents[1] ?? 0,
    "[BE] expected second target damage to stay fixed even if the first target dies mid-resolution",
  );
  assert.equal(
    weakLead.damageEvents[2] ?? 0,
    allDurable.damageEvents[2] ?? 0,
    "[BE] expected third target damage to stay fixed even if the first target dies mid-resolution",
  );
}

function testScoutUsesMightOnHighestAtkAlly(): void {
  const state = withSeed(271828, () => createRunningState("wayfinder"));
  const tobo = createGmUnitFromBase("physical_scout_tobo", 0, state.leaderPassives);
  const garo = createGmUnitFromBase("physical_striker_garo", 1, state.leaderPassives);
  state.gms = [tobo, garo];
  state.carriages = [createEmptyCarriage(tobo.id, 0), createEmptyCarriage(garo.id, 1)];
  state.battleStatus = "running";
  state.wave = 1;
  tobo.ct = 1.1;
  tobo.mp = tobo.mpMax;
  garo.ct = 0.2;
  garo.stages.atk = 0;
  garo.stageTimers.atk = 0;

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const mightCast = result.events.find(
    (event) => event.type === "SPELL_CAST" && event.casterKind === "gm" && event.casterId === tobo.id && event.spellId === "Might",
  );
  assert.ok(mightCast, "[I] expected Tobo Scout to use Might as the opening support spell");
  if (!mightCast || mightCast.type !== "SPELL_CAST") {
    throw new Error("[I] missing SPELL_CAST for Tobo Might");
  }
  assert.equal(mightCast.targetIds.length, 1, "[I] expected Tobo Scout Might to resolve on exactly one ally");
  assert.ok(
    mightCast.targetIds[0] === tobo.id || mightCast.targetIds[0] === garo.id,
    "[I] expected Tobo Scout Might to target a living ally in the current roster",
  );
}

function testScoutSkipsRedundantMightRefresh(): void {
  const state = withSeed(161803, () => createRunningState("wayfinder"));
  const tobo = createGmUnitFromBase("physical_scout_tobo", 0, state.leaderPassives);
  const garo = createGmUnitFromBase("physical_striker_garo", 1, state.leaderPassives);
  state.gms = [tobo, garo];
  state.carriages = [createEmptyCarriage(tobo.id, 0), createEmptyCarriage(garo.id, 1)];
  state.battleStatus = "running";
  state.wave = 1;
  tobo.ct = 1.1;
  tobo.mp = tobo.mpMax;
  garo.ct = 0.2;
  tobo.stages.atk = 1;
  tobo.stageTimers.atk = 3;
  garo.stages.atk = 1;
  garo.stageTimers.atk = 3;

  const result = step(state, { type: "RUN_TICK", dt: 0 });
  const castSpellIds = result.events.filter((event) => event.type === "SPELL_CAST").map((event) => event.spellId);
  assert.ok(!castSpellIds.includes("Might"), "[J] expected Tobo Scout to skip redundant Might refreshes");
  assert.ok(
    result.events.some((event) => event.type === "DAMAGE" && event.sourceKind === "gm"),
    "[J] expected Tobo Scout to fall back to a damage action when Might is already covered",
  );
}

function testEnemyAilmentUnlockRemainsWaveSeven(): void {
  const preUnlock = withSeed(424242, () => createRunningState("wayfinder"));
  const [tobo] = setParty(preUnlock, ["physical_scout_tobo"]);
  if (!tobo) {
    throw new Error("[K2] enemy ailment gating setup failed: missing Tobo");
  }
  preUnlock.battleStatus = "running";
  preUnlock.wave = 6;
  tobo.ct = 0;
  tobo.hp = tobo.hpMax;
  preUnlock.carriages = [createEmptyCarriage(tobo.id, 0)];
  preUnlock.enemyUnits = [createAilmentEnemy(preUnlock, "enemy-preunlock-sleep", ["sleep"], 1.1)];

  const preUnlockResult = step(preUnlock, { type: "RUN_TICK", dt: 0 });
  const enemyAilmentSpellIds = new Set(["Venom", "Slumber", "Mute"]);
  assert.ok(
    !preUnlockResult.events.some(
      (event) =>
        event.type === "SPELL_CAST" &&
        event.casterKind === "enemy" &&
        enemyAilmentSpellIds.has(event.spellId),
    ),
    "[K2] enemy ailment should stay gated before wave 7",
  );

  const unlocked = withSeed(424243, () => createRunningState("wayfinder"));
  const [unlockTobo] = setParty(unlocked, ["physical_scout_tobo"]);
  if (!unlockTobo) {
    throw new Error("[K2] enemy ailment gating setup failed: missing unlock Tobo");
  }
  unlocked.battleStatus = "running";
  unlocked.wave = 7;
  unlockTobo.ct = 0;
  unlockTobo.hp = unlockTobo.hpMax;
  unlocked.carriages = [createEmptyCarriage(unlockTobo.id, 0)];
  unlocked.enemyUnits = [createAilmentEnemy(unlocked, "enemy-unlock-sleep", ["sleep"], 1.1)];

  const unlockedResult = step(unlocked, { type: "RUN_TICK", dt: 0 });
  assert.ok(
    unlockedResult.events.some((event) => event.type === "SPELL_CAST" && event.casterKind === "enemy" && event.spellId === "Slumber"),
    "[K2] enemy ailment should remain available from wave 7 onward",
  );
}

function testHelpModelParsesTocAndBackFallback(): void {
  const markdown = readFileSync("docs/help/help_ForPlayer.md", "utf8");
  const helpDocument = parseHelpMarkdown(markdown);
  const rawH2Count = markdown.split(/\r?\n/).filter((line) => /^## /.test(line)).length;

  assert.equal(getHelpFrom("start"), "start", "[AF] expected start to remain a valid help entry point");
  assert.equal(getHelpFrom("camp"), "camp", "[AF] expected camp to remain a valid help entry point");
  assert.equal(getHelpFrom("result"), "result", "[AF] expected result to remain a valid help entry point");
  assert.equal(getHelpFrom("reward"), "start", "[AF] non-v1 help entry points should fall back to start");
  assert.equal(getHelpBackHref(getHelpFrom("bogus")), "/start", "[AF] invalid help return targets should fall back to /start");
  assert.equal(getHelpBackHref(getHelpFrom("camp")), "/camp", "[AF] camp help return target should resolve to /camp");
  assert.equal(helpDocument.toc.length, rawH2Count, "[AF] expected the TOC to follow every H2 in help_ForPlayer.md");
  assert.match(helpDocument.sections[0]?.title ?? "", /^1\.\s+/, "[AF] expected the first H2 to start the TOC");
  assert.match(helpDocument.sections.at(-1)?.title ?? "", /^\d+\.\s+/, "[AF] expected the final H2 to remain in the TOC");
  assert.ok((helpDocument.sections[0]?.id?.length ?? 0) > 0, "[AF] expected H2 ids to be generated");
  assert.ok((helpDocument.sections[1]?.id?.length ?? 0) > 0, "[AF] expected numbered prefixes to be removed from H2 ids");
  assert.equal(
    new Set(helpDocument.sections.map((section) => section.id)).size,
    helpDocument.sections.length,
    "[AF] expected title-based section slugs to stay unique",
  );
  assert.ok(helpDocument.intro.length > 0, "[AF] expected intro copy before the first H2 section");

  const flowSection = helpDocument.sections.find((section) => /^2\.\s+/.test(section.title));
  assert.ok(flowSection, "[AF] expected the gameplay-flow H2 section to be parsed");
  assert.ok(
    flowSection?.blocks.some((block) => block.type === "h3"),
    "[AF] expected H3 headings to remain section content instead of separate TOC entries",
  );
  const flowH3 = flowSection?.blocks.find((block) => block.type === "h3");
  assert.equal(flowH3?.type, "h3", "[AF] expected flow section to include an H3 heading");
  assert.ok((flowH3?.type === "h3" ? flowH3.id.length : 0) > 0, "[AF] expected H3 ids to inherit stable section slugs");

  const chainTableSection = helpDocument.sections.find((section) => /^6\.\s+/.test(section.title));
  assert.ok(chainTableSection, "[AF] expected the chain rank table H2 section to be parsed");
  const chainTables = chainTableSection?.blocks.filter((block) => block.type === "table") ?? [];
  assert.ok(chainTables.length >= 1, "[AF] expected the chain rank guidebook section to contain at least one markdown table");
  assert.equal(chainTables[0]?.type === "table" ? chainTables[0].headers[0] : null, "職業名", "[AF] expected markdown table headers to be parsed for help guidebook content");
  assert.ok(
    chainTables[0]?.type === "table" && chainTables[0].rows.some((row) => row[0] === "魔術師"),
    "[AF] expected markdown table rows to preserve player-facing chain entries",
  );
}

function testCampNextWaveBlockReasonIds(): void {
  const readyState = withSeed(700001, () => createRunningState("wayfinder"));
  assert.equal(getNextWaveBlockReasonId(readyState), null, "[AG] expected ready state to have no next-wave block reason");

  const unequippedState = withSeed(700002, () => createRunningState("wayfinder"));
  addCardToInventory(unequippedState, "warrior_rank1");
  assert.equal(
    getNextWaveBlockReasonId(unequippedState),
    "unequipped-cards",
    "[AG] expected extra inventory cards to report unequipped-cards",
  );

  const downState = withSeed(700003, () => createRunningState("wayfinder"));
  downState.gms = downState.gms.map((gm) => ({ ...gm, hp: 0, alive: false }));
  assert.equal(
    getNextWaveBlockReasonId(downState),
    "all-gms-down",
    "[AG] expected no living GM to report all-gms-down",
  );
}

function testFreeFirstRerollUsesSeparatePaidEscalationCounter(): void {
  const state = withSeed(700101, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[AH] missing reward state");
  }

  state.gold = 100;
  state.leaderPassives = [{ type: "SHOP_REROLL_FREE_FIRST", value: 1 }];

  const initialCost = getShopRerollCostWithLeaderPassives(
    state.reward.shop.rerollCount,
    state.reward.shop.paidRerollCount,
    state,
  );
  assert.equal(initialCost, 0, "[AH] expected free-first entitlement to show 0G before the first reroll");

  const afterFree = step(state, { type: "REWARD_SHOP_REROLL" }).state;
  if (!afterFree.reward) {
    throw new Error("[AH] missing reward state after free reroll");
  }
  assert.equal(afterFree.gold, 100, "[AH] free reroll should not spend gold");
  assert.equal(afterFree.reward.shop.rerollCount, 1, "[AH] free reroll should still increment total reroll actions");
  assert.equal(afterFree.reward.shop.paidRerollCount, 0, "[AH] free reroll must not increment paid escalation count");
  assert.equal(afterFree.resultSummary.shop.rerolls, 1, "[AH] result reroll count should include free rerolls");
  assert.equal(afterFree.resultSummary.shop.goldSpentOnRerolls, 0, "[AH] result gold spent should stay at 0 after free reroll");

  const nextCost = getShopRerollCostWithLeaderPassives(
    afterFree.reward.shop.rerollCount,
    afterFree.reward.shop.paidRerollCount,
    afterFree,
  );
  assert.equal(nextCost, 4, "[AH] expected next reroll cost to return to 4G after the free reroll");

  const afterPaid = step(afterFree, { type: "REWARD_SHOP_REROLL" }).state;
  if (!afterPaid.reward) {
    throw new Error("[AH] missing reward state after paid reroll");
  }
  assert.equal(afterPaid.gold, 96, "[AH] second reroll should spend 4G");
  assert.equal(afterPaid.reward.shop.rerollCount, 2, "[AH] second reroll should increment total reroll actions");
  assert.equal(afterPaid.reward.shop.paidRerollCount, 1, "[AH] second reroll should increment paid escalation count");
  assert.equal(afterPaid.resultSummary.shop.rerolls, 2, "[AH] result reroll count should include free and paid rerolls");
  assert.equal(afterPaid.resultSummary.shop.goldSpentOnRerolls, 4, "[AH] result gold spent should match the actual paid cost");

  const thirdCost = getShopRerollCostWithLeaderPassives(
    afterPaid.reward.shop.rerollCount,
    afterPaid.reward.shop.paidRerollCount,
    afterPaid,
  );
  assert.equal(thirdCost, 7, "[AH] expected the third reroll cost to escalate to 7G");
}

function testFreeFirstRerollDoesNotStackAcrossSources(): void {
  const state = withSeed(700102, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[AI] missing reward state");
  }

  state.gold = 100;
  state.leaderPassives = [{ type: "SHOP_REROLL_FREE_FIRST", value: 1 }];
  state.shopFreeFirstRerollUpgradeLevel = 1;
  state.reward.shop.freeFirstRerollUpgradeLevel = 1;

  const initialCost = getShopRerollCostWithLeaderPassives(
    state.reward.shop.rerollCount,
    state.reward.shop.paidRerollCount,
    state,
  );
  assert.equal(initialCost, 0, "[AI] multiple free-first sources should still grant only one free first reroll");

  const afterFree = step(state, { type: "REWARD_SHOP_REROLL" }).state;
  if (!afterFree.reward) {
    throw new Error("[AI] missing reward state after free reroll");
  }
  const nextCost = getShopRerollCostWithLeaderPassives(
    afterFree.reward.shop.rerollCount,
    afterFree.reward.shop.paidRerollCount,
    afterFree,
  );
  assert.equal(nextCost, 4, "[AI] second reroll should cost 4G even when both leader and upgrade grant free-first");
}

function testFreeFirstRerollUpgradeAppliesImmediatelyIfUnusedThisCamp(): void {
  const state = withSeed(700108, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[DJ] missing reward state");
  }

  state.gold = 100;

  const beforeUpgradeCost = getShopRerollCostWithLeaderPassives(
    state.reward.shop.rerollCount,
    state.reward.shop.paidRerollCount,
    state,
  );
  assert.equal(beforeUpgradeCost, 4, "[DJ] expected the first paid reroll to start at 4G before the upgrade");

  const afterUpgrade = step(state, { type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" }).state;
  if (!afterUpgrade.reward) {
    throw new Error("[DJ] missing reward state after free-first upgrade");
  }

  assert.equal(afterUpgrade.gold, 75, "[DJ] free-first upgrade should cost 25G in campaign");
  assert.equal(afterUpgrade.shopFreeFirstRerollUpgradeLevel, 1, "[DJ] engine state should gain the free-first upgrade immediately");
  assert.equal(afterUpgrade.reward.shop.freeFirstRerollUpgradeLevel, 1, "[DJ] reward state should mirror the free-first upgrade level immediately");

  const immediateCost = getShopRerollCostWithLeaderPassives(
    afterUpgrade.reward.shop.rerollCount,
    afterUpgrade.reward.shop.paidRerollCount,
    afterUpgrade,
  );
  assert.equal(immediateCost, 0, "[DJ] buying before any reroll should make the current camp's first reroll 0G immediately");
}

function testFreeFirstRerollUpgradeDoesNotRefundAfterCurrentCampUse(): void {
  const state = withSeed(700109, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[DK] missing reward state");
  }

  state.gold = 100;

  const afterPaidReroll = step(state, { type: "REWARD_SHOP_REROLL" }).state;
  if (!afterPaidReroll.reward) {
    throw new Error("[DK] missing reward state after first paid reroll");
  }

  assert.equal(afterPaidReroll.gold, 96, "[DK] first paid reroll should spend 4G before the upgrade is bought");
  assert.equal(afterPaidReroll.reward.shop.rerollCount, 1, "[DK] expected this camp to have already used its reroll");
  assert.equal(afterPaidReroll.reward.shop.paidRerollCount, 1, "[DK] expected the first paid reroll step to be consumed");

  const afterUpgrade = step(afterPaidReroll, { type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" }).state;
  if (!afterUpgrade.reward) {
    throw new Error("[DK] missing reward state after free-first upgrade");
  }

  assert.equal(afterUpgrade.gold, 71, "[DK] upgrade should charge its 25G price without refunding the earlier reroll");

  const nextCost = getShopRerollCostWithLeaderPassives(
    afterUpgrade.reward.shop.rerollCount,
    afterUpgrade.reward.shop.paidRerollCount,
    afterUpgrade,
  );
  assert.equal(nextCost, 7, "[DK] after rerolling already this camp, the upgrade should not retroactively zero the next reroll");
}

function testShopBuyIgnoresInventoryCap(): void {
  const state = withSeed(700103, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[AQ] missing reward state");
  }

  state.gold = 999;
  while (state.inventory.length < Math.max(12, state.inventoryCap)) {
    addCardToInventory(state, "warrior_rank1");
  }

  const buyIndex = state.reward.shop.offers.findIndex((offer) => offer !== null);
  if (buyIndex < 0) {
    throw new Error("[AQ] missing shop offer");
  }

  const beforeCount = state.inventory.length;
  const boughtOffer = state.reward.shop.offers[buyIndex];
  const afterBuy = step(state, { type: "REWARD_SHOP_BUY", index: buyIndex }).state;
  if (!afterBuy.reward) {
    throw new Error("[AQ] missing reward after shop buy");
  }

  assert.equal(afterBuy.inventory.length, beforeCount + 1, "[AQ] shop buy should succeed without forcing a drop");
  assert.equal(afterBuy.reward.shop.offers[buyIndex], null, "[AQ] bought shop offer should be consumed immediately");
  assert.equal(afterBuy.resultSummary.shop.cardsBought, 1, "[AQ] successful shop buy should increment cardsBought");
  assert.equal(
    afterBuy.inventory.some((card) => card.cardId === boughtOffer?.cardId),
    true,
    "[AQ] bought card should be added to inventory even when count is already 12+",
  );
}

function testFreeCTakeIgnoresInventoryCap(): void {
  const state = withSeed(700104, () => createCampRewardState("wayfinder"));
  if (!state.reward) {
    throw new Error("[AR] missing reward state");
  }

  while (state.inventory.length < Math.max(12, state.inventoryCap)) {
    addCardToInventory(state, "warrior_rank1");
  }

  state.reward.step = "freeC";
  state.reward.freeCardPicks.remaining = 1;
  state.reward.freeCardPicks.offer = { cardId: "priest_rank1", rarity: "C", price: 15 };
  state.reward.freeCardPicks.resolvedThisPick = false;

  const beforeCount = state.inventory.length;
  const afterTake = step(state, { type: "REWARD_TAKE_FREE_C" }).state;
  assert.equal(afterTake.inventory.length, beforeCount + 1, "[AR] free C take should succeed without forcing a drop");
  assert.equal(
    afterTake.inventory.some((card) => card.cardId === "priest_rank1"),
    true,
    "[AR] free C offer should be granted even when inventory count is already 12+",
  );
}

function testCampNextWaveStillOnlyDependsOnLivingGmAndUnequippedCards(): void {
  const readyState = withSeed(700105, () => createCampRewardState("wayfinder"));
  assert.equal(canProceedNextWave(readyState), true, "[AS] ready camp should proceed without checking resolved pending states");

  const blockedByUnequipped = withSeed(700106, () => createCampRewardState("wayfinder"));
  addCardToInventory(blockedByUnequipped, "warrior_rank1");
  assert.equal(
    canProceedNextWave(blockedByUnequipped),
    false,
    "[AS] unequipped cards should still block next wave",
  );

  const blockedByDeadParty = withSeed(700107, () => createCampRewardState("wayfinder"));
  blockedByDeadParty.gms = blockedByDeadParty.gms.map((gm) => ({ ...gm, hp: 0, alive: false }));
  assert.equal(canProceedNextWave(blockedByDeadParty), false, "[AS] no living GM should still block next wave");
}

function testCampInventoryUiUsesCountOnlyAndNoFullWarning(): void {
  const campHeaderEn = t("en", "camp.header.inv", { count: 12, cap: 12 });
  const campHeaderJa = t("ja", "camp.header.inv", { count: 12, cap: 12 });
  const inventoryTotalEn = t("en", "camp.inventory.total", { count: 12, cap: 12 });
  const inventoryTotalJa = t("ja", "camp.inventory.total", { count: 12, cap: 12 });

  assert.equal(campHeaderEn.includes("/"), false, "[AT] camp header inventory count should not render count/cap in English");
  assert.equal(campHeaderJa.includes("/"), false, "[AT] camp header inventory count should not render count/cap in Japanese");
  assert.equal(inventoryTotalEn.includes("/"), false, "[AT] inventory total should not render count/cap in English");
  assert.equal(inventoryTotalJa.includes("/"), false, "[AT] inventory total should not render count/cap in Japanese");

  const offersPanelSource = readFileSync("src/components/camp/OffersPanel.tsx", "utf8");
  assert.equal(
    offersPanelSource.includes("inventoryFullChooseDrop"),
    false,
    "[AT] camp offers UI should not reference the old Inventory full warning",
  );
  assert.equal(
    offersPanelSource.includes("pendingBuyIndex"),
    false,
    "[AT] camp offers UI should not reference pending shop-buy drop selection",
  );
}

function testCardPlayerFacingTitlesAndSummaries(): void {
  assert.equal(translateCardName("ja", CARD_DEFS.warrior_rank1), "戦士 R1", "[BF] warrior title should use job + rank in ja");
  assert.equal(translateCardName("ja", CARD_DEFS.swordsman_rank3), "剣士 R3", "[BF] swordsman title should use job + rank in ja");
  assert.equal(translateCardName("ja", CARD_DEFS.priest_rank2), "僧侶 R2", "[BF] priest title should use job + rank in ja");
  assert.equal(translateCardName("en", CARD_DEFS.warrior_rank1), "Warrior R1", "[BF] warrior title should use job + rank in en");

  const warriorSummaryJa = formatCardEffectSummary("ja", CARD_DEFS.warrior_rank1);
  assert.equal(warriorSummaryJa.includes("Axe Hit"), false, "[BF] summary should not expose raw action names");
  assert.match(warriorSummaryJa, /物理攻撃/, "[BF] warrior summary should come from schema");

  const knightDescriptionJa = formatCardEffectDescription("ja", CARD_DEFS.knight_rank3);
  assert.equal(knightDescriptionJa.includes("Grant DEF+3"), false, "[BF] description should not expose raw english copy");
  assert.match(knightDescriptionJa, /DEF\+3/, "[BF] knight description should describe the stage package");

  const sageSummaryJa = formatCardEffectSummary("ja", CARD_DEFS.sage_rank3);
  assert.ok(
    sageSummaryJa.includes(translateSpellName("ja", "Mending Light")) || sageSummaryJa.includes(translateSpellName("ja", "Gale")),
    "[BF] sage rank3 should summarize the adaptive weak spell pair",
  );
  assert.match(sageSummaryJa, /4連携/, "[BF] tier4 note should be included in schema summary");

  const mageRank1SummaryJa = formatCardEffectSummary("ja", CARD_DEFS.mage_rank1);
  assert.ok(mageRank1SummaryJa.includes(`${translateSpellName("ja", "Arc")}を発動`), "[BF] mage rank1 summary should keep the normal base action");
  assert.ok(mageRank1SummaryJa.includes(`${translateSpellName("ja", "Ray")}を発動`), "[BF] mage rank1 tier4 note should explain the rank3 base action");

  const priestRank1SummaryJa = formatCardEffectSummary("ja", CARD_DEFS.priest_rank1);
  assert.match(priestRank1SummaryJa, /HPを15回復/, "[BF] priest rank1 summary should keep the normal base heal");
  assert.match(priestRank1SummaryJa, /HPを80回復/, "[BF] priest rank1 tier4 note should explain the rank3 base heal");
  assert.match(priestRank1SummaryJa, /味方全体を全回復/, "[BF] priest rank1 tier4 note should mention the full-party heal bonus");

  const warriorTier2Tooltip = formatChainTierTooltip("ja", "warrior", 2);
  assert.equal(warriorTier2Tooltip?.title, "2連携 戦士 R2効果", "[BF] chain tier2 tooltip should resolve to the job family rank2 title");
  assert.match(warriorTier2Tooltip?.summary ?? "", /ATK\+30%/, "[BF] chain tier2 tooltip should show the rank2 effect summary");

  const mageTier4Tooltip = formatChainTierTooltip("ja", "mage", 4);
  assert.equal(mageTier4Tooltip?.title, "4連携 魔術士 最終効果", "[BF] chain tier4 tooltip should use the family final-effect title");
  assert.ok(
    (mageTier4Tooltip?.summary ?? "").includes(`${translateSpellName("ja", "Ray")}を発動`),
    "[BF] bonus-action chain tooltip should mention the rank3 base effect",
  );
  assert.match(mageTier4Tooltip?.summary ?? "", /SPD\+1/, "[BF] bonus-action chain tooltip should mention the tier4 bonus");
}

function testNoSameIdTailBuffLogRemains(): void {
  const result = withSeed(740011, () => {
    const state = createRunningState("wayfinder");
    const [garo] = setParty(state, ["physical_striker_garo"]);
    if (!garo) {
      throw new Error("[BG] setup failed: missing Garo");
    }
    state.battleStatus = "running";
    state.wave = 7;
    garo.ct = 1.1;
    garo.mp = 0;
    garo.spellIds = [];
    setCarriageCards(state, garo.id, ["warrior_rank1", "warrior_rank1", "warrior_rank1", "warrior_rank1"]);
    state.enemyUnits = [createConfiguredEnemy(state, 0, { unitId: "enemy-bg", name: "Dummy", hp: 999, ct: 0, spd: 0.5 })];
    return step(state, { type: "RUN_TICK", dt: 0 });
  });

  assert.ok(
    !result.events.some((event) => event.type === "LOG" && /same-id tail buff/i.test(event.message)),
    "[BG] runtime logs should no longer mention same-id tail buffs",
  );
}

function testCurrentBattleContextRequiresRunPhaseAndPreparedRoster(): void {
  const runningState = withSeed(751001, () => createRunningState("wayfinder"));

  assert.equal(
    hasCurrentBattleContext("run", "idle", runningState.enemyUnits),
    true,
    "[BQ] run phase with a prepared hostile roster should count as the current battle context",
  );
  assert.equal(
    hasCurrentBattleContext("camp", "ended", runningState.enemyUnits),
    false,
    "[BQ] camp phase should not expose a current battle context",
  );
  assert.equal(
    hasCurrentBattleContext("run", "ended", runningState.enemyUnits),
    false,
    "[BQ] ended battles should not expose a current battle context",
  );
  assert.equal(
    hasCurrentBattleContext("run", "idle", []),
    false,
    "[BQ] empty hostile rosters should not expose a current battle context",
  );
}

function testCurrentSubBattleEventSliceStartsAtCurrentBoundary(): void {
  const previousDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-old",
    amount: 9,
  } as const;
  const currentDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-new",
    amount: 12,
  } as const;

  const waveStartSlice = sliceCurrentSubBattleEvents(
    [
      previousDamage,
      { type: "LOG", message: "Wave 2 begins" },
    ],
    2,
    0,
  );
  assert.deepEqual(
    waveStartSlice,
    [],
    "[BR] wave start should not carry previous battle events until the new sub-battle emits its own events",
  );

  const nextSubBattleSlice = sliceCurrentSubBattleEvents(
    [
      { type: "LOG", message: "Wave 2 begins" },
      previousDamage,
      { type: "WAVE_CLEARED", wave: 2, subBattleIndex: 0, battlesThisWave: 3, waveCompleted: false },
      { type: "LOG", message: "Inter-battle heal +14 HP / +0 MP total" },
      { type: "LOG", message: "Battle 1/3 cleared; next battle 2/3 ready" },
      currentDamage,
    ],
    2,
    1,
  );
  assert.deepEqual(
    nextSubBattleSlice,
    [currentDamage],
    "[BR] sub-battle slice should drop previous-battle events and transition logs once the next roster is ready",
  );
}

function testCurrentWaveEventSliceRetainsSameWaveHistoryUntilWaveCompletion(): void {
  const previousWaveDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-old-wave",
    amount: 8,
  } as const;
  const battleOneDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-wave2-battle1",
    amount: 9,
  } as const;
  const battleTwoDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-wave2-battle2",
    amount: 12,
  } as const;

  const slice = sliceCurrentWaveEvents(
    [
      previousWaveDamage,
      { type: "LOG", message: "Wave 2 begins" },
      battleOneDamage,
      { type: "WAVE_CLEARED", wave: 2, subBattleIndex: 0, battlesThisWave: 3, waveCompleted: false },
      { type: "LOG", message: "Inter-battle heal +14 HP / +0 MP total" },
      { type: "LOG", message: "Battle 1/3 cleared; next battle 2/3 ready" },
      battleTwoDamage,
    ],
    2,
  );
  assert.deepEqual(
    slice,
    [
      battleOneDamage,
      { type: "WAVE_CLEARED", wave: 2, subBattleIndex: 0, battlesThisWave: 3, waveCompleted: false },
      { type: "LOG", message: "Inter-battle heal +14 HP / +0 MP total" },
      { type: "LOG", message: "Battle 1/3 cleared; next battle 2/3 ready" },
      battleTwoDamage,
    ],
    "[BR2] wave-scoped events should retain prior same-wave sub-battle history and transition logs",
  );
}

function testCurrentWaveEventSliceClearsAtWaveBoundary(): void {
  const waveTwoDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-wave2",
    amount: 14,
  } as const;

  const nextWaveSlice = sliceCurrentWaveEvents(
    [
      { type: "LOG", message: "Wave 2 begins" },
      waveTwoDamage,
      { type: "WAVE_CLEARED", wave: 2, subBattleIndex: 2, battlesThisWave: 3, waveCompleted: true },
      { type: "LOG", message: "Camp recovery +40 HP / +0 MP total" },
      { type: "LOG", message: "Wave 3 begins" },
    ],
    3,
  );
  assert.deepEqual(
    nextWaveSlice,
    [],
    "[BR3] wave-scoped events should reset when the next wave begins but before new battle events arrive",
  );
}

function testLiveWaveLogScopeStaysVisibleDuringWaveClearOverlay(): void {
  assert.equal(
    getLiveWaveLogScope("run", 4, 3),
    4,
    "[BR4] run phase should use the current wave for live log scope",
  );
  assert.equal(
    getLiveWaveLogScope("camp", 4, 3),
    3,
    "[BR4] wave-clear overlay should keep showing the just-cleared wave log until camp transition",
  );
  assert.equal(
    getLiveWaveLogScope("camp", 1, null),
    null,
    "[BR4] initial camp should not expose any live battle log scope",
  );
  assert.equal(
    getLiveWaveLogScope("result", 20, 20),
    null,
    "[BR4] result phase should not expose live battle log scope",
  );
}

function testCurrentWaveEventSliceFallsBackToPreviousWaveClearBoundary(): void {
  const carriedWaveDamage = {
    type: "DAMAGE",
    sourceKind: "gm",
    sourceId: "gm-1",
    targetKind: "enemy",
    targetId: "enemy-wave3",
    amount: 18,
  } as const;

  const slice = sliceCurrentWaveEvents(
    [
      { type: "LOG", message: "Wave 2 begins" },
      { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-1", targetKind: "enemy", targetId: "enemy-wave2", amount: 12 },
      { type: "WAVE_CLEARED", wave: 2, subBattleIndex: 2, battlesThisWave: 3, waveCompleted: true },
      { type: "LOG", message: "Camp recovery +40 HP / +0 MP total" },
      carriedWaveDamage,
    ],
    3,
  );
  assert.deepEqual(
    slice,
    [
      { type: "LOG", message: "Camp recovery +40 HP / +0 MP total" },
      carriedWaveDamage,
    ],
    "[BR5] when the current wave start log is not present yet, wave-scoped events should fall back to the previous wave-clear boundary",
  );
}

function testEnemyTargetPreviewOnlyUsesAuthoritativeLocks(): void {
  const state = createRunningState("wayfinder");
  const [gm1, gm2] = state.gms;
  const [enemyBase] = state.enemyUnits;
  if (!gm1 || !enemyBase) {
    throw new Error("[BS2] setup failed: missing gm or enemy");
  }

  const extraGm = gm2 ?? createGmUnitFromBase("support_healer_pico", 1, state.leaderPassives);
  const gms = [
    { ...gm1, id: "gm-lock-1", alive: true, hp: gm1.hpMax },
    { ...extraGm, id: "gm-lock-2", alive: true, hp: extraGm.hpMax },
  ];

  const preview = collectAuthoritativeEnemyTargetPreview(
    [
      createConfiguredEnemy(state, 0, {
        unitId: "enemy-locked",
        name: "Locked Wolf",
        hp: 10,
        lockedTargetGmId: "gm-lock-1",
        lockRemainingTicks: 2,
      }),
      createConfiguredEnemy(state, 1, {
        unitId: "enemy-unlocked",
        name: "Free Wolf",
        hp: 10,
        lockedTargetGmId: null,
        lockRemainingTicks: 0,
      }),
      createConfiguredEnemy(state, 2, {
        unitId: "enemy-stale",
        name: "Stale Wolf",
        hp: 10,
        lockedTargetGmId: "gm-lock-2",
        lockRemainingTicks: 0,
      }),
      {
        ...enemyBase,
        unitId: "enemy-dead",
        name: "Dead Wolf",
        hp: 0,
        alive: false,
        lockedTargetGmId: "gm-lock-1",
        lockRemainingTicks: 2,
      },
    ],
    gms,
  );

  assert.equal(
    preview.byEnemyUnitId["enemy-locked"],
    "gm-lock-1",
    "[BS2] expected locked single-target intent to be previewable",
  );
  assert.equal(
    preview.byEnemyUnitId["enemy-unlocked"],
    null,
    "[BS2] expected unlocked enemies not to expose a heuristic target preview",
  );
  assert.equal(
    preview.byEnemyUnitId["enemy-stale"],
    null,
    "[BS2] expected expired locks not to expose a target preview",
  );
  assert.equal(
    preview.byEnemyUnitId["enemy-dead"],
    null,
    "[BS2] expected dead enemies not to expose a target preview",
  );
  assert.deepEqual(
    preview.highlightedGmIds,
    ["gm-lock-1"],
    "[BS2] expected only authoritative locked targets to be highlighted",
  );
}

function testCampaignWaveTenMilestoneAddsGoldOnly(): void {
  const state = createMilestoneCampState("campaign", 10, "elite", 200);
  const entered = withSeed(880001, () => enterReward(state));
  assert.equal(entered.state.reward?.step, "milestone", "[BY2] campaign wave 10 should enter the milestone step");
  assert.equal(entered.state.reward?.milestone?.bonusGold, 60, "[BY2] campaign wave 10 milestone should grant +60G");
  assert.deepEqual(entered.state.reward?.milestone?.offers ?? [], [], "[BY2] campaign milestone should not offer boon choices");
  assert.equal(entered.state.gold, 260, "[BY2] campaign wave 10 should add milestone gold on reward entry");
  assert.equal(entered.state.resultSummary.milestoneBonusGold, 60, "[BY2] campaign milestone gold should be tracked separately");

  const continued = step(entered.state, { type: "REWARD_MILESTONE_CONTINUE" }).state;
  assert.equal(continued.reward?.step, "captureGM", "[BY2] milestone continue should return to capture flow");
  assert.equal(
    (continued.reward?.capture.offers ?? []).every((offer) => (offer.qualityLevel ?? 0) === 1),
    true,
    "[BY2] campaign capture offers should start at Q1 after wave 10 clear",
  );
  assert.deepEqual(
    continued.resultSummary.milestoneHistory.map((entry) => ({
      wave: entry.wave,
      kind: entry.milestoneKind,
      gold: entry.bonusGold,
    })),
    [{ wave: 10, kind: "campaignChapter", gold: 60 }],
    "[BY2] campaign milestone history should record wave, kind, and bonus gold",
  );
}

function testEndlessEliteMilestoneAddsGoldOnly(): void {
  const state = createMilestoneCampState("endless", 5, "elite", 150);
  const entered = withSeed(880002, () => enterReward(state));
  assert.equal(entered.state.reward?.step, "milestone", "[BZ2] endless elite should enter the milestone step");
  assert.equal(entered.state.reward?.milestone?.bonusGold, 25, "[BZ2] endless elite should grant +25G");
  assert.deepEqual(entered.state.reward?.milestone?.offers ?? [], [], "[BZ2] endless elite should not offer boon choices");
  assert.equal(entered.state.gold, 175, "[BZ2] endless elite should apply milestone gold immediately");

  const continued = step(entered.state, { type: "REWARD_MILESTONE_CONTINUE" }).state;
  assert.equal(
    (continued.reward?.capture.offers ?? []).every((offer) => (offer.qualityLevel ?? 0) === 0),
    true,
    "[BZ2] endless elite should keep capture offers at Q0 before the first boss clear",
  );
  assert.deepEqual(
    continued.resultSummary.milestoneHistory.map((entry) => ({
      kind: entry.milestoneKind,
      gold: entry.bonusGold,
    })),
    [{ kind: "endlessElite", gold: 25 }],
    "[BZ2] endless elite milestone history should remain gold-only",
  );
}

function testEndlessBossMilestoneAddsGoldOnlyAndUnlocksQ1Capture(): void {
  const state = createMilestoneCampState("endless", 10, "boss", 300);
  const entered = withSeed(880003, () => enterReward(state));
  assert.equal(entered.state.reward?.step, "milestone", "[CA2] endless boss should enter the milestone step");
  assert.equal(entered.state.reward?.milestone?.bonusGold, 55, "[CA2] endless boss should grant +55G");
  assert.deepEqual(entered.state.reward?.milestone?.offers ?? [], [], "[CA2] endless boss should not offer boon choices");
  assert.equal(entered.state.gold, 355, "[CA2] endless boss should apply milestone gold immediately");
  assert.equal(entered.state.resultSummary.milestoneBonusGold, 55, "[CA2] milestone bonus total should accumulate bonus gold only");

  const continued = step(entered.state, { type: "REWARD_MILESTONE_CONTINUE" }).state;
  assert.equal(
    (continued.reward?.capture.offers ?? []).every((offer) => (offer.qualityLevel ?? 0) === 1),
    true,
    "[CA2] endless capture offers should become Q1 after the first boss clear",
  );
}

function testBaseCaptureQualityDefaultsByMode(): void {
  const campaignCamp = createCampRewardState("wayfinder");
  assert.equal(
    (campaignCamp.reward?.capture.offers ?? []).every((offer) => (offer.qualityLevel ?? 0) === 0),
    true,
    "[CA3] campaign capture offers should default to Q0 before wave 10",
  );

  const endlessElite = step(
    withSeed(880004, () => enterReward(createMilestoneCampState("endless", 5, "elite", 120))).state,
    { type: "REWARD_MILESTONE_CONTINUE" },
  ).state;
  assert.equal(
    (endlessElite.reward?.capture.offers ?? []).every((offer) => (offer.qualityLevel ?? 0) === 0),
    true,
    "[CA3] endless capture offers should stay Q0 before the first boss clear",
  );
}

function testDeterministicCaptureTracksStandardAndPremiumCounts(): void {
  const standardState = step(createInitialState(), {
    type: "START_RUN",
    leaderId: "wayfinder",
    enemyWaveBudgetMultiplier: 0.8,
  }).state;
  if (standardState.phase !== "camp" || !standardState.reward) {
    throw new Error("[CA6] missing initial camp reward state");
  }
  standardState.gold = 999;
  const standardOffer = standardState.reward.capture.offers[0];
  if (!standardOffer) {
    throw new Error("[CA6] missing standard capture offer");
  }

  const afterStandard = step(standardState, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "MID" }).state;
  const standardJoined = afterStandard.gms.find((gm) => !standardState.gms.some((prev) => prev.id === gm.id));
  assert.ok(standardJoined, "[CA6] standard capture should always recruit");
  if (!standardJoined) {
    throw new Error("[CA6] missing standard capture recruit");
  }
  assert.equal(standardJoined.qualityLevel, standardOffer.qualityLevel ?? 0, "[CA6] standard capture should use baseline quality");
  assert.equal(afterStandard.gold, 964, "[CA6] standard capture should cost 35G");
  assert.equal(afterStandard.resultSummary.shop.captureCount, 1, "[CA6] standard capture should increment captureCount");
  assert.equal(afterStandard.resultSummary.shop.premiumCaptureCount, 0, "[CA6] standard capture should not increment premiumCaptureCount");
  assert.equal(afterStandard.resultSummary.shop.captureAttempts, 1, "[CA6] legacy captureAttempts should still increment");
  assert.equal(afterStandard.resultSummary.shop.captureSuccesses, 1, "[CA6] legacy captureSuccesses should still increment");

  const premiumState = step(createInitialState(), {
    type: "START_RUN",
    leaderId: "wayfinder",
    enemyWaveBudgetMultiplier: 0.8,
  }).state;
  if (premiumState.phase !== "camp" || !premiumState.reward) {
    throw new Error("[CA6] missing premium camp reward state");
  }
  premiumState.gold = 999;
  const premiumOffer = premiumState.reward.capture.offers[0];
  if (!premiumOffer) {
    throw new Error("[CA6] missing premium capture offer");
  }

  const afterPremium = step(premiumState, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "EXTRA" }).state;
  const premiumJoined = afterPremium.gms.find((gm) => !premiumState.gms.some((prev) => prev.id === gm.id));
  assert.ok(premiumJoined, "[CA6] premium capture should always recruit");
  if (!premiumJoined) {
    throw new Error("[CA6] missing premium capture recruit");
  }
  assert.equal(premiumJoined.qualityLevel, 1, "[CA6] premium capture should raise Q0 baseline to Q1");
  assert.equal(premiumOffer.qualityLevel ?? 0, 0, "[CA6] initial premium test expects Q0 baseline");
  assert.equal(afterPremium.gold, 944, "[CA6] premium capture should cost 55G from Q0 baseline");
  assert.equal(afterPremium.resultSummary.shop.captureCount, 0, "[CA6] premium capture should not increment standard captureCount");
  assert.equal(afterPremium.resultSummary.shop.premiumCaptureCount, 1, "[CA6] premium capture should increment premiumCaptureCount");
}

function testPremiumCaptureUsesQ2AfterQ1Baseline(): void {
  const entered = withSeed(880005, () => enterReward(createMilestoneCampState("campaign", 10, "elite", 300)));
  const continued = step(entered.state, { type: "REWARD_MILESTONE_CONTINUE" }).state;
  if (continued.phase !== "camp" || !continued.reward) {
    throw new Error("[CA7] missing post-milestone camp state");
  }
  continued.gold = 999;
  const offer = continued.reward.capture.offers[0];
  if (!offer) {
    throw new Error("[CA7] missing Q1 baseline capture offer");
  }
  assert.equal(offer.qualityLevel ?? 0, 1, "[CA7] campaign chapter capture baseline should be Q1");

  const afterPremium = step(continued, { type: "CAMP_CAPTURE_ATTEMPT", offerIndex: 0, tier: "EXTRA" }).state;
  const joined = afterPremium.gms.find((gm) => !continued.gms.some((prev) => prev.id === gm.id));
  assert.ok(joined, "[CA7] premium Q1 capture should recruit");
  if (!joined) {
    throw new Error("[CA7] missing premium Q1 recruit");
  }
  assert.equal(joined.qualityLevel, 2, "[CA7] premium capture should raise Q1 baseline to Q2");
  assert.equal(afterPremium.gold, 924, "[CA7] premium capture should cost 75G from Q1 baseline");
  assert.ok(joined.qualityLevel <= 2, "[CA7] premium capture should not join directly at Q3");
}

function testGmQualityUpgradeUsesPriceTableAndTracksSpend(): void {
  const state = createCampRewardState("wayfinder");
  setParty(state, ["physical_tank_mogu"]);
  state.gold = 999;

  assert.equal(getGmQualityPrice(0), 25, "[CA4] GM quality Q0->Q1 should cost 25G");
  assert.equal(getGmQualityPrice(1), 55, "[CA4] GM quality Q1->Q2 should cost 55G");
  assert.equal(getGmQualityPrice(2), 95, "[CA4] GM quality Q2->Q3 should cost 95G");

  const before = state.gms[0];
  const beforeWeight = getGmUnitWeight(before);
  const upgraded = step(state, { type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId: before.id }).state;
  const after = upgraded.gms[0];

  assert.equal(after.qualityLevel, 1, "[CA4] GM quality upgrade should raise quality to Q1");
  assert.equal(after.hpMax, before.hpMax + 10, "[CA4] Mogu Q1 should add +10 HP");
  assert.equal(after.hp, before.hp + 10, "[CA4] quality HP gain should also heal by the same amount");
  assert.equal(after.def, before.def + 1, "[CA4] Mogu Q1 should add +1 DEF");
  assert.equal(getGmUnitWeight(after), beforeWeight + 1, "[CA4] GM quality should add +1 weight per quality step");
  assert.equal(upgraded.gold, 974, "[CA4] GM quality upgrade should spend 25G at Q0");
  assert.equal(upgraded.reward?.shop.gmQualityUpgradeBought, true, "[CA4] GM quality purchase should lock for the camp");
  assert.equal(upgraded.resultSummary.shop.gmQualityPurchases, 1, "[CA4] result summary should count GM quality purchases");
  assert.equal(upgraded.resultSummary.shop.goldSpentOnGmQuality, 25, "[CA4] result summary should track GM quality gold spend");
}

function testGmQualityUpgradeCanBeBoughtOverCapButStaysBlocked(): void {
  const state = createCampRewardState("wayfinder");
  setParty(state, ["physical_tank_mogu"]);
  state.inventory = [];
  state.gold = 999;

  const gm = state.gms[0];
  const carriage = state.carriages[0];
  const currentUsed = getGmUnitWeight(gm) + calcDeckWeight(state, carriage.slots);
  carriage.weightCap = currentUsed - 1;
  assert.equal(getNextWaveBlockReasonId(state), "cap-exceeded", "[CA5] setup should already be over CAP");

  const upgraded = step(state, { type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId: gm.id }).state;
  assert.equal(upgraded.gms[0].qualityLevel, 1, "[CA5] over-CAP camp should still allow GM quality purchase");
  assert.equal(upgraded.resultSummary.shop.gmQualityPurchases, 1, "[CA5] GM quality purchase should still be recorded");
  assert.equal(getNextWaveBlockReasonId(upgraded), "cap-exceeded", "[CA5] next wave should remain blocked by CAP");
  assert.equal(canProceedNextWave(upgraded), false, "[CA5] over-CAP camp should not proceed to next wave");

  const secondAttempt = step(upgraded, { type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId: upgraded.gms[0].id }).state;
  assert.equal(secondAttempt.gms[0].qualityLevel, 1, "[CA5] GM quality should only be purchasable once per camp");
  assert.equal(secondAttempt.resultSummary.shop.gmQualityPurchases, 1, "[CA5] second GM quality attempt should not add another purchase");
  assert.equal(secondAttempt.resultSummary.shop.goldSpentOnGmQuality, 25, "[CA5] second GM quality attempt should not spend more gold");
}

function testCampFirstRunGuideAutoOpenContract(): void {
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "campaign", wave: 1, lastClearedWave: null, consumed: false }),
    true,
    "[DI] first pre-wave1 campaign camp should auto-open the guide",
  );
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "endless", wave: 1, lastClearedWave: null, consumed: false }),
    true,
    "[DI] first pre-wave1 endless camp should auto-open the guide",
  );
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "campaign", wave: 1, lastClearedWave: 1, consumed: false }),
    false,
    "[DI] post-wave1-clear camp should not auto-open the guide",
  );
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "tenwave", wave: 1, lastClearedWave: null, consumed: false }),
    false,
    "[DI] tenwave should not auto-open the guide",
  );
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "campaign", wave: 1, lastClearedWave: null, consumed: true }),
    false,
    "[DI] consumed guide should not auto-open again",
  );
  assert.equal(
    shouldAutoOpenCampFirstRunGuide({ runMode: "campaign", wave: 2, lastClearedWave: null, consumed: false }),
    false,
    "[DI] later camps should not auto-open the guide",
  );
  assert.deepEqual(
    getCampGuidePresentation("capture"),
    {
      offerTab: "capture",
      primaryArea: "offers-pane",
      spotlightAreas: ["offers-pane"],
    },
    "[DI] capture step should spotlight the full offers pane",
  );
  assert.deepEqual(
    getCampGuidePresentation("premium"),
    {
      offerTab: "capture",
      primaryArea: "offers-pane",
      spotlightAreas: ["offers-pane", "capture-grade-tabs"],
    },
    "[DI] premium step should keep the offers pane visible and spotlight its grade tabs",
  );
  assert.deepEqual(
    getCampGuidePresentation("cap"),
    {
      offerTab: "upgrades",
      primaryArea: "upgrade-panel",
      spotlightAreas: ["upgrade-panel"],
    },
    "[DI] cap step should switch to upgrades and spotlight the upgrade panel",
  );
  assert.deepEqual(
    getCampGuidePresentation("shop"),
    {
      offerTab: "shop",
      primaryArea: "offers-pane",
      spotlightAreas: ["offers-pane", "gm-panel"],
    },
    "[DI] shop step should switch to the shop tab and spotlight offers plus equip areas",
  );
}

function main(): void {
  try {
    testQueueStageAndTie();
    testConsumedUntilCycleRelease();
    testCombatTickProgress();
    testNativeActionResolvedBoundaries();
    testNativeActionBoundaryTurnLogGrouping();
    testTerminalNativeActionBoundary();
    testTerminalCarriageActionBoundary();
    testTerminalEnemyActionVisualBoundary();
    testNativeActionPresentationBatchLifecycle();
    testSubBattleEnemyUnitIdentity();
    testCampaignModeWaveStructure();
    testCampaignEncounterBudgetsAndPackages();
    testCampaignNormalEnemyUnlocksAndGrowthProfiles();
    testCampaignNormalEnemyVarietyAndDuplication();
    testStartRunStoresSelectedNormalEnemyCourse();
    testCampaignNormalEnemyRoleAwareLoadouts();
    testCampaignNormalEnemySupportLoadouts();
    testCampaignEconomyTables();
    testCampaignSpecialEnemyActions();
    testHistoricalBattleLogGrouping();
    testBattleLogHidesInternalProcessCopy();
    testBattleLogCompactsAoeChildrenUnderOneHeader();
    testBattleLogSelfTargetLinesDoNotRepeatSourceAndTarget();
    testBattleLogAggregatesMultiStageChangesPerTarget();
    testEnemyDebuffRuntimeUsesStageOnlyEvents();
    testBossAddDebuffRuntimeUsesStageOnlyEvents();
    testBattleLogEnemyDebuffUsesStageOnlyWording();
    testCommonEnemyAoeUsesPoolDivisor();
    testWaveTenBossStepFourAoeRemainsUnchanged();
    testWaveTenBossChargeEmitsTypedProgress();
    testEncounterBoundaryStopsRemainingCardHits();
    testInterBattleMpRecoveryBaselineAndLeaderBonus();
    testNextWaveResetsCarriagePointerAndConsumption();
    testTankPrefersUsefulMightOverSafeAegis();
    testTankPassiveHateIsRoleDerivedAndActionIndependent();
    testTankGuardFallbackAppliesExtendedFocusLock();
    testTankFocusLockRedirectsSingleTargetDebuff();
    testTankFocusLockRedirectsSingleTargetAilment();
    testDeadTankClearsStaleFocusLock();
    testScoutUsesMightOnHighestAtkAlly();
    testScoutSkipsRedundantMightRefresh();
    testEnemyAilmentUnlockRemainsWaveSeven();
    testTankUsesAegisOnFocusedUnshieldedTarget();
    testResultCaptureJoinedWaveUsesNextPlayableWave();
    testResultInitialCampCaptureUsesWaveOne();
    testResultTeamDamageWhileActiveUsesParticipatingWindow();
    testResultEnsureGmSummaryPreservesJoinedWave();
    testWardBlockAttributionCountsRepeatedBlocks();
    testSanctuaryBlockAttributionCountsAcrossTargets();
    testWardBlockAttributionUsesLastWriterWins();
    testSleepSpellUsesRegularAndEliteTargetRates();
    testEnemySleepChanceFailureTracksRawCounters();
    testSleepChanceRunsAfterWardAndExistingAilmentChecks();
    testEnemySleepStillUsesRegularRateOnEliteBattleForCompanionTargets();
    testPoisonAndSilenceBypassSleepChanceRule();
    testSilenceOneTurnBlocksNextNativeSpellThenExpiresAtTurnEnd();
    testStageAndWardDecayAtTurnEnd();
    testSleepThreeTurnsDecayAtTurnEnd();
    testHunterTier4RandomAilmentAppliesPerTarget();
    testBindDecaysAtTargetTurnEndAndPoisonStillTicks();
    testTrapperBindCoexistsWithAilmentsAndIgnoresWard();
    testCleanseAndMedicDoNotRemoveBind();
    testBindSkipStillResolvesGmCardsAndUsesTrapCopy();
    testCleanseSuccessCountsAllyTargets();
    testCleanseSuccessCountsSelfTargets();
    testNoOpCleanseDoesNotIncrementCounts();
    testMightTargetCountsTrackSuccessfulRefreshes();
    testAegisTargetCountsTrackSuccessfulRefreshes();
    testAllCardFamiliesResolveWhileAsleep();
    testAllCardFamiliesResolveWhileSilenced();
    testAllCardFamiliesResolveWhilePoisoned();
    testSleepStillSkipsNormalActionsButRunsDeckStep();
    testSilenceStillBlocksNativeSpellsButNotSpellCards();
    testSpellCardsIgnoreMpCostsAndSilence();
    testSpellCardsResolveEvenWhenAsleep();
    testSpellCardPayloadUsesActingCompanionInt();
    testSpellSelfHealTracksEffectiveHealingOnly();
    testSpellAllyHealSplitsSelfVsAllyHealing();
    testAllHealCountsEachSuccessfulTarget();
    testCardHealDoesNotIncrementHealingBySpell();
    testPriestCardUsesRuntimeSpecialHealing();
    testCookCardUsesMpFlatRestore();
    testSystemRecoveryDoesNotIncrementSourceHealingMetrics();
    testReviveHealingCountsButDoesNotIncrementHealingBySpell();
    testCampAutoReviveRestoresDeadCompanionsWithoutSourceSplit();
    testFinalLoadoutViewModelTracksSlotsCapAndInventory();
    testCanonicalGmWeightsMatchBudgetDocs();
    testLeaderStartCapBudgetsUseCanonicalGmWeights();
    testOffensiveAoeTailPreservesSingleTargetWeaknessAndThreeTargetUpside();
    testMultiHitTailKeepsSwordsmanBelowWarriorOnDurableSingleTarget();
    testMultiHitTailStillKeepsCleanupValueAcrossAdds();
    testKnightCardsApplyDefStagesWithoutBrace();
    testMageTier4BonusActionAddsSelfSpdStage();
    testPriestTier4BonusActionUsesRank3BaseHeal();
    testSageTier4BonusActionUsesRank3BaseSpell();
    testMedicTier4BonusActionUsesRank3BaseCleanse();
    testHunterTier4BonusActionUsesRank3BaseInflict();
    testCartographerTier4BonusActionUsesRank3BaseDuration();
    testCookerTier4BonusActionUsesRank3BaseRestore();
    testMerchantTier4BonusActionUsesRank3BaseGoldBonus();
    testWarriorTier4ArmorBreakStrikeDoesNotPersist();
    testSwordsmanTier4ResolvesFourHits();
    testTrapperTier4AugmentBaseUsesMassBindPackageOnly();
    testDancerTier4AugmentBaseUsesMassBuffPackageOnly();
    testBardTier4AugmentBaseUsesMassBuffPackageOnly();
    testBardSingleTargetBuffFallsBackToSelfWhenNoAllyTarget();
    testStageClampAndMultiplierTableUsePlusMinusThree();
    testDefenseScalingUsesUncappedEffectiveDef();
    testSingleTargetBuffSpellFallsBackToSelfWhenNoAllyTarget();
    testPhysicalRolePackageSyncsCompanionContent();
    testOffensiveAoePoolUsesMaxTwoThenTargetCountDivisor();
    testSageRank3WaveCardUsesTheSamePoolDistributionRule();
    testOffensiveAoeDoesNotRedistributeAfterMidResolutionKill();
    testHelpModelParsesTocAndBackFallback();
    testCampNextWaveBlockReasonIds();
    testFreeFirstRerollUsesSeparatePaidEscalationCounter();
    testFreeFirstRerollDoesNotStackAcrossSources();
    testFreeFirstRerollUpgradeAppliesImmediatelyIfUnusedThisCamp();
    testFreeFirstRerollUpgradeDoesNotRefundAfterCurrentCampUse();
    testShopBuyIgnoresInventoryCap();
    testFreeCTakeIgnoresInventoryCap();
    testCampNextWaveStillOnlyDependsOnLivingGmAndUnequippedCards();
    testCampInventoryUiUsesCountOnlyAndNoFullWarning();
    testCardPlayerFacingTitlesAndSummaries();
    testNoSameIdTailBuffLogRemains();
    testCurrentBattleContextRequiresRunPhaseAndPreparedRoster();
    testCurrentSubBattleEventSliceStartsAtCurrentBoundary();
    testCurrentWaveEventSliceRetainsSameWaveHistoryUntilWaveCompletion();
    testCurrentWaveEventSliceClearsAtWaveBoundary();
    testLiveWaveLogScopeStaysVisibleDuringWaveClearOverlay();
    testCurrentWaveEventSliceFallsBackToPreviousWaveClearBoundary();
    testEnemyTargetPreviewOnlyUsesAuthoritativeLocks();
    testCampaignWaveTenMilestoneAddsGoldOnly();
    testEndlessEliteMilestoneAddsGoldOnly();
    testEndlessBossMilestoneAddsGoldOnlyAndUnlocksQ1Capture();
    testBaseCaptureQualityDefaultsByMode();
    testCampaignDismissRefunds();
    testDeterministicCaptureTracksStandardAndPremiumCounts();
    testPremiumCaptureUsesQ2AfterQ1Baseline();
    testGmQualityUpgradeUsesPriceTableAndTracksSpend();
    testGmQualityUpgradeCanBeBoughtOverCapButStaysBlocked();
    testCampFirstRunGuideAutoOpenContract();
    console.log("[PASS] regression smoke: A(queue), B(consumed release), C(combat tick), CC(camp auto-revive), CD(sleep regular-vs-elite target rates), CE(sleep raw failure counters), CF(sleep blocker ordering), CG(elite battle gm sleep rate), CH(non-sleep ailment unchanged), DA(silence 1T blocks next native spell), DB(stage/ward decay at target turn end), DC(sleep 3T target-turn-end decay), DD(hunter 4-chain rolls one ailment per enemy), DE(bind decays at target turn end), DF(bind coexists with ailment and bypasses ward), DG(cleanse/medic leave bind intact), DH(bind skip still resolves gm cards), CI(common enemy aoe divisor), CJ(boss aoe unchanged), CK(spell cards ignore mp and silence), CL(spell cards resolve while asleep), CM(spell-card payload uses acting INT), CN(all card families resolve while asleep), CO(all card families resolve while silenced), CP(all card families resolve while poisoned), CQ(sleep skips normal actions but not deck step), CR(silence blocks native spells but not spell cards), CS(uncapped defense scaling), CT(physical role package sync), D(sub-battle enemy identity), BY(campaign mode wave structure), BY2(campaign wave 10 gold-only milestone), BZ(campaign encounter budgets/packages), BZ3(campaign normal-enemy unlocks/growth), BZ4(campaign normal-enemy variety/duplication), BZ5(campaign normal-enemy role-aware loadouts), BZ6(campaign normal-enemy support loadouts), BZ2(endless elite gold-only milestone), CA(campaign economy tables), CA2(endless boss gold-only milestone and Q1 capture), CA3(base capture quality by mode), CA4(gm quality price and spend), CA5(gm quality over-cap purchase), CA6(deterministic capture standard-vs-premium counts), CA7(premium capture caps at Q2), CA8(campaign dismiss refunds), CB(campaign special enemy actions), DI(camp first-run guide contract), DL(bard single-target self fallback), DM(single-target buff spell self fallback), E(historical battle log grouping), BP(battle log player-facing copy), BQ(run battle context readiness), BR(current sub-battle event slice), BR2(current wave live-log retention), BR3(next-wave live-log reset), BR4(wave-clear overlay live-log scope), BR5(wave-log boundary fallback), BS(aoe child-line compaction), BS2(authoritative enemy target preview), BT(self-target child-line compaction), BU(multi-stage compaction), BV(enemy debuff stage-only runtime), BW(boss add debuff stage-only runtime), BX(enemy debuff stage-only wording), F(encounter boundary spill stop), G(inter-battle MP heal), BO(next-wave carriage reset), H(useful Might), H2(tank guard fallback focus lock), H3(tank debuff lock redirect), H4(tank ailment lock redirect), I(tobo useful Might), J(tobo redundant Might skip), K2(enemy ailment unlock wave), L(focused Aegis target), M(result joinedWave next wave), N(active-window team damage), O(initial-camp joinedWave), P(joinedWave preserve), Q(ward repeated blocks), R(sanctuary cross-target blocks), S(last-writer ward ownership), T(cleanse ally), U(cleanse self), V(cleanse noop), W(might targets), X(aegis targets), Y(spell self-heal), Z(spell ally-heal), AA(all-heal targets), AB(card heal excluded from healingBySpell), AJ(priest runtimeSpecial heal), AK(cooker single-target mp restore), AC(system recovery excluded), AD(revive healing attribution), AE(final loadout view model), AL(gm weight power budget), AM(leader starter CAP budgets), AN(aoe pool role split), AO(multi-hit durable target tax), AP(multi-hit cleanup value), AU(knight party defense + nullify), AV(mage bonusAction tier4), AW(warrior 4-chain 2.0x strike), AX(swordsman 4-hit tier4), AY(trapper all-target bind tier4), AZ(dancer augmentBase package), BA(bard augmentBase package), BB(stage clamp/table +/-3), BC(aoe pool divisor), BD(sage wave card pool), BE(aoe no redistribution), AF(help toc/back fallback), AG(camp block reason ids), AH(free-first reroll sequence), AI(free-first reroll non-stack), DJ(immediate free-first upgrade apply), DK(free-first no retroactive refund), AQ(shop buy ignores inventory cap), AR(free C ignores inventory cap), AS(next wave only checks living GM and unequipped cards), AT(camp inventory UI count-only), BF(card player-facing summaries), BG(no same-id tail log), BH(priest bonusAction rank3 base), BI(sage bonusAction rank3 base), BJ(medic bonusAction rank3 base), BK(hunter bonusAction rank3 base), BL(cartographer bonusAction rank3 base), BM(cooker party mp tier4), BN(merchant bonusAction rank3 base)");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[FAIL] regression smoke: ${message}`);
    process.exit(1);
  }
}

main();
