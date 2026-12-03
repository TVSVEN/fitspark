import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const report=await read('reports/exercise-video-coverage.json');
const db=await read('data/exercise-video-db.json');
const admin=await read(process.argv[2] || 'tmp/video-browser/phase5-protected-export.json');
const sessions=await read(process.argv[3] || 'tmp/video-browser/phase4-sessions.json');
const key=name=>name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const unique=[...new Map(report.exercises.map(row=>[key(row.exerciseName),row])).values()];
const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
async function csv(name,rows){
  assert(rows.length, name+' is empty');
  const fields=Object.keys(rows[0]);
  await writeFile('reports/'+name+'.csv',[fields.map(quote).join(','),...rows.map(r=>fields.map(k=>quote(r[k])).join(','))].join('\n')+'\n');
}
const weight=name=>{
  const p=admin[name]||{};
  return (p.savedPlan||0)*11+(p.generatedPlan||0)+(p.homeWorkout||0);
};
const ordered=[...unique].sort((a,b)=>weight(b.exerciseName)-weight(a.exerciseName)||a.exerciseName.localeCompare(b.exerciseName));
const missing=ordered.filter(r=>r.missingVideo);
assert(missing.every(r=>['archive-motion','saved-motion','search-queue'].includes(admin[r.exerciseName]?.recoveryQueue)));
const human=missing.flatMap(({exerciseName})=>{
  const p=admin[exerciseName];
  return p.candidateVideos.filter(c=>p.pendingCandidateIds.includes(c.videoId)).map(c=>({
    exerciseName,priority:weight(exerciseName),queue:c.archived?'archive-motion':'saved-motion',videoId:c.videoId,
    title:c.title,videoUrl:c.watchUrl,reviewStatus:'Human review required',
    remainingChecks:'Watch complete repetitions and verify setup, equipment, variation and technique.'
  }));
});
await csv('exercise-video-human-motion-queue',human);
const queue=missing.filter(r=>admin[r.exerciseName].searchQueued).map(({exerciseName,equipment})=>({
  exerciseName,priority:weight(exerciseName),equipment,phase:db.byName[key(exerciseName)].exercisePhases.join(' / '),
  nextSearchAt:admin[exerciseName].nextSearchAt,query:admin[exerciseName].searchQuery
}));
await csv('exercise-video-search-queue',queue);
const replacements=ordered.filter(r=>r.professionalQueue==='professional-replacement').map(({exerciseName,videoUrl})=>{
  const r=db.byName[key(exerciseName)],p=admin[exerciseName];
  return {exerciseName,priority:weight(exerciseName),phases:r.exercisePhases.join(' / '),currentVideo:videoUrl,
    durationSeconds:r.currentVideo?.durationSeconds??r.durationSeconds,requiredDurationSeconds:'30-'+r.phaseDurationMaxSeconds,
    failedRequirements:'Professional phase duration',searchStatus:p.pendingCandidateIds.length?'Saved alternatives available':'Replacement sourcing pending',
    candidateAlternatives:p.candidateVideos.filter(v=>p.pendingCandidateIds.includes(v.videoId)).map(v=>v.watchUrl).join(' | '),
    reviewStatus:'Legacy retained; professional replacement pending'};
});
await csv('exercise-video-professional-replacements',replacements);
const checks=['exactExerciseMatch','equipmentVariation','durationAppropriate','humanInstructor','professionalInstructor',
  'notAIGenerated','notShortForm','instructorFaceVisible','bodyMovementVisible','spokenEnglish','backgroundMusic',
  'noPromotionalContent','technique','audioVisualQuality','embedPlayback'];
const quality=ordered.filter(r=>r.videoId).map(row=>{
  const r=db.byName[key(row.exerciseName)],duration=r.currentVideo?.durationSeconds??r.durationSeconds;
  const findings={...r.candidateReviews?.[row.videoId]?.checks,...r.reviewDrafts?.[row.videoId]};
  if(Number.isFinite(duration)) findings.durationAppropriate=duration>=30&&duration<=r.phaseDurationMaxSeconds;
  if(row.playbackStatus==='browser-playback-verified') findings.embedPlayback=true;
  return {exerciseName:row.exerciseName,videoId:row.videoId,durationSeconds:duration,status:row.verificationStatus,
    ...Object.fromEntries(checks.map(check=>[check,findings[check]===true?'pass':findings[check]===false?'fail':'pending']))};
});
await csv('exercise-video-professional-checks',quality);
await csv('exercise-video-equivalence-decisions',db.equivalenceReviews);
const assigned=new Set(unique.filter(r=>r.videoId).map(r=>key(r.exerciseName)));
const workout=Object.entries(sessions).map(([session,slots])=>{
 const gaps=slots.filter(slot=>!assigned.has(key(slot.name)));
 return {session,total:slots.length,assigned:slots.length-gaps.length,missing:gaps.map(slot=>slot.name).join(' | ')};
});
await csv('exercise-video-workout-priorities',workout);
console.log(JSON.stringify({missing:missing.length,archiveCandidates:human.filter(r=>r.queue==='archive-motion').length,
  humanCandidates:human.length,searchQueue:queue.length,replacements:replacements.length,workout},null,2));
