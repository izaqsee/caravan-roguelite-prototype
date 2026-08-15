# SYSTEM_GLOSSARY.md（システム用語・正規表記）

この用語集は `docs/SPEC.md` を正本として、システム用語の定義と表記を固定するための辞書です。  
用語は「短い定義 + 補足 + 参照（See also）」で整理し、`SPEC.md` の内容を要約して記載します。

## Run
1回の挑戦単位。Startから始まり、Wave進行とCampを繰り返してResultに至る。
- A/BどちらのRunでも、Wave1開始前に初手Campを挟む。
- 初手Campに合わせて初期Goldが配布される。
See also: [Run Mode](./SYSTEM_GLOSSARY.md#run-mode), [Camp](./SYSTEM_GLOSSARY.md#camp), [Result](./SYSTEM_GLOSSARY.md#result)

## Run Mode
Runの進行ルールセット。
- `Mode A (10wave)` と `Mode B (Endless)` の2種類がある。
- モード選択後に初期GMとLeader（初期カードセット）を選んでRun開始する。
See also: [Mode A (10wave)](./SYSTEM_GLOSSARY.md#mode-a-10wave), [Mode B (Endless)](./SYSTEM_GLOSSARY.md#mode-b-endless), [Wave](./SYSTEM_GLOSSARY.md#wave)

## Mode A (10wave)
Wave10クリアで終了する入門モード。
- Wave内サブバトル数は `1-3:2戦 / 4-9:3戦 / 10:1戦`。
See also: [Run Mode](./SYSTEM_GLOSSARY.md#run-mode), [Sub-battle](./SYSTEM_GLOSSARY.md#sub-battle)

## Mode B (Endless)
Waveが無限進行する本編モード。
- Wave内サブバトル構成はMode Aに準ずる（10Wave周期）。
- `5,15,25,...` はElite戦、`10,20,30,...` はBoss戦。
- Eliteは該当Waveの最終サブバトルで付与される扱い。
See also: [Run Mode](./SYSTEM_GLOSSARY.md#run-mode), [Elite](./SYSTEM_GLOSSARY.md#elite), [Boss](./SYSTEM_GLOSSARY.md#boss)

## Wave
難易度・敵構成・報酬条件が更新される進行段階。
- Waveは複数のSub-battleで構成される。
- 最終Sub-battle勝利後、Campへ遷移する。
See also: [Sub-battle](./SYSTEM_GLOSSARY.md#sub-battle), [Camp](./SYSTEM_GLOSSARY.md#camp)

## Sub-battle
1 Wave内の個別戦闘。
- サブバトル間回復はHPのみ（生存GM対象）。
- Waveをまたぐ回復はHP+MPの全回復。
See also: [Wave](./SYSTEM_GLOSSARY.md#wave), [Camp](./SYSTEM_GLOSSARY.md#camp)

## Elite
Mode Bで5Waveごとに挿入される高難度戦闘種別。
- 例: Wave5, 15, 25, ...
See also: [Mode B (Endless)](./SYSTEM_GLOSSARY.md#mode-b-endless), [Boss](./SYSTEM_GLOSSARY.md#boss)

## Boss
高難度戦闘種別。
- Mode AではWave10、Mode Bでは10Waveごと（10,20,30,...）に発生。
See also: [Mode A (10wave)](./SYSTEM_GLOSSARY.md#mode-a-10wave), [Mode B (Endless)](./SYSTEM_GLOSSARY.md#mode-b-endless)

## Camp
戦闘外フェーズ。編成・購入・捕獲・整理を行う。
- A/B共通でWave1開始前に初手Campへ入る。
- 初期Gold配布は初手Camp前提で適用される。
See also: [Run](./SYSTEM_GLOSSARY.md#run), [Wave](./SYSTEM_GLOSSARY.md#wave), [Deck / Caravan Deck](./SYSTEM_GLOSSARY.md#deck--caravan-deck)

## Result
Run終了時の結果表示フェーズ。
- Mode AはWave10クリアで到達し、Mode Bは継続可能。
See also: [Run Mode](./SYSTEM_GLOSSARY.md#run-mode), [Wave](./SYSTEM_GLOSSARY.md#wave)

## Deck / Caravan Deck（馬車デッキ）
GMごとに持つカード運用領域（馬車）。
- カードスロット4 + waitスロット1で循環する。
- 各馬車はCAP制約の対象。
See also: [GM](./SYSTEM_GLOSSARY.md#gm), [CAP](./SYSTEM_GLOSSARY.md#cap), [weight](./SYSTEM_GLOSSARY.md#weight)

## Unequipped（未装備カード）
インベントリ内で馬車スロットに装備されていないカード。
- 次Waveへ進むには未装備カードを0にする必要がある。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck), [D&D（ドラッグ＆ドロップ）](./SYSTEM_GLOSSARY.md#ddドラッグドロップ)

## D&D（ドラッグ＆ドロップ）
Camp編成UIでカードを移動/装備/解除/破棄する操作方式。
- 入力方式の1つであり、最終判定はengineの編成ルールに従う。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck), [CAP](./SYSTEM_GLOSSARY.md#cap)

## CAP
馬車デッキごとの総weight上限。
- 判定は `GM weight + 装備カードweight合計 <= CAP`。
- CAP超過になる操作は無効化される。
See also: [weight](./SYSTEM_GLOSSARY.md#weight), [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck)

## weight
編成コストの重さ指標。
- カードweight: 各カードのコスト。
- GM weight: 各GMの常時コスト。CAP計算に含む。
See also: [CAP](./SYSTEM_GLOSSARY.md#cap), [GM](./SYSTEM_GLOSSARY.md#gm)

## GM
プレイヤー側戦闘ユニット。
- 各GMは `type` と `style` を1つずつ持つ。
- 最大3体まで参加する。
See also: [GMType](./SYSTEM_GLOSSARY.md#gmtype), [GMStyle](./SYSTEM_GLOSSARY.md#gmstyle), [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck)

## GMType
GMの主特性タグ（1つだけ保持）。
- `physical`
- `mystic`
- `support`
- `trick`
See also: [GM](./SYSTEM_GLOSSARY.md#gm), [GMStyle](./SYSTEM_GLOSSARY.md#gmstyle)

## GMStyle
GMの副特性タグ（1つだけ保持）。
- `tank`
- `striker`
- `caster`
- `healer`
- `buffer`
- `debuffer`
- `scout`
See also: [GM](./SYSTEM_GLOSSARY.md#gm), [weight](./SYSTEM_GLOSSARY.md#weight)

## SPD
行動速度ステータス。CT増加速度に直接影響する。
- 実効値はSPD CAPで上限適用される。
- 強力な統計値であり、将来の追加制約は調整論点として残る。
See also: [GMType](./SYSTEM_GLOSSARY.md#gmtype), [Wave](./SYSTEM_GLOSSARY.md#wave)

## Ailment
状態異常の総称。
- 種類: `poison / sleep / silence`
- Battle UIでは「バッジ + 残ターン数」で表示する。
- 色メモ: poison=紫、sleep=薄水色、silence=灰色（文字は白）。
See also: [poison](./SYSTEM_GLOSSARY.md#poison), [sleep](./SYSTEM_GLOSSARY.md#sleep), [silence](./SYSTEM_GLOSSARY.md#silence)

## poison
Ailmentの一種。手番開始で毒ダメージを与える。
See also: [Ailment](./SYSTEM_GLOSSARY.md#ailment)

## sleep
Ailmentの一種。残ターン中は行動をスキップさせる。
See also: [Ailment](./SYSTEM_GLOSSARY.md#ailment)

## silence
Ailmentの一種。魔術行動を封じる。
See also: [Ailment](./SYSTEM_GLOSSARY.md#ailment)

## Leader
Run開始時に選択する開始特性セット。
- 初期条件（初期GM + 初期職業カードセット）と紐づく。
- 各Leaderは2つのPerkを持つ。
- 現行3種:
  - Wayfinder — Start Gold +10 / Inter-battle HP recovery rate +1%
  - Quartermaster — CAP +1 / Damage taken -3%
  - Coin-Savant — Gold gain +5% / Inter-battle MP recovery +3
See also: [Perk](./SYSTEM_GLOSSARY.md#perk), [Run](./SYSTEM_GLOSSARY.md#run), [Camp](./SYSTEM_GLOSSARY.md#camp)

## Perk
Run中に継続適用される効果単位（旧passiveの総称）。
- 現行はLeaderがPerkを内包する。
See also: [Leader](./SYSTEM_GLOSSARY.md#leader)

## job
カードの職タグ。連携判定で同職判定に使用する。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck), [rank](./SYSTEM_GLOSSARY.md#rank)

## rank
カード段階（R1/R2/R3）。連携tier計算に使う。
See also: [job](./SYSTEM_GLOSSARY.md#job)

## tier
連携段階（tier1-4）の内部表現。
See also: [rank](./SYSTEM_GLOSSARY.md#rank), [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck)

## 馬車
GM1体に紐づくデッキ容器（カード4 + wait1）。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck), [GM](./SYSTEM_GLOSSARY.md#gm)

## デッキ先頭
馬車デッキの現在処理位置（slot pointer）。GM行動ごとに1つ進む。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck), [Sub-battle](./SYSTEM_GLOSSARY.md#sub-battle)

## wait スロット
馬車デッキ5枠目の固定スロット。到達時はカード発動しない。
See also: [Deck / Caravan Deck（馬車デッキ）](./SYSTEM_GLOSSARY.md#deck--caravan-deck)

## chainGroup
rank違いカードを同系列として扱う識別単位。tier4判定で使用する。
See also: [rank](./SYSTEM_GLOSSARY.md#rank), [tier](./SYSTEM_GLOSSARY.md#tier)

## 消費状態
連携で使用したスロットが次サイクルまで不発になる状態。
See also: [tier](./SYSTEM_GLOSSARY.md#tier), [デッキ先頭](./SYSTEM_GLOSSARY.md#デッキ先頭)

## stage
ATK/DEF/SPDにかかる段階補正（-2..+2）。
See also: [SPD](./SYSTEM_GLOSSARY.md#spd), [Ailment](./SYSTEM_GLOSSARY.md#ailment)

## guard
次行動まで有効な防御状態。
See also: [stage](./SYSTEM_GLOSSARY.md#stage), [GM](./SYSTEM_GLOSSARY.md#gm)

## shield
次行動まで有効な防御バフ状態。
See also: [guard](./SYSTEM_GLOSSARY.md#guard)

## Capture
CampでのGM捕獲（加入）試行。
See also: [Camp](./SYSTEM_GLOSSARY.md#camp), [GM](./SYSTEM_GLOSSARY.md#gm)

## Shop
Campでカード購入・リロール・強化を行う領域。
See also: [Camp](./SYSTEM_GLOSSARY.md#camp), [CAP](./SYSTEM_GLOSSARY.md#cap)

## Reroll
Shopオファーを再抽選する操作。
See also: [Shop](./SYSTEM_GLOSSARY.md#shop)

## enemyBudgetMul
Waveごとの敵HP予算にかかる難易度倍率。
See also: [Wave](./SYSTEM_GLOSSARY.md#wave), [Mode B (Endless)](./SYSTEM_GLOSSARY.md#mode-b-endless)

## interBattleHealRatio
サブバトル間に生存GMへ適用されるHP回復割合。
- 基礎値は `0.07`。
- Wayfinder と Heal Upgrade はこの割合に直接加算される。
See also: [Sub-battle](./SYSTEM_GLOSSARY.md#sub-battle), [Camp](./SYSTEM_GLOSSARY.md#camp)

## 医術士
ヒール/浄化/蘇生系を担うロール名の正規表記。
See also: [GMStyle](./SYSTEM_GLOSSARY.md#gmstyle), [Ailment](./SYSTEM_GLOSSARY.md#ailment)

## 魔術
MPを消費して使用する行動カテゴリ。
See also: [silence](./SYSTEM_GLOSSARY.md#silence), [Ailment](./SYSTEM_GLOSSARY.md#ailment)
