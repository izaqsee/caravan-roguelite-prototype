import assert from "node:assert/strict"

import {
  BATTLE_PRESENTATION_DURATIONS,
  BATTLE_EDGE_TIMING,
  buildBattleValuePopSpecs,
  classifyBattlePresentationAction,
  collectBattlePresentationResultCues,
  getBattlePresentationDuration,
  getBattleEdgeProgress,
  getBattlePresentationColor,
  getBattleValuePopColor,
  isBattleIntentPhase,
  isBattleResultPhase,
  isPresentationManagedImpact,
  getBattlePresentationSkipReason,
  resolveBattlePresentationLocalCue,
  resolvePresentationTargetIds,
  shouldPlayBattleValuePopImpactFx,
  shouldRenderBattleActionEdge,
} from "../src/components/battle/battlePresentationVisuals"
import {
  buildActionEdgeGeometry,
  areVerticalSegmentsInsideCorridor,
  computeBattlefieldUnitRects,
  getBattlefieldPortraitRect,
  getBattlefieldResultAnchor,
  getBattlefieldResultLaneRect,
  getPartialPolyline,
  getPolylineLength,
  getVerticalSegmentXs,
  type ActionRoutingCorridor,
  type BattlefieldUnitRect,
} from "../src/components/battle/battleActionEdge"
import {
  resolveBattlePresentationDisplayState,
  resolveBattlePresentationSnapshot,
} from "../src/components/battle/battlePresentationState"
import { collectBattleUnitStatusBadges } from "../src/components/battle/battleStatusHud"
import { captureBattleUnitVisualSnapshot } from "../src/engine/battlePresentationSnapshot"
import { CARD_DEFS } from "../src/engine/content/cards"
import { createInitialState, startNextWave, startRunFromLeader } from "../src/engine/init"
import type { EngineEvent } from "../src/engine/types"

assert.deepEqual(BATTLE_PRESENTATION_DURATIONS, {
  announcing: 300,
  intent: 420,
  result: 450,
  carriage_intent: 380,
  carriage_result: 400,
  resetting: 100,
})
assert.equal(getBattlePresentationDuration("ct"), null)
assert.equal(isBattleIntentPhase("intent"), true)
assert.equal(isBattleResultPhase("intent"), false)
assert.equal(isBattleResultPhase("result"), true)
assert.deepEqual(BATTLE_EDGE_TIMING.intent, { growMs: 300, holdMs: 120 })
assert.deepEqual(BATTLE_EDGE_TIMING.carriage_intent, { growMs: 260, holdMs: 120 })
assert.ok(getBattleEdgeProgress("intent", 150) > 0 && getBattleEdgeProgress("intent", 150) < 1)
assert.ok(getBattleEdgeProgress("intent", 299) < 1)
assert.equal(getBattleEdgeProgress("intent", 300), 1)
assert.equal(getBattleEdgeProgress("intent", 390), 1, "full edge remains held before RESULT")
assert.equal(isBattleResultPhase("intent"), false, "the full-edge hold still gates impact")

const visualState = startNextWave(startRunFromLeader(createInitialState(), "wayfinder"))
const visualGm = visualState.gms[0]
const visualEnemy = visualState.enemyUnits[0]
assert.ok(visualGm && visualEnemy)
visualGm.hp = Math.max(1, visualGm.hpMax - 20)
visualGm.mp = visualGm.mpMax
visualEnemy.hp = 50
visualEnemy.alive = true
const visualBefore = captureBattleUnitVisualSnapshot(visualState)
visualGm.hp = Math.min(visualGm.hpMax, visualGm.hp + 12)
visualGm.mp = Math.max(0, visualGm.mp - 3)
visualGm.stages.def = 1
visualGm.guardUntilAct = true
visualGm.shieldUntilAct = true
visualGm.damageNullifyUntilAct = true
visualGm.ward = { ailmentKinds: "all", remainingTurns: 2 }
visualEnemy.hp = 30
visualEnemy.stages.def = -1
const visualAfter = captureBattleUnitVisualSnapshot(visualState)
visualEnemy.hp = 1
visualEnemy.stages.def = -3
assert.equal(visualBefore.enemies[0]?.hp, 50, "snapshot owns primitive visual state")
assert.equal(visualAfter.enemies[0]?.stages.def, -1, "snapshot deep-copies nested stage state")
assert.equal(visualAfter.gms[0]?.hp, visualBefore.gms[0]!.hp + 12, "snapshot records action-boundary healing")
assert.equal(visualAfter.gms[0]?.mp, Math.max(0, visualBefore.gms[0]!.mp - 3), "snapshot records action-boundary MP consumption")
assert.equal(visualAfter.gms[0]?.stages.def, 1, "snapshot records action-boundary buffs")

const visualPresentation = {
  visualBefore,
  visualAfter,
  carriageFollowUp: {
    visualBefore: visualAfter,
    visualAfter: {
      ...visualAfter,
      gms: visualAfter.gms.map((gm, index) => index === 0 ? { ...gm, hp: Math.min(gm.hpMax, gm.hp + 4) } : gm),
    },
  },
}
assert.equal(resolveBattlePresentationSnapshot("announcing", visualPresentation)?.enemies[0]?.hp, 50)
assert.equal(resolveBattlePresentationSnapshot("intent", visualPresentation)?.enemies[0]?.hp, 50)
assert.equal(resolveBattlePresentationSnapshot("result", visualPresentation)?.enemies[0]?.hp, 30)
assert.equal(resolveBattlePresentationSnapshot("carriage_intent", visualPresentation), visualAfter)
assert.equal(resolveBattlePresentationSnapshot("carriage_result", visualPresentation)?.gms[0]?.hp, visualAfter.gms[0]!.hp + 4)
assert.equal(resolveBattlePresentationSnapshot("resetting", visualPresentation)?.gms[0]?.hp, visualAfter.gms[0]!.hp + 4)
assert.equal(resolveBattlePresentationSnapshot("ct", visualPresentation), null)
const terminalDisplay = resolveBattlePresentationDisplayState("result", visualPresentation, visualState.gms, [])
assert.equal(terminalDisplay.enemies[0]?.unitId, visualEnemy.unitId, "terminal display reconstructs the marker enemy after live cleanup")
assert.equal(terminalDisplay.enemies[0]?.hp, 30)
const intentDisplay = resolveBattlePresentationDisplayState("intent", visualPresentation, visualState.gms, visualState.enemyUnits)
const resultDisplay = resolveBattlePresentationDisplayState("result", visualPresentation, visualState.gms, visualState.enemyUnits)
assert.equal(collectBattleUnitStatusBadges(intentDisplay.gms[0]!).some((badge) => badge.label === "GUARD"), false, "INTENT badges must use visualBefore rather than live state")
assert.equal(collectBattleUnitStatusBadges(resultDisplay.gms[0]!).some((badge) => badge.label === "GUARD"), true, "RESULT badges must switch to visualAfter")
assert.deepEqual(
  collectBattlePresentationResultCues([], visualBefore, visualAfter).map((cue) => cue.label),
  ["GUARD", "SHIELD", "WARD", "NULLIFY"],
  "protective cues are derived only from authoritative false-to-active snapshot transitions",
)

const nativeEvents: EngineEvent[] = [
  { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", amount: 18 },
  { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", stat: "def", delta: -1, stage: -1, remainingTurns: 2 },
  { type: "NATIVE_ACTION_RESOLVED", encounterId: 1, wave: 1, subBattleIndex: 0, activationBatchId: 1, activationId: 1, actorKind: "gm", actorId: "gm-a", actionKind: "attack", targetIds: ["enemy-a"], visualBefore, visualAfter },
]
assert.equal(classifyBattlePresentationAction(nativeEvents, "attack"), "attack")
assert.deepEqual(collectBattlePresentationResultCues(nativeEvents).map((cue) => cue.label), ["-18", "DEF ↓"])
assert.equal(isPresentationManagedImpact(nativeEvents, 0), true, "marker-backed damage must wait for RESULT")

const systemEvents: EngineEvent[] = [
  { type: "DAMAGE", sourceKind: "enemy", sourceId: "system-dot", targetKind: "gm", targetId: "gm-a", amount: 3 },
]
assert.equal(isPresentationManagedImpact(systemEvents, 0), false, "unbounded system damage keeps the immediate fallback")

const healEvents: EngineEvent[] = [
  { type: "HEAL", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", amount: 12 },
]
assert.equal(classifyBattlePresentationAction(healEvents), "heal")
assert.equal(collectBattlePresentationResultCues(healEvents)[0]?.label, "+12")
assert.notEqual(getBattlePresentationColor("attack"), getBattlePresentationColor("heal"))
assert.notEqual(getBattlePresentationColor("heal"), getBattlePresentationColor("defense"))

const enemyRect: BattlefieldUnitRect = { unitId: "enemy-a", side: "enemy", x: 310, y: 80, w: 100, h: 90 }
const allyRect: BattlefieldUnitRect = { unitId: "gm-a", side: "ally", x: 690, y: 220, w: 100, h: 90 }
const corridor: ActionRoutingCorridor = { left: 420, right: 680, padding: 30 }
const hostile = buildActionEdgeGeometry(allyRect, [enemyRect], corridor)
assert.equal(hostile.labelPlacement, "source-trunk")
assert.ok(hostile.labelPoint.x < allyRect.x || hostile.labelPoint.x > allyRect.x + allyRect.w, "hostile caption anchor stays outside the source actor")
assert.equal(hostile.paths[0]?.[0]?.x, allyRect.x, "ally route starts at the Battlefield-facing inner edge")
assert.equal(hostile.paths[0]?.at(-1)?.x, enemyRect.x + enemyRect.w, "enemy route ends at the Battlefield-facing inner edge")
assert.ok((hostile.paths[0]?.length ?? 0) <= 4, "hostile route uses at most two ordinary bends")
assert.equal(areVerticalSegmentsInsideCorridor(hostile.paths, corridor), true)
assert.deepEqual(getVerticalSegmentXs(hostile.paths), [550], "hostile turn uses corridor center even for rear targets")

const allyTarget: BattlefieldUnitRect = { unitId: "gm-b", side: "ally", x: 720, y: 70, w: 100, h: 90 }
const support = buildActionEdgeGeometry(allyRect, [allyTarget], corridor)
assert.equal(support.labelPlacement, "corridor-side")
assert.ok(support.labelPoint.x < allyRect.x || support.labelPoint.x > allyRect.x + allyRect.w, "support caption anchor stays in the corridor")
assert.equal(support.paths[0]?.[1]?.x, corridor.right - corridor.padding, "ally support uses the Ally-side corridor lane")
assert.equal(areVerticalSegmentsInsideCorridor(support.paths, corridor), true)

const enemySupportTarget: BattlefieldUnitRect = { ...enemyRect, unitId: "enemy-b", y: 250 }
const enemySupport = buildActionEdgeGeometry(enemyRect, [enemySupportTarget], corridor)
assert.equal(enemySupport.paths[0]?.[1]?.x, corridor.left + corridor.padding, "enemy support uses the Enemy-side corridor lane")
assert.equal(areVerticalSegmentsInsideCorridor(enemySupport.paths, corridor), true)

const self = buildActionEdgeGeometry(allyRect, [allyRect], corridor)
assert.equal(self.selfTarget, true)
assert.equal(self.labelPlacement, "self-loop")
assert.ok(self.labelPoint.x < allyRect.x || self.labelPoint.x > allyRect.x + allyRect.w, "self caption anchor stays away from the actor")
assert.ok(getPolylineLength(self.paths[0] ?? []) > 0, "self target uses a visible orthogonal loop")
assert.ok((self.paths[0]?.length ?? 0) >= 4)
assert.notEqual(self.paths[0]?.[0]?.y, self.paths[0]?.at(-1)?.y)
assert.equal(areVerticalSegmentsInsideCorridor(self.paths, corridor), true)

const aoeTargets: BattlefieldUnitRect[] = [
  enemyRect,
  { ...enemyRect, unitId: "enemy-b", y: 190 },
  { ...enemyRect, unitId: "enemy-c", y: 300 },
]
const aoe = buildActionEdgeGeometry(allyRect, aoeTargets, corridor)
assert.equal(aoe.sharedTrunk, true)
assert.equal(aoe.labelPlacement, "shared-trunk")
assert.deepEqual(aoe.targetIds, ["enemy-a", "enemy-b", "enemy-c"])
assert.equal(aoe.paths.length, 3)
assert.equal(aoe.paths.every((path) => path[1]?.x === aoe.paths[0]?.[1]?.x), true, "AoE branches share a spine")
assert.equal(areVerticalSegmentsInsideCorridor(aoe.paths, corridor), true)

const enemyAoe = buildActionEdgeGeometry(enemyRect, [allyTarget, allyRect], corridor)
assert.equal(enemyAoe.paths.length, 2, "enemy AoE supports multiple GM targets")
assert.equal(areVerticalSegmentsInsideCorridor(enemyAoe.paths, corridor), true)
const partial = getPartialPolyline(hostile.paths[0] ?? [], 0.5)
assert.ok(getPolylineLength(partial) > 0 && getPolylineLength(partial) < getPolylineLength(hostile.paths[0] ?? []), "intent edge grows from source to target")

const layout = computeBattlefieldUnitRects({
  battleTop: 60,
  battleBottom: 420,
  actorW: 100,
  actorH: 90,
  enemyRearX: 20,
  enemyReadyX: 300,
  allyRearX: 800,
  allyReadyX: 600,
  enemies: [{ unitId: "enemy-a", displayCt: 1 }],
  allies: [{ unitId: "gm-a", displayCt: 1 }],
})
assert.equal(layout.find((rect) => rect.unitId === "enemy-a")?.x, 300)
assert.equal(layout.find((rect) => rect.unitId === "gm-a")?.x, 600)

const resultTarget = layout.find((rect) => rect.unitId === "gm-a")
assert.ok(resultTarget)
const portrait = getBattlefieldPortraitRect(resultTarget)
const resultAnchor = getBattlefieldResultAnchor(resultTarget)
assert.equal(resultAnchor.y, portrait.y + 4)
assert.ok(resultAnchor.x >= portrait.x + portrait.w, "value anchor is based on the portrait upper-right")
const resultLane = getBattlefieldResultLaneRect(resultTarget, { x: 0, y: 0, w: 900, h: 500 })
assert.ok(resultLane.x >= resultTarget.x + resultTarget.w, "state Result lane prefers the target icon's right side for Allies and Enemies")
const edgeTarget = { ...resultTarget, x: 850 }
const clampedResultLane = getBattlefieldResultLaneRect(edgeTarget, { x: 0, y: 0, w: 900, h: 500 })
assert.ok(clampedResultLane.x + clampedResultLane.w <= 892, "state Result lane clamps inside the Battlefield at the screen edge")

const multiValueEvents: EngineEvent[] = [
  { type: "DAMAGE", sourceKind: "enemy", sourceId: "enemy-a", targetKind: "gm", targetId: "gm-a", amount: 12 },
  { type: "DAMAGE", sourceKind: "enemy", sourceId: "enemy-a", targetKind: "gm", targetId: "gm-a", amount: 11 },
  { type: "HEAL", sourceKind: "gm", sourceId: "gm-b", targetKind: "gm", targetId: "gm-a", amount: 8 },
  { type: "MP_RESTORED", sourceKind: "gm", sourceId: "gm-b", targetKind: "gm", targetId: "gm-a", amount: 6 },
]
const valuePops = buildBattleValuePopSpecs(multiValueEvents)
assert.deepEqual(valuePops.map((entry) => entry.stackIndex), [0, 1, 2, 3])
assert.deepEqual(valuePops.map((entry) => entry.kind), ["damage", "damage", "heal", "mp"])
assert.equal(new Set(valuePops.map((entry) => `${entry.targetKind}:${entry.targetId}`)).size, 1)
assert.equal(getBattleValuePopColor("damage"), getBattlePresentationColor("attack"))
assert.equal(getBattleValuePopColor("heal"), getBattlePresentationColor("heal"))
assert.equal(getBattleValuePopColor("mp"), 0x60a5fa)
assert.equal(shouldPlayBattleValuePopImpactFx("damage"), true)
assert.equal(shouldPlayBattleValuePopImpactFx("heal"), true)
assert.equal(shouldPlayBattleValuePopImpactFx("mp"), false, "MP recovery must not create lunge, hit, pulse, or ring FX")

assert.equal(classifyBattlePresentationAction([], "guard"), "defense")
assert.deepEqual(resolvePresentationTargetIds({
  actorId: "gm-a",
  actionKind: "defense",
  explicitTargetIds: [],
  events: [],
  nativeActionKind: "guard",
}), ["gm-a"], "native Guard falls back to its actor for presentation only")
const guardGeometry = buildActionEdgeGeometry(allyRect, [allyRect], corridor)
assert.equal(guardGeometry.selfTarget, true)
assert.equal(guardGeometry.labelPlacement, "self-loop")
const defenseEvents: EngineEvent[] = [
  { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", stat: "def", delta: 1, stage: 1, remainingTurns: 2 },
]
assert.equal(classifyBattlePresentationAction(defenseEvents), "defense")
assert.deepEqual(resolvePresentationTargetIds({
  actorId: "gm-a",
  actionKind: "defense",
  explicitTargetIds: ["gm-b"],
  events: defenseEvents,
  nativeActionKind: "guard",
}), ["gm-b"], "an explicit Ally defense target is never collapsed to self")
assert.deepEqual(resolvePresentationTargetIds({
  actorId: "gm-a",
  actionKind: "defense",
  explicitTargetIds: ["gm-a", "gm-b"],
  events: defenseEvents,
}), ["gm-a", "gm-b"], "AoE defense preserves every explicit target")
assert.deepEqual(resolvePresentationTargetIds({
  actorId: "gm-a",
  actionKind: "defense",
  explicitTargetIds: [],
  events: defenseEvents,
}), ["gm-b"], "typed effects recover a missing presentation target before self fallback")
const generalBuffEvents: EngineEvent[] = [
  ...defenseEvents,
  { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", stat: "spd", delta: 1, stage: 1, remainingTurns: 2 },
]
assert.equal(classifyBattlePresentationAction(generalBuffEvents), "buff", "multi-stat support stays a general buff")

const bindSkipEvents: EngineEvent[] = [
  { type: "TURN_SKIPPED", unitKind: "gm", unitId: "gm-a", reason: "bind" },
]
const sleepSkipEvents: EngineEvent[] = [
  { type: "TURN_SKIPPED", unitKind: "enemy", unitId: "enemy-a", reason: "sleep" },
]
assert.equal(getBattlePresentationSkipReason(bindSkipEvents), "bind")
assert.equal(getBattlePresentationSkipReason(sleepSkipEvents), "sleep")
const bindLocalCue = resolveBattlePresentationLocalCue({ events: bindSkipEvents, actionKind: "other", targetIds: [] })
const sleepLocalCue = resolveBattlePresentationLocalCue({ events: sleepSkipEvents, actionKind: "other", targetIds: [] })
assert.deepEqual(bindLocalCue, { kind: "skipped", reason: "bind" })
assert.deepEqual(sleepLocalCue, { kind: "skipped", reason: "sleep" })
assert.equal(shouldRenderBattleActionEdge(bindLocalCue), false, "Bind skip has no action edge")
assert.equal(shouldRenderBattleActionEdge(sleepLocalCue), false, "Sleep skip has no action edge")
assert.equal(shouldRenderBattleActionEdge(null), true)

const genericSkipCue = resolveBattlePresentationLocalCue({ events: [], nativeActionKind: "skip", actionKind: "other", targetIds: [] })
assert.deepEqual(genericSkipCue, { kind: "skipped", reason: null }, "native skip without TURN_SKIPPED remains actor-local")

const guardEvents: EngineEvent[] = [
  { type: "GUARD_APPLIED", sourceKind: "enemy", sourceId: "enemy-a", targetKind: "enemy", targetId: "enemy-a" },
]
assert.equal(classifyBattlePresentationAction(guardEvents), "defense")
assert.deepEqual(
  collectBattlePresentationResultCues([
    { type: "GUARD_APPLIED", sourceKind: "gm", sourceId: visualGm.id, targetKind: "gm", targetId: visualGm.id },
  ], visualBefore, visualAfter).filter((cue) => cue.label === "GUARD").length,
  1,
  "typed and snapshot-derived protective cues are deduplicated",
)
const genericDefenseTargets = resolvePresentationTargetIds({ actorId: "enemy-a", actionKind: "defense", explicitTargetIds: [], events: guardEvents })
assert.deepEqual(genericDefenseTargets, ["enemy-a"])
const genericDefenseGeometry = buildActionEdgeGeometry(enemyRect, [enemyRect], corridor)
assert.equal(genericDefenseGeometry.selfTarget, true)
assert.equal(genericDefenseGeometry.labelPlacement, "self-loop")
assert.equal(getBattlePresentationColor(classifyBattlePresentationAction(guardEvents)), getBattlePresentationColor("defense"))

const mpRestoreEvents: EngineEvent[] = [
  { type: "MP_RESTORED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", amount: 10 },
]
assert.equal(classifyBattlePresentationAction(mpRestoreEvents, undefined, CARD_DEFS.cook_rank1), "buff")
assert.deepEqual(resolvePresentationTargetIds({ actorId: "gm-a", actionKind: "buff", explicitTargetIds: [], events: mpRestoreEvents, cardDef: CARD_DEFS.cook_rank1 }), ["gm-b"])
assert.equal(buildActionEdgeGeometry(allyRect, [allyTarget], corridor).labelPlacement, "corridor-side", "Cooker uses same-side support routing")
assert.deepEqual(buildBattleValuePopSpecs(mpRestoreEvents).map((pop) => [pop.kind, pop.amount]), [["mp", 10]])
assert.deepEqual(collectBattlePresentationResultCues(mpRestoreEvents).map((cue) => cue.label), [], "MP recovery must not duplicate its numeric pop in the Result cue stack")
const mpAoeEvents: EngineEvent[] = [
  { type: "MP_RESTORED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", amount: 40 },
  { type: "MP_RESTORED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", amount: 40 },
]
assert.deepEqual(resolvePresentationTargetIds({ actorId: "gm-a", actionKind: "buff", explicitTargetIds: [], events: mpAoeEvents, cardDef: CARD_DEFS.cook_rank3 }), ["gm-a", "gm-b"])

const cleanseEvents: EngineEvent[] = [
  { type: "AILMENT_REMOVED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-b", ailment: "poison", reason: "cleanse" },
]
assert.equal(classifyBattlePresentationAction(cleanseEvents, undefined, CARD_DEFS.medic_rank1), "buff")
assert.equal(buildActionEdgeGeometry(allyRect, [allyTarget], corridor).labelPlacement, "corridor-side", "Cleanse uses same-side support routing")
assert.equal(classifyBattlePresentationAction([], undefined, CARD_DEFS.medic_rank1), "buff", "no-op Cleanse uses Card metadata instead of other")

const goldEvents: EngineEvent[] = [
  { type: "GOLD_MULTIPLIER_CHANGED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", delta: 0.1 },
]
assert.equal(classifyBattlePresentationAction(goldEvents, undefined, CARD_DEFS.merchant_rank1), "buff")
assert.deepEqual(resolvePresentationTargetIds({ actorId: "gm-a", actionKind: "buff", explicitTargetIds: [], events: goldEvents, cardDef: CARD_DEFS.merchant_rank1 }), ["gm-a"])
assert.equal(buildActionEdgeGeometry(allyRect, [allyRect], corridor).selfTarget, true, "Merchant Gold support uses a self loop")
assert.deepEqual(collectBattlePresentationResultCues(goldEvents).map((cue) => cue.label), ["GOLD +10%"])

const mightNoopEvents: EngineEvent[] = [
  { type: "SPELL_CAST", casterKind: "gm", casterId: "gm-a", spellId: "Might", tag: "buff", mpCost: 10, targetIds: ["gm-a"] },
]
assert.equal(
  classifyBattlePresentationAction(mightNoopEvents, "spell"),
  "buff",
  "Might remains a Buff edge when Stage cap/no-op resolution emits no STAGE_CHANGED",
)
const mightAppliedEvents: EngineEvent[] = [
  ...mightNoopEvents,
  { type: "STAGE_CHANGED", sourceKind: "gm", sourceId: "gm-a", targetKind: "gm", targetId: "gm-a", stat: "atk", delta: 1, stage: 1, remainingTurns: 3 },
]
assert.equal(classifyBattlePresentationAction(mightAppliedEvents, "spell"), "buff")
const laterCarriageAttackEvents: EngineEvent[] = [
  { type: "DAMAGE", sourceKind: "gm", sourceId: "gm-a", targetKind: "enemy", targetId: "enemy-a", amount: 8 },
]
assert.equal(classifyBattlePresentationAction(laterCarriageAttackEvents, undefined, CARD_DEFS.warrior_rank1), "attack")
assert.notEqual(getBattlePresentationColor("buff"), getBattlePresentationColor("attack"))

const chargeEvents: EngineEvent[] = [
  { type: "CHARGE_PROGRESS", sourceKind: "enemy", sourceId: "enemy-boss", current: 1, max: 3 },
]
const chargeCue = resolveBattlePresentationLocalCue({ events: chargeEvents, actionKind: "other", targetIds: [] })
assert.deepEqual(chargeCue, { kind: "charge", current: 1, max: 3 })
assert.equal(shouldRenderBattleActionEdge(chargeCue), false)
const targetlessOtherCue = resolveBattlePresentationLocalCue({ events: [], actionKind: "other", targetIds: [] })
assert.deepEqual(targetlessOtherCue, { kind: "action" })
assert.equal(shouldRenderBattleActionEdge(targetlessOtherCue), false)
assert.equal(resolveBattlePresentationLocalCue({ events: [], actionKind: "other", targetIds: ["enemy-a"] }), null)
assert.equal(shouldRenderBattleActionEdge(resolveBattlePresentationLocalCue({ events: [], actionKind: "other", targetIds: ["enemy-a"] })), true, "targeted other keeps its neutral edge")

console.log("battle presentation smoke: ok (phase timing, typed cues, impact gating, shared layout, and orthogonal routes)")
