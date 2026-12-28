import * as fs from "fs";
import * as path from "path";
import { athletePaths, rel } from "./athlete.ts";
import { api, fetchAll } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-pull-diet.ts
 * Pulls the wger nutrition plans back into a diet draft JSON (inverse of wger-push-diet).
 *
 * Mapping (wger has no weekday concept — day types live in the plan description):
 *   nutritionplan (description "Label — mon, wed") -> day_types[key] (label, days, total_targets)
 *   meal -> meal_templates[] (title, ingredients)
 *   mealitem -> ingredients[] (food from wger-ingredients.json when known, else wger's ingredient name)
 *
 * Usage: coach-wger-pull-diet [--date YYYY-MM-DD] [--out <path>]
 *   --date   date written into the draft (default: nutrition plan start / creation date)
 *   --out    output path (default athletes/<slug>/.drafts/diet-<date>.json)
 */

function help() {
  console.log(`
Usage: opencoach wger-pull-diet [options]

Pulls the wger nutrition plans into a diet draft JSON and prints a summary.

Options:
  --date YYYY-MM-DD   date written into the draft (default: plan start date)
  --out <path>        output path (default athletes/<slug>/.drafts/diet-<date>.json)
  --help              Show this help

Examples:
  opencoach wger-pull-diet
  opencoach wger-pull-diet --date 2026-12-28
`);
}

const DAY_FULL: Record<string, string> = {
  mon: "monday", tue: "tuesday", wed: "wednesday", thu: "thursday",
  fri: "friday", sat: "saturday", sun: "sunday",
};

function slugKey(label: string, used: Set<string>): string {
  const base =
    label
      .replace(/[()]/g, " ")
      .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
      .replace(/^[A-Z]/, (c) => c.toLowerCase()) || "dayType";
  let key = base;
  let i = 2;
  while (used.has(key)) key = `${base}${i++}`;
  used.add(key);
  return key;
}

function parseDescription(desc: string): { label: string; days: string[] } {
  const parts = String(desc ?? "").split(" — ");
  const label = parts[0].trim() || "Day Type";
  const days = (parts[1] ?? "")
    .split(",")
    .map((d) => DAY_FULL[d.trim().toLowerCase()] ?? d.trim())
    .filter(Boolean);
  return { label, days };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const val = (flag: string) => {
    const i = args.indexOf(flag);
    return i === -1 ? undefined : args[i + 1];
  };

  const athlete = athletePaths();
  const profile = fs.existsSync(athlete.profile) ? JSON.parse(fs.readFileSync(athlete.profile, "utf8")) : {};

  // One call returns plans with meals and their items (each item carries ingredient + ingredient_obj).
  const plans = await fetchAll("nutritionplaninfo/");
  if (plans.length === 0) {
    console.error("No nutrition plans in wger for this athlete.");
    process.exit(1);
  }
  // newest plan block first by start/creation_date
  const sorted = [...plans].sort((a: any, b: any) =>
    String(b.start ?? b.creation_date ?? "").localeCompare(String(a.start ?? a.creation_date ?? "")),
  );
  const date = val("--date") ?? sorted[0].start ?? sorted[0].creation_date ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(`Error: --date must be YYYY-MM-DD (got "${date}").`);
    process.exit(1);
  }

  // ingredient id -> food name (reverse of the approved lookup, else wger's own name)
  const idToFood = new Map<number, string>();
  const ingPath = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-ingredients.json");
  if (fs.existsSync(ingPath)) {
    for (const [food, entry] of Object.entries<any>(JSON.parse(fs.readFileSync(ingPath, "utf8")))) {
      const id = typeof entry === "number" ? entry : entry?.id;
      if (typeof id === "number") idToFood.set(id, food);
    }
  }
  const ingredientName = async (id: number, obj?: any): Promise<string> => {
    if (idToFood.has(id)) return idToFood.get(id)!;
    const name = String(obj?.name ?? `ingredient-${id}`).toLowerCase();
    idToFood.set(id, name);
    return name;
  };

  const day_types: Record<string, any> = {};
  const used = new Set<string>();
  let totalMeals = 0;
  let totalItems = 0;

  for (const plan of sorted) {
    const { label, days } = parseDescription(plan.description);
    const key = slugKey(label, used);
    const meals = [...(plan.meals ?? [])];
    // wger's meal.order comes back flat (all 1) — uuid v7 ids are insertion-ordered
    meals.sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));

    const meal_templates: any[] = [];
    for (const meal of meals) {
      const items = [...(meal.meal_items ?? [])].sort(
        (a: any, b: any) => (a.order ?? 0) - (b.order ?? 0),
      );
      const ingredients: any[] = [];
      for (const it of items) {
        const ingId = Number(it.ingredient);
        const food = await ingredientName(ingId, it.ingredient_obj);
        const grams = Math.round(Number(it.amount));
        ingredients.push({ food, grams, wger_id: ingId });
        totalItems++;
      }
      meal_templates.push({
        title: meal.name,
        ...(meal.time ? { time: String(meal.time).slice(0, 5) } : {}),
        ingredients,
      });
      totalMeals++;
    }

    day_types[key] = {
      label,
      ...(days.length ? { days } : {}),
      total_targets: {
        calories: Number(plan.goal_energy ?? 0),
        protein_g: Number(plan.goal_protein ?? 0),
        carbs_g: Number(plan.goal_carbohydrates ?? 0),
        fats_g: Number(plan.goal_fat ?? 0),
      },
      meal_templates,
    };
  }

  const outPath = val("--out") ?? path.join(athlete.drafts, `diet-${date}.json`);
  const draft = {
    athlete: profile.name ?? athlete.slug,
    date,
    methodology: "Michaels",
    day_types,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(draft, null, 2) + "\n");

  console.log(`\nPulled ${sorted.length} nutrition plans → ${rel(outPath)}`);
  console.log(`  day types: ${Object.keys(day_types).length} · meals: ${totalMeals} · items: ${totalItems}`);
  for (const [key, dt] of Object.entries<any>(day_types)) {
    const t = dt.total_targets;
    console.log(`  ${key} (${dt.label}${dt.days?.length ? ` — ${dt.days.join(", ")}` : ""}) | ${t.calories} kcal / ${t.protein_g}P / ${t.carbs_g}C / ${t.fats_g}F | ${dt.meal_templates.length} meals`);
  }
  console.log(`\nValidate with:  pnpm opencoach save-session diet --date ${date}`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
