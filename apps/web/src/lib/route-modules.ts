const modules = {
  '/strength': () => import('../ui/Progress'),
  '/nutrition': () => import('../ui/Nutrition'),
  '/gyms': () => import('../ui/GymDiscovery'),
  '/exercises': () => import('../ui/ExerciseLibrary'),
  '/session': () => import('../ui/WorkoutSession'),
  '/admin/exercise-videos': () => import('../ui/ExerciseVideoAdmin'),
  '/assessment': () => import('../app/AssessmentWizard'),
};

export const routeModules = modules;
export function prepareRoute(path: string) {
  const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType || '')) return;
  void modules[path as keyof typeof modules]?.().catch(() => undefined);
}
