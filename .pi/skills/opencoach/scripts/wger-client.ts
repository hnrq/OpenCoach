import * as fs from "fs";
import * as path from "path";
import { athleteTokenPath } from "./athlete.ts";

/**
 * Shared wger REST client for the opencoach CLI.
 * All data written through this client lands in the wger account of the token
 * owner (that is the only owner model wger's API supports).
 */

export const WGER_URL = (process.env.WGER_URL ?? "https://wger.hnrq.dev").replace(/\/+$/, "");

/** Today's YYYY-MM-DD in local time (avoids UTC rolling to tomorrow after 21:00 in UTC-3). */
export const localDate = (d = new Date()): string => d.toLocaleDateString("en-CA");

export const norm = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** "8-12" -> [8, 12]; "10" -> [10, null]; "" -> [null, null]. */
export function toRange(value: unknown): [number | null, number | null] {
  if (typeof value === "number") return Number.isFinite(value) ? [value, null] : [null, null];
  if (typeof value !== "string") return [null, null];
  const nums = value.match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(",", "."))) ?? [];
  if (nums.length === 0) return [null, null];
  if (nums.length === 1) return [nums[0], null];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
}

/** RPE -> RiR (10 - RPE); rejects RPE > 10 so negative RiR never hits wger. */
export function rpeToRir(value: unknown): [number | null, number | null] {
  const [lo, hi] = toRange(value);
  if (lo === null || lo > 10) return [null, null];
  // wger only accepts RIR in [0, 4.5] — an easy warmup set (RPE 3 → RIR 7) has no RIR value to record.
  const valid = (n: number) => (n >= 0 && n <= 4.5 ? n : null);
  if (hi === null) return [valid(10 - lo), null];
  if (hi > 10) return [null, null];
  return [valid(10 - hi), valid(10 - lo)];
}

export const INGREDIENT_MAP_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-ingredients.json");

/** Normalized food name -> wger ingredient id. */
export function loadIngredientMap(mapPath = INGREDIENT_MAP_PATH): Record<string, number> {
  if (!fs.existsSync(mapPath)) return {};
  const raw = JSON.parse(fs.readFileSync(mapPath, "utf8"));
  const out: Record<string, number> = {};
  for (const [food, entry] of Object.entries<any>(raw)) {
    const id = typeof entry === "number" ? entry : entry?.id;
    if (typeof id === "number") out[norm(food)] = id;
  }
  return out;
}

/** Michaels floors from bodyweight and LBM (kg). */
export function michaelsFloors(weightKg: number, lbmKg: number) {
  return { protein: lbmKg * 2.2, fat: weightKg * 0.8, eaKcal: lbmKg * 30 };
}

export function token(): string {
  if (process.env.WGER_TOKEN) return process.env.WGER_TOKEN.trim();
  const file = athleteTokenPath();
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  console.error(`Missing WGER_TOKEN env var (or ${file}).`);
  console.error(`Get the API token from wger:  Settings → API key (or ask the wger host).`);
  process.exit(1);
}

/**
 * wger username of the athlete whose token we hold — no personal name is kept on disk.
 * Falls back to `fallback` (usually the slug) when wger is unreachable.
 */
export async function athleteUsername(fallback = ""): Promise<string> {
  try {
    const profile = await api("GET", "userprofile/");
    return String(profile?.username ?? "") || fallback;
  } catch {
    return fallback;
  }
}

export const AUTH = () => ({
  Authorization: `Token ${token()}`,
  "Content-Type": "application/json",
});

export async function api(method: string, endpoint: string, body?: unknown): Promise<any> {
  const res = await fetch(`${WGER_URL}/api/v2/${endpoint}`, {
    method,
    headers: AUTH(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${endpoint} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

export async function fetchAll(endpoint: string): Promise<any[]> {
  const rows: any[] = [];
  let url: string | null = `${WGER_URL}/api/v2/${endpoint}${endpoint.includes("?") ? "&" : "?"}limit=200`;
  while (url) {
    const res = await fetch(url, { headers: AUTH() });
    if (!res.ok) throw new Error(`GET ${endpoint} → ${res.status}`);
    const page: any = await res.json();
    rows.push(...(page.results ?? []));
    url = page.next;
  }
  return rows;
}

// ── Measurement categories ────────────────────────────────────────────────────

export const SITE_LABELS: Record<string, string> = {
  chest: "Chest girth",
  waist_narrowest: "Waist narrowest",
  umbilical: "Umbilical girth",
  hip_widest: "Hip widest",
  thigh_mid: "Thigh mid",
  bicep_flexed: "Bicep flexed",
  forearm: "Forearm girth",
};

export const FOLD_LABELS: Record<string, string> = {
  chest: "Skinfold chest",
  abdomen: "Skinfold abdomen",
  thigh: "Skinfold thigh",
  tricep: "Skinfold tricep",
  suprailiac: "Skinfold suprailiac",
  subscapular: "Skinfold subscapular",
  midaxillary: "Skinfold midaxillary",
};

/** Ensure a custom measurement category exists; returns its id. */
export async function ensureCategory(categories: any[], name: string, unit: string): Promise<string> {
  const existing = categories.find((c) => c.name === name && !c.parent);
  if (existing) return existing.id;
  const created = await api("POST", "measurement-category/", { name, unit, metric_type: "custom" });
  categories.push(created);
  return created.id;
}

/** Insert a measurement, or update the existing one for that (category, day). */
export async function upsertMeasurement(
  existing: any[],
  payload: { category: string; date: string; value: number; extra_data?: Record<string, unknown> },
): Promise<void> {
  const day = payload.date.slice(0, 10);
  const found = existing.find(
    (m) => m.category === payload.category && String(m.date).slice(0, 10) === day,
  );
  if (found) {
    if (Number(found.value) !== payload.value) await api("PATCH", `measurement/${found.id}/`, payload);
  } else {
    const created = await api("POST", "measurement/", payload);
    existing.push(created);
  }
}

/** Map a measure key (weight / body_fat_pct / site:* / fold:*) to its category. */
export function measureKinds(data: any): { kind: string; value: number }[] {
  const entries: { kind: string; value: number }[] = [];
  for (const [key, value] of Object.entries<any>(data.core_metrics ?? {})) {
    if (typeof value !== "number") continue;
    if (key === "weight") entries.push({ kind: "body_weight", value });
    else if (key === "body_fat_pct") entries.push({ kind: "body_fat", value });
  }
  for (const [site, value] of Object.entries<any>(data.mandatory_sites ?? {})) {
    if (typeof value === "number") entries.push({ kind: `site:${site}`, value });
  }
  for (const [site, value] of Object.entries<any>(data.skin_folds ?? {})) {
    if (typeof value === "number") entries.push({ kind: `fold:${site}`, value });
  }
  return entries;
}

/** Resolve a measure kind to the wger measurement category id (creating it when needed). */
export async function categoryFor(
  kind: string,
  categories: any[],
  bodyWeightCategory: any,
): Promise<string> {
  if (kind === "body_weight") {
    if (!bodyWeightCategory) throw new Error("No body_weight category exists in wger — create one in the app first.");
    return bodyWeightCategory.id;
  }
  if (kind === "body_fat") return ensureCategory(categories, "Body fat", "%");
  if (kind.startsWith("site:")) {
    const site = kind.slice(5);
    return ensureCategory(categories, SITE_LABELS[site] ?? site, "cm");
  }
  const site = kind.slice(5);
  return ensureCategory(categories, FOLD_LABELS[site] ?? site, "mm");
}
