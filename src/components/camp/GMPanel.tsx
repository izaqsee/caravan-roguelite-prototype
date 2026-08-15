"use client"

import { useMemo, useState } from "react"
import { useDraggable, useDroppable } from "@dnd-kit/core"
import { Trash2 } from "lucide-react"

import { CardTileFromInstance } from "@/components/camp/CardTileCompact"
import { GMDetailDrawer } from "@/components/camp/GMDetailDrawer"
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { UnequippedCardsPanel } from "@/components/camp/UnequippedCardsPanel"
import { formatGmFacetLabel, gmStyleBadgeClass, gmTypeBadgeClass } from "@/components/camp/gmPresentation"
import {
  CAMP_DND_CARRIAGE_CARD,
  CAMP_DND_DISMISS_BIN,
  CAMP_DND_GM_SLOT,
  carriageCardDragId,
  dismissBinDropId,
  gmSlotDropId,
} from "@/components/camp/campDnd"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { computeJobChain, extractCardChainGroupId, extractCardRank } from "@/engine/combo"
import { CARD_DEFS } from "@/engine/content/cards"
import { getSpellDef } from "@/engine/content/spells"
import { getGmUnitStyle, getGmUnitType } from "@/engine/gmProfile"
import type { CardInstance, CardJob, CarriageState, EngineEvent, GMUnitState } from "@/engine/types"
import { getCarriageUsedWeight, getGmUnitWeight } from "@/engine/weight"
import { t, type Locale } from "@/i18n"
import {
  formatChainTierTooltip,
  translateCardName,
  formatCompanionShortLabel,
  translateCampManageReason,
  translateGmName,
  translateGmQualityGrade,
  translatePlayerFacingTerm,
  translateSpellName,
} from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

interface GMPanelProps {
  gms: GMUnitState[]
  carriages: CarriageState[]
  inventoryById: Map<string, CardInstance>
  inventory: CardInstance[]
  isSelectedSlot: (gmIndex: number, slotIndex: number) => boolean
  getSlotHint: (gmIndex: number, slotIndex: number) => { state: "neutral" | "ok" | "blocked"; reason?: string }
  onSlotClick: (gmIndex: number, slotIndex: number, slotCardId: string | null) => void
  lastManageRejected: Extract<EngineEvent, { type: "MANAGE_REJECTED" }> | undefined
  unequippedCards: CardInstance[]
  selectedInventoryCardId: string | null
  onSelectInventoryCard: (cardId: string) => void
  onInventoryAreaClick?: () => void
  dragActive?: boolean
  getDragSlotDropState?: (gmIndex: number, slotIndex: number) => { canDrop: boolean; reason?: string }
  dismissDropState?: { canDrop: boolean; reason?: string }
  dismissPreviewGold?: number | null
  inventoryDropCanDrop?: boolean
  title?: string
  subtitle?: string
  helpBubble?: { label: string; body: string; href?: string; testId?: string }
  suppressHoverTitle?: boolean
}

type ChainTier = 2 | 3 | 4

interface ChainSlotPreview {
  tier: ChainTier
  count: 2 | 3 | 4
}

interface ChainBlockPreview {
  tier: ChainTier
  count: 2 | 3 | 4
  job: CardJob
  jobLabel: string
  startSlot: number
  endSlot: number
}

const CHAIN_TIER_STYLES: Record<
  ChainTier,
  { slotRing: string; bar: string; chip: string; outcome: string; range: string; railActive: string; railIdle: string }
> = {
  2: {
    slotRing: "ring-1 ring-inset ring-amber-200/90",
    bar: "bg-amber-400",
    chip: "border-amber-200 bg-amber-50 text-amber-900",
    outcome: "border-zinc-200 bg-white text-zinc-700",
    range: "border-amber-100 bg-amber-50/60 text-amber-700",
    railActive: "bg-amber-50 text-amber-900",
    railIdle: "bg-zinc-100 text-zinc-400",
  },
  3: {
    slotRing: "ring-1 ring-inset ring-sky-200/90",
    bar: "bg-sky-500",
    chip: "border-sky-200 bg-sky-50 text-sky-900",
    outcome: "border-zinc-200 bg-white text-zinc-700",
    range: "border-sky-100 bg-sky-50/60 text-sky-700",
    railActive: "bg-sky-50 text-sky-900",
    railIdle: "bg-zinc-100 text-zinc-400",
  },
  4: {
    slotRing: "ring-2 ring-inset ring-violet-300 shadow-[inset_0_0_0_1px_rgba(109,40,217,0.12)]",
    bar: "bg-violet-600",
    chip: "border-violet-300 bg-violet-50 text-violet-950 shadow-sm",
    outcome: "border-violet-300 bg-violet-100 text-violet-900",
    range: "border-violet-200 bg-white text-violet-800",
    railActive: "bg-violet-600 text-white",
    railIdle: "bg-zinc-100 text-zinc-400",
  },
}

function buildCarriageChainPreview(
  locale: Locale,
  carriage: CarriageState | null,
  inventoryById: Map<string, CardInstance>,
): { slots: Array<ChainSlotPreview | null>; blocks: ChainBlockPreview[] } {
  const empty = { slots: [null, null, null, null] as Array<ChainSlotPreview | null>, blocks: [] as ChainBlockPreview[] }
  if (!carriage) {
    return empty
  }

  const slotViews = carriage.slots.map((slotId) => {
    const slotCard = slotId ? inventoryById.get(slotId) ?? null : null
    const def = slotCard ? CARD_DEFS[slotCard.cardId] : null
    if (!slotCard || !def?.job) {
      return {
        kind: "wait" as const,
        job: null,
        available: false,
        cardId: null,
        cardRank: 1,
        chainGroupId: null,
      }
    }
    return {
      kind: "card" as const,
      job: def.job,
      available: true,
      cardId: slotCard.cardId,
      cardRank: extractCardRank(slotCard.cardId),
      chainGroupId: extractCardChainGroupId(slotCard.cardId),
    }
  })

  const chainResults = slotViews.map((_, slotIndex) => computeJobChain(slotViews, slotIndex))
  const slots: Array<ChainSlotPreview | null> = [null, null, null, null]
  const blocks: ChainBlockPreview[] = []

  chainResults.forEach((result, slotIndex) => {
    if (!result.isBlockHead || result.blockLen < 2 || result.tier < 2) {
      return
    }
    const tier = result.tier as ChainTier
    const count = Math.max(2, Math.min(4, result.blockLen)) as 2 | 3 | 4
    const job = slotViews[slotIndex]?.job
    if (!job) {
      return
    }
    blocks.push({
      tier,
      count,
      job,
      jobLabel: translatePlayerFacingTerm(locale, job),
      startSlot: (result.blockSlotIndices[0] ?? slotIndex) + 1,
      endSlot: (result.blockSlotIndices[result.blockSlotIndices.length - 1] ?? slotIndex) + 1,
    })

    result.blockSlotIndices.forEach((memberSlotIndex) => {
      if (memberSlotIndex < 0 || memberSlotIndex >= slots.length) {
        return
      }
      slots[memberSlotIndex] = {
        tier,
        count,
      }
    })
  })

  return { slots, blocks }
}

function DroppableSlot({
  gmIndex,
  slotIndex,
  enabled,
  className,
  title,
  onClick,
  children,
  dragActive = false,
  canDrop = true,
  sceneId,
  sceneLabel,
  sceneDetail,
  sceneState,
  sceneTone,
}: {
  gmIndex: number
  slotIndex: number
  enabled: boolean
  className: string
  title?: string
  onClick?: () => void
  children: React.ReactNode
  dragActive?: boolean
  canDrop?: boolean
  sceneId?: string
  sceneLabel?: string
  sceneDetail?: string
  sceneState?: string
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet"
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: gmSlotDropId(gmIndex, slotIndex),
    disabled: !enabled,
    data: enabled
      ? {
          type: CAMP_DND_GM_SLOT,
          gmIndex,
          slotIndex,
        }
      : undefined,
  })

  const dropToneClass = !dragActive
    ? ""
    : canDrop
      ? "border-emerald-300 bg-emerald-50/60 ring-1 ring-emerald-200"
      : "border-rose-300 border-dashed bg-rose-50/45 opacity-90"
  const dropHoverClass = !dragActive
    ? enabled && isOver
      ? "ring-2 ring-sky-300 border-sky-400 bg-sky-50/80"
      : ""
    : enabled && isOver
      ? canDrop
        ? "ring-2 ring-emerald-400 border-emerald-500 bg-emerald-100/65"
        : "ring-2 ring-rose-300 border-rose-400 bg-rose-100/70"
      : ""
  const mergedClassName = [className, dropToneClass, dropHoverClass].join(" ")

  if (onClick) {
    return (
      <button
        type="button"
        ref={setNodeRef}
        title={title}
        onClick={onClick}
        className={mergedClassName}
        data-scene-item={sceneLabel ? "true" : undefined}
        data-scene-id={sceneId}
        data-scene-panel="camp-gm-panel"
        data-scene-label={sceneLabel}
        data-scene-detail={sceneDetail}
        data-scene-state={sceneState}
        data-scene-tone={sceneTone}
      >
        {children}
      </button>
    )
  }

  return (
    <div
      ref={setNodeRef}
      className={mergedClassName}
      title={title}
      data-scene-item={sceneLabel ? "true" : undefined}
      data-scene-id={sceneId}
      data-scene-panel="camp-gm-panel"
      data-scene-label={sceneLabel}
      data-scene-detail={sceneDetail}
      data-scene-state={sceneState}
      data-scene-tone={sceneTone}
    >
      {children}
    </div>
  )
}

function ChainSlotDecor({ tier }: { tier: ChainTier }) {
  const tone = CHAIN_TIER_STYLES[tier]
  return (
    <div className={["pointer-events-none absolute inset-x-0 top-0 h-1", tone.bar].join(" ")} />
  )
}

function ChainRail({
  tier,
  startSlot,
  endSlot,
}: {
  tier: ChainTier
  startSlot: number
  endSlot: number
}) {
  const tone = CHAIN_TIER_STYLES[tier]

  return (
    <div className="overflow-hidden rounded-full border border-black/10 bg-white">
      <div className="grid grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => {
          const slotNumber = index + 1
          const active = slotNumber >= startSlot && slotNumber <= endSlot
          return (
            <div
              key={`chain-rail-${slotNumber}`}
              className={[
                "flex h-6 items-center justify-center border-r border-white/70 text-[10px] font-semibold leading-none last:border-r-0",
                active ? tone.railActive : tone.railIdle,
              ].join(" ")}
            >
              {`S${slotNumber}`}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DismissDropBin({
  dragActive = false,
  canDrop = false,
  reason,
  title,
  subtitle,
  suppressHoverTitle = false,
  sceneTone = "enemy",
}: {
  dragActive?: boolean
  canDrop?: boolean
  reason?: string
  title: string
  subtitle: string
  suppressHoverTitle?: boolean
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet"
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: dismissBinDropId(),
    data: {
      type: CAMP_DND_DISMISS_BIN,
    },
  })

  const dropToneClass = !dragActive
    ? "border-zinc-300 bg-zinc-100/75 text-zinc-700"
    : canDrop
      ? "border-amber-400 bg-amber-50 text-amber-800"
      : "border-rose-300 border-dashed bg-rose-50/60 text-rose-700"
  const dropHoverClass = !dragActive
    ? ""
    : isOver
      ? canDrop
        ? "ring-2 ring-amber-300 border-amber-500 bg-amber-100"
        : "ring-2 ring-rose-300 border-rose-500 bg-rose-100"
      : ""

  return (
    <div
      ref={setNodeRef}
      title={suppressHoverTitle ? undefined : reason}
      data-scene-item="true"
      data-scene-id="camp-dismiss-bin"
      data-scene-panel="camp-gm-panel"
      data-scene-label={title}
      data-scene-detail={subtitle}
      data-scene-state={canDrop ? "Drop" : undefined}
      data-scene-tone={sceneTone}
      className={[
        "inline-flex min-h-16 w-32 flex-col items-center justify-center gap-1 rounded-md border px-2 py-2 text-center shadow-sm transition",
        dropToneClass,
        dropHoverClass,
      ].join(" ")}
    >
      <Trash2 className="h-5 w-5" aria-hidden="true" />
      <div className="text-xs font-semibold leading-none">{title}</div>
      <div className="truncate text-[11px] leading-none opacity-90">{subtitle}</div>
    </div>
  )
}

function DraggableCarriageSlot({
  gmIndex,
  slotIndex,
  slotId,
  slotCard,
  slotClassName,
  hintReason,
  onSlotClick,
  suppressHoverTitle = false,
  slotCanDrop = true,
  dragActive = false,
  chainDecor,
  sceneId,
  sceneLabel,
  sceneDetail,
  sceneState,
  sceneTone,
}: {
  gmIndex: number
  slotIndex: number
  slotId: string
  slotCard: CardInstance
  slotClassName: string
  hintReason?: string
  onSlotClick: (gmIndex: number, slotIndex: number, slotCardId: string | null) => void
  suppressHoverTitle?: boolean
  slotCanDrop?: boolean
  dragActive?: boolean
  chainDecor?: React.ReactNode
  sceneId?: string
  sceneLabel?: string
  sceneDetail?: string
  sceneState?: string
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet"
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: carriageCardDragId(gmIndex, slotIndex, slotId),
    data: {
      type: CAMP_DND_CARRIAGE_CARD,
      cardId: slotId,
      gmIndex,
      slotIndex,
    },
  })

  const dragStyle = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : undefined

  return (
    <DroppableSlot
      gmIndex={gmIndex}
      slotIndex={slotIndex}
      enabled
      title={suppressHoverTitle ? undefined : hintReason}
      onClick={() => onSlotClick(gmIndex, slotIndex, slotId)}
      className={slotClassName}
      dragActive={dragActive}
      canDrop={slotCanDrop}
      sceneId={sceneId}
      sceneLabel={sceneLabel}
      sceneDetail={sceneDetail}
      sceneState={sceneState}
      sceneTone={sceneTone}
    >
      {chainDecor}
      <div
        ref={setNodeRef}
        style={dragStyle}
        {...attributes}
        {...listeners}
        className={["h-full min-w-0 touch-none", isDragging ? "cursor-grabbing opacity-45" : "cursor-grab"].join(" ")}
      >
        <CardTileFromInstance card={slotCard} displayMode="deck" tooltipDisabled={suppressHoverTitle} />
      </div>
    </DroppableSlot>
  )
}

export function GMPanel({
  gms,
  carriages,
  inventoryById,
  inventory,
  isSelectedSlot,
  getSlotHint,
  onSlotClick,
  lastManageRejected,
  unequippedCards,
  selectedInventoryCardId,
  onSelectInventoryCard,
  onInventoryAreaClick,
  dragActive = false,
  getDragSlotDropState,
  dismissDropState,
  dismissPreviewGold = null,
  inventoryDropCanDrop = false,
  title,
  subtitle,
  helpBubble,
  suppressHoverTitle = false,
}: GMPanelProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const [detailIndex, setDetailIndex] = useState<number | null>(null)

  const gmSlots = useMemo(
    () => Array.from({ length: Math.max(3, gms.length) }, (_, index) => gms[index] ?? null),
    [gms],
  )
  const detailGm = detailIndex !== null ? gms[detailIndex] ?? null : null
  const detailCarriage = detailGm ? carriages[detailGm.carriageIndex] ?? null : null
  const dismissTitle = tr("camp.inventory.dismiss")
  const dismissSubtitle =
    dismissPreviewGold && dismissPreviewGold > 0
      ? tr("camp.gmPanel.dismissDropHereRefund", { gold: dismissPreviewGold })
      : tr("camp.gmPanel.dismissDropHere")
  const displayDismissReason = dismissDropState?.reason ? translateCampManageReason(locale, dismissDropState.reason) : undefined
  const displayLastManageRejectedReason = lastManageRejected?.reason
    ? translateCampManageReason(locale, lastManageRejected.reason)
    : undefined

  const inventoryByIdForDrawer = useMemo(
    () => new Map<string, CardInstance>(inventory.map((card) => [card.id, card])),
    [inventory],
  )

  function getSlotClass(
    selectedSlot: boolean,
    hintState: "neutral" | "ok" | "blocked",
    occupied: boolean,
    disabled = false,
  ): string {
    const toneClass = selectedSlot
      ? "border-amber-400 bg-amber-50 ring-1 ring-amber-200"
      : hintState === "blocked"
        ? "border-rose-300 bg-rose-50"
        : hintState === "ok"
          ? "border-emerald-300 bg-emerald-50"
          : occupied
            ? "border-zinc-300 bg-white hover:bg-zinc-50"
            : "border-zinc-300 bg-zinc-100/80 hover:bg-zinc-100"

    return [
      "relative h-[128px] overflow-hidden rounded-md border p-2.5 text-left shadow-sm transition",
      toneClass,
      disabled ? "cursor-not-allowed border-zinc-300 bg-zinc-100 text-zinc-500 hover:bg-zinc-100" : "",
    ].join(" ")
  }

  return (
    <>
      <div
        className="h-full overflow-hidden rounded-lg border border-zinc-300/70 bg-white/80"
        data-scene-panel="true"
        data-scene-id="camp-gm-panel"
        data-scene-title={title ?? tr("camp.gmPanel.title")}
        data-scene-subtitle={subtitle ?? tr("camp.gmPanel.subtitle")}
        data-scene-tone="ally"
      >
        <div className="flex h-full flex-col">
          <div className="shrink-0 border-b px-3 py-2">
            <div className="flex items-start justify-between gap-2">
              <div className="text-base font-semibold">{title ?? tr("camp.gmPanel.title")}</div>
              {helpBubble ? (
                <HelpBubbleTrigger
                  label={helpBubble.label}
                  body={helpBubble.body}
                  helpHref={helpBubble.href}
                  learnMoreLabel={tr("help.bubble.learnMore")}
                  side="left"
                  testId={helpBubble.testId}
                  sceneControl
                  sceneId="camp-gm-help"
                  sceneKind="button"
                  sceneTone="violet"
                  sceneVariant="button"
                />
              ) : null}
            </div>
            <div className="text-sm text-zinc-600">{subtitle ?? tr("camp.gmPanel.subtitle")}</div>
          </div>
          <div className="flex-1 overflow-auto bg-zinc-50/80 p-2.5">
            {gms.length === 0 ? (
              <div className="mb-2 rounded border border-zinc-200 bg-white/80 px-2 py-1 text-xs text-zinc-600">
                {tr("camp.gmPanel.noGmsDesc")}
              </div>
            ) : null}
            <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
              {gmSlots.map((gm, gmIndex) => {
                const carriage = gm ? carriages[gm.carriageIndex] ?? null : carriages[gmIndex] ?? null
                const slotTitle = formatCompanionShortLabel(locale, gmIndex + 1)
                const gmWeight = gm ? getGmUnitWeight(gm) : 0
                const cardWeight = carriage ? getCarriageUsedWeight({ inventory }, carriage) : 0
                const cap = carriage ? Math.max(0, carriage.weightCap) : 0
                const used = gmWeight + cardWeight
                const overAmount = Math.max(0, used - cap)
                const isOvercap = gm ? overAmount > 0 : false
                const isDead = gm ? gm.hp <= 0 || !gm.alive : false
                const gmType = gm ? getGmUnitType(gm) : null
                const gmStyle = gm ? getGmUnitStyle(gm) : null
                const spellSummary = gm
                  ? gm.spellIds.map((spellId) => translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)).join(", ")
                  : ""
                const chainPreview = buildCarriageChainPreview(locale, carriage, inventoryById)
                return (
                  <article
                    key={gm?.id ?? `gm-slot-${gmIndex}`}
                    className={[
                      "min-w-0 rounded-md border bg-white/90 p-2",
                      isOvercap ? "border-rose-300 bg-rose-50/70 ring-1 ring-rose-200/80" : "border-zinc-300/70",
                      isDead ? "opacity-65 grayscale-[0.55]" : "",
                    ].join(" ")}
                    data-scene-item="true"
                    data-scene-id={`camp-gm-card-${gm?.id ?? gmIndex}`}
                    data-scene-panel="camp-gm-panel"
                    data-scene-label={gm ? `${slotTitle} ${translateGmName(locale, gm.name)}` : slotTitle}
                    data-scene-detail={
                      gm
                        ? tr("camp.gmPanel.weightSummary", { gmWeight, used, cap })
                        : tr("common.empty")
                    }
                    data-scene-state={
                      gm ? (isDead ? tr("camp.gmPanel.dead") : tr("camp.gmPanel.alive")) : tr("common.empty")
                    }
                    data-scene-tone={isOvercap ? "enemy" : "ally"}
                  >
                    <button
                      type="button"
                      className="w-full min-w-0 text-left"
                      disabled={!gm}
                      onClick={() => {
                        if (gm) {
                          setDetailIndex(gmIndex)
                        }
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="min-w-0 truncate text-[22px] font-semibold leading-none">
                            {slotTitle} <span className="text-base font-medium text-zinc-700">{gm ? translateGmName(locale, gm.name) : tr("common.empty")}</span>
                          </div>
                          {gm && gmType && gmStyle ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              <Badge variant="outline" className="h-5 px-1.5 text-[10px] tracking-wide">
                                {translateGmQualityGrade(locale, gm.qualityLevel ?? 0)}
                              </Badge>
                              {isOvercap ? (
                                <Badge className="h-5 bg-rose-600 px-1.5 text-[10px] tracking-wide text-white hover:bg-rose-600">
                                  {tr("camp.gmPanel.overcapBadge", { amount: overAmount })}
                                </Badge>
                              ) : null}
                              <Badge variant="outline" className={["h-5 px-1.5 text-[10px] tracking-wide", gmTypeBadgeClass(gmType)].join(" ")}>
                                {formatGmFacetLabel(gmType, locale)}
                              </Badge>
                              <Badge variant="outline" className={["h-5 px-1.5 text-[10px] tracking-wide", gmStyleBadgeClass(gmStyle)].join(" ")}>
                                {formatGmFacetLabel(gmStyle, locale)}
                              </Badge>
                            </div>
                          ) : null}
                        </div>
                        {gm ? (
                          <Badge
                            variant={isDead ? "outline" : "secondary"}
                            className={[
                              "h-5 px-1.5 text-[10px] tracking-wide",
                              isDead ? "bg-zinc-500 text-white" : "bg-emerald-500 text-white",
                            ].join(" ")}
                          >
                            {isDead ? tr("camp.gmPanel.dead") : tr("camp.gmPanel.alive")}
                          </Badge>
                        ) : null}
                      </div>
                    </button>
                    {gm ? (
                      <>
                        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] text-zinc-600">
                          <div>{tr("camp.gmDetail.hpLine", { hp: gm.hp, hpMax: gm.hpMax })}</div>
                          <div>{tr("camp.gmDetail.mpLine", { mp: gm.mp, mpMax: gm.mpMax })}</div>
                          <div>{`ATK ${gm.atk} / INT ${gm.int}`}</div>
                          <div>{`DEF ${gm.def} / SPD ${gm.spd.toFixed(2)}`}</div>
                        </div>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div
                              className={[
                                "mt-2 truncate text-[11px] leading-none",
                                isOvercap ? "font-semibold text-rose-700" : "text-zinc-600",
                              ].join(" ")}
                            >
                              {tr("camp.gmPanel.weightSummary", { gmWeight, used, cap })}
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" align="start">
                            <div className="space-y-0.5">
                              <div>{tr("camp.gmPanel.weightTooltip.used", { used, cap })}</div>
                              <div>{tr("camp.gmPanel.weightTooltip.companion", { value: gmWeight })}</div>
                              <div>{tr("camp.gmPanel.weightTooltip.cards", { value: cardWeight })}</div>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                        {isOvercap ? (
                          <div className="mt-1 rounded-md border border-rose-200 bg-rose-100/90 px-2 py-1.5 text-[11px] leading-relaxed text-rose-800">
                            <div className="font-semibold">{tr("camp.gmPanel.overcapBadge", { amount: overAmount })}</div>
                            <div>{tr("camp.gmPanel.overcapHelp")}</div>
                          </div>
                        ) : null}
                        <div className="mt-1 text-[11px] text-zinc-600">{tr("camp.gmPanel.spells", { spells: spellSummary || tr("common.none") })}</div>
                      </>
                    ) : null}

                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {[0, 1, 2, 3].map((slotIndex) => {
                        const slotId = carriage?.slots[slotIndex] ?? null
                        const slotCard = slotId ? inventoryById.get(slotId) ?? null : null
                        const selectedSlot = gm ? isSelectedSlot(gmIndex, slotIndex) : false
                        const hint = gm ? getSlotHint(gmIndex, slotIndex) : { state: "neutral" as const }
                        const displayHintReason = hint.reason ? translateCampManageReason(locale, hint.reason) : undefined
                        const dragDropState = dragActive && getDragSlotDropState ? getDragSlotDropState(gmIndex, slotIndex) : null
                        const slotLabel = `Slot${slotIndex + 1}`
                        const chainSlot = chainPreview.slots[slotIndex]
                        const chainTier = chainSlot?.tier ?? null
                        const chainTone = chainTier ? CHAIN_TIER_STYLES[chainTier] : null
                        const chainDecor = chainSlot ? <ChainSlotDecor tier={chainSlot.tier} /> : null

                        if (!gm) {
                          return (
                            <DroppableSlot
                              key={`empty-gm-${gmIndex}-${slotIndex}`}
                              gmIndex={gmIndex}
                              slotIndex={slotIndex}
                              enabled={false}
                              className={getSlotClass(false, "neutral", false, true)}
                              dragActive={dragActive}
                              canDrop={false}
                              sceneId={`camp-gm-${gmIndex}-slot-${slotIndex}`}
                              sceneLabel={slotLabel}
                              sceneDetail={tr("common.empty")}
                              sceneTone="panel"
                            >
                              <div className="text-lg font-semibold leading-none">{slotLabel}</div>
                            </DroppableSlot>
                          )
                        }

                        if (slotCard && slotId) {
                          const slotCardDef = CARD_DEFS[slotCard.cardId]
                          const slotCardLabel = slotCardDef ? translateCardName(locale, slotCardDef) : slotCard.cardId
                          return (
                            <DraggableCarriageSlot
                              key={`${gm.id}-${slotIndex}`}
                              gmIndex={gmIndex}
                              slotIndex={slotIndex}
                              slotId={slotId}
                              slotCard={slotCard}
                              slotClassName={[getSlotClass(selectedSlot, hint.state, true), chainTone?.slotRing ?? ""].join(" ")}
                              hintReason={displayHintReason}
                              onSlotClick={onSlotClick}
                              suppressHoverTitle={suppressHoverTitle}
                              slotCanDrop={dragDropState?.canDrop ?? true}
                              dragActive={dragActive}
                              chainDecor={chainDecor}
                              sceneId={`camp-gm-${gm.id}-slot-${slotIndex}`}
                              sceneLabel={slotCardLabel}
                              sceneDetail={displayHintReason ?? slotLabel}
                              sceneState={chainTier ? tr("camp.gmPanel.chainOutcomeTier", { tier: chainTier }) : undefined}
                              sceneTone={selectedSlot ? "amber" : hint.state === "blocked" ? "enemy" : "ally"}
                            />
                          )
                        }

                        return (
                          <DroppableSlot
                            key={`${gm.id}-${slotIndex}`}
                            gmIndex={gmIndex}
                            slotIndex={slotIndex}
                            enabled
                            title={suppressHoverTitle ? undefined : displayHintReason}
                            onClick={() => onSlotClick(gmIndex, slotIndex, null)}
                            className={[getSlotClass(selectedSlot, hint.state, false), chainTone?.slotRing ?? ""].join(" ")}
                            dragActive={dragActive}
                            canDrop={dragDropState?.canDrop ?? true}
                            sceneId={`camp-gm-${gm.id}-slot-${slotIndex}`}
                            sceneLabel={slotLabel}
                            sceneDetail={displayHintReason ?? tr("common.empty")}
                            sceneState={chainTier ? tr("camp.gmPanel.chainOutcomeTier", { tier: chainTier }) : undefined}
                            sceneTone={selectedSlot ? "amber" : hint.state === "blocked" ? "enemy" : "panel"}
                          >
                            {chainDecor}
                            <div className="text-lg font-semibold leading-none text-zinc-800">{slotLabel}</div>
                          </DroppableSlot>
                        )
                      })}
                    </div>
                    {gm ? (
                      <div className="mt-2">
                        <div className="text-[11px] font-medium text-zinc-700">{tr("camp.gmPanel.chainPreviewTitle")}</div>
                        {chainPreview.blocks.length > 0 ? (
                          <div className="mt-1 space-y-2">
                            {chainPreview.blocks.map((block) => {
                              const tone = CHAIN_TIER_STYLES[block.tier]
                              const chainDetail = formatChainTierTooltip(locale, block.job, block.tier)
                              const summaryContent = (
                                <div
                                  className={[
                                    "rounded-xl border border-black/8 bg-[#fbf8f2] px-2.5 py-2",
                                    chainDetail ? "cursor-help" : "",
                                  ].join(" ")}
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={["inline-flex items-center rounded-full border px-2 py-1 text-[11px] font-semibold leading-none", tone.chip].join(" ")}
                                    >
                                      {tr("camp.gmPanel.chainSummary", { job: block.jobLabel, count: block.count })}
                                    </span>
                                    <span
                                      className={[
                                        "inline-flex items-center rounded-full border px-2 py-1 text-[11px] font-medium leading-none",
                                        block.count === 4 ? tone.outcome : "border-zinc-200 bg-white text-zinc-700",
                                      ].join(" ")}
                                    >
                                      {block.count === 4
                                        ? tr("camp.gmPanel.chainOutcomeUltimate")
                                        : tr("camp.gmPanel.chainOutcomeTier", { tier: block.tier })}
                                    </span>
                                    <span
                                      className={["inline-flex items-center rounded-full border px-2 py-1 text-[11px] font-medium leading-none", tone.range].join(" ")}
                                    >
                                      {tr("camp.gmPanel.chainRange", { start: block.startSlot, end: block.endSlot })}
                                    </span>
                                  </div>
                                  <div className="mt-2">
                                    <ChainRail tier={block.tier} startSlot={block.startSlot} endSlot={block.endSlot} />
                                  </div>
                                </div>
                              )

                              return chainDetail ? (
                                <Tooltip key={`${gm.id}-chain-${block.startSlot}-${block.endSlot}-${block.job}`}>
                                  <TooltipTrigger asChild>{summaryContent}</TooltipTrigger>
                                  <TooltipContent side="top" align="start">
                                    <div className="max-w-xs space-y-1.5">
                                      <div className="text-sm font-semibold text-zinc-900">{chainDetail.title}</div>
                                      <div className="text-[12px] leading-relaxed text-zinc-700">{chainDetail.summary}</div>
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                              ) : (
                                <div key={`${gm.id}-chain-${block.startSlot}-${block.endSlot}-${block.job}`}>{summaryContent}</div>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-zinc-500">{tr("camp.gmPanel.chainNone")}</div>
                        )}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>

            <div className="mt-3 flex items-end gap-2">
              <DismissDropBin
                dragActive={dragActive}
                canDrop={dismissDropState?.canDrop ?? false}
                reason={displayDismissReason}
                title={dismissTitle}
                subtitle={dismissSubtitle}
                suppressHoverTitle={suppressHoverTitle}
                sceneTone={dismissDropState?.canDrop ? "amber" : "enemy"}
              />
            </div>

            <section
              data-ui-area="inventory"
              className="mt-4 rounded-xl border border-zinc-200 bg-white/90 p-3"
              data-scene-panel="true"
              data-scene-id="camp-inventory-panel"
              data-scene-title={tr("camp.gmPanel.deckToolsTitle")}
              data-scene-subtitle={tr("camp.inventory.total", { count: inventory.length })}
              data-scene-tone="ally"
            >
              <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
                <div className="text-sm font-semibold text-zinc-900">{tr("camp.gmPanel.deckToolsTitle")}</div>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="outline" className="text-[11px]">
                    {tr("camp.inventory.total", { count: inventory.length })}
                  </Badge>
                  <Badge variant="outline" className="text-[11px]">
                    {tr("camp.inventory.uneq", { count: unequippedCards.length })}
                  </Badge>
                </div>
              </div>

              {lastManageRejected ? (
                <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                  {displayLastManageRejectedReason}
                </div>
              ) : null}

              <div className="mt-3">
                <UnequippedCardsPanel
                  inventoryCount={inventory.length}
                  unequippedCards={unequippedCards}
                  selectedCardId={selectedInventoryCardId}
                  onSelectCard={onSelectInventoryCard}
                  onInventoryAreaClick={onInventoryAreaClick}
                  suppressCardTooltip={suppressHoverTitle}
                  dragActive={dragActive}
                  canDropToInventory={inventoryDropCanDrop}
                  embedded
                />
              </div>
            </section>
          </div>
        </div>
      </div>

      <GMDetailDrawer
        open={detailIndex !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetailIndex(null)
          }
        }}
        gm={detailGm}
        carriage={detailCarriage}
        inventoryById={inventoryByIdForDrawer}
      />
    </>
  )
}
