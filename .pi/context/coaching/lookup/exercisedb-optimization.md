<!-- Context: coaching/exercisedb-optimization | Priority: high | Version: 2.0 | Updated: 2026-12-27 -->

# ExerciseDB Query Strategy (Optimized)

**Purpose**: token-efficient exercise retrieval through the `exercisedb` MCP server. Verified against the live API on 2026-12-27.

---

## Tools (exact names)

| Tool | Use |
|---|---|
| `mcp__exercisedb__Get_Exercises` | **The only tool needed for selection.** Filter + batch + paginate. |
| `mcp__exercisedb__Get_Exercise_By_Id` | Only when the athlete needs media/form cues (`videoUrl`, `instructions`, `exerciseTips`). |

If they are not in your tool list, run `tool_search` once for `exercisedb`. If `tool_search` finds nothing, the server is misconfigured — **stop and report**, do not substitute your own exercise library.

Never use `Get_Exercises_By_Search` (fuzzy, one exercise per query) or the `Get_All_*` vocabulary tools (the cache below replaces them).

## Step 1: Vocabulary (cached, never fetched by you)

```bash
pnpm opencoach fetch-vocabulary   # 30-day TTL, no-op when fresh
```

Load `.pi/context/coaching/lookup/exercisedb-vocabulary.json` (≈2 KB) instead of calling `Get_All_*`.

**Vocabulary is UPPERCASE and multi-word**: `CHEST`, `THIGHS`, `QUADRICEPS`, `BARBELL`, `BODY WEIGHT`, `PECTORALIS MAJOR STERNAL HEAD`. Never invent values — an unknown value silently returns `total: 0`.

## Step 2: Map sport context → filters

- `sport_context.movement_patterns` ("lateral cuts, sprinting") → `bodyParts` / `targetMuscles`
- athlete's available equipment (`athlete-notes.md`) → `equipments`
- `sport_context.injury_areas` → exclusions (filter the returned batch yourself)

## Step 3: One batched call

```js
mcp__exercisedb__Get_Exercises({
  bodyParts: "CHEST,BACK,SHOULDERS",      // comma = OR logic (verified)
  targetMuscles: "PECTORALIS MAJOR STERNAL HEAD",
  equipments: "BARBELL,DUMBBELL,CABLE",
  limit: 50,
})
```

- Comma-separated values are **OR**, not AND. Combine `bodyParts` + `equipments` to narrow.
- Always set `limit: 50`; add `after: <meta.nextCursor>` to page (verified).
- One call per session is the goal: fetch wide, select narrow.

## Step 4: Select and record

Pick 6–8 exercises from the returned batch using block phase, primer needs and injury constraints. For **every** exercise you keep, copy into the training file:

- `name` — `name` exactly as returned
- `exerciseId` — `exerciseId` exactly as returned (**required**; `save-session` rejects exercises without it)
- `bodyPart` / `equipment` / `target` — first element of `bodyParts` / `equipments` / `targetMuscles`

## Response shape (do not assume singular fields)

```json
{ "success": true, "meta": { "total": 22, "hasNextPage": true, "nextCursor": "exr_..." },
  "data": [{ "exerciseId": "exr_41n2hxnFMotsXTj3", "name": "Bench Press",
             "bodyParts": ["CHEST"], "equipments": ["BARBELL"], "targetMuscles": ["PECTORALIS MAJOR STERNAL HEAD"],
             "secondaryMuscles": ["TRICEPS BRACHII"], "exerciseType": "STRENGTH", "imageUrl": "...", "keywords": [] }] }
```

## No silent fallback

`total: 0`, a 429, or an MCP error means: **report it and stop**. Writing exercises from memory produces a plan that cannot be traced to the API and violates the "no hardcoded library" rule. If the API is genuinely unreachable, say so in your report with the exact error — the Head Coach decides whether to proceed.

## Rate limits

429s happen. Do not sleep and retry in the same session; a wide first call with `limit: 50` is the mitigation.
