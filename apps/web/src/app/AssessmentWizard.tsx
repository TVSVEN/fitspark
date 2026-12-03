import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, HeartPulse, Sparkles, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, type Assessment } from '../lib/api';
import { useAuth } from './AuthContext';
import { Button } from './ui';

const dayList=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const bodyTypes=[['Lean','<18% body fat'],['Athletic','18% - 25% body fat'],['Average','25% - 32% body fat'],['Overweight','32% - 39% body fat'],['Obese','>39% body fat']];
const goals=[['Lose weight','Burn fat & get lean'],['Gain Muscle','Build muscle mass & improve strength'],['Stay Fit','Tone up & improve overall fitness']];
const levels=["I can't catch my breath if I climb a flight of stairs","I've been off fitness for last 6 months","I know I'm fit but have been fitter","Believe me, I am really fit"];
const range=['0','1-5','6-10','>10'];
const prompts=[
  'Meet your AI assistant','What describes you the best?','Your age','Your weight','Your height','Select your body type','What is your fitness goal?','How many days do you want to work out?','What is your current fitness level?','How many bodyweight squats can you do in one go?','How many push-ups can you do in one go?','How many pull-ups can you do in one go?','Do you have any serious injuries?','Where do you prefer to train?','Your plan, your pace','What equipment do you have?','How do you eat?','Any foods you avoid or allergies?','Review your answers'
];
const blank:Assessment={gender:null,age:0,weightKg:0,heightCm:0,bodyType:'' as Assessment['bodyType'],goal:'' as Assessment['goal'],workoutDays:[],fitnessLevel:'',squatCount:'',pushupCount:'',pullupCount:'',seriousInjuries:'' as Assessment['seriousInjuries'],workoutLocation:'Home',workoutDurationMinutes:30,equipment:[],dietaryPreference:'No preference',restrictions:''};

export default function AssessmentWizard(){
  const {refreshUser}=useAuth(),navigate=useNavigate();
  const [step,setStep]=useState(0),[answers,setAnswers]=useState<Assessment>(blank),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const update=(key:keyof Assessment,value:unknown)=>setAnswers(a=>({...a,[key]:value}));
  const questionCount=17,progress=Math.min(100,Math.round(Math.max(0,step-1)/questionCount*100));
  const disabled=useMemo(()=>{
    if(step===1)return !answers.gender;
    if(step===2)return !answers.age;
    if(step===3)return !answers.weightKg;
    if(step===4)return !answers.heightCm||answers.heightCm<90||answers.heightCm>250;
    if(step===5)return !answers.bodyType;
    if(step===6)return !answers.goal;
    if(step===7)return answers.workoutDays.length<3||answers.workoutDays.length>6;
    if(step===8)return !answers.fitnessLevel;
    if(step===9)return !answers.squatCount;
    if(step===10)return !answers.pushupCount;
    if(step===11)return !answers.pullupCount;
    if(step===12)return !answers.seriousInjuries;
    if(step===13)return !answers.workoutLocation;
    if(step===16)return !answers.dietaryPreference;
    return false;
  },[answers,step]);
  const goNext=async()=>{
    if(disabled)return;
    if(step<18){setStep(s=>s+1);setError('');return;}
    setSaving(true);setError('');
    try{await api('/api/me/assessment',{method:'PUT',body:JSON.stringify(answers)});await api('/api/me/plan/generate',{method:'POST',body:'{}'});await refreshUser();navigate('/plan');}
    catch(e){setError(e instanceof Error?e.message:'Unable to save your assessment. Try again.');}
    finally{setSaving(false);}
  };
  const view=()=>{
    if(step===0)return <div className="coach-intro"><div className="coach-orbit"><div className="coach-face"><span>AI</span></div><Sparkles className="coach-spark" size={20}/></div><div className="coach-name">AI ASSISTANT</div><p>Hi, I’m your FitSpark AI assistant. I’ll create a starter workout plan around your goals, experience, schedule, and preferences. Answer a few questions to get started.</p></div>;
    if(step===1)return <div className="choice-stack">{['Male','Female'].map(x=><button key={x} onClick={()=>update('gender',x)} className={`choice-row ${answers.gender===x?'chosen':''}`}><span className="radio-dot"/><b>{x}</b></button>)}</div>;
    if(step===2)return <label className="big-field"><input aria-label="Your age" type="number" min="10" max="100" placeholder="Age" value={answers.age||''} onChange={e=>update('age',Number(e.target.value))}/><span>years</span></label>;
    if(step===3)return <label className="big-field"><input aria-label="Your weight" type="number" min="20" max="350" step="0.1" placeholder="Weight" value={answers.weightKg||''} onChange={e=>update('weightKg',Number(e.target.value))}/><span>kg</span></label>;
    if(step===4)return <label className="big-field"><input aria-label="Height in centimetres" inputMode="decimal" type="number" min="90" max="250" step="0.1" placeholder="Height" value={answers.heightCm||''} onChange={e=>update('heightCm',Number(e.target.value))}/><span>cm</span></label>;
    if(step===5)return <div className="body-type-list">{bodyTypes.map(([name,range])=><button key={name} className={`body-type-row ${answers.bodyType===name?'chosen':''}`} onClick={()=>update('bodyType',name)}><UserRound size={21}/><span><b>{name}</b><small>{range}</small></span><span className="radio-dot"/></button>)}<p className="assessment-note">Body type is self-selected and is not a medical measurement.</p></div>;
    if(step===6)return <div className="goal-list">{goals.map(([name,sub],i)=><button key={name} onClick={()=>update('goal',name)} className={`goal-choice ${answers.goal===name?'chosen':''}`}><span className={`goal-glyph goal-${i}`}>{['↗','✳','◒'][i]}</span><span><b>{name}</b><small>{sub}</small></span><span className="radio-dot"/></button>)}</div>;
    if(step===7)return <div className="day-selector">{dayList.map(d=><button key={d} className={answers.workoutDays.includes(d)?'selected':''} onClick={()=>update('workoutDays',answers.workoutDays.includes(d)?answers.workoutDays.filter(x=>x!==d):[...answers.workoutDays,d])}>{d}<span>{answers.workoutDays.includes(d)?'✓':'+'}</span></button>)}</div>;
    if(step===8)return <div className="level-list">{levels.map((x,i)=><button key={x} onClick={()=>update('fitnessLevel',x)} className={`level-choice ${answers.fitnessLevel===x?'chosen':''}`}><span className="level-number">0{i+1}</span><span>{x}</span><span className="radio-dot"/></button>)}</div>;
    if(step>=9&&step<=11){const key=(step===9?'squatCount':step===10?'pushupCount':'pullupCount') as 'squatCount'|'pushupCount'|'pullupCount';const options=step===9?['0','1-5','6-15','>15']:range;return <div className="choice-stack">{options.map(x=><button key={x} onClick={()=>update(key,x)} className={`choice-row ${answers[key]===x?'chosen':''}`}><span className="radio-dot"/><b>{x}</b></button>)}</div>}
    if(step===12)return <div className="injury-prompt"><HeartPulse size={36}/><p>FitSpark doesn’t provide medical assessments. If you have an injury or health concern, consider guidance from a qualified professional.</p><div className="choice-inline">{['Yes','No'].map(x=><button key={x} onClick={()=>update('seriousInjuries',x)} className={answers.seriousInjuries===x?'chosen':''}>{x}</button>)}</div></div>;
    if(step===13)return <div className="choice-stack">{(['Home','Gym'] as const).map(x=><button key={x} onClick={()=>update('workoutLocation',x)} className={`choice-row ${answers.workoutLocation===x?'chosen':''}`}><span className="radio-dot"/><b>{x}</b></button>)}</div>;
    if(step===14)return <div className="assessment-pace-note"><Sparkles size={25}/><p>Your weekly plan adapts to your selected training days and movement count ranges. There is no fixed session duration—pause, rest, or finish at your own pace.</p></div>;
    if(step===15){const options=['No equipment','Dumbbells','Adjustable dumbbells','Resistance bands','Exercise mat','Chair','Bench','Pull-up bar','Other household equipment','Treadmill','Stationary bike','Elliptical'];return <div className="day-selector equipment-selector">{options.map(x=><button key={x} className={answers.equipment.includes(x)?'selected':''} onClick={()=>update('equipment',answers.equipment.includes(x)?answers.equipment.filter(y=>y!==x):[...answers.equipment,x])}>{x}<span>{answers.equipment.includes(x)?'✓':'+'}</span></button>)}</div>}
    if(step===16)return <div className="choice-stack">{(['Vegetarian','Non-vegetarian','Vegan','No preference'] as const).map(x=><button key={x} onClick={()=>update('dietaryPreference',x)} className={`choice-row ${answers.dietaryPreference===x?'chosen':''}`}><span className="radio-dot"/><b>{x}</b></button>)}</div>;
    if(step===17)return <label className="big-field"><input aria-label="Food restrictions" maxLength={240} placeholder="Allergies or foods to avoid" value={answers.restrictions} onChange={e=>update('restrictions',e.target.value)}/><span>optional</span></label>;
    return <div className="assessment-review"><p>Check your responses before FitSpark creates your starter plan.</p><dl><div><dt>Goal</dt><dd>{answers.goal}</dd></div><div><dt>Height / weight</dt><dd>{answers.heightCm} cm · {answers.weightKg} kg</dd></div><div><dt>Training days</dt><dd>{answers.workoutDays.join(' · ')}</dd></div><div><dt>Fitness level</dt><dd>{answers.fitnessLevel}</dd></div><div><dt>Body type</dt><dd>{answers.bodyType}</dd></div><div><dt>Training setup</dt><dd>{answers.workoutLocation} · {answers.equipment.join(', ')||'No equipment selected'} · Flexible duration</dd></div><div><dt>Food preference</dt><dd>{answers.dietaryPreference} · {answers.restrictions||'No exclusions added'}</dd></div><div><dt>Current capacity</dt><dd>Squats {answers.squatCount} · Push-ups {answers.pushupCount} · Pull-ups {answers.pullupCount}</dd></div><div><dt>Serious injury</dt><dd>{answers.seriousInjuries}</dd></div></dl><p className="assessment-note">This is a self-reported fitness questionnaire, not a medical assessment. Stop exercising if you feel pain and seek professional guidance for injuries or health concerns.</p></div>;
  };

  return <main className="assessment-page"><header className="assessment-top"><button className="assessment-back" onClick={()=>step===0?navigate('/overview'):setStep(s=>Math.max(0,s-1))} aria-label="Previous"><ArrowLeft size={19}/></button><div className="progress-wrap"><div className="progress-caption"><span>FITNESS ASSESSMENT</span><b>{Math.min(step,18)} <i>/ 18</i></b></div><div className="progress-track"><span style={{width:`${progress}%`}}/></div></div><button className="assessment-exit" onClick={()=>navigate('/overview')} aria-label="Close assessment">×</button></header>
    <div className="assessment-body"><div className="assessment-kicker">YOUR PLAN BEGINS WITH YOU</div><h1>{prompts[step]}</h1>{step===2&&<p className="question-hint">It helps us select the right exercises</p>}{step===3&&<p className="question-hint">It helps in determining your BMI</p>}{step===4&&<p className="question-hint">Type your height in centimetres (90–250 cm).</p>}{step===7&&<p className="question-hint">Please select 3 to 6 days</p>}{step===15&&<p className="question-hint">Choose all that apply, or leave empty for bodyweight training.</p>}
      <div className="assessment-answer">{view()}</div>{error&&<p className="form-error">{error}</p>}
      <div className="assessment-controls">{step>0&&<Button variant="quiet" onClick={()=>{setError('');setStep(s=>s-1)}}><ArrowLeft size={16}/> Previous</Button>}<Button variant="lime" disabled={disabled||saving} onClick={goNext}>{saving?'Creating your plan…':step===18?'FINISH':step===0?'NEXT':'NEXT'}<ArrowRight size={16}/></Button></div>
    </div><p className="assessment-footer">FITSPARK <span>·</span> MOVE AT YOUR OWN PACE</p>
  </main>;
}
