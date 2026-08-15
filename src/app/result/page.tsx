"use client";

import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { formatGmFacetLabel } from "@/components/camp/gmPresentation";
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger";
import { HelpLinkButton } from "@/components/help/HelpLinkButton";
import { getHelpHref } from "@/components/help/helpModel";
import { collectSceneMeasurements, type SceneMeasuredSnapshot } from "@/components/pixi/domSceneBridge";
import { ResultSceneCanvas } from "@/components/result/ResultSceneCanvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buildFinalLoadoutViewModel } from "@/app/result/finalLoadout";
import { getSpellDef } from "@/engine/content/spells";
import type { GMUnitState, HealingSourceSplit, ResultGmSummary, ResultSummaryState, ResultUpgradeKind } from "@/engine/types";
import { t, type Locale } from "@/i18n";
import {
  formatLoadoutMeta,
  formatMilestoneKind,
  translateCardName,
  translateGmName,
  translateSpellName,
} from "@/i18n/playerFacing";
import { useRunStore } from "@/store/runStore";
import { useUiStore } from "@/store/uiStore";

type ResultLabels = {
  title: string;
  subtitle: string;
  clearedWave: string;
  outcomeCleared: string;
  outcomeDefeated: string;
  reachedWave: string;
  endingGold: string;
  gold: string;
  totalGoldSpent: string;
  waveRewards: string;
  milestoneBonusGold: string;
  totalSubBattles: string;
  avgTurns: string;
  totalHealing: string;
  capFulfilledWave: string;
  finalGms: string;
  finalGmsDesc: string;
  finalLoadout: string;
  finalLoadoutDesc: string;
  totalCap: string;
  usedCap: string;
  carriage: string;
  slot: string;
  unequippedInventory: string;
  emptySlot: string;
  survivedSubBattles: string;
  joinedWave: string;
  participatedSubBattles: string;
  survivalRate: string;
  knockoutCount: string;
  damageDealt: string;
  damageTaken: string;
  avgDamageDealtPerBattle: string;
  avgDamageTakenPerBattle: string;
  teamDamageShareWhileActive: string;
  wardBlockedAilmentCount: string;
  selfHealingDone: string;
  allyHealingDone: string;
  spellHealingDone: string;
  cardHealingDone: string;
  healTargetMap: string;
  healTargetCounts: string;
  cleanseSuccessCount: string;
  selfCleanseSuccessCount: string;
  allyCleanseSuccessCount: string;
  mightTargetCounts: string;
  aegisTargetCounts: string;
  spellUsage: string;
  combatSummary: string;
  combatSummaryDesc: string;
  ailmentsInflicted: string;
  ailmentsSuffered: string;
  stageBuffsApplied: string;
  stageDebuffsApplied: string;
  shopSummary: string;
  shopSummaryDesc: string;
  cardsBought: string;
  rerolls: string;
  capture: string;
  premiumCapture: string;
  upgrades: string;
  milestones: string;
  milestonesDesc: string;
  gmQuality: string;
  spentGold: string;
  purchases: string;
  attempts: string;
  successes: string;
  completionWave: string;
  currentLevel: string;
  waveBreakdown: string;
  waveBreakdownDesc: string;
  wave: string;
  subBattles: string;
  avgDamageDealt: string;
  avgDamageTaken: string;
  backToStart: string;
  alive: string;
  down: string;
  detailsToggle: string;
  none: string;
};

const UPGRADE_ORDER: ResultUpgradeKind[] = ["cap", "slot", "freeFirstReroll", "rerollCost", "heal"]

function getLabels(locale: Locale): ResultLabels {
  return {
    title: t(locale, "result.runTitle"),
    subtitle: t(locale, "result.runSubtitle"),
    clearedWave: t(locale, "result.clearedWave"),
    outcomeCleared: t(locale, "result.outcomeCleared"),
    outcomeDefeated: t(locale, "result.outcomeDefeated"),
    reachedWave: t(locale, "result.reachedWave"),
    endingGold: t(locale, "result.endingGold"),
    gold: t(locale, "result.gold"),
    totalGoldSpent: t(locale, "result.totalGoldSpent"),
    waveRewards: t(locale, "result.waveRewards"),
    milestoneBonusGold: t(locale, "result.milestoneBonusGold"),
    totalSubBattles: t(locale, "result.totalSubBattles"),
    avgTurns: t(locale, "result.avgTurns"),
    totalHealing: t(locale, "result.totalHealing"),
    capFulfilledWave: t(locale, "result.capFulfilledWave"),
    finalGms: t(locale, "result.finalCompanions"),
    finalGmsDesc: t(locale, "result.finalCompanionsDesc"),
    finalLoadout: t(locale, "result.finalLoadout"),
    finalLoadoutDesc: t(locale, "result.finalLoadoutDesc"),
    totalCap: t(locale, "result.totalCap"),
    usedCap: t(locale, "result.usedCap"),
    carriage: t(locale, "result.carriage"),
    slot: t(locale, "result.slot"),
    unequippedInventory: t(locale, "result.unequippedInventory"),
    emptySlot: t(locale, "result.emptySlot"),
    survivedSubBattles: t(locale, "result.survivedSubBattles"),
    joinedWave: t(locale, "result.joinedWave"),
    participatedSubBattles: t(locale, "result.participatedSubBattles"),
    survivalRate: t(locale, "result.survivalRate"),
    knockoutCount: t(locale, "result.knockoutCount"),
    damageDealt: t(locale, "result.damageDealt"),
    damageTaken: t(locale, "result.damageTaken"),
    avgDamageDealtPerBattle: t(locale, "result.avgDamageDealtPerBattle"),
    avgDamageTakenPerBattle: t(locale, "result.avgDamageTakenPerBattle"),
    teamDamageShareWhileActive: t(locale, "result.teamDamageShareWhileActive"),
    wardBlockedAilmentCount: t(locale, "result.wardBlockedAilmentCount"),
    selfHealingDone: t(locale, "result.selfHealingDone"),
    allyHealingDone: t(locale, "result.allyHealingDone"),
    spellHealingDone: t(locale, "result.spellHealingDone"),
    cardHealingDone: t(locale, "result.cardHealingDone"),
    healTargetMap: t(locale, "result.healTargetMap"),
    healTargetCounts: t(locale, "result.healTargetCounts"),
    cleanseSuccessCount: t(locale, "result.cleanseSuccessCount"),
    selfCleanseSuccessCount: t(locale, "result.selfCleanseSuccessCount"),
    allyCleanseSuccessCount: t(locale, "result.allyCleanseSuccessCount"),
    mightTargetCounts: t(locale, "result.mightTargetCounts"),
    aegisTargetCounts: t(locale, "result.aegisTargetCounts"),
    spellUsage: t(locale, "result.spellUsage"),
    combatSummary: t(locale, "result.combatSummary"),
    combatSummaryDesc: t(locale, "result.combatSummaryDesc"),
    ailmentsInflicted: t(locale, "result.ailmentsInflicted"),
    ailmentsSuffered: t(locale, "result.ailmentsSuffered"),
    stageBuffsApplied: t(locale, "result.stageBuffsApplied"),
    stageDebuffsApplied: t(locale, "result.stageDebuffsApplied"),
    shopSummary: t(locale, "result.economy"),
    shopSummaryDesc: t(locale, "result.economyDesc"),
    cardsBought: t(locale, "result.cardsBought"),
    rerolls: t(locale, "result.rerolls"),
    capture: t(locale, "result.capture"),
    premiumCapture: t(locale, "result.premiumCapture"),
    upgrades: t(locale, "result.upgrades"),
    milestones: t(locale, "result.milestones"),
    milestonesDesc: t(locale, "result.milestonesDesc"),
    gmQuality: t(locale, "result.gmQuality"),
    spentGold: t(locale, "result.spentGold"),
    purchases: t(locale, "result.purchases"),
    attempts: t(locale, "result.attempts"),
    successes: t(locale, "result.successes"),
    completionWave: t(locale, "result.completionWave"),
    currentLevel: t(locale, "result.currentLevel"),
    waveBreakdown: t(locale, "result.waveBreakdown"),
    waveBreakdownDesc: t(locale, "result.waveBreakdownDesc"),
    wave: t(locale, "result.wave"),
    subBattles: t(locale, "result.subBattles"),
    avgDamageDealt: t(locale, "result.avgDamageDealt"),
    avgDamageTaken: t(locale, "result.avgDamageTaken"),
    backToStart: t(locale, "result.backToStart"),
    alive: t(locale, "result.alive"),
    down: t(locale, "result.down"),
    detailsToggle: t(locale, "result.detailsToggle"),
    none: t(locale, "result.none"),
  }
}

function formatRate(numerator: number, denominator: number): string {
  if (denominator <= 0) {
    return "-";
  }
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function formatOneDecimal(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : "-";
}

function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "-";
  }
  return `${(value * 100).toFixed(1)}%`;
}

function formatLoadoutCardMeta(locale: Locale, rank: number, chainGroup: string | null, weight: number, noneLabel: string): string {
  return formatLoadoutMeta(locale, rank, chainGroup, weight, noneLabel);
}

function getSpellUsageEntries(locale: Locale, gm: GMUnitState, summary: ResultGmSummary) {
  return gm.spellIds.map((spellId) => ({
    spellId,
    label: translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId),
    count: summary.spellCastCounts[spellId] ?? 0,
  }));
}

function normalizeHealingSourceSplit(value: Partial<HealingSourceSplit> | number | null | undefined): HealingSourceSplit {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return { spell: Math.max(0, Math.floor(value)), card: 0 };
  }
  const objectValue = typeof value === "object" && value ? value : null;
  return {
    spell: Math.max(0, Math.floor(objectValue?.spell ?? 0)),
    card: Math.max(0, Math.floor(objectValue?.card ?? 0)),
  };
}

function getHealingSourceTotal(value: Partial<HealingSourceSplit> | number | null | undefined): number {
  const normalized = normalizeHealingSourceSplit(value);
  return normalized.spell + normalized.card;
}

function formatHealingSourceSplit(
  locale: Locale,
  value: Partial<HealingSourceSplit> | number | null | undefined,
  noneLabel: string,
): string {
  const normalized = normalizeHealingSourceSplit(value);
  const parts: string[] = [];
  if (normalized.spell > 0) {
    parts.push(t(locale, "result.healingSource.spell", { count: normalized.spell }));
  }
  if (normalized.card > 0) {
    parts.push(t(locale, "result.healingSource.card", { count: normalized.card }));
  }
  return parts.length > 0 ? parts.join(" / ") : noneLabel;
}

function formatTargetCountList(
  locale: Locale,
  targetCounts: Record<string, number>,
  gmStats: ResultSummaryState["gmStats"],
  noneLabel: string,
): string {
  const entries = Object.entries(targetCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([gmId, count]) => `${translateGmName(locale, gmStats[gmId]?.name ?? gmId)} x${count}`);
  return entries.length > 0 ? entries.join(", ") : noneLabel;
}

function formatHealingTargetCountList(
  locale: Locale,
  targetCounts: Record<string, HealingSourceSplit>,
  gmStats: ResultSummaryState["gmStats"],
  noneLabel: string,
): string {
  const entries = Object.entries(targetCounts)
    .map(([gmId, value]) => [gmId, normalizeHealingSourceSplit(value)] as const)
    .filter(([, value]) => value.spell > 0 || value.card > 0)
    .sort((a, b) => getHealingSourceTotal(b[1]) - getHealingSourceTotal(a[1]) || a[0].localeCompare(b[0]))
    .map(([gmId, value]) => `${translateGmName(locale, gmStats[gmId]?.name ?? gmId)} ${formatHealingSourceSplit(locale, value, noneLabel)}`);
  return entries.length > 0 ? entries.join(", ") : noneLabel;
}

function formatHealingTargetValueList(
  locale: Locale,
  targetValues: Record<string, HealingSourceSplit>,
  gmStats: ResultSummaryState["gmStats"],
  noneLabel: string,
): string {
  const entries = Object.entries(targetValues)
    .map(([gmId, value]) => [gmId, normalizeHealingSourceSplit(value)] as const)
    .filter(([, value]) => value.spell > 0 || value.card > 0)
    .sort((a, b) => getHealingSourceTotal(b[1]) - getHealingSourceTotal(a[1]) || a[0].localeCompare(b[0]))
    .map(([gmId, value]) => `${translateGmName(locale, gmStats[gmId]?.name ?? gmId)} ${formatHealingSourceSplit(locale, value, noneLabel)}`);
  return entries.length > 0 ? entries.join(", ") : noneLabel;
}

function buildFallbackSummary(gm: GMUnitState): ResultGmSummary {
  return {
    gmId: gm.id,
    baseId: gm.baseId,
    name: gm.name,
    type: gm.type,
    style: gm.style,
    joinedWave: 1,
    subBattlesParticipated: 0,
    subBattlesSurvived: 0,
    knockoutCount: 0,
    damageDealt: 0,
    damageTaken: 0,
    teamDamageWhileActive: 0,
    healingDone: 0,
    healingReceived: 0,
    spellCastCounts: {},
    selfHealingDone: 0,
    allyHealingDone: 0,
    spellHealingDone: 0,
    cardHealingDone: 0,
    healTargetMap: {},
    healTargetCounts: {},
    healingBySpell: {},
    cleanseSuccessCount: 0,
    selfCleanseSuccessCount: 0,
    allyCleanseSuccessCount: 0,
    mightTargetCounts: {},
    aegisTargetCounts: {},
    wardBlockedAilmentCount: 0,
    wardBlockedAilmentBySpell: {},
    ailmentsInflicted: 0,
    ailmentsSuffered: 0,
    stageBuffsApplied: 0,
    stageDebuffsApplied: 0,
  };
}

function StatTile({
  label,
  value,
  sub,
  sceneId,
  scenePanel,
  sceneTone = "panel",
}: {
  label: string;
  value: string | number;
  sub?: string;
  sceneId?: string;
  scenePanel?: string;
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet";
}) {
  return (
    <div
      className="rounded-2xl border border-black/10 bg-white/80 px-4 py-3 shadow-sm"
      data-scene-item={sceneId ? "true" : undefined}
      data-scene-id={sceneId}
      data-scene-panel={scenePanel}
      data-scene-label={label}
      data-scene-detail={String(value)}
      data-scene-state={sub}
      data-scene-tone={sceneTone}
    >
      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-zinc-900">{value}</div>
      {sub ? <div className="mt-1 text-xs text-zinc-600">{sub}</div> : null}
    </div>
  );
}

function DisclosureToggle({
  label,
  testId,
  sceneId,
}: {
  label: string;
  testId: string;
  sceneId?: string;
}) {
  return (
    <summary
      data-testid={testId}
      data-scene-control="true"
      data-scene-id={sceneId}
      data-scene-kind="toggle"
      data-scene-tone="panel"
      data-scene-variant="button"
      className="cursor-pointer list-none rounded-2xl border border-dashed border-black/10 bg-[#f7f1e4] px-4 py-3 text-sm font-semibold text-zinc-700 transition hover:bg-white"
    >
      {label}
    </summary>
  );
}

export default function ResultPage() {
  const router = useRouter();
  const mainRef = useRef<HTMLElement | null>(null);
  const engineState = useRunStore((s) => s.engineState);
  const reset = useRunStore((s) => s.reset);
  const locale = useUiStore((s) => s.locale);
  const labels = useMemo(() => getLabels(locale), [locale]);
  const [sceneSnapshot, setSceneSnapshot] = useState<SceneMeasuredSnapshot>({ controls: [], items: [], panels: [] });

  useEffect(() => {
    if (engineState.phase === "run") {
      startTransition(() => {
        router.replace("/run");
      });
      return;
    }
    if (engineState.phase === "reward") {
      startTransition(() => {
        router.replace("/reward");
      });
      return;
    }
    if (engineState.phase === "camp") {
      startTransition(() => {
        router.replace("/camp");
      });
      return;
    }
    if (engineState.phase === "start") {
      startTransition(() => {
        router.replace("/start");
      });
    }
  }, [engineState.phase, router]);

  useEffect(() => {
    const syncControls = () => {
      const origin = mainRef.current;
      const root = origin?.querySelector<HTMLElement>("[data-testid='result-dom-content']");
      if (!origin || !root) {
        setSceneSnapshot({ controls: [], items: [], panels: [] });
        return;
      }
      setSceneSnapshot(collectSceneMeasurements(root, origin));
    };

    const frame = window.requestAnimationFrame(syncControls);
    const resizeObserver = new ResizeObserver(syncControls);
    const mutationObserver = new MutationObserver(syncControls);
    const origin = mainRef.current;
    const root = origin?.querySelector<HTMLElement>("[data-testid='result-dom-content']");
    if (origin) {
      resizeObserver.observe(origin);
    }
    if (root) {
      resizeObserver.observe(root);
      mutationObserver.observe(root, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    window.addEventListener("resize", syncControls);

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", syncControls);
    };
  }, [locale, engineState.phase]);

  const summary: ResultSummaryState = engineState.resultSummary;
  const finalLoadout = useMemo(
    () => buildFinalLoadoutViewModel(engineState),
    [engineState],
  );
  const finalGmRows = useMemo(
    () =>
      engineState.gms.map((gm) => {
        const gmSummary = summary.gmStats[gm.id] ?? buildFallbackSummary(gm);
        const participated = gmSummary.subBattlesParticipated;
        return {
          gm,
          summary: gmSummary,
          spellUsage: getSpellUsageEntries(locale, gm, gmSummary),
          avgDamageDealtPerBattle: participated > 0 ? gmSummary.damageDealt / participated : null,
          avgDamageTakenPerBattle: participated > 0 ? gmSummary.damageTaken / participated : null,
          teamDamageShareWhileActive:
            gmSummary.teamDamageWhileActive > 0 ? gmSummary.damageDealt / gmSummary.teamDamageWhileActive : null,
          healTargetsText: formatHealingTargetValueList(locale, gmSummary.healTargetMap ?? {}, summary.gmStats, labels.none),
          healTargetCountsText: formatHealingTargetCountList(locale, gmSummary.healTargetCounts ?? {}, summary.gmStats, labels.none),
          mightTargetsText: formatTargetCountList(locale, gmSummary.mightTargetCounts ?? {}, summary.gmStats, labels.none),
          aegisTargetsText: formatTargetCountList(locale, gmSummary.aegisTargetCounts ?? {}, summary.gmStats, labels.none),
        };
      }),
    [engineState.gms, labels.none, locale, summary.gmStats],
  );
  const waveRows = useMemo(
    () =>
      Object.values(summary.waveStats)
        .sort((a, b) => a.wave - b.wave)
        .map((row) => ({
          ...row,
          avgTurns: row.subBattles > 0 ? row.totalTurns / row.subBattles : 0,
          avgDamageDealt: row.subBattles > 0 ? row.damageDealt / row.subBattles : 0,
          avgDamageTaken: row.subBattles > 0 ? row.damageTaken / row.subBattles : 0,
        })),
    [summary.waveStats],
  );
  const milestoneRows = useMemo(
    () =>
      summary.milestoneHistory
        .slice()
        .sort((a, b) => a.wave - b.wave)
        .map((entry) => ({
          ...entry,
          kindLabel: formatMilestoneKind(locale, entry.milestoneKind),
        })),
    [locale, summary.milestoneHistory],
  );
  const isCleared = summary.outcome === "cleared";
  const statusLabel = isCleared ? labels.outcomeCleared : labels.outcomeDefeated;
  const statusTone = isCleared ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800";
  const displayedWave = isCleared ? engineState.lastClearedWave ?? engineState.wave : engineState.wave;
  const totalGoldSpent =
    summary.shop.goldSpentOnCards +
    summary.shop.goldSpentOnRerolls +
    summary.shop.goldSpentOnCapture +
    summary.shop.goldSpentOnGmQuality +
    Object.values(summary.shop.upgrades).reduce((sum, row) => sum + row.goldSpent, 0);
  const sceneCombatStats = [
    { label: labels.damageDealt, value: String(summary.totalDamageDealt) },
    { label: labels.damageTaken, value: String(summary.totalDamageTaken) },
    { label: labels.totalHealing, value: String(summary.totalHealing) },
    { label: labels.ailmentsInflicted, value: String(summary.ailmentsInflicted) },
    { label: labels.ailmentsSuffered, value: String(summary.ailmentsSuffered) },
    { label: labels.stageBuffsApplied, value: String(summary.stageBuffsApplied) },
    { label: labels.stageDebuffsApplied, value: String(summary.stageDebuffsApplied) },
    { label: labels.totalSubBattles, value: String(summary.totalSubBattles) },
  ];
  const sceneEconomyStats = [
    { label: labels.endingGold, value: String(engineState.gold) },
    { label: labels.totalGoldSpent, value: String(totalGoldSpent) },
    { label: labels.waveRewards, value: String(summary.waveRewardGold) },
    { label: labels.milestoneBonusGold, value: String(summary.milestoneBonusGold) },
    { label: labels.cardsBought, value: String(summary.shop.cardsBought) },
    { label: labels.rerolls, value: String(summary.shop.rerolls) },
  ];
  const sceneFinalGms = finalGmRows.map(({ gm, summary: gmSummary }) => ({
    name: translateGmName(locale, gm.name),
    badges: [
      formatGmFacetLabel(gm.type, locale),
      formatGmFacetLabel(gm.style, locale),
      gm.alive && gm.hp > 0 ? labels.alive : labels.down,
    ],
    damageDealt: `${labels.damageDealt} ${gmSummary.damageDealt}`,
    damageTaken: `${labels.damageTaken} ${gmSummary.damageTaken}`,
    status: gm.alive && gm.hp > 0 ? labels.alive : labels.down,
  }));
  const sceneLoadoutRows = finalLoadout.gmRows.map((row) => ({
    name: translateGmName(locale, row.gmName),
    capLabel: `${labels.usedCap} ${row.usedCap} / ${row.maxCap}`,
    slotLabels: row.slots.map((slot) =>
      slot.empty
        ? labels.emptySlot
        : translateCardName(locale, {
            cardId: slot.card.cardId,
            job: slot.card.job ?? undefined,
            rank: slot.card.rank,
            name: slot.card.name,
          }),
    ),
  }));
  const sceneWaveRows = waveRows.map((row) => ({
    wave: `${labels.wave} ${row.wave}`,
    turns: `${labels.avgTurns} ${formatOneDecimal(row.avgTurns)}`,
    damageDealt: `${labels.avgDamageDealt} ${formatOneDecimal(row.avgDamageDealt)}`,
    damageTaken: `${labels.avgDamageTaken} ${formatOneDecimal(row.avgDamageTaken)}`,
  }));
  return (
    <main
      ref={mainRef}
      data-ui-screen="result"
      className="relative min-h-screen overflow-hidden bg-[#050814] px-4 py-8 text-zinc-900"
    >
      <div className="pointer-events-none absolute inset-0 z-0">
        <ResultSceneCanvas
          backToStartLabel={labels.backToStart}
          combatStats={sceneCombatStats}
          economyStats={sceneEconomyStats}
          finalGms={sceneFinalGms}
          loadoutRows={sceneLoadoutRows}
          overviewLabel={isCleared ? labels.clearedWave : labels.reachedWave}
          overviewSubLabel={`${labels.totalSubBattles}: ${summary.totalSubBattles}`}
          overviewValue={String(displayedWave)}
          statusLabel={statusLabel}
          subtitle={labels.subtitle}
          title={labels.title}
          waveRows={sceneWaveRows}
          measuredControls={sceneSnapshot.controls}
          measuredItems={sceneSnapshot.items}
          measuredPanels={sceneSnapshot.panels}
        />
      </div>
      <div data-testid="result-dom-content" className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6 opacity-0">
        <Card
          data-ui-area="overview"
          className="border-black/10 bg-white/85 shadow-lg backdrop-blur"
          data-scene-panel="true"
          data-scene-id="result-overview-panel"
          data-scene-title={labels.title}
          data-scene-subtitle={labels.subtitle}
          data-scene-tone="amber"
        >
          <CardHeader className="gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <CardTitle className="text-3xl tracking-tight">{labels.title}</CardTitle>
                <HelpBubbleTrigger
                  label={t(locale, "help.bubble.result.overview.label")}
                  body={t(locale, "help.bubble.result.overview.body")}
                  helpHref={getHelpHref("result", "リザルトの見方")}
                  learnMoreLabel={t(locale, "help.bubble.learnMore")}
                  side="bottom"
                  testId="result-overview-help-bubble"
                  sceneControl
                  sceneId="result-overview-help-bubble"
                  sceneKind="button"
                  sceneTone="violet"
                  sceneVariant="button"
                />
                <Badge className={statusTone}>{statusLabel}</Badge>
              </div>
              <CardDescription className="text-sm text-zinc-600">{labels.subtitle}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <HelpLinkButton
                from="result"
                testId="result-help-link"
                sceneControl
                sceneId="result-help-link"
                sceneKind="link"
                sceneTone="violet"
                sceneVariant="button"
              />
              <Button
                data-testid="result-back-to-start"
                data-scene-control="true"
                data-scene-id="result-back-to-start"
                data-scene-kind="button"
                data-scene-tone="ally"
                data-scene-variant="button"
                onClick={() => {
                  reset();
                  startTransition(() => {
                    router.push("/start");
                  });
                }}
              >
                {labels.backToStart}
              </Button>
            </div>
          </CardHeader>
          <CardContent data-testid="result-overview-summary" className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
            <div
              className="rounded-[28px] border border-black/10 bg-[#faf6eb] px-5 py-5 shadow-sm"
              data-scene-item="true"
              data-scene-id="result-overview-wave"
              data-scene-panel="result-overview-panel"
              data-scene-label={isCleared ? labels.clearedWave : labels.reachedWave}
              data-scene-detail={String(displayedWave)}
              data-scene-state={`${labels.totalSubBattles}: ${summary.totalSubBattles}`}
              data-scene-tone="amber"
            >
              <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
                {isCleared ? labels.clearedWave : labels.reachedWave}
              </div>
              <div className="mt-2 text-5xl font-semibold tracking-tight text-zinc-900">{displayedWave}</div>
              <div className="mt-2 text-sm text-zinc-600">{`${labels.totalSubBattles}: ${summary.totalSubBattles}`}</div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1">
              <StatTile
                label={labels.totalSubBattles}
                value={summary.totalSubBattles}
                sceneId="result-overview-total-subbattles"
                scenePanel="result-overview-panel"
                sceneTone="amber"
              />
            </div>
          </CardContent>
        </Card>

        <Card
          data-ui-area="combat"
          className="border-black/10 bg-white/88 shadow-sm"
          data-scene-panel="true"
          data-scene-id="result-combat-panel"
          data-scene-title={labels.combatSummary}
          data-scene-subtitle={labels.combatSummaryDesc}
          data-scene-tone="enemy"
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>{labels.combatSummary}</CardTitle>
                <CardDescription>{labels.combatSummaryDesc}</CardDescription>
              </div>
              <HelpBubbleTrigger
                label={t(locale, "help.bubble.result.combat.label")}
                body={t(locale, "help.bubble.result.combat.body")}
                helpHref={getHelpHref("result", "リザルトの見方")}
                learnMoreLabel={t(locale, "help.bubble.learnMore")}
                side="left"
                testId="result-combat-help-bubble"
                sceneControl
                sceneId="result-combat-help-bubble"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label={labels.damageDealt} value={summary.totalDamageDealt} sceneId="result-combat-damage-dealt" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.damageTaken} value={summary.totalDamageTaken} sceneId="result-combat-damage-taken" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.totalHealing} value={summary.totalHealing} sceneId="result-combat-healing" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.ailmentsInflicted} value={summary.ailmentsInflicted} sceneId="result-combat-ailments-inflicted" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.ailmentsSuffered} value={summary.ailmentsSuffered} sceneId="result-combat-ailments-suffered" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.stageBuffsApplied} value={summary.stageBuffsApplied} sceneId="result-combat-stage-buffs" scenePanel="result-combat-panel" sceneTone="enemy" />
            <StatTile label={labels.stageDebuffsApplied} value={summary.stageDebuffsApplied} sceneId="result-combat-stage-debuffs" scenePanel="result-combat-panel" sceneTone="enemy" />
          </CardContent>
        </Card>

        <Card
          data-ui-area="shop-progression"
          className="border-black/10 bg-white/88 shadow-sm"
          data-scene-panel="true"
          data-scene-id="result-economy-panel"
          data-scene-title={labels.shopSummary}
          data-scene-subtitle={labels.shopSummaryDesc}
          data-scene-tone="amber"
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>{labels.shopSummary}</CardTitle>
                <CardDescription>{labels.shopSummaryDesc}</CardDescription>
              </div>
              <HelpBubbleTrigger
                label={t(locale, "help.bubble.result.economy.label")}
                body={t(locale, "help.bubble.result.economy.body")}
                helpHref={getHelpHref("result", "ゴールドの使い道")}
                learnMoreLabel={t(locale, "help.bubble.learnMore")}
                side="left"
                testId="result-economy-help-bubble"
                sceneControl
                sceneId="result-economy-help-bubble"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
              <StatTile label={labels.endingGold} value={engineState.gold} sceneId="result-economy-ending-gold" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.totalGoldSpent} value={totalGoldSpent} sceneId="result-economy-total-spent" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.waveRewards} value={summary.waveRewardGold} sceneId="result-economy-wave-rewards" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.milestoneBonusGold} value={summary.milestoneBonusGold} sceneId="result-economy-milestone-bonus" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.capFulfilledWave} value={summary.capFulfilledWave ?? labels.none} sceneId="result-economy-cap-wave" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.cardsBought} value={summary.shop.cardsBought} sub={`${labels.spentGold} ${summary.shop.goldSpentOnCards}`} sceneId="result-economy-cards-bought" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile label={labels.rerolls} value={summary.shop.rerolls} sub={`${labels.spentGold} ${summary.shop.goldSpentOnRerolls}`} sceneId="result-economy-rerolls" scenePanel="result-economy-panel" sceneTone="amber" />
              <StatTile
                label={labels.capture}
                value={summary.shop.captureCount}
                sceneId="result-economy-capture"
                scenePanel="result-economy-panel"
                sceneTone="amber"
              />
              <StatTile
                label={labels.premiumCapture}
                value={summary.shop.premiumCaptureCount}
                sub={`${labels.spentGold} ${summary.shop.goldSpentOnCapture}`}
                sceneId="result-economy-premium-capture"
                scenePanel="result-economy-panel"
                sceneTone="amber"
              />
              <StatTile
                label={labels.gmQuality}
                value={summary.shop.gmQualityPurchases}
                sub={`${labels.spentGold} ${summary.shop.goldSpentOnGmQuality}`}
                sceneId="result-economy-gm-quality"
                scenePanel="result-economy-panel"
                sceneTone="amber"
              />
            </div>

            <div
              data-scene-item="true"
              data-scene-id="result-economy-upgrades"
              data-scene-panel="result-economy-panel"
              data-scene-label={labels.upgrades}
              data-scene-detail={t(locale, "result.upgrade.cap")}
              data-scene-state={`${labels.purchases} ${Object.values(summary.shop.upgrades).reduce((sum, row) => sum + row.purchases, 0)}`}
              data-scene-tone="amber"
            >
              <div className="mb-2 text-sm font-semibold">{labels.upgrades}</div>
              <div className="overflow-hidden rounded-2xl border border-black/10">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-[#f3ecde] text-zinc-700">
                      <tr className="text-left">
                        <th className="px-3 py-2 font-medium">{labels.upgrades}</th>
                        <th className="px-3 py-2 font-medium">{labels.purchases}</th>
                        <th className="px-3 py-2 font-medium">{labels.currentLevel}</th>
                        <th className="px-3 py-2 font-medium">{labels.spentGold}</th>
                        <th className="px-3 py-2 font-medium">{labels.completionWave}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {UPGRADE_ORDER.map((entry) => {
                        const row = summary.shop.upgrades[entry];
                        const label = t(locale, `result.upgrade.${entry}`);
                        return (
                          <tr key={entry} className="border-t border-black/8 bg-white">
                            <td className="px-3 py-2">{label}</td>
                            <td className="px-3 py-2">{row.purchases}</td>
                            <td className="px-3 py-2">{`${row.currentLevel}/${row.maxLevel}`}</td>
                            <td className="px-3 py-2">{row.goldSpent}</td>
                            <td className="px-3 py-2">{row.completionWave ?? labels.none}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div
              data-scene-item="true"
              data-scene-id="result-economy-milestones"
              data-scene-panel="result-economy-panel"
              data-scene-label={labels.milestones}
              data-scene-detail={labels.milestonesDesc}
              data-scene-state={milestoneRows.length > 0 ? `${labels.wave} ${milestoneRows[0]?.wave}` : labels.none}
              data-scene-tone="amber"
            >
              <div className="mb-2 text-sm font-semibold">{labels.milestones}</div>
              <div className="mb-3 text-xs text-zinc-600">{labels.milestonesDesc}</div>
              <div className="overflow-hidden rounded-2xl border border-black/10">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-[#f3ecde] text-zinc-700">
                      <tr className="text-left">
                        <th className="px-3 py-2 font-medium">{labels.wave}</th>
                        <th className="px-3 py-2 font-medium">{labels.milestones}</th>
                        <th className="px-3 py-2 font-medium">{labels.milestoneBonusGold}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {milestoneRows.length > 0 ? (
                        milestoneRows.map((row) => (
                          <tr key={`${row.wave}:${row.milestoneKind}`} className="border-t border-black/8 bg-white">
                            <td className="px-3 py-2">{row.wave}</td>
                            <td className="px-3 py-2">{row.kindLabel}</td>
                            <td className="px-3 py-2">+{row.bonusGold}G</td>
                          </tr>
                        ))
                      ) : (
                        <tr className="border-t border-black/8 bg-white">
                          <td className="px-3 py-3 text-zinc-500" colSpan={3}>
                            {labels.none}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card
          data-ui-area="final-gms"
          className="border-black/10 bg-white/88 shadow-sm"
          data-scene-panel="true"
          data-scene-id="result-final-gms-panel"
          data-scene-title={labels.finalGms}
          data-scene-subtitle={labels.finalGmsDesc}
          data-scene-tone="violet"
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>{labels.finalGms}</CardTitle>
                <CardDescription>{labels.finalGmsDesc}</CardDescription>
              </div>
              <HelpBubbleTrigger
                label={t(locale, "help.bubble.result.finalCompanions.label")}
                body={t(locale, "help.bubble.result.finalCompanions.body")}
                helpHref={getHelpHref("result", "リザルトの見方")}
                learnMoreLabel={t(locale, "help.bubble.learnMore")}
                side="left"
                testId="result-final-companions-help-bubble"
                sceneControl
                sceneId="result-final-companions-help-bubble"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            {finalGmRows.map(
              ({
                gm,
                summary: gmSummary,
                spellUsage,
                avgDamageDealtPerBattle,
                avgDamageTakenPerBattle,
                teamDamageShareWhileActive,
                healTargetsText,
                healTargetCountsText,
                mightTargetsText,
                aegisTargetsText,
              }) => (
                <details key={gm.id} className="rounded-2xl border border-black/10 bg-[#faf8f1] shadow-sm">
                  <summary
                    data-testid={`result-final-gm-summary-${gm.id}`}
                    className="cursor-pointer list-none p-4"
                    data-scene-item="true"
                    data-scene-id={`result-final-gm-${gm.id}`}
                    data-scene-panel="result-final-gms-panel"
                    data-scene-label={translateGmName(locale, gm.name)}
                    data-scene-detail={`${labels.damageDealt} ${gmSummary.damageDealt} / ${labels.damageTaken} ${gmSummary.damageTaken}`}
                    data-scene-state={gm.alive && gm.hp > 0 ? labels.alive : labels.down}
                    data-scene-tone="violet"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-lg font-semibold text-zinc-900">{translateGmName(locale, gm.name)}</div>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs">
                          <Badge variant="outline">{formatGmFacetLabel(gm.type, locale)}</Badge>
                          <Badge variant="outline">{formatGmFacetLabel(gm.style, locale)}</Badge>
                          <Badge variant="outline">{`${labels.joinedWave} ${gmSummary.joinedWave}`}</Badge>
                          <Badge className={gm.alive && gm.hp > 0 ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-700"}>
                            {gm.alive && gm.hp > 0 ? labels.alive : labels.down}
                          </Badge>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                        {labels.detailsToggle}
                      </span>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-xl bg-white px-3 py-2 text-sm">
                        <div className="text-[11px] text-zinc-500">{labels.damageDealt}</div>
                        <div className="font-semibold">{gmSummary.damageDealt}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 text-sm">
                        <div className="text-[11px] text-zinc-500">{labels.damageTaken}</div>
                        <div className="font-semibold">{gmSummary.damageTaken}</div>
                      </div>
                    </div>
                  </summary>

                  <div className="border-t border-black/8 p-4">
                    <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.participatedSubBattles}</div>
                        <div className="font-semibold">{gmSummary.subBattlesParticipated}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.survivedSubBattles}</div>
                        <div className="font-semibold">{gmSummary.subBattlesSurvived}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.survivalRate}</div>
                        <div className="font-semibold">{formatRate(gmSummary.subBattlesSurvived, gmSummary.subBattlesParticipated)}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.knockoutCount}</div>
                        <div className="font-semibold">{gmSummary.knockoutCount}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.avgDamageDealtPerBattle}</div>
                        <div className="font-semibold">{avgDamageDealtPerBattle === null ? labels.none : formatOneDecimal(avgDamageDealtPerBattle)}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.avgDamageTakenPerBattle}</div>
                        <div className="font-semibold">{avgDamageTakenPerBattle === null ? labels.none : formatOneDecimal(avgDamageTakenPerBattle)}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.teamDamageShareWhileActive}</div>
                        <div className="font-semibold">{formatPercent(teamDamageShareWhileActive)}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.wardBlockedAilmentCount}</div>
                        <div className="font-semibold">{gmSummary.wardBlockedAilmentCount}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.selfHealingDone}</div>
                        <div className="font-semibold">{gmSummary.selfHealingDone ?? 0}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.allyHealingDone}</div>
                        <div className="font-semibold">{gmSummary.allyHealingDone ?? 0}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.spellHealingDone}</div>
                        <div className="font-semibold">{gmSummary.spellHealingDone ?? 0}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.cardHealingDone}</div>
                        <div className="font-semibold">{gmSummary.cardHealingDone ?? 0}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.cleanseSuccessCount}</div>
                        <div className="font-semibold">{gmSummary.cleanseSuccessCount}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.selfCleanseSuccessCount}</div>
                        <div className="font-semibold">{gmSummary.selfCleanseSuccessCount}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.allyCleanseSuccessCount}</div>
                        <div className="font-semibold">{gmSummary.allyCleanseSuccessCount}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-2 text-sm">
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.healTargetMap}</div>
                        <div className="font-semibold">{healTargetsText}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.healTargetCounts}</div>
                        <div className="font-semibold">{healTargetCountsText}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.mightTargetCounts}</div>
                        <div className="font-semibold">{mightTargetsText}</div>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2">
                        <div className="text-[11px] text-zinc-500">{labels.aegisTargetCounts}</div>
                        <div className="font-semibold">{aegisTargetsText}</div>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">{labels.spellUsage}</div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {spellUsage.map((entry) => (
                          <div
                            key={`${gm.id}:${entry.spellId}`}
                            className="flex items-center justify-between rounded-xl border border-black/8 bg-white px-3 py-2 text-sm"
                          >
                            <span className="truncate pr-3 text-zinc-700">{entry.label}</span>
                            <span className="font-semibold text-zinc-900">{`x${entry.count}`}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </details>
              ),
            )}
          </CardContent>
        </Card>

        <Card
          data-ui-area="final-loadout"
          className="border-black/10 bg-white/88 shadow-sm"
          data-scene-panel="true"
          data-scene-id="result-final-loadout-panel"
          data-scene-title={labels.finalLoadout}
          data-scene-subtitle={labels.finalLoadoutDesc}
          data-scene-tone="ally"
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>{labels.finalLoadout}</CardTitle>
                <CardDescription>{labels.finalLoadoutDesc}</CardDescription>
              </div>
              <HelpBubbleTrigger
                label={t(locale, "help.bubble.result.finalLoadout.label")}
                body={t(locale, "help.bubble.result.finalLoadout.body")}
                helpHref={getHelpHref("result", "リザルトの見方")}
                learnMoreLabel={t(locale, "help.bubble.learnMore")}
                side="left"
                testId="result-final-loadout-help-bubble"
                sceneControl
                sceneId="result-final-loadout-help-bubble"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <details>
              <DisclosureToggle label={labels.detailsToggle} testId="result-final-loadout-toggle" sceneId="result-final-loadout-toggle" />
              <div className="space-y-5 pt-4">
                <div className="grid gap-3 md:max-w-xs">
                  <StatTile
                    label={labels.totalCap}
                    value={`${finalLoadout.totalUsedCap} / ${finalLoadout.totalCap}`}
                    sceneId="result-final-loadout-total-cap"
                    scenePanel="result-final-loadout-panel"
                    sceneTone="ally"
                  />
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  {finalLoadout.gmRows.map((row) => (
                    <div
                      key={row.gmId}
                      className="rounded-2xl border border-black/10 bg-[#faf8f1] p-4 shadow-sm"
                      data-scene-item="true"
                      data-scene-id={`result-final-loadout-${row.gmId}`}
                      data-scene-panel="result-final-loadout-panel"
                      data-scene-label={translateGmName(locale, row.gmName)}
                      data-scene-detail={`${labels.usedCap} ${row.usedCap} / ${row.maxCap}`}
                      data-scene-state={row.carriageId ? `${labels.carriage} ${row.carriageId.replace("carriage-", "")}` : undefined}
                      data-scene-tone="ally"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-lg font-semibold text-zinc-900">{translateGmName(locale, row.gmName)}</div>
                          <div className="mt-1 text-xs text-zinc-500">{`${labels.usedCap} ${row.usedCap} / ${row.maxCap}`}</div>
                        </div>
                        {row.carriageId ? <Badge variant="outline">{`${labels.carriage} ${row.carriageId.replace("carriage-", "")}`}</Badge> : null}
                      </div>

                      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                        {row.slots.map((slot) => (
                          <div key={`${row.gmId}:slot:${slot.slotIndex}`} className="rounded-xl bg-white px-3 py-2 text-sm">
                            <div className="text-[11px] text-zinc-500">{`${labels.slot} ${slot.slotIndex + 1}`}</div>
                            {slot.empty ? (
                              <div className="mt-1 font-semibold text-zinc-500">{labels.emptySlot}</div>
                            ) : (
                              <>
                                <div className="mt-1 font-semibold text-zinc-900">
                                  {translateCardName(locale, {
                                    cardId: slot.card.cardId,
                                    job: slot.card.job ?? undefined,
                                    rank: slot.card.rank,
                                    name: slot.card.name,
                                  })}
                                </div>
                                <div className="mt-1 text-xs text-zinc-500">
                                  {formatLoadoutCardMeta(locale, slot.card.rank, slot.card.chainGroup, slot.card.weight, labels.none)}
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <div className="mb-2 text-sm font-semibold">{labels.unequippedInventory}</div>
                  {finalLoadout.unequippedInventory.length > 0 ? (
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                      {finalLoadout.unequippedInventory.map((card) => (
                        <div key={card.cardInstanceId} className="rounded-xl border border-black/8 bg-white px-3 py-2 text-sm">
                          <div className="font-semibold text-zinc-900">
                            {translateCardName(locale, {
                              cardId: card.cardId,
                              job: card.job ?? undefined,
                              rank: card.rank,
                              name: card.name,
                            })}
                          </div>
                          <div className="mt-1 text-xs text-zinc-500">
                            {formatLoadoutCardMeta(locale, card.rank, card.chainGroup, card.weight, labels.none)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-black/10 bg-white px-3 py-4 text-sm text-zinc-500">
                      {labels.none}
                    </div>
                  )}
                </div>
              </div>
            </details>
          </CardContent>
        </Card>

        <Card
          data-ui-area="wave-breakdown"
          className="border-black/10 bg-white/88 shadow-sm"
          data-scene-panel="true"
          data-scene-id="result-wave-breakdown-panel"
          data-scene-title={labels.waveBreakdown}
          data-scene-subtitle={labels.waveBreakdownDesc}
          data-scene-tone="ally"
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <CardTitle>{labels.waveBreakdown}</CardTitle>
                <CardDescription>{labels.waveBreakdownDesc}</CardDescription>
              </div>
              <HelpBubbleTrigger
                label={t(locale, "help.bubble.result.waveBreakdown.label")}
                body={t(locale, "help.bubble.result.waveBreakdown.body")}
                helpHref={getHelpHref("result", "リザルトの見方")}
                learnMoreLabel={t(locale, "help.bubble.learnMore")}
                side="left"
                testId="result-wave-breakdown-help-bubble"
                sceneControl
                sceneId="result-wave-breakdown-help-bubble"
                sceneKind="button"
                sceneTone="violet"
                sceneVariant="button"
              />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <details>
              <DisclosureToggle label={labels.detailsToggle} testId="result-wave-breakdown-toggle" sceneId="result-wave-breakdown-toggle" />
              <div className="pt-4">
                <div className="overflow-hidden rounded-2xl border border-black/10">
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-[#f3ecde] text-zinc-700">
                        <tr className="text-left">
                          <th className="px-3 py-2 font-medium">{labels.wave}</th>
                          <th className="px-3 py-2 font-medium">{labels.subBattles}</th>
                          <th className="px-3 py-2 font-medium">{labels.avgTurns}</th>
                          <th className="px-3 py-2 font-medium">{labels.avgDamageDealt}</th>
                          <th className="px-3 py-2 font-medium">{labels.avgDamageTaken}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {waveRows.map((row) => (
                          <tr
                            key={row.wave}
                            className="border-t border-black/8 bg-white"
                            data-scene-item="true"
                            data-scene-id={`result-wave-row-${row.wave}`}
                            data-scene-panel="result-wave-breakdown-panel"
                            data-scene-label={`${labels.wave} ${row.wave}`}
                            data-scene-detail={`${labels.subBattles} ${row.subBattles} / ${labels.avgTurns} ${formatOneDecimal(row.avgTurns)}`}
                            data-scene-state={`${labels.avgDamageDealt} ${formatOneDecimal(row.avgDamageDealt)}`}
                            data-scene-tone="ally"
                          >
                            <td className="px-3 py-2 font-medium">{row.wave}</td>
                            <td className="px-3 py-2">{row.subBattles}</td>
                            <td className="px-3 py-2">{formatOneDecimal(row.avgTurns)}</td>
                            <td className="px-3 py-2">{formatOneDecimal(row.avgDamageDealt)}</td>
                            <td className="px-3 py-2">{formatOneDecimal(row.avgDamageTaken)}</td>
                          </tr>
                        ))}
                        {waveRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                              {labels.none}
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </details>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
