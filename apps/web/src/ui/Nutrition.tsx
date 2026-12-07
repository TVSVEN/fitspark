import { useEffect, useMemo, useState } from 'react';
import { Apple, Check, Droplets, Leaf, Minus, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { api, type Assessment } from '../lib/api';
import { useAuth } from '../app/AuthContext';
import { Button, Eyebrow } from '../app/ui';
import { estimateNutrition, mealCatalog, mealForPreference, type Macro, type MealOption, type MealType } from '../lib/nutrition';

type MealLog=Macro&{id:string;date:string;meal:MealType;mealId:string;name:string;loggedAt:string};
type WaterLog={id:string;date:string;amountMl:number;loggedAt:string};
type Preferences={pauseEstimates:boolean;includeSnack:boolean;diet:string};
const defaultPreferences:Preferences={pauseEstimates:false,includeSnack:true,diet:'assessment'};
type Snapshot={preferences?:Preferences;trainingDay?:boolean;week?:{mealDays:number;waterDays:number;calories:number};selections:Record<string,Record<string,string>>;logs:MealLog[];water:WaterLog[];waterGoalMl:number};
const mealTypes:MealType[]=['Breakfast','Lunch','Snack','Dinner'];
const icons=['◒','✳','◌','◔'];
function localDate(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function safeMacro(value:number){return Math.max(0,Math.round(value))}
function grams(n:number){return `${n} g`}
function MacroLine({macro}:{macro:Macro}){return <div className="nutrition-macro-line"><span><b>{macro.calories}</b> kcal</span><span>P <b>{macro.proteinG}g</b></span><span>C <b>{macro.carbsG}g</b></span><span>F <b>{macro.fatG}g</b></span></div>}
function ProgressCard({label,value,target,unit,color='lime'}:{label:string;value:number;target:number;unit:string;color?:'lime'|'purple'}){const progress=target?Math.min(100,value/target*100):0;return <article className="nutrition-progress-card"><div><span>{label}</span><b>{value.toLocaleString()}<small> / {target?`${target.toLocaleString()} ${unit}`:'—'}</small></b></div><div className="nutrition-progress-track"><i className={`nutrition-progress-fill ${color}`} style={{width:`${progress}%`}}/></div><small>{target?`${Math.round(progress)}% of estimated target`:'Estimate unavailable'}</small></article>}

export default function Nutrition(){
  const {user}=useAuth();
  const [date,setDate]=useState(localDate),[snapshot,setSnapshot]=useState<Snapshot>({selections:{},logs:[],water:[],waterGoalMl:2000});
  const [chosen,setChosen]=useState<Record<MealType,string>>({Breakfast:'',Lunch:'',Snack:'',Dinner:''});
  const [message,setMessage]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[waterInput,setWaterInput]=useState('250'),[goalInput,setGoalInput]=useState('2000');
  const [editing,setEditing]=useState<MealLog|null>(null);
  const assessment=user?.assessment;
  const preferences={...defaultPreferences,...snapshot.preferences};
  const pref=preferences.diet==='Eggetarian'&&assessment?.dietaryPreference!=='Vegan'?'Eggetarian':assessment?.dietaryPreference||'No preference',restrictions=assessment?.restrictions||'';
  const targets=useMemo(()=>preferences.pauseEstimates?null:estimateNutrition(assessment as Assessment|null|undefined),[assessment,preferences.pauseEstimates]);
  const options=useMemo(()=>Object.fromEntries(mealTypes.map(type=>[type,mealCatalog.filter(m=>m.type===type&&mealForPreference(m,pref,restrictions))])) as Record<MealType,MealOption[]>,[pref,restrictions]);
  const load=async(nextDate=date)=>{setLoading(true);try{const result=await api<Partial<Snapshot>>(`/api/me/nutrition?date=${encodeURIComponent(nextDate)}`);const normalized:Snapshot={preferences:result.preferences,trainingDay:result.trainingDay,week:result.week,selections:result.selections&&typeof result.selections==='object'?result.selections:{},logs:Array.isArray(result.logs)?result.logs:[],water:Array.isArray(result.water)?result.water:[],waterGoalMl:Number.isFinite(result.waterGoalMl)&&Number(result.waterGoalMl)>0?Number(result.waterGoalMl):2000};setSnapshot(normalized);setGoalInput(String(normalized.waterGoalMl));const saved=normalized.selections[nextDate]||{};setChosen(Object.fromEntries(mealTypes.map(type=>[type,saved[type]||''])) as Record<MealType,string>);setMessage('')}catch(e){setMessage(e instanceof Error?e.message:'Could not load your nutrition data.')}finally{setLoading(false)}};
  useEffect(()=>{setEditing(null);void load(date)},[date]);
  const totals=snapshot.logs.reduce<Macro>((sum,x)=>({calories:sum.calories+x.calories,proteinG:sum.proteinG+x.proteinG,carbsG:sum.carbsG+x.carbsG,fatG:sum.fatG+x.fatG}),{calories:0,proteinG:0,carbsG:0,fatG:0});
  const waterTotal=snapshot.water.reduce((n,x)=>n+x.amountMl,0),waterPct=snapshot.waterGoalMl?Math.min(100,waterTotal/snapshot.waterGoalMl*100):0;
  function activeMeal(type:MealType,index:number){const list=options[type];if(!list.length)return null;const stored=chosen[type]||snapshot.selections[date]?.[type]||'';const id=stored.split('~')[0];return list.find(m=>m.id===id||m.name===id)||list[(new Date(`${date}T12:00:00`).getDay()+index*2)%list.length]||null}
  function allowedSwaps(option:MealOption){return option.swaps.filter(s=>{const replacement=s.ingredient.split(/\s+instead of\s+/i)[0].replace(/^\+\s*/, '');return mealForPreference({...option,name:replacement,ingredients:[replacement]},pref,restrictions)})}
  function activeSwap(type:MealType,option:MealOption){const value=chosen[type]||snapshot.selections[date]?.[type]||'';const swapId=value.split('~')[1]||'';return allowedSwaps(option).find(x=>x.id===swapId)||null}
  function mealMacro(option:MealOption,swapId:string):Macro{const swap=allowedSwaps(option).find(x=>x.id===swapId);return {calories:safeMacro(option.calories+(swap?.caloriesDelta||0)),proteinG:safeMacro(option.proteinG+(swap?.proteinDelta||0)),carbsG:safeMacro(option.carbsG+(swap?.carbsDelta||0)),fatG:safeMacro(option.fatG+(swap?.fatDelta||0))}}
  function chooseMeal(type:MealType,id:string){setChosen(v=>({...v,[type]:id+'~'}))}
  function chooseSwap(type:MealType,option:MealOption,swapId:string){setChosen(v=>({...v,[type]:`${option.id}~${swapId}`}))}
  async function saveChoice(type:MealType,option:MealOption,swapId:string){setBusy(true);setMessage('');try{const mealId=`${option.id}~${swapId}`;const r=await api<{selections:Record<string,string>}>(`/api/me/nutrition`,{method:'PUT',body:JSON.stringify({date,meal:type,mealId})});setSnapshot(v=>({...v,selections:{...v.selections,[date]:r.selections}}));setMessage(`${type} added to your plan.`)}catch(e){setMessage(e instanceof Error?e.message:'Could not save this meal idea.')}finally{setBusy(false)}}
  async function logMeal(type:MealType,option:MealOption,swapId:string){setBusy(true);setMessage('');try{const macro=mealMacro(option,swapId),entry=await api<{entry:MealLog}>('/api/me/nutrition/logs',{method:'POST',body:JSON.stringify({date,meal:type,mealId:`${option.id}~${swapId}`,name:option.name,...macro})});setSnapshot(v=>({...v,logs:[entry.entry,...v.logs.filter(item=>item.id!==entry.entry.id)]}));setMessage(`${type} logged to today’s nutrition.`)}catch(e){setMessage(e instanceof Error?e.message:'Could not log this meal.')}finally{setBusy(false)}}
  async function removeMeal(id:string){setBusy(true);try{await api(`/api/me/nutrition/logs/${id}?date=${encodeURIComponent(date)}`,{method:'DELETE'});setSnapshot(v=>({...v,logs:v.logs.filter(x=>x.id!==id)}));setMessage('Meal removed from today’s totals.')}catch(e){setMessage(e instanceof Error?e.message:'Could not remove that meal.')}finally{setBusy(false)}}
  async function addWater(amount:number){setBusy(true);try{const r=await api<{entry:WaterLog}>('/api/me/nutrition/water',{method:'POST',body:JSON.stringify({date,amountMl:amount})});setSnapshot(v=>({...v,water:[r.entry,...v.water]}));setMessage(`${amount} ml water added.`)}catch(e){setMessage(e instanceof Error?e.message:'Could not log water.')}finally{setBusy(false)}}
  async function saveWaterGoal(){const goalMl=Number(goalInput);setBusy(true);try{const r=await api<{waterGoalMl:number}>('/api/me/nutrition/water/goal',{method:'PUT',body:JSON.stringify({goalMl})});setSnapshot(v=>({...v,waterGoalMl:r.waterGoalMl}));setMessage('Your daily hydration goal is saved.')}catch(e){setMessage(e instanceof Error?e.message:'Choose a goal from 500 to 7,000 ml.')}finally{setBusy(false)}}
  async function undoWater(id:string){setBusy(true);try{await api(`/api/me/nutrition/water/${id}?date=${encodeURIComponent(date)}`,{method:'DELETE'});setSnapshot(v=>({...v,water:v.water.filter(x=>x.id!==id)}));setMessage('Water entry removed.')}catch(e){setMessage(e instanceof Error?e.message:'Could not remove that water entry.')}finally{setBusy(false)}}
  async function saveFood(form:HTMLFormElement){
    const values=new FormData(form);
    const fields=['calories','proteinG','carbsG','fatG'];
    const payload={date,meal:values.get('meal'),mealId:editing?.mealId||'custom',name:values.get('name'),
      ...Object.fromEntries(fields.map(key=>[key,Number(values.get(key))]))};
    setBusy(true);
    try {
      const result=await api<{entry:MealLog}>('/api/me/nutrition/logs'+(editing?'/'+editing.id:''),{method:editing?'PUT':'POST',body:JSON.stringify(payload)});
      setSnapshot(current=>({...current,logs:[result.entry,...current.logs.filter(item=>item.id!==result.entry.id)]}));
      setEditing(null);form.reset();setMessage('Food entry saved.');
    } catch(error) {setMessage(error instanceof Error?error.message:'Could not save this entry.')}
    finally {setBusy(false);}
  }
  async function savePreferences(next:Preferences){
    setBusy(true);
    setSnapshot(current=>({...current,preferences:next}));
    try {
      const result=await api<{preferences:Preferences}>('/api/me/nutrition',{method:'PUT',body:JSON.stringify({preferences:next})});
      setSnapshot(current=>({...current,preferences:result.preferences}));
      setMessage('Nutrition preferences saved.');
    } catch (error) {
      setSnapshot(current=>({...current,preferences}));
      setMessage(error instanceof Error?error.message:'Could not save preferences.');
    } finally {setBusy(false);}
  }
  const upcomingDates=Array.from({length:7},(_,index)=>{
    const next=new Date(`${date}T12:00:00`);
    next.setDate(next.getDate()+index);
    return next.toLocaleDateString('sv-SE');
  });
  const weeklyPlan=upcomingDates.map(day=>({day,meals:mealTypes.filter(type=>preferences.includeSnack||type!=='Snack').flatMap(type=>{
    const value=snapshot.selections[day]?.[type]||'';
    const [id,swapId]=value.split('~');
    const meal=options[type].find(item=>item.id===id||item.name===id);
    if(!meal)return [];
    return [{meal,swap:allowedSwaps(meal).find(item=>item.id===swapId)}];
  })}));
  const grocery=new Map<string,number>();
  for(const day of weeklyPlan)for(const {meal,swap} of day.meals){
    const ingredients=new Set(meal.ingredients);
    if(swap){
      const [replacement,removed]=swap.ingredient.split(/\s+instead of\s+/i);
      if(removed){
        const original=[...ingredients].find(item=>item.toLowerCase()===removed.toLowerCase());
        if(original)ingredients.delete(original);
      }
      ingredients.add(replacement.replace(/^\+\s*/,''));
    }
    for(const ingredient of ingredients)grocery.set(ingredient,(grocery.get(ingredient)||0)+1);
  }
  const insights:string[]=[];
  if(snapshot.week) insights.push(`Seven days ending on the selected date: meals logged on ${snapshot.week.mealDays} days and water on ${snapshot.week.waterDays} days.`);
  if(snapshot.trainingDay) insights.push('Training day. Fit meals and hydration around the workout time that works for you.');
  if(targets){if(totals.proteinG<targets.proteinG&&mealTypes.some(t=>snapshot.logs.some(x=>x.meal===t)))insights.push(`You’re at ${totals.proteinG} of about ${targets.proteinG} g protein so far. A protein-rich option at your next meal could help close the gap.`);if(totals.calories>targets.calories*1.2)insights.push('Your logged energy is above today’s estimate. Daily needs naturally vary; use this as information, not a score.');if(date===localDate()&&totals.calories>0&&totals.calories<targets.calories*.65&&new Date().getHours()>=18)insights.push('Your logged energy is below today’s estimate. If you’re hungry, consider a satisfying meal or snack.');}
  const mealLogCounts=mealTypes.map(t=>snapshot.logs.filter(x=>x.meal===t).length);if(snapshot.logs.length>=2&&Math.max(...mealLogCounts)>=2&&mealLogCounts.some(n=>n===0))insights.push('Several entries are in one meal period. Logging other meals when convenient can make your day’s pattern easier to see.');
  if(waterTotal<snapshot.waterGoalMl)insights.push(`${Math.max(0,snapshot.waterGoalMl-waterTotal).toLocaleString()} ml remains to your personal hydration goal.`);
  if(snapshot.logs.length===1)insights.push('One meal is logged so far. Add meals as you go for a fuller daily picture.');
  return <>
    <div className="page-intro nutrition-intro"><Eyebrow>FUEL YOUR EVERYDAY</Eyebrow><h2>Nutrition, made practical</h2><p>Meal ideas and simple tracking shaped around your goal, routine and food preferences.</p></div>
    <section className="nutrition-banner" aria-labelledby="nutrition-personal-heading">
      <header className="nutrition-banner-heading">
        <Leaf size={23} aria-hidden="true"/>
        <h3 id="nutrition-personal-heading">{assessment?`${assessment.goal} · ${pref}`:'Your daily nutrition space'}</h3>
        <span className="nutrition-personal-tag"><Sparkles size={13} aria-hidden="true"/> PERSONALIZED</span>
      </header>
      <p>Indian and international meal ideas, with portions you can adapt. Nutrition values are approximate estimates; this is not medical or dietetic advice.</p>
    </section>
    <div className="nutrition-date-row"><label>Today’s view<input aria-label="Nutrition date" type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><span>{new Date(`${date}T12:00:00`).toLocaleDateString('en',{weekday:'long',month:'long',day:'numeric'})}</span></div>
    {message&&<p className="nutrition-message" role="status" aria-live="polite">{message}</p>}
    {loading?<div className="nutrition-loading">Loading your daily fuel…</div>:<>
      <details className="nutrition-targets"><summary>Meal and estimate preferences</summary>
        <label><input type="checkbox" checked={preferences.pauseEstimates} disabled={busy} onChange={e=>void savePreferences({...preferences,pauseEstimates:e.target.checked})}/> Pause calorie and macro targets</label>
        <p>Pause estimates if pregnant, managing an eating-disorder concern, or following medical dietary guidance. A qualified dietitian can help tailor targets.</p>
        <label><input type="checkbox" checked={preferences.includeSnack} disabled={busy} onChange={e=>void savePreferences({...preferences,includeSnack:e.target.checked})}/> Include a snack in meal ideas</label>
        <label>Meal preference <select value={preferences.diet} disabled={busy} onChange={e=>void savePreferences({...preferences,diet:e.target.value})}><option value="assessment">Use assessment preference</option><option value="Eggetarian">Eggetarian</option></select></label>
      </details><section className="nutrition-targets"><div className="nutrition-section-heading"><div><Eyebrow>YOUR DAILY SNAPSHOT</Eyebrow><h3>Progress at a glance</h3></div><span>From meals you log</span></div><div className="nutrition-progress-grid"><ProgressCard label="Energy" value={totals.calories} target={targets?.calories||0} unit="kcal"/><ProgressCard label="Protein" value={totals.proteinG} target={targets?.proteinG||0} unit="g" color="purple"/><ProgressCard label="Carbohydrates" value={totals.carbsG} target={targets?.carbsG||0} unit="g"/><ProgressCard label="Fat" value={totals.fatG} target={targets?.fatG||0} unit="g" color="purple"/></div><p className="nutrition-estimate-note">{targets?`Estimated target ${targets.calories.toLocaleString()} kcal/day · maintenance estimate ${targets.maintenance.toLocaleString()} kcal/day. Based on your self-reported profile, training days and fitness level.`:preferences.pauseEstimates?'Calorie and macro estimates are paused.':'Estimates are shown for supported adult ages (19–78) with complete data and a reasonable display range; otherwise, you can still plan meals and track hydration.'} Estimates can differ substantially from actual needs; consider a qualified dietitian for personal guidance.</p></section>
      <div className="nutrition-layout"><section className="nutrition-meal-section"><div className="nutrition-section-heading"><div><Eyebrow>YOUR DAY, ONE MEAL AT A TIME</Eyebrow><h3>Suggested meal plan</h3></div><span>{pref} · practical portions</span></div><div className="nutrition-meal-grid">{mealTypes.filter(type=>preferences.includeSnack||type!=='Snack').map((type,index)=>{const option=activeMeal(type,index);if(!option)return <article className="nutrition-meal-card" key={type}><small>{type.toUpperCase()}</small><p>No suitable catalog ideas match these food restrictions yet.</p></article>;const swap=activeSwap(type,option),swapId=swap?.id||'',macro=mealMacro(option,swapId),isSaved=(snapshot.selections[date]?.[type]||'')===option.id+'~'+swapId,isLogged=snapshot.logs.some(x=>x.meal===type&&x.mealId===`${option.id}~${swapId}`);return <article className="nutrition-meal-card" key={type}><header><span className="meal-icon">{icons[index]}</span><div><small>YOUR {type.toUpperCase()}</small><h4>{option.name}</h4></div><button className="meal-reroll" type="button" aria-label={`Choose another ${type.toLowerCase()} idea`} onClick={()=>{const list=options[type],at=list.findIndex(x=>x.id===option.id);chooseMeal(type,list[(at+1)%list.length]?.id||option.id)}}><RefreshCw size={15}/></button></header><p className="nutrition-portion">{option.portion}</p><div className="nutrition-ingredients"><b>Ingredients</b><span>{option.ingredients.join(' · ')}{swap?` · ${swap.ingredient}`:''}</span></div><MacroLine macro={macro}/>{allowedSwaps(option).length>0&&<label className="nutrition-swap">Swap an ingredient<select value={swapId} onChange={e=>chooseSwap(type,option,e.target.value)}><option value="">No swap</option>{allowedSwaps(option).map(s=><option value={s.id} key={s.id}>{s.label} · {s.description}</option>)}</select></label>}<div className="nutrition-card-actions"><Button variant="outline" disabled={busy||isSaved} onClick={()=>void saveChoice(type,option,swapId)}>{isSaved?'Saved for today':'Save meal idea'} {isSaved&&<Check size={14}/>}</Button><Button variant="lime" disabled={busy||isLogged} onClick={()=>void logMeal(type,option,swapId)}>{isLogged?'Logged today':'Log this meal'} <Plus size={14}/></Button></div>{swap&&<small className="nutrition-swap-note">Approximate change: {swap.description}</small>}</article>})}</div><p className="nutrition-source-note">Meal nutrient estimates and ingredient swaps are illustrative per listed portion, not nutrition-label values. Check product labels and ingredients for allergies or cross-contact.</p></section>
        <aside className="nutrition-side-column"><section className="hydration-card"><div className="nutrition-section-heading"><div><Eyebrow>HYDRATION</Eyebrow><h3>Water check-in</h3></div><span className="hydration-icon"><Droplets size={18}/></span></div><div className="hydration-reading"><strong>{waterTotal.toLocaleString()}<small> ml</small></strong><span>of {snapshot.waterGoalMl.toLocaleString()} ml goal</span></div><div className="hydration-track"><i style={{width:`${waterPct}%`}}/></div><div className="hydration-goal-form"><label>Daily goal (ml)<input type="number" min="500" max="7000" step="250" value={goalInput} onChange={e=>setGoalInput(e.target.value)}/></label><Button variant="outline" disabled={busy||Number(goalInput)===snapshot.waterGoalMl} onClick={()=>void saveWaterGoal()}>Save goal</Button></div><div className="water-quick-add"><Button variant="outline" disabled={busy} onClick={()=>void addWater(250)}><Plus size={14}/> 250 ml</Button><Button variant="outline" disabled={busy} onClick={()=>void addWater(500)}><Plus size={14}/> 500 ml</Button></div><div className="water-custom-add"><input aria-label="Custom water amount in millilitres" type="number" min="50" max="2000" step="50" value={waterInput} onChange={e=>setWaterInput(e.target.value)}/><Button variant="lime" disabled={busy||Number(waterInput)<50||Number(waterInput)>2000} onClick={()=>void addWater(Number(waterInput))}>Add water</Button></div>{snapshot.water.length>0&&<div className="water-entry-list">{snapshot.water.slice(0,4).map(x=><div key={x.id}><span>{x.amountMl} ml · {new Date(x.loggedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><button type="button" disabled={busy} aria-label={`Remove ${x.amountMl} millilitres of water`} onClick={()=>void undoWater(x.id)}><Minus size={13}/></button></div>)}</div>}<p className="hydration-note">Your goal is personal and adjustable. Needs vary with weather, activity, diet and health; follow clinician guidance when you have a fluid restriction.</p></section>
          <section className="nutrition-insights"><div className="nutrition-section-heading"><div><Eyebrow>GENTLE CHECK-INS</Eyebrow><h3>Today’s insights</h3></div><Sparkles size={16}/></div>{insights.length?<ul>{insights.slice(0,4).map((x,i)=><li key={i}>{x}</li>)}</ul>:<p>Your day is taking shape. Log meals and water to see supportive check-ins here.</p>}</section></aside></div>
      <details className="nutrition-targets"><summary>Seven-day meal plan and shopping list</summary>
        <p>Save meal ideas on the dates you want to plan. The list groups repeated ingredients by the number of saved meals that use them.</p>
        <ul>{weeklyPlan.map(day=><li key={day.day}>{day.day} · {day.meals.map(({meal})=>meal.name).join(', ')||'No saved meals'}</li>)}</ul>
        {!!grocery.size&&<ul>{[...grocery].sort(([a],[b])=>a.localeCompare(b)).map(([ingredient,count])=><li key={ingredient}>{ingredient} · {count} {count===1?'meal':'meals'}</li>)}</ul>}
      </details>
      <section className="nutrition-log-section"><div className="nutrition-section-heading"><div><Eyebrow>YOUR DAILY RECORD</Eyebrow><h3>Logged meals</h3></div><span>{snapshot.logs.length} entries</span></div>
        <details key={editing?.id||'new'} open={editing?true:undefined}><summary>{editing?'Edit logged food':'Log custom food'}</summary>
          <form className="profile-card" onSubmit={event=>{event.preventDefault();void saveFood(event.currentTarget)}}>
            <label>Food name<input name="name" required maxLength={120} defaultValue={editing?.name}/></label>
            <label>Meal<select name="meal" defaultValue={editing?.meal||'Breakfast'}>{mealTypes.map(type=><option key={type}>{type}</option>)}</select></label>
            {([['calories','Energy (kcal)'],['proteinG','Protein (g)'],['carbsG','Carbohydrates (g)'],['fatG','Fat (g)']] as const).map(([key,label])=>
              <label key={key}>{label}<input name={key} type="number" required min={0} max={2500} step="any" defaultValue={editing?.[key]}/></label>)}
            <div className="profile-actions"><Button type="submit" disabled={busy}>Save food entry</Button>{editing&&<Button type="button" variant="outline" onClick={()=>setEditing(null)}>Cancel</Button>}</div>
          </form></details>{snapshot.logs.length?<div className="nutrition-log-list">{snapshot.logs.map(x=><article key={x.id}><span className="meal-log-mark"><Apple size={16}/></span><div><b>{x.meal} · {x.name}</b><small>{new Date(x.loggedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · {grams(x.proteinG)} protein · {x.calories} kcal</small></div><button type="button" disabled={busy} onClick={()=>setEditing(x)}>Edit</button><button type="button" disabled={busy} aria-label={`Remove ${x.name} from log`} onClick={()=>void removeMeal(x.id)}><Trash2 size={14}/></button></article>)}</div>:<p className="nutrition-log-empty">No meals logged for this date yet. Use <b>Log this meal</b> on any suggestion to start tracking.</p>}</section>
      <p className="nutrition-health-note">FitSpark’s calorie estimate uses the Mifflin–St Jeor resting-energy equation with a broad activity multiplier inferred from your self-reported routine. The modest goal adjustment is an app estimate, not a clinical prescription. This estimate is not appropriate for pregnancy, eating-disorder care, or medical nutrition needs; seek a qualified professional when relevant. References: <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noreferrer">Mifflin–St Jeor study</a> · <a href="https://www.niddk.nih.gov/bwp" target="_blank" rel="noreferrer">NIDDK Body Weight Planner</a> · <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/" target="_blank" rel="noreferrer">ISSN protein and exercise position stand</a>.</p>
    </>}
  </>;
}
