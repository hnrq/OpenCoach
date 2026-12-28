import * as fs from "fs";
import * as path from "path";
import { AUTH, WGER_URL } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-pull-exercises.ts
 * Refreshes the cached wger exercise index (.pi/context/coaching/lookup/wger-exercises.json)
 * — the name → { id, equipment } lookup the programmer agent and wger-push read.
 *
 * Usage: coach-wger-pull-exercises [--out <path>]
 */

const CACHE_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-exercises.json");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function help() {
  console.log(`
Usage: opencoach wger-pull-exercises [options]

Refreshes the cached wger exercise index used by wger-push and the programmer agent.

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

  const byName: Record<string, { id: number; equipment: string[] }> = {};
  let url: string | null = `${WGER_URL}/api/v2/exerciseinfo/?limit=200`;
  let exercises = 0;
  while (url) {
    const res = await fetch(url, { headers: AUTH() });
    if (!res.ok) throw new Error(`GET exerciseinfo → ${res.status}`);
    const page: any = await res.json();
    for (const row of page.results ?? []) {
      if (typeof row.id !== "number") continue;
      exercises++;
      const equipment = (row.equipment ?? []).map((e: any) => norm(e.name ?? ""));
      for (const tr of row.translations ?? []) {
        if (typeof tr.name !== "string") continue;
        byName[norm(tr.name)] ??= { id: row.id, equipment };
      }
    }
    url = page.next;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ fetchedAt: new Date().toISOString(), byName }, null, 1) + "\n");
  console.log(`\nPulled ${exercises} exercises (${Object.keys(byName).length} names) → ${path.relative(process.cwd(), outPath)}`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
