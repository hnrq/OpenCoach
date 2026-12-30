/**
 * OpenCoach Zod schemas — single source of truth for validation and TypeScript types.
 *
 * IMPORTANT: After any change to this file, regenerate schema docs for AI agents:
 *   cd packages/schemas && npm run gen:schema-docs
 *
 * This keeps .pi/context/coaching/schemas/ in sync with the Zod definitions.
 */

import { z } from "zod";

// ── Primitives ────────────────────────────────────────────────────────────────

export const MealMacros = z.object({
	calories: z.number().describe("Total kilocalories for this meal"),
	protein_g: z.number().describe("Grams of protein"),
	carbs_g: z.number().describe("Grams of carbohydrates"),
	fats_g: z.number().describe("Grams of fat"),
});

export const WarmupSet = z.object({
	reps: z.number().describe("Rep count for this warmup set"),
	load: z.string().describe("Load description, e.g. '40kg' or '50% 1RM'"),
	note: z.string().optional().describe("Optional coaching note for this warmup set"),
});

export const SportContext = z.object({
	sport: z.string().describe("Athlete's primary sport, e.g. 'Futsal', 'Muay Thai', 'Bodybuilding'"),
	mapped_to: z.string().optional().describe("Nearest sport from the Sport Goal Reference table if the athlete's sport is unlisted"),
	training_focus: z.string().optional().describe("Primary physical qualities to develop, e.g. 'explosive power + agility'"),
	movement_patterns: z.string().optional().describe("Dominant movements in the sport, e.g. 'lateral cuts, sprinting, kicking'"),
	// Array in practice (e.g. ["knees","ankles"]), string accepted for legacy
	injury_areas: z.union([z.string(), z.array(z.string())]).optional()
		.describe("Body areas to monitor and avoid overloading, e.g. ['knees', 'ankles']"),
	energy_system: z.string().optional().describe("Aerobic/anaerobic profile, e.g. '70% aerobic / 30% anaerobic'"),
	nutrition_strategy: z.string().optional().describe("Sport-specific dietary guidance, e.g. 'carb-dominant; match-day carb loading'"),
	notes: z.string().optional().describe("Additional sport-specific coaching notes"),
});

// ── Components ────────────────────────────────────────────────────────────────

export const Ingredient = z.object({
	food: z.string().describe("Food name — must be from the primary list in athlete-notes.md → Food Preferences"),
	grams: z.number().positive().describe("Quantity in grams"),
	wger_id: z.number().optional().describe("wger ingredient id (e.g. 2196 chicken breast) — skips the wger-ingredients.json name lookup when present"),
});

export const MealTemplate = z.object({
	title: z.string().max(25).describe("Meal slot name, e.g. 'Breakfast', 'Pre-workout', 'Post-sport dinner'. wger caps meal names at 25 chars"),
	timing: z.string().optional().describe("When to eat relative to training, e.g. '60–120 min pre-sport'"),
	time: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("Clock time HH:MM → wger meal.time"),
	ingredients: z.array(Ingredient).describe("Ingredients with gram quantities"),
});

export const Meal = z.object({
	meal: z.string().describe("Meal name, e.g. 'Breakfast', 'Pre-workout', 'Post-workout', 'Dinner'"),
	timing: z.string().optional().describe("When to eat relative to training, e.g. '60 min pre-workout'"),
	foods: z.array(Ingredient).describe("Ingredients with gram quantities — food names from primary list in athlete-notes.md only"),
	macros: MealMacros.optional().describe("Macro breakdown for this meal — omit if using meal_templates instead"),
});

export const Exercise = z.object({
	name: z.string().describe("Exercise name exactly as returned by wger's catalogue"),
	wger_id: z.number().optional().describe("wger exercise id (e.g. 371 Leg Press). Required on new plans — save-session rejects training files whose exercises lack one"),
	type: z.enum(["normal", "warmup", "dropset", "myo", "partial", "forced", "tut", "iso", "jump"]).optional()
		.describe("wger slot-entry type; default 'normal'. Use 'warmup' for warmup sets, 'dropset'/'myo' for intensification techniques"),
	warmup_sets: z.array(WarmupSet).optional().describe("Progressive warmup sets before working sets → pushed as a warmup slot entry"),
	sets: z.number().optional().describe("Number of working sets → sets-config"),
	reps: z.union([z.string(), z.number()]).optional()
		.describe("Rep target → repetitions-config. A range '10-12' is pushed as repetitions-config 10 + max-repetitions-config 12"),
	rpe: z.union([z.string(), z.number()]).optional()
		.describe("RPE target → rir-config (RiR = 10 - RPE). A range '7-8' is pushed as rir 2 + max-rir 3. Main lifts 7–8, accessories 7–8"),
	rest_s: z.number().optional().describe("Rest between sets in seconds → rest-config (wger caps this at 1800)"),
	weight_kg: z.number().optional().describe("Starting load in kg → weight-config (iteration 1)"),
	note: z.string().max(200).optional().describe("Coaching cue → wger slot comment (200 chars max)"),
	// Derived from wger_id — informational, not needed for the push
	bodyPart: z.string().optional().describe("wger category, e.g. 'CHEST', 'LEGS' (derived from wger_id)"),
	equipment: z.string().optional().describe("Equipment from wger (derived from wger_id)"),
	target: z.string().optional().describe("Target muscles from wger (derived from wger_id)"),
	working_sets: z.number().optional().describe("Legacy field — use sets instead"),
});

export const DayType = z.object({
	label: z.string().optional().describe("Human-readable label for this day type, e.g. 'Gym + Sport Day'"),
	note: z.string().optional().describe("Coaching note about this day type"),
	days: z.array(z.string()).optional()
		.describe("Weekdays this type applies to, e.g. ['monday', 'wednesday', 'friday']"),
	total_targets: z
		.object({
			calories: z.number().describe("Total kilocalories for this day type"),
			protein_g: z.number().describe("Grams of protein for this day type (LBM kg × 2.2)"),
			carbs_g: z.number().describe("Variable carb target. Training days: 150–250g typical. Rest days: cut 20–40% from training day."),
			fats_g: z.number().describe("Grams of fat for this day type (bodyweight kg × 0.8 floor)"),
		})
		.optional(),
	macros_g: z
		.object({
			protein: z.number().describe("Grams of protein for this day type"),
			carbs: z.number().describe("Variable carb target. Training days: 150–250g typical. Rest days: cut 20–40% from training day baseline."),
			fat: z.number().describe("Grams of fat for this day type"),
		})
		.optional(),
	meals: z.array(Meal).optional().describe("Full meal breakdown — populate when specifying per-meal foods and macros"),
	meal_templates: z.array(z.union([
		MealTemplate,
		z.string().describe("Legacy free-text template — migrate to MealTemplate for gram tracking"),
	])).optional()
		.describe("Meal templates with title, timing, and ingredients in grams. New plans: use MealTemplate objects. Legacy: plain strings accepted."),
});

export const ProgressionRule = z.object({
	exercise: z.string().optional().describe("Exercise name this rule applies to; omit to apply it to every exercise in the plan"),
	field: z.enum(["weight", "repetitions", "sets", "rir", "rest"]).describe("wger config field the rule adjusts"),
	iteration: z.number().int().min(2).describe("wger iteration the rule starts at (iteration 1 is the base prescription)"),
	operation: z.enum(["r", "+", "-"]).default("r").describe("r = replace the value, + / - = add / subtract"),
	value: z.number().describe("new value for r, or the amount added/subtracted for + / -"),
	step: z.enum(["na", "abs", "percent"]).optional().describe("how a +/- value is applied: abs (default for +/-) or percent of the previous value"),
	repeat: z.boolean().optional().describe("keep applying the rule on every following iteration until another rule takes over"),
	requirements: z.record(z.string(), z.unknown()).optional()
		.describe("condition on the previous iteration's logs, e.g. { rules: ['max_repetitions'], all_sets: true } for double progression"),
});

export const Session = z.object({
	id: z.string().optional().describe("Optional identifier for the session"),
	day: z.string().max(20).describe("Session label, used as the wger day name, e.g. 'Pull A', 'Lower A'. wger caps day names at 20 chars"),
	focus: z.string().optional().describe("Session label, e.g. 'Upper Body Push', 'Legs', 'Full Body'"),
	scheduling_note: z.string().optional().describe("Note about scheduling, e.g. 'Must be 48h after sport'"),
	estimated_duration_min: z.number().optional().describe("Estimated session duration in minutes"),
	is_rest: z.boolean().optional().describe("wger rest day — occupies a slot in the sequence and has no exercises"),
	exercises: z.array(Exercise).optional()
		.describe("Working exercises from wger's catalogue. Order: compound lifts first, accessories after."),
});

// Legacy circuit schema
export const Circuit = z.object({
	name: z.string().describe("Circuit name — legacy format, use sessions[] instead"),
	exercises: z.array(
		z.object({
			name: z.string(),
			sets: z.number(),
			reps: z.string(),
			rpe: z.number().optional(),
		}),
	),
});

// ── Top-level document schemas ────────────────────────────────────────────────

export const DietSchema = z
	.object({
		athlete: z.string().optional().describe("Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored"),
		date: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/)
			.optional()
			.describe("Session date in YYYY-MM-DD format"),
		methodology: z.string().optional().describe("Always 'Michaels'"),
		sport_context: SportContext.optional().describe("Passed in by Head Coach — do not derive independently"),
		targets: z.record(z.string(), z.unknown()).optional().describe("Legacy field — ignore for new plans"),
		inputs: z.record(z.string(), z.unknown()).optional()
			.describe("Derived context from Head Coach passed as structured data"),
		// New schema: carb-cycling day types
		day_types: z.record(z.string(), DayType).optional()
			.describe("Carb-cycling day types (preferred over daily_targets). Common keys: gymOnly, legsDay, sportGym, restDay"),
		// Legacy: flat daily targets
		daily_targets: z
			.object({
				calories: z.number(),
				protein_g: z.number(),
			})
			.optional()
			.describe("Legacy flat targets — only use when migrating old data. New plans must use day_types."),
	})
	.refine((d) => d.day_types || d.daily_targets, {
		message: "Diet file must have day_types (new schema) or daily_targets (legacy)",
		path: ["day_types"],
	});

export const TrainingSchema = z
	.object({
		athlete: z.string().optional().describe("Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored"),
		date: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/)
			.optional()
			.describe("Session date in YYYY-MM-DD format"),
		methodology: z.string().optional().describe("Always 'Michaels'"),
		sport_context: SportContext.optional().describe("Passed in by Head Coach — do not derive independently"),
		constraints: z.record(z.string(), z.unknown()).optional()
			.describe("From profile.json: no_jumping, gym_only, etc. Copy verbatim from profile."),
		progression: z
			.object({
				rpe_targets: z.record(z.string(), z.string()).optional()
					.describe("RPE targets per exercise class, e.g. { main_lifts: '7-8', accessories: '7-8' }"),
				rule: z.string().optional().describe("Progression rule in plain language — informational; wger is driven by rules[]"),
				rules: z.array(ProgressionRule).optional()
					.describe("wger progression rules — pushed as iteration configs so wger computes the load/reps progression itself"),
			})
			.passthrough()
			.optional(),
		warmup_template: z.record(z.string(), z.unknown()).optional()
			.describe("General warmup structure: optional cardio, mobility drills, ramp sets for first lift"),
		// New schema: sessions[]
		sessions: z.array(Session).optional()
			.describe("Array of training sessions (preferred format)"),
		// Legacy schema: circuits[]
		circuits: z.array(Circuit).optional()
			.describe("Legacy circuit format — only use when migrating old data. New plans must use sessions[]."),
		progression_rule: z.string().optional().describe("Legacy field — put progression rules in progression.rule instead"),
		progression_logic: z.string().optional().describe("Legacy field — put progression rules in progression.rule instead"),
	})
	.refine((t) => (t.sessions && t.sessions.length > 0) || (t.circuits && t.circuits.length > 0), {
		message: "Training file must have sessions[] (new schema) or circuits[] (legacy)",
		path: ["sessions"],
	});

export const AppointmentSchema = z.object({
	date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: "date must be YYYY-MM-DD" })
		.describe("Appointment date in YYYY-MM-DD format"),
	athlete: z.string().describe("Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored"),
	decisions: z.array(
		z.object({
			key: z.string().describe("Constraint or override key, e.g. 'no_jumping', 'legs_day', 'primer_skipped', 'cardio'"),
			value: z.unknown().describe("Value for the decision, e.g. true, 'saturday', '5-min warm-up only'"),
		}),
	).describe("Each methodology override or constraint raised during the appointment. Leave [] if none."),
	preferences_delta: z.object({
		food_swaps: z.array(
			z.object({
				remove: z.string().describe("Food being replaced"),
				add: z.string().describe("Food replacing it"),
			}),
		).describe("Food substitutions raised during the appointment. Leave [] if none."),
		food_additions: z.array(z.string())
			.describe("New foods added to the athlete's primary list. Leave [] if none."),
		food_removals: z.array(z.string())
			.describe("Foods dropped from the athlete's plan. Leave [] if none."),
		constraints_added: z.array(z.string())
			.describe("New injury or equipment constraints, e.g. 'no overhead pressing'. Leave [] if none."),
		constraints_removed: z.array(z.string())
			.describe("Constraints that no longer apply, e.g. 'knee pain resolved'. Leave [] if none."),
		schedule_changes: z.array(
			z.object({
				field: z.string().describe("Schedule field being changed, e.g. 'rest_days', 'sport_days'"),
				value: z.unknown().describe("New value, e.g. ['sunday'] or 'tuesday'"),
			}),
		).describe("Schedule shifts raised during the appointment. Leave [] if none."),
	}),
	plan_rationale_deltas: z.array(z.string())
		.describe("One sentence per reason the plan changed from the previous session. E.g. 'Legs moved to Saturday for sport recovery window'"),
	notes: z.string()
		.describe("Anything notable that doesn't fit above: subjective feedback, upcoming events, mid-session complaints. Empty string if none."),
});

// ── TypeScript types ──────────────────────────────────────────────────────────

export type DietSession = z.infer<typeof DietSchema>;
export type TrainingSession = z.infer<typeof TrainingSchema>;
export type AppointmentArtifact = z.infer<typeof AppointmentSchema>;
export type IngredientItem = z.infer<typeof Ingredient>;
export type MealTemplateItem = z.infer<typeof MealTemplate>;
export type SessionType = keyof typeof SCHEMAS;

// ── Schema map (CLI lookup by type string) ────────────────────────────────────

export const SCHEMAS = {
	diet: DietSchema,
	training: TrainingSchema,
	appointment: AppointmentSchema,
} as const;
