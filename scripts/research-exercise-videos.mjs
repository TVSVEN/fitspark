import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { stdin, stdout } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));

try {
  const env = await readFile(new URL('../services/api/.env', import.meta.url), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }

const token = process.env.FITSPARK_VIDEO_REVIEW_TOKEN;
if (!token) {
  console.error('Set FITSPARK_VIDEO_REVIEW_TOKEN in services/api/.env first; the token is sent only to your local FitSpark server.');
  process.exit(1);
}
let base = process.env.FITSPARK_API_BASE || 'http://127.0.0.1:4173';
let apiProcess=null;
async function health(){try{const response=await fetch(`${base}/api/health`,{signal:AbortSignal.timeout(1200)});return response.ok?await response.json():null}catch{return null}}
async function findFreePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port}
if(!await health()){
  const port=await findFreePort();base=`http://127.0.0.1:${port}`;
  apiProcess=spawn(process.execPath,[join(root,'services/api/server.mjs')],{cwd:root,env:{...process.env,PORT:String(port),NODE_ENV:'development',FITSPARK_DISABLE_LOCAL_ENV:'0'},stdio:'ignore',windowsHide:true});
  for(let attempt=0;attempt<60;attempt++){if(apiProcess.exitCode!==null)throw new Error('The temporary FitSpark API stopped before it was ready.');if(await health())break;await delay(250)}
}
const apiHealth=await health();if(!apiHealth)throw new Error('The local FitSpark API did not become ready.');if(!apiHealth.exerciseVideoConfigured)throw new Error('The YouTube API key is not loaded by the FitSpark backend.');
const headers = { 'content-type': 'application/json', 'x-fitspark-review-token': token };
async function api(path) {
  const response = await fetch(`${base}${path}`, { headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || data.error || `FitSpark API returned ${response.status}`);
  return data;
}
async function research(names) {
  const response = await fetch(`${base}/api/admin/exercise-videos`, { method: 'POST', headers, body: JSON.stringify({ names }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || data.error || `FitSpark API returned ${response.status}`);
  return data;
}
const rl = createInterface({ input: stdin, output: stdout, terminal:false });
try {
  const first = await api('/api/exercises?page=1&limit=100');
  const exercises = new Map();
  for (let page = 1; page <= Math.ceil(first.total / 100); page++) {
    const data = page === 1 ? first : await api(`/api/exercises?page=${page}&limit=100`);
    for (const item of data.items || []) exercises.set(item.name.toLowerCase(), item.name);
  }
  const { records = [] } = await api('/api/admin/exercise-videos');
  const approved = new Set(records.filter(record => record.verificationStatus === 'approved').map(record => record.exerciseName.toLowerCase()));
  const recordByName = new Map(records.map(record => [record.exerciseName.toLowerCase(), record]));
  const score = name => {
    const priority = recordByName.get(name.toLowerCase())?.priority || {};
    return (priority.savedPlan || 0) * 11 + (priority.generatedPlan || 0) + (priority.homeWorkout || 0);
  };
  const queue = [...exercises.values()].filter(name => {
    const record = recordByName.get(name.toLowerCase());
    return record?.searchQueued && (!record.nextSearchAt || Date.parse(record.nextSearchAt) <= Date.now());
  }).sort((a,b)=>score(b)-score(a)||a.localeCompare(b));
  const exerciseLimit = Number(process.env.FITSPARK_RESEARCH_MAX_EXERCISES || 80);
  const selectedQueue = queue.slice(0, exerciseLimit);
  const workQueue = selectedQueue;
  
  console.log(`Catalog: ${exercises.size} unique exercises. Already approved: ${approved.size}. Exercises with candidates are retained. No-candidate queue: ${queue.length}; selected now: ${workQueue.length}.`);
  console.log(`This performs one exercise-specific YouTube search per selected exercise and saves after every exercise. At most ${workQueue.length} search requests, plus metadata lookups for returned IDs. Actual usage and remaining project quota are not visible here.`);
  console.log('Candidates remain pending until a human checks spoken instructions, movement accuracy, sound, and embedded playback.');
  const confirm = (process.env.FITSPARK_RESEARCH_CONFIRM||(await rl.question('Type RUN to start the full queue, or anything else to cancel: '))).trim();
  if (confirm !== 'RUN') { console.log('Cancelled without sending YouTube requests.'); process.exitCode = 0; }
  else {
    let completed = 0, failures = 0;
    for (let offset = 0; offset < workQueue.length; offset++) {
      const name = workQueue[offset];
      try {
        const result = await research([name]);
        completed += result.updated?.length || 0;
        failures += 1 - (result.updated?.length || 0);
        console.log(`Exercise ${offset + 1}/${workQueue.length}: ${name} · ${result.updated?.[0]?.candidateCount || 0} candidate(s).`);
      } catch (error) {
        console.error(`Stopped at ${name}: ${error.message}`);
        console.log('Earlier exercises are already saved. Resolve the API/quota issue, then rerun; saved candidates and approved records are skipped.');
        process.exitCode = 1;
        break;
      }
      if (offset + 1 < workQueue.length) await delay(250);
    }
    console.log(`Research finished: ${completed} updated, ${failures} not updated. Regenerate reports with node scripts/exercise-video-coverage.mjs.`);
  }
} catch (error) {
  console.error(`Catalog research failed: ${error.message}`);
  process.exitCode = 1;
} finally { rl.close();if(apiProcess)apiProcess.kill(); }
