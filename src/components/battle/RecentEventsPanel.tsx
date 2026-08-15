"use client"

import { useMemo } from "react"

import { collectBattleHighlights } from "@/components/battle/eventHighlights"
import type { EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { t, type Locale } from "@/i18n"

interface RecentEventsPanelProps {
  eventLog: EngineEvent[]
  gms: GMUnitState[]
  enemyUnits: EnemyUnitState[]
  locale: Locale
  contextReady: boolean
}

export function RecentEventsPanel({ eventLog, gms, enemyUnits, locale, contextReady }: RecentEventsPanelProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const highlights = useMemo(() => collectBattleHighlights(eventLog, gms, enemyUnits, locale), [eventLog, gms, enemyUnits, locale])
  const recentEvents = useMemo(() => highlights.slice().reverse(), [highlights])

  return (
    <div className="h-full overflow-hidden rounded-[28px] border border-white/10 bg-slate-950/80 shadow-[0_18px_60px_rgba(2,6,23,0.42)]">
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b border-white/10 bg-black/20 px-3 py-2.5 backdrop-blur-xl">
          <div className="flex min-w-0 items-baseline gap-2">
            <div className="text-sm font-semibold text-white">{tr("battle.log.title")}</div>
            <div className="truncate text-xs text-slate-300">{tr("battle.log.desc")}</div>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3">
          <div className="space-y-2 text-xs">
            {recentEvents.map((event, idx) => (
              <div
                data-testid={idx === 0 ? "run-recent-event-item-0" : undefined}
                key={`${event.id}-${idx}`}
                className={`rounded-[18px] border px-3 py-2 leading-snug ${
                  event.side === "enemy" ? "border-rose-300/20 bg-rose-400/10 text-rose-50" : "border-emerald-300/20 bg-emerald-400/10 text-emerald-50"
                } ${event.emphasis ? "shadow-[0_10px_30px_rgba(2,6,23,0.18)]" : ""}`}
              >
                <div>{event.title ?? event.text}</div>
                {event.details && event.details.length > 0 ? (
                  <div className="mt-1 space-y-0.5 text-[11px] font-normal leading-snug opacity-85">
                    {event.details.map((detail, detailIdx) => (
                      <div key={`${event.id}-detail-${detailIdx}`}>{detail}</div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
            {recentEvents.length === 0 ? (
              <div data-testid="run-recent-event-item-0" className="rounded-[18px] border border-white/10 bg-white/5 px-3 py-2 text-slate-400">
                {contextReady ? tr("battle.field.noEvents") : tr("battle.context.preparing")}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
