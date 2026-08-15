# SPEC.md（ゲームシステム仕様・統合正本）

本書は `docs/` 配下のシステム説明を統合した正本です。  
- 目的: プレイヤー/デザイナー/実装者が同じ挙動を参照できること
- 範囲: 観測可能な挙動（必要最小の処理順・丸め・上限・不変条件を含む）
- 「実装上の厳密な裁定は `IMPLEMENTATION_NOTES.md` を正とする」
- 決定ログ: `docs/DECISIONS.md` を参照
- 定義値の詳細（GM/Spells/Enemies/Upgrades のID・数値・解禁条件）は `docs/CONTENT.md` を参照
- 調整理由・方針・履歴は `docs/BALANCE.md` を参照

<a id="spec-0"></a>

## 0. 概要（ゲームループ）
### 0.1 Expedition上位進行（canonical）
上位進行の正本は `Run -> Map -> Node / Edge -> Encounter -> Battle` とする。`Wave` はゲーム全体の進行単位ではない。

基本ループ:

```text
Current Node
  -> 隣接Edgeから移動先を選択
  -> Edge Traversal（Food消費 / Food不足時HP penalty / Encounter判定）
  -> Encounter発生時のみBattle
  -> Destination Nodeへ到着
  -> Node機能利用
  -> 次のEdgeを選択
```

- Map内では前進・後退のどちらも正規の戦略行動である。既知Nodeへの撤退、補給後の再進出、未踏領域への進出を許容する。
- Edgeは原則双方向であり、後退を失敗やゲームオーバーとして扱わない。
- 通常BattleはNodeには置かず、Edge Traversal中のEncounterとして発生する。Boss戦だけはBoss Nodeで発生する。

#### Node
- 通常Nodeのserviceは `Companion`、`Card Shop`、`Upgrade` の3種とする。
  - `Companion`: Companion / GMの獲得・入替。
  - `Card Shop`: カード購入とshop reroll等の既存カードショップ機能。
  - `Upgrade`: CAP、Slot、GM Quality、その他既存Upgrade系機能。
- `Rest` は通常service slotを消費せず、撤退・回復・route再編成に使うAuxiliary Map infrastructureとする。到着後にHP / MPの全回復を利用できる。
- 通常Battle Nodeは設けない。Boss Nodeは通常Node typeのランダム抽選対象ではない。
- Foodはすべての通常NodeとAuxiliary Restで購入可能とする。各Nodeはrun中に保持されるNode固有の `foodPurchaseLimit` と `foodPurchased` に相当する購入上限・購入済み量を持つ。再訪してもFood在庫は復活しないため、Map往復による無限補給はできない。

#### Edge / Food / March Cost
- Edgeは少なくとも `from`、`to`、`distance`、`danger` を持つ。
- `distance` は行軍距離でありFood消費へ直接影響する。
- `danger` は総合危険度であり、player-facingには `★☆☆☆☆` から `★★★★★` の5段階だけを示す。内部のEncounter probability、enemy generation、enemy table、enemy budget / strengthは直接表示しない。
- Dangerは高いほど統計的に危険となる単調性を保つ。
- Foodは移動をhard gateする燃料ではなく、行軍によるHP消耗を肩代わりするresourceである。Edge Distanceを `D`、現在Foodを `F` とすると、概念上 `foodConsumed = min(F, D)`、`foodShortage = max(0, D - F)` とする。
  - `F >= D`: Distance分のFoodを消費し、Food不足由来のHP penaltyはない。
  - `F < D`: 所持Foodを消費し、不足距離に応じたHP penaltyを受ける。それでも移動は禁止しない。
  - Food 0でも即Game Overにはせず、HPを消費する強行軍を許容する。

#### Encounter
- 通常EncounterはEdge Traversalごとに判定する。Edgeの初回通過だけに限定しない。ただしBoss NodeをdestinationとするBoss Approachでは通常Encounterを発生させない。
- 既踏Edgeも通過のたびにEncounterし得る。後退・往復にはリスクがあり、安全な無料撤退路にはならない。
- Encounter確率の具体式は未決。DangerがEncounter率とEnemy生成へ影響することだけを確定とする。

#### Map / Boss / Generation
- 1 MapのLocal Depthは `0..10` に固定する。`0` はMap開始地点、`1..9` はprocedural expedition area、`10` はBoss Nodeである。
- Boss撃破で現在Mapをclearし、新しいMapを生成して次の遠征区間へ進む。Map内では後退可能だが、Boss撃破後は次Mapへ進行する。巨大な単一Mapや巨大Depthの1枚Mapは生成しない。
- procedural generatorはDepthごとのNode層を生成し、前後層をEdgeで接続して分岐と合流を作る。Nodeごとに独立した木を延ばす方式は採らない。
- 通常Nodeの前方分岐数は1から3。暫定確率は `1 branch: 20% / 2 branch: 65% / 3 branch: 15%` とする。
- Depth 10 を除き、Local Depth 2以降のlayer widthは最小2、最大4。Mapの `totalNodeCount < 30` つまり最大数 `29` をaccept条件とし、30以上はrejectして再生成する。
- 生成MapはStartから必要NodeとBoss Nodeへ到達可能であり、各中途Nodeは前方分岐を最低1持つ。orphan node、意図しないdead end、分岐数3超過、layer width超過を作らない。Edgeはtraversal上双方向とする。
- 将来のgenerator実装ではregenerate率、acceptance rate、平均試行回数を計測可能にすることが望ましい。

#### Minimum Playable Expedition v1
- D1-D9の通常Nodeは必ず `Companion` / `Card Shop` / `Upgrade` のいずれかを持ち、Empty Nodeを作らない。Start / Bossはserviceを持たないspecial Nodeである。
- Early=`D1-D3`、Mid=`D4-D6`、Late=`D7-D9` の各band内で、3 serviceの配置数差は最大1とする。各bandにCompanion / Card Shop / Upgradeを最低1つずつ置き、D1にはCompanionまたはCard Shopを最低1つ置く。余剰枠と個々のNodeへの割当はseeded randomとする。
- base topologyの通常Nodeを置換せず、`D3-D4` boundaryと`D8-D9` boundaryにAuxiliary Restを1つずつ追加する。Playable MapではD3-D4 / D8-D9のbase direct Edgeを除外し、boundary横断はそれぞれ `D3-* <-> R3-4 <-> D4-*` / `D8-* <-> R8-9 <-> D9-*` だけを許可する。Restは各boundary前後layerの全Nodeへ双方向接続し、Restを介した同一layer内のroute switchingを許容する。
- Restへの出入りにも通常のFood消費、不足damage、Encounter判定、traversal/backtrack計測を適用する。Restは再訪可能で、Rest Nodeへの到着が確定するたび、生存・戦闘不能を問わずRun中GMのHP / MPを最大まで自動回復する。Rest行きTraversalでEncounterが発生した場合、回復するのはBattle勝利後にRestへ到着した時点であり、Battle前には回復しない。
- base topologyの最大29 Node制約はStart・D1-D9通常Node・Bossだけへ適用する。2つのAuxiliary RestとそのEdgeはbase generatorのnode cap、forward degree、branch/merge validationへ含めない。
- Upgrade Nodeでは既存Run Upgradeカテゴリをまとめて利用できる。
- Start Foodは10。FoodはMapを跨いで保持し、Boss clearでは補給しない。すべての通常NodeとAuxiliary RestでNode固有の有限在庫からFoodを購入でき、再訪しても在庫は復活しない。Start / Bossでは購入できない。
- Edge Distanceは1から4。Food不足1ごとに各生存GMへ最大HPの5%相当の行軍damageを与える。このdamageで全GMが倒れた場合はGame Overとする。この5%はmanual playtest用temporary tuningであり最終balanceではない。
- Traversal順は `Food消費 -> 不足damage -> Encounter判定 -> 必要ならBattle -> Destination到着`。Battle敗北時は到着しない。
- Edge Dangerは1から5で表示し、TraversalごとにEncounterを再判定する。一度通過したEdgeもsafeにはならない。
- 通常Edge Encounter勝利後はDestinationへ到着する。ExpeditionのHeal Upgradeはこの時だけ、生存GMへlevelごとにMaxHPの5%（Lv1-3で5%/10%/15%）のfield recoveryを与える。KOしたGMは復活しない。Boss NodeへのTraversalはFood消費と不足damageを通常どおり適用するが、通常Encounterなしで到着する。Boss Nodeから通常Nodeへ戻る場合は通常Encounter判定を行う。D10到着後は別操作でBossへ挑戦する。Boss clearはcombat resource checkpointとし、次Map生成前に全GMのHP / MPを最大まで回復してKO状態を解除する。Food / Gold / Companion / Card / Carriage / Upgrade等のRun資産はそのまま次MapのD0へ持ち越し、Food補給は行わない。
- 暫定playtestでは各MapのD10 Bossをlegacy Campaign W10 Elite三体（Bulwark Captain / Breaker Striker / Field Healer）へ統一する。Mapごとのsynthetic waveにCampaign通常WaveのHP総量curveを適用し、三体のHPだけを45% / 30% / 剰余で増加させる。三体のその他statと既存特殊行動、Boss判定・報酬・Map clear処理は維持する。この構成は踏破可能Map数を観測するprovisional baselineであり、最終Boss設計ではない。
- Boss clear時は、適用可能な既存Upgradeカテゴリ（Slot / Free First Reroll / Reroll Cost / Heal / GM Quality）からseeded deterministicに最大3件を提示し、1件を無料進呈する。CAPはMap clear選択報酬に含めない。MAX済みカテゴリは候補外とし、Gold不足は候補生成を妨げない。GM Qualityはカテゴリとして1候補だけを占め、対象GMはeligible GMから決定する。候補がある間は次Map Startで進行操作を行えず、選択後に通常のMap操作へ戻る。
- Expeditionでは偶数番号Mapのclearごとに、編成中および以後追加される全Carriageへ自動CAP +1を永続適用する。奇数Map clearでは増加しない。Gold購入CAPは別系統の先行投資として残り、自動CAPと加算される。
- Expedition MVPはlegacy Campaign / Endless / Tenwaveと分離したdevelopment向けRun Modeとして提供し、既存Battleを再利用する。Expedition上位進行ではWave番号をplayer-facing progressionとして表示しない。
- Node停車中のDeck / Inventory整理はMVPのplayability convenienceであり、全Node共通というcanonical決定ではない。

MVP canonical baseline:
- `START_FOOD = 10`
- `EDGE_DISTANCE = 1..4`
- 3-bandの通常service均等配置、Auxiliary Rest exactly 2、全通常NodeとAuxiliary Restで有限Food購入、Depth別Food stock tableを持つこと。

以下はmanual playtest用のtemporary tuningであり、最終balanceではない:
- Food 1個1 Gold、初期Food stockはD1-D3各2 / D4-D6各3 / D7-D9各4、Food不足1あたり最大HPの5%。Food価格1G、Depth帯別stock、不足HP 5%はtemporary manual playtest baselineであり最終balanceではない。
- Danger帯: D1-D2=`1..2`、D3-D4=`1..3`、D5-D6=`2..4`、D7-D8=`3..5`、D9-D10=`4..5`。
- Encounter率: Danger 1から5に対して `20% / 30% / 40% / 50% / 60%`。
- Expeditionの暫定Gold報酬はMap 1を基準に、通常Encounterが `15 + 2 × (Map番号 - 1)`、Boss clearが `35 + 5 × (Map番号 - 1)`。Campaign等の報酬には適用しない。
- Expeditionの全戦闘勝利後は、最終Native/Carriage ActionのPresentationとRevolver送りを最後まで再生してから、確定済み報酬を示す明示Continue式のVictory Overlayを表示する。通常戦はVictoryと実Gold、Boss戦はBoss Defeated、実Gold、Full Recovery、clearしたMap、実際に付与された場合のみCarriage CAP増加を表示する。Overlayは報酬を再付与せず、Boss Continue後に既存Map clear Upgrade選択へ進む。
- Provisional D10 Bossは全MapでBulwark Captain / Breaker Striker / Field Healer。synthetic W10 / W20 / W30 / W40 / W50のHP総量はそれぞれ274 / 371 / 481 / 591 / 701とする（temporary playtest baseline）。

#### Visibility / Difficulty / Score
- Visibilityは暫定・要検証とする。現在Node、直接選択可能な隣接Node、さらにその1 Node先までを可視範囲候補とする。行動可能範囲は1 Edge、情報視界は概ね2 Edgeである。
- 発見済みNode / Edge情報を再び完全Fogへ戻すかは未決。
- difficulty progressionは固定Difficulty選択やWave番号ではなく、Map内のLocal DepthとBoss撃破によるMap進行で形成する。Run全体のScoreに `mapIndex` と `localDepth` からglobal到達深度を使うことは候補だが、具体式は未決。

### Canonical Start flow
- Player-facing `/start` は Expedition 専用とし、最初から Leader Selection を表示する。
- Leaderを選択すると `START_RUN` を `runMode="expedition"` で実行し、既存のExpedition seed semanticsを維持したまま `/expedition` へ進む。
- Campaign / Endless / Tenwave のmode pickerとNormal Enemy Course選択はStart surfaceへ表示しない。これらのRunMode、runtime、content、simulation経路はlegacy/internal互換として維持する。
- Start画面にはBrand、Expeditionの簡潔な説明、Leader cards、開始button、Helpを表示し、mode/courseへ戻るBack/Next操作は持たない。

### Legacy: Wave / Camp進行（非canonical）
以下のWave、sub-battle、毎Wave Camp、Next Wave、Wave固定報酬・難易度表は現行実装および移行参照のためのlegacy記述であり、今後の上位進行仕様ではない。
このlegacy節内の「正とする」「必ず」等は現行runtimeの説明にだけ適用し、Expedition実装の仕様根拠にしてはならない。

以下はlegacy/internal runtimeのmode contractであり、player-facing Start画面からは選択しない。
- Product の mode picker では次の順で表示する。
  - `Campaign`
  - `Endless`
- `tenwave` は dev 環境では雰囲気確認用に残してよいが、Product UI には出さない。
- mode 説明は 1 文程度に留めてよい。
  - `Campaign`: 20wave 完結型の本編。`Wave10` と `Wave20` に強敵戦がある。
  - `Endless`: 終わりのない継続 run。10wave ごとに強敵戦、20wave ごとに boss 戦がある。
モード選択後（Campaign / Endless 共通）：
1) 初期GM（初期馬車）とLeader（初期カードセット）を選択
2) Run開始
3) Wave1開始前に必ずCampを挟む（初手デッキ構築によるルール理解促進）
   - player reference help は v1 で `/help` として実装する（詳細は `4.2 Help 画面`）
4) 初手Campに合わせて初期Goldを配布（暫定：50G程度）
   - 目安：R1カード2枚購入 + リロール代を確保できる水準
5) 各 Wave で戦闘を行う。
   - 詳細は ### 0.1 Wave構成 id="spec-0-1" に記載
6) サブバトル間は短い自動回復が入る（生存 GM のみ）。
7) Wave の最終サブバトルを勝つと Camp に移行する。
8) Camp で「捕獲・Shop・編成整理」を行い、次 Wave へ進む。

<a id="spec-0-1"></a>

#### Legacy Wave構成
#### Mode A：10waveモード（初心者入門）
- 現状の仕様を踏襲する（Wave10でRunクリア）
- Wave内サブバトル数：
  - Wave1-9：3
  - Wave10：1（Boss戦）
#### Mode B：エンドレスモード（本編）
- Waveは無限に進行する
- Wave種別：
  - 10waveごと：エリート戦（例：Wave10, 30, 50, ...）
  - 20waveごと：Boss戦（例：Wave20, 40, 60, ...）
- Wave内サブバトルの構成はモードAに準ずる
  - Wave1-9：3
  - Wave10：1（エリート）
  - Wave11-19：3
  - Wave20：1（Boss）
  - Wave21以降も同様のサイクルで進行する（= 1-19/20 の20Wave周期を繰り返す）
- エンドレスの難易度（敵HP予算の増加率）は、当面は現実装の式を踏襲する
  - ただし、エリート／Bossの倍率などの詳細は別途調整対象
- `endless` の milestone clear reward は special wave ごとに発生する
  - elite clear: 追加 25 Gold
  - boss clear: 追加 55 Gold
#### Mode C：Campaign（20wave完結型）
- `Campaign` は finite campaign として扱う
- 現在の product `Campaign` は course difficulty 上 `beginner` 相当として扱う
- 将来の `intermediate / advanced` は、この baseline から `regular pressure / special pressure / enemy variety / course × wave-band baseline profile` を使って pressure 側へ上げる
- clear 条件は `Wave20` 勝利
- `Start Gold` は `50`
- core loop は崩さず、各 wave で `Camp -> Battle -> Result/Reward確認 -> 次Wave` の答え合わせサイクルを維持する
- `Camp` は毎 wave 入る
- `Wave10 elite clear` は chapter milestone として、追加 60 Gold を得る
- Wave種別：
  - 通常 wave：`3 sub-battle`
  - special wave：`1 special battle`
  - `Wave10`：mid-elite
  - `Wave20`：final boss
- `Wave1-9`：3
- `Wave10`：1（Elite）
- `Wave11-19`：3
- `Wave20`：1（Boss）
- `Wave clear Gold` は perk/card bonus 適用前の base reward として wave ごとに固定する
- `Wave20` clear 後は Camp に戻らず、そのまま `Result` へ進む
- `Wave10` は chapter milestone として扱い、elite clear 時に追加 60 Gold を得る
- regular wave の total budget は campaign 専用固定式を使う
  - `Wave1-4`: `200 + 8 * (wave - 1)`
  - `Wave5-9`: `200 + 10 * (wave - 5)`
  - `Wave11-14`: `200 + 13 * (wave - 11)`
  - `Wave15-19`: `224 + 11 * (wave - 15)`
- special wave budget は固定
  - `Wave10 elite`: `350`
  - `Wave20 boss`: `500`
- regular wave の sub-battle 配分は `28% / 33% / 39%`
- enemy count は次を正とする
  - `Wave1-6`: 3
  - `Wave7-12`: 4
  - `Wave13-19`: 5
  - `Wave10`: 固定 elite role package（`tank / striker / healer`, 3 units）
  - `Wave20`: 固定 boss role package（`tank / debuff striker / buff healer`, 3 units）
- reward / shop progression は次を正とする
  - `Wave1-4`: 28 / 31 / 34 / 37 Gold, `Q1-Q2`, 価格段階 `I`
  - `Wave5-9`: 45 / 48 / 51 / 54 / 57 Gold, `Q2-Q4`, 価格段階 `II`
  - `Wave10`: 68 Gold, `Q4`, 価格段階 `III`
  - `Wave11-14`: 53 / 56 / 59 / 62 Gold, `Q4-Q5`, 価格段階 `III`
  - `Wave15-19`: 65 / 68 / 71 / 74 / 77 Gold, `Q5`, 価格段階 `IV`
  - `Wave20`: clear reward 140 Gold, spend なし
- Campaign pricing は次を正とする
  - `C card`: 12
  - `R card`: 24
  - `SR card`: 42
  - `CAP Upgrade`: 30 / 55 / 85
  - `Slot Upgrade`: 45 / 80
  - `Heal Upgrade`: 18 / 32 / 48
  - `Free First Reroll Upgrade`: 25
  - `Reroll Discount`: 30 / 55 / 85
- Campaign reroll cost は段階増加
  - 1回目 4
  - 2回目 7
  - 3回目 11
  - 4回目 16
  - 5回目以降は直前 + 6
  - `Free First Reroll` 取得後は `0 / 4 / 7 / 11 / 16 / ...`
  - `Free First Reroll` は恒久 run upgrade として扱ってよい
    - 各 Camp の初回 reroll が無料になる
    - その Camp でまだ reroll していなければ、購入直後の Camp にも即時適用される
    - すでにその Camp で reroll 済みなら、効果は次の Camp からでよい
    - `0G` は初回 reroll action 全体が無料であることを意味し、無料 reroll 後の次 cost は通常どおり `4G`
- shop は 6 枠構成を維持する
  - `slot 0-4`: 通常枠
  - `slot 5`: premium 枠
  - premium 枠は `R以上確定`、`C` は出ない
  - `SSR` は引き続き shop 常設からは外す
- premium 枠の主目的は、毎 Camp 少なくとも 1 枚は前向きに悩める候補を保証すること
- difficulty pacing は `Wave1 normal = 1.00` 基準の finite campaign curve を使う
  - `Wave10 elite = 2.15`
  - `Wave20 boss = 3.40`
  - 詳細な係数表は `docs/IMPLEMENTATION_NOTES.md` を正とする
- `Campaign` の難易度設計は、budget multiplier 単独ではなく次の 4 ノブを正規ノブとして扱う
  - `regular pressure`
  - `special pressure`
  - `enemy variety`
  - `course × wave-band baseline profile`
- 通常敵の拡張は `GMベース archetype` を基本にしてよい
  - ただし literal な GM copy ではなく、enemy 用に簡略化した archetype package として扱う
- first pass の通常敵 roster は 7 archetype を正としてよい
  - `Tank(Mogu)`
  - `Striker(Garo)`
  - `Scout(Tobo)`
  - `Caster(Runo)`
  - `Healer(Pico)`
  - `Buffer(Bibi)`
  - `Debuffer(Noro)`
- first pass の archetype 初期 profile は
  - `spellIds`: base GM 準拠
  - `HP`: battle budget 側で決める
  - `ATK / INT / MP / DEF / SPD`: base GM の `75%`
- `HP budget` と `combat profile` は分離して扱う
- regular wave の baseline profile は `archetype package + course × wave-band baseline multiplier` の 2 層で持ってよい
  - regular wave の帯は `Wave1-4 / Wave5-9 / Wave11-14 / Wave15-19`
  - `Wave10 elite / Wave20 boss` は special pressure 側で扱う
  - `Endless` は regular wave に限り同じ 4 帯を 20-wave cadence で再利用してよい
- `regular pressure` の course 差は、まず次の 3 ノブで作ってよい
  - `enemy variety`
  - `course × wave-band baseline multiplier`
  - 必要に応じた `HP budget` 調整
  - `special pressure` は別 topic で後追いしてよい
- regular wave で許可される archetype roster は次を正としてよい
  - `初級`: `tank / striker / scout / caster / healer`
    - `buffer / debuffer` は regular wave に出さない
  - `中級`: 全 7 archetype を許可
    - 実際の解禁順は既存の wave-band unlock matrix に従う
  - `上級`: 全 7 archetype を許可
    - regular wave では band 制限を撤廃してよい
    - `Wave1` から full roster を使ってよい
- regular wave の non-HP baseline multiplier は course × band ごとに次を正としてよい
  - `HP` は引き続き battle budget 側で決める
  - `初級`
    - `1-4`: non-HP `x1.00`, `SPD x1.00`
    - `5-9`: non-HP `x1.00`, `SPD x1.00`
    - `11-14`: non-HP `x1.00`, `SPD x1.00`
    - `15-19`: non-HP `x1.00`, `SPD x1.00`
  - `中級`
    - `1-4`: non-HP `x1.00`, `SPD x1.00`
    - `5-9`: non-HP `x1.05`, `SPD x1.02`
    - `11-14`: non-HP `x1.10`, `SPD x1.04`
    - `15-19`: non-HP `x1.15`, `SPD x1.06`
  - `上級`
    - `1-4`: non-HP `x1.02`, `SPD x1.00`
    - `5-9`: non-HP `x1.10`, `SPD x1.03`
    - `11-14`: non-HP `x1.18`, `SPD x1.06`
    - `15-19`: non-HP `x1.28`, `SPD x1.10`
- added `enemy stat growth` は regular pressure の主ノブとしては使わない
- regular battle では `throughput archetype = healer / striker / caster` の重複を忌避してよい
  - 1 体目 `x1.0`
  - 2 体目 `x0.35`
  - 3 体目 `x0`
  - special wave は例外を許してよい
- `spellIds` は normal archetype の recognizability metadata に留めず、base GM に近い role/action family 制約にも使ってよい
- first pass の role family は次を正としてよい
  - `tank`: defensive + single
  - `striker`: single only
  - `scout`: single + base-GM由来 ailment
  - `caster`: single + generic aoe
  - `healer`: heal + base-GM由来 cleanse + single fallback
  - `buffer`: buff + single fallback
  - `debuffer`: generic debuff + single fallback + base-GM由来 ailment
- したがって
  - striker が generic AoE を使う
  - tank / bulwark が generic debuff を使う
  - healer / buffer が generic AoE / debuff に流れる
  は canonical ではない
- enemy tank の `攻撃をひきつける` は、literal な player-target taunt を必須にせず、self/ally defensive behavior で表現してよい
- normal archetype の action family 実装のため、runtime state / profile に archetype-aware loadout field を持ってよい
- 難易度上昇は、まず `special pressure` と `enemy variety` で出し、economy を絞る方向は優先しない
- `Wave9 / Wave19` は pre-check として残ってよいが、`Wave10 elite` / `Wave20 boss` より山場感が強くならないようにする
- `Wave10 elite / Wave20 boss` は fixed special-role package として再設計してよい
- `Wave10` は固定 `tank / striker / healer` の elite encounter
- `Wave20` は固定 `tank / debuff striker / buff healer` の boss encounter
- first-pass の role-readable labels は `Bulwark Captain / Breaker Striker / Field Healer` と `Bulwark Core / Ruin Striker / War Healer` を使ってよい
- HP 配分は `tank > striker > healer` を正とし、初期値は `Wave10 = 45 / 30 / 25`, `Wave20 = 48 / 27 / 25`
- special pressure は package / role synergy 側で作り、special-wave total budget `350 / 500` 自体はこの pass では据え置く
- course差は、special wave では raw stat 差より `行動の賢さ` を主ノブにしてよい
- `beginner` は読みやすい role-aware AI、`intermediate` は現行 special AI 相当、`advanced` は tighter focus / setup を持つ
- `same-target focus` は `advanced` のみでよく、special wave のみへ閉じる
- この記述は、旧 `1 core + 2 escorts` / `boss + 2 adds / 3 phase` sketch を supersede する

<a id="spec-0-2"></a>

### 0.2 Leader
- run開始時に選択
- 各`Leader`はrun中，永続で効果を持つ`Perk`を２つずつ所持
- 初期カードセットと紐づけ（Leaderと初期カードセットを独立して選ぶことは不可能）
- player-facing では、leader ごとの route difficulty / play feel を Start 画面またはその近傍 guidance で明示してよい
  - 推奨形式は `短い guidance label + 1文の play-feel 説明`
  - 裸の `easy / normal / hard` チップだけに依存しない
- first-pass guidance は次を正としてよい
  - `Wayfinder`: `始めやすい`。初動が安定していて、勝ち筋を見つけやすい
  - `Quartermaster`: `構成好き向け`。CAP と deck の両立がしやすく、構成理解後に強い
  - `Coin-Savant`: `上級者向け`。立ち上がりと CAP 経済が難しいが、安定すると ceiling が高い
- `Coin-Savant` の route difficulty は、現時点では leader personality として受け入れてよい
  - parity 調整が必要なら、別の balance topic として扱う
- Wayfinder は scout / explorer 寄りの開始プリセットとし、開始 GM は `Tobo Scout` を正とする
- Wayfinder は Expedition で開始 Food `+10`、Map clear Food `+10` を持つ。開始Foodはbase `10`との合計で`20`。開始Goldおよびサブバトル間HP回復bonusは持たない
- Coin-Savant の開始カードは `Mage R1 + Priest R1`
- 詳細な内容は`docs\CONTENT.md`に記載

<a id="spec-1"></a>

## 1. コア概念（GM / 馬車 / デッキ / スロット / Expedition）
- GM: 戦闘ユニット。最大 3 体まで参加できる。各GMは `type` と `style` を1つずつ持つ（後述）。
- 馬車: GM 1 体に紐づくデッキ容器。カードスロット 4 + wait スロット 1 の計 5 スロット循環。
- デッキ先頭: 各馬車の先頭スロット。GM が 1 回行動するたびに 1 つ進む。
- カード: `job`（職）と `rank`（1-3。tier4は連携側で表現）を持つ。隣接同職で連携が発生する。
- player-facing では job card の等級表現は `rank` に一本化してよい。internal `rarity` は残っていてよいが、主要 UI / help / tooltip では前面に出さない。
- カード未装備でも GM は完全停止しない。通常攻撃や所持 spell などの基本行動は行うが、役割の強さや再現性はカード装備で大きく変わる。
- 連携: 同職隣接ブロックの先頭到達時に判定される効果増幅。
- Map: Local Depth 0..10の有限な遠征グラフ。Boss撃破で次Mapへ進む。
- Node: 到着後に機能を利用する地点。通常Node serviceは `Companion` / `Card Shop` / `Upgrade`、Restは通常serviceから独立したAuxiliary infrastructure、Boss Nodeは別扱い。
- Edge: Node間の双方向経路。distance、danger、Encounter判定を持つ。
- Wave / Camp: 現行実装上のlegacy概念。Expedition上位進行の正本ではない。
- 同職=job一致

<a id="spec-1-1"></a>

### 1.1 GMのタグ（type / style）
- GMは **type をちょうど1つ**、**style をちょうど1つ**持つ（詳細なIDと各GMへの割当は `docs/CONTENT.md`）。
- **type**: GM の素体（ベース骨格）を表す。
  - `physical`: HP / ATK / DEF が高い前線素体
  - `mystic`: MP / INT が高い魔術素体
  - `support`: 支援寄りの中量素体
  - `trick`: SPD と妨害寄りの軽量素体
- **style**: 素体に対する運用傾向補正を表す。
  - `tank`: 耐久寄り
  - `striker`: 物理火力寄り
  - `caster`: 魔術火力寄り
  - `healer`: 回復寄り
  - `buffer`: 味方強化寄り
  - `debuffer`: 敵弱体寄り
  - `scout`: 高SPD・偵察/妨害寄り
- `weight` は GM を採用したときに失うカード搭載自由度を表す build cost であり、style 固定値ではない。
  - `docs/CONTENT.md` の weight は GM の総合 power budget を CAP コストへ離散化したものを正とする。
  - `SPD` は deck / spell throughput を押し上げる重要項目だが、weight を単独決定しない。
- v0 の runtime roster は 12 体固定で、各個体の最終値は `type base stats + style modifiers` の mechanical 生成値を初期ベースにしつつ、balance pass による hand-tune を許容する。
- 初期採用12GMの ID / name / base stats / spellIds / weight は `docs/CONTENT.md` を正とする。
- `physical_tank_mogu` / `physical_striker_garo` / `physical_scout_tobo` は、それぞれ pure tank / pure physical striker / fast buff scout として役割分離する。
- `support_tank_toma` は `Aegis / Cure / Ward` を使う defensive support tank とし、`Mogu` の弱い代替ではなく spell で守る前衛として役割分離する。
- `trick_debuffer_noro` / `trick_scout_koro` / `trick_caster_miri` と `Trapper / Hunter` は、`tank` と別の defensive axis として、敵行動を弱める・止める側へ寄せる。
- `DEF` は高値でも DR 計算に寄与し続け、`Aegis` や `DEF` growth は高DEF unit でも意味を持つ。

<a id="spec-1-2"></a>

### 1.2 SPD CAP（上限）
- SPD は **実効上限（SPD CAP）** を持つ。
- 実効 SPD は `spdEff = min(spdRaw, spdCap)` として扱う。
- `spdCap` の具体値はバランス調整値のため `docs/BALANCE.md`（または `docs/CONTENT.md`）を参照する。

<a id="spec-2"></a>

## 2. バトルの進行
本章は戦闘内部のCT、カード、GM、馬車の意味論を保持する。ここに残る `Wave` / `sub-battle` 参照は現行runtimeのlegacy条件であり、Expedition上位進行の定義ではない。

<a id="spec-2-1"></a>
### 2.1 行動順（ATB/CT, SPD, Queue, バフ/デバフ）
- 各ユニットは CT を持つ。時間経過で `CT += SPD × dt`。
- SPD は stage 等の補正を受けた後に **SPD CAP** で丸めた `spdEff` を用いる（`CT += spdEff × dt`）。
- `CT >= 1` で行動可能。行動すると `CT -= 1`。
- 同一 tick で `CT >= 1` が残る場合、連続行動しうる。
- 同時到達時の解決順は GM 側が先、その後に敵側。
- SPD stage（後述）が CT 増加速度に反映される。
- Queue 表示は現在 CT/SPD に基づく予告で、乱数や後続行動で前後しうる。
- Queue変動要因（例）: SPD stage変化、連続行動（CT>=1の残り）、Sleepによるスキップ、同時到達の解決順。
- run 画面の `next actor` / `Queue` / `current-action-like` 表示は、**current sub-battle context に属する情報だけ**を表示する。
- battle log / `Recent Events` は current wave 内の履歴を保持してよい。
- wave / sub-battle 境界や route 遷移直後などで current battle context がまだ揃っていない間は、前 wave / 前 sub-battle の情報を carry over して表示してはならない。
  - empty state や短い placeholder を出すのはよい。
- sub-battle 完了では battle log / `Recent Events` を消さず、current wave の履歴として残してよい。
- wave clear overlay 表示中も same-wave の battle log / `Recent Events` は読める状態を維持してよい。
  - underlay を読めてもよいし、overlay 内に log section を持ってもよい。
- Camp へ確定遷移する時点で、live battle log / recent events / queue preview を空に戻してよい。
  - 前 wave の履歴は raw eventLog や Result へ残っても、run/Camp の live surface には残さない。
- current battle context の表示切替は、current wave / current sub-battle の敵編成が準備され、その battle surface が `idle` / `running` / `paused` に入った時点を正とする。

<a id="spec-2-2"></a>

### 2.2 行動の解決順（処理順）
1. 行動者の一時効果（guard/Brace 等の「次行動まで」効果）を解除。
2. 手番開始処理を実行。
   - stage タイマー減算（0 到達で stage を 0 に戻す）
   - 蘇生直後ロックがあれば行動スキップ
   - Sleep 減算（残るなら行動スキップして終了）
   - Poison tick（`ceil(maxHp×0.05)`）
   - Silence 減算（0 到達で解除）
3. 行動を選択して解決。
   - GM: `style` ベースAIで spell 優先判定 → `tank` のみ不発時に guard → それ以外は通常攻撃
   - 敵: Boss 戦のみ専用行動判定 → それ以外は共通 AI（解除/状態異常判定 → 単体/AoE/デバフ）
4. GM が行動した場合、対応する馬車デッキを 1 step 進める。
- バトル中のプレイヤー入力は開始 / 一時停止 / 再開 / 速度変更のみで、戦術プリセット選択は存在しない。

<a id="spec-2-3"></a>

### 2.3 連携（2/3/4、消費・発動条件）
- 判定は「先頭スロット到達時」に行う。
- 同職の連続ブロックを先頭位置から左右に探索（最大 4 枚）。
- `連携` は player-facing では 1 つのギミックとして扱う。
- tier 判定:
  - ブロック先頭でない: tier1（通常）
  - ブロック先頭かつブロック長 4 かつ同一 chainGroup: tier4（究極）
  - ブロック先頭かつブロック長 4 以外: `tier = clamp(sumRank, 1..3)`
- tier4 の payload は block head の rank に依存しない。
  - same `job` / same `chainGroup` の 4枚 block が成立したら、head が `rank1` / `rank2` / `rank3` のどれでもその family の究極効果を解決する。
  - `rank1` / `rank2` head だから tier4 効果が消える、という解釈はしない。
- `tier4Mode="bonusAction"` の family は、4-chain 時の base も一律で family の `rank3` 相当を使う。
  - `Mage / Priest / Sage / Medic / Hunter / Cartographer / Cooker / Merchant` は、head が `rank1/2` でも `rank3 base + tier4 bonus` として解決する。
- tier2 以上で、ブロックに含まれるスロットを次サイクルまで消費状態にする。
- 消費解除は `slotPointer` が 4→0 に戻って cycle が進んだ後に行う。
- 連携効果は tier に対応するカード定義を参照する（未定義時は元カードにフォールバック）。
- 追加の `ATK` 末尾補正は canonical に含めない。
- rank 違いを含む同職連続は有効である。
- `同一ID` は implementation detail として扱い、player-facing 説明では使わない。

<a id="spec-2-4"></a>

### 2.4 状態異常（Ailment）・`bind`・Buff/Debuff（stage）
- Ailment 種類: Poison / Sleep / Silence
- Ailment は排他（同時 1 種のみ）。既に付与中なら新規付与は MISS（コストは消費）。
- 手番開始では `revive lock` を先に処理し、その後 `bind` と Ailment を独立評価する。`Poison` tick は `bind` と共存しても発生し、通常行動阻害は `bind` / `Sleep` のいずれでも起こりうる。`stageTimers` / `ward.remainingTurns` / `ailment.remainingTurns` / `bind.remainingTurns` の減算は対象手番終了時に行う。ただし、その対象が同じ手番中に新規付与またはrefreshされた効果はその手番終了では減算せず、付与後に完了する次の対象手番から数える。
- Poison:
  - 手番開始時 tick
  - ダメージは `ceil(maxHp×0.05)`（最低 1）
  - 自然解除なし
- Sleep:
  - 対象手番終了で残ターン減算
  - 残ターンが残る間は通常行動をスキップ
  - GM のカード効果は止めない
  - 0 になった次の手番から通常行動も可能
- Silence:
  - 通常の所持 spell は使用不可
  - カード効果は止めない
  - 対象手番終了で残ターン減算、0 で解除
- `bind`（行動封じ）:
  - Ailment ではない独立 effect
  - `poison / sleep / silence` と共存できる
  - 残ターンが残る間は通常行動をスキップ
  - GM のカード効果は止めない
  - `Ward` では防げず、`Cleanse` / Medic系カードでも解除されない
  - 対象手番終了で残ターン減算、0 で解除
- Ailment の既定持続:
  - Poison: `remainingTurns = null`（自然解除なし）
  - Sleep: `3`
  - Silence: `1`
- stage:
  - 対象は ATK/DEF/SPD
  - 範囲は -3..+3（超過はクランプ）
  - 倍率は `{-3:0.57, -2:0.67, -1:0.80, 0:1.00, +1:1.25, +2:1.50, +3:1.75}`
  - SPD の実効値は stage 反映後に `spdEff = min(spdRaw, spdCap)` で上限適用する（SPD CAP）。
  - 持続は 3 ターン（対象の手番終了で減算、0 で解除）
- 上記 cap / table は card / spell 共通で使う（`Might / Enfeeble / Haste / Slow / Aegis` を含む）
- `guard` / `Brace` は stage ではなく、いずれも `until target acts` の一時防御効果として扱う。
  - `Brace` は current runtime の `shieldUntilAct` に対応する player-facing 名称。
  - `tank` style が `guard` / `Brace` を使うと、敵単体行動の狙いを短時間引きつける。
- `Brace` / `guard` を除く buff / debuff は、player-facing ではすべて stage として読む。
- `Might / Enfeeble / Haste / Slow / Aegis`、card buff/debuff、enemy 弱体化は同じ stage 基盤を使う。
  - 同じstatへ複数のStage効果が重なった場合、各効果は符号・source・残りActivation数を独立保持する。表示・戦闘計算上のStageは有効な寄与の合計を `-3..+3` にclampした値とし、一方の期限切れで他の寄与を消さない。BuffとDebuffが見かけ上0へ相殺していても内部効果は残り、片方の期限切れ後に残存側が再び表示される。
  - `ATK -20%` や `DEF -1 (対象行動まで)` のような legacy 一時弱体表現は player-facing の正ではない。
- `ward` は Ailment ではなく、独立した予防バフとして扱う。
  - `poison / sleep / silence` の付与を持続中すべて防ぐ
  - 既存 Ailment は解除しない
  - 対象手番終了で残ターン減算、0 で解除
  - 持続中の Ailment 付与試行は `MISS` ではなく `BLOCK` として扱う
- `sleep` だけは landing chance を持つ。
  - regular target: `60%`
  - target 側が `elite / boss`: `40%`
  - player / enemy で同じ率を使う
  - 判定順は `ward -> already_has_ailment -> sleep chance -> apply`
  - chance 失敗時は `AILMENT_APPLIED success=false reason="chance_failed"` として扱う
  - `poison / silence` は据え置く
- 解除/リセット:
  - Ailment は `Cleanse` と Medic系カードで解除できる
  - `bind` は timer切れでのみ解除され、直接解除手段は現状ない
  - stage は timer切れでのみ解除され、直接解除カードは現状ない
- `ailment / bind / stages / stageTimers / guard / Brace / ward` は sub-battle 開始時、wave 開始時、Camp auto-revive 時にリセットされる
- GM / enemy の spell 由来:
  - `Venom / Slumber / Mute` で Ailment を付与
  - `Cleanse` で Ailment を解除
  - `Aegis` は `DEF stage +1 (3T)` を付与する
  - GM 側の Ailment spell に wave 制限は設けない
  - enemy 側の Ailment/Cleanse は Wave7 以降で使用可能
- enemy の Ailment / Cleanse ロードアウト:
  - Wave<7: なし
  - Wave>=7: `poison / sleep` を基底に、一定確率で `silence` を候補へ追加し、その中から最大2種を 1-2体へ割り当てる
  - enemy Cleanse は Wave7-8 で `poison`、Wave9+ で `poison / sleep`
- Cards 由来:
  - カードは原則として companion の Ailment 状態に依存せず解決する
    - `sleep / silence / poison` 中でも card effect は発動してよい
    - Ailment が止めるのは通常行動（所持 spell / guard / basic）であり、card effect ではない
  - 4-chain は card ごとに「通常効果の後に bonus を足す」か「base 行動そのものを強化する」かが分かれる
  - `Medic`: rank1=`poison`、rank2=`poison/sleep`、rank3=`poison/sleep/silence` を味方全体から解除。4-chain で追加の全体 cleanse 後、死亡中 companion を `HP100%` で蘇生
  - `Hunter`（internal id=`fixer`）: rank1=`poison`、rank2=`poison or sleep`、rank3=`poison or sleep or silence` を単体へ付与。4-chain は敵全体へ `poison / sleep / silence` を対象ごとに抽選して付与
  - `Cartographer`: `SPD +1` を 2/3/4 ターン付与。rank3 の 4-chain は `SPD +2` を 4 ターン付与
  - `Knight`: `DEF` 系 stage バフを付与する。rank1-3 は味方全体 `DEF +1 / +2 / +3 (1T)`、4-chain は味方全体へ「次の自分の行動開始まで被ダメージ無効」。`Brace` は付与しない
  - `Merchant`: wave報酬倍率を増やす wave 内一時バフ。sub-battle 間は保持し、次 wave 開始時にリセット
  - `Priest`: 自身を固定値で回復する（tier1=`15`, tier2=`40`, tier3=`80`）。4-chain は味方全体を全回復する。蘇生はしない
  - `Cooker`（internal id=`cook`）: companion 1体の MP を回復する（rank1=`10`, rank2=`20`, rank3=`40`）。4-chain は味方全体の MP を `100` 回復
  - `Warrior`: 単体物理 `ATK x1.2 / x1.3 / x1.5`。4-chain は単体物理 `ATK x2.0`
  - `Swordsman`: `0.8x` の `2 / 3 / 4-hit` 物理。4-chain は `1.0x` の `4-hit`
  - `Trapper` / `Dancer` / `Bard` は stage package を主軸にした新規職で、rank 差は主に `durationTurns` で付く
    - `Trapper`: 独立 `bind` を単体へ `1T / 2T / 3T`、4-chain で敵全体 `3T`
    - `Dancer`: 単体 `ATK +1, SPD +1` を `1T / 2T / 3T`、4-chain で味方全体 `3T`
    - `Bard`: 単体 `DEF +1, SPD +1` を `1T / 2T / 3T`、4-chain で味方全体 `3T`
  - `Sage`: HP状況で回復/攻撃を切り替える card family
    - 分岐は `living companion の最低 HP ratio <= 0.6` を heal branch とする
    - R1: `Cure` または `Ripple`
    - R2: `Restore` または `Wave`
    - R3: `MendingLight` または `Gale`
    - 4-chain: `Renewal` または `Tempest`

  - player-help sync:
    - `docs/help/help_ForPlayer.md` should summarize the current bullets above, not the older pre-2026-03-22 table.
    - `Priest` 4-chain heals all living allies to full; `Sage` 4-chain is adaptive `Renewal` / `Tempest`; `Knight` 4-chain is party damage nullify; `Trapper` uses independent `bind`; `Cooker` restores MP to the lowest-MP-ratio ally; `Warrior` / `Swordsman` use `ATK x2.0` / `4-hit` tier4 effects.

<a id="spec-2-4b"></a>

### 2.4b Spell実効果モデル（実装予定仕様）
- `SpellTag` は既存どおり UI/AI 用の大分類とし、実際の効果は `SpellEffectKind` で定義する。
- `SpellEffectKind`:
  - `damage`
  - `heal`
  - `shield`（temporary `Brace` 相当の until-act 防御。現 spell roster では primary には使わない）
  - `inflict_ailment`
  - `cleanse_ailment`
  - `modify_stage`
  - `ward`
- `SpellTarget` は既存 target に `ally_all` を追加する。
- `modify_stage`:
  - `stageStat` は `atk / def / spd`
  - `stageDelta` は既存 stage 意味論へ加算される
  - `durationTurns` は対象手番終了で減算
- offensive damage の役割分離:
  - 単体高火力は 1 体の durable target に対して最優位を維持する
  - offensive AoE は総量を先に決めて対象数で分配し、1 体では不利、2 体で同格前後、3 体以上でも total damage が線形には伸びない
  - multi-hit は same-target burst ではなく、分散・kill confirm・add cleanup 側の価値を主とする
- offensive AoE の一般ルール:
  - `enemy_all` damage spell は、各 target に同じ raw を複製せず、AoE total pool を対象数で分配する
  - `aoePoolRaw = casterBase * totalMult * powerMultiplier * otherOffenseMods`
  - `resolvedTargetCount` は action 解決開始時点で選ばれた生存 hostile target 数
  - `divisor = max(2, resolvedTargetCount)`
  - `perTargetRaw = aoePoolRaw / divisor`
  - 各 target ごとに `damage = floor(perTargetRaw * r * (1 - DR))`
  - `resolvedTargetCount` と `divisor` は action 開始時に固定し、途中撃破時も再分配しない
  - `Wave`, `Tempest`, `spellId="Wave"` を参照する card cast（例: `sage_rank3`）はこの一般ルールに従う
  - `spellId` を参照する spellカードは、その spell の効果モデルを使うが companion MP は消費しない
  - spellカードは MP 不足で不発にならない
  - spellカードもカード共通の Ailment 非依存原則に従い、`sleep / silence` で妨げられない
  - spellカードの damage/heal 計算は、その companion の `INT` を参照する
  - 共通 enemy AoE も同じ pool/divisor ルールへ合流する
    - `aoePoolRaw = enemy.int * 1.6`
    - `perTargetRaw = aoePoolRaw / max(2, targetCount)`
  - boss 専用 AoE / cleave は今回据え置く
- `ward`:
  - `wardAilments="all"` を v0 の正式仕様とする
  - 再付与時は duration を refresh する
- 追加spell:
  - `Renewal`
    - name: `Renewal`
    - tag: `heal`
    - target: `ally_all`
    - effectKind: `heal`
    - `heal = floor(INT * 1.0)`
    - `mpCost = 18`
  - `Haste`
    - target: `ally_single`
    - effectKind: `modify_stage`
    - `spd +1`, `durationTurns = 3`, `mpCost = 10`
  - `Slow`
    - target: `enemy_single`
    - effectKind: `modify_stage`
    - `spd -1`, `durationTurns = 3`, `mpCost = 10`
  - `Might`
    - target: `ally_single`
    - effectKind: `modify_stage`
    - `atk +1`, `durationTurns = 3`, `mpCost = 10`
  - `Enfeeble`
    - target: `enemy_single`
    - effectKind: `modify_stage`
    - `atk -1`, `durationTurns = 3`, `mpCost = 10`
  - `Ward`
    - target: `ally_single`
    - effectKind: `ward`
    - `durationTurns = 3`, `mpCost = 10`
  - `Sanctuary`
    - target: `ally_all`
    - effectKind: `ward`
    - `durationTurns = 2`, `mpCost = 18`
- canonical spell id refresh:
  - `Bolt -> Arc`
  - `Blast -> Lance`
  - `Burst -> Ray`
  - `Nova -> Starfire`
  - `WaveLite -> Ripple`
  - `StormLite -> Gale`
  - `Mend -> Cure`
  - `Heal -> Restore`
  - `AllHealLite -> MendingLight`
  - `AllHeal -> Renewal`
  - `SilenceHex -> Mute`
  - `Weaken -> Enfeeble`
  - old id は migration / compatibility alias として残してよいが、product canonical では新 id を正とする
- player-help / terminology sync should use these names exactly; `MendingLight` is one token and old ids are legacy aliases only.
- `Aegis`:
  - target: `ally_single`
  - effectKind: `modify_stage`
  - `def +1`, `durationTurns = 3`, `mpCost = 10`
- 単体対象の選択:
- spell の `ally_single` buff / heal / cleanse は `style` ごとに対象プールが変わる
- `tank` / `healer` / `buffer` は味方全体から対象を選ぶ
- `striker` / `caster` / `debuffer` / `scout` は原則 self 優先
- `Might`: 生存味方の `effectiveAtk` 最大を優先
- `Haste`: 生存味方の「次行動価値」最大を優先
- `Ward`: 生存味方の「次行動価値」最大かつ ward 未付与を優先
- 「次行動価値」は `CT` 降順、同率なら `effectiveSpd` 降順、さらに同率なら安定順
- `Enfeeble` / `Slow` は上記ロジックの enemy mirror とする
- ただし Card 由来の単体 HP 回復（`Priest`, legacy heal）は `style` に関わらず常に self を対象にする
- Card 由来の単体 MP 回復（`Cooker` / internal `cook`）は、living ally のうち MP割合が最も低い対象を優先する
- GM 由来の単体 ally buff は、対象選択が `null` なら self へ解決して不発にしない
- 対象は `ally_single` の positive buff（`modify_stage` 正方向, `ward`）と、`ally1` card の positive stage package
- `heal` / `cleanse` / enemy 向け debuff・ailment / `allies` 系はこの fallback の対象外
- fallback は「対象が見つからなかった」場合だけで、選択済み target の実効変化が 0 のときに再抽選はしない
- fallback 時も通常どおり self 対象として結果表示とログを出す
- v0 では新 spell を enemy へ配布しない。GM の spell 選択と guard fallback は `style` ベースAIで扱う。
- `ally` 対象 buff spell は need-based で評価し、同種効果が十分残っている対象への再詠唱は避ける
- `inflict_ailment` spell は未付与かつ高価値の敵を優先し、低価値なら通常攻撃/guard に回ることがある
- `scout` の `Venom` は高HP target（目安: 残HP率 75%以上かつ現在HP 14以上）を優先し、それ未満には撃ちにくい
- enemy の単体対象選択では `tank` style が狙われやすい。
  - 生存中の `tank` は行動内容に依存しない常時 passive として、Hate-aware な weighted target 選択で重みを上げる
  - 複数 `tank` は全員が補正対象だが、passiveだけで対象を固定しない
  - 明示的な highest-stat / special focus / AoE targeting は固有規則を維持する
  - `tank` が `guard` / `Brace` を使った直後は、敵の次の単体行動の対象をその `tank` に lock する
  - 一時 lock の失効後も、通常 weighted targetingでは `tank` passiveが残る
  - lock は enemy の単体攻撃 / 単体 debuff / 単体 ailment / boss-add の単体行動に適用する
  - `Aegis` は lock を発生させない
  - AoE には影響しない

<a id="spec-2-5"></a>

### 2.5 ターゲティング（敵AI）
- 敵の標準ターゲットモードは mixed。
  - 70%: HP 比率重み（`exp(-k×hpRatio)`, 既定 `k=2`）
  - 30%: 一様ランダム
  - 同一対象連打には重みペナルティ（既定 0.4）
- 敵の通常行動抽選は、単体攻撃を高頻度、AoE/デバフを低頻度で混ぜる。
- Enemyの状態異常付与/解除の解禁条件は、今後はExpedition進行・Danger・Enemy table設計と整合させる。旧Wave番号による段階解禁はlegacyであり、上位進行のcanonical条件ではない。
- 特別行動ルーチンを持つのはBoss戦のみとしてよい。Boss Nodeのenemy設計は通常Encounterと別に扱える。

<a id="spec-3"></a>

## 3. Node機能（回復・売買・加入・強化）
- 旧Campの「Battle後に必ず入る万能サービス画面」という意味論は廃止予定とする。
- 既存Camp機能はNodeへ再配置する。`Companion Node` はGM獲得・入替、`Card Shop Node` はカード購入・reroll、`Upgrade Node` はCAP / Slot / GM Quality等、`Rest Node` はHP / MP全回復を担う。
- Food購入は上記すべての通常Nodeで可能だが、Node固有の購入上限を持つ。
- Deck / 馬車編成・Inventory整理をどこまで全Node共通操作とするかは未決であり、本節で確定しない。

### Legacy: Campサービス詳細（機能内容の移設元。タイミング・Wave依存は非canonical）
以下のCamp到達条件、Wave間回復、Camp単位の制限は移設前runtimeの記録であり、Node serviceの将来意味論を規定しない。
### 3.1 回復
- サブバトル間: 生存 GM に `floor(maxHp × healRatioTotal)` を回復。
  - `healRatioTotal = interBattleHealRatio + leaderHealRatioAdd + healUpgradeRatioAdd`
  - `interBattleHealRatio` の基礎値は `0.07`
  - Wayfinder の `leaderHealRatioAdd` は `0`。Wayfinder固有効果はExpedition Foodへ移行する
  - Shop の回復強化は `healUpgradeRatioAdd = 0.01 × 購入回数`
  - Wayfinder + 回復強化3回 の場合、`healRatioTotal = 0.10`
- サブバトル間: 生存 GM に `interBattleMpHealFlatTotal` の MP を回復。
  - `interBattleMpHealFlatTotal = interBattleMpHealFlatBase + leaderInterBattleMpHealFlat`
  - `interBattleMpHealFlatBase` の基礎値は `10`
  - 通常 leader は `+10 MP`
  - Coin-Savant は bonus `+3` を持つため `+13 MP`
  - 固定値回復のため丸めは行わず、`mpMax` でクランプする
- Wave 終了で Camp に入る直前: 生存 GM を全快相当まで回復。
- `HP=0` の GM はその後 Camp 到達時に自動蘇生され、`HP80% / MP100%` で次の Camp を始める。

<a id="spec-3-2"></a>

### 3.2 編成管理
- インベントリと馬車スロット間でカードを移動/入替できる。
- 馬車ごとに weight CAP があり、超過配置は不可
  （GMのweight + 職業カードの合計）> CAP の時，不可．初期 CAP=8
- GM weight は CAP を通じて支払う build コストであり、強い GM ほど deck/build 自由度へ明確な機会費用を課す主ノブとして扱う。
- 職業カードにも card ごとの `weight` があり、CAP では装備中カードの `weight` 合計を使う。
- 職業カードの `weight` は `docs/CONTENT.md` の Cards table にある card ごとの明示値を正とし、`rank` だけで一律には決まらない。
- この pass では `rank` は chain/rarity 用に維持し、card `weight` の source とは切り離す。
- current explicit 例外値として、`Trapper / Sage / Cartographer` の `R1/R2/R3` は `2 / 3 / 4`、`Swordsman R2` は `3`、`Dancer R2/R3` は `3 / 4` を使う。
- DEAD GM は Camp 到達時に自動蘇生される。
  - `campaign / endless / tenwave` 共通
  - `HP = ceil(maxHp * 0.8)`、`MP = maxMp`
  - 手動 revive UI や Gold 支払いはない
- 不要カードは解雇（破棄）できる。
  - 未装備カードの解雇
  - 馬車スロット上カードの解雇

<a id="spec-3-3"></a>

### 3.3 ガードモンスターGM捕獲（加入）
- Camp ごとに候補 4 体から GM を確定勧誘できる。
- product canonical では capture の成功確率 / ベット段階を持たない。
- 各 offer には次の 2 択を出してよい。
  - 通常勧誘: `35G`
  - 品質付き勧誘: baseline 品質より 1 段階上で加入
- 品質付き勧誘の価格:
  - baseline `Q0 -> Q1` 付き加入: `55G`
  - baseline `Q1 -> Q2` 付き加入: `75G`
- この pass では capture から `Q3` へ直接加入させない。
- GM が 3 体いる場合は入替対象を指定して勧誘する。

<a id="spec-3-4"></a>
### 3.4 Shop
- Product canonical の `shop / pricing / reroll / CAP` は本 section と `3.5 GM品質強化` を正とする。
  - `docs/help/**` は本 section と `3.5` に追従する。
  - 旧 `R1 15 / R2 30 / R3 60`、`5 × 2^n`、`CAP 40 / 80 / 120` などの pre-Q pricing は product canonical から外す。
- 基本 6 オファー。購入済み枠は Sold Out になり、リロールまで補充されない。
- inventory 保持数上限は設けない。Shop 購入や free C 受取は `Inventory full` を理由に drop 強制しない。
- 未装備カードの解雇は任意の整理操作として残すが、購入枠を空けるための必須操作ではない。
- shop 構成:
  - `slot 0-4`: 通常枠
  - `slot 5`: premium 枠
  - premium 枠は `R以上確定`、`C` は出ない
  - `SSR` は引き続き shop 常設からは外す
  - premium 枠の主目的は、毎 Camp 少なくとも 1 枚は前向きに悩める候補を保証すること
- 価格（基礎）:
  - `C card`: `12`
  - `R card`: `24`
  - `SR card`: `42`
- reroll cost:
  - 1回目 `4`
  - 2回目 `7`
  - 3回目 `11`
  - 4回目 `16`
  - 5回目以降は `直前 + 6`
  - `Free First Reroll` 取得後は `0 / 4 / 7 / 11 / 16 / ...`
- shop upgrade pricing:
  - `CAP Upgrade`: `30 / 55 / 85 / 120 / 160 / 205 / 255 / 310`
  - `Slot Upgrade`: `45 / 80`
  - `Heal Upgrade`: `18 / 32 / 48`
  - `Free First Reroll Upgrade`: `25`
  - `Reroll Discount`: `30 / 55 / 85`
#### 2026/03/05 追記
レアリティ→rankで統合．旧レアリティはコードに残すが，ドキュメントではrank表記へ置き換え

### 3.5 GM品質強化
- GM 成長の canonical direction は `EXP / 自動レベルアップ` ではなく、Camp で Gold を使う `品質強化` とする。
- 品質段階は `Q0 -> Q1 -> Q2 -> Q3` の 4 段階を正とする。
  - `Q0` は base 品質
  - `Q3` はこの pass の想定上限
- player-facing では companion quality を `等級` として見せてよい。
  - `Q0 = コモン`
  - `Q1 = アンコモン`
  - `Q2 = レア`
  - `Q3 = エピック`
- raw `Q0/Q1/Q2/Q3` は player-facing の主要 UI / help / Result に出さない。
- 品質を 1 段階上げるごとに、その GM の `weight` も `+1` する。
- 同一 Camp で購入できる `GM品質強化` は 1 回までとする。
- これにより Camp では
  - `カード購入`
  - `reroll`
  - `capture`
  - `GM品質強化`
  - `CAP強化`
  のどれに Gold を使うかが主要判断になる。
- `Q0` の base weight は次を正とする。
  - `Mogu 4`, `Garo 4`, `Tobo 3`, `Runo 5`, `Vexa 4`, `Luma 4`, `Pico 3`, `Bibi 3`, `Toma 4`, `Noro 4`, `Koro 3`, `Miri 3`
- 品質強化価格は
  - `Q0 -> Q1`: `25G`
  - `Q1 -> Q2`: `55G`
  - `Q2 -> Q3`: `95G`
  を正とする。
- capture 加入品質は
  - default: `Q0`
  - `campaign`: `Wave10 clear` 後の Camp 以降は `Q1`
  - `endless`: 最初の `boss clear` 後の Camp 以降は `Q1`
  とする。
- premium quality capture は、上記 baseline 品質よりちょうど 1 段階上で加入させる。
  - `Q0` baseline なら `Q1`
  - `Q1` baseline なら `Q2`
  - この pass では `Q2+` baseline や `Q3` direct join は作らない
- `GM品質強化` は購入で over-CAP になっても実行してよい。
  - ただし `次Wave開始` は blocked のまま
  - 解決は `カードを外す / GMを入れ替える / CAP強化を買う`
  - auto-unequip / auto-downgrade は行わない
- `CAP +4` 以降の価格は
  - `+4: 120G`
  - `+5: 160G`
  - `+6: 205G`
  - `+7: 255G`
  - `+8: 310G`
  を正とする。

<a id="spec-4"></a>

## 4. 経済と報酬
- Card Shop / Upgrade / Companionの既存経済機能は、それぞれ対応するNode機能として扱う。
- `Wave clear Gold`、Wave milestone、毎Campの価格段階・品質段階を上位Expedition進行の正本にはしない。ExpeditionにおけるBattle / Boss / Nodeの報酬設計は、Foodと並ぶ経済設計として別途確定する。

### Legacy: Wave / Camp経済表（非canonical）
以下の価格表、Wave報酬、milestone、Camp遷移条件は移設前runtimeの記録であり、Expedition経済の仕様根拠にしてはならない。
- `Campaign` の base wave reward / shop quality / 価格段階は `0.1 Wave構成` の fixed table を正とする。
- `Campaign` の early economy boost は `Wave1-9` の base wave reward にだけ入る。
  - `Wave1-4`: 28 / 31 / 34 / 37 Gold
  - `Wave5-9`: 45 / 48 / 51 / 54 / 57 Gold
  - `Wave10+`: 既存 table のまま
- `Endless` / dev-only `tenwave` の base wave reward は、別 pass で再設計されるまで current runtime の式を使ってよい。
  - `baseGold = 20 + 10 × wave`
  - `scaledGold = floor(baseGold × (1 + leaderGoldBonus) × (1 + cardGoldBonus))`
  - `gold = min(120, scaledGold)`
- spend-side pricing / reroll / CAP / GM品質強化は `3.4 Shop` と `3.5 GM品質強化` を正とする。
- Gold 加算タイミング:
  - Wave 最終サブバトル勝利時に即時加算してから Camp に遷移する
  - 報酬表示は加算済みの値を表示し、再加算は行わない
- Gold 補正:
  - `leaderGoldBonus` は Leader / Perk 由来の Gold 獲得補正
  - `cardGoldBonus` はカード由来の Gold 獲得補正
  - 補正は加算ではなく、`(1 + leaderGoldBonus) × (1 + cardGoldBonus)` の乗算で適用する
- 報酬オーバーレイ表示:
  - `Gold: base + perk + cards = total` の形式で表示する
  - `base` はその mode / wave の canonical base reward を使う
    - `Campaign`: fixed reward table
    - `Endless` / dev-only `tenwave`: `min(120, 20 + 10 × wave)`
  - `perk` / `cards` は cap 適用後の差分として表示し、`base + perk + cards = total` を満たす
- milestone clear reward:
  - pricing table は維持し、milestone 時だけ fixed bonus を上乗せする
  - `campaign Wave10 elite clear`: 追加 60 Gold
  - `endless elite clear`: 追加 25 Gold
  - `endless boss clear`: 追加 55 Gold
  - milestone reward は dedicated overlay で解決し、Camp 遷移前に確定させる
  - product canonical では milestone `boon` / `stat growth` は使わない
- 主な支出先:
  - 捕獲ベット
  - Shop 購入
  - Shop リロール
  - CAP 強化
- `Campaign` では dismissible な job card を解雇すると `floor(standard purchase price * 0.5)` を返金する。
  - starter card も同じ rule に含む
  - 取得経路ではなく、その card の標準価格を基準にする
- 次 Wave に進む条件:
  - 生存 GM が 1 体以上
  - 未装備カード 0
  - capture / shop / freeC の resolved 状態は必須条件にしない

<a id="spec-4-1"></a>
### 4.1 Result 画面のランサマリ
- Result 画面は `eventLog` ではなく、Run 中に蓄積した永続サマリを表示する。
- Result 画面は単なる戦闘ログの拡張ではなく、GM ごとの `role intent -> loadout/deck evidence -> battle evidence -> mismatch hint` を対応づけて読む `build validation view` として扱う。
- Result 指標は、役割意図 / deck 構成 / 戦闘結果の対応関係を読みやすくするものを優先し、direct damage 偏重を避ける。
- v1 は source / target が明確な実績ベース指標を優先し、推定値や複合スコアは後回しにする。
- 上段 overview で最低限表示するもの:
  - 到達 / クリア Wave
  - outcome badge
  - help / back 導線
  - `totalSubBattles` は補助表示してよいが、v1 main view の必須項目ではない
- `Combat Summary`:
  - Result の main view では overview と並ぶ主表示セクションとして扱う
  - Run 全体の以下を表示する
    - 総与ダメ
    - 総被ダメ
    - 回復量合計
    - 状態異常付与回数
    - 状態異常被付与回数
    - stage buff / debuff 付与回数
- 最終採用 GM 一覧:
  - `state.gms` に残っている GM を表示する
  - summary-first とし、各 GM row は `header summary + collapsible detail` を基本形にしてよい
  - header summary で最低限表示するもの:
    - name / type / style
    - joinedWave
    - damageDealt
    - damageTaken
    - alive / down status
  - collapsible detail で表示するもの:
    - 参加 sub-battle 数
    - 最終生存率
    - 戦闘不能回数
    - `participated sub-battle` 基準の平均与ダメ / 平均被ダメ
    - `active期間中チーム与ダメ share`
    - 使用 spell 回数（spell ごと）
    - ward による Ailment 防止回数
    - cleanse 成功回数（self / ally 内訳を含む）
    - self / ally effective healing
  - v1 では途中離脱 GM の別表は出さず、表示対象は引き続き最終採用 GM のみとする
  - `joinedWave` は、その GM が **sub-battle 開始時点で参加可能になった最初の wave** とする
    - 例: Wave6 clear 後の Camp で加入した GM は `joinedWave = 7`
  - 最終生存率は `subBattlesSurvived / subBattlesParticipated`
  - 平均与ダメ / 平均被ダメは `damageDealt / subBattlesParticipated`, `damageTaken / subBattlesParticipated`
  - `teamDamageShareWhileActive` の分母は、その GM が `subBattlesParticipated` に数えられた sub-battle 群における **味方側総与ダメ** とする
    - 基本攻撃 / spell / card 由来を含む
    - その GM 加入前の sub-battle や離脱後の sub-battle は含めない
  - `wardBlockedAilmentCount` は、その GM が付与した active ward が ailment 試行を防いだ回数とする
  - `cleanseSuccessCount` は、その GM が cleanse で成功解除した target 数とする
    - current runtime では `AILMENT_REMOVED reason="cleanse"` 件数と一致する
    - self / ally は target が caster 自身かどうかで分ける
  - `selfHealingDone` / `allyHealingDone` は、その GM が味方 GM に発生させた effective healing を self / ally で分けたものとする
    - overheal は含めない
    - spell / card / revive に伴う HP 復帰を含む
    - system 回復は source GM を持たないため、この指標には含めない
  - v1.5 では healing source split と heal / `Might` / `Aegis` の target observability を `Final GMs` 詳細に追加してよい
    - `spellHealingDone`: healing spell による effective healing 合計
    - `cardHealingDone`: heal card による effective healing 合計
    - `healTargetMap`: 誰へどれだけ effective healing したか（`spell` / `card` sourceKind 付き）
    - `healTargetCounts`: 誰の HP を何回実際に増やしたか（`spell` / `card` sourceKind 付き）
    - `healingBySpell`: healing spell ごとの effective healing 合計
    - `MightTargetCounts`: `Might` を誰へ何回使ったか
    - `AegisTargetCounts`: `Aegis` を誰へ何回使ったか
    - refresh / 上書き cast も target observability として数える
    - `inter-battle heal`、Camp full recovery、revive HP 復帰、非heal spell は source split 指標へ含めない
  - `healingBySpell` は canonical raw に保持してよいが、v1.5 の main Result で必須表示しない
  - これらの途中加入正規化指標 / support observability は overview card に載せず、`Final GMs` セクションの詳細表示に閉じ込める
- `Economy`:
  - player-facing section title は `Shop / Progression` ではなく `Economy` を優先してよい
  - v1 の canonical 範囲は以下とする
    - 終了時残 Gold
    - `resultSummary.shop` から導ける総消費 Gold
    - カード購入数 / `goldSpentOnCards`
    - reroll 回数 / `goldSpentOnRerolls`
    - capture 勧誘回数 / premium capture 回数 / `goldSpentOnCapture`
    - upgrade ごとの `purchases`, `goldSpent`, `currentLevel`, `maxLevel`, `completionWave`
    - `capFulfilledWave`
    - `milestoneBonusGold`
    - milestone history（wave / milestoneKind / bonusGold）
  - `Gold獲得量` や `獲得内訳` は、run 全体 canonical raw が未整備のため v1 main view の必須項目に含めない
  - `totalGoldSpent` は上記 spend raw の合計として derived 表示してよい
  - `milestoneBonusGold` は base wave reward と分けて表示してよい
  - milestone history は `Wave10 elite: +25G` のような時系列表示を許可し、v1 ではこれを推奨する
- `Final Loadout`:
  - 見出しを残した独立セクションとして表示する
  - default collapsed でよい
  - 対象は `state.gms` に残っている最終採用 GM と、その GM に紐づく最終 carriage、および最終未装備 inventory とする
  - 各 GM について carriage の card slot 1-4 を順序保持で表示し、空きは `empty` 等で明示する
  - v1 では固定 wait slot は表示必須にしない
  - 各 equipped / unequipped card で最低限表示するもの:
    - `name`
    - `rank`
    - `chainGroup`（same-id chain 判定に使う group）
    - `weight`
  - `job` / `role` は併記してよいが必須ではない
  - GM ごとに `used CAP / max CAP` を表示する
    - `used = GM weight + その carriage に装備中の card weight 合計`
    - `max = carriage.weightCap`
  - 全体として `used CAP / total CAP` を表示する
    - `used = Σ(最終採用GMのweight) + Σ(全 carriage の装備 card weight)`
    - `total CAP = Σ(carriage.weightCap)`
  - 最終 inventory は、どの carriage slot にも装備されていない card instance 一覧とする
  - `Final GMs` から `Final Loadout` への導線や、CAP 未充足時の空き slot / 残余 CAP 要約は追加してよいが、v1 の必須要件ではない
- Wave Breakdown:
  - 見出しを残した独立セクションとして表示する
  - default collapsed でよい
  - `sub-battle平均ターン数` は Run 全体の `totalTurns / totalSubBattles` とし、この section の summary か lower detail に置いてよい
  - `waveごとの平均被ダメ / 平均与ダメ` は、各 wave の合計値を sub-battle 数で割る
  - `回復量合計` は実際に増えた HP 総量とする
    - 戦闘中回復
    - sub-battle 間回復
    - Camp 全快回復
    - Camp auto-revive で戻る HP
- 状態変化統計:
  - 状態異常は `付与回数 / 被付与回数` を表示する
  - `blocked_by_ward` と `chance_failed` は付与失敗であり、付与回数 / 被付与回数には含めない
  - ward による防止回数は別指標として source GM 側へ帰属して表示する
  - `sleepAttemptCount / sleepSuccessCount / sleepChanceFailedCount` は canonical raw として保持してよい
  - stage は `buff / debuff` の付与回数を表示する
  - stage expiry による system 戻しは回数に含めない
- `directDefeatCause`:
  - raw としては保持してよい
  - v1 main Result の必須表示からは外す
  - player-facing に再表示する場合も、overview の主表示へは戻さず lower detail 扱いにする
- `turnsTaken`, `basicAttackCount`, `spellCastCountsByTag`, `perWaveGmStats`, `healCastSuccessCount`, `avgHealPerSuccessfulCast`, `spellSelfHealingDone`, `spellAllyHealingDone`, `cardSelfHealingDone`, `cardAllyHealingDone`, `MightActiveDamage` は v1 / v1.5 の Result には含めない
- `deck変遷履歴`, `waveごとの装備履歴`, `full replay`, `build recommendation`, `chain効率score` は v1 の Result には含めない

<a id="spec-4-2"></a>

### 4.2 Help 画面
- `/help` はゲーム内の player reference help を表示する独立 route とする
- 文面 source は `docs/help/help_ForPlayer.md` とし、ゲーム内 help はその player-facing copy を表示する
  - ただし gameplay semantics の正本順位は変えず、`docs/IMPLEMENTATION_NOTES.md` を正、`docs/SPEC.md` を観測仕様正本とする
  - `help_ForPlayer.md` は player-facing copy の正本であり、runtime 挙動の裁定元にはしない
  - player-facing UI / Help wording は `docs/help/TERMINOLOGY.md` を正とする
  - `docs/SYSTEM_GLOSSARY.md` は system / developer glossary であり、player-facing glossary にはしない
  - `ptr`, `type/style`, `effectKind`, `spell tag` などの raw developer term は、辞書で明示許可したものを除き player-facing copy に出さない
  - player-facing card / leader wording は raw content `name` / `description` をそのまま見せず、i18n / formatter 層で locale ごとに生成してよい
  - 語彙選定は `docs/help/TERMINOLOGY.md`、runtime 文面 template は `src/i18n/ja.ts` / `src/i18n/en.ts` を正とする
  - formatter は locale asset から `messageId` を引いて引数を渡す役割に留め、locale ごとの sentence 本文を実装内に持たない
  - card title は `job + rank` を優先し、raw action 名は title に使わない
  - `/help` は player-facing `guidebook` surface とみなし、体系的に読む知識を集約する
  - `help bubble` は `/help` とは別の UI 補助で、明示的な help trigger にだけ紐づく短文補足とする
  - 既存 tooltip は entity detail を担当し、help bubble と責務を混ぜない
  - `help bubble` の trigger は `?` icon などの明示 affordance を正とし、desktop では hover / focus、touch では tap で開いてよい
  - `help bubble` の文量は `1〜2 文` を上限とし、必須知識を bubble 専用に隠さない
  - panel 見出し下の説明文は、読み方や導線案内に限るなら bubble へ移してよいが、blocker 理由や初見必須の案内は常設で残す
  - `card category` や spell / status 一覧のような factual reference は guidebook 側で扱い、重複手書きより generated / structured source を優先する
  - `職業カード連携ランク表` は `docs/help/help_ForPlayer.md` に置いてよい
    - ただし意味論の裁定元ではなく、`IMPLEMENTATION_NOTES` / `SPEC` / `CONTENT` の player-facing 要約として扱う
- Camp first-run guided overlay:
  - Camp の guided overlay は first-run guided presentation tutorial として扱ってよい。
  - 自動表示は、local profile 上で最初の pre-`Wave1` Camp へ入った瞬間に 1 回だけ行う。
  - `初回 run` は product path 上の local profile / local save に対して未視聴フラグで判定してよい。run ごとには繰り返さない。
  - 初回の自動表示対象は `Campaign` / `Endless` の product mode でよく、dev-only path は必須対象にしない。
  - overlay は guided presentation tutorial であり、mandatory task gate ではない。
  - step は `次へ` だけで進めてよく、対象操作の実行を必須にしない。
  - `Skip` と close は許可してよい。どちらも「今回は閉じる」と同義で、同 run 中は再表示しない。
  - 自動再表示は future run でも行わず、必要なら Camp からの手動再表示だけを許可してよい。
  - `Next` に応じて、overlay が Camp 側の対象 tab / spotlight / callout / scroll / focus を切り替えてよい。
  - overlay 表示中は背景操作を止めてよい。target highlight は置いてよいが、対象操作の実行は要求しない。
  - 初回 step 順は次を正としてよい。
    - `Companion Capture`
    - `Standard / Premium`
    - `CAP / Companion Cost`
    - `Shop card / equip`
  - `help bubble` は局所補足、`/help` guidebook は恒常知識、guided overlay は初回の guided presentation とし、責務を分ける。
  - 将来の action-required tutorial は別 contract として分けてよい。
- v1 の導線:
  - 必須: `start`, `camp`, `result`
  - 非対象: `reward`, `run`
- `/help` の戻り先:
  - `start`, `camp`, `result` のいずれかから入った場合は、呼び出し元へ戻れる
  - 直接アクセスや不正な戻り先指定では `start` を既定の戻り先としてよい
- 表示形式:
  - markdown 直描画でよい
  - H2 を主章として TOC を生成する
  - H3 は本文内の節見出しとして扱い、v1 では別タブ化しない
  - desktop では左 TOC、mobile では上部の章ジャンプ UI を優先してよい
- locale:
  - v1 では日本語文面のみを canonical とする
  - locale `en` でも help は利用可能とし、日本語のみ対応中である旨の短い注意文を出したうえで同じ内容を表示してよい
- v1 非対象:
  - 検索
  - glossary 連携
  - card / enemy DB 連携
  - contextual tooltip 連動
  - developer 向け docs / SPEC 導線

<a id="spec-5"></a>

## 5. Expedition難易度とEnemy出現
- Edge Danger（★1〜★5）はEncounter probability、Enemy generation、Enemy table、Enemy budget / strengthへ影響してよい。ただし内部値をplayer-facingに直接表示しない。
- Map内のLocal DepthとMap番号による進行が、上位の難易度progressionを形作る。Map番号による具体的Enemy scalingは未決である。
- BossはLocal Depth 10のBoss Nodeにのみ置く。旧Wave10/20の固定Boss cadenceはcanonicalではない。

### Legacy: Waveスケール、敵数、予算分割（非canonical）
以下のWave番号ベースの敵生成・Boss詳細は現行runtimeの記録であり、Danger / Local Depth / Map進行の将来仕様を規定しない。
- 敵数テーブル:
  - Wave 1-6: 3
  - Wave 7-8: 4
  - Wave 9: 5
  - Wave 10: 3（Boss+Adds）
- Wave 予算（敵 HP 総量）:
  - `base = 90 + 10×(wave-1)`
  - Wave10 は `×1.5` の補正
  - さらに `enemyBudgetMul`（下限 0.05）を乗算
- 通常敵 SPD:
  - `Raider Slug = 1.00`, `Thorn Wolf = 1.25`
  - 通常敵生成時、基礎SPDが高い順で最大 `2` 体は `+0.02〜+0.06` の upper-roll、それ以外は `-0.06〜+0.06` の通常ロールを使う
- サブバトル予算は均等配分し、丸め差を再配分する（サブバトル数仕様は §0 の暫定値に従う）。
- Wave 7 以降は敵の状態異常付与/解除を段階的に解禁する（難易度調整の一環）。
- 特別行動ルーチンを持つのは Wave 10 Boss 戦のみ。
- Wave 10 Boss:
  - 構成: Boss1 + Add2（HP 60/20/20 配分）
  - Boss 5 ステップループ
    - 1-3: チャージ
    - 4: 全体割合ダメージ（各 GM 最大 HP の 18%）
    - 5: 単体攻撃
  - Add は前半攻撃、後半デバフへ遷移。

<a id="spec-6"></a>

## 6. UIに表示される情報（隠し情報の明示）
UIデザインの詳細（レイアウト/見せ方/状態別表示）は `docs/ui_design/battle/README.md` を参照する。
### 表示される情報
- 現在Map、Local Depth、現在Node、隣接EdgeのDistanceとDanger、Gold、Food
- Visibilityは暫定として、現在Nodeから直接選択可能な隣接Nodeと、その1 Node先までを表示候補とする。
- GM は HP 実数・CT・SPD を表示する
- 敵は HP bar と %・CT・SPD を表示し、HP 実数は表示しない
- Ailment（1つ）と残ターン
- `bind` と残ターン
- stage（ATK/DEF/SPD の上下）
- 直近イベントログ
- Battle終了後のlive battle log履歴の保持・クリアは、Encounter終了とNode到着のUI遷移に合わせて扱う。前Encounterの情報を次Encounterのlive surfaceへcarry overしてはならない。
- 戦闘ログの手番groupingはeventごとのactor kindで行い、current Encounterの敵一覧に依存しない。
- 過去Encounterの敵ログもraw unit idではなく名前で表示する。
- Encounterをまたいで前戦闘の残りhit / 追加効果が次Encounterの敵へ入ることはない。
- Ailment付与が排他でMISSした場合、ログに理由（例: already afflicted）を表示する。
- ward による Ailment 防止が発生した場合、ログ上は `BLOCK` として表示する。
- battle log は `group header + child line` の簡潔な文型を許可する。
  - header は source と action block を主に示す
  - child line は target と結果を主に示す
- AoE の child line では source の反復を省略してよい。
  - header で source/action が分かる場合、child は `対象 + 結果` を優先する
  - child を列挙する場合、header に full target list を重複表示しない
- self-target の buff/debuff では `X が X に ...` の重複表現を避ける。
  - grouped 文脈では effect/result だけの短い child line にしてよい
  - 単独行が必要な場合は `X に ...` の target-centered form を優先する
- 同一 action / 同一 source / 同一 target の複数 stage 変化は、1 target 1 line に集約してよい。
  - duration や current stage の meta は共有できるなら 1 回にまとめる
- `Brace / guard` を除く buff/debuff の log は stage 基準で表現する。
  - `DEBUFF_APPLIED` が runtime に残っていても、player-facing では独立 mechanic として再説明しない
  - debuff の正は `STAGE_CHANGED` 由来の `ATK/DEF/SPD +/-n` と持続ターンである
- 手番 Queue（次行動予告）
- enemy target preview は hidden-info 扱いを基本とする。
  - `lockedTargetGmId` による単体 target lock のように、engine が次 target を既に拘束している場合だけ表示してよい
  - mixed / random / weighted の未確定 target は表示しない
  - UI heuristic による `次の狙い` を確定 intent として見せない

### 非表示または直接表示しない情報
- 乱数ロール値（ダメージ乱数、抽選結果の内部乱数）
- 敵行動の重みテーブル（単体/AoE/デバフの抽選比率）
- ターゲット重み計算の内部値（HP 比率重み、連打ペナルティ）
- mixed / random / weighted target selection の未確定 preview
- Node内の内部フラグ（処理済み判定、保留購入インデックス、Food購入済み量）

<a id="spec-7"></a>

## 7. 具体例（Expeditionミニシナリオ）
1. Playerは現在Nodeから隣接Edgeを選び、Distance 3・Danger ★★★☆☆のEdgeをTraverseする。
2. Foodが2なら2を消費し、不足する1距離に対応するHP penaltyを受けるが、移動自体は成立する。
3. Encounterが発生した場合だけBattleを解決する。GM#1は通常のCT / Deck / Cardルールに従って行動する。
4. Battle後、Destination Nodeへ到着する。Card Shop Nodeならカード購入とreroll、Rest NodeならHP / MP全回復を利用できる。
5. Playerは先へ進むことも、既知Nodeへ戻って補給・編成調整をすることもできる。既踏Edgeの再通過にもEncounterリスクがある。

<a id="spec-8"></a>

## 8. 不変条件（Invariants）
- 1 馬車 = 4 カードスロット + 1 wait スロット（5 周期固定）。
- デッキ先頭は GM 行動 1 回につき 1 ステップ進む（敵行動では進まない）。
- Ailment は常に 0 または 1 種。
- `bind` は Ailment / ward とは独立して保持される。
- ward は Ailment とは独立して保持される。
- stage は常に -3..+3。
- def は常に 0..10。
- インベントリ保持数上限は設けない。
- Run 中の参加 GM 数は 1..3。
- Edge TraversalはFood不足だけを理由に禁止されない。
- Edgeは原則双方向であり、Boss Node以外の通常Nodeへ戻れる。
- 通常BattleはEdge Encounterだけで発生し、Boss BattleはLocal Depth 10のBoss Nodeだけで発生する。

### Battle Tactic / 作戦

- Battle開始前にParty Tacticを1つ選択する。選択肢は `Balanced / Assault / Sustain / Disrupt`（バランス / 攻め切れ / 持久戦 / 崩せ）の4種とする。
- TacticはBattle開始後から終了まで固定する。Battle中およびPause中の変更は認めない。
- Tacticは、既存GMのstyle/個性を保ったまま、GM native action selection、AI target selection、native spellのMP usageへparty-level biasを与える。
  - Balanced: 現行AIを基準に攻撃と支援を状況対応する。
  - Assault: 低HP敵へのfinishと攻撃行動を強める。
  - Sustain: 回復開始を早め、非緊急native spellでMP reserveを割らないようにする。
  - Disrupt: support-like enemyと有効なcontrol actionへのsoft biasを強める。
- AIがtargetを決めるCarriage Cardにはtarget biasを反映してよい。一方、Carriage DeckのCard使用可否、実行順、chain、slot pointer、deck cycleはTacticで変更しない。
- 新RunはBalancedで開始する。Battle終了後は直前の選択を保持し、次Battleのidle中に変更できる。

<a id="spec-9"></a>

## 9. 未決事項（Decision Pending）
### Expedition
- Food価格の最終値（MVP temporary tuningは1 Gold）。
- 各NodeのFood購入上限の最終値（MVPはDepth別stock tableを使用）。
- Food不足1あたりのHP penalty式。
- Danger ★1〜★5と内部Encounter率の対応。
- DangerとEnemy table / enemy budgetの具体的対応。
- 3-band均等配置を維持した上での、service余剰quotaや個別Node割当の追加制約。
- MVP後のNode配置保証の改訂要否（MVPは各bandにCompanion / Card Shop / Upgrade各1以上、Auxiliary Rest exactly 2）。
- Visibilityの最終仕様（MVPはcurrent / 1-hop / 2-hop preview）。
- 既知Node情報の最終保持方法（MVPではRun中保持）。
- Run全体のScore式。
- Map番号によるEnemy difficulty scaling。
- Boss直前EdgeのDanger / Distance制約。
- Deck / Inventory操作を全Node共通とするか。
- Boss撃破時の回復・補給処理をMVP後に導入するか（MVPではなし）。

### 戦闘・カード等の既存未決事項
1. 4 連携（tier4）の発動制約
- 記述A: 「5ターンに1度のクールダウンあり」 (`docs/DECISIONS.md` 3.3.3)
- 記述B: 「MVPではクールダウンなし」 (`docs/DECISIONS.md` 16-4)
- 現状実装: クールダウンなし
- 暫定方針: MVP はクールダウンなしを採用し、差別化は将来導入。

2. Ailment 脅威度優先の並び
- 記述A: `Poison < Sleep < Silence` (`docs/battle_status_design.md`)
- 記述B: 実装は `Sleep > Silence > Poison` 優先で対象選定
- 暫定方針: 実装に合わせた運用を継続し、次調整でどちらを正とするか確定。

3. Leader 仕様の位置づけ
- 記述A: MVP では leaders をオミット (`docs/DECISIONS.md`)
- 記述B: 実装は 3 leaders 選択を持つ（現状 passives は空）
- 暫定方針: 表示・開始プリセットとしては有効、passive 差分は未導入扱い。

4. 職業名の正規表記
- 記述A: 医術士 (`docs/battle_status_design.md`)
- 記述B: 医術師 (`docs/cards_design.md`)
- 暫定方針: 本仕様では「医術士」を正規表記とする。

5. レジスト（状態異常/バフデバフ耐性）の設計
- 未決論点:
  - 有無: レジストを導入するか（現状は未導入）
  - 対象: Ailment のみか、stage を含むバフ/デバフ全体か
  - 導入タイミング: MVP後すぐか、エンドレス/高難度導入時か
- 暫定方針: 現行 Run には導入しない。難易度調整の余地として未決維持。

6. Legacy Wave サブバトル構造
- 旧 `Wave1-9=3戦 / Wave10=1戦`、Wave10/20 cadence、毎Wave Campの仕様はExpedition上位進行へ置換済みであり、Decision Pendingではない。

7. GM品質強化の exact table
- 解消済み:
  - product canonical は Camp の `品質強化` を GM 成長の主軸とする
  - 品質段階は `Q0 -> Q1 -> Q2 -> Q3`
  - milestone `stat growth` / boon は product canonical から外し、milestone reward は Gold bonus に一元化する
- 残件:
  - 既存の細かい shop upgrade 群をどこまで残すか
## Battle action presentation

A resolved native activation is shown as actor announcement, target intent visualization, result visualization, and then an optional Carriage follow-up before reset. Intent and result are drawn on the continuing Battlefield rather than in a full-screen action modal. Carriage remains a follow-up within the GM native activation and does not receive another actor announcement.

Intent routing reserves the space between Enemy and Ally Action Lines as its turning and branching corridor: Actor and Target zones expose horizontal leads, while vertical movement and AoE branching occur inside the corridor. An intent reaches its complete arrow and holds briefly before result impact begins. Self and same-side support actions use the same corridor, and damage/heal values appear at a stable target-portrait anchor.

Known actions are presented by their resolved meaning: attacks, healing, defense, beneficial support, and harmful support use distinct typed visual categories. Guard, MP restoration, Cleanse, and Gold-multiplier support must not appear as unknown actions. A charge/preparation action, a skipped activation, or an unknown action with no target is shown locally on its actor rather than with a directionless edge; only a target-bearing unknown action uses the neutral fallback edge.

Presentation does not delay Engine resolution. Each native or Carriage action boundary records a compact before/after Battle-unit visual snapshot: announcement and intent show the state immediately before that action, result shows the state immediately after it, and resetting retains the final after-state until CT resumes. A lethal action's after-state includes the defeated unit but excludes later Expedition Heal, Boss-clear full recovery, Camp recovery, rewards, node arrival, and next-Map or next-Battle replacement. Battlefield actors, Status HUD, and Battle unit details use the same presentation display state, with the existing Action Line CT latch applied last.

The normal Ally Status HUD prioritizes numeric HP/MP, prominent ATK/DEF/SPD stage direction, and the current Carriage cycle. Compact CT percentage and absolute SPD are omitted from this surface because CT is read from Battlefield position and exact SPD remains available in unit details. The Carriage is shown as five physical chambers (four Card slots plus fixed WAIT): NEXT is fixed at the top while authoritative deck progression rotates the chambers counter-clockwise. CAP is displayed with the Carriage and continues to mean GM weight plus equipped Card weight.

The lower Ally Status HUD reserves three fixed companion columns. One- and two-companion parties leave unused columns blank rather than enlarging the remaining cards. The Enemy Status HUD remains responsive to Encounter size, but each Enemy card uses the same information order and scale: numeric current/max HP and MP with gauges, followed by ATK/DEF/SPD stage chips using the same arrow grammar as Allies. Normal lower Enemy cards omit CT percentage, absolute SPD, and diagnostic status text; those authoritative values remain available in Battlefield position and unit details.

For a Carriage follow-up, the currently resolving chamber remains at the fixed top NEXT position through Carriage intent and result. Only after the result presentation completes does the chamber ring advance counter-clockwise to the Engine's already-resolved next slot; this short mechanical advance completes before CT or the next queued presentation resumes. A large standalone `↺`, without a hub background or border, is the persistent direction cue and does not expose the internal deck-cycle number.

The Revolver advances for every authoritative Carriage Deck step, not only a played Card. Empty, consumed, WAIT, and missing Card/definition steps keep their current chamber at NEXT through the owning native result, then perform the same counter-clockwise mechanical advance before CT resumes; they do not create a Card action presentation. A terminal native action or Enemy action with no Deck Step does not advance a Revolver.
## Expedition Companion Roster

- Expeditionで所有するCompanionは、最大3体のActive Partyと非ActiveのReserveに分かれる。戦闘へ参加するのはActive Partyだけで、ReserveはCT、target、damage/heal、Carriage action、battle metricsへ入らない。
- Activeが3体未満のCaptureはActiveへ、3体時のCaptureはReserveへ加入する。所有済みCompanionはActive/Reserveのどちらにいても再度offerされず、Captureのために育成済みCompanionを破棄しない。
- 非戦闘のExpedition画面ではActive slotとReserveを入れ替えられる。Companionのidentity、Quality、HP/MP、permanent growthは保持し、Carriage/DeckはActive slot側へ残る。
- Food shortageはCaravan全体（Active+Reserve）へdamageを与え、RestおよびBoss/Map clearのfull recoveryはCaravan全体を回復する。通常Battleと通常Encounter field recoveryはActiveだけを対象とする。
- GM Qualityの有料UpgradeおよびMap-clear無料報酬はReserveもtargetにできる。

## Expedition Enemy Progression

- Expeditionの敵構成と能力曲線はMap番号を正本として段階解放する。序盤はTank/Striker/Scout、中盤でHealer/Caster/Buffer/Debufferを順に導入し、Map 7以降は全archetypeを候補とする。
- Normal EncounterはMap進行とroute Dangerを別軸として扱う。Mapはrun全体のATK/INT・DEF・SPD・HP成長、Dangerは局所的なoffense pressureを表す。
- 各Map Bossは既存Normal Enemy archetypeの決定的な組み合わせであり、Map 1は2体、Map 2-8は3体、Map 9-10は4体とする。専用AI/Spell/Enemy contentは追加しない。
- synthetic Waveは互換用表示・metricsとして残るが、Expeditionの敵構成・stat・HPを決定しない。Campaign/Endless/TenwaveのWave-based generationは従来どおりである。
- `tank` archetypeのrole-aware action selectionは、生存Enemyが2体以上なら既存の`single 35 / defensive 65`、自身だけなら`single 85 / defensive 15`を使う。last survivorでもGuard可能性を残し、他archetypeのfamily weightは変更しない。このcontext ruleはNormal/Bossのtyped Tankへ共通適用する。
- Escalation v1.1はMap 1を据え置き、Map 2～10のNormal/Boss ATK・INT、DEF、SPD倍率だけをより急な単調曲線へ更新する。Normal/Boss HP、composition/unlock、Enemy count、Danger倍率、MP、Gold/Food/CAP/Quality、Player contentは変更しない。

### DEV Combat Fixtures

- Development buildはMap 1～10のNormal/Bossを直接開始するcombat benchmark画面を持つ。敵は本番Expedition stagingから生成し、Player側は5段階の代表buildを使う。
- Fixtureはcombat比較専用であり、Gold・Food・route・shop等の実run progressionを再現しない。Production Start flowとruntimeには公開しない。
