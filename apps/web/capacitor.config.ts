import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = { appId: 'com.fitspark.app', appName: 'FitSpark', webDir: 'dist', backgroundColor: '#07090f', plugins: { SystemBars: { style: 'DARK', insetsHandling: 'native', initialViewportFitValueHint: 'cover' } }, server: { androidScheme: 'https', iosScheme: 'capacitor', hostname: 'localhost', cleartext: false } };
export default config;
