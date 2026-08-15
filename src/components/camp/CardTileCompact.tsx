"use client"

import type { CardDef, CardInstance } from "@/engine/types"
import { CARD_DEFS } from "@/engine/content/cards"
import { getCardWeight } from "@/engine/weight"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { t } from "@/i18n"
import {
  formatCardEffectDescription,
  formatCardEffectSummary,
  getCardRank,
  translateCampManageReason,
  translateCardName,
  translateCardRole,
  translateTargetLabel,
} from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

type TileSize = "compact" | "mini"
type DisplayMode = "default" | "shop" | "summary" | "deck"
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

interface CardTileCompactProps {
  cardId: string
  level?: number
  instanceId?: string
  weight?: number
  price?: number
  selected?: boolean
  disabled?: boolean
  onClick?: () => void
  className?: string
  size?: TileSize
  displayMode?: DisplayMode
  hintState?: "neutral" | "ok" | "blocked"
  hintReason?: string
  tooltipDisabled?: boolean
}

function toDeckCompactName(name: string): string {
  const sep = " - "
  const idx = name.indexOf(sep)
  if (idx <= 0) {
    return name
  }
  return name.slice(0, idx)
}

export function CardTileCompact({
  cardId,
  level = 1,
  instanceId,
  weight,
  price,
  selected = false,
  disabled = false,
  onClick,
  className,
  size = "compact",
  displayMode = "default",
  hintState = "neutral",
  hintReason,
  tooltipDisabled = false,
}: CardTileCompactProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  const def = CARD_DEFS[cardId]
  const isMini = size === "mini"
  const isShop = displayMode === "shop"
  const isSummary = displayMode === "summary"
  const isDeck = displayMode === "deck"
  const usesUiSummary = isShop || isSummary || isDeck

  const baseClass = cn(
    "rounded border text-left leading-tight transition",
    isMini ? "p-2 text-xs" : "p-2.5 text-sm",
    isShop ? "h-[88px] w-full" : "",
    selected ? "border-amber-500 bg-amber-50 ring-1 ring-amber-200" : "border-zinc-200 bg-white hover:border-zinc-300",
    hintState === "ok" && !selected ? "border-emerald-300 bg-emerald-50" : null,
    hintState === "blocked" && !selected ? "border-rose-300 bg-rose-50" : null,
    disabled ? "cursor-not-allowed opacity-60" : null,
    className,
  )

  const effectText = def ? formatCardEffectSummary(locale, def) : "-"
  const displayWeight = typeof weight === "number" ? weight : def ? getCardWeight(def) : "-"
  const weightText = tr("card.compact.weight", { weight: displayWeight })
  const priceText = typeof price === "number" ? tr("card.compact.price", { price }) : ""
  const shopPriceLabel = typeof price === "number" ? tr("camp.shop.row.price", { price }) : ""
  const roleLabel = def?.uiRole ? UI_ROLE_LABEL[def.uiRole] : null
  const targetText = def?.uiTarget ? translateTargetLabel(locale, def.uiTarget) : "-"
  const targetLabel = tr("camp.shop.row.target")
  const displayHintReason = hintReason ? translateCampManageReason(locale, hintReason) : undefined

  const localizedName = def ? translateCardName(locale, def) : cardId
  const headerName = isDeck ? toDeckCompactName(localizedName) : localizedName
  const rankNumber = def ? getCardRank(cardId, def) ?? level : level
  const content = isShop || isDeck ? (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 truncate text-[12px] font-semibold text-zinc-900">
          {headerName}
        </div>
        {roleLabel && def?.uiRole ? (
          <span className={cn("inline-flex shrink-0 rounded px-1.5 py-0.5 text-[11px] leading-none", UI_ROLE_CLASS[def.uiRole])}>
            {roleLabel}
          </span>
        ) : null}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-zinc-700">
        <div className="min-w-0 truncate">
          {`${targetLabel}: ${targetText} , ${weightText}`}
        </div>
        {isShop && shopPriceLabel ? <span className="shrink-0 font-semibold text-amber-700">{shopPriceLabel}</span> : null}
      </div>
      {hintState === "blocked" ? <div className="mt-1 text-[11px] font-medium text-rose-600">CAP</div> : null}
    </>
  ) : usesUiSummary ? (
    <>
      <div className="flex items-center justify-between gap-1">
        <div className="min-w-0">
          {roleLabel && def?.uiRole ? (
            <span className={cn("inline-flex shrink-0 rounded px-1.5 py-0.5 text-[11px] leading-none", UI_ROLE_CLASS[def.uiRole])}>
              {roleLabel}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="text-[11px] text-zinc-600">{weightText}</span>
          {hintState === "blocked" ? <span className="text-[11px] text-rose-600">CAP</span> : null}
        </div>
      </div>
      <div className="truncate text-[12px] font-semibold text-zinc-900">{localizedName}</div>
      <div className="flex items-center gap-1 text-[11px] text-zinc-600">
        <span className="shrink-0">{targetLabel}</span>
        <span className="truncate">{targetText}</span>
      </div>
    </>
  ) : (
    <>
      <div className="flex items-center justify-between gap-1">
        <div className="truncate font-medium">{localizedName}</div>
        {hintState === "blocked" ? <span className="text-[10px] text-rose-600">CAP</span> : null}
      </div>
      {instanceId && !isMini ? <div className="truncate text-[10px] text-zinc-500">{instanceId}</div> : null}
      <div className="truncate text-zinc-600">
        {`R${rankNumber ?? "?"}`} {translateCardRole(locale, def?.role ?? "?")} lv{level}
      </div>
      {!isMini ? (
        <div className="truncate text-zinc-600">
          {effectText} / {weightText} {priceText ? `/ ${priceText}` : ""}
        </div>
      ) : (
        <div className="truncate text-zinc-600">
          {def?.role ?? "?"}/R{rankNumber ?? "?"}/L{level}
        </div>
      )}
    </>
  )

  const tooltipBody = def ? (
    <div className="max-w-xs space-y-2">
      <div className="space-y-0.5">
        <div className="font-medium">{translateCardName(locale, def)}</div>
        {instanceId ? <div className="text-[11px] text-zinc-500">{instanceId}</div> : null}
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="rounded-full border border-zinc-300 bg-zinc-100 px-2 py-0.5">
          {tr("card.tooltip.role")} {translateCardRole(locale, def.role)}
        </span>
        <span className="rounded-full border border-zinc-300 bg-zinc-100 px-2 py-0.5">
          {tr("card.tooltip.weight")} {displayWeight}
        </span>
        {typeof price === "number" ? (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800">
            {tr("card.tooltip.price")} {price}g
          </span>
        ) : null}
      </div>
      <div className="rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-2">
        <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">
          {tr("card.tooltip.effect")}
        </div>
        <div className="mt-1 text-sm text-zinc-900">{formatCardEffectDescription(locale, def)}</div>
      </div>
      <div className="text-[11px] text-zinc-600">
        {`${tr("card.tooltip.rarity")} ${rankNumber ?? "?"} · ${tr("card.tooltip.level")} ${level} · ${translateTargetLabel(locale, def.uiTarget ?? "-")}`}
      </div>
      {displayHintReason ? <div className="text-[11px] font-medium text-rose-700">{displayHintReason}</div> : null}
    </div>
  ) : (
    <div>{cardId}</div>
  )

  const nativeTitle = tooltipDisabled ? undefined : displayHintReason

  const tileNode = onClick ? (
    <button type="button" className={baseClass} onClick={onClick} disabled={disabled} title={nativeTitle}>
      {content}
    </button>
  ) : (
    <div className={baseClass} title={nativeTitle}>
      {content}
    </div>
  )

  if (tooltipDisabled) {
    return tileNode
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {tileNode}
      </TooltipTrigger>
      <TooltipContent side="top" align="start">
        {tooltipBody}
      </TooltipContent>
    </Tooltip>
  )
}

export function CardTileFromInstance(props: {
  card: CardInstance
  price?: number
  selected?: boolean
  onClick?: () => void
  className?: string
  size?: TileSize
  displayMode?: DisplayMode
  hintState?: "neutral" | "ok" | "blocked"
  hintReason?: string
  tooltipDisabled?: boolean
}) {
  const { card, ...rest } = props
  return <CardTileCompact cardId={card.cardId} level={card.level} instanceId={card.id} weight={card.weight} {...rest} />
}
