"use client"

import { Progress } from "@/components/ui/progress"

type StatBarVariant = "hp" | "mp"

interface StatBarProps {
  label: "HP" | "MP"
  cur: number
  max: number
  variant: StatBarVariant
  muted?: boolean
}

function normalize(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, value)
}

function toDisplay(value: number): string {
  const safe = normalize(value)
  return Number.isInteger(safe) ? `${safe}` : safe.toFixed(1)
}

function clampPercent(current: number, max: number): number {
  const maxSafe = normalize(max)
  if (maxSafe <= 0) {
    return 0
  }
  const currentSafe = normalize(current)
  return Math.max(0, Math.min(100, (currentSafe / maxSafe) * 100))
}

export function StatBar({ label, cur, max, variant, muted = false }: StatBarProps) {
  const percent = clampPercent(cur, max)
  const barClasses = muted
    ? { track: "bg-zinc-200", indicator: "bg-zinc-400", label: "text-zinc-500" }
    : variant === "hp"
      ? { track: "bg-emerald-100", indicator: "bg-emerald-500", label: "text-zinc-700" }
      : { track: "bg-blue-100", indicator: "bg-blue-500", label: "text-zinc-700" }

  return (
    <div className="space-y-0.5">
      <div className={`text-[11px] font-medium ${barClasses.label}`}>{`${label}: ${toDisplay(cur)}/${toDisplay(max)}`}</div>
      <Progress value={percent} className={`h-2 ${barClasses.track}`} indicatorClassName={barClasses.indicator} />
    </div>
  )
}
