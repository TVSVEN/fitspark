import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { exerciseVideoMatchScore, youtubeDurationSeconds } from '../services/api/exercise-videos.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async path => JSON.parse(await readFile(join(root, path), 'utf8'));
const catalog = await readJson('services/api/exercise-catalog.json');
const database = await readJson('data/exercise-video-db.json');
const snapshots = [
  'aa4eaed2846fd1a5ecb4a0b817b39716bbb0b623',
  'e4e7fd12383589ee1aad928a1fbeaa73a0da88b7',
  'd160eb0667c0b5335b2d767f7c365a7a0c0f732a',
  '51b4c63625abd0afa1b47e9daf12adbcc373a2d1',
  '57662f2dee8a6cf17e5217d57bcbb136d6d3c433',
  '7e9f0b0bcf9bc993ff443a6a40f4c192edcd3fdf',
  '90a97b5b70b8dc95085505fb4a59dee6efc87550',
  '96d9d2d07032bbfe88c76202c4324128dcae9996',
  'bba55482b1b3d61b807630edf5e1dbc79b0f09c5',
  'c221c16a13de3e9b83a0e1bd025162122bc99671',
  'c2f0cbe3cf7a0d98ff1d44d8437b74ee307b0012',
  'cdd9e9ba77d1bf0dff8bbc2f4092df844f12677c',
  'de0febdee8e00ea4e8c4490dce18501fe449c787',
  'fd4f551c49cd58c7e97f6da3959439e11587dfa1'
];
const archives = snapshots.map(oid => {
  try {
    return JSON.parse(execFileSync('git', ['cat-file', 'blob', oid], {
      cwd: root, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore']
    })).byName;
  } catch {
    return null;
  }
});
const researchedReplacements = {
  'single arm dumbbell floor press': ['csvfESQaMeU']
};
const key = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const links = record => [record, record?.currentVideo, record?.alternativeVideo, record?.unavailableVideo, ...record?.candidateVideos || []]
  .filter(item => /^[\w-]{11}$/.test(item?.videoId || ''));
const allIds = [...new Set([...archives, database.byName].flatMap(records =>
  Object.values(records || {}).flatMap(record => links(record).map(item => item.videoId))).concat(Object.values(researchedReplacements).flat()))];
const live = new Map();
const metadataCheckedAt = new Date().toISOString();
const apiChecks = [];
if (process.argv.includes('--youtube')) {
  const config = await readFile(join(root, 'services/api/.env'), 'utf8').catch(() => '');
  const apiKey = process.env.FITSPARK_YOUTUBE_API_KEY || config.match(/^FITSPARK_YOUTUBE_API_KEY\s*=\s*(.+)$/m)?.[1].trim().replace(/^['"]|['"]$/g, '');
  if (!apiKey) apiChecks.push({ error: 'YouTube API key missing' });
  for (let i = 0; apiKey && i < allIds.length; i += 50) {
    const ids = allIds.slice(i, i + 50);
    try {
      const query = new URLSearchParams({ part: 'snippet,status,contentDetails', id: ids.join(','), key: apiKey });
      const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${query}`, { signal: AbortSignal.timeout(15000) });
      const body = await response.json();
      apiChecks.push({ status: response.status, requested: ids.length, returned: body.items?.length ?? 0,
        errorReasons: body.error?.errors?.map(error => error.reason) || [] });
      if (!response.ok) break;
      const items = new Map(body.items.map(item => [item.id, item]));
      for (const id of ids) live.set(id, items.get(id) || null);
    } catch (error) {
      apiChecks.push({ error: error.cause?.code || error.name });
      break;
    }
  }
}

async function auditApi(script, seed, compareBatch = false) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const dataDir = await mkdtemp(join(tmpdir(), 'fitspark-video-audit-'));
  await writeFile(join(dataDir, 'exercise-video-db.json'), JSON.stringify(seed));
  const child = spawn(process.execPath, [script], {
    cwd: root, env: { ...process.env, PORT: String(port), FITSPARK_DATA_DIR: dataDir,
      FITSPARK_DISABLE_LOCAL_ENV: '1', FITSPARK_YOUTUBE_API_KEY: '', FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS: '0' }
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  const stopped = once(child, 'close');
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100 && !ready && child.exitCode === null; i++) {
      ready = await fetch(`${base}/api/health`).then(r => r.ok).catch(() => false);
      if (!ready) await delay(50);
    }
    if (!ready) throw new Error(`Audit API did not start. ${logs}`);
    const videos = new Map();
    for (let i = 0; i < catalog.length; i += 20) {
      await Promise.all(catalog.slice(i, i + 20).map(async exercise => {
        const response = await fetch(`${base}/api/exercises/${exercise.id}`);
        if (!response.ok) throw new Error(`Detail request failed for ${exercise.id} with HTTP ${response.status}`);
        videos.set(exercise.id, (await response.json()).video);
      }));
    }
    if (compareBatch) {
      const registration = await fetch(`${base}/api/auth/register`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fullName: 'Video Audit', email: 'audit@example.test', password: 'audit-only-password' })
      });
      if (!registration.ok) throw new Error(`Audit registration returned HTTP ${registration.status}`);
      const headers = { 'content-type': 'application/json', cookie: registration.headers.get('set-cookie').split(';')[0] };
      for (let i = 0; i < catalog.length; i += 20) {
        const exercises = catalog.slice(i, i + 20).map(({ id, name, phase }) => ({ exerciseId: id, name, phase }));
        const response = await fetch(`${base}/api/exercises/videos`, { method: 'POST', headers, body: JSON.stringify({ exercises }) });
        if (!response.ok) throw new Error(`Batch lookup returned HTTP ${response.status}`);
        const { referenceVideos } = await response.json();
        for (const { exerciseId, name, phase } of exercises) {
          if (referenceVideos[JSON.stringify([name, exerciseId, phase])]?.videoId !== videos.get(exerciseId)?.videoId) {
            throw new Error(`Detail and batch assignments differ for ${exerciseId}`);
          }
        }
      }
    }
    return videos;
  } finally {
    child.kill();
    await stopped;
    await rm(dataDir, { recursive: true, force: true });
  }
}

const current = await auditApi('services/api/server.mjs', database, true);
let before;
if (process.argv.includes('--baseline')) {
  before = await auditApi('tmp/video-recovery-baseline/server.mjs',
    await readJson('tmp/video-recovery-baseline/exercise-video-db.json'));
}

const cachedMetadata = new Map();
let cachedMetadataDate = null;
const metadataArg = process.argv.indexOf('--reuse-metadata');
if (metadataArg >= 0) {
  const cached = await readJson(process.argv[metadataArg + 1]);
  const age = Date.now() - Date.parse(cached.generatedAt);
  if (age >= 0 && age <= 24 * 3600000 && cached.apiChecks?.some(check => check.status === 200)) {
    cachedMetadataDate = cached.generatedAt;
    for (const row of cached.exercises) for (const item of [
      row.liveMetadata, ...row.archivedReferences, ...row.manualReviewCandidates, ...row.researchedReplacements
    ]) {
      if (item?.videoId && item.publicStatus !== 'unchecked') cachedMetadata.set(item.videoId,item);
    }
  }
}

function describe(videoId, exerciseName) {
  const cached = !live.has(videoId) && cachedMetadata.get(videoId);
  if (cached) return {
    videoId, url: `https://www.youtube.com/watch?v=${videoId}`,
    title: cached.title, channel: cached.channel ?? null, durationSeconds: cached.durationSeconds,
    publicStatus: cached.publicStatus, embeddingAllowedInIndia: cached.embeddingAllowedInIndia,
    titleMatchScore: exerciseVideoMatchScore(exerciseName,cached.title || ''),
    playbackStatus: playback?.results[videoId]?.status ?? cached.playbackStatus ?? 'not-tested',
    verificationStatus:'manual-review-required'
  };
  const item = live.get(videoId);
  const region = item?.contentDetails?.regionRestriction;
  const playableByMetadata = item?.status?.privacyStatus === 'public' && item.status.embeddable === true
    && !region?.blocked?.includes('IN') && (!region?.allowed || region.allowed.includes('IN'));
  return {
    videoId, url: `https://www.youtube.com/watch?v=${videoId}`,
    title: item?.snippet?.title ?? null,
    channel: item?.snippet?.channelTitle ?? null,
    durationSeconds: youtubeDurationSeconds(item?.contentDetails?.duration),
    publicStatus: item?.status?.privacyStatus ?? (live.has(videoId) ? 'not-returned' : 'unchecked'),
    embeddingAllowedInIndia: item ? playableByMetadata : null,
    titleMatchScore: item ? exerciseVideoMatchScore(exerciseName, item.snippet?.title) : null,
    playbackStatus: playback?.results[videoId]?.status ?? 'not-tested',
    verificationStatus: 'manual-review-required'
  };
}

const playbackArg = process.argv.indexOf('--playback-results');
const playback = playbackArg < 0 ? null : await readJson(process.argv[playbackArg + 1]);
const phaseCandidatesArg = process.argv.indexOf('--phase-playback-candidates');
const phaseCandidates = phaseCandidatesArg < 0 ? null : new Set(
  (await readJson(process.argv[phaseCandidatesArg + 1])).map(candidate => JSON.stringify([key(candidate.name), candidate.id]))
);
const comparisonArg = process.argv.indexOf('--comparison-report');
const comparison = comparisonArg < 0 ? null : await readJson(process.argv[comparisonArg + 1]);
const beforePhase = new Map(comparison?.exercises.map(item => [item.exerciseId,item]) || []);
const priorityArg = process.argv.indexOf('--priorities');
const priorities = priorityArg < 0 ? null : await readJson(process.argv[priorityArg + 1]);
const rows = catalog.map(exercise => {
  const exerciseKey = key(exercise.name), record = database.byName[exerciseKey];
  const workoutPriority = priorities?.[exercise.name] || {};
  const video = current.get(exercise.id), old = before?.get(exercise.id);
  const browserCheck = playback?.results[video?.videoId];
  const previous = new Map();
  for (const [index, archive] of archives.entries()) {
    for (const item of links(archive?.[exerciseKey])) {
      if (!previous.has(item.videoId)) previous.set(item.videoId, snapshots[index]);
    }
  }
  const archivedReferences = [...previous].map(([id, snapshot]) => ({ snapshot, ...describe(id, exercise.name), reviewDecision: record?.candidateReviews?.[id] ?? null }));
  return {
    exerciseId: exercise.id, exerciseName: exercise.name, category: exercise.category,
    equipment: exercise.equipmentGroup, phase: exercise.phase,
    ...(priorities ? {workoutPriority} : {}),
    recoveryQueue: workoutPriority.recoveryQueue ?? null,
    professionalQueue: workoutPriority.professionalQueue ?? null,
    equivalenceSource: record?.equivalenceSource ?? null,
    storedVideoId: record?.videoId ?? null, storedVideoUrl: record?.videoUrl ?? null,
    beforeVideoId: old?.videoId ?? null, phaseBeforeVideoId: beforePhase.get(exercise.id)?.videoId ?? null, videoId: video?.videoId ?? null, videoUrl: video?.watchUrl ?? null,
    videoAvailability: video ? 'assignment-returned' : 'missing-assignment',
    missingVideo: !video,
    playbackStatus: browserCheck?.status === 'playing' || video?.playbackVerifiedAt
      ? 'browser-playback-verified' : browserCheck?.status ?? 'not-tested',
    playbackVerifiedAt: browserCheck?.status === 'playing' ? playback.checkedAt : video?.playbackVerifiedAt ?? null,
    browserPlaybackCheck: browserCheck ?? null,
    verificationStatus: video?.verificationStatus ?? record?.verificationStatus ?? 'missing',
    lastValidationDate: video && live.has(video.videoId) ? metadataCheckedAt : video?.lastValidationDate ?? null,
    rejectionReason: record?.rejectionReason ?? null,
    assignmentNote: video ? null : record?.videoId ? 'Stored reference requires review before assignment' : 'No current video reference',
    liveMetadata: video ? describe(video.videoId, exercise.name) : null,
    manualReviewCandidates: links(record).filter((item, index, all) => all.findIndex(other => other.videoId === item.videoId) === index)
      .map(item => ({ ...describe(item.videoId, exercise.name), rejectionReason: record.candidateReviews?.[item.videoId]?.rejectionReason ?? null })),
    researchedReplacements: (researchedReplacements[exerciseKey] || []).map(id => describe(id, exercise.name)),
    archivedReferences
  };
});
const count = predicate => ({ catalogEntries: rows.filter(predicate).length,
  uniqueExerciseNames: new Set(rows.filter(predicate).map(row => key(row.exerciseName))).size });
const archivedPairs = new Map();
for (const row of rows) {
  for (const candidate of row.archivedReferences) {
    archivedPairs.set(JSON.stringify([key(row.exerciseName),candidate.videoId]), {row,candidate});
  }
}
const archivedAssessments = [...archivedPairs.values()];
const eligibleForReview = ({row,candidate}) => row.missingVideo && candidate.embeddingAllowedInIndia &&
  candidate.playbackStatus !== 'unavailable' && !candidate.reviewDecision;
const countDistinct = (items, select) => new Set(items.map(select)).size;
const recoveryQueues = ['archive-motion', 'saved-motion', 'search-queue'];
const report = {
  generatedAt: new Date().toISOString(), snapshots: snapshots.filter((_, index) => archives[index]), apiChecks, idsChecked: live.size, metadataReuse: cachedMetadata.size ? {sourceDate:cachedMetadataDate,videoIds:cachedMetadata.size} : null,
  summary: {
    inventory: count(() => true), assignedBefore: before ? count(row => row.beforeVideoId) : null,
    missingBefore: before ? count(row => !row.beforeVideoId) : null,
    assignedAfter: count(row => row.videoId), missingAfter: count(row => row.missingVideo),
    legacyAssignments: count(row => row.verificationStatus === 'legacy'),
    professionalAssignments: count(row => row.verificationStatus === 'approved'),
    assignedPublicAndEmbeddable: count(row => row.liveMetadata?.embeddingAllowedInIndia === true),
    missingWithMetadataEligibleArchive: count(row => row.missingVideo && row.archivedReferences.some(item =>
      item.embeddingAllowedInIndia && item.titleMatchScore === 1)),
    requiresManualReview: count(row => row.manualReviewCandidates.length || row.archivedReferences.some(item =>
      item.embeddingAllowedInIndia && item.titleMatchScore === 1)),
    playbackVerified: count(row => row.playbackStatus === 'browser-playback-verified'),
    recoveredFromArchive: count(row => row.videoId && database.byName[key(row.exerciseName)]?.currentVideo?.playbackVerifiedAt
      && row.archivedReferences.some(archive => archive.videoId === row.videoId)),
    browserPlaybackAttempts: count(row => row.browserPlaybackCheck),
    phaseRecovery: comparison ? {
      retained: count(row => row.phaseBeforeVideoId && row.phaseBeforeVideoId === row.videoId),
      newlyAssigned: count(row => !row.phaseBeforeVideoId && row.videoId),
      archiveCandidatesCheckedForPlayback: [...archivedPairs].filter(([pair,{row,candidate}]) =>
        !row.phaseBeforeVideoId && candidate.playbackStatus !== 'not-tested' && (!phaseCandidates || phaseCandidates.has(pair))
      ).length,
      contentDecisions: archivedAssessments.filter(({candidate}) => candidate.reviewDecision?.reviewedAt >= comparison.generatedAt).length,
      legacyApprovals: archivedAssessments.filter(({candidate}) => candidate.reviewDecision?.reviewedAt >= comparison.generatedAt && candidate.reviewDecision.verificationStatus === 'legacy').length,
      rejections: archivedAssessments.filter(({candidate}) => candidate.reviewDecision?.reviewedAt >= comparison.generatedAt && candidate.reviewDecision.verificationStatus === 'rejected').length,
      pendingArchiveCandidatePairs: archivedAssessments.filter(eligibleForReview).length,
      missingExerciseNamesWithPendingArchive: countDistinct(archivedAssessments.filter(eligibleForReview), ({row}) => key(row.exerciseName))
    } : null,
    missingRecoveryQueues: priorities ? Object.fromEntries(recoveryQueues.map(queue =>
      [queue, count(row => row.missingVideo && row.recoveryQueue === queue)])) : null,
    equivalentMappingsReviewed: database.equivalenceReviews?.length || 0,
    detailAndBatchCompared: rows.length
  },
  exercises: rows
};
await writeFile(join(root, 'reports/exercise-video-coverage.json'), JSON.stringify(report, null, 2) + '\n');
const columns = Object.keys(rows[0]);
const quote = value => `"${String(value && typeof value === 'object' ? JSON.stringify(value) : value ?? '').replaceAll('"', '""')}"`;
await writeFile(join(root, 'reports/exercise-video-coverage.csv'), [
  columns.map(quote).join(','), ...rows.map(row => columns.map(column => quote(row[column])).join(','))
].join('\n') + '\n');
if (priorities) {
  const missing = new Map();
  for (const row of rows.filter(row => row.missingVideo)) {
    const exerciseKey = key(row.exerciseName);
    if (missing.has(exerciseKey)) {
      missing.get(exerciseKey).catalogEntries++;
      continue;
    }
    const record = database.byName[exerciseKey];
    const archive = row.archivedReferences.filter(item => item.embeddingAllowedInIndia &&
      item.playbackStatus !== 'unavailable' && !item.reviewDecision);
    const stored = row.manualReviewCandidates.filter(item => item.embeddingAllowedInIndia &&
      item.playbackStatus !== 'unavailable' && !record?.candidateReviews?.[item.videoId]);
    const candidates = new Set([...archive,...stored].map(item => item.videoId));
    const {savedPlan=0,generatedPlan=0,homeWorkout=0,nextSearchAt=null} = row.workoutPriority;
    missing.set(exerciseKey,{
      exerciseName:row.exerciseName, phases:record?.exercisePhases || [row.phase], catalogEntries:1,
      savedPlan,generatedPlan,homeWorkout, pendingCandidates:candidates.size,
      nextAction:row.recoveryQueue || (candidates.size?'review-candidates':'search-queue'), nextSearchAt
    });
  }
  const score = row => row.savedPlan * 11 + row.generatedPlan + row.homeWorkout;
  const ordered = [...missing.values()].sort((a,b)=>score(b)-score(a)||a.exerciseName.localeCompare(b.exerciseName));
  const keys = Object.keys(ordered[0] || {exerciseName:''});
  await writeFile(join(root,'reports/exercise-videos-missing-priority.csv'),[
    keys.map(quote).join(','), ...ordered.map(row=>keys.map(key=>quote(row[key])).join(','))
  ].join('\n')+'\n');
}
console.log(JSON.stringify({ ...report.summary, idsChecked: live.size, apiChecks }, null, 2));
