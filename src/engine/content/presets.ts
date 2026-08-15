import type { PresetDef } from "@/engine/types";

export const PRESET_DEFS: Record<string, PresetDef> = {
  presetA: {
    id: "presetA",
    name: "Balanced Caravan",
    description: "Balanced opener with front-line, support, and caster coverage.",
    starterGmIds: ["physical_tank_mogu", "support_buffer_bibi", "mystic_caster_runo"],
    starterCardIds: [
      "warrior_rank1",
      "swordsman_rank1",
      "knight_rank1",
      "priest_rank1",
      "mage_rank1",
      "sage_rank1",
    ],
    starterCarriages: [
      ["warrior_rank1", "swordsman_rank1"],
      ["knight_rank1", "priest_rank1"],
      ["mage_rank1", "sage_rank1"],
    ],
  },
  presetB: {
    id: "presetB",
    name: "Bulwark Caravan",
    description: "Defensive opener with layered sustain.",
    starterGmIds: ["physical_tank_mogu", "support_healer_pico", "support_tank_toma"],
    starterCardIds: [
      "knight_rank1",
      "priest_rank1",
      "warrior_rank1",
      "knight_rank1",
      "mage_rank1",
      "priest_rank2",
    ],
    starterCarriages: [
      ["knight_rank1", "priest_rank1"],
      ["warrior_rank1", "knight_rank1"],
      ["mage_rank1", "priest_rank2"],
    ],
  },
  presetC: {
    id: "presetC",
    name: "Ray Caravan",
    description: "Fast but fragile opener.",
    starterGmIds: ["mystic_striker_vexa", "trick_scout_koro", "physical_striker_garo"],
    starterCardIds: [
      "mage_rank1",
      "sage_rank1",
      "warrior_rank1",
      "swordsman_rank1",
      "knight_rank1",
      "priest_rank1",
    ],
    starterCarriages: [
      ["mage_rank1", "sage_rank1"],
      ["warrior_rank1", "swordsman_rank1"],
      ["knight_rank1", "priest_rank1"],
    ],
  },
};
