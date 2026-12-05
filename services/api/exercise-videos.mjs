const STOP_WORDS = new Set(['a','an','the','and','or','of','to','for','with','how','do','your','exercise','demo','demonstration','tutorial','proper','form','workout','fitness','guide','beginner','beginners','male','female','view','correctly','technique']);
const VARIATION_WORDS = new Set(['incline','decline','flat','seated','standing','lying','hammer','romanian','bulgarian','neutral','wide','close','single','double','one','arm','leg','machine','cable','barbell','dumbbell','kettlebell','band','bench','overhead','reverse','front','rear','sumo','conventional','standard','narrow','grip','assisted','weighted','bodyweight']);
const tokens=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]+/g)?.filter(x=>x.length>1&&!STOP_WORDS.has(x)).map(x=>x.endsWith('s')&&x.length>4?x.slice(0,-1):x)||[];

export function hasFunctionalVideoReview(video, record) {
  const checks = record?.candidateReviews?.[video?.videoId]?.checks;
  return Boolean(video?.playbackVerifiedAt && ['exactExerciseMatch', 'equipmentVariation', 'technique', 'embedPlayback']
    .every(check => checks?.[check] === true));
}

export function youtubeDurationSeconds(duration){
  const match=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(duration||''));
  return match?.slice(1).some(Boolean)?Number(match[1]||0)*3600+Number(match[2]||0)*60+Number(match[3]||0):null;
}

const normalizePhase=value=>/warm/i.test(String(value||''))?'warm-up':/stretch|cool/i.test(String(value||''))?'stretch':/workout|exercise/i.test(String(value||''))?'workout':'';
const preferredInstructorSource=(channel,channelId,allowedChannelIds=new Set())=>allowedChannelIds.has(String(channelId||''))||/(scott\s*herman|muscle\s*(?:&|and)\s*strength|renaissance\s*periodization|jeff\s*nippard|athlean\s*x|jeremy\s*ethier|physiotutors|e3\s*rehab|squat\s*university|ace\s*fitness|nasm)/i.test(String(channel||''));
const titleInstructionalCue=title=>/(how to|proper form|exercise demo|exercise tutorial|technique|form guide|correctly perform)/i.test(String(title||''));
export function exerciseVideoCandidatePriority(channel,title){return (preferredInstructorSource(channel)?2:0)+(titleInstructionalCue(title)?1:0)}
export function exerciseVideoDurationRange(phases=[]){
  const normalized=[...new Set((Array.isArray(phases)?phases:[phases]).map(normalizePhase).filter(Boolean))];
  return {minSeconds:30,maxSeconds:normalized.includes('warm-up')?45:normalized.includes('stretch')?60:90,phases:normalized};
}

export function exerciseVideoMatchScore(exercise,title,description=''){
  const wanted=[...new Set(tokens(typeof exercise==='string'?exercise:exercise?.name))];
  if(!wanted.length)return 0;
  const titleTokens=new Set(tokens(title)),allTokens=new Set([...titleTokens,...tokens(description)]);
  const qualifiers=wanted.filter(token=>VARIATION_WORDS.has(token));
  if(qualifiers.some(token=>!allTokens.has(token)))return 0;
  const hits=wanted.filter(token=>allTokens.has(token)).length,coverage=hits/wanted.length;
  if(coverage<0.75)return coverage;
  const titleCoverage=wanted.filter(token=>titleTokens.has(token)).length/wanted.length;
  return Math.min(1,coverage*.75+titleCoverage*.25);
}

const candidateIsEligible=(item,exercise)=>{
  const restriction=item?.contentDetails?.regionRestriction||{},allowed=restriction.allowed||[],blocked=restriction.blocked||[],length=youtubeDurationSeconds(item?.contentDetails?.duration);
  const language=String(item?.snippet?.defaultAudioLanguage||item?.snippet?.defaultLanguage||'').toLowerCase();
  return Boolean(item?.status?.embeddable&&['public','unlisted'].includes(item.status?.privacyStatus)&&length>=30&&length<=(exercise.durationMaxSeconds||60)&&item?.contentDetails?.definition==='hd'&&discoveryMatch(exercise,item.snippet?.title)>=.75&&!/(?:#shorts?\b|\bshorts?\b|\breels?\b|\bmontage\b|\bcompilation\b|\bfull\s+workout\b|\bworkout\s+music\b|\bmotivation(?:al)?\b|\breaction\b)/i.test(item.snippet?.title||'')&&!/(?:\bshorts?\b|\breels?\b|tiktok)/i.test(item.snippet?.channelTitle||'')&&(!language||language==='en'||language.startsWith('en-'))&&!blocked.includes('IN')&&(!allowed.length||allowed.includes('IN')));
};

export function redactVideoDescriptionContacts(description) {
  const email = /(?:mailto:)?[\w.!#$%&'*+/=?^`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
  const phone = /(?<![\w/])(?:(?:\+?1[. \t-]?)?(?:\(\d{3}\)[. \t-]*|\d{3}[. \t-])\d{3}[. \t-]\d{4}|\+\d{1,3}(?:[. \t-]?\(?\d{2,4}\)?){2,4}|\d{10})(?![\w/-])/g;
  return String(description ?? '').replace(email, '[email redacted]').replace(phone, (match, offset, text) => {
    const prefix = text.slice(0, offset).match(/\S*$/)?.[0] || '';
    const digits = match.replace(/\D/g, '').length;
    return digits < 8 || digits > 15 || /^https?:\/\//i.test(prefix) ? match : '[phone redacted]';
  });
}

function toCandidate(item,matchScore,exercise,trustedChannelIds=new Set()){
  const snippet=item.snippet||{},seconds=youtubeDurationSeconds(item.contentDetails?.duration);
  return {provider:'youtube',videoId:item.id,title:snippet.title||'',description:redactVideoDescriptionContacts(snippet.description),channel:snippet.channelTitle||'',channelId:snippet.channelId||null,publishedAt:snippet.publishedAt||null,duration:item.contentDetails?.duration||null,durationSeconds:seconds,definition:item.contentDetails?.definition||null,language:snippet.defaultAudioLanguage||snippet.defaultLanguage||null,captionsAvailable:item.contentDetails?.caption==='true',embeddingAvailable:item.status?.embeddable===true,privacyStatus:item.status?.privacyStatus||null,regionRestricted:Boolean((item.contentDetails?.regionRestriction?.blocked||[]).includes('IN')),thumbnail:snippet.thumbnails?.maxres?.url||snippet.thumbnails?.high?.url||snippet.thumbnails?.medium?.url||null,watchUrl:`https://www.youtube.com/watch?v=${encodeURIComponent(item.id)}`,embedUrl:`https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.id)}?rel=0&cc_load_policy=1`,metadataMatchScore:matchScore,metadataRetrievedAt:new Date().toISOString(),sourcePriority:preferredInstructorSource(snippet.channelTitle,snippet.channelId,trustedChannelIds)?'suggested-fitness-education-source':'standard-source',instructionalTitleCue:titleInstructionalCue(snippet.title),contentReviewStatus:'pending-manual-review',narrationVerificationStatus:'pending',backgroundMusicVerificationStatus:'pending',techniqueReviewStatus:'pending',instructionalQualityScore:null,exercisePhases:exerciseVideoDurationRange(exercise.phases).phases,durationMinSeconds:30,durationMaxSeconds:exercise.durationMaxSeconds||60};
}

const searchAliases = new Map([
  ['marching in place', ['standing march', 'march in place']],
  ['standing forward fold', ['standing forward bend', 'Uttanasana']],
  ["world's greatest stretch", ['lunge with thoracic rotation']],
  ['cross-body shoulder stretch', ['cross-arm shoulder stretch']],
  ['bodyweight squat', ['air squat']], ['bodyweight squats', ['air squat']],
  ['side-lying leg raises', ['side-lying hip abduction']],
  ['reverse leg curl', ['Nordic hamstring curl']],
  ['wall tibialis raises', ['wall-supported tibialis raise']],
  ['wrist extensor stretch', ['forearm extensor stretch']],
  ['commando plank', ['up down plank', 'plank up down']],
  ['seated cable row', ['seated cable rowing']],
  ['single-arm cable row', ['one-arm cable row', 'single arm cable row']],
  ['prone y-t-w raises', ['prone y t w raises']]
]);

export function discoveryMatch(exercise, title, description='') {
  const names = [exercise.name, ...(searchAliases.get(exercise.name.toLowerCase()) || [])];
  return Math.max(...names.map(name=>exerciseVideoMatchScore(name,title,description)));
}

export function exerciseVideoSearchQuery(exercise) {
  const name = exercise.name.replace(/["|]/g, ' ').trim();
  const equipment = [...new Set(exercise.equipmentGroup?.match(/\b(?:barbell|dumbbells?|bench|cable|machine|resistance band|kettlebell|bodyweight)\b/gi) || [])].join(' ');
  const phase = exercise.phases?.includes('warm-up') ? 'warm-up' : exercise.phases?.includes('stretch') ? 'stretch' : '';
  const alternatives = searchAliases.get(name.toLowerCase()) || [];
  if(exercise.searchStrategy==='instructional'){
    return [name,...alternatives].map(term => `"${term}" ${equipment} proper form -shorts`.replace(/ +/g,' ')).join('|');
  }
  const qualifiers = [equipment, phase, 'exercise demonstration', '-shorts'].filter(Boolean).join(' ');
  return [name, ...alternatives].map(term => `"${term}" ${qualifiers}`).join('|');
}

export function createYouTubeVideoFinder({apiKey='',fetchImpl=fetch,baseUrl='https://www.googleapis.com/youtube/v3',ttlMs=24*60*60*1000,now=Date.now,candidateLimit=5,trustedChannelIds=[],beforeSearch=()=>{}}={}){
  const trustedIds=new Set(trustedChannelIds.map(value=>String(value).trim()).filter(Boolean));
  const cache=new Map(),inFlight=new Map(),metadata=new Map();
  let uploadsCache;
  async function fetchJson(path,params){
    const url=new URL(`${baseUrl}/${path}`);for(const [key,value]of Object.entries({...params,key:apiKey}))url.searchParams.set(key,String(value));
    const response=await fetchImpl(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)}),data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error?.message||`YouTube returned ${response.status}.`);return data;
  }
  async function detailsFor(ids) {
    const missing = ids.filter(id=>!(metadata.get(id)?.expiresAt > now()));
    for(let offset=0;offset<missing.length;offset+=50){
      const batch=missing.slice(offset,offset+50);
      const result=await fetchJson('videos',{part:'snippet,status,contentDetails',id:batch.join(',')});
      const found=new Map((result.items||[]).map(item=>[item.id,item]));
      for(const id of batch)metadata.set(id,{item:found.get(id),expiresAt:now()+ttlMs});
    }
    const items=ids.map(id=>metadata.get(id)?.item).filter(Boolean);
    while(metadata.size>1500)metadata.delete(metadata.keys().next().value);
    return items;
  }
  async function preferredUploads() {
    const ids=[...trustedIds].filter(id=>/^UC[\w-]{22}$/.test(id)).slice(0,8);
    if(!ids.length)return [];
    if(uploadsCache?.expiresAt>now())return uploadsCache.promise;
    const promise=(async()=>{
      const channels=await fetchJson('channels',{part:'contentDetails',id:ids.join(',')});
      const lists=(channels.items||[]).map(item=>item.contentDetails?.relatedPlaylists?.uploads).filter(Boolean);
      const pages=[];
      for(const playlistId of new Set(lists))pages.push(await fetchJson('playlistItems',{part:'snippet,contentDetails',playlistId,maxResults:50}));
      return pages.flatMap(page=>page.items||[]);
    })();
    uploadsCache={promise,expiresAt:now()+ttlMs};
    return promise;
  }
  function rankedCandidates(items,exercise) {
    const rejected = new Set(exercise.excludedVideoIds);
    return items.filter(item=>!rejected.has(item.id)&&candidateIsEligible(item,exercise)).map(item=>({
      item,score:discoveryMatch(exercise,item.snippet?.title,item.snippet?.description),
      preferred:preferredInstructorSource(item.snippet?.channelTitle,item.snippet?.channelId,trustedIds),
      instructional:titleInstructionalCue(item.snippet?.title)
    })).sort((a,b)=>b.score-a.score||Number(b.preferred)-Number(a.preferred)||Number(b.instructional)-Number(a.instructional))
      .slice(0,candidateLimit).map(entry=>toCandidate(entry.item,entry.score,exercise,trustedIds));
  }
  async function find(exercises,{forceRefresh=false}={}){
    const items=exercises.map(item=>typeof item==='string'?{name:item}:item).filter(item=>item?.name&&String(item.name).trim()).map(item=>({...item,name:String(item.name).trim()}));
    const byName=new Map();for(const item of items){const key=item.name.toLowerCase(),existing=byName.get(key);if(existing){existing.phases=[...new Set([...(existing.phases||[]),...(item.phases||[]),...(item.phase?[item.phase]:[])])];existing.durationMaxSeconds=Math.min(existing.durationMaxSeconds||60,item.durationMaxSeconds||60)}else byName.set(key,{...item,phases:[...new Set([...(item.phases||[]),...(item.phase?[item.phase]:[])])]})}const unique=[...byName.values()];
    if(!apiKey)return {configured:false,videos:Object.fromEntries(unique.map(item=>[item.name,null])),candidates:Object.fromEntries(unique.map(item=>[item.name,[]]))};
    const keyFor=item=>JSON.stringify([exerciseVideoSearchQuery(item),item.durationMaxSeconds,item.phases,item.excludedVideoIds]);
    if(forceRefresh)for(const item of unique)cache.delete(keyFor(item));
    const missing=unique.filter(item=>{const entry=cache.get(keyFor(item));return !entry||entry.expiresAt<=now()});
    for(const exercise of missing){
      const key=keyFor(exercise);let work=inFlight.get(key);
      if(!work){
        work=(async()=>{
          const query = exerciseVideoSearchQuery(exercise);
          const uploads=await preferredUploads().catch(()=>[]);
          const preferredIds=[...new Set(uploads.filter(item=>discoveryMatch(exercise,item.snippet?.title)>=.75)
            .map(item=>item.contentDetails?.videoId).filter(id=>/^[\w-]{11}$/.test(id||'')))].slice(0,25);
          const preferred=rankedCandidates(await detailsFor(preferredIds),exercise);
          if(preferred.length)return preferred;
          await beforeSearch();
          const search=await fetchJson('search',{part:'snippet',q:query,type:'video',videoEmbeddable:'true',videoSyndicated:'true',videoDefinition:'high',videoDuration:'short',safeSearch:'strict',maxResults:50,relevanceLanguage:'en',regionCode:'IN'});
          const ids=[...new Set((search.items||[]).map(item=>item.id?.videoId).filter(id=>/^[\w-]{11}$/.test(id||'')))];
          return rankedCandidates(await detailsFor(ids),exercise);
        })();inFlight.set(key,work);
      }
      try{const found=await work;cache.set(key,{value:found,expiresAt:now()+(found.length?ttlMs:Math.min(ttlMs,10*60*1000))})}
      finally{inFlight.delete(key)}
    }
    const candidates=Object.fromEntries(unique.map(item=>[item.name,cache.get(keyFor(item))?.value||[]]));
    return {configured:true,candidates,videos:Object.fromEntries(unique.map(item=>[item.name,candidates[item.name][0]||null]))};
  }
  function evaluateLookup(item, exercise, legacyRecovery) {
    if(!item)return {configured:true,candidate:null,unavailable:true};
    const score=discoveryMatch(exercise,item.snippet?.title,item.snippet?.description);
    const region=item.contentDetails?.regionRestriction;
    const eligible=legacyRecovery
      ? item.status?.privacyStatus==='public' && item.status.embeddable===true
        && !region?.blocked?.includes('IN') && (!region?.allowed || region.allowed.includes('IN'))
      : candidateIsEligible(item,exercise);
    if(!eligible)return {configured:true,candidate:null,unavailable:false};
    return {configured:true,candidate:{...toCandidate(item,score,exercise,trustedIds),legacyRecovery}};
  }

  async function lookupBatch(references, { legacyRecovery = false } = {}) {
    if (!apiKey) return null;
    const ids = [...new Set(references.map(({videoId}) => videoId))];
    if (!ids.length || ids.length > 50 || ids.some(id => !/^[\w-]{11}$/.test(id || ''))) {
      throw new Error('Provide 1–50 valid YouTube video IDs.');
    }
    const details = await fetchJson('videos', {part:'snippet,status,contentDetails',id:ids.join(',')});
    const items = new Map((details.items || []).map(item => [item.id, item]));
    return references.map(({videoId, exercise}) => evaluateLookup(items.get(videoId), exercise, legacyRecovery));
  }

  async function lookup(videoId, exercise, options) {
    const results = await lookupBatch([{videoId, exercise}], options);
    return results?.[0] || {configured:false,candidate:null};
  }

  return {find,lookup,lookupBatch,cache};
}
