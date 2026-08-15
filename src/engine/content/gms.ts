import type { GMDef, GMQualityGrowth, GMQualityLevel } from "@/engine/types";

const GM_QUALITY_PRICES = [25, 55, 95] as const;

function qualityGrowths(
  q1: GMQualityGrowth,
  q2: GMQualityGrowth,
  q3: GMQualityGrowth,
): [GMQualityGrowth, GMQualityGrowth, GMQualityGrowth] {
  return [q1, q2, q3];
}

export const GM_DEFS: Record<string, GMDef> = {
  physical_tank_mogu: {
    id: "physical_tank_mogu",
    name: "Mogu Tank",
    type: "physical",
    style: "tank",
    maxHp: 148,
    atk: 17,
    int: 4,
    mp: 18,
    def: 10,
    spd: 0.88,
    spellIds: [],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { hp: 10, def: 1 },
      { hp: 10, def: 1 },
      { hp: 12, def: 1 },
    ),
  },
  physical_striker_garo: {
    id: "physical_striker_garo",
    name: "Garo Striker",
    type: "physical",
    style: "striker",
    maxHp: 104,
    atk: 21,
    int: 6,
    mp: 18,
    def: 5,
    spd: 1.1,
    spellIds: [],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { atk: 2, hp: 4 },
      { atk: 2, hp: 4 },
      { atk: 2, hp: 6 },
    ),
  },
  physical_scout_tobo: {
    id: "physical_scout_tobo",
    name: "Tobo Scout",
    type: "physical",
    style: "scout",
    maxHp: 108,
    atk: 18,
    int: 6,
    mp: 20,
    def: 5,
    spd: 1.2,
    spellIds: ["Might"],
    weight: 3,
    qualityGrowths: qualityGrowths(
      { atk: 1, spd: 0.03, hp: 4 },
      { atk: 1, spd: 0.03, hp: 4 },
      { atk: 1, spd: 0.04, hp: 6 },
    ),
  },
  mystic_caster_runo: {
    id: "mystic_caster_runo",
    name: "Runo Caster",
    type: "mystic",
    style: "caster",
    maxHp: 70,
    atk: 10,
    int: 22,
    mp: 36,
    def: 2,
    spd: 1.2,
    spellIds: ["Arc", "Wave", "Haste", "Slow"],
    weight: 6,
    qualityGrowths: qualityGrowths(
      { int: 1, mp: 2, hp: 4 },
      { int: 1, mp: 2, hp: 4 },
      { int: 1, mp: 4, hp: 4 },
    ),
  },
  mystic_striker_vexa: {
    id: "mystic_striker_vexa",
    name: "Vexa Striker",
    type: "mystic",
    style: "striker",
    maxHp: 80,
    atk: 14,
    int: 20,
    mp: 34,
    def: 2,
    spd: 1.3,
    spellIds: ["Lance", "Ray", "Enfeeble"],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { atk: 1, int: 1, hp: 4 },
      { atk: 1, int: 1, hp: 4 },
      { atk: 1, int: 1, hp: 4, spd: 0.02 },
    ),
  },
  mystic_healer_luma: {
    id: "mystic_healer_luma",
    name: "Luma Healer",
    type: "mystic",
    style: "healer",
    maxHp: 88,
    atk: 8,
    int: 22,
    mp: 40,
    def: 3,
    spd: 1.2,
    spellIds: ["Cure", "Restore", "Renewal", "Ward"],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { int: 1, mp: 4, hp: 4 },
      { int: 1, mp: 4, hp: 4 },
      { int: 1, mp: 6, hp: 4 },
    ),
  },
  support_healer_pico: {
    id: "support_healer_pico",
    name: "Pico Healer",
    type: "support",
    style: "healer",
    maxHp: 102,
    atk: 10,
    int: 15,
    mp: 38,
    def: 5,
    spd: 1.05,
    spellIds: ["Cure", "Restore", "Cleanse", "Sanctuary"],
    weight: 3,
    qualityGrowths: qualityGrowths(
      { int: 1, mp: 4, hp: 4 },
      { mp: 4, hp: 4, def: 1 },
      { int: 1, mp: 4, hp: 4 },
    ),
  },
  support_buffer_bibi: {
    id: "support_buffer_bibi",
    name: "Bibi Buffer",
    type: "support",
    style: "buffer",
    maxHp: 96,
    atk: 11,
    int: 12,
    mp: 33,
    def: 6,
    spd: 1.08,
    spellIds: ["Haste", "Might", "Ward"],
    weight: 3,
    qualityGrowths: qualityGrowths(
      { mp: 3, spd: 0.02, hp: 4 },
      { mp: 3, spd: 0.02, hp: 4 },
      { mp: 4, spd: 0.03, hp: 4 },
    ),
  },
  support_tank_toma: {
    id: "support_tank_toma",
    name: "Toma Tank",
    type: "support",
    style: "tank",
    maxHp: 136,
    atk: 13,
    int: 12,
    mp: 38,
    def: 9,
    spd: 1.15,
    spellIds: ["Aegis", "Cure", "Ward"],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { hp: 6, mp: 4, spd: 0.02 },
      { hp: 6, mp: 4, def: 1, spd: 0.03 },
      { hp: 8, mp: 5, int: 1, spd: 0.03 },
    ),
  },
  trick_debuffer_noro: {
    id: "trick_debuffer_noro",
    name: "Noro Debuffer",
    type: "trick",
    style: "debuffer",
    maxHp: 78,
    atk: 11,
    int: 17,
    mp: 32,
    def: 3,
    spd: 1.33,
    spellIds: ["Mute", "Slow", "Enfeeble"],
    weight: 4,
    qualityGrowths: qualityGrowths(
      { int: 1, mp: 3, spd: 0.02 },
      { mp: 3, spd: 0.03, hp: 4 },
      { int: 1, mp: 4, spd: 0.03, hp: 4 },
    ),
  },
  trick_scout_koro: {
    id: "trick_scout_koro",
    name: "Koro Scout",
    type: "trick",
    style: "scout",
    maxHp: 72,
    atk: 12,
    int: 15,
    mp: 30,
    def: 2,
    spd: 1.5,
    spellIds: ["Slumber", "Slow"],
    weight: 3,
    qualityGrowths: qualityGrowths(
      { mp: 3, spd: 0.04 },
      { mp: 3, spd: 0.04, hp: 4 },
      { mp: 4, spd: 0.05, hp: 4 },
    ),
  },
  trick_caster_miri: {
    id: "trick_caster_miri",
    name: "Miri Caster",
    type: "trick",
    style: "caster",
    maxHp: 76,
    atk: 11,
    int: 18,
    mp: 28,
    def: 3,
    spd: 1.25,
    spellIds: ["Arc", "Enfeeble"],
    weight: 3,
    qualityGrowths: qualityGrowths(
      { int: 1, mp: 3, hp: 4 },
      { int: 1, mp: 3, hp: 4 },
      { int: 1, mp: 4, hp: 4, spd: 0.02 },
    ),
  },
};

export function clampGmQualityLevel(level: number): GMQualityLevel {
  const normalized = Math.max(0, Math.min(3, Math.floor(level)));
  return normalized as GMQualityLevel;
}

export function getGmQualityPrice(currentLevel: number): number | null {
  const normalized = clampGmQualityLevel(currentLevel);
  return normalized >= 3 ? null : GM_QUALITY_PRICES[Math.min(normalized, 2)];
}

export function getGmQualityGrowthStep(gmBaseId: string, nextQualityLevel: number): GMQualityGrowth | null {
  const def = GM_DEFS[gmBaseId];
  if (!def) {
    return null;
  }
  const normalized = Math.floor(nextQualityLevel);
  if (normalized < 1 || normalized > 3) {
    return null;
  }
  return def.qualityGrowths[normalized - 1] ?? null;
}

export function applyGmQualityToBase(def: GMDef, qualityLevel: number): {
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  def: number;
  spd: number;
  weight: number;
} {
  const normalized = clampGmQualityLevel(qualityLevel);
  let maxHp = def.maxHp;
  let atk = def.atk;
  let int = def.int;
  let mp = def.mp;
  let nextDef = def.def;
  let spd = def.spd;

  for (let level = 1; level <= normalized; level += 1) {
    const step = getGmQualityGrowthStep(def.id, level);
    if (!step) {
      continue;
    }
    maxHp += step.hp ?? 0;
    mp += step.mp ?? 0;
    atk += step.atk ?? 0;
    int += step.int ?? 0;
    nextDef += step.def ?? 0;
    spd += step.spd ?? 0;
  }

  return {
    maxHp,
    atk,
    int,
    mp,
    def: nextDef,
    spd: Math.round(spd * 100) / 100,
    weight: def.weight + normalized,
  };
}
