# BALANCE.md（バランス調整方針）

## 0. 目的と指標
- 本書は「なぜこの数値/方針にしたか」を残す調整理由の正本です。
- 主指標（例）:
  - `winRate`, `avgWave`
  - `avgShopRerollCount`, `avgShopBuyCount`, `avgGoldEnd`
  - `avgRealizedRateTier2`, `avgRealizedRateTier3`
  - `firstDeathTick`, `overkillDamage`（波動計測）
- 参照:
  - 定義値: `docs/CONTENT.md`
  - 観測挙動: `docs/SPEC.md`
  - 実装意味論: `docs/IMPLEMENTATION_NOTES.md`

## 1. 難易度スケール方針
- Wave進行で敵数を段階増加（1→2→3→4→5）し、終盤圧を作る。
- 敵予算（HP総量）は `base + wave係数` で増やし、Wave10はBoss補正を掛ける。
- Wave内サブバトル予算は均等配分＋端数再配分で、難易度の極端な偏りを抑える。
- Boss戦は例外ルーチンを持たせ、通常Waveとの差分を明確化する。

## 2. 回復・経済・アップグレードの調整方針
- 戦闘間回復（`interBattleHealRatio`）は継戦性の基礎値とし、短期的な事故率を調整するレバーとして扱う。
- Camp到達時の回復は、次Waveでの編成判断を優先させるため「全快相当」前提を維持する。
- 経済は「購入」と「リロール」のトレードオフを中心に設計する。
  - リロールコストは指数増加にし、連打を抑制する。
  - 高額アップグレードは中長期リターン（CAP等）に寄せる。
- アップグレード機能は有効/無効フラグで段階導入し、live調整時の破壊範囲を限定する。

## 3. 状態異常/魔術の解禁を難易度調整として扱う理由
- 状態異常は戦闘テンポと事故率に直接効くため、Wave>=7で段階解禁する。
- これにより序盤は基礎ループ理解を優先し、中盤以降で対処判断（Cleanse/targeting/MP管理）を要求できる。
- Boss戦は専用行動ルーチンで難易度の山を作り、通常敵は共通ルーチンで学習可能性を担保する。

## 4. 主要な調整ログ
| 日時（JST） | 変更 | 理由 | 影響 | 参照（commit / 出力） |
|---|---|---|---|---|
| 2026-03-04 15:56 | Queue前提（SPD stage/tie）とconsumed解除条件を修正 | NOTESとの整合維持、再発防止 | 行動予告の妥当性向上、連携消費解除の境界値修正 | `33ce6a1`, `IMPLEMENTATION_LOG.md` |
| TBD | - | - | - | - |

## 5. Heal Upgrade �����l�����i�������� floor �O��j
- �O��:
  - `interBattleHealRatio = 0.07`
  - �񕜎�: `floor(maxHp * 0.07 * healMultiplier)`
  - Upgrade �� `+5%` multiplier �����Z�W�v
  - Wayfinder �͒ǉ��� `+5%`
- GM�ʂ� 1 �񂠂���񕜗�:

| GM | HP | base | up1 | up2 | up3 | wf | wf+up1 | wf+up2 | wf+up3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Warrior-A | 120 | 8 | 8 | 9 | 9 | 8 | 9 | 9 | 10 |
| Warrior-B | 105 | 7 | 7 | 8 | 8 | 7 | 8 | 8 | 8 |
| Hybrid-A | 100 | 7 | 7 | 7 | 8 | 7 | 7 | 8 | 8 |
| Hybrid-B | 90 | 6 | 6 | 6 | 7 | 6 | 6 | 7 | 7 |
| Mage-A | 85 | 5 | 6 | 6 | 6 | 6 | 6 | 6 | 7 |
| Mage-B | 75 | 5 | 5 | 5 | 6 | 5 | 5 | 6 | 6 |

- �ǂݕ�:
  - `up1/up2/up3` �� Heal Upgrade Lv1/Lv2/Lv3 �̂݁B
  - `wf` �� Wayfinder �̂݁B
  - `wf+up3` �� Wayfinder + Heal Upgrade Lv3�B
- �܈�:
  - Heal Upgrade �͑����� GM �� Lv1 �̑̊������o�ɂ����B
  - ���̂��߉��i�т͑��̉i�� upgrade ��薾�m�Ɉ����u���K�v������B
