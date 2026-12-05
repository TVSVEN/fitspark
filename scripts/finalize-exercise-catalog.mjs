import { readFile, writeFile } from 'node:fs/promises';
import { catalogIdentities } from '../services/api/exercise-search.mjs';

const base = new URL(process.argv[2] || 'http://127.0.0.1:4173');
if (base.hostname !== '127.0.0.1') throw new Error('Use a local FitSpark API.');
const output = process.argv[3];
const metadataKey = process.env.FITSPARK_YOUTUBE_API_KEY;
const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const catalog = await read('../services/api/exercise-catalog.json');
const canonical = [...new Set(catalogIdentities(catalog).values())];
const assignments = [];
const archived = [];
for (let start = 0; start < canonical.length; start += 25) {
  const batch = canonical.slice(start, start + 25);
  await Promise.all(batch.map(async ({ representative, records }) => {
    const response = await fetch(new URL(`/api/exercises/${representative.id}`, base));
    if (!response.ok) throw new Error(`Exercise ${representative.id} returned HTTP ${response.status}.`);
    const entry = await response.json();
    if (entry.canonicalId !== representative.id) throw new Error(`Canonical ID changed for ${representative.id}.`);
    if (entry.video?.videoId) assignments.push({ canonicalId: representative.id, video: entry.video });
    else archived.push({ canonicalId: representative.id, records });
  }));
}
const counts = { originalRecords: catalog.length, originalCanonical: canonical.length, assigned: assignments.length,
  verified: 0, incompleteReview: 0, provisional: 0, missing: archived.length };
for (const { video } of assignments) {
  if (video.verificationStatus === 'provisional') counts.provisional++;
  else if (video.functionallyVerified || video.verificationStatus === 'approved') counts.verified++;
  else counts.incompleteReview++;
}
if (metadataKey) {
  const unique = [...new Set(assignments.map(({ video }) => video.videoId))];
  const metadata = new Map();
  for (let i = 0; i < unique.length; i += 50) {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.search = new URLSearchParams({ key: metadataKey, part: 'status,contentDetails', id: unique.slice(i, i + 50).join(',') });
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`YouTube metadata returned HTTP ${response.status}.`);
    for (const item of (await response.json()).items) metadata.set(item.id, item);
  }
  for (const assignment of assignments) {
    const item = metadata.get(assignment.video.videoId);
    const region = item?.contentDetails?.regionRestriction;
    if (item?.status?.privacyStatus === 'public' && item.status.embeddable === true
        && !region?.blocked?.includes('IN') && (!region?.allowed || region.allowed.includes('IN'))) continue;
    const identity = canonical.find(group => group.representative.id === assignment.canonicalId);
    archived.push({ canonicalId: assignment.canonicalId, records: identity.records, reason: 'provider-metadata-ineligible' });
    counts.assigned--;
    counts.missing++;
    const video = assignment.video;
    if (video.verificationStatus === 'provisional') counts.provisional--;
    else if (video.functionallyVerified || video.verificationStatus === 'approved') counts.verified--;
    else counts.incompleteReview--;
  }
  counts.providerMetadataChecked = assignments.length;
  counts.providerMetadataIneligible = assignments.length - counts.assigned;
}
const scenario = counts.missing === 0 ? 'A' : counts.assigned >= Math.ceil(canonical.length * .8) ? 'B' : 'C';
const migration = { version: 1, scenario, counts,
  archived: scenario === 'C' ? archived.sort((a, b) => a.canonicalId.localeCompare(b.canonicalId)) : [] };
if (output) await writeFile(output, JSON.stringify(migration, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ scenario, ...counts, archivedRecords: migration.archived.reduce((sum, group) => sum + group.records.length, 0) }));
