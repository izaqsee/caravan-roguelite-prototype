import assert from "node:assert/strict";

import {
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  normalizeGmCarriageBindings,
  startRunFromLeader,
} from "../src/engine/init";
import { getLeaderCarriageCap } from "../src/engine/leaderPassives";
import { applyRunUpgradeEffectInPlace, getCaravanCapUpgradeLevel } from "../src/engine/reward";
import { step } from "../src/engine/step";
import type { EngineState, ExpeditionPendingTraversal } from "../src/engine/types";
import { completeExpeditionBattleVictory, startExpeditionRun } from "../src/expedition/runtime";
import {
  EXPEDITION_CAP_CLEAR_AMOUNT,
  EXPEDITION_CAP_CLEAR_INTERVAL,
  TEMP_NORMAL_ENCOUNTER_GOLD_BASE,
  getExpeditionBossClearGold,
  getExpeditionCapClearIncrease,
  getExpeditionNormalEncounterGold,
} from "../src/expedition/tuning";

function createRun(mapIndex: number): EngineState {
  const started = startRunFromLeader(createInitialState(), "quartermaster", { runMode: "expedition" });
  const state = startExpeditionRun(started, 91_000 + mapIndex);
  state.expedition!.mapIndex = mapIndex;
  state.phase = "expedition";
  state.battleStatus = "ended";
  return state;
}

function setPendingBattle(state: EngineState, kind: ExpeditionPendingTraversal["kind"]): void {
  const expedition = state.expedition!;
  expedition.pendingTraversal = {
    kind,
    edgeId: kind === "edgeEncounter" ? `edge-${expedition.mapIndex}` : null,
    fromNodeId: expedition.currentNodeId,
    destinationNodeId: expedition.currentNodeId,
    danger: 1,
    distance: 0,
    syntheticWave: expedition.mapIndex * 10,
  };
}

function addSecondCarriage(state: EngineState): void {
  const gm = createGmUnitFromBase("physical_striker_garo", 1, state.leaderPassives);
  state.gms.push(gm);
  state.carriages.push(createEmptyCarriage(gm.id, 1, getLeaderCarriageCap(state)));
}

for (const [mapIndex, normalGold, bossGold] of [
  [1, TEMP_NORMAL_ENCOUNTER_GOLD_BASE, 35],
  [2, TEMP_NORMAL_ENCOUNTER_GOLD_BASE + 2, 40],
  [6, TEMP_NORMAL_ENCOUNTER_GOLD_BASE + 10, 60],
] as const) {
  assert.equal(getExpeditionNormalEncounterGold(mapIndex), normalGold, `Map ${mapIndex} Normal Gold`);
  assert.equal(getExpeditionBossClearGold(mapIndex), bossGold, `Map ${mapIndex} Boss Gold`);

  const normalState = createRun(mapIndex);
  normalState.gold = 7;
  setPendingBattle(normalState, "edgeEncounter");
  const normalResult = completeExpeditionBattleVictory(normalState);
  assert.equal(normalResult.state.gold, 7 + normalGold, `Map ${mapIndex} Normal runtime Gold`);

  const bossState = createRun(mapIndex);
  bossState.gold = 11;
  setPendingBattle(bossState, "bossChallenge");
  const bossResult = completeExpeditionBattleVictory(bossState);
  assert.equal(bossResult.state.gold, 11 + bossGold, `Map ${mapIndex} Boss runtime Gold`);
}
assert.equal(getExpeditionNormalEncounterGold(Number.NaN), TEMP_NORMAL_ENCOUNTER_GOLD_BASE, "invalid Map index normalizes to Map 1 Normal reward");
assert.equal(getExpeditionBossClearGold(0), 35, "Map index below 1 normalizes to Map 1 Boss reward");

assert.equal(EXPEDITION_CAP_CLEAR_INTERVAL, 2);
assert.equal(EXPEDITION_CAP_CLEAR_AMOUNT, 1);
assert.deepEqual([1, 2, 3, 4].map(getExpeditionCapClearIncrease), [0, 1, 0, 1]);
for (const [mapIndex, expectedIncrease] of [[1, 0], [2, 1], [3, 0], [4, 1]] as const) {
  const state = createRun(mapIndex);
  addSecondCarriage(state);
  const capsBefore = state.carriages.map((carriage) => carriage.weightCap);
  setPendingBattle(state, "bossChallenge");
  const result = completeExpeditionBattleVictory(state);
  assert.deepEqual(
    result.state.carriages.map((carriage) => carriage.weightCap),
    capsBefore.map((cap) => cap + expectedIncrease),
    `Map ${mapIndex} clear CAP growth`,
  );
  assert.equal(result.state.expedition!.carriageCapClearBonus, expectedIncrease);
  assert.equal(result.state.expedition!.pendingMapClearUpgradeReward?.offers.some((offer) => String(offer.kind) === "cap"), false);
}

const coexistState = createRun(2);
addSecondCarriage(coexistState);
const initialCap = coexistState.carriages[0]!.weightCap;
assert.equal(applyRunUpgradeEffectInPlace(coexistState, "cap"), 1, "paid CAP upgrade remains available");
assert.equal(getCaravanCapUpgradeLevel(coexistState), 1, "automatic growth must not consume paid CAP level");
assert.ok(coexistState.carriages.every((carriage) => carriage.weightCap === initialCap + 1));
setPendingBattle(coexistState, "bossChallenge");
const coexistResult = completeExpeditionBattleVictory(coexistState);
assert.equal(coexistResult.state.expedition!.carriageCapClearBonus, 1);
assert.equal(getCaravanCapUpgradeLevel(coexistResult.state), 1);
assert.ok(coexistResult.state.carriages.every((carriage) => carriage.weightCap === initialCap + 2), "paid and automatic CAP add together");

const addedGm = createGmUnitFromBase("support_healer_pico", 2, coexistResult.state.leaderPassives);
coexistResult.state.gms.push(addedGm);
coexistResult.state.carriages.push(createEmptyCarriage(addedGm.id, 2));
normalizeGmCarriageBindings(coexistResult.state);
assert.ok(coexistResult.state.carriages.every((carriage) => carriage.weightCap === initialCap + 2), "later Carriages inherit paid and automatic CAP");

const capAfterFirstClear = coexistResult.state.carriages.map((carriage) => carriage.weightCap);
const goldAfterFirstClear = coexistResult.state.gold;
const repeated = completeExpeditionBattleVictory(coexistResult.state);
assert.deepEqual(repeated.state.carriages.map((carriage) => carriage.weightCap), capAfterFirstClear, "consumed Boss clear cannot grant CAP twice");
assert.equal(repeated.state.gold, goldAfterFirstClear, "consumed Boss clear cannot grant Gold twice");
assert.equal(repeated.events.length, 0);

const rewardState = createRun(2);
rewardState.gold = 0;
setPendingBattle(rewardState, "bossChallenge");
const withOffers = completeExpeditionBattleVictory(rewardState).state;
const pendingReward = withOffers.expedition!.pendingMapClearUpgradeReward;
assert.ok(pendingReward && pendingReward.offers.length > 0, "non-CAP Map reward flow remains available");
assert.equal(pendingReward.offers.some((offer) => String(offer.kind) === "cap"), false, "CAP is absent from Map reward offers");
const afterVictoryContinue = step(withOffers, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" }).state;
const goldBeforeSelection = afterVictoryContinue.gold;
const selected = step(afterVictoryContinue, { type: "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE", offerId: pendingReward.offers[0]!.id });
assert.equal(selected.state.gold, goldBeforeSelection, "Map reward remains free");
assert.equal(selected.state.expedition!.pendingMapClearUpgradeReward, null, "non-CAP Map reward selection still resolves");

console.log("expedition progression smoke: ok (Map-scaled Gold, even-Map CAP, paid coexistence, non-CAP rewards)");
