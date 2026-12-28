---
description: Set up or update your coaching profile (name, gender, birth date, height, sport goal)
argument-hint: "[slug]"
---

Athlete: `$1` — empty means the only directory under `athletes/`.

Run the profile setup script to create or update `athletes/<slug>/profile.json`:

```bash
pnpm opencoach --athlete <slug> setup-profile
```

This writes `athletes/<slug>/profile.json` and creates the athlete directory. Existing values are shown as defaults — press Enter to keep them.
Only needs to run once, or when your goal or demographics change.
