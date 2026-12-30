# Training File Schema

## Exercise

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| **`name`** (\*) | Exercise name exactly as returned by wger's catalogue | `string` |
| `wger_id` | wger exercise id (e.g. 371 Leg Press). Required on new plans — save-session rejects training files whose exercises lack one | `number` |
| `type` | wger slot-entry type; default 'normal'. Use 'warmup' for warmup sets, 'dropset'/'myo' for intensification techniques | `'normal' \| 'warmup' \| 'dropset' \| 'myo' \| 'partial' \| 'forced' \| 'tut' \| 'iso' \| 'jump'` |
| `warmup_sets` | Progressive warmup sets before working sets → pushed as a warmup slot entry | _Array of_ [WarmupSet](#warmupset) _items_ |
| `sets` | Number of working sets → sets-config | `number` |
| `reps` | Rep target → repetitions-config. A range '10-12' is pushed as repetitions-config 10 + max-repetitions-config 12 | `string \| number` |
| `rpe` | RPE target → rir-config (RiR = 10 - RPE). A range '7-8' is pushed as rir 2 + max-rir 3. Main lifts 7–8, accessories 7–8 | `string \| number` |
| `rest_s` | Rest between sets in seconds → rest-config (wger caps this at 1800) | `number` |
| `weight_kg` | Starting load in kg → weight-config (iteration 1) | `number` |
| `note` | Coaching cue → wger slot comment (200 chars max) | `string` (_max length: 200_) |
| `bodyPart` | wger category, e.g. 'CHEST', 'LEGS' (derived from wger_id) | `string` |
| `equipment` | Equipment from wger (derived from wger_id) | `string` |
| `target` | Target muscles from wger (derived from wger_id) | `string` |

_(\*) Required._

## Session

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| `id` | Optional identifier for the session | `string` |
| **`day`** (\*) | Session label, used as the wger day name, e.g. 'Pull A', 'Lower A'. wger caps day names at 20 chars | `string` (_max length: 20_) |
| `focus` | Session label, e.g. 'Upper Body Push', 'Legs', 'Full Body' | `string` |
| `scheduling_note` | Note about scheduling, e.g. 'Must be 48h after sport' | `string` |
| `estimated_duration_min` | Estimated session duration in minutes | `number` |
| `is_rest` | wger rest day — occupies a slot in the sequence and has no exercises | `boolean` |
| `exercises` | Working exercises from wger's catalogue. Order: compound lifts first, accessories after. | _Array of_ [Exercise](#exercise) _items_ |

_(\*) Required._

## Training

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| `athlete` | Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored | `string` |
| `date` | Session date in YYYY-MM-DD format | `string` (_regex: `/^\d{4}-\d{2}-\d{2}$/`_) |
| `methodology` | Always 'Michaels' | `string` |
| `sport_context` | Passed in by Head Coach — do not derive independently | _Object with properties:_; `sport` (\*): `string` - Athlete's primary sport, e.g. 'Futsal', 'Muay Thai', 'Bodybuilding'; `mapped_to`: `string` - Nearest sport from the Sport Goal Reference table if the athlete's sport is unlisted; `training_focus`: `string` - Primary physical qualities to develop, e.g. 'explosive power + agility'; `movement_patterns`: `string` - Dominant movements in the sport, e.g. 'lateral cuts, sprinting, kicking'; `injury_areas`: `string \| Array<string>` - Body areas to monitor and avoid overloading, e.g. ['knees', 'ankles']; `energy_system`: `string` - Aerobic/anaerobic profile, e.g. '70% aerobic / 30% anaerobic'; `nutrition_strategy`: `string` - Sport-specific dietary guidance, e.g. 'carb-dominant; match-day carb loading'; `notes`: `string` - Additional sport-specific coaching notes |
| `constraints` | From profile.json: no_jumping, gym_only, etc. Copy verbatim from profile. | `Record<string, unknown>` |
| `progression` |  | _Object with properties:_; `rpe_targets`: `Record<string, string>` - RPE targets per exercise class, e.g. { main_lifts: '7-8', accessories: '7-8' }; `rule`: `string` - Progression rule in plain language — informational; wger is driven by rules[]; `rules`: Array of objects:; `exercise`: `string` - Exercise name this rule applies to; omit to apply it to every exercise in the plan; `field` (\*): `'weight' \| 'repetitions' \| 'sets' \| 'rir' \| 'rest'` - wger config field the rule adjusts; `iteration` (\*): `number` (int, ≥2) - wger iteration the rule starts at (iteration 1 is the base prescription); `operation`: `'r' \| '+' \| '-'` - r = replace the value, + / - = add / subtract; `value` (\*): `number` - new value for r, or the amount added/subtracted for + / -; `step`: `'na' \| 'abs' \| 'percent'` - how a +/- value is applied: abs (default for +/-) or percent of the previous value; `repeat`: `boolean` - keep applying the rule on every following iteration until another rule takes over; `requirements`: `Record<string, unknown>` - condition on the previous iteration's logs, e.g. { rules: ['max_repetitions'], all_sets: true } for double progression - wger progression rules — pushed as iteration configs so wger computes the load/reps progression itself |
| `warmup_template` | General warmup structure: optional cardio, mobility drills, ramp sets for first lift | `Record<string, unknown>` |
| `sessions` | Array of training sessions (preferred format) | _Array of_ [Session](#session) _items_ |

_All properties are optional._

## WarmupSet

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| **`reps`** (\*) | Rep count for this warmup set | `number` |
| **`load`** (\*) | Load description, e.g. '40kg' or '50% 1RM' | `string` |
| `note` | Optional coaching note for this warmup set | `string` |

_(\*) Required._
