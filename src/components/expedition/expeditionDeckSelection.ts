import type { ManageMoveFrom, ManageMoveTo } from "@/engine/types";

export type SelectedDeckSource = ManageMoveFrom | null;

export interface PlannedDeckMove {
  from: ManageMoveFrom;
  to: ManageMoveTo;
}

export interface DeckSelectionResult {
  nextSelection: SelectedDeckSource;
  move: PlannedDeckMove | null;
}

export function isSameDeckSource(left: SelectedDeckSource, right: ManageMoveFrom): boolean {
  if (!left || left.type !== right.type) return false;
  if (left.type === "inventory" && right.type === "inventory") return left.cardId === right.cardId;
  return left.type === "carriage"
    && right.type === "carriage"
    && left.gmIndex === right.gmIndex
    && left.slotIndex === right.slotIndex;
}

export function toggleDeckSource(current: SelectedDeckSource, source: ManageMoveFrom): SelectedDeckSource {
  return isSameDeckSource(current, source) ? null : source;
}

export function selectOrMoveToCarriageSlot(
  current: SelectedDeckSource,
  target: Extract<ManageMoveTo, { type: "carriage" }>,
  targetOccupied: boolean,
): DeckSelectionResult {
  const targetSource: Extract<ManageMoveFrom, { type: "carriage" }> = { ...target };
  if (!current) {
    return { nextSelection: targetOccupied ? targetSource : null, move: null };
  }
  if (isSameDeckSource(current, targetSource)) {
    return { nextSelection: null, move: null };
  }
  return { nextSelection: null, move: { from: current, to: target } };
}

export function planSelectedCarriageUnequip(current: SelectedDeckSource): DeckSelectionResult {
  if (!current || current.type !== "carriage") return { nextSelection: current, move: null };
  return { nextSelection: null, move: { from: current, to: { type: "inventory" } } };
}
