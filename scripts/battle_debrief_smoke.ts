import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { BATTLE_DECK_CYCLE_LENGTH, buildBattleDebrief } from "../src/components/battle/battleDebrief"
import { captureBattleUnitVisualSnapshot } from "../src/engine/battlePresentationSnapshot"
import { step } from "../src/engine/step"
import type { BattleUnitVisualSnapshot, EngineEvent } from "../src/engine/types"
import { createExpeditionCombatFixture } from "../src/expedition/playtestFixtures"

function visual(hp: number, mp: number, alive = true): BattleUnitVisualSnapshot {
  return {
    gms: [{
      id: "gm-a", baseId: "gm-a", qualityLevel: 0, slot: 1, carriageIndex: 0, name: "Runo Caster",
      type: "mystic", style: "caster", hp, hpMax: 100, atk: 10, int: 20, mp, mpMax: 10, def: 5, spd: 1,
      spellIds: ["Cure"], ct: 0, alive, participating: true, guardUntilAct: false, shieldUntilAct: false,
      damageNullifyUntilAct: false, ailment: null, bind: null, ward: null, stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 }, skipNextAct: false,
    }],
    enemies: [{
      unitId: "enemy-a", enemyId: "enemy-a", name: "Enemy A", maxHp: 100, atk: 10, int: 10, mp: 0, mpMax: 0,
      def: 5, spd: 1, hp: 0, ct: 0, alive: false, guardUntilAct: false, shieldUntilAct: false,
      damageNullifyUntilAct: false, ailment: null, bind: null, ward: null, stages: { atk: 0, def: 0, spd: 0 },
      stageTimers: { atk: 0, def: 0, spd: 0 }, skipNextAct: false,
    }],
  }
}

function focusVisual(): BattleUnitVisualSnapshot {
  const snapshot = visual(100, 10)
  const first = snapshot.gms[0]!
  return {
    ...snapshot,
    gms: [
      { ...first, id: "gm-a", name: "GM A", slot: 1 },
      { ...first, id: "gm-b", baseId: "gm-b", name: "GM B", slot: 2 },
    ],
  }
}

function metrics(
  encounterId: number,
  damage: number,
  options: { damageTaken?: number; hpEnd?: number } = {},
): Extract<EngineEvent, { type: "WAVE_METRICS" }> {
  const damageTaken = options.damageTaken ?? 20
  const hpEnd = options.hpEnd ?? 80
  return {
    type: "WAVE_METRICS", encounterId, wave: 7, subBattleIndex: 0, battlesThisWave: 1, tickCount: 50, turnCount: 10,
    waveBudget: 100, subBattleBudget: 100, enemyCountStart: 1, gmHpStartSum: 100, gmHpMaxSum: 100, gmHpEndSum: hpEnd,
    gmIds: ["gm-a"], damageDealtByGm: [damage], damageDealtTotal: damage, damageTaken: [damageTaken], hitsTaken: [2],
    chainTriggeredCount: 3, focusDamageShareMax: 1, focusHitsShareMax: 1, firstDeathTick: 40, firstDeathGmIndex: 0,
    overkillDamage: 5, visualEnd: visual(hpEnd, 0, false),
  }
}

const prior: EngineEvent[] = [
  { type: "BATTLE_ENCOUNTER_STARTED", encounterId: 1, encounterKind: "normal", visualStart: visual(100, 10), deckCardIdsByGm: { "gm-a": ["medic_rank1", "mage_rank1", "mage_rank1", "mage_rank1", null] } },
  { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", amount: 999 },
  metrics(1, 999),
  { type: "BATTLE_ENCOUNTER_ENDED", encounterId: 1 },
]

const current: EngineEvent[] = [
  { type: "BATTLE_ENCOUNTER_STARTED", encounterId: 2, encounterKind: "boss", visualStart: visual(100, 10), deckCardIdsByGm: { "gm-a": ["medic_rank1", "mage_rank1", "mage_rank1", "mage_rank1", null] } },
  { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", amount: 30 },
  { type: "NATIVE_ACTION_RESOLVED", encounterId: 2, wave: 7, subBattleIndex: 0, actorKind: "gm", actorId: "gm-a", actionKind: "attack", targetIds: ["enemy-a"], activationBatchId: 2, activationId: 1, visualBefore: visual(100, 10), visualAfter: visual(100, 8) },
  { type: "HEAL", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", amount: 32 },
  { type: "CARRIAGE_ACTION_RESOLVED", encounterId: 2, wave: 7, subBattleIndex: 0, activationBatchId: 2, activationId: 1, gmId: "gm-a", carriageId: "car-a", slotIndex: 0, sourceCardId: "medic_rank1", resolvedCardId: "medic_rank2", level: 1, chainLen: 2, chainTier: 2, targetIds: ["gm-a"], visualBefore: visual(100, 8), visualAfter: visual(100, 8) },
  { type: "DECK_STEP", encounterId: 2, activationBatchId: 2, activationId: 1, gmId: "gm-a", carriageId: "car-a", pointerBefore: 0, pointerAfter: 1, cycle: 0, slotIndex: 0, slotKind: "card", result: "played", cardId: "medic_rank2", chainLen: 2, chainTier: 2 },
  { type: "SPELL_CAST", casterKind: "gm", casterId: "gm-a", spellId: "Cure", tag: "heal", mpCost: 8, targetIds: ["gm-a"] },
  { type: "HEAL", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", amount: 8 },
  { type: "NATIVE_ACTION_RESOLVED", encounterId: 2, wave: 7, subBattleIndex: 0, actorKind: "gm", actorId: "gm-a", actionKind: "spell", spellId: "Cure", targetIds: ["gm-a"], activationBatchId: 4, activationId: 2, visualBefore: visual(80, 8), visualAfter: visual(88, 0) },
  { type: "AILMENT_APPLIED", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", ailment: "poison", remainingTurns: 3, success: true },
  { type: "AILMENT_APPLIED", sourceKind: "enemy", sourceId: "enemy-a", targetKind: "gm", targetId: "gm-a", ailment: "sleep", remainingTurns: 1, success: false, reason: "blocked_by_ward" },
  { type: "TURN_SKIPPED", unitKind: "gm", unitId: "gm-a", reason: "sleep" },
  { type: "UNIT_DIED", unitKind: "gm", unitId: "gm-a" },
]

const deckResults = ["wait", "consumed", "empty", "missingCard", "missingDef", "played", "played", "played", "wait", "wait", "played"] as const
deckResults.forEach((result, index) => {
  const step = index + 1
  const pointerBefore = step % BATTLE_DECK_CYCLE_LENGTH
  const pointerAfter = (pointerBefore + 1) % BATTLE_DECK_CYCLE_LENGTH
  current.push({
    type: "DECK_STEP", encounterId: 2, activationBatchId: 5 + index, activationId: 3 + index, gmId: "gm-a", carriageId: "car-a",
    pointerBefore, pointerAfter, cycle: Math.floor(step / BATTLE_DECK_CYCLE_LENGTH), slotIndex: pointerBefore,
    slotKind: pointerBefore === 4 ? "wait" : "card", result,
    ...(result === "played" ? { cardId: "mage_rank3", chainLen: 3, chainTier: 3 as const } : {}),
  })
})
current.push(metrics(2, 70, { damageTaken: 120, hpEnd: 20 }))
current.push({
  type: "NATIVE_ACTION_RESOLVED", encounterId: 2, wave: 7, subBattleIndex: 0, actorKind: "gm", actorId: "gm-a",
  actionKind: "attack", targetIds: ["enemy-a"], activationBatchId: 50, activationId: 10,
  visualBefore: visual(20, 0), visualAfter: visual(20, 0, false),
})
current.push({ type: "BATTLE_ENCOUNTER_ENDED", encounterId: 2 })

const afterEncounter: EngineEvent[] = [
  { type: "HEAL", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", amount: 777 },
]
const report = buildBattleDebrief([...prior, ...current, ...afterEncounter], 2)
assert.ok(report)
assert.equal(report.encounterKind, "boss")
assert.equal(report.outcome, "victory")
assert.equal(report.overview.damageDealt, 70, "prior Encounter damage must not leak")
assert.equal(report.overview.damageTaken, 120)
assert.equal(report.overview.healing, 40, "healing outside the Encounter end boundary must not leak")
assert.equal(report.overview.damageTakenToStartHp, 1.2)
assert.equal(report.overview.healingToStartHp, 0.4)
assert.equal(report.overview.netHpLoadToStartHp, 0.8)
assert.equal(report.overview.endHpRatio, 0.2)
assert.equal(report.overview.playerActions, 3, "terminal action after WAVE_METRICS remains in scope")
assert.equal(report.overview.enemyActions, 0)
assert.equal(report.overview.koCount, 1)
assert.equal(report.overview.partyHpEnd, 20, "frozen end snapshot is used")
assert.equal(report.gms[0]!.nativeActions, 3)
assert.equal(report.gms[0]!.cardActions, 1)
assert.equal(report.gms[0]!.actionBreakdown.attack, 2)
assert.equal(report.gms[0]!.actionBreakdown.spell, 1)
assert.equal(report.gms[0]!.spellHealing, 8)
assert.equal(report.gms[0]!.cardHealing, 32)
assert.equal(report.gms[0]!.mpDepletedAfterAction, 2)
assert.equal(report.gms[0]!.endingMp, 0)
assert.equal(report.gms[0]!.deck.steps, 12)
assert.equal(report.gms[0]!.deck.results.played, 5)
assert.equal(report.gms[0]!.deck.results.wait, 3)
assert.equal(report.gms[0]!.deck.results.consumed, 1)
assert.equal(report.gms[0]!.deck.completedCycles, 2)
assert.equal(report.gms[0]!.deck.equivalentCycles, 2.4)
assert.equal(report.gms[0]!.deck.equivalentCyclesPer10Turns, 2.4)
assert.equal(report.gms[0]!.deck.stepsPer10Turns, 12)
assert.equal(report.gms[0]!.deck.activationRate, 5 / 12)
assert.equal(report.gms[0]!.deck.tiers[2], 1)
assert.equal(report.gms[0]!.deck.tiers[3], 4)
assert.deepEqual(
  report.gms[0]!.deck.cards.map((card) => [card.cardId, card.played]),
  [["mage_rank1", 4], ["medic_rank1", 1]],
  "resolved R2/R3 effects remain attributed to Encounter-start Source Card rows",
)
assert.ok(!report.gms[0]!.deck.cards.some((card) => card.cardId === "mage_rank3" || card.cardId === "medic_rank2"))
assert.deepEqual(report.gms[0]!.deck.cards.find((card) => card.cardId === "mage_rank1")?.tiers, { 2: 0, 3: 4, 4: 0 })
assert.equal(report.gms[0]!.deck.cards.find((card) => card.cardId === "mage_rank1")?.chainParticipations, 4)
assert.deepEqual(report.gms[0]!.deck.cards.find((card) => card.cardId === "medic_rank1")?.tiers, { 2: 1, 3: 0, 4: 0 })
assert.ok(!("equivalentCyclesPer100Ticks" in report.gms[0]!.deck), "tick-dispatch-dependent cycle rate is removed")
assert.equal(report.playerSpellCasts, 1)
assert.equal(report.spells[0]!.healing, 8)
assert.equal(report.status.ailments.attempts, 2)
assert.equal(report.status.ailments.success, 1)
assert.equal(report.status.ailments.failure, 1)
assert.equal(report.status.ailments.blockedByWard, 1)
assert.equal(report.status.turnSkipped, 1)
assert.ok(report.timeline.some((event) => event.kind === "mpDepleted"))
assert.ok(report.timeline.some((event) => event.kind === "victory"))
assert.equal(buildBattleDebrief([...prior, ...current], 99), null)

const focusMetrics: Extract<EngineEvent, { type: "WAVE_METRICS" }> = {
  ...metrics(3, 50),
  encounterId: 3,
  gmHpStartSum: 200,
  gmHpMaxSum: 200,
  gmHpEndSum: 100,
  gmIds: ["gm-a", "gm-b"],
  damageDealtByGm: [25, 25],
  damageTaken: [20, 80],
  hitsTaken: [2, 8],
  focusDamageShareMax: 0.8,
  focusHitsShareMax: 0.8,
  visualEnd: focusVisual(),
}
const focusReport = buildBattleDebrief([
  { type: "BATTLE_ENCOUNTER_STARTED", encounterId: 3, encounterKind: "normal", visualStart: focusVisual(), deckCardIdsByGm: {} },
  focusMetrics,
  { type: "BATTLE_ENCOUNTER_ENDED", encounterId: 3 },
], 3)
assert.ok(focusReport)
assert.equal(focusReport.overview.focusDamageShareMax, 0.8)
assert.equal(focusReport.overview.focusDamageGmId, "gm-b")
assert.equal(focusReport.overview.focusHitsShareMax, 0.8)
assert.equal(focusReport.overview.focusHitsGmId, "gm-b")

const tiedFocusReport = buildBattleDebrief([
  { type: "BATTLE_ENCOUNTER_STARTED", encounterId: 4, encounterKind: "normal", visualStart: focusVisual(), deckCardIdsByGm: {} },
  { ...focusMetrics, encounterId: 4, damageTaken: [50, 50], hitsTaken: [0, 0], focusDamageShareMax: 0.5, focusHitsShareMax: 0 },
  { type: "BATTLE_ENCOUNTER_ENDED", encounterId: 4 },
], 4)
assert.ok(tiedFocusReport)
assert.equal(tiedFocusReport.overview.focusDamageGmId, "gm-a", "gmIds order breaks equal-maximum ties")
assert.equal(tiedFocusReport.overview.focusHitsGmId, null, "zero totals do not display a target")

// Integration: the Boss result fully recovers the live EngineState, while the
// report remains pinned to the pre-recovery WAVE_METRICS visualEnd snapshot.
let bossState = createExpeditionCombatFixture(1, "boss").state
bossState.expedition!.pendingTraversal = {
  kind: "bossChallenge",
  edgeId: null,
  fromNodeId: bossState.expedition!.currentNodeId,
  destinationNodeId: bossState.expedition!.currentNodeId,
  danger: 5,
  distance: 0,
  syntheticWave: bossState.wave,
}
const bossDecks = Object.fromEntries(bossState.gms.map((gm) => {
  const carriage = bossState.carriages[gm.carriageIndex]
  return [gm.id, Array.from({ length: 5 }, (_, slotIndex) => {
    if (slotIndex === 4) return null
    const instanceId = carriage?.deckSlots[slotIndex]?.kind === "card" ? carriage.deckSlots[slotIndex].cardInstanceId : null
    return bossState.inventory.find((card) => card.id === instanceId)?.cardId ?? null
  })]
}))
const bossEvents: EngineEvent[] = [{
  type: "BATTLE_ENCOUNTER_STARTED",
  encounterId: bossState.encounterId,
  encounterKind: "boss",
  visualStart: captureBattleUnitVisualSnapshot(bossState),
  deckCardIdsByGm: bossDecks,
}]
let bossStep = step(bossState, { type: "BATTLE_START" })
bossState = bossStep.state
bossEvents.push(...bossStep.events)
for (let tick = 0; tick < 20_000 && !bossState.expedition?.pendingVictoryResult; tick += 1) {
  bossStep = step(bossState, { type: "RUN_TICK", dt: 0.2 })
  bossState = bossStep.state
  bossEvents.push(...bossStep.events)
}
assert.equal(bossState.expedition?.pendingVictoryResult?.kind, "boss")
assert.ok(bossState.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax), "Boss victory fully recovers live state")
const bossMetrics = bossEvents.findLast((event): event is Extract<EngineEvent, { type: "WAVE_METRICS" }> => event.type === "WAVE_METRICS")
assert.ok(bossMetrics)
const bossReport = buildBattleDebrief(bossEvents, bossState.encounterId)
assert.ok(bossReport)
assert.equal(bossReport.overview.totalActions, bossMetrics.turnCount, "terminal action boundary keeps action count aligned with Battle Turns")
assert.deepEqual(
  bossReport.gms.map((gm) => [gm.endingHp, gm.endingMp, gm.endingHp === 0]),
  bossMetrics.visualEnd.gms.map((gm) => [gm.hp, gm.mp, !gm.alive]),
  "Debrief uses the frozen pre-recovery Boss snapshot",
)
assert.ok(
  bossReport.gms.some((gm) => gm.endingHp < gm.maxHp || gm.endingMp < gm.maxMp),
  "Boss fixture must distinguish the Debrief snapshot from the recovered live state",
)

// Integration: an Expedition defeat keeps the terminal action inside one
// explicit Encounter boundary and remains stable until the UI resets the Run.
let defeatState = createExpeditionCombatFixture(1, "normal").state
defeatState.expedition!.pendingTraversal = {
  kind: "edgeEncounter",
  edgeId: "defeat-smoke-edge",
  fromNodeId: defeatState.expedition!.currentNodeId,
  destinationNodeId: defeatState.expedition!.currentNodeId,
  danger: 3,
  distance: 1,
  syntheticWave: defeatState.wave,
}
defeatState.gms = defeatState.gms.map((gm) => ({ ...gm, hp: 1, hpMax: Math.max(1, gm.hpMax), atk: 0, int: 0, spd: 1 }))
defeatState.enemyUnits = defeatState.enemyUnits.map((enemy) => ({
  ...enemy,
  hp: 1_000_000,
  maxHp: 1_000_000,
  atk: 100_000,
  int: 100_000,
  spd: 10_000,
}))
const defeatEvents: EngineEvent[] = [{
  type: "BATTLE_ENCOUNTER_STARTED",
  encounterId: defeatState.encounterId,
  encounterKind: "normal",
  visualStart: captureBattleUnitVisualSnapshot(defeatState),
  deckCardIdsByGm: {},
}]
let defeatStep = step(defeatState, { type: "BATTLE_START" })
defeatState = defeatStep.state
defeatEvents.push(...defeatStep.events)
for (let tick = 0; tick < 2_000 && defeatState.phase !== "result"; tick += 1) {
  defeatStep = step(defeatState, { type: "RUN_TICK", dt: 0.2 })
  defeatState = defeatStep.state
  defeatEvents.push(...defeatStep.events)
}
assert.equal(defeatState.phase, "result", "Expedition combat reaches its defeat terminal state")
assert.equal(defeatState.resultSummary.outcome, "defeated")
assert.equal(defeatEvents.filter((event) => event.type === "WAVE_METRICS").length, 1)
assert.equal(defeatEvents.filter((event) => event.type === "BATTLE_ENCOUNTER_ENDED").length, 1, "Encounter end is emitted once")
const defeatGameOverIndex = defeatEvents.findIndex((event) => event.type === "GAME_OVER")
const defeatEndIndex = defeatEvents.findIndex((event) => event.type === "BATTLE_ENCOUNTER_ENDED")
assert.ok(defeatGameOverIndex >= 0 && defeatEndIndex > defeatGameOverIndex, "terminal action events stay inside the boundary")
const defeatReport = buildBattleDebrief(defeatEvents, defeatState.encounterId)
assert.ok(defeatReport)
assert.equal(defeatReport.outcome, "defeat")
assert.equal(defeatReport.timeline.at(-1)?.kind, "defeat")
const heldDefeat = step(defeatState, { type: "RUN_TICK", dt: 0.2 })
assert.equal(heldDefeat.state, defeatState, "defeat state remains frozen until the UI reset action")
assert.equal(heldDefeat.events.length, 0)

const runPageSource = readFileSync(new URL("../src/app/run/page.tsx", import.meta.url), "utf8")
assert.ok(runPageSource.includes('data-testid="expedition-victory-result-debrief"'))
assert.ok(runPageSource.includes("setBattleDebriefOpen(true)"))
assert.ok(runPageSource.includes('dispatch({ type: "EXPEDITION_CONTINUE_VICTORY_RESULT" })'))
assert.ok(runPageSource.includes("<BattleVictorySummary debrief={battleDebrief} locale={locale}"))
assert.ok(runPageSource.includes('data-testid="expedition-defeat-result-overlay"'))
assert.ok(runPageSource.includes('data-testid="expedition-defeat-result-debrief"'))
assert.ok(runPageSource.includes('data-testid="expedition-defeat-result-start"'))
assert.ok(runPageSource.includes('testIdPrefix="defeat"'))
assert.ok(runPageSource.includes("reset()") && runPageSource.includes('router.replace("/start")'))
const overlaySource = readFileSync(new URL("../src/components/battle/BattleDebriefOverlay.tsx", import.meta.url), "utf8")
assert.ok(overlaySource.includes('data-testid="battle-debrief-overlay"'))
assert.ok(overlaySource.includes('data-testid="battle-debrief-back"'))
assert.ok(!overlaySource.includes("cyclesPer100Ticks"))
assert.ok(overlaySource.includes("focusDamageGmId") && overlaySource.includes("focusHitsGmId"))
const victorySummarySource = readFileSync(new URL("../src/components/battle/BattleVictorySummary.tsx", import.meta.url), "utf8")
for (const metric of ["damageDealt", "damageTaken", "healing", "damageTakenToStartHp", "endHpRatio", "koCount"]) {
  assert.ok(victorySummarySource.includes(`overview.${metric}`), `Victory Summary reuses Debrief overview.${metric}`)
}
assert.ok(victorySummarySource.includes('testIdPrefix = "victory"'))
assert.ok(victorySummarySource.includes('data-testid={`${testIdPrefix}-battle-summary`}'))
for (const metric of ["damageDealt", "damageTaken", "healing", "takenToStartHp", "endHp", "ko"]) {
  assert.ok(victorySummarySource.includes(`["${metric}"`), `Victory Summary exposes ${metric} for UI flow checks`)
  assert.ok(overlaySource.includes(`debrief-overview-${metric}`), `Detailed Debrief exposes matching ${metric} for UI flow checks`)
}

console.log("battle debrief smoke: ok (Victory/Defeat boundaries, focus targets, HP load ratios, Source Card rows, Boss snapshot, shared summary wiring)")
