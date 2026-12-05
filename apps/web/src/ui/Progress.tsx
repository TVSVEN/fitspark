import { canonicalExerciseName, canonicalExerciseKey } from '../lib/exercise-identity.mjs';
import { useEffect, useState } from 'react';
import { ArrowRight, Dumbbell } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type Activity, type WorkoutPlan, type WorkoutHistory } from '../lib/api';
import { Eyebrow } from '../app/ui';
import { calendarDate, shiftCalendarDate, useLocalDay, useWorkoutCalendarRevision } from '../lib/workout-calendar';

function WeeklyGoal({completed}:{completed:number}) {
  const [goal,setGoal]=useState<{target:number; targetDate:string|null}|null>(null);
  const [target,setTarget]=useState('3'),[targetDate,setTargetDate]=useState('');
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const endpoint='/api/me/progress/goal';
  useEffect(()=>{
    api<{goal:typeof goal}>(endpoint).then(result=>{
      setGoal(result.goal);
      if(result.goal){setTarget(String(result.goal.target));setTargetDate(result.goal.targetDate||'')}
    }).catch(()=>setMessage('Could not load your goal.'));
  },[]);
  async function save(remove=false){
    setBusy(true);
    try{
      const result=await api<{goal:typeof goal}>(endpoint,remove?{method:'DELETE'}:{method:'PUT',body:JSON.stringify({target:Number(target),targetDate})});
      setGoal(result.goal);setMessage(remove?'Goal deleted.':'Goal saved.');
    }catch(error){setMessage(error instanceof Error?error.message:'Could not save your goal.')}
    finally{setBusy(false)}
  }
  return <details className="progress-card"><summary>Weekly workout goal{goal?` · ${completed}/${goal.target} days`:''}</summary>
    {goal&&<p>{completed>=goal.target?'This week’s goal is complete.':`${goal.target-completed} workout days remaining this week.`}</p>}
    <form className="profile-card" onSubmit={event=>{event.preventDefault();void save()}}>
      <label>Workout days per week<input value={target} type="number" min={1} max={7} required onChange={event=>setTarget(event.target.value)}/></label>
      <label>Target date (optional)<input value={targetDate} type="date" onChange={event=>setTargetDate(event.target.value)}/></label>
      <div className="profile-actions"><button type="submit" disabled={busy}>Save goal</button>
      {goal&&<button type="button" disabled={busy} onClick={()=>void save(true)}>Delete goal</button>}</div>
    </form>{message&&<p role="status">{message}</p>}
  </details>;
}

function LoadingProgress(){return <div className="panel loading-panel">Loading your progress…</div>}
export default function Progress(){
  const [query]=useSearchParams();
  const localDay=useLocalDay(),calendarRevision=useWorkoutCalendarRevision();
  const [range,setRange]=useState(30),[rangeStart,setRangeStart]=useState(''),[rangeEnd,setRangeEnd]=useState('');
  const [history,setHistory]=useState<WorkoutHistory[]>([]),[activities,setActivities]=useState<Activity[]>([]),[plan,setPlan]=useState<WorkoutPlan|null>(null),[loading,setLoading]=useState(true),[selectedExercise,setSelectedExercise]=useState(''),[metric,setMetric]=useState<'reps'|'weightKg'|'volume'>('reps'),[applying,setApplying]=useState(false),[applyMessage,setApplyMessage]=useState('');
  useEffect(()=>{Promise.all([api<{history:WorkoutHistory[]}>('/api/me/workouts/history'),api<{activities:Activity[]}>('/api/me/activities'),api<{plan:WorkoutPlan}>('/api/me/plan').catch(()=>null)]).then(([h,a,p])=>{setHistory(h.history||[]);setActivities(a.activities||[]);setPlan(p?.plan||null)}).finally(()=>setLoading(false))},[localDay,calendarRevision]);
  const now=new Date(),monday=new Date(now);monday.setHours(0,0,0,0);monday.setDate(now.getDate()-((now.getDay()+6)%7));const nextMonday=new Date(monday);nextMonday.setDate(monday.getDate()+7);const priorMonday=new Date(monday);priorMonday.setDate(monday.getDate()-7);
  const sessions=history.filter(x=>x.exercisesCompleted>0).map(x=>({id:x.id,completedDate:x.completedDate,completedAt:x.completedAt,minutes:x.minutes,day:x.day,focus:x.focus,exerciseLogs:x.exerciseLogs||[],feedback:x.feedback||null,muscleGroups:x.muscleGroups||[],source:'guided' as const}));
  const logged=activities.map(x=>({id:x.id,completedDate:x.completedDate,completedAt:x.completedAt,minutes:x.minutes,day:'',focus:x.exercise,exerciseLogs:/^Home\s*[·-]/i.test(x.exercise)?[]:[{exercise:x.exercise,setsCompleted:x.sets,setLogs:x.setLogs?.length?x.setLogs:Array.from({length:x.sets},(_,i)=>({setNumber:i+1,reps:x.reps,weightKg:x.weightKg}))}],feedback:null,muscleGroups:[] as string[],source:'logged' as const}));
  const allSessions=[...sessions,...logged].sort((a,b)=>Date.parse(b.completedAt)-Date.parse(a.completedAt));
  const inRange=(item:{completedAt:string;completedDate?:string},start:Date,end:Date)=>{const date=item.completedDate||calendarDate(new Date(item.completedAt));return date>=calendarDate(start)&&date<calendarDate(end)};
  const thisWeek=sessions.filter(x=>inRange(x,monday,nextMonday)),lastWeek=sessions.filter(x=>inRange(x,priorMonday,monday)),allThisWeek=allSessions.filter(x=>inRange(x,monday,nextMonday));
  const workoutDates=new Set([
    ...history.filter(item=>item.completionPercent===100),
    ...activities.filter(item=>item.kind==='workout'||/^Home\s*[·-]/i.test(item.exercise))
  ].filter(item=>Number.isFinite(Date.parse(item.completedAt))).map(item=>item.completedDate||calendarDate(new Date(item.completedAt))));
  const plannedCount=plan?.scheduledCount||0,scheduledCompleted=plan?.completedCount||0;
  const completedDays=new Set([...workoutDates].filter(date=>date>=calendarDate(monday)&&date<calendarDate(nextMonday)));
  const consistency=plannedCount?Math.round(scheduledCompleted/plannedCount*100):null;
  const weightedVolume=(items:typeof allSessions)=>items.reduce((sum,session)=>sum+session.exerciseLogs.reduce((sub,exercise)=>sub+exercise.setLogs.reduce((n,set)=>n+(set.reps!==null&&set.weightKg!==null?set.reps*set.weightKg:0),0),0),0);
  const volumeNow=weightedVolume(thisWeek),volumePrior=weightedVolume(lastWeek),volumeChange=volumePrior>0?Math.round((volumeNow-volumePrior)/volumePrior*100):null;
  const totalMinutes=allSessions.reduce((sum,item)=>sum+item.minutes,0),completedAll=allSessions.length;
  const records=new Map<string,{weight:number;reps:number}>();let personalRecords=0;
  for(const session of [...allSessions].reverse())for(const exercise of session.exerciseLogs){const measured=exercise.setLogs.filter(set=>set.reps!==null||set.weightKg!==null);if(!measured.length)continue;const topWeight=Math.max(0,...measured.map(set=>set.weightKg||0)),topReps=Math.max(0,...measured.map(set=>set.reps||0)),prior=records.get(canonicalExerciseKey(exercise.exercise));if(topWeight>0){if(prior&&topWeight>prior.weight)personalRecords++;records.set(canonicalExerciseKey(exercise.exercise),{weight:Math.max(prior?.weight||0,topWeight),reps:Math.max(prior?.reps||0,topReps)})}else{if(prior&&topReps>prior.reps)personalRecords++;records.set(canonicalExerciseKey(exercise.exercise),{weight:prior?.weight||0,reps:Math.max(prior?.reps||0,topReps)})}}
  let longest=0,run=0,previousDate='';
  for(const date of [...workoutDates].sort()){
    run=previousDate&&shiftCalendarDate(previousDate,1)===date?run+1:1;
    longest=Math.max(longest,run);previousDate=date;
  }
  let currentStreak=0,cursor=workoutDates.has(localDay)?localDay:shiftCalendarDate(localDay,-1);
  while(workoutDates.has(cursor)){currentStreak++;cursor=shiftCalendarDate(cursor,-1);}
  const exerciseNames=[...new Set(allSessions.flatMap(s=>s.exerciseLogs.filter(e=>e.setLogs.some(set=>set.reps!==null||set.weightKg!==null)).map(e=>canonicalExerciseName(e.exercise))))].sort();
  const preferredExercise=canonicalExerciseName(query.get('exercise')||'');
  const selected=exerciseNames.includes(selectedExercise)?selectedExercise:exerciseNames.includes(preferredExercise)?preferredExercise:exerciseNames[0]||'';
  const performance=allSessions.filter(s=>s.exerciseLogs.some(e=>canonicalExerciseKey(e.exercise)===canonicalExerciseKey(selected)&&e.setLogs.some(set=>set.reps!==null||set.weightKg!==null))).map(s=>{const entries=s.exerciseLogs.filter(e=>canonicalExerciseKey(e.exercise)===canonicalExerciseKey(selected)&&e.setLogs.some(set=>set.reps!==null||set.weightKg!==null));const actual=entries.flatMap(entry=>entry.setLogs),weighted=actual.filter(set=>set.reps!==null&&set.weightKg!==null);return {date:new Date(s.completedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}),timestamp:Date.parse(s.completedAt),reps:actual.reduce((n,set)=>n+(set.reps||0),0),weightKg:actual.some(set=>set.weightKg!==null)?Math.max(...actual.map(set=>set.weightKg||0)):null,volume:weighted.length?weighted.reduce((n,set)=>n+(set.reps||0)*(set.weightKg||0),0):null,sets:entries.reduce((sum,entry)=>sum+entry.setsCompleted,0)}}).sort((a,b)=>a.timestamp-b.timestamp);
  const visiblePerformance=performance.filter(item=>{
    if(range>=0)return !range||item.timestamp>=now.getTime()-range*86400000;
    const date=new Date(item.timestamp).toLocaleDateString('sv-SE');
    return (!rangeStart||date>=rangeStart)&&(!rangeEnd||date<=rangeEnd);
  });
  const bestWeight=Math.max(0,...performance.map(x=>x.weightKg||0)),bestReps=Math.max(0,...performance.map(x=>x.reps));
  const weeklyFeedback=sessions.filter(x=>x.feedback).slice(0,3).map(x=>x.feedback!),hardCount=weeklyFeedback.filter(f=>f.difficulty==='too-hard').length,painCount=weeklyFeedback.filter(f=>f.discomfort).length;
  const insight=history.length<2?'Complete more guided workouts to unlock week-to-week comparisons.':painCount?'You reported discomfort in recent workout feedback. FitSpark will hold the next block’s progression when you generate a new plan. Stop movements that cause pain.':hardCount>=2?'You have rated multiple recent sessions too difficult. Consider keeping the current dose and using the plan’s lighter-session control.':volumeChange!==null?`Recorded weighted training volume ${volumeChange>=0?'increased':'decreased'} ${Math.abs(volumeChange)}% versus last week. This reflects logged load × reps, not muscle growth.`:'Complete comparable sessions in consecutive weeks to see a reliable workload trend.';
  const calendar=Array.from({length:28},(_,i)=>{const date=new Date();date.setHours(0,0,0,0);date.setDate(date.getDate()-(27-i));const key=date.toLocaleDateString('en-CA');return {key,label:new Intl.DateTimeFormat('en',{weekday:'short',day:'numeric'}).format(date),count:allSessions.filter(x=>new Date(x.completedAt).toLocaleDateString('en-CA')===key).length}});
  const focusCounts=new Map<string,number>();for(const s of sessions)for(const group of s.muscleGroups)focusCounts.set(group,(focusCounts.get(group)||0)+1);
  const hasFeedback=history.some(item=>item.feedback);
  async function applyFeedbackRecommendation(){if(!hasFeedback)return;if(!window.confirm('Generate the next plan using your recent workout performance and feedback? This updates the upcoming week.'))return;setApplying(true);setApplyMessage('');try{const result=await api<{plan:WorkoutPlan}>('/api/me/plan/generate',{method:'POST',body:'{}'});setApplyMessage(result.plan.progressionNote||'The next plan reflects your latest saved feedback.')}catch(reason){setApplyMessage(reason instanceof Error?reason.message:'Could not update the next plan.')}finally{setApplying(false)}}
  if(loading)return <LoadingProgress/>;
  return <><div className="page-intro"><Eyebrow>YOUR TRAINING, MADE VISIBLE</Eyebrow><h2>Progress & insights</h2><p>Every number below comes from your saved workout sessions and exercise logs. Unlogged data is left out.</p></div>
    <section className="progress-hero"><div><span className="dashboard-overline">FITSPARK INSIGHTS</span><h3>Your next step, based on your records</h3><p>{insight}</p>{applyMessage&&<small className="progress-apply-message" role="status">{applyMessage}</small>}</div><div className="progress-hero-actions"><button className="progress-apply-button" disabled={!hasFeedback||applying} onClick={()=>void applyFeedbackRecommendation()}>{applying?'Updating plan…':'Apply feedback to next plan'}</button><Link className="hero-cta" to="/plan">Open training plan <ArrowRight size={16}/></Link></div></section>
    <WeeklyGoal completed={completedDays.size}/>
    <div className="progress-metrics"><article><small>WORKOUTS RECORDED</small><strong>{completedAll}</strong><span>{allThisWeek.length} this week</span></article><article><small>WEEKLY CONSISTENCY</small><strong>{consistency===null?'—':`${consistency}%`}</strong><span>{consistency===null?'Create a training plan':`${scheduledCompleted} of ${plannedCount} scheduled workouts`}</span></article><article><small>TRAINING TIME</small><strong>{totalMinutes}</strong><span>minutes recorded</span></article><article><small>WORKOUT STREAK</small><strong>{currentStreak} <i>days</i></strong><span>Longest: {longest} days</span></article><article><small>WEIGHTED VOLUME</small><strong>{volumeNow.toLocaleString()} <i>kg·reps</i></strong><span>{volumeChange===null?'Need last week data to compare':`${volumeChange>=0?'+':''}${volumeChange}% vs last week`}</span></article><article><small>PERSONAL RECORDS</small><strong>{personalRecords}</strong><span>New logged exercise bests</span></article></div>
    <div className="progress-layout"><section className="progress-card progress-strength"><div className="progress-card-head"><div><span className="dashboard-overline">EXERCISE HISTORY</span><h3>Strength progression</h3></div><label>Exercise<select value={selected} onChange={e=>setSelectedExercise(e.target.value)} disabled={!exerciseNames.length}>{exerciseNames.map(name=><option key={name}>{name}</option>)}</select></label></div>{performance.length?<><div className="progress-chart-controls"><label>Measure<select value={metric} onChange={e=>setMetric(e.target.value as 'reps'|'weightKg'|'volume')}><option value="reps">Repetitions per session</option><option value="weightKg">Heaviest logged set (kg)</option><option value="volume">Weighted volume (kg·reps)</option></select></label><label>Date range<select value={range} onChange={event=>setRange(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={0}>All time</option><option value={-1}>Custom dates</option></select></label>{range===-1&&<><label>From<input type="date" value={rangeStart} max={rangeEnd||undefined} onChange={event=>setRangeStart(event.target.value)}/></label><label>Through<input type="date" value={rangeEnd} min={rangeStart||undefined} onChange={event=>setRangeEnd(event.target.value)}/></label></>}</div>{!visiblePerformance.length&&<p role="status">No recorded sets in this date range.</p>}<div className="progress-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={visiblePerformance}><CartesianGrid stroke="#ffffff14" vertical={false}/><XAxis dataKey="date" tick={{fill:'#b8bdc8',fontSize:12}} axisLine={{stroke:'#555a68'}} tickLine={false}/><YAxis width={54} tick={{fill:'#b8bdc8',fontSize:12}} axisLine={false} tickLine={false} allowDecimals={false}/><Tooltip contentStyle={{background:'#181a25',border:'1px solid #a35bff66',borderRadius:10,color:'#f4f4f7'}}/><Line type="monotone" dataKey={metric} name={metric==='reps'?'Repetitions':metric==='weightKg'?'Heaviest set (kg)':'Weighted volume (kg·reps)'} stroke="#b4ff3b" strokeWidth={3} dot={{r:4,fill:'#b4ff3b',stroke:'#11131b',strokeWidth:2}} activeDot={{r:6}} connectNulls={false}/></LineChart></ResponsiveContainer></div><div className="progress-best-row"><span>Recorded bests for {selected}</span><b>{bestReps} reps</b><b>{bestWeight?`${bestWeight} kg`:'No weight logged'}</b></div></>:<div className="progress-empty"><Dumbbell size={25}/><b>No exercise performance recorded yet</b><p>During Guided Workout, enter the reps and optional load you actually complete. FitSpark will chart those records here.</p><Link to="/plan">Start from your plan <ArrowRight size={14}/></Link></div>}</section>
      <section className="progress-card"><div className="progress-card-head"><div><span className="dashboard-overline">LAST 28 DAYS</span><h3>Training calendar</h3></div></div><div className="progress-calendar" aria-label="Workout activity over the last 28 days">{calendar.map(day=><span key={day.key} title={`${day.label}: ${day.count} recorded ${day.count===1?'session':'sessions'}`} className={day.count?'is-active':''} data-count={day.count}>{day.label}</span>)}</div><small className="progress-footnote">A gym check-in is not recorded as a workout in FitSpark.</small></section>
      <section className="progress-card"><div className="progress-card-head"><div><span className="dashboard-overline">THIS WEEK VS LAST WEEK</span><h3>Weekly review</h3></div></div><div className="progress-review-row"><span>Guided sessions</span><b>{thisWeek.length} <i>vs</i> {lastWeek.length}</b></div><div className="progress-review-row"><span>Training minutes</span><b>{thisWeek.reduce((n,x)=>n+x.minutes,0)} <i>vs</i> {lastWeek.reduce((n,x)=>n+x.minutes,0)}</b></div><div className="progress-review-row"><span>Weighted volume</span><b>{volumeNow.toLocaleString()} <i>vs</i> {volumePrior.toLocaleString()} kg·reps</b></div><small className="progress-footnote">Comparisons use saved session data only. A zero or missing comparison is not shown as improvement.</small></section>
      <section className="progress-card"><div className="progress-card-head"><div><span className="dashboard-overline">TRAINING DISTRIBUTION</span><h3>Body-part focus</h3></div></div>{focusCounts.size?<div className="progress-muscles">{[...focusCounts].sort((a,b)=>b[1]-a[1]).map(([name,count])=><div key={name}><span>{name}</span><div><i style={{width:`${Math.max(8,count/Math.max(...focusCounts.values())*100)}%`}}/></div><b>{count} sessions</b></div>)}</div>:<div className="progress-empty"><p>Body-part trends appear after a completed guided session with a saved plan focus.</p></div>}<small className="progress-footnote">This reflects sessions focused on each category, not muscle growth.</small></section>
      <section className="progress-card progress-feedback"><div className="progress-card-head"><div><span className="dashboard-overline">YOUR RECENT FEEDBACK</span><h3>How training has felt</h3></div></div>{sessions.filter(x=>x.feedback).slice(0,3).length?sessions.filter(x=>x.feedback).slice(0,3).map(s=><div className="progress-review-row" key={s.id}><span>{new Date(s.completedAt).toLocaleDateString()} · {s.focus}</span><b>{s.feedback!.difficulty.replace('-',' ')}{s.feedback!.discomfort?' · discomfort noted':''}</b></div>):<div className="progress-empty"><p>After a Guided Workout, use the brief check-in so future plan suggestions can respond to how training felt.</p></div>}{painCount>0&&<p className="progress-safety-note">Recent discomfort is recorded. Do not exercise through pain; consult a qualified professional for persistent or concerning symptoms.</p>}</section>
    </div><p className="progress-footnote progress-disclaimer">Volume means recorded external load × repetitions. Bodyweight repetitions are shown separately; they are not converted into a fabricated strength score. Fitness assessment history, goals, recovery, body measurements, photos, PDF reports, and gym attendance are not yet connected.</p>
  </>;
}
