"use client"

import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import type { GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import { useUiStore } from "@/store/uiStore"

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

interface GMCardCompactProps {
  gm: GMUnitState
  organizingNext: boolean
  onOpenDetail: () => void
}

export function GMCardCompact({ gm, organizingNext, onOpenDetail }: GMCardCompactProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string) => t(locale, key)
  const hpPct = gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0
  return (
    <button
      type="button"
      onClick={onOpenDetail}
      className={`w-full rounded border p-2 text-left ${gm.alive ? "border-zinc-200 bg-white" : "border-zinc-300 bg-zinc-100 text-zinc-500"}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="truncate text-sm font-medium">
          GM#{gm.slot} {gm.name}
        </div>
        <div className="flex items-center gap-1">
          {organizingNext ? (
            <Badge variant="outline" className="px-1 py-0 text-[10px] text-amber-700">
              {tr("battle.carriages.organizing")}
            </Badge>
          ) : null}
          <Badge variant={gm.alive ? "secondary" : "outline"} className="px-1 py-0 text-[10px]">
            {gm.alive ? tr("common.alive") : tr("common.dead")}
          </Badge>
        </div>
      </div>
      <div className="space-y-1 text-xs">
        <div className="flex items-center justify-between text-zinc-600">
          <span>
            HP {gm.hp}/{gm.hpMax}
          </span>
          <span>{Math.round(hpPct)}%</span>
        </div>
        <Progress value={clampPercent(hpPct)} className="h-2" />
        <div className="flex items-center justify-between text-zinc-600">
          <span>CT {gm.ct.toFixed(2)}</span>
          <span>SPD {gm.spd.toFixed(2)}</span>
        </div>
        <Progress value={clampPercent(gm.ct * 100)} className="h-2" />
        <div className="truncate text-zinc-600">
          A {gm.atk} / D {gm.def} / S {gm.spd.toFixed(2)}
        </div>
      </div>
    </button>
  )
}
