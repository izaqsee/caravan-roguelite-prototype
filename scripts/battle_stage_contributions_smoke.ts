import assert from "node:assert/strict";

import { getEffectiveGmAtk, getEffectiveGmSpd } from "../src/engine/combat";
import {
  applyStageContribution,
  captureStageContributionBoundary,
  clearStageContributions,
  createEmptyStageContributions,
  decrementStageContributions,
} from "../src/engine/stages";
import type { StageContributionLedger, StageStat } from "../src/engine/types";

type TestStageUnit = {
  stages: Record<StageStat, number>;
  stageTimers: Record<StageStat, number>;
  stageContributions: StageContributionLedger;
};

function unit(): TestStageUnit {
  return {
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    stageContributions: createEmptyStageContributions(),
  };
}

function apply(
  target: TestStageUnit,
  stat: StageStat,
  delta: number,
  duration: number,
  sourceId: string,
) {
  return applyStageContribution(target, stat, delta, duration, { sourceKind: "gm", sourceId });
}

function completeActivation(target: TestStageUnit): void {
  const boundary = captureStageContributionBoundary(target);
  decrementStageContributions(target, boundary);
}

const dancerMight = unit();
apply(dancerMight, "atk", 1, 1, "dancer-card");
const toboBoundary = captureStageContributionBoundary(dancerMight);
apply(dancerMight, "atk", 1, 3, "Might");
assert.equal(dancerMight.stages.atk, 2, "Dancer + Might should stack to ATK +2");
assert.equal(getEffectiveGmAtk({ atk: 20, stages: dancerMight.stages }), 30, "effective ATK must use the +2 multiplier");
decrementStageContributions(dancerMight, toboBoundary);
assert.equal(dancerMight.stages.atk, 1, "only the short Dancer contribution should expire");
assert.equal(dancerMight.stageTimers.atk, 3, "Might keeps its full duration when applied in this Activation");
assert.deepEqual(dancerMight.stageContributions.atk.map((entry) => entry.sourceId), ["Might"]);
completeActivation(dancerMight);
assert.equal(dancerMight.stageTimers.atk, 2);
completeActivation(dancerMight);
assert.equal(dancerMight.stageTimers.atk, 1);
completeActivation(dancerMight);
assert.equal(dancerMight.stages.atk, 0, "Might expires independently after its own duration");

const dancerHaste = unit();
apply(dancerHaste, "spd", 1, 1, "dancer-card");
const spdBoundary = captureStageContributionBoundary(dancerHaste);
apply(dancerHaste, "spd", 1, 3, "Haste");
decrementStageContributions(dancerHaste, spdBoundary);
assert.equal(dancerHaste.stages.spd, 1);
assert.equal(getEffectiveGmSpd({ spd: 1, stages: dancerHaste.stages }), 1.25, "CT speed reads the remaining effective SPD Stage");

const knightAegis = unit();
apply(knightAegis, "def", 1, 1, "knight-card");
const defBoundary = captureStageContributionBoundary(knightAegis);
apply(knightAegis, "def", 1, 3, "Aegis");
decrementStageContributions(knightAegis, defBoundary);
assert.equal(knightAegis.stages.def, 1);
assert.deepEqual(knightAegis.stageContributions.def.map((entry) => entry.sourceId), ["Aegis"]);

const opposed = unit();
apply(opposed, "atk", 1, 3, "Might");
apply(opposed, "atk", -1, 1, "Enfeeble");
assert.equal(opposed.stages.atk, 0, "opposite contributions visually cancel without being deleted");
assert.equal(opposed.stageContributions.atk.length, 2);
completeActivation(opposed);
assert.equal(opposed.stages.atk, 1, "Might reappears after only Enfeeble expires");
assert.equal(opposed.stageTimers.atk, 2);
completeActivation(opposed);
completeActivation(opposed);
assert.equal(opposed.stages.atk, 0);

const freshOneTurn = unit();
const applicationBoundary = captureStageContributionBoundary(freshOneTurn);
apply(freshOneTurn, "def", 1, 1, "Knight R1");
decrementStageContributions(freshOneTurn, applicationBoundary);
assert.equal(freshOneTurn.stageTimers.def, 1, "application Activation is duration zero");
completeActivation(freshOneTurn);
assert.equal(freshOneTurn.stages.def, 0, "the subsequent Activation consumes the 1T effect");

const existingOneTurn = unit();
apply(existingOneTurn, "def", 1, 1, "existing");
completeActivation(existingOneTurn);
assert.equal(existingOneTurn.stages.def, 0, "an effect present at Activation start decays normally");

const capped = unit();
apply(capped, "atk", 3, 3, "cap-source");
assert.equal(apply(capped, "atk", 1, 3, "cap-noop"), null, "same-sign applications at cap remain no-ops");
assert.equal(capped.stageContributions.atk.length, 1);

clearStageContributions(capped);
assert.deepEqual(capped.stages, { atk: 0, def: 0, spd: 0 });
assert.deepEqual(capped.stageTimers, { atk: 0, def: 0, spd: 0 });
assert.deepEqual(capped.stageContributions, createEmptyStageContributions(), "revive/reset clears the contribution ledger");

console.log("battle stage smoke: ok (independent ATK/DEF/SPD durations, cancellation, activation-zero, cap, reset)");
