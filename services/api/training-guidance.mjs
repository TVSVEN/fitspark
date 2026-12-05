export const readinessFields = ['sleepQuality', 'energy', 'soreness', 'fatigue', 'stress', 'motivation', 'readiness'];

export function assessReadiness(entry) {
  if (!entry || ![entry.sleepHours, ...readinessFields.map(key => entry[key])].some(Number.isFinite)) {
    return { level: 'Unknown', factors: [] };
  }
  const factors = [];
  if (entry.sleepHours != null && entry.sleepHours < 6) factors.push('Short sleep');
  for (const [key, label] of [['sleepQuality','Poor sleep quality'], ['energy','Low energy'], ['motivation','Low motivation'], ['readiness','Low perceived readiness']]) {
    if (entry[key] != null && entry[key] <= 2) factors.push(label);
  }
  for (const [key, label] of [['soreness','High soreness'], ['fatigue','High fatigue'], ['stress','High stress']]) {
    if (entry[key] >= 4) factors.push(label);
  }
  const level = factors.length >= 3 ? 'Consider additional recovery' : factors.length >= 2 ? 'Consider a lighter workout'
    : factors.length || readinessFields.some(key => entry[key] == null) || entry.sleepHours == null
      ? 'Moderate readiness' : 'Ready for normal training';
  return { level, factors };
}

export function trainingGuidance(history = [], readiness, { now = Date.now(), minEasySessions = 2 } = {}) {
  const recent = history.filter(item => {
    const age = now - Date.parse(item.completedAt);
    return age >= 0 && age <= 14 * 86400000;
  }).slice(0, 5);
  const recovery = assessReadiness(readiness);
  if (recent.some(item => item.feedback?.discomfort)) return { action: 'recover', reason: 'Recent feedback reported discomfort. Stop movements that cause pain and seek qualified guidance if it persists.' };
  if (recovery.factors.length >= 2) return { action: 'lighter', reason: `${recovery.level}. Reported factors: ${recovery.factors.join(', ')}.` };
  if (recent.filter(item => item.feedback?.difficulty === 'too-hard' || item.completionPercent < 75).length >= 2) {
    return { action: 'lighter', reason: 'Multiple recent workouts were difficult or incomplete. Consider fewer sets or extra rest.' };
  }
  const easy = recent.filter(item => item.feedback?.difficulty === 'too-easy' && item.feedback.completedAll && item.completionPercent === 100);
  const comparable = new Map();
  for (const item of easy) for (const key of new Set((item.exerciseLogs || []).filter(log => log.setLogs?.some(set => set.reps > 0)).map(log => log.exercise))) {
    comparable.set(key, (comparable.get(key) || 0) + 1);
  }
  const exercise = [...comparable].find(([, count]) => count >= minEasySessions)?.[0];
  if (exercise && !recovery.factors.length) return { action: 'progress', reason: `${exercise} was recorded in repeated complete workouts rated easy. If your technique remains comfortable, consider one extra repetition at the same resistance.` };
  return { action: 'maintain', reason: 'Keep your current difficulty until repeated session records support a change.' };
}
