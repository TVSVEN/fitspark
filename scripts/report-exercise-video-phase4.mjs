import {readFile,writeFile} from 'node:fs/promises';
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const report=await read('reports/exercise-video-coverage.json');
const priority=await read('tmp/video-browser/phase3-priorities.json');
const sessionInput=await read(process.argv[2]||'tmp/video-browser/phase4-sessions.json');
const db=(await read('data/exercise-video-db.json')).byName;
const key=name=>name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const csv=async(path,rows)=>{
 const fields=Object.keys(rows[0]||{exerciseName:null});
 const quote=x=>`"${String(x??'').replaceAll('"','""')}"`;
 await writeFile(path,[fields.map(quote).join(','),...rows.map(r=>fields.map(k=>quote(r[k])).join(','))].join('\n')+'\n');
};
const single=[...new Map(report.exercises.map(r=>[key(r.exerciseName),r])).values()];
const assigned=new Map(single.filter(x=>x.videoId).map(r=>[key(r.exerciseName),r]));
const samples=Object.entries(sessionInput).map(([session,items])=>({session,total:items.length,
  assigned:items.filter(x=>assigned.has(key(x.name))).length,
  missing:items.filter(x=>!assigned.has(key(x.name))).map(x=>x.name).join(' | ')}));
await csv('reports/exercise-video-workout-priorities.csv',samples);
const catalogNames=new Set(report.exercises.map(r=>key(r.exerciseName)));
const queue=single.filter(r=>r.missingVideo&&priority[r.exerciseName]?.searchQueued)
  .map(r=>({exerciseName:r.exerciseName,phase:(db[key(r.exerciseName)]?.exercisePhases||[r.phase]).join(' / '),
    equipment:r.equipment,savedPlan:priority[r.exerciseName]?.savedPlan||0,
    requestedViews:samples.filter(p=>p.missing.split(' | ').includes(r.exerciseName)).map(p=>p.session).join(' | '),
    nextSearchAt:priority[r.exerciseName]?.nextSearchAt,query:priority[r.exerciseName]?.searchQuery}));
const weight=row=>row.savedPlan*11+(priority[row.exerciseName]?.generatedPlan||0)+(priority[row.exerciseName]?.homeWorkout||0);
const requestedOrder=['Training Wed','Training Fri','Training Mon','Home Shoulders & Arms','Home Legs','Home Chest & Back','Home Upper Body'];
const firstRequested = row => requestedOrder.findIndex(view=>row.requestedViews.split(' | ').includes(view));
const queueRank = row => firstRequested(row) < 0 ? requestedOrder.length : firstRequested(row);
queue.sort((a,b)=>queueRank(a)-queueRank(b)||weight(b)-weight(a)||a.exerciseName.localeCompare(b.exerciseName));
await csv('reports/exercise-video-search-queue.csv',queue);
const checks=['exactExerciseMatch','equipmentVariation','technique','humanInstructor','professionalInstructor','notAIGenerated','notShortForm','instructorFaceVisible','bodyMovementVisible','spokenEnglish','backgroundMusic','noPromotionalContent','audioVisualQuality'];
const quality=single.filter(r=>r.videoId).map(r=>{
 const entry=db[key(r.exerciseName)], maximum=entry?.exercisePhases?.includes('warm-up')?45:60;
 const duration=r.liveMetadata?.durationSeconds??entry?.durationSeconds;
 const reviewed=entry?.candidateReviews?.[r.videoId]?.checks;
 return {exerciseName:r.exerciseName,videoId:r.videoId,status:r.verificationStatus,durationSeconds:duration,
  durationCheck:typeof duration==='number'?(duration>=30&&duration<=maximum?'pass':'fail'):'pending',
  embedPlayback:r.playbackStatus==='browser-playback-verified'?'pass':'pending',
  ...Object.fromEntries(checks.map(check=>[check,reviewed?.[check]===true?'pass':reviewed?.[check]===false?'fail':'pending']))};
});
await csv('reports/exercise-video-professional-checks.csv',quality);
const duplicatePairs=[
 ['Bodyweight Squat','Bodyweight Squats','Potential equivalent. Confirm both catalog entries mean an unweighted squat. A shared professional demo must meet the warm-up range where applicable.'],
 ['Bodyweight Squat','Air Squat','Potential equivalent. Confirm identical unweighted setup and depth.'],
 ['Dynamic Hamstring Sweep','Dynamic Hamstring Sweeps','Singular/plural naming. Confirm the same dynamic sweep and phase before sharing.'],
 ['Farmer’s Carry','Farmer’s Walk','Potential equivalent when both use a load in each hand. A one-sided suitcase carry is a separate variation.'],
 ['Pistol Squat','Assisted Pistol Squat','Keep distinct. The assisted version uses support.'],
 ['Standing Forward Fold','Seated Forward Fold','Keep distinct. Starting position and technique differ.'],
 ['Wall Push-ups','Push-ups','Keep distinct. Support surface and angle differ.'],
 ['Cable Reverse Fly','Reverse Pec Deck','Keep distinct. Equipment and force path differ.'],
 ['Seated Figure-Four Stretch','Lying Figure-Four Stretch','Keep distinct. Starting position differs.']
];
const byName=new Map();for(const row of report.exercises){const k=key(row.exerciseName);if(!byName.has(k))byName.set(k,[]);byName.get(k).push(row);}
const entries=(name)=>byName.get(key(name))||[];
const singularTokens = new Map([
  ['squats','squat'],['lunges','lunge'],['raises','raise'],['stretches','stretch'],
  ['curls','curl'],['presses','press'],['swings','swing'],['walks','walk'],['holds','hold'],
  ['rotations','rotation'],['circles','circle'],['extensions','extension'],['rows','row'],
  ['pushups','pushup'],['pullups','pullup'],['jumps','jump'],['ups','up']
]);
const aliasesBySignature = new Map();
for(const rows of byName.values()){
  const name=rows[0].exerciseName;
  const signature=key(name).split(' ').map(word=>singularTokens.get(word)||word).join(' ');
  if(!aliasesBySignature.has(signature))aliasesBySignature.set(signature,[]);
  aliasesBySignature.get(signature).push(name);
}
const listedPairs = new Set(duplicatePairs.map(([a,b])=>[key(a),key(b)].sort().join('|')));
for(const names of aliasesBySignature.values())for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){
  const a=names[i],b=names[j],pair=[key(a),key(b)].sort().join('|');
  if(listedPairs.has(pair))continue;
  duplicatePairs.push([a,b,'Pluralization candidate. Share only if the catalog equipment, phase and demonstrated technique agree.']);
  listedPairs.add(pair);
}
const fields=(rows,property)=>[...new Set(rows.map(r=>r[property]))].join(' / ');
await csv('reports/exercise-video-equivalents.csv',[
 ...[...byName.values()].filter(rows=>rows.length>1).map(rows=>({nameA:rows[0].exerciseName,nameB:rows[0].exerciseName,
  entryCount:rows.length,equipmentA:fields(rows,'equipment'),equipmentB:fields(rows,'equipment'),phasesA:fields(rows,'phase'),phasesB:fields(rows,'phase'),
  decision:'Existing repeated name. Check equipment and phase values across entries before treating them as interchangeable.'})),
 ...duplicatePairs.filter(([a,b])=>catalogNames.has(key(a))&&catalogNames.has(key(b))).map(([a,b,decision])=>({
  nameA:a,nameB:b,entryCount:entries(a).length+entries(b).length,equipmentA:fields(entries(a),'equipment'),equipmentB:fields(entries(b),'equipment'),phasesA:fields(entries(a),'phase'),phasesB:fields(entries(b),'phase'),decision
 }))
]);
console.log(JSON.stringify({samples,queue:queue.length,quality:quality.length,durationFailures:quality.filter(x=>x.durationCheck==='fail').length,repeatedNames:[...byName.values()].filter(x=>x.length>1).length,crossNamePairs:duplicatePairs.filter(([a,b])=>catalogNames.has(key(a))&&catalogNames.has(key(b))).length},null,2));
