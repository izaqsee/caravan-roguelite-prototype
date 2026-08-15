"use client"

import { useState } from "react"

import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { t } from "@/i18n"
import { translateGmQualityGrade } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"

type InventoryUpgradeId = "cap" | "heal" | "freeFirstReroll" | "slot"

export interface InventoryUpgradeOption {
  id: InventoryUpgradeId
  level: number
  max: number
  price: number | null
  disabled: boolean
  contextLines?: string[]
  onBuy: () => void
}

export interface GmQualityUpgradeOption {
  gmId: string
  companionLabel: string
  qualityLevel: number
  max: number
  price: number | null
  note: string | null
  currentWeight: number
  nextWeight: number
  currentUsed: number
  nextUsed: number
  cap: number
  willOvercap: boolean
  overAmount: number
  disabled: boolean
  onBuy: () => void
}

interface UpgradePanelProps {
  upgrades: InventoryUpgradeOption[]
  gmQualityOptions?: GmQualityUpgradeOption[]
  title?: string
  subtitle?: string
  purchaseLocked?: boolean
  gmQualityPurchaseLocked?: boolean
}

export function UpgradePanel({
  upgrades,
  gmQualityOptions = [],
  title,
  subtitle,
  purchaseLocked = false,
  gmQualityPurchaseLocked = false,
}: UpgradePanelProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const [pendingDangerGmId, setPendingDangerGmId] = useState<string | null>(null)

  function getUpgradeTitle(upgradeId: InventoryUpgradeId): string {
    switch (upgradeId) {
      case "cap":
        return tr("camp.shop.capUpgradeTitle")
      case "heal":
        return tr("camp.shop.healUpgradeTitle")
      case "freeFirstReroll":
        return tr("camp.shop.freeFirstRerollUpgradeTitle")
      case "slot":
        return tr("camp.shop.slotUpgradeTitle")
    }
  }

  function getUpgradeLevelLabel(upgrade: InventoryUpgradeOption): string {
    switch (upgrade.id) {
      case "cap":
        return tr("camp.shop.capLevel", { level: upgrade.level, max: upgrade.max })
      case "heal":
        return tr("camp.shop.healUpgradeLevel", { level: upgrade.level, max: upgrade.max })
      case "freeFirstReroll":
        return tr("camp.shop.freeFirstRerollLevel", { level: upgrade.level, max: upgrade.max })
      case "slot":
        return tr("camp.shop.slotLevel", { level: upgrade.level, max: upgrade.max })
    }
  }

  function getUpgradeButtonLabel(upgrade: InventoryUpgradeOption): string {
    if (upgrade.price === null) {
      switch (upgrade.id) {
        case "cap":
          return tr("camp.shop.capUpgradeMax")
        case "heal":
          return tr("camp.shop.healUpgradeMax")
        case "freeFirstReroll":
          return tr("camp.shop.freeFirstRerollUpgradeMax")
        case "slot":
          return tr("camp.shop.slotUpgradeMax")
      }
    }
    switch (upgrade.id) {
      case "cap":
        return tr("camp.shop.capUpgradeBuy", { price: upgrade.price })
      case "heal":
        return tr("camp.shop.healUpgradeBuy", { price: upgrade.price })
      case "freeFirstReroll":
        return tr("camp.shop.freeFirstRerollUpgradeBuy", { price: upgrade.price })
      case "slot":
        return tr("camp.shop.slotUpgradeBuy", { price: upgrade.price })
    }
  }

  function getUpgradeDescription(upgradeId: InventoryUpgradeId): string {
    switch (upgradeId) {
      case "cap":
        return tr("camp.upgrade.desc.cap")
      case "heal":
        return tr("camp.upgrade.desc.heal")
      case "freeFirstReroll":
        return tr("camp.upgrade.desc.freeFirstReroll")
      case "slot":
        return tr("camp.upgrade.desc.slot")
    }
  }

  const lockNote = tr("camp.upgrade.lockNote")
  const gmQualityLockNote = tr("camp.upgrade.gmQualityLockNote")
  const pendingDangerOption = pendingDangerGmId
    ? gmQualityOptions.find((option) => option.gmId === pendingDangerGmId) ?? null
    : null

  return (
    <>
      <div
        className="h-full overflow-hidden rounded-lg border border-zinc-300/70 bg-white/80"
        data-scene-panel="true"
        data-scene-id="camp-upgrade-panel"
        data-scene-title={title ?? tr("camp.upgrade.title")}
        data-scene-subtitle={subtitle ?? tr("camp.upgrade.subtitle")}
        data-scene-tone="amber"
      >
        <div className="flex h-full flex-col">
          <div className="shrink-0 border-b px-3 py-2">
            <div className="flex items-center gap-2">
              <div className="text-base font-semibold">{title ?? tr("camp.upgrade.title")}</div>
              <HelpBubbleTrigger
                label={tr("help.bubble.camp.upgrades.label")}
                body={tr("help.bubble.camp.upgrades.body")}
                side="bottom"
                testId="camp-upgrades-help-bubble"
                sceneControl
                sceneId="camp-upgrades-help"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
            <div className="text-sm text-zinc-600">{subtitle ?? tr("camp.upgrade.subtitle")}</div>
          </div>

          <div className="flex-1 space-y-3 overflow-auto p-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
              <div className="font-medium text-zinc-800">{lockNote}</div>
              {purchaseLocked ? (
                <div className="mt-1 text-amber-700">{tr("camp.upgrade.alreadyBought")}</div>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {upgrades.map((upgrade) => (
                <section
                  key={upgrade.id}
                  className="rounded-xl border border-zinc-200 bg-white p-3 shadow-sm"
                  data-scene-item="true"
                  data-scene-id={`camp-upgrade-${upgrade.id}`}
                  data-scene-panel="camp-upgrade-panel"
                  data-scene-label={getUpgradeTitle(upgrade.id)}
                  data-scene-detail={getUpgradeDescription(upgrade.id)}
                  data-scene-state={getUpgradeLevelLabel(upgrade)}
                  data-scene-tone="amber"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900">{getUpgradeTitle(upgrade.id)}</div>
                      <div className="mt-1 text-xs leading-relaxed text-zinc-600">
                        {getUpgradeDescription(upgrade.id)}
                      </div>
                      {upgrade.contextLines && upgrade.contextLines.length > 0 ? (
                        <div className="mt-2 space-y-1 text-[11px] leading-relaxed text-zinc-600">
                          {upgrade.contextLines.map((line, index) => (
                            <div key={`${upgrade.id}-context-${index}`}>{line}</div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[11px]">
                      {getUpgradeLevelLabel(upgrade)}
                    </Badge>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3 h-8 w-full justify-center border-zinc-300 px-3 text-xs"
                    data-testid={`camp-upgrade-${upgrade.id}-buy`}
                    data-scene-control="true"
                    data-scene-id={`camp-upgrade-${upgrade.id}-buy`}
                    data-scene-kind="button"
                    data-scene-tone="amber"
                    data-scene-variant="button"
                    disabled={upgrade.disabled}
                    onClick={upgrade.onBuy}
                  >
                    {getUpgradeButtonLabel(upgrade)}
                  </Button>
                </section>
              ))}
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
              <div className="font-medium text-zinc-800">{gmQualityLockNote}</div>
              {gmQualityPurchaseLocked ? (
                <div className="mt-1 text-amber-700">{tr("camp.upgrade.gmQualityAlreadyBought")}</div>
              ) : null}
            </div>

            <section className="rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-zinc-900">{tr("camp.upgrade.gmQualityTitle")}</div>
                  <div className="mt-1 text-xs leading-relaxed text-zinc-600">
                    {tr("camp.upgrade.gmQualitySubtitle")}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-3">
                {gmQualityOptions.map((option) => {
                  const currentGrade = translateGmQualityGrade(locale, option.qualityLevel)
                  const currentLabel = tr("camp.upgrade.gmQualityCurrent", {
                    grade: currentGrade,
                  })
                  const buttonLabel =
                    option.price === null
                      ? tr("camp.upgrade.gmQualityMax")
                      : tr("camp.upgrade.gmQualityBuy", { price: option.price })
                  const nextGrade = translateGmQualityGrade(locale, Math.min(option.max, option.qualityLevel + 1))
                  const nextLabel =
                    option.price === null
                      ? null
                      : tr("camp.upgrade.gmQualityNext", {
                          grade: nextGrade,
                        })

                  return (
                    <div
                      key={option.gmId}
                      className={[
                        "rounded-lg border px-3 py-3",
                        option.willOvercap ? "border-rose-300 bg-rose-50/80" : "border-zinc-200 bg-zinc-50/70",
                      ].join(" ")}
                      data-scene-item="true"
                      data-scene-id={`camp-gm-quality-${option.gmId}`}
                      data-scene-panel="camp-upgrade-panel"
                      data-scene-label={option.companionLabel}
                      data-scene-detail={option.note ?? tr("camp.upgrade.gmQualitySubtitle")}
                      data-scene-state={currentGrade}
                      data-scene-tone={option.willOvercap ? "enemy" : "amber"}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-zinc-900">{option.companionLabel}</div>
                          <div className="mt-1 text-[11px] text-zinc-600">{currentLabel}</div>
                          {nextLabel ? <div className="mt-1 text-[11px] text-zinc-600">{nextLabel}</div> : null}
                        </div>
                        <Badge variant="outline" className="shrink-0 text-[11px]">
                          {currentGrade}
                        </Badge>
                      </div>

                      <div className="mt-3 grid gap-2 text-[11px] leading-relaxed sm:grid-cols-2">
                        <div className="rounded-md border border-zinc-200 bg-white/90 px-2 py-2 text-zinc-700">
                          <div className="font-semibold text-zinc-900">{tr("camp.upgrade.gmQualityWeightGain")}</div>
                          <div className="mt-1">
                            {tr("camp.upgrade.gmQualityWeightPreview", {
                              before: option.currentWeight,
                              after: option.nextWeight,
                            })}
                          </div>
                        </div>
                        <div
                          className={[
                            "rounded-md border px-2 py-2",
                            option.willOvercap ? "border-rose-200 bg-rose-100 text-rose-800" : "border-zinc-200 bg-white/90 text-zinc-700",
                          ].join(" ")}
                        >
                          {tr("camp.upgrade.gmQualityCapPreview", {
                            before: option.currentUsed,
                            after: option.nextUsed,
                            cap: option.cap,
                          })}
                        </div>
                      </div>

                      {option.note ? (
                        <div className="mt-2 text-[11px] leading-relaxed text-zinc-700">{option.note}</div>
                      ) : null}

                      {option.willOvercap ? (
                        <div className="mt-3 rounded-md border border-rose-200 bg-rose-100/90 px-3 py-2 text-[11px] text-rose-800">
                          <div className="font-semibold">{tr("camp.upgrade.gmQualityRiskInline")}</div>
                          <div className="mt-1">
                            {tr("camp.upgrade.gmQualityOverAmount", {
                              over: option.overAmount,
                              used: option.nextUsed,
                              cap: option.cap,
                            })}
                          </div>
                          <div className="mt-1">{tr("camp.upgrade.gmQualityRemediation")}</div>
                        </div>
                      ) : null}

                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-3 h-8 w-full justify-center border-zinc-300 px-3 text-xs"
                        data-testid={`camp-gm-quality-${option.gmId}-buy`}
                        data-scene-control="true"
                        data-scene-id={`camp-gm-quality-${option.gmId}-buy`}
                        data-scene-kind="button"
                        data-scene-tone={option.willOvercap ? "enemy" : "amber"}
                        data-scene-variant="button"
                        disabled={option.disabled}
                        onClick={() => {
                          if (option.willOvercap) {
                            setPendingDangerGmId(option.gmId)
                            return
                          }
                          option.onBuy()
                        }}
                      >
                        {buttonLabel}
                      </Button>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
      <Dialog open={pendingDangerOption !== null} onOpenChange={(open) => !open && setPendingDangerGmId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("camp.upgrade.gmQualityRiskTitle")}</DialogTitle>
            {pendingDangerOption ? (
              <DialogDescription>
                {tr("camp.upgrade.gmQualityRiskDesc", {
                  name: pendingDangerOption.companionLabel,
                  used: pendingDangerOption.nextUsed,
                  cap: pendingDangerOption.cap,
                })}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <div className="space-y-2 text-sm text-zinc-700">
            {pendingDangerOption ? (
              <>
                <div>{tr("camp.upgrade.gmQualityCapPreview", {
                  before: pendingDangerOption.currentUsed,
                  after: pendingDangerOption.nextUsed,
                  cap: pendingDangerOption.cap,
                })}</div>
                <div>{tr("camp.upgrade.gmQualityRemediation")}</div>
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDangerGmId(null)}>
              {tr("camp.upgrade.gmQualityRiskCancel")}
            </Button>
            <Button
              onClick={() => {
                pendingDangerOption?.onBuy()
                setPendingDangerGmId(null)
              }}
            >
              {tr("camp.upgrade.gmQualityRiskConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
