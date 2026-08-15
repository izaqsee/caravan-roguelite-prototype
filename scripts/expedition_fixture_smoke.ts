import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CARD_DEFS } from "../src/engine/content/cards";
import { getCarriageLoadBreakdown } from "../src/engine/weight";
import {
  createExpeditionCombatFixture,
  getExpeditionBenchmarkBand,
} from "../src/expedition/playtestFixtures";
import { getExpeditionEnemyStage } from "../src/expedition/enemyStaging";

assert.equal(getExpeditionBenchmarkBand(1), "EARLY");
assert.equal(getExpeditionBenchmarkBand(3), "DEVELOPING");
assert.equal(getExpeditionBenchmarkBand(5), "MID");
assert.equal(getExpeditionBenchmarkBand(7), "LATE");
assert.equal(getExpeditionBenchmarkBand(9), "COMPLETE");
assert.equal(getExpeditionBenchmarkBand(10), "COMPLETE");

for (let mapIndex = 1; mapIndex <= 10; mapIndex += 1) {
  for (const kind of ["normal", "boss"] as const) {
    const first = createExpeditionCombatFixture(mapIndex, kind);
    const second = createExpeditionCombatFixture(mapIndex, kind);
    assert.deepEqual(first.summary, second.summary, `Map ${mapIndex} ${kind} summary must be deterministic`);
    assert.deepEqual(first.state.enemyUnits, second.state.enemyUnits, `Map ${mapIndex} ${kind} enemies must be deterministic`);
    assert.equal(first.state.gms.length, 3);
    assert.ok(first.state.reserveGms.every((gm) => gm.participating === false && gm.slot === 0 && gm.carriageIndex === -1));
    assert.equal(first.state.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax), true);

    first.state.gms.forEach((gm, index) => {
      const carriage = first.state.carriages[index]!;
      assert.equal(carriage.ownerGmId, gm.id);
      assert.equal(carriage.slotPointer, 0);
      assert.equal(carriage.deckCycle, 0);
      const load = getCarriageLoadBreakdown(first.state, gm, carriage);
      assert.ok(load.used <= load.cap, `${gm.name} fixture must fit CAP (${load.used}/${load.cap})`);
      carriage.slots.forEach((instanceId) => {
        if (!instanceId) return;
        const instance = first.state.inventory.find((card) => card.id === instanceId);
        assert.ok(instance, `Missing Card instance ${instanceId}`);
        assert.ok(CARD_DEFS[instance!.cardId], `Missing Card definition ${instance!.cardId}`);
      });
    });

    if (kind === "boss") {
      assert.deepEqual(first.summary.enemyArchetypes, getExpeditionEnemyStage(mapIndex).boss.composition);
    } else {
      assert.ok(first.summary.enemyArchetypes.every((id) => getExpeditionEnemyStage(mapIndex).normal.archetypes.includes(id as never)));
    }
  }
}

const complete = createExpeditionCombatFixture(10, "boss");
assert.equal(complete.state.gms.every((gm) => gm.qualityLevel === 3), true);
assert.equal(complete.state.reserveGms.length, 1);
assert.equal(complete.state.reserveGms[0]!.qualityLevel, 2);

const startSource = readFileSync("src/app/start/page.tsx", "utf8");
assert.equal(startSource.includes("expedition-fixtures"), false, "Production Start must not expose the DEV fixture route");

console.log("expedition combat fixture smoke: ok");
