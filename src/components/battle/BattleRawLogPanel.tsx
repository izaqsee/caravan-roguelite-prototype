"use client"

import { formatBattleEvent } from "@/components/battle/eventFormat"
import type { EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import type { Locale } from "@/i18n"

interface BattleRawLogPanelProps {
  eventLog: EngineEvent[]
  gms?: GMUnitState[]
  enemyUnits?: EnemyUnitState[]
  locale: Locale
}

export function BattleRawLogPanel({ eventLog, gms, enemyUnits, locale }: BattleRawLogPanelProps) {
  const tr = (key: string) => t(locale, key)
  const logs = [...eventLog].slice(-120).reverse()

  return (
    <div className="h-full overflow-hidden rounded-lg border border-zinc-300/70 bg-white/80">
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b px-3 py-2">
          <div className="text-sm font-semibold">{tr("battle.log.title")} (Raw)</div>
          <div className="text-xs text-zinc-600">{tr("battle.log.desc")}</div>
        </div>
        <div className="flex-1 space-y-1 overflow-auto p-2 text-xs">
          {logs.map((event, idx) => (
            <div key={`${event.type}-${idx}`} className="rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-zinc-700">
              {formatBattleEvent(event, locale, { gms, enemyUnits })}
            </div>
          ))}
          {logs.length === 0 ? <div className="text-zinc-500">{tr("battle.field.noEvents")}</div> : null}
        </div>
      </div>
    </div>
  )
}
