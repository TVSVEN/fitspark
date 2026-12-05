import './functional-video-review.css';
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
const confidenceLabels = { high: 'High-confidence match', possible: 'Possible match', low: 'Low-confidence match', mismatch: 'Clear mismatch' } as const;
type Candidate = {
  confidence: keyof typeof confidenceLabels;
  explanation: string;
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
  const [exercises, setExercises] = useState<Exercise[] | null>(null);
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
  const [confidence, setConfidence] = useState<'default' | 'high' | 'mismatch'>('default');
  const [compact, setCompact] = useState(false);
  const [allMissing, setAllMissing] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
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
    const response = await api<{ exercises: Exercise[] }>(endpoint + '?queue=functional', { headers, cache: 'no-store' });
    if (!Array.isArray(response.exercises) || response.exercises.some(item =>
      !Array.isArray(item.candidates) || item.candidates.some(video =>
        !Object.prototype.hasOwnProperty.call(confidenceLabels, video.confidence)))) {
      setExercises(null);
      throw new Error('FitSpark returned an unranked review queue. Reopen FitSpark with Open-FitSpark.bat, then refresh the queue.');
    }
    setExercises(response.exercises);
    return response.exercises;
  }

  useEffect(() => {
    void load().catch(problem => setError(String(problem.message || problem))).finally(() => setBusy(false));
  }, [token]);

  function visibleCandidates(item: Exercise) {
    return item.candidates.filter(video => confidence === 'default' ? video.confidence !== 'mismatch' : video.confidence === confidence);
  }
  const ready = (exercises ?? []).filter(item => visibleCandidates(item).length);
  const inView = allMissing ? exercises ?? [] : ready;
  const queue = showDeferred ? inView : inView.filter(item => !deferred.includes(item.id));
  const active = queue.find(item => item.id === activeId) || queue[0];
  const options = active ? visibleCandidates(active) : [];
  const candidate = options.find(item => item.videoId === candidateId) || options[0];
  const key = active && candidate ? active.id + ':' + candidate.videoId : '';
  const answers = drafts[key] ?? candidate?.checks ?? {};
  const complete = checklist.every(([check]) => answers[check] === true);

  function select(exerciseId = '', videoId = '') {
    setActiveId(exerciseId);
    setCandidateId(videoId);
    setPreview('');
    setReason('');
    setManualUrl('');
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
      const updatedExercise = updated.find(item => item.id === exercise.id);
      const remaining = action === 'rejected' && updatedExercise && visibleCandidates(updatedExercise)[0];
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

  async function submitCandidate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !manualUrl.trim() || busy) return;
    const exercise = active;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await api<{ updated: { videoId: string }[] }>(endpoint, {
        method: 'POST', headers,
        body: JSON.stringify({ exerciseName: exercise.reviewName, functionalExerciseId: exercise.id,
          videoUrl: manualUrl.trim(), legacyRecovery: true, submitFunctionalCandidate: true }),
      });
      const videoId = result.updated[0].videoId;
      const updated = await load();
      const video = updated.find(item => item.id === exercise.id)?.candidates.find(item => item.videoId === videoId);
      setConfidence(video?.confidence === 'mismatch' ? 'mismatch' : 'default');
      select(exercise.id, videoId);
      setStatus('Video added for human review.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not submit this video.');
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

  return <section aria-label="Functional review queue" className={compact ? 'functional-video-compact' : undefined}>
    <div className="exercise-admin-toolbar">
      {exercises && <span>{exercises.length} missing · {ready.length} ready for review · {ready.reduce((count, item) => count + visibleCandidates(item).length, 0)} assignments in this view</span>}
      <label>Candidate filter <select aria-label="Candidate filter" value={confidence} onChange={event => {
        setConfidence(event.target.value as typeof confidence);
        select(active?.id);
      }}>
        <option value="default">Review queue</option>
        <option value="high">High-confidence candidates only</option>
        <option value="mismatch">Archived clear mismatches</option>
      </select></label>
      <label><input type="checkbox" checked={compact} onChange={event => setCompact(event.target.checked)}/> Compact review</label>
      <label><input type="checkbox" checked={allMissing} onChange={event => setAllMissing(event.target.checked)}/> Include exercises without candidates in this view</label>
      {queue.length > 0 && <label>Exercise <select aria-label="Exercise" value={active?.id} disabled={busy} onChange={event => select(event.target.value)}>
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
    {active ? <article className="exercise-admin-card">
      <header><div><h3>{active.name}</h3><small>{active.scopeLabel || active.equipment || 'Equipment not specified in catalog'}</small></div></header>
      {active.description && <p>{active.description}</p>}
      {active.instructions.length > 0 && <details open={!compact}><summary>Movement instructions</summary>
        <ol>{active.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol>
      </details>}
      {active.aliases.length > 1 && <p>Also listed as {active.aliases.filter(alias => alias !== active.name).join(', ')}</p>}
      {candidate ? <>
      <div className="exercise-admin-candidate-tools">
        <label>Candidate <select aria-label="Candidate" value={candidate.videoId} disabled={busy} onChange={event => select(active.id, event.target.value)}>
          {options.map(item => <option key={item.videoId} value={item.videoId}>{confidenceLabels[item.confidence]} · {item.title}</option>)}
        </select></label>
        <a ref={watchLink} href={candidate.watchUrl} target="_blank" rel="noreferrer">Watch on YouTube</a>
        <Button variant="outline" onClick={() => setPreview(preview === key ? '' : key)}>{preview === key ? 'Close preview' : 'Open FitSpark preview'}</Button>
        <ExerciseVideoAttribution channel={candidate.channel}/>
      </div>
      <p><strong>{confidenceLabels[candidate.confidence]}</strong> · {candidate.explanation}</p>
      {candidate.channel && <p>{candidate.channel}</p>}
      {candidate.evidence && <p className="tiny-note">{candidate.evidence}</p>}
      <div className="functional-video-content">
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
      </div>
      <div className="exercise-admin-actions">
        <Button variant="lime" disabled={busy || !complete} onClick={() => void act('legacy')}>Approve functional demo</Button>
        <Button variant="outline" disabled={busy} onClick={() => void act('skip')}>Skip for later</Button>
        <label>Rejection reason <input id="functional-rejection-reason" maxLength={160} value={reason}
          onChange={event => setReason(event.target.value)} /></label>
        <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void act('rejected')}>Reject candidate</Button>
      </div>
      <p className="tiny-note">W opens YouTube, A approves, R rejects, and S skips. Watch the movement on YouTube or in the preview, then confirm playback in FitSpark before approving.</p>
      </> : <p>No candidates for this exercise in the current view.</p>}
      <form className="exercise-admin-manual-url" onSubmit={submitCandidate}>
        <label>Submit a YouTube video URL <input type="url" value={manualUrl}
          placeholder="https://www.youtube.com/watch?v=…" onChange={event => setManualUrl(event.target.value)}/></label>
        <Button type="submit" variant="outline" disabled={busy || !manualUrl.trim()}>Add for review</Button>
      </form>
    </article> : busy ? <p>Loading functional queue…</p> : exercises && <p>No exercises with reviewable leads in this view.</p>}
  </section>;
}
