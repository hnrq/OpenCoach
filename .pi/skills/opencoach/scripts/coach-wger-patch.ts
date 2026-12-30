import * as fs from "fs";
import * as path from "path";
import { api, fetchAll } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-patch.ts
 * Edits an existing wger routine in place (no delete/recreate — ids and slot links stay intact).
 *
 * Usage:
 *   coach-wger-patch add  --day <name> --id <wger_id> [--sets N] [--reps A-B] [--rpe A-B] [--rest S] [--weight KG] [--note TEXT] [--after <exercise name>] [--routine ID] [--apply]
 *   coach-wger-patch rm   --day <name> --id <wger_id|exercise name> [--routine ID] [--apply]
 *   coach-wger-patch set  --day <name> --id <wger_id|exercise name> [--sets N] [--reps A-B] [--rpe A-B] [--rest S] [--weight KG] [--note TEXT] [--routine ID] [--apply]
 *
 *   --routine  wger routine id (default: the athlete's most recent routine)
 *   --apply    actually write (dry run by default)
 */

const CACHE_PATH = path.join(process.cwd(), ".pi", "context", "coaching", "lookup", "wger-exercises.json");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function help() {
  console.log(`
Usage: opencoach wger-patch <add|rm|set> [options]

Edits an existing wger routine in place (routine/day/slot ids are preserved).

Actions:
  add   add an exercise to a day
  rm    remove an exercise from a day
  set   change sets / reps / rpe / note / rest / weight of an exercise

Options:
  --day <name>        wger day name, e.g. "Push"
  --id <id|name>      wger exercise id (add) or id / exercise name (rm, set)
  --sets <n>          working sets
  --reps <a-b|a>      rep target (range or single)
  --rpe <a-b|a>       RPE target (range or single, 10 - RPE = RiR)
  --rest <seconds>    rest between sets
  --weight <kg>       starting load (iteration 1)
  --note <text>       coaching cue (slot comment, 200 chars max)
  --after <name>      (add) insert the new slot after this exercise
  --routine <id>      routine id (default: most recent routine)
  --apply             write (dry run by default)
  --help              Show this help

Examples:
  opencoach wger-patch add --day Push --id 1729 --sets 3 --reps 12-15 --rpe 7 --after "Lateral Raises" --apply
  opencoach wger-patch set --day Push --id 1729 --sets 4 --apply
  opencoach wger-patch rm --day Push --id 1729 --apply
`);
}

const val = (args: string[], flag: string) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};
const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));

export function toRange(value: string): [number | null, number | null] {
  const nums = value.match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(",", "."))) ?? [];
  if (nums.length === 0) return [null, null];
  if (nums.length === 1) return [nums[0], null];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
}

/** RPE -> RiR (10 - RPE); range gives [minRir, maxRir]. */
export function rpeToRir(value: string): [number | null, number | null] {
  const [lo, hi] = toRange(value);
  if (lo === null) return [null, null];
  if (hi === null) return [10 - lo, null];
  return [10 - hi, 10 - lo];
}

/** Exercise id by name from the cached wger index (used for rm/set by name). */
function idByName(name: string): number | undefined {
  if (!fs.existsSync(CACHE_PATH)) return undefined;
  const idx = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  return idx.byName?.[norm(name)]?.id;
}

type Routine = { id: number; name: string; days: any[] };

async function latestRoutineId(): Promise<number> {
  const routines = await fetchAll("routine/");
  if (routines.length === 0) throw new Error("No routines in wger for this athlete.");
  routines.sort((a: any, b: any) => String(b.start).localeCompare(String(a.start)) || b.id - a.id);
  return routines[0].id;
}

function findDay(routine: Routine, dayName: string): any {
  const day = routine.days.find((d) => norm(d.name ?? "") === norm(dayName));
  if (!day) {
    throw new Error(`Day "${dayName}" not found. Available: ${routine.days.map((d) => d.name).join(", ")}`);
  }
  return day;
}

function exerciseNameOf(entry: any, names: Map<number, string>): string {
  return names.get(Number(entry.exercise)) ?? `#${entry.exercise}`;
}

async function exerciseNames(ids: number[], extra: Map<number, string> = new Map()): Promise<Map<number, string>> {
  const missing = ids.filter((id) => !extra.has(id));
  if (missing.length > 0) {
    for (const info of await fetchAll(`exerciseinfo/?id__in=${missing.join(",")}`)) {
      const en = (info.translations ?? []).find((t: any) => t.language === 2) ?? (info.translations ?? [])[0];
      extra.set(Number(info.id), String(en?.name ?? `#${info.id}`).trim());
    }
  }
  return extra;
}

/** Set an iteration-1 config row (PATCH when present, POST when absent). */
async function upsertConfig(
  endpoint: string,
  entry: any,
  rows: any[] | undefined,
  value: number | string,
): Promise<void> {
  const existing = (rows ?? []).find((r) => Number(r.iteration) === 1);
  if (existing) return void (await api("PATCH", `${endpoint}/${existing.id}/`, { value }));
  await api("POST", `${endpoint}/`, { slot_entry: entry.id, iteration: 1, value });
}

/** Drop the iteration-1 row (e.g. shrinking a rep range to a single number). */
async function deleteConfig(endpoint: string, rows: any[] | undefined): Promise<void> {
  const existing = (rows ?? []).find((r) => Number(r.iteration) === 1);
  if (existing) await api("DELETE", `${endpoint}/${existing.id}/`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h") || args.length === 0) return help();
  const action = args[0];
  if (!["add", "rm", "set"].includes(action)) throw new Error(`Unknown action "${action}" (use add | rm | set).`);
  const apply = args.includes("--apply");
  const dayName = val(args, "--day");
  if (!dayName) throw new Error("--day is required.");
  const idArg = val(args, "--id");
  if (!idArg) throw new Error("--id is required.");

  const routineId = val(args, "--routine") ? Number(val(args, "--routine")) : await latestRoutineId();
  const structure = await api("GET", `routine/${routineId}/structure/`);
  const routine: Routine = {
    id: structure.id,
    name: structure.name,
    days: [...(structure.days ?? [])].sort((a: any, b: any) => a.order - b.order),
  };
  const day = findDay(routine, dayName);
  const slots = [...(day.slots ?? [])].sort((a: any, b: any) => a.order - b.order);
  const entries = slots.flatMap((s: any) => (s.entries ?? []).map((e: any) => ({ slot: s, entry: e })));
  const idsInDay = entries.map((x: any) => Number(x.entry.exercise));
  const names = await exerciseNames(idsInDay);

  console.log(`${apply ? "PATCH" : "DRY RUN"} routine #${routine.id} "${routine.name}" · day "${day.name}" · ${action}`);

  if (action === "add") {
    const exerciseId = Number(idArg);
    if (!Number.isFinite(exerciseId)) throw new Error("add needs a numeric --id (wger exercise id).");
    const exNames = await exerciseNames([exerciseId]);
    const exName = exNames.get(exerciseId)!;

    const afterName = val(args, "--after");
    let insertOrder: number;
    if (afterName) {
      const anchor = entries.find((x: any) => norm(exerciseNameOf(x.entry, names)) === norm(afterName));
      if (!anchor) throw new Error(`--after "${afterName}" not found in day "${day.name}".`);
      insertOrder = anchor.slot.order + 1;
      // shift later slots up to make room
      const later = slots.filter((s: any) => s.order >= insertOrder).sort((a: any, b: any) => b.order - a.order);
      for (const s of later) {
        if (apply) await api("PATCH", `slot/${s.id}/`, { order: s.order + 1 });
      }
      if (later.length) console.log(`  shift ${later.length} slot(s) after order ${insertOrder}`);
    } else {
      insertOrder = slots.length ? Math.max(...slots.map((s: any) => s.order)) + 1 : 1;
    }

    const note = val(args, "--note");
    const sets = num(val(args, "--sets"));
    const reps = val(args, "--reps");
    const rpe = val(args, "--rpe");
    const rest = num(val(args, "--rest"));
    const weight = num(val(args, "--weight"));

    console.log(`  + ${exName} #${exerciseId} at slot order ${insertOrder}`);
    if (sets !== undefined) console.log(`    sets: ${sets}`);
    if (reps) console.log(`    reps: ${reps}`);
    if (rpe) console.log(`    rpe: ${rpe} (rir ${rpeToRir(rpe).filter((v) => v !== null).join("-")})`);
    if (rest !== undefined) console.log(`    rest: ${rest}s`);
    if (weight !== undefined) console.log(`    weight: ${weight} kg`);
    if (note) console.log(`    note: "${note.slice(0, 60)}${note.length > 60 ? "…" : ""}"`);
    if (!apply) {
      console.log("\nNothing written. Re-run with --apply.");
      return;
    }

    const slot = await api("POST", "slot/", { day: day.id, order: insertOrder, comment: String(note ?? "").slice(0, 200) });
    const entry = await api("POST", "slot-entry/", {
      slot: slot.id,
      exercise: exerciseId,
      order: 1,
      type: "normal",
      comment: "",
    });
    if (sets !== undefined) await api("POST", "sets-config/", { slot_entry: entry.id, iteration: 1, value: sets });
    if (reps) {
      const [rMin, rMax] = toRange(reps);
      if (rMin !== null) await api("POST", "repetitions-config/", { slot_entry: entry.id, iteration: 1, value: rMin });
      if (rMax !== null) await api("POST", "max-repetitions-config/", { slot_entry: entry.id, iteration: 1, value: rMax });
    }
    if (rpe) {
      const [rirMin, rirMax] = rpeToRir(rpe);
      if (rirMin !== null) await api("POST", "rir-config/", { slot_entry: entry.id, iteration: 1, value: rirMin });
      if (rirMax !== null) await api("POST", "max-rir-config/", { slot_entry: entry.id, iteration: 1, value: rirMax });
    }
    if (rest !== undefined) await api("POST", "rest-config/", { slot_entry: entry.id, iteration: 1, value: Math.min(rest, 1800) });
    if (weight !== undefined) await api("POST", "weight-config/", { slot_entry: entry.id, iteration: 1, value: weight });
    console.log(`\nAdded ${exName} #${exerciseId} to "${day.name}" (slot #${slot.id}, entry #${entry.id}).`);
    return;
  }

  // rm / set: find the entry by exercise id or name
  const byId = Number(idArg);
  const targetEntry = Number.isFinite(byId)
    ? entries.find((x: any) => Number(x.entry.exercise) === byId)
    : entries.find((x: any) => norm(exerciseNameOf(x.entry, names)) === norm(idArg));
  if (!targetEntry) throw new Error(`Exercise "${idArg}" not found in day "${day.name}".`);
  const exName = exerciseNameOf(targetEntry.entry, names);

  if (action === "rm") {
    console.log(`  - ${exName} #${targetEntry.entry.exercise} (slot #${targetEntry.slot.id}, entry #${targetEntry.entry.id})`);
    if (!apply) {
      console.log("\nNothing written. Re-run with --apply.");
      return;
    }
    await api("DELETE", `slot-entry/${targetEntry.entry.id}/`);
    const remaining = (targetEntry.slot.entries ?? []).filter((e: any) => e.id !== targetEntry.entry.id);
    if (remaining.length === 0) await api("DELETE", `slot/${targetEntry.slot.id}/`);
    // renumber remaining slots in the day
    const rest = slots.filter((s: any) => s.id !== targetEntry.slot.id).sort((a: any, b: any) => a.order - b.order);
    for (const [i, s] of rest.entries()) {
      if (s.order !== i + 1) await api("PATCH", `slot/${s.id}/`, { order: i + 1 });
    }
    console.log(`\nRemoved ${exName} from "${day.name}".`);
    return;
  }

  // set
  const note = val(args, "--note");
  const sets = num(val(args, "--sets"));
  const reps = val(args, "--reps");
  const rpe = val(args, "--rpe");
  const rest = num(val(args, "--rest"));
  const weight = num(val(args, "--weight"));
  const changes: string[] = [];
  if (sets !== undefined) changes.push(`sets → ${sets}`);
  if (reps) changes.push(`reps → ${reps}`);
  if (rpe) changes.push(`rpe → ${rpe}`);
  if (rest !== undefined) changes.push(`rest → ${rest}s`);
  if (weight !== undefined) changes.push(`weight → ${weight} kg`);
  if (note !== undefined) changes.push(`note → "${String(note).slice(0, 40)}"`);
  if (changes.length === 0) throw new Error("Nothing to change — pass at least one of --sets/--reps/--rpe/--rest/--weight/--note.");

  console.log(`  ~ ${exName} #${targetEntry.entry.exercise}: ${changes.join(" · ")}`);
  if (!apply) {
    console.log("\nNothing written. Re-run with --apply.");
    return;
  }
  const entry = targetEntry.entry;
  if (sets !== undefined) await upsertConfig("sets-config", entry, entry.set_nr_configs, sets);
  if (reps) {
    const [rMin, rMax] = toRange(reps);
    if (rMin !== null) await upsertConfig("repetitions-config", entry, entry.repetitions_configs, rMin);
    if (rMax !== null) await upsertConfig("max-repetitions-config", entry, entry.max_repetitions_configs, rMax);
    else await deleteConfig("max-repetitions-config", entry.max_repetitions_configs);
  }
  if (rpe) {
    const [rirMin, rirMax] = rpeToRir(rpe);
    if (rirMin !== null) await upsertConfig("rir-config", entry, entry.rir_configs, rirMin);
    if (rirMax !== null) await upsertConfig("max-rir-config", entry, entry.max_rir_configs, rirMax);
    else await deleteConfig("max-rir-config", entry.max_rir_configs);
  }
  if (rest !== undefined) await upsertConfig("rest-config", entry, entry.rest_configs, Math.min(rest, 1800));
  if (weight !== undefined) await upsertConfig("weight-config", entry, entry.weight_configs, weight);
  if (note !== undefined) await api("PATCH", `slot/${targetEntry.slot.id}/`, { comment: String(note).slice(0, 200) });
  console.log(`\nUpdated ${exName} on "${day.name}".`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err?.message ?? err);
    process.exit(1);
  });
}
