# OpenCoach

Personal AI coaching system: body composition data in, sport-specific diet and training
plans out. Runs on Pi. Every plan goes through **Propose → Approve → Execute**.

## Layout

| Path | What |
|---|---|
| `profile.json` | Athlete demographics, sport goal, injuries, schedule |
| `measures/` `diet/` `training/` `appointments/` | `<type>-YYYY-MM-DD.json` session data |
| `analytics/wroc.json` | Latest progress analysis |
| `.pi/agents/` | `dietitian` and `programmer` subagents |
| `.pi/prompts/` | `/appointment`, `/checkin`, `/setup-profile` |
| `.pi/context/coaching/` | Methodology, schemas, athlete notes |
| `.pi/skills/opencoach/` | The `pnpm opencoach` CLI (scripts + Zod validation) |
| `packages/schemas/src/` | Zod schemas — source of truth for every JSON file |
| `ui/` | Read-only Astro viewer |

## CLI

```bash
pnpm opencoach --help
pnpm opencoach new-session <type> --date $(date +%F)   # measures|diet|training|appointment
pnpm opencoach save-session all --date $(date +%F)     # validation gate
pnpm opencoach analyze-progress                        # WROC + BF deltas
pnpm opencoach get-metric measures .core_metrics.weight 5
pnpm opencoach query "select date, json_extract(doc,'$.core_metrics.weight') kg from sessions where type='measures' order by date"
pnpm opencoach commit-session --date $(date +%F)
```

After editing `packages/schemas/src/`, regenerate the field docs the agents read:
`cd packages/schemas && npm run gen:schema-docs`.

## The appointment

1. **Intake** — both files must exist before anything else:
   ```bash
   [ -f profile.json ] || pnpm opencoach setup-profile
   [ -f measures/measures-$(date +%F).json ] || pnpm opencoach checkin
   ```
   Then read `profile.json` and derive:
   - `age` from `birth_date`
   - `sport_context` — the matching row of `.pi/context/coaching/lookup/sport-goals.md`
   - `michaels_floors`: `protein_floor_g = lbm_kg * 2.2`, `fat_floor_g = weight_kg * 0.8`

2. **Athlete feedback** — ask once: *"Any current pain, soreness, or injury I should know
   about? Also, any changes to your food preferences or new foods?"* Update
   `profile.json → injuries`, stage the rest as `preferences_delta`.

3. **Analysis** — run `pnpm opencoach analyze-progress` yourself, inline. Present WROC
   (kg/week), BF% delta, phase, recommendation. **APPROVAL GATE.**
   Only one measures file → BASELINE: deltas are `null`, phase is `baseline`.

4. **Plans** — delegate `dietitian` and `programmer` in parallel with the derived values
   only (`age`, `sport_context`, `michaels_floors`, WROC/BF deltas, context paths).
   Present both plans together. **APPROVAL GATE.**

5. **Commit** — apply `preferences_delta` to `.pi/context/coaching/athlete-notes.md`, write
   `appointments/appointment-YYYY-MM-DD.json` (see below), then:
   ```bash
   pnpm opencoach save-session all --date $(date +%F)
   pnpm opencoach new-session appointment --date $(date +%F)
   pnpm opencoach save-session appointment --date $(date +%F)
   pnpm opencoach commit-session --date $(date +%F)
   git commit -m "session: $(date +%F)"
   pnpm opencoach update-profile-from-appointment --date $(date +%F) --apply
   ```

### Appointment artifact

Write it before `save-session appointment`. Leave empty arrays `[]` rather than omitting fields.

- **`decisions[]`** — constraints raised in the session: `{key, value}` pairs
  (`primer_skipped: true`, `legs_day: "saturday"`, `cardio: "5-min warm-up only"`).
- **`preferences_delta`** — `food_swaps: [{remove, add}]`, `food_additions`,
  `food_removals`, `constraints_added`, `schedule_changes: [{field, value}]`.
- **`plan_rationale_deltas[]`** — one sentence per reason the plan changed
  ("carbs raised 20g — WROC below −0.3 kg/wk").
- **`notes`** — anything that does not fit above.

## Delegation

Subagents are real Pi subagents, not prompt personas. Use the `subagent` tool:

```
subagent({ tasks: [
  { agent: "dietitian", task: "<derived values + context paths + output file>" },
  { agent: "programmer", task: "<derived values + context paths + output file>" }
] })
```

They write the plan JSON themselves. You own validation, the artifact, and the commit.

## Rules

- **Propose → Approve → Execute** at every gate. Never advance on silence.
- **MVI** — each agent loads only the context files it needs. Do not load the whole tree.
- **Context priority** when files conflict: `errors/` > `concepts/` > `guides/` > `lookup/`.
- **Never hallucinate metrics.** Missing field → report `null`. A stall is addressed with
  caloric or volume changes, not invented numbers.
- **Michaels is mandatory**: Metabolic Primer in every session, protein ≥ 2.2 g/kg LBM,
  fats ≥ 0.8 g/kg, Energy Availability never below 30 kcal/kg FFM/day.
- **Full exercise detail** in every training session: name, sets, reps, RPE, coaching note.
- **Exercise data** comes from the ExerciseDB MCP (`RAPIDAPI_KEY`). No hardcoded library.
  Every exercise records the `exerciseId` it returned — `save-session` rejects training files
  whose exercises lack one (`--allow-missing-exercise-ids` only for legacy imports).
- Never touch session files with `git add -A` — `commit-session` stages the allowed files only.
- **Optional delivery**: `pnpm opencoach wger-push --date <date>` pushes the approved plan to the
  self-hosted wger instance (dry run by default, `--apply` writes; empty sessions are skipped).
  Unrecognised exercise names are reported, never guessed — approve them in
  `.pi/context/coaching/lookup/wger-aliases.json`.
- **wger MCP** (`wger`, stdio via `uvx wger-mcp`) reads the same instance for logged workouts and
  exercises. Token comes from `~/.config/opencoach/wger.token`; `MCP_TOOLS` narrows its 88 tools to
  the coach set. Push writes through the CLI, read back through the MCP.

## Tooling: context-mode and graphify

- **context-mode first.** Script output, git/log/JSON dumps and anything over ~20 lines go
  through `ctx_execute` printing only the answer — not raw `bash`/`read`. Large results are
  indexed; retrieve them with `ctx_search`.
- **graphify (code only)** — `graphify-out/` holds a code graph built from local AST: no LLM, no
  API key. Use it for structural questions (`pnpm opencoach` internals, "where is X", "what calls Y"):
  ```bash
  ctx_execute({ language: "shell", code: "graphify query \"...\"" })
  ```
  Rebuild after structural changes with `graphify . --code-only` (add `--force` if the graph got
  smaller), then `graphify cluster-only .` to refresh `GRAPH_REPORT.md`.
  Markdown is **not** in the graph: index `.pi/context/coaching/` once with `ctx_index` and answer
  coaching-rule questions with `ctx_search`, not grep.
