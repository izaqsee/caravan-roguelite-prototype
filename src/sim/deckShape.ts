import { computeAttAdjacencyTailBuff } from "../engine/combo";
import { CARD_DEFS } from "../engine/content/cards";
import type { CardJob, CardRole, EngineState } from "../engine/types";

type DeckSlots = Array<Array<string | null>>;

export interface DeckShapeSnapshot {
  totalFilled: number;
  roleCounts: Record<CardRole, number>;
  roleCoverage: number;
  fillRatio: number;
  sameIdAttRunLengths: number[];
  sameIdAttRunMax: number;
  sameJobRunLengths: number[];
  sameJobRunMax: number;
  sameJobChain4Count: number;
  attTailBuffCount: number;
  attTailBuffBonusSum: number;
}

function getCardRole(cardId: string | null): CardRole | null {
  if (!cardId) {
    return null;
  }
  return CARD_DEFS[cardId]?.role ?? null;
}

function getCardJob(cardId: string | null): CardJob | null {
  if (!cardId) {
    return null;
  }
  return CARD_DEFS[cardId]?.job ?? null;
}

function getCardWeight(cardId: string | null): number {
  if (!cardId) {
    return 0;
  }
  return Math.max(0, CARD_DEFS[cardId]?.weight ?? 0);
}

function buildDeckSlotsFromState(state: EngineState): { deckSlots: DeckSlots; weightCaps: number[] } {
  const inventoryByInstanceId = new Map(state.inventory.map((card) => [card.id, card.cardId] as const));
  const deckSlots: DeckSlots = state.carriages.map((carriage) =>
    carriage.slots.map((instanceId) => (instanceId ? (inventoryByInstanceId.get(instanceId) ?? null) : null)),
  );
  const weightCaps = state.carriages.map((carriage) => Math.max(0, carriage.weightCap));
  return { deckSlots, weightCaps };
}

function computeUsedWeight(deck: Array<string | null>): number {
  return deck.reduce((sum, cardId) => sum + getCardWeight(cardId), 0);
}

function computeSameIdAttRunLengths(deck: Array<string | null>): number[] {
  const runLengths: number[] = [];
  let currentRunId: string | null = null;
  let runLength = 0;
  const flush = () => {
    if (runLength >= 2) {
      runLengths.push(runLength);
    }
  };
  for (const cardId of deck) {
    const role = getCardRole(cardId);
    if (role === "atk" && cardId) {
      if (cardId === currentRunId) {
        runLength += 1;
      } else {
        flush();
        currentRunId = cardId;
        runLength = 1;
      }
      continue;
    }
    flush();
    currentRunId = null;
    runLength = 0;
  }
  flush();
  return runLengths;
}

function computeSameJobRunLengths(deck: Array<string | null>): number[] {
  const runLengths: number[] = [];
  let currentJob: CardJob | null = null;
  let runLength = 0;
  const flush = () => {
    if (runLength >= 2) {
      runLengths.push(runLength);
    }
  };
  for (const cardId of deck) {
    const job = getCardJob(cardId);
    if (job) {
      if (job === currentJob) {
        runLength += 1;
      } else {
        flush();
        currentJob = job;
        runLength = 1;
      }
      continue;
    }
    flush();
    currentJob = null;
    runLength = 0;
  }
  flush();
  return runLengths;
}

function extractFeatures(deckSlots: DeckSlots, weightCaps: number[]): DeckShapeSnapshot {
  const roleCounts: Record<CardRole, number> = { atk: 0, def: 0, heal: 0, arcane: 0, utility: 0 };
  let totalFilled = 0;
  let totalCap = 0;
  let totalUsed = 0;
  const allRunLengths: number[] = [];
  let runMax = 0;
  const allJobRunLengths: number[] = [];
  let sameJobRunMax = 0;
  let sameJobChain4Count = 0;
  let attTailBuffCount = 0;
  let attTailBuffBonusSum = 0;

  deckSlots.forEach((deck, index) => {
    const cap = Math.max(0, weightCaps[index] ?? 0);
    totalCap += cap;
    totalUsed += computeUsedWeight(deck);
    for (const cardId of deck) {
      const role = getCardRole(cardId);
      if (!role) {
        continue;
      }
      totalFilled += 1;
      roleCounts[role] += 1;
    }

    const runLengths = computeSameIdAttRunLengths(deck);
    for (const len of runLengths) {
      allRunLengths.push(len);
      if (len > runMax) {
        runMax = len;
      }
    }

    const sameJobRunLengths = computeSameJobRunLengths(deck);
    for (const len of sameJobRunLengths) {
      allJobRunLengths.push(len);
      if (len > sameJobRunMax) {
        sameJobRunMax = len;
      }
      if (len >= 4) {
        sameJobChain4Count += 1;
      }
    }

    const tailBuff = computeAttAdjacencyTailBuff(deck, (id) => CARD_DEFS[id]?.role ?? null);
    for (const mult of tailBuff) {
      if (mult > 1) {
        attTailBuffCount += 1;
        attTailBuffBonusSum += mult - 1;
      }
    }
  });

  const roleCoverage =
    (roleCounts.atk > 0 ? 1 : 0) +
    (roleCounts.def > 0 ? 1 : 0) +
    (roleCounts.heal > 0 ? 1 : 0) +
    (roleCounts.arcane > 0 ? 1 : 0) +
    (roleCounts.utility > 0 ? 1 : 0);
  const fillRatio = totalCap > 0 ? Math.max(0, Math.min(1, totalUsed / totalCap)) : 0;

  return {
    totalFilled,
    roleCounts,
    roleCoverage,
    fillRatio,
    sameIdAttRunLengths: allRunLengths,
    sameIdAttRunMax: runMax,
    sameJobRunLengths: allJobRunLengths,
    sameJobRunMax,
    sameJobChain4Count,
    attTailBuffCount,
    attTailBuffBonusSum,
  };
}

function computeRoleBalanceScore(features: DeckShapeSnapshot): number {
  if (features.totalFilled <= 0) {
    return 0;
  }
  const attRatio = features.roleCounts.atk / features.totalFilled;
  const defRatio = features.roleCounts.def / features.totalFilled;
  const supportRatio = (features.roleCounts.heal + features.roleCounts.arcane + features.roleCounts.utility) / features.totalFilled;
  const target = { atk: 0.5, def: 0.3, support: 0.2 };
  const error =
    Math.abs(attRatio - target.atk) +
    Math.abs(defRatio - target.def) +
    Math.abs(supportRatio - target.support);
  return features.roleCoverage * 2 - error * 6;
}

function computeRunBonusFromLengths(lengths: number[]): number {
  return lengths.reduce((sum, len) => {
    if (len === 2) {
      return sum + 1;
    }
    if (len === 3) {
      return sum + 2.5;
    }
    return sum + 4;
  }, 0);
}

function computeRunBonus(features: DeckShapeSnapshot): number {
  return computeRunBonusFromLengths(features.sameIdAttRunLengths);
}

function computeFillScore(features: DeckShapeSnapshot): number {
  // Prefer high utilization, but avoid overfitting to exactly 1.0.
  return Math.max(-1, 1 - Math.abs(features.fillRatio - 0.8) * 2);
}

interface QuartermasterShapeWeights {
  sameJobRun: number;
  sameJobChain4: number;
  sameJobMax: number;
  sameIdRun: number;
  tail: number;
  role: number;
  fill: number;
}

function getQuartermasterShapeWeightsForWave(wave: number): QuartermasterShapeWeights {
  // W1-5: prioritize filling capacity while still steering toward same-job blocks.
  if (wave <= 5) {
    return {
      sameJobRun: 2.1,
      sameJobChain4: 8,
      sameJobMax: 1.6,
      sameIdRun: 0.8,
      tail: 6,
      role: 0.5,
      fill: 2.1,
    };
  }
  // W6+: CAP usage still matters, but same-job 4-chain readiness becomes the main shape axis.
  return {
    sameJobRun: 2.8,
    sameJobChain4: 10,
    sameJobMax: 2,
    sameIdRun: 1.1,
    tail: 7,
    role: 0.3,
    fill: 1.1,
  };
}

function computeShapeScoreFromDeck(
  deckSlots: DeckSlots,
  weightCaps: number[],
  leaderId: string | null,
  wave: number,
): number {
  const features = extractFeatures(deckSlots, weightCaps);
  const roleBalance = computeRoleBalanceScore(features);
  const runBonus = computeRunBonus(features);
  const sameJobRunBonus = computeRunBonusFromLengths(features.sameJobRunLengths);
  const fillScore = computeFillScore(features);
  const tailBonus = features.attTailBuffBonusSum;

  if (leaderId === "quartermaster") {
    const weights = getQuartermasterShapeWeightsForWave(wave);
    return (
      sameJobRunBonus * weights.sameJobRun +
      features.sameJobChain4Count * weights.sameJobChain4 +
      features.sameJobRunMax * weights.sameJobMax +
      runBonus * weights.sameIdRun +
      tailBonus * weights.tail +
      roleBalance * weights.role +
      fillScore * weights.fill
    );
  }

  if (leaderId === "coin_savant") {
    return (
      roleBalance * 1.8 +
      fillScore * 1.0 +
      Math.min(features.totalFilled, 10) * 0.1 -
      runBonus * 0.5 +
      tailBonus * 0.5
    );
  }

  // Fallback for other leaders.
  return roleBalance + fillScore + runBonus * 0.8 + tailBonus * 4;
}

function computePlacementDeltaFromDeck(
  deckSlots: DeckSlots,
  weightCaps: number[],
  leaderId: string | null,
  wave: number,
  baseScore: number,
  gmIndex: number,
  slotIndex: number,
  candidateCardId: string,
): number {
  const targetDeck = deckSlots[gmIndex];
  if (!targetDeck || slotIndex < 0 || slotIndex >= targetDeck.length) {
    return Number.NEGATIVE_INFINITY;
  }
  const nextDeckSlots = deckSlots.map((deck, index) => (index === gmIndex ? [...deck] : deck));
  nextDeckSlots[gmIndex][slotIndex] = candidateCardId;
  if (computeUsedWeight(nextDeckSlots[gmIndex]) > (weightCaps[gmIndex] ?? 0)) {
    return Number.NEGATIVE_INFINITY;
  }
  const nextScore = computeShapeScoreFromDeck(nextDeckSlots, weightCaps, leaderId, wave);
  return nextScore - baseScore;
}

export function computeDeckShapeScore(state: EngineState): number {
  const { deckSlots, weightCaps } = buildDeckSlotsFromState(state);
  return computeShapeScoreFromDeck(deckSlots, weightCaps, state.selectedLeaderId ?? null, state.wave);
}

export function computeDeckShapeSnapshot(state: EngineState): DeckShapeSnapshot {
  const { deckSlots, weightCaps } = buildDeckSlotsFromState(state);
  return extractFeatures(deckSlots, weightCaps);
}

export function computeShapeDeltaForPlacement(
  state: EngineState,
  gmIndex: number,
  slotIndex: number,
  candidateCardId: string,
): number {
  return computeShapeDeltaForPlacementWithCapDelta(state, gmIndex, slotIndex, candidateCardId, 0);
}

export function computeShapeDeltaForPlacementWithCapDelta(
  state: EngineState,
  gmIndex: number,
  slotIndex: number,
  candidateCardId: string,
  capDeltaPerCarriage: number,
): number {
  if (!CARD_DEFS[candidateCardId]) {
    return Number.NEGATIVE_INFINITY;
  }
  const { deckSlots, weightCaps } = buildDeckSlotsFromState(state);
  const adjustedWeightCaps = capDeltaPerCarriage === 0 ? weightCaps : weightCaps.map((cap) => Math.max(0, cap + capDeltaPerCarriage));
  const leaderId = state.selectedLeaderId ?? null;
  const wave = state.wave;
  const baseScore = computeShapeScoreFromDeck(deckSlots, adjustedWeightCaps, leaderId, wave);
  return computePlacementDeltaFromDeck(deckSlots, adjustedWeightCaps, leaderId, wave, baseScore, gmIndex, slotIndex, candidateCardId);
}

export function computeBestShapeDeltaForCard(state: EngineState, candidateCardId: string): number {
  if (!CARD_DEFS[candidateCardId] || state.carriages.length === 0) {
    return 0;
  }
  const { deckSlots, weightCaps } = buildDeckSlotsFromState(state);
  const leaderId = state.selectedLeaderId ?? null;
  const wave = state.wave;
  const baseScore = computeShapeScoreFromDeck(deckSlots, weightCaps, leaderId, wave);
  let bestDelta = 0;
  for (let gmIndex = 0; gmIndex < deckSlots.length; gmIndex += 1) {
    const deck = deckSlots[gmIndex];
    for (let slotIndex = 0; slotIndex < deck.length; slotIndex += 1) {
      const delta = computePlacementDeltaFromDeck(
        deckSlots,
        weightCaps,
        leaderId,
        wave,
        baseScore,
        gmIndex,
        slotIndex,
        candidateCardId,
      );
      if (Number.isFinite(delta) && delta > bestDelta) {
        bestDelta = delta;
      }
    }
  }
  return bestDelta;
}
