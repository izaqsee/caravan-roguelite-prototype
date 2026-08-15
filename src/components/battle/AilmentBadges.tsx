"use client"

import type { AilmentType, BindState } from "@/engine/types"

type AilmentState = { type: AilmentType; remainingTurns: number | null }
type StatusType = AilmentType | "bind"

export interface AilmentBadgeVm {
  type: StatusType
  label: string
  turnsLeft: number
}

const STATUS_ORDER: Record<StatusType, number> = {
  bind: 0,
  sleep: 1,
  silence: 2,
  poison: 3,
}

const STATUS_LABEL: Record<StatusType, string> = {
  bind: "BIND",
  poison: "POISON",
  sleep: "SLEEP",
  silence: "SILENCE",
}

const STATUS_CLASS: Record<StatusType, string> = {
  bind: "bg-amber-500 text-black",
  poison: "bg-violet-600 text-white",
  sleep: "bg-cyan-400 text-white",
  silence: "bg-zinc-500 text-white",
}

function normalizeTurns(value: number | null | undefined): number {
  if (value === null || value === undefined) {
    return 1
  }
  if (!Number.isFinite(value)) {
    return 1
  }
  return Math.max(0, Math.floor(value))
}

export function getAilmentBadges(
  input: AilmentState | AilmentState[] | null | undefined,
  bind?: BindState | null,
): AilmentBadgeVm[] {
  const source = Array.isArray(input) ? input : input ? [input] : []
  if (source.length <= 0 && !bind) {
    return []
  }

  const byType = new Map<StatusType, number>()
  for (const ailment of source) {
    const turnsLeft = normalizeTurns(ailment.remainingTurns)
    const prev = byType.get(ailment.type)
    byType.set(ailment.type, prev === undefined ? turnsLeft : Math.max(prev, turnsLeft))
  }
  if (bind) {
    const turnsLeft = normalizeTurns(bind.remainingTurns)
    const prev = byType.get("bind")
    byType.set("bind", prev === undefined ? turnsLeft : Math.max(prev, turnsLeft))
  }

  return Array.from(byType.entries())
    .sort((a, b) => STATUS_ORDER[a[0]] - STATUS_ORDER[b[0]])
    .map(([type, turnsLeft]) => ({
      type,
      label: STATUS_LABEL[type],
      turnsLeft,
    }))
}

interface AilmentBadgesProps {
  ailments: AilmentState | AilmentState[] | null | undefined
  bind?: BindState | null
  emptyLabel?: string
  className?: string
}

export function AilmentBadges({ ailments, bind, emptyLabel = "-", className }: AilmentBadgesProps) {
  const badges = getAilmentBadges(ailments, bind)
  if (badges.length <= 0) {
    return <span className="text-[11px] text-zinc-500">{emptyLabel}</span>
  }

  return (
    <div className={["flex min-w-0 flex-wrap items-center gap-1", className].filter(Boolean).join(" ")}>
      {badges.map((badge) => (
        <span
          key={badge.type}
          className={[
            "inline-flex h-5 items-center rounded-full px-2 text-[10px] font-semibold leading-none tracking-[0.02em]",
            STATUS_CLASS[badge.type],
          ].join(" ")}
        >
          {`${badge.label} ${badge.turnsLeft}`}
        </span>
      ))}
    </div>
  )
}
