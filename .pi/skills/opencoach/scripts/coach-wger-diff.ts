import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { athletePaths, rel } from "./athlete.ts";

/**
 * OpenCoach: coach-wger-diff.ts
 * Compares the local training draft against the wger routine (via wger-pull into a temp file)
 * and prints the changes wger-push would apply.
 *
 * Usage: coach-wger-diff [--date YYYY-MM-DD] [--routine <id>]
 */

function help() {
  console.log(`
Usage: opencoach wger-diff [options]

Shows what wger-push would change: local draft vs the wger routine.

Options:
  --date YYYY-MM-DD   local draft date (default: newest training draft)
  --routine <id>      wger routine id (default: the most recent routine)
  --help              Show this help

Example:
  opencoach wger-diff --date 2026-12-27
`);
}

const FIELDS = ["sets", "reps", "rpe", "rest_s", "weight_kg", "note", "type", "warmup_sets"] as const;

function fmt(ex: any): string {
  const bits = [
    ex.sets !== undefined ? `${ex.sets} sets` : null,
    ex.reps !== undefined ? `${ex.reps} reps` : null,
    ex.rpe !== undefined ? `RPE ${ex.rpe}` : null,
    ex.note ? `note: "${String(ex.note).slice(0, 60)}"` : null,
  ].filter(Boolean);
  return bits.join(" · ");
}

function diffKey(a: any, b: any): string {
  const fmtVal = (v: any) => (v === undefined || v === null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ? "same" : `${fmtVal(a)} → ${fmtVal(b)}`;
}

/** Key exercises by (wger_id ?? name) plus occurrence index so duplicates on one day never collide. */
export function keyExercises(list: any[]): Map<string, any> {
  const counts = new Map<string, number>();
  const out = new Map<string, any>();
  for (const e of list) {
    const base = String(e.wger_id ?? e.name);
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    out.set(`${base}#${n}`, e);
  }
  return out;
}

export function fieldChanges(re: any, le: any): string[] {
  const changed: string[] = [];
  for (const f of FIELDS) {
    if (JSON.stringify(le[f] ?? null) !== JSON.stringify(re[f] ?? null)) {
      changed.push(`${f}: ${diffKey(re[f], le[f])}`);
    }
  }
  return changed;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const val = (flag: string) => {
    const i = args.indexOf(flag);
    return i === -1 ? undefined : args[i + 1];
  };

  const athlete = athletePaths();
  let date = val("--date");
  if (!date) {
    const drafts = fs.existsSync(athlete.drafts)
      ? fs.readdirSync(athlete.drafts).filter((f) => /^training-.*\.json$/.test(f)).sort()
      : [];
    if (drafts.length === 0) throw new Error("No training draft in .drafts/ — run wger-pull first.");
    date = drafts[drafts.length - 1].replace(/^training-|\.json$/g, "");
  }
  const localPath = path.join(athlete.drafts, `training-${date}.json`);
  if (!fs.existsSync(localPath)) throw new Error(`No training draft for ${date}: ${localPath}`);
  const local = JSON.parse(fs.readFileSync(localPath, "utf8"));

  // Pull the wger routine into a temp draft (same mapping wger-pull uses) and compare.
  const tmp = path.join(os.tmpdir(), `opencoach-diff-${process.pid}.json`);
  const pullScript = path.join(path.dirname(new URL(import.meta.url).pathname), "coach-wger-pull.ts");
  const pullArgs = ["run", pullScript, "--out", tmp];
  if (val("--routine")) pullArgs.push("--routine", val("--routine")!);
  let remote: any;
  try {
    execFileSync("bun", pullArgs, { stdio: ["ignore", "ignore", "pipe"] });
    remote = JSON.parse(fs.readFileSync(tmp, "utf8"));
  } catch (err: any) {
    const stderr = String(err?.stderr ?? err?.message ?? err).trim();
    throw new Error(stderr || "wger-pull failed");
  } finally {
    fs.rmSync(tmp, { force: true });
  }

  const localSessions: any[] = local.sessions ?? [];
  const remoteSessions: any[] = remote.sessions ?? [];
  const localDays = new Map(localSessions.map((s) => [s.day, s]));
  const remoteDays = new Map(remoteSessions.map((s) => [s.day, s]));

  console.log(`\nwger-diff ${date} — ${rel(localPath)} vs wger routine`);
  let changes = 0;

  for (const name of remoteDays.keys()) {
    if (!localDays.has(name)) {
      console.log(`  - day "${name}" (removed)`);
      changes++;
    }
  }
  for (const name of localDays.keys()) {
    if (!remoteDays.has(name)) {
      console.log(`  + day "${name}" (new)`);
      changes++;
    }
  }

  for (const [name, ls] of localDays) {
    const rs = remoteDays.get(name);
    if (!rs) continue;
    const lines: string[] = [];

    if (String(ls.focus ?? "") !== String(rs.focus ?? ""))
      lines.push(`    focus: ${diffKey(rs.focus, ls.focus)}`);
    if (String(ls.scheduling_note ?? "") !== String(rs.scheduling_note ?? ""))
      lines.push(`    scheduling: ${diffKey(rs.scheduling_note, ls.scheduling_note)}`);

    const lEx = keyExercises(ls.exercises ?? []);
    const rEx = keyExercises(rs.exercises ?? []);
    for (const [id, re] of rEx) {
      if (!lEx.has(id)) {
        lines.push(`    - ${re.name} (${fmt(re)})`);
        changes++;
      }
    }
    for (const [id, le] of lEx) {
      const re = rEx.get(id);
      if (!re) {
        lines.push(`    + ${le.name} (${fmt(le)})`);
        changes++;
        continue;
      }
      const changed = fieldChanges(re, le);
      if (changed.length) {
        lines.push(`    ~ ${le.name}: ${changed.join(" · ")}`);
        changes++;
      }
    }

    if (lines.length) {
      console.log(`  ${name}:`);
      for (const l of lines) console.log(l);
    }
  }

  if (changes === 0) console.log("  no differences — draft matches wger.");
  console.log("");
}

if (import.meta.main) main();
