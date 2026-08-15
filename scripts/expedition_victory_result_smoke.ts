import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isExpeditionVictoryOverlayReady } from "../src/components/battle/expeditionVictoryResult";
import { createInitialState, startRunFromLeader } from "../src/engine/init";
import { step } from "../src/engine/step";
import type { EngineState, ExpeditionPendingTraversal } from "../src/engine/types";
import { completeExpeditionBattleVictory, startExpeditionRun } from "../src/expedition/runtime";
import { getExpeditionBossClearGold, getExpeditionNormalEncounterGold } from "../src/expedition/tuning";

function createRun(mapIndex: number): EngineState {
  const started = startRunFromLeader(createInitialState(), "quartermaster", { runMode: "expedition" });
  const state = startExpeditionRun(started, 101_000 + mapIndex);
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

const normal = createRun(4);
normal.gold = 9;
setPendingBattle(normal, "edgeEncounter");
const normalVictory = completeExpeditionBattleVictory(normal);
const normalGoldAward = getExpeditionNormalEncounterGold(4);
assert.equal(normalVictory.state.gold, 9 + normalGoldAward);
assert.deepEqual(normalVictory.state.expedition!.pendingVictoryResult, {
  kind: "normal",
  mapIndex: 4,
  goldAward: normalGoldAward,
  fullRecovery: false,
  carriageCapIncrease: 0,
});
const blockedNormalTravel = step(normalVictory.state, { type: "EXPEDITION_TRAVEL", edgeId: "not-used" });
assert.equal(blockedNormalTravel.state, normalVictory.state, "Normal Victory Result blocks automatic map progression");
assert.equal(blockedNormalTravel.state.gold, 9 + normalGoldAward, "render/progression attempts never reapply Gold");
const normalContinued = step(normalVictory.state, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" });
assert.equal(normalContinued.state.expedition!.pendingVictoryResult, null);
assert.equal(normalContinued.state.gold, 9 + normalGoldAward, "Continue only acknowledges the already committed result");
const normalContinuedTwice = step(normalContinued.state, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" });
assert.equal(normalContinuedTwice.state, normalContinued.state, "double Continue is a no-op");
assert.equal(normalContinuedTwice.events.length, 0);

for (const [mapIndex, expectedCapIncrease] of [[3, 0], [4, 1]] as const) {
  const boss = createRun(mapIndex);
  boss.gold = 12;
  boss.gms = boss.gms.map((gm) => ({
    ...gm,
    hp: Math.max(1, gm.hpMax - 15),
    mp: Math.max(0, gm.mpMax - 3),
    alive: true,
    participating: true,
  }));
  const capsBefore = boss.carriages.map((carriage) => carriage.weightCap);
  setPendingBattle(boss, "bossChallenge");
  const bossVictory = completeExpeditionBattleVictory(boss);
  const bossGoldAward = getExpeditionBossClearGold(mapIndex);
  assert.equal(bossVictory.state.gold, 12 + bossGoldAward);
  assert.deepEqual(bossVictory.state.expedition!.pendingVictoryResult, {
    kind: "boss",
    mapIndex,
    goldAward: bossGoldAward,
    fullRecovery: true,
    carriageCapIncrease: expectedCapIncrease,
  });
  assert.ok(bossVictory.state.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax && gm.alive && gm.participating));
  assert.deepEqual(
    bossVictory.state.carriages.map((carriage) => carriage.weightCap),
    capsBefore.map((cap) => cap + expectedCapIncrease),
  );
  const pendingMapReward = bossVictory.state.expedition!.pendingMapClearUpgradeReward;
  assert.ok(pendingMapReward, `Map ${mapIndex} Boss retains the existing Map reward behind Victory Result`);
  const blockedSelection = step(bossVictory.state, {
    type: "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE",
    offerId: pendingMapReward.offers[0]!.id,
  });
  assert.equal(blockedSelection.state.expedition!.pendingVictoryResult?.mapIndex, mapIndex);
  assert.deepEqual(blockedSelection.state.expedition!.pendingMapClearUpgradeReward, pendingMapReward);
  const continued = step(bossVictory.state, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" });
  assert.equal(continued.state.expedition!.pendingVictoryResult, null);
  assert.deepEqual(continued.state.expedition!.pendingMapClearUpgradeReward, pendingMapReward, "Continue reveals rather than consumes Map reward");
  assert.equal(continued.state.gold, 12 + bossGoldAward);
}

const gateBase = {
  hasPendingResult: true,
  presentationEventCursor: 12,
  eventLogLength: 12,
  presentationPhase: "ct" as const,
  hasActiveBatch: false,
  pendingBatchCount: 0,
};
assert.equal(isExpeditionVictoryOverlayReady(gateBase), true, "drained final presentation reveals Victory Result");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, presentationPhase: "result" }), false, "final Result must finish first");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, presentationPhase: "resetting" }), false, "Revolver/resetting must finish first");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, presentationEventCursor: 11 }), false, "unscanned markers hold the Overlay");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, hasActiveBatch: true }), false, "active batches hold the Overlay");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, pendingBatchCount: 1 }), false, "queued batches hold the Overlay");
assert.equal(isExpeditionVictoryOverlayReady({ ...gateBase, hasPendingResult: false }), false);

const runPageSource = readFileSync(new URL("../src/app/run/page.tsx", import.meta.url), "utf8");
assert.ok(runPageSource.includes('data-testid="expedition-victory-result-overlay"'));
assert.ok(runPageSource.includes('data-testid="expedition-victory-result-continue"'));
assert.ok(runPageSource.includes("pendingExpeditionVictoryResult.goldAward"), "UI uses the authoritative Gold record");
assert.ok(runPageSource.includes("pendingExpeditionVictoryResult.carriageCapIncrease > 0"), "CAP row renders only for applied milestones");
assert.ok(runPageSource.includes('dispatch({ type: "EXPEDITION_CONTINUE_VICTORY_RESULT" })'));

const defeat = createInitialState();
defeat.phase = "result";
const defeatStep = step(defeat, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" });
assert.equal(defeatStep.state, defeat, "non-Expedition defeat/result flow is untouched");
assert.equal(defeatStep.events.length, 0);

console.log("expedition victory result smoke: ok (authoritative rewards, one-shot Continue, Boss gating, presentation drain)");
