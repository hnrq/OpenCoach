import * as fs from "fs";
import * as path from "path";
import { athletePaths, rel } from "./athlete.ts";
import { api, fetchAll } from "./wger-client.ts";

/**
 * OpenCoach: coach-wger-pull.ts
 * Pulls a routine from wger back into a training draft JSON (inverse of wger-push).
 * Every exercise comes back with its wger_id, so the draft can be re-pushed as-is.
 *
 * Usage:
 *   coach-wger-pull [--routine <id>] [--date YYYY-MM-DD] [--out <path>]
 *
 *   --routine  wger routine id (default: the athlete's most recent routine)
 *   --date     date written into the draft (default: routine start date)
 *   --out      output path (default athletes/<slug>/.drafts/training-<date>.json)
 */

function help() {
  console.log(`
Usage: opencoach wger-pull [options]

Pulls a wger routine into a training draft JSON and prints a summary.

Options:
  --routine <id>      wger routine id (default: the athlete's most recent routine)
  --date YYYY-MM-DD   date written into the draft (default: the routine start date)
  --out <path>        output path (default athletes/<slug>/.drafts/training-<date>.json)
  --help              Show this help

Examples:
  opencoach wger-pull
  opencoach wger-pull --routine 7 --date 2026-12-27
  opencoach wger-pull --out /tmp/training.json
`);
}

function englishName(info: any): string {
  const tr = (info?.translations ?? []).find((t: any) => t.language === 2) ?? (info?.translations ?? [])[0];
  return String(tr?.name ?? `Exercise #${info?.id}`).trim();
}

/** Parse the wger-push slot comment: "name · W: 12×~50% / 10×~65% · reps 6–10 · RPE 8 · note". */
function parseComment(comment: string) {
  const parts = String(comment ?? "").split(" · ").map((s) => s.trim()).filter(Boolean);
  const out: { name?: string; warmup?: { reps: number; load: string }[]; reps?: string; rpe?: string; note?: string } = {};
  const rest: string[] = [];
  for (const part of parts) {
    if (out.name === undefined) {
      out.name = part;
    } else if (part.startsWith("W: ")) {
      out.warmup = part.slice(3).split(" / ").flatMap((w) => {
        const m = w.match(/^(\d+)\s*[×x]\s*(.+)$/);
        return m ? [{ reps: Number(m[1]), load: m[2].trim() }] : [];
      });
    } else if (part.startsWith("reps ")) {
      out.reps = part.slice(5).trim();
    } else if (part.startsWith("RPE ")) {
      out.rpe = part.slice(4).trim();
    } else {
      rest.push(part);
    }
  }
  if (rest.length) out.note = rest.join(" · ");
  return out;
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

  // 1. Pick the routine
  const routines = await fetchAll("routine/");
  if (routines.length === 0) {
    console.error("No routines in wger for this athlete.");
    process.exit(1);
  }
  routines.sort((a: any, b: any) => String(b.start).localeCompare(String(a.start)) || b.id - a.id);
  const routineId = val("--routine") ? Number(val("--routine")) : routines[0].id;
  const routine = routines.find((r: any) => r.id === routineId);
  if (!routine) {
    console.error(`Routine #${routineId} not found. Available: ${routines.map((r: any) => r.id).join(", ")}`);
    process.exit(1);
  }

  const date = val("--date") ?? routine.start ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(`Error: --date must be YYYY-MM-DD (got "${date}").`);
    process.exit(1);
  }
  const outPath = val("--out") ?? path.join(athlete.drafts, `training-${date}.json`);

  // 2. Days → slots → slot entries
  const days = (await fetchAll(`day/?routine=${routine.id}`)).sort((a: any, b: any) => a.order - b.order);
  if (days.length === 0) {
    console.error(`Routine #${routine.id} has no days.`);
    process.exit(1);
  }
  const infoCache = new Map<number, any>();
  const getInfo = async (id: number) => {
    if (!infoCache.has(id)) infoCache.set(id, await api("GET", `exerciseinfo/${id}/`));
    return infoCache.get(id);
  };

  const sessions: any[] = [];
  let totalExercises = 0;
  for (const day of days) {
    const slots = (await fetchAll(`slot/?day=${day.id}`)).sort((a: any, b: any) => a.order - b.order);
    const exercises: any[] = [];
    for (const slot of slots) {
      const entries = await fetchAll(`slot-entry/?slot=${slot.id}`);
      for (const entry of entries) {
        const info = await getInfo(entry.exercise);
        const comment = parseComment(entry.comment);
        const setsCfg = (await fetchAll(`sets-config/?slot_entry=${entry.id}`))[0];
        const repsCfg = (await fetchAll(`repetitions-config/?slot_entry=${entry.id}`))[0];
        const rirCfg = (await fetchAll(`rir-config/?slot_entry=${entry.id}`))[0];

        const ex: any = {
          name: englishName(info),
          wger_id: entry.exercise,
          bodyPart: String(info?.category?.name ?? "").toUpperCase(),
          equipment:
            (info?.equipment ?? []).map((e: any) => e.name).join(", ") || "none (bodyweight exercise)",
          target: (info?.muscles ?? [])
            .map((m: any) => m.name_en ?? m.name ?? "")
            .filter(Boolean)
            .join(", ")
            .toUpperCase(),
          sets: setsCfg ? Number(setsCfg.value) : undefined,
          reps: comment.reps ?? (repsCfg ? String(Number(repsCfg.value)) : undefined),
          rpe: comment.rpe ?? (rirCfg && rirCfg.value !== null ? String(10 - Number(rirCfg.value)) : undefined),
          note: comment.note,
        };
        if (comment.warmup?.length) ex.warmup_sets = comment.warmup;
        for (const k of ["bodyPart", "equipment", "target", "sets", "reps", "rpe", "note"]) {
          if (ex[k] === undefined || ex[k] === "") delete ex[k];
        }
        exercises.push(ex);
        totalExercises++;
      }
    }
    const desc = String(day.description ?? "");
    const [firstPart, ...restParts] = desc.split(" — ");
    const focus = firstPart?.trim() || day.name;
    let note = restParts.join(" — ").trim();
    // wger-push writes "focus — note"; a routine pushed from a bad pull can repeat it
    if (note === focus || note.startsWith(`${focus} — `)) note = note.slice(focus.length).replace(/^ — /, "").trim();
    sessions.push({
      day: day.name,
      focus,
      ...(note ? { scheduling_note: note } : {}),
      exercises,
    });
  }

  const weekly_schedule: Record<string, string> = {};
  for (const s of sessions) weekly_schedule[s.day] = s.focus;

  const draft = {
    athlete: profile.name ?? athlete.slug,
    date,
    methodology: "Michaels",
    weekly_schedule,
    sessions,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(draft, null, 2) + "\n");

  console.log(`\nPulled routine #${routine.id} "${routine.name}" → ${rel(outPath)}`);
  console.log(`  sessions: ${sessions.length} · exercises: ${totalExercises}`);
  for (const s of sessions) {
    console.log(`  ${s.day}: ${s.focus} (${s.exercises.length} exercises)`);
  }
  console.log(`\nValidate with:  pnpm opencoach save-session training --date ${date}`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
