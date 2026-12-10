import { routeModules, prepareRoute } from '../lib/route-modules';
import './workout-calendar.css';
import { calendarDate, dateLabel as formatCalendarDate, sessionLink, shiftCalendarDate, useLocalDay, useWorkoutCalendarRevision, notifyWorkoutCalendar } from '../lib/workout-calendar';
import { canonicalExerciseKey, canonicalExerciseName } from '../lib/exercise-identity.mjs';
import { homeCategories, homeEquipment, homeRequirements, selectHomeExercises } from '../lib/home-workout.mjs';
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity as ActivityIcon, ArrowRight, CalendarDays, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, Clock3, Dumbbell, Flame, HeartPulse, Home, Leaf, MapPin, Minus, Play, Plus, Search, Moon, Sparkles, Target, UserRound } from 'lucide-react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api, type Activity, type Exercise, type WorkoutPlan } from '../lib/api';
import { useAuth } from '../app/AuthContext';
import { AppShell, Button, Eyebrow, SectionTitle } from '../app/ui';


import { demonstrationStatus, ExerciseVideoAttribution, ExerciseVideoRows, useExerciseVideos } from './ExerciseVideoRows';




function Loading(){return <div className="panel loading-panel">Loading your FitSpark space…</div>}
function exerciseBounds(phase:string){return /warm/i.test(phase)?{min:3,max:6}:/stretch|cool/i.test(phase)?{min:3,max:5}:{min:8,max:11}}
function GoalRing({label,value,progress,color}:{label:string;value:string;progress:number;color:'lime'|'purple'}){const r=33,circumference=2*Math.PI*r,offset=circumference*(1-Math.max(0,Math.min(100,progress))/100);return <div className="goal-ring"><svg viewBox="0 0 84 84" role="img" aria-label={`${label}: ${value}`}><circle className="ring-track" cx="42" cy="42" r={r}/><circle className={`ring-value ${color}`} cx="42" cy="42" r={r} strokeDasharray={circumference} strokeDashoffset={offset}/><text x="42" y="46" textAnchor="middle">{Math.round(progress)}%</text></svg><span>{label}</span><b>{value}</b></div>}
import Readiness from './Readiness';

function Dashboard(){
  const localDay=useLocalDay();
  const calendarRevision=useWorkoutCalendarRevision();
  const [nutritionToday,setNutritionToday]=useState<{logs:{calories:number;proteinG:number}[];water:{amountMl:number}[]}>();
  useEffect(()=>{api<{logs:{calories:number;proteinG:number}[];water:{amountMl:number}[]}>(`/api/me/nutrition?date=${new Date().toLocaleDateString('sv-SE')}`).then(setNutritionToday).catch(()=>{});},[]);
  const {user}=useAuth();
  const [plan,setPlan]=useState<WorkoutPlan|null>(null),[activities,setActivities]=useState<Activity[]>([]),[loading,setLoading]=useState(true);
  useEffect(()=>{Promise.all([api<{plan:WorkoutPlan}>('/api/me/plan').catch(()=>null),api<{activities:Activity[]}>('/api/me/activities'),api<{history:Array<{id:string;focus:string;minutes:number;completedAt:string;completedDate?:string;completionPercent:number}>}>('/api/me/workouts/history')]).then(([p,a,h])=>{setPlan(p?.plan||null);const completed=h.history.map(x=>({...x,exercise:x.focus,sets:0,reps:0,weightKg:null,setLogs:[],kind:x.completionPercent===100?'workout' as const:undefined}));setActivities([...completed,...a.activities].sort((x,y)=>Date.parse(y.completedAt)-Date.parse(x.completedAt)))}).finally(()=>setLoading(false))},[localDay,calendarRevision]);
  const labels=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const now=new Date(),todayIndex=(now.getDay()+6)%7,today=labels[todayIndex];
  const startOfWeek=new Date(now);startOfWeek.setHours(0,0,0,0);startOfWeek.setDate(now.getDate()-todayIndex);
  const activityDate=(activity:Activity)=>activity.completedDate||calendarDate(new Date(activity.completedAt));
  const firstDate=calendarDate(startOfWeek);
  const weekActivities=activities.filter(activity=>Number.isFinite(Date.parse(activity.completedAt))&&activityDate(activity)>=firstDate&&activityDate(activity)<=localDay);
  const completedThisWeek=plan?.completedCount||0;
  const minutes=weekActivities.reduce((n,a)=>n+a.minutes,0);
  const dailyCounts=labels.map((_,i)=>weekActivities.filter(a=>{return activityDate(a)===shiftCalendarDate(firstDate,i)}).length);
  const dailyMinutes=labels.map((_,i)=>weekActivities.filter(a=>{return activityDate(a)===shiftCalendarDate(firstDate,i)}).reduce((sum,a)=>sum+a.minutes,0));
  const maxCount=Math.max(1,...dailyCounts),activeDays=dailyCounts.filter(n=>n>0).length;
  const maxDailyMinutes=Math.max(1,...dailyMinutes),minutePoints=dailyMinutes.map((n,i)=>`${50+i*100},${105-(n/maxDailyMinutes*72)}`).join(' ');
  const todayPlan=plan?.days.find(d=>d.scheduledDate===localDay),target=plan?.scheduledCount||0;
  const restDays=plan?.days.filter(d=>d.status==='rest').length||0;
  const recent=activities.slice(0,4),weighted=activities.filter(a=>a.weightKg!==null),weightedTrend=weighted.slice(0,6).reverse(),maxRecordedWeight=Math.max(1,...weightedTrend.map(a=>a.weightKg||0)),bestLift=weighted.reduce<Activity|null>((best,a)=>!best||(a.weightKg||0)>(best.weightKg||0)?a:best,null);
  const dateLabel=new Intl.DateTimeFormat('en',{weekday:'long',month:'long',day:'numeric'}).format(now),a=user?.assessment,assessmentEquipment=Array.isArray(a?.equipment)?a.equipment:[],assessmentDays=Array.isArray(a?.workoutDays)?a.workoutDays:[];
  return <div className="dashboard-page">
    <div className="dashboard-greeting"><div><span className="dashboard-overline">{dateLabel.toUpperCase()} <i>·</i> YOUR FITNESS OVERVIEW</span><h2>Welcome back, <em>{user?.fullName?.split(' ')[0]||'there'}.</em></h2><p>{a?`${a.goal} · ${a.workoutLocation} training`:'A little movement, on your terms.'} {todayPlan?.status==='planned'?'· Your session is ready for today.':todayPlan?.status==='completed'?'· Today’s session is complete.':''}</p></div><div className="dashboard-quick"><Link className="dashboard-log dashboard-log-primary" to={todayPlan?.status==='planned'&&plan?sessionLink(plan,todayPlan):'/home-workouts'}><Play size={15}/> {todayPlan?.status==='planned'?'Start today’s workout':'Start a workout'}</Link><Link className="dashboard-log" to="/strength"><Plus size={15}/> Log activity</Link></div></div>
    {loading?<Loading/>:<>
      <section className="metrics-strip">
        <article className="metric-card metric-primary"><span className="metric-label">SESSIONS THIS WEEK</span><strong>{weekActivities.length}<small> logged</small></strong><span className="metric-foot">Completed sessions + logs</span><div className="metric-sparkline">{dailyCounts.map((n,i)=><i key={i} style={{height:`${Math.max(5,n/maxCount*100)}%`}}/>)}</div></article>
        <article className="metric-card"><span className="metric-label">ACTIVE TIME</span><strong>{minutes}<small> min</small></strong><span className="metric-foot">Recorded this week</span><span className="metric-icon"><Clock3 size={16}/></span></article>
        <article className="metric-card"><span className="metric-label">ACTIVE DAYS</span><strong>{activeDays}<small> / 7</small></strong><span className="metric-foot">Days with logged movement</span><span className="metric-icon metric-icon-lime"><ActivityIcon size={16}/></span></article>
        <article className="metric-card"><span className="metric-label">WEEKLY PLAN</span><strong>{target?`${completedThisWeek} / ${target}`:'—'}<small>{target?' complete':' not set'}</small></strong><span className="metric-foot">Scheduled workouts completed</span><span className="metric-icon metric-icon-purple"><Target size={16}/></span></article>
      </section>
      <div className="dashboard-grid dashboard-main-grid">
        <section className="dashboard-panel chart-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">YOUR ACTIVITY</span><h3>Weekly activity overview</h3></div><span className="panel-period">MON — SUN</span></div><div className="activity-chart" role="img" aria-label={`Sessions and active minutes per weekday: ${dailyCounts.map((n,i)=>`${labels[i]} ${n} sessions, ${dailyMinutes[i]} minutes`).join('; ')}`}><div className="chart-guides"><i/><i/><i/></div><div className="chart-bars">{dailyCounts.map((n,i)=><div className={`chart-column ${i===todayIndex?'chart-today':''}`} key={labels[i]} title={`${n} ${n===1?'session':'sessions'} · ${dailyMinutes[i]} active minutes`}><div className="chart-bar-track"><span style={{height:`${n?Math.max(15,n/maxCount*100):3}%`}}><b>{n||''}</b></span></div><small>{labels[i]}</small></div>)}</div><svg className="activity-minute-line" viewBox="0 0 700 115" preserveAspectRatio="none" aria-hidden="true"><polyline points={minutePoints}/>{dailyMinutes.map((n,i)=><circle key={labels[i]} cx={50+i*100} cy={105-(n/maxDailyMinutes*72)} r="3"/>)}</svg></div><div className="chart-legend"><span><i/> Completed sessions</span><span><i className="legend-purple"/> Active minutes</span><b>{weekActivities.length} <small>logged this week</small></b></div></section>
        <section className="dashboard-panel goal-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">CONSISTENCY, YOUR WAY</span><h3>Weekly goal progress</h3></div><Target size={16}/></div>{target?<div className="goal-rings"><GoalRing label="Workouts" value={`${Math.min(completedThisWeek,target)} / ${target}`} progress={completedThisWeek/target*100} color="lime"/><GoalRing label="Recovery days" value={`${restDays} days`} progress={restDays/7*100} color="purple"/></div>:<div className="goal-empty"><p>Set up a training plan to see your weekly goals here.</p><Link to="/assessment">Build your plan <ArrowRight size={14}/></Link></div>}<div className="goal-foot">Progress uses your completed sessions and logged minutes.</div></section>
      </div>
      <div className="dashboard-grid dashboard-feature-grid">
        <section className="dashboard-panel focus-panel focus-feature"><div className="focus-feature-art"><span className="feature-orbit orbit-one"/><span className="feature-orbit orbit-two"/><Dumbbell size={27}/><small>F / TRAINING CLUB</small></div><div className="focus-feature-copy"><span className="dashboard-overline">TODAY’S WORKOUT</span><h3>{todayPlan?.status==='planned'||todayPlan?.status==='completed'?todayPlan.focus:todayPlan?.focus||'Find your next session'}</h3>{todayPlan?.status==='planned'||todayPlan?.status==='completed'?<><div className="focus-meta"><span><CalendarDays size={14}/>{todayPlan.phases.length} phases</span><span><Dumbbell size={14}/>{todayPlan.phases.reduce((n,p)=>n+p.exercises.length,0)} exercises</span></div><p className="focus-copy">{todayPlan.muscleGroups?.join(' · ')||todayPlan.focus} · {todayPlan.status==='completed'?'Session complete':'A plan shaped around your week'}</p><Link className="panel-cta" to={plan?sessionLink(plan,todayPlan):'/plan'}>{todayPlan.status==='completed'?'View completed session':'Start workout'} <ArrowRight size={15}/></Link></>:<><p className="focus-copy">{plan?'Recovery day. Take it easy or choose a short movement session.':'Create your personalised plan to see today’s session.'}</p><Link className="panel-cta" to={plan?'/home-workouts':'/assessment'}>{plan?'Choose a workout':'Build your plan'} <ArrowRight size={15}/></Link></>}</div></section>
        <section className="dashboard-panel schedule-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">STAY IN YOUR RHYTHM</span><h3>Your training week</h3></div><Link className="panel-text-link" to="/plan">Full plan <ArrowRight size={14}/></Link></div>{plan?<div className="schedule-days">{plan.days.map(day=><div key={day.day} className={`${day.status==='planned'||day.status==='completed'?'schedule-planned':''} ${day.day===today?'schedule-today':''}`} title={`${day.day}: ${day.focus} · ${day.displayStatus}`}><small>{day.day}</small><span>{day.status==='completed'?'✓':day.status==='planned'?'●':'—'}</span></div>)}</div>:<div className="schedule-empty"><p>Your weekly schedule appears after your assessment.</p><Link to="/assessment">Start your assessment ↗</Link></div>}</section>
      </div>
      <Readiness/>
      <div className="dashboard-grid dashboard-grid-lower dashboard-insight-grid">
        <section className="dashboard-panel recent-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">SESSION HISTORY</span><h3>Recent activity</h3></div><Link className="panel-text-link" to="/strength">View all <ArrowRight size={14}/></Link></div>{recent.length?recent.map(activity=><div className="recent-row" key={activity.id}><span className="recent-icon"><Dumbbell size={15}/></span><span><b>{activity.exercise}</b><small>{new Date(activity.completedAt).toLocaleDateString()} · {activity.minutes} min{activity.kind?' · completed':''}</small></span><Check size={15}/></div>):<p className="empty-activity">Your logged workouts will collect here. Start a session or log one after training.</p>}</section>
        <section className="dashboard-panel strength-spotlight"><div className="dash-panel-head"><div><span className="dashboard-overline">YOUR RECORDED LIFTS</span><h3>Strength progress</h3></div><ChartNoAxesCombined size={16}/></div>{bestLift?<><div className="lift-highlight"><b>{bestLift.exercise}</b><strong>{bestLift.weightKg} <small>kg</small></strong><span>Heaviest weight in your saved sessions</span></div><div className="lift-history" role="img" aria-label={`Recent logged weights for ${weightedTrend.map(a=>a.exercise).join(', ')}: ${weightedTrend.map(a=>`${a.weightKg} kilograms`).join(', ')}`}>{weightedTrend.map(activity=><span key={activity.id} title={`${activity.weightKg} kg · ${new Date(activity.completedAt).toLocaleDateString()}`}><i style={{height:`${Math.max(8,(activity.weightKg||0)/maxRecordedWeight*100)}%`}}/><small>{new Date(activity.completedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</small></span>)}</div><p className="strength-foot">Last {weightedTrend.length} weighted {weightedTrend.length===1?'entry':'entries'} shown</p></>:<div className="insight-empty"><p>No weighted lifts logged yet. Record a session to start your strength history.</p><Link to="/strength">Track a workout <ArrowRight size={14}/></Link></div>}</section>
        <section className="dashboard-panel nutrition-spotlight"><div className="dash-panel-head"><div><span className="dashboard-overline">NUTRITION SNAPSHOT</span><h3>Fuel your day</h3></div><Leaf size={17}/></div><div className="insight-empty"><p>{nutritionToday?.logs.length || nutritionToday?.water.length ? `${nutritionToday.logs.reduce((n,x)=>n+x.calories,0)} kcal · ${nutritionToday.logs.reduce((n,x)=>n+x.proteinG,0)} g protein · ${nutritionToday.water.reduce((n,x)=>n+x.amountMl,0)} ml water logged today` : 'Log meals or water to see today’s totals.'}</p><Link to="/nutrition">Explore meal ideas <ArrowRight size={14}/></Link></div></section>
      </div>
      <div className="dashboard-grid dashboard-bottom-grid">
        <section className="dashboard-panel snapshot-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">A PLAN THAT FITS YOU</span><h3>Fitness snapshot</h3></div><Link className="panel-text-link" to="/profile">Edit profile <ArrowRight size={14}/></Link></div>{a?<div className="snapshot-items"><span><small>FOCUS</small><b>{a.goal||'Set your goal'}</b></span><span><small>EXPERIENCE</small><b>{a.fitnessLevel||'Not set'}</b></span><span><small>TRAINING</small><b>{a.workoutLocation||'Home'} · Flexible sessions</b></span><span><small>WEEKLY RHYTHM</small><b>{assessmentDays.join(' · ')||'Choose your days'}</b></span><span><small>EQUIPMENT</small><b>{assessmentEquipment.length?assessmentEquipment.slice(0,3).join(', '):'Bodyweight'}</b></span></div>:<div className="insight-empty"><p>Your assessment creates a more personal snapshot.</p><Link to="/assessment">Start assessment <ArrowRight size={14}/></Link></div>}</section>
        <section className="dashboard-panel quickstart-panel"><div className="dash-panel-head"><div><span className="dashboard-overline">MAKE A START</span><h3>Quick-start workouts</h3></div></div><div className="quickstart-links"><Link to="/plan"><Dumbbell size={15}/><span>Strength<small>Your training plan</small></span><ArrowRight size={14}/></Link><Link to="/home-workouts"><Home size={15}/><span>At home<small>Build a session</small></span><ArrowRight size={14}/></Link><Link to="/exercises"><HeartPulse size={15}/><span>Explore moves<small>Choose a focus</small></span><ArrowRight size={14}/></Link><Link to="/gyms"><MapPin size={15}/><span>Find gyms<small>Directory preview</small></span><ArrowRight size={14}/></Link></div></section>
      </div>
    </>}
  </div>
}
function Stat({icon,label,value,note}:{icon:React.ReactNode;label:string;value:React.ReactNode;note:string}){return <div className="stat-card"><span className="stat-icon">{icon}</span><small>{label}</small><b>{value}</b><span className="stat-note">{note}</span></div>}
type PlanWeek = {plan:WorkoutPlan;currentWeek:string;recordedWeek:boolean;legacyHistory:Array<{id:string;focus:string;date:string;completionPercent:number}>;guidance?:{reason:string}};

function mondayFor(date:string) {
  return shiftCalendarDate(date,-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7));
}

function PlanPage(){
  const {user}=useAuth();
  const localDay=useLocalDay();
  const calendarRevision=useWorkoutCalendarRevision();
  const [selectedDate,setSelectedDate]=useState<string|null>(null);
  const [weeks,setWeeks]=useState<Record<string,PlanWeek>>({});
  const [failure,setFailure]=useState<{week:string;message:string;needsAssessment:boolean}|null>(null);
  const [reload,setReload]=useState(0);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false);
  const cache=useRef(new Map<string,PlanWeek>());
  const date=selectedDate??localDay;
  const week=mondayFor(date);
  const entry=weeks[week];
  const plan=entry?.plan;
  const current=entry?.currentWeek===week;
  const today=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(localDay+'T12:00:00Z').getUTCDay()];

  useEffect(()=>{
    cache.current.clear();
    setWeeks({});
    setFailure(null);
  },[user?.id,localDay,calendarRevision,reload]);

  useEffect(()=>{
    let active=true;
    const requests=cache.current;
    const cached=requests.get(week);
    if(cached)setWeeks(previous=>({...previous,[week]:cached}));
    else void api<PlanWeek>('/api/me/plan?week='+week).then(result=>{
      if(!active)return;
      if(requests.size>=5)requests.delete(requests.keys().next().value!);
      requests.set(week,result);
      setWeeks(Object.fromEntries(requests));
      setFailure(null);
    }).catch(reason=>{
      if(active)setFailure({week,message:reason instanceof Error?reason.message:'Could not load this date.',needsAssessment:reason instanceof ApiError&&reason.status===409});
    });
    return ()=>{active=false;};
  },[week,user?.id,localDay,calendarRevision,reload]);

  useEffect(()=>{
    if(!entry)return;
    const adjacent=[shiftCalendarDate(date,-1),shiftCalendarDate(date,1)].map(mondayFor).find(candidate=>candidate!==week);
    if(!adjacent||adjacent===entry.currentWeek||cache.current.has(adjacent))return;
    let active=true;
    void api<PlanWeek>('/api/me/plan?week='+adjacent).then(result=>{
      if(!active||cache.current.size>=5)return;
      cache.current.set(adjacent,result);
      setWeeks(previous=>({...previous,[adjacent]:result}));
    }).catch(()=>{});
    return ()=>{active=false;};
  },[entry,date,week]);

  function navigateDate(next:string|null){
    setSelectedDate(next===localDay?null:next);
    setError('');
    setNotice('');
  }
  async function persist(next:WorkoutPlan){
    if(!entry)return false;
    setSaving(true);setNotice('');
    try {
      const r=await api<{plan:WorkoutPlan}>('/api/me/plan',{method:'PUT',body:JSON.stringify(next)});
      const saved={...entry,recordedWeek:true,plan:r.plan};
      cache.current.set(r.plan.weekStart,saved);
      setWeeks(previous=>({...previous,[r.plan.weekStart]:saved}));
      setError('');setNotice('Your schedule is saved.');
      return true;
    }catch(e){setError(e instanceof Error?e.message:'Could not save your plan.');return false;}
    finally{setSaving(false);}
  }
  async function regenerate(){
    if(!entry||!window.confirm('Generate the next week? Your current schedule and workout history will be kept.'))return;
    setSaving(true);setError('');setNotice('');
    try{
      const {plan:generated}=await api<{plan:WorkoutPlan}>('/api/me/plan/generate',{method:'POST',body:'{}'});
      const next={...entry,plan:generated,recordedWeek:true,legacyHistory:[]};
      cache.current.set(generated.weekStart,next);
      setWeeks(previous=>({...previous,[generated.weekStart]:next}));
      setSelectedDate(generated.weekStart);
      setNotice('Next week is ready.');
    }catch(e){setError(e instanceof Error?e.message:'Could not generate a new plan.');}
    finally{setSaving(false);}
  }
  async function replace(dayIndex:number,phaseIndex:number,exerciseIndex:number,replacement:string){if(!plan)return;const next={...plan,days:plan.days.map((d,di)=>di!==dayIndex?d:{...d,phases:d.phases.map((p,pi)=>pi!==phaseIndex?p:{...p,exercises:p.exercises.map((x,xi)=>xi===exerciseIndex?replacement:x)})})};await persist(next)}
  async function addExercise(dayIndex:number,phaseIndex:number,name:string){if(!plan)return;const day=plan.days[dayIndex],phase=day.phases[phaseIndex],bounds=exerciseBounds(phase.name);if(phase.exercises.length>=bounds.max||phase.exercises.includes(name))return;const next={...plan,days:plan.days.map((d,di)=>di!==dayIndex?d:{...d,phases:d.phases.map((p,pi)=>pi!==phaseIndex?p:{...p,exercises:[...p.exercises,name]})})};await persist(next)}
  async function removeExercise(dayIndex:number,phaseIndex:number,exerciseIndex:number){if(!plan)return;const phase=plan.days[dayIndex].phases[phaseIndex],bounds=exerciseBounds(phase.name);if(phase.exercises.length<=bounds.min)return;const next={...plan,days:plan.days.map((d,di)=>di!==dayIndex?d:{...d,phases:d.phases.map((p,pi)=>pi!==phaseIndex?p:{...p,exercises:p.exercises.filter((_,xi)=>xi!==exerciseIndex)})})};await persist(next)}
  const i=plan?.days.findIndex(day=>day.scheduledDate===date)??-1;
  const d=i>=0?plan?.days[i]:undefined;
  const beginner=!!user?.assessment?.fitnessLevel&&/can't catch|off fitness/i.test(user.assessment.fitnessLevel);
  const start=Boolean(d&&current&&d.status==='planned'&&!d.catalogLimitation&&
    (d.displayStatus==='Start Workout'||d.displayStatus==='In Progress'));
  const dayError=failure?.week===week?failure:null;
  const oldWorkouts=entry?.legacyHistory.filter(item=>item.date===date)||[];
  return <>
   <section className="weekly-calendar daily-calendar" aria-label="Daily workout schedule">
     <header className="weekly-calendar-header daily-calendar-header">
       <button type="button" className="weekly-calendar-arrow" aria-label="Previous day" disabled={saving} onClick={()=>navigateDate(shiftCalendarDate(date,-1))}><ChevronLeft size={18}/></button>
       <div className="weekly-calendar-heading">
         <h2 aria-live="polite"><time dateTime={date}>{formatCalendarDate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</time></h2>
         <div className="daily-date-controls">
         <button type="button" aria-current={date===localDay?"date":undefined} className="weekly-calendar-reset" disabled={saving} onClick={()=>navigateDate(null)}>Today</button>
         <input className="daily-date-picker" aria-label="Choose date" type="date" value={date} disabled={saving} onChange={event=>{if(/^\d{4}-\d{2}-\d{2}$/.test(event.target.value))navigateDate(event.target.value);}}/>
         </div>
       </div>
       <button type="button" className="weekly-calendar-arrow" aria-label="Next day" disabled={saving} onClick={()=>navigateDate(shiftCalendarDate(date,1))}><ChevronRight size={18}/></button>
     </header>
     {dayError&&(dayError.needsAssessment?<Empty title="Your plan starts with you" text="Complete your assessment to get a personalized schedule." action="Start assessment" to="/assessment"/>:
       <div className="weekly-calendar-day-note"><p role="alert">{dayError.message}</p><Button variant="outline" onClick={()=>setReload(value=>value+1)}>Try again</Button></div>)}
     {!entry&&!dayError&&<div className="weekly-calendar-day-note" role="status">Loading this date…</div>}
     {oldWorkouts.length>0&&<div className="weekly-calendar-day-note"><h3>Recorded workouts</h3><ul>{oldWorkouts.map(item=><li key={item.id}>{item.focus} · {item.completionPercent}% performed</li>)}</ul></div>}
     {entry&&!d&&<div className="weekly-calendar-day-note">No dated schedule was saved for this date.</div>}
     {d&&(d.status==='rest'||d.status==='skipped')&&<div className="weekly-calendar-day-note daily-rest">
       <h3>{d.status==='rest'&&!d.movedTo&&<Moon size={19} aria-hidden="true"/>}{d.movedTo?'Workout rescheduled':d.status==='skipped'?'Workout skipped':'Rest Day'}</h3>
       <p>{d.movedTo?'Moved to '+formatCalendarDate(d.movedTo,{weekday:'long',day:'numeric',month:'long'})+'.':d.status==='skipped'?'This scheduled workout was skipped.':'Take time to recover and stay hydrated.'}</p>
     </div>}
     {plan&&d&&(d.status==='planned'||d.status==='completed')&&<div className="phase-list plan-overview" key={date}>
       <div className="plan-overview-top"><div><span className="plan-day-status" data-state={d.displayStatus}>{d.displayStatus}</span><h3>{d.focus}</h3>
         {d.catalogLimitation&&<p role="status">{d.catalogLimitation}</p>}
         {d.rescheduledFrom&&<p>Moved from {formatCalendarDate(d.rescheduledFrom,{day:'numeric',month:'long'})}</p>}
       </div>{start&&<Link className="hero-cta plan-start-session" to={sessionLink(plan,d,true)} onPointerEnter={()=>prepareRoute('/session')} onFocus={()=>prepareRoute('/session')}><Play size={16}/> {d.startedAt?'Resume workout':'Start workout'} <ArrowRight size={16}/></Link>}</div>
    {d.phases.map((p,pi)=><section className="plan-phase-overview" key={p.name}><header className="plan-phase-heading"><div><span>PHASE {String(pi+1).padStart(2,'0')}</span><h3>{p.name}</h3></div><b>{p.exercises.length} exercises</b></header><ExerciseVideoRows phase={p.name} names={p.exercises} beginner={beginner} day={i} phaseIndex={pi} categories={d.muscleGroups||[]} saving={saving} readOnly={!current||d.status==='completed'||Boolean(d.startedAt)} min={exerciseBounds(p.name).min} max={exerciseBounds(p.name).max} onReplace={(di,phase,ei,name)=>void replace(di,phase,ei,name)} onRemove={(di,phase,ei)=>void removeExercise(di,phase,ei)} onAdd={(di,phase,name)=>void addExercise(di,phase,name)}/></section>)}
       </div>}
     {plan&&<footer className="weekly-calendar-footer"><span>Workouts completed this week</span><strong>{plan.completedCount} / {plan.scheduledCount}</strong>
       {plan.scheduledCount>0&&<progress aria-label="Weekly workout completion" value={plan.completedCount} max={plan.scheduledCount}/>}
     </footer>}
   </section>
   {plan&&current&&<details className="daily-plan-settings"><summary>Training plan settings</summary>
     <p>{entry?.guidance?.reason||plan.progressionNote||plan.explanation}</p>
     <div className="plan-banner-actions"><Button variant="outline" disabled={saving} onClick={()=>void regenerate()}>Generate next week</Button><Link className="hero-cta" to="/assessment">Retake assessment <ArrowRight size={16}/></Link></div>
     <AdaptivePlanTools plan={plan} today={today} saving={saving} onSave={persist}/>
   </details>}
   {saving&&<p className="plan-save-status">Saving plan changes…</p>}{error&&<p className="plan-save-error" role="alert">{error}</p>}{notice&&<p className="plan-save-notice" aria-live="polite">{notice}</p>}
  </>
}
function AdaptivePlanTools({plan,today,saving,onSave}:{plan:WorkoutPlan;today:string;saving:boolean;onSave:(plan:WorkoutPlan)=>Promise<boolean>}){
  const planned=plan.days.filter(d=>d.status==='planned'&&!d.startedAt),getInitial=()=>planned.some(d=>d.day===today)?today:planned[0]?.day||'';
  const [fromDay,setFromDay]=useState(getInitial),[toDay,setToDay]=useState(''),[adaptDay,setAdaptDay]=useState(getInitial),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const source=plan.days.find(d=>d.day===fromDay),adaptTarget=plan.days.find(d=>d.day===adaptDay);
  async function move(){
    if(!source||source.status!=='planned'||!toDay)return;const target=plan.days.find(d=>d.day===toDay);if(!target||target.status==='completed')return;
    const moved={...source,day:target.day},sourceReplacement={...target,day:source.day};
    const days=plan.days.map(d=>d.day===source.day?sourceReplacement:d.day===target.day?moved:d);
    const hasCollision = days.some((day,index)=>{
      const following=days[index+1];
      if(day.status!=='planned'||following?.status!=='planned'||day.focus!==following.focus)return false;
      const prior=plan.days[index],next=plan.days[index+1];
      return prior.focus!==day.focus||next.focus!==following.focus||prior.status!=='planned'||next.status!=='planned';
    });
    if(hasCollision){setMessage('Choose a day with a recovery gap before repeating the same workout focus.');return}
    if(await onSave({...plan,days,workoutDays:days.filter(d=>d.status==='planned'||d.status==='completed').map(d=>d.day)})){setToDay('');setFromDay(target.status==='planned'?source.day:target.day)}
  }
  async function skip(){
    if(!adaptTarget||adaptTarget.status!=='planned')return;
    const days=plan.days.map(day=>day.day===adaptTarget.day?{...day,status:'skipped'}:day);
    if(await onSave({...plan,days,workoutDays:plan.workoutDays.filter(day=>day!==adaptTarget.day)})) {
      setAdaptDay(days.find(day=>day.status==='planned')?.day||'');
      setMessage('Workout skipped for this week.');
    }
  }
  async function lighten(){
    if(!adaptTarget||adaptTarget.status!=='planned')return;let removed=0;
    const phases=adaptTarget.phases.map(phase=>{const min=exerciseBounds(phase.name).min;if(phase.exercises.length<=min)return phase;removed+=phase.exercises.length-min;return {...phase,exercises:phase.exercises.slice(0,min)}});
    if(!removed){setMessage('This day already uses the minimum movement count for every phase.');return}
    if(await onSave({...plan,days:plan.days.map(d=>d.day===adaptTarget.day?{...d,phases}:d)}))setMessage(`Made ${adaptTarget.day} lighter by reducing it to the minimum counts: 3 warm-ups, 8 workout movements, and 3 stretches. There is no time target.`)
  }
  async function noEquipment(){
    if(!adaptTarget||adaptTarget.status!=='planned')return;setBusy(true);setMessage('Finding catalog alternatives…');
    try{
      const pages=await Promise.all(Array.from({length:11},(_,i)=>api<{items:Exercise[]}>('/api/exercises?'+new URLSearchParams({page:String(i+1),limit:'100',view:'guided'}))));const catalog=pages.flatMap(r=>r.items);
      const gear=/\b(barbell|dumbbell|kettlebell|cable|machine|smith|bench|band|pull-up bar|chin-up bar|medicine ball|weight plate|trx|rope|box jump|step platform|step-up|leg press|lat pulldown|pec deck|chair|stool|doorway|jump rope|rower|treadmill|elliptical)\b/i;
      const categories=adaptTarget.muscleGroups||[];let changed=0,failed='';const used=new Set<string>();
      const phases=adaptTarget.phases.map(phase=>{
        const slug=/warm/i.test(phase.name)?'warm-up':/stretch|cool/i.test(phase.name)?'stretch':'workout';
        const pool=catalog.filter(x=>x.phase===slug&&!gear.test(x.name)&&(slug!=='workout'||!categories.length||categories.includes(x.category)));
        const exercises=phase.exercises.map(name=>{if(!gear.test(name)){used.add(`${slug}:${canonicalExerciseKey(name)}`);return name}const option=pool.find(x=>!used.has(`${slug}:${canonicalExerciseKey(x.name)}`));if(!option){failed=`Could not find a catalog alternative for “${name}”.`;return name}used.add(`${slug}:${canonicalExerciseKey(option.name)}`);changed++;return canonicalExerciseName(option.name)});
        return {...phase,exercises};
      });
      if(failed)throw new Error(failed);if(!changed){setMessage('This session already has no movements that explicitly name equipment.');return}
      if(await onSave({...plan,days:plan.days.map(d=>d.day===adaptTarget.day?{...d,phases}:d)}))setMessage(`Updated ${changed} movement${changed===1?'':'s'} for a no-equipment session. The source catalog lists names only; check each movement is suitable for your space.`)
    }catch(e){setMessage(e instanceof Error?e.message:'Could not adapt this session.')}finally{setBusy(false)}
  }
  return <section className="adaptive-plan-tools"><div className="adaptive-plan-heading"><span className="dashboard-overline">FLEXIBLE BY DESIGN</span><h3>Adjust your week</h3><p>Move sessions between days or adapt the movements. Your training has no set time target.</p></div><div className="adaptive-plan-grid"><div className="adaptive-plan-card"><b>Move a workout</b><p>Reschedule a planned day. If the destination already has a workout, the two days switch.</p><div className="adaptive-fields"><label>Workout<select value={fromDay} onChange={e=>{setFromDay(e.target.value);setToDay('')}}>{planned.map(d=><option key={d.day} value={d.day}>{d.day} · {d.focus}</option>)}</select></label><label>Move to<select value={toDay} onChange={e=>setToDay(e.target.value)}><option value="">Choose a day</option>{plan.days.filter(d=>d.day!==fromDay&&d.status!=='completed'&&d.status!=='skipped'&&!d.startedAt&&d.scheduledDate>=plan.today).map(d=><option key={d.day} value={d.day}>{d.day} · {d.status==='planned'?d.focus:'Rest day'}</option>)}</select></label></div><Button variant="outline" disabled={!source||!toDay||saving} onClick={()=>void move()}>Save new schedule</Button></div><div className="adaptive-plan-card"><b>Adapt a session</b><p>Choose a day to reduce its movements to the lower count limits or replace equipment-named movements.</p><div className="adaptive-fields"><label>Workout day<select value={adaptDay} onChange={e=>setAdaptDay(e.target.value)}>{planned.map(d=><option key={d.day} value={d.day}>{d.day} · {d.focus}</option>)}</select></label></div><div className="adaptive-actions"><Button variant="outline" disabled={!adaptTarget||saving} onClick={()=>void lighten()}>Make a lighter version</Button><Button variant="outline" disabled={!adaptTarget||saving||busy} onClick={()=>void noEquipment()}>{busy?'Adapting…':'No-equipment version'}</Button><Button variant="outline" disabled={adaptTarget?.status!=='planned'||saving} onClick={()=>void skip()}>Skip this workout</Button></div>{message&&<small className="adaptive-message" aria-live="polite">{message}</small>}</div></div></section>
}
function Empty({title,text,action,to,error}:{title:string;text:string;action:string;to:string;error?:string}){return <div className="empty-state"><span className="empty-flower">✳</span><h2>{title}</h2><p>{text}</p>{error&&<small>{error}</small>}<Link className="hero-cta" to={to}>{action} <ArrowRight size={16}/></Link></div>}
function Library(){return <ExerciseLibrary/>}
function HomeWorkouts(){
  const {user}=useAuth();
  const preferred=user?.assessment?.equipment?.find(x=>/dumbbell|band|chair|bench|pull-up/i.test(x));
  const suggestedGear=/dumbbell/i.test(preferred||'')?'Dumbbells':/band/i.test(preferred||'')?'Resistance bands':/chair/i.test(preferred||'')?'Chair':/bench/i.test(preferred||'')?'Bench':/pull-up/i.test(preferred||'')?'Pull-up bar':'No equipment';
  const [category,setCategory]=useState('Upper Body'),[gear,setGear]=useState(suggestedGear),[cardio,setCardio]=useState('None'),[items,setItems]=useState<Exercise[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[saved,setSaved]=useState(false),[saving,setSaving]=useState(false);
  const [homeRetry,setHomeRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setSaved(false);
    const path='/api/exercises?view=guided&limit=100&homeFocus='+encodeURIComponent(category);
    api<{items:Exercise[];total:number}>(path).then(async first=>{
      const remaining=await Promise.all(Array.from({length:Math.max(0,Math.ceil(first.total/100)-1)},(_,index)=>
        api<{items:Exercise[]}>(path+'&page='+(index+2))));
      if(active)setItems([ ...first.items,...remaining.flatMap(result=>result.items) ]);
    }).catch(error=>{if(active){setItems([]);setError(error.message)}})
      .finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[category,homeRetry]);
  const cardioWarm=cardio!=='None';
  const reportedInjury=user?.assessment?.seriousInjuries==='Yes';
  const {warm,main,stretch}=selectHomeExercises(reportedInjury?[]:items,category,gear,cardioWarm,{fitnessLevel:user?.assessment?.fitnessLevel});
  const beginner=user?.assessment?.fitnessLevel?.toLowerCase().includes('can’t catch')||user?.assessment?.fitnessLevel?.toLowerCase().includes("can't catch")||user?.assessment?.fitnessLevel?.toLowerCase().includes('off fitness');
  async function logWorkout(){setSaving(true);setError('');try{await api('/api/me/activities',{method:'POST',body:JSON.stringify({exercise:`Home · ${category}`,kind:'workout',minutes:user?.assessment?.workoutDurationMinutes||30,sets:1,reps:1,weightKg:null})});setSaved(true);notifyWorkoutCalendar()}catch(e){setError(e instanceof Error?e.message:'Could not save this workout.')}finally{setSaving(false)}}
  const phases:[string,Exercise[],number][]=[['Warm-up',warm,cardioWarm?3:4],['Main workout',main,8],['Stretch / cool-down',stretch,3]];
  const [homePreview,setHomePreview]=useState('');const {videoFor:homeVideoFor,loading:homeVideosLoading,configured:homeVideosConfigured}=useExerciseVideos(phases.flatMap(([phase,list])=>list.map(item=>({name:item.name,exerciseId:item.id,phase}))));
  return <><div className="page-intro"><Eyebrow>NO GYM REQUIRED</Eyebrow><h2>Make room to move</h2><p>Build an at-home session with movements filtered for your focus and the equipment you have.</p></div><div className="home-builder"><label>Body-part focus<select value={category} onChange={e=>{setCategory(e.target.value);setHomePreview('');setSaved(false)}}>{homeCategories.map(x=><option key={x}>{x}</option>)}</select></label><label>Available equipment<select value={gear} onChange={e=>{setGear(e.target.value);setHomePreview('');setSaved(false)}}>{homeEquipment.map(x=><option key={x}>{x}</option>)}</select></label><label>Optional cardio warm-up<select value={cardio} onChange={e=>{setCardio(e.target.value);setHomePreview('');setSaved(false)}}>{['None','Treadmill','Stationary bike','Elliptical'].map(x=><option key={x}>{x}</option>)}</select></label></div>{error&&<p role="alert" className="form-error">{error} <button type="button" onClick={()=>setHomeRetry(value=>value+1)}>Retry loading exercises</button></p>}{loading?<Loading/>:<div className="home-session"><div className="home-session-top"><span className="hero-tag">AT HOME · {gear.toUpperCase()}</span><b>{category} focus · {warm.length+main.length+stretch.length+(cardioWarm?1:0)} movements · {user?.assessment?.workoutDurationMinutes||30} min</b></div>{phases.map(([phase,list,count])=><section className="home-phase" key={phase}><div className="phase-title"><b>{phase}</b><small>{list.length}/{count} movements</small></div>{phase==='Warm-up'&&cardioWarm&&<article><span className="home-move-number">00</span><div><b>{cardio} easy warm-up</b><small>Optional, only if you have access to it</small></div><span className="home-move-dose">5 min</span></article>}{list.map((x,i)=>{const video=homeVideoFor({name:x.name,exerciseId:x.id,phase}),isOpen=homePreview===x.name;return <article className="home-move-video-row" key={x.id}><span className="home-move-number">{String(i+1).padStart(2,'0')}</span>{video?.thumbnail?<img className="home-move-thumb" src={video.thumbnail} alt="" loading="lazy"/>:<span className="home-move-thumb home-move-thumb-empty"><Dumbbell size={17}/></span>}<div><b>{x.name}</b><small>{x.category} · {homeRequirements(x)?.join(' + ')||'Bodyweight / floor based'}{video?` · ${demonstrationStatus(video)}`:homeVideosLoading?' · Checking demo':homeVideosConfigured?' · No exact match':' · Demo setup required'}</small></div><span className="home-move-dose">{phase==='Main workout'?(beginner?'2 sets · 6–10 reps':'3 sets · 8–12 reps'):'Move at your pace'}</span>{video&&<button className="home-video-button" onClick={()=>setHomePreview(isOpen?'':x.name)} aria-expanded={isOpen}><Play size={14}/>{isOpen?'Close demo':'Watch demo'}</button>}{isOpen&&video&&<div className="home-video-preview"><iframe key={video.videoId} src={video.embedUrl+'&autoplay=1'} title={`${x.name} demonstration by ${video.channel}`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/><ExerciseVideoAttribution channel={video.channel}/><small>{video.channel} · {video.durationSeconds??'--'}s · {demonstrationStatus(video)}</small></div>}</article>})}</section>)}{(warm.length<3||main.length<8||stretch.length<3)&&<p className="tiny-note">{reportedInjury?'FitSpark needs qualified guidance before it can suggest a session for your reported injury.':'There are too few suitable exercises for this combination. Choose another focus or equipment option. No unrelated exercises have been added.'}</p>}<div className="home-session-actions"><Button variant="lime" disabled={saving||saved||main.length<8||warm.length<3||stretch.length<3} onClick={()=>void logWorkout()}>{saving?'Saving…':saved?'Session logged':'Log completed session'}</Button>{saved&&<span>Added to your activity history.</span>}</div></div>}<p className="tiny-note">Check the review status on each demonstration. Move at a comfortable pace and stop if you feel pain.</p></>}class GymsRenderBoundary extends Component<{children:ReactNode},{error:Error|null}>{state:{error:Error|null}={error:null};static getDerivedStateFromError(error:Error){return {error}}componentDidCatch(error:Error,info:unknown){console.error('FitSpark Gyms screen render failed',error,info)}render(){if(this.state.error)return <section className="gym-render-error" role="alert"><span>FITSPARK · GYMS</span><h2>This screen hit a display error</h2><p>Reload the Gyms page. If it happens again, share the technical details below so the exact failing data can be fixed.</p><details><summary>Technical details</summary><code>{this.state.error.message}</code></details><Link to="/overview">Return to dashboard <ArrowRight size={15}/></Link></section>;return this.props.children}}
function Gyms(){return <GymsRenderBoundary><Suspense fallback={<Loading/>}><GymDiscovery/></Suspense></GymsRenderBoundary>}function Profile(){const navigate=useNavigate();const {user,signOut,refreshUser}=useAuth();const [name,setName]=useState(user?.fullName||''),[msg,setMsg]=useState('');async function save(e:React.FormEvent){e.preventDefault();try{await api('/api/me/profile',{method:'PUT',body:JSON.stringify({fullName:name})});await refreshUser();setMsg('Your profile is updated.')}catch(e){setMsg(e instanceof Error?e.message:'Could not update your profile.')}}return <><div className="page-intro"><Eyebrow>YOUR FITSPARK SPACE</Eyebrow><h2>A little about you</h2><p>Review your account details and sign out when you’re finished.</p></div><form className="profile-card" onSubmit={save}><div className="profile-avatar">{user?.fullName?.charAt(0)}</div><label>Full name<input required minLength={2} maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label><label>Email address<input disabled value={user?.email||''}/></label>{msg&&<p>{msg}</p>}<div className="profile-actions"><Button type="submit" variant="lime">Save changes</Button><Button variant="outline" onClick={async()=>{await signOut();navigate('/signin',{replace:true})}}>Sign out</Button></div></form></>}
const WorkoutSession=lazy(routeModules['/session']);
const ExerciseLibrary=lazy(routeModules['/exercises']);
const ExerciseVideoAdmin=lazy(routeModules['/admin/exercise-videos']);
const Progress=lazy(routeModules['/strength']);
const Nutrition=lazy(routeModules['/nutrition']);
const GymDiscovery=lazy(routeModules['/gyms']);
const routeInfo=[['/overview','Overview',Home],['/plan','My workout plan',CalendarDays],['/session','Workout session',ActivityIcon],['/exercises','Exercise library',Search],['/home-workouts','Workout at home',Dumbbell],['/strength','Progress',ChartNoAxesCombined],['/nutrition','Diet & nutrition',Leaf],['/gyms','Find gyms',MapPin],['/admin/exercise-videos','Exercise video review',Search]] as const;
export default function App(){const location=useLocation(),navigate=useNavigate();if(location.pathname==='/session')return <Suspense fallback={<Loading/>}><WorkoutSession/></Suspense>;const active=routeInfo.find(r=>r[0]===location.pathname)||routeInfo[0];const title=active[1];return <AppShell title={title}><Routes><Route path="/" element={<Navigate to="/overview" replace/>}/><Route path="/overview" element={<Dashboard/>}/><Route path="/plan" element={<PlanPage/>}/><Route path="/exercises" element={<Suspense fallback={<Loading/>}><Library/></Suspense>}/><Route path="/home-workouts" element={<HomeWorkouts/>}/><Route path="/strength" element={<Suspense fallback={<Loading/>}><Progress/></Suspense>}/><Route path="/nutrition" element={<Suspense fallback={<Loading/>}><Nutrition/></Suspense>}/><Route path="/gyms" element={<Gyms/>}/><Route path="/admin/exercise-videos" element={<Suspense fallback={<Loading/>}><ExerciseVideoAdmin/></Suspense>}/><Route path="/profile" element={<Profile/>}/><Route path="*" element={<Navigate to="/overview" replace/>}/></Routes></AppShell>}


