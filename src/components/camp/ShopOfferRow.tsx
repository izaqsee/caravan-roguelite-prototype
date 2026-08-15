"use client"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CARD_DEFS } from "@/engine/content/cards"
import { getCardWeight } from "@/engine/weight"
import type { CardDef, CardOffer } from "@/engine/types"
import { t } from "@/i18n"
import { formatCardEffectSummary, translatePlayerFacingTerm, translateTargetLabel } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

type UiRole = NonNullable<CardDef["uiRole"]>

const UI_ROLE_LABEL: Record<UiRole, string> = {
  atk: "ATK",
  def: "DEF",
  heal: "HEAL",
  arcane: "ARCANE",
  utility: "UTILITY",
}

const UI_ROLE_CLASS: Record<UiRole, string> = {
  atk: "border-rose-200 bg-rose-100 text-rose-800",
  def: "border-blue-200 bg-blue-100 text-blue-800",
  heal: "border-emerald-200 bg-emerald-100 text-emerald-800",
  arcane: "border-indigo-200 bg-indigo-100 text-indigo-800",
  utility: "border-zinc-200 bg-zinc-100 text-zinc-700",
}

function rarityToRankNumber(rarity: CardOffer["rarity"]): number {
  switch (rarity) {
    case "C":
      return 1
    case "R":
      return 2
    case "SR":
      return 3
    case "SSR":
      return 4
  }
}

interface ShopOfferRowProps {
  offer: CardOffer
  price: number
  disabled?: boolean
  buyDisabledReason?: string
  onBuy: () => void
  testId?: string
}

export function ShopOfferRow({
  offer,
  price,
  disabled = false,
  buyDisabledReason,
  onBuy,
  testId,
}: ShopOfferRowProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  const def = CARD_DEFS[offer.cardId]
  const uiRole = (def?.uiRole ?? def?.role ?? "utility") as UiRole
  const targetLabel = tr("camp.shop.row.target")
  const detailLabel = tr("camp.shop.row.effect")
  const priceText = tr("camp.shop.row.price", { price })
  const weight = def ? getCardWeight(def) : "-"
  const rankText = `${tr("camp.offers.rank")} ${rarityToRankNumber(offer.rarity)}`
  const weightText = tr("camp.offers.weight", { weight })
  const titleText = def ? translatePlayerFacingTerm(locale, def.job) : offer.cardId
  const effectText = def ? formatCardEffectSummary(locale, def) : offer.cardId
  const targetText = def?.uiTarget ? translateTargetLabel(locale, def.uiTarget) : "-"

  return (
    <article
      className={[
        "rounded-xl border border-zinc-200 bg-zinc-50/70 p-3",
        disabled ? "opacity-75" : "transition hover:border-zinc-300 hover:bg-white",
      ].join(" ")}
      data-scene-item="true"
      data-scene-id={testId ? `${testId}-row` : `shop-offer-${offer.cardId}`}
      data-scene-panel="camp-shop-panel"
      data-scene-label={titleText}
      data-scene-detail={`${rankText} / ${targetText} / ${weightText}`}
      data-scene-state={priceText}
      data-scene-tone={disabled ? "panel" : "amber"}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="truncate text-base font-semibold text-zinc-900">{titleText}</div>
          <Badge variant="outline" className={["h-6 px-2 text-[11px]", UI_ROLE_CLASS[uiRole]].join(" ")}>
            {UI_ROLE_LABEL[uiRole]}
          </Badge>
          <Badge variant="outline" className="h-6 px-2 text-[11px] text-zinc-700">
            {rankText}
          </Badge>
          <Badge
            variant="outline"
            className="h-6 border-amber-300 bg-amber-100 px-2 text-[11px] font-semibold text-amber-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]"
          >
            {weightText}
          </Badge>
        </div>

        <div className="mt-3 flex items-stretch gap-2">
          <div className="flex w-16 shrink-0 flex-col rounded-lg border border-zinc-200 bg-white px-3 py-2 text-[11px] text-zinc-600">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">{targetLabel}</div>
            <div className="mt-1 break-words font-medium text-zinc-800">{targetText}</div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col rounded-lg border border-zinc-200 bg-white px-3 py-2 text-[11px] text-zinc-600">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-500">{detailLabel}</div>
            <div className="mt-1 break-words leading-relaxed text-zinc-700">{effectText}</div>
          </div>
          <div className="flex w-12 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-amber-50 px-2.5 py-2 text-center">
            <div className="text-sm font-semibold text-black">{priceText}</div>
          </div>
        </div>
        <Button
          data-testid={testId}
          data-scene-control="true"
          data-scene-id={testId ?? `shop-offer-${offer.cardId}-buy`}
          data-scene-kind="button"
          data-scene-tone="emerald"
          data-scene-variant="button"
          size="sm"
          variant="purchase"
          className="mt-3 h-10 w-full font-semibold"
          disabled={disabled}
          title={buyDisabledReason}
          onClick={onBuy}
        >
          {tr("common.buy")}
        </Button>
      </div>
      {disabled && buyDisabledReason ? <div className="mt-2 text-[10px] font-medium text-rose-700">{buyDisabledReason}</div> : null}
    </article>
  )
}
