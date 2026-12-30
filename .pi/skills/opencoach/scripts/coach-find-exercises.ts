import * as fs from "fs";
import * as path from "path";
import { norm } from "./wger-client.ts";

/**
 * OpenCoach: coach-find-exercises.ts
 * Searches the cached wger exercise index without dumping all 3,400+ rows into agent context.
 *
 * Usage: find-exercises [--query TEXT] [--equipment CSV] [--category TEXT] [--muscle TEXT] [--limit N]
 */

export type ExerciseEntry = {
  id: number;
  equipment: string[];
  category?: string;
  muscles?: string[];
};

const CACHE_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-exercises.json");

export function filterExercises(
  byName: Record<string, ExerciseEntry>,
  opts: { query?: string; equipment?: string[]; category?: string; muscle?: string; limit?: number },
): Array<{ name: string } & ExerciseEntry> {
  const terms = opts.query ? norm(opts.query).split(" ").filter(Boolean) : [];
  const equip = (opts.equipment ?? []).map(norm).filter(Boolean);
  const category = opts.category ? norm(opts.category) : "";
  const muscle = opts.muscle ? norm(opts.muscle) : "";
  const limit = opts.limit ?? 25;

  // Dedupe by wger id, keeping the shortest matching name.
  const byId = new Map<number, { name: string } & ExerciseEntry>();
  for (const [name, entry] of Object.entries(byName)) {
    const n = norm(name);
    if (terms.length > 0 && !terms.every((t) => n.includes(t))) continue;
    if (equip.length > 0 && !entry.equipment.some((e) => equip.some((q) => norm(e).includes(q)))) continue;
    if (category && !norm(entry.category ?? "").includes(category)) continue;
    if (muscle && !(entry.muscles ?? []).some((m) => norm(m).includes(muscle))) continue;
    const prev = byId.get(entry.id);
    if (!prev || name.length < prev.name.length) byId.set(entry.id, { name, ...entry });
  }
  return [...byId.values()].sort((a, b) => a.name.length - b.name.length).slice(0, limit);
}

function help() {
  console.log(`
Usage: opencoach find-exercises [options]

Searches the cached wger exercise index (returns id | name | equipment | category/muscles).

Options:
  --query TEXT       Space-separated terms that must all appear in the exercise name
  --equipment CSV    Match exercises using any listed equipment (e.g. dumbbell,cable)
  --category TEXT    Filter by wger category (requires refreshed cache)
  --muscle TEXT      Filter by target muscle (requires refreshed cache)
  --limit N          Max rows to print (default: 25)
  --help             Show this help

Examples:
  opencoach find-exercises --query "bench press" --equipment barbell
  opencoach find-exercises --query "external rotation" --equipment cable
  opencoach find-exercises --category legs --muscle glutes --limit 15
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const val = (flag: string) => {
    const i = args.indexOf(flag);
    return i === -1 ? undefined : args[i + 1];
  };

  if (!fs.existsSync(CACHE_PATH)) {
    console.error(`Missing ${path.relative(process.cwd(), CACHE_PATH)} — run \`opencoach wger-pull-exercises\` first.`);
    process.exit(1);
  }
  const index = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8")) as { byName: Record<string, ExerciseEntry> };
  const category = val("--category");
  const muscle = val("--muscle");
  const limitRaw = val("--limit");
  const limit = limitRaw ? Math.max(1, Number(limitRaw) || 25) : 25;
  const equipment = val("--equipment")?.split(",").map((s) => s.trim()).filter(Boolean);

  if ((category || muscle) && !Object.values(index.byName).some((e) => e.category || e.muscles?.length)) {
    console.error("Note: cached wger-exercises.json has no category/muscle data yet — run `opencoach wger-pull-exercises` to enrich it.");
  }

  const rows = filterExercises(index.byName, { query: val("--query"), equipment, category, muscle, limit });
  if (rows.length === 0) {
    console.log("No matching exercises.");
    return;
  }
  for (const r of rows) {
    const meta = [r.equipment.join(",") || "none", r.category, r.muscles?.join(",")].filter(Boolean).join(" | ");
    console.log(`${r.id} | ${r.name} | ${meta}`);
  }
}

if (import.meta.main) main();
