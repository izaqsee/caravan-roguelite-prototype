import {
  cloneEngineState,
  createBattleWaveMetricsState,
  createDeckSlotsFromSlots,
  normalizeGmCarriageBindings,
} from "@/engine/init";
import { captureBattleUnitVisualSnapshot } from "@/engine/battlePresentationSnapshot";
import {
  getLeaderCarriageCap,
  getLeaderExpeditionMapClearFoodAdd,
  getLeaderExpeditionStartFoodAdd,
} from "@/engine/leaderPassives";
import { enterReward } from "@/engine/reward";
import { applyRunUpgradeEffectInPlace, canApplyRunUpgrade } from "@/engine/reward";
import type {
  EngineEvent,
  EngineState,
  ExpeditionNodeRuntimeState,
  ExpeditionRunState,
  ExpeditionUpgradeRewardKind,
  ExpeditionUpgradeRewardOffer,
  RewardState,
  StepResult,
} from "@/engine/types";
import {
  deriveExpeditionSeed,
  generatePlayableExpeditionMap,
  getEdgeDestination,
  getExpeditionTraversalEncounterChance,
  getPlayableAdjacentEdges,
  type ExpeditionServiceKind,
  type PlayableExpeditionMap,
} from "./mapContent";
import { createExpeditionRandom } from "./mapGenerator";
import { getExpeditionTravelCostPreview } from "./travelCost";
import { generateExpeditionBoss, generateExpeditionNormalEncounter } from "./enemyStaging";
import { createEmptyStageContributions } from "@/engine/stages";
import { findOwnedGm, getAllOwnedGms, resetGmBattleTransients, syncOwnedGmIdsInPlace } from "@/engine/roster";
import {
  EXPEDITION_BOSS_BASE_WAVE,
  EXPEDITION_BOSS_MAP_WAVE_STEP,
  EXPEDITION_NORMAL_MAP_WAVE_STEP,
  FOOD_PRICE_PER_UNIT,
  START_FOOD,
  getExpeditionBossClearGold,
  getExpeditionCapClearIncrease,
  getExpeditionNormalEncounterGold,
} from "./tuning";

function log(message: string): EngineEvent {
  return { type: "LOG", message };
}

function captureEncounterDeckCardIds(state: EngineState): Record<string, Array<string | null>> {
  const cardIdByInstanceId = new Map(state.inventory.map((card) => [card.id, card.cardId]));
  return Object.fromEntries(state.gms.map((gm) => {
    const carriage = state.carriages[gm.carriageIndex];
    const cardIds = Array.from({ length: 5 }, (_, slotIndex) => {
      if (slotIndex === 4) return null;
      const slot = carriage?.deckSlots[slotIndex];
      return slot?.kind === "card" && slot.cardInstanceId ? cardIdByInstanceId.get(slot.cardInstanceId) ?? null : null;
    });
    return [gm.id, cardIds];
  }));
}

function appendDebug(expedition: ExpeditionRunState, message: string): void {
  expedition.debugLog.push({ sequence: expedition.debugLog.length > 0 ? expedition.debugLog.at(-1)!.sequence + 1 : 1, message });
  if (expedition.debugLog.length > 80) expedition.debugLog.splice(0, expedition.debugLog.length - 80);
}

function createNodeRuntime(map: PlayableExpeditionMap): Record<string, ExpeditionNodeRuntimeState> {
  return Object.fromEntries(
    map.nodes.map((node) => [
      node.id,
      {
        foodRemaining: node.foodStockMax,
        visited: node.kind === "start",
        serviceReward: null,
      },
    ]),
  );
}

function mapSeed(runSeed: number, mapIndex: number): number {
  return deriveExpeditionSeed(runSeed, `map-${mapIndex}`);
}

const MAP_CLEAR_UPGRADE_KINDS: readonly ExpeditionUpgradeRewardKind[] = [
  "slot", "freeFirstReroll", "rerollCost", "heal", "gmQuality",
];

function createMapClearUpgradeOffers(
  state: EngineState,
  clearedMapIndex: number,
): ExpeditionUpgradeRewardOffer[] {
  const random = createExpeditionRandom(
    deriveExpeditionSeed(state.expedition!.runSeed, `map-clear-upgrade:${clearedMapIndex}`),
  );
  const eligibleGms = getAllOwnedGms(state).filter((gm) => canApplyRunUpgrade(state, "gmQuality", gm.id));
  const kinds = MAP_CLEAR_UPGRADE_KINDS.filter((kind) =>
    kind === "gmQuality" ? eligibleGms.length > 0 : canApplyRunUpgrade(state, kind),
  );
  for (let index = kinds.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [kinds[index], kinds[swapIndex]] = [kinds[swapIndex]!, kinds[index]!];
  }
  return kinds.slice(0, 3).map((kind) => {
    const gm = kind === "gmQuality"
      ? eligibleGms[Math.floor(random() * eligibleGms.length)]
      : null;
    return {
      id: `map-${clearedMapIndex}-${kind}${gm ? `-${gm.id}` : ""}`,
      kind,
      ...(gm ? { gmId: gm.id } : {}),
    };
  });
}

function hasPendingMapClearReward(state: EngineState): boolean {
  return !!state.expedition?.pendingMapClearUpgradeReward;
}

function discoverAround(map: PlayableExpeditionMap, nodeId: string, discovered: Set<string>): void {
  discovered.add(nodeId);
  const directEdges = getPlayableAdjacentEdges(map, nodeId);
  const directIds: string[] = [];
  for (const edge of directEdges) {
    const directId = getEdgeDestination(edge, nodeId);
    if (!directId) continue;
    directIds.push(directId);
    discovered.add(directId);
  }
  for (const directId of directIds) {
    for (const edge of getPlayableAdjacentEdges(map, directId)) {
      const secondId = getEdgeDestination(edge, directId);
      if (secondId) discovered.add(secondId);
    }
  }
}

function createNodeRewardSnapshot(state: EngineState): RewardState | null {
  const rewardState = enterReward({
    ...state,
    phase: "camp",
    wave: 1,
    subBattleIndex: 0,
    lastClearedWave: null,
    reward: null,
  }).state;
  return rewardState.reward;
}

function enterNodeInPlace(state: EngineState, nodeId: string): void {
  const expedition = state.expedition;
  if (!expedition) return;
  const node = expedition.map.nodes.find((candidate) => candidate.id === nodeId);
  const runtime = expedition.nodeRuntimeById[nodeId];
  if (!node || !runtime) return;
  expedition.currentNodeId = nodeId;
  runtime.visited = true;
  const discovered = new Set(expedition.discoveredNodeIds);
  discoverAround(expedition.map, nodeId, discovered);
  expedition.discoveredNodeIds = [...discovered];
  if (node.kind === "normal" && !runtime.serviceReward) runtime.serviceReward = createNodeRewardSnapshot(state);
  state.reward = node.kind === "normal" ? runtime.serviceReward : null;
  state.phase = "expedition";
  state.battleStatus = "ended";
  state.enemyUnits = [];
  if (node.kind === "rest") {
    const recovery = fullyRecoverExpeditionRosterInPlace(state);
    appendDebug(expedition, `Rest auto recovery at ${node.id}: +${recovery.hp} HP / +${recovery.mp} MP`);
  }
}

export function startExpeditionRun(state: EngineState, seed: number): EngineState {
  const next = cloneEngineState(state);
  const runSeed = seed >>> 0;
  const mapIndex = 1;
  const map = generatePlayableExpeditionMap(mapSeed(runSeed, mapIndex));
  const startNode = map.nodes.find((node) => node.kind === "start");
  if (!startNode) throw new Error("Expedition map is missing Start.");
  const startFood = START_FOOD + getLeaderExpeditionStartFoodAdd(next);
  next.runMode = "expedition";
  next.reserveGms = [];
  syncOwnedGmIdsInPlace(next);
  next.phase = "expedition";
  next.battleStatus = "ended";
  next.reward = null;
  next.enemyUnits = [];
  next.expedition = {
    runSeed,
    mapIndex,
    map,
    currentNodeId: startNode.id,
    food: startFood,
    nodeRuntimeById: createNodeRuntime(map),
    discoveredNodeIds: [],
    pendingTraversal: null,
    runtimeRngCounter: 0,
    traversalCount: 0,
    encounterCount: 0,
    backtrackCount: 0,
    bossClearCount: 0,
    carriageCapClearBonus: 0,
    pendingMapClearUpgradeReward: null,
    pendingVictoryResult: null,
    debugLog: [],
  };
  enterNodeInPlace(next, startNode.id);
  appendDebug(next.expedition, `Run seed=${runSeed}; Map 1 started at ${startNode.id}; Food=${startFood}`);
  return next;
}

export function getCurrentExpeditionService(state: EngineState): ExpeditionServiceKind | null {
  const expedition = state.expedition;
  if (!expedition) return null;
  return expedition.map.nodes.find((node) => node.id === expedition.currentNodeId)?.serviceKind ?? null;
}

export function syncCurrentExpeditionNodeReward(state: EngineState): EngineState {
  if (state.runMode !== "expedition" || state.phase !== "expedition" || !state.expedition) return state;
  const runtime = state.expedition.nodeRuntimeById[state.expedition.currentNodeId];
  if (runtime) runtime.serviceReward = state.reward;
  return state;
}

export function swapExpeditionCompanion(
  state: EngineState,
  activeIndex: number,
  reserveGmId: string,
): StepResult {
  if (state.runMode !== "expedition" || state.phase !== "expedition" || state.battleStatus !== "ended") {
    return { state, events: [log("Companion swap rejected: Expedition must be out of battle")] };
  }
  if (state.gms.length > 3) {
    return { state, events: [log("Companion swap rejected: Active Party exceeds three slots")] };
  }
  if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= state.gms.length) {
    return { state, events: [log("Companion swap rejected: invalid Active slot")] };
  }
  const reserveIndex = state.reserveGms.findIndex((gm) => gm.id === reserveGmId);
  if (reserveIndex < 0) {
    return { state, events: [log("Companion swap rejected: Reserve Companion not found")] };
  }
  const reserveGm = state.reserveGms[reserveIndex]!;
  if (state.gms.some((gm, index) => index !== activeIndex && gm.baseId === reserveGm.baseId)) {
    return { state, events: [log("Companion swap rejected: duplicate Companion ownership")] };
  }
  const next = cloneEngineState(state);
  const outgoing = resetGmBattleTransients(next.gms[activeIndex]!);
  const incoming = resetGmBattleTransients(next.reserveGms[reserveIndex]!);
  outgoing.slot = 0;
  outgoing.carriageIndex = -1;
  next.gms[activeIndex] = incoming;
  next.reserveGms[reserveIndex] = outgoing;
  normalizeGmCarriageBindings(next);
  syncOwnedGmIdsInPlace(next);
  return {
    state: next,
    events: [log(`Companion swap: Active #${activeIndex + 1} ${outgoing.name} -> ${incoming.name}; Carriage retained`)],
  };
}

function syntheticNormalWave(mapIndex: number, destinationDepth: number, danger: number): number {
  return Math.max(
    1,
    1 + (mapIndex - 1) * EXPEDITION_NORMAL_MAP_WAVE_STEP + Math.floor(destinationDepth / 2) + Math.floor((danger - 1) / 2),
  );
}

function prepareBattleInPlace(state: EngineState, pending: NonNullable<ExpeditionRunState["pendingTraversal"]>): void {
  const expedition = state.expedition;
  if (!expedition) return;
  const boss = pending.kind === "bossChallenge";
  const syntheticWave = boss
    ? EXPEDITION_BOSS_BASE_WAVE + (expedition.mapIndex - 1) * EXPEDITION_BOSS_MAP_WAVE_STEP
    : pending.syntheticWave;
  const battleTier = boss ? "boss" : "normal";
  const destinationNode = expedition.map.nodes.find((node) => node.id === pending.destinationNodeId);
  state.phase = "run";
  state.battleStatus = "idle";
  state.encounterId += 1;
  state.wave = syntheticWave;
  state.subBattleIndex = 0;
  state.battlesThisWave = 1;
  state.isBossWave = boss;
  state.battleTier = battleTier;
  state.reward = null;
  const encounterSeed = deriveExpeditionSeed(expedition.runSeed, `enemy-${state.encounterId}-${pending.kind}`);
  const generated = boss
    ? generateExpeditionBoss({
        mapIndex: expedition.mapIndex,
        syntheticWave,
        waveBudgetMultiplier: state.enemyWaveBudgetMultiplier,
      })
    : generateExpeditionNormalEncounter({
        mapIndex: expedition.mapIndex,
        destinationDepth: destinationNode?.mapDepth ?? 0,
        danger: pending.danger,
        seed: encounterSeed,
        syntheticWave,
        waveBudgetMultiplier: state.enemyWaveBudgetMultiplier,
      });
  state.encounterWaveBudget = generated.totalHp;
  state.encounterSubBudget = generated.totalHp;
  state.enemyUnits = generated.enemyUnits.map((enemy, index) => ({
    ...enemy,
    unitId: `exp-${state.encounterId}-${index}-${enemy.unitId}`,
  }));
  state.gms = state.gms.map((gm) => ({
    ...gm,
    ct: 0,
    alive: gm.hp > 0,
    participating: gm.hp > 0,
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    atkDebuffRateUntilAct: 0,
    defDebuffDeltaUntilAct: 0,
    bossSourceAtkDebuffRate: 0,
    bossSourceAtkDebuffEnemyId: null,
    bossSourceDefDebuffRate: 0,
    bossSourceDefDebuffEnemyId: null,
    ailment: null,
    bind: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    stageContributions: createEmptyStageContributions(),
    skipNextAct: false,
  }));
  state.carriages = state.carriages.map((carriage) => ({
    ...carriage,
    slotPointer: 0,
    deckCycle: 0,
    slots: [...carriage.slots] as typeof carriage.slots,
    deckSlots: createDeckSlotsFromSlots([...carriage.slots] as typeof carriage.slots),
  }));
  normalizeGmCarriageBindings(state);
  state.battleWaveMetrics = createBattleWaveMetricsState(state);
  appendDebug(
    expedition,
    `Expedition enemy staging encounterId=${state.encounterId}, mapIndex=${expedition.mapIndex}, kind=${boss ? "boss" : "normal"}, syntheticWave=${syntheticWave}, enemyCount=${generated.enemyUnits.length}, archetypes=${generated.archetypes.join("/")}, totalHp=${generated.totalHp}, offenseMul=${generated.offenseMul.toFixed(3)}, defenseMul=${generated.defenseMul.toFixed(3)}, spdMul=${generated.spdMul.toFixed(3)}, danger=${pending.danger}`,
  );
}

export function travelExpedition(state: EngineState, edgeId: string): StepResult {
  if (state.phase !== "expedition" || !state.expedition) return { state, events: [] };
  if (hasPendingMapClearReward(state)) return { state, events: [log("Expedition action rejected: choose the Map clear bonus first")] };
  const next = cloneEngineState(state);
  const expedition = next.expedition!;
  const edge = expedition.map.edges.find((candidate) => candidate.id === edgeId);
  const destinationNodeId = edge ? getEdgeDestination(edge, expedition.currentNodeId) : null;
  if (!edge || !destinationNodeId) return { state, events: [log(`Expedition travel rejected: edge ${edgeId} is not adjacent`)] };

  const currentNode = expedition.map.nodes.find((node) => node.id === expedition.currentNodeId);
  const destinationNode = expedition.map.nodes.find((node) => node.id === destinationNodeId);
  if (!currentNode || !destinationNode) return { state, events: [log("Expedition travel rejected: node missing")] };
  const currentRuntime = expedition.nodeRuntimeById[expedition.currentNodeId];
  if (currentRuntime) currentRuntime.serviceReward = next.reward;

  const travelCost = getExpeditionTravelCostPreview(expedition.food, edge.distance);
  const { foodBefore, shortage } = travelCost;
  expedition.food = travelCost.foodAfter;
  let marchDamage = 0;
  if (shortage > 0) {
    next.gms = next.gms.map((gm) => {
      if (!gm.alive || gm.hp <= 0) return gm;
      const damage = Math.min(gm.hp, Math.ceil(gm.hpMax * travelCost.shortageHpRatio));
      marchDamage += damage;
      const hp = Math.max(0, gm.hp - damage);
      return { ...gm, hp, alive: hp > 0, participating: hp > 0 };
    });
    next.reserveGms = next.reserveGms.map((gm) => {
      if (!gm.alive || gm.hp <= 0) return gm;
      const damage = Math.min(gm.hp, Math.ceil(gm.hpMax * travelCost.shortageHpRatio));
      marchDamage += damage;
      const hp = Math.max(0, gm.hp - damage);
      return { ...gm, hp, alive: hp > 0, participating: false };
    });
  }
  expedition.traversalCount += 1;
  if (destinationNode.mapDepth < currentNode.mapDepth) expedition.backtrackCount += 1;

  const isBossApproach = destinationNode.kind === "boss";
  const encounterChance = getExpeditionTraversalEncounterChance(edge, destinationNode);
  const encounterSequence = expedition.runtimeRngCounter;
  const encounterRoll = createExpeditionRandom(deriveExpeditionSeed(expedition.runSeed, `encounter-${encounterSequence}`))();
  expedition.runtimeRngCounter += 1;
  const encounterHit = encounterRoll < encounterChance;
  const debugMessage = `edge=${edge.id} ${currentNode.id}->${destinationNode.id}; distance=${edge.distance}; danger=${edge.danger}; Food ${foodBefore}->${expedition.food}; shortage=${shortage}; marchDamage=${marchDamage}; chance=${encounterChance.toFixed(2)}; roll=${encounterRoll.toFixed(4)}; ${encounterHit ? "HIT" : "MISS"}; bossApproach=${isBossApproach}`;
  appendDebug(expedition, debugMessage);
  const events: EngineEvent[] = [
    {
      type: "EXPEDITION_TRAVERSED",
      edgeId: edge.id,
      fromNodeId: currentNode.id,
      destinationNodeId: destinationNode.id,
      distance: edge.distance,
      danger: edge.danger,
      foodBefore,
      foodAfter: expedition.food,
      shortage,
      marchDamage,
      encounterChance,
      encounterRoll,
      encounterHit,
    },
    log(debugMessage),
  ];

  if (!next.gms.some((gm) => gm.alive && gm.hp > 0)) {
    next.phase = "result";
    next.battleStatus = "ended";
    next.resultSummary.outcome = "defeated";
    events.push({ type: "GAME_OVER", wave: next.wave, subBattleIndex: next.subBattleIndex }, log("All GMs fell during a forced march"));
    return { state: next, events };
  }

  if (!encounterHit) {
    expedition.pendingTraversal = null;
    enterNodeInPlace(next, destinationNodeId);
    events.push({ type: "EXPEDITION_NODE_ARRIVED", mapIndex: expedition.mapIndex, nodeId: destinationNodeId });
    return { state: next, events };
  }

  expedition.encounterCount += 1;
  expedition.pendingTraversal = {
    kind: "edgeEncounter",
    edgeId: edge.id,
    fromNodeId: currentNode.id,
    destinationNodeId,
    danger: edge.danger,
    distance: edge.distance,
    syntheticWave: syntheticNormalWave(expedition.mapIndex, destinationNode.depth, edge.danger),
  };
  prepareBattleInPlace(next, expedition.pendingTraversal);
  events.push({
    type: "BATTLE_ENCOUNTER_STARTED",
    encounterId: next.encounterId,
    encounterKind: "normal",
    visualStart: captureBattleUnitVisualSnapshot(next),
    deckCardIdsByGm: captureEncounterDeckCardIds(next),
  });
  events.push(log(`Expedition encounter ${expedition.encounterCount} started`));
  return { state: next, events };
}

export function buyExpeditionFood(state: EngineState, amount: number | "max"): StepResult {
  if (state.phase !== "expedition" || !state.expedition) return { state, events: [] };
  if (hasPendingMapClearReward(state)) return { state, events: [log("Expedition action rejected: choose the Map clear bonus first")] };
  const next = cloneEngineState(state);
  const expedition = next.expedition!;
  const node = expedition.map.nodes.find((candidate) => candidate.id === expedition.currentNodeId);
  const runtime = expedition.nodeRuntimeById[expedition.currentNodeId];
  if (!node || (node.kind !== "normal" && node.kind !== "rest") || !runtime) {
    return { state, events: [log("Food is unavailable at this node")] };
  }
  const requested = amount === "max" ? runtime.foodRemaining : Math.max(0, Math.floor(amount));
  const affordable = Math.floor(next.gold / FOOD_PRICE_PER_UNIT);
  const purchased = Math.min(requested, runtime.foodRemaining, affordable);
  if (purchased <= 0) {
    const reason = runtime.foodRemaining <= 0 ? "Node stock is empty" : `Not enough Gold (${FOOD_PRICE_PER_UNIT}G needed)`;
    return { state, events: [log(`Food purchase rejected: ${reason}`)] };
  }
  const goldSpent = purchased * FOOD_PRICE_PER_UNIT;
  runtime.foodRemaining -= purchased;
  expedition.food += purchased;
  next.gold -= goldSpent;
  appendDebug(expedition, `Food +${purchased} at ${node.id}; stock=${runtime.foodRemaining}; Gold -${goldSpent}`);
  return {
    state: next,
    events: [{ type: "EXPEDITION_FOOD_PURCHASED", nodeId: node.id, amount: purchased, goldSpent }, log(`Food +${purchased} (-${goldSpent}G)`)],
  };
}

export function fullyRecoverExpeditionRosterInPlace(state: EngineState): { hp: number; mp: number } {
  let hp = 0;
  let mp = 0;
  state.gms = state.gms.map((gm) => {
    hp += Math.max(0, gm.hpMax - gm.hp);
    mp += Math.max(0, gm.mpMax - gm.mp);
    return { ...gm, hp: gm.hpMax, mp: gm.mpMax, alive: true, participating: true };
  });
  state.reserveGms = state.reserveGms.map((gm) => {
    hp += Math.max(0, gm.hpMax - gm.hp);
    mp += Math.max(0, gm.mpMax - gm.mp);
    return { ...gm, hp: gm.hpMax, mp: gm.mpMax, alive: true, participating: false };
  });
  return { hp, mp };
}

export function restAtExpeditionNode(state: EngineState): StepResult {
  if (state.phase !== "expedition" || !state.expedition || getCurrentExpeditionService(state) !== "rest") return { state, events: [] };
  if (hasPendingMapClearReward(state)) return { state, events: [log("Expedition action rejected: choose the Map clear bonus first")] };
  const next = cloneEngineState(state);
  const { hp, mp } = fullyRecoverExpeditionRosterInPlace(next);
  appendDebug(next.expedition!, `Rest at ${next.expedition!.currentNodeId}; HP +${hp}; MP +${mp}`);
  return { state: next, events: [log(`Rest full recovery: +${hp} HP / +${mp} MP`)] };
}

export function challengeExpeditionBoss(state: EngineState): StepResult {
  if (state.phase !== "expedition" || !state.expedition) return { state, events: [] };
  if (hasPendingMapClearReward(state)) return { state, events: [log("Expedition action rejected: choose the Map clear bonus first")] };
  const next = cloneEngineState(state);
  const expedition = next.expedition!;
  const node = expedition.map.nodes.find((candidate) => candidate.id === expedition.currentNodeId);
  if (node?.kind !== "boss") return { state, events: [log("Boss challenge is only available at the Boss Node")] };
  if (!next.gms.some((gm) => gm.alive && gm.hp > 0)) return { state, events: [log("Boss challenge rejected: all GMs are down")] };
  expedition.pendingTraversal = {
    kind: "bossChallenge",
    edgeId: null,
    fromNodeId: node.id,
    destinationNodeId: node.id,
    danger: 5,
    distance: 0,
    syntheticWave: EXPEDITION_BOSS_BASE_WAVE + (expedition.mapIndex - 1) * EXPEDITION_BOSS_MAP_WAVE_STEP,
  };
  prepareBattleInPlace(next, expedition.pendingTraversal);
  return {
    state: next,
    events: [
      {
        type: "BATTLE_ENCOUNTER_STARTED",
        encounterId: next.encounterId,
        encounterKind: "boss",
        visualStart: captureBattleUnitVisualSnapshot(next),
        deckCardIdsByGm: captureEncounterDeckCardIds(next),
      },
      log(`Boss challenge started for Map ${expedition.mapIndex}`),
    ],
  };
}

export function getExpeditionEncounterHealRatio(state: Pick<EngineState, "interBattleHealUpgradeLevel">): number {
  return Math.max(0, Math.min(3, Math.floor(state.interBattleHealUpgradeLevel))) * 0.05;
}

export function applyExpeditionEncounterVictoryHeal(state: EngineState): number {
  const ratio = getExpeditionEncounterHealRatio(state);
  if (ratio <= 0) return 0;
  let total = 0;
  state.gms = state.gms.map((gm) => {
    if (!gm.alive || gm.hp <= 0 || gm.hp >= gm.hpMax) return gm;
    const amount = Math.min(gm.hpMax - gm.hp, Math.floor(gm.hpMax * ratio));
    total += amount;
    return amount > 0 ? { ...gm, hp: gm.hp + amount } : gm;
  });
  return total;
}

export function selectExpeditionMapClearUpgrade(state: EngineState, offerId: string): StepResult {
  if (state.phase !== "expedition" || !state.expedition?.pendingMapClearUpgradeReward) {
    return { state, events: [] };
  }
  const offer = state.expedition.pendingMapClearUpgradeReward.offers.find((candidate) => candidate.id === offerId);
  if (!offer) return { state, events: [log("Map clear upgrade rejected: invalid offer")] };
  const next = cloneEngineState(state);
  const level = applyRunUpgradeEffectInPlace(next, offer.kind, offer.gmId);
  if (level === null) return { state, events: [log("Map clear upgrade rejected: offer is no longer applicable")] };
  next.expedition!.pendingMapClearUpgradeReward = null;
  if (offer.kind !== "gmQuality") {
    const summary = next.resultSummary.shop.upgrades[offer.kind];
    summary.currentLevel = level;
  }
  const target = offer.gmId ? findOwnedGm(next, offer.gmId)?.name : null;
  appendDebug(next.expedition!, `Map clear bonus selected: ${offer.kind}${target ? ` (${target})` : ""}; level=${level}; free`);
  return { state: next, events: [log(`Map clear bonus applied: ${offer.kind}${target ? ` (${target})` : ""} Lv${level} (free)`)] };
}

export function completeExpeditionBattleVictory(state: EngineState): StepResult {
  if (state.runMode !== "expedition" || state.phase !== "expedition" || !state.expedition?.pendingTraversal) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  const expedition = next.expedition!;
  const pending = expedition.pendingTraversal!;
  if (pending.kind === "edgeEncounter") {
    const goldAward = getExpeditionNormalEncounterGold(expedition.mapIndex);
    next.gold += goldAward;
    const healed = applyExpeditionEncounterVictoryHeal(next);
    expedition.pendingTraversal = null;
    enterNodeInPlace(next, pending.destinationNodeId);
    expedition.pendingVictoryResult = {
      kind: "normal",
      mapIndex: expedition.mapIndex,
      goldAward,
      fullRecovery: false,
      carriageCapIncrease: 0,
    };
    appendDebug(expedition, `Encounter won; +${goldAward}G; Field recovery +${healed} HP; arrived ${pending.destinationNodeId}`);
    return {
      state: next,
      events: [
        log(`Expedition encounter reward +${goldAward}G`),
        ...(healed > 0 ? [log(`Field recovery: +${healed} HP total`)] : []),
        { type: "EXPEDITION_NODE_ARRIVED", mapIndex: expedition.mapIndex, nodeId: pending.destinationNodeId },
      ],
    };
  }

  const clearedMapIndex = expedition.mapIndex;
  const goldAward = getExpeditionBossClearGold(clearedMapIndex);
  next.gold += goldAward;
  const recovery = fullyRecoverExpeditionRosterInPlace(next);
  const leaderFoodBonus = getLeaderExpeditionMapClearFoodAdd(next);
  expedition.food += leaderFoodBonus;
  const capIncrease = getExpeditionCapClearIncrease(clearedMapIndex);
  if (capIncrease > 0) {
    expedition.carriageCapClearBonus = Math.max(0, Math.floor(expedition.carriageCapClearBonus ?? 0)) + capIncrease;
    const upgradedCap = getLeaderCarriageCap(next);
    next.carriages.forEach((carriage) => { carriage.weightCap = upgradedCap; });
  }
  const offers = createMapClearUpgradeOffers(next, clearedMapIndex);
  const nextMapIndex = clearedMapIndex + 1;
  const map = generatePlayableExpeditionMap(mapSeed(expedition.runSeed, nextMapIndex));
  const startNode = map.nodes.find((node) => node.kind === "start");
  if (!startNode) throw new Error("Next Expedition map is missing Start.");
  next.expedition = {
    ...expedition,
    mapIndex: nextMapIndex,
    map,
    currentNodeId: startNode.id,
    nodeRuntimeById: createNodeRuntime(map),
    discoveredNodeIds: [],
    pendingTraversal: null,
    bossClearCount: expedition.bossClearCount + 1,
    pendingMapClearUpgradeReward: offers.length > 0 ? { clearedMapIndex, offers } : null,
    pendingVictoryResult: {
      kind: "boss",
      mapIndex: clearedMapIndex,
      goldAward,
      fullRecovery: true,
      carriageCapIncrease: capIncrease,
    },
  };
  enterNodeInPlace(next, startNode.id);
  appendDebug(next.expedition, `Map ${clearedMapIndex} cleared; +${goldAward}G; Party full recovery +${recovery.hp} HP / +${recovery.mp} MP; Leader Food +${leaderFoodBonus}; Carriage CAP +${capIncrease}; Map ${nextMapIndex} started; Food=${next.expedition.food}`);
  return {
    state: next,
    events: [
      { type: "EXPEDITION_MAP_CLEARED", clearedMapIndex, nextMapIndex },
      log(`Expedition Map ${clearedMapIndex} cleared (+${goldAward}G); Party full recovery${capIncrease > 0 ? `; Carriage CAP +${capIncrease}` : ""}; Map ${nextMapIndex} started`),
    ],
  };
}

export function continueExpeditionVictoryResult(state: EngineState): StepResult {
  if (state.runMode !== "expedition" || state.phase !== "expedition" || !state.expedition?.pendingVictoryResult) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  next.expedition!.pendingVictoryResult = null;
  return { state: next, events: [log("Expedition Victory Result acknowledged")] };
}
