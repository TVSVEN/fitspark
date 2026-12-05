import type { Exercise } from './api';
export const homeCategories: string[];
export const homeEquipment: string[];
export function homeExerciseAllowed(item: Exercise, equipment: string | string[]): boolean;
export function selectHomeExercises(items: Exercise[], category: string, gear: string, cardioWarm: boolean): {
  warm: Exercise[]; main: Exercise[]; stretch: Exercise[];
};
