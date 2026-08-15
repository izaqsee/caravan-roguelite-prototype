"use client";

import type { SceneRect } from "@/components/pixi/pageScenePrimitives";

export type SceneTone = "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet";
export type SceneControlVariant = "button" | "chip";
export type SceneControlKind = "button" | "chip" | "link" | "toggle";

export interface SceneMeasuredControl {
  disabled: boolean;
  id: string;
  kind: SceneControlKind;
  label: string;
  rect: SceneRect;
  selected: boolean;
  tone: SceneTone;
  variant: SceneControlVariant;
}

export interface SceneMeasuredPanel {
  id: string;
  rect: SceneRect;
  subtitle?: string;
  title: string;
  tone: SceneTone;
}

export interface SceneMeasuredItem {
  detail?: string;
  id: string;
  label: string;
  panelId?: string;
  rect: SceneRect;
  state?: string;
  tone: SceneTone;
}

export interface SceneMeasuredSnapshot {
  controls: SceneMeasuredControl[];
  items: SceneMeasuredItem[];
  panels: SceneMeasuredPanel[];
}

function toSceneRect(element: HTMLElement, origin: HTMLElement): SceneRect | null {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  let left = rect.left;
  let top = rect.top;
  let right = rect.right;
  let bottom = rect.bottom;

  const originRect = origin.getBoundingClientRect();
  left = Math.max(left, originRect.left);
  top = Math.max(top, originRect.top);
  right = Math.min(right, originRect.right);
  bottom = Math.min(bottom, originRect.bottom);

  let current = element.parentElement;
  while (current) {
    const style = window.getComputedStyle(current);
    const clipsX =
      style.overflowX === "auto" ||
      style.overflowX === "hidden" ||
      style.overflowX === "scroll" ||
      style.overflowX === "clip";
    const clipsY =
      style.overflowY === "auto" ||
      style.overflowY === "hidden" ||
      style.overflowY === "scroll" ||
      style.overflowY === "clip";
    if (clipsX || clipsY || style.overflow === "hidden" || style.overflow === "auto" || style.overflow === "scroll" || style.overflow === "clip") {
      const clipRect = current.getBoundingClientRect();
      if (clipsX || style.overflow !== "visible") {
        left = Math.max(left, clipRect.left);
        right = Math.min(right, clipRect.right);
      }
      if (clipsY || style.overflow !== "visible") {
        top = Math.max(top, clipRect.top);
        bottom = Math.min(bottom, clipRect.bottom);
      }
    }
    if (current === origin) {
      break;
    }
    current = current.parentElement;
  }

  if (right - left <= 0 || bottom - top <= 0) {
    return null;
  }
  return {
    x: left - originRect.left,
    y: top - originRect.top,
    w: right - left,
    h: bottom - top,
  };
}

function normalizeText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function isInsideClosedDetailsContent(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  while (current) {
    if (current instanceof HTMLDetailsElement && !current.open) {
      const summary = current.querySelector("summary");
      if (!summary || !summary.contains(element)) {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

function resolveSceneId(element: HTMLElement, fallback: string): string {
  return (
    element.dataset.sceneId ??
    element.dataset.testid ??
    element.getAttribute("data-testid") ??
    fallback
  );
}

function resolveTone(value: string | undefined): SceneTone {
  switch (value) {
    case "amber":
    case "emerald":
    case "enemy":
    case "panel":
    case "violet":
      return value;
    default:
      return "ally";
  }
}

function resolveVariant(value: string | undefined): SceneControlVariant {
  return value === "chip" ? "chip" : "button";
}

function resolveKind(element: HTMLElement): SceneControlKind {
  const explicit = element.dataset.sceneKind;
  if (explicit === "button" || explicit === "chip" || explicit === "link" || explicit === "toggle") {
    return explicit;
  }
  if (element.tagName === "A") {
    return "link";
  }
  if (element.getAttribute("role") === "tab" || element.getAttribute("aria-pressed") !== null) {
    return "toggle";
  }
  return element.dataset.sceneVariant === "chip" ? "chip" : "button";
}

function resolveSelected(element: HTMLElement): boolean {
  return (
    element.dataset.state === "active" ||
    element.dataset.state === "open" ||
    element.getAttribute("aria-selected") === "true" ||
    element.getAttribute("aria-pressed") === "true"
  );
}

function resolveDisabled(element: HTMLElement): boolean {
  return element instanceof HTMLButtonElement
    ? element.disabled
    : element.getAttribute("aria-disabled") === "true";
}

export function collectSceneMeasurements(
  root: HTMLElement,
  origin: HTMLElement = root,
): SceneMeasuredSnapshot {
  const controls = Array.from(root.querySelectorAll<HTMLElement>("[data-scene-control='true']")).flatMap(
    (element, index) => {
      if (isInsideClosedDetailsContent(element)) {
        return [];
      }
      const rect = toSceneRect(element, origin);
      const label = normalizeText(element.dataset.sceneLabel ?? element.innerText ?? element.textContent);
      if (!rect || label.length <= 0) {
        return [];
      }
      return [
        {
          disabled: resolveDisabled(element),
          id: resolveSceneId(element, `scene-control-${index}`),
          kind: resolveKind(element),
          label,
          rect,
          selected: resolveSelected(element),
          tone: resolveTone(element.dataset.sceneTone),
          variant: resolveVariant(element.dataset.sceneVariant),
        } satisfies SceneMeasuredControl,
      ];
    },
  );

  const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-scene-panel]")).flatMap((element, index) => {
    if (isInsideClosedDetailsContent(element)) {
      return [];
    }
    const rect = toSceneRect(element, origin);
    const title = normalizeText(element.dataset.sceneTitle);
    if (!rect || title.length <= 0) {
      return [];
    }
    return [
      {
        id: resolveSceneId(element, `scene-panel-${index}`),
        rect,
        subtitle: normalizeText(element.dataset.sceneSubtitle) || undefined,
        title,
        tone: resolveTone(element.dataset.sceneTone),
      } satisfies SceneMeasuredPanel,
    ];
  });

  const items = Array.from(root.querySelectorAll<HTMLElement>("[data-scene-item]")).flatMap((element, index) => {
    if (isInsideClosedDetailsContent(element)) {
      return [];
    }
    const rect = toSceneRect(element, origin);
    const label = normalizeText(element.dataset.sceneLabel);
    if (!rect || label.length <= 0) {
      return [];
    }
    const detail = normalizeText(element.dataset.sceneDetail);
    const state = normalizeText(element.dataset.sceneState);
    return [
      {
        detail: detail || undefined,
        id: resolveSceneId(element, `scene-item-${index}`),
        label,
        panelId: element.dataset.scenePanel || undefined,
        rect,
        state: state || undefined,
        tone: resolveTone(element.dataset.sceneTone),
      } satisfies SceneMeasuredItem,
    ];
  });

  return { controls, items, panels };
}
