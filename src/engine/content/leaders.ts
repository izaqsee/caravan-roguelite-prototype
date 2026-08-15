import type { LeaderDef, LeaderId } from "@/engine/types";

export const LEADER_DEFS: Record<LeaderId, LeaderDef> = {
  wayfinder: {
    id: "wayfinder",
    name: "Wayfinder",
    description: "Expedition start Food +10 / Map clear Food +10",
    passives: [
      { type: "EXPEDITION_START_FOOD_ADD", value: 10 },
      { type: "EXPEDITION_MAP_CLEAR_FOOD_ADD", value: 10 },
    ],
    startPreset: {
      gmBaseId: "physical_scout_tobo",
      cardIds: ["cartographer_rank1" , "warrior_rank1" ],
    },
    ui: { icon: "compass" },
  },
  quartermaster: {
    id: "quartermaster",
    name: "Quartermaster",
    description: "CAP +1 / Damage taken -3%",
    passives: [
      { type: "CAP_ADD", value: 2 },
      { type: "DAMAGE_TAKEN_MULT", value: 0.95 },
    ],
    startPreset: {
      gmBaseId: "physical_tank_mogu",
      cardIds: ["knight_rank1", "priest_rank1"],
    },
    ui: { icon: "shield" },
  },
  coin_savant: {
    id: "coin_savant",
    name: "Coin-Savant",
    description: "Gold gain +5% / Inter-battle MP recovery bonus +30%",
    passives: [{ type: "GOLD_MULTIPLIER", value: 0.05 }],
    interBattleHealMpFlat: 3,
    startPreset: {
      gmBaseId: "mystic_caster_runo",
      cardIds: ["mage_rank1", "priest_rank1"],
    },
    ui: { icon: "coins" },
  },
};
