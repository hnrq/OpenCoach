import * as fs from 'fs';
import * as path from 'path';
import { fetchAll } from './wger-client.ts';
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
  body_fat_pct: number;
  lbm_kg: number;
  fat_mass_kg: number;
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

const ATHLETE = athletePaths();
const WROC_PATH = ATHLETE.analytics;

function loadWROC(): WROCFile | null {
  if (!fs.existsSync(WROC_PATH)) return null;
  try { return JSON.parse(fs.readFileSync(WROC_PATH, 'utf8')); }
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

function persistWROC(wroc: WROCFile) {
  const analyticsDir = path.dirname(WROC_PATH);
  if (!fs.existsSync(analyticsDir)) fs.mkdirSync(analyticsDir, { recursive: true });
  fs.writeFileSync(WROC_PATH, JSON.stringify(wroc, null, 2));
}

function inferPhase(wroc: number, days: number): string {
  if (days < 14) return 'window too short';
  if (wroc > 0.1) return 'bulk';
  if (wroc < -0.7) return 'aggressive cut';
  if (wroc < -0.3) return 'cut';
  return 'maintenance / stall';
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

  const byDate = new Map<string, { weight?: number; bf?: number }>();
  for (const m of measurements) {
    if (!weightIds.has(m.category) && !fatIds.has(m.category)) continue;
    const date = String(m.date).slice(0, 10);
    const row = byDate.get(date) ?? {};
    if (weightIds.has(m.category)) row.weight = Number(m.value);
    else row.bf = Number(m.value);
    byDate.set(date, row);
  }

  return [...byDate.entries()]
    .filter(([, v]) => typeof v.weight === 'number' && typeof v.bf === 'number')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      weight_kg: v.weight!,
      body_fat_pct: v.bf!,
      lbm_kg: parseFloat((v.weight! * (1 - v.bf! / 100)).toFixed(2)),
      fat_mass_kg: parseFloat((v.weight! * (v.bf! / 100)).toFixed(2)),
    }));
}

async function main() {
  const entries = await loadEntries();
  if (entries.length === 0) {
    console.log('No measurements found in wger. Run `pnpm opencoach checkin` first.');
    return;
  }

  let wroc = loadWROC();
  const latestEntry = entries[entries.length - 1];

  if (!wroc) {
    const profilePath = ATHLETE.profile;
    const profile = fs.existsSync(profilePath) ? JSON.parse(fs.readFileSync(profilePath, 'utf8')) : {};
    wroc = {
      athlete: profile.name || 'Unknown Athlete',
      target_wroc_kg_week: { min: -0.7, max: -0.3 },
      target_weight_kg: profile.target_weight_kg || { min: 70, max: 75 },
      entries: [],
      wroc_windows: [],
      next_review_date: addDays(latestEntry.date, 14),
      adjustment_rules: {
        stall: 'WROC > -0.3 kg/week at 14-day review → reduce training day carbs by 20g',
        overshoot: 'WROC < -0.7 kg/week at 14-day review → increase training day carbs by 20g',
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
    persistWROC(wroc);
    console.log('\n--- Progress Analysis ---');
    console.log(`Latest:    ${latestEntry.date} — ${latestEntry.weight_kg}kg / ${latestEntry.body_fat_pct}% BF / LBM ${latestEntry.lbm_kg}kg`);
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
  persistWROC(wroc);

  console.log('\n--- Progress Analysis ---');
  console.log(`Latest:    ${latest.date} — ${latest.weight_kg}kg / ${latest.body_fat_pct}% BF / LBM ${latest.lbm_kg}kg`);
  console.log(`Previous:  ${prev.date} — ${prev.weight_kg}kg / ${prev.body_fat_pct}% BF`);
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
    if (w > -0.3) {
      console.log('\nStatus:    STALL — reduce training-day carbs by 20g');
    } else if (w >= min && w <= max) {
      console.log('\nStatus:    ON TRACK — no adjustment needed');
    } else if (w < min) {
      console.log('\nStatus:    LOSING TOO FAST — increase training-day carbs by 20g');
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

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
