"use client";

import { useCallback } from "react";
import type { Application } from "pixi.js";

import type { SceneMeasuredControl, SceneMeasuredItem, SceneMeasuredPanel } from "@/components/pixi/domSceneBridge";
import { PixiCanvasSurface } from "@/components/pixi/PixiCanvasSurface";
import {
  SCENE_COLORS,
  clearStage,
  drawButtonChrome,
  drawChip,
  drawMeasuredControls,
  drawMeasuredItems,
  drawMeasuredPanels,
  drawPageBackground,
  drawPortraitPlaceholder,
  drawSectionShell,
  drawStatTile,
  makeRoundedPanel,
  makeText,
  truncateLabel,
  type SceneRect,
} from "@/components/pixi/pageScenePrimitives";

export interface ResultSceneStatVm {
  label: string;
  sub?: string;
  value: string;
}

export interface ResultSceneGmVm {
  badges: string[];
  damageDealt: string;
  damageTaken: string;
  name: string;
  status: string;
}

export interface ResultSceneLoadoutVm {
  capLabel: string;
  name: string;
  slotLabels: string[];
}

export interface ResultSceneWaveVm {
  damageDealt: string;
  damageTaken: string;
  turns: string;
  wave: string;
}

interface ResultSceneCanvasProps {
  backToStartLabel: string;
  combatStats: ResultSceneStatVm[];
  economyStats: ResultSceneStatVm[];
  finalGms: ResultSceneGmVm[];
  loadoutRows: ResultSceneLoadoutVm[];
  overviewLabel: string;
  overviewSubLabel: string;
  overviewValue: string;
  statusLabel: string;
  subtitle: string;
  title: string;
  waveRows: ResultSceneWaveVm[];
  measuredControls?: SceneMeasuredControl[];
  measuredItems?: SceneMeasuredItem[];
  measuredPanels?: SceneMeasuredPanel[];
}

export function computeResultSceneBackButtonRect(width: number): SceneRect | null {
  if (width <= 0) {
    return null;
  }
  const pad = width < 1100 ? 24 : 36;
  const topCardW = width - pad * 2;
  return {
    x: pad + topCardW - 182,
    y: 54,
    w: 158,
    h: 42,
  };
}

export function ResultSceneCanvas(props: ResultSceneCanvasProps) {
  const drawScene = useCallback(
    (app: Application) => {
      const root = clearStage(app);
      drawPageBackground(app, SCENE_COLORS.amber, SCENE_COLORS.violet);
      const hasMeasuredLayout =
        (props.measuredPanels?.length ?? 0) > 0 || (props.measuredItems?.length ?? 0) > 0;

      if (hasMeasuredLayout) {
        if (props.measuredPanels && props.measuredPanels.length > 0) {
          drawMeasuredPanels(root, props.measuredPanels);
        }
        if (props.measuredItems && props.measuredItems.length > 0) {
          drawMeasuredItems(root, props.measuredItems);
        }
        if (props.measuredControls && props.measuredControls.length > 0) {
          drawMeasuredControls(root, props.measuredControls);
        }
        return;
      }

      const pad = app.screen.width < 1100 ? 24 : 36;
      const topCard: SceneRect = { x: pad, y: 26, w: app.screen.width - pad * 2, h: 224 };
      drawSectionShell(root, topCard, props.title, props.subtitle, SCENE_COLORS.amber);

      drawChip(root, topCard.x + 24, topCard.y + 88, props.statusLabel, {
        fillColor: SCENE_COLORS.emerald,
        textColor: 0x052e16,
      });
      drawButtonChrome(
        root,
        {
          x: topCard.x + topCard.w - 182,
          y: topCard.y + 28,
          w: 158,
          h: 42,
        },
        props.backToStartLabel,
        SCENE_COLORS.ally,
      );

      drawStatTile(
        root,
        { x: topCard.x + 24, y: topCard.y + 116, w: 260, h: 84 },
        props.overviewLabel,
        props.overviewValue,
        props.overviewSubLabel,
        SCENE_COLORS.amber,
      );

      const topStats = props.combatStats.slice(0, 4);
      topStats.forEach((stat, index) => {
        drawStatTile(
          root,
          {
            x: topCard.x + 308 + index * 172,
            y: topCard.y + 116,
            w: 156,
            h: 84,
          },
          stat.label,
          stat.value,
          stat.sub,
          SCENE_COLORS.violet,
        );
      });

      const contentGap = 18;
      const leftW = app.screen.width < 1340 ? app.screen.width - pad * 2 : (app.screen.width - pad * 2 - contentGap) * 0.58;
      const rightW = app.screen.width < 1340 ? app.screen.width - pad * 2 : app.screen.width - pad * 2 - leftW - contentGap;
      const leftX = pad;
      const rightX = app.screen.width < 1340 ? pad : leftX + leftW + contentGap;
      let leftY = topCard.y + topCard.h + 18;
      let rightY = topCard.y + topCard.h + 18;

      const combatPanel: SceneRect = { x: leftX, y: leftY, w: leftW, h: 182 };
      drawSectionShell(root, combatPanel, "Combat Summary", "Damage, recovery, and ailment pressure.", SCENE_COLORS.enemy);
      const combatTileW = Math.max(132, (combatPanel.w - 48 - 12 * 3) / 4);
      props.combatStats.slice(0, 8).forEach((stat, index) => {
        const col = index % 4;
        const row = Math.floor(index / 4);
        drawStatTile(
          root,
          {
            x: combatPanel.x + 24 + col * (combatTileW + 12),
            y: combatPanel.y + 84 + row * 74,
            w: combatTileW,
            h: 62,
          },
          stat.label,
          stat.value,
          stat.sub,
          SCENE_COLORS.enemy,
        );
      });
      leftY += combatPanel.h + 18;

      const loadoutPanel: SceneRect = {
        x: leftX,
        y: leftY,
        w: leftW,
        h: Math.max(236, 96 + props.loadoutRows.length * 110),
      };
      drawSectionShell(root, loadoutPanel, "Final Loadout", "Companion decks and slot fills at the end of the run.", SCENE_COLORS.ally);
      props.loadoutRows.slice(0, 3).forEach((row, index) => {
        const rowY = loadoutPanel.y + 86 + index * 102;
        root.addChild(makeRoundedPanel(loadoutPanel.x + 24, rowY, loadoutPanel.w - 48, 84, 22, SCENE_COLORS.panelAlt, 0.8, SCENE_COLORS.ally, 0.18));
        root.addChild(
          makeText(truncateLabel(row.name, 28), {
            x: loadoutPanel.x + 42,
            y: rowY + 18,
            fontSize: 18,
            fontWeight: "700",
          }),
        );
        root.addChild(
          makeText(row.capLabel, {
            x: loadoutPanel.x + 42,
            y: rowY + 46,
            fontSize: 11,
            fill: SCENE_COLORS.muted,
          }),
        );
        row.slotLabels.slice(0, 4).forEach((slotLabel, slotIndex) => {
          const slotX = loadoutPanel.x + loadoutPanel.w - 282 + slotIndex * 62;
          root.addChild(makeRoundedPanel(slotX, rowY + 18, 54, 48, 16, SCENE_COLORS.panelSoft, 0.94, SCENE_COLORS.amber, 0.18));
          root.addChild(
            makeText(truncateLabel(slotLabel, 8), {
              x: slotX + 8,
              y: rowY + 34,
              fontSize: 10,
              wordWrapWidth: 38,
              fill: SCENE_COLORS.dim,
            }),
          );
        });
      });

      if (app.screen.width >= 1340) {
        const economyPanel: SceneRect = { x: rightX, y: rightY, w: rightW, h: 238 };
        drawSectionShell(root, economyPanel, "Economy", "Gold flow, capture, rerolls, and upgrades.", SCENE_COLORS.amber);
        props.economyStats.slice(0, 6).forEach((stat, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          drawStatTile(
            root,
            {
              x: economyPanel.x + 24 + col * ((economyPanel.w - 60) / 2),
              y: economyPanel.y + 86 + row * 66,
              w: (economyPanel.w - 72) / 2,
              h: 56,
            },
            stat.label,
            stat.value,
            stat.sub,
            SCENE_COLORS.amber,
          );
        });
        rightY += economyPanel.h + 18;

        const companionsPanel: SceneRect = {
          x: rightX,
          y: rightY,
          w: rightW,
          h: Math.max(254, 92 + props.finalGms.length * 110),
        };
        drawSectionShell(root, companionsPanel, "Final Companions", "Last-run squad snapshots.", SCENE_COLORS.violet);
        props.finalGms.slice(0, 3).forEach((gm, index) => {
          const itemY = companionsPanel.y + 86 + index * 100;
          root.addChild(makeRoundedPanel(companionsPanel.x + 24, itemY, companionsPanel.w - 48, 84, 22, SCENE_COLORS.panelAlt, 0.82, SCENE_COLORS.violet, 0.18));
          drawPortraitPlaceholder(root, { x: companionsPanel.x + 38, y: itemY + 14, w: 78, h: 56 }, "ally");
          root.addChild(
            makeText(truncateLabel(gm.name, 20), {
              x: companionsPanel.x + 132,
              y: itemY + 16,
              fontSize: 16,
              fontWeight: "700",
            }),
          );
          root.addChild(
            makeText(`${gm.damageDealt} / ${gm.damageTaken} / ${gm.status}`, {
              x: companionsPanel.x + 132,
              y: itemY + 42,
              fontSize: 11,
              fill: SCENE_COLORS.dim,
              wordWrapWidth: companionsPanel.w - 190,
            }),
          );
          let badgeX = companionsPanel.x + 132;
          gm.badges.slice(0, 3).forEach((badge) => {
            badgeX += drawChip(root, badgeX, itemY + 58, badge, { fillColor: SCENE_COLORS.panelSoft }) + 8;
          });
        });
      } else {
        const stackPanel: SceneRect = {
          x: leftX,
          y: loadoutPanel.y + loadoutPanel.h + 18,
          w: leftW,
          h: 328,
        };
        drawSectionShell(root, stackPanel, "Economy + Final Companions", "Compact mobile summary of gold flow and roster outcome.", SCENE_COLORS.violet);
        props.economyStats.slice(0, 4).forEach((stat, index) => {
          drawStatTile(
            root,
            {
              x: stackPanel.x + 24 + (index % 2) * ((stackPanel.w - 72) / 2 + 12),
              y: stackPanel.y + 84 + Math.floor(index / 2) * 68,
              w: (stackPanel.w - 72) / 2,
              h: 58,
            },
            stat.label,
            stat.value,
            stat.sub,
            SCENE_COLORS.amber,
          );
        });
        props.finalGms.slice(0, 2).forEach((gm, index) => {
          const itemY = stackPanel.y + 230 + index * 74;
          root.addChild(makeRoundedPanel(stackPanel.x + 24, itemY, stackPanel.w - 48, 58, 18, SCENE_COLORS.panelAlt, 0.82, SCENE_COLORS.violet, 0.16));
          root.addChild(
            makeText(`${truncateLabel(gm.name, 18)}  ${gm.damageDealt}`, {
              x: stackPanel.x + 40,
              y: itemY + 20,
              fontSize: 13,
              fontWeight: "700",
              fill: SCENE_COLORS.dim,
            }),
          );
        });
      }

      const wavePanelY = Math.max(loadoutPanel.y + loadoutPanel.h + 18, rightY);
      const wavePanel: SceneRect = {
        x: pad,
        y: wavePanelY,
        w: app.screen.width - pad * 2,
        h: Math.max(260, 96 + props.waveRows.length * 44),
      };
      drawSectionShell(root, wavePanel, "Wave Breakdown", "Per-wave pacing and damage overview.", SCENE_COLORS.ally);
      props.waveRows.slice(0, 8).forEach((row, index) => {
        const rowY = wavePanel.y + 82 + index * 42;
        root.addChild(makeRoundedPanel(wavePanel.x + 24, rowY, wavePanel.w - 48, 34, 14, SCENE_COLORS.panelAlt, 0.74, SCENE_COLORS.white, 0.08));
        root.addChild(makeText(row.wave, { x: wavePanel.x + 44, y: rowY + 9, fontSize: 12, fontWeight: "700" }));
        root.addChild(makeText(row.turns, { x: wavePanel.x + 156, y: rowY + 9, fontSize: 12, fill: SCENE_COLORS.dim }));
        root.addChild(makeText(row.damageDealt, { x: wavePanel.x + 290, y: rowY + 9, fontSize: 12, fill: SCENE_COLORS.dim }));
        root.addChild(makeText(row.damageTaken, { x: wavePanel.x + 444, y: rowY + 9, fontSize: 12, fill: SCENE_COLORS.dim }));
      });
      if (props.measuredControls && props.measuredControls.length > 0) {
        drawMeasuredControls(root, props.measuredControls);
      }
    },
    [props],
  );

  return <PixiCanvasSurface className="h-full w-full" drawScene={drawScene} testId="result-scene-canvas" />;
}
