import * as fs from "fs";
import * as path from "path";

/**
 * Per-athlete data lives under athletes/<slug>/ — profile, notes, appointments,
 * analytics and plan drafts. Methodology (.pi/context/coaching) is shared.
 *
 * The active slug comes from OPENCOACH_ATHLETE, which router.sh sets from
 * `opencoach --athlete <slug> ...`. With exactly one athlete on disk that
 * athlete is the default, so single-athlete use needs no flag.
 */
const ROOT = process.cwd();
export const ATHLETES_DIR = path.join(ROOT, "athletes");
const CONFIG_DIR = path.join(process.env.HOME ?? "", ".config", "opencoach");

export function athleteSlug(): string {
  const slug =
    process.env.OPENCOACH_ATHLETE?.trim() ||
    (() => {
      const found = fs.existsSync(ATHLETES_DIR)
        ? fs
            .readdirSync(ATHLETES_DIR, { withFileTypes: true })
            .filter((d) => d.isDirectory() && !d.name.startsWith("."))
            .map((d) => d.name)
        : [];
      if (found.length === 1) return found[0];
      console.error(
        found.length
          ? `Error: multiple athletes (${found.join(", ")}) — pass --athlete <slug>.`
          : `Error: no athlete yet — create one with  opencoach --athlete <slug> setup-profile`
      );
      process.exit(1);
    })();
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(slug)) {
    console.error(`Error: invalid athlete slug "${slug}" (2-30 chars: letters, digits, _ -).`);
    process.exit(1);
  }
  return slug;
}

/**
 * Per-athlete token file. No fallback to the legacy single-token file: writing a
 * plan into the wrong athlete's wger account is silent and unrecoverable, so a
 * missing token must fail loudly.
 */
export function athleteTokenPath(slug = athleteSlug()): string {
  return path.join(CONFIG_DIR, "athletes", `${slug}.token`);
}

export function athletePaths(create = false) {
  const slug = athleteSlug();
  const dir = path.join(ATHLETES_DIR, slug);
  if (!fs.existsSync(dir)) {
    if (!create) {
      console.error(
        `Error: unknown athlete "${slug}" — no ${path.relative(ROOT, dir)}/ directory.` +
          ` Create one with  opencoach --athlete ${slug} setup-profile`
      );
      process.exit(1);
    }
    fs.mkdirSync(dir, { recursive: true });
  }
  for (const sub of ["appointments", "analytics", ".drafts"]) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  return {
    slug,
    dir,
    profile: path.join(dir, "profile.json"),
    notes: path.join(dir, "athlete-notes.md"),
    appointments: path.join(dir, "appointments"),
    analytics: path.join(dir, "analytics", "wroc.json"),
    drafts: path.join(dir, ".drafts"),
    token: athleteTokenPath(slug),
  };
}

/** Repo-relative path (forward slashes) — what git and the session stagers compare against. */
export function rel(absolute: string): string {
  return path.relative(ROOT, absolute).replace(/\\/g, "/");
}
