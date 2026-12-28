---
description: Record today's anthropometric measurements (weight, body fat %, tape sites)
---

Run the weekly check-in script to collect and save today's measurements:

```bash
pnpm opencoach checkin
```

This writes today's measurements straight to wger (body weight, body fat, 7 tape sites +
optional 7 skinfolds) — no local JSON file. Run it before `/appointment` each week.
