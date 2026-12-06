import { useAuth } from '../app/AuthContext';
import { notifyWorkoutCalendar } from '../lib/workout-calendar';
import { canonicalExerciseName } from '../lib/exercise-identity.mjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CirclePause, CirclePlay, Clock3, Dumbbell, FastForward, Pause, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, type WorkoutPlan } from '../lib/api';
import { demonstrationStatus, ExerciseVideoAttribution, ExerciseVideoRows, useExerciseVideos } from './ExerciseVideoRows';

type Phase = {name:string;exercises:string[]};
type Movement = {key:number;phase:string;phaseIndex:number;exerciseIndex:number;name:string};
type Mode = 'overview'|'ready'|'exercise'|'rest'|'complete';
type ExerciseVideo = {videoId:string;title:string;channel:string;thumbnail:string|null;watchUrl:string;embedUrl:string;durationSeconds?:number|null;verificationStatus?:'legacy'|'approved'|'provisional';functionallyVerified?:boolean};
type LoggedSet = {reps:number|null;weightKg:number|null};
const week=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
function makeSessionId(){return window.crypto?.randomUUID?.()||`fs-${Date.now()}-${Math.random().toString(36).slice(2,12)}`}

function isTimed(_movement:Movement){return false}
function setsFor(movement:Movement,beginner:boolean){return movement.phase==='Workout'?(beginner?2:3):1}
function doseFor(movement:Movement,beginner:boolean,progressionBlock=1,progressionPercent=12){if(movement.phase!=='Workout')return 'Move at your pace';if(/plank|hold|wall sit|isometric/i.test(movement.name))return 'Hold at your pace · progress the variation when ready';const base=beginner?[6,10]:[8,12],multiplier=Math.pow(1+progressionPercent/100,Math.max(0,progressionBlock-1)),low=Math.min(20,Math.floor(base[0]*multiplier)),high=Math.min(24,Math.ceil(base[1]*multiplier));return `${low}–${high} reps`}
function Clock({seconds,label}:{seconds:number;label:string}){return <div className="guided-clock" role="timer" aria-label={`${label}: ${seconds} seconds`}><svg viewBox="0 0 220 220" aria-hidden="true"><circle className="guided-clock-track" cx="110" cy="110" r="94"/><circle className="guided-clock-value" cx="110" cy="110" r="94" style={{strokeDashoffset:590*(1-Math.max(0,Math.min(1,seconds/60)))}}/></svg><div><small>{label}</small><strong>{String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}</strong><span>SECONDS REMAINING</span></div></div>}

export default function WorkoutSession(){
  const navigate=useNavigate();
  const { user } = useAuth();
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const restDeadline=useRef(0), lastAction=useRef(0), starting=useRef(false);
  const [overviewPreview,setOverviewPreview]=useState('');
  const [params]=useSearchParams();
  const requestedDay=params.get('day')||week[(new Date().getDay()+6)%7];
  const startImmediately=params.get('start')==='1';
  const requestedWeek=params.get('week'), requestedDate=params.get('date'), requestedInstance=params.get('instance');
  const [plan,setPlan]=useState<WorkoutPlan|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [mode,setMode]=useState<Mode>('overview'),[readySeconds,setReadySeconds]=useState(3);
  const [activeIndex,setActiveIndex]=useState(0),[setCounts,setSetCounts]=useState<Record<number,number>>({}),[skipped,setSkipped]=useState<number[]>([]);
  const [performanceLogs,setPerformanceLogs]=useState<Record<number,LoggedSet[]>>({}),[repsDraft,setRepsDraft]=useState<Record<string,string>>({}),[weightDraft,setWeightDraft]=useState<Record<string,string>>({});
  const [restSeconds,setRestSeconds]=useState(60),[restRunning,setRestRunning]=useState(true),[activeSeconds,setActiveSeconds]=useState(30),[activeTimerRunning,setActiveTimerRunning]=useState(false),[paused,setPaused]=useState(false);
  const [elapsedSeconds,setElapsedSeconds]=useState(0),[soundEnabled,setSoundEnabled]=useState(false),[saving,setSaving]=useState(false),[saved,setSaved]=useState(false),[saveError,setSaveError]=useState('');
  const [sessionId,setSessionId]=useState<string>(makeSessionId),[workoutRecordId,setWorkoutRecordId]=useState(''),[feedbackSent,setFeedbackSent]=useState(false),[feedbackError,setFeedbackError]=useState('');
  const [feedbackDifficulty,setFeedbackDifficulty]=useState('about-right'),[feedbackEnergy,setFeedbackEnergy]=useState(3),[feedbackSatisfaction,setFeedbackSatisfaction]=useState(4),[feedbackDiscomfort,setFeedbackDiscomfort]=useState(false),[feedbackNotes,setFeedbackNotes]=useState('');
  const [feedbackCompletedAll,setFeedbackCompletedAll]=useState(true),[feedbackChallenging,setFeedbackChallenging]=useState<string[]>([]);
  const saveStarted=useRef(false),audioContext=useRef<AudioContext|null>(null),restBeepPlayed=useRef(false);

  useEffect(()=>{api<{plan:WorkoutPlan}>('/api/me/plan'+(requestedWeek?'?week='+encodeURIComponent(requestedWeek):'')).then(r=>setPlan(r.plan)).catch(e=>setError(e instanceof Error?e.message:'Could not load your training plan.')).finally(()=>setLoading(false))},[requestedWeek]);
  const day=plan?.days.find(d=>requestedDate?d.scheduledDate===requestedDate&&d.instanceId===requestedInstance:d.day===requestedDay);
  const startAllowed=day?.status==='planned'&&(day.scheduledDate===plan?.today||Boolean(day.startedAt&&Date.now()-Date.parse(day.startedAt)<86400000));
  const [sessionReady,setSessionReady]=useState(false);
  const progressionBlock=plan?.progressionBlock||Math.ceil((plan?.weekNumber||1)/2);
  const progressionPercent=plan?.weeklyProgressionPercent??12;
  const progressionLabel=progressionPercent===0?'USER-CONTROLLED PROGRESSION':progressionBlock===1?'BASELINE BLOCK':`+${progressionPercent}% VS PRIOR BLOCK`;
  const movements=useMemo<Movement[]>(()=>day?.phases.flatMap((phase,phaseIndex)=>phase.exercises.map((name,exerciseIndex)=>({key:0,phase:phase.name,phaseIndex,exerciseIndex,name}))).map((movement,key)=>({...movement,key}))||[],[day]);
  const videoReferences=useMemo(()=>movements.map(({name,phase})=>({name,phase})),[movements]);
  const {videoFor,verification,configured:videosConfigured,loading:videosLoading}=useExerciseVideos(videoReferences);
  const beginner=!!plan?.fitnessLevel&&(plan.fitnessLevel.toLowerCase().includes("can't catch")||plan.fitnessLevel.toLowerCase().includes('off fitness'));
  const current=movements[activeIndex];
  const totalSets=current?setsFor(current,beginner):1;
  const currentSet=current?Math.min(totalSets,(setCounts[activeIndex]||0)+1):1;
  const completedExercises=movements.filter(m=>(setCounts[m.key]||0)>=setsFor(m,beginner)).length;
  const completedSets=Object.values(setCounts).reduce((sum,count)=>sum+count,0);
  const skippedCount=skipped.length;
  const progressPercent=movements.length?Math.round(completedExercises/movements.length*100):0;
  const video=(current?videoFor(current):null) as ExerciseVideo|null|undefined;
  const nextMovement=movements.find((movement,index)=>index>activeIndex&&!skipped.includes(index)&&(setCounts[index]||0)<setsFor(movement,beginner));
  const nextThumbnail=nextMovement&&videoFor(nextMovement)?.thumbnail;
  useEffect(()=>{
    if(!sessionReady||!nextThumbnail)return;
    const connection=(navigator as Navigator & {connection?: {saveData?:boolean}}).connection;
    if(connection?.saveData)return;
    const image=new Image();
    image.fetchPriority='low';
    image.src=nextThumbnail;
  },[sessionReady,nextThumbnail]);
  const legacyKey = plan && day?.instanceId
    ? ['fitspark-guided-workout', plan.weekStart, day.instanceId].join(':') : '';
  const storageKey = legacyKey && user ? [legacyKey, user.id].join(':') : '';
  const routine = JSON.stringify(movements.map(({name,phase}) => [name,phase]));

  useEffect(() => {
    if (!sessionReady || !storageKey || !movements.length || hydratedKey === storageKey) return;
    try {
      const prior = localStorage.getItem(storageKey) || sessionStorage.getItem(legacyKey);
      if (!prior) return;
      const state = JSON.parse(prior);
      if ((state.routine && state.routine !== routine) ||
          !Number.isInteger(state.activeIndex) || state.activeIndex < 0 || state.activeIndex >= movements.length) return;
      setActiveIndex(state.activeIndex);
      setSetCounts(state.setCounts || {});
      setSkipped(state.skipped || []);
      setElapsedSeconds(state.elapsedSeconds || 0);
      setPerformanceLogs(state.performanceLogs || {});
      setRepsDraft(state.repsDraft || {});
      setWeightDraft(state.weightDraft || {});
      if (state.sessionId) setSessionId(state.sessionId);
      if (['exercise', 'rest', 'complete'].includes(state.mode)) setMode(state.mode);
      // Wait for the user to retry a previously completed workout.
      if (state.mode === 'complete') setSaveError('Your workout is ready to save.');
      restDeadline.current = state.restDeadline || 0;
      if (Number.isInteger(state.restSeconds)) setRestSeconds(state.restSeconds);
      if (typeof state.restRunning === 'boolean') setRestRunning(state.restRunning);
      setPaused(Boolean(state.paused));
    } catch {
      // Continue when device storage is unavailable or a draft is corrupt.
    } finally {
      setHydratedKey(storageKey);
    }
  }, [sessionReady, storageKey, legacyKey, movements.length, routine, hydratedKey]);

  useEffect(() => {
    if (!storageKey || hydratedKey !== storageKey || !sessionReady || saved || mode === 'overview') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        routine, activeIndex, setCounts, skipped, elapsedSeconds, performanceLogs,
        repsDraft, weightDraft, sessionId, mode, restSeconds, restDeadline:restDeadline.current, restRunning, paused
      }));
      sessionStorage.removeItem(legacyKey);
    } catch {
      // The workout can still be saved to the account from this session.
    }
  }, [storageKey, legacyKey, hydratedKey, routine, sessionReady, activeIndex, setCounts, skipped, elapsedSeconds, performanceLogs, repsDraft, weightDraft, sessionId, mode, restSeconds, restRunning, paused, saved]);
  useEffect(()=>{
    if(mode!=='ready'||paused)return;
    const timer=window.setInterval(()=>setReadySeconds(value=>{if(value<=1){window.clearInterval(timer);setMode('exercise');return 0}return value-1}),1000);
    return ()=>window.clearInterval(timer);
  },[mode,paused]);
  useEffect(()=>{
    if(mode!=='rest'||!restRunning||paused)return;
    const update=()=>{
      const remaining=Math.max(0,Math.ceil((restDeadline.current-Date.now())/1000));
      setRestSeconds(remaining);
      if(!remaining)setRestRunning(false);
    };
    if(!restDeadline.current)restDeadline.current=Date.now()+restSeconds*1000;
    update();
    const timer=window.setInterval(update,250);
    document.addEventListener('visibilitychange',update);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',update);};
  },[mode,restRunning,paused]);
  useEffect(()=>{
    if(mode!=='rest'||restSeconds!==0||paused)return;
    if(soundEnabled&&!restBeepPlayed.current){
      try{const context=audioContext.current;if(context){const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=740;gain.gain.setValueAtTime(0.12,context.currentTime);gain.gain.exponentialRampToValueAtTime(0.001,context.currentTime+0.28);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+0.28)}}catch{}
    }
    restBeepPlayed.current=true;
    setMode('exercise');setActiveSeconds(30);setActiveTimerRunning(false);restBeepPlayed.current=false;
  },[mode,restSeconds,soundEnabled,paused]);
  useEffect(()=>{
    if(mode!=='exercise'||!activeTimerRunning||paused)return;
    const timer=window.setInterval(()=>setActiveSeconds(value=>{if(value<=1){window.clearInterval(timer);setActiveTimerRunning(false);return 0}return value-1}),1000);
    return ()=>window.clearInterval(timer);
  },[mode,activeTimerRunning,paused]);
  useEffect(()=>{
    if(!['ready','exercise','rest'].includes(mode)||paused)return;
    const timer=window.setInterval(()=>setElapsedSeconds(value=>value+1),1000);
    return ()=>window.clearInterval(timer);
  },[mode,paused]);

  const findNext=useCallback((from:number)=>movements.findIndex((movement,index)=>index>from&&(setCounts[index]||0)<setsFor(movement,beginner)&&!skipped.includes(index)),[movements,setCounts,skipped,beginner]);
  const enterNext=useCallback((from:number)=>{const next=findNext(from);if(next<0){setMode('complete');setActiveTimerRunning(false);setRestRunning(false);return}setActiveIndex(next);setActiveSeconds(30);setActiveTimerRunning(false);setMode('exercise')},[findNext]);
  const completeSet=useCallback(()=>{
    if(!current||(setCounts[activeIndex]||0)>=totalSets||performance.now()-lastAction.current<250)return;
    lastAction.current=performance.now();
    const count=Math.min(totalSets,(setCounts[activeIndex]||0)+1),nextCounts={...setCounts,[activeIndex]:count};setSetCounts(nextCounts);setActiveTimerRunning(false);
    const draftKey=`${activeIndex}:${currentSet}`,repsValue=Number(repsDraft[draftKey]),weightValue=Number(weightDraft[draftKey]);
    setPerformanceLogs(values=>({...values,[activeIndex]:[...(values[activeIndex]||[]),{reps:current.phase==='Workout'&&Number.isInteger(repsValue)&&repsValue>0?repsValue:null,weightKg:current.phase==='Workout'&&weightDraft[draftKey]!==undefined&&weightDraft[draftKey]!==''&&Number.isFinite(weightValue)&&weightValue>=0?weightValue:null}]}));
    if(count<totalSets){restDeadline.current=Date.now()+60000;setRestSeconds(60);setRestRunning(true);setMode('rest');return}
    const next=movements.findIndex((movement,index)=>index>activeIndex&&(nextCounts[index]||0)<setsFor(movement,beginner)&&!skipped.includes(index));
    if(next<0){setMode('complete');return}
    setActiveIndex(next);setActiveSeconds(30);setMode('exercise');
  },[current,totalSets,setCounts,activeIndex,currentSet,repsDraft,weightDraft,movements,beginner,skipped]);

  useEffect(()=>{if(activeTimerRunning||activeSeconds!==0||!current||!isTimed(current))return;setActiveTimerRunning(false)},[activeSeconds,activeTimerRunning,current]);

  async function saveWorkout(){
    if(!day||saveStarted.current)return;
    saveStarted.current=true;setSaving(true);setSaveError('');
    try{
      const exerciseLogs=movements.filter(m=>m.phase==='Workout'&&(setCounts[m.key]||0)>0).map(m=>({exercise:m.name,setsCompleted:setCounts[m.key]||0,setLogs:Array.from({length:setCounts[m.key]||0},(_,index)=>({setNumber:index+1,reps:performanceLogs[m.key]?.[index]?.reps??null,weightKg:performanceLogs[m.key]?.[index]?.weightKg??null}))}));
      const result=await api<{workout:{id:string}}>('/api/me/workouts/complete',{method:'POST',body:JSON.stringify({sessionId,weekStart:plan?.weekStart,scheduledDate:day.scheduledDate,instanceId:day.instanceId,minutes:Math.max(1,Math.ceil(elapsedSeconds/60)),exercisesCompleted:completedExercises,exercisesSkipped:skippedCount,setsCompleted:completedSets,completionPercent:progressPercent,exerciseLogs})});
      setWorkoutRecordId(result.workout.id);
      setSaved(true);notifyWorkoutCalendar();if(storageKey) { try { localStorage.removeItem(storageKey); sessionStorage.removeItem(legacyKey); } catch {} }
    }catch(reason){saveStarted.current=false;setSaveError(reason instanceof Error?reason.message:'Could not save this workout summary.')}
    finally{setSaving(false)}
  }
  useEffect(()=>{if(mode==='complete'&&!saved&&!saveError)void saveWorkout()},[mode,saved,saveError]);

  async function beginWorkout(){
    if(!day||!plan||!startAllowed||sessionReady||starting.current)return;
    starting.current=true;
    try{await api('/api/me/workouts/start',{method:'POST',body:JSON.stringify({weekStart:plan.weekStart,scheduledDate:day.scheduledDate,instanceId:day.instanceId})});}
    catch(error){setError(error instanceof Error?error.message:'Could not start workout.');return}
    finally{starting.current=false;}
    notifyWorkoutCalendar();
    setSessionReady(true);setMode('ready');setReadySeconds(3);setActiveIndex(0);setSetCounts({});setSkipped([]);setPerformanceLogs({});setRepsDraft({});setWeightDraft({});setElapsedSeconds(0);setPaused(false);setSaveError('');setSaved(false);setWorkoutRecordId('');setFeedbackSent(false);setFeedbackError('');setFeedbackCompletedAll(true);setFeedbackChallenging([]);setFeedbackDifficulty('about-right');setFeedbackEnergy(3);setFeedbackSatisfaction(4);setFeedbackDiscomfort(false);setFeedbackNotes('');setSessionId(makeSessionId());saveStarted.current=false}
  useEffect(()=>{
    if(startImmediately&&startAllowed&&!sessionReady&&!error)void beginWorkout();
  },[startImmediately,startAllowed,sessionReady,error]);
  async function submitFeedback(e:React.FormEvent){e.preventDefault();if(!workoutRecordId)return;setFeedbackError('');try{await api('/api/me/workouts/feedback',{method:'POST',body:JSON.stringify({workoutId:workoutRecordId,difficulty:feedbackDifficulty,energy:feedbackEnergy,satisfaction:feedbackSatisfaction,discomfort:feedbackDiscomfort,completedAll:feedbackCompletedAll,challengingExercises:feedbackChallenging,notes:feedbackNotes})});setFeedbackSent(true)}catch(reason){setFeedbackError(reason instanceof Error?reason.message:'Could not save your feedback.')}}
  function skipCurrent(){
    if(!current||performance.now()-lastAction.current<250)return;
    lastAction.current=performance.now();
    if((setCounts[activeIndex]||0)<totalSets)setSkipped(values=>values.includes(activeIndex)?values:[...values,activeIndex]);
    enterNext(activeIndex);
  }
  function toggleRest(){
    if(restRunning){
      setRestSeconds(Math.max(0,Math.ceil((restDeadline.current-Date.now())/1000)));
      restDeadline.current=0;
    }else restDeadline.current=Date.now()+restSeconds*1000;
    setRestRunning(!restRunning);
  }
  function extendRest(){
    const remaining=restRunning?Math.max(0,Math.ceil((restDeadline.current-Date.now())/1000)):restSeconds;
    const extended=Math.min(600,remaining+30);
    if(restRunning)restDeadline.current=Date.now()+extended*1000;
    setRestSeconds(extended);
  }
  function previous(){if(activeIndex===0)return;setActiveIndex(activeIndex-1);setActiveSeconds(30);setActiveTimerRunning(false);setMode('exercise')}
  function confirmExit(){if(window.confirm('Exit this workout session? Your unsaved progress stays on this device.'))navigate('/plan')}
  function skipRest(){setRestRunning(false);setRestSeconds(0);setMode('exercise');restBeepPlayed.current=false}
  async function toggleSound(){
    if(soundEnabled){setSoundEnabled(false);return}
    try{const Context=window.AudioContext;if(Context){const context=audioContext.current||new Context();audioContext.current=context;if(context.state==='suspended')await context.resume();const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=660;gain.gain.value=0.08;oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+0.12)}}catch{}
    setSoundEnabled(true);
  }

  if(loading)return <main className="guided-shell"><div className="guided-loading">Preparing your FitSpark session…</div></main>;
  if(error)return <main className="guided-shell"><div className="guided-error" role="alert">{error}<Link to="/plan">Return to Training Plan</Link></div></main>;
  if(!plan||!day)return <main className="guided-shell"><div className="guided-error">There is no scheduled workout for {requestedDay}.<Link to="/plan">Choose a day in your plan</Link></div></main>;
  if(day.status==='rest')return <main className="guided-shell"><div className="guided-error">{requestedDay} is a recovery day.<Link to="/plan">Choose a training day</Link></div></main>;
  if(day.catalogLimitation)return <main className="guided-shell"><div className="guided-error" role="alert">{day.catalogLimitation}<Link to="/plan">Return to Training Plan</Link></div></main>;

  if(mode==='overview')return <main className="guided-shell guided-overview-page">
    <header className="guided-topbar"><Link to="/plan"><ArrowLeft size={17}/> Training Plan</Link><b>FITSPARK <i>GUIDED WORKOUT</i></b><span>{day.day}</span></header>
    <section className="guided-overview-hero"><div><span className="session-kicker">WEEK {plan?.weekNumber||1} · TWO-WEEK BLOCK {progressionBlock} · {progressionLabel}</span><h1>{day.focus}</h1><p>{day.muscleGroups?.join(' · ')||day.focus} <i>·</i> {movements.length} movements <i>·</i> flexible pace</p><p className="guided-overview-note">No fixed session timer. Take the time you need, move comfortably, and stop if you feel pain.</p></div>{startAllowed&&<button className="guided-primary" onClick={()=>void beginWorkout()}><Play size={18} fill="currentColor"/> {day.startedAt?'Resume workout':'Start workout'} <ArrowRight size={18}/></button>}</section>
    {day.phases.map((phase,phaseIndex)=><section className="guided-overview-phase" key={phase.name}><header><div><small>PHASE {String(phaseIndex+1).padStart(2,'0')}</small><h2>{phase.name}</h2></div><b>{phase.exercises.length} movements</b></header><div className="guided-overview-exercises">{phase.exercises.map((name,index)=>{const item=videoFor({name,phase:phase.name}) as ExerciseVideo|null|undefined, movement:Movement={key:index,phase:phase.name,phaseIndex,exerciseIndex:index,name};return <article key={`${name}-${index}`}><div className="guided-overview-thumb">{item?.thumbnail?<img src={item.thumbnail} alt="" loading="lazy"/>:<Dumbbell size={19}/>}</div><div><b>{name}</b><span>{phase.name==='Workout'?`${beginner?'2':'3'} sets · ${doseFor(movement,beginner,progressionBlock,progressionPercent)}`:'1 set · Move at your pace'} <i>·</i> {phase.name}</span></div>{item?<details open={overviewPreview===name+phase.name} onToggle={event=>{if(event.currentTarget.open)setOverviewPreview(name+phase.name);else setOverviewPreview(value=>value===name+phase.name?'':value)}}><summary><Play size={14}/> Preview</summary>{overviewPreview===name+phase.name&&<iframe key={item.videoId} src={item.embedUrl} title={`${name} exercise demonstration`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>}<ExerciseVideoAttribution channel={item.channel}/><small>{demonstrationStatus(item)}</small><a href={item.watchUrl} target="_blank" rel="noreferrer">Watch on YouTube</a></details>:<small>{videosLoading?'Checking demo…':verification[name]==='archived'?'Archived · replace in Training Plan':videosConfigured?'No exact video verified':'Demo connection required'}</small>}</article>})}</div></section>)}
    <footer className="guided-overview-footer"><span>Warm up <b>{day.phases[0]?.exercises.length||0}</b><i>·</i> Workout <b>{day.phases[1]?.exercises.length||0}</b><i>·</i> Stretch <b>{day.phases[2]?.exercises.length||0}</b></span>{startAllowed&&<button className="guided-primary" onClick={()=>void beginWorkout()}><Play size={18} fill="currentColor"/> {day.startedAt?'Resume workout':'Start workout'} <ArrowRight size={18}/></button>}</footer>
  </main>;

  if(mode==='ready')return <main className="guided-shell guided-state-page"><header className="guided-topbar"><button onClick={confirmExit}><ArrowLeft size={17}/> Exit workout</button><b>FITSPARK <i>GET READY</i></b><span>{day.day} · {day.focus}</span></header><section className="guided-ready"><span className="session-kicker">GET SET</span><h1>Ready?</h1><p>Your first move: <b>{movements[0]?.name}</b></p><div className="guided-countdown" aria-live="assertive">{readySeconds||'GO'}</div><span className="guided-ready-help">Starting your session in</span><button className="guided-primary" onClick={()=>setMode('exercise')}>Start now <ArrowRight size={17}/></button></section>{paused&&<PauseOverlay onResume={()=>setPaused(false)}/>}</main>;

  if(mode==='rest')return <main className="guided-shell guided-state-page"><header className="guided-topbar"><button onClick={confirmExit}><ArrowLeft size={17}/> Exit workout</button><b>FITSPARK <i>REST</i></b><span>SET {Math.max(1,currentSet-1)} COMPLETE</span></header><section className="guided-rest"><span className="session-kicker">ACTIVE REST</span><h1>{restSeconds===0?'Ready for the next set.':'Take your time.'}</h1><Clock seconds={restSeconds} label={restSeconds===0?'Ready':'Rest'}/><div className="guided-next-card"><small>UP NEXT · SET {currentSet} / {totalSets}</small><b>{current?.name}</b><span>{current&&doseFor(current,beginner,progressionBlock,progressionPercent)}</span></div><div className="guided-controls"><button className="guided-secondary" onClick={toggleRest} disabled={restSeconds===0}>{restRunning?<Pause size={17}/>:<Play size={17}/>} {restRunning?'Pause timer':'Resume timer'}</button><button className="guided-secondary" onClick={extendRest}>+30 seconds</button><button className="guided-primary" onClick={skipRest}><SkipForward size={17}/> Skip rest</button></div></section>{paused&&<PauseOverlay onResume={()=>setPaused(false)}/>}</main>;

  if(mode==='complete')return <main className="guided-shell guided-state-page guided-complete-page"><header className="guided-topbar"><Link to="/plan"><ArrowLeft size={17}/> Return to FitSpark</Link><b>FITSPARK <i>SESSION SUMMARY</i></b><span>COMPLETE</span></header><section className="guided-complete-hero"><span className="guided-complete-mark"><Check size={32}/></span><span className="session-kicker">ONE SESSION AT A TIME</span><h1>{saving?'Saving your workout…':progressPercent===100?'Workout complete.':'Partial workout recorded.'}</h1><p>{day.focus}</p>{saveError&&<p className="guided-save-error" role="alert">{saveError}</p>}</section><section className="guided-summary" id="session-summary"><h2>Today’s summary</h2><div className="guided-summary-grid"><div><strong>{String(Math.floor(elapsedSeconds/60)).padStart(2,'0')}:{String(elapsedSeconds%60).padStart(2,'0')}</strong><span>Total duration</span></div><div><strong>{completedExercises} / {movements.length}</strong><span>Exercises completed</span></div><div><strong>{completedSets}</strong><span>Sets completed</span></div><div><strong>{skippedCount}</strong><span>Exercises skipped</span></div><div><strong>{progressPercent}%</strong><span>Completion</span></div></div>{saveError&&<button className="guided-secondary" onClick={()=>{saveStarted.current=false;void saveWorkout()}}>Retry saving summary</button>}{saved&&!feedbackSent&&<form className="guided-feedback-form" onSubmit={e=>void submitFeedback(e)}><span className="session-kicker">HELP SHAPE YOUR NEXT PLAN</span><h2>How did this workout feel?</h2><label>Difficulty<select value={feedbackDifficulty} onChange={e=>setFeedbackDifficulty(e.target.value)}><option value="too-easy">Too easy</option><option value="about-right">About right</option><option value="too-hard">Too difficult</option></select></label><label>Were you able to complete all prescribed exercises?<select value={feedbackCompletedAll?'yes':'no'} onChange={e=>setFeedbackCompletedAll(e.target.value==='yes')}><option value="yes">Yes</option><option value="no">Not all of them</option></select></label><label>Energy after the workout · 1 low to 5 high<input type="range" min="1" max="5" value={feedbackEnergy} onChange={e=>setFeedbackEnergy(Number(e.target.value))}/><b>{feedbackEnergy} / 5</b></label><label>Satisfaction · 1 low to 5 high<input type="range" min="1" max="5" value={feedbackSatisfaction} onChange={e=>setFeedbackSatisfaction(Number(e.target.value))}/><b>{feedbackSatisfaction} / 5</b></label><fieldset className="guided-feedback-challenging"><legend>Which exercises felt particularly challenging?</legend>{day.phases.find(phase=>phase.name==='Workout')?.exercises.map(name=><label key={name}><input type="checkbox" checked={feedbackChallenging.includes(name)} onChange={e=>setFeedbackChallenging(values=>e.target.checked?[...values,name]:values.filter(item=>item!==name))}/>{name}</label>)}</fieldset><label className="guided-feedback-check"><input type="checkbox" checked={feedbackDiscomfort} onChange={e=>setFeedbackDiscomfort(e.target.checked)}/> I experienced unusual discomfort or pain</label><label>Anything you’d like us to know?<textarea maxLength={500} rows={3} value={feedbackNotes} onChange={e=>setFeedbackNotes(e.target.value)} placeholder="Optional note"/></label>{feedbackDiscomfort&&<p className="guided-save-error">FitSpark will hold progression for your next generated plan. Stop any movement that causes pain; seek qualified guidance for persistent or concerning symptoms.</p>}{feedbackError&&<p className="guided-save-error" role="alert">{feedbackError}</p>}<button className="guided-primary" type="submit">Save feedback <ArrowRight size={17}/></button></form>}{feedbackSent&&<p className="guided-feedback-thanks" role="status">Thanks—your feedback is saved and will inform your next generated plan.</p>}</section><footer className="guided-complete-actions"><Link className="guided-primary" to="/plan">Return to FitSpark <ArrowRight size={17}/></Link><a className="guided-secondary" href="#session-summary">View workout summary <ArrowRight size={17}/></a></footer></main>;

  if(!current)return <main className="guided-shell"><div className="guided-error">This workout has no exercises.<Link to="/plan">Return to your plan</Link></div></main>;
  const timed=isTimed(current),currentDone=(setCounts[activeIndex]||0)>=totalSets;
  return <main className="guided-shell guided-execution-page">
    <header className="guided-topbar"><button onClick={confirmExit}><ArrowLeft size={17}/> Exit workout</button><b>FITSPARK <i>WORKOUT MODE</i></b><button className="guided-sound" onClick={()=>void toggleSound()} aria-label={soundEnabled?'Mute rest notifications':'Enable rest notifications'}>{soundEnabled?<Volume2 size={17}/>:<VolumeX size={17}/>} {soundEnabled?'Sound on':'Sound off'}</button></header>
    <div className="guided-exercise-top"><div><span className="session-kicker">EXERCISE {String(activeIndex+1).padStart(2,'0')} / {String(movements.length).padStart(2,'0')} · {current.phase.toUpperCase()}</span><h1>{canonicalExerciseName(current.name)}</h1></div><button className="guided-pause-button" onClick={()=>setPaused(true)}><Pause size={16}/> Pause workout</button></div>
    <div className="guided-workout-progress"><span>WEEK {plan.weekNumber||1} · BLOCK {progressionBlock} ({progressionLabel.toLowerCase()}) <i>·</i> {completedExercises} exercises completed <i>·</i> {completedSets} sets done <i>·</i> {skippedCount} skipped</span><div><i style={{width:`${progressPercent}%`}}/></div></div>
    <section className="guided-active-layout"><div className="guided-video-stage fs-movement-enter" key={current.key}>{video?<><GuidedPlayer key={video.videoId} url={video.embedUrl} title={current.name+" demonstration by "+video.channel}/><ExerciseVideoAttribution channel={video.channel}/><a href={video.watchUrl} target="_blank" rel="noreferrer">{video.title} · {video.channel} · {video.durationSeconds??'--'}s</a><small className={`guided-video-review ${video.verificationStatus==='approved'?'is-approved':'is-pending'}`}>{demonstrationStatus(video)}</small></>:<div className="guided-video-empty"><Dumbbell size={28}/><b>{videosLoading?'Finding a demonstration…':videosConfigured?verification[current?.name]==='archived'?'Archived · replace in Training Plan':verification[current?.name]==='pending-review'?'Demo awaiting admin review':'No suitable demo candidate yet':'Connect exercise videos'}</b><span>{videosConfigured?'FitSpark shows saved demonstrations as they become available.':'Add a YouTube Data API key to the FitSpark backend to search real exercise demos.'}</span><Link to="/admin/exercise-videos">Open video review</Link></div>}</div>
      <aside className="guided-set-card"><span className="session-kicker">{current.phase==='Workout'?'STRENGTH SET':'MOVEMENT SET'}</span><h2>{currentDone?'Exercise complete':`Set ${currentSet} of ${totalSets}`}</h2><div className="guided-dose"><strong>{doseFor(current,beginner,progressionBlock,progressionPercent)}</strong><span>{timed?'Timed movement':'Move at your own pace'}</span></div>{current.phase==='Workout'&&<div className="guided-performance-inputs"><label>Reps completed<input type="number" min="1" max="1000" inputMode="numeric" value={repsDraft[`${activeIndex}:${currentSet}`]||''} onChange={e=>setRepsDraft(values=>({...values,[`${activeIndex}:${currentSet}`]:e.target.value}))} placeholder="Optional"/></label><label>Load (kg)<input type="number" min="0" max="500" step="0.5" inputMode="decimal" value={weightDraft[`${activeIndex}:${currentSet}`]||''} onChange={e=>setWeightDraft(values=>({...values,[`${activeIndex}:${currentSet}`]:e.target.value}))} placeholder="Bodyweight / optional"/></label><small>Record what you actually did; blank entries are not used in performance comparisons.</small></div>}{timed&&<div className="guided-duration"><Clock3 size={20}/><strong>{String(Math.floor(activeSeconds/60)).padStart(2,'0')}:{String(activeSeconds%60).padStart(2,'0')}</strong><span>Movement timer</span><button onClick={()=>{if(activeSeconds===0){setActiveSeconds(30);setActiveTimerRunning(false)}else setActiveTimerRunning(value=>!value)}}>{activeTimerRunning?<Pause size={15}/>:<Play size={15}/>} {activeTimerRunning?'Pause timer':activeSeconds===0?'Reset timer':'Start timer'}</button></div>}{!timed&&<div className="guided-set-dots" aria-label={`${setCounts[activeIndex]||0} of ${totalSets} sets complete`}>{Array.from({length:totalSets},(_,index)=><span className={index<(setCounts[activeIndex]||0)?'done':''} key={index}>{index+1}</span>)}</div>}<button className="guided-primary guided-complete-set" onClick={completeSet} disabled={currentDone||(timed&&activeSeconds>0)}><Check size={17}/> {currentDone?'Completed':timed&&activeSeconds>0?'Complete timer first':'Complete set'}</button><small>{totalSets-(setCounts[activeIndex]||0)} sets remaining for this movement</small></aside>
    </section>
    <footer className="guided-navigation"><button className="guided-secondary" onClick={previous} disabled={activeIndex===0}><ArrowLeft size={16}/> Previous exercise</button><span>Next: {movements[activeIndex+1]?.name||'Workout summary'}</span><button className="guided-secondary" onClick={skipCurrent}><FastForward size={16}/> Skip exercise <ArrowRight size={16}/></button></footer>
    {paused&&<PauseOverlay onResume={()=>setPaused(false)}/>}
  </main>;
}

function PauseOverlay({onResume}:{onResume:()=>void}){return <div className="guided-pause-overlay"><section><span className="session-kicker">YOUR PLACE IS SAVED</span><h2>Take a breather.</h2><p>The workout and rest timers are paused.</p><button className="guided-primary" onClick={onResume}><CirclePlay size={19}/> Resume workout</button></section></div>}



function GuidedPlayer({url,title}:{url:string;title:string}){
  const [loaded,setLoaded]=useState(false);
  return <div className="guided-player">
    <iframe src={url} title={title} onLoad={()=>setLoaded(true)} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>
    {!loaded&&<span className="guided-player-pending" role="status">Loading demonstration…</span>}
  </div>;
}
