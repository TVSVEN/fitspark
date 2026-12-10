import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { homeCategories, homeEquipment, homeRequirements, selectHomeExercises } from '../../apps/web/src/lib/home-workout.mjs';

const data = new URL('../../data/', import.meta.url);
const migration = JSON.parse(await readFile(new URL('exercise-catalog-finalization.json', data), 'utf8'));
const assessment = { gender: 'Female', age: 22, weightKg: 62, heightFeet: 5, heightInches: 4,
  bodyType: 'Athletic', goal: 'Gain Muscle', workoutDays: ['Mon','Wed','Fri'], fitnessLevel: "I've been off fitness for last 6 months",
  squatCount: '6-15', pushupCount: '1-5', pullupCount: '0', seriousInjuries: 'No' };

test('the production catalog persists and keeps saved exercise identities addressable', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fitspark-final-catalog-'));
  let processHandle;
  async function stop() {
    if (!processHandle || processHandle.exitCode !== null) return;
    const exit = once(processHandle, 'exit');
    processHandle.kill();
    await exit;
  }
  t.after(async () => { await stop(); await rm(directory, { recursive: true, force: true }); });
  await copyFile(new URL('exercise-video-db.json', data), join(directory, 'exercise-video-db.json'));
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  let cookie;
  async function request(path, method = 'GET', payload) {
    const response = await fetch(origin + '/api' + path, { method, body: payload === undefined ? undefined : JSON.stringify(payload),
      headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: response.status, value: await response.json() };
  }
  async function start() {
    processHandle = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
      env: { ...process.env, PORT: String(port), FITSPARK_DATA_DIR: directory, FITSPARK_DISABLE_LOCAL_ENV: '1', FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let errors = '';
    processHandle.stderr.on('data', chunk => { errors += chunk; });
    for (let attempt = 0; attempt < 80; attempt++) {
      if ((await request('/health').catch(() => null))?.status === 200) return;
      if (processHandle.exitCode !== null) break;
      await delay(50);
    }
    assert.fail(`FitSpark failed to start: ${errors}`);
  }
  await start();
  assert.equal((await request('/auth/register', 'POST', { fullName: 'Catalog Test', email: 'catalog@example.test', password: 'catalog-test-password' })).status, 201);
  const seeded = await request('/me/assessment', 'PUT', { ...assessment, workoutLocation: 'Gym' });
  assert.equal(seeded.status, 200);
  const saved = seeded.value.plan;
  const archivedIds = new Set(migration.archived.flatMap(group => group.records.map(record => record.id)));
  const fixture = migration.archived.flatMap(group => group.records).find(item => item.phase === 'warm-up' && item.name === 'Standing Side Bends');
  const savedDay = saved.days.find(day => day.status === 'planned');
  if (fixture) {
    savedDay.phases[0].exercises[0] = fixture.name;
    assert.equal((await request('/me/plan', 'PUT', saved)).status, 200);
  }
  const storedPlan = (await request('/me/plan')).value.plan;
  const checkIn = '/me/readiness?date=2026-11-24';
  assert.equal((await request(checkIn, 'PUT', { sleepHours: 5, fatigue: 5 })).status, 200);
  const nutritionPreferences = { pauseEstimates: true, includeSnack: false, diet: 'Eggetarian' };
  assert.equal((await request('/me/nutrition', 'PUT', { preferences: nutritionPreferences })).status, 200);
  assert.equal((await request('/me/progress/goal', 'PUT', { target: 3 })).status, 200);
  assert.equal((await request('/me/activities','POST',{ exercise: 'Historical exercise', minutes: 12, sets: 1, reps: 8 })).status, 201);
  await stop();
  await copyFile(new URL('exercise-catalog-finalization.json', data), join(directory, 'exercise-catalog-finalization.json'));
  await start();
  assert.deepEqual((await request('/me/plan')).value.plan, storedPlan);
  assert.equal((await request('/me/activities')).value.activities[0].exercise, 'Historical exercise');
  assert.equal((await request(checkIn)).value.entry.sleepHours, 5);
  assert.deepEqual((await request('/me/nutrition?date=2026-11-24')).value.preferences, nutritionPreferences);
  assert.equal((await request('/me/progress/goal')).value.goal.target, 3);

  async function list(view) {
    const entries = [];
    let total;
    for (let page = 1; total === undefined || entries.length < total; page++) {
      const response = await request(`/exercises?view=${view}&limit=100&page=${page}`);
      assert.equal(response.status, 200);
      total = response.value.total;
      entries.push(...response.value.items);
    }
    return entries;
  }
  const library = await list('library');
  const guided = await list('guided');
  const legs = await request('/exercises?view=guided&homeFocus=Legs&limit=100&page=1');
  const legCategories = ['Legs','Lower Body','Common full-body warm-up & cool-down library'];
  const expectedLegs = guided.filter(item => legCategories.includes(item.category));
  assert.equal(legs.value.total,expectedLegs.length);
  assert.deepEqual(legs.value.items.map(item=>item.id),expectedLegs.slice(0,100).map(item=>item.id));
  assert.equal(library.length, migration.counts.originalCanonical - migration.archived.length);
  assert.equal(new Set(library.map(item => item.id)).size, library.length);
  assert.ok(guided.every(item => !archivedIds.has(item.id)));
  const alias = library.find(item => item.aliases.length);
  assert.ok(alias);
  const aliasSearch = await request(`/exercises?view=library&q=${encodeURIComponent(alias.aliases[0])}&limit=100`);
  assert.ok(aliasSearch.value.items.some(item => item.id === alias.id));
  if (migration.scenario === 'C') {
    for (let index = 0; index < library.length; index += 30) {
      await Promise.all(library.slice(index, index + 30).map(async item => {
        const detail = await request(`/exercises/${item.id}`);
        assert.equal(detail.value.canonicalId, item.id);
        assert.equal(detail.value.active, true);
        assert.match(detail.value.video.videoId, /^[\w-]{11}$/);
      }));
    }
    const archived = migration.archived[0].records[0];
    const detail = await request(`/exercises/${archived.id}`);
    assert.equal(detail.value.active, false);
    const ordinarySearch = await request(`/exercises?q=${encodeURIComponent(archived.name)}&limit=100`);
    assert.ok(ordinarySearch.value.items.every(item => !archivedIds.has(item.id)));
    const batch = await request('/exercises/videos', 'POST', { exercises: [{ name: archived.name, exerciseId: archived.id, phase: archived.phase }] });
    assert.equal(batch.value.verification[archived.name], 'archived');
    assert.ok(guided.every(item => item.hasDemonstration));
  }
  if (fixture) {
    const options = await request(`/exercises?view=guided&context=plan&phase=warm-up&reference=${encodeURIComponent(fixture.name)}&limit=100`);
    const replacement = options.value.items.find(item => !savedDay.phases[0].exercises.includes(item.name));
    assert.ok(replacement?.hasDemonstration);
    savedDay.phases[0].exercises[0] = replacement.name;
    assert.equal((await request('/me/plan', 'PUT', saved)).status, 200);
    assert.equal((await request('/me/plan')).value.plan.days.find(day => day.day === savedDay.day).phases[0].exercises[0], replacement.name);
  }
  const totals = {};
  for (const workoutLocation of ['Gym', 'Home']) {
    assert.equal((await request('/me/assessment', 'PUT', { ...assessment, workoutLocation, equipment: ['No equipment'] })).status,200);
    const generation = await request('/me/plan/generate','POST',{});
    assert.equal(generation.status, 200);
    let backed = 0, planned = 0, completeDays = 0;
    for (const day of generation.value.plan.days.filter(day => day.status === 'planned')) {
      const [warm, main, stretch] = day.phases.map(phase => phase.exercises.length);
      if (warm >= 3 && main >= 8 && stretch >= 3) completeDays++;
      else assert.ok(day.catalogLimitation);
      assert.ok(warm <= 6 && main <= 11 && stretch <= 5);
      for (const phase of day.phases.filter(phase => phase.exercises.length)) {
        const batch = await request('/exercises/videos', 'POST', { exercises: phase.exercises.map(name => ({ name, phase: phase.name })) });
        planned += phase.exercises.length;
        backed += phase.exercises.filter(name => batch.value.videos[name]).length;
        assert.ok(phase.exercises.every(name => batch.value.verification[name] !== 'archived'));
      }
    }
    if (migration.scenario === 'C') assert.equal(backed, planned);
    totals[workoutLocation] = { backed, planned, completeDays };
  }
  let homeBacked = 0, homeTotal = 0, homeReady = 0;
  for (const category of homeCategories) for (const gear of homeEquipment) for (const cardio of [false, true]) {
    const { warm, main, stretch } = selectHomeExercises(guided, category, gear, cardio);
    const chosen = [...warm, ...main, ...stretch];
    if (warm.length >= 3 && main.length >= 8 && stretch.length >= 3) homeReady++;
    homeBacked += chosen.filter(item => item.hasDemonstration).length;
    homeTotal += chosen.length;
  }
  for (const gear of homeEquipment) {
    let mainCount=0; const names=new Set();
    for(const category of homeCategories) for(const cardio of [false,true]) {
      const result=selectHomeExercises(guided,category,gear,cardio);
      const available=gear==='Adjustable dumbbells'?'Dumbbells':gear;
      for(const item of [...result.warm,...result.main,...result.stretch]) {
        assert.ok(homeRequirements(item)?.every(r=>r===available), item.name+' / '+gear);
        assert.ok(item.hasDemonstration);
      }
      for(const item of result.main) {
        const r=homeRequirements(item);
        assert.ok(gear==='No equipment'||gear==='Exercise mat'?r.length===0:r.includes(available));
        names.add(item.name);
      }
      assert.equal(new Set(result.main.map(x=>x.name)).size,result.main.length);
      mainCount+=result.main.length;
    }
    t.diagnostic(JSON.stringify({gear,mainCount,examples:[...names].slice(0,8)}));
  }
  if (migration.scenario === 'C') assert.equal(homeBacked, homeTotal);
  t.diagnostic(JSON.stringify({ trainingPlan: totals, homeWorkout: { backed: homeBacked, selected: homeTotal, readyConfigurations: homeReady, configurations: homeCategories.length * homeEquipment.length * 2 } }));
});
