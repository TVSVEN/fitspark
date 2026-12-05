import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Button } from '../app/ui';

const ratings = [ ['sleepQuality', 'Sleep quality'], ['energy', 'Energy'], ['soreness', 'Soreness'],
  ['fatigue', 'Fatigue'], ['stress', 'Stress'], ['motivation', 'Motivation'], ['readiness', 'Workout readiness'] ];
type Classification = {level: string; factors: string[]};
type Snapshot = {entry: Record<string, number> | null; classification: Classification;
  history: Array<Classification & {date: string}>; guidance: {reason: string; action: string}};

export default function Readiness() {
  const [date] = useState(() => new Date().toLocaleDateString('sv-SE'));
  const endpoint = `/api/me/readiness?date=${encodeURIComponent(date)}`;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    api<Snapshot>(endpoint).then(value => {
      if (active) { setSnapshot(value); setDraft(value.entry || {}); }
    }).catch(() => { if (active) setMessage('Could not load your check-in.'); });
    return () => { active = false; };
  }, [endpoint]);
  function update(key: string, value: string) {
    setDraft(current => {
      const next = {...current};
      if (value === '') delete next[key];
      else next[key] = Number(value);
      return next;
    });
  }
  async function save(remove = false) {
    setBusy(true);
    setMessage('');
    try {
      if (remove) await api(endpoint, {method: 'DELETE'});
      const value = await api<Snapshot>(endpoint, remove ? {} : {method: 'PUT', body: JSON.stringify(draft)});
      setSnapshot(value);
      setDraft(value.entry || {});
      setMessage(remove ? 'Check-in removed.' : 'Check-in saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update the check-in.');
    } finally {
      setBusy(false);
    }
  }
  return <details className="dashboard-panel">
    <summary>Readiness check-in · {snapshot?.classification.level || 'Optional'}</summary>
    {snapshot && <p>{snapshot.guidance.reason}</p>}
    <form className="profile-card" onSubmit={event => {event.preventDefault(); void save();}}>
      <label>Sleep hours<input type="number" min={0} max={24} step="any" value={draft.sleepHours ?? ''}
        onChange={event => update('sleepHours', event.target.value)}/></label>
      {ratings.map(([key, label]) => <label key={key}>{label} (1 low, 5 high)<select value={draft[key] ?? ''}
        onChange={event => update(key, event.target.value)}><option value="">Skip</option>
        {[1,2,3,4,5].map(value => <option key={value}>{value}</option>)}</select></label>)}
      <div className="profile-actions"><Button type="submit" disabled={busy}>Save check-in</Button>
        {snapshot?.entry && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(true)}>Delete today’s check-in</Button>}</div>
    </form>
    {message && <p role="status">{message}</p>}
    {!!snapshot?.history.length && <details><summary>Recent check-ins</summary><ul>
      {[...snapshot.history].reverse().map(item => <li key={item.date}>{item.date} · {item.level}</li>)}
    </ul></details>}
  </details>;
}
