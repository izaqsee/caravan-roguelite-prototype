export const CAMP_DND_INVENTORY_CARD = "camp-inventory-card"
export const CAMP_DND_CARRIAGE_CARD = "camp-carriage-card"
export const CAMP_DND_GM_SLOT = "camp-gm-slot"
export const CAMP_DND_INVENTORY_AREA = "camp-inventory-area"
export const CAMP_DND_DISMISS_BIN = "camp-dismiss-bin"

export interface CampInventoryCardDragData {
  type: typeof CAMP_DND_INVENTORY_CARD
  cardId: string
}

export interface CampCarriageCardDragData {
  type: typeof CAMP_DND_CARRIAGE_CARD
  cardId: string
  gmIndex: number
  slotIndex: number
}

export interface CampGmSlotDropData {
  type: typeof CAMP_DND_GM_SLOT
  gmIndex: number
  slotIndex: number
}

export interface CampInventoryAreaDropData {
  type: typeof CAMP_DND_INVENTORY_AREA
}

export interface CampDismissBinDropData {
  type: typeof CAMP_DND_DISMISS_BIN
}

export function inventoryCardDragId(cardId: string): string {
  return `camp:inventory:${cardId}`
}

export function carriageCardDragId(gmIndex: number, slotIndex: number, cardId: string): string {
  return `camp:carriage:${gmIndex}:${slotIndex}:${cardId}`
}

export function gmSlotDropId(gmIndex: number, slotIndex: number): string {
  return `camp:slot:${gmIndex}:${slotIndex}`
}

export function inventoryAreaDropId(): string {
  return "camp:inventory-area"
}

export function dismissBinDropId(): string {
  return "camp:dismiss-bin"
}
