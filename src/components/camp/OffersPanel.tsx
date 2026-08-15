"use client"

import { useMemo, useState, type RefObject } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatGmFacetLabel, gmStyleBadgeClass, gmTypeBadgeClass } from "@/components/camp/gmPresentation"
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { ShopOfferRow } from "@/components/camp/ShopOfferRow"
import { getPremiumCapturePrice, getPremiumCaptureQualityLevel, STANDARD_CAPTURE_PRICE } from "@/engine/camp"
import { CARD_DEFS } from "@/engine/content/cards"
import { applyGmQualityToBase, clampGmQualityLevel, GM_DEFS } from "@/engine/content/gms"
import { getSpellDef } from "@/engine/content/spells"
import { getShopCardPriceWithLeaderPassives, getShopRerollCostWithLeaderPassives } from "@/engine/reward"
import type {
  CardRarity,
  CardRole,
  EngineAction,
  GMStyle,
  GMType,
  GMUnitState,
  LeaderPassive,
  RewardState,
  RunMode,
} from "@/engine/types"
import { t } from "@/i18n"
import { formatCompanionShortLabel, translateGmName, translateGmQualityGrade, translateSpellName } from "@/i18n/playerFacing"
import { useUiStore } from "@/store/uiStore"
import type { CampFirstRunGuideStepId } from "@/components/camp/firstRunGuide"

interface OffersPanelProps {
  reward: RewardState | null
  gms: GMUnitState[]
  leaderPassives: LeaderPassive[]
  gold: number
  runMode: RunMode
  replaceGmIndex: number | null
  onSelectReplaceGm: (index: number | null) => void
  dispatch: (action: EngineAction) => void
  section?: "all" | "capture" | "shop"
  panelTitle?: string
  panelSubtitle?: string
  helpBubble?: { label: string; body: string; href?: string; testId?: string }
  guideStepId?: CampFirstRunGuideStepId | null
  guideCaptureSectionRef?: RefObject<HTMLElement | null>
  guideCaptureGradeTabsRef?: RefObject<HTMLDivElement | null>
  guideShopSectionRef?: RefObject<HTMLElement | null>
}

type ShopSortKey = "rank" | "role"
type CaptureSortKey = "type" | "style"
type CaptureGradeTab = "standard" | "premium"

const CARD_RARITY_ORDER: Record<CardRarity, number> = {
  SSR: 0,
  SR: 1,
  R: 2,
  C: 3,
}

const CARD_ROLE_ORDER: Record<CardRole, number> = {
  atk: 0,
  def: 1,
  heal: 2,
  arcane: 3,
  utility: 4,
}

const GM_TYPE_ORDER: Record<GMType, number> = {
  physical: 0,
  mystic: 1,
  support: 2,
  trick: 3,
}

const GM_STYLE_ORDER: Record<GMStyle, number> = {
  tank: 0,
  striker: 1,
  caster: 2,
  healer: 3,
  buffer: 4,
  debuffer: 5,
  scout: 6,
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b)
}

function sortButtonClass(active: boolean): string {
  return active
    ? "h-7 border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200"
    : "h-7 text-zinc-700"
}

export function OffersPanel({
  reward,
  gms,
  leaderPassives,
  gold,
  runMode,
  replaceGmIndex,
  onSelectReplaceGm,
  dispatch,
  section = "all",
  panelTitle,
  panelSubtitle,
  helpBubble,
  guideStepId = null,
  guideCaptureSectionRef,
  guideCaptureGradeTabsRef,
  guideShopSectionRef,
}: OffersPanelProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const [shopSortKey, setShopSortKey] = useState<ShopSortKey>("rank")
  const [captureSortKey, setCaptureSortKey] = useState<CaptureSortKey>("type")
  const [captureGradeTabs, setCaptureGradeTabs] = useState<Record<string, CaptureGradeTab>>({})

  const showCaptureSection = section === "all" || section === "capture"
  const showShopSection = section === "all" || section === "shop"
  const showShopHeaderControls = section === "shop"
  const singleSectionMode = section === "capture" || section === "shop"
  const resolvedPanelTitle =
    panelTitle ??
    (section === "capture"
      ? tr("camp.capture.title")
      : section === "shop"
        ? tr("camp.shop.title")
        : tr("camp.offers.title"))
  const resolvedPanelSubtitle = panelSubtitle ?? tr("camp.offers.subtitle")

  const captureLocked = !reward || reward.capture.resolved
  const shopLocked = !reward || reward.shop.resolved
  const rerollCost = reward
      ? getShopRerollCostWithLeaderPassives(reward.shop.rerollCount, reward.shop.paidRerollCount, {
        leaderPassives,
        runMode,
        shopFreeFirstRerollUpgradeLevel: reward.shop.freeFirstRerollUpgradeLevel,
        shopRerollCostUpgradeLevel: reward.shop.rerollCostUpgradeLevel,
      })
    : 0

  const sortedShopOffers = useMemo(() => {
    const rows =
      reward?.shop.offers.flatMap((offer, index) => {
        if (!offer) {
          return []
        }
        const def = CARD_DEFS[offer.cardId]
        return [{ offer, index, def }]
      }) ?? []

    return [...rows].sort((left, right) => {
      if (shopSortKey === "role") {
        const roleDelta = CARD_ROLE_ORDER[left.def?.role ?? "utility"] - CARD_ROLE_ORDER[right.def?.role ?? "utility"]
        if (roleDelta !== 0) {
          return roleDelta
        }
        const rankDelta = CARD_RARITY_ORDER[left.offer.rarity] - CARD_RARITY_ORDER[right.offer.rarity]
        if (rankDelta !== 0) {
          return rankDelta
        }
      } else {
        const rankDelta = CARD_RARITY_ORDER[left.offer.rarity] - CARD_RARITY_ORDER[right.offer.rarity]
        if (rankDelta !== 0) {
          return rankDelta
        }
        const roleDelta = CARD_ROLE_ORDER[left.def?.role ?? "utility"] - CARD_ROLE_ORDER[right.def?.role ?? "utility"]
        if (roleDelta !== 0) {
          return roleDelta
        }
      }
      return compareText(left.def?.name ?? left.offer.cardId, right.def?.name ?? right.offer.cardId)
    })
  }, [reward, shopSortKey])

  const sortedCaptureOffers = useMemo(() => {
    const rows =
      reward?.capture.offers.map((offer, index) => ({
        offer,
        index,
        def: GM_DEFS[offer.gmBaseId],
      })) ?? []

    return [...rows].sort((left, right) => {
      if (captureSortKey === "style") {
        const styleDelta = GM_STYLE_ORDER[left.def?.style ?? "tank"] - GM_STYLE_ORDER[right.def?.style ?? "tank"]
        if (styleDelta !== 0) {
          return styleDelta
        }
        const typeDelta = GM_TYPE_ORDER[left.def?.type ?? "physical"] - GM_TYPE_ORDER[right.def?.type ?? "physical"]
        if (typeDelta !== 0) {
          return typeDelta
        }
      } else {
        const typeDelta = GM_TYPE_ORDER[left.def?.type ?? "physical"] - GM_TYPE_ORDER[right.def?.type ?? "physical"]
        if (typeDelta !== 0) {
          return typeDelta
        }
        const styleDelta = GM_STYLE_ORDER[left.def?.style ?? "tank"] - GM_STYLE_ORDER[right.def?.style ?? "tank"]
        if (styleDelta !== 0) {
          return styleDelta
        }
      }
      return compareText(left.def?.name ?? left.offer.gmBaseId, right.def?.name ?? right.offer.gmBaseId)
    })
  }, [reward, captureSortKey])

  const captureResultText =
    reward?.capture.result === "success"
      ? tr("camp.capture.captured")
      : tr("camp.capture.noResult")

  const captureSectionSubtitle = tr("camp.offers.captureSectionSubtitle")
  const shopSectionSubtitle = tr("camp.offers.shopSectionSubtitle")
  const shopSortLabel = tr("camp.offers.sort")
  const captureSortLabel = tr("camp.offers.sort")

  return (
    <div
      className="h-full overflow-hidden rounded-lg border border-zinc-300/70 bg-white/80"
      data-scene-panel="true"
      data-scene-id={`camp-offers-${section}`}
      data-scene-title={resolvedPanelTitle}
      data-scene-subtitle={resolvedPanelSubtitle}
      data-scene-tone="violet"
    >
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b px-3 py-2">
          {showShopHeaderControls ? (
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="flex items-start gap-2">
                  <div className="text-base font-semibold">{resolvedPanelTitle}</div>
                  {helpBubble ? (
                    <HelpBubbleTrigger
                      label={helpBubble.label}
                      body={helpBubble.body}
                      helpHref={helpBubble.href}
                      learnMoreLabel={tr("help.bubble.learnMore")}
                      side="bottom"
                      testId={helpBubble.testId}
                      sceneControl
                      sceneId={`${section}-offers-help`}
                      sceneKind="button"
                      sceneTone="violet"
                      sceneVariant="button"
                    />
                  ) : null}
                </div>
                {resolvedPanelSubtitle ? <div className="text-xs text-zinc-600">{resolvedPanelSubtitle}</div> : null}
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs"
                data-testid="camp-shop-reroll-button-header"
                data-scene-control="true"
                data-scene-id="camp-shop-reroll-header"
                data-scene-kind="button"
                data-scene-tone="amber"
                data-scene-variant="button"
                disabled={shopLocked || !!reward?.shop.bought || gold < rerollCost}
                onClick={() => dispatch({ type: "REWARD_SHOP_REROLL" })}
              >
                {tr("camp.shop.rerollButton", { price: rerollCost })}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2">
                <div className="text-base font-semibold">{resolvedPanelTitle}</div>
                {helpBubble ? (
                  <HelpBubbleTrigger
                    label={helpBubble.label}
                    body={helpBubble.body}
                    helpHref={helpBubble.href}
                    learnMoreLabel={tr("help.bubble.learnMore")}
                    side="bottom"
                    testId={helpBubble.testId}
                  />
                ) : null}
              </div>
              {resolvedPanelSubtitle ? <div className="text-sm text-zinc-600">{resolvedPanelSubtitle}</div> : null}
            </>
          )}
        </div>

        <div className={singleSectionMode ? "flex-1 min-h-0 overflow-hidden p-2" : "flex-1 space-y-3 overflow-auto p-2"}>
          {showCaptureSection ? (
            <section
              ref={guideCaptureSectionRef}
              tabIndex={guideStepId === "capture" || guideStepId === "premium" ? -1 : undefined}
              data-scene-panel="true"
              data-scene-id="camp-capture-panel"
              data-scene-title={tr("camp.capture.title")}
              data-scene-subtitle={captureSectionSubtitle}
              data-scene-tone="violet"
              className={[
                "rounded-xl border bg-white p-3 outline-none transition-colors",
                singleSectionMode ? "flex h-full min-h-0 flex-col overflow-hidden" : "",
                guideStepId === "capture" || guideStepId === "premium" ? "border-sky-200 bg-sky-50/30" : "",
              ].join(" ")}
            >
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{tr("camp.capture.title")}</div>
                  <div className="text-xs text-zinc-600">{captureSectionSubtitle}</div>
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[10px] text-zinc-600">
                    {reward?.capture.attempted ? (
                      <Badge variant={reward.capture.result === "success" ? "secondary" : "outline"} className="text-[10px]">
                        {captureResultText}
                      </Badge>
                  ) : null}
                </div>
              </div>

              {gms.length >= 3 ? (
                <div className="mb-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                  <div className="mb-2 text-[11px] font-medium text-zinc-700">
                    {tr("camp.offers.replacementTarget")}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {gms.map((gm, index) => (
                      <Button
                        key={gm.id}
                        size="sm"
                        variant={replaceGmIndex === index ? "default" : "outline"}
                        className="h-7 px-2.5 text-[11px]"
                        data-scene-control="true"
                        data-scene-id={`camp-capture-replace-${gm.id}`}
                        data-scene-kind="toggle"
                        data-scene-tone={replaceGmIndex === index ? "ally" : "panel"}
                        data-scene-variant="chip"
                        disabled={!!reward?.capture.resolved}
                        onClick={() => onSelectReplaceGm(index)}
                      >
                        {`${formatCompanionShortLabel(locale, index + 1)}: ${translateGmName(locale, gm.name)}`}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">{captureSortLabel}</div>
                <Button
                  size="sm"
                  variant="outline"
                  className={sortButtonClass(captureSortKey === "type")}
                  data-testid="camp-capture-sort-type"
                  data-scene-control="true"
                  data-scene-id="camp-capture-sort-type"
                  data-scene-kind="toggle"
                  data-scene-tone={captureSortKey === "type" ? "ally" : "panel"}
                  data-scene-variant="chip"
                  onClick={() => setCaptureSortKey("type")}
                  >
                    {tr("camp.offers.type")}
                  </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={sortButtonClass(captureSortKey === "style")}
                  data-testid="camp-capture-sort-style"
                  data-scene-control="true"
                  data-scene-id="camp-capture-sort-style"
                  data-scene-kind="toggle"
                  data-scene-tone={captureSortKey === "style" ? "ally" : "panel"}
                  data-scene-variant="chip"
                  onClick={() => setCaptureSortKey("style")}
                  >
                    {tr("camp.offers.style")}
                  </Button>
              </div>

              <div className={singleSectionMode ? "min-h-0 flex-1 space-y-2 overflow-auto pr-1" : "space-y-2"}>
                {sortedCaptureOffers.map(({ offer, index, def }) => {
                  const rowKey = `${offer.gmBaseId}-${index}`
                  const qualityLevel = clampGmQualityLevel(offer.qualityLevel ?? 0)
                  const premiumQualityLevel = getPremiumCaptureQualityLevel(qualityLevel)
                  const standardGrade = translateGmQualityGrade(locale, qualityLevel)
                  const premiumGrade = translateGmQualityGrade(locale, premiumQualityLevel)
                  const adjusted = def ? applyGmQualityToBase(def, qualityLevel) : null
                  const premiumAdjusted = def ? applyGmQualityToBase(def, premiumQualityLevel) : null
                  const selectedTab = captureGradeTabs[rowKey] ?? "standard"
                  const selectedPrice = selectedTab === "premium" ? getPremiumCapturePrice(qualityLevel) : STANDARD_CAPTURE_PRICE
                  const selectedDisabled = captureLocked || gold < selectedPrice
                  const selectedTier = selectedTab === "premium" ? "EXTRA" : "MID"
                  const spellsText = def?.spellIds.length
                    ? def.spellIds.map((spellId) => translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)).join(", ")
                    : tr("common.none")

                  return (
                    <article
                      key={`${offer.gmBaseId}-${index}`}
                      className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3"
                      data-scene-item="true"
                      data-scene-id={`camp-capture-offer-${index}`}
                      data-scene-panel="camp-capture-panel"
                      data-scene-label={def ? translateGmName(locale, def.name) : offer.gmBaseId}
                      data-scene-detail={selectedTab === "premium" ? `${premiumGrade} / ${selectedPrice}G` : `${standardGrade} / ${selectedPrice}G`}
                      data-scene-state={selectedTab === "premium" ? tr("camp.capture.premiumOption") : tr("camp.capture.standardOption")}
                      data-scene-tone={selectedTab === "premium" ? "amber" : "ally"}
                    >
                      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_280px] xl:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-base font-semibold text-zinc-900">
                                {def ? translateGmName(locale, def.name) : offer.gmBaseId}
                              </div>
                              {def ? (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <Badge variant="outline" className={["h-6 px-2 text-[11px]", gmTypeBadgeClass(def.type)].join(" ")}>
                                    {formatGmFacetLabel(def.type, locale)}
                                  </Badge>
                                  <Badge variant="outline" className={["h-6 px-2 text-[11px]", gmStyleBadgeClass(def.style)].join(" ")}>
                                    {formatGmFacetLabel(def.style, locale)}
                                  </Badge>
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <div className="mt-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5">
                            <div className="text-[12px] font-medium text-zinc-700">{tr("camp.offers.openingSpells")}</div>
                            <div className="mt-1 text-[12px] leading-relaxed text-zinc-600">{spellsText}</div>
                          </div>
                        </div>

                        <div className="space-y-3 xl:shrink-0">
                          <Tabs
                            value={selectedTab}
                            onValueChange={(value) => setCaptureGradeTabs((current) => ({ ...current, [rowKey]: value as CaptureGradeTab }))}
                            className="gap-2"
                          >
                            <TabsList
                              ref={index === 0 ? guideCaptureGradeTabsRef : undefined}
                              tabIndex={guideStepId === "premium" && index === 0 ? -1 : undefined}
                              className={[
                                "grid w-full grid-cols-2 outline-none transition-colors",
                                guideStepId === "premium" && index === 0 ? "ring-1 ring-sky-200" : "",
                              ].join(" ")}
                            >
                              <TabsTrigger
                                value="standard"
                                className="h-9 gap-1.5 rounded-md px-3 text-sm font-medium text-zinc-700 data-[state=active]:text-zinc-950"
                                data-testid={`camp-capture-offer-${index}-grade-standard`}
                                data-scene-control="true"
                                data-scene-id={`camp-capture-offer-${index}-grade-standard`}
                                data-scene-kind="toggle"
                                data-scene-tone={selectedTab === "standard" ? "ally" : "panel"}
                                data-scene-variant="chip"
                              >
                                <span>{tr("camp.capture.standardOption")}</span>
                                <span className="text-[11px] font-medium opacity-80">{standardGrade}</span>
                              </TabsTrigger>
                              <TabsTrigger
                                value="premium"
                                className="h-9 gap-1.5 rounded-md px-3 text-sm font-medium text-zinc-700 data-[state=active]:text-zinc-950"
                                data-testid={`camp-capture-offer-${index}-grade-premium`}
                                data-scene-control="true"
                                data-scene-id={`camp-capture-offer-${index}-grade-premium`}
                                data-scene-kind="toggle"
                                data-scene-tone={selectedTab === "premium" ? "amber" : "panel"}
                                data-scene-variant="chip"
                              >
                                <span>{tr("camp.capture.premiumOption")}</span>
                                <span className="text-[11px] font-medium opacity-80">{premiumGrade}</span>
                              </TabsTrigger>
                            </TabsList>

                            <TabsContent value="standard" className="mt-0 rounded-lg border border-zinc-200 bg-white px-3 py-3">
                              <div className="space-y-2.5">
                                <div className="flex items-end gap-2">
                                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">
                                    {tr("camp.capture.weightStat")}
                                  </div>
                                  <div className="text-base font-semibold text-zinc-900">{adjusted?.weight ?? def?.weight ?? "-"}</div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px] text-zinc-700">
                                  <div>{`HP ${adjusted?.maxHp ?? def?.maxHp ?? "-"}`}</div>
                                  <div>{`MP ${adjusted?.mp ?? def?.mp ?? "-"}`}</div>
                                  <div>{`ATK ${adjusted?.atk ?? def?.atk ?? "-"}`}</div>
                                  <div>{`INT ${adjusted?.int ?? def?.int ?? "-"}`}</div>
                                  <div>{`DEF ${adjusted?.def ?? def?.def ?? "-"}`}</div>
                                  <div>{`SPD ${adjusted?.spd === undefined ? "-" : adjusted.spd.toFixed(2)}`}</div>
                                </div>
                              </div>
                            </TabsContent>

                            <TabsContent value="premium" className="mt-0 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-3">
                              <div className="space-y-2.5">
                                <div className="flex items-end gap-2">
                                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-amber-800">
                                    {tr("camp.capture.weightStat")}
                                  </div>
                                  <div className="text-base font-semibold text-amber-950">{premiumAdjusted?.weight ?? def?.weight ?? "-"}</div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px] text-zinc-800">
                                  <div>{`HP ${premiumAdjusted?.maxHp ?? def?.maxHp ?? "-"}`}</div>
                                  <div>{`MP ${premiumAdjusted?.mp ?? def?.mp ?? "-"}`}</div>
                                  <div>{`ATK ${premiumAdjusted?.atk ?? def?.atk ?? "-"}`}</div>
                                  <div>{`INT ${premiumAdjusted?.int ?? def?.int ?? "-"}`}</div>
                                  <div>{`DEF ${premiumAdjusted?.def ?? def?.def ?? "-"}`}</div>
                                  <div>{`SPD ${premiumAdjusted?.spd === undefined ? "-" : premiumAdjusted.spd.toFixed(2)}`}</div>
                                </div>
                              </div>
                            </TabsContent>
                          </Tabs>

                          <Button
                            size="sm"
                            variant="outline"
                            className={[
                              "h-10 w-full justify-center px-3 text-sm",
                              selectedTab === "premium"
                                ? "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                                : "",
                            ].join(" ")}
                            data-testid={`camp-capture-offer-${index}-buy`}
                            data-scene-control="true"
                            data-scene-id={`camp-capture-offer-${index}-buy`}
                            data-scene-kind="button"
                            data-scene-tone={selectedTab === "premium" ? "amber" : "emerald"}
                            data-scene-variant="button"
                            disabled={selectedDisabled}
                            title={gold < selectedPrice ? tr("camp.capture.needGold", { gold: selectedPrice }) : undefined}
                            onClick={() =>
                              dispatch({
                                type: "CAMP_CAPTURE_ATTEMPT",
                                offerIndex: index,
                                tier: selectedTier,
                                replaceIndex: gms.length >= 3 ? (replaceGmIndex ?? undefined) : undefined,
                              })
                            }
                          >
                            {tr("camp.capture.purchaseButton", { price: selectedPrice })}
                          </Button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          ) : null}

          {showShopSection ? (
            <section
              ref={guideShopSectionRef}
              tabIndex={guideStepId === "shop" ? -1 : undefined}
              data-scene-panel="true"
              data-scene-id="camp-shop-panel"
              data-scene-title={tr("camp.shop.title")}
              data-scene-subtitle={shopSectionSubtitle}
              data-scene-tone="violet"
              className={[
                "rounded-xl border bg-white p-3 outline-none transition-colors",
                singleSectionMode ? "flex h-full min-h-0 flex-col overflow-hidden" : "",
                guideStepId === "shop" ? "border-sky-200 bg-sky-50/30" : "",
              ].join(" ")}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">{shopSortLabel}</div>
                  <Button
                    size="sm"
                    variant="outline"
                    className={sortButtonClass(shopSortKey === "rank")}
                    data-testid="camp-shop-sort-rank"
                    data-scene-control="true"
                    data-scene-id="camp-shop-sort-rank"
                    data-scene-kind="toggle"
                    data-scene-tone={shopSortKey === "rank" ? "ally" : "panel"}
                    data-scene-variant="chip"
                    onClick={() => setShopSortKey("rank")}
                  >
                    {tr("camp.offers.rank")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className={sortButtonClass(shopSortKey === "role")}
                    data-testid="camp-shop-sort-role"
                    data-scene-control="true"
                    data-scene-id="camp-shop-sort-role"
                    data-scene-kind="toggle"
                    data-scene-tone={shopSortKey === "role" ? "ally" : "panel"}
                    data-scene-variant="chip"
                    onClick={() => setShopSortKey("role")}
                  >
                    {tr("camp.offers.role")}
                  </Button>
                </div>
                {!showShopHeaderControls ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 px-3 text-xs"
                  data-testid="camp-shop-reroll-button"
                  data-scene-control="true"
                  data-scene-id="camp-shop-reroll"
                  data-scene-kind="button"
                  data-scene-tone="amber"
                  data-scene-variant="button"
                  disabled={shopLocked || !!reward?.shop.bought || gold < rerollCost}
                  onClick={() => dispatch({ type: "REWARD_SHOP_REROLL" })}
                >
                    {tr("camp.shop.rerollButton", { price: rerollCost })}
                  </Button>
                ) : null}
              </div>

              <div className="mb-3 text-xs text-zinc-600">{shopSectionSubtitle}</div>

              <div className={singleSectionMode ? "min-h-0 flex-1 space-y-2 overflow-auto pr-1" : "space-y-2"}>
                {sortedShopOffers.map(({ offer, index }) => {
                  const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, { leaderPassives }, { cardId: offer.cardId })
                  return (
                    <ShopOfferRow
                      key={`${offer.cardId}-${index}`}
                      offer={offer}
                      price={finalPrice}
                      testId={`camp-shop-offer-${index}-buy`}
                      disabled={shopLocked || gold < finalPrice}
                      buyDisabledReason={gold < finalPrice ? tr("camp.gmRow.needGold", { gold: finalPrice }) : undefined}
                      onBuy={() => dispatch({ type: "REWARD_SHOP_BUY", index })}
                    />
                  )
                })}
                {sortedShopOffers.length <= 0 ? (
                  <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-8 text-center text-xs text-zinc-500">
                    {tr("camp.offers.noShopCards")}
                  </div>
                ) : null}
              </div>

            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
