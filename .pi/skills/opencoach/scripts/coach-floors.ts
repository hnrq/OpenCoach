import * as fs from "fs";
import { athletePaths } from "./athlete.ts";
import { michaelsFloors } from "./wger-client.ts";

/**
 * OpenCoach: coach-floors.ts
 * Prints the athlete's Michaels floors from the latest measurement
 * (analytics/wroc.json — written by analyze-progress):
 *   protein ≥ 2.2 g/kg LBM · fat ≥ 0.8 g/kg bodyweight · EA ≥ 30 kcal/kg FFM/day
 *
 * Usage: coach-floors
 */

function help() {
  console.log(`
Usage: opencoach floors

Prints the Michaels floors from the latest measurement (analytics/wroc.json).

Options:
  --help   Show this help

Example:
  opencoach floors
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();

  const athlete = athletePaths();
  if (!fs.existsSync(athlete.analytics)) {
    console.error("No analytics/wroc.json — run `opencoach analyze-progress` first.");
    process.exit(1);
  }
  const wroc = JSON.parse(fs.readFileSync(athlete.analytics, "utf8"));
  const last = (wroc.entries ?? []).at(-1);
  if (!last || typeof last.weight_kg !== "number" || typeof last.lbm_kg !== "number") {
    console.error("No measurement with weight + LBM in analytics/wroc.json.");
    process.exit(1);
  }

  const weight = last.weight_kg;
  const lbm = last.lbm_kg;
  const { protein, fat, eaKcal } = michaelsFloors(weight, lbm);

  console.log(`\n${wroc.athlete ?? athlete.slug} — latest ${last.date}: ${weight} kg · ${last.body_fat_pct}% BF · LBM ${lbm} kg`);
  console.log(`  protein floor   ≥ ${protein.toFixed(1)} g   (2.2 g/kg LBM)`);
  console.log(`  fat floor       ≥ ${fat.toFixed(1)} g   (0.8 g/kg bodyweight)`);
  console.log(`  EA floor        ≥ ${Math.round(eaKcal)} kcal (30 kcal/kg FFM/day — intake, before exercise expenditure)`);
  console.log("");
}

main();
