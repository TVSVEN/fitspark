const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(message: string, status: number, fields?: Record<string, string>) {
    super(message); this.status = status; this.fields = fields;
  }
}

const pendingReads = new Map<string, Promise<unknown>>();

export function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (options.method && options.method !== 'GET') {
    if (path !== '/api/exercises/videos') pendingReads.clear();
    return request<T>(path, options);
  }
  if (Object.keys(options).length) return request<T>(path, options);
  const pending = pendingReads.get(path);
  if (pending) return pending as Promise<T>;
  const read = request<T>(path, options).finally(() => {
    if (pendingReads.get(path) === read) pendingReads.delete(path);
  });
  pendingReads.set(path, read);
  return read;
}

async function request<T>(path: string, options: RequestInit): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const datedPath = path + (path.includes('?') ? '&' : '?') + 'tz=' + encodeURIComponent(timezone);
  const response = await fetch(`${API_BASE}${datedPath}`, {
    ...options, headers, credentials: 'include', signal: options.signal ?? AbortSignal.timeout?.(25000)
  }).catch(error => {
    if (!options.signal && error?.name === 'TimeoutError') throw new ApiError('The request timed out. Try again.', 408);
    throw error;
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'FitSpark could not complete that request.', response.status, data.fields);
  return data as T;
}

export interface Assessment {
  gender: 'Male'|'Female'|null; age: number; weightKg: number; heightCm: number;
  bodyType: 'Lean'|'Athletic'|'Average'|'Overweight'|'Obese'; goal: 'Lose weight'|'Gain Muscle'|'Stay Fit';
  workoutDays: string[]; fitnessLevel: string; squatCount: string; pushupCount: string; pullupCount: string; seriousInjuries: 'Yes'|'No';
  workoutLocation:'Home'|'Gym'; workoutDurationMinutes:number; equipment:string[]; dietaryPreference:'Vegetarian'|'Non-vegetarian'|'Vegan'|'No preference'; restrictions:string;
}
export interface SetLog { setNumber: number; reps: number|null; weightKg: number|null; }
export interface Activity { id:string; completedDate?:string; exercise:string; minutes:number; sets:number; reps:number; weightKg:number|null; setLogs:SetLog[]; completedAt:string; kind?:'workout'; }
export interface WorkoutFeedback { difficulty:'too-easy'|'about-right'|'too-hard';energy:number;satisfaction:number;discomfort:boolean;completedAll:boolean;challengingExercises:string[];notes:string;submittedAt:string; }
export interface WorkoutPerformance { exercise:string;setsCompleted:number;setLogs:SetLog[]; }
export interface WorkoutHistory { instanceId?:string; scheduledDate?:string; weekStart?:string; completedDate?:string; id:string;sessionId?:string|null;day:string;focus:string;muscleGroups?:string[];minutes:number;exercisesCompleted:number;exercisesSkipped:number;setsCompleted:number;completionPercent:number;exerciseLogs?:WorkoutPerformance[];feedback?:WorkoutFeedback|null;completedAt:string; }
export interface GymPlace { placeId:string;name:string;address:string;googleRating:number|null;googleRatingCount:number|null;businessStatus:string;location:{latitude:number;longitude:number}|null;mapsUrl:string;type:string;distanceKm?:number; }
export interface Exercise {
  id:string; name:string; category:string; section:string; phase:string; equipmentGroup:string;
  difficulty:string|null; durationMinutes:number|null; targetMuscles:string[]; description:string|null;
  instructions:string[]; commonMistakes:string[]; safetyNotes:string[]; media:string|null;
  detailStatus:string; sourcePage:number;
}
export interface WorkoutPlan {
  id:string; weekStart:string; weekEnd:string; today:string; completedCount:number; scheduledCount:number; goal:string; fitnessLevel:string; workoutDays:string[]; weekNumber?:number; progressionBlock?:number; weeklyProgressionPercent?:number; progressionNote?:string; days:Array<{
    day:string; scheduledDate:string; instanceId?:string; displayStatus:string; startedAt?:string; movedTo?:string; rescheduledFrom?:string; status:string; focus:string; muscleGroups?:string[]; catalogLimitation?:string; phases:Array<{name:string;exercises:string[]}>
  }>; explanation:string; version:number;
}
