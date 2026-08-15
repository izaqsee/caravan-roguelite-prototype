"use client"

import type { CSSProperties } from "react"

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

interface CtRingGaugeProps {
  ratio: number
  inactive?: boolean
  size?: "sm" | "lg"
  ariaLabel?: string
}

export function CtRingGauge({ ratio, inactive = false, size = "sm", ariaLabel }: CtRingGaugeProps) {
  const clamped = clamp01(ratio)
  const px = size === "lg" ? 56 : 38
  const thickness = size === "lg" ? 2 : 2
  const fill = inactive ? "rgba(0,0,0,0.26)" : "#111"

  const style: CSSProperties = {
    width: px,
    height: px,
    borderRadius: "9999px",
    background: `conic-gradient(${fill} ${clamped * 360}deg, rgba(0,0,0,0.10) 0deg)`,
    WebkitMask:
      `radial-gradient(` +
      `farthest-side, ` +
      `transparent calc(50% - ${thickness}px), ` +
      `#000 calc(50% - ${thickness}px + 1px)` +
      `)`,
    mask:
      `radial-gradient(` +
      `farthest-side, ` +
      `transparent calc(50% - ${thickness}px), ` +
      `#000 calc(50% - ${thickness}px + 1px)` +
      `)`,
  }

  return <div aria-label={ariaLabel} className="inline-block shrink-0" style={style} />
}

