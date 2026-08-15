# Caravan Roguelite

> 🚧 **WORK IN PROGRESS / PLAYABLE PROTOTYPE**
>
> これは完成品ではなく、ゲームデザインの検証用に作っているプレイ可能なプロトタイプです。デバッグ表示、未調整の数値、仮UI、突然の仕様変更などが普通にあります。

**Play:** https://caravan-roguelite.vercel.app

## これは何？

キャラバンを編成し、遠征させ、戦闘を観測し、壊れたところを直してまた送り出すローグライトです。

中心に置いているループはかなり単純です。

```text
Build
  ↓
Run
  ↓
Observe
  ↓
Diagnose
  ↓
Rebuild
  └──────→ Run ...
```

戦闘中の操作量を増やすより、**戦闘前に何を組んだか／実際にどう動いたか／なぜ勝った・負けたか／次に何を変えるか**を重視しています。

## 現在の主な要素

- キャラクター（GM）編成
- カード／デッキ構築
- 独立CTによるリアルタイム自動戦闘
- キャラバン側のカード発動
- 敵の役割・AI・編成差
- Expedition形式のマップ進行
- Foodを使った移動コストと強行軍
- Nodeごとの補給・強化・編成変更
- Mapごとの敵強化とBoss戦
- 戦闘中の意図・行動・結果の可視化

## WIPについて

現状は「商品として完成させる」よりも、**このゲームループが本当に面白いかを動く形で検証すること**を優先しています。

そのため、以下は仕様です。

- デバッグ用の表示や開発痕跡が残っています
- バランスは随時変わります
- UI/UXは未完成です
- コンテンツ量はまだ少なめです
- セーブ互換を保証しません
- ある日突然ゲームルールが変わる可能性があります

## なぜ作っているの？

「構築すること自体は楽しいのに、完成した構築を試す場所が足りない」というゲームを遊んでいて、だったら**構築 → 試験 → 診断 → 再構築**を最初からゲームの中心に置けばいいのでは、と思ったのが大きな動機です。

詳しい恨みと設計思想はこちら。

👉 **[DQMに対する恨みつらみ.md](./DQMに対する恨みつらみ.md)**

## Development

```bash
npm install
npm run dev
```

主な確認コマンド:

```bash
npx tsc --noEmit
npm run lint
npm run build
npm run regression:smoke
```

Expeditionやbattle周辺には追加のsmoke testがあります。`package.json` を参照してください。

## 技術構成

- Next.js
- React
- TypeScript
- Zustand
- PixiJS
- Tailwind CSS
- Vercel

戦闘engineとUIは可能な範囲で分離し、表示側の都合で戦闘ロジックやRNGを変えない方針です。

## Status

**Playable, very WIP.**

完成品を期待するとたぶん困ります。変なゲームデザインの実験装置を見るつもりで触ってください。

---

本作は個人制作の非公式作品であり、株式会社スクウェア・エニックス、ドラゴンクエストシリーズその他の既存ゲーム/IPとは一切関係ありません。

## License

This project is licensed under the [MIT License](./LICENSE).

Unless otherwise noted, the license applies to the code, documentation,
and included assets in this repository.

The included character images were generated using generative AI.
To the extent that copyright or other applicable rights exist in those images
and are held by the author of this repository, they are provided under the
same MIT License.
