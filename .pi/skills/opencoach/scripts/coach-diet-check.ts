import * as fs from "fs";
import * as path from "path";
import { athletePaths, rel } from "./athlete.ts";
import { fetchAll } from "./wger-client.ts";

/**
 * OpenCoach: coach-diet-check.ts
 * Sums a diet draft's food grams against wger's ingredient macros and checks:
 *   - per meal / per day-type totals vs total_targets
 *   - Michaels floors: protein ≥ 2.2 g/kg LBM · fat ≥ 0.8 g/kg · EA ≥ 30 kcal/kg FFM
 *
 * Usage: coach-diet-check [--date YYYY-MM-DD] [--draft <path>]
 *   --date   draft date (default: newest diet-*.json in .drafts/)
 *   --draft  explicit draft path
 */

const INGREDIENT_MAP_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-ingredients.json");

function help() {
  console.log(`
Usage: opencoach diet-check [options]

Validates a diet draft: sums ingredient macros from wger and compares them
against total_targets and the Michaels floors.

Options:
  --date YYYY-MM-DD   draft date (default: newest diet draft)
  --draft <path>      explicit draft path
  --help              Show this help

Example:
  opencoach diet-check --date 2026-04-05
`);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function ingredientIds(): Record<string, number> {
  const out: Record<string, number> = {};
  if (!fs.existsSync(INGREDIENT_MAP_PATH)) return out;
  const raw = JSON.parse(fs.readFileSync(INGREDIENT_MAP_PATH, "utf8"));
  for (const [food, entry] of Object.entries<any>(raw)) {
    const id = typeof entry === "number" ? entry : entry?.id;
    if (typeof id === "number") out[norm(food)] = id;
  }
  return out;
}

function resolveDraft(args: string[]): { file: string; date: string } {
  const val = (flag: string) => {
    const i = args.indexOf(flag);
    return i === -1 ? undefined : args[i + 1];
  };
  const athlete = athletePaths();
  const explicit = val("--draft");
  if (explicit) {
    if (!fs.existsSync(explicit)) throw new Error(`Draft not found: ${explicit}`);
    const d = path.basename(path.dirname(explicit)) === ".drafts"
      ? path.basename(explicit).replace(/^diet-|\.json$/g, "")
      : JSON.parse(fs.readFileSync(explicit, "utf8")).date;
    return { file: explicit, date: d };
  }
  const date = val("--date");
  if (date) {
    const file = path.join(athlete.drafts, `diet-${date}.json`);
    if (!fs.existsSync(file)) throw new Error(`No diet draft for ${date}: ${file}`);
    return { file, date };
  }
  const drafts = fs.existsSync(athlete.drafts)
    ? fs.readdirSync(athlete.drafts).filter((f) => /^diet-.*\.json$/.test(f)).sort()
    : [];
  if (drafts.length === 0) throw new Error("No diet draft found — run wger-pull-diet or new-session diet first.");
  const latest = drafts[drafts.length - 1];
  return { file: path.join(athlete.drafts, latest), date: latest.replace(/^diet-|\.json$/g, "") };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();

  const { file, date } = resolveDraft(args);
  const plan = JSON.parse(fs.readFileSync(file, "utf8"));
  const dayTypes: Record<string, any> = plan.day_types ?? {};
  if (Object.keys(dayTypes).length === 0) throw new Error("Draft has no day_types.");

  const lookup = ingredientIds();
  const idFor = (ing: any): number | undefined =>
    typeof ing.wger_id === "number" ? ing.wger_id : lookup[norm(ing.food ?? "")];

  const ids = new Set<number>();
  for (const dt of Object.values<any>(dayTypes)) {
    for (const tpl of dt.meal_templates ?? []) {
      if (typeof tpl === "string") continue;
      for (const ing of tpl.ingredients ?? []) {
        const id = idFor(ing);
        if (id) ids.add(id);
      }
    }
  }

  // wger ingredient macros (per 100 g): energy kcal, protein, carbohydrates, fat
  const macros = new Map<number, { kcal: number; p: number; c: number; f: number }>();
  const idList = [...ids];
  for (let i = 0; i < idList.length; i += 100) {
    const chunk = idList.slice(i, i + 100).join(",");
    for (const row of await fetchAll(`ingredient/?id__in=${chunk}`)) {
      macros.set(Number(row.id), {
        kcal: Number(row.energy ?? 0),
        p: Number(row.protein ?? 0),
        c: Number(row.carbohydrates ?? 0),
        f: Number(row.fat ?? 0),
      });
    }
  }

  // Floors from the latest measurement (analytics/wroc.json)
  const athlete = athletePaths();
  let floors: { p: number; f: number; eaKcal: number; weight: number; lbm: number; date: string } | null = null;
  if (fs.existsSync(athlete.analytics)) {
    const wroc = JSON.parse(fs.readFileSync(athlete.analytics, "utf8"));
    const last = (wroc.entries ?? []).at(-1);
    if (last && typeof last.weight_kg === "number" && typeof last.lbm_kg === "number") {
      floors = {
        p: last.lbm_kg * 2.2,
        f: last.weight_kg * 0.8,
        eaKcal: last.lbm_kg * 30,
        weight: last.weight_kg,
        lbm: last.lbm_kg,
        date: last.date,
      };
    }
  }

  console.log(`\ndiet-check ${date} — ${rel(file)}`);
  if (floors) {
    console.log(
      `floors (latest ${floors.date}, ${floors.weight} kg, LBM ${floors.lbm} kg): ` +
        `protein ≥ ${floors.p.toFixed(1)} g · fat ≥ ${floors.f.toFixed(1)} g · EA ≥ ${Math.round(floors.eaKcal)} kcal/30·kgFFM`,
    );
  } else {
    console.log("floors: skipped — no measurement in analytics/wroc.json (run analyze-progress first)");
  }
  console.log("");

  let failed = false;
  let warned = false;

  for (const [key, dt] of Object.entries<any>(dayTypes)) {
    const t = dt.total_targets ?? {};
    const tot = { kcal: 0, p: 0, c: 0, f: 0 };
    console.log(`${dt.label ?? key}  (target ${t.calories ?? "?"} kcal / ${t.protein_g ?? "?"}P / ${t.carbs_g ?? "?"}C / ${t.fats_g ?? "?"}F)`);

    for (const tpl of dt.meal_templates ?? []) {
      if (typeof tpl === "string") {
        console.log(`  ${tpl}`);
        continue;
      }
      const m = { kcal: 0, p: 0, c: 0, f: 0 };
      for (const ing of tpl.ingredients ?? []) {
        const id = idFor(ing);
        const macro = id ? macros.get(id) : undefined;
        if (!macro) {
          console.log(`    ! ${ing.food}: no wger ingredient macro (wger_id=${ing.wger_id ?? "?"})`);
          failed = true;
          continue;
        }
        const g = Number(ing.grams ?? 0) / 100;
        m.kcal += macro.kcal * g;
        m.p += macro.p * g;
        m.c += macro.c * g;
        m.f += macro.f * g;
      }
      tot.kcal += m.kcal;
      tot.p += m.p;
      tot.c += m.c;
      tot.f += m.f;
      console.log(
        `  ${String(tpl.title ?? "Meal").padEnd(20)} ${m.kcal.toFixed(0).padStart(5)} kcal · ${m.p.toFixed(0).padStart(3)}P ${m.c.toFixed(0).padStart(3)}C ${m.f.toFixed(0).padStart(3)}F`,
      );
    }

    const dk = Math.round(tot.kcal - Number(t.calories ?? 0));
    const dp = Math.round(tot.p - Number(t.protein_g ?? 0));
    const dc = Math.round(tot.c - Number(t.carbs_g ?? 0));
    const df = Math.round(tot.f - Number(t.fats_g ?? 0));
    console.log(
      `  ${"TOTAL".padEnd(20)} ${tot.kcal.toFixed(0).padStart(5)} kcal · ${tot.p.toFixed(0).padStart(3)}P ${tot.c.toFixed(0).padStart(3)}C ${tot.f.toFixed(0).padStart(3)}F` +
        `   Δ ${dk >= 0 ? "+" : ""}${dk} kcal · ${dp >= 0 ? "+" : ""}${dp}P ${dc >= 0 ? "+" : ""}${dc}C ${df >= 0 ? "+" : ""}${df}F`,
    );

    const off =
      Math.abs(dk) > Math.max(30, t.calories * 0.03) || Math.abs(dp) > 5 || Math.abs(dc) > 5 || Math.abs(df) > 3;
    if (off) {
      console.log("  ⚠ totals deviate from total_targets");
      warned = true;
    }

    if (floors) {
      const pOk = tot.p >= floors.p;
      const fOk = tot.f >= floors.f;
      const ea = tot.kcal / floors.lbm; // upper bound: exercise expenditure not subtracted
      const eaOk = tot.kcal >= floors.eaKcal;
      console.log(
        `  floors: protein ${pOk ? "✓" : "✗"} ${tot.p.toFixed(0)} ≥ ${floors.p.toFixed(1)} · ` +
          `fat ${fOk ? "✓" : "✗"} ${tot.f.toFixed(0)} ≥ ${floors.f.toFixed(1)} · ` +
          `EA ${eaOk ? "✓" : "✗"} ${ea.toFixed(1)} ≥ 30 kcal/kg FFM (intake/FFM, expenditure not subtracted)`,
      );
      if (!pOk || !fOk || !eaOk) failed = true;
    }
    console.log("");
  }

  if (failed) {
    console.error("✗ diet-check failed — floor violation or missing ingredient macros.");
    process.exit(1);
  }
  if (warned) {
    console.log("⚠ diet-check passed floors with total deviations — review the numbers above.");
  } else {
    console.log("✓ diet-check passed.");
  }
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
