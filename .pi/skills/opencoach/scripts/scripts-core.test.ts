import { expect, test } from "bun:test";
import { localDate, michaelsFloors, norm, rpeToRir } from "./wger-client.ts";
import { baseConfig, parseComment } from "./coach-wger-pull.ts";
import { fieldChanges, keyExercises } from "./coach-wger-diff.ts";
import { targetDeviates } from "./coach-diet-check.ts";
import { bodyLabel, inferPhase, selectTargetWroc } from "./coach-analyze-progress.ts";
import { applyDelta } from "./coach-update-profile.ts";

test("localDate returns YYYY-MM-DD in local timezone", () => {
  const d = new Date(2026, 11, 30, 23, 30, 0); // Dec 30 23:30 local (Dec 31 UTC in UTC-3)
  expect(localDate(d)).toBe("2026-12-30");
});

test("norm lowercases, strips punctuation, and collapses spaces", () => {
  expect(norm("  Bench Press (Barbell)! ")).toBe("bench press barbell");
});

test("michaelsFloors matches methodology formulas", () => {
  const fl = michaelsFloors(80, 68);
  expect(fl.protein).toBeCloseTo(149.6, 5);
  expect(fl.fat).toBeCloseTo(64.0, 5);
  expect(fl.eaKcal).toBe(2040);
});

test("baseConfig selects iteration 1 even when API returns later iterations first", () => {
  const rows = [
    { iteration: 2, value: 80 },
    { iteration: 1, value: 70 },
  ];
  expect(baseConfig(rows)?.value).toBe(70);
  expect(baseConfig([{ iteration: 2, value: 80 }])).toBeNull();
});

test("parseComment extracts warmup sets, reps, RPE, and note", () => {
  const parsed = parseComment("Squat · W: 10×50% / 5×70% · reps 6-8 · RPE 8 · brace hard");
  expect(parsed.warmup).toEqual([
    { reps: 10, load: "50%" },
    { reps: 5, load: "70%" },
  ]);
  expect(parsed.reps).toBe("6-8");
  expect(parsed.rpe).toBe("8");
  expect(parsed.note).toBe("brace hard");
});

test("wger-diff keys duplicate exercises separately and detects warmup changes", () => {
  const keyed = keyExercises([
    { wger_id: 10, name: "Row" },
    { wger_id: 10, name: "Row" },
  ]);
  expect([...keyed.keys()]).toEqual(["10#0", "10#1"]);

  const changes = fieldChanges(
    { warmup_sets: [{ reps: 10, load: "50%" }] },
    { warmup_sets: [{ reps: 8, load: "60%" }] },
  );
  expect(changes.length).toBe(1);
  expect(changes[0]).toContain("warmup_sets");
});

test("targetDeviates catches missing target calories instead of returning false on NaN", () => {
  expect(targetDeviates({ kcal: 1800, p: 150, c: 200, f: 50 }, {})).toBe(true);
  expect(targetDeviates({ kcal: 2000, p: 150, c: 200, f: 65 }, { calories: 2000, protein_g: 150, carbs_g: 200, fats_g: 65 })).toBe(false);
});

test("inferPhase and selectTargetWroc handle window gate and bulk/cut/maintain", () => {
  expect(inferPhase(-0.5, 7)).toBe("window too short");
  expect(inferPhase(-0.5, 14)).toBe("cut");
  expect(inferPhase(0.25, 14)).toBe("bulk");
  expect(selectTargetWroc({ min: 80, max: 82 }, 70)).toEqual({ min: 0.1, max: 0.4 });
  expect(selectTargetWroc({ min: 65, max: 66 }, 70)).toEqual({ min: -0.7, max: -0.3 });
  expect(selectTargetWroc({ min: 70, max: 70 }, 70)).toEqual({ min: -0.2, max: 0.2 });
});

test("applyDelta rejects unknown training_schedule fields", () => {
  expect(() =>
    applyDelta({ training_schedule: {} }, { schedule_changes: [{ field: "rest_day", value: ["sunday"] }] }),
  ).toThrow(/Invalid training_schedule field/);
  const updated = applyDelta({ training_schedule: {} }, { schedule_changes: [{ field: "rest_days", value: ["sunday"] }] });
  expect(updated.training_schedule.rest_days).toEqual(["sunday"]);
});

test("bodyLabel reports missing body fat as null instead of inventing a value", () => {
  const noBf = { date: "2026-12-30", weight_kg: 145, body_fat_pct: null, lbm_kg: null, fat_mass_kg: null };
  expect(bodyLabel(noBf)).toBe("BF null / LBM null");
  const withBf = { date: "2027-01-13", weight_kg: 143, body_fat_pct: 38.5, lbm_kg: 87.95, fat_mass_kg: 55.05 };
  expect(bodyLabel(withBf)).toBe("38.5% BF / LBM 87.95kg");
});

test("rpeToRir drops RIR values wger refuses (above 4.5, below 0)", () => {
  expect(rpeToRir("6-7")).toEqual([3, 4]);
  expect(rpeToRir(8)).toEqual([2, null]);
  expect(rpeToRir(3)).toEqual([null, null]); // warmup: RIR 7 is not a valid wger option
  expect(rpeToRir("4-5")).toEqual([null, null]); // RIR 5-6 is above wger's 4.5 cap
  expect(rpeToRir("5.5-6")).toEqual([4, 4.5]);
});
