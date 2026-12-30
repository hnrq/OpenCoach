# Appointment File Schema

## Appointment

_Object containing the following properties:_

| Property | Description | Type |
|:---|:---|:---|
| **`date`** (\*) | Appointment date in YYYY-MM-DD format | `string` (_regex: `/^\d{4}-\d{2}-\d{2}$/`_) |
| **`athlete`** (\*) | Athlete's wger username (e.g. 'carol') — read from wger; no personal name is stored | `string` |
| **`decisions`** (\*) | Each methodology override or constraint raised during the appointment. Leave [] if none. | _Array of objects:_; `key` (\*): `string` - Constraint or override key, e.g. 'no_jumping', 'legs_day', 'primer_skipped', 'cardio'; `value` (\*): `unknown` - Value for the decision, e.g. true, 'saturday', '5-min warm-up only' |
| **`preferences_delta`** (\*) |  | _Object with properties:_; `food_swaps` (\*): Array of objects:; `remove` (\*): `string` - Food being replaced; `add` (\*): `string` - Food replacing it - Food substitutions raised during the appointment. Leave [] if none.; `food_additions` (\*): `Array<string>` - New foods added to the athlete's primary list. Leave [] if none.; `food_removals` (\*): `Array<string>` - Foods dropped from the athlete's plan. Leave [] if none.; `constraints_added` (\*): `Array<string>` - New injury or equipment constraints, e.g. 'no overhead pressing'. Leave [] if none.; `constraints_removed` (\*): `Array<string>` - Constraints that no longer apply, e.g. 'knee pain resolved'. Leave [] if none.; `schedule_changes` (\*): Array of objects:; `field` (\*): `string` - Schedule field being changed, e.g. 'rest_days', 'sport_days'; `value` (\*): `unknown` - New value, e.g. ['sunday'] or 'tuesday' - Schedule shifts raised during the appointment. Leave [] if none. |
| **`plan_rationale_deltas`** (\*) | One sentence per reason the plan changed from the previous session. E.g. 'Legs moved to Saturday for sport recovery window' | `Array<string>` |
| **`notes`** (\*) | Anything notable that doesn't fit above: subjective feedback, upcoming events, mid-session complaints. Empty string if none. | `string` |

_(\*) Required._
