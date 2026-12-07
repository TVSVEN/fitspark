
const headers = {accept:'application/json','user-agent':'FitSpark gym discovery (https://fitspark-u3nt.onrender.com/)'};
const unavailable = (message, status, kind) => Object.assign(new Error(message), {status,kind});
const badResponse = kind => unavailable('Gym listings are temporarily unavailable. Please try again.',502,kind);
const timedOut = () => unavailable('Gym listings are taking longer than expected. Please try again.',504,'timeout');
const throttled = () => unavailable('Gym listings are busy. Please wait a moment before trying again.',429,'rate-limit');

export function createOverpassReader({primary,fallback,fetchImpl,clock,sleep,diagnose}){
  const cache=new Map(), inFlight=new Map(), cooldown=new Map();
  let active=0, ratePauseUntil=0;
  async function request(endpoint,query,method,signal){
    const url=new URL(endpoint);
    const params=new URLSearchParams({data:query});
    if(method==='GET')url.search=params;
    const timeout=AbortSignal.timeout(method==='GET'?13_000:8_000);
    const started=clock();
    let response;
    try{
      response=await fetchImpl(url,{headers,signal:AbortSignal.any([signal,timeout]),...(method==='POST'?{method,body:params}:{})});
      if(response.status===429){
        const value=response.headers.get('retry-after');
        const seconds=Number(value), until=value!==null&&Number.isFinite(seconds)?clock()+seconds*1000:Date.parse(value||'');
        ratePauseUntil=Math.max(clock()+30_000,Number.isFinite(until)?until:0);
        throw throttled();
      }
      if(response.status===504)throw timedOut();
      if(!response.ok)throw badResponse('http');
      if(!/^application\/(?:json|[^;]+\+json)(?:;|$)/i.test(response.headers.get('content-type')||''))throw badResponse('content-type');
      let data;
      try{data=await response.json()}catch(error){
        if(timeout.aborted||signal.aborted)throw timedOut();
        throw badResponse('malformed-json');
      }
      if(data?.remark||data?.error)throw badResponse('incomplete');
      if(!Array.isArray(data?.elements))throw badResponse('structure');
      return {elements:data.elements,at:clock(),source:new URL(endpoint).hostname,cacheStatus:'live'};
    }catch(error){
      const failure=error.kind?error:timeout.aborted||signal.aborted?timedOut():badResponse('network');
      diagnose?.({provider:new URL(endpoint).hostname,method,httpStatus:response?.status,contentType:response?.headers.get('content-type'),reason:failure.kind,elapsedMs:clock()-started});
      throw failure;
    }
  }
  async function load(query){
    if(clock()<ratePauseUntil)throw throttled();
    if(active>=2)throw unavailable('Gym listings are busy. Please try again.',503,'busy');
    active++;
    const deadline=AbortSignal.timeout(23_000);
    let last=badResponse('cooldown');
    try{
      const endpoints=[primary,...(fallback&&fallback!==primary?[fallback]:[])];
      for(const [index,endpoint] of endpoints.entries()){
        if(deadline.aborted||clock()<ratePauseUntil)break;
        if((cooldown.get(endpoint)||0)>clock())continue;
        try{
          if(index)await sleep(200*2**index+Math.floor(Math.random()*120));
          return await request(endpoint,query,index?'POST':'GET',deadline);
        }catch(error){
          if(error.status===429)throw error;
          last=error;
          // The primary has historically returned HTML from its GET route.
          if(endpoint===primary&&!fallback&&['content-type','malformed-json','structure'].includes(error.kind)&&!deadline.aborted){
            try{return await request(endpoint,query,'POST',deadline)}
            catch(retryError){if(retryError.status===429)throw retryError;last=retryError}
          }
          cooldown.set(endpoint,clock()+(error.kind==='http'?60_000:error.kind==='timeout'?8_000:25_000));
        }
      }
      throw last;
    }finally{active--}
  }
  return async function read(query,{cacheable=false,signal}={}){
    signal?.throwIfAborted();
    const key=cacheable?query.toLowerCase():null;
    const item=key===null?null:cache.get(key);
    if(item&&clock()-item.at<(item.elements.length?300_000:30_000))return {...item,cacheStatus:'recent'};
    let operation=key===null?null:inFlight.get(key);
    if(!operation){
      operation=load(query).then(result=>{
        if(key!==null){
          cache.delete(key);
          cache.set(key,result);
          if(cache.size>100)cache.delete(cache.keys().next().value);
        }
        return result;
      }).finally(()=>{if(key!==null)inFlight.delete(key)});
      if(key!==null)inFlight.set(key,operation);
    }
    try{
      const result=await operation;
      signal?.throwIfAborted();
      return result;
    }catch(error){
      signal?.throwIfAborted();
      if(item?.elements.length&&clock()-item.at<24*60*60_000)return {...item,cacheStatus:'stale'};
      throw error;
    }
  };
}

