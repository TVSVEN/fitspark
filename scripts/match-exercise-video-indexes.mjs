import { readFile } from 'node:fs/promises';
import { catalogIdentities } from '../services/api/exercise-search.mjs';
import { exerciseIdentityKey } from '../apps/web/src/lib/exercise-identity.mjs';

const read = async path => JSON.parse(await readFile(path, 'utf8'));
const [wgerExercises, wgerVideos, freeIndex] = process.argv.slice(2);
const [catalog, db, exercises, videos, free] = await Promise.all([
  'services/api/exercise-catalog.json', 'data/exercise-video-db.json', wgerExercises, wgerVideos, freeIndex
].map(read));

// Name equality identifies a lead. Equipment, movement and video rights need independent evidence.
const wgerWithVideo = new Map();
for (const video of videos.results) {
  if (!wgerWithVideo.has(video.exercise)) wgerWithVideo.set(video.exercise, []);
  wgerWithVideo.get(video.exercise).push(video);
}
const wger = new Map();
const freeDb = new Map();
function index(target, names, entry) {
  for (const key of new Set(names.map(exerciseIdentityKey))) {
    if (!target.has(key)) target.set(key, []);
    target.get(key).push(entry);
  }
}
for (const item of exercises.results) {
  if (!wgerWithVideo.has(item.id)) continue;
  index(wger, item.translations.filter(t => t.language === 2).map(t => t.name), {
    sourceId: item.id, equipment: item.equipment.map(e => e.name),
    names: item.translations.filter(t => t.language === 2).map(t => t.name),
    videos: wgerWithVideo.get(item.id).map(v => ({ url: v.video, license: v.license, author: v.license_author }))
  });
}
for (const item of free) {
  index(freeDb, [item.name, ...(item.aliases || [])], {
    sourceId: item.id, name: item.name, equipment: item.equipment, unilateral: item.unilateral
  });
}
const rows = [];
for (const { representative, aliases } of new Set(catalogIdentities(catalog).values())) {
  if (db.byCanonicalId?.[representative.id]?.currentVideo || db.provisionalByCanonicalId?.[representative.id]
      || aliases.some(name => db.byName[exerciseIdentityKey(name)]?.currentVideo)) continue;
  const matches = source => [...new Set(aliases.flatMap(name => source.get(exerciseIdentityKey(name)) || []))];
  rows.push({ id: representative.id, name: representative.name, equipment: representative.equipmentGroup,
    wger: matches(wger), freeDb: matches(freeDb) });
}
console.log(JSON.stringify({ scanned: rows.length, wgerMatches: rows.filter(r => r.wger.length).length,
  freeDbMatches: rows.filter(r => r.freeDb.length).length, rows }, null, 2));
