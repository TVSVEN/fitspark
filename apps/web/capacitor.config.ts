import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = { appId: 'com.fitspark.app', appName: 'FitSpark', webDir: 'dist', server: { androidScheme: 'https', iosScheme: 'capacitor', hostname: 'localhost', cleartext: false } };
export default config;
