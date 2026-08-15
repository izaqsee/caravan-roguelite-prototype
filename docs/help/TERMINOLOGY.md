# TERMINOLOGY.md

このファイルは、player-facing UI / Help / i18n に使う用語辞書の正本です。

- 適用対象:
  - `docs/help/help_ForPlayer.md`
  - `src/i18n/ja.ts`
  - `src/i18n/en.ts`
  - player-facing UI の表示文言
- gameplay semantics の正本順位は変えません。
  - `docs/IMPLEMENTATION_NOTES.md > docs/SPEC.md > docs/PLAN.md`
- `docs/SYSTEM_GLOSSARY.md` は system / developer glossary として残します。
- このファイルは in-game glossary feature や tooltip 連携そのものの仕様ではなく、copy wording の基準です。

## Rules

- player-facing copy では、下表の `playerFacingJa` / `playerFacingEn` を優先します。
- developer term と player-facing term は意図的に分けてよいです。
- 内部 field 名、型名、略語は、ここで明示的に許可したものを除き player-facing copy に出しません。
- 固有名詞として自然な語は無理に訳しません。
  - `Camp`
  - `Leader`
  - `Boss`
- 省スペース UI では短い補助ラベルを使ってよいですが、説明文や Help では略語だけに依存しません。

## GM関係

### Canonical Terms

| conceptId | developerTerm | playerFacingJa | playerFacingEn | notes | forbiddenVariants |
| --- | --- | --- | --- | --- | --- |
| gm | `GM`, `GMUnit`, `gmId` | コンパニオン | Companion | player-side の加入ユニット全般 | `GM`, `GM unit` |
| gm_type | `type`, `GMType` | タイプ | Type | `physical/mystic/support/trick` の系統 | `type`, `GMType` |
| gm_style | `style`, `GMStyle` | スタイル | Style | `tank/striker/healer` などの役割 | `style`, `GMStyle`, `type/style` |

### UI Baseline

このセクションはcurrent ja UI に残っている英語ラベルの baseline 一覧です。

- scope:
  - `src/i18n/ja.ts`
  - hardcoded player-facing labels in `src/app/**`, `src/components/**`
- purpose:
  - 次の i18n / copy sync で置換・判断する対象を漏れなく追う。
  - `docs/help/TERMINOLOGY.md` を補助する inventory として使う。
- note:
  - `playerFacingJa` は暫定でよい。
  - `playerFacingEn` はここを基準に正規化してよい。
  - interpolation 用の raw field 名や placeholder (`amount`, `count`, `sourceId` など) は含めない。

### Combat And Stat Labels

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `HP` | HP | HP | 略語のまま許容してよい |
| `MP` | MP | MP | 略語のまま許容してよい |
| `CT` | 行動ゲージ | CT | ja UI では説明語へ寄せたい |
| `Ailment` | 状態異常 | Ailment | battle label |
| `Status` | 状態 | Status | generic status label |
| `Current Action` | 現在の行動 | Current Action | battle footer label |
| `Battle Stats` | 戦闘統計 | Battle Stats | clear overlay label |
| `MVP` | MVP | MVP | conventional label として残してよい |
| `HP Remaining` | 残りHP | HP Remaining | result / clear stat label |
| `ENEMY` | 敵 | Enemy | battlefield panel label |
| `ENEMY TARGET` | ターゲット | Enemy Target | battlefield panel label |
| `ALIVE` | 生存 | Alive | gm state label |
| `DEAD` | 戦闘不能 | Dead | gm state label |
| `BOSS` | ボス | Boss | battle badge |
| `CLEAR` | クリア | Clear | battle badge |

### Type, Role, And GM Names Currently Exposed

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `physical` | フィジカル | Physical | type value |
| `mystic` | ミスティック | Mystic | type value |
| `support` | サポート | Support | type value |
| `trick` | トリック | Trick | type value |
| `tank` | タンク | Tank | style value |
| `striker` | ストライカー | Striker | style value |
| `caster` | キャスター | Caster | style value |
| `healer` | ヒーラー | Healer | style value |
| `buffer` | バッファー | Buffer | style value |
| `debuffer` | デバッファー | Debuffer | style value |
| `scout` | スカウト | Scout | style value |
| `utility` | ユーティリティ | Utility | result/help wording |
| `Mogu Tank` | モグ・タンク | Mogu Tank | GM name currently exposed |
| `Runo Caster` | ルノ・キャスター | Runo Caster | GM name currently exposed |
| `Tobo Scout` | トボ・スカウト | Tobo Scout | GM name currently exposed |
| `Garo Striker` | ガロ・ストライカー | Garo Striker | GM name currently exposed |
| `Vexa Striker` | ヴェクサ・ストライカー | Vexa Striker | GM name currently exposed |
| `Luma Healer` | ルマ・ヒーラー | Luma Healer | GM name currently exposed |
| `Pico Healer` | ピコ・ヒーラー | Pico Healer | GM name currently exposed |
| `Bibi Buffer` | ビビ・バッファー | Bibi Buffer | GM name currently exposed |
| `Toma Tank` | トマ・タンク | Toma Tank | GM name currently exposed |
| `Noro Debuffer` | ノロ・デバッファー | Noro Debuffer | GM name currently exposed |
| `Koro Scout` | コロ・スカウト | Koro Scout | GM name currently exposed |
| `Miri Caster` | ミリ・キャスター | Miri Caster | GM name currently exposed |

## カード関係

### Canonical Terms

| conceptId | developerTerm | playerFacingJa | playerFacingEn | notes | forbiddenVariants |
| --- | --- | --- | --- | --- | --- |
| spell | `spell`, `spellId` | スペル | Spell | player-facing の魔法行動 | `spellId`, `spell tag` |
| traits | `traits` | 特徴 | Traits | visible な特徴まとめ | raw `traits` |
| weight | `weight`, `gmWeight`, `cardWeight` | コスト | Cost | 文脈に応じて仲間コスト / カードコストと補う | `weight`, `GM weight`, `card weight` |
| carriage | `carriage`, `carriageIndex` | 馬車 | Carriage | 仲間ごとのカード列 / 馬車文脈 | `carriageIndex` |
| loadout | `loadout`, `final loadout` | 編成 | Loadout | Result では `最終編成` / `Final Loadout` を推奨 | raw `loadout` in ja copy |
| target | `target`, `targetId` | 対象 | Target | spell / card / action の対象 | `targetId` |
| chain | `chain`, `chainGroup` | 連携 | Chain | 同系統カード連続配置のボーナス | `chainGroup`, `same-id chain` |
| free_card | `Free C`, `freeC`, `freeCard` | 無料カード | Free Card | Camp の無料 offer | `Free C`, `freeC` |
| job_card | `job`, `job card` | 職業カード | Job Card | `warrior` などのカード系統 | raw `job` |
| rank | `rank` | ランク | Rank | `R1` から `R3` の段階 | raw `rank` in ja copy |

### Build And Camp Labels

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `CAP` | 搭載上限 | Capacity | compact UI では `CAP` 併記可 |
| `Weight` | 重量 | Cost | raw `Weight:` 表示の置換対象 |
| `Spell` | スペル | Spell | `Spell:` / `Spells:` を含む |
| `Traits` | 特徴 | Traits | `Traits:` を含む |
| `Free C` | 無料カード | Free Card | current short label の置換対象 |
| `Shop` | ショップ | Shop | shop title / compound labels |
| `Shop Slot` | ショップ枠 | Shop Slot | upgrade label |
| `Carriage` | 馬車 | Carriage | canonical term と同じ |
| `Loadout` | 編成 | Loadout | final loadout 文脈 |
| `Target` | 対象 | Target | generic target label |
| `role` | ロール | Role | tooltip / compact metadata |
| `rank` | ランク | Rank | card tooltip / compact metadata |
| `grade` | 等級 | Grade | companion quality surface |
| `level` | レベル | Level | tooltip / compact metadata |
| `effect` | 効果 | Effect | tooltip / compact metadata |
| `price` | 価格 | Price | tooltip / compact metadata |

### Spell And Job Names Currently Exposed

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `Aegis` | イージス | Aegis | spell name currently exposed |
| `Bolt` | ボルト | Bolt | spell name currently exposed |
| `Slumber` | スランバー | Slumber | spell name currently exposed |
| `Blast` | ブラスト | Blast | spell name currently exposed |
| `Burst` | バースト | Burst | spell name currently exposed |
| `Nova` | ノヴァ | Nova | spell name currently exposed |
| `Storm` | ストーム | Storm | spell name currently exposed |
| `Mend` | メンド | Mend | spell name currently exposed |
| `Wave Lite` | ウェーブ(弱) | Wave Lite | spell name currently exposed |
| `Heal` | ヒール | Heal | spell name currently exposed |
| `Storm Lite` | ストーム(弱) | Storm Lite | spell name currently exposed |
| `All Heal` | オールヒール | All Heal | spell name currently exposed |
| `All Heal Lite` | オールヒール(弱) | All Heal Lite | spell name currently exposed |
| `Venom` | ヴェノム | Venom | spell name currently exposed |
| `Silence Hex` | サイレンスヘックス | Silence Hex | spell name currently exposed |
| `Cleanse` | クレンズ | Cleanse | spell name currently exposed |
| `Haste` | ヘイスト | Haste | spell name currently exposed |
| `Slow` | スロウ | Slow | spell name currently exposed |
| `Might` | マイト | Might | spell name currently exposed |
| `Weaken` | ウィークン | Weaken | spell name currently exposed |
| `Ward` | ウォード | Ward | spell name currently exposed |
| `Sanctuary` | サンクチュアリ | Sanctuary | spell name currently exposed |
| `Knight` | 騎士 | Knight | card/job name currently exposed |
| `Warrior` | 戦士 | Warrior | card/job name currently exposed |
| `Mage` | 魔術師 | Mage | card/job name currently exposed |
| `Sage` | 賢者 | Sage | card/job name currently exposed |
| `Swordsman` | 剣士 | Swordsman | card/job name currently exposed |
| `Priest` | 僧侶 | Priest | card/job name currently exposed |
| `Medic` | 医術士 | Medic | card/job name currently exposed |
| `Hunter` | 狩人 | Hunter | card/job name currently exposed |
| `Cartographer` | 地図士 | Cartographer | card/job name currently exposed |
| `Cooker` | 料理人 | Cooker | card/job name currently exposed |
| `Merchant` | 商人 | Merchant | card/job name currently exposed |
| `Trapper` | 罠士 | Trapper | card/job name currently exposed |
| `Dancer` | 踊り子 | Dancer | card/job name currently exposed |
| `Bard` | 吟遊詩人 | Bard | card/job name currently exposed |

## システム関係

### Canonical Terms

| conceptId | developerTerm | playerFacingJa | playerFacingEn | notes | forbiddenVariants |
| --- | --- | --- | --- | --- | --- |
| wave | `Wave` | ウェーブ | Wave | 複数の小戦闘を含む進行単位 | raw lowercase `wave` |
| sub_battle | `sub-battle`, `subBattle` | サブバトル | Skirmish | 1 ウェーブ内の個別戦闘 | `Sub-battle`, `subBattle` |
| camp | `Camp` | キャンプ | Camp | 固有名詞として維持 |  |
| leader | `Leader` | リーダー | Leader | 固有名詞として維持 |  |
| boss | `Boss` | ボス | Boss | 固有名詞として維持 |  |
| cap | `CAP`, `weightCap` | 搭載上限 | Capacity | compact UI でのみ `CAP` を補助ラベルとして残してよい | `weightCap`, raw `CAP` only copy |
| reroll | `reroll` | リロール | Reroll | Shop の offer 引き直し | raw lowercase `reroll` in ja copy |

### Common Labels

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `Caravan Roguelite` | キャラバン・ローグライト | Caravan Roguelite | title / brand |
| `Help` | ヘルプ | Help | route / CTA |
| `OK` | OK | OK | 許容してよい conventional label |
| `Close` | 閉じる | Close | close button |
| `English` | 英語 | English | locale label |
| `Gold` | ゴールド | Gold | common currency label |
| `Wave` | ウェーブ | Wave | canonical term と同じ |
| `Camp` | キャンプ | Camp | canonical term と同じ |
| `Run` | ラン | Run | player-facing route label |
| `Result` | リザルト | Result | result screen label |
| `Leader` | リーダー | Leader | canonical term と同じ |
| `Perk` | パーク | Perk | leader perk label |
| `Mode A: 10wave` | モードA: 10ウェーブ | Mode A: 10 Wave | start mode label |
| `Mode B: endless` | モードB: エンドレス | Mode B: Endless | start mode label |
| `Step 1` | Step 1 | Step 1 | start flow step; ja copy は後続で自然文へ寄せてよい |
| `Step 2` | Step 2 | Step 2 | start flow step; ja copy は後続で自然文へ寄せてよい |
| `NEXT` | 次 | NEXT | queue / navigation emphasis |
| `ON` | オン | On | toggle label |
| `OFF` | オフ | Off | toggle label |
| `Sub-battle` | サブバトル | Skirmish | appendix では現行露出語を記録。canonical term は `Skirmish` |
| `Chain` | 連携 | Chain | canonical term と同じ |
| `Reroll` | リロール | Reroll | shop reroll label |
| `Wayfinder` | ウェイファインダー | Wayfinder | leader name currently exposed |
| `Quartermaster` | クォーターマスター | Quartermaster | leader name currently exposed |
| `Coin-Savant` | コイン・サーヴァント | Coin-Savant | leader name currently exposed |

### Result And Summary Labels Currently Exposed

| observedEnglish | playerFacingJa (tentative) | playerFacingEn | notes |
| --- | --- | --- | --- |
| `Run Result` | ラン結果 | Run Result | result page title |
| `Run Cleared` | ランクリア | Run Cleared | result outcome label |
| `Defeated` | 敗北 | Defeated | result outcome label |
| `Combat Summary` | 戦闘サマリー | Combat Summary | result main section |
| `Economy` | エコノミー | Economy | result section title |
| `Wave Breakdown` | ウェーブ内訳 | Wave Breakdown | result section title |
| `Final GMs` | 最終コンパニオン | Final Companions | result section title |
| `Final Loadout` | 最終編成 | Final Loadout | result section title |
| `Reached Wave` | 到達ウェーブ | Reached Wave | overview stat |
| `Ending Gold` | 終了時ゴールド | Ending Gold | overview / economy stat |
| `Total Gold Spent` | 総消費ゴールド | Total Gold Spent | economy stat |
| `Total Sub-battles` | 総サブバトル数 | Total Skirmishes | overview stat |
| `Avg Turns / Sub-battle` | 平均ターン数 / サブバトル | Avg Turns / Skirmish | overview stat |
| `Total Healing` | 総回復量 | Total Healing | overview / combat stat |
| `CAP Fulfilled Wave` | 搭載上限到達ウェーブ | Capacity Fulfilled Wave | economy stat |
| `Joined Wave` | 参加ウェーブ | Joined Wave | GM summary stat |
| `Participated Sub-battles` | 参加サブバトル数 | Participated Skirmishes | GM summary stat |
| `Survived Sub-battles` | 生存サブバトル数 | Survived Skirmishes | GM summary stat |
| `Survival Rate` | 生存率 | Survival Rate | GM summary stat |
| `KO Count` | 戦闘不能回数 | KO Count | GM summary stat |
| `Damage Dealt` | 与ダメージ | Damage Dealt | GM / combat stat |
| `Damage Taken` | 被ダメージ | Damage Taken | GM / combat stat |
| `Avg Damage / Participated Battle` | 平均与ダメージ / 参加戦 | Avg Damage / Participated Battle | GM summary stat |
| `Avg Damage Taken / Participated Battle` | 平均被ダメージ / 参加戦 | Avg Damage Taken / Participated Battle | GM summary stat |
| `Team Damage Share While Active` | 参加中チーム与ダメージシェア | Team Damage Share While Active | GM summary stat |
| `Ailments Blocked by Ward` | Ward防止回数 | Ailments Blocked by Ward | GM summary stat |
| `Cleanse Successes` | 状態解除成功回数 | Cleanse Successes | GM summary stat |
| `Self Cleanses` | 自己状態解除回数 | Self Cleanses | GM summary stat |
| `Ally Cleanses` | 味方状態解除回数 | Ally Cleanses | GM summary stat |
| `Self Healing` | 自己回復量 | Self Healing | GM summary stat |
| `Ally Healing` | 味方回復量 | Ally Healing | GM summary stat |
| `Spell Healing` | スペル回復量 | Spell Healing | GM summary stat |
| `Card Healing` | カード回復量 | Card Healing | GM summary stat |
| `Heal Targets` | 回復対象 | Heal Targets | GM summary stat |
| `Heal Target Counts` | 回復対象回数 | Heal Target Counts | GM summary stat |
| `Might Targets` | マイト対象 | Might Targets | GM summary stat |
| `Aegis Targets` | イージス対象 | Aegis Targets | GM summary stat |
| `Spell Usage` | スペル使用回数 | Spell Usage | GM summary stat |
| `Ailments Inflicted` | 与えた状態異常 | Ailments Inflicted | combat stat |
| `Ailments Suffered` | 受けた状態異常 | Ailments Suffered | combat stat |
| `Stage Buffs Applied` | 付与したステージ強化 | Stage Buffs Applied | combat stat |
| `Stage Debuffs Applied` | 与えたステージ弱体 | Stage Debuffs Applied | combat stat |
| `Cards Bought` | 購入カード数 | Cards Bought | economy stat |
| `Rerolls` | リロール回数 | Rerolls | economy stat |
| `Capture` | 勧誘 | Capture | economy stat |
| `Upgrades` | 強化 | Upgrades | economy stat |
| `Gold Spent` | 消費ゴールド | Gold Spent | economy stat |
| `Purchases` | 購入回数 | Purchases | economy stat |
| `Attempts` | 試行回数 | Attempts | economy stat |
| `Successes` | 成功回数 | Successes | economy stat |
| `Completion Wave` | 完了ウェーブ | Completion Wave | economy stat |
| `Current Lv` | 現在Lv | Current Lv | economy stat |
| `Sub-battles` | サブバトル | Skirmishes | wave breakdown label |
| `Avg Damage Dealt` | 平均与ダメージ | Avg Damage Dealt | wave breakdown label |
| `Avg Damage Taken` | 平均被ダメージ | Avg Damage Taken | wave breakdown label |
| `Back to Start` | スタートへ戻る | Back to Start | result CTA |
| `Show details` | 詳細を表示 | Show Details | result CTA |

## Forbidden Raw Developer Terms

以下は、辞書で明示許可しない限り player-facing copy に出しません。

- `ptr`
- `type/style`
- `effectKind`
- `spell tag`
- `chainGroup`
- `slotPointer`
- `gmId`
- `targetId`
- `weightCap`

## Sync Priority

1. `docs/help/help_ForPlayer.md`
2. `src/i18n/ja.ts`
3. `src/i18n/en.ts`
4. 必要なら `docs/help/help_ForDeveloper.md`
