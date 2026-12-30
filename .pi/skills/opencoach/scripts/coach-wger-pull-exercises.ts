import * as fs from "fs";
import * as path from "path";
import { fetchAll, norm } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-pull-exercises.ts
 * Refreshes the cached wger exercise index (.pi/context/coaching/lookup/wger-exercises.json)
 * — the name → { id, equipment, category, muscles } lookup find-exercises and wger-push read.
 *
 * Usage: coach-wger-pull-exercises [--out <path>]
 */

const CACHE_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-exercises.json");

function help() {
  console.log(`
Usage: opencoach wger-pull-exercises [options]

Refreshes the cached wger exercise index used by find-exercises and wger-push.

Options:
  --out <path>   output path (default .pi/context/coaching/lookup/wger-exercises.json)
  --help         Show this help

Example:
  opencoach wger-pull-exercises
`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const outIdx = args.indexOf("--out");
  const outPath = outIdx === -1 ? CACHE_PATH : args[outIdx + 1];

  const byName: Record<string, { id: number; equipment: string[]; category?: string; muscles?: string[] }> = {};
  const rows = await fetchAll("exerciseinfo/");
  let exercises = 0;
  for (const row of rows) {
    if (typeof row.id !== "number") continue;
    exercises++;
    const equipment = (row.equipment ?? []).map((e: any) => norm(e.name ?? "")).filter(Boolean);
    const category = row.category?.name ? norm(row.category.name) : undefined;
    const muscles = (row.muscles ?? [])
      .map((m: any) => norm(m.name_en || m.name || ""))
      .filter(Boolean);
    const entry = {
      id: row.id,
      equipment,
      ...(category ? { category } : {}),
      ...(muscles.length ? { muscles } : {}),
    };
    for (const tr of row.translations ?? []) {
      if (typeof tr.name !== "string") continue;
      byName[norm(tr.name)] ??= entry;
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ fetchedAt: new Date().toISOString(), byName }) + "\n");
  console.log(`\nPulled ${exercises} exercises (${Object.keys(byName).length} names) → ${path.relative(process.cwd(), outPath)}`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
