import fs from "node:fs";
import path from "node:path";

type CardRow = {
  id: string;
  name: string;
  description: string;
  job: string;
  rank: 1 | 2 | 3;
  weight: number;
  uiRole: "atk" | "def" | "heal" | "arcane" | "utility";
  uiShort: string;
  uiTarget: string;
  props: Record<string, unknown>;
};

const REQUIRED_HEADERS = [
  "id",
  "name",
  "description",
  "job",
  "rank",
  "weight",
  "uiRole",
  "uiShort",
  "uiTarget",
  "propsJson",
] as const;

const ALLOWED_UI_ROLE = new Set<CardRow["uiRole"]>(["atk", "def", "heal", "arcane", "utility"]);
const IGNORED_PROP_KEYS = new Set([
  "id",
  "name",
  "description",
  "job",
  "rank",
  "uiRole",
  "uiShort",
  "uiTarget",
  "rarity",
  "weight",
]);

const CONTENT_PATH = path.join(process.cwd(), "docs", "CONTENT.md");
const OUTPUT_PATH = path.join(process.cwd(), "src", "engine", "content", "cards.ts");

function normalizeLf(value: string): string {
  return value.replace(/\r\n/g, "\n");
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) {
    throw new Error(`Invalid table row format: ${line}`);
  }
  const body = trimmed.slice(1, -1);
  return body.split("|").map((cell) => cell.trim());
}

function extractCardsTable(content: string): { headers: string[]; rows: string[][] } {
  const lines = normalizeLf(content).split("\n");
  const headingIndex = lines.findIndex((line) => /^##\s+(?:\d+\.\s*)?Cards\b/.test(line.trim()));
  if (headingIndex < 0) {
    throw new Error("Cards section not found. Expected a heading like `## Cards`.");
  }

  let tableStart = -1;
  for (let i = headingIndex + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^##\s+/.test(trimmed)) {
      break;
    }
    if (trimmed.startsWith("|")) {
      tableStart = i;
      break;
    }
  }
  if (tableStart < 0) {
    throw new Error("Cards table not found under Cards section.");
  }

  const tableLines: string[] = [];
  for (let i = tableStart; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed.startsWith("|")) {
      break;
    }
    tableLines.push(lines[i]);
  }
  if (tableLines.length < 3) {
    throw new Error("Cards table is too short.");
  }

  const headers = parseTableRow(tableLines[0]);
  const rows = tableLines.slice(2).map(parseTableRow).filter((row) => row.some((cell) => cell.length > 0));
  return { headers, rows };
}

function assertRequiredHeaders(headers: string[]): void {
  const missing = REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length > 0) {
    throw new Error(`Cards table is missing required columns: ${missing.join(", ")}`);
  }
}

function asObject(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${context} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function assertNoLegacyPowerKey(value: unknown, context: string): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoLegacyPowerKey(entry, `${context}[${index}]`));
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, "power")) {
    throw new Error(`${context} must not include legacy key \`power\`.`);
  }
  for (const [key, child] of Object.entries(record)) {
    assertNoLegacyPowerKey(child, `${context}.${key}`);
  }
}

function parseCardsRows(headers: string[], rows: string[][]): CardRow[] {
  const headerIndex = new Map(headers.map((header, index) => [header, index]));
  const ids = new Set<string>();
  const result: CardRow[] = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    if (row.length !== headers.length) {
      throw new Error(
        `Cards row ${rowIndex + 1} has ${row.length} columns, expected ${headers.length}.`,
      );
    }
    const pick = (key: (typeof REQUIRED_HEADERS)[number]): string => {
      const idx = headerIndex.get(key);
      if (idx == null) {
        throw new Error(`Internal error: missing header index for ${key}`);
      }
      return row[idx] ?? "";
    };

    const id = pick("id");
    if (!id) {
      throw new Error(`Cards row ${rowIndex + 1}: id is required.`);
    }
    if (ids.has(id)) {
      throw new Error(`Duplicate card id: ${id}`);
    }
    ids.add(id);

    const rankRaw = pick("rank");
    const rankNum = Number(rankRaw);
    if (!Number.isInteger(rankNum) || (rankNum !== 1 && rankNum !== 2 && rankNum !== 3)) {
      throw new Error(`Cards row ${rowIndex + 1} (${id}): rank must be 1/2/3, got ${rankRaw}`);
    }

    const uiRoleRaw = pick("uiRole");
    const uiRole = uiRoleRaw as CardRow["uiRole"];
    if (!ALLOWED_UI_ROLE.has(uiRole)) {
      throw new Error(`Cards row ${rowIndex + 1} (${id}): uiRole must be one of ${[...ALLOWED_UI_ROLE].join("/")}`);
    }

    const propsRaw = pick("propsJson");
    let propsValue: unknown;
    try {
      propsValue = JSON.parse(propsRaw);
    } catch (error) {
      throw new Error(`Cards row ${rowIndex + 1} (${id}): propsJson is invalid JSON: ${String(error)}`);
    }
    const props = asObject(propsValue, `Cards row ${rowIndex + 1} (${id}) propsJson`);
    assertNoLegacyPowerKey(props, `Cards row ${rowIndex + 1} (${id}) propsJson`);

    result.push({
      id,
      name: pick("name"),
      description: pick("description"),
      job: pick("job"),
      rank: rankNum as 1 | 2 | 3,
      weight: (() => {
        const weightRaw = pick("weight");
        const weightNum = Number(weightRaw);
        if (!Number.isInteger(weightNum) || weightNum <= 0) {
          throw new Error(`Cards row ${rowIndex + 1} (${id}): weight must be a positive integer, got ${weightRaw}`);
        }
        return weightNum;
      })(),
      uiRole,
      uiShort: pick("uiShort"),
      uiTarget: pick("uiTarget"),
      props,
    });
  }
  return result;
}

function formatJsValue(value: unknown): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function formatObjectKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function generateCardsTs(rows: CardRow[]): string {
  const lines: string[] = [];
  lines.push("// DO NOT EDIT. Generated from docs/CONTENT.md (Cards table).");
  lines.push('import type { CardDef, CardRarity } from "@/engine/types";');
  lines.push("");
  lines.push("function rankToRarity(rank: 1 | 2 | 3): CardRarity {");
  lines.push('  if (rank === 1) return "C";');
  lines.push('  if (rank === 2) return "R";');
  lines.push('  return "SR";');
  lines.push("}");
  lines.push("");
  lines.push("export const CARD_DEFS: Record<string, CardDef> = {");

  for (const row of rows) {
    lines.push(`  ${formatObjectKey(row.id)}: {`);
    lines.push(`    id: ${JSON.stringify(row.id)},`);
    lines.push(`    name: ${JSON.stringify(row.name)},`);
    lines.push(`    description: ${JSON.stringify(row.description)},`);
    lines.push(`    role: ${JSON.stringify(row.uiRole)},`);
    lines.push(`    job: ${JSON.stringify(row.job)},`);
    lines.push(`    uiRole: ${JSON.stringify(row.uiRole)},`);
    lines.push(`    uiShort: ${JSON.stringify(row.uiShort)},`);
    lines.push(`    uiTarget: ${JSON.stringify(row.uiTarget)},`);

    for (const [key, value] of Object.entries(row.props)) {
      if (IGNORED_PROP_KEYS.has(key)) {
        continue;
      }
      lines.push(`    ${formatObjectKey(key)}: ${formatJsValue(value)},`);
    }

    lines.push(`    rarity: rankToRarity(${row.rank}),`);
    lines.push(`    weight: ${row.weight},`);
    lines.push("  },");
  }

  lines.push("};");
  lines.push("");
  return lines.join("\n");
}

function main(): void {
  const checkMode = process.argv.includes("--check");
  const content = fs.readFileSync(CONTENT_PATH, "utf8");
  const { headers, rows } = extractCardsTable(content);
  assertRequiredHeaders(headers);
  const parsedRows = parseCardsRows(headers, rows);
  const generated = generateCardsTs(parsedRows);

  if (checkMode) {
    const current = normalizeLf(fs.readFileSync(OUTPUT_PATH, "utf8"));
    if (current !== generated) {
      console.error("cards.ts is out of sync with docs/CONTENT.md. Run `npm run sync:cards`.");
      process.exit(1);
    }
    console.log("cards.ts is in sync with docs/CONTENT.md.");
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, generated, "utf8");
  console.log(`Generated: ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}

main();
