import { expect, test } from "bun:test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { spawnSync } from "child_process";
import { parsePorcelainStatus } from "./coach-commit-session.ts";

const SCRIPTS_DIR = path.dirname(new URL(import.meta.url).pathname);
const ROUTER = path.resolve(SCRIPTS_DIR, "..", "router.sh");

function makeWorkspace(drafts: Record<string, unknown>, exercises?: Record<string, unknown>) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opencoach-push-"));
  const draftsDir = path.join(tmp, "athletes", "ana", ".drafts");
  fs.mkdirSync(draftsDir, { recursive: true });
  for (const [name, data] of Object.entries(drafts)) {
    fs.writeFileSync(path.join(draftsDir, name), JSON.stringify(data, null, 2));
  }
  if (exercises) {
    const lookupDir = path.join(tmp, ".pi", "context", "coaching", "lookup");
    fs.mkdirSync(lookupDir, { recursive: true });
    fs.writeFileSync(path.join(lookupDir, "wger-exercises.json"), JSON.stringify(exercises));
  }
  return { tmp, draftsDir };
}

async function runScript(script: string, args: string[], cwd: string, env: Record<string, string | undefined>) {
  const proc = Bun.spawn(["bun", "run", path.join(SCRIPTS_DIR, script), ...args], {
    cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [status, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { status, stdout, stderr };
}

test("router.sh --athlete without value exits 1 instead of looping", () => {
  const res = spawnSync(ROUTER, ["--athlete"], { encoding: "utf8", timeout: 3000 });
  expect(res.status).toBe(1);
  expect(res.stderr).toContain("--athlete requires a slug");
});

test("parsePorcelainStatus uses destination path for renamed files", () => {
  const status = parsePorcelainStatus("R  old/path.ts -> new/path.ts\n");
  expect(status.staged).toEqual(["new/path.ts"]);
});

test("wger-push-diet aborts on unmapped food and creates before deleting on valid push", async () => {
  const calls: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      calls.push(`${req.method} ${url.pathname}`);
      if (req.method === "GET" && url.pathname.endsWith("/nutritionplan/")) {
        return Response.json({ results: [{ id: 10, description: "Gym Day" }], next: null });
      }
      if (req.method === "POST") return Response.json({ id: 99 });
      return new Response(null, { status: 204 });
    },
  });
  const baseEnv = {
    ...process.env,
    WGER_URL: server.url.origin,
    WGER_TOKEN: "test-token",
    OPENCOACH_ATHLETE: "ana",
  };

  try {
    const bad = makeWorkspace({
      "diet-2026-12-30.json": {
        day_types: {
          gym: {
            label: "Gym Day",
            total_targets: { calories: 2000, protein_g: 150, carbs_g: 200, fats_g: 65 },
            meal_templates: [{ title: "Lunch", ingredients: [{ food: "mystery-food-xyz", grams: 100 }] }],
          },
        },
      },
    });
    const badRes = await runScript("coach-wger-push-diet.ts", ["--date", "2026-12-30", "--apply"], bad.tmp, baseEnv);
    expect(badRes.status).toBe(1);
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(bad.draftsDir, "diet-2026-12-30.json"))).toBe(true);

    const good = makeWorkspace({
      "diet-2026-12-30.json": {
        day_types: {
          gym: {
            label: "Gym Day",
            total_targets: { calories: 2000, protein_g: 150, carbs_g: 200, fats_g: 65 },
            meal_templates: [{ title: "Lunch", ingredients: [{ food: "chicken breast", grams: 200, wger_id: 2196 }] }],
          },
        },
      },
    });
    const goodRes = await runScript("coach-wger-push-diet.ts", ["--date", "2026-12-30", "--apply"], good.tmp, baseEnv);
    expect(goodRes.status).toBe(0);
    const postIdx = calls.findIndex((c) => c === "POST /api/v2/nutritionplan/");
    const delIdx = calls.findIndex((c) => c === "DELETE /api/v2/nutritionplan/10/");
    expect(postIdx).toBeGreaterThan(-1);
    expect(delIdx).toBeGreaterThan(postIdx);
    expect(fs.existsSync(path.join(good.draftsDir, "diet-2026-12-30.json"))).toBe(false);
  } finally {
    server.stop(true);
  }
});

test("wger-push aborts on unknown wger_id and creates before deleting on valid push", async () => {
  const calls: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      calls.push(`${req.method} ${url.pathname}`);
      if (req.method === "GET" && url.pathname.endsWith("/routine/")) {
        return Response.json({ results: [{ id: 7, name: "OpenCoach 2026-12-30" }], next: null });
      }
      if (req.method === "POST") return Response.json({ id: 55 });
      return new Response(null, { status: 204 });
    },
  });
  const baseEnv = {
    ...process.env,
    WGER_URL: server.url.origin,
    WGER_TOKEN: "test-token",
    OPENCOACH_ATHLETE: "ana",
  };
  const index = { fetchedAt: new Date().toISOString(), byName: { "bench press": { id: 192, equipment: ["barbell"] } } };

  try {
    const bad = makeWorkspace(
      { "training-2026-12-30.json": { sessions: [{ day: "Push", exercises: [{ name: "Fake Lift", wger_id: 999999 }] }] } },
      index,
    );
    const badRes = await runScript("coach-wger-push.ts", ["--date", "2026-12-30", "--apply"], bad.tmp, baseEnv);
    expect(badRes.status).toBe(1);
    expect(calls).toEqual([]);
    expect(fs.existsSync(path.join(bad.draftsDir, "training-2026-12-30.json"))).toBe(true);

    const good = makeWorkspace(
      { "training-2026-12-30.json": { sessions: [{ day: "Push", exercises: [{ name: "Bench Press", wger_id: 192, sets: 3, reps: "8-10", rpe: "8" }] }] } },
      index,
    );
    const goodRes = await runScript("coach-wger-push.ts", ["--date", "2026-12-30", "--apply"], good.tmp, baseEnv);
    expect(goodRes.status).toBe(0);
    const postIdx = calls.findIndex((c) => c === "POST /api/v2/routine/");
    const delIdx = calls.findIndex((c) => c === "DELETE /api/v2/routine/7/");
    expect(postIdx).toBeGreaterThan(-1);
    expect(delIdx).toBeGreaterThan(postIdx);
    expect(fs.existsSync(path.join(good.draftsDir, "training-2026-12-30.json"))).toBe(false);
  } finally {
    server.stop(true);
  }
});
