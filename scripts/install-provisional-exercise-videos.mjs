import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { catalogIdentities } from '../services/api/exercise-search.mjs';
import { exerciseIdentityKey as normalize } from '../apps/web/src/lib/exercise-identity.mjs';
import { hasFunctionalVideoReview, youtubeDurationSeconds } from '../services/api/exercise-videos.mjs';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const dataDirectory = process.env.FITSPARK_DATA_DIR
  ? pathToFileURL(resolve(process.env.FITSPARK_DATA_DIR) + '/')
  : new URL('../data/', import.meta.url);
const dbPath = new URL('exercise-video-db.json', dataDirectory);
const original = await readFile(dbPath, 'utf8');
const db = JSON.parse(original);
const catalog = await read('../services/api/exercise-catalog.json');
const identities = catalogIdentities(catalog);
const groups = [...new Set(identities.values())];
const finalRecovery = process.argv.includes('--final-recovery');
const batchId = finalRecovery ? 'final-bulk-recovery' : 'phase13-2026-12-03';
const provisional = db.provisionalByCanonicalId ?? {};
const recordsFor = identity => [db.byCanonicalId?.[identity.representative.id],
  ...identity.aliases.map(name => db.byName[normalize(name)])].filter(Boolean);

async function save() {
  const temporary = new URL(`exercise-video-db.${randomUUID()}.tmp`, dataDirectory);
  try {
    await writeFile(temporary, JSON.stringify(db, null, 2), { flag: 'wx', mode: 0o600 });
    if (await readFile(dbPath, 'utf8') !== original) throw new Error('Video database changed during the batch. Retry with the API stopped.');
    await replaceWithRetry(temporary, dbPath);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function replaceWithRetry(temporary, destination) {
  for (let attempt = 0; ; attempt++) {
    try { await rename(temporary, destination); return; }
    catch (error) {
      if (attempt >= 7 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await delay(100 * (attempt + 1));
    }
  }
}

if (process.argv[2] === '--rollback') {
  let removed = 0;
  for (const [id, assignment] of Object.entries(provisional)) {
    if (assignment.batchId !== batchId) continue;
    delete provisional[id];
    removed++;
  }
  if (removed) {
    if (!Object.keys(provisional).length) delete db.provisionalByCanonicalId;
    await save();
  }
  console.log(JSON.stringify({ batchId, removed }));
  process.exit();
}

const baseline = { canonical: groups.length, working: 0, professional: 0, functional: 0,
  legacy: 0, playbackRecorded: 0, provisional: 0, missing: 0 };
const missing = new Map();
for (const identity of groups) {
  const id = identity.representative.id;
  const scoped = db.byCanonicalId?.[id]?.currentVideo;
  const named = identity.aliases.map(name => db.byName[normalize(name)]?.currentVideo).filter(Boolean);
  const current = scoped || named.find(video => video.verificationStatus === 'approved') || named[0];
  if (current) {
    baseline.working++;
    if (current.playbackVerifiedAt) baseline.playbackRecorded++;
    if (current.verificationStatus === 'approved') baseline.professional++;
    else if (recordsFor(identity).some(record => record.currentVideo === current && hasFunctionalVideoReview(current, record))) baseline.functional++;
    else baseline.legacy++;
  } else if (provisional[id] && (!process.argv.includes("--install") || provisional[id].batchId !== batchId)) baseline.provisional++;
  else missing.set(id, identity);
}
baseline.missing = missing.size;
const configuredSearchLimit = 80;
console.log(JSON.stringify({ baseline }));
if (!process.argv.includes('--install')) process.exit();

const report = await read('../reports/exercise-video-phase12.json');
const research = await read('../reports/exercise-video-phase10.json');
const archive = await read(new URL('exercise-video-archive.json', dataDirectory));
const quotaPath = new URL('youtube-quota.json', dataDirectory);
const quota = await read(quotaPath);
const confidence = new Map(report.assignments.map(row =>
  [`${identities.get(row.exerciseId)?.representative.id}:${row.videoId}`, row.confidence]));
const leads = new Map([...missing.keys()].map(id => [id, new Set()]));
function add(exerciseId, videoId) {
  const id = identities.get(exerciseId)?.representative.id;
  if (/^[\w-]{11}$/.test(videoId || '')) leads.get(id)?.add(videoId);
}
const phase12Scope = {};
for (const row of report.assignments) {
  const counts = phase12Scope[row.confidence] ??= { evaluated: 0, alreadyAssigned: 0 };
  const id = identities.get(row.exerciseId)?.representative.id;
  if (missing.has(id)) {
    counts.evaluated++;
    add(id, row.videoId);
  } else {
    counts.alreadyAssigned++;
  }
}
for (const row of research.remaining) {
  for (const video of [...row.leads, ...row.discovered]) add(row.id, video.videoId || video.id);
}
for (const [id, identity] of missing) {
  for (const record of recordsFor(identity)) {
    for (const video of record.candidateVideos || []) add(id, video.videoId);
  }
  for (const name of identity.aliases) {
    for (const video of archive[normalize(name)] || []) add(id, video.videoId);
  }
}

const apiKey = process.env.FITSPARK_YOUTUBE_API_KEY;
if (!apiKey) throw new Error('YouTube Data API key is unavailable.');
const apiUsage = { metadataRequests: 0, searchRequests: 0, formatRequests: 0, publisherDiscoveryRequests: 0, projectSearchesRecorded: quota.searchRequests,
  projectSearchQuotaDatePacific: quota.day, configuredSearchLimit };
async function youtube(resource, params) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  url.search = new URLSearchParams({ ...params, key: apiKey });
  if (resource === 'search') apiUsage.searchRequests++;
  else if (resource === 'videos') apiUsage.metadataRequests++;
  else apiUsage.publisherDiscoveryRequests++;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(`YouTube ${resource} returned HTTP ${response.status} (${detail.error?.errors?.[0]?.reason || 'unknown'}).`);
  }
  return response.json();
}

const videos = new Map();
const ids = [...new Set([...leads.values()].flatMap(set => [...set]))];
async function loadVideos(ids) {
  for (let offset = 0; offset < ids.length; offset += 50) {
    const { items } = await youtube('videos', { part: 'snippet,status,contentDetails', id: ids.slice(offset, offset + 50).join(',') });
    for (const item of items) videos.set(item.id, item);
  }
}
await loadVideos(ids);

const publishers = /^(?:rehabmy patient|rehabmypatient|rehab my patient|acefitness|ace fitness|nasm|national academy of sports medicine nasm|physiotutors|e3rehab|e3 rehab|squat university|muscle strength|muscle and strength|scotthermanfitness|baptist health|hss|hospital for special surgery|mayo clinic|cleveland clinic|bodybuilding com|stronger by science|renaissance periodization)$/;
const risk = /\b(?:advanced|plyometric|jump|jumps|explosive|jerk|snatch|clean|handstand|muscle up|deadlift|rehabilitation|post surgery|nerve glide|pregnancy)\b/;
const unsuitable = /(?:#shorts?\b|\breels?\b|\btiktok\b|\bai generated\b|\bgenerated (?:by|with) ai\b|\bcompilation\b|\bvirtual instructor\b|\b3d animation\b|\/shorts\/)/i;
const matchKey = value => normalize(value).replace(/\b(curls|squats|presses|raises|rows|lunges|swings|stretches|dips|ups|extensions)\b/g,
  word => word === 'presses' ? 'press' : word === 'stretches' ? 'stretch' : word.slice(0, -1));
function exactTitle(title, names) {
  const cleaned = title.replace(/^how to (?:do|perform) (?:an? |the )?/i, '')
    .replace(/\s*(?:\||–|—)\s*(?:proper form.*|exercise demonstration|nasm)$/i, '');
  const first = cleaned.split('|')[0].trim();
  const remaining = cleaned.split('|').slice(1).map(normalize);
  return names.includes(matchKey(first)) && remaining.every(part =>
    /^(?:chest|back|shoulder|legs|arms|core|functional|band|strength and conditioning exercises|proper form technique|nasm)$/.test(part));
}

// Publisher upload lists provide discovery without using search.list quota.
const discovered = new Set();
const discoveryErrors = [];
const targetChannels = new Map([...videos.values()].filter(item =>
  /^(?:rehab ?my ?patient|ace ?fitness|nasm|physiotutors|e3 ?rehab|squat university)$/.test(normalize(item.snippet.channelTitle)))
  .map(item => [item.snippet.channelId, item.snippet.channelTitle]));
targetChannels.set('UCjWgUFeyDbeQ3Q_eVCup_7Q', 'National Academy of Sports Medicine (NASM)');
targetChannels.set('UC_VQDInMfY5HoPn8w9OmuFw', 'Physiotutors');
const missingNames = [...missing].map(([id, identity]) => [id, identity.aliases.map(matchKey)]);
if (targetChannels.size) {
  const { items: channels } = await youtube('channels', { part: 'contentDetails', id: [...targetChannels.keys()].join(',') });
  for (const channel of channels) {
    const playlistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) continue;
    let pageToken;
    let pages = 0;
    try {
      do {
        const page = await youtube('playlistItems', { part: 'snippet,contentDetails',
          playlistId, maxResults: '50', ...(pageToken ? { pageToken } : {}) });
        for (const entry of page.items) {
          const videoId = entry.contentDetails?.videoId;
          if (!/^[\w-]{11}$/.test(videoId || '')) continue;
          for (const [id, names] of missingNames) {
            if (!exactTitle(entry.snippet.title, names)) continue;
            leads.get(id).add(videoId);
            if (!ids.includes(videoId)) discovered.add(videoId);
          }
        }
        pageToken = page.nextPageToken;
        pages++;
      } while (pageToken && pages < 200);
      if (pageToken) discoveryErrors.push({ publisher: targetChannels.get(channel.id), reason: 'Reached 200 playlist pages' });
      console.log(JSON.stringify({ publisher: targetChannels.get(channel.id), pagesScanned: pages }));
    } catch (error) {
      discoveryErrors.push({ publisher: targetChannels.get(channel.id), reason: error.message });
    }
  }
  await loadVideos([...discovered]);
}

function evaluate(identity, id, videoId) {
  const exercise = identity.representative;
  const records = recordsFor(identity);
  if (confidence.get(`${id}:${videoId}`) === 'mismatch' || records.some(record =>
    record.candidateReviews?.[videoId]?.rejectionReason ||
    record.candidateReviews?.[videoId]?.verificationStatus === 'rejected' ||
    record.unavailableVideo?.videoId === videoId)) return 'excluded by prior evidence';
  const item = videos.get(videoId);
  const region = item?.contentDetails?.regionRestriction;
  if (item?.status?.privacyStatus !== 'public' || item.status.embeddable !== true ||
    region?.blocked?.includes('IN') || (region?.allowed && !region.allowed.includes('IN'))) return 'public embedding in India unconfirmed';
  const { title, channelTitle, description } = item.snippet;
  if (!publishers.test(normalize(channelTitle))) return 'publisher credibility unconfirmed';
  const seconds = youtubeDurationSeconds(item.contentDetails?.duration);
  if (!seconds || seconds < 15 || unsuitable.test(`${title} ${description}`.replace(/AI-generated/gi, 'AI generated'))) return 'short form or unsuitable metadata';
  if (risk.test(normalize(`${exercise.name} ${exercise.category} ${exercise.difficulty}`))) return 'movement requires technique review';
  const names = identity.aliases.map(matchKey);
  if (!exactTitle(title, names)) return 'exact exercise title or variation unconfirmed';
  const gear = normalize(exercise.equipmentGroup);
  const equipment = /\b(barbell|dumbbell|kettlebell|cable|machine|band|smith|trx|bosu)\b/g;
  const required = [...new Set(gear.match(equipment) || [])];
  if (required.length && !required.some(word => normalize(title).split(' ').includes(word))) return 'equipment unconfirmed';
  const sameNames = catalog.filter(row => normalize(row.name) === normalize(exercise.name));
  if (sameNames.some(row => identities.get(row.id) !== identity &&
    normalize(row.equipmentGroup) !== gear) && !required.length) return 'same-name equipment variation unconfirmed';
  const body = matchKey(description);
  if (!names.some(name => ` ${body} `.includes(` ${name} `)) ||
    !/\b(?:start|stand|sit|lie|hold|raise|lift|lower|bend|extend|return|keep|place|pull|push|squeeze|step|rotate|move|stretch)\b/.test(body)) return 'description lacks movement evidence';
  return null;
}

const reasons = {};
const remaining = [];
const installed = [];
const publisherCounts = {};
const metadataRetrievedAt = new Date().toISOString();
const formatChecks = new Map();
async function standardFormat(videoId) {
  if (youtubeDurationSeconds(videos.get(videoId).contentDetails.duration) > 180) return true;
  if (!formatChecks.has(videoId)) {
    apiUsage.formatRequests++;
    const url = new URL('https://www.youtube.com/shorts/' + videoId);
    let standard = false;
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const location = response.headers.get('location');
      if (location && [301, 302, 303, 307, 308].includes(response.status)) {
        const target = new URL(location, url);
        standard = target.origin === url.origin && target.pathname === '/watch' && target.searchParams.get('v') === videoId;
      }
      await response.body?.cancel();
    } catch {
      // A failed format check leaves the candidate pending.
    }
    formatChecks.set(videoId, standard);
  }
  return formatChecks.get(videoId);
}
if (finalRecovery) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', dateStyle: 'short' }).format(new Date());
  let used = quota.day === day ? quota.searchRequests : 0;
  apiUsage.projectSearchQuotaDatePacific = day;
  apiUsage.projectSearchesRecorded = used;
  const priority = [...missing].sort(([a], [b]) => leads.get(a).size - leads.get(b).size);
  for (const [id, identity] of priority) {
    if (used >= configuredSearchLimit) break;
    const exercise = identity.representative;
    if (risk.test(normalize(`${exercise.name} ${exercise.category} ${exercise.difficulty}`))) continue;
    if ([...leads.get(id)].some(videoId => !evaluate(identity, id, videoId))) continue;
    const current = await read(quotaPath);
    used = Math.max(used, current.day === day ? current.searchRequests : 0);
    if (used >= configuredSearchLimit) break;
    const temporary = new URL(`youtube-quota.${randomUUID()}.tmp`, dataDirectory);
    await writeFile(temporary, JSON.stringify({ day, searchRequests: ++used }), { flag: 'wx', mode: 0o600 });
    try {
      await replaceWithRetry(temporary, quotaPath);
    } catch (error) {
      discoveryErrors.push({ publisher: 'YouTube Search', reason: `Could not reserve quota: ${error.code}` });
      break;
    } finally {
      await rm(temporary, { force: true });
    }
    apiUsage.projectSearchesRecorded = used;
    try {
      const result = await youtube('search', { part: 'snippet', type: 'video', maxResults: '10',
        q: `${exercise.name} exercise demonstration`, videoEmbeddable: 'true', regionCode: 'IN' });
      const found = result.items.filter(row => exactTitle(row.snippet.title, identity.aliases.map(matchKey)))
        .map(row => row.id.videoId).filter(Boolean);
      await loadVideos(found.filter(videoId => !videos.has(videoId)));
      for (const videoId of found) add(id, videoId);
    } catch (error) {
      discoveryErrors.push({ publisher: 'YouTube Search', reason: error.message });
      break;
    }
  }
}
for (const [id, identity] of missing) {
  const outcomes = {};
  const candidates = [...leads.get(id)].sort((a, b) => {
    const rank = { high: 3, possible: 2, low: 1 };
    return (rank[confidence.get(`${id}:${b}`)] || 0) - (rank[confidence.get(`${id}:${a}`)] || 0);
  });
  const eligible = [];
  for (const videoId of candidates) {
    let reason = evaluate(identity, id, videoId);
    if (!reason && !(await standardFormat(videoId))) reason = 'standard video format unconfirmed';
    if (!reason) eligible.push(videoId);
    else {
      outcomes[reason] = (outcomes[reason] || 0) + 1;
      reasons[reason] = (reasons[reason] || 0) + 1;
    }
  }
  if (!eligible.length) {
    remaining.push({ id, exercise: identity.representative.name, candidates: candidates.length, reasons: outcomes });
    continue;
  }
  const videoId = eligible[0];
  const item = videos.get(videoId);
  const { title, channelTitle: channel, channelId, thumbnails } = item.snippet;
  const duration = item.contentDetails.duration;
  provisional[id] = {
    batchId, provider: 'youtube', videoId, title, channel, channelId, duration,
    durationSeconds: youtubeDurationSeconds(duration), thumbnail: thumbnails?.high?.url || null,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`,
    verificationStatus: 'provisional', metadataRetrievedAt
  };
  installed.push({ id, exercise: identity.representative.name, ...provisional[id] });
  publisherCounts[channel] = (publisherCounts[channel] || 0) + 1;
}
if (installed.length) {
  db.provisionalByCanonicalId = provisional;
  await save();
}
const summary = { batchId, baseline, phase12Assignments: report.candidateAssignments,
  phase12Confidence: report.confidenceCounts, phase12Scope,
  coverage: {
    totalExercises: baseline.canonical, existingDemonstrations: baseline.working,
    newlyInstalledProvisional: installed.length, newlyFunctionallyVerified: 0,
    professionallyApproved: baseline.professional, functionallyVerified: baseline.functional,
    legacyWithIncompleteReview: baseline.legacy,
    assigned: baseline.working + baseline.provisional + installed.length, missing: remaining.length
  },
  candidateAssignmentsEvaluated: [...leads.values()].reduce((sum, set) => sum + set.size, 0),
  uniqueVideosRequested: ids.length + discovered.size, discoveredVideos: discovered.size,
  discoveryPublishers: [...targetChannels.values()], discoveryErrors, uniqueVideosReturned: videos.size, publisherCounts, reasons,
  installed, remaining, apiUsage, expensesINR: 0 };
await writeFile(new URL(finalRecovery ? '../tmp/final-video-recovery.json' : '../reports/exercise-video-phase13.json', import.meta.url), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, installed: installed.length, remaining: remaining.length }));
