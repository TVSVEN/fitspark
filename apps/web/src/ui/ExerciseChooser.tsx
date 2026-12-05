import { canonicalExerciseKey, canonicalExerciseName } from '../lib/exercise-identity.mjs';
import { useState } from 'react';
import { api, type Exercise } from '../lib/api';

export default function ExerciseChooser({label,reference,exclude,categories,phase,disabled,onChoose}:{label:string;reference:string;exclude:string[];categories:string[];phase:string;disabled?:boolean;onChoose:(name:string)=>void}){
  const [options,setOptions]=useState<string[]>([]),[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[message,setMessage]=useState('');
  async function toggle(){
    if(open){setOpen(false);return}setOpen(true);if(options.length||loading)return;setLoading(true);setMessage('');
    try {
      const slug = /warm/i.test(phase) ? 'warm-up' : /stretch|cool/i.test(phase) ? 'stretch' : 'workout';
      const scopes = slug === 'workout' && categories.length ? categories : [''];
      const responses = await Promise.all(scopes.map(category => api<{items: Array<Exercise & {hasDemonstration: boolean}>}>(
        '/api/exercises?' + new URLSearchParams({ phase: slug, category, limit: '100', view: 'guided',
          context: 'plan', reference })
      )));
      const excluded = new Set(exclude.map(canonicalExerciseKey));
      const available = responses.flatMap(result => result.items).filter(item => !excluded.has(canonicalExerciseKey(item.name)))
        .sort((a, b) => Number(b.hasDemonstration) - Number(a.hasDemonstration));
      const unique = [...new Set(available.map(item => canonicalExerciseName(item.name)))].slice(0, 5);
      setOptions(unique);
      if (!unique.length) setMessage('No suitable catalog movements are available for this phase.');
    } catch {
      setMessage('Could not load catalog movements.');
    } finally {
      setLoading(false);
    }
  }
  return <span className="exercise-chooser"><button className="exercise-chooser-trigger" type="button" disabled={disabled} aria-expanded={open} onClick={()=>void toggle()}>{label}</button>{open&&<span className="exercise-chooser-menu" role="listbox" aria-label={`${label} options`}>{loading?<small>Finding similar movements…</small>:options.length?options.map(name=><button type="button" role="option" key={name} onClick={()=>{onChoose(name);setOpen(false)}}>{name}</button>):<small>{message||'No similar catalog choices yet.'}</small>}</span>}</span>
}
