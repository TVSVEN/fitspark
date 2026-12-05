import { canonicalExerciseName } from '../lib/exercise-identity.mjs';
import { useEffect, useState } from 'react';
import { Clapperboard, Play, Plus, VideoOff } from 'lucide-react';
import { api } from '../lib/api';
import ExerciseChooser from './ExerciseChooser';
import { Link } from 'react-router-dom';

export type ExerciseVideo = {
  provider: 'youtube'; videoId: string; title: string; channel: string;
  thumbnail: string | null; watchUrl: string; embedUrl: string; verificationStatus?:'legacy'|'approved'|'provisional';functionallyVerified?:boolean;exerciseId?:string|null;exercisePhases?:string[];duration?:string|null;durationSeconds?:number|null;durationMinSeconds?:number;durationMaxSeconds?:number;sourcePriority?:'suggested-fitness-education-source'|'standard-source';instructionalTitleCue?:boolean;
};
export function demonstrationStatus(video: Pick<ExerciseVideo, 'verificationStatus' | 'functionallyVerified'>) {
  if (video.verificationStatus === 'provisional') return 'Provisionally matched · Technique verification incomplete';
  if (video.verificationStatus === 'approved') return 'Professionally approved';
  if (video.functionallyVerified) return 'Functionally verified';
  return 'Existing demo · Review pending';
}

export function ExerciseVideoAttribution({ channel }: { channel?: string | null }) {
  if (channel?.replace(/\s+/g, '').toLowerCase() !== 'rehabmypatient') return null;
  return <a href="https://www.rehabmypatient.com/" target="_blank" rel="noreferrer">Video by Rehab My Patient</a>;
}

export type ExerciseVideoReference = string | {name:string;exerciseId?:string;phase?:string};

const asReference = (reference: ExerciseVideoReference) =>
  typeof reference === 'string' ? { name: reference } : reference;
const referenceKey = (reference: ExerciseVideoReference) => {
  const { name, exerciseId, phase } = asReference(reference);
  return JSON.stringify([name.trim(), exerciseId || '', phase || '']);
};

type VideoBatch = {
  configured: boolean; referenceVideos: Record<string, ExerciseVideo | null>;
  verification: Record<string, string>; catalog: Record<string, import('../lib/api').Exercise>;
};
const videoBatches = new Map<string, {expires: number; result: Promise<VideoBatch>}>();
function lookupVideoBatch(exercises: ExerciseVideoReference[]) {
  const body = JSON.stringify({ exercises });
  const cached = videoBatches.get(body);
  if (cached && cached.expires > Date.now()) return cached.result;
  const result = api<VideoBatch>('/api/exercises/videos', { method: 'POST', body }).catch(error => {
    if (videoBatches.get(body)?.result === result) videoBatches.delete(body);
    throw error;
  });
  if (videoBatches.size >= 32) videoBatches.delete(videoBatches.keys().next().value!);
  videoBatches.set(body, {result, expires: Date.now()+30000});
  return result;
}

export function useExerciseVideos(exercises: ExerciseVideoReference[]) {
  const signature = JSON.stringify([...new Map(exercises.map(item => [referenceKey(item), asReference(item)])).values()]);
  const [videos, setVideos] = useState<Record<string, ExerciseVideo | null>>({});
  const [catalog, setCatalog] = useState<Record<string, import('../lib/api').Exercise>>({});
  const [verification, setVerification] = useState<Record<string, string>>({});
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const references = JSON.parse(signature) as ExerciseVideoReference[];
    if (!references.length) {
      setLoading(false);
      return;
    }
    let active = true;
    let lastRequest = 0;
    const chunks = Array.from({ length: Math.ceil(references.length / 20) }, (_, index) => references.slice(index * 20, index * 20 + 20));
    async function load() {
      const request = ++lastRequest;
      setLoading(true);
      setError('');
      const results = await Promise.allSettled(chunks.map(async exercises => {
        const batch = await lookupVideoBatch(exercises);
        if (!active || request !== lastRequest) return;
        setVideos(current => ({...current,...batch.referenceVideos}));
        setCatalog(current => ({...current,...batch.catalog}));
        setVerification(current => ({...current,...batch.verification}));
        setConfigured(batch.configured);
      }));
      if (!active || request !== lastRequest) return;
      if (results.some(result => result.status === 'rejected')) setError('Some demonstration lookups could not be loaded.');
      setLoading(false);
    }
    void load();
    window.addEventListener('focus', load);
    let refreshTimer: number;
    const refresh = () => { videoBatches.clear(); window.clearTimeout(refreshTimer); refreshTimer = window.setTimeout(load, 0); };
    window.addEventListener('fitspark:exercise-videos-updated', refresh);
    const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel('fitspark:exercise-videos-updated') : null;
    updates?.addEventListener('message', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.clearTimeout(refreshTimer);
      window.removeEventListener('fitspark:exercise-videos-updated', refresh);
      updates?.close();
    };
  }, [signature]);
  return { videoFor: (reference: ExerciseVideoReference) => videos[referenceKey(reference)], catalog, verification, configured, loading, error };
}

export function ExerciseVideoRows({phase,names,beginner,day,phaseIndex,categories,saving,readOnly,onReplace,onRemove,onAdd,min,max}:{phase:string;names:string[];beginner:boolean;day:number;phaseIndex:number;categories:string[];saving:boolean;readOnly?:boolean;onReplace:(day:number,phase:number,exercise:number,replacement:string)=>void;onRemove:(day:number,phase:number,exercise:number)=>void;onAdd:(day:number,phase:number,name:string)=>void;min:number;max:number}) {
  const {videoFor,catalog,verification,configured,loading,error}=useExerciseVideos(names.map(name=>({name,phase})));
  const [preview,setPreview]=useState<string|null>(null);
  return <div className="plan-exercise-list">
    {names.map((name,index)=>{
      const video=videoFor({name,phase});
      const rowKey = `${name}-${index}`;
      const detail=catalog[name],dose=phase==='Workout'?(beginner?'2 sets × 6–10 reps':'3 sets × 8–12 reps'):'1 set · Move at your pace';
      return <article className="plan-exercise" key={rowKey}>
        <div className="plan-exercise-thumb">{video?.thumbnail?<img src={video.thumbnail} alt="" loading="lazy"/>:<span><Clapperboard size={19}/></span>}</div>
        <div className="plan-exercise-info"><b>{canonicalExerciseName(name)}</b><span>{dose} <i>·</i> {phase}</span><small>{detail?.equipmentGroup&&detail.equipmentGroup!=='Not specified in source'?`Equipment · ${detail.equipmentGroup} · `:''}{video?`${demonstrationStatus(video)} · ${video.channel} · ${video.durationSeconds??'--'}s`:error?'Demo lookup unavailable':verification[name]==='archived'?'Archived movement · choose Replace':verification[name]==='pending-review'?'Demo awaiting admin review':loading?'Finding a demo…':configured?'No suitable demo found yet':'Server video key required'}</small><Link className="plan-exercise-progress-link" to={`/strength?exercise=${encodeURIComponent(name)}`}>View exercise progress ↗</Link></div>
        <div className="plan-exercise-actions">
          {video?<button className="plan-video-button" type="button" onClick={()=>setPreview(preview===rowKey?null:rowKey)} aria-expanded={preview===rowKey}><Play size={14}/>{preview===rowKey?'Close demo':'Watch demo'}</button>:<span className="plan-video-unavailable"><VideoOff size={15}/>{verification[name]==='pending-review'?'Awaiting review':null}</span>}
          {!readOnly&&<><span className="plan-exercise-edit"><ExerciseChooser label="Replace" reference={name} exclude={names} categories={categories} phase={phase} onChoose={value=>onReplace(day,phaseIndex,index,value)}/></span>
          <button className="plan-exercise-remove" type="button" disabled={saving||names.length<=min} onClick={()=>onRemove(day,phaseIndex,index)} aria-label={`Remove ${name}`}>×</button></>}
        </div>
        {preview===rowKey&&video&&<div className="plan-video-preview"><iframe key={video.videoId} src={video.embedUrl+'&autoplay=1'} title={`${name} demonstration by ${video.channel}`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/><ExerciseVideoAttribution channel={video.channel}/><a href={video.watchUrl} target="_blank" rel="noreferrer">Open on YouTube</a></div>}
      </article>;
    })}
    {!readOnly&&<div className="plan-phase-add">
      <ExerciseChooser label="+ Add exercise" reference="" exclude={names} categories={categories} phase={phase} disabled={saving||names.length>=max} onChoose={value=>onAdd(day,phaseIndex,value)}/>
    </div>}
  </div>;
}
