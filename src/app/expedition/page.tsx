"use client";

import { startTransition, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { CARD_DEFS } from "@/engine/content/cards";
import { GM_DEFS } from "@/engine/content/gms";
import {
  getCardDetailLines,
  getCardOfferDetailLines,
  getGmDetailLines,
  getGmOfferDetailLines,
} from "@/components/game/detailView";
import { STANDARD_CAPTURE_PRICE } from "@/engine/camp";
import {
  getShopFreeFirstRerollUpgradeLevel,
  getShopHealUpgradeLevel,
  getShopRerollCostUpgradeLevel,
  getShopSlotUpgradeLevel,
  getShopCardPriceWithLeaderPassives,
  getShopRerollCostWithLeaderPassives,
} from "@/engine/reward";
import {
  buildExpeditionMapInteractionState,
  buildExpeditionNodeDisplayIds,
  shouldShowExpeditionFoodEmpty,
  sortAdjacentEdgesForDisplay,
} from "@/components/expedition/expeditionMapView";
import {
  isSameDeckSource,
  planSelectedCarriageUnequip,
  selectOrMoveToCarriageSlot,
  toggleDeckSource,
  type DeckSelectionResult,
  type SelectedDeckSource,
} from "@/components/expedition/expeditionDeckSelection";
import {
  getEdgeDestination,
  getExpeditionTraversalEncounterChance,
  getPlayableAdjacentEdges,
} from "@/expedition/mapContent";
import { FOOD_PRICE_PER_UNIT } from "@/expedition/tuning";
import { getExpeditionTravelCostPreview } from "@/expedition/travelCost";
import type { CardRarity, GMQualityLevel } from "@/engine/types";
import { getCarriageLoadBreakdown } from "@/engine/weight";
import { t } from "@/i18n";
import { useRunStore } from "@/store/runStore";
import { useUiStore } from "@/store/uiStore";
import { QuickGuideOverlay } from "@/components/help/QuickGuideOverlay";

const VIEWBOX_WIDTH = 920;
const VIEWBOX_HEIGHT = 560;

type ExpeditionDetailTarget =
  | { type: "gm"; gmId: string }
  | { type: "card"; cardInstanceId: string }
  | { type: "cardOffer"; cardId: string; rarity: CardRarity }
  | { type: "gmOffer"; gmBaseId: string; qualityLevel: GMQualityLevel };

function dangerStars(danger: number): string {
  return `${"★".repeat(danger)}${"☆".repeat(Math.max(0, 5 - danger))}`;
}

function nodeLabel(node: { kind: "start" | "normal" | "boss" | "rest"; serviceKind: string | null }, locale: "ja" | "en"): string {
  if (node.kind === "start") return t(locale, "expedition.service.start");
  if (node.kind === "boss") return t(locale, "expedition.service.boss");
  if (node.kind === "rest") return t(locale, "expedition.service.rest");
  if (node.serviceKind === "cardShop") return t(locale, "expedition.service.cardShop");
  if (node.serviceKind === "companion") return t(locale, "expedition.service.companion");
  if (node.serviceKind === "upgrade") return t(locale, "expedition.service.upgrade");
  if (node.serviceKind === "rest") return t(locale, "expedition.service.rest");
  return t(locale, "expedition.service.node");
}

export default function ExpeditionPage() {
  const router = useRouter();
  const engineState = useRunStore((state) => state.engineState);
  const eventLog = useRunStore((state) => state.eventLog);
  const dispatch = useRunStore((state) => state.dispatch);
  const reset = useRunStore((state) => state.reset);
  const [revealAll, setRevealAll] = useState(false);
  const [selectedDeckSource, setSelectedDeckSource] = useState<SelectedDeckSource>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [hoveredDestinationId, setHoveredDestinationId] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<ExpeditionDetailTarget | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const locale = useUiStore((state) => state.locale);
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params);

  const expedition = engineState.expedition;
  const map = expedition?.map ?? null;
  const currentNode = map?.nodes.find((node) => node.id === expedition?.currentNodeId) ?? null;
  const currentRuntime = currentNode && expedition ? expedition.nodeRuntimeById[currentNode.id] : null;
  const adjacentEdges = useMemo(
    () => (map && expedition ? getPlayableAdjacentEdges(map, expedition.currentNodeId) : []),
    [expedition, map],
  );
  const nodeDisplayIds = useMemo(() => (map ? buildExpeditionNodeDisplayIds(map) : new Map<string, string>()), [map]);
  const interactionState = useMemo(
    () => map && expedition
      ? buildExpeditionMapInteractionState(map, expedition.currentNodeId, hoveredDestinationId)
      : { reachableNodeIds: new Set<string>(), activeEdgeIds: new Set<string>(), hoveredNodeId: null, hoveredEdgeId: null },
    [expedition, hoveredDestinationId, map],
  );
  const orderedAdjacentEdges = useMemo(
    () => map && expedition
      ? sortAdjacentEdgesForDisplay(map, expedition.currentNodeId, adjacentEdges, nodeDisplayIds)
      : [],
    [adjacentEdges, expedition, map, nodeDisplayIds],
  );
  const equippedIds = useMemo(
    () => new Set(engineState.carriages.flatMap((carriage) => carriage.slots.filter((id): id is string => !!id))),
    [engineState.carriages],
  );
  const unequipped = engineState.inventory.filter((card) => !equippedIds.has(card.id));
  const selectedDeckCardId = selectedDeckSource?.type === "inventory"
    ? selectedDeckSource.cardId
    : selectedDeckSource
      ? engineState.carriages[selectedDeckSource.gmIndex]?.slots[selectedDeckSource.slotIndex] ?? null
      : null;
  const selectedDeckCard = selectedDeckCardId
    ? engineState.inventory.find((card) => card.id === selectedDeckCardId) ?? null
    : null;
  const inspectedDetailLines = useMemo(() => {
    if (!detailTarget) return null;
    if (detailTarget.type === "card") {
      const card = engineState.inventory.find((entry) => entry.id === detailTarget.cardInstanceId);
      return card ? getCardDetailLines(card, locale) : null;
    }
    if (detailTarget.type === "cardOffer") {
      return getCardOfferDetailLines(detailTarget.cardId, detailTarget.rarity, locale);
    }
    if (detailTarget.type === "gmOffer") {
      return getGmOfferDetailLines(detailTarget.gmBaseId, detailTarget.qualityLevel, locale);
    }
    const gm = engineState.gms.find((entry) => entry.id === detailTarget.gmId)
      ?? engineState.reserveGms.find((entry) => entry.id === detailTarget.gmId);
    const carriage = gm && gm.carriageIndex >= 0 ? engineState.carriages[gm.carriageIndex] ?? null : null;
    return gm ? getGmDetailLines(gm, carriage, engineState.inventory, locale) : null;
  }, [detailTarget, engineState.carriages, engineState.gms, engineState.inventory, engineState.reserveGms, locale]);
  const displayedDetailLines = inspectedDetailLines ?? (selectedDeckCard ? getCardDetailLines(selectedDeckCard, locale) : null);

  useEffect(() => {
    if (engineState.phase === "run") startTransition(() => router.replace("/run"));
    else if (engineState.phase === "result") startTransition(() => router.replace("/result"));
    else if (engineState.phase === "start") startTransition(() => router.replace("/start"));
  }, [engineState.phase, router]);

  useEffect(() => {
    const id = window.setInterval(() => setElapsedSeconds((value) => value + 1), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const positions = useMemo(() => {
    const result = new Map<string, { x: number; y: number }>();
    if (!map) return result;
    for (let depth = 0; depth <= 10; depth += 1) {
      const layer = map.nodes.filter((node) => node.kind !== "rest" && node.depth === depth);
      layer.forEach((node, index) => {
        const x = 55 + (depth * (VIEWBOX_WIDTH - 110)) / 10;
        const y = layer.length === 1 ? VIEWBOX_HEIGHT / 2 : 65 + (index * (VIEWBOX_HEIGHT - 130)) / (layer.length - 1);
        result.set(node.id, { x, y });
      });
    }
    for (const node of map.nodes) {
      if (node.kind !== "rest") continue;
      result.set(node.id, {
        x: 55 + (node.mapDepth * (VIEWBOX_WIDTH - 110)) / 10,
        y: VIEWBOX_HEIGHT / 2,
      });
    }
    return result;
  }, [map]);

  if (!expedition || !map || !currentNode || !currentRuntime) {
    return <main className="min-h-screen bg-slate-950 p-8 text-white">No active Expedition.</main>;
  }

  const visibleIds = revealAll ? new Set(map.nodes.map((node) => node.id)) : new Set(expedition.discoveredNodeIds);
  const recentEvents = eventLog.slice(-8).map((event) => event.type === "LOG" ? event.message : event.type);
  const reward = engineState.reward;
  const service = currentNode.serviceKind;
  const pendingMapReward = expedition.pendingMapClearUpgradeReward;

  const mapRewardLabel = (kind: string, gmId?: string): { title: string; detail: string } => {
    switch (kind) {
      case "slot": {
        const current = getShopSlotUpgradeLevel(engineState);
        return { title: `Shop Slot Lv${current} → Lv${current + 1}`, detail: "Add one Card Shop offer slot." };
      }
      case "freeFirstReroll": {
        const current = getShopFreeFirstRerollUpgradeLevel(engineState);
        return { title: `Free First Reroll Lv${current} → Lv${current + 1}`, detail: "Make the first Shop reroll free." };
      }
      case "rerollCost": {
        const current = getShopRerollCostUpgradeLevel(engineState);
        return { title: `Reroll Cost Lv${current} → Lv${current + 1}`, detail: "Reduce paid Shop reroll cost." };
      }
      case "heal": {
        const current = getShopHealUpgradeLevel(engineState);
        return { title: `Heal Lv${current} → Lv${current + 1}`, detail: `Encounter recovery ${current * 5}% → ${(current + 1) * 5}% MaxHP.` };
      }
      case "gmQuality": {
        const gm = engineState.gms.find((entry) => entry.id === gmId)
          ?? engineState.reserveGms.find((entry) => entry.id === gmId);
        const current = gm?.qualityLevel ?? 0;
        return { title: `${gm?.name ?? "GM"} Quality ${current} → ${current + 1}`, detail: "Improve this GM's permanent base stats." };
      }
      default: return { title: "Upgrade", detail: "Apply one upgrade level." };
    }
  };

  const handleExit = () => {
    reset();
    router.replace("/start");
  };

  const cardName = (cardInstanceId: string | null): string => {
    const card = cardInstanceId ? engineState.inventory.find((candidate) => candidate.id === cardInstanceId) : null;
    return card ? CARD_DEFS[card.cardId]?.name ?? card.cardId : "Empty";
  };

  const applyDeckSelectionResult = (result: DeckSelectionResult) => {
    if (result.move) dispatch({ type: "MANAGE_MOVE_CARD", ...result.move });
    setSelectedDeckSource(result.nextSelection);
  };

  const handleCarriageSlotClick = (gmIndex: number, slotIndex: number, occupied: boolean) => {
    applyDeckSelectionResult(selectOrMoveToCarriageSlot(
      selectedDeckSource,
      { type: "carriage", gmIndex, slotIndex },
      occupied,
    ));
  };

  const showCardDetail = (cardId: string | null) => {
    if (cardId) setDetailTarget({ type: "card", cardInstanceId: cardId });
  };

  const showGmDetail = (gmIndex: number) => {
    const gm = engineState.gms[gmIndex];
    if (gm) setDetailTarget({ type: "gm", gmId: gm.id });
  };

  return (
    <main className="min-h-screen bg-[#050814] p-4 text-slate-100" data-testid="expedition-screen">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-700 bg-slate-900 p-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.24em] text-cyan-400">MINIMUM PLAYABLE EXPEDITION / DEV</p>
          <h1 className="text-2xl font-bold">{tr("expedition.map")} {expedition.mapIndex} · {tr("expedition.localDepth")} {currentNode.depth}</h1>
        </div>
        <div className="flex flex-wrap gap-4 text-base">
          <span>{tr("expedition.food")} <strong className="text-amber-300">{expedition.food}</strong></span>
          <span>{tr("expedition.gold")} <strong>{engineState.gold}</strong></span>
          <span>{tr("expedition.traversals")} {expedition.traversalCount}</span>
          <span>{tr("expedition.encounters")} {expedition.encounterCount}</span>
          <span>{tr("expedition.backtracks")} {expedition.backtrackCount}</span>
          <span>{tr("expedition.bossClears")} {expedition.bossClearCount}</span>
          <span>{tr("expedition.visited")} {Object.values(expedition.nodeRuntimeById).filter((row) => row.visited).length}</span>
          <span>Screen elapsed {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, "0")}</span>
        </div>
        <div className="flex gap-2">
          <button className="rounded border border-cyan-700 px-3 py-1 text-sm font-bold text-cyan-100" onClick={() => setGuideOpen(true)} data-testid="expedition-guide-button">{tr("guide.entry")}</button>
          <button className="rounded border border-red-700 px-3 py-1 text-sm" onClick={handleExit}>Exit Run</button>
        </div>
      </header>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(380px,0.75fr)]">
        <section className="rounded border border-slate-700 bg-slate-900/65 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{tr("expedition.title")}</h2>
            <label className="text-sm"><input type="checkbox" checked={revealAll} onChange={(event) => setRevealAll(event.target.checked)} /> {tr("expedition.revealAll")}</label>
          </div>
          <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} className="h-[52vh] min-h-[430px] w-full rounded bg-slate-950/80" role="img" aria-label="Expedition map">
            <g stroke="#64748b" strokeWidth="1.5" opacity="0.2">
              {map.edges.map((edge) => {
                if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to) || interactionState.activeEdgeIds.has(edge.id)) return null;
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                return from && to ? <line key={edge.id} data-map-edge-state="inactive" x1={from.x} y1={from.y} x2={to.x} y2={to.y} /> : null;
              })}
            </g>
            <g stroke="#22d3ee" strokeWidth="4.5" opacity="0.88">
              {map.edges.map((edge) => {
                if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to) || !interactionState.activeEdgeIds.has(edge.id) || interactionState.hoveredEdgeId === edge.id) return null;
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                return from && to ? <line key={edge.id} data-map-edge-state="active" x1={from.x} y1={from.y} x2={to.x} y2={to.y} /> : null;
              })}
            </g>
            {interactionState.hoveredEdgeId && (() => {
              const edge = map.edges.find((candidate) => candidate.id === interactionState.hoveredEdgeId);
              const from = edge ? positions.get(edge.from) : null;
              const to = edge ? positions.get(edge.to) : null;
              return edge && from && to ? (
                <g data-map-edge-state="hovered">
                  <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#22d3ee" strokeWidth="12" opacity="0.28" />
                  <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#f8fafc" strokeWidth="6" opacity="1" />
                </g>
              ) : null;
            })()}
            {map.nodes.map((node) => {
              if (!visibleIds.has(node.id)) return null;
              const point = positions.get(node.id);
              if (!point) return null;
              const isCurrent = node.id === expedition.currentNodeId;
              const isReachable = interactionState.reachableNodeIds.has(node.id);
              const isHovered = interactionState.hoveredNodeId === node.id;
              const foodEmpty = shouldShowExpeditionFoodEmpty(node, expedition.nodeRuntimeById[node.id]);
              const accent = node.kind === "start" ? "#22c55e" : node.kind === "boss" ? "#ef4444" : node.serviceKind === "rest" ? "#60a5fa" : "#22d3ee";
              const radius = isCurrent ? 22 : isHovered ? 19 : isReachable ? 16 : 12;
              const strokeWidth = isCurrent ? 7 : isHovered ? 6 : isReachable ? 4.5 : 2.5;
              const nodeState = isCurrent ? "current" : isHovered ? "hovered" : isReachable ? "reachable" : "visible";
              return (
                <g key={node.id} transform={`translate(${point.x} ${point.y})`} opacity={nodeState === "visible" ? 0.52 : 1} data-map-node-state={nodeState} data-node-display-id={nodeDisplayIds.get(node.id)}>
                  {isCurrent && <circle r="30" fill="none" stroke="#f8fafc" strokeWidth="2" opacity="0.55" />}
                  {isHovered && <circle r="26" fill="none" stroke="#f8fafc" strokeWidth="3" opacity="0.9" />}
                  <circle r={radius} fill="#0f172a" stroke={accent} strokeWidth={strokeWidth} />
                  {isCurrent && <text y="-34" textAnchor="middle" fill="#f8fafc" fontSize="10" fontWeight="800">CURRENT</text>}
                  <text y="34" textAnchor="middle" fill={nodeState === "visible" ? "#94a3b8" : "#f8fafc"} fontSize="11" fontWeight={nodeState === "visible" ? "500" : "800"}>{nodeDisplayIds.get(node.id)}</text>
                  <text y="48" textAnchor="middle" fill={nodeState === "visible" ? "#64748b" : "#cbd5e1"} fontSize="9">{nodeLabel(node, locale)}</text>
                  {foodEmpty && <text y="61" textAnchor="middle" fill="#fbbf24" fontSize="8" fontWeight="800" data-food-empty="true">FOOD EMPTY</text>}
                </g>
              );
            })}
          </svg>

          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3" data-testid="adjacent-edges">
            {orderedAdjacentEdges.map((edge) => {
              const destinationId = getEdgeDestination(edge, expedition.currentNodeId)!;
              const destination = map.nodes.find((node) => node.id === destinationId)!;
              const destinationFoodEmpty = shouldShowExpeditionFoodEmpty(destination, expedition.nodeRuntimeById[destinationId]);
              const encounterChance = getExpeditionTraversalEncounterChance(edge, destination);
              const travelCost = getExpeditionTravelCostPreview(expedition.food, edge.distance);
              const isHovered = interactionState.hoveredNodeId === destinationId;
              return (
                <button
                  key={`${edge.id}:${destinationId}`}
                  type="button"
                  className={`rounded border p-3 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-200 ${isHovered ? "border-white bg-cyan-700/55 shadow-[0_0_18px_rgba(34,211,238,0.3)]" : "border-cyan-700 bg-cyan-950/30 hover:bg-cyan-900/45"}`}
                  onClick={() => {
                    setHoveredDestinationId(null);
                    dispatch({ type: "EXPEDITION_TRAVEL", edgeId: edge.id });
                  }}
                  onMouseEnter={() => setHoveredDestinationId(destinationId)}
                  onMouseLeave={() => setHoveredDestinationId((current) => current === destinationId ? null : current)}
                  onFocus={() => setHoveredDestinationId(destinationId)}
                  onBlur={() => setHoveredDestinationId((current) => current === destinationId ? null : current)}
                  data-testid={`travel-${edge.id}`}
                  data-destination-display-id={nodeDisplayIds.get(destinationId)}
                >
                  <strong>{nodeLabel(destination, locale)} · {nodeDisplayIds.get(destinationId)}</strong>
                  <span className="mt-1 block text-sm">{tr("expedition.distance")} {edge.distance} · {dangerStars(edge.danger)} · {destination.kind === "boss" ? tr("expedition.noEncounter") : `${tr("expedition.encounter")} ${Math.round(encounterChance * 100)}%`}</span>
                  <span className="mt-1 block text-sm font-semibold text-amber-200" data-testid="travel-food-preview">
                    {tr("expedition.food")} {travelCost.foodBefore} → {travelCost.foodAfter}
                  </span>
                  {travelCost.shortage > 0 && (
                    <span className="mt-1 block text-sm font-semibold text-rose-300" data-testid="travel-shortage-preview">
                      {tr("expedition.travelShortage", {
                        shortage: travelCost.shortage,
                        percent: Math.round(travelCost.shortageHpRatio * 100),
                      })}
                    </span>
                  )}
                  {destinationFoodEmpty && <span className="mt-1 block text-xs font-semibold text-amber-300" data-food-empty="true">Food: EMPTY</span>}
                </button>
              );
            })}
          </div>
        </section>

        <aside className="space-y-3">
          <section className="rounded border border-slate-700 bg-slate-900 p-3">
            <h2 className="text-lg font-semibold">{tr("expedition.currentNode")}: {nodeLabel(currentNode, locale)} · {nodeDisplayIds.get(currentNode.id)}</h2>
            <p className="mt-1 text-xs text-slate-400">{currentNode.id} · seed {map.baseSeed} · runtime RNG #{expedition.runtimeRngCounter}</p>
            {(currentNode.kind === "normal" || currentNode.kind === "rest") && (
              <div className="mt-3">
                <div className="flex items-center gap-2">
                  <span className="text-base">{tr("expedition.foodStock")}: <strong>{currentRuntime.foodRemaining}</strong></span>
                  <button className="rounded bg-amber-500 px-2 py-1 text-sm font-semibold text-slate-950 disabled:opacity-40" disabled={currentRuntime.foodRemaining <= 0 || engineState.gold < FOOD_PRICE_PER_UNIT} onClick={() => dispatch({ type: "EXPEDITION_BUY_FOOD", amount: 1 })}>+1 ({FOOD_PRICE_PER_UNIT}G)</button>
                  <button className="rounded border border-amber-500 px-2 py-1 text-sm disabled:opacity-40" disabled={currentRuntime.foodRemaining <= 0 || engineState.gold < FOOD_PRICE_PER_UNIT} onClick={() => dispatch({ type: "EXPEDITION_BUY_FOOD", amount: "max" })}>MAX</button>
                </div>
                {currentRuntime.foodRemaining <= 0 && <p className="mt-1 text-xs text-amber-300">Cannot buy: this Node stock is empty.</p>}
                {currentRuntime.foodRemaining > 0 && engineState.gold < FOOD_PRICE_PER_UNIT && <p className="mt-1 text-xs text-amber-300">Cannot buy: {FOOD_PRICE_PER_UNIT} Gold is required.</p>}
              </div>
            )}
            {service === "rest" && (
              <div className="mt-3 rounded border border-blue-500/60 bg-blue-950/35 p-3 text-sm text-blue-100" data-testid="rest-auto-recovery-status">
                <strong>{tr("expedition.restRecovered")}</strong>
                <span className="mt-1 block text-blue-200">{tr("expedition.restRecoveredDetail")}</span>
              </div>
            )}
            {currentNode.kind === "boss" && <button className="mt-3 rounded bg-red-600 px-4 py-2 font-bold" onClick={() => dispatch({ type: "EXPEDITION_CHALLENGE_BOSS" })}>{tr("expedition.challengeBoss")}</button>}
          </section>

          <section className="rounded border border-cyan-800 bg-cyan-950/20 p-3" data-testid="expedition-companion-roster">
            <h2 className="text-lg font-semibold">{tr("expedition.roster")}</h2>
            <h3 className="mt-2 text-sm font-bold text-cyan-200">{tr("expedition.activeParty")}</h3>
            <div className="mt-1 grid grid-cols-3 gap-2">
              {[0, 1, 2].map((activeIndex) => {
                const gm = engineState.gms[activeIndex];
                return gm ? (
                  <button
                    key={gm.id}
                    type="button"
                    className="rounded border border-cyan-800 p-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    onMouseEnter={() => setDetailTarget({ type: "gm", gmId: gm.id })}
                    onFocus={() => setDetailTarget({ type: "gm", gmId: gm.id })}
                    data-testid={`active-companion-${activeIndex}`}
                  >
                    <strong className="block">#{activeIndex + 1} {gm.name} · Q{gm.qualityLevel}</strong>
                    <span className="mt-1 block text-slate-300">HP {gm.hp}/{gm.hpMax}</span>
                    <span className="block text-slate-300">MP {gm.mp}/{gm.mpMax}</span>
                  </button>
                ) : (
                  <div key={activeIndex} className="rounded border border-dashed border-slate-700 p-2 text-xs text-slate-500" data-testid={`active-companion-${activeIndex}`}>
                    #{activeIndex + 1} · {tr("expedition.emptySlot")}
                  </div>
                );
              })}
            </div>
            <h3 className="mt-3 text-sm font-bold text-violet-200">{tr("expedition.reserve")}</h3>
            <div className="mt-1 space-y-2" data-testid="reserve-companion-list">
              {engineState.reserveGms.length === 0 && <p className="text-xs text-slate-500">{tr("expedition.noReserve")}</p>}
              {engineState.reserveGms.map((gm) => (
                <div
                  key={gm.id}
                  className="rounded border border-violet-800 p-2 text-xs"
                  tabIndex={0}
                  onMouseEnter={() => setDetailTarget({ type: "gm", gmId: gm.id })}
                  onFocus={() => setDetailTarget({ type: "gm", gmId: gm.id })}
                  data-testid={`reserve-companion-${gm.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><strong>{gm.name} · Q{gm.qualityLevel}</strong> · HP {gm.hp}/{gm.hpMax} · MP {gm.mp}/{gm.mpMax}</span>
                    <div className="flex gap-1" aria-label={tr("expedition.swapWithActive")}>
                      {engineState.gms.map((activeGm, activeIndex) => (
                        <button
                          key={activeGm.id}
                          type="button"
                          className="rounded border border-violet-500 px-2 py-1 hover:bg-violet-900/50 disabled:opacity-40"
                          onClick={() => dispatch({ type: "EXPEDITION_SWAP_COMPANION", activeIndex, reserveGmId: gm.id })}
                          disabled={engineState.phase !== "expedition" || engineState.battleStatus !== "ended"}
                          aria-label={`${gm.name}: ${tr("expedition.swapWithSlot", { slot: activeIndex + 1, name: activeGm.name })}`}
                        >
                          ↔ #{activeIndex + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {service === "cardShop" && reward && (
            <section className="rounded border border-emerald-700 bg-emerald-950/20 p-3">
              <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{tr("expedition.service.cardShop")}</h2><button className="rounded border px-2 py-1 text-sm" onClick={() => dispatch({ type: "REWARD_SHOP_REROLL" })}>{tr("camp.shop.rerollButton", { price: getShopRerollCostWithLeaderPassives(reward.shop.rerollCount, reward.shop.paidRerollCount, engineState) })}</button></div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {reward.shop.offers.map((offer, index) => offer ? (
                  <button key={index} className="rounded border border-emerald-800 p-2 text-left text-sm" onClick={() => dispatch({ type: "REWARD_SHOP_BUY", index })} onMouseEnter={() => setDetailTarget({ type: "cardOffer", cardId: offer.cardId, rarity: offer.rarity })} onFocus={() => setDetailTarget({ type: "cardOffer", cardId: offer.cardId, rarity: offer.rarity })}>
                    <strong>{CARD_DEFS[offer.cardId]?.name ?? offer.cardId}</strong><br />{offer.rarity} · {getShopCardPriceWithLeaderPassives(offer.price, engineState, { cardId: offer.cardId })}G
                  </button>
                ) : <div key={index} className="rounded border border-slate-800 p-2 text-xs text-slate-600">SOLD</div>)}
              </div>
            </section>
          )}

          {service === "companion" && reward && (
            <section className="rounded border border-violet-700 bg-violet-950/20 p-3">
              <h2 className="text-lg font-semibold">{tr("expedition.service.companion")}</h2>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {reward.capture.offers.map((offer, index) => (
                  <button key={index} disabled={reward.capture.resolved} className="rounded border border-violet-800 p-2 text-left text-xs disabled:opacity-40" onClick={() => dispatch({ type: "CAMP_CAPTURE_ATTEMPT", offerIndex: index, tier: "MID" })} onMouseEnter={() => setDetailTarget({ type: "gmOffer", gmBaseId: offer.gmBaseId, qualityLevel: offer.qualityLevel ?? 0 })} onFocus={() => setDetailTarget({ type: "gmOffer", gmBaseId: offer.gmBaseId, qualityLevel: offer.qualityLevel ?? 0 })}>
                    <strong>{GM_DEFS[offer.gmBaseId]?.name ?? offer.gmBaseId}</strong><br />Q{offer.qualityLevel ?? 0} · {STANDARD_CAPTURE_PRICE}G<br /><span className="font-semibold text-violet-200">{tr(engineState.gms.length < 3 ? "expedition.joinActive" : "expedition.joinReserve")}</span>
                  </button>
                ))}
                {reward.capture.offers.length === 0 && <p className="col-span-2 text-sm text-slate-400">{tr("expedition.allCompanionsOwned")}</p>}
              </div>
            </section>
          )}

          {service === "upgrade" && reward && (
            <section className="rounded border border-amber-700 bg-amber-950/20 p-3">
              <h2 className="text-lg font-semibold">{tr("expedition.upgrade")}</h2>
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                <button className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_CAP" })}>CAP · {reward.shop.capUpgradeNextPrice ?? "MAX"}G</button>
                <button className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_SLOT" })}>Slot · {reward.shop.slotUpgradeNextPrice ?? "MAX"}G</button>
                <button className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" })}>Free reroll · {reward.shop.freeFirstRerollUpgradeNextPrice ?? "MAX"}G</button>
                <button className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_REROLL_COST" })}>Reroll cost · {reward.shop.rerollCostUpgradeNextPrice ?? "MAX"}G</button>
                <button className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_HEAL" })}>Heal · {reward.shop.healUpgradeNextPrice ?? "MAX"}G</button>
                {[...engineState.gms, ...engineState.reserveGms].map((gm) => <button key={gm.id} className="rounded border p-2" onClick={() => dispatch({ type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId: gm.id })}>{gm.name} Quality{engineState.reserveGms.some((entry) => entry.id === gm.id) ? ` · ${tr("expedition.reserve")}` : ""}</button>)}
              </div>
            </section>
          )}

          <section className="rounded border border-slate-700 bg-slate-900 p-3">
            <h2 className="text-lg font-semibold">{tr("expedition.deckTitle")}</h2>
            <p className="mt-1 text-sm text-slate-400">{tr("expedition.deckInstruction")}</p>
            {selectedDeckSource && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-cyan-400 bg-cyan-950/45 p-2 text-xs" data-testid="selected-deck-source">
                <strong className="text-cyan-100">{tr("expedition.selected")}: {selectedDeckCard ? CARD_DEFS[selectedDeckCard.cardId]?.name ?? selectedDeckCard.cardId : "Card"}</strong>
                <span className="text-slate-300">
                  {selectedDeckSource.type === "inventory"
                    ? "Unequipped Inventory"
                    : `${engineState.gms[selectedDeckSource.gmIndex]?.name ?? `GM ${selectedDeckSource.gmIndex + 1}`} · Slot ${selectedDeckSource.slotIndex + 1}`}
                </span>
                {selectedDeckSource.type === "carriage" && (
                  <button className="rounded bg-slate-100 px-2 py-1 font-semibold text-slate-950" onClick={() => applyDeckSelectionResult(planSelectedCarriageUnequip(selectedDeckSource))}>{tr("expedition.unequip")}</button>
                )}
                <button className="rounded border border-slate-500 px-2 py-1" onClick={() => setSelectedDeckSource(null)}>{tr("expedition.cancel")}</button>
              </div>
            )}
            <div className="mt-2 space-y-2 text-sm">
              {engineState.gms.map((gm, gmIndex) => {
                const carriage = engineState.carriages[gm.carriageIndex] ?? null;
                const load = carriage ? getCarriageLoadBreakdown({ inventory: engineState.inventory }, gm, carriage) : null;
                return (
                <div key={gm.id} className="rounded border border-slate-800 p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300" tabIndex={0} onMouseEnter={() => showGmDetail(gmIndex)} onFocus={() => showGmDetail(gmIndex)}>
                  <div className="flex items-center justify-between gap-2"><span><strong>{gm.name}</strong> HP {gm.hp}/{gm.hpMax} MP {gm.mp}/{gm.mpMax}</span><strong className={load && load.used > load.cap ? "text-rose-300" : "text-cyan-200"}>CAP {load?.used ?? 0} / {load?.cap ?? 0}</strong></div>
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {engineState.carriages[gmIndex]?.slots.map((cardId, slotIndex) => {
                      const source = { type: "carriage" as const, gmIndex, slotIndex };
                      const isSelected = isSameDeckSource(selectedDeckSource, source);
                      const isDestination = !!selectedDeckSource && !isSelected;
                      return (
                        <button
                          key={slotIndex}
                          className={`min-h-12 rounded border p-1 transition-colors ${isSelected ? "border-cyan-200 bg-cyan-700/60 ring-2 ring-cyan-300" : isDestination ? "border-cyan-700 bg-cyan-950/35 hover:border-cyan-300 hover:bg-cyan-900/50" : "border-slate-700"}`}
                          onClick={() => { showCardDetail(cardId); handleCarriageSlotClick(gmIndex, slotIndex, !!cardId); }}
                          onMouseEnter={() => showCardDetail(cardId)}
                          onFocus={() => showCardDetail(cardId)}
                          aria-pressed={isSelected}
                          aria-label={`${gm.name} slot ${slotIndex + 1}: ${cardName(cardId)}`}
                        >
                          <span className="block">{cardName(cardId)}</span>
                          {isSelected && <span className="block text-[10px] font-bold text-cyan-100">SELECTED</span>}
                          {isDestination && <span className="block text-[10px] text-cyan-300">{cardId ? "SWAP / REPLACE" : "MOVE HERE"}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
                );
              })}
              <div className="flex flex-wrap items-center gap-1">
                <strong>{tr("expedition.unequipped")}:</strong>
                {unequipped.length === 0 ? "none" : unequipped.map((card) => {
                  const source = { type: "inventory" as const, cardId: card.id };
                  const isSelected = isSameDeckSource(selectedDeckSource, source);
                  return (
                    <button
                      key={card.id}
                      className={`rounded border px-2 py-1 ${isSelected ? "border-cyan-200 bg-cyan-700/60 ring-2 ring-cyan-300" : "border-slate-700 hover:border-cyan-500"}`}
                      onClick={() => { showCardDetail(card.id); setSelectedDeckSource(toggleDeckSource(selectedDeckSource, source)); }}
                      onMouseEnter={() => showCardDetail(card.id)}
                      onFocus={() => showCardDetail(card.id)}
                      aria-pressed={isSelected}
                    >
                      {CARD_DEFS[card.cardId]?.name ?? card.cardId}{isSelected ? " · SELECTED" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
          <section className="h-[220px] overflow-y-auto rounded border border-amber-400 bg-slate-950 p-3 text-sm shadow-lg" data-testid="expedition-detail-panel" aria-live="polite">
            <h2 className="text-base font-bold text-amber-200">{tr("expedition.details")}</h2>
            {displayedDetailLines
              ? displayedDetailLines.map((line, index) => <p key={`${index}-${line}`} className={index === 0 ? "mt-2 text-base font-bold text-white" : "mt-1 text-slate-300"}>{line}</p>)
              : <p className="mt-3 text-slate-400">{tr("expedition.detailsHint")}</p>}
          </section>
        </aside>
      </div>

      <section className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded border border-slate-700 bg-slate-900 p-3 text-xs"><h2 className="mb-2 font-semibold">Expedition Debug</h2><div className="max-h-40 space-y-1 overflow-auto font-mono">{expedition.debugLog.slice(-10).reverse().map((entry) => <p key={entry.sequence}>#{entry.sequence} {entry.message}</p>)}</div></div>
        <div className="rounded border border-slate-700 bg-slate-900 p-3 text-xs"><h2 className="mb-2 font-semibold">Recent Engine Events</h2><div className="max-h-40 space-y-1 overflow-auto font-mono">{recentEvents.reverse().map((message, index) => <p key={`${index}-${message}`}>{message}</p>)}</div></div>
      </section>

      {pendingMapReward && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="map-clear-bonus-title">
          <section className="w-full max-w-3xl rounded-xl border-2 border-amber-300 bg-slate-900 p-6 shadow-2xl">
            <p className="text-sm font-bold tracking-[0.22em] text-amber-300">MAP CLEAR BONUS / マップ攻略報酬</p>
            <h2 id="map-clear-bonus-title" className="mt-2 text-2xl font-bold">以下から1つ無料で獲得</h2>
            <p className="mt-1 text-sm text-slate-300">Map {pendingMapReward.clearedMapIndex} clear reward · Gold is not consumed.</p>
            <div className="mt-5 grid gap-3 md:grid-cols-3">
              {pendingMapReward.offers.map((offer) => {
                const copy = mapRewardLabel(offer.kind, offer.gmId);
                return (
                  <button
                    key={offer.id}
                    type="button"
                    className="rounded-lg border border-amber-500 bg-amber-950/30 p-4 text-left transition hover:bg-amber-900/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
                    onClick={() => dispatch({ type: "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE", offerId: offer.id })}
                  >
                    <span className="block text-xs font-black tracking-widest text-amber-300">FREE / 無料</span>
                    <strong className="mt-2 block text-lg">{copy.title}</strong>
                    <span className="mt-2 block text-sm text-slate-300">{copy.detail}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
      {guideOpen ? <QuickGuideOverlay locale={locale} onClose={() => setGuideOpen(false)} /> : null}
    </main>
  );
}
