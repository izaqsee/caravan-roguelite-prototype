import { cloneEngineState, syncCarriageDeckSlotsFromSlots } from "@/engine/init";
import { canEquipByCap, getGmUnitWeight } from "@/engine/weight";
import type {
  CarriageState,
  EngineEvent,
  EngineState,
  ManageMoveFrom,
  ManageMoveTo,
  StepResult,
} from "@/engine/types";

function log(message: string): EngineEvent {
  return { type: "LOG", message };
}

function reject(state: EngineState, reason: string): StepResult {
  return {
    state,
    events: [{ type: "MANAGE_REJECTED", reason }, log(`Manage rejected: ${reason}`)],
  };
}

function getCarriageAndSlot(
  state: EngineState,
  gmIndex: number,
  slotIndex: number,
): { carriage: CarriageState; gmLabel: string } | null {
  if (gmIndex < 0 || gmIndex >= state.gms.length) {
    return null;
  }
  if (slotIndex < 0 || slotIndex > 3) {
    return null;
  }
  const carriage = state.carriages[gmIndex];
  if (!carriage) {
    return null;
  }
  const gm = state.gms[gmIndex];
  return { carriage, gmLabel: `GM#${gm?.slot ?? gmIndex + 1}` };
}

function getEquippedCardIds(state: EngineState): Set<string> {
  const ids = new Set<string>();
  for (const carriage of state.carriages) {
    for (const slotId of carriage.slots) {
      if (slotId) {
        ids.add(slotId);
      }
    }
  }
  return ids;
}

function resolveSourceCardId(state: EngineState, from: ManageMoveFrom): string | null {
  if (from.type === "inventory") {
    const cardExists = state.inventory.some((card) => card.id === from.cardId);
    if (!cardExists) {
      return null;
    }
    return from.cardId;
  }

  const ref = getCarriageAndSlot(state, from.gmIndex, from.slotIndex);
  if (!ref) {
    return null;
  }
  return ref.carriage.slots[from.slotIndex] ?? null;
}

function getGmBaseWeight(state: EngineState, gmIndex: number): number {
  const gm = state.gms[gmIndex];
  if (!gm) {
    return 0;
  }
  return getGmUnitWeight(gm);
}

export function applyMove(state: EngineState, from: ManageMoveFrom, to: ManageMoveTo): StepResult {
  if (state.phase !== "camp" && state.phase !== "expedition") {
    return { state, events: [] };
  }

  if (from.type === "inventory" && to.type === "inventory") {
    return reject(state, "Inventory to inventory move is not supported");
  }

  const next = cloneEngineState(state);
  const sourceCardId = resolveSourceCardId(next, from);
  if (!sourceCardId) {
    return reject(state, "Source card not found");
  }

  if (from.type === "inventory") {
    const equipped = getEquippedCardIds(next);
    if (equipped.has(sourceCardId)) {
      return reject(state, "Selected inventory card is already equipped");
    }
  }

  const events: EngineEvent[] = [];

  if (to.type === "inventory") {
    if (from.type !== "carriage") {
      return reject(state, "Only carriage cards can be moved back to inventory");
    }
    const fromRef = getCarriageAndSlot(next, from.gmIndex, from.slotIndex);
    if (!fromRef) {
      return reject(state, "Invalid source slot");
    }
    fromRef.carriage.slots[from.slotIndex] = null;
    syncCarriageDeckSlotsFromSlots(fromRef.carriage);

    events.push(log(`Unequipped card ${sourceCardId} to inventory`));
    return { state: next, events };
  }

  const toRef = getCarriageAndSlot(next, to.gmIndex, to.slotIndex);
  if (!toRef) {
    return reject(state, "Invalid destination slot");
  }

  if (from.type === "carriage") {
    const fromRef = getCarriageAndSlot(next, from.gmIndex, from.slotIndex);
    if (!fromRef) {
      return reject(state, "Invalid source slot");
    }

    if (from.gmIndex === to.gmIndex && from.slotIndex === to.slotIndex) {
      return { state, events: [] };
    }

    const targetCardId = toRef.carriage.slots[to.slotIndex] ?? null;

    if (from.gmIndex === to.gmIndex) {
      fromRef.carriage.slots[from.slotIndex] = targetCardId;
      toRef.carriage.slots[to.slotIndex] = sourceCardId;
      syncCarriageDeckSlotsFromSlots(fromRef.carriage);

      events.push(
        log(
          targetCardId
            ? `Swapped carriage cards (${sourceCardId} <-> ${targetCardId})`
            : `Moved carriage card ${sourceCardId}`,
        ),
      );
      return { state: next, events };
    }

    const fromCap = canEquipByCap(
      next,
      targetCardId,
      { slots: fromRef.carriage.slots, cap: fromRef.carriage.weightCap, label: fromRef.gmLabel },
      { replacingCardInstanceId: sourceCardId, baseWeight: getGmBaseWeight(next, from.gmIndex) },
    );
    if (!fromCap.ok) {
      return reject(state, fromCap.reason);
    }

    const toCap = canEquipByCap(
      next,
      sourceCardId,
      { slots: toRef.carriage.slots, cap: toRef.carriage.weightCap, label: toRef.gmLabel },
      { replacingCardInstanceId: targetCardId, baseWeight: getGmBaseWeight(next, to.gmIndex) },
    );
    if (!toCap.ok) {
      return reject(state, toCap.reason);
    }

    fromRef.carriage.slots[from.slotIndex] = targetCardId;
    toRef.carriage.slots[to.slotIndex] = sourceCardId;
    syncCarriageDeckSlotsFromSlots(fromRef.carriage);
    syncCarriageDeckSlotsFromSlots(toRef.carriage);

    events.push(
      log(
        targetCardId
          ? `Swapped carriage cards (${sourceCardId} <-> ${targetCardId})`
          : `Moved carriage card ${sourceCardId}`,
      ),
    );
    return { state: next, events };
  }

  // from inventory -> carriage slot (replace if occupied; displaced card stays in inventory unequipped)
  const displaced = toRef.carriage.slots[to.slotIndex] ?? null;

  const toCap = canEquipByCap(
    next,
    sourceCardId,
    { slots: toRef.carriage.slots, cap: toRef.carriage.weightCap, label: toRef.gmLabel },
    { replacingCardInstanceId: displaced, baseWeight: getGmBaseWeight(next, to.gmIndex) },
  );
  if (!toCap.ok) {
    return reject(state, toCap.reason);
  }

  toRef.carriage.slots[to.slotIndex] = sourceCardId;
  syncCarriageDeckSlotsFromSlots(toRef.carriage);

  events.push(
    log(
      displaced
        ? `Equipped ${sourceCardId} to ${toRef.gmLabel} slot ${to.slotIndex + 1} (replaced ${displaced})`
        : `Equipped ${sourceCardId} to ${toRef.gmLabel} slot ${to.slotIndex + 1}`,
    ),
  );
  return { state: next, events };
}
