// scripts/fill_gm_weight.ts
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

type GMStyle = "tank" | "rush" | "stable" | "support" | "cannon" | "swift";

type Range = readonly [number, number];

const STYLE_WEIGHT_RANGE: Record<GMStyle, Range> = {
  tank: [5, 6],    // heavy
  cannon: [5, 6],  // heavy
  stable: [3, 4],  // mid
  support: [3, 4], // mid
  rush: [1, 2],    // light
  swift: [1, 2],   // light
} as const;

// idから決定的に0/1を作る（毎回同じ結果になる）
function pickIndexFromId(id: string): 0 | 1 {
  // 軽いハッシュ（FNV-1a風）
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2 === 0 ? 0 : 1;
}

function computeWeight(gmId: string, style: GMStyle): number {
  const [lo, hi] = STYLE_WEIGHT_RANGE[style];
  const idx = pickIndexFromId(gmId);
  return idx === 0 ? lo : hi;
}

function isPropertyNamed(p: ts.ObjectLiteralElementLike, name: string): boolean {
  return (
    ts.isPropertyAssignment(p) &&
    ((ts.isIdentifier(p.name) && p.name.text === name) ||
      (ts.isStringLiteral(p.name) && p.name.text === name))
  );
}

function getStringPropValue(obj: ts.ObjectLiteralExpression, prop: string): string | null {
  const entry = obj.properties.find((p) => isPropertyNamed(p, prop));
  if (!entry || !ts.isPropertyAssignment(entry)) return null;
  const init = entry.initializer;
  if (ts.isStringLiteral(init)) return init.text;
  return null;
}

function main() {
  const args = process.argv.slice(2);
  const target = args[0] ?? "src/engine/content/gm.ts";
  const write = args.includes("--write");
  const backup = args.includes("--backup");

  const abs = path.resolve(process.cwd(), target);
  const srcText = fs.readFileSync(abs, "utf8");

  const sf = ts.createSourceFile(abs, srcText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  const edits: Array<{ pos: number; text: string }> = [];

  function visit(node: ts.Node) {
    // export const GM_DEFS = { ... }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "GM_DEFS" &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      const gmDefsObj = node.initializer;

      for (const prop of gmDefsObj.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name)) continue;
        const gmKey = ts.isIdentifier(prop.name) ? prop.name.text : prop.name.text;

        if (!ts.isObjectLiteralExpression(prop.initializer)) continue;
        const gmObj = prop.initializer;

        const hasWeight = gmObj.properties.some((p) => isPropertyNamed(p, "weight"));
        if (hasWeight) continue;

        // style: "tank" 等を読む
        const styleRaw = getStringPropValue(gmObj, "style");
        if (!styleRaw) {
          throw new Error(`GM '${gmKey}' に style が無い/文字列でないため weight を決められません。`);
        }
        if (!Object.prototype.hasOwnProperty.call(STYLE_WEIGHT_RANGE, styleRaw)) {
          throw new Error(`GM '${gmKey}' の style='${styleRaw}' が未知です。`);
        }
        const style = styleRaw as GMStyle;

        // id: "xxx" を読む（無ければキーを使う）
        const gmId = getStringPropValue(gmObj, "id") ?? gmKey;

        const w = computeWeight(gmId, style);

        // 最後のプロパティの直後に `,` があるか等で差分を入れる位置を調整
        const lastProp = gmObj.properties[gmObj.properties.length - 1];
        const insertPos = lastProp.end;

        // 既存のインデントを推定（直前行の空白）
        const before = srcText.slice(0, lastProp.getStart(sf));
        const lastLine = before.slice(before.lastIndexOf("\n") + 1);
        const indentMatch = lastLine.match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : "    ";

        // `spellIds: [...]` の後ろに weight を足す（末尾）
        // 例:
        //   spellIds: [],
        //   weight: 5,
        const textToInsert = `\n${indent}weight: ${w},`;

        edits.push({ pos: insertPos, text: textToInsert });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  if (edits.length === 0) {
    console.log("No changes. (weight already present on all GMs)");
    return;
  }

  // 位置が後ろからの方が安全
  edits.sort((a, b) => b.pos - a.pos);

  let out = srcText;
  for (const e of edits) {
    out = out.slice(0, e.pos) + e.text + out.slice(e.pos);
  }

  if (!write) {
    console.log(out);
    console.log(`\n[DRY RUN] ${edits.length} GM(s) would get weight. Use --write to apply.`);
    return;
  }

  if (backup) {
    fs.writeFileSync(abs + ".bak", srcText, "utf8");
    console.log(`Backup written: ${abs}.bak`);
  }

  fs.writeFileSync(abs, out, "utf8");
  console.log(`Updated: ${abs} (${edits.length} GM(s))`);
}

main();