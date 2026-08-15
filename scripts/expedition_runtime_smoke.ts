import assert from "node:assert/strict";

import {
  isSameDeckSource,
  planSelectedCarriageUnequip,
  selectOrMoveToCarriageSlot,
  toggleDeckSource,
} from "../src/components/expedition/expeditionDeckSelection";
import {
  buildExpeditionMapInteractionState,
  buildExpeditionNodeDisplayIds,
  shouldShowExpeditionFoodEmpty,
} from "../src/components/expedition/expeditionMapView";
import {
  campaignNormalTotalBudgetForWave,
  generateEnemiesForWave,
  getEncounterBudget,
} from "../src/engine/content/enemies";
import { generateExpeditionBoss } from "../src/expedition/enemyStaging";
import { LEADER_DEFS } from "../src/engine/content/leaders";
import {
  addCardToInventory,
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  startRunFromLeader,
} from "../src/engine/init";
import { step } from "../src/engine/step";
import type { EngineEvent, EngineState } from "../src/engine/types";
import {
  crossesRestBoundary,
  deriveExpeditionSeed,
  generatePlayableExpeditionMap,
  getEdgeDestination,
  getExpeditionTraversalEncounterChance,
  getPlayableAdjacentEdges,
  type PlayableExpeditionMap,
} from "../src/expedition/mapContent";
import { createExpeditionRandom, generateExpeditionMap } from "../src/expedition/mapGenerator";
import {
  completeExpeditionBattleVictory,
  startExpeditionRun,
  travelExpedition,
} from "../src/expedition/runtime";
import { getExpeditionTravelCostPreview } from "../src/expedition/travelCost";
import {
  DANGER_RANGE_BY_DESTINATION_DEPTH,
  ENCOUNTER_CHANCE_BY_DANGER,
  EXPEDITION_BOSS_BASE_WAVE,
  EXPEDITION_CAP_CLEAR_AMOUNT,
  EXPEDITION_CAP_CLEAR_INTERVAL,
  FOOD_PRICE_PER_UNIT,
  FOOD_SHORTAGE_HP_RATIO_PER_UNIT,
  START_FOOD,
  TEMP_BOSS_CLEAR_GOLD_BASE,
  TEMP_BOSS_CLEAR_GOLD_PER_MAP,
  TEMP_NORMAL_ENCOUNTER_GOLD_BASE,
  TEMP_NORMAL_ENCOUNTER_GOLD_PER_MAP,
  getExpeditionBossClearGold,
  getExpeditionNormalEncounterGold,
} from "../src/expedition/tuning";

function createRun(seed: number, leaderId: "wayfinder" | "quartermaster" | "coin_savant" = "wayfinder"): EngineState {
  const base = startRunFromLeader(createInitialState(), leaderId, { runMode: "expedition" });
  return startExpeditionRun(base, seed);
}

function resolveEncounterVictory(state: EngineState): EngineState {
  if (state.phase !== "run") return state;
  const resolved = {
    ...state,
    phase: "expedition" as const,
    battleStatus: "ended" as const,
    enemyUnits: [],
  };
  const completed = completeExpeditionBattleVictory(resolved).state;
  return completed.expedition?.pendingVictoryResult?.kind === "normal"
    ? step(completed, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" }).state
    : completed;
}

function findPath(state: EngineState, targetNodeId: string): string[] {
  const expedition = state.expedition!;
  const queue = [expedition.currentNodeId];
  const previous = new Map<string, { nodeId: string; edgeId: string }>();
  const seen = new Set(queue);
  for (let index = 0; index < queue.length; index += 1) {
    const nodeId = queue[index];
    if (nodeId === targetNodeId) break;
    for (const edge of getPlayableAdjacentEdges(expedition.map, nodeId)) {
      const destination = getEdgeDestination(edge, nodeId);
      if (!destination || seen.has(destination)) continue;
      seen.add(destination);
      previous.set(destination, { nodeId, edgeId: edge.id });
      queue.push(destination);
    }
  }
  const edgeIds: string[] = [];
  let cursor = targetNodeId;
  while (cursor !== expedition.currentNodeId) {
    const row = previous.get(cursor);
    assert.ok(row, `No path to ${targetNodeId}`);
    edgeIds.push(row.edgeId);
    cursor = row.nodeId;
  }
  return edgeIds.reverse();
}

function moveToNode(state: EngineState, targetNodeId: string): EngineState {
  let current = state;
  current.expedition!.food = 999;
  for (const edgeId of findPath(current, targetNodeId)) {
    current = resolveEncounterVictory(travelExpedition(current, edgeId).state);
  }
  assert.equal(current.expedition?.currentNodeId, targetNodeId);
  return current;
}

const displayFixture: PlayableExpeditionMap = {
  seed: 1,
  baseSeed: 1,
  nodes: [
    { id: "d5-n0", depth: 5, mapDepth: 5, kind: "normal", serviceKind: "upgrade", foodStockMax: 2 },
    { id: "d6-n0", depth: 6, mapDepth: 6, kind: "normal", serviceKind: "cardShop", foodStockMax: 2 },
    { id: "d6-n1", depth: 6, mapDepth: 6, kind: "normal", serviceKind: "cardShop", foodStockMax: 2 },
    { id: "d6-n2", depth: 6, mapDepth: 6, kind: "normal", serviceKind: "upgrade", foodStockMax: 2 },
    { id: "rest-d6-d7", depth: 7, mapDepth: 6.5, kind: "rest", serviceKind: "rest", boundary: [6, 7], foodStockMax: 2 },
  ],
  edges: [
    { id: "active-a", from: "d5-n0", to: "d6-n0", distance: 1, danger: 2 },
    { id: "active-b", from: "d5-n0", to: "d6-n1", distance: 2, danger: 3 },
    { id: "inactive", from: "d6-n2", to: "rest-d6-d7", distance: 3, danger: 4 },
  ],
};
const displayIds = buildExpeditionNodeDisplayIds(displayFixture);
assert.deepEqual(
  [displayIds.get("d6-n0"), displayIds.get("d6-n1"), displayIds.get("d6-n2")],
  ["D6-A", "D6-B", "D6-C"],
);
assert.equal(displayIds.get("rest-d6-d7"), "R6-7");
assert.deepEqual([...buildExpeditionNodeDisplayIds(displayFixture)], [...displayIds], "display IDs must be stable for the same Map order");
const hoveredInteraction = buildExpeditionMapInteractionState(displayFixture, "d5-n0", "d6-n1");
assert.deepEqual([...hoveredInteraction.reachableNodeIds], ["d6-n0", "d6-n1"]);
assert.deepEqual([...hoveredInteraction.activeEdgeIds], ["active-a", "active-b"]);
assert.equal(hoveredInteraction.hoveredNodeId, "d6-n1");
assert.equal(hoveredInteraction.hoveredEdgeId, "active-b");
assert.equal(shouldShowExpeditionFoodEmpty(undefined, undefined), false);
assert.equal(shouldShowExpeditionFoodEmpty({ kind: "normal" }, { visited: false, foodRemaining: 0 }), false);
assert.equal(shouldShowExpeditionFoodEmpty({ kind: "normal" }, { visited: true, foodRemaining: 1 }), false);
assert.equal(shouldShowExpeditionFoodEmpty({ kind: "normal" }, { visited: true, foodRemaining: 0 }), true);
assert.equal(shouldShowExpeditionFoodEmpty({ kind: "rest" }, { visited: true, foodRemaining: 0 }), true);
assert.equal(shouldShowExpeditionFoodEmpty({ kind: "start" }, { visited: true, foodRemaining: 0 }), false);

const inventorySource = { type: "inventory" as const, cardId: "card-purchased" };
const carriageSource = { type: "carriage" as const, gmIndex: 0, slotIndex: 0 };
assert.deepEqual(toggleDeckSource(null, inventorySource), inventorySource);
assert.equal(toggleDeckSource(inventorySource, inventorySource), null, "clicking the selected source must cancel without a move");
const selectedCarriage = selectOrMoveToCarriageSlot(null, carriageSource, true);
assert.deepEqual(selectedCarriage.nextSelection, carriageSource);
assert.equal(selectedCarriage.move, null);
const cancelledCarriage = selectOrMoveToCarriageSlot(carriageSource, carriageSource, true);
assert.equal(cancelledCarriage.nextSelection, null);
assert.equal(cancelledCarriage.move, null);
const plannedEquip = selectOrMoveToCarriageSlot(inventorySource, { type: "carriage", gmIndex: 0, slotIndex: 2 }, false);
assert.equal(plannedEquip.nextSelection, null, "planned equip must clear UI selection");
assert.deepEqual(plannedEquip.move, { from: inventorySource, to: { type: "carriage", gmIndex: 0, slotIndex: 2 } });
const plannedSwap = selectOrMoveToCarriageSlot(carriageSource, { type: "carriage", gmIndex: 1, slotIndex: 1 }, true);
assert.equal(plannedSwap.nextSelection, null, "planned swap must clear UI selection");
assert.deepEqual(planSelectedCarriageUnequip(carriageSource).move, { from: carriageSource, to: { type: "inventory" } });
assert.equal(isSameDeckSource(carriageSource, { ...carriageSource }), true);

for (let seed = 0; seed < 250; seed += 1) {
  const first = generatePlayableExpeditionMap(seed);
  const second = generatePlayableExpeditionMap(seed);
  assert.deepEqual(first, second, `seed ${seed} must reproduce content and edges`);
  const base = generateExpeditionMap(deriveExpeditionSeed(seed, "topology")).map;
  const playableBaseNodes = first.nodes
    .filter((node) => node.kind !== "rest")
    .map(({ id, depth, kind }) => ({ id, depth, kind }));
  const restIds = new Set(first.nodes.filter((node) => node.kind === "rest").map((node) => node.id));
  const baseNodesById = new Map(base.nodes.map((node) => [node.id, node]));
  const expectedPlayableBaseEdges = base.edges.filter((edge) => {
    const fromDepth = baseNodesById.get(edge.from)!.depth;
    const toDepth = baseNodesById.get(edge.to)!.depth;
    return !crossesRestBoundary(fromDepth, toDepth);
  });
  const playableBaseEdges = first.edges
    .filter((edge) => !restIds.has(edge.from) && !restIds.has(edge.to))
    .map(({ id, from, to }) => ({ id, from, to }));
  assert.deepEqual(playableBaseNodes, base.nodes, `seed ${seed} must preserve base topology Nodes`);
  assert.deepEqual(
    playableBaseEdges,
    expectedPlayableBaseEdges,
    `seed ${seed} must only remove Rest-boundary Edges while converting base topology`,
  );
  for (const [lowerDepth, upperDepth] of [[3, 4], [8, 9]] as const) {
    const baseBoundaryEdges = base.edges.filter((edge) => {
      const fromDepth = baseNodesById.get(edge.from)!.depth;
      const toDepth = baseNodesById.get(edge.to)!.depth;
      return (fromDepth === lowerDepth && toDepth === upperDepth)
        || (fromDepth === upperDepth && toDepth === lowerDepth);
    });
    assert.ok(baseBoundaryEdges.length > 0, `seed ${seed} base topology must retain D${lowerDepth}-D${upperDepth} Edges`);
  }
  const playableNodesById = new Map(first.nodes.map((node) => [node.id, node]));
  const directRestBoundaryEdges = first.edges.filter((edge) => {
    const fromNode = playableNodesById.get(edge.from)!;
    const toNode = playableNodesById.get(edge.to)!;
    return fromNode.kind !== "rest" && toNode.kind !== "rest" && crossesRestBoundary(fromNode.depth, toNode.depth);
  });
  assert.equal(directRestBoundaryEdges.length, 0, `seed ${seed} playable Map must not retain direct Rest-boundary Edges`);
  assert.ok(base.nodes.length <= 29, `seed ${seed} base topology must retain the 29 Node cap`);
  assert.equal(first.nodes.length, base.nodes.length + 2, `seed ${seed} playable Map must add exactly two Rest Nodes`);
  const normal = first.nodes.filter((node) => node.kind === "normal");
  assert.ok(normal.every((node) => node.serviceKind !== null));
  for (const [minimumDepth, maximumDepth] of [[1, 3], [4, 6], [7, 9]] as const) {
    const band = normal.filter((node) => node.depth >= minimumDepth && node.depth <= maximumDepth);
    const counts = ["companion", "cardShop", "upgrade"].map(
      (serviceKind) => band.filter((node) => node.serviceKind === serviceKind).length,
    );
    assert.ok(counts.every((count) => count >= 1), `seed ${seed} band D${minimumDepth}-D${maximumDepth} must contain all services`);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `seed ${seed} band D${minimumDepth}-D${maximumDepth} must be balanced`);
  }
  const rests = first.nodes.filter((node) => node.kind === "rest");
  assert.equal(rests.length, 2);
  assert.deepEqual(rests.map((node) => node.id), ["rest-d3-d4", "rest-d8-d9"]);
  for (const rest of rests) {
    const [lowerDepth, upperDepth] = rest.boundary;
    assert.equal(rest.depth, upperDepth);
    assert.equal(rest.mapDepth, (lowerDepth + upperDepth) / 2);
    const expectedNeighbors = first.nodes
      .filter((node) => node.kind !== "rest" && (node.depth === lowerDepth || node.depth === upperDepth))
      .map((node) => node.id)
      .sort();
    const actualNeighbors = getPlayableAdjacentEdges(first, rest.id)
      .map((edge) => getEdgeDestination(edge, rest.id)!)
      .sort();
    assert.deepEqual(actualNeighbors, expectedNeighbors, `seed ${seed} ${rest.id} must connect every boundary Node`);
    const [dangerMinimum, dangerMaximum] = DANGER_RANGE_BY_DESTINATION_DEPTH[upperDepth]!;
    assert.ok(getPlayableAdjacentEdges(first, rest.id).every(
      (edge) => edge.danger >= dangerMinimum && edge.danger <= dangerMaximum,
    ), `seed ${seed} ${rest.id} must use upper-depth Danger range`);

    for (const lowerNode of first.nodes.filter((node) => node.kind !== "rest" && node.depth === lowerDepth)) {
      const destinationIds = getPlayableAdjacentEdges(first, lowerNode.id)
        .map((edge) => getEdgeDestination(edge, lowerNode.id)!);
      assert.ok(destinationIds.includes(rest.id), `seed ${seed} ${lowerNode.id} must offer ${rest.id} as a destination`);
      assert.ok(
        destinationIds.every((destinationId) => {
          const destination = playableNodesById.get(destinationId)!;
          return destination.kind === "rest" || destination.depth !== upperDepth;
        }),
        `seed ${seed} ${lowerNode.id} must not offer a direct D${upperDepth} destination`,
      );
    }
  }
  const startNode = first.nodes.find((node) => node.kind === "start")!;
  const bossNodeForReachability = first.nodes.find((node) => node.kind === "boss")!;
  const reachableNodeIds = new Set([startNode.id]);
  const reachabilityQueue = [startNode.id];
  for (let index = 0; index < reachabilityQueue.length; index += 1) {
    const nodeId = reachabilityQueue[index]!;
    for (const edge of getPlayableAdjacentEdges(first, nodeId)) {
      const destinationId = getEdgeDestination(edge, nodeId)!;
      if (reachableNodeIds.has(destinationId)) continue;
      reachableNodeIds.add(destinationId);
      reachabilityQueue.push(destinationId);
    }
  }
  assert.ok(reachableNodeIds.has(bossNodeForReachability.id), `seed ${seed} playable Map must keep Start-to-Boss reachability`);
  assert.ok(first.nodes.filter((node) => node.depth === 1).some((node) => node.serviceKind === "companion" || node.serviceKind === "cardShop"));
  assert.ok(first.edges.every((edge) => edge.distance >= 1 && edge.distance <= 4));
  assert.ok(first.edges.every((edge) => edge.danger >= 1 && edge.danger <= 5));
  assert.equal(first.nodes.filter((node) => node.kind === "start" && node.depth === 0 && node.serviceKind === null).length, 1);
  assert.equal(first.nodes.filter((node) => node.kind === "boss" && node.depth === 10 && node.serviceKind === null).length, 1);
}

const initial = createRun(12_345);
const wayfinderStartedState = startRunFromLeader(createInitialState(), "wayfinder", { runMode: "expedition" });
const quartermasterStartedState = startRunFromLeader(createInitialState(), "quartermaster", { runMode: "expedition" });
assert.equal(initial.phase, "expedition");
assert.equal(initial.expedition?.food, 20, "Wayfinder must start Expedition with canonical Food 20");
assert.equal(createRun(12_345, "quartermaster").expedition?.food, START_FOOD, "other Leaders must retain base Expedition Food");
assert.deepEqual(LEADER_DEFS.wayfinder.startPreset, {
  gmBaseId: "physical_scout_tobo",
  cardIds: ["cartographer_rank1", "warrior_rank1"],
}, "Wayfinder starter GM, Cards, and Carriage preset must match the configured loadout");
assert.deepEqual(LEADER_DEFS.wayfinder.passives, [
  { type: "EXPEDITION_START_FOOD_ADD", value: 10 },
  { type: "EXPEDITION_MAP_CLEAR_FOOD_ADD", value: 10 },
], "Wayfinder must replace its legacy Gold and recovery passives with Expedition Food passives");
assert.equal(LEADER_DEFS.wayfinder.passives.some((passive) => passive.type === "START_GOLD"), false);
assert.equal(LEADER_DEFS.wayfinder.passives.some((passive) => passive.type === "INTER_BATTLE_HEAL_RATIO_ADD"), false);
assert.equal(wayfinderStartedState.gold, quartermasterStartedState.gold, "Wayfinder must no longer receive legacy Start Gold +20");
assert.equal(initial.expedition?.mapIndex, 1);
assert.equal(initial.expedition?.currentNodeId, "d0-n0");
assert.equal(FOOD_PRICE_PER_UNIT, 1, "Food price must retain the temporary 1G playtest baseline");
assert.equal(FOOD_SHORTAGE_HP_RATIO_PER_UNIT, 0.05, "Food shortage must retain the temporary 5% playtest baseline");
assert.equal(EXPEDITION_BOSS_BASE_WAVE, 10, "Boss adapter must retain the manual Wave 10 playtest baseline");
assert.equal(TEMP_NORMAL_ENCOUNTER_GOLD_BASE, 20, "Normal Encounter reward must retain the manual 20G Map1 baseline");
assert.equal(TEMP_NORMAL_ENCOUNTER_GOLD_PER_MAP, 2, "Normal Encounter reward must gain 2G per later Map");
assert.equal(TEMP_BOSS_CLEAR_GOLD_BASE, 35, "Boss clear reward must retain the local 35G Map1 baseline");
assert.equal(TEMP_BOSS_CLEAR_GOLD_PER_MAP, 5, "Boss clear reward must gain 5G per later Map");
assert.equal(EXPEDITION_CAP_CLEAR_INTERVAL, 2);
assert.equal(EXPEDITION_CAP_CLEAR_AMOUNT, 1);

const expectedNormalBudgetByWave = new Map([
  [4, 204],
  [5, 224],
  [10, 274],
  [11, 264],
  [14, 303],
  [15, 316],
  [20, 371],
  [30, 481],
  [40, 591],
  [50, 701],
]);
for (const [wave, expectedBudget] of expectedNormalBudgetByWave) {
  assert.equal(
    campaignNormalTotalBudgetForWave(wave),
    expectedBudget,
    `Campaign normal full-wave budget must retain its piecewise curve at W${wave}`,
  );
}

function prepareBossForMapIndex(mapIndex: number): EngineState {
  const run = createRun(70_000 + mapIndex);
  const bossNode = run.expedition!.map.nodes.find((node) => node.kind === "boss")!;
  run.expedition!.mapIndex = mapIndex;
  run.expedition!.currentNodeId = bossNode.id;
  run.expedition!.nodeRuntimeById[bossNode.id]!.visited = true;
  return step(run, { type: "EXPEDITION_CHALLENGE_BOSS" }).state;
}

const expeditionBosses = [10, 20, 30, 40, 50].map((syntheticWave, index) => {
  const bossBattle = prepareBossForMapIndex(index + 1);
  const expected = generateExpeditionBoss({ mapIndex: index + 1, syntheticWave });
  assert.equal(bossBattle.wave, syntheticWave);
  assert.equal(bossBattle.battleTier, "boss");
  assert.equal(bossBattle.isBossWave, true);
  assert.deepEqual(bossBattle.enemyUnits.map((enemy) => enemy.normalEnemyArchetypeId), expected.archetypes);
  assert.equal(bossBattle.enemyUnits.reduce((sum, enemy) => sum + enemy.maxHp, 0), expected.totalHp);
  assert.equal(bossBattle.encounterWaveBudget, expected.totalHp);
  assert.equal(bossBattle.encounterSubBudget, expected.totalHp);
  assert.ok(
    bossBattle.expedition!.debugLog.some((entry) =>
      entry.message.includes(`kind=boss, syntheticWave=${syntheticWave}, enemyCount=${expected.enemyUnits.length}, archetypes=${expected.archetypes.join("/")}, totalHp=${expected.totalHp}`)),
    "Expedition Boss debug must expose staging composition and actual HP budget",
  );
  return bossBattle;
});

assert.equal(expeditionBosses[0]!.enemyUnits.length, 2);
assert.equal(expeditionBosses[1]!.enemyUnits.length, 3);
assert.ok(expeditionBosses[4]!.encounterWaveBudget > expeditionBosses[2]!.encounterWaveBudget);

const normalEncounterWave = 20;
const normalEncounterBudget = getEncounterBudget({
  wave: normalEncounterWave,
  subBattleIndex: 0,
  isBossWave: false,
  battlesThisWave: 1,
  battleTier: "normal",
  runMode: "campaign",
});
const normalEncounterEnemies = generateEnemiesForWave(normalEncounterWave, {
  subBattleIndex: 0,
  isBossWave: false,
  battlesThisWave: 1,
  battleTier: "normal",
  runMode: "campaign",
});
assert.equal(
  normalEncounterEnemies.reduce((sum, enemy) => sum + enemy.maxHp, 0),
  normalEncounterBudget.subBattleBudget,
  "Campaign normal Encounter generation must retain its existing budget path",
);
assert.ok(
  normalEncounterEnemies.every((enemy) => enemy.normalEnemyArchetypeId !== null),
  "Campaign normal Encounter generation must retain normal archetype metadata",
);

const normalRewardRun = createRun(21_015);
const normalRewardEdge = getPlayableAdjacentEdges(
  normalRewardRun.expedition!.map,
  normalRewardRun.expedition!.currentNodeId,
)[0]!;
const normalRewardDestinationId = getEdgeDestination(normalRewardEdge, normalRewardRun.expedition!.currentNodeId)!;
normalRewardRun.gold = 7;
normalRewardRun.expedition!.pendingTraversal = {
  kind: "edgeEncounter",
  edgeId: normalRewardEdge.id,
  fromNodeId: normalRewardRun.expedition!.currentNodeId,
  destinationNodeId: normalRewardDestinationId,
  danger: normalRewardEdge.danger,
  distance: normalRewardEdge.distance,
  syntheticWave: 1,
};
const normalRewardResult = completeExpeditionBattleVictory(normalRewardRun);
assert.equal(normalRewardResult.state.gold, 7 + getExpeditionNormalEncounterGold(normalRewardRun.expedition!.mapIndex));
assert.ok(
  normalRewardResult.state.expedition!.debugLog.some((entry) => entry.message.includes(`Encounter won; +${TEMP_NORMAL_ENCOUNTER_GOLD_BASE}G`)),
  "Normal Encounter victory debug must expose the authoritative Map 1 reward",
);

for (const level of [0, 1, 3] as const) {
  const healRun = createRun(31_000 + level);
  const edge = getPlayableAdjacentEdges(healRun.expedition!.map, healRun.expedition!.currentNodeId)[0]!;
  const destinationNodeId = getEdgeDestination(edge, healRun.expedition!.currentNodeId)!;
  healRun.interBattleHealUpgradeLevel = level;
  healRun.gms[0] = { ...healRun.gms[0]!, hp: Math.max(1, healRun.gms[0]!.hpMax - 50), alive: true };
  const livingBefore = healRun.gms[0]!.hp;
  const ko = createGmUnitFromBase("physical_striker_garo", 1);
  healRun.gms.push({ ...ko, hp: 0, alive: false, participating: false });
  healRun.expedition!.pendingTraversal = {
    kind: "edgeEncounter",
    edgeId: edge.id,
    fromNodeId: healRun.expedition!.currentNodeId,
    destinationNodeId,
    danger: edge.danger,
    distance: edge.distance,
    syntheticWave: 1,
  };
  const healed = completeExpeditionBattleVictory(healRun).state;
  const expected = Math.min(healRun.gms[0]!.hpMax - livingBefore, Math.floor(healRun.gms[0]!.hpMax * level * 0.05));
  assert.equal(healed.gms[0]!.hp, livingBefore + expected, `Heal Lv${level} must recover ${level * 5}% MaxHP`);
  assert.equal(healed.gms[1]!.hp, 0, "Expedition encounter Heal Upgrade must not revive a KO GM");
  assert.equal(healed.gms[1]!.alive, false);
}

let deckRun = createRun(61_001);
const originalSlot0 = deckRun.carriages[0]!.slots[0]!;
const originalSlot1 = deckRun.carriages[0]!.slots[1]!;
const purchasedCard = addCardToInventory(deckRun, "medic_rank1");
deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "inventory", cardId: purchasedCard.id },
  to: { type: "carriage", gmIndex: 0, slotIndex: 2 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[2], purchasedCard.id, "inventory card must equip into an empty slot");

const replacementCard = addCardToInventory(deckRun, "dancer_rank1");
deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "inventory", cardId: replacementCard.id },
  to: { type: "carriage", gmIndex: 0, slotIndex: 0 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[0], replacementCard.id, "inventory card must replace an occupied slot");
assert.equal(deckRun.inventory.some((card) => card.id === originalSlot0), true, "displaced card must remain in inventory");
assert.equal(deckRun.carriages[0]!.slots.includes(originalSlot0), false, "displaced card must become unequipped");

deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "carriage", gmIndex: 0, slotIndex: 0 },
  to: { type: "carriage", gmIndex: 0, slotIndex: 1 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[0], originalSlot1, "same-carriage occupied target must swap");
assert.equal(deckRun.carriages[0]!.slots[1], replacementCard.id);

deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "carriage", gmIndex: 0, slotIndex: 1 },
  to: { type: "carriage", gmIndex: 0, slotIndex: 3 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[1], null, "same-carriage empty target must clear the source slot");
assert.equal(deckRun.carriages[0]!.slots[3], replacementCard.id);

deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "carriage", gmIndex: 0, slotIndex: 2 },
  to: { type: "inventory" },
}).state;
assert.equal(deckRun.carriages[0]!.slots[2], null, "unequip must clear the carriage slot");
assert.equal(deckRun.inventory.some((card) => card.id === purchasedCard.id), true, "unequipped card must remain in inventory");

deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "inventory", cardId: purchasedCard.id },
  to: { type: "carriage", gmIndex: 0, slotIndex: 1 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[1], purchasedCard.id, "unequipped card must be re-equippable");

const secondGm = createGmUnitFromBase("physical_striker_garo", 1);
deckRun.gms.push(secondGm);
deckRun.carriages.push(createEmptyCarriage(secondGm.id, 1, 8));
deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "inventory", cardId: originalSlot0 },
  to: { type: "carriage", gmIndex: 1, slotIndex: 0 },
}).state;
deckRun = step(deckRun, {
  type: "MANAGE_MOVE_CARD",
  from: { type: "carriage", gmIndex: 0, slotIndex: 0 },
  to: { type: "carriage", gmIndex: 1, slotIndex: 0 },
}).state;
assert.equal(deckRun.carriages[0]!.slots[0], originalSlot0, "cross-carriage occupied target must swap into source slot");
assert.equal(deckRun.carriages[1]!.slots[0], originalSlot1, "cross-carriage occupied target must receive the source card");

const firstEdge = getPlayableAdjacentEdges(initial.expedition!.map, initial.expedition!.currentNodeId)[0]!;
const travelA = travelExpedition(initial, firstEdge.id);
const travelB = travelExpedition(createRun(12_345), firstEdge.id);
const eventA = travelA.events.find((event) => event.type === "EXPEDITION_TRAVERSED");
const eventB = travelB.events.find((event) => event.type === "EXPEDITION_TRAVERSED");
assert.deepEqual(eventA, eventB, "runtime encounter roll must reproduce from run seed and counter");
assert.equal(travelA.state.expedition?.food, initial.expedition!.food - firstEdge.distance);
const travelAEvent = travelA.events.find(
  (event): event is Extract<EngineEvent, { type: "EXPEDITION_TRAVERSED" }> => event.type === "EXPEDITION_TRAVERSED",
)!;
assert.deepEqual(
  {
    foodBefore: travelAEvent.foodBefore,
    foodAfter: travelAEvent.foodAfter,
    shortage: travelAEvent.shortage,
  },
  (({ foodBefore, foodAfter, shortage }) => ({ foodBefore, foodAfter, shortage }))(
    getExpeditionTravelCostPreview(initial.expedition!.food, firstEdge.distance),
  ),
  "runtime traversal must use the shared Travel cost preview result",
);

assert.deepEqual(getExpeditionTravelCostPreview(6, 3), {
  foodBefore: 6,
  foodUsed: 3,
  foodAfter: 3,
  shortage: 0,
  shortageHpRatio: 0,
});
assert.deepEqual(getExpeditionTravelCostPreview(2, 3), {
  foodBefore: 2,
  foodUsed: 2,
  foodAfter: 0,
  shortage: 1,
  shortageHpRatio: FOOD_SHORTAGE_HP_RATIO_PER_UNIT,
});
assert.deepEqual(getExpeditionTravelCostPreview(0, 4), {
  foodBefore: 0,
  foodUsed: 0,
  foodAfter: 0,
  shortage: 4,
  shortageHpRatio: FOOD_SHORTAGE_HP_RATIO_PER_UNIT * 4,
});

const shortageState = createRun(777);
shortageState.expedition!.food = 0;
const shortageEdge = getPlayableAdjacentEdges(shortageState.expedition!.map, shortageState.expedition!.currentNodeId)[0]!;
const hpBefore = shortageState.gms[0]!.hp;
const shortageTravel = travelExpedition(shortageState, shortageEdge.id);
const expectedDamage = Math.ceil(shortageState.gms[0]!.hpMax * FOOD_SHORTAGE_HP_RATIO_PER_UNIT * shortageEdge.distance);
assert.equal(shortageTravel.state.gms[0]!.hp, Math.max(0, hpBefore - expectedDamage));
assert.ok(shortageTravel.events.some((event) => event.type === "EXPEDITION_TRAVERSED" && event.shortage === shortageEdge.distance));

const forcedMarchState = createRun(778);
forcedMarchState.expedition!.food = 0;
forcedMarchState.gms = forcedMarchState.gms.map((gm) => ({ ...gm, hp: 1, alive: true, participating: true }));
const forcedMarchEdge = getPlayableAdjacentEdges(forcedMarchState.expedition!.map, forcedMarchState.expedition!.currentNodeId)[0]!;
const forcedMarch = travelExpedition(forcedMarchState, forcedMarchEdge.id);
assert.equal(forcedMarch.state.phase, "result", "Food 0 must allow travel and resolve forced-march defeat");
assert.ok(forcedMarch.state.gms.every((gm) => !gm.alive && gm.hp === 0));

let serviceRun = createRun(9_001);
const shopNode = serviceRun.expedition!.map.nodes.find((node) => node.serviceKind === "cardShop")!;
serviceRun = moveToNode(serviceRun, shopNode.id);
serviceRun.gold = 999;
const shopOffersBefore = serviceRun.reward!.shop.offers.map((offer) => offer?.cardId ?? null);
const shopRuntimeBefore = serviceRun.expedition!.nodeRuntimeById[shopNode.id]!.serviceReward;
assert.ok(shopRuntimeBefore);
const shopNeighbor = getPlayableAdjacentEdges(serviceRun.expedition!.map, shopNode.id)[0]!;
const awayNodeId = getEdgeDestination(shopNeighbor, shopNode.id)!;
serviceRun = moveToNode(serviceRun, awayNodeId);
serviceRun = moveToNode(serviceRun, shopNode.id);
assert.deepEqual(serviceRun.reward!.shop.offers.map((offer) => offer?.cardId ?? null), shopOffersBefore, "shop revisit must not refresh offers");
assert.ok(serviceRun.expedition!.runtimeRngCounter >= 2, "each traversal, including a revisit, must consume a new encounter roll");

const stockBefore = serviceRun.expedition!.nodeRuntimeById[shopNode.id]!.foodRemaining;
serviceRun = step(serviceRun, { type: "EXPEDITION_BUY_FOOD", amount: 1 }).state;
assert.equal(serviceRun.expedition!.nodeRuntimeById[shopNode.id]!.foodRemaining, stockBefore - 1);
serviceRun = moveToNode(serviceRun, awayNodeId);
serviceRun = moveToNode(serviceRun, shopNode.id);
assert.equal(serviceRun.expedition!.nodeRuntimeById[shopNode.id]!.foodRemaining, stockBefore - 1, "food stock must persist across revisit");

const companionNode = serviceRun.expedition!.map.nodes.find((node) => node.serviceKind === "companion")!;
serviceRun = moveToNode(serviceRun, companionNode.id);
const companionOffers = serviceRun.reward!.capture.offers.map((offer) => offer.gmBaseId);
const companionNeighbor = getPlayableAdjacentEdges(serviceRun.expedition!.map, companionNode.id)[0]!;
const companionAway = getEdgeDestination(companionNeighbor, companionNode.id)!;
serviceRun = moveToNode(serviceRun, companionAway);
serviceRun = moveToNode(serviceRun, companionNode.id);
assert.deepEqual(serviceRun.reward!.capture.offers.map((offer) => offer.gmBaseId), companionOffers, "companion revisit must not refresh offers");

const restNode = serviceRun.expedition!.map.nodes.find((node) => node.id === "rest-d3-d4")!;
const lowerBoundaryNodes = serviceRun.expedition!.map.nodes.filter((node) => node.kind === "normal" && node.depth === 3);
const upperBoundaryNode = serviceRun.expedition!.map.nodes.find((node) => node.kind === "normal" && node.depth === 4)!;
assert.ok(lowerBoundaryNodes.length >= 2);
serviceRun = moveToNode(serviceRun, lowerBoundaryNodes[0]!.id);
serviceRun.expedition!.food = 999;
const toRestEdge = getPlayableAdjacentEdges(serviceRun.expedition!.map, lowerBoundaryNodes[0]!.id)
  .find((edge) => getEdgeDestination(edge, lowerBoundaryNodes[0]!.id) === restNode.id)!;
const traversalBeforeRest = serviceRun.expedition!.traversalCount;
const rngBeforeRest = serviceRun.expedition!.runtimeRngCounter;
const foodBeforeRest = serviceRun.expedition!.food;
const restCompanion = createGmUnitFromBase("physical_striker_garo", 2);
serviceRun.gms.push({ ...restCompanion, hp: 0, mp: 0, alive: false, participating: false });
serviceRun.carriages.push(createEmptyCarriage(restCompanion.id, 1, 8));
serviceRun.gms[0] = { ...serviceRun.gms[0]!, hp: Math.max(1, serviceRun.gms[0]!.hpMax - 13), mp: 0 };
const restChance = getExpeditionTraversalEncounterChance(toRestEdge, restNode);
while (createExpeditionRandom(deriveExpeditionSeed(serviceRun.expedition!.runSeed, `encounter-${serviceRun.expedition!.runtimeRngCounter}`))() < restChance) {
  serviceRun.expedition!.runtimeRngCounter += 1;
}
const directRestArrival = travelExpedition(serviceRun, toRestEdge.id);
serviceRun = directRestArrival.state;
assert.equal(serviceRun.expedition!.currentNodeId, restNode.id, "D3 must traverse directly to auxiliary Rest");
assert.equal(serviceRun.expedition!.traversalCount, traversalBeforeRest + 1);
assert.ok(serviceRun.expedition!.runtimeRngCounter >= rngBeforeRest + 1);
assert.equal(serviceRun.expedition!.food, foodBeforeRest - toRestEdge.distance);
assert.ok(serviceRun.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax && gm.alive && gm.participating), "direct Rest arrival must auto-recover and revive the party");

serviceRun.gold = 999;
const restStock = serviceRun.expedition!.nodeRuntimeById[restNode.id]!.foodRemaining;
serviceRun = step(serviceRun, { type: "EXPEDITION_BUY_FOOD", amount: "max" }).state;
assert.ok(restStock > 0);
assert.equal(serviceRun.expedition!.nodeRuntimeById[restNode.id]!.foodRemaining, 0, "auxiliary Rest Food can be depleted");

const switchDestination = lowerBoundaryNodes[1]!;
const switchEdge = getPlayableAdjacentEdges(serviceRun.expedition!.map, restNode.id)
  .find((edge) => getEdgeDestination(edge, restNode.id) === switchDestination.id)!;
const backtracksBeforeSwitch = serviceRun.expedition!.backtrackCount;
const traversalBeforeSwitch = serviceRun.expedition!.traversalCount;
const rngBeforeSwitch = serviceRun.expedition!.runtimeRngCounter;
serviceRun = resolveEncounterVictory(travelExpedition(serviceRun, switchEdge.id).state);
assert.equal(serviceRun.expedition!.currentNodeId, switchDestination.id, "Rest must switch to another Node in the lower layer");
assert.equal(serviceRun.expedition!.backtrackCount, backtracksBeforeSwitch + 1, "Rest-to-lower-layer travel counts as backtracking");
assert.equal(serviceRun.expedition!.traversalCount, traversalBeforeSwitch + 1);
assert.equal(serviceRun.expedition!.runtimeRngCounter, rngBeforeSwitch + 1);

const returnToRestEdge = getPlayableAdjacentEdges(serviceRun.expedition!.map, switchDestination.id)
  .find((edge) => getEdgeDestination(edge, switchDestination.id) === restNode.id)!;
serviceRun.gms[0] = { ...serviceRun.gms[0]!, hp: Math.max(1, serviceRun.gms[0]!.hpMax - 21), mp: 0 };
serviceRun.gms[1] = { ...serviceRun.gms[1]!, hp: 0, mp: 0, alive: false, participating: false };
const returnChance = getExpeditionTraversalEncounterChance(returnToRestEdge, restNode);
while (createExpeditionRandom(deriveExpeditionSeed(serviceRun.expedition!.runSeed, `encounter-${serviceRun.expedition!.runtimeRngCounter}`))() >= returnChance) {
  serviceRun.expedition!.runtimeRngCounter += 1;
}
const restEncounter = travelExpedition(serviceRun, returnToRestEdge.id);
assert.equal(restEncounter.state.phase, "run", "Rest-bound Encounter must begin before Node arrival");
assert.equal(restEncounter.state.gms[0]!.hp, serviceRun.gms[0]!.hp, "Rest recovery must not occur before the Encounter");
assert.equal(restEncounter.state.gms[1]!.alive, false, "KO companion must remain KO during the Rest-bound Encounter");
serviceRun = resolveEncounterVictory(restEncounter.state);
assert.equal(serviceRun.expedition!.currentNodeId, restNode.id);
assert.ok(serviceRun.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax && gm.alive && gm.participating), "Rest revisit after Encounter victory must auto-recover again");
assert.equal(serviceRun.expedition!.nodeRuntimeById[restNode.id]!.foodRemaining, 0, "Rest Food stock must stay depleted after revisit");

const toUpperEdge = getPlayableAdjacentEdges(serviceRun.expedition!.map, restNode.id)
  .find((edge) => getEdgeDestination(edge, restNode.id) === upperBoundaryNode.id)!;
const traversalBeforeUpper = serviceRun.expedition!.traversalCount;
const rngBeforeUpper = serviceRun.expedition!.runtimeRngCounter;
serviceRun = resolveEncounterVictory(travelExpedition(serviceRun, toUpperEdge.id).state);
assert.equal(serviceRun.expedition!.currentNodeId, upperBoundaryNode.id, "Rest must traverse directly to the upper layer");
assert.equal(serviceRun.expedition!.traversalCount, traversalBeforeUpper + 1);
assert.equal(serviceRun.expedition!.runtimeRngCounter, rngBeforeUpper + 1);

const upgradeNode = serviceRun.expedition!.map.nodes.find((node) => node.serviceKind === "upgrade")!;
const atUpgrade = moveToNode(serviceRun, upgradeNode.id);
for (const action of [
  { type: "REWARD_SHOP_UPGRADE_CAP" as const },
  { type: "REWARD_SHOP_UPGRADE_SLOT" as const },
  { type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" as const },
  { type: "REWARD_SHOP_UPGRADE_REROLL_COST" as const },
  { type: "REWARD_SHOP_UPGRADE_HEAL" as const },
  { type: "REWARD_SHOP_UPGRADE_GM_QUALITY" as const, gmId: atUpgrade.gms[0]!.id },
]) {
  const candidate = { ...atUpgrade, gold: 999 };
  const result = step(candidate, action);
  assert.ok(
    result.events.every(
      (event) => event.type !== "LOG" || (!event.message.toLowerCase().includes("unavailable") && !event.message.toLowerCase().includes("disabled")),
    ),
    `${action.type} must be available at an Upgrade Node`,
  );
}

let bossRun: EngineState | null = null;
let bossApproachEdgeId: string | null = null;
let bossApproachOriginId: string | null = null;
for (let seed = 1; seed <= 10_000; seed += 1) {
  const candidate = createRun(seed);
  const candidateBoss = candidate.expedition!.map.nodes.find((node) => node.kind === "boss")!;
  const candidateEdge = getPlayableAdjacentEdges(candidate.expedition!.map, candidateBoss.id).find((edge) => {
    const originId = getEdgeDestination(edge, candidateBoss.id);
    const origin = candidate.expedition!.map.nodes.find((node) => node.id === originId);
    return origin?.depth === 9 && edge.danger === 5;
  });
  if (!candidateEdge) continue;
  bossRun = candidate;
  bossApproachEdgeId = candidateEdge.id;
  bossApproachOriginId = getEdgeDestination(candidateEdge, candidateBoss.id);
  break;
}
assert.ok(bossRun && bossApproachEdgeId && bossApproachOriginId, "A deterministic Danger 5 Boss approach fixture must exist");

const bossExpedition = bossRun.expedition!;
const bossNode = bossExpedition.map.nodes.find((node) => node.kind === "boss")!;
const bossApproachOrigin = bossExpedition.map.nodes.find((node) => node.id === bossApproachOriginId)!;
const bossApproachEdge = bossExpedition.map.edges.find((edge) => edge.id === bossApproachEdgeId)!;
assert.equal(bossApproachOrigin.depth, 9);
assert.equal(bossApproachEdge.danger, 5);
assert.equal(getExpeditionTraversalEncounterChance(bossApproachEdge, bossNode), 0);
assert.equal(
  getExpeditionTraversalEncounterChance(bossApproachEdge, bossApproachOrigin),
  ENCOUNTER_CHANCE_BY_DANGER[5],
  "The reverse Boss-to-D9 traversal must retain its normal Danger-based chance",
);

let bossRollCounter = 0;
while (
  createExpeditionRandom(deriveExpeditionSeed(bossExpedition.runSeed, `encounter-${bossRollCounter}`))()
  >= ENCOUNTER_CHANCE_BY_DANGER[5]
) {
  bossRollCounter += 1;
}
bossExpedition.currentNodeId = bossApproachOrigin.id;
bossExpedition.nodeRuntimeById[bossApproachOrigin.id]!.visited = true;
bossExpedition.runtimeRngCounter = bossRollCounter;
bossExpedition.food = Math.max(0, bossApproachEdge.distance - 1);
bossRun.gold = 123;
const bossFoodBefore = bossExpedition.food;
const bossEncounterCountBefore = bossExpedition.encounterCount;
const bossTraversalCountBefore = bossExpedition.traversalCount;
const bossRngCounterBefore = bossExpedition.runtimeRngCounter;
const bossHpBefore = bossRun.gms.map((gm) => gm.hp);
const bossApproach = travelExpedition(bossRun, bossApproachEdge.id);
const bossApproachEvent = bossApproach.events.find((event) => event.type === "EXPEDITION_TRAVERSED");
assert.ok(bossApproachEvent && bossApproachEvent.type === "EXPEDITION_TRAVERSED");
assert.equal(bossApproachEvent.encounterChance, 0);
assert.equal(bossApproachEvent.encounterHit, false);
assert.equal(bossApproachEvent.foodBefore, bossFoodBefore);
assert.equal(bossApproachEvent.foodAfter, 0);
assert.equal(bossApproachEvent.shortage, 1);
assert.equal(bossApproach.state.phase, "expedition");
assert.equal(bossApproach.state.expedition!.currentNodeId, bossNode.id);
assert.equal(bossApproach.state.expedition!.pendingTraversal, null);
assert.equal(bossApproach.state.expedition!.encounterCount, bossEncounterCountBefore);
assert.equal(bossApproach.state.expedition!.traversalCount, bossTraversalCountBefore + 1);
assert.equal(bossApproach.state.expedition!.runtimeRngCounter, bossRngCounterBefore + 1);
assert.ok(
  bossApproach.events.some((event) => event.type === "LOG" && event.message.includes("bossApproach=true")),
  "Boss approach debug output must identify the encounter exemption",
);
for (let gmIndex = 0; gmIndex < bossApproach.state.gms.length; gmIndex += 1) {
  const gm = bossApproach.state.gms[gmIndex]!;
  const expectedDamage = Math.ceil(gm.hpMax * FOOD_SHORTAGE_HP_RATIO_PER_UNIT);
  assert.equal(gm.hp, Math.max(0, bossHpBefore[gmIndex]! - expectedDamage));
}

const bossArrival = bossApproach.state;
const reverseTraversal = travelExpedition(bossArrival, bossApproachEdge.id);
const reverseEvent = reverseTraversal.events.find((event) => event.type === "EXPEDITION_TRAVERSED");
assert.ok(reverseEvent && reverseEvent.type === "EXPEDITION_TRAVERSED");
assert.equal(reverseEvent.encounterChance, ENCOUNTER_CHANCE_BY_DANGER[5]);

const recoveryCompanion = createGmUnitFromBase("physical_striker_garo", 1);
bossArrival.gms.push(recoveryCompanion);
bossArrival.carriages.push(createEmptyCarriage(recoveryCompanion.id, 1, 8));
bossArrival.expedition!.food = 4;
bossArrival.shopSlotUpgradeLevel = 2;
bossArrival.shopFreeFirstRerollUpgradeLevel = 1;
const resourcesBeforeBoss = { food: bossArrival.expedition!.food, inventory: bossArrival.inventory.length };
assert.equal(bossArrival.phase, "expedition");
assert.equal(bossArrival.expedition!.pendingTraversal, null);
const bossBattle = step(bossArrival, { type: "EXPEDITION_CHALLENGE_BOSS" }).state;
assert.equal(bossBattle.phase, "run");
assert.equal(bossBattle.expedition?.pendingTraversal?.kind, "bossChallenge");

const terminalEdgeBattle = structuredClone(bossBattle);
terminalEdgeBattle.battleStatus = "running";
terminalEdgeBattle.expedition!.pendingTraversal = {
  ...terminalEdgeBattle.expedition!.pendingTraversal!,
  kind: "edgeEncounter",
};
terminalEdgeBattle.interBattleHealUpgradeLevel = 1;
terminalEdgeBattle.gms.forEach((gm, index) => {
  gm.ct = index === 0 ? 1.1 : 0;
  gm.hp = Math.max(1, gm.hpMax - 30);
  gm.mp = 0;
  gm.spellIds = [];
  if (index === 0) gm.atk = 999;
});
terminalEdgeBattle.carriages.forEach((carriage) => {
  carriage.slots = [null, null, null, null];
});
terminalEdgeBattle.enemyUnits = [{ ...terminalEdgeBattle.enemyUnits[0]!, hp: 1, maxHp: 1, alive: true, ct: 0 }];
const terminalEdgeHpBefore = terminalEdgeBattle.gms[0]!.hp;
const terminalEdgeResult = step(terminalEdgeBattle, { type: "RUN_TICK", dt: 0 });
const terminalEdgeMarker = terminalEdgeResult.events.find(
  (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED",
);
assert.ok(terminalEdgeMarker, "Terminal Expedition Encounter must retain its action snapshot marker");
assert.equal(terminalEdgeMarker.visualBefore.enemies[0]?.alive, true);
assert.equal(terminalEdgeMarker.visualAfter.enemies[0]?.alive, false);
assert.equal(
  terminalEdgeMarker.visualAfter.gms[0]?.hp,
  terminalEdgeHpBefore,
  "Terminal marker must stop before Expedition Heal Upgrade recovery",
);
assert.ok(
  terminalEdgeResult.state.gms[0]!.hp > terminalEdgeMarker.visualAfter.gms[0]!.hp,
  "Live Expedition state may already contain field recovery while presentation remains latched",
);

const terminalBossBattle = structuredClone(bossBattle);
terminalBossBattle.battleStatus = "running";
terminalBossBattle.gms.forEach((gm, index) => {
  gm.ct = index === 0 ? 1.1 : 0;
  gm.hp = Math.max(1, gm.hpMax - 40 - index);
  gm.mp = Math.max(0, gm.mpMax - 5);
  gm.spellIds = [];
  if (index === 0) gm.atk = 999;
});
terminalBossBattle.carriages.forEach((carriage) => {
  carriage.slots = [null, null, null, null];
});
terminalBossBattle.enemyUnits = [{ ...terminalBossBattle.enemyUnits[0]!, hp: 1, maxHp: 1, alive: true, ct: 0 }];
const terminalBossHpBefore = terminalBossBattle.gms[0]!.hp;
const terminalBossResult = step(terminalBossBattle, { type: "RUN_TICK", dt: 0 });
const terminalBossMarker = terminalBossResult.events.find(
  (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED",
);
assert.ok(terminalBossMarker, "Terminal Expedition Boss must retain its action snapshot marker");
assert.equal(terminalBossMarker.visualBefore.enemies[0]?.alive, true);
assert.equal(terminalBossMarker.visualAfter.enemies[0]?.alive, false);
assert.equal(
  terminalBossMarker.visualAfter.gms[0]?.hp,
  terminalBossHpBefore,
  "Boss marker must stop before Map-clear full recovery",
);
assert.equal(terminalBossResult.state.expedition?.mapIndex, bossBattle.expedition!.mapIndex + 1);
assert.ok(terminalBossResult.state.gms.every((gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax));
bossBattle.gms = bossBattle.gms.map((gm, index) => index === 0
  ? { ...gm, hp: Math.max(1, gm.hpMax - 23), mp: Math.max(0, gm.mpMax - 7), alive: true, participating: true }
  : { ...gm, hp: 0, mp: Math.max(0, gm.mpMax - 5), alive: false, participating: false });
const goldBeforeBossClear = bossBattle.gold;
const inventoryBeforeBossClear = bossBattle.inventory;
const carriagesBeforeBossClear = bossBattle.carriages;
const companionIdsBeforeBossClear = bossBattle.gms.map((gm) => gm.id);
const upgradesBeforeBossClear = {
  shopSlotUpgradeLevel: bossBattle.shopSlotUpgradeLevel,
  shopFreeFirstRerollUpgradeLevel: bossBattle.shopFreeFirstRerollUpgradeLevel,
  shopRerollCostUpgradeLevel: bossBattle.shopRerollCostUpgradeLevel,
  interBattleHealUpgradeLevel: bossBattle.interBattleHealUpgradeLevel,
  carriageCapBase: bossBattle.carriageCapBase,
};
const bossEncounterId = bossBattle.encounterId;
const otherLeaderBossBattle = structuredClone(bossBattle);
otherLeaderBossBattle.leaderPassives = structuredClone(LEADER_DEFS.quartermaster.passives);
otherLeaderBossBattle.expedition!.food = 4;
const otherLeaderNextMap = resolveEncounterVictory(otherLeaderBossBattle);
assert.equal(otherLeaderNextMap.expedition!.food, 4, "non-Wayfinder Map clear must preserve Food without a bonus");
const nextMap = resolveEncounterVictory(bossBattle);
const nextMapRepeat = resolveEncounterVictory(bossBattle);
assert.equal(nextMap.phase, "expedition");
assert.equal(nextMap.expedition?.mapIndex, 2);
assert.equal(nextMap.expedition?.bossClearCount, 1);
assert.equal(nextMap.expedition?.pendingTraversal, null);
assert.equal(nextMap.expedition?.currentNodeId, nextMap.expedition?.map.nodes.find((node) => node.kind === "start")?.id);
assert.equal(nextMap.expedition?.food, resourcesBeforeBoss.food + 10, "Wayfinder Map clear must preserve Food and add +10");
assert.equal(nextMap.gold, goldBeforeBossClear + getExpeditionBossClearGold(bossBattle.expedition!.mapIndex));
assert.equal(nextMap.inventory.length, resourcesBeforeBoss.inventory);
assert.deepEqual(nextMap.inventory, inventoryBeforeBossClear);
assert.deepEqual(nextMap.carriages, carriagesBeforeBossClear);
assert.deepEqual(nextMap.gms.map((gm) => gm.id), companionIdsBeforeBossClear);
assert.deepEqual({
  shopSlotUpgradeLevel: nextMap.shopSlotUpgradeLevel,
  shopFreeFirstRerollUpgradeLevel: nextMap.shopFreeFirstRerollUpgradeLevel,
  shopRerollCostUpgradeLevel: nextMap.shopRerollCostUpgradeLevel,
  interBattleHealUpgradeLevel: nextMap.interBattleHealUpgradeLevel,
  carriageCapBase: nextMap.carriageCapBase,
}, upgradesBeforeBossClear);
assert.ok(nextMap.gms.every(
  (gm) => gm.hp === gm.hpMax && gm.mp === gm.mpMax && gm.alive && gm.participating,
), "Boss clear must fully recover every GM, including KO companions");
assert.ok(
  nextMap.expedition!.debugLog.some((entry) => entry.message.includes("Party full recovery") && entry.message.includes("Leader Food +10")),
  "Boss clear debug must expose party recovery and the Wayfinder Food bonus",
);
assert.ok(nextMap.encounterId >= bossEncounterId);
const pendingBonus = nextMap.expedition!.pendingMapClearUpgradeReward;
assert.deepEqual(
  pendingBonus,
  nextMapRepeat.expedition!.pendingMapClearUpgradeReward,
  "Map clear upgrade offers must reproduce from run seed and cleared Map index",
);
assert.ok(pendingBonus, "Boss clear must create a pending Map clear upgrade reward when upgrades remain");
assert.ok(pendingBonus.offers.length >= 1 && pendingBonus.offers.length <= 3);
assert.equal(new Set(pendingBonus.offers.map((offer) => offer.kind)).size, pendingBonus.offers.length, "Map clear offers must not duplicate categories");
assert.equal(pendingBonus.offers.map((offer) => String(offer.kind)).includes("cap"), false, "Map clear offers must never include CAP");
assert.ok(pendingBonus.offers.every((offer) => offer.kind !== "slot" && offer.kind !== "freeFirstReroll"), "MAX upgrades must be excluded from Map clear offers");
assert.deepEqual(nextMap.expedition!.pendingVictoryResult, {
  kind: "boss",
  mapIndex: bossBattle.expedition!.mapIndex,
  goldAward: getExpeditionBossClearGold(bossBattle.expedition!.mapIndex),
  fullRecovery: true,
  carriageCapIncrease: 0,
});

const blockedTravelEdge = getPlayableAdjacentEdges(nextMap.expedition!.map, nextMap.expedition!.currentNodeId)[0]!;
const blockedTravel = step(nextMap, { type: "EXPEDITION_TRAVEL", edgeId: blockedTravelEdge.id });
assert.equal(blockedTravel.state.expedition!.currentNodeId, nextMap.expedition!.currentNodeId, "Travel must be blocked until Victory and Map clear rewards are acknowledged");

const chosen = pendingBonus.offers[0]!;
const afterVictoryContinue = step(nextMap, { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" }).state;
assert.equal(afterVictoryContinue.expedition!.pendingVictoryResult, null);
assert.deepEqual(afterVictoryContinue.expedition!.pendingMapClearUpgradeReward, pendingBonus);
const goldBeforeBonus = afterVictoryContinue.gold;
const levelBeforeBonus = chosen.kind === "slot" ? afterVictoryContinue.shopSlotUpgradeLevel
    : chosen.kind === "freeFirstReroll" ? afterVictoryContinue.shopFreeFirstRerollUpgradeLevel
      : chosen.kind === "rerollCost" ? afterVictoryContinue.shopRerollCostUpgradeLevel
        : chosen.kind === "heal" ? afterVictoryContinue.interBattleHealUpgradeLevel
          : afterVictoryContinue.gms.find((gm) => gm.id === chosen.gmId)!.qualityLevel ?? 0;
const afterBonus = step(afterVictoryContinue, { type: "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE", offerId: chosen.id }).state;
const levelAfterBonus = chosen.kind === "slot" ? afterBonus.shopSlotUpgradeLevel
    : chosen.kind === "freeFirstReroll" ? afterBonus.shopFreeFirstRerollUpgradeLevel
      : chosen.kind === "rerollCost" ? afterBonus.shopRerollCostUpgradeLevel
        : chosen.kind === "heal" ? afterBonus.interBattleHealUpgradeLevel
          : afterBonus.gms.find((gm) => gm.id === chosen.gmId)!.qualityLevel ?? 0;
assert.equal(afterBonus.gold, goldBeforeBonus, "Map clear upgrade reward must be free regardless of Gold");
assert.equal(levelAfterBonus, levelBeforeBonus + 1);
assert.equal(afterBonus.expedition!.pendingMapClearUpgradeReward, null);

console.log("expedition runtime smoke: ok (content=250 seeds, travel/services/boss lifecycle)");
