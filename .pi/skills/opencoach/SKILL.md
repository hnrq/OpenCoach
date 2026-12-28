---
name: opencoach
description: The OpenCoach data CLI. Use for any OpenCoach session data work — profile setup, weekly check-in (to wger), plan drafts, Zod validation, wger pushes, WROC analysis, and staging session commits.
---

# OpenCoach Skill

> **Purpose**: Manage anthropometrics, nutrition, and training plans using "Michaels" methodology.

## What I Do

Coordinate the OpenCoach lifecycle:
- **Analyze**: Track metrics (weight, body fat) and calculate Weekly Rate of Change (WROC).
- **Diet**: Generate and adjust nutritional plans based on metabolic data.
- **Training**: Design workout phases (Strength Blocks) and push them to wger.

## Commands

### Session Persistence
- `new-session <type> --date YYYY-MM-DD`: Generate a schema-valid draft for the given date. `diet`/`training` go to `.drafts/`; `appointment` goes to `appointments/`.
- `save-session <type> --date YYYY-MM-DD`: Validate the draft (diet/training) or the appointment artifact.
- `save-session all --date YYYY-MM-DD`: Validate diet draft + training draft + appointment in one command.
- `save-session training ... --allow-missing-exercise-ids`: Skip the ExerciseDB `exerciseId` check (legacy drafts only).
- `commit-session --date YYYY-MM-DD`: Stage appointment + profile + analytics + athlete notes; refuse unrelated changes.
- `update-profile-from-appointment --date YYYY-MM-DD`: Preview/apply preference changes to profile.json.
- `wger-push [--date] [--apply] [--candidates] [--refresh]`: Push `.drafts/training-<date>.json` into wger as a routine day-by-day (empty sessions skipped; warmup sets go into the slot comment). Dry run by default; `--apply` writes and removes the draft. Needs `WGER_URL` + `WGER_TOKEN` (or `~/.config/opencoach/wger.token`). Name→wger mappings live in `.pi/context/coaching/lookup/wger-aliases.json`.
- `wger-push-diet [--date] [--apply]`: Push `.drafts/diet-<date>.json` as one wger nutrition plan per `day_types` entry (goals from `total_targets`, meals from `meal_templates`, ingredients from `wger-ingredients.json`). `--apply` removes the draft.
Valid types for `save-session` and `new-session`: `diet | training | appointment | all`

### Data & Analysis
- `analyze-progress`: WROC + BF deltas from the measurements stored in wger; updates `analytics/wroc.json`.
- `checkin`: Interactive weekly anthropometric check-in — writes measurements to wger.

### Setup
- `setup-profile`: Initialize or update profile.json.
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
    ├── coach-save-session.ts                 # Validate + save (--date, all, appointment)
    ├── coach-new-session.ts                  # Generate schema-valid skeletons
    ├── coach-commit-session.ts               # Stage only allowed session files
    ├── coach-update-profile.ts               # Apply appointment deltas to profile.json
    ├── coach-analyze-progress.ts             # WROC from wger measurements
    ├── wger-client.ts                        # Shared wger REST client (token, api, measurements)
    ├── coach-wger-push.ts                    # Push a training draft to wger as a routine
    ├── coach-wger-push-diet.ts               # Push a diet draft to wger as nutrition plans
    ├── coach-checkin.ts                      # Interactive check-in → wger measurements
    ├── coach-setup-profile.ts                # Profile initialization
    ├── coach-setup-athlete-notes.ts          # Create athlete-notes.md with standard sections
    ├── coach-fetch-exercisedb-vocabulary.ts  # Refresh the ExerciseDB vocabulary cache
    └── coach-import-pdf.ts                   # PDF import
```

Methodology lives in `.pi/context/coaching/`. The coaching workflow lives in `AGENTS.md`,
not here — this skill is the data CLI only.

## Data Schema
**wger** (`https://wger.hnrq.dev`) is the store for measurements, nutrition plans and routines —
there are no measures/diet/training JSON files in the repo. The repo keeps:
- `.drafts/{diet,training}-YYYY-MM-DD.json` — transient plan drafts (gitignored, removed after push)
- `appointments/appointment-YYYY-MM-DD.json` — appointment artifact (decisions + preference deltas)
- `analytics/wroc.json`, `profile.json`, `.pi/context/coaching/athlete-notes.md`

Zod schemas live in `packages/schemas/src/index.ts` and validate drafts and the appointment.

## Schema Maintenance

After editing `packages/schemas/src/index.ts`, **always regenerate the schema docs** that agents use as field references:

```bash
cd packages/schemas && npm run gen:schema-docs
```

This updates `.pi/context/coaching/schemas/diet-schema.md` (loaded by dietitian), `training-schema.md` (loaded by programmer), and `appointment-schema.md` (loaded by head coach). Commit the generated files alongside the schema change.
