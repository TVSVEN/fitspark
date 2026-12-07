
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOverpassReader} from './overpass-reader.mjs';
import {createGymPlaceSearch} from './gym-places.mjs';

const primary='https://primary.test/interpreter';
const secondary='https://secondary.test/interpreter';
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
const gym=(id,lat=12.9716,name='Example Gym',postcode)=>({
  type:'node',id,lat,lon:77.5946,tags:{name,leisure:'fitness_centre','addr:postcode':postcode}
});
const args={primary,fallback:secondary,clock:()=>0,sleep:async()=>{}};

for(const [issue,response] of [
  ['HTML with HTTP 200',()=>new Response('<html>Gateway</html>',{headers:{'content-type':'text/html'}})],
  ['malformed JSON',()=>new Response('{"elements":[',{headers:{'content-type':'application/json'}})],
  ['partial response with runtime remark',()=>json({elements:[gym(1)],remark:'runtime error: query timed out'})],
  ['missing elements',()=>json({server:'Overpass'})],
  ['service unavailable',()=>json({},503)],
  ['gateway timeout',()=>json({},504)],
]){
  test('Overpass rejects '+issue+' and fails over once',async()=>{
    const calls=[];
    const read=createOverpassReader({...args,fetchImpl:async(url,options)=>{
      calls.push([url.hostname,options.method||'GET']);
      return url.hostname==='primary.test'?response():json({elements:[gym(2)]});
    }});
    const result=await read('query',{cacheable:true});
    assert.deepEqual(calls,[['primary.test','GET'],['secondary.test','POST']]);
    assert.equal(result.source,'secondary.test');
    assert.deepEqual(result.elements.map(row=>row.id),[2]);
  });
}
test('Retry-After blocks new provider calls while serving stale positive cache',async()=>{
  let now=0,calls=0;
  const read=createOverpassReader({...args,clock:()=>now,fetchImpl:async()=>{
    if(++calls===1)return json({elements:[gym(1)]});
    return json({},429,{'retry-after':'120'});
  }});
  await read('GYM',{cacheable:true});
  now=301_000;
  assert.equal((await read('gym',{cacheable:true})).cacheStatus,'stale');
  now+=90_000;
  await assert.rejects(()=>read('different'),{status:429});
  assert.equal(calls,2);
});
test('Equivalent simultaneous searches share one fetch and empties expire quickly',async()=>{
  let now=0,calls=0;
  const read=createOverpassReader({...args,clock:()=>now,fetchImpl:async()=>{
    calls++;
    return json({elements:[]});
  }});
  const results=await Promise.all([read('GYM',{cacheable:true}),read('gym',{cacheable:true})]);
  assert.equal(calls,1);
  assert.deepEqual(results[0].elements,[]);
  now+=31_000;
  assert.equal((await read('gym',{cacheable:true})).cacheStatus,'live');
  assert.equal(calls,2);
});
test('Saved listings preserve search scope, skip malformed rows and label limited coverage',async()=>{
  const elements=[null,gym(1,12.9716,'Cult.fit', '560037'),gym(2,12.9717,'Cult.fit', '560037'),
    gym(3,12.975,'Another gym','560066'),gym(4,125,'Cult.fit','560037')];
  const search=createGymPlaceSearch({overpassUrl:primary,overpassFallback:secondary,
    osmSnapshot:{endpoint:primary,retrievedAt:'2026-12-07T12:00:00Z',elements},
    osmLocalities:[{name:'Kundalahalli',aliases:['Kundalahali'],latitude:12.97,longitude:77.59}],
    sleep:async()=>{},fetchImpl:async()=>json({remark:'runtime error',elements:[]})});
  const named=await search.search({gymName:'cult.fit'});
  assert.deepEqual(named.places.map(place=>place.placeId),['node/1']);
  assert.equal(named.cacheStatus,'snapshot');
  assert.equal(named.coverageLimited,true);
  assert.deepEqual((await search.search({query:'560037'})).places.map(place=>[place.placeId,place.areaMatch]),[['node/1','address']]);
  assert.deepEqual((await search.suggestLocalities('5600')).map(place=>place.name),['560037','560066']);
  assert.equal((await search.suggestLocalities('Kund'))[0].name,'Kundalahalli');
  assert.equal((await search.search({query:'Kundalahali'})).searchCenter.label,'Kundalahalli');
  const absent=await search.search({gymName:'absent'});
  assert.equal(absent.places.length,0);
  assert.equal(absent.coverageLimited,true);
});


test('Production city-wide name and PIN searches share one bounded request while retaining scope',async()=>{
  let calls=0;
  const elements=[gym(1,12.97,'Gold’s Gym','560037'),gym(2,12.97,'Cult.fit','560066')];
  const search=createGymPlaceSearch({overpassUrl:primary,overpassFallback:secondary,
    osmSnapshot:{endpoint:primary,retrievedAt:'2026-12-07T12:00:00Z',elements},
    fetchImpl:async url=>{
      calls++;
      assert.match(url.searchParams.get('data'),/nwr\(12\.7,77\.35,13\.25,77\.85\)/);
      return json({elements});
    }});
  const first=await search.search({gymName:"Gold's Gym"});
  assert.deepEqual(first.places.map(x=>x.placeId),['node/1']);
  assert.equal(first.cacheStatus,'snapshot');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await search.search({gymName:'CureFit'})).places[0].placeId,'node/2');
  const pin=await search.search({query:'560066'});
  assert.equal(pin.cacheStatus,'recent');
  assert.deepEqual(pin.places.map(x=>x.placeId),['node/2']);
  assert.equal(calls,1);
});

