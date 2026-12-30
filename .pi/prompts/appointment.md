---
description: Run a full OpenCoach appointment — intake, analysis, diet + training plans, commit
argument-hint: "[<slug>] [--measures|--plan|--import <pdf>]"
---

Appointment arguments: `$@` — the first bare word is the athlete slug; empty means the only
directory under `athletes/`. If the arguments are missing, ask which athlete before anything else.
Replace every `<slug>` in the commands below with that slug.

Run an OpenCoach appointment. Rules and delegation are in `AGENTS.md`; this is the runbook.

Modes: the slug selects the athlete; an optional `--measures`, `--plan` or `--import <pdf>`
selects the mode (no mode flag = full session: intake, analysis, plans, commit).
Every command below takes `--athlete <slug>` — drop it only when `athletes/` holds one athlete.

## Stage 0 — Intake

```bash
A=athletes/<slug>

# New athlete: setup-profile is an interactive form, so it cannot be driven from here.
# Collect name, gender, birth_date, height_cm, sport_goal, target_weight_kg and
# training_schedule (sessions_per_week; sport_days, sport_timing, gym_days,
# gym_timing_on_sport_days, rest_days — weekday lists only when the athlete names days,
# otherwise leave them []) in conversation, then write $A/profile.json directly — same shape
# coach-setup-profile.ts writes.
ls $A/profile.json 2>/dev/null || echo "NEW ATHLETE — collect the fields above and write $A/profile.json"
cat $A/profile.json 2>/dev/null

ls $A/athlete-notes.md 2>/dev/null || pnpm opencoach --athlete <slug> setup-notes
cat $A/athlete-notes.md

# wger account: the athlete's API token must be the active one
# (~/.config/opencoach/athletes/<slug>.token). Ask for the wger username if it is missing;
# wger-account creates the account, or rewrites the token of an existing one.
ls ~/.config/opencoach/athletes/<slug>.token 2>/dev/null || pnpm opencoach --athlete <slug> wger-account <username> --name "First Last"

pnpm opencoach --athlete <slug> checkin   # if today's measurements are not in wger yet
cat $A/analytics/wroc.json 2>/dev/null || echo "wroc.json missing"
```

- Check required fields per `.pi/context/coaching/guides/intake.md`: weight/BF, tape sites,
  skinfolds, energy and sleep (ask these two in conversation — they are not stored in wger).
- Ask once: **"Any current pain, soreness, or injury I should know about? Also, any changes
  to your food preferences or new foods you'd like to include?"** Update
  `$A/profile.json → injuries`; hold the rest as `preferences_delta`.
- Resolve `sport_context` from `sport_goal` using
  `.pi/context/coaching/lookup/sport-goals.md`. Derive `age` from `birth_date`.

## Stage 1 — Confirmation

Show profile, today's measurements and current WROC in a short summary. PDF given →
`pnpm opencoach import-pdf <path>` first.

## Stage 2 — Analysis (inline, no subagent)

```bash
pnpm opencoach --athlete <slug> analyze-progress
pnpm opencoach --athlete <slug> floors
```

Present WROC (kg/week), BF% delta and phase in plain language, plus the recommendation.
One measures file only → **BASELINE**: deltas `null`, phase `baseline`, recommend a
goal-driven baseline cut (or maintenance). **[APPROVAL GATE]** — wait for acknowledgment.

## Stage 3 — Diet + Training (parallel)

Delegate both at once; they are independent:

```
subagent({ tasks: [
  { agent: "dietitian",  task: "<slug, WROC/BF deltas, floors output, sport_context, age, gender, plan_rationale, flagged error docs if any>" },
  { agent: "programmer", task: "<slug, sport_context training_focus/movement_patterns/injury_areas, training_schedule, age, gender, block_phase, flagged error docs if any>" }
] })
```

- `dietitian` → draft `$A/.drafts/diet-YYYY-MM-DD.json`. Ingredient list in
  `athlete-notes.md` (rules in `.pi/context/coaching/guides/diet-ingredient-constraints.md`) is a hard constraint.
  Output: day-type carb cycle with per-day meal breakdown, verified by `diet-check`.
- `programmer` → draft `$A/.drafts/training-YYYY-MM-DD.json`. Output: every session, every
  exercise (`wger_id` via `find-exercises`), warmup + working sets, RPE, coaching note (≤200 chars).

Before presenting plans, verify mechanically:
```bash
pnpm opencoach --athlete <slug> diet-check --date $(date +%F)
pnpm opencoach --athlete <slug> wger-diff --date $(date +%F)
```

**[APPROVAL GATE — combined]** Present both plans together. If one needs changes, re-run
only that subagent. (For small tweaks to an existing live routine, prefer `wger-patch` over a full push.)

## Stage 4 — Commit

Write `$A/appointments/appointment-YYYY-MM-DD.json` from this conversation (field list:
`AGENTS.md` § Appointment artifact), then:

```bash
pnpm opencoach --athlete <slug> save-session all --date $(date +%F)
pnpm opencoach --athlete <slug> wger-push --date $(date +%F) --apply
pnpm opencoach --athlete <slug> wger-push-diet --date $(date +%F) --apply
pnpm opencoach --athlete <slug> commit-session --date $(date +%F)
git commit -m "session: $(date +%F) - <slug>"
pnpm opencoach --athlete <slug> update-profile-from-appointment --date $(date +%F) --apply
```
