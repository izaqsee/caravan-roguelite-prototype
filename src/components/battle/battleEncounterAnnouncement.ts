import type { EngineEvent } from "@/engine/types"

export const ENCOUNTER_ANNOUNCEMENT_DURATION_MS = 900

export interface BattleEncounterAnnouncementModel {
  encounterId: number
  kind: "normal" | "boss"
  danger: number | null
}

export function buildEncounterAnnouncement(
  event: Extract<EngineEvent, { type: "BATTLE_ENCOUNTER_STARTED" }>,
  danger: number | null,
): BattleEncounterAnnouncementModel {
  return {
    encounterId: event.encounterId,
    kind: event.encounterKind,
    danger: event.encounterKind === "normal" ? danger : null,
  }
}

export function claimEncounterAnnouncement(seenEncounterIds: Set<number>, encounterId: number): boolean {
  if (seenEncounterIds.has(encounterId)) return false
  seenEncounterIds.add(encounterId)
  return true
}
