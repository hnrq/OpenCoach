import * as fs from "fs";
import * as path from "path";
import { athletePaths } from "./athlete.ts";
import { token } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-push.ts
 * Pushes a training/<date>.json plan into a self-hosted wger instance as a routine.
 *
 * Usage: coach-wger-push [--date YYYY-MM-DD] [--apply] [--refresh]
 *   default: dry run — matches exercises and prints what would be created
 *   --apply      actually create routine / days / slots / slot entries
 *   --refresh    ignore the cached wger exercise index and refetch it
 *
 * Env: WGER_URL (default http://192.168.15.8:8000), WGER_TOKEN
 *      (fallback: ~/.config/opencoach/athletes/<slug>.token)
 *
 * Exercise names are matched case-insensitively against wger's exercise
 * translations. No match → reported, never invented: wger's catalogue is
 * multilingual and a guessed id would silently prescribe the wrong lift.
 */

const WGER_URL = (process.env.WGER_URL ?? "https://wger.hnrq.dev").replace(/\/+$/, "");
const CACHE_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-exercises.json");
const TTL_DAYS = 30;

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const refresh = args.includes("--refresh");
const dateIdx = args.indexOf("--date");
const date = dateIdx === -1 ? new Date().toISOString().slice(0, 10) : args[dateIdx + 1];

if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error("Error: --date requires YYYY-MM-DD");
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

/** name(lowercase) → {id, equipment}, from wger's exercises (all translations). */
type Index = { byName: Record<string, { id: number; equipment: string[] }> };

async function exerciseIndex(): Promise<Index> {
  if (!refresh && fs.existsSync(CACHE_PATH)) {
    const age = Date.now() - fs.statSync(CACHE_PATH).mtimeMs;
    if (age < TTL_DAYS * 86_400_000) return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  }
  const byName: Index["byName"] = {};
  let url: string | null = `${WGER_URL}/api/v2/exerciseinfo/?limit=200`;
  while (url) {
    const res = await fetch(url, { headers: AUTH });
    if (!res.ok) throw new Error(`GET exerciseinfo → ${res.status}`);
    const page: any = await res.json();
    for (const row of page.results ?? []) {
      if (typeof row.id !== "number") continue;
      const equipment = (row.equipment ?? []).map((e: any) => norm(e.name ?? ""));
      for (const translation of row.translations ?? []) {
        if (typeof translation.name !== "string") continue;
        byName[norm(translation.name)] ??= { id: row.id, equipment };
      }
    }
    url = page.next;
  }
  const index: Index = { byName };
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify({ fetchedAt: new Date().toISOString(), ...index }, null, 1));
  return index;
}

const EQUIPMENT_PREFIXES = [
  "barbell", "dumbbell", "cable", "smith machine", "ez bar", "lever", "machine", "band",
  "kettlebell", "plate", "trap bar", "medicine ball", "swiss ball", "resistance band", "rope",
];

/**
 * Resolve a plan exercise to a wger exercise id without guessing.
 * 1. explicit `wger_id` in the plan (the normal path — the draft comes from wger or wger-pull)
 * 2. exact name match against the wger catalogue (legacy plans without wger_id)
 * 3. equipment prefix stripped, but only if wger's own equipment agrees
 */
function resolve(
  exercise: any,
  index: Index | null,
): { id: number; how: string } | null {
  if (typeof exercise.wger_id === "number") return { id: exercise.wger_id, how: "explicit wger_id" };
  if (!index) return null;
  const name = norm(exercise.name ?? "");
  const exact = index.byName[name];
  if (exact) return { id: exact.id, how: "exact" };
  const prefix = EQUIPMENT_PREFIXES.find((eq) => name.startsWith(`${eq} `));
  if (!prefix) return null;
  const candidate = index.byName[name.slice(prefix.length + 1)];
  if (!candidate) return null;
  if (candidate.equipment.length === 0 || candidate.equipment.includes(prefix)) {
    return { id: candidate.id, how: `equipment-verified (${prefix})` };
  }
  return null;
}

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return null;
  const match = value.match(/\d+(?:[.,]\d+)?/);
  return match ? Number(match[0].replace(",", ".")) : null;
};

/** "8-12" -> [8, 12]; "10" -> [10, null]; null -> [null, null]. */
const toRange = (value: unknown): [number | null, number | null] => {
  if (typeof value === "number") return [value, null];
  if (typeof value !== "string") return [null, null];
  const nums = value.match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(",", "."))) ?? [];
  if (nums.length === 0) return [null, null];
  if (nums.length === 1) return [nums[0], null];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
};

/** RPE -> RiR (10 - RPE). A range gives [minRir, maxRir] = [10 - maxRpe, 10 - minRpe]. */
const rpeToRirRange = (value: unknown): [number | null, number | null] => {
  const [lo, hi] = toRange(value);
  if (lo === null) return [null, null];
  if (hi === null) return [lo <= 10 ? 10 - lo : null, null];
  if (lo > 10 || hi > 10) return [null, null];
  return [10 - hi, 10 - lo];
};

async function main() {
  const file = path.join(athletePaths().drafts, `training-${date}.json`);
  if (!fs.existsSync(file)) {
    console.error(`No training plan for ${date}: ${file} does not exist.`);
    process.exit(1);
  }
  const plan = JSON.parse(fs.readFileSync(file, "utf8"));
  const allSessions: any[] = plan.sessions ?? [];
  // Empty non-rest sessions are not pushed: wger renders them as empty days. Rest days are kept.
  const sessions = allSessions.filter((s) => (s.exercises ?? []).length > 0 || s.is_rest === true);
  const emptySessions = allSessions.length - sessions.length;
  if (sessions.length === 0) {
    console.error("Plan has no sessions with exercises — nothing to push.");
    process.exit(1);
  }
  // wger caps day names at 20 chars — fail loudly rather than silently truncating the label.
  const longLabels = sessions.filter((s: any) => String(s.day ?? "").length > 20);
  if (longLabels.length > 0) {
    console.error(
      `Day label longer than 20 chars (wger limit): ${longLabels.map((s: any) => `"${s.day}"`).join(", ")}`,
    );
    process.exit(1);
  }

  // Only load the wger exercise index when some exercise has no wger_id to match from.
  const needsIndex = sessions.some((s: any) =>
    (s.exercises ?? []).some((e: any) => typeof e.wger_id !== "number"),
  );
  const index = needsIndex ? await exerciseIndex() : null;
  const unmatched = new Set<string>();
  const resolutions = new Map<string, { id: number; how: string }>();
  let matched = 0;
  let total = 0;
  for (const session of sessions) {
    for (const exercise of session.exercises ?? []) {
      total++;
      const hit = resolve(exercise, index);
      if (hit) {
        matched++;
        resolutions.set(exercise.name, hit);
      } else unmatched.add(exercise.name);
    }
  }

  console.log(`${apply ? "PUSH" : "DRY RUN"} ${date} → ${WGER_URL}`);
  if (emptySessions > 0) console.log(`  skipped ${emptySessions} empty session(s)`);
  console.log(`  sessions: ${sessions.length} · exercises: ${total} · matched: ${matched} · unmatched: ${unmatched.size}`);
  for (const [name, hit] of resolutions) console.log(`  match: ${name} → #${hit.id} (${hit.how})`);
  for (const name of [...unmatched].sort()) console.log(`  UNMATCHED: ${name}`);
  if (!apply) {
    console.log("\nNothing written. Re-run with --apply to create the routine in wger.");
    return;
  }

  const routineName = `OpenCoach ${date}`;
  // Re-push replaces the previous push for that date instead of duplicating it.
  const existing = await api("GET", `routine/?name=${encodeURIComponent(routineName)}`);
  for (const old of existing.results ?? []) {
    if (old.name === routineName) {
      await api("DELETE", `routine/${old.id}/`);
      console.log(`  replaced previous routine #${old.id}`);
    }
  }

  // wger caps a routine at 120 days; 16 weeks covers the usual block between appointments.
  const endDate = (() => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 112);
    return d.toISOString().slice(0, 10);
  })();

  const routine = await api("POST", "routine/", {
    name: routineName,
    description: `Pushed from training-${date}.json (${plan.sport_context?.sport ?? "training"})`,
    start: date,
    end: endDate,
    is_template: false,
    is_public: false,
    fit_in_week: false,
  });
  console.log(`  routine #${routine.id} created (${date} → ${endDate})`);

  // exercise name → wger slot-entry id, for the progression rules below
  const entryIds = new Map<string, number>();
  const ruleFieldEndpoint: Record<string, string> = {
    weight: "weight-config",
    repetitions: "repetitions-config",
    sets: "sets-config",
    rir: "rir-config",
    rest: "rest-config",
  };

  for (const [dayOrder, session] of sessions.entries()) {
    const day = await api("POST", "day/", {
      routine: routine.id,
      order: dayOrder + 1,
      name: String(session.day ?? `day ${dayOrder + 1}`),
      description: [session.focus, session.scheduling_note].filter(Boolean).join(" — ").slice(0, 1000),
      is_rest: session.is_rest === true,
      // The routine is not tied to weekdays: a day stays active until a session is logged.
      need_logs_to_advance: true,
    });
    const entries = session.exercises ?? [];
    let created = 0;
    for (const [order, exercise] of entries.entries()) {
      const exerciseId = resolutions.get(exercise.name)?.id;
      if (!exerciseId) continue;
      created++;
      const warmup = (exercise.warmup_sets ?? [])
        .map((w: any) => `${w.reps}×${w.load}`)
        .join(" / ");
      // wger slot comment holds the coaching note (200 chars); the slot-entry comment the warmup text (100).
      const slot = await api("POST", "slot/", {
        day: day.id,
        order: order + 1,
        comment: String(exercise.note ?? "").slice(0, 200),
      });
      const entry = await api("POST", "slot-entry/", {
        slot: slot.id,
        exercise: exerciseId,
        order: 1,
        type: exercise.type ?? "normal",
        comment: warmup ? `W: ${warmup}`.slice(0, 100) : "",
      });
      const sets = toNumber(exercise.sets);
      if (sets) await api("POST", "sets-config/", { slot_entry: entry.id, iteration: 1, value: sets });

      const [repsMin, repsMax] = toRange(exercise.reps);
      if (repsMin !== null)
        await api("POST", "repetitions-config/", { slot_entry: entry.id, iteration: 1, value: repsMin });
      if (repsMax !== null)
        await api("POST", "max-repetitions-config/", { slot_entry: entry.id, iteration: 1, value: repsMax });

      const [rirMin, rirMax] = rpeToRirRange(exercise.rpe);
      if (rirMin !== null)
        await api("POST", "rir-config/", { slot_entry: entry.id, iteration: 1, value: rirMin });
      if (rirMax !== null)
        await api("POST", "max-rir-config/", { slot_entry: entry.id, iteration: 1, value: rirMax });

      if (typeof exercise.rest_s === "number")
        await api("POST", "rest-config/", { slot_entry: entry.id, iteration: 1, value: Math.min(exercise.rest_s, 1800) });
      if (typeof exercise.weight_kg === "number")
        await api("POST", "weight-config/", { slot_entry: entry.id, iteration: 1, value: exercise.weight_kg });
      entryIds.set(exercise.name, entry.id);
    }
    console.log(`  day "${day.name}" #${day.id} with ${created}/${entries.length} exercises`);
  }

  // wger progression rules: one config row per (slot entry, iteration, field).
  const rules: any[] = plan.progression?.rules ?? [];
  let rulesPushed = 0;
  for (const rule of rules) {
    const endpoint = ruleFieldEndpoint[rule.field];
    if (!endpoint) continue;
    const targets = rule.exercise
      ? [[rule.exercise, entryIds.get(rule.exercise)]]
      : [...entryIds.entries()];
    for (const [, entryId] of targets) {
      if (!entryId) continue;
      await api("POST", `${endpoint}/`, {
        slot_entry: entryId,
        iteration: rule.iteration,
        value: rule.value,
        operation: rule.operation ?? "r",
        step: rule.step ?? (rule.operation && rule.operation !== "r" ? "abs" : "na"),
        repeat: rule.repeat === true,
        ...(rule.requirements ? { requirements: rule.requirements } : {}),
      });
      rulesPushed++;
    }
  }
  if (rulesPushed > 0) console.log(`  ${rulesPushed} progression rule(s) applied`);

  fs.unlinkSync(file);
  console.log(`\nRoutine #${routine.id} pushed (draft removed). Open ${WGER_URL}/en/routine/${routine.id}/view`);
}

main().catch((err) => {
  console.error(`Fatal: ${err.message}`);
  process.exit(1);
});
