import { test, expect } from "bun:test";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/** Fresh module per case: athlete.ts reads cwd/HOME/env once at import. */
async function load(tag: string, projectRoot: string) {
  return import(`./athlete.ts?${tag}`);
}

function project(athletes: string[]): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opencoach-athlete-"));
  for (const slug of athletes) fs.mkdirSync(path.join(tmp, "athletes", slug), { recursive: true });
  return tmp;
}

test("single athlete on disk is the default", async () => {
  const root = project(["ana"]);
  process.chdir(root);
  const { athletePaths } = await load("single", root);
  const a = athletePaths();
  expect(a.slug).toBe("ana");
  expect(a.profile).toBe(path.join(root, "athletes", "ana", "profile.json"));
  expect(fs.existsSync(a.drafts)).toBe(true);
});

test("OPENCOACH_ATHLETE selects among several", async () => {
  const root = project(["ana", "bo"]);
  process.chdir(root);
  process.env.OPENCOACH_ATHLETE = "bo";
  const { athletePaths } = await load("env", root);
  expect(athletePaths().profile).toBe(path.join(root, "athletes", "bo", "profile.json"));
  delete process.env.OPENCOACH_ATHLETE;
});

test("token: per-athlete file only, no legacy fallback", async () => {
  const root = project(["ana"]);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "opencoach-home-"));
  process.chdir(root);
  process.env.HOME = home;
  const fresh = await load(`home-${home}`, root);
  const config = path.join(home, ".config", "opencoach");
  const legacy = path.join(config, "wger.token");
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(legacy, "legacy");
  const perAthlete = path.join(config, "athletes", "ana.token");
  expect(fresh.athleteTokenPath("ana")).toBe(perAthlete);
  expect(fresh.athleteTokenPath("ana")).not.toBe(legacy);
});
