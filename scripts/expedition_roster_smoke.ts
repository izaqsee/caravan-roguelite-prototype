import assert from "node:assert/strict";

import { GM_DEFS } from "../src/engine/content/gms";
import {
  cloneEngineState,
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  normalizeGmCarriageBindings,
  startRunFromLeader,
  syncCarriageDeckSlotsFromSlots,
} from "../src/engine/init";
import { enterReward, applyRunUpgradeEffectInPlace, rewardCaptureAttempt } from "../src/engine/reward";
import { getAllOwnedGms, resetGmBattleTransients, syncOwnedGmIdsInPlace } from "../src/engine/roster";
import { step } from "../src/engine/step";
import type { EngineState } from "../src/engine/types";
import {
  challengeExpeditionBoss,
  fullyRecoverExpeditionRosterInPlace,
  startExpeditionRun,
  swapExpeditionCompanion,
  travelExpedition,
} from "../src/expedition/runtime";
import { getPlayableAdjacentEdges } from "../src/expedition/mapContent";

const leaderId = "wayfinder";
const gmBaseIds = Object.keys(GM_DEFS);
assert.ok(gmBaseIds.length >= 5, "roster smoke requires at least five GM definitions");

function baseExpedition(): EngineState {
  const started = startRunFromLeader(createInitialState(), leaderId, { runMode: "expedition" });
  return startExpeditionRun(started, 0x524f5354);
}

function buildRoster(activeBaseIds: string[], reserveBaseIds: string[] = []): EngineState {
  const state = baseExpedition();
  state.gms = activeBaseIds.map((baseId, index) => createGmUnitFromBase(baseId, index, state.leaderPassives));
  state.reserveGms = reserveBaseIds.map((baseId, index) => {
    const gm = resetGmBattleTransients(
      createGmUnitFromBase(baseId, activeBaseIds.length + index, state.leaderPassives),
    );
    gm.slot = 0;
    gm.carriageIndex = -1;
    return gm;
  });
  state.carriages = state.gms.map((gm, index) => createEmptyCarriage(gm.id, index, 99));
  normalizeGmCarriageBindings(state);
  syncOwnedGmIdsInPlace(state);
  state.gold = 999;
  return state;
}

function withCaptureOffer(state: EngineState, gmBaseId: string): EngineState {
  const campState = { ...cloneEngineState(state), phase: "camp" as const, reward: null };
  const entered = enterReward(campState).state;
  entered.phase = "expedition";
  entered.gold = 999;
  entered.reward!.capture.offers = [{ gmBaseId, qualityLevel: 0 }];
  entered.reward!.capture.resolved = false;
  return entered;
}

function capture(state: EngineState, gmBaseId: string): EngineState {
  return rewardCaptureAttempt(withCaptureOffer(state, gmBaseId), 0, "MID").state;
}

// L1: the first three recruits fill Active naturally.
let recruited = buildRoster([gmBaseIds[0]!]);
recruited = capture(recruited, gmBaseIds[1]!);
assert.equal(recruited.gms.length, 2);
assert.equal(recruited.reserveGms.length, 0);
recruited = capture(recruited, gmBaseIds[2]!);
assert.equal(recruited.gms.length, 3);
assert.equal(recruited.reserveGms.length, 0);

// L2/L5/L6: a fourth recruit joins Reserve and does not touch slot Carriages.
const beforeFourthActive = recruited.gms.map((gm) => gm.id);
recruited.carriages[2]!.slots = ["card-a", "card-b", "card-c", "card-d"];
syncCarriageDeckSlotsFromSlots(recruited.carriages[2]!);
const carriageBeforeFourth = JSON.stringify(recruited.carriages);
recruited = capture(recruited, gmBaseIds[3]!);
assert.deepEqual(recruited.gms.map((gm) => gm.id), beforeFourthActive);
assert.equal(recruited.reserveGms[0]?.baseId, gmBaseIds[3]);
assert.equal(JSON.stringify(recruited.carriages), carriageBeforeFourth);
assert.deepEqual(new Set(recruited.ownedGmIds), new Set([...gmBaseIds.slice(0, 4)]));
assert.equal(recruited.ownedGmIds.length, new Set(recruited.ownedGmIds).size);

// L3/L4/L5: identity, Quality, permanent stats and resources survive round-trip swap; slot Deck stays put.
const original = recruited.gms[0]!;
while (original.qualityLevel < 3) {
  assert.notEqual(applyRunUpgradeEffectInPlace(recruited, "gmQuality", original.id), null);
}
original.hp = Math.max(1, original.hpMax - 17);
original.mp = Math.max(0, original.mpMax - 3);
original.stages.def = 2;
original.stageTimers.def = 2;
const preserved = {
  id: original.id,
  quality: original.qualityLevel,
  hp: original.hp,
  mp: original.mp,
  hpMax: original.hpMax,
  mpMax: original.mpMax,
  atk: original.atk,
  def: original.def,
  growth: { ...original.growthBonuses },
};
const slotZeroDeck = JSON.stringify(recruited.carriages[0]!.deckSlots);
const firstSwap = swapExpeditionCompanion(recruited, 0, recruited.reserveGms[0]!.id).state;
assert.equal(firstSwap.carriages[0]!.ownerGmId, firstSwap.gms[0]!.id);
assert.equal(JSON.stringify(firstSwap.carriages[0]!.deckSlots), slotZeroDeck);
const benchedOriginal = firstSwap.reserveGms.find((gm) => gm.id === preserved.id)!;
assert.equal(benchedOriginal.stages.def, 0, "battle transient Stage must clear on bench");
const returned = swapExpeditionCompanion(firstSwap, 0, preserved.id).state;
const restored = returned.gms[0]!;
assert.deepEqual(
  {
    id: restored.id,
    quality: restored.qualityLevel,
    hp: restored.hp,
    mp: restored.mp,
    hpMax: restored.hpMax,
    mpMax: restored.mpMax,
    atk: restored.atk,
    def: restored.def,
    growth: restored.growthBonuses,
  },
  preserved,
);
assert.equal(JSON.stringify(returned.carriages[0]!.deckSlots), slotZeroDeck);

// L7: Active and Reserve ownership both filter offers; all-owned is a safe empty offer set.
const capturePoolState = { ...cloneEngineState(returned), phase: "camp" as const, reward: null };
const capturePool = enterReward(capturePoolState).state.reward!.capture.offers;
const ownedBaseIds = new Set(getAllOwnedGms(returned).map((gm) => gm.baseId));
assert.ok(capturePool.every((offer) => !ownedBaseIds.has(offer.gmBaseId)));
const allOwned = buildRoster(gmBaseIds.slice(0, 3), gmBaseIds.slice(3));
const allOwnedReward = enterReward({ ...allOwned, phase: "camp", reward: null }).state.reward!;
assert.equal(allOwnedReward.capture.offers.length, 0);

// L8: Battle preparation and metrics include Active only; Reserve has no Carriage participant.
const battleFixture = cloneEngineState(returned);
const bossNode = battleFixture.expedition!.map.nodes.find((node) => node.kind === "boss")!;
battleFixture.expedition!.currentNodeId = bossNode.id;
battleFixture.phase = "expedition";
battleFixture.battleStatus = "ended";
const reserveBeforeBattle = JSON.stringify(battleFixture.reserveGms);
const prepared = challengeExpeditionBoss(battleFixture).state;
assert.deepEqual(prepared.battleWaveMetrics!.gmIds, prepared.gms.map((gm) => gm.id));
assert.ok(prepared.reserveGms.every((gm) => !prepared.battleWaveMetrics!.gmIds.includes(gm.id)));
assert.equal(JSON.stringify(prepared.reserveGms), reserveBeforeBattle);
assert.ok(prepared.carriages.every((carriage) => prepared.gms.some((gm) => gm.id === carriage.ownerGmId)));

// L9: Food shortage damages the full owned Roster.
const march = buildRoster(gmBaseIds.slice(0, 3), [gmBaseIds[3]!]);
march.expedition!.food = 0;
const activeHpBefore = march.gms[0]!.hp;
const reserveHpBefore = march.reserveGms[0]!.hp;
const edge = getPlayableAdjacentEdges(march.expedition!.map, march.expedition!.currentNodeId)[0]!;
const marched = travelExpedition(march, edge.id).state;
assert.ok(marched.gms[0]!.hp < activeHpBefore);
assert.ok(marched.reserveGms[0]!.hp < reserveHpBefore);

// L10/L11: Caravan recovery and Quality upgrades include Reserve.
const recovery = buildRoster(gmBaseIds.slice(0, 3), [gmBaseIds[3]!]);
recovery.gms[0]!.hp = 1;
recovery.gms[0]!.mp = 0;
recovery.reserveGms[0]!.hp = 1;
recovery.reserveGms[0]!.mp = 0;
fullyRecoverExpeditionRosterInPlace(recovery);
assert.equal(recovery.gms[0]!.hp, recovery.gms[0]!.hpMax);
assert.equal(recovery.reserveGms[0]!.hp, recovery.reserveGms[0]!.hpMax);
assert.equal(recovery.reserveGms[0]!.mp, recovery.reserveGms[0]!.mpMax);
const reserveQualityBefore = recovery.reserveGms[0]!.qualityLevel;
assert.equal(applyRunUpgradeEffectInPlace(recovery, "gmQuality", recovery.reserveGms[0]!.id), reserveQualityBefore + 1);

// L12: invalid/battle swaps preserve the original state object and data.
const invalidBase = buildRoster(gmBaseIds.slice(0, 3), [gmBaseIds[3]!]);
const invalidSnapshot = JSON.stringify(invalidBase);
assert.equal(swapExpeditionCompanion(invalidBase, 9, invalidBase.reserveGms[0]!.id).state, invalidBase);
assert.equal(swapExpeditionCompanion(invalidBase, 0, "missing").state, invalidBase);
const running = { ...invalidBase, phase: "run" as const, battleStatus: "running" as const };
assert.equal(step(running, { type: "EXPEDITION_SWAP_COMPANION", activeIndex: 0, reserveGmId: invalidBase.reserveGms[0]!.id }).state, running);
assert.equal(JSON.stringify(invalidBase), invalidSnapshot);

console.log("expedition companion roster smoke: ok");
