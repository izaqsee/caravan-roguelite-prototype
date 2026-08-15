import { cloneEngineState } from "@/engine/init";
import { getCarriageUsedWeight, getGmUnitWeight } from "@/engine/weight";
import { clampGmQualityLevel } from "@/engine/content/gms";
import { getCardDismissRefundGold } from "@/engine/economy";
import type { CampCaptureBetTier, EngineEvent, EngineState, GMQualityLevel } from "@/engine/types";

export function getEquippedCardIds(state: Pick<EngineState, "carriages">): Set<string> {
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

export function getUnequippedCardIds(state: Pick<EngineState, "carriages" | "inventory">): string[] {
  const equipped = getEquippedCardIds(state);
  return state.inventory.filter((card) => !equipped.has(card.id)).map((card) => card.id);
}

function isGmDead(gm: EngineState["gms"][number]): boolean {
  return gm.hp <= 0 || !gm.alive;
}

function getCapExceededReason(state: Pick<EngineState, "gms" | "carriages" | "inventory">): string | null {
  for (let i = 0; i < state.gms.length; i += 1) {
    const gm = state.gms[i];
    const carriage = state.carriages[gm.carriageIndex];
    if (!gm || !carriage) {
      continue;
    }
    const used = getGmUnitWeight(gm) + getCarriageUsedWeight(state, carriage);
    const cap = Math.max(0, carriage.weightCap);
    if (used > cap) {
      return `CAP exceeded on GM#${i + 1} (${used}/${cap})`;
    }
  }
  return null;
}

export function getWaveStartGuardReason(state: Pick<EngineState, "gms" | "carriages" | "inventory">): string | null {
  const aliveCount = state.gms.filter((gm) => !isGmDead(gm)).length;
  if (aliveCount <= 0) {
    return "All GMs are down";
  }
  return getCapExceededReason(state);
}

export function getWaveStartWarnings(state: Pick<EngineState, "gms" | "carriages" | "inventory">): string[] {
  const warnings: string[] = [];
  if (state.gms.length <= 0) {
    warnings.push("No GM available");
    return warnings;
  }
  for (let i = 0; i < state.gms.length; i += 1) {
    const gm = state.gms[i];
    if (!gm) {
      warnings.push(`GM missing at index ${i}`);
      continue;
    }
    const carriage = state.carriages[gm.carriageIndex];
    if (!carriage) {
      warnings.push(`Carriage missing for GM#${i + 1}`);
      continue;
    }
    if (!Array.isArray(carriage.slots) || carriage.slots.length !== 4) {
      warnings.push(`Carriage slots invalid for GM#${i + 1}`);
      continue;
    }
    const used = getGmUnitWeight(gm) + getCarriageUsedWeight(state, carriage);
    const cap = Math.max(0, carriage.weightCap);
    if (used > cap) {
      warnings.push(`CAP exceeded on GM#${i + 1} (${used}/${cap})`);
    }
  }
  return warnings;
}

export function canProceedNextWave(state: EngineState): boolean {
  if (state.phase !== "camp" || !state.reward) {
    return false;
  }
  if (getUnequippedCardIds(state).length > 0) {
    return false;
  }
  return getWaveStartGuardReason(state) === null;
}

export type NextWaveBlockReasonId = "unequipped-cards" | "all-gms-down" | "cap-exceeded" | null;

export function getNextWaveBlockReasonId(
  state: Pick<EngineState, "gms" | "carriages" | "inventory">,
): NextWaveBlockReasonId {
  if (getUnequippedCardIds(state).length > 0) {
    return "unequipped-cards";
  }
  const guardReason = getWaveStartGuardReason(state);
  if (guardReason === null) {
    return null;
  }
  return guardReason === "All GMs are down" ? "all-gms-down" : "cap-exceeded";
}

export const STANDARD_CAPTURE_PRICE = 35;

export function getPremiumCapturePrice(baselineQuality: GMQualityLevel): number {
  return baselineQuality >= 1 ? 75 : 55;
}

export function getPremiumCaptureQualityLevel(baselineQuality: GMQualityLevel): GMQualityLevel {
  return clampGmQualityLevel(Math.min(2, baselineQuality + 1));
}

const CAPTURE_BET_SPECS: Record<CampCaptureBetTier, { cost: number; baseP: number }> = {
  LOW: { cost: 10, baseP: 0.4 },
  MID: { cost: 20, baseP: 0.65 },
  HIGH: { cost: 30, baseP: 0.9 },
  EXTRA: { cost: 50, baseP: 1 },
};

export function getCaptureBetSpec(tier: CampCaptureBetTier) {
  return CAPTURE_BET_SPECS[tier];
}

export function captureSuccessChanceForWave(wave: number, tier: CampCaptureBetTier): number {
  void wave;
  const spec = CAPTURE_BET_SPECS[tier];
  if (!spec) {
    return 0;
  }
  return Math.max(0, Math.min(1, spec.baseP));
}

export function applyDismissCard(
  state: EngineState,
  cardInstanceId: string,
): { state: EngineState; events: EngineEvent[] } {
  if (state.phase !== "camp" && state.phase !== "expedition") {
    return { state, events: [] };
  }

  const equipped = getEquippedCardIds(state);
  if (equipped.has(cardInstanceId)) {
    return { state, events: [{ type: "LOG", message: `Cannot dismiss equipped card ${cardInstanceId}` }] };
  }

  const index = state.inventory.findIndex((card) => card.id === cardInstanceId);
  if (index < 0) {
    return { state, events: [{ type: "LOG", message: `Invalid dismiss card: ${cardInstanceId}` }] };
  }

  const next = cloneEngineState(state);
  const nextIndex = next.inventory.findIndex((card) => card.id === cardInstanceId);
  if (nextIndex < 0) {
    return { state, events: [{ type: "LOG", message: `Invalid dismiss card: ${cardInstanceId}` }] };
  }

  const card = next.inventory[nextIndex];
  const refundGold = getCardDismissRefundGold(card.rarity, next.runMode);
  next.inventory.splice(nextIndex, 1);
  next.gold += refundGold;
  return {
    state: next,
    events: [
      {
        type: "LOG",
        message:
          refundGold > 0
            ? `Dismissed card ${card?.cardId ?? "unknown"} (${cardInstanceId}) +${refundGold}G`
            : `Dismissed card ${card?.cardId ?? "unknown"} (${cardInstanceId})`,
      },
    ],
  };
}

export function applyDismissCarriageCard(
  state: EngineState,
  gmIndex: number,
  slotIndex: number,
): { state: EngineState; events: EngineEvent[] } {
  if (state.phase !== "camp" && state.phase !== "expedition") {
    return { state, events: [] };
  }
  if (!Number.isInteger(gmIndex) || gmIndex < 0 || gmIndex >= state.gms.length) {
    return { state, events: [{ type: "LOG", message: `Invalid GM index: ${gmIndex}` }] };
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) {
    return { state, events: [{ type: "LOG", message: `Invalid slot index: ${slotIndex}` }] };
  }

  const gm = state.gms[gmIndex];
  const carriage = gm ? state.carriages[gm.carriageIndex] : null;
  const cardInstanceId = carriage?.slots[slotIndex] ?? null;
  if (!cardInstanceId) {
    return { state, events: [{ type: "LOG", message: `No card in GM#${gmIndex + 1} slot ${slotIndex + 1}` }] };
  }
  return {
    state,
    events: [{ type: "LOG", message: `Cannot dismiss equipped card from carriage source (${cardInstanceId})` }],
  };
}
