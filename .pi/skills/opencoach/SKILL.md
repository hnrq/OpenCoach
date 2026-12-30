---
name: opencoach
description: The OpenCoach data CLI. Use for any OpenCoach session data work — profile setup, weekly check-in (to wger), plan drafts, Zod validation, wger pushes, WROC analysis, and staging session commits.
---

# OpenCoach Skill

> **Purpose**: Manage anthropometrics, nutrition, and training plans using "Michaels" methodology.

Each athlete has a directory `athletes/<slug>/` (profile, notes, appointments, analytics, drafts).
Commands act on one athlete: `opencoach --athlete <slug> <command>`. With a single directory under
`athletes/` that athlete is the default.

## What I Do

Coordinate the OpenCoach lifecycle:
- **Analyze**: Track metrics (weight, body fat) and calculate Weekly Rate of Change (WROC).
- **Diet**: Generate and adjust nutritional plans based on metabolic data.
- **Training**: Design workout phases (Strength Blocks) and push them to wger.

## Commands

### Session Persistence
- `new-session <type> --date YYYY-MM-DD`: Generate a schema-valid draft for the given date. `diet`/`training` go to `athletes/<slug>/.drafts/`; `appointment` goes to `athletes/<slug>/appointments/`.
- `save-session <type> --date YYYY-MM-DD`: Validate the draft (diet/training) or the appointment artifact.
- `save-session all --date YYYY-MM-DD`: Validate diet draft + training draft + appointment in one command.
- `save-session training ... --allow-missing-exercise-ids`: Skip the wger `wger_id` check (legacy drafts only).
- `commit-session --date YYYY-MM-DD`: Stage appointment + profile + analytics + athlete notes; refuse unrelated changes.
- `update-profile-from-appointment --date YYYY-MM-DD`: Preview/apply preference changes to profile.json.
- `wger-push [--date] [--apply] [--refresh]`: Push `athletes/<slug>/.drafts/training-<date>.json` into wger as a routine day-by-day (empty non-rest sessions skipped; exercises resolve by `wger_id`). Dry run by default; `--apply` writes and removes the draft. Needs `WGER_URL` + `WGER_TOKEN` (or `~/.config/opencoach/athletes/<slug>.token`).
- `wger-push-diet [--date] [--apply]`: Push `athletes/<slug>/.drafts/diet-<date>.json` as one wger nutrition plan per `day_types` entry (goals from `total_targets`, meals from `meal_templates`, ingredients from `wger-ingredients.json`). `--apply` removes the draft.
- `wger-pull [--routine <id>] [--date] [--out]`: Pull a wger routine back into `athletes/<slug>/.drafts/training-<date>.json` — every exercise carries its `wger_id` (inverse of `wger-push`).
- `wger-pull-diet [--date] [--out]`: Pull wger nutrition plans back into `athletes/<slug>/.drafts/diet-<date>.json` (inverse of `wger-push-diet`).
- `wger-pull-measures [--date] [--history] [--out]`: Pull a wger check-in back into `athletes/<slug>/.drafts/measures-<date>.json` (core metrics, tape sites, skinfolds).
- `wger-pull-exercises [--out]`: Refresh the cached wger exercise index (`.pi/context/coaching/lookup/wger-exercises.json`).
- `find-exercises [--query TEXT] [--equipment CSV] [--category TEXT] [--muscle TEXT] [--limit N]`: Search the cached wger exercise index without dumping all 3,400+ rows.
- `wger-patch <add|rm|set> --day <name> --id <id|name> [--sets N] [--reps A-B] [--rpe A-B] [--rest S] [--weight KG] [--note TEXT] [--after <name>] [--routine <id>] [--apply]`: Edit an existing wger routine **in place** (no delete/recreate — routine/day/slot ids survive). `add` inserts a slot, `rm` removes it, `set` updates sets/reps/rpe/rest/weight/note. Dry run by default; `--apply` writes.
- `wger-diff [--date] [--routine <id>]`: Pull the wger routine to a temp draft and print what `wger-push` would change vs the local training draft (added/removed exercises, changed sets/reps/rpe/note).
- `diet-check [--date] [--draft <path>]`: Sum a diet draft's ingredients with wger macros, compare against `total_targets`, and check the Michaels floors (protein ≥ 2.2 g/kg LBM, fat ≥ 0.8 g/kg, EA ≥ 30 kcal/kg FFM from the latest measurement). Non-zero exit on floor violation or missing macros.
- `floors`: Print the athlete's Michaels floors from the latest measurement (`analytics/wroc.json`).
- `wger-account <username> [--name "First Last"] [--no-token]`: Create (or look up) a wger athlete account on the wger host over SSH, print its password once, and write its API token to `~/.config/opencoach/athletes/<slug>.token` so the CLI acts as that athlete (the legacy `~/.config/opencoach/wger.token`, read by the wger MCP, is kept in sync). Env: `WGER_SSH_HOST`, `WGER_SSH_KEY`, `WGER_REMOTE_DIR`.
Valid types for `save-session` and `new-session`: `diet | training | appointment | all`

### Data & Analysis
- `analyze-progress`: WROC + BF deltas from the measurements stored in wger; updates `athletes/<slug>/analytics/wroc.json`.
- `checkin`: Interactive weekly anthropometric check-in — writes measurements to wger.

### Setup
- `setup-profile`: Initialize or update `athletes/<slug>/profile.json` (creates the athlete directory).
- `import-pdf <path>`: Import historical data from a PDF.

## Appointment Workflow (summary)

Subagents own content generation. Head coach owns validation and commit.

```bash
# Subagents (dietitian + programmer):
pnpm opencoach new-session diet --date $(date +%Y-%m-%d)      # generate skeleton
pnpm opencoach new-session training --date $(date +%Y-%m-%d)  # generate skeleton
# → write the full plan JSON into those files

# Head Coach (commitment step):
pnpm opencoach save-session all --date $(date +%Y-%m-%d)      # single validation gate
pnpm opencoach new-session appointment --date $(date +%Y-%m-%d)
# → fill in decisions/preferences_delta/rationale
pnpm opencoach save-session appointment --date $(date +%Y-%m-%d)
pnpm opencoach commit-session --date $(date +%Y-%m-%d)
git commit -m "session: $(date +%Y-%m-%d)"
pnpm opencoach update-profile-from-appointment --date $(date +%Y-%m-%d) --apply
```

## Architecture

```
.pi/skills/opencoach/
├── SKILL.md                                  # This file
├── router.sh                                 # CLI router
└── scripts/
    ├── athlete.ts                            # Active athlete: slug, paths, wger token
    ├── coach-save-session.ts                 # Validate + save (--date, all, appointment)
    ├── coach-new-session.ts                  # Generate schema-valid skeletons
    ├── coach-commit-session.ts               # Stage only allowed session files
    ├── coach-update-profile.ts               # Apply appointment deltas to profile.json
    ├── coach-analyze-progress.ts             # WROC from wger measurements
    ├── wger-client.ts                        # Shared wger REST client (token, api, measurements)
    ├── coach-wger-push.ts                    # Push a training draft to wger as a routine
    ├── coach-wger-push-diet.ts               # Push a diet draft to wger as nutrition plans
    ├── coach-wger-pull.ts                    # Pull a wger routine into a training draft
    ├── coach-wger-pull-diet.ts               # Pull wger nutrition plans into a diet draft
    ├── coach-wger-pull-measures.ts           # Pull wger measurements into a measures JSON
    ├── coach-wger-pull-exercises.ts          # Refresh the cached wger exercise index
    ├── coach-find-exercises.ts               # Filtered search over cached wger exercises
    ├── coach-wger-patch.ts                   # Edit an existing wger routine in place
    ├── coach-wger-diff.ts                    # Diff local training draft vs wger routine
    ├── coach-diet-check.ts                   # Macro totals vs targets + Michaels floors
    ├── coach-floors.ts                       # Print Michaels floors from latest measurement
    ├── coach-wger-account.ts                 # Create a wger athlete account + set active token
    ├── coach-checkin.ts                      # Interactive check-in → wger measurements
    ├── coach-setup-profile.ts                # Profile initialization
    ├── coach-setup-athlete-notes.ts          # Create athlete-notes.md with standard sections
    └── coach-import-pdf.ts                   # PDF import
```

Methodology lives in `.pi/context/coaching/`. The coaching workflow lives in `AGENTS.md`,
not here — this skill is the data CLI only.

## Data Schema
**wger** (`https://wger.hnrq.dev`) is the store for measurements, nutrition plans and routines —
there are no measures/diet/training JSON files in the repo. The repo keeps, per athlete under `athletes/<slug>/`:
- `.drafts/{diet,training}-YYYY-MM-DD.json` — transient plan drafts (gitignored, removed after push)
- `appointments/appointment-YYYY-MM-DD.json` — appointment artifact (decisions + preference deltas)
- `analytics/wroc.json`, `profile.json`, `athlete-notes.md`

Zod schemas live in `packages/schemas/src/index.ts` and validate drafts and the appointment.

## Schema Maintenance

After editing `packages/schemas/src/index.ts`, **always regenerate the schema docs** that agents use as field references:

```bash
cd packages/schemas && npm run gen:schema-docs
```

This updates `.pi/context/coaching/schemas/diet-schema.md` (loaded by dietitian), `training-schema.md` (loaded by programmer), and `appointment-schema.md` (loaded by head coach). Commit the generated files alongside the schema change.
