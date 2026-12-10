import { createOverpassReader } from './overpass-reader.mjs';

const overpassEndpoint='https://ovp.dresel.systems/api-as/interpreter';
const nominatimEndpoint='https://nominatim.openstreetmap.org/search';
const nominatimReverseEndpoint='https://nominatim.openstreetmap.org/reverse';
const photonEndpoint='https://photon.komoot.io/api/';
const googlePlacesEndpoint='https://places.googleapis.com/v1/places:searchText';
const googleRoutesEndpoint='https://routes.googleapis.com/directions/v2:computeRoutes';
const EARTH_RADIUS_KM=6371,GOOGLE_PAGE_SIZE=20,GOOGLE_MAX_PAGES=3,MAX_SUBDIVISION_DEPTH=2;
const BENGALURU_BOUNDS={low:{latitude:12.70,longitude:77.35},high:{latitude:13.25,longitude:77.85}},BENGALURU_CENTER={latitude:12.9716,longitude:77.5946,label:'Bengaluru'};
let lastGeocodeAt=0,geocodeQueue=Promise.resolve();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitForNominatimSlot(sleep,clock){let release;const previous=geocodeQueue;geocodeQueue=new Promise(resolve=>{release=resolve});await previous;try{const gap=1100-(clock()-lastGeocodeAt);if(gap>0)await sleep(gap);lastGeocodeAt=clock()}finally{release()}}
const validPoint=(latitude,longitude)=>Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180;
const normalisePlaceText=value=>String(value||'').normalize('NFKD').toLocaleLowerCase('en-IN').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function gymDisplayName(value){const clean=String(value||'').trim().replace(/^(?:the\s+)?(?:best|top|largest)\s+(?:gym|fitness\s+(?:center|centre))\s+(?:in|at|near)\s+[^|,;–—-]+\s*(?:[|,;–—-]+\s*)?/i,'').replace(/\s*[|·–—-]\s*(?:best|top|largest)\s+(?:gym|fitness\s+(?:center|centre))\s+(?:in|at|near)\s+[^|,;]+\s*$/i,'').trim();return clean||'Gym listing · name unavailable'}
function haversineKm(a,b,c,d){const rad=n=>n*Math.PI/180,x=rad(c-a),y=rad(d-b),z=Math.sin(x/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(y/2)**2;return EARTH_RADIUS_KM*2*Math.atan2(Math.sqrt(z),Math.sqrt(1-z))}
function boundsAround(center,radiusMeters){const latDelta=radiusMeters/111320,cos=Math.max(.01,Math.cos(center.latitude*Math.PI/180)),lngDelta=radiusMeters/(111320*cos);return {low:{latitude:Math.max(-90,center.latitude-latDelta),longitude:Math.max(-180,center.longitude-lngDelta)},high:{latitude:Math.min(90,center.latitude+latDelta),longitude:Math.min(180,center.longitude+lngDelta)}}}
function splitBounds(rectangle){const midLat=(rectangle.low.latitude+rectangle.high.latitude)/2,midLng=(rectangle.low.longitude+rectangle.high.longitude)/2,{low,high}=rectangle;return [
  {low:{latitude:low.latitude,longitude:low.longitude},high:{latitude:midLat,longitude:midLng}},
  {low:{latitude:low.latitude,longitude:midLng},high:{latitude:midLat,longitude:high.longitude}},
  {low:{latitude:midLat,longitude:low.longitude},high:{latitude:high.latitude,longitude:midLng}},
  {low:{latitude:midLat,longitude:midLng},high:{latitude:high.latitude,longitude:high.longitude}}
]}
const pointInRadius=(center,point,radiusKm)=>point&&haversineKm(center.latitude,center.longitude,point.latitude,point.longitude)<=radiusKm+.03;
const addressParts=address=>({locality:address.suburb||address.neighbourhood||address.city_district||address.village||address.town||address.city||null,city:address.city||address.town||address.municipality||address.state_district||null,postalCode:address.postcode||null,country:address.country||null});
function urlSafeImage(value){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:null}catch{return null}}
function asBool(value){if(typeof value==='boolean')return value;const text=String(value||'').trim().toLowerCase();if(['yes','true','1','available'].includes(text))return true;if(['no','false','0','unavailable'].includes(text))return false;return null}
function facilityFlag(tags,keys){for(const key of keys)if(Object.hasOwn(tags,key))return asBool(tags[key]);return null}
function gymTypes(name,primary='',types=[],tags={}){
  const text=`${name} ${primary} ${types.join(' ')} ${tags.sport||''} ${tags.gym||''} ${tags.fitness||''}`.toLowerCase(),out=[];
  if(/\b(crossfit|cross fit)\b/.test(text))out.push('crossfit');
  if(/\b(functional|functional training|functional fitness)\b/.test(text))out.push('functional');
  if(/\b(strength|powerlifting|weightlifting|weight training|barbell)\b/.test(text))out.push('strength');
  if(/\b(gym|fitness centre|fitness center|fitness club)\b/.test(text)||tags.amenity==='gym'||tags.leisure==='fitness_centre'||tags.sport==='fitness')out.push('commercial','fitness-centre');
  return [...new Set(out)];
}
function normaliseGooglePlace(place){
  const point=place.location&&validPoint(place.location.latitude,place.location.longitude)?{latitude:place.location.latitude,longitude:place.location.longitude}:null;
  const types=Array.isArray(place.types)?place.types:[],primary=place.primaryType||'';
  const components=Array.isArray(place.addressComponents)?place.addressComponents:[];
  const componentValues=components.flatMap(component=>{const names=Array.isArray(component.types)?component.types:[];return names.map(type=>({type,value:String(component.longText||component.shortText||'').trim()})).filter(item=>item.value)});
  const localityComponents=componentValues.filter(item=>/^(neighborhood|sublocality(?:_level_[1-5])?|locality|postal_town|administrative_area_level_[4-6])$/.test(item.type)).map(item=>item.value).filter((value,index,all)=>all.findIndex(other=>normalisePlaceText(other)===normalisePlaceText(value))===index);
  const postalCode=componentValues.find(item=>item.type==='postal_code')?.value||null;
  const parking=place.parkingOptions&&typeof place.parkingOptions==='object'?Object.values(place.parkingOptions).some(Boolean):null;
  const displayName=gymDisplayName(place.displayName.text);
  return {placeId:place.id,name:displayName,address:place.formattedAddress||'Information unavailable',location:point,locality:localityComponents[0]||null,localityComponents,postalCode,distanceKm:null,rating:Number.isFinite(place.rating)?place.rating:null,reviewCount:Number.isFinite(place.userRatingCount)?place.userRatingCount:null,openNow:typeof place.currentOpeningHours?.openNow==='boolean'?place.currentOpeningHours.openNow:null,openingHours:place.regularOpeningHours?.weekdayDescriptions?.join(' · ')||null,phone:place.nationalPhoneNumber||null,website:urlSafeImage(place.websiteUri),imageUrl:null,imageUrls:[],mapsUrl:urlSafeImage(place.googleMapsUri)||`https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(place.id)}`,directionsUrl:point?`https://www.google.com/maps/dir/?api=1&destination=${point.latitude},${point.longitude}&destination_place_id=${encodeURIComponent(place.id)}`:`https://www.google.com/maps/dir/?api=1&destination_place_id=${encodeURIComponent(place.id)}`,type:place.primaryTypeDisplayName?.text||'Gym',typeCategories:gymTypes(place.displayName.text,primary,types),amenities:{airConditioning:null,parking,lockers:null,showers:null,personalTrainers:null},equipmentDetails:null,membershipPricing:null,cleanliness:null,spaciousness:null,equipmentQuality:null,source:'Google Maps'};
}
function normaliseOsmPlace(element){
  if(!element||!['node','way','relation'].includes(element.type)||!Number.isSafeInteger(element.id))return null;
  const tags=element.tags||{},point=element.type==='node'?element:element.center;
  if(tags.leisure==='fitness_station'||tags.disused==='yes'||tags.abandoned==='yes')return null;
  if(tags.sport==='yoga'&&tags.amenity!=='gym'&&tags.gym!=='yes')return null;
  if(!validPoint(point?.lat,point?.lon))return null;
  const name=gymDisplayName(tags.name||tags['name:en']||'');if(name==='Gym listing · name unavailable')return null;
  const location={latitude:point.lat,longitude:point.lon},placeId=`${element.type}/${element.id}`;
  const line1=[tags['addr:housenumber'],tags['addr:street']].filter(Boolean).join(' '),address=[line1,tags['addr:suburb']||tags['addr:neighbourhood'],tags['addr:city']||tags['addr:town']||tags['addr:village'],tags['addr:postcode']].filter(Boolean).join(', ')||tags['addr:full']||'Information unavailable';
  const amenities={airConditioning:facilityFlag(tags,['air_conditioning','air_conditioning:yes']),parking:facilityFlag(tags,['parking']),lockers:facilityFlag(tags,['lockers','locker']),showers:facilityFlag(tags,['shower','showers']),personalTrainers:facilityFlag(tags,['personal_trainer','personal_trainers'])};
  const equipmentDetails=String(tags.equipment||'').split(/[;,]/).map(value=>value.trim()).filter(Boolean);
  const imageUrls=[tags.image,tags['image:1'],tags['image:2'],tags['image:3']].map(urlSafeImage).filter((value,index,all)=>value&&all.indexOf(value)===index);
  const locality=tags['addr:suburb']||tags['addr:neighbourhood']||tags['addr:city_district']||tags['addr:quarter']||tags['addr:city']||tags['addr:town']||tags['addr:village']||null;
  return {placeId,name,address,location,locality,localityComponents:[locality,tags['addr:neighbourhood'],tags['addr:suburb'],tags['addr:city_district']].filter(Boolean),postalCode:tags['addr:postcode']||null,distanceKm:null,rating:null,reviewCount:null,openNow:null,openingHours:tags.opening_hours||null,phone:tags.phone||tags['contact:phone']||null,website:urlSafeImage(tags.website||tags['contact:website']),imageUrl:imageUrls[0]||null,imageUrls,mapsUrl:`https://www.openstreetmap.org/?mlat=${location.latitude}&mlon=${location.longitude}#map=17/${location.latitude}/${location.longitude}`,directionsUrl:`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=;${location.latitude}%2C${location.longitude}`,type:tags.leisure==='fitness_station'?'Outdoor fitness station':tags.leisure==='sports_centre'?'Sports centre':'Gym',typeCategories:gymTypes(name,'',[tags.sport||''],tags),amenities,equipmentDetails:equipmentDetails.length?equipmentDetails:null,membershipPricing:tags['membership:price']||tags['membership:fee']||tags.membership_fee||null,cleanliness:null,spaciousness:null,equipmentQuality:null,source:'OpenStreetMap'};
}
function encodeCursor(value){return `fit1.${Buffer.from(JSON.stringify(value)).toString('base64url')}`}
function decodeCursor(value){if(!value)return null;if(value.length>12000||!value.startsWith('fit1.'))throw Object.assign(new Error('Search continuation expired. Run the gym search again.'),{status:400});try{return JSON.parse(Buffer.from(value.slice(5),'base64url').toString('utf8'))}catch{throw Object.assign(new Error('Search continuation expired. Run the gym search again.'),{status:400})}}

export function createGymPlaceSearch({apiKey='',fetchImpl=fetch,overpassUrl=overpassEndpoint,nominatimUrl=nominatimEndpoint,nominatimReverseUrl=nominatimReverseEndpoint,photonUrl=photonEndpoint,overpassFallback,osmSnapshot,osmLocalities=[],diagnose,googleUrl=googlePlacesEndpoint,googleRoutesUrl=googleRoutesEndpoint,sleep=wait,clock=()=>Date.now()}={}){
  const provider=apiKey?'Google Maps Demo Key':'OpenStreetMap';
  const localitySuggestionCache=new Map(), geocodeCache=new Map();
  const snapshotPlaces=(osmSnapshot?.elements||[]).map(normaliseOsmPlace).filter(Boolean);
  const postalCounts=new Map();
  for(const place of snapshotPlaces){
    for(const pin of String(place.postalCode||'').match(/\b560\d{3}\b/g)||[]){
      postalCounts.set(pin,(postalCounts.get(pin)||0)+1);
    }
  }
  const postalCodes=[...postalCounts.keys()].sort((a,b)=>postalCounts.get(b)-postalCounts.get(a)||a.localeCompare(b));
  const snapshotLocationForPin=pin=>{
    const locations=snapshotPlaces.filter(place=>matchesStrictScope(place,pin)).map(place=>place.location);
    if(!locations.length)return null;
    return {latitude:locations.reduce((sum,point)=>sum+point.latitude,0)/locations.length,
      longitude:locations.reduce((sum,point)=>sum+point.longitude,0)/locations.length,
      label:pin+', Bengaluru',postalCode:pin,approximate:true,fromMappedAddresses:true};
  };
  const areaKey=value=>normalisePlaceText(value).replace(/\s/g,'');
  const areaLookup=new Map(osmLocalities.flatMap(area=>[area.name,...(area.aliases||[])].map(alias=>[areaKey(alias),area])));
  const readOverpass=createOverpassReader({primary:overpassUrl,fallback:overpassFallback,fetchImpl,clock,sleep,diagnose});
  let cityListing=null, nextCityRefresh=0, refreshingCity=false;
  function savedCityListing(query,snapshot){
    const now=clock();
    if(!refreshingCity&&now>=nextCityRefresh){
      refreshingCity=true;
      nextCityRefresh=now+5*60_000;
      void readOverpass(query,{cacheable:true}).then(result=>{
        if(result.cacheStatus==='live'||result.cacheStatus==='recent')cityListing=result;
      }).catch(()=>{}).finally(()=>{refreshingCity=false});
    }
    if(cityListing&&now-cityListing.at<5*60_000)return {...cityListing,cacheStatus:'recent'};
    if(cityListing?.elements.length&&now-cityListing.at<24*60*60_000)return {...cityListing,cacheStatus:'stale'};
    return snapshot();
  }
  async function geocode(query,signal){
    const key=normalisePlaceText(query);
    const cached=geocodeCache.get(key);
    if(cached&&clock()-cached.at<24*60*60_000)return cached.place;
    await waitForNominatimSlot(sleep,clock);
    signal?.throwIfAborted();
    const url=new URL(nominatimUrl);url.searchParams.set('format','jsonv2');url.searchParams.set('limit','1');url.searchParams.set('addressdetails','1');url.searchParams.set('countrycodes','in');url.searchParams.set('q',query);
    const response=await fetchImpl(url,{headers:{accept:'application/json','user-agent':'FitSpark gym discovery (https://fitspark-u3nt.onrender.com/)'},signal});
    if(response.status===429)throw Object.assign(new Error('OpenStreetMap geocoding is busy. Wait a moment and retry.'),{status:429});
    if(!response.ok)throw Object.assign(new Error('Could not find that place with OpenStreetMap geocoding.'),{status:502});
    const first=(await response.json())?.[0];if(!first||!validPoint(Number(first.lat),Number(first.lon)))throw Object.assign(new Error('No mapped place was found for that search. Try a Bangalore locality, landmark or PIN code.'),{status:404});
    const latitude=Number(first.lat),longitude=Number(first.lon),parts=addressParts(first.address||{});
    const place={latitude,longitude,...parts,label:String(first.display_name||query).split(',').slice(0,4).map(part=>part.trim()).filter(Boolean).join(', '),boundingBox:Array.isArray(first.boundingbox)?{south:Number(first.boundingbox[0]),north:Number(first.boundingbox[1]),west:Number(first.boundingbox[2]),east:Number(first.boundingbox[3])}:null,accuracyMeters:null,approximate:true,attribution:'© OpenStreetMap contributors'};
    place.areaBoundary=first.osm_type==='relation'&&(first.category==='boundary'||first.class==='boundary');
    geocodeCache.delete(key);
    geocodeCache.set(key,{place,at:clock()});
    if(geocodeCache.size>200)geocodeCache.delete(geocodeCache.keys().next().value);
    return place;
  }
  async function suggestLocalities(query,signal){
    const text=String(query||'').trim().slice(0,80);if(text.length<2)return [];
    if(osmSnapshot&&(/^\d+$/.test(text)||osmLocalities.length)){
      const matching=/^\d+$/.test(text)
        ?postalCodes.filter(pin=>pin.startsWith(text)).map(name=>({name}))
        :osmLocalities.filter(area=>[area.name,...(area.aliases||[])].some(name=>areaKey(name).startsWith(areaKey(text))));
      if(matching.length||/^\d+$/.test(text))return matching.slice(0,7).map(area=>({
        id:area.name,name:area.name,locality:area.name,city:'Bengaluru',state:'Karnataka',
        postalCode:/^\d/.test(area.name)?area.name:null,latitude:area.latitude??null,longitude:area.longitude??null,
        label:area.name+', Bengaluru, Karnataka'
      }));
    }
    const cacheKey=normalisePlaceText(text),cached=localitySuggestionCache.get(cacheKey);
    if(cached&&clock()-cached.at<10*60_000)return cached.items;
    const url=new URL(photonUrl);url.searchParams.set('q',text);url.searchParams.set('limit','20');url.searchParams.set('bbox','77.35,12.70,77.85,13.25');url.searchParams.set('countrycode','IN');url.searchParams.set('lang','en');url.searchParams.set('dedupe','1');
    const quick=AbortSignal.timeout(4500);
    const response=await fetchImpl(url,{headers:{accept:'application/geo+json, application/json','user-agent':'FitSpark gym discovery (https://fitspark-u3nt.onrender.com/)'},signal:signal?AbortSignal.any([signal,quick]):quick}).catch(()=>null);
    if(response?.status===429)throw Object.assign(new Error('Locality suggestions are busy. Wait a moment and try again.'),{status:429});
    const data=response?.ok?await response.json().catch(()=>null):null;
    const features=Array.isArray(data?.features)?data.features:await mappedLocalityFeatures(text,signal);
    const seen=new Set(), suggestions=[];
    for(const feature of features){
      const properties=feature.properties||{},coordinates=feature.geometry?.coordinates||[],longitude=Number(coordinates[0]),latitude=Number(coordinates[1]);
      if(!validPoint(latitude,longitude)||longitude<77.35||longitude>77.85||latitude<12.70||latitude>13.25)continue;
      const state=String(properties.state||'').toLocaleLowerCase('en-IN'),country=String(properties.countrycode||'').toLocaleLowerCase('en-IN'),admin=[properties.city,properties.district,properties.county].filter(Boolean).join(' ').toLocaleLowerCase('en-IN');
      if(state&&!state.includes('karnataka'))continue;if(country&&country!=='in')continue;if(/bengaluru rural|bangalore rural/.test(admin))continue;if(admin&&!/(bengaluru|bangalore)/.test(admin))continue;
      const postalQuery=/^\d{3,6}$/.test(text),postalCode=String(properties.postcode||properties.postalcode||'').trim();
      if(postalQuery&&!postalCode.startsWith(text))continue;
      const kind=String(properties.osm_value||'').toLowerCase();if(!postalQuery&&kind&&!['suburb','neighbourhood','quarter','city_district','town','village','hamlet','residential','city','district','locality'].includes(kind))continue;
      const areaName=properties.name||properties.locality||properties.suburb||properties.district,name=postalQuery?postalCode:areaName;
      if(!name)continue;
      const key=String(name).trim().toLocaleLowerCase('en-IN');if(seen.has(key))continue;seen.add(key);
      suggestions.push({id:`${key}-${latitude.toFixed(4)}-${longitude.toFixed(4)}`,name:String(name).trim(),locality:postalQuery?String(areaName||'Bengaluru').trim():String(name).trim(),city:'Bengaluru',state:'Karnataka',postalCode:postalCode||null,latitude,longitude,label:`${String(name).trim()}, ${String(areaName||'Bengaluru').trim()}, Bengaluru, Karnataka`});
    }
    const needle=text.toLocaleLowerCase('en-IN');
    const ranked=suggestions.sort((a,b)=>Number(!a.name.toLocaleLowerCase('en-IN').startsWith(needle))-Number(!b.name.toLocaleLowerCase('en-IN').startsWith(needle))||a.name.localeCompare(b.name,'en-IN')).slice(0,7);
    localitySuggestionCache.set(cacheKey,{at:clock(),items:ranked});
    while(localitySuggestionCache.size>200)localitySuggestionCache.delete(localitySuggestionCache.keys().next().value);
    return ranked;
  }
  async function reverseGeocode(latitude,longitude,accuracyMeters=100,signal){
    if(!validPoint(latitude,longitude))throw Object.assign(new Error('Enter valid latitude and longitude.'),{status:400});
    await waitForNominatimSlot(sleep,clock);
    const zoom=accuracyMeters<=30?18:accuracyMeters<=100?17:accuracyMeters<=500?16:14,url=new URL(nominatimReverseUrl);
    url.searchParams.set('format','jsonv2');url.searchParams.set('lat',String(latitude));url.searchParams.set('lon',String(longitude));url.searchParams.set('zoom',String(zoom));url.searchParams.set('addressdetails','1');
    const response=await fetchImpl(url,{headers:{accept:'application/json','user-agent':'FitSpark gym discovery (https://fitspark-u3nt.onrender.com/)'},signal});
    if(response.status===429)throw Object.assign(new Error('OpenStreetMap location lookup is busy. Wait a moment and retry.'),{status:429});
    if(!response.ok)throw Object.assign(new Error('Could not identify the locality for this location.'),{status:502});
    const data=await response.json(),parts=addressParts(data.address||{}),label=[parts.locality,parts.city,parts.postalCode].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(', ');
    return {latitude,longitude,...parts,label:label||String(data.display_name||'Current location').split(',').slice(0,3).map(p=>p.trim()).filter(Boolean).join(', '),accuracyMeters:Number.isFinite(accuracyMeters)?accuracyMeters:null,approximate:true,attribution:'© OpenStreetMap contributors'};
  }
  async function googlePage({rectangle,token='',signal,openNow=false,textQuery='gyms',pageSize=GOOGLE_PAGE_SIZE}){
    const body={textQuery,pageSize,locationRestriction:{rectangle}};if(token)body.pageToken=token;if(openNow)body.openNow=true;
    let response;
    try{response=await fetchImpl(googleUrl,{method:'POST',headers:{'content-type':'application/json','accept':'application/json','X-Goog-Api-Key':apiKey,'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.addressComponents,places.location,places.googleMapsUri,places.primaryType,places.types,places.primaryTypeDisplayName,places.businessStatus,places.rating,places.userRatingCount,places.regularOpeningHours.weekdayDescriptions,places.currentOpeningHours.openNow,places.websiteUri,places.nationalPhoneNumber,places.parkingOptions,nextPageToken'},body:JSON.stringify(body),signal})}
    catch(error){if(error.name==='AbortError')throw error;throw Object.assign(new Error('Google Places could not be reached. Check the connection and try again.'),{status:502})}
    if(response.status===429)throw Object.assign(new Error('The Google Maps Demo Key daily limit may have been reached. Try again after its quota resets.'),{status:429});
    if(!response.ok){if(response.status===403)throw Object.assign(new Error('Google Places rejected the Demo Key. Confirm its Places API access and try again.'),{status:502});throw Object.assign(new Error('Google Places could not complete this gym search. Try again shortly.'),{status:502})}
    const data=await response.json(),places=(Array.isArray(data.places)?data.places:[]).filter(place=>place.id&&place.displayName?.text).map(normaliseGooglePlace);
    return {places,nextPageToken:data.nextPageToken||null};
  }
  function inBengaluru(point){return Boolean(point&&point.latitude>=BENGALURU_BOUNDS.low.latitude&&point.latitude<=BENGALURU_BOUNDS.high.latitude&&point.longitude>=BENGALURU_BOUNDS.low.longitude&&point.longitude<=BENGALURU_BOUNDS.high.longitude)}
  function matchesStrictScope(place,query){
    const text=String(query||'').trim();if(!text)return true;
    if(/^\d{6}$/.test(text))return String(place.postalCode||'').trim()===text;
    const expected=normalisePlaceText(text),components=Array.isArray(place.localityComponents)?place.localityComponents:[];
    return components.some(value=>{const component=normalisePlaceText(value);return component===expected||component.startsWith(`${expected} `)})
      || (!components.length && place.address.split(',').some(segment => normalisePlaceText(segment) === expected));
  }
  async function searchGoogle({query,gymName='',center,radiusMeters,signal,cursor,openNow,cityWide=false,placeId=''}){
    const bounds=cityWide?BENGALURU_BOUNDS:boundsAround(center,radiusMeters),state=cursor||{phase:'root',rectangle:bounds,token:'',seen:0,depth:0,openNow,query,gymName,radiusMeters,center,cityWide,placeId};
    const activeCell=state.phase==='root'?null:state.queue[state.index],activeRectangle=activeCell?.rectangle||state.rectangle,activeToken=state.phase==='root'?state.token:(activeCell?.token||'');
    const textQuery=state.gymName?`${state.gymName} gym`:state.query?`${state.query} gyms`:'gyms';
    const response=await googlePage({rectangle:activeRectangle,token:activeToken,signal,openNow:state.openNow,textQuery});
    const radiusKm=radiusMeters/1000,places=response.places.filter(place=>{
      if(state.placeId&&place.placeId!==state.placeId)return false;
      if(state.gymName&&!isGym(place))return false;
      if(state.cityWide)return inBengaluru(place.location);
      if(!pointInRadius(center,place.location,radiusKm))return false;
      return matchesStrictScope(place,state.query);
    });
    let nextState=null,coverageLimited=false;
    if(state.phase==='root'){
      const seen=state.seen+response.places.length;
      if(response.nextPageToken)nextState={...state,token:response.nextPageToken,seen};
      else if(seen>=GOOGLE_PAGE_SIZE*GOOGLE_MAX_PAGES)nextState={...state,phase:'subdivision',queue:splitBounds(bounds).map(rectangle=>({rectangle,token:'',seen:0,depth:1})),index:0,coverageLimited:false};
    }else{
      const queue=[...state.queue],cell={...queue[state.index]},seen=cell.seen+response.places.length;
      if(response.nextPageToken){queue[state.index]={...cell,token:response.nextPageToken,seen};nextState={...state,queue}}
      else{
        if(seen>=GOOGLE_PAGE_SIZE*GOOGLE_MAX_PAGES){if(cell.depth<MAX_SUBDIVISION_DEPTH){queue.splice(state.index,1,...splitBounds(cell.rectangle).map(rectangle=>({rectangle,token:'',seen:0,depth:cell.depth+1})));nextState={...state,queue}}
          else coverageLimited=true}
        if(!nextState&&state.index+1<queue.length)nextState={...state,index:state.index+1,coverageLimited:state.coverageLimited||coverageLimited};
      }
    }
    const ranked=state.gymName?places.map(place=>({place,score:gymRelevance(state.gymName,place.name)})).sort((a,b)=>b.score-a.score||a.place.name.localeCompare(b.place.name)).map(item=>item.place):places;
    return {places:ranked,nextPageToken:nextState?encodeCursor({...nextState,center}):null,coverageLimited,provider:'Google Maps (Demo Key)',searchCenter:center,scope:state.cityWide?`Google Places gym-name results within the supported Bengaluru search area.`:`Google Places results within ${Number(radiusKm.toFixed(1))} km of ${center.label||query}. A saturated search is split into smaller geographic areas; the Demo Key may still cap unusually dense cells.`,attribution:'Google Maps'};
  }
  function gymRelevance(query,name){const normalize=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),needle=normalize(query),title=normalize(name);if(!needle)return 0;if(title===needle)return 100;if(title.startsWith(needle))return 80;const words=needle.split(/\s+/).filter(Boolean);return Math.round(words.reduce((score,word)=>score+(title.includes(word)?10:0),0)/Math.max(1,words.length))}
  function isGym(place){const categories=place.typeCategories||[];return categories.includes('commercial')||categories.includes('fitness-centre')||/\b(gym|fitness|health club|sports club|crossfit|physical fitness)\b/i.test(`${place.primaryType||''} ${place.primaryTypeDisplayName?.text||''} ${(place.types||[]).join(' ')} ${place.displayName?.text||''}`)}
  async function suggestGyms(query,signal){
    const text=String(query||'').trim().slice(0,100);if(text.length<2)return [];
    if(!apiKey){
      if(osmSnapshot)return [...snapshotPlaces,...(cityListing?.elements||[]).map(normaliseOsmPlace).filter(Boolean)].filter((place,index,all)=>all.findIndex(other=>other.placeId===place.placeId)===index&&nameMatches(text,place.name))
        .sort((a,b)=>gymRelevance(text,b.name)-gymRelevance(text,a.name)).slice(0,7);
      const result=await searchOpenStreetMap(BENGALURU_CENTER,20000,signal??AbortSignal.timeout(23000),'',text,true);
      return result.places.slice(0,7);
    }
    const response=await googlePage({rectangle:BENGALURU_BOUNDS,signal,textQuery:`${text} gym`,pageSize:10});
    return response.places.filter(place=>inBengaluru(place.location)&&isGym(place)).sort((a,b)=>gymRelevance(text,b.name)-gymRelevance(text,a.name)||a.name.localeCompare(b.name)).slice(0,7).map(place=>({...place,locality:place.address.split(',').slice(-3,-2)[0]?.trim()||null,postalCode:place.address.match(/\b\d{6}\b/)?.[0]||null}));
  }
  function nameMatches(query,name){
    const needle=areaKey(query),title=areaKey(name);
    return !needle||title.includes(needle)||title.replace(/curefit/g,'cultfit').includes(needle.replace(/curefit/g,'cultfit'));
  }
  function escapeRegex(text){return text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
  async function mappedLocalityFeatures(text,signal){
    const postal=/^\d{3,6}$/.test(text),{low,high}=BENGALURU_BOUNDS;
    const area=`${low.latitude},${low.longitude},${high.latitude},${high.longitude}`;
    const pattern=JSON.stringify('^'+escapeRegex(text));
    const tags=postal?`["boundary"="postal_code"]["postal_code"~${pattern}]`:
      `["place"~"^(suburb|neighbourhood|quarter|city_district|locality)$"]["name"~${pattern},i]`;
    const limit=AbortSignal.timeout(14000);
    const {elements}=await readOverpass(`[out:json][timeout:10];nwr(${area})${tags};out center tags 30;`,{signal:signal?AbortSignal.any([signal,limit]):limit,cacheable:true});
    return elements.map(element=>{
      const point=element?.type==='node'?element:element?.center;
      const info=element?.tags||{};
      return {geometry:{coordinates:[point?.lon,point?.lat]},
        properties:{name:info.name,osm_value:info.place,postcode:info.postal_code||info['addr:postcode']}};
    });
  }
  async function searchOpenStreetMap(center,radiusMeters,signal,scopeQuery='',gymName='',cityWide=false,placeId=''){
    const {low,high}=BENGALURU_BOUNDS;
    const strictPin=/^\d{6}$/.test(scopeQuery);
    if(scopeQuery&&!strictPin&&osmSnapshot&&!center.areaBoundary)radiusMeters=Math.min(radiusMeters,2500);
    const area=cityWide||center.fromMappedAddresses?`${low.latitude},${low.longitude},${high.latitude},${high.longitude}`:`around:${radiusMeters},${center.latitude},${center.longitude}`;
    const filters=[['leisure','fitness_centre'],['amenity','gym'],['sport','fitness']];
    // City-wide name and PIN searches share a single bounded city listing.
    // Apply the selected name and PIN locally, so keystrokes and chain searches do not rerun city queries.
    const namePattern=osmSnapshot?'':gymName.trim().split(/\s+/).map(escapeRegex).join('.*');
    const nameFilter=namePattern?`[~"^name(:en)?$"~${JSON.stringify(namePattern)},i]`:'';
    const queryText=`[out:json][timeout:20];(${filters.map(([key,value])=>`nwr(${area})["${key}"="${value}"]${nameFilter};`).join('')});out center tags;`;
    const snapshot=()=>({elements:osmSnapshot.elements,at:Date.parse(osmSnapshot.retrievedAt),source:new URL(osmSnapshot.endpoint).hostname,cacheStatus:'snapshot'});
    let listing;
    if(osmSnapshot&&(cityWide||center.fromMappedAddresses)){
      listing=savedCityListing(queryText,snapshot);
      if(cityWide&&gymName&&!listing.elements.map(normaliseOsmPlace).some(place=>place&&nameMatches(gymName,place.name))){
        try{listing=await readOverpass(queryText,{signal,cacheable:true});}catch(error){if(signal.aborted)throw error;}
      }
    }
    else if(osmSnapshot&&!scopeQuery)listing=snapshot();
    else try{
      listing=await readOverpass(queryText,{signal,cacheable:Boolean(scopeQuery||cityWide)});
    }catch(error){
      if(!osmSnapshot||signal.aborted)throw error;
      listing=snapshot();
    }
    const {elements,cacheStatus}=listing;
    const limited=cacheStatus==='stale'||cacheStatus==='snapshot';
    const seen=new Set(),places=[];
    const box=!osmSnapshot||center.areaBoundary?center.boundingBox:null;
    const withinScope=place=>{
      if(strictPin){
        if(matchesStrictScope(place,scopeQuery)||(!place.postalCode&&place.address.match(/\b\d{6}\b/g)?.includes(scopeQuery)))return true;
        return Boolean(osmSnapshot&&(!center.fromMappedAddresses||center.attribution==='© OpenStreetMap contributors')&&center.postalCode===scopeQuery&&
          !place.postalCode&&!/\b\d{6}\b/.test(place.address)&&pointInRadius(center,place.location,1));
      }
      if(!scopeQuery||!box||![box.south,box.north,box.west,box.east].every(Number.isFinite))return true;
      const {latitude,longitude}=place.location;
      return matchesStrictScope(place,scopeQuery)||
        (latitude>=box.south&&latitude<=box.north&&longitude>=box.west&&longitude<=box.east);
    };
    const candidates=cacheStatus==='snapshot'?snapshotPlaces:elements.map(normaliseOsmPlace);
    for(const candidate of candidates){
      const place=candidate&&{...candidate};
      if(!place||seen.has(place.placeId)||((cacheStatus==='snapshot'||osmSnapshot)&&!nameMatches(gymName,place.name)))continue;
      seen.add(place.placeId);
      if(inBengaluru(place.location)&&(cityWide||center.fromMappedAddresses||pointInRadius(center,place.location,radiusMeters/1000))&&
          (!placeId||place.placeId===placeId)&&
          withinScope(place)){
        if(scopeQuery)place.areaMatch=matchesStrictScope(place,scopeQuery)?'address':!strictPin&&box?'mapped-area':'approximate';
        places.push(place);
      }
    }
    const unique=new Map();
    for(const place of places){
      const key=areaKey(place.name);
      const matches=unique.get(key)||[];
      if(matches.some(other=>pointInRadius(other.location,place.location,.02)))continue;
      matches.push(place);
      unique.set(key,matches);
    }
    const ranked=[...unique.values()].flat().sort((a,b)=>gymRelevance(gymName,b.name)-gymRelevance(gymName,a.name)
      ||Number(a.areaMatch==='approximate')-Number(b.areaMatch==='approximate')||a.name.localeCompare(b.name));
    return {places:ranked,nextPageToken:null,coverageLimited:limited,provider:'OpenStreetMap',
      listingSource:listing.source,cacheStatus,retrievedAt:new Date(listing.at).toISOString(),searchCenter:center,scope:cityWide?'OpenStreetMap name matches in Bengaluru. Coverage varies.':center.fromMappedAddresses?'Matches with OpenStreetMap addresses tagged for '+scopeQuery+'. Nearby untagged listings, if shown, are approximate; coverage is incomplete.':`OpenStreetMap mapped gyms within ${Number((radiusMeters/1000).toFixed(1))} km of ${center.label}; coverage varies and is not a complete directory.`,attribution:'© OpenStreetMap contributors'};
  }
  return {
    configured:true,provider,
    async search({query,gymName='',latitude,longitude,radius=5000,pageToken='',openNow=false,placeId=''}){
      const text=String(query||'').trim().slice(0,160),name=String(gymName||'').trim().slice(0,120),hasCenter=validPoint(latitude,longitude);
      if((latitude!==undefined||longitude!==undefined)&&!hasCenter)throw Object.assign(new Error('Enter valid latitude and longitude.'),{status:400});
      if(text.length<2&&name.length<2&&!hasCenter)throw Object.assign(new Error('Enter a gym name, Bengaluru area or PIN code, or enable your current location.'),{status:400});
      const requestedRadius=Math.max(1000,Math.min(20000,Number(radius)||5000));
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),55000);
      try{
        const cursor=decodeCursor(pageToken);
        if(cursor&&(cursor.query!==text||cursor.gymName!==(name||'')||cursor.radiusMeters!==requestedRadius))throw Object.assign(new Error('Search options changed. Run the gym search again before loading more results.'),{status:400});
        const radiusMeters=cursor?.radiusMeters||requestedRadius;
        if(cursor&&(!Number.isFinite(cursor.rectangle?.low?.latitude)||!Number.isFinite(cursor.rectangle?.low?.longitude)))throw Object.assign(new Error('Search continuation expired. Run the gym search again.'),{status:400});
        if(osmSnapshot&&/^\d+$/.test(text)&&!/^560\d{3}$/.test(text))throw Object.assign(new Error('Enter a six-digit Bengaluru PIN code starting with 560.'),{status:400});
        const indexed=osmSnapshot&&!apiKey?areaLookup.get(areaKey(text)):null;
        const knownArea=indexed?{...indexed,label:indexed.name,locality:indexed.name,approximate:true,areaBoundary:false}:osmSnapshot&&!apiKey&&/^560\d{3}$/.test(text)?snapshotLocationForPin(text):null;
        let resolvedArea=knownArea;
        if(!apiKey&&/^560\d{3}$/.test(text)&&!hasCenter){
          try{const postal=await geocode(text+', Bengaluru, Karnataka, India',controller.signal);if(postal.postalCode===text&&inBengaluru(postal))resolvedArea={...postal,fromMappedAddresses:true};}catch(error){if(controller.signal.aborted)throw error;}
        }
        const cityWide=!text&&Boolean(name),center=cursor?.center||(cityWide?BENGALURU_CENTER:hasCenter?{latitude:Number(latitude),longitude:Number(longitude),label:'Your current location'}:resolvedArea||await geocode(text,controller.signal));
        if(text&&!hasCenter&&!inBengaluru(center))throw Object.assign(new Error('Select a valid Bengaluru locality or enter a supported Bengaluru PIN code.'),{status:400});
        if(!text&&hasCenter&&!cityWide&&!inBengaluru(center))throw Object.assign(new Error('Gym discovery is currently limited to Bengaluru. Search by area or PIN code there.'),{status:400});
        if(/^\d{6}$/.test(text)&&!hasCenter&&center.postalCode!==text)throw Object.assign(new Error('This PIN code could not be verified in Bengaluru. Check the PIN or search by locality.'),{status:404});
        return apiKey?await searchGoogle({query:text,gymName:name,center,radiusMeters,signal:controller.signal,cursor,openNow,cityWide,placeId}):pageToken?{places:[],nextPageToken:null,coverageLimited:false,provider:'OpenStreetMap',searchCenter:center,scope:'OpenStreetMap returns all mapped results in one response.',attribution:'© OpenStreetMap contributors'}:await searchOpenStreetMap(center,radiusMeters,controller.signal,text,name,cityWide,placeId);
      }catch(error){if(error.name==='AbortError'||error.name==='TimeoutError')throw Object.assign(new Error(`${provider} search timed out. Try again.`),{status:504});throw error}
      finally{clearTimeout(timeout)}
    },
    async geocode(query){const text=String(query||'').trim().slice(0,160);if(text.length<3)throw Object.assign(new Error('Enter an address, landmark or locality.'),{status:400});return geocode(text)},
    async suggestLocalities(query,signal){return suggestLocalities(query,signal)},
    async suggestGyms(query,signal){return suggestGyms(query,signal)},
    async reverseGeocode(latitude,longitude,accuracyMeters){return reverseGeocode(latitude,longitude,accuracyMeters)},
    async roadDistance(origin,destination){
      if(!apiKey)throw Object.assign(new Error('Road distance requires the server-side Google Maps Demo Key.'),{status:503});
      for(const point of [origin,destination])if(!point||!validPoint(point.latitude,point.longitude))throw Object.assign(new Error('Valid origin and gym coordinates are required.'),{status:400});
      let response;try{response=await fetchImpl(googleRoutesUrl,{method:'POST',headers:{'content-type':'application/json','X-Goog-Api-Key':apiKey,'X-Goog-FieldMask':'routes.distanceMeters,routes.duration'},body:JSON.stringify({origin:{location:{latLng:{latitude:origin.latitude,longitude:origin.longitude}}},destination:{location:{latLng:{latitude:destination.latitude,longitude:destination.longitude}}},travelMode:'DRIVE',routingPreference:'TRAFFIC_UNAWARE'})})}catch{throw Object.assign(new Error('Google Routes could not be reached. Try again shortly.'),{status:502})}
      if(response.status===429)throw Object.assign(new Error('The Google Maps Demo Key daily route limit may have been reached.'),{status:429});
      if(!response.ok)throw Object.assign(new Error(response.status===403?'Google Routes rejected this key. Allow Routes API for the Maps Demo Key and restart FitSpark.':'Google Routes could not calculate this route.'),{status:502});
      const route=(await response.json()).routes?.[0];if(!route||!Number.isFinite(route.distanceMeters))throw Object.assign(new Error('No road route is available for this gym.'),{status:404});
      return {distanceKm:route.distanceMeters/1000,duration:route.duration||null,mode:'driving'};
    }
  };
}
