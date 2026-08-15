import type { CardJob, CardRole, DeckSlot } from "@/engine/types";

export interface AttTailBuffProfile {
  run2: number;
  run3: number;
  run4Plus: number;
}

export const DEFAULT_ATT_TAIL_BUFF_PROFILE: AttTailBuffProfile = {
  run2: 1.1,
  run3: 1.2,
  run4Plus: 1.3,
};

function tailMultiplierForRunLength(runLength: number, profile: AttTailBuffProfile): number {
  if (runLength === 2) {
    return profile.run2;
  }
  if (runLength === 3) {
    return profile.run3;
  }
  return profile.run4Plus;
}

export function computeAttAdjacencyTailBuff(
  deckCardIds: Array<string | null | undefined>,
  getCardRole: (cardId: string) => CardRole | null | undefined,
  profile: AttTailBuffProfile = DEFAULT_ATT_TAIL_BUFF_PROFILE,
): number[] {
  const multipliers = new Array(deckCardIds.length).fill(1);

  let currentRunId: string | null = null;
  let runLength = 0;
  let runEnd = -1;

  const flushRun = () => {
    if (!currentRunId || runLength < 2 || runEnd < 0) {
      return;
    }
    multipliers[runEnd] = tailMultiplierForRunLength(runLength, profile);
  };

  for (let i = 0; i < deckCardIds.length; i += 1) {
    const cardId = deckCardIds[i] ?? null;
    const role = cardId ? getCardRole(cardId) : null;
    if (role === "atk" && cardId === currentRunId) {
      runLength += 1;
      runEnd = i;
      continue;
    }

    flushRun();

    if (role === "atk" && cardId) {
      currentRunId = cardId;
      runLength = 1;
      runEnd = i;
      continue;
    }

    currentRunId = null;
    runLength = 0;
    runEnd = -1;
  }

  flushRun();
  return multipliers;
}

export function computeAttSameIdRunMax(
  deckCardIds: Array<string | null | undefined>,
  getCardRole: (cardId: string) => CardRole | null | undefined,
): number {
  let currentRunId: string | null = null;
  let runLength = 0;
  let runMax = 0;

  for (let i = 0; i < deckCardIds.length; i += 1) {
    const cardId = deckCardIds[i] ?? null;
    const role = cardId ? getCardRole(cardId) : null;
    if (role === "atk" && cardId) {
      if (cardId === currentRunId) {
        runLength += 1;
      } else {
        currentRunId = cardId;
        runLength = 1;
      }
      if (runLength > runMax) {
        runMax = runLength;
      }
      continue;
    }

    currentRunId = null;
    runLength = 0;
  }

  return runMax;
}

export interface JobChainSlotView {
  kind: "card" | "wait";
  job: CardJob | null;
  available: boolean;
  cardId: string | null;
  cardRank: number;
  chainGroupId: string | null;
}

export interface JobChainResult {
  chainLen: number;
  tier: 1 | 2 | 3 | 4;
  sumRank: number;
  blockLen: number;
  usedSlotIndices: number[];
  blockSlotIndices: number[];
  job: CardJob | null;
  isBlockHead: boolean;
  isUltimateChain: boolean;
}

export function computeJobChain(slots: JobChainSlotView[], slotIndex: number): JobChainResult {
  if (slotIndex < 0 || slotIndex >= slots.length) {
    return {
      chainLen: 0,
      tier: 1,
      sumRank: 0,
      blockLen: 0,
      usedSlotIndices: [],
      blockSlotIndices: [],
      job: null,
      isBlockHead: false,
      isUltimateChain: false,
    };
  }
  const center = slots[slotIndex];
  if (!center || center.kind !== "card" || !center.available || !center.job) {
    return {
      chainLen: 0,
      tier: 1,
      sumRank: 0,
      blockLen: 0,
      usedSlotIndices: [],
      blockSlotIndices: [],
      job: null,
      isBlockHead: false,
      isUltimateChain: false,
    };
  }
  const job = center.job;
  const blockSlotIndices = [slotIndex];

  for (let i = slotIndex - 1; i >= 0 && blockSlotIndices.length < 4; i -= 1) {
    const slot = slots[i];
    if (!slot || slot.kind !== "card" || !slot.available || slot.job !== job) {
      break;
    }
    blockSlotIndices.unshift(i);
  }
  for (let i = slotIndex + 1; i < slots.length && blockSlotIndices.length < 4; i += 1) {
    const slot = slots[i];
    if (!slot || slot.kind !== "card" || !slot.available || slot.job !== job) {
      break;
    }
    blockSlotIndices.push(i);
  }

  const blockLen = blockSlotIndices.length;
  const isBlockHead = blockSlotIndices[0] === slotIndex;
  const sumRank = blockSlotIndices.reduce((sum, index) => {
    const rank = Math.max(1, Math.min(4, Math.floor(slots[index]?.cardRank ?? 1)));
    return sum + rank;
  }, 0);
  const chainGroupId = center.chainGroupId;
  const isUltimateChain =
    isBlockHead &&
    blockLen === 4 &&
    !!chainGroupId &&
    blockSlotIndices.every((index) => slots[index]?.chainGroupId === chainGroupId);

  let tier: 1 | 2 | 3 | 4 = 1;
  if (isBlockHead) {
    if (isUltimateChain) {
      tier = 4;
    } else if (blockLen !== 4) {
      tier = Math.max(1, Math.min(3, sumRank)) as 1 | 2 | 3;
    }
  }

  const usedSlotIndices = tier >= 2 ? blockSlotIndices : [slotIndex];

  return {
    chainLen: tier,
    tier,
    sumRank,
    blockLen,
    usedSlotIndices,
    blockSlotIndices,
    job,
    isBlockHead,
    isUltimateChain,
  };
}

const CARD_RANK_PATTERN = /_rank([1-4])$/;

export function extractCardRank(cardId: string | null | undefined): number {
  if (!cardId) {
    return 1;
  }
  const match = cardId.match(CARD_RANK_PATTERN);
  if (!match) {
    return 1;
  }
  const rank = Number.parseInt(match[1] ?? "1", 10);
  if (!Number.isFinite(rank)) {
    return 1;
  }
  return Math.max(1, Math.min(4, rank));
}

export function extractCardChainGroupId(cardId: string | null | undefined): string | null {
  if (!cardId) {
    return null;
  }
  return cardId.replace(CARD_RANK_PATTERN, "");
}

export function applyChainConsumption(
  carriage: { deckSlots: DeckSlot[]; deckCycle: number },
  usedSlotIndices: number[],
): number {
  const consumedUntilCycle = Math.max(0, Math.floor(carriage.deckCycle)) + 1;
  for (const slotIndex of usedSlotIndices) {
    if (slotIndex < 0 || slotIndex >= carriage.deckSlots.length) {
      continue;
    }
    const slot = carriage.deckSlots[slotIndex];
    if (!slot || slot.kind !== "card") {
      continue;
    }
    slot.consumedUntilCycle = consumedUntilCycle;
  }
  return consumedUntilCycle;
}
