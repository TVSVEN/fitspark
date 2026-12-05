import { useEffect, useState } from 'react';
import type { WorkoutPlan } from './api';

export const calendarDate = (date = new Date()) => date.toLocaleDateString('sv-SE');
export function shiftCalendarDate(date: string, days: number) {
  const utc = new Date(`${date}T12:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0,10);
}
export function useLocalDay() {
  const [date,setDate] = useState(calendarDate);
  useEffect(()=>{
    let timer:number;
    const update=()=>{
      window.clearTimeout(timer);
      const now=new Date();
      setDate(calendarDate(now));
      const tomorrow=new Date(now);
      tomorrow.setHours(24,0,0,0);
      timer=window.setTimeout(update,tomorrow.getTime()-now.getTime()+25);
    };
    update();
    window.addEventListener('focus',update);
    return ()=>{window.clearTimeout(timer);window.removeEventListener('focus',update)};
  },[]);
  return date;
}
export function useWorkoutCalendarRevision() {
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const refresh=()=>setRevision(value=>value+1);
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('fitspark-workout-calendar'):null;
    channel?.addEventListener('message',refresh);
    window.addEventListener('focus',refresh);
    return ()=>{channel?.close();window.removeEventListener('focus',refresh)};
  },[]);
  return revision;
}
export function notifyWorkoutCalendar() {
  if(typeof BroadcastChannel!=='function')return;
  const channel=new BroadcastChannel('fitspark-workout-calendar');
  channel.postMessage('changed');
  channel.close();
}
export function sessionLink(plan:WorkoutPlan, day:WorkoutPlan['days'][number], start=false) {
  return '/session?' + new URLSearchParams({week:plan.weekStart,date:day.scheduledDate,instance:day.instanceId||'',...(start?{start:'1'}:{})});
}
export function dateLabel(date:string, options:Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(undefined,{...options,timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
}
