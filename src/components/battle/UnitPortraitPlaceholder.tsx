"use client"

import { cn } from "@/lib/utils"

type PortraitTone = "ally" | "enemy" | "neutral"

interface UnitPortraitPlaceholderProps {
  tone: PortraitTone
  className?: string
}

const TONE_STYLES: Record<
  PortraitTone,
  { frame: string; glow: string; silhouette: string; shadow: string; base: string }
> = {
  ally: {
    frame: "border-sky-200/30",
    glow: "from-sky-300/25 via-cyan-200/10 to-transparent",
    silhouette: "from-slate-100/80 via-sky-200/30 to-sky-500/15",
    shadow: "bg-sky-300/20",
    base: "from-slate-900/95 via-slate-800/90 to-slate-950/95",
  },
  enemy: {
    frame: "border-rose-200/30",
    glow: "from-rose-300/25 via-orange-200/10 to-transparent",
    silhouette: "from-zinc-100/80 via-rose-200/30 to-rose-500/15",
    shadow: "bg-rose-300/20",
    base: "from-slate-950/95 via-[#3a1220]/90 to-slate-950/95",
  },
  neutral: {
    frame: "border-white/20",
    glow: "from-white/20 via-white/5 to-transparent",
    silhouette: "from-zinc-100/80 via-zinc-200/20 to-zinc-500/15",
    shadow: "bg-white/10",
    base: "from-slate-900/95 via-slate-800/90 to-slate-950/95",
  },
}

export function UnitPortraitPlaceholder({ tone, className }: UnitPortraitPlaceholderProps) {
  const style = TONE_STYLES[tone]

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden rounded-[24px] border bg-gradient-to-b shadow-[0_24px_50px_rgba(2,6,23,0.45)]",
        style.frame,
        style.base,
        className,
      )}
    >
      <div className={cn("absolute inset-0 bg-[radial-gradient(circle_at_50%_22%,rgba(255,255,255,0.18),transparent_60%)]", style.glow)} />
      <div className="absolute inset-x-[12%] top-[10%] h-[30%] rounded-full border border-white/10 bg-white/5 blur-sm" />
      <div className={cn("absolute left-1/2 top-[19%] h-[17%] w-[24%] -translate-x-1/2 rounded-full", style.silhouette)} />
      <div
        className={cn(
          "absolute left-1/2 top-[35%] h-[40%] w-[46%] -translate-x-1/2 rounded-t-[999px] rounded-b-[28px]",
          style.silhouette,
        )}
      />
      <div className={cn("absolute inset-x-[18%] bottom-[9%] h-[12%] rounded-full blur-xl", style.shadow)} />
      <div className="absolute inset-x-[12%] bottom-[11%] h-px bg-white/15" />
      <div className="absolute inset-y-0 right-0 w-[32%] bg-gradient-to-l from-white/10 to-transparent" />
    </div>
  )
}
