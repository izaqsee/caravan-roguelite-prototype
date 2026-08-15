"use client"

import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { formatGmFacetLabel, gmStyleBadgeClass, gmTypeBadgeClass } from "@/components/camp/gmPresentation"
import { CARD_DEFS } from "@/engine/content/cards"
import { getSpellDef } from "@/engine/content/spells"
import { getGmUnitStyle, getGmUnitType } from "@/engine/gmProfile"
import { getCardWeight, getGmUnitWeight } from "@/engine/weight"
import type { CardInstance, CarriageState, GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import {
  formatCompanionLabel,
  getCardRank,
  translateCardName,
  translateCardRole,
  translateGmQualityGrade,
  translatePlayerFacingTerm,
  translateSpellName,
  translateTargetLabel,
} from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function spellDetailText(locale: "ja" | "en", spellId: string): string {
  const spell = getSpellDef(spellId)
  if (!spell) {
    return translateSpellName(locale, spellId)
  }
  if (spell.effectKind === "damage" || spell.effectKind === "heal") {
    return `x${spell.mult ?? 1}`
  }
  if (spell.effectKind === "inflict_ailment") {
    return spell.ailment ? translatePlayerFacingTerm(locale, spell.ailment) : translatePlayerFacingTerm(locale, spell.effectKind)
  }
  if (spell.effectKind === "modify_stage") {
    return `${spell.stageStat?.toUpperCase()} ${spell.stageDelta && spell.stageDelta > 0 ? "+" : ""}${spell.stageDelta ?? 0} / ${spell.durationTurns ?? 0}t`
  }
  if (spell.effectKind === "cleanse_ailment") {
    return spell.remove?.map((entry) => translatePlayerFacingTerm(locale, entry)).join(", ") ?? translateSpellName(locale, "Cleanse")
  }
  if (spell.effectKind === "ward") {
    return `${spell.durationTurns ?? 0}t`
  }
  return translatePlayerFacingTerm(locale, spell.effectKind)
}

interface GMDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  gm: GMUnitState | null
  carriage: CarriageState | null
  inventoryById: Map<string, CardInstance>
}

export function GMDetailDrawer({
  open,
  onOpenChange,
  gm,
  carriage,
  inventoryById,
}: GMDetailDrawerProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  const usedWeight =
    carriage?.slots.reduce((sum, slotId) => {
      if (!slotId) {
        return sum
      }
      const card = inventoryById.get(slotId)
      const def = card ? CARD_DEFS[card.cardId] : null
      return sum + (def ? getCardWeight(def) : 0)
    }, 0) ?? 0
  const hpPct = gm ? (gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0) : 0
  const mpPct = gm ? (gm.mpMax > 0 ? (gm.mp / gm.mpMax) * 100 : 0) : 0
  const gmGrade = gm ? translateGmQualityGrade(locale, gm.qualityLevel ?? 0) : null

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex h-full flex-col p-0">
        <div className="flex h-full flex-col overflow-hidden">
          <SheetHeader className="shrink-0 border-b px-4 py-3">
            <SheetTitle>{gm ? formatCompanionLabel(locale, gm.slot, gm.name) : tr("camp.gmDetail.title")}</SheetTitle>
            <SheetDescription>{tr("camp.gmDetail.desc")}</SheetDescription>
          </SheetHeader>

          {gm && carriage ? (
            <div className="flex-1 space-y-4 overflow-auto px-4 py-3 text-xs">
              <section className="space-y-3 rounded border bg-zinc-50 p-3">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={gm.alive ? "secondary" : "outline"}>{gm.alive ? tr("common.alive") : tr("common.dead")}</Badge>
                  <Badge variant="outline" className={gmTypeBadgeClass(getGmUnitType(gm))}>
                    {formatGmFacetLabel(getGmUnitType(gm), locale)}
                  </Badge>
                  <Badge variant="outline" className={gmStyleBadgeClass(getGmUnitStyle(gm))}>
                    {formatGmFacetLabel(getGmUnitStyle(gm), locale)}
                  </Badge>
                  {gmGrade ? <Badge variant="outline">{gmGrade}</Badge> : null}
                  <Badge variant="outline">{tr("camp.gmDetail.weight", { used: usedWeight, cap: carriage.weightCap })}</Badge>
                </div>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>HP</span>
                      <span>{tr("camp.gmDetail.hpLine", { hp: gm.hp, hpMax: gm.hpMax })}</span>
                    </div>
                    <Progress value={clampPercent(hpPct)} />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>MP</span>
                      <span>{tr("camp.gmDetail.mpLine", { mp: gm.mp, mpMax: gm.mpMax })}</span>
                    </div>
                    <Progress value={clampPercent(mpPct)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded border bg-white p-2">{tr("camp.offers.weight", { weight: getGmUnitWeight(gm) })}</div>
                  <div className="rounded border bg-white p-2">{tr("camp.gmDetail.grade", { grade: gmGrade ?? "-" })}</div>
                  <div className="rounded border bg-white p-2">ATK {gm.atk}</div>
                  <div className="rounded border bg-white p-2">INT {gm.int}</div>
                  <div className="rounded border bg-white p-2">DEF {gm.def}</div>
                  <div className="rounded border bg-white p-2">SPD {gm.spd.toFixed(2)}</div>
                </div>
              </section>

              <section className="space-y-2 rounded border bg-zinc-50 p-3">
                <div className="font-medium">{tr("camp.gmDetail.spellsTitle")}</div>
                {gm.spellIds.length > 0 ? (
                  <div className="space-y-2">
                    {gm.spellIds.map((spellId) => {
                      const spell = getSpellDef(spellId)
                      return (
                        <div key={`${gm.id}-${spellId}`} className="rounded border bg-white p-2">
                          <div className="font-medium">{translateSpellName(locale, spell?.name ?? spellId)}</div>
                          <div className="text-zinc-600">
                            {tr("camp.gmDetail.spellMeta", {
                              mpCost: spell?.mpCost ?? 0,
                              target: translateTargetLabel(locale, spell?.target ?? "unknown"),
                            })}
                          </div>
                          <div className="text-zinc-600">{spellDetailText(locale, spellId)}</div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className="text-zinc-500">{tr("camp.gmDetail.noSpells")}</div>
                )}
              </section>

              <section className="space-y-2 rounded border bg-zinc-50 p-3">
                <div className="font-medium">{tr("camp.gmDetail.carriageSlots")}</div>
                <div className="grid grid-cols-2 gap-2">
                  {carriage.slots.map((slotId, index) => {
                    const card = slotId ? inventoryById.get(slotId) ?? null : null
                    const def = card ? CARD_DEFS[card.cardId] : null
                    return (
                      <div key={`${carriage.id}-${index}`} className="rounded border bg-white p-2">
                        <div className="text-zinc-500">{tr("camp.gmDetail.slot", { index: index + 1 })}</div>
                        {card && def ? (
                          <>
                            <div className="font-medium">{translateCardName(locale, def)}</div>
                            <div className="text-zinc-600">
                              {tr("camp.gmDetail.cardMeta", {
                                rank: getCardRank(card.cardId, def) ?? card.level,
                                level: card.level,
                                weight: getCardWeight(def),
                              })}
                            </div>
                            <div className="text-zinc-600">
                              {translateCardRole(locale, def.role)} / {def.uiShort ?? def.description ?? `${def.role} lv${card.level}`}
                            </div>
                            {def.uiTarget || def.uiNotes ? (
                              <div className="text-zinc-600">
                                {def.uiTarget ? `[${translateTargetLabel(locale, def.uiTarget)}]` : ""} {def.uiNotes ?? ""}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <div className="text-zinc-400">{tr("common.empty")}</div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          ) : (
            <div className="flex-1 px-4 py-3 text-xs text-zinc-500">{tr("camp.gmDetail.selectGm")}</div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
