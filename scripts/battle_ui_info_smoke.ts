import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { resolveBattleHighlightedUnitIds } from "../src/components/battle/battlePresentationTargets";
import { resolveBattleTooltipPosition } from "../src/components/battle/battleTooltip";
import {
  CARRIAGE_REVOLVER_HUB_LABEL,
  CARRIAGE_REVOLVER_MOTION_MS,
  formatStageArrows,
  getCarriageRevolverDirectionGlyphVisual,
  getCarriageRevolverMotionProgress,
  getCarriageRevolverResetDuration,
  getCarriageRevolverSlotPose,
  isForwardCarriageRevolverStep,
  resolveCarriageRevolverPresentationGate,
} from "../src/components/battle/carriageRevolver";
import { collectUnscannedPresentationTurnLogs } from "../src/components/battle/turnLog";
import {
  ALLY_STATUS_SLOT_COUNT,
  BATTLE_STATUS_CARD_GAP,
  BATTLE_STATUS_PANEL_PADDING,
  MIN_ENEMY_STATUS_CARD_WIDTH,
  getAllyStatusCardGeometry,
  getEnemyStatusCardGeometry,
  collectBattleUnitStatusBadges,
  layoutBattleStatusBadges,
} from "../src/components/battle/battleStatusHud";
import { getNextCarriageStepPreview } from "../src/engine/carriageDeck";
import { advanceCombat } from "../src/engine/combat";
import { addCardToInventory, createEmptyCarriage, createGmUnitFromBase, createInitialState, startNextWave, startRunFromLeader } from "../src/engine/init";
import { applyMove } from "../src/engine/manage";
import { getCarriageLoadBreakdown } from "../src/engine/weight";

const carriage = createEmptyCarriage("gm-a", 0, 8);
carriage.slots[0] = "card-a";
carriage.deckSlots[0] = { kind: "card", cardInstanceId: "card-a", consumedUntilCycle: null };
assert.deepEqual(getNextCarriageStepPreview(carriage), { slotIndex: 0, kind: "card", cardInstanceId: "card-a" });

carriage.deckSlots[0].consumedUntilCycle = 0;
assert.equal(getNextCarriageStepPreview(carriage).kind, "consumed");
carriage.slotPointer = 4;
assert.deepEqual(getNextCarriageStepPreview(carriage), { slotIndex: 4, kind: "wait", cardInstanceId: null });

assert.deepEqual(
  [-3, -2, -1, 0, 1, 2, 3].map(formatStageArrows),
  ["↓↓↓", "↓↓", "↓", "—", "↑", "↑↑", "↑↑↑"],
  "Stage chips must use sign and magnitude arrows",
);
const statusFixture = {
  ailment: { type: "poison" as const, remainingTurns: 2 },
  bind: { remainingTurns: 1 },
  skipNextAct: true,
  guardUntilAct: true,
  shieldUntilAct: true,
  damageNullifyUntilAct: true,
  ward: { ailmentKinds: "all" as const, remainingTurns: 2 },
};
assert.deepEqual(
  collectBattleUnitStatusBadges(statusFixture).map((badge) => badge.label),
  ["BIND", "POISON", "SKIP", "GUARD", "SHIELD", "WARD", "NULLIFY"],
  "GM and Enemy status badges share deterministic control-first ordering",
);
assert.deepEqual(collectBattleUnitStatusBadges({ ...statusFixture, ailment: null, bind: null, skipNextAct: false, guardUntilAct: false, shieldUntilAct: false, damageNullifyUntilAct: false, ward: null }), []);
for (const ailment of ["poison", "sleep", "silence"] as const) {
  assert.deepEqual(
    collectBattleUnitStatusBadges({ ...statusFixture, ailment: { type: ailment, remainingTurns: 1 }, bind: null, skipNextAct: false, guardUntilAct: false, shieldUntilAct: false, damageNullifyUntilAct: false, ward: null }).map((badge) => badge.label),
    [ailment.toUpperCase()],
  );
}
const narrowBadges = layoutBattleStatusBadges(collectBattleUnitStatusBadges(statusFixture), 90);
assert.ok(narrowBadges.every((badge) => badge.row < 2 && badge.x + badge.width <= 90), "five-enemy badge rows must remain inside each narrow card");
assert.ok(narrowBadges.some((badge) => badge.key === "overflow"), "narrow cards compact excess statuses instead of overflowing into a neighbor");
const revolverGeometry = { centerX: 100, centerY: 100, radiusX: 50, radiusY: 40 };
const pose = (slotIndex: number, nextSlotIndex: number, motionProgress = 1) =>
  getCarriageRevolverSlotPose({ slotIndex, nextSlotIndex, geometry: revolverGeometry, motionProgress });
const initialPoses = [0, 1, 2, 3, 4].map((slotIndex) => pose(slotIndex, 0));
assert.ok(Math.abs(initialPoses[0].x - 100) < 0.001 && initialPoses[0].y < 100, "NEXT slot must occupy the fixed top chamber");
assert.ok(initialPoses[1].x > 100 && initialPoses[1].y < 100, "slot1 must be upper-right");
assert.ok(initialPoses[2].x > 100 && initialPoses[2].y > 100, "slot2 must be lower-right");
assert.ok(initialPoses[3].x < 100 && initialPoses[3].y > 100, "slot3 must be lower-left");
assert.ok(initialPoses[4].x < 100 && initialPoses[4].y < 100, "WAIT must be upper-left when slot0 is NEXT");
for (let nextSlotIndex = 0; nextSlotIndex < 5; nextSlotIndex += 1) {
  const nextPose = pose(nextSlotIndex, nextSlotIndex);
  assert.ok(Math.abs(nextPose.x - 100) < 0.001 && nextPose.y < 100, `slot${nextSlotIndex} must rotate to fixed NEXT`);
}
assert.equal(isForwardCarriageRevolverStep(0, 1), true);
assert.equal(isForwardCarriageRevolverStep(4, 0), true, "WAIT wrap must retain the same rotation direction");
assert.equal(isForwardCarriageRevolverStep(0, 3), false, "non-contiguous pointer jumps must snap");
const slot1MotionStart = pose(1, 1, 0);
const slot1MotionEnd = pose(1, 1, 1);
assert.ok(slot1MotionStart.x > slot1MotionEnd.x && slot1MotionStart.y > slot1MotionEnd.y, "slot1 must travel counter-clockwise from upper-right to top");
assert.equal(getCarriageRevolverMotionProgress({ carriageId: "carriage-a", fromNextSlotIndex: 0, toNextSlotIndex: 1, startedAt: 100 }, 100), 0);
assert.equal(getCarriageRevolverMotionProgress({ carriageId: "carriage-a", fromNextSlotIndex: 0, toNextSlotIndex: 1, startedAt: 100 }, 100 + CARRIAGE_REVOLVER_MOTION_MS), 1);
assert.equal(CARRIAGE_REVOLVER_MOTION_MS, 360, "post-result mechanical advance must complete before CT resumes");
assert.equal(getCarriageRevolverResetDuration(null, 100), 100, "Enemy and terminal native actions keep the ordinary reset");
const playedDeckStep = { pointerBefore: 1, pointerAfter: 2, result: "played" as const };
const emptyDeckStep = { pointerBefore: 1, pointerAfter: 2, result: "empty" as const };
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "carriage_intent",
    previousPhase: "result",
    deckStep: playedDeckStep,
    displayedNextSlotIndex: 1,
  }),
  { displayedNextSlotIndex: 1, startMotion: false },
  "Carriage intent must hold the resolving Card at NEXT even after the Engine pointer advances",
);
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "carriage_result",
    previousPhase: "carriage_intent",
    deckStep: playedDeckStep,
    displayedNextSlotIndex: 1,
  }),
  { displayedNextSlotIndex: 1, startMotion: false },
  "Carriage result must retain the resolving Card without motion",
);
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "resetting",
    previousPhase: "carriage_result",
    deckStep: playedDeckStep,
    displayedNextSlotIndex: 1,
  }),
  { displayedNextSlotIndex: 2, startMotion: true },
  "Result completion must start one forward motion toward the authoritative pointer",
);
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "result",
    previousPhase: "intent",
    deckStep: emptyDeckStep,
    displayedNextSlotIndex: 2,
  }),
  { displayedNextSlotIndex: 1, startMotion: false },
  "A non-played Deck Step must hold pointerBefore through native result",
);
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "resetting",
    previousPhase: "result",
    deckStep: emptyDeckStep,
    displayedNextSlotIndex: 1,
  }),
  { displayedNextSlotIndex: 2, startMotion: true },
  "A non-played Deck Step must start motion only after native result",
);
for (const result of ["empty", "consumed", "wait", "missingCard", "missingDef"] as const) {
  assert.deepEqual(
    resolveCarriageRevolverPresentationGate({
      phase: "resetting",
      previousPhase: "result",
      deckStep: { pointerBefore: 2, pointerAfter: 3, result },
      displayedNextSlotIndex: 2,
    }),
    { displayedNextSlotIndex: 3, startMotion: true },
    `${result} must animate from its DECK_STEP boundary without a Card presentation`,
  );
}
assert.equal(getCarriageRevolverResetDuration(emptyDeckStep, 100), 360, "every correlated Deck Step owns the mechanical reset duration");
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "resetting",
    previousPhase: "result",
    deckStep: { pointerBefore: 4, pointerAfter: 0, result: "wait" },
    displayedNextSlotIndex: 4,
  }),
  { displayedNextSlotIndex: 0, startMotion: true },
  "WAIT wrap must start the same counter-clockwise post-result motion",
);
assert.deepEqual(
  resolveCarriageRevolverPresentationGate({
    phase: "resetting",
    previousPhase: "result",
    deckStep: { pointerBefore: 0, pointerAfter: 3, result: "missingCard" },
    displayedNextSlotIndex: 0,
  }),
  { displayedNextSlotIndex: 3, startMotion: false },
  "Unexpected multi-slot jumps must snap only after the result boundary",
);
assert.equal(CARRIAGE_REVOLVER_HUB_LABEL, "↺", "the center hub must expose direction instead of deck cycle");
assert.deepEqual(
  getCarriageRevolverDirectionGlyphVisual(220, false, 1),
  { fontSize: 17.6, alpha: 0.72, scale: 1 },
  "the standalone direction glyph must be large and visible at the three-slot HUD baseline",
);
assert.deepEqual(
  getCarriageRevolverDirectionGlyphVisual(220, true, 0.5),
  { fontSize: 17.6, alpha: 1, scale: 1.08 },
  "active motion must emphasize the glyph without rotating it",
);
assert.equal(getCarriageRevolverDirectionGlyphVisual(80, false, 1).fontSize, 15, "direction glyph size must retain its readable minimum");
assert.equal(getCarriageRevolverDirectionGlyphVisual(400, false, 1).fontSize, 19, "direction glyph size must stay inside the Revolver center");
const runSceneSource = readFileSync(new URL("../src/components/battle/RunSceneCanvas.tsx", import.meta.url), "utf8");
assert.equal(runSceneSource.includes("carriage.deckCycle + 1"), false, "the center hub must not render deckCycle");
assert.equal(runSceneSource.includes("hub.circle("), false, "the direction glyph must not have a hub circle");
assert.equal(runSceneSource.includes("drawCarriageDirectionIndicator"), false, "the redundant outer direction arc must stay removed");
assert.equal(runSceneSource.includes("gradientTop.circle("), false, "battlefield amber decoration must stay removed");
assert.equal(runSceneSource.includes("gradientBottom.circle("), false, "battlefield cyan decoration must stay removed");
assert.equal(runSceneSource.includes('container.on("pointerleave"'), true, "unit hover detail must close on pointer leave");
assert.equal(runSceneSource.includes('slot.on("pointerleave"'), true, "Card hover detail must close on pointer leave");
assert.equal(runSceneSource.includes("cardRoot.alpha = dead ? 0.52 : 1"), true, "dead ally status cards must use a readable gray-out state");
assert.deepEqual(
  resolveBattleTooltipPosition({ x: 100, y: 100 }, { width: 200, height: 120 }, { width: 800, height: 600 }),
  { x: 116, y: 116 },
  "battle tooltip should follow the pointer with a small offset",
);
assert.deepEqual(
  resolveBattleTooltipPosition({ x: 790, y: 590 }, { width: 200, height: 120 }, { width: 800, height: 600 }),
  { x: 574, y: 454 },
  "battle tooltip should flip left/up near the viewport edge",
);
assert.deepEqual(
  resolveBattleTooltipPosition({ x: 2, y: 2 }, { width: 900, height: 700 }, { width: 800, height: 600 }),
  { x: 12, y: 12 },
  "oversized battle tooltip placement should clamp to the safe viewport margin",
);

function createDeckStepBattleState() {
  const state = startNextWave(startRunFromLeader(createInitialState(), "wayfinder"));
  state.battleStatus = "running";
  state.gms[0]!.ct = 1;
  state.enemyUnits.forEach((enemy) => { enemy.ct = 0; });
  state.enemyUnits[0]!.hp = 9999;
  state.enemyUnits[0]!.maxHp = 9999;
  return state;
}

function resolveSingleDeckStep(state: ReturnType<typeof createDeckStepBattleState>) {
  const resolved = advanceCombat(state, 0);
  const nativeMarker = resolved.events.find(
    (event): event is Extract<(typeof resolved.events)[number], { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "gm",
  );
  const deckStep = resolved.events.find(
    (event): event is Extract<(typeof resolved.events)[number], { type: "DECK_STEP" }> => event.type === "DECK_STEP",
  );
  assert.ok(nativeMarker && deckStep);
  assert.equal(deckStep.encounterId, nativeMarker.encounterId);
  assert.equal(deckStep.activationBatchId, nativeMarker.activationBatchId);
  assert.equal(deckStep.activationId, nativeMarker.activationId);
  return { resolved, nativeMarker, deckStep };
}

const playedDeckResolution = resolveSingleDeckStep(createDeckStepBattleState());
const playedCarriageMarker = playedDeckResolution.resolved.events.find(
  (event) => event.type === "CARRIAGE_ACTION_RESOLVED",
);
assert.equal(playedDeckResolution.deckStep.result, "played");
assert.ok(playedCarriageMarker && playedCarriageMarker.activationId === playedDeckResolution.deckStep.activationId, "played DECK_STEP and Card presentation must share activation identity");

const consumedDeckState = createDeckStepBattleState();
const consumedCarriage = consumedDeckState.carriages[0]!;
consumedCarriage.deckSlots[0]!.consumedUntilCycle = consumedCarriage.deckCycle;
assert.equal(resolveSingleDeckStep(consumedDeckState).deckStep.result, "consumed");

const missingCardState = createDeckStepBattleState();
const missingCardCarriage = missingCardState.carriages[0]!;
missingCardState.inventory = [];
missingCardCarriage.slots[0] = "missing-card-instance";
missingCardCarriage.deckSlots[0]!.cardInstanceId = "missing-card-instance";
assert.equal(resolveSingleDeckStep(missingCardState).deckStep.result, "missingCard");

const missingDefState = createDeckStepBattleState();
const missingDefCarriage = missingDefState.carriages[0]!;
const missingDefCard = missingDefState.inventory.find((card) => card.id === missingDefCarriage.slots[0]);
assert.ok(missingDefCard);
missingDefCard.cardId = "missing-card-definition";
assert.equal(resolveSingleDeckStep(missingDefState).deckStep.result, "missingDef");

let emptyDeckState = startNextWave(startRunFromLeader(createInitialState(), "wayfinder"));
emptyDeckState.battleStatus = "running";
const emptyDeckGm = emptyDeckState.gms[0]!;
emptyDeckState.carriages[0] = createEmptyCarriage(emptyDeckGm.id, 0, emptyDeckState.carriages[0]!.weightCap);
emptyDeckGm.carriageIndex = 0;
emptyDeckState.enemyUnits[0]!.hp = 9999;
emptyDeckState.enemyUnits[0]!.maxHp = 9999;
const expectedEmptyCycle = [
  { pointerBefore: 0, pointerAfter: 1, result: "empty" },
  { pointerBefore: 1, pointerAfter: 2, result: "empty" },
  { pointerBefore: 2, pointerAfter: 3, result: "empty" },
  { pointerBefore: 3, pointerAfter: 4, result: "empty" },
  { pointerBefore: 4, pointerAfter: 0, result: "wait" },
] as const;
for (const expected of expectedEmptyCycle) {
  emptyDeckState.gms[0]!.ct = 1;
  emptyDeckState.enemyUnits.forEach((enemy) => { enemy.ct = 0; });
  const resolved = advanceCombat(emptyDeckState, 0);
  const nativeMarker = resolved.events.find(
    (event): event is Extract<(typeof resolved.events)[number], { type: "NATIVE_ACTION_RESOLVED" }> =>
      event.type === "NATIVE_ACTION_RESOLVED" && event.actorId === emptyDeckGm.id,
  );
  const deckStep = resolved.events.find(
    (event): event is Extract<(typeof resolved.events)[number], { type: "DECK_STEP" }> => event.type === "DECK_STEP",
  );
  assert.ok(nativeMarker && deckStep, "each non-terminal GM activation with an empty Carriage must emit its native marker and DECK_STEP");
  assert.deepEqual(
    { pointerBefore: deckStep.pointerBefore, pointerAfter: deckStep.pointerAfter, result: deckStep.result },
    expected,
    "an empty Carriage must advance through four empty chambers and WAIT",
  );
  assert.equal(deckStep.encounterId, nativeMarker.encounterId);
  assert.equal(deckStep.activationBatchId, nativeMarker.activationBatchId);
  assert.equal(deckStep.activationId, nativeMarker.activationId);
  const scan = collectUnscannedPresentationTurnLogs(resolved.events, 0, resolved.state.gms, resolved.state.enemyUnits, "en");
  const scannedNative = scan.entries.find((entry) => entry.nativeActionResolved?.activationId === nativeMarker.activationId);
  const scannedStep = scan.entries.find((entry) => entry.deckStep?.activationId === nativeMarker.activationId)?.deckStep;
  assert.ok(scannedNative && scannedStep, "presentation scan must retain both native and non-played Deck Step boundaries");
  assert.equal(scannedStep.activationBatchId, scannedNative.activationBatchId);
  assert.equal(collectUnscannedPresentationTurnLogs(resolved.events, scan.nextCursor, resolved.state.gms, resolved.state.enemyUnits, "en").entries.length, 0, "the presentation cursor must not replay an already-scanned Deck Step");
  emptyDeckState = resolved.state;
}
assert.equal(emptyDeckState.carriages[0]!.slotPointer, 0, "five empty/WAIT Deck Steps must complete one full Revolver cycle");
assert.equal(emptyDeckState.carriages[0]!.deckCycle, 1, "WAIT wrap must retain the Engine-owned cycle increment");

const hudPanelWidth = 660;
const allySlotGeometry = [1, 2, 3].map((slot) => getAllyStatusCardGeometry(hudPanelWidth, slot));
const expectedAllyWidth = (hudPanelWidth - BATTLE_STATUS_PANEL_PADDING * 2 - BATTLE_STATUS_CARD_GAP * (ALLY_STATUS_SLOT_COUNT - 1)) / ALLY_STATUS_SLOT_COUNT;
assert.ok(allySlotGeometry.every(({ cardWidth }) => cardWidth === expectedAllyWidth), "Ally cards must always use the three-slot baseline width");
assert.deepEqual(
  allySlotGeometry.map(({ x }) => x),
  [
    BATTLE_STATUS_PANEL_PADDING,
    BATTLE_STATUS_PANEL_PADDING + expectedAllyWidth + BATTLE_STATUS_CARD_GAP,
    BATTLE_STATUS_PANEL_PADDING + (expectedAllyWidth + BATTLE_STATUS_CARD_GAP) * 2,
  ],
  "Ally slots must retain fixed columns for one-, two-, and three-GM parties",
);

for (const enemyCount of [1, 2, 3, 4, 5]) {
  const geometries = Array.from({ length: enemyCount }, (_, index) => getEnemyStatusCardGeometry(hudPanelWidth, enemyCount, index));
  const right = geometries.at(-1)!.x + geometries.at(-1)!.cardWidth;
  assert.ok(right <= hudPanelWidth - BATTLE_STATUS_PANEL_PADDING + 0.001, `Enemy ${enemyCount}-card layout must stay inside its panel`);
  assert.ok(geometries.every(({ cardWidth }) => cardWidth >= MIN_ENEMY_STATUS_CARD_WIDTH), `Enemy ${enemyCount}-card width must retain the readable minimum`);
  for (let index = 1; index < geometries.length; index += 1) {
    assert.ok(geometries[index].x >= geometries[index - 1].x + geometries[index - 1].cardWidth + BATTLE_STATUS_CARD_GAP - 0.001, "Enemy cards must not overlap");
  }
}
assert.equal(getEnemyStatusCardGeometry(hudPanelWidth, 1, 0).cardWidth, getEnemyStatusCardGeometry(hudPanelWidth, 3, 0).cardWidth, "One Enemy must not expand beyond the three-unit baseline");
assert.equal(getEnemyStatusCardGeometry(hudPanelWidth, 2, 0).cardWidth, getEnemyStatusCardGeometry(hudPanelWidth, 3, 0).cardWidth, "Two Enemies must not expand beyond the three-unit baseline");
assert.ok(getEnemyStatusCardGeometry(hudPanelWidth, 4, 0).cardWidth < getEnemyStatusCardGeometry(hudPanelWidth, 3, 0).cardWidth, "Four Enemies must use responsive compact cards");
assert.ok(getEnemyStatusCardGeometry(hudPanelWidth, 5, 0).cardWidth <= getEnemyStatusCardGeometry(hudPanelWidth, 4, 0).cardWidth, "Five Enemies must remain responsive without overlap");

const presentation = {
  targetIds: ["enemy-a", "enemy-b", "enemy-c"],
  carriageFollowUp: { targetIds: ["gm-a", "gm-b"] },
};
assert.deepEqual(resolveBattleHighlightedUnitIds("intent", presentation, "predicted"), ["enemy-a", "enemy-b", "enemy-c"]);
assert.deepEqual(resolveBattleHighlightedUnitIds("result", presentation, "predicted"), ["enemy-a", "enemy-b", "enemy-c"]);
assert.deepEqual(resolveBattleHighlightedUnitIds("carriage_intent", presentation, "predicted"), ["gm-a", "gm-b"]);
assert.deepEqual(resolveBattleHighlightedUnitIds("carriage_result", presentation, "predicted"), ["gm-a", "gm-b"]);
assert.deepEqual(resolveBattleHighlightedUnitIds("ct", presentation, "predicted"), ["predicted"]);

const loadState = createInitialState();
loadState.phase = "expedition";
const tobo = createGmUnitFromBase("physical_scout_tobo", 1);
const loadCarriage = createEmptyCarriage(tobo.id, 0, 9);
loadState.gms = [tobo];
loadState.carriages = [loadCarriage];
const rank2 = addCardToInventory(loadState, "warrior_rank2");
const rank3 = addCardToInventory(loadState, "warrior_rank3");
const incoming = addCardToInventory(loadState, "warrior_rank2");
loadCarriage.slots[0] = rank2.id;
loadCarriage.slots[1] = rank3.id;
assert.deepEqual(
  getCarriageLoadBreakdown(loadState, tobo, loadCarriage),
  { gmWeight: 3, cardWeight: 5, used: 8, cap: 9 },
  "Battle and Expedition CAP display must include GM and Card weight",
);
tobo.qualityLevel = 1;
assert.equal(getCarriageLoadBreakdown(loadState, tobo, loadCarriage).used, 9, "Quality weight must update displayed load");
tobo.qualityLevel = 0;
const rejected = applyMove(
  loadState,
  { type: "inventory", cardId: incoming.id },
  { type: "carriage", gmIndex: 0, slotIndex: 2 },
);
assert.equal(rejected.state, loadState, "CAP-invalid equipment must be rejected without mutating state");
assert.ok(rejected.events.some((event) => event.type === "MANAGE_REJECTED" && event.reason.includes("CAP exceeded (10/9)")));

console.log("battle UI information smoke: ok (fixed Ally slots, responsive Enemy cards, post-result revolver timing/hub/wrap, shared stages, consumed/WAIT, AoE targets, and authoritative CAP load)");
