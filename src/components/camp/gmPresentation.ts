import type { GMStyle, GMType } from "@/engine/types"
import type { Locale } from "@/i18n"
import { translatePlayerFacingTerm } from "@/i18n/playerFacing"

export function formatGmFacetLabel(value: string, locale: Locale = "en"): string {
  return translatePlayerFacingTerm(locale, value)
}

export function gmTypeBadgeClass(type: GMType): string {
  switch (type) {
    case "physical":
      return "border-amber-300 bg-amber-50 text-amber-900"
    case "mystic":
      return "border-sky-300 bg-sky-50 text-sky-900"
    case "support":
      return "border-emerald-300 bg-emerald-50 text-emerald-900"
    case "trick":
      return "border-violet-300 bg-violet-50 text-violet-900"
    default:
      return "border-zinc-300 bg-zinc-50 text-zinc-800"
  }
}

export function gmStyleBadgeClass(style: GMStyle): string {
  switch (style) {
    case "tank":
      return "border-stone-300 bg-stone-50 text-stone-900"
    case "striker":
      return "border-rose-300 bg-rose-50 text-rose-900"
    case "caster":
      return "border-indigo-300 bg-indigo-50 text-indigo-900"
    case "healer":
      return "border-green-300 bg-green-50 text-green-900"
    case "buffer":
      return "border-teal-300 bg-teal-50 text-teal-900"
    case "debuffer":
      return "border-orange-300 bg-orange-50 text-orange-900"
    case "scout":
      return "border-cyan-300 bg-cyan-50 text-cyan-900"
    default:
      return "border-zinc-300 bg-zinc-50 text-zinc-800"
  }
}
