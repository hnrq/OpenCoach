import * as fs from 'fs';
import * as path from 'path';
import { athleteUsername, fetchAll } from './wger-client.ts';
import { athletePaths } from './athlete.ts';

/**
 * OpenCoach: coach-analyze-progress.ts
 * Calculates WROC from the measurement history stored in wger, updates
 * analytics/wroc.json, and outputs adjustment recommendations per the Michaels
 * 14-day rule.
 */

interface WROCEntry {
  date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  lbm_kg: number | null;
  fat_mass_kg: number | null;
}

interface WROCWindow {
  from: string;
  to: string;
  days: number;
  weight_delta_kg: number;
  wroc_kg_week: number;
  phase: string;
  note?: string;
}

interface WROCFile {
  athlete: string;
  target_wroc_kg_week: { min: number; max: number };
  target_weight_kg: { min: number; max: number };
  entries: WROCEntry[];
  wroc_windows: WROCWindow[];
  next_review_date: string;
  adjustment_rules: Record<string, string>;
}

function loadWROC(wrocPath: string): WROCFile | null {
  if (!fs.existsSync(wrocPath)) return null;
  try { return JSON.parse(fs.readFileSync(wrocPath, 'utf8')); }
  catch { return null; }
}

function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000);
}

function addDays(date: string, n: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
}

function persistWROC(wrocPath: string, wroc: WROCFile) {
  const analyticsDir = path.dirname(wrocPath);
  if (!fs.existsSync(analyticsDir)) fs.mkdirSync(analyticsDir, { recursive: true });
  fs.writeFileSync(wrocPath, JSON.stringify(wroc, null, 2));
}

export function inferPhase(wroc: number, days: number): string {
  if (days < 14) return 'window too short';
  if (wroc > 0.1) return 'bulk';
  if (wroc < -0.7) return 'aggressive cut';
  if (wroc < -0.3) return 'cut';
  return 'maintenance / stall';
}

export function selectTargetWroc(targetWeight: { min?: number; max?: number }, currentWeightKg: number) {
  if (typeof targetWeight.min === 'number' && targetWeight.min > currentWeightKg + 0.5) {
    return { min: 0.1, max: 0.4 };
  }
  if (typeof targetWeight.max === 'number' && targetWeight.max < currentWeightKg - 0.5) {
    return { min: -0.7, max: -0.3 };
  }
  return { min: -0.2, max: 0.2 };
}

/** Build the weight/body-fat series from wger's measurement history. */
async function loadEntries(): Promise<WROCEntry[]> {
  const [categories, measurements] = await Promise.all([
    fetchAll('measurement-category/'),
    fetchAll('measurement/'),
  ]);
  const weightIds = new Set(
    categories.filter((c: any) => c.metric_type === 'body_weight').map((c: any) => c.id),
  );
  const fatIds = new Set(
    categories
      .filter((c: any) => c.metric_type === 'body_fat' || c.name === 'Body fat')
      .map((c: any) => c.id),
  );

  // Sort chronologically so multiple readings on the same day pick the newest entry.
  const sorted = [...measurements].sort(
    (a: any, b: any) =>
      String(a.date ?? '').localeCompare(String(b.date ?? '')) ||
      String(a.id ?? '').localeCompare(String(b.id ?? '')),
  );
  const byDate = new Map<string, { weight?: number; bf?: number }>();
  for (const m of sorted) {
    if (!weightIds.has(m.category) && !fatIds.has(m.category)) continue;
    const date = String(m.date).slice(0, 10);
    const row = byDate.get(date) ?? {};
    if (weightIds.has(m.category)) row.weight = Number(m.value);
    else row.bf = Number(m.value);
    byDate.set(date, row);
  }

  return [...byDate.entries()]
    .filter(([, v]) => typeof v.weight === 'number')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      weight_kg: v.weight!,
      body_fat_pct: v.bf ?? null,
      lbm_kg: v.bf === undefined ? null : parseFloat((v.weight! * (1 - v.bf / 100)).toFixed(2)),
      fat_mass_kg: v.bf === undefined ? null : parseFloat((v.weight! * (v.bf / 100)).toFixed(2)),
    }));
}

/** BF and LBM print as null when the athlete has no body-fat reading — never filled in. */
export function bodyLabel(e: WROCEntry): string {
  return e.body_fat_pct === null ? 'BF null / LBM null' : `${e.body_fat_pct}% BF / LBM ${e.lbm_kg}kg`;
}

async function main() {
  const athlete = athletePaths();
  const wrocPath = athlete.analytics;
  const entries = await loadEntries();
  if (entries.length === 0) {
    console.log('No measurements found in wger. Run `pnpm opencoach checkin` first.');
    return;
  }

  let wroc = loadWROC(wrocPath);
  const latestEntry = entries[entries.length - 1];

  if (!wroc) {
    const profilePath = athlete.profile;
    const profile = fs.existsSync(profilePath) ? JSON.parse(fs.readFileSync(profilePath, 'utf8')) : {};
    const targetWeight = profile.target_weight_kg || { min: 70, max: 75 };
    const targetWroc = selectTargetWroc(targetWeight, latestEntry.weight_kg);
    wroc = {
      athlete: await athleteUsername(athlete.slug),
      target_wroc_kg_week: targetWroc,
      target_weight_kg: targetWeight,
      entries: [],
      wroc_windows: [],
      next_review_date: addDays(latestEntry.date, 14),
      adjustment_rules: {
        stall: `WROC outside ${targetWroc.min} to ${targetWroc.max} kg/week at 14-day review → adjust training-day carbs by 20g`,
        overshoot: `WROC outside ${targetWroc.min} to ${targetWroc.max} kg/week at 14-day review → adjust training-day carbs by 20g`,
        lbm_loss_alert: 'If LBM drops > 0.5 kg between sessions → increase protein and review caloric deficit immediately',
      },
    };
  }

  wroc.entries = entries;
  wroc.wroc_windows = [];
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const curr = entries[i];
    const days = daysBetween(prev.date, curr.date);
    const delta = parseFloat((curr.weight_kg - prev.weight_kg).toFixed(2));
    const wrocVal = parseFloat(((delta / days) * 7).toFixed(2));
    wroc.wroc_windows.push({
      from: prev.date,
      to: curr.date,
      days,
      weight_delta_kg: delta,
      wroc_kg_week: wrocVal,
      phase: inferPhase(wrocVal, days),
      ...(days < 14 ? { note: 'Below 14-day Michaels threshold. No action.' } : {}),
    });
  }

  // ── Baseline (one measurement) ────────────────────────────────────────────
  if (entries.length === 1) {
    wroc.next_review_date = addDays(latestEntry.date, 14);
    persistWROC(wrocPath, wroc);
    console.log('\n--- Progress Analysis ---');
    console.log(`Latest:    ${latestEntry.date} — ${latestEntry.weight_kg}kg / ${bodyLabel(latestEntry)}`);
    console.log(`Status:    BASELINE — need ≥2 measurements for WROC/BF deltas`);
    console.log(`Plan recommendation: Baseline cut (goal-driven). No carb adjustments until ≥14d window.`);
    console.log(`Next review: ${wroc.next_review_date}`);
    return;
  }

  const latest = entries[entries.length - 1];
  const prev = entries[entries.length - 2];
  const latestWindow = wroc.wroc_windows[wroc.wroc_windows.length - 1];
  const daysSinceLast = daysBetween(prev.date, latest.date);
  const validWindow = daysSinceLast >= 14;

  wroc.next_review_date = validWindow ? addDays(latest.date, 14) : addDays(prev.date, 14);
  persistWROC(wrocPath, wroc);

  console.log('\n--- Progress Analysis ---');
  console.log(`Latest:    ${latest.date} — ${latest.weight_kg}kg / ${bodyLabel(latest)}`);
  console.log(`Previous:  ${prev.date} — ${prev.weight_kg}kg / ${bodyLabel(prev)}`);
  console.log(`Window:    ${daysSinceLast} days`);
  console.log(`WROC:      ${latestWindow.wroc_kg_week > 0 ? '+' : ''}${latestWindow.wroc_kg_week} kg/week`);
  console.log(`Target:    ${wroc.target_wroc_kg_week.min} to ${wroc.target_wroc_kg_week.max} kg/week`);
  console.log(`Target BW: ${wroc.target_weight_kg.min}–${wroc.target_weight_kg.max} kg`);

  if (!validWindow) {
    console.log(`\nStatus:    WINDOW TOO SHORT (${daysSinceLast}/14 days) — no adjustment yet`);
    console.log(`Next review: ${wroc.next_review_date}`);
  } else {
    const w = latestWindow.wroc_kg_week;
    const min = wroc.target_wroc_kg_week.min;
    const max = wroc.target_wroc_kg_week.max;
    if (w > max) {
      const msg = max <= 0 ? 'STALL — reduce training-day carbs by 20g' : 'GAINING TOO FAST — reduce training-day carbs by 20g';
      console.log(`\nStatus:    ${msg}`);
    } else if (w >= min) {
      console.log('\nStatus:    ON TRACK — no adjustment needed');
    } else {
      const msg = min < 0 ? 'LOSING TOO FAST — increase training-day carbs by 20g' : 'STALL — increase training-day carbs by 20g';
      console.log(`\nStatus:    ${msg}`);
    }
    console.log(`Next review: ${wroc.next_review_date}`);
  }

  console.log('\n--- Full WROC History ---');
  for (const w of wroc.wroc_windows) {
    const flag = w.days < 14 ? ' ⚠ <14d' : '';
    console.log(`  ${w.from} → ${w.to} (${w.days}d): ${w.wroc_kg_week > 0 ? '+' : ''}${w.wroc_kg_week} kg/wk${flag}`);
  }
  console.log('');
}

if (import.meta.main) {
  main().catch((err) => {
    console.error('Fatal:', err.message);
    process.exit(1);
  });
}
