import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
try {
  const env = await readFile(new URL('../services/api/.env', import.meta.url), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }

const token = process.env.FITSPARK_VIDEO_REVIEW_TOKEN;
if (!token) {
  console.error('Set FITSPARK_VIDEO_REVIEW_TOKEN in services/api/.env first; this script never sends it to the browser.');
  process.exit(1);
}
const base = process.env.FITSPARK_API_BASE || 'http://127.0.0.1:4173';
const headers = { 'content-type': 'application/json', 'x-fitspark-review-token': token };
const api = async (path, init = {}) => {
  const response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `FitSpark API returned ${response.status}`);
  return data;
};
const seconds = duration => {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(duration || ''));
  return match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : null;
};
const checks = [
  ['exactExerciseMatch', 'equipmentVariation', 'durationAppropriate', 'Is this the exact exercise variation and equipment?'],
  ['humanInstructor', 'Does a real human instructor demonstrate it?'],
  ['professionalInstructor', 'Is the instructor a credible fitness professional?'],
  ['notAIGenerated', 'Is the instructor and narration clearly real rather than AI-generated?'],
  ['instructorFaceVisible', 'Is the instructor’s face clearly visible?'],
  ['bodyMovementVisible', 'Are the full relevant body movements clearly visible?'],
  ['spokenEnglish', 'Are all spoken instructions clear English only, with no mixed languages?'],
  ['backgroundMusic', 'Is there absolutely no background music?'],
  ['noPromotionalContent', 'Is the video free of ads, long intros, promotions, and unrelated content?'],
  ['technique', 'Are setup, posture, and movement technique correct?'],
  ['audioVisualQuality', 'Are audio and visuals clear and instructional?'],
  ['embedPlayback', 'Did the video play successfully in FitSpark’s embedded player?']
];
const rl = createInterface({ input: stdin, output: stdout });
try {
  const { records = [] } = await api('/api/admin/exercise-videos');
  const pending = records.filter(record => record.candidateVideos?.some(candidate =>
    candidate.videoId !== record.approvedVideo?.videoId && !record.candidateReviews?.[candidate.videoId]?.rejectionReason
  ));
  console.log(`${pending.length} records need review. Open each YouTube link, then answer each content check honestly.`);
  let quit = false;
  for (const original of pending) {
    let record = original;
    while (!quit) {
      const phases=record.exercisePhases||[],durationMax=record.phaseDurationMaxSeconds||(phases.includes('warm-up')?45:60);
      const candidates = (record.candidateVideos || []).filter(candidate => seconds(candidate.duration) >= 30 && seconds(candidate.duration) <= durationMax);
      if (!candidates.length && record.videoId && seconds(record.duration) >= 30 && seconds(record.duration) <= durationMax) candidates.push({ videoId: record.videoId, title: record.videoTitle, channel: record.source, duration: record.duration, watchUrl: record.videoUrl, embeddingAvailable: record.embeddingAvailabilityStatus === 'available' });
      if (!candidates.length) break;
      console.log(`\n${record.exerciseName}`);
      candidates.forEach((candidate, index) => console.log(`  ${index + 1}. ${candidate.title} — ${candidate.channel} — ${candidate.duration}\n     Watch: ${candidate.watchUrl}\n     Embed: ${candidate.embedUrl || `https://www.youtube-nocookie.com/embed/${candidate.videoId}`}`));
      const choice = (await rl.question('Candidate number, r to refresh metadata (uses quota), s to skip, or q to quit: ')).trim().toLowerCase();
      if (choice === 'q') { quit = true; break; }
      if (choice === 'r') {
        try {
          await api('/api/admin/exercise-videos', { method: 'POST', body: JSON.stringify({ names: [record.exerciseName] }) });
          const latest = await api('/api/admin/exercise-videos');
          record = latest.records.find(item => item.exerciseName === record.exerciseName) || record;
          continue;
        } catch (error) { console.log(`  Refresh failed: ${error.message}`); break; }
      }
      if (choice === 's' || !/^\d+$/.test(choice) || Number(choice) < 1 || Number(choice) > candidates.length) break;
      const selected = candidates[Number(choice) - 1];
      const contentReview = {};
      let failedCheck = '';
      for (const [key, question] of checks) {
        const answer = (await rl.question(`${question} [y/n]: `)).trim().toLowerCase();
        if (answer !== 'y' && answer !== 'yes') { failedCheck = key; break; }
        contentReview[key] = true;
      }
      const payload = failedCheck
        ? { exerciseName: record.exerciseName, videoId: selected.videoId, verificationStatus: 'rejected', rejectionReason: failedCheck }
        : { exerciseName: record.exerciseName, videoId: selected.videoId, verificationStatus: 'approved', contentReview };
      try {
        const result = await api('/api/admin/exercise-videos', { method: 'PUT', body: JSON.stringify(payload) });
        console.log(`  Saved: ${result.record.candidateReviews?.[selected.videoId]?.verificationStatus || result.record.verificationStatus}`);
      } catch (error) { console.log(`  Not saved: ${error.message}`); }
      break;
    }
    if (quit) break;
  }
} catch (error) {
  console.error(`Review failed: ${error.message}`);
  process.exitCode = 1;
} finally { rl.close(); }
