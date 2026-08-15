"use client"

import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { CARD_DEFS } from "@/engine/content/cards"
import { getGmUnitStyle, getGmUnitType } from "@/engine/gmProfile"
import { formatBattleEvent } from "@/components/battle/eventFormat"
import { formatGmFacetLabel } from "@/components/camp/gmPresentation"
import { getCardWeight, getCarriageLoadBreakdown } from "@/engine/weight"
import type { CardInstance, CarriageState, EngineEvent, GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import type { Locale } from "@/i18n"
import { formatCompanionLabel, translateCardName, translateCardRole } from "@/i18n/playerFacing"

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

interface GMDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  gm: GMUnitState | null
  carriage: CarriageState | null
  inventory: CardInstance[]
  eventLog: EngineEvent[]
  locale: Locale
}

export function GMDetailDrawer({ open, onOpenChange, gm, carriage, inventory, eventLog, locale }: GMDetailDrawerProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const inventoryById = new Map(inventory.map((card) => [card.id, card] as const))
  const relatedEvents =
    gm == null
      ? []
      : eventLog
          .filter((event) => {
            if ("gmId" in event && event.gmId === gm.id) {
              return true
            }
            if ("sourceId" in event && event.sourceId === gm.id) {
              return true
            }
            if ("targetId" in event && event.targetId === gm.id) {
              return true
            }
            if ("unitId" in event && event.unitId === gm.id) {
              return true
            }
            return false
          })
          .slice(-20)

  const load = gm && carriage ? getCarriageLoadBreakdown({ inventory }, gm, carriage) : null
  const hpPct = gm ? (gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0) : 0

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex h-full flex-col p-0">
        <div className="flex h-full flex-col overflow-hidden">
          <SheetHeader className="shrink-0 border-b px-4 py-3">
            <SheetTitle>{gm ? formatCompanionLabel(locale, gm.slot, gm.name) : tr("battle.gmDetail.title")}</SheetTitle>
            <SheetDescription>{tr("battle.gmDetail.desc")}</SheetDescription>
          </SheetHeader>
          {gm && carriage ? (
            <div className="flex-1 space-y-3 overflow-auto px-4 py-3 text-xs">
              <section className="rounded border bg-zinc-50 p-3">
                <div className="mb-2 flex flex-wrap gap-2">
                  <Badge variant={gm.alive ? "secondary" : "outline"}>{gm.alive ? tr("common.alive") : tr("common.dead")}</Badge>
                  <Badge variant="outline">CT {gm.ct.toFixed(2)}</Badge>
                  <Badge variant="outline">
                    {tr("battle.gmDetail.weight", { used: load?.used ?? 0, cap: load?.cap ?? 0 })}
                  </Badge>
                </div>
                <div className="mb-2 space-y-1">
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>HP</span>
                    <span>
                      {gm.hp}/{gm.hpMax}
                    </span>
                  </div>
                  <Progress value={clampPercent(hpPct)} className="h-2" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded border bg-white p-2">ATT {gm.atk}</div>
                  <div className="rounded border bg-white p-2">DEF {gm.def}</div>
                  <div className="rounded border bg-white p-2">SPD {gm.spd.toFixed(2)}</div>
                </div>
                <div className="mt-2 text-zinc-600">
                  {tr("battle.gmDetail.traits", {
                    traits: `${formatGmFacetLabel(getGmUnitType(gm), locale)}, ${formatGmFacetLabel(getGmUnitStyle(gm), locale)}`,
                  })}
                </div>
                <div className="text-zinc-600">
                  {tr("battle.gmDetail.nextHand", { sec: gm.spd > 0 ? Math.max(0, (1 - gm.ct) / gm.spd).toFixed(2) : "-" })}
                </div>
              </section>

              <section className="rounded border bg-zinc-50 p-3">
                <div className="mb-2 font-medium">{tr("battle.gmDetail.carriageDetail")}</div>
                <div className="space-y-2">
                  {carriage.slots.map((slotId, i) => {
                    const card = slotId ? inventoryById.get(slotId) ?? null : null
                    const def = card ? CARD_DEFS[card.cardId] : null
                    return (
                      <div key={`${carriage.id}-${i}`} className="rounded border bg-white p-2">
                        <div className="mb-1 flex items-center justify-between">
                          <div className="font-medium">{tr("battle.gmDetail.slot", { index: i + 1 })}</div>
                          {carriage.slotPointer === i ? <Badge variant="outline">{tr("battle.carriages.ptr")}</Badge> : null}
                        </div>
                        {card && def ? (
                          <div className="space-y-0.5 text-zinc-700">
                            <div>{translateCardName(locale, def)}</div>
                            <div className="text-zinc-600">{card.id}</div>
                            <div className="text-zinc-600">
                              {translateCardRole(locale, def.role)} / {def.uiShort ?? def.description ?? `${def.role} lv${card.level}`}
                            </div>
                            {def.uiTarget || def.uiNotes ? (
                              <div className="text-zinc-600">
                                {def.uiTarget ? `[${def.uiTarget}]` : ""} {def.uiNotes ?? ""}
                              </div>
                            ) : null}
                            <div className="text-zinc-600">w{getCardWeight(def)}</div>
                          </div>
                        ) : (
                          <div className="text-zinc-400">{tr("common.empty")}</div>
                        )}
                      </div>
                    )
                  })}
                  {carriage.slotPointer === 4 ? (
                    <div className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-800">{tr("battle.gmDetail.nextPointerOrganizing")}</div>
                  ) : null}
                </div>
              </section>

              <section className="rounded border bg-zinc-50 p-3">
                <div className="mb-2 font-medium">{tr("battle.gmDetail.recentGmEvents")}</div>
                <div className="space-y-1">
                  {relatedEvents.map((event, idx) => (
                    <div key={`${event.type}-${idx}`} className="rounded border bg-white px-2 py-1 text-zinc-700">
                      {formatBattleEvent(event, locale)}
                    </div>
                  ))}
                  {relatedEvents.length === 0 ? <div className="text-zinc-500">{tr("battle.gmDetail.noRelatedEvents")}</div> : null}
                </div>
              </section>
            </div>
          ) : (
            <div className="flex-1 px-4 py-3 text-xs text-zinc-500">{tr("battle.gmDetail.selectPrompt")}</div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
