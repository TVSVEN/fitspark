import { canonicalExerciseKey, canonicalExerciseName } from './exercise-identity.mjs';

export const homeCategories = ['Upper Body','Chest & Back','Lower Body','Legs','Shoulders & Arms'];
export const homeEquipment = ['No equipment','Dumbbells','Adjustable dumbbells','Resistance bands','Exercise mat','Chair','Bench','Pull-up bar','Other household equipment'];

export function homeExerciseAllowed(x, equipment) {
  const gear = Array.isArray(equipment) ? equipment.join(', ') : equipment || '';
  const household=/bodyweight|push-up|pushup|squat|lunge|plank|bridge|raise|hold|march|step-up|crunch|burpee|mountain climber|bear crawl|donkey kick|fire hydrant|calf raise|hinge|glute|wall sit|hip thrust|good morning|dead bug|bird dog|cat-cow|stretch|arm circle|shoulder roll|mobility|open book|child.s pose|superman|snow angel|inverted row|doorway row|chair dip|floor press/i;
  const machine=/barbell|cable|smith|machine|leg press|pec deck|lat pulldown|elliptical/i;
  const name = `${x.name} ${x.equipmentGroup || ''}`;
  if (machine.test(name) || /kettlebell|weighted|medicine ball|weight plate|trx|treadmill|rower|bosu/i.test(name)) return false;
  const requirements = [[/dumbbell/i,/dumbbell/i],[/\bbands?\b|banded/i,/band/i],
    [/pull[ -]?up|chin[ -]?up|hanging|inverted row/i,/pull-up/i],[/bench/i,/bench/i],
    [/chair/i,/chair/i],[/step-up|step platform|doorway row/i,/other household/i]];
  if (requirements.some(([movement, available]) => movement.test(name) && !available.test(gear))) return false;
  return household.test(name) || requirements.some(([movement]) => movement.test(name));
}

// Home-only rules: ambiguous movements are excluded rather than guessing equipment.
export function homeRequirements(item) {
  const n=canonicalExerciseName(item.name).toLowerCase().replace(/[–—]/g,'-');
  const g=item.equipmentGroup||'';
  if (/barbell|\bez[ -]bar|cable|machine|smith|kettlebell|medicine ball|weight plate|weighted|trx|treadmill|elliptical|landmine|stability ball|assisted|parallel bar|inverted row|australian pull|doorway row|nordic|preacher|spider curl|rack|bosu/i.test(n+' '+g)) return null;
  const r=new Set();
  if (/dumbbell|hammer curl|concentration curl|zottman curl|renegade row|goblet squat/i.test(n)||g==='Dumbbells') r.add('Dumbbells');
  if (/\bband(?:s|ed)?\b/i.test(n)) r.add('Resistance bands');
  if (/pull[ -]?ups?|chin[ -]?ups?|hanging|towel hang/i.test(n)) r.add('Pull-up bar');
  if (/bench|incline|decline|chest.supported|bulgarian|step[ -]?ups?|box squat|elevated pike|dumbbell pullover|single-arm dumbbell row/i.test(n)) r.add('Bench');
  if (/chair/i.test(n)) r.add('Chair');
  if (/towel/i.test(n)) return null; // household item and setup are not specified by the dropdown
  if (/renegade row/i.test(n)) r.add('Dumbbells');
  if (/seated/i.test(n)&&r.has('Dumbbells')) r.add('Chair');
  if (/face pull|external rotations|internal rotations|resistance band rows/i.test(n)&&r.has('Resistance bands')) return null; // anchor not confirmed
  if (/\b(?:bench press|floor press|overhead press|military press|push press|front squat|back squat|deadlift|good morning|dips|curl|fly|raise|extension|row|press)\b/i.test(n)&&!r.size && !/^(?:prone [ytw](?:-t-w)? raises|standing calf raise|single-leg calf raise|calf raises?|toe raises|tibialis raises|calf raise pulses|bent-knee calf raise|straight-leg calf raise|bird dog|wall push-ups)$/i.test(n) && item.phase==='workout') return null;
  if(r.size) {
    if (/bench press|box squat with weight|towel hang|step-up jumps/i.test(n) && !/dumbbell/i.test(n)) return null;
    if (r.has('Dumbbells') && !/dumbbell|hammer curl|concentration curl|zottman curl|renegade row|goblet squat/i.test(n)) return null;
    return [...r];
  }
  const floor=/plank|bridge|crunch|dead bug|bird dog|cat-cow|child.s pose|superman|snow angel|prone|lying|supine|cobra|sphinx|happy baby|pigeon|frog stretch|open book|thread the needle|downward dog|mountain climber|bear crawl|donkey kick|fire hydrant|push-ups?|push-up hold|pike-to-push-up|swimmers|clamshell/i;
  if(item.phase==='workout') {
    if (/^(?:(?:standard|wide(?:-grip)?|diamond|close-grip|knee|wall|slow tempo|pause|staggered|narrow|spiderman|hindu|pike) )?push-ups?$|^(?:bodyweight|air|deep|sumo|wide-stance|narrow-stance|tempo|pause|cossack|split) squats?$|^(?:forward|reverse|walking|alternating|stationary|lateral|curtsy|cross-back|diagonal|step-back|split) lunges?$|^(?:glute bridge(?: march)?|single-leg glute bridge|bird dog|superman(?: hold| pulses)?|reverse snow angels|prone [ytw](?:-t-w)? raises|swimmers|reverse plank(?: leg lift)?|plank shoulder taps|shoulder taps|commando plank|high-to-low plank|up-down plank|wall sit|squat pulse|lunge pulse|hip hinge|single-leg hip hinge|standing calf raise|single-leg calf raise|calf raise pulses|bent-knee calf raise|straight-leg calf raise|tibialis raises|toe raises|push-up hold|bottom push-up hold|pike-to-push-up)$/i.test(n)) return [];
    return null;
  }
  if (/couch|heel drop|pass-through|hanging|light (?:biceps curl|triceps extension)|seated figure-four|seated shoulder stretch|seated hamstring|pec minor|pec major/i.test(n)) return null;
  if (floor.test(n)||/stretch|circles|rotations|swings|rolls|reach|march|jogging in place|high knees|butt kicks|jumping jacks|side steps|shuffle|lunges|squats|squat pulses|inchworm|wall slides|scapular retractions|chest openers?|torso twists|side bends|quad pull walk|walking toe touches|wrist flexion|90\/90|shoulder shrugs/i.test(n)) return [];
  return null;
}
export function selectHomeExercises(items, category, gear, cardioWarm, options={}) {
  const bodyCategory=category==='Legs'?'Lower Body':category;
  const selected=gear==='Adjustable dumbbells'?'Dumbbells':gear;
  const available=new Set((Array.isArray(selected)?selected:[selected]).map(x=>x==='Adjustable dumbbells'?'Dumbbells':x));
  const beginner=/can.t catch|off fitness/i.test(options.fitnessLevel||'');
  const eligible=items.filter(x=> (x.category===bodyCategory || x.category===category || (x.phase!=='workout'&&x.category==='Common full-body warm-up & cool-down library')) && (!beginner||!/advanced|plyometric|jump|explosive|handstand|deadlift|pistol|archer|clap|negative pull|chin-up|pull-up/i.test(x.name)) ).map(x=>({x,r:homeRequirements(x)})).filter(({r})=>r!==null&&r.every(v=>available.has(v)));
  const select=(phase,count)=>{
    const pool=[...new Map(eligible.filter(({x,r})=>x.phase===phase && (phase!=='workout'||(available.has('No equipment')?r.length===0:available.has('Exercise mat')?r.length===0&&/plank|bridge|bird dog|superman|prone|snow angel|swimmers|push-up|pushups/i.test(x.name):r.length>0))).map(({x})=>[canonicalExerciseKey(x.name),{...x,name:canonicalExerciseName(x.name)}])).values()];
    const backed=pool.filter(x=>x.hasDemonstration!==false);
    if(backed.length<=count)return backed;
    return Array.from({length:count},(_,i)=>backed[Math.floor(i*backed.length/count)]);
  };
  return {warm:select('warm-up',cardioWarm?3:4),main:select('workout',8),stretch:select('stretch',3)};
}
