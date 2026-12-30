import * as fs from "fs";
import * as path from "path";
import { athletePaths, rel } from "./athlete.ts";
import { api, fetchAll, localDate } from "./wger-client.ts";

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
export function parseComment(comment: string) {
  const parts = String(comment ?? "").split(" · ").map((s) => s.trim()).filter(Boolean);
  const out: { name?: string; warmup?: { reps: number; load: string }[]; reps?: string; rpe?: string; note?: string } = {};
  const rest: string[] = [];
  for (const part of parts) {
    if (part.startsWith("W: ")) {
      out.warmup = part.slice(3).split(" / ").flatMap((w) => {
        const m = w.match(/^(\d+)\s*[×x]\s*(.+)$/);
        return m ? [{ reps: Number(m[1]), load: m[2].trim() }] : [];
      });
    } else if (part.startsWith("reps ")) {
      out.reps = part.slice(5).trim();
    } else if (part.startsWith("RPE ")) {
      out.rpe = part.slice(4).trim();
    } else if (out.name === undefined) {
      // legacy comment layout started with the exercise name
      out.name = part;
    } else {
      rest.push(part);
    }
  }
  if (rest.length) out.note = rest.join(" · ");
  return out;
}

/** Select the base (iteration 1) config row regardless of API order. */
export const baseConfig = (cfg: any[] | undefined) =>
  (cfg ?? []).find((r) => Number(r.iteration) === 1) ?? null;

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

  const date = val("--date") ?? routine.start ?? localDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(`Error: --date must be YYYY-MM-DD (got "${date}").`);
    process.exit(1);
  }
  const outPath = val("--out") ?? path.join(athlete.drafts, `training-${date}.json`);

  // 2. The whole routine in one call: GET /api/v2/routine/{id}/structure/
  const structure = await api("GET", `routine/${routine.id}/structure/`);
  const days = [...(structure.days ?? [])].sort((a: any, b: any) => a.order - b.order);
  if (days.length === 0) {
    console.error(`Routine #${routine.id} has no days.`);
    process.exit(1);
  }
  const infoCache = new Map<number, any>();
  // One request for every exercise in the routine (wger filters exerciseinfo by id__in).
  const allIds = [
    ...new Set<number>(
      days.flatMap((d: any) =>
        (d.slots ?? []).flatMap((s: any) => (s.entries ?? []).map((e: any) => Number(e.exercise))),
      ),
    ),
  ].filter((n) => Number.isFinite(n));
  if (allIds.length > 0) {
    for (const info of await fetchAll(`exerciseinfo/?id__in=${allIds.join(",")}`)) {
      infoCache.set(info.id, info);
    }
  }
  const getInfo = async (id: number) => infoCache.get(id) ?? null;

  const sessions: any[] = [];
  const progressionRules: any[] = [];
  let totalExercises = 0;
  for (const day of days) {
    const slots = [...(day.slots ?? [])].sort((a: any, b: any) => a.order - b.order);
    const exercises: any[] = [];
    for (const slot of slots) {
      for (const entry of slot.entries ?? []) {
        const info = await getInfo(entry.exercise);
        const comment = parseComment(entry.comment);
        const setsCfg = baseConfig(entry.set_nr_configs);
        const repsCfg = baseConfig(entry.repetitions_configs);
        const maxRepsCfg = baseConfig(entry.max_repetitions_configs);
        const rirCfg = baseConfig(entry.rir_configs);
        const maxRirCfg = baseConfig(entry.max_rir_configs);
        const restCfg = baseConfig(entry.rest_configs);
        const weightCfg = baseConfig(entry.weight_configs);

        const repMin = repsCfg ? Number(repsCfg.value) : null;
        const repMax = maxRepsCfg ? Number(maxRepsCfg.value) : null;
        const reps =
          comment.reps ??
          (repMin !== null && repMax !== null
            ? `${repMin}-${repMax}`
            : repMin !== null
              ? String(repMin)
              : undefined);

        const rir = rirCfg && rirCfg.value !== null ? Number(rirCfg.value) : null;
        const maxRir = maxRirCfg && maxRirCfg.value !== null ? Number(maxRirCfg.value) : null;
        const rpe =
          comment.rpe ??
          (rir !== null && maxRir !== null
            ? `${10 - maxRir}-${10 - rir}`
            : rir !== null
              ? String(10 - rir)
              : undefined);

        const ex: any = {
          name: englishName(info),
          wger_id: entry.exercise,
          ...(entry.type && entry.type !== "normal" ? { type: entry.type } : {}),
          ...(slot.comment ? { note: String(slot.comment) } : comment.note ? { note: comment.note } : {}),
          bodyPart: String(info?.category?.name ?? "").toUpperCase(),
          equipment:
            (info?.equipment ?? []).map((e: any) => e.name).join(", ") || "none (bodyweight exercise)",
          target: (info?.muscles ?? [])
            .map((m: any) => m.name_en ?? m.name ?? "")
            .filter(Boolean)
            .join(", ")
            .toUpperCase(),
          sets: setsCfg ? Number(setsCfg.value) : undefined,
          reps,
          rpe,
          ...(restCfg && restCfg.value !== null ? { rest_s: Number(restCfg.value) } : {}),
          ...(weightCfg && weightCfg.value !== null ? { weight_kg: Number(weightCfg.value) } : {}),
        };
        if (comment.warmup?.length) ex.warmup_sets = comment.warmup;

        // Progression rules live in configs with iteration > 1.
        const ruleFields: [string, any[] | undefined][] = [
          ["weight", entry.weight_configs],
          ["repetitions", entry.repetitions_configs],
          ["sets", entry.set_nr_configs],
          ["rir", entry.rir_configs],
          ["rest", entry.rest_configs],
        ];
        for (const [field, configs] of ruleFields) {
          for (const cfg of configs ?? []) {
            if (Number(cfg.iteration) <= 1) continue;
            progressionRules.push({
              exercise: ex.name,
              field,
              iteration: Number(cfg.iteration),
              operation: cfg.operation ?? "r",
              value: Number(cfg.value),
              ...(cfg.step && cfg.step !== "na" ? { step: cfg.step } : {}),
              ...(cfg.repeat ? { repeat: true } : {}),
              ...(cfg.requirements ? { requirements: cfg.requirements } : {}),
            });
          }
        }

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
      // the wger day name is the label; description carries the focus + scheduling note
      day: String(day.name ?? "").trim() || focus,
      focus,
      ...(note ? { scheduling_note: note } : {}),
      ...(day.is_rest ? { is_rest: true } : {}),
      exercises,
    });
  }

  const draft = {
    athlete: profile.name ?? athlete.slug,
    date,
    methodology: "Michaels",
    ...(progressionRules.length ? { progression: { rules: progressionRules } } : {}),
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

if (import.meta.main) {
  main().catch((err) => {
    console.error(err?.message ?? err);
    process.exit(1);
  });
}
