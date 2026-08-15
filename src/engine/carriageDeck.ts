import type { CarriageState, DeckCardSlot } from "@/engine/types";

export type CarriageStepPreview = {
  slotIndex: number;
  kind: "card" | "consumed" | "empty" | "wait";
  cardInstanceId: string | null;
};

export function isCarriageDeckSlotConsumed(slot: DeckCardSlot, deckCycle: number): boolean {
  return slot.consumedUntilCycle !== null && deckCycle <= slot.consumedUntilCycle;
}

export function getNextCarriageStepPreview(carriage: CarriageState): CarriageStepPreview {
  const slotIndex = Math.max(0, Math.min(4, Math.floor(carriage.slotPointer)));
  const slot = carriage.deckSlots[slotIndex];
  if (slotIndex === 4 || slot?.kind === "wait") {
    return { slotIndex, kind: "wait", cardInstanceId: null };
  }
  if (!slot || slot.kind !== "card") {
    return { slotIndex, kind: "empty", cardInstanceId: null };
  }
  const cardInstanceId = slot.cardInstanceId ?? carriage.slots[slotIndex] ?? null;
  if (isCarriageDeckSlotConsumed(slot, carriage.deckCycle)) {
    return { slotIndex, kind: "consumed", cardInstanceId };
  }
  return { slotIndex, kind: cardInstanceId ? "card" : "empty", cardInstanceId };
}
