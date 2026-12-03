import { canonicalExerciseKey, canonicalExerciseName } from './exercise-identity.mjs';

export const homeCategories = ['Upper Body','Chest & Back','Legs','Shoulders & Arms'];
export const homeEquipment = ['No equipment','Dumbbells','Adjustable dumbbells','Resistance bands','Exercise mat','Chair','Bench','Pull-up bar','Other household equipment'];

export function selectHomeExercises(items, category, gear, cardioWarm) {
  const bodyCategory=category==='Legs'?'Lower Body':category;
  const available=items.filter(x=>x.category===bodyCategory||x.category==='Common full-body warm-up & cool-down library');
  const household=/bodyweight|push-up|pushup|squat|lunge|plank|bridge|raise|hold|march|step-up|crunch|burpee|mountain climber|bear crawl|donkey kick|fire hydrant|calf raise|hinge|glute|wall sit|hip thrust|good morning|dead bug|bird dog|cat-cow|stretch|arm circle|shoulder roll|mobility|open book|child.s pose|superman|snow angel|inverted row|doorway row|chair dip|floor press/i;
  const machine=/barbell|cable|smith|machine|leg press|pec deck|lat pulldown|elliptical/i;
  const allowed=(x)=>{const n=x.name;if(machine.test(n))return false;if(/dumbbell/i.test(n)&&!(/dumbbell/i.test(gear)))return false;if(/band/i.test(n)&&!(/band/i.test(gear)))return false;if(/pull-up bar|chin-up|hanging/i.test(n)&&gear!=='Pull-up bar')return false;if(/bench/i.test(n)&&gear!=='Bench'&&gear!=='Dumbbells'&&gear!=='Adjustable dumbbells')return false;if(/chair/i.test(n)&&gear!=='Chair')return false;return household.test(n)||(/dumbbell/i.test(n)&&/dumbbell/i.test(gear))||(/band/i.test(n)&&/band/i.test(gear))};
  const eligible=available.filter(allowed);
  const select=(phase,count)=>{const pool=[...new Map(eligible.filter(x=>x.phase===phase).map(x=>[canonicalExerciseKey(x.name),{...x,name:canonicalExerciseName(x.name)}])).values()];if(pool.length<=count)return pool;const stride=pool.length/count;return Array.from({length:count},(_,i)=>pool[Math.floor(i*stride)])};
  const warm=select('warm-up',cardioWarm?3:4),main=select('workout',8),stretch=select('stretch',3);
  return {warm, main, stretch};
}
