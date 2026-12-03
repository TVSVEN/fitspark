const qualifiers = [
  ['flat', 'incline', 'decline'], ['standing', 'seated', 'lying', 'kneeling'],
  ['wide grip', 'close grip', 'neutral grip', 'overhand', 'underhand'],
  ['single arm', 'double arm'], ['single leg', 'double leg'],
  ['low to high', 'high to low'], ['straight arm', 'bent arm'], ['straight leg', 'bent knee'],
  ['front', 'back'], ['assisted', 'weighted'], ['prone', 'supine'],
];
const equipment = ['barbell', 'dumbbell', 'kettlebell', 'sandbag', 'cable', 'smith machine', 'machine',
  'resistance band', 'trx', 'medicine ball', 'stability ball', 'ball', 'foam roller', 'bodyweight', 'trap bar'];
const movements = ['push up', 'pull up', 'pulldown', 'row', 'press', 'fly', 'raise', 'curl', 'squat', 'deadlift',
  'lunge', 'plank', 'bridge', 'stretch', 'swing', 'step up', 'jump', 'dip', 'crunch', 'extension', 'rotation'];
const approvedPublisherCue = /rehab\s*my\s*patient|physiotutors|fitnessblender|\bnasm\b|e3 rehab|physical therapy first|scotthermanfitness|squat university/i;
const routineCue = /\b(?:workout routine|workout at home|full body workout|(?:legs?|back|chest|arm|core) workout|warm up routine|challenge|podcast|follow along|workout compilation|tips|how to progress|\d+ (?:best )?exercises|exercises for)\b/;

function normalize(value = '') {
  return String(value ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\b(push|pull|step)\s?ups?\b/g, '$1 up')
    .replace(/\bpress ups?\b/g, 'push up').replace(/\bpull ?downs?\b/g, 'pulldown')
    .replace(/\b(?:one|1) (arm|leg)s?\b/g, 'single $1')
    .replace(/\b(?:two|2) (arm|leg)s?\b/g, 'double $1')
    .replace(/\b(?:db|dumbbells)\b/g, 'dumbbell')
    .replace(/\b(?:bands|banded)\b/g, 'resistance band')
    .replace(/\bflies\b/g, 'fly').replace(/\bpresses\b/g, 'press')
    .replace(/\b(circles|raises|curls|lunges|squats|rows|stretches|swings|dips|bridges|jumps|deadlifts|rotations|extensions)\b/g, word => word.slice(0, -1));
}

const contains = (text, phrase) => Boolean(phrase && (' ' + text + ' ').includes(' ' + phrase + ' '));
const gearIn = text => equipment.filter(gear => contains(text, gear) &&
  (gear !== 'ball' || !contains(text, 'medicine ball') && !contains(text, 'stability ball')) &&
  (gear !== 'machine' || !contains(text, 'smith machine')) && (gear !== 'barbell' || !contains(text, 'trap bar')));
const result = (confidence, explanation, exactTitle = false) => ({ confidence, explanation, exactTitle });

export const videoConfidenceOrder = ['high', 'possible', 'low', 'mismatch'];

export function rankExerciseVideo(exercise, aliases, candidate) {
  const names = [...new Set([exercise.name, ...aliases].map(normalize).filter(Boolean))];
  const title = normalize(candidate.title);
  const description = normalize(candidate.description);
  const catalogDetails = normalize([exercise.description, ...(exercise.instructions || [])].filter(Boolean).join(' '));
  const catalogEquipment = normalize(exercise.equipmentGroup);
  const namedEquipment = gearIn(names.join(' '));
  const expectedEquipment = namedEquipment.length ? namedEquipment
    : catalogEquipment === 'machines cables' ? ['machine', 'smith machine', 'cable']
    : [...new Set([...gearIn(catalogEquipment), ...gearIn(catalogDetails)])];
  const titleEquipment = gearIn(title);
  const conflicts = expectedEquipment.length && titleEquipment.length
    && titleEquipment.every(gear => !expectedEquipment.includes(gear));
  const expectedMovement = movements.filter(movement => names.some(name => contains(name, movement)));
  const titleMovement = movements.filter(movement => contains(title, movement));
  const exact = names.find(name => contains(title, name));
  const descriptionMatch = names.some(name => contains(description, name));
  const comparesVariations = /\b(?:vs|versus|comparison|compared)\b/.test(title);
  const conflictingVariation = qualifiers.map(group => {
    const required = group.filter(term => names.some(name => contains(name, term)));
    return required.length && !required.some(term => contains(title, term))
      ? group.find(term => !required.includes(term) && contains(title, term)) : undefined;
  }).find(Boolean);

  if (names.includes('arm swing') && titleEquipment.includes('sandbag') && titleMovement.includes('lunge')) {
    return result('mismatch', 'The clip demonstrates a loaded sandbag lunge and single-arm swing shuffle rather than the arm-swing warm-up.');
  }
  if (names.includes('reverse plank')) {
    if (contains(title, 'leg lift')) return result('mismatch', 'The title adds a leg lift to the reverse plank.');
    if (/forearm.supported hold/i.test(candidate.evidence || '') || contains(title, 'forearm')) {
      return result('mismatch', 'The lead uses forearm support rather than the straight-arm hold.');
    }
  }
  if (conflicts && !comparesVariations) {
    return result('mismatch', 'Title specifies ' + titleEquipment.join(', ') + '. The exercise calls for ' + expectedEquipment.join(', ') + '.');
  }
  if (conflictingVariation && !comparesVariations) {
    return result('mismatch', 'Title specifies a different variation (' + conflictingVariation + ').');
  }
  if (!exact && !descriptionMatch && expectedMovement.length && titleMovement.length &&
      !titleMovement.some(movement => expectedMovement.includes(movement))) {
    return result('mismatch', 'Title describes ' + titleMovement.join(', ') + ' while the exercise requires ' + expectedMovement.join(', ') + '.');
  }
  if (routineCue.test(title) || comparesVariations || (exact && titleMovement.some(movement => !expectedMovement.includes(movement)))) {
    return result(exact || descriptionMatch ? 'possible' : 'low', 'The title describes a routine, comparison or additional movement. Isolate and verify the required exercise.');
  }
  if (exact) {
    if (/vertical|square short.form/i.test(candidate.evidence || '')) {
      return result('possible', 'The title names the exercise. Earlier review left the standard-video format unverified.');
    }
    const extraVariation = [...qualifiers.flat(), 'leg lift', 'pause', 'alternate', 'opposite', 'same side', 'one side', 'bench', 'resisted', 'straight knee', 'hold', 'wall sit', 'arms straight', 'tip toes', 'tiptoes', 'no full stand'].find(term => contains(title, term) && !names.some(name => contains(name, term)));
    if (extraVariation || titleEquipment.some(gear => !expectedEquipment.includes(gear))) {
      return result('possible', 'Title names the exercise and adds a variation or equipment cue that needs checking.');
    }
    if (expectedEquipment.some(gear => gear !== 'bodyweight') &&
        !expectedEquipment.some(gear => titleEquipment.includes(gear))) {
      return result('possible', 'Title names the exercise. The required equipment is not explicit in the title.');
    }
    return result('high', 'Title names the canonical exercise or a catalog alias with no conflicting equipment or variation cue.', String(candidate.title || '').split('|').some(part => names.includes(normalize(part))));
  }
  const sharesMovement = titleMovement.some(movement => expectedMovement.includes(movement));
  if (descriptionMatch || sharesMovement) {
    return result('possible', descriptionMatch ? 'The description mentions the exercise. The title does not identify an exact demonstration.'
      : 'The title names a related movement. Check the exact exercise and variation.');
  }
  return result('low', 'Available title and description do not establish this exercise.');
}

export function publisherTieBreak(channel) {
  return Number(approvedPublisherCue.test(channel));
}
