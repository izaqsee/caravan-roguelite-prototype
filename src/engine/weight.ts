import { CARD_DEFS } from "@/engine/content/cards";
import { applyGmQualityToBase, GM_DEFS } from "@/engine/content/gms";
import type { CarriageState, CardDef, CardInstance, CardRarity, EngineState, GMUnitState } from "@/engine/types";

const RARITY_WEIGHT: Record<CardRarity, number> = {
  C: 1,
  R: 2,
  SR: 3,
  SSR: 4,
};

export interface CampCapBreakdown {
  gmWeightSum: number;
  cardWeightSum: number;
  used: number;
  cap: number;
}

export interface CarriageLoadBreakdown {
  gmWeight: number;
  cardWeight: number;
  used: number;
  cap: number;
}

export interface CapTargetDeckState {
  slots: ReadonlyArray<string | null>;
  cap: number;
  label?: string;
}

export type CapCheckResult =
  | { ok: true; nextWeight: number; cap: number }
  | { ok: false; nextWeight: number; cap: number; reason: string };

export function getCardWeight(card: CardDef): number {
  if (Number.isFinite(card.weight) && card.weight > 0) {
    return card.weight;
  }
  return RARITY_WEIGHT[card.rarity] ?? 1;
}

export function getCardInstanceWeight(instance: CardInstance): number {
  if (Number.isFinite(instance.weight) && instance.weight > 0) {
    return instance.weight;
  }
  const def = CARD_DEFS[instance.cardId];
  if (!def) {
    return 1;
  }
  return getCardWeight(def);
}

function getCardInstanceById(state: Pick<EngineState, "inventory">, cardInstanceId: string) {
  return state.inventory.find((card) => card.id === cardInstanceId) ?? null;
}

export function getCarriageUsedWeight(state: Pick<EngineState, "inventory">, carriage: CarriageState): number {
  return calcDeckWeight(state, carriage.slots);
}

export function getCarriageLoadBreakdown(
  state: Pick<EngineState, "inventory">,
  gm: Pick<GMUnitState, "baseId" | "qualityLevel">,
  carriage: CarriageState,
): CarriageLoadBreakdown {
  const gmWeight = getGmUnitWeight(gm);
  const cardWeight = getCarriageUsedWeight(state, carriage);
  return {
    gmWeight,
    cardWeight,
    used: gmWeight + cardWeight,
    cap: carriage.weightCap,
  };
}

export function calcDeckWeight(
  state: Pick<EngineState, "inventory">,
  slots: ReadonlyArray<string | null>,
): number {
  let total = 0;
  for (const cardInstanceId of slots) {
    if (!cardInstanceId) {
      continue;
    }
    const instance = getCardInstanceById(state, cardInstanceId);
    if (!instance) {
      continue;
    }
    total += getCardInstanceWeight(instance);
  }
  return total;
}

export function getCap(state: Pick<EngineState, "carriages">): number {
  return state.carriages.reduce((sum, carriage) => sum + Math.max(0, carriage.weightCap), 0);
}

export function canEquipByCap(
  state: Pick<EngineState, "inventory">,
  cardInstanceId: string | null,
  targetDeckState: CapTargetDeckState,
  options?: { replacingCardInstanceId?: string | null; baseWeight?: number },
): CapCheckResult {
  const cap = Math.max(0, Math.floor(targetDeckState.cap));
  const baseWeight = Math.max(0, Math.floor(options?.baseWeight ?? 0));
  const currentDeckWeight = calcDeckWeight(state, targetDeckState.slots);
  const replacingCardInstanceId = options?.replacingCardInstanceId ?? null;
  const replacingCard = replacingCardInstanceId ? getCardInstanceById(state, replacingCardInstanceId) : null;
  const replacingWeight = replacingCard ? getCardInstanceWeight(replacingCard) : 0;

  let incomingWeight = 0;
  if (cardInstanceId) {
    const incoming = getCardInstanceById(state, cardInstanceId);
    if (!incoming) {
      return {
        ok: false,
        nextWeight: baseWeight + currentDeckWeight,
        cap,
        reason: "CAP check failed: source card not found",
      };
    }
    incomingWeight = getCardInstanceWeight(incoming);
  }

  const nextWeight = baseWeight + currentDeckWeight - replacingWeight + incomingWeight;
  if (nextWeight > cap) {
    const label = targetDeckState.label ? `${targetDeckState.label} ` : "";
    return {
      ok: false,
      nextWeight,
      cap,
      reason: `${label}CAP exceeded (${nextWeight}/${cap})`,
    };
  }

  return { ok: true, nextWeight, cap };
}

export function canPlaceInCarriage(state: EngineState, carriage: CarriageState, cardInstanceId: string): boolean {
  return canEquipByCap(
    state,
    cardInstanceId,
    { slots: carriage.slots, cap: carriage.weightCap },
  ).ok;
}

export function getGmUnitWeight(gm: Pick<GMUnitState, "baseId"> & Partial<Pick<GMUnitState, "qualityLevel">>): number {
  const def = GM_DEFS[gm.baseId];
  if (!def) {
    return 0;
  }
  const adjusted = applyGmQualityToBase(def, gm.qualityLevel ?? 0);
  return Number.isFinite(adjusted.weight) && adjusted.weight > 0 ? adjusted.weight : 0;
}

export function computeCampCapBreakdown(
  state: Pick<EngineState, "gms" | "carriages" | "inventory">,
): CampCapBreakdown {
  let gmWeightSum = 0;
  for (const gm of state.gms) {
    if (!gm.participating) {
      continue;
    }
    if (!state.carriages[gm.carriageIndex]) {
      continue;
    }
    gmWeightSum += getGmUnitWeight(gm);
  }

  let cardWeightSum = 0;
  const cap = getCap(state);
  for (const carriage of state.carriages) {
    cardWeightSum += getCarriageUsedWeight(state, carriage);
  }

  return {
    gmWeightSum,
    cardWeightSum,
    used: gmWeightSum + cardWeightSum,
    cap,
  };
}
