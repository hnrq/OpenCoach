# OpenCoach

**A personal AI coaching system for fitness and nutrition, built on [Pi](https://pi.dev).**

OpenCoach automates your check-in appointments: it analyzes body composition progress, generates
a sport-specific diet plan, and designs a training session — all from structured JSON data stored
in this repository.

---

## How It Works

Every coaching session follows the **Propose → Approve → Execute** pattern:

```
pnpm opencoach --athlete <slug> setup-profile   # one-time: name, gender, birth date, height, sport goal
pnpm opencoach checkin         # weekly: weight, BF%, 7 tape measurements + 7 skinfolds → wger
    ↓
/appointment
    ↓
1. Intake                → profile.json + today's measurements in wger
2. Analysis              → WROC + BF% deltas from wger       [APPROVAL GATE]
    ↓
3. Nutrition + Training  → dietitian + programmer, parallel [APPROVAL GATE]
    ↓
4. Commit                → push plans to wger + appointment artifact + git commit
```

---

## Methodology

OpenCoach is built around the **"Michaels" methodology**:

- **High Protein** — 2.2g per kg of Lean Body Mass
- **RPE-based Progression** — intensity managed via Rate of Perceived Exertion
- **WROC Tracking** — Weekly Rate of Change drives caloric adjustments

Complementary frameworks layered on top:
- **RP Volume Landmarks** (MEV / MAV / MRV) — weekly set caps per muscle group
- **Block Periodization** — Accumulation → Intensification → Realization mesocycles
- **Nutrient Timing** — peri-workout macro distribution + Energy Availability floor (30 kcal/kg FFM)

---

## Sport-Specific Goals

OpenCoach adapts training and nutrition to your athletic goal. Supported profiles:

| Sport / Goal | Training Focus | Nutrition Strategy |
|---|---|---|
| Soccer | Explosive power + agility | Carb-dominant; match-day loading |
| Muay Thai | Power endurance + core | Moderate carb cycling; weight-class aware |
| Boxing / MMA | Explosive conditioning | Moderate carb; weight-class aware |
| Bodybuilding | Hypertrophy splits | Strict carb cycling around training |
| Powerlifting | Max strength; CNS adaptation | High calorie; strength-phase periodization |
| Basketball | Plyometrics + speed | Carb-focused; recovery nutrition |
| Endurance Running | Aerobic base + VO2max | High carb; low fat on long run days |
| CrossFit | GPP; mixed modal | Balanced macros; performance-first |
| Tennis | Agility + rotational power | Carb cycling; match-day loading |
| Cycling | Aerobic threshold + leg strength | High carb; fat adaptation optional |
| General Fitness | Balanced strength + cardio | Balanced macros |

---

## Agents

| Agent | Role |
|---|---|
| **Head Coach** (`AGENTS.md`) | Runs the appointment, owns validation and commit |
| **Dietitian** (`.pi/agents/dietitian.md`) | Generates diet plans in `/diet` |
| **Programmer** (`.pi/agents/programmer.md`) | Designs training sessions in `/training` |

Analysis is not an agent — it is `pnpm opencoach analyze-progress`, run inline by the Head Coach.

---

## Data Structure

```
/
├── athletes/                     # one directory per athlete
│   └── <slug>/                   #   profile.json, athlete-notes.md,
│                                 #   appointments/, analytics/wroc.json, .drafts/
├── AGENTS.md                     # Head Coach workflow and repo rules
├── .pi/
│   ├── agents/                   # dietitian, programmer subagents
│   ├── prompts/                  # /appointment, /checkin, /setup-profile
│   ├── skills/opencoach/         # the opencoach CLI (router.sh + scripts)
│   ├── context/coaching/         # shared methodology and schemas
│   └── mcp.json                  # ExerciseDB API server
└── packages/schemas/src/         # Zod schemas (source of truth)
```

---

## Setup

### Requirements

- [Pi](https://pi.dev) CLI
- [Bun](https://bun.sh) — runs the `opencoach` CLI scripts
- `RAPIDAPI_KEY` — required for ExerciseDB exercise lookup ([RapidAPI](https://rapidapi.com/hub))
- wger instance (`WGER_URL`, default `https://wger.hnrq.dev`) + API token in `~/.config/opencoach/athletes/<slug>.token` — the store for measurements, nutrition plans and routines

```bash
cp env.example .env   # then set RAPIDAPI_KEY
export RAPIDAPI_KEY=your_key_here
pnpm install
```

The Programmer agent refuses to generate training sessions without this key set.

### First-time setup

```bash
pnpm opencoach --athlete <slug> setup-profile
# with a single athlete under athletes/ the flag is optional for later commands
```

### Weekly check-in (before every appointment)

```bash
pnpm opencoach checkin
```

### Start a coaching session

```bash
pi
> /appointment
```

### Other commands

```bash
pnpm opencoach analyze-progress
pnpm opencoach wger-push --date 2026-04-05 --apply
pnpm opencoach wger-push-diet --date 2026-04-05 --apply
pnpm opencoach import-pdf <path>
```

---

## Architecture rules

- **Propose → Approve → Execute** at every stage gate. Silence is not approval.
- **MVI (Minimal Viable Information)** — each agent loads only the context files it needs.
- **Context priority**: `errors/` > `concepts/` > `guides/` > `lookup/`.
- **Single exercise data source**: ExerciseDB API via MCP (`.pi/mcp.json`).

Full workflow and rules: [`AGENTS.md`](AGENTS.md)
