# OpenCoach

Personal AI coaching system: body composition data in, sport-specific diet and training
plans out. Runs on Pi. Every plan goes through **Propose → Approve → Execute**.

## Layout

| Path | What |
|---|---|
| `athletes/<slug>/` | One directory per athlete — the rows below live inside it |
| `athletes/<slug>/profile.json` | Athlete demographics, sport goal, injuries, schedule |
| `athletes/<slug>/athlete-notes.md` | Equipment, food preferences, dated observations |
| `athletes/<slug>/appointments/` | `appointment-YYYY-MM-DD.json` — the decision audit trail |
| `athletes/<slug>/.drafts/` | Transient diet/training plan drafts (gitignored; pushed to wger, then removed) |
| `athletes/<slug>/analytics/wroc.json` | Latest progress analysis (computed from wger measurements) |
| `.pi/agents/` | `dietitian` and `programmer` subagents |
| `.pi/prompts/` | `/appointment`, `/checkin`, `/setup-profile` |
| `.pi/context/coaching/` | Shared methodology, schemas and lookups (same for every athlete) |
| `.pi/skills/opencoach/` | The `pnpm opencoach` CLI (scripts + Zod validation) |
| `packages/schemas/src/` | Zod schemas — draft + appointment file validation |
| wger (`https://wger.hnrq.dev`) | **System of record** for measurements, nutrition plans, routines |

## CLI

One athlete at a time: `pnpm opencoach --athlete <slug> <command>`. With a single
directory under `athletes/` that athlete is the default, so the flag is only needed
once a second athlete exists. Methodology under `.pi/context/coaching/` is shared;
every athlete's data, drafts, appointments and wger token are not.

```bash
pnpm opencoach --help
pnpm opencoach checkin                                 # measurements → wger
pnpm opencoach analyze-progress                        # WROC + BF deltas from wger measurements
pnpm opencoach floors                                  # Michaels protein/fat/EA floors from latest measurement
pnpm opencoach find-exercises --query <q>              # narrow search over cached wger exercise index
pnpm opencoach new-session <type> --date $(date +%F)   # diet|training|appointment (drafts in .drafts/)
pnpm opencoach diet-check --date $(date +%F)           # verify diet macros + Michaels floors vs wger
pnpm opencoach wger-diff --date $(date +%F)            # diff training draft vs live wger routine
pnpm opencoach save-session all --date $(date +%F)     # validation gate on drafts + appointment
pnpm opencoach wger-push --date $(date +%F) --apply    # training draft → wger routine
pnpm opencoach wger-push-diet --date $(date +%F) --apply  # diet draft → wger nutrition plans
pnpm opencoach wger-patch <add|rm|set> ... --apply     # edit existing wger routine in place
pnpm opencoach commit-session --date $(date +%F)
```

After editing `packages/schemas/src/`, regenerate the field docs the agents read:
`cd packages/schemas && npm run gen:schema-docs`.

## The appointment

1. **Intake** — profile must exist and today's measurements must be in wger:
   ```bash
   A=athletes/<slug>   # omit --athlete below when only one athlete exists
   # New athlete: no $A/profile.json yet. setup-profile is an interactive form the coach
   # cannot drive, so collect the fields in conversation (gender, birth_date,
   # height_cm, sport_goal, target_weight_kg, training_schedule) and write $A/profile.json
   # directly in the shape coach-setup-profile.ts writes. profile.json is gitignored —
   # it carries health data and no personal name (the athlete is their wger username).
   cat $A/profile.json
   pnpm opencoach --athlete <slug> setup-notes   # if $A/athlete-notes.md is missing
   # measurements live in wger — if analyze-progress below shows a Latest date before today, run:
   pnpm opencoach --athlete <slug> checkin
   ```
   Then read `$A/profile.json` and derive:
   - `age` from `birth_date`
   - `sport_context` — the matching row of `.pi/context/coaching/lookup/sport-goals.md`
   - `michaels_floors`: run `pnpm opencoach --athlete <slug> floors` (`protein ≥ 2.2 g/kg LBM`, `fat ≥ 0.8 g/kg`, `EA ≥ 30 kcal/kg FFM`)
   - **wger account** — the athlete needs a wger account and its API token in
     `~/.config/opencoach/athletes/<slug>.token` (the legacy `~/.config/opencoach/wger.token`
     is what the wger MCP reads, so `wger-account` keeps both in sync); every `wger-push*` acts
     as that token's owner — a wrong/absent token writes into the wrong athlete's account.
     New athlete: `pnpm opencoach --athlete <slug> wger-account <username> --name "First Last"`
     (prints the password once and switches the token). The name stays in wger (`--name` sets
     Django's first/last name) — the username is the only identity kept locally,
     `wger-account` may use a different slug (e.g. `henrique` → `hnrq`). Existing: pass `--no-token` to just verify.

2. **Athlete feedback** — ask once: *"Any current pain, soreness, or injury I should know
   about? Also, any changes to your food preferences or new foods?"* Update
   `profile.json → injuries`, stage the rest as `preferences_delta`.
3. **Analysis** — run `pnpm opencoach analyze-progress` yourself, inline (it reads the
   measurements from wger). Present WROC (kg/week), BF% delta, phase, recommendation.
   **APPROVAL GATE.** Only one measurement → BASELINE: deltas are `null`, phase is `baseline`.

4. **Plans** — delegate `dietitian` and `programmer` in parallel with the derived values
   only (`age`, `sport_context`, `michaels_floors`, WROC/BF deltas, context paths). They
   write **drafts** into `athletes/<slug>/.drafts/`. Present both plans together. **APPROVAL GATE.**

5. **Commit** — apply `preferences_delta` to `athletes/<slug>/athlete-notes.md`, write
   `athletes/<slug>/appointments/appointment-YYYY-MM-DD.json` (see below), then:
   ```bash
   O="pnpm opencoach --athlete <slug>"   # drop the flag with a single athlete
   $O save-session all --date $(date +%F)
   $O wger-push --date $(date +%F) --apply        # training draft → wger (draft removed)
   $O wger-push-diet --date $(date +%F) --apply   # diet draft → wger (draft removed)
   $O commit-session --date $(date +%F)
   git commit -m "session: $(date +%F) - <slug>"
   $O update-profile-from-appointment --date $(date +%F) --apply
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
- **Michaels is mandatory**: protein ≥ 2.2 g/kg LBM, fats ≥ 0.8 g/kg, Energy Availability
  never below 30 kcal/kg FFM/day.
- **Full exercise detail** in every training session: name, sets, reps, RPE, coaching note.
- **Exercise data** comes from wger's own catalogue (`/api/v2/exerciseinfo/`, cached in
  `.pi/context/coaching/lookup/wger-exercises.json`). No hardcoded library. Every exercise
  records the `wger_id` it came from — `save-session` rejects training files whose exercises
  lack a `wger_id` (`--allow-missing-exercise-ids` only for legacy imports).
- Never touch session files with `git add -A` — `commit-session` stages the allowed files only.
- **wger is the store**: measurements, nutrition plans and routines live in wger
  (`https://wger.hnrq.dev`), not in JSON files. The repo keeps only
  `athletes/<slug>/{appointments, athlete-notes.md, analytics/wroc.json}`. `profile.json` stays
  local (gitignored: it holds health data) and carries no personal name — the athlete is their
  wger username.
- **Delivery**: `wger-push --date <date> --apply` (training) and `wger-push-diet --date <date>
  --apply` read the draft from `athletes/<slug>/.drafts/`, abort before deleting live data if any
  exercise/food is unmapped or has an unknown `wger_id`, push, and delete the draft. Both are dry
  runs by default. Use `wger-diff` before replacing a routine and `wger-patch` for small in-place edits.
- **wger MCP** (`wger`, stdio via `uvx wger-mcp`) reads the same instance. Token comes from the
  single global `~/.config/opencoach/wger.token` — when >1 athlete exists, subagents must read
  previous plans via `pnpm opencoach --athlete <slug> wger-pull*` so tokens never cross. The `coach`
  account is a superuser on the wger host for Django-admin work only.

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
