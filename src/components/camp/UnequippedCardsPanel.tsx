"use client"

import { useDraggable, useDroppable } from "@dnd-kit/core"

import { CardTileFromInstance } from "@/components/camp/CardTileCompact"
import {
  CAMP_DND_INVENTORY_AREA,
  CAMP_DND_INVENTORY_CARD,
  inventoryAreaDropId,
  inventoryCardDragId,
} from "@/components/camp/campDnd"
import { Badge } from "@/components/ui/badge"
import { CARD_DEFS } from "@/engine/content/cards"
import type { CardInstance } from "@/engine/types"
import { t } from "@/i18n"
import { translateCardName } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

interface UnequippedCardsPanelProps {
  inventoryCount: number
  unequippedCards: CardInstance[]
  selectedCardId: string | null
  onSelectCard: (cardId: string) => void
  onInventoryAreaClick?: () => void
  suppressCardTooltip?: boolean
  dragActive?: boolean
  canDropToInventory?: boolean
  embedded?: boolean
}

function DraggableUnequippedCard({
  card,
  selected,
  onSelectCard,
  suppressCardTooltip = false,
  sceneLabel,
  sceneDetail,
}: {
  card: CardInstance
  selected: boolean
  onSelectCard: (cardId: string) => void
  suppressCardTooltip?: boolean
  sceneLabel: string
  sceneDetail: string
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: inventoryCardDragId(card.id),
    data: {
      type: CAMP_DND_INVENTORY_CARD,
      cardId: card.id,
    },
  })

  const dragStyle = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
      }
    : undefined

  return (
    <div
      ref={setNodeRef}
      style={dragStyle}
      className={["min-w-0 w-full", isDragging ? "opacity-45" : ""].join(" ")}
      data-scene-item="true"
      data-scene-id={`camp-inventory-card-${card.id}`}
      data-scene-panel="camp-inventory-panel"
      data-scene-label={sceneLabel}
      data-scene-detail={sceneDetail}
      data-scene-state={selected ? "Selected" : undefined}
      data-scene-tone={selected ? "amber" : "panel"}
    >
      <div {...attributes} {...listeners} className={["touch-none w-full", isDragging ? "cursor-grabbing" : "cursor-grab"].join(" ")}>
        <CardTileFromInstance
          card={card}
          displayMode="summary"
          selected={selected}
          tooltipDisabled={suppressCardTooltip}
          className="h-full min-h-[92px] w-full"
          onClick={() => onSelectCard(card.id)}
        />
      </div>
    </div>
  )
}

export function UnequippedCardsPanel({
  inventoryCount,
  unequippedCards,
  selectedCardId,
  onSelectCard,
  onInventoryAreaClick,
  suppressCardTooltip = false,
  dragActive = false,
  canDropToInventory = false,
  embedded = false,
}: UnequippedCardsPanelProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const { setNodeRef, isOver } = useDroppable({
    id: inventoryAreaDropId(),
    data: {
      type: CAMP_DND_INVENTORY_AREA,
    },
  })

  const dropToneClass = !dragActive
    ? ""
    : canDropToInventory
      ? "border border-emerald-300 bg-emerald-50/40"
      : "border border-dashed border-rose-300 bg-rose-50/35 opacity-90"
  const dropHoverClass = !dragActive
    ? isOver
      ? "ring-2 ring-sky-300 ring-offset-1"
      : ""
    : isOver
      ? canDropToInventory
        ? "ring-2 ring-emerald-400 ring-offset-1 border-emerald-500 bg-emerald-100/55"
        : "ring-2 ring-rose-300 ring-offset-1 border-rose-400 bg-rose-100/60"
      : ""

  return (
    <section className={embedded ? "" : "rounded border bg-white p-2"}>
      {!embedded ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-medium">{tr("camp.inventory.title")}</div>
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant="outline" className="text-[10px]">
              {tr("camp.inventory.total", { count: inventoryCount })}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {tr("camp.inventory.uneq", { count: unequippedCards.length })}
            </Badge>
          </div>
        </div>
      ) : null}

      <div
        ref={setNodeRef}
        role={onInventoryAreaClick ? "button" : undefined}
        tabIndex={onInventoryAreaClick ? 0 : undefined}
        data-testid="camp-inventory-drop-area"
        data-scene-item="true"
        data-scene-id="camp-inventory-drop-area"
        data-scene-panel="camp-inventory-panel"
        data-scene-label={tr("camp.inventory.title")}
        data-scene-detail={tr("camp.inventory.uneq", { count: unequippedCards.length })}
        data-scene-state={canDropToInventory ? tr("camp.inventory.total", { count: inventoryCount }) : undefined}
        data-scene-tone={canDropToInventory ? "emerald" : "panel"}
        onClick={onInventoryAreaClick}
        onKeyDown={
          onInventoryAreaClick
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  onInventoryAreaClick()
                }
              }
            : undefined
        }
        className={[
          "max-h-[260px] overflow-y-auto rounded transition-colors outline-none",
          embedded ? "px-0" : "px-1",
          onInventoryAreaClick ? "cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-1" : "",
          dropToneClass,
          dropHoverClass,
        ].join(" ")}
      >
        {unequippedCards.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 pb-1 lg:grid-cols-3 2xl:grid-cols-4">
            {unequippedCards.map((card) => {
              const def = CARD_DEFS[card.cardId]
              const sceneLabel = def ? translateCardName(locale, def) : card.cardId
              const sceneDetail = `${tr("camp.offers.weight", { weight: card.weight })} / Lv ${card.level}`
              return (
                <DraggableUnequippedCard
                  key={card.id}
                  card={card}
                  selected={selectedCardId === card.id}
                  onSelectCard={onSelectCard}
                  suppressCardTooltip={suppressCardTooltip}
                  sceneLabel={sceneLabel}
                  sceneDetail={sceneDetail}
                />
              )
            })}
          </div>
        ) : (
          <div className="flex min-h-[132px] items-center justify-center rounded border border-dashed border-zinc-300 bg-zinc-50 px-3 text-xs text-zinc-500">
            {tr("camp.inventory.noUnequipped")}
          </div>
        )}
      </div>
    </section>
  )
}
