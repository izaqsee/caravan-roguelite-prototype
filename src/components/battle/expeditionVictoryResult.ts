import type { BattlePresentationPhase } from "./battlePresentationVisuals";

export interface ExpeditionVictoryOverlayGate {
  hasPendingResult: boolean;
  presentationEventCursor: number;
  eventLogLength: number;
  presentationPhase: BattlePresentationPhase;
  hasActiveBatch: boolean;
  pendingBatchCount: number;
}

export function isExpeditionVictoryOverlayReady(gate: ExpeditionVictoryOverlayGate): boolean {
  return gate.hasPendingResult
    && gate.presentationEventCursor === gate.eventLogLength
    && gate.presentationPhase === "ct"
    && !gate.hasActiveBatch
    && gate.pendingBatchCount === 0;
}
