import {readFile,writeFile} from 'node:fs/promises';

const input = process.argv[2] || 'reports/exercise-video-coverage.json';
const report = JSON.parse(await readFile(input, 'utf8'));
const key = name => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const byName = {};
for (const exercise of report.exercises) {
  const name = key(exercise.exerciseName);
  if (Object.hasOwn(byName, name)) continue;
  const seen = new Set();
  const candidates = [...exercise.archivedReferences, ...exercise.researchedReplacements, ...exercise.manualReviewCandidates]
    .filter(item => /^[\w-]{11}$/.test(item.videoId) && item.videoId !== exercise.videoId
      && !seen.has(item.videoId) && seen.add(item.videoId))
    .sort((a,b) => Number(b.playbackStatus === 'playing') - Number(a.playbackStatus === 'playing')
      || Number(b.embeddingAllowedInIndia === true) - Number(a.embeddingAllowedInIndia === true)
      || (b.titleMatchScore ?? 0) - (a.titleMatchScore ?? 0));
  byName[name] = candidates.map(item => ({
    videoId: item.videoId,
    title: item.title,
    channel: item.channel ?? null,
    durationSeconds: item.durationSeconds,
    privacyStatus: item.publicStatus,
    embeddingAvailable: item.embeddingAllowedInIndia,
    playbackStatus: item.playbackStatus,
    watchUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${item.videoId}?rel=0&playsinline=1`,
    archived: Boolean(item.snapshot),
    ...(item.snapshot ? {snapshot:item.snapshot} : {})
  }));
}
await writeFile('data/exercise-video-archive.json', JSON.stringify(byName,null,2)+'\n');
console.log(Object.keys(byName).length,'exercise queues,',Object.values(byName).flat().length,'prior candidate links');
