import FunctionalVideoReview from './FunctionalVideoReview';
import { ExerciseVideoAttribution } from './ExerciseVideoRows';
import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, ExternalLink, KeyRound, RefreshCw, ShieldCheck, Video } from 'lucide-react';
import { api } from '../lib/api';
import { Button, Eyebrow } from '../app/ui';

type Candidate={metadataUnavailable?:boolean;archived?:boolean;playbackStatus?:string;legacyRecovery?:boolean;videoId:string;title:string;channel:string;channelId?:string|null;duration?:string|null;durationSeconds:number|null;definition?:string|null;metadataRetrievedAt?:string|null;embeddingAvailable:boolean;thumbnail?:string|null;watchUrl:string;embedUrl:string};
type RecordItem={suggestedChecks?:Record<string,Record<string,boolean>>;canonicalName?:string;primaryVideo?:Candidate|null;reviewDrafts?:Record<string,Record<string,boolean>>;recoveryQueue?:string|null;professionalQueue?:string|null;pendingCandidateIds?:string[];priority?:{savedPlan:number;generatedPlan:number;homeWorkout:number};searchQueued?:boolean;searchQuery?:string|null;nextSearchAt?:string|null;currentVideo?:Candidate&{verificationStatus:string};candidateReviews?:Record<string,{verificationStatus:string;rejectionReason?:string;checks?:Record<string,boolean>}>;exerciseName:string;exerciseCategory?:string;equipmentGroup?:string;exercisePhases:string[];phaseDurationMaxSeconds:number;verificationStatus:string;candidateVideos:Candidate[];videoId?:string|null;rejectionReason?:string|null;lastVerificationDate?:string|null};
type EquivalenceReview={nameA:string;nameB:string;status:string;reason:string;sourceName?:string|null};
type ReviewData={equivalenceReviews?:EquivalenceReview[];quota?:{searchesUsedToday:number;dailySearchLimit:number};pilotNames:string[];pilotDefaults:Record<string,string>;exerciseNames:string[];records:RecordItem[];uniqueExercises:number;approvedVideos:number;coveragePercent:number};
const checks:[string,string][]=[['exactExerciseMatch','Correct exercise demonstration'],['equipmentVariation','Correct equipment and variation'],['durationAppropriate','Duration meets the professional phase requirements'],['humanInstructor','A real human physically demonstrates the movement'],['professionalInstructor','Instructor or channel is qualified and reputable'],['notAIGenerated','Not AI-generated or synthetic'],['notShortForm','Standard video, not a Short or Reel'],['instructorFaceVisible','Instructor’s face is clearly visible'],['bodyMovementVisible','Relevant body movements and form are visible'],['spokenEnglish','Clear spoken English instruction is audible'],['backgroundMusic','No background music'],['noPromotionalContent','No unrelated promotion or long introduction'],['technique','Form and technique are accurate and safe'],['audioVisualQuality','Audio and image are clear enough to learn from'],['embedPlayback','The video plays successfully in this FitSpark preview']];

const planCount = (record: RecordItem) => (record.priority?.savedPlan || 0) + (record.priority?.generatedPlan || 0);
const homeCount = (record: RecordItem) => record.priority?.homeWorkout || 0;
const priorityScore = (record: RecordItem) => (record.priority?.savedPlan || 0) * 10 + planCount(record) + homeCount(record);

const legacyChecks = ['exactExerciseMatch', 'equipmentVariation', 'technique', 'embedPlayback'];

export default function ExerciseVideoAdmin(){
  const [functional, setFunctional] = useState(false);
  const [activeName,setActiveName]=useState('');
  const [priority,setPriority]=useState('all');
  const [showAlternatives,setShowAlternatives]=useState(false);
  const [token,setToken]=useState(''),[data,setData]=useState<ReviewData|null>(null),[busy,setBusy]=useState(false),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState(''),[scope,setScope]=useState<'pilot'|'all'>('all'),[statusFilter,setStatusFilter]=useState('all'),[selected,setSelected]=useState<Record<string,string>>({}),[answers,setAnswers]=useState<Record<string,Record<string,boolean>>>({}),[rejectReason,setRejectReason]=useState<Record<string,string>>({}),[manualUrls,setManualUrls]=useState<Record<string,string>>({});
  const headers=()=>({'x-fitspark-review-token':token});
  async function load(){setBusy(true);setError('');try{const response=await api<ReviewData>('/api/admin/exercise-videos',{headers:headers()});setData(response)}catch(e){setError(e instanceof Error?e.message:'Could not open the protected review queue.')}finally{setBusy(false)}}
  const pilotRecords=useMemo(()=>data?.pilotNames.map(name=>({name,record:data.records.find(item=>item.exerciseName.toLowerCase()===name.toLowerCase())})).filter((item):item is {name:string;record:RecordItem}=>Boolean(item.record))||[],[data]);
  const allRecords=useMemo(()=>data?.exerciseNames.map(name=>({name,record:data.records.find(item=>item.exerciseName.toLowerCase()===name.toLowerCase())})).filter((item):item is {name:string;record:RecordItem}=>Boolean(item.record))||[],[data]);
  const pendingCandidates = (record: RecordItem) => (record.pendingCandidateIds||[]).flatMap(id=>record.candidateVideos.filter(item=>item.videoId===id));
  const reviewOptions = (record:RecordItem) => record.currentVideo && !record.candidateVideos.some(item=>item.videoId===record.currentVideo?.videoId) ? [record.currentVideo,...record.candidateVideos] : record.candidateVideos;
  const candidateOptions = (record:RecordItem,selectedId?:string) => {
    const pending = pendingCandidates(record);
    const current = record.currentVideo;
    const pool = statusFilter==="rejected" ? reviewOptions(record).filter(item=>record.candidateReviews?.[item.videoId]?.verificationStatus==="rejected") : statusFilter==="unavailable" ? reviewOptions(record).filter(item=>item.metadataUnavailable||item.playbackStatus==="unavailable") : pending;
    const picked = showAlternatives ? pool : pool.slice(0,3);
    const selectedCandidate = pool.find(item=>item.videoId===selectedId);
    return [...new Map([...(current&&statusFilter!=="rejected"?[current]:[]),...picked,...(selectedCandidate?[selectedCandidate]:[])].map(item=>[item.videoId,item])).values()];
  };
  const reviewChecks = (record:RecordItem,id:string) => ({...record.suggestedChecks?.[id],...record.candidateReviews?.[id]?.checks,...record.reviewDrafts?.[id]});
  const defaultCandidate = (record:RecordItem) => {
    if(statusFilter==="rejected")return reviewOptions(record).find(item=>record.candidateReviews?.[item.videoId]?.verificationStatus==="rejected");
    if(statusFilter==="unavailable")return reviewOptions(record).find(item=>item.metadataUnavailable||item.playbackStatus==="unavailable");
    if(statusFilter==="professional-review")return record.currentVideo;
    return pendingCandidates(record)[0] || record.currentVideo;
  };
  const answersFor = (record:RecordItem,name:string,id:string) =>
    (selected[name]===id ? answers[name] : undefined) ?? reviewChecks(record,id);
  const visibleRecords=(scope==='pilot'?pilotRecords:allRecords).filter(({name,record})=>{
    const status = record.currentVideo?.verificationStatus || 'missing';
    const statusMatch=statusFilter==='all'||(statusFilter==='pending-review'?pendingCandidates(record).length>0:
      ['archive-motion','saved-motion','search-queue'].includes(statusFilter)?record.recoveryQueue===statusFilter:

      ['professional-review','professional-replacement'].includes(statusFilter)?record.professionalQueue===statusFilter:
      statusFilter==='rejected'?Object.values(record.candidateReviews||{}).some(item=>item.verificationStatus==='rejected'):
      statusFilter==='unavailable'?record.candidateVideos.some(item=>item.metadataUnavailable||item.playbackStatus==='unavailable'):
      statusFilter===status);
    return statusMatch&&(priority==='all'||(priority==='plan'?planCount(record)>0:homeCount(record)>0))&&(!query||`${name} ${record.exerciseCategory||''} ${record.equipmentGroup||''} ${record.exercisePhases.join(' ')} ${record.verificationStatus}`.toLowerCase().includes(query.toLowerCase()));
  }).sort((a,b)=>priorityScore(b.record)-priorityScore(a.record)||a.name.localeCompare(b.name));
  const index = Math.max(0, visibleRecords.findIndex(item=>item.name===activeName));
  const active = visibleRecords[index];
  function selectCandidate(name: string, videoId: string, savedChecks: Record<string,boolean> = {}) {
    setSelected(current=>({...current,[name]:videoId}));
    setAnswers(current=>({...current,[name]:savedChecks}));
    setRejectReason(current=>({...current,[name]:''}));
  }

  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{
      if(!data||functional||busy||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.repeat||
        (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input,textarea,select,button'))))return;
      if(event.key==='j'||event.key==='k'){
        const next=visibleRecords[index+(event.key==='j'?1:-1)];
        if(next){event.preventDefault();setActiveName(next.name);}
      }
      if((event.key===']'||event.key==='[')&&active){
        const options=candidateOptions(active.record,selected[active.name]);
        const position=options.findIndex(item=>item.videoId===(selected[active.name]||defaultCandidate(active.record)?.videoId));
        const next=options[position+(event.key===']'?1:-1)];
        if(next){event.preventDefault();selectCandidate(active.name,next.videoId,reviewChecks(active.record,next.videoId));}
      }
    };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  });
  async function save(name:string,status:'approved'|'legacy'|'rejected'|'draft'){
    const record=data?.records.find(item=>item.exerciseName===name);
    const candidate=record && (candidateOptions(record,selected[name]).find(item=>item.videoId===selected[name]) || defaultCandidate(record));
    const videoId=candidate?.videoId || '';if(!videoId){setError(`Select a candidate for ${name} first.`);return}if(status==='rejected'&&!rejectReason[name]?.trim()){setError(`Add a short rejection reason for ${name}.`);return}
    setBusy(true);setError('');setNotice('');try{
      if(status!=='rejected' && status!=='draft' && candidate && (!record?.candidateVideos.some(item=>item.videoId===videoId) || !candidate.metadataRetrievedAt || (status==='legacy')!==Boolean(candidate.legacyRecovery)
        || Date.now()-Date.parse(candidate.metadataRetrievedAt)>30*86400000)) {
        await api('/api/admin/exercise-videos',{method:'POST',headers:headers(),
          body:JSON.stringify({exerciseName:name,videoUrl:candidate.watchUrl,legacyRecovery:status==='legacy'})});
      }
      await api('/api/admin/exercise-videos',{method:'PUT',headers:headers(),body:JSON.stringify({exerciseName:name,videoId,verificationStatus:status,contentReview:record&&answersFor(record,name,videoId),rejectionReason:rejectReason[name]})});if(status==='draft'){setNotice('Review checks saved.');await load();return}if(status!=='rejected'){
        window.dispatchEvent(new Event('fitspark:exercise-videos-updated'));
        if(typeof BroadcastChannel==='function'){
          const updates=new BroadcastChannel('fitspark:exercise-videos-updated');
          updates.postMessage(null);
          updates.close();
        }
      }
      const remaining = record && status==='rejected' ? pendingCandidates(record).find(item=>item.videoId!==videoId) : undefined;
      if(remaining&&record)selectCandidate(name,remaining.videoId,reviewChecks(record,remaining.videoId));
      else {
        const eligible = [...visibleRecords.slice(index+1),...visibleRecords.slice(0,index)]
          .find(item=>pendingCandidates(item.record).length);
        if(eligible){
          const next=pendingCandidates(eligible.record)[0];
          selectCandidate(eligible.name,next.videoId,reviewChecks(eligible.record,next.videoId));
          setActiveName(eligible.name);
        }
      }
      setNotice(status==='approved'?`${name} is approved and now shared across FitSpark.`:status==='legacy'?`${name} has a restored legacy demo.`:`Candidate rejected for ${name}. The current demo was kept.`);await load()}catch(e){setError(e instanceof Error?e.message:'Could not save this review.')}finally{setBusy(false)}}
  async function addManualUrl(name:string,urlOverride?:string,legacyRecovery=false){const videoUrl=urlOverride||manualUrls[name]?.trim();if(!videoUrl)return;setBusy(true);setError('');setNotice('');try{const result=await api<{updated:Array<{videoId:string}>}>('/api/admin/exercise-videos',{method:'POST',headers:headers(),body:JSON.stringify({exerciseName:name,videoUrl,legacyRecovery})});const videoId=result.updated[0]?.videoId;if(videoId){setSelected(current=>({...current,[name]:videoId}));setAnswers(current=>{const next={...current};delete next[name];return next})}setNotice(`Metadata checked for ${name}; the candidate is still pending manual content review.`);setManualUrls(current=>({...current,[name]:''}));await load()}catch(e){setError(e instanceof Error?e.message:'Could not validate that YouTube URL.')}finally{setBusy(false)}}
  async function searchNextBatch(){if(!data)return;const now=Date.now(),names=allRecords.filter(({record})=>record.searchQueued&&(!record.nextSearchAt||Date.parse(record.nextSearchAt)<=now)).sort((a,b)=>priorityScore(b.record)-priorityScore(a.record)).slice(0,12).map(item=>item.name);if(!names.length){setNotice('No exercises in the search queue are due. Recent searches are reused for seven days.');return}setRefreshing(true);setError('');setNotice('');try{const result=await api<{updated:Array<{exerciseName:string;candidateCount:number}>;quota?:{searchesUsedToday:number;dailySearchLimit:number}}>('/api/admin/exercise-videos',{method:'POST',headers:headers(),body:JSON.stringify({names})});const found=result.updated.filter(item=>item.candidateCount>0).length;setNotice(`Searched ${result.updated.length} exercises; ${found} now have candidate videos awaiting your review. Daily search budget: ${result.quota?.searchesUsedToday??'?'} / ${result.quota?.dailySearchLimit??80}.`);await load()}catch(e){setError(e instanceof Error?e.message:'YouTube research could not be completed.')}finally{setRefreshing(false)}}
  const pendingCount=allRecords.reduce((total,{record})=>total+pendingCandidates(record).length,0);
  const missingCount=allRecords.filter(({record})=>!record.currentVideo).length;
  const searchCount=allRecords.filter(({record})=>record.searchQueued).length;
  const queueCount = (queue:string) => allRecords.filter(({record})=>record.recoveryQueue===queue||record.professionalQueue===queue).length;
  const equivalences = data?.equivalenceReviews || [];
  return <><div className="page-intro"><Eyebrow>PROTECTED ADMIN WORKSPACE</Eyebrow><h2>Exercise video review</h2><p>Watch each candidate and use the checklist before approval. Approved demonstrations then become the shared video in Exercise Library, Training Plan, Workout at Home, and Workout Session.</p></div>
    {!data?<section className="exercise-admin-gate"><KeyRound size={24}/><h3>Admin access</h3><p>The review token is sent only to FitSpark’s server and held in page memory. It is not saved in your browser.</p><label>Review token<input type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&token)void load()}} placeholder="Paste FITSPARK_VIDEO_REVIEW_TOKEN"/></label><Button variant="lime" disabled={!token||busy} onClick={()=>void load()}>{busy?'Checking access…':'Open review queue'}</Button>{error&&<p className="form-error" role="alert">{error}</p>}</section>:<>
      <div className="exercise-admin-toolbar">
        <Button variant={functional ? 'lime' : 'outline'} onClick={() => setFunctional(true)}>Functional review</Button>
        <Button variant={functional ? 'outline' : 'lime'} onClick={() => setFunctional(false)}>Professional and archive review</Button>
      </div>
      {functional ? <FunctionalVideoReview token={token}/> : <>
      <section className="exercise-admin-summary"><div><span>CATALOG</span><b>{data.uniqueExercises}</b><small>unique movements</small></div><div><span>APPROVED</span><b>{data.approvedVideos}</b><small>{data.coveragePercent}% coverage</small></div><div><span>AWAITING REVIEW</span><b>{pendingCount}</b><small>Watch and approve suitable candidates</small></div><div><span>MISSING DEMO</span><b>{missingCount}</b><small>{searchCount} queued for search</small></div><div className="exercise-admin-summary-action"><Button variant="outline" disabled={busy||refreshing||searchCount===0||Boolean(data.quota&&data.quota.searchesUsedToday>=data.quota.dailySearchLimit)} onClick={()=>void searchNextBatch()}><RefreshCw size={15}/>{refreshing?'Searching…':'Search next 12 missing'}</Button><small>{data.quota? `${Math.max(0,data.quota.dailySearchLimit-data.quota.searchesUsedToday)} searches remaining · ${data.quota.searchesUsedToday}/${data.quota.dailySearchLimit} used`:'Up to 12 searches per batch'} · resets midnight Pacific</small></div></section>
      <details><summary>Equivalent exercise mappings · {equivalences.length} reviewed · {equivalences.filter(pair=>pair.status==="shared").length} shared</summary><ul>{equivalences.map(pair=><li key={pair.nameA+pair.nameB}><b>{pair.nameA} / {pair.nameB}</b> · {pair.status} · {pair.reason}</li>)}</ul></details>
      <div className="exercise-admin-toolbar"><label className="search-field"><Video size={17}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder={scope==='pilot'?'Filter the 15-exercise pilot':'Search the exercise catalogue'}/></label><select value={scope} onChange={event=>setScope(event.target.value as 'pilot'|'all')}><option value="all">Entire catalog · {data.uniqueExercises}</option><option value="pilot">Pilot review · 15</option></select><select value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="approved">Approved</option><option value="legacy">Legacy</option><option value="pending-review">Pending review</option><option value="rejected">Rejected</option><option value="missing">Missing</option><option value="archive-motion">Missing · archive motion review ({queueCount("archive-motion")})</option><option value="saved-motion">Missing · saved candidate review ({queueCount("saved-motion")})</option><option value="search-queue">Missing · new search queued ({searchCount})</option><option value="professional-review">Legacy · professional review ({queueCount("professional-review")})</option><option value="professional-replacement">Legacy · professional replacement ({queueCount("professional-replacement")})</option><option value="unavailable">Unavailable</option></select><select aria-label="Workout priority" value={priority} onChange={event=>setPriority(event.target.value)}><option value="all">All workout sources</option><option value="plan">Training Plan priority</option><option value="home">Home Workout priority</option></select><span>{data.approvedVideos} / {data.uniqueExercises} approved · {visibleRecords.length} shown</span></div>
      {error&&<p className="form-error exercise-admin-alert" role="alert">{error}</p>}{notice&&<p className="exercise-admin-notice" role="status">{notice}</p>}
      <div className="exercise-admin-toolbar" aria-label="Review progress">
        <Button variant="outline" disabled={index===0||busy} onClick={()=>setActiveName(visibleRecords[index-1].name)}>Previous</Button>
        <span>{active?`${index+1} of ${visibleRecords.length}`:'No exercises match'} · {allRecords.reduce((count,{record})=>count+Object.keys(record.candidateReviews||{}).length,0)} saved decisions</span>
        <Button variant="outline" disabled={index+1>=visibleRecords.length||busy} onClick={()=>setActiveName(visibleRecords[index+1].name)}>Next</Button>
      </div>
      <p className="tiny-note">Keyboard: J and K move between exercises. [ and ] move between candidates.</p>
      <div className="exercise-admin-list">{(active?[active]:[]).map(({name,record})=>{const candidate=candidateOptions(record,selected[name]).find(item=>item.videoId===selected[name])||defaultCandidate(record),response=record.exercisePhases.join(' · ')||'exercise',max=record.phaseDurationMaxSeconds||60; const renderReviewCheck=([key,label]:[string,string])=>candidate?<label key={key}><span>{label}{record.suggestedChecks?.[candidate.videoId]?.[key]!==undefined&&<small> · Evidence available</small>}</span><select value={String(answersFor(record,name,candidate.videoId)?.[key]??"pending")} onChange={event=>{const value=event.target.value;const previous=answersFor(record,name,candidate.videoId);setSelected(current=>({...current,[name]:candidate.videoId}));setAnswers(current=>{const next={...previous};if(value==="pending")delete next[key];else next[key]=value==="true";return {...current,[name]:next}})}}><option value="pending">Pending</option><option value="true">Pass</option><option value="false">Fail</option></select></label>:null;return <article className="exercise-admin-card" key={name}>
        <header><div><span className="exercise-admin-phase">{response.toUpperCase()} {record.exerciseCategory?`· ${record.exerciseCategory.toUpperCase()}`:''}</span><h3>{name}</h3><small>{record.equipmentGroup||'Equipment not specified in catalog'}</small></div><span className={`exercise-admin-status status-${record.verificationStatus}`}>{(record.currentVideo?.verificationStatus||'missing').replaceAll('-',' ')}</span></header>
        {record.canonicalName&&record.canonicalName!==name&&<p>Canonical exercise · {record.canonicalName}</p>}
        {record.primaryVideo&&record.primaryVideo.videoId!==record.currentVideo?.videoId&&<p>Primary demonstration shown to users · {record.primaryVideo.title}</p>}
        {record.searchQuery&&<p>Queued search · {record.searchQuery}</p>}
        {record.currentVideo&&<details><summary>Current demo · {record.currentVideo.title}</summary>
          <iframe key={record.currentVideo.videoId} loading="lazy" src={record.currentVideo.embedUrl} title={`${name} current demonstration`} referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>
          <ExerciseVideoAttribution channel={record.currentVideo.channel}/>
        </details>}
        {candidate?<><h4>{candidate.title||'Archived video'} · {record.candidateReviews?.[candidate.videoId]?.verificationStatus||'Awaiting review'}</h4><div className="exercise-admin-meta"><span><b>Channel</b>{candidate.channel||'Refresh metadata for channel'}<small>{candidate.channelId||'Channel ID not captured in previous lookup'}</small></span><span><b>Duration</b>{candidate.durationSeconds??'Unknown'} sec · professional range 30–{max} sec</span><span><b>Quality</b>{candidate.definition||'not captured in previous lookup'}</span><span><b>Embed metadata</b>{candidate.metadataUnavailable?'Unavailable in the latest metadata check':candidate.embeddingAvailable?'allowed by YouTube metadata':'not confirmed'}<small>{candidate.playbackStatus&&candidate.playbackStatus!=='not-tested'?`Chrome check · ${candidate.playbackStatus.replaceAll('-',' ')}`:'Browser playback pending'}</small><small>{candidate.metadataRetrievedAt?`checked ${new Date(candidate.metadataRetrievedAt).toLocaleString()}`:'older lookup · refresh before approval'}</small></span></div>
          <div className="exercise-admin-player"><iframe key={candidate.videoId} loading="lazy" src={candidate.embedUrl} title={`${name} candidate video preview`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/></div>
          <div className="exercise-admin-candidate-tools"><label>Candidate<select aria-label="Candidate" value={candidate.videoId} onChange={event=>{selectCandidate(name,event.target.value,reviewChecks(record,event.target.value))}}>{candidateOptions(record,selected[name]).map((item,index)=><option value={item.videoId} key={item.videoId}>Option {index+1} · {item.channel} · {item.durationSeconds??'?'}s</option>)}</select></label>{pendingCandidates(record).length>3&&statusFilter!=="rejected"&&<Button variant="outline" onClick={()=>setShowAlternatives(value=>!value)}>{showAlternatives?"Show strongest candidates":"Show other pending candidates"}</Button>}<ExerciseVideoAttribution channel={candidate.channel}/><a href={candidate.watchUrl} target="_blank" rel="noreferrer">Open YouTube <ExternalLink size={14}/></a><Button variant="outline" disabled={busy} onClick={()=>void addManualUrl(name,candidate.watchUrl,candidate.legacyRecovery)}>Refresh selected metadata</Button></div>
          <div className="exercise-admin-checklist"><h4><ShieldCheck size={17}/> Verification checklist</h4>
            {checks.filter(([key])=>record.suggestedChecks?.[candidate.videoId]?.[key]===undefined).map(renderReviewCheck)}
            {checks.some(([key])=>record.suggestedChecks?.[candidate.videoId]?.[key]!==undefined)&&
              <details><summary>Measured or reused checks · {checks.filter(([key])=>record.suggestedChecks?.[candidate.videoId]?.[key]!==undefined).length}</summary>
              {checks.filter(([key])=>record.suggestedChecks?.[candidate.videoId]?.[key]!==undefined).map(renderReviewCheck)}</details>}
          </div>
          <div className="exercise-admin-manual-url"><label>Or enter a standard YouTube URL<input value={manualUrls[name]||''} onChange={event=>setManualUrls(current=>({...current,[name]:event.target.value}))} placeholder="https://www.youtube.com/watch?v=…"/></label><Button variant="outline" disabled={busy||!manualUrls[name]?.trim()} onClick={()=>void addManualUrl(name)}>Check video metadata</Button>{!record.currentVideo&&<Button variant="outline" disabled={busy||!manualUrls[name]?.trim()} onClick={()=>void addManualUrl(name,undefined,true)}>Check archived video</Button>}</div>
          {record.candidateReviews?.[candidate.videoId]?.rejectionReason&&<p>Rejected: {record.candidateReviews[candidate.videoId].rejectionReason}</p>}
          <div className="exercise-admin-actions"><Button variant="outline" disabled={busy} onClick={()=>void save(name,"draft")}>Save review checks</Button>{!record.currentVideo&&<Button variant="outline" disabled={busy||legacyChecks.some(check=>!answersFor(record,name,candidate.videoId)?.[check])} onClick={()=>void save(name,'legacy')}>Restore legacy demo</Button>}<Button variant="lime" disabled={busy||checks.some(([key])=>answersFor(record,name,candidate.videoId)?.[key]!==true)} onClick={()=>void save(name,'approved')}><BadgeCheck size={16}/>Approve video</Button><label>Reason if unsuitable<input value={rejectReason[name]||''} onChange={event=>setRejectReason(current=>({...current,[name]:event.target.value}))} placeholder="e.g. no spoken instructions"/></label><Button variant="outline" disabled={busy||!rejectReason[name]?.trim()} onClick={()=>void save(name,'rejected')}>Reject</Button></div></>
        :<div className="exercise-admin-empty"><p>{record.verificationStatus==='missing'?'No candidate is stored for this exercise yet.':record.rejectionReason?`Rejected: ${record.rejectionReason}`:'No suitable demonstration is currently assigned.'}</p><label className="exercise-admin-manual-url-label">Enter a standard YouTube URL<input value={manualUrls[name]||''} onChange={event=>setManualUrls(current=>({...current,[name]:event.target.value}))} placeholder="https://www.youtube.com/watch?v=…"/></label><Button variant="outline" disabled={busy||!manualUrls[name]?.trim()} onClick={()=>void addManualUrl(name)}>Check video metadata</Button>{!record.currentVideo&&<Button variant="outline" disabled={busy||!manualUrls[name]?.trim()} onClick={()=>void addManualUrl(name,undefined,true)}>Check archived video</Button>}</div>}
      </article>})}</div>
      <p className="tiny-note">A title, thumbnail, channel name, duration, or embeddable flag alone never counts as content verification. Personally review the visuals, audio, language, technique, and FitSpark playback before approving.</p>
      </>}
    </>}
  </>;
}

