import * as fs from "fs";
import * as path from "path";
import { spawnSync } from "node:child_process";

/**
 * OpenCoach: coach-query.ts
 * Ad-hoc SQL over the session files (DuckDB), so the agent asks the data
 * instead of re-reading whole JSON files with jq.
 *
 * Usage: coach-query "<sql>"
 *   Table: sessions(type, date, doc)  -- doc is the file content as JSON
 *
 * Requires the DuckDB CLI: https://duckdb.org/docs/installation (or set DUCKDB_BIN).
 *
 * Examples:
 *   coach-query "select date, json_extract(doc,'$.core_metrics.weight') kg from sessions where type='measures' order by date"
 *   coach-query "select type, count(*) n from sessions group by type"
 *
 * Files are read in place; DuckDB opens them read-only, nothing on disk is written.
 */

const SOURCES: { type: string; dir: string; prefix: string }[] = [
  { type: "measures", dir: "measures", prefix: "measures-" },
  { type: "diet", dir: "diet", prefix: "diet-" },
  { type: "training", dir: "training", prefix: "training-" },
  { type: "appointment", dir: "appointments", prefix: "appointment-" },
];

const sql = process.argv.slice(2).join(" ").trim();

if (!sql || sql === "--help" || sql === "-h") {
  console.log(`
Usage: opencoach query "<sql>"

One table, built from every session file:

  sessions(type, date, doc)      type: measures | diet | training | appointment
                                 doc:  the file as JSON (query it with json_extract)

Examples:
  opencoach query "select date, json_extract(doc,'\\$.core_metrics.weight') kg from sessions where type='measures' order by date"
  opencoach query "select type, count(*) n from sessions group by type"
  opencoach query "select date, json_extract(doc,'\\$.sessions[0].focus') from sessions where type='training' order by date desc limit 3"

DuckDB runs the SQL; any DuckDB function is available (json_extract_string, unnest, ...).
Install the CLI from https://duckdb.org/docs/installation or set DUCKDB_BIN.
`);
  process.exit(0);
}

function findDuckdb(): string {
  const candidates = [process.env.DUCKDB_BIN, "duckdb", path.join(process.env.HOME ?? "", ".local", "bin", "duckdb")];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const probe = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (probe.status === 0) return candidate;
  }
  console.error("DuckDB CLI not found. Install it from https://duckdb.org/docs/installation");
  console.error("or point DUCKDB_BIN at the binary.  Example: export DUCKDB_BIN=~/.local/bin/duckdb");
  process.exit(1);
}

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

const unions = SOURCES.filter(({ dir }) => fs.existsSync(path.join(process.cwd(), dir))).map(
  ({ type, dir, prefix }) =>
    `select ${quote(type)} as type, regexp_extract(filename, '(\\d{4}-\\d{2}-\\d{2})', 1) as date, content::JSON as doc from read_text(${quote(`${dir}/${prefix}*.json`)})`,
);

if (unions.length === 0) {
  console.error("No session directories found. Run  pnpm opencoach new-session <type> --date <YYYY-MM-DD>  first.");
  process.exit(1);
}

const script = `create or replace temp view sessions as ${unions.join(" union all ")};\n${sql}`;
const result = spawnSync(findDuckdb(), ["-json", "-c", script], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

if (result.status !== 0) {
  console.error(result.stderr.trim() || `DuckDB exited with ${result.status}`);
  process.exit(result.status ?? 1);
}

const output = (result.stdout ?? "").trim();
if (!output) {
  console.error("0 rows");
  process.exit(0);
}

console.log(output);
try {
  const rows = JSON.parse(output);
  if (Array.isArray(rows)) console.error(`${rows.length} row${rows.length === 1 ? "" : "s"}`);
} catch {
  // Non-JSON output (e.g. an EXPLAIN plan) is passed through untouched.
}
