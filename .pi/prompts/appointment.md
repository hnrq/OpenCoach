---
description: Run a full OpenCoach appointment — intake, analysis, diet + training plans, commit
argument-hint: "[--measures|--plan|--import <pdf>]"
---

Run an OpenCoach appointment. Rules and delegation are in `AGENTS.md`; this is the runbook.

Modes: no argument = full session; `--measures` = only update measurements;
`--plan` = only diet/training from existing data; `--import <pdf>` = import first.

## Stage 0 — Intake

```bash
A=athletes/<slug>          # commands take --athlete <slug>; omit it when only one athlete exists
ls $A/profile.json 2>/dev/null || pnpm opencoach --athlete <slug> setup-profile
# wger account: the athlete's API token must be the active one (~/.config/opencoach/athletes/<slug>.token)
# new athlete: pnpm opencoach --athlete <slug> wger-account <username> --name "First Last"
cat $A/profile.json

ls $A/athlete-notes.md 2>/dev/null || pnpm opencoach --athlete <slug> setup-notes
cat $A/athlete-notes.md

pnpm opencoach checkin   # if today's measurements are not in wger yet
cat analytics/wroc.json 2>/dev/null || echo "wroc.json missing"
```

- Check required fields per `.pi/context/coaching/guides/intake.md`: weight/BF, tape sites,
  skinfolds, energy and sleep (ask these two in conversation — they are not stored in wger).
- Ask once: **"Any current pain, soreness, or injury I should know about? Also, any changes
  to your food preferences or new foods you'd like to include?"** Update
  `profile.json → injuries`; hold the rest as `preferences_delta`.
- Resolve `sport_context` from `sport_goal` using
  `.pi/context/coaching/lookup/sport-goals.md`. Derive `age` from `birth_date`.

## Stage 1 — Confirmation

Show profile, today's measurements and current WROC in a short summary. PDF given →
`pnpm opencoach import-pdf <path>` first.

## Stage 2 — Analysis (inline, no subagent)

```bash
pnpm opencoach analyze-progress
```

Present WROC (kg/week), BF% delta and phase in plain language, plus the recommendation.
One measures file only → **BASELINE**: deltas `null`, phase `baseline`, recommend a
goal-driven baseline cut (or maintenance). **[APPROVAL GATE]** — wait for acknowledgment.

## Stage 3 — Diet + Training (parallel)

Delegate both at once; they are independent:

```
subagent({ tasks: [
  { agent: "dietitian",  task: "<WROC/BF deltas, sport_context, food preferences, gender, age, plan_rationale>" },
  { agent: "programmer", task: "<sport_context training_focus/movement_patterns/injury_areas, training_schedule, gender, age, block_phase>" }
] })
```

- `dietitian` → draft `$A/.drafts/diet-YYYY-MM-DD.json`. Ingredient list in
  `.pi/context/coaching/guides/diet-ingredient-constraints.md` is a hard constraint.
  Output: day-type carb cycle with per-day meal breakdown.
- `programmer` → draft `$A/.drafts/training-YYYY-MM-DD.json`. Output: every session, every
  exercise, warmup + working sets, RPE, coaching note. Full detail is mandatory.

**[APPROVAL GATE — combined]** Present both plans together. If one needs changes, re-run
only that subagent.

## Stage 4 — Commit

Write `$A/appointments/appointment-YYYY-MM-DD.json` from this conversation (field list:
`AGENTS.md` § Appointment artifact), then:

```bash
pnpm opencoach save-session all --date $(date +%F)
pnpm opencoach wger-push --date $(date +%F) --apply
pnpm opencoach wger-push-diet --date $(date +%F) --apply
pnpm opencoach new-session appointment --date $(date +%F)
pnpm opencoach save-session appointment --date $(date +%F)
pnpm opencoach commit-session --date $(date +%F)
git commit -m "session: $(date +%F)"
pnpm opencoach update-profile-from-appointment --date $(date +%F) --apply
```
