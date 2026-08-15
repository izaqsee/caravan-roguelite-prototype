# CONTENT.md（コンテンツ定義値）

## 0. 概要
- 本ファイルは「定義値の正本」（ID・数値・解禁条件の現在値）です。
- 定義値の正本は `docs/CONTENT.md`。`src/engine/content/**` はこの内容に追従します。
- `src/engine/content/cards.ts` は `docs/CONTENT.md` の Cards テーブルから生成するファイルです（手編集禁止）。
- ルール説明は `docs/SPEC.md`、実装意味論（処理順・境界条件）は `docs/IMPLEMENTATION_NOTES.md` を正とします。
- 優先順位: `IMPLEMENTATION_NOTES.md > SPEC.md > CONTENT.md > PLAN.md`
- 定義値変更の作業順:
  1. `docs/CONTENT.md` 更新
  2. `npm run sync:cards`（cards.ts を再生成）
  3. `npm run sync:cards:check`
  4. 回帰チェック（`regression:smoke` / `tsc` / `lint`）
  5. `IMPLEMENTATION_LOG.md` に追記

## 1. GM（Guard Monster）
- `weight` は GM の総合 power budget に対して CAP で支払う build cost を表す。
- `weight` は `style` や `SPD` の単独関数ではなく、firepower / support / control / durability / self-sufficiency / role compression を横断して hand-tune する。
- `SPD` は card / spell throughput multiplier として強く見るが、単独決定はしない。
- current 12GM では `3-6` 帯を使う。
  - `3`: baseline specialist
  - `4`: strong specialist / control / support
  - `5`: premium anchor
  - `6`: top-end premium
| id | name | type | style | maxHp | mp | atk | int | def | spd | weight | unlock | spells |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| physical_tank_mogu | Mogu Tank | physical | tank | 148 | 18 | 17 | 4 | 10 | 0.88 | 4 | Leader start（Quartermaster）/ Capture | - |
| physical_striker_garo | Garo Striker | physical | striker | 104 | 18 | 21 | 6 | 5 | 1.10 | 4 | Capture | - |
| physical_scout_tobo | Tobo Scout | physical | scout | 108 | 20 | 18 | 6 | 5 | 1.20 | 3 | Leader start（Wayfinder）/ Capture | Might |
| mystic_caster_runo | Runo Caster | mystic | caster | 70 | 36 | 10 | 22 | 2 | 1.20 | 6 | Leader start（Coin-Savant）/ Capture | Arc, Wave, Haste, Slow |
| mystic_striker_vexa | Vexa Striker | mystic | striker | 80 | 34 | 14 | 20 | 2 | 1.30 | 4 | Capture | Lance, Ray, Enfeeble |
| mystic_healer_luma | Luma Healer | mystic | healer | 88 | 40 | 8 | 22 | 3 | 1.20 | 4 | Capture | Cure, Restore, Renewal, Ward |
| support_healer_pico | Pico Healer | support | healer | 102 | 38 | 10 | 15 | 5 | 1.05 | 3 | Capture | Cure, Restore, Cleanse, Sanctuary |
| support_buffer_bibi | Bibi Buffer | support | buffer | 96 | 33 | 11 | 12 | 6 | 1.08 | 3 | Capture | Haste, Might, Ward |
| support_tank_toma | Toma Tank | support | tank | 136 | 38 | 13 | 12 | 9 | 1.15 | 4 | Capture | Aegis, Cure, Ward |
| trick_debuffer_noro | Noro Debuffer | trick | debuffer | 78 | 32 | 11 | 17 | 3 | 1.33 | 4 | Capture | Mute, Slow, Enfeeble |
| trick_scout_koro | Koro Scout | trick | scout | 72 | 30 | 12 | 15 | 2 | 1.50 | 3 | Capture | Slumber, Slow |
| trick_caster_miri | Miri Caster | trick | caster | 76 | 28 | 11 | 18 | 3 | 1.25 | 3 | Capture | Arc, Enfeeble |

## 2. Spells（魔術/特技）
| id | name | school/type | mpCost | target | effectSummary | ailment/stage | duration | unlock | notes |
|---|---|---|---:|---|---|---|---|---|---|
| Arc | Arc | offensive | 6 | enemy_single | INT×1.2の単体魔術ダメージ | - | instant | GM spell / card spell | 旧id=`Bolt` |
| Lance | Lance | offensive | 10 | enemy_single | INT×1.6の単体魔術ダメージ | - | instant | GM spell / card spell | 旧id=`Blast` |
| Ray | Ray | offensive | 16 | enemy_single | INT×2.1の単体魔術ダメージ | - | instant | GM spell / card spell | 旧id=`Burst` |
| Starfire | Starfire | offensive | 22 | enemy_single | INT×2.7の単体魔術ダメージ | - | instant | GM spell | 旧id=`Nova` |
| Ripple | Ripple | offensive_aoe | 0 | enemy_all | AoE総量を対象数で等分する弱い全体魔術ダメージ | - | instant | card spell | 旧id=`WaveLite`。Sageカード用。分母は最低2 |
| Wave | Wave | offensive_aoe | 12 | enemy_all | AoE総量を対象数で等分する全体魔術ダメージ | - | instant | GM spell / card spell | 分母は最低2 |
| Gale | Gale | offensive_aoe | 0 | enemy_all | AoE総量を対象数で等分する中位全体魔術ダメージ | - | instant | card spell | 旧id=`StormLite`。Sageカード用。分母は最低2 |
| Tempest | Tempest | offensive_aoe | 18 | enemy_all | AoE総量を対象数で等分する上位全体魔術ダメージ | - | instant | GM spell | 旧id=`Storm`。分母は最低2 |
| Cure | Cure | heal | 10 | ally_single | INT×1.6の単体回復 | - | instant | GM spell | 旧id=`Mend` |
| Restore | Restore | heal | 16 | ally_single | INT×2.1の単体回復 | - | instant | card spell | 旧id=`Heal`。sage系カード由来 |
| MendingLight | Mending Light | heal | 0 | ally_all | 弱い味方全体回復 | - | instant | card spell | 旧id=`AllHealLite`。Sageカード用 |
| Renewal | Renewal | heal | 18 | ally_all | INT×1.0の味方全体回復 | - | instant | GM spell | 旧id=`AllHeal` |
| Aegis | Aegis | buff | 10 | ally_single | 対象にDEF stage +1 | def +1 | 3 turn | GM spell | 旧shield semantics廃止。非support時はself優先 |
| Venom | Venom | offensive | 3 | enemy_single | 毒付与試行 | poison | indefinite | GM spell / enemy Wave>=7 | 排他MISS時もMP消費 |
| Slumber | Slumber | offensive | 3 | enemy_single | 眠り付与試行 | sleep | 3 turn | GM spell / enemy Wave>=7 | 排他MISS時もMP消費 |
| Mute | Mute | offensive | 3 | enemy_single | 沈黙付与試行 | silence | 1 turn | GM spell / enemy Wave>=7 | 旧id=`SilenceHex`。排他MISS時もMP消費 |
| Cleanse | Cleanse | buff | 3 | ally_single | Ailment解除 | poison/sleep/silence解除 | instant | GM spell / enemy Wave>=7 | 敵は`cleanseAilments`に従う |
| Haste | Haste | buff | 10 | ally_single | SPD stage +1 | spd +1 | 3 turn | GM spell | Runo Caster / Bibi Buffer |
| Slow | Slow | buff | 10 | enemy_single | SPD stage -1 | spd -1 | 3 turn | GM spell | Runo Caster / Noro Debuffer / Koro Scout |
| Might | Might | buff | 10 | ally_single | ATK stage +1 | atk +1 | 3 turn | GM spell | 旧メモ表記 `Brave` |
| Enfeeble | Enfeeble | buff | 10 | enemy_single | ATK stage -1 | atk -1 | 3 turn | GM spell | 旧id=`Weaken`。Vexa Striker / Noro Debuffer / Miri Caster |
| Ward | Ward | buff | 10 | ally_single | Ailment予防バフ付与 | ward(all) | 3 turn | GM spell | Luma Healer / Bibi Buffer / Toma Tank |
| Sanctuary | Sanctuary | buff | 18 | ally_all | 味方全体へAilment予防バフ付与 | ward(all) | 2 turn | GM spell | Pico Healer |

## 3. Cards（職業カード）
- `uiRole` 許容値: `atk` / `def` / `heal` / `arcane` / `utility`
- `uiTarget` は `enemy1` / `ally1` / `enemies` / `allies` / `self` などを使う
- `tier4Mode`:
  - `bonusAction`（default）: 通常効果の後に 4-chain 追加効果を解決
  - `augmentBase`: 通常効果を置き換えず、base payload を 4-chain 用に強化して 1 回だけ解決
- `stageMods[]` は同時に付与/減算する stage package を表す
- current canonical roster では `primaryTargetStageMods[]` は使わない
- `runtimeSpecial` の canonical 値: `priestHeal`, `knightDamageNullifyAllies`, `priestFullHealAllies`, `sageAdaptiveRank1`, `sageAdaptiveRank2`, `sageAdaptiveRank3`, `sageAdaptiveTier4`

| id | name | description | job | rank | weight | uiRole | uiShort | uiTarget | propsJson |
|---|---|---|---|---:|---:|---|---|---|---|
| warrior_rank1 | Warrior R1 - Power Strike | Single-target physical hit at 1.2x ATK. | warrior | 1 | 1 | atk | Single-target 1.2x physical | enemy1 | {"onPlay":"damage","effectKind":"physical","atkBuffRate":0.2} |
| warrior_rank2 | Warrior R2 - Heavy Swing | Single-target physical hit at 1.3x ATK. | warrior | 2 | 2 | atk | Single-target 1.3x physical | enemy1 | {"onPlay":"damage","effectKind":"physical","atkBuffRate":0.3} |
| warrior_rank3 | Warrior R3 - Crushing Blow | Single-target physical hit at 1.5x ATK. Includes 4-chain: single-target physical hit at 2.0x ATK. | warrior | 3 | 3 | atk | Single-target 1.5x physical (+4-chain 2.0x) | enemy1 | {"onPlay":"damage","effectKind":"physical","atkBuffRate":0.5,"tier4Mode":"augmentBase","tier4":{"atkBuffRate":1.0,"uiNotes":"4-chain only"}} |
| swordsman_rank1 | Swordsman R1 - Double Cut | 2-hit physical attack. | swordsman | 1 | 1 | atk | 2-hit physical attack | enemies | {"onPlay":"damage","effectKind":"physical","multiHitCount":2,"multiHitScale":0.8} |
| swordsman_rank2 | Swordsman R2 - Triple Blade | 3-hit physical attack. | swordsman | 2 | 3 | atk | 3-hit physical attack | enemies | {"onPlay":"damage","effectKind":"physical","multiHitCount":3,"multiHitScale":0.8} |
| swordsman_rank3 | Swordsman R3 - Quad Slash | 4-hit physical attack at 0.8x ATK. Includes 4-chain: 4-hit physical attack at 1.0x ATK. | swordsman | 3 | 3 | atk | 4-hit physical (+4-chain 1.0x) | enemies | {"onPlay":"damage","effectKind":"physical","multiHitCount":4,"multiHitScale":0.8,"tier4Mode":"augmentBase","tier4":{"multiHitCount":4,"multiHitScale":1.0,"uiNotes":"4-chain only"}} |
| mage_rank1 | Mage R1 - Arc | Cast Arc. | mage | 1 | 1 | arcane | Cast Arc | enemy1 | {"onPlay":"damage","effectKind":"spell","spellId":"Arc"} |
| mage_rank2 | Mage R2 - Lance | Cast Lance. | mage | 2 | 2 | arcane | Cast Lance | enemy1 | {"onPlay":"damage","effectKind":"spell","spellId":"Lance"} |
| mage_rank3 | Mage R3 - Ray | Cast Ray. Includes 4-chain: grant self SPD+1 for 3 turns. | mage | 3 | 3 | arcane | Cast Ray + self SPD | enemy1 | {"onPlay":"damage","effectKind":"spell","spellId":"Ray","tier4":{"onPlay":"stage","effectKind":"modify_stage","scope":"self","stageMods":[{"stat":"spd","delta":1}],"durationTurns":3,"uiTarget":"self","uiNotes":"4-chain only"}} |
| knight_rank1 | Knight R1 - Guard Order | Grant DEF+1 to all allies for 1 turn. | knight | 1 | 1 | def | All allies DEF+1 (1T) | allies | {"onPlay":"stage","effectKind":"modify_stage","scope":"allies","stageMods":[{"stat":"def","delta":1}],"durationTurns":1} |
| knight_rank2 | Knight R2 - Fortress Order | Grant DEF+2 to all allies for 1 turn. | knight | 2 | 2 | def | All allies DEF+2 (1T) | allies | {"onPlay":"stage","effectKind":"modify_stage","scope":"allies","stageMods":[{"stat":"def","delta":2}],"durationTurns":1} |
| knight_rank3 | Knight R3 - Iron Order | Grant DEF+3 to all allies for 1 turn. Includes 4-chain: all allies ignore damage until their next act. | knight | 3 | 3 | def | All allies DEF+3 (+4-chain nullify) | allies | {"onPlay":"stage","effectKind":"modify_stage","scope":"allies","stageMods":[{"stat":"def","delta":3}],"durationTurns":1,"tier4Mode":"augmentBase","tier4":{"runtimeSpecial":"knightDamageNullifyAllies","scope":"allies","uiTarget":"allies","uiNotes":"4-chain only"}} |
| priest_rank1 | Priest R1 - Cure | Restore 15 HP to self. | priest | 1 | 1 | heal | Self Heal 15 HP | self | {"runtimeSpecial":"priestHeal","healFlat":15} |
| priest_rank2 | Priest R2 - Restore | Restore 40 HP to self. | priest | 2 | 2 | heal | Self Heal 40 HP | self | {"runtimeSpecial":"priestHeal","healFlat":40} |
| priest_rank3 | Priest R3 - Renewal | Restore 80 HP to self. Includes 4-chain: fully heal all living allies. | priest | 3 | 3 | heal | Self Heal 80 HP + full party heal | self | {"runtimeSpecial":"priestHeal","healFlat":80,"tier4":{"runtimeSpecial":"priestFullHealAllies","scope":"allies","uiTarget":"allies","uiNotes":"4-chain only"}} |
| sage_rank1 | Sage R1 - Balance | Cast Cure or Ripple depending on party HP. | sage | 1 | 2 | arcane | Adaptive Cure / Ripple | allies | {"runtimeSpecial":"sageAdaptiveRank1"} |
| sage_rank2 | Sage R2 - Judgement | Cast Restore or Wave depending on party HP. | sage | 2 | 3 | heal | Adaptive Restore / Wave | allies | {"runtimeSpecial":"sageAdaptiveRank2"} |
| sage_rank3 | Sage R3 - Providence | Cast Mending Light or Gale depending on party HP. Includes 4-chain: cast Renewal or Tempest. | sage | 3 | 4 | arcane | Adaptive Mending Light / Gale (+4-chain strong) | allies | {"runtimeSpecial":"sageAdaptiveRank3","tier4Mode":"augmentBase","tier4":{"runtimeSpecial":"sageAdaptiveTier4","uiTarget":"allies","uiNotes":"4-chain only"}} |
| medic_rank1 | Medic R1 - First Aid | Cleanse Poison from all allies. | medic | 1 | 1 | heal | All allies cleanse Poison | allies | {"onPlay":"cleanse","effectKind":"ailment","scope":"allies","remove":["poison"]} |
| medic_rank2 | Medic R2 - Treatment | Cleanse Poison and Sleep from all allies. | medic | 2 | 2 | heal | All allies cleanse Poison+Sleep | allies | {"onPlay":"cleanse","effectKind":"ailment","scope":"allies","remove":["poison","sleep"]} |
| medic_rank3 | Medic R3 - Rescue Care | Cleanse Poison, Sleep, and Silence from all allies. Includes 4-chain: revive all fallen allies at full HP. | medic | 3 | 3 | heal | Full-party cleanse (+4-chain revive) | allies | {"onPlay":"cleanse","effectKind":"ailment","scope":"allies","remove":["poison","sleep","silence"],"tier4":{"onPlay":"revive","effectKind":"mass","hpRate":1.0,"scope":"allies","uiTarget":"allies","uiNotes":"4-chain only"}} |
| fixer_rank1 | Hunter R1 - Poison Dart | Inflict Poison on a single enemy. | fixer | 1 | 1 | utility | Inflict Poison | enemy1 | {"onPlay":"inflict","effectKind":"ailment","ailments":["poison"],"mode":"randomOne","chance":1.0} |
| fixer_rank2 | Hunter R2 - Toxic Dart | Inflict Poison or Sleep on a single enemy. | fixer | 2 | 2 | utility | Inflict Poison / Sleep | enemy1 | {"onPlay":"inflict","effectKind":"ailment","ailments":["poison","sleep"],"mode":"randomOne","chance":1.0} |
| fixer_rank3 | Hunter R3 - Hex Dart | Inflict Poison, Sleep, or Silence on a single enemy. Includes 4-chain: inflict Poison, Sleep, or Silence on all enemies, rerolled per target. | fixer | 3 | 3 | utility | Random Poison / Sleep / Silence (+4-chain all) | enemy1 | {"onPlay":"inflict","effectKind":"ailment","ailments":["poison","sleep","silence"],"mode":"randomOne","chance":1.0,"tier4Mode":"augmentBase","tier4":{"scope":"enemies","ailments":["poison","sleep","silence"],"mode":"randomOne","chance":1.0,"uiTarget":"enemies","uiNotes":"4-chain only"}} |
| cartographer_rank1 | Cartographer R1 - Terrain Survey | Grant +1 SPD to an ally for 2 turns. | cartographer | 1 | 2 | utility | +1 SPD (2T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"spd","delta":1}],"durationTurns":2} |
| cartographer_rank2 | Cartographer R2 - Terrain Reading | Grant +1 SPD to an ally for 3 turns. | cartographer | 2 | 3 | utility | +1 SPD (3T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"spd","delta":1}],"durationTurns":3} |
| cartographer_rank3 | Cartographer R3 - Terrain Mastery | Grant +1 SPD to an ally for 4 turns. Includes 4-chain: +2 SPD for 4 turns. | cartographer | 3 | 4 | utility | SPD buff + 4-chain boost | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"spd","delta":1}],"durationTurns":4,"tier4":{"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"spd","delta":2}],"durationTurns":4,"uiTarget":"ally1","uiNotes":"4-chain only"}} |
| cook_rank1 | Cooker R1 - Mana Snack | Restore 10 MP to one ally. | cook | 1 | 1 | utility | Single ally MP +10 | ally1 | {"onPlay":"mp","effectKind":"restore","scope":"ally1","mpFlat":10} |
| cook_rank2 | Cooker R2 - Mana Meal | Restore 20 MP to one ally. | cook | 2 | 2 | utility | Single ally MP +20 | ally1 | {"onPlay":"mp","effectKind":"restore","scope":"ally1","mpFlat":20} |
| cook_rank3 | Cooker R3 - Mana Feast | Restore 40 MP to one ally. Includes 4-chain: restore 100 MP to all allies. | cook | 3 | 3 | utility | Single ally MP +40 (+4-chain party) | ally1 | {"onPlay":"mp","effectKind":"restore","scope":"ally1","mpFlat":40,"tier4Mode":"augmentBase","tier4":{"scope":"allies","mpFlat":100,"uiTarget":"allies","uiNotes":"4-chain only"}} |
| merchant_rank1 | Merchant R1 - Spare Change | Increase Gold gained by +10% (battle reward modifier). | merchant | 1 | 1 | utility | Gold +10% | self | {"onPlay":"buff","effectKind":"goldMul","goldMulAdd":0.10} |
| merchant_rank2 | Merchant R2 - Pocket Money | Increase Gold gained by +20% (battle reward modifier). | merchant | 2 | 2 | utility | Gold +20% | self | {"onPlay":"buff","effectKind":"goldMul","goldMulAdd":0.20} |
| merchant_rank3 | Merchant R3 - Found Wallet | Increase Gold gained by +30% (battle reward modifier). Includes 4-chain: +100% Gold gained. | merchant | 3 | 3 | utility | Gold +30% (+4-chain) | self | {"onPlay":"buff","effectKind":"goldMul","goldMulAdd":0.30,"tier4":{"onPlay":"buff","effectKind":"goldMul","goldMulAdd":1.00,"uiTarget":"self","uiNotes":"4-chain only"}} |
| trapper_rank1 | Trapper R1 - Snare Trap | Bind one enemy for 1 turn. | trapper | 1 | 2 | utility | Bind enemy (1T) | enemy1 | {"onPlay":"inflict","runtimeSpecial":"trapperBind","durationTurns":1} |
| trapper_rank2 | Trapper R2 - Crippling Trap | Bind one enemy for 2 turns. | trapper | 2 | 3 | utility | Bind enemy (2T) | enemy1 | {"onPlay":"inflict","runtimeSpecial":"trapperBind","durationTurns":2} |
| trapper_rank3 | Trapper R3 - Lockdown Trap | Bind one enemy for 3 turns. Includes 4-chain: bind all enemies for 3 turns. | trapper | 3 | 4 | utility | Bind enemy (3T) (+4-chain all) | enemy1 | {"onPlay":"inflict","runtimeSpecial":"trapperBind","durationTurns":3,"tier4Mode":"augmentBase","tier4":{"scope":"enemies","durationTurns":3,"uiTarget":"enemies","uiNotes":"4-chain only"}} |
| dancer_rank1 | Dancer R1 - Quick Step | Grant ATK+1 and SPD+1 to one ally for 1 turn. | dancer | 1 | 1 | utility | Ally ATK+1, SPD+1 (1T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"atk","delta":1},{"stat":"spd","delta":1}],"durationTurns":1} |
| dancer_rank2 | Dancer R2 - Battle Step | Grant ATK+1 and SPD+1 to one ally for 2 turns. | dancer | 2 | 3 | utility | Ally ATK+1, SPD+1 (2T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"atk","delta":1},{"stat":"spd","delta":1}],"durationTurns":2} |
| dancer_rank3 | Dancer R3 - Lead Dance | Grant ATK+1 and SPD+1 to one ally for 3 turns. Includes 4-chain: grant the same package to all allies for 3 turns. | dancer | 3 | 4 | utility | Ally ATK+1, SPD+1 (+4-chain all) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"atk","delta":1},{"stat":"spd","delta":1}],"durationTurns":3,"tier4Mode":"augmentBase","tier4":{"scope":"allies","stageMods":[{"stat":"atk","delta":1},{"stat":"spd","delta":1}],"durationTurns":3,"uiTarget":"allies","uiNotes":"4-chain only"}} |
| bard_rank1 | Bard R1 - Guard Ballad | Grant DEF+1 and SPD+1 to one ally for 1 turn. | bard | 1 | 1 | def | Ally DEF+1, SPD+1 (1T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"def","delta":1},{"stat":"spd","delta":1}],"durationTurns":1} |
| bard_rank2 | Bard R2 - Rally Verse | Grant DEF+1 and SPD+1 to one ally for 2 turns. | bard | 2 | 2 | def | Ally DEF+1, SPD+1 (2T) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"def","delta":1},{"stat":"spd","delta":1}],"durationTurns":2} |
| bard_rank3 | Bard R3 - Heroic Anthem | Grant DEF+1 and SPD+1 to one ally for 3 turns. Includes 4-chain: grant the same package to all allies for 3 turns. | bard | 3 | 3 | def | Ally DEF+1, SPD+1 (+4-chain all) | ally1 | {"onPlay":"stage","effectKind":"modify_stage","scope":"ally1","stageMods":[{"stat":"def","delta":1},{"stat":"spd","delta":1}],"durationTurns":3,"tier4Mode":"augmentBase","tier4":{"scope":"allies","stageMods":[{"stat":"def","delta":1},{"stat":"spd","delta":1}],"durationTurns":3,"uiTarget":"allies","uiNotes":"4-chain only"}} |

## 4. Enemies
| id | name | traits | baseHp | baseMp | atk | def | spd | appearsWave | loadoutRule | notes |
|---|---|---|---:|---:|---:|---:|---:|---|---|---|
| raider_slug | Raider Slug | normal | 92 | 24 | 13 | 5 | 1.00 | 1+ | Wave<7: ailment/cleanseなし。Wave>=7で割当候補 | 通常枠 |
| thorn_wolf | Thorn Wolf | normal | 84 | 26 | 15 | 4 | 1.25 | 1+ | Wave<7: ailment/cleanseなし。Wave>=7で割当候補 | 通常枠 |
| boss_w10 | W10 Boss | boss | 180* | 0 | 32 | 6 | 0.75 | 10 | Boss専用5-step行動 | `*`実戦闘はWave予算配分でHP再計算 |
| add_w10_def | W10 Add Def | add | 80* | 0 | 18 | 4 | 0.80 | 10 | 前半攻撃、後半DEF stage-1付与 | `*`実戦闘はWave予算配分でHP再計算 |
| add_w10_atk | W10 Add Atk | add | 80* | 0 | 18 | 4 | 0.80 | 10 | 前半攻撃、後半ATK stage-1付与 | `*`実戦闘はWave予算配分でHP再計算 |

## 5. Upgrades
| id | name | category | cost | effectSummary | cap/stack | unlock | notes |
|---|---|---|---:|---|---|---|---|
| shop_reroll | Shop Reroll | shop_action | `5*2^n` | Shopオファー全再生成 | camp内nに依存 | Camp Shop | leader/passiveとreroll-cost-upgradeの補正あり |
| shop_cap_upgrade | CAP Upgrade | shop_upgrade | 40/80/120 | carriage CAP +1 | Lv3 max | Camp Shop | 現在有効 (`SHOP_CAP_UPGRADE_REWARD_ENABLED=true`) |
| shop_slot_upgrade | Slot Upgrade | shop_upgrade | 60/120 | Shop offer枠 +1 | Lv2 max | Camp Shop | 個別フラグで有効 |
| shop_reroll_cost_upgrade | Reroll Cost Upgrade | shop_upgrade | 40/160/320 | rerollコスト-1（flat） | Lv3 max | Camp Shop | 現在無効 (`SHOP_UPGRADE_REWARD_ENABLED=false`) |
| shop_heal_upgrade | Heal Upgrade | shop_upgrade | 20/40/60 | サブバトル間HP回復率 +1% | Lv3 max | Camp Shop | 個別フラグで有効 |
| shop_free_first_reroll_upgrade | Free First Reroll Upgrade | shop_upgrade | 40 | campごと初回Reroll無料 | Lv1 max | Camp Shop | 個別フラグで有効 |

## 6. LeaderとPerk
- Wayfinder
  - expeditionStartFoodAdd = +3
  - expeditionMapClearFoodAdd = +3
  - fantasy = scout / explorer / pathfinder
  - GM & Cards
    - Tobo Scout
    - Warrior R1
    - Priest R1

- Quartermaster
  - capBonus = +2
  - damageTakenMul = 0.95（= 被ダメ -5% の乗算）
  - GM & Cards
    - Mogu Tank
    - Knight R1
    - Priest R1

- Coin-Savant
  - goldGainMul = 1.05（※獲得Goldに乗算）
  - interBattleHealMpFlat = 3（サブバトル間MP回復 bonus +3）
  - GM & Cards
    - Runo Caster
    - Mage R1
    - Priest R1

## 7. 変更ログ
- 詳細ログは `IMPLEMENTATION_LOG.md` を参照（本ファイルは定義値の最新状態のみ保持）。
