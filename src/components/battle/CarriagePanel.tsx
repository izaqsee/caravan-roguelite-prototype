"use client"

import { CarriageSlotCompact } from "@/components/battle/CarriageSlotCompact"
import { UnitPortraitPlaceholder } from "@/components/battle/UnitPortraitPlaceholder"
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { getHelpHref } from "@/components/help/helpModel"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import type { CarriageState, CardInstance, GMUnitState } from "@/engine/types"
import { getCarriageLoadBreakdown } from "@/engine/weight"
import { t, type Locale } from "@/i18n"
import { formatCompanionLabel } from "@/i18n/playerFacing"

interface CarriagePanelProps {
  gms: GMUnitState[]
  carriages: CarriageState[]
  inventory: CardInstance[]
  locale: Locale
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

export function CarriagePanel({ gms, carriages, inventory, locale }: CarriagePanelProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const inventoryById = new Map(inventory.map((card) => [card.id, card] as const))

  return (
    <div className="h-full overflow-hidden rounded-[28px] border border-white/10 bg-slate-950/80 shadow-[0_18px_60px_rgba(2,6,23,0.42)]">
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b border-white/10 bg-black/20 px-3 py-2.5 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-2">
              <div className="text-sm font-semibold text-white">{tr("battle.carriages.title")}</div>
              <HelpBubbleTrigger
                label={tr("help.bubble.run.deck.label")}
                body={tr("help.bubble.run.deck.body")}
                helpHref={getHelpHref("run", "コンパニオンと馬車デッキ")}
                learnMoreLabel={tr("help.bubble.learnMore")}
                side="bottom"
                testId="run-deck-help-bubble"
              />
              <div className="truncate text-xs text-slate-300">{tr("battle.carriages.subtitle")}</div>
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 p-3">
          <section className="h-full">
            <div className="grid h-full auto-rows-fr gap-3 md:grid-cols-2 xl:grid-cols-3">
              {gms.map((gm) => {
                const carriage = carriages[gm.carriageIndex] ?? null
                const load = carriage ? getCarriageLoadBreakdown({ inventory }, gm, carriage) : null
                const hpPct = gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0
                const ctPct = clampPercent(gm.ct * 100)

                return (
                  <div key={gm.id} className="flex min-h-0 flex-col rounded-[24px] border border-white/10 bg-white/5 p-3 backdrop-blur-sm">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="truncate text-xs font-semibold text-white">{formatCompanionLabel(locale, gm.slot, gm.name)}</div>
                      <div className="flex items-center gap-1">
                        {carriage?.slotPointer === 4 ? (
                          <Badge variant="outline" className="border-amber-300/35 bg-amber-300/15 px-1.5 py-0 text-[10px] text-amber-100">
                            {tr("battle.carriages.organizing")}
                          </Badge>
                        ) : null}
                        <Badge variant="outline" className="border-white/10 bg-white/5 px-1.5 py-0 text-[10px] text-slate-200">
                          {load?.used ?? 0}/{load?.cap ?? 0}
                        </Badge>
                      </div>
                    </div>

                    <div className="grid min-h-0 flex-1 gap-3 grid-cols-[5rem_minmax(0,1fr)]">
                      <UnitPortraitPlaceholder tone="ally" className="h-24 w-20" />
                      <div className="min-w-0 space-y-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-300">
                            <span>HP</span>
                            <span>{Math.round(hpPct)}%</span>
                          </div>
                          <Progress value={clampPercent(hpPct)} className="h-1.5 bg-white/10" indicatorClassName="bg-emerald-400" animated={false} />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-300">
                            <span>CT</span>
                            <span>{`${ctPct.toFixed(0)}%`}</span>
                          </div>
                          <Progress value={ctPct} className="h-1.5 bg-white/10" indicatorClassName="bg-amber-300" animated={false} />
                        </div>
                        <div className="text-[11px] text-slate-400">{gm.alive ? tr("common.alive") : tr("common.dead")}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid min-h-0 flex-1 auto-rows-fr grid-cols-2 gap-1.5">
                      {[0, 1, 2, 3].map((slotIndex) => {
                        const slotId = carriage?.slots[slotIndex] ?? null
                        const card = slotId ? inventoryById.get(slotId) ?? null : null
                        return <CarriageSlotCompact key={`${gm.id}-${slotIndex}`} card={card} slotIndex={slotIndex} pointerActive={carriage?.slotPointer === slotIndex} />
                      })}
                    </div>
                  </div>
                )
              })}
              {gms.length === 0 ? <div className="text-xs text-slate-400">{tr("battle.carriages.none")}</div> : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
