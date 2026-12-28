import * as fs from "fs";
import * as path from "path";
import { athletePaths, rel } from "./athlete.ts";
import { fetchAll, SITE_LABELS, FOLD_LABELS } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-pull-measures.ts
 * Pulls a check-in from wger's measurement history back into a measures JSON
 * (inverse of the check-in write path).
 *
 * Usage: coach-wger-pull-measures [--date YYYY-MM-DD] [--history] [--out <path>]
 *   --date     measurement day to export (default: most recent measurement day)
 *   --history  print the full weight/BF history as well
 *   --out      output path (default athletes/<slug>/.drafts/measures-<date>.json)
 */

function help() {
  console.log(`
Usage: opencoach wger-pull-measures [options]

Pulls measurement history from wger and writes one measures JSON for a date.

Options:
  --date YYYY-MM-DD   measurement day to export (default: most recent day)
  --history           also print the full weight / body-fat history
  --out <path>        output path (default athletes/<slug>/.drafts/measures-<date>.json)
  --help              Show this help

Examples:
  opencoach wger-pull-measures
  opencoach wger-pull-measures --date 2026-12-28 --history
`);
}

/** label/name → measure key */
function buildReverseLabels() {
  const byCategory = new Map<string, { group: string; key: string }>();
  for (const [key, label] of Object.entries(SITE_LABELS)) {
    byCategory.set(label.toLowerCase(), { group: "mandatory_sites", key });
  }
  for (const [key, label] of Object.entries(FOLD_LABELS)) {
    byCategory.set(label.toLowerCase(), { group: "skin_folds", key });
  }
  return byCategory;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const val = (flag: string) => {
    const i = args.indexOf(flag);
    return i === -1 ? undefined : args[i + 1];
  };

  const athlete = athletePaths();
  const [categories, measurements] = await Promise.all([
    fetchAll("measurement-category/"),
    fetchAll("measurement/"),
  ]);
  if (measurements.length === 0) {
    console.error("No measurements in wger for this athlete.");
    process.exit(1);
  }

  const catById = new Map(categories.map((c: any) => [c.id, c]));
  const reverse = buildReverseLabels();

  // day (YYYY-MM-DD) -> { group -> key -> value }
  const byDay = new Map<string, any>();
  for (const m of measurements) {
    const cat: any = catById.get(m.category);
    if (!cat) continue;
    const day = String(m.date ?? "").slice(0, 10);
    if (!day) continue;
    const value = Number(m.value);
    if (!byDay.has(day)) byDay.set(day, { core_metrics: {}, mandatory_sites: {}, skin_folds: {} });
    const bucket = byDay.get(day);

    if (cat.metric_type === "body_weight" || cat.name.toLowerCase() === "body weight") {
      bucket.core_metrics.weight = value;
    } else if (cat.metric_type === "body_fat" || cat.name.toLowerCase() === "body fat") {
      bucket.core_metrics.body_fat_pct = value;
    } else {
      const hit = reverse.get(String(cat.name ?? "").toLowerCase());
      if (hit) bucket[hit.group][hit.key] = value;
    }
  }

  const days = [...byDay.keys()].sort();
  if (args.includes("--history")) {
    console.log("\nMeasurement history (wger):");
    for (const day of days) {
      const b = byDay.get(day);
      const w = b.core_metrics.weight;
      const bf = b.core_metrics.body_fat_pct;
      console.log(`  ${day}  ${w !== undefined ? `${w} kg` : "—"}  ${bf !== undefined ? `${bf}% BF` : "—"}`);
    }
  }

  const date = val("--date") ?? days[days.length - 1];
  if (!byDay.has(date)) {
    console.error(`No measurements for ${date}. Available: ${days.join(", ")}`);
    process.exit(1);
  }
  const bucket = byDay.get(date);

  const outPath = val("--out") ?? path.join(athlete.drafts, `measures-${date}.json`);
  const doc: any = { date, ...bucket };
  if (!Object.keys(doc.mandatory_sites).length) delete doc.mandatory_sites;
  if (!Object.keys(doc.skin_folds).length) delete doc.skin_folds;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");

  console.log(`\nPulled measurements for ${date} → ${rel(outPath)}`);
  console.log(
    `  weight: ${bucket.core_metrics.weight ?? "—"} kg · body fat: ${bucket.core_metrics.body_fat_pct ?? "—"}% · ` +
      `tape sites: ${Object.keys(bucket.mandatory_sites).length} · skinfolds: ${Object.keys(bucket.skin_folds).length}`,
  );
  console.log(`  days available: ${days.length} (${days[0]} … ${days[days.length - 1]})`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
