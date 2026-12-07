import { calendarView, localDate, scheduleWeek, shiftDate, weekdays, weekOf } from './workout-calendar.mjs';
import { assessReadiness, readinessFields, trainingGuidance } from './training-guidance.mjs';
import { rankExerciseVideo, publisherTieBreak, videoConfidenceOrder } from './exercise-video-relevance.mjs';
import { homeCategories, homeEquipment, homeExerciseAllowed, selectHomeExercises } from '../../apps/web/src/lib/home-workout.mjs';
import http from 'node:http';
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createYouTubeVideoFinder, discoveryMatch, exerciseVideoSearchQuery, exerciseVideoDurationRange, exerciseVideoMatchScore, hasFunctionalVideoReview, youtubeDurationSeconds } from './exercise-videos.mjs';

import { createGymPlaceSearch } from './gym-places.mjs';
import { catalogIdentities, createExerciseSearch } from './exercise-search.mjs';
import { canonicalExerciseKey, canonicalExerciseList, canonicalExerciseName } from '../../apps/web/src/lib/exercise-identity.mjs';

const scrypt = promisify(scryptCb);
const root = fileURLToPath(new URL('../../', import.meta.url));
const webRoot = join(root, 'apps', 'web');
const production = process.env.NODE_ENV === 'production';
const dataDir = process.env.FITSPARK_DATA_DIR || join(root, 'data');
const nativeOrigins = new Set(['https://localhost', 'capacitor://localhost']);
const nativeEnabled = production && process.env.FITSPARK_NATIVE_CLIENTS === '1';
const appRoot = join(webRoot, 'dist');
const serveBuiltWeb = production || process.env.FITSPARK_SERVE_WEB === '1';
const storePath = join(dataDir, 'dev-store.json');
const exerciseVideoDbPath = join(dataDir, 'exercise-video-db.json');
const youtubeQuotaPath = join(dataDir, 'youtube-quota.json');
const port = Number(process.env.PORT || 4173);
const host = production ? (process.env.FITSPARK_BIND_HOST || '0.0.0.0') : '127.0.0.1';
const sessionDays = 14;
const sessionsCookie = 'fitspark_session';
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json' };
let store = { users: [], sessions: [] };
let exerciseCatalog = [];
let exerciseIdentities = new Map();
let searchExercises = createExerciseSearch([]);
let activeExerciseCatalog = [];
let catalogScenario = null;
const archivedExerciseIds = new Set();
const exercisesByName = new Map();
const exercisesById = new Map();
let exerciseVideoDb = { byName: {}, byCanonicalId: {} };
let archivedVideoCandidates = {};
let functionalResearch = new Map();
let youtubeQuota = { day: new Date().toISOString().slice(0,10), searchRequests: 0 };
let persistChain = Promise.resolve();
let exerciseVideoPersistChain = Promise.resolve();
let youtubeQuotaPersistChain = Promise.resolve();
const failCounts = new Map();
function recentLoginFailures(ip) {
  const record = failCounts.get(ip);
  if (record?.expiresAt > Date.now()) return record.count;
  failCounts.delete(ip);
  return 0;
}
if(!production && process.env.FITSPARK_DISABLE_LOCAL_ENV!=='1'){
  try{const config=await readFile(join(root,'services','api','.env'),'utf8');for(const line of config.split(/\r?\n/)){const match=line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);if(match&&(!Object.hasOwn(process.env,match[1])||!process.env[match[1]]))process.env[match[1]]=match[2].replace(/^['"]|['"]$/g,'')}}catch(e){if(e.code!=='ENOENT')throw e}
}
const exerciseVideoFinder = createYouTubeVideoFinder({
  apiKey: process.env.FITSPARK_YOUTUBE_API_KEY || '',
  baseUrl: process.env.FITSPARK_YOUTUBE_API_BASE || 'https://www.googleapis.com/youtube/v3',
  beforeSearch: reserveYouTubeSearch,
  trustedChannelIds: (process.env.FITSPARK_TRUSTED_YOUTUBE_CHANNEL_IDS||'').split(',')
});
const exerciseVideoPilotNames=['Arm Circles – Forward','Shoulder Rotations','Shoulder Shrugs','Wall Slides','Wrist Circles','Sumo Deadlift','Decline Barbell Bench Press','Alternating Jump Lunges','Cossack Squat','Box Jumps','Couch Stretch','Wrist Extensor Stretch','Wrist Flexor Stretch','Prayer Stretch','Forearm Stretch'];
const exerciseVideoPilotDefaults={'Arm Circles – Forward':'Gred163j8U4','Shoulder Rotations':'VbtcHtJartc','Shoulder Shrugs':'CaICnGnZ7NY','Wall Slides':'GAb2-Rspfus','Wrist Circles':'20Y-W5fHPEM','Sumo Deadlift':'e7oLkRlT2CQ','Decline Barbell Bench Press':'XP-Gc02eUFI','Alternating Jump Lunges':'FyxFYIV8wKU','Cossack Squat':'pJzSDpcehuQ','Box Jumps':'Z9Vw6MxOHP8','Couch Stretch':'B3rOeBLqlF4','Wrist Extensor Stretch':'_uINTR_7X-g','Wrist Flexor Stretch':'HMEg5VIPrOQ','Prayer Stretch':'yIby7iIVL4k','Forearm Stretch':'bz3f0nqhQpY'};
const exerciseVideoReviewKeys=['exactExerciseMatch','equipmentVariation','durationAppropriate','humanInstructor','professionalInstructor','notAIGenerated','notShortForm','instructorFaceVisible','bodyMovementVisible','spokenEnglish','backgroundMusic','noPromotionalContent','technique','audioVisualQuality','embedPlayback'];
const gymOsmSnapshot=JSON.parse(await readFile(join(webRoot,'public','data','bengaluru-gyms-osm.json'),'utf8'));
const gymOsmLocalities=JSON.parse(await readFile(join(webRoot,'public','data','bengaluru-localities-osm.json'),'utf8')).areas;
const gymPlaceSearch=createGymPlaceSearch({osmSnapshot:gymOsmSnapshot,osmLocalities:gymOsmLocalities,overpassFallback:'https://overpass.private.coffee/api/interpreter',diagnose:details=>{if(production)console.warn('Gym provider request failed',JSON.stringify(details));},apiKey:process.env.FITSPARK_GOOGLE_PLACES_SERVER_KEY||'',googleUrl:process.env.FITSPARK_GOOGLE_PLACES_API_BASE||undefined,googleRoutesUrl:process.env.FITSPARK_GOOGLE_ROUTES_API_BASE||undefined,nominatimUrl:process.env.FITSPARK_NOMINATIM_SEARCH_BASE||undefined,nominatimReverseUrl:process.env.FITSPARK_NOMINATIM_REVERSE_BASE||undefined,photonUrl:process.env.FITSPARK_PHOTON_API_BASE||undefined});
const gymSearchLimits=new Map();
const youtubeDailySearchLimit=80;
function youtubeQuotaDay(date=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

async function reserveYouTubeSearch() {
  const day = youtubeQuotaDay();
  if (youtubeQuota.day !== day) youtubeQuota = { day, searchRequests: 0 };
  if (youtubeQuota.searchRequests >= youtubeDailySearchLimit) {
    throw Object.assign(new Error('Today’s FitSpark search budget is used. It resets at midnight Pacific Time.'), { status: 429 });
  }
  youtubeQuota.searchRequests++;
  await persistYoutubeQuota();
}

const database = production ? await openAccountStore() : null;

async function openAccountStore() {
  if (!process.env.DATABASE_URL) throw new Error('Production requires DATABASE_URL.');
  const { Pool } = await import('pg');
  const connection = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) throw new Error('Use a PostgreSQL database URL.');
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) connection.searchParams.delete(key);
  const pool = new Pool({
    connectionString: connection.href, ssl: { rejectUnauthorized: true },
    max: 2, connectionTimeoutMillis: 15000
  });
  pool.on('error', error => console.error('Idle database connection closed:', error.code));
  await pool.query('CREATE TABLE IF NOT EXISTS fitspark_account_store (id integer PRIMARY KEY CHECK (id = 1), revision bigint NOT NULL, state jsonb NOT NULL)');
  await pool.query('INSERT INTO fitspark_account_store VALUES (1, 0, $1::jsonb) ON CONFLICT DO NOTHING', [JSON.stringify(store)]);
  const { rows: [row] } = await pool.query('SELECT state, revision FROM fitspark_account_store WHERE id = 1');
  let revision = row.revision;
  return {
    state: row.state,
    async save(snapshot) {
      const result = await pool.query('UPDATE fitspark_account_store SET state = $1::jsonb, revision = revision + 1 WHERE id = 1 AND revision = $2 RETURNING revision', [snapshot, revision]);
      if (result.rowCount !== 1) throw new Error('Another FitSpark process changed the account store.');
      revision = result.rows[0].revision;
    }
  };
}

async function loadStore() {
  await mkdir(dataDir, { recursive: true });
  if (database) store = database.state;
  else try { const parsed = JSON.parse(await readFile(storePath, 'utf8')); store = { users: parsed.users || [], sessions: parsed.sessions || [] }; }
  catch (e) { if (e.code !== 'ENOENT') throw e; await persist(); }
  const now = Date.now();
  const active = store.sessions.filter(s => Date.parse(s.expiresAt) > now);
  if (active.length !== store.sessions.length) { store.sessions = active; await persist(); }
  try { exerciseCatalog=JSON.parse(await readFile(join(root,'services','api','exercise-catalog.json'),'utf8')); }
  catch (e) { console.error('Exercise catalog could not be loaded:',e.message); exerciseCatalog=[]; }
  exerciseIdentities = catalogIdentities(exerciseCatalog);
  for (const exercise of exerciseCatalog) {
    const key = exerciseVideoKey(exercise.name);
    if (!exercisesByName.has(key)) exercisesByName.set(key, []);
    exercisesByName.get(key).push(exercise);
    exercisesById.set(exercise.id, exercise);
  }
  try { const parsed=JSON.parse(await readFile(exerciseVideoDbPath,'utf8'));exerciseVideoDb={byName:parsed.byName||{},equivalenceReviews:parsed.equivalenceReviews||[],...(parsed.byCanonicalId ? {byCanonicalId:parsed.byCanonicalId} : {}),
    ...(parsed.provisionalByCanonicalId ? {provisionalByCanonicalId:parsed.provisionalByCanonicalId} : {})}; }
  catch(e){if(e.code!=='ENOENT')throw e;await persistExerciseVideoDb();}
  try { const parsed=JSON.parse(await readFile(youtubeQuotaPath,'utf8'));if(parsed.day===youtubeQuotaDay())youtubeQuota={day:parsed.day,searchRequests:Number(parsed.searchRequests)||0}; }
  catch(e){if(e.code!=='ENOENT')throw e;}
  try { archivedVideoCandidates = JSON.parse(await readFile(join(dataDir, 'exercise-video-archive.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  try {
    const report = JSON.parse(await readFile(join(root, 'reports', 'exercise-video-phase10.json'), 'utf8'));
    functionalResearch = new Map(report.remaining.map(row => [row.id, row]));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Saved video research could not be loaded:', error.message);
  }
  let videoDbChanged=false;
  for(const item of exerciseCatalog){const key=exerciseVideoKey(item.name);if(!exerciseVideoDb.byName[key]){const context=exerciseVideoContext(item.name);exerciseVideoDb.byName[key]={exerciseName:item.name,exerciseId:context.exerciseIds[0]||item.id,exerciseIds:context.exerciseIds,exerciseCategory:context.category,equipmentGroup:context.equipmentGroup,exercisePhases:context.phases,phaseDurationMinSeconds:context.durationMinSeconds,phaseDurationMaxSeconds:context.durationMaxSeconds,candidateVideos:[],contentReview:Object.fromEntries(exerciseVideoReviewKeys.map(name=>[name,'pending'])),verificationStatus:'missing',approvalStatus:'missing',embeddingAvailabilityStatus:'not-checked',metadataVerified:false,reviewedBy:null,reviewedAt:null,lastVerificationDate:null,rejectionReason:null};videoDbChanged=true}}
  for(const record of Object.values(exerciseVideoDb.byName)){
    const seconds=Number.isFinite(record.durationSeconds)?record.durationSeconds:youtubeDurationSeconds(record.duration);
    const videoContext=exerciseVideoContext(record.exerciseName||''),durationMax=videoContext.durationMaxSeconds;
    if(record.durationSeconds!==seconds){record.durationSeconds=seconds;videoDbChanged=true}
    if(!record.exerciseIds?.length){record.exerciseIds=videoContext.exerciseIds;record.exerciseId=record.exerciseId||videoContext.exerciseIds[0]||null;videoDbChanged=true}
    if(record.exerciseCategory!==videoContext.category){record.exerciseCategory=videoContext.category;videoDbChanged=true}
    if(record.equipmentGroup!==videoContext.equipmentGroup){record.equipmentGroup=videoContext.equipmentGroup;videoDbChanged=true}
    if(!record.exercisePhases?.length||record.phaseDurationMaxSeconds!==durationMax){record.exercisePhases=videoContext.phases;record.phaseDurationMaxSeconds=durationMax;videoDbChanged=true}
    const contentChecks=exerciseVideoReviewKeys;
    if(!record.candidateVideos){record.candidateVideos=record.videoId?[{videoId:record.videoId,title:record.videoTitle||'',channel:record.source||'',channelId:record.channelId||null,definition:record.definition||null,duration:record.duration||null,durationSeconds:seconds,thumbnail:record.thumbnailUrl||null,watchUrl:record.videoUrl||null,embedUrl:record.embedUrl||null,embeddingAvailable:record.embeddingAvailabilityStatus==='available',metadataMatchScore:null,contentReviewStatus:'pending-manual-review',narrationVerificationStatus:'pending',backgroundMusicVerificationStatus:'pending',techniqueReviewStatus:'pending',instructionalQualityScore:null}]:[];videoDbChanged=true}
    if(!record.contentReview){record.contentReview=Object.fromEntries(contentChecks.map(key=>[key,'pending']));videoDbChanged=true}
    else for(const check of contentChecks)if(!record.contentReview[check]){record.contentReview[check]='pending';videoDbChanged=true}
    if (!Object.hasOwn(record, 'currentVideo')) {
      record.currentVideo = existingExerciseVideo(record);
      videoDbChanged = true;
    }
    record.durationSeconds=seconds;record.approvalStatus=record.verificationStatus==='approved'?'approved':record.verificationStatus==='rejected'?'rejected':record.verificationStatus==='missing'?'missing':'pending-manual-review';
    record.videoLanguage=record.videoLanguage||null;record.metadataVerified=Boolean(record.videoId&&seconds!==null);record.embeddingAvailabilityStatus=record.embeddingAvailabilityStatus||'not-rechecked';record.instructionalQualityScore=Number.isFinite(record.instructionalQualityScore)?record.instructionalQualityScore:null;record.alternativeVideo=record.alternativeVideo||record.backupVideo||null;
  }
  if(videoDbChanged)await persistExerciseVideoDb();
  try {
    const migration = JSON.parse(await readFile(join(dataDir, 'exercise-catalog-finalization.json'), 'utf8'));
    if (migration.version !== 1 || !['A', 'B', 'C'].includes(migration.scenario)) throw new Error('Invalid exercise catalog migration.');
    catalogScenario = migration.scenario;
    for (const group of migration.archived) {
      for (const item of group.records) {
        if (exerciseIdentities.get(item.id)?.representative.id !== group.canonicalId) {
          throw new Error(`Invalid archived exercise mapping: ${item.id}`);
        }
        archivedExerciseIds.add(item.id);
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  activeExerciseCatalog = exerciseCatalog.filter(item => !archivedExerciseIds.has(item.id));
  searchExercises = createExerciseSearch(activeExerciseCatalog, exerciseIdentities);
}
function persist() {
  persistChain = persistChain.catch(() => {}).then(async () => {
    if (database) {
      try { await database.save(JSON.stringify(store)); }
      catch (error) {
        console.error('Account persistence failed. Restarting the API:', error.code || error.message);
        process.exit(1);
      }
      return;
    }
    const temp = `${storePath}.tmp`; await writeFile(temp, JSON.stringify(store, null, 2), { mode: 0o600 }); await rename(temp, storePath);
  });
  return persistChain;
}
function persistExerciseVideoDb(){
  exerciseVideoPersistChain=exerciseVideoPersistChain.catch(()=>{}).then(async()=>{await mkdir(dataDir,{recursive:true});const temp=`${exerciseVideoDbPath}.tmp`;await writeFile(temp,JSON.stringify(exerciseVideoDb,null,2),{mode:0o600});await rename(temp,exerciseVideoDbPath)});
  return exerciseVideoPersistChain;
}
function persistYoutubeQuota(){
  youtubeQuotaPersistChain=youtubeQuotaPersistChain.catch(()=>{}).then(async()=>{const temp=`${youtubeQuotaPath}.tmp`;await writeFile(temp,JSON.stringify(youtubeQuota),{mode:0o600});await rename(temp,youtubeQuotaPath)});
  return youtubeQuotaPersistChain;
}
const exerciseVideoKey=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function exerciseVideoContext(name,requestedPhase=''){
  const records=(exercisesByName.get(exerciseVideoKey(name)) || []),extraPhases=Array.isArray(requestedPhase)?requestedPhase:[requestedPhase],phases=[...new Set([...records.map(item=>item.phase),...extraPhases].filter(Boolean))],range=exerciseVideoDurationRange(phases);
  return {name,phases:range.phases,durationMinSeconds:range.minSeconds,durationMaxSeconds:range.maxSeconds,exerciseIds:records.map(item=>item.id),category:[...new Set(records.map(item=>item.category).filter(Boolean))].join(', '),equipmentGroup:[...new Set(records.map(item=>item.equipmentGroup).filter(value=>value&&value!=='Not specified in source'))].join(', '),targetMuscles:[...new Set(records.flatMap(item=>item.targetMuscles||[]))]};
}
function usableExerciseVideoCandidate(name,item,context,record){
  const length=youtubeDurationSeconds(item?.duration);
  const match = record ? exerciseVideoMatchScore(name,item?.title) : discoveryMatch(context,item?.title);
  return /^[\w-]{11}$/.test(item?.videoId || '')&&length>=context.durationMinSeconds&&length<=context.durationMaxSeconds&&item?.embeddingAvailable===true&&match>=.75&&!/(?:#shorts?\b|\bshorts?\b|\breels?\b|tiktok)/i.test(`${item?.title||''} ${item?.channel||''}`)&&!(record?.verificationStatus==='rejected'&&item?.videoId===record.videoId);
}
function exerciseVideoResponse(item, verificationStatus) {
  if (!/^[\w-]{11}$/.test(item?.videoId || '')) return null;
  const { videoId } = item;
  return {
    provider: 'youtube', videoId,
    title: item.videoTitle || item.title || '',
    channel: item.source || item.channel || '',
    duration: item.duration ?? null,
    durationSeconds: item.durationSeconds ?? youtubeDurationSeconds(item.duration),
    thumbnail: item.thumbnailUrl || item.thumbnail || null,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`,
    verificationStatus,
    lastValidationDate: item.metadataRetrievedAt || item.lastValidationDate || null
  };
}

function existingExerciseVideo(record) {
  const context = exerciseVideoContext(record.exerciseName);
  const approved = record.verificationStatus === 'approved'
    && exerciseVideoReviewKeys.every(key => record.contentReview?.[key] === 'verified')
    && record.durationSeconds >= 30 && record.durationSeconds <= context.durationMaxSeconds;
  if (approved && record.embeddingAvailabilityStatus === 'available') return exerciseVideoResponse(record, 'approved');
  const previousContext = { ...context, durationMaxSeconds: context.phases.some(phase => phase !== 'workout')
    ? context.durationMaxSeconds : 90 };
  const previousCandidates = record.candidateVideos.filter(item =>
    usableExerciseVideoCandidate(record.exerciseName, item, previousContext, record));
  const previous = previousCandidates.find(item => item.videoId === record.videoId);
  if (previous) return exerciseVideoResponse(previous, 'legacy');
  const exactStoredTitle = exerciseVideoKey(record.videoTitle) === exerciseVideoKey(record.exerciseName);
  if (exactStoredTitle && record.verificationStatus !== 'rejected' && record.embeddingAvailabilityStatus === 'available') {
    return exerciseVideoResponse(record, 'legacy');
  }
  return null;
}

// The unqualified figure-four catalog entries do not specify a posture.
// Their archived lead is the same seated clip that was restored on the
// explicit seated entry. The explicit lying variation has its own record.
const reviewedSharedDemonstrations = new Map([
  ['figure four stretch', { sourceName: 'Seated Figure-Four Stretch', videoId: 'zAzY9QZ2fT4' }]
]);

function sharedExerciseVideo(record) {
  const shared = reviewedSharedDemonstrations.get(exerciseVideoKey(record?.exerciseName));
  if (!shared || record.candidateReviews?.[shared.videoId]?.rejectionReason) return null;
  const source = sameExerciseVideoRecord(shared.sourceName);
  const video = [source?.currentVideo, ...(source?.previousDemonstrations || [])]
    .find(item => item?.videoId === shared.videoId && item.playbackVerifiedAt);
  if (!video || source.unavailableVideo?.videoId === shared.videoId) return null;
  const decision = source.candidateReviews?.[video.videoId]?.verificationStatus;
  return decision === 'legacy' || decision === 'approved' ? { ...video, verificationStatus: 'legacy' } : null;
}

function resolveExerciseVideo(record, phase) {
  const current = record?.currentVideo || sharedExerciseVideo(record);
  if (!current) return null;
  const max = exerciseVideoDurationRange(phase ? [phase] : record.exercisePhases).maxSeconds;
  if (current.verificationStatus === 'approved' && current.durationSeconds > max) {
    return { ...current, verificationStatus: 'legacy' };
  }
  return hasFunctionalVideoReview(current, record) ? { ...current, functionallyVerified: true } : current;
}

function primaryVideoForExercise(exercise, phase) {
  if (!exercise) return null;
  const identity = exerciseIdentities.get(exercise.id);
  const scoped = exerciseVideoDb.byCanonicalId?.[identity.representative.id];
  if (scoped?.currentVideo) return resolveExerciseVideo(scoped, phase);
  const names = [...new Set([identity.representative.name, ...identity.aliases])];
  const videos = names.map(name => resolveExerciseVideo(sameExerciseVideoRecord(name), phase)).filter(Boolean);
  const existing = videos.find(video => video.verificationStatus === 'approved') || videos[0];
  if (existing) return existing;
  const provisional = exerciseVideoDb.provisionalByCanonicalId?.[identity.representative.id];
  if (!provisional || names.some(name => sameExerciseVideoRecord(name)?.candidateReviews?.[provisional.videoId]?.verificationStatus === 'rejected')
    || scoped?.candidateReviews?.[provisional.videoId]?.verificationStatus === 'rejected') return null;
  return exerciseVideoResponse(provisional, 'provisional');
}

function guidedExercise(exercise) {
  if (!catalogScenario) return true;
  const video = primaryVideoForExercise(exercise, exercise.phase);
  if (!video) return catalogScenario === 'B' && !requiresVerifiedGuidance(exercise);
  if (video.verificationStatus === 'provisional') return false;
  return !requiresVerifiedGuidance(exercise) || video.functionallyVerified === true || video.verificationStatus === 'approved';
}

function requiresVerifiedGuidance(exercise) {
  return /\b(?:advanced|plyometric|jump\w*|explosive|jerk|snatch|clean|handstand|muscle up|deadlift|pistol squat|good morning|turkish get up|overhead squat|nordic|rehab\w*|post surgery|nerve glide|nerve floss|pregnan\w*)\b/
    .test(exerciseVideoKey(`${exercise.name} ${exercise.category} ${exercise.difficulty || ''}`));
}

function guidedExerciseForAssessment(exercise, assessment) {
  if (!guidedExercise(exercise)) return false;
  if (!catalogScenario || !assessment) return true;
  return assessment.seriousInjuries !== 'Yes'
    && (!/can.t catch|off fitness/i.test(assessment.fitnessLevel || '') || !requiresVerifiedGuidance(exercise))
    && (assessment.workoutLocation !== 'Home' || homeExerciseAllowed(exercise, assessment.equipment));
}

function stageExerciseVideoCandidates(record, discovered) {
  const candidates = new Map((record.candidateVideos || []).map(item => [item.videoId, item]));
  for (const item of discovered) {
    if (/^[\w-]{11}$/.test(item.videoId || '')) {
      candidates.set(item.videoId, item);
      if(record.unavailableCandidates)delete record.unavailableCandidates[item.videoId];
    }
  }
  record.candidateVideos = [...candidates.values()];
  record.lastVerificationDate = new Date().toISOString();
  if (!record.currentVideo && record.candidateVideos.some(item => !record.candidateReviews?.[item.videoId]?.rejectionReason)) {
    record.verificationStatus = 'pending-review';
    record.approvalStatus = 'pending-manual-review';
  }
}

async function discoverMissingExerciseVideos(){
  if(process.env.FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS!=='1'||!process.env.FITSPARK_YOUTUBE_API_KEY)return;
  const today=youtubeQuotaDay();if(youtubeQuota.day!==today)youtubeQuota={day:today,searchRequests:0};
  const priorities = videoReviewPriorities();
  const weight = name => {
    const priority = priorities.get(exerciseVideoKey(name));
    return (priority?.savedPlan || 0) * 11 + (priority?.generatedPlan || 0) + (priority?.homeWorkout || 0);
  };
  const names = [...exercisesByName.values()].map(([exercise]) => exercise.name)
    .sort((a,b) => weight(b)-weight(a) || a.localeCompare(b));
  for (const name of names) {
    if (youtubeQuota.searchRequests >= youtubeDailySearchLimit) break;
    const record = sameExerciseVideoRecord(name);
    if (resolveExerciseVideo(record) || pendingVideoCandidates(record).length || Date.parse(nextVideoSearchAt(record)) > Date.now()) continue;
    try {
      await researchVideoCandidates(record);
    } catch {
      console.warn('Exercise video research paused after a YouTube request failed.');
      return;
    }
  }
}
function archiveCandidatesFor(name) {
  const options = archivedVideoCandidates[exerciseVideoKey(name)];
  return Array.isArray(options) ? options : [];
}

function candidatesForReview(record) {
  const options = new Map(archiveCandidatesFor(record.exerciseName).map(item => [item.videoId, item]));
  for (const item of [...(record.previousDemonstrations || []), record.backupVideo, record.alternativeVideo]) {
    if (!item?.videoId || item.videoId === record.currentVideo?.videoId) continue;
    options.set(item.videoId, { ...item, ...options.get(item.videoId), archived: true,
      embeddingAvailable: Boolean(item.playbackVerifiedAt) || options.get(item.videoId)?.embeddingAvailable === true });
  }
  for (const candidate of record.candidateVideos) {
    options.set(candidate.videoId, { ...options.get(candidate.videoId), ...candidate });
  }
  return [...options.values()].map(item=>hasFreshVideoMetadata(record.unavailableCandidates?.[item.videoId])
    ? {...item,metadataUnavailable:true} : item);
}

function pendingVideoCandidates(record) {
  return candidatesForReview(record).filter(item => item.videoId !== record.currentVideo?.videoId
    && !record.candidateReviews?.[item.videoId] && !['unavailable', 'player-error'].includes(item.playbackStatus)
    && !hasFreshVideoMetadata(record.unavailableCandidates?.[item.videoId])
    && (!item.archived || item.embeddingAvailable === true))
    .sort((a,b)=>videoReviewPriority(record,b)-videoReviewPriority(record,a));
}

const functionalReviewChecks = ['exactExerciseMatch', 'equipmentVariation', 'humanInstructor', 'notAIGenerated',
  'notShortForm', 'bodyMovementVisible', 'technique', 'embedPlayback', 'integrationPermitted'];
const decisionCheckKeys = [...new Set([...exerciseVideoReviewKeys, ...functionalReviewChecks])];

function functionalReviewTarget(identity) {
  const exercise = identity.representative;
  const records = identity.aliases.map(sameExerciseVideoRecord).filter(Boolean);
  const shared = records.find(item => exercisesByName.get(exerciseVideoKey(item.exerciseName))
    .every(match => exerciseIdentities.get(match.id) === identity));
  const scoped = !shared;
  const record = shared || exerciseVideoDb.byCanonicalId?.[exercise.id] || {
    exerciseName: exercise.name, exerciseId: exercise.id, exercisePhases: [exercise.phase],
    phaseDurationMaxSeconds: exerciseVideoDurationRange([exercise.phase]).maxSeconds, candidateVideos: []
  };
  return { record, scoped, records: scoped ? [...records, record] : records };
}

function persistFunctionalTarget(identity, target) {
  if (!target?.scoped) return;
  exerciseVideoDb.byCanonicalId ??= {};
  exerciseVideoDb.byCanonicalId[identity.representative.id] = target.record;
}

function functionalReviewEntry(identity) {
  const exercise = identity.representative;
  const primary = primaryVideoForExercise(exercise);
  if (primary && primary.verificationStatus !== 'provisional') return null;
  const { record, records, scoped } = functionalReviewTarget(identity);
  const candidates = new Map();
  const add = (candidate, score) => {
    const videoId = candidate.videoId || candidate.id;
    if (!/^[\w-]{11}$/.test(videoId || '')
      || /#shorts?\b|\breels?\b/i.test(candidate.title || '')
      || candidate.automatedEvidence === 'Short/Reel label'
      || candidate.automatedEvidence === 'Failed current public/embed metadata'
      || records.some(item => item.candidateReviews?.[videoId])) return;
    const existing = candidates.get(videoId);
    if (existing && existing.score >= score) {
      existing.description ||= candidate.description;
      existing.evidence ||= candidate.phase10Evidence || candidate.automatedEvidence;
      return;
    }
    candidates.set(videoId, {
      videoId, score, title: candidate.title, description: candidate.description || existing?.description, channel: candidate.channel || (candidate.source === 'sitemap' ? 'Rehab My Patient' : candidate.source) || '',
      watchUrl: 'https://www.youtube.com/watch?v=' + videoId,
      embedUrl: 'https://www.youtube-nocookie.com/embed/' + videoId + '?rel=0&playsinline=1',
      evidence: candidate.phase10Evidence || candidate.automatedEvidence || existing?.evidence || '',
      checks: record?.reviewDrafts?.[videoId] || {},
      freshLegacyMetadata: record.candidateVideos.some(item => item.videoId === videoId && item.legacyRecovery && hasFreshVideoMetadata(item))
    });
  };
  if (primary) add(exerciseVideoDb.provisionalByCanonicalId[exercise.id], 50);
  const research = functionalResearch.get(exercise.id);
  for (const candidate of research?.discovered || []) add(candidate, candidate.score === 1 ? 30 : 10);
  for (const candidate of research?.leads || []) add(candidate, candidate.automatedEvidence?.startsWith('Embed advanced') ? 28 : 15);
  for (const item of records) {
    for (const candidate of candidatesForReview(item)) {
      if (!candidate.metadataUnavailable) add(candidate, 20 + videoReviewPriority(item, candidate)
        + Number(candidate.legacyRecovery && hasFreshVideoMetadata(candidate) && item === record) * 40);
    }
  }
  return { id: exercise.id, name: exercise.name, reviewName: record.exerciseName, equipment: exercise.equipmentGroup,
    scopeLabel: scoped ? [exercise.equipmentGroup, exercise.section, exercise.id].filter(Boolean).join(' · ') : null,
    description: exercise.description, instructions: exercise.instructions, aliases: identity.aliases,
    candidates: [...candidates.values()].map(({ description, ...candidate }) => ({
      ...candidate, ...rankExerciseVideo(exercise, identity.aliases, { ...candidate, description })
    })).sort((a, b) => videoConfidenceOrder.indexOf(a.confidence) - videoConfidenceOrder.indexOf(b.confidence)
      || Number(b.exactTitle) - Number(a.exactTitle)
      || publisherTieBreak(b.channel) - publisherTieBreak(a.channel) || b.score - a.score) };
}

function videoReviewPriority(record, candidate) {
  const evidence = reliableVideoReviewChecks(record, candidate);
  return Number(evidence.durationAppropriate === true)*4 + Number(evidence.embedPlayback === true)*3
    + Number(candidate.sourcePriority === 'suggested-fitness-education-source')*3
    + Number(candidate.instructionalTitleCue === true) + (candidate.metadataMatchScore || 0);
}

function reliableVideoReviewChecks(record, candidate) {
  const inferred = {};
  const duration = candidate.durationSeconds;
  if (Number.isFinite(duration)) inferred.durationAppropriate = duration >= 30 && duration <= record.phaseDurationMaxSeconds;
  if (candidate.playbackStatus === 'playing' || candidate.playbackVerifiedAt) inferred.embedPlayback = true;
  if (candidate.playbackStatus === 'unavailable') inferred.embedPlayback = false;
  const movement = exercisesByName.get(exerciseVideoKey(record.exerciseName))?.[0];
  const aliases = exerciseIdentities.get(movement?.id)?.aliases || [];
  for (const name of aliases) {
    const review = sameExerciseVideoRecord(name)?.candidateReviews?.[candidate.videoId];
    if (!['legacy','approved'].includes(review?.verificationStatus)) continue;
    for (const key of ['exactExerciseMatch','equipmentVariation','technique','embedPlayback']) {
      if (review.checks?.[key] === true && inferred[key] === undefined) inferred[key] = true;
    }
  }
  return inferred;
}

function videoSearchContext(record) {
  return { ...exerciseVideoContext(record.exerciseName),
    searchStrategy: record.lastSearchAt && record.lastSearchStrategy !== 'instructional' ? 'instructional' : 'standard',
    excludedVideoIds: Object.entries(record.candidateReviews || {}).filter(([,review])=>review.rejectionReason).map(([id])=>id).sort()
  };
}

async function researchVideoCandidates(record) {
  const context = videoSearchContext(record);
  const found = await exerciseVideoFinder.find([context]);
  stageExerciseVideoCandidates(record, found.candidates[record.exerciseName] || []);
  record.lastSearchAt = new Date().toISOString();
  record.lastSearchStrategy = context.searchStrategy;
  await persistExerciseVideoDb();
}

function sameExerciseVideoRecord(name) {
  const key = exerciseVideoKey(name);
  return Object.hasOwn(exerciseVideoDb.byName, key) ? exerciseVideoDb.byName[key] : null;
}
function hasFreshVideoMetadata(record){const checked=Date.parse(record?.metadataRetrievedAt||'');return Number.isFinite(checked)&&Date.now()-checked<=30*86400000&&checked<=Date.now()}
function videoReviewAllowed(req){
  const expected=process.env.FITSPARK_VIDEO_REVIEW_TOKEN||'',provided=req.headers['x-fitspark-review-token']||'';
  if(!expected||typeof provided!=='string')return false;
  const a=Buffer.from(expected),b=Buffer.from(provided);return a.length===b.length&&timingSafeEqual(a,b);
}
const hash = value => createHash('sha256').update(value).digest('hex');
function normalizeAssessment(a){
  if(!a||typeof a!=='object')return null;
  const legacyHeight=Number.isInteger(a.heightFeet)&&Number.isInteger(a.heightInches)?Math.round((a.heightFeet*12+a.heightInches)*2.54*10)/10:null;
  return {...a,
    heightCm:Number.isFinite(a.heightCm)?a.heightCm:(legacyHeight??0),
    workoutDays:Array.isArray(a.workoutDays)?a.workoutDays:[],
    workoutLocation:a.workoutLocation==='Gym'?'Gym':'Home',
    workoutDurationMinutes:[20,30,45,60].includes(a.workoutDurationMinutes)?a.workoutDurationMinutes:30,
    equipment:Array.isArray(a.equipment)?a.equipment.filter(x=>typeof x==='string'):[],
    dietaryPreference:['Vegetarian','Non-vegetarian','Vegan','No preference'].includes(a.dietaryPreference)?a.dietaryPreference:'No preference',
    restrictions:typeof a.restrictions==='string'?a.restrictions:''
  };
}
const safeUser = u => ({ id:u.id, fullName:u.fullName, email:u.email, createdAt:u.createdAt, profile:u.profile || {}, assessment:normalizeAssessment(u.assessment) });
function send(res, status, data, headers={}) { res.writeHead(status, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff', 'content-security-policy':"default-src 'self'; img-src 'self' data: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'", ...headers }); res.end(JSON.stringify(data)); }
function cookie(value, maxAge) { return `${sessionsCookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.NODE_ENV==='production'?'; Secure':''}`; }
function sessionToken(req) {
  if (nativeEnabled && nativeOrigins.has(req.headers.origin)) {
    return /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1];
  }
  return /(?:^|;\s*)fitspark_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
}
async function body(req) {
  let raw=''; for await (const chunk of req) { raw += chunk; if (raw.length > 32_768) throw Object.assign(new Error('Request too large'), {status:413}); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('Body must be valid JSON'), {status:400}); }
}
function checkOrigin(req) {
  const origin=req.headers.origin; if (!origin) return true;
  if (nativeEnabled && nativeOrigins.has(origin)) return true;
  try {
    const parsed=new URL(origin);
    if(parsed.host===req.headers.host&&(!production||parsed.protocol==='https:'))return true;
    if(process.env.NODE_ENV!=='production'){
      const configured=(process.env.FITSPARK_DEV_ORIGINS||'http://localhost:5173,http://127.0.0.1:5173').split(',').map(x=>x.trim()).filter(Boolean);
      return configured.includes(parsed.origin);
    }
    return false;
  } catch { return false; }
}
function emailValid(s) { return typeof s==='string' && s.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
async function authenticated(req) {
  const raw=sessionToken(req); if (!raw) return null;
  const tokenHash=hash(raw); const session=store.sessions.find(s=>s.tokenHash===tokenHash && Date.parse(s.expiresAt)>Date.now());
  if (!session) return null; return store.users.find(u=>u.id===session.userId) || null;
}
function newId() { return randomBytes(16).toString('hex'); }
function validDate(value) { if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(`${value}T00:00:00Z`);return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value; }
async function createSession(user, req, res) {
  const token=randomBytes(32).toString('base64url'); const expiresAt=new Date(Date.now()+sessionDays*86400000).toISOString();
  store.sessions.push({ tokenHash:hash(token), userId:user.id, expiresAt }); await persist();
  if (nativeEnabled && nativeOrigins.has(req.headers.origin) && req.headers['x-fitspark-native'] === '1') return { sessionToken: token };
  res.setHeader('set-cookie', cookie(token, sessionDays*86400));
  return {};
}
function validateProfile(v) {
  const errors={};
  if (v.fullName!==undefined && (typeof v.fullName!=='string'||v.fullName.trim().length<2||v.fullName.trim().length>80)) errors.fullName='Enter a name between 2 and 80 characters.';
  if (v.dateOfBirth!==undefined && v.dateOfBirth!=='' && (!/^\d{4}-\d{2}-\d{2}$/.test(v.dateOfBirth)||Date.parse(v.dateOfBirth)>=Date.now())) errors.dateOfBirth='Enter a valid date in the past.';
  for(const field of ['heightCm','weightKg']) if(v[field]!==undefined&&v[field]!==null&&v[field]!==''&&(!Number.isFinite(Number(v[field]))||Number(v[field])<20||Number(v[field])>350)) errors[field]='Enter a valid measurement.';
  return errors;
}
const assessmentOptions={
  gender:['Male','Female'], bodyType:['Lean','Athletic','Average','Overweight','Obese'], goal:['Lose weight','Gain Muscle','Stay Fit'],
  fitnessLevel:["I can't catch my breath if I climb a flight of stairs","I've been off fitness for last 6 months","I know I'm fit but have been fitter","Believe me, I am really fit"],
  squatCount:['0','1-5','6-15','>15'], repetitionCount:['0','1-5','6-10','>10'], injury:['Yes','No']
};
function assessmentErrors(v) {
  const e={};
  if(v.gender!==''&&v.gender!==null&&!assessmentOptions.gender.includes(v.gender))e.gender='Choose one of the listed options.';
  if(!Number.isInteger(v.age)||v.age<10||v.age>100)e.age='Enter your age.';
  if(!Number.isFinite(v.weightKg)||v.weightKg<20||v.weightKg>350)e.weightKg='Enter your weight in kilograms.';
  if(!Number.isFinite(v.heightCm)||v.heightCm<90||v.heightCm>250)e.heightCm='Enter a height from 90 to 250 cm.';
  for(const field of ['bodyType','goal','fitnessLevel','squatCount','pushupCount','pullupCount','seriousInjuries']){
    const allowed=field==='squatCount'?assessmentOptions.squatCount:field.endsWith('Count')?assessmentOptions.repetitionCount:field==='seriousInjuries'?assessmentOptions.injury:assessmentOptions[field];
    if(!allowed?.includes(v[field]))e[field]='Choose one of the listed options.';
  }
  const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  if(!Array.isArray(v.workoutDays)||v.workoutDays.length<3||v.workoutDays.length>6||new Set(v.workoutDays).size!==v.workoutDays.length||v.workoutDays.some(d=>!days.includes(d)))e.workoutDays='Please select 3 to 6 days.';
  if(!['Home','Gym'].includes(v.workoutLocation))e.workoutLocation='Choose home or gym training.';
  if(![20,30,45,60].includes(v.workoutDurationMinutes))e.workoutDurationMinutes='Choose a workout duration.';
  if(!Array.isArray(v.equipment)||v.equipment.length>12||v.equipment.some(x=>typeof x!=='string'||x.length>40))e.equipment='Choose valid equipment options.';
  if(!['Vegetarian','Non-vegetarian','Vegan','No preference'].includes(v.dietaryPreference))e.dietaryPreference='Choose a dietary preference.';
  if(typeof v.restrictions!=='string'||v.restrictions.length>240)e.restrictions='Food preferences must be under 240 characters.';
  return e;
}
function currentTrainingGuidance(user) {
  if (user.assessment?.seriousInjuries === 'Yes') return { action:'recover', reason:'FitSpark needs qualified guidance before suggesting training changes for your reported injury.' };
  const recent = user.readinessCheckIns?.at(-1);
  const now = Date.now();
  const age = now - Date.parse(recent?.updatedAt);
  const calendarDistance = Math.abs(now - Date.parse(`${recent?.date}T12:00:00Z`));
  const readiness = age >= 0 && age < 24 * 3600000 && calendarDistance < 36 * 3600000 ? recent : null;
  return trainingGuidance(user.workoutHistory, readiness, {now});
}
function workoutContext(req, user) {
  const requested = new URL(req.url,'http://localhost').searchParams.get('tz');
  let timeZone = user.workoutTimeZone || 'UTC';
  if (typeof requested === 'string' && requested.length <= 100) {
    try { timeZone = new Intl.DateTimeFormat('en', {timeZone:requested}).resolvedOptions().timeZone; } catch {}
  }
  const now = new Date();
  const today = localDate(now,timeZone);
  return {now,timeZone,today,currentWeek:weekOf(today)};
}
function storedSchedule(user, context, weekStart = context.currentWeek) {
  user.workoutWeeks ||= {};
  if (!user.workoutWeeks[weekStart] && weekStart === context.currentWeek) {
    user.workoutWeeks[weekStart] = scheduleWeek(user.plan,weekStart,context.timeZone);
  }
  return user.workoutWeeks[weekStart];
}
function viewSchedule(user, plan, context) {
  return calendarView(plan,user.workoutHistory || [],context.today);
}
function buildPlan(user) {
  const a=user.assessment;if(!a)return null;
  const currentWeek=Number(user.plan?.weekNumber??(user.plan?1:0));
  const weekNumber=Math.max(1,currentWeek+1);
  const progressionBlock=Math.ceil(weekNumber/2);
  const previousBlock=Number(user.plan?.progressionBlock??Math.ceil(Number(user.plan?.weekNumber||1)/2));
  const previousDays=new Map((user.plan?.days||[]).map(day=>[day.day,day]));
  const week=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const focuses={
    'Lose weight':['Full-body conditioning','Lower-body strength','Core & cardio','Upper-body circuit','Mobility & steady movement','Full-body conditioning'],
    'Gain Muscle':['Chest & Back','Legs','Shoulders & Arms','Upper Body','Lower Body','Full Body Strength'],
    'Stay Fit':['Full-body strength','Cardio & core','Mobility & recovery','Upper-body strength','Legs & glutes','Full-body movement']
  }[a.goal]||['Full-body foundations','Upper body','Lower body','Mobility'];
  const catalog=activeExerciseCatalog.filter(item => guidedExerciseForAssessment(item, a));
  const pools={
    'Chest & Back':['Chest & Back','Upper Body'], 'Lower Body':['Lower Body','Legs'], Legs:['Legs','Lower Body'],
    'Shoulders & Arms':['Shoulders & Arms','Upper Body'], 'Upper Body':['Upper Body','Chest & Back'],
    'Full Body':['Upper Body','Lower Body','Chest & Back','Shoulders & Arms','Legs']
  };
  const homeCompatible=x=>{
    if(a.workoutLocation==='Gym')return true;
    if(catalogScenario)return a.workoutLocation === 'Home' || homeExerciseAllowed(x, a.equipment);
    const name=x.name.toLowerCase(),gear=a.equipment||[];
    if(/barbell|cable|smith|machine|leg press|pec deck|lat pulldown|elliptical/.test(name))return false;
    if(/dumbbell/.test(name)&&!gear.some(g=>/dumbbell/i.test(g)))return false;
    if(/resistance band|banded|band pull|band face/.test(name)&&!gear.some(g=>/band/i.test(g)))return false;
    if(/pull-up bar|hanging|chin-up/.test(name)&&!gear.some(g=>/pull-up/i.test(g)))return false;
    if(/chair dip|chair squat|bench dip|bench press/.test(name)&&!gear.some(g=>/chair|bench/i.test(g)))return false;
    if(/inverted row|doorway row/.test(name)&&!gear.some(g=>/pull-up|other household/i.test(g)))return false;
    return /bodyweight|push-up|squat|lunge|plank|bridge|raise|hold|march|step-up|crunch|burpee|mountain climber|bear crawl|donkey kick|fire hydrant|calf raise|hinge|glute|wall sit|hip thrust|good morning|dead bug|bird dog|cat-cow|stretch|arm circle|shoulder roll|mobility|superman|snow angel|inverted row|doorway row|chair dip|floor press/i.test(name);
  };
  const pick=(phase,focus,count,seed,previous=[])=>{
    const relevant=(pools[focus]||['Upper Body','Lower Body']).flatMap(c=>catalog.filter(x=>x.category===c&&x.phase===phase&&homeCompatible(x)));
    const common=catalog.filter(x=>x.phase===phase&&homeCompatible(x));
    const list=phase==='workout'?[...new Set(relevant)]:[...new Set([...relevant,...common])];
    const unique=[...new Map(list.map(x=>[canonicalExerciseKey(x.name),x])).values()];
    if(!unique.length)return [];
    const eligible = new Set(unique.map(item => canonicalExerciseKey(item.name)));
    previous=canonicalExerciseList(previous).filter(name => eligible.has(canonicalExerciseKey(name)));
    if (catalogScenario === 'B' && unique.some(item => primaryVideoForExercise(item, phase))) {
      const backed = unique.filter(item => primaryVideoForExercise(item, phase));
      const unbacked = unique.filter(item => !primaryVideoForExercise(item, phase));
      const offset = (seed + progressionBlock * 7) % backed.length;
      return [...backed.slice(offset), ...backed.slice(0, offset), ...unbacked].slice(0, count)
        .map(item => canonicalExerciseName(item.name));
    }
    if(previous.length&&previousBlock===progressionBlock&&previous.length===count)return [...previous];
    if(previous.length&&previousBlock<progressionBlock&&previous.length===count){
      const chosen=[...previous],existing=new Set(previous.map(canonicalExerciseKey));
      const available=unique.filter(item=>!existing.has(canonicalExerciseKey(item.name)));
      const changeCount=Math.min(1,available.length,chosen.length);
      for(let i=0;i<changeCount;i++){
        const position=(seed+i*3+progressionBlock)%chosen.length;
        const replacement=available[(seed+i*5+progressionBlock)%available.length];
        if(replacement)chosen[position]=canonicalExerciseName(replacement.name);
      }
      return [...new Set(chosen)].length===chosen.length?chosen:Array.from(new Map(chosen.map(name=>[name.toLowerCase(),name])).values());
    }
    const base=(seed+progressionBlock*7)%unique.length;
    return Array.from({length:Math.min(count,unique.length)},(_,i)=>canonicalExerciseName(unique[(base+i)%unique.length].name));
  };
  const days=week.map(day=>{
    if(!a.workoutDays.includes(day))return {day,status:'rest',focus:'Rest & recovery',phases:[]};
    const selected=a.workoutDays.indexOf(day),focus=focuses[selected%focuses.length];
    const categories=focus.includes('Leg')||focus.includes('Lower')?['Lower Body','Legs']:focus.includes('Upper')||focus.includes('Chest')||focus.includes('Shoulders')?['Chest & Back','Upper Body','Shoulders & Arms']:['Upper Body','Lower Body','Legs','Shoulders & Arms'];
    const primary=focus.includes('Shoulders')?'Shoulders & Arms':focus.includes('Upper')?'Upper Body':
      categories.find(c=>catalog.some(x=>x.category===c&&x.phase==='workout'))||'Upper Body';
    const countSeed=selected,warmCount=3+(countSeed%3),mainCount=8+(countSeed%4),stretchCount=3+((countSeed+1)%3);
    const previous=previousDays.get(day)?.phases||[];
    const warm=pick('warm-up',primary,warmCount,selected*5,previous[0]?.exercises||[]),main=pick('workout',focus.includes('Full')?'Full Body':primary,mainCount,selected*7,previous[1]?.exercises||[]),stretch=pick('stretch',primary,stretchCount,selected*4,previous[2]?.exercises||[]);
    const catalogLimitation = warm.length < 3 || main.length < 8 || stretch.length < 3
      ? a.seriousInjuries === 'Yes' ? 'FitSpark needs qualified guidance before it can suggest a session for your reported injury.'
        : 'This focus and equipment combination has too few suitable exercises for a full session.' : undefined;
    return {day,status:'planned',focus,muscleGroups:categories,catalogLimitation,phases:[
      {name:'Warm-up',exercises:warm},
      {name:'Workout',exercises:main},
      {name:'Stretch / cool-down',exercises:stretch}
    ]};
  });
  const guidance = currentTrainingGuidance(user);
  const weeklyProgressionPercent = 0;
  const progressionNote = guidance.reason;
  return {id:randomBytes(12).toString('hex'),goal:a.goal,fitnessLevel:a.fitnessLevel,workoutDays:a.workoutDays,days,createdAt:new Date().toISOString(),version:(user.plan?.version||0)+1,weekNumber,progressionBlock,weeklyProgressionPercent,progressionNote,
    explanation:`Week ${weekNumber} follows your ${a.goal.toLowerCase()} goal and selected workout days. The exercise mix stays consistent within each two-week block, then changes slightly. Workout difficulty advances by about 12% at the start of a block unless recent feedback suggests holding progression. ${progressionNote} This is general guidance, not medical advice.`};
}
function videoReviewPriorities() {
  const counts = new Map();
  function add(name, field) {
    const key = exerciseVideoKey(name);
    if (!counts.has(key)) counts.set(key, { savedPlan: 0, generatedPlan: 0, homeWorkout: 0 });
    counts.get(key)[field]++;
  }
  function addPlan(plan, field) {
    for (const day of plan?.days || []) for (const phase of day.phases || []) {
      for (const name of phase.exercises || []) add(name, field);
    }
  }
  for (const user of store.users) {
    addPlan(user.plan, 'savedPlan');
    if (user.assessment?.workoutDays?.length) addPlan(buildPlan(user), 'generatedPlan');
  }
  for (const goal of ['Lose weight','Gain Muscle','Stay Fit']) {
    for (const [workoutLocation, equipment] of [['Gym',[]],['Home',[]],['Home',['Dumbbells','Resistance bands','Bench','Pull-up bar']]]) {
      addPlan(buildPlan({ assessment: {goal, workoutLocation, equipment, workoutDays:['Mon','Tue','Wed','Thu','Fri','Sat']} }), 'generatedPlan');
    }
  }
  for (const category of homeCategories) for (const equipment of homeEquipment) for (const cardioWarm of [false,true]) {
    const {warm, main, stretch} = selectHomeExercises(activeExerciseCatalog.filter(guidedExercise), category, equipment, cardioWarm);
    for (const item of [...warm,...main,...stretch]) add(item.name, 'homeWorkout');
  }
  return counts;
}

const videoSearchRetryMs = 7 * 86400000;
function nextVideoSearchAt(record) {
  const checked = Date.parse(record.lastSearchAt);
  return Number.isFinite(checked) ? new Date(checked + videoSearchRetryMs).toISOString() : null;
}

async function api(req,res,url) {
  const path=url.pathname;
  if (nativeEnabled && nativeOrigins.has(req.headers.origin) && path.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-FitSpark-Native',
        'Access-Control-Max-Age': '600'
      });
      return res.end();
    }
  }
  if(req.method!=='GET'&&!checkOrigin(req))return send(res,403,{error:'Request origin rejected.'});
  if(req.method==='GET'&&path==='/api/health')return send(res,200,{status:'ok',apiVersion:40,storage:database?'postgresql':'local-json-development',exerciseVideoProvider:'youtube',exerciseVideoConfigured:Boolean(process.env.FITSPARK_YOUTUBE_API_KEY),gymProvider:gymPlaceSearch.provider==='Google Maps Demo Key'?'google-maps-demo':'openstreetmap'});
  if(req.method==='GET'&&path==='/api/gyms/status')return send(res,200,{configured:gymPlaceSearch.configured,provider:gymPlaceSearch.provider,message:process.env.FITSPARK_GOOGLE_PLACES_SERVER_KEY?'Google Maps Demo Key is active for prototype searches. Daily usage limits apply; no billing account is configured.':'Search uses community-mapped OpenStreetMap data. No API key or billing setup is required; coverage may be incomplete.'});
  if(req.method==='GET'&&path==='/api/gyms/search'){
    const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(gymSearchLimits.get(ip)||[]).filter(time=>now-time<60_000);
    if(recent.length>=30)return send(res,429,{error:'Search limit reached. Please wait a moment before searching again.'});
    recent.push(now);gymSearchLimits.set(ip,recent);
    const query=url.searchParams.get('q')||'',gymName=url.searchParams.get('gymName')||url.searchParams.get('name')||'',placeId=url.searchParams.get('placeId')||'',latValue=url.searchParams.get('lat'),lngValue=url.searchParams.get('lng'),lat=latValue===null?NaN:Number(latValue),lng=lngValue===null?NaN:Number(lngValue),radius=Number(url.searchParams.get('radius'))||5000;
    try{return send(res,200,await gymPlaceSearch.search({query,gymName,placeId,latitude:Number.isFinite(lat)&&Number.isFinite(lng)?lat:undefined,longitude:Number.isFinite(lat)&&Number.isFinite(lng)?lng:undefined,radius,pageToken:url.searchParams.get('pageToken')||''}))}
    catch(error){return send(res,error.status||502,{error:error.message||'Gym search failed.'})}
  }
  if(req.method==='GET'&&path==='/api/gyms/suggestions'){
    const query=(url.searchParams.get('q')||'').trim();if(query.length<2)return send(res,200,{suggestions:[],attribution:'© OpenStreetMap contributors'});
    try{return send(res,200,{suggestions:await gymPlaceSearch.suggestLocalities(query),attribution:'© OpenStreetMap contributors'})}
    catch(error){return send(res,error.status||502,{error:error.message||'Locality suggestions could not be loaded.'})}
  }
  if(req.method==='GET'&&path==='/api/gyms/gym-suggestions'){
    const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(gymSearchLimits.get(`gym-suggest:${ip}`)||[]).filter(time=>now-time<60_000),query=(url.searchParams.get('q')||'').trim();
    if(recent.length>=20)return send(res,429,{error:'Gym suggestions are temporarily limited. Please try again shortly.'});
    recent.push(now);gymSearchLimits.set(`gym-suggest:${ip}`,recent);
    try{return send(res,200,{places:await gymPlaceSearch.suggestGyms(query),provider:gymPlaceSearch.provider})}
    catch(error){return send(res,error.status||502,{error:error.message||'Gym suggestions could not be loaded.'})}
  }
  if(req.method==='GET'&&path==='/api/gyms/geocode'){
    try{return send(res,200,await gymPlaceSearch.geocode(url.searchParams.get('q')||''))}
    catch(error){return send(res,error.status||502,{error:error.message||'Location lookup failed.'})}
  }
  if(req.method==='GET'&&path==='/api/gyms/reverse-geocode'){
    const latValue=url.searchParams.get('lat'),lngValue=url.searchParams.get('lng'),lat=latValue===null?NaN:Number(latValue),lng=lngValue===null?NaN:Number(lngValue),accuracy=Number(url.searchParams.get('accuracy'));
    try{return send(res,200,await gymPlaceSearch.reverseGeocode(lat,lng,Number.isFinite(accuracy)?accuracy:100))}
    catch(error){return send(res,error.status||502,{error:error.message||'Location lookup failed.'})}
  }
  if(req.method==='POST'&&path==='/api/gyms/road-distance'){
    const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(gymSearchLimits.get(`route:${ip}`)||[]).filter(time=>now-time<60_000);
    if(recent.length>=20)return send(res,429,{error:'Route lookup limit reached. Please wait before trying again.'});
    recent.push(now);gymSearchLimits.set(`route:${ip}`,recent);
    try{const value=await body(req);return send(res,200,await gymPlaceSearch.roadDistance(value.origin,value.destination))}
    catch(error){return send(res,error.status||502,{error:error.message||'Road distance lookup failed.'})}
  }
  if(req.method==='GET'&&path==='/api/exercises'){
    const q=url.searchParams.get('q')||'',category=url.searchParams.get('category')||'',phase=url.searchParams.get('phase')||'',equipment=url.searchParams.get('equipment')||'';
    const library = url.searchParams.get('view') === 'library';
    const guided = url.searchParams.get('view') === 'guided';
    const homeFocus = guided ? url.searchParams.get('homeFocus') : null;
    if (homeFocus && !homeCategories.includes(homeFocus)) return send(res,400,{error:'Choose a valid home workout focus.'});
    const reference = url.searchParams.get('reference') || '';
    const sourceName = canonicalExerciseName(reference);
    const source = reference && (exercisesByName.get(exerciseVideoKey(reference)) ||
      exercisesByName.get(exerciseVideoKey(sourceName)))?.find(item => item.phase === phase);
    const assessment = guided && url.searchParams.get('context') === 'plan' ? (await authenticated(req))?.assessment : null;
    const filtered=searchExercises({q,category,phase,equipment,library}).filter(item =>
      (!homeFocus || item.category === homeFocus || (homeFocus === 'Legs' && item.category === 'Lower Body') || item.category === 'Common full-body warm-up & cool-down library')
      && (!guided || guidedExerciseForAssessment(item, assessment))
      && (!source || item.equipmentGroup === source.equipmentGroup && item.category === source.category));
    const page=Math.max(1,Number(url.searchParams.get('page'))||1),limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit'))||24));
    const suggestions = library && q.trim().length >= 2 ? [...new Set(filtered.map(item => item.name))].slice(0, 6) : [];
    const items = filtered.slice((page-1)*limit,page*limit).map(item => guided
      ? {...item, hasDemonstration: Boolean(primaryVideoForExercise(item, item.phase))} : item);
    return send(res,200,{items,total:filtered.length,suggestions,page,limit,categories:[...new Set(activeExerciseCatalog.map(x=>x.category))],phases:[...new Set(activeExerciseCatalog.map(x=>x.phase))],detailCoverage:{catalogEntries:activeExerciseCatalog.length,entriesWithFullFormDetails:activeExerciseCatalog.filter(x=>x.detailStatus==='reviewed').length}});
  }
  const exerciseMatch=path.match(/^\/api\/exercises\/([a-z0-9-]+)$/);
  if (req.method === 'GET' && exerciseMatch) {
    const exercise = exercisesById.get(exerciseMatch[1]);
    if (!exercise) return send(res, 404, { error: 'Exercise not found.' });
    const video = primaryVideoForExercise(exercise, exercise.phase);
    const identity = exerciseIdentities.get(exercise.id);
    return send(res, 200, { exercise, canonicalId: identity.representative.id, canonicalName: identity.representative.name,
      active: !archivedExerciseIds.has(exercise.id), video });
  }
  if (req.method === 'POST' && path === '/api/exercises/videos') {
    if (!await authenticated(req)) return send(res, 401, { error: 'Sign in to view exercise demonstrations.' });
    const v = await body(req);
    const references = v.exercises ?? v.names;
    if (!Array.isArray(references) || !references.length || references.length > 20) {
      return send(res, 400, { error: 'Send 1–20 exercise references.' });
    }
    const videos = Object.create(null), candidates = Object.create(null), verification = Object.create(null);
    const catalog = Object.create(null), videoAssignments = Object.create(null), referenceVideos = Object.create(null);
    for (const reference of references) {
      const ref = typeof reference === 'string' ? { name: reference } : reference;
      if (typeof ref?.name !== 'string' || ref.name.trim().length < 2 || ref.name.length > 100
        || (ref.exerciseId != null && typeof ref.exerciseId !== 'string') || (ref.phase != null && typeof ref.phase !== 'string')) {
        return send(res, 400, { error: 'Send names with an optional exercise ID and phase.' });
      }
      const name = ref.name.trim();
      const exact = exercisesByName.get(exerciseVideoKey(name));
      const matchingExercises = exact || exercisesByName.get(exerciseVideoKey(canonicalExerciseName(name))) || [];
      const requestedPhase = exerciseVideoDurationRange([ref.phase]).phases[0];
      const referenced = ref.exerciseId ? exercisesById.get(ref.exerciseId) : null;
      const movement = ref.exerciseId
        ? (referenced && canonicalExerciseKey(referenced.name) === canonicalExerciseKey(name) ? referenced : null)
        : matchingExercises.find(item => item.phase === requestedPhase && !archivedExerciseIds.has(item.id))
          || matchingExercises.find(item => item.phase === requestedPhase) || matchingExercises[0];
      const record = movement && sameExerciseVideoRecord(movement.name);
      const phase = ref.phase || movement?.phase || '';
      const video = primaryVideoForExercise(movement, phase);
      videos[name] = video;
      referenceVideos[JSON.stringify([name, ref.exerciseId || '', ref.phase || ''])] = video;
      verification[name] = movement && archivedExerciseIds.has(movement.id) ? 'archived'
        : video?.verificationStatus || record?.verificationStatus || 'missing';
      candidates[name] = [];
      if (movement) {
        catalog[name] = movement;
        videoAssignments[`${movement.id}:${exerciseVideoDurationRange([phase]).phases[0] || 'workout'}`] = video;
      }
    }
    return send(res, 200, { configured: Boolean(process.env.FITSPARK_YOUTUBE_API_KEY), videos, candidates,
      verification, catalog, videoAssignments, referenceVideos, provider: 'YouTube',
      message: 'Stored demonstrations remain available independently of YouTube candidate research.' });
  }
  if(path==='/api/admin/exercise-videos'){
    if (production) return send(res,404,{error:'API route not found.'});
    if(!videoReviewAllowed(req))return send(res,403,{error:'Exercise video review is not enabled or the review token is invalid.'});
    if(req.method==='POST'){
      const v=await body(req),names=Array.isArray(v.names)?[...new Set(v.names)]:[];
      if (Array.isArray(v.archived)) {
        const pairs = new Map();
        if (!v.archived.length || v.archived.length > 50) return send(res, 400, {error:'Provide 1–50 archived video references.'});
        for (const item of v.archived) {
          const record = sameExerciseVideoRecord(item?.exerciseName);
          if (!record || !archiveCandidatesFor(record.exerciseName).some(candidate => candidate.videoId === item.videoId)) {
            return send(res, 400, {error:'Use an exercise and video from the archive queue.'});
          }
          pairs.set(JSON.stringify([record.exerciseName, item.videoId]), { record, videoId: item.videoId });
        }
        try {
          const pending = [...pairs.values()].filter(({record,videoId}) => !record.candidateVideos.some(item =>
            item.videoId === videoId && item.legacyRecovery && hasFreshVideoMetadata(item)));
          const refreshed = pending.length ? await exerciseVideoFinder.lookupBatch(pending.map(({record,videoId}) => ({
            videoId, exercise: exerciseVideoContext(record.exerciseName)
          })), {legacyRecovery:true}) : [];
          if (!refreshed) return send(res, 503, {error:'The YouTube Data API key is not configured on the FitSpark server.'});
          const updated = refreshed.map(({candidate}, index) => {
            const { record,videoId } = pending[index];
            if (candidate) {
              if(record.unavailableCandidates)delete record.unavailableCandidates[videoId];
              if(v.checkAvailabilityOnly!==true)stageExerciseVideoCandidates(record, [candidate]);
            } else {
              record.unavailableCandidates ??= {};
              record.unavailableCandidates[videoId] = {metadataRetrievedAt:new Date().toISOString()};
            }
            return {exerciseName:record.exerciseName,videoId,available:Boolean(candidate)};
          });
          if (updated.length) await persistExerciseVideoDb();
          return send(res, 200, {updated, reused:pairs.size-pending.length});
        } catch {
          return send(res, 502, {error:'YouTube metadata for the archive could not be refreshed.'});
        }
      }
      if(typeof v.videoUrl==='string'){
        const catalogName=typeof v.exerciseName==='string'&&exerciseCatalog.find(item=>exerciseVideoKey(item.name)===exerciseVideoKey(v.exerciseName))?.name;
        if(!catalogName)return send(res,400,{error:'Choose an exact exercise name from the FitSpark catalog.'});
        v.exerciseName=catalogName;
        let parsed,id;try{parsed=new URL(v.videoUrl);const host=parsed.hostname.toLowerCase().replace(/^www\./,'');if(host==='youtu.be')id=parsed.pathname.split('/').filter(Boolean)[0];else if(host==='youtube.com'||host==='m.youtube.com'||host==='youtube-nocookie.com'){if(/^\/shorts\//i.test(parsed.pathname))return send(res,400,{error:'Shorts are not accepted. Enter a standard YouTube video URL.'});id=parsed.searchParams.get('v')||parsed.pathname.match(/^\/(?:embed|live)\/([\w-]{11})/)?.[1]}else return send(res,400,{error:'Enter a standard YouTube video URL.'})}catch{return send(res,400,{error:'Enter a valid YouTube video URL.'})}
        if(!/^[\w-]{11}$/.test(id||''))return send(res,400,{error:'The YouTube URL does not contain a valid video ID.'});
        const identity = typeof v.functionalExerciseId === 'string' ? exerciseIdentities.get(v.functionalExerciseId) : null;
        const canStageFunctional = () => {
          const entry = identity && functionalReviewEntry(identity);
          if (!v.legacyRecovery || !entry || entry.reviewName !== catalogName) return false;
          const alreadyPending = entry.candidates.some(item => item.videoId === id);
          if (v.submitFunctionalCandidate !== true) return alreadyPending;
          const { records } = functionalReviewTarget(identity);
          return !alreadyPending && records.every(item => !item.candidateReviews?.[id]);
        };
        if (typeof v.functionalExerciseId === 'string') {
          if (!canStageFunctional()) {
            return send(res, 409, { error: 'This candidate is no longer pending for the selected canonical exercise.' });
          }
        }
        const ip=req.socket.remoteAddress||'unknown',recent=(gymSearchLimits.get(`youtube-manual:${ip}`)||[]).filter(time=>Date.now()-time<60_000);if(recent.length>=20)return send(res,429,{error:'Video metadata lookup limit reached. Wait a minute before trying again.'});recent.push(Date.now());gymSearchLimits.set(`youtube-manual:${ip}`,recent);
        try{
          const context=exerciseVideoContext(v.exerciseName),result=await exerciseVideoFinder.lookup(id,context,{legacyRecovery:v.legacyRecovery===true});if(!result.configured)return send(res,503,{error:'The YouTube Data API key is not configured on the FitSpark server.'});if(!result.candidate)return send(res,422,{error:result.unavailable?'YouTube could not find this video or it is unavailable.':'This video failed exercise match, phase duration, quality, language or embedding metadata checks.'});
          const target = identity && functionalReviewTarget(identity);
          if (identity && !canStageFunctional()) {
            return send(res, 409, { error: 'This candidate has already been reviewed.' });
          }
          const candidate = result.candidate, record = target?.record || sameExerciseVideoRecord(v.exerciseName);
          if (v.submitFunctionalCandidate === true && /#shorts?\b|\breels?\b/i.test(candidate.title || '')) {
            return send(res, 422, { error: 'Submit a standard YouTube video outside Shorts and Reels.' });
          }
          stageExerciseVideoCandidates(record, [candidate]);
          persistFunctionalTarget(identity, target);
          await persistExerciseVideoDb();
          return send(res, 200, { updated: [{ exerciseName: v.exerciseName, videoId: candidate.videoId,
            candidateCount: record.candidateVideos.length }], message: 'Candidate saved for manual review.' });
        }catch(error){return send(res,502,{error:'YouTube could not verify this manual video candidate.',detail:process.env.NODE_ENV==='production'?undefined:error.message})}
      }
      if(!names.length||names.length>12||names.some(name=>typeof name!=='string'||!exerciseCatalog.some(item=>exerciseVideoKey(item.name)===exerciseVideoKey(name))))return send(res,400,{error:'Send 1–12 exact exercise names from the FitSpark catalog.'});
      try{
        const canonicalNames = [...new Map(names.map(name => [exerciseVideoKey(name), sameExerciseVideoRecord(name).exerciseName])).values()];
        if (!process.env.FITSPARK_YOUTUBE_API_KEY) return send(res, 503, { error: 'The YouTube Data API key is not configured on the FitSpark server.' });
        const updated = [];
        for (const name of canonicalNames) {
          const record = sameExerciseVideoRecord(name);
          const pending = pendingVideoCandidates(record);
          if (pending.length) {
            updated.push({ exerciseName: name, candidateCount: pending.length, reused: true });
            continue;
          }
          if (Date.parse(nextVideoSearchAt(record)) > Date.now()) {
            updated.push({ exerciseName: name, candidateCount: 0, reused: true });
            continue;
          }
          await researchVideoCandidates(record);
          updated.push({ exerciseName: name, candidateCount: record.candidateVideos.length });
        }
        return send(res, 200, { configured: true, updated, quota: {
          searchesUsedToday: youtubeQuota.day === youtubeQuotaDay() ? youtubeQuota.searchRequests : 0,
          dailySearchLimit: youtubeDailySearchLimit
        } });
      } catch (error) {
        return send(res, error.status || 502, { error: error.status ? error.message : 'YouTube candidate research failed.',
          detail: process.env.NODE_ENV === 'production' ? undefined : error.message });
      }
    }
    if(req.method==='GET'){
      if (url.searchParams.get('queue') === 'functional') {
        const exercises = [...new Set(exerciseIdentities.values())].map(functionalReviewEntry).filter(Boolean);
        return send(res, 200, { exercises });
      }
      const exerciseNames = [...new Map(exerciseCatalog.map(item => [exerciseVideoKey(item.name), item.name])).values()];
      const priorities = videoReviewPriorities();
      const records = exerciseNames.map(name => {
        const record = sameExerciseVideoRecord(name);
        const currentVideo = resolveExerciseVideo(record);
        const candidateVideos = candidatesForReview(record);
        const pending = pendingVideoCandidates(record).filter(item => item.videoId !== currentVideo?.videoId);
        const recoveryQueue = currentVideo ? null : pending.some(item => item.archived)
          ? 'archive-motion' : pending.length ? 'saved-motion' : 'search-queue';
        const searchQueued = recoveryQueue === 'search-queue';
        const duration = currentVideo?.durationSeconds;
        const professionalQueue = currentVideo?.verificationStatus === 'legacy'
          ? Number.isFinite(duration) && (duration < 30 || duration > record.phaseDurationMaxSeconds)
            ? 'professional-replacement' : 'professional-review'
          : null;
        const primaryVideo = primaryVideoForExercise(exercisesByName.get(exerciseVideoKey(name))?.[0]);
        const suggestedChecks = Object.fromEntries([...candidateVideos, ...(currentVideo ? [currentVideo] : [])]
          .map(item => [item.videoId,reliableVideoReviewChecks(record,item)]));
        return { ...record, canonicalName: canonicalExerciseName(name), primaryVideo, currentVideo, videoId: currentVideo?.videoId ?? record.videoId,
          candidateVideos, suggestedChecks, priority: priorities.get(exerciseVideoKey(name)),
          recoveryQueue, professionalQueue, searchQueued, nextSearchAt: nextVideoSearchAt(record),
          pendingCandidateIds: pending.map(item => item.videoId),
          searchQuery: searchQueued ? exerciseVideoSearchQuery(videoSearchContext(record)) : null };
      });
      const statusCounts = records.reduce((out, item) => {
        out[item.verificationStatus] = (out[item.verificationStatus] || 0) + 1;
        return out;
      }, {});

      const reviewKeys=exerciseVideoReviewKeys;
      const uniqueCatalogNames=new Set(exerciseCatalog.map(item=>exerciseVideoKey(item.name))).size,approved=new Set(records.filter(item=>item.verificationStatus==='approved'&&reviewKeys.every(key=>item.contentReview?.[key]==='verified')&&youtubeDurationSeconds(item.duration)>=30&&youtubeDurationSeconds(item.duration)<=exerciseVideoContext(item.exerciseName).durationMaxSeconds).map(item=>exerciseVideoKey(item.exerciseName))).size;
      const reviewed=records.filter(item=>reviewKeys.every(name=>['verified','failed'].includes(item.contentReview?.[name]))).length;
      const durationRejected=records.filter(item=>String(item.rejectionReason||'').startsWith('duration-out-of-')).length;
      const musicRejected=records.filter(item=>item.contentReview?.backgroundMusic==='failed').length;
      const narrationRejected=records.filter(item=>item.contentReview?.spokenEnglish==='failed').length;
      const faceRejected=records.filter(item=>item.contentReview?.instructorFaceVisible==='failed').length;
      const matchRejected=records.filter(item=>item.contentReview?.exactExerciseMatch==='failed'||item.contentReview?.technique==='failed').length;
      const uniqueApproved=Math.min(uniqueCatalogNames,approved);
      const phaseNames=['warm-up','workout','stretch'],phaseCoverage=Object.fromEntries(phaseNames.map(phase=>{const names=new Set(exerciseCatalog.filter(item=>exerciseVideoDurationRange([item.phase]).phases.includes(phase)).map(item=>exerciseVideoKey(item.name))),eligible=records.filter(item=>item.verificationStatus==='approved'&&reviewKeys.every(key=>item.contentReview?.[key]==='verified')&&youtubeDurationSeconds(item.duration)>=30&&youtubeDurationSeconds(item.duration)<=exerciseVideoContext(item.exerciseName,phase).durationMaxSeconds);const approvedNames=new Set(eligible.filter(item=>names.has(exerciseVideoKey(item.exerciseName))).map(item=>exerciseVideoKey(item.exerciseName)));return [phase,{total:names.size,approved:approvedNames.size,coveragePercent:names.size?Math.round(approvedNames.size*100/names.size):0}]}));
      return send(res,200,{catalogEntries:exerciseCatalog.length,uniqueExercises:uniqueCatalogNames,duplicateEntries:exerciseCatalog.length-uniqueCatalogNames,videoRecords:records.length,approvedVideos:uniqueApproved,reviewedExercises:reviewed,awaitingReview:statusCounts['pending-review']||0,missingVideos:Math.max(0,uniqueCatalogNames-records.filter(item=>item.videoId).length),unavailableVideos:statusCounts.unavailable||0,exercisesWithoutApprovedVideo:Math.max(0,uniqueCatalogNames-uniqueApproved),rejectedDurationVideos:durationRejected,rejectedBackgroundMusicVideos:musicRejected,rejectedNarrationVideos:narrationRejected,rejectedFaceVisibilityVideos:faceRejected,rejectedExerciseMatchVideos:matchRejected,manualReviewVideos:records.filter(item=>item.videoId&&item.verificationStatus==='pending-review').length,coveragePercent:uniqueCatalogNames?Math.round(uniqueApproved/uniqueCatalogNames*100):0,phaseCoverage,quota:{searchesUsedToday:youtubeQuota.day===youtubeQuotaDay()?youtubeQuota.searchRequests:0,dailySearchLimit:youtubeDailySearchLimit},equivalenceReviews:exerciseVideoDb.equivalenceReviews||[],pilotNames:exerciseVideoPilotNames,pilotDefaults:exerciseVideoPilotDefaults,exerciseNames,records});
    }
    if(req.method==='PUT'){
      const v = await body(req);
      const identity = typeof v.functionalExerciseId === 'string' ? exerciseIdentities.get(v.functionalExerciseId) : null;
      const target = identity && functionalReviewTarget(identity);
      const record = target?.record || sameExerciseVideoRecord(v.exerciseName);
      if (!record || !['approved', 'legacy', 'rejected', 'pending-review', 'draft'].includes(v.verificationStatus)) {
        return send(res, 400, { error: 'Provide a known exercise and valid candidate review status.' });
      }
      const id = v.videoId || record.videoId;
      if (!/^[\w-]{11}$/.test(id || '')) return send(res, 400, { error: 'Provide a valid candidate video ID.' });
      let functionalCandidate;
      if (typeof v.functionalExerciseId === 'string') {
        const entry = identity && functionalReviewEntry(identity);
        functionalCandidate = entry?.reviewName === v.exerciseName && entry?.candidates.find(item => item.videoId === id);
        if (!functionalCandidate || !['draft', 'legacy', 'rejected'].includes(v.verificationStatus)) {
          return send(res, 409, { error: 'This candidate is no longer pending for the selected canonical exercise.' });
        }
        if (v.verificationStatus === 'legacy' && !functionalReviewChecks.every(check => v.contentReview?.[check] === true)) {
          return send(res, 409, { error: 'Complete every functional check before approving this demonstration.' });
        }
      }
      if (v.verificationStatus === 'draft') {
        if (!functionalCandidate && record.currentVideo?.videoId !== id && !candidatesForReview(record).some(item => item.videoId === id)) {
          return send(res, 409, { error: 'Select a stored video for this exercise.' });
        }
        record.reviewDrafts ??= {};
        record.reviewDrafts[id] = Object.fromEntries(decisionCheckKeys
          .filter(check => typeof v.contentReview?.[check] === 'boolean').map(check => [check, v.contentReview[check]]));
        persistFunctionalTarget(identity, target);
        await persistExerciseVideoDb();
        return send(res, 200, { record });
      }
      const candidate = record.candidateVideos.find(item => item.videoId === id)
        || (v.verificationStatus === 'rejected' ? functionalCandidate || archiveCandidatesFor(record.exerciseName).find(item => item.videoId === id) : null);
      const context = exerciseVideoContext(record.exerciseName);
      if (!candidate) return send(res, 409, { error: 'Select a stored candidate for this exercise.' });
      const now = new Date().toISOString();
      if (v.verificationStatus === 'approved') {
        if (candidate.legacyRecovery || !usableExerciseVideoCandidate(record.exerciseName, candidate, context)
          || !hasFreshVideoMetadata(candidate) || !['public', 'unlisted'].includes(candidate.privacyStatus)) {
          return send(res, 409, { error: 'Refresh eligible YouTube metadata before approval.' });
        }
        if (!exerciseVideoReviewKeys.every(key => v.contentReview?.[key] === true)) {
          return send(res, 409, { error: 'Every manual review check must pass before approval.' });
        }
        const approved = exerciseVideoResponse(candidate, 'approved');
        if (record.currentVideo && record.currentVideo.videoId !== id) {
          record.previousDemonstrations = [...new Map(
            [...(record.previousDemonstrations || []), record.alternativeVideo, record.currentVideo]
              .filter(item => item?.videoId).map(item => [item.videoId, item])
          ).values()];
          record.alternativeVideo = record.currentVideo;
        }
        Object.assign(record, {
          currentVideo: { ...approved, playbackVerifiedAt: now }, approvedVideo: approved, videoId: id, videoProvider: 'youtube',
          videoTitle: approved.title, source: approved.channel, videoUrl: approved.watchUrl,
          embedUrl: approved.embedUrl, thumbnailUrl: approved.thumbnail,
          duration: approved.duration, durationSeconds: approved.durationSeconds,
          embeddingAvailabilityStatus: 'available', metadataVerified: true,
          metadataRetrievedAt: candidate.metadataRetrievedAt, verificationStatus: 'approved', approvalStatus: 'approved',
          contentReview: Object.fromEntries(exerciseVideoReviewKeys.map(key => [key, 'verified'])),
          reviewedBy: 'FitSpark local admin', reviewedAt: now, contentReviewAt: now, rejectionReason: null
        });
      } else if (v.verificationStatus === 'legacy') {
        const current = record.currentVideo;
        const replacingUnavailable = current?.verificationStatus === 'legacy'
          && current.videoId === v.replaceUnavailableVideoId && v.contentReview?.currentPlaybackUnavailable === true;
        if (current && !replacingUnavailable) return send(res, 409, { error: 'A current demonstration is already assigned.' });
        if (!candidate.legacyRecovery || !hasFreshVideoMetadata(candidate)
          || candidate.privacyStatus !== 'public' || candidate.embeddingAvailable !== true
          || !['exactExerciseMatch', 'equipmentVariation', 'technique', 'embedPlayback'].every(check => v.contentReview?.[check] === true)
          || record.candidateReviews?.[id]?.rejectionReason) {
          return send(res, 409, { error: 'Legacy recovery requires refreshed metadata, exact movement and tested playback.' });
        }
        const legacy = exerciseVideoResponse(candidate, 'legacy');
        if (replacingUnavailable) record.unavailableVideo = { ...current, playbackStatus: 'unavailable', checkedAt: now };
        Object.assign(record, {
          currentVideo: { ...legacy, playbackVerifiedAt: now }, videoId: legacy.videoId,
          videoUrl: legacy.watchUrl, embedUrl: legacy.embedUrl, videoTitle: legacy.title,
          thumbnailUrl: legacy.thumbnail, source: legacy.channel, duration: legacy.duration,
          durationSeconds: legacy.durationSeconds, metadataRetrievedAt: candidate.metadataRetrievedAt,
          embeddingAvailabilityStatus: 'available', metadataVerified: true,
          verificationStatus: 'legacy', approvalStatus: 'pending-manual-review', rejectionReason: null
        });
      } else if (v.verificationStatus === 'rejected' && (typeof v.rejectionReason !== 'string' || !v.rejectionReason.trim())) {
        return send(res, 400, { error: 'Include a rejectionReason describing the issue.' });
      }
      record.candidateReviews ??= {};
      if (record.reviewDrafts) delete record.reviewDrafts[id];
      record.candidateReviews[id] = {
        verificationStatus: v.verificationStatus, reviewedAt: now,
        checks: Object.fromEntries(decisionCheckKeys.filter(check => typeof v.contentReview?.[check] === 'boolean').map(check => [check, v.contentReview[check]])),
        rejectionReason: v.verificationStatus === 'rejected' ? v.rejectionReason.trim().slice(0, 160) : null
      };
      record.lastVerificationDate = now;
      persistFunctionalTarget(identity, target);
      await persistExerciseVideoDb();
      return send(res, 200, { record });

    }
  }
  if(req.method==='POST'&&path==='/api/auth/register') {
    const ip=req.socket.remoteAddress||'unknown';const count=recentLoginFailures(ip);if(count>=20)return send(res,429,{error:'Please wait before trying again.'});
    const v=await body(req);const fullName=typeof v.fullName==='string'?v.fullName.trim():'';const email=typeof v.email==='string'?v.email.trim().toLowerCase():'';const password=v.password;
    const errors={};if(fullName.length<2||fullName.length>80)errors.fullName='Enter your full name (2–80 characters).';if(!emailValid(email))errors.email='Enter a valid email address.';if(typeof password!=='string'||password.length<10||password.length>128)errors.password='Use a password between 10 and 128 characters.';
    const profile={dateOfBirth:v.dateOfBirth||'',gender:v.gender||'',heightCm:v.heightCm||'',weightKg:v.weightKg||''};Object.assign(errors,validateProfile(profile));
    if(store.users.some(u=>u.email===email))errors.email='An account with this email already exists.';
    if(Object.keys(errors).length)return send(res,400,{error:'Please correct the highlighted fields.',fields:errors});
    const salt=randomBytes(16).toString('hex');const passwordHash=(await scrypt(password,salt,64)).toString('hex');const user={id:newId(),fullName,email,passwordHash,passwordSalt:salt,createdAt:new Date().toISOString(),profile,assessment:null};if (store.users.some(account => account.email === email)) return send(res,409,{error:'An account with this email already exists.',fields:{email:'An account with this email already exists.'}});
    store.users.push(user);const session=await createSession(user,req,res);failCounts.delete(ip);return send(res,201,{user:safeUser(user),...session});
  }
  if(req.method==='POST'&&path==='/api/auth/login') {
    const v=await body(req);const email=typeof v.email==='string'?v.email.trim().toLowerCase():'';const ip=req.socket.remoteAddress||'unknown';const count=recentLoginFailures(ip);
    if(count>=10)return send(res,429,{error:'Too many sign-in attempts. Try again later.'});
    const user=store.users.find(u=>u.email===email);let ok=false;
    if(user&&typeof v.password==='string'&&v.password.length<=128){const candidate=await scrypt(v.password,user.passwordSalt,64);ok=timingSafeEqual(candidate,Buffer.from(user.passwordHash,'hex'));}
    if(!ok){failCounts.set(ip,{count:count+1,expiresAt:Date.now()+15*60_000});return send(res,401,{error:'Email or password is incorrect.'});}
    failCounts.delete(ip);const session=await createSession(user,req,res);return send(res,200,{user:safeUser(user),...session});
  }
  if(req.method==='POST'&&path==='/api/auth/logout') {
    const raw=sessionToken(req);if(raw){store.sessions=store.sessions.filter(s=>s.tokenHash!==hash(raw));await persist();}
    return send(res,200,{ok:true},{'set-cookie':cookie('',0)});
  }
  if(req.method==='POST'&&path==='/api/auth/reset-request')return send(res,501,{error:'Password reset email is not configured. Configure an email provider before enabling reset requests.'});
  if(req.method==='POST'&&path==='/api/auth/reset')return send(res,501,{error:'Password reset is not enabled until verified email delivery is configured.'});
  if(path.startsWith('/api/')) {
    const user=await authenticated(req);if(!user)return send(res,401,{error:'Sign in to continue.'});
    if(req.method==='GET'&&path==='/api/auth/me')return send(res,200,{user:safeUser(user)});
    if(req.method==='GET'&&path==='/api/me')return send(res,200,{user:safeUser(user)});
    if(req.method==='GET'&&path==='/api/me/gyms/favourites')return send(res,200,{favourites:user.gymFavourites||[]});
    if(req.method==='PUT'&&path==='/api/me/gyms/favourites'){
      const v=await body(req);if(!Array.isArray(v.placeIds)||v.placeIds.length>100||v.placeIds.some(id=>typeof id!=='string'||id.length<1||id.length>200))return send(res,400,{error:'Favourite place IDs are invalid.'});
      user.gymFavourites=[...new Set(v.placeIds)];await persist();return send(res,200,{favourites:user.gymFavourites});
    }
    if(req.method==='PUT'&&path==='/api/me/profile'){
      const v=await body(req);const errors=validateProfile(v);if(typeof v.fullName==='string')v.fullName=v.fullName.trim();
      if(Object.keys(errors).length)return send(res,400,{error:'Please correct the highlighted fields.',fields:errors});
      if(v.fullName!==undefined)user.fullName=v.fullName;user.profile={...user.profile};for(const key of ['dateOfBirth','gender','heightCm','weightKg'])if(v[key]!==undefined)user.profile[key]=v[key];await persist();return send(res,200,{user:safeUser(user)});
    }
    if(req.method==='PUT'&&path==='/api/me/assessment'){
      const v=await body(req);if(!Number.isFinite(v.heightCm)&&Number.isInteger(v.heightFeet)&&Number.isInteger(v.heightInches))v.heightCm=Math.round((v.heightFeet*12+v.heightInches)*2.54*10)/10;
      v.workoutLocation ||= 'Home';v.workoutDurationMinutes ||= 30;v.equipment ||= [];v.dietaryPreference ||= 'No preference';v.restrictions ??='';
      const errors=assessmentErrors(v);if(Object.keys(errors).length)return send(res,400,{error:'Complete the required assessment fields.',fields:errors});
      const context = workoutContext(req,user);
      user.assessment={...v,gender:v.gender||null,updatedAt:context.now.toISOString()};
      user.plan=buildPlan(user);
      user.workoutTimeZone=context.timeZone;
      user.workoutWeeks ||= {};
      const previous=user.workoutWeeks[context.currentWeek];
      const schedule=scheduleWeek(user.plan,context.currentWeek,context.timeZone);
      if(previous) {
        schedule.days=schedule.days.map((day,index)=>{
          const prior=previous.days[index];
          return prior.scheduledDate<context.today||prior.startedAt||prior.status==='skipped'?prior:day;
        });
        schedule.workoutDays=schedule.days.filter(day=>day.instanceId&&day.status!=='skipped').map(day=>day.day);
      }
      user.workoutWeeks[context.currentWeek]=schedule;
      await persist();
      return send(res,200,{user:safeUser(user),plan:viewSchedule(user,schedule,context)});
    }
    if(req.method==='GET'&&path==='/api/me/plan'){
      if(!user.plan)return send(res,409,{error:'Complete your fitness assessment to generate a plan.'});
      const context = workoutContext(req,user);
      const requested = url.searchParams.get('week') || context.currentWeek;
      if (!validDate(requested) || requested !== weekOf(requested)) return send(res,400,{error:'Choose a Monday to view the training week.'});
      const hadWeek = Boolean(user.workoutWeeks?.[requested]);
      const stored = storedSchedule(user,context,requested);
      if (!hadWeek && stored) {
        user.workoutTimeZone=context.timeZone;
        await persist();
      }
      const preview = requested >= context.currentWeek ? user.plan : {...user.plan,days:[],workoutDays:[]};
      const legacyHistory = (user.workoutHistory || []).filter(item => {
        if (item.instanceId || !Number.isFinite(Date.parse(item.completedAt))) return false;
        return weekOf(validDate(item.completedDate)?item.completedDate:localDate(new Date(item.completedAt),context.timeZone)) === requested;
      }).map(item => ({id:item.id,focus:item.focus,completionPercent:item.completionPercent,date:validDate(item.completedDate)?item.completedDate:localDate(new Date(item.completedAt),context.timeZone)}));
      return send(res,200,{plan:viewSchedule(user,stored || scheduleWeek(preview,requested,context.timeZone),context),currentWeek:context.currentWeek,recordedWeek:Boolean(stored),legacyHistory,guidance:currentTrainingGuidance(user)});
    }
    if(req.method==='PUT'&&path==='/api/me/plan'){
      const v=await body(req),context=workoutContext(req,user);
      const schedule=user.workoutWeeks?.[context.currentWeek];
      if(!schedule||v?.weekStart!==context.currentWeek||!Array.isArray(v.days)||v.days.length!==7
        ||v.days.some((day,index)=>day?.day!==weekdays[index]))return send(res,409,{error:'Refresh the current training week before making changes.'});
      const priorView=viewSchedule(user,schedule,context);
      const used = new Set();
      for (const [index,day] of v.days.entries()) {
        const priorDay=priorView.days[index];
        const source=day.instanceId && priorView.days.find(item=>item.instanceId===day.instanceId);
        const moved=source && source.day!==day.day;
        if ((source && used.has(source.instanceId)) || (day.instanceId && !source)
          || (['planned','skipped','completed'].includes(day.status) && !source)
          || (source?.status==='completed' && (moved || day.status!=='completed'))
          || (day.status==='completed' && source?.status!=='completed')
          || (moved && (source.status!=='planned' || source.startedAt || priorDay.scheduledDate<context.today))
          || ((priorDay.status==='completed'||priorDay.startedAt) && (source?.instanceId!==priorDay.instanceId || day.status!==priorDay.status))) {
          return send(res,409,{error:'This workout changed or has already started. Refresh the week before editing.'});
        }
        if(source)used.add(source.instanceId);
        if(source?.status==='completed'||source?.startedAt){
          v.days[index]={...schedule.days[index]};
          continue;
        }
        v.days[index]={day:priorDay.day,scheduledDate:priorDay.scheduledDate,status:day.status,
          focus:source?.focus||'Rest & recovery',muscleGroups:source?.muscleGroups,phases:source?(day.status==='skipped'?source.phases:day.phases):[],
          instanceId:source?.instanceId,movedTo:day.status==='rest'?priorDay.movedTo:undefined,rescheduledFrom:moved?(source.rescheduledFrom||source.scheduledDate):source?.rescheduledFrom};
      }
      for(const item of schedule.days){
        if(item.instanceId&&!used.has(item.instanceId)) return send(res,400,{error:'Use Skip to remove a workout from the current week.'});
        if(!item.instanceId)continue;
        const destination=v.days.find(day=>day.instanceId===item.instanceId);
        const previousSlot=v.days.find(day=>day.day===item.day);
        if(destination.day!==item.day && previousSlot.status==='rest')previousSlot.movedTo=destination.scheduledDate;
      }
      for (const day of v.days) {
        if (!['planned','rest','skipped','completed'].includes(day.status) || !Array.isArray(day.phases)) return send(res,400,{error:'Invalid workout day.'});
        if (day.status !== 'planned') continue;
        const prior = schedule.days.find(item => item.instanceId === day.instanceId);
        const min = [3, 8, 3], max = [6, 11, 5];
        if (day.phases.length !== 3 || !day.phases.every((phase, i) => {
          if (!Array.isArray(phase.exercises) || !phase.exercises.every(name => typeof name === 'string' && name.trim().length >= 2 && name.length <= 100)) return false;
          if (new Set(phase.exercises.map(name => name.trim().toLowerCase())).size !== phase.exercises.length) return false;
          const allowedMin = prior?.catalogLimitation ? Math.min(min[i], prior.phases[i].exercises.length) : min[i];
          return phase.exercises.length >= allowedMin && phase.exercises.length <= max[i];
        })) return send(res,400,{error:'Each full workout needs 3–6 warm-ups, 8–11 workout movements, and 3–5 stretches. Exercise names must be unique and between 2 and 100 characters.'});
        if (prior?.catalogLimitation && day.phases.some((phase, i) => phase.exercises.length < min[i])) day.catalogLimitation = prior.catalogLimitation;
        else delete day.catalogLimitation;
      }
      const counts = names => names.reduce((map,name) => {
        const key = canonicalExerciseKey(name);
        return map.set(key,(map.get(key) || 0) + 1);
      },new Map());
      for (const day of v.days.filter(day => day.status === 'planned')) {
        const previous = schedule.days.find(item => item.instanceId === day.instanceId);
        for (const [index,phase] of day.phases.entries()) {
          const prior = counts(previous?.phases[index]?.exercises || []);
          if ([...counts(phase.exercises)].some(([key,total]) => total > Math.max(1,prior.get(key) || 0))) {
            return send(res,400,{error:'Choose distinct exercises in each phase. Alternate names for the same movement count as one exercise.'});
          }
          if (catalogScenario && phase.exercises.some(name => {
            const key = canonicalExerciseKey(name);
            if (prior.has(key)) return false;
            const phaseId = ['warm-up', 'workout', 'stretch'][index];
            return !activeExerciseCatalog.some(item => item.phase === phaseId && canonicalExerciseKey(item.name) === key
              && guidedExerciseForAssessment(item, user.assessment));
          })) return send(res,400,{error:'Choose an available catalog movement for this workout phase.'});
        }
      }
      schedule.days=v.days;schedule.workoutDays=v.days.filter(day=>day.instanceId&&day.status!=='skipped').map(day=>day.day);await persist();return send(res,200,{plan:viewSchedule(user,schedule,context)});
    }
    if(req.method==='POST'&&['/api/me/workouts/start','/api/me/workouts/complete'].includes(path)){
      const v=await body(req),context=workoutContext(req,user);
      const schedule=typeof v?.weekStart==='string'&&validDate(v.weekStart)?user.workoutWeeks?.[v.weekStart]:null;
      const target=schedule?.days.find(item=>item.instanceId&&item.instanceId===v.instanceId&&item.scheduledDate===v.scheduledDate);
      if(!target||target.status!=='planned'||target.catalogLimitation)return send(res,409,{error:'This scheduled workout is unavailable. Refresh your Training Plan.'});
      const history=user.workoutHistory ||= [];
      const matching=item=>item.instanceId===target.instanceId&&item.weekStart===schedule.weekStart&&item.scheduledDate===target.scheduledDate;
      const sessionId=typeof v.sessionId==='string'&&/^[a-zA-Z0-9:_-]{8,100}$/.test(v.sessionId)?v.sessionId:null;
      const duplicate=history.find(item=>matching(item)&&(item.completionPercent===100||sessionId&&item.sessionId===sessionId));
      if(path.endsWith('/start')){
        if(duplicate||(target.scheduledDate!==context.today&&!(target.startedAt&&context.now.getTime()-Date.parse(target.startedAt)<86400000)))return send(res,409,{error:'Only today’s unfinished workout can be started.'});
        if(!target.startedAt){target.startedAt=context.now.toISOString();await persist();}
        return send(res,200,{plan:viewSchedule(user,schedule,context)});
      }
      if(duplicate)return send(res,200,{plan:viewSchedule(user,schedule,context),history,workout:duplicate});
      const elapsed=context.now.getTime()-Date.parse(target.startedAt);
      if(!sessionId||!Number.isFinite(elapsed)||elapsed<0||elapsed>24*3600000)
        return send(res,409,{error:'Start the scheduled workout before saving completion.'});
      const day=target.day,measuredMinutes=Number.isInteger(v.minutes)&&v.minutes>=1&&v.minutes<=600?v.minutes:null;
      const integerField=(key,max)=>Number.isInteger(v[key])&&v[key]>=0&&v[key]<=max?v[key]:null;
      const scheduledMovements=target.phases.reduce((sum,phase)=>sum+phase.exercises.length,0);
      const exercisesCompleted=integerField('exercisesCompleted',30),exercisesSkipped=integerField('exercisesSkipped',30),setsCompleted=integerField('setsCompleted',200),completionPercent=integerField('completionPercent',100);
      if([exercisesCompleted,exercisesSkipped,setsCompleted,completionPercent].some(value=>value===null)||exercisesCompleted+exercisesSkipped>scheduledMovements||(completionPercent===100&&exercisesCompleted!==scheduledMovements))return send(res,400,{error:'Include valid completed/skipped movement counts, completed sets, and completion percentage.'});
      const allowedExercises=new Set(target.phases.find(phase=>phase.name==='Workout')?.exercises||[]),rawLogs=Array.isArray(v.exerciseLogs)?v.exerciseLogs:[];
      if(rawLogs.length>11||rawLogs.some(item=>!item||typeof item.exercise!=='string'||!allowedExercises.has(item.exercise)||!Number.isInteger(item.setsCompleted)||item.setsCompleted<0||item.setsCompleted>5||!Array.isArray(item.setLogs)||item.setLogs.length!==item.setsCompleted||item.setLogs.some((set,index)=>!set||set.setNumber!==index+1||(set.reps!==null&&(!Number.isInteger(set.reps)||set.reps<1||set.reps>1000))||(set.weightKg!==null&&(!Number.isFinite(set.weightKg)||set.weightKg<0||set.weightKg>500)))))return send(res,400,{error:'Exercise performance must match completed workout movements and contain valid set, repetition, and weight records.'});
      const id=newId(),workout={id,sessionId,day,instanceId:target.instanceId,scheduledDate:target.scheduledDate,weekStart:schedule.weekStart,timeZone:context.timeZone,completedDate:context.today,focus:target.focus,muscleGroups:target.muscleGroups||[],minutes:measuredMinutes||0,exercisesCompleted,exercisesSkipped,setsCompleted,completionPercent,exerciseLogs:rawLogs,feedback:null,completedAt:context.now.toISOString()};
      history.unshift(workout);await persist();
      return send(res,200,{plan:viewSchedule(user,schedule,context),history,workout});
    }
    if(req.method==='POST'&&path==='/api/me/workouts/feedback'){
      const v=await body(req),workoutId=typeof v.workoutId==='string'?v.workoutId:'',record=(user.workoutHistory||[]).find(item=>item.id===workoutId);
      if(!record)return send(res,404,{error:'Completed workout not found.'});
      if(record.feedback)return send(res,409,{error:'Feedback has already been saved for this workout.'});
      const difficulty=['too-easy','about-right','too-hard'].includes(v.difficulty)?v.difficulty:null,energy=Number.isInteger(v.energy)&&v.energy>=1&&v.energy<=5?v.energy:null,satisfaction=Number.isInteger(v.satisfaction)&&v.satisfaction>=1&&v.satisfaction<=5?v.satisfaction:null;
      const discomfort=typeof v.discomfort==='boolean'?v.discomfort:null,completedAll=typeof v.completedAll==='boolean'?v.completedAll:null,challenging=Array.isArray(v.challengingExercises)?v.challengingExercises.filter(name=>typeof name==='string'&&name.length<=100).slice(0,8):null,notes=typeof v.notes==='string'&&v.notes.length<=500?v.notes.trim():null;
      if(!difficulty||!energy||!satisfaction||discomfort===null||completedAll===null||challenging===null||notes===null)return send(res,400,{error:'Complete the workout feedback fields. Notes must be under 500 characters.'});
      record.feedback={difficulty,energy,satisfaction,discomfort,completedAll,challengingExercises:challenging,notes,submittedAt:new Date().toISOString()};await persist();return send(res,200,{workout:record});
    }
    if(req.method==='POST'&&path==='/api/me/plan/generate'){
      if(!user.assessment)return send(res,409,{error:'Complete your fitness assessment to generate a plan.'});
      const context=workoutContext(req,user),next=shiftDate(context.currentWeek,7);
      storedSchedule(user,context);
      user.plan=buildPlan(user);
      user.workoutWeeks[next]=scheduleWeek(user.plan,next,context.timeZone);
      await persist();return send(res,200,{plan:viewSchedule(user,user.workoutWeeks[next],context)});
    }
    if(req.method==='GET'&&path==='/api/me/activities')return send(res,200,{activities:user.activities||[]});
    if(req.method==='GET'&&path==='/api/me/workouts/history')return send(res,200,{history:user.workoutHistory||[]});
    if (path === '/api/me/progress/goal') {
      if (req.method === 'GET') return send(res,200,{goal:user.weeklyWorkoutGoal || null});
      if (req.method === 'DELETE') {
        delete user.weeklyWorkoutGoal;
        await persist();
        return send(res,200,{goal:null});
      }
      if (req.method === 'PUT') {
        const value = await body(req);
        if (!Number.isInteger(value?.target) || value.target < 1 || value.target > 7 ||
            (value.targetDate && !validDate(value.targetDate))) return send(res,400,{error:'Choose 1–7 workout days and a valid optional target date.'});
        user.weeklyWorkoutGoal = {target:value.target,targetDate:value.targetDate || null};
        await persist();
        return send(res,200,{goal:user.weeklyWorkoutGoal});
      }
    }
    if (path === '/api/me/readiness') {
      const date = url.searchParams.get('date');
      if (!validDate(date)) return send(res,400,{error:'Choose a valid check-in date.'});
      const entries = user.readinessCheckIns || [];
      const current = () => entries.find(item => item.date === date) || null;
      if (req.method === 'PUT') {
        const value = await body(req);
        const entry = {date, updatedAt: new Date().toISOString()};
        for (const key of ['sleepHours', ...readinessFields]) {
          const input = value?.[key];
          if (input == null) continue;
          if (!Number.isFinite(input) || (key === 'sleepHours' ? input < 0 || input > 24 : !Number.isInteger(input) || input < 1 || input > 5)) {
            return send(res,400,{error:'Check sleep hours and the 1–5 ratings.'});
          }
          entry[key] = input;
        }
        if (Object.keys(entry).length === 2) return send(res,400,{error:'Enter at least one readiness response.'});
        const index = entries.findIndex(item => item.date === date);
        if (index < 0) entries.push(entry);
        else entries[index] = entry;
        entries.sort((a,b) => a.date.localeCompare(b.date));
        user.readinessCheckIns = entries;
        await persist();
      }
      if (req.method === 'DELETE') {
        user.readinessCheckIns = entries.filter(item => item.date !== date);
        await persist();
        return send(res,200,{ok:true});
      }
      if (req.method === 'GET' || req.method === 'PUT') {
        return send(res,200,{entry:current(), classification:assessReadiness(current()),
          history:entries.slice(-14).map(item => ({date:item.date,...assessReadiness(item)})),
          guidance:currentTrainingGuidance(user)});
      }
    }
    if(req.method==='GET'&&path==='/api/me/nutrition'){
      const date=url.searchParams.get('date')||'';if(!validDate(date))return send(res,400,{error:'Choose a valid nutrition date.'});
      const weekStart = new Date(Date.parse(date+'T00:00:00Z') - 6*86400000).toISOString().slice(0,10);
      const weekMeals = (user.nutritionLogs || []).filter(item => item.date >= weekStart && item.date <= date);
      const weekWater = (user.waterEntries || []).filter(item => item.date >= weekStart && item.date <= date);
      const scheduledWeek=user.workoutWeeks?.[weekOf(date)];
      return send(res,200,{preferences:user.nutritionPreferences || {}, trainingDay:scheduledWeek?.days.some(day=>day.scheduledDate===date&&day.status==='planned') || false,
        week:{mealDays:new Set(weekMeals.map(item=>item.date)).size,waterDays:new Set(weekWater.map(item=>item.date)).size,
          calories:weekMeals.reduce((total,item)=>total+item.calories,0)},selections:user.nutritionSelections||{},logs:(user.nutritionLogs||[]).filter(x=>x.date===date),water:(user.waterEntries||[]).filter(x=>x.date===date),waterGoalMl:user.waterGoalMl||2000});
    }
    if(req.method==='PUT'&&path==='/api/me/nutrition'){
      const v=await body(req);
      if (!v || typeof v !== 'object' || Array.isArray(v)) return send(res,400,{error:'Choose valid nutrition settings.'});
      if (Object.hasOwn(v,'preferences')) {
        const preferences=v.preferences;
        if (!preferences || typeof preferences.pauseEstimates !== 'boolean' || typeof preferences.includeSnack !== 'boolean'
            || !['assessment','Eggetarian'].includes(preferences.diet)) return send(res,400,{error:'Choose valid meal preferences.'});
        user.nutritionPreferences={pauseEstimates:preferences.pauseEstimates,includeSnack:preferences.includeSnack,diet:preferences.diet};
        await persist();
        return send(res,200,{preferences:user.nutritionPreferences});
      }
      const date=v.date,meal=['Breakfast','Lunch','Snack','Dinner'].includes(v.meal)?v.meal:'';const mealId=typeof v.mealId==='string'&&v.mealId.length<=140?v.mealId:'';
      if(!validDate(date)||!meal||!mealId)return send(res,400,{error:'Choose a valid date, meal, and option.'});user.nutritionSelections=user.nutritionSelections||{};user.nutritionSelections[date]={...(user.nutritionSelections[date]||{}),[meal]:mealId};await persist();return send(res,200,{selections:user.nutritionSelections[date]});
    }
    const nutritionLogMatch=path.match(/^\/api\/me\/nutrition\/logs\/([a-f0-9]{32})$/);
    if((req.method==='POST'&&path==='/api/me/nutrition/logs')||(req.method==='PUT'&&nutritionLogMatch)){
      const v=await body(req),meal=['Breakfast','Lunch','Snack','Dinner'].includes(v.meal)?v.meal:'';
      if(!validDate(v.date)||!meal||typeof v.mealId!=='string'||v.mealId.length>140||typeof v.name!=='string'||!v.name.trim()||v.name.length>120)return send(res,400,{error:'Choose a valid meal to log.'});
      const fields=['calories','proteinG','carbsG','fatG'];if(fields.some(k=>!Number.isFinite(v[k])||v[k]<0||v[k]>2500))return send(res,400,{error:'Enter valid estimated nutrition values.'});
      user.nutritionLogs ||= [];
      const prior=nutritionLogMatch && user.nutritionLogs.find(item=>item.id===nutritionLogMatch[1]&&item.date===v.date);
      if(nutritionLogMatch&&!prior)return send(res,404,{error:'Meal log not found.'});
      if(!prior&&user.nutritionLogs.filter(x=>x.date===v.date).length>=24)return send(res,429,{error:'This date already has the maximum number of meal logs.'});
      if(!prior&&v.mealId!=='custom'){
        const existing=user.nutritionLogs.find(item=>item.date===v.date&&item.meal===meal&&item.mealId===v.mealId);
        if(existing)return send(res,200,{entry:existing});
      }
      const entry={id:prior?.id||newId(),date:v.date,meal,mealId:v.mealId,name:v.name.trim(),calories:Math.round(v.calories),proteinG:Math.round(v.proteinG),carbsG:Math.round(v.carbsG),fatG:Math.round(v.fatG),loggedAt:prior?.loggedAt||new Date().toISOString()};
      if(prior)user.nutritionLogs[user.nutritionLogs.indexOf(prior)]=entry;
      else user.nutritionLogs.unshift(entry);
      await persist();
      return send(res,prior?200:201,{entry});
    }
    if(req.method==='DELETE'&&nutritionLogMatch){const date=url.searchParams.get('date')||'';user.nutritionLogs=user.nutritionLogs||[];const before=user.nutritionLogs.length;user.nutritionLogs=user.nutritionLogs.filter(x=>!(x.id===nutritionLogMatch[1]&&x.date===date));if(before===user.nutritionLogs.length)return send(res,404,{error:'Meal log not found.'});await persist();return send(res,200,{ok:true});}
    if(req.method==='PUT'&&path==='/api/me/nutrition/water/goal'){
      const v=await body(req);if(!Number.isInteger(v.goalMl)||v.goalMl<500||v.goalMl>7000)return send(res,400,{error:'Choose a hydration goal from 500 to 7,000 ml.'});user.waterGoalMl=v.goalMl;await persist();return send(res,200,{waterGoalMl:user.waterGoalMl});
    }
    if(req.method==='POST'&&path==='/api/me/nutrition/water'){
      const v=await body(req);if(!validDate(v.date)||!Number.isInteger(v.amountMl)||v.amountMl<50||v.amountMl>2000)return send(res,400,{error:'Add a valid water amount (50–2,000 ml).'});
      user.waterEntries=user.waterEntries||[];if(user.waterEntries.filter(x=>x.date===v.date).length>=40)return send(res,429,{error:'This date already has the maximum number of water entries.'});const entry={id:newId(),date:v.date,amountMl:v.amountMl,loggedAt:new Date().toISOString()};user.waterEntries.unshift(entry);await persist();return send(res,201,{entry});
    }
    const waterMatch=path.match(/^\/api\/me\/nutrition\/water\/([a-f0-9]{32})$/);
    if(req.method==='DELETE'&&waterMatch){const date=url.searchParams.get('date')||'';user.waterEntries=user.waterEntries||[];const before=user.waterEntries.length;user.waterEntries=user.waterEntries.filter(x=>!(x.id===waterMatch[1]&&x.date===date));if(before===user.waterEntries.length)return send(res,404,{error:'Water entry not found.'});await persist();return send(res,200,{ok:true});}
    if(req.method==='POST'&&path==='/api/me/activities'){
      const v=await body(req);if(typeof v.exercise!=='string'||v.exercise.length>100||!Number.isInteger(v.minutes)||v.minutes<1||v.minutes>600||!Number.isInteger(v.sets)||v.sets<1||v.sets>100||!Number.isInteger(v.reps)||v.reps<1||v.reps>1000)return send(res,400,{error:'Invalid activity record.'});
      const setLogs=Array.isArray(v.setLogs)?v.setLogs.slice(0,100).map((x,i)=>({setNumber:i+1,reps:Number(x.reps),weightKg:Number.isFinite(x.weightKg)&&x.weightKg>=0&&x.weightKg<=500?x.weightKg:null})):[];
      if(setLogs.some(x=>!Number.isInteger(x.reps)||x.reps<1||x.reps>1000)||setLogs.length&&setLogs.length!==v.sets)return send(res,400,{error:'Set records must match the completed set count.'});
      const context=workoutContext(req,user);
      user.activities=user.activities||[];const entry={id:newId(),exercise:v.exercise,kind:v.kind==='workout'?'workout':undefined,minutes:v.minutes,sets:v.sets,reps:v.reps,weightKg:Number.isFinite(v.weightKg)&&v.weightKg>=0&&v.weightKg<=500?v.weightKg:null,setLogs,completedAt:context.now.toISOString(),completedDate:context.today};user.activities.unshift(entry);await persist();return send(res,201,{activity:entry});
    }
    return send(res,404,{error:'API route not found.'});
  }
  return null;
}
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost');const response=await api(req,res,url);if(response!==null)return;
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res,405,{error:'Method not allowed.'});
    if (/^\/api(?:\/|$)/.test(url.pathname)) return send(res,404,{error:'API route not found.'});
    const files = serveBuiltWeb ? appRoot : webRoot;
    const path = decodeURIComponent(url.pathname);
    const target = resolve(files, '.' + (path === '/' ? (serveBuiltWeb ? '/index.html' : '/standalone.html') : path));
    const route = relative(files, target);
    if (route === '..' || route.startsWith('..' + sep) ||
        route.split(sep).some(part => part.startsWith('.')) ||
        (!serveBuiltWeb && !/^(?:standalone\.(?:html|js)|public[\\/])/.test(route))) {
      return send(res,404,{error:'File not found.'});
    }
    let content, extension = extname(target);
    try { content = await readFile(target); }
    catch (error) {
      if (!['ENOENT','EISDIR'].includes(error.code)) throw error;
      if (!serveBuiltWeb || extension || !req.headers.accept?.includes('text/html')) return send(res,404,{error:'File not found.'});
      content = await readFile(join(appRoot, 'index.html'));
      extension = '.html';
    }
    res.writeHead(200, {
      'content-type': mime[extension] || 'application/octet-stream',
      'cache-control': serveBuiltWeb && /^assets[\\/]/.test(route) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'content-security-policy': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: https:; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'"
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  }catch(e){send(res,e.status||500,{error:e.status?e.message:'Unexpected server error.'});if(!e.status)console.error(e);}
});
if (serveBuiltWeb) await readFile(join(appRoot, 'index.html'));
await loadStore();server.listen(port,host,()=>{console.log(`FitSpark server: http://127.0.0.1:${port}`);if(!production&&process.env.FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS==='1'){setTimeout(()=>void discoverMissingExerciseVideos(),1500);const quotaResetCheck=setInterval(()=>{if(youtubeQuota.day!==youtubeQuotaDay())void discoverMissingExerciseVideos()},60*60*1000);quotaResetCheck.unref?.()}});
