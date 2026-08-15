import type { GMDef, GMStyle, GMType, GMUnitState } from "@/engine/types";

type LegacyProfileHolder = {
  type?: GMType;
  style?: GMStyle;
  traits?: string[];
};

const DEFAULT_GM_TYPE: GMType = "physical";
const DEFAULT_GM_STYLE: GMStyle = "tank";

function toLegacyType(value: string | undefined): GMType | null {
  switch (value) {
    case "physical":
    case "mystic":
    case "support":
    case "trick":
      return value;
    case "vanguard":
    case "warrior":
      return "physical";
    case "wizard":
    case "mage":
      return "mystic";
    case "hybrid":
      return "support";
    case "scout":
      return "trick";
    default:
      return null;
  }
}

function toLegacyStyle(value: string | undefined): GMStyle | null {
  switch (value) {
    case "tank":
    case "striker":
    case "caster":
    case "healer":
    case "buffer":
    case "debuffer":
    case "scout":
      return value;
    case "rush":
      return "striker";
    case "stable":
      return "buffer";
    case "support":
      return "healer";
    case "cannon":
      return "caster";
    case "swift":
      return "scout";
    default:
      return null;
  }
}

function getTypeFromHolder(gm: LegacyProfileHolder): GMType {
  const fromType = toLegacyType(gm.type);
  if (fromType) {
    return fromType;
  }
  return toLegacyType(gm.traits?.[0]) ?? DEFAULT_GM_TYPE;
}

function getStyleFromHolder(gm: LegacyProfileHolder): GMStyle {
  const fromStyle = toLegacyStyle(gm.style);
  if (fromStyle) {
    return fromStyle;
  }
  return toLegacyStyle(gm.traits?.[1]) ?? DEFAULT_GM_STYLE;
}

export function getGmType(gm: GMDef): GMType {
  return getTypeFromHolder(gm);
}

export function getGmStyle(gm: GMDef): GMStyle {
  return getStyleFromHolder(gm);
}

export function getGmUnitType(gm: GMUnitState): GMType {
  return getTypeFromHolder(gm);
}

export function getGmUnitStyle(gm: GMUnitState): GMStyle {
  return getStyleFromHolder(gm);
}

