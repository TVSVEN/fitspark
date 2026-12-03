export const exerciseIdentityKey = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Curated movement equivalences. Catalog IDs and video review records remain separate.
export const exerciseAliases = [
  ['Seated Figure-Four Stretch', 'Figure-Four Stretch', 'The unspecified catalog entry uses the reviewed seated technique. The explicit lying entry remains separate.'],
  ['Bodyweight Squat', 'Bodyweight Squats', 'Unloaded bilateral squat.'],
  ['Bodyweight Squat', 'Air Squat', 'Unloaded bilateral squat.'],
  ['Dynamic Hamstring Sweep', 'Dynamic Hamstring Sweeps', 'Same dynamic sweep and setup.'],
  ['Alternating Renegade Row', 'Alternating Renegade Rows', 'Alternating dumbbell row in high plank.'],
  ['Lateral Lunge', 'Lateral Lunges', 'Unloaded lateral step and return.'],
  ['Jump Squat', 'Jump Squats', 'Unloaded squat with vertical jump.'],
  ['Jump Squat', 'Squat Jump', 'Unloaded squat with vertical jump.'],
  ['Jump Squat', 'Squat Jumps', 'Unloaded squat with vertical jump.'],
  ['Goblet Squat', 'Goblet Squats', 'Bilateral squat with a front-held goblet load.'],
  ['Leg Extension', 'Leg Extensions', 'Seated bilateral machine knee extension.'],
  ['Single-Leg Leg Extension', 'Single-Leg Leg Extensions', 'Seated unilateral machine knee extension.']
];

const canonicalNames = new Map(exerciseAliases.map(([canonical, alias]) => [exerciseIdentityKey(alias), canonical]));
export const canonicalExerciseName = name => canonicalNames.get(exerciseIdentityKey(name)) || name;
export const canonicalExerciseKey = name => exerciseIdentityKey(canonicalExerciseName(name));
export const canonicalExerciseList = names => [...new Map(names.map(name => [
  canonicalExerciseKey(name), canonicalExerciseName(name)
])).values()];
