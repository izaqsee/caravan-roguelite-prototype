import assert from "node:assert/strict";

import { getGmEnemyTargetWeight, isEnemySupportLike } from "../src/engine/battleTactics";
import { advanceCombat } from "../src/engine/combat";
import { CARD_DEFS } from "../src/engine/content/cards";
import { generateEnemiesForWave } from "../src/engine/content/enemies";
import {
  addCardToInventory,
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  syncCarriageDeckSlotsFromSlots,
} from "../src/engine/init";
import { step } from "../src/engine/step";
import type { BattleTactic, EngineEvent, EngineState, EnemyUnitState } from "../src/engine/types";

function withSeed<T>(seed: number, fn: () => T): T {
  const originalRandom = Math.random;
  let value = seed >>> 0;
  Math.random = () => {
    value = (1664525 * value + 1013904223) >>> 0;
    return value / 0x100000000;
  };
  try {
    return fn();
  } finally {
    Math.random = originalRandom;
  }
}

function createBattleState(gmBaseIds: string[], tactic: BattleTactic): EngineState {
  const state = createInitialState();
  state.phase = "run";
  state.battleStatus = "running";
  state.battleTactic = tactic;
  state.gms = gmBaseIds.map((baseId, index) => createGmUnitFromBase(baseId, index));
  state.carriages = state.gms.map((gm, index) => createEmptyCarriage(gm.id, index));
  state.enemyUnits = withSeed(9001, () =>
    generateEnemiesForWave(1, {
      runMode: "campaign",
      battleTier: "normal",
      subBattleIndex: 0,
      battlesThisWave: 3,
      waveBudgetMultiplier: 0.8,
    }),
  );
  state.battleWaveMetrics = null;
  return state;
}

function configureEnemy(base: EnemyUnitState, overrides: Partial<EnemyUnitState>): EnemyUnitState {
  return {
    ...base,
    hp: 100,
    maxHp: 100,
    def: 0,
    ct: 0,
    spd: 0.2,
    alive: true,
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    ailment: null,
    bind: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    skipNextAct: false,
    actionLoadout: overrides.actionLoadout ?? base.actionLoadout ?? null,
    normalEnemyArchetypeId: overrides.normalEnemyArchetypeId ?? base.normalEnemyArchetypeId ?? null,
    ...overrides,
  };
}

function equipFirstCard(state: EngineState, gmIndex: number, cardId: keyof typeof CARD_DEFS): void {
  const card = addCardToInventory(state, cardId);
  const carriage = state.carriages[gmIndex];
  assert.ok(carriage, `missing carriage ${gmIndex}`);
  carriage.slots = [card.id, null, null, null];
  syncCarriageDeckSlotsFromSlots(carriage);
}

function hasEvent(events: EngineEvent[], type: EngineEvent["type"]): boolean {
  return events.some((event) => event.type === type);
}

const fresh = createInitialState();
assert.equal(fresh.battleTactic, "balanced", "new state must default to Balanced");
fresh.phase = "run";
fresh.battleStatus = "idle";
const selected = step(fresh, { type: "BATTLE_SET_TACTIC", tactic: "disrupt" });
assert.equal(selected.state.battleTactic, "disrupt", "idle Battle must accept tactic selection");
const started = step(selected.state, { type: "BATTLE_START" });
const runningRejected = step(started.state, { type: "BATTLE_SET_TACTIC", tactic: "assault" });
assert.equal(runningRejected.state.battleTactic, "disrupt", "running Battle must keep the locked tactic");
assert.ok(runningRejected.events.some((event) => event.type === "LOG" && /rejected/.test(event.message)));
const paused = step(started.state, { type: "BATTLE_PAUSE" });
const pausedRejected = step(paused.state, { type: "BATTLE_SET_TACTIC", tactic: "balanced" });
assert.equal(pausedRejected.state.battleTactic, "disrupt", "paused Battle must keep the locked tactic");

const toboFinisher = createBattleState(["physical_scout_tobo"], "balanced");
const tobo = toboFinisher.gms[0]!;
tobo.ct = 1;
toboFinisher.enemyUnits = [configureEnemy(toboFinisher.enemyUnits[0]!, { unitId: "last-enemy", hp: 5, maxHp: 100 })];
const finisherResult = withSeed(10, () => advanceCombat(toboFinisher, 0));
assert.equal(hasEvent(finisherResult.events, "SPELL_CAST"), false, "guaranteed last-enemy finisher must not cast Might");
assert.equal(hasEvent(finisherResult.events, "DAMAGE"), true, "guaranteed last-enemy finisher must basic attack");
assert.equal(
  finisherResult.events.filter((event) => event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === tobo.id).length,
  1,
  "one native activation must keep exactly one boundary marker",
);

const assaultState = createBattleState(["physical_scout_tobo"], "assault");
assaultState.gms[0]!.ct = 1;
assaultState.enemyUnits = [
  configureEnemy(assaultState.enemyUnits[0]!, { unitId: "assault-target", hp: 35, maxHp: 100 }),
];
const assaultResult = withSeed(11, () => advanceCombat(assaultState, 0));
assert.equal(hasEvent(assaultResult.events, "SPELL_CAST"), false, "Assault finisher pressure must bypass Might");
assert.equal(hasEvent(assaultResult.events, "DAMAGE"), true, "Assault finisher pressure must use basic attack");

const sustainHeal = createBattleState(["mystic_healer_luma", "physical_scout_tobo"], "sustain");
sustainHeal.gms[0]!.ct = 1;
sustainHeal.gms[1]!.hp = Math.floor(sustainHeal.gms[1]!.hpMax * 0.75);
sustainHeal.enemyUnits = [configureEnemy(sustainHeal.enemyUnits[0]!, { unitId: "durable", hp: 999, maxHp: 999 })];
const sustainHealResult = withSeed(12, () => advanceCombat(sustainHeal, 0));
assert.equal(hasEvent(sustainHealResult.events, "HEAL"), true, "Sustain must raise style-relative heal priority");

const sustainReserve = createBattleState(["mystic_caster_runo"], "sustain");
sustainReserve.gms[0]!.ct = 1;
sustainReserve.gms[0]!.mp = 10;
sustainReserve.enemyUnits = [configureEnemy(sustainReserve.enemyUnits[0]!, { unitId: "reserve-target", hp: 999, maxHp: 999 })];
const reserveResult = withSeed(13, () => advanceCombat(sustainReserve, 0));
assert.equal(hasEvent(reserveResult.events, "SPELL_CAST"), false, "Sustain must reserve MP for non-emergency native spells");
assert.equal(hasEvent(reserveResult.events, "DAMAGE"), true, "Sustain reserve must fall back to a native basic attack");

const carriageState = createBattleState(["physical_scout_tobo"], "sustain");
carriageState.gms[0]!.ct = 1;
carriageState.gms[0]!.mp = 0;
equipFirstCard(carriageState, 0, "warrior_rank1");
carriageState.enemyUnits = [configureEnemy(carriageState.enemyUnits[0]!, { unitId: "carriage-target", hp: 999, maxHp: 999 })];
const carriageResult = withSeed(14, () => advanceCombat(carriageState, 0));
assert.equal(hasEvent(carriageResult.events, "CARRIAGE_ACTION_RESOLVED"), true, "native MP reserve must not skip Carriage Cards");

const supportEnemy = configureEnemy(createBattleState(["physical_scout_tobo"], "disrupt").enemyUnits[0]!, {
  unitId: "war-healer",
  hp: 100,
  maxHp: 100,
  actionLoadout: {
    allowSingle: true,
    allowAoe: false,
    allowDebuff: false,
    allowBuff: true,
    allowDefensive: false,
    allowHeal: true,
  },
});
const strikerEnemy = configureEnemy(supportEnemy, {
  unitId: "ruin-striker",
  actionLoadout: {
    allowSingle: true,
    allowAoe: false,
    allowDebuff: false,
    allowBuff: false,
    allowDefensive: false,
    allowHeal: false,
  },
});
assert.equal(isEnemySupportLike(supportEnemy), true, "War Healer capabilities must be support-like without name parsing");
assert.ok(
  getGmEnemyTargetWeight(supportEnemy, 2, "disrupt") > getGmEnemyTargetWeight(strikerEnemy, 2, "disrupt") * 3.9,
  "Disrupt must apply the support target multiplier",
);

const bindState = createBattleState(["physical_scout_tobo"], "disrupt");
bindState.gms[0]!.ct = 1;
bindState.gms[0]!.spellIds = [];
equipFirstCard(bindState, 0, "trapper_rank1");
bindState.enemyUnits = [
  configureEnemy(strikerEnemy, { unitId: "fast-striker", ct: 0.8, spd: 2 }),
  configureEnemy(supportEnemy, { unitId: "support-target", ct: 0.1, spd: 0.5 }),
];
const bindResult = withSeed(15, () => advanceCombat(bindState, 0));
const bindEvent = bindResult.events.find((event) => event.type === "BIND_APPLIED");
assert.ok(bindEvent && bindEvent.targetId === "support-target", "Disrupt Trapper Bind must prefer a valid support-like target");

console.log("[PASS] battle tactic smoke: state lock, finisher, Assault, Sustain, Disrupt, Carriage invariants");
