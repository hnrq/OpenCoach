<!-- Context: coaching/guides/diet-ingredient-constraints | Priority: high | Version: 1.0 | Updated: 2026-04-03 -->

# Guide: Diet Ingredient Constraints

**Purpose**: Enforce athlete food preferences when generating meal plans. No drift allowed.

---

## Rule

Before writing any meal plan, load `athletes/<slug>/athlete-notes.md` → **Food Preferences** section. The primary list is the backbone of every meal plan; every meal must be buildable from it.

### Suggesting a new ingredient (from wger)

You may propose an ingredient that is **not** on the primary list when it fits a meal better — but it must come from **wger's own ingredient catalogue**, not from memory:

1. Look it up in wger (MCP `wger_search_ingredients` or `GET /api/v2/ingredient/?name__icontains=<q>`).
2. Record in the plan draft and in your report: the **wger ingredient id**, its **exact wger name**, the macros from that row, and **why** it fits that meal.
3. Use the `wger_id` field on the ingredient (or list it in `.pi/context/coaching/lookup/wger-ingredients.json`) — never a guessed id or a made-up macro value.
4. Flag it for **Head Coach approval**. Once approved, add it to the athlete's primary list in `athlete-notes.md`.

A suggested ingredient never replaces a fixed meal, never lowers the Michaels floors (protein ≥ 2.2 g/kg LBM, fats ≥ 0.8 g/kg, EA ≥ 30 kcal/kg FFM/day), and stays nutritionally simpler than what it replaces.

## Hard Constraints

- **Never introduce an ingredient not in the primary list without flagging it** to the Head Coach for approval — and only from wger's ingredient catalogue (see above).
- **Fixed meals are non-negotiable.** The athlete-notes fixed meals section lists meals that appear on every day type unchanged.
- **Protein sources** must come from the primary list first: eggs, chicken breast, whey isolate.
- **Carb sources** must come from the primary list first: tapioca starch, banana, apple, granola.
- **Fat sources** must come from the primary list first: eggs (yolk), cheese.

## Validation Checklist (run before writing diet file)

```
[ ] Every meal in every day type uses only primary ingredients, or a wger-sourced suggestion flagged for approval
[ ] Fixed meals appear on all day types
[ ] No ingredient appears outside the athlete-notes primary list without approval
[ ] Every suggested ingredient carries its wger ingredient id and the macros from that wger row
[ ] Macros are hit using primary ingredients — no secondary ingredient added just to close a macro gap
[ ] Michaels floors held: protein ≥ 2.2 g/kg LBM, fats ≥ 0.8 g/kg bodyweight, EA ≥ 30 kcal/kg FFM/day
```
