import { extractCardChainGroupId, extractCardRank } from "@/engine/combo";
import { CARD_DEFS } from "@/engine/content/cards";
import { calcDeckWeight, computeCampCapBreakdown, getCardInstanceWeight, getGmUnitWeight } from "@/engine/weight";
import type { CardInstance, CardJob, CardRole, EngineState } from "@/engine/types";

type FinalLoadoutSource = Pick<EngineState, "gms" | "carriages" | "inventory">;

export type FinalLoadoutCardView = {
  cardInstanceId: string;
  cardId: string;
  name: string;
  rank: number;
  chainGroup: string | null;
  weight: number;
  job: CardJob | null;
  role: CardRole | null;
};

export type FinalLoadoutSlotView =
  | {
      slotIndex: number;
      empty: true;
      card: null;
    }
  | {
      slotIndex: number;
      empty: false;
      card: FinalLoadoutCardView;
    };

export type FinalLoadoutGmView = {
  gmId: string;
  gmName: string;
  carriageId: string | null;
  usedCap: number;
  maxCap: number;
  slots: FinalLoadoutSlotView[];
};

export type FinalLoadoutViewModel = {
  totalUsedCap: number;
  totalCap: number;
  gmRows: FinalLoadoutGmView[];
  unequippedInventory: FinalLoadoutCardView[];
};

function buildCardView(instance: CardInstance): FinalLoadoutCardView {
  const def = CARD_DEFS[instance.cardId];
  return {
    cardInstanceId: instance.id,
    cardId: instance.cardId,
    name: def?.name ?? instance.cardId,
    rank: extractCardRank(instance.cardId),
    chainGroup: extractCardChainGroupId(instance.cardId),
    weight: getCardInstanceWeight(instance),
    job: def?.job ?? instance.job ?? null,
    role: def?.role ?? instance.role ?? null,
  };
}

function buildSlotView(slotIndex: number, instance: CardInstance | null): FinalLoadoutSlotView {
  if (!instance) {
    return {
      slotIndex,
      empty: true,
      card: null,
    };
  }
  return {
    slotIndex,
    empty: false,
    card: buildCardView(instance),
  };
}

export function buildFinalLoadoutViewModel(state: FinalLoadoutSource): FinalLoadoutViewModel {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card]));
  const equippedIds = new Set(
    state.carriages.flatMap((carriage) => carriage.slots.filter((slot): slot is string => typeof slot === "string" && slot.length > 0)),
  );
  const capBreakdown = computeCampCapBreakdown(state);

  return {
    totalUsedCap: capBreakdown.used,
    totalCap: capBreakdown.cap,
    gmRows: state.gms.map((gm) => {
      const carriage = state.carriages[gm.carriageIndex] ?? null;
      const slots = Array.from({ length: 4 }, (_, slotIndex) => {
        const instanceId = carriage?.slots[slotIndex] ?? null;
        return buildSlotView(slotIndex, instanceId ? (inventoryById.get(instanceId) ?? null) : null);
      });
      return {
        gmId: gm.id,
        gmName: gm.name,
        carriageId: carriage?.id ?? null,
        usedCap: getGmUnitWeight(gm) + calcDeckWeight(state, carriage?.slots ?? []),
        maxCap: carriage ? Math.max(0, carriage.weightCap) : 0,
        slots,
      };
    }),
    unequippedInventory: state.inventory.filter((card) => !equippedIds.has(card.id)).map(buildCardView),
  };
}
