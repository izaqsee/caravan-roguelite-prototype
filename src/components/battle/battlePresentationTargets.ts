import type { BattlePresentationPhase as PresentationTargetPhase } from "@/components/battle/battlePresentationVisuals";

export function resolveBattleHighlightedUnitIds(
  phase: PresentationTargetPhase,
  presentation: { targetIds: string[]; carriageFollowUp: { targetIds: string[] } | null } | null,
  predictedTargetId: string | null,
): string[] {
  if (presentation && (phase === "intent" || phase === "result" || phase === "carriage_intent" || phase === "carriage_result")) {
    if ((phase === "carriage_intent" || phase === "carriage_result") && presentation.carriageFollowUp) {
      return [...presentation.carriageFollowUp.targetIds];
    }
    return [...presentation.targetIds];
  }
  return phase === "ct" && predictedTargetId ? [predictedTargetId] : [];
}
