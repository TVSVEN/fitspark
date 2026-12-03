import { useEffect, useRef, useState } from 'react';
import { Button } from '../app/ui';
import { api } from '../lib/api';
import { ExerciseVideoAttribution } from './ExerciseVideoRows';

const checklist = [
  ['exactExerciseMatch', 'The movement matches this exercise.'],
  ['equipmentVariation', 'The equipment and variation match.'],
  ['humanInstructor', 'A real person demonstrates the movement.'],
  ['notAIGenerated', 'The demonstration is free of AI-generated footage.'],
  ['notShortForm', 'This is a standard video outside Shorts and Reels.'],
  ['bodyMovementVisible', 'The relevant joints and movement are clearly visible.'],
  ['technique', 'The technique is accurate and safe.'],
  ['embedPlayback', 'The video plays in the FitSpark embed.'],
  ['integrationPermitted', 'The publisher permits this embed and FitSpark supplies the required attribution.'],
] as const;

type Checks = Record<string, boolean>;
type Candidate = {
  videoId: string;
  title: string;
  channel: string;
  watchUrl: string;
  embedUrl: string;
  evidence: string;
  freshLegacyMetadata: boolean;
  checks: Checks;
};
type Exercise = {
  id: string;
  name: string;
  reviewName: string;
  scopeLabel?: string;
  equipment: string;
  description?: string;
  instructions: string[];
  aliases: string[];
  candidates: Candidate[];
};
const endpoint = '/api/admin/exercise-videos';
const deferredKey = 'fitspark:functional-review:deferred';

export default function FunctionalVideoReview({ token }: { token: string }) {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [activeId, setActiveId] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Checks>>({});
  const [deferred, setDeferred] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(deferredKey) || '[]');
      return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : [];
    } catch {
      return [];
    }
  });
  const [showDeferred, setShowDeferred] = useState(false);
  const [preview, setPreview] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const watchLink = useRef<HTMLAnchorElement>(null);
  const headers = { 'x-fitspark-review-token': token };

  async function load() {
    const response = await api<{ exercises: Exercise[] }>(endpoint + '?queue=functional', { headers });
    setExercises(response.exercises);
    return response.exercises;
  }

  useEffect(() => {
    void load().catch(problem => setError(String(problem.message || problem))).finally(() => setBusy(false));
  }, [token]);

  const ready = exercises.filter(item => item.candidates.length);
  const queue = showDeferred ? ready : ready.filter(item => !deferred.includes(item.id));
  const active = queue.find(item => item.id === activeId) || queue[0];
  const candidate = active?.candidates.find(item => item.videoId === candidateId) || active?.candidates[0];
  const key = active && candidate ? active.id + ':' + candidate.videoId : '';
  const answers = drafts[key] ?? candidate?.checks ?? {};
  const complete = checklist.every(([check]) => answers[check] === true);

  function select(exerciseId = '', videoId = '') {
    setActiveId(exerciseId);
    setCandidateId(videoId);
    setPreview('');
    setReason('');
  }

  function rememberDeferred(ids: string[]) {
    setDeferred(ids);
    try {
      localStorage.setItem(deferredKey, JSON.stringify(ids));
    } catch {
      setStatus('Deferred for this session.');
    }
  }

  function review(exercise: Exercise, video: Candidate, verificationStatus: string, checks: Checks, rejectionReason?: string) {
    return api(endpoint, {
      method: 'PUT', headers,
      body: JSON.stringify({
        exerciseName: exercise.reviewName, functionalExerciseId: exercise.id, videoId: video.videoId,
        verificationStatus, contentReview: checks, rejectionReason,
      }),
    });
  }

  function saveChecks(check: string, checked: boolean) {
    if (!active || !candidate) return;
    const exercise = active;
    const video = candidate;
    const next = { ...answers, [check]: checked };
    setDrafts(previous => ({ ...previous, [key]: next }));
    setStatus('Saving checks…');
    setError('');
    saves.current = saves.current.catch(() => {}).then(() => review(exercise, video, 'draft', next));
    void saves.current.then(
      () => setStatus('Checks saved.'),
      problem => { setStatus(''); setError(String(problem.message || problem)); },
    );
  }

  async function act(action: 'legacy' | 'rejected' | 'skip') {
    if (!active || !candidate || busy || (action === 'legacy' && !complete) || (action === 'rejected' && !reason.trim())) return;
    const exercise = active;
    const video = candidate;
    const position = queue.findIndex(item => item.id === exercise.id);
    const next = [...queue.slice(position + 1), ...queue.slice(0, position)][0];
    setBusy(true);
    setError('');
    setStatus('');
    try {
      try { await saves.current; } catch {
        if (action === 'skip') await review(exercise, video, 'draft', answers);
      }
      if (action === 'skip') {
        rememberDeferred([...new Set([...deferred, exercise.id])]);
        setShowDeferred(false);
        select(next?.id);
        setStatus('Deferred for later.');
        return;
      }
      if (action === 'legacy' && !video.freshLegacyMetadata) {
        await api(endpoint, {
          method: 'POST', headers,
          body: JSON.stringify({ exerciseName: exercise.reviewName, videoUrl: video.watchUrl, legacyRecovery: true, functionalExerciseId: exercise.id }),
        });
      }
      await review(exercise, video, action, answers, reason);
      const updated = await load();
      const remaining = action === 'rejected' && updated.find(item => item.id === exercise.id)?.candidates[0];
      if (remaining) select(exercise.id, remaining.videoId);
      else select(next?.id);
      if (action === 'legacy') {
        window.dispatchEvent(new Event('fitspark:exercise-videos-updated'));
        if (typeof BroadcastChannel === 'function') {
          const updates = new BroadcastChannel('fitspark:exercise-videos-updated');
          updates.postMessage(null);
          updates.close();
        }
      }
      setStatus(action === 'legacy' ? 'Functional demonstration approved.' : 'Candidate rejected.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save this review.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!active || busy || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input,textarea,select,button')))) return;
      if (event.key === 'w') watchLink.current?.click();
      if (event.key === 's') void act('skip');
      if (event.key === 'a') void act('legacy');
      if (event.key === 'r') {
        if (reason.trim()) void act('rejected');
        else document.getElementById('functional-rejection-reason')?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return <section aria-label="Functional review queue">
    <div className="exercise-admin-toolbar">
      <span>{exercises.length} missing · {ready.length} ready for review · {ready.reduce((count, item) => count + item.candidates.length, 0)} reviewable assignments</span>
      {queue.length > 0 && <label>Exercise <select value={active?.id} disabled={busy} onChange={event => select(event.target.value)}>
        {queue.map(item => <option key={item.id} value={item.id}>{item.name}{item.scopeLabel ? ' · ' + item.scopeLabel : ''}</option>)}
      </select></label>}
      {ready.some(item => deferred.includes(item.id)) &&
        <Button variant="outline" disabled={busy} onClick={() => { setShowDeferred(value => !value); select(); }}>
          {showDeferred ? 'Hide deferred exercises' : 'Show deferred exercises'}
        </Button>}
      <Button variant="outline" disabled={busy} onClick={() => {
        setBusy(true);
        setError('');
        void load().catch(problem => setError(String(problem.message || problem))).finally(() => setBusy(false));
      }}>Refresh queue</Button>
    </div>
    {status && <p className="exercise-admin-notice" role="status">{status}</p>}
    {error && <p className="form-error exercise-admin-alert" role="alert">{error}</p>}
    {active && candidate ? <article className="exercise-admin-card">
      <header><div><h3>{active.name}</h3><small>{active.scopeLabel || active.equipment || 'Equipment not specified in catalog'}</small></div></header>
      {active.description && <p>{active.description}</p>}
      {active.instructions.length > 0 && <ol>{active.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol>}
      {active.aliases.length > 1 && <p>Also listed as {active.aliases.filter(alias => alias !== active.name).join(', ')}</p>}
      <div className="exercise-admin-candidate-tools">
        <label>Candidate <select value={candidate.videoId} disabled={busy} onChange={event => select(active.id, event.target.value)}>
          {active.candidates.map(item => <option key={item.videoId} value={item.videoId}>{item.title}</option>)}
        </select></label>
        <a ref={watchLink} href={candidate.watchUrl} target="_blank" rel="noreferrer">Watch on YouTube</a>
        <Button variant="outline" onClick={() => setPreview(preview === key ? '' : key)}>{preview === key ? 'Close preview' : 'Open FitSpark preview'}</Button>
        <ExerciseVideoAttribution channel={candidate.channel}/>
      </div>
      {candidate.channel && <p>{candidate.channel}</p>}
      {candidate.evidence && <p className="tiny-note">{candidate.evidence}</p>}
      {preview === key && <div className="exercise-admin-player"><iframe title={candidate.title}
        src={candidate.embedUrl} allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/></div>}
      <fieldset className="exercise-admin-checklist" disabled={busy}>
        <legend>Functional checks</legend>
        {checklist.map(([check, label]) => <label key={check}>
          <input type="checkbox" checked={answers[check] === true} onChange={event => saveChecks(check, event.target.checked)}/>
          <span>{label}</span>
        </label>)}
      </fieldset>
      <div className="exercise-admin-actions">
        <Button variant="lime" disabled={busy || !complete} onClick={() => void act('legacy')}>Approve functional demo</Button>
        <Button variant="outline" disabled={busy} onClick={() => void act('skip')}>Skip for later</Button>
        <label>Rejection reason <input id="functional-rejection-reason" maxLength={160} value={reason}
          onChange={event => setReason(event.target.value)} /></label>
        <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void act('rejected')}>Reject candidate</Button>
      </div>
      <p className="tiny-note">W opens YouTube, A approves, R rejects, and S skips. Watch the movement on YouTube or in the preview, then confirm playback in FitSpark before approving.</p>
    </article> : <p>{busy ? 'Loading functional queue…' : 'No exercises with reviewable leads in this view.'}</p>}
  </section>;
}
