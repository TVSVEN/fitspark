import test from 'node:test';
import assert from 'node:assert/strict';
import { createGymPlaceSearch } from './gym-places.mjs';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

test('OpenStreetMap results include only mapped facts, amenities and image links',async()=>{
  let request;
  const places=createGymPlaceSearch({fetchImpl:async(url,options)=>{request={url:String(url),options};return json({elements:[
    {type:'node',id:42,lat:12.9,lon:77.7,tags:{name:'Example Strength',leisure:'fitness_centre','addr:suburb':'Whitefield',opening_hours:'Mo-Sa 06:00-22:00',website:'https://example.test',image:'https://images.example/gym.jpg','image:1':'https://images.example/gym-alt.jpg',sport:'weightlifting',parking:'yes',shower:'yes',equipment:'barbells; racks'}},
    {type:'way',id:43,center:{lat:12.91,lon:77.71},tags:{amenity:'gym'}},
    {type:'node',id:44,lat:13.2,lon:78,tags:{name:'Outside radius',amenity:'gym'}},
    {type:'node',id:45,lat:12.91,lon:77.71,tags:{name:'Mapped Gym Without Address',amenity:'gym'}}
  ]})}});
  const result=await places.search({query:'Whitefield',latitude:12.9,longitude:77.7,radius:15000});
  const endpoint=new URL(request.url);
  assert.equal(endpoint.origin+endpoint.pathname,'https://ovp.dresel.systems/api-as/interpreter');
  assert.match(endpoint.searchParams.get('data'),/around:15000,12\.9,77\.7/);
  assert.equal(result.provider,'OpenStreetMap');assert.equal(result.attribution,'© OpenStreetMap contributors');assert.equal(result.places.length,2);
  assert.equal(result.places.find(x=>x.placeId==='node/45').address,'Information unavailable');
  const gym=result.places.find(x=>x.placeId==='node/42');assert.equal(gym.name,'Example Strength');assert.equal(gym.address,'Whitefield');assert.equal(gym.rating,null);assert.equal(gym.distanceKm,null);assert.equal(gym.imageUrl,'https://images.example/gym.jpg');assert.deepEqual(gym.imageUrls,['https://images.example/gym.jpg','https://images.example/gym-alt.jpg']);assert.equal(gym.amenities.parking,true);assert.equal(gym.amenities.showers,true);assert.deepEqual(gym.equipmentDetails,['barbells','racks']);assert.equal(gym.membershipPricing,null);
  assert.equal(result.nextPageToken,null);assert.match(result.scope,/coverage varies/);
  const pin=await places.search({query:'560066',latitude:12.9,longitude:77.7,radius:15000});
  assert.deepEqual(pin.places,[]);
});

test('free gym-name search and suggestions query named Bengaluru places without a paid key',async()=>{
  const queries=[];
  const places=createGymPlaceSearch({fetchImpl:async url=>{
    queries.push(new URL(url).searchParams.get('data'));
    return json({elements:[
      {type:'node',id:101,lat:12.97,lon:77.64,tags:{name:'Club (Plus)',leisure:'fitness_centre'}},
      {type:'node',id:102,lat:14,lon:77,tags:{name:'Club (Plus)',leisure:'fitness_centre'}}
    ]});
  }});
  const result=await places.search({gymName:'Club (Plus)'});
  assert.deepEqual(result.places.map(x=>x.placeId),['node/101']);
  assert.match(queries[0],/name\(:en\)/);
  assert.ok(queries[0].includes(JSON.stringify('Club.*\\(Plus\\)')));
  assert.equal((await places.search({gymName:'Club (Plus)'})).places.length,1);
  assert.equal(queries.length,1);
  assert.equal((await places.suggestGyms('Club'))[0].name,'Club (Plus)');
});

test('locality suggestions use real mapped names if the Photon upstream is unreachable',async()=>{
  const places=createGymPlaceSearch({photonUrl:'https://photon.test/api',fetchImpl:async url=>{
    if(String(url).includes('photon.test'))throw new TypeError('fetch failed');
    assert.match(new URL(url).searchParams.get('data'),/\["name"~/);
    return json({elements:[{type:'node',id:200,lat:12.98,lon:77.64,tags:{name:'Indiranagar',place:'suburb'}}]});
  }});
  assert.deepEqual((await places.suggestLocalities('Indira')).map(item=>item.name),['Indiranagar']);
});

test('OpenStreetMap retries an invalid HTML response without retrying a provider rate limit',async()=>{
  const methods=[];
  const places=createGymPlaceSearch({fetchImpl:async(_url,options)=>{
    methods.push(options.method||'GET');
    if(!options.method)return new Response('<html>upstream error</html>',{status:200});
    assert.match(options.body.get('data'),/Academy/);
    return json({elements:[]});
  }});
  await places.search({gymName:'Academy'});
  assert.deepEqual(methods,['GET','POST']);
  let calls=0;
  const throttled=createGymPlaceSearch({fetchImpl:async()=>{calls++;return json({},429)}});
  await assert.rejects(throttled.search({gymName:'Academy'}),{status:429});
  assert.equal(calls,1);
});

test('Google locality search geocodes once, uses a strict area rectangle and keeps pagination state',async()=>{
  const calls=[];let now=0;
  const places=createGymPlaceSearch({apiKey:'test-secret',nominatimUrl:'https://nominatim.test/search',googleUrl:'https://places.test/searchText',clock:()=>now,sleep:async ms=>{now+=ms},fetchImpl:async(url,options)=>{
    calls.push({url:String(url),options,body:options?.body&&String(url).includes('places.test')?JSON.parse(options.body):null});
    if(String(url).includes('nominatim.test'))return json([{lat:'12.96',lon:'77.75',display_name:'Whitefield, Bengaluru, Karnataka, India',address:{suburb:'Whitefield',city:'Bengaluru',postcode:'560066'}}]);
    const token=JSON.parse(options.body).pageToken;
    return token?json({places:[{id:'p2',displayName:{text:'Independent Strength'},formattedAddress:'Whitefield, Bengaluru',addressComponents:[{longText:'Whitefield',types:['locality']}],location:{latitude:12.961,longitude:77.751},rating:4.4,userRatingCount:82,currentOpeningHours:{openNow:true},regularOpeningHours:{weekdayDescriptions:['Monday: 6 AM–10 PM']}}]}):json({places:[{id:'p1',displayName:{text:'Chain Fitness'},formattedAddress:'Whitefield, Bengaluru',addressComponents:[{longText:'Whitefield',types:['locality']}],location:{latitude:12.96,longitude:77.75},rating:4.7,userRatingCount:140,regularOpeningHours:{weekdayDescriptions:['Monday: 5 AM–11 PM']},websiteUri:'https://fitness.example',parkingOptions:{freeParkingLot:true}}],nextPageToken:'google-page-2'});
  }});
  const first=await places.search({query:'Whitefield',radius:5000});
  assert.equal(first.places.length,1);assert.equal(first.nextPageToken.startsWith('fit1.'),true);assert.equal(first.searchCenter.postalCode,'560066');assert.equal(first.places[0].rating,4.7);assert.equal(first.places[0].reviewCount,140);assert.equal(first.places[0].amenities.parking,true);assert.equal(first.places[0].amenities.showers,null);assert.equal(first.places[0].cleanliness,null);assert.equal(first.places[0].distanceKm,null);
  assert.deepEqual(Object.keys(calls[1].body.locationRestriction.rectangle),['low','high']);assert.equal(calls[1].body.textQuery,'Whitefield gyms');assert.equal(calls[1].body.pageSize,20);
  const next=await places.search({query:'Whitefield',radius:5000,pageToken:first.nextPageToken});
  assert.equal(calls.filter(x=>x.url.includes('nominatim.test')).length,1,'the continuation reuses the original search center');assert.equal(calls[2].body.pageToken,'google-page-2');assert.equal(next.places[0].name,'Independent Strength');assert.equal(next.nextPageToken,null);
  assert.match(calls[1].options.headers['X-Goog-FieldMask'],/places\.parkingOptions/);assert.equal(calls[1].options.headers['X-Goog-Api-Key'],'test-secret');
});

test('Bangalore locality searches use distinct geocoded centres and radius choices',async()=>{
  const localities={Marathahalli:[12.959,77.701],Whitefield:[12.969,77.75],Varthur:[12.94,77.75],Bellandur:[12.93,77.676],Koramangala:[12.935,77.624],Indiranagar:[12.978,77.64]};let now=0,requestedLocality='';const requestCentres=[];
  const places=createGymPlaceSearch({apiKey:'demo',nominatimUrl:'https://nominatim.test/search',googleUrl:'https://places.test/searchText',clock:()=>now,sleep:async ms=>{now+=ms},fetchImpl:async(url,options)=>{
    if(String(url).includes('nominatim.test')){const parsed=new URL(String(url)),query=parsed.searchParams.get('q'),[lat,lon]=localities[query];requestedLocality=query;return json([{lat:String(lat),lon:String(lon),display_name:`${query}, Bengaluru`,address:{suburb:query,city:'Bengaluru'}}])}
    const body=JSON.parse(options.body),low=body.locationRestriction.rectangle.low,high=body.locationRestriction.rectangle.high;requestCentres.push([(low.latitude+high.latitude)/2,(low.longitude+high.longitude)/2]);return json({places:[{id:`${requestCentres.length}`,displayName:{text:`Gym ${requestCentres.length}`},addressComponents:[{longText:requestedLocality,types:['sublocality']}],location:{latitude:(low.latitude+high.latitude)/2,longitude:(low.longitude+high.longitude)/2}}]});
  }});
  for(const [locality] of Object.entries(localities)){const result=await places.search({query:locality,radius:3000});assert.equal(result.places.length,1);assert.equal(result.searchCenter.label.startsWith(locality),true)}
  assert.equal(requestCentres.length,6);assert.equal(new Set(requestCentres.map(point=>point.join(','))).size,6,'each locality uses its own geocoded search area');assert.ok(Object.values(localities).every(([lat,lon])=>lat>12&&lon>77),'test fixture coordinates are within Bangalore');
});

test('a saturated 60-result locality starts geographic subdivisions and deduplication can span cells',async()=>{
  const calls=[];let now=0;
  const places=createGymPlaceSearch({apiKey:'demo',googleUrl:'https://places.test/searchText',clock:()=>now,sleep:async ms=>{now+=ms},fetchImpl:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push(body);const page=Number((body.pageToken||'').replace('page-','')||0);
    return json({places:Array.from({length:20},(_,i)=>({id:`root-${page}-${i}`,displayName:{text:`Gym ${page}-${i}`},addressComponents:[{longText:'Marathahalli',types:['sublocality']}],location:{latitude:12.96,longitude:77.75}})),...(page<2?{nextPageToken:`page-${page+1}`}:{})});
  }});
  const page1=await places.search({query:'Marathahalli',latitude:12.96,longitude:77.75,radius:5000});
  const page2=await places.search({query:'Marathahalli',latitude:12.96,longitude:77.75,radius:5000,pageToken:page1.nextPageToken});
  const page3=await places.search({query:'Marathahalli',latitude:12.96,longitude:77.75,radius:5000,pageToken:page2.nextPageToken});
  assert.equal(page3.places.length,20);assert.ok(page3.nextPageToken,'after a full 60-result root query a subdivision cursor remains');
  const cell=await places.search({query:'Marathahalli',latitude:12.96,longitude:77.75,radius:5000,pageToken:page3.nextPageToken});
  assert.notDeepEqual(calls[3].locationRestriction.rectangle,calls[0].locationRestriction.rectangle,'subdivision searches a smaller geographic cell');assert.equal(cell.places[0].placeId,'root-0-0');assert.ok(cell.nextPageToken,'other cells remain available');
});

test('manual and reverse geocoding return locality, city, postal code and approximate coordinates',async()=>{
  let now=0,lastUrl;
  const places=createGymPlaceSearch({nominatimUrl:'https://nominatim.test/search',nominatimReverseUrl:'https://nominatim.test/reverse',clock:()=>now,sleep:async ms=>{now+=ms},fetchImpl:async url=>{lastUrl=new URL(String(url));return lastUrl.pathname.endsWith('reverse')?json({display_name:'Whitefield, Bengaluru, Karnataka',address:{suburb:'Whitefield',city:'Bengaluru',postcode:'560066',state:'Karnataka'}}):json([{lat:'12.96',lon:'77.75',display_name:'Whitefield, Bengaluru, Karnataka',address:{suburb:'Whitefield',city:'Bengaluru',postcode:'560066'}}])}});
  const address=await places.geocode('Whitefield Bengaluru');assert.equal(address.label,'Whitefield, Bengaluru, Karnataka');assert.equal(address.postalCode,'560066');assert.equal(address.approximate,true);
  const point=await places.reverseGeocode(12.96,77.75,24);assert.equal(point.label,'Whitefield, Bengaluru, 560066');assert.equal(point.accuracyMeters,24);assert.equal(lastUrl.searchParams.get('zoom'),'18');
  await assert.rejects(places.reverseGeocode(120,77),error=>error.status===400);
});

test('Bengaluru locality suggestions are bounded, unique and based on live geocoder data',async()=>{
  let lastUrl;
  const feature=(name,latitude,longitude,extra={})=>({type:'Feature',geometry:{type:'Point',coordinates:[longitude,latitude]},properties:{name,state:'Karnataka',countrycode:'IN',city:'Bengaluru Urban',osm_key:'place',osm_value:'suburb',...extra}});
  const places=createGymPlaceSearch({photonUrl:'https://photon.test/api/',fetchImpl:async url=>{lastUrl=new URL(String(url));return json({features:[
    feature('Marathahalli',12.96,77.70),feature('Marathahalli',12.961,77.701),feature('Whitefield',12.97,77.75),feature('Outside Bengaluru',13.4,77.7),feature('Mumbai',12.95,77.69,{state:'Maharashtra',countrycode:'IN'}),feature('Bengaluru Rural',13.04,77.61,{city:'Bengaluru Rural'})
  ]})}});
  const suggestions=await places.suggestLocalities('Ma');
  assert.equal(lastUrl.searchParams.get('countrycode'),'IN');assert.equal(lastUrl.searchParams.get('bbox'),'77.35,12.70,77.85,13.25');assert.equal(lastUrl.searchParams.get('q'),'Ma');
  assert.deepEqual(suggestions.map(item=>item.name),['Marathahalli','Whitefield']);assert.ok(suggestions.every(item=>item.city==='Bengaluru'&&item.state==='Karnataka'));
});

test('gym-name search skips geocoding and searches the Bengaluru bounds with the supplied business text',async()=>{
  const calls=[];const places=createGymPlaceSearch({apiKey:'demo',nominatimUrl:'https://nominatim.test/search',googleUrl:'https://places.test/searchText',clock:()=>0,sleep:async()=>{},fetchImpl:async(url,options)=>{if(String(url).includes('nominatim.test'))return json([{lat:'12.95',lon:'77.62',display_name:'AECS Layout, Bengaluru, Karnataka',address:{suburb:'AECS Layout',city:'Bengaluru',postcode:'560037'}}]);const body=JSON.parse(options.body);calls.push({url:String(url),body});return json({places:[{id:'gymx-aecs',displayName:{text:'Best Gym in AECS Layout - GymX Fitness Redefined'},formattedAddress:'AECS Layout, Bengaluru, Karnataka 560037',addressComponents:[{longText:'AECS Layout',types:['neighborhood']}],location:{latitude:12.955,longitude:77.62},primaryType:'gym',types:['gym']}]})}});
  const result=await places.search({query:'AECS Layout',gymName:'GymX Fitness Redefined'});
  assert.equal(calls.length,1,'only the separate area field is sent to locality geocoding');assert.equal(calls[0].body.textQuery,'GymX Fitness Redefined gym');assert.ok(calls[0].body.locationRestriction.rectangle.low.latitude>12.9);assert.ok(calls[0].body.locationRestriction.rectangle.high.latitude<13.0);assert.equal(result.places[0].placeId,'gymx-aecs');assert.equal(result.places[0].name,'GymX Fitness Redefined');assert.match(result.searchCenter.label,/AECS Layout/);
});

test('gym-name-only search stays inside Bengaluru and does not depend on locality geocoding',async()=>{
  let body;const places=createGymPlaceSearch({apiKey:'demo',googleUrl:'https://places.test/searchText',fetchImpl:async(url,options)=>{body=JSON.parse(options.body);return json({places:[{id:'gymx',displayName:{text:'GymX'},formattedAddress:'Bengaluru, Karnataka',location:{latitude:12.95,longitude:77.62},primaryType:'gym',types:['gym']},{id:'outside',displayName:{text:'GymX Outside'},location:{latitude:13.5,longitude:77.62},primaryType:'gym',types:['gym']}]})}});
  const result=await places.search({gymName:'GymX'});assert.equal(body.textQuery,'GymX gym');assert.equal(result.places.length,1);assert.equal(result.places[0].placeId,'gymx');assert.match(result.scope,/Bengaluru/);
});

test('gym autocomplete uses live Places text search and returns only Bengaluru gym candidates',async()=>{
  let body;const places=createGymPlaceSearch({apiKey:'demo',googleUrl:'https://places.test/searchText',fetchImpl:async(url,options)=>{body=JSON.parse(options.body);return json({places:[{id:'a',displayName:{text:'Anytime Fitness AECS Layout'},formattedAddress:'AECS Layout, Bengaluru, Karnataka 560037',addressComponents:[{longText:'560037',types:['postal_code']}],location:{latitude:12.95,longitude:77.62},primaryType:'gym',types:['gym']},{id:'b',displayName:{text:'Anytime Fitness out of area'},location:{latitude:13.5,longitude:77.62},primaryType:'gym',types:['gym']},{id:'c',displayName:{text:'Anytime Cafe'},location:{latitude:12.95,longitude:77.62},primaryType:'cafe',types:['cafe']}]})}});
  const suggestions=await places.suggestGyms('Anytime');assert.equal(body.textQuery,'Anytime gym');assert.equal(body.pageSize,10);assert.equal(suggestions.length,1);assert.equal(suggestions[0].placeId,'a');assert.equal(suggestions[0].postalCode,'560037');
});

test('a six-digit PIN search includes only gym addresses with that verified postal code',async()=>{
  const places=createGymPlaceSearch({apiKey:'demo',nominatimUrl:'https://nominatim.test/search',googleUrl:'https://places.test/searchText',clock:()=>0,sleep:async()=>{},fetchImpl:async(url,options)=>String(url).includes('nominatim.test')?json([{lat:'12.95',lon:'77.62',display_name:'AECS Layout, Bengaluru',address:{suburb:'AECS Layout',city:'Bengaluru',postcode:'560037'}}]):json({places:[{id:'right-pin',displayName:{text:'Gym in AECS'},formattedAddress:'AECS Layout, Bengaluru, Karnataka 560037',addressComponents:[{longText:'560037',types:['postal_code']}],location:{latitude:12.951,longitude:77.621},primaryType:'gym',types:['gym']},{id:'nearby-pin',displayName:{text:'Gym in Whitefield'},formattedAddress:'Whitefield, Bengaluru, Karnataka 560066',addressComponents:[{longText:'560066',types:['postal_code']}],location:{latitude:12.952,longitude:77.622},primaryType:'gym',types:['gym']},{id:'unverified',displayName:{text:'Unverified gym'},formattedAddress:'Bengaluru, Karnataka 560037',location:{latitude:12.953,longitude:77.623},primaryType:'gym',types:['gym']}]})});
  const result=await places.search({query:'560037'});assert.deepEqual(result.places.map(place=>place.placeId),['right-pin']);
});

test('parent locality search includes explicit sublocalities but excludes neighboring and unverified gyms',async()=>{
  let requestBody;const places=createGymPlaceSearch({apiKey:'demo',googleUrl:'https://places.test/searchText',fetchImpl:async(url,options)=>{requestBody=JSON.parse(options.body);return json({places:[
    {id:'exact',displayName:{text:'Gym in Kundalahalli'},addressComponents:[{longText:'Kundalahalli',types:['neighborhood']}],location:{latitude:12.96,longitude:77.70}},
    {id:'colony',displayName:{text:'Gym in Kundalahalli Colony'},addressComponents:[{longText:'Kundalahalli Colony',types:['administrative_area_level_5']}],location:{latitude:12.9605,longitude:77.7005}},
    {id:'gate',displayName:{text:'Gym at Kundalahalli Gate'},addressComponents:[{longText:'Kundalahalli Gate',types:['sublocality_level_2']}],location:{latitude:12.9608,longitude:77.7008}},
    {id:'neighbor',displayName:{text:'Gym in Marathahalli'},addressComponents:[{longText:'Marathahalli',types:['sublocality']}],location:{latitude:12.961,longitude:77.701}},
    {id:'whitefield',displayName:{text:'Gym in Whitefield'},addressComponents:[{longText:'Whitefield',types:['locality']}],location:{latitude:12.962,longitude:77.702}},
    {id:'uncertain',displayName:{text:'Gym with no locality data'},formattedAddress:'Near Kundalahalli Colony, Bengaluru',location:{latitude:12.962,longitude:77.702}}
  ]})}});
  const result=await places.search({query:'Kundalahalli',latitude:12.96,longitude:77.70,radius:10000});
  assert.deepEqual(result.places.map(place=>place.placeId),['exact','colony','gate']);
  assert.equal(requestBody.textQuery,'Kundalahalli gyms');
});

test('road distance requests remain server-side and are converted from meters',async()=>{
  let request;const places=createGymPlaceSearch({apiKey:'test-secret',googleRoutesUrl:'https://routes.test/computeRoutes',fetchImpl:async(url,options)=>{request={url:String(url),options};return json({routes:[{distanceMeters:12500,duration:'900s'}]})}});
  const result=await places.roadDistance({latitude:12.9,longitude:77.7},{latitude:12.91,longitude:77.71});assert.equal(request.url,'https://routes.test/computeRoutes');assert.equal(request.options.headers['X-Goog-Api-Key'],'test-secret');assert.equal(result.distanceKm,12.5);assert.equal(result.duration,'900s');
});

test('invalid inputs, changed cursors and safe provider errors are reported',async()=>{
  const noArea=createGymPlaceSearch();await assert.rejects(noArea.search({query:'x'}),error=>error.status===400);
  const noKey=createGymPlaceSearch();await assert.rejects(noKey.roadDistance({latitude:12,longitude:77},{latitude:12.1,longitude:77.1}),error=>error.status===503);
  const badKey=createGymPlaceSearch({apiKey:'demo',nominatimUrl:'https://nominatim.test/search',fetchImpl:async url=>String(url).includes('nominatim.test')?json([{lat:'12.9',lon:'77.7',display_name:'Whitefield, Bengaluru',address:{}}]):json({},403)});
  await assert.rejects(badKey.search({query:'Whitefield'}),error=>error.status===502&&/Google Places rejected/.test(error.message));
});
