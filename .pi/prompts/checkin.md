---
description: Record today's anthropometric measurements (weight, body fat %, tape sites)
argument-hint: "[slug]"
---

Athlete: `$1` — empty means the only directory under `athletes/`.

Run the weekly check-in script to collect and save today's measurements:

```bash
pnpm opencoach --athlete <slug> checkin
```

This writes today's measurements straight to wger (body weight, body fat, 7 tape sites +
optional 7 skinfolds) — no local JSON file. Run it before `/appointment` each week.
