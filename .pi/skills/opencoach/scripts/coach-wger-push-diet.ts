import * as fs from "fs";
import * as path from "path";

/**
 * OpenCoach: coach-wger-push-diet.ts
 * Pushes a diet/<date>.json plan into a self-hosted wger instance as one
 * nutrition plan per carb-cycling day type.
 *
 * Mapping (wger has no weekday concept, so days go into the plan description):
 *   day_types[key]  -> nutritionplan (goals from total_targets, description = label + days)
 *   meal_templates  -> meal (name = title, order = position)
 *   ingredients     -> mealitem (ingredient id from wger-ingredients.json, amount in grams)
 *
 * Usage: coach-wger-push-diet [--date YYYY-MM-DD] [--apply]
 *   default: dry run — prints the plans, meals and any unmapped food
 *   --apply      replace the wger plans for this date (same description = replaced)
 *
 * Env: WGER_URL (default http://192.168.15.8:8000), WGER_TOKEN
 *      (fallback: ~/.config/opencoach/wger.token)
 */

const WGER_URL = (process.env.WGER_URL ?? "https://wger.hnrq.dev").replace(/\/+$/, "");
const INGREDIENT_MAP_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-ingredients.json");

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dateIdx = args.indexOf("--date");
const date = dateIdx === -1 ? new Date().toISOString().slice(0, 10) : args[dateIdx + 1];

if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error("Error: --date requires YYYY-MM-DD");
  process.exit(1);
}

function token(): string {
  if (process.env.WGER_TOKEN) return process.env.WGER_TOKEN.trim();
  const file = path.join(process.env.HOME ?? "", ".config", "opencoach", "wger.token");
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  console.error(`Missing WGER_TOKEN env var (or ${file}).`);
  process.exit(1);
}

const AUTH = { Authorization: `Token ${token()}`, "Content-Type": "application/json" };

async function api(method: string, endpoint: string, body?: unknown): Promise<any> {
  const res = await fetch(`${WGER_URL}/api/v2/${endpoint}`, {
    method,
    headers: AUTH,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${endpoint} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** food name → wger ingredient id, from the approved lookup file. */
function loadIngredientMap(): Record<string, number> {
  if (!fs.existsSync(INGREDIENT_MAP_PATH)) return {};
  const raw = JSON.parse(fs.readFileSync(INGREDIENT_MAP_PATH, "utf8"));
  const map: Record<string, number> = {};
  for (const [food, entry] of Object.entries<any>(raw)) {
    const id = typeof entry === "number" ? entry : entry?.id;
    if (typeof id === "number") map[norm(food)] = id;
  }
  return map;
}

/** wger caps meal names at 25 chars and plan descriptions at 80. */
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

const DAY_ABBR: Record<string, string> = {
  monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu",
  friday: "fri", saturday: "sat", sunday: "sun",
};

function planDescription(key: string, dayType: any): string {
  const label = dayType.label ?? key;
  const days = (dayType.days ?? []).map((d: string) => DAY_ABBR[norm(d)] ?? d);
  return clip(days.length ? `${label} — ${days.join(", ")}` : label, 80);
}

async function main() {
  const file = path.join(process.cwd(), ".drafts", `diet-${date}.json`);
  if (!fs.existsSync(file)) {
    console.error(`No diet plan for ${date}: ${file} does not exist.`);
    process.exit(1);
  }
  const plan = JSON.parse(fs.readFileSync(file, "utf8"));
  const dayTypes: Record<string, any> = plan.day_types ?? {};
  const keys = Object.keys(dayTypes);
  if (keys.length === 0) {
    console.error("Plan has no day_types[] — nothing to push.");
    process.exit(1);
  }

  const ingredients = loadIngredientMap();
  const unmatched = new Set<string>();
  let items = 0;
  let matchedItems = 0;

  for (const key of keys) {
    const dt = dayTypes[key];
    for (const template of dt.meal_templates ?? []) {
      if (typeof template === "string") continue;
      for (const ing of template.ingredients ?? []) {
        items++;
        if (ingredients[norm(ing.food)]) matchedItems++;
        else unmatched.add(ing.food);
      }
    }
  }

  console.log(`${apply ? "PUSH" : "DRY RUN"} diet ${date} → ${WGER_URL}`);
  console.log(`  day types: ${keys.length} · meal items: ${items} · matched: ${matchedItems} · unmapped foods: ${unmatched.size}`);
  for (const food of [...unmatched].sort()) console.log(`  UNMAPPED FOOD: ${food}`);
  for (const key of keys) {
    const dt = dayTypes[key];
    const t = dt.total_targets ?? {};
    const mealCount = (dt.meal_templates ?? []).length;
    console.log(`  plan: ${planDescription(key, dt)} | ${t.calories ?? "?"} kcal / ${t.protein_g ?? "?"}P / ${t.carbs_g ?? "?"}C / ${t.fats_g ?? "?"}F | ${mealCount} meals`);
  }
  if (!apply) {
    console.log("\nNothing written. Re-run with --apply to create the plans in wger.");
    return;
  }

  // Re-push replaces the plans for this date (matched by description).
  const existing = await api("GET", "nutritionplan/?limit=200");
  const descriptions = new Set(keys.map((k) => planDescription(k, dayTypes[k])));
  for (const row of existing.results ?? []) {
    if (descriptions.has(row.description)) {
      await api("DELETE", `nutritionplan/${row.id}/`);
      console.log(`  replaced previous plan "${row.description}"`);
    }
  }

  for (const [keyIndex, key] of keys.entries()) {
    const dt = dayTypes[key];
    const t = dt.total_targets ?? {};
    const created = await api("POST", "nutritionplan/", {
      start: date,
      description: planDescription(key, dt),
      only_logging: false,
      goal_energy: Math.round(t.calories ?? 0),
      goal_protein: Math.round(t.protein_g ?? 0),
      goal_carbohydrates: Math.round(t.carbs_g ?? 0),
      goal_fat: Math.round(t.fats_g ?? 0),
    });
    let mealCount = 0;
    for (const [order, template] of (dt.meal_templates ?? []).entries()) {
      if (typeof template === "string") continue;
      const meal = await api("POST", "meal/", {
        plan: created.id,
        order: order + 1,
        name: clip(template.title ?? `Meal ${order + 1}`, 25),
      });
      mealCount++;
      for (const [itemOrder, ing] of (template.ingredients ?? []).entries()) {
        const ingredientId = ingredients[norm(ing.food)];
        if (!ingredientId) continue;
        await api("POST", "mealitem/", {
          meal: meal.id,
          ingredient: ingredientId,
          order: itemOrder + 1,
          amount: ing.grams,
        });
      }
    }
    console.log(`  plan "${created.description}" #${created.id} with ${mealCount} meals`);
  }

  fs.unlinkSync(file);
  console.log(`\n${keys.length} nutrition plans pushed for ${date} (draft removed). Open ${WGER_URL}/en/nutrition/`);
}

main().catch((err) => {
  console.error(`Fatal: ${err.message}`);
  process.exit(1);
});
