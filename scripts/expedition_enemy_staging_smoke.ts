import assert from "node:assert/strict";
import {
  CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
  CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
  generateEnemiesForWave,
} from "../src/engine/content/enemies";
import {
  EXPEDITION_ENEMY_STAGES,
  generateExpeditionBoss,
  generateExpeditionNormalEncounter,
  getExpeditionEnemyStage,
  getExpeditionNormalEnemyCount,
  getExpeditionNormalTotalHp,
} from "../src/expedition/enemyStaging";

const expectedBossCompositions = [
  ["tank", "striker"],
  ["tank", "striker", "scout"],
  ["tank", "striker", "healer"],
  ["tank", "striker", "caster"],
  ["tank", "striker", "buffer"],
  ["tank", "striker", "debuffer"],
  ["striker", "caster", "healer"],
  ["tank", "striker", "caster"],
  ["tank", "buffer", "caster", "healer"],
  ["tank", "striker", "caster", "healer"],
] as const;

const expectedNormalMultipliers = [
  [0.85, 0.92, 0.98],
  [1, 0.98, 1],
  [1.12, 1.03, 1.01],
  [1.24, 1.08, 1.02],
  [1.34, 1.12, 1.03],
  [1.44, 1.16, 1.04],
  [1.55, 1.2, 1.05],
  [1.66, 1.24, 1.06],
  [1.78, 1.29, 1.07],
  [1.9, 1.34, 1.08],
] as const;

const expectedBossMultipliers = [
  [0.8, 0.9, 0.95],
  [0.98, 0.98, 1],
  [1.15, 1.05, 1.01],
  [1.3, 1.1, 1.02],
  [1.42, 1.15, 1.03],
  [1.54, 1.2, 1.04],
  [1.68, 1.25, 1.05],
  [1.82, 1.3, 1.06],
  [1.98, 1.36, 1.08],
  [2.15, 1.42, 1.1],
] as const;

const expectedBossHp = [150, 270, 317, 336, 403, 418, 390, 505, 713, 822] as const;

const summaries = EXPEDITION_ENEMY_STAGES.map((stage) => {
  assert.deepEqual(stage.boss.composition, expectedBossCompositions[stage.mapIndex - 1]);
  assert.deepEqual(
    [stage.normal.offenseMul, stage.normal.defenseMul, stage.normal.spdMul],
    expectedNormalMultipliers[stage.mapIndex - 1],
  );
  assert.deepEqual(
    [stage.boss.offenseMul, stage.boss.defenseMul, stage.boss.spdMul],
    expectedBossMultipliers[stage.mapIndex - 1],
  );
  const boss = generateExpeditionBoss({ mapIndex: stage.mapIndex, syntheticWave: stage.mapIndex * 10 });
  assert.deepEqual(boss.archetypes, expectedBossCompositions[stage.mapIndex - 1]);
  assert.equal(boss.totalHp, boss.enemyUnits.reduce((sum, enemy) => sum + enemy.maxHp, 0));
  assert.equal(boss.enemyUnits.length, stage.mapIndex === 1 ? 2 : stage.mapIndex >= 9 ? 4 : 3);
  assert.equal(boss.totalHp, expectedBossHp[stage.mapIndex - 1], "Escalation v1.1 must not change Boss HP");
  return {
    map: stage.mapIndex,
    normalOffense: stage.normal.offenseMul,
    normalDefense: stage.normal.defenseMul,
    normalSpd: stage.normal.spdMul,
    bossOffense: stage.boss.offenseMul,
    bossDefense: stage.boss.defenseMul,
    bossSpd: stage.boss.spdMul,
    count: boss.enemyUnits.length,
    composition: boss.archetypes.join("/"),
    totalHp: boss.totalHp,
    maxAtk: Math.max(...boss.enemyUnits.map((enemy) => enemy.atk)),
    maxInt: Math.max(...boss.enemyUnits.map((enemy) => enemy.int)),
    maxDef: Math.max(...boss.enemyUnits.map((enemy) => enemy.def)),
    maxSpd: Math.max(...boss.enemyUnits.map((enemy) => enemy.spd)),
  };
});

for (let index = 1; index < EXPEDITION_ENEMY_STAGES.length; index += 1) {
  const previous = EXPEDITION_ENEMY_STAGES[index - 1]!;
  const current = EXPEDITION_ENEMY_STAGES[index]!;
  assert.ok(current.normal.offenseMul > previous.normal.offenseMul, `Map ${current.mapIndex} Normal offense must exceed the prior Map`);
  assert.ok(current.normal.defenseMul > previous.normal.defenseMul, `Map ${current.mapIndex} Normal defense must exceed the prior Map`);
  assert.ok(current.normal.spdMul > previous.normal.spdMul, `Map ${current.mapIndex} Normal SPD must exceed the prior Map`);
  assert.ok(current.boss.offenseMul > previous.boss.offenseMul, `Map ${current.mapIndex} Boss offense must exceed the prior Map`);
  assert.ok(current.boss.defenseMul > previous.boss.defenseMul, `Map ${current.mapIndex} Boss defense must exceed the prior Map`);
  assert.ok(current.boss.spdMul > previous.boss.spdMul, `Map ${current.mapIndex} Boss SPD must exceed the prior Map`);
}

assert.equal(expectedBossCompositions[2].includes("healer"), true);
assert.equal(expectedBossCompositions[3].includes("caster"), true);
assert.equal(expectedBossCompositions[4].includes("buffer"), true);
assert.equal(expectedBossCompositions[5].includes("debuffer"), true);
assert.equal(generateExpeditionBoss({ mapIndex: 1, syntheticWave: 10 }).enemyUnits.some((enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID), false);
assert.ok(summaries[9]!.totalHp > summaries[4]!.totalHp && summaries[4]!.totalHp > summaries[0]!.totalHp);
assert.ok(getExpeditionEnemyStage(10).boss.offenseMul > getExpeditionEnemyStage(5).boss.offenseMul);
assert.ok(getExpeditionEnemyStage(5).boss.offenseMul > getExpeditionEnemyStage(1).boss.offenseMul);

assert.deepEqual(getExpeditionEnemyStage(1).normal.archetypes, ["tank", "striker", "scout"]);
assert.deepEqual(getExpeditionEnemyStage(2).normal.archetypes, ["tank", "striker", "scout"]);
assert.equal(getExpeditionEnemyStage(3).normal.archetypes.includes("healer"), true);
assert.equal(getExpeditionEnemyStage(4).normal.archetypes.includes("caster"), true);
assert.equal(getExpeditionEnemyStage(5).normal.archetypes.includes("buffer"), true);
assert.equal(getExpeditionEnemyStage(6).normal.archetypes.includes("debuffer"), true);

const enemyCountCases = [
  [1, 1, 1],
  [1, 2, 2],
  [1, 3, 2],
  [1, 4, 3],
  [1, 5, 3],
  [2, 1, 1],
  [4, 5, 3],
  [5, 1, 3],
  [5, 5, 3],
  [10, 1, 3],
  [10, 5, 3],
] as const;

for (const [mapIndex, danger, expected] of enemyCountCases) {
  assert.equal(getExpeditionNormalEnemyCount(mapIndex, danger), expected, `Map ${mapIndex} Danger ${danger}`);
  const generated = generateExpeditionNormalEncounter({
    mapIndex,
    destinationDepth: 5,
    danger,
    seed: 99_000 + mapIndex * 10 + danger,
    syntheticWave: mapIndex * 10,
  });
  assert.equal(generated.enemyUnits.length, expected, `Map ${mapIndex} Danger ${danger} enemyUnits`);
  assert.equal(generated.archetypes.length, expected, `Map ${mapIndex} Danger ${danger} archetypes`);
}

assert.equal(getExpeditionNormalEnemyCount(0, 0), 1, "low inputs normalize to Map 1 / Danger 1");
assert.equal(getExpeditionNormalEnemyCount(1, 99), 3, "high Danger clamps to 5");
assert.equal(getExpeditionNormalEnemyCount(Number.NaN, Number.NaN), 1, "NaN inputs normalize safely");
assert.equal(getExpeditionNormalEnemyCount(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY), 1, "non-finite inputs normalize safely");

for (const danger of [1, 2, 3, 4, 5]) {
  const budgetOptions = { mapIndex: 1, destinationDepth: 5, danger, seed: 741_000 + danger, syntheticWave: 10, waveBudgetMultiplier: 1.25 };
  const generated = generateExpeditionNormalEncounter(budgetOptions);
  const expectedTotalHp = getExpeditionNormalTotalHp(
    budgetOptions.mapIndex,
    budgetOptions.destinationDepth,
    budgetOptions.danger,
    budgetOptions.waveBudgetMultiplier,
  );
  assert.equal(generated.totalHp, expectedTotalHp, `Danger ${danger} keeps the existing total HP formula`);
  assert.equal(generated.totalHp, generated.enemyUnits.reduce((sum, enemy) => sum + enemy.maxHp, 0), `Danger ${danger} allocation preserves total HP`);
}
assert.equal(getExpeditionNormalTotalHp(1, 5, 1), 105, "one-enemy Encounter keeps the existing HP budget");
assert.equal(getExpeditionNormalTotalHp(1, 5, 2), 115, "two-enemy Encounter keeps the existing HP budget");
assert.equal(getExpeditionNormalTotalHp(1, 5, 4), 135, "three-enemy Encounter keeps the existing HP budget");

for (const [mapIndex, danger] of [[1, 1], [1, 2], [1, 4], [6, 3], [10, 5]] as const) {
  const options = { mapIndex, destinationDepth: 5, danger, seed: 123_456, syntheticWave: mapIndex * 10 };
  const first = generateExpeditionNormalEncounter(options);
  const second = generateExpeditionNormalEncounter(options);
  assert.deepEqual(first, second, `Map ${mapIndex} Danger ${danger} normal generation must be deterministic`);
  assert.ok(first.archetypes.every((archetype) => getExpeditionEnemyStage(mapIndex).normal.archetypes.includes(archetype)));
}
assert.equal(generateExpeditionNormalEncounter({ mapIndex: 1, destinationDepth: 5, danger: 3, seed: 1, syntheticWave: 1 }).archetypes.some((id) => ["caster", "healer", "buffer", "debuffer"].includes(id)), false);

const campaignW10 = generateEnemiesForWave(10, { runMode: "campaign", battleTier: "elite", isBossWave: false });
assert.equal(campaignW10.some((enemy) => enemy.enemyId === CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID), true);
const campaignW20 = generateEnemiesForWave(20, { runMode: "campaign", battleTier: "boss", isBossWave: true });
assert.equal(campaignW20.some((enemy) => enemy.enemyId === CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID), true);

console.table(summaries);
console.log("expedition enemy staging smoke: ok");
