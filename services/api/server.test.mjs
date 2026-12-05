import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { assessReadiness, trainingGuidance } from './training-guidance.mjs';
import { localDate, weekOf, shiftDate } from './workout-calendar.mjs';
import { createYouTubeVideoFinder, exerciseVideoCandidatePriority, exerciseVideoDurationRange, exerciseVideoMatchScore, exerciseVideoSearchQuery, redactVideoDescriptionContacts, youtubeDurationSeconds } from './exercise-videos.mjs';

test('exercise video duration limits follow all applicable phases',()=>{
  assert.deepEqual(exerciseVideoDurationRange(['Warm-up']),{minSeconds:30,maxSeconds:45,phases:['warm-up']});
  assert.deepEqual(exerciseVideoDurationRange(['Workout']),{minSeconds:30,maxSeconds:90,phases:['workout']});
  assert.deepEqual(exerciseVideoDurationRange(['Workout','Stretch / cool-down']),{minSeconds:30,maxSeconds:60,phases:['workout','stretch']});
  assert.deepEqual(exerciseVideoDurationRange(['Warm-up','Workout']),{minSeconds:30,maxSeconds:45,phases:['warm-up','workout']});
  assert.equal(youtubeDurationSeconds('PT1M'),60);
  assert.equal(youtubeDurationSeconds('PT'),null);
  assert.ok(exerciseVideoCandidatePriority('ACE Fitness','Proper form: Arm Circles')>exerciseVideoCandidatePriority('Unknown Channel','Arm Circles'));
});

const project = fileURLToPath(new URL('../../', import.meta.url));
test('video discovery reuses preferred-channel uploads and excludes rejected clips before spending a search slot',async()=>{
  const calls=[];
  const channel='UC'+'a'.repeat(22), videoId='12345678901';
  const exercise={name:'Commando Plank',phases:['workout'],durationMaxSeconds:90};
  const finder=createYouTubeVideoFinder({
    apiKey:'fixture-key',trustedChannelIds:[channel],beforeSearch:()=>calls.push('reserve'),
    fetchImpl:async url=>{
      const type=url.pathname.split('/').at(-1);
      calls.push(type);
      const items={
        channels:[{contentDetails:{relatedPlaylists:{uploads:'fixture-uploads'}}}],
        playlistItems:[{snippet:{title:'Up down plank'},contentDetails:{videoId}}],
        videos:[{id:videoId,snippet:{title:'Up down plank',channelId:channel},
          contentDetails:{duration:'PT75S',definition:'hd'},status:{embeddable:true,privacyStatus:'public'}}],
        search:[{id:{videoId}}]
      }[type];
      return new Response(JSON.stringify({items}));
    }
  });
  const first=await finder.find([exercise]);
  assert.equal(first.candidates[exercise.name][0].videoId,videoId);
  assert.deepEqual(calls,['channels','playlistItems','videos']);
  const retry={...exercise,searchStrategy:'instructional',excludedVideoIds:[videoId]};
  assert.notEqual(exerciseVideoSearchQuery(retry),exerciseVideoSearchQuery(exercise));
  assert.deepEqual((await finder.find([retry])).candidates[exercise.name],[]);
  assert.deepEqual(calls,['channels','playlistItems','videos','reserve','search']);
});

async function freePort() {
  const s=createServer(); await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve)); const p=s.address().port; await new Promise(resolve=>s.close(resolve)); return p;
}
async function startApp(t,extraEnv={},archive,searchRequests,initialDate) {
  const port=await freePort();const dataDir=await mkdtemp(join(tmpdir(),'fitspark-api-'));
  if (archive) await writeFile(join(dataDir, 'exercise-video-archive.json'), JSON.stringify(archive));
  if (searchRequests != null) {
    const day = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    await writeFile(join(dataDir, 'youtube-quota.json'), JSON.stringify({day,searchRequests}));
  }
  const clockPath=join(dataDir,'clock.txt');
  const setClock=value=>writeFile(clockPath,value);
  const preload=[];
  if(initialDate) {
    await setClock(initialDate);
    const module=join(dataDir,'clock.mjs');
    await writeFile(module,`import { readFileSync } from 'node:fs';
      const OriginalDate=Date, clock=()=>OriginalDate.parse(readFileSync(${JSON.stringify(clockPath)},'utf8'));
      globalThis.Date=class extends OriginalDate { constructor(...args){ super(...(args.length?args:[clock()])); } static now(){return clock();} };`);
    preload.push('--import',pathToFileURL(module).href);
  }
  const base=`http://127.0.0.1:${port}`;
  let child;
  const launch=async()=>{
    child=spawn(process.execPath,[...preload,'services/api/server.mjs'],{cwd:project,env:{...process.env,PORT:String(port),FITSPARK_DATA_DIR:dataDir,FITSPARK_DISABLE_LOCAL_ENV:'1',...extraEnv},stdio:['ignore','pipe','pipe']});
    let output='',ready=false;
    child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
    for(let i=0;i<100&&!ready;i++){if(child.exitCode!==null)break;try{const r=await fetch(`${base}/api/health`);ready=r.ok}catch{}if(!ready)await delay(50)}
    assert.ok(ready,`Server failed to start: ${output}`);
  };
  const stop=async()=>{
    if(!child||child.exitCode!==null||child.signalCode)return;
    const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
  };
  t.after(async()=>{await stop();await rm(dataDir,{recursive:true,force:true})});
  await launch();
  return {base,child,setClock,restart:async()=>{await stop();await launch();}};
}
async function startYouTubeMock(t){
  const counts={search:0,videos:0,queries:[],mode:'normal'};
  const server=createHttpServer((req,res)=>{const url=new URL(req.url,'http://localhost');res.setHeader('content-type','application/json');if(url.pathname==='/youtube/v3/search'){counts.search++;counts.queries.push(url.searchParams.get('q')); if (counts.mode==='failure') {res.writeHead(503);res.end('{}');return} if (counts.mode==='empty') {res.end('{"items":[]}');return} res.end(JSON.stringify({items:[{id:{videoId:'AbCdEfGhI12'},snippet:{title:'Arm Circles Forward Exercise Demonstration',channelTitle:'Fitness Demo',thumbnails:{high:{url:'https://i.ytimg.com/vi/AbCdEfGhI12/hqdefault.jpg'}}}},{id:{videoId:'Short123456'},snippet:{title:'Arm Circles Forward 5 second short'}},{id:{videoId:'Long1234567'},snippet:{title:'Arm Circles Forward long tutorial'}},{id:{videoId:'ZyXwVuTsR98'},snippet:{title:'Leg Press Exercise Demo',channelTitle:'Gym Demo'}}]}));return}if(url.pathname==='/youtube/v3/videos'){counts.videos++;res.end(JSON.stringify({items:[{id:'AbCdEfGhI12',status:{embeddable:true,privacyStatus:'public'},snippet:{title:'Arm Circles Forward Exercise Demonstration',channelTitle:'Fitness Demo',publishedAt:'2025-01-01T00:00:00Z',defaultAudioLanguage:'en',thumbnails:{high:{url:'https://i.ytimg.com/vi/AbCdEfGhI12/hqdefault.jpg'}}},contentDetails:{duration:'PT45S',caption:'true',definition:'hd'}},{id:'Replace001A',status:{embeddable:true,privacyStatus:'public'},snippet:{title:'Arm Circles Forward Proper Form',channelTitle:'Second Instructor'},contentDetails:{duration:'PT40S',definition:'hd'}},{id:'Short123456',status:{embeddable:true,privacyStatus:'public'},snippet:{title:'Arm Circles Forward 5 second short'},contentDetails:{duration:'PT5S'}},{id:'Long1234567',status:{embeddable:true,privacyStatus:'public'},snippet:{title:'Arm Circles Forward long tutorial'},contentDetails:{duration:'PT121S'}},{id:'ZyXwVuTsR98',status:{embeddable:false,privacyStatus:'public'},snippet:{title:'Leg Press Exercise Demo',channelTitle:'Gym Demo'}}]}));return}res.writeHead(404);res.end('{}')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();
  t.after(async()=>new Promise(resolve=>server.close(resolve)));
  return {url:`http://127.0.0.1:${address.port}/youtube/v3`,counts};
}
async function startGoogleMapsMock(t){
  const server=createHttpServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>{const url=new URL(req.url,'http://localhost');res.setHeader('content-type','application/json');if(url.pathname==='/nominatim/search'){res.end(JSON.stringify([{lat:'12.96',lon:'77.75',display_name:'Whitefield, Bengaluru, Karnataka, India',address:{suburb:'Whitefield',city:'Bengaluru',postcode:'560066'}}]));return}if(url.pathname==='/places:searchText'){const request=JSON.parse(raw||'{}');if(request.pageToken)res.end(JSON.stringify({places:[{id:'gym-2',displayName:{text:'Independent Strength'},formattedAddress:'Whitefield, Bengaluru',location:{latitude:12.97,longitude:77.72},rating:4.4,userRatingCount:61}]}));else res.end(JSON.stringify({places:[{id:'gym-1',displayName:{text:'Fitness Chain'},formattedAddress:'Whitefield, Bengaluru',location:{latitude:12.96,longitude:77.75},rating:4.6,userRatingCount:230}],nextPageToken:'next-page'}));return}if(url.pathname==='/routes:computeRoutes'){res.end(JSON.stringify({routes:[{distanceMeters:8200,duration:'700s'}]}));return}res.writeHead(404);res.end('{}')})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();t.after(async()=>new Promise(resolve=>server.close(resolve)));return `http://127.0.0.1:${address.port}`;
}
async function json(base,path,{method='GET',body,cookie,headers={}}={}) {
  const response=await fetch(base+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...(method!=='GET'?{origin:base}:{}),...headers},body:body?JSON.stringify(body):undefined});
  return {response,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const registration=(email,fullName='Test User')=>({fullName,email,password:'correct-horse-battery'});

test('calendar dates use local Monday boundaries across daylight saving changes',()=>{
  const zone='America/New_York';
  assert.equal(weekOf(localDate(new Date('2026-03-09T03:59:59Z'),zone)),'2026-03-02');
  assert.equal(weekOf(localDate(new Date('2026-03-09T04:00:00Z'),zone)),'2026-03-09');
  assert.equal(shiftDate('2026-12-31',1),'2027-01-01');
});

test('dated schedules isolate weeks and users across local midnight, moves and login', async t=>{
  const {base,setClock,restart}=await startApp(t,{},undefined,undefined,'2026-12-28T12:00:00Z');
  const zone='Asia/Kolkata';
  const call=(path,options={})=>json(base,`${path}${path.includes('?')?'&':'?'}tz=${encodeURIComponent(zone)}`,options);
  const account=registration('calendar@example.test');
  let cookie=(await call('/api/auth/register',{method:'POST',body:account})).cookie;
  const other=(await call('/api/auth/register',{method:'POST',body:registration('calendar-other@example.test')})).cookie;
  const assessment={gender:'Female',age:22,weightKg:62,heightFeet:5,heightInches:4,bodyType:'Athletic',goal:'Gain Muscle',workoutDays:['Mon','Wed','Sun'],fitnessLevel:"I've been off fitness for last 6 months",squatCount:'6-15',pushupCount:'1-5',pullupCount:'0',seriousInjuries:'No',workoutLocation:'Gym'};
  assert.equal((await call('/api/me/assessment',{method:'PUT',cookie,body:assessment})).response.status,200);
  assert.equal((await call('/api/me/assessment',{method:'PUT',cookie:other,body:assessment})).response.status,200);
  const plan=async(week='',session=cookie)=>(await call('/api/me/plan'+(week?'?week='+week:''),{cookie:session})).data.plan;
  const ref=(schedule,day)=>({weekStart:schedule.weekStart,instanceId:day.instanceId,scheduledDate:day.scheduledDate});
  const start=(reference,session=cookie)=>call('/api/me/workouts/start',{method:'POST',cookie:session,body:reference});
  const complete=(reference,id,day,percent=100)=>call('/api/me/workouts/complete',{method:'POST',cookie,body:{...reference,sessionId:id,
    completionPercent:percent,exercisesSkipped:0,setsCompleted:20,exercisesCompleted:percent===100?day.phases.reduce((n,p)=>n+p.exercises.length,0):1}});
  let schedule=await plan(), monday=schedule.days[0];
  assert.equal(schedule.weekStart,'2026-12-28');
  assert.equal(schedule.weekEnd,'2027-01-03');
  assert.equal(monday.displayStatus,'Start Workout');
  assert.equal(schedule.days[2].displayStatus,'Upcoming');
  assert.equal((await start(ref(schedule,monday),other)).response.status,409);
  assert.equal((await start(ref(schedule,monday))).response.status,200);
  assert.equal((await plan()).days[0].displayStatus,'In Progress');
  assert.equal((await complete(ref(schedule,monday),'monday-session',monday)).data.plan.completedCount,1);
  assert.equal((await complete(ref(schedule,monday),'new-retry-id',monday)).data.history.length,1);
  assert.equal((await plan('',other)).completedCount,0);

  await setClock('2027-01-01T08:00:00Z');
  schedule=await plan();
  const missed=schedule.days[2], friday=schedule.days[4];
  assert.equal(missed.displayStatus,'Missed');
  schedule.days[2]={...friday,day:'Wed'};
  schedule.days[4]={...missed,day:'Fri'};
  const moved=await call('/api/me/plan',{method:'PUT',cookie,body:schedule});
  assert.equal(moved.response.status,200);
  schedule=moved.data.plan;
  assert.equal(schedule.days[2].displayStatus,'Rescheduled');
  assert.equal(schedule.days[4].instanceId,missed.instanceId);
  assert.equal(schedule.days[4].scheduledDate,'2027-01-01');
  assert.equal((await start(ref(schedule,missed))).response.status,409);
  assert.equal((await start(ref(schedule,schedule.days[4]))).response.status,200);
  assert.equal((await complete(ref(schedule,schedule.days[4]),'friday-session',schedule.days[4])).data.plan.completedCount,2);

  await setClock('2027-01-03T18:28:00Z');
  schedule=await plan();
  const sunday=schedule.days[6], sundayRef=ref(schedule,sunday);
  assert.equal((await start(sundayRef)).response.status,200);
  assert.equal((await complete(sundayRef,'sunday-partial',sunday,25)).data.plan.days[6].displayStatus,'In Progress');
  await setClock('2027-01-03T18:32:00Z');
  const next=await plan();
  assert.equal(next.weekStart,'2027-01-04');
  assert.equal(next.completedCount,0);
  assert.notEqual(next.days[0].instanceId,monday.instanceId);
  assert.equal((await plan('2027-01-11')).completedCount,0);
  const midnight=await complete(sundayRef,'sunday-finished',sunday);
  assert.equal(midnight.data.workout.scheduledDate,'2027-01-03');
  assert.equal(midnight.data.workout.completedDate,'2027-01-04');
  assert.equal(midnight.data.workout.weekStart,'2026-12-28');
  assert.equal((await plan('2026-12-28')).completedCount,3);
  assert.equal((await plan()).completedCount,0);
  assert.equal((await call('/api/me/plan',{method:'PUT',cookie,body:midnight.data.plan})).response.status,409);
  await restart();
  assert.equal((await plan()).completedCount,0);
  assert.equal((await plan('2026-12-28')).completedCount,3);
  await call('/api/auth/logout',{method:'POST',cookie,body:{}});
  cookie=(await call('/api/auth/login',{method:'POST',body:account})).cookie;
  assert.equal((await plan()).completedCount,0);
  assert.equal((await plan('2026-12-28')).completedCount,3);
  const otherWeek=await plan('',other);
  otherWeek.days[0].status='skipped';
  const skipped=await call('/api/me/plan',{method:'PUT',cookie:other,body:otherWeek});
  assert.equal(skipped.data.plan.days[0].displayStatus,'Skipped');
  assert.equal((await plan()).days[0].displayStatus,'Start Workout');
});

test('guidance requires repeated comparable workouts and prioritizes recovery', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  const workout = {completedAt:'2026-11-22T12:00:00Z', completionPercent:100,
    feedback:{difficulty:'too-easy',completedAll:true}, exerciseLogs:[{exercise:'Air Squat',setLogs:[{reps:10}]}]};
  assert.equal(assessReadiness(null).level,'Unknown');
  assert.equal(assessReadiness({sleepHours:8}).level,'Moderate readiness');
  assert.equal(trainingGuidance([workout],null,{now}).action,'maintain');
  const earlier = {...workout,completedAt:'2026-11-20T12:00:00Z'};
  assert.equal(trainingGuidance([workout,earlier],null,{now}).action,'progress');
  assert.equal(trainingGuidance([workout,earlier],{sleepHours:4,energy:1,soreness:4},{now}).action,'lighter');
  assert.equal(trainingGuidance([{...workout,feedback:{discomfort:true}},earlier],null,{now}).action,'recover');
});

test('readiness and nutrition preferences validate input and stay account scoped', async t => {
  const {base}=await startApp(t);
  const first=(await json(base,'/api/auth/register',{method:'POST',body:registration('readiness-one@example.test')})).cookie;
  const second=(await json(base,'/api/auth/register',{method:'POST',body:registration('readiness-two@example.test')})).cookie;
  const path='/api/me/readiness?date=2026-11-24';
  assert.equal((await json(base,path,{method:'PUT',cookie:first,body:{sleepHours:25}})).response.status,400);
  const check=await json(base,path,{method:'PUT',cookie:first,body:{sleepHours:4,energy:2,fatigue:5}});
  assert.equal(check.data.classification.level,'Consider additional recovery');
  assert.equal((await json(base,path,{cookie:second})).data.entry,null);
  assert.equal((await json(base,path,{method:'DELETE',cookie:first})).response.status,200);
  assert.equal((await json(base,path,{cookie:first})).data.entry,null);
  const preferences={pauseEstimates:true,includeSnack:false,diet:'Eggetarian'};
  assert.equal((await json(base,'/api/me/nutrition',{method:'PUT',cookie:first,body:{preferences}})).response.status,200);
  assert.deepEqual((await json(base,'/api/me/nutrition?date=2026-11-24',{cookie:first})).data.preferences,preferences);
  assert.deepEqual((await json(base,'/api/me/nutrition?date=2026-11-24',{cookie:second})).data.preferences,{});
  const food={date:'2026-11-24',meal:'Lunch',mealId:'custom',name:'Rice and dal',calories:410,proteinG:19,carbsG:64,fatG:9};
  const entry=(await json(base,'/api/me/nutrition/logs',{method:'POST',cookie:first,body:food})).data.entry;
  const editPath=`/api/me/nutrition/logs/${entry.id}`;
  assert.equal((await json(base,editPath,{method:'PUT',cookie:second,body:food})).response.status,404);
  assert.equal((await json(base,editPath,{method:'PUT',cookie:first,body:{...food,calories:440}})).data.entry.calories,440);
  assert.equal((await json(base,'/api/me/nutrition?date=2026-11-24',{cookie:first})).data.week.calories,440);
  const goalPath='/api/me/progress/goal';
  assert.equal((await json(base,goalPath,{method:'PUT',cookie:first,body:{target:9}})).response.status,400);
  assert.equal((await json(base,goalPath,{method:'PUT',cookie:first,body:{target:3}})).data.goal.target,3);
  assert.equal((await json(base,goalPath,{cookie:second})).data.goal,null);
});

test('registration, persistent session, profile and account isolation',async t=>{
  const {base}=await startApp(t);
  const a=await json(base,'/api/auth/register',{method:'POST',body:registration('a@example.test')});
  assert.equal(a.response.status,201);assert.ok(a.cookie);assert.equal(a.data.user.email,'a@example.test');
  const me=await json(base,'/api/auth/me',{cookie:a.cookie});assert.equal(me.data.user.id,a.data.user.id);
  const badLogin=await json(base,'/api/auth/login',{method:'POST',body:{email:'a@example.test',password:'wrong-password'}});assert.equal(badLogin.response.status,401);
  const login=await json(base,'/api/auth/login',{method:'POST',body:{email:'a@example.test',password:'correct-horse-battery'}});assert.equal(login.response.status,200);assert.ok(login.cookie);
  const profile=await json(base,'/api/me/profile',{method:'PUT',cookie:a.cookie,body:{fullName:'Updated User',heightCm:175,weightKg:72}});
  assert.equal(profile.data.user.fullName,'Updated User');assert.equal(profile.data.user.profile.heightCm,175);
  const b=await json(base,'/api/auth/register',{method:'POST',body:registration('b@example.test','Other User')});
  const crossUser=await json(base,'/api/me/activities',{cookie:b.cookie});assert.deepEqual(crossUser.data.activities,[]);
  const unauth=await json(base,'/api/me/activities');assert.equal(unauth.response.status,401);
});

test('assessment validation and activity persistence are user scoped',async t=>{
  const {base}=await startApp(t,{},undefined,undefined,'2026-11-23T12:00:00Z');const account=await json(base,'/api/auth/register',{method:'POST',body:registration('fit@example.test')});
  const invalid=await json(base,'/api/me/assessment',{method:'PUT',cookie:account.cookie,body:{fitnessLevel:'Expert'}});assert.equal(invalid.response.status,400);
  const assessment=await json(base,'/api/me/assessment',{method:'PUT',cookie:account.cookie,body:{gender:'Female',age:22,weightKg:62,heightFeet:5,heightInches:4,bodyType:'Athletic',goal:'Gain Muscle',workoutDays:['Mon','Wed','Fri'],fitnessLevel:"I've been off fitness for last 6 months",squatCount:'6-15',pushupCount:'1-5',pullupCount:'0',seriousInjuries:'No'}});
  assert.equal(assessment.response.status,200);assert.equal(assessment.data.user.assessment.goal,'Gain Muscle');
  const plan=await json(base,'/api/me/plan',{cookie:account.cookie});assert.equal(plan.response.status,200);assert.equal(plan.data.plan.days.length,7);assert.equal(plan.data.plan.workoutDays.length,3);assert.equal(plan.data.plan.days.filter(d=>d.status==='planned').length,3);assert.match(plan.data.plan.explanation,/gain muscle goal/i);
  const plannedDays=plan.data.plan.days.filter(d=>d.status==='planned');for(const day of plannedDays){const [warm,workout,stretch]=day.phases.map(p=>p.exercises.length);assert.ok(warm>=3&&warm<=5);assert.ok(workout>=8&&workout<=11);assert.ok(stretch>=3&&stretch<=5)}
  for(const phaseIndex of [0,1,2])assert.equal(new Set(plannedDays.map(d=>d.phases[phaseIndex].exercises.length)).size,plannedDays.length,'phase counts vary across selected workout days');
  const editable={...plan.data.plan,days:plan.data.plan.days.map(d=>d.day===plannedDays[0].day?{...d,phases:d.phases.map((p,i)=>i===0?{...p,exercises:[...p.exercises,'My custom warm-up']} :p)}:d)};
  const added=await json(base,'/api/me/plan',{method:'PUT',cookie:account.cookie,body:editable});assert.equal(added.response.status,200);assert.ok(added.data.plan.days.find(d=>d.day===plannedDays[0].day).phases[0].exercises.includes('My custom warm-up'));
  const duplicate={...added.data.plan,days:added.data.plan.days.map(d=>d.day===plannedDays[0].day?{...d,phases:d.phases.map((p,i)=>i===0?{...p,exercises:[...p.exercises,'My custom warm-up']}:p)}:d)};
  const rejectedDuplicate=await json(base,'/api/me/plan',{method:'PUT',cookie:account.cookie,body:duplicate});assert.equal(rejectedDuplicate.response.status,400);
  const removed={...added.data.plan,days:added.data.plan.days.map(d=>d.day===plannedDays[0].day?{...d,phases:d.phases.map((p,i)=>i===0?{...p,exercises:p.exercises.filter(x=>x!=='My custom warm-up')}:p)}:d)};
  const savedRemoval=await json(base,'/api/me/plan',{method:'PUT',cookie:account.cookie,body:removed});assert.equal(savedRemoval.response.status,200);
  const nutrition=await json(base,'/api/me/nutrition',{method:'PUT',cookie:account.cookie,body:{date:'2026-11-23',meal:'Lunch',mealId:'dal-rice~rice-millet'}});assert.equal(nutrition.response.status,200);
  const savedNutrition=await json(base,'/api/me/nutrition?date=2026-11-23',{cookie:account.cookie});assert.equal(savedNutrition.data.selections['2026-11-23'].Lunch,'dal-rice~rice-millet');
  const loggedMeal=await json(base,'/api/me/nutrition/logs',{method:'POST',cookie:account.cookie,body:{date:'2026-11-23',meal:'Lunch',mealId:'dal-rice~rice-millet',name:'Dal, rice and seasonal vegetables',calories:570,proteinG:23,carbsG:90,fatG:11}});assert.equal(loggedMeal.response.status,201);
  const waterGoal=await json(base,'/api/me/nutrition/water/goal',{method:'PUT',cookie:account.cookie,body:{goalMl:2500}});assert.equal(waterGoal.data.waterGoalMl,2500);
  const water=await json(base,'/api/me/nutrition/water',{method:'POST',cookie:account.cookie,body:{date:'2026-11-23',amountMl:350}});assert.equal(water.response.status,201);
  const nutritionDay=await json(base,'/api/me/nutrition?date=2026-11-23',{cookie:account.cookie});assert.equal(nutritionDay.data.logs[0].name,'Dal, rice and seasonal vegetables');assert.equal(nutritionDay.data.water[0].amountMl,350);assert.equal(nutritionDay.data.waterGoalMl,2500);
  const guidedDay=plannedDays[0],guidedWorkout=guidedDay.phases.find(p=>p.name==='Workout').exercises.length,guidedTotal=guidedDay.phases.reduce((sum,p)=>sum+p.exercises.length,0);
  const reference={weekStart:plan.data.plan.weekStart,instanceId:guidedDay.instanceId,scheduledDate:guidedDay.scheduledDate};
  assert.equal((await json(base,'/api/me/workouts/start',{method:'POST',cookie:account.cookie,body:reference})).response.status,200);
  const sessionId='progress-check-session-01',completed=await json(base,'/api/me/workouts/complete',{method:'POST',cookie:account.cookie,body:{sessionId,...reference,minutes:26,exercisesCompleted:guidedTotal,exercisesSkipped:0,setsCompleted:guidedWorkout*3+guidedTotal-guidedWorkout,completionPercent:100,exerciseLogs:[{exercise:guidedDay.phases[1].exercises[0],setsCompleted:1,setLogs:[{setNumber:1,reps:10,weightKg:10}]}]}});assert.equal(completed.response.status,200);assert.equal(completed.data.history.length,1);assert.equal(completed.data.history[0].setsCompleted,guidedWorkout*3+guidedTotal-guidedWorkout);assert.equal(completed.data.history[0].completionPercent,100);assert.equal(completed.data.workout.exerciseLogs[0].setLogs[0].reps,10);
  const duplicateWorkout=await json(base,'/api/me/workouts/complete',{method:'POST',cookie:account.cookie,body:{sessionId,...reference,minutes:26,exercisesCompleted:guidedTotal,exercisesSkipped:0,setsCompleted:guidedWorkout*3+guidedTotal-guidedWorkout,completionPercent:100}});assert.equal(duplicateWorkout.data.history.length,1,'retries do not duplicate a completed session');
  const feedback=await json(base,'/api/me/workouts/feedback',{method:'POST',cookie:account.cookie,body:{workoutId:completed.data.workout.id,difficulty:'too-hard',energy:2,satisfaction:3,discomfort:true,completedAll:false,challengingExercises:[],notes:'Joint discomfort'}});assert.equal(feedback.response.status,200);
  const weekTwo=await json(base,'/api/me/plan/generate',{method:'POST',cookie:account.cookie,body:{}});assert.equal(weekTwo.data.plan.weekNumber,2);assert.deepEqual(weekTwo.data.plan.days.find(d=>d.day===guidedDay.day).phases.map(p=>p.exercises),guidedDay.phases.map(p=>p.exercises),'exercise mix stays steady inside a two-week block');
  const weekThree=await json(base,'/api/me/plan/generate',{method:'POST',cookie:account.cookie,body:{}});assert.equal(weekThree.data.plan.weekNumber,3);assert.equal(weekThree.data.plan.weeklyProgressionPercent,0,'recent discomfort holds intensity progression');const changedDay=weekThree.data.plan.days.find(d=>d.day===guidedDay.day);for(let i=0;i<3;i++)assert.equal(changedDay.phases[i].exercises.filter(name=>!guidedDay.phases[i].exercises.includes(name)).length,1,'one exercise per phase changes at the next block');
  const saved=await json(base,'/api/me/activities',{method:'POST',cookie:account.cookie,body:{exercise:'Bodyweight squat',minutes:14,sets:2,reps:22,setLogs:[{reps:12,weightKg:10},{reps:10,weightKg:12}]}});
  assert.equal(saved.response.status,201);
  const list=await json(base,'/api/me/activities',{cookie:account.cookie});assert.equal(list.data.activities.length,1);assert.equal(list.data.activities[0].exercise,'Bodyweight squat');assert.equal(list.data.activities[0].setLogs[1].weightKg,12);
  const logout=await json(base,'/api/auth/logout',{method:'POST',cookie:account.cookie,body:{}});assert.equal(logout.response.status,200);
  const after=await json(base,'/api/me/activities',{cookie:account.cookie});assert.equal(after.response.status,401);
});

test('serves the FitSpark application and reports local storage mode',async t=>{
  const {base}=await startApp(t);const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/FitSpark/);
  const health=await fetch(`${base}/api/health`);const data=await health.json();assert.equal(data.storage,'local-json-development');
});

test('gym API exposes geocoded paginated Google listings without defaulting to zero coordinates',async t=>{
  const mock=await startGoogleMapsMock(t),{base}=await startApp(t,{FITSPARK_GOOGLE_PLACES_SERVER_KEY:'server-only-test-key',FITSPARK_GOOGLE_PLACES_API_BASE:`${mock}/places:searchText`,FITSPARK_GOOGLE_ROUTES_API_BASE:`${mock}/routes:computeRoutes`,FITSPARK_NOMINATIM_SEARCH_BASE:`${mock}/nominatim/search`});
  const health=await fetch(`${base}/api/health`);assert.equal((await health.json()).gymProvider,'google-maps-demo');
  const first=await json(base,'/api/gyms/search?q=Whitefield&radius=10000');assert.equal(first.response.status,200);assert.equal(first.data.places[0].name,'Fitness Chain');assert.ok(first.data.nextPageToken.startsWith('fit1.'));assert.equal(first.data.searchCenter.latitude,12.96);assert.notEqual(first.data.searchCenter.latitude,0);assert.equal(first.data.places[0].rating,4.6);assert.equal(first.data.places[0].cleanliness,null);assert.equal(JSON.stringify(first.data).includes('server-only-test-key'),false);
  const second=await json(base,`/api/gyms/search?q=Whitefield&radius=10000&pageToken=${encodeURIComponent(first.data.nextPageToken)}`);assert.equal(second.response.status,200);assert.equal(second.data.places[0].name,'Independent Strength');
  const road=await json(base,'/api/gyms/road-distance',{method:'POST',body:{origin:{latitude:12.96,longitude:77.75},destination:{latitude:12.97,longitude:77.72}}});assert.equal(road.response.status,200);assert.equal(road.data.distanceKm,8.2);assert.equal(road.data.duration,'700s');
});

test('imports and searches the complete supplied exercise catalog without inventing details',async t=>{
  const {base}=await startApp(t);const result=await fetch(`${base}/api/exercises?limit=100`);const data=await result.json();
  assert.equal(result.status,200);assert.equal(data.total,1014);assert.equal(data.items.length,100);assert.deepEqual(data.detailCoverage,{catalogEntries:1014,entriesWithFullFormDetails:0});
  const search=await fetch(`${base}/api/exercises?q=hamstring&phase=stretch&limit=20`);const matches=await search.json();assert.ok(matches.total>0);assert.ok(matches.items.every(x=>x.phase==='stretch'));
  for (const q of ['Figure-Four Stretch', 'Figure Four', 'Figure 4', 'Figure-Four', 'Figure', 'Fringe Four', 'Figre Four']) {
    const library = await fetch(`${base}/api/exercises?${new URLSearchParams({ q, view: 'library' })}`).then(response => response.json());
    assert.equal(library.items[0]?.name, 'Seated Figure-Four Stretch');
    assert.equal(library.items.filter(item => item.name === 'Seated Figure-Four Stretch').length, 1);
    assert.deepEqual(new Set(library.suggestions),
      new Set(['Seated Figure-Four Stretch', 'Lying Figure-Four Stretch']));
  }
  const lookup = q => fetch(`${base}/api/exercises?${new URLSearchParams({ q, view: 'library' })}`).then(result => result.json());
  const [digit, word] = await Promise.all([lookup('1 ARM'), lookup('One-Arm')]);
  assert.ok(digit.items.length);
  assert.deepEqual(digit.items, word.items);
});

test('video matching requires a close name match and only returns validated embeddable results',async t=>{
  assert.equal(
    redactVideoDescriptionContacts('Keep your arm straight. Contact coach@example.test or (202) 555-0142. https://example.test/1234567890'),
    'Keep your arm straight. Contact [email redacted] or [phone redacted]. https://example.test/1234567890'
  );
  assert.equal(exerciseVideoMatchScore('Arm Circles – Forward','Arm Circles Forward Exercise Demonstration'),1);
  assert.equal(exerciseVideoMatchScore('Machine Shoulder Press','Shoulder Press Workout Motivation'),0,'machine exercises cannot be matched to a generic shoulder-press clip');
  assert.equal(exerciseVideoMatchScore('Front Raise','Dumbbell Lateral Raise Tutorial'),0,'front and lateral raise variations are distinct');
  assert.equal(exerciseVideoMatchScore('Bulgarian Split Squat','Dumbbell Lunge Demonstration'),0,'a lunge is not a Bulgarian split squat');
  assert.equal(youtubeDurationSeconds('PT1M30S'),90);assert.equal(youtubeDurationSeconds('PT5S'),5);assert.equal(youtubeDurationSeconds('PT2M'),120);assert.equal(youtubeDurationSeconds('invalid'),null);
  const mock=await startYouTubeMock(t),{base}=await startApp(t,{FITSPARK_YOUTUBE_API_KEY:'test-key',FITSPARK_YOUTUBE_API_BASE:mock.url,FITSPARK_VIDEO_REVIEW_TOKEN:'review-secret'});
  const account=await json(base,'/api/auth/register',{method:'POST',body:registration('videos@example.test')});
  const first=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:['Arm Circles – Forward','Leg Press']}});
  assert.equal(first.response.status,200);assert.equal(first.data.configured,true);assert.equal(first.data.videos['Arm Circles – Forward'],null);assert.equal(first.data.catalog['Arm Circles – Forward'].id,'ex-45b98628cd20c0');assert.equal(first.data.videos['Leg Press'],null,'unembeddable candidates stay hidden');assert.equal(mock.counts.search,0,'signed-in lookups never consume search quota');
  const exercise=await json(base,`/api/exercises/${first.data.catalog['Arm Circles – Forward'].id}`);assert.equal(exercise.data.video,null);
  const denied=await json(base,'/api/admin/exercise-videos');assert.equal(denied.response.status,403);
  const reviewHeader={'x-fitspark-review-token':'review-secret'};
  const outsidePilot=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{names:['Machine Shoulder Press']}});assert.equal(outsidePilot.response.status,200,'admin discovery supports exercises across the full catalog');assert.equal(mock.counts.search,1);
  const refreshed=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{names:['Shoulder Rotations']}});assert.equal(refreshed.response.status,200);assert.equal(refreshed.data.updated[0].candidateCount,0);assert.equal(mock.counts.search,2,'admin-only discovery can search a pilot exercise without changing a pending candidate');
  const userRefresh=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{exercises:[{name:'Arm Circles – Forward',phase:'Warm-up'}],refresh:true}});assert.equal(userRefresh.response.status,200);assert.equal(userRefresh.data.videos['Arm Circles – Forward'],null);assert.equal(mock.counts.search,2,'existing pending candidates are reused; refresh flags do not trigger unbounded searches');
  const rateLimitedRefresh=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{exercises:[{name:'Arm Circles – Forward',phase:'Warm-up'}],refresh:true}});assert.equal(rateLimitedRefresh.response.status,200,'user pages are always read-only for video discovery');
  const invalidId=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{exerciseName:'Arm Circles – Forward',videoUrl:'https://www.youtube.com/watch?v=bad'}});assert.equal(invalidId.response.status,400,'manual entry rejects invalid YouTube IDs');
  const wrongMatch=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{exerciseName:'Sumo Deadlift',videoUrl:'https://www.youtube.com/watch?v=AbCdEfGhI12'}});assert.equal(wrongMatch.response.status,422,'manual entry rejects a video mapped to the wrong exercise');
  const unavailable=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{exerciseName:'Arm Circles – Forward',videoUrl:'https://youtu.be/ZyXwVuTsR98'}});assert.equal(unavailable.response.status,422,'manual entry rejects a video that cannot be embedded');
  const manual=await json(base,'/api/admin/exercise-videos',{method:'POST',headers:reviewHeader,body:{exerciseName:'Arm Circles – Forward',videoUrl:'https://www.youtube.com/watch?v=AbCdEfGhI12'}});assert.equal(manual.response.status,200);assert.equal(manual.data.updated[0].videoId,'AbCdEfGhI12');
  const premature=await json(base,'/api/admin/exercise-videos',{method:'PUT',headers:reviewHeader,body:{exerciseName:'Arm Circles – Forward',videoId:'AbCdEfGhI12',verificationStatus:'approved',contentReview:{exactExerciseMatch:true}}});assert.equal(premature.response.status,409,'approval requires all manual content review checks');
  const blockedInSession=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:['Arm Circles – Forward'],approvedOnly:true}});assert.equal(blockedInSession.data.videos['Arm Circles – Forward'],null,'unapproved replacements are available only for admin review');
  const contentReview={exactExerciseMatch:true,equipmentVariation:true,durationAppropriate:true,humanInstructor:true,professionalInstructor:true,notAIGenerated:true,notShortForm:true,instructorFaceVisible:true,bodyMovementVisible:true,spokenEnglish:true,backgroundMusic:true,noPromotionalContent:true,technique:true,audioVisualQuality:true,embedPlayback:true};
  const approved=await json(base,'/api/admin/exercise-videos',{method:'PUT',headers:reviewHeader,body:{exerciseName:'Arm Circles – Forward',videoId:'AbCdEfGhI12',verificationStatus:'approved',contentReview}});assert.equal(approved.response.status,200);assert.equal(approved.data.record.verificationStatus,'approved');
  const coverage=await json(base,'/api/admin/exercise-videos',{headers:reviewHeader});assert.equal(coverage.data.approvedVideos,1);assert.equal(coverage.data.awaitingReview,0);assert.equal(coverage.data.reviewedExercises,1);assert.equal(coverage.data.pilotNames.length,15);assert.equal(coverage.data.exerciseNames.length,693,'admin report exposes the unique full catalog');
  const repeated=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:['Arm Circles – Forward','Leg Press']}});assert.equal(repeated.data.videos['Arm Circles – Forward'].channel,'Fitness Demo');assert.equal(repeated.data.videos['Arm Circles – Forward'].verificationStatus,'approved');assert.equal(mock.counts.search,2);
  const approvedInSession=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:['Arm Circles – Forward'],approvedOnly:true}});assert.equal(approvedInSession.data.videos['Arm Circles – Forward'].videoId,'AbCdEfGhI12');
  const lookup = (exercises) => json(base, '/api/exercises/videos', { method: 'POST', cookie: account.cookie, body: { exercises } });
  const ref = { name: 'Arm Circles – Forward', exerciseId: 'ex-45b98628cd20c0', phase: 'Warm-up' };
  const readCurrent = async () => (await lookup([ref])).data.referenceVideos[JSON.stringify([ref.name, ref.exerciseId, ref.phase])]?.videoId;
  const stage = await json(base, '/api/admin/exercise-videos', { method: 'POST', headers: reviewHeader,
    body: { exerciseName: ref.name, videoUrl: 'https://youtu.be/Replace001A' } });
  assert.equal(stage.response.status, 200);
  assert.equal(await readCurrent(), 'AbCdEfGhI12');
  const reviewReplacement = (verificationStatus, checks) => json(base, '/api/admin/exercise-videos', {
    method: 'PUT', headers: reviewHeader, body: { exerciseName: ref.name, videoId: 'Replace001A',
      verificationStatus, contentReview: checks, rejectionReason: 'Narration review required' }
  });
  assert.equal((await reviewReplacement('approved', {})).response.status, 409);
  assert.equal((await reviewReplacement('rejected')).response.status, 200);
  assert.equal(await readCurrent(), 'AbCdEfGhI12');
  for (const [mode, name, status] of [['failure', ref.name, 502], ['empty', 'Leg Press', 200]]) {
    mock.counts.mode = mode;
    const searched = await json(base, '/api/admin/exercise-videos', { method: 'POST', headers: reviewHeader, body: { names: [name] } });
    assert.equal(searched.response.status, status);
    assert.equal(await readCurrent(), 'AbCdEfGhI12');
  }
  const savedPlanBefore = await json(base, '/api/me/plan', { cookie: account.cookie });
  const replacement = await reviewReplacement('approved', contentReview);
  assert.equal(replacement.response.status, 200);
  assert.equal(replacement.data.record.alternativeVideo.videoId, 'AbCdEfGhI12');
  assert.equal(await readCurrent(), 'Replace001A');
  assert.equal((await lookup([ref.name])).data.videos[ref.name].videoId, 'Replace001A');
  assert.equal((await json(base, `/api/exercises/${ref.exerciseId}`)).data.video.videoId, 'Replace001A');
  assert.equal((await lookup([{ ...ref, name: 'Leg Press' }])).data.videos['Leg Press'], null);
  assert.deepEqual((await json(base, '/api/me/plan', { cookie: account.cookie })).data.plan, savedPlanBefore.data.plan);
  const invalid=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:Array(21).fill('Lunge')}});assert.equal(invalid.response.status,400);
});

test('legacy video recovery requires tested playback and preserves the current assignment', async t => {
  const mock = await startYouTubeMock(t);
  const token = 'legacy-review-test-token';
  const { base } = await startApp(t, { FITSPARK_YOUTUBE_API_KEY: 'mock-key',
    FITSPARK_YOUTUBE_API_BASE: mock.url, FITSPARK_VIDEO_REVIEW_TOKEN: token });
  const headers = { 'x-fitspark-review-token': token };
  const exerciseName = 'Arm Circles – Forward';
  const path = '/api/admin/exercise-videos';
  const stage = id => json(base, path, { method: 'POST', headers, body: {
    exerciseName, videoUrl: `https://youtu.be/${id}`, legacyRecovery: true
  } });
  const review = (videoId, checks, replaceUnavailableVideoId) => json(base, path, {
    method: 'PUT', headers, body: { exerciseName, videoId, verificationStatus: 'legacy',
      contentReview: checks, replaceUnavailableVideoId }
  });
  const detail = () => json(base, '/api/exercises/ex-45b98628cd20c0').then(({ data }) => data.video);
  assert.equal((await stage('AbCdEfGhI12')).response.status, 200);
  assert.equal((await review('AbCdEfGhI12', { exactExerciseMatch: true })).response.status, 409);
  assert.equal(await detail(), null);
  const checks = { exactExerciseMatch: true, equipmentVariation: true, technique: true, embedPlayback: true };
  assert.equal((await review('AbCdEfGhI12', checks)).response.status, 200);
  assert.equal((await detail()).verificationStatus, 'legacy');
  mock.counts.mode = 'empty';
  const empty = await json(base, path, { method: 'POST', headers, body: { names: [exerciseName] } });
  assert.equal(empty.response.status, 200);
  assert.equal((await detail()).videoId, 'AbCdEfGhI12');
  assert.equal((await stage('Replace001A')).response.status, 200);
  assert.equal((await review('Replace001A', checks)).response.status, 409);
  assert.equal((await detail()).videoId, 'AbCdEfGhI12');
  assert.equal((await review('Replace001A', { ...checks, currentPlaybackUnavailable: true }, 'AbCdEfGhI12')).response.status, 200);
  assert.equal((await detail()).videoId, 'Replace001A');
});

test('archived video checks batch provider metadata and never consume search quota', async t => {
  const mock = await startYouTubeMock(t);
  const headers = { 'x-fitspark-review-token': 'review-archive-test' };
  const exerciseName = 'Arm Circles – Forward';
  const videoId = 'AbCdEfGhI12';
  const { base } = await startApp(t, { FITSPARK_YOUTUBE_API_KEY: 'mock-key',
    FITSPARK_YOUTUBE_API_BASE: mock.url, FITSPARK_VIDEO_REVIEW_TOKEN: 'review-archive-test' }, {
    'arm circles forward': [{videoId, archived:true, embeddingAvailable:true}]
  }, 79);
  const path = '/api/admin/exercise-videos';
  const search = await json(base,path,{method:'POST',headers,body:{names:[exerciseName,'arm circles – forward']}});
  assert.equal(search.response.status,200);
  assert.equal(search.data.updated.length,1);
  assert.equal(search.data.updated[0].reused,true);
  const archived = [{exerciseName,videoId},{exerciseName,videoId}];
  const checked = await json(base,path,{method:'POST',headers,body:{archived}});
  assert.equal(checked.response.status,200);
  assert.equal(checked.data.updated.length,1);
  assert.equal(checked.data.updated[0].available,true);
  const repeated = await json(base,path,{method:'POST',headers,body:{archived}});
  assert.equal(repeated.data.reused,1);
  assert.equal(mock.counts.videos,1);
  assert.equal(mock.counts.search,0);
  const guarded = await json(base,path,{method:'POST',headers,body:{names:['Leg Press','Shoulder Rotations']}});
  assert.equal(guarded.response.status,429);
  assert.equal(mock.counts.search,1,'only a dispatched search consumes the last slot');
  const quota = await json(base,path,{headers});
  assert.equal(quota.data.quota.searchesUsedToday,80);
  assert.equal((await json(base,'/api/exercises/ex-45b98628cd20c0')).data.video,null);
});

test('video preview explains when the server-side provider is not configured',async t=>{
  const {base}=await startApp(t);const account=await json(base,'/api/auth/register',{method:'POST',body:registration('novideo@example.test')});
  const response=await json(base,'/api/exercises/videos',{method:'POST',cookie:account.cookie,body:{names:['Bodyweight Squat']}});
  assert.equal(response.response.status,200);assert.equal(response.data.configured,false);assert.match(response.data.message,/independently of YouTube/);assert.equal(response.data.videos['Bodyweight Squat'],null);
});

test('accepts the local Vite development origin and rejects unrelated origins',async t=>{
  const {base}=await startApp(t);
  const local=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json'},body:JSON.stringify(registration('vite@example.test'))});
  assert.equal(local.status,201);
  const unrelated=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{origin:'https://unrelated.example','content-type':'application/json'},body:JSON.stringify(registration('other@example.test'))});
  assert.equal(unrelated.status,403);
});


test('functional reviews keep same-name canonical variants separate', async t => {
  const mock = await startYouTubeMock(t);
  const token = 'functional-review-test-token';
  const headers = { 'x-fitspark-review-token': token };
  const exerciseName = 'T-Bar Row';
  const videoId = 'AbCdEfGhI12';
  const target = 'ex-1159e7ef449156';
  const other = 'ex-343c0072c21138';
  const endpoint = '/api/admin/exercise-videos';
  const { base } = await startApp(t, {
    FITSPARK_YOUTUBE_API_KEY: 'mock-key',
    FITSPARK_YOUTUBE_API_BASE: mock.url,
    FITSPARK_VIDEO_REVIEW_TOKEN: token,
  }, { 't bar row': [{ videoId, title: 'T-Bar Row demo', archived: true, embeddingAvailable: true }] });
  const queue = () => json(base, endpoint + '?queue=functional', { headers }).then(result => result.data.exercises);
  const detail = id => json(base, '/api/exercises/' + id).then(result => result.data.video);
  const update = body => json(base, endpoint, { method: 'PUT', headers, body: {
    exerciseName, videoId, functionalExerciseId: target, ...body,
  } });
  const checks = Object.fromEntries(['exactExerciseMatch', 'equipmentVariation', 'humanInstructor',
    'notAIGenerated', 'notShortForm', 'bodyMovementVisible', 'technique', 'embedPlayback', 'integrationPermitted'].map(key => [key, true]));

  const variants = (await queue()).filter(item => item.name === exerciseName);
  assert.deepEqual(new Set(variants.map(item => item.id)), new Set([target, other]));
  assert.ok(variants.every(item => item.scopeLabel && item.candidates.some(candidate => candidate.videoId === videoId)));
  assert.equal((await update({ verificationStatus: 'draft', contentReview: { technique: true } })).response.status, 200);
  const afterDraft = await queue();
  const draftFor = id => afterDraft.find(item => item.id === id).candidates.find(candidate => candidate.videoId === videoId).checks;
  assert.deepEqual(draftFor(target), { technique: true });
  assert.deepEqual(draftFor(other), {});
  const staging = await json(base, endpoint, { method: 'POST', headers, body: {
    exerciseName, functionalExerciseId: target, videoUrl: 'https://youtu.be/' + videoId, legacyRecovery: true,
  } });
  assert.equal(staging.response.status, 200);
  assert.equal((await update({ verificationStatus: 'legacy', contentReview: { ...checks, notShortForm: false } })).response.status, 409);
  assert.equal(await detail(target), null);
  assert.equal((await update({ verificationStatus: 'legacy', contentReview: checks })).response.status, 200);
  assert.equal((await detail(target)).videoId, videoId);
  assert.equal(await detail(other), null);
  assert.equal((await update({ verificationStatus: 'legacy', contentReview: checks })).response.status, 409);
});

test('functional relevance distinguishes equipment, aliases, routines and uncertain evidence', async () => {
  const { rankExerciseVideo } = await import('./exercise-video-relevance.mjs');
  const arm = { name: 'Arm Swings', equipmentGroup: 'General warm-ups' };
  const row = { name: 'Single-Arm Cable Row', equipmentGroup: 'Machines/Cables' };
  assert.equal(rankExerciseVideo(arm, [], { title: 'Sandbag Training Exercises: Lunge and Single-arm Swing Shuffle', channel: 'Rehab My Patient' }).confidence, 'mismatch');
  assert.equal(rankExerciseVideo(row, [], { title: 'Single Arm Dumbbell Row' }).confidence, 'mismatch');
  assert.equal(rankExerciseVideo(row, ['One Arm Cable Row'], { title: 'One Arm Cable Row | Technique' }).confidence, 'high');
  assert.equal(rankExerciseVideo(arm, [], { title: 'Full Body Workout Challenge With Arm Swings' }).confidence, 'possible');
  assert.equal(rankExerciseVideo(arm, [], { title: 'Movement Basics', description: 'Arm swings are included.' }).confidence, 'possible');
  assert.equal(rankExerciseVideo(arm, [], { title: 'Movement Basics' }).confidence, 'low');
});

test('functional manual submissions stage pending metadata without assigning a demonstration', async t => {
  const mock = await startYouTubeMock(t);
  const token = 'functional-submit-test';
  const headers = { 'x-fitspark-review-token': token };
  const {base} = await startApp(t, { FITSPARK_YOUTUBE_API_KEY: 'mock-key',
    FITSPARK_YOUTUBE_API_BASE: mock.url, FITSPARK_VIDEO_REVIEW_TOKEN: token });
  const path = '/api/admin/exercise-videos';
  const id = 'ex-45b98628cd20c0';
  const videoId = 'Replace001A';
  const submit = (url, exercise = id) => json(base, path, { method: 'POST', headers, body: {
    exerciseName: 'Arm Circles – Forward', functionalExerciseId: exercise,
    videoUrl: url, legacyRecovery: true, submitFunctionalCandidate: true,
  } });
  assert.equal((await submit('https://www.youtube.com/shorts/' + videoId)).response.status, 400);
  assert.equal((await submit('https://youtu.be/' + videoId, 'ex-1159e7ef449156')).response.status, 409);
  assert.equal((await submit('https://youtu.be/' + videoId)).response.status, 200);
  assert.equal((await submit('https://youtu.be/' + videoId)).response.status, 409);
  const queue = await json(base, path + '?queue=functional', { headers });
  const result = queue.data.exercises.find(exercise => exercise.id === id).candidates.find(candidate => candidate.videoId === videoId);
  assert.equal(result.freshLegacyMetadata, true);
  assert.deepEqual(result.checks, {});
  assert.equal((await json(base, '/api/exercises/' + id)).data.video, null);
  assert.equal(mock.counts.search, 0);
});
