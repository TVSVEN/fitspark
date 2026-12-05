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

export function selectHomeExercises(items, category, gear, cardioWarm) {
  const bodyCategory=category==='Legs'?'Lower Body':category;
  const eligible=items.filter(x=>(x.category===bodyCategory || x.category===category ||
    x.category==='Common full-body warm-up & cool-down library') && homeExerciseAllowed(x, gear));
  const select=(phase,count)=>{
    const pool=[...new Map(eligible.filter(x=>x.phase===phase).map(x=>[canonicalExerciseKey(x.name),{...x,name:canonicalExerciseName(x.name)}])).values()];
    if(pool.length<=count)return pool;
    const backed=pool.filter(item=>item.hasDemonstration);
    const spread = (options, target) => Array.from({length: target}, (_, i) => options[Math.floor(i * options.length / target)]);
    if (backed.length >= count) return spread(backed, count);
    return [...backed, ...spread(pool.filter(item => !item.hasDemonstration), count - backed.length)];
  };
  const warm=select('warm-up',cardioWarm?3:4),main=select('workout',8),stretch=select('stretch',3);
  return {warm, main, stretch};
}
