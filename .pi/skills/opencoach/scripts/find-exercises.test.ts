import { expect, test } from "bun:test";
import { filterExercises } from "./coach-find-exercises.ts";

const sample = {
  "barbell bench press": { id: 1, equipment: ["barbell", "bench"], category: "chest", muscles: ["pectoralis major"] },
  "bench press": { id: 1, equipment: ["barbell", "bench"], category: "chest", muscles: ["pectoralis major"] },
  "cable external rotation": { id: 2, equipment: ["cable machine"], category: "shoulders", muscles: ["infraspinatus"] },
  "goblet squat": { id: 3, equipment: ["dumbbell"], category: "legs", muscles: ["quadriceps"] },
};

test("filterExercises dedupes by id and picks shortest name", () => {
  const rows = filterExercises(sample, { query: "bench" });
  expect(rows.length).toBe(1);
  expect(rows[0].name).toBe("bench press");
});

test("filterExercises filters by equipment, category, and muscle", () => {
  expect(filterExercises(sample, { equipment: ["cable"] }).map((r) => r.id)).toEqual([2]);
  expect(filterExercises(sample, { category: "legs", muscle: "quad" }).map((r) => r.id)).toEqual([3]);
});
