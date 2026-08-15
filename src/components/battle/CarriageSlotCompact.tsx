"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { CARD_DEFS } from "@/engine/content/cards"
import { getCardWeight } from "@/engine/weight"
import type { CardDef, CardInstance } from "@/engine/types"
import { t } from "@/i18n"
import { formatCardEffectDescription, formatCardEffectSummary, translateCardName, translateCardRole, translateTargetLabel } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

interface CarriageSlotCompactProps {
  card: CardInstance | null
  slotIndex: number
  pointerActive?: boolean
}

type UiRole = NonNullable<CardDef["uiRole"]>

const UI_ROLE_LABEL: Record<UiRole, string> = {
  atk: "ATK",
  def: "DEF",
  heal: "HEAL",
  arcane: "ARCANE",
  utility: "UTILITY",
}

const UI_ROLE_CLASS: Record<UiRole, string> = {
  atk: "bg-rose-100 text-rose-800 border border-rose-200",
  def: "bg-blue-100 text-blue-800 border border-blue-200",
  heal: "bg-emerald-100 text-emerald-800 border border-emerald-200",
  arcane: "bg-indigo-100 text-indigo-800 border border-indigo-200",
  utility: "bg-zinc-100 text-zinc-700 border border-zinc-200",
}

export function CarriageSlotCompact({ card, slotIndex, pointerActive = false }: CarriageSlotCompactProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  if (!card) {
    return (
      <div className={`h-full rounded-xl border p-1.5 text-[10px] leading-tight ${pointerActive ? "border-amber-300/45 bg-amber-300/15" : "border-white/10 bg-white/5"}`}>
        <div className="flex items-center justify-between text-slate-300">
          <span>{tr("camp.gmRow.slot", { index: slotIndex + 1 })}</span>
          {pointerActive ? <span className="text-[9px] text-amber-200">{tr("battle.carriages.ptr")}</span> : null}
        </div>
        <div className="mt-0.5 text-slate-500">{tr("common.empty")}</div>
      </div>
    )
  }

  const def = CARD_DEFS[card.cardId]
  const roleLabel = def?.uiRole ? UI_ROLE_LABEL[def.uiRole] : null
  const summaryText = def ? formatCardEffectSummary(locale, def) : `${card.role} lv${card.level}`
  const targetText = def?.uiTarget ? translateTargetLabel(locale, def.uiTarget) : null

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className={`h-full rounded-xl border p-1.5 text-[10px] leading-tight ${pointerActive ? "border-amber-300/45 bg-amber-300/15" : "border-white/10 bg-slate-950/45 text-slate-100"}`}>
          <div className="flex items-center justify-between gap-1">
            <div className="truncate font-medium">{def ? translateCardName(locale, def) : card.cardId}</div>
            {pointerActive ? <span className="text-[9px] text-amber-200">{tr("battle.carriages.ptr")}</span> : null}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-slate-300">
            {roleLabel && def?.uiRole ? (
              <span className={`inline-flex shrink-0 rounded px-1 py-0.5 text-[10px] leading-none ${UI_ROLE_CLASS[def.uiRole]}`}>
                {roleLabel}
              </span>
            ) : null}
            <span className="truncate">{summaryText}</span>
            {targetText ? <span className="shrink-0 text-[10px] text-slate-500">[{targetText}]</span> : null}
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="left" align="start">
        <div className="space-y-1">
          <div className="font-medium">{def ? translateCardName(locale, def) : card.cardId}</div>
          <div className="text-zinc-600">{card.id}</div>
          <div>{tr("card.tooltip.role")}={translateCardRole(locale, def?.role ?? card.role)}</div>
          <div>{tr("card.tooltip.rarity")}={def?.rarity ?? card.rarity}</div>
          <div>{tr("card.tooltip.level")}={card.level}</div>
          <div>{tr("card.tooltip.effect")}={def ? formatCardEffectDescription(locale, def) : `${card.role} lv${card.level}`}</div>
          <div>{tr("card.tooltip.weight")}={def ? getCardWeight(def) : "-"}</div>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
