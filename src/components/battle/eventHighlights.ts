import { collectBattleTurnLogs } from "@/components/battle/turnLog"
import type { EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import type { Locale } from "@/i18n"

export type BattleHighlightSide = "ally" | "enemy"

export interface BattleHighlight {
  id: string
  side: BattleHighlightSide
  text: string
  title?: string
  details?: string[]
  compactText?: string
  emphasis?: boolean
}

export function pickChainLengthFromEvent(event: EngineEvent): number | null {
  if (event.type !== "DECK_STEP" || event.result !== "played") {
    return null
  }
  const chainLen = event.chainLen ?? 0
  return chainLen >= 2 ? chainLen : null
}

export function collectBattleHighlights(
  eventLog: EngineEvent[],
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: Locale,
): BattleHighlight[] {
  return collectBattleTurnLogs(eventLog, gms, enemies, locale).map((entry) => ({
    id: entry.id,
    side: entry.side,
    text: entry.compactText,
    title: entry.title,
    details: entry.details,
    compactText: entry.compactText,
    emphasis: entry.emphasis,
  }))
}
