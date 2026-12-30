# Diet File Schema

## DayType

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| `label` | Human-readable label for this day type, e.g. 'Gym + Sport Day' | `string` |
| `note` | Coaching note about this day type | `string` |
| `days` | Weekdays this type applies to, e.g. ['monday', 'wednesday', 'friday'] | `Array<string>` |
| `total_targets` |  | _Object with properties:_; `calories` (\*): `number` - Total kilocalories for this day type; `protein_g` (\*): `number` - Grams of protein for this day type (LBM kg × 2.2); `carbs_g` (\*): `number` - Variable carb target. Training days: 150–250g typical. Rest days: cut 20–40% from training day.; `fats_g` (\*): `number` - Grams of fat for this day type (bodyweight kg × 0.8 floor) |
| `macros_g` |  | _Object with properties:_; `protein` (\*): `number` - Grams of protein for this day type; `carbs` (\*): `number` - Variable carb target. Training days: 150–250g typical. Rest days: cut 20–40% from training day baseline.; `fat` (\*): `number` - Grams of fat for this day type |
| `meals` | Full meal breakdown — populate when specifying per-meal foods and macros | _Array of_ [Meal](#meal) _items_ |
| `meal_templates` | Meal templates with title, timing, and ingredients in grams. New plans: use MealTemplate objects. Legacy: plain strings accepted. | _Array of items of type_ _Object with properties:_; `title` (\*): `string` (max length: 25) - Meal slot name, e.g. 'Breakfast', 'Pre-workout', 'Post-sport dinner'. wger caps meal names at 25 chars; `timing`: `string` - When to eat relative to training, e.g. '60–120 min pre-sport'; `time`: `string` (regex: `/^\d{2}:\d{2}$/`) - Clock time HH:MM → wger meal.time; `ingredients` (\*): Array of objects:; `food` (\*): `string` - Food name — must be from the primary list in athlete-notes.md → Food Preferences; `grams` (\*): `number` (>0) - Quantity in grams; `wger_id`: `number` - wger ingredient id (e.g. 2196 chicken breast) — skips the wger-ingredients.json name lookup when present - Ingredients with gram quantities _or_ `string` |

_All properties are optional._

## Diet

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| `athlete` | Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored | `string` |
| `date` | Session date in YYYY-MM-DD format | `string` (_regex: `/^\d{4}-\d{2}-\d{2}$/`_) |
| `methodology` | Always 'Michaels' | `string` |
| `sport_context` | Passed in by Head Coach — do not derive independently | _Object with properties:_; `sport` (\*): `string` - Athlete's primary sport, e.g. 'Futsal', 'Muay Thai', 'Bodybuilding'; `mapped_to`: `string` - Nearest sport from the Sport Goal Reference table if the athlete's sport is unlisted; `training_focus`: `string` - Primary physical qualities to develop, e.g. 'explosive power + agility'; `movement_patterns`: `string` - Dominant movements in the sport, e.g. 'lateral cuts, sprinting, kicking'; `injury_areas`: `string \| Array<string>` - Body areas to monitor and avoid overloading, e.g. ['knees', 'ankles']; `energy_system`: `string` - Aerobic/anaerobic profile, e.g. '70% aerobic / 30% anaerobic'; `nutrition_strategy`: `string` - Sport-specific dietary guidance, e.g. 'carb-dominant; match-day carb loading'; `notes`: `string` - Additional sport-specific coaching notes |
| `inputs` | Derived context from Head Coach passed as structured data | `Record<string, unknown>` |
| `day_types` | Carb-cycling day types (preferred over daily_targets). Common keys: gymOnly, legsDay, sportGym, restDay | _Object with dynamic keys of type_ `string` _and values of type_ [DayType](#daytype) |

_All properties are optional._

## Meal

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| **`meal`** (\*) | Meal name, e.g. 'Breakfast', 'Pre-workout', 'Post-workout', 'Dinner' | `string` |
| `timing` | When to eat relative to training, e.g. '60 min pre-workout' | `string` |
| **`foods`** (\*) | Ingredients with gram quantities — food names from primary list in athlete-notes.md only | _Array of objects:_; `food` (\*): `string` - Food name — must be from the primary list in athlete-notes.md → Food Preferences; `grams` (\*): `number` (>0) - Quantity in grams; `wger_id`: `number` - wger ingredient id (e.g. 2196 chicken breast) — skips the wger-ingredients.json name lookup when present |
| `macros` | Macro breakdown for this meal — omit if using meal_templates instead | [MealMacros](#mealmacros) |

_(\*) Required._

## MealMacros

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| **`calories`** (\*) | Total kilocalories for this meal | `number` |
| **`protein_g`** (\*) | Grams of protein | `number` |
| **`carbs_g`** (\*) | Grams of carbohydrates | `number` |
| **`fats_g`** (\*) | Grams of fat | `number` |

_(\*) Required._
