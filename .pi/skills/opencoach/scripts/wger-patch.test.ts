import { test, expect } from "bun:test";
import { rpeToRir, toRange } from "./coach-wger-patch.ts";

test("toRange parses single values and ranges", () => {
  expect(toRange("12")).toEqual([12, null]);
  expect(toRange("12-15")).toEqual([12, 15]);
  expect(toRange("15-12")).toEqual([12, 15]);
  expect(toRange("")).toEqual([null, null]);
});

test("rpeToRir converts RPE to RiR (10 - RPE) and rejects RPE > 10", () => {
  expect(rpeToRir("7")).toEqual([3, null]);
  expect(rpeToRir("7-8")).toEqual([2, 3]);
  expect(rpeToRir("8-9")).toEqual([1, 2]);
  expect(rpeToRir("12")).toEqual([null, null]);
  expect(rpeToRir("9-11")).toEqual([null, null]);
});
