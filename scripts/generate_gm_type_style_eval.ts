import fs from "node:fs/promises";
import path from "node:path";

type EvalTypeId = "physical" | "mystic" | "support" | "trick";
type EvalStyleId = "tank" | "striker" | "caster" | "healer" | "buffer" | "debuffer" | "scout";
type TopStat = "HP" | "MP" | "ATK" | "INT" | "DEF" | "SPD";

interface TypeBaseStats {
  hp: number;
  mp: number;
  atk: number;
  int: number;
  def: number;
  spd: number;
  baseWeight: number;
}

interface StyleModifiers {
  hp: number;
  mp: number;
  atk: number;
  int: number;
  def: number;
  spd: number;
  weight: number;
}

interface EvalRow {
  type: EvalTypeId;
  style: EvalStyleId;
  hp: number;
  mp: number;
  atk: number;
  int: number;
  def: number;
  spd: number;
  weight: number;
  raw: number;
  budget: number;
  hp_hensachi: number;
  mp_hensachi: number;
  atk_hensachi: number;
  int_hensachi: number;
  def_hensachi: number;
  spd_hensachi: number;
  top_stat: TopStat;
  top_hensachi: number;
}

interface CliOptions {
  outPath: string;
}

const TYPE_BASES: Record<EvalTypeId, TypeBaseStats> = {
  physical: { hp: 112, mp: 18, atk: 16, int: 6, def: 7, spd: 1.0, baseWeight: 4 },
  mystic: { hp: 82, mp: 34, atk: 10, int: 22, def: 3, spd: 1.2, baseWeight: 4 },
  support: { hp: 92, mp: 28, atk: 12, int: 10, def: 5, spd: 1.05, baseWeight: 2 },
  trick: { hp: 82, mp: 24, atk: 11, int: 15, def: 4, spd: 1.25, baseWeight: 2 },
};

const STYLE_MODIFIERS: Record<EvalStyleId, StyleModifiers> = {
  tank: { hp: 18, mp: 0, atk: 1, int: -2, def: 3, spd: -0.12, weight: 2 },
  striker: { hp: -8, mp: 0, atk: 4, int: 0, def: -2, spd: 0.1, weight: -2 },
  caster: { hp: -6, mp: 4, atk: 0, int: 5, def: -1, spd: 0.0, weight: 2 },
  healer: { hp: 6, mp: 6, atk: -2, int: 3, def: 0, spd: 0.0, weight: 1 },
  buffer: { hp: 4, mp: 5, atk: -1, int: 2, def: 1, spd: 0.03, weight: 1 },
  debuffer: { hp: -4, mp: 4, atk: 0, int: 2, def: -1, spd: 0.08, weight: 0 },
  scout: { hp: -10, mp: 2, atk: 1, int: 0, def: -2, spd: 0.18, weight: -2 },
};

const TOP_STAT_PRIORITY: TopStat[] = ["SPD", "DEF", "ATK", "INT", "HP", "MP"];
const DEFAULT_OUT_PATH = path.join("outputs", "design", "gm_type_style_eval.csv");

function parseArgs(argv: string[]): CliOptions {
  let outPath = DEFAULT_OUT_PATH;
  const args = [...argv];
  while (args.length > 0) {
    const token = args.shift();
    if (!token) break;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = args.shift() ?? "";
    switch (key) {
      case "out":
        outPath = value || DEFAULT_OUT_PATH;
        break;
      default:
        console.warn(`Unknown arg: --${key}`);
        break;
    }
  }
  return { outPath };
}

function clampInteger(value: number, minValue: number): number {
  return Math.max(minValue, Math.round(value));
}

function clampSpd(value: number): number {
  return Math.max(0.1, value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeRaw(row: Pick<EvalRow, "hp" | "mp" | "atk" | "int" | "def" | "spd">): number {
  return row.hp + row.mp + 5 * row.atk + 5 * row.int + 12 * row.def + 60 * row.spd;
}

function computeBudget(raw: number, weight: number): number {
  return raw - 40 * Math.pow(weight, 0.7);
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function std(values: number[]): number {
  if (values.length === 0) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function computeHensachi(value: number, avg: number, deviation: number): number {
  if (deviation === 0) return 50;
  return round2(50 + (10 * (value - avg)) / deviation);
}

function topStatForRow(row: EvalRow): { stat: TopStat; hensachi: number } {
  const pairs: Array<{ stat: TopStat; hensachi: number }> = [
    { stat: "HP", hensachi: row.hp_hensachi },
    { stat: "MP", hensachi: row.mp_hensachi },
    { stat: "ATK", hensachi: row.atk_hensachi },
    { stat: "INT", hensachi: row.int_hensachi },
    { stat: "DEF", hensachi: row.def_hensachi },
    { stat: "SPD", hensachi: row.spd_hensachi },
  ];

  pairs.sort((a, b) => {
    if (b.hensachi !== a.hensachi) return b.hensachi - a.hensachi;
    return TOP_STAT_PRIORITY.indexOf(a.stat) - TOP_STAT_PRIORITY.indexOf(b.stat);
  });

  return { stat: pairs[0]!.stat, hensachi: round2(pairs[0]!.hensachi) };
}

function buildBaseRows(): EvalRow[] {
  const rows: EvalRow[] = [];
  for (const [type, base] of Object.entries(TYPE_BASES) as Array<[EvalTypeId, TypeBaseStats]>) {
    for (const [style, mod] of Object.entries(STYLE_MODIFIERS) as Array<[EvalStyleId, StyleModifiers]>) {
      const hp = clampInteger(base.hp + mod.hp, 1);
      const mp = clampInteger(base.mp + mod.mp, 0);
      const atk = clampInteger(base.atk + mod.atk, 0);
      const intValue = clampInteger(base.int + mod.int, 0);
      const def = clampInteger(base.def + mod.def, 0);
      const spd = round2(clampSpd(base.spd + mod.spd));
      const weight = clampInteger(base.baseWeight + mod.weight, 1);
      const raw = round2(computeRaw({ hp, mp, atk, int: intValue, def, spd }));
      const budget = round2(computeBudget(raw, weight));
      rows.push({
        type,
        style,
        hp,
        mp,
        atk,
        int: intValue,
        def,
        spd,
        weight,
        raw,
        budget,
        hp_hensachi: 0,
        mp_hensachi: 0,
        atk_hensachi: 0,
        int_hensachi: 0,
        def_hensachi: 0,
        spd_hensachi: 0,
        top_stat: "HP",
        top_hensachi: 0,
      });
    }
  }
  return rows;
}

function withHensachi(rows: EvalRow[]): EvalRow[] {
  const stats = {
    hp: rows.map((row) => row.hp),
    mp: rows.map((row) => row.mp),
    atk: rows.map((row) => row.atk),
    int: rows.map((row) => row.int),
    def: rows.map((row) => row.def),
    spd: rows.map((row) => row.spd),
  };

  const aggregates = {
    hp: { mean: mean(stats.hp), std: std(stats.hp) },
    mp: { mean: mean(stats.mp), std: std(stats.mp) },
    atk: { mean: mean(stats.atk), std: std(stats.atk) },
    int: { mean: mean(stats.int), std: std(stats.int) },
    def: { mean: mean(stats.def), std: std(stats.def) },
    spd: { mean: mean(stats.spd), std: std(stats.spd) },
  };

  return rows
    .map((row) => {
      const next: EvalRow = {
        ...row,
        hp_hensachi: computeHensachi(row.hp, aggregates.hp.mean, aggregates.hp.std),
        mp_hensachi: computeHensachi(row.mp, aggregates.mp.mean, aggregates.mp.std),
        atk_hensachi: computeHensachi(row.atk, aggregates.atk.mean, aggregates.atk.std),
        int_hensachi: computeHensachi(row.int, aggregates.int.mean, aggregates.int.std),
        def_hensachi: computeHensachi(row.def, aggregates.def.mean, aggregates.def.std),
        spd_hensachi: computeHensachi(row.spd, aggregates.spd.mean, aggregates.spd.std),
      };
      const top = topStatForRow(next);
      next.top_stat = top.stat;
      next.top_hensachi = top.hensachi;
      return next;
    })
    .sort((a, b) => {
      if (b.budget !== a.budget) return b.budget - a.budget;
      if (b.raw !== a.raw) return b.raw - a.raw;
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.style.localeCompare(b.style);
    });
}

function csvValue(value: string | number): string {
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, "\"\"")}"`;
  }
  return value;
}

function toCsv(rows: EvalRow[]): string {
  const headers = [
    "type",
    "style",
    "hp",
    "mp",
    "atk",
    "int",
    "def",
    "spd",
    "weight",
    "raw",
    "budget",
    "hp_hensachi",
    "mp_hensachi",
    "atk_hensachi",
    "int_hensachi",
    "def_hensachi",
    "spd_hensachi",
    "top_stat",
    "top_hensachi",
  ] as const;

  const lines = [headers.join(",")];
  for (const row of rows) {
    const values = headers.map((header) => csvValue(row[header]));
    lines.push(values.join(","));
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

async function ensureDir(outPath: string): Promise<void> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
}

function printTopFive(rows: EvalRow[]): void {
  console.log("Top 5 rows by budget/raw:");
  rows.slice(0, 5).forEach((row, index) => {
    console.log(
      `${index + 1}. ${row.type}/${row.style} | budget=${row.budget.toFixed(2)} | raw=${row.raw.toFixed(2)} | ` +
        `weight=${row.weight} | top=${row.top_stat} ${row.top_hensachi.toFixed(2)}`,
    );
  });
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const rows = withHensachi(buildBaseRows());
  const csv = toCsv(rows);
  await ensureDir(opts.outPath);
  await fs.writeFile(opts.outPath, csv, "utf8");

  console.log(`Generated ${rows.length} rows.`);
  console.log(`Output: ${opts.outPath}`);
  printTopFive(rows);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
