"use client"

import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { CardTileFromInstance } from "@/components/camp/CardTileCompact"
import { getGmUnitStyle, getGmUnitType } from "@/engine/gmProfile"
import type { CardInstance, CarriageState, GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import { translateCampManageReason } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

interface GMRowCompactProps {
  gm: GMUnitState
  gmIndex: number
  carriage: CarriageState | null
  inventoryById: Map<string, CardInstance>
  usedWeight: number
  isSelectedSlot: (gmIndex: number, slotIndex: number) => boolean
  getSlotHint: (gmIndex: number, slotIndex: number) => { state: "neutral" | "ok" | "blocked"; reason?: string }
  onSlotClick: (gmIndex: number, slotIndex: number, slotCardId: string | null) => void
  onDismissCarriageCard: (gmIndex: number, slotIndex: number) => void
  onOpenDetail: (gmIndex: number) => void
}

export function GMRowCompact({
  gm,
  gmIndex,
  carriage,
  inventoryById,
  usedWeight,
  isSelectedSlot,
  getSlotHint,
  onSlotClick,
  onDismissCarriageCard,
  onOpenDetail,
}: GMRowCompactProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const hpPct = gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0
  const tagPreview = [getGmUnitType(gm), getGmUnitStyle(gm)]

  return (
    <div className="rounded border border-zinc-200 bg-white p-2">
      <div className="mb-2 flex items-start justify-between gap-2">
        <button type="button" className="min-w-0 text-left" onClick={() => onOpenDetail(gmIndex)}>
          <div className="truncate text-sm font-medium">
            GM#{gm.slot} {gm.name}
          </div>
          <div className="truncate text-[11px] text-zinc-600">
            ATT {gm.atk} / DEF {gm.def} / SPD {gm.spd.toFixed(2)}
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant={gm.alive ? "secondary" : "outline"} className="px-1 py-0 text-[10px]">
            {gm.alive ? tr("common.alive") : tr("common.dead")}
          </Badge>
          <Badge variant="outline" className="px-1 py-0 text-[10px]">
            {tr("camp.gmRow.weight", { used: usedWeight, cap: carriage?.weightCap ?? 6 })}
          </Badge>
        </div>
      </div>

      <div className="mb-2 space-y-1">
        <div className="flex items-center justify-between text-[11px] text-zinc-600">
          <span>
            {tr("camp.gmRow.hp", { hp: gm.hp, hpMax: gm.hpMax })}
          </span>
          <span>CT {gm.ct.toFixed(2)}</span>
        </div>
        <Progress value={clampPercent(hpPct)} />
      </div>

      <div className="mb-2 flex min-h-5 flex-wrap items-center gap-1">
        {tagPreview.map((tag) => (
          <span key={tag} className="rounded border bg-zinc-50 px-1 py-0 text-[10px] text-zinc-700">
            {tag}
          </span>
        ))}
      </div>

      <div className="mb-2 grid grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((slotIndex) => {
          const slotId = carriage?.slots[slotIndex] ?? null
          const slotCard = slotId ? inventoryById.get(slotId) ?? null : null
          const hint = getSlotHint(gmIndex, slotIndex)
          const displayHintReason = hint.reason ? translateCampManageReason(locale, hint.reason) : undefined
          return slotCard ? (
            <div key={`${gm.id}-${slotIndex}`} className="relative">
              <CardTileFromInstance
                card={slotCard}
                size="mini"
                displayMode="summary"
                selected={isSelectedSlot(gmIndex, slotIndex)}
                hintState={hint.state}
                hintReason={displayHintReason}
                onClick={() => onSlotClick(gmIndex, slotIndex, slotId)}
              />
              <button
                type="button"
                className="absolute right-0.5 top-0.5 z-10 h-4 w-4 rounded border border-rose-300 bg-white/90 text-[10px] leading-none text-rose-600 hover:bg-rose-50"
                title={tr("camp.inventory.dismiss")}
                onClick={(e) => {
                  e.stopPropagation()
                  onDismissCarriageCard(gmIndex, slotIndex)
                }}
              >
                x
              </button>
            </div>
          ) : (
            <button
              key={`${gm.id}-${slotIndex}`}
              type="button"
              title={displayHintReason}
              onClick={() => onSlotClick(gmIndex, slotIndex, null)}
              className={[
                "rounded border p-1.5 text-left text-[11px] leading-tight",
                isSelectedSlot(gmIndex, slotIndex)
                  ? "border-amber-500 bg-amber-50 ring-1 ring-amber-200"
                  : hint.state === "blocked"
                    ? "border-rose-300 bg-rose-50"
                    : hint.state === "ok"
                      ? "border-emerald-300 bg-emerald-50"
                      : "border-zinc-200 bg-zinc-50 hover:border-zinc-300",
              ].join(" ")}
            >
              <div className="text-zinc-500">{tr("camp.gmRow.slot", { index: slotIndex + 1 })}</div>
              <div className="text-zinc-400">{tr("common.empty")}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
