import { canonicalExerciseKey } from '../lib/exercise-identity.mjs';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, BookOpen, Check, Clapperboard, Database, Dumbbell, ExternalLink, Play, Plus, Search, ShieldAlert, VideoOff, X } from 'lucide-react';
import type { Exercise, WorkoutPlan } from '../lib/api';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';
import { Button, Eyebrow } from '../app/ui';
import { demonstrationStatus, ExerciseVideoAttribution, useExerciseVideos } from './ExerciseVideoRows';

let libraryFilters={q:'',category:'',page:1};
const phaseNames=['Warm-up','Workout','Stretch / cool-down'];
const phaseIndex=(phase:string)=>/warm/i.test(phase)?0:/stretch|cool/i.test(phase)?2:1;
const phaseLimit=(index:number)=>index===1?11:5;

export default function ExerciseLibrary(){
  const [q,setQ]=useState(libraryFilters.q),[category,setCategory]=useState(libraryFilters.category),[items,setItems]=useState<Exercise[]>([]),[total,setTotal]=useState(0),[categories,setCategories]=useState<string[]>([]),[page,setPage]=useState(libraryFilters.page),[loading,setLoading]=useState(true),[selected,setSelected]=useState<Exercise|null>(null),[playing,setPlaying]=useState(false);
  const [suggestions,setSuggestions]=useState<string[]>([]),[searchError,setSearchError]=useState(false);
  const [plan,setPlan]=useState<WorkoutPlan|null>(null),[planLoading,setPlanLoading]=useState(false),[targetDay,setTargetDay]=useState(''),[targetPhase,setTargetPhase]=useState(1),[planMessage,setPlanMessage]=useState(''),[adding,setAdding]=useState(false);
  const {videoFor,verification,configured,loading:videosLoading,error:videosError}=useExerciseVideos(items.map(item=>({name:item.name,exerciseId:item.id,phase:item.phase})));
  const selectedVideo=selected?videoFor({name:selected.name,exerciseId:selected.id,phase:selected.phase}):null;
  const plannedDays=useMemo(()=>plan?.days.filter(day=>day.status==='planned')||[],[plan]);
  const chosenDay=plannedDays.find(day=>day.day===targetDay)||plannedDays[0];
  const chosenPhase=chosenDay?.phases[targetPhase];
  const alreadyInPlan=!!selected&&!!chosenPhase?.exercises.some(name=>canonicalExerciseKey(name)===canonicalExerciseKey(selected.name));
  const limitReached=!!chosenPhase&&chosenPhase.exercises.length>=phaseLimit(targetPhase);

  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    libraryFilters={q,category,page};
    const controller=new AbortController();
    setLoading(true);
    setSearchError(false);
    const timer=window.setTimeout(async ()=>{
      const params=new URLSearchParams({q,category,page:String(page),limit:'30',view:'library'});
      try {
        const result=await api<{items:Exercise[];total:number;categories:string[];suggestions:string[]}>('/api/exercises?'+params,{signal:controller.signal,cache:'no-store'});
        if(controller.signal.aborted)return;
        setItems(result.items);
        setTotal(result.total);
        setCategories(result.categories);
        setSuggestions(result.suggestions||[]);
      } catch {
        if(!controller.signal.aborted){
          setItems([]);
          setTotal(0);
          setSuggestions([]);
          setSearchError(true);
        }
      } finally {
        if(!controller.signal.aborted)setLoading(false);
      }
    },q?150:0);
    return()=>{window.clearTimeout(timer);controller.abort()};
  },[q,category,page,retry]);
  useEffect(()=>{if(!selected)return;setPlaying(false);setPlanMessage('');setPlanLoading(true);api<{plan:WorkoutPlan}>('/api/me/plan').then(result=>{setPlan(result.plan);const days=result.plan.days.filter(day=>day.status==='planned');setTargetDay(days[0]?.day||'');setTargetPhase(phaseIndex(selected.phase))}).catch(()=>setPlan(null)).finally(()=>setPlanLoading(false))},[selected]);
  useEffect(()=>{if(!selected)return;const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){setSelected(null);setPlaying(false)}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[selected]);

  async function addToPlan(){
    if(!selected||!plan||!chosenDay||!chosenPhase||alreadyInPlan||limitReached)return;
    setAdding(true);setPlanMessage('');
    const next:WorkoutPlan={...plan,days:plan.days.map(day=>day.day===chosenDay.day?{...day,phases:day.phases.map((phase,index)=>index===targetPhase?{...phase,exercises:[...phase.exercises,selected.name]}:phase)}:day),version:plan.version+1};
    try{const response=await api<{plan:WorkoutPlan}>('/api/me/plan',{method:'PUT',body:JSON.stringify(next)});setPlan(response.plan);setPlanMessage(`Added to ${chosenDay.day} · ${phaseNames[targetPhase]}. The same demonstration candidate is shared across the library and plan.`)}catch(error){setPlanMessage(error instanceof Error?error.message:'Could not add this exercise to your plan.')}finally{setAdding(false)}
  }

  return <>
    <div className="page-intro"><Eyebrow>THE FITSPARK MOVEMENT CATALOG</Eyebrow><h2>Find your next move</h2><p>Browse {total.toLocaleString()} exercises and variations. Exercise Library and Training Plan use the same shared demonstration.</p></div>
    <section className="exercise-library-linkbar" aria-label="Shared exercise demonstrations">
      <div className="exercise-library-linkbar-icon"><Database size={19}/></div><div><b>One exercise database. Shared across FitSpark.</b><span>Open an exercise here, or preview its same demo from your Training Plan.</span></div><span className="exercise-library-linkbar-status"><i/> LIBRARY ↔ TRAINING PLAN</span>
    </section>
    <div className="library-toolbar"><label className="search-field"><Search size={18}/><input aria-label="Search exercises" value={q} onChange={event=>{setQ(event.target.value);setSuggestions([]);setPage(1)}} placeholder="Search exercise, category, equipment…"/></label><select value={category} onChange={event=>{setCategory(event.target.value);setPage(1)}}><option value="">All categories</option>{categories.map(value=><option key={value}>{value}</option>)}</select></div>
    {suggestions.some(name=>name.toLowerCase()!==q.trim().toLowerCase())&&<div className="library-search-suggestions" role="group" aria-label="Exercise search suggestions">{suggestions.filter(name=>name.toLowerCase()!==q.trim().toLowerCase()).map(name=><button key={name} type="button" onClick={()=>{setQ(name);setSuggestions([]);setPage(1)}}>{name}</button>)}</div>}
    <p className="results-label">{total.toLocaleString()} results <span>· Search and filters stay in place when you open an exercise</span></p>
    {loading?<div className="panel loading-panel">Loading the exercise catalog…</div>:searchError?<p role="alert">Could not load exercises. <button type="button" onClick={()=>setRetry(value=>value+1)}>Retry search</button></p>:!items.length?<p>No exercises match your search.</p>:<div className="exercise-grid exercise-library-grid">{items.map(item=>{const video=videoFor({name:item.name,exerciseId:item.id,phase:item.phase});return <button className="catalog-card catalog-video-card" key={item.id} onClick={()=>setSelected(item)} aria-label={`Open ${item.name} exercise details`}><div className={`catalog-art catalog-video-art art-${item.id.charCodeAt(item.id.length-1)%5}`}>{video?.thumbnail?<img src={video.thumbnail} alt="" loading="lazy"/>:<span className="catalog-art-glyph"><Clapperboard size={24}/></span>}<span className="catalog-play"><Play size={15} fill="currentColor"/></span><small>{item.phase||'MOVEMENT'}</small>{video?.verificationStatus==='approved'&&<b className="catalog-approved"><BadgeCheck size={13}/> REVIEWED</b>}</div><div className="catalog-card-info"><small>{item.category}</small><b>{item.name}</b><span>{item.equipmentGroup==='Not specified in source'?'Equipment not specified':item.equipmentGroup}</span><em>{video?(demonstrationStatus(video)):verification[item.name]==='pending-review'?'Demo awaiting admin review':videosLoading?'Finding a demo…':videosError?'Demo lookup unavailable':configured?'No demonstration available':'Video service not configured'}</em></div></button>})}</div>}
    {total>30&&<div className="pagination"><Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button><span>Page {page} of {Math.ceil(total/30)}</span><Button variant="outline" disabled={page>=Math.ceil(total/30)} onClick={()=>setPage(page+1)}>Next</Button></div>}
    {selected&&<div className="exercise-detail-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget){setSelected(null);setPlaying(false)}}}><section className="exercise-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="exercise-detail-title">
      <header className="exercise-detail-header"><div><Eyebrow>{selected.category} · {selected.phase}</Eyebrow><h2 id="exercise-detail-title">{selected.name}</h2></div><button className="exercise-detail-close" onClick={()=>{setSelected(null);setPlaying(false)}} aria-label="Close exercise details"><X size={20}/></button></header>
      <div className="exercise-sync-title"><Database size={17}/><span>ONE EXERCISE · ONE SHARED DEMONSTRATION</span></div>
      <div className="exercise-sync-grid">
        <article className="exercise-sync-card">
          <div className="exercise-sync-media">
            {playing&&selectedVideo?<iframe key={selectedVideo.videoId} src={selectedVideo.embedUrl+'&autoplay=1'} title={`${selected.name} exercise demonstration`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>:selectedVideo?.thumbnail?<img src={selectedVideo.thumbnail} alt={`${selected.name} demonstration thumbnail`} loading="lazy"/>:<div className="exercise-sync-placeholder"><Dumbbell size={28}/><span>{videosLoading?'Finding a demonstration…':verification[selected.name]==='pending-review'?'Demo candidate is ready to review':'No demo candidate found yet'}</span></div>}
            <span className="exercise-sync-section-label"><BookOpen size={14}/> EXERCISE LIBRARY</span>
            {selectedVideo&&!playing&&<button className="exercise-sync-play" onClick={()=>setPlaying(true)} aria-label={`Play ${selected.name} demonstration`}><Play size={20} fill="currentColor"/></button>}
          </div>
          <div className="exercise-sync-content">
            <b>{selected.name}</b>
            <span>{selected.category} <i>·</i> {selected.phase}</span>
            <div className="exercise-sync-actions">
              {selectedVideo?<button onClick={()=>setPlaying(value=>!value)}>{playing?<X size={15}/>:<Play size={15}/>} {playing?'Close demo':'Watch demonstration'}</button>:<span className="exercise-video-note"><VideoOff size={15}/>{videosError?'Demo lookup unavailable':verification[selected.name]==='pending-review'?'Demo candidate available':configured?'No demo candidate yet':'Video provider needs setup'}</span>}
              {selectedVideo&&<small>{demonstrationStatus(selectedVideo)}</small>}
            </div>
            {playing && <ExerciseVideoAttribution channel={selectedVideo?.channel}/>}
            <Link className="exercise-progress-link" to={`/strength?exercise=${encodeURIComponent(selected.name)}`}>View this exercise’s progress <ArrowRight size={14}/></Link>
            <div className="exercise-plan-dose"><span>{targetPhase===1?'8–12 reps · sets from your plan':'Self-paced · follow your plan'}</span><span>{chosenPhase?`${chosenPhase.exercises.length} / ${phaseLimit(targetPhase)} movements`:planLoading?'Loading plan…':'Plan unavailable'}</span><div><i style={{width:`${chosenPhase?Math.min(100,chosenPhase.exercises.length/phaseLimit(targetPhase)*100):0}%`}}/></div></div>
            <div className="exercise-add-controls">
              <label>Workout day<select value={chosenDay?.day||''} onChange={event=>setTargetDay(event.target.value)} disabled={planLoading||!plannedDays.length}>{plannedDays.map(day=><option key={day.day} value={day.day}>{day.day} · {day.focus}</option>)}</select></label>
              <label>Phase<select value={targetPhase} onChange={event=>setTargetPhase(Number(event.target.value))}><option value={0}>Warm-up</option><option value={1}>Main workout</option><option value={2}>Stretch / cool-down</option></select></label>
              <button className="exercise-add-plan" disabled={planLoading||adding||!plan||!chosenDay||limitReached||alreadyInPlan} onClick={()=>void addToPlan()}><Plus size={16}/>{adding?'Adding…':alreadyInPlan?'Already in plan':limitReached?'Phase is full':'Add to training plan'}</button>
              {planMessage&&<small className="exercise-plan-message" role="status">{planMessage}</small>}
              {!plannedDays.length&&!planLoading&&<small className="exercise-plan-message">Build your plan before adding movements.</small>}
            </div>
            <small className="exercise-sync-link"><Check size={13}/> The Training Plan uses this same video</small>
          </div>
        </article>
      </div>
      <section className="exercise-detail-facts"><div><span>Equipment</span><b>{selected.equipmentGroup==='Not specified in source'?'Not specified in catalog':selected.equipmentGroup}</b></div><div><span>Difficulty</span><b>{selected.difficulty||'Not specified in catalog'}</b></div><div><span>Target muscles</span><b>{selected.targetMuscles?.length?selected.targetMuscles.join(', '):'Not specified in catalog'}</b></div><div><span>Catalog ID</span><b>{selected.id}</b></div></section>
      <div className="exercise-detail-notes"><ShieldAlert size={17}/><p>{selected.detailStatus==='reviewed'&&selected.instructions?.length?selected.instructions.join(' '):'Technique, breathing, and safety instructions have not been reviewed for this catalog entry. Use only movements you know how to perform safely.'}</p></div>
      {selectedVideo&&<div className="exercise-video-provenance"><span>{demonstrationStatus(selectedVideo)}</span><span>{selectedVideo.channel}</span>{selectedVideo.duration&&<span>{selectedVideo.duration}</span>}<a href={selectedVideo.watchUrl} target="_blank" rel="noreferrer">Source <ExternalLink size={12}/></a></div>}
      <footer className="exercise-detail-footer"><span>Search/category filters are preserved when you close this panel.</span><button onClick={()=>{setSelected(null);setPlaying(false)}}><ArrowLeft size={15}/> Back to library</button><button className="exercise-detail-done" onClick={()=>{setSelected(null);setPlaying(false)}}>Done <ArrowRight size={15}/></button></footer>
    </section></div>}
  </>;
}
