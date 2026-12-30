import * as readline from 'readline';
import {
  WGER_URL,
  fetchAll,
  localDate,
  upsertMeasurement,
  measureKinds,
  categoryFor,
  SITE_LABELS,
  FOLD_LABELS,
} from './wger-client.ts';

/**
 * OpenCoach: coach-checkin.ts
 * Weekly anthropometric check-in. Writes the measurements straight to wger
 * (no local JSON) and shows the delta against the previous check-in.
 */

interface MeasuresSession {
  core_metrics: { weight: number; body_fat_pct?: number };
  mandatory_sites: {
    chest?: number;
    waist_narrowest?: number;
    umbilical?: number;
    hip_widest?: number;
    thigh_mid?: number;
    bicep_flexed?: number;
    forearm?: number;
  };
  skin_folds?: {
    chest: number;
    abdomen: number;
    thigh: number;
    tricep: number;
    suprailiac: number;
    subscapular: number;
    midaxillary: number;
  };
}

function today(): string {
  return localDate();
}

function ask(rl: readline.Interface, question: string): Promise<string> {
  return new Promise(resolve => rl.question(question, answer => resolve(answer.trim())));
}

async function promptNumber(
  rl: readline.Interface,
  label: string,
  unit: string,
  prev?: number,
  min = 0.1,
  max = 9999
): Promise<number> {
  const hint = prev !== undefined ? ` (prev: ${prev})` : '';
  while (true) {
    const raw = await ask(rl, `  ${label}${hint} [${unit}]: `);
    const val = Number(raw);
    if (!isNaN(val) && val >= min && val <= max) return val;
    console.log(`  → Must be a number between ${min} and ${max}.`);
  }
}

async function promptOptionalNumber(
  rl: readline.Interface,
  label: string,
  unit: string,
  prev?: number,
  min = 0.1,
  max = 9999
): Promise<number | undefined> {
  const hint = prev !== undefined ? ` (prev: ${prev})` : '';
  const raw = await ask(rl, `  ${label}${hint} [${unit}, Enter to skip]: `);
  if (raw === '') return undefined;
  const val = Number(raw);
  if (!isNaN(val) && val >= min && val <= max) return val;
  console.log(`  → Skipping ${label}.`);
  return undefined;
}

/** Latest stored value per measure key, read back from wger. */
async function loadPrevious(): Promise<Partial<MeasuresSession> & { core_metrics?: any; mandatory_sites?: any }> {
  const [categories, measurements] = await Promise.all([
    fetchAll('measurement-category/'),
    fetchAll('measurement/'),
  ]);
  const keyByCategory = new Map<string, { group: string; key: string }>();
  for (const c of categories) {
    if (c.metric_type === 'body_weight') keyByCategory.set(c.id, { group: 'core_metrics', key: 'weight' });
    else if (c.metric_type === 'body_fat') keyByCategory.set(c.id, { group: 'core_metrics', key: 'body_fat_pct' });
    else if (c.name === 'Body fat') keyByCategory.set(c.id, { group: 'core_metrics', key: 'body_fat_pct' });
    else {
      const site = Object.entries(SITE_LABELS).find(([, label]) => label === c.name);
      if (site) keyByCategory.set(c.id, { group: 'mandatory_sites', key: site[0] });
      const fold = Object.entries(FOLD_LABELS).find(([, label]) => label === c.name);
      if (fold) keyByCategory.set(c.id, { group: 'skin_folds', key: fold[0] });
    }
  }
  const dates = measurements
    .map(m => String(m.date).slice(0, 10))
    .filter(d => d < today())
    .sort();
  const latestDate = dates[dates.length - 1];
  if (!latestDate) return {};
  const prev: any = { core_metrics: {}, mandatory_sites: {}, skin_folds: {} };
  for (const m of measurements) {
    if (String(m.date).slice(0, 10) !== latestDate) continue;
    const k = keyByCategory.get(m.category);
    if (k) prev[k.group][k.key] = Number(m.value);
  }
  return prev;
}

async function main() {
  const prev = await loadPrevious();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log('\n── OpenCoach Weekly Check-in ────────────────');
  console.log(`  wger: ${WGER_URL}`);
  if (prev.core_metrics?.weight !== undefined) {
    console.log(`  Previous: ${prev.core_metrics.weight} kg · ${prev.core_metrics.body_fat_pct}% BF`);
  }
  console.log('  Previous values shown as (prev: X) for reference.\n');

  try {
    // Only weight is required — anything the athlete cannot measure is skipped, never guessed.
    const weight = await promptNumber(rl, 'Weight', 'kg', prev.core_metrics?.weight);
    const body_fat_pct = await promptOptionalNumber(rl, 'Body fat %', '%', prev.core_metrics?.body_fat_pct, 1, 60);

    console.log('\n  — Tape measurements (cm) —');
    const chest           = await promptOptionalNumber(rl, 'Chest',           'cm', prev.mandatory_sites?.chest);
    const waist_narrowest = await promptOptionalNumber(rl, 'Waist narrowest', 'cm', prev.mandatory_sites?.waist_narrowest);
    const umbilical       = await promptOptionalNumber(rl, 'Umbilical',       'cm', prev.mandatory_sites?.umbilical);
    const hip_widest      = await promptOptionalNumber(rl, 'Hip widest',      'cm', prev.mandatory_sites?.hip_widest);
    const thigh_mid       = await promptOptionalNumber(rl, 'Thigh mid',       'cm', prev.mandatory_sites?.thigh_mid);
    const bicep_flexed    = await promptOptionalNumber(rl, 'Bicep flexed',    'cm', prev.mandatory_sites?.bicep_flexed);
    const forearm         = await promptOptionalNumber(rl, 'Forearm',         'cm', prev.mandatory_sites?.forearm);

    console.log('\n  — Skinfold measurements (mm, optional) —');
    const sf_chest       = await promptOptionalNumber(rl, 'Chest',       'mm', prev.skin_folds?.chest);
    const sf_abdomen     = await promptOptionalNumber(rl, 'Abdomen',     'mm', prev.skin_folds?.abdomen);
    const sf_thigh       = await promptOptionalNumber(rl, 'Thigh',       'mm', prev.skin_folds?.thigh);
    const sf_tricep      = await promptOptionalNumber(rl, 'Tricep',      'mm', prev.skin_folds?.tricep);
    const sf_suprailiac  = await promptOptionalNumber(rl, 'Suprailiac',  'mm', prev.skin_folds?.suprailiac);
    const sf_subscapular = await promptOptionalNumber(rl, 'Subscapular', 'mm', prev.skin_folds?.subscapular);
    const sf_midaxillary = await promptOptionalNumber(rl, 'Midaxillary', 'mm', prev.skin_folds?.midaxillary);

    const folds = [sf_chest, sf_abdomen, sf_thigh, sf_tricep, sf_suprailiac, sf_subscapular, sf_midaxillary];
    const enteredFolds = folds.filter((v) => v !== undefined).length;
    let skin_folds;
    if (enteredFolds === 7) {
      skin_folds = {
        chest: sf_chest!, abdomen: sf_abdomen!, thigh: sf_thigh!,
        tricep: sf_tricep!, suprailiac: sf_suprailiac!, subscapular: sf_subscapular!,
        midaxillary: sf_midaxillary!,
      };
    } else if (enteredFolds > 0) {
      console.log(`  ⚠ Only ${enteredFolds}/7 skinfolds entered — skipping skinfolds (all 7 are required).`);
    }

    const session: MeasuresSession = {
      core_metrics: { weight, body_fat_pct },
      mandatory_sites: { chest, waist_narrowest, umbilical, hip_widest, thigh_mid, bicep_flexed, forearm },
      skin_folds,
    };

    // Push to wger
    const categories = await fetchAll('measurement-category/');
    const existing = await fetchAll('measurement/');
    const bodyWeightCategory = categories.find((c: any) => c.metric_type === 'body_weight');
    const at = `${today()}T12:00:00Z`;
    const kinds = measureKinds(session);
    for (const entry of kinds) {
      const category = await categoryFor(entry.kind, categories, bodyWeightCategory);
      await upsertMeasurement(existing, {
        category,
        date: at,
        value: entry.value,
        ...(entry.kind === 'body_weight' ? { extra_data: { unit: 'kg' } } : {}),
        ...(entry.kind === 'body_fat' ? { extra_data: { unit: '%' } } : {}),
      });
    }

    if (prev.core_metrics?.weight !== undefined) {
      const sign = (n: string) => parseFloat(n) > 0 ? `+${n}` : n;
      const dW = (weight - prev.core_metrics.weight).toFixed(1);
      const bfDelta = prev.core_metrics.body_fat_pct !== undefined && body_fat_pct !== undefined
        ? ` (${sign((body_fat_pct - prev.core_metrics.body_fat_pct).toFixed(1))}%)`
        : '';
      console.log(`\n✓ ${kinds.length} measurements saved to wger (${today()}).`);
      console.log(`  Weight: ${weight} kg (${sign(dW)} kg)  ·  BF: ${body_fat_pct}%${bfDelta}\n`);
    } else {
      console.log(`\n✓ ${kinds.length} measurements saved to wger (${today()}).\n`);
    }
  } finally {
    rl.close();
  }
}

main().catch(err => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
