"use client"

import { useMemo } from "react"

import { UnitPortraitPlaceholder } from "@/components/battle/UnitPortraitPlaceholder"
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { getHelpHref } from "@/components/help/helpModel"
import { buildTurnQueueActors, type QueueActor } from "@/engine/queue"
import type { EnemyUnitState, GMUnitState } from "@/engine/types"
import { t, type Locale } from "@/i18n"
import { formatCompanionShortLabel } from "@/i18n/playerFacing"

interface TurnQueuePanelProps {
  gms: GMUnitState[]
  enemyUnits: EnemyUnitState[]
  locale: Locale
  contextReady: boolean
}

export function TurnQueuePanel({ gms, enemyUnits, locale, contextReady }: TurnQueuePanelProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const localizeActorLabel = (label: string): string => {
    const gmMatch = label.match(/^GM#(\d+)$/)
    if (gmMatch) {
      return formatCompanionShortLabel(locale, Number(gmMatch[1]))
    }
    return label
  }

  const queue = useMemo<QueueActor[]>(() => buildTurnQueueActors(gms, enemyUnits), [enemyUnits, gms])
  const next = queue[0] ?? null
  const previews = queue.slice(1, 7)
  const hiddenCount = Math.max(0, queue.length - 7)

  return (
    <div className="h-full overflow-hidden rounded-[28px] border border-white/10 bg-slate-950/80 shadow-[0_18px_60px_rgba(2,6,23,0.42)]">
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b border-white/10 bg-black/20 px-3 py-2.5 backdrop-blur-xl">
          <div className="flex min-w-0 items-baseline gap-2">
            <div className="text-sm font-semibold text-white">{tr("battle.queue.title")}</div>
            <HelpBubbleTrigger
              label={tr("help.bubble.run.queue.label")}
              body={tr("help.bubble.run.queue.body")}
              helpHref={getHelpHref("run", "謌ｦ髣倥〒襍ｷ縺阪ｋ縺薙→")}
              learnMoreLabel={tr("help.bubble.learnMore")}
              side="bottom"
              testId="run-queue-help-bubble"
            />
            <div className="truncate text-xs text-slate-300">{tr("battle.queue.subtitle")}</div>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3">
          {!contextReady ? (
            <div className="rounded-[22px] border border-white/10 bg-white/5 p-3 text-xs text-slate-400">{tr("battle.context.preparing")}</div>
          ) : next ? (
            <div className="space-y-3">
              <div data-testid="run-next-actor-card" className="rounded-[24px] border border-amber-300/25 bg-amber-300/10 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-[0.26em] text-amber-100/80">{tr("battle.queue.next")}</div>
                <div className="mt-2 flex items-center gap-3">
                  <UnitPortraitPlaceholder tone={next.side === "ally" ? "ally" : "enemy"} className="h-16 w-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div data-testid="run-next-actor-queue-label" className="truncate text-sm font-semibold text-white">{localizeActorLabel(next.label)}</div>
                    <div className="text-[11px] text-slate-300">{Number.isFinite(next.tta) ? `${next.tta.toFixed(2)}s` : "-"}</div>
                  </div>
                  <div className={`rounded-full px-2 py-1 text-[10px] font-semibold ${next.side === "ally" ? "bg-sky-400/20 text-sky-50" : "bg-rose-400/20 text-rose-50"}`}>{next.icon}</div>
                </div>
              </div>

              <div className="space-y-2">
                {previews.map((actor, index) => (
                  <div key={actor.key} className="flex items-center gap-3 rounded-[20px] border border-white/10 bg-white/5 px-3 py-2" title={actor.label}>
                    <div className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/10 text-[10px] font-semibold text-slate-200">{index + 2}</div>
                    <UnitPortraitPlaceholder tone={actor.side === "ally" ? "ally" : "enemy"} className="h-12 w-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-white">{localizeActorLabel(actor.label)}</div>
                      <div className="text-[11px] text-slate-400">{Number.isFinite(actor.tta) ? `${actor.tta.toFixed(2)}s` : "-"}</div>
                    </div>
                    <div className={`rounded-full px-2 py-1 text-[10px] font-semibold ${actor.side === "ally" ? "bg-sky-400/15 text-sky-100" : "bg-rose-400/15 text-rose-100"}`}>{actor.icon}</div>
                  </div>
                ))}
              </div>

              {hiddenCount > 0 ? <div className="px-1 text-right text-[11px] font-semibold tracking-[0.03em] text-slate-400">{tr("battle.queue.more", { count: hiddenCount })}</div> : null}
            </div>
          ) : (
            <div className="rounded-[22px] border border-white/10 bg-white/5 p-3 text-xs text-slate-400">{tr("common.none")}</div>
          )}
        </div>
      </div>
    </div>
  )
}
