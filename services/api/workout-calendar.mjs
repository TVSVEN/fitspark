import { randomUUID } from 'node:crypto';

export const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export function localDate(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(instant);
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function shiftDate(date, days) {
  const utc = new Date(`${date}T12:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0,10);
}
export function weekOf(date) {
  return shiftDate(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}

export function scheduleWeek(template, weekStart, timeZone) {
  if (!template) return null;
  return { ...structuredClone(template), weekStart, timeZone, days: weekdays.map((day,index) => {
    const source = template.days.find(item => item.day === day);
    const scheduledDate = shiftDate(weekStart,index);
    if (!source?.phases?.length && source?.status !== 'planned') return {day, scheduledDate, status:'rest', focus:'Rest & recovery', phases:[]};
    const { startedAt, instanceId, rescheduledFrom, movedTo, ...exercise } = source;
    return {...structuredClone(exercise), day, scheduledDate, instanceId:randomUUID(), status:'planned'};
  }) };
}

export function calendarView(plan, history, today) {
  if (!plan) return null;
  const completed = new Set(history.filter(item => item.weekStart === plan.weekStart && item.instanceId && item.completionPercent === 100).map(item => `${item.instanceId}:${item.scheduledDate}`));
  const days = plan.days.map(day => {
    const done = completed.has(`${day.instanceId}:${day.scheduledDate}`);
    const displayStatus = done ? 'Completed' : day.status === 'skipped' ? 'Skipped'
      : day.status === 'rest' ? day.movedTo ? 'Rescheduled' : 'Rest'
      : day.scheduledDate < today ? 'Missed' : day.startedAt ? 'In Progress'
      : day.scheduledDate > today ? 'Upcoming' : 'Start Workout';
    return {...day, status:done?'completed':day.status, displayStatus};
  });
  return {...plan, days, today, weekEnd:shiftDate(plan.weekStart,6),
    completedCount:days.filter(day=>day.status==='completed').length,
    scheduledCount:days.filter(day=>day.instanceId).length};
}
