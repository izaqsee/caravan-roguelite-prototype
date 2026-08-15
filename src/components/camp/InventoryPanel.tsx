"use client"

import type { ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { EngineEvent } from "@/engine/types"
import { t } from "@/i18n"
import { translateCampManageReason } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

type ManageSelection =
  | { type: "inventory"; cardId: string }
  | { type: "carriage"; gmIndex: number; slotIndex: number; cardId: string }
  | null

interface InventoryPanelProps {
  selected: ManageSelection
  onClearSelection: () => void
  onUnequipSelected: () => void
  lastManageRejected: Extract<EngineEvent, { type: "MANAGE_REJECTED" }> | undefined
  inventoryCount: number
  unequippedCount: number
  title?: string
  subtitle?: string
  children?: ReactNode
}

export function InventoryPanel({
  selected,
  onClearSelection,
  onUnequipSelected,
  lastManageRejected,
  inventoryCount,
  unequippedCount,
  title,
  subtitle,
  children,
}: InventoryPanelProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const displayLastManageRejectedReason = lastManageRejected?.reason
    ? translateCampManageReason(locale, lastManageRejected.reason)
    : undefined

  return (
    <div className="h-full overflow-hidden rounded-lg border border-zinc-300/70 bg-white/80">
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b px-3 py-2">
          <div className="text-base font-semibold">{title ?? tr("camp.inventory.title")}</div>
          <div className="text-sm text-zinc-600">{subtitle ?? tr("camp.inventory.subtitle")}</div>
        </div>

        <div className="shrink-0 space-y-2 border-b px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-[11px]">
              {tr("camp.inventory.total", { count: inventoryCount })}
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              {tr("camp.inventory.uneq", { count: unequippedCount })}
            </Badge>
          </div>

          {selected ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-[11px]">
                {tr("camp.inventory.selected", { id: selected.cardId })}
              </Badge>
              <div className="text-xs text-zinc-600">{tr("camp.inventory.selectedHint")}</div>
            </div>
          ) : (
            <div className="text-xs text-zinc-600">{tr("camp.inventory.emptyHint")}</div>
          )}

          <div className="flex gap-1">
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={!selected} onClick={onClearSelection}>
              {tr("camp.inventory.clear")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="h-7 px-2 text-xs"
              disabled={!selected || selected.type !== "carriage"}
              onClick={onUnequipSelected}
            >
              {tr("camp.inventory.unequipSelected")}
            </Button>
          </div>

          {lastManageRejected ? (
            <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
              {displayLastManageRejectedReason}
            </div>
          ) : null}
        </div>

        <div className="flex-1 overflow-auto p-2">
          <div className="space-y-3">
            {children}
            <div className="rounded border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-600">
              {tr("camp.inventory.deckWorkHint")}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
